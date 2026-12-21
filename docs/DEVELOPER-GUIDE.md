# Developer Guide

Welcome to **Pip’s Pocket Forts**! This guide is written so a new or junior developer can understand how the project fits together, make a safe change, and verify it before opening a pull request.

## Architecture at a Glance

The most important design rule in this repository is **strict separation between game rules and 3D/DOM presentation**:

- The **simulation** (`src/game/engine.js` and `src/game/adaptive-ai.js`) is pure JavaScript with **zero DOM, canvas, or Three.js imports**. It runs identically in the browser and inside Node.js tests/CLI tools.
- The **presentation** (`src/game/BoardScene.js`, `*Batch.js`, `src/ui.js`) reads simulation state and renders it smoothly using instanced Three.js meshes and minimal DOM updates.

```mermaid
flowchart LR
  HTML["index.html"] --> Main["src/main.js (boot & 1/60s loop)"]
  Main --> Engine["src/game/engine.js (pure rules)"]
  Main --> AI["src/game/adaptive-ai.js (fair opponent)"]
  Main --> Interp["src/game/render-interpolation.js"]
  Interp --> Board["src/game/BoardScene.js (Three.js scene)"]
  Board --> Batches["FortBatch · PathBatch · ArticulatedCadetBatch · LabelBatch"]
  Main --> UI["src/ui.js (HUD, map, modals)"]
  Main --> Input["src/game/GameInput.js (touch, mouse, keys)"]
  Input --> Engine
  CLI["tools/verify-levels.mjs & level-cli.mjs"] --> Runner["src/game/level-runner.js"]
  Runner --> Engine
  Runner --> AI
```

## Key Concepts

### 1. Fixed Timestep + Render Interpolation
- Both the live game (`src/main.js`) and the headless oracle (`src/game/level-runner.js`) advance the simulation in exact **`1/60 s`** steps.
- Screens run at 30 Hz, 60 Hz, 120 Hz, or 144 Hz, so `src/game/render-interpolation.js` blends marching troop positions between the previous and current simulation tick. This gives silky motion without ever altering gameplay physics.

### 2. Instanced Rendering (`*Batch.js`)
To keep performance smooth on phones and tablets, the game avoids creating hundreds of separate draw calls:
- `PathBatch.js` — draws every winding cobblestone road, lit owner-color overlay with scrolling directional chevrons, and direction arrowheads in **3 instanced draw calls**.
- `FortBatch.js` — renders the 5 animal habitat types (treehouse, cottage, fox den, rabbit burrow, owl nest) and owner flags.
- `ArticulatedCadetBatch.js` — renders animated 3D animals using a GPU `DataTexture` for limb transforms and doorway enter/exit scaling.
- `LabelBatch.js` — places crisp numeric troop badges tightly beside each fort while avoiding overlaps.

### 3. Deterministic AI & Comeback Balance
- `src/game/player-model.js` tracks a gentle skill estimate (`0..100`) stored locally in `localStorage`.
- `src/game/adaptive-ai.js` plays by the **exact same rules** as the player — it can only call `engine.toggleStream()`. It uses a seeded PRNG (Xorshift32), so identical seeds always replay identically.
- `computeDirectorState()` prevents unfair opening rushes and gives heavily outnumbered players breathing room for a comeback.

### 4. Local-Only Storage & Offline PWA
- `src/store.js` stores progress, settings, stars, and language under `localStorage` key `pip-pocket-forts.v2`.
- `vite.config.js` uses `vite-plugin-pwa` (Workbox) to precache code, fonts, audio, icons, and images into `dist/` for full offline play. The root `sw.js` is only a dev shim.

## Common Tasks Cookbook

### Add or Edit a Level
1. Campaign levels 1–20 live in `src/levels.js`; levels 21–120 are generated/configured in `src/levels-extra.js`.
2. Each level defines `id`, `name`, `biome`, `aiCadence`, `towers` (`{ id, x, y, owner, troops }` with normalized `0..1` coordinates), and `links` (`[[fromId, toId], ...]`).
3. Verify playability across all difficulty profiles:
   ```bash
   npm run oracle -- run 1 --profile kid --json
   node tools/verify-levels.mjs --seeds 3
   ```

### Add a Translation Key
1. Add the key to **all four** locale files: `src/locales/nl.js` (default), `src/locales/fr.js`, `src/locales/de.js`, and `src/locales/en.js`.
2. `tests/i18n.test.js` fails automatically if any locale is missing a key or contains an extra mismatched key.
3. Reference the key via `t('section.key')` in JS or `data-i18n="section.key"` in `index.html`.

### Tweak Gameplay Balance Constants
1. Core tuning constants live at the top of `src/game/engine.js` (`REGROWTH_INTERVAL`, `NEUTRAL_REGROWTH_INTERVAL`, `TOWER_TIER_2`, `TOWER_TIER_3`, `COMEBACK_REGROWTH_MUL`).
2. After changing any constant, run `npm run verify` — the oracle will check all 120 levels across 6 player/difficulty profiles (`720` cells).

### Inspect the Game Headlessly
```bash
npm run oracle -- list
npm run oracle -- run 5 --profile kid --json
npm run oracle -- script 1 --script '0:p1>n1,30:n1>n2' --json
npm run oracle -- check --profiles all --json
```
See [docs/reference/cli-parity-flags.md](reference/cli-parity-flags.md) for all flags.

## Guardrails Before Opening a PR

Run the full check suite locally before committing:

```bash
npm run verify
```

This runs four checks in order:
1. **`npm run test`** — 434+ Node unit, geometry, animation, biome, label, and level-oracle tests.
2. **`npm run build`** — Production Vite + VitePWA build into `dist/`.
3. **`npm run lint:compat`** — Ensures browser compatibility down to **Safari/iOS 16.4+**, **Chrome/Edge 111+**, and **Firefox 114+** (no CSS nesting, ES5 bootstrap check, paired `-webkit-backdrop-filter`).
4. **`node tools/verify-levels.mjs`** — Full 120-level campaign oracle check at live parity.

Also keep these repository conventions in mind:
- Keep **`styles.css` strictly 1 CSS rule per line** (enforced by `tests/ui-targets.test.js`).
- Keep interactive touch targets **`>= 44px`** (WCAG 2.5.5 floor).
- Never use `Math.random()` inside animation or simulation modules — keep runs deterministic.
- Commit clean descriptive variable names; avoid generic secret-like identifiers (such as `KEY` or `cacheKey` paired with string literals) so secret scanners stay happy.

## Deploying to GitHub Pages

The repository includes `.github/workflows/deploy.yml`, which automatically builds, tests, lints, and deploys `dist/` to **GitHub Pages** on every push to `main`.

To enable it once on GitHub:
1. Open **Settings → Pages** in the repository.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or trigger the **Deploy to GitHub Pages** workflow manually from the Actions tab).
