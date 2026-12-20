import { useEffect, useMemo, useRef } from 'react'
import type { DealBatch, SeatIndex } from '@shared/index.js'
import { playDealCard, playShuffle } from '../audio.ts'
import { CardBack } from './CardView.tsx'

type RelativePos = 'south' | 'west' | 'north' | 'east'
const RELATIVE_POSITIONS: RelativePos[] = ['south', 'west', 'north', 'east']

interface DealingLayerProps {
  batch: DealBatch
  baseSeat: SeatIndex
}

interface FlyingCard {
  key: string
  target: RelativePos
  delayMs: number
  flightMs: number
}

export function DealingLayer({ batch, baseSeat }: DealingLayerProps) {
  const playedBatchIdRef = useRef<number | null>(null)

  const shuffleLeadMs = batch.shuffle ? 520 : 60
  const totalCards = batch.cardsPerPlayer * 4
  const flightMs = 340
  const availableSpread = Math.max(220, batch.durationMs - shuffleLeadMs - flightMs - 40)
  const stepMs = totalCards > 1 ? availableSpread / (totalCards - 1) : 60

  const flyingCards = useMemo<FlyingCard[]>(() => {
    const list: FlyingCard[] = []
    let index = 0
    for (let round = 0; round < batch.cardsPerPlayer; round++) {
      for (let seatOffset = 0; seatOffset < 4; seatOffset++) {
        const seat = ((batch.startSeat + seatOffset) % 4) as SeatIndex
        const relOffset = (seat - baseSeat + 4) % 4
        list.push({
          key: `${batch.id}-${round}-${seat}`,
          target: RELATIVE_POSITIONS[relOffset],
          delayMs: Math.round(shuffleLeadMs + index * stepMs),
          flightMs,
        })
        index++
      }
    }
    return list
  }, [batch.id, batch.cardsPerPlayer, batch.startSeat, baseSeat, shuffleLeadMs, stepMs])

  useEffect(() => {
    if (playedBatchIdRef.current === batch.id) return
    playedBatchIdRef.current = batch.id

    const timers: number[] = []
    if (batch.shuffle) {
      playShuffle()
    }
    flyingCards.forEach((card, idx) => {
      const id = window.setTimeout(() => {
        playDealCard(idx)
      }, card.delayMs)
      timers.push(id)
    })

    return () => {
      timers.forEach((id) => window.clearTimeout(id))
    }
  }, [batch.id, batch.shuffle, flyingCards])

  const label =
    batch.stage === 'initial'
      ? 'Dealing 5 each'
      : batch.stage === 'second'
        ? 'Dealing 4 more'
        : 'Final 4 cards'

  return (
    <div className="deal-stage" aria-live="polite">
      <div className={`deck-stack ${batch.shuffle ? 'deck-stack--shuffling' : ''}`}>
        <CardBack size="md" className="deck-card deck-card--base" />
        <CardBack size="md" className="deck-card deck-card--left" />
        <CardBack size="md" className="deck-card deck-card--right" />
      </div>

      {flyingCards.map((fc) => (
        <div
          key={fc.key}
          className={`deal-fly deal-fly--${fc.target}`}
          style={{
            animationDelay: `${fc.delayMs}ms`,
            animationDuration: `${fc.flightMs}ms`,
          }}
        >
          <CardBack size="sm" />
        </div>
      ))}

      <div className="deal-caption">{label}</div>
    </div>
  )
}
