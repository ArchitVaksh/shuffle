import { useState } from 'react'
import type { ClientGameState, SeatIndex } from '@shared/index.js'
import { TABLE_THEMES, type TableThemeId } from '../themes.ts'
import { CheckIcon, CopyIcon } from './Icons.tsx'

const GAME_PRESETS = [1, 3, 5, 7]

interface HomeLobbyProps {
  initialName: string
  initialRoomCode: string
  connected: boolean
  error: string | null
  busy: boolean
  theme: TableThemeId
  onChangeTheme: (theme: TableThemeId) => void
  onBackToHub?: () => void
  onCreateRoom: (params: {
    name: string
    totalGames: number
    fillWithBots: boolean
  }) => void
  onJoinRoom: (params: { name: string; roomCode: string }) => void
}

export function HomeLobby({
  initialName,
  initialRoomCode,
  connected,
  error,
  busy,
  theme,
  onChangeTheme,
  onBackToHub,
  onCreateRoom,
  onJoinRoom,
}: HomeLobbyProps) {
  const [name, setName] = useState(initialName || '')
  const [roomCode, setRoomCode] = useState(initialRoomCode || '')
  const [totalGames, setTotalGames] = useState(3)

  const trimmedName = name.trim() || 'Player'
  const cleanCode = roomCode.trim().toUpperCase()

  const adjustGames = (delta: number) => {
    setTotalGames((prev) => Math.min(15, Math.max(1, prev + delta)))
  }

  return (
    <div className="lobby-shell">
      {onBackToHub && (
        <div className="lobby-back-row">
          <button type="button" className="btn btn--ghost btn--sm" onClick={onBackToHub}>
            ← Back to Shuffle
          </button>
        </div>
      )}
      <header className="lobby-hero">
        <div className="suit-ribbon" aria-hidden="true">
          <span>♠</span>
          <span className="red">♥</span>
          <span>♣</span>
          <span className="red">♦</span>
        </div>
        <h1 className="brand-wordmark">Shuffle</h1>
        <p className="lobby-subtitle">
          <span className="game-chip">Court Piece</span>
          <span>Four players · Two partnerships</span>
        </p>
      </header>

      <div className="lobby-card">
        <div className="lobby-top-row">
          <div className="field-group field-group--grow">
            <label htmlFor="player-name" className="field-label">
              Your Name
            </label>
            <input
              id="player-name"
              type="text"
              className="text-input"
              maxLength={18}
              placeholder="Enter display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="field-group">
            <span className="field-label">Table Theme</span>
            <div className="theme-swatches" role="radiogroup" aria-label="Table theme">
              {TABLE_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={theme === t.id}
                  className={`swatch-btn ${theme === t.id ? 'swatch-btn--active' : ''}`}
                  style={{ '--swatch-color': t.swatch } as React.CSSProperties}
                  onClick={() => onChangeTheme(t.id)}
                  title={t.name}
                  aria-label={t.name}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="lobby-split">
          <section className="lobby-panel">
            <div className="field-group">
              <span className="field-label">Games in Series</span>
              <div className="games-picker">
                <div className="segmented segmented--4">
                  {GAME_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={totalGames === n ? 'seg-btn active' : 'seg-btn'}
                      onClick={() => setTotalGames(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="stepper">
                  <button
                    type="button"
                    className="stepper-btn"
                    onClick={() => adjustGames(-1)}
                    disabled={totalGames <= 1}
                    aria-label="Decrease games"
                  >
                    −
                  </button>
                  <span className="stepper-val">{totalGames}</span>
                  <button
                    type="button"
                    className="stepper-btn"
                    onClick={() => adjustGames(1)}
                    disabled={totalGames >= 15}
                    aria-label="Increase games"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="btn-stack">
              <button
                type="button"
                className="btn btn--primary"
                disabled={!connected || busy}
                onClick={() =>
                  onCreateRoom({ name: trimmedName, totalGames, fillWithBots: true })
                }
              >
                Play Solo Table
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={!connected || busy}
                onClick={() =>
                  onCreateRoom({ name: trimmedName, totalGames, fillWithBots: false })
                }
              >
                Create Private Room
              </button>
            </div>
          </section>

          <div className="lobby-divider" aria-hidden="true" />

          <section className="lobby-panel">
            <div className="field-group">
              <label htmlFor="room-code" className="field-label">
                Join with Code
              </label>
              <input
                id="room-code"
                type="text"
                className="text-input text-input--code"
                maxLength={6}
                placeholder="ABCDE"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && cleanCode.length >= 4 && connected && !busy) {
                    onJoinRoom({ name: trimmedName, roomCode: cleanCode })
                  }
                }}
              />
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--full"
              disabled={!connected || busy || cleanCode.length < 4}
              onClick={() => onJoinRoom({ name: trimmedName, roomCode: cleanCode })}
            >
              Join Table
            </button>

            <div className="conn-line">
              <span className={`conn-dot ${connected ? 'conn-dot--on' : ''}`} />
              {connected ? 'Connected' : 'Connecting…'}
            </div>
          </section>
        </div>

        {error && <div className="error-banner" role="alert">{error}</div>}
      </div>
    </div>
  )
}

interface RoomLoungeProps {
  state: ClientGameState
  error: string | null
  onAddBot: (seat?: SeatIndex) => void
  onRemoveBot: (seat: SeatIndex) => void
  onFillBots: () => void
  onSwapSeat: (seat: SeatIndex) => void
  onUpdateSettings: (payload: { totalGames?: number }) => void
  onStartGame: () => void
  onLeaveRoom: () => void
}

export function RoomLounge({
  state,
  error,
  onAddBot,
  onRemoveBot,
  onFillBots,
  onSwapSeat,
  onUpdateSettings,
  onStartGame,
  onLeaveRoom,
}: RoomLoungeProps) {
  const [copied, setCopied] = useState(false)
  const isHost = state.mySeat !== null && state.mySeat === state.hostSeat
  const occupiedCount = state.players.filter(Boolean).length
  const canStart = isHost && occupiedCount === 4

  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const teamConfig: { label: 'A' | 'B'; seats: [SeatIndex, SeatIndex]; note: string }[] = [
    { label: 'A', seats: [0, 2], note: 'Opposite seats' },
    { label: 'B', seats: [1, 3], note: 'Opposite seats' },
  ]

  return (
    <div className="lobby-shell">
      <div className="lobby-card lounge-card">
        <div className="lounge-header">
          <div>
            <span className="eyebrow">Private Table · Court Piece</span>
            <h1 className="lounge-code">{state.roomCode}</h1>
          </div>
          <div className="lounge-actions-top">
            <button type="button" className="btn btn--secondary btn--sm icon-text-btn" onClick={handleCopy}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? 'Copied' : 'Invite'}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onLeaveRoom}>
              Leave
            </button>
          </div>
        </div>

        <div className="teams-grid">
          {teamConfig.map(({ label, seats, note }) => {
            const rosterNames = seats
              .map((s) => state.players[s]?.name)
              .filter(Boolean)
              .join(' & ')
            return (
              <div key={label} className={`team-box team-box--${label.toLowerCase()}`}>
                <div className="team-box__header">
                  <span className="team-box__title">
                    <span className={`team-swatch team-swatch--${label.toLowerCase()}`} />
                    Team {label}
                  </span>
                  <span className="team-box__roster">{rosterNames || note}</span>
                </div>
                {seats.map((seat) => {
                  const player = state.players[seat]
                  const isMe = state.mySeat === seat
                  return (
                    <div
                      key={seat}
                      className={`seat-slot ${isMe ? 'seat-slot--me' : ''} ${player ? '' : 'seat-slot--empty'}`}
                    >
                      <div className="seat-slot__info">
                        {player ? (
                          <span className="seat-name">
                            {player.name}
                            {isMe && <span className="badge badge--me">You</span>}
                            {player.isBot && <span className="badge badge--bot">Bot</span>}
                            {player.isHost && <span className="badge badge--host">Host</span>}
                          </span>
                        ) : (
                          <span className="seat-empty-label">Open seat</span>
                        )}
                      </div>
                      <div className="seat-slot__btns">
                        {!player && (
                          <>
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => onSwapSeat(seat)}
                            >
                              Sit
                            </button>
                            {isHost && (
                              <button
                                type="button"
                                className="mini-btn mini-btn--accent"
                                onClick={() => onAddBot(seat)}
                              >
                                + Bot
                              </button>
                            )}
                          </>
                        )}
                        {player?.isBot && (
                          <>
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => onSwapSeat(seat)}
                            >
                              Sit
                            </button>
                            {isHost && (
                              <button
                                type="button"
                                className="mini-btn mini-btn--danger"
                                onClick={() => onRemoveBot(seat)}
                              >
                                ×
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>

        <div className="lounge-settings">
          <div className="setting-item">
            <span className="field-label">Games in Series</span>
            <div className="stepper stepper--wide">
              <button
                type="button"
                className="stepper-btn"
                disabled={!isHost || state.totalGames <= 1}
                onClick={() => onUpdateSettings({ totalGames: state.totalGames - 1 })}
                aria-label="Decrease games"
              >
                −
              </button>
              <span className="stepper-val">{state.totalGames}</span>
              <button
                type="button"
                className="stepper-btn"
                disabled={!isHost || state.totalGames >= 15}
                onClick={() => onUpdateSettings({ totalGames: state.totalGames + 1 })}
                aria-label="Increase games"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {error && <div className="error-banner" role="alert">{error}</div>}

        <div className="lounge-footer">
          {isHost ? (
            <>
              {occupiedCount < 4 && (
                <button type="button" className="btn btn--secondary" onClick={onFillBots}>
                  Fill Empty ({4 - occupiedCount})
                </button>
              )}
              <button
                type="button"
                className="btn btn--primary"
                disabled={!canStart}
                onClick={onStartGame}
              >
                {canStart ? 'Deal Cards' : `Need ${4 - occupiedCount} more`}
              </button>
            </>
          ) : (
            <p className="waiting-note">Waiting for host…</p>
          )}
        </div>
      </div>
    </div>
  )
}
