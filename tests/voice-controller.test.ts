import { describe, expect, it, vi } from 'vitest'
import {
  castSkill,
  createMatch,
  placeStone,
  surrenderMatch,
  undoMatch,
  canUndoMatch,
  isBotTurnState,
  type ActionFeedback,
  type Coord,
  type MatchMode,
  type MatchOptions,
  type MatchState,
  type RulesetId,
} from '../src/game/rules'
import type { CameraPreset } from '../src/game/camera'
import type { BoardThemePresetId, BoardThemeSelection } from '../src/game/themes'
import { VoiceCommandController, type VoiceGameHost } from '../src/voice/controller'
import { VOICE_PROTOCOL_VERSION, type VoiceGameEvent, type VoiceGameState } from '../src/voice/protocol'

function createMockHost(ruleset: RulesetId = 'classic_skill', matchMode: MatchMode = 'vs_bot') {
  let screen = 'hud'
  let mode: 'attract' | 'playing' | 'paused' | 'ended' = 'playing'
  let match: MatchState = createMatch(ruleset, matchMode)
  let activeSkillId: string | null = null
  let cameraPreset: CameraPreset = 'classic'
  let boardTheme: BoardThemeSelection = 'auto'
  let muted = false
  const banners: string[] = []
  let errorSfxCount = 0

  const host: VoiceGameHost = {
    getScreen: () => screen,
    getMode: () => mode,
    getMatch: () => match,
    getActiveSkillId: () => activeSkillId,
    isBotTurn: () => isBotTurnState(match),
    getCameraPreset: () => cameraPreset,
    getBoardTheme: () => boardTheme,
    getEffectiveBoardTheme: (): BoardThemePresetId | 'custom' =>
      boardTheme === 'custom'
        ? 'custom'
        : boardTheme === 'auto'
          ? 'kaya_teahouse'
          : boardTheme,
    isMuted: () => muted,
    castSkillDirect: (skillId: string, target?: Coord): ActionFeedback => {
      const fb = castSkill(match, skillId, target)
      if (fb.ok) activeSkillId = null
      return fb
    },
    armSkill: (skillId: string) => {
      activeSkillId = skillId
      return { ok: true }
    },
    cancelSkill: () => {
      if (!activeSkillId) return false
      activeSkillId = null
      return true
    },
    interactCell: (r: number, c: number): ActionFeedback => {
      if (activeSkillId) {
        const fb = castSkill(match, activeSkillId, { r, c })
        if (fb.ok) activeSkillId = null
        return fb
      }
      return placeStone(match, r, c)
    },
    setCameraPreset: preset => {
      if (preset === 'next') {
        const order: CameraPreset[] = ['classic', 'top', 'low']
        cameraPreset = order[(order.indexOf(cameraPreset) + 1) % order.length]
      } else {
        cameraPreset = preset
      }
      return cameraPreset
    },
    setBoardTheme: theme => {
      boardTheme = theme
    },
    setMuted: m => {
      muted = m
    },
    pause: () => {
      if (mode === 'playing') {
        mode = 'paused'
        screen = 'pause'
      }
    },
    resume: () => {
      if (mode === 'paused') {
        mode = 'playing'
        screen = 'hud'
      }
    },
    startMatch: (nextRuleset, nextMode, options?: MatchOptions) => {
      match = createMatch(nextRuleset, nextMode, undefined, options)
      activeSkillId = null
      mode = 'playing'
      screen = 'hud'
    },
    restartMatch: () => {
      match = createMatch(match.ruleset, match.matchMode)
      activeSkillId = null
      mode = 'playing'
      screen = 'hud'
    },
    undo: () => undoMatch(match),
    canUndo: () => canUndoMatch(match),
    surrender: () => {
      const fb = surrenderMatch(match)
      if (fb.ok) mode = 'ended'
      return fb
    },
    notifyBanner: text => banners.push(text),
    playErrorSfx: () => {
      errorSfxCount += 1
    },
  }

  return {
    host,
    setMode: (m: 'attract' | 'playing' | 'paused' | 'ended') => {
      mode = m
    },
    getMatch: () => match,
    getActiveSkillId: () => activeSkillId,
    banners,
    getErrorSfxCount: () => errorSfxCount,
  }
}

describe('VoiceCommandController skill & match actions', () => {
  it('casts instant skill immediately via voice.utterance and deducts resource', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    env.getMatch().resources[1] = 4
    const ctrl = new VoiceCommandController(env.host)

    const res = ctrl.api.speak('请发动飞沙走石！')
    expect(res.ok).toBe(true)
    expect(res.code).toBe('OK')
    expect(res.action).toBe('skill.cast')
    expect(res.matched?.alias).toBe('飞沙走石')
    expect(env.getMatch().extraPlacements).toBe(1)
    expect(env.getMatch().resources[1]).toBe(0) // 4 - 4
  })

  it('arms targeted skill idempotently and supports skill.cancel', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    env.getMatch().resources[1] = 4
    const ctrl = new VoiceCommandController(env.host)
    const events: VoiceGameEvent[] = []
    ctrl.subscribe(ev => events.push(ev))

    const first = ctrl.api.speak('力拔山兮')
    expect(first.ok).toBe(true)
    expect((first.data as { phase: string }).phase).toBe('armed')
    expect(env.getActiveSkillId()).toBe('capture')
    expect(events.some(e => e.type === 'skill_armed')).toBe(true)

    // Speaking the same skill again stays armed (never accidentally cancels!)
    const second = ctrl.api.speak('力拔山兮')
    expect(second.ok).toBe(true)
    expect((second.data as { phase: string }).phase).toBe('armed')
    expect(env.getActiveSkillId()).toBe('capture')

    // Cancelling clears activeSkillId
    const cancel = ctrl.api.speak('取消选格')
    expect(cancel.ok).toBe(true)
    expect(env.getActiveSkillId()).toBeNull()
    expect(events.some(e => e.type === 'skill_cancelled')).toBe(true)

    // Cancelling again returns NO_ACTIVE_SKILL
    const cancelAgain = ctrl.execute({ action: 'skill.cancel' })
    expect(cancelAgain.ok).toBe(false)
    expect(cancelAgain.code).toBe('NO_ACTIVE_SKILL')
  })

  it('enforces cross-ruleset, resource, and bot-turn guards', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    const ctrl = new VoiceCommandController(env.host)

    // Cross-ruleset skill
    const wrongRule = ctrl.api.speak('冰霜新星')
    expect(wrongRule.ok).toBe(false)
    expect(wrongRule.code).toBe('SKILL_NOT_IN_RULESET')

    // Insufficient resource (sandstorm costs 4, black starts with 2)
    const noMana = ctrl.api.speak('飞沙走石')
    expect(noMana.ok).toBe(false)
    expect(noMana.code).toBe('INSUFFICIENT_RESOURCE')

    // Bot turn rejection
    env.getMatch().currentPlayer = 2
    const botTurn = ctrl.api.speak('飞沙走石')
    expect(botTurn.ok).toBe(false)
    expect(botTurn.code).toBe('NOT_PLAYER_TURN')
  })

  it('supports one-step targeted skill.cast and explicit board.place for external AI apps', () => {
    const env = createMockHost('classic_skill', 'local_2p')
    const ctrl = new VoiceCommandController(env.host)

    // Place Black at H8, White at H9
    const p1 = ctrl.execute({ action: 'board.place', coord: 'H8' })
    expect(p1.ok).toBe(true)
    const p2 = ctrl.execute({ action: 'board.place', coord: 'H9' })
    expect(p2.ok).toBe(true)

    // Now Black's turn with enough resource to cast capture on H9 in one step
    env.getMatch().resources[1] = 4
    const cast = ctrl.execute({ action: 'skill.cast', skillId: 'capture', target: 'H9' })
    expect(cast.ok).toBe(true)
    expect((cast.data as { phase: string; coord: string }).phase).toBe('cast')
    expect((cast.data as { coord: string }).coord).toBe('H9')

    const state = ctrl.api.getState({ includeBoard: true })
    expect(state.board?.black).toContain('H8')
    expect(state.board?.black).toContain('H9')
    expect(state.board?.white).not.toContain('H9')
  })

  it('guards match.start and match.restart unless force: true is passed', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    const ctrl = new VoiceCommandController(env.host)

    const blockedStart = ctrl.execute({ action: 'match.start', ruleset: 'hearthstone' })
    expect(blockedStart.ok).toBe(false)
    expect(blockedStart.code).toBe('MATCH_IN_PROGRESS')

    const forcedStart = ctrl.execute({ action: 'match.start', ruleset: 'hearthstone', force: true })
    expect(forcedStart.ok).toBe(true)
    expect(env.getMatch().ruleset).toBe('hearthstone')

    const blockedRestart = ctrl.execute({ action: 'match.restart' })
    expect(blockedRestart.ok).toBe(false)
    expect(blockedRestart.code).toBe('MATCH_IN_PROGRESS')

    const forcedRestart = ctrl.execute({ action: 'match.restart', force: true })
    expect(forcedRestart.ok).toBe(true)
  })

  it('handles camera, theme, audio mute, pause, and resume commands', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    const ctrl = new VoiceCommandController(env.host)

    expect(ctrl.api.speak('俯视视角').ok).toBe(true)
    expect(env.host.getCameraPreset()).toBe('top')

    expect(ctrl.api.speak('水墨青玉').ok).toBe(true)
    expect(env.host.getBoardTheme()).toBe('jade_ink')

    expect(ctrl.api.speak('全部静音').ok).toBe(true)
    expect(env.host.isMuted()).toBe(true)

    expect(ctrl.api.speak('取消静音').ok).toBe(true)
    expect(env.host.isMuted()).toBe(false)

    expect(ctrl.api.speak('暂停对局').ok).toBe(true)
    expect(env.host.getMode()).toBe('paused')

    expect(ctrl.api.speak('继续对局').ok).toBe(true)
    expect(env.host.getMode()).toBe('playing')
  })

  it('enforces Classic 1-skill/turn, cooldown, Hearthstone hand, undo, and guarded surrender', () => {
    const env = createMockHost('classic_skill', 'local_2p')
    const match = env.getMatch()
    match.resources[1] = 6
    const ctrl = new VoiceCommandController(env.host)

    // Place two moves so undo has history, then test voice undo
    expect(ctrl.execute({ action: 'board.place', coord: 'H8' }).ok).toBe(true)
    expect(ctrl.execute({ action: 'board.place', coord: 'H9' }).ok).toBe(true)
    const undoRes = ctrl.api.speak('悔棋')
    expect(undoRes.ok).toBe(true)
    expect(undoRes.action).toBe('match.undo')
    expect(match.moveCount).toBe(1)

    // Classic 1-skill-per-turn cap
    match.currentPlayer = 1
    match.resources[1] = 6
    expect(ctrl.api.speak('飞沙走石').ok).toBe(true)
    const secondSkill = ctrl.api.speak('时光倒流')
    expect(secondSkill.ok).toBe(false)
    expect(secondSkill.code).toBe('SKILL_LIMIT_REACHED')

    // Surrender requires force: true
    const blockedSurrender = ctrl.execute({ action: 'match.surrender' })
    expect(blockedSurrender.ok).toBe(false)
    expect(blockedSurrender.code).toBe('MATCH_IN_PROGRESS')
    const forcedSurrender = ctrl.execute({ action: 'match.surrender', force: true })
    expect(forcedSurrender.ok).toBe(true)
    expect(match.endedBy).toBe('surrender')

    // Hearthstone hand check: NOT_IN_HAND when spell not currently drawn
    const hsStart = ctrl.execute({
      action: 'match.start',
      ruleset: 'hearthstone',
      matchMode: 'vs_bot',
      force: true,
    })
    expect(hsStart.ok).toBe(true)
    env.getMatch().hands[1] = ['hs_surge']
    env.getMatch().resources[1] = 10
    const notInHand = ctrl.api.speak('烈焰风暴')
    expect(notInHand.ok).toBe(false)
    expect(notInHand.code).toBe('NOT_IN_HAND')
  })
})

describe('VoiceCommandController viewer-consistent hidden-trap redaction', () => {
  it('never leaks opponent hidden traps across board, history, or skill_cast events in vs_bot', () => {
    const env = createMockHost('yugioh', 'vs_bot')
    const match = env.getMatch()
    match.resources[1] = 6
    match.resources[2] = 6
    // Player 1 sets a trap at H8 (r:7, c:7)
    expect(castSkill(match, 'ygo_set_trap', { r: 7, c: 7 }).ok).toBe(true)
    // Switch to Bot (Player 2) and set a hidden trap at G8 (r:7, c:6)
    match.currentPlayer = 2
    expect(castSkill(match, 'ygo_set_trap', { r: 7, c: 6 }).ok).toBe(true)

    const ctrl = new VoiceCommandController(env.host)

    // Even during player 2's turn in vs_bot, viewer is pinned to human player 1
    const state: VoiceGameState = ctrl.api.getState({ includeBoard: true, includeHistory: true })
    expect(state.viewer).toBe(1)
    expect(state.board?.visibleTraps).toEqual([{ coord: 'H8', owner: 1, kind: 'bounce' }])

    const p1HistoryTrap = state.history?.find(h => h.skillId === 'ygo_set_trap' && h.player === 1)
    const p2HistoryTrap = state.history?.find(h => h.skillId === 'ygo_set_trap' && h.player === 2)
    expect(p1HistoryTrap?.coord).toBe('H8')
    expect(p2HistoryTrap?.coord).toBeUndefined()

    // Event emission also redacts opponent trap coordinates
    const received: VoiceGameEvent[] = []
    ctrl.subscribe(ev => received.push(ev))
    ctrl.emit('skill_cast', { actor: 2, skillId: 'ygo_set_trap', coord: 'G8', r: 7, c: 6 })
    ctrl.emit('skill_cast', { actor: 1, skillId: 'ygo_set_trap', coord: 'H8', r: 7, c: 7 })
    ctrl.emit('skill_cast', { actor: 2, skillId: 'ygo_mind_trap', coord: 'F8', r: 7, c: 5 })

    expect(received[0].payload.coord).toBeUndefined()
    expect(received[0].payload.r).toBeUndefined()
    expect(received[0].payload.c).toBeUndefined()
    expect(received[1].payload.coord).toBe('H8')
    expect(received[2].payload.coord).toBeUndefined()
  })

  it('respects humanSide: 2 (White human vs Black AI) when redacting traps', () => {
    const env = createMockHost('yugioh', 'vs_bot')
    const ctrl = new VoiceCommandController(env.host)
    expect(
      ctrl.execute({
        action: 'match.start',
        ruleset: 'yugioh',
        matchMode: 'vs_bot',
        humanSide: 2,
        force: true,
      }).ok,
    ).toBe(true)
    const match = env.getMatch()
    match.resources[1] = 6
    match.resources[2] = 6
    // Black AI sets mind trap at H8
    expect(castSkill(match, 'ygo_mind_trap', { r: 7, c: 7 }).ok).toBe(true)
    // White human sets bounce trap at G8
    match.currentPlayer = 2
    expect(castSkill(match, 'ygo_set_trap', { r: 7, c: 6 }).ok).toBe(true)

    const state = ctrl.api.getState({ includeBoard: true, includeHistory: true })
    expect(state.viewer).toBe(2)
    expect(state.board?.visibleTraps).toEqual([{ coord: 'G8', owner: 2, kind: 'bounce' }])
    expect(state.history?.find(h => h.skillId === 'ygo_mind_trap' && h.player === 1)?.coord).toBeUndefined()
  })

  it('tracks currentPlayer as viewer in local_2p hotseat mode', () => {
    const env = createMockHost('yugioh', 'local_2p')
    const match = env.getMatch()
    match.resources[1] = 6
    match.resources[2] = 6
    expect(castSkill(match, 'ygo_set_trap', { r: 7, c: 7 }).ok).toBe(true) // P1 -> H8
    match.currentPlayer = 2
    expect(castSkill(match, 'ygo_set_trap', { r: 7, c: 6 }).ok).toBe(true) // P2 -> G8

    const ctrl = new VoiceCommandController(env.host)
    // Current player is 2 -> sees only G8, never P1's H8
    const p2View = ctrl.api.getState({ includeBoard: true, includeHistory: true })
    expect(p2View.viewer).toBe(2)
    expect(p2View.board?.visibleTraps).toEqual([{ coord: 'G8', owner: 2, kind: 'bounce' }])
    expect(p2View.history?.find(h => h.player === 1 && h.skillId === 'ygo_set_trap')?.coord).toBeUndefined()
    expect(p2View.history?.find(h => h.player === 2 && h.skillId === 'ygo_set_trap')?.coord).toBe('G8')
  })
})

describe('VoiceCommandController window & postMessage bridge', () => {
  it('mounts window.gomokuVoice and replies to correlated postMessage commands', () => {
    const env = createMockHost('classic_skill', 'vs_bot')
    env.getMatch().resources[1] = 4
    const ctrl = new VoiceCommandController(env.host)

    const listeners: Array<(ev: MessageEvent) => void> = []
    const fakeWindow = {
      addEventListener: vi.fn((type: string, fn: (ev: MessageEvent) => void) => {
        if (type === 'message') listeners.push(fn)
      }),
      removeEventListener: vi.fn(),
    } as unknown as Window

    const detach = ctrl.attachWindowBridge(fakeWindow)
    expect((fakeWindow as unknown as { gomokuVoice: unknown }).gomokuVoice).toBe(ctrl.api)

    const replyPostMessage = vi.fn()
    const fakeSource = { postMessage: replyPostMessage } as unknown as MessageEventSource
    listeners[0]({
      data: {
        protocol: VOICE_PROTOCOL_VERSION,
        kind: 'command',
        requestId: 'app-req-42',
        command: { action: 'voice.utterance', text: '飞沙走石' },
      },
      origin: 'https://voice-app.local',
      source: fakeSource,
    } as MessageEvent)

    expect(replyPostMessage).toHaveBeenCalledTimes(1)
    const [replyPayload, targetOrigin] = replyPostMessage.mock.calls[0]
    expect(targetOrigin).toBe('https://voice-app.local')
    expect(replyPayload.protocol).toBe(VOICE_PROTOCOL_VERSION)
    expect(replyPayload.kind).toBe('response')
    expect(replyPayload.requestId).toBe('app-req-42')
    expect(replyPayload.response.ok).toBe(true)
    expect(replyPayload.response.action).toBe('skill.cast')

    detach()
    expect((fakeWindow as unknown as { gomokuVoice?: unknown }).gomokuVoice).toBeUndefined()
  })
})
