import * as fs from 'node:fs'
import * as path from 'node:path'
import { canDeleteUnder, resolveUnder, safeFileName } from './pathGuard'

/** 本地知识库：data/knowledge 下的 .md/.txt，聊天时按关键词检索注入 */
/** 文件名去掉 1796381145715-01_ 这类时间戳/序号前缀，念起来自然些 */
export function cleanDocName(name: string): string {
  return name
    .replace(/^\d{8,}[-_]?/, '')
    .replace(/^\d{1,3}[-_]/, '')
    .replace(/\.(md|txt|json|csv|log|html?|ya?ml|js|ts|py|java|cpp|c|h)$/i, '')
}

export class KnowledgeBase {
  private docs: Array<{ name: string; content: string }> = []
  readonly dir: string

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'knowledge')
    fs.mkdirSync(this.dir, { recursive: true })
    this.reload()
  }

  reload(): void {
    this.docs = []
    for (const f of fs.readdirSync(this.dir)) {
      if (!/\.(md|txt|json|csv|log|html?|ya?ml|js|ts|py|java|cpp|c|h)$/i.test(f)) {
        console.warn('[kb] 跳过非文本文件（如需支持请转成 .md/.txt）:', f)
        continue
      }
      try {
        const content = fs.readFileSync(path.join(this.dir, f), 'utf8').slice(0, 20000)
        this.docs.push({ name: f, content })
      } catch {
        /* 跳过读不了的文件 */
      }
    }
  }

  /** 全部资料的名字（清洗后），用于「知识库里有哪些资料」这类问题 */
  docIndex(): string {
    return this.docs.map((d) => cleanDocName(d.name)).join('、')
  }

  list(): Array<{ name: string; chars: number }> {
    return this.docs.map((d) => ({ name: d.name, chars: d.content.length }))
  }

  addFromFile(src: string): void {
    // 修复：basename 后仍要清洗 Windows 非法字符与保留名
    const name = safeFileName(path.basename(src), 'note.md')
    try {
      fs.copyFileSync(src, path.join(this.dir, name))
    } catch (err) {
      console.error('[kb] 导入失败', err)
      return
    }
    this.reload()
  }

  /** 修复：原实现直接拼接 name 后 rmSync，可删除任意文件 */
  remove(name: string): void {
    const target = resolveUnder(this.dir, name)
    if (!target || !canDeleteUnder(this.dir, target)) {
      console.warn('[kb] 拒绝删除越界路径', name)
      return
    }
    fs.rmSync(target, { force: true })
    this.reload()
  }

  /** 关键词打分，返回最相关的 1~2 段上下文（最多约 700 字） */
  search(query: string): string {
    if (this.docs.length === 0) return ''
    const rawTerms = query
      .split(/[\s，。？！、,.!?；;：:]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
    if (rawTerms.length === 0) return ''

    // 长词拆成二元组，中文短语也能命中
    const terms = new Set<string>()
    for (const t of rawTerms) {
      terms.add(t)
      if (t.length > 4) {
        for (let i = 0; i + 2 <= t.length; i++) terms.add(t.slice(i, i + 2))
      }
    }

    const scored = this.docs
      .map((d) => {
        const lower = d.content.toLowerCase()
        let score = 0
        for (const t of terms) {
          const idx = lower.indexOf(t.toLowerCase())
          if (idx >= 0) score += 1 + (idx < 200 ? 2 : 0)
        }
        return { d, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)

    if (scored.length === 0) return ''

    const parts = scored.slice(0, 5).map((x) => {
      let snippet = x.d.content
      for (const t of terms) {
        const idx = x.d.content.toLowerCase().indexOf(t.toLowerCase())
        if (idx >= 0) {
          snippet = x.d.content.slice(Math.max(0, idx - 200), idx + 900)
          break
        }
      }
      return `【${cleanDocName(x.d.name)}】\n${snippet}`
    })
    return parts.join('\n\n')
  }
}


/** 给没命中关键词时的兜底上下文：资料清单 + 每篇开头摘要 */
export function knowledgeSummary(kb: { list: () => Array<{ name: string }>, read?: (n: string) => string }): string {
  const files = kb.list()
  if (!files.length) return ''
  return files
    .slice(0, 5)
    .map((f) => f.name)
    .join('、')
}
