# Architecture

`court-piece-online` uses an authoritative real-time server with shared TypeScript game logic.

## Structure
- **`shared/src/`**: Zero-dependency game types, deck utilities, trick & scoring rules (`single_sir` and `double_sir`), and AI bot logic.
- **`server/src/`**: Express + Socket.IO server managing rooms, seats, reconnect tokens, turn timers, bot pacing, and chat/emotes. Each client only receives their own hand.
- **`client/src/`**: React 19 + TypeScript + Vite 8 web UI with an interactive felt card table, lobby/lounge, invite links (`?room=CODE`), chat drawer, and responsive mobile layout.

## Socket.IO Events
### Client → Server
- `room:create` — Create a new room (optionally filled with bots for quick play).
- `room:join` — Join by room code or reconnect with `playerToken`.
- `room:leave` — Leave current room (converts to bot mid-game).
- `room:add_bot` / `room:remove_bot` / `room:fill_bots` — Manage bot seats (host, lobby only).
- `room:swap_seat` — Move to an empty or bot seat (lobby only).
- `room:update_settings` — Change mode (`single_sir` / `double_sir`) or match goal (`3` / `5` / `7`).
- `game:start` — Deal the first round (requires 4 seated players/bots).
- `game:select_trump` — Choose trump suit (trump caller only).
- `game:play_card` — Play a card by `cardId` (validated authoritatively).
- `game:next_round` / `game:rematch` — Continue to next deal or start a new match.
- `chat:send` — Send table chat or quick reaction emote.

### Server → Client
- `game:state` — Personalized `ClientGameState` snapshot containing only the viewing player's hand and computed `legalCardIds`.
- `room:error` — User-facing validation/room error message.

## Running Locally
```bash
npm run dev       # Starts server (:3001) and Vite client (:5173)
npm test          # Runs shared rules & RoomManager tests
npm run build     # Builds client and server for production
npm start         # Serves built client + Socket.IO server on :3001
```
