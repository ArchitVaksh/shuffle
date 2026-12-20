import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyHandScoring,
  chooseBotCard,
  chooseBotTrump,
  computeGameResult,
  createDeck,
  determineHandWinner,
  getLegalCards,
  getTeam,
} from '../../shared/src/index.js'
import type { Card, ClientGameState, PlayedCard } from '../../shared/src/index.js'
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

  it('handles Single Sir and Double Sir hand scoring accurately', () => {
    const s1 = applyHandScoring({
      mode: 'single_sir',
      handNumber: 1,
      winningTeam: 0,
      handsWon: [0, 0],
      pendingPileCount: 0,
      lastStreakTeam: null,
    })
    assert.deepEqual(s1.newHandsWon, [1, 0])
    assert.equal(s1.awardedTo, 0)

    const d1 = applyHandScoring({
      mode: 'double_sir',
      handNumber: 1,
      winningTeam: 0,
      handsWon: [0, 0],
      pendingPileCount: 0,
      lastStreakTeam: null,
    })
    assert.deepEqual(d1.newHandsWon, [0, 0])
    assert.equal(d1.newPendingPileCount, 1)
    assert.equal(d1.newLastStreakTeam, 0)
    assert.equal(d1.awardedTo, null)

    const d2 = applyHandScoring({
      mode: 'double_sir',
      handNumber: 2,
      winningTeam: 1,
      handsWon: d1.newHandsWon,
      pendingPileCount: d1.newPendingPileCount,
      lastStreakTeam: d1.newLastStreakTeam,
    })
    assert.equal(d2.newPendingPileCount, 2)
    assert.equal(d2.newLastStreakTeam, 1)

    const d3 = applyHandScoring({
      mode: 'double_sir',
      handNumber: 3,
      winningTeam: 1,
      handsWon: d2.newHandsWon,
      pendingPileCount: d2.newPendingPileCount,
      lastStreakTeam: d2.newLastStreakTeam,
    })
    assert.deepEqual(d3.newHandsWon, [0, 3])
    assert.equal(d3.newPendingPileCount, 0)
    assert.equal(d3.awardedCount, 3)

    const d13 = applyHandScoring({
      mode: 'double_sir',
      handNumber: 13,
      winningTeam: 0,
      handsWon: [5, 6],
      pendingPileCount: 1,
      lastStreakTeam: 1,
    })
    assert.deepEqual(d13.newHandsWon, [7, 6])
    assert.equal(d13.awardedTo, 0)
    assert.equal(d13.awardedCount, 2)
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
      { fastTimers: true, rng: () => 0.6 }, // floor(0.6 * 4) = seat 2
    )

    const created = manager.createRoom({
      socketId: 's0',
      name: 'Alice',
      mode: 'single_sir',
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
      assert.equal(latest.get('s0')!.trumpCallerSeat, 2) // rng 0.6 -> seat 2
      assert.equal(latest.get('s0')!.dealBatch?.cardsPerPlayer, 5)
      assert.equal(latest.get('s0')!.dealBatch?.shuffle, true)

      await waitFor(() => latest.get('s0')!.phase === 'selecting_trump')
      assert.equal(latest.get('s0')!.hand.length, 5)
      assert.equal(latest.get('s2')!.hand.length, 5)

      // Only seat 2 can pick trump
      assert.equal(manager.selectTrump('s0', 'spades').ok, false)
      assert.equal(manager.selectTrump('s2', 'hearts').ok, true)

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
      assert.equal(latest.get('s0')!.currentTurnSeat, 2)
      assert.equal(latest.get('s0')!.trumpSuit, 'hearts')

      // Out-of-turn play rejected
      assert.equal(manager.playCard('s0', latest.get('s0')!.hand[0].id).ok, false)

      // Legal play accepted
      const s2Card = latest.get('s2')!.legalCardIds[0]
      assert.equal(manager.playCard('s2', s2Card).ok, true)
      assert.equal(latest.get('s3')!.currentTurnSeat, 3)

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
