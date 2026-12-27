# 万象技能五子棋 (3D Skill Gomoku)

基于 **Three.js + TypeScript + Vite** 开发的浏览器端 3D 实景技能五子棋游戏原型。支持开局切换多套技能规则集、多主题 3D 棋盘与自定义棋盘工坊、人机三档 AI 对战、中文招式语音喊招、零外部依赖的标准化 AI 语音控制协议，以及桌面端与移动端浏览器（含 iOS Safari 与微信内置浏览器）适配。

## 核心特性

- **三大开局规则集深度差异化**
  - **经典技能五子棋**：每回合最多发动 1 次技能 + 招式冷却 + 可选黑棋连珠禁手（长连/双四/双三），含「飞沙走石」「力拔山兮」「静如止水」。
  - **炉石传说·法力手牌**：18 张个人微型牌库、开局 3 张手牌、每回合自动抽 1 张（上限 5 张）、法力上限递增，含「法力激涌」「圣盾护佑」「奥术智慧」「变形羊」「烈焰风暴」等 6 种法术。
  - **游戏王·盖牌连锁**：双陷阱心理博弈（「强脱陷阱」弹飞落子、「洗脑陷阱」落子策反易帜）+「黑洞抹消」+「大旋风」反制扫除敌方盖牌，战报自动对敌方隐藏盖牌坐标脱敏。
- **人机三档技能 AI 与完整对局循环**
  - 支持 **休闲 / 标准 / 大师** 三档 AI 与执黑先手 / 执白后手选择。
  - 支持悔棋、两段式行内认输、回合超时自动落子、可折叠战报抽屉、以及炉石式断线自动重连与刷新恢复残局快照。
- **多主题 3D 棋盘与自定义棋盘工坊**
  - 内置 4 套精选 3D 桌面主题（榧木茶室、幽冥决斗场、青玉水墨、酒馆炉火），支持随规则集自动联动及局中即时切换。
  - 自定义棋盘工坊支持快捷调色板、棋盘/边框/棋格色自定义以及本地 PNG/JPG 图片自动裁剪压缩贴图并持久化。
- **标准化 AI 语音控制协议 (`gomoku.voice.v1`)**
  - 提供 `window.gomokuVoice` 与 `window.postMessage` 双向指令协议，便于外部语音控制 APP 直接接入。
  - 页内集成零依赖 HUD 语音控制面板（原生浏览器麦克风 + 一键招式口令芯片 + 文本兜底输入）。
- **移动端浏览器与微信兼容加固**
  - 适配 `100dvh` 动态视口、安全区 inset、iOS Safari 禁止输入框自动放大、防误触 `pointercancel` 保护、WebGL 上下文丢失自动恢复。
  - 音频引擎兼容 Apple iOS `'interrupted'` 状态恢复、`touchend` 首触解锁以及微信 `WeixinJSBridgeReady` 音频唤醒，并在微信内置浏览器下提供清晰的语音口令降级引导。

## 快速开始

```bash
pnpm install
pnpm dev          # 启动本地开发服务
pnpm typecheck    # TypeScript 严格类型检查
pnpm test         # Vitest 单元测试
pnpm build        # 生产构建 + JS/字体体积预算检查
pnpm smoke        # Playwright 端到端冒烟与多视口截图验收（需先 pnpm build）
```

### 跨浏览器与移动端本地验证

```bash
pnpm smoke            # Chromium（桌面 + 移动竖屏/横屏 + Android 微信 UA）
pnpm smoke:firefox    # Firefox 桌面端验证
pnpm smoke:webkit     # WebKit / Safari（桌面 + iOS Safari + iOS 微信 UA）
pnpm smoke:wechat     # 仅运行微信移动端模拟验收
```

## GitHub Actions 自动化验证

`.github/workflows/ci.yml` 在每次 `push` / `pull_request` 时自动执行：

1. **构建与单元测试 (`build-and-unit`)**：`tsc --noEmit`、`vitest run`、`pnpm build` 与包体积预算检查。
2. **多浏览器与移动端 E2E 矩阵 (`e2e-browsers`)**：
   - **Chromium (`ubuntu-latest`)**：桌面 `1280×720` + 移动竖屏 `390×844` / 横屏 `844×390` + Android 微信 (`MicroMessenger`) 模拟。
   - **Firefox (`ubuntu-latest`)**：Firefox 主流桌面端全链路 3D 渲染与规则验收。
   - **WebKit (`macos-latest`)**：基于 macOS 原生 WebKit 内核验证桌面 Safari、iOS Safari (`390×844` / `844×390`) 与 iOS 微信 WKWebView (`MicroMessenger`) 模拟，并上传各端截图 Artifact 供审查。
