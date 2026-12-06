"""主站页面：把发布清单渲染成浏览器能看的下载页。

只依赖标准库，由 server.py 在 `GET /` 时调用。页面是自包含的（内联 CSS、内联 SVG 图标），
图片走 `/assets/` 下的 WebP，因此 CSP 可以收得很紧（只允许 self 与 data:）。

设计约束（改动时请保持）：
- 中文不做负字距；正文 16px/1.75，标题 600 字重。
- 四级表面色阶 + 1px 内高光，深度靠阴影与边框，不靠大跳色。
- 强调色只给主按钮；链接/焦点用冷色，避免两套饱和色互相抢。
- 动效只动 transform/opacity，且尊重 prefers-reduced-motion。
"""

from __future__ import annotations

import html
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterable
from urllib.parse import quote

DEFAULT_SITE: dict[str, Any] = {
    "name": "小钠桌宠",
    "tagline": "跑在 Android 手机上的 Live2D 桌宠：化学元素拟人世界观、经济与任务系统、"
    "本地音乐播放器、成就、知识库，以及可自定义的界面图标。",
    "repoUrl": "https://github.com/gaoteng189/SodiumPet",
    "upstreamUrl": "https://github.com/Tian-XiaRi/SodiumPet",
    "panUrl": "https://1820211945.share.123pan.cn/123pan/ofYojv-0rEZh",
    "historyLimit": 10,
    "heroImage": "xiaona-hero.webp",
    "appIcon": "icon.webp",
    "installNote": "同一个证书签名，可直接覆盖升级；安装包会按清单里的 SHA-256 校验。",
}

FEATURES: list[tuple[str, str, str]] = [
    ("pet", "Live2D 桌宠", "原生 Cubism 渲染，可拖动、缩放、贴边吸附，也能导入自己的皮肤。"),
    ("flask", "化学元素拟人", "好感度、饱食度与氧化度随时间变化，工作和事件都会改写她的状态。"),
    ("music", "本地音乐", "导入多个音乐文件夹，按目录分组播放，同名 .lrc 歌词配浮窗。"),
    ("book", "知识库与联网搜索", "导入 .md/.txt 资料后按关键词检索注入对话，问句还能自动联网。"),
    ("palette", "自定义界面", "主题、主色、图标和面板都能改，配色随手可调。"),
    ("update", "在线更新", "应用内检查版本、下载并校验，装过老版本即可覆盖。"),
]

ICONS: dict[str, str] = {
    "pet": '<rect x="7" y="2.6" width="10" height="18.8" rx="2.6"/><path d="M10.8 5.6h2.4"/>',
    "flask": '<path d="M9.6 3h4.8"/><path d="M10.5 3v5.3L6.5 16a3 3 0 0 0 2.7 4.3h5.6a3 3 0 0 0 2.7-4.3l-4-7.7V3"/>'
    '<path d="M8.4 14.4h7.2"/>',
    "music": '<path d="M9.2 17.4V6.3l8.6-1.9v11.1"/><circle cx="6.6" cy="18.1" r="2.6"/>'
    '<circle cx="15.2" cy="16" r="2.6"/>',
    "book": '<path d="M4.6 4.6h5.7a2.8 2.8 0 0 1 2.8 2.8v12a2.8 2.8 0 0 0-2.8-2.8H4.6z"/>'
    '<path d="M19.4 4.6h-5.7a2.8 2.8 0 0 0-2.8 2.8v12a2.8 2.8 0 0 1 2.8-2.8h5.7z"/>',
    "palette": '<path d="M12 20.2a8.2 8.2 0 1 1 8.2-8.2c0 2.3-1.9 3.1-3.5 3.1h-1.4a2 2 0 0 0-1.2 3.6 1.7 1.7 0 0 1-2.1 1.5z"/>'
    '<circle cx="8.7" cy="10.6" r=".95"/><circle cx="12" cy="8" r=".95"/><circle cx="15.3" cy="10.2" r=".95"/>',
    "update": '<path d="M12 3.6v9.6"/><path d="M8.4 9.8 12 13.4l3.6-3.6"/>'
    '<path d="M4.6 15.6v2.1a2.7 2.7 0 0 0 2.7 2.7h9.4a2.7 2.7 0 0 0 2.7-2.7v-2.1"/>',
    "download": '<path d="M12 4.2v10.4"/><path d="M7.9 10.5 12 14.6l4.1-4.1"/>'
    '<path d="M4.8 17.2v1.6a2.4 2.4 0 0 0 2.4 2.4h9.6a2.4 2.4 0 0 0 2.4-2.4v-1.6"/>',
    "external": '<path d="M10.5 5.4H6.2a2 2 0 0 0-2 2v10.4a2 2 0 0 0 2 2h10.4a2 2 0 0 0 2-2v-4.3"/>'
    '<path d="M14.4 4.4h5.2v5.2"/><path d="M19.6 4.4 12 12"/>',
    "clock": '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.6V12l3.1 1.9"/>',
}

FAVICON = (
    "data:image/svg+xml,"
    "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
    "%3Crect width='64' height='64' rx='15' fill='%23ffd54a'/%3E"
    "%3Ctext x='32' y='44' font-family='Segoe UI,Arial' font-size='29' font-weight='700'"
    " text-anchor='middle' fill='%2320180a'%3ENa%3C/text%3E%3C/svg%3E"
)

CSS = """*,*::before,*::after{box-sizing:border-box}

/* 主题令牌：默认日间，[data-theme="night"] 覆盖为夜间 */
:root{
  --bg:#f5f7fb;--bg-tint:#e9eef7;
  --s1:#ffffff;--s2:#f3f5fa;--s3:#e8ecf5;
  --line:rgba(17,24,39,.10);--line-2:rgba(17,24,39,.18);
  --text:#111827;--muted:#4b5567;--muted-2:#6a7488;
  --notes-ink:#374151;--code-ink:#334155;
  --accent:#ffc629;--accent-2:#f0a800;--accent-strong:#8a5b00;--accent-ink:#241a02;
  --link:#0b63c5;
  --tile-bg:rgba(17,24,39,.04);--chip-bg:rgba(17,24,39,.05);
  --hover:rgba(17,24,39,.045);
  --header-bg:rgba(245,247,251,.78);
  --badge-bg:rgba(255,255,255,.92);--badge-ink:#111827;
  --glow-a:rgba(255,198,41,.30);--glow-b:rgba(64,150,255,.18);
  --stage-disc:radial-gradient(circle,rgba(255,198,41,.30),rgba(96,165,250,.16) 58%,transparent 76%);
  --art-shadow:drop-shadow(0 22px 34px rgba(17,24,39,.20));
  --shadow-1:0 1px 2px rgba(17,24,39,.05),0 10px 26px -16px rgba(17,24,39,.30);
  --shadow-2:0 2px 6px rgba(17,24,39,.08),0 20px 44px -20px rgba(17,24,39,.34);
  --cta-shadow:0 1px 0 rgba(255,255,255,.55) inset,0 10px 24px -12px rgba(240,168,0,.55);
  --cta-shadow-hover:0 1px 0 rgba(255,255,255,.6) inset,0 16px 30px -14px rgba(240,168,0,.65);
  --r-sm:10px;--r-md:14px;--r-lg:20px;
  --ease-out:cubic-bezier(.16,1,.3,1);--ease-state:cubic-bezier(.2,0,0,1);
  color-scheme:light;
}
[data-theme="night"]{
  --bg:#070a12;--bg-tint:#0b1020;
  --s1:#0d1320;--s2:#141c2c;--s3:#1c2639;
  --line:rgba(255,255,255,.10);--line-2:rgba(255,255,255,.16);
  --text:#e9edf8;--muted:#98a2bb;--muted-2:#818da8;
  --notes-ink:#c9d3ea;--code-ink:#d3dcf0;
  --accent:#ffd54a;--accent-2:#ffc22e;--accent-strong:#ffd54a;--accent-ink:#20180a;
  --link:#6fc8ff;
  --tile-bg:rgba(255,255,255,.05);--chip-bg:rgba(255,255,255,.05);
  --hover:rgba(255,255,255,.05);
  --header-bg:rgba(7,10,18,.72);
  --badge-bg:rgba(13,19,32,.9);--badge-ink:#e9edf8;
  --glow-a:rgba(255,213,74,.16);--glow-b:rgba(111,200,255,.14);
  --stage-disc:radial-gradient(circle,rgba(255,213,74,.26),rgba(111,200,255,.14) 56%,transparent 74%);
  --art-shadow:drop-shadow(0 26px 42px rgba(0,0,0,.55));
  --shadow-1:inset 0 1px 0 rgba(255,255,255,.07),0 1px 2px rgba(0,0,0,.35),
             0 12px 32px -12px rgba(0,0,0,.6);
  --shadow-2:inset 0 1px 0 rgba(255,255,255,.09),0 2px 4px rgba(0,0,0,.4),
             0 20px 48px -16px rgba(0,0,0,.7);
  --cta-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 8px 24px -10px rgba(255,198,46,.75);
  --cta-shadow-hover:0 1px 0 rgba(255,255,255,.4) inset,0 14px 32px -12px rgba(255,198,46,.9);
  color-scheme:dark;
}

html{-webkit-text-size-adjust:100%}
body{
  margin:0;background:var(--bg);color:var(--text);
  font-family:"Inter",system-ui,-apple-system,"Segoe UI","PingFang SC","Hiragino Sans GB",
              "Microsoft YaHei","Noto Sans SC",sans-serif;
  font-size:16px;line-height:1.75;font-weight:400;
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
  transition:background-color .2s var(--ease-state),color .2s var(--ease-state);
}
h1,h2,h3{font-weight:600;text-wrap:balance;margin:0}
p{margin:0}
a{color:inherit}
img{max-width:100%;height:auto}
.wrap{width:min(1120px,100% - 40px);margin-inline:auto}
.skip{
  position:absolute;left:-9999px;top:0;z-index:60;padding:10px 16px;border-radius:0 0 10px 0;
  background:var(--accent);color:var(--accent-ink);font-size:14px;font-weight:600;
}
.skip:focus{left:0}
:focus-visible{outline:2px solid var(--link);outline-offset:3px;border-radius:6px}

/* 背景：两团柔光 + 轻微渐变，只为了给底色一点层次 */
.aurora{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}
.aurora::before,.aurora::after{content:"";position:absolute;border-radius:50%;filter:blur(72px)}
.aurora::before{
  width:44vw;height:44vw;min-width:420px;min-height:420px;left:-8vw;top:-14vw;
  background:radial-gradient(circle,var(--glow-a),transparent 70%);
}
.aurora::after{
  width:46vw;height:46vw;min-width:440px;min-height:440px;right:-10vw;top:-6vw;
  background:radial-gradient(circle,var(--glow-b),transparent 70%);
}
.vignette{
  position:fixed;inset:0;z-index:0;pointer-events:none;
  background:linear-gradient(180deg,transparent 55%,var(--bg) 100%);
}

/* 顶栏 */
.site-head{
  position:sticky;top:0;z-index:20;background:var(--header-bg);
  backdrop-filter:blur(14px) saturate(150%);-webkit-backdrop-filter:blur(14px) saturate(150%);
  border-bottom:1px solid var(--line);
}
.site-head .wrap{display:flex;align-items:center;gap:16px;height:64px;flex-wrap:nowrap}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;min-width:0;flex:0 0 auto}
.brand img{width:34px;height:34px;border-radius:10px;box-shadow:0 0 0 1px var(--line-2)}
.brand .mark{
  display:grid;place-items:center;width:34px;height:34px;border-radius:10px;
  background:linear-gradient(150deg,#ffd54a,#ffb020);color:#20180a;
  font-size:13px;font-weight:700;letter-spacing:.02em;
}
.brand-txt{display:flex;flex-direction:column;line-height:1.2;min-width:0}
.brand-txt b{font-size:15px;font-weight:600;white-space:nowrap}
.brand-txt i{font-style:normal;font-size:11.5px;color:var(--muted);white-space:nowrap}
.nav{display:flex;align-items:center;gap:4px;margin-left:auto;flex-wrap:wrap}
.nav a{
  padding:7px 11px;border-radius:999px;text-decoration:none;font-size:14px;color:var(--muted);
  transition:color .12s var(--ease-state),background-color .12s var(--ease-state);
}
.nav a:hover{color:var(--text);background:var(--hover)}
.theme-toggle{
  display:inline-grid;place-items:center;width:36px;height:36px;padding:0;margin-left:4px;
  border-radius:999px;border:1px solid var(--line);background:var(--s1);color:var(--muted);
  box-shadow:var(--shadow-1);cursor:pointer;
  transition:color .12s var(--ease-state),border-color .12s var(--ease-state),
             background-color .12s var(--ease-state),transform .12s var(--ease-state);
}
.theme-toggle:hover{color:var(--text);border-color:var(--line-2);transform:translateY(-1px)}
.theme-toggle svg{width:17px;height:17px}
.theme-toggle[hidden]{display:none}
.icon-moon{display:none}
[data-theme="night"] .icon-sun{display:none}
[data-theme="night"] .icon-moon{display:block}

/* 首屏 */
main{position:relative;z-index:1}
.hero{
  display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);
  align-items:center;gap:clamp(32px,5vw,64px);
  padding-block:clamp(36px,4.5vw,60px) clamp(12px,2vw,24px);
}
.eyebrow{
  display:inline-flex;align-items:center;gap:8px;
  margin:0 0 14px;padding:5px 12px 5px 10px;border-radius:999px;
  border:1px solid var(--line);background:var(--s1);
  font-size:12.5px;color:var(--muted);letter-spacing:.02em;
  box-shadow:var(--shadow-1);
}
.dot{width:6px;height:6px;border-radius:50%;background:var(--accent);
  box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent)}
h1{font-size:clamp(2.25rem,1.7rem + 2.6vw,3.5rem);line-height:1.25;letter-spacing:.01em}
.lead{
  margin:16px 0 0;max-width:34em;font-size:17px;line-height:1.8;color:var(--muted);
}
.cta{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch;margin-top:30px}
.btn{
  display:inline-flex;align-items:center;gap:10px;min-height:52px;padding:0 22px;
  border-radius:var(--r-md);border:1px solid transparent;text-decoration:none;
  transition:transform .16s var(--ease-state),box-shadow .16s var(--ease-state),
             border-color .16s var(--ease-state),background-color .16s var(--ease-state);
}
.btn svg{width:20px;height:20px;flex:none}
.btn-primary{
  background:linear-gradient(160deg,#ffd967,var(--accent-2));color:var(--accent-ink);
  font-weight:600;box-shadow:var(--cta-shadow);
}
.btn-primary:hover{transform:translateY(-2px);box-shadow:var(--cta-shadow-hover)}
.btn-primary .label{font-size:16px;line-height:1.25}
.btn-primary .sub{display:block;font-size:12.5px;font-weight:500;opacity:.72}
.btn-ghost{
  background:var(--s1);border-color:var(--line);color:var(--text);font-size:14.5px;
  box-shadow:var(--shadow-1);
}
.btn-ghost:hover{transform:translateY(-2px);background:var(--s2);border-color:var(--line-2);
  box-shadow:var(--shadow-2)}
.trust{margin-top:18px;font-size:13px;line-height:1.7;color:var(--muted-2);max-width:36em}

/* 角色立绘本身就是视觉主体，UI 保持安静：立绘透明底，直接浮在背景上 */
.stage{position:relative;justify-self:center;display:grid;place-items:center;width:min(440px,100%)}
.stage::before{
  content:"";position:absolute;inset:8% 6%;border-radius:50%;z-index:0;
  background:var(--stage-disc);filter:blur(26px);
}
.stage img{position:relative;z-index:1;display:block;width:100%;height:auto;filter:var(--art-shadow)}
.badge{
  position:absolute;z-index:2;display:inline-flex;align-items:center;gap:6px;
  padding:6px 12px;border-radius:999px;font-size:12.5px;font-weight:600;
  background:var(--badge-bg);border:1px solid var(--line-2);color:var(--badge-ink);
  box-shadow:0 8px 20px -12px rgba(17,24,39,.55);backdrop-filter:blur(8px);
}
.badge-v{top:2%;left:-2%;transform:rotate(-4deg);color:var(--accent-strong)}
.badge-s{bottom:4%;right:-3%;transform:rotate(3deg);font-weight:500;color:var(--muted)}

/* 区块 */
.section{padding-block:clamp(40px,5vw,64px);scroll-margin-top:88px}
.sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px;
  margin-bottom:24px;flex-wrap:wrap}
h2{font-size:clamp(1.5rem,1.25rem + 1.1vw,2rem);line-height:1.35;letter-spacing:.01em}
.sec-head .hint{margin:0;font-size:13.5px;color:var(--muted-2)}
.card{
  background:var(--s1);border:1px solid var(--line);border-radius:var(--r-lg);
  box-shadow:var(--shadow-1);padding:clamp(20px,3vw,26px);
}
.card-head{display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap}
.card-head h3{font-size:16px;font-weight:600}
.chip{
  display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;
  font-size:12px;font-weight:500;letter-spacing:.01em;color:var(--muted);
  background:var(--chip-bg);border:1px solid var(--line);
}

/* 更新说明：正文在上，关键信息作横条铺在卡片底部 */
.notes{font-size:14.5px;line-height:1.8;color:var(--notes-ink)}
.notes > p{max-width:60em}
.notes p{margin:0 0 10px}
.notes-head{
  margin:18px 0 8px;font-size:14px;font-weight:600;color:var(--text);
  display:flex;align-items:center;gap:8px;
}
.notes-head::before{
  content:"";width:3px;height:14px;border-radius:2px;background:var(--accent-2);flex:none;
}
.notes-head:first-child{margin-top:0}
.notes-list{margin:0 0 12px;padding:0;list-style:none;display:grid;gap:7px}
.notes-list li{position:relative;padding-left:18px}
.notes-list li::before{
  content:"";position:absolute;left:4px;top:.72em;width:5px;height:5px;border-radius:50%;
  background:var(--muted-2);
}
details.more{margin-top:14px;border-top:1px solid var(--line);padding-top:14px}
details.more summary{
  cursor:pointer;font-size:13.5px;color:var(--link);list-style:none;
  display:inline-flex;align-items:center;gap:6px;min-height:32px;
}
details.more summary::-webkit-details-marker{display:none}
details.more summary::before{
  content:"";width:0;height:0;border-left:5px solid currentColor;
  border-top:4px solid transparent;border-bottom:4px solid transparent;
  transition:transform .2s var(--ease-state);
}
details.more[open] summary::before{transform:rotate(90deg)}
details.more summary:hover{text-decoration:underline}
details.more > *:first-of-type{margin-top:14px}
.facts{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px 24px;
  margin:24px 0 0;padding-top:20px;border-top:1px solid var(--line);
}
.facts > div{display:grid;gap:3px;min-width:0}
.facts dt{font-size:12px;color:var(--muted-2);letter-spacing:.02em}
.facts dd{margin:0;font-size:13.5px;color:var(--text)}
.facts .wide{grid-column:1 / -1}
.facts .mono{
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;line-height:1.5;
  color:var(--muted);overflow-wrap:anywhere;user-select:all;
}

/* 功能 */
.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}
.feature{
  padding:22px;border-radius:var(--r-md);border:1px solid var(--line);background:var(--s1);
  box-shadow:var(--shadow-1);
  transition:transform .16s var(--ease-state),border-color .16s var(--ease-state),
             box-shadow .16s var(--ease-state);
}
.feature:hover{transform:translateY(-2px);border-color:var(--line-2);box-shadow:var(--shadow-2)}
.tile{
  display:grid;place-items:center;width:40px;height:40px;margin-bottom:14px;
  border-radius:var(--r-sm);background:var(--tile-bg);border:1px solid var(--line);
  color:var(--text);
}
.tile svg{width:20px;height:20px}
.feature b{display:block;font-size:16.5px;font-weight:600;margin-bottom:6px}
.feature span{font-size:14px;line-height:1.7;color:var(--muted)}

/* 版本历史 */
.releases{
  list-style:none;margin:0;padding:0;overflow:hidden;
  border:1px solid var(--line);border-radius:var(--r-md);background:var(--s1);
  box-shadow:var(--shadow-1);
}
.release{
  display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:16px;
  padding:14px 20px;border-bottom:1px solid var(--line);
  transition:background-color .12s var(--ease-state);
}
.release:last-child{border-bottom:0}
.release:hover{background:var(--s2)}
.rel-main{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}
.rel-v{font-size:15px;font-weight:600}
.rel-time{font-size:13px;color:var(--muted-2);white-space:nowrap}
.rel-size{font-size:13px;color:var(--muted);white-space:nowrap}
.rel-get{
  display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 12px;
  border-radius:999px;border:1px solid var(--line);background:var(--s1);
  font-size:13px;color:var(--text);text-decoration:none;
  transition:border-color .12s var(--ease-state),background-color .12s var(--ease-state);
}
.rel-get svg{width:14px;height:14px}
.rel-get:hover{border-color:var(--line-2);background:var(--s2)}
.rel-gone{font-size:13px;color:var(--muted-2);white-space:nowrap}

/* 接口 */
.api{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.api li{
  display:grid;gap:4px;padding:14px 18px;border-radius:var(--r-md);
  border:1px solid var(--line);background:var(--s1);
}
.api b{
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13.5px;font-weight:500;
  color:var(--code-ink);overflow-wrap:anywhere;
}
.api span{font-size:13.5px;color:var(--muted)}
.assets{margin:16px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:8px}
.assets li{
  display:inline-flex;align-items:center;gap:8px;padding:5px 11px;border-radius:999px;
  border:1px solid var(--line);background:var(--s1);
  font-size:12.5px;color:var(--muted);overflow-wrap:anywhere;
}
.assets i{font-style:normal;color:var(--muted-2)}

/* 空状态 */
.empty{
  padding:28px;border-radius:var(--r-lg);border:1px dashed var(--line-2);
  background:var(--s1);color:var(--muted);font-size:14.5px;
}
.empty p + p{margin-top:8px}
.empty code{color:var(--text);font-family:ui-monospace,Consolas,monospace;font-size:13px}
.empty-simple{color:var(--muted);font-size:14.5px}

/* 页脚 */
.site-foot{position:relative;z-index:1;border-top:1px solid var(--line);margin-top:24px}
.foot-grid{
  display:grid;grid-template-columns:2fr 1fr 1fr;gap:32px;
  padding-block:clamp(36px,5vw,56px) 28px;
}
.foot-brand b{display:block;font-size:15px;font-weight:600;margin-bottom:8px}
.foot-brand p{font-size:13px;line-height:1.7;color:var(--muted-2);max-width:30em}
.foot-col h4{margin:0 0 10px;font-size:13px;font-weight:600;color:var(--text)}
.foot-col ul{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.foot-col a{font-size:13px;color:var(--muted);text-decoration:none}
.foot-col a:hover{color:var(--text);text-decoration:underline}
.foot-note{
  display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between;
  padding-block:16px 40px;border-top:1px solid var(--line);
  font-size:12.5px;color:var(--muted-2);
}
.foot-note span{display:inline-flex;align-items:center;gap:6px}

/* 动效 */
@media (prefers-reduced-motion:no-preference){
  .hero-copy > *,.stage,.section{animation:rise .32s var(--ease-out) both}
  .hero-copy > :nth-child(1){animation-delay:0ms}
  .hero-copy > :nth-child(2){animation-delay:60ms}
  .hero-copy > :nth-child(3){animation-delay:120ms}
  .hero-copy > :nth-child(4){animation-delay:180ms}
  .hero-copy > :nth-child(5){animation-delay:240ms}
  .stage{animation-delay:120ms}
  @keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}
  .btn:hover,.feature:hover,.theme-toggle:hover{transform:none}
}

/* 响应式 */
@media (max-width:900px){
  .hero{grid-template-columns:1fr;gap:40px}
  .stage{width:min(280px,66%)}
  .features{grid-template-columns:repeat(2,minmax(0,1fr))}
  .foot-grid{grid-template-columns:1fr 1fr;gap:24px}
  .facts{grid-template-columns:1fr 1fr;gap:14px 20px}
}
@media (max-width:640px){
  .wrap{width:calc(100% - 32px)}
  .brand-txt i{display:none}
  .nav a{padding:6px 9px;font-size:13px}
  .nav-ext{display:none}
  .sec-head{flex-direction:column;align-items:flex-start;gap:6px}
  .hero{padding-block:28px 8px}
  .feature{padding:18px}
  .features{grid-template-columns:1fr;gap:16px}
  .release{grid-template-columns:minmax(0,1fr) auto;padding:12px 16px}
  .rel-size{display:none}
  .foot-grid{grid-template-columns:1fr}
  .cta{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .cta .btn{flex:none;justify-content:center}
  .cta .btn-primary{grid-column:1 / -1}
  .btn-primary{justify-content:center}
}
"""


def esc(value: Any) -> str:
    """统一的转义出口，None 按空串处理。"""
    return html.escape("" if value is None else str(value), quote=True)


THEME_ICON_SUN = (
    '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    'stroke-width="1.7" stroke-linecap="round" aria-hidden="true">'
    '<circle cx="12" cy="12" r="4.1"/><path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2"/>'
    '<path d="M5.9 5.9 7.4 7.4M16.6 16.6l1.5 1.5M18.1 5.9 16.6 7.4M7.4 16.6l-1.5 1.5"/></svg>'
)
THEME_ICON_MOON = (
    '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2z"/></svg>'
)

THEME_SCRIPT = """
(function () {
  var root = document.documentElement;
  var KEY = 'sodiumpet-theme';
  try {
    if (localStorage.getItem(KEY) === 'night') root.setAttribute('data-theme', 'night');
  } catch (err) {}
  function sync(button) {
    var night = root.getAttribute('data-theme') === 'night';
    button.setAttribute('aria-pressed', night ? 'true' : 'false');
    button.setAttribute('aria-label', night ? '切换到日间主题' : '切换到夜间主题');
    button.setAttribute('title', night ? '切换到日间主题' : '切换到夜间主题');
  }
  window.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('theme-toggle');
    if (!button) return;
    button.hidden = false;
    sync(button);
    button.addEventListener('click', function () {
      var night = root.getAttribute('data-theme') === 'night';
      if (night) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', 'night');
      try { localStorage.setItem(KEY, night ? 'day' : 'night'); } catch (err) {}
      sync(button);
    });
  });
})();
"""


def icon(name: str, extra: str = "") -> str:
    body = ICONS.get(name, "")
    if not body:
        return ""
    return (
        f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" '
        f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"{extra}>{body}</svg>'
    )


def format_size(size: Any) -> str:
    try:
        value = float(size)
    except (TypeError, ValueError):
        return "—"
    if value <= 0:
        return "—"
    for unit in ("B", "KB", "MB", "GB"):
        if value < 1024 or unit == "GB":
            return f"{value:.0f} {unit}" if unit == "B" else f"{value:.1f} {unit}"
        value /= 1024
    return f"{value:.1f} GB"


def format_time(published: Any) -> str:
    """清单里的时间是 UTC（`2026-12-05T10:27:46Z`），页面上按 UTC+8 显示。"""
    text = str(published or "").strip()
    if not text:
        return "—"
    try:
        moment = datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return esc(text)
    return (moment + timedelta(hours=8)).strftime("%Y-%m-%d %H:%M")


def dedupe_history(entries: Iterable[dict[str, Any]], limit: int = 10) -> list[dict[str, Any]]:
    """同一个版本可能因为重新发布出现多条，历史里只保留每个版本最新的一条。"""
    seen: set[str] = set()
    result: list[dict[str, Any]] = []
    for entry in entries:
        key = str(entry.get("versionName") or "") + "#" + str(entry.get("versionCode") or "")
        if key in seen:
            continue
        seen.add(key)
        result.append(entry)
        if len(result) >= max(1, limit):
            break
    return result


def quote_path(name: str) -> str:
    return quote(name, safe="")


def download_of(
    entry: dict[str, Any] | None, base: str, has_file: Callable[[str], bool]
) -> str:
    """只给本机镜像（/dl/）。清单里的 url 是更新用的存储直链，不在页面上暴露。"""
    if not entry:
        return ""
    name = str(entry.get("file") or "")
    if name and has_file(name):
        return f"{base}/dl/{quote_path(name)}"
    return ""


HEAD_RE = re.compile(r"^【(.+)】$")
BULLET_RE = re.compile(r"^[-*·•]\s+(.+)$")
NUM_RE = re.compile(r"^(\d+)[.、]\s+(.+)$")


def _note_blocks(lines: list[str]) -> list[tuple[str, str]]:
    """把发布说明的行粗分成小标题 / 列表项 / 普通段落。"""
    blocks: list[tuple[str, str]] = []
    for line in lines:
        head = HEAD_RE.match(line)
        if head:
            blocks.append(("head", head.group(1)))
            continue
        bullet = BULLET_RE.match(line)
        if bullet:
            blocks.append(("item", bullet.group(1).strip()))
            continue
        numbered = NUM_RE.match(line)
        if numbered:
            blocks.append(("item", f"{numbered.group(1)}. {numbered.group(2).strip()}"))
            continue
        blocks.append(("text", line))
    return blocks


def _render_notes(blocks: list[tuple[str, str]]) -> str:
    out: list[str] = []
    in_list = False
    for kind, text in blocks:
        if kind == "item":
            if not in_list:
                out.append('<ul class="notes-list">')
                in_list = True
            out.append(f"<li>{esc(text)}</li>")
            continue
        if in_list:
            out.append("</ul>")
            in_list = False
        if kind == "head":
            out.append(f'<p class="notes-head"><span>{esc(text)}</span></p>')
        else:
            out.append(f"<p>{esc(text)}</p>")
    if in_list:
        out.append("</ul>")
    return "".join(out)


def _notes_card(latest: dict[str, Any] | None) -> str:
    if not latest:
        return ""
    lines = [line.strip() for line in str(latest.get("notes") or "").splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        return ""
    blocks = _note_blocks(lines)
    cut = next((i for i, (kind, _) in enumerate(blocks) if kind == "head"), -1)
    if cut <= 0:
        # 没有【小标题】的说明按长度截断，太短就整段显示
        cut = 1 if (cut < 0 and len("".join(lines)) > 400) else len(blocks)
    body = _render_notes(blocks[:cut])
    if blocks[cut:]:
        body += (
            '<details class="more"><summary>展开完整更新说明</summary>'
            + _render_notes(blocks[cut:])
            + "</details>"
        )
    meta = (
        f'<span class="chip chip-plain">{esc(format_time(latest.get("publishedAt")))}</span>'
    )
    facts = [
        ("版本", f'v{esc(latest.get("versionName"))}'),
        ("版本号", esc(latest.get("versionCode"))),
        ("安装包", esc(format_size(latest.get("size")))),
        ("发布时间", esc(format_time(latest.get("publishedAt"))) + "（UTC+8）"),
    ]
    fact_rows = "".join(
        f"<div><dt>{esc(label)}</dt><dd>{value}</dd></div>" for label, value in facts
    )
    digest = str(latest.get("sha256") or "")
    if digest:
        fact_rows += (
            f'<div class="wide"><dt>SHA-256</dt>'
            f'<dd class="mono" title="{esc(digest)}">{esc(digest)}</dd></div>'
        )
    return (
        '<section class="section" aria-labelledby="whatsnew">'
        f'<div class="card"><div class="card-head"><h3 id="whatsnew">本次更新 · '
        f'v{esc(latest.get("versionName"))}</h3>{meta}</div>'
        f'<div class="notes">{body}</div>'
        f'<dl class="facts">{fact_rows}</dl></div></section>'
    )


def _stage(cfg: dict[str, Any], latest: dict[str, Any] | None, has_asset: Callable[[str], bool]) -> str:
    hero = str(cfg.get("heroImage") or "")
    if not hero or not has_asset(hero):
        return ""
    badges = ""
    if latest:
        badges += (
            f'<span class="badge badge-v">v{esc(latest.get("versionName"))}'
            f' · {esc(format_size(latest.get("size")))}</span>'
        )
    badges += '<span class="badge badge-s">Live2D · 拟人桌宠</span>'
    return (
        '<div class="stage">'
        f'<img src="/assets/{esc(hero)}" width="560" height="560" '
        'alt="小钠的贴纸形象：举着放大镜，左眼是 Na、右眼是 +" fetchpriority="high">'
        f"{badges}</div>"
    )


def _cta(
    latest: dict[str, Any] | None,
    base: str,
    has_file: Callable[[str], bool],
    cfg: dict[str, Any],
) -> str:
    if not latest:
        return ""
    version = esc(latest.get("versionName"))
    size = esc(format_size(latest.get("size")))
    mirror = download_of(latest, base, has_file)
    pan = str(cfg.get("panUrl") or "").strip()
    parts = []
    if mirror:
        parts.append(
            f'<a class="btn btn-primary" href="{esc(mirror)}" rel="noopener">'
            f'{icon("download")}<span><span class="label">下载 v{version}</span>'
            f'<span class="sub">{size} · APK</span></span></a>'
        )
        if pan:
            # 备用下载走云盘分享页，不暴露更新用的存储直链
            parts.append(
                f'<a class="btn btn-ghost" href="{esc(pan)}" rel="noopener">'
                f'{icon("external")}<span>123 云盘</span></a>'
            )
    elif pan:
        parts.append(
            f'<a class="btn btn-primary" href="{esc(pan)}" rel="noopener">'
            f'{icon("external")}<span><span class="label">去 123 云盘下载 v{version}</span>'
            f'<span class="sub">{size} · APK</span></span></a>'
        )
    parts.append(f'<a class="btn btn-ghost" href="#history">{icon("clock")}<span>历史版本</span></a>')
    return '<div class="cta">' + "".join(parts) + "</div>"


def _trust(latest: dict[str, Any] | None, cfg: dict[str, Any]) -> str:
    if not latest:
        return ""
    bits = [esc(cfg.get("installNote"))]
    if latest.get("mandatory"):
        bits.append("这个版本为强制更新")
    return f'<p class="trust">{" · ".join(b for b in bits if b)}</p>'


def _empty_state() -> str:
    return (
        '<div class="empty"><p>还没有发布版本。</p>'
        "<p>管理员执行 <code>npm run update:publish</code> 发布后，这里会自动显示最新的 APK。</p></div>"
    )


def _features() -> str:
    cards = "".join(
        f'<article class="feature"><p class="tile">{icon(key)}</p>'
        f"<b>{esc(title)}</b><span>{esc(text)}</span></article>"
        for key, title, text in FEATURES
    )
    return (
        '<section class="section" id="features" aria-labelledby="features-h">'
        '<div class="sec-head"><h2 id="features-h">它能做什么</h2>'
        '<p class="hint">全部功能都在本地运行，数据只存在手机里</p></div>'
        f'<div class="features">{cards}</div></section>'
    )


def _releases(history: list[dict[str, Any]], base: str, has_file: Callable[[str], bool]) -> str:
    if not history:
        rows = '<p class="empty">暂无历史版本。</p>'
    else:
        items = []
        for entry in history:
            url = download_of(entry, base, has_file)
            action = (
                f'<a class="rel-get" href="{esc(url)}" rel="noopener">{icon("download")}<span>下载</span></a>'
                if url
                else '<span class="rel-gone">文件已清理</span>'
            )
            items.append(
                '<li class="release">'
                '<div class="rel-main">'
                f'<span class="rel-v">v{esc(entry.get("versionName") or "")}</span>'
                f'<span class="chip chip-plain">#{esc(entry.get("versionCode"))}</span>'
                f'<span class="rel-time">{esc(format_time(entry.get("publishedAt")))}</span>'
                "</div>"
                f'<span class="rel-size">{esc(format_size(entry.get("size")))}</span>'
                f"{action}</li>"
            )
        rows = f'<ul class="releases">{"".join(items)}</ul>'
    return (
        '<section class="section" id="history" aria-labelledby="history-h">'
        '<div class="sec-head"><h2 id="history-h">版本历史</h2>'
        '<p class="hint">时间为 UTC+8</p></div>'
        f"{rows}</section>"
    )


def _api(files: list[dict[str, Any]]) -> str:
    rows = [
        ("GET /health", "存活检查，返回 JSON，不需要口令。"),
        ("GET /api/android/latest?channel=android&amp;versionCode=N", "版本清单；带上当前 versionCode 可判断是否需要更新（需要口令）。"),
        ("GET /api/android/versions", "最近 20 条发布历史（需要口令）。"),
        ("GET /dl/&lt;文件名&gt;", "APK 镜像下载，支持 Range 断点续传，不需要口令。"),
    ]
    items = "".join(f"<li><b>{method}</b><span>{esc(text)}</span></li>" for method, text in rows)
    chips = ""
    if files:
        chips = '<ul class="assets">' + "".join(
            f'<li><span>{esc(item.get("name"))}</span>'
            f'<i>{esc(format_size(item.get("size")))}</i></li>'
            for item in files
        ) + "</ul>"
    return (
        '<section class="section" id="api" aria-labelledby="api-h">'
        '<div class="sec-head"><h2 id="api-h">接口</h2>'
        '<p class="hint">客户端用的 JSON 接口，页面不会调用它们</p></div>'
        f'<ul class="api">{items}</ul>{chips}</section>'
    )


def _brand(cfg: dict[str, Any], has_asset: Callable[[str], bool]) -> str:
    icon_name = str(cfg.get("appIcon") or "")
    if icon_name and has_asset(icon_name):
        mark = (
            f'<img src="/assets/{esc(icon_name)}" width="34" height="34" alt="" decoding="async">'
        )
    else:
        mark = '<span class="mark" aria-hidden="true">Na</span>'
    return (
        f'<a class="brand" href="/">{mark}'
        f'<span class="brand-txt"><b>{esc(cfg.get("name"))}</b><i>Android 版</i></span></a>'
    )


def render_page(
    site: dict[str, Any],
    latest: dict[str, Any] | None,
    history: list[dict[str, Any]],
    files: list[dict[str, Any]],
    base: str,
    has_file: Callable[[str], bool],
    service: str,
    version: str,
    asset_exists: Callable[[str], bool] | None = None,
    nonce: str = "",
) -> str:
    """把清单渲染成完整 HTML。site 是配置里的 site 段，缺项用 DEFAULT_SITE 兜底。"""
    cfg = {**DEFAULT_SITE, **(site or {})}
    has_asset = asset_exists or (lambda name: True)
    name = esc(cfg.get("name"))
    tagline = esc(cfg.get("tagline"))
    limit = int(cfg.get("historyLimit") or DEFAULT_SITE["historyLimit"])
    recent = dedupe_history(history, limit)
    title = f"{name} · Android 版下载"

    if latest:
        hero_body = (
            _cta(latest, base, has_file, cfg)
            + _trust(latest, cfg)
        )
    else:
        hero_body = _empty_state()

    nonce_attr = f' nonce="{esc(nonce)}"' if nonce else ""
    theme_icon = '<span class="theme-icon" aria-hidden="true">' + THEME_ICON_SUN + THEME_ICON_MOON + "</span>"

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="description" content="{tagline}">
<title>{title}</title>
<link rel="icon" href="{FAVICON}">
<script{nonce_attr}>{THEME_SCRIPT}</script>
<style>{CSS}</style>
</head>
<body>
<a class="skip" href="#main">跳到主要内容</a>
<div class="aurora" aria-hidden="true"></div>
<div class="vignette" aria-hidden="true"></div>
<header class="site-head">
  <div class="wrap">
    {_brand(cfg, has_asset)}
    <nav class="nav" aria-label="主导航">
      <a href="#features">功能</a>
      <a href="#history">版本</a>
      <a class="nav-ext" href="{esc(cfg.get("repoUrl"))}" rel="noopener">源码</a>
      <a class="nav-ext" href="{esc(cfg.get("upstreamUrl"))}" rel="noopener">桌面版</a>
      <a class="nav-ext" href="{esc(cfg.get("panUrl"))}" rel="noopener">云盘</a>
    </nav>
    <button class="theme-toggle" id="theme-toggle" type="button" aria-pressed="false"
            aria-label="切换到夜间主题" title="切换到夜间主题" hidden>{theme_icon}</button>
  </div>
</header>
<main id="main">
  <div class="wrap">
    <section class="hero" aria-labelledby="hero-h">
      <div class="hero-copy">
        <p class="eyebrow"><span class="dot" aria-hidden="true"></span>Live2D · 化学元素拟人</p>
        <h1 id="hero-h">{name}</h1>
        <p class="lead">{tagline}</p>
        {hero_body}
      </div>
      {_stage(cfg, latest, has_asset)}
    </section>
  </div>
  <div class="wrap">
    {_notes_card(latest)}
    {_features()}
    {_releases(recent, base, has_file)}
    {_api(files)}
  </div>
</main>
<footer class="site-foot">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <b>{name}</b>
        <p>{tagline}</p>
      </div>
      <div class="foot-col">
        <h4>站内</h4>
        <ul>
          <li><a href="#features">功能</a></li>
          <li><a href="#history">版本历史</a></li>
          <li><a href="#api">接口说明</a></li>
        </ul>
      </div>
      <div class="foot-col">
        <h4>相关</h4>
        <ul>
          <li><a href="{esc(cfg.get("repoUrl"))}" rel="noopener">Android 源码</a></li>
          <li><a href="{esc(cfg.get("upstreamUrl"))}" rel="noopener">桌面版上游</a></li>
          <li><a href="{esc(cfg.get("panUrl"))}" rel="noopener">123 云盘</a></li>
        </ul>
      </div>
    </div>
    <div class="foot-note">
      <span>{name} · EL-Cross-Lab</span>
      <span>页面由 {esc(service)}/{esc(version)} 自动生成</span>
    </div>
  </div>
</footer>
</body>
</html>
"""
