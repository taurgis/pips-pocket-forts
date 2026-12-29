# Working on Pip's Pocket Forts

The game is built and online: 200 islands, 16 languages. A child of about seven joins forts with lines and takes every enemy fort. Read this, then [`docs/DEVELOPER-GUIDE.md`](docs/DEVELOPER-GUIDE.md) for how the parts fit and how to make a change, and [`src/README.md`](src/README.md) for what is in each folder. [`docs/architecture.md`](docs/architecture.md) and [`docs/goal-and-requirements.md`](docs/goal-and-requirements.md) are in Dutch. Parts of these documents describe an earlier state (fewer levels and languages): where a document and the code differ, the code leads.

## Set up and commands
Plain JavaScript (ES modules), Three.js, built with Vite, for Safari/iOS 15.

| Command | What it does |
| --- | --- |
| `npm ci` | install; this also turns on the pre-commit hook |
| `npm run dev` | the game on this machine |
| `npm run verify` | lint, tests, build, iOS 15 floor, licences and the level oracle |
| `npm run deadcode` | unused files and exports; not part of `verify`, but GitHub runs it |
| `npm test` | the unit tests alone; `node --test tests/<file>.test.js` for one file |
| `npm run build && npm run e2e` | a battle in a real browser (`npx playwright install chromium` once) |
| `npm run oracle -- --help` | play levels without a browser |

## Rules that are never negotiable
1. No ads, tracking, accounts, or runtime requests to other servers. The only exception is crash reports, which are off until an adult turns them on.
2. Runs on Safari/iOS 15 (`npm run lint:compat`).
3. `src/core/` imports no DOM, no canvas and no Three.js. Simulation and animation use no `Math.random()`: the same seed gives the same game.
4. Only `src/platform/store.js` touches `localStorage`. Never call `localStorage.clear()`: the other Pip games live on the same origin.
5. Colour is never the only signal.
6. Every text on screen is a message key, in all 16 languages (`src/ui/locales/`, `tests/languages.test.js`). The page says `translate="no"`: the game has its own languages.
7. `src/styles.css` keeps one rule per line, and nothing to tap is smaller than 44 px (`tests/ui-targets.test.js`).
8. The tunes come from AI-made tracks. README and `public/THIRD_PARTY_NOTICES.txt` say so, and must keep saying so.

## Changing the game
`main` is what is live: a push to it publishes the game.
1. `git fetch origin main`, then start a branch from `origin/main`.
2. Name the files in `git add`; do not use `git add -A`.
3. `npm run verify` and `npm run deadcode`, after merging or rebasing on the newest `origin/main`.
4. Push the branch and open a pull request to `main`. Merge only when the checks are green.
5. After the merge, look at the checks and the publish step on `main`. If something is red or broken, fix it or revert it with a new pull request first.

Never force-push `main`, and never rewrite a commit that is on it.

## Before you call a change done
- Never skip, weaken or delete a test to get to green.
- If you changed a screen or the board, `npm run build && npm run e2e` is green too.
- For anything visible, look at it at 375x667 and 1024x768.
- State what you did not check. A phone-sized browser is not a phone, and draw calls are not frames per second.
- Update the document your change makes wrong, in the same pull request.

## The engine
Sound, Pip the fox, languages, some screen behaviour and more come from [pips-engine](https://github.com/taurgis/pips-engine), which the Pip games share; `package.json` pins the commit. The skill `using-pips-engine` (in `.agents/skills/`, and in `.claude/skills/` for Claude Code) says what comes from it and where a change belongs: read it before you touch anything that imports from `pips-engine`. Never edit `node_modules/`. Pocket Forts keeps more of its own than the other games, such as its troops and its board.

The skill is installed from the engine with [forward-nexus](https://www.npmjs.com/package/forward-nexus): do not edit it here. `npx forward-nexus@3 update -y` takes the newest text.
