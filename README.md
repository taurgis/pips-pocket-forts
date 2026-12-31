# Pip’s Pocket Forts

[![Live Demo](https://img.shields.io/badge/demo-GitHub%20Pages-1db954?logo=github&logoColor=white)](https://taurgis.github.io/pips-pocket-forts/)
[![Version](https://img.shields.io/badge/version-2.0.0-indigo)](package.json)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-049ef4?logo=three.js&logoColor=white)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)](https://vite.dev/)
[![PWA](https://img.shields.io/badge/PWA-offline%20ready-1db954)](vite.config.js)
[![Languages](https://img.shields.io/badge/languages-16-blue)](#languages--privacy)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/taurgis)

<p align="center">
  <a href="https://taurgis.github.io/pips-pocket-forts/" title="Play Pip’s Pocket Forts in your browser">
    <img src="docs/screenshots/menu-desktop.png" alt="Pip’s Pocket Forts main menu: click to play the game in your browser" width="720">
  </a>
  <br>
  <a href="https://taurgis.github.io/pips-pocket-forts/"><strong>▶ Play now: taurgis.github.io/pips-pocket-forts</strong></a>
  <br>
  <sub>Free, no ads, works offline. On iPhone/iPad (iOS 15+): open in Safari, tap Share → “Add to Home Screen”.</sub>
</p>

A mobile- and desktop-friendly, offline-playable **3D tactical tower-capture game (PWA)** designed for kids aged ~7 and up. Help Pip and his animal friends connect forts across **200 islands** (10 chapters), outsmart a fair adaptive opponent using **Wooden Arch Bridges**, **Secret Tunnels**, and **Balloon Treehouses**, and capture every enemy fort — with **zero ads, accounts, tracking, loot boxes, or FOMO** (optional, off-by-default crash reports are the only thing that can ever leave the device; see [Crash reports](#crash-reports-opt-in)).

## Screenshots

| Desktop Gameplay | Main Menu | Mobile Portrait |
| --- | --- | --- |
| ![Desktop gameplay showing winding cobblestone roads with forward-pointing chevrons and marching animals](docs/screenshots/gameplay-desktop.png) | ![Main menu showing the live 3D attract island and Pip the fox](docs/screenshots/menu-desktop.png) | ![Mobile portrait gameplay with thumb-friendly controls and clear troop labels](docs/screenshots/gameplay-mobile.png) |

## Highlights

| Feature | Details |
| --- | --- |
| **200-Level Campaign & 10 Chapters** | Kishōtenketsu + Sawtooth pacing across **200 islands** and 12 distinct high-contrast biomes (meadow, desert pyramids, neon holo-deck, winter snow, ancient forest arch, obsidian boss pillars, and more). |
| **Bridges, Tunnels & Balloon Treehouses** | Chapters 7–10 introduce **Wooden Arch Bridges** (`+22%` crossing speed), **Secret Tunnels** (`+45%` speed, clash-immune flanking), **Balloon Treehouses** (sky-drop bypass over roads to ANY fort), and **Grand Strategy** combining all three. |
| **5 Animal Species & Custom Huts** | Articulated squirrels, hedgehogs, foxes, rabbits, and owls marching in and out of matching habitats (treehouses, cottages, fox dens, rabbit burrows, and owl nests) with smooth doorway animations. |
| **Kid-Friendly Tactical Depth** | Tower Tiers (at **12** and **28** troops for faster player regrowth and stream cadence), mid-road 1:1 troop clashes, heroic comeback courage when trailing, and an adaptive AI director that avoids unfair rushing or snowballing. |
| **Winding Cobblestone Roads & Juicy Feedback** | Curved brick roads that light up in the owner’s color with animated directional chevrons, magnetic drag snapping, capture shockwaves, confetti bursts, combo toasts, and synthesized audio. |
| **Offline PWA & Accessibility** | Installable on Android, desktop, and iOS Safari; precached assets, reduced-motion mode, speech read-aloud support, quality presets, and full localization in **sixteen languages** (see [Languages & Privacy](#languages--privacy)). |
| **Privacy-First** | Zero analytics, ad networks, accounts, or external runtime CDNs. Progress, language, and settings stay locally in `localStorage` (`pip-pocket-forts.v2`). Crash reports are opt-in for grown-ups only and off by default. |

## How to Play & Controls

- **Send troops:** Drag with touch or mouse from a **blue player fort** to a connected fort (magnetic drop-assist helps on smaller screens). Tap-to-send works too: tap the source fort, then tap the target fort.
- **Stop a stream:** Drag or toggle the same line again to close it. Active lines send **1 animal per second** along the road (faster at higher player Tower Tiers).
- **Regrow & upgrade:** Forts grow over time (up to **99** troops). Reaching **12** and **28** troops unlocks player Tower Tiers for faster regrowth and marching streams.
- **Win condition:** Capture every enemy fort on the island. If you lose your forts, you can calmly retry at any time.
- **Camera controls:**
  - Drag empty ground (or neutral/enemy forts) to **pan**.
  - **Orbit** with right-click drag, `Alt/Option + Left-Drag`, `Shift + Left-Drag`, `Q`/`E`, or the on-screen camera dock buttons.
  - Scroll / pinch or use the dock buttons to **zoom** and **reset view**.

## Quick Start & Development

Requires **Node.js** and **npm**. New to the codebase? Start with the **[Developer Guide](docs/DEVELOPER-GUIDE.md)** for architecture diagrams, conventions, and a task cookbook.

```bash
npm install
npm run dev                 # Vite dev server with HMR
npm run build               # Immutable production build in dist/
npm run preview             # Serve the production build locally
```

To deploy, upload the contents of **`dist/`** to any static HTTP(S) host. Service workers require HTTPS or `localhost`. The root `sw.js` is only a development shim; **VitePWA** generates the production service worker and precache manifest during `npm run build`.

## Deploying to GitHub Pages

This repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) to test, build, compatibility-lint, and publish `dist/` to **GitHub Pages** automatically on every push to `main`:

1. Open **Settings → Pages** in your GitHub repository.
2. Under **Build and deployment → Source**, select **GitHub Actions**.
3. Push to `main` (or run **Deploy to GitHub Pages** manually from the **Actions** tab).

Because `vite.config.js` uses `base: './'` and relative PWA paths, the app works cleanly under `https://taurgis.github.io/pips-pocket-forts/` as well as custom domains.

## Testing, Verification & Level Oracle

```bash
npm run verify              # All Node tests + build + compat lint + campaign oracle
npm run test                # Node unit test suite only
npm run lint:compat         # Browser compat check (Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+)
npm run build
node tools/verify-levels.mjs --seeds 3 --json
npm run oracle -- list
npm run oracle -- run 1 --profile kid --json
npm run oracle -- run 2 --profile kid --seeds 3 --json
npm run oracle -- check --profiles all --json
npm run oracle -- script 1 --script '0:p1>n1,30:n1>n2' --json
```

All browser-independent tools share a single simulation core (`src/core/level-runner.js`). Both the live game and the oracle run on fixed **1/60 s** simulation steps. Script replay is player-only by default; actions for other owners require an explicitly labeled debug mode and never count as win proof. Empty selections and silent parameter clamps are treated as errors rather than false green runs. Frustration metrics are deterministic **proxies**, not proof of real-world fun or perceived frustration.

See [CLI parity and flags](docs/reference/cli-parity-flags.md) and `npm run oracle -- --help` for full details.

## Project Structure

- `src/main.js` — App bootstrap, screens, and live frame loop.
- `src/core/simulation.js` — Pure simulation rules; `adaptive-ai.js`, `ai-lookahead.js` and `player-model.js` — fair adaptive opponents (`opponent.js` picks one) and AI director.
- `src/core/level-runner.js` — Shared headless simulation core for CLI and oracle verification.
- `src/render/board/BoardScene.js`, `FortBatch.js`, `CadetBatch.js`, `ArticulatedCadetBatch.js`, `PathBatch.js`, `LabelBatch.js` — Three.js scene, instanced rendering, curved cobblestone roads, and HUD labels.
- `src/render/biomes/biome-variants.js`, `biome-geometry.js`, `animal-variants.js`, `animal-rig.js`, `animal-motion.js` — Biomes, landmarks, animal rigs, and doorway/gait animation.
- `src/render/Engine.js`, `QualityManager.js`, `PostFX.js`, `textures.js` — WebGL engine, quality tiers, post-processing and procedural textures; `src/audio/` — Web Audio music and effects.
- `src/levels/catalog.js` + `generated-levels.js` + `master-levels.js`, together in `index.js` — The 200 campaign levels (10 chapters, including Bridges, Tunnels, and Balloon Treehouses).
- `src/ui/locales/` — the sixteen translations; `src/ui/i18n.js`, `src/audio/pip-voice.js` (voice and read-aloud come from `pips-engine`), `src/ui/ui.js`, `src/platform/pwa.js`.
- `tests/` — Unit, geometry, animation, biome, compatibility, and level-oracle regression tests.
- `tools/` — Level CLI, verification oracle, clearance/animation/label/audio proofs, and asset generators.
- `docs/DEVELOPER-GUIDE.md` — Onboarding guide and cookbook for junior developers.
- `docs/screenshots/` — Live desktop and mobile screenshots.
- `docs/research.md` — Research index; `docs/reference/README.md` — curated reports and verification evidence.

Product requirements live in [docs/goal-and-requirements.md](docs/goal-and-requirements.md); technical invariants live in [docs/architecture.md](docs/architecture.md).

## Languages & Privacy

The game ships in sixteen languages: Arabic, Chinese (Simplified), Dutch, English, French, German, Hindi, Indonesian, Italian, Japanese, Korean, Polish, Portuguese (Brazil), Russian, Spanish and Turkish. It follows the device language. After the first successful load, all code, fonts, audio, visuals, and level data are precached for offline play.

No analytics, ads, user accounts, or external runtime CDNs are used. Reading aloud only uses voices that are on the device. Everything is stored locally under `localStorage` key `pip-pocket-forts.v2`. That includes the play time of the last 28 days of play, which a grown-up sees under *How it is going* in the grown-ups corner.

The full [privacy page](https://taurgis.github.io/pips-pocket-forts/privacy.html) (source: [public/privacy.html](public/privacy.html)) says who is responsible and what leaves the device, in all sixteen languages.

### Crash reports (opt-in)

To help fix bugs, a grown-up can turn on **Send crash reports** in the grown-ups corner (behind the grown-up check, section *About*). It is **off by default** and nothing changes for players who never turn it on.

- **When it can be offered:** if the game hits an error while reports are off, a calm notice (never during a match) says a grown-up can turn them on. *No thanks* hides it for good. The notice itself sends nothing.
- **What is sent, only when switched on:** the error message and stack trace (the place in the game's code), the game version and `production`. That error that triggered the notice is sent once, right after opting in.
- **What is never stored:** names, IP addresses (`dataCollection.userInfo: false`, an explicit `ip_address: null`, and the Sentry project's “Prevent Storing of IP Addresses” switch is on; Sentry does keep the rough country/city it looks up from the connection before dropping the IP), device or browser details (no user agent, page URL, OS or device context), save data, settings, clicks/breadcrumbs, screen recordings (no Session Replay), performance tracing or sessions.
- **How:** the [Sentry](https://sentry.io) browser SDK is loaded only after opt-in (a separate chunk, never in the main bundle) and every event is scrubbed again before it is sent ([`src/platform/crash-reports.js`](src/platform/crash-reports.js)). Turning it off stops sending immediately. Offline, nothing is loaded.
- **Restoring a backup** never switches reports on; a grown-up does that on each device.
- **Builds without a DSN** (forks, local builds) have no switch and send nothing. The deploy sets `VITE_SENTRY_DSN` and `VITE_RELEASE`.

Measurement reports only claim what was actually measured. Draw-call counts are workload indicators, **not FPS measurements**. Emulated mobile viewports are not physical devices; final conclusions about frame time, battery life, usability, and fun require testing on real hardware and with kids. See the individual reports in `docs/reference/` for exact evidence boundaries.

## Support

If you or your kids enjoy Pip’s Pocket Forts, you can support its development:

<a href="https://buymeacoffee.com/taurgis" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="45"></a>

## Credits

All 3D models, icons, textures and sound effects are generated by the game's own code and tools. Open-source software and fonts used by the game (three.js, Workbox, Bricolage Grotesque, Manrope) are listed with their licences in [`public/THIRD_PARTY_NOTICES.txt`](public/THIRD_PARTY_NOTICES.txt), also linked from the in-game settings.

The tunes of several music themes come from tracks generated with Google Flow Music (AI). They were arranged for this game with software and by AI. We claim no rights in the tunes themselves. The game plays them with its own code; there are no recordings.

## License

The code of Pip's Pocket Forts is released under the [MIT License](LICENSE). The name "Pip's Pocket Forts" is not covered by that licence; please give forks their own name. Third-party software and fonts keep their own licences (see Credits above).
