# PWA — Offline-First & Install

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation.

> **Hard constraint:** zero network requests after first load, in all four languages (NL/FR/DE/EN). Everything precached on first load.

## 1. Service workers — sourced facts

- A service worker is a **network proxy inside its scope**: it intercepts requests and can answer from the **Cache Storage API**, from the network, or from a local algorithm — this is what makes offline use possible. [S5]
- A service worker is **not available on first load** and doesn't control the registering page until the next navigation; treat it as **optional / progressive enhancement**, never required for core features. [S5]
- Registration happens after a feature check: `navigator.serviceWorker.register('/sw.js')`. [S5]
- **Scope** is determined by the sw file's folder: keep it **as close to the app root as possible**, only **one** sw per scope, and don't load the sw from a CDN. [S5]
- Lifecycle: `register()` → `install` (fires **once**, silently, no permission prompt) → `activate`. [S5]
- Updates are detected by **byte difference** of the sw file: **keep the filename stable** (no content hashes in the filename) or browsers never fetch the new version; a new sw **waits** until all clients of the old one are closed. [S5]
- Service workers run on their **own thread**, are **terminated when idle**, and **in-memory state may not persist between runs** — reusable state belongs in **IndexedDB** or similar persistent storage. [S5]
- web.dev cites that even a **0.1s** load-time improvement can improve conversion by up to 10%. [S5]

## 2. PWA best practices — sourced facts

- **Adapt to all browsers**: feature detection + progressive enhancement — core functionality works with the simplest technology first. [S6]
- **Adapt to all devices**: responsive design; all features reachable by touch, stylus, keyboard, mouse; semantic HTML. [S6]
- **Offline**: at minimum a **custom offline page**; ideally **full offline operation** (MDN's example: a composed email saved locally and sent when connectivity returns). [S6]
- **App-like experience**: `standalone` display mode, defined app icons, `prefers-color-scheme` support, theme/background colors, decluttered UI focused on core tasks, deep links. [S6]
- MDN suggests `system-ui` fonts to avoid font downloads — we **deliberately override** this (see §3). [S6]
- **Make it fast** and **accessible**: installed-app expectations are higher than websites; accessibility is required by law and improves UX for everyone. [S6]

## 3. Our zero-network architecture — recommendations

- **Precache-everything service worker** (`/sw.js`, stable filename): on `install`, precache the entire app shell — HTML, JS bundles, CSS, **all four locale catalogs** (nl/fr/de/en.json), **subsetted woff2 variable fonts** (Bricolage Grotesque + Manrope, per-locale subsets), audio sprites, icons, manifest, level data. Fetch handler: **cache-first; same-origin GETs are cache-only** — there is no runtime network code path at all after first load. Exceeds MDN's offline minimum with full offline operation. [S5][S6]
- **Versioned cache names** carry the release version; `activate` deletes old caches. Update flow respects the lifecycle: the new sw waits, then Pip prompts the player to restart — no silent mid-session swaps. [S5]
- **sw scope at root**, registered after feature detection; the game is fully playable on first load before the sw activates. [S5]
- **Persistent state in IndexedDB**: save games, settings (incl. language + motion toggle), player-model data (see adaptive-ai.md). Never in sw memory. [S5]
- **Manifest**: `display: standalone`, portrait orientation with graceful landscape, theme + background color warm cream (`#FFF4E3`), full icon set incl. maskable, per-locale `name`/`short_name`/`description` via the manifest's language mechanism or per-locale manifests. [S6]
- **Fonts**: brand typography is core to the art direction, so fonts are **bundled, subsetted, preloaded** — the cost is paid once in the precache; zero-network is preserved. This overrides MDN's `system-ui` suggestion knowingly. [S6]
- **No third-party anything**: no analytics, crash SDKs, ads, or remote config. Diagnostics are local-only and opt-in. [S6]
- **`prefers-color-scheme`**: ship a dimmed "evening" variant of the cream theme rather than a dark mode, to protect the art direction. [S6]

## 4. Verification

- [ ] DevTools Network panel: after first load + sw activation — **0 requests** on reload, offline, airplane mode, in **each of the 4 locales** (switching language must not hit the network; all catalogs precached).
- [ ] Lighthouse PWA installability + offline audits pass; test iOS Safari (partitioned scope) and Android Chrome. [S5][S6]
- [ ] sw update flow: filename stable, old caches cleaned, player prompted before the new version takes control. [S5]
- [ ] First load on slow 3G: precache completes; game playable before sw activation. [S5]
- [ ] Kill the server entirely after first load: game still fully works, all languages included.
