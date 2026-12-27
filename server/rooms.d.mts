import type { ActionFeedback, Coord, MatchState, PlayerId, RulesetId } from './rules-engine.mjs'

export interface RoomSeatView {
  playerId: PlayerId
  nickname: string
  online: boolean
  rematchRequested: boolean
}

export interface RoomSnapshot {
  code: string
  ruleset: RulesetId
  forbiddenMoves: boolean
  status: 'waiting' | 'playing' | 'ended'
  round: number
  seq: number
  serverTime: number
  you: {
    playerId: PlayerId
    nickname: string
  }
  players: {
    1: RoomSeatView | null
    2: RoomSeatView | null
  }
  match: MatchState
}

export type RoomErr = { ok: false; status: number; reason: string; feedback?: ActionFeedback }

export interface RoomManagerOptions {
  autoTick?: boolean
  tickIntervalMs?: number
  heartbeatMs?: number
  now?: () => number
}

export interface SseResponseLike {
  writeHead(status: number, headers: Record<string, string>): void
  write(chunk: string): void
  end(): void
  on(event: string, listener: () => void): void
}

export function normalizeRoomCode(raw: unknown): string
export function sanitizeNickname(raw: unknown, fallback: string): string
export function getLanAddresses(): string[]

export class RoomManager {
  rooms: Map<string, any>
  constructor(opts?: RoomManagerOptions)
  dispose(): void
  createRoom(opts?: {
    ruleset?: RulesetId
    forbiddenMoves?: boolean
    nickname?: string
  }):
    | { ok: true; status: number; code: string; token: string; playerId: PlayerId; snapshot: RoomSnapshot }
    | RoomErr
  joinRoom(
    rawCode: string,
    opts?: { nickname?: string; token?: string },
  ):
    | {
        ok: true
        status: number
        code: string
        token: string
        playerId: PlayerId
        reconnected: boolean
        snapshot: RoomSnapshot
      }
    | RoomErr
  getSnapshot(rawCode: string, token: string): { ok: true; status: number; snapshot: RoomSnapshot } | RoomErr
  performAction(
    rawCode: string,
    token: string,
    payload?: { type?: 'place' | 'skill' | 'surrender'; r?: number; c?: number; skillId?: string; target?: Coord; round?: number; turnNumber?: number },
  ):
    | { ok: true; status: number; feedback: ActionFeedback; snapshot: RoomSnapshot }
    | RoomErr
  requestRematch(
    rawCode: string,
    token: string,
    round?: number,
  ):
    | { ok: true; status: number; started: boolean; playerId?: PlayerId; snapshot: RoomSnapshot }
    | RoomErr
  leaveRoom(rawCode: string, token: string): { ok: true; status: number } | RoomErr
  subscribe(rawCode: string, token: string, res: SseResponseLike): { ok: true; status: number } | RoomErr
  tickAll(dtSeconds?: number): void
  sendHeartbeats(): void
  sweepStaleRooms(): void
}
