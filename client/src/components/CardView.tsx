import { SUIT_COLORS, SUIT_SYMBOLS } from '@shared/index.js'
import type { Card } from '@shared/index.js'

interface CardViewProps {
  card: Card
  size?: 'sm' | 'md' | 'lg'
  playable?: boolean
  dimmed?: boolean
  isTrump?: boolean
  isWinner?: boolean
  onClick?: () => void
  className?: string
  style?: React.CSSProperties
}

export function CardView({
  card,
  size = 'md',
  playable = false,
  dimmed = false,
  isTrump = false,
  isWinner = false,
  onClick,
  className = '',
  style,
}: CardViewProps) {
  const color = SUIT_COLORS[card.suit]
  const symbol = SUIT_SYMBOLS[card.suit]
  const isFace = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K' || card.rank === 'A'

  const classes = [
    'card',
    `card--${size}`,
    `card--${color}`,
    playable ? 'card--playable' : '',
    dimmed ? 'card--dimmed' : '',
    isTrump ? 'card--trump' : '',
    isWinner ? 'card--winner' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        disabled={!playable}
        aria-label={`${card.rank} of ${card.suit}${isTrump ? ' (trump)' : ''}`}
        style={style}
      >
        <CardFace rank={card.rank} symbol={symbol} isFace={isFace} isTrump={isTrump} />
      </button>
    )
  }

  return (
    <div className={classes} aria-label={`${card.rank} of ${card.suit}`} style={style}>
      <CardFace rank={card.rank} symbol={symbol} isFace={isFace} isTrump={isTrump} />
    </div>
  )
}

function CardFace({
  rank,
  symbol,
  isFace,
  isTrump,
}: {
  rank: string
  symbol: string
  isFace: boolean
  isTrump: boolean
}) {
  return (
    <>
      <div className="card__corner card__corner--top">
        <span className="card__rank">{rank}</span>
        <span className="card__suit-sm">{symbol}</span>
      </div>
      <div className={`card__center ${isFace ? 'card__center--face' : ''}`}>
        <span className="card__suit-lg">{symbol}</span>
        {isFace && <span className="card__center-rank">{rank}</span>}
      </div>
      {isTrump && <span className="card__trump-pip" aria-hidden="true">★</span>}
      <div className="card__corner card__corner--bottom" aria-hidden="true">
        <span className="card__rank">{rank}</span>
        <span className="card__suit-sm">{symbol}</span>
      </div>
    </>
  )
}

export function CardBack({ size = 'sm', className = '' }: { size?: 'xs' | 'sm' | 'md'; className?: string }) {
  return (
    <div className={`card card-back card--${size} ${className}`} aria-hidden="true">
      <div className="card-back__inner" />
    </div>
  )
}
