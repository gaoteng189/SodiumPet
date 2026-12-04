/** 从首页启动桌宠后运行 node scripts/android-selftest.mjs，可通过 ANDROID_SERIAL 指定设备。 */
import { execFileSync } from 'node:child_process'

const adb = process.env.ADB || 'adb'
const serial = process.env.ANDROID_SERIAL || ''

function adbCmd(args) {
  return execFileSync(adb, serial ? ['-s', serial, ...args] : args, { encoding: 'utf8' })
}

function checkOverlay() {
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

}

checkOverlay()
