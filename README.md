# Court Piece Online

Real-time multiplayer **Court Piece (Rang)** card game built with React 19, TypeScript, Vite, Express, and Socket.IO.

## Overview

Court Piece is a 4-player, 2v2 partnership trick-taking card game played with a standard 52-card deck. Opposite players sit on the same team (**Team A**: Seats 1 & 3, **Team B**: Seats 2 & 4). The game runs on an authoritative Node.js + Socket.IO server so hands remain private, moves are validated server-side, and players can seamlessly reconnect mid-game.

## Features

- **Real-time 4-player rooms**: 5-character room codes and shareable `?room=CODE` invite links.
- **Play solo or with friends**: Jump into **Play Now** against AI bots, or create a room, swap seats, and fill open seats with bots as needed. Clean player names are shown once a game starts.
- **5 → 4 → 4 Dealing & Trump Selection**:
  - Game 1 (`0–0`) randomly selects one player to choose the trump suit after receiving their first **5 cards**.
  - On every subsequent game, the **winning team** selects the trump suit.
  - After trump is chosen, cards are dealt in two more batches of **4** and **4** (`5 + 4 + 4 = 13` cards each).
- **Full 13-Hand Play**: Every hand is played until all cards in all players' hands are finished, even after a team reaches 7 hands.
- **Customizable Series**: Choose how many games to play (`1`–`15`, with quick presets for `1`, `3`, `5`, `7`).
- **Animations & Sound Effects**:
  - Riffle shuffle, flying `5 → 4 → 4` card dealing, directional card throws, and hand-win sweep animations.
  - Synthesized Web Audio sound effects (shuffling, dealing, throwing cards, selecting trump, winning hands/games) with a mute toggle saved in `localStorage`.
- **Minimalist Studio UI**: Apple-inspired light alabaster canvas with frosted-glass header/chat drawer, clear Team A & Team B rosters and hand/game scores, a persistent **Trump** pill, and responsive mobile layout.
- **Resilience & Table Chat**: Automatic reconnection via `playerToken`, 35-second turn timeouts, and an in-game chat drawer with quick reaction emotes.

## Rules Summary

1. **Teams**: Opposite seats are partners (**Team A**: Seats 1 & 3; **Team B**: Seats 2 & 4).
2. **Card Ranking**: `2 < 3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A`.
3. **Deal & Trump**: Each player receives **5 cards**. The designated trump caller picks the trump suit (`♠`, `♥`, `♦`, or `♣`), then **4** and **4** more cards are dealt to each player.
4. **Playing Hands**: The trump caller leads the first hand. Players must follow the led suit if they hold any card of that suit; if void, they may play any card (including trump). Highest trump wins, or highest card of the led suit if no trump is played. The hand winner leads the next hand.
5. **Winning**: A team needs **at least 7 hands** (out of 13) to win 1 game. Winning all 13 hands (`13–0`) is a **Court**. All 13 hands are always played out before the game concludes.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Socket.IO Client, Web Audio API
- **Backend**: Node.js, Express 5, Socket.IO 4, `tsx`
- **Shared**: Zero-dependency TypeScript deck, rules, and bot AI (`shared/src/`)
- **Testing & Linting**: Node built-in test runner (`node:test` via `tsx --test`), ESLint

## Project Structure

```text
shuffle/
├── client/                 # React 19 + Vite frontend
│   ├── public/             # Static icons & favicon
│   └── src/
│       ├── components/     # CardView, DealingLayer, GameTable, Lobby, RoundModal, Icons
│       ├── audio.ts        # Synthesized Web Audio sound effects
│       ├── socket.ts       # Socket.IO client & localStorage session helpers
│       ├── App.tsx         # App state, reconnect logic, and room routing
│       └── index.css       # Apple-inspired studio UI styles & keyframes
├── server/                 # Authoritative Express + Socket.IO backend
│   └── src/
│       ├── index.ts        # HTTP/Socket.IO server & production static serving
│       ├── rooms.ts        # RoomManager, 5-4-4 dealing, bot pacing, timers, state projection
│       └── engine.test.ts  # Unit & multiplayer flow tests
├── shared/                 # Shared types, deck, rules, and bot AI
│   └── src/
│       ├── types.ts        # Card, GamePhase, ClientGameState, Socket event types
│       ├── deck.ts         # Deck creation, shuffling, hand sorting
│       ├── rules.ts        # Legal move checks, hand winner, game result calculation
│       └── bot.ts          # Bot trump selection & card play AI
├── scripts/
│   └── dev.mjs             # Concurrent dev runner for server + client
├── docs/
│   ├── ARCHITECTURE.md     # System architecture & Socket.IO event reference
│   └── RULES.md            # Detailed Court Piece rules
└── package.json            # Root scripts
```

## Getting Started

### Prerequisites
- Node.js (v22+ recommended) and npm

### Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### Run in Development
```bash
npm run dev
```
This starts:
- Backend server on `http://localhost:3001`
- Vite dev server on `http://localhost:5173` (proxies `/socket.io` and `/api` to `:3001`)

Open `http://localhost:5173` in your browser. Click **Play Now** for an instant solo match against bots, or **Create Room** and share the invite link.

### Scripts
- `npm run dev` — Run server (`:3001`) and client (`:5173`) concurrently
- `npm run dev:server` — Run only the server in watch mode
- `npm run dev:client` — Run only the Vite client dev server
- `npm test` — Run all unit and multiplayer flow tests (`server/src/engine.test.ts`)
- `npm --prefix client run lint` — Run ESLint on the client
- `npm run build` — Build both client (`client/dist`) and server (`server/dist`)
- `npm start` — Run the production server on `PORT` (defaults to `3001`, serving `client/dist`)

## Deployment (Render)

The app runs as a **single Node.js web service** where Express serves the built React app (`client/dist`) and handles Socket.IO connections on the same origin.

- **Blueprint**: [render.yaml](render.yaml) configures the build (`npm --prefix client install --include=dev && npm --prefix server install --include=dev && npm run build`), start (`npm start`), and health check (`/api/health`).
- **Environment variables**:
  - `PORT` — Assigned automatically by the host (defaults to `3001` locally).
  - `ALLOWED_ORIGIN` — Optional comma-separated origins for CORS (defaults to `true` when unset).
- **Platform notes (Free tier)**:
  - Active rooms are stored in memory, so server restarts or free-tier sleep (~15 min of inactivity) clear active rooms.
  - Keep the service at **1 instance** (scaling horizontally requires a shared Socket.IO Redis adapter).

## Socket.IO Events

- **Client → Server**: `room:create`, `room:join`, `room:leave`, `room:add_bot`, `room:remove_bot`, `room:fill_bots`, `room:swap_seat`, `room:update_settings`, `game:start`, `game:select_trump`, `game:play_card`, `game:next_game`, `game:rematch`, `chat:send`
- **Server → Client**: `game:state` (personalized per player with only their own hand and `legalCardIds`), `room:error`

## Documentation & License

- [Rules](docs/RULES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [MIT License](LICENSE)
