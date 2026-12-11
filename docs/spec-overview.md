# Cube4 Online — System Overview Specification

> **Author**: FlashTeens  
> **Version**: 2.0 Specification (Node.js Edition)  
> **Status**: Phase 1 Specification  
> **License**: BSD 3-Clause License (provisional during development)

---

## 1. Product Vision & Goals

**Cube4 Online** is an original real-time multiplayer card game for **2 to 20 players** created by **FlashTeens**. Every regular card encodes three independent four-valued attributes — **Color**, **Border Shape**, and **Number** ($4^3 = 64$ regular cards plus a **WILD card**) — enabling fast-paced matches built around **Match**, **Half-match**, **Pass**, and real-time out-of-turn **Cut** interceptions.

The Node.js 2.0 edition delivers a modern, open-source, browser-first implementation with four primary engineering goals:

1. **Zero-Friction Browser Play**: Playable directly on desktop and mobile browsers with responsive layouts, touch & mouse controls, and high-DPI HTML5 Canvas animations — no plugins or downloads required.
2. **High-Performance, Race-Free Server**: A Node.js WebSocket server engineered around single-threaded event-loop atomicity per room, O(1) data structures, strict schema validation, server-authoritative timers, and per-socket rate limiting.
3. **Single Source of Truth for Rules**: Shared card encoding, rule evaluation, protocol types, and AI logic live in one TypeScript package (`shared/`) used identically by both the online server and the client's offline single-player mode.
4. **Bilingual & Open-Source Ready**: Full **Traditional Chinese (`zh-TW`)** and **English (`en`)** localization across both the game client and official website, extensible to additional languages, with clean asset licensing.

---

## 2. Monorepo Architecture

The project is structured as a **TypeScript + npm workspaces** monorepo with three deployable entry points (`server/`, `play/`, `website/`) and one internal shared package (`shared/`):

```mermaid
flowchart TB
    subgraph Shared["shared/ (@cube4/shared)"]
        S1["Card Bit-Encoding & Deck RNG"]
        S2["Canonical Rule Engine"]
        S3["Protocol Types & Zod Schemas"]
        S4["Independent AI Bot Logic"]
    end

    subgraph Server["server/ (@cube4/server)"]
        SV1["WebSocket Gateway (ws)"]
        SV2["Atomic Room Manager & Timers"]
        SV3["HTTP Health (/api/health)"]
        SV4["Admin Broadcast HTTP API & CLI"]
    end

    subgraph Play["play/ (@cube4/play)"]
        PL1["React HUD (Lobby, Forms, Dialogs, Toasts)"]
        PL2["HTML5 2D Canvas Engine (2.5D Wheel, Fan Hand, FX)"]
        PL3["Web Audio Engine (Dual-Layer BGM + 38 SFX)"]
        PL4["Offline Virtual Server & AI Runner"]
        PL5["i18n (zh-TW / en)"]
    end

    subgraph Website["website/ (@cube4/website)"]
        WB1["Modern Bilingual Landing & Rules"]
        WB2["Interactive Card & Match Explorer"]
        WB3["Live Server Status Widget"]
        WB4["BGM Preview / Download & FAQ"]
    end

    Shared --> Server
    Shared --> Play
    Play <-->|"JSON WebSocket (/ws)"| Server
    Website -->|"GET /api/health"| Server
    Website -.->|"Launch Game"| Play
```

### Package Responsibilities

| Workspace | Entry Point? | Responsibilities |
| --- | --- | --- |
| `shared/` | Internal library | Pure TypeScript modules with zero DOM or Node-socket dependencies: card bit operations, rule validation, room/match state types, WebSocket JSON schemas, and offline AI decision engine. |
| `server/` | **Entry Point 1** | Authoritative multiplayer WebSocket server, room lifecycle, 20-second turn timers, rate limiting, `GET /api/health`, Admin Broadcast HTTP API + JSON persistence + CLI tool. |
| `play/` | **Entry Point 2** | Interactive browser game client supporting both **Online Mode** (via WebSocket, with configurable server URL) and **Offline Mode** (2–20 players vs. local AI bots, with pause support). |
| `website/` | **Entry Point 3** | Public-facing bilingual product website presenting game story, card anatomy, interactive rule examples, controls guide, live server status, BGM showcase, and FAQ. |

---

## 3. Technology Stack

| Layer | Technology | Rationale |
| --- | --- | --- |
| Runtime | **Node.js 22+ LTS** | Native ESM, high-performance V8 event loop, built-in test & crypto primitives |
| Language | **TypeScript 5.x (strict)** | End-to-end static safety across protocol, rules, server, and UI |
| Package Management | **npm workspaces** | Zero extra tooling overhead; native to Node.js |
| Server WebSocket | **`ws`** | Battle-tested, minimal-overhead RFC 6455 WebSocket implementation |
| Server HTTP | **Node.js `http` or `Fastify`** | Lightweight routing for `/api/health`, Admin API, and optional static serving |
| Runtime Validation | **`zod`** | Declarative JSON schema validation for all C2S/S2C and Admin API payloads |
| Frontend Framework | **React + Vite + Tailwind CSS** | Fast HMR, modern responsive styling, unified stack for `play/` and `website/` |
| Game Rendering | **HTML5 2D Canvas (HiDPI)** | 60fps card animations, fan hand, CUT/countdown FX, custom 2.5D perspective wheel |
| Audio | **Web Audio API** | Sample-accurate dual-layer synchronized BGM crossfading and low-latency SFX |
| Testing | **Vitest** | Fast TypeScript unit and WebSocket integration testing across workspaces |

---

## 4. Static Asset Architecture

All visual and audio assets follow clean open-source licensing:

- **Card Art (`cards/` -> bundled into `play/public/assets/cards/` and `website/public/assets/cards/`)**:
  - 64 regular card faces (`{R,Y,G,B}-{O,S,D,X}-{1,2,3,4}.png`, `750 × 1200` px)
  - 4 WILD card animation frames (`_WILD-{R,Y,G,B}O.png`, `750 × 1200` px)
  - 1 card back (`_BACK.png`, `750 × 1200` px)
- **Background Music (`bgm/`)**:
  - `cube4_intro_bgm.mp3` (`init` layer) and `cube4_bgm.mp3` (`whole` layer), both authored by FlashTeens, designed to play in synchronized harmony with stage-dependent volume mixing.
- **Sound Effects (`sfx/`)**:
  - 38 `.mp3` SFX files loaded uniformly by the client audio engine: 31 original `.mp3` cues + 7 synthesized `.mp3` cues (`_bf.mp3`, `_d0.mp3`, `_hr.mp3`, `_pl.mp3`, `_pn.mp3`, `_pp.mp3`, `_ty.mp3`) generated by a reproducible synthesis script (documented in `docs/client-spec.md`).

---

## 5. Deployment Topologies

The architecture supports two first-class deployment modes without code changes:

### Mode A: Standalone / Decoupled Hosting
- `website/` built as static assets (`dist/`) and hosted on any static CDN / Pages host (e.g., `https://cube4.example.com`).
- `play/` built as static assets (`dist/`) and hosted at a subpath or subdomain (e.g., `https://play.cube4.example.com`), configured via `VITE_DEFAULT_WS_URL`.
- `server/` deployed on a Node.js host / container behind TLS termination (`wss://api.cube4.example.com/ws` + `https://api.cube4.example.com/api/health`).

### Mode B: Unified Single-Origin Hosting
- A reverse proxy (Nginx / Caddy / Cloudflare Tunnel) — or optional static-file middleware in `server/` — serves:
  - `/` → `website/dist/`
  - `/play/` → `play/dist/`
  - `/ws` → `server/` WebSocket upgrade
  - `/api/health` → `server/` health endpoint
  - `/admin/*` → bound to `127.0.0.1` or restricted internal network + Bearer Token

---

## 6. Non-Functional Requirements

| Category | Requirement |
| --- | --- |
| **Concurrency & Safety** | Zero thread-level race conditions: all per-room state mutations execute synchronously and atomically in the Node.js event loop. Concurrent CUTs resolve deterministically in arrival order. |
| **Latency & Throughput** | Server processes a card move and dispatches room broadcasts in `< 5 ms` p99 under 500 concurrent active rooms on a single vCPU. |
| **Frame Rate** | `play/` Canvas maintains smooth 60 FPS on modern desktop and mobile devices with `devicePixelRatio` scaling (capped at `2` for mobile GPU efficiency). |
| **Security** | Server-authoritative state validation, JSON schema validation, payload size cap (8 KB), per-socket token-bucket rate limiting, password hashing/constant-time comparison in memory, Admin API isolated via Bearer token and optional loopback binding. |
| **Localization** | 100% key parity between `zh-TW` and `en` in both `play/` and `website/`, with language persistence in `localStorage` and browser language auto-detection on first visit. |
| **Accessibility** | Keyboard navigation for menus/dialogs/cards (optional shortcuts), ARIA labels on React HUD controls, color-blind friendly shape + number indicators on every card, and independent BGM/SFX mute toggles. |

---

## 7. Release Scope & Post-MVP Roadmap

### v2.0 MVP Scope (Phase 2 Implementation Target)
- Complete `@cube4/shared` rule engine, card encoding, typed protocol schemas, and independent AI engine.
- Complete `@cube4/server` WebSocket multiplayer server (2–20 player rooms, optional passwords, full public room list, atomic room creation, lobby nicknames, server-authoritative 20s turn timer, return-to-lobby after game over, `/api/health`, Admin Broadcast HTTP API + CLI + JSON persistence).
- Complete `@cube4/play` client (Online Mode with custom server URL support, Offline Mode vs. 1–19 AI bots with Pause, 2.5D drag-to-spin player wheel, fan hand, WILD card selector, animations & FX, dual-layer BGM + all 38 `.mp3` SFX, bilingual `zh-TW`/`en`).
- Complete `@cube4/website` bilingual landing & rules site (interactive card/match demos, live server status, BGM preview/download, modernized FAQ).

### Post-MVP Roadmap (Designed with Architectural Extension Points)
1. **Quick Start Matchmaking**: Server-side auto-join into the public waiting room with the fewest remaining open seats (`quick_start` message reserved in `docs/protocol.md`).
2. **In-Room Public Chat**: Room-wide text chat visible to all seated players (preventing private collusion), with mute & spam throttling (`chat_send` / `chat_message` reserved).
3. **Interactive Tutorial Mode**: Guided offline match with timer disabled that walks beginners through all 6 core scenarios (Match, Half-match, Cut interception, Double-card Cut, WILD card, Pass).
4. **Match Replay Viewer**: Structured event log recording in offline (and optionally online) games with step-by-step animated playback and hand visibility.
5. **Reconnect Grace Period**: Short configurable window (e.g., 15 seconds) allowing accidentally disconnected players to resume their seat before automatic forfeit.
6. **Horizontal Scaling Adapter**: Optional Redis Pub/Sub + room-sharding adapter implementing the `RoomStore` / `BroadcastBus` interfaces for multi-node deployments.
