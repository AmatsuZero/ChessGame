import { RoomManager, defaultRoomManager, getLanAddresses } from './rooms.mjs'

const MAX_BODY_BYTES = 16 * 1024

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readJsonBody(req) {
  let body = req.body
  if (body === undefined) {
    body = await new Promise((resolve, reject) => {
      const chunks = []
      let total = 0
      req.on('data', chunk => {
        total += chunk.length
        if (total > MAX_BODY_BYTES) {
          reject(new Error('payload_too_large'))
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        if (total > MAX_BODY_BYTES) return
        try {
          resolve(total ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
        } catch {
          reject(new Error('invalid_json'))
        }
      })
      req.on('error', reject)
    })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_json')
  return body
}

function readToken(req, url) {
  const header = req.headers['x-room-token']
  if (typeof header === 'string' && header.trim()) return header.trim()
  const q = url.searchParams.get('token')
  return q ? q.trim() : ''
}

/**
 * Node http.IncomingMessage / http.ServerResponse middleware handling `/api/rooms/*`.
 * Works identically inside Vite dev, Vite preview, Express, and plain Node HTTP servers.
 */
export function createRoomsMiddleware(manager = defaultRoomManager, { lan = false } = {}) {
  return async function roomsMiddleware(req, res, next) {
    const rawUrl = req.originalUrl || req.url || '/'
    if (!/^\/api\/rooms(?:[/?]|$)/.test(rawUrl)) {
      next?.()
      return false
    }

    try {
      const url = new URL(rawUrl, 'http://localhost')
      const pathname = url.pathname.replace(/\/+$/, '')
      const method = (req.method || 'GET').toUpperCase()
      // GET /api/rooms/lan-info -> list reachable LAN IPv4 addresses for one-click same-Wi-Fi invites
      if (method === 'GET' && pathname === '/api/rooms/lan-info') {
        const port = req.socket.localPort
        const localAddress = req.socket.localAddress?.replace(/^::ffff:/, '')
        const ips = lan ? getLanAddresses() : []
        if (ips.includes(localAddress)) {
          ips.splice(ips.indexOf(localAddress), 1)
          ips.unshift(localAddress)
        }
        const urls = ips.map(ip => `http://${ip}${port ? `:${port}` : ''}`)
        sendJson(res, 200, { ok: true, ips, urls, host: req.headers.host ?? '' })
        return true
      }

      // POST /api/rooms -> create room
      if (method === 'POST' && pathname === '/api/rooms') {
        const body = await readJsonBody(req)
        const result = manager.createRoom({
          ruleset: body.ruleset,
          forbiddenMoves: body.forbiddenMoves,
          nickname: body.nickname,
        })
        sendJson(res, result.status, result)
        return true
      }

      // Match /api/rooms/:code or /api/rooms/:code/:sub
      const match = pathname.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)(?:\/([a-z-]+))?$/)
      if (!match) {
        sendJson(res, 404, { ok: false, reason: '未找到对应的联机房间接口' })
        return true
      }

      const [, code, sub] = match

      if (!sub && method === 'GET') {
        const token = readToken(req, url)
        const result = manager.getSnapshot(code, token)
        sendJson(res, result.status, result)
        return true
      }

      if (sub === 'join' && method === 'POST') {
        const body = await readJsonBody(req)
        const token = body.token || readToken(req, url)
        const result = manager.joinRoom(code, { nickname: body.nickname, token })
        sendJson(res, result.status, result)
        return true
      }

      if (sub === 'events' && method === 'GET') {
        const token = readToken(req, url)
        const result = manager.subscribe(code, token, res)
        if (!result.ok) sendJson(res, result.status, result)
        return true
      }

      if (sub === 'action' && method === 'POST') {
        const body = await readJsonBody(req)
        const token = body.token || readToken(req, url)
        const result = manager.performAction(code, token, body)
        sendJson(res, result.status, result)
        return true
      }

      if (sub === 'rematch' && method === 'POST') {
        const body = await readJsonBody(req)
        const token = body.token || readToken(req, url)
        const result = manager.requestRematch(code, token, body.round)
        sendJson(res, result.status, result)
        return true
      }

      if (sub === 'leave' && method === 'POST') {
        const body = await readJsonBody(req)
        const token = body.token || readToken(req, url)
        const result = manager.leaveRoom(code, token)
        sendJson(res, result.status, result)
        return true
      }

      sendJson(res, 405, { ok: false, reason: '不支持的请求方法' })
      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'server_error'
      const status = msg === 'payload_too_large' ? 413 : msg === 'invalid_json' ? 400 : 500
      const reason = status === 400 ? 'JSON 格式错误' : status === 413 ? '请求内容过大' : '房间服务异常'
      sendJson(res, status, { ok: false, reason })
      return true
    }
  }
}

/** Vite plugin exposing authoritative `/api/rooms/*` in both `vite` dev and `vite preview`. */
export function gomokuRoomsPlugin(manager = new RoomManager()) {
  const middlewareForHost = host => createRoomsMiddleware(manager, {
    lan: Boolean(host && !['localhost', '127.0.0.1', '::1'].includes(host)),
  })
  return {
    name: 'gomoku-rooms-server',
    configureServer(server) {
      server.middlewares.use(middlewareForHost(server.config.server.host))
    },
    configurePreviewServer(server) {
      server.middlewares.use(middlewareForHost(server.config.preview.host))
    },
  }
}
