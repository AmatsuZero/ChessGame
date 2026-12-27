import crypto from 'node:crypto'
import os from 'node:os'
import {
  RULESETS,
  castSkill,
  createMatch,
  inBounds,
  otherPlayer,
  placeStone,
  redactFeedbackForViewer,
  redactMatchForViewer,
  resolveTurnTimeout,
  surrenderMatch,
  tickMatch,
} from './rules-engine.mjs'

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_ROOMS = 200
const ROOM_IDLE_TTL_MS = 45 * 60 * 1000
const HEARTBEAT_MS = 15_000

function generateRoomCode(existing) {
  while (true) {
    const bytes = crypto.randomBytes(6)
    let code = ''
    for (let i = 0; i < 6; i += 1) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length]
    }
    if (!existing.has(code)) return code
  }
}

function generateToken() {
  return crypto.randomBytes(16).toString('hex')
}

export function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
}

export function sanitizeNickname(raw, fallback) {
  if (typeof raw !== 'string') return fallback
  const clean = raw.trim().replace(/[\r\n\t<>]/g, '').slice(0, 16)
  return clean || fallback
}

export function getLanAddresses() {
  const ifaces = os.networkInterfaces()
  const ips = []
  for (const list of Object.values(ifaces)) {
    if (!Array.isArray(list)) continue
    for (const info of list) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        if (!ips.includes(info.address)) ips.push(info.address)
      }
    }
  }
  return ips
}

/**
 * Authoritative in-memory real-time room manager for 万象技能五子棋:
 * - 6-character rooms supporting both cloud online play and same-Wi-Fi LAN play
 * - Per-seat cryptographic token authentication & Hearthstone-style reload/disconnect reclaim
 * - Strict server-side wire redaction (opponent Yu-Gi-Oh! traps & Hearthstone hands never leave server)
 * - Live SSE push with keepalive heartbeats, authoritative 1s turn-clock timeout, and 2-player swap-sides rematch
 */
export class RoomManager {
  constructor(opts = {}) {
    this.rooms = new Map()
    this.now = opts.now ?? (() => Date.now())
    this.tickIntervalMs = opts.tickIntervalMs ?? 1000
    this.heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS
    this.timer = null
    this.heartbeatTimer = null
    if (opts.autoTick !== false) {
      this.timer = setInterval(() => this.tickAll(), this.tickIntervalMs)
      this.timer.unref?.()
      this.heartbeatTimer = setInterval(() => this.sendHeartbeats(), this.heartbeatMs)
      this.heartbeatTimer.unref?.()
    }
  }

  dispose() {
    if (this.timer) clearInterval(this.timer)
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.timer = null
    this.heartbeatTimer = null
    for (const room of this.rooms.values()) {
      for (const seat of Object.values(room.seats)) {
        if (!seat) continue
        for (const client of seat.streams) {
          try {
            client.end()
          } catch {
            // Ignore closed socket
          }
        }
        seat.streams.clear()
      }
    }
    this.rooms.clear()
  }

  createRoom({ ruleset = 'classic_skill', forbiddenMoves = false, nickname = '' } = {}) {
    if (typeof ruleset !== 'string' || !Object.hasOwn(RULESETS, ruleset)) {
      return { ok: false, status: 400, reason: '不支持的规则集' }
    }
    this.sweepStaleRooms()
    if (this.rooms.size >= MAX_ROOMS) {
      return { ok: false, status: 503, reason: '当前在线房间已满，请稍后再试' }
    }

    const code = generateRoomCode(this.rooms)
    const token = generateToken()
    const ts = this.now()
    const forbidden = ruleset === 'classic_skill' && forbiddenMoves === true
    const match = createMatch(ruleset, 'online_room', undefined, {
      humanSide: 1,
      forbiddenMoves: forbidden,
    })

    const room = {
      code,
      ruleset,
      forbiddenMoves: forbidden,
      status: 'waiting', // 'waiting' | 'playing' | 'ended'
      round: 1,
      seq: 1,
      clockAt: ts,
      match,
      seats: {
        1: {
          playerId: 1,
          token,
          nickname: sanitizeNickname(nickname, '黑方房主'),
          online: true,
          rematchRequested: false,
          lastSeen: ts,
          streams: new Set(),
        },
        2: null,
      },
    }

    this.rooms.set(code, room)
    return {
      ok: true,
      status: 201,
      code,
      token,
      playerId: 1,
      snapshot: this.buildSnapshot(room, 1),
    }
  }

  joinRoom(rawCode, { nickname = '', token = '' } = {}) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) {
      return { ok: false, status: 404, reason: `未找到房间 ${code || '(空)'}，请确认房间号是否正确` }
    }
    const ts = this.now()

    // 1. Existing seat reclaim via saved token (Hearthstone-style reconnect / reload recovery)
    if (token) {
      const existing = this.findSeatByToken(room, token)
      if (existing) {
        existing.online = true
        existing.lastSeen = ts
        if (nickname) existing.nickname = sanitizeNickname(nickname, existing.nickname)
        this.updateClock(room, ts)
        room.seq += 1
        this.broadcastRoom(room, 'presence', null, { actor: existing.playerId, online: true, reconnected: true })
        return {
          ok: true,
          status: 200,
          code,
          token: existing.token,
          playerId: existing.playerId,
          reconnected: true,
          snapshot: this.buildSnapshot(room, existing.playerId),
        }
      }
      return { ok: false, status: 403, reason: '房间身份凭证已失效' }
    }

    // 2. Join open Seat 2 as White guest
    if (room.status !== 'waiting' || room.seats[2]) {
      return { ok: false, status: 409, reason: `房间 ${code} 已满（2/2 人）` }
    }

    const guestToken = generateToken()
    room.seats[2] = {
      playerId: 2,
      token: guestToken,
      nickname: sanitizeNickname(nickname, '白方棋友'),
      online: true,
      rematchRequested: false,
      lastSeen: ts,
      streams: new Set(),
    }
    room.status = room.match.phase === 'playing' ? 'playing' : 'ended'
    room.clockAt = ts
    room.seq += 1
    room.match.turnTimeLeft = room.match.turnDuration
    room.match.savedAt = ts

    this.broadcastRoom(room, 'match_started', null, { joinedPlayer: 2 })
    return {
      ok: true,
      status: 200,
      code,
      token: guestToken,
      playerId: 2,
      reconnected: false,
      snapshot: this.buildSnapshot(room, 2),
    }
  }

  getSnapshot(rawCode, token) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) return { ok: false, status: 404, reason: '房间不存在或已关闭' }
    const seat = this.findSeatByToken(room, token)
    if (!seat) return { ok: false, status: 403, reason: '房间身份凭证无效' }
    seat.lastSeen = this.now()
    this.updateClock(room, seat.lastSeen)
    return { ok: true, status: 200, snapshot: this.buildSnapshot(room, seat.playerId) }
  }

  performAction(rawCode, token, payload = {}) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) return { ok: false, status: 404, reason: '房间不存在或已关闭' }
    const seat = this.findSeatByToken(room, token)
    if (!seat) return { ok: false, status: 403, reason: '房间身份凭证无效' }

    const ts = this.now()
    seat.lastSeen = ts
    this.updateClock(room, ts)

    if (room.status === 'waiting' || !room.seats[2]) {
      return { ok: false, status: 409, reason: '请等待另一位玩家加入房间后再操作' }
    }
    if (room.match.phase !== 'playing') {
      return { ok: false, status: 409, reason: '本局已结束，请点击「再来一局」' }
    }

    const type = payload?.type
    if (payload?.round !== undefined && payload.round !== room.round) {
      return { ok: false, status: 409, reason: '对局已进入下一局，请同步后重试' }
    }
    let feedback

    if (type === 'surrender') {
      feedback = surrenderMatch(room.match, seat.playerId)
    } else {
      if (
        room.match.currentPlayer !== seat.playerId ||
        (payload?.turnNumber !== undefined && payload.turnNumber !== room.match.turnNumber)
      ) {
        return { ok: false, status: 409, reason: '当前为对手回合，请等待对方落子' }
      }
      if (type === 'place') {
        feedback = placeStone(room.match, payload.r, payload.c)
      } else if (type === 'skill') {
        const skillId = typeof payload.skillId === 'string' ? payload.skillId : ''
        const target = payload.target
        if (target !== undefined && !inBounds(target?.r, target?.c)) {
          return { ok: false, status: 400, reason: '请在棋盘上点选有效目标格' }
        }
        feedback = castSkill(room.match, skillId, target)
      } else {
        return { ok: false, status: 400, reason: '无效的对局操作类型' }
      }
    }

    if (!feedback.ok) {
      return { ok: false, status: 400, reason: feedback.reason ?? '操作不合法', feedback }
    }

    if (room.match.phase !== 'playing') {
      room.status = 'ended'
    }
    room.seq += 1
    this.broadcastRoom(room, 'action', feedback)

    return {
      ok: true,
      status: 200,
      feedback: redactFeedbackForViewer(feedback, seat.playerId),
      snapshot: this.buildSnapshot(room, seat.playerId),
    }
  }

  requestRematch(rawCode, token, round) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) return { ok: false, status: 404, reason: '房间不存在或已关闭' }
    const seat = this.findSeatByToken(room, token)
    if (!seat) return { ok: false, status: 403, reason: '房间身份凭证无效' }
    if (!room.seats[1] || !room.seats[2]) {
      return { ok: false, status: 409, reason: '对手已离开房间，无法开启再来一局' }
    }
    if (room.match.phase === 'playing') {
      return { ok: false, status: 409, reason: '当前对局仍在进行中' }
    }
    if (round !== undefined && round !== room.round) {
      return { ok: false, status: 409, reason: '对局已进入下一局，请同步后重试' }
    }

    const ts = this.now()
    seat.lastSeen = ts
    seat.rematchRequested = true
    room.seq += 1

    const bothReady = Boolean(room.seats[1]?.rematchRequested && room.seats[2]?.rematchRequested)
    if (!bothReady) {
      this.broadcastRoom(room, 'rematch_requested', null, { requestedBy: seat.playerId })
      return {
        ok: true,
        status: 200,
        started: false,
        snapshot: this.buildSnapshot(room, seat.playerId),
      }
    }

    // Both players agreed -> swap Black/White sides fairly and start next round!
    const oldBlack = room.seats[1]
    const oldWhite = room.seats[2]
    oldBlack.playerId = 2
    oldBlack.rematchRequested = false
    oldWhite.playerId = 1
    oldWhite.rematchRequested = false
    room.seats[1] = oldWhite
    room.seats[2] = oldBlack

    room.round += 1
    room.status = 'playing'
    room.match = createMatch(room.ruleset, 'online_room', undefined, {
      humanSide: 1,
      forbiddenMoves: room.forbiddenMoves,
    })
    room.clockAt = ts
    room.seq += 1

    this.broadcastRoom(room, 'rematch_started', null, { round: room.round })
    // seat reference was mutated in place, so seat.playerId is now the caller's new swapped side!
    return {
      ok: true,
      status: 200,
      started: true,
      playerId: seat.playerId,
      snapshot: this.buildSnapshot(room, seat.playerId),
    }
  }

  leaveRoom(rawCode, token) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) return { ok: true, status: 200 }
    const seat = this.findSeatByToken(room, token)
    if (!seat) return { ok: false, status: 403, reason: '房间身份凭证无效' }

    const player = seat.playerId
    room.seats[player] = null
    const streams = [...seat.streams]
    seat.streams.clear()
    for (const stream of streams) {
      try {
        stream.end()
      } catch {
        // Ignore
      }
    }
    room.seq += 1

    const opp = room.seats[otherPlayer(player)]
    if (!opp) {
      this.rooms.delete(code)
      return { ok: true, status: 200 }
    }
    opp.lastSeen = this.now()
    opp.rematchRequested = false
    const feedback = room.status === 'playing' ? surrenderMatch(room.match, player) : null
    room.status = 'ended'
    this.broadcastRoom(room, feedback ? 'action' : 'presence', feedback, { actor: player, online: false, left: true })
    return { ok: true, status: 200 }
  }

  subscribe(rawCode, token, res) {
    const code = normalizeRoomCode(rawCode)
    const room = this.rooms.get(code)
    if (!room) return { ok: false, status: 404, reason: '房间不存在或已关闭' }
    const seat = this.findSeatByToken(room, token)
    if (!seat) return { ok: false, status: 403, reason: '房间身份凭证无效' }

    const ts = this.now()
    this.updateClock(room, ts)
    const wasOffline = !seat.online
    seat.online = true
    seat.lastSeen = ts
    seat.streams.add(res)

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 1500\n\n')
    this.writeEvent(res, 'snapshot', {
      type: 'snapshot',
      seq: room.seq,
      snapshot: this.buildSnapshot(room, seat.playerId),
    })

    if (wasOffline) {
      room.seq += 1
      this.broadcastRoom(room, 'presence', null, { actor: seat.playerId, online: true, reconnected: true })
    }

    const cleanup = () => {
      if (!seat.streams.delete(res)) return
      if (seat.streams.size === 0 && this.rooms.get(code) === room) {
        seat.online = false
        seat.lastSeen = this.now()
        room.seq += 1
        this.broadcastRoom(room, 'presence', null, { actor: seat.playerId, online: false })
      }
    }
    res.on('close', cleanup)
    return { ok: true, status: 200 }
  }

  updateClock(room, ts, dtSeconds = (ts - room.clockAt) / 1000) {
    if (room.status !== 'playing') return
    room.clockAt = ts
    tickMatch(room.match, Math.min(room.match.turnTimeLeft, Math.max(0, dtSeconds)))
    const autoRes = resolveTurnTimeout(room.match)
    if (autoRes?.ok) {
      if (room.match.phase !== 'playing') room.status = 'ended'
      room.seq += 1
      this.broadcastRoom(room, 'action', autoRes)
    }
  }

  tickAll(dtSeconds) {
    const ts = this.now()
    for (const room of this.rooms.values()) this.updateClock(room, ts, dtSeconds)
    this.sweepStaleRooms()
  }

  sendHeartbeats() {
    for (const room of this.rooms.values()) {
      for (const seat of Object.values(room.seats)) {
        if (!seat) continue
        for (const stream of [...seat.streams]) {
          try {
            stream.write(': ping\n\n')
          } catch {
            seat.streams.delete(stream)
          }
        }
      }
    }
  }

  sweepStaleRooms() {
    const ts = this.now()
    for (const [code, room] of this.rooms.entries()) {
      const anyStream =
        (room.seats[1]?.streams.size ?? 0) > 0 || (room.seats[2]?.streams.size ?? 0) > 0
      const lastSeen = Math.max(room.seats[1]?.lastSeen ?? 0, room.seats[2]?.lastSeen ?? 0)
      if (!anyStream && ts - lastSeen > ROOM_IDLE_TTL_MS) {
        this.rooms.delete(code)
      }
    }
  }

  findSeatByToken(room, token) {
    if (!token || typeof token !== 'string') return null
    if (room.seats[1]?.token === token) return room.seats[1]
    if (room.seats[2]?.token === token) return room.seats[2]
    return null
  }

  buildSnapshot(room, viewer) {
    const s1 = room.seats[1]
    const s2 = room.seats[2]
    return {
      code: room.code,
      ruleset: room.ruleset,
      forbiddenMoves: room.forbiddenMoves,
      status: room.status,
      round: room.round,
      seq: room.seq,
      serverTime: this.now(),
      you: {
        playerId: viewer,
        nickname: room.seats[viewer]?.nickname ?? (viewer === 1 ? '黑方' : '白方'),
      },
      players: {
        1: s1
          ? {
              playerId: 1,
              nickname: s1.nickname,
              online: s1.online,
              rematchRequested: s1.rematchRequested,
            }
          : null,
        2: s2
          ? {
              playerId: 2,
              nickname: s2.nickname,
              online: s2.online,
              rematchRequested: s2.rematchRequested,
            }
          : null,
      },
      match: redactMatchForViewer(room.match, viewer),
    }
  }

  broadcastRoom(room, eventType, rawFeedback = null, meta = undefined) {
    for (const pid of [1, 2]) {
      const seat = room.seats[pid]
      if (!seat || seat.streams.size === 0) continue
      const payload = {
        type: eventType,
        seq: room.seq,
        ...(rawFeedback ? { feedback: redactFeedbackForViewer(rawFeedback, pid) } : {}),
        ...(meta ? { meta } : {}),
        snapshot: this.buildSnapshot(room, pid),
      }
      for (const stream of [...seat.streams]) {
        try {
          this.writeEvent(stream, eventType, payload)
        } catch {
          seat.streams.delete(stream)
        }
      }
    }
  }

  writeEvent(res, eventName, data) {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
  }
}

export const defaultRoomManager = new RoomManager()
