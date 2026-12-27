import type { Audio } from '../engine/audio'
import type { I18n } from '../engine/i18n'
import type { Input } from '../engine/input'
import { insertScore, type Quality, type SaveData, type SaveStore } from '../engine/save'
import type { CameraPreset } from '../game/camera'
import {
  clearActiveMatch,
  canUndoMatch,
  CLASSIC_MAX_SKILLS_PER_TURN,
  coordLabel,
  formatClock,
  getSkillById,
  getSkillCooldown,
  getViewerPlayer,
  isBotTurnState,
  isTrapSkillId,
  isWaitingForOpponentTurn,
  loadActiveMatch,
  matchStars,
  RULESET_LIST,
  RULESETS,
  type BotDifficulty,
  type MatchMode,
  type MatchOptions,
  type MatchState,
  type PlayerId,
  type RulesetId,
} from '../game/rules'
import {
  BOARD_THEME_LIST,
  cropAndCompressBoardImage,
  CUSTOM_QUICK_PRESETS,
  defaultCustomBoard,
  isStoneContrastLow,
  resolveEffectiveBoardTheme,
  type BoardThemePresetId,
  type BoardThemeSelection,
  type CustomBoardConfig,
  type CustomSurfacePattern,
  type StoneFinish,
} from '../game/themes'
import type { VoiceCommandResponse } from '../voice/protocol'
import type { SpeechStatus } from '../voice/speech'
import {
  buildInviteUrl,
  clearRoomSession,
  copyTextToClipboard,
  loadSavedRoomSession,
  normalizeRoomCodeInput,
  type LanInfo,
  type RoomConnectionState,
  type RoomSnapshot,
} from '../net/room-client'

export type Screen = 'boot' | 'title' | 'lobby' | 'hud' | 'pause' | 'settings' | 'board-studio' | 'leaderboard' | 'results'

export type AuthViewState = {
  status: 'local' | 'checking' | 'logged_out' | 'authenticated' | 'offline'
  userName?: string
}

export type OnlineBoardEntry = {
  rank: number
  displayName: string
  score: number
}

export type OnlineBoardView =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'offline' }
  | { state: 'need_login' }
  | { state: 'ready'; entries: OnlineBoardEntry[]; myRank: { rank: number; score: number } | null }
  | { state: 'error'; message: string }

export type OnlineSubmitView =
  | { state: 'hidden' }
  | { state: 'local' }
  | { state: 'need_login' }
  | { state: 'submitting' }
  | { state: 'saved'; rank?: number }
  | { state: 'failed'; error: string; canRetry: boolean }

export type UiActions = {
  startMatch(ruleset: RulesetId, matchMode: MatchMode, options?: MatchOptions): void
  resumeSnapshot(snapshot: MatchState): void
  createOnlineRoom(ruleset: RulesetId, forbiddenMoves: boolean, nickname: string): void
  joinOnlineRoom(code: string, nickname: string): void
  resumeOnlineRoom(): void
  requestOnlineRematch(): void
  leaveOnlineRoom(): void
  resume(): void
  restart(): void
  quit(): void
  selectSkill(skillId: string): void
  cancelSkill(): void
  undo(): { ok: boolean; reason?: string }
  surrender(): void
  cycleCamera(): void
  simulateDisconnect(): void
  settings(patch: Partial<SaveData>): void
  previewBoardTheme(
    selection: BoardThemeSelection,
    customBoard: CustomBoardConfig,
    imageDataUrl: string | null,
    previewRuleset?: RulesetId,
  ): void
  setCustomBoardImage(dataUrl: string | null): { saved: boolean }
  getCustomBoardImage(): string | null
  authLogin(): void
  authLogout(): void
  loadOnlineLeaderboard(): void
  retryOnlineSubmit(): void
  retryBoot(): void
  voiceToggleMic(): void
  voiceStartMic(): void
  voiceStopMic(): void
  voiceSpeak(text: string): VoiceCommandResponse
}

const ICON = {
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="currentColor"/></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h2.1l1.2-1.6A1.5 1.5 0 0 1 11 2.8h2a1.5 1.5 0 0 1 1.2.6L15.4 5h2.1A2.5 2.5 0 0 1 20 7.5v9A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6Z" fill="currentColor"/></svg>',
  wifi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5a11 11 0 0 1 15 0M7.8 13a6.5 6.5 0 0 1 8.4 0M11 16.5a1.5 1.5 0 1 1 2 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4" fill="currentColor"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4.5 13.5H11l-1 8.5 9.5-12H13l0-8Z" fill="currentColor"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h4.2L13.5 5v14l-5.3-4.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" fill="currentColor"/><path d="M16.8 8.8a4.8 4.8 0 0 1 0 6.4M19.5 6.2a8.4 8.4 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h4.2L13.5 5v14l-5.3-4.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" fill="currentColor"/><path d="m16.5 9 5 6m0-6-5 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4m-3.5 0h7" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12m0-12L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
}

const GLYPH = {
  keyboard: { select: '<kbd>Enter</kbd>', back: '<kbd>Esc</kbd>' },
  gamepad: { select: '<kbd class="round a">A</kbd>', back: '<kbd class="round b">B</kbd>' },
}

/**
 * Full DOM game UI for 万象技能五子棋:
 * - Warm timber & gold custom Boot screen with retry
 * - Title screen with Manus Auth chip, Best Score chip, and Hearthstone-style Resume Snapshot banner
 * - Match & Ruleset Lobby (Classic Skill / Hearthstone / Yu-Gi-Oh + Local 2P / vs AI + Room/LAN/Voice preview)
 * - Non-overlapping desktop & mobile HUD with Turn/Resource card, Clock, Sync/Reconnect test, Camera Preset, and Bottom Skill Dock
 * - Pause, Settings (pinned zh-CN), Local + Online Leaderboard, and Match Results modal
 */
export class Ui {
  screen: Screen = 'boot'
  selectedRuleset: RulesetId = 'classic_skill'
  selectedMode: MatchMode = 'vs_bot'
  selectedDifficulty: BotDifficulty = 'standard'
  selectedHumanSide: PlayerId = 1
  selectedForbiddenMoves = false
  private readonly root: HTMLElement
  private readonly stack: Screen[] = []
  private hudCache = new Map<string, string>()
  private navRepeat = 0
  private lastMatch?: MatchState
  private savedRank = -1
  private lastMethod = ''
  private renderedDockKey = ''
  private renderedLogKey = ''
  private leaderboardTab: 'local' | 'online' = 'local'
  private authView: AuthViewState = { status: 'local' }
  private onlineBoard: OnlineBoardView = { state: 'idle' }
  private onlineSubmit: OnlineSubmitView = { state: 'hidden' }
  private roomSnapshot: RoomSnapshot | null = null
  private roomConnection: RoomConnectionState = 'disconnected'
  private lanInfo: LanInfo = { ips: [], urls: [], host: '' }
  private roomBusy = false
  private roomError: string | null = null
  private resumeKind: 'room' | 'local' | null = null
  private reconnecting = false
  private liveReconnectActive = false
  private lastSfxPreviewAt = 0
  private studioPreviewTimer = 0
  private studioImageNote: string | null = null
  private voicePopoverOpen = false
  private voiceStatus: SpeechStatus = 'idle'
  private renderedVoiceRuleset: RulesetId | null = null
  private pushToTalkActive = false
  private battleLogOpen = false
  private surrenderConfirmArmed = false
  private surrenderConfirmTimer = 0

  constructor(
    private readonly i18n: I18n,
    private readonly save: SaveStore,
    private readonly audio: Audio,
    private readonly input: Input,
    private readonly actions: UiActions,
  ) {
    this.root = document.getElementById('ui')!
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', e => this.onClick(e))
    this.root.addEventListener('input', e => this.onInput(e))
    this.root.addEventListener('change', e => void this.onChange(e))
    this.root.addEventListener('submit', e => this.onSubmit(e))
    this.root.addEventListener('focusin', e => {
      if ((e.target as HTMLElement).matches('.btn, .seg button, .toggle, .ruleset-card, .theme-pill')) this.audio.play('ui')
    })
    window.addEventListener('keydown', e => this.onKey(e))
    window.addEventListener('keyup', e => this.onKeyUp(e))
    window.addEventListener('blur', () => this.releasePushToTalk())
    i18n.onChange(() => this.translate())
    this.translate()
    this.refreshSettings()
    this.renderLobbySelection()
    this.renderAuthChip()
  }

  // ─── screens ────────────────────────────────────────────────────────────

  show(screen: Screen): void {
    this.stack.length = 0
    this.setScreen(screen)
  }

  push(screen: Screen): void {
    this.stack.push(this.screen)
    this.setScreen(screen)
  }

  back(): void {
    const leavingStudio = this.screen === 'board-studio'
    const prev = this.stack.pop()
    if (prev) this.setScreen(prev)
    else if (this.screen === 'pause') this.actions.resume()
    if (leavingStudio) {
      clearTimeout(this.studioPreviewTimer)
      this.actions.previewBoardTheme(
        this.save.data.boardTheme,
        this.save.data.customBoard,
        this.actions.getCustomBoardImage(),
        this.selectedRuleset,
      )
    }
  }

  private setScreen(screen: Screen): void {
    this.screen = screen
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-screen]')) {
      const keepHud =
        el.dataset.screen === 'hud' &&
        (screen === 'pause' ||
          screen === 'results' ||
          (screen === 'settings' && this.stack.includes('pause')))
      const active = el.dataset.screen === screen || keepHud
      el.classList.toggle('is-active', active)
      el.setAttribute('aria-hidden', String(!active))
    }
    this.root.dataset.activeScreen = screen
    if (screen !== 'hud') {
      this.setVoicePopover(false)
      this.setBattleLogOpen(false)
      this.resetSurrenderConfirm()
      this.releasePushToTalk()
      this.actions.voiceStopMic()
    }
    if (screen === 'title') {
      this.renderBest()
      this.refreshResumeBanner()
      this.renderAuthChip()
    }
    if (screen === 'lobby') this.renderLobbySelection()
    if (screen === 'pause') this.renderPauseRoomControls()
    if (screen === 'settings') this.refreshSettings()
    if (screen === 'board-studio') this.renderBoardStudio()
    if (screen === 'leaderboard') {
      this.renderLeaderboard()
      if (this.leaderboardTab === 'online') this.actions.loadOnlineLeaderboard()
    }
    requestAnimationFrame(() => {
      const first = this.navItems()[0]
      if (first && this.input.method !== 'touch') first.focus({ preventScroll: true })
      else (document.activeElement as HTMLElement | null)?.blur?.()
    })
  }

  setBootProgress(progress: number): void {
    const bar = this.q<HTMLElement>('.boot-bar i')
    bar.style.transform = `scaleX(${Math.max(0.05, Math.min(1, progress))})`
    this.q('.boot-error').classList.add('is-hidden')
  }

  setBootError(detail?: string): void {
    const box = this.q('.boot-error')
    box.classList.remove('is-hidden')
    const msg = this.q('.boot-error-msg')
    msg.textContent = detail ? `${this.i18n.t('boot.error')} (${detail})` : this.i18n.t('boot.error')
  }

  // ─── auth & online leaderboard state ────────────────────────────────────

  setAuthState(state: AuthViewState): void {
    this.authView = state
    this.renderAuthChip()
    if (this.screen === 'leaderboard' && this.leaderboardTab === 'online') {
      this.renderLeaderboard()
    }
  }

  setOnlineLeaderboardState(view: OnlineBoardView): void {
    this.onlineBoard = view
    if (this.screen === 'leaderboard' && this.leaderboardTab === 'online') {
      this.renderLeaderboard()
    }
  }

  setOnlineSubmitState(view: OnlineSubmitView): void {
    this.onlineSubmit = view
    this.renderOnlineSubmitRow()
  }

  private renderAuthChip(): void {
    const chip = this.q<HTMLButtonElement>('.title-auth')
    const label = this.q('.title-auth-label')
    chip.dataset.authStatus = this.authView.status
    if (this.authView.status === 'authenticated') {
      label.textContent = `${this.authView.userName || 'Manus'} · ${this.i18n.t('auth.logout')}`
      chip.dataset.action = 'auth-logout'
    } else if (this.authView.status === 'checking') {
      label.textContent = this.i18n.t('auth.checking')
      chip.dataset.action = 'auth-login'
    } else if (this.authView.status === 'offline' || this.authView.status === 'local') {
      label.textContent = `${this.i18n.t('auth.local')} · ${this.i18n.t('auth.login')}`
      chip.dataset.action = 'auth-login'
    } else {
      label.textContent = this.i18n.t('auth.login')
      chip.dataset.action = 'auth-login'
    }
  }

  // ─── resume snapshot banner (Hearthstone-style recovery) ────────────────

  refreshResumeBanner(): void {
    const card = this.q('.resume-banner')
    const savedRoom = loadSavedRoomSession()
    if (savedRoom) {
      this.resumeKind = 'room'
      card.classList.remove('is-hidden')
      const ruleset = RULESETS[savedRoom.ruleset]
      const sideLabel = savedRoom.playerId === 1 ? this.i18n.t('hud.black') : this.i18n.t('hud.white')
      this.q('.resume-title-text').textContent = this.i18n.t('menu.resumeRoomTitle')
      this.q('.resume-meta').textContent = this.i18n.t('menu.resumeRoomMeta', {
        code: savedRoom.code,
        ruleset: ruleset.name,
        side: sideLabel,
      })
      this.q('.resume-action-label').textContent = this.i18n.t('menu.resumeRoomAction')
      this.q('.resume-discard-btn').textContent = this.i18n.t('menu.discardRoom')
      return
    }

    const snap = loadActiveMatch()
    if (!snap) {
      this.resumeKind = null
      card.classList.add('is-hidden')
      return
    }
    this.resumeKind = 'local'
    card.classList.remove('is-hidden')
    const ruleset = RULESETS[snap.ruleset]
    const modeLabel = this.i18n.t(`lobby.mode.${snap.matchMode}`)
    const turnLabel = snap.currentPlayer === 1 ? this.i18n.t('hud.black') : this.i18n.t('hud.white')
    this.q('.resume-title-text').textContent = this.i18n.t('menu.resumeTitle')
    this.q('.resume-meta').textContent = this.i18n.t('menu.resumeMeta', {
      ruleset: ruleset.name,
      mode: modeLabel,
      moves: snap.moveCount,
      turn: turnLabel,
    })
    this.q('.resume-action-label').textContent = this.i18n.t('menu.resumeAction')
    this.q('.resume-discard-btn').textContent = this.i18n.t('menu.discardSnapshot')
  }

  // ─── online & LAN multiplayer room UI helpers ───────────────────────────

  setLanInfo(info: LanInfo): void {
    this.lanInfo = info
    this.renderLanBadges()
  }

  setRoomBusy(busy: boolean, error: string | null = null): void {
    this.roomBusy = busy
    this.roomError = error
    this.renderLobbyRoomControls()
  }

  prefillJoinRoomCode(code: string): void {
    const clean = normalizeRoomCodeInput(code)
    this.selectedMode = 'online_room'
    const input = this.root.querySelector<HTMLInputElement>('.lobby-join-input')
    if (input) input.value = clean
    this.renderLobbySelection()
  }

  setRoomView(snapshot: RoomSnapshot | null, connection: RoomConnectionState): void {
    this.roomSnapshot = snapshot
    this.roomConnection = connection
    this.renderWaitingRoomOverlay()
    this.renderPauseRoomControls()
    if (this.screen === 'results') this.renderResultsRematchControls()
  }

  setLiveReconnectState(active: boolean, attempt: number, detail?: string): void {
    this.liveReconnectActive = active
    const overlay = this.q('.reconnect-overlay')
    const status = this.q('.reconnect-status')
    const bar = this.q<HTMLElement>('.reconnect-bar i')
    if (active) {
      overlay.classList.add('is-active')
      status.textContent = detail
        ? `${this.i18n.t('hud.roomReconnecting', { n: Math.max(1, attempt) })}（${detail}）`
        : this.i18n.t('hud.roomReconnecting', { n: Math.max(1, attempt) })
      const progress = Math.min(0.9, 0.25 + attempt * 0.16)
      bar.style.transform = `scaleX(${progress})`
    } else if (!this.reconnecting) {
      overlay.classList.remove('is-active')
      bar.style.transform = 'scaleX(0.1)'
    }
  }

  private readRoomNickname(): string {
    const input = this.root.querySelector<HTMLInputElement>('.lobby-nick-input')
    const typed = input?.value.trim()
    if (typed) {
      this.save.update({ playerName: typed.slice(0, 16) })
      return typed.slice(0, 16)
    }
    if (this.authView.userName) return this.authView.userName.slice(0, 16)
    return this.save.data.playerName === 'PLAYER' ? '' : this.save.data.playerName
  }

  private renderLanBadges(): void {
    const firstUrl = this.lanInfo.urls[0]
    const lobbyLan = this.root.querySelector<HTMLElement>('.lobby-lan-pill')
    if (lobbyLan) {
      if (firstUrl) {
        lobbyLan.textContent = this.i18n.t('lobby.roomLanReady', { url: firstUrl })
        lobbyLan.classList.remove('is-hidden')
      } else {
        lobbyLan.classList.add('is-hidden')
      }
    }
    const waitLanBtn = this.root.querySelector<HTMLButtonElement>('.room-waiting-lan-btn')
    if (waitLanBtn) {
      waitLanBtn.classList.toggle('is-hidden', !firstUrl)
      if (firstUrl && this.roomSnapshot) {
        waitLanBtn.title = buildInviteUrl(this.roomSnapshot.code, firstUrl)
      }
    }
  }

  private renderLobbyRoomControls(): void {
    const createBtn = this.root.querySelector<HTMLButtonElement>('[data-action="create-room"]')
    const joinBtn = this.root.querySelector<HTMLButtonElement>('[data-action="join-room"]')
    const errEl = this.root.querySelector<HTMLElement>('.lobby-room-error')
    if (createBtn) createBtn.disabled = this.roomBusy
    if (joinBtn) joinBtn.disabled = this.roomBusy
    this.q<HTMLButtonElement>('[data-action="start-lobby-match"]').disabled = this.roomBusy && this.selectedMode === 'online_room'
    this.q<HTMLButtonElement>('[data-action="resume-snapshot"]').disabled = this.roomBusy
    if (errEl) {
      errEl.textContent = this.roomError ?? ''
      errEl.classList.toggle('is-hidden', !this.roomError)
    }
  }

  private renderWaitingRoomOverlay(): void {
    const box = this.root.querySelector<HTMLElement>('.room-waiting-card')
    if (!box) return
    const snap = this.roomSnapshot
    const show = Boolean(snap && snap.status === 'waiting')
    box.classList.toggle('is-active', show)
    box.setAttribute('aria-hidden', String(!show))
    if (!show || !snap) return
    this.q('.room-waiting-code').textContent = snap.code
    this.q('.room-waiting-url').textContent = buildInviteUrl(snap.code)
    this.renderLanBadges()
  }

  private renderPauseRoomControls(): void {
    const isRoom = Boolean(this.roomSnapshot)
    const title = this.q('[data-screen="pause"] .modal-title')
    const titleKey = isRoom ? 'pause.roomTitle' : 'pause.title'
    title.setAttribute('data-i18n', titleKey)
    title.textContent = this.i18n.t(titleKey)
    const restartBtn = this.root.querySelector<HTMLElement>('[data-screen="pause"] [data-action="restart"]')
    const switchBtn = this.root.querySelector<HTMLElement>('[data-screen="pause"] [data-action="switch-ruleset"]')
    const quitSpan = this.root.querySelector<HTMLElement>('[data-screen="pause"] [data-action="quit"] span')
    restartBtn?.classList.toggle('is-hidden', isRoom)
    switchBtn?.classList.toggle('is-hidden', isRoom)
    if (quitSpan) {
      const quitKey = this.roomSnapshot?.status === 'playing' ? 'pause.leaveAndSurrender' : isRoom ? 'pause.leaveRoom' : 'menu.quit'
      quitSpan.textContent = this.i18n.t(quitKey)
    }
  }

  // ─── HUD ────────────────────────────────────────────────────────────────

  updateHud(match: MatchState, activeSkillId: string | null, camPreset: CameraPreset): void {
    const ruleset = RULESETS[match.ruleset]
    const cur = match.currentPlayer
    const opp = cur === 1 ? 2 : 1
    const botTurn = isBotTurnState(match)
    const viewer = getViewerPlayer(match)
    const isRoom = match.matchMode === 'online_room'
    const roomWaitingJoin = isRoom && this.roomSnapshot?.status === 'waiting'
    const roomUnavailable = isRoom && this.roomConnection !== 'connected'
    const turnLocked = roomWaitingJoin || roomUnavailable || isWaitingForOpponentTurn(match)

    // Top-left: active turn, ruleset accent, resource & moves
    const card = this.q('.hud-turn-card')
    card.style.setProperty('--ruleset-accent', ruleset.accentHex)
    card.dataset.turn = String(cur)
    let turnLabel: string
    if (roomWaitingJoin) {
      turnLabel = this.i18n.t('hud.turnWaitJoin')
    } else if (isRoom) {
      if (cur === viewer) {
        turnLabel = this.i18n.t(cur === 1 ? 'hud.turnYourBlack' : 'hud.turnYourWhite')
      } else {
        turnLabel = this.i18n.t(cur === 1 ? 'hud.turnWaitBlack' : 'hud.turnWaitWhite')
      }
    } else if (botTurn) {
      turnLabel = this.i18n.t(cur === 1 ? 'hud.botThinkingBlack' : 'hud.botThinkingWhite')
    } else {
      turnLabel = cur === 1 ? this.i18n.t('hud.turnBlack') : this.i18n.t('hud.turnWhite')
    }
    const diffSuffix =
      match.matchMode === 'vs_bot'
        ? ` · ${this.i18n.t(`lobby.difficulty.${match.botDifficulty}`)}AI`
        : isRoom && this.roomSnapshot
          ? ` · 第 ${this.roomSnapshot.round} 局 · 你执${viewer === 1 ? '黑' : '白'}`
          : ''
    this.set('turnLabel', turnLabel)
    this.set('rulesetTag', `${ruleset.name}${diffSuffix}`)
    this.set('moves', this.i18n.t('hud.moves', { n: match.moveCount }))
    this.set('resCur', `${ruleset.resourceLabel} <b>${match.resources[cur]}</b><small>/${match.maxResources[cur]}</small>`)
    this.set('resOpp', `${opp === 1 ? '黑' : '白'} ${match.resources[opp]}/${match.maxResources[opp]}`)
    const pct = match.maxResources[cur] > 0 ? Math.min(1, match.resources[cur] / match.maxResources[cur]) : 0
    this.q<HTMLElement>('.hud-res-bar i').style.transform = `scaleX(${pct})`

    // Top-center: turn countdown clock & sync state
    this.set('clock', formatClock(match.turnTimeLeft))
    this.q('.hud-clock').classList.toggle('is-low', match.turnTimeLeft <= 10 && match.phase === 'playing' && !roomWaitingJoin)
    const syncBtn = this.q<HTMLButtonElement>('.hud-sync')
    let syncLabel = this.i18n.t('hud.syncSaved')
    let compactLabel: string | null = null
    if (isRoom && this.roomSnapshot) {
      const oppSeat = this.roomSnapshot.players[viewer === 1 ? 2 : 1]
      const code = this.roomSnapshot.code
      syncBtn.dataset.action = 'room-status'
      if (this.roomConnection === 'reconnecting') {
        syncBtn.dataset.roomState = 'offline'
        syncLabel = this.i18n.t('hud.roomSelfReconnect')
        compactLabel = this.i18n.t('hud.roomShortReconnect')
      } else if (this.roomSnapshot.status === 'waiting') {
        syncBtn.dataset.roomState = 'waiting'
        syncLabel = this.i18n.t('hud.roomPeerWaiting', { code })
        compactLabel = this.i18n.t('hud.roomShortWaiting')
      } else if (!oppSeat) {
        syncBtn.dataset.roomState = 'offline'
        syncLabel = this.i18n.t('hud.roomPeerLeft', { code })
        compactLabel = this.i18n.t('hud.roomShortLeft')
      } else if (oppSeat.online) {
        syncBtn.dataset.roomState = 'online'
        syncLabel = this.i18n.t('hud.roomPeerOnline', { code })
        compactLabel = this.i18n.t('hud.roomShortOnline')
      } else {
        syncBtn.dataset.roomState = 'offline'
        syncLabel = this.i18n.t('hud.roomPeerOffline', { code })
        compactLabel = this.i18n.t('hud.roomShortReconnect')
      }
    } else {
      syncBtn.dataset.roomState = 'local'
      syncBtn.dataset.action = 'simulate-disconnect'
    }
    this.set('syncText', syncLabel)
    this.set('syncCompactText', compactLabel ?? '')
    syncBtn.setAttribute('aria-label', syncLabel)
    syncBtn.title = isRoom ? syncLabel : this.i18n.t('hud.syncHint')

    // Top-right: camera preset label
    this.set('camLabel', this.i18n.t(`hud.cam.${camPreset}`))

    // Bottom: contextual targeting / extra-move bar
    const targetBar = this.q('.hud-target-bar')
    const cancelBtn = this.q('.hud-cancel-btn')
    if (activeSkillId) {
      const sk = getSkillById(match.ruleset, activeSkillId)
      if (sk) {
        this.set('targetText', this.i18n.t('hud.targetPrompt', { skill: sk.name, desc: sk.summary }))
        targetBar.classList.add('is-active')
        cancelBtn.classList.remove('is-hidden')
      }
    } else if (match.extraPlacements > 0 && match.phase === 'playing') {
      this.set('targetText', this.i18n.t('hud.extraMoveBanner', { n: match.extraPlacements }))
      targetBar.classList.add('is-active')
      cancelBtn.classList.add('is-hidden')
    } else {
      targetBar.classList.remove('is-active')
    }

    // Bottom slim action strip: deck/hand pill, forbidden pill, undo, battle log toggle, 2-click surrender
    const deckPill = this.q('.hud-deck-pill')
    if (match.ruleset === 'hearthstone') {
      deckPill.classList.remove('is-hidden')
      const oppSide = viewer === 1 ? 2 : 1
      this.set(
        'deckPill',
        this.i18n.t('hud.deckPill', {
          deck: match.decks[viewer].length,
          hand: match.hands[viewer].length,
        }),
      )
      deckPill.title = `对手手牌 ${match.hands[oppSide].length} 张 · 弃牌堆 ${match.discards[viewer].length} 张`
    } else {
      deckPill.classList.add('is-hidden')
    }
    this.q('.hud-forbidden-pill').classList.toggle(
      'is-hidden',
      !(match.ruleset === 'classic_skill' && match.forbiddenMoves),
    )
    this.q('.hud-oneskill-pill').classList.toggle(
      'is-hidden',
      !(
        match.ruleset === 'classic_skill' &&
        match.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN &&
        match.phase === 'playing' &&
        !botTurn
      ),
    )

    const undoBtn = this.q<HTMLButtonElement>('.hud-undo-btn')
    const undoOk = canUndoMatch(match)
    undoBtn.disabled = !undoOk
    undoBtn.classList.toggle('is-disabled', !undoOk)

    const surrenderBtn = this.q<HTMLButtonElement>('.hud-surrender-btn')
    const surrenderOk = match.phase === 'playing' && !roomWaitingJoin && !roomUnavailable
    surrenderBtn.disabled = !surrenderOk
    surrenderBtn.classList.toggle('is-disabled', !surrenderOk)
    if (!surrenderOk && this.surrenderConfirmArmed) this.resetSurrenderConfirm()

    this.set('logCount', match.history.length > 0 ? String(match.history.length) : '')

    // Bottom: dynamic skill/hand dock (Classic 3 / Yu-Gi-Oh 4 / Hearthstone viewer's actual drawn hand 0..5)
    const dock = this.q('.hud-skill-dock')
    const hudBottom = this.q('.hud-bottom')
    const displayedSkills =
      match.ruleset === 'hearthstone'
        ? match.hands[viewer]
            .map(id => getSkillById('hearthstone', id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
        : [...ruleset.skills]
    const dockKey =
      match.ruleset === 'hearthstone'
        ? `hs|${viewer}|${match.hands[viewer].join(',')}`
        : match.ruleset

    if (this.renderedDockKey !== dockKey) {
      this.renderedDockKey = dockKey
      const cols = Math.max(1, displayedSkills.length)
      dock.style.setProperty('--ruleset-accent', ruleset.accentHex)
      dock.style.setProperty('--dock-cols', String(cols))
      dock.dataset.cols = String(cols)
      hudBottom.dataset.cols = String(cols)
      if (displayedSkills.length === 0) {
        dock.innerHTML = `<div class="skill-empty">${this.i18n.t('hud.handEmpty')}</div>`
      } else {
        dock.innerHTML = displayedSkills
          .map(
            (sk, idx) => `<button class="skill-btn" data-action="skill" data-skill="${sk.id}" data-hand-idx="${idx}" type="button">
              <div class="skill-top">
                <strong class="skill-name">${sk.name}</strong>
                <span class="skill-cost">${ICON.bolt}<i>${sk.cost}</i></span>
              </div>
              <div class="skill-sub">
                <div class="skill-badge-row">
                  <span class="skill-badge">${sk.badge}</span>
                  <span class="skill-cd is-hidden"></span>
                </div>
                <small class="skill-desc">${sk.summary}</small>
              </div>
            </button>`,
          )
          .join('')
      }
    }

    let armedMarked = false
    for (const btn of this.qa<HTMLButtonElement>('.skill-btn')) {
      const id = btn.dataset.skill!
      const sk = getSkillById(match.ruleset, id)
      if (!sk) continue
      const cd = getSkillCooldown(match, cur, id)
      const viewerCd = getSkillCooldown(match, viewer, id)
      const oneSkillBlocked =
        match.ruleset === 'classic_skill' && match.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN
      const affordable =
        match.resources[cur] >= sk.cost &&
        cd === 0 &&
        !oneSkillBlocked &&
        !(sk.effect === 'extra_move' && match.extraPlacements > 0)
      const disabled = match.phase !== 'playing' || turnLocked || !affordable
      const selected = activeSkillId === id && !armedMarked
      if (selected) armedMarked = true
      btn.classList.toggle('is-selected', selected)
      btn.classList.toggle('is-disabled', disabled && !selected)
      btn.setAttribute('aria-pressed', String(selected))
      const cdEl = btn.querySelector<HTMLElement>('.skill-cd')
      if (cdEl) {
        if (viewerCd > 0) {
          cdEl.textContent = this.i18n.t('hud.cdTurns', { n: viewerCd })
          cdEl.classList.remove('is-hidden')
        } else {
          cdEl.classList.add('is-hidden')
        }
      }
    }

    // Battle log drawer update (redacting hidden opponent trap coordinates)
    const logKey = `${match.matchId}|${viewer}|${match.history.length}|${match.turnNumber}`
    if (this.renderedLogKey !== logKey) {
      this.renderedLogKey = logKey
      this.renderBattleLog(match, viewer)
    }

    // Voice popover quick-command chips follow active ruleset & armed skill
    if (this.renderedVoiceRuleset !== match.ruleset) {
      this.renderVoiceQuickChips(match.ruleset)
    }
    for (const chip of this.qa<HTMLButtonElement>('.voice-chip[data-skill-id]')) {
      const sid = chip.dataset.skillId!
      chip.classList.toggle('is-armed', sid === activeSkillId)
      const missingInHand = match.ruleset === 'hearthstone' && !match.hands[viewer].includes(sid)
      chip.classList.toggle('is-out-of-hand', missingInHand)
    }
  }

  // ─── battle log & 2-click surrender confirm ─────────────────────────────

  setBattleLogOpen(open: boolean): void {
    this.battleLogOpen = open
    const drawer = this.root.querySelector<HTMLElement>('.battle-log-drawer')
    const btn = this.root.querySelector<HTMLButtonElement>('.hud-log-btn')
    drawer?.classList.toggle('is-open', open)
    drawer?.setAttribute('aria-hidden', String(!open))
    btn?.classList.toggle('is-active', open)
    btn?.setAttribute('aria-expanded', String(open))
  }

  private renderBattleLog(match: MatchState, viewer: PlayerId): void {
    const list = this.root.querySelector<HTMLElement>('.battle-log-list')
    if (!list) return
    if (match.history.length === 0) {
      list.innerHTML = `<li class="battle-log-empty">${this.i18n.t('hud.logEmpty')}</li>`
      return
    }
    const recent = match.history.slice(-24).reverse()
    list.innerHTML = recent
      .map(item => {
        const hideCoord =
          (item.secretCoord === true || (item.kind === 'skill' && isTrapSkillId(item.skillId))) &&
          item.player !== viewer
        const sideLabel = item.player === 1 ? '黑' : '白'
        const coordStr = !hideCoord && item.coord ? coordLabel(item.coord.r, item.coord.c) : ''
        return `<li class="battle-log-item is-${item.kind}" data-player="${item.player}">
          <span class="log-turn">T${item.turn}</span>
          <span class="log-side is-p${item.player}">${sideLabel}</span>
          <span class="log-note"></span>
          ${coordStr ? `<span class="log-coord">${coordStr}</span>` : ''}
        </li>`
      })
      .join('')
    list.querySelectorAll<HTMLElement>('.log-note').forEach((el, idx) => {
      const item = recent[idx]
      const hideCoord =
        (item.secretCoord === true || (item.kind === 'skill' && isTrapSkillId(item.skillId))) &&
        item.player !== viewer
      el.textContent = hideCoord ? '盖放隐藏陷阱卡' : item.note
    })
  }

  private armOrExecuteSurrender(): void {
    if (!this.surrenderConfirmArmed) {
      this.surrenderConfirmArmed = true
      const btn = this.q<HTMLButtonElement>('.hud-surrender-btn')
      btn.classList.add('is-confirming')
      btn.textContent = this.i18n.t('hud.surrenderConfirm')
      this.audio.play('ui')
      clearTimeout(this.surrenderConfirmTimer)
      this.surrenderConfirmTimer = window.setTimeout(() => this.resetSurrenderConfirm(), 4000)
      return
    }
    this.resetSurrenderConfirm()
    this.actions.surrender()
  }

  private resetSurrenderConfirm(): void {
    clearTimeout(this.surrenderConfirmTimer)
    if (!this.surrenderConfirmArmed) return
    this.surrenderConfirmArmed = false
    const btn = this.root.querySelector<HTMLButtonElement>('.hud-surrender-btn')
    if (btn) {
      btn.classList.remove('is-confirming')
      btn.textContent = this.i18n.t('hud.surrender')
    }
  }

  // ─── voice command popover ──────────────────────────────────────────────

  setVoicePopover(open: boolean): void {
    this.voicePopoverOpen = open
    const pop = this.root.querySelector<HTMLElement>('.voice-popover')
    const btn = this.root.querySelector<HTMLButtonElement>('.hud-voice-btn')
    pop?.classList.toggle('is-open', open)
    pop?.setAttribute('aria-hidden', String(!open))
    btn?.classList.toggle('is-open', open)
    btn?.setAttribute('aria-expanded', String(open))
  }

  setVoiceStatus(status: SpeechStatus, message: string): void {
    this.voiceStatus = status
    const hudBtn = this.root.querySelector<HTMLButtonElement>('.hud-voice-btn')
    const micBtn = this.root.querySelector<HTMLButtonElement>('.voice-mic-btn')
    const micLabel = this.root.querySelector<HTMLElement>('.voice-mic-label')
    const statusEl = this.root.querySelector<HTMLElement>('.voice-status')
    const listening = status === 'listening'
    hudBtn?.classList.toggle('is-listening', listening)
    hudBtn?.classList.toggle('is-unavailable', status === 'unavailable')
    if (micBtn) {
      micBtn.classList.toggle('is-listening', listening)
      micBtn.classList.toggle('is-unavailable', status === 'unavailable')
      micBtn.disabled = status === 'unavailable'
      micBtn.setAttribute('aria-pressed', String(listening))
    }
    if (micLabel) {
      const key =
        status === 'unavailable'
          ? 'voice.micUnavailable'
          : listening
            ? 'voice.micStop'
            : 'voice.micStart'
      micLabel.textContent = this.i18n.t(key)
    }
    if (statusEl) {
      statusEl.textContent = message
      statusEl.dataset.status = status
    }
    if (!listening) {
      this.setVoiceInterim('')
    }
  }

  setVoiceInterim(text: string): void {
    const el = this.root.querySelector<HTMLElement>('.voice-interim')
    if (!el) return
    el.textContent = text ? `「${text}」` : ''
    el.classList.toggle('is-hidden', !text)
  }

  setVoiceReceipt(ok: boolean, text: string): void {
    const el = this.root.querySelector<HTMLElement>('.voice-receipt')
    if (!el) return
    el.textContent = text
    el.classList.remove('is-hidden', 'is-ok', 'is-err')
    el.classList.add(ok ? 'is-ok' : 'is-err')
  }

  private renderVoiceQuickChips(ruleset: RulesetId): void {
    this.renderedVoiceRuleset = ruleset
    const box = this.root.querySelector<HTMLElement>('.voice-chips')
    if (!box) return
    const skills = RULESETS[ruleset].skills
    const skillChips = skills
      .map(
        sk =>
          `<button type="button" class="voice-chip voice-chip-skill" data-action="voice-chip" data-skill-id="${sk.id}" data-utterance="${sk.name}"><span>${sk.name}</span><small>${sk.cost}</small></button>`,
      )
      .join('')
    const auxChips = [
      `<button type="button" class="voice-chip" data-action="voice-chip" data-utterance="取消选格">${this.i18n.t('voice.chipCancel')}</button>`,
      `<button type="button" class="voice-chip" data-action="voice-chip" data-utterance="悔棋">${this.i18n.t('voice.chipUndo')}</button>`,
      `<button type="button" class="voice-chip" data-action="voice-chip" data-utterance="俯视视角">${this.i18n.t('voice.chipTopView')}</button>`,
      `<button type="button" class="voice-chip" data-action="voice-chip" data-utterance="经典视角">${this.i18n.t('voice.chipClassicView')}</button>`,
    ].join('')
    box.innerHTML = skillChips + auxChips
  }

  private submitVoiceUtterance(text: string): void {
    const trimmed = text.trim()
    if (!trimmed) return
    const res = this.actions.voiceSpeak(trimmed)
    this.setVoiceReceipt(res.ok, res.spokenReply)
  }

  private releasePushToTalk(): void {
    if (!this.pushToTalkActive) return
    this.pushToTalkActive = false
    this.actions.voiceStopMic()
  }

  /** Hearthstone-style automatic retry & match snapshot recovery demonstration overlay. */
  runReconnectSimulation(moves: number, onRestored: () => void): void {
    if (this.reconnecting || this.liveReconnectActive) return
    this.reconnecting = true
    const overlay = this.q('.reconnect-overlay')
    const status = this.q('.reconnect-status')
    const bar = this.q<HTMLElement>('.reconnect-bar i')
    overlay.classList.add('is-active')
    status.textContent = this.i18n.t('hud.reconnectStep1')
    bar.style.transform = 'scaleX(0.32)'

    window.setTimeout(() => {
      status.textContent = this.i18n.t('hud.reconnectStep2', { moves })
      bar.style.transform = 'scaleX(0.76)'
    }, 650)

    window.setTimeout(() => {
      onRestored()
      status.textContent = this.i18n.t('hud.reconnectDone')
      bar.style.transform = 'scaleX(1)'
    }, 1350)

    window.setTimeout(() => {
      overlay.classList.remove('is-active')
      this.reconnecting = false
    }, 1900)
  }

  popup(text: string, at: { x: number; y: number }, kind: 'score' | 'skill' | 'warn'): void {
    const el = document.createElement('div')
    el.className = `popup popup-${kind}`
    el.textContent = text
    el.style.left = `${Math.max(48, Math.min(window.innerWidth - 48, at.x))}px`
    el.style.top = `${Math.max(80, Math.min(window.innerHeight - 110, at.y))}px`
    this.q('.popups').append(el)
    el.addEventListener('animationend', () => el.remove())
  }

  banner(text: string): void {
    const el = this.q('.banner')
    el.textContent = text
    el.classList.remove('show')
    void (el as HTMLElement).offsetWidth
    el.classList.add('show')
  }

  // ─── lobby ──────────────────────────────────────────────────────────────

  private renderLobbySelection(): void {
    for (const card of this.qa<HTMLButtonElement>('.ruleset-card')) {
      const active = card.dataset.ruleset === this.selectedRuleset
      card.classList.toggle('is-selected', active)
      card.setAttribute('aria-pressed', String(active))
    }
    for (const btn of this.qa<HTMLButtonElement>('[data-setting="matchMode"] button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === this.selectedMode))
    }
    for (const btn of this.qa<HTMLButtonElement>('[data-setting="botDifficulty"] button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === this.selectedDifficulty))
    }
    for (const btn of this.qa<HTMLButtonElement>('[data-setting="humanSide"] button')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.value) === this.selectedHumanSide))
    }
    this.q('.lobby-bot-options').classList.toggle('is-hidden', this.selectedMode !== 'vs_bot')
    this.q('.lobby-forbidden-row').classList.toggle('is-hidden', this.selectedRuleset !== 'classic_skill')
    const forbBtn = this.q<HTMLButtonElement>('[data-lobby-toggle="forbiddenMoves"]')
    forbBtn.setAttribute('aria-pressed', String(this.selectedForbiddenMoves))
    forbBtn.querySelector('span')!.textContent = this.i18n.t(
      this.selectedForbiddenMoves ? 'settings.on' : 'settings.off',
    )
    this.renderThemePills()
    this.q('.lobby-room-card').classList.toggle('is-highlighted', this.selectedMode === 'online_room')
    const nickInput = this.root.querySelector<HTMLInputElement>('.lobby-nick-input')
    if (nickInput && !nickInput.value) {
      const savedName = this.authView.userName || (this.save.data.playerName === 'PLAYER' ? '' : this.save.data.playerName)
      if (savedName) nickInput.value = savedName
    }
    const startSpan = this.root.querySelector<HTMLElement>('[data-action="start-lobby-match"] span')
    if (startSpan) {
      startSpan.textContent = this.i18n.t(this.selectedMode === 'online_room' ? 'lobby.startOnline' : 'lobby.start')
    }
    this.renderLanBadges()
    this.renderLobbyRoomControls()
  }

  private renderThemePills(): void {
    const sel = this.save.data.boardTheme
    for (const pill of this.qa<HTMLButtonElement>('[data-theme]')) {
      const active = pill.dataset.theme === sel
      pill.classList.toggle('is-selected', active)
      pill.setAttribute('aria-pressed', String(active))
    }
    for (const btn of this.qa<HTMLButtonElement>('.theme-pill-custom')) {
      const active = sel === 'custom'
      btn.classList.toggle('is-selected', active)
      btn.setAttribute('aria-pressed', String(active))
    }
  }

  private openBoardStudio(): void {
    const currentCustom = this.save.data.customBoard
    const def = defaultCustomBoard()
    const untouched =
      !this.actions.getCustomBoardImage() &&
      currentCustom.boardColor === def.boardColor &&
      currentCustom.gridColor === def.gridColor &&
      currentCustom.frameColor === def.frameColor &&
      currentCustom.blackStoneColor === def.blackStoneColor &&
      currentCustom.whiteStoneColor === def.whiteStoneColor &&
      currentCustom.pattern === def.pattern &&
      currentCustom.stoneFinish === def.stoneFinish
    if (untouched && this.save.data.boardTheme !== 'custom') {
      const active = resolveEffectiveBoardTheme(
        this.save.data.boardTheme,
        this.selectedRuleset,
        currentCustom,
        null,
      )
      if (active.id !== currentCustom.baseTheme) {
        this.save.update({ customBoard: { ...currentCustom, baseTheme: active.id } })
      }
    }
    this.studioImageNote = null
    this.push('board-studio')
    this.actions.previewBoardTheme(
      'custom',
      this.save.data.customBoard,
      this.actions.getCustomBoardImage(),
      this.selectedRuleset,
    )
  }

  private updateCustomBoard(patch: Partial<CustomBoardConfig>, immediate = false): void {
    const next: CustomBoardConfig = { ...this.save.data.customBoard, ...patch }
    this.save.update({ customBoard: next })
    this.renderBoardStudio()
    clearTimeout(this.studioPreviewTimer)
    const applyNow = () => {
      this.actions.previewBoardTheme('custom', next, this.actions.getCustomBoardImage(), this.selectedRuleset)
    }
    if (immediate) applyNow()
    else this.studioPreviewTimer = window.setTimeout(applyNow, 65)
  }

  private renderBoardStudio(): void {
    const c = this.save.data.customBoard
    for (const b of this.qa<HTMLButtonElement>('[data-studio="baseTheme"] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === c.baseTheme))
    }
    for (const b of this.qa<HTMLButtonElement>('[data-studio="pattern"] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === c.pattern))
    }
    for (const b of this.qa<HTMLButtonElement>('[data-studio="stoneFinish"] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === c.stoneFinish))
    }
    for (const key of ['boardColor', 'gridColor', 'frameColor', 'blackStoneColor', 'whiteStoneColor'] as const) {
      const input = this.q<HTMLInputElement>(`input[name="studio_${key}"]`)
      if (input.value.toLowerCase() !== c[key].toLowerCase()) input.value = c[key]
    }
    const veil = this.q<HTMLInputElement>('input[name="studio_imageVeilAlpha"]')
    veil.value = String(c.imageVeilAlpha)
    veil.style.setProperty('--fill', `${(c.imageVeilAlpha / 0.7) * 100}%`)
    this.q('.studio-veil-val').textContent = `${Math.round(c.imageVeilAlpha * 100)}%`

    const lowContrast = isStoneContrastLow(c.blackStoneColor, c.whiteStoneColor)
    this.q('.studio-contrast-warn').classList.toggle('is-hidden', !lowContrast)

    const hasImg = Boolean(this.actions.getCustomBoardImage())
    this.q('.studio-image-clear').classList.toggle('is-hidden', !hasImg)
    this.q('.studio-veil-row').classList.toggle('is-hidden', !hasImg)
    const statusEl = this.q('.studio-image-status')
    if (this.studioImageNote) {
      statusEl.textContent = this.studioImageNote
    } else {
      statusEl.textContent = this.i18n.t(hasImg ? 'studio.imageLoaded' : 'studio.imageEmpty')
    }
  }

  // ─── results ────────────────────────────────────────────────────────────

  showResults(match: MatchState): void {
    this.lastMatch = match
    this.savedRank = -1
    const won = match.phase === 'won'
    const el = this.q('[data-screen="results"]')
    el.classList.toggle('is-won', won)

    const titleKey = !won
      ? 'results.draw'
      : match.endedBy === 'surrender'
        ? match.winner === 1
          ? 'results.wonBlackSurrender'
          : 'results.wonWhiteSurrender'
        : match.winner === 1
          ? 'results.wonBlack'
          : 'results.wonWhite'
    this.q('.results-title').setAttribute('data-i18n', titleKey)

    const n = matchStars(match)
    for (const [i, s] of this.qa('.results-stars .star').entries()) {
      s.classList.toggle('is-on', i < n)
      ;(s as HTMLElement).style.animationDelay = `${0.25 + i * 0.2}s`
    }

    const fmt = (v: number) => v.toLocaleString(this.i18n.locale)
    const ruleset = RULESETS[match.ruleset]
    const totalSkills = match.skillsUsed[1] + match.skillsUsed[2]
    const modeSuffix =
      match.matchMode === 'vs_bot'
        ? `${this.i18n.t('lobby.mode.vs_bot')}（${this.i18n.t(`lobby.difficulty.${match.botDifficulty}`)}）`
        : match.matchMode === 'online_room'
          ? `${this.i18n.t('lobby.mode.online_room')}${this.roomSnapshot ? ` · 房间 ${this.roomSnapshot.code}（第 ${this.roomSnapshot.round} 局）` : ''}`
          : this.i18n.t('lobby.mode.local_2p')
    this.q('.r-ruleset').textContent = `${ruleset.name} · ${modeSuffix}`
    this.q('.r-moves').textContent = `${match.moveCount} 手`
    this.q('.r-skills').textContent = `${totalSkills} 次`
    this.q('.r-time').textContent = formatClock(match.elapsed)
    this.q('.r-total').textContent = fmt(match.score)

    const best = this.save.data.leaderboard[0]?.score ?? 0
    const eligibleScore = match.matchMode !== 'online_room' && !match.unranked && match.score > 0
    this.q('.results-best').classList.toggle('is-active', eligibleScore && match.score > best)
    this.q('.results-unranked').classList.toggle('is-hidden', !match.unranked)

    const form = this.q('.results-save')
    const qualifies = eligibleScore && insertScore(this.save.data.leaderboard, this.entry(match)).rank >= 0
    form.classList.toggle('is-hidden', !qualifies)
    form.classList.remove('is-saved')
    const defaultName = this.authView.userName || (this.save.data.playerName === 'PLAYER' ? '棋手' : this.save.data.playerName)
    this.q<HTMLInputElement>('.results-name').value = defaultName
    this.q('.results-rank').textContent = ''
    this.renderOnlineSubmitRow()
    this.translate()
    this.renderResultsRematchControls()
    this.show('results')
  }

  private renderResultsRematchControls(): void {
    const retryBtn = this.root.querySelector<HTMLButtonElement>('[data-screen="results"] [data-action="restart"]')
    const retrySpan = retryBtn?.querySelector('span')
    const switchBtn = this.root.querySelector<HTMLButtonElement>('[data-screen="results"] [data-action="switch-ruleset"]')
    const quitSpan = this.root.querySelector('[data-screen="results"] [data-action="quit"] span')
    if (!retryBtn || !retrySpan || !switchBtn || !quitSpan) return

    const room = this.lastMatch?.matchMode === 'online_room' ? this.roomSnapshot : null
    switchBtn.classList.toggle('is-hidden', Boolean(room))
    quitSpan.textContent = this.i18n.t(room ? 'results.leaveRoom' : 'results.title')
    if (!room) {
      retryBtn.disabled = false
      retryBtn.classList.remove('is-rematch-invited')
      retrySpan.textContent = this.i18n.t('results.retry')
      return
    }

    const myId = room.you.playerId
    const oppId: PlayerId = myId === 1 ? 2 : 1
    const mySeat = room.players[myId]
    const oppSeat = room.players[oppId]

    if (!oppSeat) {
      retryBtn.disabled = true
      retryBtn.classList.remove('is-rematch-invited')
      retrySpan.textContent = this.i18n.t('results.rematchPeerLeft')
    } else if (mySeat?.rematchRequested) {
      retryBtn.disabled = true
      retryBtn.classList.remove('is-rematch-invited')
      retrySpan.textContent = this.i18n.t('results.rematchWaiting')
    } else if (oppSeat.rematchRequested) {
      retryBtn.disabled = this.roomConnection !== 'connected'
      retryBtn.classList.add('is-rematch-invited')
      retrySpan.textContent = this.i18n.t('results.rematchAccept')
    } else {
      retryBtn.disabled = this.roomConnection !== 'connected'
      retryBtn.classList.remove('is-rematch-invited')
      retrySpan.textContent = this.i18n.t('results.rematch')
    }
  }

  private renderOnlineSubmitRow(): void {
    const row = this.q('.results-online')
    const text = this.q('.results-online-text')
    const retryBtn = this.q('.results-online-retry')
    const v = this.onlineSubmit
    if (v.state === 'hidden') {
      row.classList.add('is-hidden')
      return
    }
    row.classList.remove('is-hidden')
    retryBtn.classList.toggle('is-hidden', !(v.state === 'failed' && v.canRetry))
    if (v.state === 'submitting') text.textContent = this.i18n.t('results.onlineSubmitting')
    else if (v.state === 'saved') {
      text.textContent = v.rank
        ? this.i18n.t('results.onlineSaved', { rank: v.rank })
        : '已同步至 Manus 在线榜单'
    } else if (v.state === 'local') text.textContent = this.i18n.t('results.onlineLocal')
    else if (v.state === 'need_login') text.textContent = this.i18n.t('results.onlineNeedLogin')
    else text.textContent = this.i18n.t('results.onlineFailed', { err: v.error })
  }

  private entry(match: MatchState) {
    const fallback = this.save.data.playerName === 'PLAYER' ? '棋手' : this.save.data.playerName
    return {
      name: this.q<HTMLInputElement>('.results-name')?.value.trim().slice(0, 16) || fallback,
      score: match.score,
      seconds: Math.round(match.elapsed),
      at: Date.now(),
    }
  }

  private saveScore(): void {
    if (!this.lastMatch || this.lastMatch.matchMode === 'online_room' || this.lastMatch.unranked || this.savedRank >= 0) return
    const entry = this.entry(this.lastMatch)
    const { board, rank } = insertScore(this.save.data.leaderboard, entry)
    this.save.update({ leaderboard: board, playerName: entry.name })
    this.savedRank = rank
    this.q('.results-save').classList.add('is-saved')
    this.q('.results-rank').textContent = rank >= 0 ? this.i18n.t('results.rank', { rank: rank + 1 }) : ''
    this.audio.play('ui')
  }

  // ─── leaderboard ────────────────────────────────────────────────────────

  private renderLeaderboard(): void {
    for (const btn of this.qa<HTMLButtonElement>('[data-setting="lbTab"] button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === this.leaderboardTab))
    }
    const headTime = this.q('.board-head-time')
    const list = this.q('.board')
    const onlineBar = this.q('.board-online-cta')

    if (this.leaderboardTab === 'local') {
      headTime.classList.remove('is-hidden')
      onlineBar.classList.add('is-hidden')
      const board = this.save.data.leaderboard
      if (board.length === 0) {
        list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.empty')}</li>`
        return
      }
      list.innerHTML = board
        .map(
          (e, i) =>
            `<li class="${i === this.savedRank ? 'is-me' : ''}"><b>${i + 1}</b><span class="board-name"></span><span>${formatClock(e.seconds)}</span><em>${e.score.toLocaleString(this.i18n.locale)}</em></li>`,
        )
        .join('')
      list.querySelectorAll('.board-name').forEach((el, i) => (el.textContent = board[i].name))
      return
    }

    // Online tab
    headTime.classList.add('is-hidden')
    const v = this.onlineBoard
    onlineBar.classList.toggle('is-hidden', this.authView.status === 'authenticated')
    if (v.state === 'loading' || v.state === 'idle') {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.onlineLoading')}</li>`
      return
    }
    if (v.state === 'offline') {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.onlineOffline')}</li>`
      return
    }
    if (v.state === 'need_login') {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.onlineNeedLogin')}</li>`
      return
    }
    if (v.state === 'error') {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.onlineOffline')}</li>`
      return
    }
    if (v.entries.length === 0) {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.onlineEmpty')}</li>`
      return
    }
    list.innerHTML = v.entries
      .map(
        e =>
          `<li class="board-online-row"><b>${e.rank}</b><span class="board-name"></span><em>${e.score.toLocaleString(this.i18n.locale)}</em></li>`,
      )
      .join('')
    list.querySelectorAll('.board-name').forEach((el, i) => (el.textContent = v.entries[i].displayName))
  }

  private renderBest(): void {
    const best = this.save.data.leaderboard[0]?.score ?? 0
    const el = this.q('.title-best')
    el.classList.toggle('is-hidden', best <= 0)
    el.textContent = this.i18n.t('menu.best', { score: best.toLocaleString(this.i18n.locale) })
  }

  // ─── settings ───────────────────────────────────────────────────────────

  refreshSettings(): void {
    const d = this.save.data
    this.q<HTMLInputElement>('[name="musicVolume"]').value = String(d.musicVolume)
    this.q<HTMLInputElement>('[name="sfxVolume"]').value = String(d.sfxVolume)
    this.q<HTMLInputElement>('[name="sensitivity"]').value = String(d.sensitivity)
    for (const t of this.qa<HTMLButtonElement>('.toggle[data-setting]')) {
      const on = d[t.dataset.setting as 'muted' | 'invertY' | 'reducedMotion'] === true
      t.setAttribute('aria-pressed', String(on))
      t.querySelector('span')!.setAttribute('data-i18n', on ? 'settings.on' : 'settings.off')
    }
    for (const b of this.qa<HTMLButtonElement>('[data-setting="quality"] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === d.quality))
    }
    this.renderThemePills()
    for (const r of this.qa<HTMLInputElement>('input[type="range"]')) {
      r.style.setProperty('--fill', `${((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100}%`)
    }
    for (const btn of this.qa<HTMLButtonElement>('[data-action="toggle-mute"]')) {
      btn.innerHTML = d.muted ? ICON.soundOff : ICON.soundOn
      btn.classList.toggle('is-muted', d.muted)
      btn.setAttribute('aria-pressed', String(d.muted))
      btn.setAttribute('aria-label', this.i18n.t(d.muted ? 'hud.audioOff' : 'hud.audioOn'))
      btn.title = this.i18n.t(d.muted ? 'hud.audioOff' : 'hud.audioOn')
    }
    this.translate()
  }

  // ─── events ─────────────────────────────────────────────────────────────

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-action], [data-theme], [data-studio-preset], [data-lobby-toggle], .toggle, .seg button, .ruleset-card',
    )
    if (this.surrenderConfirmArmed && target?.dataset.action !== 'surrender-step') {
      this.resetSurrenderConfirm()
    }
    if (!target) return
    this.audio.unlock()

    if (target.matches('.ruleset-card')) {
      this.selectedRuleset = target.dataset.ruleset as RulesetId
      this.renderLobbySelection()
      this.actions.previewBoardTheme(
        this.save.data.boardTheme,
        this.save.data.customBoard,
        this.actions.getCustomBoardImage(),
        this.selectedRuleset,
      )
      this.audio.play('ui')
      return
    }
    if (target.dataset.theme) {
      const nextTheme = target.dataset.theme as BoardThemeSelection
      this.actions.settings({ boardTheme: nextTheme })
      this.renderThemePills()
      this.audio.play('ui')
      return
    }
    if (target.dataset.studioPreset) {
      const preset = CUSTOM_QUICK_PRESETS.find(p => p.id === target.dataset.studioPreset)
      if (preset) this.updateCustomBoard(preset.patch, true)
      this.audio.play('ui')
      return
    }
    if (target.dataset.lobbyToggle === 'forbiddenMoves') {
      this.selectedForbiddenMoves = !this.selectedForbiddenMoves
      this.renderLobbySelection()
      this.audio.play('ui')
      return
    }
    if (target.matches('.toggle')) {
      const key = target.dataset.setting as 'muted' | 'invertY' | 'reducedMotion'
      this.actions.settings({ [key]: !this.save.data[key] })
      this.refreshSettings()
      this.audio.play('ui')
      return
    }
    if (target.matches('.seg button')) {
      const key = target.parentElement!.dataset.setting
      const studioKey = target.parentElement!.dataset.studio
      if (studioKey === 'baseTheme') {
        this.updateCustomBoard({ baseTheme: target.dataset.value as BoardThemePresetId }, true)
        this.audio.play('ui')
        return
      }
      if (studioKey === 'pattern') {
        this.updateCustomBoard({ pattern: target.dataset.value as CustomSurfacePattern }, true)
        this.audio.play('ui')
        return
      }
      if (studioKey === 'stoneFinish') {
        this.updateCustomBoard({ stoneFinish: target.dataset.value as StoneFinish }, true)
        this.audio.play('ui')
        return
      }
      if (key === 'quality') {
        this.actions.settings({ quality: target.dataset.value as Quality })
        this.refreshSettings()
      } else if (key === 'matchMode') {
        this.selectedMode = target.dataset.value as MatchMode
        this.renderLobbySelection()
      } else if (key === 'botDifficulty') {
        this.selectedDifficulty = target.dataset.value as BotDifficulty
        this.renderLobbySelection()
      } else if (key === 'humanSide') {
        this.selectedHumanSide = (Number(target.dataset.value) === 2 ? 2 : 1) as PlayerId
        this.renderLobbySelection()
      } else if (key === 'lbTab') {
        this.leaderboardTab = target.dataset.value as 'local' | 'online'
        this.renderLeaderboard()
        if (this.leaderboardTab === 'online') this.actions.loadOnlineLeaderboard()
      }
      this.audio.play('ui')
      return
    }

    const action = target.dataset.action
    switch (action) {
      case 'open-lobby':
        this.audio.play('ui')
        this.push('lobby')
        break
      case 'quick-play':
        this.audio.play('ui')
        this.actions.startMatch(this.selectedRuleset, 'vs_bot', {
          botDifficulty: this.selectedDifficulty,
          humanSide: this.selectedHumanSide,
          forbiddenMoves: this.selectedRuleset === 'classic_skill' ? this.selectedForbiddenMoves : false,
        })
        break
      case 'start-lobby-match':
        this.audio.play('ui')
        if (this.selectedMode === 'online_room') {
          const code = normalizeRoomCodeInput(this.root.querySelector<HTMLInputElement>('.lobby-join-input')?.value ?? '')
          if (code) {
            this.actions.joinOnlineRoom(code, this.readRoomNickname())
          } else {
            this.actions.createOnlineRoom(
              this.selectedRuleset,
              this.selectedRuleset === 'classic_skill' ? this.selectedForbiddenMoves : false,
              this.readRoomNickname(),
            )
          }
          break
        }
        this.actions.startMatch(this.selectedRuleset, this.selectedMode, {
          botDifficulty: this.selectedDifficulty,
          humanSide: this.selectedHumanSide,
          forbiddenMoves: this.selectedRuleset === 'classic_skill' ? this.selectedForbiddenMoves : false,
        })
        break
      case 'create-room':
        this.audio.play('ui')
        this.actions.createOnlineRoom(
          this.selectedRuleset,
          this.selectedRuleset === 'classic_skill' ? this.selectedForbiddenMoves : false,
          this.readRoomNickname(),
        )
        break
      case 'join-room': {
        this.audio.play('ui')
        const code = normalizeRoomCodeInput(this.root.querySelector<HTMLInputElement>('.lobby-join-input')?.value ?? '')
        this.actions.joinOnlineRoom(code, this.readRoomNickname())
        break
      }
      case 'copy-room-link':
        if (this.roomSnapshot) {
          void copyTextToClipboard(buildInviteUrl(this.roomSnapshot.code)).then(ok => {
            this.audio.play(ok ? 'ui' : 'error')
            this.banner(ok ? `${this.i18n.t('hud.roomCopied')} · 邀请链接` : '复制失败，请手动复制房间号')
          })
        }
        break
      case 'copy-room-code':
        if (this.roomSnapshot) {
          void copyTextToClipboard(this.roomSnapshot.code).then(ok => {
            this.audio.play(ok ? 'ui' : 'error')
            this.banner(ok ? `${this.i18n.t('hud.roomCopied')} · 房间号 ${this.roomSnapshot!.code}` : '复制失败')
          })
        }
        break
      case 'copy-room-lan':
        if (this.roomSnapshot && this.lanInfo.urls[0]) {
          void copyTextToClipboard(buildInviteUrl(this.roomSnapshot.code, this.lanInfo.urls[0])).then(ok => {
            this.audio.play(ok ? 'ui' : 'error')
            this.banner(ok ? `${this.i18n.t('hud.roomCopied')} · 局域网链接` : '复制失败')
          })
        }
        break
      case 'leave-room':
        this.audio.play('ui')
        this.actions.leaveOnlineRoom()
        break
      case 'resume-snapshot': {
        if (this.resumeKind === 'room') {
          this.audio.play('ui')
          this.actions.resumeOnlineRoom()
          break
        }
        const snap = loadActiveMatch()
        if (snap) this.actions.resumeSnapshot(snap)
        else this.refreshResumeBanner()
        break
      }
      case 'discard-snapshot':
        if (this.resumeKind === 'room') clearRoomSession()
        else clearActiveMatch()
        this.refreshResumeBanner()
        this.audio.play('ui')
        break
      case 'resume':
        this.actions.resume()
        break
      case 'restart':
        if (this.roomSnapshot) this.actions.requestOnlineRematch()
        else this.actions.restart()
        break
      case 'switch-ruleset':
        if (this.roomSnapshot) {
          this.audio.play('ui')
          this.actions.leaveOnlineRoom()
          this.push('lobby')
          break
        }
        this.actions.quit()
        this.push('lobby')
        break
      case 'quit':
        this.audio.play('ui')
        if (this.roomSnapshot) {
          this.actions.leaveOnlineRoom()
          break
        }
        this.actions.quit()
        break
      case 'settings':
        this.audio.play('ui')
        this.push('settings')
        break
      case 'open-board-studio':
        this.audio.play('ui')
        this.openBoardStudio()
        break
      case 'apply-board-studio':
        this.audio.play('ui')
        this.actions.settings({ boardTheme: 'custom' })
        this.renderThemePills()
        this.back()
        break
      case 'reset-board-studio':
        this.audio.play('ui')
        this.studioImageNote = null
        this.actions.setCustomBoardImage(null)
        this.updateCustomBoard(defaultCustomBoard(), true)
        break
      case 'upload-board-image':
        this.q<HTMLInputElement>('.studio-file').click()
        break
      case 'clear-board-image':
        this.audio.play('ui')
        this.studioImageNote = null
        this.actions.setCustomBoardImage(null)
        this.renderBoardStudio()
        break
      case 'leaderboard':
        this.audio.play('ui')
        this.push('leaderboard')
        break
      case 'back':
        this.audio.play('ui')
        this.back()
        break
      case 'save-score':
        this.saveScore()
        break
      case 'pause':
        window.dispatchEvent(new CustomEvent('game:pause'))
        break
      case 'skill':
        if (target.dataset.skill) this.actions.selectSkill(target.dataset.skill)
        break
      case 'cancel-skill':
        this.actions.cancelSkill()
        break
      case 'undo':
        this.actions.undo()
        break
      case 'surrender-step':
        this.armOrExecuteSurrender()
        break
      case 'pause-surrender':
        this.audio.play('ui')
        this.actions.surrender()
        break
      case 'toggle-battle-log':
        this.audio.play('ui')
        this.setBattleLogOpen(!this.battleLogOpen)
        break
      case 'close-battle-log':
        this.audio.play('ui')
        this.setBattleLogOpen(false)
        break
      case 'cycle-camera':
        this.actions.cycleCamera()
        break
      case 'toggle-mute': {
        const nextMuted = !this.save.data.muted
        this.actions.settings({ muted: nextMuted })
        this.refreshSettings()
        if (!nextMuted) this.audio.play('place_white')
        break
      }
      case 'toggle-voice-popover':
        this.audio.play('ui')
        this.setVoicePopover(!this.voicePopoverOpen)
        break
      case 'close-voice-popover':
        this.audio.play('ui')
        this.setVoicePopover(false)
        this.releasePushToTalk()
        this.actions.voiceStopMic()
        break
      case 'voice-mic-toggle':
        this.actions.voiceToggleMic()
        break
      case 'voice-chip':
        if (target.dataset.utterance) this.submitVoiceUtterance(target.dataset.utterance)
        break
      case 'room-status':
        this.banner(target.getAttribute('aria-label') ?? '')
        break
      case 'simulate-disconnect':
        this.actions.simulateDisconnect()
        break
      case 'auth-login':
        this.actions.authLogin()
        break
      case 'auth-logout':
        this.actions.authLogout()
        break
      case 'retry-online-submit':
        this.actions.retryOnlineSubmit()
        break
      case 'boot-retry':
        this.actions.retryBoot()
        break
    }
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement
    if (el.type === 'color' && el.name.startsWith('studio_')) {
      const field = el.name.slice('studio_'.length) as
        | 'boardColor'
        | 'gridColor'
        | 'frameColor'
        | 'blackStoneColor'
        | 'whiteStoneColor'
      this.updateCustomBoard({ [field]: el.value }, false)
      return
    }
    if (el.type !== 'range') return
    if (el.name === 'studio_imageVeilAlpha') {
      const alpha = Number(el.value)
      el.style.setProperty('--fill', `${(alpha / 0.7) * 100}%`)
      this.updateCustomBoard({ imageVeilAlpha: alpha }, false)
      return
    }
    el.style.setProperty('--fill', `${((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100}%`)
    this.actions.settings({ [el.name]: Number(el.value) } as Partial<SaveData>)
    if (el.name === 'sfxVolume') {
      const now = performance.now()
      if (now - this.lastSfxPreviewAt > 140) {
        this.lastSfxPreviewAt = now
        this.audio.play('place_black')
      }
    }
  }

  private async onChange(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement
    if (!el.classList.contains('studio-file')) return
    const file = el.files?.[0]
    el.value = ''
    if (!file) return
    const res = await cropAndCompressBoardImage(file)
    if (!res.ok) {
      this.studioImageNote = res.error
      this.audio.play('error')
      this.renderBoardStudio()
      return
    }
    const saved = this.actions.setCustomBoardImage(res.dataUrl)
    this.studioImageNote = saved.saved ? null : this.i18n.t('studio.imageSessionOnly')
    this.audio.play('ui')
    this.renderBoardStudio()
  }

  private onSubmit(e: Event): void {
    const form = e.target as HTMLElement
    if (form.matches('.lobby-join-form')) {
      e.preventDefault()
      const code = normalizeRoomCodeInput(this.root.querySelector<HTMLInputElement>('.lobby-join-input')?.value ?? '')
      this.actions.joinOnlineRoom(code, this.readRoomNickname())
      return
    }
    if (!form.matches('.voice-form')) return
    e.preventDefault()
    const input = this.q<HTMLInputElement>('.voice-input')
    const text = input.value.trim()
    if (!text) return
    input.value = ''
    this.submitVoiceUtterance(text)
  }

  private onKey(e: KeyboardEvent): void {
    if (this.screen === 'boot') return
    const typing = (e.target as HTMLElement).matches?.('input[type="text"], input:not([type]), textarea')
    if (this.screen === 'hud') {
      if (e.code === 'Escape' && this.voicePopoverOpen) {
        e.preventDefault()
        this.input.consume('pause')
        this.setVoicePopover(false)
        this.releasePushToTalk()
        this.actions.voiceStopMic()
        return
      }
      if (e.code === 'Escape' && this.battleLogOpen) {
        e.preventDefault()
        this.input.consume('pause')
        this.setBattleLogOpen(false)
        return
      }
      if (e.code === 'Escape' && this.surrenderConfirmArmed) {
        e.preventDefault()
        this.input.consume('pause')
        this.resetSurrenderConfirm()
        return
      }
      if (
        e.code === 'KeyV' &&
        !e.repeat &&
        !typing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault()
        this.audio.unlock()
        this.setVoicePopover(true)
        if (this.voiceStatus !== 'unavailable') {
          this.pushToTalkActive = true
          this.actions.voiceStartMic()
        }
      }
      return
    }
    if ((e.code === 'Escape' || (e.code === 'Backspace' && !typing)) && this.screen !== 'title') {
      if (this.screen !== 'pause' && this.screen !== 'results') {
        e.preventDefault()
        this.input.consume('pause')
        this.back()
      }
      return
    }
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      this.moveFocus(e.code === 'ArrowDown' ? 1 : -1)
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.code === 'KeyV' && this.pushToTalkActive) {
      this.releasePushToTalk()
    }
  }

  /** Per-frame gamepad menu navigation (kept compatible with tests/ui-input.test.ts). */
  frame(frameSeconds: number): void {
    if (this.input.method !== this.lastMethod) {
      this.lastMethod = this.input.method
      this.renderPrompts()
    }
    if (this.screen === 'hud' || this.screen === 'boot') return
    if (this.input.method !== 'gamepad') {
      this.input.consume('confirm')
      this.input.consume('back')
      return
    }
    const y = this.input.move.y
    const x = this.input.move.x
    this.navRepeat = Math.max(0, this.navRepeat - frameSeconds)
    const active = document.activeElement as HTMLElement | null
    if (Math.abs(y) > 0.6 && this.navRepeat <= 0) {
      this.moveFocus(y < 0 ? 1 : -1)
      this.navRepeat = 0.22
    } else if (Math.abs(x) > 0.6 && this.navRepeat <= 0 && active?.matches('input[type="range"]')) {
      const r = active as HTMLInputElement
      r.value = String(Number(r.value) + Math.sign(x) * Number(r.step || 0.1))
      r.dispatchEvent(new Event('input', { bubbles: true }))
      this.navRepeat = 0.12
    } else if (Math.abs(x) > 0.6 && this.navRepeat <= 0 && active?.parentElement?.matches('.seg')) {
      const sib = (Math.sign(x) > 0 ? active.nextElementSibling : active.previousElementSibling) as HTMLElement | null
      sib?.focus()
      this.navRepeat = 0.22
    } else if (Math.abs(y) < 0.3 && Math.abs(x) < 0.3) {
      this.navRepeat = 0
    }
    if (this.input.consume('confirm')) (document.activeElement as HTMLElement | null)?.click()
    if (this.input.consume('back') && this.screen !== 'title') this.back()
  }

  private navItems(): HTMLElement[] {
    const screen = this.q(`[data-screen="${this.screen}"]`)
    return [...screen.querySelectorAll<HTMLElement>('[data-nav]')].filter(el => el.offsetParent !== null && !el.closest('.is-hidden'))
  }

  private moveFocus(dir: 1 | -1): void {
    const items = this.navItems()
    if (items.length === 0) return
    const rows: HTMLElement[][] = []
    for (const el of items) {
      const seg = el.parentElement?.matches('.seg') ? el.parentElement : null
      const last = rows[rows.length - 1]
      if (seg && last && last[0].parentElement === seg) last.push(el)
      else rows.push([el])
    }
    const current = rows.findIndex(r => r.includes(document.activeElement as HTMLElement))
    const next = rows[(current + dir + rows.length) % rows.length]
    ;(next.find(el => el.getAttribute('aria-pressed') === 'true') ?? next[0]).focus()
  }

  // ─── helpers ────────────────────────────────────────────────────────────

  private translate(): void {
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = this.i18n.t(el.dataset.i18n!)
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n-label]')) el.setAttribute('aria-label', this.i18n.t(el.dataset.i18nLabel!))
    for (const el of this.root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = this.i18n.t(el.dataset.i18nPlaceholder!)
    this.renderPrompts()
    if (this.screen === 'title') {
      this.renderBest()
      this.refreshResumeBanner()
      this.renderAuthChip()
    }
    if (this.screen === 'leaderboard') this.renderLeaderboard()
    if (this.screen === 'pause') this.renderPauseRoomControls()
    if (this.screen === 'results') this.renderResultsRematchControls()
    this.hudCache.clear()
    document.title = this.i18n.t('game.title')
  }

  renderPrompts(): void {
    const g = this.input.method === 'gamepad' ? GLYPH.gamepad : GLYPH.keyboard
    const html =
      this.input.method === 'touch'
        ? ''
        : `<span>${g.select} ${this.i18n.t('prompt.select')}</span><span>${g.back} ${this.i18n.t('prompt.back')}</span><span class="prompt-orbit">${this.i18n.t('prompt.orbit')}</span>`
    for (const el of this.qa('.prompts')) el.innerHTML = html
  }

  private set(slot: string, html: string): boolean {
    if (this.hudCache.get(slot) === html) return false
    this.hudCache.set(slot, html)
    const node = this.root.querySelector<HTMLElement>(`[data-slot="${slot}"]`)
    if (node) node.innerHTML = html
    return true
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.root.querySelector<T>(sel)!
  }

  private qa<T extends HTMLElement = HTMLElement>(sel: string): T[] {
    return [...this.root.querySelectorAll<T>(sel)]
  }

  private template(): string {
    const range = (name: string, label: string, min: number, max: number, step: number) =>
      `<label class="row"><span data-i18n="${label}"></span><input data-nav type="range" name="${name}" min="${min}" max="${max}" step="${step}"></label>`
    const toggle = (setting: string, label: string) =>
      `<div class="row"><span data-i18n="${label}"></span><button data-nav class="toggle" data-setting="${setting}" aria-pressed="false" type="button"><i></i><span></span></button></div>`
    const rulesetCards = RULESET_LIST.map(
      r => `<button data-nav type="button" class="ruleset-card" data-ruleset="${r.id}" style="--card-accent:${r.accentHex}" aria-pressed="false">
        <div class="ruleset-head">
          <strong class="ruleset-name">${r.name}</strong>
          <span class="ruleset-tag">${r.tag}</span>
        </div>
        <div class="ruleset-sub">${r.subtitle}</div>
        <p class="ruleset-note">${r.prototypeNote}</p>
        <div class="ruleset-skills">${r.skills.map(s => `<span>${s.name}</span>`).join('')}</div>
      </button>`,
    ).join('')
    const presetThemePills = BOARD_THEME_LIST.map(
      t => `<button data-nav type="button" class="theme-pill" data-theme="${t.id}" aria-pressed="false">
        <i class="theme-swatch" style="--sw-a:${t.swatchA};--sw-b:${t.swatchB}"></i>
        <span data-i18n="theme.${t.id}"></span>
      </button>`,
    ).join('')
    const quickPalettesHtml = CUSTOM_QUICK_PRESETS.map(
      p => `<button type="button" class="studio-preset-btn" data-studio-preset="${p.id}">
        <i class="theme-swatch" style="--sw-a:${p.patch.boardColor};--sw-b:${p.patch.gridColor}"></i>
        <span>${p.name}</span>
      </button>`,
    ).join('')
    const studioColor = (field: string, labelKey: string) =>
      `<label class="studio-color-item"><input type="color" name="studio_${field}"><span data-i18n="${labelKey}"></span></label>`

    return /* html */ `
<section class="screen screen-boot is-active" data-screen="boot">
  <img class="boot-icon" src="./favicon.png" alt="万象技能五子棋" width="96" height="96" />
  <div class="boot-logo" data-i18n="game.title"></div>
  <div class="boot-bar"><i></i></div>
  <div class="boot-label" data-i18n="boot.loading"></div>
  <div class="boot-error is-hidden">
    <p class="boot-error-msg"></p>
    <button type="button" class="btn btn-primary btn-small" data-action="boot-retry"><span data-i18n="boot.retry"></span></button>
  </div>
</section>

<section class="screen screen-title" data-screen="title">
  <div class="title-vignette"></div>
  <div class="title-top-right">
    <button type="button" class="hud-icon-btn title-audio-btn" data-action="toggle-mute" aria-label="声音开关">${ICON.soundOn}</button>
    <button type="button" class="chip title-auth" data-action="auth-login">
      <span class="chip-icon">${ICON.user}</span>
      <span class="title-auth-label"></span>
    </button>
    <div class="chip title-best is-hidden"></div>
  </div>
  <div class="title-block">
    <div class="logo">
      <img class="logo-icon" src="./favicon.png" alt="" width="64" height="64" />
      <h1 class="logo-text" data-i18n="game.title"></h1>
    </div>
    <p class="tagline" data-i18n="game.tagline"></p>

    <div class="resume-banner is-hidden">
      <div class="resume-head">
        <span class="resume-dot"></span>
        <strong class="resume-title-text" data-i18n="menu.resumeTitle"></strong>
      </div>
      <div class="resume-meta"></div>
      <div class="resume-actions">
        <button data-nav type="button" class="btn btn-primary btn-small" data-action="resume-snapshot"><span class="resume-action-label" data-i18n="menu.resumeAction"></span></button>
        <button type="button" class="btn-ghost resume-discard-btn" data-action="discard-snapshot" data-i18n="menu.discardSnapshot"></button>
      </div>
    </div>

    <nav class="menu">
      <button data-nav type="button" class="btn btn-primary" data-action="open-lobby"><span data-i18n="menu.play"></span></button>
      <button data-nav type="button" class="btn" data-action="quick-play"><span data-i18n="menu.quickPlay"></span></button>
      <button data-nav type="button" class="btn" data-action="leaderboard"><span data-i18n="menu.leaderboard"></span></button>
      <button data-nav type="button" class="btn" data-action="settings"><span data-i18n="menu.settings"></span></button>
    </nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div><small data-i18n="credits.fonts"></small></footer>
</section>

<section class="screen screen-lobby screen-modal" data-screen="lobby">
  <div class="modal modal-lobby">
    <h2 class="modal-title" data-i18n="lobby.title"></h2>
    <div class="lobby-section">
      <h3 class="lobby-heading" data-i18n="lobby.rulesetHeading"></h3>
      <div class="ruleset-grid">${rulesetCards}</div>
    </div>
    <div class="lobby-section lobby-theme-section">
      <h3 class="lobby-heading" data-i18n="lobby.themeHeading"></h3>
      <div class="theme-strip">
        <button data-nav type="button" class="theme-pill" data-theme="auto" aria-pressed="false">
          <i class="theme-swatch theme-swatch-auto"></i>
          <span data-i18n="theme.auto"></span>
        </button>
        ${presetThemePills}
        <button data-nav type="button" class="theme-pill theme-pill-custom" data-action="open-board-studio" aria-pressed="false">
          <i class="theme-swatch theme-swatch-custom"></i>
          <span data-i18n="theme.customizeBtn"></span>
        </button>
      </div>
    </div>
    <div class="lobby-bottom-grid">
      <div class="lobby-section lobby-config-col">
        <h3 class="lobby-heading" data-i18n="lobby.modeHeading"></h3>
        <div class="seg seg-wide" data-setting="matchMode">
          <button data-nav type="button" data-value="vs_bot" data-i18n="lobby.mode.vs_bot"></button>
          <button data-nav type="button" data-value="local_2p" data-i18n="lobby.mode.local_2p"></button>
          <button data-nav type="button" data-value="online_room" data-i18n="lobby.mode.online_room"></button>
        </div>
        <div class="lobby-bot-options">
          <div class="lobby-mini-row">
            <span class="lobby-mini-label" data-i18n="lobby.difficultyHeading"></span>
            <div class="seg seg-compact" data-setting="botDifficulty">
              <button data-nav type="button" data-value="casual" data-i18n="lobby.difficulty.casual"></button>
              <button data-nav type="button" data-value="standard" data-i18n="lobby.difficulty.standard"></button>
              <button data-nav type="button" data-value="master" data-i18n="lobby.difficulty.master"></button>
            </div>
          </div>
          <div class="lobby-mini-row">
            <span class="lobby-mini-label" data-i18n="lobby.sideHeading"></span>
            <div class="seg seg-compact" data-setting="humanSide">
              <button data-nav type="button" data-value="1" data-i18n="lobby.side.black"></button>
              <button data-nav type="button" data-value="2" data-i18n="lobby.side.white"></button>
            </div>
          </div>
        </div>
        <div class="lobby-forbidden-row">
          <div class="lobby-forbidden-info">
            <span class="lobby-mini-label" data-i18n="lobby.forbiddenLabel"></span>
            <small data-i18n="lobby.forbiddenDesc"></small>
          </div>
          <button data-nav class="toggle toggle-compact" data-lobby-toggle="forbiddenMoves" aria-pressed="false" type="button"><i></i><span></span></button>
        </div>
      </div>
      <div class="lobby-room-card">
        <div class="lobby-room-head">
          <span class="lobby-room-title" data-i18n="lobby.roomHeading"></span>
        </div>
        <div class="lobby-room-pills">
          <span class="room-pill" data-i18n="lobby.roomLan"></span>
          <span class="room-pill" data-i18n="lobby.roomVoice"></span>
          <span class="room-pill room-pill-lan lobby-lan-pill is-hidden"></span>
        </div>
        <div class="lobby-room-controls">
          <div class="lobby-room-row">
            <input type="text" class="lobby-room-input lobby-nick-input" maxlength="16" autocomplete="off" spellcheck="false" data-i18n-placeholder="lobby.roomNickPlaceholder" />
            <button type="button" class="btn-room-create" data-action="create-room" data-i18n="lobby.roomCreate"></button>
          </div>
          <form class="lobby-join-form" autocomplete="off">
            <input type="text" class="lobby-room-input lobby-join-input" maxlength="10" autocomplete="off" spellcheck="false" data-i18n-placeholder="lobby.roomJoinPlaceholder" />
            <button type="submit" class="btn-room-join" data-action="join-room" data-i18n="lobby.roomJoin"></button>
          </form>
        </div>
        <p class="lobby-room-error is-hidden" aria-live="polite"></p>
        <p class="lobby-room-note" data-i18n="lobby.roomNote"></p>
      </div>
    </div>
    <nav class="menu menu-row">
      <button data-nav type="button" class="btn btn-primary" data-action="start-lobby-match"><span data-i18n="lobby.start"></span></button>
      <button data-nav type="button" class="btn" data-action="back"><span data-i18n="menu.back"></span></button>
    </nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-hud" data-screen="hud">
  <div class="popups"></div>
  <div class="hud-top-left">
    <div class="hud-turn-card" data-turn="1">
      <div class="hud-turn-head">
        <span class="stone-pip"></span>
        <strong class="hud-turn-label" data-slot="turnLabel"></strong>
        <span class="hud-moves" data-slot="moves"></span>
      </div>
      <div class="hud-turn-meta">
        <span class="hud-ruleset-tag" data-slot="rulesetTag"></span>
        <span class="hud-res-opp" data-slot="resOpp"></span>
      </div>
      <div class="hud-res-row">
        <span class="hud-res-cur" data-slot="resCur"></span>
        <div class="hud-res-bar"><i></i></div>
      </div>
    </div>
  </div>

  <div class="hud-top-center">
    <div class="hud-clock"><b data-slot="clock">1:00</b></div>
    <button type="button" class="hud-sync" data-action="simulate-disconnect" title="模拟断线重连恢复测试">
      <span class="hud-sync-icon">${ICON.wifi}</span>
      <span class="hud-sync-full" data-slot="syncText"></span>
      <span class="hud-sync-compact" data-slot="syncCompactText" aria-hidden="true"></span>
    </button>
  </div>

  <div class="hud-top-right">
    <button type="button" class="hud-icon-btn hud-voice-btn" data-action="toggle-voice-popover" data-i18n-label="voice.btnTitle" aria-expanded="false" title="语音技能口令（按住 V 键喊招）">${ICON.mic}</button>
    <button type="button" class="hud-icon-btn hud-audio-btn" data-action="toggle-mute" aria-label="声音开关">${ICON.soundOn}</button>
    <button type="button" class="hud-cam-btn" data-action="cycle-camera" aria-label="切换视角">
      <span class="hud-btn-icon">${ICON.camera}</span>
      <span class="hud-cam-label" data-slot="camLabel"></span>
    </button>
    <button type="button" class="hud-pause" data-action="pause" data-i18n-label="touch.pause">${ICON.pause}</button>
  </div>

  <aside class="voice-popover" aria-hidden="true">
    <div class="voice-pop-head">
      <div class="voice-pop-title-wrap">
        <strong class="voice-pop-title" data-i18n="voice.panelTitle"></strong>
        <span class="voice-pop-badge" data-i18n="voice.protocolBadge"></span>
      </div>
      <button type="button" class="voice-pop-close" data-action="close-voice-popover" aria-label="关闭">${ICON.close}</button>
    </div>
    <p class="voice-pop-hint" data-i18n="voice.panelHint"></p>
    <div class="voice-mic-row">
      <button type="button" class="voice-mic-btn" data-action="voice-mic-toggle" aria-pressed="false">
        <span class="voice-mic-icon">${ICON.mic}</span>
        <span class="voice-mic-label"></span>
      </button>
      <span class="voice-interim is-hidden"></span>
    </div>
    <p class="voice-status" data-status="idle"></p>
    <div class="voice-chips-wrap">
      <span class="voice-section-label" data-i18n="voice.quickHeading"></span>
      <div class="voice-chips"></div>
    </div>
    <form class="voice-form" autocomplete="off">
      <input type="text" class="voice-input" data-i18n-placeholder="voice.inputPlaceholder" maxlength="48" />
      <button type="submit" class="voice-send-btn" data-i18n="voice.send"></button>
    </form>
    <p class="voice-receipt is-hidden" aria-live="polite"></p>
  </aside>

  <div class="banner"></div>

  <div class="room-waiting-card" aria-hidden="true">
    <div class="room-waiting-head">
      <span class="resume-dot"></span>
      <strong data-i18n="hud.roomWaitingTitle"></strong>
    </div>
    <div class="room-waiting-code-row">
      <code class="room-waiting-code">------</code>
      <button type="button" class="btn-ghost" data-action="copy-room-code" data-i18n="hud.roomCopyCode"></button>
    </div>
    <p class="room-waiting-sub" data-i18n="hud.roomWaitingSub"></p>
    <div class="room-waiting-url"></div>
    <div class="room-waiting-actions">
      <button type="button" class="btn btn-primary btn-small" data-action="copy-room-link"><span data-i18n="hud.roomCopyLink"></span></button>
      <button type="button" class="btn-ghost room-waiting-lan-btn is-hidden" data-action="copy-room-lan" data-i18n="hud.roomCopyLan"></button>
      <button type="button" class="btn-ghost" data-action="leave-room" data-i18n="hud.roomLeave"></button>
    </div>
  </div>

  <aside class="battle-log-drawer" aria-hidden="true">
    <div class="battle-log-head">
      <strong data-i18n="hud.logTitle"></strong>
      <button type="button" class="voice-pop-close" data-action="close-battle-log" aria-label="关闭">${ICON.close}</button>
    </div>
    <ol class="battle-log-list"></ol>
  </aside>

  <div class="hud-bottom">
    <div class="hud-target-bar">
      <span class="hud-target-text" data-slot="targetText"></span>
      <button type="button" class="hud-cancel-btn" data-action="cancel-skill" data-i18n="hud.cancelTarget"></button>
    </div>
    <div class="hud-action-strip">
      <span class="hud-meta-pill hud-deck-pill is-hidden" data-slot="deckPill"></span>
      <span class="hud-meta-pill hud-forbidden-pill is-hidden" data-i18n="hud.forbiddenPill"></span>
      <span class="hud-meta-pill hud-oneskill-pill is-hidden" data-i18n="hud.oneSkillDone"></span>
      <div class="hud-strip-actions">
        <button type="button" class="hud-strip-btn hud-undo-btn" data-action="undo" data-i18n="hud.undo"></button>
        <button type="button" class="hud-strip-btn hud-log-btn" data-action="toggle-battle-log" aria-expanded="false">
          <span data-i18n="hud.log"></span>
          <i class="hud-log-count" data-slot="logCount"></i>
        </button>
        <button type="button" class="hud-strip-btn hud-surrender-btn" data-action="surrender-step" data-i18n="hud.surrender"></button>
      </div>
    </div>
    <div class="hud-skill-dock"></div>
  </div>

  <div class="reconnect-overlay" aria-live="polite">
    <div class="reconnect-card">
      <div class="reconnect-spinner"></div>
      <h3 data-i18n="hud.reconnectTitle"></h3>
      <p class="reconnect-status"></p>
      <div class="reconnect-bar"><i></i></div>
    </div>
  </div>
</section>

<section class="screen screen-pause screen-modal" data-screen="pause">
  <div class="modal">
    <h2 class="modal-title" data-i18n="pause.title"></h2>
    <nav class="menu">
      <button data-nav type="button" class="btn btn-primary" data-action="resume"><span data-i18n="menu.continue"></span></button>
      <button data-nav type="button" class="btn" data-action="pause-surrender"><span data-i18n="pause.surrender"></span></button>
      <button data-nav type="button" class="btn" data-action="simulate-disconnect"><span data-i18n="pause.simulateDisconnect"></span></button>
      <button data-nav type="button" class="btn" data-action="restart"><span data-i18n="menu.restart"></span></button>
      <button data-nav type="button" class="btn" data-action="switch-ruleset"><span data-i18n="menu.switchRuleset"></span></button>
      <button data-nav type="button" class="btn" data-action="settings"><span data-i18n="menu.settings"></span></button>
      <button data-nav type="button" class="btn" data-action="quit"><span data-i18n="menu.quit"></span></button>
    </nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-settings screen-modal" data-screen="settings">
  <div class="modal modal-wide">
    <h2 class="modal-title" data-i18n="settings.title"></h2>
    <div class="settings-grid">
      <fieldset><legend data-i18n="settings.audio"></legend>
        ${range('musicVolume', 'settings.music', 0, 1, 0.05)}
        ${range('sfxVolume', 'settings.sfx', 0, 1, 0.05)}
        ${toggle('muted', 'settings.mute')}
      </fieldset>
      <fieldset><legend data-i18n="settings.controls"></legend>
        ${range('sensitivity', 'settings.sensitivity', 0.2, 3, 0.1)}
        ${toggle('invertY', 'settings.invertY')}
      </fieldset>
      <fieldset><legend data-i18n="settings.display"></legend>
        <div class="row"><span data-i18n="settings.quality"></span><div class="seg" data-setting="quality">
          <button data-nav type="button" data-value="low" data-i18n="settings.quality.low"></button><button data-nav type="button" data-value="medium" data-i18n="settings.quality.medium"></button><button data-nav type="button" data-value="high" data-i18n="settings.quality.high"></button>
        </div></div>
        <div class="row row-theme">
          <span data-i18n="settings.boardTheme"></span>
          <div class="settings-theme-wrap">
            <div class="theme-strip theme-strip-compact">
              <button data-nav type="button" class="theme-pill" data-theme="auto" aria-pressed="false"><span data-i18n="theme.auto"></span></button>
              ${presetThemePills}
              <button data-nav type="button" class="theme-pill" data-theme="custom" aria-pressed="false"><span data-i18n="theme.custom"></span></button>
            </div>
            <button data-nav type="button" class="btn-ghost studio-open-btn" data-action="open-board-studio" data-i18n="settings.customizeBoard"></button>
          </div>
        </div>
        ${toggle('reducedMotion', 'settings.reducedMotion')}
      </fieldset>
    </div>
    <nav class="menu menu-row"><button data-nav type="button" class="btn" data-action="back"><span data-i18n="menu.back"></span></button></nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-studio screen-modal" data-screen="board-studio">
  <div class="modal modal-studio">
    <div class="studio-head">
      <h2 class="modal-title studio-title" data-i18n="studio.title"></h2>
      <p class="studio-subtitle" data-i18n="studio.subtitle"></p>
    </div>

    <div class="studio-group">
      <span class="studio-label" data-i18n="studio.baseTheme"></span>
      <div class="seg seg-studio" data-studio="baseTheme">
        <button type="button" data-value="kaya_teahouse" data-i18n="theme.kaya_teahouse"></button>
        <button type="button" data-value="jade_ink" data-i18n="theme.jade_ink"></button>
        <button type="button" data-value="tavern_hearth" data-i18n="theme.tavern_hearth"></button>
        <button type="button" data-value="duel_obsidian" data-i18n="theme.duel_obsidian"></button>
      </div>
    </div>

    <div class="studio-group">
      <span class="studio-label" data-i18n="studio.pattern"></span>
      <div class="seg seg-studio" data-studio="pattern">
        <button type="button" data-value="wood" data-i18n="studio.pattern.wood"></button>
        <button type="button" data-value="jade_paper" data-i18n="studio.pattern.jade_paper"></button>
        <button type="button" data-value="obsidian" data-i18n="studio.pattern.obsidian"></button>
        <button type="button" data-value="matte" data-i18n="studio.pattern.matte"></button>
      </div>
    </div>

    <div class="studio-group">
      <span class="studio-label" data-i18n="studio.quickPalettes"></span>
      <div class="studio-presets">${quickPalettesHtml}</div>
    </div>

    <div class="studio-group">
      <span class="studio-label" data-i18n="studio.colors"></span>
      <div class="studio-colors">
        ${studioColor('boardColor', 'studio.color.board')}
        ${studioColor('gridColor', 'studio.color.grid')}
        ${studioColor('frameColor', 'studio.color.frame')}
        ${studioColor('blackStoneColor', 'studio.color.black')}
        ${studioColor('whiteStoneColor', 'studio.color.white')}
      </div>
      <p class="studio-contrast-warn is-hidden" data-i18n="studio.contrastWarn"></p>
    </div>

    <div class="studio-group">
      <span class="studio-label" data-i18n="studio.finish"></span>
      <div class="seg seg-studio" data-studio="stoneFinish">
        <button type="button" data-value="matte" data-i18n="studio.finish.matte"></button>
        <button type="button" data-value="jade" data-i18n="studio.finish.jade"></button>
        <button type="button" data-value="glossy" data-i18n="studio.finish.glossy"></button>
        <button type="button" data-value="metallic" data-i18n="studio.finish.metallic"></button>
      </div>
    </div>

    <div class="studio-group studio-image-group">
      <span class="studio-label" data-i18n="studio.image"></span>
      <input class="studio-file is-hidden" type="file" accept="image/png,image/jpeg,image/webp" />
      <div class="studio-image-actions">
        <button type="button" class="btn-ghost" data-action="upload-board-image" data-i18n="studio.imageUpload"></button>
        <button type="button" class="btn-ghost studio-image-clear is-hidden" data-action="clear-board-image" data-i18n="studio.imageClear"></button>
      </div>
      <p class="studio-image-status"></p>
      <label class="row studio-veil-row is-hidden">
        <span><b data-i18n="studio.imageVeil"></b> <small class="studio-veil-val">30%</small></span>
        <input type="range" name="studio_imageVeilAlpha" min="0" max="0.7" step="0.05" value="0.3" />
      </label>
    </div>

    <div class="studio-footer">
      <button type="button" class="btn-ghost" data-action="reset-board-studio" data-i18n="studio.reset"></button>
      <div class="studio-footer-main">
        <button data-nav type="button" class="btn btn-primary btn-small" data-action="apply-board-studio"><span data-i18n="studio.apply"></span></button>
        <button data-nav type="button" class="btn btn-small" data-action="back"><span data-i18n="menu.back"></span></button>
      </div>
    </div>
  </div>
</section>

<section class="screen screen-leaderboard screen-modal" data-screen="leaderboard">
  <div class="modal modal-lb">
    <h2 class="modal-title" data-i18n="leaderboard.title"></h2>
    <div class="seg" data-setting="lbTab">
      <button data-nav type="button" data-value="local" data-i18n="leaderboard.tabLocal"></button>
      <button data-nav type="button" data-value="online" data-i18n="leaderboard.tabOnline"></button>
    </div>
    <div class="board-online-cta is-hidden">
      <button type="button" class="btn btn-primary btn-small" data-action="auth-login"><span data-i18n="auth.login"></span></button>
    </div>
    <div class="board-head"><b>#</b><span></span><span class="board-head-time" data-i18n="leaderboard.time"></span><em data-i18n="leaderboard.score"></em></div>
    <ol class="board"></ol>
    <nav class="menu menu-row"><button data-nav type="button" class="btn" data-action="back"><span data-i18n="menu.back"></span></button></nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-results screen-modal" data-screen="results">
  <div class="modal modal-results">
    <div class="results-stars">${`<span class="star">${ICON.star}</span>`.repeat(3)}</div>
    <h2 class="results-title modal-title"></h2>
    <div class="results-best" data-i18n="results.newBest"></div>
    <div class="results-unranked is-hidden" data-i18n="results.unranked"></div>
    <dl class="results-table">
      <div><dt data-i18n="results.ruleset"></dt><dd class="r-ruleset"></dd></div>
      <div><dt data-i18n="results.moves"></dt><dd class="r-moves"></dd></div>
      <div><dt data-i18n="results.skills"></dt><dd class="r-skills"></dd></div>
      <div><dt data-i18n="results.time"></dt><dd class="r-time"></dd></div>
      <div class="r-total-row"><dt data-i18n="results.total"></dt><dd class="r-total"></dd></div>
    </dl>
    <div class="results-save">
      <input data-nav class="results-name" type="text" maxlength="16" autocomplete="off" spellcheck="false" data-i18n-placeholder="results.name">
      <button data-nav type="button" class="btn btn-small" data-action="save-score"><span data-i18n="results.save"></span></button>
      <span class="results-saved" data-i18n="results.saved"></span>
      <span class="results-rank"></span>
    </div>
    <div class="results-online is-hidden">
      <span class="results-online-text"></span>
      <button type="button" class="btn-ghost results-online-retry is-hidden" data-action="retry-online-submit" data-i18n="results.onlineRetry"></button>
    </div>
    <nav class="menu menu-row">
      <button data-nav type="button" class="btn btn-primary" data-action="restart"><span data-i18n="results.retry"></span></button>
      <button data-nav type="button" class="btn" data-action="switch-ruleset"><span data-i18n="menu.switchRuleset"></span></button>
      <button data-nav type="button" class="btn" data-action="quit"><span data-i18n="results.title"></span></button>
    </nav>
  </div>
</section>`
  }
}
