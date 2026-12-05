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
| GET | `/health` | 否 | 存活检查 |
| GET | `/api/android/latest?versionCode=N` | 是 | 清单；`latest` 为 `null` 表示没有发布过 |
| GET | `/api/android/versions` | 是 | 最近 20 条发布历史 |
| GET | `/dl/<文件名>` | 否 | 镜像下载，支持 `Range` |
| GET | `/api/admin/state` | 是 | 当前清单 + 已有文件列表 |
| POST | `/api/admin/upload?name=<文件名>` | 是 | 裸包体上传 APK，返回 `sha256` / `size` |
| POST | `/api/admin/publish` | 是 | 写清单（JSON body） |
| POST / DELETE | `/api/admin/delete?name=<文件名>` | 是 | 删除镜像文件 |

鉴权头：`X-Update-Token: <口令>`（也接受 `Authorization: Bearer <口令>` 或 `?token=`）。
同一 IP 连续失败 10 次会临时封 300 秒。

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
# 123 直链拿到之后（推荐）
SP_UPDATE_TOKEN='<口令>' npm run update:publish -- \
  --apk android/app/build/outputs/apk/release/app-release.apk \
  --url 'https://……/SodiumPet-0.4.2-android.apk' \
  --notes-file docs/RELEASE-v0.4.2.md

# 只有服务器镜像
SP_UPDATE_TOKEN='<口令>' npm run update:publish -- --apk <apk 路径> --notes '本次更新……'
```

- 版本号默认取 `android/app/build.gradle.kts`，可用 `--version` / `--code` 覆盖。
- 上传的文件名固定为 `SodiumPet-<版本>-android.apk`，镜像就是 `/dl/` 下这个名字。
- 想回滚或重发旧版本加 `--force`（服务器默认拒绝更低 `versionCode`）。
- 换 123 直链不用重新上传包：带同样的 `--apk` 再执行一次（会自动覆盖同名镜像并刷新 `url`）。

## 安全与运维

- 明文 HTTP：口令和清单都在明文里传，只用于「不公开的私有更新通道」，不当作强安全边界；
  要更稳可以加一层 Nginx + 证书，把 `publicBase` 改成 `https://` 域名。
- 日志：`journalctl -u sodiumpet-updater -f`；状态：`systemctl status sodiumpet-updater`。
- 端口对外：防火墙需放行 38733（该 VPS 目前没启用 ufw，直接监听即可）。
- 备份：`/var/lib/sodiumpet-updater`（`state.json` 丢了就只剩已上传的包）。
