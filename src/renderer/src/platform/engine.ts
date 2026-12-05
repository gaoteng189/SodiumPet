import {
  DEFAULT_CONFIG,
  ITEMS,
  JOBS,
  applyElapsed,
  buy,
  cancelJob,
  createSave,
  itemById,
  levelOf,
  petHead,
  rest,
  startJob,
  statCap,
  useItem,
  type ActionResult,
  type PetConfig,
  type PetSave
} from '../../../shared/petState'
import { ACHIEVEMENTS } from '../../../shared/achievements'
import {
  BUILTIN_PERSONA,
  DEFAULT_LLM,
  fallbackReply,
  systemPrompt,
  type ChatMessage,
  type LlmConfig
} from '../../../shared/llm'
import { chatEffect, findPreset, presetsFor, suggestions } from '../../../shared/dialogue'
import { SseParser, parseFullReply } from '../../../shared/sse'
import { rollAccident } from '../../../shared/accidents'
import { barkText, pickBark, pickClickBark, type BarkState } from '../../../shared/barks'
import { snapshotCatalog } from '../../../shared/catalog'
import { DEFAULT_PERIODIC_STYLE } from '../../../shared/elements'
import { ELEMENT_FLAVOR } from '../../../shared/elementFlavor'
import type { FileMeta, PhotoMeta } from '../../../shared/media'
import type { PetApi } from '../api'
import { petAsset } from './host'
import type { AndroidNative } from './native'

const NS = 'sodiumpet.android.v1'
const OFFLINE_CAP_SECONDS = 12 * 3600
const PRESET_CYCLE_MS = 30 * 60 * 1000
const CHAT_LOG_MAX = 80
/** Android 默认比桌面版小一点，避免在手机上占满屏幕 */
const ANDROID_DEFAULT_SCALE = 0.75

function androidScale(scale: number): number {
  return Number.isFinite(scale) ? Math.min(1.5, Math.max(0.5, scale)) : ANDROID_DEFAULT_SCALE
}

interface ProfileMeta {
  id: string
  name: string
  skinId: string
  flavor: string
  createdAt: number
}

interface ChatLogItem {
  role: 'user' | 'assistant'
  text: string
  at: number
}

interface ActiveEvent {
  id: string
  type: string
  until: number
  timer: number
}

type Listener = (payload: unknown) => void

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function slug(input: string): string {
  const s = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return s || 'profile'
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (err) {
    console.warn('[engine] localStorage 写入失败', key, err)
  }
}

function maskKey(key: string): string {
  return key ? `${key.slice(0, 4)}****${key.slice(-4)}` : ''
}

/** 渲染层回传的可能是脱敏密钥（sk-1****abcd），这时要保留原密钥 */
function isMaskedKey(value: string, currentKey: string): boolean {
  if (!value.includes('****')) return false
  if (currentKey && value === maskKey(currentKey)) return true
  return /^.{2,12}\*{4}.{2,12}$/.test(value)
}

export class PetEngine {
  private profileId = 'main'
  private profiles: ProfileMeta[] = []
  private save: PetSave
  private config: PetConfig
  private llm: LlmConfig
  private chatLog: ChatLogItem[] = []
  private history: ChatMessage[] = []

  private readonly bus = new Map<string, Set<Listener>>()
  private tickTimer: number | undefined
  private lifeTimer: number | undefined
  private lastSaveAt = 0
  private lastJobsDone = 0
  private lastScheduleMinute = ''
  private lastChargeBark = 0
  private nextEventAt = Date.now() + 150_000
  private nextSuggestAt = Date.now() + 240_000
  private nextBarkAt = Date.now() + 90_000
  private readonly barkState: BarkState = { lastSaid: {} }
  private activeEvent: ActiveEvent | null = null
  private currentBubble: { text: string; duration: number; at: number } | null = null
  private flavorCache = new Map<string, string>()
  private kbCache: Array<{ name: string; content: string }> | null = null
  private readonly httpPending = new Map<
    string,
    {
      onChunk: (t: string) => void
      resolve: (full: string) => void
      reject: (err: Error) => void
      full: string
      buf: string
      timer: number
    }
  >()
  private readonly pickPending = new Map<string, (json: string) => void>()
  private seq = 0

  constructor(private readonly native?: AndroidNative) {
    this.profiles = readJson<ProfileMeta[]>(`${NS}.profiles`, [])
    if (this.profiles.length === 0) {
      this.profiles = [
        {
          id: 'main',
          name: '小钠',
          skinId: 'xiaona',
          flavor: 'chemistry',
          createdAt: Date.now()
        }
      ]
      writeJson(`${NS}.profiles`, this.profiles)
    }
    const active = localStorage.getItem(`${NS}.active`)
    this.profileId = this.profiles.some((p) => p.id === active) ? String(active) : this.profiles[0].id
    localStorage.setItem(`${NS}.active`, this.profileId)

    this.config = this.loadConfig()
    this.llm = this.loadLlm()
    this.chatLog = readJson<ChatLogItem[]>(`${NS}.chatlog.${this.profileId}`, [])

    const now = Date.now()
    const loaded = readJson<PetSave | null>(`${NS}.save.${this.profileId}`, null)
    this.save = loaded && loaded.version === 2 && loaded.stats ? loaded : this.newSave()
    const elapsed = Math.min(Math.max((now - (this.save.lastTick || now)) / 1000, 0), OFFLINE_CAP_SECONDS)
    // 与桌面端一致：离线按半速结算，且不计入累计在线
    if (elapsed > 0) applyElapsed(this.save, elapsed * 0.5, now, false)
    this.save.lastTick = now
    this.lastJobsDone = this.save.jobsDone
    this.ensureLlmShape()
  }

  // ---------------------------------------------------------------- 生命周期

  start(): void {
    if (this.tickTimer !== undefined) return
    this.tickTimer = window.setInterval(() => this.tick(), 1000)
    this.lifeTimer = window.setInterval(() => this.lifeLoop(), 15_000)
    this.emitState()
    this.emitConfig()
    void this.emitFlavor()
    window.addEventListener('pagehide', () => this.saveNow())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveNow()
    })
  }

  stop(): void {
    if (this.tickTimer !== undefined) window.clearInterval(this.tickTimer)
    if (this.lifeTimer !== undefined) window.clearInterval(this.lifeTimer)
    this.tickTimer = undefined
    this.lifeTimer = undefined
    this.saveNow()
  }

  private newSave(): PetSave {
    const save = createSave(Date.now())
    const meta = this.profiles.find((p) => p.id === this.profileId)
    if (meta?.name) save.name = meta.name
    return save
  }

  private tick(): void {
    const now = Date.now()
    const dt = Math.min(Math.max((now - this.save.lastTick) / 1000, 0), OFFLINE_CAP_SECONDS)
    if (dt <= 0) return
    applyElapsed(this.save, dt, now)
    this.save.lastTick = now
    this.detectJobAccident()
    this.checkAchievements()
    this.emitState()
    if (now - this.lastSaveAt > 15_000) this.saveNow()
  }

  private lifeLoop(): void {
    const now = Date.now()
    const cfg = this.config

    // 作息
    const hhmm = new Date().toTimeString().slice(0, 5)
    if (hhmm !== this.lastScheduleMinute) {
      this.lastScheduleMinute = hhmm
      if (hhmm === cfg.sleepAt && !this.save.sleeping && !this.save.job) {
        this.save.sleeping = true
        this.pushLog('睡着了')
        this.say('（看了眼时间）到点了，我去睡啦，晚安~ (。-ω-)zzz', 6000)
        this.emitState()
        this.saveNow()
      } else if (hhmm === cfg.wakeAt && this.save.sleeping) {
        this.save.sleeping = false
        this.pushLog('醒了')
        this.say('（伸了个懒腰）早上好呀，我醒啦 (￣▽￣)', 6000)
        this.emitState()
        this.saveNow()
      }
    }

    // 自动买饭
    if (cfg.autoBuy && this.save.stats.satiety < 25 && !this.save.inventory.riceball) {
      const r = buy(this.save, 'riceball', 1)
      if (r.ok) {
        this.say('（自己翻出钱包）肚子好饿……我先买个饭团垫一下 (๑´ڡ`๑)', 6000)
        this.emitState()
        this.saveNow()
      }
    }

    // 话语与话题
    if (now >= this.nextBarkAt) {
      const bark = pickBark(this.save, this.save.job, this.barkState, now)
      if (bark) this.say(barkText(bark.id, bark.text, this.currentFlavor()), 6500)
      this.nextBarkAt = now + 55_000 + Math.random() * 80_000
    }
    if (now >= this.nextSuggestAt) {
      const pool = suggestions(this.save, this.currentFlavor())
      const q = pool[Math.floor(Math.random() * pool.length)]
      if (q) this.say(`（凑过来）要不要聊聊天呀？比如——「${q}」`, 7000)
      this.nextSuggestAt = now + 210_000 + Math.random() * 180_000
    }

    // 突发事件与低电量提醒
    if (cfg.eventsEnabled && this.save.stats.electron < 18 && now > this.lastChargeBark) {
      this.lastChargeBark = now + 10 * 60_000
      this.fire('motion', 'shake')
      this.say('（晃了晃）不行了……正电荷太多了，我要接地一下 (´-ω-)', 6000)
    }
    if (now >= this.nextEventAt) {
      if (cfg.eventsEnabled && !this.save.sleeping && !this.save.job && Math.random() < 0.35) {
        this.startWaterEvent()
      }
      this.nextEventAt = now + 150_000 + Math.random() * 150_000
    }
  }

  private detectJobAccident(): void {
    if (this.save.jobsDone <= this.lastJobsDone) return
    this.lastJobsDone = this.save.jobsDone
    const acc = rollAccident()
    if (!acc) return
    if (!this.save.accidentForgiven) {
      this.save.accidentForgiven = true
      this.pushLog('第一次翻车，老师免罚')
      this.say('（身后传来老师的声音）「第一次翻车就不罚你了，回去把操作规范抄一遍。」……我记住了 (´-ω-)', 7000)
      return
    }
    this.applyJobPenalty({ money: acc.money, mood: acc.mood, oxidation: acc.oxidation })
    this.fire('motion', 'shake')
    this.fire(
      'toast',
      `${acc.name}：${acc.money ? ' 经费 ' + acc.money : ''}${acc.mood ? ' 心情 ' + acc.mood : ''}`
    )
    this.say(acc.bark, 7000)
  }

  // ---------------------------------------------------------------- 事件

  private on(type: string, cb: Listener): () => void {
    let set = this.bus.get(type)
    if (!set) {
      set = new Set()
      this.bus.set(type, set)
    }
    set.add(cb)
    return () => set?.delete(cb)
  }

  private fire(type: string, payload?: unknown): void {
    const set = this.bus.get(type)
    if (set) {
      for (const cb of set) {
        try {
          cb(payload)
        } catch (err) {
          console.warn('[engine] listener error', type, err)
        }
      }
    }
    if (this.native) {
      try {
        this.native.emit(type, payload === undefined ? 'null' : JSON.stringify(payload))
      } catch (err) {
        console.warn('[engine] native emit failed', type, err)
      }
    }
  }

  private emitState(): void {
    this.fire('state', this.snapshot())
  }

  private emitConfig(): void {
    this.fire('config', { ...this.config })
  }

  private async emitFlavor(): Promise<void> {
    const flavor = await this.resolveFlavor()
    this.fire('flavor', flavor)
  }

  // ---------------------------------------------------------------- 状态与动作

  snapshot(): PetSave {
    return JSON.parse(JSON.stringify(this.save)) as PetSave
  }

  action(name: string, payload?: unknown): ActionResult {
    const now = Date.now()
    let result: ActionResult
    switch (name) {
      case 'buy':
        result = buy(this.save, String(payload), 1)
        break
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
      if (name === 'use') this.pushLog('使用了 ' + String(payload))
      if (name === 'buy') this.pushLog('购买了 ' + String(payload))
      if (name === 'work') this.pushLog('开始了任务')
      if (name === 'pet') this.pushLog('被摸了摸头')
      if (name === 'sleep') this.pushLog(this.save.sleeping ? '睡着了' : '醒了')
      this.checkAchievements()
      this.emitState()
      this.saveNow()
    }
    return result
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
    const cap = statCap(this.save)
    if (e.mood) s.mood = Math.max(0, Math.min(cap, s.mood + e.mood))
    if (e.paraffin) s.paraffin = Math.max(0, Math.min(cap, s.paraffin + e.paraffin))
    if (e.bond) s.bond = Math.max(0, Math.min(cap, s.bond + e.bond))
    if (e.electron) s.electron = Math.max(0, Math.min(cap, s.electron + e.electron))
    if (e.satiety) s.satiety = Math.max(0, Math.min(cap, s.satiety + e.satiety))
    if (e.oxidation) s.oxidation = Math.max(0, Math.min(cap, s.oxidation + e.oxidation))
    this.emitState()
    this.saveNow()
  }

  private applyJobPenalty(p: { money?: number; mood?: number; oxidation?: number }): void {
    const cap = statCap(this.save)
    if (p.money) this.save.money = Math.max(0, this.save.money + p.money)
    if (p.mood) this.save.stats.mood = Math.max(0, Math.min(cap, this.save.stats.mood + p.mood))
    if (p.oxidation) {
      this.save.stats.oxidation = Math.max(0, Math.min(cap, this.save.stats.oxidation + p.oxidation))
    }
    this.emitState()
    this.saveNow()
  }

  private pushLog(text: string): void {
    const stamp = new Date()
    const hh = String(stamp.getHours()).padStart(2, '0')
    const mm = String(stamp.getMinutes()).padStart(2, '0')
    this.save.log.unshift(hh + ':' + mm + ' ' + text)
    if (this.save.log.length > 60) this.save.log.length = 60
  }

  private checkAchievements(): void {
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
    if (unlocked.length === 0) return
    this.pushLog('解锁成就：' + unlocked.map((a) => a.title).join('、'))
    for (const a of unlocked) this.fire('toast', `${a.icon} 解锁成就：${a.title}`)
    this.saveNow()
  }

  // ---------------------------------------------------------------- 配置 / 皮肤

  private loadConfig(): PetConfig {
    const stored = readJson<Partial<PetConfig>>(`${NS}.config.${this.profileId}`, {})
    const config = { ...DEFAULT_CONFIG, ...stored }
    if (this.native) {
      config.scale = androidScale(stored.scale ?? ANDROID_DEFAULT_SCALE)
      // Migrate explicit day/night choices from the old palette selector.
      config.theme = stored.themeMode === 'day' || stored.themeMode === 'night'
        ? stored.themeMode : config.theme
      config.themeMode = config.theme
      config.palette = 'black'
    }
    return config
  }

  getConfig(): PetConfig {
    return { ...this.config }
  }

  setConfig(patch: Partial<PetConfig>): PetConfig {
    const beforeSkin = this.config.currentSkin
    this.config = { ...this.config, ...patch }
    if (this.native) {
      this.config.scale = androidScale(this.config.scale)
      this.config.themeMode = this.config.theme
    }
    if (patch.eventsEnabled === false && this.activeEvent) {
      window.clearTimeout(this.activeEvent.timer)
      this.activeEvent = null
      this.fire('event', null)
    }
    writeJson(`${NS}.config.${this.profileId}`, this.config)
    this.emitConfig()
    if (beforeSkin !== this.config.currentSkin || 'flavorMode' in patch) {
      void this.emitFlavor()
      this.updateProfileMeta({ skinId: this.config.currentSkin })
    }
    return { ...this.config }
  }

  private loadLlm(): LlmConfig {
    const data = readJson<Partial<LlmConfig>>(`${NS}.llm.${this.profileId}`, {})
    const cfg: LlmConfig = { ...DEFAULT_LLM, ...data }
    const cards = Array.isArray(cfg.personas) ? cfg.personas.filter((p) => p && p.id) : []
    if (!cards.some((p) => p.builtin)) cards.unshift({ ...BUILTIN_PERSONA })
    const active = cards.some((p) => p.id === cfg.activePersona) ? cfg.activePersona : cards[0].id
    return { ...cfg, personas: cards, activePersona: active }
  }

  private ensureLlmShape(): void {
    this.llm = this.loadLlm()
  }

  getLlm(): LlmConfig {
    return { ...this.llm, apiKey: maskKey(this.llm.apiKey) }
  }

  setLlm(patch: Partial<LlmConfig>): LlmConfig {
    const before = this.llm.activePersona
    const next = { ...this.llm, ...patch }
    if (patch.apiKey !== undefined && isMaskedKey(String(patch.apiKey), this.llm.apiKey)) {
      next.apiKey = this.llm.apiKey
    }
    this.llm = next
    if ('activePersona' in patch && next.activePersona !== before) this.history = []
    writeJson(`${NS}.llm.${this.profileId}`, this.llm)
    return this.getLlm()
  }

  private flavorOf(skinId: string): string {
    return this.flavorCache.get(skinId) ?? 'chemistry'
  }

  currentFlavor(): string {
    const mode = this.config.flavorMode || 'auto'
    if (mode === 'chemistry' || mode === 'normal') return mode
    return this.flavorOf(this.config.currentSkin || 'xiaona')
  }

  async resolveFlavor(): Promise<string> {
    const mode = this.config.flavorMode || 'auto'
    if (mode === 'chemistry' || mode === 'normal') return mode
    const id = this.config.currentSkin || 'xiaona'
    try {
      const res = await fetch(petAsset(`pet://skins/${id}/skin.json`))
      if (res.ok) {
        const m = (await res.json()) as { flavor?: string }
        const flavor = m.flavor === 'normal' ? 'normal' : 'chemistry'
        this.flavorCache.set(id, flavor)
        return flavor
      }
    } catch {
      /* 用缓存 */
    }
    return this.flavorOf(id)
  }

  async listSkins(): Promise<Array<{ id: string; name: string; active: boolean }>> {
    const cur = this.config.currentSkin || 'xiaona'
    const out: Array<{ id: string; name: string; active: boolean }> = [
      { id: 'xiaona', name: '小钠（内置）', active: cur === 'xiaona' }
    ]
    for (const dir of this.fsDirs('skins')) {
      if (dir === 'xiaona') continue
      let name = dir
      try {
        const raw = this.fsRead(`skins/${dir}/skin.json`, 20000)
        if (raw) {
          const m = JSON.parse(raw) as { name?: string; flavor?: string }
          if (m.name) name = m.name
          if (m.flavor === 'normal') this.flavorCache.set(dir, 'normal')
        }
      } catch {
        /* 用目录名 */
      }
      out.push({ id: dir, name, active: cur === dir })
    }
    return out
  }

  async importSkin(): Promise<Array<{ id: string; name: string; active: boolean }>> {
    if (this.native) {
      await this.pick('skin', 'application/zip')
    } else {
      this.fire('toast', '安卓版请通过「设置 → 角色 → 导入皮肤」选择 zip 模型包')
    }
    const list = await this.listSkins()
    this.fire('skins', list)
    return list
  }

  async switchSkin(id: string): Promise<Array<{ id: string; name: string; active: boolean }>> {
    const list = await this.listSkins()
    if (!list.some((s) => s.id === id)) return list
    this.setConfig({ currentSkin: id })
    this.history = []
    const next = await this.listSkins()
    this.fire('skins', next)
    return next
  }

  async renameSkin(id: string, name: string): Promise<Array<{ id: string; name: string; active: boolean }>> {
    const raw = this.fsRead(`skins/${id}/skin.json`, 200000)
    if (raw) {
      try {
        const m = JSON.parse(raw) as Record<string, unknown>
        m.name = String(name).trim() || id
        this.fsWriteText(`skins/${id}/skin.json`, JSON.stringify(m, null, 2))
      } catch {
        /* 忽略 */
      }
    }
    return this.listSkins()
  }

  saveCalibration(id: string, cal: unknown): void {
    const raw = this.fsRead(`skins/${id}/skin.json`, 200000)
    if (!raw) return
    try {
      const m = JSON.parse(raw) as Record<string, unknown>
      const avatar = (m.avatar as Record<string, unknown>) ?? {}
      avatar.calibration = cal
      m.avatar = avatar
      this.fsWriteText(`skins/${id}/skin.json`, JSON.stringify(m, null, 2))
    } catch {
      /* 忽略 */
    }
  }

  // ---------------------------------------------------------------- 存档 / 档案

  private profileKey(kind: string, id = this.profileId): string {
    return `${NS}.${kind}.${id}`
  }

  private updateProfileMeta(patch: Partial<ProfileMeta>): void {
    this.profiles = this.profiles.map((p) => (p.id === this.profileId ? { ...p, ...patch } : p))
    writeJson(`${NS}.profiles`, this.profiles)
  }

  listProfiles(): Array<{ id: string; name: string; active: boolean; level: string }> {
    return this.profiles.map((p) => {
      let level = ''
      try {
        const save = readJson<PetSave | null>(`${NS}.save.${p.id}`, null)
        if (save) level = 'Lv.' + levelOf(save.exp || 0)
      } catch {
        level = ''
      }
      return { id: p.id, name: p.name, active: p.id === this.profileId, level }
    })
  }

  createProfile(name: string, skinId: string): Array<{ id: string; name: string; active: boolean; level: string }> {
    let id = slug(name)
    while (this.profiles.some((p) => p.id === id)) id = slug(name) + '-' + uid().slice(-4)
    const meta: ProfileMeta = {
      id,
      name: String(name).trim() || id,
      skinId: String(skinId) || 'xiaona',
      flavor: this.flavorCache.get(String(skinId)) ?? 'chemistry',
      createdAt: Date.now()
    }
    this.profiles.push(meta)
    writeJson(`${NS}.profiles`, this.profiles)
    const save = createSave(Date.now())
    save.name = meta.name
    writeJson(`${NS}.save.${id}`, save)
    writeJson(`${NS}.config.${id}`, {
      ...DEFAULT_CONFIG,
      scale: ANDROID_DEFAULT_SCALE,
      themeMode: 'night',
      palette: 'black',
      currentSkin: meta.skinId
    })
    return this.listProfiles()
  }

  renameProfile(id: string, name: string): Array<{ id: string; name: string; active: boolean; level: string }> {
    const target = this.profiles.find((p) => p.id === id)
    if (!target) return this.listProfiles()
    target.name = String(name).trim() || id
    writeJson(`${NS}.profiles`, this.profiles)
    if (id === this.profileId) {
      this.save.name = target.name
      this.emitState()
      this.saveNow()
    }
    return this.listProfiles()
  }

  delProfile(id: string): Array<{ id: string; name: string; active: boolean; level: string }> {
    if (id === this.profileId) return this.listProfiles()
    this.profiles = this.profiles.filter((p) => p.id !== id)
    writeJson(`${NS}.profiles`, this.profiles)
    for (const kind of ['save', 'config', 'llm', 'chatlog', 'photos', 'files']) {
      localStorage.removeItem(`${NS}.${kind}.${id}`)
    }
    return this.listProfiles()
  }

  switchProfile(id: string): Array<{ id: string; name: string; active: boolean; level: string }> {
    if (!this.profiles.some((p) => p.id === id)) return this.listProfiles()
    this.saveNow()
    this.profileId = id
    localStorage.setItem(`${NS}.active`, id)
    this.config = this.loadConfig()
    this.llm = this.loadLlm()
    this.ensureLlmShape()
    this.chatLog = readJson<ChatLogItem[]>(`${NS}.chatlog.${id}`, [])
    this.history = []
    const now = Date.now()
    const loaded = readJson<PetSave | null>(`${NS}.save.${id}`, null)
    this.save = loaded && loaded.version === 2 && loaded.stats ? loaded : this.newSave()
    const elapsed = Math.min(Math.max((now - (this.save.lastTick || now)) / 1000, 0), OFFLINE_CAP_SECONDS)
    if (elapsed > 0) applyElapsed(this.save, elapsed * 0.5, now, false)
    this.save.lastTick = now
    this.lastJobsDone = this.save.jobsDone
    this.kbCache = null
    this.emitState()
    this.emitConfig()
    void this.emitFlavor()
    void this.listSkins().then((s) => this.fire('skins', s))
    this.fire('photos', this.getPhotos())
    this.fire('files', this.getFiles())
    return this.listProfiles()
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
    this.emitState()
    this.saveNow()
    return { ok: true, message: '生日已设为 ' + day }
  }

  // ---------------------------------------------------------------- 经济

  private dailySpecial(): { itemId: string; price: number; day: string } {
    const day = new Date().toISOString().slice(0, 10)
    let h = 0
    for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) % 100000
    const item = ITEMS[h % ITEMS.length]
    return { itemId: item.id, price: Math.round(item.price * 0.7), day }
  }

  getDailySpecial(): {
    itemId: string
    price: number
    day: string
    name: string
    origin: number
    claimed: boolean
  } {
    const sp = this.dailySpecial()
    const item = itemById(sp.itemId)
    return {
      ...sp,
      name: item?.name ?? '',
      origin: item?.price ?? 0,
      claimed: this.save.dailyGiftDay === sp.day
    }
  }

  claimDailyGift(): ActionResult {
    const day = new Date().toISOString().slice(0, 10)
    if (this.save.dailyGiftDay === day) return { ok: false, message: '今天的礼包已经领过了' }
    this.save.dailyGiftDay = day
    this.save.money += 30
    this.pushLog('领取每日礼包 +30')
    this.emitState()
    this.saveNow()
    return { ok: true, message: '每日礼包：经费 +30' }
  }

  buyDailySpecial(): ActionResult {
    const sp = this.dailySpecial()
    const item = itemById(sp.itemId)
    if (!item) return { ok: false, message: '没有这件商品' }
    if (this.save.money < sp.price) return { ok: false, message: '金币不够啦' }
    this.save.money -= sp.price
    this.save.inventory[sp.itemId] = (this.save.inventory[sp.itemId] ?? 0) + 1
    this.pushLog('购买了每日特价 ' + item.name)
    this.emitState()
    this.saveNow()
    return { ok: true, message: '领用成功' }
  }

  // ---------------------------------------------------------------- 对话

  private kbList(): Array<{ name: string; content: string }> {
    if (this.kbCache) return this.kbCache
    const out: Array<{ name: string; content: string }> = []
    for (const f of this.fsList('kb')) {
      if (f.isDir) continue
      if (!/\.(md|txt)$/i.test(f.name)) continue
      try {
        const content = this.fsRead(`kb/${f.name}`, 20000)
        out.push({ name: f.name, content })
      } catch {
        /* 跳过 */
      }
    }
    this.kbCache = out
    return out
  }

  private searchKb(query: string): string {
    const docs = this.kbList()
    if (docs.length === 0) return ''
    const rawTerms = query
      .split(/[\s，。？！、,.!?；;：:]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
    if (rawTerms.length === 0) return ''
    const terms = new Set<string>()
    for (const t of rawTerms) {
      terms.add(t)
      if (t.length > 4) {
        for (let i = 0; i + 2 <= t.length; i++) terms.add(t.slice(i, i + 2))
      }
    }
    const scored = docs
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
    return scored
      .slice(0, 2)
      .map((x) => {
        let snippet = x.d.content
        for (const t of terms) {
          const idx = x.d.content.toLowerCase().indexOf(t.toLowerCase())
          if (idx >= 0) {
            snippet = x.d.content.slice(Math.max(0, idx - 150), idx + 350)
            break
          }
        }
        return `【${x.d.name}】${snippet}`
      })
      .join('\n\n')
  }

  private async askStream(
    text: string,
    onChunk: (chunk: string) => void,
    extraContext = '',
    imageDataUrl = ''
  ): Promise<string> {
    const cfg = this.llm
    if (!cfg.enabled || !cfg.apiKey) {
      const reply = fallbackReply(text.length + Date.now())
      onChunk(reply)
      return reply
    }
    const sys = systemPrompt(this.save, cfg, this.currentFlavor())
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: extraContext ? `${sys}\n\n【知识库参考，可用可不用】\n${extraContext}` : sys
      },
      ...this.history.slice(-cfg.maxHistory),
      imageDataUrl
        ? { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: imageDataUrl } }] }
        : { role: 'user', content: text }
    ]
    const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`
    const body = JSON.stringify({
      model: cfg.model,
      messages,
      temperature: cfg.temperature,
      max_tokens: 320,
      stream: true
    })
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`
    }

    let full = ''
    if (this.native) {
      let rawAll = ''
      const parser = new SseParser()
      await this.httpStream(url, headers, body, (raw) => {
        rawAll += raw
        for (const delta of parser.push(raw)) {
          full += delta
          onChunk(delta)
        }
      })
      for (const delta of parser.flush()) {
        full += delta
        onChunk(delta)
      }
      // 中转/代理忽略 stream 时会直接返回完整 JSON
      if (!full.trim()) {
        const whole = parseFullReply(rawAll)
        if (whole) {
          full = whole
          onChunk(whole)
        }
      }
    } else {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(45_000)
      })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      if (!res.body) throw new Error('无响应体')
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      const parser = new SseParser()
      let rawAll = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const text = decoder.decode(value, { stream: true })
        rawAll += text
        for (const delta of parser.push(text)) {
          full += delta
          onChunk(delta)
        }
      }
      for (const delta of parser.flush()) {
        full += delta
        onChunk(delta)
      }
      if (!full.trim()) {
        const whole = parseFullReply(rawAll)
        if (whole) {
          full = whole
          onChunk(whole)
        }
      }
    }
    if (!full.trim()) throw new Error('空回复')
    this.history.push({ role: 'user', content: text }, { role: 'assistant', content: full })
    const cap = cfg.maxHistory * 2
    if (this.history.length > cap) this.history = this.history.slice(-cap)
    return full
  }

  async chat(text: string): Promise<{ ok: boolean; reply: string; effect?: string }> {
    const t = String(text ?? '').trim().slice(0, 300)
    if (!t) return { ok: false, reply: '' }
    this.say('（思考中…）', 1200)
    const eff = chatEffect(t)
    if (eff) {
      this.applyChatEffect(eff)
      this.fire('toast', eff.toast)
    }
    this.pushChatLog({ role: 'user', text: t, at: Date.now() })
    this.fire('chat', { event: 'user', text: t })
    this.bubbleStreamStart()
    this.fire('chat', { event: 'start' })

    try {
      const kbCtx = this.searchKb(t)
      const reply = await this.askStream(t, (chunk) => {
        this.bubbleStreamChunk(chunk)
        this.fire('chat', { event: 'chunk', text: chunk })
      }, kbCtx)

      const saveM = t.match(
        /(?:保存|写成|写到|创建)[^\n]{0,20}?([\w\u4e00-\u9fa5][\w\u4e00-\u9fa5.-]*\.(?:md|txt|py|js|ts|html|css|cpp|c|java|json))/
      )
      if (saveM) {
        const name = saveM[1].replace(/[\\/:*?"<>|]/g, '_')
        if (this.fsWriteText(`workspace/${name}`, reply)) {
          this.say(`写好了，放在工作区的「${name}」里 (￣▽￣)~*`, 6000)
          this.fire('files', this.getFiles())
        }
      }

      this.bubbleStreamEnd(reply)
      this.pushChatLog({ role: 'assistant', text: reply, at: Date.now() })
      this.fire('chat', { event: 'end', text: reply })
      return { ok: true, reply, effect: eff?.toast ?? '' }
    } catch (err) {
      console.error('[chat] 失败', err)
      const fallback = '（缩了缩）网络好像不太通……等我一下下 (・_・;)'
      this.bubbleStreamChunk(fallback)
      this.bubbleStreamEnd(fallback)
      this.pushChatLog({ role: 'assistant', text: fallback, at: Date.now() })
      this.fire('chat', { event: 'error', text: fallback })
      return { ok: false, reply: fallback }
    }
  }

  chatPreset(id: string): {
    ok: boolean
    message: string
    reply?: string
    presets?: Array<{ id: string; text: string; textNormal: string; kind: string }>
  } {
    const preset = findPreset(String(id))
    if (!preset) return { ok: false, message: '没有这个预设' }
    const s = this.save.stats
    const score = (s.mood + s.electron + s.satiety + s.paraffin) / 4
    const pGood =
      preset.kind === 'random' ? 0.5 : Math.max(0.15, Math.min(0.85, 0.35 + (score - 50) / 125))
    const good = Math.random() < pGood
    this.applyChatEffect(good ? preset.good : preset.bad)
    this.markPresetUsed(String(id))
    const reply = good ? preset.replyGood : preset.replyBad
    this.bubbleStreamStart()
    this.bubbleStreamChunk(reply)
    this.bubbleStreamEnd(reply)
    const { presets } = this.getAvailablePresets(this.currentFlavor())
    return {
      ok: true,
      message: (good ? '🎲 ' : '💧 ') + (good ? preset.good.toast : preset.bad.toast),
      reply,
      presets: presets.map((p) => ({ id: p.id, text: p.text, textNormal: p.textNormal, kind: p.kind }))
    }
  }

  getAvailablePresets(flavor: string, now = Date.now()): {
    presets: Array<{ id: string; text: string; textNormal: string; kind: string }>
    nextAt: number
  } {
    const pool = presetsFor(flavor)
    const cur = this.save.presets
    if (!cur || now >= cur.cycleAt || cur.flavor !== flavor || !Array.isArray(cur.ids)) {
      const count = 5 + Math.floor(Math.random() * 3)
      const ids = pool.map((p) => p.id)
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
    return {
      presets: st.ids
        .filter((id) => !st.used.includes(id))
        .map((id) => pool.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => ({ id: p.id, text: p.text, textNormal: p.textNormal, kind: p.kind })),
      nextAt: st.cycleAt
    }
  }

  private markPresetUsed(id: string): void {
    const st = this.save.presets
    if (!st) return
    if (!st.used.includes(id)) st.used.push(id)
    this.saveNow()
  }

  getChatLog(): ChatLogItem[] {
    return this.chatLog.slice(-CHAT_LOG_MAX)
  }

  clearChat(): void {
    this.history = []
    this.chatLog = []
    writeJson(this.profileKey('chatlog'), this.chatLog)
    this.fire('chat', { event: 'clear' })
  }

  private pushChatLog(item: ChatLogItem): void {
    this.chatLog.push(item)
    if (this.chatLog.length > CHAT_LOG_MAX) this.chatLog = this.chatLog.slice(-CHAT_LOG_MAX)
    writeJson(this.profileKey('chatlog'), this.chatLog)
  }

  // ---------------------------------------------------------------- 气泡

  getBubble(): { text: string; duration: number; at: number } | null {
    return this.currentBubble
  }

  say(text: string, duration = 6500): void {
    this.currentBubble = { text, duration, at: Date.now() }
    this.fire('bubble', { text, duration })
  }

  private bubbleStreamStart(): void {
    this.currentBubble = { text: '…', duration: 60_000, at: Date.now() }
    this.fire('bubbleStreamStart')
  }

  private bubbleStreamChunk(chunk: string): void {
    this.fire('bubbleStreamChunk', { text: chunk })
  }

  private bubbleStreamEnd(full: string): void {
    const duration = Math.min(20_000, Math.max(3000, full.length * 120))
    this.currentBubble = { text: full, duration, at: Date.now() }
    this.fire('bubbleStreamEnd', { duration })
  }

  bark(kind: string): void {
    if (kind !== 'click') return
    const b = pickClickBark(this.barkState, Date.now())
    this.say(barkText(b.id, b.text, this.currentFlavor()), 4200)
  }

  // ---------------------------------------------------------------- 突发事件

  private startWaterEvent(): void {
    if (this.activeEvent) return
    const id = String(Date.now())
    const until = Date.now() + 10_000
    const timer = window.setTimeout(() => {
      if (this.activeEvent?.id !== id) return
      this.activeEvent = null
      this.applyChatEffect({ mood: -10, oxidation: 15 })
      this.fire('toast', '没来得及擦：心情 -10 · 氧化 +15')
      this.fire('event', null)
      this.say('（低头看了看手臂）呜……还是沾到了，表面有点发灰 (´･ω･)', 7000)
    }, 10_000)
    this.activeEvent = { id, type: 'water', until, timer }
    this.fire('event', { id, type: 'water', until })
    this.fire('motion', 'shake')
    this.say(
      this.currentFlavor() === 'normal'
        ? '（惊慌）桌上怎么会有水？！呜哇，快帮我擦干！(＞﹏＜)'
        : '（惊慌）桌上怎么有水？！呜哇，快帮我擦干！(＞﹏＜)',
      6000
    )
  }

  resolveEvent(id: string): void {
    if (this.activeEvent?.id !== String(id)) return
    window.clearTimeout(this.activeEvent.timer)
    this.activeEvent = null
    this.applyChatEffect({ mood: 8, oxidation: -12 })
    this.fire('toast', '擦干啦：心情 +8 · 氧化 -12')
    this.fire('event', null)
    this.say('（拍拍胸口）呼……擦干净了，谢谢你~ (￣▽￣)', 5000)
  }

  // ---------------------------------------------------------------- 媒体 / 资料

  getPhotos(): PhotoMeta[] {
    return readJson<PhotoMeta[]>(this.profileKey('photos'), [])
  }

  private setPhotos(list: PhotoMeta[]): PhotoMeta[] {
    writeJson(this.profileKey('photos'), list)
    this.fire('photos', list)
    return list
  }

  async importPhotos(): Promise<PhotoMeta[]> {
    const files = await this.pick('photos', 'image/*')
    if (files.length === 0) return this.getPhotos()
    const list = this.getPhotos()
    for (const f of files) {
      if (!f.name) continue
      list.unshift({
        id: f.name,
        file: f.name,
        at: Date.now(),
        favorite: false,
        category: '默认'
      })
    }
    return this.setPhotos(list)
  }

  async capturePhoto(): Promise<PhotoMeta[]> {
    const file = await this.capturePet()
    if (!file) return this.getPhotos()
    const list = this.getPhotos()
    list.unshift({ id: file, file, at: Date.now(), favorite: false, category: '默认' })
    return this.setPhotos(list)
  }

  favPhoto(id: string): PhotoMeta[] {
    const list = this.getPhotos().map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p))
    return this.setPhotos(list)
  }

  setPhotoCat(id: string, cat: string): PhotoMeta[] {
    const list = this.getPhotos().map((p) => (p.id === id ? { ...p, category: cat } : p))
    return this.setPhotos(list)
  }

  delPhoto(id: string): PhotoMeta[] {
    const list = this.getPhotos()
    const target = list.find((p) => p.id === id)
    if (target) this.fsDelete(`photos/${target.file}`)
    return this.setPhotos(list.filter((p) => p.id !== id))
  }

  openPhoto(id: string): void {
    const p = this.getPhotos().find((x) => x.id === id)
    if (p) this.native?.openPath('photos', p.file)
  }

  getFiles(): FileMeta[] {
    return readJson<FileMeta[]>(this.profileKey('files'), [])
  }

  private setFiles(list: FileMeta[]): FileMeta[] {
    writeJson(this.profileKey('files'), list)
    this.fire('files', list)
    return list
  }

  async importFiles(): Promise<FileMeta[]> {
    const picked = await this.pick('files', '*/*')
    if (picked.length === 0) return this.getFiles()
    const list = this.getFiles()
    for (const f of picked) {
      if (!f.name) continue
      list.unshift({ name: f.name, at: Date.now(), original: f.original || f.name })
    }
    return this.setFiles(list)
  }

  delFile(name: string): FileMeta[] {
    this.fsDelete(`files/${name}`)
    return this.setFiles(this.getFiles().filter((f) => f.name !== name))
  }

  openFile(name: string): void {
    this.native?.openPath('files', name)
  }

  getKb(): Array<{ name: string; chars: number }> {
    return this.kbList().map((d) => ({ name: d.name, chars: d.content.length }))
  }

  addKb(name: string): Array<{ name: string; chars: number }> {
    const content = this.fsRead(`files/${name}`, 20000)
    const safe = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'note.md'
    if (content) this.fsWriteText(`kb/${safe}`, content)
    this.kbCache = null
    return this.getKb()
  }

  delKb(name: string): Array<{ name: string; chars: number }> {
    this.fsDelete(`kb/${name}`)
    this.kbCache = null
    return this.getKb()
  }

  getWs(): Array<{ name: string; size: number }> {
    return this.fsList('workspace')
      .filter((f) => !f.isDir)
      .map((f) => ({ name: f.name, size: f.size }))
  }

  delWs(name: string): Array<{ name: string; size: number }> {
    this.fsDelete(`workspace/${name}`)
    return this.getWs()
  }

  openWs(): void {
    this.native?.openDir('workspace')
  }

  // ---------------------------------------------------------------- 低层桥

  private fsList(relDir: string): Array<{ name: string; size: number; isDir: boolean }> {
    if (!this.native) return []
    try {
      const raw = this.native.fsList(relDir)
      if (!raw) return []
      const arr = JSON.parse(raw) as Array<{ name: string; size: number; isDir: boolean }>
      return Array.isArray(arr) ? arr : []
    } catch {
      return []
    }
  }

  private fsDirs(relDir: string): string[] {
    return this.fsList(relDir)
      .filter((f) => f.isDir)
      .map((f) => f.name)
  }

  private fsRead(relFile: string, maxChars = 200000): string {
    if (!this.native) return ''
    try {
      return this.native.fsRead(relFile, maxChars) ?? ''
    } catch {
      return ''
    }
  }

  private fsWriteText(relFile: string, text: string): boolean {
    if (!this.native) {
      try {
        localStorage.setItem(`vfs:${relFile}`, text)
        return true
      } catch {
        return false
      }
    }
    try {
      return this.native.fsWriteText(relFile, text)
    } catch {
      return false
    }
  }

  private fsDelete(relFile: string): void {
    if (!this.native) {
      localStorage.removeItem(`vfs:${relFile}`)
      return
    }
    try {
      this.native.fsDelete(relFile)
    } catch {
      /* 忽略 */
    }
  }

  private pick(kind: string, mime: string): Promise<Array<{ name: string; original?: string }>> {
    if (!this.native) return Promise.resolve([])
    const id = 'pick' + ++this.seq
    return new Promise((resolve) => {
      this.pickPending.set(id, (json) => {
        try {
          const arr = JSON.parse(json) as Array<{ name: string; original?: string }>
          resolve(Array.isArray(arr) ? arr : [])
        } catch {
          resolve([])
        }
      })
      this.native!.pick(id, kind, mime)
    })
  }

  private capturePet(): Promise<string> {
    if (!this.native) return Promise.resolve('')
    const id = 'cap' + ++this.seq
    return new Promise((resolve) => {
      this.pickPending.set(id, (json) => {
        try {
          const r = JSON.parse(json) as { file?: string }
          resolve(r.file ?? '')
        } catch {
          resolve('')
        }
      })
      this.native!.capturePet(id)
    })
  }

  private httpStream(
    url: string,
    headers: Record<string, string>,
    body: string,
    onChunk: (raw: string) => void
  ): Promise<string> {
    if (!this.native) return Promise.reject(new Error('no native'))
    const id = 'http' + ++this.seq
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.native?.httpAbort(id)
        this.httpPending.delete(id)
        reject(new Error('请求超时'))
      }, 60_000)
      this.httpPending.set(id, { onChunk, resolve, reject, full: '', buf: '', timer })
      this.native!.httpStream(id, url, JSON.stringify(headers), body)
    })
  }

  onPickResult(id: string, json: string): void {
    const cb = this.pickPending.get(id)
    if (!cb) return
    this.pickPending.delete(id)
    cb(json)
  }

  onHttpChunk(id: string, text: string): void {
    const p = this.httpPending.get(id)
    if (!p) return
    p.full += text
    try {
      p.onChunk(text)
    } catch (err) {
      console.warn('[http] chunk handler', err)
    }
  }

  onHttpDone(id: string): void {
    const p = this.httpPending.get(id)
    if (!p) return
    window.clearTimeout(p.timer)
    this.httpPending.delete(id)
    p.resolve(p.full)
  }

  onHttpError(id: string, message: string): void {
    const p = this.httpPending.get(id)
    if (!p) return
    window.clearTimeout(p.timer)
    this.httpPending.delete(id)
    p.reject(new Error(message))
  }

  // ---------------------------------------------------------------- 持久化

  saveNow(): void {
    writeJson(`${NS}.save.${this.profileId}`, this.save)
    this.lastSaveAt = Date.now()
  }

  // ---------------------------------------------------------------- 请求分发

  async handle(channel: string, args: unknown[]): Promise<unknown> {
    switch (channel) {
      case 'state:get':
        return this.snapshot()
      case 'action':
        return this.action(String(args[0]), args[1])
      case 'config:get':
        return this.getConfig()
      case 'config:set':
        return this.setConfig((args[0] ?? {}) as Partial<PetConfig>)
      case 'llm:get':
        return this.getLlm()
      case 'llm:set':
        return this.setLlm((args[0] ?? {}) as Partial<LlmConfig>)
      case 'flavor:get':
        return this.resolveFlavor()
      case 'chat':
        return this.chat(String(args[0] ?? ''))
      case 'chat:preset':
        return this.chatPreset(String(args[0] ?? ''))
      case 'chat:presets':
        return this.getAvailablePresets(this.currentFlavor())
      case 'chat:log':
        return this.getChatLog()
      case 'chat:clear':
        this.clearChat()
        return null
      case 'bubble:get':
        return this.getBubble()
      case 'bark':
        this.bark(String(args[0] ?? ''))
        return null
      case 'event:resolve':
        this.resolveEvent(String(args[0] ?? ''))
        return null
      case 'event:preview':
        return { ok: false, error: '安卓版暂不支持自定义事件' }
      case 'daily:special':
        return this.getDailySpecial()
      case 'daily:gift':
        return this.claimDailyGift()
      case 'daily:buy':
        return this.buyDailySpecial()
      case 'birthday:set':
        return this.setBirthday(String(args[0] ?? ''))
      case 'profiles:list':
        return this.listProfiles()
      case 'profiles:create':
        return this.createProfile(String(args[0] ?? ''), String(args[1] ?? 'xiaona'))
      case 'profiles:rename':
        return this.renameProfile(String(args[0] ?? ''), String(args[1] ?? ''))
      case 'profiles:del':
        return this.delProfile(String(args[0] ?? ''))
      case 'profiles:switch':
        return this.switchProfile(String(args[0] ?? ''))
      case 'skins:list':
        return this.listSkins()
      case 'skins:import':
        return this.importSkin()
      case 'skins:switch':
        return this.switchSkin(String(args[0] ?? ''))
      case 'skins:rename':
        return this.renameSkin(String(args[0] ?? ''), String(args[1] ?? ''))
      case 'skin:calibrate':
        this.saveCalibration(String(args[0] ?? ''), args[1])
        return null
      case 'skins:repair':
        return { ok: true, repaired: [], missing: [] }
      case 'photos:list':
        return this.getPhotos()
      case 'photos:import':
        return this.importPhotos()
      case 'photos:capture':
        return this.capturePhoto()
      case 'photos:fav':
        return this.favPhoto(String(args[0] ?? ''))
      case 'photos:cat':
        return this.setPhotoCat(String(args[0] ?? ''), String(args[1] ?? ''))
      case 'photos:del':
        return this.delPhoto(String(args[0] ?? ''))
      case 'photos:open':
        this.openPhoto(String(args[0] ?? ''))
        return null
      case 'files:list':
        return this.getFiles()
      case 'files:import':
        return this.importFiles()
      case 'files:del':
        return this.delFile(String(args[0] ?? ''))
      case 'files:open':
        this.openFile(String(args[0] ?? ''))
        return null
      case 'kb:list':
        return this.getKb()
      case 'kb:add':
        return this.addKb(String(args[0] ?? ''))
      case 'kb:del':
        return this.delKb(String(args[0] ?? ''))
      case 'ws:list':
        return this.getWs()
      case 'ws:del':
        return this.delWs(String(args[0] ?? ''))
      case 'ws:open':
        this.openWs()
        return null
      case 'element:info': {
        const z = Number(args[0] ?? 0)
        const name = String(args[1] ?? '')
        const symbol = String(args[2] ?? '')
        const text = ELEMENT_FLAVOR[z] ?? `${name}（${symbol}）的信息暂时没有收录。`
        return { text, cached: true }
      }
      case 'catalog:get':
        return snapshotCatalog()
      case 'catalog:save':
        return { ok: false, message: '安卓版暂不支持编辑模式' }
      case 'catalog:changed':
        return null
      case 'mods:list':
        return []
      case 'data:info':
        return { home: this.native?.getDataHome() ?? '浏览器', portable: true }
      default:
        throw new Error('未知通道：' + channel)
    }
  }

  // ---------------------------------------------------------------- PetApi

  api(): PetApi {
    const native = this.native
    return {
      platform: native ? 'android' : 'browser',
      dragStart: () => undefined,
      dragEnd: () => undefined,
      quit: () => native?.quit(),
      getState: async () => this.snapshot(),
      action: async (name, payload) => this.action(name, payload),
      onState: (cb) => this.on('state', cb as Listener),
      getConfig: async () => this.getConfig(),
      setConfig: async (patch) => this.setConfig(patch),
      onConfig: (cb) => this.on('config', cb as Listener),
      openPanel: () => native?.openActivity('panel', 'panel', ''),
      openPanelAt: (tab, arg) => native?.openActivity('panel', tab, arg ?? ''),
      toggleMenu: () => native?.showMenu(),
      importPhotos: () => this.importPhotos(),
      saveCalibration: (id, cal) => this.saveCalibration(id, cal),
      setPanelTitle: (label) => {
        document.title = label || '小钠'
      },
      openStorage: () => native?.openActivity('storage', '', ''),
      dataInfo: async () => ({ home: native?.getDataHome() ?? '浏览器', portable: true }),
      getHotkey: async () => '',
      repairSkins: async () => ({ ok: true, repaired: [], missing: [] }),
      getFlavor: () => this.resolveFlavor() as Promise<'chemistry' | 'normal'>,
      onFlavor: (cb) => this.on('flavor', cb as Listener),
      previewEvent: async () => ({ ok: false, error: '安卓版暂不支持自定义事件' }),
      chooseDataDir: async () => ({ ok: false, canceled: true }),
      relaunchApp: () => native?.restart(),
      openDataDir: () => native?.openDir(''),
      openDetail: () => native?.openActivity('detail', '', ''),
      openChat: () => native?.openActivity('chat', '', ''),
      openChatLog: () => native?.openActivity('chat', '', ''),
      setChatExpanded: () => undefined,
      openEditor: () => native?.toast('安卓版暂不支持编辑模式'),
      getCatalog: async () => snapshotCatalog() as unknown as { items: unknown[]; jobs: unknown[] },
      saveCatalog: async () => ({ ok: false, message: '安卓版暂不支持编辑模式' }),
      onCatalogChanged: () => () => undefined,
      importIcon: async () => '',
      chatPreset: async (id) => this.chatPreset(id),
      getMods: async () => [],
      addMod: async () => ({ ok: false, message: '安卓版暂不支持 MOD', mods: [] }),
      removeMod: async () => [],
      getChatPresets: async () => this.getAvailablePresets(this.currentFlavor()),
      openMusic: () => native?.toast('安卓版暂不支持本地音乐'),
      chooseMusicDir: async () => ({ dir: '', dirs: [], tracks: [] }),
      removeMusicDir: async () => ({ dir: '', dirs: [], tracks: [] }),
      listMusic: async () => ({ dir: '', tracks: [] }),
      getMusicBase: async () => '',
      getMusicPlaylist: async () => [],
      addMusicPlaylist: async () => [],
      removeMusicPlaylist: async () => [],
      getLyric: async () => '',
      sendMusicNow: () => undefined,
      onMusicNow: () => () => undefined,
      onMusicList: () => () => undefined,
      openLyric: () => native?.toast('安卓版暂不支持歌词浮窗'),
      closeLyric: () => undefined,
      getElementInfo: async (z, name, symbol) => {
        const text = ELEMENT_FLAVOR[z] ?? `${name}（${symbol}）的信息暂时没有收录。`
        return { text, cached: true }
      },
      getDailySpecial: async () => this.getDailySpecial(),
      claimDailyGift: async () => this.claimDailyGift(),
      setBirthday: async (day) => this.setBirthday(day),
      buyDailySpecial: async () => this.buyDailySpecial(),
      getWs: async () => this.getWs(),
      getProfiles: async () => this.listProfiles(),
      createProfile: async (name, skinId) => this.createProfile(name, skinId),
      renameProfile: async (id, name) => this.renameProfile(id, name),
      renameSkin: async (id, name) => this.renameSkin(id, name),
      delProfile: async (id) => this.delProfile(id),
      switchProfile: async (id) => this.switchProfile(id),
      onLook: () => () => undefined,
      onSkins: (cb) => this.on('skins', cb as Listener),
      getSkins: () => this.listSkins(),
      importSkin: () => this.importSkin(),
      switchSkin: (id) => this.switchSkin(id),
      delWs: async (name) => this.delWs(name),
      openWs: async () => this.openWs(),
      closePanel: () => native?.finish(),
      bark: (kind) => this.bark(kind),
      showMenu: () => native?.showMenu(),
      chat: (text) => this.chat(text),
      getLlm: async () => this.getLlm(),
      setLlm: async (patch) => this.setLlm(patch),
      hideMenu: () => undefined,
      selectMenu: () => undefined,
      onBubble: (cb) => this.on('bubble', cb as Listener),
      onBubbleStreamStart: (cb) => this.on('bubbleStreamStart', cb as Listener),
      onBubbleChunk: (cb) => this.on('bubbleStreamChunk', ((p: { text: string }) => cb(p.text)) as Listener),
      onBubbleStreamEnd: (cb) => this.on('bubbleStreamEnd', cb as Listener),
      onToast: (cb) => this.on('toast', cb as Listener),
      onEvent: (cb) => this.on('event', cb as Listener),
      onMotion: (cb) => this.on('motion', cb as Listener),
      eventResolve: (id) => this.resolveEvent(id),
      getPhotos: async () => this.getPhotos(),
      capturePhoto: () => this.capturePhoto(),
      favPhoto: async (id) => this.favPhoto(id),
      delPhoto: async (id) => this.delPhoto(id),
      openPhoto: async (id) => this.openPhoto(id),
      onPhotos: (cb) => this.on('photos', cb as Listener),
      getFiles: async () => this.getFiles(),
      delFile: async (name) => this.delFile(name),
      openFile: async (name) => this.openFile(name),
      onNavigate: () => () => undefined,
      setPhotoCat: async (id, cat) => this.setPhotoCat(id, cat),
      onFiles: (cb) => this.on('files', cb as Listener),
      dropFile: () => undefined,
      getKb: async () => this.getKb(),
      addKb: async (name) => this.addKb(name),
      delKb: async (name) => this.delKb(name),
      getBubble: async () => this.getBubble(),
      getChatLog: async () => this.getChatLog(),
      getChatHistory: async () => this.getChatLog(),
      clearChatHistory: async () => {
        this.clearChat()
        return []
      },
      onChatLogUpdated: () => () => undefined,
      onChat: (cb) =>
        this.on('chat', ((p: { event: string; text?: string }) =>
          cb(p as { event: 'user' | 'start' | 'chunk' | 'end' | 'error' | 'clear'; text?: string })) as Listener),
      clearChat: async () => this.clearChat(),
      importFiles: () => this.importFiles()
    }
  }
}

/** 在引擎 WebView（桌宠浮窗）里安装：独占状态、定时结算与所有原生事件。 */
export function installEngine(native: AndroidNative): PetEngine {
  const engine = new PetEngine(native)
  const w = window as unknown as Record<string, unknown>
  w.__androidEngineRequest = (id: string, channel: string, argsJson: string): void => {
    let args: unknown[] = []
    try {
      args = JSON.parse(argsJson) as unknown[]
    } catch {
      args = []
    }
    engine
      .handle(channel, Array.isArray(args) ? args : [])
      .then((r) => native.engineReply(id, JSON.stringify(r === undefined ? null : r)))
      .catch((err) => native.engineReply(id, JSON.stringify({ __error: String(err?.message ?? err) })))
  }
  w.__androidEngineEvent = (type: string, payloadJson: string): void => {
    try {
      const payload = JSON.parse(payloadJson) as unknown
      if (type === 'navigate') return
      const set = (engine as unknown as { bus: Map<string, Set<Listener>> }).bus.get(type)
      if (set) for (const cb of set) cb(payload)
    } catch {
      /* 忽略 */
    }
  }
  w.__androidPickResult = (id: string, json: string): void => engine.onPickResult(id, json)
  w.__androidHttpChunk = (id: string, text: string): void => engine.onHttpChunk(id, text)
  w.__androidHttpDone = (id: string): void => engine.onHttpDone(id)
  w.__androidHttpError = (id: string, msg: string): void => engine.onHttpError(id, msg)
  window.pet = engine.api()
  native.register()
  engine.start()
  return engine
}

/** 浏览器开发模式：同一套逻辑跑在 localStorage 上，便于不开 Android 也能调试面板。 */
export function installBrowserEngine(): PetEngine {
  const engine = new PetEngine(undefined)
  window.pet = engine.api()
  engine.start()
  return engine
}
