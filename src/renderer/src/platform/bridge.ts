import type { PetApi } from '../api'
import type { ActionResult, PetConfig, PetSave } from '../../../shared/petState'
import type { LlmConfig } from '../../../shared/llm'
import type { FileMeta, PhotoMeta } from '../../../shared/media'
import { androidNative } from './native'

type Listener = (payload: unknown) => void

const listeners = new Map<string, Set<Listener>>()

function on(type: string, cb: Listener): () => void {
  let set = listeners.get(type)
  if (!set) {
    set = new Set()
    listeners.set(type, set)
  }
  set.add(cb)
  return () => set?.delete(cb)
}

function dispatch(type: string, payload: unknown): void {
  const set = listeners.get(type)
  if (!set) return
  for (const cb of set) {
    try {
      cb(payload)
    } catch (err) {
      console.warn('[bridge] listener error', type, err)
    }
  }
}

function installUiBridge(native: NonNullable<ReturnType<typeof androidNative>>): PetApi {
  let seq = 0
  const pending = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }
  >()

  function req<T>(channel: string, args: unknown[] = [], timeoutMs = 20_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = 'r' + ++seq + '-' + Date.now().toString(36)
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(new Error('请求超时：' + channel))
      }, timeoutMs)
      pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer
      })
      native.request(id, channel, JSON.stringify(args))
    })
  }

  const w = window as unknown as Record<string, unknown>
  w.__androidBridgeResolve = (id: string, json: string): void => {
    const p = pending.get(id)
    if (!p) return
    window.clearTimeout(p.timer)
    pending.delete(id)
    let value: unknown = null
    try {
      value = JSON.parse(json)
    } catch {
      value = null
    }
    if (value && typeof value === 'object' && '__error' in (value as Record<string, unknown>)) {
      p.reject(new Error(String((value as Record<string, unknown>).__error)))
      return
    }
    p.resolve(value)
  }
  w.__androidBridgeEvent = (type: string, json: string): void => {
    let payload: unknown = null
    try {
      payload = JSON.parse(json)
    } catch {
      payload = null
    }
    dispatch(type, payload)
  }

  // 页面里的 window.close() 在 Android 上映射成关闭当前 Activity
  try {
    window.close = () => native.finish()
  } catch {
    /* 忽略 */
  }

  const api: PetApi = {
    platform: 'android',
    dragStart: () => undefined,
    dragEnd: () => undefined,
    quit: () => native.quit(),
    getState: () => req<PetSave>('state:get'),
    action: (name, payload) => req<ActionResult>('action', [name, payload]),
    onState: (cb) => on('state', cb as Listener),
    getConfig: () => req<PetConfig>('config:get'),
    setConfig: (patch) => req<PetConfig>('config:set', [patch]),
    onConfig: (cb) => on('config', cb as Listener),
    openPanel: () => native.openActivity('panel', 'panel', ''),
    openPanelAt: (tab, arg) => native.openActivity('panel', tab, arg ?? ''),
    toggleMenu: () => native.showMenu(),
    importPhotos: () => req<PhotoMeta[]>('photos:import', [], 120_000),
    saveCalibration: (id, cal) => {
      void req('skin:calibrate', [id, cal]).catch(() => undefined)
    },
    setPanelTitle: (label) => {
      document.title = label || '小钠'
    },
    openStorage: () => native.openActivity('storage', '', ''),
    dataInfo: () => req('data:info'),
    getHotkey: async () => '',
    repairSkins: async () => ({ ok: true, repaired: [], missing: [] }),
    getFlavor: () => req<'chemistry' | 'normal'>('flavor:get'),
    onFlavor: (cb) => on('flavor', cb as Listener),
    previewEvent: (id) => req('event:preview', [id]),
    chooseDataDir: async () => ({ ok: false, canceled: true }),
    relaunchApp: () => native.restart(),
    openDataDir: () => native.openDir(''),
    openDetail: () => native.openActivity('detail', '', ''),
    openChat: () => native.openActivity('chat', '', ''),
    openChatLog: () => native.openActivity('chat', '', ''),
    setChatExpanded: () => undefined,
    openEditor: () => native.toast('安卓版暂不支持编辑模式'),
    getCatalog: () => req('catalog:get'),
    saveCatalog: () => req<ActionResult>('catalog:save', []),
    onCatalogChanged: (cb) => on('catalog', cb as Listener),
    importIcon: async () => '',
    chatPreset: (id) => req('chat:preset', [id], 30_000),
    getMods: () => req<string[]>('mods:list'),
    addMod: async () => ({ ok: false, message: '安卓版暂不支持 MOD', mods: [] }),
    removeMod: async () => [],
    getChatPresets: () => req('chat:presets'),
    openMusic: () => native.toast('安卓版暂不支持本地音乐'),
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
    openLyric: () => native.toast('安卓版暂不支持歌词浮窗'),
    closeLyric: () => undefined,
    getElementInfo: (z, name, symbol) => req('element:info', [z, name, symbol]),
    getDailySpecial: () => req('daily:special'),
    claimDailyGift: () => req<ActionResult>('daily:gift'),
    setBirthday: (day) => req<ActionResult>('birthday:set', [day]),
    buyDailySpecial: () => req<ActionResult>('daily:buy'),
    getWs: () => req('ws:list'),
    getProfiles: () => req('profiles:list'),
    createProfile: (name, skinId) => req('profiles:create', [name, skinId]),
    renameProfile: (id, name) => req('profiles:rename', [id, name]),
    renameSkin: (id, name) => req('skins:rename', [id, name]),
    delProfile: (id) => req('profiles:del', [id]),
    switchProfile: (id) => req('profiles:switch', [id]),
    onLook: (cb) => on('look', cb as Listener),
    onSkins: (cb) => on('skins', cb as Listener),
    getSkins: () => req('skins:list'),
    importSkin: () => req('skins:import', [], 120_000),
    switchSkin: (id) => req('skins:switch', [id]),
    delWs: (name) => req('ws:del', [name]),
    openWs: async () => {
      await req('ws:open')
    },
    closePanel: () => native.finish(),
    bark: (kind) => {
      void req('bark', [kind]).catch(() => undefined)
    },
    showMenu: () => native.showMenu(),
    chat: (text) => req('chat', [text], 120_000),
    getLlm: () => req<LlmConfig>('llm:get'),
    setLlm: (patch) => req<LlmConfig>('llm:set', [patch]),
    hideMenu: () => undefined,
    selectMenu: () => undefined,
    onBubble: (cb) => on('bubble', cb as Listener),
    onBubbleStreamStart: (cb) => on('bubbleStreamStart', cb as Listener),
    onBubbleChunk: (cb) =>
      on('bubbleStreamChunk', ((p: { text?: string }) => cb(p?.text ?? '')) as Listener),
    onBubbleStreamEnd: (cb) => on('bubbleStreamEnd', cb as Listener),
    onToast: (cb) => on('toast', cb as Listener),
    onEvent: (cb) => on('event', cb as Listener),
    onMotion: (cb) => on('motion', cb as Listener),
    eventResolve: (id) => {
      void req('event:resolve', [id]).catch(() => undefined)
    },
    getPhotos: () => req<PhotoMeta[]>('photos:list'),
    capturePhoto: () => req<PhotoMeta[]>('photos:capture', [], 30_000),
    favPhoto: (id) => req<PhotoMeta[]>('photos:fav', [id]),
    delPhoto: (id) => req<PhotoMeta[]>('photos:del', [id]),
    openPhoto: async (id) => {
      await req('photos:open', [id])
    },
    onPhotos: (cb) => on('photos', cb as Listener),
    getFiles: () => req<FileMeta[]>('files:list'),
    delFile: (name) => req<FileMeta[]>('files:del', [name]),
    openFile: async (name) => {
      await req('files:open', [name])
    },
    onNavigate: (cb) =>
      on('navigate', ((nav: { tab: string; arg?: string }) => cb(nav)) as Listener),
    setPhotoCat: (id, cat) => req<PhotoMeta[]>('photos:cat', [id, cat]),
    onFiles: (cb) => on('files', cb as Listener),
    dropFile: () => undefined,
    getKb: () => req('kb:list'),
    addKb: (name) => req('kb:add', [name]),
    delKb: (name) => req('kb:del', [name]),
    importFiles: () => req<FileMeta[]>('files:import', [], 120_000),
    getBubble: () => req('bubble:get'),
    getChatLog: () => req('chat:log'),
    getChatHistory: async () => {
      const log = await req<Array<{ role: 'user' | 'assistant'; text: string; at: number }>>(
        'chat:log'
      ).catch(() => [])
      return log ?? []
    },
    clearChatHistory: async () => {
      await req('chat:clear').catch(() => undefined)
      return []
    },
    onChatLogUpdated: () => () => undefined,
    onChat: (cb) =>
      on('chat', ((p: { event: string; text?: string }) => cb(p as never)) as Listener),
    clearChat: async () => {
      await req('chat:clear')
    }
  }

  native.register()
  return api
}

let initPromise: Promise<void> | null = null

/**
 * 初始化宿主桥。界面页按需加载：只有引擎页才会拉入整套状态机，
 * 面板/资料库等页面因此少加载几百 KB。
 */
export function initPlatform(): Promise<void> {
  if (!initPromise) initPromise = doInit()
  return initPromise
}

async function doInit(): Promise<void> {
  const native = androidNative()
  if (native) {
    document.body.dataset.platform = 'android'
    if (native.getMode() === 'engine') {
      const { installEngine } = await import('./engine')
      installEngine(native)
    } else {
      window.pet = installUiBridge(native)
    }
    return
  }
  if (!window.pet) {
    const { installBrowserEngine } = await import('./engine')
    installBrowserEngine()
  }
}
