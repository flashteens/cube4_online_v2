# Cube4 Online — Website Specification (`website/`)

> **Author**: FlashTeens  
> **Package**: `@cube4/website` (Entry Point 3)  
> **Stack**: React + TypeScript + Vite + Tailwind CSS  
> **Languages**: Traditional Chinese (`zh-TW`) & English (`en`) with extensible i18n

---

## 1. Purpose & Visual Identity

`@cube4/website` is the modern public home of **Cube4 Online** — introducing the game's story, explaining its unique $4^3$ card mechanics interactively, showing live server availability, showcasing FlashTeens' original BGM, answering player FAQs, and guiding players directly into `@cube4/play` with zero friction.

### Design Direction
- **Theme**: Modern tabletop-meets-neon-arcade aesthetic inspired directly by the original Cube4 card art:
  - Deep cosmic navy/indigo hero & navigation (`#090D2E` / `#131A4E`), echoing `_BACK.png`.
  - Clean light/cream card showcase panels (`#FAFAF2`) that let the vibrant **Red**, **Yellow**, **Green**, and **Blue** card graphics pop with high readability.
  - Crisp geometric accents (circle ○, square □, diamond ◇, empty ╳) used tastefully as section dividers and feature pills.
- **Responsive Navigation**:
  - Sticky top navigation bar on desktop with section anchors (`Overview`, `Rules`, `How to Play`, `Music`, `FAQ`), a **Language Switcher (`繁中 / EN`)**, and a primary **Play Now** button.
  - Clean slide-down / drawer menu on mobile viewports.

---

## 2. Information Architecture & Sections

### Section 1: Hero & Live Server Status
- **Cube4 Isometric Emblem + Title**: `Cube4 Online` with subtitle `by FlashTeens`.
- **Concise Elevator Pitch** (bilingual):
  - `zh-TW`: 4³ = 64 種獨特牌面 × 即時 CUT 攔截 × 2 至 20 人同樂的線上與單機紙牌桌遊！免安裝，打開瀏覽器立即開戰。
  - `en`: 4³ = 64 unique cards × real-time Cut interceptions × 2 to 20 players online or vs. AI! Play directly in your browser — no download required.
- **Primary CTAs**:
  - **Play Now / 立即遊玩** → navigates to `VITE_PLAY_URL` (default `/play/`).
  - **Learn the Rules / 了解規則** → smooth-scrolls to `#rules`.
- **Live Server Status Pill**:
  - Queries `${VITE_API_BASE_URL}/api/health` on load (with manual refresh button).
  - Displays:
    - **Online** (green pulse dot): `Server Online • X players • Y open rooms` / `伺服器運作中 • X 人在線 • Y 間等待房`.
    - **Checking** (neutral spinner): `Checking server status...` / `載入伺服器狀態中...`.
    - **Offline** (amber notice): `Online server currently unreachable — Offline AI Mode is still ready to play!` / `連線伺服器目前離線中，但您仍可隨時暢玩單機 AI 模式！`.

### Section 2: About & Origin (`#intro`)
- **What is Cube4?**: Introduces the game's origin — originally conceived by FlashTeens as a fresh, high-energy reimagining of UNO where every card spans three 4-valued dimensions ($4^3 = 64$, hence "Cube4"), evolving from hand-drawn tabletop cards into a full multiplayer online board game for 2 to 20 players.
- **Key Feature Cards (4-column grid)**:
  1. **2–20 Players** (`2 至 20 人同樂`): Scales seamlessly from intense 1v1 duels to chaotic 20-player Cut showdowns.
  2. **Online & Offline AI** (`連線與單機雙模式`): Play live with friends via WebSocket or practice anytime against independent AI bots with pause support.
  3. **2.5D Player Wheel** (`互動式 2.5D 旋轉輪盤`): Drag to spin the circular table and track everyone's remaining cards and rankings at a glance.
  4. **Dynamic Harmony BGM** (`自創雙層合奏配樂`): Original soundtrack that layers two synchronized melodies as you move from lobby into active play.

### Section 3: Interactive Card Anatomy & Rules (`#rules`)
1. **Why "Cube4"?**:
   - Displays real card PNG assets (`B-D-2.png`, `G-X-4.png`, and animated `_WILD-*O.png`) alongside a clear 3-dimension breakdown:
     - **Color / 顏色**: Red, Yellow, Green, Blue (紅、黃、綠、藍)
     - **Border Shape / 框線形狀**: Circle ○, Square □, Diamond ◇, Empty ╳ (圓形、正方形、菱形、無外框)
     - **Number / 數字**: 1, 2, 3, 4
   - Explains the **WILD card** (`萬用牌`) and the infinite deck probabilities (`1/32` WILD, `31/32` uniform across 64 regular cards).
2. **Interactive Rule Matcher Widget** *(Signature modern web enhancement!)*:
   - Lets visitors select any **Table Card** and **Your Card** (using quick Color / Shape / Number toggles or preset buttons like *"Try Match"*, *"Try Half-match"*, *"Try Cut"*, *"Try No Match"*).
   - Uses the exact `getCommonCounts` logic (from `@cube4/shared`) to highlight shared features in real time and explain the outcome:
     - **3/3 → Cut (`CUT`)**: Play anytime — even out of turn — with no card draw!
     - **2/3 → Match (`連貫`)**: Play on your turn with no card draw.
     - **1/3 → Half-match (`半連貫`)**: Play on your turn, then draw 1 new card.
     - **0/3 → No Match (`無連貫`)**: Cannot be played.
3. **Complete Match Flow Summary**:
   - 4 starting cards each, random starter, counterclockwise order.
   - WILD card transformation rule (still obeys Match / Half-match / Cut!).
   - Pass rule (manual strategic Pass + 20-second server-authoritative auto-Pass generating a new random regular card).
   - Winning & ranking order (empty hand with no draw wins; remaining players continue fighting for 2nd, 3rd, ...; forfeit/disconnect takes last remaining place).

### Section 4: How to Play & Interface Walkthrough (`#howtoplay`)
- Clean tabbed or step-card guide covering:
  1. **Online Mode**: Set nickname → Create a room (2–20 players, optional 6–32 char password) or Browse/Join an existing room → Wait for seats to fill → Match starts automatically → Return to lobby after results.
  2. **Offline Mode**: Choose 2–20 total players → Instant match vs. independent AI bots → Pause anytime via `X`.
  3. **Reading the 2.5D Player Wheel**: Explains the self pedestal, turn arrow, color-coded card-count icons (4 / 3 / 2 / 1), crown (winner), `X` (forfeited), and dragging to spin.
  4. **Playing Cards, WILD Picker & 20s Timer**: Fan hand interaction, WILD 3-step selector with live rule preview, PASS button, and 10-second countdown.

### Section 5: Original BGM Showcase (`#music`)
- Highlights the two original tracks composed by **FlashTeens**:
  - `cube4_intro_bgm.mp3` — Title / Intro Layer (`init`)
  - `cube4_bgm.mp3` — Lobby / Main Layer (`whole`)
- Interactive **Web Audio Harmony Player**:
  - Lets visitors listen to **Intro Layer only**, **Main Layer only**, or **In-Game Dual-Layer Harmony** (synchronized playback!), plus direct `.mp3` download links for both tracks.

### Section 6: Modernized FAQ (`#faq`)
Organized into clean expandable accordions — strictly scoped to the Node.js Web Edition (obsolete legacy desktop/mobile/plugin technical constraints are intentionally omitted):

- **Gameplay & Rules**
  1. *Does Cube4 Online use a 65-card finite deck?* → Explains infinite deck & `1/32` WILD probability (and regular card generation on Pass).
  2. *Why did someone interrupt my turn almost immediately?* → Explains **Cut** (including WILD Cut), why larger tables increase Cut excitement, and how fast reactions help.
  3. *Is the WILD card overpowered for Cutting in large rooms?* → Explains `1/32` rarity, 20-player cap, selection time trade-off during WILD transformation, and strategic conservation.
  4. *Some player icons overlap on the Player Wheel (e.g., in 5-player games).* → Explains dragging/swiping the wheel to spin smoothly from any angle.
  5. *Can I pause a match halfway?* → Explains Offline Mode Pause (`X` button) vs. Online Mode continuous real-time play.
- **Rooms & Connectivity**
  6. *Why isn't my friend's room showing up in the room browser?* → Password-protected rooms are intentionally hidden from the public list (join directly by exact room name + password), or the room may have already started/closed.
  7. *Can I connect to a self-hosted Cube4 server?* → Explains the Custom Server URL option in `play/`'s Server Settings.
  8. *What if my online room doesn't have enough human players to start?* → Explains the system-triggered unanimous AI bot-fill vote (opens after 20s total wait or 10s idle without a new joiner; requires all seated humans to agree; preserves existing votes when newcomers join; starts immediately with zero bots if human seats fill up; uses the exact same fair AI as Offline Mode).
- **Offline AI Mode**
  9. *Do AI bots cheat, peek at my hand, or collude with each other?* → Explains strict information isolation (each AI sees only its own hand, table card, and turn flag) and identical card probabilities.
  10. *Do AI bots play unrealistically fast?* → Explains human-like reaction windows (`1.5–5s` normal turn, `>2s` Cut reaction).

### Section 7: Footer & Open Source (`#links`)
- Attribution: `Cube4 Online — Created by FlashTeens`
- Links: Play Cube4 Online, GitHub Repository, Technical Documentation, Provisional BSD 3-Clause License notice.

---

## 3. Localization & SEO

- **Bilingual Parity**: Every heading, paragraph, button, interactive demo label, and FAQ item is stored in `website/src/i18n/locales/zh-TW.json` and `website/src/i18n/locales/en.json` with automated key-parity tests.
- **Official Terminology Compliance**: English copy strictly uses `Match`, `Half-match`, `Cut`, `Pass`, `WILD card`, and `circle / square / diamond / empty`.
- **Metadata**: Dynamic `<title>` and `<meta name="description">` per locale, Cube4 favicon, Open Graph tags, and semantic HTML headings for accessibility and SEO.

---

## 4. Environment Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_PLAY_URL` | `/play/` | URL opened by "Play Now" buttons |
| `VITE_API_BASE_URL` | `""` (same origin) | Base URL for `GET /api/health` server status polling |
| `VITE_REPO_URL` | *(configurable)* | Public GitHub repository link in footer |
