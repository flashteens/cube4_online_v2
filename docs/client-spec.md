# Cube4 Online — Game Client Specification (`play/`)

> **Author**: FlashTeens  
> **Package**: `@cube4/play` (Entry Point 2)  
> **Stack**: React + TypeScript + Vite + Tailwind CSS + HTML5 2D Canvas + Web Audio API

---

## 1. Hybrid Rendering Architecture

The game client cleanly separates **high-frequency game rendering** from **structured UI controls**:

1. **HTML5 2D Canvas Layer (`src/canvas/`)**:
   - Runs a smooth `requestAnimationFrame` loop (60 FPS target) with automatic HiDPI scaling (`dpr = Math.min(window.devicePixelRatio || 1, 2)`).
   - Owns all tabletop visuals and animations:
     - **2.5D Rotating Player Wheel** (perspective turntable, standees, card-count badges, active turn pointer, drag inertia).
     - **Fan-Arranged Player Hand** (smooth arc layout, hover/touch elevation, WILD card 4-frame color crossfade).
     - **Table Card Pile & Flight Animations** (card throwing arcs from hand or wheel seat, PASS card drop-in).
     - **Action Callouts & FX** (Match / Half-match / Cut / Pass banners, CUT pulsing border flash, 10-second countdown & Time's Up starburst explosion).
2. **React HUD Overlay Layer (`src/ui/`)**:
   - Handles accessible, responsive interactive UI:
     - Top status bar (`ID / Nickname`, `Room Name`, `Player Count`), Bottom bar (`SFX / BGM` mute buttons, `Language Switcher zh-TW/en`, `Version / Greeting`).
     - Title screen, Online Lobby (Nickname editor, Create Room form, Public Room Browser, Join by Name, Custom Server URL settings), Waiting Room (player count & live join/leave marquee), Offline Setup (2–20 players).
     - Modals & Overlays: Password prompt, WILD Card Transformation Picker, Pause Overlay (Offline Mode), Surrender Confirmation Dialog, Post-Game Ranking Summary, Toast Queue (blue info toasts + red System Broadcast toasts).
3. **Unified Transport Abstraction (`src/transport/`)**:
   - Both **Online Mode** and **Offline Mode** implement the exact same `IGameTransport` interface emitting identical protocol events (`docs/protocol.md`):
     - `WebSocketTransport`: connects to configured `ws://` / `wss://` server.
     - `OfflineVirtualServer`: runs locally in-browser using `@cube4/shared`'s rule engine and independent AI bots (human player ID = `0`, bots = `1..N-1`), plus pause/resume timer freezing.

---

## 2. Screen & Scene Flow

```mermaid
flowchart LR
    TITLE["Title Screen<br/>(Online / Offline / Server Settings)"]
    LOBBY["Online Lobby<br/>(Nickname / Create / Browse / Join)"]
    WAITING["Waiting Room<br/>(Player Count & Marquee)"]
    OFFLINE_SETUP["Offline Setup<br/>(2–20 Players & Nickname)"]
    MATCH["Active Match<br/>(2.5D Wheel + Fan Hand + Table)"]
    PAUSE["Pause Overlay<br/>(Offline Only)"]
    SUMMARY["Post-Game Summary<br/>(Rankings & Return)"]

    TITLE -->|"Online Mode"| LOBBY
    TITLE -->|"Offline Mode"| OFFLINE_SETUP
    LOBBY -->|"create_room / join_room (not full)"| WAITING
    LOBBY -->|"join_room (fills room)"| MATCH
    WAITING -->|"Full -> game_started"| MATCH
    WAITING -->|"Leave"| LOBBY
    OFFLINE_SETUP -->|"Start Game"| MATCH
    MATCH <-->|"X button (Offline)"| PAUSE
    MATCH -->|"Win / Lose / Surrender"| SUMMARY
    SUMMARY -->|"Return to Lobby (Online)"| LOBBY
    SUMMARY -->|"Play Again / Title (Offline)"| OFFLINE_SETUP
```

---

## 3. Responsive Layout & Tabletop Geometry

### 3.1 Desktop & Landscape Viewport (Primary Layout)
- **Top Header Bar (~10% height)**: Player ID & Nickname (left), Room Name (center), Total Players (right).
- **Upper Arena (~42% height)**: Full-width interactive **2.5D Rotating Player Wheel** on a deep space-navy backdrop (`#02052E` → `#080D4A`). When dragging/hovering the wheel, a subtle corner inspector card shows the focused seat's full ID, nickname, remaining card count, and status/rank.
- **Lower Play Tray (~40% height)**: Rounded emerald-tinted tabletop frame (`#2B5B2C` / `#3D7A3F` border glow) containing:
  - **Left (~44%)**: Fan-arranged hand cards (click/tap to play).
  - **Center (~22%)**: **PASS** pill button + **10-Second Countdown** indicator above/over it + **Time's Up!!** explosion anchor.
  - **Right (~34%)**: Current **Table Card** (`5:8` aspect ratio, subtle drop shadow & WILD shimmer badge if played via WILD).
  - **Top-Right Corner of Tray**: Circular red **`X`** button (Pause in Offline Mode; Surrender confirmation in Online Mode). **Layering Rule**: The `X` button MUST always sit at a higher z-index than the CUT border flash animation so it is never obscured.
- **Bottom Footer Bar (~8% height)**: Independent **SFX Mute** and **BGM Mute** circular toggle buttons (left), Language toggle (`繁中 / EN`), and Player Greeting / `Cube4 Online by FlashTeens` version label (right).

### 3.2 Mobile Portrait Viewport (`< 640px` width)
- Automatically adapts into a clean vertical stack:
  1. Compact Top Status Bar
  2. Interactive 2.5D Wheel (touch-draggable horizontally)
  3. Middle Row: Table Card + PASS Button + Countdown + `X` Button
  4. Bottom Area: Thumb-friendly Fan Hand with touch-preview lift before release (or single tap to play)
  5. Compact Footer Bar (Mute + Language)
- All text inputs (Nickname, Room Name, Password, Custom Server URL) live in native React modal forms so mobile virtual keyboards never obscure the input field.

---

## 4. 2.5D Rotating Player Wheel Specification

The Player Wheel renders $N$ players ($2 \le N \le 20$) seated **counterclockwise** around an elliptical 3D turntable using pure 2D Canvas projection:

### 4.1 Projection Math
- Let `mySeatIndex` be the local player's seat index, and `userAngleOffset` be the drag-controlled rotation offset (default `0`, placing the local player at front-center $\phi = 0$).
- For each player $i \in [0, N-1]$, compute relative angular position:
  $$\phi_i = \text{userAngleOffset} + \frac{2\pi (i - \text{mySeatIndex})}{N}$$
  (Direction: increasing seat index moves **counterclockwise** from the viewer's perspective: front → right → back → left → front.)
- Elliptical coordinates around wheel center $(c_x, c_y)$ with horizontal radius $R_x$ and vertical tilt radius $R_y \approx 0.24 R_x$:
  - Depth $z_i = \cos(\phi_i) \in [-1, +1]$ (`+1` = closest front, `-1` = farthest back)
  - Screen X: $x_i = c_x + R_x \sin(\phi_i)$
  - Screen Y: $y_i = c_y + R_y \cos(\phi_i)$
  - Perspective scale: $s_i = 0.62 + 0.38 \cdot \frac{z_i + 1}{2}$
  - Horizontal foreshortening (card-standee yaw): `scaleX = Math.max(0.18, Math.abs(Math.cos(phi_i)))` (optionally clamped slightly higher than `0` so even 5-player side angles remain recognizable while still inviting rotation!).
- **Painter's Algorithm**: Sort all standees ascending by $z_i$ (back-to-front) before drawing each frame.
- **Turntable Base**: Draw a glowing indigo-cyan elliptical disc textured with radial Cube4 markings and a **central directional arrow** rotating smoothly toward `currentTurnPlayerId`'s angle $\phi_{\text{turn}}$.

### 4.2 Standee Visual States
- **Local Player (`self`)**: Shorter yellow-green pedestal displaying own ID/label so it never blocks opponents across the table.
- **Active Opponent**: Vertical purple-blue standee (`_BACK.png` motif) displaying ID/nickname oval at top and a color-coded **card-count icon**:
  - `4+` cards: bright emerald/teal multi-card icon
  - `3` cards: lime-green 3-card icon
  - `2` cards: warm yellow 2-card icon
  - `1` card: glowing orange-red single-card alert icon (with subtle pulse!)
- **Won Player**: Dimmed grey badge with **Crown** icon + rank label (`#1`, `#2`, ...).
- **Forfeited / Lost Player**: Dimmed grey badge with **`X`** icon.

### 4.3 Drag Interaction & Audio
- Pointer down on wheel canvas → plays `HP` SFX, starts tracking horizontal delta $\Delta x \rightarrow \Delta \theta$.
- While rotating, accumulate angular travel $|\Delta \theta_{\text{accum}}|$: every **`5 degrees`** ($\frac{\pi}{36}$ rad), trigger `HD` tick SFX.
- Pointer up → plays `HR` SFX and applies smooth exponential angular damping (inertia) until resting.
- Double-click / "Reset View" button smoothly eases `userAngleOffset` back to `0`.

---

## 5. Hand, WILD Picker, Animations & Toasts

### 5.1 Fan-Arranged Hand
- Cards (`750 × 1200`, `5:8` ratio) fan from a virtual pivot below the hand tray:
  - Total angular span adapts dynamically: e.g. `span = Math.min(36°, (hand.length - 1) * 9°)` so 2–4 cards are comfortably spaced while 8+ cards remain clickable.
  - Hovering/focusing a card smoothly translates it upward by `18px` and highlights its outline.
  - **In-Flight Lock**: Clicking a card marks that card slot as `pending` until the server returns `card_played` or `error`, preventing duplicate rapid clicks from desynchronizing client hand state.
  - **WILD Card Animation**: Any WILD card in hand continuously cycles through `_WILD-RO.png`, `_WILD-YO.png`, `_WILD-GO.png`, and `_WILD-BO.png` using smooth alpha crossfading (`600 ms` per transition, `2.4 s` full loop).

### 5.2 WILD Card Transformation Picker
- Clicking a WILD card opens a compact modal/popover over the play tray and plays `WA` SFX.
- Player selects **Color** (Red / Yellow / Green / Blue) → **Border Shape** (Circle ○ / Square □ / Diamond ◇ / Empty ╳) → **Number** (1 / 2 / 3 / 4), with `WC` SFX on step selection.
- Displays a live **Rule Preview Pill** comparing the selected target against the current table card:
  - `Cut (3/3)` — green/gold highlight (available even out of turn!)
  - `Match (2/3)` — blue highlight (no draw)
  - `Half-match (1/3)` — amber warning (draws 1 card)
  - `No Match (0/3)` — red disabled state (cannot play)
- Confirming plays `KW` SFX and sends `play_card { handCardCode: 64, declaredCardCode }`. Pressing `Esc` or Cancel closes without playing.

### 5.3 Action Animations & Countdown FX
- **Card Flight**: Played card animates smoothly (`220 ms`, ease-out cubic) from the hand slot (for self) or from the actor's projected wheel position (for opponents) onto the Table Card slot.
- **Action Callouts**: Floating animated banner near center (`Match!` / `連貫`, `Half-match +1` / `半連貫`, `CUT!!`, `PASS`).
- **CUT Flash**: When a Cut occurs, the play tray border pulses brightly (`450 ms`) — rendered strictly below the `X` button layer.
- **10-Second Countdown & Time's Up**:
  - Computed from server-provided `turnDeadlineMs` (with clock-skew offset captured on `welcome` / `game_started`).
  - When it is your turn and remaining time $\le 10\text{s}$:
    - `10..4s`: Animated circular badge showing remaining integer seconds (`DT` every second, plus `DF` at `5s` and `4s`).
    - `3, 2, 1s`: Enlarged pulsing red-gold urgent badge (`D3`, `D2`, `D1` respectively, alongside `DT`).
    - `0s` (on `turn_passed` with `reason: 'timeout'`): Starburst explosion graphic with `"Time's Up!!"` banner rendered over the PASS button + `D0` explosion SFX.

### 5.4 Toast Queue & Marquee
- FIFO queue displayed near the bottom of the play tray:
  - **Normal Info / Error Toast**: Blue gradient pill.
  - **System Broadcast Toast**: Crimson-red gradient pill (`RI` SFX).
- **Overflow Marquee**: If text exceeds toast width, it smoothly scrolls horizontally once across the box, then holds for `2.5s` before shrinking away (`200ms`).
- Clicking/tapping a visible toast dismisses it immediately; urgent same-priority replacement clears the current toast cleanly.
- Entering a room clears any lingering lobby error toasts immediately.

### 5.5 Keyboard Shortcuts & Dialogs
- `Esc` closes active modals/dialogs (Cancel) or toggles Pause in Offline Mode.
- Confirm / Cancel dialogs (e.g., Surrender confirmation in Online Mode) support `Enter` / `Esc`.

---

## 6. Audio Engine Specification (BGM & 38 SFX)

### 6.1 Dual-Layer Synchronized BGM
Two original `.mp3` tracks authored by **FlashTeens** in `bgm/`:
- `init`: `cube4_intro_bgm.mp3`
- `whole`: `cube4_bgm.mp3`

Both tracks are decoded into `AudioBuffer`s and started simultaneously at the exact same `AudioContext.currentTime` with `loop = true`, each routed through its own `GainNode` into a master BGM `GainNode`:

| Game Stage | `init` Gain | `whole` Gain | Effect |
| --- | --- | --- | --- |
| Title Screen / Disconnected | `1.0` | `0.0` | Intro theme solo |
| Online Lobby / Room Setup / Waiting / Offline Setup | `0.0` | `1.0` | Main groove solo |
| Active Match (Online & Offline) | `1.0` | `1.0` | Full synchronized dual-layer harmony |
| Offline Paused | `0.35` | `0.35` | Softened ducked mix |

- Stage transitions crossfade smoothly over `350 ms` via `linearRampToValueAtTime`.
- BGM and SFX mute toggles are independent and persisted in `localStorage` (`cube4.audio.bgmMuted`, `cube4.audio.sfxMuted`).
- Browser autoplay policy: `AudioContext` initializes/resumes on the first pointer or keyboard gesture.

### 6.2 Complete 38-SFX Catalog

All 38 SFX are loaded uniformly as `.mp3` files from `assets/sfx/` into decoded `AudioBuffer`s for zero-latency polyphonic playback:

| Code | File | Source | Trigger Condition |
| --- | --- | --- | --- |
| `BF` | `_bf.mp3` | **Synthesized** | Room password incorrect (`ROOM_PASSWORD_INVALID`) |
| `D0` | `_d0.mp3` | **Synthesized** | 20s turn timer expired (Time's Up explosion) |
| `D1` | `_d1.mp3` | Existing | Countdown hits 1 second remaining |
| `D2` | `_d2.mp3` | Existing | Countdown hits 2 seconds remaining |
| `D3` | `_d3.mp3` | Existing | Countdown hits 3 seconds remaining |
| `DF` | `_df.mp3` | Existing | Countdown hits 5 seconds or 4 seconds remaining |
| `DT` | `_dt.mp3` | Existing | Countdown tick once per second from 10s down to 1s |
| `EA` | `_ea.mp3` | Existing | Another player joins your waiting room (`room_player_joined`) |
| `EJ` | `_ej.mp3` | Existing | You successfully join a waiting room (`room_joined`, non-creator) |
| `EL` | `_el.mp3` | Existing | Another player leaves your waiting room (`room_player_left`) |
| `EM` | `_em.mp3` | Existing | You successfully create a room (`room_joined`, creator) |
| `HD` | `_hd_hit_low.mp3` *(normalized from `_hd hit_low.mp3`)* | Existing | Rotating the 2.5D Player Wheel (fires every 5° of rotation) |
| `HP` | `_hp_hit_med.mp3` *(normalized from `_hp hit_med.mp3`)* | Existing | Pointer down on the 2.5D Player Wheel |
| `HR` | `_hr.mp3` | **Synthesized** | Pointer up / release on the 2.5D Player Wheel |
| `KB` | `_kb.mp3` | Existing | Standard UI button click |
| `KG` | `_kg.mp3` | Existing | Clicking/playing a regular card from your hand |
| `KP` | `_kp.mp3` | Existing | Pausing the game in Offline Mode |
| `KW` | `_kw.mp3` | Existing | Confirming and playing a WILD card from the WILD picker |
| `PC` | `_pc.mp3` | Existing | It was your turn, another player Cut you, and the turn moved to someone else |
| `PK` | `_pk.mp3` | Existing | Another player plays a **Match** |
| `PL` | `_pl.mp3` | **Synthesized** | Another player forfeits/disconnects while ≥ 2 active players remain |
| `PN` | `_pn.mp3` | **Synthesized** | Another player wins while ≥ 2 active players remain |
| `PP` | `_pp.mp3` | **Synthesized** | Another player executes **Pass** |
| `PS` | `_ps.mp3` | Existing | Another player plays a **Half-match** |
| `RI` | `_ri.mp3` | Existing | Receiving a System Broadcast alert |
| `SP` | `_sp.mp3` | Existing | Match starts and another player goes first |
| `SY` | `_sy.mp3` | Existing | Match starts and **you** go first (plays together with `TY`) |
| `TC` | `_tc.mp3` | Existing | (a) Another player Cut you while it was your turn, yet turn still lands back on you; OR (b) Anyone Cuts during another player's turn |
| `TY` | `_ty.mp3` | **Synthesized** | It becomes your turn (gong/chime; **immediately stopped** if you play a card right away!) |
| `WA` | `_wa.mp3` | Existing | Opening the WILD card transformation picker |
| `WC` | `_wc.mp3` | Existing | Stepping/changing selection inside the WILD card picker |
| `YC` | `_yc.mp3` | Existing | You successfully execute a **Cut** |
| `YI` | `_yi.mp3` | Existing | (a) Invalid card play / invalid turn; OR (b) Lobby error (room exists, not found, full) |
| `YK` | `_yk.mp3` | Existing | You successfully play a **Match** |
| `YL` | `_yl.mp3` | Existing | Another player wins and you become the last-place loser |
| `YN` | `_yn.mp3` | Existing | You win (empty hand with no draw, or last standing after opponent forfeit) |
| `YP` | `_yp.mp3` | Existing | You execute **Pass** |
| `YS` | `_ys.mp3` | Existing | You successfully play a **Half-match** |

> **Filename Normalization Note**: During Phase 2 asset preparation, copy the existing 31 SFX into `play/public/assets/sfx/` using clean lowercase URL-safe filenames (`_hd_hit_low.mp3`, `_hp_hit_med.mp3`, etc.) while keeping root `sfx/` intact or consistently mapped.

### 6.3 Synthesis Specification for the 7 Generated `.mp3` SFX

A reproducible Node.js synthesis script (`scripts/synthesize-sfx.ts`) generates clean, original PCM waveforms and encodes them to standard `.mp3` (44.1 kHz, 128 kbps) so the client loads all 38 cues identically:

| File | Musical / Acoustic Design | Duration |
| --- | --- | --- |
| `_bf.mp3` | Low descending dissonant buzzer (`220 Hz → 155 Hz` sawtooth + square through low-pass filter, 2 short pulses) — unmistakable wrong-password feedback. | `0.42 s` |
| `_d0.mp3` | Punchy Time's Up explosion: layered white/pink noise burst with exponential low-pass sweep (`1800 Hz → 90 Hz`) + sub-bass pitch drop (`130 Hz → 32 Hz`). | `0.85 s` |
| `_hr.mp3` | Crisp wooden/mechanical release click (higher pitch complement to `_hp_hit_med.mp3`: short damped bandpass noise + `620 Hz` transient pop). | `0.12 s` |
| `_pl.mp3` | Subtle downward melancholic 3-note chime (`E4 → C4 → A3`, soft triangle + sine decay) signaling another player forfeited. | `0.55 s` |
| `_pn.mp3` | Bright celebratory upward arpeggio (`C5 → E5 → G5 → C6`, bell-like FM shimmer) signaling another player won a seat. | `0.65 s` |
| `_pp.mp3` | Soft airy swoosh + neutral wooden knock (filtered noise sweep `400 → 1200 → 300 Hz` + soft `330 Hz` tap) signaling another player passed. | `0.32 s` |
| `_ty.mp3` | Iconic resonant turn-start gong / brass bell chime (`293.66 Hz` D4 fundamental + inharmonic metallic partials `1.0, 2.0, 2.76, 4.07`, sharp strike envelope with warm decay — cleanly cancellable via `AudioBufferSourceNode.stop()` when the player moves immediately). | `1.15 s` |

---

## 7. Internationalization (i18n) & Settings

- **Supported Locales in v2.0**:
  - `zh-TW` (Traditional Chinese)
  - `en` (English — strictly using official Cube4 terminology from `docs/game-rules.md`)
- **Locale Detection & Persistence**:
  - Reads `localStorage.getItem('cube4.locale')`; if unset, checks `navigator.language` (`zh*` → `zh-TW`, else `en`).
  - Instant live switching without losing WebSocket connection or mid-game state.
- **Extensibility**:
  - Locale files live under `play/src/i18n/locales/{locale}.json` with a single registry in `play/src/i18n/index.ts`. Adding a new language requires only adding a JSON file and registering its metadata.
- **Custom Server URL Setting**:
  - Accessible from the Title Screen ("Server Settings" / `伺服器設定`).
  - Defaults to `VITE_DEFAULT_WS_URL` (or same-origin `ws(s)://<host>/ws`).
  - Persists custom URL in `localStorage` (`cube4.customWsUrl`) with a one-click "Reset to Default" button and URL format validation (`ws://` or `wss://`).
- **Offline & Post-Game Wording Polish**:
  - Winning shows celebratory rank phrasing (`恭喜您得到第 1 名！` / `Congratulations! You finished #1!`).
  - Surrendering or finishing last uses encouraging wording (`您已經退出了這局遊戲。下次請再接再厲！` / `You have forfeited this match. Better luck next time!`, and `您得到第 N 名。下次請再接再厲！` / `You finished #N. Better luck next time!`).
