import {
  BOARD_SIZE,
  coordLabel,
  inBounds,
  RULESETS,
  type BotDifficulty,
  type Coord,
  type MatchMode,
  type MatchPhase,
  type PlayerId,
  type RulesetId,
  type SkillTarget,
  type TrapKind,
} from '../game/rules'
import type { CameraPreset } from '../game/camera'
import type { BoardThemePresetId, BoardThemeSelection } from '../game/themes'

export const VOICE_PROTOCOL_VERSION = 'gomoku.voice.v1' as const

export type VoiceErrorCode =
  | 'OK'
  | 'INVALID_COMMAND'
  | 'UNRECOGNIZED_UTTERANCE'
  | 'INVALID_STATE'
  | 'NOT_PLAYER_TURN'
  | 'SKILL_NOT_IN_RULESET'
  | 'INSUFFICIENT_RESOURCE'
  | 'ON_COOLDOWN'
  | 'NOT_IN_HAND'
  | 'SKILL_LIMIT_REACHED'
  | 'CANNOT_UNDO'
  | 'INVALID_TARGET'
  | 'TARGET_REQUIRED'
  | 'MATCH_IN_PROGRESS'
  | 'NO_ACTIVE_SKILL'

export type VoiceCommandRequest =
  | { action: 'voice.utterance'; text: string; confidence?: number; alternatives?: string[] }
  | {
      action: 'skill.cast'
      skillId?: string
      slot?: number
      skillName?: string
      target?: Coord | string
    }
  | { action: 'skill.cancel' }
  | { action: 'camera.set_preset'; preset: CameraPreset | 'next' }
  | { action: 'theme.set'; theme: BoardThemeSelection }
  | { action: 'audio.set_mute'; muted: boolean | 'toggle' }
  | { action: 'match.pause' }
  | { action: 'match.resume' }
  | { action: 'match.undo' }
  | { action: 'match.surrender'; force?: boolean }
  | { action: 'state.get'; includeBoard?: boolean; includeHistory?: boolean }
  | { action: 'capabilities.get' }
  | { action: 'board.place'; coord?: string; r?: number; c?: number }
  | {
      action: 'match.start'
      ruleset: RulesetId
      matchMode?: Exclude<MatchMode, 'online_room'>
      botDifficulty?: BotDifficulty
      humanSide?: PlayerId
      forbiddenMoves?: boolean
      force?: boolean
    }
  | { action: 'match.restart'; force?: boolean }

export type VoiceActionName = VoiceCommandRequest['action']

export interface VoiceCommandResponse<T = unknown> {
  protocol: typeof VOICE_PROTOCOL_VERSION
  ok: boolean
  code: VoiceErrorCode
  action: VoiceActionName | 'unknown'
  spokenReply: string
  data?: T
  matched?: {
    rawText: string
    normalized: string
    alias?: string
  }
  timestamp: number
}

export interface VoiceSkillStatus {
  slot: number
  id: string
  name: string
  badge: string
  cost: number
  target: SkillTarget
  armed: boolean
  canCastNow: boolean
  cooldownLeft?: number
  inHandCount?: number
  unavailableReason?: string
  aliases: readonly string[]
}

export interface VoiceHistoryItem {
  turn: number
  player: PlayerId
  kind: 'place' | 'skill' | 'trap_trigger' | 'timeout' | 'surrender'
  coord?: string
  skillId?: string
  note: string
}

export interface VoiceGameState {
  protocol: typeof VOICE_PROTOCOL_VERSION
  screen: string
  mode: 'attract' | 'playing' | 'paused' | 'ended'
  matchId: string
  viewer: PlayerId
  ruleset: RulesetId
  rulesetName: string
  matchMode: MatchMode
  botDifficulty: BotDifficulty
  humanSide: PlayerId
  forbiddenMoves: boolean
  canUndo: boolean
  phase: MatchPhase
  endedBy: 'five_in_a_row' | 'surrender' | 'draw' | null
  currentPlayer: PlayerId
  isHumanTurn: boolean
  turnNumber: number
  moveCount: number
  resourceLabel: string
  resources: Record<PlayerId, number>
  maxResources: Record<PlayerId, number>
  extraPlacements: number
  skillsCastThisTurn: number
  deckCount?: number
  hand?: string[]
  handCounts?: Record<PlayerId, number>
  activeSkillId: string | null
  skills: VoiceSkillStatus[]
  lastMove: { r: number; c: number; coord: string } | null
  winner: PlayerId | null
  cameraPreset: CameraPreset
  boardTheme: BoardThemeSelection
  effectiveBoardTheme: BoardThemePresetId | 'custom'
  muted: boolean
  board?: {
    size: number
    black: string[]
    white: string[]
    sealed: Array<{ coord: string; turnsLeft: number }>
    shields: Array<{ coord: string; turnsLeft: number }>
    visibleTraps: Array<{ coord: string; owner: PlayerId; kind: TrapKind }>
  }
  history?: VoiceHistoryItem[]
}

export interface VoiceCapabilities {
  protocol: typeof VOICE_PROTOCOL_VERSION
  actions: readonly VoiceActionName[]
  voiceUtteranceActions: readonly VoiceActionName[]
  rulesets: Record<
    RulesetId,
    {
      name: string
      resourceLabel: string
      skills: Array<{
        slot: number
        id: string
        name: string
        cost: number
        target: SkillTarget
        aliases: readonly string[]
      }>
    }
  >
  cameraPresets: readonly (CameraPreset | 'next')[]
  boardThemes: readonly BoardThemeSelection[]
}

export type VoiceGameEventType =
  | 'ready'
  | 'match_started'
  | 'match_paused'
  | 'match_resumed'
  | 'match_undone'
  | 'turn_changed'
  | 'skill_armed'
  | 'skill_cast'
  | 'skill_cancelled'
  | 'stone_placed'
  | 'trap_triggered'
  | 'match_ended'
  | 'theme_changed'
  | 'camera_changed'

export interface VoiceGameEvent<T = Record<string, unknown>> {
  protocol: typeof VOICE_PROTOCOL_VERSION
  type: VoiceGameEventType
  payload: T
  timestamp: number
}

export interface VoicePostMessageCommand {
  protocol: typeof VOICE_PROTOCOL_VERSION
  kind: 'command'
  requestId: string
  command: VoiceCommandRequest
}

export interface VoicePostMessageResponse {
  protocol: typeof VOICE_PROTOCOL_VERSION
  kind: 'response'
  requestId: string
  response: VoiceCommandResponse
}

export interface VoicePostMessageEvent {
  protocol: typeof VOICE_PROTOCOL_VERSION
  kind: 'event'
  event: VoiceGameEvent
}

export interface GomokuVoiceApi {
  readonly version: typeof VOICE_PROTOCOL_VERSION
  execute(cmd: VoiceCommandRequest): VoiceCommandResponse
  speak(
    text: string,
    opts?: { confidence?: number; alternatives?: string[] },
  ): VoiceCommandResponse
  getState(opts?: { includeBoard?: boolean; includeHistory?: boolean }): VoiceGameState
  getCapabilities(): VoiceCapabilities
  subscribe(listener: (event: VoiceGameEvent) => void): () => void
}

export const ALL_VOICE_ACTIONS: readonly VoiceActionName[] = [
  'voice.utterance',
  'skill.cast',
  'skill.cancel',
  'camera.set_preset',
  'theme.set',
  'audio.set_mute',
  'match.pause',
  'match.resume',
  'match.undo',
  'match.surrender',
  'state.get',
  'capabilities.get',
  'board.place',
  'match.start',
  'match.restart',
]

export const VOICE_UTTERANCE_ACTIONS: readonly VoiceActionName[] = [
  'skill.cast',
  'skill.cancel',
  'camera.set_preset',
  'theme.set',
  'audio.set_mute',
  'match.pause',
  'match.resume',
  'match.undo',
]

export const SKILL_VOICE_ALIASES: Record<string, readonly string[]> = {
  sandstorm: ['飞沙走石', '飞砂走石', '飞沙', '走石', '双连落子', '连落两子', '连下两手'],
  capture: ['力拔山兮', '力拔山系', '力拔山溪', '力拔山', '力拔', '夺子转化', '夺子'],
  rewind_seal: ['时光倒流', '时间倒流', '倒流', '撤子封格', '撤子', '封格', '回溯'],
  hs_surge: ['幸运币涌动', '幸运币', '涌动', '爆发法力', '硬币'],
  hs_polymorph: ['变形术易帜', '变形术', '易帜', '变羊', '变形'],
  hs_frost_seal: ['冰霜新星', '冰霜星星', '冰霜', '新星', '冰封'],
  hs_divine_shield: ['圣盾庇佑', '圣盾术', '圣盾', '护盾', '庇佑'],
  hs_arcane_intellect: ['奥术智慧', '奥数智慧', '抽两张牌', '抽牌', '奥术'],
  hs_flamestrike: ['烈焰风暴', '烈火风暴', '火焰风暴', '烈焰', '风暴', '清场'],
  ygo_set_trap: ['盖放圣防护罩', '神圣防护罩', '圣防护罩', '防护罩', '弹飞陷阱', '盖放陷阱', '盖牌'],
  ygo_reborn: ['死者苏生', '死者复苏', '苏生', '复活'],
  ygo_cyclone: ['旋风破阵', '大旋风', '小旋风', '旋风', '破阵', '吹散', '扫雷'],
  ygo_mind_trap: ['盖放洗脑陷阱', '洗脑陷阱', '策反陷阱', '心变陷阱', '洗脑', '心变', '策反'],
}

const ALL_SKILL_META: ReadonlyArray<{
  ruleset: RulesetId
  id: string
  name: string
  aliases: readonly string[]
}> = (Object.keys(RULESETS) as RulesetId[]).flatMap(ruleset =>
  RULESETS[ruleset].skills.map(skill => ({
    ruleset,
    id: skill.id,
    name: skill.name,
    aliases: SKILL_VOICE_ALIASES[skill.id] ?? [skill.name],
  })),
)

const NEGATION_OR_QUESTION_PATTERNS: readonly RegExp[] = [
  /不要|别放|别用|别发动|别开|别切|先不|不用|不是|没说|禁止|千万别/,
  /什么|怎么|干嘛|干啥|作用|效果|几费|多少|为什么|好不好|能不能|行不行|吗$|[?？]/,
]

const UNMUTE_ALIASES = ['取消静音', '打开声音', '开启声音', '恢复声音', '开声音', '开音效', '开语音']
const MUTE_ALIASES = ['全部静音', '关闭声音', '关掉声音', '关声音', '静音']
const CANCEL_ALIASES = ['取消技能', '取消选格', '退出选格', '撤回选格', '取消', '算了', '不放了']
const UNDO_ALIASES = ['悔棋', '撤回一步', '撤回上一步', '退一步']

const SLOT_RULES: ReadonlyArray<{ slot: number; aliases: readonly string[] }> = [
  { slot: 1, aliases: ['第一个技能', '第一技能', '技能一', '一技能', '技能1', '1技能', '第一张牌', '一张牌'] },
  { slot: 2, aliases: ['第二个技能', '第二技能', '技能二', '二技能', '技能2', '2技能', '第二张牌'] },
  { slot: 3, aliases: ['第三个技能', '第三技能', '技能三', '三技能', '技能3', '3技能', '第三张牌'] },
  { slot: 4, aliases: ['第四个技能', '第四技能', '技能四', '四技能', '技能4', '4技能', '第四张牌'] },
  { slot: 5, aliases: ['第五个技能', '第五技能', '技能五', '五技能', '技能5', '5技能', '第五张牌'] },
]

const CAMERA_RULES: ReadonlyArray<{ preset: CameraPreset | 'next'; aliases: readonly string[] }> = [
  { preset: 'classic', aliases: ['经典视角', '默认视角', '标准视角', '复位视角', '恢复视角'] },
  { preset: 'top', aliases: ['俯视视角', '上帝视角', '平面视角', '顶视视角', '俯视', '顶视'] },
  { preset: 'low', aliases: ['低角度视角', '低角度', '低视角', '特写视角', '近景视角'] },
  { preset: 'next', aliases: ['切换视角', '换个视角', '换视角', '下一视角'] },
]

const THEME_RULES: ReadonlyArray<{ theme: BoardThemeSelection; aliases: readonly string[] }> = [
  { theme: 'auto', aliases: ['跟随规则', '自动主题', '默认棋盘', '默认主题'] },
  { theme: 'kaya_teahouse', aliases: ['古韵榧木', '榧木棋盘', '榧木', '木头棋盘', '茶亭'] },
  { theme: 'jade_ink', aliases: ['水墨青玉', '青玉棋盘', '青玉', '水墨', '玉石棋盘'] },
  { theme: 'tavern_hearth', aliases: ['炉火酒馆', '橡木棋盘', '酒馆', '橡木', '炉石棋盘'] },
  { theme: 'duel_obsidian', aliases: ['星轨决斗', '黑曜石棋盘', '黑曜石', '星轨', '决斗棋盘', '暗黑棋盘'] },
  { theme: 'custom', aliases: ['自定义棋盘', '我的棋盘'] },
]

const PAUSE_ALIASES = ['暂停游戏', '暂停对局', '暂停']
const RESUME_ALIASES = ['继续游戏', '继续对局', '恢复对局', '继续']

const FILLER_PREFIX =
  /^(?:请|帮我|给我|我要|我想|快|赶紧|马上|来个|来一发|发动|释放|使用|放出|放一个|用一下|开个|开启|切换为|切换到|切换成|切换|切到|换成|换为|换个)+/g
const FILLER_SUFFIX = /(?:吧|呀|啊|呢|哦|哈|一下)+$/g

/** Convert `'H8'` or `{ r, c }` into validated 0-indexed board coordinates. */
export function parseCoord(input: Coord | string | undefined | null): Coord | null {
  if (!input) return null
  if (typeof input === 'string') {
    const trimmed = input.trim().toUpperCase()
    const m = /^([A-O])\s*([1-9]|1[0-5])$/.exec(trimmed)
    if (!m) return null
    const c = m[1].charCodeAt(0) - 65
    const rowNum = Number(m[2])
    const r = BOARD_SIZE - rowNum
    return inBounds(r, c) ? { r, c } : null
  }
  if (
    typeof input === 'object' &&
    typeof input.r === 'number' &&
    typeof input.c === 'number' &&
    Number.isInteger(input.r) &&
    Number.isInteger(input.c) &&
    inBounds(input.r, input.c)
  ) {
    return { r: input.r, c: input.c }
  }
  return null
}

export function formatCoord(r: number, c: number): string {
  return coordLabel(r, c)
}

function compactUtterance(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s，。！？、·.,!?;:：；"'“”‘’()（）[\]【】\-—~]/g, '')
}

export function normalizeUtterance(raw: string): string {
  return compactUtterance(raw).replace(FILLER_PREFIX, '').replace(FILLER_SUFFIX, '')
}

export type UtteranceParseResult =
  | {
      ok: true
      command: VoiceCommandRequest
      rawText: string
      normalized: string
      alias: string
    }
  | {
      ok: false
      reason: 'empty' | 'negated_or_question' | 'ambiguous_skills' | 'ambiguous_command' | 'unrecognized'
      rawText: string
      normalized: string
      detail?: string
    }

function findMatchedAlias(text: string, aliases: readonly string[]): string | null {
  for (const alias of aliases) {
    if (text.includes(alias)) return alias
  }
  return null
}

function parseSingleUtterance(rawText: string, activeRuleset: RulesetId): UtteranceParseResult {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty', rawText, normalized: '' }
  }

  // P0: Negation & question guard (inspect before stripping '?' / '？').
  const lowerTrimmed = trimmed.toLowerCase()
  const compactWithQ = lowerTrimmed.replace(/[\s，。！、·.,!;：；"'“”‘’]/g, '')
  for (const pat of NEGATION_OR_QUESTION_PATTERNS) {
    if (pat.test(compactWithQ)) {
      return { ok: false, reason: 'negated_or_question', rawText, normalized: normalizeUtterance(rawText) }
    }
  }

  const normalized = normalizeUtterance(rawText)
  const matchText = compactUtterance(rawText)
  if (!matchText) {
    return { ok: false, reason: 'empty', rawText, normalized: '' }
  }

  // Check audio unmute before cancel so "取消静音" unmutes instead of cancelling a skill!
  const unmuteHit = findMatchedAlias(matchText, UNMUTE_ALIASES)
  const muteHit = !unmuteHit ? findMatchedAlias(matchText, MUTE_ALIASES) : null
  if (unmuteHit && matchText.includes('关闭声音')) {
    return { ok: false, reason: 'ambiguous_command', rawText, normalized }
  }
  if (unmuteHit) {
    return {
      ok: true,
      command: { action: 'audio.set_mute', muted: false },
      rawText,
      normalized,
      alias: unmuteHit,
    }
  }

  // P1: Cancel intent takes precedence over skill casting (e.g. "取消力拔山兮" -> skill.cancel).
  const cancelHit = findMatchedAlias(matchText, CANCEL_ALIASES)
  if (cancelHit) {
    return {
      ok: true,
      command: { action: 'skill.cancel' },
      rawText,
      normalized,
      alias: cancelHit,
    }
  }

  // P1b: Undo intent ("悔棋" / "撤回一步" / "退一步").
  const undoHit = findMatchedAlias(matchText, UNDO_ALIASES)
  if (undoHit) {
    return {
      ok: true,
      command: { action: 'match.undo' },
      rawText,
      normalized,
      alias: undoHit,
    }
  }

  // P2: Skill alias matching across all skills (reject if 2+ distinct skills appear in one utterance!).
  const matchedSkills: Array<{ id: string; ruleset: RulesetId; alias: string }> = []
  for (const meta of ALL_SKILL_META) {
    const alias = findMatchedAlias(matchText, meta.aliases)
    if (alias) matchedSkills.push({ id: meta.id, ruleset: meta.ruleset, alias })
  }
  if (matchedSkills.length >= 2) {
    return {
      ok: false,
      reason: 'ambiguous_skills',
      rawText,
      normalized,
      detail: matchedSkills.map(s => s.id).join(','),
    }
  }
  if (matchedSkills.length === 1) {
    const hit = matchedSkills[0]
    return {
      ok: true,
      command: { action: 'skill.cast', skillId: hit.id },
      rawText,
      normalized,
      alias: hit.alias,
    }
  }

  // P2b: Generic slot phrases ("一技能" / "二技能" / "三技能").
  const matchedSlots: Array<{ slot: number; alias: string }> = []
  for (const rule of SLOT_RULES) {
    const alias = findMatchedAlias(matchText, rule.aliases)
    if (alias) matchedSlots.push({ slot: rule.slot, alias })
  }
  if (matchedSlots.length >= 2) {
    return { ok: false, reason: 'ambiguous_skills', rawText, normalized }
  }
  if (matchedSlots.length === 1) {
    const activeSkill = RULESETS[activeRuleset].skills[matchedSlots[0].slot - 1]
    return {
      ok: true,
      command: { action: 'skill.cast', slot: matchedSlots[0].slot, skillId: activeSkill?.id },
      rawText,
      normalized,
      alias: matchedSlots[0].alias,
    }
  }

  // P3: Auxiliary safe commands (camera, board theme, mute, pause/resume) with conflict checks.
  const camHits = CAMERA_RULES.flatMap(r => {
    const alias = findMatchedAlias(matchText, r.aliases)
    return alias ? [{ preset: r.preset, alias }] : []
  })
  if (camHits.length >= 2) return { ok: false, reason: 'ambiguous_command', rawText, normalized }
  if (camHits.length === 1) {
    return {
      ok: true,
      command: { action: 'camera.set_preset', preset: camHits[0].preset },
      rawText,
      normalized,
      alias: camHits[0].alias,
    }
  }

  const themeHits = THEME_RULES.flatMap(r => {
    const alias = findMatchedAlias(matchText, r.aliases)
    return alias ? [{ theme: r.theme, alias }] : []
  })
  if (themeHits.length >= 2) return { ok: false, reason: 'ambiguous_command', rawText, normalized }
  if (themeHits.length === 1) {
    return {
      ok: true,
      command: { action: 'theme.set', theme: themeHits[0].theme },
      rawText,
      normalized,
      alias: themeHits[0].alias,
    }
  }

  if (muteHit) {
    return {
      ok: true,
      command: { action: 'audio.set_mute', muted: true },
      rawText,
      normalized,
      alias: muteHit,
    }
  }

  const pauseHit = findMatchedAlias(matchText, PAUSE_ALIASES)
  const resumeHit = findMatchedAlias(matchText, RESUME_ALIASES)
  if (pauseHit && resumeHit) return { ok: false, reason: 'ambiguous_command', rawText, normalized }
  if (pauseHit) {
    return { ok: true, command: { action: 'match.pause' }, rawText, normalized, alias: pauseHit }
  }
  if (resumeHit) {
    return { ok: true, command: { action: 'match.resume' }, rawText, normalized, alias: resumeHit }
  }

  return { ok: false, reason: 'unrecognized', rawText, normalized }
}

/**
 * Parse a Chinese spoken utterance (plus optional ASR alternatives) into a safe Phase-1 command.
 * Never maps free speech to board.place / match.start / match.restart to prevent misfires.
 */
export function parseUtterance(
  rawText: string,
  activeRuleset: RulesetId,
  alternatives?: readonly string[],
): UtteranceParseResult {
  const candidates = [rawText, ...(alternatives ?? [])].filter(
    (s, idx, arr) => typeof s === 'string' && s.trim().length > 0 && arr.indexOf(s) === idx,
  )
  if (candidates.length === 0) {
    return { ok: false, reason: 'empty', rawText, normalized: '' }
  }

  const primary = parseSingleUtterance(candidates[0], activeRuleset)
  if (primary.ok || primary.reason === 'negated_or_question' || primary.reason === 'ambiguous_skills' || primary.reason === 'ambiguous_command') {
    return primary
  }

  for (let i = 1; i < candidates.length; i += 1) {
    const alt = parseSingleUtterance(candidates[i], activeRuleset)
    if (alt.ok) return alt
  }
  return primary
}

export function buildCapabilities(): VoiceCapabilities {
  const rulesets = {} as VoiceCapabilities['rulesets']
  for (const id of Object.keys(RULESETS) as RulesetId[]) {
    const def = RULESETS[id]
    rulesets[id] = {
      name: def.name,
      resourceLabel: def.resourceLabel,
      skills: def.skills.map((s, idx) => ({
        slot: idx + 1,
        id: s.id,
        name: s.name,
        cost: s.cost,
        target: s.target,
        aliases: SKILL_VOICE_ALIASES[s.id] ?? [s.name],
      })),
    }
  }
  return {
    protocol: VOICE_PROTOCOL_VERSION,
    actions: ALL_VOICE_ACTIONS,
    voiceUtteranceActions: VOICE_UTTERANCE_ACTIONS,
    rulesets,
    cameraPresets: ['classic', 'top', 'low', 'next'],
    boardThemes: ['auto', 'kaya_teahouse', 'jade_ink', 'tavern_hearth', 'duel_obsidian', 'custom'],
  }
}

export function findSkillAcrossRulesets(
  query: { skillId?: string; skillName?: string },
): { ruleset: RulesetId; skillId: string; skillName: string } | null {
  if (query.skillId) {
    for (const r of Object.keys(RULESETS) as RulesetId[]) {
      const s = RULESETS[r].skills.find(item => item.id === query.skillId)
      if (s) return { ruleset: r, skillId: s.id, skillName: s.name }
    }
  }
  if (query.skillName) {
    const norm = normalizeUtterance(query.skillName)
    for (const meta of ALL_SKILL_META) {
      if (normalizeUtterance(meta.name) === norm || findMatchedAlias(norm, meta.aliases)) {
        return { ruleset: meta.ruleset, skillId: meta.id, skillName: meta.name }
      }
    }
  }
  return null
}

export function isValidPostMessageCommand(data: unknown): data is VoicePostMessageCommand {
  if (!data || typeof data !== 'object') return false
  const msg = data as Partial<VoicePostMessageCommand>
  return (
    msg.protocol === VOICE_PROTOCOL_VERSION &&
    msg.kind === 'command' &&
    typeof msg.requestId === 'string' &&
    msg.requestId.length > 0 &&
    !!msg.command &&
    typeof msg.command === 'object' &&
    typeof (msg.command as { action?: unknown }).action === 'string'
  )
}
