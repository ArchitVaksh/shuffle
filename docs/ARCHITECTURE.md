# Architecture

`court-piece-online` uses an authoritative real-time server with shared TypeScript game logic.

## Structure
- **`shared/src/`**: Zero-dependency types, deck utilities, hand/game scoring rules (`single_sir` and `double_sir`), and AI logic.
- **`server/src/`**: Express + Socket.IO server managing rooms, seats, reconnect tokens, `5 → 4 → 4` dealing sequence, winning-team trump selection, timers, and chat/emotes.
- **`client/src/`**: Minimalist React 19 + TypeScript + Vite 8 web UI with Web Audio synthesized card sounds, animated shuffling/dealing/throwing/winning-hand transitions, invite links (`?room=CODE`), and responsive layout.

## Key Phases
`lobby` → `dealing_initial` (5 cards) → `selecting_trump` → `dealing_second` (4 cards) → `dealing_third` (4 cards) → `playing` ⇄ `hand_end` → `game_end` → `match_end`.

## Socket.IO Events
### Client → Server
- `room:create` / `room:join` / `room:leave`
- `room:add_bot` / `room:remove_bot` / `room:fill_bots` / `room:swap_seat`
- `room:update_settings` (`mode`, `totalGames`)
- `game:start` / `game:select_trump` / `game:play_card` / `game:next_game` / `game:rematch`
- `chat:send`

### Server → Client
- `game:state` — Personalized `ClientGameState` snapshot containing only the viewing player's hand and `legalCardIds`.
- `room:error` — Validation or room error message.
