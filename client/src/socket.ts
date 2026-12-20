import { io, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/index.js'

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>

export const socket: GameSocket = io({
  autoConnect: true,
  transports: ['websocket', 'polling'],
})

const NAME_KEY = 'court_piece_player_name'
const SESSION_KEY = 'court_piece_session'

export interface StoredSession {
  roomCode: string
  playerToken: string
}

export function loadSavedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

export function savePlayerName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // ignore storage quota errors
  }
}

export function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredSession>
    if (typeof parsed.roomCode === 'string' && typeof parsed.playerToken === 'string') {
      return { roomCode: parsed.roomCode, playerToken: parsed.playerToken }
    }
    return null
  } catch {
    return null
  }
}

export function saveSession(session: StoredSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY)
      return
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // ignore
  }
}
