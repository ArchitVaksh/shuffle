import { randomBytes, randomUUID } from 'node:crypto'
import {
  SUIT_NAMES,
  SUIT_SYMBOLS,
  applyTrickScoring,
  chooseBotCard,
  chooseBotTrump,
  computeRoundResult,
  createDeck,
  determineTrickWinner,
  getLegalCards,
  getTeam,
  isRoundComplete,
  isValidPlay,
  nextSeat,
  shuffleDeck,
  sortHand,
} from '../../shared/src/index.js'
import type {
  Card,
  ChatMessage,
  ClientGameState,
  GameMode,
  GamePhase,
  PlayedCard,
  RoundSummary,
  SeatIndex,
  SeatPlayer,
  Suit,
  TeamIndex,
  TrickSummary,
} from '../../shared/src/index.js'

const BOT_NAMES = ['Aarav', 'Maya', 'Zoya', 'Kabir', 'Riya', 'Dev', 'Noor', 'Tara']
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_MESSAGES = 60
const TRICK_END_DELAY_MS = 1350
const BOT_THINK_DELAY_MS = 650
const BOT_TRUMP_DELAY_MS = 900
const TURN_TIMEOUT_MS = 35000
const ROOM_IDLE_CLEANUP_MS = 1000 * 60 * 30 // 30 mins

export interface SeatRecord {
  seat: SeatIndex
  token: string
  name: string
  isBot: boolean
  connected: boolean
  socketId: string | null
  hand: Card[]
}

export interface RoomRecord {
  code: string
  mode: GameMode
  targetRounds: number
  phase: GamePhase
  hostSeat: SeatIndex
  seats: (SeatRecord | null)[]
  remainingDeck: Card[]
  roundNumber: number
  dealerSeat: SeatIndex
  trumpCallerSeat: SeatIndex
  trumpSuit: Suit | null
  currentTurnSeat: SeatIndex | null
  trickNumber: number
  trickLeaderSeat: SeatIndex | null
  currentTrick: PlayedCard[]
  pendingPileCount: number
  lastStreakTeam: TeamIndex | null
  tricksWon: [number, number]
  scores: [number, number]
  lastTrick: TrickSummary | null
  roundSummary: RoundSummary | null
  matchWinnerTeam: TeamIndex | null
  messages: ChatMessage[]
  turnDeadline: number | null
  lastActivityAt: number
  timer: ReturnType<typeof setTimeout> | null
  trickTimer: ReturnType<typeof setTimeout> | null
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

function pickBotName(room: RoomRecord): string {
  const used = new Set(room.seats.filter(Boolean).map((s) => s!.name))
  const available = BOT_NAMES.filter((n) => !used.has(`${n} (Bot)`))
  const chosen = available.length > 0 ? available[0] : BOT_NAMES[0]
  return `${chosen} (Bot)`
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>()
  private readonly socketToMembership = new Map<string, { roomCode: string; seat: SeatIndex }>()
  private readonly broadcaster: StateBroadcaster
  private readonly rng: () => number
  private readonly fastTimers: boolean

  constructor(
    broadcaster: StateBroadcaster,
    options?: { rng?: () => number; fastTimers?: boolean },
  ) {
    this.broadcaster = broadcaster
    this.rng = options?.rng ?? Math.random
    this.fastTimers = options?.fastTimers ?? false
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
    mode?: GameMode
    targetRounds?: number
    fillWithBots?: boolean
  }): { room: RoomRecord; seat: SeatIndex; token: string } {
    // Leave any previous room this socket was in
    this.detachSocket(params.socketId)

    const code = generateRoomCode(new Set(this.rooms.keys()))
    const token = randomUUID()
    const cleanName = sanitizeName(params.name)
    const mode: GameMode = params.mode === 'double_sir' ? 'double_sir' : 'single_sir'
    const targetRounds =
      params.targetRounds && [3, 5, 7].includes(params.targetRounds) ? params.targetRounds : 3

    const hostSeat: SeatRecord = {
      seat: 0,
      token,
      name: cleanName,
      isBot: false,
      connected: true,
      socketId: params.socketId,
      hand: [],
    }

    const room: RoomRecord = {
      code,
      mode,
      targetRounds,
      phase: 'lobby',
      hostSeat: 0,
      seats: [hostSeat, null, null, null],
      remainingDeck: [],
      roundNumber: 0,
      dealerSeat: 0,
      trumpCallerSeat: 1,
      trumpSuit: null,
      currentTurnSeat: null,
      trickNumber: 0,
      trickLeaderSeat: null,
      currentTrick: [],
      pendingPileCount: 0,
      lastStreakTeam: null,
      tricksWon: [0, 0],
      scores: [0, 0],
      lastTrick: null,
      roundSummary: null,
      matchWinnerTeam: null,
      messages: [],
      turnDeadline: null,
      lastActivityAt: Date.now(),
      timer: null,
      trickTimer: null,
    }

    this.rooms.set(code, room)
    this.socketToMembership.set(params.socketId, { roomCode: code, seat: 0 })
    this.addSystemMessage(room, `${cleanName} created table ${code}.`)

    if (params.fillWithBots) {
      this.fillBotsInternal(room)
      this.startRound(room)
    } else {
      this.broadcast(room)
    }

    return { room, seat: 0, token }
  }

  joinRoom(params: {
    socketId: string
    roomCode: string
    name: string
    playerToken?: string
  }): { ok: true; room: RoomRecord; seat: SeatIndex; token: string } | { ok: false; error: string } {
    const code = params.roomCode.trim().toUpperCase()
    const room = this.rooms.get(code)
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` }
    }

    room.lastActivityAt = Date.now()
    const cleanName = sanitizeName(params.name)

    // 1. Reconnect by existing playerToken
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

    // 3. In lobby, allow a human to replace a bot seat
    if (room.phase === 'lobby') {
      const botSeatIdx = room.seats.findIndex((s) => s?.isBot)
      if (botSeatIdx !== -1) {
        this.detachSocket(params.socketId)
        const seat = botSeatIdx as SeatIndex
        const token = randomUUID()
        room.seats[seat] = {
          seat,
          token,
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
      // Mid-game: convert to bot if leaving intentionally so other players aren't stuck
      const oldName = player.name
      player.isBot = true
      player.connected = true
      player.socketId = null
      player.name = `${oldName.slice(0, 12)} (Bot)`
      this.addSystemMessage(room, `${oldName} left; a bot took over.`)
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
    payload: { mode?: GameMode; targetRounds?: number },
  ): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    if (payload.mode === 'single_sir' || payload.mode === 'double_sir') {
      room.mode = payload.mode
    }
    if (payload.targetRounds && [3, 5, 7].includes(payload.targetRounds)) {
      room.targetRounds = payload.targetRounds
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

    // Swap positions (works for both empty seats and bot seats)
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

  startGame(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.requireHostInLobby(socketId)
    if (!ctx.ok) return ctx
    const { room } = ctx

    if (room.seats.some((s) => s === null)) {
      return { ok: false, error: 'Need 4 players (or fill empty seats with bots) to start.' }
    }
    room.scores = [0, 0]
    room.roundNumber = 0
    room.dealerSeat = 0
    room.matchWinnerTeam = null
    this.startRound(room)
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

  nextRound(socketId: string): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.phase !== 'round_end') return { ok: false, error: 'Round is not finished.' }

    room.dealerSeat = nextSeat(room.dealerSeat)
    this.startRound(room)
    return { ok: true }
  }

  rematch(socketId: string): { ok: boolean; error?: string } {
    const membership = this.socketToMembership.get(socketId)
    if (!membership) return { ok: false, error: 'Not in a room.' }
    const room = this.rooms.get(membership.roomCode)
    if (!room) return { ok: false, error: 'Room not found.' }
    if (room.phase !== 'match_end') return { ok: false, error: 'Match is not finished.' }

    room.scores = [0, 0]
    room.roundNumber = 0
    room.dealerSeat = nextSeat(room.dealerSeat)
    room.matchWinnerTeam = null
    this.startRound(room)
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

  // ---- Core game state transitions ----

  startRound(room: RoomRecord): void {
    this.clearTimers(room)
    room.roundNumber += 1
    room.trumpCallerSeat = nextSeat(room.dealerSeat)
    room.trumpSuit = null
    room.currentTurnSeat = room.trumpCallerSeat
    room.trickNumber = 1
    room.trickLeaderSeat = room.trumpCallerSeat
    room.currentTrick = []
    room.pendingPileCount = 0
    room.lastStreakTeam = null
    room.tricksWon = [0, 0]
    room.lastTrick = null
    room.roundSummary = null
    room.phase = 'selecting_trump'
    room.lastActivityAt = Date.now()

    const deck = shuffleDeck(createDeck(), this.rng)
    // Deal initial 5 cards to each player (starting from trump caller)
    for (let i = 0; i < 4; i++) {
      const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
      const player = room.seats[seatIdx]
      if (!player) throw new Error('Cannot start round without 4 seated players')
      player.hand = sortHand(deck.splice(0, 5), null)
    }
    room.remainingDeck = deck

    const caller = room.seats[room.trumpCallerSeat]!
    this.addSystemMessage(
      room,
      `Round ${room.roundNumber}: ${caller.name} is selecting trump (Rang).`,
    )
    this.scheduleNextActionIfNeeded(room)
    this.broadcast(room)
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
    room.trumpSuit = suit
    room.lastActivityAt = Date.now()

    // Deal remaining 8 cards to each player
    for (let i = 0; i < 4; i++) {
      const seatIdx = ((room.trumpCallerSeat + i) % 4) as SeatIndex
      const player = room.seats[seatIdx]!
      const more = room.remainingDeck.splice(0, 8)
      player.hand = sortHand([...player.hand, ...more], suit)
    }

    room.phase = 'playing'
    room.currentTurnSeat = room.trumpCallerSeat
    room.trickLeaderSeat = room.trumpCallerSeat
    room.trickNumber = 1
    room.currentTrick = []

    const caller = room.seats[seat]!
    this.addSystemMessage(
      room,
      `${caller.name} chose ${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]} as trump!`,
    )
    this.scheduleNextActionIfNeeded(room)
    this.broadcast(room)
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

    const card = isValidPlay(player.hand, room.currentTrick, cardId)
    if (!card) {
      return { ok: false, error: 'Invalid card. You must follow the led suit.' }
    }

    this.clearTimers(room)
    room.lastActivityAt = Date.now()
    player.hand = player.hand.filter((c) => c.id !== card.id)
    room.currentTrick.push({ seat, card })

    if (room.currentTrick.length < 4) {
      room.currentTurnSeat = nextSeat(seat)
      this.scheduleNextActionIfNeeded(room)
      this.broadcast(room)
      return { ok: true }
    }

    // Complete trick (4 cards played)
    const winnerPlay = determineTrickWinner(room.currentTrick, room.trumpSuit)
    const winningTeam = getTeam(winnerPlay.seat)
    const resolution = applyTrickScoring({
      mode: room.mode,
      trickNumber: room.trickNumber,
      winningTeam,
      tricksWon: room.tricksWon,
      pendingPileCount: room.pendingPileCount,
      lastStreakTeam: room.lastStreakTeam,
    })

    room.tricksWon = resolution.newTricksWon
    room.pendingPileCount = resolution.newPendingPileCount
    room.lastStreakTeam = resolution.newLastStreakTeam

    room.lastTrick = {
      trickNumber: room.trickNumber,
      leader: room.trickLeaderSeat ?? room.currentTrick[0].seat,
      cards: [...room.currentTrick],
      winner: winnerPlay.seat,
      winningTeam,
      awardedTo: resolution.awardedTo,
      awardedCount: resolution.awardedCount,
    }

    const winnerName = room.seats[winnerPlay.seat]?.name ?? 'Player'
    if (room.mode === 'double_sir') {
      if (resolution.awardedTo !== null) {
        this.addSystemMessage(
          room,
          `${winnerName} swept ${resolution.awardedCount} trick${resolution.awardedCount === 1 ? '' : 's'}!`,
        )
      } else {
        this.addSystemMessage(
          room,
          `${winnerName} took the trick (pending pile: ${room.pendingPileCount}).`,
        )
      }
    }

    room.phase = 'trick_end'
    room.currentTurnSeat = null
    room.turnDeadline = null
    this.broadcast(room)

    const delay = this.fastTimers ? 10 : TRICK_END_DELAY_MS
    room.trickTimer = setTimeout(() => {
      this.advanceAfterTrick(room, winnerPlay.seat)
    }, delay)

    return { ok: true }
  }

  private advanceAfterTrick(room: RoomRecord, winnerSeat: SeatIndex): void {
    room.trickTimer = null
    if (room.phase !== 'trick_end') return

    if (isRoundComplete(room.tricksWon, room.trickNumber)) {
      const summary = computeRoundResult({
        roundNumber: room.roundNumber,
        trumpSuit: room.trumpSuit!,
        trumpCaller: room.trumpCallerSeat,
        tricksWon: room.tricksWon,
      })
      room.roundSummary = summary
      room.scores[0] += summary.pointsAwarded[0]
      room.scores[1] += summary.pointsAwarded[1]
      room.currentTrick = []
      room.currentTurnSeat = null
      room.turnDeadline = null

      if (room.scores[0] >= room.targetRounds || room.scores[1] >= room.targetRounds) {
        room.phase = 'match_end'
        room.matchWinnerTeam = room.scores[0] >= room.scores[1] ? 0 : 1
        this.addSystemMessage(
          room,
          `Match complete! Team ${room.matchWinnerTeam === 0 ? 'A' : 'B'} wins ${room.scores[room.matchWinnerTeam]}-${room.scores[room.matchWinnerTeam === 0 ? 1 : 0]}!`,
        )
      } else {
        room.phase = 'round_end'
        this.addSystemMessage(
          room,
          `Round ${room.roundNumber} complete: Team ${summary.winnerTeam === 0 ? 'A' : 'B'} won ${summary.tricksWon[summary.winnerTeam]}-${summary.tricksWon[summary.winnerTeam === 0 ? 1 : 0]}${summary.isFullSweep ? ' (COURT! +2 pts)' : ''}.`,
        )
      }
      this.broadcast(room)
      return
    }

    room.trickNumber += 1
    room.currentTrick = []
    room.trickLeaderSeat = winnerSeat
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
            this.addSystemMessage(room, `${actor.name} timed out — auto-selected trump.`)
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
            currentTrick: room.currentTrick,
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
              currentTrick: room.currentTrick,
              trumpSuit: room.trumpSuit,
              mySeat: actor.seat,
            })
            this.addSystemMessage(room, `${actor.name} timed out — played ${chosen.rank}${SUIT_SYMBOLS[chosen.suit]}.`)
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
    if (room.trickTimer) {
      clearTimeout(room.trickTimer)
      room.trickTimer = null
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
      return { ok: false, error: 'Only the room host can do that.' }
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Room settings are locked while playing.' }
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
      ? getLegalCards(hand, room.currentTrick).map((c) => c.id)
      : []

    return {
      roomCode: room.code,
      mode: room.mode,
      targetRounds: room.targetRounds,
      phase: room.phase,
      mySeat: viewerSeat,
      hostSeat: room.hostSeat,
      players,
      roundNumber: room.roundNumber,
      dealerSeat: room.dealerSeat,
      trumpCallerSeat: room.trumpCallerSeat,
      trumpSuit: room.trumpSuit,
      currentTurnSeat: room.currentTurnSeat,
      trickNumber: room.trickNumber,
      trickLeaderSeat: room.trickLeaderSeat,
      currentTrick: [...room.currentTrick],
      pendingPileCount: room.pendingPileCount,
      lastStreakTeam: room.lastStreakTeam,
      tricksWon: [room.tricksWon[0], room.tricksWon[1]],
      scores: [room.scores[0], room.scores[1]],
      hand,
      handCounts,
      legalCardIds,
      lastTrick: room.lastTrick,
      roundSummary: room.roundSummary,
      matchWinnerTeam: room.matchWinnerTeam,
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
