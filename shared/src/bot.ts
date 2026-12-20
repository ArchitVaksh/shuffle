import { determineHandWinner, getLegalCards, getTeam } from './rules.js'
import { RANK_VALUES, SUITS } from './types.js'
import type { Card, PlayedCard, SeatIndex, Suit } from './types.js'

/**
 * Choose trump suit from the initial 5-card hand.
 * Prefers longer suits weighted by high card strength (A/K/Q/J/10).
 */
export function chooseBotTrump(hand: readonly Card[]): Suit {
  let bestSuit: Suit = 'spades'
  let bestScore = -1

  for (const suit of SUITS) {
    const suitCards = hand.filter((c) => c.suit === suit)
    if (suitCards.length === 0) continue
    let score = suitCards.length * 10
    for (const card of suitCards) {
      score += RANK_VALUES[card.rank]
    }
    if (score > bestScore) {
      bestScore = score
      bestSuit = suit
    }
  }

  return bestSuit
}

function lowestCard(cards: readonly Card[]): Card {
  return [...cards].sort((a, b) => RANK_VALUES[a.rank] - RANK_VALUES[b.rank])[0]
}

function highestCard(cards: readonly Card[]): Card {
  return [...cards].sort((a, b) => RANK_VALUES[b.rank] - RANK_VALUES[a.rank])[0]
}

/**
 * Bot AI for Court Piece.
 * - Leading: leads strong non-trump winners (A/K) or safest side suit.
 * - Following: if partner is winning cleanly, plays lowest card;
 *   otherwise plays the cheapest winning card (or lowest if unable).
 */
export function chooseBotCard(params: {
  hand: readonly Card[]
  currentHand: readonly PlayedCard[]
  trumpSuit: Suit
  mySeat: SeatIndex
}): Card {
  const { hand, currentHand, trumpSuit, mySeat } = params
  const legal = getLegalCards(hand, currentHand)
  if (legal.length === 1) return legal[0]

  const myTeam = getTeam(mySeat)

  if (currentHand.length === 0) {
    const nonTrump = legal.filter((c) => c.suit !== trumpSuit)
    const pool = nonTrump.length > 0 ? nonTrump : legal

    const aces = pool.filter((c) => c.rank === 'A')
    if (aces.length > 0) return aces[0]

    const bySuit = new Map<Suit, Card[]>()
    for (const card of pool) {
      const list = bySuit.get(card.suit) ?? []
      list.push(card)
      bySuit.set(card.suit, list)
    }

    for (const cards of bySuit.values()) {
      const top = highestCard(cards)
      if (top.rank === 'K' && cards.length >= 2) {
        return top
      }
    }

    return lowestCard(pool)
  }

  const ledSuit = currentHand[0].card.suit
  const currentWinner = determineHandWinner(currentHand, trumpSuit)
  const partnerIsWinning = getTeam(currentWinner.seat) === myTeam
  const isLastToPlay = currentHand.length === 3

  const winningCards = legal.filter((candidate) => {
    const simulated: PlayedCard[] = [...currentHand, { seat: mySeat, card: candidate }]
    return determineHandWinner(simulated, trumpSuit).seat === mySeat
  })

  if (partnerIsWinning) {
    if (
      isLastToPlay ||
      currentWinner.card.rank === 'A' ||
      currentWinner.card.suit === trumpSuit
    ) {
      const nonTrump = legal.filter((c) => c.suit !== trumpSuit)
      return lowestCard(nonTrump.length > 0 ? nonTrump : legal)
    }
  }

  if (winningCards.length > 0) {
    const nonTrumpWinners = winningCards.filter((c) => c.suit !== trumpSuit)
    if (ledSuit !== trumpSuit && nonTrumpWinners.length > 0) {
      return lowestCard(nonTrumpWinners)
    }
    const trumpWinners = winningCards.filter((c) => c.suit === trumpSuit)
    if (trumpWinners.length > 0 && !partnerIsWinning) {
      return lowestCard(trumpWinners)
    }
    return lowestCard(winningCards)
  }

  const nonTrump = legal.filter((c) => c.suit !== trumpSuit)
  return lowestCard(nonTrump.length > 0 ? nonTrump : legal)
}
