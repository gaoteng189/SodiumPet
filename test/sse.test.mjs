// 校验 OpenAI 兼容 SSE 的解析：桌面端与 Android 引擎共用这套逻辑。
import { SseParser, parseFullReply, parseSseLine } from '../out/shared/sse.js'

let pass = 0
let fail = 0

function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1
    console.log(`  PASS  ${name}`)
  } else {
    fail += 1
    console.log(`  FAIL  ${name}${extra ? ' :: ' + extra : ''}`)
  }
}

console.log('[1] 单行解析')
ok('标准 delta', parseSseLine('data: {"choices":[{"delta":{"content":"你好"}}]}') === '你好')
ok('带 \\r', parseSseLine('data: {"choices":[{"delta":{"content":"嗨"}}]}\r') === '嗨')
ok('data: 后无空格', parseSseLine('data:{"choices":[{"delta":{"content":"x"}}]}') === 'x')
ok('[DONE] 不出内容', parseSseLine('data: [DONE]') === '')
ok('忽略注释行', parseSseLine(': ping') === '')
ok('忽略 event 行', parseSseLine('event: message') === '')
ok('忽略非 JSON', parseSseLine('data: not-json') === '')
ok('忽略空 content', parseSseLine('data: {"choices":[{"delta":{}}]}') === '')

console.log('[2] 切分拼接')
const p = new SseParser()
const all = []
// 故意从 JSON 中间切开
all.push(...p.push('data: {"choices":[{"del'))
all.push(...p.push('ta":{"content":"分"}}]}\ndata: {"choices":[{"delta":{"content":"片"}}]}\n'))
all.push(...p.flush())
ok('跨块增量完整', all.join('') === '分片', JSON.stringify(all))

console.log('[3] 结尾残留行')
const p2 = new SseParser()
p2.push('data: {"choices":[{"delta":{"content":"尾巴"}}]}')
ok('flush 取出末行', p2.flush().join('') === '尾巴')

console.log('[4] 非流式兜底')
ok(
  '完整 JSON 回复',
  parseFullReply('{"choices":[{"message":{"content":"整段回复"}}]}') === '整段回复'
)
ok('空响应体', parseFullReply('') === '')
ok('非 JSON 原样不返回', parseFullReply('<html>502</html>') === '')

console.log(`\n通过 ${pass} / 失败 ${fail}`)
process.exit(fail === 0 ? 0 : 1)
