# Developer Guide

Welcome to **Pip’s Pocket Forts**! This guide is written so a new or junior developer can understand how the project fits together, make a safe change, and verify it before opening a pull request.

## Architecture at a Glance

The most important design rule in this repository is **strict separation between game rules and 3D/DOM presentation**:

- The **simulation** (`src/core/simulation.js` and `src/core/adaptive-ai.js`) is pure JavaScript with **zero DOM, canvas, or Three.js imports**. It runs identically in the browser and inside Node.js tests/CLI tools.
- The **presentation** (`src/render/board/BoardScene.js`, `*Batch.js`, `src/ui/ui.js`) reads simulation state and renders it smoothly using instanced Three.js meshes and minimal DOM updates.

```mermaid
flowchart LR
  HTML["index.html"] --> Main["src/main.js (boot & 1/60s loop)"]
  Main --> Engine["src/core/simulation.js (pure rules)"]
  Main --> AI["src/core/adaptive-ai.js (fair opponent)"]
  Main --> Interp["src/render/render-interpolation.js"]
  Interp --> Board["src/render/board/BoardScene.js (Three.js scene)"]
  Board --> Batches["FortBatch · PathBatch · ArticulatedCadetBatch · LabelBatch"]
  Main --> UI["src/ui/ui.js (HUD, map, modals)"]
  Main --> Input["src/input/GameInput.js (touch, mouse, keys)"]
  Input --> Engine
  CLI["tools/verify-levels.mjs & level-cli.mjs"] --> Runner["src/core/level-runner.js"]
  Runner --> Engine
  Runner --> AI
```

## Key Concepts

### 1. Fixed Timestep + Render Interpolation
- Both the live game (`src/main.js`) and the headless oracle (`src/core/level-runner.js`) advance the simulation in exact **`1/60 s`** steps.
- Screens run at 30 Hz, 60 Hz, 120 Hz, or 144 Hz, so `src/render/render-interpolation.js` blends marching troop positions between the previous and current simulation tick. This gives silky motion without ever altering gameplay physics.

### 2. Instanced Rendering (`*Batch.js`)
To keep performance smooth on phones and tablets, the game avoids creating hundreds of separate draw calls:
- `road-curves.js` — `buildRoadNetwork(links, positions, {worldWidth, worldDepth, seed, linkKinds})`: solves bold seeded curves (`road-solver.js`), plans grade separation (`road-grade.js`: crossing roads get a bridge or tunnel, re-rolled until `gradeViolations` is empty) and bakes one `RoadCurve` per link (`road-geometry.js`: polyline `px/py/pz`, arc-length LUT, height profile `features`). Built in `BoardScene.rebuildRoads()`; shared by `PathBatch` (mesh from `road-mesh.js`: one merged road mesh, one strip mesh, one arrow InstancedMesh, per-biome decorative styles, portals) and `CadetBatch` (animals walk it by distance in 2–3 lanes, follow `y`, hide underground). `board-layout.js` is the pure layout used by the scene and by the exhaustive `tests/road-grade.test.js`.
- Simulation timing is untouched: animals map sim progress `t` to road distance.
- `PathBatch.js` — draws every winding cobblestone road, lit owner-color overlay with scrolling directional chevrons, and direction arrowheads in **3 instanced draw calls**.
- `FortBatch.js` — renders the 5 animal habitat types (treehouse, cottage, fox den, rabbit burrow, owl nest) and owner flags.
- `ArticulatedCadetBatch.js` — renders animated 3D animals using a GPU `DataTexture` for limb transforms and doorway enter/exit scaling.
- `LabelBatch.js` — places crisp numeric troop badges tightly beside each fort while avoiding overlaps.

### 3. Deterministic AI & Comeback Balance
- `src/core/player-model.js` tracks a gentle skill estimate (`0..100`) stored locally in `localStorage`.
- `src/core/adaptive-ai.js` (with `ai-forecast.js`, `ai-personality.js`; see `docs/research/ai-dynamics.md`) plays by the **exact same rules** as the player — it can only call `engine.toggleStream()`. It uses a seeded PRNG (Xorshift32), so identical seeds always replay identically.
- `src/core/ai-lookahead.js` (with `ai-plans.js`, `ai-playout.js`; see `docs/research/smarter-opponent.md`) keeps the same rules and plays its plans out on a copy of the island first, one play-out per game step. `src/core/opponent.js` picks which of the two plays; call `stepOpponent`, not one of them.
- `computeDirectorState()` prevents unfair opening rushes and gives heavily outnumbered players breathing room for a comeback.

### 4. Local-Only Storage & Offline PWA
- `src/platform/store.js` stores progress, settings, stars, and language under `localStorage` key `pip-pocket-forts.v2`. Before every write it takes in what another tab stored meanwhile (`syncStore`, the rules in `save-merge.js`): a new field of the save that can grow in two tabs needs a rule there.
- A reward is saved when it is earned, not when it is shown: features add it on `won`, before the save. They draw on the result card on `resultDrawn`, which comes every time the card is drawn.
- `vite.config.js` uses `vite-plugin-pwa` (Workbox) to precache code, fonts, audio, icons, and images into `dist/` for full offline play. The root `sw.js` is only a dev shim.

## Common Tasks Cookbook

### Add or Edit a Level
1. The campaign has 200 levels in 10 chapters of 20. Levels 1–40 are written by hand in `src/levels/catalog.js`, 41–120 come from `src/levels/extra-generator.js` and 121–200 from `src/levels/master-generator.js`. `src/levels/index.js` puts them together.
2. Each level defines `id`, `name`, `biome`, `aiCadence`, `towers` (`{ id, x, y, owner, troops }` with normalized `0..1` coordinates), and `links` (`[[fromId, toId], ...]`).
3. Verify playability across all difficulty profiles:
   ```bash
   npm run oracle -- run 1 --profile kid --json
   node tools/verify-levels.mjs --seeds 3
   ```

### Add a Translation Key
1. Add the key to **all sixteen** locale files in `src/ui/locales/`. Dutch (`nl.js`) is used when the game has no language of the device. Text of a feature in `src/ui/features/` is different: `nl`, `fr`, `de` and `en` stand next to the feature (`registerFeatureMessages`), the other twelve under `features.<name>` in their locale file.
2. `tests/i18n.test.js` and `tests/languages.test.js` fail if a language misses a key, has one too many, or has other placeholders.
3. Reference the key via `t('section.key')` in JS or `data-i18n="section.key"` in `index.html`.

### Tweak Gameplay Balance Constants
1. Core tuning constants live at the top of `src/core/simulation.js` (`REGROWTH_INTERVAL`, `NEUTRAL_REGROWTH_INTERVAL`, `TOWER_TIER_2`, `TOWER_TIER_3`, `COMEBACK_REGROWTH_MUL`).
2. After changing any constant, run `npm run verify` — the oracle will check all 200 levels across 6 player/difficulty profiles (`1200` cells).

### Inspect the Game Headlessly
```bash
npm run oracle -- list
npm run oracle -- run 5 --profile kid --json
npm run oracle -- script 1 --script '0:p1>n1,30:n1>n2' --json
npm run oracle -- check --profiles all --json
```
See [docs/reference/cli-parity-flags.md](reference/cli-parity-flags.md) for all flags.

### The whole screen
In a browser tab that offers it (not on an iPhone or iPad, not in the installed game), the menu has a button for the whole screen and the settings a tile (`src/ui/fullscreen.js`, on pips-engine's `platform/fullscreen.js`). On a phone held upright, up to 440 px wide, only the tile: the menu has no room for a sixth button. An iPad is offered neither: Safari there leaves the full screen at a drag downwards and moves the page with the finger, which a page cannot stop. Its settings say to put the game on the home screen instead.

### How it is going (the grown-ups corner)
The first part of the corner, behind the sum: the same page as in the other Pip games (pips-engine `docs/parents.md`), drawn here by `src/ui/progress.js`. It reads the save only: the minutes of the last seven days, how far on the 200 islands, the album's stickers, and a question to ask the child. No score, percentage or time per island. `playLog` keeps the last 28 days with play on this device (`src/platform/play-limits.js` files a day when a later one begins); starting again empties it, and today's time stays, so that the daily limit holds. The privacy page names those 28 days.

## Code Quality

Three small tools keep the code tidy. You do not need to configure anything: `npm install` sets them up.

| Command | Tool | What it does |
| --- | --- | --- |
| `npm run lint` | [oxlint](https://oxc.rs) | Reads every JS file and reports bugs (errors) and suspicious code (warnings). Config: `.oxlintrc.json`. |
| `npm run lint:fix` | oxlint | Same, and fixes the simple problems for you. |
| `npm run deadcode` | [fallow](https://github.com/fallow-rs/fallow) | Finds files, exports and imports nobody uses, and circular imports. Config: `.fallowrc.json`. |
| `npm run duplicates` | fallow | Shows copy-pasted code (informational, never fails). |

**Errors vs warnings.** Errors fail the commit and the GitHub Pages deploy; fix them. Warnings are tidy-up hints (for example a function that is very long or has too many parameters): fix them when you touch that code, but they do not block you.

**Project rules** live in `tools/lint-rules/pip-rules.mjs` (an oxlint JS plugin, about 60 lines):
- `pip/no-modern-apis` - blocks `structuredClone`, `findLast`, `toSorted`, `Object.hasOwn` and similar. Safari/iOS 15 does not have them.
- `pip/storage-only-in-store` - `localStorage` may only be used in `src/platform/store.js`, so saves always go through the validated, recoverable save layer.

Tests and tools run under Node, so they are allowed `console.log` and are not checked for these browser rules.

**Pre-commit hook.** `.githooks/pre-commit` runs oxlint, fallow and `npm test` (about 20 seconds) before each commit. It is a plain shell script (no extra dependency); `npm install` activates it via `git config core.hooksPath .githooks`. In an emergency skip it with `git commit --no-verify`. CI runs the same checks, so a skipped hook is still caught on push.

Suppress a single false positive with `// oxlint-disable-next-line <rule>` (or `// fallow-ignore-next-line <issue>`) and say why in the same comment.

## Guardrails Before Opening a PR

Run the full check suite locally before committing:

```bash
npm run verify
```

This runs these checks in order:
0. **`npm run lint`** — oxlint (see [Code Quality](#code-quality)).
1. **`npm run test`** — Node unit, geometry, animation, biome, label, language and level-oracle tests.
2. **`npm run build`** — Production Vite + VitePWA build into `dist/`.
3. **`npm run lint:compat`** — Ensures browser compatibility down to **Safari/iOS 15+**, **Chrome/Edge 111+**, and **Firefox 114+** (no CSS nesting, ES5 bootstrap check, paired `-webkit-backdrop-filter`).
4. **`npm run lint:licenses`** — Licences of the shipped software and fonts.
5. **`node tools/verify-levels.mjs`** — Full 200-level campaign oracle check at live parity.

Also keep these repository conventions in mind:
- Keep **`src/styles.css` strictly 1 CSS rule per line** (enforced by `tests/ui-targets.test.js`).
- Keep interactive touch targets **`>= 44px`** (WCAG 2.5.5 floor).
- Never use `Math.random()` inside animation or simulation modules — keep runs deterministic.
- Commit clean descriptive variable names; avoid generic secret-like identifiers (such as `KEY` or `cacheKey` paired with string literals) so secret scanners stay happy.

## Deploying to GitHub Pages

The repository includes `.github/workflows/deploy.yml`, which automatically builds, tests, lints, and deploys `dist/` to **GitHub Pages** on every push to `main`.

The same checks run on every pull request to `main`, without publishing. A second job plays the start of a battle in Chromium and in WebKit, the engine of Safari (`tests/e2e/smoke.mjs`): no error, no request to another server, ten seconds of play. It also plays an update that takes over while the page of before still runs (`tests/e2e/update.mjs`): an iPad may stop a hidden page before it can reload, and the languages are fetched later, so that page reloads when it is seen again on the menu, never over a battle or a dialog. A push to `main` publishes only when both jobs are green. To run it here:

```bash
npm run build
npm run e2e                 # Chromium (PIP_CHROMIUM=... for another one)
npm run e2e:update          # an update takes over from an open page
npm run e2e -- webkit       # needs `npx playwright install webkit`
```

To enable it once on GitHub:
1. Open **Settings → Pages** in the repository.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or trigger the **Deploy to GitHub Pages** workflow manually from the Actions tab).
