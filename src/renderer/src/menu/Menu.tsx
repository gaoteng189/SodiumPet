import { useEffect, useState } from 'react'
import { api } from '../api'
import { applyAppTheme } from '../platform/theme'
import { petAsset } from '../platform/host'
import { iconUrl } from '../ui/iconUrl'
import type { PetSave } from '../../../shared/petState'
import './menu.css'

type Cat = 'feed' | 'panel' | 'interact' | 'shop' | 'settings'

interface SubItem {
  label: string
  tab?: string
  arg?: string
  action?: 'sleep' | 'storage' | 'editor' | 'music' | 'quit' | 'canceljob' | 'chatwindow' | 'detail'
}

const CATS: Array<{ id: Cat; label: string }> = [
  { id: 'feed', label: '投喂' },
  { id: 'panel', label: '面板' },
  { id: 'interact', label: '互动' },
  { id: 'shop', label: '试剂店' },
  { id: 'settings', label: '设置' }
]

export default function Menu(): React.ReactElement {
  const [cat, setCat] = useState<Cat | null>(null)
  const [flavor, setFlavor] = useState<'chemistry' | 'normal'>('chemistry')
  const [tabIcons, setTabIcons] = useState<Record<string, string>>({})
  const [state, setState] = useState<PetSave | null>(null)

  useEffect(() => {
    const applyTheme = (c: {
      theme: string
      accent: string
      tabIcons?: Record<string, string>
    }): void => {
      setTabIcons(c.tabIcons ?? {})
      applyAppTheme(c as never)
    }
    void api()?.getConfig().then((c2) => {
      applyTheme(c2)
      const offFlavor = api()?.onFlavor((f) => setFlavor(f === 'normal' ? 'normal' : 'chemistry'))
      void api()?.getFlavor().then((f) => setFlavor(f === 'normal' ? 'normal' : 'chemistry')).catch(() => setFlavor('chemistry'))
      return () => offFlavor?.()
      const skinId = (c2 as { currentSkin?: string }).currentSkin || 'xiaona'
      void fetch(petAsset('pet://skins/' + skinId + '/skin.json'))
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => setFlavor(m && m.flavor === 'normal' ? 'normal' : 'chemistry'))
        .catch(() => setFlavor('chemistry'))
    })
    const offCfg = api()?.onConfig(applyTheme)
    const a = api()
    void a?.getState().then(setState)
    const off = a?.onState(setState)
    return () => {
      off?.()
      offCfg?.()
    }
  }, [])

  const sleeping = !!state?.sleeping
  const catIdx = cat ? CATS.findIndex((x) => x.id === cat) : 0
  const subLeft = Math.min(264, Math.max(4, 4 + catIdx * 78.4 + 39.2 - 66))

  const submenus: Record<Cat, SubItem[]> = {
    feed: [
      { label: flavor === 'normal' ? '吃饭' : '吃饭', tab: 'shop', arg: 'meal' },
      { label: flavor === 'normal' ? '喝水' : '喝石蜡油', tab: 'shop', arg: 'drink' },
      { label: flavor === 'normal' ? '日用品' : '耗材', tab: 'shop', arg: 'drug' },
      { label: '礼物', tab: 'shop', arg: 'gift' },
      { label: '背包', tab: 'feed' }
    ],
    panel: [
      { label: '状态', tab: 'panel' },
      { label: '详细', action: 'detail' },
      { label: '任务', tab: 'interact' },
      { label: '资料库', action: 'storage' }
    ],
    interact: [
      ...(state?.job ? [{ label: '取消当前活动', action: 'canceljob' } as SubItem] : []),
      { label: sleeping ? '叫醒' : '睡觉', action: 'sleep' },
      { label: '学习', tab: 'interact', arg: 'study' },
      { label: '工作', tab: 'interact', arg: 'work' },
      { label: '玩耍', tab: 'interact', arg: 'play' },
      { label: '听歌', action: 'music' },
      { label: '对话窗口', action: 'chatwindow' }
    ],
    shop: [{ label: flavor === 'normal' ? '商店' : '试剂店', tab: 'shop' }],
    settings: [
      { label: '图形', tab: 'settings', arg: 'graphic' },
      { label: '角色', tab: 'settings', arg: 'role' },
      { label: '存档', tab: 'settings', arg: 'save' },
      { label: 'AI', tab: 'settings', arg: 'ai' },
      { label: '图库', tab: 'photos' },
      { label: '资料库', action: 'storage' },
      { label: '编辑模式', action: 'editor' },
      { label: '退出桌宠', action: 'quit' }
    ]
  }

  function run(item: SubItem): void {
    api()?.hideMenu()
    if (item.action === 'sleep') {
      void api()?.action('sleep')
      return
    }
    if (item.action === 'storage') {
      api()?.openStorage()
      return
    }
    if (item.action === 'editor') {
      api()?.openEditor()
      return
    }
    if (item.action === 'canceljob') {
      void api()?.action('canceljob')
      return
    }
    if (item.action === 'detail') {
      api()?.openDetail()
      return
    }
    if (item.action === 'music') {
      api()?.openMusic()
      return
    }
    if (item.action === 'chatwindow') {
      api()?.openChatLog()
      return
    }
    if (item.action === 'quit') {
      api()?.quit()
      return
    }
    if (item.tab) api()?.openPanelAt(item.tab, item.arg)
  }

  return (
    <div
      className="menu-root"
      onContextMenu={(e) => {
        e.preventDefault()
        api()?.toggleMenu()
      }}
    >
      {cat && (
        <div className="submenu" style={{ left: subLeft }}>
          {submenus[cat].map((item) => (
            <button
              key={item.label}
              className="submenu-item"
              onClick={() => run(item)}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="menu-bar">
        {CATS.map((c) => (
          <button
            key={c.id}
            className={`menu-item ${cat === c.id ? 'on' : ''}`}
            onClick={() => {
              if (c.id === 'shop') {
                run({ label: flavor === 'normal' ? '商店' : '试剂店', tab: 'shop' })
                return
              }
              setCat((prev) => (prev === c.id ? null : c.id))
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {tabIcons[c.id] && <img className="tab-icon" src={iconUrl(tabIcons[c.id])} alt="" />}
            {c.id === 'shop' && flavor === 'normal' ? '商店' : c.label}
          </button>
        ))}
      </div>
    </div>
  )
}
