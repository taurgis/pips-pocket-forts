# `src/` — how the game code is organised

Start reading at **`main.js`**: it boots the game, wires every part together and runs the frame loop.

| Folder | What lives here | Uses Three.js? |
| --- | --- | --- |
| `core/` | The **game rules**: the deterministic battle simulation (`simulation.js`), the computer opponents (`adaptive-ai.js`, `ai-lookahead.js`; `opponent.js` picks one), the player skill model and the headless level runner used by tests and tools. | No — pure logic, easy to unit-test |
| `levels/` | The **campaign**: `index.js` exports `LEVELS` (200 islands); authored levels plus the seeded generators for chapters 3–10. | No |
| `render/` | Everything you **see**: the WebGL `Engine`, quality tiers, post-processing, textures, colours. | Yes |
| `render/materials.js` | The shared **soft-toy look**: global toon lighting patch + inverted-hull ink outlines (tier-gated via `preset.outlines`). | Yes |
| `render/board/` | The island scene: forts, roads, labels, effects (`BoardScene.js` is the conductor). | Yes |
| `render/animals/` | The marching animals: rig, motion, instanced batches and path spacing. | Yes |
| `render/biomes/` | Island styles, props and decorations per chapter. | Yes |
| `input/` | Touch, mouse and keyboard handling (`GameInput.js`). A press that nothing answers is told (`onNothing`), and gets a ring and a soft tick (`pips-engine/feel/touch`); the calm rules of `styles.css` leave the ring its fade. | Reads the scene |
| `ui/` | The HTML menus/HUD (`ui.js`), translations (`i18n.js`, `locales/`). Into a new island a bank of clouds drifts over the screen (`passage.js` draws it, `pips-engine/feel/passage` keeps the time; a restart has none, and calm motion only fades). Taps: a slid one still counts, a quick one on what has just changed is dropped (`ui/base/slid-taps.js` and `ghost-taps.js` of `pips-engine`), and the result card waits for a pause (`settle.js`). `map/` is the island map: a bridge past twenty islands of ten levels. Its pictures are made with `npm run map` of `pips-engine`, not by hand. | No |
| `audio/` | Procedural themed music (`music/`; three themes with a written tune, instruments computed into buffers), adaptive layers, SFX, mix graph, Pip's chirp voice (`pip-voice.js`) and per-line read-aloud via `speechSynthesis` (`read-aloud.js`). See `docs/research/audio-music-glowup.md`. | No |
| `platform/` | Browser services: save games (`store.js`), PWA/offline (`pwa.js`), debug hooks. | No |

**Naming:** files that export a class use `PascalCase.js` (`BoardScene.js`); other modules use `kebab-case.js` (`adaptive-ai.js`).

**Rules of thumb**
- `core/` and `levels/` must never import from `render/`, `input/`, `ui/ui.js` or the DOM (plain locale data in `ui/locales/` is fine) — that keeps the rules testable in Node.
- Only `platform/store.js` touches `localStorage` (enforced by `npm run lint`).
- Stay within the Safari/iOS 15 floor (enforced by `npm run lint` and `npm run lint:compat`).

## Procedural islands (`render/biomes/island-shape.js`, `island-mesh.js`)

Every level gets its own island, seeded from the level id: a star-shaped coast (`generateIsland`) that always
encloses all forts and road samples (margin `COAST_FORT`/`COAST_ROAD`), a play mask whose corridor is exactly
`PLAY_Y` flat (hills/beach only outside it), satellite islets, Poisson-disc scatter (`scatterIsland`,
`scatterAccents`) that respects `TREE_CLEAR`/`ROCK_CLEAR`, and one vertex-coloured shell mesh
(`buildIslandShell`: grass → sand → cliff strata → underside, + foam ring). The 7 terrain styles are
parameters in `STYLE_OVERRIDES`. `TIER_DETAIL` scales mesh resolution per quality tier (low ≈ legacy cost).
`BoardScene` fits the camera to `island.fitPoints()`. Contract tests: `tests/island-shape.test.js`.
