import React from 'react'
import { createRoot } from 'react-dom/client'
import { initPlatform } from './platform/bridge'
import { watchSystemTheme } from './platform/theme'
import { applyCatalog } from '../../shared/catalog'
import { ITEMS, JOBS } from '../../shared/petState'
import { mergeCatalog, type ModFile } from '../../shared/mod'
import { petAsset } from './platform/host'
import './style.css'
import './theme-m3.css'

const view = new URLSearchParams(window.location.search).get('view')
document.body.dataset.view = view ?? 'pet'

/** 每个窗口只加载自己的界面代码，避免面板去解析编辑器/音乐/引擎那一大包 */
async function pick(): Promise<React.ComponentType> {
  switch (view) {
    case 'panel':
      return (await import('./panel/Panel')).default
    case 'bubble':
      return (await import('./bubble/Bubble')).default
    case 'menu':
      return (await import('./menu/Menu')).default
    case 'chat':
      return (await import('./chat/ChatBar')).default
    case 'chat-page':
      return (await import('./mobilechat/MobileChat')).default
    case 'chatlog':
      return (await import('./chatlog/ChatLog')).default
    case 'storage':
      return (await import('./storage/Storage')).default
    case 'detail':
      return (await import('./detail/Detail')).default
    case 'editor':
      return (await import('./editor/Editor')).default
    case 'music':
      return (await import('./music/Music')).default
    case 'lyric':
      return (await import('./lyric/Lyric')).default
    default:
      return (await import('./App')).default
  }
}

async function loadCatalog(): Promise<void> {
  try {
    const r = await fetch(petAsset('pet://data/catalog.json'))
    if (r.ok) applyCatalog(await r.json())
  } catch {
    /* 没有自定义目录就用内置数据 */
  }
  // MOD：叠加在 catalog 之后
  try {
    const mods: string[] = (await window.pet?.getMods?.()) ?? []
    if (mods.length === 0) return
    let base = {
      items: ITEMS.map((x) => ({ ...x })),
      jobs: JOBS.map((x) => ({ ...x }))
    }
    for (const f of mods) {
      try {
        const res = await fetch(petAsset('pet://data/mods/' + encodeURIComponent(f)))
        if (!res.ok) continue
        const mod = (await res.json()) as ModFile
        base = mergeCatalog(base, mod)
      } catch {
        /* 单个 mod 失败不影响启动 */
      }
    }
    ITEMS.length = 0
    for (const it of base.items) ITEMS.push(it)
    JOBS.length = 0
    for (const j of base.jobs) JOBS.push(j)
  } catch {
    /* 忽略 */
  }
}

async function boot(): Promise<void> {
  await initPlatform()
  watchSystemTheme()
  const lightViews = ['bubble', 'menu', 'chat', 'storage', 'music', 'lyric']
  if (!view || !lightViews.includes(view)) await loadCatalog()
  const Comp = await pick()
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <Comp />
    </React.StrictMode>
  )
  document.getElementById('boot')?.remove()
}

void boot()
