import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export interface PublicUser {
  id: string
  username: string
  displayName: string
  createdAt: number
}

export interface FriendEntry {
  id: string
  username: string
  displayName: string
}

export interface FriendRequestEntry {
  requestId: string
  user: FriendEntry
  createdAt: number
}

export interface MatchLogEntry {
  id: string
  roomCode: string
  gameSlug: string
  totalGames: number
  gamesWonA: number
  gamesWonB: number
  winnerTeam: 0 | 1 | null
  teamANames: string[]
  teamBNames: string[]
  myTeam: 0 | 1 | null
  createdAt: number
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  const derived = scryptSync(password, salt, 64)
  const expected = Buffer.from(hex, 'hex')
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '')
}

export class ShuffleDB {
  private readonly db: DatabaseSync

  constructor(dbPath?: string) {
    const resolved =
      dbPath ?? process.env.DB_PATH ?? path.resolve(process.cwd(), 'data/shuffle.db')
    if (resolved !== ':memory:') {
      mkdirSync(path.dirname(resolved), { recursive: true })
    }
    this.db = new DatabaseSync(resolved)
    this.init()
  }

  private init(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS friendships (
        id TEXT PRIMARY KEY,
        requester_id TEXT NOT NULL,
        addressee_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
        created_at INTEGER NOT NULL,
        UNIQUE (requester_id, addressee_id),
        FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS match_logs (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        total_games INTEGER NOT NULL,
        games_won_a INTEGER NOT NULL,
        games_won_b INTEGER NOT NULL,
        winner_team INTEGER,
        team_a_names TEXT NOT NULL,
        team_b_names TEXT NOT NULL,
        team_a_user_ids TEXT NOT NULL,
        team_b_user_ids TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `)
  }

  registerUser(params: {
    username: string
    password: string
    displayName?: string
  }): { ok: true; user: PublicUser; token: string } | { ok: false; error: string } {
    const username = normalizeUsername(params.username)
    if (username.length < 3 || username.length > 20) {
      return { ok: false, error: 'Username must be 3–20 letters, numbers, or underscores.' }
    }
    if (params.password.length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' }
    }

    const existing = this.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(username) as { id: string } | undefined
    if (existing) {
      return { ok: false, error: 'That username is already taken.' }
    }

    const id = randomUUID()
    const displayName = (params.displayName?.trim() || username).slice(0, 18)
    const now = Date.now()
    const passwordHash = hashPassword(params.password)

    this.db
      .prepare(
        'INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, username, displayName, passwordHash, now)

    const token = randomBytes(32).toString('hex')
    this.db
      .prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
      .run(token, id, now)

    return {
      ok: true,
      user: { id, username, displayName, createdAt: now },
      token,
    }
  }

  loginUser(params: {
    username: string
    password: string
  }): { ok: true; user: PublicUser; token: string } | { ok: false; error: string } {
    const username = normalizeUsername(params.username)
    const row = this.db
      .prepare(
        'SELECT id, username, display_name, password_hash, created_at FROM users WHERE username = ?',
      )
      .get(username) as
      | {
          id: string
          username: string
          display_name: string
          password_hash: string
          created_at: number
        }
      | undefined

    if (!row || !verifyPassword(params.password, row.password_hash)) {
      return { ok: false, error: 'Invalid username or password.' }
    }

    const token = randomBytes(32).toString('hex')
    this.db
      .prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
      .run(token, row.id, Date.now())

    return {
      ok: true,
      user: {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        createdAt: row.created_at,
      },
      token,
    }
  }

  getUserByToken(token: string | undefined): PublicUser | null {
    if (!token) return null
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`,
      )
      .get(token) as
      | { id: string; username: string; display_name: string; created_at: number }
      | undefined

    if (!row) return null
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      createdAt: row.created_at,
    }
  }

  logoutSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
  }

  sendFriendRequest(
    requesterId: string,
    targetUsernameRaw: string,
  ): { ok: true; status: 'pending' | 'accepted' } | { ok: false; error: string } {
    const targetUsername = normalizeUsername(targetUsernameRaw)
    if (!targetUsername) return { ok: false, error: 'Enter a username.' }

    const target = this.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(targetUsername) as { id: string } | undefined
    if (!target) {
      return { ok: false, error: `User "@${targetUsername}" not found.` }
    }
    if (target.id === requesterId) {
      return { ok: false, error: 'You cannot add yourself.' }
    }

    const existing = this.db
      .prepare(
        `SELECT id, requester_id, addressee_id, status
         FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?)
            OR (requester_id = ? AND addressee_id = ?)`,
      )
      .get(requesterId, target.id, target.id, requesterId) as
      | { id: string; requester_id: string; addressee_id: string; status: string }
      | undefined

    if (existing) {
      if (existing.status === 'accepted') {
        return { ok: false, error: 'You are already friends.' }
      }
      if (existing.requester_id === target.id) {
        // Mutual request: auto-accept!
        this.db.prepare(`UPDATE friendships SET status = 'accepted' WHERE id = ?`).run(existing.id)
        return { ok: true, status: 'accepted' }
      }
      return { ok: false, error: 'Friend request already sent.' }
    }

    this.db
      .prepare(
        `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
         VALUES (?, ?, ?, 'pending', ?)`,
      )
      .run(randomUUID(), requesterId, target.id, Date.now())

    return { ok: true, status: 'pending' }
  }

  respondFriendRequest(
    userId: string,
    requestId: string,
    accept: boolean,
  ): { ok: boolean; error?: string } {
    const req = this.db
      .prepare(`SELECT id, addressee_id, status FROM friendships WHERE id = ?`)
      .get(requestId) as { id: string; addressee_id: string; status: string } | undefined

    if (!req || req.addressee_id !== userId || req.status !== 'pending') {
      return { ok: false, error: 'Friend request not found.' }
    }

    if (accept) {
      this.db.prepare(`UPDATE friendships SET status = 'accepted' WHERE id = ?`).run(requestId)
    } else {
      this.db.prepare(`DELETE FROM friendships WHERE id = ?`).run(requestId)
    }
    return { ok: true }
  }

  removeFriend(userId: string, friendId: string): void {
    this.db
      .prepare(
        `DELETE FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?)
            OR (requester_id = ? AND addressee_id = ?)`,
      )
      .run(userId, friendId, friendId, userId)
  }

  getFriendsAndRequests(userId: string): {
    friends: FriendEntry[]
    incoming: FriendRequestEntry[]
    outgoing: FriendRequestEntry[]
  } {
    const acceptedRows = this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name
         FROM friendships f
         JOIN users u ON u.id = CASE
           WHEN f.requester_id = ? THEN f.addressee_id
           ELSE f.requester_id
         END
         WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
         ORDER BY u.display_name ASC`,
      )
      .all(userId, userId, userId) as { id: string; username: string; display_name: string }[]

    const incomingRows = this.db
      .prepare(
        `SELECT f.id as request_id, f.created_at, u.id, u.username, u.display_name
         FROM friendships f
         JOIN users u ON u.id = f.requester_id
         WHERE f.addressee_id = ? AND f.status = 'pending'
         ORDER BY f.created_at DESC`,
      )
      .all(userId) as {
      request_id: string
      created_at: number
      id: string
      username: string
      display_name: string
    }[]

    const outgoingRows = this.db
      .prepare(
        `SELECT f.id as request_id, f.created_at, u.id, u.username, u.display_name
         FROM friendships f
         JOIN users u ON u.id = f.addressee_id
         WHERE f.requester_id = ? AND f.status = 'pending'
         ORDER BY f.created_at DESC`,
      )
      .all(userId) as {
      request_id: string
      created_at: number
      id: string
      username: string
      display_name: string
    }[]

    return {
      friends: acceptedRows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
      })),
      incoming: incomingRows.map((r) => ({
        requestId: r.request_id,
        createdAt: r.created_at,
        user: { id: r.id, username: r.username, displayName: r.display_name },
      })),
      outgoing: outgoingRows.map((r) => ({
        requestId: r.request_id,
        createdAt: r.created_at,
        user: { id: r.id, username: r.username, displayName: r.display_name },
      })),
    }
  }

  recordMatchLog(params: {
    roomCode: string
    gameSlug: string
    totalGames: number
    gamesWonA: number
    gamesWonB: number
    winnerTeam: 0 | 1 | null
    teamANames: string[]
    teamBNames: string[]
    teamAUserIds: (string | null)[]
    teamBUserIds: (string | null)[]
  }): void {
    this.db
      .prepare(
        `INSERT INTO match_logs (
          id, room_code, game_slug, total_games, games_won_a, games_won_b,
          winner_team, team_a_names, team_b_names, team_a_user_ids, team_b_user_ids, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        params.roomCode,
        params.gameSlug,
        params.totalGames,
        params.gamesWonA,
        params.gamesWonB,
        params.winnerTeam,
        JSON.stringify(params.teamANames),
        JSON.stringify(params.teamBNames),
        JSON.stringify(params.teamAUserIds),
        JSON.stringify(params.teamBUserIds),
        Date.now(),
      )
  }

  getMatchLogsForUser(userId: string, limit = 40): MatchLogEntry[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM match_logs
         WHERE team_a_user_ids LIKE ? OR team_b_user_ids LIKE ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(`%"${userId}"%`, `%"${userId}"%`, limit) as {
      id: string
      room_code: string
      game_slug: string
      total_games: number
      games_won_a: number
      games_won_b: number
      winner_team: number | null
      team_a_names: string
      team_b_names: string
      team_a_user_ids: string
      team_b_user_ids: string
      created_at: number
    }[]

    return rows.map((r) => {
      const aIds = JSON.parse(r.team_a_user_ids) as (string | null)[]
      const bIds = JSON.parse(r.team_b_user_ids) as (string | null)[]
      const myTeam: 0 | 1 | null = aIds.includes(userId)
        ? 0
        : bIds.includes(userId)
          ? 1
          : null

      return {
        id: r.id,
        roomCode: r.room_code,
        gameSlug: r.game_slug,
        totalGames: r.total_games,
        gamesWonA: r.games_won_a,
        gamesWonB: r.games_won_b,
        winnerTeam: r.winner_team === 0 || r.winner_team === 1 ? r.winner_team : null,
        teamANames: JSON.parse(r.team_a_names) as string[],
        teamBNames: JSON.parse(r.team_b_names) as string[],
        myTeam,
        createdAt: r.created_at,
      }
    })
  }
}
