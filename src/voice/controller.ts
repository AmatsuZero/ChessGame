import {
  BOARD_SIZE,
  canCastSkill,
  canPlaceStone,
  cellIndex,
  CLASSIC_MAX_SKILLS_PER_TURN,
  coordLabel,
  getSkillById,
  getSkillCooldown,
  getViewerPlayer,
  isTrapSkillId,
  RULESETS,
  type ActionFeedback,
  type Coord,
  type MatchMode,
  type MatchOptions,
  type MatchState,
  type PlayerId,
  type RulesetId,
} from '../game/rules'
import type { CameraPreset } from '../game/camera'
import { BOARD_THEME_PRESETS, type BoardThemePresetId, type BoardThemeSelection } from '../game/themes'
import {
  buildCapabilities,
  findSkillAcrossRulesets,
  formatCoord,
  isValidPostMessageCommand,
  parseCoord,
  parseUtterance,
  SKILL_VOICE_ALIASES,
  VOICE_PROTOCOL_VERSION,
  type GomokuVoiceApi,
  type VoiceActionName,
  type VoiceCapabilities,
  type VoiceCommandRequest,
  type VoiceCommandResponse,
  type VoiceErrorCode,
  type VoiceGameEvent,
  type VoiceGameEventType,
  type VoiceGameState,
  type VoiceHistoryItem,
  type VoicePostMessageEvent,
  type VoicePostMessageResponse,
  type VoiceSkillStatus,
} from './protocol'

export interface VoiceGameHost {
  getScreen(): string
  getMode(): 'attract' | 'playing' | 'paused' | 'ended'
  getMatch(): MatchState
  getActiveSkillId(): string | null
  isBotTurn(): boolean
  getCameraPreset(): CameraPreset
  getBoardTheme(): BoardThemeSelection
  getEffectiveBoardTheme(): BoardThemePresetId | 'custom'
  isMuted(): boolean

  // Actions
  castSkillDirect(skillId: string, target?: Coord): ActionFeedback
  armSkill(skillId: string): { ok: boolean; reason?: string }
  cancelSkill(): boolean
  interactCell(r: number, c: number): ActionFeedback
  setCameraPreset(preset: CameraPreset | 'next'): CameraPreset
  setBoardTheme(theme: BoardThemeSelection): void
  setMuted(muted: boolean): void
  pause(): void
  resume(): void
  startMatch(ruleset: RulesetId, matchMode: MatchMode, options?: MatchOptions): void
  restartMatch(): void
  requestOnlineRematch?(): boolean
  undo?(): { ok: boolean; reason?: string }
  canUndo?(): boolean
  surrender?(): ActionFeedback
  notifyBanner?(text: string): void
  playErrorSfx?(): void
}

const VALID_THEMES = new Set<BoardThemeSelection>([
  'auto',
  'kaya_teahouse',
  'jade_ink',
  'tavern_hearth',
  'duel_obsidian',
  'custom',
])

const VALID_CAMERAS = new Set<CameraPreset | 'next'>(['classic', 'top', 'low', 'next'])
const VALID_RULESETS = new Set<RulesetId>(['classic_skill', 'hearthstone', 'yugioh'])

const CAMERA_LABEL: Record<CameraPreset, string> = {
  classic: '经典视角',
  top: '俯视视角',
  low: '低角度视角',
}

function themeLabel(theme: BoardThemeSelection): string {
  if (theme === 'auto') return '跟随规则'
  if (theme === 'custom') return '自定义棋盘'
  return BOARD_THEME_PRESETS[theme].shortName
}

function targetPrompt(target: string): string {
  if (target === 'enemy_stone') return '请在棋盘点选一枚对方棋子'
  if (target === 'any_stone') return '请在棋盘点选一枚已有棋子'
  if (target === 'own_stone') return '请在棋盘点选一枚己方棋子'
  if (target === 'empty_cell') return '请在棋盘点选一个空白交叉点'
  if (target === 'any_cell') return '请在棋盘点选目标位置'
  return '请在棋盘点选目标格'
}

/**
 * Deterministic viewer perspective for hidden-information redaction:
 * - In vs_bot, viewer is pinned to the local human's chosen side (humanSide), never leaking Bot's hidden traps/hand.
 * - In local_2p hotseat, viewer tracks the active turn player.
 */
export function resolveViewer(match: MatchState): PlayerId {
  return getViewerPlayer(match)
}

export class VoiceCommandController {
  private listeners = new Set<(event: VoiceGameEvent) => void>()
  private messagePeers = new Map<MessageEventSource, string>()
  private readonly capabilities: VoiceCapabilities = buildCapabilities()

  constructor(private readonly host: VoiceGameHost) {}

  readonly api: GomokuVoiceApi = {
    version: VOICE_PROTOCOL_VERSION,
    execute: cmd => this.execute(cmd),
    speak: (text, opts) =>
      this.execute({
        action: 'voice.utterance',
        text,
        confidence: opts?.confidence,
        alternatives: opts?.alternatives,
      }),
    getState: opts => this.buildState(opts),
    getCapabilities: () => this.capabilities,
    subscribe: listener => this.subscribe(listener),
  }

  subscribe(listener: (event: VoiceGameEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Emit a standardized event to local subscribers and connected postMessage hosts (with hidden-trap redaction). */
  emit(type: VoiceGameEventType, rawPayload: Record<string, unknown> = {}): void {
    const match = this.host.getMatch()
    const viewer = resolveViewer(match)
    const payload = { ...rawPayload }

    // Redact hidden trap placement coordinates for opponent traps across all event broadcasts.
    if (type === 'skill_cast' && isTrapSkillId(String(payload.skillId ?? '')) && payload.actor !== viewer) {
      delete payload.coord
      delete payload.r
      delete payload.c
    }

    const event: VoiceGameEvent = {
      protocol: VOICE_PROTOCOL_VERSION,
      type,
      payload,
      timestamp: Date.now(),
    }

    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // Isolate subscriber errors so game loop never breaks.
      }
    }

    const envelope: VoicePostMessageEvent = {
      protocol: VOICE_PROTOCOL_VERSION,
      kind: 'event',
      event,
    }
    this.broadcastPostMessage(envelope)
  }

  private broadcastPostMessage(envelope: VoicePostMessageEvent): void {
    if (typeof window === 'undefined') return
    const sent = new Set<MessageEventSource>()
    for (const [peer, origin] of this.messagePeers) {
      try {
        const targetOrigin = origin && origin !== 'null' ? origin : '*'
        ;(peer as Window).postMessage(envelope, targetOrigin)
        sent.add(peer)
      } catch {
        this.messagePeers.delete(peer)
      }
    }
    if (window.parent && window.parent !== window && !sent.has(window.parent)) {
      try {
        window.parent.postMessage(envelope, '*')
      } catch {
        // Ignore cross-origin parent restrictions.
      }
    }
  }

  /** Mount `window.gomokuVoice` and the `window.postMessage` bidirectional bridge. */
  attachWindowBridge(targetWindow: Window = window): () => void {
    ;(targetWindow as unknown as { gomokuVoice?: GomokuVoiceApi }).gomokuVoice = this.api

    const onMessage = (ev: MessageEvent) => {
      if (!isValidPostMessageCommand(ev.data)) return
      if (ev.source) {
        this.messagePeers.set(ev.source, ev.origin || '*')
      }
      const response = this.execute(ev.data.command)
      const reply: VoicePostMessageResponse = {
        protocol: VOICE_PROTOCOL_VERSION,
        kind: 'response',
        requestId: ev.data.requestId,
        response,
      }
      if (ev.source) {
        try {
          const targetOrigin = ev.origin && ev.origin !== 'null' ? ev.origin : '*'
          ;(ev.source as Window).postMessage(reply, targetOrigin)
        } catch {
          // Ignore unreachable source.
        }
      }
    }

    targetWindow.addEventListener('message', onMessage)
    return () => {
      targetWindow.removeEventListener('message', onMessage)
      const w = targetWindow as unknown as { gomokuVoice?: GomokuVoiceApi }
      if (w.gomokuVoice === this.api) delete w.gomokuVoice
    }
  }

  private reply<T = unknown>(
    ok: boolean,
    code: VoiceErrorCode,
    action: VoiceActionName | 'unknown',
    spokenReply: string,
    data?: T,
    matched?: VoiceCommandResponse['matched'],
  ): VoiceCommandResponse<T> {
    return {
      protocol: VOICE_PROTOCOL_VERSION,
      ok,
      code,
      action,
      spokenReply,
      ...(data !== undefined ? { data } : {}),
      ...(matched ? { matched } : {}),
      timestamp: Date.now(),
    }
  }

  execute(cmd: VoiceCommandRequest): VoiceCommandResponse {
    if (!cmd || typeof cmd !== 'object' || typeof cmd.action !== 'string') {
      return this.reply(false, 'INVALID_COMMAND', 'unknown', '指令格式无效，请提供合法的 action 字段。')
    }

    switch (cmd.action) {
      case 'voice.utterance':
        return this.handleUtterance(cmd.text, cmd.alternatives)
      case 'skill.cast':
        return this.handleSkillCast(cmd)
      case 'skill.cancel':
        return this.handleSkillCancel()
      case 'camera.set_preset':
        return this.handleCameraPreset(cmd.preset)
      case 'theme.set':
        return this.handleThemeSet(cmd.theme)
      case 'audio.set_mute':
        return this.handleAudioMute(cmd.muted)
      case 'match.pause':
        return this.handlePause()
      case 'match.resume':
        return this.handleResume()
      case 'match.undo':
        return this.handleMatchUndo()
      case 'match.surrender':
        return this.handleMatchSurrender(cmd)
      case 'state.get':
        return this.reply(true, 'OK', 'state.get', '已获取当前对局状态。', this.buildState(cmd))
      case 'capabilities.get':
        return this.reply(true, 'OK', 'capabilities.get', '已获取语音协议能力声明。', this.capabilities)
      case 'board.place':
        return this.handleBoardPlace(cmd)
      case 'match.start':
        return this.handleMatchStart(cmd)
      case 'match.restart':
        return this.handleMatchRestart(cmd)
      default:
        return this.reply(false, 'INVALID_COMMAND', 'unknown', '不支持的指令类型。')
    }
  }

  private handleUtterance(rawText: string, alternatives?: string[]): VoiceCommandResponse {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return this.reply(false, 'INVALID_COMMAND', 'voice.utterance', '语音文本为空，请重新喊出招式名。')
    }
    const activeRuleset = this.host.getMatch().ruleset
    const parsed = parseUtterance(rawText, activeRuleset, alternatives)

    if (!parsed.ok) {
      const skillNames = RULESETS[activeRuleset].skills.map(s => `「${s.name}」`).join('、')
      let msg = `未识别到有效口令，当前可喊：${skillNames}，或切换视角、切换棋盘主题。`
      if (parsed.reason === 'negated_or_question') {
        msg = '检测到否定或疑问语句，已忽略以防误触。'
      } else if (parsed.reason === 'ambiguous_skills') {
        msg = '同时识别到多个招式名，请单独喊出要发动的技能。'
      } else if (parsed.reason === 'ambiguous_command') {
        msg = '口令存在冲突，请一次只说一个指令。'
      }
      return this.reply(false, 'UNRECOGNIZED_UTTERANCE', 'voice.utterance', msg, undefined, {
        rawText: parsed.rawText,
        normalized: parsed.normalized,
      })
    }

    const res = this.execute(parsed.command)
    return {
      ...res,
      matched: {
        rawText: parsed.rawText,
        normalized: parsed.normalized,
        alias: parsed.alias,
      },
    }
  }

  private handleSkillCast(
    cmd: Extract<VoiceCommandRequest, { action: 'skill.cast' }>,
  ): VoiceCommandResponse {
    if (this.host.getMode() !== 'playing') {
      return this.reply(false, 'INVALID_STATE', 'skill.cast', '请先进入对局后再发动技能。')
    }
    if (this.host.isBotTurn()) {
      this.host.playErrorSfx?.()
      return this.reply(false, 'NOT_PLAYER_TURN', 'skill.cast', '当前为对手回合，请等待轮到你再发动技能。')
    }

    const match = this.host.getMatch()
    const rulesetDef = RULESETS[match.ruleset]
    const actor = match.currentPlayer
    let resolvedId = cmd.skillId

    if (cmd.slot !== undefined && (match.ruleset === 'hearthstone' || !resolvedId)) {
      if (match.ruleset === 'hearthstone') {
        const handCard = match.hands[actor][cmd.slot - 1]
        if (!handCard) {
          return this.reply(
            false,
            'NOT_IN_HAND',
            'skill.cast',
            `当前手牌共 ${match.hands[actor].length} 张，没有第 ${cmd.slot} 张牌。`,
          )
        }
        resolvedId = handCard
      } else {
        const bySlot = rulesetDef.skills[cmd.slot - 1]
        if (!bySlot) {
          return this.reply(
            false,
            'INVALID_COMMAND',
            'skill.cast',
            `技能槽位仅支持 1–${rulesetDef.skills.length}。`,
          )
        }
        resolvedId = bySlot.id
      }
    }

    if (!resolvedId && cmd.skillName) {
      const found = findSkillAcrossRulesets({ skillName: cmd.skillName })
      if (!found) {
        return this.reply(false, 'SKILL_NOT_IN_RULESET', 'skill.cast', `未找到名为「${cmd.skillName}」的技能。`)
      }
      resolvedId = found.skillId
    }

    if (!resolvedId) {
      return this.reply(false, 'INVALID_COMMAND', 'skill.cast', '请指定技能 ID、槽位或中文名称。')
    }

    const skill = getSkillById(match.ruleset, resolvedId)
    if (!skill) {
      const foreign = findSkillAcrossRulesets({ skillId: resolvedId })
      const label = foreign ? `「${foreign.skillName}」` : resolvedId
      const msg = `当前规则为「${rulesetDef.name}」，不含${label}。`
      this.host.playErrorSfx?.()
      this.host.notifyBanner?.(msg)
      return this.reply(false, 'SKILL_NOT_IN_RULESET', 'skill.cast', msg)
    }

    if (match.ruleset === 'classic_skill' && match.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN) {
      const msg = '经典模式下每回合最多发动 1 次技能。'
      this.host.playErrorSfx?.()
      this.host.notifyBanner?.(msg)
      return this.reply(false, 'SKILL_LIMIT_REACHED', 'skill.cast', msg, { skillId: skill.id })
    }

    const cd = getSkillCooldown(match, actor, skill.id)
    if (cd > 0) {
      const msg = `「${skill.name}」冷却中，还需等待 ${cd} 回合。`
      this.host.playErrorSfx?.()
      this.host.notifyBanner?.(msg)
      return this.reply(false, 'ON_COOLDOWN', 'skill.cast', msg, { skillId: skill.id, cooldownLeft: cd })
    }

    if (match.ruleset === 'hearthstone' && !match.hands[actor].includes(skill.id)) {
      const msg = `当前手牌中没有「${skill.name}」，请从已有手牌中施放或等待抽牌。`
      this.host.playErrorSfx?.()
      this.host.notifyBanner?.(msg)
      return this.reply(false, 'NOT_IN_HAND', 'skill.cast', msg, { skillId: skill.id })
    }

    const have = match.resources[actor]
    if (have < skill.cost) {
      const msg = `${rulesetDef.resourceLabel}不足，发动「${skill.name}」需要 ${skill.cost} 点（当前 ${have} 点）。`
      this.host.playErrorSfx?.()
      this.host.notifyBanner?.(msg)
      return this.reply(false, 'INSUFFICIENT_RESOURCE', 'skill.cast', msg, {
        skillId: skill.id,
        required: skill.cost,
        current: have,
      })
    }

    // 1. Instant skills cast immediately.
    if (skill.target === 'instant') {
      const check = canCastSkill(match, skill.id)
      if (!check.ok) {
        this.host.playErrorSfx?.()
        if (check.reason) this.host.notifyBanner?.(check.reason)
        return this.reply(false, 'INVALID_STATE', 'skill.cast', check.reason ?? '当前无法发动此技能。')
      }
      const fb = this.host.castSkillDirect(skill.id)
      if (!fb.ok) {
        return this.reply(false, 'INVALID_STATE', 'skill.cast', fb.reason ?? '技能发动失败。')
      }
      if (fb.pending) {
        return this.reply(true, 'OK', 'skill.cast', `已提交「${skill.name}」，等待房间确认。`, {
          phase: 'pending', skillId: skill.id, skillName: skill.name,
        })
      }
      const instantReply =
        fb.event === 'cards_drawn'
          ? `已发动「${skill.name}」，补充了 ${fb.drawnCards?.length ?? 0} 张手牌！`
          : `已发动「${skill.name}」，本回合可连落两子！`
      return this.reply(
        true,
        'OK',
        'skill.cast',
        instantReply,
        {
          phase: 'cast',
          skillId: skill.id,
          skillName: skill.name,
          ...(fb.drawnCards ? { drawnCards: fb.drawnCards } : {}),
        },
      )
    }

    // 2. Targeted skill WITH explicit coordinate (for external AI / full-voice APP).
    if (cmd.target !== undefined) {
      const pt = parseCoord(cmd.target)
      if (!pt) {
        return this.reply(false, 'INVALID_TARGET', 'skill.cast', '目标坐标无效，请使用 A1–O15 或合法的行列坐标。')
      }
      const check = canCastSkill(match, skill.id, pt)
      if (!check.ok) {
        this.host.playErrorSfx?.()
        if (check.reason) this.host.notifyBanner?.(check.reason)
        return this.reply(false, 'INVALID_TARGET', 'skill.cast', check.reason ?? '该目标格不合法。')
      }
      const fb = this.host.castSkillDirect(skill.id, pt)
      if (!fb.ok) {
        return this.reply(false, 'INVALID_TARGET', 'skill.cast', fb.reason ?? '技能施放失败。')
      }
      const coord = formatCoord(pt.r, pt.c)
      if (fb.pending) {
        return this.reply(true, 'OK', 'skill.cast', `已提交 ${coord} 的技能请求，等待房间确认。`, {
          phase: 'pending', skillId: skill.id, skillName: skill.name, coord, r: pt.r, c: pt.c,
        })
      }
      const castReply =
        fb.event === 'trap_swept'
          ? `已在 ${coord} 发动「${skill.name}」，摧毁了敌方隐藏陷阱！`
          : fb.event === 'aoe_cleared'
            ? `已在 ${coord} 发动「${skill.name}」，清除了 ${fb.affectedCoords?.length ?? 0} 枚敌子！`
            : fb.event === 'shielded'
              ? `已在 ${coord} 施放「${skill.name}」，附加 3 回合圣盾！`
              : `已在 ${coord} 发动「${skill.name}」！`
      return this.reply(true, 'OK', 'skill.cast', castReply, {
        phase: 'cast',
        skillId: skill.id,
        skillName: skill.name,
        coord,
        r: pt.r,
        c: pt.c,
        event: fb.event,
      })
    }

    // 3. Targeted skill WITHOUT coordinate -> arm 3D board targeting mode (idempotent if already armed!).
    if (this.host.getActiveSkillId() === skill.id) {
      const hint = `已在「${skill.name}」选格中，${targetPrompt(skill.target)}。`
      return this.reply(true, 'OK', 'skill.cast', hint, {
        phase: 'armed',
        skillId: skill.id,
        skillName: skill.name,
        target: skill.target,
      })
    }

    const armed = this.host.armSkill(skill.id)
    if (!armed.ok) {
      return this.reply(false, 'INVALID_STATE', 'skill.cast', armed.reason ?? '无法进入技能选格状态。')
    }
    const hint = `已激活「${skill.name}」，${targetPrompt(skill.target)}。`
    this.host.notifyBanner?.(`已激活「${skill.name}」`)
    this.emit('skill_armed', { skillId: skill.id, skillName: skill.name, target: skill.target, actor })
    return this.reply(true, 'OK', 'skill.cast', hint, {
      phase: 'armed',
      skillId: skill.id,
      skillName: skill.name,
      target: skill.target,
    })
  }

  private handleSkillCancel(): VoiceCommandResponse {
    if (!this.host.getActiveSkillId()) {
      return this.reply(false, 'NO_ACTIVE_SKILL', 'skill.cancel', '当前没有正在选格的技能。')
    }
    const prev = this.host.getActiveSkillId()
    this.host.cancelSkill()
    this.emit('skill_cancelled', { skillId: prev })
    return this.reply(true, 'OK', 'skill.cancel', '已取消技能选格。')
  }

  private handleCameraPreset(preset: CameraPreset | 'next'): VoiceCommandResponse {
    if (!VALID_CAMERAS.has(preset)) {
      return this.reply(false, 'INVALID_COMMAND', 'camera.set_preset', '视角仅支持 classic、top、low 或 next。')
    }
    const mode = this.host.getMode()
    if (mode !== 'playing' && mode !== 'paused') {
      return this.reply(false, 'INVALID_STATE', 'camera.set_preset', '请进入对局后再切换镜头视角。')
    }
    const applied = this.host.setCameraPreset(preset)
    this.emit('camera_changed', { preset: applied })
    return this.reply(true, 'OK', 'camera.set_preset', `已切换为${CAMERA_LABEL[applied]}。`, { preset: applied })
  }

  private handleThemeSet(theme: BoardThemeSelection): VoiceCommandResponse {
    if (!VALID_THEMES.has(theme)) {
      return this.reply(false, 'INVALID_COMMAND', 'theme.set', '不支持的 3D 棋盘主题。')
    }
    this.host.setBoardTheme(theme)
    const effective = this.host.getEffectiveBoardTheme()
    this.emit('theme_changed', { selection: theme, effective })
    return this.reply(true, 'OK', 'theme.set', `已切换 3D 棋盘主题为「${themeLabel(theme)}」。`, {
      selection: theme,
      effective,
    })
  }

  private handleAudioMute(muted: boolean | 'toggle'): VoiceCommandResponse {
    if (muted !== 'toggle' && typeof muted !== 'boolean') {
      return this.reply(false, 'INVALID_COMMAND', 'audio.set_mute', 'muted 参数必须为布尔值或 toggle。')
    }
    const next = muted === 'toggle' ? !this.host.isMuted() : muted
    this.host.setMuted(next)
    return this.reply(true, 'OK', 'audio.set_mute', next ? '已静音游戏声音。' : '已恢复游戏声音。', { muted: next })
  }

  private handlePause(): VoiceCommandResponse {
    if (this.host.getMode() !== 'playing') {
      return this.reply(false, 'INVALID_STATE', 'match.pause', '当前不在对局进行中，无需暂停。')
    }
    this.host.pause()
    if (this.host.getMatch().matchMode === 'online_room') {
      return this.reply(true, 'OK', 'match.pause', '已打开对局菜单，联机回合继续计时。')
    }
    return this.reply(true, 'OK', 'match.pause', '已暂停对局。')
  }

  private handleResume(): VoiceCommandResponse {
    if (this.host.getMode() !== 'paused') {
      return this.reply(false, 'INVALID_STATE', 'match.resume', '当前未处于暂停状态。')
    }
    this.host.resume()
    return this.reply(true, 'OK', 'match.resume', '已恢复对局。')
  }

  private handleMatchUndo(): VoiceCommandResponse {
    if (this.host.getMode() !== 'playing') {
      return this.reply(false, 'INVALID_STATE', 'match.undo', '当前不在对局进行中，无法悔棋。')
    }
    if (this.host.getMatch().matchMode === 'online_room') {
      return this.reply(false, 'CANNOT_UNDO', 'match.undo', '联机对战模式不支持悔棋。')
    }
    if (this.host.isBotTurn()) {
      this.host.playErrorSfx?.()
      return this.reply(false, 'NOT_PLAYER_TURN', 'match.undo', '对手正在思考，请稍候再悔棋。')
    }
    if (!this.host.undo) {
      return this.reply(false, 'CANNOT_UNDO', 'match.undo', '当前环境不支持悔棋。')
    }
    const res = this.host.undo()
    if (!res.ok) {
      return this.reply(false, 'CANNOT_UNDO', 'match.undo', res.reason ?? '当前没有可撤回的步骤。')
    }
    const match = this.host.getMatch()
    this.emit('match_undone', { turnNumber: match.turnNumber, moveCount: match.moveCount })
    return this.reply(true, 'OK', 'match.undo', `已悔棋，回到第 ${match.turnNumber} 回合。`, {
      turnNumber: match.turnNumber,
      moveCount: match.moveCount,
    })
  }

  private handleMatchSurrender(
    cmd: Extract<VoiceCommandRequest, { action: 'match.surrender' }>,
  ): VoiceCommandResponse {
    if (this.host.getMode() !== 'playing') {
      return this.reply(false, 'INVALID_STATE', 'match.surrender', '当前不在对局进行中。')
    }
    if (!cmd.force) {
      return this.reply(
        false,
        'MATCH_IN_PROGRESS',
        'match.surrender',
        '认输将直接结束对局，如需确认请传入 force: true。',
      )
    }
    if (!this.host.surrender) {
      return this.reply(false, 'INVALID_STATE', 'match.surrender', '当前环境不支持认输指令。')
    }
    const fb = this.host.surrender()
    if (!fb.ok) {
      return this.reply(false, 'INVALID_STATE', 'match.surrender', fb.reason ?? '认输失败。')
    }
    if (fb.pending) {
      return this.reply(true, 'OK', 'match.surrender', '已提交认输请求，等待房间确认。', { phase: 'pending' })
    }
    return this.reply(true, 'OK', 'match.surrender', '已认输，本局结束。', {
      winner: this.host.getMatch().winner,
    })
  }

  private handleBoardPlace(
    cmd: Extract<VoiceCommandRequest, { action: 'board.place' }>,
  ): VoiceCommandResponse {
    if (this.host.getMode() !== 'playing') {
      return this.reply(false, 'INVALID_STATE', 'board.place', '请先进入对局后再落子。')
    }
    if (this.host.isBotTurn()) {
      return this.reply(false, 'NOT_PLAYER_TURN', 'board.place', '当前为对手回合，请稍候。')
    }
    const pt =
      cmd.coord !== undefined
        ? parseCoord(cmd.coord)
        : cmd.r !== undefined && cmd.c !== undefined
          ? parseCoord({ r: cmd.r, c: cmd.c })
          : null
    if (!pt) {
      return this.reply(false, 'INVALID_TARGET', 'board.place', '棋盘坐标无效，请使用 A1–O15 或 0–14 的行列号。')
    }
    const activeSkill = this.host.getActiveSkillId()
    const match = this.host.getMatch()
    if (!activeSkill) {
      const check = canPlaceStone(match, pt.r, pt.c)
      if (!check.ok) {
        this.host.playErrorSfx?.()
        return this.reply(false, 'INVALID_TARGET', 'board.place', check.reason ?? '该位置无法落子。')
      }
    }
    const fb = this.host.interactCell(pt.r, pt.c)
    if (!fb.ok) {
      return this.reply(false, 'INVALID_TARGET', 'board.place', fb.reason ?? '该位置操作无效。')
    }
    const label = formatCoord(pt.r, pt.c)
    if (fb.pending) {
      return this.reply(true, 'OK', 'board.place', `已提交 ${label} 的棋盘操作，等待房间确认。`, {
        phase: 'pending', coord: label, r: pt.r, c: pt.c,
      })
    }
    const msg =
      fb.event === 'trap_triggered'
        ? fb.trapKind === 'mind_control'
          ? `落子 ${label} 踩中敌方「${fb.skillName}」，棋子被策反易帜！`
          : `落子 ${label} 触发了敌方「${fb.skillName}」，棋子被弹飞！`
        : fb.event === 'won'
          ? `已在 ${label} 达成五连获胜！`
          : activeSkill
            ? `已在 ${label} 完成技能施放。`
            : `已在 ${label} 落子。`
    return this.reply(true, 'OK', 'board.place', msg, {
      coord: label,
      r: pt.r,
      c: pt.c,
      event: fb.event,
    })
  }

  private handleMatchStart(
    cmd: Extract<VoiceCommandRequest, { action: 'match.start' }>,
  ): VoiceCommandResponse {
    if (!VALID_RULESETS.has(cmd.ruleset)) {
      return this.reply(false, 'INVALID_COMMAND', 'match.start', '不支持的规则集。')
    }
    if (cmd.matchMode !== undefined && cmd.matchMode !== 'local_2p' && cmd.matchMode !== 'vs_bot') {
      return this.reply(false, 'INVALID_COMMAND', 'match.start', '请通过大厅创建或加入联机房间。')
    }
    const mode = this.host.getMode()
    if ((mode === 'playing' || mode === 'paused') && !cmd.force) {
      return this.reply(
        false,
        'MATCH_IN_PROGRESS',
        'match.start',
        '当前已有进行中的对局，如需覆盖请传入 force: true。',
      )
    }
    const matchMode: MatchMode = cmd.matchMode === 'local_2p' ? 'local_2p' : 'vs_bot'
    const options: MatchOptions = {
      ...(cmd.botDifficulty ? { botDifficulty: cmd.botDifficulty } : {}),
      ...(cmd.humanSide ? { humanSide: cmd.humanSide } : {}),
      ...(cmd.forbiddenMoves !== undefined ? { forbiddenMoves: cmd.forbiddenMoves } : {}),
    }
    this.host.startMatch(cmd.ruleset, matchMode, options)
    return this.reply(true, 'OK', 'match.start', `已开启「${RULESETS[cmd.ruleset].name}」新对局。`, {
      ruleset: cmd.ruleset,
      matchMode,
      ...options,
    })
  }

  private handleMatchRestart(
    cmd: Extract<VoiceCommandRequest, { action: 'match.restart' }>,
  ): VoiceCommandResponse {
    const mode = this.host.getMode()
    if (this.host.getMatch().matchMode === 'online_room' && mode !== 'attract') {
      if (mode !== 'ended') return this.reply(false, 'MATCH_IN_PROGRESS', 'match.restart', '联机对局结束后可邀请对手再战。')
      if (!this.host.requestOnlineRematch?.()) {
        return this.reply(false, 'INVALID_STATE', 'match.restart', '当前无法发送联机再战请求。')
      }
      return this.reply(true, 'OK', 'match.restart', '已提交再战请求，双方确认后开局。', { phase: 'pending' })
    }
    if (mode !== 'ended' && !cmd.force) {
      return this.reply(
        false,
        'MATCH_IN_PROGRESS',
        'match.restart',
        '对局尚未结束，如需强制重开请传入 force: true。',
      )
    }
    this.host.restartMatch()
    return this.reply(true, 'OK', 'match.restart', '已重新开始本局。')
  }

  buildState(opts?: { includeBoard?: boolean; includeHistory?: boolean }): VoiceGameState {
    const match = this.host.getMatch()
    const rulesetDef = RULESETS[match.ruleset]
    const mode = this.host.getMode()
    const activeSkillId = this.host.getActiveSkillId()
    const isHumanTurn = mode === 'playing' && match.phase === 'playing' && !this.host.isBotTurn()
    const viewer = resolveViewer(match)

    const skills: VoiceSkillStatus[] = rulesetDef.skills.map((s, idx) => {
      const armed = activeSkillId === s.id
      let canCastNow = false
      let unavailableReason: string | undefined
      const cooldownLeft = getSkillCooldown(match, viewer, s.id)
      const inHandCount =
        match.ruleset === 'hearthstone'
          ? match.hands[viewer].filter(id => id === s.id).length
          : undefined

      if (mode !== 'playing' || match.phase !== 'playing') {
        unavailableReason = '当前不在对局进行中'
      } else if (!isHumanTurn) {
        unavailableReason = '对手回合'
      } else if (match.ruleset === 'classic_skill' && match.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN) {
        unavailableReason = '本回合已施放过技能'
      } else if (getSkillCooldown(match, match.currentPlayer, s.id) > 0) {
        unavailableReason = `冷却中（剩余 ${getSkillCooldown(match, match.currentPlayer, s.id)} 回合）`
      } else if (match.ruleset === 'hearthstone' && !match.hands[match.currentPlayer].includes(s.id)) {
        unavailableReason = '未在当前手牌中'
      } else if (match.resources[match.currentPlayer] < s.cost) {
        unavailableReason = `${rulesetDef.resourceLabel}不足（需 ${s.cost}）`
      } else if (s.target === 'instant') {
        const chk = canCastSkill(match, s.id)
        canCastNow = chk.ok
        unavailableReason = chk.reason
      } else {
        canCastNow = true
      }

      return {
        slot: idx + 1,
        id: s.id,
        name: s.name,
        badge: s.badge,
        cost: s.cost,
        target: s.target,
        armed,
        canCastNow,
        ...(cooldownLeft > 0 ? { cooldownLeft } : {}),
        ...(inHandCount !== undefined ? { inHandCount } : {}),
        ...(unavailableReason ? { unavailableReason } : {}),
        aliases: SKILL_VOICE_ALIASES[s.id] ?? [s.name],
      }
    })

    const state: VoiceGameState = {
      protocol: VOICE_PROTOCOL_VERSION,
      screen: this.host.getScreen(),
      mode,
      matchId: match.matchId,
      viewer,
      ruleset: match.ruleset,
      rulesetName: rulesetDef.name,
      matchMode: match.matchMode,
      botDifficulty: match.botDifficulty,
      humanSide: match.humanSide,
      forbiddenMoves: match.forbiddenMoves,
      canUndo: Boolean(this.host.canUndo?.()),
      phase: match.phase,
      endedBy: match.endedBy,
      currentPlayer: match.currentPlayer,
      isHumanTurn,
      turnNumber: match.turnNumber,
      moveCount: match.moveCount,
      resourceLabel: rulesetDef.resourceLabel,
      resources: { 1: match.resources[1], 2: match.resources[2] },
      maxResources: { 1: match.maxResources[1], 2: match.maxResources[2] },
      extraPlacements: match.extraPlacements,
      skillsCastThisTurn: match.skillsCastThisTurn,
      ...(match.ruleset === 'hearthstone'
        ? {
            deckCount: match.decks[viewer].length,
            hand: [...match.hands[viewer]],
            handCounts: { 1: match.hands[1].length, 2: match.hands[2].length },
          }
        : {}),
      activeSkillId,
      skills,
      lastMove: match.lastMove
        ? {
            r: match.lastMove.r,
            c: match.lastMove.c,
            coord: coordLabel(match.lastMove.r, match.lastMove.c),
          }
        : null,
      winner: match.winner,
      cameraPreset: this.host.getCameraPreset(),
      boardTheme: this.host.getBoardTheme(),
      effectiveBoardTheme: this.host.getEffectiveBoardTheme(),
      muted: this.host.isMuted(),
    }

    if (opts?.includeBoard) {
      const black: string[] = []
      const white: string[] = []
      for (let r = 0; r < BOARD_SIZE; r += 1) {
        for (let c = 0; c < BOARD_SIZE; c += 1) {
          const val = match.board[cellIndex(r, c)]
          if (val === 1) black.push(coordLabel(r, c))
          else if (val === 2) white.push(coordLabel(r, c))
        }
      }
      const sealed = Object.entries(match.sealed)
        .filter(([, turnsLeft]) => turnsLeft > 0)
        .map(([key, turnsLeft]) => {
          const [rStr, cStr] = key.split(',')
          return { coord: coordLabel(Number(rStr), Number(cStr)), turnsLeft }
        })
      const shields = Object.entries(match.shields)
        .filter(([, turnsLeft]) => turnsLeft > 0)
        .map(([key, turnsLeft]) => {
          const [rStr, cStr] = key.split(',')
          return { coord: coordLabel(Number(rStr), Number(cStr)), turnsLeft }
        })
      const visibleTraps = match.traps
        .filter(t => t.owner === viewer)
        .map(t => ({ coord: coordLabel(t.r, t.c), owner: t.owner, kind: t.kind }))
      state.board = { size: BOARD_SIZE, black, white, sealed, shields, visibleTraps }
    }

    if (opts?.includeHistory) {
      state.history = match.history.slice(-20).map((item): VoiceHistoryItem => {
        const hideTrapCoord =
          (item.secretCoord === true || (item.kind === 'skill' && isTrapSkillId(item.skillId))) &&
          item.player !== viewer
        return {
          turn: item.turn,
          player: item.player,
          kind: item.kind,
          ...(item.coord && !hideTrapCoord ? { coord: coordLabel(item.coord.r, item.coord.c) } : {}),
          ...(item.skillId ? { skillId: item.skillId } : {}),
          note: item.note,
        }
      })
    }

    return state
  }
}
