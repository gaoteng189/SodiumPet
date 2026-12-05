import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { FileMeta, PhotoMeta } from '../shared/media'
import type { ActionResult, PetConfig, PetSave } from '../shared/petState'
import type { LlmConfig } from '../shared/llm'

export interface PetBridge {
  platform: NodeJS.Platform
  dragStart: () => void
  dragEnd: () => void
  quit: () => void
  getState: () => Promise<PetSave>
  action: (name: string, payload?: unknown) => Promise<ActionResult>
  onState: (cb: (s: PetSave) => void) => () => void
  getConfig: () => Promise<PetConfig>
  setConfig: (patch: Partial<PetConfig>) => Promise<PetConfig>
  onConfig: (cb: (c: PetConfig) => void) => () => void
  openPanel: () => void
  openPanelAt: (tab: string, arg?: string) => void
  toggleMenu: () => void
  importPhotos: () => Promise<PhotoMeta[]>
  saveCalibration: (id: string, cal: unknown) => void
  setPanelTitle: (label: string) => void
  openStorage: () => void
  dataInfo: () => Promise<{ home: string; portable: boolean }>
  getHotkey: () => Promise<string>
  repairSkins: () => Promise<{ ok: boolean; repaired: string[]; missing: string[]; error?: string }>
  getFlavor: () => Promise<'chemistry' | 'normal'>
  checkUpdate: () => Promise<{ ok: boolean; current?: string; latest?: string; url?: string; newer?: boolean; error?: string }>
  openUpdate: (url: string) => void
  previewSkin: (id: string) => void
  onFlavor: (cb: (f: 'chemistry' | 'normal') => void) => () => void
  previewEvent: (id: string) => Promise<{ ok: boolean; error?: string }>
  chooseDataDir: () => Promise<{ ok: boolean; target?: string; error?: string; canceled?: boolean; skipped?: string[] }>
  relaunchApp: () => void
  openDataDir: () => void
  openDetail: () => void
  setChatExpanded: (open: boolean) => void
  openEditor: () => void
  getCatalog: () => Promise<{ items: unknown[]; jobs: unknown[] }>
  saveCatalog: (data: unknown) => Promise<ActionResult>
  onCatalogChanged: (cb: () => void) => () => void
  importIcon: () => Promise<string>
  chatPreset: (id: string) => Promise<{
    ok: boolean
    message: string
    reply?: string
    presets?: Array<{ id: string; text: string; textNormal: string; kind: string }>
  }>
  getMods: () => Promise<string[]>
  addMod: () => Promise<{ ok: boolean; message: string; mods: string[] }>
  removeMod: (name: string) => Promise<string[]>
  getChatPresets: () => Promise<{
    presets: Array<{ id: string; text: string; textNormal: string; kind: string }>
    nextAt: number
  }>
  openMusic: () => void
  openChatLog: () => void
  getChatHistory: () => Promise<Array<{ role: 'user' | 'assistant'; text: string; at: number }>>
  clearChatHistory: () => Promise<Array<{ role: 'user' | 'assistant'; text: string; at: number }>>
  onChatLogUpdated: (cb: () => void) => () => void
  chooseMusicDir: () => Promise<{ dir: string; dirs?: Array<{ path: string; name: string }>; tracks: Array<{ name: string; file: string; dirName?: string }> }>
  removeMusicDir: (path: string) => Promise<{ dir: string; dirs?: Array<{ path: string; name: string }>; tracks: Array<{ name: string; file: string; dirName?: string }> }>
  listMusic: () => Promise<{ dir: string; dirs?: Array<{ path: string; name: string }>; tracks: Array<{ name: string; file: string; dirName?: string }> }>
  getMusicBase: () => Promise<string>
  getMusicPlaylist: () => Promise<Array<{ name: string; file: string }>>
  addMusicPlaylist: (t: { name: string; file: string }) => Promise<Array<{ name: string; file: string }>>
  removeMusicPlaylist: (file: string) => Promise<Array<{ name: string; file: string }>>
  getLyric: (file: string) => Promise<string>
  sendMusicNow: (payload: unknown) => void
  onMusicNow: (cb: (p: unknown) => void) => () => void
  onMusicList: (
    cb: (p: { dir: string; tracks: Array<{ name: string; file: string }> }) => void
  ) => () => void
  openLyric: () => void
  closeLyric: () => void
  getElementInfo: (z: number, name: string, symbol: string) => Promise<{ text: string; cached: boolean }>
  getDailySpecial: () => Promise<{ itemId: string; price: number; day: string; name: string; origin: number; claimed: boolean }>
  claimDailyGift: () => Promise<ActionResult>
  setBirthday: (day: string) => Promise<ActionResult>
  buyDailySpecial: () => Promise<ActionResult>
  getWs: () => Promise<Array<{ name: string; size: number }>>
  getProfiles: () => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  delProfile: (id: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  onLook: (cb: (p: { x: number; y: number; inside?: boolean }) => void) => () => void
  onSkins: (cb: (list: Array<{ id: string; name: string; active: boolean }>) => void) => () => void
  createProfile: (name: string, skinId: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  renameProfile: (id: string, name: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  switchProfile: (id: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  renameSkin: (id: string, name: string) => Promise<Array<{ id: string; name: string; active: boolean }>>
  getSkins: () => Promise<Array<{ id: string; name: string; active: boolean }>>
  importSkin: () => Promise<Array<{ id: string; name: string; active: boolean }>>
  switchSkin: (id: string) => Promise<Array<{ id: string; name: string; active: boolean }>>
  delWs: (name: string) => Promise<Array<{ name: string; size: number }>>
  openWs: () => Promise<void>
  closePanel: () => void
  bark: (kind: string) => void
  showMenu: () => void
  chat: (text: string) => Promise<{ ok: boolean; reply: string }>
  getLlm: () => Promise<LlmConfig>
  setLlm: (patch: Partial<LlmConfig>) => Promise<LlmConfig>
  hideMenu: () => void
  selectMenu: (tab: string) => void
  onBubble: (cb: (b: { text: string; duration: number }) => void) => () => void
  onBubbleStreamStart: (cb: () => void) => () => void
  onBubbleChunk: (cb: (text: string) => void) => () => void
  onBubbleStreamEnd: (cb: (d: { duration: number }) => void) => () => void
  onToast: (cb: (text: string) => void) => () => void
  onEvent: (cb: (e: { id: string; type: string; until: number; label?: string; icon?: string } | null) => void) => () => void
  onMotion: (cb: (name: string) => void) => () => void
  eventResolve: (id: string) => void
  getPhotos: () => Promise<PhotoMeta[]>
  capturePhoto: () => Promise<PhotoMeta[]>
  favPhoto: (id: string) => Promise<PhotoMeta[]>
  delPhoto: (id: string) => Promise<PhotoMeta[]>
  openPhoto: (id: string) => Promise<void>
  onPhotos: (cb: (list: PhotoMeta[]) => void) => () => void
  getFiles: () => Promise<FileMeta[]>
  delFile: (name: string) => Promise<FileMeta[]>
  openFile: (name: string) => Promise<void>
  onNavigate: (cb: (nav: { tab: string; arg?: string }) => void) => () => void
  setPhotoCat: (id: string, cat: string) => Promise<PhotoMeta[]>
  onFiles: (cb: (list: FileMeta[]) => void) => () => void
  dropFile: (file: unknown) => void
  getKb: () => Promise<Array<{ name: string; chars: number }>>
  addKb: (name: string) => Promise<Array<{ name: string; chars: number }>>
  delKb: (name: string) => Promise<Array<{ name: string; chars: number }>>
  getBubble: () => Promise<{ text: string; duration: number; at: number } | null>
}

contextBridge.exposeInMainWorld('pet', {
  platform: process.platform,
  dragStart: () => ipcRenderer.send('pet:drag:start'),
  dragEnd: () => ipcRenderer.send('pet:drag:end'),
  quit: () => ipcRenderer.send('pet:quit'),
  getState: () => ipcRenderer.invoke('pet:state:get'),
  action: (name: string, payload?: unknown) => ipcRenderer.invoke('pet:action', name, payload),
  onState: (cb: (s: PetSave) => void) => {
    const listener = (_e: unknown, s: PetSave): void => cb(s)
    ipcRenderer.on('pet:state:update', listener)
    return () => ipcRenderer.removeListener('pet:state:update', listener)
  },
  getConfig: () => ipcRenderer.invoke('pet:config:get'),
  setConfig: (patch: Partial<PetConfig>) => ipcRenderer.invoke('pet:config:set', patch),
  onConfig: (cb: (c: PetConfig) => void) => {
    const listener = (_e: unknown, c: PetConfig): void => cb(c)
    ipcRenderer.on('pet:config:update', listener)
    return () => ipcRenderer.removeListener('pet:config:update', listener)
  },
  openPanel: () => ipcRenderer.send('pet:panel:open'),
  openPanelAt: (tab: string, arg?: string) => ipcRenderer.send('pet:panel:open', tab, arg),
  toggleMenu: () => ipcRenderer.send('pet:menu:toggle'),
  importPhotos: () => ipcRenderer.invoke('pet:photos:import'),
  saveCalibration: (id: string, cal: unknown) => ipcRenderer.invoke('pet:skin:calibrate', id, cal),
  setPanelTitle: (label: string) => ipcRenderer.send('pet:panel:title', label),
  openStorage: () => ipcRenderer.send('pet:storage:open'),
  dataInfo: () => ipcRenderer.invoke('pet:data:info'),
  getHotkey: () => ipcRenderer.invoke('pet:hotkey:get'),
  repairSkins: () => ipcRenderer.invoke('pet:skins:repair'),
  getFlavor: () => ipcRenderer.invoke('pet:flavor:get'),
  checkUpdate: () => ipcRenderer.invoke('pet:update:check'),
  openUpdate: (url: string) => ipcRenderer.send('pet:update:open', url),
  previewSkin: (id: string) => ipcRenderer.send('pet:skin:preview', id),
  onFlavor: (cb: (f: 'chemistry' | 'normal') => void) => {
    const l = (_e: unknown, f: 'chemistry' | 'normal'): void => cb(f)
    ipcRenderer.on('pet:flavor', l)
    return () => ipcRenderer.removeListener('pet:flavor', l)
  },
  previewEvent: (id: string) => ipcRenderer.invoke('pet:event:preview', id),
  chooseDataDir: () => ipcRenderer.invoke('pet:data:choose'),
  relaunchApp: () => ipcRenderer.send('pet:app:relaunch'),
  openDataDir: () => ipcRenderer.send('pet:data:open'),
  openDetail: () => ipcRenderer.send('pet:detail:open'),
  setChatExpanded: (open: boolean) => ipcRenderer.send('pet:chat:expand', open),
  openEditor: () => ipcRenderer.send('pet:editor:open'),
  getCatalog: () => ipcRenderer.invoke('pet:catalog:get'),
  saveCatalog: (data: unknown) => ipcRenderer.invoke('pet:catalog:save', data),
  onCatalogChanged: (cb: () => void) => {
    const l = (): void => cb()
    ipcRenderer.on('pet:catalog:changed', l)
    return () => ipcRenderer.removeListener('pet:catalog:changed', l)
  },
  importIcon: () => ipcRenderer.invoke('pet:icon:import'),
  chatPreset: (id: string) => ipcRenderer.invoke('pet:chat:preset', id),
  getMods: () => ipcRenderer.invoke('pet:mods:list'),
  addMod: () => ipcRenderer.invoke('pet:mods:add'),
  removeMod: (name: string) => ipcRenderer.invoke('pet:mods:remove', name),
  getChatPresets: () => ipcRenderer.invoke('pet:chat:presets'),
  openMusic: () => ipcRenderer.send('pet:music:open'),
  openChatLog: () => ipcRenderer.send('pet:chatlog:open'),
  getChatHistory: () => ipcRenderer.invoke('pet:chatlog:list'),
  clearChatHistory: () => ipcRenderer.invoke('pet:chatlog:clear'),
  onChatLogUpdated: (cb: () => void) => {
    const fn = (): void => cb()
    ipcRenderer.on('pet:chatlog:updated', fn)
    return () => ipcRenderer.removeListener('pet:chatlog:updated', fn)
  },
  chooseMusicDir: () => ipcRenderer.invoke('pet:music:choose'),
  removeMusicDir: (target: string) => ipcRenderer.invoke('pet:music:remove', target),
  listMusic: () => ipcRenderer.invoke('pet:music:list'),
  getMusicBase: () => ipcRenderer.invoke('pet:music:base'),
  getMusicPlaylist: () => ipcRenderer.invoke('pet:music:playlist'),
  addMusicPlaylist: (t: { name: string; file: string }) => ipcRenderer.invoke('pet:music:playlist:add', t),
  removeMusicPlaylist: (file: string) =>
    ipcRenderer.invoke('pet:music:playlist:remove', file),
  getLyric: (file: string) => ipcRenderer.invoke('pet:music:lyric', file),
  sendMusicNow: (payload: unknown) => ipcRenderer.send('pet:music:now', payload),
  onMusicNow: (cb: (p: unknown) => void) => {
    const l = (_e: unknown, p: unknown): void => cb(p)
    ipcRenderer.on('pet:music:now', l)
    return () => ipcRenderer.removeListener('pet:music:now', l)
  },
  onMusicList: (
    cb: (p: { dir: string; tracks: Array<{ name: string; file: string }> }) => void
  ) => {
    const l = (
      _e: unknown,
      p: { dir: string; tracks: Array<{ name: string; file: string }> }
    ): void => cb(p)
    ipcRenderer.on('pet:music:list', l)
    return () => ipcRenderer.removeListener('pet:music:list', l)
  },
  openLyric: () => ipcRenderer.send('pet:lyric:open'),
  closeLyric: () => ipcRenderer.send('pet:lyric:close'),
  getElementInfo: (z: number, name: string, symbol: string) => ipcRenderer.invoke('pet:element:info', z, name, symbol),
  getDailySpecial: () => ipcRenderer.invoke('pet:daily:special'),
  claimDailyGift: () => ipcRenderer.invoke('pet:daily:gift'),
  setBirthday: (day: string) => ipcRenderer.invoke('pet:birthday:set', day),
  buyDailySpecial: () => ipcRenderer.invoke('pet:daily:buy'),
  getWs: () => ipcRenderer.invoke('pet:ws:list'),
  delWs: (name: string) => ipcRenderer.invoke('pet:ws:del', name),
  openWs: () => ipcRenderer.invoke('pet:ws:open'),
  getProfiles: () => ipcRenderer.invoke('pet:profiles:list'),
  createProfile: (name: string, skinId: string) => ipcRenderer.invoke('pet:profiles:create', name, skinId),
  renameProfile: (id: string, name: string) => ipcRenderer.invoke('pet:profiles:rename', id, name),
  renameSkin: (id: string, name: string) => ipcRenderer.invoke('pet:skins:rename', id, name),
  switchProfile: (id: string) => ipcRenderer.invoke('pet:profiles:switch', id),
  delProfile: (id: string) => ipcRenderer.invoke('pet:profiles:del', id),
  onLook: (cb: (p: { x: number; y: number }) => void) => {
    const l = (_e: unknown, p: { x: number; y: number }): void => cb(p)
    ipcRenderer.on('pet:look', l)
    return () => ipcRenderer.removeListener('pet:look', l)
  },
  onSkins: (cb: (list: Array<{ id: string; name: string; active: boolean }>) => void) => {
    const l = (_e: unknown, list: Array<{ id: string; name: string; active: boolean }>): void => cb(list)
    ipcRenderer.on('pet:skins:update', l)
    return () => ipcRenderer.removeListener('pet:skins:update', l)
  },
  getSkins: () => ipcRenderer.invoke('pet:skins:list'),
  importSkin: () => ipcRenderer.invoke('pet:skins:import'),
  switchSkin: (id: string) => ipcRenderer.invoke('pet:skins:switch', id),
  closePanel: () => ipcRenderer.send('pet:panel:close'),
  bark: (kind: string) => ipcRenderer.send('pet:bark', kind),
  showMenu: () => ipcRenderer.send('pet:menu:show'),
  chat: (text: string) => ipcRenderer.invoke('pet:chat', text),
  getLlm: () => ipcRenderer.invoke('pet:llm:get'),
  setLlm: (patch: Partial<LlmConfig>) => ipcRenderer.invoke('pet:llm:set', patch),
  hideMenu: () => ipcRenderer.send('pet:menu:hide'),
  selectMenu: (tab: string) => ipcRenderer.send('pet:menu:select', tab),
  getBubble: () => ipcRenderer.invoke('pet:bubble:current'),
  onEvent: (cb: (e: { id: string; type: string; until: number; label?: string; icon?: string } | null) => void) => {
    const l = (_ev: unknown, e: { id: string; type: string; until: number; label?: string; icon?: string } | null): void => cb(e)
    ipcRenderer.on('pet:event', l)
    return () => ipcRenderer.removeListener('pet:event', l)
  },
  onMotion: (cb: (name: string) => void) => {
    const l = (_ev: unknown, name: string): void => cb(name)
    ipcRenderer.on('pet:motion', l)
    return () => ipcRenderer.removeListener('pet:motion', l)
  },
  eventResolve: (id: string) => ipcRenderer.send('pet:event:resolve', id),
  getPhotos: () => ipcRenderer.invoke('pet:photos:list'),
  capturePhoto: () => ipcRenderer.invoke('pet:photos:capture'),
  favPhoto: (id: string) => ipcRenderer.invoke('pet:photos:fav', id),
  delPhoto: (id: string) => ipcRenderer.invoke('pet:photos:del', id),
  openPhoto: (id: string) => ipcRenderer.invoke('pet:photos:open', id),
  onPhotos: (cb: (list: PhotoMeta[]) => void) => {
    const l = (_e: unknown, list: PhotoMeta[]): void => cb(list)
    ipcRenderer.on('pet:photos:update', l)
    return () => ipcRenderer.removeListener('pet:photos:update', l)
  },
  getFiles: () => ipcRenderer.invoke('pet:files:list'),
  delFile: (name: string) => ipcRenderer.invoke('pet:files:del', name),
  openFile: (name: string) => ipcRenderer.invoke('pet:files:open', name),
  onNavigate: (cb: (nav: { tab: string; arg?: string }) => void) => {
    const l = (_e: unknown, nav: { tab: string; arg?: string }): void => cb(nav)
    ipcRenderer.on('pet:panel:navigate', l)
    return () => ipcRenderer.removeListener('pet:panel:navigate', l)
  },
  setPhotoCat: (id: string, cat: string) => ipcRenderer.invoke('pet:photos:cat', id, cat),
  onFiles: (cb: (list: FileMeta[]) => void) => {
    const l = (_e: unknown, list: FileMeta[]): void => cb(list)
    ipcRenderer.on('pet:files:update', l)
    return () => ipcRenderer.removeListener('pet:files:update', l)
  },
  getKb: () => ipcRenderer.invoke('pet:kb:list'),
  addKb: (name: string) => ipcRenderer.invoke('pet:kb:add', name),
  delKb: (name: string) => ipcRenderer.invoke('pet:kb:del', name),
  dropFile: (file: unknown) => {
    const p = webUtils.getPathForFile(file as File)
    ipcRenderer.send('pet:file:drop', p)
  },
  onToast: (cb: (text: string) => void) => {
    const listener = (_e: unknown, text: string): void => cb(text)
    ipcRenderer.on('pet:toast', listener)
    return () => ipcRenderer.removeListener('pet:toast', listener)
  },
  onBubbleStreamStart: (cb: () => void) => {
    const l = (): void => cb()
    ipcRenderer.on('pet:bubble:stream:start', l)
    return () => ipcRenderer.removeListener('pet:bubble:stream:start', l)
  },
  onBubbleChunk: (cb: (text: string) => void) => {
    const l = (_e: unknown, d: { text: string }): void => cb(d.text)
    ipcRenderer.on('pet:bubble:stream:chunk', l)
    return () => ipcRenderer.removeListener('pet:bubble:stream:chunk', l)
  },
  onBubbleStreamEnd: (cb: (d: { duration: number }) => void) => {
    const l = (_e: unknown, d: { duration: number }): void => cb(d)
    ipcRenderer.on('pet:bubble:stream:end', l)
    return () => ipcRenderer.removeListener('pet:bubble:stream:end', l)
  },
  onBubble: (cb: (b: { text: string; duration: number }) => void) => {
    const listener = (_e: unknown, b: { text: string; duration: number }): void => cb(b)
    ipcRenderer.on('pet:bubble', listener)
    return () => ipcRenderer.removeListener('pet:bubble', listener)
  }
} satisfies PetBridge)
