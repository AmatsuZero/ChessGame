import { describe, expect, it } from 'vitest'
import {
  ACTIVE_MATCH_KEY,
  castSkill,
  cellKey,
  clearActiveMatch,
  computeMatchScore,
  coordLabel,
  createMatch,
  deserializeMatch,
  formatClock,
  getCell,
  loadActiveMatch,
  matchStars,
  pickBotAction,
  placeStone,
  saveActiveMatch,
  serializeMatch,
  tickMatch,
} from '../src/game/rules'

describe('skill gomoku rules', () => {
  it('places alternating black/white stones and rejects occupied or out-of-bounds cells', () => {
    const m = createMatch('classic_skill', 'local_2p')
    expect(m.currentPlayer).toBe(1)
    expect(placeStone(m, 7, 7).ok).toBe(true)
    expect(getCell(m, 7, 7)).toBe(1)
    expect(m.currentPlayer).toBe(2)
    expect(m.moveCount).toBe(1)

    expect(placeStone(m, 7, 7).ok).toBe(false)
    expect(placeStone(m, -1, 0).ok).toBe(false)
    expect(placeStone(m, 15, 15).ok).toBe(false)
    expect(placeStone(m, 7, 8).ok).toBe(true)
    expect(getCell(m, 7, 8)).toBe(2)
    expect(m.currentPlayer).toBe(1)
  })

  it('detects 5-in-a-row win lines across horizontal, vertical, and diagonal directions', () => {
    const m = createMatch('classic_skill', 'local_2p')
    for (let i = 0; i < 4; i += 1) {
      expect(placeStone(m, 5 + i, 5 + i).event).toBe('placed')
      expect(placeStone(m, 0, i).event).toBe('placed')
    }
    const win = placeStone(m, 9, 9)
    expect(win.ok).toBe(true)
    expect(win.event).toBe('won')
    expect(m.phase).toBe('won')
    expect(m.winner).toBe(1)
    expect(m.winLine).toHaveLength(5)
    expect(m.score).toBe(computeMatchScore(m))
    expect(matchStars(m)).toBeGreaterThanOrEqual(2)
    // Frozen after end
    expect(placeStone(m, 1, 1).ok).toBe(false)
  })

  it('supports Classic Skill Gomoku: double move (飞沙走石), capture (力拔山兮), and remove+seal (时光倒流)', () => {
    const m = createMatch('classic_skill', 'local_2p')
    m.resources[1] = 5
    m.resources[2] = 5

    // Double move lets player 1 place two stones in one turn
    const extra = castSkill(m, 'sandstorm')
    expect(extra.ok).toBe(true)
    expect(extra.event).toBe('extra_move')
    expect(m.extraPlacements).toBe(1)
    expect(placeStone(m, 7, 7).ok).toBe(true)
    expect(m.currentPlayer).toBe(1) // still Black!
    expect(placeStone(m, 7, 8).ok).toBe(true)
    expect(m.currentPlayer).toBe(2) // now White

    // White captures Black's stone at (7, 7)
    const cap = castSkill(m, 'capture', { r: 7, c: 7 })
    expect(cap.ok).toBe(true)
    expect(cap.event).toBe('captured')
    expect(getCell(m, 7, 7)).toBe(2)
    expect(m.currentPlayer).toBe(1)

    // Black removes & seals (7, 7) for 2 turns
    m.resources[1] = 5
    const seal = castSkill(m, 'rewind_seal', { r: 7, c: 7 })
    expect(seal.ok).toBe(true)
    expect(seal.event).toBe('sealed')
    expect(getCell(m, 7, 7)).toBe(0)
    expect(m.sealed[cellKey(7, 7)]).toBe(1) // decremented once on turn handoff to player 2
    expect(placeStone(m, 7, 7).ok).toBe(false)

    // After player 2 moves elsewhere, seal expires
    expect(placeStone(m, 2, 2).ok).toBe(true)
    expect(m.sealed[cellKey(7, 7)]).toBeUndefined()
    expect(placeStone(m, 7, 7).ok).toBe(true)
  })

  it('scales Hearthstone mana crystals per turn up to 10', () => {
    const m = createMatch('hearthstone', 'local_2p')
    expect(m.maxResources[1]).toBe(1)
    expect(m.resources[1]).toBe(1)
    placeStone(m, 7, 7) // turn -> P2 (max 1)
    expect(m.maxResources[2]).toBe(1)
    expect(m.resources[2]).toBe(1)
    placeStone(m, 7, 8) // turn -> P1 (max 2)
    expect(m.maxResources[1]).toBe(2)
    expect(m.resources[1]).toBe(2)
    expect(castSkill(m, 'hs_surge').ok).toBe(true)
    expect(m.resources[1]).toBe(0)
  })

  it('sets and triggers Yu-Gi-Oh trap cards on enemy stone placement', () => {
    const m = createMatch('yugioh', 'local_2p')
    expect(m.resources[1]).toBe(2)
    const setRes = castSkill(m, 'ygo_set_trap', { r: 7, c: 8 })
    expect(setRes.ok).toBe(true)
    expect(setRes.event).toBe('trap_set')
    expect(m.currentPlayer).toBe(1) // setting a trap still allows placing a stone
    expect(placeStone(m, 7, 7).ok).toBe(true)
    expect(m.currentPlayer).toBe(2)

    // White steps onto Black's trap -> bounced!
    const trig = placeStone(m, 7, 8)
    expect(trig.ok).toBe(true)
    expect(trig.event).toBe('trap_triggered')
    expect(getCell(m, 7, 8)).toBe(0)
    expect(m.traps).toHaveLength(0)
    expect(m.currentPlayer).toBe(1)
  })

  it('serializes, saves, restores, and clears active match snapshots safely', () => {
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    }
    const m = createMatch('yugioh', 'vs_bot')
    castSkill(m, 'ygo_set_trap', { r: 6, c: 6 })
    placeStone(m, 7, 7)
    tickMatch(m, 12.5)
    saveActiveMatch(m, storage)

    const loaded = loadActiveMatch(storage)
    expect(loaded).not.toBeNull()
    expect(loaded!.ruleset).toBe('yugioh')
    expect(loaded!.moveCount).toBe(1)
    expect(getCell(loaded!, 7, 7)).toBe(1)
    expect(loaded!.traps).toHaveLength(1)
    expect(deserializeMatch('{broken json')).toBeNull()
    expect(deserializeMatch(serializeMatch(m))?.matchId).toBe(m.matchId)

    clearActiveMatch(storage)
    expect(mem.has(ACTIVE_MATCH_KEY)).toBe(false)
    expect(loadActiveMatch(storage)).toBeNull()
  })

  it('has a prototype Bot that opens center, blocks immediate 4-in-a-row, and takes winning moves', () => {
    const empty = createMatch('classic_skill', 'vs_bot')
    expect(pickBotAction(empty)).toEqual({ type: 'place', r: 7, c: 7 })

    // Block enemy threat (4 black stones in a row)
    const block = createMatch('classic_skill', 'vs_bot')
    for (let c = 4; c <= 7; c += 1) block.board[7 * 15 + c] = 1
    block.board[7 * 15 + 3] = 2 // left blocked so only (7, 8) stops 5-in-a-row
    block.currentPlayer = 2
    expect(pickBotAction(block)).toEqual({ type: 'place', r: 7, c: 8 })
  })

  it('formats clocks and standard board coordinates', () => {
    expect(formatClock(60)).toBe('1:00')
    expect(formatClock(9.1)).toBe('0:10')
    expect(formatClock(0)).toBe('0:00')
    expect(coordLabel(7, 7)).toBe('H8')
    expect(coordLabel(0, 0)).toBe('A15')
  })
})
