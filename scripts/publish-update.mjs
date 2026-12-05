/**
 * 把新 APK 发到更新服务器：上传镜像 + 写版本清单。
 *
 *   SP_UPDATE_SERVER=http://154.40.44.223:38733 SP_UPDATE_TOKEN=... \
 *   node scripts/publish-update.mjs --apk dist/SodiumPet-0.4.2-android.apk --url '<123 直链>'
 *
 * 不给 --url 时客户端会用服务器镜像；给了就以 123 直链为主、镜像兜底。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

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

const server = (process.env.SP_UPDATE_SERVER || 'http://154.40.44.223:38733').replace(/\/+$/, '')
const token = process.env.SP_UPDATE_TOKEN || ''
if (!token) {
  console.error('缺少 SP_UPDATE_TOKEN（更新服务器密码）')
  process.exit(1)
}

const apk = resolve(arg('apk', join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')))
if (!existsSync(apk)) {
  console.error(`找不到 APK：${apk}`)
  process.exit(1)
}

const gradle = versionFromGradle()
const versionName = arg('version', gradle.versionName)
const versionCode = Number(arg('code', String(gradle.versionCode)))
const notesFile = arg('notes-file')
const notes = notesFile ? readFileSync(resolve(notesFile), 'utf8') : arg('notes', '')
const fileName = `SodiumPet-${versionName}-android.apk`
const auth = { 'X-Update-Token': token }
const payload = readFileSync(apk)

const upload = await send(`${server}/api/admin/upload?name=${encodeURIComponent(fileName)}`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/octet-stream', 'Content-Length': payload.length },
  body: payload,
})
if (upload.status !== 200) {
  console.error(`上传失败 (${upload.status})：${upload.body}`)
  process.exit(1)
}
const uploaded = JSON.parse(upload.body)
console.log(`已上传 ${fileName}（${(uploaded.size / 1048576).toFixed(2)} MB, sha256 ${uploaded.sha256.slice(0, 12)}…）`)

const publish = await send(`${server}/api/admin/publish`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: Buffer.from(JSON.stringify({
    channel: 'android',
    versionName,
    versionCode,
    file: fileName,
    url: arg('url'),
    sha256: uploaded.sha256,
    size: uploaded.size,
    notes,
    mandatory: flag('mandatory'),
    force: flag('force'),
    minVersionCode: Number(arg('min', '0')),
  })),
})
if (publish.status !== 200) {
  console.error(`发布失败 (${publish.status})：${publish.body}`)
  process.exit(1)
}
console.log(`已发布清单：v${versionName} (${versionCode})`)
console.log(JSON.stringify(JSON.parse(publish.body).latest, null, 2))
