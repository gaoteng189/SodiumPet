/** 从首页启动桌宠后运行；传 menu 可以测试长按与返回。可通过 ANDROID_SERIAL 指定设备。 */
import { execFileSync } from 'node:child_process'

const adb = process.env.ADB || 'adb'
const serial = process.env.ANDROID_SERIAL || ''

function adbCmd(args) {
  return execFileSync(adb, serial ? ['-s', serial, ...args] : args, { encoding: 'utf8' })
}

function checkOverlay() {
  const dump = adbCmd(['shell', 'dumpsys', 'window', 'windows'])
  const windows = dump.split(/^\s*Window #\d+ Window\{/m).slice(1)
  const overlays = windows.filter((w) =>
    /\bpackage=lab\.elcross\.sodiumpet\b/.test(w) &&
    /\bty=APPLICATION_OVERLAY\b/.test(w)
  )
  const pet = overlays.find((w) => w.split('\n', 1)[0].includes('SodiumPet character}'))
  if (!pet) throw new Error('桌宠交互悬浮窗缺失或已隐藏')
  const display = pet.match(/\bmDisplayId=(\d+)/)?.[1]
  // WindowManager 省略各级透明度均为 1 时的 alpha 字段。
  const alpha = Number(pet.match(/\bmShownAlpha=([\d.]+)/)?.[1] ?? 1)
  if (display !== '0' || alpha <= 0 || /\bNOT_TOUCHABLE\b/.test(pet) || !/\bisOnScreen=true\b/.test(pet) || !/Surface: shown=true\b/.test(pet)) {
    throw new Error(`桌宠悬浮窗未显示在默认桌面屏幕上（display=${display}, alpha=${alpha}）`)
  }
  return {
    id: pet.split(' ', 1)[0],
    frame: pet.match(/\bframe=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/)?.slice(1).map(Number),
    menuOpen: /\bWATCH_OUTSIDE_TOUCH\b/.test(pet),
    count: overlays.length
  }
}

const before = checkOverlay()
console.log('[selftest] 桌宠交互悬浮窗已显示在桌面屏幕上')
if (process.argv.includes('menu')) {
  if (before.menuOpen || !before.frame) throw new Error('请先收起菜单，并确认角色窗口可见')
  const [left, top, right, bottom] = before.frame
  const x = String(Math.floor((left + right) / 2))
  const y = String(Math.floor((Math.max(0, top) + bottom) / 2))
  adbCmd(['shell', 'input', '-d', '0', 'swipe', x, y, x, y, '800'])
  const open = checkOverlay()
  if (!open.menuOpen || open.id !== before.id || open.count !== before.count) {
    throw new Error('长按后菜单没有在原角色窗口中打开')
  }
  adbCmd(['shell', 'input', '-d', '0', 'keyevent', 'KEYCODE_BACK'])
  const closed = checkOverlay()
  if (closed.menuOpen || closed.id !== before.id || closed.frame?.join() !== before.frame.join()) {
    throw new Error('返回后角色窗口未恢复到原位置与尺寸')
  }
  console.log('[selftest] 长按菜单与角色共用窗口，返回后角色位置与尺寸已恢复')
}
