import { RANK_VALUES, RANKS, SUITS } from './types.js'
import type { Card, Suit } from './types.js'

const SUIT_SORT_ORDER: Record<Suit, number> = {
  spades: 0,
  hearts: 1,
  clubs: 2,
  diamonds: 3,
}

export function createDeck(): Card[] {
  const deck: Card[] = []
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        suit,
        rank,
        id: `${suit}-${rank}`,
      })
    }
  }
  return deck
}

export function shuffleDeck(cards: readonly Card[], rng: () => number = Math.random): Card[] {
  const deck = [...cards]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = deck[i]
    deck[i] = deck[j]
    deck[j] = tmp
  }
  return deck
}

export function compareCardsInSuit(a: Card, b: Card): number {
  return RANK_VALUES[a.rank] - RANK_VALUES[b.rank]
}

/**
 * Sort hand nicely for display: grouped by suit (alternating black/red),
 * trump suit pushed to the far right (easy to spot), high-to-low rank inside each suit.
 */
export function sortHand(cards: readonly Card[], trumpSuit: Suit | null = null): Card[] {
  return [...cards].sort((a, b) => {
    if (trumpSuit) {
      const aTrump = a.suit === trumpSuit
      const bTrump = b.suit === trumpSuit
      if (aTrump !== bTrump) return aTrump ? 1 : -1
    }
    const suitDiff = SUIT_SORT_ORDER[a.suit] - SUIT_SORT_ORDER[b.suit]
    if (suitDiff !== 0) return suitDiff
    return RANK_VALUES[b.rank] - RANK_VALUES[a.rank]
  })
}
