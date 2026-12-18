/**
 * 发版工具：把 APK 传到更新服务器（镜像）并写版本清单。
 * 直链可以显式给，也可以交给 123 云盘自动取。
 *
 *   SP_UPDATE_TOKEN=... node scripts/publish-update.mjs --123 --verify-full
 *   SP_UPDATE_TOKEN=... node scripts/publish-update.mjs --url 'https://.../SodiumPet-0.4.2-android.apk'
 *
 * `--123` 需要 123 云盘开放平台的应用凭据（PAN123_CLIENT_ID / PAN123_CLIENT_SECRET）
 * 云盘目录默认 `sodiumpet`（PAN123_FOLDER，支持 a/b 多级，会自动创建并开启直链空间）。
 * 目录里没同名文件就直接上传；同名且内容一致就复用，内容不同就把旧包移进回收站再上传
 * （`--keep-existing` 可改成保留旧包直接报错）。
 */
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import {
  directLinkUrl,
  enableDirectLink,
  fetchDownloadUrl,
  findFile,
  probe,
  refreshDirectLinkCache,
  remainingTraffic,
  resolveFolder,
  resolveToken,
  trashFiles,
  uploadFile,
} from './pan123.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LINK_LOG = join(root, '.123-links.jsonl')
const TOKEN_CACHE = join(root, '.123-token.json')

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback
}

const flag = (name) => process.argv.includes(`--${name}`)

function versionFromGradle() {
  const text = readFileSync(join(root, 'android', 'app', 'build.gradle.kts'), 'utf8')
  return {
    versionName: /versionName\s*=\s*"([^"]+)"/.exec(text)?.[1] ?? '',
    versionCode: Number(/versionCode\s*=\s*(\d+)/.exec(text)?.[1] ?? 0),
  }
}

function send(url, { method = 'GET', headers = {}, body = null, redirects = 3 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const target = new URL(url)
    const request = target.protocol === 'https:' ? httpsRequest : httpRequest
    const finalHeaders = body && !('Content-Length' in headers) ? { ...headers, 'Content-Length': body.length } : headers
    const req = request(target, { method, headers: finalHeaders }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume()
        resolvePromise(send(new URL(res.headers.location, target).toString(), { method, headers: finalHeaders, body, redirects: redirects - 1 }))
        return
      }
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolvePromise({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

function digest(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/** android/local.properties 已在 .gitignore 里，本机凭据放这里就不用每次导出环境变量。 */
function localProperties() {
  const file = join(root, 'android', 'local.properties')
  const props = {}
  if (!existsSync(file)) return props
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([\w.]+)\s*=\s*(.*)$/.exec(line)
    if (match) props[match[1]] = match[2].trim().replace(/\\:/g, ':').replace(/\\\\/g, '\\')
  }
  return props
}

/** 把发版说明压成气泡能干看的一段：去掉标题、代码块和「安装 / 已知限制」这类运维段落。 */
function summarizeNotes(markdown, limit = 600) {
  const lines = []
  let skippedTitle = false
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('```') || line.startsWith('>')) continue
    // 表格在手表对话框里没法看，整行丢掉（连表头分隔行一起）
    if (line.startsWith('|')) continue
    if (/^#\s/.test(line)) {
      if (!skippedTitle) { skippedTitle = true; continue }
      continue
    }
    if (/^#{2,}\s*(安装|已知限制|Installation|Known limitations)/i.test(line)) break
    if (/^#{2,}/.test(line)) {
      lines.push(`【${line.replace(/^#+\s*/, '')}】`)
      continue
    }
    lines.push(line.replace(/\*\*/g, '').replace(/`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'))
  }
  const text = lines.join('\n').replace(/\n{2,}/g, '\n').trim()
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/** 从 123 云盘取直链：先确保 /sodiumpet 目录开了直链空间，再上传/复用文件拿稳定直链。 */
async function resolveFrom123(apk, fileName) {
  const props = localProperties()
  const clientId = arg('client-id', process.env.PAN123_CLIENT_ID || props.pan123ClientId || '')
  const clientSecret = arg('client-secret', process.env.PAN123_CLIENT_SECRET || props.pan123ClientSecret || '')
  if (!clientId || !clientSecret) throw new Error('缺少 PAN123_CLIENT_ID / PAN123_CLIENT_SECRET')
  // access_token 有调用频率限制，缓存到本地文件复用；也可以直接用 PAN123_TOKEN 跳过申请
  const token = await resolveToken({
    clientId,
    clientSecret,
    token: arg('pan-token', process.env.PAN123_TOKEN || props.pan123Token || ''),
    cacheFile: TOKEN_CACHE,
  })
  const folderPath = arg('folder', process.env.PAN123_FOLDER || props.pan123Folder || props.pan123ParentId || 'sodiumpet')
  const folder = await resolveFolder(token, folderPath)
  console.log(`123 云盘目录 ${folderPath} → fileId ${folder}`)

  // 直链空间按目录启用，启用后目录里的文件才有稳定的 vip.123pan.cn 直链。
  // 开通失败不能直接中断：目录之前已开通过的话直链仍然可用，账号被限制新开通时也能继续上传并取直链。
  try {
    const enabled = await enableDirectLink(token, folder)
    if (enabled) console.log(`已为目录 ${enabled} 开启直链空间`)
  } catch (error) {
    console.warn(`直链空间开通/确认失败（${error.message}），继续尝试上传并取直链`)
  }

  const etag = createHash('md5').update(readFileSync(apk)).digest('hex')
  const existing = await findFile(token, folder, fileName)
  let fileId
  if (existing) {
    fileId = String(existing.fileId ?? existing.FileId)
    if (String(existing.etag ?? '').toLowerCase() === etag) {
      console.log(`目录里已有同一份 ${fileName}（fileId ${fileId}），直接取直链`)
    } else {
      // 同目录不允许重名，所以默认先把同名旧文件移进回收站再传；--keep-existing 可以保留旧文件并报错
      console.log(`目录里的 ${fileName} 内容不是这一版（etag ${String(existing.etag ?? '').slice(0, 8)}…），替换旧文件`)
      if (flag('keep-existing')) {
        throw new Error('123 云盘同目录不允许重名：换个版本号，或去掉 --keep-existing 让脚本把旧文件移进回收站')
      }
      await trashFiles(token, [fileId])
      console.log(`旧文件 ${fileName} 已移入回收站`)
      fileId = ''
    }
  }

  if (!fileId) {
    const uploaded = await uploadFile(token, folder, apk, fileName)
    fileId = uploaded.fileId
    console.log(`已上传到 123 云盘（fileId ${fileId}${uploaded.reused ? '，秒传' : ''}）`)
    // 换了内容后刷新缓存，避免直链还吐旧包
    await refreshDirectLinkCache(token).catch(() => {})
  }
  // 稳定直链优先；个别账号没开直链空间时退回带签名的临时地址（那个会消耗自用下载流量）
  try {
    return { url: await directLinkUrl(token, fileId), stable: true, token }
  } catch (error) {
    console.warn(`稳定直链取不到（${error.message}），回退到临时下载地址`)
    return { url: await fetchDownloadUrl(token, fileId), stable: false, token }
  }
}

async function verifyLink(url, apk, size, full) {
  const info = await probe(url, size)
  console.log(`直链可用（HTTP 200，${(info.size / 1048576).toFixed(2)} MB）`)
  if (!full) return
  const local = digest(apk)
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'SodiumPet-release/1.0' } })
      if (!response.ok) throw new Error(`下载直链失败：HTTP ${response.status}`)
      const remote = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')
      if (remote !== local) throw new Error(`直链内容与本地 APK 不一致（${remote.slice(0, 12)}… ≠ ${local.slice(0, 12)}…）`)
      console.log('直链内容与本地 APK 的 sha256 一致')
      return
    } catch (error) {
      lastError = error
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500 * attempt))
    }
  }
  throw lastError
}

async function main() {
  const server = (process.env.SP_UPDATE_SERVER || 'http://154.40.44.223:38733').replace(/\/+$/, '')
  const token = process.env.SP_UPDATE_TOKEN || localProperties().updateToken || ''
  if (!token) throw new Error('缺少 SP_UPDATE_TOKEN（更新服务器密码）')

  const apk = resolve(arg('apk', join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-universal-release.apk')))
  if (!existsSync(apk)) throw new Error(`找不到 APK：${apk}`)
  const size = statSync(apk).size

  const gradle = versionFromGradle()
  const versionName = arg('version', gradle.versionName)
  const versionCode = Number(arg('code', String(gradle.versionCode)))
  const fileName = `SodiumPet-${versionName}-android.apk`

  const notesFile = arg('notes-file', join(root, 'docs', `RELEASE-v${versionName}.md`))
  const notes = arg('notes') || (existsSync(notesFile) ? summarizeNotes(readFileSync(notesFile, 'utf8')) : '')

  let link = arg('url')
  let linkFailed = false
  let panToken = ''
  if (!link && flag('123')) {
    try {
      const resolved = await resolveFrom123(apk, fileName)
      link = resolved.url
      panToken = resolved.token
      if (!resolved.stable) console.warn('清单里用的是会过期的临时地址，客户端过期后只能走镜像')
    } catch (error) {
      linkFailed = true
      console.warn(`123 云盘取直链失败：${error.message}`)
    }
  }
  // 本次的目的就是刷新直链时，拿不到就别发清单，否则会把已有的 123 地址冲掉
  if (linkFailed && flag('no-mirror')) {
    throw new Error('只刷新直链的调用没有拿到直链，已中止发布')
  }
  if (linkFailed) console.warn('本次只用服务器镜像，客户端直接走 VPS 下载')
  if (link) {
    await verifyLink(link, apk, size, flag('verify-full'))
    if (flag('dry-run')) {
      console.log(`[dry-run] 直链已校验，不发布：${link}`)
      return
    }
    appendFileSync(LINK_LOG, `${JSON.stringify({ versionName, versionCode, file: fileName, url: link, at: new Date().toISOString() })}\n`)
  } else if (flag('dry-run')) {
    console.log(`[dry-run] 准备发布 v${versionName} (${versionCode})，没有直链，走服务器镜像`)
    return
  }

  let sha256 = digest(apk)
  let mirrorSize = size
  let mirrorFile = ''
  if (flag('no-mirror')) {
    // 只刷新直链时不动服务器上已有的镜像；有就继续引用，没有就只留直链
    const state = await send(`${server}/api/admin/state`, { headers: { 'X-Update-Token': token } })
    if (state.status === 200) {
      const files = (JSON.parse(state.body).files ?? []).map((entry) => entry.name)
      if (files.includes(fileName)) {
        mirrorFile = fileName
        console.log(`按 --no-mirror 跳过上传，沿用服务器上已有的 ${fileName}`)
      } else {
        console.log(`按 --no-mirror 跳过上传，服务器上没有 ${fileName}，清单里只留直链`)
      }
    }
  } else {
    const upload = await send(`${server}/api/admin/upload?name=${encodeURIComponent(fileName)}`, {
      method: 'POST',
      headers: { 'X-Update-Token': token, 'Content-Type': 'application/octet-stream', 'Content-Length': size },
      body: readFileSync(apk),
    })
    if (upload.status !== 200) throw new Error(`镜像上传失败 (${upload.status})：${upload.body}`)
    const uploaded = JSON.parse(upload.body)
    sha256 = uploaded.sha256
    mirrorSize = uploaded.size
    mirrorFile = fileName
    console.log(`已上传镜像 ${fileName}（${(mirrorSize / 1048576).toFixed(2)} MB, sha256 ${sha256.slice(0, 12)}…）`)
  }

  const publish = await send(`${server}/api/admin/publish`, {
    method: 'POST',
    headers: { 'X-Update-Token': token, 'Content-Type': 'application/json' },
    body: Buffer.from(JSON.stringify({
      channel: 'android',
      versionName,
      versionCode,
      file: mirrorFile,
      url: link,
      sha256,
      size: mirrorSize,
      notes,
      mandatory: flag('mandatory'),
      force: flag('force'),
      minVersionCode: Number(arg('min', '0')),
    })),
  })
  if (publish.status !== 200) throw new Error(`发布失败 (${publish.status})：${publish.body}`)

  const latest = JSON.parse(publish.body).latest
  console.log(`已发布清单：v${versionName} (${versionCode})`)
  console.log(`  直链：${latest.url || '（无）'}`)
  console.log(`  镜像：${latest.mirror || '（无）'}`)
  console.log(`  sha256：${latest.sha256}`)
  if (panToken) {
    const left = await remainingTraffic(panToken).catch(() => null)
    if (left !== null) console.log(`  自用下载流量剩余：${(left / 1024 ** 3).toFixed(2)} GiB（直链空间的下载不计入）`)
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message}`)
  process.exitCode = 1
})
