import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  DEFAULT_CONFIG,
  applyElapsed,
  buy,
  createSave,
  itemById,
  petHead,
  rest,
  startJob,
  useItem,
  cancelJob,
  statCap,
  type ActionResult,
  type PetConfig,
  type PetSave
} from '../shared/petState'
import { DEFAULT_LLM, BUILTIN_PERSONA, type LlmConfig } from '../shared/llm'
import { safeStorage } from 'electron'
import { ACHIEVEMENTS } from '../shared/achievements'
import { presetsFor, type PresetDialogue } from '../shared/dialogue'

const PRESET_CYCLE_MS = 30 * 60 * 1000

const OFFLINE_CAP_SECONDS = 12 * 3600

export class StateStore {
  private save: PetSave
  private config: PetConfig
  private readonly file: string
  private readonly configFile: string
  private readonly llmFile: string
  private llm: LlmConfig
  private llmLoaded = false
  private timer: NodeJS.Timeout | null = null
  private readonly listeners = new Set<(s: PetSave) => void>()
  private readonly configListeners = new Set<(c: PetConfig) => void>()
  private readonly achievementListeners = new Set<(a: { title: string; desc: string; icon: string }) => void>()
  private lastSaveAt = 0

  constructor(private readonly dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true })
    this.file = path.join(dataDir, 'save.json')
    this.configFile = path.join(dataDir, 'config.json')
    this.llmFile = path.join(dataDir, 'llm.json')
    this.save = this.load()
    this.config = this.loadConfig()
    // 不在构造期读：此时 app 还没 ready，safeStorage 不可用，会把加密的 API Key 解成空
    this.llm = this.normalizeLlm({ ...DEFAULT_LLM })
  }

  private load(): PetSave {
    const now = Date.now()
    let save: PetSave
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      save = JSON.parse(raw) as PetSave
      if (!save || save.version !== 2 || !save.stats || !save.inventory) throw new Error('存档版本不匹配')
      if (!save.counters) save.counters = {}
      if (typeof save.dailyGiftDay !== 'string') save.dailyGiftDay = ''
      if (typeof save.sleeping !== 'boolean') save.sleeping = false
      if (typeof save.accidentForgiven !== 'boolean') save.accidentForgiven = false
      if (typeof save.playtimeMs !== 'number') save.playtimeMs = 0
      if (typeof save.birthday !== 'string') save.birthday = ''
      if (typeof save.birthdaySetAt !== 'number') save.birthdaySetAt = 0
      if (!save.achievements) save.achievements = {}
      if (!Array.isArray(save.log)) save.log = []
    } catch {
      return createSave(now)
    }

    // 旧存档统计修复：v0.2.9 之前的自动购买没有记录 buy: 计数，
    // 导致「使用次数 > 购买次数」；这里一次性把购买次数补齐到使用次数
    if (!save.countersFixed) {
      for (const key of Object.keys(save.counters ?? {})) {
        if (!key.startsWith('use:')) continue
        const id = key.slice(4)
        const buyKey = 'buy:' + id
        const used = save.counters[key] ?? 0
        if ((save.counters[buyKey] ?? 0) < used) save.counters[buyKey] = used
      }
      save.countersFixed = true
    }
    const elapsed = Math.min(Math.max((now - save.lastTick) / 1000, 0), OFFLINE_CAP_SECONDS)
    if (elapsed > 0) {
      // 离线掉落实测太快：按在线速率的一半结算（在线 tick 不受影响）
      applyElapsed(save, elapsed * 0.5, now, false)
      console.log(`[state] 离线 ${Math.round(elapsed / 60)} 分钟已结算（不计入累计在线）`)
    }
    save.lastTick = now
    return save
  }

  private loadLlm(): LlmConfig {
    try {
      const raw = fs.readFileSync(this.llmFile, 'utf8')
      const data = JSON.parse(raw) as Partial<LlmConfig> & { apiKeyEnc?: string }
      let apiKey = data.apiKey ?? ''
      if (data.apiKeyEnc) {
        try {
          apiKey = safeStorage.decryptString(Buffer.from(data.apiKeyEnc, 'base64'))
        } catch (err) {
          console.warn('[llm] 解密 API Key 失败（换过系统账号或机器？），需要重新填一次', err)
        }
      }
      return this.normalizeLlm({ ...DEFAULT_LLM, ...data, apiKey })
    } catch {
      return this.normalizeLlm({ ...DEFAULT_LLM })
    }
  }

  /** 兼容旧 llm.json：补齐 personas，并保证 activePersona 指向存在的卡 */
  private normalizeLlm(cfg: LlmConfig): LlmConfig {
    const cards = Array.isArray(cfg.personas) ? cfg.personas.filter((p) => p && p.id) : []
    if (!cards.some((p) => p.builtin)) cards.unshift({ ...BUILTIN_PERSONA })
    const active = cards.some((p) => p.id === cfg.activePersona) ? cfg.activePersona : cards[0].id
    return { ...cfg, personas: cards, activePersona: active }
  }

  private ensureLlm(): void {
    if (this.llmLoaded) return
    this.llmLoaded = true
    this.llm = this.loadLlm()
  }

  getLlm(): LlmConfig {
    this.ensureLlm()
    return { ...this.llm }
  }

  setLlm(patch: Partial<LlmConfig>): LlmConfig {
    this.ensureLlm()
    this.llm = { ...this.llm, ...patch }
    try {
      // API Key 以明文写入本机存档（DPAPI 加密在部分环境/时机不可用，曾导致重启后钥匙被清空）
      // 兼容老文件：读到 apiKeyEnc 时仍会尝试解密迁移成明文
      const out: Record<string, unknown> = { ...this.llm }
      delete out.apiKeyEnc
      fs.writeFileSync(this.llmFile, JSON.stringify(out, null, 2), 'utf8')
    } catch (err) {
      console.error('[llm] 保存失败', err)
    }
    return { ...this.llm }
  }

  /** 给渲染层看的脱敏配置 */
  maskedLlm(): LlmConfig {
    this.ensureLlm()
    const key = this.llm.apiKey
    return {
      ...this.llm,
      apiKey: key ? `${key.slice(0, 4)}****${key.slice(-4)}` : ''
    }
  }

  private loadConfig(): PetConfig {
    try {
      const raw = fs.readFileSync(this.configFile, 'utf8')
      return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<PetConfig>) }
    } catch {
      return { ...DEFAULT_CONFIG }
    }
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), 1000)
    this.saveNow()
  }

  private tick(): void {
    const now = Date.now()
    const dt = Math.min(Math.max((now - this.save.lastTick) / 1000, 0), 5)
    if (dt <= 0) return
    applyElapsed(this.save, dt, now)
    this.save.lastTick = now
    this.checkAchievements()
    this.emit()
    if (now - this.lastSaveAt > 15_000) this.saveNow()
  }

  snapshot(): PetSave {
    return JSON.parse(JSON.stringify(this.save)) as PetSave
  }

  getConfig(): PetConfig {
    return { ...this.config }
  }

  setConfig(patch: Partial<PetConfig>): PetConfig {
    this.config = { ...this.config, ...patch }
    try {
      fs.writeFileSync(this.configFile, JSON.stringify(this.config, null, 2), 'utf8')
    } catch (err) {
      console.error('[config] 保存失败', err)
    }
    for (const cb of this.configListeners) cb({ ...this.config })
    return { ...this.config }
  }

  onAchievement(cb: (a: { title: string; desc: string; icon: string }) => void): () => void {
    this.achievementListeners.add(cb)
    return () => this.achievementListeners.delete(cb)
  }

  /** 检查成就，返回本次新解锁的成就 */
  checkAchievements(): Array<{ title: string; desc: string; icon: string }> {
    const unlocked: Array<{ title: string; desc: string; icon: string }> = []
    for (const a of ACHIEVEMENTS) {
      if (this.save.achievements[a.id]) continue
      let ok = false
      try {
        ok = a.check(this.save)
      } catch {
        ok = false
      }
      if (ok) {
        this.save.achievements[a.id] = Date.now()
        unlocked.push({ title: a.title, desc: a.desc, icon: a.icon })
      }
    }
    if (unlocked.length > 0) {
      this.pushLog('解锁成就：' + unlocked.map((a) => a.title).join('、'))
      this.saveNow()
      for (const a of unlocked) for (const cb of this.achievementListeners) cb(a)
    }
    return unlocked
  }

  pushLog(text: string): void {
    const stamp = new Date()
    const hh = String(stamp.getHours()).padStart(2, '0')
    const mm = String(stamp.getMinutes()).padStart(2, '0')
    this.save.log.unshift(hh + ':' + mm + ' ' + text)
    if (this.save.log.length > 60) this.save.log.length = 60
  }

  /** 取当前可用预设（到期或换风格则重新随机一组，5~7 条） */
  getAvailablePresets(flavor: string, now = Date.now()): { presets: PresetDialogue[]; nextAt: number } {
    const pool = presetsFor(flavor)
    const cur = this.save.presets
    if (!cur || now >= cur.cycleAt || cur.flavor !== flavor || !Array.isArray(cur.ids)) {
      const count = 5 + Math.floor(Math.random() * 3)
      const ids = [...pool.map((p) => p.id)]
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[ids[i], ids[j]] = [ids[j], ids[i]]
      }
      this.save.presets = {
        cycleAt: now + PRESET_CYCLE_MS,
        ids: ids.slice(0, Math.min(count, ids.length)),
        used: [],
        flavor
      }
      this.saveNow()
    }
    const st = this.save.presets!
    const remaining = st.ids
      .filter((id) => !st.used.includes(id))
      .map((id) => pool.find((p) => p.id === id))
      .filter((p): p is PresetDialogue => Boolean(p))
    return { presets: remaining, nextAt: st.cycleAt }
  }

  markPresetUsed(id: string): void {
    const st = this.save.presets
    if (!st) return
    if (!st.used.includes(id)) st.used.push(id)
    this.saveNow()
  }

  setBirthday(day: string): ActionResult {
    const now = Date.now()
    if (this.save.birthdaySetAt && now - this.save.birthdaySetAt < 30 * 24 * 3600 * 1000) {
      const days = Math.ceil((30 * 24 * 3600 * 1000 - (now - this.save.birthdaySetAt)) / 86400000)
      return { ok: false, message: '一个月只能改一次，还要等 ' + days + ' 天' }
    }
    if (!/^\d{2}-\d{2}$/.test(day)) return { ok: false, message: '日期格式不对' }
    this.save.birthday = day
    this.save.birthdaySetAt = now
    this.pushLog('把主人生日设成了 ' + day)
    this.emit()
    this.saveNow()
    return { ok: true, message: '生日已设为 ' + day }
  }

  onConfig(cb: (c: PetConfig) => void): () => void {
    this.configListeners.add(cb)
    return () => this.configListeners.delete(cb)
  }

  action(name: string, payload?: unknown): ActionResult {
    const now = Date.now()
    let result: ActionResult
    switch (name) {
      case 'buy': {
        const id = String(payload)
        result = buy(this.save, id, 1)
        if (result.ok) this.save.counters[`buy:${id}`] = (this.save.counters[`buy:${id}`] ?? 0) + 1
        break
      }
      case 'use': {
        const id = String(payload)
        result = useItem(this.save, id)
        if (result.ok) this.save.counters[`use:${id}`] = (this.save.counters[`use:${id}`] ?? 0) + 1
        break
      }
      case 'work': {
        const p = payload as { id?: string; mult?: number } | string | undefined
        const id = typeof p === 'string' ? p : String(p?.id ?? '')
        const mult = typeof p === 'string' ? 1 : Number(p?.mult ?? 1)
        result = startJob(this.save, id, now, mult)
        break
      }
      case 'rest':
        result = rest(this.save, now)
        break
      case 'canceljob':
        result = cancelJob(this.save)
        break
      case 'pet':
        result = petHead(this.save, now)
        break
      case 'sleep':
        this.save.sleeping = !this.save.sleeping
        result = { ok: true, message: this.save.sleeping ? '晚安……' : '我醒了' }
        break
      default:
        result = { ok: false, message: '未知操作' }
    }
    if (result.ok) {
      const logItemName = (id: string): string => itemById(id)?.name ?? id
      if (name === 'use') this.pushLog('使用了 ' + logItemName(String(payload)))
      if (name === 'buy') this.pushLog('购买了 ' + logItemName(String(payload)))
      if (name === 'work') this.pushLog('开始了任务')
      if (name === 'pet') this.pushLog('被摸了摸头')
      if (name === 'sleep') this.pushLog(this.save.sleeping ? '睡着了' : '醒了')
      this.checkAchievements()
      this.emit()
      this.saveNow()
    }
    return result
  }

  applyJobPenalty(p: { money?: number; mood?: number; oxidation?: number }): void {
    if (p.money) this.save.money = Math.max(0, this.save.money + p.money)
    if (p.mood) this.save.stats.mood = Math.max(0, Math.min(100, this.save.stats.mood + p.mood))
    if (p.oxidation) {
      this.save.stats.oxidation = Math.max(0, Math.min(100, this.save.stats.oxidation + p.oxidation))
    }
    this.emit()
    this.saveNow()
  }

  applyChatEffect(e: {
    mood?: number
    bond?: number
    electron?: number
    satiety?: number
    paraffin?: number
    oxidation?: number
  }): void {
    const s = this.save.stats
    if (e.mood) s.mood = Math.max(0, Math.min(statCap(this.save), s.mood + e.mood))
    if (e.paraffin) s.paraffin = Math.max(0, Math.min(statCap(this.save), s.paraffin + e.paraffin))
    if (e.bond) s.bond = Math.max(0, Math.min(statCap(this.save), s.bond + e.bond))
    if (e.electron) s.electron = Math.max(0, Math.min(statCap(this.save), s.electron + e.electron))
    if (e.satiety) s.satiety = Math.max(0, Math.min(statCap(this.save), s.satiety + e.satiety))
    if (e.oxidation) s.oxidation = Math.max(0, Math.min(statCap(this.save), s.oxidation + e.oxidation))
    this.emit()
    this.saveNow()
  }

  autoBuy(itemId: string): ActionResult {
    const r = buy(this.save, itemId, 1)
    if (r.ok) {
      // 自动购买也算购买次数（之前漏记，导致「使用 > 购买」的统计错乱）
      this.save.counters[`buy:${itemId}`] = (this.save.counters[`buy:${itemId}`] ?? 0) + 1
      this.pushLog('自动购买了 ' + (itemById(itemId)?.name ?? itemId))
      this.checkAchievements()
      this.emit()
      this.saveNow()
    }
    return r
  }

  renamePet(name: string): void {
    this.save.name = String(name).trim() || this.save.name
    this.emit()
    this.saveNow()
  }

  claimDaily(): ActionResult {
    const day = new Date().toISOString().slice(0, 10)
    if (this.save.dailyGiftDay === day) return { ok: false, message: '今天的礼包已经领过了' }
    this.save.dailyGiftDay = day
    this.save.money += 30
    this.emit()
    this.saveNow()
    return { ok: true, message: '每日礼包：经费 +30' }
  }

  forgiveAccident(): boolean {
    if (this.save.accidentForgiven) return false
    this.save.accidentForgiven = true
    this.emit()
    this.saveNow()
    return true
  }

  buySpecial(itemId: string, price: number): ActionResult {
    const item = itemById(itemId)
    if (!item) return { ok: false, message: '没有这件商品' }
    if (this.save.money < price) return { ok: false, message: '金币不够啦' }
    this.save.money -= price
    this.save.inventory[itemId] = (this.save.inventory[itemId] ?? 0) + 1
    this.emit()
    this.saveNow()
    return { ok: true, message: '领用成功' }
  }

  subscribe(cb: (s: PetSave) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit(): void {
    const snap = this.snapshot()
    for (const cb of this.listeners) {
      try {
        cb(snap)
      } catch (err) {
        console.warn('[state] listener error', err)
      }
    }
  }

  saveNow(): void {
    try {
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.save, null, 2), 'utf8')
      fs.renameSync(tmp, this.file)
      this.lastSaveAt = Date.now()
    } catch (err) {
      console.error('[state] 存档失败', err)
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.saveNow()
  }
}
