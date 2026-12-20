import { SUIT_COLORS, SUIT_NAMES, SUIT_SYMBOLS, getTeam } from '@shared/index.js'
import type { ClientGameState } from '@shared/index.js'

interface RoundModalProps {
  state: ClientGameState
  onNextGame: () => void
  onRematch: () => void
  onLeave: () => void
}

export function RoundModal({ state, onNextGame, onRematch, onLeave }: RoundModalProps) {
  const summary = state.gameSummary
  if (!summary) return null

  const isMatchEnd = state.phase === 'match_end'
  const myTeam = state.mySeat !== null ? getTeam(state.mySeat) : 0
  const winningTeam = isMatchEnd ? state.matchWinnerTeam : summary.winnerTeam
  const didWin = winningTeam !== null && winningTeam === myTeam
  const trumpColor = SUIT_COLORS[summary.trumpSuit]

  const teamMembers = (team: 0 | 1) =>
    [state.players[team]?.name ?? '—', state.players[team + 2]?.name ?? '—'].join(' & ')

  const title = isMatchEnd
    ? state.matchTied
      ? 'Series Tied'
      : didWin
        ? 'You Win'
        : `Team ${winningTeam === 0 ? 'A' : 'B'} Wins`
    : summary.winnerTeam === myTeam
      ? 'Game Won'
      : `Team ${summary.winnerTeam === 0 ? 'A' : 'B'} Won`

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className={`result-modal ${didWin ? 'result-modal--win' : ''}`}>
        <div className="result-badge">
          {isMatchEnd
            ? `${state.totalGames} Game${state.totalGames === 1 ? '' : 's'} Completed`
            : summary.isFullSweep
              ? `Court · Game ${summary.gameNumber}`
              : `Game ${summary.gameNumber} of ${state.totalGames}`}
        </div>

        <h2 className="result-title">{title}</h2>

        <p className="result-subtitle">
          {!isMatchEnd
            ? summary.winnerTeam === myTeam
              ? 'Your team picks trump next game.'
              : `Team ${summary.winnerTeam === 0 ? 'A' : 'B'} (${teamMembers(summary.winnerTeam)}) picks trump next game.`
            : winningTeam !== null
              ? teamMembers(winningTeam)
              : 'Equal games won'}
        </p>

        <div className="result-rosters">
          {([0, 1] as const).map((team) => (
            <div key={team} className={`result-roster ${team === winningTeam ? 'result-roster--win' : ''}`}>
              <div className="result-roster__top">
                <span className={`team-swatch team-swatch--${team === 0 ? 'a' : 'b'}`} />
                <strong>Team {team === 0 ? 'A' : 'B'}</strong>
              </div>
              <div className="result-roster__names">{teamMembers(team)}</div>
              <div className="result-roster__nums">
                <span><strong>{summary.handsWon[team]}</strong> hands</span>
                <span className="dot">·</span>
                <span><strong>{state.gamesWon[team]}</strong> games</span>
              </div>
            </div>
          ))}
        </div>

        <div className="result-trump-line">
          <span>Trump</span>
          <strong className={`card-ink--${trumpColor}`}>
            {SUIT_SYMBOLS[summary.trumpSuit]} {SUIT_NAMES[summary.trumpSuit]}
          </strong>
        </div>

        <div className="result-actions">
          <button type="button" className="btn btn--ghost" onClick={onLeave}>
            Leave
          </button>
          {isMatchEnd ? (
            <button type="button" className="btn btn--primary" onClick={onRematch}>
              Play Again
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={onNextGame}>
              Next Game
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
