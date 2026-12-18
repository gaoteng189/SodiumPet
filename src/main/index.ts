import { FLAVOR_LABELS, NORMAL_ITEM_NAMES } from '../shared/flavor'
import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  protocol,
  net,
  nativeImage,
  screen,
  globalShortcut,
  type NativeImage
} from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { StateStore } from './stateStore'
import { MediaStore } from './mediaStore'
import { KnowledgeBase } from './knowledge'
import { rollAccident } from '../shared/accidents'
import { ITEMS, itemById, levelOf } from '../shared/petState'
import { barkText } from '../shared/barks'
import { findPreset } from '../shared/dialogue'
import {
  applyCatalog,
  snapshotCatalog,
  getCustomEvents,
  type CustomEventDef,
  type EffectDelta
} from '../shared/catalog'
import { mergeCatalog, type ModFile, validateMod } from '../shared/mod'
import { elementOf } from '../shared/elements'
import { desktopCapturer } from 'electron'
import { shell, dialog } from 'electron'
import * as http from 'node:http'
import { DESIGN_H, DESIGN_W, type PetConfig } from '../shared/petState'
import { pickBark, pickClickBark, type BarkState } from '../shared/barks'
import { ChatService } from './llm'
import { chatEffect, suggestions } from '../shared/dialogue'
import { resolveUnder } from './pathGuard'
import { guardedHandle, guardedOn, hardenWindow, trustContents } from './ipcGuard'

// ---------------------------------------------------------------- 数据目录
// 优先级（都能写才用，逐级回退）：
//   1. SODIUM_PET_HOME 环境变量（想放哪个盘都行）
//   2. 开发环境：E:\SodiumPet
//   3. 升级用户：原来就有存档的目录（E:\SodiumPet 或 %APPDATA%\SodiumPet），避免升级后“丢档”
//   4. 绿色版：exe 同目录（解压到哪，data / cache / skins 就生成在哪）
//   5. 兜底：系统数据目录 → 开发目录
function hasExistingSave(dir: string): boolean {
  try {
    return fs.existsSync(path.join(dir, 'data', 'profiles'))
  } catch {
    return false
  }
}

/** 用户在设置里选过的数据目录（标记文件放在 exe 旁边） */
function readDataDirMarker(): string {
  try {
    const marker = path.join(path.dirname(app.getPath('exe')), 'datadir.txt')
    if (!fs.existsSync(marker)) return ''
    const picked = fs.readFileSync(marker, 'utf8').trim()
    return picked && path.isAbsolute(picked) ? picked : ''
  } catch {
    return ''
  }
}

/**
 * 逐项复制目录。
 * 不用 fs.cpSync：Windows 上 data/ 里有 Chromium 的 lockfile / Singleton 锁，
 * 还有可能被别的进程占用，cpSync 遇到一个就整体抛 EACCES（用户看到的就是这个）。
 * 这里遇到锁文件/符号链接/占用文件就跳过并记录，其余照常复制。
 */
function copyDataDir(src: string, dst: string, skipped: string[], prefix = ''): boolean {
  try {
    fs.mkdirSync(dst, { recursive: true })
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      if (/^(lockfile|Singleton|.probe)/i.test(entry.name)) continue
      const s = path.join(src, entry.name)
      const d = path.join(dst, entry.name)
      const label = prefix ? prefix + '/' + entry.name : entry.name
      try {
        const st = fs.lstatSync(s)
        if (st.isSymbolicLink()) {
          skipped.push(label + '（符号链接）')
          continue
        }
        if (st.isDirectory()) copyDataDir(s, d, skipped, label)
        else fs.copyFileSync(s, d)
      } catch (err) {
        console.warn('[copy] 跳过', s, err)
        skipped.push(label)
      }
    }
    return true
  } catch (err) {
    console.warn('[copy] 目录创建失败', dst, err)
    skipped.push(prefix || dst)
    return false
  }
}

/** 把旧目录的 data / skins 复制到新目录（只复制，不删旧的） */
function migrateInto(target: string, source: string): boolean {
  const skipped: string[] = []
  try {
    copyDataDir(path.join(source, 'data'), path.join(target, 'data'), skipped)
    const skins = path.join(source, 'skins')
    if (fs.existsSync(skins)) copyDataDir(skins, path.join(target, 'skins'), skipped)
    fs.writeFileSync(
      path.join(target, 'data', '.migrated-from.txt'),
      `从 ${source} 迁移于 ${new Date().toISOString()}`,
      'utf8'
    )
    console.log('[pet] 已把旧数据从', source, '复制到', target, skipped.length ? `（跳过 ${skipped.length} 项）` : '')
    return true
  } catch (err) {
    console.warn('[pet] 旧数据迁移失败：', err)
    return false
  }
}

function resolveHome(): string {
  const isWin = process.platform === 'win32'
  const exeDir = isWin ? path.dirname(app.getPath('exe')) : ''
  const appDataDir = path.join(app.getPath('appData'), 'SodiumPet')
  const legacyWinDir = 'E:\\SodiumPet'

  // 老版本用过的目录（有存档才算）
  const legacySaves = [legacyWinDir, appDataDir].filter(hasExistingSave)
  const marker = readDataDirMarker()

  const installedMarker = isWin && app.isPackaged && fs.existsSync(path.join(exeDir, 'installed.marker'))
  // 安装版：数据放 %APPDATA%，安装目录只放程序，覆盖安装和卸载都不会动存档
  if (installedMarker) {
    if (!hasExistingSave(appDataDir) && hasExistingSave(exeDir)) {
      try {
        fs.mkdirSync(appDataDir, { recursive: true })
        for (const sub of ['data', 'skins', 'save', 'cache']) {
          const src = path.join(exeDir, sub)
          if (fs.existsSync(src)) {
            fs.cpSync(src, path.join(appDataDir, sub), { recursive: true, force: true })
          }
        }
        console.log('[pet] 安装版：已把安装目录的数据迁移到', appDataDir)
      } catch (err) {
        console.warn('[pet] 数据迁移失败，继续用安装目录', err)
      }
    }
  }

  const candidates: string[] = [process.env.SODIUM_PET_HOME as string, marker]
  if (installedMarker) candidates.push(appDataDir)
  if (!app.isPackaged && isWin) candidates.push(legacyWinDir)

  if (isWin && app.isPackaged) {
    // 绿色版：exe 同目录优先。
    // 但如果 exe 目录是新的、旧目录里有存档，先把旧数据复制过来（保留旧目录），
    // 复制失败才回退去用旧目录，避免“升级丢档”。
    if (!hasExistingSave(exeDir) && legacySaves.length > 0) {
      if (!migrateInto(exeDir, legacySaves[0])) candidates.push(...legacySaves)
    }
    candidates.push(exeDir)
  }

  candidates.push(...legacySaves, appDataDir, path.join(app.getAppPath(), '.devdata'))

  for (const dir of candidates.filter(Boolean)) {
    try {
      fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
      const probe = path.join(dir, 'data', '.probe')
      fs.writeFileSync(probe, 'ok')
      fs.unlinkSync(probe)
      return dir
    } catch {
      // 试下一个
    }
  }
  return app.getPath('userData')
}

const HOME = resolveHome()
try {
  app.setPath('userData', path.join(HOME, 'data'))
  app.setPath('sessionData', path.join(HOME, 'cache'))
  app.setPath('logs', path.join(HOME, 'logs'))
  fs.mkdirSync(path.join(HOME, 'logs'), { recursive: true })
} catch {
  // 极端情况下继续用默认路径
}

// ---------------------------------------------------------------- 自定义协议
// pet://skins/<id>/...  -> <HOME>/skins（首次运行从内置皮肤播种）
// pet://lib/<file>       -> node_modules/live2dcubismcore/<file>
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pet',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

const APP_DIR = app.getAppPath()
let mainWindow: BrowserWindow | null = null
let panelWindow: BrowserWindow | null = null
let bubbleWindow: BrowserWindow | null = null
let bubbleTimer: NodeJS.Timeout | null = null
let tray: Tray | null = null
let quitting = false

function sanitizeId(name: string): string {
  const s = String(name).replace(/[\\/:*?"<>|]/g, '_').trim()
  return s || 'default'
}

function profileRoot(): string {
  return path.join(HOME, 'data', 'profiles', profileId)
}

/**
 * 立即清理 save/ 下不再对应任何档案的 json。
 * （档案改名 / 删除后，旧文件不该继续留在镜像目录里）
 */
function pruneSaveMirror(): void {
  try {
    const saveDir = path.join(HOME, 'save')
    const profDir = path.join(HOME, 'data', 'profiles')
    if (!fs.existsSync(profDir)) return
    fs.mkdirSync(saveDir, { recursive: true })
    const expected = new Set<string>()
    for (const id of fs.readdirSync(profDir)) {
      expected.add(id + '.json')
      try {
        const meta = JSON.parse(
          fs.readFileSync(path.join(profDir, id, 'profile.json'), 'utf8')
        ) as { name?: string }
        if (meta.name) {
          const name = String(meta.name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
          if (name) expected.add(name + '.json')
        }
      } catch {
        /* 用 id */
      }
    }
    for (const f of fs.readdirSync(saveDir)) {
      if (!f.toLowerCase().endsWith('.json')) continue
      if (expected.has(f)) continue
      try {
        fs.rmSync(path.join(saveDir, f), { force: true })
      } catch {
        /* 忽略单个失败 */
      }
    }
  } catch (err) {
    console.warn('[save] 镜像清理失败', err)
  }
}

function readProfileFromConfig(): string {
  try {
    const raw = fs.readFileSync(path.join(HOME, 'data', 'config.json'), 'utf8')
    const cfg = JSON.parse(raw) as { profile?: string }
    return sanitizeId(cfg.profile || '')
  } catch {
    return ''
  }
}

// 旧版数据迁移进 profiles/default
function migrateLegacyData(): void {
  const baseDir = path.join(HOME, 'data')
  const profilesDir = path.join(baseDir, 'profiles')
  if (fs.existsSync(profilesDir)) return
  if (!fs.existsSync(path.join(baseDir, 'save.json'))) return
  const target = path.join(profilesDir, 'default')
  fs.mkdirSync(target, { recursive: true })
  for (const item of ['save.json', 'photos.json', 'files.json']) {
    const src = path.join(baseDir, item)
    if (fs.existsSync(src)) fs.renameSync(src, path.join(target, item))
  }
  {
    const srcCfg = path.join(baseDir, 'config.json')
    if (fs.existsSync(srcCfg)) fs.copyFileSync(srcCfg, path.join(target, 'config.json'))
  }
  for (const dir of ['photos', 'files', 'knowledge', 'workspace']) {
    const src = path.join(baseDir, dir)
    if (fs.existsSync(src)) fs.renameSync(src, path.join(target, dir))
  }
  console.log('[profile] 旧数据已迁移到 profiles/default')
}

migrateLegacyData()

// 载入用户编辑过的物品 / 活动目录
try {
  const catalogPath = path.join(HOME, 'data', 'catalog.json')
  if (fs.existsSync(catalogPath)) {
    applyCatalog(JSON.parse(fs.readFileSync(catalogPath, 'utf8')))
    console.log('[catalog] 已加载用户目录')
  }
} catch (err) {
  console.error('[catalog] 读取失败', err)
}

// 应用 MOD（data/mods/*.json）
try {
  const modsDir = path.join(HOME, 'data', 'mods')
  fs.mkdirSync(modsDir, { recursive: true })
  let merged = snapshotCatalog()
  for (const f of fs.readdirSync(modsDir).filter((n) => n.endsWith('.json'))) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(modsDir, f), 'utf8'))
      const checked = validateMod(parsed)
      if (!checked.ok || !checked.mod) {
        console.warn('[mod] 跳过无效 MOD', f, checked.error)
        continue
      }
      merged = mergeCatalog({ items: merged.items ?? [], jobs: merged.jobs ?? [] }, checked.mod)
    } catch (err) {
      console.error('[mod] 加载失败', f, err)
    }
  }
  applyCatalog(merged)
  console.log('[mod] 已应用，物品', ITEMS.length, '活动', merged.jobs?.length ?? 0)
} catch (err) {
  console.error('[mod] 目录读取失败', err)
}

const initialProfile = readProfileFromConfig()
let profileId = sanitizeId(initialProfile)
let store = new StateStore(profileRoot())
let media = new MediaStore(profileRoot())
let kb = new KnowledgeBase(profileRoot())
fs.mkdirSync(path.join(HOME, 'data', 'profiles'), { recursive: true })
store.setConfig({ profile: profileId })
const chatService = new ChatService(() => store.getLlm(), () => store.snapshot())

function bundledDir(name: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(APP_DIR, 'assets', name)
}

function bundledSkins(): string {
  return bundledDir('skins')
}

/** 一个皮肤是否完整：skin.json + Live2D 三件套（或 sprite/static 的入口文件）都在 */
function skinLooksComplete(dir: string): boolean {
  try {
    const manifestPath = path.join(dir, 'skin.json')
    if (!fs.existsSync(manifestPath)) return false
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      avatar?: { type?: string; entry?: string }
      states?: Record<string, { image?: string }>
    }
    const entry = manifest.avatar?.entry
    if (entry && !fs.existsSync(path.join(dir, entry))) return false
    if (manifest.avatar?.type === 'live2d') {
      const moc = path.join(dir, 'model.moc3')
      if (fs.existsSync(moc) === false && !fs.readdirSync(dir).some((f) => f.endsWith('.moc3'))) return false
    }
    return true
  } catch {
    return false
  }
}

/**
 * 皮肤目录自愈：不再「目录存在就跳过」。
 * 逐个内置皮肤检查，缺文件就从安装包补；安装包本身缺失时给出明确错误。
 */
function ensureSkins(force = false): { ok: boolean; repaired: string[]; missing: string[]; error?: string } {
  const src = bundledSkins()
  const dst = userSkins()
  const repaired: string[] = []
  const missing: string[] = []

  if (!fs.existsSync(src)) {
    console.error('[skins] 安装包缺少皮肤目录:', src)
    return { ok: false, repaired, missing, error: `安装包缺少皮肤目录 ${src}` }
  }

  let names: string[] = []
  try {
    names = fs.readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch (err) {
    return { ok: false, repaired, missing, error: String(err) }
  }

  for (const name of names) {
    const target = path.join(dst, name)
    if (!force && skinLooksComplete(target)) continue
    try {
      fs.cpSync(path.join(src, name), target, { recursive: true, force: true })
      if (skinLooksComplete(target)) repaired.push(name)
      else missing.push(name)
    } catch (err) {
      console.warn('[skins] 复制失败', name, err)
      missing.push(name)
    }
  }
  if (repaired.length) console.log('[skins] 已修复/补齐:', repaired.join(', '))
  if (missing.length) console.warn('[skins] 仍不完整:', missing.join(', '))
  return { ok: missing.length === 0, repaired, missing }
}

function userSkins(): string {
  const dir = path.join(HOME, 'skins')
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {
    /* 忽略 */
  }
  return dir
}

function libRoot(): string {
  return bundledDir('lib')
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * pet:// 各宿主允许的扩展名白名单。
 *
 * 背景：CSP 的 script-src 必须包含 pet:（Live2D 核心库以 <script> 方式从
 * pet://lib/ 加载，去掉会导致模型完全不加载），因此无法在 CSP 层禁止脚本。
 * 改为在协议层按「宿主 + 扩展名」限制，使 skins / photos / data 这些
 * 用户可写目录无法提供 .html / .js / .mjs 等可执行内容。
 */
const HOST_EXT_ALLOW: Record<string, string[]> = {
  // 皮肤：模型本体、贴图、配置
  skins: ['.json', '.png', '.jpg', '.jpeg', '.webp', '.moc3', '.wav', '.mp3', '.ogg'],
  // 内置贴纸：只读，仅图片
  stickers: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'],
  // 用户图库：仅图片
  photos: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'],
  // 应用数据：图标等图片 + 配置 + 文本
  data: ['.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.txt', '.md', '.css'],
  // Live2D 运行时核心库（打包资源，非用户可写）
  lib: ['.js', '.mjs', '.wasm', '.json']
}

function isAllowedForHost(host: string, abs: string): boolean {
  const allow = HOST_EXT_ALLOW[host]
  if (!allow) return true
  const ext = path.extname(abs).toLowerCase()
  // 无扩展名文件一律拒绝（避免绕过白名单）
  if (!ext) return false
  return allow.includes(ext)
}

function registerProtocol(): void {
  protocol.handle('pet', async (request) => {
    try {
      const url = new URL(request.url)
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      let abs: string
      let root: string
      if (url.host === 'skins') {
        abs = path.join(userSkins(), rel)
        root = userSkins()
        if (!fs.existsSync(abs)) {
          // 皮肤文件缺失时先尝试自愈一次（杀软隔离 / 解压不完整都能救回来）
          ensureSkins()
        }
      } else if (url.host === 'lib') {
        abs = path.join(libRoot(), rel)
        root = libRoot()
      } else if (url.host === 'photos') {
        abs = path.join(media.photoDir, rel)
        root = media.photoDir
      } else if (url.host === 'stickers') {
        const dir = bundledDir('stickers')
        abs = path.join(dir, rel)
        root = dir
      } else if (url.host === 'music') {
        const resolved = resolveMusicFile(rel)
        if (!resolved) return new Response('no music dir', { status: 404 })
        abs = resolved
        root = path.dirname(resolved)
      } else if (url.host === 'data') {
        abs = path.join(HOME, 'data', rel)
        root = path.join(HOME, 'data')
      } else {
        return new Response('not found', { status: 404 })
      }
      if (!isInside(root, abs)) return new Response('forbidden', { status: 403 })

      // 皮肤/图库/贴纸等目录允许用户自行放入文件，
      // 若直接把 .html/.js 交给渲染进程，会被当作可执行脚本加载。
      // 此处按宿主类型做扩展名白名单。
      if (!isAllowedForHost(url.host, abs)) return new Response('forbidden', { status: 403 })

      // 音频需要 Range 支持，才能拖动进度条 / 正常播放
      if (url.host === 'music' && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const data = fs.readFileSync(abs)
        const ext = path.extname(abs).toLowerCase()
        const mime =
          ext === '.mp3'
            ? 'audio/mpeg'
            : ext === '.flac'
              ? 'audio/flac'
              : ext === '.wav'
                ? 'audio/wav'
                : ext === '.ogg'
                  ? 'audio/ogg'
                  : ext === '.m4a' || ext === '.aac'
                    ? 'audio/mp4'
                    : 'application/octet-stream'
        const range = request.headers.get('Range')
        if (range) {
          const m = /bytes=(\d*)-(\d*)/.exec(range)
          const start = m && m[1] ? Number(m[1]) : 0
          const end = m && m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
          const chunk = data.subarray(start, end + 1)
          return new Response(chunk, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Accept-Ranges': 'bytes',
              'Content-Range': `bytes ${start}-${end}/${data.length}`,
              'Content-Length': String(chunk.length)
            }
          })
        }
        return new Response(data, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(data.length)
          }
        })
      }

      if (!fs.existsSync(abs)) {
        // catalog/music 这些首次启动本来就没有，不用刷日志
        const optional = /^\/(catalog|music|photos|files|music-playlist)\.json$/.test(url.pathname)
        if (!optional) console.warn('[pet://] 文件不存在:', url.href)
        return new Response('not found: ' + url.pathname, { status: 404 })
      }
      return await net.fetch(pathToFileURL(abs).toString())
    } catch (err) {
      console.error('[pet://]', err)
      return new Response(`error: ${String(err)}`, { status: 500 })
    }
  })
}

// ---------------------------------------------------------------- 托盘图标
function buildTrayIcon(): NativeImage {
  try {
    const p = path.join(bundledDir('stickers'), '1.0.png')
    if (fs.existsSync(p)) return nativeImage.createFromPath(p).resize({ width: 32, height: 32 })
  } catch {
    /* 回落 */
  }
  const S = 32
  const buf = Buffer.alloc(S * S * 4)
  const c = (S - 1) / 2
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - c, y - c)
      if (d > 13.5) continue
      const edge = d > 11.5
      const i = (y * S + x) * 4
      buf[i] = edge ? 30 : 90
      buf[i + 1] = edge ? 160 : 215
      buf[i + 2] = edge ? 240 : 255
      buf[i + 3] = 255
    }
  }
  return nativeImage.createFromBitmap(buf, { width: S, height: S })
}

// ---------------------------------------------------------------- 主窗口
function stickerIcon(name: string, size = 64): NativeImage | undefined {
  try {
    const p = path.join(bundledDir('stickers'), name)
    if (fs.existsSync(p)) return nativeImage.createFromPath(p).resize({ width: size, height: size })
  } catch {
    /* 忽略 */
  }
  return undefined
}

function appIcon(): NativeImage | undefined {
  try {
    const p = path.join(bundledDir('stickers'), '1.0.png')
    if (fs.existsSync(p)) return nativeImage.createFromPath(p).resize({ width: 256, height: 256 })
  } catch {
    /* 忽略 */
  }
  return undefined
}

function createWindow(): void {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 190
  const height = 450

  mainWindow = new BrowserWindow({ icon: stickerIcon('1.0.png'),
    width,
    height,
    x: Math.round(workArea.x + workArea.width - width - 24),
    y: Math.round(workArea.y + workArea.height - height),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(mainWindow)

  mainWindow.setAlwaysOnTop(true, 'screen-saver')
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))

  mainWindow.once('ready-to-show', () => {
    // 系统 DPI 缩放可能被带进页面，强制 1:1，避免内容被放大/裁切
    mainWindow?.webContents.setZoomFactor(1)
    mainWindow?.show()
    mainWindow?.setAlwaysOnTop(true, 'screen-saver')
  })

  mainWindow.on('show', () => {
    mainWindow?.setAlwaysOnTop(true, 'screen-saver')
    mainWindow?.moveTop()
  })

  // 有些全屏程序会抢置顶，定期重新申明一次（很轻，不影响性能）
  setInterval(() => {
    if (!mainWindow?.isVisible()) return
    mainWindow.setAlwaysOnTop(true, 'screen-saver')
  }, 15000)

  if (process.env.PET_CAPTURE_PET) {
    setTimeout(() => {
      void mainWindow?.webContents.capturePage().then((img) => {
        try {
          fs.writeFileSync(process.env.PET_CAPTURE_PET as string, img.toPNG())
        } catch {
          /* 忽略 */
        }
      })
    }, 7000)
  }

  // 调试：把窗口内容截一张（不受窗口是否被遮挡影响）
  if (process.env.PET_CAPTURE_ONCE) {
    setTimeout(() => {
      say('冒泡测试：你好呀', 8000)
    }, 3200)
    setTimeout(() => {
      showMenu()
    }, 4000)
    setTimeout(() => {
      fs.writeFileSync(
        path.join(HOME, 'data', 'toggle.txt'),
        'shown menu=' + (menuWindow?.isVisible() ?? false) + ' chat=' + (chatBar?.isVisible() ?? false)
      )
    }, 4300)
    setTimeout(() => {
      fs.appendFileSync(
        path.join(HOME, 'data', 'toggle.txt'),
        ' | after-blur menu=' + (menuWindow?.isVisible() ?? false) + ' chat=' + (chatBar?.isVisible() ?? false)
      )
    }, 5500)

    setTimeout(async () => {
      const probe = async (w: any, sel: string): Promise<string> => {
        try {
          return String(
            await w.webContents.executeJavaScript(
              'JSON.stringify({t: document.documentElement.dataset.theme, bg: getComputedStyle(document.querySelector("' + sel + '")).backgroundColor, fg: getComputedStyle(document.querySelector("' + sel + '")).color})'
            )
          )
        } catch (e) {
          return 'ERR'
        }
      }
      const lines = [
        'menu: ' + (await probe(menuWindow, '.menu-bar')),
        'chat: ' + (await probe(chatBar, '.chat-bar')),
        'bubble: ' + (await probe(bubbleWindow, '.bubble-text')),
        'cfgTheme: ' + store.getConfig().theme
      ]
      fs.writeFileSync(path.join(HOME, 'data', 'theme-probe.txt'), lines.join('\n'))
    }, 6400)
    setTimeout(() => {
      toggleMenu()
    }, 6000)
    setTimeout(() => {
      fs.appendFileSync(
        path.join(HOME, 'data', 'toggle.txt'),
        ' | toggled menu=' + (menuWindow?.isVisible() ?? false) + ' chat=' + (chatBar?.isVisible() ?? false)
      )
    }, 6300)
    setTimeout(() => {
      createPanel(process.env.PET_CAPTURE_TAB || undefined)
    }, 7000)
    setTimeout(() => {
      createStorageWindow()
    }, 4000)
    setTimeout(() => {
      createDetailWindow()
    }, 4600)
    setTimeout(() => {
      createEditorWindow()
    }, 5000)
    setTimeout(() => {
      createMusicWindow()
      createLyricWindow()
    }, 5400)
    setTimeout(async () => {
      if (!chatBar) return
      const r = await chatBar.webContents.executeJavaScript(
        "(async () => { const a = await window.pet.getChatPresets(); const before = a.presets.map(p => p.id); const first = a.presets[0]; let after = null; if (first) { await window.pet.chatPreset(first.id); const b = await window.pet.getChatPresets(); after = b.presets.map(p => p.id) } return JSON.stringify({ beforeCount: before.length, before, afterCount: after ? after.length : -1, after }); })()"
      )
      fs.writeFileSync(path.join(HOME, 'data', 'preset-click.txt'), String(r))
      const fb = await chatBar.webContents.executeJavaScript(
        "document.querySelector('.chat-feedback') ? document.querySelector('.chat-feedback').innerText : 'NO-FEEDBACK'"
      )
      fs.writeFileSync(path.join(HOME, 'data', 'chat-feedback.txt'), String(fb))
      if (bubbleWindow) {
        const b = await bubbleWindow.webContents.executeJavaScript(
          "document.querySelector('.bubble-text') ? document.querySelector('.bubble-text').innerText : 'no-bubble'"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'preset-bubble.txt'), String(b))
      // 强制刷新周期，验证重新随机
      if (store['save'].presets) store['save'].presets.cycleAt = Date.now() - 1
      const regen = await chatBar.webContents.executeJavaScript(
        "window.pet.getChatPresets().then(r => JSON.stringify({ count: r.presets.length, ids: r.presets.map(p => p.id) }))"
      )
      fs.writeFileSync(path.join(HOME, 'data', 'preset-regen.txt'), String(regen))
      }
    }, 5900)
    setTimeout(async () => {
      if (!musicWindow) return
      const st = await musicWindow.webContents.executeJavaScript(
        "(async () => { const rows = document.querySelectorAll('.music-row'); if (rows[0]) rows[0].click(); await new Promise(r => setTimeout(r, 2500)); const a = document.querySelector('audio'); return JSON.stringify({ rows: rows.length, attr: a ? a.getAttribute('src') : '', src: a ? a.currentSrc : '', ready: a ? a.readyState : -1, err: a && a.error ? a.error.code + ':' + a.error.message : '', dur: a ? a.duration : -1, paused: a ? a.paused : true }); })()"
      )
      fs.writeFileSync(path.join(HOME, 'data', 'audio-state.txt'), String(st))
    }, 6500)
    setTimeout(() => {
      void (async () => {
        if (!musicWindow) return
        const txt = await musicWindow.webContents.executeJavaScript(
          "document.querySelector('.music') ? document.querySelector('.music').innerText : ''"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'music.txt'), String(txt).slice(0, 400))
        if (lyricWindow) {
          const ly = await lyricWindow.webContents.executeJavaScript(
            "document.querySelector('.lyric-box') ? document.querySelector('.lyric-box').innerText : ''"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'lyric.txt'), String(ly).slice(0, 200))
        }
      })()
    }, 9200)
    setTimeout(() => {
      void (async () => {
        if (!editorWindow) return
        const tabLabels = await editorWindow.webContents.executeJavaScript(
          "JSON.stringify([...document.querySelectorAll('.detail-tabs .set-tab')].map(b => b.textContent.trim()))"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'editor-tabs.txt'), String(tabLabels))
        await editorWindow.webContents.executeJavaScript(
          "(() => { const bs = [...document.querySelectorAll('.detail-tabs .set-tab')]; const t = bs.find(b => b.textContent.trim() === '等级') || bs[2]; t && t.click(); return !!t })()"
        )
        await new Promise((r) => setTimeout(r, 400))
        const txt = await editorWindow.webContents.executeJavaScript(
          "document.querySelector('.editor') ? document.querySelector('.editor').innerText : ''"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'editor.txt'), String(txt).slice(0, 800))
        const stickerCount = await editorWindow.webContents.executeJavaScript(
          "document.querySelectorAll('.sticker-cell').length"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'stickers.txt'), String(stickerCount))
        const catCount = await editorWindow.webContents.executeJavaScript(
          "JSON.stringify({ cells: document.querySelectorAll('.ped-cell').length, zones: document.querySelectorAll('.color-row').length, colors: [0,4,25,28,56,117].map(i => getComputedStyle(document.querySelectorAll('.ped-cell')[i]).backgroundColor) })"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'ped-stats.txt'), String(catCount))
        const shot = await editorWindow.webContents.capturePage()
        fs.writeFileSync(path.join(HOME, 'data', 'editor.png'), shot.toPNG())
      })()
    }, 9000)
    setTimeout(() => {
      void (async () => {
        if (!detailWindow) return
        const txt = await detailWindow.webContents.executeJavaScript(
          "document.querySelector('.detail') ? document.querySelector('.detail').innerText : ''"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'detail.txt'), String(txt).slice(0, 600))
        await detailWindow.webContents.executeJavaScript(
          "[...document.querySelectorAll('.detail-tabs .set-tab')].find(b => b.textContent === '等级预览')?.click()"
        )
        await new Promise((r) => setTimeout(r, 400))
        await detailWindow.webContents.executeJavaScript(
          "[...document.querySelectorAll('.level-mode .set-tab')].find(b => b.textContent.includes('化学'))?.click()"
        )
        await new Promise((r) => setTimeout(r, 300))
        {
          const shot = await detailWindow.webContents.capturePage()
          fs.writeFileSync(path.join(HOME, 'data', 'detail.png'), shot.toPNG())
          const leg = await detailWindow.webContents.executeJavaScript(
            "JSON.stringify([...document.querySelectorAll('.legend-item')].map(x => x.innerText.trim()))"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'legend.txt'), String(leg))
        }
        await new Promise((r) => setTimeout(r, 400))

        const online = await detailWindow.webContents.executeJavaScript(
          "document.querySelector('.element-online') ? document.querySelector('.element-online').innerText : 'NO-ONLINE-BLOCK'"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'online.txt'), String(online).slice(0, 500))
        await new Promise((r) => setTimeout(r, 500))
        const lvTxt = await detailWindow.webContents.executeJavaScript(
          "document.querySelector('.detail').innerText"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'levels.txt'), String(lvTxt).slice(0, 1200))
        const style = await detailWindow.webContents.executeJavaScript(
          "JSON.stringify({theme: document.documentElement.dataset.theme, row: document.querySelector('.row-title') ? getComputedStyle(document.querySelector('.row-title')).color : 'none', mini: document.querySelector('.mini') ? getComputedStyle(document.querySelector('.mini')).backgroundColor : 'none'})"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'detail-style.txt'), String(style))
      })()
    }, 8600)
    setTimeout(() => {
      void (async () => {
        if (!storageWindow) return
        const txt = await storageWindow.webContents.executeJavaScript(
          "document.querySelector('.storage') ? document.querySelector('.storage').innerText : ''"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'storage.txt'), String(txt).slice(0, 800))
      })()
    }, 8000)
    setTimeout(async () => {
      try {
        if (panelWindow) {
          const img = await panelWindow.webContents.capturePage()
          fs.writeFileSync(path.join(HOME, 'data', 'panel.png'), img.toPNG())
          const txt = await panelWindow.webContents.executeJavaScript(
            "document.querySelector('.panel') ? document.querySelector('.panel').innerText : ''"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'panel.txt'), String(txt).slice(0, 2000))
          const iconCount = await panelWindow.webContents.executeJavaScript(
            "document.querySelectorAll('img.tab-icon').length + '/' + [...document.querySelectorAll('img.tab-icon')].map(i => i.src.split('stickers/')[1] || i.src).join(',')"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'tabicons.txt'), String(iconCount))
          const photoInfo = await panelWindow.webContents.executeJavaScript(
            "document.querySelector('.photo') ? document.querySelector('.photo').naturalWidth + 'x' + document.querySelector('.photo').naturalHeight : 'no-img'"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'photo.txt'), String(photoInfo))
        }
        if (bubbleWindow) {
          const img3 = await bubbleWindow.webContents.capturePage()
          fs.writeFileSync(path.join(HOME, 'data', 'bubble.png'), img3.toPNG())
          const txt = await bubbleWindow.webContents.executeJavaScript(
            "document.querySelector('.bubble-text') ? document.querySelector('.bubble-text').innerText : ''"
          )
          fs.writeFileSync(path.join(HOME, 'data', 'bubble.txt'), String(txt))
        }
        if (menuWindow && menuWindow.isVisible()) {
          const img4 = await menuWindow.webContents.capturePage()
          fs.writeFileSync(path.join(HOME, 'data', 'menu.png'), img4.toPNG())
        }
        if (chatBar && chatBar.isVisible()) {
          const img5 = await chatBar.webContents.capturePage()
          fs.writeFileSync(path.join(HOME, 'data', 'chatbar.png'), img5.toPNG())
        }
        const img2 = await mainWindow!.webContents.capturePage()
        fs.writeFileSync(path.join(HOME, 'data', 'capture.png'), img2.toPNG())
        const diag = await mainWindow!.webContents.executeJavaScript(
          "JSON.stringify({ body: document.body.innerText.slice(0,200), err: document.querySelector('.pet-error') ? document.querySelector('.pet-error').textContent : '', canvas: !!document.querySelector('canvas'), hint: document.querySelector('.pet-hint') ? document.querySelector('.pet-hint').textContent : '' })"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'diag.txt'), String(diag))
        const probe = await mainWindow!.webContents.executeJavaScript(
          "fetch('pet://skins/xiaona/skin.json').then(r => 'skin-ok ' + r.status).catch(e => 'skin-FAIL ' + e.message)"
        )
        fs.writeFileSync(path.join(HOME, 'data', 'probe.txt'), String(probe))
        const petTxt = await mainWindow!.webContents.executeJavaScript('document.body.innerText')
        fs.writeFileSync(path.join(HOME, 'data', 'pet.txt'), String(petTxt).slice(0, 400))
        {
          const size = img2.getSize()
          const buf = img2.toBitmap()
          let minX = 1e9
          let minY = 1e9
          let maxX = -1
          let maxY = -1
          for (let y = 0; y < size.height; y++) {
            for (let x = 0; x < size.width; x++) {
              if (buf[(y * size.width + x) * 4 + 3] > 16) {
                if (x < minX) minX = x
                if (x > maxX) maxX = x
                if (y < minY) minY = y
                if (y > maxY) maxY = y
              }
            }
          }
          fs.writeFileSync(
            path.join(HOME, 'data', 'bbox.txt'),
            `bbox=(${minX},${minY})-(${maxX},${maxY}) in ${size.width}x${size.height}`
          )
        }
        console.log('[debug] capture saved')
      } catch (err) {
        console.error('[debug] capture failed', err)
      }
    }, 8000)
  }

  // 诊断：让窗口自己来回移动，观察视口是否被重新计算
  if (process.env.PET_DRAG_TEST) {
    setTimeout(() => {
      let dir = 1
      let n = 0
      const timer = setInterval(() => {
        if (!mainWindow) return
        const [x, y] = mainWindow.getPosition()
        mainWindow.setPosition(x + dir * 12, y)
        n += 1
        if (n % 10 === 0) dir *= -1
        if (n > 40) clearInterval(timer)
      }, 50)
    }, 3000)
  }

  mainWindow.on('resize', () => {
    console.log('[main] window resized ->', mainWindow?.getSize(), 'dpr=', screen.getPrimaryDisplay().scaleFactor)
    // 窗口尺寸变了，气泡必须跟着重新居中，否则会看起来"模型跑到气泡左边"
    positionBubble()
    positionChatBar()
  })
  mainWindow.on('move', () => {
    if (bubbleWindow?.isVisible()) positionBubble()
    if (chatBar?.isVisible()) positionChatBar()
    if (menuWindow?.isVisible()) positionMenu()
  })

  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.webContents.on('console-message', (_e, _level, message) => {
    console.log('[renderer]', message)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

let previewWindow: BrowserWindow | null = null
function openSkinPreview(skinId: string): void {
  if (previewWindow && !previewWindow.isDestroyed()) previewWindow.close()
  previewWindow = new BrowserWindow({
    width: 300,
    height: 640,
    show: false,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(previewWindow)
  previewWindow.setAlwaysOnTop(true, 'screen-saver')
  previewWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'preview', skin: skinId }
  })
  previewWindow.once('ready-to-show', () => previewWindow?.show())
  previewWindow.on('closed', () => {
    previewWindow = null
  })
}

// ---------------------------------------------------------------- 外观配置
// 设计稿是 288×678 CSS；窗口尺寸 = 设计尺寸 × scale − 裁剪量。
// 这台机器上 CSS 像素是 DIP 的 1.5 倍，所以再除 1.5。
const CSS_PER_DIP = 1

function applyConfig(cfg: PetConfig): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const width = Math.max(80, Math.round(DESIGN_W * cfg.scale - cfg.cropLeft - cfg.cropRight))
  const height = Math.max(80, Math.round(DESIGN_H * cfg.scale - cfg.cropTop - cfg.cropBottom))
  const b = mainWindow.getBounds()
  // 右下角锚定，缩放/裁剪时不会跑位
  mainWindow.setBounds({
    x: Math.round(b.x + (b.width - width)),
    y: Math.round(b.y + (b.height - height)),
    width,
    height
  })
  try {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.autoStart })
  } catch (err) {
    console.warn('[autostart] 设置失败', err)
  }
  mainWindow.setAlwaysOnTop(cfg.topmost, 'screen-saver')
  mainWindow.setIgnoreMouseEvents(
    cfg.clickThrough,
    process.platform === 'linux' ? undefined : { forward: true }
  )
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('pet:config:update', cfg)
  }
  try {
    const fv = currentFlavor()
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:flavor', fv)
    }
  } catch {
    /* 忽略 */
  }
  positionChatBar()
  if (bubbleWindow?.isVisible()) positionBubble()
  if (menuWindow?.isVisible()) positionMenu()
}

// ---------------------------------------------------------------- 气泡窗口
const barkState: BarkState = { lastSaid: {} }
let bubbleReady = false
let pendingBubble: { text: string; duration: number } | null = null
let streamBuffer: Array<{ channel: string; payload: unknown }> | null = null
let currentBubble: { text: string; duration: number; at: number } | null = null

function createBubbleWindow(): void {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) return
  bubbleWindow = new BrowserWindow({ icon: stickerIcon('2.0.png'),
    width: 440,
    height: 96,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(bubbleWindow)
  bubbleWindow.setIgnoreMouseEvents(true, { forward: true })
  bubbleWindow.setAlwaysOnTop(true, 'screen-saver')
  bubbleWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'bubble' }
  })
  bubbleReady = false
  bubbleWindow.webContents.on('did-finish-load', () => {
    bubbleReady = true
    if (pendingBubble) {
      bubbleWindow?.webContents.send('pet:bubble', pendingBubble)
      pendingBubble = null
    }
    if (streamBuffer) {
      for (const item of streamBuffer) {
        bubbleWindow?.webContents.send(item.channel, item.payload)
      }
      streamBuffer = null
    }
  })
  bubbleWindow.on('closed', () => {
    bubbleWindow = null
    bubbleReady = false
  })
}

let lastAutoBuyAt = 0

function positionBubble(): void {
  if (!mainWindow || !bubbleWindow) return
  const b = mainWindow.getBounds()
  const h = bubbleWindow.getBounds().height
  bubbleWindow.setBounds({
    x: Math.round(b.x + (b.width - 440) / 2),
    y: b.y - (h - 10),
    width: 440,
    height: h
  })
}

let petHidden = false

function say(text: string, duration = 6500): void {
  // 托盘隐藏桌宠后不再弹随机气泡
  if (petHidden || (mainWindow && !mainWindow.isVisible())) return
  createBubbleWindow()
  bubbleWindow?.setBounds({ width: 440, height: 96 })
  positionBubble()
  const payload = { text, duration }
  currentBubble = { text, duration, at: Date.now() }
  if (bubbleReady) {
    bubbleWindow?.webContents.send('pet:bubble', payload)
  } else {
    pendingBubble = payload
  }
  bubbleWindow?.setAlwaysOnTop(true, 'screen-saver')
  bubbleWindow?.showInactive()
  bubbleWindow?.moveTop()
  if (bubbleTimer) clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(() => bubbleWindow?.hide(), duration)
}

let bubbleStreamLen = 0

function sendBubbleStream(channel: string, payload?: unknown): void {
  if (!bubbleWindow) return
  if (bubbleReady) {
    bubbleWindow.webContents.send(channel, payload)
  } else {
    if (!streamBuffer) streamBuffer = []
    streamBuffer.push({ channel, payload })
  }
}

function bubbleStreamStart(): void {
  if (petHidden || (mainWindow && !mainWindow.isVisible())) {
    bubbleStreamLen = 0
    hiddenStream = true
    return
  }
  createBubbleWindow()
  bubbleStreamLen = 0
  if (bubbleTimer) clearTimeout(bubbleTimer)
  bubbleWindow?.setBounds({ width: 440, height: 96 })
  positionBubble()
  bubbleWindow?.showInactive()
  sendBubbleStream('pet:bubble:stream:start')
}

function bubbleStreamChunk(chunk: string): void {
  if (!bubbleWindow) return
  bubbleStreamLen += chunk.length
  const lines = Math.ceil(bubbleStreamLen / 22)
  const h = Math.min(300, Math.max(96, 44 + lines * 26))
  const b = mainWindow?.getBounds()
  if (b) {
    bubbleWindow.setBounds({
      x: Math.round(b.x + (b.width - 440) / 2),
      y: b.y - (h - 10),
      width: 440,
      height: h
    })
  }
  sendBubbleStream('pet:bubble:stream:chunk', { text: chunk })
}

let hiddenStream = false

function bubbleStreamEnd(full: string): void {
  if (lastChatUser) {
    appendChatHistory('user', lastChatUser)
    appendChatHistory('assistant', full)
    lastChatUser = ''
  }
  const duration = Math.min(20_000, 2500 + full.length * 90)
  if (hiddenStream) {
    hiddenStream = false
    return
  }
  sendBubbleStream('pet:bubble:stream:end', { duration })
  if (bubbleTimer) clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(() => bubbleWindow?.hide(), duration)
}

function dailySpecial(): { itemId: string; price: number; day: string } {
  const day = new Date().toISOString().slice(0, 10)
  let h = 0
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) % 100000
  const item = ITEMS[h % ITEMS.length]
  return { itemId: item.id, price: Math.round(item.price * 0.7), day }
}

async function webSearchBing(q: string): Promise<string> {
  try {
    const res = await fetch(
      'https://cn.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=zh-hans',
      {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
      }
    )
    if (!res.ok) return ''
    const html = await res.text()
    const items: string[] = []
    const re = /<li class="b_algo"[\s\S]*?<h2><a[^>]*href="[^"]*"[^>]*>([\s\S]*?)<\/a><\/h2>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/g
    let m
    let n = 0
    while ((m = re.exec(html)) !== null && n < 4) {
      const title = m[1].replace(/<[^>]+>/g, '').replace(/&[a-z]+;/gi, ' ').trim()
      const snip = m[2].replace(/<[^>]+>/g, '').replace(/&[a-z]+;/gi, ' ').trim()
      if (title || snip) items.push((title ? title + '：' : '') + snip)
      n++
    }
    return items.join('\n').slice(0, 1500)
  } catch (err) {
    console.warn('[web] bing 失败', err)
    return ''
  }
}

async function webSearch(q: string): Promise<string> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return ''
    const json = (await res.json()) as {
      AbstractText?: string
      RelatedTopics?: Array<string | { Text?: string }>
    }
    const parts: string[] = []
    if (json.AbstractText) parts.push(json.AbstractText)
    for (const r of (json.RelatedTopics ?? []).slice(0, 4)) {
      if (typeof r === 'string') parts.push(r)
      else if (r?.Text) parts.push(r.Text)
    }
    return parts.join('\n').slice(0, 1500)
  } catch (err) {
    console.warn('[web] 搜索失败', err)
    return ''
  }
}

// 统一搜索：DDG 失败再试 Bing
async function webSearchAll(q: string): Promise<string> {
  const r1 = await webSearch(q)
  if (r1) return r1
  return webSearchBing(q)
}

// 清洗联网搜索到的元素描述：去掉百科样板文/广告/「阅读更多」，按句子截断
function cleanElementInfo(raw: string): string {
  // 去掉网页残留：HTML 标签、实体（含 &#0183; 这类）、引用角标、日期、来源后缀
  const junk = /(百度百科|维基百科|内容开放|自由的网络百科全书|服务所有互联网用户|中文知识性百科|广告|下载|客户端|官网|淘宝|京东|优惠|小说|游戏|视频|直播|阅读更多|展开|收起|查看更多|进入词条|播报|周报|行情|股价|期货|涨|跌|价格|市值|公告|采购|招标)/
  const text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#\d+;/g, ' ')
    .replace(/&[a-zA-Z#0-9]{1,8};/g, ' ')
    .replace(/\[[0-9]{1,3}\]/g, ' ')
    .replace(/\([^)]{0,24}?(19|20)\d{2}[^)]{0,24}?\)/g, ' ')
    .replace(/(19|20)\d{2}年\d{1,2}月\d{1,2}日/g, ' ')
    .replace(/_?百度百科/g, ' ')
    .replace(/[-—–]\s*知乎/g, ' ')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\.{2,}|…+/g, '。')
    .replace(/[：:]\s*[；;]/g, '；')
    .replace(/[；;]\s*[：:]/g, '；')
    .replace(/。{2,}/g, '。')
    .replace(/\s+/g, ' ')
    .trim()
  const sentences = text
    .split(/(?<=[。！？；.!?])/)
    .map((s) => s.trim())
    .map((s) => {
      // 「钠（金属元素）：钠（Sodium…）」这类来源前缀去掉
      const colon = s.indexOf('：')
      let out = colon > 0 && colon <= 24 ? s.slice(colon + 1).trim() : s
      // 去掉「1、」「2.」这类列表序号
      out = out.replace(/^\d+[、.．]\s*/, '')
      return out
    })
    // 丢掉来源被截断的半句（不以句末标点结尾的）
    .filter((s) => s.length >= 8 && /[。！？；.!?]$/.test(s) && !junk.test(s))
  // 按「像不像元素介绍」打分，挑最相关的几句，再按原顺序拼回去
  const looksLikeInfo = (s: string): number => {
    let score = 0
    if (/元素符号|是一种|原子序数|相对原子质量|熔点|沸点|密度|硬度|单质|金属/.test(s)) score += 3
    if (/化学性质|物理性质|用途|应用|反应|化合物/.test(s)) score += 2
    if (/摄入|危害|安全|有毒/.test(s)) score += 1
    return score
  }
  const ranked = sentences
    .map((s, i) => ({ s, i, score: looksLikeInfo(s) }))
    .filter((x) => x.score > 0 && !/[将以和与的及或]$/.test(x.s.replace(/[。！？；.!?]$/, '')))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 4)
    .sort((a, b) => a.i - b.i)
  const seen = new Set<string>()
  const picked: string[] = []
  let len = 0
  for (const x of ranked) {
    const key = x.s.slice(0, 24)
    if (seen.has(key)) continue
    if (len + x.s.length > 420 && picked.length >= 2) break
    seen.add(key)
    picked.push(x.s)
    len += x.s.length
  }
  let out = picked.join('').trim()
  if (!out) return '（没搜到干净的资料，稍后再试）'
  if (out.length > 420) {
    const cut = out.slice(0, 420)
    const last = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('！'), cut.lastIndexOf('？'))
    out = last > 80 ? cut.slice(0, last + 1) : cut + '…'
  }
  return out
}

async function captureScreenDataUrl(): Promise<string> {
  try {
    const { screen } = await import('electron')
    const d = screen.getPrimaryDisplay()
    // 部分 Windows 机器给固定 1280x720 会拿到空缩略图，按主屏实际分辨率请求
    const size = { width: Math.round(d.size.width), height: Math.round(d.size.height) }
    for (const thumbnailSize of [size, { width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize })
      if (!sources.length) continue
      const img = sources[0].thumbnail
      if (img.isEmpty()) continue
      const png = img.toPNG()
      if (!png.length) continue
      return 'data:image/png;base64,' + png.toString('base64')
    }
    return ''
  } catch (err) {
    console.warn('[screen] 截屏失败', err)
    return ''
  }
}

function imageToDataUrl(file: string): string {
  try {
    const ext = file.toLowerCase().match(/\.(png|jpe?g|gif|webp|bmp)$/)?.[1] ?? 'png'
    const mime = ext === 'jpg' ? 'jpeg' : ext
    return 'data:image/' + mime + ';base64,' + fs.readFileSync(file).toString('base64')
  } catch {
    return ''
  }
}

async function capturePhoto(): Promise<void> {
  try {
    const img = await mainWindow!.webContents.capturePage()
    const name = `photo-${Date.now()}.png`
    fs.writeFileSync(path.join(media.photoDir, name), img.toPNG())
    media.addPhoto(name)
    store['save'].counters['photo:capture'] = (store['save'].counters['photo:capture'] ?? 0) + 1
    store.checkAchievements()
    broadcastMedia()
    say('（摆了个姿势）拍好了！ (๑•̀ㅂ•́)و✧', 5000)
  } catch (err) {
    console.error('[photo] 拍照失败', err)
  }
}

function broadcastMedia(): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue
    w.webContents.send('pet:photos:update', media.photos)
    w.webContents.send('pet:files:update', media.files)
  }
}

let nextBarkAt = Date.now() + 25_000

interface ActiveEvent {
  id: string
  until: number
  kind: 'water' | 'custom'
  label?: string
  onResolve?: EffectDelta
  onTimeout?: EffectDelta
  resolveText?: string
  timeoutText?: string
  /** 编辑模式里的预览：只走气泡和提示，不改数值 */
  preview?: boolean
}
let activeEvent: ActiveEvent | null = null
let nextEventAt = Date.now() + 120_000

/** 把数值增量格式化成「心情 +8 · 氧化 -12」 */
function formatEffect(e?: EffectDelta): string {
  if (!e) return ''
  const normal = currentFlavor() === 'normal'
  const names: Array<[keyof EffectDelta, string]> = [
    ['mood', '心情'],
    ['bond', '好感度'],
    ['electron', normal ? '精力' : '电子'],
    ['satiety', normal ? '饱食' : '饱食'],
    ['oxidation', normal ? '脏污度' : '氧化度'],
    ['paraffin', normal ? '口渴' : '石蜡']
  ]
  return names
    .filter(([k]) => typeof e[k] === 'number' && e[k] !== 0)
    .map(([k, label]) => `${label} ${(e[k] as number) > 0 ? '+' : ''}${e[k]}`)
    .join(' · ')
}
let lastChargeBark = 0

function startWaterEvent(): void {
  if (activeEvent) return
  const id = String(Date.now())
  activeEvent = { id, until: Date.now() + 10_000, kind: 'water' }
  mainWindow?.webContents.send('pet:event', { id, type: 'water', until: activeEvent.until })
  mainWindow?.webContents.send('pet:motion', 'shake')
  say(
      currentFlavor() === 'normal'
        ? '（惊慌）桌上怎么会有水？！呜哇，快帮我擦干！(＞﹏＜)'
        : '（惊慌）桌上怎么有水？！呜哇，快帮我擦干！(＞﹏＜)',
      6000
    )
  setTimeout(() => {
    if (activeEvent?.id === id) {
      activeEvent = null
      store.applyChatEffect({ mood: -10, oxidation: 15 })
      mainWindow?.webContents.send('pet:toast', '没来得及擦：心情 -10 · 氧化 +15')
      mainWindow?.webContents.send('pet:event', null)
      say('（低头看了看手臂）呜……还是沾到了，表面有点发灰 (´･ω･)  ', 7000)
    }
  }, 10_000)
}

/** 用户自定义突发事件：到点触发，点击 = 完成，超时按惩罚结算 */
function fireCustomEvent(ev: CustomEventDef, preview = false): void {
  if (activeEvent) return
  const id = 'custom-' + Date.now().toString(36)
  const duration = Math.max(5, Math.min(600, Number(ev.durationSec) || 15))
  activeEvent = {
    id,
    until: Date.now() + duration * 1000,
    kind: 'custom',
    label: ev.name,
    onResolve: ev.onResolve ?? {},
    onTimeout: ev.onTimeout ?? {},
    resolveText: ev.resolveText,
    timeoutText: ev.timeoutText,
    preview
  }
  mainWindow?.webContents.send('pet:event', {
    id,
    type: 'custom',
    label: ev.name,
    icon: ev.icon,
    until: activeEvent.until
  })
  say(ev.text || ('（' + ev.name + '）'), Math.min(duration * 1000, 7000))
  setTimeout(() => {
    if (activeEvent?.id !== id) return
    const current = activeEvent
    activeEvent = null
    const eff = current.onTimeout ?? {}
    if (!current.preview) store.applyChatEffect(eff)
    mainWindow?.webContents.send(
      'pet:toast',
      (current.preview ? '（预览）' : '') + (ev.name || '事件') + ' 超时：' + (formatEffect(eff) || '没处理')
    )
    mainWindow?.webContents.send('pet:event', null)
    if (ev.timeoutText) say(ev.timeoutText, 6000)
  }, duration * 1000)
}

function startCustomEventLoop(): void {
  const nextAt = new Map<string, number>()
  setInterval(() => {
    if (!store.getConfig().eventsEnabled) return
    const snap = store.snapshot()
    if (snap.sleeping || snap.job) return
    const now = Date.now()
    for (const ev of getCustomEvents()) {
      if (!ev || ev.enabled === false) continue
      const everyMs = Math.max(30_000, (Number(ev.everyMin) || 30) * 60_000)
      let at = nextAt.get(ev.id)
      if (at === undefined) {
        at = now + everyMs * (0.5 + Math.random())
        nextAt.set(ev.id, at)
        continue
      }
      if (now < at) continue
      nextAt.set(ev.id, now + everyMs * (0.5 + Math.random()))
      if (!activeEvent) fireCustomEvent(ev)
    }
  }, 15_000)
}

function scheduleEvents(): void {
  lastJobsDone = store.snapshot().jobsDone
  setInterval(() => {
    const snapNow = store.snapshot()
    if (snapNow.jobsDone > lastJobsDone) {
      lastJobsDone = snapNow.jobsDone
      const acc = rollAccident()
      if (acc) {
        if (store.forgiveAccident()) {
          say(
            '（身后传来老师的声音）「第一次翻车就不罚你了，回去把操作规范抄一遍。」……我记住了 (´-ω-)',
            7000
          )
          return
        }
        store.applyJobPenalty({
          money: acc.money,
          mood: acc.mood,
          oxidation: acc.oxidation
        })
        mainWindow?.webContents.send('pet:motion', 'shake')
        mainWindow?.webContents.send('pet:toast', `${acc.name}：${acc.money ? ' 经费 ' + acc.money : ''}${acc.mood ? ' 心情 ' + acc.mood : ''}`)
        say(acc.bark, 7000)
      }
    }
    // 自动购买：按最紧急的状态需求挑东西，买完立刻用（好感度不作为购买触发条件）
    const cfgNow = store.getConfig()
    if (
      cfgNow.autoBuy &&
      !snapNow.job &&
      !snapNow.sleeping &&
      Date.now() - lastAutoBuyAt > 90_000
    ) {
      const st = snapNow.stats
      const flavorNow = currentFlavor()
      const needs: Array<{ key: 'satiety' | 'paraffin' | 'electron' | 'mood' | 'oxidation'; urgent: number }> = [
        { key: 'satiety', urgent: st.satiety < 30 ? 30 - st.satiety : 0 },
        { key: 'paraffin', urgent: st.paraffin < 25 ? 25 - st.paraffin : 0 },
        { key: 'electron', urgent: st.electron < 25 ? 25 - st.electron : 0 },
        { key: 'mood', urgent: st.mood < 30 ? 30 - st.mood : 0 },
        { key: 'oxidation', urgent: st.oxidation > 70 ? st.oxidation - 70 : 0 }
      ]
      const need = needs.filter((n) => n.urgent > 0).sort((a, b) => b.urgent - a.urgent)[0]
      if (need) {
        const boost = need.key === 'oxidation' ? -1 : 1
        const candidates = ITEMS.filter((it) => {
          if (it.price > snapNow.money) return false
          const v = (it.effects as Record<string, number>)[need.key] ?? 0
          if (boost === 1 ? v <= 0 : v >= 0) return false
          // 别买会明显加重当前最紧急状态的东西
          const ox = (it.effects as Record<string, number>).oxidation ?? 0
          if (ox > 12) return false
          return true
        }).sort((a, b) => {
          const invA = snapNow.inventory[a.id] ?? 0
          const invB = snapNow.inventory[b.id] ?? 0
          if ((invA > 0) !== (invB > 0)) return invA > 0 ? 1 : -1
          return a.price - b.price
        })
        const pick = candidates.length
          ? candidates[Math.floor(Math.random() * Math.min(candidates.length, 4))]
          : null
        if (pick) {
          const bought = store.autoBuy(pick.id)
          if (bought.ok) {
            store.action('use', pick.id)
            lastAutoBuyAt = Date.now()
            const itemName = flavorNow === 'normal' ? (pick.nameNormal ?? pick.name) : pick.name
            const label = FLAVOR_LABELS[flavorNow as 'chemistry' | 'normal'][need.key]
            say('（自己翻出钱包）有点' + label + '的问题，买个' + itemName + '~ (๑´ڡ`๑)', 6000)
          }
        }
      }
    }
    // 作息：到点自动睡觉 / 起床
    const hhmm = new Date().toTimeString().slice(0, 5)
    if (hhmm === cfgNow.sleepAt && !snapNow.sleeping && !snapNow.job) {
      store.action('sleep')
      say('（看了眼时间）到点了，我去睡啦，晚安~ (。-ω-)zzz', 6000)
    } else if (hhmm === cfgNow.wakeAt && snapNow.sleeping) {
      store.action('sleep')
      say('（伸了个懒腰）早上好呀，我醒啦 (￣▽￣)', 6000)
    }
    if (Date.now() < nextEventAt) return
    const snap = store.snapshot()
    // 遇水危机：醒着、没在打工时随机出现（可整体关闭）
    if (cfgNow.eventsEnabled && !snap.sleeping && !snap.job && Math.random() < 0.35) {
      startWaterEvent()
    }
    // 正电荷过载：电子过低时提醒（10 分钟冷却）
    if (cfgNow.eventsEnabled && snap.stats.electron < 18 && Date.now() > lastChargeBark) {
      lastChargeBark = Date.now() + 10 * 60_000
      mainWindow?.webContents.send('pet:motion', 'shake')
      say('（晃了晃）不行了……正电荷太多了，我要接地一下 (´-ω-)', 6000)
    }
    nextEventAt = Date.now() + 150_000 + Math.random() * 150_000
  }, 30_000)
}

let lastJobsDone = -1
let nextSuggestAt = Date.now() + 180_000

function scheduleSuggestions(): void {
  setInterval(() => {
    if (Date.now() < nextSuggestAt) return
    const snap = store.snapshot()
    const pool = suggestions(snap)
    const q = pool[Math.floor(Math.random() * pool.length)]
    if (q) say(`（凑过来）要不要聊聊天呀？比如——「${q}」`, 7000)
    nextSuggestAt = Date.now() + 210_000 + Math.random() * 180_000
  }, 30_000)
}

function scheduleBarks(): void {
  setInterval(() => {
    if (Date.now() < nextBarkAt) return
    const snap = store.snapshot()
    const bark = pickBark(snap, snap.job, barkState, Date.now())
    if (bark) say(barkText(bark.id, bark.text, currentFlavor()))
    nextBarkAt = Date.now() + 55_000 + Math.random() * 80_000
  }, 15_000)
}

// ---------------------------------------------------------------- 右键菜单
let menuWindow: BrowserWindow | null = null
let chatBar: BrowserWindow | null = null
let storageWindow: BrowserWindow | null = null
let detailWindow: BrowserWindow | null = null
let editorWindow: BrowserWindow | null = null
let musicWindow: BrowserWindow | null = null
let lyricWindow: BrowserWindow | null = null

function createMenuWindow(): void {
  if (menuWindow && !menuWindow.isDestroyed()) return
  menuWindow = new BrowserWindow({ icon: stickerIcon('3.0.png'),
    width: 400,
    height: 380,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(menuWindow)
  menuWindow.setAlwaysOnTop(true, 'screen-saver')
  menuWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'menu' }
  })
  menuWindow.webContents.on('did-finish-load', () => {
    menuWindow?.webContents.send('pet:flavor', currentFlavor())
  })
  menuWindow.on('blur', () => {
    setTimeout(() => {
      const mf = menuWindow?.isFocused() ?? false
      const cf = chatBar?.isFocused() ?? false
      if (!mf && !cf) hideMenu()
    }, 350)
  })
  menuWindow.on('closed', () => {
    menuWindow = null
  })
}

// ---------------------------------------------------------------- 本地音乐
const MUSIC_EXT = /.(mp3|flac|wav|ogg|m4a|aac|opus)$/i

function musicConfigPath(): string {
  return path.join(HOME, 'data', 'music.json')
}

export interface MusicDirEntry {
  path: string
  name: string
}

/** 读取所有音乐目录（兼容旧的单 dir 配置） */
function readMusicDirs(): MusicDirEntry[] {
  try {
    const cfg = JSON.parse(fs.readFileSync(musicConfigPath(), 'utf8')) as {
      dirs?: MusicDirEntry[]
      dir?: string
    }
    let list = Array.isArray(cfg.dirs) ? cfg.dirs.filter((d) => d?.path && fs.existsSync(d.path)) : []
    if (list.length === 0 && cfg.dir && fs.existsSync(cfg.dir)) {
      list = [{ path: cfg.dir, name: path.basename(cfg.dir) }]
    }
    const used = new Map<string, number>()
    return list.map((d) => {
      const base = (d.name || path.basename(d.path)).trim() || '音乐'
      const n = used.get(base) ?? 0
      used.set(base, n + 1)
      return { path: d.path, name: n === 0 ? base : `${base} (${n + 1})` }
    })
  } catch {
    return []
  }
}

function writeMusicDirs(dirs: MusicDirEntry[]): void {
  try {
    fs.writeFileSync(musicConfigPath(), JSON.stringify({ dirs }, null, 2), 'utf8')
  } catch (err) {
    console.error('[music] 保存目录失败', err)
  }
}

/** 兼容旧调用：返回第一个目录 */
function readMusicDir(): string {
  return readMusicDirs()[0]?.path ?? ''
}

/** 把 `目录名/相对路径` 解析成绝对路径（多音乐文件夹） */
function resolveMusicFile(rel: string): string | null {
  const [rawName, ...rest] = rel.split('/')
  const name = decodeURIComponent(rawName || '')
  const dirs = readMusicDirs()
  const entry = dirs.find((d) => d.name === name) ?? dirs[0]
  if (!entry) return null
  const sub = rest.join('/')
  const abs = path.join(entry.path, sub)
  return isInside(entry.path, abs) ? abs : null
}

function scanMusic(): {
  dir: string
  dirs: MusicDirEntry[]
  tracks: Array<{ name: string; file: string; dirName: string }>
} {
  const dirs = readMusicDirs()
  if (dirs.length === 0) return { dir: '', dirs: [], tracks: [] }
  const tracks: Array<{ name: string; file: string; dirName: string }> = []
  const walk = (folder: string, rel: string, dirName: string): void => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(folder, e.name), rel + e.name + '/', dirName)
      else if (MUSIC_EXT.test(e.name)) {
        tracks.push({
          name: e.name.replace(MUSIC_EXT, ''),
          file: encodeURIComponent(dirName) + '/' + rel + e.name,
          dirName
        })
      }
    }
  }
  for (const d of dirs) walk(d.path, '', d.name)
  return { dir: dirs.map((d) => d.path).join('  |  '), dirs, tracks }
}

let musicServerPort = 0

function startMusicServer(): void {
  const server = http.createServer((req, res) => {
    try {
      const rel = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '')
      const abs = resolveMusicFile(rel)
      if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        res.writeHead(404)
        res.end()
        return
      }
      const ext = path.extname(abs).toLowerCase()
      const mime =
        ext === '.mp3'
          ? 'audio/mpeg'
          : ext === '.flac'
            ? 'audio/flac'
            : ext === '.wav'
              ? 'audio/wav'
              : ext === '.ogg'
                ? 'audio/ogg'
                : ext === '.m4a' || ext === '.aac'
                  ? 'audio/mp4'
                  : 'application/octet-stream'
      const size = fs.statSync(abs).size
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range)
        const start = m && m[1] ? Number(m[1]) : 0
        const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
        res.writeHead(206, {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Content-Length': String(end - start + 1)
        })
        fs.createReadStream(abs, { start, end }).pipe(res)
      } else {
        res.writeHead(200, {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(size)
        })
        fs.createReadStream(abs).pipe(res)
      }
    } catch (err) {
      console.error('[music server]', err)
      try {
        res.writeHead(500)
        res.end()
      } catch {
        /* 忽略 */
      }
    }
  })
  server.listen(0, '127.0.0.1', () => {
    const addr = server.address()
    if (addr && typeof addr === 'object') {
      musicServerPort = addr.port
      console.log('[music server] http://127.0.0.1:' + musicServerPort)
    }
  })
}

// ---------------------------------------------------------------- 对话窗口
let chatLogWindow: BrowserWindow | null = null
let lastChatUser = ''

function chatHistoryPath(): string {
  return path.join(profileRoot(), 'chat-history.json')
}

function readChatHistory(): Array<{ role: 'user' | 'assistant'; text: string; at: number }> {
  try {
    const raw = JSON.parse(fs.readFileSync(chatHistoryPath(), 'utf8'))
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function appendChatHistory(role: 'user' | 'assistant', text: string): void {
  if (!text) return
  try {
    const list = readChatHistory()
    list.push({ role, text, at: Date.now() })
    fs.writeFileSync(chatHistoryPath(), JSON.stringify(list.slice(-400), null, 2), 'utf8')
    chatLogWindow?.webContents.send('pet:chatlog:updated')
  } catch (err) {
    console.error('[chatlog] 写入失败', err)
  }
}

function createChatLogWindow(): void {
  if (chatLogWindow && !chatLogWindow.isDestroyed()) {
    chatLogWindow.show()
    chatLogWindow.focus()
    return
  }
  chatLogWindow = new BrowserWindow({
    icon: stickerIcon('20.0.png'),
    width: 520,
    height: 720,
    minWidth: 380,
    minHeight: 480,
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(chatLogWindow)
  chatLogWindow.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { view: 'chatlog' } })
  chatLogWindow.once('ready-to-show', () => chatLogWindow?.show())
  chatLogWindow.on('closed', () => {
    chatLogWindow = null
  })
}

function createMusicWindow(): void {
  if (musicWindow && !musicWindow.isDestroyed()) {
    musicWindow.show()
    musicWindow.focus()
    return
  }
  musicWindow = new BrowserWindow({ icon: stickerIcon('20.0.png'),
    width: 880,
    height: 600,
    minWidth: 700,
    minHeight: 460,
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false
    }
  })
  hardenWindow(musicWindow)
  musicWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'music' }
  })
  musicWindow.once('ready-to-show', () => musicWindow?.show())
  musicWindow.on('closed', () => {
    musicWindow = null
  })
}

function createLyricWindow(): void {
  if (lyricWindow && !lyricWindow.isDestroyed()) return
  lyricWindow = new BrowserWindow({ icon: stickerIcon('9.0.png'),
    width: 560,
    height: 110,
    show: true,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(lyricWindow)
  lyricWindow.setAlwaysOnTop(true, 'screen-saver')
  lyricWindow.setIgnoreMouseEvents(false)
  lyricWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'lyric' }
  })
  lyricWindow.on('closed', () => {
    lyricWindow = null
  })
}

function createEditorWindow(): void {
  if (editorWindow && !editorWindow.isDestroyed()) {
    editorWindow.show()
    editorWindow.focus()
    return
  }
  editorWindow = new BrowserWindow({ icon: stickerIcon('23.1.png'),
    width: 780,
    height: 560,
    minWidth: 640,
    minHeight: 420,
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(editorWindow)
  editorWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'editor' }
  })
  editorWindow.once('ready-to-show', () => editorWindow?.show())
  editorWindow.on('closed', () => {
    editorWindow = null
  })
}

function createDetailWindow(): void {
  if (detailWindow && !detailWindow.isDestroyed()) {
    detailWindow.show()
    detailWindow.focus()
    return
  }
  detailWindow = new BrowserWindow({ icon: stickerIcon('4.0.png'),
    width: 720,
    height: 520,
    minWidth: 520,
    minHeight: 380,
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(detailWindow)
  detailWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'detail' }
  })
  detailWindow.once('ready-to-show', () => detailWindow?.show())
  detailWindow.on('closed', () => {
    detailWindow = null
  })
}

function createStorageWindow(): void {
  if (storageWindow && !storageWindow.isDestroyed()) {
    storageWindow.show()
    storageWindow.focus()
    return
  }
  storageWindow = new BrowserWindow({ icon: stickerIcon('16.0.png'),
    width: 780,
    height: 660,
    minWidth: 560,
    minHeight: 480,
    show: false,
    frame: false,
    resizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(storageWindow)
  storageWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'storage' }
  })
  storageWindow.once('ready-to-show', () => storageWindow?.show())
  storageWindow.on('closed', () => {
    storageWindow = null
  })
}

function bindStoreBroadcast(): void {
  // 给用户一个看得见、方便备份的 save 目录：每次存档后同步一份
  const saveDir = path.join(HOME, 'save')
  let lastMirror = 0
  let lastAssets = 0
  const backupDirFor = (name: string): string => {
    const d = new Date()
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const dir = path.join(saveDir, `${name}_${stamp}`)
    fs.mkdirSync(dir, { recursive: true })
    try {
      for (const entry of fs.readdirSync(saveDir)) {
        if (entry.startsWith(name + '_') && entry !== `${name}_${stamp}`) {
          fs.rmSync(path.join(saveDir, entry), { recursive: true, force: true })
        }
      }
    } catch {
      /* 忽略 */
    }
    return dir
  }
  const copyProfileAssets = (base: string, dest: string): void => {
    for (const sub of ['photos', 'knowledge', 'files']) {
      const src = path.join(base, sub)
      if (!fs.existsSync(src)) continue
      try {
        fs.cpSync(src, path.join(dest, sub), { recursive: true, force: true })
      } catch (err) {
        console.warn('[save] 同步失败', sub, err)
      }
    }
  }
  const profileBase = (): string => path.join(HOME, 'data', 'profiles', String(store.getConfig().profile || 'default'))
  const profileName = (): string => {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(profileBase(), 'profile.json'), 'utf8')) as { name?: string }
      const n = String(meta.name ?? '').trim()
      if (n) return n.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
    } catch {
      /* 用 id 兜底 */
    }
    return String(store.getConfig().profile || 'default')
  }
  const mirrorSave = (): void => {
    if (Date.now() - lastMirror < 2000) return
    lastMirror = Date.now()
    try {
      fs.mkdirSync(saveDir, { recursive: true })
      const name = profileName()
      fs.writeFileSync(path.join(saveDir, name + '.json'), JSON.stringify(store.snapshot(), null, 2), 'utf8')
      fs.writeFileSync(
        path.join(saveDir, 'README.txt'),
        '这是给小钠做的存档镜像，方便备份和换机器。\n' +
          '每个档案一个 json（文件名就是档案名）+ 一个同名文件夹（图库/资料库）。\n' +
          '恢复：退出后把 <档案名>.json 复制回 data/profiles/<档案>/save.json，\n' +
          '  照片和资料分别放回该档案的 photos / knowledge 文件夹，再启动。\n',
        'utf8'
      )
      // 每隔 5 分钟同步一次图库/资料库（体积大，不能每次存档都拷）
      if (Date.now() - lastAssets > 5 * 60_000) {
        lastAssets = Date.now()
        const dest = backupDirFor(name)
        copyProfileAssets(profileBase(), dest)
        fs.writeFileSync(path.join(dest, '备份说明.txt'), `备份时间：${new Date().toLocaleString()}\n档案：${name}\n内容：photos（图库）、knowledge（资料库）、files（文件）\n`, 'utf8')
      }
    } catch (err) {
      console.warn('[save] 镜像失败', err)
    }
  }
  fs.mkdirSync(saveDir, { recursive: true })
  mirrorSave()
  store.subscribe((s) => {
    mirrorSave()
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:state:update', s)
    }
  })
  // 所有档案都做一份 json 镜像：新建/重命名/切换后 save/ 里都能看到对应文件
  const mirrorAllProfiles = (): void => {
    try {
      const dir = path.join(HOME, 'data', 'profiles')
      const saveDir = path.join(HOME, 'save')
      fs.mkdirSync(saveDir, { recursive: true })
      const expected = new Set<string>()
      for (const id of fs.readdirSync(dir)) {
        const base = path.join(dir, id)
        const saveFile = path.join(base, 'save.json')
        if (!fs.existsSync(saveFile)) continue
        let name = id
        try {
          const meta = JSON.parse(fs.readFileSync(path.join(base, 'profile.json'), 'utf8')) as { name?: string }
          if (meta.name) name = String(meta.name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
        } catch {
          /* 用 id */
        }
        try {
          fs.copyFileSync(saveFile, path.join(saveDir, name + '.json'))
          expected.add(name + '.json')
          expected.add(id + '.json')
        } catch {
          /* 忽略单个失败 */
        }
        try {
          const dest = backupDirFor(name)
          copyProfileAssets(base, dest)
        } catch {
          /* 忽略单个失败 */
        }
      }
      // 档案改名/删除后，旧 json 不再对应任何档案，直接清理
      for (const f of fs.readdirSync(saveDir)) {
        if (!f.toLowerCase().endsWith('.json')) continue
        if (expected.has(f)) continue
        try {
          fs.rmSync(path.join(saveDir, f), { force: true })
        } catch {
          /* 忽略单个失败 */
        }
      }
    } catch (err) {
      console.warn('[save] 全档案镜像失败', err)
    }
  }
  let lastProfile = ''
  store.onConfig((cfg) => {
    applyConfig(cfg)
    if (cfg.profile !== lastProfile) {
      const first = lastProfile === ''
      lastProfile = cfg.profile
      if (!first) setTimeout(mirrorAllProfiles, 300)
    }
  })
  mirrorAllProfiles()
  setInterval(mirrorAllProfiles, 5 * 60_000)
}

function readProfileMeta(id: string): { name: string; skinId: string; flavor: string } {
  try {
    const raw = fs.readFileSync(path.join(HOME, 'data', 'profiles', id, 'profile.json'), 'utf8')
    const m = JSON.parse(raw) as { name?: string; skinId?: string; flavor?: string }
    return { name: m.name || id, skinId: m.skinId || 'xiaona', flavor: m.flavor || 'chemistry' }
  } catch {
    return { name: id, skinId: 'xiaona', flavor: 'chemistry' }
  }
}

function writeProfileMeta(id: string, meta: { name?: string; skinId?: string; flavor?: string }): void {
  const dir = path.join(HOME, 'data', 'profiles', id)
  fs.mkdirSync(dir, { recursive: true })
  const cur = readProfileMeta(id)
  fs.writeFileSync(
    path.join(dir, 'profile.json'),
    JSON.stringify({ ...cur, ...meta }, null, 2),
    'utf8'
  )
}

function skinFlavorOf(skinId: string): string {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(userSkins(), skinId, 'skin.json'), 'utf8'))
    return m.flavor === 'normal' ? 'normal' : 'chemistry'
  } catch {
    return 'chemistry'
  }
}

function listProfiles(): Array<{ id: string; name: string; active: boolean; level: string }> {
  const dir = path.join(HOME, 'data', 'profiles')
  fs.mkdirSync(dir, { recursive: true })
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      let level = ''
      try {
        const raw = fs.readFileSync(path.join(dir, d.name, 'save.json'), 'utf8')
        const sv = JSON.parse(raw) as { exp?: number }
        const lv = levelOf(sv.exp ?? 0)
        const el = elementOf(lv)
        level = 'Lv.' + lv + ' · ' + el.symbol + ' ' + el.configSuper
      } catch {
        level = ''
      }
      const meta = readProfileMeta(d.name)
      return { id: d.name, name: meta.name, active: d.name === profileId, level }
    })
}

function loadProfile(id: string): void {
  profileId = sanitizeId(id)
  store.dispose()
  store = new StateStore(profileRoot())
  media = new MediaStore(profileRoot())
  kb = new KnowledgeBase(profileRoot())
  bindStoreBroadcast()
}

function scanSkinsForNew(): boolean {
  const root = userSkins()
  let changed = false
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return false
  }
  for (const d of entries) {
    if (!d.isDirectory()) continue
    const dir = path.join(root, d.name)
    if (fs.existsSync(path.join(dir, 'skin.json'))) continue
    const modelFile = fs.readdirSync(dir).find((f) => f.endsWith('.model3.json'))
    if (!modelFile) continue
    const skin = {
      id: d.name,
      name: d.name,
      version: '1.0.0',
      flavor: 'normal',
      avatar: { type: 'live2d', entry: modelFile, scale: 0.4 },
      motions: {},
      expressions: {}
    }
    fs.writeFileSync(path.join(dir, 'skin.json'), JSON.stringify(skin, null, 2), 'utf8')
    console.log('[skin] 自动生成预设:', d.name)
    changed = true
  }
  return changed
}

function listSkins(): Array<{ id: string; name: string; active: boolean }> {
  const root = userSkins()
  const cur = store.getConfig().currentSkin || 'xiaona'
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      let name = d.name
      try {
        const m = JSON.parse(fs.readFileSync(path.join(root, d.name, 'skin.json'), 'utf8'))
        if (m.name) name = m.name
      } catch {
        /* 用目录名 */
      }
      return { id: d.name, name, active: cur === d.name }
    })
}

function currentFlavor(): string {
  const mode = store.getConfig().flavorMode || 'auto'
  if (mode === 'chemistry') return 'chemistry'
  if (mode === 'normal') return 'normal'
  try {
    const root = userSkins()
    const m = JSON.parse(
      fs.readFileSync(path.join(root, store.getConfig().currentSkin || 'xiaona', 'skin.json'), 'utf8')
    )
    return m.flavor === 'normal' ? 'normal' : 'chemistry'
  } catch {
    return 'chemistry'
  }
}

function positionMenu(): void {
  if (!mainWindow || !menuWindow) return
  const b = mainWindow.getBounds()
  menuWindow.setBounds({
    x: Math.round(b.x + b.width / 2 - 200),
    y: Math.round(b.y + b.height - 388),
    width: 400,
    height: 380
  })
}

function toggleMenu(): void {
  if (menuWindow?.isVisible()) hideMenu()
  else showMenu()
}

function showMenu(): void {
  createMenuWindow()
  positionMenu()
  menuWindow?.show()
  menuWindow?.focus()
  positionChatBar()
  chatBar?.showInactive()
}

function hideMenu(): void {
  menuWindow?.hide()
  chatBar?.hide()
}

// ---------------------------------------------------------------- 对话输入条
let chatExpanded = false

function createChatBar(): void {
  if (chatBar && !chatBar.isDestroyed()) return
  chatBar = new BrowserWindow({ icon: stickerIcon('8.0.png'),
    width: 420,
    height: 54,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(chatBar)
  // 输入栏放在低一档：气泡和桌宠都是 screen-saver 层级，必须盖在输入栏上面
  chatBar.setAlwaysOnTop(true, 'floating')
  chatBar.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: { view: 'chat' }
  })
  chatBar.once('ready-to-show', () => {
    if (menuWindow?.isVisible()) chatBar?.showInactive()
  })
  chatBar.on('show', () => {
    if (bubbleWindow?.isVisible()) bubbleWindow.moveTop()
  })
  chatBar.on('blur', () => {
    setTimeout(() => {
      const mf = menuWindow?.isFocused() ?? false
      const cf = chatBar?.isFocused() ?? false
      if (!mf && !cf) hideMenu()
    }, 350)
  })
  chatBar.on('closed', () => {
    chatBar = null
  })
}

function positionChatBar(): void {
  if (!mainWindow || !chatBar) return
  const b = mainWindow.getBounds()
  const h = chatExpanded ? 274 : 54
  chatBar.setBounds({
    x: Math.round(b.x + b.width / 2 - 210),
    y: Math.max(0, b.y - 118) + 54 - h,
    width: 420,
    height: h
  })
}

// ---------------------------------------------------------------- 面板窗口
function createPanel(tab?: string, arg?: string): void {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.show()
    panelWindow.focus()
    if (tab) panelWindow.webContents.send('pet:panel:navigate', { tab, arg })
    return
  }

  panelWindow = new BrowserWindow({ icon: stickerIcon('5.0.png'),
    width: 640,
    height: 430,
    minWidth: 520,
    minHeight: 360,
    show: false,
    frame: false,
    resizable: true,
    maximizable: true,
    backgroundColor: '#0d1017',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  hardenWindow(panelWindow)

  panelWindow.loadFile(path.join(__dirname, '../renderer/index.html'), {
    query: tab ? (arg ? { view: 'panel', tab, arg } : { view: 'panel', tab }) : { view: 'panel' }
  })

  panelWindow.webContents.on('console-message', (_e, _l, msg) => console.log('[panel]', msg))
  panelWindow.once('ready-to-show', () => panelWindow?.show())
  panelWindow.on('closed', () => {
    panelWindow = null
  })

  // 面板放在宠物左边，避免挡住她
  const saved = store.getConfig().panelPos
  if (saved) {
    panelWindow.setPosition(saved.x, saved.y)
  } else if (mainWindow) {
    const b = mainWindow.getBounds()
    panelWindow.setPosition(Math.max(20, b.x - 420), Math.max(20, b.y - 100))
  }

  panelWindow.on('moved', () => {
    if (!panelWindow) return
    const [x, y] = panelWindow.getPosition()
    store.setConfig({ panelPos: { x, y } })
  })
}

// ---------------------------------------------------------------- 全屏游戏 / 快捷键
// 说明：Windows 的「独占全屏」下任何桌面窗口都无法覆盖（这是系统限制，不是 bug）。
// 这里做三件事，让实际体验好很多：
//   1. 分辨率 / 缩放变化（大多数游戏切全屏时会触发）时自动把她收起来；
//   2. 显示模式回到原样时自动放回来；
//   3. 给一个全局快捷键 Ctrl+Alt+H，随时手动收起 / 唤出（无边框全屏游戏也适用）。
let petHiddenByGame = false
let displayKey = ''

function currentDisplayKey(): string {
  const d = screen.getPrimaryDisplay()
  return `${d.size.width}x${d.size.height}@${d.scaleFactor}`
}

function setPetVisible(show: boolean): void {
  if (!mainWindow) return
  if (show) {
    mainWindow.show()
    if (store.getConfig().topmost) mainWindow.setAlwaysOnTop(true, 'screen-saver')
  } else {
    mainWindow.hide()
  }
}

let petHotkey = ''

function setupPetHotkey(): void {
  // Ctrl+Alt+H 常被截图工具占用，按顺序找一个能注册的
  const candidates = ['Control+Alt+H', 'Control+Alt+Shift+H', 'Control+Alt+Shift+S', 'Control+Alt+F10']
  for (const acc of candidates) {
    try {
      const ok = globalShortcut.register(acc, () => {
        if (!mainWindow) return
        setPetVisible(!mainWindow.isVisible())
      })
      if (ok) {
        petHotkey = acc
        console.log('[hotkey] 已注册', acc)
        return
      }
    } catch (err) {
      console.warn('[hotkey] 注册失败', acc, err)
    }
  }
  console.warn('[hotkey] 候选快捷键都被占用，可在设置里关掉自动收起')
}

function setupFullscreenWatcher(): void {
  displayKey = currentDisplayKey()
  const baseline = displayKey
  screen.on('display-metrics-changed', () => {
    if (!store.getConfig().autoHideFullscreen) return
    const key = currentDisplayKey()
    if (key === displayKey) return
    displayKey = key
    if (key === baseline) {
      // 回到原来的显示模式，说明游戏退了
      if (petHiddenByGame) {
        petHiddenByGame = false
        setPetVisible(true)
      }
      return
    }
    // 显示模式变了，多半是切全屏：先收起来
    if (mainWindow?.isVisible()) {
      petHiddenByGame = true
      setPetVisible(false)
    }
  })
}

// ---------------------------------------------------------------- 托盘
function createTray(): void {
  tray = new Tray(buildTrayIcon())
  tray.setToolTip('小钠 · 桌宠')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '打开面板',
        click: () => createPanel()
      },
      {
        label: '显示 / 隐藏',
        click: () => {
          if (!mainWindow) return
          if (mainWindow.isVisible()) {
            petHidden = true
            mainWindow.hide()
            bubbleWindow?.hide()
          } else {
            petHidden = false
            mainWindow.show()
          }
        }
      },
      { type: 'separator' },
      {
        label: `数据目录：${HOME}`,
        enabled: false
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
  tray.on('click', () => {
    if (!mainWindow) return
    if (mainWindow.isVisible()) mainWindow.hide()
    else mainWindow.show()
  })
}

// ---------------------------------------------------------------- IPC
function registerIpc(): void {
  guardedOn(ipcMain, 'pet:drag:start', () => startDrag())
  guardedOn(ipcMain, 'pet:drag:end', () => stopDrag())

  guardedHandle(ipcMain, 'pet:state:get', () => store.snapshot())
  guardedHandle(ipcMain, 'pet:action', (_e, name: string, payload?: unknown) => {
    const result = store.action(String(name), payload)
    // 普通文本下把「用了 <化学名>」换成普通名
    if (result.ok && (String(name) === 'use' || String(name) === 'buy') && currentFlavor() === 'normal') {
      const it = itemById(String(payload))
      const normalName = it ? (it.nameNormal ?? NORMAL_ITEM_NAMES[it.id] ?? it.name) : ''
      if (it && normalName && result.message.includes(it.name)) {
        result.message = result.message.replace(it.name, normalName)
      }
    }
    if (String(name) === 'use' && result.ok) {
      const item = itemById(String(payload))
      if (item?.category === 'gift') {
        say('（眼睛亮了）这是给我的吗？……谢谢你！(⁄ ⁄•⁄ω⁄•⁄ ⁄)', 6000)
      } else if (item?.liked) {
        say('（开心地眯起眼）这个我最喜欢了 (๑´ڡ`๑)', 5000)
      }
    }
    if (String(name) === 'sleep' && result.ok) {
      const asleep = store.snapshot().sleeping
      say(asleep ? '（钻进被窝）我眯一会儿……晚安 (。-ω-)zzz' : '（揉眼睛）唔…我醒了，刚才好像梦到电子飞来飞去', 6000)
    }
    return result
  })
  guardedHandle(ipcMain, 'pet:mods:list', () => {
    const modsDir = path.join(HOME, 'data', 'mods')
    fs.mkdirSync(modsDir, { recursive: true })
    return fs.readdirSync(modsDir).filter((n) => n.endsWith('.json'))
  })
  guardedHandle(ipcMain, 'pet:mods:add', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择 MOD 文件（.json）',
      properties: ['openFile'],
      filters: [{ name: 'MOD', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePaths.length) return { ok: false, message: '已取消', mods: [] }
    try {
      const src = res.filePaths[0]
      const raw = JSON.parse(fs.readFileSync(src, 'utf8')) as ModFile
      if (!raw.items && !raw.jobs && !raw.removeItems && !raw.removeJobs) {
        return { ok: false, message: '这个 MOD 里没有物品或活动', mods: [] }
      }
      const modsDir = path.join(HOME, 'data', 'mods')
      fs.mkdirSync(modsDir, { recursive: true })
      const name = path.basename(src)
      fs.copyFileSync(src, path.join(modsDir, name))
      return {
        ok: true,
        message: '已添加 MOD：' + (raw.name || name) + '（重启后生效）',
        mods: fs.readdirSync(modsDir).filter((n) => n.endsWith('.json'))
      }
    } catch (err) {
      return { ok: false, message: 'MOD 解析失败：' + String(err), mods: [] }
    }
  })
  guardedHandle(ipcMain, 'pet:mods:remove', (_e, name: string) => {
    const modsDir = path.join(HOME, 'data', 'mods')
    const target = path.join(modsDir, String(name))
    if (target.startsWith(modsDir)) fs.rmSync(target, { force: true })
    return fs.readdirSync(modsDir).filter((n) => n.endsWith('.json'))
  })

  guardedHandle(ipcMain, 'pet:chat:presets', () => store.getAvailablePresets(currentFlavor()))
  guardedHandle(ipcMain, 'pet:chat:preset', (_e, id: string) => {
    const preset = findPreset(String(id))
    if (!preset) return { ok: false, message: '没有这个预设' }
    const snap = store.snapshot()
    const s = snap.stats
    const score = (s.mood + s.electron + s.satiety + s.paraffin) / 4
    const pGood =
      preset.kind === 'random'
        ? 0.5
        : Math.max(0.15, Math.min(0.85, 0.35 + (score - 50) / 125))
    const good = Math.random() < pGood
    store.applyChatEffect(good ? preset.good : preset.bad)
    store.markPresetUsed(String(id))
    const reply = good ? preset.replyGood : preset.replyBad
    bubbleStreamStart()
    bubbleStreamChunk(reply)
    bubbleStreamEnd(reply)
    const { presets } = store.getAvailablePresets(currentFlavor())
    return {
      ok: true,
      message: (good ? '🎲 ' : '💧 ') + (good ? preset.good.toast : preset.bad.toast),
      reply,
      presets: presets.map((p) => ({
        id: p.id,
        text: p.text,
        textNormal: p.textNormal,
        kind: p.kind
      }))
    }
  })
  guardedHandle(ipcMain, 'pet:bubble:current', () => currentBubble)
  guardedHandle(ipcMain, 'pet:llm:get', () => store.maskedLlm())
  guardedHandle(ipcMain, 'pet:llm:set', (_e, patch: Record<string, unknown>) => {
    const before = store.getLlm().activePersona
    const next = store.setLlm(patch as never)
    // 换人设卡等于换人格，旧上下文不能带过去
    if (patch && 'activePersona' in patch && next.activePersona !== before) chatService.reset()
    return next
  })
  guardedHandle(ipcMain, 'pet:chat', async (_e, text: string) => {
    const t = String(text ?? '')
      .replace(/<\/?(?:think|thinking)>/gi, '')
      .replace(/<\|[^|]*\|>/g, '')
      .trim()
      .slice(0, 300)
    if (!t) return { ok: false, reply: '' }
    say('（思考中…）', 1200)
    const eff = chatEffect(t)
    if (eff) {
      store.applyChatEffect(eff)
      mainWindow?.webContents.send('pet:toast', eff.toast)
    }
    bubbleStreamStart()
    lastChatUser = t
    try {
      let reply: string
      // 识图 / 看屏幕
      const visionM = t.match(/^(?:识图|看看这张图|这张图|这是什么图|看图)/i)
      const screenM = t.match(
        /^(?:看看屏幕|看下屏幕|看桌面|看看桌面|识别屏幕|识别屏幕文本|屏幕文字|屏幕文本|读屏|屏幕|桌面)/
      )
      if (visionM || screenM) {
        const dataUrl = screenM ? await captureScreenDataUrl() : imageToDataUrl(lastImagePath)
        if (!dataUrl) {
          reply = screenM
            ? '（挠头）截不到屏幕诶…… (・_・;)'
            : '（歪头）还没有图哦，先把图片拖到我身上，再说「识图」~'
          bubbleStreamChunk(reply)
        } else {
          try {
            reply = await chatService.askStream(
              '请用桌宠的语气、五句话以内描述你看到的内容，如果图里有文字也读出来',
              (chunk) => bubbleStreamChunk(chunk),
              '',
              dataUrl,
              currentFlavor()
            )
          } catch (err) {
            const raw = String((err as Error)?.message ?? err)
            const m2 = raw.match(/HTTP (\d{3})/)
            const code = m2 ? m2[1] : ''
            if (code === '401' || code === '403') {
              reply = `（小声）密钥没有权限…（HTTP ${code}）(´･ω･)`
            } else if (code === '400' || code === '404' || code === '422') {
              reply =
                `（小声）这个模型不接受图片…识图/识屏需要多模态模型（如 glm-4v-flash、qwen-vl 系列）；` +
                `DeepSeek 的 deepseek-chat / deepseek-reasoner 是纯文本模型。（HTTP ${code}）`
            } else if (raw.includes('空回复')) {
              reply = '（歪头）模型只回了思考内容，没有描述图片……换一个视觉模型试试？'
            } else {
              reply = `（小声）看图失败了：${raw.slice(0, 100)}`
            }
            bubbleStreamChunk(reply)
          }
        }
        bubbleStreamEnd(reply)
        return { ok: true, reply }
      }

      const m = t.match(/^(?:搜索|帮我查|查一下|search)[:：\s]+(.+)$/i)
      if (m) {
        const q = m[1].trim()
        const results = await webSearchAll(q)
        if (!results) {
          reply = '（挠头）没查到诶，网络好像不太配合 (・_・;)'
          bubbleStreamChunk(reply)
        } else {
          reply = await chatService.askStream(
            `搜索结果：\n${results}\n\n请用小钠的语气、三句话以内总结回答这个问题：「${q}」`,
            (chunk) => bubbleStreamChunk(chunk)
          )
        }
      } else {
        // 关键词没命中时也把资料清单带上，避免「明明加了资料却不被引用」
        const kbHits = kb.search(t)
        const kbFiles = kb.list()
        const asksIndex = /(知识库|资料库|资料|文档|文件|目录)/.test(t) && kbFiles.length > 0
        let kbCtx = kbHits || (kbFiles.length ? `已收录资料：${kbFiles.slice(0, 8).map((f) => f.name).join('、')}` : '')
        // 问「有哪些资料」时，把全部文件名给模型，避免只看到检索命中的几篇
        if (asksIndex) {
          const idx = kb.docIndex()
          kbCtx = (kbCtx ? kbCtx + '\n\n' : '') + `知识库共 ${kbFiles.length} 份资料：${idx}`
        }
        // 问句自动联网搜索（可在设置里关）
        const looksLikeQuestion = /[？?]|吗|呢|为什么|怎么|如何|多少|是什么|谁是|哪里/.test(t)
        if (store.getConfig().webSearch && looksLikeQuestion && t.length >= 6) {
          try {
            const web = await webSearchAll(t)
            if (web) kbCtx = (kbCtx ? kbCtx + '\n\n' : '') + '【联网搜索结果】\n' + web
          } catch {
            /* 搜索失败不影响正常对话 */
          }
        }
        reply = await chatService.askStream(
          t,
          (chunk) => bubbleStreamChunk(chunk),
          kbCtx,
          '',
          currentFlavor()
        )
      }
      // 保存成工作区文件：保存 xxx.md / 写成 xxx.txt
      const saveM = t.match(
        /(?:保存|写成|写到|创建)[^\n]{0,20}?([\w\u4e00-\u9fa5][\w\u4e00-\u9fa5.-]*\.(?:md|txt|py|js|ts|html|css|cpp|c|java|json))/
      )
      if (saveM) {
        try {
          const name = saveM[1].replace(/[\\/:*?"<>|]/g, '_')
          const dir = path.join(HOME, 'data', 'workspace')
          fs.mkdirSync(dir, { recursive: true })
          fs.writeFileSync(path.join(dir, name), reply, 'utf8')
          say(`写好了，放在工作区的「${name}」里 (￣▽￣)~*`, 6000)
        } catch (err) {
          console.error('[ws] 保存失败', err)
        }
      }
      bubbleStreamEnd(reply)
      return { ok: true, reply, effect: eff?.toast ?? '' }
    } catch (err) {
      console.error('[llm] 流式失败', err)
      const raw = String((err as Error)?.message ?? err)
      let hint = ''
      const m = raw.match(/HTTP (\d{3})\s*(.*)/s)
      if (m) {
        const code = m[1]
        const body = m[2].replace(/\s+/g, ' ').slice(0, 160)
        if (code === '401' || code === '403') hint = '密钥不对或没有权限'
        else if (code === '404') hint = '接口地址不对（检查是否少了 /v1 或多写了路径）'
        else if (code === '400') hint = '模型名或参数不对（DeepSeek 官方只有 deepseek-chat / deepseek-reasoner）'
        else if (code === '429') hint = '请求太频繁或额度用完了'
        else if (Number(code) >= 500) hint = '服务端错误，稍后再试'
        hint += `（HTTP ${code}）`
        if (body) hint += '：' + body
      } else if (/timeout|abort/i.test(raw)) {
        hint = '请求超时'
      } else {
        hint = raw.slice(0, 120)
      }
      const fallback = `（小声）这次没连上……${hint}`
      bubbleStreamChunk(fallback)
      bubbleStreamEnd(fallback)
      return { ok: false, reply: fallback }
    }
  })
  guardedHandle(ipcMain, 'pet:config:get', () => store.getConfig())
  guardedHandle(ipcMain, 'pet:config:set', (_e, patch: Partial<PetConfig>) => {
    const next = store.setConfig(patch)
    if (patch && typeof patch === 'object' && 'tabIcons' in patch) pruneIcons()
    return next
  })

  guardedHandle(ipcMain, 'pet:photos:list', () => media.photos)
  guardedHandle(ipcMain, 'pet:photos:import', async () => {
    const res = await dialog.showOpenDialog({
      title: '导入照片',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }]
    })
    if (res.canceled) return media.photos
    for (const src of res.filePaths) {
      try {
        const ext = path.extname(src) || '.png'
        const name = `import-${Date.now()}-${Math.floor(Math.random() * 10000)}${ext}`
        fs.copyFileSync(src, path.join(media.photoDir, name))
        media.addPhoto(name)
      } catch (err) {
        console.error('[photo] 导入失败', src, err)
      }
    }
    broadcastMedia()
    return media.photos
  })
  guardedHandle(ipcMain, 'pet:photos:capture', async () => {
    await capturePhoto()
    return media.photos
  })
  guardedHandle(ipcMain, 'pet:photos:fav', (_e, id: string) => {
    media.toggleFavorite(String(id))
    broadcastMedia()
    return media.photos
  })
  guardedHandle(ipcMain, 'pet:photos:del', (_e, id: string) => {
    media.removePhoto(String(id))
    broadcastMedia()
    return media.photos
  })
  guardedHandle(ipcMain, 'pet:photos:cat', (_e, id: string, cat: string) => {
    media.setCategory(String(id), String(cat))
    broadcastMedia()
    return media.photos
  })
  guardedHandle(ipcMain, 'pet:photos:open', (_e, id: string) => {
    const p = media.photos.find((x) => x.id === String(id))
    if (p) shell.showItemInFolder(path.join(media.photoDir, p.file))
  })
  guardedHandle(ipcMain, 'pet:files:list', () => media.files)
  guardedHandle(ipcMain, 'pet:files:open', (_e, name: string) => {
    // 修复：原 startsWith 前缀比较可被 "…\files-evil\x" 绕过，改用严格包含校验
    const target = resolveUnder(media.fileDir, String(name))
    if (target && fs.existsSync(target)) void shell.openPath(target)
  })
  guardedHandle(ipcMain, 'pet:files:del', (_e, name: string) => {
    media.removeFile(String(name))
    broadcastMedia()
    return media.files
  })
  guardedHandle(ipcMain, 'pet:daily:special', () => {
    const sp = dailySpecial()
    const item = itemById(sp.itemId)
    return { ...sp, name: item?.name ?? '', origin: item?.price ?? 0, claimed: store.snapshot().dailyGiftDay === sp.day }
  })
  guardedHandle(ipcMain, 'pet:daily:gift', () => store.claimDaily())
  guardedHandle(ipcMain, 'pet:birthday:set', (_e, day: string) => store.setBirthday(String(day)))
  let elementInfoCache: Record<string, string> = {}
  try {
    const cachePath = path.join(HOME, 'data', 'element-info.json')
    if (fs.existsSync(cachePath)) elementInfoCache = JSON.parse(fs.readFileSync(cachePath, 'utf8'))
  } catch {
    elementInfoCache = {}
  }

  guardedHandle(ipcMain, 'pet:element:info', async (_e, z: number, name: string, symbol: string) => {
    const key = String(z)
    if (elementInfoCache[key]) return { text: elementInfoCache[key], cached: true }
    const q = `${name}元素 ${symbol} 物理性质 化学性质 特征`
    const raw = await webSearchAll(q)
    let text: string
    if (!raw) {
      text = '（暂时没查到，网络可能不通）'
    } else {
      const cfg = store.getLlm()
      let summary = ''
      if (cfg.enabled && cfg.apiKey) {
        try {
          summary = await chatService.completeRaw(
            '你是资料整理助手。根据给定搜索摘要，只输出中文结论，去掉广告、行情、百科套话，不要客套或解释自己。',
            `搜索摘要如下：\n${raw.slice(0, 1800)}\n\n请用 2~3 句话概括「${name}（${symbol}）」元素的主要物理/化学性质和常见用途，不超过 200 字。`
          )
        } catch {
          summary = ''
        }
      }
      text = summary.trim() ? summary.trim().slice(0, 420) : cleanElementInfo(raw)
    }
    if (raw) {
      elementInfoCache[key] = text
      try {
        fs.writeFileSync(path.join(HOME, 'data', 'element-info.json'), JSON.stringify(elementInfoCache, null, 2), 'utf8')
      } catch {
        /* 忽略 */
      }
    }
    return { text, cached: false }
  })

  guardedHandle(ipcMain, 'pet:icon:import', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择图标图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (res.canceled || !res.filePaths.length) return ''
    try {
      const src = res.filePaths[0]
      const dir = path.join(HOME, 'data', 'icons')
      fs.mkdirSync(dir, { recursive: true })
      const ext = path.extname(src) || '.png'
      const name = 'icon-' + Date.now() + ext
      fs.copyFileSync(src, path.join(dir, name))
      return 'img:icons/' + name
    } catch (err) {
      console.error('[icon] 导入失败', err)
      return ''
    }
  })

  // 清理 data/icons 下不再被引用的自定义图标（替换图标后旧文件不会越积越多）
  const pruneIcons = (): void => {
    try {
      const iconDir = path.join(HOME, 'data', 'icons')
      if (!fs.existsSync(iconDir)) return
      const used = JSON.stringify(snapshotCatalog()) + JSON.stringify(store.getConfig().tabIcons ?? {})
      const usedNames = new Set<string>()
      for (const m of used.matchAll(/img:icons\/([^"\\]+)/g)) usedNames.add(m[1])
      const now = Date.now()
      for (const f of fs.readdirSync(iconDir)) {
        if (usedNames.has(f)) continue
        const abs = path.join(iconDir, f)
        try {
          // 刚导入还没保存的图标先别动
          if (now - fs.statSync(abs).mtimeMs < 3600_000) continue
          fs.rmSync(abs, { force: true })
        } catch {
          /* 忽略单个失败 */
        }
      }
    } catch (err) {
      console.warn('[icon] 清理失败', err)
    }
  }

  guardedHandle(ipcMain, 'pet:catalog:get', () => snapshotCatalog())
  guardedHandle(ipcMain, 'pet:catalog:save', (_e, data: unknown) => {
    try {
      const catalogPath = path.join(HOME, 'data', 'catalog.json')
      fs.writeFileSync(catalogPath, JSON.stringify(data, null, 2), 'utf8')
      applyCatalog(data as never)
      pruneIcons()
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('pet:catalog:changed')
      }
      return { ok: true, message: '目录已保存' }
    } catch (err) {
      console.error('[catalog] 保存失败', err)
      return { ok: false, message: '保存失败：' + String(err) }
    }
  })
  guardedOn(ipcMain, 'pet:editor:open', () => createEditorWindow())
  guardedHandle(ipcMain, 'pet:daily:buy', () => {
    const sp = dailySpecial()
    return store.buySpecial(sp.itemId, sp.price)
  })
  guardedHandle(ipcMain, 'pet:profiles:list', () => listProfiles())
  guardedHandle(ipcMain, 'pet:profiles:create', (_e, name: string, skinId: string) => {
    const id = sanitizeId(String(name))
    const skin = sanitizeId(String(skinId)) || 'xiaona'
    fs.mkdirSync(path.join(HOME, 'data', 'profiles', id), { recursive: true })
    writeProfileMeta(id, { name: String(name).trim() || id, skinId: skin, flavor: skinFlavorOf(skin) })
    setTimeout(pruneSaveMirror, 200)
    return listProfiles()
  })
  guardedHandle(ipcMain, 'pet:profiles:rename', (_e, id: string, name: string) => {
    const pid = sanitizeId(String(id))
    writeProfileMeta(pid, { name: String(name).trim() || pid })
    if (pid === profileId) store.renamePet(String(name))
    setTimeout(pruneSaveMirror, 200)
    return listProfiles()
  })
  guardedHandle(ipcMain, 'pet:profiles:del', (_e, id: string) => {
    const pid = sanitizeId(String(id))
    if (pid === profileId) return listProfiles()
    setTimeout(pruneSaveMirror, 200)
    const target = path.join(HOME, 'data', 'profiles', pid)
    if (target.startsWith(path.join(HOME, 'data', 'profiles'))) {
      fs.rmSync(target, { recursive: true, force: true })
    }
    return listProfiles()
  })

  guardedHandle(ipcMain, 'pet:profiles:switch', (_e, id: string) => {
    const target = path.join(HOME, 'data', 'profiles', sanitizeId(String(id)))
    if (!fs.existsSync(target)) return listProfiles()
    store.setConfig({ profile: sanitizeId(String(id)) })
    try {
      const globalCfg = path.join(HOME, 'data', 'config.json')
      const existing = fs.existsSync(globalCfg)
        ? JSON.parse(fs.readFileSync(globalCfg, 'utf8'))
        : {}
      existing.profile = sanitizeId(String(id))
      fs.writeFileSync(globalCfg, JSON.stringify(existing, null, 2), 'utf8')
    } catch (err) {
      console.error('[profile] 指针写入失败', err)
    }
    loadProfile(String(id))
    store.start()
    const meta = readProfileMeta(sanitizeId(String(id)))
    store.renamePet(meta.name)
    store.setConfig({ currentSkin: meta.skinId })
    applyConfig(store.getConfig())
    const pname = meta.name || sanitizeId(String(id))
    mainWindow?.setTitle(pname)
    panelWindow?.setTitle(pname + '-' + lastPanelLabel)
    if (storageWindow) storageWindow.setTitle(pname + '-资料库')
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:state:update', store.snapshot())
    }
    broadcastMedia()
    chatService.reset()
    return listProfiles()
  })

  guardedHandle(ipcMain, 'pet:skins:list', () => listSkins())
  guardedHandle(ipcMain, 'pet:skins:import', () => {
    void shell.openPath(userSkins())
    scanSkinsForNew()
    return listSkins()
  })
  guardedHandle(ipcMain, 'pet:skins:import:legacy', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择 Live2D 模型文件夹（需包含 .model3.json）',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths.length) return listSkins()
    const src = res.filePaths[0]
    const modelFile = fs.readdirSync(src).find((f) => f.endsWith('.model3.json'))
    if (!modelFile) return listSkins()
    const id = sanitizeId(path.basename(src))
    const target = path.join(userSkins(), id)
    fs.mkdirSync(target, { recursive: true })
    for (const f of fs.readdirSync(src)) {
      const full = path.join(src, f)
      if (fs.statSync(full).isDirectory()) {
        fs.cpSync(full, path.join(target, f), { recursive: true })
      } else if (/\.(moc3|model3\.json|physics3\.json|cdi3\.json|motion3\.json|exp3\.json|png)$/i.test(f)) {
        fs.copyFileSync(full, path.join(target, f))
      }
    }
    const skin = {
      id,
      name: id,
      version: '1.0.0',
      flavor: 'normal',
      avatar: { type: 'live2d', entry: modelFile, scale: 0.4 },
      motions: {},
      expressions: {}
    }
    fs.writeFileSync(path.join(target, 'skin.json'), JSON.stringify(skin, null, 2), 'utf8')
    return listSkins()
  })
  guardedHandle(ipcMain, 'pet:skin:calibrate', (_e, id: string, cal: unknown) => {
    const p = path.join(userSkins(), sanitizeId(String(id)), 'skin.json')
    try {
      const m = JSON.parse(fs.readFileSync(p, 'utf8'))
      m.avatar = { ...(m.avatar || {}), calibration: cal }
      fs.writeFileSync(p, JSON.stringify(m, null, 2), 'utf8')
      console.log('[skin] 校准已保存:', String(id))
    } catch (err) {
      console.error('[skin] 校准保存失败', err)
    }
  })

  guardedHandle(ipcMain, 'pet:skins:rename', (_e, id: string, name: string) => {
    const p = path.join(userSkins(), sanitizeId(String(id)), 'skin.json')
    try {
      const m = JSON.parse(fs.readFileSync(p, 'utf8'))
      m.name = String(name).trim() || m.id
      fs.writeFileSync(p, JSON.stringify(m, null, 2), 'utf8')
    } catch {
      /* 忽略 */
    }
    return listSkins()
  })

  guardedHandle(ipcMain, 'pet:skins:switch', (_e, id: string) => {
    if (!listSkins().some((s) => s.id === String(id))) return listSkins()
    store.setConfig({ currentSkin: String(id) })
    applyConfig(store.getConfig())
    chatService.reset()
    return listSkins()
  })

  guardedHandle(ipcMain, 'pet:ws:list', () => {
    const dir = path.join(HOME, 'data', 'workspace')
    fs.mkdirSync(dir, { recursive: true })
    return fs.readdirSync(dir).map((name) => ({
      name,
      size: fs.statSync(path.join(dir, name)).size
    }))
  })
  guardedHandle(ipcMain, 'pet:ws:del', (_e, name: string) => {
    const dir = path.join(HOME, 'data', 'workspace')
    const target = path.join(dir, String(name))
    if (target.startsWith(dir)) fs.rmSync(target, { force: true })
    return fs.readdirSync(dir).map((n) => ({ name: n, size: fs.statSync(path.join(dir, n)).size }))
  })
  guardedHandle(ipcMain, 'pet:ws:open', () => {
    const dir = path.join(HOME, 'data', 'workspace')
    fs.mkdirSync(dir, { recursive: true })
    void shell.openPath(dir)
  })

  // 数据目录：设置里展示 + 一键打开
  guardedHandle(ipcMain, 'pet:data:info', () => ({
    home: HOME,
    portable: process.platform === 'win32' && path.dirname(app.getPath('exe')) === HOME
  }))
  guardedOn(ipcMain, 'pet:data:open', () => void shell.openPath(HOME))
  guardedHandle(ipcMain, 'pet:hotkey:get', () => petHotkey)
  guardedHandle(ipcMain, 'pet:skins:repair', () => ensureSkins(true))
  guardedHandle(ipcMain, 'pet:flavor:get', () => currentFlavor())
  guardedOn(ipcMain, 'pet:skin:preview', (_e, id: string) => openSkinPreview(String(id)))
  guardedHandle(ipcMain, 'pet:update:check', async () => {
    try {
      const res = await fetch('https://api.github.com/repos/Tian-XiaRi/SodiumPet/releases/latest', {
        headers: { 'User-Agent': 'SodiumPet', Accept: 'application/vnd.github+json' }
      })
      if (!res.ok) return { ok: false, error: 'HTTP ' + res.status }
      const data = (await res.json()) as { tag_name?: string; html_url?: string }
      const latest = String(data.tag_name || '').replace(/^v/, '')
      const current = app.getVersion()
      const cmp = (a: string, b: string): number => {
        const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
        const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          const d = (pa[i] || 0) - (pb[i] || 0)
          if (d !== 0) return d
        }
        return 0
      }
      return { ok: true, current, latest, url: data.html_url || '', newer: cmp(latest, current) > 0 }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })
  guardedOn(ipcMain, 'pet:update:open', (_e, url: string) => {
    if (/^https:\/\/github\.com\//.test(String(url))) void shell.openExternal(String(url))
  })
  guardedHandle(ipcMain, 'pet:event:preview', (_e, id: string) => {
    const ev = getCustomEvents().find((x) => x.id === String(id))
    if (!ev) return { ok: false, error: '找不到这个事件' }
    fireCustomEvent(ev, true)
    return { ok: true }
  })
  guardedHandle(ipcMain, 'pet:data:choose', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择数据目录（存档 / 皮肤会复制过去，旧的不会删）',
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true }
    const target = res.filePaths[0]
    if (path.resolve(target) === path.resolve(HOME)) return { ok: false, error: '这就是当前的数据目录' }
    try {
      const profiles = path.join(target, 'data', 'profiles')
      if (fs.existsSync(profiles) && fs.readdirSync(profiles).length > 0) {
        return { ok: false, error: '这个文件夹里已经有别的存档了，请换一个空文件夹' }
      }
    } catch {
      /* 读不了就继续走写探针 */
    }
    try {
      fs.mkdirSync(path.join(target, 'data'), { recursive: true })
      const probe = path.join(target, 'data', '.probe')
      fs.writeFileSync(probe, 'ok')
      fs.unlinkSync(probe)
    } catch (err) {
      return { ok: false, error: '这个文件夹不可写：' + String(err) }
    }
    const skipped: string[] = []
    try {
      copyDataDir(path.join(HOME, 'data'), path.join(target, 'data'), skipped)
      const skinsSrc = path.join(HOME, 'skins')
      if (fs.existsSync(skinsSrc)) copyDataDir(skinsSrc, path.join(target, 'skins'), skipped)
    } catch (err) {
      return { ok: false, error: '复制数据失败：' + String(err) }
    }
    try {
      fs.writeFileSync(path.join(path.dirname(app.getPath('exe')), 'datadir.txt'), target, 'utf8')
    } catch (err) {
      return { ok: false, error: '写入目录标记失败（安装目录不可写？）：' + String(err) }
    }
    return { ok: true, target, skipped }
  })
  guardedOn(ipcMain, 'pet:app:relaunch', () => {
    app.relaunch()
    app.exit(0)
  })

  guardedHandle(ipcMain, 'pet:kb:list', () => kb.list())
  guardedHandle(ipcMain, 'pet:kb:add', (_e, name: string) => {
    // 修复：同 files:open，前缀比较可被同级同前缀目录绕过
    const src = resolveUnder(media.fileDir, String(name))
    if (src && fs.existsSync(src)) kb.addFromFile(src)
    return kb.list()
  })
  guardedHandle(ipcMain, 'pet:kb:del', (_e, name: string) => {
    kb.remove(String(name))
    return kb.list()
  })

  let lastImagePath = ''
  guardedOn(ipcMain, 'pet:file:drop', (_e, src: string) => {
    try {
      if (!src || !fs.existsSync(src)) return
      const base = path.basename(src)
      // 修复：落盘名统一走 safeFileName + 严格路径校验（原实现直接拼 basename）
      const stored = media.storeFile(src)
      if (!stored) return
      if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(base)) lastImagePath = src
      media.addFile(stored, src)
      broadcastMedia()
      say('（把东西收进抽屉）放好了，要用的时候跟我说~ (￣▽￣)', 5000)
    } catch (err) {
      console.error('[file] 收纳失败', err)
    }
  })

  guardedOn(ipcMain, 'pet:event:resolve', (_e, id: string) => {
    if (activeEvent?.id === String(id)) {
      const ev = activeEvent
      activeEvent = null
      if (ev.kind === 'custom') {
        const eff = ev.onResolve ?? {}
        if (!ev.preview) store.applyChatEffect(eff)
        mainWindow?.webContents.send(
          'pet:toast',
          (ev.preview ? '（预览）' : '') + (formatEffect(eff) || '处理好了')
        )
        mainWindow?.webContents.send('pet:event', null)
        say(ev.resolveText || '（开心）解决啦，谢谢你~ (￣▽￣)', 5000)
      } else {
        store.applyChatEffect({ mood: 8, oxidation: -12 })
        mainWindow?.webContents.send('pet:toast', '擦干啦：心情 +8 · 氧化 -12')
        mainWindow?.webContents.send('pet:event', null)
        say('（拍拍胸口）呼……擦干净了，谢谢你~ (￣▽￣)', 5000)
      }
    }
  })

  guardedOn(ipcMain, 'pet:bark', (_e, kind: string) => {
    if (kind === 'click') {
      const b = pickClickBark(barkState, Date.now())
      say(barkText(b.id, b.text, currentFlavor()), 4200)
    }
  })

  guardedOn(ipcMain, 'pet:menu:show', () => showMenu())
  guardedOn(ipcMain, 'pet:menu:toggle', () => toggleMenu())
  guardedOn(ipcMain, 'pet:chat:expand', (_e, open: boolean) => {
    chatExpanded = Boolean(open)
    positionChatBar()
  })
  let lastPanelLabel = '面板'

  guardedOn(ipcMain, 'pet:panel:title', (e, label: string) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (!w) return
    const name = store.snapshot().name || profileId
    w.setTitle(name + '-' + String(label))
    if (w === panelWindow) lastPanelLabel = String(label)
  })

  guardedOn(ipcMain, 'pet:storage:open', () => createStorageWindow())
  guardedOn(ipcMain, 'pet:music:open', () => createMusicWindow())
  guardedOn(ipcMain, 'pet:chatlog:open', () => createChatLogWindow())
  guardedHandle(ipcMain, 'pet:chatlog:list', () => readChatHistory())
  guardedHandle(ipcMain, 'pet:chatlog:clear', () => {
    try {
      fs.writeFileSync(chatHistoryPath(), '[]', 'utf8')
    } catch {
      /* ignore */
    }
    return []
  })
  guardedOn(ipcMain, 'pet:lyric:open', () => createLyricWindow())
  guardedOn(ipcMain, 'pet:lyric:close', () => {
    lyricWindow?.close()
  })
  guardedHandle(ipcMain, 'pet:music:choose', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择本地音乐文件夹',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths.length) return scanMusic()
    const picked = res.filePaths[0]
    const dirs = readMusicDirs()
    if (!dirs.some((d) => path.resolve(d.path).toLowerCase() === path.resolve(picked).toLowerCase())) {
      dirs.push({ path: picked, name: path.basename(picked) })
      writeMusicDirs(dirs)
    }
    const data = scanMusic()
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:music:list', data)
    }
    return data
  })
  guardedHandle(ipcMain, 'pet:music:remove', (_e, target: string) => {
    writeMusicDirs(readMusicDirs().filter((d) => d.path !== String(target)))
    const data = scanMusic()
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:music:list', data)
    }
    return data
  })
  guardedHandle(ipcMain, 'pet:music:list', () => scanMusic())
  guardedHandle(ipcMain, 'pet:music:base', () => (musicServerPort ? 'http://127.0.0.1:' + musicServerPort + '/' : ''))
  const playlistPath = () => path.join(HOME, 'data', 'music-playlist.json')
  const readPlaylist = (): Array<{ name: string; file: string }> => {
    try {
      return JSON.parse(fs.readFileSync(playlistPath(), 'utf8')) as Array<{
        name: string
        file: string
      }>
    } catch {
      return []
    }
  }
  guardedHandle(ipcMain, 'pet:music:playlist', () => readPlaylist())
  guardedHandle(ipcMain, 'pet:music:playlist:add', (_e, track: { name: string; file: string }) => {
    const list = readPlaylist()
    if (!list.some((t) => t.file === track.file)) list.push({ name: track.name, file: track.file })
    fs.writeFileSync(playlistPath(), JSON.stringify(list, null, 2), 'utf8')
    return list
  })
  guardedHandle(ipcMain, 'pet:music:playlist:remove', (_e, file: string) => {
    const list = readPlaylist().filter((t) => t.file !== String(file))
    fs.writeFileSync(playlistPath(), JSON.stringify(list, null, 2), 'utf8')
    return list
  })
  guardedHandle(ipcMain, 'pet:music:lyric', (_e, file: string) => {
    try {
      // 多音乐文件夹下 file 带「目录名/相对路径」前缀，必须用 resolveMusicFile 解析
      const rel = String(file).replace(MUSIC_EXT, '.lrc')
      const p = resolveMusicFile(rel)
      if (!p || !fs.existsSync(p)) return ''
      return fs.readFileSync(p, 'utf8')
    } catch {
      return ''
    }
  })
  guardedOn(ipcMain, 'pet:music:now', (_e, payload: unknown) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('pet:music:now', payload)
    }
  })
  guardedOn(ipcMain, 'pet:detail:open', () => createDetailWindow())
  guardedOn(ipcMain, 'pet:menu:hide', () => hideMenu())
  guardedOn(ipcMain, 'pet:menu:select', (_e, tab: string) => {
    hideMenu()
    createPanel(String(tab))
  })

  guardedOn(ipcMain, 'pet:panel:open', (_e, tab?: string, arg?: string) => createPanel(tab || undefined, arg || undefined))
  guardedOn(ipcMain, 'pet:panel:close', () => {
    panelWindow?.close()
  })

  guardedOn(ipcMain, 'pet:quit', () => {
    quitting = true
    app.quit()
  })

  guardedOn(ipcMain, 'pet:log', (_e, msg: string) => {
    console.log('[renderer]', msg)
  })
}

// ---------------------------------------------------------------- 拖拽
// 用主进程轮询鼠标屏幕坐标来移动窗口。
// 渲染层的 screenX/clientX 会被页面缩放影响，和 setPosition 的 DIP 不是同一套坐标，
// 直接相减会出现「越拖越偏」的漂移，所以拖拽逻辑完全不经过渲染层坐标。
let dragTimer: NodeJS.Timeout | null = null
let dragStartCursor: [number, number] = [0, 0]
let dragStartWin: [number, number] = [0, 0]

function startDrag(): void {
  if (!mainWindow) return
  dragStartWin = mainWindow.getPosition() as [number, number]
  const p = screen.getCursorScreenPoint()
  dragStartCursor = [p.x, p.y]
  if (dragTimer) clearInterval(dragTimer)

  // 30Hz 足够跟手；太快会让 DWM 对透明窗口做拉伸预览，看起来像"缩放"
  let lastX = dragStartWin[0]
  let lastY = dragStartWin[1]
  dragTimer = setInterval(() => {
    if (!mainWindow) return
    const c = screen.getCursorScreenPoint()
    const x = Math.round(dragStartWin[0] + (c.x - dragStartCursor[0]))
    const y = Math.round(dragStartWin[1] + (c.y - dragStartCursor[1]))
    if (x === lastX && y === lastY) return // 没动就不调用，减少无效 setPosition
    // 实时吸附：拖动过程中离屏幕边缘 24px 内就贴边（不用等松手）
    let nx = x
    let ny = y
    if (store.getConfig().edgeSnap) {
      const size = mainWindow.getSize()
      const area = screen.getDisplayMatching({ x, y, width: size[0], height: size[1] }).workArea
      const SNAP = 24
      if (Math.abs(x - area.x) <= SNAP) nx = area.x
      else if (area.x + area.width - (x + size[0]) <= SNAP) nx = area.x + area.width - size[0]
      if (Math.abs(y - area.y) <= SNAP) ny = area.y
      else if (area.y + area.height - (y + size[1]) <= SNAP) ny = area.y + area.height - size[1]
    }
    if (Math.abs(nx - lastX) < 2 && Math.abs(ny - lastY) < 2) return
    lastX = nx
    lastY = ny
    mainWindow.setPosition(Math.round(nx), Math.round(ny))
  }, 33)
}

function stopDrag(): void {
  if (dragTimer) {
    clearInterval(dragTimer)
    dragTimer = null
  }
  // 边缘吸附：离屏幕边缘 24px 以内就贴上去（设置里可关）
  if (!mainWindow || !store.getConfig().edgeSnap) return
  try {
    const b = mainWindow.getBounds()
    const area = screen.getDisplayMatching(b).workArea
    const SNAP = 24
    let x = b.x
    let y = b.y
    if (Math.abs(b.x - area.x) <= SNAP) x = area.x
    const rightGap = area.x + area.width - (b.x + b.width)
    if (rightGap <= SNAP) x = area.x + area.width - b.width
    if (Math.abs(b.y - area.y) <= SNAP) y = area.y
    const bottomGap = area.y + area.height - (b.y + b.height)
    if (bottomGap <= SNAP) y = area.y + area.height - b.height
    if (x !== b.x || y !== b.y) {
      mainWindow.setPosition(Math.round(x), Math.round(y))
    }
    // 位置可能被系统异步应用（多屏 DPI 下尤其明显），稍后再对齐一次浮动窗口
    const align = (): void => {
      positionBubble()
      positionChatBar()
      if (menuWindow?.isVisible()) positionMenu()
      mainWindow?.webContents.send('pet:config:update', store.getConfig())
    }
    // 强制 toggle 一次尺寸，让渲染层一定触发 resize 重排（模型回正）
    try {
      const bb = mainWindow.getBounds()
      mainWindow.setBounds({ ...bb, width: bb.width + 1 })
      mainWindow.setBounds(bb)
    } catch {
      /* 忽略 */
    }
    align()
    setTimeout(align, 50)
    setTimeout(align, 200)
  } catch (err) {
    console.warn('[snap] 吸附失败', err)
  }
}

// ---------------------------------------------------------------- 生命周期
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  // 别静默退出：同目录已经开着一个了，直接告诉用户
  app.whenReady().then(() => {
    try {
      dialog.showMessageBoxSync({
        type: 'info',
        title: '小钠已经在运行',
        message: '已经有一个小钠在运行了（同一个数据目录）。',
        detail: '数据目录：' + HOME + '\n\n如果你想同时跑两个不同版本，请让它们各自使用不同的数据目录。',
        buttons: ['好']
      })
    } catch {
      /* 极端情况下忽略 */
    }
    app.quit()
  })
} else {
  app.on('second-instance', () => mainWindow?.show())

  app.whenReady().then(() => {
    console.log('[pet] home =', HOME)
    ensureSkins()
    registerProtocol()
    registerIpc()
    createWindow()
    createTray()
    setupPetHotkey()
    setupFullscreenWatcher()
    applyConfig(store.getConfig())
    createChatBar()
    setTimeout(() => positionChatBar(), 600)
    bindStoreBroadcast()
    store.onAchievement((a) => {
      say('（举起小牌子）解锁成就：' + a.title + '！', 6000)
    })
    store.start()
    scheduleBarks()
    scheduleSuggestions()
    scheduleEvents()
    startCustomEventLoop()
    // 启动后自动检查一次更新（同一版本只提醒一次）
    setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch('https://api.github.com/repos/Tian-XiaRi/SodiumPet/releases/latest', {
            headers: { 'User-Agent': 'SodiumPet', Accept: 'application/vnd.github+json' }
          })
          if (!res.ok) return
          const data = (await res.json()) as { tag_name?: string }
          const latest = String(data.tag_name || '').replace(/^v/, '')
          const cur = app.getVersion()
          const cmp = (a: string, b: string): number => {
            const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
            const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
            for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
              const dd = (pa[i] || 0) - (pb[i] || 0)
              if (dd !== 0) return dd
            }
            return 0
          }
          if (!latest || cmp(latest, cur) <= 0) return
          const flag = path.join(HOME, 'data', 'update-notified.txt')
          try {
            if (fs.readFileSync(flag, 'utf8').trim() === latest) return
          } catch {
            /* 首次 */
          }
          fs.writeFileSync(flag, latest, 'utf8')
          say('（凑近一点）我听说新版本 v' + latest + ' 可以更新啦，去设置里点「检查更新」就好~', 8000)
        } catch {
          /* 离线忽略 */
        }
      })()
    }, 12_000)
    startMusicServer()

    // 皮肤目录扫描：手动放入的模型自动生成预设
    setInterval(() => {
      if (!scanSkinsForNew()) return
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('pet:skins:update', listSkins())
      }
    }, 3000)

    // 全屏视线跟随：主进程按 33ms 轮询光标（屏幕坐标，跨窗口 / 跨显示器都有效）
    setInterval(() => {
      const cfgNow = store.getConfig()
      const forceLook = !!process.env.PET_FORCE_EYE_FOLLOW
      if (!(cfgNow.eyeFollow || forceLook) || !mainWindow || mainWindow.isDestroyed()) return
      if (mainWindow.isMinimized()) return
      const p = screen.getCursorScreenPoint()
      const b = mainWindow.getBounds()
      mainWindow.webContents.send('pet:look', {
        x: p.x - b.x + cfgNow.cropLeft,
        y: p.y - b.y + cfgNow.cropTop,
        // 光标是否在窗口内（渲染层可用于复位/弱化）
        inside: p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
      })
    }, 33)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    // 常驻托盘
  })

  app.on('before-quit', () => {
    quitting = true
    globalShortcut.unregisterAll()
    store.dispose()
  })
}
