# Cube4 Online — WebSocket Protocol Specification

> **Author**: FlashTeens  
> **Protocol Version**: `1`  
> **Transport**: Standard WebSocket (RFC 6455, `ws://` in local dev, `wss://` in production)  
> **Encoding**: UTF-8 JSON text frames, validated via `zod` schemas exported by `@cube4/shared`

---

## 1. Transport, Framing & Connection Lifecycle

1. **Endpoint**: `/ws` (configurable path; default `ws://localhost:8080/ws`).
2. **Frame Format**: Every application message is a single JSON object text frame:
   ```json
   {
     "type": "message_type",
     "requestId": "optional-client-correlation-id",
     "payload": { }
   }
   ```
   - `type`: Discriminator string (snake_case).
   - `requestId`: Optional string (`max 64 chars`) echoed back by the server on direct responses and errors so the client can correlate optimistic UI states or pending requests.
   - `payload`: Object matching the schema for `type` (empty `{}` when no fields are required).
3. **Payload Size Limit**: Maximum **8,192 bytes (8 KB)** per frame. Oversized frames terminate the connection with WebSocket close code `1009` (Message Too Big).
4. **Heartbeat**:
   - Server sends RFC 6455 **Ping** frames every **15 seconds**.
   - Clients failing to answer with a **Pong** within **30 seconds** are forcefully closed and treated as an abnormal disconnect (`reason: 'disconnect'`).
5. **Session Lifecycle**:
   - Upon WebSocket upgrade, the server assigns a unique monotonically increasing numeric `playerId` (`1, 2, 3, ...`) and immediately pushes `welcome` (including any active persistent system broadcasts ordered newest-to-oldest).
   - A player's connection transitions through four states:
     - `LOBBY` → connected, not in a room. May set nickname, list rooms, create room, or join room.
     - `WAITING` → inside a room that has not yet reached capacity. May leave back to `LOBBY` or update nickname.
     - `PLAYING` → inside an active match. Nickname is locked. May `play_card`, `pass_turn`, or `give_up`.
     - `POST_GAME` → match finished (or player already won/forfeited while observing or viewing results). May send `leave_room` to return to `LOBBY` without disconnecting!

---

## 2. Shared Data Structures

```ts
export type PlayerStatus = 'waiting' | 'playing' | 'won' | 'forfeited' | 'lost';

export interface PublicPlayerInfo {
  id: number;
  nickname: string | null;
  cardCount: number;         // 0..N during game; 0 while waiting
  status: PlayerStatus;
  rank: number | null;       // 1..maxPlayers once decided, else null
  isBot?: boolean;           // true for AI-controlled seats (online fill-with-bots & offline)
  botIndex?: number;         // 1-based bot number for localized display (e.g., "🤖 Bot 1")
}

export interface RoomSummary {
  roomName: string;
  capacity: number;          // 2..20
  playerCount: number;       // 1..(capacity-1)
  createdAt: number;         // epoch ms
}

export interface BotFillVoteState {
  active: boolean;           // true once server wait timer opens AI bot-fill voting
  agreedPlayerIds: number[]; // Player IDs who have locked in an "Agree" vote
}

export interface RoomSnapshot {
  roomName: string;
  capacity: number;
  hasPassword: boolean;
  phase: 'waiting' | 'playing' | 'finished';
  botVote?: BotFillVoteState;  // Present in waiting phase to track system-triggered bot-fill vote
  players: PublicPlayerInfo[]; // Ordered counterclockwise by seat index
  tableCard: number | null;    // 0..63 or null when table is empty
  tableCardWasWild: boolean;
  currentTurnPlayerId: number | null;
  turnDeadlineMs: number | null; // Server epoch ms when 20s timer expires
  turnDurationMs: number;        // 20000
}

export interface SystemBroadcastItem {
  id: string;
  message: string;
  createdAt: number; // epoch ms
}
```

---

## 3. Client-to-Server (C2S) Messages

| `type` | Allowed States | Payload Schema | Description |
| --- | --- | --- | --- |
| `set_nickname` | `LOBBY`, `WAITING` | `{ nickname: string }` (trimmed, 1–20 chars, no control chars; or `""` to clear) | Sets or updates the player's display nickname. Broadcast to room peers if in `WAITING`. |
| `list_rooms` | `LOBBY` | `{ search?: string }` (optional filter, max 40 chars) | Requests all currently open, non-password waiting rooms. |
| `create_room` | `LOBBY` | `{ roomName: string, capacity: number, password?: string }` | Atomically creates a room and seats the creator. `roomName`: trimmed 1–32 chars; `capacity`: integer `2..20`; `password`: optional, if provided must be `6..32` chars. |
| `join_room` | `LOBBY` | `{ roomName: string, password?: string }` | Joins an existing waiting room by exact trimmed name. If password-protected and omitted, server returns `ROOM_PASSWORD_REQUIRED`. |
| `leave_room` | `WAITING`, `POST_GAME` | `{}` | Leaves the waiting room (or exits post-game summary) and returns the socket to `LOBBY` without disconnecting. |
| `vote_fill_bots` | `WAITING` (when `botVote.active === true`) | `{}` | Locks in the player's vote to fill all remaining open seats with AI bots. Once all currently seated humans agree, the server immediately adds bots (`isBot: true`) and starts the match. Returns `BOT_VOTE_NOT_OPEN` if sent before the server opens voting. |
| `play_card` | `PLAYING` | `{ handCardCode: number, declaredCardCode?: number }` | Plays a card from hand. `handCardCode` is `0..63` (regular) or `64` (WILD). If `handCardCode === 64`, `declaredCardCode` (`0..63`) is **required**. |
| `pass_turn` | `PLAYING` | `{}` | Voluntarily passes on your own turn. |
| `give_up` | `PLAYING` | `{}` | Voluntarily forfeits the current match (assigned `nextLoserRank--`). Moves player to `POST_GAME` (connection stays open). |
| `request_sync` | `WAITING`, `PLAYING`, `POST_GAME` | `{}` | Requests a full authoritative `state_sync` snapshot (plus private `yourHand`). |

### Reserved Post-MVP C2S Types
- `quick_start`: `{ preferredMinPlayers?: number, preferredMaxPlayers?: number }` (returns `UNSUPPORTED_FEATURE` in v2.0).
- `chat_send`: `{ text: string }` (returns `UNSUPPORTED_FEATURE` in v2.0).

---

## 4. Server-to-Client (S2C) Messages

### 4.1 Connection & Lobby Messages

| `type` | Recipients | Payload |
| --- | --- | --- |
| `welcome` | Connecting client | `{ playerId: number, protocolVersion: 1, serverVersion: string, turnDurationMs: 20000, broadcasts: SystemBroadcastItem[] }` |
| `nickname_updated` | Requester | `{ nickname: string \| null }` |
| `player_nickname_changed` | Room peers | `{ playerId: number, nickname: string \| null }` |
| `room_list` | Requester | `{ rooms: RoomSummary[], totalCount: number }` |
| `room_joined` | Creator / Joiner | `{ room: RoomSnapshot, isCreator: boolean }` |
| `room_player_joined` | Other room members | `{ player: PublicPlayerInfo, playerCount: number, botVote?: BotFillVoteState }` (preserves existing votes as denominator increases) |
| `room_player_left` | Other room members | `{ playerId: number, playerCount: number, botVote?: BotFillVoteState }` (removes leaver's vote; triggers bot-fill start if remaining players are unanimous) |
| `bot_vote_updated` | All waiting room members | `{ active: boolean, agreedPlayerIds: number[], newlyOpened?: boolean }` (pushed when wait timer opens voting or when a player agrees) |
| `left_room` | Requester | `{}` (confirms return to `LOBBY`) |
| `system_broadcast` | All connected clients | `{ item: SystemBroadcastItem }` (live push from Admin API) |

### 4.2 Gameplay Messages

| `type` | Recipients | Payload |
| --- | --- | --- |
| `game_started` | Each room member (personalized `yourHand`) | `{ room: RoomSnapshot, yourHand: number[] }` |
| `card_played` | Each room member (`drawnCardCode` included **ONLY** for `actorId`) | `{ actorId: number, action: 'match' \| 'half_match' \| 'cut', playedCardCode: number, wasWild: boolean, actorCardCount: number, drawnCardCode?: number, nextTurnPlayerId: number \| null, turnDeadlineMs: number \| null, winnerRank?: number, interceptedPlayerId?: number \| null }` |
| `turn_passed` | All room members | `{ actorId: number, reason: 'manual' \| 'timeout', generatedCardCode: number, nextTurnPlayerId: number, turnDeadlineMs: number }` |
| `player_eliminated` | All room members | `{ playerId: number, reason: 'give_up' \| 'disconnect', rank: number, nextTurnPlayerId: number \| null, turnDeadlineMs: number \| null }` |
| `game_over` | All room members | `{ rankings: Array<{ playerId: number, nickname: string \| null, rank: number, outcome: 'won' \| 'lost' \| 'forfeited', isBot?: boolean, botIndex?: number }>, lastStandingWinnerId?: number }` |
| `state_sync` | Requester | `{ room: RoomSnapshot, yourHand: number[] }` |
| `error` | Requester | `{ code: ErrorCode, messageKey: string, params?: Record<string, string \| number> }` |

> **Security Note on `card_played`**: The server MUST NEVER send `drawnCardCode` to any player other than `actorId`. Other room members receive `actorCardCount` (so they can update the wheel icon) without seeing the drawn card's identity.

> **Audio/FX Hint (`interceptedPlayerId`)**: On a `cut` action, `interceptedPlayerId` records who held the turn immediately before the Cut (may be `null` or equal to `actorId` on a self-Cut). This lets clients accurately trigger the distinct "you were Cut" (`PC` vs `TC`) sound effect and banner!

---

## 5. Error Code Catalog (`ErrorCode`)

| Error Code | Trigger Condition |
| --- | --- |
| `INVALID_JSON` | Frame is not valid UTF-8 JSON. |
| `INVALID_PAYLOAD` | Message fails `zod` schema validation (missing/malformed fields). |
| `INVALID_STATE` | Command is not allowed in the player's current lifecycle state. |
| `RATE_LIMITED` | Socket exceeded message rate limit. |
| `INVALID_NICKNAME` | Nickname violates length or character rules. |
| `ROOM_NAME_TAKEN` | A room with the same exact name already exists. |
| `ROOM_NOT_FOUND` | Target room does not exist (or was deleted after everyone left). |
| `ROOM_FULL` | Target room has already started playing. |
| `ROOM_PASSWORD_REQUIRED` | Target room has a password and client did not supply one (client prompts password dialog). |
| `ROOM_PASSWORD_INVALID` | Supplied password does not match the room's password (client plays `BF` SFX). |
| `SERVER_CAPACITY_REACHED` | Server reached configured max rooms limit. |
| `INVALID_TURN` | Player tried to Match, Half-match, or Pass out of turn. |
| `INVALID_CARD` | Player's card has 0 common features with `tableCard` on their turn. |
| `CARD_NOT_IN_HAND` | Played card (or WILD card) is not in the player's current hand. |
| `WILD_DECLARATION_REQUIRED` | Played a WILD card without a valid `declaredCardCode` (`0..63`). |
| `BOT_VOTE_NOT_OPEN` | Player sent `vote_fill_bots` before the waiting room's bot-fill vote prompt was opened by the server. |
| `UNSUPPORTED_FEATURE` | Reserved Post-MVP command invoked in v2.0. |
| `INTERNAL_ERROR` | Unexpected server invariant violation. |

---

## 6. Key Protocol Flows

### 6.1 Room Creation, Joining & Match Start

```mermaid
sequenceDiagram
    participant A as Player A (Creator)
    participant S as Cube4 Server
    participant B as Player B (Joiner)

    A->>S: WS Connect (/ws)
    S-->>A: welcome (playerId=1, broadcasts)
    A->>S: create_room { roomName: "Fun", capacity: 2 }
    S-->>A: room_joined (phase="waiting", isCreator=true)

    B->>S: WS Connect (/ws)
    S-->>B: welcome (playerId=2, broadcasts)
    B->>S: list_rooms {}
    S-->>B: room_list ([{ roomName: "Fun", capacity: 2, playerCount: 1 }])
    B->>S: join_room { roomName: "Fun" }
    S-->>B: room_joined (phase="playing", isCreator=false)
    S-->>A: room_player_joined (player=2)
    S-->>A: game_started (room, yourHand=[...4 cards...])
    S-->>B: game_started (room, yourHand=[...4 cards...])
```

### 6.2 Concurrent Out-of-Turn Cut Resolution

```mermaid
sequenceDiagram
    participant B as Player B (Has Cut Card)
    participant C as Player C (Has Cut Card)
    participant S as Server (Atomic Event Loop)
    participant A as Player A (Current Turn)

    Note over S: tableCard = Blue Diamond 1, turn = A
    par Simultaneous Cut Attempts
        B->>S: play_card { handCardCode: Blue Diamond 1 }
        C->>S: play_card { handCardCode: Blue Diamond 1 }
    end

    Note over S: Frame from B dequeues first -> executes atomically
    Note over S: B's card matches 3/3 -> CUT! tableCard stays Blue Diamond 1, turn advances after B
    S-->>A: card_played (actor=B, action="cut", intercepted=A)
    S-->>B: card_played (actor=B, action="cut")
    S-->>C: card_played (actor=B, action="cut")

    Note over S: Frame from C dequeues next -> STILL matches 3/3 on Blue Diamond 1!
    Note over S: Valid chained CUT by C! Turn advances after C
    S-->>A: card_played (actor=C, action="cut")
    S-->>B: card_played (actor=C, action="cut")
    S-->>C: card_played (actor=C, action="cut")
```

### 6.3 20-Second Timeout Auto-Pass

```mermaid
sequenceDiagram
    participant S as Server (Room Timer)
    participant A as Player A (Current Turn)
    participant B as Player B

    Note over S: turnDeadlineMs reached (20s elapsed with no valid play/pass)
    Note over S: Atomic timeout handler generates random regular card (0..63)
    S-->>A: turn_passed (actor=A, reason="timeout", generatedCardCode, next=B, turnDeadlineMs)
    S-->>B: turn_passed (actor=A, reason="timeout", generatedCardCode, next=B, turnDeadlineMs)
```
