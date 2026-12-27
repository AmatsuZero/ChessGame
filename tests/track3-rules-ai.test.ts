import { describe, expect, it } from 'vitest'
import {
  canPlaceStone,
  canUndoMatch,
  castSkill,
  cellIndex,
  checkBlackForbiddenMove,
  createMatch,
  deserializeMatch,
  getCell,
  getSkillCooldown,
  HEARTHSTONE_MAX_HAND,
  isShielded,
  pickBotAction,
  placeStone,
  resolveTurnTimeout,
  serializeMatch,
  surrenderMatch,
  undoMatch,
  type BotDifficulty,
  type RulesetId,
} from '../src/game/rules'

describe('Track 3 — Classic Skill cooldowns, 1-skill/turn & Black forbidden moves', () => {
  it('enforces 1-skill-per-turn cap and independent cooldown ticking', () => {
    const m = createMatch('classic_skill', 'local_2p')
    expect(m.resources).toEqual({ 1: 2, 2: 2 })
    expect(m.maxResources).toEqual({ 1: 6, 2: 6 })
    m.resources[1] = 6
    placeStone(m, 7, 7) // B
    placeStone(m, 7, 8) // W
    m.resources[1] = 6

    const first = castSkill(m, 'sandstorm')
    expect(first.ok).toBe(true)
    expect(getSkillCooldown(m, 1, 'sandstorm')).toBe(3)

    // Cannot cast a second skill on the same turn
    const second = castSkill(m, 'rewind_seal', { r: 7, c: 8 })
    expect(second.ok).toBe(false)
    expect(second.reason).toContain('每回合最多发动 1 次技能')

    // Finish Black's double move and White's turn -> Black's turn starts, sandstorm CD ticks down by 1
    expect(placeStone(m, 6, 7).ok).toBe(true)
    expect(placeStone(m, 6, 6).ok).toBe(true)
    expect(placeStone(m, 5, 5).ok).toBe(true) // White
    expect(m.currentPlayer).toBe(1)
    expect(getSkillCooldown(m, 1, 'sandstorm')).toBe(2)

    // Still on cooldown -> rejected
    m.resources[1] = 6
    expect(castSkill(m, 'sandstorm').ok).toBe(false)
  })

  it('detects Black overline, 4-4, and 3-3 forbidden moves while letting exact-5 win override', () => {
    // 1. Overline (6 in a row): B at (7,4)(7,5)(7,7)(7,8)(7,9), placing (7,6) makes 6 -> forbidden!
    const mOver = createMatch('classic_skill', 'local_2p', undefined, { forbiddenMoves: true })
    for (const c of [4, 5, 7, 8, 9]) mOver.board[cellIndex(7, c)] = 1
    const overCheck = checkBlackForbiddenMove(mOver.board, 7, 6)
    expect(overCheck.forbidden).toBe(true)
    expect(overCheck.kind).toBe('overline')
    expect(canPlaceStone(mOver, 7, 6).ok).toBe(false)
    // White is never forbidden
    mOver.currentPlayer = 2
    for (const c of [4, 5, 7, 8, 9]) mOver.board[cellIndex(7, c)] = 2
    expect(canPlaceStone(mOver, 7, 6).ok).toBe(true)

    // 2. Exact-5 override: (7,6) completes exact 5 horizontally AND creates 3-3 vertically -> allowed!
    const mExact5 = createMatch('classic_skill', 'local_2p', undefined, { forbiddenMoves: true })
    for (const c of [2, 3, 4, 5]) mExact5.board[cellIndex(7, c)] = 1
    for (const r of [5, 6]) mExact5.board[cellIndex(r, 6)] = 1
    expect(checkBlackForbiddenMove(mExact5.board, 7, 6).forbidden).toBe(false)
    expect(placeStone(mExact5, 7, 6).event).toBe('won')

    // 3. Double-four (4-4): two perpendicular open/half-open 4s intersecting at (7,7)
    const m44 = createMatch('classic_skill', 'local_2p', undefined, { forbiddenMoves: true })
    for (const c of [4, 5, 6]) m44.board[cellIndex(7, c)] = 1
    for (const r of [4, 5, 6]) m44.board[cellIndex(r, 7)] = 1
    const check44 = checkBlackForbiddenMove(m44.board, 7, 7)
    expect(check44.forbidden).toBe(true)
    expect(check44.kind).toBe('double_four')
    expect(placeStone(m44, 7, 7).ok).toBe(false)

    // 4. Double open-three (3-3): two perpendicular open 3s intersecting at (7,7)
    const m33 = createMatch('classic_skill', 'local_2p', undefined, { forbiddenMoves: true })
    for (const c of [5, 6]) m33.board[cellIndex(7, c)] = 1
    for (const r of [5, 6]) m33.board[cellIndex(r, 7)] = 1
    const check33 = checkBlackForbiddenMove(m33.board, 7, 7)
    expect(check33.forbidden).toBe(true)
    expect(check33.kind).toBe('double_three')
    expect(placeStone(m33, 7, 7).ok).toBe(false)

    // Disabled toggle allows the same 3-3 move
    m33.forbiddenMoves = false
    expect(placeStone(m33, 7, 7).ok).toBe(true)
  })
})

describe('Track 3 — Hearthstone mini-deck, hand draw & new spells', () => {
  it('deals 3 opening hand cards (including guaranteed hs_surge) from an 18-card deck and draws 1 per turn up to 5', () => {
    const m = createMatch('hearthstone', 'local_2p')
    expect(m.hands[1]).toHaveLength(3)
    expect(m.hands[2]).toHaveLength(3)
    expect(m.hands[1]).toContain('hs_surge')
    expect(m.hands[2]).toContain('hs_surge')
    expect(m.decks[1]).toHaveLength(15)
    expect(m.decks[2]).toHaveLength(15)

    // Playing turns draws 1 card per turn and caps hand at 5
    placeStone(m, 7, 7) // B -> W starts turn and draws 1 (now 4)
    expect(m.hands[2]).toHaveLength(4)
    placeStone(m, 7, 8) // W -> B starts turn and draws 1 (now 4)
    expect(m.hands[1]).toHaveLength(4)
    placeStone(m, 6, 7) // B -> W draws to 5
    expect(m.hands[2]).toHaveLength(5)
    placeStone(m, 6, 8) // W -> B draws to 5
    expect(m.hands[1]).toHaveLength(5)
    placeStone(m, 5, 7) // B -> W hand already 5, never exceeds cap
    expect(m.hands[2].length).toBeLessThanOrEqual(HEARTHSTONE_MAX_HAND)
  })

  it('supports hs_arcane_intellect draw, hs_divine_shield protection, and hs_flamestrike AoE clear', () => {
    const m = createMatch('hearthstone', 'local_2p')
    m.board[cellIndex(7, 7)] = 1
    m.board[cellIndex(7, 8)] = 2
    m.board[cellIndex(7, 9)] = 2
    m.board[cellIndex(6, 8)] = 2
    m.board[cellIndex(8, 8)] = 2

    // 1. Arcane Intellect draws 2 cards into hand and goes to discard
    m.hands[1] = ['hs_arcane_intellect', 'hs_divine_shield']
    m.resources[1] = 10
    const drawRes = castSkill(m, 'hs_arcane_intellect')
    expect(drawRes.ok).toBe(true)
    expect(drawRes.event).toBe('cards_drawn')
    expect(drawRes.drawnCards).toHaveLength(2)
    expect(m.hands[1]).toHaveLength(3) // 2 - 1 + 2

    // 2. Divine Shield protects own stone (7,7) from enemy capture / frost seal / flamestrike
    const shRes = castSkill(m, 'hs_divine_shield', { r: 7, c: 7 })
    expect(shRes.ok).toBe(true)
    expect(shRes.event).toBe('shielded')
    expect(isShielded(m, 7, 7)).toBe(true)

    m.currentPlayer = 2
    m.hands[2] = ['hs_polymorph', 'hs_frost_seal', 'hs_flamestrike']
    m.resources[2] = 10
    expect(castSkill(m, 'hs_polymorph', { r: 7, c: 7 }).ok).toBe(false)
    expect(castSkill(m, 'hs_frost_seal', { r: 7, c: 7 }).ok).toBe(false)
    expect(castSkill(m, 'hs_flamestrike', { r: 7, c: 7 }).ok).toBe(false) // only target is shielded!

    // 3. Flamestrike on (7,8) clears at most 3 unshielded enemy stones in 5-cell '+' cross
    m.currentPlayer = 1
    m.hands[1] = ['hs_flamestrike']
    m.resources[1] = 10
    const aoe = castSkill(m, 'hs_flamestrike', { r: 7, c: 8 })
    expect(aoe.ok).toBe(true)
    expect(aoe.event).toBe('aoe_cleared')
    expect(aoe.affectedCoords).toHaveLength(3)
    expect(getCell(m, 7, 8)).toBe(0) // center cleared first
    expect(getCell(m, 7, 7)).toBe(1) // own stone untouched
  })
})

describe('Track 3 — Yu-Gi-Oh! dual traps (bounce + mind-control) & Cyclone sweep', () => {
  it('converts opponent stone on mind-control trap and can trigger an immediate counter-win', () => {
    const m = createMatch('yugioh', 'local_2p')
    // Black has 4 stones in a row at (7,3)..(7,6), sets Mind-Control trap at (7,7)!
    for (const c of [3, 4, 5, 6]) m.board[cellIndex(7, c)] = 1
    m.resources[1] = 6
    const setRes = castSkill(m, 'ygo_mind_trap', { r: 7, c: 7 })
    expect(setRes.ok).toBe(true)
    expect(setRes.trapKind).toBe('mind_control')

    // White tries to block Black's winning spot (7,7) -> gets mind-controlled into Black's 5th stone!
    m.currentPlayer = 2
    const stepRes = placeStone(m, 7, 7)
    expect(stepRes.ok).toBe(true)
    expect(stepRes.event).toBe('won')
    expect(stepRes.trapKind).toBe('mind_control')
    expect(m.winner).toBe(1)
    expect(getCell(m, 7, 7)).toBe(1)
  })

  it('allows Cyclone to sweep a hidden enemy trap on an empty cell while rejecting empty non-trap cells', () => {
    const m = createMatch('yugioh', 'local_2p')
    m.resources[1] = 6
    m.resources[2] = 6
    expect(castSkill(m, 'ygo_mind_trap', { r: 7, c: 7 }).ok).toBe(true)

    m.currentPlayer = 2
    // Empty cell with NO enemy trap -> safely seals cell without leaking hidden trap positions
    const miss = castSkill(m, 'ygo_cyclone', { r: 3, c: 3 })
    expect(miss.ok).toBe(true)
    expect(miss.event).toBe('sealed')
    expect(m.traps).toHaveLength(1)

    // Give White another turn and sweep the actual hidden trap cell -> swept!
    m.currentPlayer = 2
    m.resources[2] = 6
    // Empty cell with enemy hidden trap -> swept!
    const sweep = castSkill(m, 'ygo_cyclone', { r: 7, c: 7 })
    expect(sweep.ok).toBe(true)
    expect(sweep.event).toBe('trap_swept')
    expect(m.traps).toHaveLength(0)
  })
})

describe('Track 3 — Undo, Surrender, Timeout Auto-Move & Snapshot Compatibility', () => {
  it('undoes a full human+AI turn pair in vs_bot and restores board, resources, and hand', () => {
    const m = createMatch('hearthstone', 'vs_bot', undefined, { botDifficulty: 'standard', humanSide: 1 })
    const initialHand = [...m.hands[1]]
    const initialDeck = m.decks[1].length
    expect(canUndoMatch(m)).toBe(false)

    // Human plays (7,7), then Bot plays (7,8)
    expect(placeStone(m, 7, 7).ok).toBe(true)
    expect(placeStone(m, 7, 8).ok).toBe(true)
    expect(m.moveCount).toBe(2)
    expect(m.currentPlayer).toBe(1)
    expect(canUndoMatch(m)).toBe(true)

    const undone = undoMatch(m)
    expect(undone.ok).toBe(true)
    expect(m.moveCount).toBe(0)
    expect(m.currentPlayer).toBe(1)
    expect(getCell(m, 7, 7)).toBe(0)
    expect(getCell(m, 7, 8)).toBe(0)
    expect(m.hands[1]).toEqual(initialHand)
    expect(m.decks[1]).toHaveLength(initialDeck)
  })

  it('auto-places a legal stone on turn timeout and handles surrender cleanly', () => {
    const m = createMatch('classic_skill', 'vs_bot')
    m.turnTimeLeft = 0
    const timeoutRes = resolveTurnTimeout(m)
    expect(timeoutRes?.ok).toBe(true)
    expect(timeoutRes?.timedOut).toBe(true)
    expect(m.moveCount).toBe(1)
    expect(m.turnTimeLeft).toBe(m.turnDuration)

    const surr = surrenderMatch(m)
    expect(surr.ok).toBe(true)
    expect(surr.event).toBe('surrendered')
    expect(m.phase).toBe('won')
    expect(m.endedBy).toBe('surrender')
    expect(m.winner).toBe(2)
  })

  it('deserializes both current Track 3 snapshots and legacy v1 snapshots without crashing', () => {
    const m = createMatch('hearthstone', 'vs_bot', undefined, { botDifficulty: 'master', humanSide: 2 })
    placeStone(m, 7, 7)
    const restored = deserializeMatch(serializeMatch(m))
    expect(restored?.botDifficulty).toBe('master')
    expect(restored?.humanSide).toBe(2)
    expect(restored?.hands[1].length).toBeGreaterThan(0)

    // Strip Track 3 fields to simulate a Track 2 saved snapshot
    const legacyObj = JSON.parse(serializeMatch(m))
    delete legacyObj.shields
    delete legacyObj.cooldowns
    delete legacyObj.decks
    delete legacyObj.hands
    delete legacyObj.discards
    delete legacyObj.undoStack
    delete legacyObj.botDifficulty
    delete legacyObj.humanSide
    delete legacyObj.forbiddenMoves
    const legacyRestored = deserializeMatch(JSON.stringify(legacyObj))
    expect(legacyRestored).not.toBeNull()
    expect(legacyRestored?.botDifficulty).toBe('standard')
    expect(legacyRestored?.humanSide).toBe(1)
    expect(legacyRestored?.hands[1].length).toBeGreaterThan(0)
  })
})

describe('Track 3 — 3-Tier Skill-Aware AI', () => {
  it('takes immediate 5-in-a-row win across all difficulties and blocks enemy immediate wins on standard/master', () => {
    for (const diff of ['casual', 'standard', 'master'] as BotDifficulty[]) {
      const mWin = createMatch('classic_skill', 'vs_bot', undefined, { botDifficulty: diff })
      mWin.currentPlayer = 2
      for (const c of [4, 5, 6, 7]) mWin.board[cellIndex(7, c)] = 2
      const act = pickBotAction(mWin)
      expect(act?.type).toBe('place')
      if (act?.type === 'place') {
        expect(act.r).toBe(7)
        expect([3, 8]).toContain(act.c)
      }
    }

    for (const diff of ['standard', 'master'] as BotDifficulty[]) {
      const mBlock = createMatch('classic_skill', 'vs_bot', undefined, { botDifficulty: diff })
      mBlock.currentPlayer = 2
      mBlock.resources[2] = 0
      for (const c of [4, 5, 6, 7]) mBlock.board[cellIndex(7, c)] = 1
      mBlock.board[cellIndex(7, 3)] = 2 // one end already blocked -> MUST block (7,8)
      const act = pickBotAction(mBlock)
      expect(act).toEqual({ type: 'place', r: 7, c: 8 })
    }
  })

  it('uses capture skill to snatch an immediate 5-in-a-row victory', () => {
    const m = createMatch('classic_skill', 'vs_bot', undefined, { botDifficulty: 'standard' })
    m.currentPlayer = 2
    m.resources[2] = 4
    // White stones at (7,4)(7,5)(7,7)(7,8), Black blocking stone at (7,6) -> capturing (7,6) wins instantly!
    for (const c of [4, 5, 7, 8]) m.board[cellIndex(7, c)] = 2
    m.board[cellIndex(7, 6)] = 1
    const act = pickBotAction(m)
    expect(act).toEqual({ type: 'skill', skillId: 'capture', target: { r: 7, c: 6 } })
  })

  it('uses Hearthstone Flamestrike against a clustered enemy cross and Yu-Gi-Oh! trap setting tactically', () => {
    // Hearthstone Flamestrike against 3 clustered enemy stones
    const hs = createMatch('hearthstone', 'vs_bot', undefined, { botDifficulty: 'standard' })
    hs.currentPlayer = 2
    hs.resources[2] = 7
    hs.moveCount = 8
    hs.hands[2] = ['hs_flamestrike']
    hs.board[cellIndex(7, 7)] = 1
    hs.board[cellIndex(7, 8)] = 1
    hs.board[cellIndex(6, 7)] = 1
    hs.board[cellIndex(8, 7)] = 1
    const hsAct = pickBotAction(hs)
    expect(hsAct?.type).toBe('skill')
    if (hsAct?.type === 'skill') expect(hsAct.skillId).toBe('hs_flamestrike')

    // Yu-Gi-Oh! AI sets a trap when ahead on duel points with active center battle
    const ygo = createMatch('yugioh', 'vs_bot', undefined, { botDifficulty: 'master' })
    ygo.currentPlayer = 2
    ygo.resources[2] = 5
    ygo.moveCount = 4
    ygo.board[cellIndex(7, 7)] = 1
    ygo.board[cellIndex(7, 6)] = 1
    ygo.board[cellIndex(6, 7)] = 2
    ygo.board[cellIndex(8, 8)] = 2
    const ygoAct = pickBotAction(ygo)
    expect(ygoAct?.type).toBe('skill')
    if (ygoAct?.type === 'skill') {
      expect(['ygo_mind_trap', 'ygo_set_trap']).toContain(ygoAct.skillId)
    }
  })

  it('never chooses a Black forbidden move when AI plays Black with forbiddenMoves enabled', () => {
    const m = createMatch('classic_skill', 'vs_bot', undefined, {
      botDifficulty: 'master',
      humanSide: 2,
      forbiddenMoves: true,
    })
    m.currentPlayer = 1
    m.resources[1] = 0
    // Set up a tempting 3-3 fork at (7,7) that is forbidden for Black
    for (const c of [5, 6]) m.board[cellIndex(7, c)] = 1
    for (const r of [5, 6]) m.board[cellIndex(r, 7)] = 1
    const act = pickBotAction(m)
    expect(act?.type).toBe('place')
    if (act?.type === 'place') {
      expect(checkBlackForbiddenMove(m.board, act.r, act.c).forbidden).toBe(false)
      expect(placeStone(m, act.r, act.c).ok).toBe(true)
    }
  })

  it('executes valid multi-turn AI self-play across all 3 rulesets and 3 difficulties with zero illegal actions', () => {
    const rulesets: RulesetId[] = ['classic_skill', 'hearthstone', 'yugioh']
    const diffs: BotDifficulty[] = ['casual', 'standard', 'master']
    for (const ruleset of rulesets) {
      for (const diff of diffs) {
        const m = createMatch(ruleset, 'vs_bot', undefined, {
          botDifficulty: diff,
          forbiddenMoves: ruleset === 'classic_skill',
        })
        for (let step = 0; step < 16 && m.phase === 'playing'; step += 1) {
          const act = pickBotAction(m)
          expect(act, `${ruleset}/${diff} step ${step}`).not.toBeNull()
          if (!act) break
          const fb =
            act.type === 'skill'
              ? castSkill(m, act.skillId, act.target)
              : placeStone(m, act.r, act.c)
          expect(fb.ok, `${ruleset}/${diff} step ${step} failed: ${fb.reason}`).toBe(true)
        }
      }
    }
  })
})
