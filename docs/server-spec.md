# Cube4 Online — Server Specification (`server/`)

> **Author**: FlashTeens  
> **Package**: `@cube4/server` (Entry Point 1)  
> **Runtime**: Node.js 22+ LTS, TypeScript (ESM), `ws`, `zod`

---

## 1. Architecture & High-Performance Concurrency Model

A core requirement of `@cube4/server` is **high throughput with zero thread-level race conditions or lock contention**. Node.js's single-threaded event loop provides an ideal foundation when paired with strict synchronous state transitions:

### 1.1 Atomic Per-Room State Machine
- All room mutations (`join`, `leave`, `playCard`, `passTurn`, `timeoutPass`, `giveUp`, `disconnect`) execute **synchronously from start to finish** within a single event-loop tick — **never** spanning an `await` boundary.
- Consequently, simultaneous actions (such as two players sending a `Cut` within the same millisecond) are processed strictly in WebSocket frame arrival order with zero mutexes, zero deadlocks, and zero partial-state reads.
- Every state transition produces a pure list of outbound envelopes (`Array<{ target: ClientSession; payload: string }>`) which are dispatched immediately after state consistency is finalized.

### 1.2 O(1) Data Structures & Broadcast Serialization
- `sessionsById: Map<number, ClientSession>` — O(1) lookup by numeric `playerId`.
- `roomsByName: Map<string, GameRoom>` — O(1) lookup by trimmed exact room name.
- `publicWaitingRooms: Set<string>` — O(1) insert/remove; contains only waiting rooms with `hasPassword === false`. Listing open rooms iterates only this small set rather than scanning active or private games.
- **Pre-Serialized Broadcasts**: For room-wide events whose JSON payload is identical for every recipient (e.g., `turn_passed`, `player_eliminated`, `room_player_joined`, and the non-actor view of `card_played`), serialize once with `JSON.stringify` and pass the same string to all target sockets to minimize GC pressure under 20-player tables.

### 1.3 Scaling Abstraction Interfaces
To keep single-instance performance maximal while supporting future multi-node deployments, internal storage and pub/sub hooks are defined behind clean TypeScript interfaces:

```ts
export interface IBroadcastStore {
  loadAll(): SystemBroadcastItem[];
  append(message: string): Promise<SystemBroadcastItem>;
  removeById(id: string): Promise<boolean>;
  clearAll(): Promise<number>;
}

export interface IMetricsSnapshot {
  onlinePlayers: number;
  activeRooms: number;
  waitingRooms: number;
  uptimeSeconds: number;
}
```

---

## 2. Room Lifecycle & State Invariants

```mermaid
stateDiagram-v2
    [*] --> WAITING : create_room (creator seated)
    WAITING --> WAITING : join_room / leave_room / vote_fill_bots (1..capacity-1)
    WAITING --> DELETED : last waiting player leaves or disconnects
    WAITING --> PLAYING : player count == capacity OR unanimous bot-fill vote (deal 4 cards each, pick random starter)
    PLAYING --> PLAYING : play_card / pass_turn / timeout / give_up (active >= 2; bots run @cube4/shared AI)
    PLAYING --> FINISHED : activePlayers.length == 1 (assign final rank)
    PLAYING --> DELETED : 0 active or spectating human sessions remain (cancels all bot timers)
    FINISHED --> DELETED : immediate room-name release (players remain in POST_GAME session state)
```

### Key Room Invariants
1. **Atomic Creation (`create_room`)**: Validates room name (`1..32` trimmed chars), capacity (`2..20`), and optional password (`6..32` chars) in a single atomic operation. No multi-step room locking is required.
2. **Immediate Name Release on Game Over**: As soon as a match transitions to `FINISHED`, `GameRoom` emits `game_over`, cancels its turn timer, transitions every remaining seated session to `POST_GAME` (detaching `session.room = null`), and removes the room from `roomsByName`. This guarantees:
   - The room name is immediately available for reuse.
   - Late disconnects or `leave_room` commands from finished players can never accidentally delete a newly created room sharing the same name.
3. **Waiting Room Cleanup**: Whenever a waiting player leaves or disconnects and `room.players.length === 0`, immediately delete the room from both `roomsByName` and `publicWaitingRooms` (clearing all waiting timers).
4. **System-Triggered Unanimous AI Bot-Fill Vote & Zero-Human Teardown**:
   - No room-host role is needed. Every waiting room runs two configurable server timers (from `server/src/config.ts`):
     - `BOT_VOTE_MAX_WAIT_MS` (default `20,000 ms` total wait since room creation)
     - `BOT_VOTE_IDLE_JOIN_MS` (default `10,000 ms` since room creation or the most recent player join)
   - Whichever timer fires first opens bot-fill voting (`botVote.active = true`) and broadcasts `bot_vote_updated` (`newlyOpened: true`) to all seated humans (including solo 1-human rooms).
   - If a new human joins after voting is already open, they immediately see the open prompt via `room_joined`, existing locked-in votes remain intact, and the required vote denominator increases dynamically (e.g., `X/7` → `X/8`).
   - If a human leaves during an active vote, their vote (if any) is removed; if all remaining seated humans have already voted yes, the match starts immediately with bots filling the open seats.
   - If human joiners fill the room to full capacity (`N = 0`), the match starts immediately with zero bots without waiting for votes.
   - Server-spawned bots execute the exact same isolated `@cube4/shared` AI engine (`decideBotAction`, `sampleTurnDelayMs`, `sampleCutDelayMs`) as Offline Mode.
   - Whenever 0 active (`playing`) or spectating (`won` still attached) human sessions remain in an active match, the server immediately clears all turn and bot timers and deletes the room so no zombie bot-only matches run.
5. **Password Security**:
   - Store passwords in memory as salted SHA-256 hashes (`salt + crypto.scryptSync` or `crypto.createHash('sha256')` with per-room random 16-byte salt) and verify via `crypto.timingSafeEqual`.
   - Never log raw passwords in console output, error objects, or debug traces.

---

## 3. Server-Authoritative 20-Second Turn Timer

Each active `GameRoom` manages a single `NodeJS.Timeout | null` plus a monotonically increasing `turnEpoch: number`:

1. Whenever a match starts or a valid move/pass/elimination advances the turn (while `activePlayers.length >= 2`):
   - Clear any existing `turnTimer`.
   - Increment `turnEpoch++`.
   - Compute `turnDeadlineMs = Date.now() + config.turnDurationMs` (default `20_000 ms`).
   - Capture `expectedEpoch = turnEpoch` and schedule `setTimeout(() => this.onTurnTimeout(expectedEpoch), config.turnDurationMs)`.
2. Inside `onTurnTimeout(expectedEpoch)`:
   - Guard: `if (this.phase !== 'playing' || this.turnEpoch !== expectedEpoch) return;`
   - Execute `pass` atomically for `currentTurnPlayerId` with `reason: 'timeout'`, generating a uniform regular card (`0..63`), advancing the turn, starting the next timer, and broadcasting `turn_passed`.
3. On room completion or deletion: always `clearTimeout(this.turnTimer)` to prevent leaked handles.

---

## 4. Security, Validation & Abuse Protection

| Defense | Specification |
| --- | --- |
| **Schema Validation** | Every inbound JSON frame is parsed inside `try/catch` and validated with `@cube4/shared`'s discriminated `ClientMessageSchema` (`zod`). Invalid frames return structured `error` without crashing the server. |
| **Max Frame Size** | Configured directly on `WebSocketServer({ maxPayload: 8192 })` (8 KB). |
| **Per-Socket Rate Limiting** | Token bucket per connection: `capacity = 20` messages, `refillRate = 10` messages/second. Exceeding returns `RATE_LIMITED`; 3 consecutive violations close the socket with code `1008` (Policy Violation). |
| **Connection & Room Caps** | Configurable `MAX_CONNECTIONS` (default `2000`) and `MAX_ROOMS` (default `500`). Rejects excess connections with HTTP `503` or excess room creations with `SERVER_CAPACITY_REACHED`. |
| **Heartbeat Timeout** | Server pings every `15,000 ms`; sockets with no Pong within `30,000 ms` are terminated (`ws.terminate()`), triggering abnormal disconnect handling (`reason: 'disconnect'`). |
| **Slow-Consumer Backpressure** | Before sending a frame, check `ws.bufferedAmount <= 262_144` (256 KB). Sockets exceeding the threshold are closed as unresponsive to protect server memory. |
| **Nickname & Room Name Sanitization** | Strip leading/trailing whitespace; reject ASCII control characters (`\x00-\x1F`, `\x7F`) and zero-width abuse; enforce strict UTF-16 length caps (`nickname: 1..20`, `roomName: 1..32`). |

---

## 5. HTTP Endpoints & Admin System Broadcast

### 5.1 Public Health Endpoint (`GET /api/health`)
- Served on the primary HTTP server (shared with WebSocket `/ws` upgrade).
- Includes CORS header `Access-Control-Allow-Origin` controlled by `CORS_ORIGIN` (defaults to `*` for static website status polling).
- Response (`200 OK`, `application/json`):
  ```json
  {
    "status": "ok",
    "version": "2.0.0",
    "protocolVersion": 1,
    "uptimeSeconds": 12345,
    "onlinePlayers": 18,
    "activeRooms": 3,
    "waitingRooms": 2
  }
  ```

### 5.2 Admin Broadcast HTTP API
- Bound by default to **`127.0.0.1`** on a dedicated `ADMIN_PORT` (default `8081`), **AND** requires `Authorization: Bearer <ADMIN_TOKEN>` header (verified via `crypto.timingSafeEqual`). If `ADMIN_TOKEN` is unset in production, Admin write endpoints refuse requests with `503`.
- Endpoints:
  - `POST /admin/broadcast` — Body: `{ "message": "..." }` (1–500 chars). Persists the new item to `<DATA_DIR>/broadcasts.json`, appends it to the in-memory list, and immediately pushes `{ type: "system_broadcast", payload: { item } }` to all connected WebSocket clients. Returns `201 Created` with the created item.
  - `GET /admin/broadcasts` — Returns `{ broadcasts: SystemBroadcastItem[] }` ordered newest-to-oldest.
  - `DELETE /admin/broadcasts` — Clears all persisted broadcasts. Returns `{ cleared: number }`.
  - `DELETE /admin/broadcasts/:id` — Removes a specific broadcast by ID.
- **Persistence Behavior**:
  - Stored atomically (write temp file + `fs.rename`) in `<DATA_DIR>/broadcasts.json`.
  - Loaded on server startup.
  - Every newly connected client receives all active persisted broadcasts (newest-to-oldest) inside the initial `welcome` message.

### 5.3 Admin Broadcast CLI (`npm run broadcast`)
A lightweight Node.js CLI wrapper in `server/src/cli/broadcast.ts` communicating with the Admin HTTP API:
- `npm run broadcast -- send "Server maintenance in 10 minutes"`
- `npm run broadcast -- list`
- `npm run broadcast -- clear`
- Reads `ADMIN_URL` (default `http://127.0.0.1:8081`) and `ADMIN_TOKEN` from environment variables.

---

## 6. Configuration & Deployment

| Environment Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Bind address for public HTTP + WebSocket server |
| `PORT` | `8080` | Port for `/ws` and `/api/health` |
| `ADMIN_HOST` | `127.0.0.1` | Bind address for Admin HTTP API |
| `ADMIN_PORT` | `8081` | Port for Admin Broadcast API |
| `ADMIN_TOKEN` | *(required for admin writes)* | Secret Bearer token for Admin API |
| `CORS_ORIGIN` | `*` | Allowed CORS origin for `/api/health` |
| `TURN_DURATION_MS` | `20000` | Turn timeout in milliseconds |
| `MAX_CONNECTIONS` | `2000` | Maximum concurrent WebSocket clients |
| `MAX_ROOMS` | `500` | Maximum simultaneous rooms |
| `DATA_DIR` | `./server/data` | Directory for persistent `broadcasts.json` |
| `STATIC_WEBSITE_DIR` | *(optional)* | If set, serves `website/dist` at `/` (unified deployment mode) |
| `STATIC_PLAY_DIR` | *(optional)* | If set, serves `play/dist` at `/play/` (unified deployment mode) |

### Graceful Shutdown
On `SIGINT` / `SIGTERM`:
1. Stop accepting new WebSocket upgrades.
2. Clear all room timers and heartbeat intervals.
3. Send WebSocket close code `1001` (Going Away) to active clients.
4. Close HTTP & Admin servers cleanly within a 5-second grace timeout.

---

## 7. Server Testing Requirements (Phase 2)

Automated integration tests (Vitest + real local `ws` clients) MUST verify:
1. Full 2-player and 4-player match lifecycle (connect → create/join → deal → Match / Half-match / Cut / Pass → win & rankings → return to lobby).
2. Concurrent out-of-turn Cut race test (2+ sockets fire Cut simultaneously; deterministic ordering, no double card removal or turn corruption).
3. Self-Cut (same player plays two identical cards consecutively).
4. Last-card Half-match draws a card and does NOT win.
5. Server-authoritative turn timeout auto-Pass (using shortened `TURN_DURATION_MS` in test config) and verification that generated PASS card is always regular (`0..63`).
6. Password-protected room enforcement (`ROOM_PASSWORD_REQUIRED`, `ROOM_PASSWORD_INVALID`, hidden from `list_rooms`).
7. Abnormal disconnect during waiting vs. active match (proper `turnIndex` adjustment and last-standing winner detection).
8. Rate limiter rejection and oversized frame closing.
9. `GET /api/health` accuracy and Admin Broadcast persistence across server restart.
