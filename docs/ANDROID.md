# SodiumPet for Android

Android 8.0 及以上版本通过前台服务显示桌宠。面板、设置、养成和存档使用 Kotlin，角色由官方 Cubism SDK for Java 的 Android Core 与 OpenGL ES 渲染。Android 构建直接打包模型、纹理和着色器。

## 构建

安装 JDK 21、Android SDK Platform 35，并从 [Live2D 官网](https://www.live2d.com/en/sdk/download/java/) 下载 Cubism 5 SDK for Java R5 和 R1。R5 用于 ARM64 和 x86 系列，R1 提供 ARMv7 的 Java 运行时和原生库。在 ARMv7 设备上，可使用 R1 支持的模型，包括内置小钠。两个 SDK 的解压目录均应包含 `Core` 和 `Framework`。

```powershell
$env:CUBISM_JAVA_SDK = 'C:\SDKs\CubismSdkForJava-5-r.5'
$env:CUBISM_LEGACY_SDK = 'C:\SDKs\CubismSdkForJava-5-r.1'
cd android
.\gradlew.bat :app:assembleDebug
```

三种安装包是同一个应用模块下的三个 ABI 变体（`abi` 维度），分别写入
`android/app/build/outputs/apk/<变体>/<构建类型>/`。配置本地签名后运行 `:app:assembleRelease`
一次产出全部三份，仓库根目录也提供 `npm run android:apk` 和 `npm run android:apk:release`。

| 发布包 | 变体 | 签名构建产物 |
| --- | --- | --- |
| ARMv7 | `armv7` | `armv7/release/app-armv7-release.apk` |
| ARMv8 | `armv8` | `armv8/release/app-armv8-release.apk` |
| Universal | `universal` | `universal/release/app-universal-release.apk` |

ARMv7 和 Universal 变体额外打包 R1 的 `assets/cubism-armv7.dex` 与 `armeabi-v7a` 原生库；
ARMv8 变体只含 `arm64-v8a`，不携带 R1 渲染器，构建它时也不需要 `CUBISM_LEGACY_SDK`。
`node scripts/collect-android-apks.mjs <版本>` 会核对三份产物的 ABI 与渲染器内容。

## 存档和升级

使用同一签名覆盖安装后，首次启动会读取旧版本地数据库的副本，按档案迁移等级、物品、设置、聊天和媒体索引。新的养成数据写入应用私有目录中的 `files/native-game.json`；照片、知识库、文件和导入的模型继续使用 `files/pet/`。

## 安装与使用

1. 安装 APK（首次需要允许「安装未知来源应用」）。
2. 打开「小钠桌宠」→「启动桌宠」→ 授予**显示在其他应用上层**权限。
3. 桌宠出现后：
   - 拖动 = 移动位置（可在设置中开启或关闭贴边吸附）
   - 轻点 = 摸头
   - 双指捏合 = 调整大小（松手后写回配置）
   - 长按 = 悬浮菜单（放大/缩小、聊天、投喂、面板、互动、商店、设置、资料库、睡觉、退出）；
     菜单打开时桌宠保持可见，点空白处或按返回键关闭
4. 尺寸还可以在「设置 → 图形 → 缩放等级」里调；Android 端会把窗口按 200×470dp 等比缩放，
   支持 0.5–1.5 倍，默认 0.75 倍。小屏上会等比缩小基准尺寸，使整个缩放范围都能使用。
5. 通知栏常驻：可收起/显示桌宠、退出。

## 本地音乐与歌词浮窗

- 侧栏「本地音乐」或长按菜单「音乐」进入播放器：导入音频后自动出现在列表，
  支持进度拖动、上一首 / 下一首、单曲循环、随机播放、音量调整和「我的歌单」收藏。
- 音频放在应用私有目录 `files/pet/files`，播放由应用级播放器负责，切到其他页面或回到桌面仍在播放；
  播放中通知栏提供上一首 / 暂停 / 下一首，通知权限被拒时只影响通知栏控制。
- 歌词读取与音频**同目录、同文件名**的 `.lrc`（UTF-8）。可以用播放器里的「导入歌词（.lrc）」导入，
  也支持 `[offset:]`、`mm:ss.xx` / `mm:ss:xx` 等常见写法。
- 长按菜单、音乐页、设置 → 互动、编辑模式 → 歌词浮窗都能开关浮窗；浮窗可拖动，
  点击暂停 / 继续，点 ✕ 关闭。样式（底色 / 文字色 / 描边色 / 字号）在编辑模式里实时预览并保存。

## 编辑模式

- 「物品」「活动」用表单编辑：名称、普通风格名称、图标、分类 / 类型、价格、时长、金币、经验、
  六项状态加成、描述等；保存后写入 `catalog.json` 并立即重载。
- `catalog.json` 里的 `items` / `jobs` 是**整份列表**（与桌面版一致），编辑模式会自动带上全部条目，
  不需要手写完整数组。
- 「高级 JSON」可直接改 `catalog.json`（等级、突发事件、周期表配色等），也可以「恢复内置数据」删掉覆盖文件。
- 「歌词浮窗」分类可调底色 / 文字色 / 描边色 / 字号，带实时预览；
  取色方式是自绘取色器：色相 / 饱和度 / 亮度 / 不透明度滑块 + `#rrggbb` / `rgba()` 输入 + 快捷色块。
- MOD 提供的条目由 MOD 控制，编辑模式里的修改对它们不生效。

## MOD

- MOD 是 JSON 文件，放在应用私有目录 `files/pet/mods`，导入入口在「MOD 管理」页。
- 支持 `items` / `jobs` 新增或按 id 覆盖、`removeItems` / `removeJobs` 删除、`levels` 覆盖等级说明。
- 加载前校验结构：不是合法 JSON 或缺 `id` / `name` 的文件会被跳过，页面上会列出失败原因，
  其余 MOD 照常加载。
- 启用 / 停用只是给文件名加 `.disabled`，删除才真正移除；改完点「重新加载」也可立即生效。
- 「生成示例 MOD」会在 mods 目录写一个带物品与活动的示例，可直接照着改。

## 在线更新

- 三种安装包的应用内更新统一下载 Universal 包。版本清单由自建更新服务器提供（默认 `http://154.40.44.223:38733`），安装包优先从 123 云盘直链下载，
  直链失效时回落到服务器镜像；下载完按清单里的 `sha256` 校验，校验不过不会拉起安装。
- **服务器地址与访问口令编译进 APK**（`BuildConfig.UPDATE_SERVER` / `UPDATE_TOKEN`），
  应用内不提供修改入口，避免用户被引导到第三方更新源。要改地址只能重新构建：
  本地读 `android/local.properties` 的 `updateToken`，CI 读 `UPDATE_TOKEN` secret。
- 入口：设置 → 更新（当前版本、检查更新、关掉自动检查）；启动页发现新版本时会多出一个提示按钮。
- 安装包地址写在清单的 `url` 里，由发版脚本从 123 云盘现取：
  脚本会确保云盘 `sodiumpet` 目录存在并开启「直链空间」，上传 APK 后取
  `https://<uid>.cdn.123clouddisk.com/<uid>/sodiumpet/SodiumPet-<版本>-android.apk` 这种稳定直链
  ——不签名、不过期，直接当分发地址用；取不到稳定直链时退回带签名的临时地址。
- 123 直链会过期或失效时，客户端自动回落到 `mirror`（VPS 镜像）。
- 发版脚本还会校验直链：默认比大小，`--verify-full` 会下载整个包比 `sha256`，对不上就不写清单。
- 123 分享页会把 APK 后缀改成 `.bak` 防误执行，这对客户端没影响：下载后存成
  `SodiumPet-<版本>.apk`，再按 `sha256` 校验，与后缀无关。
- 首次安装新版本后需要允许「安装未知应用」，系统会自己跳到授权页，回来再点一次「下载并安装」即可。
- 服务器部署与发版流程见 [server/README.md](../server/README.md)。
- 访问密码不打进仓库：本地构建读 `android/local.properties` 的 `updateToken`，
  CI 构建读 `UPDATE_TOKEN` secret，两者都没有时客户端留空、需要用户在设置页自己填。

## 模拟器验收

在 MuMu 的多标签模式下，启动页关闭时可能移除应用所在的显示屏。前台服务会在桌面屏幕重新创建角色、气泡和菜单。回到安卓桌面后运行 `node scripts/android-selftest.mjs overlay`，并长按角色检查菜单。

## 文案与多语言

- 界面文案全部放在 `res/values/strings.xml`（中文）与 `res/values-en/strings.xml`（英文）。
  改文案只要改这两个文件，不要写回 Kotlin。
- 游戏内容（物品 / 活动 / 台词 / 等级说明）来自 `assets/game_catalog.json` 或 `catalog.json`，
  不参与界面翻译；`NativeGame` 里的台词与知识库提示词同理。
- 带参数用位置占位符（`%1$s` / `%1$d`），调用侧统一走 `Context.s(id, *args)`（见 `Strings.kt`）。
- 轮询、心跳等时间常量集中在 `PetTiming.kt`，避免散落的裸数字（如 `150L` / `1000L`）。
- 切换语言：系统设置里改语言，或用 `adb shell cmd locale set-app-locales lab.elcross.sodiumpet --locales en-US`
  只改本应用。
