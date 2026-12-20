import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyTrickScoring,
  chooseBotCard,
  chooseBotTrump,
  computeRoundResult,
  createDeck,
  determineTrickWinner,
  getLegalCards,
} from '../../shared/src/index.js'
import type { Card, ClientGameState, PlayedCard } from '../../shared/src/index.js'
import { RoomManager } from './rooms.js'

const c = (suit: Card['suit'], rank: Card['rank']): Card => ({
  suit,
  rank,
  id: `${suit}-${rank}`,
})

describe('deck & rules', () => {
  it('creates a unique 52-card deck', () => {
    const deck = createDeck()
    assert.equal(deck.length, 52)
    assert.equal(new Set(deck.map((card) => card.id)).size, 52)
  })

  it('enforces following the led suit when able', () => {
    const hand = [c('hearts', '2'), c('spades', 'A'), c('hearts', 'K')]
    const trick: PlayedCard[] = [{ seat: 0, card: c('hearts', '5') }]
    const legal = getLegalCards(hand, trick)
    assert.deepEqual(
      legal.map((x) => x.id).sort(),
      ['hearts-2', 'hearts-K'],
    )
  })

  it('allows any card when void in the led suit', () => {
    const hand = [c('clubs', '2'), c('spades', 'A')]
    const trick: PlayedCard[] = [{ seat: 0, card: c('hearts', '5') }]
    const legal = getLegalCards(hand, trick)
    assert.equal(legal.length, 2)
  })

  it('determines trick winner with trump priority and highest led suit fallback', () => {
    const noTrumpTrick: PlayedCard[] = [
      { seat: 0, card: c('hearts', '10') },
      { seat: 1, card: c('diamonds', 'A') },
      { seat: 2, card: c('hearts', 'Q') },
      { seat: 3, card: c('clubs', 'K') },
    ]
    assert.equal(determineTrickWinner(noTrumpTrick, 'spades').seat, 2)

    const trumpedTrick: PlayedCard[] = [
      { seat: 0, card: c('hearts', 'A') },
      { seat: 1, card: c('spades', '2') },
      { seat: 2, card: c('hearts', 'K') },
      { seat: 3, card: c('spades', '5') },
    ]
    assert.equal(determineTrickWinner(trumpedTrick, 'spades').seat, 3)
  })

  it('handles Single Sir and Double Sir scoring accurately', () => {
    // Single Sir: immediate award
    const s1 = applyTrickScoring({
      mode: 'single_sir',
      trickNumber: 1,
      winningTeam: 0,
      tricksWon: [0, 0],
      pendingPileCount: 0,
      lastStreakTeam: null,
    })
    assert.deepEqual(s1.newTricksWon, [1, 0])
    assert.equal(s1.awardedTo, 0)

    // Double Sir: first win defers to pending pile
    const d1 = applyTrickScoring({
      mode: 'double_sir',
      trickNumber: 1,
      winningTeam: 0,
      tricksWon: [0, 0],
      pendingPileCount: 0,
      lastStreakTeam: null,
    })
    assert.deepEqual(d1.newTricksWon, [0, 0])
    assert.equal(d1.newPendingPileCount, 1)
    assert.equal(d1.newLastStreakTeam, 0)
    assert.equal(d1.awardedTo, null)

    // Different team breaks streak -> still pending, pile grows to 2
    const d2 = applyTrickScoring({
      mode: 'double_sir',
      trickNumber: 2,
      winningTeam: 1,
      tricksWon: d1.newTricksWon,
      pendingPileCount: d1.newPendingPileCount,
      lastStreakTeam: d1.newLastStreakTeam,
    })
    assert.deepEqual(d2.newTricksWon, [0, 0])
    assert.equal(d2.newPendingPileCount, 2)
    assert.equal(d2.newLastStreakTeam, 1)

    // Same team wins twice in a row -> sweeps all 3 tricks!
    const d3 = applyTrickScoring({
      mode: 'double_sir',
      trickNumber: 3,
      winningTeam: 1,
      tricksWon: d2.newTricksWon,
      pendingPileCount: d2.newPendingPileCount,
      lastStreakTeam: d2.newLastStreakTeam,
    })
    assert.deepEqual(d3.newTricksWon, [0, 3])
    assert.equal(d3.newPendingPileCount, 0)
    assert.equal(d3.awardedCount, 3)

    // Final trick (13) always sweeps remaining pile
    const d13 = applyTrickScoring({
      mode: 'double_sir',
      trickNumber: 13,
      winningTeam: 0,
      tricksWon: [5, 6],
      pendingPileCount: 1,
      lastStreakTeam: 1,
    })
    assert.deepEqual(d13.newTricksWon, [7, 6])
    assert.equal(d13.awardedTo, 0)
    assert.equal(d13.awardedCount, 2)
  })

  it('awards 2 points for a 13-0 full Court sweep', () => {
    const res = computeRoundResult({
      roundNumber: 1,
      trumpSuit: 'hearts',
      trumpCaller: 1,
      tricksWon: [13, 0],
    })
    assert.equal(res.winnerTeam, 0)
    assert.equal(res.isFullSweep, true)
    assert.deepEqual(res.pointsAwarded, [2, 0])
  })

  it('bot always picks a valid suit and legal card', () => {
    const hand = [c('diamonds', 'A'), c('diamonds', 'K'), c('diamonds', '9'), c('clubs', '3'), c('hearts', '2')]
    assert.equal(chooseBotTrump(hand), 'diamonds')

    const play = chooseBotCard({
      hand,
      currentTrick: [{ seat: 0, card: c('clubs', '5') }],
      trumpSuit: 'diamonds',
      mySeat: 1,
    })
    assert.equal(play.suit, 'clubs')
  })
})

describe('RoomManager multiplayer flow', () => {
  it('deals 5 then 8 cards, keeps hands private, validates moves, and supports reconnect', () => {
    const latest = new Map<string, ClientGameState>()
    const manager = new RoomManager(
      {
        sendToSocket(socketId, state) {
          latest.set(socketId, state)
        },
      },
      { fastTimers: true },
    )

    const created = manager.createRoom({ socketId: 's0', name: 'Alice', mode: 'single_sir' })
    const code = created.room.code

    const j1 = manager.joinRoom({ socketId: 's1', roomCode: code, name: 'Bob' })
    const j2 = manager.joinRoom({ socketId: 's2', roomCode: code, name: 'Cara' })
    const j3 = manager.joinRoom({ socketId: 's3', roomCode: code, name: 'Dan' })
    assert.equal(j1.ok && j2.ok && j3.ok, true)

    assert.equal(manager.startGame('s0').ok, true)

    // After start: phase selecting_trump, each player has 5 cards and only sees their own
    assert.equal(latest.get('s0')!.phase, 'selecting_trump')
    assert.equal(latest.get('s0')!.hand.length, 5)
    assert.equal(latest.get('s1')!.hand.length, 5)
    assert.deepEqual(latest.get('s0')!.handCounts, [5, 5, 5, 5])

    // Non-caller cannot pick trump
    assert.equal(manager.selectTrump('s0', 'spades').ok, false)

    // Caller (seat 1 = nextSeat(dealerSeat=0)) picks trump
    assert.equal(manager.selectTrump('s1', 'hearts').ok, true)
    assert.equal(latest.get('s0')!.phase, 'playing')
    assert.equal(latest.get('s1')!.hand.length, 13)
    assert.equal(latest.get('s0')!.trumpSuit, 'hearts')

    // Out-of-turn play is rejected
    const s0Card = latest.get('s0')!.hand[0].id
    assert.equal(manager.playCard('s0', s0Card).ok, false)

    // Caller plays a legal card
    const s1Card = latest.get('s1')!.legalCardIds[0]
    assert.equal(manager.playCard('s1', s1Card).ok, true)
    assert.equal(latest.get('s2')!.currentTurnSeat, 2)

    // Reconnect with playerToken preserves seat & hand
    manager.handleDisconnect('s2')
    assert.equal(latest.get('s0')!.players[2]!.connected, false)
    const token2 = j2.ok ? j2.token : ''
    const rejoined = manager.joinRoom({
      socketId: 's2-new',
      roomCode: code,
      name: 'Cara',
      playerToken: token2,
    })
    assert.equal(rejoined.ok, true)
    assert.equal(latest.get('s2-new')!.mySeat, 2)
    assert.equal(latest.get('s2-new')!.hand.length, 13)
    assert.equal(latest.get('s0')!.players[2]!.connected, true)

    // Clean up any timers
    manager.leaveRoom('s0')
    manager.leaveRoom('s1')
    manager.leaveRoom('s2-new')
    manager.leaveRoom('s3')
  })
})
