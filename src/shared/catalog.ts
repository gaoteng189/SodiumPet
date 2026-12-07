import { ITEMS, JOBS, boostItemEffects, type Item, type JobDef } from './petState'
import { DEFAULT_PERIODIC_STYLE, type PeriodicStyle } from './elements'

export interface LevelMeta {
  desc?: string
  icon?: string
}

export interface CatalogLevels {
  chemistry?: Record<string, LevelMeta>
  normal?: Record<string, LevelMeta>
}

/** 用户自己存下来的整套周期表配色（含自定义选区 / 单格覆盖 / 底色） */
export interface SavedPeriodicScheme {
  id: string
  name: string
  style: PeriodicStyle
  savedAt?: number
}

/** 数值增量：正数加成、负数惩罚 */
export interface EffectDelta {
  mood?: number
  bond?: number
  electron?: number
  satiety?: number
  oxidation?: number
  paraffin?: number
}

/** 用户自定义的突发事件 */
export interface CustomEventDef {
  id: string
  name: string
  /** emoji 或 img:icons/xxx.png */
  icon?: string
  enabled: boolean
  /** 平均间隔（分钟），实际会在这个值附近随机浮动 */
  everyMin: number
  /** 提示持续多少秒 */
  durationSec: number
  /** 出现时的气泡文字 */
  text: string
  /** 点掉之后的气泡文字 */
  resolveText?: string
  /** 超时没处理的气泡文字 */
  timeoutText?: string
  /** 处理成功的数值变化 */
  onResolve?: EffectDelta
  /** 超时未处理的数值变化 */
  onTimeout?: EffectDelta
}

export interface CatalogData {
  items?: Item[]
  jobs?: JobDef[]
  levels?: CatalogLevels
  periodic?: PeriodicStyle
  periodicSchemes?: SavedPeriodicScheme[]
  customEvents?: CustomEventDef[]
}

let CURRENT_LEVELS: CatalogLevels = {}
let CURRENT_PERIODIC: PeriodicStyle = { ...DEFAULT_PERIODIC_STYLE }
let CURRENT_SCHEMES: SavedPeriodicScheme[] = []
let CURRENT_EVENTS: CustomEventDef[] = []

export function getCustomEvents(): CustomEventDef[] {
  return CURRENT_EVENTS
}

export function getPeriodicStyle(): PeriodicStyle {
  return CURRENT_PERIODIC
}

export function getPeriodicSchemes(): SavedPeriodicScheme[] {
  return CURRENT_SCHEMES
}

export function getCatalogLevels(): CatalogLevels {
  return CURRENT_LEVELS
}

/** 用编辑过的数据整体替换内置目录（主进程与渲染进程各自调用一次） */
export function applyCatalog(data: CatalogData | null | undefined): boolean {
  if (!data) return false
  let changed = false
  if (data.levels) CURRENT_LEVELS = data.levels
  if (data.periodic) CURRENT_PERIODIC = data.periodic
  if (Array.isArray(data.periodicSchemes)) CURRENT_SCHEMES = data.periodicSchemes
  if (Array.isArray(data.customEvents)) CURRENT_EVENTS = data.customEvents
  if (Array.isArray(data.items) && data.items.length > 0) {
    ITEMS.length = 0
    for (const it of data.items) ITEMS.push(it)
    boostItemEffects(ITEMS)
    changed = true
  }
  if (Array.isArray(data.jobs) && data.jobs.length > 0) {
    JOBS.length = 0
    for (const j of data.jobs) JOBS.push(j)
    changed = true
  }
  return changed
}

export function snapshotCatalog(): CatalogData {
  return {
    items: JSON.parse(JSON.stringify(ITEMS)),
    jobs: JSON.parse(JSON.stringify(JOBS)),
    levels: JSON.parse(JSON.stringify(CURRENT_LEVELS)),
    periodic: JSON.parse(JSON.stringify(CURRENT_PERIODIC)),
    periodicSchemes: JSON.parse(JSON.stringify(CURRENT_SCHEMES)),
    customEvents: JSON.parse(JSON.stringify(CURRENT_EVENTS))
  }
}
