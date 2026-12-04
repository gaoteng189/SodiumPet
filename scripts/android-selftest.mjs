/**
 * Android 自检：通过 WebView DevTools 协议检查桌宠引擎页面是否正常。
 *
 * 用法（先启动桌宠）：
 *   node scripts/android-selftest.mjs
 *   node scripts/android-selftest.mjs overlay   # 从首页启动后检查系统桌面上的悬浮窗，支持 release 包
 * 需要 adb 在 PATH，或设置 ADB 环境变量。
 */
import { execFileSync } from 'node:child_process'

const adb = process.env.ADB || 'adb'
const serial = process.env.ANDROID_SERIAL || ''

function adbCmd(args) {
  return execFileSync(adb, serial ? ['-s', serial, ...args] : args, { encoding: 'utf8' })
}

if (process.argv[2] === 'overlay') {
  const dump = adbCmd(['shell', 'dumpsys', 'window', 'windows'])
  const windows = dump.split(/^\s*Window #\d+ Window\{/m).slice(1)
  // 桌宠可以触摸但不取焦点。气泡不可触摸，全屏菜单可取焦点。
  const pet = windows.find((w) =>
    /\bpackage=lab\.elcross\.sodiumpet\b/.test(w) &&
    /\bty=APPLICATION_OVERLAY\b/.test(w) &&
    /\bNOT_FOCUSABLE\b/.test(w) && !/\bNOT_TOUCHABLE\b/.test(w)
  )
  if (!pet) throw new Error('桌宠交互悬浮窗缺失或已隐藏')
  const display = pet.match(/\bmDisplayId=(\d+)/)?.[1]
  // WindowManager 省略各级透明度均为 1 时的 alpha 字段。
  const alpha = Number(pet.match(/\bmShownAlpha=([\d.]+)/)?.[1] ?? 1)
  if (display !== '0' || alpha <= 0 || !/\bisOnScreen=true\b/.test(pet) || !/Surface: shown=true\b/.test(pet)) {
    throw new Error(`桌宠悬浮窗未显示在默认桌面屏幕上（display=${display}, alpha=${alpha}）`)
  }
  console.log(`[selftest] 桌宠交互悬浮窗已显示（display=${display}, alpha=${alpha}）`)
  process.exit(0)
}

function forwardDevtools() {
  const unix = adbCmd(['shell', 'cat', '/proc/net/unix'])
  const sockets = [...unix.matchAll(/@(webview_devtools_remote_\d+)/g)].map((m) => m[1])
  const unique = [...new Set(sockets)]
  if (unique.length === 0) throw new Error('没有找到 WebView 调试 socket（debug 包才会开启）')
  // 优先匹配桌宠进程自己的 socket，避免连到别的应用
  let pid = ''
  try {
    pid = adbCmd(['shell', 'pidof', 'lab.elcross.sodiumpet']).trim().split(/\s+/)[0]
  } catch {
    pid = ''
  }
  const own = pid ? unique.find((s) => s.endsWith('_' + pid)) : undefined
  const chosen = own ?? unique[unique.length - 1]
  try {
    adbCmd(['forward', '--remove', 'tcp:9222'])
  } catch {}
  adbCmd(['forward', 'tcp:9222', `localabstract:${chosen}`])
  return { sockets: unique, chosen, pid }
}

async function listPages() {
  const res = await fetch('http://127.0.0.1:9222/json')
  return res.json()
}

async function wsCall(url, expression, attempt = 1) {
  try {
    return await wsCallOnce(url, expression)
  } catch (err) {
    if (attempt >= 3) throw err
    await new Promise((r) => setTimeout(r, 400))
    return wsCall(url, expression, attempt + 1)
  }
}

function wsCallOnce(url, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => {
      try {
        ws.close()
      } catch {}
      reject(new Error('DevTools 超时'))
    }, 10_000)
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true }
        })
      )
    }
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id !== 1) return
      clearTimeout(timer)
      ws.close()
      if (msg.result?.exceptionDetails) {
        reject(new Error(msg.result.exceptionDetails.text || 'JS 异常'))
        return
      }
      resolve(msg.result?.result?.value)
    }
    ws.onerror = () => {
      clearTimeout(timer)
      reject(new Error('DevTools 连接失败'))
    }
  })
}

const PROBE = `(async () => {
  const out = {
    view: document.body.dataset.view,
    hasPetApi: typeof window.pet === 'object',
    platform: window.pet && window.pet.platform,
    stageCanvas: !!document.querySelector('.pet-stage canvas'),
    canvasSize: (() => {
      const c = document.querySelector('.pet-stage canvas')
      return c ? [c.width, c.height] : null
    })(),
    error: document.querySelector('.pet-error')?.textContent || '',
    hint: document.querySelector('.pet-hint')?.textContent || ''
  }
  try {
    const s = await window.pet.getState()
    out.petName = s.name
    out.levelExp = s.exp
    out.money = s.money
    out.stats = s.stats
    out.cooldowns = s.cooldowns
    out.job = s.job
  } catch (e) {
    out.stateError = String(e)
  }
  try {
    const c = await window.pet.getConfig()
    out.skin = c.currentSkin
    out.scale = c.scale
  } catch (e) {
    out.configError = String(e)
  }
  return JSON.stringify(out, null, 2)
})()`

const PAGE_PROBE = `(() => {
  const cs = getComputedStyle(document.body)
  const nav = performance.getEntriesByType('navigation')[0]
  const out = {
    view: document.body.dataset.view,
    hasPanel: !!document.querySelector('.panel, .storage, .detail, .mchat'),
    hasPetApi: typeof window.pet === 'object',
    platform: window.pet && window.pet.platform,
    theme: document.documentElement.dataset.theme,
    palette: document.documentElement.dataset.palette,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    bodyBg: cs.backgroundColor,
    panelBg: (() => {
      const el = document.querySelector('.panel, .storage, .detail, .mchat')
      return el ? getComputedStyle(el).backgroundColor : null
    })(),
    sinceNav: Math.round(performance.now()),
    dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    load: nav ? Math.round(nav.loadEventEnd) : null,
    text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400)
  }
  return JSON.stringify(out, null, 2)
})()`

const sockets = forwardDevtools()
console.log('[selftest] webview sockets:', sockets.sockets.join(', '))
console.log('[selftest] using:', sockets.chosen, 'pid:', sockets.pid)
let pages = await listPages()
console.log(
  '[selftest] pages:',
  pages.map((p) => `${p.title || '(no title)'} ${p.url}`).join('\n           ')
)
const petPage = pages.find((p) => /[?&]view=pet(&|$)/.test(p.url))
if (!petPage) throw new Error('没有找到桌宠页面')

const result = await wsCall(petPage.webSocketDebuggerUrl, PROBE)
console.log('[selftest] pet:')
console.log(result)

if (process.argv[2] === 'timing') {
  const which = process.argv[3] || 'panel'
  const t0 = Date.now()
  await wsCall(petPage.webSocketDebuggerUrl, `window.pet.openPanelAt(${JSON.stringify(which)}, '') ; true`)
  let mounted = null
  let dataReady = null
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 100))
    const list = await listPages()
    const page = list.find((p) => new URL(p.url).searchParams.get('view') === which)
    if (!page) continue
    try {
      const info = await wsCall(page.webSocketDebuggerUrl, PAGE_PROBE)
      const data = JSON.parse(info)
      if (!mounted && data.hasPanel) mounted = { elapsedMs: Date.now() - t0, sinceNav: data.sinceNav }
      if (mounted && !dataReady && /饱食度|照片图库|和小钠聊天/.test(data.text)) {
        dataReady = { elapsedMs: Date.now() - t0, page: data }
        break
      }
    } catch {
      /* 页面还没就绪 */
    }
  }
  console.log('[selftest] timing:', JSON.stringify({ mounted, dataReady }, null, 2))
}

if (process.argv[2] === 'evalview') {
  const target = process.argv[3] || 'panel'
  const expr = process.argv[4] || 'true'
  const list = await listPages()
  const page = list.find((p) => new URL(p.url).searchParams.get('view') === target)
  if (!page) throw new Error('没有 ' + target + ' 页面')
  const out = await wsCall(page.webSocketDebuggerUrl, expr)
  console.log('[selftest] ' + target + ':', out)
}

if (process.argv[2] === 'eval') {
  const out = await wsCall(petPage.webSocketDebuggerUrl, process.argv[3] || 'true')
  console.log('[selftest] eval:', out)
}

if (process.argv[2] === 'scale') {
  const value = Number(process.argv[3] || 1.2)
  const info = await wsCall(
    petPage.webSocketDebuggerUrl,
    `(async () => {
      const cfg = await window.pet.setConfig({ scale: ${value} })
      await new Promise((r) => setTimeout(r, 600))
      const rect = document.getElementById('root').getBoundingClientRect()
      return JSON.stringify({ scale: cfg.scale, rootWidth: rect.width, rootHeight: rect.height })
    })()`
  )
  console.log('[selftest] scale:', info)
}

if (process.argv[2] === 'actions') {
  const pet = await wsCall(petPage.webSocketDebuggerUrl, `(async () => {
    const before = await window.pet.getState()
    const r = await window.pet.action('pet')
    const after = await window.pet.getState()
    const cfg = await window.pet.setConfig({ theme: 'day' })
    await window.pet.setConfig({ theme: 'night' })
    const daily = await window.pet.getDailySpecial()
    const skins = await window.pet.getSkins()
    return JSON.stringify({ action: r, bondBefore: before.stats.bond, bondAfter: after.stats.bond, theme: cfg.theme, daily, skins })
  })()`)
  console.log('[selftest] actions:', pet)
  await wsCall(petPage.webSocketDebuggerUrl, 'window.pet.openChat(); true')
  await new Promise((r) => setTimeout(r, 4000))
  pages = await listPages()
  for (const page of pages) {
    const view = new URL(page.url).searchParams.get('view') || '?'
    if (view !== 'chat-page') continue
    const info = await wsCall(page.webSocketDebuggerUrl, PAGE_PROBE)
    console.log('[selftest] chat-page:')
    console.log(info)
  }
}

if (process.argv[2] === 'probe') {
  await new Promise((r) => setTimeout(r, 2500))
  pages = await listPages()
  for (const page of pages) {
    const view = new URL(page.url).searchParams.get('view') || '?'
    try {
      const info = await wsCall(page.webSocketDebuggerUrl, PAGE_PROBE)
      console.log(`[selftest] ${view}:`)
      console.log(info)
    } catch (err) {
      console.log(`[selftest] ${view}: 探测失败 ${err.message}`)
    }
  }
}

if (process.argv[2] === 'open') {
  await wsCall(petPage.webSocketDebuggerUrl, `window.pet.openPanelAt(${JSON.stringify(process.argv[3] || 'panel')}, ${JSON.stringify(process.argv[4] || '')}); true`)
  console.log('[selftest] 已请求打开界面:', process.argv[3] || 'panel')
  await new Promise((r) => setTimeout(r, 4000))
  pages = await listPages()
  for (const page of pages) {
    if (page === petPage) continue
    const view = new URL(page.url).searchParams.get('view') || '?'
    try {
      const info = await wsCall(page.webSocketDebuggerUrl, PAGE_PROBE)
      console.log(`[selftest] ${view}:`)
      console.log(info)
    } catch (err) {
      console.log(`[selftest] ${view}: 探测失败 ${err.message}`)
    }
  }
}

