# iOS 15 support, offline PWA, save safety and code-quality tooling

Status: implemented (Dec 2026).

## iOS 15 Safari floor
- Vite `build.target: ['es2021', 'safari15']` lowers three r187's static class blocks/fields.
- `src/polyfills.js`: `.at` and `Object.hasOwn` (Safari 15.4+ only).
- PostFX only when EXT_color_buffer_float/half_float exists (`canRenderHalfFloat`).
- `public/unsupported.js` (ES5) probes syntax and shows a friendly message on older browsers.
- `tools/compat-lint.mjs` parses the bundle at ecmaVersion 2021 and bans post-15 APIs (structuredClone, findLast, toSorted, Array.fromAsync, crypto.randomUUID, showModal, …).

## GitHub Pages
Pages source switched from legacy branch serving to GitHub Actions (`.github/workflows/deploy.yml`: lint, fallow, test, build, compat, deploy).
Wall-clock perf budgets in tests run locally only (shared CI runners are 2–5x slower and noisy).

## Offline PWA and updates
- vite-plugin-pwa, Workbox precache, `navigator.storage.persist()`.
- `registerType: 'prompt'`: a new version shows a banner with an Update button in menu/map only (never mid-level),
  or applies when the page is hidden. Checks every 30 min and when the app becomes visible.

## Save safety (no frustrated kids)
- Checksummed envelope `{version: 2, savedAt, checksum (FNV-1a), data}`, verified writes, rotating backup key.
- Load chain: main → backup → legacy key → defaults; every field sanitised; export/import.
- Language follows the browser until the player picks one (`localeChosen`).
- Sound is OFF by default; once the player toggles it, the choice is remembered (`soundChosen`).

## Changed 2026-12-22 (found by the Wind-Ups audits)
- An automatic update now reloads only if the app is still hidden at that moment. If the child is back (iOS
  freezes hidden pages), the Update button appears instead. No automatic update while any dialog is open: a
  parent pasting a backup switches apps.
- Another tab or window writing the save is taken over at once (`watchStore`, `storage` event), so a stale tab
  cannot undo newer progress.
- A module bundle that fails to download shows a localized "could not start" screen with Reload
  (`public/unsupported.js`) instead of a spinner that never stops.
- Progress does not move from Safari into the installed app; the install guide says so.

## Changed 2026-12-22: install steps and launch images
- The iPhone install steps cover iOS 26: Share can sit behind ⋯, and there can be a switch to open the site as a
  web app that has to stay on ([MacRumors](https://www.macrumors.com/how-to/save-safari-bookmark-web-app-iphone-home-screen/)).
  The switch is described instead of quoted, because its label in each language was not checked. Not tried on a device.
- Launch images now exist upright and on their side, and for the 402x874, 420x912, 440x956, 744x1133, 834x1210 and
  1032x1376 point screens. `tools/make_icons.py` generates them; they stay out of the precache.

## Tooling
- oxlint (`.oxlintrc.json`) with custom rules `pip/no-modern-apis` and `pip/storage-only-in-store` (`tools/lint-rules/pip-rules.mjs`).
- fallow dead-code (`.fallowrc.json`).
- `.githooks/pre-commit`: lint, fallow, tests.
