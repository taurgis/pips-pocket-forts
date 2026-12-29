---
name: using-pips-engine
description: Explains pips-engine, the code that the Pip games share, from inside a game - what comes from it, how a game pins it, where a change belongs and how to move the pin. Use when work in a Pip game touches an import from pips-engine or a file that only re-exports it, when changing Pip the fox, menus, settings, start or level screens, sound, the save, board light, shared tests or checks, or when moving the engine pin.
---

# Using pips-engine in a game

`pips-engine` is the code that the Pip games share (`https://github.com/taurgis/pips-engine`, MIT). A game takes it as a package from GitHub, pinned to one commit, and Vite builds it into the game. Nothing is loaded from it at run time.

## Read the version the game has, not the newest
1. The pin is in `package.json`: `"pips-engine": "github:taurgis/pips-engine#<commit>"`.
2. The code that runs is in `node_modules/pips-engine/` (run `npm ci` first). Its types are in `types/`.
3. Its documents are not installed. Read them at the pinned commit: `https://github.com/taurgis/pips-engine/blob/<commit>/docs/how-to.md`, or `git show <commit>:docs/how-to.md` in a checkout of the engine.
4. Which files of this game come from the engine: `grep -rn "pips-engine" src tools tests vite.config.js`. A file of one line, `export * from 'pips-engine/...'`, only keeps the old path working.

The engine on `main` may be ahead of the pin. A file, argument or section that exists there may not exist in the game yet.

## What comes from where
| Import | In the engine | What it holds |
| --- | --- | --- |
| `pips-engine/fox/` | `src/fox/` | Pip: figure, poses, moods, moves |
| `pips-engine/creatures/` | `src/creatures/` | animals of one mesh |
| `pips-engine/look/` | `src/look/` | toon materials, ink line, renderer, lights, quality, pace |
| `pips-engine/world/` | `src/world/` | land far off, places, what lives in a background |
| `pips-engine/ui/`, `i18n/`, `input/` | `src/ui/`, `src/i18n/`, `src/input/` | screens, dialogs, settings, cards, languages, keyboard |
| `pips-engine/audio/` | `src/audio/` | music, effects, Pip's voice, reading aloud |
| `pips-engine/feel/` | `src/feel/` | the party at a win, touch marks, wave between levels |
| `pips-engine/app/`, `platform/`, `shared/` | `src/app/`, `src/platform/`, `src/shared/` | wiring, the save, install and updates, the journey through levels |
| `pips-engine/testing/` | `testing/` | test helpers, fakes, rules and browser tests |
| `pips-engine/check/`, `page/`, `brand/`, `sound/` | `tools/` | licences, iOS 15 floor, lint rules, page, icons, pictures |
| `.github/workflows/deploy.yml` | `.github/workflows/game.yml` | the checks and publish jobs, called at a commit of the engine |

Not every game takes every part.

## Where a change belongs
- **Only this game does it:** change it in the game. If the engine's part needs to know about it, it goes in as an argument (`extras`, a palette, a floor, a save key).
- **The code is the engine's** (under `node_modules/pips-engine/`, or behind a one-line re-export): change it in the engine repository, give it a version there, then move this game's pin. Its own `AGENTS.md` says how.
- **Never edit `node_modules/`, and never copy an engine file into the game** to change it.
- **The engine has no argument for what the game needs:** add one in the engine. The engine never names a game.
- A fix in the engine reaches a game only when that game's pin moves.

## Moving the pin
1. Read `CHANGELOG.md` of the engine from the old version to the new one. A version marked "looks" changes what a child sees: the owner sees pictures first.
2. Put the full commit of a version on the engine's `main` in `package.json`, and the same commit in `uses: taurgis/pips-engine/.github/workflows/game.yml@<commit>` of `deploy.yml`, where the game has that line.
3. `npm install`, then `npm run verify`, and `npm run e2e` when a screen or the board is touched.
4. A game that keeps baked pictures of Pip (`art/baked/`) bakes them anew with `npm run bake -- pip pip-low` when Pip changed. Look at them before committing.

From a checkout of the engine, `npm run roll-out -- <commit> <game>` does steps 2 to 4 and checks the game.

## Taking a part the game still has of its own
Follow the matching "A game takes ..." section of the engine's `docs/how-to.md` at the version you move to. Moving in changes no pixel, sound or saved byte, and no check gets weaker. The section says how to prove it.

## Traps
- `three` is a peer dependency at the game's exact version. A second copy breaks `instanceof` and doubles the download.
- `.npmrc` has `allow-git=root`, or npm 12 refuses the package.
- `plainMaterial` and the toon light exist once. A game with its own `materials.js` re-exports them from `pips-engine/look/materials.js`.
- A game's own CSS comes after the engine's `@import`, so the game wins a tie.
