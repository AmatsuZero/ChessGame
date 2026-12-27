import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { RoomManager } from '../server/rooms.mjs'
import { createRoomsMiddleware } from '../server/rooms-http.mjs'
import { canUndoMatch, HIDDEN_CARD_ID } from '../server/rules-engine.mjs'

function createTestServer() {
  const manager = new RoomManager({ autoTick: false })
  const middleware = createRoomsMiddleware(manager)
  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 404
      res.end('not found')
    })
  })
  return { manager, server }
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server')
  return `http://127.0.0.1:${addr.port}`
}

async function openSse(url) {
  const events = []
  const waiters = []
  let req = null
  let resStream = null

  await new Promise((resolve, reject) => {
    req = http.get(url, res => {
      resStream = res
      res.setEncoding('utf8')
      let buf = ''
      res.on('data', chunk => {
        buf += chunk
        let idx = buf.indexOf('\n\n')
        while (idx !== -1) {
          const frame = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          idx = buf.indexOf('\n\n')
          let eventName = 'message'
          let dataLine = ''
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim()
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim()
          }
          if (!dataLine) continue
          const parsed = { event: eventName, data: JSON.parse(dataLine) }
          events.push(parsed)
          for (let i = waiters.length - 1; i >= 0; i -= 1) {
            if (waiters[i].predicate(parsed)) {
              const hit = waiters.splice(i, 1)[0]
              hit.resolve(parsed)
            }
          }
        }
      })
      resolve()
    })
    req.on('error', reject)
  })

  return {
    events,
    waitFor(predicate, timeoutMs = 3000) {
      const existing = events.find(predicate)
      if (existing) return Promise.resolve(existing)
      return new Promise((resolve, reject) => {
        const entry = {
          predicate,
          resolve: ev => {
            clearTimeout(timer)
            resolve(ev)
          },
        }
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(entry)
          if (idx >= 0) waiters.splice(idx, 1)
          reject(new Error('SSE event timeout'))
        }, timeoutMs)
        waiters.push(entry)
      })
    },
    close() {
      try {
        resStream?.destroy()
        req?.destroy()
      } catch {
        // ignore cleanup error
      }
    },
  }
}

describe('Track 4 authoritative multiplayer RoomManager', () => {
  const servers = []

  afterEach(async () => {
    while (servers.length > 0) {
      const item = servers.pop()
      item.manager.dispose()
      await new Promise(resolve => item.server.close(() => resolve()))
    }
  })

  it('handles create -> join -> token reclaim reconnect -> room full rejection', () => {
    const mgr = new RoomManager({ autoTick: false })
    try {
      const created = mgr.createRoom({ ruleset: 'classic_skill', forbiddenMoves: true, nickname: '房主黑棋' })
      expect(created.ok).toBe(true)
      expect(created.code).toMatch(/^[A-Z2-9]{6}$/)
      expect(created.playerId).toBe(1)
      expect(created.snapshot.status).toBe('waiting')
      expect(created.snapshot.match.matchMode).toBe('online_room')
      expect(created.snapshot.match.forbiddenMoves).toBe(true)
      expect(created.snapshot.match.maxResources).toEqual({ 1: 6, 2: 6 })
      expect(canUndoMatch(created.snapshot.match)).toBe(false)

      // Action before opponent joins must be rejected
      const premature = mgr.performAction(created.code, created.token, { type: 'place', r: 7, c: 7 })
      expect(premature.ok).toBe(false)

      // Second player joins Seat 2 White
      const joined = mgr.joinRoom(created.code, { nickname: '访客白棋' })
      expect(joined.ok).toBe(true)
      expect(joined.playerId).toBe(2)
      expect(joined.reconnected).toBe(false)
      expect(joined.snapshot.status).toBe('playing')
      expect(joined.snapshot.players[1]?.nickname).toBe('房主黑棋')
      expect(joined.snapshot.players[2]?.nickname).toBe('访客白棋')

      // Third player without valid token is rejected
      const third = mgr.joinRoom(created.code, { nickname: '路人' })
      expect(third.ok).toBe(false)
      expect(third.status).toBe(409)

      // Seat 1 reconnects using saved token
      const reclaimed = mgr.joinRoom(created.code, { token: created.token, nickname: '房主黑棋' })
      expect(reclaimed.ok).toBe(true)
      expect(reclaimed.reconnected).toBe(true)
      expect(reclaimed.playerId).toBe(1)
    } finally {
      mgr.dispose()
    }
  })

  it('enforces turn order and redacts hidden Yu-Gi-Oh! traps on the wire', () => {
    const mgr = new RoomManager({ autoTick: false })
    try {
      const p1 = mgr.createRoom({ ruleset: 'yugioh', nickname: '黑方决斗者' })
      expect(p1.ok).toBe(true)
      const p2 = mgr.joinRoom(p1.code, { nickname: '白方决斗者' })
      expect(p2.ok).toBe(true)

      // Out-of-turn action by White is rejected
      const outOfTurn = mgr.performAction(p1.code, p2.token, { type: 'place', r: 7, c: 7 })
      expect(outOfTurn.ok).toBe(false)

      // Capture broadcast SSE payloads for White
      const whitePayloads = []
      const fakeStream = {
        writeHead() {},
        write(chunk) {
          const eventMatch = chunk.match(/event: (\w+)/)
          const dataMatch = chunk.match(/data: (.+)/)
          if (eventMatch && dataMatch) {
            whitePayloads.push({ event: eventMatch[1], payload: JSON.parse(dataMatch[1]) })
          }
        },
        end() {},
        on() {},
      }
      const attached = mgr.subscribe(p1.code, p2.token, fakeStream)
      expect(attached.ok).toBe(true)

      // Give Seat 1 enough energy and set hidden Mind Control trap at (7, 8)
      const room = mgr.rooms.get(p1.code)
      room.match.resources[1] = 6
      const trapRes = mgr.performAction(p1.code, p1.token, {
        type: 'skill',
        skillId: 'ygo_mind_trap',
        target: { r: 7, c: 8 },
      })
      expect(trapRes.ok).toBe(true)
      expect(trapRes.snapshot.match.traps).toHaveLength(1)
      expect(trapRes.snapshot.match.traps[0]).toMatchObject({ r: 7, c: 8, owner: 1, kind: 'mind_control' })

      // Seat 2 MUST NOT see Seat 1's hidden trap coordinates in snapshot, history, OR action feedback!
      const p2Snap = mgr.getSnapshot(p1.code, p2.token)
      expect(p2Snap.ok).toBe(true)
      expect(p2Snap.snapshot.match.traps).toHaveLength(0)
      const hiddenHistory = p2Snap.snapshot.match.history.find(h => h.secretCoord === true)
      expect(hiddenHistory).toBeTruthy()
      expect(hiddenHistory.skillId).toBeUndefined()
      expect(hiddenHistory.coord).toBeUndefined()
      expect(hiddenHistory.note).toContain('隐藏陷阱卡')
      expect(hiddenHistory.note).not.toContain('I8')

      const pushedAction = whitePayloads.find(e => e.event === 'action')
      expect(pushedAction).toBeTruthy()
      expect(pushedAction?.payload.feedback?.coord).toBeUndefined()
      expect(pushedAction?.payload.feedback?.trapKind).toBeUndefined()
      expect(pushedAction?.payload.snapshot.match.traps).toHaveLength(0)

      // Black places at (7,7), then White steps onto hidden trap (7,8) -> mind controlled to Black!
      expect(mgr.performAction(p1.code, p1.token, { type: 'place', r: 7, c: 7 }).ok).toBe(true)
      const triggered = mgr.performAction(p1.code, p2.token, { type: 'place', r: 7, c: 8 })
      expect(triggered.ok).toBe(true)
      expect(triggered.feedback.event).toBe('trap_triggered')
      expect(triggered.feedback.trapKind).toBe('mind_control')
      expect(triggered.snapshot.match.board[7 * 15 + 8]).toBe(1)
    } finally {
      mgr.dispose()
    }
  })

  it('masks both Hearthstone draw piles and the opponent’s hand and discard pile', () => {
    const mgr = new RoomManager({ autoTick: false })
    try {
      const p1 = mgr.createRoom({ ruleset: 'hearthstone' })
      expect(p1.ok).toBe(true)
      const p2 = mgr.joinRoom(p1.code, {})
      expect(p2.ok).toBe(true)
      const match = mgr.rooms.get(p1.code).match
      match.discards[1].push('hs_surge')
      match.discards[2].push('hs_flamestrike')

      const s1 = mgr.getSnapshot(p1.code, p1.token)
      const s2 = mgr.getSnapshot(p1.code, p2.token)
      expect(s1.ok && s2.ok).toBe(true)

      // Viewer 1 sees own real hand, opponent masked
      expect(s1.snapshot.match.hands[1].every(id => id !== HIDDEN_CARD_ID)).toBe(true)
      expect(s1.snapshot.match.hands[2].every(id => id === HIDDEN_CARD_ID)).toBe(true)
      expect(s1.snapshot.match.decks[1]).toEqual(Array(15).fill(HIDDEN_CARD_ID))
      expect(s1.snapshot.match.decks[2].every(id => id === HIDDEN_CARD_ID)).toBe(true)
      expect(s1.snapshot.match.discards[2]).toEqual([HIDDEN_CARD_ID])

      // Viewer 2 sees own real hand, opponent masked
      expect(s2.snapshot.match.hands[2].every(id => id !== HIDDEN_CARD_ID)).toBe(true)
      expect(s2.snapshot.match.hands[1].every(id => id === HIDDEN_CARD_ID)).toBe(true)
      expect(s2.snapshot.match.decks[2]).toEqual(Array(15).fill(HIDDEN_CARD_ID))
      expect(s2.snapshot.match.discards[1]).toEqual([HIDDEN_CARD_ID])
    } finally {
      mgr.dispose()
    }
  })

  it('resolves authoritative timeout auto-move, surrender, and 2-player swap-sides rematch', () => {
    const mgr = new RoomManager({ autoTick: false })
    try {
      const p1 = mgr.createRoom({ ruleset: 'classic_skill', nickname: '棋手甲' })
      expect(p1.ok).toBe(true)
      const p2 = mgr.joinRoom(p1.code, { nickname: '棋手乙' })
      expect(p2.ok).toBe(true)

      // Expire turn clock -> server auto-places a stone for Black and switches to White
      const room = mgr.rooms.get(p1.code)
      room.match.turnTimeLeft = 0.2
      mgr.tickAll(1.0)
      expect(room.match.moveCount).toBe(1)
      expect(room.match.currentPlayer).toBe(2)

      // White surrenders -> Black wins
      const surr = mgr.performAction(p1.code, p2.token, { type: 'surrender' })
      expect(surr.ok).toBe(true)
      expect(surr.snapshot.status).toBe('ended')
      expect(surr.snapshot.match.phase).toBe('won')
      expect(surr.snapshot.match.winner).toBe(1)
      expect(surr.snapshot.match.endedBy).toBe('surrender')

      // Two-player rematch handshake swaps Seat 1 <-> Seat 2 while keeping tokens valid!
      const req1 = mgr.requestRematch(p1.code, p1.token)
      expect(req1.ok).toBe(true)
      expect(req1.started).toBe(false)
      expect(req1.snapshot.players[1]?.rematchRequested).toBe(true)

      const req2 = mgr.requestRematch(p1.code, p2.token)
      expect(req2.ok).toBe(true)
      expect(req2.started).toBe(true)
      expect(req2.snapshot.round).toBe(2)
      expect(req2.snapshot.status).toBe('playing')
      expect(req2.snapshot.match.moveCount).toBe(0)

      // Original P2 (棋手乙) is now Seat 1 Black, original P1 (棋手甲) is now Seat 2 White!
      expect(req2.playerId).toBe(1)
      const p1Round2 = mgr.getSnapshot(p1.code, p1.token)
      expect(p1Round2.ok).toBe(true)
      expect(p1Round2.snapshot.you.playerId).toBe(2)
      expect(p1Round2.snapshot.players[1]?.nickname).toBe('棋手乙')
      expect(p1Round2.snapshot.players[2]?.nickname).toBe('棋手甲')
    } finally {
      mgr.dispose()
    }
  })

  it('runs the clock from server time and rejects stale turns and rounds', () => {
    let now = 1000
    const mgr = new RoomManager({ autoTick: false, now: () => now })
    const black = mgr.createRoom()
    now += 60_000
    mgr.tickAll()
    expect(mgr.getSnapshot(black.code, black.token).snapshot.match.elapsed).toBe(0)
    const white = mgr.joinRoom(black.code)
    const duration = white.snapshot.match.turnDuration
    now += (duration + 1) * 1000
    expect(mgr.performAction(black.code, black.token, { type: 'place', r: 0, c: 0, round: 1, turnNumber: 1 }).status).toBe(409)
    const { match } = mgr.getSnapshot(black.code, white.token).snapshot
    expect(match.moveCount).toBe(1)
    expect(match.elapsed).toBe(duration)
    expect(match.turnTimeLeft).toBe(duration)
    expect(match.history[0].kind).toBe('timeout')

    mgr.performAction(black.code, white.token, { type: 'surrender', round: 1 })
    mgr.requestRematch(black.code, black.token, 1)
    expect(mgr.requestRematch(black.code, white.token, 1).started).toBe(true)
    expect(mgr.performAction(black.code, white.token, { type: 'surrender', round: 1 }).status).toBe(409)
    expect(mgr.getSnapshot(black.code, black.token).snapshot.status).toBe('playing')
    mgr.dispose()
  })

  it('settles an explicit departure and retains the result for a disconnected opponent', () => {
    const mgr = new RoomManager({ autoTick: false })
    const black = mgr.createRoom()
    const white = mgr.joinRoom(black.code)
    const stream = { writeHead() {}, write() {}, end() {}, on: (_event, close) => close() }
    mgr.subscribe(black.code, white.token, stream)
    expect(mgr.getSnapshot(black.code, white.token).snapshot.players[2].online).toBe(false)

    expect(mgr.leaveRoom(black.code, black.token).ok).toBe(true)
    expect(mgr.joinRoom(black.code, { token: black.token }).status).toBe(403)
    expect(mgr.joinRoom(black.code).status).toBe(409)
    const reclaimed = mgr.joinRoom(black.code, { token: white.token })
    expect(reclaimed.snapshot.players[1]).toBeNull()
    expect(reclaimed.snapshot.match).toMatchObject({ phase: 'won', winner: 2, endedBy: 'surrender' })
    expect(mgr.requestRematch(black.code, white.token, 1).status).toBe(409)
    mgr.leaveRoom(black.code, white.token)
    expect(mgr.getSnapshot(black.code, white.token).status).toBe(404)
    mgr.dispose()
  })

  it('expires inactive rooms even when automatic moves occur', () => {
    let now = 1000
    const mgr = new RoomManager({ autoTick: false, now: () => now })
    const black = mgr.createRoom()
    mgr.joinRoom(black.code)
    now += 46 * 60 * 1000
    mgr.tickAll()
    expect(mgr.getSnapshot(black.code, black.token).status).toBe(404)
    mgr.dispose()
  })

  it('rejects malformed room inputs and coordinates at the HTTP boundary', async () => {
    const { manager, server } = createTestServer()
    servers.push({ manager, server })
    const base = await listen(server)
    const post = (path, body, token) => fetch(`${base}/api/rooms${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Room-Token': token } : {}) },
      body: JSON.stringify(body),
    })
    expect((await post('', null)).status).toBe(400)
    expect((await post('', { ruleset: 'constructor' })).status).toBe(400)
    expect((await post('', { nickname: 'x'.repeat(17_000) })).status).toBe(413)
    const host = await (await post('', {})).json()
    expect((await post(`/${host.code}/join`, { token: 'invalid' })).status).toBe(403)
    expect((await post(`/${host.code}/join`, {})).status).toBe(200)
    expect((await post(`/${host.code}/action`, { type: 'place', r: null, c: '' }, host.token)).status).toBe(400)
    expect(manager.getSnapshot(host.code, host.token).snapshot.match.moveCount).toBe(0)
  })

  it('streams real HTTP + SSE multiplayer lifecycle end-to-end', async () => {
    const { manager, server } = createTestServer()
    servers.push({ manager, server })
    const base = await listen(server)

    const lanRes = await fetch(`${base}/api/rooms/lan-info`)
    const lanJson = await lanRes.json()
    expect(lanRes.status).toBe(200)
    expect(lanJson.ok).toBe(true)
    expect(Array.isArray(lanJson.urls)).toBe(true)

    // P1 creates room
    const createRes = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleset: 'classic_skill', nickname: 'HostSSE' }),
    })
    const created = await createRes.json()
    expect(createRes.status).toBe(201)
    expect(created.ok).toBe(true)

    const p1Stream = await openSse(`${base}/api/rooms/${created.code}/events?token=${encodeURIComponent(created.token)}`)
    try {
      await p1Stream.waitFor(ev => ev.event === 'snapshot')

      // P2 joins room -> P1 receives match_started over SSE
      const joinRes = await fetch(`${base}/api/rooms/${created.code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: 'GuestSSE' }),
      })
      const joined = await joinRes.json()
      expect(joinRes.status).toBe(200)
      expect(joined.playerId).toBe(2)

      const startedEv = await p1Stream.waitFor(ev => ev.event === 'match_started')
      expect(startedEv.data.snapshot.status).toBe('playing')

      const p2Stream = await openSse(`${base}/api/rooms/${created.code}/events?token=${encodeURIComponent(joined.token)}`)
      try {
        await p2Stream.waitFor(ev => ev.event === 'snapshot')

        // P1 places stone at (7, 7) -> P2 receives live action SSE event
        const moveRes = await fetch(`${base}/api/rooms/${created.code}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Room-Token': created.token,
          },
          body: JSON.stringify({ type: 'place', r: 7, c: 7 }),
        })
        expect(moveRes.status).toBe(200)

        const p2MoveEv = await p2Stream.waitFor(ev => ev.event === 'action' && ev.data.snapshot.match.moveCount === 1)
        expect(p2MoveEv.data.snapshot.match.board[7 * 15 + 7]).toBe(1)

        // P2 surrenders -> both request rematch -> Round 2 starts over SSE with swapped sides!
        await fetch(`${base}/api/rooms/${created.code}/action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Room-Token': joined.token },
          body: JSON.stringify({ type: 'surrender' }),
        })
        await p1Stream.waitFor(ev => ev.event === 'action' && ev.data.snapshot.status === 'ended')

        await fetch(`${base}/api/rooms/${created.code}/rematch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Room-Token': created.token },
        })
        await p2Stream.waitFor(ev => ev.event === 'rematch_requested')

        await fetch(`${base}/api/rooms/${created.code}/rematch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Room-Token': joined.token },
        })
        const p1Rematch = await p1Stream.waitFor(ev => ev.event === 'rematch_started')
        const p2Rematch = await p2Stream.waitFor(ev => ev.event === 'rematch_started')
        expect(p1Rematch.data.snapshot.round).toBe(2)
        expect(p1Rematch.data.snapshot.you.playerId).toBe(2)
        expect(p2Rematch.data.snapshot.you.playerId).toBe(1)
      } finally {
        p2Stream.close()
      }
    } finally {
      p1Stream.close()
    }
  })
})
