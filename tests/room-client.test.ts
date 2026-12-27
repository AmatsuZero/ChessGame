import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMatch } from '../src/game/rules'
import { ACTIVE_ROOM_KEY, RoomClient, loadSavedRoomSession, type RoomSnapshot } from '../src/net/room-client'

class TestEventSource extends EventTarget {
  static streams: TestEventSource[] = []
  onerror: (() => void) | null = null
  closed = false

  constructor() {
    super()
    TestEventSource.streams.push(this)
  }

  close(): void {
    this.closed = true
  }

  push(type: string, snapshot: RoomSnapshot): void {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify({ snapshot }) }))
  }
}

const snapshot = (code: string, seq: number, serverTime: number, round = 1): RoomSnapshot => ({
  code,
  seq,
  serverTime,
  round,
  ruleset: 'classic_skill',
  forbiddenMoves: false,
  status: 'playing',
  you: { playerId: 1, nickname: '棋手' },
  players: { 1: null, 2: null },
  match: createMatch('classic_skill', 'online_room'),
})

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status })
}

function setup() {
  TestEventSource.streams = []
  const fetchMock = vi.fn<typeof globalThis.fetch>()
  const storage = new Map<string, string>()
  const browserWindow = Object.assign(new EventTarget(), {
    location: new URL('https://game.example/'),
    history: { replaceState: vi.fn() },
    setTimeout,
  })
  vi.stubGlobal('window', browserWindow)
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal('EventSource', TestEventSource)
  vi.stubGlobal('fetch', fetchMock)
  const callbacks = { onSnapshot: vi.fn(), onConnectionChange: vi.fn(), onRoomClosed: vi.fn() }
  const client = new RoomClient(callbacks)
  const create = async (state: RoomSnapshot) => {
    fetchMock.mockResolvedValueOnce(json({ ok: true, code: state.code, token: `seat-${state.code}`, snapshot: state }))
    expect((await client.createRoom({ ruleset: state.ruleset })).ok).toBe(true)
    return TestEventSource.streams.at(-1)!
  }
  return { browserWindow, callbacks, client, create, fetchMock, storage }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('RoomClient session lifecycle', () => {
  it('uses one authoritative state update per action and permits only a newer same-sequence clock snapshot', async () => {
    const { client, callbacks, create, fetchMock } = setup()
    const stream = await create(snapshot('SAMPLE', 1, 1000, 3))
    stream.push('snapshot', snapshot('SAMPLE', 1, 1000, 3))
    expect(client.connectionState).toBe('connected')

    let reply!: (value: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { reply = resolve }))
    const send = client.sendAction({ type: 'place', r: 7, c: 7 })
    expect(client.actionPending).toBe(true)
    expect(await client.sendAction({ type: 'place', r: 7, c: 7 })).toEqual({ ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('./api/rooms/SAMPLE/action', expect.objectContaining({
      body: JSON.stringify({ type: 'place', r: 7, c: 7, round: 3, turnNumber: 1 }),
    }))

    const played = snapshot('SAMPLE', 2, 2000, 3)
    stream.push('action', played)
    reply(json({ ok: true, snapshot: played }))
    expect((await send).ok).toBe(true)
    expect(client.actionPending).toBe(false)
    expect(callbacks.onSnapshot).toHaveBeenCalledTimes(1)

    stream.push('snapshot', snapshot('SAMPLE', 1, 2500, 3))
    stream.push('snapshot', snapshot('SAMPLE', 2, 1900, 3))
    expect(callbacks.onSnapshot).toHaveBeenCalledTimes(1)
    stream.push('snapshot', snapshot('SAMPLE', 2, 2600, 3))
    expect(callbacks.onSnapshot).toHaveBeenCalledTimes(2)
    expect(client.snapshot?.serverTime).toBe(2600)

    fetchMock.mockResolvedValueOnce(json({ ok: true, started: false }))
    expect((await client.requestRematch()).ok).toBe(true)
    expect(fetchMock).toHaveBeenLastCalledWith('./api/rooms/SAMPLE/rematch', expect.objectContaining({
      body: JSON.stringify({ round: 3 }),
    }))
  })

  it('ignores REST and SSE completions from a room that was left', async () => {
    const { client, callbacks, create, fetchMock } = setup()
    const oldStream = await create(snapshot('FIRST1', 1, 1000))
    let reply!: (value: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { reply = resolve }))
    const action = client.sendAction({ type: 'surrender' })
    await client.leaveRoom(false)
    const newStream = await create(snapshot('SECOND', 1, 1000))
    newStream.push('snapshot', snapshot('SECOND', 1, 1000))

    expect(oldStream.closed).toBe(true)
    oldStream.push('action', snapshot('FIRST1', 99, 9999))
    oldStream.onerror?.()
    reply(json({ ok: false }, 404))
    expect(await action).toEqual({ ok: false })
    expect(client.code).toBe('SECOND')
    expect(client.connectionState).toBe('connected')
    expect(callbacks.onSnapshot).not.toHaveBeenCalled()
    expect(callbacks.onRoomClosed).not.toHaveBeenCalled()
    expect(loadSavedRoomSession()?.code).toBe('SECOND')
  })

  it('streams again after a disconnect and clears the session after the server expires it', async () => {
    vi.useFakeTimers()
    const { client, callbacks, create, fetchMock, storage } = setup()
    const initial = snapshot('SAMPLE', 2, 1000)
    const stream = await create(initial)
    stream.push('snapshot', initial)
    stream.onerror?.()
    expect(stream.closed).toBe(true)
    expect(client.connectionState).toBe('reconnecting')

    const recovered = snapshot('SAMPLE', 2, 2000)
    recovered.match.turnTimeLeft = 19
    fetchMock.mockResolvedValueOnce(json({ ok: true, snapshot: recovered }))
    await vi.advanceTimersByTimeAsync(700)
    expect(client.snapshot?.match.turnTimeLeft).toBe(19)
    expect(client.connectionState).toBe('reconnecting')
    const nextStream = TestEventSource.streams.at(-1)!
    expect(nextStream).not.toBe(stream)
    nextStream.push('snapshot', recovered)
    expect(client.connectionState).toBe('connected')
    expect(callbacks.onSnapshot).toHaveBeenCalledTimes(1)

    nextStream.onerror?.()
    fetchMock.mockResolvedValueOnce(json({ ok: false }, 404))
    await vi.advanceTimersByTimeAsync(700)
    expect(client.active).toBe(false)
    expect(client.connectionState).toBe('disconnected')
    expect(storage.has(ACTIVE_ROOM_KEY)).toBe(false)
    expect(callbacks.onRoomClosed).toHaveBeenCalledTimes(1)
  })

  it('does not reopen a room if the pending entry was canceled', async () => {
    const { client, fetchMock, storage } = setup()
    let reply!: (value: Response) => void
    fetchMock.mockReturnValueOnce(new Promise(resolve => { reply = resolve }))
    const joining = client.joinRoom('SAMPLE')
    await client.leaveRoom(false)
    reply(json({ ok: true, code: 'SAMPLE', token: 'seat-token', snapshot: snapshot('SAMPLE', 1, 1000) }))

    expect(await joining).toMatchObject({ ok: false, superseded: true })
    expect(TestEventSource.streams).toHaveLength(0)
    expect(client.active).toBe(false)
    expect(storage.has(ACTIVE_ROOM_KEY)).toBe(false)
  })

  it('discards a saved seat when the server rejects its token', async () => {
    const { client, create, fetchMock } = setup()
    await create(snapshot('SAMPLE', 1, 1000))
    fetchMock.mockResolvedValueOnce(json({ ok: false, reason: '房间身份凭证无效' }, 403))

    expect(await client.reconnectSavedSession()).toMatchObject({ ok: false })
    expect(fetchMock).toHaveBeenLastCalledWith('./api/rooms/SAMPLE/join', expect.objectContaining({
      body: JSON.stringify({ nickname: '棋手', token: 'seat-SAMPLE' }),
    }))
    expect(loadSavedRoomSession()).toBe(null)
    expect(client.connectionState).toBe('disconnected')
  })
})
