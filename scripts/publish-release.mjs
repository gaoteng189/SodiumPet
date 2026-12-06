/**
 * 用本地缓存的 git 凭据创建 GitHub Release 并上传产物。
 * 用法：node scripts/publish-release.mjs <tag> [--repo owner/name]
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { request } from 'node:https'
import { createReadStream, statSync } from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const tag = args.find((a) => /^v\d+/.test(a))
const repoArg = args.indexOf('--repo')
const repo = repoArg >= 0 ? args[repoArg + 1] : 'gaoteng189/SodiumPet'

if (!tag) {
  console.error('用法: node scripts/publish-release.mjs vX.Y.Z [--repo owner/name]')
  process.exit(1)
}

const version = tag.replace(/^v/, '')
const wanted = ['armv7', 'armv8', 'universal'].map((arch) => `SodiumPet-${version}-android-${arch}.apk`)
for (const name of wanted) {
  const file = path.join(root, 'release', name)
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error(`缺少 ${file}，签名构建后请运行 node scripts/collect-android-apks.mjs ${version}`)
  }
}

function gitToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8'
  })
  const line = out.split(/\r?\n/).find((l) => l.startsWith('password='))
  if (!line) throw new Error('没有可用的 GitHub 凭据')
  return line.slice('password='.length)
}

const token = gitToken()
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': 'SodiumPet-Release'
}

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } })
  const text = await res.text()
  if (!res.ok) throw new Error(`${res.status} ${url}\n${text.slice(0, 500)}`)
  return text ? JSON.parse(text) : null
}

const notesFile = path.join(root, 'docs', `RELEASE-${tag}.md`)
const body = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : `SodiumPet ${tag}`

const existing = await api(`https://api.github.com/repos/${repo}/releases/tags/${tag}`).catch(() => null)
let release = existing
if (release) {
  console.log('已存在 release，更新说明:', release.html_url)
  release = await api(`https://api.github.com/repos/${repo}/releases/${release.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body, name: `SodiumPet ${tag}` })
  })
} else {
  release = await api(`https://api.github.com/repos/${repo}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag_name: tag, name: `SodiumPet ${tag}`, body, draft: false, prerelease: false })
  })
  console.log('已创建 release:', release.html_url)
}

const assets = await api(`https://api.github.com/repos/${repo}/releases/${release.id}/assets?per_page=100`)

/** 大文件用 https.request 流式上传：fetch/undici 默认 5 分钟无响应会超时 */
function uploadStream(url, file, attempt = 1) {
  const size = statSync(file).size
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'SodiumPet-Release',
          'Content-Type': 'application/octet-stream',
          'Content-Length': size
        }
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (text += c))
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(JSON.parse(text || '{}'))
          } else {
            reject(new Error(`${res.statusCode} ${text.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('error', (err) => {
      if (attempt < 3) {
        console.warn(`  上传失败（${err.message}），重试 ${attempt}/2…`)
        setTimeout(() => uploadStream(url, file, attempt + 1).then(resolve, reject), 3000)
      } else {
        reject(err)
      }
    })
    createReadStream(file).pipe(req)
  })
}

for (const name of wanted) {
  if (assets.some((a) => a.name === name)) {
    console.log('已存在，跳过:', name)
    continue
  }
  const file = path.join(root, 'release', name)
  const size = (fs.statSync(file).size / 1024 / 1024).toFixed(1)
  console.log(`上传 ${name} (${size} MB)...`)
  const res = await uploadStream(
    `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
    file
  )
  console.log('  ->', res.name, res.state, (res.size / 1024 / 1024).toFixed(1), 'MB')
}

console.log('\n完成:', release.html_url)
