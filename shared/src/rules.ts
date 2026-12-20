import { RANK_VALUES } from './types.js'
import type {
  Card,
  GameMode,
  PlayedCard,
  RoundSummary,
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

export function partnerSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 4) as SeatIndex
}

/**
 * Determine which cards in a player's hand are legally playable.
 * - If leading the trick (no cards played yet), any card is legal.
 * - If following, must follow the led suit if holding at least one card of that suit.
 * - Otherwise (void in led suit), any card is legal (including trump).
 */
export function getLegalCards(hand: readonly Card[], currentTrick: readonly PlayedCard[]): Card[] {
  if (currentTrick.length === 0) {
    return [...hand]
  }
  const ledSuit = currentTrick[0].card.suit
  const matchingSuit = hand.filter((card) => card.suit === ledSuit)
  return matchingSuit.length > 0 ? matchingSuit : [...hand]
}

export function isValidPlay(
  hand: readonly Card[],
  currentTrick: readonly PlayedCard[],
  cardId: string,
): Card | null {
  const legal = getLegalCards(hand, currentTrick)
  return legal.find((c) => c.id === cardId) ?? null
}

/**
 * Determine the winner of a completed (or in-progress) trick.
 * Highest trump wins if any trump was played; otherwise highest card of led suit.
 */
export function determineTrickWinner(
  trick: readonly PlayedCard[],
  trumpSuit: Suit | null,
): PlayedCard {
  if (trick.length === 0) {
    throw new Error('Cannot determine winner of an empty trick')
  }
  const ledSuit = trick[0].card.suit
  let best = trick[0]

  for (let i = 1; i < trick.length; i++) {
    const candidate = trick[i]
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

export interface TrickResolution {
  newTricksWon: [number, number]
  newPendingPileCount: number
  newLastStreakTeam: TeamIndex | null
  awardedTo: TeamIndex | null
  awardedCount: number
}

/**
 * Apply trick scoring for Single Sir or Double Sir mode.
 * - Single Sir: every trick immediately counts for the winning team.
 * - Double Sir: winning team puts trick into pending pile; if they also won the
 *   previous pending trick (2 consecutive tricks), OR it's trick #13, they sweep
 *   all accumulated tricks in the pile.
 */
export function applyTrickScoring(params: {
  mode: GameMode
  trickNumber: number
  winningTeam: TeamIndex
  tricksWon: [number, number]
  pendingPileCount: number
  lastStreakTeam: TeamIndex | null
}): TrickResolution {
  const { mode, trickNumber, winningTeam, pendingPileCount, lastStreakTeam } = params
  const newTricksWon: [number, number] = [params.tricksWon[0], params.tricksWon[1]]

  if (mode === 'single_sir') {
    newTricksWon[winningTeam] += 1
    return {
      newTricksWon,
      newPendingPileCount: 0,
      newLastStreakTeam: null,
      awardedTo: winningTeam,
      awardedCount: 1,
    }
  }

  // double_sir
  const totalPile = pendingPileCount + 1
  const isConsecutive = lastStreakTeam === winningTeam
  const isLastTrick = trickNumber === 13

  if (isConsecutive || isLastTrick) {
    newTricksWon[winningTeam] += totalPile
    return {
      newTricksWon,
      newPendingPileCount: 0,
      newLastStreakTeam: null,
      awardedTo: winningTeam,
      awardedCount: totalPile,
    }
  }

  return {
    newTricksWon,
    newPendingPileCount: totalPile,
    newLastStreakTeam: winningTeam,
    awardedTo: null,
    awardedCount: 0,
  }
}

export function isRoundComplete(tricksWon: [number, number], trickNumber: number): boolean {
  return trickNumber >= 13 || tricksWon[0] + tricksWon[1] >= 13
}

/**
 * Compute end-of-round summary.
 * - A team wins with >= 7 tricks.
 * - A 13-0 sweep (Full Court / Grand Kot) awards 2 points!
 * - Standard 7+ trick win awards 1 point.
 */
export function computeRoundResult(params: {
  roundNumber: number
  trumpSuit: Suit
  trumpCaller: SeatIndex
  tricksWon: [number, number]
}): RoundSummary {
  const { roundNumber, trumpSuit, trumpCaller, tricksWon } = params
  const winnerTeam: TeamIndex = tricksWon[0] >= tricksWon[1] ? 0 : 1
  const losingTricks = tricksWon[winnerTeam === 0 ? 1 : 0]
  const isFullSweep = losingTricks === 0
  const isCourt = isFullSweep
  const pointsAwarded: [number, number] = [0, 0]
  pointsAwarded[winnerTeam] = isFullSweep ? 2 : 1

  return {
    roundNumber,
    trumpSuit,
    trumpCaller,
    tricksWon: [tricksWon[0], tricksWon[1]],
    winnerTeam,
    isCourt,
    isFullSweep,
    pointsAwarded,
  }
}
