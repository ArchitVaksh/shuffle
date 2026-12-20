import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { Server } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/src/index.js'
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

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'court-piece-online' })
})

const httpServer = createServer(app)

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: ALLOWED_ORIGIN,
    credentials: true,
  },
})

const rooms = new RoomManager({
  sendToSocket(socketId, state) {
    io.to(socketId).emit('game:state', state)
  },
})

setInterval(() => {
  rooms.cleanupIdleRooms()
}, 1000 * 60 * 5).unref()

io.on('connection', (socket) => {
  socket.on('room:create', (payload, ack) => {
    try {
      const { room, seat, token } = rooms.createRoom({
        socketId: socket.id,
        name: payload.name ?? 'Player',
        totalGames: payload.totalGames,
        fillWithBots: payload.fillWithBots,
      })
      ack?.({ ok: true, roomCode: room.code, seat, playerToken: token })
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Failed to create room.' })
    }
  })

  socket.on('room:join', (payload, ack) => {
    const result = rooms.joinRoom({
      socketId: socket.id,
      roomCode: payload.roomCode ?? '',
      name: payload.name ?? 'Player',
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
