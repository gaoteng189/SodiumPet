# SodiumPet v0.3.2

修复 Android 版 AI 聊天无法解析流式输出：气泡和聊天页会把 `data: {...}` 原始 SSE
直接显示出来。

## 修复

- **流式解析**：新增共享的 `SseParser`，按 SSE 协议增量解析 `data:` 帧，
  正确拼接跨网络分片的 UTF-8 内容，忽略 `: ping` / `event:` 等非数据行，遇到 `[DONE]` 结束
- **不再泄漏原文**：原生 HTTP 通道此前用整段原始响应覆盖了解析结果，现已改为只累积增量文本
- **非流式兜底**：中转或代理忽略 `stream: true` 时，自动从完整 JSON 中提取回复
- **密钥保留**：渲染层回传脱敏密钥（`sk-1****abcd`）时不再覆盖真实密钥；
  修正了 `sk-` 开头密钥匹配不到掩码规则的问题（此前可能把掩码当成新密钥保存，导致 401）
- 接口地址填 `https://api.deepseek.com` 或 `https://api.deepseek.com/v1` 均可

## 验证

- 新增 `test/sse.test.mjs`（13 项）：单行解析、跨块切割、`[DONE]`、注释行、非流式兜底
- 用本地 SSE 模拟服务端到端验证：故意把每个 `data:` 帧拆成两段发送，
  回复仍正确拼接为完整文本，无原始 JSON 泄漏
- `npm test` 全部通过（路径守卫 16 项、IPC 守卫 14 项、SSE 13 项）

## 安装

- **Android**：下载 `SodiumPet-0.3.2-android.apk`，覆盖安装即可（同一签名）。
  首次启动授予「显示在其他应用上层」权限后点「启动桌宠」。
- **Windows**：桌面端无变化，仍使用
  [v0.3.0](https://github.com/gaoteng189/SodiumPet/releases/tag/v0.3.0) 的安装包。

## 已知限制

- Android 版暂不含本地音乐、歌词浮窗、编辑模式与 MOD
- APK 使用开发者自签名证书（CN=SodiumPet），后续版本需同一证书才能覆盖安装

> 本项目为个人兴趣项目，随缘修 Bug，欢迎 Fork / PR。
