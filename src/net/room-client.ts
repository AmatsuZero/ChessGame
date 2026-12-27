import type { RoomSnapshot } from '../../server/rooms.mjs'
import type { ActionFeedback, Coord, PlayerId, RulesetId } from '../game/rules'

export type { RoomSnapshot } from '../../server/rooms.mjs'

export const ACTIVE_ROOM_KEY = 'gomoku3d.activeRoom.v1'

export interface SavedRoomSession {
  code: string
  token: string
  playerId: PlayerId
  nickname: string
  ruleset: RulesetId
  savedAt: number
}

export type RoomConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

export interface RoomEventMeta {
  joinedPlayer?: PlayerId
  requestedBy?: PlayerId
  round?: number
  actor?: PlayerId
  online?: boolean
  reconnected?: boolean
  left?: boolean
}

export interface RoomClientCallbacks {
  onSnapshot(
    snapshot: RoomSnapshot,
    eventType: 'snapshot' | 'match_started' | 'action' | 'presence' | 'rematch_requested' | 'rematch_started',
    feedback?: ActionFeedback | null,
    meta?: RoomEventMeta,
  ): void
  onConnectionChange(state: RoomConnectionState, attempt: number, detail?: string): void
  onRoomClosed?(reason: string): void
}

export interface LanInfo {
  ips: string[]
  urls: string[]
  host: string
}

type RoomAction =
  | { type: 'place'; r: number; c: number }
  | { type: 'skill'; skillId: string; target?: Coord }
  | { type: 'surrender' }

interface RoomMutationResult {
  ok: boolean
  reason?: string
  feedback?: ActionFeedback
  snapshot?: RoomSnapshot
  started?: boolean
}

interface RoomEntryFailure {
  ok: false
  reason: string
  superseded?: boolean
}

export function normalizeRoomCodeInput(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
}

export function loadSavedRoomSession(
  storage?: Pick<Storage, 'getItem'>,
): SavedRoomSession | null {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(ACTIVE_ROOM_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedRoomSession>
    if (
      !parsed ||
      typeof parsed.code !== 'string' ||
      !parsed.code ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      (parsed.playerId !== 1 && parsed.playerId !== 2)
    ) {
      return null
    }
    // Expire stale local hints after 2 hours
    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > 2 * 60 * 60 * 1000) {
      return null
    }
    return {
      code: parsed.code,
      token: parsed.token,
      playerId: parsed.playerId,
      nickname: typeof parsed.nickname === 'string' && parsed.nickname ? parsed.nickname : '棋手',
      ruleset:
        parsed.ruleset === 'hearthstone' || parsed.ruleset === 'yugioh' ? parsed.ruleset : 'classic_skill',
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function saveRoomSession(
  session: SavedRoomSession,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target = storage ?? globalThis.localStorage
    target?.setItem(ACTIVE_ROOM_KEY, JSON.stringify(session))
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function clearRoomSession(
  storage?: Pick<Storage, 'removeItem'>,
): void {
  try {
    const target = storage ?? globalThis.localStorage
    target?.removeItem(ACTIVE_ROOM_KEY)
  } catch {
    // Ignore
  }
}

export function buildInviteUrl(code: string, baseOrigin?: string): string {
  const cleanCode = normalizeRoomCodeInput(code)
  try {
    const origin = baseOrigin || window.location.origin
    const pathname = baseOrigin ? '/' : window.location.pathname
    const url = new URL(pathname, origin)
    url.searchParams.set('room', cleanCode)
    return url.toString()
  } catch {
    return `?room=${cleanCode}`
  }
}

export function readRoomCodeFromUrl(search: string = typeof window !== 'undefined' ? window.location.search : ''): string {
  try {
    const params = new URLSearchParams(search)
    return normalizeRoomCodeInput(params.get('room') ?? '')
  } catch {
    return ''
  }
}

export function updateUrlRoomParam(code: string | null): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return
  try {
    const url = new URL(window.location.href)
    if (code) url.searchParams.set('room', normalizeRoomCodeInput(code))
    else url.searchParams.delete('room')
    window.history.replaceState(null, '', url.toString())
  } catch {
    // Ignore
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below for iOS Safari / WeChat non-HTTPS LAN contexts
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

/**
 * Browser real-time room client with Hearthstone-style exponential-backoff auto-reconnect
 * and reload recovery via saved seat token.
 */
export class RoomClient {
  code: string | null = null
  token: string | null = null
  playerId: PlayerId = 1
  nickname = '棋手'
  snapshot: RoomSnapshot | null = null
  connectionState: RoomConnectionState = 'disconnected'

  private eventSource: EventSource | null = null
  private sessionId = 0
  private mutationPending = false
  private reconnectCheckPending = false
  private reconnectAttempt = 0
  private reconnectTimer = 0

  constructor(private readonly callbacks: RoomClientCallbacks) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (this.connectionState === 'reconnecting' && !this.reconnectCheckPending) {
          this.scheduleReconnect(120)
        }
      })
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.connectionState === 'reconnecting' && !this.reconnectCheckPending) {
          this.scheduleReconnect(150)
        }
      })
    }
  }

  get active(): boolean {
    return Boolean(this.code && this.token)
  }

  get actionPending(): boolean {
    return this.mutationPending
  }

  async fetchLanInfo(): Promise<LanInfo> {
    try {
      const res = await fetch('./api/rooms/lan-info', { cache: 'no-store' })
      if (!res.ok) return { ips: [], urls: [], host: window.location.host }
      const data = (await res.json()) as Partial<LanInfo>
      return {
        ips: Array.isArray(data.ips) ? data.ips : [],
        urls: Array.isArray(data.urls) ? data.urls : [],
        host: typeof data.host === 'string' ? data.host : window.location.host,
      }
    } catch {
      return { ips: [], urls: [], host: typeof window !== 'undefined' ? window.location.host : '' }
    }
  }

  async createRoom(opts: {
    ruleset: RulesetId
    forbiddenMoves?: boolean
    nickname?: string
  }): Promise<{ ok: true; snapshot: RoomSnapshot } | RoomEntryFailure> {
    const session = this.resetSession()
    this.setConnection('connecting', 0)

    try {
      const res = await fetch('./api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      })
      const data = (await res.json()) as {
        ok?: boolean
        reason?: string
        code?: string
        token?: string
        playerId?: PlayerId
        snapshot?: RoomSnapshot
      }
      if (session !== this.sessionId) return { ok: false, reason: '', superseded: true }
      if (!res.ok || !data.ok || !data.code || !data.token || !data.snapshot) {
        this.setConnection('disconnected', 0)
        return { ok: false, reason: data.reason || '创建房间失败，请检查联机服务是否已启动' }
      }

      this.adoptSession(data.code, data.token, data.snapshot)
      this.openEventStream()
      return { ok: true, snapshot: data.snapshot }
    } catch {
      if (session !== this.sessionId) return { ok: false, reason: '', superseded: true }
      this.setConnection('disconnected', 0)
      return { ok: false, reason: '无法连接联机房间服务，请检查网络后重试' }
    }
  }

  async joinRoom(
    rawCode: string,
    opts: { nickname?: string; token?: string } = {},
  ): Promise<{ ok: true; snapshot: RoomSnapshot; reconnected: boolean } | RoomEntryFailure> {
    const code = normalizeRoomCodeInput(rawCode)
    if (!code) return { ok: false, reason: '请输入 6 位房间号' }

    const session = this.resetSession()
    this.setConnection('connecting', 0)

    const saved = loadSavedRoomSession()
    const tokenToTry = opts.token ?? (saved && saved.code === code ? saved.token : undefined)

    try {
      const res = await fetch(`./api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: opts.nickname,
          ...(tokenToTry ? { token: tokenToTry } : {}),
        }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        reason?: string
        code?: string
        token?: string
        reconnected?: boolean
        snapshot?: RoomSnapshot
      }
      if (session !== this.sessionId) return { ok: false, reason: '', superseded: true }
      if (!res.ok || !data.ok || !data.code || !data.token || !data.snapshot) {
        this.setConnection('disconnected', 0)
        if (saved?.code === code && (res.status === 404 || (res.status === 403 && saved.token === tokenToTry))) {
          clearRoomSession()
        }
        return { ok: false, reason: data.reason || `无法加入房间 ${code}` }
      }

      this.adoptSession(data.code, data.token, data.snapshot)
      this.openEventStream()
      return { ok: true, snapshot: data.snapshot, reconnected: Boolean(data.reconnected) }
    } catch {
      if (session !== this.sessionId) return { ok: false, reason: '', superseded: true }
      this.setConnection('disconnected', 0)
      return { ok: false, reason: '无法连接联机房间服务，请稍后重试' }
    }
  }

  async reconnectSavedSession(): Promise<
    { ok: true; snapshot: RoomSnapshot } | RoomEntryFailure
  > {
    const saved = loadSavedRoomSession()
    if (!saved) return { ok: false, reason: '没有可恢复的联机房间记录' }
    const res = await this.joinRoom(saved.code, { nickname: saved.nickname, token: saved.token })
    if (!res.ok) return res
    return { ok: true, snapshot: res.snapshot }
  }

  sendAction(payload: RoomAction): Promise<RoomMutationResult> {
    return this.sendRoomMutation('action', payload)
  }

  requestRematch(): Promise<RoomMutationResult> {
    return this.sendRoomMutation('rematch')
  }

  private async sendRoomMutation(endpoint: 'action' | 'rematch', payload?: RoomAction): Promise<RoomMutationResult> {
    const { code, token, snapshot, sessionId } = this
    if (!code || !token || !snapshot) return { ok: false, reason: '当前未连接到联机房间' }
    if (this.mutationPending || this.connectionState === 'reconnecting') return { ok: false }
    this.mutationPending = true
    try {
      const res = await fetch(`./api/rooms/${encodeURIComponent(code)}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Room-Token': token,
        },
        body: JSON.stringify({
          ...payload,
          round: snapshot.round,
          ...(payload ? { turnNumber: snapshot.match.turnNumber } : {}),
        }),
      })
      if (sessionId !== this.sessionId) return { ok: false }
      if (res.status === 404 || res.status === 403) {
        this.closeExpiredRoom()
        return { ok: false }
      }
      const data = (await res.json()) as RoomMutationResult
      if (sessionId !== this.sessionId) return { ok: false }
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          reason: data.reason || (endpoint === 'action' ? '操作未生效，请重试' : '再来一局请求失败'),
          feedback: data.feedback,
        }
      }
      if (data.snapshot) {
        const event = endpoint === 'action' ? 'action' : data.started ? 'rematch_started' : 'rematch_requested'
        this.applyIncoming(event, data.snapshot, data.feedback ?? null)
      }
      return { ok: true, feedback: data.feedback, snapshot: data.snapshot, started: data.started }
    } catch {
      if (sessionId !== this.sessionId) return { ok: false }
      this.triggerAutoReconnect('发送操作时网络波动')
      return { ok: false, reason: '网络波动，正在自动重连同步棋局…' }
    } finally {
      if (sessionId === this.sessionId) this.mutationPending = false
    }
  }

  /** Force-drop the active SSE stream to exercise real Hearthstone-style automatic retry & resync. */
  simulateNetworkDrop(): void {
    this.triggerAutoReconnect('检测到连接中断')
  }

  async leaveRoom(notifyServer = true): Promise<void> {
    const code = this.code
    const token = this.token
    this.resetSession()
    clearRoomSession()
    updateUrlRoomParam(null)
    this.setConnection('disconnected', 0)

    if (notifyServer && code && token) {
      try {
        await fetch(`./api/rooms/${encodeURIComponent(code)}/leave`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Room-Token': token,
          },
          body: JSON.stringify({}),
          keepalive: true,
        })
      } catch {
        // Ignore network errors while leaving
      }
    }
  }

  private adoptSession(code: string, token: string, snapshot: RoomSnapshot): void {
    this.code = code
    this.token = token
    this.playerId = snapshot.you.playerId
    this.nickname = snapshot.you.nickname
    this.snapshot = snapshot
    saveRoomSession({
      code,
      token,
      playerId: snapshot.you.playerId,
      nickname: snapshot.you.nickname,
      ruleset: snapshot.ruleset,
      savedAt: Date.now(),
    })
    updateUrlRoomParam(code)
  }

  private openEventStream(): void {
    if (!this.code || !this.token) return
    this.disconnectStreamOnly()
    const streamUrl = `./api/rooms/${encodeURIComponent(this.code)}/events?token=${encodeURIComponent(this.token)}`
    let es: EventSource
    try {
      es = new EventSource(streamUrl)
    } catch {
      this.triggerAutoReconnect('无法建立同步连接')
      return
    }
    this.eventSource = es

    const eventTypes = ['snapshot', 'match_started', 'action', 'presence', 'rematch_requested', 'rematch_started'] as const
    for (const type of eventTypes) {
      es.addEventListener(type, raw => {
        if (this.eventSource !== es) return
        let parsed: {
          snapshot?: RoomSnapshot
          feedback?: ActionFeedback | null
          meta?: RoomEventMeta
        }
        try {
          parsed = JSON.parse((raw as MessageEvent).data)
        } catch {
          return
        }
        if (!parsed?.snapshot || parsed.snapshot.code !== this.code) return
        this.applyIncoming(type, parsed.snapshot, parsed.feedback ?? null, parsed.meta)
        if (this.eventSource === es && this.connectionState !== 'connected') {
          this.reconnectAttempt = 0
          this.setConnection('connected', 0)
        }
      })
    }

    es.onerror = () => {
      if (this.eventSource === es) this.triggerAutoReconnect('长连接断开')
    }
  }

  private triggerAutoReconnect(detail?: string): void {
    if (!this.active) return
    this.disconnectStreamOnly()
    this.reconnectAttempt += 1
    this.setConnection('reconnecting', this.reconnectAttempt, detail)
    const backoffMs = Math.min(5000, 700 * Math.pow(1.6, Math.min(this.reconnectAttempt - 1, 4)))
    this.scheduleReconnect(backoffMs)
  }

  private scheduleReconnect(delayMs: number): void {
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => {
      void this.performReconnectCheck()
    }, delayMs)
  }

  private async performReconnectCheck(): Promise<void> {
    const { code, token, sessionId } = this
    if (!code || !token || this.reconnectCheckPending || this.eventSource) return
    this.reconnectCheckPending = true
    try {
      const res = await fetch(`./api/rooms/${encodeURIComponent(code)}`, {
        headers: { 'X-Room-Token': token },
        cache: 'no-store',
      })
      if (sessionId !== this.sessionId) return
      if (res.status === 404 || res.status === 403) {
        this.closeExpiredRoom()
        return
      }
      if (!res.ok) {
        this.triggerAutoReconnect('服务器暂未响应')
        return
      }
      const data = (await res.json()) as { ok?: boolean; snapshot?: RoomSnapshot }
      if (sessionId !== this.sessionId) return
      if (!data.ok || data.snapshot?.code !== code) {
        this.triggerAutoReconnect('服务器暂未响应')
        return
      }
      this.applyIncoming('snapshot', data.snapshot, null, { reconnected: true })
      if (sessionId === this.sessionId) this.openEventStream()
    } catch {
      if (sessionId === this.sessionId) this.triggerAutoReconnect('等待网络恢复')
    } finally {
      if (sessionId === this.sessionId) this.reconnectCheckPending = false
    }
  }

  private applyIncoming(
    eventType: 'snapshot' | 'match_started' | 'action' | 'presence' | 'rematch_requested' | 'rematch_started',
    snapshot: RoomSnapshot,
    feedback: ActionFeedback | null,
    meta?: RoomEventMeta,
  ): void {
    if (snapshot.code !== this.code) return
    const previous = this.snapshot
    if (previous && snapshot.seq <= previous.seq) {
      // A resync may refresh the clock without advancing the room sequence.
      if (
        eventType !== 'snapshot' ||
        snapshot.seq < previous.seq ||
        snapshot.serverTime <= previous.serverTime
      ) return
    }
    this.playerId = snapshot.you.playerId
    this.nickname = snapshot.you.nickname
    this.snapshot = snapshot
    if (this.code && this.token) {
      saveRoomSession({
        code: this.code,
        token: this.token,
        playerId: snapshot.you.playerId,
        nickname: snapshot.you.nickname,
        ruleset: snapshot.ruleset,
        savedAt: Date.now(),
      })
    }
    this.callbacks.onSnapshot(snapshot, eventType, feedback, meta)
  }

  private disconnectStreamOnly(): void {
    clearTimeout(this.reconnectTimer)
    const stream = this.eventSource
    this.eventSource = null
    stream?.close()
  }

  private resetSession(): number {
    this.disconnectStreamOnly()
    this.code = null
    this.token = null
    this.snapshot = null
    this.mutationPending = false
    this.reconnectCheckPending = false
    this.reconnectAttempt = 0
    return ++this.sessionId
  }

  private closeExpiredRoom(): void {
    void this.leaveRoom(false)
    this.callbacks.onRoomClosed?.('该联机房间已关闭或失效')
  }

  private setConnection(state: RoomConnectionState, attempt: number, detail?: string): void {
    this.connectionState = state
    this.callbacks.onConnectionChange(state, attempt, detail)
  }
}
