# SodiumPet v0.3.2

修复 AI 对话的流式输出解析，聊天不再满屏 `data: {"id":...}` 原始 JSON。

## 修复

- **AI 流式回复**：按 `text/event-stream` 逐行解析 `data:` 分片，取增量拼接成完整回复，
  不再把原始 SSE 文本塞进气泡；分片跨行、跨网络包、`\r\n` 换行、注释行与 `[DONE]` 都能正确处理
- 接口地址带不带 `/v1` 都可以正常对话
- 设置页保存打码后的密钥（形如 `sk-****abcd`）不再被误判成无效密钥

## 安装

- 下载 `SodiumPet-0.3.2-android.apk`，安装后打开，授予「显示在其他应用上层」权限，点「启动桌宠」。
  最低 Android 8.0（API 26），targetSdk 35；APK 使用开发者自签名证书（`CN=SodiumPet`），
  后续版本必须使用同一证书才能覆盖安装。
- 桌面版请看上游 [Tian-XiaRi/SodiumPet](https://github.com/Tian-XiaRi/SodiumPet)。

## 已知限制

- Android 版暂不含本地音乐、歌词浮窗、编辑模式与 MOD
- 部分国产 ROM 会清理前台服务，需要允许自启动并关闭电池优化
- 桌宠必须依赖「显示在其他应用上层」权限；未授权时启动会提示并自动停止
