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
- **Upper Arena (~42% height)**: Full-width interactive **2.5D Rotating Player Wheel** on a deep space-navy backdrop (`#02052E` → `#080D4A`). Hovering any standee or dragging the wheel displays a rich contextual player info card showing the player's full nickname, numeric ID, remaining card count, and status/rank.
- **Lower Play Tray (~40% height)**: Rounded emerald-tinted tabletop frame (`#2B5B2C` / `#3D7A3F` border glow; intensifies with a golden-lime pulse when it is your turn) containing:
  - **Left (~44%)**: Fan-arranged hand cards (click/tap to play).
  - **Center (~22%)**: **PASS** pill button + **10-Second Countdown** indicator above/over it + **Time's Up!!** explosion anchor.
  - **Right (~34%)**: Current **Table Card** (`5:8` aspect ratio, subtle drop shadow & WILD shimmer badge if played via WILD).
  - **Top-Right Corner of Tray**: Circular red **`X`** button (Pause in Offline Mode; Surrender confirmation in Online Mode). **Layering Rule**: The `X` button MUST always sit at a higher z-index than the CUT border flash animation so it is never obscured.
- **Large Desktop Scaling (`viewportWidth > 1000px`, e.g., `1920 × 900`)**:
  - Compact/medium viewports (`<= 1000px`) preserve the balanced responsive proportions.
  - On wide desktop monitors (`> 1000px`), hand cards, table card, fan spacing, PASS button, and countdown graphics scale generously (up to ~88% of tray height / ~320–340 px card height and enlarged PASS button typography) for crisp readability and effortless clicking.
- **Bottom Footer Bar (~8% height)**: Independent **SFX Mute** and **BGM Mute** circular toggle buttons (left), Language toggle (`繁中 / EN`), and Player Greeting / `Cube4 Online by FlashTeens` version label (right).

### 3.2 Mobile Portrait Viewport (`< 640px` width)
- Automatically adapts into a clean vertical stack:
  1. Compact Top Status Bar
  2. Interactive 2.5D Wheel (touch-draggable horizontally)
  3. Middle Row: Table Card + PASS Button + Countdown + `X` Button
  4. Bottom Area: Thumb-friendly Fan Hand with touch-preview lift before release (or single tap to play)
  5. Compact Footer Bar (Mute + Language)
- All text inputs (Nickname, Room Name, Password, Custom Server URL) live in native React modal forms so mobile virtual keyboards never obscure the input field.
- **Create-Room Player Capacity Input**: Selects all text automatically upon focus/click (desktop & mobile) and permits free editing (including clearing with Backspace), applying numeric normalization (`clamp(2..20)`) only on blur or form submission.
- **Waiting Room System-Triggered AI Bot-Fill Vote**: There is no host role. Once the server opens bot-fill voting (20s total wait or 10s idle since last join), an inline emerald banner appears inside the waiting room (`KG` SFX) displaying `"目前尚缺 N 位玩家，點擊按鈕可投票由電腦補位"` alongside a one-way vote button (`"同意加入電腦 (X/Y)"`, plays `KW` SFX on click and locks into disabled `"✓ 已同意，等待其他玩家 (X/Y)"`). New joiners immediately receive the prompt while existing votes stay preserved (`X/7` → `X/8`), and unanimous agreement fills the missing seats with AI bots and starts right away. Both online and offline AI bots render consistently with a `🤖` prefix and localized label (`🤖 電腦 N` / `🤖 Bot N`).

---

## 4. 2.5D Rotating Player Wheel Specification

The Player Wheel renders $N$ players ($2 \le N \le 20$) seated **counterclockwise** around an elliptical 3D turntable using pure 2D Canvas projection:

### 4.1 Perspective Quadrilateral Projection Math
- Let `mySeatIndex` be the local player's seat index, and `userAngleOffset` be the drag-controlled rotation offset (default `0`, placing the local player at front-center $\phi = 0$).
- For each player $i \in [0, N-1]$, compute relative angular position:
  $$\phi_i = \text{userAngleOffset} + \frac{2\pi (i - \text{mySeatIndex})}{N}$$
  (Direction: increasing seat index moves **counterclockwise** from the viewer's perspective: front → right → back → left → front.)
- True **2.5D Perspective Quadrilateral** projection for every standee:
  - Compute the 3D left and right tangent edge endpoints of each standee card around the cylinder of radius $R$ at angle $\phi_i$, and project both edges through a pinhole perspective camera ($p(z) = \frac{f}{d - z}$).
  - Render each card standee as a **perspective trapezoid/quadrilateral** (the closer vertical edge appears taller than the farther vertical edge, with card-back texture sliced vertically across the trapezoid and both the ID oval and card-count icon proportionally perspective-scaled and tilted!).
- **Painter's Algorithm**: Sort all standees ascending by center depth $z_i$ (back-to-front) before drawing each frame.
- **Turntable Base**: Draw a glowing indigo-cyan elliptical disc textured with radial Cube4 markings and a **central directional arrow** rotating smoothly toward `currentTurnPlayerId`'s angle $\phi_{\text{turn}}$.

### 4.2 Standee Visual States & Hover/Drag Info Popover
- **Local Player (`self`)**: Shorter yellow-green pedestal displaying own numeric ID so it never blocks opponents across the table. When it is your turn, a prominent glowing **"YOUR TURN" / `輪到您了`** plaque rises directly on the pedestal.
- **Active Opponent**: Perspective-warped purple-blue standee (`_BACK.png` motif) displaying **strictly the numeric Player ID** inside the top teal oval (preventing text overflow for long nicknames) and a color-coded **card-count icon**:
  - `4+` cards: bright emerald/teal multi-card icon
  - `3` cards: lime-green 3-card icon
  - `2` cards: warm yellow 2-card icon
  - `1` card: glowing orange-red single-card alert icon (with subtle pulse!)
- **Won Player**: Dimmed grey badge with **Crown** icon + rank label (`#1`, `#2`, ...).
- **Forfeited / Lost Player**: Dimmed grey badge with **`X`** icon.
- **Interactive Player Info Popover**:
  - Hovering the pointer over any standee on the wheel, OR dragging the wheel to bring a player toward front-center, immediately displays a crisp contextual UI card showing the player's **full Nickname + `#ID`**, **exact remaining card count**, and **current status / rank**.

### 4.3 Drag Interaction, Auto-Reset & Audio
- Pointer down on wheel canvas → plays `HP` SFX, starts tracking horizontal delta $\Delta x \rightarrow \Delta \theta$.
- While rotating, accumulate angular travel $|\Delta \theta_{\text{accum}}|$: every **`5 degrees`** ($\frac{\pi}{36}$ rad), trigger `HD` tick SFX.
- **Automatic Smooth Reset on Release**: Pointer up → plays `HR` SFX and **automatically eases `userAngleOffset` back toward `0`** (returning the local player and directional arrow cleanly to the default front orientation with smooth exponential spring damping — no manual reset button required).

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

### 5.3 Action Animations, Turn Highlight & Countdown FX
- **Non-Duplicating Card Flight**:
  - When a card is played (by self or any opponent), the table slot continues rendering the **previous table card** during the `240 ms` cubic ease-out flight arc from the hand (or the acting opponent's wheel seat) onto the table pile.
  - The table slot updates to the newly played card the exact frame the flying card lands — eliminating any transient visual duplication.
- **Prominent "YOUR TURN!!" Indicator**:
  - Whenever it becomes your turn, a large, bold golden-orange **"YOUR TURN!!"** splash banner with crisp crimson-dark outline and radiant sweep animates across the play tray (~`950 ms`), while the self wheel pedestal displays a glowing `輪到您了` / `YOUR TURN` plaque and the play tray rim pulses softly in warm gold-green until you act.
- **Tiered Action Callouts (Visual Hierarchy: `CUT` > `Match` > `Half-match`, plus `PASS` Stamp)**:
  - **`CUT` (Highest Impact)**: Vibrant multi-colored bold block letters **`C U T`** slamming onto the table card with an expanding electric shockwave ring, radiating golden-cyan star sparks, a pulsing border flash around the play tray (strictly below the `X` button), and a mini `CUT` tag above the acting standee on the wheel.
  - **`Match` (`連貫!`) (High Impact)**: Luminous emerald-lime bold callout with crisp double outline, radiant shimmer halo, and upward sparkle particles popping over the table card (+ mini wheel tag).
  - **`Half-match` (`半連貫!`) (Medium Impact)**: Clean sky-cyan bold callout with crisp navy outline and a subtle concentric ripple over the table card (+ mini wheel tag).
  - **`PASS` (High-Contrast Stamp)**: Eye-catching **crimson-red filled oval** with a **bright yellow border** and bold **bright yellow `PASS` lettering** stamping with a crisp bounce right across the newly generated table card (+ mini wheel tag).
  - **Mid-Game Winner Callout**: When another player wins while $\ge 2$ active players remain, a celebratory **"有人贏了！" / "Someone Won!"** banner sweeps across the play tray.
- **10-Second Countdown & Time's Up**:
  - Computed from server-provided `turnDeadlineMs` (with clock-skew offset captured on `welcome` / `game_started`).
  - When it is your turn and remaining time $\le 10\text{s}$:
    - `10..4s`: Animated circular badge showing remaining integer seconds (`DT` every second, plus `DF` at `5s` and `4s`).
    - `3, 2, 1s`: Enlarged pulsing red-gold urgent badge (`D3`, `D2`, `D1` respectively, alongside `DT`).
    - `0s` (on `turn_passed` with `reason: 'timeout'`): Starburst explosion graphic with `"Time's Up!!"` banner rendered over the PASS button + `D0` explosion SFX.

### 5.4 Winner Spectate Choice & Offline Quit Confirmation
- **Winner Spectate vs. Early Exit (Online & Offline)**:
  - When the local player empties their hand and wins while **2 or more active players still remain**, immediately present a celebratory choice modal announcing their rank and asking whether to **Continue Spectating** (closes modal and lets them watch the rest of the match with a compact "Leave Spectating" button) or **Leave Match Early** (returns straight to Lobby in Online Mode or Offline Setup in Offline Mode).
- **Offline Pause → Quit Confirmation**:
  - Clicking **Quit Match** inside the Offline Pause Overlay MUST open a confirmation dialog (*"Are you sure you want to quit this match?"*) before forfeiting, preventing accidental exits.

### 5.5 Toast Queue & Marquee
- FIFO queue displayed near the bottom of the play tray:
  - **Normal Info / Error Toast**: Blue gradient pill.
  - **System Broadcast Toast**: Crimson-red gradient pill (`RI` SFX).
- **Overflow Marquee**: If text exceeds toast width, it smoothly scrolls horizontally once across the box, then holds for `2.5s` before shrinking away (`200ms`).
- Clicking/tapping a visible toast dismisses it immediately; urgent same-priority replacement clears the current toast cleanly.
- Entering a room clears any lingering lobby error toasts immediately.

### 5.6 Keyboard Shortcuts & Dialogs
- `Esc` closes active modals/dialogs (Cancel) or toggles Pause in Offline Mode.
- Confirm / Cancel dialogs (e.g., Surrender confirmation in Online Mode, Quit confirmation in Offline Pause) support `Enter` / `Esc`.

---

## 6. Audio Engine Specification (BGM & 38 SFX)

### 6.1 Dual-Layer Synchronized BGM (Zero-Drift Loop)
Two original `.mp3` tracks authored by **FlashTeens** in `bgm/`:
- `init`: `cube4_intro_bgm.mp3` (~117.42 s)
- `whole`: `cube4_bgm.mp3` (~118.02 s)

Because the two encoded MP3 files differ slightly in total tail length (~0.60 s), using independent native `loop = true` playback would accumulate drift on every repeat. Instead:
- Decode both tracks into `AudioBuffer`s and start both as one-shot `AudioBufferSourceNode`s at the **exact same `AudioContext.currentTime`**, each routed through its own `GainNode` into a master BGM `GainNode`.
- Track `ended` events on both sources; **only once BOTH tracks have finished playing**, immediately launch a fresh synchronized pair from `t = 0` at the exact same `AudioContext.currentTime`. This guarantees phase-locked harmony across unlimited repeats!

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
| `KG` | `_kg.mp3` | Existing | (a) Clicking/playing a regular card from your hand; OR (b) Waiting-room AI bot-fill vote prompt first appears |
| `KP` | `_kp.mp3` | Existing | Pausing the game in Offline Mode |
| `KW` | `_kw.mp3` | Existing | (a) Confirming and playing a WILD card from the WILD picker; OR (b) Clicking "Agree to Add AI Bots" in the waiting room |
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

### 6.3 Sound-Design Prompts & Synthesis Specification for the 7 Generated `.mp3` SFX

To keep open-source audio licensing 100% clean and reproducible, the 7 synthesized `.mp3` SFX are generated by `scripts/synthesize-sfx.ts` (44.1 kHz, 128 kbps) directly from the following creative sound-design prompts:

| File | Sound-Design Prompt (Target Vibe & Acoustic Imagery) | Synthesis Realization & Duration |
| --- | --- | --- |
| `_bf.mp3` | *"Arcade access-denied buzzer: two crisp, low, slightly dissonant brassy pulses that clearly signal a wrong room password without sounding harsh."* | Dual-pulse low-passed sawtooth + detuned square (`220→195 Hz`, `175→145 Hz`) with crisp attack and soft release (`0.44 s`). |
| `_d0.mp3` | *"Energetic cartoon-arcade Time's Up boom: sudden fiery crack followed by a deep punchy sub-bass explosion and sizzling starburst tail."* | Layered crack transient + dynamic low-pass-swept noise burst (`2400→80 Hz`) + plunging sub-bass (`150→28 Hz`) + subtle high sizzle tail (`0.95 s`). |
| `_hr.mp3` | *"Tactile wooden/mechanical turntable release click: bright, light, snappy pop that complements a medium wooden press and subtle 5-degree ratchet ticks."* | Crisp damped high-wood knock (`780→460 Hz` pitch pop + `1550 Hz` harmonic ping + tight bandpass transient) (`0.11 s`). |
| `_pl.mp3` | *"Playful yet sympathetic surrender cue: a gentle downward muted-brass sigh and soft minor cadence signaling another player dropped out of the table."* | Soft descending 3-note minor cadence (`E4 → C4 → A3`) with subtle downward pitch-bend sigh and warm low-passed triangle-brass timbre (`0.62 s`). |
| `_pn.mp3` | *"Festive game-show crowd cheer and applause burst: energetic swelling audience claps layered with a bright uplifting celebration shimmer when another player wins a rank."* | Synthesized multi-layer crowd applause (staggered band-passed noise claps with organic density swell + wide cheering vocal-formant bandpass wash + bright celebratory major-chord shimmer) (`1.85 s`). |
| `_pp.mp3` | *"Punchy, dry tabletop stamp / heavy wooden thud: short, decisive low-mid knock that cuts cleanly through upbeat music to announce another player passed."* | Tight woody low-mid thump (`190→68 Hz` body punch + crisp `920 Hz` dry wood-block click + minimal damped room knock) (`0.26 s`). |
| `_ty.mp3` | *"Dramatic, bright orchestral crash-cymbal / energetic brass gong splash: crisp explosive metallic attack with a wide shimmering wash that announces 'YOUR TURN!!' unmistakably — immediately cuttable if the player acts right away."* | Bright cymbal/gong splash combining multi-frequency inharmonic metallic oscillators (`320 Hz–7800 Hz` square/ring-mod shimmer) + crisp high-passed metallic noise wash + warm low-gong body bloom (`1.25 s`). |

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
