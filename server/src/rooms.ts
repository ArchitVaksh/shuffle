import { randomBytes, randomUUID } from 'node:crypto'
import {
  SUIT_NAMES,
  SUIT_SYMBOLS,
  chooseBotCard,
  chooseBotTrump,
  computeGameResult,
  createDeck,
  determineHandWinner,
  getLegalCards,
  getTeam,
  isGameComplete,
  isValidPlay,
  prevSeat,
  shuffleDeck,
  sortHand,
} from '../../shared/src/index.js'
import type {
  Card,
  ChatMessage,
  ClientGameState,
  DealBatch,
  GamePhase,
  GameSummary,
  HandSummary,
  PlayedCard,
  SeatIndex,
  SeatPlayer,
  Suit,
  TeamIndex,
} from '../../shared/src/index.js'

const PLAYER_NAMES = ['Aarav', 'Maya', 'Zoya', 'Kabir', 'Riya', 'Dev', 'Noor', 'Tara']
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_MESSAGES = 60
const DEAL_INITIAL_MS = 1850 // shuffle riffle + 5 cards × 4 players
const DEAL_BATCH_MS = 1200 // 4 cards × 4 players
const HAND_END_DELAY_MS = 1450 // highlight winner + sweep animation
const BOT_THINK_DELAY_MS = 650
const BOT_TRUMP_DELAY_MS = 900
const TURN_TIMEOUT_MS = 35000
const ROOM_IDLE_CLEANUP_MS = 1000 * 60 * 30 // 30 mins

export interface SeatRecord {
  seat: SeatIndex
  token: string
  userId: string | null
  name: string
  isBot: boolean
  connected: boolean
  socketId: string | null
  hand: Card[]
}

export interface RoomRecord {
  code: string
  totalGames: number
  phase: GamePhase
  hostSeat: SeatIndex
  seats: (SeatRecord | null)[]
  remainingDeck: Card[]
  gameNumber: number
  dealerSeat: SeatIndex
  trumpCallerSeat: SeatIndex
  lastTrumpCallerByTeam: [SeatIndex | null, SeatIndex | null]
  trumpSuit: Suit | null
  currentTurnSeat: SeatIndex | null
  handNumber: number
  handLeaderSeat: SeatIndex | null
  currentHand: PlayedCard[]
  handsWon: [number, number]
  gamesWon: [number, number]
  courts: [number, number]
  lastHand: HandSummary | null
  gameSummary: GameSummary | null
  matchWinnerTeam: TeamIndex | null
  matchTied: boolean
  dealBatchCounter: number
  dealBatch: DealBatch | null
  messages: ChatMessage[]
  turnDeadline: number | null
  lastActivityAt: number
  timer: ReturnType<typeof setTimeout> | null
  phaseTimer: ReturnType<typeof setTimeout> | null
}

export interface StateBroadcaster {
  sendToSocket: (socketId: string, state: ClientGameState) => void
}

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = ''
    const bytes = randomBytes(5)
    for (let i = 0; i < 5; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length]
    }
    if (!existing.has(code)) return code
  }
  return randomBytes(3).toString('hex').toUpperCase()
}

function sanitizeName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 18)
  return trimmed.length > 0 ? trimmed : 'Player'
}

function clampTotalGames(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 3
  return Math.min(15, Math.max(1, Math.round(raw)))
}

function pickBotName(room: RoomRecord): string {
  const used = new Set(room.seats.filter(Boolean).map((s) => s!.name.toLowerCase()))
  const available = PLAYER_NAMES.filter((n) => !used.has(n.toLowerCase()))
  if (available.length > 0) return available[0]
  return `Guest ${room.seats.filter(Boolean).length + 1}`
}

export interface MatchCompletedPayload {
  roomCode: string
  totalGames: number
  gamesWonA: number
  gamesWonB: number
  winnerTeam: TeamIndex | null
  teamANames: string[]
  teamBNames: string[]
  teamAUserIds: (string | null)[]
  teamBUserIds: (string | null)[]
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>()
  private readonly socketToMembership = new Map<string, { roomCode: string; seat: SeatIndex }>()
  private readonly broadcaster: StateBroadcaster
  private readonly rng: () => number
  private readonly fastTimers: boolean
  private readonly onMatchComplete?: (payload: MatchCompletedPayload) => void

  constructor(
    broadcaster: StateBroadcaster,
    options?: {
      rng?: () => number
      fastTimers?: boolean
      onMatchComplete?: (payload: MatchCompletedPayload) => void
    },
  ) {
    this.broadcaster = broadcaster
    this.rng = options?.rng ?? Math.random
    this.fastTimers = options?.fastTimers ?? false
    this.onMatchComplete = options?.onMatchComplete
  }

  getRoom(code: string): RoomRecord | undefined {
    return this.rooms.get(code.toUpperCase())
  }

  getMembership(socketId: string): { roomCode: string; seat: SeatIndex } | undefined {
    return this.socketToMembership.get(socketId)
  }

  cleanupIdleRooms(): number {
    const now = Date.now()
    let removed = 0
    for (const [code, room] of this.rooms.entries()) {
      const anyConnectedHuman = room.seats.some((s) => s && !s.isBot && s.connected)
      if (!anyConnectedHuman && now - room.lastActivityAt > ROOM_IDLE_CLEANUP_MS) {
        this.clearTimers(room)
        this.rooms.delete(code)
        removed++
      }
    }
    return removed
  }

  createRoom(params: {
    socketId: string
    name: string
    userId?: string | null
    totalGames?: number
    fillWithBots?: boolean
  }): { room: RoomRecord; seat: SeatIndex; token: string } {
    this.detachSocket(params.socketId)

    const code = generateRoomCode(new Set(this.rooms.keys()))
    const token = randomUUID()
    const cleanName = sanitizeName(params.name)
    const totalGames = clampTotalGames(params.totalGames)

    const hostSeat: SeatRecord = {
      seat: 0,
      token,
      userId: params.userId ?? null,
      name: cleanName,
      isBot: false,
      connected: true,
      socketId: params.socketId,
      hand: [],
    }

    const room: RoomRecord = {
      code,
      totalGames,
      phase: 'lobby',
      hostSeat: 0,
      seats: [hostSeat, null, null, null],
      remainingDeck: [],
      gameNumber: 0,
      dealerSeat: 0,
      trumpCallerSeat: 1,
      lastTrumpCallerByTeam: [null, null],
      trumpSuit: null,
      currentTurnSeat: null,
      handNumber: 0,
      handLeaderSeat: null,
      currentHand: [],
      handsWon: [0, 0],
      gamesWon: [0, 0],
      courts: [0, 0],
      lastHand: null,
      gameSummary: null,
      matchWinnerTeam: null,
      matchTied: false,
      dealBatchCounter: 0,
      dealBatch: null,
      messages: [],
      turnDeadline: null,
      lastActivityAt: Date.now(),
      timer: null,
      phaseTimer: null,
    }

    this.rooms.set(code, room)
    this.socketToMembership.set(params.socketId, { roomCode: code, seat: 0 })
    this.addSystemMessage(room, `${cleanName} created table ${code}.`)

    if (params.fillWithBots) {
      this.fillBotsInternal(room)
      this.startGame(room, null)
    } else {
      this.broadcast(room)
    }

    return { room, seat: 0, token }
  }

  joinRoom(params: {
    socketId: string
    roomCode: string
    name: string
    userId?: string | null
    playerToken?: string
  }): { ok: true; room: RoomRecord; seat: SeatIndex; token: string } | { ok: false; error: string } {
    const code = params.roomCode.trim().toUpperCase()
    const room = this.rooms.get(code)
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` }
    }

    room.lastActivityAt = Date.now()
    const cleanName = sanitizeName(params.name)

    // 1. Reconnect by playerToken
    if (params.playerToken) {
      const existing = room.seats.find((s) => s && !s.isBot && s.token === params.playerToken)
      if (existing) {
        if (existing.socketId && existing.socketId !== params.socketId) {
          this.socketToMembership.delete(existing.socketId)
        }
        this.detachSocket(params.socketId)
        existing.socketId = params.socketId
        existing.connected = true
        existing.name = cleanName
        if (params.userId) existing.userId = params.userId
        this.socketToMembership.set(params.socketId, { roomCode: code, seat: existing.seat })
        this.addSystemMessage(room, `${cleanName} reconnected.`)
        this.broadcast(room)
        return { ok: true, room, seat: existing.seat, token: existing.token }
      }
    }

    // 2. Join an empty seat
    const emptySeatIdx = room.seats.findIndex((s) => s === null)
    if (emptySeatIdx !== -1) {
      this.detachSocket(params.socketId)
      const seat = emptySeatIdx as SeatIndex
      const token = randomUUID()
      room.seats[seat] = {
        seat,
        token,
        userId: params.userId ?? null,
        name: cleanName,
        isBot: false,
        connected: true,
        socketId: params.socketId,
        hand: [],
      }
      this.socketToMembership.set(params.socketId, { roomCode: code, seat })
      this.addSystemMessage(room, `${cleanName} joined seat ${seat + 1}.`)
      this.broadcast(room)
      return { ok: true, room, seat, token }
    }

    // 3. In lobby, let a human replace a bot
    if (room.phase === 'lobby') {
      const botSeatIdx = room.seats.findIndex((s) => s?.isBot)
      if (botSeatIdx !== -1) {
        this.detachSocket(params.socketId)
        const seat = botSeatIdx as SeatIndex
        const token = randomUUID()
        room.seats[seat] = {
          seat,
          token,
          userId: params.userId ?? null,
          name: cleanName,
          isBot: false,
          connected: true,
          socketId: params.socketId,
          hand: [],
        }
        this.socketToMembership.set(params.socketId, { roomCode: code, seat })
        this.addSystemMessage(room, `${cleanName} took seat ${seat + 1}.`)
        this.broadcast(room)
        return { ok: true, room, seat, token }
      }
    }

    return { ok: false, error: 'Room is full.' }
  }

  leaveRoom(socketId: string): void {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return
    const room = this.rooms.get(membership.roomCode)
    this.socketToMembership.delete(socketId)
    if (!room) return

    const player = room.seats[membership.seat]
    if (!player) return

    room.lastActivityAt = Date.now()
    if (room.phase === 'lobby') {
      room.seats[membership.seat] = null
      this.addSystemMessage(room, `${player.name} left the table.`)
      this.reassignHostIfNeeded(room)
    } else {
      // Mid-game: keep the name clean and hand control over to bot silently
      player.isBot = true
      player.connected = true
      player.socketId = null
      this.addSystemMessage(room, `${player.name} left the table.`)
      this.reassignHostIfNeeded(room)
      this.scheduleNextActionIfNeeded(room)
    }

    const anyHuman = room.seats.some((s) => s && !s.isBot)
    if (!anyHuman) {
      this.clearTimers(room)
      this.rooms.delete(room.code)
      return
    }

    this.broadcast(room)
  }

  handleDisconnect(socketId: string): void {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return
    const room = this.rooms.get(membership.roomCode)
    this.socketToMembership.delete(socketId)
    if (!room) return

    const player = room.seats[membership.seat]
    if (!player || player.socketId !== socketId) return

    player.connected = false
    player.socketId = null
    room.lastActivityAt = Date.now()
    this.addSystemMessage(room, `${player.name} disconnected.`)
    this.broadcast(room)
  }

  private detachSocket(socketId: string): void {
    const existing = this.socketToMembership.get(socketId)
    if (!existing) return
    const room = this.rooms.get(existing.roomCode)
    if (room) {
      const player = room.seats[existing.seat]
      if (player && player.socketId === socketId) {
        player.connected = false
        player.socketId = null
      }
    }
    this.socketToMembership.delete(socketId)
  }

  private reassignHostIfNeeded(room: RoomRecord): void {
    const currentHost = room.seats[room.hostSeat]
    if (currentHost && !currentHost.isBot) return
    const nextHuman = room.seats.find((s) => s && !s.isBot)
    if (nextHuman) {
      room.hostSeat = nextHuman.seat
    }
  }

  addBot(socketId: string, preferredSeat?: SeatIndex): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    let targetSeat: number
    if (preferredSeat !== undefined && room.seats[preferredSeat] === null) {
      targetSeat = preferredSeat
    } else {
      targetSeat = room.seats.findIndex((s) => s === null)
    }

    if (targetSeat === -1) return { ok: false, error: 'All seats are occupied.' }
    const seat = targetSeat as SeatIndex
    room.seats[seat] = {
      seat,
      token: randomUUID(),
      userId: null,
      name: pickBotName(room),
      isBot: true,
      connected: true,
      socketId: null,
      hand: [],
    }
    room.lastActivityAt = Date.now()
    this.broadcast(room)
    return { ok: true }
  }

  removeBot(socketId: string, seat: SeatIndex): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    const occupant = room.seats[seat]
    if (!occupant || !occupant.isBot) {
      return { ok: false, error: 'No bot in that seat.' }
    }
    room.seats[seat] = null
    room.lastActivityAt = Date.now()
    this.broadcast(room)
    return { ok: true }
  }

  fillBots(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    this.fillBotsInternal(ctx.room)
    ctx.room.lastActivityAt = Date.now()
    this.broadcast(ctx.room)
    return { ok: true }
  }

  private fillBotsInternal(room: RoomRecord): void {
    for (let i = 0; i < 4; i++) {
      if (room.seats[i] === null) {
        room.seats[i] = {
          seat: i as SeatIndex,
          token: randomUUID(),
          userId: null,
          name: pickBotName(room),
          isBot: true,
          connected: true,
          socketId: null,
          hand: [],
        }
      }
    }
  }

  updateSettings(
    socketId: string,
    payload: { totalGames?: number },
  ): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    if (payload.totalGames !== undefined) {
      room.totalGames = clampTotalGames(payload.totalGames)
    }
    room.lastActivityAt = Date.now()
    this.broadcast(room)
    return { ok: true }
  }

  swapSeat(socketId: string, targetSeat: SeatIndex): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.phase !== 'lobby') return { ok: false, error: 'Cannot change seats after game starts.' }
    if (targetSeat === membership.seat) return { ok: true }

    const me = room.seats[membership.seat]
    const other = room.seats[targetSeat]
    if (!me) return { ok: false, error: 'Player seat missing.' }
    if (other && !other.isBot) {
      return { ok: false, error: 'Seat is occupied by another player.' }
    }

    room.seats[targetSeat] = { ...me, seat: targetSeat }
    room.seats[membership.seat] = other ? { ...other, seat: membership.seat } : null
    if (room.hostSeat === membership.seat) {
      room.hostSeat = targetSeat
    }
    this.socketToMembership.set(socketId, { roomCode: room.code, seat: targetSeat })
    room.lastActivityAt = Date.now()
    this.broadcast(room)
    return { ok: true }
  }

  startMatch(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    if (room.seats.some((s) => s === null)) {
      return { ok: false, error: 'Need 4 players to start.' }
    }
    room.gamesWon = [0, 0]
    room.courts = [0, 0]
    room.gameNumber = 0
    room.lastTrumpCallerByTeam = [null, null]
    room.matchWinnerTeam = null
    room.matchTied = false
    this.startGame(room, null)
    return { ok: true }
  }

  selectTrump(socketId: string, suit: Suit): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    return this.applyTrumpSelection(room, membership.seat, suit)
  }

  playCard(socketId: string, cardId: string): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    return this.applyCardPlay(room, membership.seat, cardId)
  }

  nextGame(socketId: string): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.phase !== 'game_end') return { ok: false, error: 'Game is not finished.' }

    const previousWinnerTeam = room.gameSummary?.winnerTeam ?? null
    this.startGame(room, previousWinnerTeam)
    return { ok: true }
  }

  rematch(socketId: string): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.phase !== 'match_end') return { ok: false, error: 'Match is not finished.' }

    const previousWinnerTeam = room.matchWinnerTeam
    room.gamesWon = [0, 0]
    room.courts = [0, 0]
    room.gameNumber = 0
    room.lastTrumpCallerByTeam = [null, null]
    room.matchWinnerTeam = null
    room.matchTied = false
    this.startGame(room, previousWinnerTeam)
    return { ok: true }
  }

  sendChat(
    socketId: string,
    text: string,
    kind: 'chat' | 'emote' = 'chat',
  ): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    const player = room.seats[membership.seat]
    if (!player) return { ok: false, error: 'Seat not found.' }

    const cleanText = text.trim().slice(0, kind === 'emote' ? 12 : 180)
    if (!cleanText) return { ok: false, error: 'Empty message.' }

    room.lastActivityAt = Date.now()
    room.messages.push({
      id: randomUUID(),
      seat: player.seat,
      senderName: player.name,
      text: cleanText,
      kind,
      timestamp: Date.now(),
    })
    if (room.messages.length > MAX_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES)
    }
    this.broadcast(room)
    return { ok: true }
  }

  // ---- Core game flow ----

  private chooseTrumpCallerSeat(room: RoomRecord, previousWinnerTeam: TeamIndex | null): SeatIndex {
    // First game (or tie): randomly pick any of the 4 players
    if (previousWinnerTeam === null) {
      const randomSeat = Math.floor(this.rng() * 4) as SeatIndex
      room.lastTrumpCallerByTeam[getTeam(randomSeat)] = randomSeat
      return randomSeat
    }

    // Winning team picks trump next game
    const candidates: SeatIndex[] = [
      previousWinnerTeam as SeatIndex,
      (previousWinnerTeam + 2) as SeatIndex,
    ]
    const humanCandidates = candidates.filter((idx) => {
      const p = room.seats[idx]
      return p && !p.isBot
    })
    const pool = humanCandidates.length > 0 ? humanCandidates : candidates
    const lastCaller = room.lastTrumpCallerByTeam[previousWinnerTeam]
    const chosen =
      pool.length === 1
        ? pool[0]
        : (pool.find((s) => s !== lastCaller) ?? pool[0])

    room.lastTrumpCallerByTeam[previousWinnerTeam] = chosen
    return chosen
  }

  startGame(room: RoomRecord, previousWinnerTeam: TeamIndex | null): void {
    this.clearTimers(room)
    room.gameNumber += 1
    room.trumpCallerSeat = this.chooseTrumpCallerSeat(room, previousWinnerTeam)
    room.dealerSeat = prevSeat(room.trumpCallerSeat)
    room.trumpSuit = null
    room.currentTurnSeat = null
    room.handNumber = 1
    room.handLeaderSeat = room.trumpCallerSeat
    room.currentHand = []
    room.handsWon = [0, 0]
    room.lastHand = null
    room.gameSummary = null
    room.turnDeadline = null
    room.lastActivityAt = Date.now()

    const caller = room.seats[room.trumpCallerSeat]!
    this.addSystemMessage(
      room,
      previousWinnerTeam === null
        ? `Game ${room.gameNumber}: ${caller.name} was chosen to pick trump.`
        : `Game ${room.gameNumber}: ${caller.name} picks trump for the winning team.`,
    )
    this.dealInitialBatch(room)
  }

  private dealInitialBatch(room: RoomRecord): void {
    this.clearTimers(room)
    room.trumpSuit = null
    room.currentTurnSeat = null
    room.turnDeadline = null
    room.lastActivityAt = Date.now()

    const deck = shuffleDeck(createDeck(), this.rng)
    for (let i = 0; i < 4; i++) {
      const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
      const player = room.seats[seatIdx]
      if (!player) throw new Error('Cannot start game without 4 seated players')
      player.hand = sortHand(deck.splice(0, 5), null)
    }
    room.remainingDeck = deck

    const dealMs = this.fastTimers ? 10 : DEAL_INITIAL_MS
    room.dealBatchCounter += 1
    room.dealBatch = {
      id: room.dealBatchCounter,
      stage: 'initial',
      cardsPerPlayer: 5,
      startSeat: room.trumpCallerSeat,
      shuffle: true,
      durationMs: dealMs,
    }
    room.phase = 'dealing_initial'
    this.broadcast(room)

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null
      if (room.phase !== 'dealing_initial') return
      room.phase = 'selecting_trump'
      room.currentTurnSeat = room.trumpCallerSeat
      room.dealBatch = null
      this.scheduleNextActionIfNeeded(room)
      this.broadcast(room)
    }, dealMs)
  }

  applyTrumpSelection(
    room: RoomRecord,
    seat: SeatIndex,
    suit: Suit,
  ): { ok: boolean; error?: string } {
    if (room.phase !== 'selecting_trump') {
      return { ok: false, error: 'Not currently selecting trump.' }
    }
    if (seat !== room.trumpCallerSeat) {
      return { ok: false, error: 'Wait for the trump selector to choose.' }
    }
    if (!['spades', 'hearts', 'diamonds', 'clubs'].includes(suit)) {
      return { ok: false, error: 'Invalid trump suit.' }
    }

    this.clearTimers(room)
    room.lastActivityAt = Date.now()

    // Check if every player will hold at least 1 card of the chosen trump suit
    for (let i = 0; i < 4; i++) {
      const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
      const player = room.seats[seatIdx]!
      const nextEight = room.remainingDeck.slice(i * 8, (i + 1) * 8)
      const fullHand = [...player.hand, ...nextEight]
      if (!fullHand.some((c) => c.suit === suit)) {
        this.addSystemMessage(
          room,
          `${player.name} received no ${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]} — reshuffling cards.`,
        )
        this.dealInitialBatch(room)
        return { ok: true }
      }
    }

    room.trumpSuit = suit
    room.currentTurnSeat = null
    room.turnDeadline = null

    const caller = room.seats[seat]!
    this.addSystemMessage(
      room,
      `${caller.name} chose ${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]} as trump.`,
    )

    // Batch 1: deal 4 cards each (5 -> 9)
    for (let i = 0; i < 4; i++) {
      const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
      const player = room.seats[seatIdx]!
      const more = room.remainingDeck.splice(0, 4)
      player.hand = sortHand([...player.hand, ...more], suit)
    }

    const batchMs = this.fastTimers ? 10 : DEAL_BATCH_MS
    room.dealBatchCounter += 1
    room.dealBatch = {
      id: room.dealBatchCounter,
      stage: 'second',
      cardsPerPlayer: 4,
      startSeat: room.trumpCallerSeat,
      shuffle: false,
      durationMs: batchMs,
    }
    room.phase = 'dealing_second'
    this.broadcast(room)

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null
      if (room.phase !== 'dealing_second') return

      // Batch 2: deal final 4 cards each (9 -> 13)
      for (let i = 0; i < 4; i++) {
        const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
        const player = room.seats[seatIdx]!
        const more = room.remainingDeck.splice(0, 4)
        player.hand = sortHand([...player.hand, ...more], suit)
      }

      room.dealBatchCounter += 1
      room.dealBatch = {
        id: room.dealBatchCounter,
        stage: 'third',
        cardsPerPlayer: 4,
        startSeat: room.trumpCallerSeat,
        shuffle: false,
        durationMs: batchMs,
      }
      room.phase = 'dealing_third'
      this.broadcast(room)

      room.phaseTimer = setTimeout(() => {
        room.phaseTimer = null
        if (room.phase !== 'dealing_third') return
        room.dealBatch = null
        room.phase = 'playing'
        room.currentTurnSeat = room.trumpCallerSeat
        room.handLeaderSeat = room.trumpCallerSeat
        room.handNumber = 1
        room.currentHand = []
        this.scheduleNextActionIfNeeded(room)
        this.broadcast(room)
      }, batchMs)
    }, batchMs)

    return { ok: true }
  }

  applyCardPlay(
    room: RoomRecord,
    seat: SeatIndex,
    cardId: string,
  ): { ok: boolean; error?: string } {
    if (room.phase !== 'playing' || !room.trumpSuit) {
      return { ok: false, error: 'Cannot play a card right now.' }
    }
    if (room.currentTurnSeat !== seat) {
      return { ok: false, error: 'Not your turn.' }
    }
    const player = room.seats[seat]
    if (!player) return { ok: false, error: 'Seat not found.' }

    const card = isValidPlay(player.hand, room.currentHand, cardId)
    if (!card) {
      return { ok: false, error: 'Must follow the led suit.' }
    }

    this.clearTimers(room)
    room.lastActivityAt = Date.now()
    player.hand = player.hand.filter((c) => c.id !== card.id)
    room.currentHand.push({ seat, card })

    if (room.currentHand.length < 4) {
      room.currentTurnSeat = ((seat + 1) % 4) as SeatIndex
      this.scheduleNextActionIfNeeded(room)
      this.broadcast(room)
      return { ok: true }
    }

    // Complete hand (4 cards played)
    const winnerPlay = determineHandWinner(room.currentHand, room.trumpSuit)
    const winningTeam = getTeam(winnerPlay.seat)
    room.handsWon[winningTeam] += 1

    room.lastHand = {
      handNumber: room.handNumber,
      leader: room.handLeaderSeat ?? room.currentHand[0].seat,
      cards: [...room.currentHand],
      winner: winnerPlay.seat,
      winningTeam,
    }

    room.phase = 'hand_end'
    room.currentTurnSeat = null
    room.turnDeadline = null
    this.broadcast(room)

    const delay = this.fastTimers ? 10 : HAND_END_DELAY_MS
    room.phaseTimer = setTimeout(() => {
      this.advanceAfterHand(room, winnerPlay.seat)
    }, delay)

    return { ok: true }
  }

  private advanceAfterHand(room: RoomRecord, winnerSeat: SeatIndex): void {
    room.phaseTimer = null
    if (room.phase !== 'hand_end') return

    if (isGameComplete(room.handsWon, room.handNumber)) {
      const summary = computeGameResult({
        gameNumber: room.gameNumber,
        trumpSuit: room.trumpSuit!,
        trumpCaller: room.trumpCallerSeat,
        handsWon: room.handsWon,
        courtsBefore: room.courts,
      })
      room.gameSummary = summary
      room.gamesWon[summary.winnerTeam] += 1
      room.courts = summary.courtsTotal
      room.currentHand = []
      room.currentTurnSeat = null
      room.turnDeadline = null

      const clinchTarget = Math.floor(room.totalGames / 2) + 1
      const playedGames = room.gamesWon[0] + room.gamesWon[1]
      if (
        room.gamesWon[0] >= clinchTarget ||
        room.gamesWon[1] >= clinchTarget ||
        playedGames >= room.totalGames
      ) {
        room.phase = 'match_end'
        if (room.gamesWon[0] === room.gamesWon[1]) {
          room.matchTied = true
          room.matchWinnerTeam = null
          this.addSystemMessage(
            room,
            `Series tied ${room.gamesWon[0]}–${room.gamesWon[1]}.`,
          )
        } else {
          room.matchTied = false
          room.matchWinnerTeam = room.gamesWon[0] > room.gamesWon[1] ? 0 : 1
          this.addSystemMessage(
            room,
            `Team ${room.matchWinnerTeam === 0 ? 'A' : 'B'} wins the series ${room.gamesWon[room.matchWinnerTeam]}–${room.gamesWon[room.matchWinnerTeam === 0 ? 1 : 0]}.`,
          )
        }
        this.onMatchComplete?.({
          roomCode: room.code,
          totalGames: room.totalGames,
          gamesWonA: room.gamesWon[0],
          gamesWonB: room.gamesWon[1],
          winnerTeam: room.matchWinnerTeam,
          teamANames: [room.seats[0]?.name ?? '—', room.seats[2]?.name ?? '—'],
          teamBNames: [room.seats[1]?.name ?? '—', room.seats[3]?.name ?? '—'],
          teamAUserIds: [room.seats[0]?.userId ?? null, room.seats[2]?.userId ?? null],
          teamBUserIds: [room.seats[1]?.userId ?? null, room.seats[3]?.userId ?? null],
        })
      } else {
        room.phase = 'game_end'
        this.addSystemMessage(
          room,
          `Game ${room.gameNumber}: Team ${summary.winnerTeam === 0 ? 'A' : 'B'} won ${summary.handsWon[summary.winnerTeam]}–${summary.handsWon[summary.winnerTeam === 0 ? 1 : 0]} hands${summary.isFullSweep ? ' (Court!)' : ''}.`,
        )
      }
      this.broadcast(room)
      return
    }

    room.handNumber += 1
    room.currentHand = []
    room.handLeaderSeat = winnerSeat
    room.currentTurnSeat = winnerSeat
    room.phase = 'playing'
    this.scheduleNextActionIfNeeded(room)
    this.broadcast(room)
  }

  private scheduleNextActionIfNeeded(room: RoomRecord): void {
    if (room.timer) {
      clearTimeout(room.timer)
      room.timer = null
    }
    room.turnDeadline = null

    if (room.currentTurnSeat === null) return
    const actor = room.seats[room.currentTurnSeat]
    if (!actor) return

    if (room.phase === 'selecting_trump') {
      if (actor.isBot) {
        const delay = this.fastTimers ? 10 : BOT_TRUMP_DELAY_MS
        room.timer = setTimeout(() => {
          const suit = chooseBotTrump(actor.hand)
          this.applyTrumpSelection(room, actor.seat, suit)
        }, delay)
      } else {
        room.turnDeadline = Date.now() + TURN_TIMEOUT_MS
        room.timer = setTimeout(() => {
          if (room.phase === 'selecting_trump' && room.currentTurnSeat === actor.seat) {
            const suit = chooseBotTrump(actor.hand)
            this.addSystemMessage(room, `${actor.name} auto-selected trump.`)
            this.applyTrumpSelection(room, actor.seat, suit)
          }
        }, TURN_TIMEOUT_MS)
      }
      return
    }

    if (room.phase === 'playing' && room.trumpSuit) {
      if (actor.isBot) {
        const delay = this.fastTimers ? 10 : BOT_THINK_DELAY_MS
        room.timer = setTimeout(() => {
          const chosen = chooseBotCard({
            hand: actor.hand,
            currentHand: room.currentHand,
            trumpSuit: room.trumpSuit!,
            mySeat: actor.seat,
          })
          this.applyCardPlay(room, actor.seat, chosen.id)
        }, delay)
      } else {
        room.turnDeadline = Date.now() + TURN_TIMEOUT_MS
        room.timer = setTimeout(() => {
          if (room.phase === 'playing' && room.currentTurnSeat === actor.seat && room.trumpSuit) {
            const chosen = chooseBotCard({
              hand: actor.hand,
              currentHand: room.currentHand,
              trumpSuit: room.trumpSuit,
              mySeat: actor.seat,
            })
            this.addSystemMessage(room, `${actor.name} played ${chosen.rank}${SUIT_SYMBOLS[chosen.suit]}.`)
            this.applyCardPlay(room, actor.seat, chosen.id)
          }
        }, TURN_TIMEOUT_MS)
      }
    }
  }

  private clearTimers(room: RoomRecord): void {
    if (room.timer) {
      clearTimeout(room.timer)
      room.timer = null
    }
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer)
      room.phaseTimer = null
    }
  }

  private requireHostInLobby(
    socketId: string,
  ): { ok: true; room: RoomRecord } | { ok: false; error: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.hostSeat !== membership.seat) {
      return { ok: false, error: 'Only the host can do that.' }
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Settings are locked while playing.' }
    }
    return { ok: true, room }
  }

  private addSystemMessage(room: RoomRecord, text: string): void {
    room.messages.push({
      id: randomUUID(),
      seat: null,
      senderName: 'Table',
      text,
      kind: 'system',
      timestamp: Date.now(),
    })
    if (room.messages.length > MAX_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES)
    }
  }

  toClientState(room: RoomRecord, viewerSeat: SeatIndex | null): ClientGameState {
    const players: (SeatPlayer | null)[] = room.seats.map((s) =>
      s
        ? {
            seat: s.seat,
            name: s.name,
            isBot: s.isBot,
            connected: s.connected,
            isHost: s.seat === room.hostSeat,
          }
        : null,
    )

    const handCounts: [number, number, number, number] = [
      room.seats[0]?.hand.length ?? 0,
      room.seats[1]?.hand.length ?? 0,
      room.seats[2]?.hand.length ?? 0,
      room.seats[3]?.hand.length ?? 0,
    ]

    const viewer = viewerSeat !== null ? room.seats[viewerSeat] : null
    const hand = viewer ? sortHand(viewer.hand, room.trumpSuit) : []
    const canPlay =
      viewer !== null && room.phase === 'playing' && room.currentTurnSeat === viewerSeat
    const legalCardIds = canPlay
      ? getLegalCards(hand, room.currentHand).map((c) => c.id)
      : []

    return {
      roomCode: room.code,
      totalGames: room.totalGames,
      phase: room.phase,
      mySeat: viewerSeat,
      hostSeat: room.hostSeat,
      players,
      gameNumber: room.gameNumber,
      dealerSeat: room.dealerSeat,
      trumpCallerSeat: room.trumpCallerSeat,
      trumpSuit: room.trumpSuit,
      currentTurnSeat: room.currentTurnSeat,
      handNumber: room.handNumber,
      handLeaderSeat: room.handLeaderSeat,
      currentHand: [...room.currentHand],
      handsWon: [room.handsWon[0], room.handsWon[1]],
      gamesWon: [room.gamesWon[0], room.gamesWon[1]],
      courts: [room.courts[0], room.courts[1]],
      hand,
      handCounts,
      legalCardIds,
      lastHand: room.lastHand,
      gameSummary: room.gameSummary,
      matchWinnerTeam: room.matchWinnerTeam,
      matchTied: room.matchTied,
      dealBatch: room.dealBatch,
      messages: [...room.messages],
      turnDeadline: room.turnDeadline,
    }
  }

  broadcast(room: RoomRecord): void {
    for (const seat of room.seats) {
      if (seat && seat.socketId && seat.connected) {
        this.broadcaster.sendToSocket(seat.socketId, this.toClientState(room, seat.seat))
      }
    }
  }
}
