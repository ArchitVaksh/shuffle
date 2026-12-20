import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientGameState, SeatIndex, Suit } from '@shared/index.js'
import { fetchMe, loadAuthToken, type PublicUser } from './api.ts'
import { unlockAudio } from './audio.ts'
import { GameTable } from './components/GameTable.tsx'
import { HomeLobby, RoomLounge } from './components/Lobby.tsx'
import { ShuffleHome } from './components/ShuffleHome.tsx'
import { loadSavedName, loadSession, savePlayerName, saveSession, socket } from './socket.ts'
import { loadSavedTheme, saveTheme, type TableThemeId } from './themes.ts'

function getRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search)
    return (params.get('room') ?? '').trim().toUpperCase()
  } catch {
    return ''
  }
}

function updateUrlRoomCode(code: string | null): void {
  try {
    const url = new URL(window.location.href)
    if (code) {
      url.searchParams.set('room', code)
    } else {
      url.searchParams.delete('room')
    }
    window.history.replaceState({}, '', url.toString())
  } catch {
    // ignore
  }
}

export default function App() {
  const [connected, setConnected] = useState(socket.connected)
  const [gameState, setGameState] = useState<ClientGameState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [user, setUser] = useState<PublicUser | null>(null)
  const [theme, setTheme] = useState<TableThemeId>(() => loadSavedTheme())
  const [initialUrlCode] = useState(() => getRoomCodeFromUrl())
  const [selectedGame, setSelectedGame] = useState<'court-piece' | null>(() =>
    getRoomCodeFromUrl() ? 'court-piece' : null,
  )
  const triedAutoReconnect = useRef(false)
  const errorTimerRef = useRef<number | null>(null)

  const handleChangeTheme = useCallback((next: TableThemeId) => {
    setTheme(next)
    saveTheme(next)
  }, [])

  const showError = useCallback((msg: string) => {
    setError(msg)
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current)
    errorTimerRef.current = window.setTimeout(() => setError(null), 4000)
  }, [])

  useEffect(() => {
    void fetchMe().then((res) => {
      if (res.ok && res.user) {
        setUser(res.user)
      }
    })
  }, [])

  useEffect(() => {
    const unlock = () => {
      unlockAudio()
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  useEffect(() => {
    const attemptReconnect = () => {
      const session = loadSession()
      if (!session) return
      const urlCode = getRoomCodeFromUrl()
      if (urlCode && urlCode !== session.roomCode) return

      socket.emit(
        'room:join',
        {
          roomCode: session.roomCode,
          name: loadSavedName() || 'Player',
          playerToken: session.playerToken,
          authToken: loadAuthToken() ?? undefined,
        },
        (res) => {
          if (!res.ok) {
            saveSession(null)
            return
          }
          if (res.roomCode && res.playerToken) {
            saveSession({ roomCode: res.roomCode, playerToken: res.playerToken })
            updateUrlRoomCode(res.roomCode)
          }
        },
      )
    }

    const onConnect = () => {
      setConnected(true)
      if (!triedAutoReconnect.current) {
        triedAutoReconnect.current = true
        attemptReconnect()
      } else if (loadSession()) {
        attemptReconnect()
      }
    }

    const onDisconnect = () => setConnected(false)
    const onState = (next: ClientGameState) => {
      setGameState(next)
      setError(null)
    }
    const onRoomError = (message: string) => showError(message)

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('game:state', onState)
    socket.on('room:error', onRoomError)

    if (socket.connected) {
      onConnect()
    }

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('game:state', onState)
      socket.off('room:error', onRoomError)
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current)
    }
  }, [showError])

  const handleCreateRoom = (params: {
    name: string
    totalGames: number
    fillWithBots: boolean
  }) => {
    unlockAudio()
    savePlayerName(params.name)
    setBusy(true)
    setError(null)
    socket.emit(
      'room:create',
      { ...params, authToken: loadAuthToken() ?? undefined },
      (res) => {
        setBusy(false)
        if (!res.ok) {
          showError(res.error ?? 'Could not create room.')
          return
        }
        if (res.roomCode && res.playerToken) {
          saveSession({ roomCode: res.roomCode, playerToken: res.playerToken })
          updateUrlRoomCode(res.roomCode)
        }
      },
    )
  }

  const handleJoinRoom = (params: { name: string; roomCode: string }) => {
    unlockAudio()
    savePlayerName(params.name)
    setBusy(true)
    setError(null)
    const existing = loadSession()
    const token =
      existing && existing.roomCode === params.roomCode.toUpperCase()
        ? existing.playerToken
        : undefined
    socket.emit(
      'room:join',
      {
        roomCode: params.roomCode,
        name: params.name,
        playerToken: token,
        authToken: loadAuthToken() ?? undefined,
      },
      (res) => {
        setBusy(false)
        if (!res.ok) {
          showError(res.error ?? 'Could not join room.')
          return
        }
        if (res.roomCode && res.playerToken) {
          saveSession({ roomCode: res.roomCode, playerToken: res.playerToken })
          updateUrlRoomCode(res.roomCode)
        }
      },
    )
  }

  const handleLeave = () => {
    socket.emit('room:leave', () => {
      saveSession(null)
      updateUrlRoomCode(null)
      setGameState(null)
      setError(null)
    })
  }

  const handleAddBot = (seat?: SeatIndex) => {
    socket.emit('room:add_bot', { seat }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleRemoveBot = (seat: SeatIndex) => {
    socket.emit('room:remove_bot', { seat }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleFillBots = () => {
    socket.emit('room:fill_bots', (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleSwapSeat = (seat: SeatIndex) => {
    socket.emit('room:swap_seat', { seat }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleUpdateSettings = (payload: { totalGames?: number }) => {
    socket.emit('room:update_settings', payload, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleStartGame = () => {
    unlockAudio()
    socket.emit('game:start', (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleSelectTrump = (suit: Suit) => {
    socket.emit('game:select_trump', { suit }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handlePlayCard = (cardId: string) => {
    socket.emit('game:play_card', { cardId }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleNextGame = () => {
    unlockAudio()
    socket.emit('game:next_game', (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleRematch = () => {
    unlockAudio()
    socket.emit('game:rematch', (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const handleSendChat = (text: string, kind: 'chat' | 'emote') => {
    socket.emit('chat:send', { text, kind }, (res) => {
      if (!res.ok && res.error) showError(res.error)
    })
  }

  const preferredName = loadSavedName() || user?.displayName || ''

  return (
    <div className="app-root" data-theme={theme}>
      {gameState ? (
        gameState.phase === 'lobby' ? (
          <RoomLounge
            state={gameState}
            error={error}
            onAddBot={handleAddBot}
            onRemoveBot={handleRemoveBot}
            onFillBots={handleFillBots}
            onSwapSeat={handleSwapSeat}
            onUpdateSettings={handleUpdateSettings}
            onStartGame={handleStartGame}
            onLeaveRoom={handleLeave}
          />
        ) : (
          <GameTable
            state={gameState}
            error={error}
            theme={theme}
            onChangeTheme={handleChangeTheme}
            onSelectTrump={handleSelectTrump}
            onPlayCard={handlePlayCard}
            onNextGame={handleNextGame}
            onRematch={handleRematch}
            onLeave={handleLeave}
            onSendChat={handleSendChat}
          />
        )
      ) : selectedGame === 'court-piece' ? (
        <HomeLobby
          initialName={preferredName}
          initialRoomCode={initialUrlCode}
          connected={connected}
          error={error}
          busy={busy}
          theme={theme}
          onChangeTheme={handleChangeTheme}
          onBackToHub={() => setSelectedGame(null)}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
        />
      ) : (
        <ShuffleHome
          user={user}
          connected={connected}
          theme={theme}
          onChangeTheme={handleChangeTheme}
          onUserChange={setUser}
          onSelectCourtPiece={() => setSelectedGame('court-piece')}
        />
      )}
    </div>
  )
}
