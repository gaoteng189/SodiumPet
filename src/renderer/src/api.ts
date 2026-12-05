import type { ActionResult, PetConfig, PetSave } from '../../shared/petState'
import type { LlmConfig } from '../../shared/llm'
import type { FileMeta, PhotoMeta } from '../../shared/media'

export interface PetApi {
  platform: string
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
  checkUpdate?: () => Promise<{ ok: boolean; current?: string; latest?: string; url?: string; newer?: boolean; error?: string }>
  openUpdate?: (url: string) => void
  previewSkin?: (id: string) => void
  onFlavor: (cb: (f: 'chemistry' | 'normal') => void) => () => void
  previewEvent: (id: string) => Promise<{ ok: boolean; error?: string }>
  chooseDataDir: () => Promise<{ ok: boolean; target?: string; error?: string; canceled?: boolean; skipped?: string[] }>
  relaunchApp: () => void
  openDataDir: () => void
  openDetail: () => void
  /** 安卓：打开全屏 AI 对话页 */
  openChat?: () => void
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
    cb: (p: {
      dir: string
      dirs?: Array<{ path: string; name: string }>
      tracks: Array<{ name: string; file: string; dirName?: string }>
    }) => void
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
  createProfile: (name: string, skinId: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  renameProfile: (id: string, name: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  renameSkin: (id: string, name: string) => Promise<Array<{ id: string; name: string; active: boolean }>>
  delProfile: (id: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  switchProfile: (id: string) => Promise<Array<{ id: string; name: string; active: boolean; level: string }>>
  onLook: (cb: (p: { x: number; y: number; inside?: boolean }) => void) => () => void
  onSkins: (cb: (list: Array<{ id: string; name: string; active: boolean }>) => void) => () => void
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
  /** 安卓：系统文件选择器导入文件袋 */
  importFiles?: () => Promise<FileMeta[]>
  getBubble: () => Promise<{ text: string; duration: number; at: number } | null>
  /** 安卓：对话记录与流式事件 */
  getChatLog?: () => Promise<Array<{ role: 'user' | 'assistant'; text: string; at: number }>>
  onChat?: (
    cb: (m: { event: 'user' | 'start' | 'chunk' | 'end' | 'error' | 'clear'; text?: string }) => void
  ) => () => void
  clearChat?: () => Promise<void>
}

declare global {
  interface Window {
    pet?: PetApi
  }
}

export function api(): PetApi | undefined {
  return window.pet
}
