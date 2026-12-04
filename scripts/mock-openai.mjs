// 本地 SSE 模拟服务：模拟 OpenAI 兼容流式接口，用于验证 Android 端解析。
// 用法：node scripts/mock-openai.mjs [port]
import http from 'node:http'

const port = Number(process.argv[2] || 8765)
const pieces = ['你', '好呀', '，', '我是小钠', '~', ' (￣▽￣)', ' 今天', '想聊点', '什么？']

const server = http.createServer((req, res) => {
  // 允许浏览器端（localhost:5273）直接调用
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(404).end('not found')
    return
  }
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    console.log(`[mock] ${req.method} ${req.url} len=${body.length}`)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })
    // 先发一个注释行，模拟部分中转的行为
    res.write(': ping\n\n')
    let i = 0
    const timer = setInterval(() => {
      if (i >= pieces.length) {
        res.write('data: [DONE]\n\n')
        clearInterval(timer)
        res.end()
        return
      }
      const payload = {
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        model: 'mock',
        choices: [{ index: 0, delta: { content: pieces[i] }, finish_reason: null }]
      }
      // 故意把一帧拆成两段写，验证跨块拼接
      const line = `data: ${JSON.stringify(payload)}\n\n`
      const mid = Math.floor(line.length / 2)
      res.write(line.slice(0, mid))
      setTimeout(() => res.write(line.slice(mid)), 30)
      i += 1
    }, 120)
  })
})

server.listen(port, '0.0.0.0', () => console.log(`[mock] listening on http://127.0.0.1:${port}`))
