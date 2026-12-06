# SodiumPet 更新服务器

自建的版本清单 + 安装包镜像服务，只依赖 Python 3 标准库。当前部署：

| 项 | 值 |
| --- | --- |
| 地址 | `http://154.40.44.223:38733` |
| 端口 | 38733（systemd 常驻，`sodiumpet-updater.service`） |
| 程序目录 | `/opt/sodiumpet-updater` |
| 配置 | `/etc/sodiumpet-updater/config.json`（`0640 root:sodiumpet-update`） |
| 数据 | `/var/lib/sodiumpet-updater`（`state.json` + `files/*.apk`） |

口令只存在于服务器配置和客户端的设置 / 构建参数里，**不要提交进仓库**。

## 安装 / 升级

把 `server/` 目录整个传到 VPS 后执行：

```bash
SP_UPDATE_PASSWORD='<口令>' SP_PUBLIC_BASE='http://154.40.44.223:38733' bash install.sh
```

- 脚本会建系统用户 `sodiumpet-update`、装文件、写配置（已存在则保留，密码不覆盖）、
  `daemon-reload` 后 `enable --now`，最后请求一次 `/health` 自检。
- 只升级程序时直接重跑即可，配置和状态都不动。

## 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/` | 否 | 主站下载页（HTML），见下节 |
| GET | `/assets/<文件名>` | 否 | 主站图片/字体（WebP 等），一天缓存 |
| GET | `/health` | 否 | 存活检查（JSON） |
| GET | `/api/android/latest?versionCode=N` | 是 | 清单；`latest` 为 `null` 表示没有发布过 |
| GET | `/api/android/versions` | 是 | 最近 20 条发布历史 |
| GET | `/dl/<文件名>` | 否 | 镜像下载，支持 `Range` |
| GET | `/api/admin/state` | 是 | 当前清单 + 已有文件列表 |
| POST | `/api/admin/upload?name=<文件名>` | 是 | 裸包体上传 APK，返回 `sha256` / `size` |
| POST | `/api/admin/publish` | 是 | 写清单（JSON body） |
| POST / DELETE | `/api/admin/delete?name=<文件名>` | 是 | 删除镜像文件 |

鉴权头：`X-Update-Token: <口令>`（也接受 `Authorization: Bearer <口令>` 或 `?token=`）。
同一 IP 连续失败 10 次会临时封 300 秒。

## 主站

`GET /` 直接返回一个浏览器能看的下载页（[homepage.py](./homepage.py)）：最新版本卡片、
本次更新说明、功能简介、版本历史（同一版本多次发布会自动合并）、接口说明和镜像文件列表。
页面是自包含的（内联 CSS 与 SVG 图标），不额外挂静态资源；APP 请求的清单接口不受影响。

- 页面里的下载链接跟着**浏览器访问用的地址**走（读 `Host`，反向代理时看 `X-Forwarded-Proto`），
  所以换域名不用改 `publicBase`；清单接口里的 `mirror` 仍然用 `publicBase`，保证客户端稳定。
- 页面是自包含的：CSS 内联、图标内联 SVG、图片放在 `server/assets/`（WebP），
  由 `GET /assets/<文件名>` 提供，只允许 `webp/png/jpg/svg/ico/woff2` 且带一天缓存。
  换角色立绘直接替换 `assets/xiaona-hero.webp`（建议正方形、1000px 以内、透明底）即可。
- 用到的图片：`xiaona-hero.webp`（首屏立绘）、`icon.webp`（顶栏头像，缺省时退回「Na」字样）。
  文件不存在时页面会自动省略对应位置，不会出现裂图。

## 主题

默认**日间**，右上角按钮切到**夜间**，选择记在 `localStorage`（键 `sodiumpet-theme`），
刷新后保持。实现要点：

- 两套配色都是完整设计（不是反色）：日间暖白底 `#f5f7fb` + 白卡片 + 深墨字，
  夜间 `#070a12` + 四级表面色阶；切换只换 CSS 变量，`:root` 是日间、`[data-theme="night"]` 覆盖。
- 首屏前就有内联脚本读 `localStorage` 设置 `data-theme`，避免闪白/闪黑；
  脚本被 `script-src 'nonce-…'` 放行，nonce 每次请求随机生成（`secrets.token_urlsafe(16)`）。
- 按钮带 `aria-pressed` 与随状态变化的 `aria-label`，键盘可操作；
  JS 不可用时按钮保持 `hidden`，页面照样是日间主题。
- 页面渲染逻辑的回归测试：`python -m unittest discover -s server -p "test_*.py"`
  （覆盖转义、去重、链接回退、资源缺失、主题与 TLS 配置）。
- 文案和链接可以在配置的 `site` 段覆盖，没写的字段用 `homepage.DEFAULT_SITE` 兜底：

  ```json
  "site": {
    "name": "小钠桌宠",
    "tagline": "……",
    "repoUrl": "https://github.com/gaoteng189/SodiumPet",
    "upstreamUrl": "https://github.com/Tian-XiaRi/SodiumPet",
    "panUrl": "https://1820211945.share.123pan.cn/123pan/ofYojv-0rEZh",
    "historyLimit": 10
  }
  ```

- `panUrl` 是给用户看的 123 云盘**分享页**（浏览、手动下载）。页面上的下载入口只有两种：
  本站镜像 `/dl/...` 和这个分享页；清单里的 `cdn.123clouddisk.com` **存储直链不会出现在
  页面上**（它只给客户端更新用），`download_of()` 也因此只返回镜像地址。
  镜像上没有对应文件时，主按钮会退回「去 123 云盘下载」。

- 用域名访问时，把 A 记录指到 VPS，然后开 `http://<域名>:38733/`；本机 80/443 已经被
  别的服务占用，要挂到默认端口只能加一层反向代理。
- 已经按 **Cloudflare 代理 + Origin Rule** 验证过：域名的 A 记录指到 VPS（橙色云开启），
  在 Origin Rules 里把目标端口改写成 `38733`，SSL/TLS 模式用 **Full (strict)**（源站已装证书，见下节）。
  这样浏览器访问 `https://<域名>/`，源站收到的是 `X-Forwarded-Proto: https`，
  页面里的下载链接会自动写成 `https://<域名>/dl/...`，不用改任何配置。
- 页面响应带 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:`，
  只允许内联样式与本站图片。

## HTTPS（源站证书）

服务在**同一个端口**上同时接受 HTTP 与 HTTPS：连接的第一个字节是 `0x16` 就按 TLS 处理，
其余按明文 HTTP。这样 Cloudflare 能走 Full (strict) 回源，而 Android 客户端用的
`http://<ip>:38733` 不用改。

1. 把 Cloudflare Origin CA 证书和私钥放到 VPS（**不要提交进仓库**）：

   ```bash
   install -d -m 0750 -o root -g sodiumpet-update /etc/sodiumpet-updater/tls
   install -m 0644 origin-cert.pem /etc/sodiumpet-updater/tls/origin-cert.pem
   install -m 0640 -o root -g sodiumpet-update origin-key.pem /etc/sodiumpet-updater/tls/origin-key.pem
   ```

2. 在 `/etc/sodiumpet-updater/config.json` 里加上两个路径，然后 `systemctl restart sodiumpet-updater`：

   ```json
   "tlsCert": "/etc/sodiumpet-updater/tls/origin-cert.pem",
   "tlsKey": "/etc/sodiumpet-updater/tls/origin-key.pem"
   ```

3. Cloudflare 侧：SSL/TLS 模式选 **Full (strict)**；Origin Rules 把目标端口改写成 `38733`。

证书或私钥缺失时服务会打一条 warning 并退回纯 HTTP，不会启动失败。
上线自检（源站自签链，curl 需要 `-k`）：

```bash
openssl s_client -connect 127.0.0.1:38733 -servername <域名> </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates
curl -k -sI https://127.0.0.1:38733/ -H 'Host: <域名>' | head -3
curl -s http://127.0.0.1:38733/health        # 明文仍然可用
```

访问日志会在客户端 IP 后面标出这一跳是明文还是 TLS，用来确认 Cloudflare 的回源方式：

```text
INFO 162.158.193.12 https "GET / HTTP/1.1" 200 -   ← CF 回源走 TLS（Full / Full strict）
INFO 112.120.48.94 http "GET /health HTTP/1.1" 200 -  ← 直连明文
```

`/api/android/latest` 返回示例：

```json
{
  "ok": true,
  "channel": "android",
  "latest": {
    "versionName": "0.4.2",
    "versionCode": 8,
    "minVersionCode": 0,
    "mandatory": false,
    "notes": "……",
    "url": "https://……（123 直链，没有则等于 mirror）",
    "mirror": "http://154.40.44.223:38733/dl/SodiumPet-0.4.2-android.apk",
    "sha256": "0cb72beb……",
    "size": 10848745,
    "publishedAt": "2026-12-05T08:51:04Z"
  },
  "update": true,
  "forced": false,
  "currentVersionCode": 7
}
```

客户端逻辑：`versionCode` 比本机大就提示更新；`url` 下载失败自动换 `mirror`；
传了 `sha256` 就一定校验。`minVersionCode` 大于本机 `versionCode` 时视为强制更新。

## 发版

```bash
# 全自动：确保 /sodiumpet 目录存在并开了直链空间 → 上传 APK（内容没变就复用）→ 取稳定直链 → 写清单
SP_UPDATE_TOKEN='<口令>' PAN123_CLIENT_ID=... PAN123_CLIENT_SECRET=... PAN123_FOLDER=sodiumpet \
  npm run update:publish -- --123 --verify-full

# 直链手动给（123 网页上传后复制）
SP_UPDATE_TOKEN='<口令>' npm run update:publish -- --url 'https://.../SodiumPet-0.4.3-android.apk'

# 只刷新清单里的直链（不重传镜像，沿用服务器上已有的包）
SP_UPDATE_TOKEN='<口令>' PAN123_CLIENT_ID=... PAN123_CLIENT_SECRET=... npm run update:link

# 只发镜像，客户端走 VPS 下载
SP_UPDATE_TOKEN='<口令>' npm run update:publish
```

- 版本号默认取 `android/app/build.gradle.kts`，可用 `--version` / `--code` 覆盖。
- 更新说明默认取 `docs/RELEASE-v<版本>.md`，自动压成几百字（去掉标题、安装、已知限制），
  也可以用 `--notes '...'` / `--notes-file <文件>` 覆盖。
- 上传的文件名固定为 `SodiumPet-<版本>-android.apk`，镜像就是 `/dl/` 下这个名字。
- 给了直链就一定校验：默认 `HEAD` 比对大小，加 `--verify-full` 会把直链整个下载下来比 `sha256`。
  校验不过直接失败，不会把错链接写进清单。
- 123 同目录不允许重名，内容变了要么换版本号（推荐），要么加 `--replace`：
  脚本会把旧文件移进回收站再传，并刷新直链缓存。
- 想先看流程不动服务器：加 `--dry-run`。
- 只更新清单、不传镜像：加 `--no-mirror`（服务器上已有同名镜像时会继续引用它，`npm run update:link` 就是这个组合）。
- 想回滚或重发旧版本加 `--force`（服务器默认拒绝更低 `versionCode`）。
- 每次成功写进清单的直链会追加到 `.123-links.jsonl`（已在 `.gitignore` 里），方便排查历史。

### 123 云盘：目录 → 直链空间 → 稳定直链

发版脚本按这个顺序走，全部走开放平台接口：

1. `GET /api/v2/file/list` 在根目录找 `sodiumpet`，没有就 `POST /upload/v1/file/mkdir` 建一个；
2. `POST /api/v1/direct-link/enable`（参数 `fileID` = **目录** id）为该目录开启直链空间，
   重复调用返回「已开启」时按成功处理；
3. `POST /upload/v1/file/create` + `get_upload_url` + `PUT` + `upload_complete` 上传 APK
   （命中秒传会跳过）；目录里已有同名同 `etag`（md5）的文件就直接复用；
4. `GET /api/v1/direct-link/url?fileID=<文件 id>` 取**稳定直链**，
   形如 `https://<uid>.cdn.123clouddisk.com/<uid>/sodiumpet/SodiumPet-0.4.3-android.apk`
   —— 不签名、不带过期时间，可以直接写进更新清单当分发地址；
5. 拿不到稳定直链（比如该账号没开直链空间）时才退回
   `GET /api/v1/file/download_info`，那是带 `t=` 签名的临时地址，几天后会失效。

| 变量 | 用途 |
| --- | --- |
| `PAN123_CLIENT_ID` / `PAN123_CLIENT_SECRET` | 开放平台应用的 clientID / clientSecret |
| `PAN123_FOLDER` | 云盘目录路径，默认 `sodiumpet`（支持 `a/b` 多级，会自动建；写纯数字则当成已有目录 id） |
| `PAN123_TOKEN` | 可选，直接给 access_token，跳过申请接口 |

`access_token` 接口有频率限制，所以脚本会把 token 连同 `expiredAt` 缓存到 `.123-token.json`
（已 gitignore），到期前 5 分钟才重新申请；也可以先用 `PAN123_TOKEN` 顶一段时间。

> **流量怎么算**（2026-12-05 在本项目账号上实测）：
>
> - 直链空间（`direct-link/url` 那种 `cdn.123clouddisk.com/...` 地址）下载**不占用**
>   「自用下载流量」——完整下一次 10.35 MB 的 APK，`/api/v1/user/info` 的 `directTraffic` 前后一致。
> - `download_info` 那种带 `t=` 签名的临时地址才走「自用下载流量」，免费账号 1 GB/天
>   （超出报 `5113`）；买了流量包后额度按 `directTraffic` 字段显示剩余字节。
> - 所以分发主路径用直链空间，流量包只影响「直链空间没开成、回退临时地址」这种兜底场景。
> - 发版脚本跑完会打印 `自用下载流量剩余：X GiB`，方便随时看。

也可以在 `android/local.properties`（已在 `.gitignore` 里）写同义的小写键，
本机发版就不用每次导出环境变量：

```properties
pan123ClientId=...
pan123ClientSecret=...
pan123Folder=sodiumpet
pan123Token=...
```

用的是这几个接口：`/api/v1/access_token` 换 token（body 字段是 `clientID` / `clientSecret`）、
`/api/v2/file/list` 找同名文件、`/upload/v1/file/mkdir` 建目录、
`/upload/v1/file/create` + `get_upload_url` + `PUT` + `upload_complete` 上传（命中秒传会跳过）、
`/api/v1/direct-link/enable` + `/api/v1/direct-link/url` 取稳定直链，
取不到时才 `fallback` 到 `/api/v1/file/download_info`。实现在 [scripts/pan123.mjs](../scripts/pan123.mjs)。
判断「是不是同一个包」用的是 123 返回的 `etag`（即 md5）与本地 APK 的 md5，比大小更可靠。

> 若 `download_info` 返回 `code=5113 自用下载流量不足`（免费账号每天 1 GB），
> 脚本会提示并降级成「只发服务器镜像」；如果本次目的就是刷新直链（`npm run update:link`），
> 会直接中止，避免把清单里已有的 123 地址冲掉。

稳定直链不签名也不过期，只有这两种情况才需要重跑 `npm run update:link`：
目录路径变了，或者文件被替换（`--replace` 后会刷新 CDN 缓存，一般不用手动重跑）。

## 安全与运维

- 明文 HTTP：口令和清单都在明文里传，只用于「不公开的私有更新通道」，不当作强安全边界；
  要更稳可以加一层 Nginx + 证书，把 `publicBase` 改成 `https://` 域名。
- 日志：`journalctl -u sodiumpet-updater -f`；状态：`systemctl status sodiumpet-updater`。
- 端口对外：防火墙需放行 38733（该 VPS 目前没启用 ufw，直接监听即可）。
- 备份：`/var/lib/sodiumpet-updater`（`state.json` 丢了就只剩已上传的包）。
