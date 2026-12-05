# 小钠桌宠 · M0 交付说明（SPEC v1.0）

> 状态：**M0 完成并已安装到 `E:\SodiumPet`**。
> 已实测：Live2D 模型加载、Cubism 5 Core、透明窗口、托盘、拖拽、单击摸头。

---

## 1. 这一版做到哪了

| 能力 | 状态 |
| --- | --- |
| 透明、无边框、置顶、不占任务栏的窗口 | ✅ |
| 小钠 Live2D 模型（Cubism 5.1 Core）站立、呼吸、物理 | ✅ |
| 按住拖动窗口位置 | ✅ |
| 单击 = 摸头（点头动作 + 微笑表情，1.6 秒恢复） | ✅ |
| 系统托盘：显示/隐藏、退出、显示数据目录 | ✅ |
| 数据全部落在 `E:\SodiumPet`（含缓存、皮肤、存档） | ✅ |
| 形象适配层（Live2D / Q 版序列帧 / 静态图） | ✅ 代码就绪 |
| AI 对话、插件系统 | ⏳ 接口已设计（见第 4、5 节） |

**启动方式**：双击 `E:\SodiumPet\启动小钠.bat`。

---

## 2. 目录结构（全部在 E 盘）

```text
E:\SodiumPet\
├── 启动小钠.bat        启动入口
├── app\                程序本体（out + assets + package.json）
│   ├── out\            编译产物（main / preload / renderer）
│   └── assets\
│       ├── skins\xiaona\   内置皮肤（模型 + skin.json）
│       └── lib\live2dcubismcore.min.js   Cubism 5 运行时
├── runtime\            Electron 运行时（33.4.11）
├── data\               存档 / 日志 / 缓存
├── cache\              Chromium 缓存
└── skins\              用户皮肤（首次运行从 app\assets\skins 播种）
```

C 盘只保留 Windows 临时文件和显卡驱动缓存，这些无法搬走。

---

## 3. 皮肤规范（Q 版立绘现在就能用）

所有形象共用一个 `skin.json`，`avatar.type` 决定用哪个渲染器：

### Live2D（当前）

```json
{
  "avatar": { "type": "live2d", "entry": "model.model3.json", "scale": 0.14,
    "calibration": { "scale": 0.14, "centerX": 2151, "bottom": 5730, "refHeight": 1083 } }
}
```

> `calibration` 是这台模型的关键：Cubism 的画布尺寸（2480×3508）和角色真实占位差很远，
> 这组值把"角色中心 / 脚底 / 缩放"固化下来。以后做导入向导时，这步改成可视化拖拽校准。

### Q 版序列帧（已在代码里，等素材）

```json
{
  "avatar": { "type": "sprite", "entry": "atlas.json", "scale": 0.5 },
  "states": {
    "idle":  { "image": "idle.png",  "frames": 4, "fps": 8, "loop": true },
    "eat":   { "image": "eat.png",   "frames": 6, "fps": 10 },
    "sleep": { "image": "sleep.png", "frames": 2, "fps": 2,  "loop": true }
  }
}
```

序列帧横向排成一条（strip），`frames` 是格数。把整个文件夹丢进 `E:\SodiumPet\skins\`，
再改个 `skin.json` 就能换人。

### 静态图（兜底）

`{ "type": "static", "entry": "idle.png" }` —— 自动加呼吸浮动。

**接口**：三个适配器都实现同一个 `AvatarAdapter`（`mount / resize / play / expression / lipSync / destroy`），
上层逻辑不关心底下是 Live2D 还是 Q 版，这是"以后换素材不用改业务代码"的保证。

---

## 4. AI 接入（预留层设计，M3 实现）

### 4.1 统一 Provider

```ts
interface LlmProvider {
  id: string
  chat(req: { messages: Message[]; stream?: boolean; signal?: AbortSignal }): AsyncIterable<string>
}
```

默认实现按 **OpenAI 兼容协议**（`/v1/chat/completions`），这样一套代码通吃：
DeepSeek、OpenAI、Ollama、LM Studio、任何中转。

配置放 `E:\SodiumPet\data\config.json`：

```json
{
  "llm": {
    "enabled": true,
    "baseUrl": "https://api.deepseek.com",
    "apiKey": "sk-...",
    "model": "deepseek-chat",
    "dailyTokenBudget": 200000,
    "temperature": 0.9
  }
}
```

### 4.2 两种用法

1. **闲聊**：点她 → 发一句，回复走气泡 + 表情 + 口型（模型的 `LipSync` 组已确认存在，参数 `ParamMouthOpenY`）。
2. **AI 打工**：接一单"写文案 / 起名 / 翻译"，她把产出丢进面板，完成给金币和经验。
   这样"工作"不是纯挂机数值，而是真的产出东西——也是这个项目区别于普通桌宠的点。

### 4.3 人设注入

系统提示词 = `小钠系统提示词（精简版）` + 当前状态（饱食/石蜡油/电子/心情/氧化度）+ 时段 + 最近事件。
硬性约束写死在提示词里：16 岁、不恋爱、不冒犯、不答疑、不用"主人"称呼。

### 4.4 预算守卫

每日 token 上限；超了自动降级到本地台词库，不会偷偷烧钱。

---

## 5. 插件槽（为"实时字幕"等预留）

### 5.1 生命周期

```text
E:\SodiumPet\plugins\<id>\
├── manifest.json
└── index.js        // 导出 activate(api), deactivate()
```

```json
{
  "id": "subtitle",
  "name": "实时字幕",
  "version": "0.1.0",
  "slot": "caption.overlay",
  "permissions": ["caption:write", "ui:overlay"]
}
```

### 5.2 可用槽位

| 槽位 | 用途 |
| --- | --- |
| `avatar.adapter` | 新增形象类型（3D / GIF / 视频） |
| `llm.provider` | 接入新的模型服务 |
| `bark.source` | 自定义台词来源 |
| `caption.source` | **字幕输入**：STT、外部程序、直播间弹幕 |
| `caption.overlay` | **字幕输出**：在桌宠旁渲染文字 |
| `panel.page` | 在主面板加一页 |
| `action.button` | 给宠物加一个新动作按钮 |

### 5.3 PetAPI（插件能拿到的东西，白名单）

```ts
interface PetAPI {
  state: { get(): PetState; on(cb: (s: PetState) => void): () => void }
  say(text: string, opts?: { duration?: number; expression?: string }): void
  caption: { push(text: string, ttl?: number): void }   // 实时字幕入口
  llm: { chat(messages: Message[]): Promise<string> }
  ui: { registerButton(cfg: ButtonCfg): void; openPage(cfg: PageCfg): void }
}
```

**实时字幕的接入路径已经想好**：一个 `caption.source` 插件把识别结果 `caption.push()`，
内置的 `caption.overlay` 负责在宠物头顶渲染——所以主程序不用改。

---

## 6. 下一步（M1）

1. 状态引擎：6 条状态条 + 衰减 + 离线结算 + 存档
2. 主面板：状态 / 工作 / 商店 / 背包
3. 托盘菜单补：开机自启、暂停
4. 调试工具：时间加速（不然测一天要等一天）

预计 1~2 个工作日，约 80 万 token。

---

## 7. 已知问题

| 问题 | 说明 |
| --- | --- |
| 窗口偶尔被全屏程序盖住 | 已做 15 秒一次的置顶重申，仍可能被独占全屏压住 |
| 缩放/位置尚未开放给用户调 | 现在写死在 `skin.json` 的 `calibration` 里 |
| 托盘图标是程序画的圆点 | 等有正式图标再换 |
| CSP 里有 `unsafe-eval` | Vite 产物需要，打包阶段再收紧 |
