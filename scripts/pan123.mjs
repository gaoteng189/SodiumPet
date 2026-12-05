/**
 * 123 云盘开放平台的最小客户端，只覆盖发版需要的几个接口：
 * 取 token、列目录、查直链、上传文件。
 *
 * 凭据来自 123 云盘开放平台创建的应用（client_id / client_secret），
 * 只从环境变量或命令行传入，不要写进仓库。
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const BASE = 'https://open-api.123pan.com'
const PLATFORM = 'open_platform'
const UPLOAD_POLL_TIMES = 60
const UPLOAD_POLL_MS = 1000

/**
 * 123 的常见错误码补一句人话，避免只看到 5113 不知道干什么。
 */
function hint(code, message) {
  const table = {
    5113: '123 云盘未开通自用下载流量（或已用尽），需要在 123 后台购买流量包后再取直链',
    401: 'token 过期，重新获取即可',
  }
  const extra = table[code]
  return extra ? `${message}（${extra}）` : message
}

/** 统一处理 123 的 `{code, message, data}` 信封：code 非 0 一律当失败，避免把错误当成空数据。 */
async function call(path, { method = 'GET', token = '', body } = {}) {
  const headers = { Platform: PLATFORM, Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error(`${path} 返回的不是 JSON（HTTP ${response.status}）：${text.slice(0, 200)}`)
  }
  if (!response.ok) {
    throw new Error(`${path} HTTP ${response.status}：${hint(payload.code, payload.message || text.slice(0, 200))}`)
  }
  if (payload.code !== 0) {
    throw new Error(`${path} code=${payload.code}：${hint(payload.code, payload.message || '未知错误')}`)
  }
  return payload.data ?? {}
}

export async function fetchToken(clientId, clientSecret) {
  // 字段名按官方文档是 clientID / clientSecret（大小写敏感），不要写成 client_id
  const data = await call('/api/v1/access_token', {
    method: 'POST',
    body: { clientID: clientId, clientSecret: clientSecret },
  })
  const token = data.accessToken || data.token
  if (!token) throw new Error('access_token 没有返回 token，检查 clientID / clientSecret')
  const expiredAt = data.expiredAt ?? data.expired_at ?? ''
  return { token, expiredAt: expiredAt === '' ? '' : String(expiredAt) }
}

/** `expiredAt` 可能是秒/毫秒时间戳，也可能是 `2026-12-05 18:00:00` 这种字符串。 */
function parseExpiredAt(value) {
  if (value === undefined || value === null || value === '') return 0
  const raw = String(value).trim()
  if (/^\d+$/.test(raw)) {
    const n = Number(raw)
    return n < 1e11 ? n * 1000 : n
  }
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T')
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

function readTokenCache(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeTokenCache(file, payload) {
  try {
    writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8')
  } catch {
    // 缓存写不进去不影响本次发版
  }
}

const CACHE_GRACE_MS = 5 * 60 * 1000
const CACHE_FALLBACK_MS = 10 * 60 * 1000

/**
 * 取 access_token：显式 token > 本地缓存 > 重新申请。
 * 申请接口有频率限制，所以缓存到文件，在 expiredAt 之前复用。
 */
export async function resolveToken({ clientId, clientSecret, token = '', cacheFile = '' }) {
  if (token) return token
  if (cacheFile) {
    const cached = readTokenCache(cacheFile)
    if (cached?.token && cached.clientID === clientId) {
      const expiry = parseExpiredAt(cached.expiredAt)
      const acquiredAt = parseExpiredAt(cached.obtainedAt)
      const deadline = expiry || (acquiredAt ? acquiredAt + CACHE_FALLBACK_MS : 0)
      if (deadline - Date.now() > CACHE_GRACE_MS) return cached.token
    }
  }
  const fresh = await fetchToken(clientId, clientSecret)
  if (cacheFile) {
    writeTokenCache(cacheFile, { ...fresh, clientID: clientId, obtainedAt: new Date().toISOString() })
  }
  return fresh.token
}

/** 列目录；123 的分页是游标式的，`next` 为空或 `-1` 表示结束。 */
export async function listFiles(token, parentFileId = '0') {
  const files = []
  let lastFileId = 0
  for (let page = 0; page < 50; page++) {
    const data = await call(`/api/v2/file/list?parentFileId=${parentFileId}&limit=100&lastFileId=${lastFileId}`, { token })
    const batch = data.fileList ?? []
    files.push(...batch)
    const next = data.next
    if (!next || String(next) === '-1' || batch.length === 0) break
    lastFileId = next
  }
  return files
}

/** 123 的字段是小写的（fileId / filename / etag / size），同名文件可能有多个，取最新那个。 */
export function fileNameOf(file) {
  return String(file.filename ?? file.fileName ?? file.FileName ?? '')
}

export async function findFile(token, parentFileId, fileName) {
  const wanted = fileName.toLowerCase()
  const matches = (await listFiles(token, parentFileId)).filter((file) => fileNameOf(file).toLowerCase() === wanted)
  matches.sort((a, b) => String(b.updateAt ?? '').localeCompare(String(a.updateAt ?? '')))
  return matches[0] ?? null
}

export async function fetchDownloadUrl(token, fileId) {
  const data = await call(`/api/v1/file/download_info?fileId=${fileId}`, { token })
  const url = data.downloadUrl || data.DownloadUrl
  if (!url) throw new Error('download_info 没有返回 downloadUrl')
  return url
}

function fileIdOf(data) {
  return data.fileId ?? data.fileID ?? data.FileId ?? ''
}

/**
 * 上传单个文件：命中秒传直接返回，否则走「创建 → 取预签名 URL → PUT → 完成 → 等异步合并」。
 * 10 MB 量级的 APK 用单分片即可。
 */
export async function uploadFile(token, parentFileId, filePath, fileName) {
  const bytes = readFileSync(filePath)
  const created = await call('/upload/v1/file/create', {
    method: 'POST',
    token,
    body: {
      parentFileId,
      filename: fileName,
      etag: createHash('md5').update(bytes).digest('hex'),
      size: bytes.length,
    },
  })
  if (created.reuse === true) {
    const fileId = fileIdOf(created)
    if (!fileId) throw new Error('秒传成功但没有返回 fileId')
    return { fileId, reused: true }
  }

  const preuploadID = created.preuploadID || created.preuploadId
  if (!preuploadID) throw new Error('file/create 没有返回 preuploadID')

  const { presignedURL, presignedUrl } = await call('/upload/v1/file/get_upload_url', {
    method: 'POST',
    token,
    body: { preuploadID, sliceNo: 1 },
  })
  const target = presignedURL || presignedUrl
  if (!target) throw new Error('get_upload_url 没有返回预签名地址')

  const put = await fetch(target, { method: 'PUT', body: bytes })
  if (!put.ok) throw new Error(`上传到对象存储失败：HTTP ${put.status}`)

  const done = await call('/upload/v1/file/upload_complete', { method: 'POST', token, body: { preuploadID } })
  let fileId = fileIdOf(done)
  if (done.async === true && !fileId) {
    for (let i = 0; i < UPLOAD_POLL_TIMES; i++) {
      const result = await call('/upload/v1/file/upload_async_result', { method: 'POST', token, body: { preuploadID } })
      fileId = fileIdOf(result)
      if (result.completed === true && fileId) break
      await new Promise((resolve) => setTimeout(resolve, UPLOAD_POLL_MS))
    }
  }
  if (!fileId) throw new Error('上传完成但没有拿到 fileId')
  return { fileId, reused: false }
}

/** HEAD 一下直链，确认还在有效期内且大小对得上；不支持 HEAD 的 CDN 退回 Range 请求。 */
export async function probe(url, expectedSize = 0) {
  const headers = { 'User-Agent': 'SodiumPet-release/1.0' }
  const check = (size, contentType) => {
    if (expectedSize > 0 && size > 0 && size !== expectedSize) {
      throw new Error(`直链文件大小 ${size} 与本地 APK ${expectedSize} 不一致，可能指向别的包`)
    }
    return { size, contentType }
  }

  const head = await fetch(url, { method: 'HEAD', headers, redirect: 'follow' })
  if (head.ok) {
    return check(Number(head.headers.get('content-length') ?? 0), head.headers.get('content-type') ?? '')
  }

  const ranged = await fetch(url, { headers: { ...headers, Range: 'bytes=0-0' }, redirect: 'follow' })
  if (!ranged.ok) throw new Error(`直链探测失败：HTTP ${ranged.status}`)
  const total = Number(/\/\s*(\d+)\s*$/.exec(ranged.headers.get('content-range') ?? '')?.[1] ?? 0) ||
    Number(ranged.headers.get('content-length') ?? 0)
  await ranged.arrayBuffer()
  return check(total, ranged.headers.get('content-type') ?? '')
}
