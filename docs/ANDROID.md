# SodiumPet for Android

Android 8.0 及以上版本通过前台服务显示桌宠。面板、设置、养成和存档使用 Kotlin，角色由官方 Cubism SDK for Java 的 Android Core 与 OpenGL ES 渲染。Android 构建直接打包模型、纹理和着色器。

## 构建

安装 JDK 21、Android SDK Platform 35，并从 [Live2D 官网](https://www.live2d.com/en/sdk/download/java/) 下载 Cubism 5 SDK for Java R5。将 `CUBISM_JAVA_SDK` 指向包含 `Core` 和 `Framework` 的解压目录。也可以向 Gradle 传入 `-PcubismSdk=目录`。

```powershell
$env:CUBISM_JAVA_SDK = 'C:\SDKs\CubismSdkForJava-5-r.5'
cd android
.\gradlew.bat :app:assembleDebug
```

APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。已有本地签名配置时，运行 `:app:assembleRelease` 可生成签名包。仓库根目录也提供 `npm run android:apk` 和 `npm run android:apk:release`。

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


## 模拟器验收

在 MuMu 的多标签模式下，启动页关闭时可能移除应用所在的显示屏。前台服务会在桌面屏幕重新创建角色、气泡和菜单。回到安卓桌面后运行 `node scripts/android-selftest.mjs overlay`，并长按角色检查菜单。
