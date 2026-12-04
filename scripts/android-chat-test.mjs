/**
 * Android 聊天链路自检：把引擎的 AI 配置指向本地模拟服务，发一条消息并检查解析结果。
 *   node scripts/android-chat-test.mjs [baseUrl]
 * 需要：adb 设备、桌宠已启动、scripts/mock-openai.mjs 在跑、adb reverse tcp:8765 tcp:8765
 */
import { execFileSync } from 'node:child_process'

const adb = process.env.ADB || 'adb'
const serial = process.env.ANDROID_SERIAL || ''
const baseUrl = process.argv[2] || 'http://127.0.0.1:8765/v1'

function adbCmd(args) {
  return execFileSync(adb, serial ? ['-s', serial, ...args] : args, { encoding: 'utf8' })
}

const pid = adbCmd(['shell', 'pidof', 'lab.elcross.sodiumpet']).trim().split(/\s+/)[0]
if (!pid) throw new Error('应用未运行')
try {
  adbCmd(['forward', '--remove', 'tcp:9222'])
} catch {}
adbCmd(['forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`])

const pages = await (await fetch('http://127.0.0.1:9222/json')).json()
const engine = pages.find((p) => /[?&]view=pet(&|$)/.test(p.url))
if (!engine) throw new Error('找不到引擎页面')

function evalIn(url, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => {
      try {
        ws.close()
      } catch {}
      reject(new Error('DevTools 超时'))
    }, 90_000)
    ws.onopen = () =>
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true }
        })
      )
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id !== 1) return
      clearTimeout(timer)
      ws.close()
      if (msg.result?.exceptionDetails) reject(new Error(JSON.stringify(msg.result.exceptionDetails)))
      else resolve(msg.result?.result?.value)
    }
    ws.onerror = () => {
      clearTimeout(timer)
      reject(new Error('DevTools 连接失败'))
    }
  })
}

const result = await evalIn(
  engine.webSocketDebuggerUrl,
  `(async () => {
    const before = await window.pet.getLlm()
    await window.pet.setLlm({ enabled: true, baseUrl: ${JSON.stringify(baseUrl)}, apiKey: 'sk-mock-key', model: 'mock', temperature: 0.8 })
    const r = await window.pet.chat('你好')
    const bubble = await window.pet.getBubble()
    const log = await window.pet.getChatLog()
    await window.pet.setLlm({ enabled: before.enabled, baseUrl: before.baseUrl, model: before.model })
    return JSON.stringify({ reply: r.reply, ok: r.ok, bubble: bubble && bubble.text, last: log.at(-1) && log.at(-1).text }, null, 2)
  })()`
)

console.log('[chat-test]', result)
const data = JSON.parse(result)
const clean = !/data:\s*\{/.test(data.reply) && !/data:\s*\{/.test(data.bubble || '')
console.log(clean ? '[chat-test] PASS 无原始 SSE 泄漏' : '[chat-test] FAIL 回复中包含原始 SSE')
process.exit(clean && data.ok ? 0 : 1)
