import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  chooseBotCard,
  chooseBotTrump,
  computeGameResult,
  createDeck,
  determineHandWinner,
  getLegalCards,
  getTeam,
} from '../../shared/src/index.js'
import type { Card, ClientGameState, PlayedCard } from '../../shared/src/index.js'
import { ShuffleDB } from './db.js'
import { RoomManager } from './rooms.js'

const c = (suit: Card['suit'], rank: Card['rank']): Card => ({
  suit,
  rank,
  id: `${suit}-${rank}`,
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for expected state transition')
    }
    await wait(2)
  }
}

describe('deck & hand rules', () => {
  it('creates a unique 52-card deck', () => {
    const deck = createDeck()
    assert.equal(deck.length, 52)
    assert.equal(new Set(deck.map((card) => card.id)).size, 52)
  })

  it('enforces following the led suit when able', () => {
    const hand = [c('hearts', '2'), c('spades', 'A'), c('hearts', 'K')]
    const currentHand: PlayedCard[] = [{ seat: 0, card: c('hearts', '5') }]
    const legal = getLegalCards(hand, currentHand)
    assert.deepEqual(
      legal.map((x) => x.id).sort(),
      ['hearts-2', 'hearts-K'],
    )
  })

  it('allows any card when void in the led suit', () => {
    const hand = [c('clubs', '2'), c('spades', 'A')]
    const currentHand: PlayedCard[] = [{ seat: 0, card: c('hearts', '5') }]
    assert.equal(getLegalCards(hand, currentHand).length, 2)
  })

  it('determines hand winner with trump priority and highest led suit fallback', () => {
    const noTrumpHand: PlayedCard[] = [
      { seat: 0, card: c('hearts', '10') },
      { seat: 1, card: c('diamonds', 'A') },
      { seat: 2, card: c('hearts', 'Q') },
      { seat: 3, card: c('clubs', 'K') },
    ]
    assert.equal(determineHandWinner(noTrumpHand, 'spades').seat, 2)

    const trumpedHand: PlayedCard[] = [
      { seat: 0, card: c('hearts', 'A') },
      { seat: 1, card: c('spades', '2') },
      { seat: 2, card: c('hearts', 'K') },
      { seat: 3, card: c('spades', '5') },
    ]
    assert.equal(determineHandWinner(trumpedHand, 'spades').seat, 3)
  })

  it('tracks Courts (13-0 full sweep) and game winners cleanly', () => {
    const res = computeGameResult({
      gameNumber: 1,
      trumpSuit: 'hearts',
      trumpCaller: 1,
      handsWon: [13, 0],
      courtsBefore: [0, 0],
    })
    assert.equal(res.winnerTeam, 0)
    assert.equal(res.isFullSweep, true)
    assert.deepEqual(res.courtsTotal, [1, 0])
  })

  it('bot always picks a valid suit and legal card', () => {
    const hand = [c('diamonds', 'A'), c('diamonds', 'K'), c('diamonds', '9'), c('clubs', '3'), c('hearts', '2')]
    assert.equal(chooseBotTrump(hand), 'diamonds')

    const play = chooseBotCard({
      hand,
      currentHand: [{ seat: 0, card: c('clubs', '5') }],
      trumpSuit: 'diamonds',
      mySeat: 1,
    })
    assert.equal(play.suit, 'clubs')
  })
})

describe('RoomManager flow (5-4-4 deal, clean names, winning team picks trump)', () => {
  it('deals 5 -> 4 -> 4 cards, picks trump caller randomly on game 1, hides (Bot) from names, and validates moves', async () => {
    const latest = new Map<string, ClientGameState>()
    const manager = new RoomManager(
      {
        sendToSocket(socketId, state) {
          latest.set(socketId, state)
        },
      },
      {
        fastTimers: true,
        rng: (() => {
          let seed = 42
          return () => {
            seed = (seed * 1664525 + 1013904223) % 4294967296
            return seed / 4294967296
          }
        })(),
      },
    )

    const created = manager.createRoom({
      socketId: 's0',
      name: 'Alice',
      totalGames: 3,
    })
    const code = created.room.code

    manager.addBot('s0', 1)
    manager.addBot('s0', 2)
    manager.addBot('s0', 3)

    // Bot names must not include "(Bot)"
    const botNames = created.room.seats.filter((s) => s?.isBot).map((s) => s!.name)
    for (const name of botNames) {
      assert.equal(name.includes('Bot'), false)
      assert.equal(name.includes('('), false)
    }

    // Replace bots with humans so we control every step cleanly
    manager.removeBot('s0', 1)
    manager.removeBot('s0', 2)
    manager.removeBot('s0', 3)
    const j1 = manager.joinRoom({ socketId: 's1', roomCode: code, name: 'Bob' })
    const j2 = manager.joinRoom({ socketId: 's2', roomCode: code, name: 'Cara' })
    const j3 = manager.joinRoom({ socketId: 's3', roomCode: code, name: 'Dan' })
    assert.equal(j1.ok && j2.ok && j3.ok, true)

    try {
      assert.equal(manager.startMatch('s0').ok, true)
      assert.equal(latest.get('s0')!.phase, 'dealing_initial')
      const callerSeat = latest.get('s0')!.trumpCallerSeat
      const callerSock = `s${callerSeat}`
      const otherSock = `s${(callerSeat + 1) % 4}`
      assert.equal(latest.get('s0')!.dealBatch?.cardsPerPlayer, 5)
      assert.equal(latest.get('s0')!.dealBatch?.shuffle, true)

      await waitFor(() => latest.get('s0')!.phase === 'selecting_trump')
      assert.equal(latest.get('s0')!.hand.length, 5)
      assert.equal(latest.get(callerSock)!.hand.length, 5)

      // Only the chosen trump caller can pick trump
      assert.equal(manager.selectTrump(otherSock, 'spades').ok, false)
      assert.equal(manager.selectTrump(callerSock, 'hearts').ok, true)

      // Immediately in dealing_second (5 + 4 = 9)
      assert.equal(latest.get('s0')!.phase, 'dealing_second')
      assert.equal(latest.get('s0')!.dealBatch?.cardsPerPlayer, 4)
      assert.equal(latest.get('s0')!.hand.length, 9)

      // Transitions to dealing_third (9 + 4 = 13)
      await waitFor(() => latest.get('s0')!.phase === 'dealing_third')
      assert.equal(latest.get('s0')!.dealBatch?.cardsPerPlayer, 4)
      assert.equal(latest.get('s0')!.hand.length, 13)

      // Then ready to play!
      await waitFor(() => latest.get('s0')!.phase === 'playing')
      assert.equal(latest.get('s0')!.currentTurnSeat, callerSeat)
      assert.equal(latest.get('s0')!.trumpSuit, 'hearts')

      // Out-of-turn play rejected
      assert.equal(manager.playCard(otherSock, latest.get(otherSock)!.hand[0].id).ok, false)

      // Legal play accepted
      const callerCard = latest.get(callerSock)!.legalCardIds[0]
      assert.equal(manager.playCard(callerSock, callerCard).ok, true)
      assert.equal(latest.get(otherSock)!.currentTurnSeat, (callerSeat + 1) % 4)

      // Next game: winning team gets to pick trump
      manager.startGame(created.room, 1) // Team B (seats 1 & 3) won previous game
      assert.equal(getTeam(created.room.trumpCallerSeat), 1)
    } finally {
      manager.leaveRoom('s0')
      manager.leaveRoom('s1')
      manager.leaveRoom('s2')
      manager.leaveRoom('s3')
    }
  })
})

describe('ShuffleDB accounts, friends, and match logs', () => {
  it('registers users, manages friend requests, and records match logs', () => {
    const db = new ShuffleDB(':memory:')

    const a = db.registerUser({ username: 'archit', password: 'secret123', displayName: 'Archit' })
    const b = db.registerUser({ username: 'maya_k', password: 'secret123', displayName: 'Maya' })
    assert.equal(a.ok && b.ok, true)
    if (!a.ok || !b.ok) return

    const login = db.loginUser({ username: 'archit', password: 'secret123' })
    assert.equal(login.ok, true)

    const req = db.sendFriendRequest(a.user.id, 'maya_k')
    assert.equal(req.ok, true)

    const bState = db.getFriendsAndRequests(b.user.id)
    assert.equal(bState.incoming.length, 1)

    const accepted = db.respondFriendRequest(b.user.id, bState.incoming[0].requestId, true)
    assert.equal(accepted.ok, true)
    assert.equal(db.getFriendsAndRequests(a.user.id).friends.length, 1)

    db.recordMatchLog({
      roomCode: 'XYZ12',
      gameSlug: 'court-piece',
      totalGames: 3,
      gamesWonA: 2,
      gamesWonB: 1,
      winnerTeam: 0,
      teamANames: ['Archit', 'Cara'],
      teamBNames: ['Maya', 'Dan'],
      teamAUserIds: [a.user.id, null],
      teamBUserIds: [b.user.id, null],
    })

    const logsA = db.getMatchLogsForUser(a.user.id)
    assert.equal(logsA.length, 1)
    assert.equal(logsA[0].myTeam, 0)
    assert.equal(logsA[0].winnerTeam, 0)
  })
})

describe('Reshuffle on missing trump & early majority match clinch', () => {
  it('reshuffles when any player has 0 cards of the chosen trump suit', async () => {
    const latest = new Map<string, ClientGameState>()
    let rngCall = 0
    const manager = new RoomManager(
      {
        sendToSocket(socketId, state) {
          latest.set(socketId, state)
        },
      },
      {
        fastTimers: true,
        rng: () => {
          rngCall++
          return rngCall === 1 ? 0 : 0.45 // deterministic caller = seat 0, varied shuffle on reshuffle
        },
      },
    )

    const { room } = manager.createRoom({ socketId: 's0', name: 'Alice', totalGames: 3 })
    manager.joinRoom({ socketId: 's1', roomCode: room.code, name: 'Bob' })
    manager.joinRoom({ socketId: 's2', roomCode: room.code, name: 'Cara' })
    manager.joinRoom({ socketId: 's3', roomCode: room.code, name: 'Dan' })

    manager.startMatch('s0')
    await waitFor(() => latest.get('s0')!.phase === 'selecting_trump')

    // Force seat 1's 5-card hand + remaining 8-card slice to have zero spades
    const allCards = [
      ...room.seats[0]!.hand,
      ...room.seats[1]!.hand,
      ...room.seats[2]!.hand,
      ...room.seats[3]!.hand,
      ...room.remainingDeck,
    ]
    const nonSpades = allCards.filter((card) => card.suit !== 'spades')
    const spades = allCards.filter((card) => card.suit === 'spades')
    // Give seat 1 only non-spades in initial 5 and slice [8..16) of remainingDeck
    room.seats[1]!.hand = nonSpades.slice(0, 5)
    const rest = [...nonSpades.slice(5), ...spades]
    room.seats[0]!.hand = rest.splice(0, 5)
    room.seats[2]!.hand = rest.splice(0, 5)
    room.seats[3]!.hand = rest.splice(0, 5)
    // remainingDeck: [0..8) for seat 0, [8..16) for seat 1 (all non-spades!)
    const seat0Next = rest.splice(0, 8)
    const seat1Next = nonSpades.slice(5, 13)
    const remainingPool = rest.filter((card) => !seat1Next.some((x) => x.id === card.id))
    room.remainingDeck = [...seat0Next, ...seat1Next, ...remainingPool]

    const res = manager.selectTrump('s0', 'spades')
    assert.equal(res.ok, true)
    // Should immediately trigger reshuffle -> dealing_initial with trumpSuit cleared
    assert.equal(room.phase, 'dealing_initial')
    assert.equal(room.trumpSuit, null)

    manager.leaveRoom('s0')
    manager.leaveRoom('s1')
    manager.leaveRoom('s2')
    manager.leaveRoom('s3')
  })

  it('ends a 3-game match immediately when a team reaches 2 wins ((n+1)/2)', () => {
    const latest = new Map<string, ClientGameState>()
    const manager = new RoomManager(
      {
        sendToSocket(socketId, state) {
          latest.set(socketId, state)
        },
      },
      { fastTimers: true },
    )

    const { room } = manager.createRoom({
      socketId: 's0',
      name: 'Alice',
      totalGames: 3,
      fillWithBots: true,
    })

    // Simulate Team A winning 1 game already, and winning 7+ hands in game 2
    room.gamesWon = [1, 0]
    room.gameNumber = 2
    room.trumpSuit = 'hearts'
    room.handNumber = 13
    room.handsWon = [8, 5]
    room.phase = 'hand_end'

    // Trigger private advanceAfterHand via type cast
    ;(manager as unknown as { advanceAfterHand: (r: typeof room, w: 0) => void }).advanceAfterHand(
      room,
      0,
    )

    assert.equal(room.gamesWon[0], 2)
    assert.equal(room.phase, 'match_end')
    assert.equal(room.matchWinnerTeam, 0)

    manager.leaveRoom('s0')
  })
})
