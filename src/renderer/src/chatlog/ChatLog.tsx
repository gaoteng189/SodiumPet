import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { LlmConfig } from '../../../shared/llm'

type Msg = { role: 'user' | 'assistant'; text: string; at: number }

export default function ChatLog(): React.JSX.Element {
  const [list, setList] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [llm, setLlm] = useState<LlmConfig | null>(null)
  const [showParams, setShowParams] = useState(false)
  const [theme, setTheme] = useState<'day' | 'night'>('night')
  const [saved, setSaved] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const reload = async (): Promise<void> => {
    setList((await api()?.getChatHistory()) ?? [])
  }

  useEffect(() => {
    void reload()
    void api()?.getLlm().then(setLlm)
    void api()?.getConfig().then((c) => {
      setTheme(c.theme)
      document.documentElement.dataset.theme = c.theme
    })
    const offCfg = api()?.onConfig((c) => {
      setTheme(c.theme)
      document.documentElement.dataset.theme = c.theme
    })
    const offLog = api()?.onChatLogUpdated(() => void reload())
    return () => {
      offCfg?.()
      offLog?.()
    }
  }, [])

  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [list])

  const day = theme === 'day'
  const c = {
    bg: day ? '#eef2f8' : '#0d1017',
    fg: day ? '#1b2434' : '#e8eef7',
    panel: day ? '#ffffff' : '#161d29',
    border: day ? '#d5ddea' : '#232b3a',
    user: day ? '#3f7fd6' : '#2a3b57',
    other: day ? '#ffffff' : '#1a2231',
    inputBg: day ? '#ffffff' : '#101722'
  }

  const send = async (): Promise<void> => {
    const t = text.trim()
    if (!t || busy) return
    setText('')
    setBusy(true)
    try {
      await api()?.chat(t)
    } finally {
      setBusy(false)
      await reload()
    }
  }

  const saveParams = async (): Promise<void> => {
    if (!llm) return
    const dirty = llm.apiKey.length > 0 && !llm.apiKey.includes('****')
    const patch: Partial<LlmConfig> = {
      baseUrl: llm.baseUrl,
      model: llm.model,
      temperature: llm.temperature,
      reasoningEffort: llm.reasoningEffort ?? '',
      enabled: llm.enabled
    }
    if (dirty) patch.apiKey = llm.apiKey
    const next = await api()?.setLlm(patch)
    if (next) setLlm(next)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 1600)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: c.bg, color: c.fg, fontFamily: 'system-ui, "Microsoft YaHei", sans-serif' }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px',
          borderBottom: `1px solid ${c.border}`, background: c.panel,
          WebkitAppRegion: 'drag'
        } as React.CSSProperties}
      >
        <b style={{ flex: 1 }}>和小钠聊天</b>
        {saved && <span style={{ fontSize: 12, color: '#5ad1ff' }}>已保存参数</span>}
        <button className="mini" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => setShowParams((v) => !v)}>
          参数
        </button>
        <button
          className="mini"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          onClick={() => void api()?.clearChatHistory().then(() => reload())}
        >
          清空
        </button>
        <button
          className="icon-btn"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          onClick={() => window.close()}
          title="关闭"
        >
          ✕
        </button>
      </div>

      {showParams && llm && (
        <div style={{ padding: 12, borderBottom: `1px solid ${c.border}`, display: 'grid', gap: 8, background: c.panel }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 72 }}>接口地址</span>
            <input className="text-input" value={llm.baseUrl} onChange={(e) => setLlm({ ...llm, baseUrl: e.target.value })} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 72 }}>模型</span>
            <input className="text-input" value={llm.model} onChange={(e) => setLlm({ ...llm, model: e.target.value })} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 72 }}>API 密钥</span>
            <input className="text-input" value={llm.apiKey} onChange={(e) => setLlm({ ...llm, apiKey: e.target.value })} />
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 72 }}>温度</span>
            <input
              type="range" min={0.2} max={1.4} step={0.05} value={llm.temperature}
              onChange={(e) => setLlm({ ...llm, temperature: Number(e.target.value) })}
            />
            <b>{llm.temperature.toFixed(2)}</b>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ width: 72 }}>推理强度</span>
            <select
              className="text-input" value={llm.reasoningEffort ?? ''}
              onChange={(e) => setLlm({ ...llm, reasoningEffort: e.target.value as '' | 'low' | 'medium' | 'high' })}
            >
              <option value="">不发送</option>
              <option value="low">低（少想一点，省 token）</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </label>
          <button className="mini wide" onClick={() => void saveParams()}>
            保存参数
          </button>
        </div>
      )}

      <div ref={boxRef} style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.length === 0 && <div style={{ opacity: 0.6, fontSize: 13 }}>还没有聊天记录。下面输入一句话开始吧～</div>}
        {list.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '82%', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              padding: '8px 10px', borderRadius: 10, lineHeight: 1.5, fontSize: 14,
              background: m.role === 'user' ? c.user : c.other,
              color: m.role === 'user' ? '#ffffff' : c.fg
            }}
          >
            {m.text}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: `1px solid ${c.border}`, background: c.panel }}>
        <textarea
          className="text-input"
          style={{ flex: 1, height: 52, resize: 'none', background: c.inputBg, color: c.fg }}
          value={text}
          placeholder={busy ? '小钠思考中…' : '和小钠说点什么（Enter 发送，Shift+Enter 换行）'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <button className="mini" disabled={busy || !text.trim()} onClick={() => void send()}>
          发送
        </button>
      </div>
    </div>
  )
}
