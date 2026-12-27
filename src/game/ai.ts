import {
  BOARD_SIZE,
  canCastSkill,
  canPlaceStone,
  cellIndex,
  evaluatePoint,
  findWinLineAt,
  getFlamestrikeTargets,
  hasNeighbor,
  HEARTHSTONE_MAX_HAND,
  isShielded,
  otherPlayer,
  RULESETS,
  type BotDifficulty,
  type Coord,
  type MatchState,
  type PlayerId,
} from './rules'

export type BotDecision =
  | { type: 'place'; r: number; c: number }
  | { type: 'skill'; skillId: string; target?: Coord }

interface ScoredCoord {
  r: number
  c: number
  atk: number
  def: number
  total: number
}

function collectCandidates(state: MatchState, radius = 2): { hasStones: boolean; cells: Coord[] } {
  let hasStones = false
  for (let i = 0; i < state.board.length; i += 1) {
    if (state.board[i] !== 0) {
      hasStones = true
      break
    }
  }
  if (!hasStones) return { hasStones: false, cells: [] }

  const cells: Coord[] = []
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (!canPlaceStone(state, r, c).ok) continue
      if (hasNeighbor(state.board, r, c, radius)) cells.push({ r, c })
    }
  }
  if (cells.length === 0) {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        if (canPlaceStone(state, r, c).ok) cells.push({ r, c })
      }
    }
  }
  return { hasStones, cells }
}

function findImmediateWins(state: MatchState, candidates: readonly Coord[], player: PlayerId): Coord[] {
  const wins: Coord[] = []
  for (const pt of candidates) {
    const idx = cellIndex(pt.r, pt.c)
    if (state.board[idx] !== 0) continue
    state.board[idx] = player
    const isWin = findWinLineAt(state.board, pt.r, pt.c, player).length >= 5
    state.board[idx] = 0
    if (isWin) wins.push(pt)
  }
  return wins
}

function scoreCandidates(state: MatchState, candidates: readonly Coord[], me: PlayerId, enemy: PlayerId): ScoredCoord[] {
  const scored: ScoredCoord[] = []
  for (const pt of candidates) {
    const atk = evaluatePoint(state.board, pt.r, pt.c, me)
    const def = evaluatePoint(state.board, pt.r, pt.c, enemy)
    const center = 14 - (Math.abs(pt.r - 7) + Math.abs(pt.c - 7))
    // Avoid stepping onto own traps unless it's a decisive threat
    const ownTrapPenalty = state.traps.some(t => t.r === pt.r && t.c === pt.c && t.owner === me) ? -600 : 0
    const total = atk * 1.16 + def * 1.04 + center * 3 + ownTrapPenalty
    scored.push({ r: pt.r, c: pt.c, atk, def, total })
  }
  scored.sort((a, b) => b.total - a.total)
  return scored
}

/** Find the most impactful enemy stone to capture or remove (breaks opponent's strongest connected lines). */
function findBestEnemyStoneToDisrupt(
  state: MatchState,
  me: PlayerId,
  enemy: PlayerId,
  mode: 'capture' | 'remove',
): { coord: Coord; impact: number } | null {
  let best: { coord: Coord; impact: number } | null = null
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const idx = cellIndex(r, c)
      if (state.board[idx] !== enemy || isShielded(state, r, c)) continue
      // Measure how much threat enemy loses if this stone disappears
      state.board[idx] = 0
      const enemyThreatAtCell = evaluatePoint(state.board, r, c, enemy)
      const myGainAtCell = mode === 'capture' ? evaluatePoint(state.board, r, c, me) : 0
      state.board[idx] = enemy

      const impact = enemyThreatAtCell + myGainAtCell * 1.15
      if (!best || impact > best.impact) {
        best = { coord: { r, c }, impact }
      }
    }
  }
  return best
}

/** Find the best Flamestrike `+` center (clearing up to 3 unshielded enemy stones). */
function findBestFlamestrikeCenter(
  state: MatchState,
  enemy: PlayerId,
  me: PlayerId,
): { coord: Coord; hits: number; impact: number } | null {
  if (!canCastSkill(state, 'hs_flamestrike', { r: 7, c: 7 }).skill) return null
  let best: { coord: Coord; hits: number; impact: number } | null = null
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const targets = getFlamestrikeTargets(state, r, c, me).slice(0, 3)
      if (targets.length === 0) continue
      let impact = targets.length * 1_800
      for (const pt of targets) {
        const idx = cellIndex(pt.r, pt.c)
        state.board[idx] = 0
        impact += evaluatePoint(state.board, pt.r, pt.c, enemy)
        state.board[idx] = enemy
      }
      if (!best || impact > best.impact) {
        best = { coord: { r, c }, hits: targets.length, impact }
      }
    }
  }
  return best
}

/** Check if an extra-move skill gives an immediate 2-stone lethal combination on the current board. */
function hasTwoStepWin(state: MatchState, scored: readonly ScoredCoord[], me: PlayerId): boolean {
  const top = scored.slice(0, 8)
  for (const first of top) {
    const idx1 = cellIndex(first.r, first.c)
    state.board[idx1] = me
    let lethal = false
    for (const second of top) {
      if (second.r === first.r && second.c === first.c) continue
      const idx2 = cellIndex(second.r, second.c)
      if (state.board[idx2] !== 0) continue
      state.board[idx2] = me
      if (findWinLineAt(state.board, second.r, second.c, me).length >= 5) {
        lethal = true
      }
      state.board[idx2] = 0
      if (lethal) break
    }
    state.board[idx1] = 0
    if (lethal) return true
  }
  return false
}

/** Find a dangerous enemy stone whose removal/capture stops an unstoppable multi-point 5-in-a-row threat. */
function findEmergencySkillSave(
  state: MatchState,
  candidates: readonly Coord[],
  me: PlayerId,
  enemy: PlayerId,
): BotDecision | null {
  const skills = RULESETS[state.ruleset].skills
  const captureSkill = skills.find(s => s.effect === 'capture_enemy')
  const sealSkill = skills.find(s => s.effect === 'remove_and_seal' || s.effect === 'cyclone_sweep')
  const aoeSkill = skills.find(s => s.effect === 'aoe_clear')

  // 1. Try Flamestrike if available in Hearthstone
  if (aoeSkill && state.ruleset === 'hearthstone' && state.hands[me].includes(aoeSkill.id) && state.resources[me] >= aoeSkill.cost) {
    const bestAoe = findBestFlamestrikeCenter(state, enemy, me)
    if (bestAoe && canCastSkill(state, aoeSkill.id, bestAoe.coord).ok) {
      // Verify if clearing stops the enemy's instant wins
      const removed = getFlamestrikeTargets(state, bestAoe.coord.r, bestAoe.coord.c, me).slice(0, 3)
      for (const p of removed) state.board[cellIndex(p.r, p.c)] = 0
      const remainingWins = findImmediateWins(state, candidates, enemy)
      for (const p of removed) state.board[cellIndex(p.r, p.c)] = enemy
      if (remainingWins.length === 0) {
        return { type: 'skill', skillId: aoeSkill.id, target: bestAoe.coord }
      }
    }
  }

  // 2. Try capturing or removing an enemy stone that eliminates ALL enemy instant wins
  for (const sk of [captureSkill, sealSkill]) {
    if (!sk || state.resources[me] < sk.cost) continue
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const idx = cellIndex(r, c)
        if (state.board[idx] !== enemy || isShielded(state, r, c)) continue
        if (!canCastSkill(state, sk.id, { r, c }).ok) continue
        state.board[idx] = sk.effect === 'capture_enemy' ? me : 0
        const remaining = findImmediateWins(state, candidates, enemy)
        state.board[idx] = enemy
        if (remaining.length === 0) {
          return { type: 'skill', skillId: sk.id, target: { r, c } }
        }
      }
    }
  }

  return null
}

/** 2-ply minimax lookahead used by Master difficulty to pick forks and avoid walking into traps/double-threats. */
function pickMasterPlacement(state: MatchState, scored: readonly ScoredCoord[], me: PlayerId, enemy: PlayerId): Coord {
  const pool = scored.slice(0, 8)
  let best = pool[0]
  let bestNet = -Infinity

  for (const cand of pool) {
    const idx = cellIndex(cand.r, cand.c)
    state.board[idx] = me
    // Evaluate my immediate threat after placing here
    const myFollowUp = evaluatePoint(state.board, cand.r, cand.c, me)

    // Find enemy's strongest counter among top nearby cells
    let enemyBest = 0
    for (const resp of scored.slice(0, 14)) {
      if (resp.r === cand.r && resp.c === cand.c) continue
      if (state.board[cellIndex(resp.r, resp.c)] !== 0) continue
      const rAtk = evaluatePoint(state.board, resp.r, resp.c, enemy)
      const rDef = evaluatePoint(state.board, resp.r, resp.c, me)
      const val = rAtk * 1.12 + rDef * 0.45
      if (val > enemyBest) enemyBest = val
    }

    state.board[idx] = 0
    const net = cand.total + myFollowUp * 0.25 - enemyBest * 0.85
    if (net > bestNet) {
      bestNet = net
      best = cand
    }
  }
  return { r: best.r, c: best.c }
}

/**
 * Smart, ruleset-aware, 3-difficulty AI engine (`casual` / `standard` / `master`):
 * - Plays fairly (only sees its own traps and its own Hearthstone hand).
 * - Respects cooldowns, Classic 1-skill/turn, Divine Shields, and Black forbidden moves.
 * - Uses each ruleset's signature mechanics (Classic burst/disrupt, Hearthstone hand spells, Yu-Gi-Oh dual traps).
 */
export function pickBotAction(state: MatchState, difficultyOverride?: BotDifficulty): BotDecision | null {
  if (state.phase !== 'playing') return null
  const difficulty: BotDifficulty = difficultyOverride ?? state.botDifficulty ?? 'standard'
  const me = state.currentPlayer
  const enemy = otherPlayer(me)

  const { hasStones, cells: candidates } = collectCandidates(state, 2)
  if (!hasStones) {
    return canPlaceStone(state, 7, 7).ok ? { type: 'place', r: 7, c: 7 } : null
  }
  if (candidates.length === 0) return null

  // 1. Immediate 1-step placement victory
  const myWins = findImmediateWins(state, candidates, me)
  if (myWins.length > 0) {
    return { type: 'place', r: myWins[0].r, c: myWins[0].c }
  }

  // 2. Immediate 1-step capture-skill victory (respecting shields, cooldowns, hand)
  const captureSkill = RULESETS[state.ruleset].skills.find(s => s.effect === 'capture_enemy')
  if (captureSkill && state.resources[me] >= captureSkill.cost) {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const idx = cellIndex(r, c)
        if (state.board[idx] !== enemy || isShielded(state, r, c)) continue
        if (!canCastSkill(state, captureSkill.id, { r, c }).ok) continue
        state.board[idx] = me
        const win = findWinLineAt(state.board, r, c, me).length >= 5
        state.board[idx] = enemy
        if (win) return { type: 'skill', skillId: captureSkill.id, target: { r, c } }
      }
    }
  }

  const scored = scoreCandidates(state, candidates, me, enemy)

  // 3. Two-step double-move lethal (Standard & Master)
  const extraSkill = RULESETS[state.ruleset].skills.find(s => s.effect === 'extra_move')
  if (
    difficulty !== 'casual' &&
    extraSkill &&
    state.extraPlacements === 0 &&
    canCastSkill(state, extraSkill.id).ok &&
    hasTwoStepWin(state, scored, me)
  ) {
    return { type: 'skill', skillId: extraSkill.id }
  }

  // 4. Emergency defense against opponent's immediate 5-in-a-row threats
  const enemyWins = findImmediateWins(state, candidates, enemy)
  if (enemyWins.length >= 2) {
    // Unstoppable by 1 stone alone -> try breaking the threat with a skill!
    const skillSave = findEmergencySkillSave(state, candidates, me, enemy)
    if (skillSave) return skillSave
    // Otherwise block highest-value threat cell
    return { type: 'place', r: enemyWins[0].r, c: enemyWins[0].c }
  }
  if (enemyWins.length === 1) {
    return { type: 'place', r: enemyWins[0].r, c: enemyWins[0].c }
  }

  // 5. Ruleset-specific tactical skill usage (skip proactively in Casual most of the time so beginners breathe)
  const allowProactiveSkill =
    difficulty === 'master'
      ? true
      : difficulty === 'standard'
        ? state.moveCount >= 3
        : state.moveCount >= 6 && Math.random() < 0.38

  if (allowProactiveSkill) {
    const skillChoice = pickRulesetTacticalSkill(state, scored, me, enemy, difficulty)
    if (skillChoice) return skillChoice
  }

  // 6. Placement choice scaled by difficulty
  if (difficulty === 'casual') {
    // Still defend open-3 / 4 threats cleanly, otherwise add light human-like variety among top 4
    if (scored[0].def >= 5_500 || scored[0].atk >= 12_000) {
      return { type: 'place', r: scored[0].r, c: scored[0].c }
    }
    const pool = scored.slice(0, Math.min(4, scored.length))
    const pick = pool[Math.floor(Math.random() * pool.length)]
    return { type: 'place', r: pick.r, c: pick.c }
  }

  if (difficulty === 'master') {
    const masterPt = pickMasterPlacement(state, scored, me, enemy)
    return { type: 'place', r: masterPt.r, c: masterPt.c }
  }

  return { type: 'place', r: scored[0].r, c: scored[0].c }
}

function pickRulesetTacticalSkill(
  state: MatchState,
  scored: readonly ScoredCoord[],
  me: PlayerId,
  enemy: PlayerId,
  difficulty: BotDifficulty,
): BotDecision | null {
  const top = scored[0]
  if (!top) return null

  // ── A. Yu-Gi-Oh!: Mind-control trap, Bounce trap, Reborn, Cyclone ─────────
  if (state.ruleset === 'yugioh') {
    const myTrapCount = state.traps.filter(t => t.owner === me).length
    // Set face-down trap on a contested cell where enemy wants to build (does NOT end turn!)
    if (myTrapCount < 2 && state.moveCount >= 2) {
      const trapTarget = scored.find(
        pt =>
          pt.def >= (difficulty === 'master' ? 420 : 850) &&
          !state.traps.some(t => t.r === pt.r && t.c === pt.c && t.owner === me),
      )
      if (trapTarget) {
        if (canCastSkill(state, 'ygo_mind_trap', trapTarget).ok) {
          return { type: 'skill', skillId: 'ygo_mind_trap', target: { r: trapTarget.r, c: trapTarget.c } }
        }
        if (canCastSkill(state, 'ygo_set_trap', trapTarget).ok && myTrapCount === 0) {
          return { type: 'skill', skillId: 'ygo_set_trap', target: { r: trapTarget.r, c: trapTarget.c } }
        }
      }
    }

    // Reborn (capture) if enemy has a huge unshielded hub stone
    const bestCap = findBestEnemyStoneToDisrupt(state, me, enemy, 'capture')
    if (bestCap && bestCap.impact >= 6_500 && canCastSkill(state, 'ygo_reborn', bestCap.coord).ok) {
      return { type: 'skill', skillId: 'ygo_reborn', target: bestCap.coord }
    }

    // Cyclone to shatter dangerous enemy open-3 stone
    const bestRem = findBestEnemyStoneToDisrupt(state, me, enemy, 'remove')
    if (bestRem && bestRem.impact >= 5_500 && canCastSkill(state, 'ygo_cyclone', bestRem.coord).ok) {
      return { type: 'skill', skillId: 'ygo_cyclone', target: bestRem.coord }
    }

    return null
  }

  // ── B. Hearthstone: Hand management, Draw, Shield, Flamestrike, Surge ─────
  if (state.ruleset === 'hearthstone') {
    // 1. High-value Flamestrike (hits 2+ stones or breaks an open-3)
    if (state.hands[me].includes('hs_flamestrike') && state.resources[me] >= 6) {
      const aoe = findBestFlamestrikeCenter(state, enemy, me)
      if (aoe && (aoe.hits >= 2 || aoe.impact >= 6_500) && canCastSkill(state, 'hs_flamestrike', aoe.coord).ok) {
        return { type: 'skill', skillId: 'hs_flamestrike', target: aoe.coord }
      }
    }

    // 2. Arcane Intellect when low on cards (keeps turn!)
    if (
      state.hands[me].length <= 2 &&
      state.hands[me].length < HEARTHSTONE_MAX_HAND &&
      canCastSkill(state, 'hs_arcane_intellect').ok
    ) {
      return { type: 'skill', skillId: 'hs_arcane_intellect' }
    }

    // 3. Divine Shield on AI's strongest unshielded stone (keeps turn!)
    if (state.hands[me].includes('hs_divine_shield') && state.resources[me] >= 2) {
      let bestOwn: { coord: Coord; val: number } | null = null
      for (let r = 0; r < BOARD_SIZE; r += 1) {
        for (let c = 0; c < BOARD_SIZE; c += 1) {
          const idx = cellIndex(r, c)
          if (state.board[idx] !== me || isShielded(state, r, c)) continue
          state.board[idx] = 0
          const val = evaluatePoint(state.board, r, c, me)
          state.board[idx] = me
          if (!bestOwn || val > bestOwn.val) bestOwn = { coord: { r, c }, val }
        }
      }
      if (bestOwn && bestOwn.val >= 460 && canCastSkill(state, 'hs_divine_shield', bestOwn.coord).ok) {
        return { type: 'skill', skillId: 'hs_divine_shield', target: bestOwn.coord }
      }
    }

    // 4. Surge (extra move) when pressing an open-3 or overflowing mana
    if (
      state.extraPlacements === 0 &&
      canCastSkill(state, 'hs_surge').ok &&
      (top.atk >= 4_600 || state.resources[me] >= 5)
    ) {
      return { type: 'skill', skillId: 'hs_surge' }
    }

    // 5. Polymorph / Frost Nova to disrupt strong enemy lines
    const bestCap = findBestEnemyStoneToDisrupt(state, me, enemy, 'capture')
    if (bestCap && bestCap.impact >= 5_800 && canCastSkill(state, 'hs_polymorph', bestCap.coord).ok) {
      return { type: 'skill', skillId: 'hs_polymorph', target: bestCap.coord }
    }
    const bestRem = findBestEnemyStoneToDisrupt(state, me, enemy, 'remove')
    if (bestRem && bestRem.impact >= 4_800 && canCastSkill(state, 'hs_frost_seal', bestRem.coord).ok) {
      return { type: 'skill', skillId: 'hs_frost_seal', target: bestRem.coord }
    }

    return null
  }

  // ── C. Classic Skill Gomoku: Cooldown-aware Sandstorm / Capture / Rewind ──
  const bestCap = findBestEnemyStoneToDisrupt(state, me, enemy, 'capture')
  if (bestCap && bestCap.impact >= 7_000 && canCastSkill(state, 'capture', bestCap.coord).ok) {
    return { type: 'skill', skillId: 'capture', target: bestCap.coord }
  }

  const bestRem = findBestEnemyStoneToDisrupt(state, me, enemy, 'remove')
  if (bestRem && bestRem.impact >= 6_000 && canCastSkill(state, 'rewind_seal', bestRem.coord).ok) {
    return { type: 'skill', skillId: 'rewind_seal', target: bestRem.coord }
  }

  if (
    state.extraPlacements === 0 &&
    canCastSkill(state, 'sandstorm').ok &&
    (top.atk >= 5_500 || (state.resources[me] >= state.maxResources[me] && state.moveCount >= 6))
  ) {
    return { type: 'skill', skillId: 'sandstorm' }
  }

  return null
}
