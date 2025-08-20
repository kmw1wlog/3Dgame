# WebSocket Space Dogfight (MVP)

Minimal multiplayer space dogfight made with **Deno** only.
No npm install or external packages required.

## Run

```bash
deno run --allow-net --allow-read server.ts
```
Open <http://localhost:8080> in one or more browser tabs.

## Controls

- Arrow keys: left/right rotate, up thrust
- Space: shoot

## Files

- `server.ts` – Deno server serving static files and handling WebSocket game logic
- `public/index.html` – browser client with Canvas rendering and input

## Gameplay

Multiple players can join. Ships move and fire bullets. Getting hit reduces HP; when HP reaches 0 the ship respawns.

## License

MIT
