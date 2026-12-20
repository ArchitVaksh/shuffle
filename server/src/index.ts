import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { Server } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/src/index.js'
import { ShuffleDB } from './db.js'
import { RoomManager } from './rooms.js'

const PORT = Number(process.env.PORT ?? 3001)
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN
  ? process.env.ALLOWED_ORIGIN.split(',').map((o) => o.trim())
  : true
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
app.set('trust proxy', 1)
app.use(cors({ origin: ALLOWED_ORIGIN, credentials: true }))
app.use(express.json())

const db = new ShuffleDB()

function readAuthToken(req: express.Request): string | undefined {
  const header = req.headers.authorization
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim()
  }
  return undefined
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'shuffle' })
})

app.post('/api/auth/register', (req, res) => {
  const { username, password, displayName } = req.body ?? {}
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ ok: false, error: 'Username and password are required.' })
    return
  }
  const result = db.registerUser({
    username,
    password,
    displayName: typeof displayName === 'string' ? displayName : undefined,
  })
  if (!result.ok) {
    res.status(400).json(result)
    return
  }
  res.json(result)
})

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body ?? {}
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ ok: false, error: 'Username and password are required.' })
    return
  }
  const result = db.loginUser({ username, password })
  if (!result.ok) {
    res.status(401).json(result)
    return
  }
  res.json(result)
})

app.post('/api/auth/logout', (req, res) => {
  const token = readAuthToken(req)
  if (token) db.logoutSession(token)
  res.json({ ok: true })
})

app.get('/api/auth/me', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Not signed in.' })
    return
  }
  res.json({ ok: true, user })
})

app.get('/api/friends', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sign in required.' })
    return
  }
  res.json({ ok: true, ...db.getFriendsAndRequests(user.id) })
})

app.post('/api/friends/request', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sign in required.' })
    return
  }
  const username = typeof req.body?.username === 'string' ? req.body.username : ''
  const result = db.sendFriendRequest(user.id, username)
  if (!result.ok) {
    res.status(400).json(result)
    return
  }
  res.json(result)
})

app.post('/api/friends/respond', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sign in required.' })
    return
  }
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId : ''
  const accept = Boolean(req.body?.accept)
  const result = db.respondFriendRequest(user.id, requestId, accept)
  if (!result.ok) {
    res.status(400).json(result)
    return
  }
  res.json(result)
})

app.delete('/api/friends/:friendId', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sign in required.' })
    return
  }
  db.removeFriend(user.id, req.params.friendId)
  res.json({ ok: true })
})

app.get('/api/matches', (req, res) => {
  const user = db.getUserByToken(readAuthToken(req))
  if (!user) {
    res.status(401).json({ ok: false, error: 'Sign in required.' })
    return
  }
  res.json({ ok: true, matches: db.getMatchLogsForUser(user.id) })
})

const httpServer = createServer(app)

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: ALLOWED_ORIGIN,
    credentials: true,
  },
})

const rooms = new RoomManager(
  {
    sendToSocket(socketId, state) {
      io.to(socketId).emit('game:state', state)
    },
  },
  {
    onMatchComplete(payload) {
      db.recordMatchLog({
        gameSlug: 'court-piece',
        ...payload,
      })
    },
  },
)

setInterval(() => {
  rooms.cleanupIdleRooms()
}, 1000 * 60 * 5).unref()

io.on('connection', (socket) => {
  socket.on('room:create', (payload, ack) => {
    try {
      const authUser = db.getUserByToken(payload.authToken)
      const { room, seat, token } = rooms.createRoom({
        socketId: socket.id,
        name: payload.name ?? authUser?.displayName ?? 'Player',
        userId: authUser?.id ?? null,
        totalGames: payload.totalGames,
        fillWithBots: payload.fillWithBots,
      })
      ack?.({ ok: true, roomCode: room.code, seat, playerToken: token })
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Failed to create room.' })
    }
  })

  socket.on('room:join', (payload, ack) => {
    const authUser = db.getUserByToken(payload.authToken)
    const result = rooms.joinRoom({
      socketId: socket.id,
      roomCode: payload.roomCode ?? '',
      name: payload.name ?? authUser?.displayName ?? 'Player',
      userId: authUser?.id ?? null,
      playerToken: payload.playerToken,
    })
    if (!result.ok) {
      ack?.({ ok: false, error: result.error })
      return
    }
    ack?.({
      ok: true,
      roomCode: result.room.code,
      seat: result.seat,
      playerToken: result.token,
    })
  })

  socket.on('room:leave', (ack) => {
    rooms.leaveRoom(socket.id)
    ack?.({ ok: true })
  })

  socket.on('room:add_bot', (payload, ack) => {
    ack?.(rooms.addBot(socket.id, payload?.seat))
  })

  socket.on('room:remove_bot', (payload, ack) => {
    ack?.(rooms.removeBot(socket.id, payload.seat))
  })

  socket.on('room:fill_bots', (ack) => {
    ack?.(rooms.fillBots(socket.id))
  })

  socket.on('room:update_settings', (payload, ack) => {
    ack?.(rooms.updateSettings(socket.id, payload))
  })

  socket.on('room:swap_seat', (payload, ack) => {
    ack?.(rooms.swapSeat(socket.id, payload.seat))
  })

  socket.on('game:start', (ack) => {
    ack?.(rooms.startMatch(socket.id))
  })

  socket.on('game:select_trump', (payload, ack) => {
    ack?.(rooms.selectTrump(socket.id, payload.suit))
  })

  socket.on('game:play_card', (payload, ack) => {
    ack?.(rooms.playCard(socket.id, payload.cardId))
  })

  socket.on('game:next_game', (ack) => {
    ack?.(rooms.nextGame(socket.id))
  })

  socket.on('game:rematch', (ack) => {
    ack?.(rooms.rematch(socket.id))
  })

  socket.on('chat:send', (payload, ack) => {
    ack?.(rooms.sendChat(socket.id, payload.text, payload.kind))
  })

  socket.on('disconnect', () => {
    rooms.handleDisconnect(socket.id)
  })
})

const candidateClientDists = [
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(__dirname, '../../../../client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
  path.resolve(__dirname, '../../client/dist'),
]
const clientDist = candidateClientDists.find((dir) => existsSync(dir))
if (clientDist) {
  app.use(express.static(clientDist))
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'))
  })
}

httpServer.listen(PORT, () => {
  console.log(`Court Piece server listening on http://localhost:${PORT}`)
})

const shutdown = (signal: string) => {
  console.log(`Received ${signal}, shutting down...`)
  io.close(() => {
    httpServer.close(() => process.exit(0))
  })
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
