# Cube4 Online

An original, fast-paced real-time multiplayer card game for **2 to 20 players**, built with **Node.js, TypeScript, WebSockets, React, and HTML5 Canvas**.

Created by **FlashTeens**.

> **繁體中文簡介**：Cube4 Online 是由 **FlashTeens** 自創的多人線上桌遊，支援 **2 至 20 人**即時連線對戰或單機挑戰電腦 AI。每張普通牌具備「顏色、框線形狀、數字」三種特徵（各 4 種變化，$4^3 = 64$ 張普通牌＋萬用牌），透過「連貫（Match）」、「半連貫（Half-match）」、「攔截（Cut）」與「Pass」展開節奏緊湊的牌局對決！

---

## Highlights

- **64 Regular Cards + WILD Card**: Every regular card combines 3 independent features — **Color** (red, yellow, green, blue), **Border Shape** (circle, square, diamond, empty), and **Number** (1, 2, 3, 4) — forming $4^3 = 64$ combinations ("Cube of 4").
- **Real-Time Cut Interception**: Match all 3 features of the table card to **Cut** in at any moment — even out of turn — turning larger tables into thrilling tests of reflex and strategy.
- **2 to 20 Players Online & Offline**: Create public or password-protected rooms, browse open rooms in real time, or jump straight into offline single-player mode against independent AI bots (with pause support).
- **Signature 2.5D Rotating Wheel & Audio**: Interactive drag-to-spin 2.5D player wheel, fan-arranged hand, dual-layer synchronized dynamic BGM, and full sound effects.
- **High-Performance WebSocket Server**: Single-threaded event-loop atomic room state machine eliminating thread race conditions, with server-authoritative 20-second turn timers, rate limiting, and admin broadcast management.
- **Bilingual (`zh-TW` / `en`)**: Full Traditional Chinese and English support across both the game client and official website, with an extensible i18n architecture.

---

## Repository Structure

This project is organized as a **TypeScript + npm workspaces** monorepo with one shared engine package and three entry points:

| Directory | Package | Role |
| --- | --- | --- |
| `shared/` | `@cube4/shared` | Card bit-encoding, canonical rule engine, typed WebSocket protocol schemas, and offline AI logic |
| `server/` | `@cube4/server` | **Entry Point 1** — High-performance WebSocket game server, `/api/health` endpoint, and Admin Broadcast API/CLI |
| `play/` | `@cube4/play` | **Entry Point 2** — Browser game client (React + TypeScript + Vite + Tailwind CSS + HTML5 2D Canvas) |
| `website/` | `@cube4/website` | **Entry Point 3** — Official bilingual game website (rules, interactive demos, live server status, BGM showcase, FAQ) |
| `docs/` | — | Complete self-contained technical specifications |
| `bgm/` & `sfx/` | — | Original BGM tracks and game sound effect assets (`.mp3`) |

---

## Documentation

All design and engineering specifications live in `docs/`:

- [System Overview & Roadmap](docs/spec-overview.md)
- [Game Rules, Card Encoding & AI Specification](docs/game-rules.md)
- [WebSocket Protocol Specification](docs/protocol.md)
- [Server Specification (`server/`)](docs/server-spec.md)
- [Game Client Specification (`play/`)](docs/client-spec.md)
- [Website Specification (`website/`)](docs/website-spec.md)
- [AI Agent & Contributor Handbook](.AGENTS.md)

---

## Quick Start

Requires **Node.js 22+ LTS**.

```bash
# 1. Install all workspace dependencies
npm install

# 2. Build all workspaces (automatically synthesizes generated SFX, syncs static assets, and builds shared -> server, play, website)
npm run build

# 3. Run the unified server (Website at /, Game Client at /play/, WebSocket at /ws)
npm start
```

### Deployment (Render / Docker)

The repository stores only a single source copy of images and audio (`cards/`, `bgm/`, `sfx/`, `assets/`). Workspace `public/` and `dist/` directories are excluded from Git and automatically populated during `npm run build` (existing `.mp3` files in `sfx/` are always used as-is; any missing synthesized cues are automatically generated).

- **Render Native Node.js Web Service**:
  - **Build Command**: `npm ci && npm run build`
  - **Start Command**: `npm start`
  - **Health Check Path**: `/api/health`
- **Render Docker Web Service**: Uses the included multi-stage `Dockerfile` automatically.

Then open:
- **Official Website**: `http://localhost:8080/`
- **Play Cube4 Online**: `http://localhost:8080/play/`
- **Server Health API**: `http://localhost:8080/api/health`

### Development Mode (Hot Reload)

Run each entry point in separate terminals:

```bash
npm run dev:server   # WebSocket & API server on :8080 (Admin API on 127.0.0.1:8081)
npm run dev:play     # Game client on http://localhost:5173 (proxies /ws & /api to :8080)
npm run dev:website  # Official website on http://localhost:5174 (proxies /api to :8080)
```

### Testing & Type Checking

```bash
npm run typecheck
npm run test
```

### Admin System Broadcast CLI

```bash
ADMIN_TOKEN=your-secret npm run broadcast -- send "Server maintenance in 10 minutes!"
ADMIN_TOKEN=your-secret npm run broadcast -- list
ADMIN_TOKEN=your-secret npm run broadcast -- clear
```

---

## License

Copyright (c) FlashTeens.

This project is provisionally developed under the **BSD 3-Clause License** (final open-source license terms are under review prior to public release).
