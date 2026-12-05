#!/usr/bin/env node
/**
 * 一键发布：打 tag → 推双仓库 → 建 GitHub/Gitee Release → 传包 → 清理 Gitee 旧版本
 *
 * 用法：
 *   GITHUB_TOKEN=ghp_xxx GITEE_TOKEN=xxx node scripts/release.mjs 0.1.11
 *   node scripts/release.mjs 0.1.11 --dry-run
 *
 * 依赖：git、release/SodiumPet-<ver>-win64.zip、release/SodiumPet-<ver>-win64.7z.001/002
 * 约定：Gitee 只保留最近 KEEP 个有附件的版本（默认 5），更早的删除附件（GitHub 留档）
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const version = args.find((a) => /^\d+\.\d+\.\d+$/.test(a))
// Gitee 策略：只保留最近 3 个版本，且只留安装包（setup 分卷），绿色版以 GitHub 为准
const KEEP = Number(process.env.GITEE_KEEP || 3)
const GH_TOKEN = process.env.GITHUB_TOKEN || ''
const GT_TOKEN = process.env.GITEE_TOKEN || ''
const GH_REPO = 'Tian-XiaRi/SodiumPet'
const GT_REPO = 'TianXiaRi/sodium-pet'

if (!version) {
  console.error('用法: node scripts/release.mjs <x.y.z> [--dry-run]')
  process.exit(1)
}

const tag = 'v' + version
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
if (pkg.version !== version) {
  console.error(`package.json 版本是 ${pkg.version}，与参数 ${version} 不一致`)
  process.exit(1)
}

const run = (cmd, argv, opts = {}) => {
  console.log('$', cmd, argv.join(' '))
  if (dryRun) return ''
  return execFileSync(cmd, argv, { cwd: root, encoding: 'utf8', ...opts })
}

async function api(url, options = {}) {
  const res = await fetch(url, options)
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  if (!res.ok) throw new Error(`${res.status} ${url}: ${text.slice(0, 200)}`)
  return data
}

const ghHeaders = () => ({
  Authorization: `Bearer ${GH_TOKEN}`,
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json'
})

async function uploadGhAsset(releaseId, file) {
  const body = fs.readFileSync(file)
  return api(`https://uploads.github.com/repos/${GH_REPO}/releases/${releaseId}/assets?name=${encodeURIComponent(path.basename(file))}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${GH_TOKEN}`, 'Content-Type': 'application/octet-stream' },
    body
  })
}

async function uploadGiteeAsset(releaseId, file) {
  const form = new FormData()
  form.append('file', new Blob([fs.readFileSync(file)]), path.basename(file))
  return api(`https://gitee.com/api/v5/repos/${GT_REPO}/releases/${releaseId}/attach_files?access_token=${GT_TOKEN}`, {
    method: 'POST',
    body: form
  })
}

/** Gitee 附件配额 1GB：保留最近 KEEP 个带附件的版本，其余删附件 */
async function pruneGitee() {
  if (!GT_TOKEN) return
  const releases = await api(`https://gitee.com/api/v5/repos/${GT_REPO}/releases?access_token=${GT_TOKEN}&per_page=100`)
  // 按版本号降序（semver），不能依赖接口返回顺序
  const verParts = (tag) => String(tag || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0)
  const cmpVer = (a, b) => {
    const pa = verParts(a)
    const pb = verParts(b)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d !== 0) return d
    }
    return 0
  }
  const withAssets = releases
    .map((r) => ({ id: r.id, tag: r.tag_name, count: (r.assets || []).length }))
    .filter((r) => r.count > 0)
    .sort((a, b) => cmpVer(b.tag, a.tag))
  const toPrune = withAssets.slice(KEEP)
  // 绿色版（win64.7z.*）一律不留在 Gitee
  for (const r of withAssets) {
    const files = await api(`https://gitee.com/api/v5/repos/${GT_REPO}/releases/${r.id}/attach_files?access_token=${GT_TOKEN}`)
    for (const f of files) {
      if (/win64\.7z\./i.test(f.name)) {
        console.log(`  - 删除 Gitee 绿色版 ${r.tag}/${f.name}`)
        if (!dryRun) await fetch(`https://gitee.com/api/v5/repos/${GT_REPO}/releases/${r.id}/attach_files/${f.id}?access_token=${GT_TOKEN}`, { method: 'DELETE' })
      }
    }
  }
  for (const r of toPrune) {
    const files = await api(`https://gitee.com/api/v5/repos/${GT_REPO}/releases/${r.id}/attach_files?access_token=${GT_TOKEN}`)
    for (const f of files) {
      console.log(`  - 删除 Gitee 附件 ${r.tag}/${f.name}`)
      if (!dryRun) {
        await fetch(`https://gitee.com/api/v5/repos/${GT_REPO}/releases/${r.id}/attach_files/${f.id}?access_token=${GT_TOKEN}`, { method: 'DELETE' })
      }
    }
  }
}

const zip = path.join(root, 'release', `SodiumPet-${version}-win64.zip`)
const v1 = path.join(root, 'release', `SodiumPet-${version}-win64.7z.001`)
const v2 = path.join(root, 'release', `SodiumPet-${version}-win64.7z.002`)
for (const f of [zip, v1, v2]) {
  if (!fs.existsSync(f)) {
    console.error('缺少产物:', f)
    process.exit(1)
  }
}

console.log(`\n== 发布 ${tag} ==`)
run('git', ['tag', '-a', tag, '-m', `SodiumPet ${tag}`])
run('git', ['push', 'gitee', tag])
run('git', ['push', 'origin', tag])

if (!dryRun && GH_TOKEN) {
  const body = fs.readFileSync(path.join(root, 'docs', `RELEASE-${tag}.md`), 'utf8').replace(/^# .*\n/, '')
  const rel = await api(`https://api.github.com/repos/${GH_REPO}/releases`, {
    method: 'POST',
    headers: ghHeaders(),
    body: JSON.stringify({ tag_name: tag, name: `SodiumPet ${tag}`, body, draft: false, prerelease: false })
  })
  console.log('GitHub release', rel.html_url)
  const assets = await api(`https://api.github.com/repos/${GH_REPO}/releases/${rel.id}/assets`, { headers: ghHeaders() })
  if (!assets.some((a) => a.name === path.basename(zip))) await uploadGhAsset(rel.id, zip)
  console.log('  + win64.zip')
}

if (!dryRun && GT_TOKEN) {
  const body = fs.readFileSync(path.join(root, 'docs', `RELEASE-${tag}.md`), 'utf8').replace(/^# .*\n/, '')
  const rel = await api(`https://gitee.com/api/v5/repos/${GT_REPO}/releases?access_token=${GT_TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag_name: tag, name: `SodiumPet ${tag}`, body, prerelease: false, target_commitish: 'main' })
  })
  console.log('Gitee release', rel.id)
  await uploadGiteeAsset(rel.id, v1)
  console.log('  + 7z.001')
  await uploadGiteeAsset(rel.id, v2)
  console.log('  + 7z.002')
  await pruneGitee()
}

console.log('\n完成。提醒：CI 会自动给 GitHub Release 挂 macOS/Linux 产物。')
