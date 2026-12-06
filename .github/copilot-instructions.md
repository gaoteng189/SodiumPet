# 仓库约定（SodiumPet Android 移动端）

- 本仓库是 SodiumPet 的 **Android 移动端仓库**。每次发布 ARMv7、ARMv8 和 Universal 三个 APK，
  文件名分别以 `-android-armv7.apk`、`-android-armv8.apk` 和 `-android-universal.apk` 结尾。
- 不要在本仓库构建、打包或发布桌面安装包：`npm run pack`、`dist:win` / `dist:linux` / `dist:mac`、
  `electron-builder` 桌面目标、Windows 代码签名流程都不在本仓库执行，它们只随上游源码保留。
- 桌面版官方源码与发布在上游 `Tian-XiaRi/SodiumPet`；本仓库只同步上游源码，Android 相关代码独立维护。
- 唯一的发布流水线是 `.github/workflows/release.yml`（构建签名 APK，配置签名 secrets 时附加到 Release）。
- 版本号需同时更新 `package.json` 与 `android/app/build.gradle.kts` 的 `versionName` / `versionCode`；
  APK 必须用同一个 `CN=SodiumPet` 证书签名，否则老版本无法覆盖安装。
- 每次发布后把 Universal APK 同步到 123 云盘目录
  <https://yun.123pan.cn/?homeFilePath=44846618>（这是**存储目录**，给更新服务取直链用）；
  面向用户的分享页是 <https://1820211945.share.123pan.cn/123pan/ofYojv-0rEZh>。
