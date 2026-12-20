import { useCallback, useState } from 'react'
import {
  fetchFriends,
  fetchMatchLogs,
  loginAccount,
  logoutAccount,
  registerAccount,
  removeFriend,
  respondFriendRequest,
  saveAuthToken,
  sendFriendRequest,
  type FriendEntry,
  type FriendRequestEntry,
  type MatchLogEntry,
  type PublicUser,
} from '../api.ts'
import { TABLE_THEMES, type TableThemeId } from '../themes.ts'

type HubTab = 'games' | 'friends' | 'logs'

interface ShuffleHomeProps {
  user: PublicUser | null
  connected: boolean
  theme: TableThemeId
  onChangeTheme: (theme: TableThemeId) => void
  onUserChange: (user: PublicUser | null) => void
  onSelectCourtPiece: () => void
}

const UPCOMING_GAMES = [
  {
    slug: 'teen-patti',
    name: 'Teen Patti',
    meta: '3–6 Players · Classic Flush',
    suits: '♠ ♥',
  },
  {
    slug: 'rummy',
    name: 'Gin Rummy',
    meta: '2 Players · Melds & Runs',
    suits: '♦ ♣',
  },
  {
    slug: 'holdem',
    name: "Texas Hold'em",
    meta: '2–6 Players · Private Table',
    suits: '♠ ♦',
  },
]

export function ShuffleHome({
  user,
  connected,
  theme,
  onChangeTheme,
  onUserChange,
  onSelectCourtPiece,
}: ShuffleHomeProps) {
  const [tab, setTab] = useState<HubTab>('games')
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)

  const [friends, setFriends] = useState<FriendEntry[]>([])
  const [incoming, setIncoming] = useState<FriendRequestEntry[]>([])
  const [outgoing, setOutgoing] = useState<FriendRequestEntry[]>([])
  const [friendInput, setFriendInput] = useState('')
  const [friendFeedback, setFriendFeedback] = useState<string | null>(null)

  const [matches, setMatches] = useState<MatchLogEntry[]>([])
  const [logsLoading, setLogsLoading] = useState(false)

  const loadFriendsData = useCallback(async () => {
    if (!user) return
    const res = await fetchFriends()
    if (res.ok) {
      setFriends(res.friends ?? [])
      setIncoming(res.incoming ?? [])
      setOutgoing(res.outgoing ?? [])
    }
  }, [user])

  const loadMatchesData = useCallback(async () => {
    if (!user) return
    setLogsLoading(true)
    const res = await fetchMatchLogs()
    setLogsLoading(false)
    if (res.ok) {
      setMatches(res.matches ?? [])
    }
  }, [user])

  const selectTab = (next: HubTab) => {
    setTab(next)
    if (next === 'friends' && user) {
      void loadFriendsData()
    } else if (next === 'logs' && user) {
      void loadMatchesData()
    }
  }

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthBusy(true)
    const res =
      authModal === 'register'
        ? await registerAccount({ username, password, displayName })
        : await loginAccount({ username, password })
    setAuthBusy(false)

    if (!res.ok || !res.user || !res.token) {
      setAuthError(res.error ?? 'Authentication failed.')
      return
    }
    saveAuthToken(res.token)
    onUserChange(res.user)
    setAuthModal(null)
    setPassword('')
  }

  const handleLogout = async () => {
    await logoutAccount()
    onUserChange(null)
    setFriends([])
    setIncoming([])
    setOutgoing([])
    setMatches([])
  }

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault()
    setFriendFeedback(null)
    const res = await sendFriendRequest(friendInput)
    if (!res.ok) {
      setFriendFeedback(res.error ?? 'Could not send request.')
      return
    }
    setFriendInput('')
    setFriendFeedback(
      res.status === 'accepted' ? 'Friend added!' : 'Friend request sent.',
    )
    void loadFriendsData()
  }

  const handleRespond = async (requestId: string, accept: boolean) => {
    await respondFriendRequest(requestId, accept)
    void loadFriendsData()
  }

  const handleRemoveFriend = async (friendId: string) => {
    await removeFriend(friendId)
    void loadFriendsData()
  }

  return (
    <div className="hub-shell">
      {/* Top Club Navigation */}
      <header className="hub-nav">
        <div className="hub-nav__brand">
          <span className="hub-wordmark">Shuffle</span>
          <span className={`conn-dot ${connected ? 'conn-dot--on' : ''}`} title={connected ? 'Online' : 'Connecting…'} />
        </div>

        <nav className="hub-tabs" aria-label="Main navigation">
          <button
            type="button"
            className={`hub-tab ${tab === 'games' ? 'hub-tab--active' : ''}`}
            onClick={() => selectTab('games')}
          >
            Games
          </button>
          <button
            type="button"
            className={`hub-tab ${tab === 'friends' ? 'hub-tab--active' : ''}`}
            onClick={() => selectTab('friends')}
          >
            Friends
            {incoming.length > 0 && <span className="tab-badge">{incoming.length}</span>}
          </button>
          <button
            type="button"
            className={`hub-tab ${tab === 'logs' ? 'hub-tab--active' : ''}`}
            onClick={() => selectTab('logs')}
          >
            Match Logs
          </button>
        </nav>

        <div className="hub-nav__right">
          <div className="theme-swatches theme-swatches--compact" role="radiogroup" aria-label="Table theme">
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

          {user ? (
            <div className="account-pill">
              <span className="account-pill__name">@{user.username}</span>
              <button type="button" className="mini-btn" onClick={handleLogout}>
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => {
                setAuthError(null)
                setAuthModal('login')
              }}
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="hub-main">
        {tab === 'games' && (
          <section className="hub-section">
            <div className="hub-intro">
              <span className="eyebrow">Private Card Club</span>
              <h1 className="hub-heading">Choose a Table</h1>
              <p className="hub-sub">
                Create a private room, share an invite link, and play classic card games together.
              </p>
            </div>

            <div className="games-grid">
              {/* Featured Playable Game: Court Piece */}
              <button
                type="button"
                className="game-tile game-tile--featured"
                onClick={onSelectCourtPiece}
              >
                <div className="game-tile__top">
                  <span className="game-tile__badge">Available Now</span>
                  <span className="game-tile__suits" aria-hidden="true">♠ ♥ ♣ ♦</span>
                </div>
                <div className="game-tile__body">
                  <h2 className="game-tile__title">Court Piece</h2>
                  <p className="game-tile__desc">
                    4-player partnership · 5–4–4 deal · Trump selection · First to 7 hands wins a game.
                  </p>
                </div>
                <div className="game-tile__footer">
                  <span className="game-tile__cta">Play Court Piece →</span>
                </div>
              </button>

              {/* Upcoming Games */}
              {UPCOMING_GAMES.map((g) => (
                <div key={g.slug} className="game-tile game-tile--soon" aria-disabled="true">
                  <div className="game-tile__top">
                    <span className="game-tile__badge game-tile__badge--muted">Coming Soon</span>
                    <span className="game-tile__suits" aria-hidden="true">{g.suits}</span>
                  </div>
                  <div className="game-tile__body">
                    <h2 className="game-tile__title">{g.name}</h2>
                    <p className="game-tile__desc">{g.meta}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'friends' && (
          <section className="hub-section hub-panel-wrap">
            <div className="hub-card">
              <div className="hub-card__head">
                <h1 className="hub-card__title">Friends</h1>
                <p className="hub-card__sub">Add players by username to keep your circle close.</p>
              </div>

              {!user ? (
                <div className="empty-auth">
                  <p>Sign in or create a Shuffle account to add friends.</p>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setAuthModal('register')}
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <>
                  <form className="friend-add-form" onSubmit={handleAddFriend}>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Enter friend's username"
                      value={friendInput}
                      onChange={(e) => setFriendInput(e.target.value)}
                    />
                    <button type="submit" className="btn btn--primary btn--sm">
                      Add Friend
                    </button>
                  </form>
                  {friendFeedback && <p className="feedback-note">{friendFeedback}</p>}

                  {incoming.length > 0 && (
                    <div className="list-block">
                      <h3 className="field-label">Incoming Requests</h3>
                      {incoming.map((req) => (
                        <div key={req.requestId} className="list-row">
                          <div>
                            <strong>{req.user.displayName}</strong>{' '}
                            <span className="muted-handle">@{req.user.username}</span>
                          </div>
                          <div className="seat-slot__btns">
                            <button
                              type="button"
                              className="mini-btn mini-btn--accent"
                              onClick={() => void handleRespond(req.requestId, true)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="mini-btn mini-btn--danger"
                              onClick={() => void handleRespond(req.requestId, false)}
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="list-block">
                    <h3 className="field-label">Your Friends ({friends.length})</h3>
                    {friends.length === 0 ? (
                      <p className="empty-note">No friends added yet.</p>
                    ) : (
                      friends.map((f) => (
                        <div key={f.id} className="list-row">
                          <div>
                            <strong>{f.displayName}</strong>{' '}
                            <span className="muted-handle">@{f.username}</span>
                          </div>
                          <div className="seat-slot__btns">
                            <button
                              type="button"
                              className="mini-btn mini-btn--accent"
                              onClick={onSelectCourtPiece}
                            >
                              Play
                            </button>
                            <button
                              type="button"
                              className="mini-btn mini-btn--danger"
                              onClick={() => void handleRemoveFriend(f.id)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {outgoing.length > 0 && (
                    <div className="list-block">
                      <h3 className="field-label">Sent Requests</h3>
                      {outgoing.map((req) => (
                        <div key={req.requestId} className="list-row">
                          <span>
                            {req.user.displayName}{' '}
                            <span className="muted-handle">@{req.user.username}</span>
                          </span>
                          <span className="badge badge--bot">Pending</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {tab === 'logs' && (
          <section className="hub-section hub-panel-wrap">
            <div className="hub-card">
              <div className="hub-card__head">
                <h1 className="hub-card__title">Match Logs</h1>
                <p className="hub-card__sub">Completed Court Piece series played under your account.</p>
              </div>

              {!user ? (
                <div className="empty-auth">
                  <p>Sign in to record and view your match history.</p>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setAuthModal('login')}
                  >
                    Sign In
                  </button>
                </div>
              ) : logsLoading ? (
                <p className="empty-note">Loading match logs…</p>
              ) : matches.length === 0 ? (
                <p className="empty-note">No completed matches logged yet. Play a full Court Piece series to see it here!</p>
              ) : (
                <div className="list-block">
                  {matches.map((m) => {
                    const outcome =
                      m.winnerTeam === null
                        ? 'Tied'
                        : m.myTeam === m.winnerTeam
                          ? 'Won'
                          : 'Lost'
                    const dateStr = new Date(m.createdAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                    return (
                      <div key={m.id} className="match-row">
                        <div className="match-row__top">
                          <span className="match-row__game">
                            Court Piece · Table {m.roomCode}
                          </span>
                          <span className={`outcome-pill outcome-pill--${outcome.toLowerCase()}`}>
                            {outcome}
                          </span>
                        </div>
                        <div className="match-row__teams">
                          <span>Team A: {m.teamANames.join(' & ')}</span>
                          <strong>
                            {m.gamesWonA} – {m.gamesWonB}
                          </strong>
                          <span>Team B: {m.teamBNames.join(' & ')}</span>
                        </div>
                        <div className="match-row__date">{dateStr}</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Sign In / Register Modal */}
      {authModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="result-modal auth-modal">
            <h2 className="result-title">
              {authModal === 'login' ? 'Sign In' : 'Create Account'}
            </h2>
            <p className="result-subtitle">
              {authModal === 'login'
                ? 'Welcome back to Shuffle.'
                : 'Save match logs and connect with friends.'}
            </p>

            <form className="auth-form" onSubmit={handleAuthSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="auth-username">
                  Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  className="text-input"
                  required
                  minLength={3}
                  maxLength={20}
                  placeholder="e.g. archit_v"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              {authModal === 'register' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="auth-display">
                    Display Name (shown at table)
                  </label>
                  <input
                    id="auth-display"
                    type="text"
                    className="text-input"
                    maxLength={18}
                    placeholder="e.g. Archit"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
              )}

              <div className="field-group">
                <label className="field-label" htmlFor="auth-password">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  className="text-input"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              {authError && <div className="error-banner">{authError}</div>}

              <div className="result-actions">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setAuthModal(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={authBusy}>
                  {authBusy
                    ? 'Please wait…'
                    : authModal === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                </button>
              </div>
            </form>

            <button
              type="button"
              className="auth-switch"
              onClick={() => {
                setAuthError(null)
                setAuthModal(authModal === 'login' ? 'register' : 'login')
              }}
            >
              {authModal === 'login'
                ? "Don't have an account? Create one"
                : 'Already have an account? Sign in'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
