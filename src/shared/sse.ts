/**
 * OpenAI 兼容接口的流式解析。
 *
 * SSE 每行形如 `data: {"choices":[{"delta":{"content":"你"}}]}`，
 * 以 `data: [DONE]` 结束；中间还可能夹着 `: ping`、`event:` 之类的行。
 * 有的中转/代理会忽略 stream 直接返回一个完整 JSON，这里一并兜底。
 */

export interface ChatDelta {
  delta?: { content?: string }
}

/** 解析一行 SSE，返回本行携带的增量文本（无内容返回空串） */
export function parseSseLine(raw: string): string {
  const line = raw.replace(/\r$/, '').trim()
  if (!line.startsWith('data:')) return ''
  const data = line.slice(5).trim()
  if (!data || data === '[DONE]') return ''
  try {
    const json = JSON.parse(data) as {
      choices?: Array<ChatDelta & { message?: { content?: string } }>
      error?: { message?: string }
    }
    if (json.error?.message) return ''
    const choice = json.choices?.[0]
    return choice?.delta?.content ?? choice?.message?.content ?? ''
  } catch {
    return ''
  }
}

/** 服务端没走流式时，从整个响应体里取完整回复 */
export function parseFullReply(text: string): string {
  const body = text.trim()
  if (!body) return ''
  try {
    const json = JSON.parse(body) as {
      choices?: Array<{ message?: { content?: string }; delta?: { content?: string } }>
    }
    const choice = json.choices?.[0]
    return choice?.message?.content ?? choice?.delta?.content ?? ''
  } catch {
    return ''
  }
}

/**
 * 增量解析器：喂入任意切分的原始文本，返回解析出的增量片段。
 * 内部保留未完成的一行，下次继续拼接。
 */
export class SseParser {
  private buf = ''

  push(text: string): string[] {
    this.buf += text
    const lines = this.buf.split('\n')
    this.buf = lines.pop() ?? ''
    const out: string[] = []
    for (const line of lines) {
      const delta = parseSseLine(line)
      if (delta) out.push(delta)
    }
    return out
  }

  /** 流结束时处理残留的最后一行 */
  flush(): string[] {
    if (!this.buf) return []
    const delta = parseSseLine(this.buf)
    this.buf = ''
    return delta ? [delta] : []
  }
}
