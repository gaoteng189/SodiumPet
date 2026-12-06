"""主站页面：把发布清单渲染成浏览器能看的下载页。

只依赖标准库，由 server.py 在 `GET /` 时调用。所有动态内容都先做 HTML 转义，
页面本身是自包含的（内联 CSS 与 SVG 图标），不需要额外的静态资源路由。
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
    "panUrl": "https://yun.123pan.cn/?homeFilePath=44846618",
    "historyLimit": 10,
}

FEATURES: list[tuple[str, str]] = [
    ("Live2D 桌宠", "原生 Cubism 渲染，可拖动缩放、贴边吸附，支持导入自定义皮肤。"),
    ("化学元素拟人", "好感度、饱食度与氧化度随时间变化，工作、事件和每日委托都影响数值。"),
    ("本地音乐", "导入多个音乐文件夹，按目录分组，同名 .lrc 歌词与浮窗。"),
    ("知识库与联网搜索", "导入 .md/.txt 资料后按关键词检索注入对话，问句还能自动联网。"),
    ("自定义界面", "主题、主色、图标和面板都能改，配色随手可调。"),
    ("在线更新", "应用内检查版本、下载并校验签名，装过老版本可直接覆盖。"),
]

CSS = """
:root{
  --bg:#070a12;--panel:#111726;--line:rgba(255,255,255,.09);
  --text:#e9edf8;--muted:#98a2bb;--accent:#ffd54a;--accent2:#6fc8ff;--radius:16px;
}
*{box-sizing:border-box}
html{color-scheme:dark}
body{
  margin:0;min-height:100vh;background:var(--bg);color:var(--text);
  font:16px/1.65 system-ui,-apple-system,"Segoe UI","Noto Sans SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.aurora{
  position:fixed;inset:-20% -10% auto -10%;height:70vh;pointer-events:none;z-index:0;filter:blur(24px);
  background:radial-gradient(45% 45% at 20% 20%,rgba(255,213,74,.18),transparent 70%),
             radial-gradient(40% 40% at 80% 10%,rgba(111,200,255,.16),transparent 70%);
}
.top{
  position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;
  justify-content:space-between;max-width:960px;margin:0 auto;padding:24px 20px;
}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit}
.mark{
  display:grid;place-items:center;width:40px;height:40px;border-radius:12px;font-weight:700;
  background:linear-gradient(140deg,var(--accent),#ffb020);color:#20180a;letter-spacing:.5px;
}
.brand strong{display:block;font-size:15px}
.brand em{font-style:normal;font-size:12px;color:var(--muted)}
.links{display:flex;flex-wrap:wrap;gap:18px;font-size:14px}
.links a{color:var(--muted);text-decoration:none}
.links a:hover{color:var(--text)}
main{position:relative;z-index:1;max-width:960px;margin:0 auto;padding:0 20px 72px}
.hero{padding:52px 0 8px}
.eyebrow{
  margin:0 0 10px;font-size:12.5px;letter-spacing:.18em;text-transform:uppercase;color:var(--accent2);
}
h1{margin:0;font-size:clamp(34px,6vw,52px);line-height:1.15;letter-spacing:-.01em}
.lead{margin:14px 0 0;max-width:46em;color:var(--muted)}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin:28px 0 14px}
.btn{
  display:inline-flex;flex-direction:column;justify-content:center;gap:2px;padding:12px 20px;
  border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--text);
  text-decoration:none;font-size:15px;line-height:1.3;transition:transform .15s,border-color .15s;
}
.btn:hover{border-color:rgba(255,255,255,.22);transform:translateY(-1px)}
.btn.primary{
  background:linear-gradient(140deg,var(--accent),#ffb020);color:#20180a;border-color:transparent;font-weight:600;
}
.btn small{font-weight:400;font-size:12px;opacity:.75}
.btn.ghost{background:transparent}
.meta{margin:0;font-size:13px;color:var(--muted)}
code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.92em;color:#cfd8ee}
.tag{
  display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;font-size:12px;
  background:rgba(255,107,107,.14);color:#ff8a8a;border:1px solid rgba(255,107,107,.3);
}
.card{
  margin-top:26px;padding:22px 24px;border-radius:var(--radius);border:1px solid var(--line);
  background:var(--panel);
}
.card h2{margin:0 0 12px;font-size:16px}
.notes p{margin:0 0 8px;color:#cdd5ea;font-size:14.5px}
.notes p:last-child{margin-bottom:0}
.notes-head{margin:14px 0 6px;color:var(--text);font-weight:600;font-size:14px}
.notes-head:first-child{margin-top:0}
.notes-list{margin:0 0 10px;padding-left:20px;color:#cdd5ea;font-size:14.5px}
.notes-list li{margin:0 0 5px}
.notes-list li:last-child{margin-bottom:0}
details.more{margin-top:10px;border-top:1px dashed var(--line);padding-top:10px}
details.more summary{cursor:pointer;color:var(--accent2);font-size:13.5px}
details.more summary:hover{text-decoration:underline}
details.more[open] summary{margin-bottom:10px}
h2.sec{margin:44px 0 14px;font-size:18px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}
.feature{padding:16px 18px;border-radius:14px;border:1px solid var(--line);background:rgba(255,255,255,.025)}
.feature b{display:block;margin-bottom:4px;font-size:14.5px}
.feature span{font-size:13.5px;color:var(--muted)}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:14px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;padding:12px 16px;border-bottom:1px solid var(--line);white-space:nowrap}
th{font-weight:500;color:var(--muted);font-size:12.5px}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:rgba(255,255,255,.03)}
td.num{color:var(--muted)}
.vc{margin-left:6px;font-size:12px;color:var(--muted);font-family:ui-monospace,Consolas,monospace}
.mini{color:var(--accent2);text-decoration:none}
.mini:hover{text-decoration:underline}
.empty{padding:20px 24px;border-radius:14px;border:1px dashed var(--line);color:var(--muted);font-size:14.5px}
.empty p{margin:0 0 6px}
.empty p:last-child{margin-bottom:0}
.muted,.empty-simple{color:var(--muted)}
.empty-simple{font-size:14.5px}
.api{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.api li{
  display:grid;gap:2px;padding:12px 16px;border-radius:12px;border:1px solid var(--line);
  background:rgba(255,255,255,.02);
}
.api b{font-family:ui-monospace,Consolas,monospace;font-size:13.5px;font-weight:500;color:#cfd8ee;overflow-wrap:anywhere}
.api span{font-size:13px;color:var(--muted)}
.files{margin:14px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:8px}
.files li{
  padding:4px 10px;border-radius:999px;border:1px solid var(--line);font-size:12.5px;color:var(--muted);
  overflow-wrap:anywhere;
}
footer{
  position:relative;z-index:1;max-width:960px;margin:0 auto;padding:26px 20px 56px;
  border-top:1px solid var(--line);color:var(--muted);font-size:13px;
  display:flex;flex-wrap:wrap;gap:8px 16px;justify-content:space-between;
}
footer a{color:var(--muted);text-decoration:none}
footer a:hover{color:var(--text)}
a:focus-visible{outline:2px solid var(--accent2);outline-offset:2px;border-radius:6px}
@media (max-width:520px){
  .hero{padding-top:32px}
  th,td{padding:10px 12px}
  .card{padding:18px}
}
"""

FAVICON = (
    "data:image/svg+xml,"
    "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
    "%3Crect width='64' height='64' rx='14' fill='%23ffd54a'/%3E"
    "%3Ctext x='32' y='44' font-family='Segoe UI,Arial' font-size='30' font-weight='700'"
    " text-anchor='middle' fill='%2320180a'%3ENa%3C/text%3E%3C/svg%3E"
)


def esc(value: Any) -> str:
    """统一的转义出口，None 按空串处理。"""
    return html.escape("" if value is None else str(value), quote=True)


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


def download_of(
    entry: dict[str, Any] | None, base: str, has_file: Callable[[str], bool]
) -> str:
    """优先给本机镜像（/dl/），文件不在磁盘上再退回清单里的 url。"""
    if not entry:
        return ""
    name = str(entry.get("file") or "")
    if name and has_file(name):
        return f"{base}/dl/{quote_path(name)}"
    return str(entry.get("url") or "").strip()


def quote_path(name: str) -> str:
    return quote(name, safe="")


def _hero(latest: dict[str, Any] | None, base: str, has_file: Callable[[str], bool]) -> str:
    if not latest:
        return (
            '<div class="empty"><p>还没有发布版本。</p>'
            "<p>管理员执行 <code>npm run update:publish</code> 发布后，这里会自动显示最新的 APK。</p></div>"
        )
    version = esc(latest.get("versionName") or "")
    url = download_of(latest, base, has_file)
    size = format_size(latest.get("size"))
    direct = str(latest.get("url") or "").strip()
    mirror = f"{base}/dl/{quote_path(str(latest.get('file') or ''))}" if latest.get("file") else ""
    buttons = []
    if url:
        buttons.append(
            f'<a class="btn primary" href="{esc(url)}" rel="noopener">'
            f"<span>下载 v{version}</span><small>{esc(size)} · APK</small></a>"
        )
    if direct and direct != mirror and url != direct:
        buttons.append(
            f'<a class="btn" href="{esc(direct)}" rel="noopener">'
            "<span>备用下载</span><small>123 云盘直链</small></a>"
        )
    buttons.append('<a class="btn ghost" href="#history">历史版本</a>')
    tag = '<span class="tag">强制更新</span>' if latest.get("mandatory") else ""
    meta = (
        f'<p class="meta">最新版本 v{version}{tag} · 更新于 '
        f'{esc(format_time(latest.get("publishedAt")))}（UTC+8）</p>'
    )
    digest = str(latest.get("sha256") or "")
    if digest:
        meta += f'<p class="meta">SHA-256 <code title="{esc(digest)}">{esc(digest[:16])}…</code></p>'
    return '<div class="cta">' + "".join(buttons) + "</div>" + meta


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
            out.append(f'<p class="notes-head">{esc(text)}</p>')
        else:
            out.append(f"<p>{esc(text)}</p>")
    if in_list:
        out.append("</ul>")
    return "".join(out)


def _notes(latest: dict[str, Any] | None) -> str:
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
    lead, rest = blocks[:cut], blocks[cut:]
    body = _render_notes(lead)
    if rest:
        body += (
            '<details class="more"><summary>展开完整更新说明</summary>'
            + _render_notes(rest)
            + "</details>"
        )
    return f'<section class="card"><h2>本次更新</h2><div class="notes">{body}</div></section>'


def _history(
    history: list[dict[str, Any]], base: str, has_file: Callable[[str], bool]
) -> str:
    if not history:
        return '<p class="empty-simple">暂无历史版本。</p>'
    rows = []
    for entry in history:
        url = download_of(entry, base, has_file)
        action = (
            f'<a class="mini" href="{esc(url)}" rel="noopener">下载</a>'
            if url
            else '<span class="muted">文件已清理</span>'
        )
        rows.append(
            "<tr>"
            f'<td>v{esc(entry.get("versionName") or "")}'
            f'<span class="vc">#{esc(entry.get("versionCode"))}</span></td>'
            f'<td class="num">{esc(format_size(entry.get("size")))}</td>'
            f'<td class="num">{esc(format_time(entry.get("publishedAt")))}</td>'
            f"<td>{action}</td>"
            "</tr>"
        )
    return (
        '<div class="table-wrap"><table><thead><tr>'
        "<th>版本</th><th>大小</th><th>更新时间（UTC+8）</th><th>操作</th>"
        "</tr></thead><tbody>" + "".join(rows) + "</tbody></table></div>"
    )


def _files(files: list[dict[str, Any]]) -> str:
    if not files:
        return ""
    items = "".join(
        f'<li><code>{esc(item.get("name"))}</code> {esc(format_size(item.get("size")))}</li>'
        for item in files
    )
    return f'<ul class="files">{items}</ul>'


def _features() -> str:
    cards = "".join(
        f'<div class="feature"><b>{esc(title)}</b><span>{esc(text)}</span></div>'
        for title, text in FEATURES
    )
    return f'<div class="grid">{cards}</div>'


def render_page(
    site: dict[str, Any],
    latest: dict[str, Any] | None,
    history: list[dict[str, Any]],
    files: list[dict[str, Any]],
    base: str,
    has_file: Callable[[str], bool],
    service: str,
    version: str,
) -> str:
    """把清单渲染成完整 HTML。site 是配置里的 site 段，缺项用 DEFAULT_SITE 兜底。"""
    cfg = {**DEFAULT_SITE, **(site or {})}
    name = esc(cfg.get("name"))
    tagline = esc(cfg.get("tagline"))
    limit = int(cfg.get("historyLimit") or DEFAULT_SITE["historyLimit"])
    recent = dedupe_history(history, limit)
    title = f"{name} · Android 版下载"

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="description" content="{tagline}">
<title>{title}</title>
<link rel="icon" href="{FAVICON}">
<style>{CSS}</style>
</head>
<body>
<div class="aurora" aria-hidden="true"></div>
<header class="top">
  <a class="brand" href="/">
    <span class="mark" aria-hidden="true">Na</span>
    <span><strong>{name}</strong><em>Android 版</em></span>
  </a>
  <nav class="links">
    <a href="{esc(cfg.get("repoUrl"))}" rel="noopener">源码</a>
    <a href="{esc(cfg.get("upstreamUrl"))}" rel="noopener">桌面版</a>
    <a href="{esc(cfg.get("panUrl"))}" rel="noopener">云盘</a>
    <a href="#api">接口</a>
  </nav>
</header>
<main id="main">
  <section class="hero">
    <p class="eyebrow">Live2D · 化学元素拟人</p>
    <h1>{name}</h1>
    <p class="lead">{tagline}</p>
    {_hero(latest, base, has_file)}
  </section>
  {_notes(latest)}

  <h2 class="sec">它能做什么</h2>
  {_features()}

  <h2 class="sec" id="history">版本历史</h2>
  {_history(recent, base, has_file)}

  <h2 class="sec" id="api">接口</h2>
  <ul class="api">
    <li><b>GET /health</b><span>存活检查，返回 JSON，不需要口令。</span></li>
    <li><b>GET /api/android/latest?channel=android&amp;versionCode=N</b><span>版本清单；带上当前 versionCode 可判断是否需要更新（需要口令）。</span></li>
    <li><b>GET /api/android/versions</b><span>最近 20 条发布历史（需要口令）。</span></li>
    <li><b>GET /dl/&lt;文件名&gt;</b><span>APK 镜像下载，支持 Range 断点续传，不需要口令。</span></li>
  </ul>
  {_files(files)}
</main>
<footer>
  <span>{name} · 本页由更新服务 {esc(service)}/{esc(version)} 自动生成</span>
  <span><a href="{esc(cfg.get("repoUrl"))}" rel="noopener">Android 源码</a> ·
  <a href="{esc(cfg.get("upstreamUrl"))}" rel="noopener">桌面版上游</a></span>
</footer>
</body>
</html>
"""
