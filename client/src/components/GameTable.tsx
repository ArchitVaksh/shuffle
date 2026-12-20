import { useEffect, useMemo, useRef, useState } from 'react'
import {
  SUITS,
  SUIT_COLORS,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  getTeam,
} from '@shared/index.js'
import type { ClientGameState, SeatIndex, Suit } from '@shared/index.js'
import { CardBack, CardView } from './CardView.tsx'
import { RoundModal } from './RoundModal.tsx'

type RelativePos = 'south' | 'west' | 'north' | 'east'
const RELATIVE_POSITIONS: RelativePos[] = ['south', 'west', 'north', 'east']
const QUICK_EMOTES = ['👏', '🔥', '😅', '🤔', '🎉', '👑']

interface GameTableProps {
  state: ClientGameState
  error: string | null
  onSelectTrump: (suit: Suit) => void
  onPlayCard: (cardId: string) => void
  onNextRound: () => void
  onRematch: () => void
  onLeave: () => void
  onSendChat: (text: string, kind: 'chat' | 'emote') => void
}

export function GameTable({
  state,
  error,
  onSelectTrump,
  onPlayCard,
  onNextRound,
  onRematch,
  onLeave,
  onSendChat,
}: GameTableProps) {
  const [chatOpen, setChatOpen] = useState(false)
  const [chatText, setChatText] = useState('')
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [lastSeenMsgCount, setLastSeenMsgCount] = useState(state.messages.length)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  const baseSeat: SeatIndex = state.mySeat ?? 0
  const myTeam = getTeam(baseSeat)

  const seatForPos = (pos: RelativePos): SeatIndex => {
    const offset = RELATIVE_POSITIONS.indexOf(pos)
    return ((baseSeat + offset) % 4) as SeatIndex
  }

  const posForSeat = (seat: SeatIndex): RelativePos => {
    const offset = (seat - baseSeat + 4) % 4
    return RELATIVE_POSITIONS[offset]
  }

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (chatOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [chatOpen, state.messages.length])

  const toggleChat = () => {
    setChatOpen((prev) => {
      const next = !prev
      setLastSeenMsgCount(state.messages.length)
      return next
    })
  }

  const secondsLeft = state.turnDeadline
    ? Math.max(0, Math.ceil((state.turnDeadline - now) / 1000))
    : null

  const unreadCount = chatOpen ? 0 : Math.max(0, state.messages.length - lastSeenMsgCount)
  const legalSet = useMemo(() => new Set(state.legalCardIds), [state.legalCardIds])

  const isMyTurn = state.mySeat !== null && state.currentTurnSeat === state.mySeat
  const isSelectingTrump = state.phase === 'selecting_trump'
  const iAmChoosingTrump = isSelectingTrump && state.mySeat === state.trumpCallerSeat
  const trickWinnerSeat = state.phase === 'trick_end' ? (state.lastTrick?.winner ?? null) : null

  const activeTurnName =
    state.currentTurnSeat !== null ? (state.players[state.currentTurnSeat]?.name ?? 'Player') : null

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const text = chatText.trim()
    if (!text) return
    onSendChat(text, 'chat')
    setChatText('')
  }

  // Group subtle floating latest emote per seat (last 5 seconds)
  const recentEmotes = useMemo(() => {
    const map = new Map<SeatIndex, string>()
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const m = state.messages[i]
      if (m.kind === 'emote' && m.seat !== null && now - m.timestamp < 5000 && !map.has(m.seat)) {
        map.set(m.seat, m.text)
      }
    }
    return map
  }, [state.messages, now])

  const teamScoreBadge = (team: 0 | 1) => (
    <div className={`score-team ${team === myTeam ? 'score-team--mine' : ''}`}>
      <span className="score-team__label">
        Team {team === 0 ? 'A' : 'B'}
        {team === myTeam ? ' (You)' : ''}
      </span>
      <span className="score-team__tricks">
        <strong>{state.tricksWon[team]}</strong> tricks
      </span>
      <span className="score-team__match">
        {state.scores[team]}/{state.targetRounds} pts
      </span>
    </div>
  )

  return (
    <div className="game-layout">
      {/* Top scoreboard bar */}
      <header className="topbar">
        <div className="topbar__left">
          <button type="button" className="topbar-code" onClick={handleCopyInvite} title="Copy invite link">
            <span className="room-pill">{state.roomCode}</span>
            <span className="copy-hint">{copied ? 'Copied!' : 'Invite'}</span>
          </button>
          <span className="mode-pill">
            {state.mode === 'double_sir' ? 'Double Sir' : 'Single Sir'}
          </span>
        </div>

        <div className="scoreboard">
          {teamScoreBadge(0)}
          <div className="trump-chip" title="Current trump suit (Rang)">
            {state.trumpSuit ? (
              <>
                <span className={`trump-chip__symbol suit-text--${SUIT_COLORS[state.trumpSuit]}`}>
                  {SUIT_SYMBOLS[state.trumpSuit]}
                </span>
                <span className="trump-chip__label">{SUIT_NAMES[state.trumpSuit]}</span>
              </>
            ) : (
              <span className="trump-chip__label">Trump ?</span>
            )}
          </div>
          {teamScoreBadge(1)}
        </div>

        <div className="topbar__right">
          <button
            type="button"
            className="btn btn--ghost btn--sm chat-toggle"
            onClick={toggleChat}
          >
            Chat
            {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onLeave}>
            Leave
          </button>
        </div>
      </header>

      {/* Main arena */}
      <main className="table-arena">
        <div className="felt-table">
          <div className="felt-inner-ring" aria-hidden="true" />

          {/* Status banner */}
          <div className="table-meta">
            <span>Round {state.roundNumber}</span>
            <span className="dot">•</span>
            <span>Trick {state.trickNumber}/13</span>
            {state.mode === 'double_sir' && state.pendingPileCount > 0 && (
              <>
                <span className="dot">•</span>
                <span className="pile-pill">
                  Pile: {state.pendingPileCount} (Team {state.lastStreakTeam === 0 ? 'A' : 'B'})
                </span>
              </>
            )}
          </div>

          {/* North (Partner), West, East opponent seats */}
          {(['north', 'west', 'east'] as const).map((pos) => {
            const seat = seatForPos(pos)
            const player = state.players[seat]
            const count = state.handCounts[seat]
            const isTurn = state.currentTurnSeat === seat
            const isDealer = state.dealerSeat === seat
            const isCaller = state.trumpCallerSeat === seat
            const isWinner = trickWinnerSeat === seat
            const team = getTeam(seat)
            const emote = recentEmotes.get(seat)
            const fanCount = Math.min(count, pos === 'north' ? 13 : 9)

            return (
              <div
                key={pos}
                className={`seat seat--${pos} ${isTurn ? 'seat--active' : ''} ${isWinner ? 'seat--winner' : ''}`}
              >
                {emote && <div className="emote-bubble">{emote}</div>}
                <div className={`player-badge team-accent--${team === 0 ? 'a' : 'b'}`}>
                  <div className="player-badge__row">
                    <span className="player-badge__name">
                      {player?.name ?? 'Empty'}
                    </span>
                    {isDealer && (
                      <span className="role-chip" title="Dealer">
                        D
                      </span>
                    )}
                    {isCaller && (
                      <span className="role-chip role-chip--trump" title="Trump Selector">
                        ★
                      </span>
                    )}
                  </div>
                  <div className="player-badge__sub">
                    <span>{pos === 'north' ? 'Partner' : 'Opponent'}</span>
                    <span className="dot">•</span>
                    <span>Team {team === 0 ? 'A' : 'B'}</span>
                    <span className="dot">•</span>
                    <span>{count} cards</span>
                  </div>
                  {!player?.isBot && !player?.connected && (
                    <span className="offline-tag">Disconnected</span>
                  )}
                  {isTurn && secondsLeft !== null && (
                    <span className={`turn-timer ${secondsLeft <= 8 ? 'turn-timer--low' : ''}`}>
                      {secondsLeft}s
                    </span>
                  )}
                </div>

                {count > 0 && (
                  <div className={`opponent-hand opponent-hand--${pos}`}>
                    {Array.from({ length: fanCount }).map((_, idx) => (
                      <CardBack key={idx} size="xs" className="opp-card" />
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {/* Center trick area / Trump picker */}
          <div className="center-zone">
            {isSelectingTrump ? (
              iAmChoosingTrump ? (
                <div className="trump-picker">
                  <span className="trump-picker__eyebrow">You are the Trump Caller</span>
                  <h2 className="trump-picker__title">Choose Trump Suit (Rang)</h2>
                  <p className="trump-picker__hint">
                    Inspect your 5 cards below, then pick the suit that will dominate this deal.
                  </p>
                  <div className="trump-options">
                    {SUITS.map((suit) => (
                      <button
                        key={suit}
                        type="button"
                        className={`trump-btn trump-btn--${SUIT_COLORS[suit]}`}
                        onClick={() => onSelectTrump(suit)}
                      >
                        <span className="trump-btn__symbol">{SUIT_SYMBOLS[suit]}</span>
                        <span className="trump-btn__name">{SUIT_NAMES[suit]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="waiting-center">
                  <div className="pulse-suit" aria-hidden="true">♠ ♥ ♣ ♦</div>
                  <p>
                    <strong>{state.players[state.trumpCallerSeat]?.name ?? 'Player'}</strong> is choosing trump…
                  </p>
                  {secondsLeft !== null && <span className="turn-timer">{secondsLeft}s</span>}
                </div>
              )
            ) : (
              <div className="trick-area">
                {state.currentTrick.length === 0 && state.phase === 'playing' && (
                  <div className="trick-placeholder">
                    {isMyTurn ? 'Your lead — play any card' : `${activeTurnName ?? 'Waiting'} to lead`}
                  </div>
                )}

                {state.currentTrick.map((play) => {
                  const pos = posForSeat(play.seat)
                  const isWinningCard = trickWinnerSeat === play.seat
                  return (
                    <div key={play.card.id} className={`trick-slot trick-slot--${pos}`}>
                      <CardView
                        card={play.card}
                        size="md"
                        isTrump={state.trumpSuit === play.card.suit}
                        isWinner={isWinningCard}
                        className="trick-card-enter"
                      />
                    </div>
                  )
                })}

                {state.phase === 'trick_end' && state.lastTrick && (
                  <div className="trick-toast">
                    {state.mode === 'double_sir' && state.lastTrick.awardedTo === null
                      ? `${state.players[state.lastTrick.winner]?.name ?? 'Player'} takes trick → pile (${state.pendingPileCount})`
                      : state.mode === 'double_sir'
                        ? `${state.players[state.lastTrick.winner]?.name ?? 'Player'} swept ${state.lastTrick.awardedCount} trick${state.lastTrick.awardedCount === 1 ? '' : 's'}!`
                        : `${state.players[state.lastTrick.winner]?.name ?? 'Player'} wins the trick`}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* South (Player's own seat + interactive hand) */}
          <div
            className={`seat seat--south ${isMyTurn ? 'seat--active' : ''} ${trickWinnerSeat === baseSeat ? 'seat--winner' : ''}`}
          >
            <div className="south-header">
              {recentEmotes.get(baseSeat) && (
                <div className="emote-bubble emote-bubble--south">{recentEmotes.get(baseSeat)}</div>
              )}
              <div className={`player-badge player-badge--south team-accent--${myTeam === 0 ? 'a' : 'b'}`}>
                <span className="player-badge__name">
                  {state.players[baseSeat]?.name ?? 'You'} <span className="badge badge--me">You</span>
                </span>
                {state.dealerSeat === baseSeat && (
                  <span className="role-chip" title="Dealer">D</span>
                )}
                {state.trumpCallerSeat === baseSeat && (
                  <span className="role-chip role-chip--trump" title="Trump Selector">★</span>
                )}
                <span className="player-badge__sub">Team {myTeam === 0 ? 'A' : 'B'}</span>
                {isMyTurn && (
                  <span className="your-turn-pill">
                    {iAmChoosingTrump ? 'Pick Trump' : 'Your Turn'}
                    {secondsLeft !== null ? ` · ${secondsLeft}s` : ''}
                  </span>
                )}
                {!isMyTurn && state.phase === 'playing' && activeTurnName && (
                  <span className="turn-wait-pill">Waiting: {activeTurnName}</span>
                )}
              </div>

              <div className="quick-emotes" aria-label="Send quick emote">
                {QUICK_EMOTES.map((emote) => (
                  <button
                    key={emote}
                    type="button"
                    className="emote-btn"
                    onClick={() => onSendChat(emote, 'emote')}
                    title={`Send ${emote}`}
                  >
                    {emote}
                  </button>
                ))}
              </div>
            </div>

            {error && <div className="table-error" role="alert">{error}</div>}

            <div className="player-hand" role="group" aria-label="Your cards">
              {state.hand.map((card, index) => {
                const isPlayable = state.phase === 'playing' && isMyTurn && legalSet.has(card.id)
                const isDimmed = state.phase === 'playing' && isMyTurn && !legalSet.has(card.id)
                const total = state.hand.length
                const mid = (total - 1) / 2
                const angle = total > 1 ? ((index - mid) / Math.max(mid, 1)) * 6 : 0
                const lift = Math.abs(index - mid) * 1.4

                return (
                  <div
                    key={card.id}
                    className="hand-card-wrap"
                    style={{
                      transform: `rotate(${angle}deg) translateY(${lift}px)`,
                      zIndex: index + 1,
                    }}
                  >
                    <CardView
                      card={card}
                      size="lg"
                      playable={isPlayable}
                      dimmed={isDimmed}
                      isTrump={state.trumpSuit === card.suit}
                      onClick={() => onPlayCard(card.id)}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Collapsible Chat Drawer */}
        {chatOpen && (
          <aside className="chat-drawer" aria-label="Table chat">
            <div className="chat-drawer__header">
              <span>Table Chat</span>
              <button
                type="button"
                className="icon-close"
                onClick={toggleChat}
                aria-label="Close chat"
              >
                ×
              </button>
            </div>
            <div className="chat-messages">
              {state.messages.map((msg) => (
                <div key={msg.id} className={`chat-msg chat-msg--${msg.kind}`}>
                  {msg.kind !== 'system' && (
                    <span className="chat-msg__sender">{msg.senderName}: </span>
                  )}
                  <span className="chat-msg__text">{msg.text}</span>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
            <form className="chat-form" onSubmit={handleChatSubmit}>
              <input
                type="text"
                className="text-input"
                maxLength={180}
                placeholder="Say something…"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
              />
              <button type="submit" className="btn btn--gold btn--sm">
                Send
              </button>
            </form>
          </aside>
        )}
      </main>

      {(state.phase === 'round_end' || state.phase === 'match_end') && (
        <RoundModal
          state={state}
          onNextRound={onNextRound}
          onRematch={onRematch}
          onLeave={onLeave}
        />
      )}
    </div>
  )
}
