/** 小钠的状态模型：主进程与面板共用 */

export type StatKey = 'satiety' | 'paraffin' | 'electron' | 'mood' | 'oxidation' | 'bond'

export interface Stats {
  satiety: number
  paraffin: number
  electron: number
  mood: number
  oxidation: number
  bond: number
}

export interface Job {
  id: string
  name: string
  kind: 'work' | 'study' | 'play'
  startAt: number
  mood: number
  endAt: number
  coin: number
  electron: number
  satiety: number
  exp: number
  mult?: number
}

export interface PetSave {
  version: number
  name: string
  createdAt: number
  lastTick: number
  stats: Stats
  money: number
  exp: number
  job: Job | null
  sleeping: boolean
  dailyGiftDay: string
  accidentForgiven: boolean
  inventory: Record<string, number>
  cooldowns: Record<string, number>
  jobsDone: number
  /** 使用/任务次数统计，key 形如 use:bread / job:wash */
  counters: Record<string, number>
  /** 旧存档统计修复标记（一次性把购买次数补齐到使用次数） */
  countersFixed?: boolean
  /** 累计在线时长（毫秒） */
  playtimeMs: number
  /** 主人生日 MM-DD（每月只能改一次） */
  birthday: string
  /** 上次修改生日的时间戳 */
  birthdaySetAt: number
  /** 已解锁成就：id -> 解锁时间戳 */
  achievements: Record<string, number>
  /** 活动日志（最近的在前，最多 60 条） */
  log: string[]
  /** 预设对话轮换：cycleAt 到期刷新，used 表示已选过 */
  presets?: { cycleAt: number; ids: string[]; used: string[]; flavor: string }
}

export const SAVE_VERSION = 2

export const DECAY_PER_MIN = {
  satiety: 0.22,
  paraffin: 0.3,
  electron: 0.25,
  mood: 0.12,
  oxidation: 0.15,
  /** 好感度也会缓慢下降，需要互动维持 */
  bond: 0.05
}

export const STAT_META: Record<StatKey, { label: string; color: string; hint: string }> = {
  satiety: { label: '饱食度', color: '#ffb84d', hint: '饿了会掉心情' },
  paraffin: { label: '石蜡油', color: '#7fd4a0', hint: '缺了会加速氧化' },
  electron: { label: '电子数', color: '#6aa8ff', hint: '低于 15 会变成 Na⁺ 眩晕态' },
  mood: { label: '心情', color: '#ff8fb1', hint: '影响表情和台词' },
  oxidation: { label: '氧化度', color: '#b06ad8', hint: '越高越暗，需要抛光' },
  bond: { label: '好感度', color: '#ff7ad9', hint: '会随时间缓慢下降，多互动会涨' }
}

export function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v))
}

/**
 * 状态条上限随等级增长：每到一个门槛 +10，门槛间隔逐级拉大。
 * 5,15,30,50,75,105,140,180,225,275 级分别 +10，最高 200。
 */
export const STAT_CAP_TIERS = [5, 15, 30, 50, 75, 105, 140, 180, 225, 275, 320]

export function statCapForLevel(level: number): number {
  return 100 + STAT_CAP_TIERS.filter((t) => level >= t).length * 10
}

/** 当前存档对应的状态上限（按等级算） */
export function statCap(save: PetSave): number {
  return statCapForLevel(levelOf(save.exp))
}

/** 按等级上限夹取 */
export function clampStat(v: number, save: PetSave, min = 0): number {
  return Math.max(min, Math.min(statCap(save), v))
}

export function createSave(now = Date.now()): PetSave {
  return {
    version: SAVE_VERSION,
    name: '小钠',
    createdAt: now,
    lastTick: now,
    stats: { satiety: 80, paraffin: 75, electron: 82, mood: 78, oxidation: 12, bond: 10 },
    money: 60,
    exp: 0,
    job: null,
    sleeping: false,
    dailyGiftDay: '',
    accidentForgiven: false,
    inventory: { riceball: 2, oil: 2 },
    cooldowns: {},
    jobsDone: 0,
    counters: {},
    playtimeMs: 0,
    birthday: '',
    birthdaySetAt: 0,
    achievements: {},
    log: []
  }
}

// ---------------------------------------------------------------- 商品

export type ItemCategory = 'meal' | 'drink' | 'drug' | 'gear' | 'book' | 'gift'

export interface Item {
  id: string
  /** 列表前的 emoji 图标 */
  icon?: string
  name: string
  /** 普通桌宠风格的名字（导入角色 / 普通文本模式用） */
  nameNormal?: string
  category: ItemCategory
  price: number
  desc: string
  effects: Partial<Stats>
  /** 教材类：使用后直接加经验；其它物品按价格折算少量经验 */
  exp?: number
  /** 普通桌宠风格的简介（导入角色用） */
  descNormal?: string
  /** 小钠喜欢的：效果 +20% */
  liked?: boolean
}

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  meal: '固体试剂',
  drink: '液体试剂',
  drug: '纯化耗材',
  gear: '实验器材',
  book: '教材',
  gift: '纪念样本'
}

export const ITEMS: Item[] = [
  // 固体试剂
  { id: 'bread', icon: '🍞', name: '葡萄糖晶体', category: 'meal', price: 8, desc: 'C₆H₁₂O₆，最基础的能量来源', effects: { satiety: 25 }, descNormal: '松软的吐司，配热牛奶刚好', },
  { id: 'riceball', icon: '🍙', name: '淀粉颗粒', category: 'meal', price: 12, desc: '(C₆H₁₀O₅)ₙ，两口一个', effects: { satiety: 40 }, descNormal: '捏得圆圆的白米饭团，里面有一点梅干', },
  { id: 'bento', icon: '🍱', name: '标准营养膏', category: 'meal', price: 25, desc: '含微量元素，配方保密的', effects: { satiety: 60, mood: 5 }, descNormal: '营养均衡的便当，热一热再吃', },
  { id: 'noodle', icon: '🍜', name: '速食培养基', category: 'meal', price: 15, desc: '香是香，成分表别看', effects: { satiety: 35, mood: -3 }, descNormal: '三分钟就能吃，汤要喝完', },
  { id: 'cake', icon: '🍰', name: '蔗糖结晶', category: 'meal', price: 40, desc: 'C₁₂H₂₂O₁₁，甜的东西最好了', effects: { satiety: 30, mood: 25 }, liked: true, descNormal: '甜的，咬一口就开心', },
  { id: 'chicken', icon: '🍗', name: '蛋白水解液', category: 'meal', price: 45, desc: '氨基酸全谱，快乐源泉', effects: { satiety: 50, mood: 15 }, descNormal: '热量炸弹，但真的太香了', },
  { id: 'soda', icon: '🥤', name: '小苏打（NaHCO₃）', category: 'meal', price: 10, desc: '蒸馒头用的，也能中和胃酸', effects: { satiety: 15, mood: 5 }, descNormal: '苏打饼干，有点咸，掉渣', },
  { id: 'chalcanthite', icon: '💎', name: '胆矾晶体', category: 'meal', price: 30, desc: 'CuSO₄·5H₂O，蓝得很漂亮，但不能吃', effects: { satiety: 20, mood: 10 }, descNormal: 'Q 弹的蓝莓味果冻', },
  { id: 'salt', icon: '🧂', name: '食盐（NaCl）', category: 'meal', price: 5, desc: '和小氯一起形成的离子化合物', effects: { satiety: 10, mood: 2 }, descNormal: '海盐饼干，咸香脆', },

  // 液体试剂
  { id: 'oil', icon: '🛢️', name: '石蜡油', category: 'drink', price: 6, desc: '日常保养，必须喝', effects: { paraffin: 30 }, liked: true, descNormal: '每天必备的营养饮料，喝了才有精神', },
  { id: 'oil_plus', icon: '⚗️', name: '高纯石蜡油', category: 'drink', price: 18, desc: '色谱级，一瓶顶两瓶', effects: { paraffin: 60, oxidation: -5 }, descNormal: '效果更好的那一款，价格也贵', },
  { id: 'saline', icon: '🧴', name: '生理盐水', category: 'drink', price: 12, desc: '0.9% NaCl，补电子', effects: { electron: 20 }, descNormal: '运动后补充水分和电解质', },
  { id: 'coffee', icon: '☕', name: '咖啡因溶液', category: 'drink', price: 15, desc: '提神，但有点苦', effects: { electron: 30, mood: -5 }, descNormal: '苦，但提神', },
  { id: 'milktea', icon: '🧋', name: '乳浊液（三分糖）', category: 'drink', price: 22, desc: '稳定分散体系', effects: { electron: 15, mood: 12 }, liked: true, descNormal: '三分糖，珍珠加倍', },
  { id: 'sodapop', icon: '🥤', name: '小苏打汽水', category: 'drink', price: 14, desc: 'NaHCO₃ + 柠檬酸，冒泡', effects: { electron: 10, mood: 8 }, liked: true, descNormal: '咕嘟咕嘟，喝着很爽', },
  { id: 'fakeacid', icon: '🧊', name: '冰镇「浓硝酸」', category: 'drink', price: 25, desc: '吓死我了，是柠檬水', effects: { mood: 20, electron: 10 }, descNormal: '冰镇的柠檬水，酸得过瘾', },
  { id: 'alcohol', icon: '🍶', name: '75% 乙醇', category: 'drink', price: 20, desc: '消毒用的，别真的喝', effects: { electron: 8, oxidation: -8 }, descNormal: '据说喝了能精神一整天', },

  // 纯化耗材
  { id: 'sandpaper', icon: '🧽', name: '抛光砂纸', category: 'drug', price: 6, desc: '1200 目，擦掉氧化层', effects: { oxidation: -25 }, descNormal: '擦干净用的湿巾', },
  { id: 'vitc', icon: '💊', name: '抗坏血酸片', category: 'drug', price: 14, desc: '还原剂，聊胜于无', effects: { mood: 3, electron: 5 }, descNormal: '每日一片，补充维生素', },
  { id: 'ultrasonic', icon: '🫧', name: '超声波清洗', category: 'drug', price: 60, desc: '洗一次，焕然一新', effects: { oxidation: -50, mood: 20 }, descNormal: '泡个泡泡浴放松一下', },
  { id: 'filter', icon: '📄', name: '滤纸', category: 'drug', price: 5, desc: '一贴二低三靠', effects: { oxidation: -5 }, descNormal: '抽一张擦擦嘴', },
  { id: 'cuso4', icon: '🔷', name: '无水硫酸铜', category: 'drug', price: 18, desc: '白色，遇水变蓝——检测心情', effects: { mood: 5, bond: 2 }, descNormal: '摆着好看的小水晶球', },
  { id: 'litmus', icon: '🔖', name: '石蕊试纸', category: 'drug', price: 8, desc: '红酸蓝碱', effects: { mood: 3, bond: 1 }, descNormal: '记东西用的彩色便签', },

  // 实验器材
  { id: 'tube', icon: '🧪', name: '试管', category: 'gear', price: 12, desc: '最基础的反应容器', effects: { mood: 4, bond: 2 }, descNormal: '装着彩色液体的小试管', },
  { id: 'beaker', icon: '🥛', name: '烧杯（250 mL）', category: 'gear', price: 28, desc: '配溶液必备', effects: { mood: 5, bond: 3 }, descNormal: '每天喝水用的杯子', },
  { id: 'flask', icon: '🏺', name: '锥形瓶', category: 'gear', price: 35, desc: '滴定的时候晃起来很优雅', effects: { mood: 5, bond: 3 }, descNormal: '玻璃做的，插花刚好', },
  { id: 'cylinder', icon: '📏', name: '量筒（100 mL）', category: 'gear', price: 30, desc: '读数平视凹液面', effects: { mood: 4, bond: 3 }, descNormal: '量东西用的量杯', },
  { id: 'lamp', icon: '🔥', name: '酒精灯', category: 'gear', price: 22, desc: '用灯帽盖，不可以吹', effects: { mood: 5, bond: 2 }, descNormal: '暖光小台灯，晚上看书用', },
  { id: 'stand', icon: '🗄️', name: '铁架台', category: 'gear', price: 65, desc: '实验室的骨架', effects: { mood: 6, bond: 4 }, descNormal: '放小玩意儿的架子', },
  { id: 'condenser', icon: '🌀', name: '冷凝管', category: 'gear', price: 80, desc: '下进上出，别接反了', effects: { mood: 8, bond: 5 }, descNormal: '喝饮料用的吸管', },
  { id: 'crucible', icon: '🥣', name: '坩埚', category: 'gear', price: 45, desc: '耐高温，配坩埚钳', effects: { mood: 6, bond: 3 }, descNormal: '装小零食的小碗', },
  { id: 'funnel', icon: '⏳', name: '分液漏斗', category: 'gear', price: 55, desc: '下层从下口放，上层从上口倒', effects: { mood: 6, bond: 4 }, descNormal: '倒水不会洒的漏斗玩具', },

  // 教材
  { id: 'book1', icon: '📗', name: '人教版九年级上册', category: 'book', price: 30, desc: '物质构成、化学方程式、碳与燃烧', effects: {}, exp: 40, descNormal: '图画很多，适合闲翻', },
  { id: 'book2', icon: '📘', name: '高中必修第一册', category: 'book', price: 50, desc: '离子反应、氧化还原、钠铝铁铜', effects: {}, exp: 80, descNormal: '一个个短故事，读到停不下来', },
  { id: 'book3', icon: '📙', name: '选择性必修1·化学反应原理', category: 'book', price: 70, desc: '电化学、速率与平衡', effects: {}, exp: 120, descNormal: '什么都能查到', },
  { id: 'book4', icon: '📕', name: '选择性必修3·有机化学基础', category: 'book', price: 75, desc: '烃、卤代烃、醇醛酸酯', effects: {}, exp: 130, descNormal: '跟着主角去冒险', },
  { id: 'book5', icon: '📚', name: '基础有机化学（邢大本）', category: 'book', price: 120, desc: '厚得能当砝码，但真的管用', effects: {}, exp: 200, descNormal: '很厚很重，但真的有用', },
  { id: 'book6', icon: '📖', name: '无机化学（武大版）', category: 'book', price: 100, desc: '元素化学的通行证', effects: {}, exp: 160, descNormal: '公式和例题都在里面', },
  { id: 'book7', icon: '🧠', name: '化学竞赛教程', category: 'book', price: 150, desc: '做一套，少活十年', effects: {}, exp: 260, descNormal: '越做越上头的谜题书', },

  // 纪念样本
  { id: 'notebook', icon: '📓', name: '实验记录本', category: 'gift', price: 40, desc: '她喜欢在上面画画', effects: { mood: 10, bond: 3 }, descNormal: '记录每天的小事', },
  { id: 'bookmark', icon: '🍂', name: '叶脉书签', category: 'gift', price: 35, desc: 'NaOH 煮出来的，别碰手', effects: { mood: 8, bond: 3 }, descNormal: '叶子做的书签，压在书里', },
  { id: 'cucrystal', icon: '🟦', name: '硫酸铜晶体（养的）', category: 'gift', price: 60, desc: '蓝色，三天才长这么大', effects: { mood: 12, bond: 4 }, descNormal: '蓝色的小水晶摆件', },
  { id: 'chlorine', icon: '🧴', name: '玻封管（Cl₂）', category: 'gift', price: 80, desc: '离子键纪念品', effects: { mood: 15, bond: 5 }, descNormal: '通透的玻璃小瓶', },
  { id: 'cobaltglass', icon: '🟪', name: '蓝色钴玻璃', category: 'gift', price: 90, desc: '滤掉钠的黄光，才看得见钾的紫', effects: { mood: 12, bond: 6 }, descNormal: '阳光下会闪的蓝色玻璃球', },
  { id: 'benzene', icon: '💠', name: '六边形发夹', category: 'gift', price: 65, desc: '苯环形状，小碳同款', effects: { mood: 9, bond: 4 }, descNormal: '六边形的发夹，很衬她', },
  { id: 'copperwire', icon: '🧵', name: '铜导线', category: 'gift', price: 30, desc: '导电导热之王', effects: { mood: 6, bond: 3 }, descNormal: '手编的铜丝小环', },
  { id: 'pencil', icon: '✏️', name: '铅笔（石墨）', category: 'gift', price: 15, desc: '小铅的日常', effects: { mood: 5, bond: 2 }, descNormal: '2B 铅笔，写字画画都行', },
  { id: 'note', icon: '📝', name: '老师的批注', category: 'gift', price: 50, desc: '「此处配平有误」', effects: { mood: 7, bond: 4 }, descNormal: '「这次做得很好」', },
  { id: 'flamepin', icon: '🎇', name: '焰色反应标本', category: 'gift', price: 120, desc: '钠的黄色焰，装在小瓶里', effects: { mood: 20, bond: 8 }, descNormal: '橙色的小挂件，挂在包上' }
]

// 心情 / 精力类道具正向加成统一 ×1.5（写进数据，商店、背包、编辑器显示一致）
// 用 id 集合保证只放大一次：目录二次加载（applyCatalog）不会重复放大
const boostedItemIds = new Set<string>()

export function boostItemEffects(items: Item[]): void {
  for (const it of items) {
    if (!it || !it.id || boostedItemIds.has(it.id)) continue
    boostedItemIds.add(it.id)
    const eff = it.effects as Record<string, number> | undefined
    if (!eff) continue
    for (const k of ['mood', 'electron']) {
      const v = eff[k]
      if (typeof v === 'number' && v > 0) eff[k] = Math.round(v * 1.5)
    }
  }
}

boostItemEffects(ITEMS)

export function itemById(id: string): Item | undefined {
  return ITEMS.find((i) => i.id === id)
}

// ---------------------------------------------------------------- 工作

export interface JobDef {
  id: string
  icon?: string
  name: string
  nameNormal?: string
  kind: 'work' | 'study' | 'play'
  minutes: number
  mood: number
  coin: number
  exp: number
  electron: number
  satiety: number
  level: number
  desc?: string
  descNormal?: string
}

export const JOBS: JobDef[] = [
  // ---- 工作（赚钱）
  { id: 'wash', icon: '🧪', name: '洗试管', kind: 'work', minutes: 10, coin: 45, exp: 10, electron: 8, satiety: 4, mood: 0, level: 1, desc: '把试管刷到能挂住水珠，是基本功。', descNormal: '把碗洗到能照出人影', },
  { id: 'label', icon: '🏷️', name: '贴标签', kind: 'work', minutes: 10, coin: 55, exp: 12, electron: 8, satiety: 4, mood: 0, level: 3, desc: '试剂瓶标签贴歪了就重贴。', descNormal: '给东西贴上标签，方便找', },
  { id: 'tidy', icon: '🗄️', name: '整理试剂柜', kind: 'work', minutes: 20, coin: 110, exp: 22, electron: 14, satiety: 7, mood: 0, level: 6, desc: '按酸性、碱性、氧化剂分开摆。', descNormal: '把柜子收拾整齐', },
  { id: 'duty', icon: '🧹', name: '实验室值日', kind: 'work', minutes: 25, coin: 160, exp: 30, electron: 18, satiety: 9, mood: -2, level: 10, desc: '擦台面、倒废液桶、检查水龙头。', descNormal: '打扫房间', },
  { id: 'solution', icon: '⚗️', name: '配溶液（接单）', kind: 'work', minutes: 30, coin: 240, exp: 44, electron: 22, satiety: 11, mood: 0, level: 15, desc: '按单子配浓度，误差要小于 0.1。', descNormal: '照着单子调饮料', },
  { id: 'distill', icon: '💧', name: '蒸馏水代灌', kind: 'work', minutes: 35, coin: 330, exp: 60, electron: 26, satiety: 13, mood: -2, level: 21, desc: '一桶一桶灌，手都酸了。', descNormal: '烧一壶开水', },
  { id: 'waste', icon: '🪣', name: '收废液', kind: 'work', minutes: 40, coin: 450, exp: 80, electron: 30, satiety: 15, mood: -4, level: 28, desc: '分类收集，别把强酸强碱混一起。', descNormal: '把垃圾都倒掉', },
  { id: 'soda', icon: '🥤', name: '自制汽水摆摊', kind: 'work', minutes: 45, coin: 600, exp: 105, electron: 34, satiety: 17, mood: 2, level: 36, desc: 'NaHCO₃ 加柠檬酸，气泡很足。', descNormal: '摆个小摊卖汽水', },
  { id: 'salt', icon: '🧂', name: '粗盐提纯（代工）', kind: 'work', minutes: 50, coin: 800, exp: 135, electron: 38, satiety: 19, mood: 0, level: 45, desc: '溶解、过滤、蒸发，一步都不能少。', descNormal: '做一道家常菜', },
  { id: 'oxygen', icon: '🫧', name: '制氧气卖', kind: 'work', minutes: 55, coin: 1050, exp: 170, electron: 42, satiety: 21, mood: 0, level: 55, desc: 'KMnO₄ 加热，收集满一瓶就换。', descNormal: '整理阳台上的花草', },
  { id: 'electro', icon: '⚡', name: '电解水', kind: 'work', minutes: 60, coin: 1350, exp: 210, electron: 48, satiety: 24, mood: -2, level: 66, desc: '阴阳两极冒气泡，氢氧二比一。', descNormal: '修一下漏水的水管', },
  { id: 'drawing', icon: '✏️', name: '代画装置图', kind: 'work', minutes: 65, coin: 1700, exp: 255, electron: 52, satiety: 26, mood: 0, level: 78, desc: '比例、标注、箭头，一个都不能错。', descNormal: '在纸上画点小涂鸦', },
  { id: 'flame', icon: '🎇', name: '焰色反应接单', kind: 'work', minutes: 70, coin: 2100, exp: 305, electron: 56, satiety: 28, mood: 0, level: 90, desc: '钠黄、钾紫（要隔着钴玻璃看）。', descNormal: '在街头表演个小节目', },
  { id: 'crystal', icon: '💎', name: '养晶体（三天）', kind: 'work', minutes: 80, coin: 2600, exp: 360, electron: 60, satiety: 32, mood: 4, level: 103, desc: '过饱和溶液慢慢长，得等三天。', descNormal: '养一盆多肉', },

  // ---- 学习（涨经验）
  { id: 'notes', icon: '📓', name: '抄笔记', kind: 'study', minutes: 15, coin: 0, exp: 30, electron: 6, satiety: 3, mood: 0, level: 1, desc: '工整一点，自己也能看懂。', descNormal: '把课堂笔记整理一遍', },
  { id: 'table', icon: '📋', name: '背元素周期表', kind: 'study', minutes: 15, coin: 0, exp: 40, electron: 6, satiety: 3, mood: 0, level: 3, desc: '前二十号，横着背竖着背。', descNormal: '背一会儿单词', },
  { id: 'valency', icon: '🔢', name: '背化合价', kind: 'study', minutes: 20, coin: 0, exp: 60, electron: 8, satiety: 4, mood: 0, level: 6, desc: '口诀念顺了就不容易忘。', descNormal: '背几条常用公式', },
  { id: 'readbook', icon: '📖', name: '看教材', kind: 'study', minutes: 25, coin: 0, exp: 90, electron: 10, satiety: 5, mood: 2, level: 10, desc: '把每一章的实验都读一遍。', descNormal: '看会儿书', },
  { id: 'askteacher', icon: '🙋', name: '问老师题', kind: 'study', minutes: 20, coin: 20, exp: 110, electron: 10, satiety: 4, mood: 3, level: 15, desc: '别怕问，问完要记住。', descNormal: '去请教一个问题', },
  { id: 'ionic', icon: '✍️', name: '背离子方程式', kind: 'study', minutes: 30, coin: 0, exp: 150, electron: 12, satiety: 6, mood: 0, level: 21, desc: '写、配平、标状态，一步不落。', descNormal: '写一篇小作文', },
  { id: 'drill', icon: '🧮', name: '刷计算题', kind: 'study', minutes: 35, coin: 0, exp: 200, electron: 16, satiety: 8, mood: -4, level: 28, desc: '摩尔、浓度、产率，全都算一遍。', descNormal: '刷一页练习题', },
  { id: 'fix', icon: '📚', name: '整理错题本', kind: 'study', minutes: 40, coin: 0, exp: 260, electron: 18, satiety: 9, mood: -2, level: 36, desc: '错一次没关系，错两次就罚抄。', descNormal: '把错题重新做一遍', },
  { id: 'lab', icon: '🔬', name: '模拟实验操作', kind: 'study', minutes: 45, coin: 0, exp: 330, electron: 20, satiety: 10, mood: 0, level: 45, desc: '按步骤走，注意安全。', descNormal: '做个小手工', },
  { id: 'xingda', icon: '📕', name: '啃邢大本', kind: 'study', minutes: 60, coin: 0, exp: 460, electron: 28, satiety: 14, mood: -6, level: 55, desc: '厚厚的有机化学，一天十页。', descNormal: '读几页课外书', },
  { id: 'contest', icon: '🏅', name: '冲竞赛集训', kind: 'study', minutes: 75, coin: 0, exp: 640, electron: 36, satiety: 18, mood: -8, level: 66, desc: '一整套卷子，做完手抖。', descNormal: '刷一套难一点的题', },

  // ---- 玩耍（放松）
  { id: 'walk', icon: '🚶', name: '散步', kind: 'play', minutes: 10, coin: 0, exp: 8, electron: 4, satiety: 3, mood: 12, level: 1, desc: '绕实验室走两圈，放松一下。', descNormal: '出门走两圈', },
  { id: 'anime', icon: '📺', name: '看动画片', kind: 'play', minutes: 20, coin: 0, exp: 12, electron: 6, satiety: 4, mood: 20, level: 2, desc: '泡一杯热饮，靠着椅子。', descNormal: '看一集动画', },
  { id: 'game', icon: '🎮', name: '玩小游戏', kind: 'play', minutes: 25, coin: -10, exp: 15, electron: 8, satiety: 5, mood: 26, level: 4, desc: '打两把就收手……大概。', descNormal: '玩一会儿小游戏', },
  { id: 'draw', icon: '🎨', name: '随手画画', kind: 'play', minutes: 30, coin: 0, exp: 24, electron: 10, satiety: 6, mood: 34, level: 7, desc: '随手画点小东西。', descNormal: '随手画点东西' }
]


/** ---------------------------------------------------------------- 动作与结算 */

export interface ActionResult {
  ok: boolean
  message: string
}

export interface PetConfig {
  scale: number
  theme: 'day' | 'night'
  /** 外观模式：跟随系统 / 日间 / 夜间 */
  themeMode?: 'auto' | 'day' | 'night'
  /** 配色预设（Material 3 色板） */
  palette?: 'black' | 'white' | 'sky'
  accent: string
  eyeFollow: boolean
  autoBuy: boolean
  sleepAt: string
  wakeAt: string
  eventsEnabled: boolean
  currentSkin: string
  profile: string
  flavorMode: 'auto' | 'chemistry' | 'normal'
  /** 底栏图标：tab id -> 'sticker:1.0.png' 或 'img:icons/xxx.png' */
  tabIcons: Record<string, string>
  /** 歌词浮窗：底色 / 文字色 / 描边色 / 字号 */
  lyricBg: string
  lyricColor: string
  lyricOutline: string
  lyricSize: number
  cropTop: number
  cropBottom: number
  cropLeft: number
  cropRight: number
  topmost: boolean
  clickThrough: boolean
  /** 开机自启 */
  autoStart: boolean
  /** 拖到屏幕边缘时自动吸附 */
  edgeSnap: boolean
  /** 显示模式变化（多为游戏切全屏）时自动收起桌宠 */
  autoHideFullscreen: boolean
  /** 对话时允许联网搜索 */
  webSearch: boolean
  panelPos?: { x: number; y: number }
}

export const DESIGN_W = 200
export const DESIGN_H = 470

export const DEFAULT_CONFIG: PetConfig = {
  scale: 1,
  theme: 'night',
  themeMode: 'auto',
  palette: 'black',
  accent: '#ffd54a',
  eyeFollow: false,
  autoBuy: false,
  sleepAt: '23:30',
  wakeAt: '07:30',
  eventsEnabled: true,
  currentSkin: 'xiaona',
  profile: '',
  flavorMode: 'auto',
  tabIcons: {},
  lyricBg: 'rgba(16,20,30,0.55)',
  lyricColor: '#ffffff',
  lyricOutline: '#000000',
  lyricSize: 20,
  cropTop: 0,
  cropBottom: 0,
  cropLeft: 0,
  cropRight: 0,
  topmost: true,
  clickThrough: false,
  webSearch: true,
  autoStart: false,
  edgeSnap: true,
  autoHideFullscreen: true
}

export function applyElapsed(save: PetSave, seconds: number, now = Date.now(), countPlaytime = true): void {
  if (seconds <= 0) return
  if (!save.counters) save.counters = {}
  const m = seconds / 60
  // 只有「程序开着」的时间才计入累计在线；关闭期间只结算状态掉落
  if (countPlaytime) save.playtimeMs += Math.max(0, seconds) * 1000
  const s = save.stats
  const asleep = save.sleeping
  const slow = asleep ? 0.5 : 1

  s.satiety = clampStat(s.satiety - DECAY_PER_MIN.satiety * m * slow, save)
  s.paraffin = clampStat(s.paraffin - DECAY_PER_MIN.paraffin * m * slow, save)
  const oxRate = DECAY_PER_MIN.oxidation * (s.paraffin < 20 ? 2 : 1) * slow
  s.oxidation = clampStat(s.oxidation + oxRate * m, save)

  if (asleep) {
    s.electron = clampStat(s.electron + 0.35 * m, save)
    s.mood = clampStat(s.mood + 0.05 * m, save)
  } else {
    s.electron = clampStat(s.electron - DECAY_PER_MIN.electron * m, save)
  }
  const moodRate = DECAY_PER_MIN.mood * (s.satiety < 20 || s.oxidation > 70 ? 1.5 : 1)
  if (!asleep) s.mood = clampStat(s.mood - moodRate * m, save)
  // 好感度缓慢下降（睡觉时同样减半）
  s.bond = clampStat(s.bond - DECAY_PER_MIN.bond * m * slow, save)

  if (save.job && now >= save.job.endAt) {
    const job = save.job
    const mult = rewardMultiplier(levelOf(save.exp))
    save.money += Math.round(job.coin * mult)
    save.exp += Math.round(job.exp * mult)
    s.electron = clamp(s.electron - job.electron)
    s.satiety = clamp(s.satiety - job.satiety)
    s.mood = clamp(s.mood + (job.mood ?? 0))
    save.jobsDone += 1
    save.counters[`job:${job.id}`] = (save.counters[`job:${job.id}`] ?? 0) + 1
    save.job = null
  }
}

/** 普通文本模式允许的等级上限（与化学模式统一为 354） */
export const LEVEL_CAP_NORMAL = 354
/** 化学文本模式显示上限：118 个元素 × 3 轮 = 354 */
export const LEVEL_CAP_CHEM = 354
/** 一个「周期表」段的元素数（H~Og） */
export const CHEM_BLOCK = 118
/** 化学等级最多显示几段（3 段 → 最高 3 个 Og） */
export const CHEM_BLOCKS_MAX = 3

/**
 * 化学等级对应的显示段：前 (n-1) 段固定为 118(Og)，最后一段是当前元素。
 * Lv.1 → [H]；Lv.118 → [Og]；Lv.119 → [Og, H]；Lv.237 → [Og, Og, H]；Lv.354 → [Og, Og, Og]
 */
export function chemLevelBlocks(level: number): number[] {
  const lv = Math.max(1, Math.min(LEVEL_CAP_CHEM, Math.floor(level)))
  const blocks = Math.min(CHEM_BLOCKS_MAX, Math.floor((lv - 1) / CHEM_BLOCK) + 1)
  const out: number[] = []
  for (let i = 0; i < blocks - 1; i++) out.push(CHEM_BLOCK)
  out.push(((lv - 1) % CHEM_BLOCK) + 1)
  return out
}

/** 升到 level+1 需要的经验：随等级递增，避免前期飞快升级 */
export function expForNext(level: number): number {
  return 50 + (Math.max(1, level) - 1) * 15
}

/** 累计到 level 级总共需要的经验 */
export function expUntil(level: number): number {
  let sum = 0
  for (let l = 1; l < level; l++) sum += expForNext(l)
  return sum
}

export function levelOf(exp: number): number {
  let lv = 1
  let acc = 0
  while (lv < LEVEL_CAP_CHEM) {
    const need = expForNext(lv)
    if (exp < acc + need) break
    acc += need
    lv += 1
  }
  return Math.min(lv, LEVEL_CAP_CHEM)
}

/** 等级越高，任务收益倍率越高（每 5 级 +5%，封顶 2.0） */
export function rewardMultiplier(level: number): number {
  return Math.min(2, 1 + Math.floor(level / 5) * 0.05)
}

export function expProgress(exp: number): { level: number; cur: number; need: number } {
  const level = levelOf(exp)
  // 满级后不再涨等级，进度条固定为满
  if (level >= LEVEL_CAP_CHEM) {
    const need = expForNext(LEVEL_CAP_CHEM)
    return { level: LEVEL_CAP_CHEM, cur: need, need }
  }
  let acc = 0
  for (let l = 1; l < level; l++) acc += expForNext(l)
  return { level, cur: exp - acc, need: expForNext(level) }
}

export function moodOf(stats: Stats): string {
  if (stats.electron < 15) return 'surprised'
  if (stats.oxidation > 75) return 'angry'
  if (stats.mood < 30) return 'sad'
  if (stats.mood > 70 && stats.satiety > 40) return 'happy'
  return 'neutral'
}

export function statusText(s: Stats, job: Job | null): string {
  if (job) return `打工中 · ${job.name}`
  if (s.electron < 15) return '有点晕正电荷…（Na⁺ 态）'
  if (s.oxidation > 75) return '表面发暗了，要抛光'
  if (s.satiety < 20) return '肚子在叫'
  if (s.paraffin < 20) return '石蜡油快没了'
  if (s.mood > 75) return '心情很好'
  return '还好'
}

/** 面板里显示的「每分钟变化」 */
export function tickRates(s: Stats): Record<StatKey, number> {
  const oxRate = DECAY_PER_MIN.oxidation * (s.paraffin < 20 ? 2 : 1)
  const moodRate = DECAY_PER_MIN.mood * (s.satiety < 20 || s.oxidation > 70 ? 1.5 : 1)
  return {
    satiety: -DECAY_PER_MIN.satiety / 60,
    paraffin: -DECAY_PER_MIN.paraffin / 60,
    electron: -DECAY_PER_MIN.electron / 60,
    mood: -moodRate / 60,
    oxidation: oxRate / 60,
    bond: -DECAY_PER_MIN.bond / 60
  }
}

export function buy(save: PetSave, itemId: string, qty = 1): ActionResult {
  const item = itemById(itemId)
  if (!item) return { ok: false, message: '没有这件商品' }
  const n = Math.max(1, Math.floor(qty))
  const cost = item.price * n
  if (save.money < cost) return { ok: false, message: '金币不够啦' }
  save.money -= cost
  save.inventory[itemId] = (save.inventory[itemId] ?? 0) + n
  return { ok: true, message: `买了 ${n} 个${item.name}` }
}

export function useItem(save: PetSave, itemId: string): ActionResult {
  const item = itemById(itemId)
  if (!item) return { ok: false, message: '没有这件商品' }
  const count = save.inventory[itemId] ?? 0
  if (count <= 0) return { ok: false, message: '背包里没有了' }
  save.inventory[itemId] = count - 1
  const factor = item.liked ? 1.2 : 1
  for (const [k, v] of Object.entries(item.effects)) {
    save.stats[k as StatKey] = clampStat(save.stats[k as StatKey] + Math.round(v * factor), save)
  }
  save.exp += item.exp ?? Math.min(15, Math.max(2, Math.round(item.price / 4)))
  return {
    ok: true,
    message: item.liked ? `用了 ${item.name}（她很喜欢！效果 +20%）` : `用了 ${item.name}`
  }
}

/** 单个任务允许的奖励倍率上限：等级越高倍率越多，但增长很慢 */
export function jobMaxMult(jobLevel: number, charLevel: number): number {
  return Math.max(1, Math.min(10, Math.floor(charLevel / Math.max(1, jobLevel))))
}

export function cancelJob(save: PetSave): ActionResult {
  if (!save.job) return { ok: false, message: '当前没有进行中的活动' }
  save.job = null
  return { ok: true, message: '已取消当前活动' }
}

export function startJob(save: PetSave, jobId: string, now = Date.now(), mult = 1): ActionResult {
  if (save.job) return { ok: false, message: '已经在打工了' }
  const def = JOBS.find((j) => j.id === jobId)
  if (!def) return { ok: false, message: '没有这份工作' }
  const lv = levelOf(save.exp)
  if (lv < def.level) return { ok: false, message: `需要 Lv.${def.level}` }
  const m = Math.max(1, Math.min(jobMaxMult(def.level, lv), Math.round(mult)))
  save.job = {
    id: def.id,
    name: def.name,
    kind: def.kind,
    startAt: now,
    mood: def.mood * m,
    endAt: now + def.minutes * 60_000,
    coin: def.coin * m,
    electron: def.electron * m,
    satiety: def.satiety * m,
    exp: def.exp * m,
    mult: m
  }
  return { ok: true, message: `开始${def.name}（×${m}）` }
}

export function rest(save: PetSave, now = Date.now()): ActionResult {
  const until = save.cooldowns.rest ?? 0
  if (now < until) return { ok: false, message: `还要等 ${Math.ceil((until - now) / 1000)} 秒` }
  save.stats.electron = clampStat(save.stats.electron + 25, save)
  save.cooldowns.rest = now + 180_000
  return { ok: true, message: '休息了一会儿' }
}

export function petHead(save: PetSave, now = Date.now()): ActionResult {
  const until = save.cooldowns.pet ?? 0
  if (now < until) return { ok: false, message: '再摸就秃了' }
  save.stats.mood = clampStat(save.stats.mood + 4, save)
  save.stats.bond = clampStat(save.stats.bond + 1, save)
  save.cooldowns.pet = now + 20_000
  return { ok: true, message: '嘿嘿' }
}
