export const BOARD_SIZE: 15
export const ACTIVE_MATCH_KEY: string
export const HEARTHSTONE_MAX_HAND: 5
export const CLASSIC_MAX_SKILLS_PER_TURN: 1
export const HIDDEN_CARD_ID: '__hidden__'

export type PlayerId = 1 | 2
export type CellValue = 0 | PlayerId
export type RulesetId = 'classic_skill' | 'hearthstone' | 'yugioh'
export type MatchMode = 'local_2p' | 'vs_bot' | 'online_room'
export type MatchPhase = 'playing' | 'won' | 'draw'
export type BotDifficulty = 'casual' | 'standard' | 'master'
export type TrapKind = 'bounce' | 'mind_control'

export type SkillTarget =
  | 'instant'
  | 'enemy_stone'
  | 'any_stone'
  | 'own_stone'
  | 'empty_cell'
  | 'any_cell'

export type SkillEffect =
  | 'extra_move'
  | 'capture_enemy'
  | 'remove_and_seal'
  | 'set_trap'
  | 'shield_stone'
  | 'draw_cards'
  | 'aoe_clear'
  | 'cyclone_sweep'

export interface SkillDefinition {
  readonly id: string
  readonly name: string
  readonly badge: string
  readonly cost: number
  readonly target: SkillTarget
  readonly effect: SkillEffect
  readonly summary: string
  readonly flavor: string
  readonly cooldown?: number
  readonly trapKind?: TrapKind
  readonly drawCount?: number
  readonly shieldTurns?: number
  readonly maxAoeHits?: number
}

export interface RulesetDefinition {
  readonly id: RulesetId
  readonly name: string
  readonly subtitle: string
  readonly tag: string
  readonly prototypeNote: string
  readonly accentHex: string
  readonly resourceLabel: string
  readonly skills: readonly SkillDefinition[]
}

export interface RulesConfigLike {
  rules: {
    turnSeconds: number
    startEnergy: number
    energyCap: number
    winBaseScore: number
    efficiencyBonusPerMove: number
    skillCastBonus: number
  }
}

export const DEFAULT_RULES_PARAMS: RulesConfigLike
export const RULESETS: Record<RulesetId, RulesetDefinition>
export const RULESET_LIST: readonly RulesetDefinition[]

export interface Coord {
  r: number
  c: number
}

export interface TrapMarker {
  r: number
  c: number
  owner: PlayerId
  kind: TrapKind
}

export interface MoveRecord {
  turn: number
  player: PlayerId
  kind: 'place' | 'skill' | 'trap_trigger' | 'timeout' | 'surrender'
  coord?: Coord
  skillId?: string
  secretCoord?: boolean
  note: string
}

export interface MatchOptions {
  botDifficulty?: BotDifficulty
  humanSide?: PlayerId
  forbiddenMoves?: boolean
}

export interface LastActionHighlight {
  coord: Coord
  actor: PlayerId
  kind: 'place' | 'skill' | 'trap' | 'aoe'
  seq: number
}

export interface MatchUndoSnapshot {
  board: CellValue[]
  sealed: Record<string, number>
  shields: Record<string, number>
  traps: TrapMarker[]
  currentPlayer: PlayerId
  turnNumber: number
  moveCount: number
  resources: Record<PlayerId, number>
  maxResources: Record<PlayerId, number>
  extraPlacements: number
  skillsUsed: Record<PlayerId, number>
  cooldowns: Record<PlayerId, Record<string, number>>
  skillsCastThisTurn: number
  decks: Record<PlayerId, string[]>
  hands: Record<PlayerId, string[]>
  discards: Record<PlayerId, string[]>
  lastMove: Coord | null
  historyLength: number
  turnTimeLeft: number
  lastActionHighlight: LastActionHighlight | null
}

export interface MatchState {
  version: 1
  matchId: string
  unranked: boolean
  ruleset: RulesetId
  matchMode: MatchMode
  botDifficulty: BotDifficulty
  humanSide: PlayerId
  forbiddenMoves: boolean
  board: CellValue[]
  sealed: Record<string, number>
  shields: Record<string, number>
  traps: TrapMarker[]
  currentPlayer: PlayerId
  turnNumber: number
  moveCount: number
  resources: Record<PlayerId, number>
  maxResources: Record<PlayerId, number>
  extraPlacements: number
  skillsUsed: Record<PlayerId, number>
  cooldowns: Record<PlayerId, Record<string, number>>
  skillsCastThisTurn: number
  decks: Record<PlayerId, string[]>
  hands: Record<PlayerId, string[]>
  discards: Record<PlayerId, string[]>
  lastMove: Coord | null
  lastActionHighlight: LastActionHighlight | null
  history: MoveRecord[]
  undoStack: MatchUndoSnapshot[]
  elapsed: number
  turnTimeLeft: number
  turnDuration: number
  phase: MatchPhase
  winner: PlayerId | null
  endedBy: 'five_in_a_row' | 'surrender' | 'draw' | null
  winLine: Coord[]
  score: number
  savedAt: number
}

export interface ActionFeedback {
  ok: boolean
  pending?: boolean
  reason?: string
  event?:
    | 'placed'
    | 'extra_move'
    | 'captured'
    | 'sealed'
    | 'shielded'
    | 'cards_drawn'
    | 'aoe_cleared'
    | 'trap_set'
    | 'trap_swept'
    | 'trap_triggered'
    | 'surrendered'
    | 'won'
    | 'draw'
  coord?: Coord
  affectedCoords?: Coord[]
  skillId?: string
  skillName?: string
  trapKind?: TrapKind
  drawnCards?: string[]
  timedOut?: boolean
  actor: PlayerId
}

export function cellKey(r: number, c: number): string
export function cellIndex(r: number, c: number): number
export function inBounds(r: number, c: number): boolean
export function otherPlayer(p: PlayerId): PlayerId
export function getCell(state: MatchState, r: number, c: number): CellValue
export function isShielded(state: MatchState, r: number, c: number): boolean
export function isTrapSkillId(skillId: string | undefined): boolean
export function getSkillById(ruleset: RulesetId, skillId: string): SkillDefinition | undefined
export function getBotPlayer(state: MatchState): PlayerId | null
export function isBotTurnState(state: MatchState): boolean
export function isWaitingForOpponentTurn(state: MatchState): boolean
export function getViewerPlayer(state: MatchState): PlayerId
export function getSkillCooldown(state: MatchState, player: PlayerId, skillId: string): number
export function createMatch(
  ruleset?: RulesetId,
  matchMode?: MatchMode,
  rules?: RulesConfigLike,
  options?: MatchOptions,
): MatchState
export function findWinLineAt(board: readonly CellValue[], r: number, c: number, player: PlayerId): Coord[]
export function checkBlackForbiddenMove(
  board: CellValue[],
  r: number,
  c: number,
): { forbidden: boolean; kind?: 'overline' | 'double_four' | 'double_three'; reason?: string }
export function isBoardFull(board: readonly CellValue[]): boolean
export function computeMatchScore(state: MatchState, rules?: RulesConfigLike): number
export function matchStars(state: MatchState): number
export function formatClock(seconds: number): string
export function canPlaceStone(state: MatchState, r: number, c: number): { ok: boolean; reason?: string }
export function placeStone(state: MatchState, r: number, c: number, rules?: RulesConfigLike): ActionFeedback
export function getFlamestrikeTargets(state: MatchState, r: number, c: number, actor: PlayerId): Coord[]
export function canCastSkill(
  state: MatchState,
  skillId: string,
  target?: Coord,
): { ok: boolean; reason?: string; skill?: SkillDefinition }
export function castSkill(state: MatchState, skillId: string, target?: Coord, rules?: RulesConfigLike): ActionFeedback
export function canUndoMatch(state: MatchState): boolean
export function undoMatch(state: MatchState): { ok: boolean; reason?: string; restoredTurn?: number }
export function surrenderMatch(state: MatchState, surrenderingPlayer?: PlayerId, rules?: RulesConfigLike): ActionFeedback
export function tickMatch(state: MatchState, dt: number): void
export function resolveTurnTimeout(state: MatchState, rules?: RulesConfigLike): ActionFeedback | null
export function hasNeighbor(board: readonly CellValue[], r: number, c: number, radius: number): boolean
export function evaluatePoint(board: readonly CellValue[], r: number, c: number, player: PlayerId): number
export function pickRecommendedCell(state: MatchState): Coord | null
export function coordLabel(r: number, c: number): string
export function redactMatchForViewer(state: MatchState, viewer: PlayerId): MatchState
export function redactFeedbackForViewer(feedback: ActionFeedback | null, viewer: PlayerId): ActionFeedback | null
export function serializeMatch(state: MatchState): string
export function deserializeMatch(raw: string | null, rules?: RulesConfigLike): MatchState | null
export function saveActiveMatch(
  state: MatchState,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | undefined,
): void
export function loadActiveMatch(storage?: Pick<Storage, 'getItem'> | undefined): MatchState | null
export function clearActiveMatch(storage?: Pick<Storage, 'removeItem'> | undefined): void
