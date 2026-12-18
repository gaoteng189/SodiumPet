# 小钠 · 化学元素拟人桌宠 · Android 移动端

[![GitHub](https://img.shields.io/badge/GitHub-gaoteng189%2FSodiumPet-181717?logo=github)](https://github.com/gaoteng189/SodiumPet)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **本仓库仅为移动端（Android）仓库。** 桌面版（Windows / Linux / macOS）的官方源码与发布请看上游
> [Tian-XiaRi/SodiumPet](https://github.com/Tian-XiaRi/SodiumPet)，本仓库只跟踪上游源码并维护 Android 端。

把「小钠」搬到手机上：**悬浮在其他应用之上的 Live2D 桌宠**，配上面板、养成、AI 对话与资料库。
内置角色「小钠」= 钠（Na）拟人，来自 EL-Cross-Lab；也支持导入任意 Live2D 模型按普通桌宠使用。

## 立绘授权

角色的 Q 版 / 官方立绘**允许个人自印、二创**（需署名「原画：Tian_XiaRi · EL-Cross-Lab」），商用、批量分发、AI 训练需另行授权。

完整规则与联系方式见授权页：<https://tian-xiari.github.io/el-cross-lab-license/>

## 平台支持

| 平台 | 状态 | 仓库 |
| --- | --- | --- |
| Android 8.0+ | 本仓库维护 | 就是这里 |
| Windows 10/11 | 官方桌面版 | [Tian-XiaRi/SodiumPet](https://github.com/Tian-XiaRi/SodiumPet) |
| Linux（X11 / Wayland） | 社区移植版 | [git.hinomori-minori.com/deepseek/SodiumPet](https://git.hinomori-minori.com/deepseek/SodiumPet) |

## 下载

> ⚠️ 仓库右上角 “Code → Download ZIP” 是**源代码**，没有 APK；可安装的包请从 Releases 或 123 云盘下载。

新版本在 [GitHub Releases](https://github.com/gaoteng189/SodiumPet/releases/latest) 提供三种独立安装包，任选其一。根据设备的 Android 系统架构选择：

| Android 系统架构 | 安装包 |
| --- | --- |
| 32 位 ARM（`armeabi-v7a`） | `SodiumPet-<版本>-android-armv7.apk` |
| 64 位 ARM（`arm64-v8a`） | `SodiumPet-<版本>-android-armv8.apk` |
| 不确定架构，或需要在不同设备上安装 | `SodiumPet-<版本>-android-universal.apk` |

国内也可以从 [123 云盘分享页](https://1820211945.share.123pan.cn/123pan/ofYojv-0rEZh) 下载通用版。

安装环境：Android 8.0（API 26）及以上，targetSdk 35。APK 使用开发者自签名证书
（`CN=SodiumPet`），后续版本需同一证书才能覆盖安装。

## 功能

- **悬浮桌宠**：前台服务承载 Live2D 悬浮窗，浮在其他应用之上；拖动移动、松手贴边、双指捏合缩放
- **长按菜单**：放大 / 缩小、聊天、音乐、投喂、面板、互动、商店、设置、资料库、歌词浮窗、编辑模式、MOD、睡觉、取消活动、收起、退出
- **状态养成**：饱食 / 石蜡油 / 电子 / 心情 / 氧化度 / 好感度，离线半速结算；上限随等级增长
- **等级与任务**：化学风格 118 个元素（含超 118 循环）；工作 / 学习 / 玩耍，单任务倍率 1~10×
- **经济与成就**：试剂店、每日特价、每日礼包、事故表、39 个成就（每个存档独立）
- **AI 对话**：OpenAI 兼容接口流式回复（默认 DeepSeek），气泡同步显示；本地知识库关键词注入
- **本地音乐**：导入音频（mp3 / m4a / aac / wav / ogg / flac）后播放，进度拖动、上一首 / 下一首、
  单曲循环、随机播放、音量、"我的歌单"收藏，播放时通知栏可控制
- **歌词浮窗**：读取同名 `.lrc` 按时间轴显示当前句；独立置顶浮窗可拖动、点击暂停 / 继续、✕ 关闭，
  底色 / 文字色 / 描边色 / 字号都能在编辑模式里调
- **编辑模式**：物品与活动的可视化表单（名称、价格、加成、时长、解锁等级…），
  歌词浮窗样式，以及高级 JSON 编辑与"恢复内置数据"
- **MOD 支持**：导入 / 启停 / 删除 `mods/*.json`，可新增或覆盖物品与活动、按 id 删除条目；
  加载前做结构校验，坏文件单独跳过并在页面里报错
- **在线更新**：设置 → 更新 检查新版本、下载、`sha256` 校验后拉起系统安装；启动页每天自动检查一次，
  有新版会多出一条提示按钮。清单来自自建更新服务器（`http://154.40.44.223:38733`），
  安装包优先走 123 云盘直链、失效回落服务器镜像
- **资料库**：照片（分类 / 收藏 / 导入）、文件袋、知识库、工作区；系统文件选择器导入
- **多存档与皮肤**：每份存档独立状态与皮肤；支持导入 Live2D 皮肤 zip
- **外观**：跟随系统深浅色，白 / 黑 / 天蓝三套 Material 3 配色；窄屏侧栏自动折叠
- **默认尺寸**：0.75 倍（150×352dp），上限按屏幕高度自动限制

Android 端没有桌面版的歌词任务栏挂件（改用可拖动的置顶歌词浮窗），编辑模式也不做周期表取色器，
换成了色相 / 饱和度 / 亮度 / 不透明度滑块加十六进制输入的取色器。

## 使用

1. 安装 APK，首次启动允许「安装未知来源应用」。
2. 打开「桌宠控制台」→ 授予「显示在其他应用上层」→ 点「启动桌宠」。
3. 桌宠出现后：拖动移动、轻点摸头、长按菜单、双指缩放。
4. 长按菜单 → 设置 → AI，填接口地址 / 模型 / 密钥即可对话；不填时使用本地台词。
5. 通知栏常驻：可收起 / 显示桌宠、退出。

**部分国产 ROM 会清理前台服务**，需要在系统设置里允许自启动并关闭电池优化，
否则桌宠会在一段时间后消失。

## 从源码构建

前置：Node.js 20+、JDK 21、Android SDK（platform 35、build-tools 34+）。不要求安装 Android Studio。

```bash
npm install
npm run android:apk          # 调试包
npm run android:apk:release  # 正式包，签名需配置 keystore
```

签名：把 keystore 信息写进 `android/keystore.properties`（已在 `.gitignore` 中排除）：

```properties
storeFile=/path/to/sodiumpet-release.jks
storePassword=...
keyAlias=sodiumpet
keyPassword=...
```

也可以直接用 Android Studio 打开 `android/` 目录，或 `cd android && ./gradlew :app:assembleDebug`（一次产出 ARMv7、ARMv8、Universal 三个调试包）。

> 本仓库只出 Android 安装包。`npm run pack` / `dist:win` / `dist:linux` / `dist:mac` 这些桌面打包脚本
> 是跟随上游源码保留的，本仓库不使用、也不发布任何桌面产物。

## 目录结构（移动端相关）

```text
android/                      Android 工程（悬浮桌宠服务、界面与原生桥接）
src/renderer/src/platform/    宿主适配层：Android 引擎、SDK 桥、主题、资源路径
src/renderer/src/mobilechat/  手机端聊天页
src/shared/                   与桌面端共用的状态模型、元素表、成就、对话、SSE 解析
docs/ANDROID.md               Android 版实现与限制说明
docs/RELEASE-*.md             各版本发布说明
server/                       更新服务器（清单 + APK 镜像，Python 标准库）
scripts/publish-update.mjs    发版时上传 APK 并写更新清单
```

## 发布流程（维护者）

推送版本标签后，`.github/workflows/release.yml` 构建 ARMv7、ARMv8 和 Universal 三个 Android 包。配置签名 secrets 后，流水线会把三个 APK 附到对应的 GitHub Release。

1. 更新版本号：`package.json` 与 `android/app/build.gradle.kts` 的 `versionName` / `versionCode`
2. 编写 `docs/RELEASE-v<版本>.md`
3. 本地构建并签名：运行 `npm run android:apk:release`，再运行
   `node scripts/collect-android-apks.mjs` 将本版本的三个 APK 按发布文件名复制到 `release/`。
4. 打 tag 并推送：`git tag -a v<版本> && git push origin main v<版本>`
   - CI 需要以下仓库 secrets 才能产出签名包并附加到 Release，缺省时流水线只留未签名产物：
     `ANDROID_KEYSTORE_BASE64`（keystore 的 base64）、`ANDROID_KEYSTORE_PASSWORD`、
     `ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`
   - 签名包必须用同一个 `CN=SodiumPet` 证书，否则老版本无法覆盖安装
5. 手动发布（CI 没签名，或要补传时）：`node scripts/publish-release.mjs v<版本>`
6. **将 Universal 包推送到更新服务器**：`SP_UPDATE_TOKEN=<口令> npm run update:publish -- --123 --verify-full`
   （配了 `PAN123_CLIENT_ID` / `PAN123_CLIENT_SECRET` 时会自动把 APK 传到云盘 `sodiumpet` 目录、
   为该目录开启直链空间并取稳定直链；目录名用 `PAN123_FOLDER` 改；不传直链就只发服务器镜像）
   - CI 在打 tag 且配了 `UPDATE_TOKEN` 时会自动跑这一步：123 凭据放在
     `PAN123_CLIENT_ID` / `PAN123_CLIENT_SECRET` secret 里，目录固定为 `sodiumpet`；
     本机也可以把 `pan123ClientId` / `pan123ClientSecret` / `pan123Folder`
     写进 `android/local.properties`（已 gitignore）
   - 123 同目录不允许重名：脚本会先查同名文件，内容不同就自动把旧包移进回收站再上传；
     想保留旧包并直接报错，加 `--keep-existing`
7. 手动补传 123 云盘时，使用本次 Release 的 Universal 包。第 6 步使用 `--123` 时会自动上传该包。

发版时的逐项检查与踩过的坑见 [`docs/RELEASE-CHECKLIST.md`](docs/RELEASE-CHECKLIST.md)。

## 上游同步

本仓库从上游 `Tian-XiaRi/SodiumPet` 合并桌面端更新。Android 相关代码在本仓库独立维护，本仓库不向上游提交 PR。

```bash
git fetch upstream
git merge upstream/main
```

## 致谢 / 素材说明

- 内置表情包与「小钠」立绘为上游项目自制素材（见 `assets/`）
- Live2D Cubism Core 版权归 Live2D Inc.，使用需遵守其许可
- 玩法设计参考了「虚拟桌宠模拟器（VPet）」的部分思路，代码为独立实现
- 元素特征文案结合真实化学性质与 EL-Cross-Lab 世界观撰写

## License

MIT（第三方资源除外，详见 [NOTICE](NOTICE)）
