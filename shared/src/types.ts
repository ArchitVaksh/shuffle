export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const
export type Suit = (typeof SUITS)[number]

export const RANKS = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
] as const
export type Rank = (typeof RANKS)[number]

export const RANK_VALUES: Record<Rank, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
}

export const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
}

export const SUIT_NAMES: Record<Suit, string> = {
  spades: 'Spades',
  hearts: 'Hearts',
  diamonds: 'Diamonds',
  clubs: 'Clubs',
}

export const SUIT_COLORS: Record<Suit, 'black' | 'red'> = {
  spades: 'black',
  hearts: 'red',
  diamonds: 'red',
  clubs: 'black',
}

export interface Card {
  suit: Suit
  rank: Rank
  id: string // e.g. "spades-A"
}

export type SeatIndex = 0 | 1 | 2 | 3
export type TeamIndex = 0 | 1 // Team 0: seats 0 & 2, Team 1: seats 1 & 3

export type GameMode = 'single_sir' | 'double_sir'

export type GamePhase =
  | 'lobby'
  | 'dealing_initial'
  | 'selecting_trump'
  | 'dealing_second'
  | 'dealing_third'
  | 'playing'
  | 'hand_end'
  | 'game_end'
  | 'match_end'

export interface DealBatch {
  id: number
  stage: 'initial' | 'second' | 'third'
  cardsPerPlayer: 5 | 4
  startSeat: SeatIndex
  shuffle: boolean
  durationMs: number
}

export interface SeatPlayer {
  seat: SeatIndex
  name: string
  isBot: boolean
  connected: boolean
  isHost: boolean
}

export interface PlayedCard {
  seat: SeatIndex
  card: Card
}

export interface HandSummary {
  handNumber: number
  leader: SeatIndex
  cards: PlayedCard[]
  winner: SeatIndex
  winningTeam: TeamIndex
  awardedTo: TeamIndex | null // null in double_sir when added to pending pile
  awardedCount: number // 0 when deferred, 1 in single_sir, 2+ when sweeping double_sir pile
}

export interface GameSummary {
  gameNumber: number
  trumpSuit: Suit
  trumpCaller: SeatIndex
  handsWon: [number, number]
  winnerTeam: TeamIndex
  isCourt: boolean // 13-0 full sweep
  isFullSweep: boolean
  courtsTotal: [number, number]
}

export interface ChatMessage {
  id: string
  seat: SeatIndex | null
  senderName: string
  text: string
  kind: 'chat' | 'emote' | 'system'
  timestamp: number
}

export interface ClientGameState {
  roomCode: string
  mode: GameMode
  totalGames: number
  phase: GamePhase
  mySeat: SeatIndex | null
  hostSeat: SeatIndex
  players: (SeatPlayer | null)[]
  gameNumber: number
  dealerSeat: SeatIndex
  trumpCallerSeat: SeatIndex
  trumpSuit: Suit | null
  currentTurnSeat: SeatIndex | null
  handNumber: number // 1..13
  handLeaderSeat: SeatIndex | null
  currentHand: PlayedCard[]
  pendingPileCount: number // for double_sir
  lastStreakTeam: TeamIndex | null // for double_sir
  handsWon: [number, number]
  gamesWon: [number, number]
  courts: [number, number]
  hand: Card[] // only the viewing player's cards
  handCounts: [number, number, number, number]
  legalCardIds: string[]
  lastHand: HandSummary | null
  gameSummary: GameSummary | null
  matchWinnerTeam: TeamIndex | null
  matchTied: boolean
  dealBatch: DealBatch | null
  messages: ChatMessage[]
  turnDeadline: number | null // epoch ms
}

export interface JoinAck {
  ok: boolean
  error?: string
  roomCode?: string
  playerToken?: string
  seat?: SeatIndex
}

export interface BasicAck {
  ok: boolean
  error?: string
}

export interface ClientToServerEvents {
  'room:create': (
    payload: { name: string; mode?: GameMode; totalGames?: number; fillWithBots?: boolean },
    ack: (res: JoinAck) => void,
  ) => void
  'room:join': (
    payload: { roomCode: string; name: string; playerToken?: string },
    ack: (res: JoinAck) => void,
  ) => void
  'room:leave': (ack?: (res: BasicAck) => void) => void
  'room:add_bot': (payload: { seat?: SeatIndex }, ack?: (res: BasicAck) => void) => void
  'room:remove_bot': (payload: { seat: SeatIndex }, ack?: (res: BasicAck) => void) => void
  'room:fill_bots': (ack?: (res: BasicAck) => void) => void
  'room:update_settings': (
    payload: { mode?: GameMode; totalGames?: number },
    ack?: (res: BasicAck) => void,
  ) => void
  'room:swap_seat': (payload: { seat: SeatIndex }, ack?: (res: BasicAck) => void) => void
  'game:start': (ack?: (res: BasicAck) => void) => void
  'game:select_trump': (payload: { suit: Suit }, ack?: (res: BasicAck) => void) => void
  'game:play_card': (payload: { cardId: string }, ack?: (res: BasicAck) => void) => void
  'game:next_game': (ack?: (res: BasicAck) => void) => void
  'game:rematch': (ack?: (res: BasicAck) => void) => void
  'chat:send': (
    payload: { text: string; kind?: 'chat' | 'emote' },
    ack?: (res: BasicAck) => void,
  ) => void
}

export interface ServerToClientEvents {
  'game:state': (state: ClientGameState) => void
  'room:error': (message: string) => void
}
