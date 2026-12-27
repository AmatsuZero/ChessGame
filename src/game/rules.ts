import { CONFIG } from './config'
import {
  ACTIVE_MATCH_KEY,
  BOARD_SIZE,
  CLASSIC_MAX_SKILLS_PER_TURN,
  HIDDEN_CARD_ID,
  HEARTHSTONE_MAX_HAND,
  RULESET_LIST,
  RULESETS,
  canCastSkill,
  canPlaceStone,
  canUndoMatch,
  castSkill as coreCastSkill,
  cellIndex,
  cellKey,
  checkBlackForbiddenMove,
  clearActiveMatch,
  computeMatchScore as coreComputeMatchScore,
  coordLabel,
  createMatch as coreCreateMatch,
  deserializeMatch as coreDeserializeMatch,
  evaluatePoint,
  findWinLineAt,
  formatClock,
  getBotPlayer,
  getCell,
  getFlamestrikeTargets,
  getSkillById,
  getSkillCooldown,
  getViewerPlayer,
  hasNeighbor,
  inBounds,
  isBoardFull,
  isBotTurnState,
  isShielded,
  isTrapSkillId,
  isWaitingForOpponentTurn,
  loadActiveMatch,
  matchStars,
  otherPlayer,
  pickRecommendedCell,
  placeStone as corePlaceStone,
  redactFeedbackForViewer,
  redactMatchForViewer,
  resolveTurnTimeout as coreResolveTurnTimeout,
  saveActiveMatch,
  serializeMatch,
  surrenderMatch as coreSurrenderMatch,
  tickMatch,
  undoMatch,
  type ActionFeedback,
  type BotDifficulty,
  type CellValue,
  type Coord,
  type LastActionHighlight,
  type MatchMode,
  type MatchOptions,
  type MatchPhase,
  type MatchState,
  type MatchUndoSnapshot,
  type MoveRecord,
  type PlayerId,
  type RulesConfigLike,
  type RulesetDefinition,
  type RulesetId,
  type SkillDefinition,
  type SkillEffect,
  type SkillTarget,
  type TrapKind,
  type TrapMarker,
} from '../../server/rules-engine.mjs'

export {
  ACTIVE_MATCH_KEY,
  BOARD_SIZE,
  CLASSIC_MAX_SKILLS_PER_TURN,
  HIDDEN_CARD_ID,
  HEARTHSTONE_MAX_HAND,
  RULESET_LIST,
  RULESETS,
  canCastSkill,
  canPlaceStone,
  canUndoMatch,
  cellIndex,
  cellKey,
  checkBlackForbiddenMove,
  clearActiveMatch,
  coordLabel,
  evaluatePoint,
  findWinLineAt,
  formatClock,
  getBotPlayer,
  getCell,
  getFlamestrikeTargets,
  getSkillById,
  getSkillCooldown,
  getViewerPlayer,
  hasNeighbor,
  inBounds,
  isBoardFull,
  isBotTurnState,
  isShielded,
  isTrapSkillId,
  isWaitingForOpponentTurn,
  loadActiveMatch,
  matchStars,
  otherPlayer,
  pickRecommendedCell,
  redactFeedbackForViewer,
  redactMatchForViewer,
  saveActiveMatch,
  serializeMatch,
  tickMatch,
  undoMatch,
}

export type {
  ActionFeedback,
  BotDifficulty,
  CellValue,
  Coord,
  LastActionHighlight,
  MatchMode,
  MatchOptions,
  MatchPhase,
  MatchState,
  MatchUndoSnapshot,
  MoveRecord,
  PlayerId,
  RulesConfigLike,
  RulesetDefinition,
  RulesetId,
  SkillDefinition,
  SkillEffect,
  SkillTarget,
  TrapKind,
  TrapMarker,
}

export function createMatch(
  ruleset: RulesetId = 'classic_skill',
  matchMode: MatchMode = 'local_2p',
  rules: RulesConfigLike = CONFIG,
  options: MatchOptions = {},
): MatchState {
  return coreCreateMatch(ruleset, matchMode, rules, options)
}

export function computeMatchScore(state: MatchState, rules: RulesConfigLike = CONFIG): number {
  return coreComputeMatchScore(state, rules)
}

export function placeStone(state: MatchState, r: number, c: number, rules: RulesConfigLike = CONFIG): ActionFeedback {
  return corePlaceStone(state, r, c, rules)
}

export function castSkill(
  state: MatchState,
  skillId: string,
  target?: Coord,
  rules: RulesConfigLike = CONFIG,
): ActionFeedback {
  return coreCastSkill(state, skillId, target, rules)
}

export function surrenderMatch(
  state: MatchState,
  surrenderingPlayer?: PlayerId,
  rules: RulesConfigLike = CONFIG,
): ActionFeedback {
  return coreSurrenderMatch(state, surrenderingPlayer, rules)
}

export function resolveTurnTimeout(state: MatchState, rules: RulesConfigLike = CONFIG): ActionFeedback | null {
  return coreResolveTurnTimeout(state, rules)
}

export function deserializeMatch(raw: string | null, rules: RulesConfigLike = CONFIG): MatchState | null {
  return coreDeserializeMatch(raw, rules)
}

export { pickBotAction, type BotDecision } from './ai'
