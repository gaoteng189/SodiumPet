import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { petAsset } from '../platform/host'
import { applyAppTheme, resolveTheme } from '../platform/theme'
import './music.css'

interface Track {
  name: string
  file: string
}

interface MusicList {
  dir: string
  dirs?: Array<{ path: string; name: string }>
  tracks: Track[]
}

interface LrcLine {
  t: number
  text: string
}

function parseLrc(raw: string): LrcLine[] {
  const out: LrcLine[] = []
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)/)
    if (!m) continue
    const t = Number(m[1]) * 60 + Number(m[2]) + Number('0.' + (m[3] ?? '0'))
    const text = m[4].trim()
    if (text) out.push({ t, text })
  }
  return out.sort((a, b) => a.t - b.t)
}

export default function Music(): React.ReactElement {
  const [dir, setDir] = useState('')
  const [dirs, setDirs] = useState<Array<{ path: string; name: string }>>([])
  const [tracks, setTracks] = useState<Track[]>([])
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [time, setTime] = useState(0)
  const [lrc, setLrc] = useState<LrcLine[]>([])
  const [theme, setTheme] = useState('night')
  const [base, setBase] = useState('')
  const [volume, setVolume] = useState(0.8)
  const [playlist, setPlaylist] = useState<Track[]>([])
  const [myOnly, setMyOnly] = useState(false)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const current = tracks[idx]
  const inMyList = (file: string): boolean => playlist.some((t) => t.file === file)

  const currentLine = useMemo(() => {
    if (lrc.length === 0) return ''
    let line = ''
    for (const l of lrc) {
      if (l.t <= time + 0.15) line = l.text
      else break
    }
    return line
  }, [lrc, time])

  useEffect(() => {
    api()?.setPanelTitle('本地音乐')
    void api()?.getConfig().then((c) => {
      applyAppTheme(c)
      setTheme(resolveTheme(c))
    })
    const offCfg = api()?.onConfig((c) => {
      applyAppTheme(c)
      setTheme(resolveTheme(c))
    })
    void api()?.getMusicBase().then(setBase)
    void api()?.getMusicPlaylist().then(setPlaylist)
    void api()
      ?.listMusic()
      .then((d) => {
        setDir(d.dir)
        setDirs(d.dirs ?? [])
        setTracks(d.tracks)
      })
    const offList = api()?.onMusicList((d) => {
      applyList(d)
      setIdx(0)
    })
    return () => {
      offList?.()
      offCfg?.()
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume
  }, [volume, current?.file])

  const groups = useMemo(() => {
    const map = new Map<string, Track[]>()
    const src = myOnly ? playlist : tracks
    for (const t of src) {
      // 目录名是 encodeURIComponent 过的，显示前要解码，否则出现 %E7%BA%AF 这种乱码
      const rawDir = t.file.includes('/') ? t.file.slice(0, t.file.lastIndexOf('/')) : ''
      let dir = '（根目录）'
      if (rawDir) {
        try {
          dir = rawDir.split('/').map((seg) => decodeURIComponent(seg)).join(' / ')
        } catch {
          dir = rawDir
        }
      }
      const arr = map.get(dir) ?? []
      arr.push(t)
      map.set(dir, arr)
    }
    return Array.from(map.entries())
  }, [tracks, playlist, myOnly])

  // 切歌时加载歌词
  useEffect(() => {
    if (!current) {
      setLrc([])
      return
    }
    void api()
      ?.getLyric(current.file)
      .then((raw) => setLrc(raw ? parseLrc(raw) : []))
      .catch(() => setLrc([]))
  }, [current?.file])

  // 播放状态同步到歌词浮窗
  useEffect(() => {
    api()?.sendMusicNow({
      title: current ? current.name : '',
      line: currentLine || (current ? '♪ 纯音乐 / 暂无歌词' : ''),
      playing
    })
  }, [current, currentLine, playing])

  function playTrack(i: number): void {
    setIdx(i)
    setTime(0)
    window.setTimeout(() => {
      const el = audioRef.current
      if (el) {
        el.currentTime = 0
        void el.play().catch(() => undefined)
      }
    }, 60)
  }

  function applyList(d: MusicList): void {
    setDir(d.dir)
    setDirs(d.dirs ?? [])
    setTracks(d.tracks)
  }

  function toggle(): void {
    const el = audioRef.current
    if (!el || !current) return
    if (playing) el.pause()
    else void el.play().catch(() => undefined)
  }

  function next(): void {
    if (tracks.length === 0) return
    if (shuffle) {
      playTrack(Math.floor(Math.random() * tracks.length))
      return
    }
    playTrack((idx + 1) % tracks.length)
  }

  function prev(): void {
    if (tracks.length === 0) return
    playTrack((idx - 1 + tracks.length) % tracks.length)
  }

  return (
    <div className="music">
      <header className="music-head">
        <div className="music-title">
          本地音乐 <span className="music-count">共 {tracks.length} 首</span>
        </div>
        <div className="music-actions">
          <button className="mini" onClick={() => void api()?.chooseMusicDir().then(applyList)}>
            添加音乐文件夹
          </button>
          <button className="mini" onClick={() => api()?.openLyric()}>
            歌词浮窗
          </button>
          <button className="icon-btn" onClick={() => window.close()} title="关闭">
            ✕
          </button>
        </div>
      </header>

      <div className="music-body">
        <section className="music-main">
          <div className="music-now">
            <div className="music-now-title">{current ? current.name : '还没有选择歌曲'}</div>
            <div className="music-now-dir">
            {dirs.length === 0 && '（点右上角添加音乐文件夹）'}
            {dirs.map((d) => (
              <span key={d.path} className="music-dir-chip" title={d.path}>
                {d.name}
                <button
                  className="music-dir-x"
                  title="移除这个文件夹"
                  onClick={() => void api()?.removeMusicDir(d.path).then(applyList)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
            <div className="music-lyric">{currentLine || (lrc.length === 0 ? '暂无歌词（可用同名 .lrc 文件）' : '...')}</div>
          </div>

          <div className="music-controls">
            <button className="ctl" onClick={prev} title="上一首">
              ⏮
            </button>
            <button className="ctl ctl-main" onClick={toggle} title="播放/暂停">
              {playing ? '⏸' : '▶'}
            </button>
            <button className="ctl" onClick={next} title="下一首">
              ⏭
            </button>
            <button
              className={'ctl' + (loop ? ' on' : '')}
              onClick={() => {
                const v = !loop
                setLoop(v)
                if (audioRef.current) audioRef.current.loop = v
              }}
              title="循环播放"
            >
              🔁
            </button>
            <button
              className={'ctl' + (shuffle ? ' on' : '')}
              onClick={() => setShuffle(!shuffle)}
              title="随机播放"
            >
              🔀
            </button>
          </div>

          <div className="music-volume">
            <span>🔊</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </div>

          <div className="music-progress">
            <span>{Math.floor(time / 60)}:{String(Math.floor(time % 60)).padStart(2, '0')}</span>
            <input
              type="range"
              min={0}
              max={audioRef.current?.duration || 0}
              step={0.1}
              value={time}
              onChange={(e) => {
                const v = Number(e.target.value)
                setTime(v)
                if (audioRef.current) audioRef.current.currentTime = v
              }}
            />
            <span>
              {isFinite(audioRef.current?.duration ?? NaN)
                ? Math.floor((audioRef.current?.duration ?? 0) / 60) +
                  ':' +
                  String(Math.floor((audioRef.current?.duration ?? 0) % 60)).padStart(2, '0')
                : '--:--'}
            </span>
          </div>

          {current && (
            <audio
              ref={audioRef}
              src={
                base
                  ? base + current.file.split('/').map(encodeURIComponent).join('/')
                  : petAsset('pet://music/' + current.file.split('/').map(encodeURIComponent).join('/'))
              }
              loop={loop}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => setTime((e.target as HTMLAudioElement).currentTime)}
              onEnded={() => {
                if (!loop) next()
              }}
            />
          )}
        </section>

        <aside className="music-list">
          <div className="music-list-head">
            <span>{myOnly ? '我的列表' : '播放列表'}</span>
            <button className="mini" onClick={() => setMyOnly(!myOnly)}>
              {myOnly ? '全部歌曲' : '我的列表(' + playlist.length + ')'}
            </button>
          </div>
          <div className="list">
            {(myOnly ? playlist : tracks).length === 0 && (
              <div className="empty">
                {myOnly ? '还没有收藏歌曲（点歌曲右边的 ☆）' : '这个文件夹里没有音频文件'}
              </div>
            )}
            {groups.map(([dirName, list]) => (
              <div className="music-group" key={dirName}>
                <button
                  className="music-group-head"
                  onClick={() =>
                    setCollapsed((s) => ({ ...s, [dirName]: !s[dirName] }))
                  }
                >
                  <span className="music-group-arrow">{collapsed[dirName] ? '▸' : '▾'}</span>
                  {dirName}
                  <span className="music-group-count">{list.length}</span>
                </button>
                {!collapsed[dirName] &&
                  list.map((t) => {
                    const realIdx = tracks.findIndex((x) => x.file === t.file)
                    return (
                      <div
                        key={t.file}
                        className={'row music-row' + (realIdx === idx ? ' on' : '')}
                      >
                        <span
                          className="music-row-name"
                          onClick={() => {
                            if (realIdx >= 0) playTrack(realIdx)
                          }}
                        >
                          {t.name}
                        </span>
                        <button
                          className="icon-btn small"
                          title={inMyList(t.file) ? '从我的列表移除' : '加入我的列表'}
                          onClick={() => {
                            if (inMyList(t.file)) {
                              void api()?.removeMusicPlaylist(t.file).then(setPlaylist)
                            } else {
                              void api()?.addMusicPlaylist({ name: t.name, file: t.file }).then(setPlaylist)
                            }
                          }}
                        >
                          {inMyList(t.file) ? '★' : '☆'}
                        </button>
                      </div>
                    )
                  })}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
