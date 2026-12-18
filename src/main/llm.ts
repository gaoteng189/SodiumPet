import {
  fallbackReply,
  systemPrompt,
  type ChatMessage,
  type LlmConfig
} from '../shared/llm'
import type { PetSave } from '../shared/petState'

export class ChatService {
  private history: ChatMessage[] = []

  constructor(
    private readonly getConfig: () => LlmConfig,
    private readonly getSave: () => PetSave
  ) {}

  reset(): void {
    this.history = []
  }

  async ask(text: string): Promise<string> {
    let full = ''
    await this.askStream(text, (chunk) => {
      full += chunk
    })
    return full
  }

  /** 纯文本补全（不带桌宠人设、不写入聊天历史），用于资料整理 */
  async completeRaw(system: string, user: string): Promise<string> {
    const cfg = this.getConfig()
    if (!cfg.enabled || !cfg.apiKey) throw new Error('LLM 未配置')
    const base = String(cfg.baseUrl || '')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/chat\/completions$/i, '')
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        temperature: 0.3,
        max_tokens: 260,
        stream: false
      }),
      signal: AbortSignal.timeout(30_000)
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`HTTP ${res.status} ${body.slice(0, 160)}`)
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
    return String(json.choices?.[0]?.message?.content ?? '')
      .replace(/<think[\s\S]*?<\/think>/gi, '')
      .replace(/<\/?(?:think|thinking)>/gi, '')
      .trim()
  }

  /** 流式请求：每收到一段 delta 就回调一次，返回完整回复 */
  async askStream(
    text: string,
    onChunk: (chunk: string) => void,
    extraContext = "",
    imageDataUrl = "",
    flavor = "chemistry"
  ): Promise<string> {
    const cfg = this.getConfig()
    if (!cfg.enabled || !cfg.apiKey) {
      const reply = fallbackReply(text.length + Date.now())
      onChunk(reply)
      return reply
    }

    const sys = systemPrompt(this.getSave(), cfg, flavor)
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: extraContext ? `${sys}\n\n【知识库参考，可用可不用】\n${extraContext}` : sys
      },
      ...this.history.slice(-cfg.maxHistory),
      {
        role: 'user',
        content: imageDataUrl
          ? [
              { type: 'text', text },
              { type: 'image_url', image_url: { url: imageDataUrl } }
            ]
          : text
      }
    ]

    // 兼容用户直接填完整 endpoint（如智谱 .../v4/chat/completions）
    const base = String(cfg.baseUrl || '')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/chat\/completions$/i, '')
    const url = `${base}/chat/completions`
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: cfg.temperature,
        max_tokens: 320,
        stream: true,
        ...(cfg.reasoningEffort ? { reasoning_effort: cfg.reasoningEffort } : {})
      }),
      signal: AbortSignal.timeout(45_000)
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`)
    }
    if (!res.body) throw new Error('无响应体')

    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let raw = ''
    let shown = 0
    let buf = ''
    const sanitize = (text: string): string =>
      text
        // 完整的 think 块
        .replace(/<think[\s\S]*?<\/think>/gi, '')
        .replace(/<thinking[\s\S]*?<\/thinking>/gi, '')
        // 还没闭合的 think 块（流式中途）
        .replace(/<think(?![^<]*<\/think)[\s\S]*$/i, '')
        .replace(/<thinking(?![^<]*<\/thinking)[\s\S]*$/i, '')
        // 残留标签与特殊 token
        .replace(/<\/?(?:think|thinking)>/gi, '')
        .replace(/<\|[^|]*\|>/g, '')
        .replace(/^[\s\S]*?/g, '')

    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const ln of lines) {
        const line = ln.trim()
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') continue
        try {
          const json = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string } }>
          }
          const d = json.choices?.[0]?.delta ?? {}
          // reasoning_content 是模型的思考过程，不展示
          const delta = (d as { content?: string }).content ?? ''
          if (delta) {
            raw += delta
            const text = sanitize(raw)
            if (text.length > shown) {
              onChunk(text.slice(shown))
              shown = text.length
            }
          }
        } catch {
          // 忽略不完整的 JSON 行
        }
      }
    }

    const full = sanitize(raw).trim()
    if (!full) throw new Error('空回复（模型只输出了思考内容？）')

    this.history.push({ role: 'user', content: text }, { role: 'assistant', content: full })
    const cap = cfg.maxHistory * 2
    if (this.history.length > cap) this.history = this.history.slice(-cap)
    return full
  }
}
