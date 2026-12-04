# 小钠 · 化学元素拟人桌宠（SodiumPet）
[![GitHub](https://img.shields.io/badge/GitHub-Tian--XiaRi%2FSodiumPet-181717?logo=github)](https://github.com/Tian-XiaRi/SodiumPet)
[![Gitee](https://img.shields.io/badge/Gitee-TianXiaRi%2Fsodium--pet-C71D23?logo=gitee)](https://gitee.com/TianXiaRi/sodium-pet)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)


一个跑在 Windows 桌面上的 Live2D 桌宠：化学元素拟人世界观、经济与任务系统、本地音乐播放器、成就、知识库、MOD 支持，以及可自定义的界面图标。

> 内置角色「小钠」= 钠（Na）拟人，来自 EL-Cross-Lab。也支持导入任意 Live2D 模型，并按「普通桌宠」风格使用。
> **仓库**：GitHub（主）<https://github.com/Tian-XiaRi/SodiumPet> · Gitee 国内镜像 <https://gitee.com/TianXiaRi/sodium-pet> · 欢迎 PR / issue

## 关于维护

本项目为**个人兴趣开源**，作者目前**学业繁忙**，**随缘修 Bug**。

- 不保证及时回复 issue / PR，也不承诺固定的更新节奏；
- 欢迎 **Fork（分支）** 自行修改，也欢迎提 **PR（合并请求）**，能合的都会合；
- 如果你急着用某个修复，Fork 后自己改是最快的路径；
- 二次分发请遵守 MIT 许可并保留原作者署名。

## 平台支持

| 平台 | 状态 | 仓库 |
|---|---|---|
| Windows 10/11 | 官方版本 |  |
| Android 8.0+ | 悬浮桌宠 + 完整面板（WebView 复用同一套界面） | 本仓库 `android/`，见 [docs/ANDROID.md](docs/ANDROID.md) |
| Linux（X11 / Wayland） | 社区移植版（XWayland + KDE 全局光标桥接 + 安装脚本） | [git.hinomori-minori.com/deepseek/SodiumPet](https://git.hinomori-minori.com/deepseek/SodiumPet) |

> **Linux 版说明**：由社区基于本仓库移植，新增 Linux 桌面支持——默认通过 XWayland 保留透明置顶 / 拖拽 / 鼠标穿透，KDE Plasma 下用 KWin 脚本桥接全局光标，附 `scripts/linux/install.sh` 一键安装与自启动。本仓库保持 Windows 官方版本；Linux 相关问题请到该移植仓库提 issue。
>
> 欢迎把自己的移植 / 分支告诉我，我会加进这张表（请注明基于的 commit 与许可）。

## 下载（Windows 直接可运行）

> ⚠️ **不要点仓库右上角的 "Code → Download ZIP"**：那是**源代码**，里面没有 exe（`out/`、`release/` 都不入库）。要能直接运行的版本，请从 **Releases** 下载。

- **GitHub（推荐）**：<https://github.com/Tian-XiaRi/SodiumPet/releases/latest>
  - 下载 `SodiumPet-0.2.2-win64.zip` → 解压 → 双击里面的 `SodiumPet.exe`
- **Gitee 国内镜像**：<https://gitee.com/TianXiaRi/sodium-pet/releases>
  - 下载 `SodiumPet-0.2.2-win64.7z.001` 和 `.002` **两个分卷**（单个附件限 100MB）→ 放在同一个文件夹 → 用 [7-Zip](https://www.7-zip.org/) 右键 `.001` → 解压 → 双击 `SodiumPet.exe`

运行环境：Windows 10/11 x64。首次启动若弹出 SmartScreen「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」（未做代码签名，正常现象）。

> 额外素材：**藿藿 Live2D 模型**是单独附件（藿藿Live2D模型.zip），不是程序包，别下错了。

## 功能一览

- **Live2D 立绘**：透明置顶窗口、拖动、摸头、视线跟随、双击/右键菜单
- **状态系统**：饱食 / 石蜡油 / 电子 / 心情 / 氧化 / 亲和（化学风格），普通风格自动替换为饱食/口渴/精力/清洁度等
- **等级**：化学风格 = 118 个元素（含电子排布与超 118 循环），普通风格 = 300 级
- **经济**：试剂店（商店）、每日特价、每日礼包、物品使用与喜好加成、事故表、翻车免罚
- **任务**：工作 / 学习 / 玩耍，等级跨度递增，单任务倍率调整（1~10×）
- **成就**：39 个成就，每个存档独立
- **详细面板**：统计表（完整零填充）、统计总结、生日祝福、活动日志、等级预览（周期表 + 元素特征）
- **本地音乐**：选择文件夹自动扫描（支持子目录）、分组折叠、我的列表、音量、循环/随机、同名 `.lrc` 歌词
- **歌词浮窗**：置顶透明、可拖动、可关闭，底色/字色/描边/字号可调
- **资料库**：照片（分类/收藏/导入）、文件袋、知识库、工作区
- **AI 对话**：OpenAI 兼容接口（流式）、识图 / 看屏幕、联网搜索、本地知识库注入、工作区写文件
- **多存档**：每份存档独立状态、皮肤、图鉴与生日；支持新建/切换/重命名/删除
- **编辑器**：改物品/活动（名称、图标、简介、价格、等级、奖励）、改等级描述与图标、周期表配色（可视化格子上取色、另存自定义方案）、底栏按钮图标（内置表情包或导入图片）
- **MOD**：外挂 JSON 增加/覆盖物品与活动

## 下载与运行

1. 从 [Releases](../../releases) 下载 `SodiumPet-*-win64.zip`，解压后双击 `SodiumPet.exe` 即可运行（数据会生成在 exe 同级的 `data/`、`skins/` 目录）。
2. 首次启动会在可执行文件旁或用户数据目录创建 `data/`（存档、皮肤、图库、知识库等）；想换位置：设置 → 存档 →「更改…」，程序会把数据复制过去并自动重启，旧目录保留。
3. 右键桌宠 → 设置 → AI，填接口地址 / 模型 / 密钥即可对话（不填则用本地台词）。

**⚠️ 请解压到普通用户目录**（桌面、D 盘之类）。不要放在受管目录 / 沙箱工作区 / 有 ACL 限制的文件夹里——这类目录会拦截进程创建，表现为一启动就退出（`0x80000003`），换到普通目录立刻正常。

**启动后立刻退出、没有窗口？** 先看终端里有没有设置环境变量 `ELECTRON_RUN_AS_NODE`。这个变量会让 Electron 退化成纯 Node 运行——直接执行完主脚本就退出，退出码 0、没有任何报错。从资源管理器 / 快捷方式双击启动不受影响；只有在这种终端里用 `Start-Process` 之类的方式启动才会中招，`set ELECTRON_RUN_AS_NODE=` 后再启动即可。

**关于全屏游戏**：Windows 的「独占全屏」下，任何桌面窗口都无法覆盖（系统限制）。程序已经做了这些事：

- 检测到显示模式变化（切全屏多半会触发）时自动把桌宠收起来，退出游戏后自动放回；
- 全局快捷键 **Ctrl+Alt+H** 随时收起 / 唤出桌宠；
- 设置 → 图形 里可以关掉「全屏游戏时自动收起」。

玩游戏建议用「无边框窗口 / 窗口化全屏」模式，这种模式下桌宠会正常显示在最上层。

> 需要 Windows 10/11 x64。

## 分发 / 部署注意

- **未做代码签名**：双击会弹「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」即可。企业机如果开了「仅运行签名应用」策略会直接拦下，这种情况只能采购 OV/EV 证书签名，或让 IT 加白名单。
- **压缩包来自网络**：可能带 MOTW 标记，必要时在目标机对 `SodiumPet.exe` 和 `resources\app.asar` 执行一次 `Unblock-File`。
- **系统要求**：Windows 10 1809+ / Windows 11 x64。Win7 / 8.1 和 ARM64 不支持（Electron 45 的限制）。
- **需要联网**：AI 对话 / 联网搜索默认走 `api.deepseek.com`，要在 设置 → AI 填 API Key；完全离线时只有本地台词。API Key 现在用系统凭据加密存盘（Windows DPAPI）。
- **升级 / 换盘**：新版默认用 exe 同目录。如果检测到旧数据目录（`E:\SodiumPet`、`%APPDATA%\SodiumPet`）且有存档，会先把旧数据**复制**到新目录再启动，旧目录保留。想指定位置：设置 → 存档 →「更改…」，或设环境变量 `SODIUM_PET_HOME`。
- **同机跑两个版本**：默认共用同一数据目录，第二个实例会提示「小钠已经在运行」；需要并存就给它们设不同的 `SODIUM_PET_HOME`。

## 从源码构建

```bash
pnpm install   # 或 npm install
npm run build  # 编译主进程 + 渲染进程
npm start      # 本地运行
npm run pack   # 打包解压版（release/win-unpacked）
npm run dist   # 打包单文件 portable exe（需要系统允许创建符号链接/管理员权限）
```

## 目录结构

```
src/
  main/        主进程（窗口、协议、IPC、状态存储、LLM、音乐服务）
  preload/     contextBridge 暴露的 pet API
  renderer/    React 界面（桌宠、面板、气泡、菜单、对话条、资料库、详情、编辑、音乐、歌词）
  shared/      共享逻辑（状态模型、元素表、成就、对话、目录、MOD）
assets/skins    内置皮肤（xiaona）
assets/stickers 表情包（可用于底栏图标/应用图标）
android/        Android 宿主工程（悬浮桌宠服务 + WebView 界面，见 docs/ANDROID.md）
```

## MOD

把 `*.json` 放进 `data/mods/` 或 设置 → 存档 → 添加 MOD，重启生效：

```json
{
  "name": "我的扩展",
  "items": [
    { "id": "mytea", "icon": "🧋", "name": "特调溶液", "nameNormal": "特调奶茶",
      "category": "drink", "price": 18, "desc": "实验级甜度", "descNormal": "甜度刚好",
      "effects": { "electron": 12, "mood": 6 } }
  ],
  "jobs": [
    { "id": "mylab", "icon": "🔬", "name": "整理样品柜", "nameNormal": "整理书柜",
      "kind": "work", "minutes": 12, "coin": 60, "exp": 14, "electron": 10,
      "satiety": 5, "mood": 1, "level": 2, "desc": "按编号排好", "descNormal": "按颜色排好" }
  ],
  "removeItems": [],
  "removeJobs": []
}
```

## 代码签名（SignPath 开源计划）

Windows 版本的代码签名由 [SignPath Foundation](https://signpath.org) 免费提供（开源项目计划）。

本项目使用 [SignPath.io](https://signpath.io) 的开源免费签名服务，配置在 `.github/workflows/sign-windows.yml`。

**一次性配置**

1. 在 <https://signpath.org> 提交开源项目申请（仓库地址、License、维护者信息）；通过后会给你一个组织。
2. 安装 [SignPath GitHub App](https://github.com/apps/signpath) 并授权本仓库。
3. SignPath 控制台里建 Project（slug 例如 `SodiumPet`）和 Signing Policy（例如 `release-signing`；测试阶段可用 `test-signing`）。
4. 上传 [`signpath/artifact-configuration.xml`](signpath/artifact-configuration.xml) 作为 Artifact Configuration。
5. GitHub 仓库 Settings → Secrets and variables → Actions 里配置：
   - Secrets：`SIGNPATH_API_TOKEN`、`SIGNPATH_ORGANIZATION_ID`
   - Variables：`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_SIGNING_POLICY_SLUG`、`SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`
6. 到 Actions → **Sign Windows build (SignPath)** → Run workflow，填要签名的 tag，勾选覆盖 Release 即可。

**注意**

- 没配 secrets 时这个 workflow 和普通发布流程互不影响，Release 里仍是未签名包。
- 签名顺序必须是「打包（写图标/版本信息）→ 签名 → 打 zip」，rcedit 如果跑在签名之后会让签名失效。
- SignPath 的 OSS 计划要求构建作业全部使用 GitHub 托管 runner，`sign-windows.yml` 已满足。

## 致谢 / 素材说明

- 内置表情包与「小钠」立绘为本项目自制素材（见 `assets/`）。
- Live2D Cubism Core 版权归 Live2D Inc.，使用需遵守其许可。
- 参考了「虚拟桌宠模拟器（VPet）」的部分玩法设计（数值、任务倍率、成就、音乐等思路），代码为独立实现。
- 元素特征文案结合真实化学性质与 EL-Cross-Lab 世界观撰写。
- 感谢 **暮雨烟然** 在发布前对 Windows 版本做的独立复核：发现 zip 中文文件名编码、数据目录优先级、单实例静默退出、API Key 明文落盘等问题，直接推动了 v0.1.6 的分发相关修复。

## License

MIT（第三方资源除外，详见 NOTICE）


## 跨平台构建

```bash
npm ci
npm run build

npm run dist:win     # Windows：release/SodiumPet-0.2.2-win64.zip
npm run dist:linux   # Linux：AppImage + deb（需在 Linux 上执行）
npm run dist:mac     # macOS：dmg + zip（需在 macOS 上执行）

npm run android:apk  # Android：android/app/build/outputs/apk/debug/app-debug.apk
```

打 tag（如 `v0.1.6`）推送到 GitHub 会触发 `.github/workflows/release.yml`，自动构建三平台产物并附到 Release。

> Linux 桌面（尤其 Wayland 透明窗口、KWin 全局光标）建议优先使用社区移植版：
> <https://git.hinomori-minori.com/deepseek/SodiumPet>

## 版本目录约定

- 仓库本身不按版本分目录，`main` 分支永远是最新源码；历史版本看 Releases 页面。
- 作者本地开发时每个版本单独复制一份工作目录（`v<版本号>`），打包产物放各自目录下的 `release/`，互不覆盖；这只影响本地，不影响克隆仓库的人。
- 版本号遵循语义化版本（如 `v0.1.6`、`v0.2.0`）。
