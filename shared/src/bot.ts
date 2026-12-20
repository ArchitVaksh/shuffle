import { determineTrickWinner, getLegalCards, getTeam } from './rules.js'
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
    // Strongly favor length + high cards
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
 * Reasonable, fun-to-play bot AI for Court Piece.
 * - Leading: leads strong non-trump winners (A/K) or safest side suit.
 * - Following: if partner is winning the trick (especially late), dumps lowest card;
 *   otherwise plays the cheapest card that beats the current winner (or lowest card if unable).
 * - Void in led suit: trumps cheaply if partner isn't winning; otherwise discards lowest non-trump.
 */
export function chooseBotCard(params: {
  hand: readonly Card[]
  currentTrick: readonly PlayedCard[]
  trumpSuit: Suit
  mySeat: SeatIndex
}): Card {
  const { hand, currentTrick, trumpSuit, mySeat } = params
  const legal = getLegalCards(hand, currentTrick)
  if (legal.length === 1) return legal[0]

  const myTeam = getTeam(mySeat)

  // Leading the trick
  if (currentTrick.length === 0) {
    const nonTrump = legal.filter((c) => c.suit !== trumpSuit)
    const pool = nonTrump.length > 0 ? nonTrump : legal

    // Lead an Ace if we have a non-trump Ace
    const aces = pool.filter((c) => c.rank === 'A')
    if (aces.length > 0) return aces[0]

    // Lead from a strong K-Q combo or lowest card from shortest non-trump suit
    const bySuit = new Map<Suit, Card[]>()
    for (const card of pool) {
      const list = bySuit.get(card.suit) ?? []
      list.push(card)
      bySuit.set(card.suit, list)
    }

    // Prefer leading highest card from longest non-trump suit if it's K+, else lowest from shortest
    let bestLead: Card | null = null
    for (const cards of bySuit.values()) {
      const top = highestCard(cards)
      if (top.rank === 'K' && cards.length >= 2) {
        bestLead = top
        break
      }
    }
    if (bestLead) return bestLead

    // Otherwise lead low from longest safe suit
    return lowestCard(pool)
  }

  // Following in the trick
  const ledSuit = currentTrick[0].card.suit
  const currentWinner = determineTrickWinner(currentTrick, trumpSuit)
  const partnerIsWinning = getTeam(currentWinner.seat) === myTeam
  const isLastToPlay = currentTrick.length === 3

  const winningCards = legal.filter((candidate) => {
    const simulated: PlayedCard[] = [...currentTrick, { seat: mySeat, card: candidate }]
    return determineTrickWinner(simulated, trumpSuit).seat === mySeat
  })

  if (partnerIsWinning) {
    // If partner is winning cleanly (last to play or holding A/trump), save our strong cards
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
    // If following suit, prefer winning with the cheapest card (or A if 2nd/3rd seat against weak lead)
    const nonTrumpWinners = winningCards.filter((c) => c.suit !== trumpSuit)
    if (ledSuit !== trumpSuit && nonTrumpWinners.length > 0) {
      return lowestCard(nonTrumpWinners)
    }
    // Otherwise win with the lowest winning trump
    const trumpWinners = winningCards.filter((c) => c.suit === trumpSuit)
    if (trumpWinners.length > 0 && !partnerIsWinning) {
      return lowestCard(trumpWinners)
    }
    return lowestCard(winningCards)
  }

  // Cannot win: throw lowest non-trump card if available
  const nonTrump = legal.filter((c) => c.suit !== trumpSuit)
  return lowestCard(nonTrump.length > 0 ? nonTrump : legal)
}
