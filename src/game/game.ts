import * as THREE from 'three'
import type { Assets } from '../engine/assets'
import type { Audio } from '../engine/audio'
import { getDragThresholdPx, isBoardTapPointerEvent } from '../engine/compat'
import type { Input } from '../engine/input'
import type { Renderer } from '../engine/renderer'
import type { Quality } from '../engine/save'
import { BoardCamera, type CameraPreset } from './camera'
import { Effects } from './fx'
import {
  canCastSkill,
  canPlaceStone,
  canUndoMatch,
  castSkill,
  clearActiveMatch,
  CLASSIC_MAX_SKILLS_PER_TURN,
  coordLabel,
  createMatch,
  getSkillById,
  getSkillCooldown,
  getViewerPlayer,
  isBotTurnState,
  isWaitingForOpponentTurn,
  pickBotAction,
  placeStone,
  resolveTurnTimeout,
  RULESETS,
  saveActiveMatch,
  surrenderMatch,
  tickMatch,
  undoMatch,
  type ActionFeedback,
  type Coord,
  type MatchMode,
  type MatchOptions,
  type MatchState,
  type RulesetId,
} from './rules'
import {
  defaultCustomBoard,
  resolveEffectiveBoardTheme,
  type BoardThemeSelection,
  type CustomBoardConfig,
} from './themes'
import { tuning } from './tuning'
import { TabletopWorld } from './world'

export type Mode = 'attract' | 'playing' | 'paused' | 'ended'

export type GameHooks = {
  popup(text: string, screen: { x: number; y: number }, kind: 'score' | 'skill' | 'warn'): void
  banner(text: string): void
  stateChanged(match: MatchState, activeSkillId: string | null): void
  onAction?(feedback: ActionFeedback, match: MatchState): void
  end(match: MatchState): void
}

export interface OnlineRoomAdapter {
  isWaitingForOpponent(): boolean
  canSendAction(): boolean
  place(r: number, c: number): void
  castSkill(skillId: string, target?: Coord): void
  surrender(): void
}

/**
 * Playable 3D Skill Gomoku scene controller:
 * - Raycasts mouse/touch taps onto the 15x15 kaya wood board
 * - Distinguishes tap/click (place stone / pick skill target) from drag (orbit camera)
 * - Drives wheel & two-finger pinch zoom
 * - Persists authoritative MatchState snapshots after every action for instant reload/reconnect recovery
 */
export class Game {
  mode: Mode = 'attract'
  match: MatchState
  activeSkillId: string | null = null
  reducedMotion = false

  readonly world: TabletopWorld
  readonly cam = new BoardCamera()
  private readonly fx = new Effects()
  private readonly raycaster = new THREE.Raycaster()
  private readonly hitPoint = new THREE.Vector3()
  private readonly canvas: HTMLCanvasElement

  private hoveredCell: Coord | null = null
  private time = 0
  private botTimer = 0
  private delayedWinVoiceTimer = 0
  private boardThemeSelection: BoardThemeSelection = 'auto'
  private customBoardConfig: CustomBoardConfig = defaultCustomBoard()
  private customBoardImage: string | null = null
  private previewRuleset: RulesetId = 'classic_skill'
  private remoteAdapter: OnlineRoomAdapter | null = null
  private onlineClock: { receivedAt: number; remaining: number; elapsed: number } | null = null

  // Pointer orbit / tap disambiguation
  private pointers = new Map<number, { x: number; y: number }>()
  private primaryPointerId: number | null = null
  private downPos = { x: 0, y: 0 }
  private lastPos = { x: 0, y: 0 }
  private dragged = false
  private pinchDist = 0

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly audio: Audio,
    private readonly hooks: GameHooks,
  ) {
    this.canvas = renderer.canvas
    this.world = new TabletopWorld(renderer.shadowMapSize)
    this.world.scene.add(this.fx.mesh)
    this.match = createMatch('classic_skill', 'local_2p')
    this.world.showShowcasePattern()
    this.bindBoardPointers()
  }

  get camera(): THREE.PerspectiveCamera {
    return this.cam.camera
  }

  async preloadProps(assets: Assets): Promise<void> {
    await this.world.loadProps(assets)
  }

  /** Apply board theme selection & custom studio settings immediately to the live 3D tabletop. */
  setBoardAppearance(
    selection: BoardThemeSelection,
    customBoard: CustomBoardConfig,
    customImageDataUrl: string | null,
    previewRuleset?: RulesetId,
  ): void {
    this.boardThemeSelection = selection
    this.customBoardConfig = customBoard
    this.customBoardImage = customImageDataUrl
    if (previewRuleset) this.previewRuleset = previewRuleset
    this.refreshBoardTheme()
  }

  private refreshBoardTheme(): void {
    const ruleset = this.mode === 'attract' ? this.previewRuleset : this.match.ruleset
    const resolved = resolveEffectiveBoardTheme(
      this.boardThemeSelection,
      ruleset,
      this.customBoardConfig,
      this.customBoardImage,
    )
    this.world.applyBoardTheme(resolved)
    this.world.setRulesetTheme(ruleset)
  }

  /** Start a brand-new 3D match with the chosen ruleset and local/bot mode. */
  startMatch(ruleset: RulesetId, matchMode: MatchMode, options: MatchOptions = {}): void {
    tuning.activate('run')
    clearActiveMatch()
    this.fx.clear()
    clearTimeout(this.delayedWinVoiceTimer)
    this.audio.stopVoice()
    this.activeSkillId = null
    this.botTimer = 0
    this.remoteAdapter = null
    this.match = createMatch(ruleset, matchMode, undefined, options)
    this.previewRuleset = ruleset
    this.match.unranked = tuning.unranked
    this.world.clearMatchVisuals()
    this.world.syncFromState(this.match, false)
    this.cam.reset()
    this.mode = 'playing'
    this.refreshBoardTheme()
    const openingNote =
      matchMode === 'vs_bot' && this.match.humanSide === 2 ? 'AI 执黑先手' : '黑方先手'
    this.hooks.banner(`${RULESETS[ruleset].name} · ${openingNote}`)
    this.hooks.stateChanged(this.match, null)
  }

  /** Restore a saved snapshot seamlessly (Hearthstone-style reload / reconnect recovery). */
  resumeSnapshot(snapshot: MatchState): void {
    this.fx.clear()
    clearTimeout(this.delayedWinVoiceTimer)
    this.audio.stopVoice()
    this.activeSkillId = null
    this.botTimer = 0
    this.remoteAdapter = null
    this.match = snapshot
    this.previewRuleset = snapshot.ruleset
    this.world.clearMatchVisuals()
    this.world.syncFromState(this.match, false)
    this.cam.reset()
    this.mode = 'playing'
    this.refreshBoardTheme()
    this.audio.play('reconnect')
    this.hooks.banner(`已恢复对局 · 第 ${snapshot.moveCount} 手`)
    this.hooks.stateChanged(this.match, null)
  }

  /** Apply an authoritative multiplayer room snapshot & optional action feedback to the 3D tabletop. */
  syncOnlineRoom(
    snapshotMatch: MatchState,
    adapter: OnlineRoomAdapter,
    opts: {
      feedback?: ActionFeedback | null
      animate?: boolean
      resetScene?: boolean
      bannerText?: string
    } = {},
  ): void {
    this.remoteAdapter = adapter
    this.botTimer = 0
    this.match = { ...snapshotMatch }
    this.onlineClock = {
      receivedAt: performance.now(),
      remaining: snapshotMatch.turnTimeLeft,
      elapsed: snapshotMatch.elapsed,
    }
    this.previewRuleset = snapshotMatch.ruleset

    if (opts.resetScene) {
      this.fx.clear()
      clearTimeout(this.delayedWinVoiceTimer)
      this.audio.stopVoice()
      this.activeSkillId = null
      this.world.clearMatchVisuals()
      this.world.syncFromState(this.match, false)
      this.cam.reset()
      this.refreshBoardTheme()
    }

    if (this.match.phase === 'playing' && (opts.resetScene || this.mode !== 'paused')) {
      this.mode = 'playing'
    } else if (this.match.phase !== 'playing' && !opts.feedback) {
      this.mode = 'ended'
      this.activeSkillId = null
      this.world.setHover(null, 1, 'place')
    }

    if (adapter.isWaitingForOpponent() || isWaitingForOpponentTurn(this.match)) {
      this.activeSkillId = null
    }

    if (opts.feedback && opts.feedback.ok) {
      this.handleFeedback(opts.feedback)
      return
    }

    if (!opts.resetScene) {
      this.world.syncFromState(this.match, Boolean(opts.animate))
    }
    if (opts.bannerText) this.hooks.banner(opts.bannerText)
    this.hooks.stateChanged(this.match, this.activeSkillId)
  }

  pause(): void {
    if (this.mode === 'playing') this.mode = 'paused'
  }

  resume(): void {
    if (this.mode === 'paused') this.mode = 'playing'
  }

  toTitle(): void {
    this.mode = 'attract'
    this.activeSkillId = null
    this.hoveredCell = null
    this.remoteAdapter = null
    this.onlineClock = null
    clearTimeout(this.delayedWinVoiceTimer)
    this.audio.stopVoice()
    this.world.setHover(null, 1, 'place')
    this.world.showShowcasePattern()
    this.refreshBoardTheme()
  }

  cycleCameraPreset(): CameraPreset {
    const preset = this.cam.cyclePreset()
    this.audio.play('ui')
    return preset
  }

  setCameraPreset(preset: CameraPreset | 'next'): CameraPreset {
    if (preset === 'next') return this.cycleCameraPreset()
    this.cam.applyPreset(preset)
    this.audio.play('ui')
    return this.cam.preset
  }

  setQuality(quality: Quality): void {
    this.renderer.applyQuality(quality)
    const size = this.renderer.shadowMapSize
    const shadow = this.world.sun.shadow
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(size, size)
    this.world.scene.traverse(obj => {
      const material = (obj as THREE.Mesh).material
      for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true
    })
  }

  /** Select or immediately cast a skill from the HUD skill dock. */
  selectSkill(skillId: string): void {
    if (this.mode !== 'playing' || this.isInputLocked()) return
    if (this.activeSkillId === skillId) {
      this.cancelSkill()
      return
    }
    const skill = getSkillById(this.match.ruleset, skillId)
    if (!skill) return

    if (skill.target === 'instant') {
      if (this.match.matchMode === 'online_room' && this.remoteAdapter) {
        const chk = canCastSkill(this.match, skillId)
        if (!chk.ok) {
          this.audio.play('error')
          if (chk.reason) this.hooks.banner(chk.reason)
          return
        }
        this.remoteAdapter.castSkill(skillId)
        return
      }
      const res = castSkill(this.match, skillId)
      this.handleFeedback(res)
      return
    }

    const pre = this.checkSkillPreconditions(skillId)
    if (!pre.ok) {
      this.audio.play('error')
      if (pre.reason) this.hooks.banner(pre.reason)
      return
    }

    this.activeSkillId = skillId
    this.audio.play('ui')
    this.hooks.stateChanged(this.match, this.activeSkillId)
  }

  /** Arm a targeted skill for 3D board selection (used by voice/protocol commands). */
  armSkill(skillId: string): { ok: boolean; reason?: string } {
    if (this.mode !== 'playing') return { ok: false, reason: '非对局状态' }
    if (this.isInputLocked()) return { ok: false, reason: '当前为对手回合' }
    const skill = getSkillById(this.match.ruleset, skillId)
    if (!skill) return { ok: false, reason: '当前规则不含此技能' }
    if (skill.target === 'instant') return { ok: false, reason: '瞬发技能无需选格' }
    const pre = this.checkSkillPreconditions(skillId)
    if (!pre.ok) return pre
    this.activeSkillId = skillId
    this.audio.play('ui')
    this.hooks.stateChanged(this.match, this.activeSkillId)
    return { ok: true }
  }

  private checkSkillPreconditions(skillId: string): { ok: boolean; reason?: string } {
    const skill = getSkillById(this.match.ruleset, skillId)
    if (!skill) return { ok: false, reason: '当前规则不含此技能' }
    const actor = this.match.currentPlayer
    if (this.match.ruleset === 'classic_skill' && this.match.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN) {
      return { ok: false, reason: '经典模式下每回合最多发动 1 次技能' }
    }
    const cd = getSkillCooldown(this.match, actor, skill.id)
    if (cd > 0) return { ok: false, reason: `「${skill.name}」冷却中（剩余 ${cd} 回合）` }
    if (this.match.ruleset === 'hearthstone' && !this.match.hands[actor].includes(skill.id)) {
      return { ok: false, reason: `手牌中没有「${skill.name}」` }
    }
    if (this.match.resources[actor] < skill.cost) {
      return { ok: false, reason: `${RULESETS[this.match.ruleset].resourceLabel}不足（需要 ${skill.cost}）` }
    }
    return { ok: true }
  }

  canUndo(): boolean {
    return this.mode === 'playing' && canUndoMatch(this.match)
  }

  /** Roll back the latest turn (in vs_bot, restores right before human's previous action). */
  undoLastMove(): { ok: boolean; reason?: string } {
    if (this.mode !== 'playing') return { ok: false, reason: '非对局状态' }
    const res = undoMatch(this.match)
    if (!res.ok) {
      this.audio.play('error')
      if (res.reason) this.hooks.banner(res.reason)
      return res
    }
    this.activeSkillId = null
    this.botTimer = 0
    this.world.syncFromState(this.match, false)
    saveActiveMatch(this.match)
    this.audio.play('ui')
    this.hooks.banner(`已悔棋 · 回到第 ${this.match.turnNumber} 回合`)
    this.hooks.stateChanged(this.match, null)
    return { ok: true }
  }

  /** Surrender the current match immediately and open the result summary. */
  surrender(): ActionFeedback {
    if (this.mode !== 'playing') return { ok: false, reason: '非对局状态', actor: this.match.currentPlayer }
    this.activeSkillId = null
    if (this.match.matchMode === 'online_room' && this.remoteAdapter) {
      if (this.remoteAdapter.isWaitingForOpponent()) {
        return { ok: false, reason: '对手尚未加入房间', actor: this.match.humanSide }
      }
      if (!this.remoteAdapter.canSendAction()) {
        return { ok: false, reason: '正在同步对局，请稍候', actor: this.match.humanSide }
      }
      this.remoteAdapter.surrender()
      return { ok: true, pending: true, actor: this.match.humanSide }
    }
    const res = surrenderMatch(this.match)
    this.handleFeedback(res)
    return res
  }

  /** Cast a skill immediately (instant or with explicit coordinate target). */
  castSkillDirect(skillId: string, target?: Coord): ActionFeedback {
    if (this.mode !== 'playing') return { ok: false, reason: '非对局状态', actor: this.match.currentPlayer }
    if (this.match.matchMode === 'online_room' && this.remoteAdapter) {
      if (this.isInputLocked()) {
        return { ok: false, reason: '当前为对手回合', actor: this.match.humanSide }
      }
      const chk = canCastSkill(this.match, skillId, target)
      if (!chk.ok || !chk.skill) {
        this.audio.play('error')
        if (chk.reason) this.hooks.banner(chk.reason)
        return { ok: false, reason: chk.reason, actor: this.match.humanSide }
      }
      if (this.activeSkillId) this.activeSkillId = null
      this.remoteAdapter.castSkill(skillId, target)
      return {
        ok: true,
        pending: true,
        coord: target,
        skillId: chk.skill.id,
        skillName: chk.skill.name,
        actor: this.match.humanSide,
      }
    }
    const res = castSkill(this.match, skillId, target)
    if (res.ok && this.activeSkillId) this.activeSkillId = null
    this.handleFeedback(res)
    return res
  }

  cancelSkill(): boolean {
    if (!this.activeSkillId) return false
    this.activeSkillId = null
    this.audio.play('ui')
    this.hooks.stateChanged(this.match, null)
    return true
  }

  /** Public programmatic action (also used by smoke test & keyboard shortcuts). */
  interactCell(r: number, c: number): ActionFeedback {
    if (this.mode !== 'playing') return { ok: false, reason: '非对局状态', actor: this.match.currentPlayer }
    if (this.match.matchMode === 'online_room' && this.remoteAdapter) {
      if (this.isInputLocked()) {
        return { ok: false, reason: '当前为对手回合，请稍候', actor: this.match.humanSide }
      }
      if (this.activeSkillId) {
        const sid = this.activeSkillId
        const chk = canCastSkill(this.match, sid, { r, c })
        if (!chk.ok || !chk.skill) {
          this.audio.play('error')
          if (chk.reason) this.hooks.banner(chk.reason)
          return { ok: false, reason: chk.reason, actor: this.match.humanSide }
        }
        this.activeSkillId = null
        this.hooks.stateChanged(this.match, null)
        this.remoteAdapter.castSkill(sid, { r, c })
        return { ok: true, pending: true, coord: { r, c }, skillId: sid, skillName: chk.skill.name, actor: this.match.humanSide }
      }
      const chk = canPlaceStone(this.match, r, c)
      if (!chk.ok) {
        this.audio.play('error')
        if (chk.reason) this.hooks.banner(chk.reason)
        return { ok: false, reason: chk.reason, actor: this.match.humanSide }
      }
      this.remoteAdapter.place(r, c)
      return { ok: true, pending: true, coord: { r, c }, actor: this.match.humanSide }
    }
    if (this.activeSkillId) {
      const res = castSkill(this.match, this.activeSkillId, { r, c })
      if (res.ok) this.activeSkillId = null
      this.handleFeedback(res)
      return res
    }
    const res = placeStone(this.match, r, c)
    this.handleFeedback(res)
    return res
  }

  isBotTurn(): boolean {
    return isBotTurnState(this.match)
  }

  isInputLocked(): boolean {
    if (this.match.matchMode === 'online_room' && !this.remoteAdapter?.canSendAction()) {
      return true
    }
    return isWaitingForOpponentTurn(this.match)
  }

  private handleFeedback(res: ActionFeedback): void {
    if (!res.ok) {
      this.audio.play('error')
      if (res.reason) this.hooks.banner(res.reason)
      return
    }

    this.match.unranked ||= tuning.unranked
    this.world.syncFromState(this.match, true)
    saveActiveMatch(this.match)

    const viewer = getViewerPlayer(this.match)
    const secretOpponentTrap = res.event === 'trap_set' && res.actor !== viewer
    const at =
      !secretOpponentTrap && res.coord
        ? this.world.cellToWorld(res.coord.r, res.coord.c)
        : new THREE.Vector3(0, 1.2, 0)
    const screenAt = this.project(at.clone().add(new THREE.Vector3(0, 0.45, 0)))
    const actorLabel = res.actor === 1 ? '黑方' : '白方'

    switch (res.event) {
      case 'placed':
        this.audio.play(res.actor === 1 ? 'place_black' : 'place_white')
        this.fx.stoneDust(at, res.actor === 1)
        if (res.timedOut && res.coord) {
          this.hooks.banner(`${actorLabel}回合超时 · 已自动代落 ${coordLabel(res.coord.r, res.coord.c)}`)
        }
        break
      case 'extra_move':
        this.audio.play('skill')
        if (res.skillId) this.audio.playVoice(res.skillId)
        this.cam.addShake(0.35)
        this.fx.ringSwirl(new THREE.Vector3(0, 0.9, 0), '#ffd35c', 30)
        this.hooks.banner(`${res.skillName}！本回合连落两子`)
        this.hooks.popup(`${res.skillName} +1手`, screenAt, 'skill')
        break
      case 'cards_drawn':
        this.audio.play('skill')
        this.fx.ringSwirl(new THREE.Vector3(0, 0.9, 0), '#60a5fa', 26)
        this.hooks.banner(`${actorLabel}发动「${res.skillName}」，补充 ${res.drawnCards?.length ?? 0} 张手牌`)
        this.hooks.popup(`+${res.drawnCards?.length ?? 0} 手牌`, screenAt, 'skill')
        break
      case 'shielded':
        this.audio.play('shield')
        this.fx.ringSwirl(at, '#ffe27a', 30)
        this.hooks.banner(`${actorLabel}施放「${res.skillName}」· 3 回合圣盾免疫破坏`)
        this.hooks.popup('圣盾庇佑', screenAt, 'skill')
        break
      case 'captured':
        this.audio.play('capture')
        if (res.skillId) this.audio.playVoice(res.skillId)
        this.cam.addShake(0.55)
        this.fx.burst(at, '#ffb020', 34, 6)
        this.hooks.banner(`${res.skillName} · 夺子转化！`)
        this.hooks.popup(res.skillName ?? '夺子', screenAt, 'skill')
        break
      case 'aoe_cleared':
        this.audio.play('fire')
        this.cam.addShake(0.7)
        for (const pt of res.affectedCoords ?? []) {
          this.fx.burst(this.world.cellToWorld(pt.r, pt.c), '#ff7847', 26, 7)
        }
        this.hooks.banner(`${actorLabel}发动「${res.skillName}」· 清除 ${res.affectedCoords?.length ?? 0} 枚敌子！`)
        this.hooks.popup(`${res.skillName} ×${res.affectedCoords?.length ?? 0}`, screenAt, 'skill')
        break
      case 'sealed':
        this.audio.play('seal')
        if (res.skillId) this.audio.playVoice(res.skillId)
        this.cam.addShake(0.45)
        this.fx.ringSwirl(at, '#6ee7ff', 28)
        this.hooks.banner(`${res.skillName} · 封锁 2 回合`)
        this.hooks.popup('封锁 2 回合', screenAt, 'skill')
        break
      case 'trap_set':
        this.audio.play('skill')
        this.audio.playVoice('ygo_set_trap')
        if (secretOpponentTrap) {
          // Never leak AI's secret trap coordinate via 3D particle burst!
          this.fx.ringSwirl(new THREE.Vector3(7.2, 0.9, -5.0), '#c084fc', 18)
          this.hooks.banner(`${actorLabel}盖放了一张隐藏陷阱卡！`)
        } else {
          this.fx.ringSwirl(at, res.trapKind === 'mind_control' ? '#ec4899' : '#c084fc', 22)
          this.hooks.banner(`已盖放「${res.skillName}」`)
          this.hooks.popup('陷阱已盖放', screenAt, 'skill')
        }
        break
      case 'trap_swept':
        this.audio.play('trap')
        this.audio.playVoice('ygo_cyclone')
        this.cam.addShake(0.6)
        this.fx.burst(at, '#6ee7ff', 38, 7)
        this.hooks.banner(`旋风识破并摧毁了敌方「${res.skillName}」！`)
        this.hooks.popup('陷阱已拆除！', screenAt, 'skill')
        break
      case 'trap_triggered':
        this.audio.play('trap')
        this.audio.playVoice(res.skillId ?? 'ygo_trap_trigger')
        this.cam.addShake(0.75)
        this.fx.burst(at, res.trapKind === 'mind_control' ? '#ec4899' : '#c084fc', 42, 7.5)
        if (res.trapKind === 'mind_control') {
          this.hooks.banner(`踩中「${res.skillName}」！落子当场策反易帜！`)
          this.hooks.popup('落子易帜！', screenAt, 'warn')
        } else {
          this.hooks.banner(`触发盖牌「${res.skillName}」！落子被弹飞！`)
          this.hooks.popup('陷阱触发！', screenAt, 'warn')
        }
        break
      case 'surrendered':
        this.mode = 'ended'
        this.activeSkillId = null
        this.world.setHover(null, 1, 'place')
        this.audio.play('draw')
        this.hooks.banner(`${actorLabel}已认输 · ${this.match.winner === 1 ? '黑方' : '白方'}获胜`)
        this.hooks.end(this.match)
        break
      case 'won':
        this.mode = 'ended'
        this.activeSkillId = null
        this.world.setHover(null, 1, 'place')
        this.audio.play('win')
        if (res.skillId) {
          // Skill-capture or mind-trap counter win: shout immediately, then announce victory.
          this.audio.playVoice(res.skillId)
          clearTimeout(this.delayedWinVoiceTimer)
          this.delayedWinVoiceTimer = window.setTimeout(() => this.audio.playVoice('win_five'), 1150)
        } else {
          this.audio.playVoice('win_five')
        }
        this.cam.addShake(0.6)
        this.fx.burst(at, '#ffd35c', 65, 8.5)
        this.hooks.banner(
          res.trapKind === 'mind_control'
            ? `洗脑陷阱反杀！${res.actor === 1 ? '黑方' : '白方'}五连获胜！`
            : `${res.actor === 1 ? '黑方' : '白方'}五连获胜！`,
        )
        this.hooks.end(this.match)
        break
      case 'draw':
        this.mode = 'ended'
        this.activeSkillId = null
        this.world.setHover(null, 1, 'place')
        this.audio.play('draw')
        this.hooks.banner('棋盘已满 · 双方和棋')
        this.hooks.end(this.match)
        break
    }

    this.hooks.onAction?.(res, this.match)
    this.hooks.stateChanged(this.match, this.activeSkillId)
  }

  step(dt: number): void {
    if (this.mode !== 'playing') return
    this.match.unranked ||= tuning.unranked

    if (this.match.matchMode !== 'online_room') {
      tickMatch(this.match, dt)
      // Turn clock timeout auto-move: never freeze at 0:00
      if (this.match.turnTimeLeft <= 0 && this.match.phase === 'playing') {
        this.activeSkillId = null
        this.botTimer = 0
        const autoRes = resolveTurnTimeout(this.match)
        if (autoRes) this.handleFeedback(autoRes)
        return
      }
    }

    // Keyboard gentle orbit support (WASD / Arrow keys / Q & E)
    const move = this.input.move
    if (Math.abs(move.x) > 0.05 || Math.abs(move.y) > 0.05) {
      this.cam.orbitBy(-move.x * dt * 1.45, move.y * dt * 1.1)
    }

    // Skill-aware Bot auto-turn when playing vs AI
    if (this.isBotTurn()) {
      this.botTimer += dt
      if (this.botTimer >= 0.72) {
        this.botTimer = 0
        const decision = pickBotAction(this.match)
        if (decision) {
          if (decision.type === 'skill') {
            const res = castSkill(this.match, decision.skillId, decision.target)
            this.handleFeedback(res)
          } else {
            const res = placeStone(this.match, decision.r, decision.c)
            this.handleFeedback(res)
          }
        }
      }
    } else {
      this.botTimer = 0
    }
  }

  render(_alpha: number, frameSeconds: number): void {
    if (this.match.matchMode === 'online_room' && this.match.phase === 'playing' && this.onlineClock && !this.remoteAdapter?.isWaitingForOpponent()) {
      const { receivedAt, remaining, elapsed } = this.onlineClock
      const passed = Math.min(remaining, (performance.now() - receivedAt) / 1000)
      this.match.turnTimeLeft = remaining - passed
      this.match.elapsed = elapsed + passed
    }
    this.time += frameSeconds
    if (this.mode === 'attract') {
      this.cam.update(frameSeconds, false, this.reducedMotion, this.time)
    } else {
      this.cam.update(frameSeconds, false, this.reducedMotion)
    }
    this.updateHoverVisual()
    this.world.update(frameSeconds)
    this.fx.update(frameSeconds)
    this.renderer.render(this.world.scene, this.cam.camera)
  }

  private updateHoverVisual(): void {
    if (this.mode !== 'playing' || !this.hoveredCell || this.isInputLocked() || this.dragged) {
      this.world.setHover(null, this.match.currentPlayer, 'place')
      return
    }
    const { r, c } = this.hoveredCell
    if (this.activeSkillId) {
      const check = canCastSkill(this.match, this.activeSkillId, { r, c })
      if (!check.ok || !check.skill) {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'invalid')
      } else if (check.skill.effect === 'capture_enemy') {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'capture')
      } else if (check.skill.effect === 'remove_and_seal' || check.skill.effect === 'cyclone_sweep') {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'seal')
      } else if (check.skill.effect === 'shield_stone') {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'shield')
      } else if (check.skill.effect === 'aoe_clear') {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'aoe')
      } else {
        this.world.setHover({ r, c }, this.match.currentPlayer, 'trap')
      }
      return
    }
    const valid = canPlaceStone(this.match, r, c).ok
    this.world.setHover({ r, c }, this.match.currentPlayer, valid ? 'place' : 'invalid')
  }

  private raycastCell(clientX: number, clientY: number): Coord | null {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.cam.camera)
    if (!this.raycaster.ray.intersectPlane(this.world.boardSurfacePlane, this.hitPoint)) return null
    return this.world.worldToCell(this.hitPoint)
  }

  private bindBoardPointers(): void {
    this.canvas.addEventListener('contextmenu', e => e.preventDefault())
    // Prevent iOS Safari non-standard two-finger page pinch-zoom from hijacking 3D board zoom
    for (const evt of ['gesturestart', 'gesturechange'] as const) {
      this.canvas.addEventListener(evt, e => e.preventDefault(), { passive: false })
    }

    this.canvas.addEventListener('pointerdown', e => {
      if (this.mode !== 'playing') return
      this.audio.unlock()
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.pointers.size === 1) {
        this.primaryPointerId = e.pointerId
        this.downPos = { x: e.clientX, y: e.clientY }
        this.lastPos = { x: e.clientX, y: e.clientY }
        this.dragged = e.button === 2 // right mouse button always orbits
      } else if (this.pointers.size === 2) {
        this.dragged = true
        this.pinchDist = this.computePinchDist()
      }
    })

    window.addEventListener('pointermove', e => {
      if (this.mode !== 'playing') return
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (this.pointers.size === 2) {
          const nextDist = this.computePinchDist()
          if (this.pinchDist > 0) this.cam.zoomBy((this.pinchDist - nextDist) * 0.03)
          this.pinchDist = nextDist
          return
        }
        if (e.pointerId === this.primaryPointerId) {
          const dx = e.clientX - this.lastPos.x
          const dy = e.clientY - this.lastPos.y
          this.lastPos = { x: e.clientX, y: e.clientY }
          const threshold = getDragThresholdPx(e.pointerType)
          if (!this.dragged && Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y) > threshold) {
            this.dragged = true
          }
          if (this.dragged) {
            const sens = 0.0065 * this.input.sensitivity
            const dirY = this.input.invertY ? -1 : 1
            this.cam.orbitBy(-dx * sens, dy * sens * dirY)
          }
        }
      } else if (e.pointerType !== 'touch') {
        this.hoveredCell = this.raycastCell(e.clientX, e.clientY)
      }
    })

    const finishPointer = (e: PointerEvent) => {
      const wasPrimary = e.pointerId === this.primaryPointerId
      const wasTap = isBoardTapPointerEvent(e.type, wasPrimary, this.dragged, e.button, this.pointers.size)
      this.pointers.delete(e.pointerId)
      if (wasPrimary) {
        this.primaryPointerId = null
        this.dragged = false
      }
      if (this.pointers.size < 2) this.pinchDist = 0

      if (wasTap && this.mode === 'playing' && !this.isInputLocked()) {
        const cell = this.raycastCell(e.clientX, e.clientY)
        if (cell) this.interactCell(cell.r, cell.c)
      }
    }

    window.addEventListener('pointerup', finishPointer)
    window.addEventListener('pointercancel', finishPointer)

    this.canvas.addEventListener(
      'wheel',
      e => {
        if (this.mode !== 'playing') return
        e.preventDefault()
        this.cam.zoomBy(Math.sign(e.deltaY) * 0.95)
      },
      { passive: false },
    )
  }

  private computePinchDist(): number {
    const pts = [...this.pointers.values()]
    if (pts.length < 2) return 0
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
  }

  project(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.cam.camera)
    return {
      x: ((v.x + 1) / 2) * this.canvas.clientWidth,
      y: ((1 - v.y) / 2) * this.canvas.clientHeight,
    }
  }
}
