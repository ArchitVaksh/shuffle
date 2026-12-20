import { useEffect, useMemo, useRef, useState } from 'react'
import {
  SUITS,
  SUIT_COLORS,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  getTeam,
} from '@shared/index.js'
import type { ClientGameState, SeatIndex, Suit } from '@shared/index.js'
import {
  isSoundMuted,
  playSelectTrump,
  playThrowCard,
  playWinGame,
  playWinHand,
  setSoundMuted,
} from '../audio.ts'
import { TABLE_THEMES, type TableThemeId } from '../themes.ts'
import { CardBack, CardView } from './CardView.tsx'
import { DealingLayer } from './DealingLayer.tsx'
import {
  ChatIcon,
  CheckIcon,
  CopyIcon,
  LeaveIcon,
  SmileIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.tsx'
import { RoundModal } from './RoundModal.tsx'

type RelativePos = 'south' | 'west' | 'north' | 'east'
const RELATIVE_POSITIONS: RelativePos[] = ['south', 'west', 'north', 'east']
const QUICK_EMOTES = ['👏', '🔥', '😅', '🤔', '🎉', '👑']

interface GameTableProps {
  state: ClientGameState
  error: string | null
  theme: TableThemeId
  onChangeTheme: (theme: TableThemeId) => void
  onSelectTrump: (suit: Suit) => void
  onPlayCard: (cardId: string) => void
  onNextGame: () => void
  onRematch: () => void
  onLeave: () => void
  onSendChat: (text: string, kind: 'chat' | 'emote') => void
}

export function GameTable({
  state,
  error,
  theme,
  onChangeTheme,
  onSelectTrump,
  onPlayCard,
  onNextGame,
  onRematch,
  onLeave,
  onSendChat,
}: GameTableProps) {
  const [chatOpen, setChatOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState(false)
  const [chatText, setChatText] = useState('')
  const [copied, setCopied] = useState(false)
  const [muted, setMuted] = useState(() => isSoundMuted())
  const [now, setNow] = useState(() => Date.now())
  const [lastSeenMsgCount, setLastSeenMsgCount] = useState(state.messages.length)
  const [sweeping, setSweeping] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  const prevCardCountRef = useRef(state.currentHand.length)
  const prevPhaseRef = useRef(state.phase)
  const prevTrumpRef = useRef<Suit | null>(state.trumpSuit)
  const sweepTimerRef = useRef<number | null>(null)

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
    const prevCount = prevCardCountRef.current
    const curCount = state.currentHand.length
    if (curCount > prevCount && (state.phase === 'playing' || state.phase === 'hand_end')) {
      playThrowCard()
    }
    prevCardCountRef.current = curCount
  }, [state.currentHand.length, state.phase])

  useEffect(() => {
    if (state.trumpSuit && state.trumpSuit !== prevTrumpRef.current) {
      playSelectTrump()
    }
    prevTrumpRef.current = state.trumpSuit
  }, [state.trumpSuit])

  useEffect(() => {
    const prevPhase = prevPhaseRef.current
    prevPhaseRef.current = state.phase

    if (sweepTimerRef.current) {
      window.clearTimeout(sweepTimerRef.current)
      sweepTimerRef.current = null
    }

    if (state.phase === 'hand_end' && prevPhase !== 'hand_end') {
      const winnerTeam = state.lastHand?.winningTeam ?? 0
      playWinHand(winnerTeam === myTeam)
      sweepTimerRef.current = window.setTimeout(() => {
        setSweeping(true)
      }, 680)
      return () => {
        if (sweepTimerRef.current) {
          window.clearTimeout(sweepTimerRef.current)
          sweepTimerRef.current = null
        }
      }
    }

    if (
      (state.phase === 'game_end' && prevPhase !== 'game_end') ||
      (state.phase === 'match_end' && prevPhase !== 'match_end')
    ) {
      const won =
        state.phase === 'match_end'
          ? state.matchWinnerTeam === myTeam
          : state.gameSummary?.winnerTeam === myTeam
      playWinGame(won)
    }

    if (state.phase !== 'hand_end') {
      const id = window.setTimeout(() => setSweeping(false), 0)
      return () => window.clearTimeout(id)
    }
  }, [state.phase, state.lastHand, state.gameSummary, state.matchWinnerTeam, myTeam])

  useEffect(() => {
    if (chatOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [chatOpen, state.messages.length])

  const toggleChat = () => {
    setChatOpen((prev) => {
      setLastSeenMsgCount(state.messages.length)
      return !prev
    })
  }

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev
      setSoundMuted(next)
      return next
    })
  }

  const cycleTheme = () => {
    const idx = TABLE_THEMES.findIndex((t) => t.id === theme)
    const next = TABLE_THEMES[(idx + 1) % TABLE_THEMES.length]
    onChangeTheme(next.id)
  }

  const secondsLeft = state.turnDeadline
    ? Math.max(0, Math.ceil((state.turnDeadline - now) / 1000))
    : null

  const unreadCount = chatOpen ? 0 : Math.max(0, state.messages.length - lastSeenMsgCount)
  const legalSet = useMemo(() => new Set(state.legalCardIds), [state.legalCardIds])

  const isDealing =
    state.phase === 'dealing_initial' ||
    state.phase === 'dealing_second' ||
    state.phase === 'dealing_third'
  const isMyTurn = state.mySeat !== null && state.currentTurnSeat === state.mySeat
  const isSelectingTrump = state.phase === 'selecting_trump'
  const iAmChoosingTrump = isSelectingTrump && state.mySeat === state.trumpCallerSeat
  const handWinnerSeat = state.phase === 'hand_end' ? (state.lastHand?.winner ?? null) : null
  const handWinnerPos = handWinnerSeat !== null ? posForSeat(handWinnerSeat) : null

  const activeTurnName =
    state.currentTurnSeat !== null ? (state.players[state.currentTurnSeat]?.name ?? '') : ''

  const teamMembers = (team: 0 | 1) =>
    [state.players[team]?.name ?? '—', state.players[team + 2]?.name ?? '—'].join(' · ')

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

  const recentEmotes = useMemo(() => {
    const map = new Map<SeatIndex, string>()
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const m = state.messages[i]
      if (m.kind === 'emote' && m.seat !== null && now - m.timestamp < 4500 && !map.has(m.seat)) {
        map.set(m.seat, m.text)
      }
    }
    return map
  }, [state.messages, now])

  const displayedHand = state.phase === 'dealing_initial' ? [] : state.hand
  const currentThemeObj = TABLE_THEMES.find((t) => t.id === theme) ?? TABLE_THEMES[0]

  const renderTeamScore = (team: 0 | 1) => {
    const hands = state.handsWon[team]
    const games = state.gamesWon[team]
    return (
      <div className={`team-score ${team === myTeam ? 'team-score--mine' : ''}`}>
        <div className="team-score__head">
          <span className={`team-swatch team-swatch--${team === 0 ? 'a' : 'b'}`} />
          <span className="team-score__label">Team {team === 0 ? 'A' : 'B'}</span>
          <span className="team-score__names">{teamMembers(team)}</span>
        </div>
        <div className="team-score__metrics">
          <span><strong>{hands}</strong>h</span>
          <span className="dot">·</span>
          <span><strong>{games}</strong>g</span>
        </div>
      </div>
    )
  }

  return (
    <div className="game-layout">
      {/* Compact luxury matte top bar */}
      <header className="topbar">
        <div className="topbar__left">
          <span className="topbar-brand">Shuffle</span>
          <button
            type="button"
            className="topbar-code"
            onClick={handleCopyInvite}
            title="Copy invite link"
          >
            <span className="room-pill">{state.roomCode}</span>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          <span className="topbar-meta">
            G{state.gameNumber}/{state.totalGames}
          </span>
        </div>

        <div className="scoreboard">
          {renderTeamScore(0)}

          <div
            className={`trump-pill ${state.trumpSuit ? `trump-pill--${SUIT_COLORS[state.trumpSuit]}` : ''}`}
            aria-label={
              state.trumpSuit
                ? `Trump suit is ${SUIT_NAMES[state.trumpSuit]}`
                : 'Trump suit not yet chosen'
            }
          >
            <span className="trump-pill__eyebrow">Trump</span>
            {state.trumpSuit ? (
              <span className="trump-pill__value">
                <span className="trump-pill__symbol">{SUIT_SYMBOLS[state.trumpSuit]}</span>
                <span className="trump-pill__name">{SUIT_NAMES[state.trumpSuit]}</span>
              </span>
            ) : (
              <span className="trump-pill__value trump-pill__value--pending">—</span>
            )}
          </div>

          {renderTeamScore(1)}
        </div>

        <div className="topbar__right">
          <button
            type="button"
            className="icon-btn theme-cycle-btn"
            onClick={cycleTheme}
            title={`Theme: ${currentThemeObj.name}`}
            aria-label={`Switch theme (current: ${currentThemeObj.name})`}
          >
            <span
              className="theme-dot"
              style={{ backgroundColor: currentThemeObj.swatch }}
            />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={toggleMute}
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? <VolumeOffIcon /> : <VolumeOnIcon />}
          </button>
          <button
            type="button"
            className={`icon-btn ${reactOpen ? 'icon-btn--active' : ''}`}
            onClick={() => setReactOpen((prev) => !prev)}
            title="Quick reaction"
            aria-label="Quick reaction"
          >
            <SmileIcon />
          </button>
          <button
            type="button"
            className="icon-btn chat-toggle"
            onClick={toggleChat}
            title="Chat"
            aria-label="Toggle chat"
          >
            <ChatIcon />
            {unreadCount > 0 && <span className="unread-dot">{unreadCount}</span>}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onLeave}
            title="Leave table"
            aria-label="Leave table"
          >
            <LeaveIcon />
          </button>
        </div>
      </header>

      {/* Full-screen matte felt table */}
      <main className="table-arena">
        <div className="felt-table">
          <div className="felt-inner-ring" aria-hidden="true" />

          <div className="table-meta">
            <span>Hand {state.handNumber}/13</span>
          </div>

          {/* North, West, East seats */}
          {(['north', 'west', 'east'] as const).map((pos) => {
            const seat = seatForPos(pos)
            const player = state.players[seat]
            const rawCount = state.handCounts[seat]
            const visibleCount = state.phase === 'dealing_initial' ? 0 : rawCount
            const isTurn = state.currentTurnSeat === seat
            const isCaller = state.trumpCallerSeat === seat
            const isWinner = handWinnerSeat === seat
            const team = getTeam(seat)
            const emote = recentEmotes.get(seat)
            const fanCount = Math.min(visibleCount, pos === 'north' ? 13 : 8)

            return (
              <div
                key={pos}
                className={`seat seat--${pos} ${isTurn ? 'seat--active' : ''} ${isWinner ? 'seat--winner' : ''}`}
              >
                {emote && (
                  <div className={`emote-bubble emote-bubble--${pos}`} key={`${pos}-${emote}`}>
                    <span>{emote}</span>
                  </div>
                )}
                <div className="player-badge">
                  <span className={`team-swatch team-swatch--${team === 0 ? 'a' : 'b'}`} />
                  <span className="player-badge__name">
                    {player?.name ?? '—'}
                    {isCaller && (
                      <span className="caller-dot" title="Trump caller">
                        ★
                      </span>
                    )}
                  </span>
                  {!player?.isBot && !player?.connected && (
                    <span className="offline-tag">Offline</span>
                  )}
                  {isTurn && secondsLeft !== null && (
                    <span className={`turn-timer ${secondsLeft <= 8 ? 'turn-timer--low' : ''}`}>
                      {secondsLeft}s
                    </span>
                  )}
                </div>

                {visibleCount > 0 && (
                  <div className={`opponent-hand opponent-hand--${pos}`}>
                    {Array.from({ length: fanCount }).map((_, idx) => (
                      <CardBack key={idx} size="xs" className="opp-card" />
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {/* Center zone */}
          <div className="center-zone">
            {isDealing && state.dealBatch ? (
              <DealingLayer batch={state.dealBatch} baseSeat={baseSeat} />
            ) : isSelectingTrump ? (
              iAmChoosingTrump ? (
                <div className="trump-picker">
                  <span className="trump-picker__eyebrow">Select Trump Suit</span>
                  <h2 className="trump-picker__title">Choose for this game</h2>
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
                  <p>{state.players[state.trumpCallerSeat]?.name ?? 'Player'} is choosing trump…</p>
                </div>
              )
            ) : (
              <div
                className={`hand-area ${sweeping && handWinnerPos ? `hand-area--sweep-${handWinnerPos}` : ''}`}
              >
                {state.phase === 'hand_end' && !sweeping && (
                  <div className="win-burst" aria-hidden="true" />
                )}

                {state.currentHand.length === 0 && state.phase === 'playing' && (
                  <div className="hand-placeholder">
                    {isMyTurn ? 'Your lead' : `${activeTurnName} to lead`}
                  </div>
                )}

                {state.currentHand.map((play) => {
                  const pos = posForSeat(play.seat)
                  const isWinningCard = handWinnerSeat === play.seat
                  return (
                    <div key={play.card.id} className={`hand-slot hand-slot--${pos}`}>
                      <CardView
                        card={play.card}
                        size="md"
                        isTrump={state.trumpSuit === play.card.suit}
                        isWinner={isWinningCard && !sweeping}
                        className={`throw-from-${pos}`}
                      />
                    </div>
                  )
                })}

                {state.phase === 'hand_end' && state.lastHand && !sweeping && (
                  <div className="hand-toast">
                    {state.players[state.lastHand.winner]?.name ?? 'Player'} wins hand
                  </div>
                )}
              </div>
            )}
          </div>

          {/* South (You + your hand) */}
          <div
            className={`seat seat--south ${isMyTurn ? 'seat--active' : ''} ${handWinnerSeat === baseSeat ? 'seat--winner' : ''}`}
          >
            <div className="south-header">
              <div className="player-badge player-badge--south">
                {recentEmotes.get(baseSeat) && (
                  <div
                    className="emote-bubble emote-bubble--south"
                    key={`south-${recentEmotes.get(baseSeat)}`}
                  >
                    <span>{recentEmotes.get(baseSeat)}</span>
                  </div>
                )}
                <span className={`team-swatch team-swatch--${myTeam === 0 ? 'a' : 'b'}`} />
                <span className="player-badge__name">
                  {state.players[baseSeat]?.name ?? 'You'}
                  {state.trumpCallerSeat === baseSeat && (
                    <span className="caller-dot" title="Trump caller">
                      ★
                    </span>
                  )}
                </span>
                <span className="team-tag-inline">Team {myTeam === 0 ? 'A' : 'B'}</span>
                {isMyTurn && (
                  <span className="your-turn-pill">
                    {iAmChoosingTrump ? 'Choose trump' : 'Your turn'}
                    {secondsLeft !== null ? ` · ${secondsLeft}s` : ''}
                  </span>
                )}
              </div>
            </div>

            {error && <div className="table-error" role="alert">{error}</div>}

            <div
              className="player-hand"
              style={{ '--hand-count': displayedHand.length } as React.CSSProperties}
              role="group"
              aria-label="Your cards"
            >
              {displayedHand.map((card, index) => {
                const isPlayable = state.phase === 'playing' && isMyTurn && legalSet.has(card.id)
                const isDimmed = state.phase === 'playing' && isMyTurn && !legalSet.has(card.id)
                const total = displayedHand.length
                const mid = (total - 1) / 2
                const angle = total > 1 ? ((index - mid) / Math.max(mid, 1)) * 4 : 0
                const lift = Math.abs(index - mid) * 0.9

                return (
                  <div
                    key={card.id}
                    className="hand-card-wrap hand-card-arrive"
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

        {/* Compact Reaction Popover */}
        {reactOpen && (
          <div className="react-popover" role="menu" aria-label="Quick reactions">
            {QUICK_EMOTES.map((emote) => (
              <button
                key={emote}
                type="button"
                className="emote-btn"
                onClick={() => {
                  onSendChat(emote, 'emote')
                  setReactOpen(false)
                }}
              >
                {emote}
              </button>
            ))}
          </div>
        )}

        {/* Chat Drawer */}
        {chatOpen && (
          <aside className="chat-drawer" aria-label="Chat and reactions">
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
            <div className="drawer-emotes" aria-label="Quick reactions">
              {QUICK_EMOTES.map((emote) => (
                <button
                  key={emote}
                  type="button"
                  className="emote-btn"
                  onClick={() => onSendChat(emote, 'emote')}
                >
                  {emote}
                </button>
              ))}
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
                placeholder="Message…"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
              />
              <button type="submit" className="btn btn--primary btn--sm">
                Send
              </button>
            </form>
          </aside>
        )}
      </main>

      {(state.phase === 'game_end' || state.phase === 'match_end') && (
        <RoundModal
          state={state}
          onNextGame={onNextGame}
          onRematch={onRematch}
          onLeave={onLeave}
        />
      )}
    </div>
  )
}
