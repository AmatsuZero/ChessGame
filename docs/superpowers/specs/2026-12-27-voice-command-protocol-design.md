# 万象技能五子棋 · 标准化语音指令集与 AI 语音控制协议设计稿

- **日期**：2026-12-27
- **项目**：`ChessGame`（万象技能五子棋 3D 本地原型）
- **范围**：第二块 —— 面向外部语音控制 APP 与 AI 对接的标准化指令协议（`gomoku.voice.v1`）+ 网页渐进式语音/口令控制入口
- **状态**：待审核（设计稿）

---

## 1. 背景与核心目标

### 1.1 为什么要做这套指令层
当前 3D 技能五子棋原型已具备完整对局循环、3 套差异化规则集（经典技能 / 炉石法则 / 游戏王法则）、9 个技能与中文语音播报、以及 4 套全场景 3D 棋盘与自定义工坊。但目前所有操作仍强依赖鼠标/触屏点选，存在两个明显短板：
1. **缺少“喊招放技能”的节目沉浸感**：《技能五子棋》最具乐趣的体验是直接开口喊出“飞沙走石”“力拔山兮”“时光倒流”等招式名触发 3D 特效。
2. **外部语音控制 APP 与 AI 无法可靠对接**：用户团队正在同步开发独立的语音控制 APP，未来需要让外部 APP 或 AI Agent 以标准化、确定性的方式读取棋盘局势并下发控制指令，而不能依赖脆弱的模拟点击或 DOM 抓取。

### 1.2 一期目标（Goals）
1. **标准化、传输无关的指令协议（`gomoku.voice.v1`）**：定义清晰的请求、响应、错误码、盘面只读状态快照与实时事件回推结构，使外部语音 APP（WebView / iframe / 脚本注入 / 二期本地 WebSocket）可零改造复用同一套协议。
2. **一期语音交互聚焦「喊招放技能」+ 高频辅助口令**：
   - 玩家用鼠标/触屏落子，用语音喊出当前规则集的技能名称（含中文简称与常见同音容错）：
     - **即时技能**（如“飞沙走石”“幸运币·涌动”）：识别后直接施放并触发 3D 特效与配音。
     - **指格技能**（如“力拔山兮”“时光倒流”“变形术”“冰霜新星”“盖放·圣防护罩”“死者苏生”“旋风·破阵”）：识别后自动进入该技能的 3D 选格高亮态，玩家手点棋盘目标格即完成施放；喊“取消”退出选格。
   - 顺带支持少量高识别率辅助口令：取消技能、切换镜头视角、切换 3D 棋盘主题、静音/开声音、暂停/继续。
3. **零外部依赖的网页渐进式语音入口**：
   - HUD 提供轻巧的「语音指令」按钮与浮层面板，零第三方 SDK、零 API Key、零后端服务。
   - 支持浏览器原生 Web Speech API（macOS Safari / 网络畅通时的 Chrome）直接麦克风收音；当浏览器不支持、拒绝权限或受网络限制（如国内直连 Chrome 无法访问 Google 语音服务）时，**无缝降级为同面板的中文文字口令输入与一键招式口令测试条**。
   - 麦克风收音期间自动压低背景古筝音量，避免背景音干扰识别。
4. **二期零破坏扩展能力**：底层 JSON 协议原生预留 `board.place`（按 `A1–O15` 或 `{ r, c }` 落子）以及 `skill.cast` 的可选 `target` 坐标字段与 `state.get(includeBoard)`，供后续 AI 全托管或语音 APP 高阶版本直接调用，无需推翻 `v1` 协议。

### 1.3 非目标（Non-Goals）
- **一期不做**强制的语音报坐标落子引导（例如不在网页语音里鼓励玩家念“H8”“J12”落子），避免中文 ASR 对字母数字的高误识率破坏体验。
- **一期不引入**第三方云端 ASR SDK（讯飞/阿里云/OpenAI Realtime）、独立本地 Whisper 服务进程或云端 LLM API Key。
- **一期不搭建**独立 WebSocket 中继服务端（等外部独立桌面/手机语音 APP 联调或联机后端启动时，只需套一层极薄的 WS 适配器转发 `window.gomokuVoice.execute()`）。
- **一期不改变**既有 3 套规则集的胜负判定、能量/法力数值与排行榜逻辑。

### 1.4 反目标（Anti-Goals，出现即视为失败）
- **误触发破坏对局**：环境杂音或闲聊被误识别为落子、重开对局或退出大厅。一期所有口语解析严格限制在白名单招式与安全指令内，绝不通过自由口语触发落子或重置对局。
- **遮挡 3D 棋盘或破坏移动端排版**：语音面板默认折叠为一个 36px 图标按钮；展开为局部轻浮层，在 `1280×720`、`390×844`、`844×390` 三套视口下零重叠、零溢出。
- **Chrome 断网时页面报错或卡死**：任何 Web Speech API 异常均在封装层安静吞掉并转为清晰中文状态提示，绝不产生未捕获控制台错误（Console Error = 0）。

---

## 2. 方案对比与最终选型（Approaches）

| 方案 | 核心做法 | 优点 | 权衡 / 局限 |
|---|---|---|---|
| **方案 A（已选定）**：零依赖标准指令核心 + 渐进式网页语音/指令按钮 | 核心为 100% 本地零依赖的 `gomoku.voice.v1` JSON 指令执行器、中文口语归一化器与 `window`/`postMessage` 双桥；网页 HUD 挂载可选浏览器原生麦克风按钮，并内置文字输入与快捷口令条兜底 | 零第三方依赖、零 Key；一期即可在 Mac 上开口喊招体验，同时完成外部语音 APP 的完整协议联调与降级兜底 | Chrome/Edge 原生语音依赖 Google 语音端点，无外网环境会自动提示并退回同面板文字/快捷口令；macOS Safari 可直连系统听写 |
| **方案 B**：一期纯标准协议 + 网页文字模拟条（不上麦克风） | 完全移除 Web Speech API，仅靠文本输入框模拟语音 APP 识别结果 | 彻底规避浏览器原生语音的环境差异 | 一期无法直接在浏览器中真开口喊招试玩，缺少现场演示冲击力 |
| **方案 C**：独立中文 ASR + 大模型战术语义解析 | 网页录音推流到云端或本地 Whisper，再由 LLM 理解“帮我堵住右上角活三”等复杂指令 | 中文识别率最高、支持复杂自然语言推理 | 强依赖外部服务/密钥/独立后端进程，违背一期零外部依赖原则，应留待二期由外部语音 APP 侧承接 |

**最终选择：方案 A**。它以最小复杂度一次打通“标准 APP 协议 + 现场喊招体验 + 受限环境优雅降级”，并为二期方案 C 留出清晰的分层边界（游戏负责标准指令执行与状态供给，外部 APP/AI 负责高阶语音识别与复杂意图推理）。

---

## 3. 系统架构与分层边界

```
  [ 外部语音控制 APP / AI Agent ]              [ 网页内置语音浮层 (HUD) ]
     │  (WebView / iframe / 脚本注入 /             │        │
     │   二期本地 WS 适配器)                        │        │ (降级/联调)
     ▼                                             ▼        ▼
  window.gomokuVoice / postMessage         Web Speech API  文字口令/快捷芯片
     │                                             │        │
     └──────────────┬──────────────────────────────┴────────┘
                    ▼
       ┌────────────────────────────────────────┐
       │  src/voice/protocol.ts (纯逻辑, 无DOM)  │
       │  • v1 请求/响应/事件/错误码 Schema      │
       │  • parseUtterance() 中文口语与同音解析  │
       └───────────────────┬────────────────────┘
                           ▼
       ┌────────────────────────────────────────┐
       │  src/voice/controller.ts (指令调度器)   │
       │  • 状态守卫 (回合 / 资源 / 场景校验)    │
       │  • 调用 Game / Ui / Audio / SaveStore   │
       │  • 导出 state.get / capabilities.get    │
       │  • 广播 VoiceGameEvent 到订阅者与宿主    │
       └────────────────────────────────────────┘
```

### 模块划分（单一职责）
1. `src/voice/protocol.ts`（纯 TypeScript，零 DOM / Three.js 依赖，便于单元测试与未来被外部 APP 直接复用类型定义）：
   - 协议版本常量 `VOICE_PROTOCOL_VERSION = 'gomoku.voice.v1'`。
   - 完整指令请求、响应、错误码、状态快照、能力声明、推送事件的 TypeScript 类型与参数校验/消毒函数。
   - `parseUtterance(rawText, context)`：中文口语标准化、去虚词、精准/别名/同音容错匹配器。
   - `parseCoord(input)`：`A1–O15` 字符串或 `{ r, c }` 对象与棋盘索引的双向安全转换（`H8 <-> { r: 7, c: 7 }`）。
2. `src/voice/controller.ts`（执行与桥接层）：
   - `VoiceCommandController`：将解析后的标准指令安全分发至 `Game`、`Ui`、`Audio`、`SaveStore`。
   - 统一封装 `execute(request)`、`speak(text)`、`getState(opts)`、`getCapabilities()`、`subscribe(fn)`。
   - 自动挂载 `window.gomokuVoice` 与 `window.addEventListener('message', ...)` 双向桥接，并对外推送对局关键事件。
3. `src/voice/speech.ts`（浏览器原生麦克风可选外壳）：
   - `BrowserSpeechRecognizer`：轻量封装 `SpeechRecognition` / `webkitSpeechRecognition`（`lang: 'zh-CN'`, `continuous: false`, `interimResults: true`, `maxAlternatives: 3`）。
   - 维护确定状态机：`unavailable | idle | listening | error`。
   - 自动超时保护（最长单次收音 7 秒自动收口）与结构化错误映射（`unsupported | permission_denied | network_blocked | no_speech | unknown`）。
   - 收音开始/结束时回调通知 `Audio.setListeningDuck(true/false)` 压低与恢复背景古筝音量。

---

## 4. 标准化指令协议规范（`gomoku.voice.v1`）

### 4.1 统一请求与响应信封

```ts
export const VOICE_PROTOCOL_VERSION = 'gomoku.voice.v1' as const

export type VoiceErrorCode =
  | 'OK'
  | 'INVALID_COMMAND'
  | 'UNRECOGNIZED_UTTERANCE'
  | 'INVALID_STATE'
  | 'NOT_PLAYER_TURN'
  | 'SKILL_NOT_IN_RULESET'
  | 'INSUFFICIENT_RESOURCE'
  | 'INVALID_TARGET'
  | 'TARGET_REQUIRED'
  | 'MATCH_IN_PROGRESS'
  | 'NO_ACTIVE_SKILL'

export interface VoiceCommandResponse<T = unknown> {
  protocol: typeof VOICE_PROTOCOL_VERSION
  ok: boolean
  code: VoiceErrorCode
  action: VoiceCommandRequest['action'] | 'unknown'
  /** 面向玩家或语音 APP TTS 朗读的简短中文反馈，例如“已发动飞沙走石，本回合可连落两子！” */
  spokenReply: string
  /** 可选结构化回执数据（例如 state.get 的快照、skill.cast 的施放/待选格状态） */
  data?: T
  /** 若源头是语音口语，回传识别到的原始文本与命中别名便于调试 */
  matched?: { rawText: string; normalized: string; alias?: string }
  timestamp: number
}
```

> **设计考量（给外部语音 APP 的便利）**：每条指令无论成功还是失败，都会返回结构化 `code`（给程序/AI 判断）+ 自然中文 `spokenReply`（语音 APP 可直接拿去气泡展示或 TTS 语音回复，不必自己再拼文案）。

### 4.2 完整指令目录（Command Catalog）

#### A. 一期核心语音与交互指令（网页语音 & 外部 APP 首选）

| `action` | 参数结构 | 行为说明 | 允许场景 / 守卫 |
|---|---|---|---|
| `voice.utterance` | `{ text: string; confidence?: number; alternatives?: string[] }` | 提交中文口语文本（支持传入 ASR 多候选 `alternatives`，依次匹配），解析后自动路由到对应核心指令执行 | 任意界面；若命中对局专属指令但当前未在对局，返回 `INVALID_STATE` |
| `skill.cast` | `{ skillId?: string; slot?: 1 \| 2 \| 3; skillName?: string; target?: Coord \| string }` | 释放或激活技能。<br>• 即时技能：立即扣费生效，播放配音与特效，返回 `data: { phase: 'cast', skillId, skillName }`。<br>• 指格技能且未传 `target`：扣费前校验资源充足，进入 3D 棋盘选格高亮态，返回 `data: { phase: 'armed', skillId, skillName, targetType }`，等待玩家手点棋盘或后续传入坐标。<br>• 指格技能且已传 `target`（供外部 AI/APP 一步施放）：直接校验并施放，返回 `data: { phase: 'cast', coord }`。 | `mode === 'playing'` 且非 AI 回合；否则返回 `INVALID_STATE` / `NOT_PLAYER_TURN`；技能不属当前规则集返回 `SKILL_NOT_IN_RULESET`；资源不足返回 `INSUFFICIENT_RESOURCE` |
| `skill.cancel` | `{}` | 取消当前已激活的指格技能选格态 | 若当前未在选格态，返回 `ok: false, code: 'NO_ACTIVE_SKILL'` |
| `camera.set_preset` | `{ preset: 'classic' \| 'top' \| 'low' \| 'next' }` | 切换 3D 镜头预设（经典视角 / 俯视全局 / 低角度特写 / 轮切下一档） | `mode === 'playing'` 或 `'paused'` |
| `theme.set` | `{ theme: 'auto' \| 'kaya_teahouse' \| 'jade_ink' \| 'tavern_hearth' \| 'duel_obsidian' \| 'custom' }` | 实时无刷新切换 3D 棋盘主题并持久化保存 | 任意界面（对局中切换不重置盘面） |
| `audio.set_mute` | `{ muted: boolean \| 'toggle' }` | 静音、取消静音或切换静音态并同步保存设置 | 任意界面 |
| `match.pause` | `{}` | 暂停当前对局并弹出暂停菜单 | `mode === 'playing'` |
| `match.resume` | `{}` | 恢复已暂停的对局 | `mode === 'paused'` 且当前位于暂停/设置界面 |

#### B. 状态查询与自发现指令（只读，供外部语音 APP / AI Agent 上下文感知）

| `action` | 参数结构 | 返回 `data` | 用途 |
|---|---|---|---|
| `state.get` | `{ includeBoard?: boolean; includeHistory?: boolean }` | `VoiceGameState`（见 4.3 节） | AI/语音 APP 随时了解当前规则集、轮到谁、剩余能量、此刻哪些技能可释放、是否正处于某技能待选格状态；仅在 `includeBoard: true` 时附带 15×15 盘面占用/封锁/观察者可见陷阱列表，仅在 `includeHistory: true` 时附带最近 20 条脱敏历史记录 |
| `capabilities.get` | `{}` | `VoiceCapabilities` | 动态声明协议版本、支持的全部 `action`、当前与全部 3 套规则集的技能 ID / 名称 / 目标类型 / 中文语音别名表、支持的主题与镜头列表 |

#### C. 协议预留指令（JSON 协议内可用，一期网页口语解析器故意不触发）

| `action` | 参数结构 | 行为说明 | 安全守卫 |
|---|---|---|---|
| `board.place` | `{ coord?: string; r?: number; c?: number }` | 在指定棋盘交叉点落子（或当处于技能待选格态时，作为目标格完成技能施放！）。支持标准围棋坐标 `'H8'`（不区分大小写，`A–O` + `1–15`）或 `{ r, c }`（`0–14`） | 仅 `mode === 'playing'` 且非 AI 回合；非法/被占/被封锁坐标返回 `INVALID_TARGET` |
| `match.start` | `{ ruleset: RulesetId; matchMode?: MatchMode; force?: boolean }` | 开一局指定规则集的新对局（默认 `vs_bot`） | 若当前已有进行中的对局且 `force !== true`，拒绝并返回 `MATCH_IN_PROGRESS`，防止外部误指令清空残局 |
| `match.restart` | `{ force?: boolean }` | 按当前规则集重开一局 | 仅当 `mode === 'ended'` 或 `force === true` 时允许 |

> **安全边界说明**：`parseUtterance()`（口语文本解析）在一期**永远不会**把玩家说话解析成 `board.place`、`match.start` 或 `match.restart`。外部 APP 只有显式构造结构化 JSON 请求才会触发这三条指令，彻底杜绝“说话误落子 / 误重开”。

联机房间通过大厅创建和加入。在联机模式下，落子、出招、认输和再战返回 `data.phase: 'pending'` 时表示请求已提交。客户端应订阅棋局事件或重新读取 `state.get` 取得服务端确认后的状态。打开对局菜单后服务端继续计时。再战仅在结算后发起，双方接受后换边开局。

### 4.3 AI 友好的只读状态快照（`VoiceGameState`）

```ts
export interface VoiceSkillStatus {
  slot: 1 | 2 | 3
  id: string
  name: string
  badge: string
  cost: number
  target: 'instant' | 'enemy_stone' | 'any_stone' | 'empty_cell'
  armed: boolean
  canCastNow: boolean
  unavailableReason?: string
  aliases: readonly string[]
}

export interface VoiceGameState {
  protocol: typeof VOICE_PROTOCOL_VERSION
  screen: string
  mode: 'attract' | 'playing' | 'paused' | 'ended'
  matchId: string
  ruleset: 'classic_skill' | 'hearthstone' | 'yugioh'
  rulesetName: string
  matchMode: 'local_2p' | 'vs_bot'
  phase: 'playing' | 'won' | 'draw'
  currentPlayer: 1 | 2
  isHumanTurn: boolean
  turnNumber: number
  moveCount: number
  resourceLabel: string
  resources: { 1: number; 2: number }
  maxResources: { 1: number; 2: number }
  extraPlacements: number
  activeSkillId: string | null
  skills: VoiceSkillStatus[]
  lastMove: { r: number; c: number; coord: string } | null
  winner: 1 | 2 | null
  cameraPreset: 'classic' | 'top' | 'low'
  boardTheme: string
  effectiveBoardTheme: string
  muted: boolean
  /** 仅当 state.get({ includeBoard: true }) 时提供，紧凑列举非空格以节省 LLM Token */
  board?: {
    size: 15
    black: string[]      // e.g. ['H8', 'G7']
    white: string[]
    sealed: Array<{ coord: string; turnsLeft: number }>
    visibleTraps: Array<{ coord: string; owner: 1 | 2 }> // 仅暴露当前回合方自己的盖牌，防止 AI 作弊偷看对手暗牌！
  }
  /** 仅当 state.get({ includeHistory: true }) 时提供，按观察者视角隐藏对手未触发陷阱的坐标 */
  history?: Array<{
    turn: number
    player: 1 | 2
    kind: 'place' | 'skill' | 'trap_trigger'
    coord?: string
    skillId?: string
    note: string
  }>
}
```

> **隐藏信息视角规则（实现决策标注）**：为了避免持久监听的 APP/AI 通过轮询 Bot 回合、读取 `history` 或订阅事件偷看对手暗牌，协议引入统一的**观察者视角（`viewer`）**：
> - **人机模式（`vs_bot`）**：观察者恒为 `1`（人类黑方），绝不暴露 AI 白方尚未触发的陷阱坐标。
> - **本机双人同屏（`local_2p`）**：观察者随当前行动方（`currentPlayer`）切换（未来联机模式将绑定本机座位号）。
> - **全链路一致脱敏**：`board.visibleTraps`、`history`（当 `kind === 'skill'` 且 `skillId === 'ygo_set_trap'` 且 `player !== viewer` 时移除 `coord`）以及对外广播的 `skill_cast` 事件载荷均遵守同一 `viewer` 过滤规则；只有陷阱被踏入触发（`trap_triggered`）后才公开坐标。

---

## 5. 中文口语解析与同音容错设计（`parseUtterance`）

### 5.1 标准化流水线
1. **输入支持多候选**：浏览器 `SpeechRecognition` 与多数中文语音 APP 都支持返回 `alternatives`（Top-3 候选识别文本）。`parseUtterance` 按置信度从高到低依次尝试匹配，第一条命中白名单即采用，大幅提升四字技能词命中率。
2. **清洗与去虚词**：
   - 去除中英文标点与空白（`，。！？、,.!?`）；统一转小写。
   - 剥离常见中文口语前缀/后缀：`请`、`帮我`、`给我`、`我要`、`来个`、`来一发`、`发动`、`释放`、`使用`、`放出`、`开个`、`开启`、`切换`、`切到`、`换成`、`换为`、`用一下`、`吧`、`呀`、`啊`、`！`。
3. **防误触发与匹配优先级（实现决策标注）**：
   - **P0：否定句 / 疑问句直接拦截**（最高优先级安全闸）：在去除标点前/后若检测到否定词（`不要`、`别`、`先不`、`不用`、`不是`、`没说`、`禁止`）或疑问词（`什么`、`怎么`、`干嘛`、`作用`、`效果`、`几费`、`多少`、`吗`、`？`），**拒绝执行任何操作**并返回 `UNRECOGNIZED_UTTERANCE`（例如“不要发动飞沙走石”“飞沙走石是什么效果？”绝不会误放技能）。
   - **P1：取消意图优先于放招**：在匹配技能之前先检测取消口令（`取消`、`算了`、`不放了`、`退出选格`），确保玩家喊“取消力拔山兮”时路由到 `skill.cancel` 而非重新激活技能（但“取消静音”仍特判为 `audio.set_mute({ muted: false })`）。
   - **P2：单技能明确命中（多技能冲突拒识）**：检查当前规则集及全量技能别名表；若单句话内同时命中 **2 个及以上不同技能**（如“飞沙走石还是力拔山兮”），视为歧义，直接拒绝并返回 `UNRECOGNIZED_UTTERANCE`（提示“同时识别到多个招式名，请单独喊出要发动的技能”）。仅唯一命中时进入路由：
     - 命中当前规则集技能 -> `skill.cast`；
     - 命中通用槽位口令（`一技能 / 第一个技能 / 技能一` 等）-> `skill.cast({ slot })`；
     - 仅命中其他规则集技能 -> 路由到 `skill.cast`，由控制器返回精准错误 `SKILL_NOT_IN_RULESET`。
   - **P3：高频辅助口令**：镜头预设、3D 棋盘主题、静音/开声音、暂停/继续（若同一句同时命中互斥项如“静音”和“开声音”，同样按歧义拒识）。
   - **未命中**：返回 `UNRECOGNIZED_UTTERANCE`，给出友好引导（例如提示当前规则集可喊的 3 个技能名）。

### 5.2 9 大技能的中文别名与同音容错词表（内置零依赖）

| 规则集 | 技能 ID | 正式名 | 内置语音别名与常见同音容错 |
|---|---|---|---|
| 经典技能五子棋 | `sandstorm` | 飞沙走石 | `飞沙走石`, `飞砂走石`, `飞沙`, `走石`, `双连落子`, `连落两子`, `连下两手` |
| 经典技能五子棋 | `capture` | 力拔山兮 | `力拔山兮`, `力拔山系`, `力拔山溪`, `力拔山`, `力拔`, `夺子`, `夺子转化` |
| 经典技能五子棋 | `rewind_seal` | 时光倒流 | `时光倒流`, `时间倒流`, `倒流`, `撤子`, `封格`, `回溯` |
| 炉石法则 | `hs_surge` | 幸运币 · 涌动 | `幸运币涌动`, `幸运币`, `涌动`, `爆发法力`, `硬币` |
| 炉石法则 | `hs_polymorph` | 变形术 · 易帜 | `变形术易帜`, `变形术`, `易帜`, `变羊`, `变形` |
| 炉石法则 | `hs_frost_seal` | 冰霜新星 | `冰霜新星`, `冰霜星星`, `冰霜`, `新星`, `冰封` |
| 游戏王法则 | `ygo_set_trap` | 盖放 · 圣防护罩 | `盖放圣防护罩`, `圣防护罩`, `神圣防护罩`, `防护罩`, `盖牌`, `盖放陷阱`, `陷阱` |
| 游戏王法则 | `ygo_reborn` | 死者苏生 | `死者苏生`, `死者复苏`, `苏生`, `复活` |
| 游戏王法则 | `ygo_cyclone` | 旋风 · 破阵 | `旋风破阵`, `旋风`, `破阵`, `大旋风`, `小旋风`, `吹散` |

### 5.3 辅助口令词表
- **取消选格**：`取消`, `取消技能`, `算了`, `不放了`, `撤回选格`
- **镜头视角**：
  - 经典：`经典视角`, `默认视角`, `标准视角`, `复位视角`
  - 俯视：`俯视视角`, `俯视`, `顶视`, `上帝视角`, `平面视角`
  - 低角度：`低角度`, `低视角`, `特写视角`, `近景视角`
  - 轮切：`切换视角`, `换个视角`, `换视角`
- **3D 棋盘主题**：
  - 自动：`跟随规则`, `自动主题`, `默认棋盘`
  - 古韵榧木：`古韵榧木`, `榧木`, `木头棋盘`, `茶亭`
  - 水墨青玉：`水墨青玉`, `青玉`, `水墨`, `玉石棋盘`
  - 炉火酒馆：`炉火酒馆`, `酒馆`, `橡木`, `炉石棋盘`
  - 星轨决斗：`星轨决斗`, `黑曜石`, `星轨`, `决斗棋盘`, `暗黑棋盘`
  - 自定义：`自定义棋盘`, `我的棋盘`
- **声音与对局**：
  - 静音：`静音`, `关闭声音`, `闭麦`（注意：仅静游戏输出声音，避免歧义建议优先用 `静音/关声音/开声音/恢复声音`）
  - 开声：`取消静音`, `打开声音`, `开启声音`, `恢复声音`
  - 暂停 / 继续：`暂停`, `暂停游戏`；`继续`, `继续游戏`, `恢复对局`

---

## 6. 外部语音控制 APP 接入规范（双桥接）

### 6.1 方式一：同页 JS 接口（适用于 WebView 注入、Electron、浏览器插件、控制台联调）

```ts
declare global {
  interface Window {
    gomokuVoice?: {
      readonly version: 'gomoku.voice.v1'
      execute(cmd: VoiceCommandRequest): VoiceCommandResponse
      speak(text: string, opts?: { confidence?: number; alternatives?: string[] }): VoiceCommandResponse
      getState(opts?: { includeBoard?: boolean; includeHistory?: boolean }): VoiceGameState
      getCapabilities(): VoiceCapabilities
      subscribe(listener: (event: VoiceGameEvent) => void): () => void
    }
  }
}
```

**外部 APP 典型接入示例（3 行跑通）：**
```js
// 1. 收到用户语音转写文本，直接丢给游戏执行
const res = window.gomokuVoice.speak('飞沙走石')
// => { ok: true, code: 'OK', action: 'skill.cast', spokenReply: '已发动「飞沙走石」，本回合可连落两子！', ... }

// 2. 或者外部 APP 的 AI 读取局势后下发精确 JSON 指令
const state = window.gomokuVoice.getState({ includeBoard: true })
const res2 = window.gomokuVoice.execute({ action: 'skill.cast', skillId: 'capture', target: 'G7' })

// 3. 监听游戏状态回推，用于语音 APP 同步展示或主动播报
const off = window.gomokuVoice.subscribe(evt => console.log(evt.type, evt.payload))
```

### 6.2 方式二：跨窗口 / iframe / WebView `postMessage` 桥接

- **APP -> 游戏（发送指令）**：
```json
{
  "protocol": "gomoku.voice.v1",
  "kind": "command",
  "requestId": "req-1001",
  "command": { "action": "voice.utterance", "text": "力拔山兮" }
}
```
- **游戏 -> APP（定向回执，携带同一个 `requestId`）**：
```json
{
  "protocol": "gomoku.voice.v1",
  "kind": "response",
  "requestId": "req-1001",
  "response": {
    "protocol": "gomoku.voice.v1",
    "ok": true,
    "code": "OK",
    "action": "skill.cast",
    "spokenReply": "已进入「力拔山兮」选格状态，请在棋盘点选一枚对方棋子。",
    "data": { "phase": "armed", "skillId": "capture", "skillName": "力拔山兮", "target": "enemy_stone" },
    "timestamp": 1766808000000
  }
}
```
- **游戏 -> APP（关键状态事件主动推送）**：
  - 当游戏嵌入在 iframe 或存在注册过的 `postMessage` 宿主源时，主动推送 `{ protocol: 'gomoku.voice.v1', kind: 'event', event }`：
  - 事件类型 `event.type`：`ready` | `match_started` | `turn_changed` | `skill_armed` | `skill_cast` | `skill_cancelled` | `stone_placed` | `trap_triggered` | `match_ended` | `theme_changed` | `camera_changed`。
- **Origin 安全策略**：
  - 仅处理 `data?.protocol === 'gomoku.voice.v1'` 且 `data?.kind === 'command'` 的合法消息，静默忽略 Vite HMR 或第三方扩展的无关消息。
  - 回复目标优先使用请求来源的 `event.origin`（当非 `'null'` 时），否则仅在明确同源/本地 `file://` WebView 场景下回发给 `event.source`；因为游戏状态不含任何用户密钥或隐私凭证，风险可控。

### 6.3 二期独立桌面/手机 APP 对接路径（已预留）
等你们的独立语音 APP 需要从局域网或本机其他进程连入普通浏览器标签页时，无需改动任何指令定义，只需在二期增加一个轻量 WebSocket 客户端模块，把收到的 `VoiceCommandRequest` 原样交给 `window.gomokuVoice.execute()`，再把 `response` 与 `subscribe` 事件原样发回即可。

---

## 7. 网页内置语音按钮与渐进式浮层 UX 设计

### 7.1 HUD 入口与多端防重叠布局
- 在 `.hud-top-right` 内新增一个极简圆形/圆角图标按钮 `.hud-voice-btn`（麦克风 SVG 图标），排在音量按钮左侧：`[麦克风] [静音] [视角] [暂停]`。
- **三端视口空间核算**：
  - **桌面 `1280×720` & 手机横屏 `844×390`**：空间充裕，按钮尺寸与现有 `.hud-icon-btn` 一致（桌面 44px，横屏 36px）。
  - **手机竖屏 `390×844`**：顶部需同时容纳左侧回合卡、中间计时器与右侧 4 个按钮。在 `<= 480px` 竖屏断点下，将 `.hud-cam-btn` 切换为仅显示相机图标（36×36），并将 `.hud-top-right` 4 个图标统一设为 `34×34`、`gap: 4px`（总宽 `148px`，左缘在 `x = 232px`），同时将 `.hud-clock` `min-width` 微调为 `74px`（`x = 158..232px`），确保零重叠（实际实现后以 Playwright `assertHudLayout` 强制验收）。

### 7.2 语音指令浮层（`.voice-popover`）交互草图

```
                                    ┌───────────────────────────────┐
                                    │ 语音喊招 · 指令面板     [✕]   │
                                    ├───────────────────────────────┤
                                    │ (●) 点击说话 / 按住 V 键      │
                                    │     正在聆听：“飞沙走石...”   │
                                    ├───────────────────────────────┤
                                    │ 当前招式快捷口令（点按测试）  │
                                    │ [飞沙走石] [力拔山兮] [时光倒流]│
                                    │ [取消选格] [俯视视角]         │
                                    ├───────────────────────────────┤
                                    │ [输入口令，如：飞沙走石] [执行]│
                                    │ ✓ 已发动「飞沙走石」+1 连落   │
                                    └───────────────────────────────┘
```

- **默认状态**：折叠隐藏，仅显示 HUD 右上角麦克风图标按钮，100% 不遮挡 3D 棋盘。
- **点击 HUD 麦克风按钮**：
  - 若当前浮层关闭：打开浮层；若浏览器原生支持 Web Speech API，立即开始一次短收音（并在按钮与浮层顶部显示呼吸脉冲光圈 + 压低背景古筝音量）。
  - 若浮层已开启且正在聆听：点击按钮停止收音。
  - 若浏览器不支持或上次收音遇到 `network_blocked` / `permission_denied`：打开浮层时不报错弹窗，而是在状态栏展示一行柔和中文说明（如“当前浏览器语音识别不可用，可直接点按下方招式口令或输入文字测试”），并自动聚焦输入框。
- **桌面端快捷按住说话（Push-to-Talk）**：
  - 对局中（且未在输入框打字时），按下 **`V`** 键触发一次收音（若支持原生语音），松开停止并提交；不支持时则展开指令浮层并聚焦输入框。
- **招式快捷芯片动态联动规则集**：
  - 经典技能：`飞沙走石`、`力拔山兮`、`时光倒流`
  - 炉石法则：`幸运币·涌动`、`变形术·易帜`、`冰霜新星`
  - 游戏王法则：`盖放·圣防护罩`、`死者苏生`、`旋风·破阵`
  - 附加：`取消选格`（仅处于选格态时高亮显示）、`俯视视角`。
  - **关键设计**：点击快捷芯片或提交文字输入框时，**同样走 `window.gomokuVoice.speak(text)` 完整协议管线**，保证测试路径与外部语音 APP、浏览器麦克风 100% 同源！
- **收音与音效协同**：
  - 进入 `listening` 状态：`audio.setListeningDuck(true)`，将背景古筝音量平滑压低至正常的 12%，减少扬声器回声干扰麦克风。
  - 收音结束或报错：`audio.setListeningDuck(false)` 立即平滑恢复；若成功发动技能，原有技能语音播报与 3D 粒子特效照常爽快触发！

---

## 8. 边界情况与异常策略

1. **正在 AI（Bot）回合喊技能**：`controller.execute` 明确拦截，返回 `NOT_PLAYER_TURN`（`“当前为对手回合，请等待轮到你再发动技能”`），播放轻柔 `error` 提示音，不破坏回合状态机。
2. **资源不足时喊技能**：拦截并返回 `INSUFFICIENT_RESOURCE`（附带所需资源与当前资源差额），复用现有 HUD 横幅与提示音。
3. **喊了另一套规则集的技能**：例如在“经典技能五子棋”喊“死者苏生”，不返回模糊的“听不懂”，而是精准返回 `SKILL_NOT_IN_RULESET`（`“当前规则为「经典技能五子棋」，不含「死者苏生」”`），让玩家与外部 AI 立刻知道原因。
4. **重复喊同一个指格技能**：若已处于 `力拔山兮` 选格态时再次喊 `力拔山兮`，保持选格态并返回 `ok: true`（幂等友好，提示“已在「力拔山兮」选格中，请直接点击对方棋子”），避免误触取消！只有明确喊“取消”才退出选格。
5. **非对局界面（标题/大厅/结算）调用指令**：
   - `theme.set`、`audio.set_mute`、`state.get`、`capabilities.get` 始终可用。
   - `skill.cast`、`skill.cancel`、`board.place` 返回 `INVALID_STATE`（`“请先进入对局后再发动技能”`）。
6. **对局暂停时点开语音浮层**：切到暂停菜单或结算页时自动中止正在进行的麦克风收音并恢复 BGM 音量，避免麦克风常亮泄漏。
7. **单语中文约束**：所有网页语音 UI 文案与 `spokenReply` 均保持简体中文（`zh-CN`），i18n 键同步补齐 `zh-CN.json` 与 `en.json` 以通过 `tests/i18n.test.ts` 一致性检查。

---

## 9. 验收标准与测试计划

1. **单元测试（Vitest）**：
   - `tests/voice-protocol.test.ts`：覆盖全部 9 个技能的正式名、简称、同音错别字、带虚词长句、多候选 `alternatives` 回退、槽位口令（一/二/三技能）、跨规则集识别、辅助口令（镜头/主题/静音/暂停/取消）、坐标双向解析（`H8 <-> {r:7,c:7}`, 越界拦截），以及**严格验证自由口语不会误触发落子或重开**。
   - `tests/voice-controller.test.ts`：使用轻量替身验证即时技能施放、指格技能进入选格态 + 再次喊同名幂等 + 喊取消退出 + 带坐标一步施放、AI 回合/能量不足/跨规则集错误码、`state.get` 视野隔离（不泄露对手陷阱）、`postMessage` 请求/响应 `requestId` 匹配与 `subscribe` 事件推送。
2. **构建与包体检查**：`tsc --noEmit && vite build && node scripts/check-size.mjs` 零报错且保持体积在预算内。
3. **Playwright 端到端与视觉验收（`scripts/smoke.mjs`）**：
   - 验证 `window.gomokuVoice.getCapabilities()` 与 `getState()` 结构完整。
   - 验证通过 `window.gomokuVoice.speak('飞沙走石')` 立即触发双连落子，以及通过 `postMessage` 发送 `{ action: 'voice.utterance', text: '力拔山兮' }` 进入 3D 选格高亮态并配合点击棋盘完成夺子。
   - 验证通过 `window.gomokuVoice.execute({ action: 'board.place', coord: 'H8' })` 精准落子在天元 `(7, 7)`。
   - 验证网页 HUD `.hud-voice-btn` 点击展开 `.voice-popover`、点按快捷招式芯片与文字口令输入框执行成功、无头环境下优雅降级且控制台零报错。
   - 采集并人工检查 `1280×720`、`390×844`、`844×390` 下带麦克风按钮与展开浮层的截图，确保 `assertHudLayout` 与零溢出检查 100% 通过。

---

## 10. 留给实现阶段自主决定的细节（Left to Builder）
- 浮层视觉动效曲线、麦克风脉冲光圈配色与 SVG 路径细节（与现有暗金国风玻璃拟态 HUD 保持统一即可）。
- `SpeechRecognition` 多次连续触发的防抖时间窗（建议 250ms–400ms）。
- `window.gomokuVoice` 事件推送节流与内存清理细节（确保无监听泄漏）。
- `postMessage` 宿主注册机制（首次收到有效 `command` 时自动记录 `event.source` 与 `event.origin` 用于事件广播，且当 `window.parent !== window` 时默认向父容器广播）。
| `state.get` | `{ includeBoard?: boolean; includeHistory?: boolean }` | `VoiceGameState`（见 4.3 节） | AI/语音 APP 随时了解当前规则集、轮到谁、剩余能量、此刻哪些技能可释放、是否正处于某技能待选格状态；仅在 `includeBoard: true` 时附带 15×15 盘面占用/封锁/当前观察者可见陷阱列表，仅在 `includeHistory: true` 时附带最近 20 条脱敏历史记录 |
- `tests/voice-protocol.test.ts`：覆盖全部 9 个技能的正式名、简称、同音错别字、带虚词长句、多候选 `alternatives` 回退、槽位口令（一/二/三技能）、跨规则集识别、否定句/疑问句拦截（如“不要放飞沙走石”“飞沙走石什么意思”）、取消优先于放招（“取消力拔山兮”与“取消静音”区分）、多技能歧义拒识、辅助口令（镜头/主题/静音/暂停/取消）、坐标双向解析（`H8 <-> {r:7,c:7}`, 越界拦截），以及**严格验证自由口语不会误触发落子或重开**。
