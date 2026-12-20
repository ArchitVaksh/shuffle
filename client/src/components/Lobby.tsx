import { useState } from 'react'
import type { ClientGameState, GameMode, SeatIndex } from '@shared/index.js'

interface HomeLobbyProps {
  initialName: string
  initialRoomCode: string
  connected: boolean
  error: string | null
  busy: boolean
  onCreateRoom: (params: {
    name: string
    mode: GameMode
    targetRounds: number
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
  onCreateRoom,
  onJoinRoom,
}: HomeLobbyProps) {
  const [name, setName] = useState(initialName || '')
  const [roomCode, setRoomCode] = useState(initialRoomCode || '')
  const [mode, setMode] = useState<GameMode>('single_sir')
  const [targetRounds, setTargetRounds] = useState(3)

  const trimmedName = name.trim() || 'Player'
  const cleanCode = roomCode.trim().toUpperCase()

  return (
    <div className="lobby-shell">
      <div className="lobby-hero">
        <div className="suit-ribbon" aria-hidden="true">
          <span>♠</span>
          <span className="red">♥</span>
          <span>♣</span>
          <span className="red">♦</span>
        </div>
        <h1 className="lobby-title">Court Piece</h1>
        <p className="lobby-subtitle">
          Classic 4-player partnership trick-taking — play online with friends or smart bots.
        </p>
        <div className={`conn-pill ${connected ? 'conn-pill--online' : 'conn-pill--offline'}`}>
          <span className="conn-dot" />
          {connected ? 'Server connected' : 'Connecting to server…'}
        </div>
      </div>

      <div className="lobby-card">
        <div className="field-group">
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

        <div className="lobby-split">
          <section className="lobby-panel">
            <h2 className="panel-heading">Start a Table</h2>

            <div className="field-group">
              <span className="field-label">Game Mode</span>
              <div className="segmented">
                <button
                  type="button"
                  className={mode === 'single_sir' ? 'seg-btn active' : 'seg-btn'}
                  onClick={() => setMode('single_sir')}
                >
                  Single Sir
                </button>
                <button
                  type="button"
                  className={mode === 'double_sir' ? 'seg-btn active' : 'seg-btn'}
                  onClick={() => setMode('double_sir')}
                >
                  Double Sir
                </button>
              </div>
              <p className="field-hint">
                {mode === 'single_sir'
                  ? 'Every trick counts immediately. First team to 7 tricks wins the deal.'
                  : 'Win 2 consecutive tricks to sweep the pile! A 13–0 sweep scores 2 points.'}
              </p>
            </div>

            <div className="field-group">
              <span className="field-label">Match Goal</span>
              <div className="segmented segmented--3">
                {[3, 5, 7].map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    className={targetRounds === goal ? 'seg-btn active' : 'seg-btn'}
                    onClick={() => setTargetRounds(goal)}
                  >
                    First to {goal}
                  </button>
                ))}
              </div>
            </div>

            <div className="btn-stack">
              <button
                type="button"
                className="btn btn--primary"
                disabled={!connected || busy}
                onClick={() =>
                  onCreateRoom({ name: trimmedName, mode, targetRounds, fillWithBots: false })
                }
              >
                Create Multiplayer Room
              </button>
              <button
                type="button"
                className="btn btn--gold"
                disabled={!connected || busy}
                onClick={() =>
                  onCreateRoom({ name: trimmedName, mode, targetRounds, fillWithBots: true })
                }
              >
                Quick Play vs Bots
              </button>
            </div>
          </section>

          <div className="lobby-divider" aria-hidden="true">
            <span>OR</span>
          </div>

          <section className="lobby-panel">
            <h2 className="panel-heading">Join a Table</h2>
            <p className="field-hint">
              Paste a 5-character room code from your friend to take a seat at their table.
            </p>
            <div className="field-group">
              <label htmlFor="room-code" className="field-label">
                Room Code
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
              className="btn btn--secondary"
              disabled={!connected || busy || cleanCode.length < 4}
              onClick={() => onJoinRoom({ name: trimmedName, roomCode: cleanCode })}
            >
              Join Room
            </button>

            <div className="mini-rules">
              <h3>Quick Rules</h3>
              <ul>
                <li>4 players in 2 teams: seats sit opposite their partner.</li>
                <li>Deal 5 cards first; the eldest hand chooses Trump (Rang).</li>
                <li>Deal the remaining 8 cards, then play 13 tricks following suit.</li>
                <li>Win 7+ tricks to win the deal. A 13–0 Court earns 2 match points!</li>
              </ul>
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
  onUpdateSettings: (payload: { mode?: GameMode; targetRounds?: number }) => void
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

  // Relative seat labels: Seat 0 & 2 = Team A, Seat 1 & 3 = Team B
  const seatRows: { seat: SeatIndex; team: 'A' | 'B' }[] = [
    { seat: 0, team: 'A' },
    { seat: 2, team: 'A' },
    { seat: 1, team: 'B' },
    { seat: 3, team: 'B' },
  ]

  return (
    <div className="lobby-shell">
      <div className="lobby-card lounge-card">
        <div className="lounge-header">
          <div>
            <span className="eyebrow">Waiting Room</span>
            <h1 className="lounge-code">Table {state.roomCode}</h1>
          </div>
          <div className="lounge-actions-top">
            <button type="button" className="btn btn--secondary btn--sm" onClick={handleCopy}>
              {copied ? 'Link Copied!' : 'Copy Invite Link'}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onLeaveRoom}>
              Leave
            </button>
          </div>
        </div>

        <div className="teams-grid">
          {(['A', 'B'] as const).map((teamLabel) => {
            const teamSeats = seatRows.filter((r) => r.team === teamLabel)
            return (
              <div key={teamLabel} className={`team-box team-box--${teamLabel.toLowerCase()}`}>
                <div className="team-box__header">
                  <span>Team {teamLabel}</span>
                  <span className="team-tag">Partners</span>
                </div>
                {teamSeats.map(({ seat }) => {
                  const player = state.players[seat]
                  const isMe = state.mySeat === seat
                  return (
                    <div
                      key={seat}
                      className={`seat-slot ${isMe ? 'seat-slot--me' : ''} ${player ? '' : 'seat-slot--empty'}`}
                    >
                      <div className="seat-slot__info">
                        <span className="seat-num">Seat {seat + 1}</span>
                        {player ? (
                          <div className="seat-player">
                            <span className="seat-name">
                              {player.name}
                              {isMe && <span className="badge badge--me">You</span>}
                              {player.isHost && <span className="badge badge--host">Host</span>}
                              {!player.isBot && !player.connected && (
                                <span className="badge badge--offline">Offline</span>
                              )}
                            </span>
                          </div>
                        ) : (
                          <span className="seat-empty-label">Empty seat</span>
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
                              Sit Here
                            </button>
                            {isHost && (
                              <button
                                type="button"
                                className="mini-btn mini-btn--gold"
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
                              Take Seat
                            </button>
                            {isHost && (
                              <button
                                type="button"
                                className="mini-btn mini-btn--danger"
                                onClick={() => onRemoveBot(seat)}
                              >
                                Remove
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
            <span className="field-label">Mode</span>
            <div className="segmented">
              <button
                type="button"
                disabled={!isHost}
                className={state.mode === 'single_sir' ? 'seg-btn active' : 'seg-btn'}
                onClick={() => onUpdateSettings({ mode: 'single_sir' })}
              >
                Single Sir
              </button>
              <button
                type="button"
                disabled={!isHost}
                className={state.mode === 'double_sir' ? 'seg-btn active' : 'seg-btn'}
                onClick={() => onUpdateSettings({ mode: 'double_sir' })}
              >
                Double Sir
              </button>
            </div>
          </div>

          <div className="setting-item">
            <span className="field-label">First To</span>
            <div className="segmented segmented--3">
              {[3, 5, 7].map((goal) => (
                <button
                  key={goal}
                  type="button"
                  disabled={!isHost}
                  className={state.targetRounds === goal ? 'seg-btn active' : 'seg-btn'}
                  onClick={() => onUpdateSettings({ targetRounds: goal })}
                >
                  {goal} pts
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <div className="error-banner" role="alert">{error}</div>}

        <div className="lounge-footer">
          {isHost ? (
            <>
              {occupiedCount < 4 && (
                <button type="button" className="btn btn--secondary" onClick={onFillBots}>
                  Fill Empty Seats with Bots ({4 - occupiedCount})
                </button>
              )}
              <button
                type="button"
                className="btn btn--gold"
                disabled={!canStart}
                onClick={onStartGame}
              >
                {canStart ? 'Deal & Start Match' : `Waiting for ${4 - occupiedCount} more…`}
              </button>
            </>
          ) : (
            <p className="waiting-note">Waiting for the host to start the game…</p>
          )}
        </div>
      </div>
    </div>
  )
}
