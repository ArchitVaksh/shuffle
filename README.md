# Court Piece Online

Real-time multiplayer **Court Piece (Rang)** card game built with React 19, TypeScript, Vite, Express, and Socket.IO.

## Features
- Online 4-player rooms with 5-character codes and shareable `?room=CODE` invite links
- **Single Sir** (classic) and **Double Sir** modes, first to 3 / 5 / 7 match points
- Smart AI bots to fill empty seats or jump straight into **Quick Play vs Bots**
- Authoritative server-side move validation (private hands, follow-suit enforcement, turn timers)
- Automatic reconnection via session token if you refresh the page
- In-game chat, quick reaction emotes, and responsive felt card table

## Quick Start
```bash
npm run dev
```
Open `http://localhost:5173` in your browser. Share your room code or invite link with friends (or click **Quick Play vs Bots**).

## Scripts
- `npm run dev` — Run server (`:3001`) and client (`:5173`) together
- `npm test` — Run unit and multiplayer flow tests
- `npm run build` — Build both client and server
- `npm start` — Run the production server (serves `client/dist`)

## Docs
- [Rules](docs/RULES.md)
- [Architecture](docs/ARCHITECTURE.md)
