import { SUIT_COLORS, SUIT_NAMES, SUIT_SYMBOLS, getTeam } from '@shared/index.js'
import type { ClientGameState } from '@shared/index.js'

interface RoundModalProps {
  state: ClientGameState
  onNextRound: () => void
  onRematch: () => void
  onLeave: () => void
}

export function RoundModal({ state, onNextRound, onRematch, onLeave }: RoundModalProps) {
  const summary = state.roundSummary
  if (!summary) return null

  const isMatchEnd = state.phase === 'match_end'
  const myTeam = state.mySeat !== null ? getTeam(state.mySeat) : 0
  const winningTeam = isMatchEnd ? (state.matchWinnerTeam ?? summary.winnerTeam) : summary.winnerTeam
  const didWin = winningTeam === myTeam
  const trumpColor = SUIT_COLORS[summary.trumpSuit]

  const teamLabel = (team: 0 | 1) => {
    const names = [state.players[team]?.name ?? '?', state.players[team + 2]?.name ?? '?']
    return `Team ${team === 0 ? 'A' : 'B'} (${names.join(' & ')})`
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className={`result-modal ${didWin ? 'result-modal--win' : 'result-modal--loss'}`}>
        <div className="result-badge">
          {isMatchEnd
            ? didWin
              ? 'Victory!'
              : 'Match Complete'
            : summary.isFullSweep
              ? 'COURT! Full Sweep'
              : `Round ${summary.roundNumber} Complete`}
        </div>

        <h2 className="result-title">
          {winningTeam === myTeam ? 'Your team wins!' : `Team ${winningTeam === 0 ? 'A' : 'B'} wins!`}
        </h2>

        <p className="result-subtitle">{teamLabel(winningTeam)}</p>

        <div className="result-stats">
          <div className="result-stat">
            <span className="stat-label">Tricks Won</span>
            <span className="stat-value">
              {summary.tricksWon[0]} – {summary.tricksWon[1]}
            </span>
            <span className="stat-sub">Team A vs Team B</span>
          </div>
          <div className="result-stat">
            <span className="stat-label">Trump</span>
            <span className={`stat-value suit-text--${trumpColor}`}>
              {SUIT_SYMBOLS[summary.trumpSuit]} {SUIT_NAMES[summary.trumpSuit]}
            </span>
            <span className="stat-sub">
              Called by {state.players[summary.trumpCaller]?.name ?? 'Player'}
            </span>
          </div>
          <div className="result-stat">
            <span className="stat-label">Match Score</span>
            <span className="stat-value">
              {state.scores[0]} – {state.scores[1]}
            </span>
            <span className="stat-sub">First to {state.targetRounds}</span>
          </div>
        </div>

        {summary.isFullSweep && (
          <div className="court-callout">
            13–0 Grand Court! Awarded <strong>+2 match points</strong>.
          </div>
        )}

        <div className="result-actions">
          <button type="button" className="btn btn--ghost" onClick={onLeave}>
            Leave Table
          </button>
          {isMatchEnd ? (
            <button type="button" className="btn btn--gold" onClick={onRematch}>
              Play Rematch
            </button>
          ) : (
            <button type="button" className="btn btn--gold" onClick={onNextRound}>
              Deal Next Round
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
