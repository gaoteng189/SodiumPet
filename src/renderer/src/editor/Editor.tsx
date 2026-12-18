import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { petAsset } from '../platform/host'
import { applyAppTheme, resolveTheme } from '../platform/theme'
import { CATEGORY_LABEL, LEVEL_CAP_NORMAL, LEVEL_CAP_CHEM, type Item, type JobDef } from '../../../shared/petState'
import {
  CATEGORY_COLORS,
  ELEMENT_CATEGORY_LABEL,
  DEFAULT_PERIODIC_STYLE,
  ELEMENT_GRID_POS,
  ELEMENTS,
  elementName,
  MAX_LEVEL,
  periodicCellColor,
  periodicCellText,
  periodicKeyOf,
  periodicZoneList,
  DEFAULT_CELL_TEXT,
  EMPTY_CELL_COLOR,
  defaultZoneOf,
  ZONE_LABEL,
  ZONE_COLORS,
  PERIODIC_PRESETS,
  type PeriodicStyle
} from '../../../shared/elements'
import type { CatalogLevels, CustomEventDef, EffectDelta, SavedPeriodicScheme } from '../../../shared/catalog'
import { ELEMENT_FLAVOR } from '../../../shared/elementFlavor'
import { NORMAL_ITEM_NAMES } from '../../../shared/flavor'
import { Icon } from '../ui/Icon'
import '../panel/panel.css'
import './editor.css'

type Tab = 'item' | 'job' | 'level' | 'lyric' | 'ui' | 'event'

const EMOJI_PRESETS = [
  '🍞','🍙','🍱','🍜','🍰','🍗','🥤','🧋','☕','💧',
  '🧪','⚗️','🧫','🔬','🧬','🫧','🔥','❄️','⚡','💎',
  '🟦','🟪','🔷','🧂','🛢️','🧴','💊','🧽','📄','🔖',
  '📏','📗','📘','📙','📕','📚','📖','🧠','📓','🍂',
  '💠','🧵','✏️','📝','🎇','🎁','🧩','🏷️','🧹','🗄️',
  '🪣','⚙️','🛠️','🎮','📺','🎨','🚶','🙋','🏅','✨'
]

export default function Editor(): React.ReactElement {
  const [items, setItems] = useState<Item[]>([])
  const [jobs, setJobs] = useState<JobDef[]>([])
  const [tab, setTab] = useState<Tab>('item')
  const [events, setEvents] = useState<CustomEventDef[]>([])
  const [query, setQuery] = useState('')
  const [selId, setSelId] = useState('')
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  const [toast, setToast] = useState('')
  const [theme, setTheme] = useState('night')
  const [levelsMeta, setLevelsMeta] = useState<CatalogLevels>({})
  const [lvKind, setLvKind] = useState<'chemistry' | 'normal'>('chemistry')
  const [lvKey, setLvKey] = useState(1)
  const [lvDraft, setLvDraft] = useState<{ desc: string; icon: string }>({ desc: '', icon: '' })
  const [periodic, setPeriodic] = useState<PeriodicStyle>(DEFAULT_PERIODIC_STYLE)
  const [lyric, setLyric] = useState({
    lyricBg: 'rgba(16,20,30,0.55)',
    lyricColor: '#ffffff',
    lyricOutline: '#000000',
    lyricSize: 20
  })
  const [schemes, setSchemes] = useState<SavedPeriodicScheme[]>([])
  const [schemeName, setSchemeName] = useState('')
  const [renamingScheme, setRenamingScheme] = useState('')
  const [renameSchemeText, setRenameSchemeText] = useState('')
  const [customDirty, setCustomDirty] = useState(false)
  const [pedZoneMode, setPedZoneMode] = useState(false)
  const [rightTarget, setRightTarget] = useState<'bg' | 'text'>('bg')
  const [pedSel, setPedSel] = useState<number[]>([])
  const [newZoneName, setNewZoneName] = useState('')
  const [newZoneColor, setNewZoneColor] = useState('#7dd3fc')
  const [pedKey, setPedKey] = useState('')
  const [picker, setPicker] = useState<{
    x: number
    y: number
    targets: number[]
    zoneKey: string
    kind: 'bg' | 'text'
    value: string
  } | null>(null)
  const [tabIcons, setTabIcons] = useState<Record<string, string>>({})
  const [uiTab, setUiTab] = useState('feed')

  useEffect(() => {
    api()?.setPanelTitle('编辑模式')
    void api()?.getCatalog().then((c) => {
      setItems(c.items as Item[])
      setJobs(c.jobs as JobDef[])
      setLevelsMeta(((c as { levels?: CatalogLevels }).levels ?? {}) as CatalogLevels)
      setPeriodic(
        ((c as { periodic?: PeriodicStyle }).periodic ?? DEFAULT_PERIODIC_STYLE) as PeriodicStyle
      )
      setSchemes(
        ((c as { periodicSchemes?: SavedPeriodicScheme[] }).periodicSchemes ??
          []) as SavedPeriodicScheme[]
      )
      setEvents(((c as { customEvents?: CustomEventDef[] }).customEvents ?? []) as CustomEventDef[])
    })
    void api()?.getConfig().then((c) => {
      applyAppTheme(c)
      setTheme(resolveTheme(c))
      setLyric({
        lyricBg: c.lyricBg,
        lyricColor: c.lyricColor,
        lyricOutline: c.lyricOutline,
        lyricSize: c.lyricSize
      })
      setTabIcons(c.tabIcons ?? {})
    })
    const offCfg = api()?.onConfig((c) => {
      applyAppTheme(c)
      setTheme(resolveTheme(c))
    })
    return () => offCfg?.()
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const m = levelsMeta[lvKind]?.[String(lvKey)]
    const base = lvKind === 'chemistry' ? (ELEMENT_FLAVOR[lvKey] ?? '') : ''
    setLvDraft({ desc: m?.desc ?? base, icon: m?.icon ?? '' })
  }, [lvKind, lvKey, levelsMeta])

  const list = tab === 'item' ? items : jobs
  const filtered = useMemo(
    () =>
      list.filter((x) => {
        if (!query) return true
        const n = (x as { name: string }).name
        return n.includes(query) || x.id.includes(query)
      }),
    [list, query]
  )

  const selected = list.find((x) => x.id === selId)

  function loadLevelMeta(): void {
    const key = String(lvKey)
    const m = levelsMeta[lvKind]?.[key]
    setLvDraft({ desc: m?.desc ?? '', icon: m?.icon ?? '' })
  }

  function pick(id: string): void {
    setSelId(id)
    const cur = list.find((x) => x.id === id)
    setDraft(cur ? ({ ...cur } as Record<string, unknown>) : null)
  }

  function setField(key: string, value: unknown): void {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
  }

  function save(): void {
    if (!draft) return
    const id = String(draft.id)
    if (tab === 'item') {
      setItems((arr) => arr.map((x) => (x.id === id ? (draft as unknown as Item) : x)))
    } else {
      setJobs((arr) => arr.map((x) => (x.id === id ? (draft as unknown as JobDef) : x)))
    }
    void persist([...items], [...jobs], tab, [draft])
  }

  async function persist(
    nextItems: Item[],
    nextJobs: JobDef[],
    which: Tab,
    updated: Array<Record<string, unknown>>
  ): Promise<void> {
    // 用 updated 覆盖对应数组中的条目，再保存
    const mergedItems = which === 'item'
      ? nextItems.map((it) => {
          const u = updated.find((d) => d.id === it.id)
          return u ? (u as unknown as Item) : it
        })
      : nextItems
    const mergedJobs = which === 'job'
      ? nextJobs.map((j) => {
          const u = updated.find((d) => d.id === j.id)
          return u ? (u as unknown as JobDef) : j
        })
      : nextJobs
    setItems(mergedItems)
    setJobs(mergedJobs)
    const r = await api()?.saveCatalog({
      items: mergedItems,
      jobs: mergedJobs,
      levels: levelsMeta,
      periodic,
      periodicSchemes: schemes,
      customEvents: events
    })
    if (r) {
      setToast(r.message)
      window.setTimeout(() => setToast(''), 2000)
    }
  }

  function addNew(): void {
    const id = 'custom-' + Date.now().toString(36)
    if (tab === 'item') {
      const it: Item = {
        id,
        icon: '🧩',
        name: '新物品',
        nameNormal: '新物品',
        category: 'meal',
        price: 10,
        desc: '简介',
        descNormal: '简介',
        effects: { satiety: 10 }
      }
      const next = [...items, it]
      setItems(next)
      void persist(next, jobs, 'item', [it as unknown as Record<string, unknown>])
      setSelId(id)
      setDraft(it as unknown as Record<string, unknown>)
    } else {
      const j: JobDef = {
        id,
        icon: '🧩',
        name: '新活动',
        nameNormal: '新活动',
        kind: 'work',
        minutes: 10,
        coin: 20,
        exp: 5,
        electron: 4,
        satiety: 2,
        mood: 0,
        level: 1,
        desc: '简介',
        descNormal: '简介'
      }
      const next = [...jobs, j]
      setJobs(next)
      void persist(items, next, 'job', [j as unknown as Record<string, unknown>])
      setSelId(id)
      setDraft(j as unknown as Record<string, unknown>)
    }
  }

  function remove(): void {
    if (!draft) return
    const id = String(draft.id)
    if (tab === 'item') {
      const next = items.filter((x) => x.id !== id)
      setItems(next)
      void persist(next, jobs, 'item', [])
    } else {
      const next = jobs.filter((x) => x.id !== id)
      setJobs(next)
      void persist(items, next, 'job', [])
    }
    setSelId('')
    setDraft(null)
  }

  function saveCatalogAll(patch: Record<string, unknown> = {}): void {
    void api()
      ?.saveCatalog({ items, jobs, levels: levelsMeta, periodic, periodicSchemes: schemes, customEvents: events, ...patch })
      .then((r) => {
        if (r) {
          setToast(r.message)
          window.setTimeout(() => setToast(''), 1800)
        }
      })
  }

  function setItemEffect(key: string, value: number): void {
    if (!draft) return
    const eff = { ...((draft.effects as Record<string, number> | undefined) ?? {}) }
    if (!value) delete eff[key]
    else eff[key] = value
    setDraft({ ...draft, effects: eff })
  }

  function patchEvent(index: number, patch: Partial<CustomEventDef>): void {
    setEvents((arr) => arr.map((e, i) => (i === index ? { ...e, ...patch } : e)))
  }

  function patchEffect(index: number, which: 'onResolve' | 'onTimeout', key: keyof EffectDelta, value: number): void {
    setEvents((arr) =>
      arr.map((e, i) => {
        if (i !== index) return e
        const eff: EffectDelta = { ...(e[which] ?? {}) }
        if (!value) delete eff[key]
        else eff[key] = value
        return { ...e, [which]: eff }
      })
    )
  }

  /** 批量选区：把当前选中的元素统一归到某个分区 */
  function assignSelected(zoneId: string): void {
    if (!pedSel.length) return
    const over = { ...(periodic.zoneOverrides ?? {}) }
    for (const z of pedSel) over[z] = zoneId
    setPeriodic({ ...periodic, zoneOverrides: over })
    setCustomDirty(true)
    setPedSel([])
  }

  /** 批量选区：用选中的元素新建一个分区 */
  function createZoneFromSelection(): void {
    if (!pedSel.length) return
    const name = newZoneName.trim() || '新选区'
    const id = 'zone-' + Date.now().toString(36)
    const over = { ...(periodic.zoneOverrides ?? {}) }
    for (const z of pedSel) over[z] = id
    setPeriodic({
      ...periodic,
      zoneOverrides: over,
      colors: { ...(periodic.colors ?? {}), [id]: newZoneColor },
      zoneNames: { ...(periodic.zoneNames ?? {}), [id]: name }
    })
    setNewZoneName('')
    setPedSel([])
    setCustomDirty(true)
    setToast(`已新建「${name}」（${pedSel.length} 个元素）`)
    window.setTimeout(() => setToast(''), 2000)
  }

  function saveScheme(): void {
    const name = schemeName.trim() || `方案 ${schemes.length + 1}`
    const item: SavedPeriodicScheme = {
      id: 'ps' + Date.now().toString(36),
      name,
      style: JSON.parse(JSON.stringify(periodic)) as PeriodicStyle,
      savedAt: Date.now()
    }
    const next = [...schemes, item]
    setSchemes(next)
    setSchemeName('')
    saveCatalogAll({ periodicSchemes: next })
  }

  function applyScheme(s: SavedPeriodicScheme): void {
    const style = JSON.parse(JSON.stringify(s.style)) as PeriodicStyle
    setPeriodic(style)
    setCustomDirty(false)
    saveCatalogAll({ periodic: style })
  }

  function deleteScheme(id: string): void {
    const next = schemes.filter((s) => s.id !== id)
    setSchemes(next)
    saveCatalogAll({ periodicSchemes: next })
  }

  function confirmRenameScheme(): void {
    const nm = renameSchemeText.trim()
    if (!nm || !renamingScheme) return
    const next = schemes.map((s) => (s.id === renamingScheme ? { ...s, name: nm } : s))
    setSchemes(next)
    setRenamingScheme('')
    saveCatalogAll({ periodicSchemes: next })
  }

  /** 右键：在鼠标位置弹一个小取色窗，改底色或文字色 */
  function openPicker(x: number, y: number, targets: number[], zoneKey: string): void {
    if (!targets.length && !zoneKey) return
    const kind = rightTarget
    let value = EMPTY_CELL_COLOR
    if (kind === 'text') {
      value = zoneKey
        ? periodic.textColors?.[zoneKey] ?? DEFAULT_CELL_TEXT
        : periodicCellText({ z: targets[0] }, periodic)
    } else if (zoneKey) {
      value = periodic.colors?.[zoneKey] ?? EMPTY_CELL_COLOR
    } else {
      value = periodicCellColor({ z: targets[0] }, periodic)
    }
    setPicker({ x, y, targets, zoneKey, kind, value })
  }

  function applyPickedColor(color: string): void {
    if (!picker) return
    setCustomDirty(true)
    const { zoneKey, targets, kind } = picker
    if (kind === 'text') {
      if (zoneKey) {
        setPeriodic({
          ...periodic,
          textColors: { ...(periodic.textColors ?? {}), [zoneKey]: color }
        })
      } else {
        const texts = { ...(periodic.cellTexts ?? {}) }
        for (const z of targets) texts[z] = color
        setPeriodic({ ...periodic, cellTexts: texts })
      }
    } else if (zoneKey) {
      setPeriodic({ ...periodic, colors: { ...(periodic.colors ?? {}), [zoneKey]: color } })
    } else {
      const cells = { ...(periodic.cellColors ?? {}) }
      for (const z of targets) cells[z] = color
      setPeriodic({ ...periodic, cellColors: cells })
    }
    setPicker({ ...picker, value: color })
  }

  function toastBrief(msg: string): void {
    setToast(msg)
    window.setTimeout(() => setToast(''), 1800)
  }

  /** 清除配色：有选中格子就清格子；否则清「归入分区」里选中的分区；都没有就提示 */
  function clearColors(): void {
    if (pedSel.length) {
      const cells = { ...(periodic.cellColors ?? {}) }
      const texts = { ...(periodic.cellTexts ?? {}) }
      for (const z of pedSel) {
        delete cells[z]
        delete texts[z]
      }
      setPeriodic({ ...periodic, cellColors: cells, cellTexts: texts })
      setCustomDirty(true)
      toastBrief(`已清除 ${pedSel.length} 个格子的配色`)
      return
    }
    if (pedKey) {
      const colors = { ...(periodic.colors ?? {}) }
      const texts = { ...(periodic.textColors ?? {}) }
      delete colors[pedKey]
      delete texts[pedKey]
      setPeriodic({ ...periodic, colors, textColors: texts })
      setCustomDirty(true)
      toastBrief(`已清除「${pedZoneRows.find((r) => r.id === pedKey)?.label ?? pedKey}」的配色`)
      return
    }
    toastBrief('还没有选择区域！')
  }

  const pedZoneRows = periodicZoneList(periodic)

  return (
    <div className="editor">
      <header className="editor-head">
        <div className="editor-title">编辑模式</div>
        <div className="editor-actions">
          <button className="mini" onClick={addNew}>
            ＋ 添加
          </button>
          <button className="mini" onClick={remove} disabled={!draft}>
            删除
          </button>
          <button className="mini" onClick={save} disabled={!draft}>
            保存
          </button>
          <button className="icon-btn" onClick={() => window.close()} title="关闭">
            ✕
          </button>
        </div>
      </header>

      <nav className="detail-tabs">
        {([
          ['item', '物品'],
          ['job', '活动'],
          ['level', '等级'],
          ['lyric', '歌词浮窗'],
          ['event', '突发事件'],
          ['ui', '界面']
        ] as const).map(([id, label]) => (
          <button
            key={id}
            className={'set-tab' + (tab === id ? ' on' : '')}
            onClick={() => {
              setTab(id)
              setSelId('')
              setDraft(null)
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="editor-body">
        <aside className="editor-list" style={tab === 'level' || tab === 'ui' || tab === 'lyric' || tab === 'event' ? { opacity: 0.35, pointerEvents: 'none' } : undefined}>
          <input
            className="text-input"
            placeholder="搜索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="list">
            {filtered.map((x) => (
              <button
                key={x.id}
                className={'row editor-row' + (selId === x.id ? ' on' : '')}
                onClick={() => pick(x.id)}
              >
                <span className="editor-row-icon">
                  <Icon value={(x as { icon?: string }).icon || '·'} />
                </span>
                <span className="editor-row-name">{(x as { name: string }).name}</span>
                <span className="editor-row-id">{x.id}</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="editor-form">
          {tab === 'ui' && (
            <>
              <div className="field">
                <span>底栏按钮</span>
                <select
                  className="text-input"
                  value={uiTab}
                  onChange={(e) => setUiTab(e.target.value)}
                >
                  <option value="feed">投喂</option>
                  <option value="panel">面板</option>
                  <option value="interact">互动</option>
                  <option value="shop">商店 / 试剂店</option>
                  <option value="photos">图库</option>
                  <option value="settings">设置</option>
                </select>
              </div>
              <div className="field">
                <span>当前图标</span>
                <div className="icon-picked">
                  <Icon value={tabIcons[uiTab]?.startsWith('sticker:') ? '🖼️' : tabIcons[uiTab]} className="icon-preview" />
                  <button className="mini" onClick={() => {
                    const next = { ...tabIcons }
                    delete next[uiTab]
                    setTabIcons(next)
                  }}>
                    清除
                  </button>
                  <button
                    className="mini"
                    onClick={() => {
                      void api()
                        ?.importIcon()
                        .then((v) => {
                          if (v) setTabIcons({ ...tabIcons, [uiTab]: v })
                        })
                    }}
                  >
                    导入图片
                  </button>
                </div>
              </div>
              <div className="tips">选一个表情包作为这个按钮的图标：</div>
              <div className="sticker-grid">
                {[
                  '1.0.png','2.0.png','3.0.png','4.0.png','5.0.png','6.0.png','7.0.png',
                  '8.0.png','9.0.png','10.02.png','11.2.png','16.0.png','20.0.png','23.1.png'
                ].map((name) => (
                  <button
                    key={name}
                    className={'sticker-cell' + (tabIcons[uiTab] === 'sticker:' + name ? ' on' : '')}
                    onClick={() => setTabIcons({ ...tabIcons, [uiTab]: 'sticker:' + name })}
                  >
                    <img src={petAsset('pet://stickers/' + encodeURIComponent(name))} alt={name} />
                  </button>
                ))}
              </div>
              <button
                className="mini wide"
                onClick={() => {
                  void api()?.setConfig({ tabIcons }).then(() => {
                    setToast('底栏图标已保存')
                    window.setTimeout(() => setToast(''), 1600)
                  })
                }}
              >
                保存底栏图标
              </button>
            </>
          )}
          {tab === 'lyric' && (
            <>
              <div className="field">
                <span>浮窗底色</span>
                <input
                  className="text-input"
                  value={lyric.lyricBg}
                  onChange={(e) => setLyric({ ...lyric, lyricBg: e.target.value })}
                />
              </div>
              <div className="field">
                <span>文字颜色</span>
                <input
                  type="color"
                  value={lyric.lyricColor}
                  onChange={(e) => setLyric({ ...lyric, lyricColor: e.target.value })}
                />
              </div>
              <div className="field">
                <span>描边颜色</span>
                <input
                  type="color"
                  value={lyric.lyricOutline}
                  onChange={(e) => setLyric({ ...lyric, lyricOutline: e.target.value })}
                />
              </div>
              <div className="field">
                <span>字号</span>
                <input
                  type="range"
                  min={14}
                  max={44}
                  step={1}
                  value={lyric.lyricSize}
                  onChange={(e) => setLyric({ ...lyric, lyricSize: Number(e.target.value) })}
                />
                <b className="set-value">{lyric.lyricSize}px</b>
              </div>
              <button
                className="mini wide"
                onClick={() => {
                  void api()?.setConfig(lyric).then(() => {
                    setToast('歌词样式已保存')
                    window.setTimeout(() => setToast(''), 1600)
                  })
                }}
              >
                保存歌词样式
              </button>
              <p className="tips">底色支持 rgba（半透明）；描边是文字外的深色光晕。</p>
            </>
          )}
          {tab === 'event' && (
            <>
              <h3 className="form-title">自定义突发事件</h3>
              <p className="tips">
                到点会冒气泡；点她一下算「处理成功」，按设定加减数值；超时没处理按「超时」结算。
                「平均间隔」单位是分钟，实际会在 0.5～1.5 倍之间随机；「持续」是提示停留的秒数。
                效果留空或 0 表示不变。
              </p>
              <button
                className="mini"
                onClick={() =>
                  setEvents((arr) => [
                    ...arr,
                    {
                      id: 'ev-' + Date.now().toString(36),
                      name: '新事件',
                      enabled: true,
                      everyMin: 30,
                      durationSec: 20,
                      text: '（东张西望）好像有什么事发生了…',
                      onResolve: { mood: 5, bond: 1 },
                      onTimeout: { mood: -5 }
                    }
                  ])
                }
              >
                ＋ 新增事件
              </button>

              {events.map((ev, i) => (
                <div className="ev-card" key={ev.id}>
                  <div className="field">
                    <span>名称</span>
                    <input
                      className="text-input"
                      value={ev.name}
                      onChange={(e) => patchEvent(i, { name: e.target.value })}
                    />
                    <label className="ev-inline">
                      <input
                        type="checkbox"
                        checked={ev.enabled !== false}
                        onChange={(e) => patchEvent(i, { enabled: e.target.checked })}
                      />
                      启用
                    </label>
                  </div>
                  <div className="field ev-icon-row">
                    <span>图标</span>
                    <span className="ev-icon-preview">
                      <Icon value={ev.icon || '❗'} />
                    </span>
                    <button
                      className="mini"
                      onClick={() =>
                        void api()
                          ?.importIcon()
                          .then((v) => {
                            if (v) patchEvent(i, { icon: v })
                          })
                      }
                    >
                      导入图片
                    </button>
                    <button className="mini" onClick={() => patchEvent(i, { icon: '' })}>
                      清除
                    </button>
                  </div>
                  <div className="ev-emoji-grid">
                    {EMOJI_PRESETS.map((em) => (
                      <button
                        key={em}
                        className={'ev-emoji' + (ev.icon === em ? ' on' : '')}
                        onClick={() => patchEvent(i, { icon: em })}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <div className="field">
                    <span>平均间隔（分钟）</span>
                    <input
                      className="text-input"
                      type="number"
                      min={1}
                      value={ev.everyMin}
                      onChange={(e) => patchEvent(i, { everyMin: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field">
                    <span>持续（秒）</span>
                    <input
                      className="text-input"
                      type="number"
                      min={5}
                      value={ev.durationSec}
                      onChange={(e) => patchEvent(i, { durationSec: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field">
                    <span>出现时气泡</span>
                    <input
                      className="text-input"
                      value={ev.text}
                      onChange={(e) => patchEvent(i, { text: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <span>处理成功气泡</span>
                    <input
                      className="text-input"
                      value={ev.resolveText ?? ''}
                      onChange={(e) => patchEvent(i, { resolveText: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <span>超时气泡</span>
                    <input
                      className="text-input"
                      value={ev.timeoutText ?? ''}
                      onChange={(e) => patchEvent(i, { timeoutText: e.target.value })}
                    />
                  </div>
                  <div className="field ev-effects">
                    <span>成功加成</span>
                    {(
                      [
                        ['mood', '心情'],
                        ['bond', '好感度'],
                        ['electron', '电子'],
                        ['satiety', '饱食'],
                        ['oxidation', '氧化']
                      ] as const
                    ).map(([k, label]) => (
                      <input
                        key={k}
                        className="text-input ev-num"
                        type="number"
                        title={label}
                        placeholder={label}
                        value={ev.onResolve?.[k] ?? ''}
                        onChange={(e) => patchEffect(i, 'onResolve', k, Number(e.target.value))}
                      />
                    ))}
                  </div>
                  <div className="field ev-effects">
                    <span>超时惩罚</span>
                    {(
                      [
                        ['mood', '心情'],
                        ['bond', '好感度'],
                        ['electron', '电子'],
                        ['satiety', '饱食'],
                        ['oxidation', '氧化']
                      ] as const
                    ).map(([k, label]) => (
                      <input
                        key={k}
                        className="text-input ev-num"
                        type="number"
                        title={label}
                        placeholder={label}
                        value={ev.onTimeout?.[k] ?? ''}
                        onChange={(e) => patchEffect(i, 'onTimeout', k, Number(e.target.value))}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="mini"
                      onClick={() => {
                        void api()
                          ?.previewEvent(ev.id)
                          .then((r) => {
                            setToast(r?.ok ? '已触发：' + ev.name : r?.error || '触发失败')
                            window.setTimeout(() => setToast(''), 2000)
                          })
                      }}
                    >
                      预览触发
                    </button>
                    <button className="mini" onClick={() => setEvents((arr) => arr.filter((_, j) => j !== i))}>
                      删除这个事件
                    </button>
                  </div>
                </div>
              ))}

              <button className="mini wide" onClick={() => saveCatalogAll()}>
                保存突发事件
              </button>
            </>
          )}

          {tab === 'level' && (
            <>
              <div className="field">
                <span>文本类型</span>
                <select
                  className="text-input"
                  value={lvKind}
                  onChange={(e) => setLvKind(e.target.value as 'chemistry' | 'normal')}
                >
                  <option value="chemistry">化学（1~{LEVEL_CAP_CHEM}）</option>
                  <option value="normal">普通（1~{LEVEL_CAP_NORMAL}）</option>
                </select>
              </div>
              <div className="field">
                <span>等级</span>
                <input
                  className="text-input"
                  type="number"
                  min={1}
                  max={lvKind === 'chemistry' ? LEVEL_CAP_CHEM : LEVEL_CAP_NORMAL}
                  value={lvKey}
                  onChange={(e) => setLvKey(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <span>提示</span>
                <span className="muted">
                  {lvKind === 'chemistry'
                    ? (lvKey > MAX_LEVEL ? 'Og · ' : '') + elementName(((lvKey - 1) % MAX_LEVEL) + 1)
                    : 'Lv.' + lvKey}
                </span>
              </div>
              <div className="field">
                <span>描述</span>
                <input
                  className="text-input"
                  value={lvDraft.desc}
                  placeholder="这一级解锁时显示的一句话"
                  onChange={(e) => setLvDraft({ ...lvDraft, desc: e.target.value })}
                />
              </div>
              <div className="field">
                <span>图标</span>
                <div className="icon-picked">
                  <Icon value={lvDraft.icon} className="icon-preview" />
                  <button
                    className="mini"
                    onClick={() => {
                      void api()
                        ?.importIcon()
                        .then((v) => {
                          if (v) setLvDraft({ ...lvDraft, icon: v })
                        })
                    }}
                  >
                    导入图片
                  </button>
                </div>
              </div>
              <div className="icon-grid">
                {EMOJI_PRESETS.map((e) => (
                  <button
                    key={e}
                    className="emoji-cell"
                    onClick={() => setLvDraft({ ...lvDraft, icon: e })}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <button
                className="mini wide"
                onClick={() => {
                  const key = String(lvKey)
                  const next: CatalogLevels = {
                    ...levelsMeta,
                    [lvKind]: { ...(levelsMeta[lvKind] ?? {}), [key]: { ...lvDraft } }
                  }
                  setLevelsMeta(next)
                  void api()
                    ?.saveCatalog({ items, jobs, levels: next, periodic, periodicSchemes: schemes })
                    .then((r) => {
                    if (r) {
                      setToast(r.message)
                      window.setTimeout(() => setToast(''), 1800)
                    }
                  })
                }}
              >
                保存这一级的描述
              </button>
              <p className="tips">等级描述会显示在「详细 → 等级预览」里；化学等级还能用元素名做提示。</p>

              {lvKind === 'chemistry' && (
                <>
              <div className="section-title">周期表配色</div>
              <div className="field">
                <span>配色</span>
                <select
                  className="text-input"
                  value={
                    customDirty
                      ? '__custom'
                      : PERIODIC_PRESETS.find(
                          (ps) =>
                            ps.scheme === periodic.scheme &&
                            JSON.stringify(ps.colors) === JSON.stringify(periodic.colors ?? {})
                        )?.id ?? '__custom'
                  }
                  onChange={(ev) => {
                    const v = ev.target.value
                    if (v === '__custom') return
                    const preset = PERIODIC_PRESETS.find((x) => x.id === v)
                    if (preset) {
                      setPeriodic({
                        scheme: preset.scheme,
                        colors: { ...preset.colors },
                        cellColors: {},
                        zoneOverrides: {},
                        zoneNames: {},
                        bg: periodic.bg
                      })
                      setCustomDirty(false)
                    }
                  }}
                >
                  <option value="__custom">自定义{ customDirty ? '（未保存）' : ''}</option>
                  {PERIODIC_PRESETS.map((ps) => (
                    <option key={ps.id} value={ps.id}>
                      {ps.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="tips">按分区改色会同时改掉整个区；单格改色只影响一个元素。改完会变成「自定义」，另存命名后才会保留。</p>

              <div className="ped-mode">
                <label className="ped-toggle">
                  <input
                    type="checkbox"
                    checked={pedZoneMode}
                    onChange={(ev) => setPedZoneMode(ev.target.checked)}
                  />
                  按分区改色（右键改整个分区）
                </label>
                <label className="ped-toggle">
                  右键改：
                  <select
                    className="text-input ped-small"
                    value={rightTarget}
                    onChange={(ev) => setRightTarget(ev.target.value as 'bg' | 'text')}
                  >
                    <option value="bg">底色</option>
                    <option value="text">文字色</option>
                  </select>
                </label>
                <span className="tips">左键点格子选中，Ctrl / Cmd + 左键多选；右键弹出取色窗口。</span>
              </div>

              <div className="ped-batch">
                <span className="ped-batch-count">
                  {pedSel.length === 0
                    ? '已选 0 个'
                    : `已选 ${pedSel.length} 个：${pedSel
                        .slice(0, 6)
                        .map((z) => elementName(z))
                        .join('、')}${pedSel.length > 6 ? '…' : ''}`}
                </span>
                <select
                  className="text-input ped-small"
                  value={pedKey}
                  onChange={(ev) => {
                    const v = ev.target.value
                    setPedKey(v)
                    if (v && pedSel.length) assignSelected(v)
                  }}
                >
                  <option value="">归入分区…</option>
                  {pedZoneRows.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
                <input
                  className="text-input ped-name"
                  placeholder="新选区名字"
                  value={newZoneName}
                  onChange={(ev) => setNewZoneName(ev.target.value)}
                />
                <input
                  type="color"
                  value={newZoneColor}
                  onChange={(ev) => setNewZoneColor(ev.target.value)}
                />
                <button className="mini" disabled={!pedSel.length} onClick={createZoneFromSelection}>
                  新建选区并归入
                </button>
                <button className="mini" onClick={clearColors}>
                  清除配色
                </button>
                <button className="mini" onClick={() => setPedSel([])}>
                  清空选择
                </button>
              </div>

              <div className="periodic-editor" style={{ background: periodic.bg ?? '#0e1420' }}>
                {ELEMENTS.map((el) => {
                  const [row, col] = ELEMENT_GRID_POS[el.z - 1] ?? [1, 1]
                  const key = periodicKeyOf(el, periodic)
                  const colorFor = periodicCellColor(el, periodic)
                  const selected = pedSel.includes(el.z)
                  return (
                    <div
                      key={el.z}
                      className={'ped-cell' + (selected ? ' on' : '')}
                      style={{
                        gridRow: row,
                        gridColumn: col,
                        background: colorFor,
                        color: periodicCellText(el, periodic)
                      }}
                      title={el.z + ' ' + elementName(el.z) + ' · ' + key}
                      onClick={(ev) => {
                        if (ev.ctrlKey || ev.metaKey) {
                          setPedSel((prev) =>
                            prev.includes(el.z) ? prev.filter((z) => z !== el.z) : [...prev, el.z]
                          )
                          return
                        }
                        setPedSel([el.z])
                        setLvKind('chemistry')
                        setLvKey(el.z)
                      }}
                      onContextMenu={(ev) => {
                        ev.preventDefault()
                        openPicker(
                          ev.clientX,
                          ev.clientY,
                          pedSel.includes(el.z) ? pedSel : [el.z],
                          pedZoneMode ? key : ''
                        )
                      }}
                    >
                      <span className="ped-z">{el.z}</span>
                      <span className="ped-sym">{el.symbol}</span>
                    </div>
                  )
                })}
              </div>

              {picker && (
                <div
                  className="ped-picker"
                  style={{
                    left: Math.min(picker.x, Math.max(8, window.innerWidth - 250)),
                    top: Math.min(picker.y, Math.max(8, window.innerHeight - 190))
                  }}
                  onContextMenu={(ev) => ev.preventDefault()}
                >
                  <div className="ped-picker-title">
                    改{picker.kind === 'text' ? '文字色' : '底色'} ·{' '}
                    {picker.zoneKey ? '整个分区' : `${picker.targets.length} 个元素`}
                  </div>
                  <input
                    type="color"
                    className="ped-picker-input"
                    value={picker.value}
                    onChange={(ev) => applyPickedColor(ev.target.value)}
                  />
                  <div className="ped-picker-swatches">
                    {[
                      '#e8352b',
                      '#f6d64b',
                      '#8bd24b',
                      '#8fe0ea',
                      '#f3b9e7',
                      '#8b98ad',
                      '#1f2937',
                      '#ffffff'
                    ].map((c) => (
                      <button
                        key={c}
                        className="ped-swatch"
                        style={{ background: c }}
                        title={c}
                        onClick={() => applyPickedColor(c)}
                      />
                    ))}
                  </div>
                  <button className="mini" onClick={() => setPicker(null)}>
                    关闭
                  </button>
                </div>
              )}

              <p className="tips">
                清除配色：有选中格子就清选中那几个；没选中就清「归入分区」里选中的那个分区（清完是蓝灰底 + 黑字）。
              </p>

              <div className="periodic-colors">
                {pedZoneRows.map((row) => (
                  <label key={row.id} className="color-row">
                    <input
                      type="color"
                      value={row.color}
                      onChange={(e) => {
                        setPeriodic({
                          ...periodic,
                          colors: { ...(periodic.colors ?? {}), [row.id]: e.target.value }
                        })
                        setCustomDirty(true)
                      }}
                    />
                    <span>
                      {row.label}（{row.count}）
                    </span>
                    {!['s', 'p', 'd', 'ds', 'f'].includes(row.id) &&
                      !Object.keys(ELEMENT_CATEGORY_LABEL).includes(row.id) && (
                        <input
                          className="text-input ped-name"
                          value={periodic.zoneNames?.[row.id] ?? ''}
                          placeholder="分区名"
                          onChange={(e) => {
                            setPeriodic({
                              ...periodic,
                              zoneNames: { ...(periodic.zoneNames ?? {}), [row.id]: e.target.value }
                            })
                            setCustomDirty(true)
                          }}
                        />
                      )}
                  </label>
                ))}
              </div>

              <div className="field">
                <span>底图背景</span>
                <input
                  type="color"
                  value={periodic.bg ?? '#0e1420'}
                  onChange={(e) => {
                    setPeriodic({ ...periodic, bg: e.target.value })
                    setCustomDirty(true)
                  }}
                />
              </div>

                </>
              )}

              {lvKind === 'chemistry' && (
                <>
              <div className="section-title">我的配色方案</div>
              <div className="field">
                <span>方案名</span>
                <input
                  className="text-input"
                  placeholder="例如：我的五大分区 / 实验色"
                  value={schemeName}
                  onChange={(e) => setSchemeName(e.target.value)}
                />
                <button className="mini" onClick={saveScheme}>
                  存为新方案
                </button>
              </div>
              {schemes.length === 0 && (
                <p className="tips">还没有保存过方案。调好颜色后起个名字，点「存为新方案」即可保存整套配色。</p>
              )}
              <div className="periodic-colors">
                {schemes.map((s) => (
                  <div key={s.id} className="color-row">
                    <button className="mini" onClick={() => applyScheme(s)}>
                      应用
                    </button>
                    <span>{s.name}</span>
                    <button
                      className="mini"
                      onClick={() => {
                        setRenamingScheme(s.id)
                        setRenameSchemeText(s.name)
                      }}
                    >
                      重命名
                    </button>
                    <button className="mini" onClick={() => deleteScheme(s.id)}>
                      删除
                    </button>
                  </div>
                ))}
              </div>
              {renamingScheme && (
                <div className="field">
                  <span>新名字</span>
                  <input
                    className="text-input"
                    value={renameSchemeText}
                    onChange={(e) => setRenameSchemeText(e.target.value)}
                  />
                  <button className="mini" onClick={confirmRenameScheme}>
                    确定
                  </button>
                  <button className="mini" onClick={() => setRenamingScheme('')}>
                    取消
                  </button>
                </div>
              )}

              <button
                className="mini wide"
                onClick={() => saveCatalogAll()}
              >
                保存当前配色
              </button>
                </>
              )}
            </>
          )}
          {tab !== 'level' && !draft && <div className="empty">从左边选一个条目开始编辑</div>}
          {draft && (
            <>
              <div className="field">
                <span>图标</span>
                <div className="icon-picked">
                  <Icon value={String(draft.icon ?? '')} className="icon-preview" />
                  <button
                    className="mini"
                    onClick={() => {
                      void api()
                        ?.importIcon()
                        .then((v) => {
                          if (v) setField('icon', v)
                        })
                    }}
                  >
                    导入图片
                  </button>
                </div>
              </div>
              <div className="icon-grid">
                {EMOJI_PRESETS.map((e) => (
                  <button key={e} className="emoji-cell" onClick={() => setField('icon', e)}>
                    {e}
                  </button>
                ))}
              </div>
              <div className="field">
                <span>化学风格名</span>
                <input
                  className="text-input"
                  value={String(draft.name ?? '')}
                  onChange={(e) => setField('name', e.target.value)}
                />
              </div>
              <div className="field">
                <span>普通风格名</span>
                <input
                  className="text-input"
                  placeholder={NORMAL_ITEM_NAMES[String(draft.id)] ?? '留空则用化学名'}
                  value={String(draft.nameNormal ?? '')}
                  onChange={(e) => setField('nameNormal', e.target.value)}
                />
                <button
                  className="mini"
                  onClick={() => setField('nameNormal', NORMAL_ITEM_NAMES[String(draft.id)] ?? String(draft.name ?? ''))}
                >
                  用普通名填充
                </button>
              </div>
              <div className="field">
                <span>化学简介</span>
                <input
                  className="text-input"
                  value={String(draft.desc ?? '')}
                  onChange={(e) => setField('desc', e.target.value)}
                />
              </div>
              <div className="field">
                <span>普通简介</span>
                <input
                  className="text-input"
                  value={String(draft.descNormal ?? '')}
                  onChange={(e) => setField('descNormal', e.target.value)}
                />
              </div>

              {tab === 'item' && (
                <>
                  <div className="field">
                    <span>价格</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.price ?? 0)}
                      onChange={(e) => setField('price', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>分类</span>
                    <select
                      className="text-input"
                      value={String(draft.category ?? 'meal')}
                      onChange={(e) => setField('category', e.target.value)}
                    >
                      {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <span>经验</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.exp ?? 0)}
                      onChange={(e) => setField('exp', Number(e.target.value) || undefined)}
                    />
                  </div>
                  <div className="section-title">使用加成</div>
                  <div className="field ev-effects">
                    {(
                      [
                        ['satiety', '饱食'],
                        ['paraffin', '石蜡油'],
                        ['electron', '电子'],
                        ['mood', '心情'],
                        ['oxidation', '氧化'],
                        ['bond', '好感度']
                      ] as const
                    ).map(([k, label]) => (
                      <input
                        key={k}
                        className="text-input ev-num"
                        type="number"
                        title={label}
                        placeholder={label}
                        value={(draft.effects as Record<string, number> | undefined)?.[k] ?? ''}
                        onChange={(e) => setItemEffect(k, Number(e.target.value))}
                      />
                    ))}
                  </div>
                  <p className="tips">
                    正数是加成、负数是消耗（比如药品让氧化 -25）；留空表示这一项不变。
                  </p>
                </>
              )}

              {tab === 'job' && (
                <>
                  <div className="field">
                    <span>类别</span>
                    <select
                      className="text-input"
                      value={String(draft.kind ?? 'work')}
                      onChange={(e) => setField('kind', e.target.value)}
                    >
                      <option value="work">工作</option>
                      <option value="study">学习</option>
                      <option value="play">玩耍</option>
                    </select>
                  </div>
                  <div className="field">
                    <span>解锁等级</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.level ?? 1)}
                      onChange={(e) => setField('level', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>时长（分钟）</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.minutes ?? 10)}
                      onChange={(e) => setField('minutes', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>金币</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.coin ?? 0)}
                      onChange={(e) => setField('coin', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>经验</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.exp ?? 0)}
                      onChange={(e) => setField('exp', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>饱食消耗</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.satiety ?? 0)}
                      onChange={(e) => setField('satiety', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>电子消耗</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.electron ?? 0)}
                      onChange={(e) => setField('electron', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>心情</span>
                    <input
                      className="text-input"
                      type="number"
                      value={Number(draft.mood ?? 0)}
                      onChange={(e) => setField('mood', Number(e.target.value))}
                    />
                  </div>
                </>
              )}

              <p className="tips">保存后主进程立即生效；重新打开面板即可看到新名字。</p>
            </>
          )}
        </section>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
