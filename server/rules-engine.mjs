// Authoritative pure-ESM Gomoku & 3-ruleset engine shared across Node server and browser client.

export const BOARD_SIZE = 15
export const ACTIVE_MATCH_KEY = 'gomoku3d.activeMatch.v1'
export const HEARTHSTONE_MAX_HAND = 5
export const CLASSIC_MAX_SKILLS_PER_TURN = 1
export const HIDDEN_CARD_ID = '__hidden__'
const MAX_UNDO_HISTORY = 20

export const DEFAULT_RULES_PARAMS = Object.freeze({
  rules: Object.freeze({
    turnSeconds: 60,
    startEnergy: 2,
    energyCap: 6,
    winBaseScore: 1500,
    efficiencyBonusPerMove: 40,
    skillCastBonus: 120,
  }),
})

export const RULESETS = {
  classic_skill: {
    id: 'classic_skill',
    name: '经典技能五子棋',
    subtitle: '蓄能放招 · 冷却与禁手博弈',
    tag: '经典主打',
    prototypeNote: '每回合回复 1 点能量，每回合限放 1 招并带独立冷却；支持开启黑方三三/四四/长连禁手。',
    accentHex: '#4fd1a5',
    resourceLabel: '能量',
    skills: [
      {
        id: 'sandstorm',
        name: '飞沙走石',
        badge: '双连落子',
        cost: 4,
        cooldown: 3,
        target: 'instant',
        effect: 'extra_move',
        summary: '本回合额外获得 1 次落子机会（CD 3）',
        flavor: '飞沙走石！趁势连落两子打乱对手节奏。',
      },
      {
        id: 'capture',
        name: '力拔山兮',
        badge: '夺子转化',
        cost: 3,
        cooldown: 2,
        target: 'enemy_stone',
        effect: 'capture_enemy',
        summary: '点选一枚无护盾的对方棋子转化为己方（CD 2）',
        flavor: '力拔山兮气盖世！反手夺取关键眼位。',
      },
      {
        id: 'rewind_seal',
        name: '时光倒流',
        badge: '撤子封格',
        cost: 2,
        cooldown: 2,
        target: 'any_stone',
        effect: 'remove_and_seal',
        summary: '移除任意一枚无护盾棋子并封锁该格 2 回合（CD 2）',
        flavor: '时光倒流！抹去落子痕迹并冻结此格。',
      },
    ],
  },
  hearthstone: {
    id: 'hearthstone',
    name: '炉石法则 · 法力手牌',
    subtitle: '法力递增 · 牌库抽打 6 法术',
    tag: '手牌构筑',
    prototypeNote: '每回合最大法力 +1（上限 10）并自动抽 1 张法术牌（起手 3 张，上限 5 张），含圣盾、抽牌与烈焰风暴。',
    accentHex: '#f6b94c',
    resourceLabel: '法力水晶',
    skills: [
      {
        id: 'hs_surge',
        name: '幸运币 · 涌动',
        badge: '2 费爆发',
        cost: 2,
        target: 'instant',
        effect: 'extra_move',
        summary: '本回合额外获得 1 次落子机会（不结束回合）',
        flavor: '法力如潮涌来，一回合连下两手。',
      },
      {
        id: 'hs_polymorph',
        name: '变形术 · 易帜',
        badge: '4 费转化',
        cost: 4,
        target: 'enemy_stone',
        effect: 'capture_enemy',
        summary: '将一枚无护盾敌方棋子变形为己方棋子',
        flavor: '原本的威胁瞬间变成己方连线一环。',
      },
      {
        id: 'hs_frost_seal',
        name: '冰霜新星',
        badge: '3 费冰封',
        cost: 3,
        target: 'any_stone',
        effect: 'remove_and_seal',
        summary: '击碎一枚无护盾棋子并将该格冰封 2 回合',
        flavor: '寒冰覆盖棋位，两回合内寸步难行。',
      },
      {
        id: 'hs_divine_shield',
        name: '圣盾庇佑',
        badge: '2 费护盾',
        cost: 2,
        shieldTurns: 3,
        target: 'own_stone',
        effect: 'shield_stone',
        summary: '为一枚己方棋子附加 3 回合圣盾，免疫夺子与破坏',
        flavor: '金色圣盾降临，稳固己方阵眼！',
      },
      {
        id: 'hs_arcane_intellect',
        name: '奥术智慧',
        badge: '2 费抽牌',
        cost: 2,
        drawCount: 2,
        target: 'instant',
        effect: 'draw_cards',
        summary: '立即从牌库抽取 2 张法术牌（不结束回合）',
        flavor: '知识就是力量，瞬间补充手牌资源。',
      },
      {
        id: 'hs_flamestrike',
        name: '烈焰风暴',
        badge: '6 费清场',
        cost: 6,
        maxAoeHits: 3,
        target: 'any_cell',
        effect: 'aoe_clear',
        summary: '选定十字中心，清除范围内最多 3 枚无护盾敌方棋子',
        flavor: '烈焰席卷棋盘，一举瓦解敌方重阵！',
      },
    ],
  },
  yugioh: {
    id: 'yugioh',
    name: '游戏王法则 · 盖牌连锁',
    subtitle: '决斗点数 · 双陷阱心理博弈',
    tag: '盖牌博弈',
    prototypeNote: '可同时盖放「圣防护罩」弹飞与「洗脑陷阱」策反敌子，并用「旋风」破阵或扫除隐藏陷阱！',
    accentHex: '#b388ff',
    resourceLabel: '决斗点数',
    skills: [
      {
        id: 'ygo_set_trap',
        name: '盖放 · 圣防护罩',
        badge: '弹飞陷阱',
        cost: 2,
        trapKind: 'bounce',
        target: 'empty_cell',
        effect: 'set_trap',
        summary: '在空位盖放陷阱，对手踏入将被弹飞并结束回合',
        flavor: '盖放圣防护罩，本回合仍可正常落子。',
      },
      {
        id: 'ygo_reborn',
        name: '死者苏生',
        badge: '通常魔法',
        cost: 4,
        target: 'enemy_stone',
        effect: 'capture_enemy',
        summary: '夺取棋盘上一枚无护盾的对方棋子控制权',
        flavor: '发动魔法卡死者苏生，反转战局！',
      },
      {
        id: 'ygo_cyclone',
        name: '旋风 · 破阵',
        badge: '速攻破阵',
        cost: 3,
        target: 'any_cell',
        effect: 'cyclone_sweep',
        summary: '吹散棋子并封格 2 回合，或点空位扫除隐藏敌方陷阱',
        flavor: '速攻魔法旋风，破坏阵眼或识破盖牌！',
      },
      {
        id: 'ygo_mind_trap',
        name: '盖放 · 洗脑陷阱',
        badge: '策反陷阱',
        cost: 3,
        trapKind: 'mind_control',
        target: 'empty_cell',
        effect: 'set_trap',
        summary: '盖放隐蔽策反陷阱，对手踏入直接变为我方棋子！',
        flavor: '心变陷阱就绪，请君入瓮！',
      },
    ],
  },
}

export const RULESET_LIST = [RULESETS.classic_skill, RULESETS.hearthstone, RULESETS.yugioh]

export function cellKey(r, c) {
  return `${r},${c}`
}

export function cellIndex(r, c) {
  return r * BOARD_SIZE + c
}

export function inBounds(r, c) {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE
}

export function otherPlayer(p) {
  return p === 1 ? 2 : 1
}

export function getCell(state, r, c) {
  if (!inBounds(r, c)) return 0
  return state.board[cellIndex(r, c)]
}

export function isShielded(state, r, c) {
  return (state.shields[cellKey(r, c)] ?? 0) > 0
}

export function isTrapSkillId(skillId) {
  return skillId === 'ygo_set_trap' || skillId === 'ygo_mind_trap'
}

export function getSkillById(ruleset, skillId) {
  return RULESETS[ruleset]?.skills.find(s => s.id === skillId)
}

export function getBotPlayer(state) {
  if (state.matchMode !== 'vs_bot') return null
  return otherPlayer(state.humanSide)
}

export function isBotTurnState(state) {
  return state.matchMode === 'vs_bot' && state.phase === 'playing' && state.currentPlayer === otherPlayer(state.humanSide)
}

export function isWaitingForOpponentTurn(state) {
  if (state.phase !== 'playing') return false
  if (state.matchMode === 'vs_bot' || state.matchMode === 'online_room') {
    return state.currentPlayer !== state.humanSide
  }
  return false
}

export function getViewerPlayer(state) {
  return state.matchMode === 'vs_bot' || state.matchMode === 'online_room'
    ? state.humanSide
    : state.currentPlayer
}

export function getSkillCooldown(state, player, skillId) {
  return state.cooldowns[player]?.[skillId] ?? 0
}

function makeMatchId() {
  return `M-${Date.now().toString(36).slice(-5).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`
}

function shuffleStrings(items) {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

function buildHearthstonePile() {
  const pool = [
    'hs_surge', 'hs_surge', 'hs_surge',
    'hs_frost_seal', 'hs_frost_seal', 'hs_frost_seal',
    'hs_polymorph', 'hs_polymorph', 'hs_polymorph',
    'hs_divine_shield', 'hs_divine_shield', 'hs_divine_shield',
    'hs_arcane_intellect', 'hs_arcane_intellect', 'hs_arcane_intellect',
    'hs_flamestrike', 'hs_flamestrike', 'hs_flamestrike',
  ]
  const hand = []
  const surgeIdx = pool.indexOf('hs_surge')
  if (surgeIdx >= 0) hand.push(...pool.splice(surgeIdx, 1))
  const earlyPool = ['hs_divine_shield', 'hs_arcane_intellect', 'hs_frost_seal']
  const pickedEarly = earlyPool[Math.floor(Math.random() * earlyPool.length)]
  const earlyIdx = pool.indexOf(pickedEarly)
  if (earlyIdx >= 0) hand.push(...pool.splice(earlyIdx, 1))
  const shuffled = shuffleStrings(pool)
  const third = shuffled.shift()
  if (third) hand.push(third)
  return { deck: shuffled, hand, discard: [] }
}

function drawHearthstoneCards(state, player, count) {
  if (state.ruleset !== 'hearthstone') return []
  const drawn = []
  for (let i = 0; i < count; i += 1) {
    if (state.hands[player].length >= HEARTHSTONE_MAX_HAND) break
    if (state.decks[player].length === 0 && state.discards[player].length > 0) {
      state.decks[player] = shuffleStrings(state.discards[player])
      state.discards[player] = []
    }
    const card = state.decks[player].shift()
    if (!card) break
    state.hands[player].push(card)
    drawn.push(card)
  }
  return drawn
}

function cloneUndoSnapshot(state) {
  return {
    board: [...state.board],
    sealed: { ...state.sealed },
    shields: { ...state.shields },
    traps: state.traps.map(t => ({ ...t })),
    currentPlayer: state.currentPlayer,
    turnNumber: state.turnNumber,
    moveCount: state.moveCount,
    resources: { 1: state.resources[1], 2: state.resources[2] },
    maxResources: { 1: state.maxResources[1], 2: state.maxResources[2] },
    extraPlacements: state.extraPlacements,
    skillsUsed: { 1: state.skillsUsed[1], 2: state.skillsUsed[2] },
    cooldowns: {
      1: { ...state.cooldowns[1] },
      2: { ...state.cooldowns[2] },
    },
    skillsCastThisTurn: state.skillsCastThisTurn,
    decks: { 1: [...state.decks[1]], 2: [...state.decks[2]] },
    hands: { 1: [...state.hands[1]], 2: [...state.hands[2]] },
    discards: { 1: [...state.discards[1]], 2: [...state.discards[2]] },
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    historyLength: state.history.length,
    turnTimeLeft: state.turnTimeLeft,
    lastActionHighlight: state.lastActionHighlight
      ? { ...state.lastActionHighlight, coord: { ...state.lastActionHighlight.coord } }
      : null,
  }
}

function pushUndoSnapshot(state) {
  if (state.matchMode === 'online_room') return
  state.undoStack.push(cloneUndoSnapshot(state))
  if (state.undoStack.length > MAX_UNDO_HISTORY) {
    state.undoStack.shift()
  }
}

function setHighlight(state, coord, actor, kind) {
  const prevSeq = state.lastActionHighlight?.seq ?? 0
  state.lastActionHighlight = { coord: { ...coord }, actor, kind, seq: prevSeq + 1 }
}

export function createMatch(
  ruleset = 'classic_skill',
  matchMode = 'local_2p',
  rules = DEFAULT_RULES_PARAMS,
  options = {},
) {
  const rCfg = rules?.rules ?? DEFAULT_RULES_PARAMS.rules
  const startEnergy = rCfg.startEnergy
  const energyCap = rCfg.energyCap
  let resources
  let maxResources

  if (ruleset === 'hearthstone') {
    resources = { 1: 1, 2: 0 }
    maxResources = { 1: 1, 2: 0 }
  } else if (ruleset === 'yugioh') {
    resources = { 1: 2, 2: 2 }
    maxResources = { 1: 6, 2: 6 }
  } else {
    resources = { 1: startEnergy, 2: startEnergy }
    maxResources = { 1: energyCap, 2: energyCap }
  }

  const p1Cards = ruleset === 'hearthstone' ? buildHearthstonePile() : { deck: [], hand: [], discard: [] }
  const p2Cards = ruleset === 'hearthstone' ? buildHearthstonePile() : { deck: [], hand: [], discard: [] }
  const botDifficulty =
    options.botDifficulty === 'casual' || options.botDifficulty === 'master' ? options.botDifficulty : 'standard'
  const humanSide =
    (matchMode === 'vs_bot' || matchMode === 'online_room') && options.humanSide === 2 ? 2 : 1
  const forbiddenMoves = ruleset === 'classic_skill' && options.forbiddenMoves === true

  return {
    version: 1,
    matchId: makeMatchId(),
    unranked: false,
    ruleset,
    matchMode,
    botDifficulty,
    humanSide,
    forbiddenMoves,
    board: new Array(BOARD_SIZE * BOARD_SIZE).fill(0),
    sealed: {},
    shields: {},
    traps: [],
    currentPlayer: 1,
    turnNumber: 1,
    moveCount: 0,
    resources,
    maxResources,
    extraPlacements: 0,
    skillsUsed: { 1: 0, 2: 0 },
    cooldowns: { 1: {}, 2: {} },
    skillsCastThisTurn: 0,
    decks: { 1: p1Cards.deck, 2: p2Cards.deck },
    hands: { 1: p1Cards.hand, 2: p2Cards.hand },
    discards: { 1: p1Cards.discard, 2: p2Cards.discard },
    lastMove: null,
    lastActionHighlight: null,
    history: [],
    undoStack: [],
    elapsed: 0,
    turnTimeLeft: rCfg.turnSeconds,
    turnDuration: rCfg.turnSeconds,
    phase: 'playing',
    winner: null,
    endedBy: null,
    winLine: [],
    score: 0,
    savedAt: Date.now(),
  }
}

const AXES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
]

export function findWinLineAt(board, r, c, player) {
  for (const [dr, dc] of AXES) {
    const line = [{ r, c }]
    for (let step = 1; step < BOARD_SIZE; step += 1) {
      const nr = r + dr * step
      const nc = c + dc * step
      if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== player) break
      line.push({ r: nr, c: nc })
    }
    for (let step = 1; step < BOARD_SIZE; step += 1) {
      const nr = r - dr * step
      const nc = c - dc * step
      if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== player) break
      line.unshift({ r: nr, c: nc })
    }
    if (line.length >= 5) return line
  }
  return []
}

function axisRunLength(board, r, c, dr, dc, player) {
  let count = 1
  for (const sign of [1, -1]) {
    for (let step = 1; step < BOARD_SIZE; step += 1) {
      const nr = r + dr * step * sign
      const nc = c + dc * step * sign
      if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== player) break
      count += 1
    }
  }
  return count
}

function formsStraightOpenFour(board, r, c, dr, dc, player) {
  let posEnd = 0
  for (let step = 1; step <= 5; step += 1) {
    const nr = r + dr * step
    const nc = c + dc * step
    if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== player) break
    posEnd = step
  }
  let negEnd = 0
  for (let step = 1; step <= 5; step += 1) {
    const nr = r - dr * step
    const nc = c - dc * step
    if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== player) break
    negEnd = step
  }
  if (posEnd + negEnd + 1 !== 4) return false

  const afterPosR = r + dr * (posEnd + 1)
  const afterPosC = c + dc * (posEnd + 1)
  const afterNegR = r - dr * (negEnd + 1)
  const afterNegC = c - dc * (negEnd + 1)
  if (!inBounds(afterPosR, afterPosC) || !inBounds(afterNegR, afterNegC)) return false
  if (board[cellIndex(afterPosR, afterPosC)] !== 0 || board[cellIndex(afterNegR, afterNegC)] !== 0) return false

  const beyondPosR = r + dr * (posEnd + 2)
  const beyondPosC = c + dc * (posEnd + 2)
  if (inBounds(beyondPosR, beyondPosC) && board[cellIndex(beyondPosR, beyondPosC)] === player) return false
  const beyondNegR = r - dr * (negEnd + 2)
  const beyondNegC = c - dc * (negEnd + 2)
  if (inBounds(beyondNegR, beyondNegC) && board[cellIndex(beyondNegR, beyondNegC)] === player) return false

  return true
}

export function checkBlackForbiddenMove(board, r, c) {
  if (!inBounds(r, c) || board[cellIndex(r, c)] !== 0) return { forbidden: false }
  const idx = cellIndex(r, c)
  board[idx] = 1

  try {
    let hasExactFive = false
    let hasOverline = false
    for (const [dr, dc] of AXES) {
      const len = axisRunLength(board, r, c, dr, dc, 1)
      if (len === 5) hasExactFive = true
      else if (len >= 6) hasOverline = true
    }
    if (hasExactFive) return { forbidden: false }
    if (hasOverline) {
      return { forbidden: true, kind: 'overline', reason: '黑方禁手：禁止超过五子的长连' }
    }

    let fourCount = 0
    let openThreeCount = 0

    for (const [dr, dc] of AXES) {
      const fiveWinners = []
      for (let d = -4; d <= 4; d += 1) {
        if (d === 0) continue
        const nr = r + dr * d
        const nc = c + dc * d
        if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== 0) continue
        const nIdx = cellIndex(nr, nc)
        board[nIdx] = 1
        const len = axisRunLength(board, nr, nc, dr, dc, 1)
        board[nIdx] = 0
        if (len === 5) fiveWinners.push({ r: nr, c: nc })
      }

      if (fiveWinners.length > 0) {
        if (fiveWinners.length >= 2 && !formsStraightOpenFour(board, r, c, dr, dc, 1)) {
          fourCount += 2
        } else {
          fourCount += 1
        }
        continue
      }

      let axisHasOpenThree = false
      for (let d = -3; d <= 3; d += 1) {
        if (d === 0) continue
        const nr = r + dr * d
        const nc = c + dc * d
        if (!inBounds(nr, nc) || board[cellIndex(nr, nc)] !== 0) continue
        const nIdx = cellIndex(nr, nc)
        board[nIdx] = 1
        const okOpen4 = formsStraightOpenFour(board, nr, nc, dr, dc, 1)
        board[nIdx] = 0
        if (okOpen4) {
          axisHasOpenThree = true
          break
        }
      }
      if (axisHasOpenThree) openThreeCount += 1
    }

    if (fourCount >= 2) {
      return { forbidden: true, kind: 'double_four', reason: '黑方禁手：禁止双四（四四禁手）' }
    }
    if (openThreeCount >= 2) {
      return { forbidden: true, kind: 'double_three', reason: '黑方禁手：禁止双活三（三三禁手）' }
    }
    return { forbidden: false }
  } finally {
    board[idx] = 0
  }
}

export function isBoardFull(board) {
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === 0) return false
  }
  return true
}

export function computeMatchScore(state, rules = DEFAULT_RULES_PARAMS) {
  const rCfg = rules?.rules ?? DEFAULT_RULES_PARAMS.rules
  if (state.phase === 'draw') return 400 + Math.min(300, state.moveCount * 3)
  if (state.phase !== 'won' || !state.winner) return 0
  if (state.endedBy === 'surrender' && state.matchMode === 'vs_bot' && state.winner !== state.humanSide) {
    return 100
  }
  const base = rCfg.winBaseScore
  const efficiency = Math.max(0, 45 - state.moveCount) * rCfg.efficiencyBonusPerMove
  const skillBonus = Math.min(8, state.skillsUsed[state.winner]) * rCfg.skillCastBonus
  const speedBonus = Math.max(0, Math.round(300 - state.elapsed * 1.5))
  const diffBonus =
    state.matchMode === 'vs_bot' && state.winner === state.humanSide
      ? state.botDifficulty === 'master'
        ? 600
        : state.botDifficulty === 'standard'
          ? 350
          : 150
      : state.matchMode === 'online_room'
        ? 300
        : 0
  return Math.max(100, Math.min(100_000, Math.floor(base + efficiency + skillBonus + speedBonus + diffBonus)))
}

export function matchStars(state) {
  if (state.phase !== 'won' || !state.winner) return 0
  if (state.endedBy === 'surrender') return 1
  let n = 1
  if (state.moveCount <= 28) n += 1
  if (state.skillsUsed[state.winner] >= 1) n += 1
  return n
}

export function formatClock(seconds) {
  const whole = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function advanceTurn(state) {
  for (const key of Object.keys(state.sealed)) {
    const left = state.sealed[key] - 1
    if (left <= 0) delete state.sealed[key]
    else state.sealed[key] = left
  }
  for (const key of Object.keys(state.shields)) {
    const left = state.shields[key] - 1
    if (left <= 0) delete state.shields[key]
    else state.shields[key] = left
  }

  const next = otherPlayer(state.currentPlayer)
  const nextCd = state.cooldowns[next]
  for (const sid of Object.keys(nextCd)) {
    const left = nextCd[sid] - 1
    if (left <= 0) delete nextCd[sid]
    else nextCd[sid] = left
  }

  state.currentPlayer = next
  state.turnNumber += 1
  state.extraPlacements = 0
  state.skillsCastThisTurn = 0
  state.turnTimeLeft = state.turnDuration

  if (state.ruleset === 'hearthstone') {
    state.maxResources[next] = Math.min(10, state.maxResources[next] + 1)
    state.resources[next] = state.maxResources[next]
    drawHearthstoneCards(state, next, 1)
  } else if (state.ruleset === 'yugioh') {
    state.resources[next] = Math.min(state.maxResources[next], state.resources[next] + 2)
  } else {
    state.resources[next] = Math.min(state.maxResources[next], state.resources[next] + 1)
  }
}

export function canPlaceStone(state, r, c) {
  if (state.phase !== 'playing') return { ok: false, reason: '对局已结束' }
  if (!inBounds(r, c)) return { ok: false, reason: '超出棋盘范围' }
  if (state.board[cellIndex(r, c)] !== 0) return { ok: false, reason: '该位置已有棋子' }
  if (state.sealed[cellKey(r, c)] > 0) return { ok: false, reason: `该格被封锁（剩余 ${state.sealed[cellKey(r, c)]} 回合）` }
  if (state.ruleset === 'classic_skill' && state.forbiddenMoves && state.currentPlayer === 1) {
    const check = checkBlackForbiddenMove(state.board, r, c)
    if (check.forbidden) return { ok: false, reason: check.reason }
  }
  return { ok: true }
}

export function placeStone(state, r, c, rules = DEFAULT_RULES_PARAMS) {
  const actor = state.currentPlayer
  const check = canPlaceStone(state, r, c)
  if (!check.ok) return { ok: false, reason: check.reason, actor }

  pushUndoSnapshot(state)

  const trapIdx = state.traps.findIndex(t => t.r === r && t.c === c && t.owner !== actor)
  if (trapIdx >= 0) {
    const trap = state.traps[trapIdx]
    state.traps.splice(trapIdx, 1)
    setHighlight(state, { r, c }, trap.owner, 'trap')

    if (trap.kind === 'mind_control') {
      state.board[cellIndex(r, c)] = trap.owner
      state.moveCount += 1
      state.lastMove = { r, c }
      state.history.push({
        turn: state.turnNumber,
        player: actor,
        kind: 'trap_trigger',
        coord: { r, c },
        skillId: 'ygo_mind_trap',
        note: `${actor === 1 ? '黑方' : '白方'}在 ${coordLabel(r, c)} 踩中「洗脑陷阱」，落子当场易帜为${trap.owner === 1 ? '黑方' : '白方'}！`,
      })
      state.savedAt = Date.now()
      const winLine = findWinLineAt(state.board, r, c, trap.owner)
      if (winLine.length >= 5) {
        state.phase = 'won'
        state.winner = trap.owner
        state.endedBy = 'five_in_a_row'
        state.winLine = winLine
        state.score = computeMatchScore(state, rules)
        return {
          ok: true,
          event: 'won',
          coord: { r, c },
          skillId: 'ygo_trap_trigger',
          skillName: '洗脑陷阱',
          trapKind: 'mind_control',
          actor: trap.owner,
        }
      }
      if (isBoardFull(state.board)) {
        state.phase = 'draw'
        state.winner = null
        state.endedBy = 'draw'
        state.winLine = []
        state.score = computeMatchScore(state, rules)
        return { ok: true, event: 'draw', coord: { r, c }, actor }
      }
      advanceTurn(state)
      return {
        ok: true,
        event: 'trap_triggered',
        coord: { r, c },
        skillId: 'ygo_trap_trigger',
        skillName: '洗脑陷阱',
        trapKind: 'mind_control',
        actor,
      }
    }

    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'trap_trigger',
      coord: { r, c },
      skillId: 'ygo_set_trap',
      note: `${actor === 1 ? '黑方' : '白方'}在 ${coordLabel(r, c)} 触发敌方「圣防护罩」，落子被弹飞！`,
    })
    state.savedAt = Date.now()
    advanceTurn(state)
    return {
      ok: true,
      event: 'trap_triggered',
      coord: { r, c },
      skillId: 'ygo_trap_trigger',
      skillName: '圣防护罩',
      trapKind: 'bounce',
      actor,
    }
  }

  const ownTrapIdx = state.traps.findIndex(t => t.r === r && t.c === c && t.owner === actor)
  if (ownTrapIdx >= 0) state.traps.splice(ownTrapIdx, 1)

  state.board[cellIndex(r, c)] = actor
  state.moveCount += 1
  state.lastMove = { r, c }
  setHighlight(state, { r, c }, actor, 'place')
  state.history.push({
    turn: state.turnNumber,
    player: actor,
    kind: 'place',
    coord: { r, c },
    note: `${actor === 1 ? '黑方' : '白方'}落子 ${coordLabel(r, c)}`,
  })
  state.savedAt = Date.now()

  const winLine = findWinLineAt(state.board, r, c, actor)
  if (winLine.length >= 5) {
    state.phase = 'won'
    state.winner = actor
    state.endedBy = 'five_in_a_row'
    state.winLine = winLine
    state.score = computeMatchScore(state, rules)
    return { ok: true, event: 'won', coord: { r, c }, actor }
  }

  if (isBoardFull(state.board)) {
    state.phase = 'draw'
    state.winner = null
    state.endedBy = 'draw'
    state.winLine = []
    state.score = computeMatchScore(state, rules)
    return { ok: true, event: 'draw', coord: { r, c }, actor }
  }

  if (state.extraPlacements > 0) {
    state.extraPlacements -= 1
    return { ok: true, event: 'placed', coord: { r, c }, actor }
  }

  advanceTurn(state)
  return { ok: true, event: 'placed', coord: { r, c }, actor }
}

export function getFlamestrikeTargets(state, r, c, actor) {
  const enemy = otherPlayer(actor)
  const offsets = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]
  const hits = []
  for (const [dr, dc] of offsets) {
    const nr = r + dr
    const nc = c + dc
    if (!inBounds(nr, nc)) continue
    if (state.board[cellIndex(nr, nc)] === enemy && !isShielded(state, nr, nc)) {
      hits.push({ r: nr, c: nc })
    }
  }
  return hits
}

export function canCastSkill(state, skillId, target) {
  if (state.phase !== 'playing') return { ok: false, reason: '对局已结束' }
  const skill = getSkillById(state.ruleset, skillId)
  if (!skill) return { ok: false, reason: '当前规则集不含此技能' }
  const actor = state.currentPlayer

  if (state.ruleset === 'classic_skill' && state.skillsCastThisTurn >= CLASSIC_MAX_SKILLS_PER_TURN) {
    return { ok: false, reason: '经典模式下每回合最多发动 1 次技能' }
  }

  const cd = getSkillCooldown(state, actor, skill.id)
  if (cd > 0) {
    return { ok: false, reason: `「${skill.name}」冷却中（剩余 ${cd} 回合）` }
  }

  if (state.ruleset === 'hearthstone' && !state.hands[actor].includes(skill.id)) {
    return { ok: false, reason: `手牌中没有「${skill.name}」` }
  }

  if (state.resources[actor] < skill.cost) {
    return { ok: false, reason: `${RULESETS[state.ruleset].resourceLabel}不足（需要 ${skill.cost}）` }
  }

  if (skill.target === 'instant') {
    if (skill.effect === 'extra_move' && state.extraPlacements > 0) {
      return { ok: false, reason: '本回合已处于连落状态' }
    }
    return { ok: true, skill }
  }

  if (!target || !inBounds(target.r, target.c)) {
    return { ok: false, reason: '请在棋盘上点选有效目标格' }
  }
  const val = state.board[cellIndex(target.r, target.c)]
  if (skill.target === 'enemy_stone') {
    if (val !== otherPlayer(actor)) return { ok: false, reason: '请点选一枚对方棋子' }
    if (isShielded(state, target.r, target.c)) return { ok: false, reason: '该棋子有圣盾保护，免疫夺子！' }
  }
  if (skill.target === 'any_stone') {
    if (val === 0) return { ok: false, reason: '请点选一枚已有棋子' }
    if (isShielded(state, target.r, target.c)) return { ok: false, reason: '该棋子有圣盾保护，无法移除！' }
  }
  if (skill.target === 'own_stone') {
    if (val !== actor) return { ok: false, reason: '请点选一枚己方棋子' }
    if (isShielded(state, target.r, target.c)) return { ok: false, reason: '该棋子已拥有圣盾保护' }
  }
  if (skill.target === 'empty_cell') {
    if (val !== 0) return { ok: false, reason: '请点选空白交叉点' }
    if (state.sealed[cellKey(target.r, target.c)] > 0) return { ok: false, reason: '该格已被封锁' }
    if (state.traps.some(t => t.r === target.r && t.c === target.c && t.owner === actor)) {
      return { ok: false, reason: '该格已盖放你的陷阱' }
    }
  }
  if (skill.target === 'any_cell') {
    if (skill.effect === 'aoe_clear') {
      const hits = getFlamestrikeTargets(state, target.r, target.c, actor)
      if (hits.length === 0) {
        return { ok: false, reason: '十字范围内没有可清除的无护盾敌方棋子' }
      }
    } else if (skill.effect === 'cyclone_sweep') {
      if (val !== 0 && isShielded(state, target.r, target.c)) {
        return { ok: false, reason: '该棋子有圣盾保护，旋风无法吹散！' }
      }
      if (val === 0 && state.sealed[cellKey(target.r, target.c)] > 0) {
        return { ok: false, reason: '该格已被封锁' }
      }
    }
  }
  return { ok: true, skill }
}

export function castSkill(state, skillId, target, rules = DEFAULT_RULES_PARAMS) {
  const actor = state.currentPlayer
  const check = canCastSkill(state, skillId, target)
  if (!check.ok || !check.skill) return { ok: false, reason: check.reason, actor }
  const skill = check.skill

  pushUndoSnapshot(state)

  state.resources[actor] -= skill.cost
  state.skillsUsed[actor] += 1
  state.skillsCastThisTurn += 1
  if (skill.cooldown && skill.cooldown > 0) {
    state.cooldowns[actor][skill.id] = skill.cooldown
  }
  if (state.ruleset === 'hearthstone') {
    const idx = state.hands[actor].indexOf(skill.id)
    if (idx >= 0) {
      state.hands[actor].splice(idx, 1)
      state.discards[actor].push(skill.id)
    }
  }
  state.savedAt = Date.now()

  if (skill.effect === 'extra_move') {
    state.extraPlacements += 1
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」，本回合可连落两子！`,
    })
    return { ok: true, event: 'extra_move', skillId: skill.id, skillName: skill.name, actor }
  }

  if (skill.effect === 'draw_cards') {
    const drawn = drawHearthstoneCards(state, actor, skill.drawCount ?? 2)
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」，补充了 ${drawn.length} 张法术牌`,
    })
    return {
      ok: true,
      event: 'cards_drawn',
      skillId: skill.id,
      skillName: skill.name,
      drawnCards: drawn,
      actor,
    }
  }

  const { r, c } = target
  if (skill.effect === 'shield_stone') {
    const turns = skill.shieldTurns ?? 3
    state.shields[cellKey(r, c)] = turns
    setHighlight(state, { r, c }, actor, 'skill')
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      coord: { r, c },
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}在 ${coordLabel(r, c)} 施放「${skill.name}」（${turns} 回合免疫破坏）`,
    })
    return { ok: true, event: 'shielded', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
  }

  if (skill.effect === 'capture_enemy') {
    state.board[cellIndex(r, c)] = actor
    delete state.shields[cellKey(r, c)]
    state.lastMove = { r, c }
    setHighlight(state, { r, c }, actor, 'skill')
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      coord: { r, c },
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」夺取 ${coordLabel(r, c)}`,
    })
    const winLine = findWinLineAt(state.board, r, c, actor)
    if (winLine.length >= 5) {
      state.phase = 'won'
      state.winner = actor
      state.endedBy = 'five_in_a_row'
      state.winLine = winLine
      state.score = computeMatchScore(state, rules)
      return { ok: true, event: 'won', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
    }
    advanceTurn(state)
    return { ok: true, event: 'captured', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
  }

  if (skill.effect === 'aoe_clear') {
    const maxHits = skill.maxAoeHits ?? 3
    const hits = getFlamestrikeTargets(state, r, c, actor).slice(0, maxHits)
    for (const pt of hits) {
      state.board[cellIndex(pt.r, pt.c)] = 0
      delete state.shields[cellKey(pt.r, pt.c)]
    }
    setHighlight(state, { r, c }, actor, 'aoe')
    const labels = hits.map(pt => coordLabel(pt.r, pt.c)).join('、')
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      coord: { r, c },
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」横扫 ${labels}（清除 ${hits.length} 子）`,
    })
    advanceTurn(state)
    return {
      ok: true,
      event: 'aoe_cleared',
      coord: { r, c },
      affectedCoords: hits,
      skillId: skill.id,
      skillName: skill.name,
      actor,
    }
  }

  if (skill.effect === 'cyclone_sweep') {
    const hadStone = state.board[cellIndex(r, c)] !== 0
    const sweptEnemyTrap = state.traps.find(t => t.r === r && t.c === c && t.owner !== actor)
    state.traps = state.traps.filter(t => !(t.r === r && t.c === c))
    setHighlight(state, { r, c }, actor, 'skill')

    if (hadStone) {
      state.board[cellIndex(r, c)] = 0
      delete state.shields[cellKey(r, c)]
      state.sealed[cellKey(r, c)] = 2
      state.history.push({
        turn: state.turnNumber,
        player: actor,
        kind: 'skill',
        coord: { r, c },
        skillId: skill.id,
        note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」吹散并封锁 ${coordLabel(r, c)}`,
      })
      advanceTurn(state)
      return { ok: true, event: 'sealed', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
    }

    if (sweptEnemyTrap) {
      const trapLabel = sweptEnemyTrap.kind === 'mind_control' ? '洗脑陷阱' : '圣防护罩'
      state.sealed[cellKey(r, c)] = 2
      state.history.push({
        turn: state.turnNumber,
        player: actor,
        kind: 'skill',
        coord: { r, c },
        skillId: skill.id,
        note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」识破并摧毁了 ${coordLabel(r, c)} 的敌方「${trapLabel}」！`,
      })
      advanceTurn(state)
      return {
        ok: true,
        event: 'trap_swept',
        coord: { r, c },
        skillId: skill.id,
        skillName: trapLabel,
        trapKind: sweptEnemyTrap.kind,
        actor,
      }
    }

    state.sealed[cellKey(r, c)] = 2
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      coord: { r, c },
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}以「${skill.name}」横扫空位 ${coordLabel(r, c)} 并封格`,
    })
    advanceTurn(state)
    return { ok: true, event: 'sealed', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
  }

  if (skill.effect === 'remove_and_seal') {
    state.board[cellIndex(r, c)] = 0
    delete state.shields[cellKey(r, c)]
    state.sealed[cellKey(r, c)] = 2
    state.traps = state.traps.filter(t => !(t.r === r && t.c === c))
    setHighlight(state, { r, c }, actor, 'skill')
    state.history.push({
      turn: state.turnNumber,
      player: actor,
      kind: 'skill',
      coord: { r, c },
      skillId: skill.id,
      note: `${actor === 1 ? '黑方' : '白方'}发动「${skill.name}」移除并封锁 ${coordLabel(r, c)}`,
    })
    advanceTurn(state)
    return { ok: true, event: 'sealed', coord: { r, c }, skillId: skill.id, skillName: skill.name, actor }
  }

  const trapKind = skill.trapKind ?? 'bounce'
  state.traps.push({ r, c, owner: actor, kind: trapKind })
  state.history.push({
    turn: state.turnNumber,
    player: actor,
    kind: 'skill',
    coord: { r, c },
    skillId: skill.id,
    secretCoord: true,
    note: `${actor === 1 ? '黑方' : '白方'}盖放了一张陷阱卡`,
  })
  return {
    ok: true,
    event: 'trap_set',
    coord: { r, c },
    skillId: skill.id,
    skillName: skill.name,
    trapKind,
    actor,
  }
}

export function canUndoMatch(state) {
  if (state.phase !== 'playing' || state.matchMode === 'online_room' || state.undoStack.length === 0) return false
  if (state.matchMode === 'local_2p') return true
  return state.undoStack.some(s => s.currentPlayer === state.humanSide)
}

export function undoMatch(state) {
  if (state.phase !== 'playing') return { ok: false, reason: '对局已结束，无法悔棋' }
  if (state.matchMode === 'online_room') return { ok: false, reason: '联机对战模式不支持悔棋' }
  if (!canUndoMatch(state)) return { ok: false, reason: '当前没有可悔棋的步骤' }

  let target
  if (state.matchMode === 'local_2p') {
    target = state.undoStack.pop()
  } else {
    while (state.undoStack.length > 0) {
      const pop = state.undoStack.pop()
      if (pop.currentPlayer === state.humanSide) {
        target = pop
        break
      }
    }
  }
  if (!target) return { ok: false, reason: '当前没有可悔棋的步骤' }

  state.board = [...target.board]
  state.sealed = { ...target.sealed }
  state.shields = { ...target.shields }
  state.traps = target.traps.map(t => ({ ...t }))
  state.currentPlayer = target.currentPlayer
  state.turnNumber = target.turnNumber
  state.moveCount = target.moveCount
  state.resources = { 1: target.resources[1], 2: target.resources[2] }
  state.maxResources = { 1: target.maxResources[1], 2: target.maxResources[2] }
  state.extraPlacements = target.extraPlacements
  state.skillsUsed = { 1: target.skillsUsed[1], 2: target.skillsUsed[2] }
  state.cooldowns = {
    1: { ...target.cooldowns[1] },
    2: { ...target.cooldowns[2] },
  }
  state.skillsCastThisTurn = target.skillsCastThisTurn
  state.decks = { 1: [...target.decks[1]], 2: [...target.decks[2]] }
  state.hands = { 1: [...target.hands[1]], 2: [...target.hands[2]] }
  state.discards = { 1: [...target.discards[1]], 2: [...target.discards[2]] }
  state.lastMove = target.lastMove ? { ...target.lastMove } : null
  state.lastActionHighlight = target.lastActionHighlight
    ? { ...target.lastActionHighlight, coord: { ...target.lastActionHighlight.coord } }
    : null
  state.history = state.history.slice(0, target.historyLength)
  state.turnTimeLeft = state.turnDuration
  state.savedAt = Date.now()

  return { ok: true, restoredTurn: state.turnNumber }
}

export function surrenderMatch(state, surrenderingPlayer, rules = DEFAULT_RULES_PARAMS) {
  const actor =
    surrenderingPlayer ?? (state.matchMode === 'vs_bot' || state.matchMode === 'online_room' ? state.humanSide : state.currentPlayer)
  if (state.phase !== 'playing') return { ok: false, reason: '对局已结束', actor }
  const victor = otherPlayer(actor)
  state.phase = 'won'
  state.winner = victor
  state.endedBy = 'surrender'
  state.winLine = []
  state.score = computeMatchScore(state, rules)
  state.history.push({
    turn: state.turnNumber,
    player: actor,
    kind: 'surrender',
    note: `${actor === 1 ? '黑方' : '白方'}选择认输，${victor === 1 ? '黑方' : '白方'}获胜`,
  })
  state.savedAt = Date.now()
  return { ok: true, event: 'surrendered', actor }
}

export function tickMatch(state, dt) {
  if (state.phase !== 'playing') return
  state.elapsed += dt
  state.turnTimeLeft = Math.max(0, state.turnTimeLeft - dt)
}

export function resolveTurnTimeout(state, rules = DEFAULT_RULES_PARAMS) {
  if (state.phase !== 'playing' || state.turnTimeLeft > 0) return null
  const pt = pickRecommendedCell(state)
  if (!pt) {
    state.phase = 'draw'
    state.winner = null
    state.endedBy = 'draw'
    state.score = computeMatchScore(state, rules)
    return { ok: true, event: 'draw', timedOut: true, actor: state.currentPlayer }
  }
  const actor = state.currentPlayer
  const res = placeStone(state, pt.r, pt.c, rules)
  if (res.ok && state.history.length > 0) {
    const last = state.history[state.history.length - 1]
    if (last.kind === 'place') {
      last.kind = 'timeout'
      last.note = `${actor === 1 ? '黑方' : '白方'}回合超时，自动代落 ${coordLabel(pt.r, pt.c)}`
    }
  }
  return { ...res, timedOut: true }
}

export function hasNeighbor(board, r, c, radius) {
  for (let dr = -radius; dr <= radius; dr += 1) {
    for (let dc = -radius; dc <= radius; dc += 1) {
      if (dr === 0 && dc === 0) continue
      const nr = r + dr
      const nc = c + dc
      if (inBounds(nr, nc) && board[cellIndex(nr, nc)] !== 0) return true
    }
  }
  return false
}

export function evaluatePoint(board, r, c, player) {
  let score = 0
  let fours = 0
  let openThrees = 0

  for (const [dr, dc] of AXES) {
    let count = 1
    let openEnds = 0
    let jumpExtPos = 0
    let jumpExtNeg = 0
    let jumpPosOpen = false
    let jumpNegOpen = false

    for (const sign of [1, -1]) {
      let step = 1
      while (step <= 4) {
        const nr = r + dr * step * sign
        const nc = c + dc * step * sign
        if (!inBounds(nr, nc)) break
        const cell = board[cellIndex(nr, nc)]
        if (cell === player) {
          count += 1
          step += 1
        } else {
          if (cell === 0) {
            openEnds += 1
            let jCount = 0
            let jStep = step + 1
            while (jStep <= 5) {
              const jr = r + dr * jStep * sign
              const jc = c + dc * jStep * sign
              if (!inBounds(jr, jc)) break
              const jCell = board[cellIndex(jr, jc)]
              if (jCell === player) {
                jCount += 1
                jStep += 1
              } else {
                if (sign === 1) jumpPosOpen = jCell === 0
                else jumpNegOpen = jCell === 0
                break
              }
            }
            if (sign === 1) jumpExtPos = jCount
            else jumpExtNeg = jCount
          }
          break
        }
      }
    }

    const bestJumpTotal = count + Math.max(jumpExtPos, jumpExtNeg)
    const bestJumpOpen = jumpExtPos >= jumpExtNeg ? jumpPosOpen : jumpNegOpen

    if (count >= 5) {
      score += 1_000_000
    } else if (count === 4 && openEnds === 2) {
      score += 120_000
      fours += 2
    } else if (count === 4 && openEnds === 1) {
      score += 15_000
      fours += 1
    } else if (bestJumpTotal >= 4 && Math.max(jumpExtPos, jumpExtNeg) > 0) {
      score += 13_500
      fours += 1
    } else if (count === 3 && openEnds === 2) {
      score += 6_000
      openThrees += 1
    } else if (bestJumpTotal === 3 && Math.max(jumpExtPos, jumpExtNeg) > 0 && openEnds === 2 && bestJumpOpen) {
      score += 4_600
      openThrees += 1
    } else if (count === 3 && openEnds === 1) {
      score += 900
    } else if (count === 2 && openEnds === 2) {
      score += 460
    } else if (bestJumpTotal === 2 && Math.max(jumpExtPos, jumpExtNeg) > 0 && openEnds === 2 && bestJumpOpen) {
      score += 310
    } else if (count === 2 && openEnds === 1) {
      score += 90
    } else if (openEnds === 2) {
      score += 24
    }
  }

  if (fours >= 2) score += 85_000
  else if (fours >= 1 && openThrees >= 1) score += 55_000
  else if (openThrees >= 2) score += 26_000

  return score
}

export function pickRecommendedCell(state) {
  if (state.phase !== 'playing') return null
  const me = state.currentPlayer
  const enemy = otherPlayer(me)

  let hasStones = false
  for (let i = 0; i < state.board.length; i += 1) {
    if (state.board[i] !== 0) {
      hasStones = true
      break
    }
  }
  if (!hasStones && canPlaceStone(state, 7, 7).ok) return { r: 7, c: 7 }

  const candidates = []
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (!canPlaceStone(state, r, c).ok) continue
      if (!hasStones || hasNeighbor(state.board, r, c, 2)) candidates.push({ r, c })
    }
  }
  if (candidates.length === 0) {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        if (canPlaceStone(state, r, c).ok) return { r, c }
      }
    }
    return null
  }

  let best = candidates[0]
  let bestScore = -1
  for (const pt of candidates) {
    const atk = evaluatePoint(state.board, pt.r, pt.c, me)
    const def = evaluatePoint(state.board, pt.r, pt.c, enemy)
    const center = 14 - (Math.abs(pt.r - 7) + Math.abs(pt.c - 7))
    const total = atk * 1.15 + def * 1.05 + center * 2
    if (total > bestScore) {
      bestScore = total
      best = pt
    }
  }
  return best
}

export function coordLabel(r, c) {
  const col = String.fromCharCode(65 + c)
  const row = BOARD_SIZE - r
  return `${col}${row}`
}

/**
 * Produce a strictly redacted wire copy of `state` tailored for `viewer` (1 = Black, 2 = White):
 * - Strips opponent's Yu-Gi-Oh! traps and opponent trap coordinates in history
 * - Masks both Hearthstone draw piles and the opponent's hand and discard pile, preserving counts
 * - Sets `humanSide = viewer` so client HUD, 3D world, and voice protocol align automatically
 */
export function redactMatchForViewer(state, viewer) {
  const opp = otherPlayer(viewer)
  const maskedHands = {
    [viewer]: [...state.hands[viewer]],
    [opp]: new Array(state.hands[opp].length).fill(HIDDEN_CARD_ID),
  }
  const maskedDecks = {
    [viewer]: new Array(state.decks[viewer].length).fill(HIDDEN_CARD_ID),
    [opp]: new Array(state.decks[opp].length).fill(HIDDEN_CARD_ID),
  }
  const maskedDiscards = {
    [viewer]: [...state.discards[viewer]],
    [opp]: new Array(state.discards[opp].length).fill(HIDDEN_CARD_ID),
  }

  return {
    ...state,
    humanSide: viewer,
    board: [...state.board],
    sealed: { ...state.sealed },
    shields: { ...state.shields },
    traps: state.traps.filter(t => t.owner === viewer).map(t => ({ ...t })),
    resources: { 1: state.resources[1], 2: state.resources[2] },
    maxResources: { 1: state.maxResources[1], 2: state.maxResources[2] },
    skillsUsed: { 1: state.skillsUsed[1], 2: state.skillsUsed[2] },
    cooldowns: {
      1: { ...state.cooldowns[1] },
      2: { ...state.cooldowns[2] },
    },
    decks: { 1: maskedDecks[1], 2: maskedDecks[2] },
    hands: { 1: maskedHands[1], 2: maskedHands[2] },
    discards: { 1: maskedDiscards[1], 2: maskedDiscards[2] },
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    lastActionHighlight: state.lastActionHighlight
      ? { ...state.lastActionHighlight, coord: { ...state.lastActionHighlight.coord } }
      : null,
    history: state.history.slice(-60).map(item => {
      const hideTrap =
        (item.secretCoord === true || (item.kind === 'skill' && isTrapSkillId(item.skillId))) &&
        item.player !== viewer
      if (hideTrap) {
        return {
          turn: item.turn,
          player: item.player,
          kind: item.kind,
          secretCoord: true,
          note: `${item.player === 1 ? '黑方' : '白方'}盖放了一张隐藏陷阱卡`,
        }
      }
      return {
        ...item,
        ...(item.coord ? { coord: { ...item.coord } } : {}),
      }
    }),
    undoStack: [],
    winLine: state.winLine.map(pt => ({ ...pt })),
  }
}

/** Redact hidden trap coordinates / opponent drawn card names from an ActionFeedback before broadcasting. */
export function redactFeedbackForViewer(feedback, viewer) {
  if (!feedback) return null
  if (feedback.event === 'trap_set' && feedback.actor !== viewer) {
    const { coord: _c, trapKind: _tk, skillName: _sn, skillId: _sid, ...rest } = feedback
    return {
      ...rest,
      skillId: 'ygo_set_trap',
      skillName: '隐藏陷阱卡',
    }
  }
  if (feedback.event === 'cards_drawn' && feedback.actor !== viewer && Array.isArray(feedback.drawnCards)) {
    return {
      ...feedback,
      drawnCards: new Array(feedback.drawnCards.length).fill(HIDDEN_CARD_ID),
    }
  }
  return { ...feedback }
}

export function serializeMatch(state) {
  const compact = {
    ...state,
    undoStack: state.undoStack.slice(-10),
  }
  return JSON.stringify(compact)
}

function sanitizeCardList(raw, ruleset) {
  if (!Array.isArray(raw)) return []
  const valid = new Set(RULESETS[ruleset].skills.map(s => s.id))
  valid.add(HIDDEN_CARD_ID)
  return raw.filter(id => typeof id === 'string' && valid.has(id))
}

function sanitizeCooldownMap(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.floor(v)
  }
  return out
}

function sanitizeCellTurnMap(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) {
    if (/^\d{1,2},\d{1,2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = Math.floor(v)
    }
  }
  return out
}

export function deserializeMatch(raw, rules = DEFAULT_RULES_PARAMS) {
  const rCfg = rules?.rules ?? DEFAULT_RULES_PARAMS.rules
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null
    if (parsed.ruleset !== 'classic_skill' && parsed.ruleset !== 'hearthstone' && parsed.ruleset !== 'yugioh') return null
    if (parsed.matchMode !== 'local_2p' && parsed.matchMode !== 'vs_bot' && parsed.matchMode !== 'online_room') return null
    if (!Array.isArray(parsed.board) || parsed.board.length !== BOARD_SIZE * BOARD_SIZE) return null
    const board = parsed.board.map(v => (v === 1 || v === 2 ? v : 0))
    if (parsed.currentPlayer !== 1 && parsed.currentPlayer !== 2) return null
    const phase = parsed.phase === 'won' || parsed.phase === 'draw' ? parsed.phase : 'playing'
    const sealed = sanitizeCellTurnMap(parsed.sealed)
    const shields = sanitizeCellTurnMap(parsed.shields)
    const traps = Array.isArray(parsed.traps)
      ? parsed.traps
          .filter(t => !!t && typeof t === 'object' && inBounds(t.r, t.c) && (t.owner === 1 || t.owner === 2))
          .map(t => ({
            r: t.r,
            c: t.c,
            owner: t.owner,
            kind: t.kind === 'mind_control' ? 'mind_control' : 'bounce',
          }))
      : []

    const res1 = Number.isFinite(parsed.resources?.[1]) ? Math.max(0, Math.floor(parsed.resources[1])) : 0
    const res2 = Number.isFinite(parsed.resources?.[2]) ? Math.max(0, Math.floor(parsed.resources[2])) : 0
    const max1 = Number.isFinite(parsed.maxResources?.[1]) ? Math.max(1, Math.floor(parsed.maxResources[1])) : 5
    const max2 = Number.isFinite(parsed.maxResources?.[2]) ? Math.max(1, Math.floor(parsed.maxResources[2])) : 5

    const botDifficulty =
      parsed.botDifficulty === 'casual' || parsed.botDifficulty === 'master' ? parsed.botDifficulty : 'standard'
    const humanSide =
      (parsed.matchMode === 'vs_bot' || parsed.matchMode === 'online_room') && parsed.humanSide === 2 ? 2 : 1
    const forbiddenMoves = parsed.ruleset === 'classic_skill' && parsed.forbiddenMoves === true

    let decks = { 1: [], 2: [] }
    let hands = { 1: [], 2: [] }
    let discards = { 1: [], 2: [] }
    if (parsed.ruleset === 'hearthstone') {
      const hasHands = parsed.hands && Array.isArray(parsed.hands[1]) && Array.isArray(parsed.hands[2])
      if (hasHands) {
        decks = {
          1: sanitizeCardList(parsed.decks?.[1], 'hearthstone'),
          2: sanitizeCardList(parsed.decks?.[2], 'hearthstone'),
        }
        hands = {
          1: sanitizeCardList(parsed.hands?.[1], 'hearthstone').slice(0, HEARTHSTONE_MAX_HAND),
          2: sanitizeCardList(parsed.hands?.[2], 'hearthstone').slice(0, HEARTHSTONE_MAX_HAND),
        }
        discards = {
          1: sanitizeCardList(parsed.discards?.[1], 'hearthstone'),
          2: sanitizeCardList(parsed.discards?.[2], 'hearthstone'),
        }
      } else {
        const p1 = buildHearthstonePile()
        const p2 = buildHearthstonePile()
        decks = { 1: p1.deck, 2: p2.deck }
        hands = { 1: p1.hand, 2: p2.hand }
        discards = { 1: p1.discard, 2: p2.discard }
      }
    }

    const undoStack = Array.isArray(parsed.undoStack)
      ? parsed.undoStack
          .filter(
            u =>
              !!u &&
              typeof u === 'object' &&
              Array.isArray(u.board) &&
              u.board.length === BOARD_SIZE * BOARD_SIZE &&
              (u.currentPlayer === 1 || u.currentPlayer === 2),
          )
          .slice(-MAX_UNDO_HISTORY)
      : []

    return {
      version: 1,
      matchId: typeof parsed.matchId === 'string' && parsed.matchId ? parsed.matchId : makeMatchId(),
      unranked: parsed.unranked === true,
      ruleset: parsed.ruleset,
      matchMode: parsed.matchMode,
      botDifficulty,
      humanSide,
      forbiddenMoves,
      board,
      sealed,
      shields,
      traps,
      currentPlayer: parsed.currentPlayer,
      turnNumber: Number.isFinite(parsed.turnNumber) ? Math.max(1, Math.floor(parsed.turnNumber)) : 1,
      moveCount: Number.isFinite(parsed.moveCount) ? Math.max(0, Math.floor(parsed.moveCount)) : 0,
      resources: { 1: res1, 2: res2 },
      maxResources: { 1: max1, 2: max2 },
      extraPlacements: Number.isFinite(parsed.extraPlacements) ? Math.max(0, Math.floor(parsed.extraPlacements)) : 0,
      skillsUsed: {
        1: Number.isFinite(parsed.skillsUsed?.[1]) ? Math.max(0, Math.floor(parsed.skillsUsed[1])) : 0,
        2: Number.isFinite(parsed.skillsUsed?.[2]) ? Math.max(0, Math.floor(parsed.skillsUsed[2])) : 0,
      },
      cooldowns: {
        1: sanitizeCooldownMap(parsed.cooldowns?.[1]),
        2: sanitizeCooldownMap(parsed.cooldowns?.[2]),
      },
      skillsCastThisTurn: Number.isFinite(parsed.skillsCastThisTurn)
        ? Math.max(0, Math.floor(parsed.skillsCastThisTurn))
        : 0,
      decks,
      hands,
      discards,
      lastMove:
        parsed.lastMove && inBounds(parsed.lastMove.r, parsed.lastMove.c)
          ? { r: parsed.lastMove.r, c: parsed.lastMove.c }
          : null,
      lastActionHighlight:
        parsed.lastActionHighlight &&
        parsed.lastActionHighlight.coord &&
        inBounds(parsed.lastActionHighlight.coord.r, parsed.lastActionHighlight.coord.c)
          ? parsed.lastActionHighlight
          : null,
      history: Array.isArray(parsed.history) ? parsed.history.slice(-60) : [],
      undoStack,
      elapsed: Number.isFinite(parsed.elapsed) ? Math.max(0, parsed.elapsed) : 0,
      turnTimeLeft: Number.isFinite(parsed.turnTimeLeft) ? Math.max(0, parsed.turnTimeLeft) : rCfg.turnSeconds,
      turnDuration: Number.isFinite(parsed.turnDuration) ? Math.max(10, parsed.turnDuration) : rCfg.turnSeconds,
      phase,
      winner: parsed.winner === 1 || parsed.winner === 2 ? parsed.winner : null,
      endedBy:
        parsed.endedBy === 'five_in_a_row' || parsed.endedBy === 'surrender' || parsed.endedBy === 'draw'
          ? parsed.endedBy
          : null,
      winLine: Array.isArray(parsed.winLine) ? parsed.winLine.filter(pt => pt && inBounds(pt.r, pt.c)) : [],
      score: Number.isFinite(parsed.score) ? Math.max(0, Math.floor(parsed.score)) : 0,
      savedAt: Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function saveActiveMatch(state, storage = globalThis.localStorage) {
  try {
    if (state.matchMode === 'online_room') return
    if (state.phase === 'playing' && state.moveCount > 0) {
      storage?.setItem(ACTIVE_MATCH_KEY, serializeMatch(state))
    } else if (state.phase !== 'playing') {
      storage?.removeItem(ACTIVE_MATCH_KEY)
    }
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function loadActiveMatch(storage = globalThis.localStorage) {
  try {
    const state = deserializeMatch(storage?.getItem(ACTIVE_MATCH_KEY) ?? null)
    return state && state.phase === 'playing' && state.matchMode !== 'online_room' ? state : null
  } catch {
    return null
  }
}

export function clearActiveMatch(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(ACTIVE_MATCH_KEY)
  } catch {
    // Ignore
  }
}
