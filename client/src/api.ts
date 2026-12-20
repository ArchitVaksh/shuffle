const AUTH_TOKEN_KEY = 'shuffle_auth_token'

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

export function loadAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY)
  } catch {
    return null
  }
}

export function saveAuthToken(token: string | null): void {
  try {
    if (!token) {
      localStorage.removeItem(AUTH_TOKEN_KEY)
    } else {
      localStorage.setItem(AUTH_TOKEN_KEY, token)
    }
  } catch {
    // ignore
  }
}

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const token = loadAuthToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> | undefined),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  const res = await fetch(url, { ...options, headers })
  const data = (await res.json()) as T
  return data
}

export async function fetchMe(): Promise<{ ok: boolean; user?: PublicUser }> {
  if (!loadAuthToken()) return { ok: false }
  return apiFetch('/api/auth/me')
}

export async function registerAccount(params: {
  username: string
  password: string
  displayName?: string
}): Promise<{ ok: boolean; user?: PublicUser; token?: string; error?: string }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export async function loginAccount(params: {
  username: string
  password: string
}): Promise<{ ok: boolean; user?: PublicUser; token?: string; error?: string }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' })
  } finally {
    saveAuthToken(null)
  }
}

export async function fetchFriends(): Promise<{
  ok: boolean
  friends?: FriendEntry[]
  incoming?: FriendRequestEntry[]
  outgoing?: FriendRequestEntry[]
  error?: string
}> {
  return apiFetch('/api/friends')
}

export async function sendFriendRequest(
  username: string,
): Promise<{ ok: boolean; status?: 'pending' | 'accepted'; error?: string }> {
  return apiFetch('/api/friends/request', {
    method: 'POST',
    body: JSON.stringify({ username }),
  })
}

export async function respondFriendRequest(
  requestId: string,
  accept: boolean,
): Promise<{ ok: boolean; error?: string }> {
  return apiFetch('/api/friends/respond', {
    method: 'POST',
    body: JSON.stringify({ requestId, accept }),
  })
}

export async function removeFriend(friendId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/friends/${encodeURIComponent(friendId)}`, {
    method: 'DELETE',
  })
}

export async function fetchMatchLogs(): Promise<{
  ok: boolean
  matches?: MatchLogEntry[]
  error?: string
}> {
  return apiFetch('/api/matches')
}
