import { useEffect, useMemo, useRef, useState } from 'react'
import {
  statCapForLevel,CATEGORY_LABEL,
  DESIGN_H,
  DESIGN_W,
  ITEMS,
  JOBS,
  STAT_META,
  jobMaxMult,
  expProgress,
  itemById,
  levelOf,
  moodOf,
  statusText,
  tickRates,
  rewardMultiplier,
  type Item,
  type ItemCategory,
  type PetConfig,
  type PetSave,
  type StatKey
} from '../../../shared/petState'
import { api } from '../api'
import { petAsset } from '../platform/host'
import { applyAppTheme, PALETTE_META, resolveTheme, type Palette, type ThemeMode } from '../platform/theme'
import { Icon } from '../ui/Icon'
import { iconUrl } from '../ui/iconUrl'
import { elementOf, MAX_LEVEL, levelLabelWrapped } from '../../../shared/elements'
import { chemLevelBlocks } from '../../../shared/petState'
import { ACHIEVEMENTS } from '../../../shared/achievements'
import type { JobDef } from '../../../shared/petState'
import {
  FLAVOR_HINTS,
  FLAVOR_LABELS,
  NORMAL_CAT_LABELS,
  NORMAL_ITEM_NAMES,
  NORMAL_JOB_NAMES,
  type Flavor
} from '../../../shared/flavor'
import type { FileMeta, PhotoMeta } from '../../../shared/media'
import { DEFAULT_LLM, type LlmConfig, type PersonaCard } from '../../../shared/llm'
import PhotoGrid from '../storage/PhotoGrid'
import xiaonaPortrait from '../../../../assets/icon.png'
import './panel.css'
import './panel-home.css'

const ORDER: StatKey[] = ['satiety', 'paraffin', 'electron', 'mood', 'oxidation', 'bond']
const TABS = [
  { id: 'feed', label: '投喂' },
  { id: 'panel', label: '面板' },
  { id: 'interact', label: '互动' },
  { id: 'shop', label: '试剂店' },
  { id: 'photos', label: '图库' },
  { id: 'settings', label: '设置' }
] as const

type TabId = (typeof TABS)[number]['id']

const EFFECT_LABEL: Record<string, string> = {
  satiety: '饱食',
  paraffin: '石蜡油',
  electron: '电子',
  mood: '心情',
  oxidation: '氧化',
  bond: '好感度'
}

function ElementBadge({ level }: { level: number }): React.ReactElement {
  const el = elementOf(level)
  return (
    <span className="el-badge" title={el.config}>
      <span className="el-z">{el.z}</span>
      <span className="el-sym" style={{ color: el.color }}>{el.symbol}</span>
      <span className="el-cfg">{el.configSuper}</span>
    </span>
  )
}

const FILE_ICONS: Array<[RegExp, string]> = [
  [/\.(png|jpe?g|gif|webp|bmp|ico)$/i, '🖼️'],
  [/\.(md|txt|docx?|pdf|pptx?)$/i, '📄'],
  [/\.(mp3|wav|ogg|flac)$/i, '🎵'],
  [/\.(mp4|mkv|avi|mov)$/i, '🎬'],
  [/\.(zip|rar|7z)$/i, '📦'],
  [/\.(xlsx?|csv)$/i, '📊'],
  [/\.(exe|msi)$/i, '⚙️'],
  [/\.(js|ts|py|c|cpp|java|json)$/i, '🧾']
]

function fileIcon(name: string): string {
  for (const [re, icon] of FILE_ICONS) if (re.test(name)) return icon
  return '📁'
}

function displayName(name: string): string {
  return name.replace(/^\d+-/, '')
}


const SET_SECTIONS = [
  { id: 'graphic', label: '图形' },
  { id: 'interact', label: '互动' },
  { id: 'text', label: '文本' },
  { id: 'role', label: '角色' },
  { id: 'save', label: '存档' },
  { id: 'ai', label: 'AI' },
  { id: 'kb', label: '知识库' }
] as const

function ChipsRow({ children }: { children: React.ReactNode }): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = (): void => setMore(el.scrollWidth > el.clientWidth + 4)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  })
  return (
    <div className="chips-row">
      <div className="chips" ref={ref}>
        {children}
      </div>
      {more && (
        <button
          className="chip-more"
          onClick={() => ref.current?.scrollBy({ left: 130, behavior: 'smooth' })}
        >
          ›
        </button>
      )}
    </div>
  )
}

function effectText(item: Item, flavor: Flavor): string {
  const parts = Object.entries(item.effects).map(([k, v]) => {
    const label = FLAVOR_LABELS[flavor][k as StatKey] ?? k
    return `${label} ${v > 0 ? '+' : ''}${v}`
  })
  if (item.exp) parts.push('经验 +' + item.exp)
  return parts.length > 0 ? parts.join(' · ') : '无直接加成'
}

export default function Panel(): React.ReactElement {
  const isAndroid = api()?.platform === 'android'
  const [state, setState] = useState<PetSave | null>(null)
  const [cfg, setCfg] = useState<PetConfig | null>(null)
  const [dataDir, setDataDir] = useState<{ home: string; portable: boolean } | null>(null)
  const [hotkey, setHotkey] = useState('')
  const initial = new URLSearchParams(location.search)
  const initialTab = initial.get('tab') || 'panel'
  const initialArg = initial.get('arg') || ''
  const [tab, setTab] = useState<TabId>(() =>
    initialTab === 'detail' ? 'panel' : ((initialTab as TabId) || 'panel')
  )
  const [detail] = useState(initialTab === 'detail')
  const [optionsOpen, setOptionsOpen] = useState(false)
  const optionsRef = useRef<HTMLDivElement>(null)
  const optionsTrigger = useRef<HTMLButtonElement>(null)
  const [toast, setToast] = useState('')
  const [now, setNow] = useState(Date.now())
  const [kind, setKind] = useState<JobDef['kind']>('work')
  const [taskId, setTaskId] = useState('wash')
  const [cat, setCat] = useState<'all' | ItemCategory>(() => {
    const a = new URLSearchParams(location.search).get('arg')
    const ok = ['meal', 'drink', 'drug', 'gear', 'book', 'gift']
    return a && ok.includes(a) ? (a as ItemCategory) : 'all'
  })
  const [llm, setLlm] = useState<LlmConfig | null>(null)
  const [photos, setPhotos] = useState<PhotoMeta[]>([])
  const [files, setFiles] = useState<FileMeta[]>([])
  const [photoCat, setPhotoCat] = useState('全部')
  const [photoPage, setPhotoPage] = useState(0)
  const [kbList, setKbList] = useState<Array<{ name: string; chars: number }>>([])
  const [daily, setDaily] = useState<{ itemId: string; price: number; name: string; origin: number; claimed: boolean } | null>(null)
  const [flavor, setFlavor] = useState<Flavor>('chemistry')
  const [profiles, setProfiles] = useState<Array<{ id: string; name: string; active: boolean; level: string }>>([])
  const [skins, setSkins] = useState<Array<{ id: string; name: string; active: boolean }>>([])
  const [newProfile, setNewProfile] = useState('')
  const [newSkin, setNewSkin] = useState('xiaona')
  const [renamePid, setRenamePid] = useState('')
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'price-asc' | 'price-desc'>('default')
  const [effFilter, setEffFilter] = useState<'all' | 'satiety' | 'paraffin' | 'mood' | 'electron' | 'bond' | 'oxidation'>('all')
  const [favOnly, setFavOnly] = useState(false)
  const [itemQuery, setItemQuery] = useState('')
  const [setSec, setSetSec] = useState<'graphic' | 'interact' | 'text' | 'role' | 'save' | 'ai' | 'kb'>('graphic')
  const [setQuery, setSetQuery] = useState('')
  const [mods, setMods] = useState<string[]>([])
  const [favs, setFavs] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem('pet-favs') || '[]') as string[]
    } catch {
      return []
    }
  })
  const [openInfo, setOpenInfo] = useState<Record<string, boolean>>({})
  const [jobMult, setJobMult] = useState(1)
  const [birthdayDraft, setBirthdayDraft] = useState('')
  const [renameSkinId, setRenameSkinId] = useState('')
  const [renameText, setRenameText] = useState('')
  const [personaRenaming, setPersonaRenaming] = useState(false)
  const [personaRenameText, setPersonaRenameText] = useState('')
  const [quitConfirm, setQuitConfirm] = useState(false)

  useEffect(() => {
    const a = api()
    void a?.getState().then(setState)
    void a?.getConfig().then(setCfg)
    void a?.dataInfo?.().then(setDataDir)
    void a?.getHotkey?.().then(setHotkey)
    const offState = a?.onState(setState)
    const offCfg = a?.onConfig(setCfg)
    void a?.getLlm().then(setLlm)

    const applyNav = (nav: { tab: string; arg?: string }): void => {
      if (nav.tab === 'detail') {
        setTab('panel')
        api()?.openDetail()
        return
      }
      setTab(nav.tab as TabId)
      const arg = nav.arg
      if (arg) {
        const cats = ['meal', 'drink', 'drug', 'gear', 'book', 'gift']
        if (cats.includes(arg)) setCat(arg as ItemCategory)
        if (arg === 'work' || arg === 'study' || arg === 'play') {
          setKind(arg)
          setTaskId(JOBS.find((j) => j.kind === arg)?.id ?? '')
        }
        if (['ai', 'profile', 'skin', 'graphic', 'interact', 'text', 'role', 'save', 'kb'].includes(arg)) {
          const secMap: Record<string, 'graphic' | 'interact' | 'text' | 'role' | 'save' | 'ai' | 'kb'> = {
            graphic: 'graphic',
            interact: 'interact',
            text: 'text',
            role: 'role',
            skin: 'role',
            save: 'save',
            profile: 'save',
            ai: 'ai',
            kb: 'kb'
          }
          // 从快捷菜单进来时直接切到对应分区，而不是停在「图形」
          setSetSec(secMap[arg])
        }
      }
    }
    if (initialArg) applyNav({ tab: initialTab, arg: initialArg })
    const offNav = a?.onNavigate(applyNav)
    void a?.getPhotos().then(setPhotos)
    void a?.getKb().then(setKbList)
    void a?.getDailySpecial().then(setDaily)
    void a?.getProfiles().then(setProfiles)
    const offSkins = a?.onSkins(setSkins)
    const offCatalog = a?.onCatalogChanged(() => window.location.reload())
    void a?.getMods().then(setMods)
    void a?.getSkins().then(setSkins)

    // 按当前皮肤加载风味
    const applyFlavor = (cfg2: { currentSkin?: string; flavorMode?: string }): void => {
      const mode = cfg2.flavorMode || 'auto'
      if (mode === 'chemistry') {
        setFlavor('chemistry')
        return
      }
      if (mode === 'normal') {
        setFlavor('normal')
        return
      }
      void a?.getFlavor().then((f) => setFlavor(f === 'normal' ? 'normal' : 'chemistry')).catch(() => setFlavor('chemistry'))
      return
      const id = cfg2.currentSkin || 'xiaona'
      void fetch(petAsset('pet://skins/' + id + '/skin.json'))
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => setFlavor(m && m.flavor === 'normal' ? 'normal' : 'chemistry'))
        .catch(() => setFlavor('chemistry'))
    }
    void a?.getConfig().then((c) => applyFlavor(c))
    const offFlavor = a?.onConfig((c) => applyFlavor(c))
    void a?.getFiles().then(setFiles)
    const offPhotos = a?.onPhotos(setPhotos)
    const offFiles = a?.onFiles(setFiles)
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => {
      offState?.()
      offCfg?.()
      offPhotos?.()
      offFiles?.()
      offNav?.()
      offFlavor?.()
      offSkins?.()
      offCatalog?.()
      clearInterval(timer)
    }
  }, [])

  const level = useMemo(() => (state ? levelOf(state.exp) : 1), [state])
  const itemName = (i: Item): string =>
    flavor === 'normal' ? (i.nameNormal ?? NORMAL_ITEM_NAMES[i.id] ?? i.name) : i.name
  const itemDesc = (i: Item): string =>
    flavor === 'normal' ? (i.descNormal ?? i.desc) : i.desc
  const itemIcon = (i: Item): string => i.icon ?? ''
  const jobName = (id: string): string => {
    const j = JOBS.find((x) => x.id === id)
    const fallback = j?.name ?? id
    if (flavor !== 'normal') return fallback
    return j?.nameNormal ?? NORMAL_JOB_NAMES[id] ?? fallback
  }
  const jobIcon = (id: string): string => JOBS.find((x) => x.id === id)?.icon ?? ''
  const jobDesc = (id: string): string => {
    const j = JOBS.find((x) => x.id === id)
    if (!j) return ''
    return flavor === 'normal' ? (j.descNormal ?? j.desc ?? '') : (j.desc ?? '')
  }
  const catLabel = (c: ItemCategory): string =>
    flavor === 'normal' ? NORMAL_CAT_LABELS[c] : CATEGORY_LABEL[c]

  function statusLine(): string {
    if (!state) return ''
    if (flavor === 'normal') {
      if (job) return '工作中 · ' + jobName(job.id)
      const s = state.stats
      if (s.electron < 20) return '有点累了'
      if (s.oxidation > 70) return '想洗个澡了'
      if (s.satiety < 20) return '肚子饿了'
      if (s.paraffin < 20) return '有点渴'
      if (s.mood > 75) return '心情不错'
      return '一切正常'
    }
    return statusText(state.stats, job)
  }

  function tabTitle(t: TabId): string {
    switch (t) {
      case 'feed':
        return '投喂'
      case 'panel':
        return '面板'
      case 'interact':
        return '互动'
      case 'shop':
        return flavor === 'normal' ? '商店' : '试剂店'
      case 'photos':
        return '图库'
      case 'settings':
        return '设置'
    }
  }

  useEffect(() => {
    api()?.setPanelTitle(tabTitle(tab))
  }, [tab, flavor])

  useEffect(() => {
    if (!cfg) return
    applyAppTheme(cfg)
  }, [cfg])

  useEffect(() => { setOptionsOpen(false) }, [tab])
  useEffect(() => {
    if (!optionsOpen) return
    const outside = (e: PointerEvent) => {
      if (!optionsRef.current?.contains(e.target as Node)) setOptionsOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOptionsOpen(false); optionsTrigger.current?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', onKey)
    }
  }, [optionsOpen])

  if (!state) {
    return (
      <div
      className="panel"
      style={cfg && resolveTheme(cfg) === 'day' ? { background: '#eef2f8', color: '#1b2434' } : undefined}
    >
        <div className="panel-loading">读档中…</div>
      </div>
    )
  }

  const job = state.job
  const task =
    JOBS.find((j) => j.id === taskId && j.kind === kind) ?? JOBS.find((j) => j.kind === kind)
  const toggleFav = (id: string): void => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]
    setFavs(next)
    window.localStorage.setItem('pet-favs', JSON.stringify(next))
  }
  const exp = expProgress(state.exp)
  const mult = rewardMultiplier(exp.level)


  async function call(name: string, payload?: unknown): Promise<void> {
    const r = await api()?.action(name, payload)
    if (!r) return
    setToast(r.message)
    window.setTimeout(() => setToast(''), 1600)
  }

  async function patchConfig(patch: Partial<PetConfig>): Promise<void> {
    const next = await api()?.setConfig(patch)
    if (next) setCfg(next)
  }

  const optionsTitle = tab === 'settings' ? '设置分类' : tab === 'interact' ? '互动分类' : '物品分类'
  const optionsValue = tab === 'settings' ? SET_SECTIONS.find(s => s.id === setSec)?.label
    : tab === 'interact' ? { work: '工作', study: '学习', play: '玩耍' }[kind]
    : cat === 'all' ? '全部' : catLabel(cat)
  function options(children: React.ReactNode, settings = false): React.ReactElement {
    return (
      <div className={'panel-options' + (optionsOpen ? ' expanded' : '')} ref={optionsRef}>
        <button className="options-trigger" ref={optionsTrigger} aria-expanded={optionsOpen}
          aria-controls="panel-options-list" onClick={() => setOptionsOpen(!optionsOpen)}>
          {optionsTitle} · {optionsValue}<span aria-hidden="true">{optionsOpen ? '▴' : '▾'}</span>
        </button>
        <aside id="panel-options-list" className={settings ? 'settings-side' : 'side'}
          onClick={e => {
            const button = (e.target as HTMLElement).closest('button')
            if (button && !button.classList.contains('side-quit')) {
              setOptionsOpen(false)
              if (optionsOpen) optionsTrigger.current?.focus()
            }
          }}>{children}</aside>
      </div>
    )
  }

  return (
    <div className="panel">
      <header className={'panel-head' + (isAndroid && tab === 'panel' ? ' pet-overview' : '')}>
        {isAndroid && tab === 'panel' && cfg?.currentSkin === 'xiaona' && (
          <img className="care-portrait" src={state.sleeping ? petAsset('pet://stickers/11.2.png') : xiaonaPortrait} alt="" />
        )}
        <div>
          <div className="panel-name">
            {state.name}{' '}
            {isAndroid ? (cfg?.currentSkin === 'xiaona' && <span className="identity-symbol" aria-label="钠，原子序数 11"><small>11</small> Na</span>) : flavor === 'normal' ? (
              <span className="panel-lv-normal">Lv.{level}</span>
            ) : (
              <span className="panel-lv-wrap">
                {chemLevelBlocks(level).map((z, i) => (
                  <ElementBadge key={i} level={z} />
                ))}
              </span>
            )}
          </div>
          <div
            className="panel-sub"
            style={cfg?.theme === 'day' ? { color: '#3a4a63' } : undefined}
          >
            <span>{statusLine()}</span>
          </div>

        </div>
        <div className="panel-head-actions">
          {api()?.platform === 'android' && (
            <button className="icon-btn" onClick={() => api()?.openChat?.()} title="聊天">
              聊天
            </button>
          )}
          <button className="icon-btn" onClick={() => api()?.closePanel()} title="关闭">
            ✕
          </button>
        </div>
      </header>

      <div className="panel-body">
        {tab === 'panel' && (
          <>
            {isAndroid && (
              <div className="care-actions">
                <button onClick={() => setTab('feed')}>投喂</button>
                <button onClick={() => void call('pet')}>摸摸头</button>
                <button onClick={() => setTab('interact')}>互动</button>
              </div>
            )}
            <div className="top-row">
              <span className="top-label">状态</span>
              <span className="money money-inline">{state.money}￥</span>
              <button className="mini" onClick={() => api()?.openDetail()}>
                详细
              </button>
            </div>
            <div className="exp-row">
              <span>{isAndroid ? `Lv.${level}${flavor === 'chemistry' ? ' · ' + levelLabelWrapped(level).name + ' ' + levelLabelWrapped(level).symbol : ''} · 经验` : '经验'}</span>
              <span className="muted">{exp.cur}/{exp.need}</span>
            </div>
            <div className="bar exp-bar">
              <i style={{ width: `${(exp.cur / exp.need) * 100}%`, background: '#5ad1ff' }} />
            </div>

            <div className="stat-grid">
            {ORDER.map((key) => {
              const meta = STAT_META[key]
              const raw = state.stats[key]
              // 普通文本叫「脏污度」，数值本身就是越高越脏，不再做反向显示
              const value = Math.round(raw)
              const cap = statCapForLevel(level)
              const rate = tickRates(state.stats)[key] * 60
              return (
                <div className="stat" key={key}>
                  <div className="stat-top">
                    <span className="stat-label">{FLAVOR_LABELS[flavor][key]}</span>
                    <span className="stat-value">
                      {value}/{cap}
                      <em className="rate">{rate >= 0 ? '+' : ''}{rate.toFixed(2)}/min</em>
                    </span>
                  </div>
                  <div className="bar">
                    <i style={{ width: `${Math.min(100, (value / cap) * 100)}%`, background: meta.color }} />
                  </div>
                </div>
              )
            })}
            </div>

            <details className="achievement-section" open={isAndroid ? undefined : true}>
              <summary>成就（{Object.keys(state.achievements ?? {}).length}/{ACHIEVEMENTS.length}）</summary>
              <div className="ach-grid">
                {ACHIEVEMENTS.map((a) => {
                  const t = state.achievements?.[a.id]
                  return (
                    <div className={'ach' + (t ? ' on' : '')} key={a.id}>
                      <div className="ach-icon">{t ? a.icon : '🔒'}</div>
                      <div className="ach-main">
                        <div className="ach-title">{a.title}</div>
                        <div className="ach-desc">{a.desc}</div>
                      </div>
                      <div className="ach-time">
                        {t ? new Date(t).toLocaleDateString('zh-CN') : ''}
                      </div>
                    </div>
                  )
                })}
              </div>
            </details>

            {job && (
              <div className="job">
                <div className="job-top">
                  <span>打工中 · {job.name}</span>
                  <span>{Math.max(0, Math.ceil((job.endAt - now) / 1000))}s</span>
                </div>
                <div className="bar job-bar">
                  <i
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(0, ((now - job.startAt) / (job.endAt - job.startAt)) * 100)
                      )}%`,
                      background: '#ffd54a'
                    }}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'feed' && (
          <div className="store-layout">
            {options(<>
              <div className="side-title">物品分类</div>
              {(['all', 'meal', 'drink', 'drug', 'gear', 'book', 'gift'] as const).map((c) => (
                <button
                  key={c}
                  className={'side-item' + (cat === c ? ' on' : '')}
                  onClick={() => setCat(c)}
                >
                  {c === 'all' ? '全部' : catLabel(c)}
                </button>
              ))}
            </>)}
            <div className="store-main">
              {ITEMS.filter(
                (i) => (cat === 'all' || i.category === cat) && (state.inventory[i.id] ?? 0) > 0
              ).length === 0 && (
                <div className="empty">
                这里还没有东西，去
                <span className="link" onClick={() => setTab('shop')}>
                  商店
                </span>
                领用一点吧
              </div>
              )}
              <div className="shop-grid wide" key={cat + sortBy}>
                {ITEMS.filter(
                  (i) => (cat === 'all' || i.category === cat) && (state.inventory[i.id] ?? 0) > 0
                ).map((item) => (
                  <div className="card" key={item.id}>
                    <div className="card-name">
                      <Icon value={item.icon} className="card-icon" />
                      {itemName(item)} <span className="count">×{state.inventory[item.id]}</span>
                    </div>
                    <div className="card-effect">{effectText(item, flavor)}</div>
                    <div className="card-desc">{itemDesc(item)}</div>
                    <div className="card-foot">
                      <span className="price">{catLabel(item.category)}</span>
                      <button className="mini" onClick={() => void call('use', item.id)}>
                        使用
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'interact' && (
          <div className="interact-layout">
            {options(<>
              <div className="side-title">互动分类</div>
              {([
                ['work', '工作'],
                ['study', '学习'],
                ['play', '玩耍']
              ] as const).map(([k, label]) => (
                <button
                  key={k}
                  className={'side-item' + (kind === k ? ' on' : '')}
                  onClick={() => {
                    setKind(k)
                    setTaskId(JOBS.find((j) => j.kind === k)?.id ?? '')
                    setJobMult(1)
                  }}
                >
                  {label}
                </button>
              ))}
              <div className="side-title">日常</div>
              <button className="side-item" onClick={() => void call('sleep')}>
                {state.sleeping ? '叫醒' : '睡觉'}
              </button>
              <button className="side-item" onClick={() => void call('pet')}>
                摸摸头
              </button>
              <button className="side-item" onClick={() => setTab('shop')}>
                {flavor === 'normal' ? '去商店' : '去试剂店'}
              </button>
              {!isAndroid && <button className="side-item" onClick={() => api()?.openMusic()}>听歌</button>}
            </>)}

            <div className="center-col">
              <div className="col-title">互动内容</div>
              <select
                className="text-input"
                value={taskId}
                onChange={(e) => {
                  setTaskId(e.target.value)
                  setJobMult(1)
                }}
              >
                {JOBS.filter((j) => j.kind === kind).map((j) => (
                  <option key={j.id} value={j.id}>
                    {(j.icon ? j.icon + ' ' : '') + jobName(j.id)}
                    {level < j.level ? '（需 Lv.' + j.level + '）' : ''}
                  </option>
                ))}
              </select>
              <div className="illus">
                <div className="illus-name">
                  <Icon value={task?.icon} className="card-icon" />
                  {task ? jobName(task.id) : '—'}
                </div>
                {task && <div className="illus-desc">{jobDesc(task.id)}</div>}
                <div className="illus-lv">Lv.{level}</div>
              </div>
              {job && (
                <div className="job">
                  <div className="job-top">
                    <span>进行中 · {jobName(job.id)}</span>
                    <span>{Math.max(0, Math.ceil((job.endAt - now) / 1000))}s</span>
                  </div>
                  <div className="bar job-bar">
                    <i
                      style={{
                        width: Math.min(
                          100,
                          Math.max(0, ((now - job.startAt) / (job.endAt - job.startAt)) * 100)
                        ) + '%',
                        background: '#ffd54a'
                      }}
                    />
                  </div>
                  <button
                    className="mini wide"
                    style={{ marginTop: 6 }}
                    onClick={() => void api()?.action('canceljob')}
                  >
                    取消当前活动
                  </button>
                </div>
              )}
            </div>

            <div className="info-col">
              {task && (
                <>
                  <div className="info-head">
                    <span>经验</span>
                    <span className="info-strong">{Math.round(task.exp * mult * jobMult)}</span>
                  </div>
                  <div className="info-row">
                    <span>{FLAVOR_LABELS[flavor].satiety}消耗</span>
                    <span className="info-warn">−{task.satiety * jobMult}</span>
                  </div>
                  <div className="info-row">
                    <span>{FLAVOR_LABELS[flavor].electron}消耗</span>
                    <span className="info-warn">−{task.electron * jobMult}</span>
                  </div>
                  <div className="info-row">
                    <span>心情</span>
                    <span className={task.mood >= 0 ? 'info-good' : 'info-warn'}>
                      {task.mood > 0 ? '+' : ''}
                      {task.mood}
                    </span>
                  </div>
                  <div className="info-row">
                    <span>等级限制</span>
                    <span>Lv.{task.level}</span>
                  </div>
                  <div className="info-row">
                    <span>花费时间</span>
                    <span>{task.minutes} 分钟</span>
                  </div>
                  <div className="info-row">
                    <span>倍率调整</span>
                    <span className="info-good">×{jobMult}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={Math.max(1, jobMaxMult(task.level, level))}
                    step={1}
                    value={jobMult}
                    onChange={(e) => setJobMult(Number(e.target.value))}
                  />
                  <div className="info-row">
                    <span>金币</span>
                    <span className="money">◆ {Math.round(task.coin * mult * jobMult)}</span>
                  </div>
                  <div className="info-row">
                    <span>等级倍率</span>
                    <span>×{mult.toFixed(2)}</span>
                  </div>
                  <button
                    className="mini wide"
                    disabled={level < task.level || !!job}
                    onClick={() => void call('work', { id: task.id, mult: jobMult })}
                  >
                    {level < task.level
                      ? '需要 Lv.' + task.level
                      : job?.id === task.id
                        ? '进行中'
                        : '开始' + (kind === 'study' ? '学习' : kind === 'play' ? '玩耍' : '工作')}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'shop' && (
          <>
            {daily && (
              <div className="daily-banner">
                <div className="daily-main">
                  <div className="daily-title">今日特价 · {daily.name}</div>
                  <div className="daily-sub">
                    <span className="strike">原价 ◆{daily.origin}</span>
                    <span className="price">特价 ◆{daily.price}</span>
                  </div>
                </div>
                <div className="daily-actions">
                  <button
                    className="mini"
                    onClick={() => {
                      void api()?.buyDailySpecial().then((r) => {
                        if (r) setToast(r.message)
                        window.setTimeout(() => setToast(''), 1600)
                      })
                    }}
                  >
                    领用特价
                  </button>
                  <button
                    className="mini"
                    disabled={daily.claimed}
                    onClick={() => {
                      void api()?.claimDailyGift().then((r) => {
                        if (r) {
                          setToast(r.message)
                          setDaily((d) => (d ? { ...d, claimed: true } : d))
                        }
                        window.setTimeout(() => setToast(''), 1600)
                      })
                    }}
                  >
                    {daily.claimed ? '礼包已领' : '每日礼包'}
                  </button>
                </div>
              </div>
            )}
            <div className="store-layout">
              {options(<>
                <div className="side-title">商品分类</div>
                {(['all', 'meal', 'drink', 'drug', 'gear', 'book', 'gift'] as const).map((c) => (
                  <button
                    key={c}
                    className={'side-item' + (cat === c ? ' on' : '')}
                    onClick={() => setCat(c)}
                  >
                    {c === 'all' ? '全部' : catLabel(c)}
                  </button>
                ))}
                <div className="side-title">收藏</div>
                <button
                  className={'side-item' + (favOnly ? ' on' : '')}
                  onClick={() => setFavOnly((v) => !v)}
                >
                  ★ 只看收藏{favs.length ? `（${favs.length}）` : ''}
                </button>
                <div className="side-title">搜索</div>
                <input
                  className="text-input"
                  style={{ width: '100%', marginBottom: 8 }}
                  placeholder="输入名字搜索…"
                  value={itemQuery}
                  onChange={(e) => setItemQuery(e.target.value)}
                />
                <div className="side-title">按效果筛选</div>
                {(
                  [
                    ['all', '全部效果'],
                    ['satiety', FLAVOR_LABELS[flavor].satiety],
                    ['paraffin', FLAVOR_LABELS[flavor].paraffin],
                    ['mood', FLAVOR_LABELS[flavor].mood],
                    ['electron', FLAVOR_LABELS[flavor].electron],
                    ['bond', FLAVOR_LABELS[flavor].bond],
                    ['oxidation', flavor === 'normal' ? '降低脏污' : '降低氧化']
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    className={'side-item' + (effFilter === k ? ' on' : '')}
                    onClick={() => setEffFilter(k)}
                  >
                    {label}
                  </button>
                ))}
                <div className="side-title">排序方式</div>
                {([
                  ['default', '按默认'],
                  ['name', '按名字'],
                  ['price-asc', '价格升序'],
                  ['price-desc', '价格降序']
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    className={'side-item' + (sortBy === k ? ' on' : '')}
                    onClick={() => setSortBy(k)}
                  >
                    {label}
                  </button>
                ))}
              </>)}
              <div className="store-main">
                <div className="shop-grid wide" key={cat + sortBy}>
                  {ITEMS.filter((i) => cat === 'all' || i.category === cat)
                    .filter((i) => !favOnly || favs.includes(i.id))
                    .filter((i) => {
                      const q = itemQuery.trim().toLowerCase()
                      if (!q) return true
                      return (itemName(i).toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
                    })
                    .filter((i) => {
                      if (effFilter === 'all') return true
                      const v = i.effects?.[effFilter as keyof typeof i.effects]
                      if (effFilter === 'oxidation') return typeof v === 'number' && v < 0
                      return typeof v === 'number' && v > 0
                    })
                    .slice()
                    .sort((a, b) => {
                      if (sortBy === 'name') return itemName(a).localeCompare(itemName(b), 'zh')
                      if (sortBy === 'price-asc') return a.price - b.price
                      if (sortBy === 'price-desc') return b.price - a.price
                      return 0
                    })
                    .map((item) => {
                      const poor = state.money < item.price
                      return (
                        <div className="card" key={item.id}>
                          <div className="card-icons">
                            <button className="icon-btn small" aria-label="收藏" aria-pressed={favs.includes(item.id)} onClick={() => toggleFav(item.id)}>
                              {favs.includes(item.id) ? '★' : '☆'}
                            </button>
                            <button
                              className="icon-btn small" aria-label="商品详情" aria-expanded={!!openInfo[item.id]}
                              onClick={() =>
                                setOpenInfo((s) => ({ ...s, [item.id]: !s[item.id] }))
                              }
                            >
                              ☰
                            </button>
                          </div>
                          <div className="card-name">
                            <Icon value={item.icon} className="card-icon" />
                            {itemName(item)}
                          </div>
                          {openInfo[item.id] && (
                            <>
                              <div className="card-effect">{effectText(item, flavor)}</div>
                              <div className="card-desc">{itemDesc(item)}</div>
                            </>
                          )}
                          <div className="card-foot">
                            <span className="price">◆ {item.price}</span>
                            <button
                              className="mini"
                              disabled={poor}
                              onClick={() => void call('buy', item.id)}
                            >
                              购买
                            </button>
                          </div>
                        </div>
                      )
                    })}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'photos' && (
          <>
            <div className="detail-bar">
              <span>图库</span>
              <div className="detail-actions">
                <button className="mini" onClick={() => void api()?.capturePhoto()}>
                  拍照
                </button>
                <button className="mini" onClick={() => void api()?.importPhotos()}>
                  导入照片
                </button>
                <button className="mini" onClick={() => api()?.openStorage()}>
                  {isAndroid ? '资料库' : '大窗口'}
                </button>
              </div>
            </div>
            <ChipsRow>
              {['全部', '默认', '表情', '纪念'].map((catName) => (
                <button
                  key={catName}
                  className={`chip ${photoCat === catName ? 'on' : ''}`}
                  onClick={() => { setPhotoCat(catName); setPhotoPage(0) }}
                >
                  {catName}
                </button>
              ))}
            </ChipsRow>
            {(() => {
              const filtered = photos.filter((p) => photoCat === '全部' || p.category === photoCat)
              const PAGE = 8
              const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
              const cur = Math.min(photoPage, pages - 1)
              const pageItems = filtered.slice(cur * PAGE, cur * PAGE + PAGE)
              return (
                <>
                  {filtered.length === 0 && <div className="empty">这个分类还没有照片</div>}
                  {pages > 1 && (
                    <div className="pager">
                      <button className="mini" disabled={cur === 0} onClick={() => setPhotoPage(cur - 1)}>
                        上一页
                      </button>
                      <span className="muted">
                        {cur + 1} / {pages}
                      </span>
                      <button
                        className="mini"
                        disabled={cur >= pages - 1}
                        onClick={() => setPhotoPage(cur + 1)}
                      >
                        下一页
                      </button>
                    </div>
                  )}
                  <PhotoGrid photos={pageItems} />
                </>
              )
            })()}

            <div className="detail-bar">
              <span>{isAndroid ? '文件袋' : '文件袋 · 把文件拖到小钠身上'}</span>
              {isAndroid && <button className="mini" onClick={() => void api()?.importFiles?.()}>导入文件</button>}
            </div>
            {files.length === 0 && <div className="empty">{isAndroid ? '文件袋为空' : '还没有文件，拖一个给她试试'}</div>}
            <div className="list">
              {files.map((f) => (
                <div className="row" key={f.name}>
                  <div className="row-main">
                    <div
                      className="row-title file-name"
                      title="点击打开"
                      onClick={() => void api()?.openFile(f.name)}
                    >
                      {fileIcon(f.name)} {displayName(f.name)}
                    </div>
                    <div className="row-sub">{f.original}</div>
                  </div>
                  {/\.(md|txt)$/i.test(f.name) && (
                    <button
                      className="mini"
                      title="存进知识库"
                      onClick={() => void api()?.addKb(f.name).then(setKbList)}
                    >
                      存知识库
                    </button>
                  )}
                  <button className="mini" onClick={() => { if (window.confirm(`删除文件「${displayName(f.name)}」？`)) void api()?.delFile(f.name) }}>
                    删除
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'settings' && cfg && (
          <div className="settings-layout">
            {options(<>
              <input
                className="text-input set-search"
                placeholder="搜索设置"
                value={setQuery}
                onChange={(e) => setSetQuery(e.target.value)}
              />
              <div className="side-list">
                {SET_SECTIONS.filter((s) => !setQuery || s.label.includes(setQuery)).map((s) => (
                  <button
                    key={s.id}
                    className={'side-item' + (setSec === s.id ? ' on' : '')}
                    onClick={() => setSetSec(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              <button
                className={'side-item side-quit' + (quitConfirm ? ' on' : '')}
                title="退出小钠桌宠"
                onClick={() => {
                  if (!quitConfirm) {
                    setQuitConfirm(true)
                    window.setTimeout(() => setQuitConfirm(false), 3000)
                    return
                  }
                  api()?.quit()
                }}
              >
                {quitConfirm ? '再点一次确认退出' : '退出桌宠'}
              </button>
              </div>
            </>, true)}

            <div className="settings-main">
              <div className="settings-tabs">
                {SET_SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    className={'set-tab' + (setSec === s.id ? ' on' : '')}
                    onClick={() => setSetSec(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="settings-body">
                {setSec === 'graphic' && (
                  <>
                    {!isAndroid && (
                      <>
                        <div className="toggle-row">
                          <span>总在最前</span>
                          <input
                            type="checkbox"
                            checked={cfg.topmost}
                            onChange={(e) => void patchConfig({ topmost: e.target.checked })}
                          />
                        </div>
                        <div className="toggle-row">
                          <span>鼠标穿透（点不到她）</span>
                          <input
                            type="checkbox"
                            checked={cfg.clickThrough}
                            onChange={(e) => void patchConfig({ clickThrough: e.target.checked })}
                          />
                        </div>
                        <p className="tips">
                          开了之后左键、右键都点不到她——想关掉：右键任务栏托盘里的小钠图标 →「打开面板」，
                          再回到这里取消勾选（托盘菜单也能直接打开面板）。
                        </p>
                        <div className="toggle-row">
                          <span>全屏游戏时自动收起</span>
                          <input
                            type="checkbox"
                            checked={cfg.autoHideFullscreen !== false}
                            onChange={(e) => void patchConfig({ autoHideFullscreen: e.target.checked })}
                          />
                        </div>
                      </>
                    )}
                    <div className="toggle-row">
                      <span>拖到屏幕边缘时自动吸附</span>
                      <input
                        type="checkbox"
                        checked={cfg.edgeSnap !== false}
                        onChange={(e) => void patchConfig({ edgeSnap: e.target.checked })}
                      />
                    </div>
                    {!isAndroid && (
                      <>
                        <div className="toggle-row">
                          <span>版本更新</span>
                          <button
                            className="mini"
                            onClick={() => {
                              void api()
                                ?.checkUpdate?.()
                                .then((r) => {
                                  if (!r || !r.ok) {
                                    setToast('检查失败：' + (r?.error || '网络错误'))
                                  } else if (r.newer) {
                                    setToast(`发现新版本 v${r.latest}，正在打开发布页…`)
                                    window.setTimeout(() => api()?.openUpdate?.(r.url || ''), 1200)
                                  } else {
                                    setToast(`已是最新版本 v${r.current}`)
                                  }
                                  window.setTimeout(() => setToast(''), 2600)
                                })
                            }}
                          >
                            检查更新
                          </button>
                        </div>
                        <div className="toggle-row">
                          <span>开机自启</span>
                          <input
                            type="checkbox"
                            checked={!!cfg.autoStart}
                            onChange={(e) => void patchConfig({ autoStart: e.target.checked })}
                          />
                        </div>
                        <p className="tips">
                          显示模式变化时（切全屏多半会触发）自动把她收起来，退出游戏后再放回来。
                          独占全屏下 Windows 不允许任何窗口覆盖，玩游戏建议用「无边框窗口」模式；
                          任何时候都可以按 {hotkey || '全局快捷键（已被占用）'} 手动收起 / 唤出。
                        </p>
                      </>
                    )}
                    <label className="field">
                      <span>缩放等级</span>
                      <input
                        type="range"
                        min={isAndroid ? 0.5 : 0.7}
                        max={isAndroid ? 1.5 : 3}
                        step={0.05}
                        value={cfg.scale}
                        onChange={(e) => void patchConfig({ scale: Number(e.target.value) })}
                      />
                      <b className="set-value">{cfg.scale.toFixed(2)}</b>
                    </label>
                    {isAndroid ? (
                      <label className="field">
                        <span>主题</span>
                        <select className="text-input" value={cfg.theme}
                          onChange={(e) => void patchConfig({ theme: e.target.value === 'day' ? 'day' : 'night' })}>
                          <option value="night">原版默认（深色）</option>
                          <option value="day">日间（浅色）</option>
                        </select>
                      </label>
                    ) : (<>
                    <div className="field">
                      <span>外观</span>
                      <div className="chips">
                        {(
                          [
                            ['auto', '跟随系统'],
                            ['day', '日间'],
                            ['night', '夜间']
                          ] as Array<[ThemeMode, string]>
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            className={'chip' + ((cfg.themeMode ?? 'auto') === id ? ' on' : '')}
                            onClick={() => void patchConfig({ themeMode: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="field">
                      <span>配色</span>
                      <div className="chips">
                        {PALETTE_META.map((p) => (
                          <button
                            key={p.id}
                            title={p.hint}
                            className={'chip' + ((cfg.palette ?? 'black') === p.id ? ' on' : '')}
                            onClick={() => void patchConfig({ palette: p.id as Palette })}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    </>)}
                    {(isAndroid || (cfg.palette ?? 'black') === 'black') && (
                      <div className="field">
                        <span>主色</span>
                        <div className="swatches">
                          {['#ffd54a', '#6fc8ff', '#ff8fb1', '#8ef0b0', '#cf9bff'].map((color) => (
                            <button
                              key={color}
                              className={'swatch' + (cfg.accent === color ? ' on' : '')}
                              style={{ background: color }}
                              aria-label={'主色 ' + color}
                              aria-pressed={cfg.accent === color}
                              onClick={() => void patchConfig({ accent: color })}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    {!isAndroid && (
                      <>
                        <div className="field">
                          <span>裁掉顶部</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(DESIGN_H * cfg.scale * 0.6)}
                        step={5}
                        value={cfg.cropTop}
                        onChange={(e) => void patchConfig({ cropTop: Number(e.target.value) })}
                      />
                      <b className="set-value">{cfg.cropTop}px</b>
                    </div>
                    <div className="field">
                      <span>裁掉底部</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(DESIGN_H * cfg.scale * 0.6)}
                        step={5}
                        value={cfg.cropBottom}
                        onChange={(e) => void patchConfig({ cropBottom: Number(e.target.value) })}
                      />
                      <b className="set-value">{cfg.cropBottom}px</b>
                    </div>
                    <div className="field">
                      <span>裁掉左侧</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(DESIGN_W * cfg.scale * 0.5)}
                        step={5}
                        value={cfg.cropLeft}
                        onChange={(e) => void patchConfig({ cropLeft: Number(e.target.value) })}
                      />
                      <b className="set-value">{cfg.cropLeft}px</b>
                    </div>
                    <div className="field">
                      <span>裁掉右侧</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(DESIGN_W * cfg.scale * 0.5)}
                        step={5}
                        value={cfg.cropRight}
                        onChange={(e) => void patchConfig({ cropRight: Number(e.target.value) })}
                      />
                      <b className="set-value">{cfg.cropRight}px</b>
                    </div>
                    <p className="tips">
                      尺寸 {Math.round(DESIGN_W * cfg.scale)}×
                      {Math.round(DESIGN_H * cfg.scale - cfg.cropTop - cfg.cropBottom)}
                      ，裁掉的部分不响应鼠标。穿透开启后请用托盘菜单关掉。
                    </p>
                      </>
                    )}
                  </>
                )}

                {setSec === 'interact' && (
                  <>
                    <div className="toggle-row">
                      <span>{isAndroid ? '视线跟随触点' : '视线跟随鼠标'}</span>
                      <input
                        type="checkbox"
                        checked={cfg.eyeFollow}
                        onChange={(e) => void patchConfig({ eyeFollow: e.target.checked })}
                      />
                    </div>
                    <div className="toggle-row">
                      <span>随机事件（遇水等）</span>
                      <input
                        type="checkbox"
                        checked={cfg.eventsEnabled}
                        onChange={(e) => void patchConfig({ eventsEnabled: e.target.checked })}
                      />
                    </div>
                    <div className="toggle-row">
                      <span>饿了自动买东西</span>
                      <input
                        type="checkbox"
                        checked={cfg.autoBuy}
                        onChange={(e) => void patchConfig({ autoBuy: e.target.checked })}
                      />
                    </div>
                    <div className="schedule-row">
                      <span>睡觉时间</span>
                      <input
                        type="time"
                        className="text-input time-input"
                        value={cfg.sleepAt}
                        onChange={(e) => void patchConfig({ sleepAt: e.target.value })}
                      />
                      <span>起床时间</span>
                      <input
                        type="time"
                        className="text-input time-input"
                        value={cfg.wakeAt}
                        onChange={(e) => void patchConfig({ wakeAt: e.target.value })}
                      />
                    </div>
                    <p className="tips">作息会让她到点自己睡觉 / 起床。</p>

                    {!isAndroid && (
                      <>
                        <div className="section-title">歌词浮窗</div>
                        <div className="field">
                          <span>浮窗底色</span>
                          <input
                            className="text-input"
                            value={cfg.lyricBg}
                            onChange={(e) => void patchConfig({ lyricBg: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <span>文字颜色</span>
                          <input
                            type="color"
                            value={cfg.lyricColor}
                            onChange={(e) => void patchConfig({ lyricColor: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <span>描边颜色</span>
                          <input
                            type="color"
                            value={cfg.lyricOutline}
                            onChange={(e) => void patchConfig({ lyricOutline: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <span>字号</span>
                          <input
                            type="range"
                            min={14}
                            max={40}
                            step={1}
                            value={cfg.lyricSize}
                            onChange={(e) => void patchConfig({ lyricSize: Number(e.target.value) })}
                          />
                          <b className="set-value">{cfg.lyricSize}px</b>
                        </div>
                        <div className="new-profile">
                          <button className="mini" onClick={() => api()?.openLyric()}>
                            打开歌词浮窗
                          </button>
                          <button className="mini" onClick={() => api()?.openMusic()}>
                            打开音乐播放器
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}

                {setSec === 'text' && (
                  <>
                    <div className="field">
                      <span>文本风格</span>
                      <select
                        className="text-input"
                        value={cfg.flavorMode}
                        onChange={(e) =>
                          void patchConfig({
                            flavorMode: e.target.value as 'auto' | 'chemistry' | 'normal'
                          })
                        }
                      >
                        <option value="auto">自动（跟随角色）</option>
                        <option value="chemistry">化学风格</option>
                        <option value="normal">普通桌宠风格</option>
                      </select>
                    </div>
                    <p className="tips">
                      化学风格会使用「饱食度 / 石蜡油 / 氧化度」这套词，普通风格用「饱食 / 口渴 / 清洁度」；
                      聊天人设也会跟着切换。
                    </p>
                  </>
                )}

                {setSec === 'role' && (
                  <>
                    <div className="list">
                      {skins.map((s) => (
                        <div className="row" key={s.id}>
                          <div className="row-main">
                            <div className="row-title">
                              {s.name}
                              {s.active && <span className="count">（当前）</span>}
                            </div>
                          </div>
                          {!isAndroid && <button className="mini" onClick={() => api()?.previewSkin?.(s.id)}>预览</button>}
                          <button
                            className="mini"
                            disabled={s.active}
                            onClick={() => void api()?.switchSkin(s.id).then(setSkins)}
                          >
                            切换
                          </button>
                          {renameSkinId === s.id ? (
                            <>
                              <input
                                className="text-input rename-input"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                              />
                              <button
                                className="mini"
                                onClick={() => {
                                  if (renameText.trim())
                                    void api()?.renameSkin(s.id, renameText).then(setSkins)
                                  setRenameSkinId('')
                                }}
                              >
                                确定
                              </button>
                              <button className="mini" onClick={() => setRenameSkinId('')}>
                                取消
                              </button>
                            </>
                          ) : (
                            <button
                              className="mini"
                              onClick={() => {
                                setRenameSkinId(s.id)
                                setRenameText(s.name)
                              }}
                            >
                              重命名
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {!isAndroid && (
                    <button
                      className="mini wide"
                      onClick={() => {
                        void api()
                          ?.repairSkins?.()
                          .then((r) => {
                            if (!r) return
                            setToast(
                              r.ok
                                ? `皮肤检查完成${r.repaired.length ? '，已补齐：' + r.repaired.join('、') : '，文件都齐'}`
                                : `仍有皮肤不完整：${(r.missing || []).join('、') || r.error || '未知原因'}`
                            )
                            window.setTimeout(() => setToast(''), 3000)
                          })
                      }}
                    >
                      检查并修复皮肤文件
                    </button>
                    )}
                    <button className="mini wide" onClick={() => void api()?.importSkin().then(setSkins)}>
                      {isAndroid ? '导入 Live2D 压缩包' : '一键导入 Live2D 文件夹'}
                    </button>
                    {isAndroid ? <p className="tips">选择含 model3.json 和模型资源的 ZIP 文件。</p> : (
                    <p className="tips">
                      把 Live2D 模型文件夹放进 skins 目录，3 秒内自动识别并生成预设。
                      <br />
                      导入失败大多是「文件夹套娃」：要选 <b>直接包含 model3.json 的那一层</b>，
                      不要选它的上一层或上两层（比如解压出来是 <code>小钠/model/</code>，就选 <code>model</code>）。
                    </p>
                    )}
                  </>
                )}

                {setSec === 'save' && (
                  <>
                    {!isAndroid && (<>
                    <div className="field">
                      <span>数据目录</span>
                      <div
                        className="row-sub"
                        title={dataDir?.home ?? ''}
                        style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {dataDir?.home ?? '加载中…'}
                      </div>
                      <button className="mini" onClick={() => api()?.openDataDir()}>
                        打开
                      </button>
                      <button
                        className="mini"
                        onClick={() => {
                          void api()
                            ?.chooseDataDir?.()
                            .then((r) => {
                              if (!r || r.canceled) return
                              if (!r.ok) {
                                setToast(r.error || '切换失败')
                                window.setTimeout(() => setToast(''), 3000)
                                return
                              }
                              const skipped = r.skipped || []
                              setToast(
                                skipped.length
                                  ? `数据已复制（跳过 ${skipped.length} 项被占用的文件），正在重启…`
                                  : '数据已复制到新目录，正在重启…'
                              )
                              window.setTimeout(() => api()?.relaunchApp(), 1400)
                            })
                        }}
                      >
                        更改…
                      </button>
                    </div>
                    <p className="tips">
                      存档、图库、皮肤（skins）都在这个目录里。绿色版默认在 exe 同目录——解压到哪个盘，
                      第一次运行就在哪个盘生成。点「更改…」可以把数据复制到你选的文件夹并自动重启；
                      旧目录会原样保留，确认没问题后再手动删。
                    </p>
                    </>)}
                    <div className="list">
                      {profiles.map((p) => (
                        <div className="row" key={p.id}>
                          <div className="row-main">
                            <div className="row-title">
                              {p.name || p.id}
                              {p.active && <span className="count">（当前）</span>}
                            </div>
                            <div className="row-sub">{p.level}</div>
                          </div>
                          {renamePid === p.id ? (
                            <>
                              <input
                                className="text-input rename-input"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                              />
                              <button
                                className="mini"
                                onClick={() => {
                                  if (renameText.trim())
                                    void api()?.renameProfile(p.id, renameText).then(setProfiles)
                                  setRenamePid('')
                                }}
                              >
                                确定
                              </button>
                              <button className="mini" onClick={() => setRenamePid('')}>
                                取消
                              </button>
                            </>
                          ) : (
                            <button
                              className="mini"
                              onClick={() => {
                                setRenamePid(p.id)
                                setRenameText(p.name || p.id)
                              }}
                            >
                              重命名
                            </button>
                          )}
                          <button
                            className="mini"
                            disabled={p.active}
                            onClick={() => void api()?.switchProfile(p.id).then(setProfiles)}
                          >
                            切换
                          </button>
                          <button
                            className="mini"
                            disabled={p.active}
                            onClick={() => {
                              if (window.confirm('确定删除存档「' + p.id + '」？不可恢复。')) {
                                void api()?.delProfile(p.id).then(setProfiles)
                              }
                            }}
                          >
                            删除
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="new-profile">
                      <input
                        className="text-input"
                        value={newProfile}
                        placeholder="新存档名"
                        onChange={(e) => setNewProfile(e.target.value)}
                      />
                      <select
                        className="text-input"
                        value={newSkin}
                        onChange={(e) => setNewSkin(e.target.value)}
                      >
                        {skins.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <button
                        className="mini"
                        onClick={() => {
                          if (!newProfile.trim()) return
                          void api()?.createProfile(newProfile, newSkin).then(setProfiles)
                          setNewProfile('')
                        }}
                      >
                        新建
                      </button>
                    </div>
                    <p className="tips">
                      新建时锁定人物立绘与文本风格；存档名与角色名都可以重命名。
                    </p>

                    <div className="section-title">主人生日</div>
                    <div className="new-profile">
                      <input
                        className="text-input"
                        placeholder="MM-DD，例如 08-15"
                        value={birthdayDraft || state.birthday || ''}
                        onChange={(e) => setBirthdayDraft(e.target.value)}
                      />
                      <button
                        className="mini"
                        onClick={() => {
                          void api()?.setBirthday(birthdayDraft || state.birthday || '').then((r) => {
                            if (r) setToast(r.message)
                            window.setTimeout(() => setToast(''), 1800)
                          })
                        }}
                      >
                        保存生日
                      </button>
                    </div>
                    <p className="tips">一个月只能改一次；生日当天她会给你庆祝。</p>

                    {!isAndroid && (<>
                    <div className="section-title">编辑模式</div>
                    <div className="new-profile">
                      <button className="mini" onClick={() => api()?.openEditor()}>
                        打开编辑器
                      </button>
                    </div>
                    <p className="tips">
                      可以修改物品 / 活动的名字、图标、简介、价格、解锁等级与奖励，并增删条目。
                    </p>

                    <div className="section-title">MOD</div>
                    <div className="new-profile">
                      <button
                        className="mini"
                        onClick={() => {
                          void api()?.addMod().then((r) => {
                            if (r) {
                              setMods(r.mods)
                              setToast(r.message)
                              window.setTimeout(() => setToast(''), 2200)
                            }
                          })
                        }}
                      >
                        添加 MOD
                      </button>
                    </div>
                    <div className="list">
                      {mods.length === 0 && <div className="empty">还没有装 MOD</div>}
                      {mods.map((m) => (
                        <div className="row" key={m}>
                          <div className="row-main">
                            <div className="row-title">🧩 {m}</div>
                          </div>
                          <button
                            className="mini"
                            onClick={() => void api()?.removeMod(m).then(setMods)}
                          >
                            删除
                          </button>
                        </div>
                      ))}
                    </div>
                    <p className="tips">
                      MOD 是 JSON：可新增/覆盖物品与活动（items / jobs），或 removeItems / removeJobs
                      删除条目；添加后重启生效。
                    </p>
                    </>)}
                  </>
                )}

                {setSec === 'ai' && (
                  <>
                    {llm && (
                      <>
                        {(() => {
                          const cards = llm.personas ?? []
                          const card = cards.find((p) => p.id === llm.activePersona) ?? cards[0]
                          const persist = (personas: PersonaCard[], activePersona: string): void => {
                            setLlm({ ...llm, personas, activePersona })
                            void api()
                              ?.setLlm({ personas, activePersona, userName: llm.userName.trim() })
                              .then((r) => setLlm(r))
                          }
                          return (
                            <>
                              <div className="section-title">人设卡</div>
                              <div className="field">
                                <span>当前人设</span>
                                <select
                                  className="text-input"
                                  value={card?.id ?? ''}
                                  onChange={(e) => {
                                    persist(cards, e.target.value)
                                    setPersonaRenaming(false)
                                  }}
                                >
                                  {cards.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="field">
                                <span>怎么称呼你</span>
                                <input
                                  className="text-input"
                                  value={llm.userName}
                                  placeholder="例如：阿明 / 姐姐 / 老板（留空就叫「你」）"
                                  onChange={(e) => setLlm({ ...llm, userName: e.target.value })}
                                  onBlur={(e) => {
                                    // 失焦即存，免得只点了「保存人设卡」把称呼丢掉
                                    void api()
                                      ?.setLlm({ userName: e.target.value.trim() })
                                      .then((r) => setLlm(r))
                                  }}
                                />
                              </div>
                              <div className="field">
                                <div className="persona-actions">
                                <button
                                  className="mini"
                                  onClick={() => {
                                    const id = 'p' + Date.now().toString(36)
                                    const created: PersonaCard = {
                                      id,
                                      name: '新人设 ' + cards.length,
                                      prompt:
                                        '你是「（角色名）」，……（在这里写她的身份、性格、说话方式）\n\n' +
                                        '【说话】默认 2~4 行，句首带一个括号写动作；约八成消息结尾一个颜文字；一次只发一条。\n' +
                                        '【不要】说教、装助手、写 Markdown、把回答写成科普。'
                                    }
                                    persist([...cards, created], id)
                                  }}
                                >
                                  新建
                                </button>
                                <button
                                  className="mini"
                                  disabled={!!card?.builtin}
                                  onClick={() => {
                                    setPersonaRenameText(card?.name ?? '')
                                    setPersonaRenaming(true)
                                  }}
                                >
                                  重命名
                                </button>
                                <button
                                  className="mini"
                                  disabled={!!card?.builtin || cards.length <= 1}
                                  onClick={() => {
                                    const rest = cards.filter((p) => p.id !== card?.id)
                                    if (rest.length === 0) return
                                    persist(rest, rest[0].id)
                                    setPersonaRenaming(false)
                                  }}
                                >
                                  删除
                                </button>
                                </div>
                              </div>
                              {personaRenaming && !card?.builtin && (
                                <div className="field">
                                  <span>新名字</span>
                                  <input
                                    className="text-input"
                                    value={personaRenameText}
                                    onChange={(e) => setPersonaRenameText(e.target.value)}
                                  />
                                  <button
                                    className="mini"
                                    onClick={() => {
                                      const nm = personaRenameText.trim()
                                      if (!nm) return
                                      persist(
                                        cards.map((p) => (p.id === card?.id ? { ...p, name: nm } : p)),
                                        card?.id ?? ''
                                      )
                                      setPersonaRenaming(false)
                                    }}
                                  >
                                    确定
                                  </button>
                                  <button className="mini" onClick={() => setPersonaRenaming(false)}>
                                    取消
                                  </button>
                                </div>
                              )}
                              {card && !card.builtin ? (
                                <>
                                  <label className="field">
                                    <span>人设内容</span>
                                    <textarea
                                      className="text-area"
                                      rows={9}
                                      value={card.prompt}
                                      placeholder="整段替换系统提示词……"
                                      onChange={(e) => {
                                        const personas = cards.map((p) =>
                                          p.id === card.id ? { ...p, prompt: e.target.value } : p
                                        )
                                        setLlm({ ...llm, personas })
                                      }}
                                    />
                                  </label>
                                  <button
                                    className="mini wide"
                                    onClick={() => {
                                      void api()
                                        ?.setLlm({ personas: cards, userName: llm.userName.trim() })
                                        .then((r) => {
                                        setLlm(r)
                                        setToast('人设卡已保存')
                                        window.setTimeout(() => setToast(''), 1500)
                                      })
                                    }}
                                  >
                                    保存人设卡
                                  </button>
                                  <p className="tips">
                                    这段会整段替换系统提示词（不再叠加小钠风格）；切换人设卡会清空当前对话上下文。
                                  </p>
                                </>
                              ) : (
                                <p className="tips">
                                  内置「小钠」人设由代码维护，只读；点「新建」写一份自己的，切换后立即生效。
                                </p>
                              )}
                            </>
                          )
                        })()}
                        <label className="field">
                          <span>接口地址</span>
                          <input
                            className="text-input"
                            value={llm.baseUrl}
                            onChange={(e) => setLlm({ ...llm, baseUrl: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>模型</span>
                          <input
                            className="text-input"
                            value={llm.model}
                            onChange={(e) => setLlm({ ...llm, model: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>API 密钥</span>
                          <input
                            className="text-input"
                            type="password"
                            value={llm.apiKey}
                            placeholder="sk-..."
                            onChange={(e) => setLlm({ ...llm, apiKey: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>温度</span>
                          <input
                            type="range"
                            min={0.2}
                            max={1.4}
                            step={0.05}
                            value={llm.temperature}
                            onChange={(e) => setLlm({ ...llm, temperature: Number(e.target.value) })}
                          />
                          <b className="set-value">{llm.temperature.toFixed(2)}</b>
                        </label>
                        <label className="field">
                          <span>推理强度</span>
                          <select
                            className="text-input"
                            value={llm.reasoningEffort ?? ''}
                            onChange={(e) =>
                              setLlm({ ...llm, reasoningEffort: e.target.value as '' | 'low' | 'medium' | 'high' })
                            }
                          >
                            <option value="">不发送（默认）</option>
                            <option value="low">低（少想一点，省 token）</option>
                            <option value="medium">中</option>
                            <option value="high">高（想得多，但更慢）</option>
                          </select>
                        </label>
                        <button
                          className="mini wide"
                          onClick={() => {
                            if (!llm) return
                            const dirty = llm.apiKey.length > 0 && !llm.apiKey.includes('****')
                            const patch: Partial<LlmConfig> = {
                              baseUrl: llm.baseUrl,
                              model: llm.model,
                              temperature: llm.temperature,
                              reasoningEffort: llm.reasoningEffort ?? '',
                              enabled: llm.enabled,
                              userName: llm.userName.trim()
                            }
                            if (dirty) patch.apiKey = llm.apiKey
                            void api()
                              ?.setLlm(patch)
                              .then((next) => {
                                setLlm(next)
                                setToast('已保存')
                                window.setTimeout(() => setToast(''), 1500)
                              })
                          }}
                        >
                          保存 AI 设置
                        </button>
                        <div className="toggle-row">
                          <span>对话时允许联网搜索（问句自动查）</span>
                          <input
                            type="checkbox"
                            checked={cfg.webSearch !== false}
                            onChange={(e) => void patchConfig({ webSearch: e.target.checked })}
                          />
                        </div>
                        <p className="tips">
                          {isAndroid
                            ? '密钥保存在本机应用数据中，可用系统凭据加密。没配置时她会用本地台词回你。'
                            : '密钥只存在本机的存档目录（data/profiles/<档案>/llm.json），可用系统凭据加密。没配置时她会用本地台词回你。'}
                          {!isAndroid && (
                            <>
                              <br />
                              「识图 / 看屏幕」需要多模态模型（如 glm-4v-flash、qwen-vl 系列）；DeepSeek
                              的 chat 模型是纯文本的，不支持图片。
                            </>
                          )}
                        </p>
                      </>
                    )}
                  </>
                )}

                {setSec === 'kb' && (
                  <>
                    {kbList.length === 0 && (
                      <div className="empty">
                        {isAndroid ? '在图库的文件袋导入 .md 或 .txt 文件，再点「存知识库」。' : `还没有资料。把 .md/.txt 文件拖给${state.name}，再到「图库 → 文件袋」点「存知识库」。`}
                      </div>
                    )}
                    <div className="list">
                      {kbList.map((k) => (
                        <div className="row" key={k.name}>
                          <div className="row-main">
                            <div className="row-title">📚 {k.name}</div>
                            <div className="row-sub">{k.chars} 字</div>
                          </div>
                          <button
                            className="mini"
                            onClick={() => void api()?.delKb(k.name).then(setKbList)}
                          >
                            删除
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

      </div>

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? 'on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {cfg?.tabIcons?.[t.id] && (
              <img className="tab-icon" src={iconUrl(cfg.tabIcons[t.id])} alt="" />
            )}
            {t.id === 'shop' && flavor === 'normal' ? '商店' : t.label}
          </button>
        ))}
      </nav>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
