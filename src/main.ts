import './styles/main.css'
import { ManusAuth } from '../manus-auth.js'
import { createLeaderboardClient, type RunTicket } from '../leaderboard.js'
import { Assets } from './engine/assets'
import { Audio } from './engine/audio'
import { detectBrowserEnv } from './engine/compat'
import { I18n } from './engine/i18n'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { SAVE_KEY, SaveStore, type SaveData } from './engine/save'
import type { Game } from './game/game'
import { VOICE_CLIPS } from './game/assets-manifest'
import {
  coordLabel,
  loadActiveMatch,
  RULESETS,
  type ActionFeedback,
  type MatchMode,
  type MatchOptions,
  type MatchState,
  type RulesetId,
} from './game/rules'
import {
  loadSavedRoomSession,
  readRoomCodeFromUrl,
  RoomClient,
  type RoomConnectionState,
  type RoomEventMeta,
  type RoomSnapshot,
} from './net/room-client'
import {
  loadCustomBoardImage,
  resolveEffectiveBoardTheme,
  saveCustomBoardImage,
  type BoardThemeSelection,
  type CustomBoardConfig,
} from './game/themes'
import { Ui } from './ui/ui'
import { VoiceCommandController } from './voice/controller'
import { VOICE_PROTOCOL_VERSION, type VoiceCommandResponse } from './voice/protocol'
import { BrowserSpeechRecognizer, describeSpeechError } from './voice/speech'

function isLocalPreview(): boolean {
  const h = window.location.hostname
  return window.location.protocol === 'http:' || h === '127.0.0.1' || h === 'localhost' || h === '[::1]'
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const firstRun = safeGet(SAVE_KEY) === null
  const save = new SaveStore()

  // Single-language build pinned to Simplified Chinese (zh-CN) per user preference and Blueprint.
  const i18n = new I18n('zh-CN')
  const input = new Input(canvas)
  const audio = new Audio()
  audio.preloadVoices(VOICE_CLIPS)
  const assets = new Assets()
  let game: Game | undefined
  let lastRuleset: RulesetId = 'classic_skill'
  let lastMode: MatchMode = 'vs_bot'
  let lastOptions: MatchOptions = {}
  let customBoardImage: string | null = loadCustomBoardImage()
  let activeRunTicket: RunTicket | null = null
  let lastFinishedMatch: MatchState | null = null
  let authPrepared = false
  let voiceController: VoiceCommandController | undefined
  let lastTurnPlayer: 1 | 2 = 1
  let lastTurnNumber = 1
  let activeRoomSnapshot: RoomSnapshot | null = null
  let roomWasReconnecting = false
  let roomEndTimer = 0
  let roomEntryPending = false

  const speech = new BrowserSpeechRecognizer({
    onStatus: (status, message) => {
      ui.setVoiceStatus(status, message)
    },
    onInterim: text => {
      ui.setVoiceInterim(text)
    },
    onResult: (text, confidence, alternatives) => {
      if (!voiceController) return
      const res = voiceController.api.speak(text, { confidence, alternatives })
      ui.setVoiceReceipt(res.ok, res.spokenReply)
    },
    onListeningChange: listening => {
      audio.setListeningDuck(listening)
    },
  })

  const leaderboardClient = createLeaderboardClient({
    identity: 'account',
    boardId: 'match-score-v1',
    rulesVersion: 'v1',
    auth: ManusAuth,
  })

  const applySettings = (d: SaveData) => {
    input.sensitivity = d.sensitivity
    input.invertY = d.invertY
    audio.setVolumes(d.musicVolume, d.sfxVolume, d.muted)
    if (game) {
      game.reducedMotion = d.reducedMotion
      game.setBoardAppearance(d.boardTheme, d.customBoard, customBoardImage, lastRuleset)
    }
  }

  const syncAuthToUi = () => {
    const sess = ManusAuth.get_session()
    if (!sess) {
      ui.setAuthState({ status: isLocalPreview() ? 'local' : 'logged_out' })
      return
    }
    if (sess.status === 'authenticated' && sess.user) {
      ui.setAuthState({ status: 'authenticated', userName: sess.user.name ?? undefined })
    } else if (sess.status === 'offline') {
      ui.setAuthState({ status: 'offline' })
    } else {
      ui.setAuthState({ status: 'logged_out' })
    }
  }

  const ensureAuthPrepared = async (): Promise<boolean> => {
    if (authPrepared) return ManusAuth.get_session()?.status === 'authenticated'
    authPrepared = true
    ui.setAuthState({ status: 'checking' })
    try {
      const sess = await ManusAuth.prepare()
      syncAuthToUi()
      return sess.status === 'authenticated'
    } catch {
      ui.setAuthState({ status: isLocalPreview() ? 'local' : 'offline' })
      return false
    }
  }

  const refreshOnlineLeaderboard = async () => {
    ui.setOnlineLeaderboardState({ state: 'loading' })
    await ensureAuthPrepared()
    const sess = ManusAuth.get_session()
    if (!sess || sess.status === 'offline') {
      ui.setOnlineLeaderboardState({ state: 'offline' })
      return
    }
    const res = await leaderboardClient.list(20)
    if (!res.ok) {
      if (res.error.includes('UNAUTHORIZED') || res.error.includes('account_session_required')) {
        ui.setOnlineLeaderboardState({ state: 'need_login' })
      } else {
        ui.setOnlineLeaderboardState({ state: 'offline' })
      }
      return
    }
    ui.setOnlineLeaderboardState({
      state: 'ready',
      entries: res.value.entries.map(e => ({
        rank: e.rank,
        displayName: e.displayName,
        score: e.score,
      })),
      myRank: res.value.myRank,
    })
  }

  const beginOnlineRunIfReady = async () => {
    activeRunTicket = null
    const sess = ManusAuth.get_session()
    if (sess?.status !== 'authenticated') return
    const res = await leaderboardClient.beginRun()
    if (res.ok) activeRunTicket = res.value
  }

  const submitOnlineScore = async (match: MatchState) => {
    lastFinishedMatch = match
    if (match.matchMode === 'online_room' || match.unranked || match.score <= 0) {
      ui.setOnlineSubmitState({ state: 'hidden' })
      return
    }
    const sess = ManusAuth.get_session()
    if (!sess || sess.status === 'offline') {
      ui.setOnlineSubmitState({ state: 'local' })
      return
    }
    if (sess.status !== 'authenticated') {
      ui.setOnlineSubmitState({ state: 'need_login' })
      return
    }
    ui.setOnlineSubmitState({ state: 'submitting' })
    if (!activeRunTicket) {
      const issued = await leaderboardClient.beginRun()
      if (!issued.ok) {
        ui.setOnlineSubmitState({ state: 'failed', error: issued.error, canRetry: false })
        return
      }
      activeRunTicket = issued.value
    }
    const durationMs = Math.max(1000, Math.min(1_800_000, Math.round(match.elapsed * 1000)))
    const res = await leaderboardClient.submitRun(activeRunTicket, match.score, durationMs)
    if (!res.ok) {
      ui.setOnlineSubmitState({ state: 'failed', error: res.error, canRetry: true })
      return
    }
    const myRank = res.value.leaderboard.ok ? res.value.leaderboard.value.myRank?.rank : undefined
    ui.setOnlineSubmitState({ state: 'saved', rank: myRank })
    activeRunTicket = null
  }

  const startMatch = (ruleset: RulesetId, matchMode: MatchMode, options: MatchOptions = {}) => {
    if (!game) return
    clearTimeout(roomEndTimer)
    if (roomClient.active) {
      void roomClient.leaveRoom(true)
      activeRoomSnapshot = null
      ui.setRoomView(null, 'disconnected')
    }
    lastRuleset = ruleset
    lastMode = matchMode
    lastOptions = { ...options }
    audio.unlock()
    audio.startMusic()
    game.startMatch(ruleset, matchMode, options)
    lastTurnPlayer = game.match.currentPlayer
    lastTurnNumber = game.match.turnNumber
    ui.show('hud')
    ui.updateHud(game.match, game.activeSkillId, game.cam.preset)
    loop.resetAccumulator()
    voiceController?.emit('match_started', {
      matchId: game.match.matchId,
      ruleset: game.match.ruleset,
      matchMode: game.match.matchMode,
      botDifficulty: game.match.botDifficulty,
      humanSide: game.match.humanSide,
      forbiddenMoves: game.match.forbiddenMoves,
    })
    void beginOnlineRunIfReady()
  }

  const resumeSnapshot = (snapshot: MatchState) => {
    if (!game) return
    clearTimeout(roomEndTimer)
    if (roomClient.active) {
      void roomClient.leaveRoom(true)
      activeRoomSnapshot = null
      ui.setRoomView(null, 'disconnected')
    }
    lastRuleset = snapshot.ruleset
    lastMode = snapshot.matchMode
    lastOptions = {
      botDifficulty: snapshot.botDifficulty,
      humanSide: snapshot.humanSide,
      forbiddenMoves: snapshot.forbiddenMoves,
    }
    audio.unlock()
    audio.startMusic()
    game.resumeSnapshot(snapshot)
    lastTurnPlayer = game.match.currentPlayer
    lastTurnNumber = game.match.turnNumber
    ui.show('hud')
    ui.updateHud(game.match, game.activeSkillId, game.cam.preset)
    loop.resetAccumulator()
    voiceController?.emit('match_started', {
      matchId: game.match.matchId,
      ruleset: game.match.ruleset,
      matchMode: game.match.matchMode,
      resumed: true,
    })
  }

  const pause = () => {
    if (game?.mode !== 'playing') return
    game.pause()
    ui.show('pause')
    voiceController?.emit('match_paused', { matchId: game.match.matchId })
  }

  const resume = () => {
    if (game?.mode !== 'paused') return
    game.resume()
    ui.show('hud')
    loop.resetAccumulator()
    voiceController?.emit('match_resumed', { matchId: game.match.matchId })
  }

  const simulateDisconnect = () => {
    if (!game || (game.mode !== 'playing' && game.mode !== 'paused')) return
    if (game.match.matchMode === 'online_room' && roomClient.active) {
      if (game.mode === 'paused') {
        game.resume()
        ui.show('hud')
      }
      roomClient.simulateNetworkDrop()
      return
    }
    const moves = game.match.moveCount
    if (game.mode === 'paused') {
      game.resume()
      ui.show('hud')
    }
    ui.runReconnectSimulation(moves, () => {
      if (!game) return
      const persisted = loadActiveMatch()
      if (persisted) {
        game.resumeSnapshot(persisted)
      } else {
        audio.play('reconnect')
        ui.banner('重连成功 · 当前对局状态已同步')
      }
      ui.updateHud(game.match, game.activeSkillId, game.cam.preset)
    })
  }

  const ui = new Ui(i18n, save, audio, input, {
    startMatch,
    resumeSnapshot,
    createOnlineRoom: (ruleset, forbiddenMoves, nickname) => {
      void handleCreateOnlineRoom(ruleset, forbiddenMoves, nickname)
    },
    joinOnlineRoom: (code, nickname) => {
      void handleJoinOnlineRoom(code, nickname)
    },
    resumeOnlineRoom: () => {
      void handleResumeOnlineRoom()
    },
    requestOnlineRematch: () => {
      void handleRequestOnlineRematch()
    },
    leaveOnlineRoom: () => {
      void handleLeaveOnlineRoom()
    },
    resume,
    restart: () => startMatch(lastRuleset, lastMode, lastOptions),
    quit: () => {
      if (roomClient.active) {
        void handleLeaveOnlineRoom()
        return
      }
      game?.toTitle()
      ui.show('title')
    },
    selectSkill: skillId => game?.selectSkill(skillId),
    cancelSkill: () => game?.cancelSkill(),
    undo: () => {
      if (!game) return { ok: false, reason: '未初始化' }
      const res = game.undoLastMove()
      if (res.ok) {
        lastTurnPlayer = game.match.currentPlayer
        lastTurnNumber = game.match.turnNumber
        voiceController?.emit('match_undone', {
          turnNumber: game.match.turnNumber,
          moveCount: game.match.moveCount,
        })
      }
      return res
    },
    surrender: () => {
      if (!game) return
      if (game.mode === 'paused') {
        game.resume()
        ui.show('hud')
      }
      game.surrender()
    },
    cycleCamera: () => {
      if (!game) return
      const preset = game.cycleCameraPreset()
      ui.updateHud(game.match, game.activeSkillId, preset)
    },
    simulateDisconnect,
    settings: patch => {
      const qualityChanged = patch.quality !== undefined && patch.quality !== save.data.quality
      save.update(patch)
      applySettings(save.data)
      if (qualityChanged) game?.setQuality(save.data.quality)
    },
    previewBoardTheme: (
      selection: BoardThemeSelection,
      customBoard: CustomBoardConfig,
      imageDataUrl: string | null,
      previewRuleset?: RulesetId,
    ) => {
      if (previewRuleset) lastRuleset = previewRuleset
      game?.setBoardAppearance(selection, customBoard, imageDataUrl, previewRuleset ?? lastRuleset)
    },
    setCustomBoardImage: (dataUrl: string | null) => {
      customBoardImage = dataUrl
      const persisted = saveCustomBoardImage(dataUrl)
      game?.setBoardAppearance('custom', save.data.customBoard, customBoardImage, lastRuleset)
      return persisted
    },
    getCustomBoardImage: () => customBoardImage,
    authLogin: async () => {
      await ensureAuthPrepared()
      try {
        await ManusAuth.login()
      } catch {
        ui.banner('本地原型模式：上线云端环境后可用 Manus 账号登录')
      }
    },
    authLogout: async () => {
      try {
        await ManusAuth.logout()
      } catch {
        // Ignore offline logout error
      }
      syncAuthToUi()
    },
    loadOnlineLeaderboard: () => {
      void refreshOnlineLeaderboard()
    },
    retryOnlineSubmit: async () => {
      if (!activeRunTicket || !lastFinishedMatch) return
      ui.setOnlineSubmitState({ state: 'submitting' })
      const res = await leaderboardClient.retryRun(activeRunTicket)
      if (!res.ok) {
        ui.setOnlineSubmitState({ state: 'failed', error: res.error, canRetry: true })
        return
      }
      const myRank = res.value.leaderboard.ok ? res.value.leaderboard.value.myRank?.rank : undefined
      ui.setOnlineSubmitState({ state: 'saved', rank: myRank })
      activeRunTicket = null
    },
    retryBoot: () => window.location.reload(),
    voiceToggleMic: () => {
      if (speech.isListening) speech.stop()
      else speech.start()
    },
    voiceStartMic: () => {
      speech.start()
    },
    voiceStopMic: () => {
      if (speech.isListening) speech.stop()
    },
    voiceSpeak: (text: string): VoiceCommandResponse => {
      if (!voiceController) {
        return {
          protocol: VOICE_PROTOCOL_VERSION,
          ok: false,
          code: 'INVALID_STATE',
          action: 'voice.utterance',
          spokenReply: '游戏尚未初始化完成，请稍候。',
          timestamp: Date.now(),
        }
      }
      return voiceController.api.speak(text)
    },
  })

  ui.show('boot')
  applySettings(save.data)
  ui.setVoiceStatus(
    speech.supported ? 'idle' : 'unavailable',
    speech.supported ? i18n.t('voice.statusIdle') : describeSpeechError('unsupported'),
  )
  window.addEventListener('manus-auth-change', syncAuthToUi)

  const sendRoomAction = (action: Parameters<RoomClient['sendAction']>[0]) => {
    const code = roomClient.code
    void roomClient.sendAction(action).then(res => {
      if (!res.ok && res.reason && roomClient.active && roomClient.code === code) {
        audio.play('error')
        ui.banner(res.reason)
      }
    })
  }

  const onlineAdapter = {
    isWaitingForOpponent: () => activeRoomSnapshot?.status === 'waiting',
    canSendAction: () => activeRoomSnapshot?.status === 'playing' && roomClient.connectionState === 'connected' && !roomClient.actionPending,
    place: (r: number, c: number) => sendRoomAction({ type: 'place', r, c }),
    castSkill: (skillId: string, target?: { r: number; c: number }) => sendRoomAction({ type: 'skill', skillId, target }),
    surrender: () => sendRoomAction({ type: 'surrender' }),
  }

  const applyRoomSnapshot = (
    snap: RoomSnapshot,
    eventType: 'snapshot' | 'match_started' | 'action' | 'presence' | 'rematch_requested' | 'rematch_started',
    feedback?: ActionFeedback | null,
    meta?: RoomEventMeta,
    opts?: { resetScene?: boolean; bannerText?: string },
  ) => {
    const previous = activeRoomSnapshot
    const newRound = previous?.code === snap.code && snap.round > previous.round
    const started = snap.status === 'playing' && (previous?.status !== 'playing' || newRound)
    activeRoomSnapshot = snap
    lastRuleset = snap.ruleset
    ui.setRoomView(snap, roomClient.connectionState)
    if (!game) return

    const resetScene = Boolean(opts?.resetScene || newRound)
    let bannerText = opts?.bannerText
    if (newRound) {
      clearTimeout(roomEndTimer)
      audio.play('reconnect')
      ui.show('hud')
      bannerText = `第 ${snap.round} 局开战！互换先后手 · 你执${snap.you.playerId === 1 ? '黑' : '白'}`
    } else if (eventType === 'match_started' || (previous?.status === 'waiting' && started)) {
      audio.play('reconnect')
      bannerText = `对手已加入房间 ${snap.code}！${RULESETS[snap.ruleset].name} · 黑方先手`
    } else if (eventType === 'rematch_requested' && meta?.requestedBy && meta.requestedBy !== snap.you.playerId) {
      audio.play('ui')
      bannerText = '对手邀请再来一局！点击「接受」立即互换先后手开战'
    } else if (eventType === 'presence' && meta?.actor && meta.actor !== snap.you.playerId) {
      if (meta.left) bannerText = '对手已离开房间'
      else if (meta.online === false) bannerText = '对手网络波动，等待对方自动重连…'
      else if (meta.reconnected) {
        audio.play('reconnect')
        bannerText = '对手已重连回到棋桌！'
      }
    }

    game.syncOnlineRoom(snap.match, onlineAdapter, {
      feedback: eventType === 'action' ? feedback : null,
      animate: eventType === 'action',
      resetScene,
      bannerText,
    })
    lastTurnPlayer = game.match.currentPlayer
    lastTurnNumber = game.match.turnNumber
    if (started) {
      voiceController?.emit('match_started', {
        matchId: snap.match.matchId,
        ruleset: snap.ruleset,
        matchMode: snap.match.matchMode,
        humanSide: snap.you.playerId,
        round: snap.round,
      })
    }

    ui.updateHud(game.match, game.activeSkillId, game.cam.preset)
    if (snap.match.phase !== 'playing' && eventType === 'snapshot' && ui.screen !== 'results') {
      clearTimeout(roomEndTimer)
      void submitOnlineScore(snap.match)
      ui.showResults(snap.match)
    }
  }

  const roomClient = new RoomClient({
    onSnapshot: (snap, eventType, feedback, meta) => {
      if (roomEntryPending && !activeRoomSnapshot) return
      applyRoomSnapshot(snap, eventType, feedback, meta)
    },
    onConnectionChange: (state: RoomConnectionState, attempt: number, detail?: string) => {
      ui.setRoomView(activeRoomSnapshot, state)
      if (state === 'reconnecting') {
        roomWasReconnecting = true
        ui.setLiveReconnectState(true, attempt, detail)
      } else if (state === 'connected') {
        ui.setLiveReconnectState(false, 0)
        if (roomWasReconnecting) {
          roomWasReconnecting = false
          audio.play('reconnect')
          ui.banner('重连成功 · 已同步最新 3D 联机棋局！')
        }
      } else if (state === 'disconnected') {
        roomWasReconnecting = false
        ui.setLiveReconnectState(false, 0)
      }
    },
    onRoomClosed: reason => {
      clearTimeout(roomEndTimer)
      activeRoomSnapshot = null
      ui.setRoomView(null, 'disconnected')
      ui.setLiveReconnectState(false, 0)
      game?.toTitle()
      ui.show('title')
      ui.banner(reason)
    },
  })

  async function enterOnlineRoom(
    connect: () => ReturnType<RoomClient['reconnectSavedSession']>,
    describe: (snap: RoomSnapshot, reconnected: boolean) => string | undefined,
  ): Promise<boolean> {
    if (!game || roomEntryPending) return false
    const entryScreen = ui.screen
    roomEntryPending = true
    ui.setRoomBusy(true, null)
    audio.unlock()
    audio.startMusic()
    const res = await connect()
    roomEntryPending = false
    ui.setRoomBusy(false, null)
    if (ui.screen !== entryScreen) {
      if (res.ok) void roomClient.leaveRoom(true)
      return false
    }
    if (!res.ok) {
      if (res.superseded) return false
      ui.setRoomBusy(false, res.reason)
      audio.play('error')
      if (entryScreen === 'title') {
        ui.refreshResumeBanner()
        ui.banner(res.reason)
      }
      return false
    }
    clearTimeout(roomEndTimer)
    const snap = roomClient.snapshot ?? res.snapshot
    ui.show('hud')
    applyRoomSnapshot(snap, 'snapshot', null, undefined, {
      resetScene: true,
      bannerText: describe(snap, 'reconnected' in res && Boolean(res.reconnected)),
    })
    if (snap.status === 'waiting') void roomClient.fetchLanInfo().then(info => ui.setLanInfo(info))
    loop.resetAccumulator()
    return true
  }

  function handleCreateOnlineRoom(ruleset: RulesetId, forbiddenMoves: boolean, nickname: string): Promise<boolean> {
    return enterOnlineRoom(
      () => roomClient.createRoom({ ruleset, forbiddenMoves, nickname }),
      snap => snap.status === 'playing' ? `房间 ${snap.code} 已开战` : undefined,
    )
  }

  function handleJoinOnlineRoom(code: string, nickname: string): Promise<boolean> {
    return enterOnlineRoom(
      () => roomClient.joinRoom(code, { nickname }),
      (snap, reconnected) => reconnected
        ? `已重连回到房间 ${snap.code} · 第 ${snap.match.moveCount} 手`
        : `已加入房间 ${snap.code} · 你执${snap.you.playerId === 1 ? '黑' : '白'}`,
    )
  }

  function handleResumeOnlineRoom(): Promise<boolean> {
    return enterOnlineRoom(
      () => roomClient.reconnectSavedSession(),
      snap => `已重连房间 ${snap.code} · 第 ${snap.match.moveCount} 手`,
    )
  }

  async function handleRequestOnlineRematch(): Promise<void> {
    const res = await roomClient.requestRematch()
    if (!res.ok) {
      audio.play('error')
      if (res.reason) ui.banner(res.reason)
      return
    }
    audio.play('ui')
    if (!res.started) {
      ui.banner('已向对手发送再来一局邀请，等待对方确认…')
    }
  }

  async function handleLeaveOnlineRoom(): Promise<void> {
    clearTimeout(roomEndTimer)
    activeRoomSnapshot = null
    const leaving = roomClient.leaveRoom(true)
    ui.setRoomView(null, 'disconnected')
    game?.toTitle()
    ui.show('title')
    await leaving
  }

  // Progressive Boot: load Three.js renderer, game world, bundled CJK fonts, and 4 GLB tabletop props.
  let loaded = 0
  const totalSteps = 4
  const bump = () => ui.setBootProgress(0.12 + (++loaded / totalSteps) * 0.88)
  const track = <T>(p: Promise<T>): Promise<T> => p.then(v => (bump(), v))
  ui.setBootProgress(0.1)

  const [{ Game }, { Renderer, suggestQuality }] = await Promise.all([
    track(import('./game/game')),
    track(import('./engine/renderer')),
    track(document.fonts.ready),
  ])

  if (firstRun) {
    save.update({ quality: suggestQuality() })
    ui.refreshSettings()
  }

  const renderer = new Renderer(canvas, save.data.quality, {
    onContextLost: () => {
      if (game?.mode === 'playing') pause()
      ui.banner('图形上下文暂时挂起，返回页面后将自动恢复…')
    },
    onContextRestored: () => {
      ui.banner('3D 棋盘画面已自动恢复')
    },
  })
  const emitGameAction = (fb: ActionFeedback, match: MatchState) => {
    if (!voiceController || !fb.ok) return
    const coord = fb.coord ? coordLabel(fb.coord.r, fb.coord.c) : undefined
    if (fb.event === 'placed') {
      voiceController.emit('stone_placed', {
        actor: fb.actor,
        coord,
        r: fb.coord?.r,
        c: fb.coord?.c,
        moveCount: match.moveCount,
        ...(fb.timedOut ? { timedOut: true } : {}),
      })
    } else if (
      fb.event === 'extra_move' ||
      fb.event === 'captured' ||
      fb.event === 'sealed' ||
      fb.event === 'shielded' ||
      fb.event === 'cards_drawn' ||
      fb.event === 'aoe_cleared' ||
      fb.event === 'trap_set' ||
      fb.event === 'trap_swept'
    ) {
      voiceController.emit('skill_cast', {
        actor: fb.actor,
        skillId: fb.skillId,
        skillName: fb.skillName,
        effect: fb.event,
        ...(fb.trapKind ? { trapKind: fb.trapKind } : {}),
        ...(fb.drawnCards ? { drawnCards: fb.drawnCards } : {}),
        ...(coord ? { coord, r: fb.coord?.r, c: fb.coord?.c } : {}),
      })
    } else if (fb.event === 'trap_triggered') {
      voiceController.emit('trap_triggered', {
        actor: fb.actor,
        skillId: fb.skillId,
        skillName: fb.skillName,
        trapKind: fb.trapKind,
        coord,
        r: fb.coord?.r,
        c: fb.coord?.c,
      })
    } else if (fb.event === 'surrendered') {
      voiceController.emit('match_ended', {
        phase: match.phase,
        endedBy: match.endedBy,
        winner: match.winner,
        moveCount: match.moveCount,
        score: match.score,
      })
    } else if (fb.event === 'won' || fb.event === 'draw') {
      if (fb.skillId) {
        voiceController.emit('skill_cast', {
          actor: fb.actor,
          skillId: fb.skillId,
          skillName: fb.skillName,
          effect: fb.trapKind === 'mind_control' ? 'trap_triggered' : 'captured',
          ...(coord ? { coord, r: fb.coord?.r, c: fb.coord?.c } : {}),
        })
      } else if (coord) {
        voiceController.emit('stone_placed', {
          actor: fb.actor,
          coord,
          r: fb.coord?.r,
          c: fb.coord?.c,
          moveCount: match.moveCount,
        })
      }
      voiceController.emit('match_ended', {
        phase: match.phase,
        endedBy: match.endedBy,
        winner: match.winner,
        moveCount: match.moveCount,
        score: match.score,
      })
    }

    if (
      match.phase === 'playing' &&
      (match.currentPlayer !== lastTurnPlayer || match.turnNumber !== lastTurnNumber)
    ) {
      lastTurnPlayer = match.currentPlayer
      lastTurnNumber = match.turnNumber
      voiceController.emit('turn_changed', {
        currentPlayer: match.currentPlayer,
        turnNumber: match.turnNumber,
        resources: { 1: match.resources[1], 2: match.resources[2] },
      })
    }
  }

  game = new Game(renderer, input, audio, {
    popup: (text, at, kind) => ui.popup(text, at, kind),
    banner: text => ui.banner(text),
    stateChanged: (match, activeSkillId) => {
      if (game) ui.updateHud(match, activeSkillId, game.cam.preset)
    },
    onAction: emitGameAction,
    end: match => {
      void submitOnlineScore(match)
      clearTimeout(roomEndTimer)
      roomEndTimer = window.setTimeout(() => ui.showResults(match), match.phase === 'won' ? 1250 : 800)
    },
  })
  game.reducedMotion = save.data.reducedMotion
  game.setBoardAppearance(save.data.boardTheme, save.data.customBoard, customBoardImage, lastRuleset)

  // Preload 4 generated tabletop GLB props behind the progress bar (gracefully tolerates any missing prop).
  await track(game.preloadProps(assets))

  // Deployed HTTPS sites prepare the Manus account automatically. Local and LAN games can boot independently.
  if (!isLocalPreview() || new URLSearchParams(window.location.search).get('manus_login') === '1') {
    void ensureAuthPrepared()
  }

  if (import.meta.env.DEV) {
    const [{ registerGameTuning }, { tuning }] = await Promise.all([
      import('../scripts/manus-tuning/adapter.js'),
      import('./game/tuning'),
    ])
    await registerGameTuning(tuning)
  }

  const g = game
  voiceController = new VoiceCommandController({
    getScreen: () => ui.screen,
    getMode: () => g.mode,
    getMatch: () => g.match,
    getActiveSkillId: () => g.activeSkillId,
    isBotTurn: () => g.isInputLocked(),
    getCameraPreset: () => g.cam.preset,
    getBoardTheme: () => save.data.boardTheme,
    getEffectiveBoardTheme: () =>
      save.data.boardTheme === 'custom'
        ? 'custom'
        : resolveEffectiveBoardTheme(
            save.data.boardTheme,
            g.match.ruleset,
            save.data.customBoard,
            customBoardImage,
          ).id,
    isMuted: () => save.data.muted,
    castSkillDirect: (skillId, target) => g.castSkillDirect(skillId, target),
    armSkill: skillId => g.armSkill(skillId),
    cancelSkill: () => g.cancelSkill(),
    interactCell: (r, c) => g.interactCell(r, c),
    setCameraPreset: preset => {
      const applied = g.setCameraPreset(preset)
      ui.updateHud(g.match, g.activeSkillId, applied)
      return applied
    },
    setBoardTheme: theme => {
      save.update({ boardTheme: theme })
      applySettings(save.data)
      ui.refreshSettings()
    },
    setMuted: muted => {
      save.update({ muted })
      applySettings(save.data)
      ui.refreshSettings()
    },
    pause,
    resume,
    startMatch,
    restartMatch: () => startMatch(lastRuleset, lastMode, lastOptions),
    requestOnlineRematch: () => {
      const snap = activeRoomSnapshot
      if (!snap || roomClient.connectionState !== 'connected' || roomClient.actionPending) return false
      const side = snap.you.playerId
      if (snap.status !== 'ended' || snap.players[side]?.rematchRequested || !snap.players[side === 1 ? 2 : 1]) return false
      void handleRequestOnlineRematch()
      return true
    },
    undo: () => {
      const res = g.undoLastMove()
      if (res.ok) {
        lastTurnPlayer = g.match.currentPlayer
        lastTurnNumber = g.match.turnNumber
      }
      return res
    },
    canUndo: () => g.canUndo(),
    surrender: () => g.surrender(),
    notifyBanner: text => ui.banner(text),
    playErrorSfx: () => audio.play('error'),
  })
  voiceController.attachWindowBridge(window)

  const loop = new GameLoop({
    beforeFrame: frameSeconds => input.update(frameSeconds),
    step: dt => g.step(dt),
    render: (alpha, frameSeconds) => {
      if (input.consume('pause')) {
        if (g.mode === 'playing') {
          if (g.activeSkillId) g.cancelSkill()
          else pause()
        } else if (g.mode === 'paused' && ui.screen === 'pause') {
          resume()
        }
      }
      ui.frame(frameSeconds)
      loop.paused = g.mode === 'paused'
      g.render(alpha, frameSeconds)
      if (g.mode === 'playing' || g.mode === 'ended') {
        ui.updateHud(g.match, g.activeSkillId, g.cam.preset)
      }
    },
  })
  loop.start()

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && g.mode === 'playing' && g.match.matchMode !== 'online_room') pause()
  })
  window.addEventListener('game:pause', pause)

  const inviteCode = readRoomCodeFromUrl()
  if (inviteCode) {
    window.setTimeout(() => {
      ui.show('title')
      ui.push('lobby')
      ui.prefillJoinRoomCode(inviteCode)
      const saved = loadSavedRoomSession()
      const fallbackNick =
        (saved?.code === inviteCode && saved.nickname) || (save.data.playerName === 'PLAYER' ? '' : save.data.playerName)
      void handleJoinOnlineRoom(inviteCode, fallbackNick)
    }, 220)
  } else {
    window.setTimeout(() => ui.show('title'), 220)
  }
  // Read-only test & debug inspection hook for Playwright E2E smoke test.
  ;(window as unknown as { __game: unknown }).__game = {
    game: g,
    ui,
    input,
    save,
    audio,
    voiceController,
    roomClient,
    env: detectBrowserEnv(),
  }
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

boot().catch(err => {
  console.error(err)
  const errBox = document.querySelector<HTMLElement>('.boot-error')
  const errMsg = document.querySelector<HTMLElement>('.boot-error-msg')
  if (errBox && errMsg) {
    errBox.classList.remove('is-hidden')
    errMsg.textContent = `3D 场景初始化失败：${String((err as Error)?.message ?? err).replace(/[<>&]/g, '')}`
  } else {
    const el = document.getElementById('ui')
    if (el) el.innerHTML = `<div class="fatal">3D 场景启动失败：${String((err as Error)?.message ?? err).replace(/[<>&]/g, '')}</div>`
  }
})
