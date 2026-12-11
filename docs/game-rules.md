# Cube4 Online — Canonical Game Rules, Card Encoding & AI Specification

> **Author**: FlashTeens  
> **Scope**: Authoritative rules implemented in `shared/` (`@cube4/shared`) and enforced by both `server/` (Online Mode) and `play/` (Offline Mode).

---

## 1. Naming & Official Bilingual Terminology

Each regular card in Cube4 has **3 independent features**, and each feature has **4 distinct values** ($4^3 = 64$ combinations — the "cube of 4").

All UI copy, code documentation, and website content MUST adhere to the official bilingual glossary below:

| Traditional Chinese (`zh-TW`) | English (`en`) | Meaning |
| --- | --- | --- |
| 連貫 | **Match** | Played card shares **2 or more** features with the table card (played on your turn; no draw). |
| 半連貫 | **Half-match** | Played card shares **exactly 1** feature with the table card (played on your turn; draw 1 card). |
| CUT（攔截） | **Cut** | Played card shares **all 3** features with the table card (playable **at any time**, even out of turn; no draw). |
| PASS（跳過） | **Pass** | Skip your turn (manual or 20s timeout); system generates a new random regular card on the table. |
| 萬用牌 | **WILD card** | Wildcard that transforms into any chosen one of the 64 regular cards before being evaluated by standard rules. |
| 顏色（紅、黃、綠、藍） | **Color** (`red`, `yellow`, `green`, `blue`) | Feature dimension 1 (4 values). |
| 框線形狀（圓形 ○、正方形 □、菱形 ◇、無外框 ╳） | **Border shape** (`circle`, `square`, `diamond`, `empty`) | Feature dimension 2 (4 values). |
| 數字（1、2、3、4） | **Number** (`1`, `2`, `3`, `4`) | Feature dimension 3 (4 values). |
| 遊戲輪盤 | **Player Wheel** | Interactive 2.5D circular table displaying all players' seats, card counts, active turn arrow, and win/forfeit states. |

Card naming example in English: `"red square 2"`, `"blue diamond 1"`, `"green empty 4"`.  
Card naming example in Traditional Chinese: `紅色正方形 2`、`藍色菱形 1`、`綠色 ╳ 4`。

---

## 2. Card Representation & 7-Bit Binary Encoding

Every concrete or WILD card fits into an unsigned 7-bit integer (`0..127`, stored as a standard byte / `number` in TypeScript). Bitwise operations allow O(1) feature extraction and comparison.

### 2.1 Bit Layout

| Bit(s) | Mask | Field | Values |
| --- | --- | --- | --- |
| `bit 7` | `0x80` | Internal Sentinel | `0` = normal/determined card; `0x80` (`128`) = `TABLE_EMPTY` / `NO_CARD` sentinel (internal only, never sent as a playable card). |
| `bit 6` | `0x40` | `WILD` Flag | `0` (`0x00`) = Regular card; `1` (`0x40`) = WILD card. |
| `bits 5..4` | `0x30` | **Color** | `00` (`0x00`) = Red (`R`)<br>`01` (`0x10`) = Yellow (`Y`)<br>`10` (`0x20`) = Green (`G`)<br>`11` (`0x30`) = Blue (`B`) |
| `bits 3..2` | `0x0C` | **Border Shape** | `00` (`0x00`) = Circle (`O` / ○)<br>`01` (`0x04`) = Square (`S` / □)<br>`10` (`0x08`) = Diamond (`D` / ◇)<br>`11` (`0x0C`) = Empty (`X` / ╳) |
| `bits 1..0` | `0x03` | **Number** | `00` (`0x00`) = `1`<br>`01` (`0x01`) = `2`<br>`10` (`0x02`) = `3`<br>`11` (`0x03`) = `4` |

### 2.2 Canonical Constants & Pure Helpers (`@cube4/shared`)

```ts
export const CARD_MASK = {
  SENTINEL: 0x80,
  WILD:     0x40,
  CONTENT:  0x3f, // bits 0..5 (64 regular combinations: 0..63)
  COLOR:    0x30,
  SHAPE:    0x0c,
  NUMBER:   0x03,
} as const;

export const TABLE_EMPTY = 0x80; // Sentinel when no card is on the table yet
export const WILD_HAND_CODE = 0x40; // Canonical un-declared WILD card in a player's hand
```

- **Regular card codes**: `0x00` to `0x3F` (`0..63`).
- **Declared WILD card codes**: `0x40 | content` (`64..127`), where `content` (`0..63`) is the chosen regular card's color + shape + number.
- **Un-declared WILD card in hand**: represented canonically as `0x40` (`64`). When comparing hand ownership, **all WILD cards in hand are considered equivalent** (`(card & 0x40) !== 0`).
- **Feature comparison (`getCommonCounts(a, b)`)**:
  Ignores `WILD` and `SENTINEL` bits; compares only `COLOR`, `SHAPE`, and `NUMBER` between `a & 0x3f` and `b & 0x3f`, returning an integer in `{0, 1, 2, 3}`:
  - `3` → **Cut**
  - `2` → **Match**
  - `1` → **Half-match**
  - `0` → **No Match**

### 2.3 Card Asset Filename Mapping

For any regular card code `c = cardCode & 0x3f`:
- Color letter: `['R', 'Y', 'G', 'B'][(c >> 4) & 3]`
- Shape letter: `['O', 'S', 'D', 'X'][(c >> 2) & 3]`
- Number digit: `['1', '2', '3', '4'][c & 3]`
- Filename: `{Color}-{Shape}-{Number}.png` (e.g., `B-D-1.png` for code `0x38`, `G-X-4.png` for code `0x2F`).
- Un-declared WILD card frames: `_WILD-RO.png`, `_WILD-YO.png`, `_WILD-GO.png`, `_WILD-BO.png`.
- Card back: `_BACK.png`.

---

## 3. Infinite Deck & Probability Distribution

Cube4 Online uses an **infinite deck** model so every draw is independent and identically distributed, regardless of player count (2–20 players):

1. **Dealing & Half-match Drawing (`drawRandomCard()`)**:
   - **WILD card** (`0x40`): probability **$\frac{1}{32}$** (`3.125%`).
   - **Each of the 64 regular cards** (`0x00..0x3F`): equal probability **$\frac{31}{32} \times \frac{1}{64} = \frac{31}{2048}$** (`~1.5137%` each).
   - Implementation MUST use a cryptographically sound or unbiased RNG (on server, `crypto.randomInt` is recommended):
     - Draw `r = randomInt(0, 32)`. If `r === 0`, return `WILD_HAND_CODE` (`0x40`).
     - Otherwise draw `content = randomInt(0, 64)` and return `content`.
2. **System-Generated Card on PASS (`drawRandomRegularCard()`)**:
   - **Strictly a regular non-wild card** (`0x00..0x3F`), uniformly distributed with probability **$\frac{1}{64}$** each.
   - Rationale: Guarantees the table card after a PASS always displays three unambiguous visible features (`color`, `shape`, `number`).

---

## 4. Gameplay Flow & Rules

### 4.1 Match Setup
- **Players**: Minimum **2**, maximum **20** per room.
- **Seat Order**: Players are seated in join order (`seatIndex = 0 .. N-1`) arranged **counterclockwise** around the Player Wheel.
  - Advancing one turn moves from `seatIndex` to `(seatIndex + 1) % activePlayers.length`.
- **Initial Deal**: Every player receives **4 cards** drawn via `drawRandomCard()`.
- **Starting Player**: Selected uniformly at random among all `N` players (`randomInt(0, N)`).
- **Initial Table State**: `tableCard = TABLE_EMPTY` (no card on table yet).

### 4.2 Turn Resolution & Play Evaluation

When player $P$ attempts to play a card $C$ from their hand (if $C$ is a WILD card, $P$ MUST also provide a declared target regular card $T \in [0..63]$; for a regular card, $T = C$):

1. **Ownership Check**: Verify $P$ is an active (not yet won or eliminated) player in the room and currently holds a matching card in hand (exact regular code for regular cards, or any WILD card if playing WILD). Otherwise reject with `CARD_NOT_IN_HAND`.
2. **Relation Calculation**:
   - If `tableCard === TABLE_EMPTY`:
     - Only the current turn player ($P = \text{currentTurnPlayer}$) may play; otherwise reject with `INVALID_TURN`.
     - Any card is accepted as a **`match`** (no draw).
   - Otherwise (`tableCard` is a concrete card `0..63`):
     - Compute `common = getCommonCounts(tableCard, T)`.
     - **Case `common === 3` (`Cut`)**:
       - Allowed **regardless of whether it is $P$'s turn** — including **self-Cut** (chaining two identical cards in rapid succession before the next player acts).
       - Action result = `'cut'`. No card is drawn.
       - Turn anchor moves to $P$'s seat, then advances to the next active player counterclockwise after $P$.
     - **Case `common === 2` (`Match`)**:
       - Requires $P = \text{currentTurnPlayer}$; otherwise reject with `INVALID_TURN`.
       - Action result = `'match'`. No card is drawn.
       - Turn advances to the next active player counterclockwise.
     - **Case `common === 1` (`Half-match`)**:
       - Requires $P = \text{currentTurnPlayer}$; otherwise reject with `INVALID_TURN`.
       - Action result = `'half_match'`.
       - **Card Draw**: Remove the played card from $P$'s hand and immediately add `drawn = drawRandomCard()` to $P$'s hand.
       - Turn advances to the next active player counterclockwise.
     - **Case `common === 0` (`No Match`)**:
       - If $P \neq \text{currentTurnPlayer}$, reject with `INVALID_TURN`.
       - If $P = \text{currentTurnPlayer}$, reject with `INVALID_CARD`.
3. **Table Update**:
   - Set `tableCard = T` (the 6-bit concrete card content `0..63`; track `wasWild = (C === WILD_HAND_CODE)` for visual/audio display).
   - Reset the 20-second turn timer for the next active player.

> **Important WILD Card Rule**: Declaring a WILD card does **not** bypass Match/Half-match/Cut rules. For example, if a player on their turn transforms a WILD card into a card that only shares 1 feature with `tableCard`, it is evaluated as a **Half-match** and forces a card draw. Conversely, transforming a WILD card into the exact same 3 features as `tableCard` performs a **Cut** even out of turn.

### 4.3 Pass & 20-Second Turn Timer
- **Manual Pass**: Only the current turn player may send `pass_turn` (otherwise reject with `INVALID_TURN`). Players MAY strategically pass even when they hold playable cards.
- **Timeout Auto-Pass**: Each turn has a **20-second (`20,000 ms`)** limit enforced authoritatively by the server (or virtual server in Offline Mode):
  - At **10 seconds remaining**, the client begins the visual countdown and tick audio.
  - At **3, 2, 1 seconds remaining**, urgent countdown visuals and cues play.
  - At **0 seconds**, the server automatically executes a Pass on behalf of the current turn player (`reason: 'timeout'`).
- **Effect of Pass** (both manual and timeout, including when `tableCard === TABLE_EMPTY`):
  - The system generates `newCard = drawRandomRegularCard()` (`0..63`) and places it on the table (`tableCard = newCard`).
  - No card is added to or removed from the passing player's hand.
  - Turn advances to the next active player counterclockwise and the 20-second timer resets.

### 4.4 Winning, Surrender, Ranking & Game Over

Each room tracks:
- `activePlayerIds: PlayerId[]` (ordered counterclockwise)
- `turnIndex: number` (`0 .. activePlayerIds.length - 1`)
- `nextWinnerRank: number` (initialized to `1`)
- `nextLoserRank: number` (initialized to `initialPlayerCount`)

#### Winning
- After a play removes the card from $P$'s hand (and after any Half-match draw has been applied), if `P.hand.length === 0`:
  - $P$ **wins** and is assigned `rank = nextWinnerRank++`.
  - **Edge Case**: If $P$ had 1 card and played a **Half-match**, $P$ immediately draws 1 card, leaving `P.hand.length === 1` — therefore $P$ **does NOT win**.
  - $P$ is removed from `activePlayerIds` with `turnIndex` adjusted safely (see Section 4.5).

#### Surrender / Disconnect (Forfeit)
- If an active player voluntarily surrenders (`give_up`) or disconnects during an active match:
  - $P$ is eliminated and assigned `rank = nextLoserRank--` (from last place upward).
  - $P$ is removed from `activePlayerIds` with `turnIndex` adjusted safely.

#### Game Over
- Immediately after removing any winner or eliminated player, check if `activePlayerIds.length === 1`:
  - **If triggered by a Winner**: The sole remaining active player $L$ is automatically assigned `rank = nextLoserRank` (last remaining place) and receives the **loser** outcome. The match ends.
  - **If triggered by a Surrender/Disconnect**: The sole remaining active player $W$ is automatically assigned `rank = nextWinnerRank` and receives the **winner (last standing)** outcome. The match ends.
- In both cases, all remaining active timers are cancelled and the room transitions to `finished` state (allowing players to review final rankings and return to the lobby).

### 4.5 Safe `turnIndex` Adjustment on Player Removal

When removing a player at `removedIndex` from `activePlayerIds`:
- Note: For a winning card play, `turnIndex` is first pointed to the player **after** the winning player (i.e., after `Cut` or `Match` set the turn to the winner and advanced, OR equivalently: locate the winner at `wIdx`, remove `wIdx`, then the next player counterclockwise now occupies `wIdx % newLength`!).
- Formally, given `removedIndex` removed from `activePlayerIds` (producing length `M = activePlayerIds.length`):
  - If `M === 0`: game ended.
  - For **Winner removal** (who just played): `turnIndex = removedIndex % M` (the player immediately counterclockwise after the winner).
  - For **Forfeit removal** at `removedIndex`:
    - If `turnIndex > removedIndex`: `turnIndex -= 1` (same next player shifts left by 1).
    - If `turnIndex === removedIndex`: `turnIndex = removedIndex % M` (forfeiting player's turn passes to the next counterclockwise player).
    - If `turnIndex < removedIndex`: `turnIndex` is unchanged.

This guarantees zero skipped turns and zero out-of-bounds indices under all combinations of Cut, Match, win, and forfeit.

---

## 5. Offline Single-Player AI Specification

In Offline Mode (`2` to `20` players: 1 human player + `1` to `19` AI bots), every AI bot runs as a **strictly independent agent** inside `@cube4/shared`:

### 5.1 Fairness & Information Isolation
- An AI bot's decision function `decideBotAction(botView)` receives **ONLY**:
  1. `botView.hand`: that bot's own hand cards
  2. `botView.tableCard`: current visible table card (`0..63` or `TABLE_EMPTY`)
  3. `botView.isMyTurn`: boolean indicating whether it is currently that bot's turn
- Bots NEVER inspect other players' hands, card counts, or queued moves, and NEVER collude.
- Bots draw from the exact same `drawRandomCard()` distribution as human players.

### 5.2 Decision Priority Algorithm

#### A. When `isMyTurn === true`
1. **Table Empty (`tableCard === TABLE_EMPTY`)**:
   - Prefer playing any **regular card** uniformly at random (conserving WILD cards when regular cards exist).
   - If the hand contains only WILD cards, declare a random regular card `0..63` and play the WILD card.
2. **Table Has Card (`tableCard ∈ 0..63`)**:
   Evaluate all cards in hand and partition into priority tiers:
   - **Tier 1 (Optimal — No Draw)**:
     - Regular cards with `getCommonCounts(tableCard, card) >= 2` (includes both `Cut` = 3 and `Match` = 2).
     - If no regular Tier 1 card exists and the bot holds a `WILD` card: pick a target card that achieves `Match` (or `Cut`) with `tableCard` — preferring a target that also has high feature overlap with another remaining card in the bot's own hand (if `hand.length >= 2`), otherwise uniformly at random among the 10 matching targets (`1 Cut + 9 Match`).
   - **Tier 2 (Fallback — Draw 1)**:
     - Regular cards with `getCommonCounts(tableCard, card) === 1` (`Half-match`).
   - **Tier 3 (No Playable Card)**:
     - Execute `Pass`.
   - Within the highest non-empty tier, select **uniformly at random** among equally optimal candidates.

#### B. When `isMyTurn === false` (Out-of-Turn Cut Check)
- Whenever `tableCard` changes (and `tableCard !== TABLE_EMPTY`):
  - Check if the bot holds a **regular card** with `getCommonCounts(tableCard, card) === 3` (`Cut`).
  - (Optional conservative WILD Cut: if the bot has only **1 card left** and it is a `WILD` card, it MAY declare `tableCard` to Cut and immediately win! Otherwise bots conserve WILD cards for their own turn to mimic realistic human play.)
  - If eligible to Cut, schedule a reaction timer; when the timer fires, re-verify that `tableCard` has not changed and the bot still holds the card before submitting the Cut.

### 5.3 Human-Like Timing Model
- **On-turn action delay**: Uniform/triangular random delay in **`1,500 ms` – `5,000 ms`** (mean **`~2,500 ms`**, e.g., triangular distribution with min `1500`, mode `2000`, max `5000` → mean `2833 ms`, or weighted `1500..4000` with occasional `4000..5000`).
- **Off-turn Cut reaction delay**: Always **`> 2,000 ms`**, centered around **`3,000 ms` – `4,000 ms`** (e.g., `2,200 ms` – `4,800 ms`), ensuring human players always have a fair visual reaction window and can clearly follow move order.
- **Pause Support**: In Offline Mode, pausing freezes both the human/bot 20-second turn timer AND all pending AI reaction timers, storing remaining milliseconds cleanly so resuming continues seamlessly with zero time drift.
