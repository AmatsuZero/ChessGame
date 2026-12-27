import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RoomManager } from './rooms.mjs'

export type RoomsHttpMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
) => void

export function createRoomsMiddleware(roomManager?: RoomManager, options?: { lan?: boolean }): RoomsHttpMiddleware
export function gomokuRoomsPlugin(roomManager?: RoomManager): Plugin
