# Court Piece Online

Minimalist real-time multiplayer **Court Piece (Rang)** card game built with React 19, TypeScript, Vite, Express, and Socket.IO.

## Features
- Minimalist emerald-felt table UI with clean player names (no bot labels once a game begins)
- Animated **shuffle**, **5 → 4 → 4 card dealing**, **card throw**, and **hand-win sweep**
- Synthesized **Web Audio** sound effects for shuffling, dealing, throwing cards, trump selection, and winning hands/games (with mute toggle)
- **Random trump caller** on game 1; **winning team chooses trump** in every subsequent game
- **Single Sir** and **Double Sir** modes, plus customizable number of **games** to play (`1`–`15`)
- 5-character room codes, shareable `?room=CODE` invite links, reconnect tokens, and chat/emotes

## Quick Start
```bash
npm run dev
```
Open `http://localhost:5173` — click **Play Now** for an instant match or **Create Room** to invite friends.

## Scripts
- `npm run dev` — Run server (`:3001`) and client (`:5173`)
- `npm test` — Run rules & multiplayer flow tests
- `npm run build` — Build client and server
- `npm start` — Run production server (serves `client/dist`)

## Docs
- [Rules](docs/RULES.md)
- [Architecture](docs/ARCHITECTURE.md)
