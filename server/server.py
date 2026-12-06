#!/usr/bin/env python3
"""SodiumPet 更新服务器：版本清单、APK 镜像与发布接口。

只依赖 Python 标准库，直接跑在 VPS 上：
    python3 server.py --config /etc/sodiumpet-updater/config.json
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import logging
import os
import secrets
import socket
import ssl
import tempfile
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import homepage

SERVICE = "sodiumpet-updater"
VERSION = "1.3.0"
ASSETS_DIR = Path(__file__).resolve().parent / "assets"
ASSET_TYPES = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}

DEFAULT_CONFIG: dict[str, Any] = {
    "host": "0.0.0.0",
    "port": 38733,
    "password": "",
    "requireToken": True,
    "dataDir": "/var/lib/sodiumpet-updater",
    "publicBase": "",
    "maxUploadBytes": 256 * 1024 * 1024,
    "maxAttempts": 10,
    "blockSeconds": 300,
    "tlsCert": "",
    "tlsKey": "",
    "site": dict(homepage.DEFAULT_SITE),
}

log = logging.getLogger(SERVICE)


class Throttle:
    """按 IP 记录认证失败次数，超过阈值后短暂拒绝。"""

    def __init__(self, max_attempts: int, block_seconds: int) -> None:
        self.max_attempts = max_attempts
        self.block_seconds = block_seconds
        self._lock = threading.Lock()
        self._state: dict[str, tuple[int, float]] = {}

    def blocked(self, ip: str) -> bool:
        with self._lock:
            failures, until = self._state.get(ip, (0, 0.0))
            if until > time.monotonic():
                return True
            if failures and until:
                self._state.pop(ip, None)
            return False

    def fail(self, ip: str) -> None:
        with self._lock:
            failures, _ = self._state.get(ip, (0, 0.0))
            failures += 1
            until = time.monotonic() + self.block_seconds if failures >= self.max_attempts else 0.0
            self._state[ip] = (failures, until)

    def ok(self, ip: str) -> None:
        with self._lock:
            self._state.pop(ip, None)


class Store:
    """清单与镜像文件的持久化，写入走临时文件 + rename，避免半截状态。"""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.files_dir = data_dir / "files"
        self.state_file = data_dir / "state.json"
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def state(self) -> dict[str, Any]:
        if not self.state_file.is_file():
            return {"channels": {}}
        try:
            return json.loads(self.state_file.read_text("utf-8"))
        except (OSError, ValueError):
            log.warning("state.json 无法解析，按空状态处理")
            return {"channels": {}}

    def save(self, state: dict[str, Any]) -> None:
        with self._lock:
            fd, tmp = tempfile.mkstemp(dir=str(self.data_dir), prefix=".state-", suffix=".json")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    json.dump(state, handle, ensure_ascii=False, indent=2)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(tmp, self.state_file)
            except BaseException:
                Path(tmp).unlink(missing_ok=True)
                raise

    def file_path(self, name: str) -> Path | None:
        safe = Path(name).name
        if not safe or safe != name or safe.startswith("."):
            return None
        path = self.files_dir / safe
        return path if path.is_file() else None

    def file_list(self) -> list[dict[str, Any]]:
        items = []
        for entry in sorted(self.files_dir.iterdir()):
            if entry.is_file() and not entry.name.startswith("."):
                stat = entry.stat()
                items.append({"name": entry.name, "size": stat.st_size, "mtime": int(stat.st_mtime)})
        return items


class Handler(BaseHTTPRequestHandler):
    server_version = f"{SERVICE}/{VERSION}"
    protocol_version = "HTTP/1.1"
    config: dict[str, Any] = dict(DEFAULT_CONFIG)
    store: Store
    throttle: Throttle

    def log_message(self, fmt: str, *args: Any) -> None:
        # 记下这一跳是明文还是 TLS：排查 Cloudflare 的 SSL 模式时直接看日志即可
        wire = "https" if isinstance(self.connection, ssl.SSLSocket) else "http"
        log.info("%s %s %s", self.address_string(), wire, fmt % args)

    # -- 工具 ---------------------------------------------------------------
    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def fail(self, status: int, message: str) -> None:
        self.close_connection = True
        self.send_json(status, {"ok": False, "error": message})

    def token_of(self, query: dict[str, list[str]]) -> str:
        header = (self.headers.get("X-Update-Token") or "").strip()
        if header:
            return header
        authorization = (self.headers.get("Authorization") or "").strip()
        if authorization.lower().startswith("bearer "):
            return authorization[7:].strip()
        return (query.get("token") or [""])[0].strip()

    def authorized(self, query: dict[str, list[str]]) -> bool:
        expected = str(self.config.get("password") or "")
        if not expected:
            return True
        return hmac.compare_digest(self.token_of(query), expected)

    def require_auth(self, query: dict[str, list[str]]) -> bool:
        ip = self.client_address[0]
        if self.throttle.blocked(ip):
            self.fail(429, "too many failed attempts")
            return False
        if self.authorized(query):
            self.throttle.ok(ip)
            return True
        self.throttle.fail(ip)
        log.warning("unauthorized request from %s %s", ip, self.path)
        self.fail(401, "unauthorized")
        return False

    def read_body(self, limit: int) -> bytes | None:
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            return self.read_chunked(limit)
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self.fail(400, "bad content-length")
            return None
        if length <= 0:
            self.fail(400, "empty body")
            return None
        if length > limit:
            self.fail(413, "payload too large")
            return None
        return self.rfile.read(length)

    def read_chunked(self, limit: int) -> bytes | None:
        data = bytearray()
        while True:
            line = self.rfile.readline(128)
            if not line:
                break
            try:
                size = int(line.split(b";")[0].strip() or b"0", 16)
            except ValueError:
                self.fail(400, "bad chunk size")
                return None
            if size == 0:
                self.rfile.readline(2)
                break
            if len(data) + size > limit:
                self.fail(413, "payload too large")
                return None
            data += self.rfile.read(size)
            self.rfile.read(2)
        if not data:
            self.fail(400, "empty body")
            return None
        return bytes(data)

    def public_base(self) -> str:
        configured = str(self.config.get("publicBase") or "").rstrip("/")
        if configured:
            return configured
        host = self.headers.get("Host") or f"127.0.0.1:{self.config['port']}"
        return f"http://{host}"

    def request_base(self) -> str:
        """主站里的链接跟着浏览器访问用的地址走，换域名不用改配置。

        反向代理时 `X-Forwarded-Proto` 优先，这样套了 Cloudflare 也不会串成 http；
        直连 TLS 端口时按连接本身判断。
        """
        scheme = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        if scheme not in ("http", "https"):
            scheme = "https" if isinstance(self.connection, ssl.SSLSocket) else "http"
        host = (self.headers.get("Host") or "").strip() or f"127.0.0.1:{self.config['port']}"
        return f"{scheme}://{host}"

    def send_html(self, status: int, body: str, nonce: str = "") -> None:
        raw = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # 页面自带一份内联脚本（主题切换），用一次性 nonce 放行；
        # 样式内联、图片走 /assets/，其余一律不许加载。
        # Cloudflare 会自动注入 Web Analytics 的 beacon，一并放行以免控制台报错。
        script_src = "'none'" if not nonce else f"'nonce-{nonce}' https://static.cloudflareinsights.com"
        self.send_header(
            "Content-Security-Policy",
            f"default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; "
            f"script-src {script_src}; "
            "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com; "
            "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        )
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def site_page(self) -> None:
        state = self.store.state()
        channel = "android"
        latest = (state.get("channels") or {}).get(channel)
        history = ((state.get("history") or {}).get(channel) or [])
        nonce = secrets.token_urlsafe(16)
        page = homepage.render_page(
            self.config.get("site") or {},
            latest,
            history,
            self.store.file_list(),
            self.request_base(),
            lambda name: self.store.file_path(name) is not None,
            SERVICE,
            VERSION,
            lambda name: (ASSETS_DIR / name).is_file(),
            nonce,
        )
        self.send_html(200, page, nonce)

    def asset(self, name: str) -> None:
        """主站用的图片/字体，只允许白名单扩展名，路径不允许跳出 assets 目录。"""
        safe = Path(name).name
        if not safe or safe != name or safe.startswith("."):
            self.fail(404, "not found")
            return
        path = ASSETS_DIR / safe
        kind = ASSET_TYPES.get(path.suffix.lower())
        if kind is None or not path.is_file():
            self.fail(404, "not found")
            return
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    # -- 路由 ---------------------------------------------------------------
    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(parsed.query)
        path = parsed.path

        if path == "/":
            self.site_page()
        elif path.startswith("/assets/"):
            self.asset(urllib.parse.unquote(path[len("/assets/"):]))
        elif path == "/health":
            self.send_json(200, {"ok": True, "service": SERVICE, "version": VERSION, "time": int(time.time())})
        elif path == "/api/android/latest":
            self.latest(query)
        elif path == "/api/android/versions":
            self.versions(query)
        elif path == "/api/admin/state":
            if self.require_auth(query):
                self.send_json(200, {"ok": True, "state": self.store.state(), "files": self.store.file_list()})
        elif path.startswith("/dl/"):
            self.download(urllib.parse.unquote(path[len("/dl/"):]))
        else:
            self.fail(404, "not found")

    do_HEAD = do_GET

    def do_POST(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(parsed.query)
        path = parsed.path
        if path == "/api/admin/publish":
            if self.require_auth(query):
                self.publish()
        elif path == "/api/admin/upload":
            if self.require_auth(query):
                self.upload(query)
        elif path == "/api/admin/delete":
            if self.require_auth(query):
                self.delete(query)
        else:
            self.fail(404, "not found")

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(parsed.query)
        if parsed.path == "/api/admin/delete" and self.require_auth(query):
            self.delete(query)
        else:
            self.fail(404, "not found")

    # -- 业务 ---------------------------------------------------------------
    def channel_payload(self, channel: str, client_code: int | None) -> dict[str, Any]:
        state = self.store.state()
        entry = (state.get("channels") or {}).get(channel)
        if not entry:
            return {"ok": True, "channel": channel, "latest": None, "update": False, "forced": False}
        latest = dict(entry)
        if latest.get("file"):
            latest["mirror"] = self.public_base() + "/dl/" + urllib.parse.quote(latest["file"])
        if not latest.get("url"):
            latest["url"] = latest.get("mirror") or ""
        update = client_code is None or int(latest.get("versionCode") or 0) > client_code
        forced = client_code is not None and client_code < int(latest.get("minVersionCode") or 0)
        return {
            "ok": True,
            "channel": channel,
            "latest": latest,
            "update": update,
            "forced": forced,
            "currentVersionCode": client_code,
        }

    def latest(self, query: dict[str, list[str]]) -> None:
        if self.config.get("requireToken") and not self.require_auth(query):
            return
        channel = (query.get("channel") or ["android"])[0]
        raw_code = (query.get("versionCode") or [""])[0]
        client_code = int(raw_code) if raw_code.isdigit() else None
        self.send_json(200, self.channel_payload(channel, client_code))

    def versions(self, query: dict[str, list[str]]) -> None:
        if self.config.get("requireToken") and not self.require_auth(query):
            return
        channel = (query.get("channel") or ["android"])[0]
        state = self.store.state()
        history = ((state.get("history") or {}).get(channel) or [])[:20]
        self.send_json(200, {"ok": True, "channel": channel, "history": history})

    def publish(self) -> None:
        body = self.read_body(256 * 1024)
        if body is None:
            return
        try:
            payload = json.loads(body.decode("utf-8"))
        except ValueError:
            self.fail(400, "invalid json")
            return
        channel = str(payload.get("channel") or "android")
        try:
            version_code = int(payload["versionCode"])
        except (KeyError, TypeError, ValueError):
            self.fail(400, "versionCode is required")
            return
        version_name = str(payload.get("versionName") or "").strip()
        if not version_name:
            self.fail(400, "versionName is required")
            return

        file_name = Path(str(payload.get("file") or "")).name
        sha256 = str(payload.get("sha256") or "").strip().lower()
        size = payload.get("size")
        if file_name:
            path = self.store.file_path(file_name)
            if path is None:
                self.fail(400, "file not uploaded")
                return
            size = path.stat().st_size
            if not sha256:
                sha256 = file_digest(path)

        entry = {
            "versionName": version_name,
            "versionCode": version_code,
            "minVersionCode": int(payload.get("minVersionCode") or 0),
            "mandatory": bool(payload.get("mandatory")),
            "notes": str(payload.get("notes") or ""),
            "url": str(payload.get("url") or "").strip(),
            "file": file_name,
            "sha256": sha256,
            "size": int(size or 0),
            "publishedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "publishedBy": self.client_address[0],
        }

        state = self.store.state()
        channels = state.setdefault("channels", {})
        current = channels.get(channel)
        if current and int(current.get("versionCode") or 0) > version_code and not payload.get("force"):
            self.fail(409, "versionCode is lower than the published one (pass force to override)")
            return
        channels[channel] = entry
        history = state.setdefault("history", {}).setdefault(channel, [])
        history.insert(0, entry)
        del history[50:]
        self.store.save(state)
        log.info("published %s %s (%s)", channel, version_name, version_code)
        self.send_json(200, {"ok": True, "channel": channel, "latest": self.channel_payload(channel, None)["latest"]})

    def upload(self, query: dict[str, list[str]]) -> None:
        name = Path((query.get("name") or [""])[0]).name
        if not name or name.startswith("."):
            self.fail(400, "name is required")
            return
        limit = int(self.config.get("maxUploadBytes") or DEFAULT_CONFIG["maxUploadBytes"])
        body = self.read_body(limit)
        if body is None:
            return
        target = self.store.files_dir / name
        fd, tmp = tempfile.mkstemp(dir=str(self.store.files_dir), prefix=".upload-")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(body)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        log.info("uploaded %s (%d bytes)", name, target.stat().st_size)
        self.send_json(200, {
            "ok": True,
            "name": name,
            "size": target.stat().st_size,
            "sha256": file_digest(target),
            "mirror": self.public_base() + "/dl/" + urllib.parse.quote(name),
        })

    def delete(self, query: dict[str, list[str]]) -> None:
        name = Path((query.get("name") or [""])[0]).name
        path = self.store.file_path(name) if name else None
        if path is None:
            self.fail(404, "file not found")
            return
        path.unlink()
        log.info("deleted %s", name)
        self.send_json(200, {"ok": True, "deleted": name})

    def download(self, name: str) -> None:
        path = self.store.file_path(name)
        if path is None:
            self.fail(404, "file not found")
            return
        size = path.stat().st_size
        start, end, status = 0, max(0, size - 1), 200
        header = self.headers.get("Range") or ""
        if size and header.startswith("bytes="):
            spec = header[len("bytes="):].split(",")[0].strip()
            first, _, last = spec.partition("-")
            try:
                if first:
                    start = int(first)
                    end = int(last) if last else size - 1
                elif last:
                    start = max(0, size - int(last))
                start = max(0, min(start, size - 1))
                end = max(start, min(end, size - 1))
                status = 206
            except ValueError:
                self.fail(416, "bad range")
                return
        length = max(0, end - start + 1)
        self.send_response(status)
        self.send_header("Content-Type", "application/vnd.android.package-archive")
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", '"%s"' % file_digest(path)[:32])
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return
        with path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(262144, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)
        log.info("served %s %d bytes", name, length)


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_ssl_context(config: dict[str, Any]) -> ssl.SSLContext | None:
    """证书和私钥都在才启用 TLS，缺一个就只跑 HTTP（不阻塞启动）。"""
    cert = str(config.get("tlsCert") or "")
    key = str(config.get("tlsKey") or "")
    if not cert or not key:
        return None
    if not (Path(cert).is_file() and Path(key).is_file()):
        log.warning("tlsCert/tlsKey 不存在，按纯 HTTP 运行")
        return None
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(certfile=cert, keyfile=key)
    return context


class DualProtocolServer(ThreadingHTTPServer):
    """同一个端口同时接受 HTTP 与 HTTPS：按首字节判断（0x16 = TLS 握手）。

    这样 Cloudflare 可以走 Full (strict) 回源，而 Android 客户端继续用 http:// 不受影响。
    """

    daemon_threads = True
    ssl_context: ssl.SSLContext | None = None

    def get_request(self) -> tuple[socket.socket, Any]:
        conn, addr = super().get_request()
        context = self.ssl_context
        if context is None:
            return conn, addr
        try:
            conn.settimeout(15)
            head = conn.recv(1, socket.MSG_PEEK)
        except OSError:
            conn.close()
            raise
        if head != b"\x16":
            conn.settimeout(None)
            return conn, addr
        try:
            tls = context.wrap_socket(conn, server_side=True)
        except (ssl.SSLError, OSError) as err:
            log.warning("TLS 握手失败 %s: %s", addr[0], err)
            conn.close()
            raise
        tls.settimeout(None)
        return tls, addr


def load_config(path: str | None) -> dict[str, Any]:
    config = dict(DEFAULT_CONFIG)
    if path:
        with open(path, "r", encoding="utf-8") as handle:
            config.update(json.load(handle))
    # site 段按字段合并，配置里只写要改的项即可
    config["site"] = {**homepage.DEFAULT_SITE, **(config.get("site") or {})}
    return config


def main() -> int:
    parser = argparse.ArgumentParser(description="SodiumPet update server")
    parser.add_argument("--config", default="/etc/sodiumpet-updater/config.json")
    parser.add_argument("--host")
    parser.add_argument("--port", type=int)
    parser.add_argument("--log-level", default="INFO")
    args = parser.parse_args()

    logging.basicConfig(level=getattr(logging, args.log_level.upper(), logging.INFO),
                        format="%(asctime)s %(levelname)s %(message)s")
    config = load_config(args.config if os.path.isfile(args.config) else None)
    if args.host:
        config["host"] = args.host
    if args.port:
        config["port"] = args.port
    if not config.get("password"):
        log.warning("未配置 password，管理接口无鉴权")

    Handler.config = config
    Handler.store = Store(Path(str(config["dataDir"])))
    Handler.throttle = Throttle(int(config.get("maxAttempts") or 10), int(config.get("blockSeconds") or 300))

    server = DualProtocolServer((str(config["host"]), int(config["port"])), Handler)
    context = build_ssl_context(config)
    server.ssl_context = context
    log.info(
        "listening on %s:%s (%s), data=%s",
        config["host"],
        config["port"],
        "HTTP + HTTPS" if context else "HTTP only",
        config["dataDir"],
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log.info("shutting down")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
