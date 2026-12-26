# Shattered Crown: Echoes of Valdris

A browser-based tactical RPG built with vanilla JavaScript and HTML5 Canvas. It has no dependencies or build step.

## Story

Ten years ago, the Starlight Crown shattered. Four shards scattered across the kingdom. A god stirs in its weakened prison. You are Kael — and the blood in your veins knows more than you do.

## Features

- **Tactical grid combat** — a 12×7 grid with CT-based turn order and a party of four
- **Combat depth systems** (FFT/Fire-Emblem/Octopath-inspired, all original):
  - **Counter Web** — weapon-type triangle + elemental weakness/resistance
  - **Stagger** — hit a weakness to break an enemy's guard and skip its turn
  - **Momentum** — bank a resource, spend it to amplify actions
  - **Positioning** — back-attacks, flanking, and support bonds between adjacent allies
  - **Latent Powers** — a per-character ultimate that charges through combat
- **Economy** — earn gold from battles, buy and sell at town shops
- Three difficulty modes, discoverable enemy weaknesses (bestiary), and party banter
- World exploration across a 12-act story with branching choices
- Cinematic chapter cards, illustrated dialogue, and Retina Canvas artwork with cached terrain
- Enemy intent badges and threatened tiles preview attacks before they land
- Knockouts leave wounds that reduce maximum HP by 15%. Town sanctuaries heal the party and clear wounds.
- Offline installation through the browser on HTTPS or localhost
- Rendering blends rich procedural Canvas art with CC0 Kenney sprite/audio assets

## How to Play

> **Serve it — don't open the file directly.** Browsers block `file://` for the
> assets. Any static server works, e.g. `python3 -m http.server 8991`, then visit
> `http://localhost:8991/index.html`.

1. Clone or download the repo
2. Serve the folder and open `index.html` (see note above)
3. Use **WASD** or **Arrow Keys** to move
4. **Enter** or **Space** to interact / advance dialogue (talk to a town shopkeeper to trade)
5. **Tab** or **I** to open the menu
6. In battle, choose an action and a target. Press **Escape** or **☰** to pause, quick-save, or quick-load the current encounter.
7. Open **Settings** from the title or party menu to change combat speed, dialogue size, the touch deck, and audio levels.

### Touch controls

- Use the D-pad to walk, tap a tile to walk there, or tap an NPC to walk up and talk.
- Press **A** to interact or confirm, **B** to go back, and **☰** to open the menu. The **Wait** button ends the active ally's turn.
- In battle, tap a highlighted tile to preview the move or attack. Tap it again or press **A** to confirm. Hold a unit for details.
- Play in either orientation. Rotating to landscape gives the battlefield more room.
- Open **Chronicle** from the party menu for **Lore**, **Quests**, and **Bonds**.

### Field Actions and side stories

Look for a gold **!** over side quest givers and **✧** over NPCs with an available Field Action. Open their Action Card by tapping the NPC or facing them and pressing **Enter**. Use **Up/Down**, **Enter**, and **Escape** to navigate the card with a keyboard.

- **Kael** challenges veterans to non-lethal spars. Win to earn unique gear, Gold, and lore. You can try again after a loss.
- **Lyra** scouts caches and pickpockets hidden items. **Theron** can secure a permanent 15% discount at each town shop or intimidate a guarded NPC into sharing supplies. **Sera** uncovers lore and bestiary weaknesses or inspires a healing gift.
- **The Fallen Watch** begins with Sergeant Mara in Ember Village. **Echoes of the Glass Choir** begins with the scholar at Selvara’s ruins. **The Debt of Ash** begins with the Old Merchant after Act II. Your decision about the ledger changes who benefits, what you earn, and what people say later.
- Bond points come from adjacent turns, combat assists, victories, Field Actions, and side quests. Rank 1 unlocks a campfire scene for each recruited pair. In combat, the strongest adjacent Bond grants an ATK/DEF bonus, with Crit/EVA at Rank 2 and extra Latent at Rank 3.
- Save v2.3 stores Field Actions, side quests, Bonds, and watched vignettes. Save from the party menu to keep your progress. Saves from v2.0 through v2.2 still load.

### Verification

Run the dependency-free checks and JavaScript syntax gate from the project root.

```sh
node tests/verify.mjs
node tests/sim.mjs
for f in js/*.js sw.js; do node --check "$f" || exit; done
```

The simulator drives all 12 original campaign encounters, including the tax collector, plus three side battles and two duels through the in-game combat controls with a seeded tactical AI.

For browser playtesting, use the no-cache server in [AGENTS.md](./AGENTS.md) and open a fresh tab. Check desktop keyboard and mouse, then touch at 390×844 and 844×390.

## Project Structure

```
shattered-crown/
├── index.html
├── style.css
├── manifest.webmanifest
├── sw.js
├── tests/verify.mjs
├── tests/sim.mjs
└── js/
    ├── data.js     # Story, enemies, items, prices, combat helpers (weakness/positioning)
    ├── input.js    # Keyboard, pointer and touch-deck input
    ├── audio.js    # Web Audio API music and SFX (Kenney OGG + procedural fallback)
    ├── ui.js       # All rendering — HUD, prologue, menus, shop, battle UI, particles
    ├── sprites.js  # Kenney asset integration (falls back to procedural art)
    ├── world.js    # World map, movement, NPC + shop interaction
    ├── battle.js   # Tactical grid combat engine
    └── main.js     # Game loop, state machine, save system, economy
```

Agent-facing guidance (architecture, conventions, run/test) lives in [AGENTS.md](./AGENTS.md); the phased roadmap is in [UPGRADE_PLAN.md](./UPGRADE_PLAN.md).
