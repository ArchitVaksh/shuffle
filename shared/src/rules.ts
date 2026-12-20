import { RANK_VALUES } from './types.js'
import type {
  Card,
  GameMode,
  GameSummary,
  PlayedCard,
  SeatIndex,
  Suit,
  TeamIndex,
} from './types.js'

export function getTeam(seat: SeatIndex): TeamIndex {
  return (seat % 2 === 0 ? 0 : 1) as TeamIndex
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 4) as SeatIndex
}

export function prevSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 3) % 4) as SeatIndex
}

export function partnerSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 4) as SeatIndex
}

/**
 * Determine which cards in a player's hand are legally playable.
 * - If leading the hand (no cards played yet), any card is legal.
 * - If following, must follow the led suit if holding at least one card of that suit.
 * - Otherwise (void in led suit), any card is legal (including trump).
 */
export function getLegalCards(hand: readonly Card[], currentHand: readonly PlayedCard[]): Card[] {
  if (currentHand.length === 0) {
    return [...hand]
  }
  const ledSuit = currentHand[0].card.suit
  const matchingSuit = hand.filter((card) => card.suit === ledSuit)
  return matchingSuit.length > 0 ? matchingSuit : [...hand]
}

export function isValidPlay(
  hand: readonly Card[],
  currentHand: readonly PlayedCard[],
  cardId: string,
): Card | null {
  const legal = getLegalCards(hand, currentHand)
  return legal.find((c) => c.id === cardId) ?? null
}

/**
 * Determine the winner of a completed (or in-progress) hand.
 * Highest trump wins if any trump was played; otherwise highest card of led suit.
 */
export function determineHandWinner(
  cards: readonly PlayedCard[],
  trumpSuit: Suit | null,
): PlayedCard {
  if (cards.length === 0) {
    throw new Error('Cannot determine winner of an empty hand')
  }
  const ledSuit = cards[0].card.suit
  let best = cards[0]

  for (let i = 1; i < cards.length; i++) {
    const candidate = cards[i]
    const bestIsTrump = trumpSuit !== null && best.card.suit === trumpSuit
    const candIsTrump = trumpSuit !== null && candidate.card.suit === trumpSuit

    if (candIsTrump && !bestIsTrump) {
      best = candidate
    } else if (candIsTrump && bestIsTrump) {
      if (RANK_VALUES[candidate.card.rank] > RANK_VALUES[best.card.rank]) {
        best = candidate
      }
    } else if (!bestIsTrump && candidate.card.suit === ledSuit) {
      if (RANK_VALUES[candidate.card.rank] > RANK_VALUES[best.card.rank]) {
        best = candidate
      }
    }
  }

  return best
}

export interface HandResolution {
  newHandsWon: [number, number]
  newPendingPileCount: number
  newLastStreakTeam: TeamIndex | null
  awardedTo: TeamIndex | null
  awardedCount: number
}

/**
 * Apply hand scoring for Single Sir or Double Sir mode.
 * - Single Sir: every hand immediately counts for the winning team.
 * - Double Sir: winning team puts hand into pending pile; if they also won the
 *   previous pending hand (2 consecutive hands), OR it's hand #13, they sweep
 *   all accumulated hands in the pile.
 */
export function applyHandScoring(params: {
  mode: GameMode
  handNumber: number
  winningTeam: TeamIndex
  handsWon: [number, number]
  pendingPileCount: number
  lastStreakTeam: TeamIndex | null
}): HandResolution {
  const { mode, handNumber, winningTeam, pendingPileCount, lastStreakTeam } = params
  const newHandsWon: [number, number] = [params.handsWon[0], params.handsWon[1]]

  if (mode === 'single_sir') {
    newHandsWon[winningTeam] += 1
    return {
      newHandsWon,
      newPendingPileCount: 0,
      newLastStreakTeam: null,
      awardedTo: winningTeam,
      awardedCount: 1,
    }
  }

  const totalPile = pendingPileCount + 1
  const isConsecutive = lastStreakTeam === winningTeam
  const isLastHand = handNumber === 13

  if (isConsecutive || isLastHand) {
    newHandsWon[winningTeam] += totalPile
    return {
      newHandsWon,
      newPendingPileCount: 0,
      newLastStreakTeam: null,
      awardedTo: winningTeam,
      awardedCount: totalPile,
    }
  }

  return {
    newHandsWon,
    newPendingPileCount: totalPile,
    newLastStreakTeam: winningTeam,
    awardedTo: null,
    awardedCount: 0,
  }
}

export function isGameComplete(handsWon: [number, number], handNumber: number): boolean {
  return handNumber >= 13 || handsWon[0] + handsWon[1] >= 13
}

/**
 * Compute end-of-game summary.
 * A team needs at least 7 hands to win 1 game.
 * Winning all 13 hands (13-0) is marked as a Court (full sweep).
 */
export function computeGameResult(params: {
  gameNumber: number
  trumpSuit: Suit
  trumpCaller: SeatIndex
  handsWon: [number, number]
  courtsBefore: [number, number]
}): GameSummary {
  const { gameNumber, trumpSuit, trumpCaller, handsWon, courtsBefore } = params
  const winnerTeam: TeamIndex = handsWon[0] >= handsWon[1] ? 0 : 1
  const losingHands = handsWon[winnerTeam === 0 ? 1 : 0]
  const isFullSweep = losingHands === 0
  const courtsTotal: [number, number] = [courtsBefore[0], courtsBefore[1]]
  if (isFullSweep) {
    courtsTotal[winnerTeam] += 1
  }

  return {
    gameNumber,
    trumpSuit,
    trumpCaller,
    handsWon: [handsWon[0], handsWon[1]],
    winnerTeam,
    isCourt: isFullSweep,
    isFullSweep,
    courtsTotal,
  }
}
