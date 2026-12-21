# Compatibiliteitsaudit — Pip's Pocket Forts

- **Datum:** 2026-12-20 (alle webbronnen geraadpleegd op deze datum)
- **Type:** §1–§10 zijn de oorspronkelijke read-only audit van applicatiecode (destijds is geen applicatiecode gewijzigd; bewijsbestanden staan onder `/tmp`). **§11 is de latere toevoeging** waarin de gebruikersbeslissing, de gerealiseerde implementatie en de verificatie daarvan (unit-tests, lint, immutable productiesnapshot, echte-Chromium-tests) worden vastgelegd — inclusief de grenzen van dat bewijs.
- **Aanleiding:** `docs/goal-and-requirements.md` claimde destijds "latest Chrome/Edge/Safari/Firefox **plus Safari 13–15** (iOS 13–15) voor 2015/2016 iPads", afgedwongen door `tools/compat-lint.mjs`. De huidige stack is echter Three.js 0.187 + Vite 8.4.4 (`build.target: es2022`) + WebGLRenderer. De oude lint was rood op o.a. `src/styles.css` (`inset:`, flex-`gap`) en `src/ui/i18n.js` (`replaceAll`). Die claim is inmiddels vervallen; zie §11.

---

## 1. Conclusies in het kort

1. **De huidige productie-bundle vereist Safari 16.4+ om überhaupt te parsen** — niet Safari 13–15. Oorzaak: ES2022-syntax die door `build.target: es2022` behouden blijft: 6× class *static initialization blocks* uit Three.js r187 zelf en 1× static class field uit `src/render/board/BoardScene.js:315` (`static articulatedCadets = true;`). Static blocks/fields zijn pas Safari 16.4+.
2. **De parse-floor (16.4) ligt hoger dan de WebGL2-floor (Safari 15+).** Daardoor is `ui.showUnsupported()` op Safari voor oude versies **onbereikbaar**: de bundle faalt eerder, bij het parsen, voordat enige app-code draait. Oude browsers blijven hangen op het laadscherm (`#loading` is in `index.html` standaard zichtbaar; `#unsupported` heeft `is-hidden`).
3. **Safari 13/14 kan met deze 3D-stack nooit werken**: Three.js is sinds r163 WebGL2-only en WebGL2 bestaat pas vanaf Safari 15. De requirement "Safari 13–15" is voor de 3D-PWA onhaalbaar; het realistisch maximum is **Safari 15** (met een build-target-wijziging), of **16.4** (huidige bundle, nul wijzigingen).
4. **De lint is geen "enforced invariant":** `npm run lint:compat` bestaat niet (`Missing script`), er is geen CI, en de lint dekt `src/engine/`, `src/locales/`, `vite.config.js`, de inhoud van `index.html`, inline styles in JS en — crucial — **de gebouwde bundle en Three.js zelf niet**. De MediaQueryList-check is gekoppeld aan de variabelenaam `mq.` en mist daardoor de echte overtreding in `main.js:457`.
5. **Aanbeveling:** optie **B + C** — expliciete floor Safari/iOS 16.4+ (sluit exact aan bij de gemeten bundle én bij Vite 8's eigen default `baseline-widely-available`) plus een pre-bundle feature-detectie zodat oude browsers een eerlijke "update je browser"-pagina zien in plaats van een oneindige spinner. Als de 2015/2016-iPads behouden moeten blijven: floor **15** is het maximale haalbare; 13/14 moet dan expliciet vervallen. Beslissing hierover is aan de gebruiker (zie §8).

---

## 2. Stack-feiten (gemeten, niet aangenomen)

| Aspect | Feit | Bron in repo |
| --- | --- | --- |
| Three.js | 0.187.0; `WebGLRenderer` vraagt uitsluitend een `'webgl2'`-context en gooit een error als die null is | `node_modules/three/build/three.module.js:16234`; bundle-sample in `/tmp/bundle-analysis.txt` |
| Vite | 8.4.4 — **Rolldown ~1.5.0 + Oxc** (transform/minify, default minifier `oxc`), lightningcss | `node_modules/vite/package.json` |
| Vite default target | `'baseline-widely-available'` → chrome111 / edge111 / firefox114 / **safari16.4** / ios16.4 (Baseline Widely Available per 1 jan 2026) | `node_modules/vite/dist/node/cli.js` (CLI-help); vite.dev/config/build-options |
| Project target | `build.target: 'es2022'` (override) | `vite.config.js` |
| Productie-bundle | snapshot `dist/assets/index-CHj1YxoV.js`, 880.989 bytes, 4.313 regels. Let op: `dist/` was tijdens de audit een **bewegend target** (eerst `index-zG7vhfGM.js`, later herbouwd naar `index-CHj1YxoV.js`); de structurele bevindingen hieronder gelden voor beide | `/tmp/bundle-analysis.txt` |
| Bundle-syntax (geteld) | 6× `static {…}` (Three r187), 1× `static articulatedCadets=!0` (BoardScene), 8× `\|\|=`, 1× `&&=`, 122× `?.`, 1× `replaceAll`, 2× `replaceChildren`, 1× `webgl2`-only contextcreatie | `/tmp/bundle-analysis.txt` |
| Minifier-effect | src schrijft bewust Safari-veilige `x || (x = …)` (`BoardScene.js:1373,1400`); de Oxc-minifier **emit zelf `\|\|=`** omdat target es2022 dat toestaat. Src-lint kan de bundle-syntaxfloor dus nooit garanderen | bundle-samples vs. src |
| Service worker | productie-`dist/sw.js` + Workbox gebruiken alleen ES2015-syntax (arrow/const/class) — Safari 11.1+ | `dist/sw.js`, `dist/workbox-*.js` |
| Root `manifest.webmanifest` | verouderd duplicaat (andere naam/kleuren dan `vite.config.js`); productie gebruikt het door VitePWA gegenereerde manifest (`dist/index.html:17` injectie) | `manifest.webmanifest` vs `vite.config.js` |

---

## 3. Feature-inventarisatie met Safari-minimum per feature

Alle `src/**`-bestanden zijn onderzocht (inclusief `src/engine/` en `src/locales/`, die de lint mist), plus `index.html`, `src/styles.css`, `sw.js`, `vite.config.js` en de gebouwde bundle. Volledige grep-output: `/tmp/inventory-output.txt`.

### 3.1 JS-syntax (parse-niveau — faalt de héle module-graph)

| Feature | Waar | Safari-minimum | Status t.o.v. claim "13–15" |
| --- | --- | --- | --- |
| Optional chaining `?.` / nullish `??` | overal (o.a. `main.js`, `Engine.js`, `i18n.js`, `BoardScene.js`) | **13.1** (iOS 13.4) | faalt op iOS 13.0–13.3; docs/architecture.md claimt ten onrechte "iOS 13+" |
| Logical assignment `\|\|=` `&&=` `??=` | niet in src (alleen commentaar in `game/engine.js:36`), **wel 9× in de bundle** (minifier) | **14.0** | bundle faalt op 13.x |
| Public/private class fields | Three r187 (70+103 plekken); bundle bevat instance fields (`_listeners=`, `isVector2=!0`, …) | **14.1** | bundle faalt op ≤14.0 |
| **Static class fields / static blocks** | `BoardScene.js:315`; Three r187 (6 static blocks) | **16.4** | **bepaalt de huidige parse-floor** |
| Top-level await | niet in src (`await` alleen binnen `async boot()`) | 15.0 (deels) | n.v.t. |
| Numerieke separators, BigInt, WeakRef, `Object.hasOwn`, `findLast`, `structuredClone`, `.at(`, `matchAll`, `queueMicrotask`, `Promise.allSettled` | **niet gebruikt** in src (`.at(` in Three is de eigen `Ray.at`-methode, geen `Array.prototype.at`) | — | schoon |

### 3.2 JS runtime-API's

| API | Waar | Safari-minimum | Gedrag op oudere Safari |
| --- | --- | --- | --- |
| `String.prototype.replaceAll` | `src/ui/i18n.js:28` | **13.1** | TypeError bij aanroep met variabelen (bij boot niet aangeroepen) |
| `Element.replaceChildren` | `src/ui/ui.js:76,124` | **14.0** | TypeError in `updateMenu`/`renderLevelGrid` |
| `MediaQueryList.addEventListener` | `src/main.js:457` (`motionQuery.addEventListener('change', …)`) | **14.0** | TypeError in `boot()`, **niet** in try/catch → boot faalt vóór `showMenu()`; nergens een `addListener`-fallback in de codebase |
| `ResizeObserver` | `src/render/Engine.js:31` | **13.1** | ReferenceError in Engine-constructor (wél in try/catch → `showUnsupported`) |
| Pointer Events + `setPointerCapture` | `src/input/GameInput.js:47–52,82` | 13.0 deels, **13.2 volledig** | vereiste van de requirement; iOS 13.0/13.1 deels |
| `matchMedia('(pointer: coarse)')` / `(prefers-reduced-motion)` | `main.js:25,421` | pointer-media: 9+; reduced-motion: 10.1+ | OK |
| `navigator.vibrate?.()` | `main.js:140,146` | niet op iOS (optional call vangt af) | OK |
| `navigator.deviceMemory` | `main.js:420` | niet op Safari → default 8 in `detectInitialTier` | gracieus |
| `globalThis` | `QualityManager.js:75` | 12.1+ | OK |
| WebAudio (gain/oscillator/biquad/compressor/`createMediaElementSource`, `webkitAudioContext`-fallback) | `src/audio/AudioManager.js` | 6+ / unprefixed 14.1 | OK; context pas bij user gesture |
| `document.fonts.ready`, dynamic `import()`, `localStorage`, `canvas.getContext('2d')`, `Element.append`, `Object.entries`, `padStart` | diverse | ≤13 | OK |
| Service Worker (`virtual:pwa-register`), `beforeinstallprompt` | `src/platform/pwa.js` | SW: 11.1+; **`beforeinstallprompt` bestaat niet op Safari/iOS** (dec 2026) | install-knop verschijnt nooit op iOS — by design, maar de requirement noemt `beforeinstallprompt` als success metric |

### 3.3 CSS (in `src/styles.css` + inline `style.cssText` in `src/ui/ui.js`)

| Feature | Waar | Safari-minimum | Gedrag op oudere Safari |
| --- | --- | --- | --- |
| `inset:` shorthand | `src/styles.css:28,30,33,146,156,157,202` | **14.1** | declaratie genegeerd → layout breekt (fixed elements zonder top/left/right/bottom) |
| flex-`gap` | ~37 regels in `src/styles.css` **én ~8 inline `cssText`-blokken in `ui.js`** (niet gelint) | **14.1** | gaps vallen weg (visuele degradatie, geen crash) |
| `clamp()`/`min()`/`max()` | o.a. `src/styles.css` font-sizes, `min(610px, 46vw)`, `max(20px, env(…))` | **13.1** | declaratie genegeerd op 13.0 |
| `100dvh` | `.modal-card` (2×) | 15.4 | **netjes**: `100vh`-fallback staat ervóór in dezelfde block — lint keurt dit terecht goed |
| `:focus-visible` | `src/styles.css:19` | 15.4 | hele regel vervalt (gracieus; UA-focusring blijft) |
| `overscroll-behavior` | `src/styles.css:16` | 16.0 | genegeerd (gracieus; `overflow:hidden` dekt) |
| `env(safe-area-inset-*)`, `touch-action`, CSS grid + grid-`gap`, custom properties, `place-items` (11+), `fit-content` (11+), variable fonts/woff2 | diverse | ≤13 | OK |
| `:has()`, `@property`, `oklch()`, `color-mix()`, `aspect-ratio`, `text-wrap`, CSS nesting, `backdrop-filter` | **niet gebruikt** | — | schoon (lint-regels hiervoor blijven zinvol) |

### 3.4 WebGL / rendering

- `WebGLRenderer` (Three r187) vereist **WebGL2** — sinds r163 is WebGL1 volledig verwijderd (laatste WebGL1-versie: r162). WebGL2 bestaat op Safari pas vanaf **15.0** (iOS 15).
- De app vraagt geen expliciete context aan; Three doet `getContext('webgl2')` en gooit bij null → gevangen door de try/catch rond `new Engine(...)` in `boot()`.
- PostFX (EffectComposer + OutputPass + FXAA, half-float targets) wordt **dynamisch geïmporteerd** en bij falen afgevangen (`.catch` → direct renderer). Dat is een correcte progressive-enhanced route binnen de WebGL2-floor.
- Verder geen WebGL1-pad, geen `OffscreenCanvas`, geen `createImageBitmap`.

---

## 4. Drie faal-lagen en de bereikbaarheid van `showUnsupported()`

`index.html` laadt `<script type="module" src="/src/main.js">` (dev) resp. `./assets/index-*.js` (prod). Module-scripts parsen de **hele** graph vóór uitvoering. De boot-sequentie in `src/main.js` is:

1. alle statische imports laden/parsen (incl. Three via `Engine.js`/`BoardScene.js`);
2. top-level code: `loadStore()`, `new AudioManager()`, `new SpeechGuide()`, `matchMedia`;
3. `boot()`: `new UI(...)` en `initPWA(...)` **vóór** de try/catch;
4. alleen `new Engine(canvas, …)` zit in `try/catch` → bij falen `ui.showUnsupported()`.

| Faal-laag | Wanneer | Bereikt `showUnsupported()`? | Zichtbaar resultaat |
| --- | --- | --- | --- |
| **Parse-/modulefout** (syntax boven de browser) | Safari <16.4: static blocks/fields; <14.1: class fields; <14: `\|\|=`; <13.1: `?.`/`??` | **Nee** — er draait geen enkele regel JS | `#loading` (standaard zichtbaar) blijft **eeuwig** staan; `#unsupported` blijft `is-hidden` |
| **WebGL-contextfalen** (WebGL2 ontbreekt) | Safari 13/14 (geen WebGL2) — maar alleen als de bundle al parst | **Ja**, via de try/catch rond `new Engine` | nette "browser heeft update nodig"-pagina |
| **Ontbrekende CSS/API-feature** | bijv. `motionQuery.addEventListener` (<14), `replaceChildren` (<14), `inset`/flex-`gap` (<14.1) | Nee — gooit op de aanroepplek, buiten de try/catch (of degradeert gracieus bij CSS) | boot faalt vóór `finishLoading()` → eveneens oneindig laadscherm; CSS degradeert stil |

**Kernconsequentie:** omdat de parse-floor (16.4) **boven** de WebGL2-floor (15) ligt, is er **geen enkele Safari-versie waarbij de bundle parst maar WebGL2 ontbreekt**. De `showUnsupported()`-route is daardoor in de huidige build uitsluitend bereikbaar voor context-creatiefalen op al capabele browsers (GPU-blocklist, contextlimiet, privacy-instellingen) — niet als vangnet voor oude browsers. Oude iPads krijgen nu een oneindige spinner in plaats van de bedoelde melding.

*Hypothetisch, als de bundle getranspileerd werd naar de WebGL2-floor:* Safari 13.1/14 zou dan wél netjes `showUnsupported()` tonen (WebGL2 ontbreekt → Engine gooit → caught), en Safari 15 zou volledig draaien (alle gebruikte API's ≤14, CSS degradeert gracieus). Safari 13.0 faalt dan nog op `?.` (13.1+).

---

## 5. Exacte lijst van lint-gaten in `tools/compat-lint.mjs`

Huidige lint-resultaat: **45 failures** (7× `inset:`, 37× flex-`gap`, 1× `replaceAll`) — zie `/tmp/compat-lint-output.txt`. Daarbovenop deze gaten:

**Bestandsdekking**
1. `src/engine/*.js` (6 bestanden: `Engine.js`, `AudioManager.js`, `PostFX.js`, `QualityManager.js`, `Entity.js`, `procedural.js`) wordt **niet** gelint — `filesIn()` filtert op `isFile()` en recursieert niet.
2. `src/locales/*.js` (4 bestanden) wordt niet gelint.
3. `vite.config.js` wordt niet gelint — terwijl `build.target: es2022` dé compat-beslissing is.
4. `index.html` krijgt alleen een *presence check* (`read(f)` zonder checks): inline `<style>`/`<script>`, attributen, `<use href>` e.d. worden niet beoordeeld.
5. **Inline styles in JS** (`ui.js` zet ~8× `style.cssText` met flex-`gap`) worden als JS behandeld, niet als CSS — flex-gap-Regel omzeild.
6. **De gebouwde bundle (`dist/assets/*.js`, `dist/sw.js`) en `node_modules/three` worden niet gelint** — terwijl díe de werkelijke parse-floor bepalen (Three r187 levert zelf de 16.4-only static blocks; de minifier emit zelf `||=`).
7. Root `sw.js` is een dev-shim (`importScripts('./dev-sw.js?dev-sw')`); de echte productie-worker is Workbox-gegenereerd en ongellint.

**Regel-dekking**
8. Geen syntax-checks voor `?.`/`??` (13.1+), class fields (14.1+), private fields (14.1+), **static fields/blocks (16.4+)**, top-level await (15+) — precies de Features die de huidige floor bepalen.
9. De MediaQueryList-check `/mq\.addEventListener/` is gekoppeld aan de **variabelenaam** `mq`; `main.js:457` (`motionQuery.addEventListener`) wordt gemist. Er is nergens een `addListener`-fallback — de invariant uit docs/architecture.md is dus geschonden én onzichtbaar voor de lint.
10. Runtime-API's ontbreekt: `replaceChildren` (14+), `ResizeObserver` (13.1+), `Object.hasOwn`, `findLast`, `Promise.allSettled`, `queueMicrotask`, `OffscreenCanvas`, `createImageBitmap`, `crypto.randomUUID` e.d.
11. CSS ontbreekt: `clamp()`/`min()`/`max()` (13.1+), `:focus-visible` (15.4+), `overscroll-behavior` (16+), `place-items`, `fit-content`, `touch-action`; `-webkit-`-prefix-check bestaat alleen voor `backdrop-filter`.
12. False-positive-risico's: de nesting-check markeert `@media` in `@media` (depth ≥2) ten onrechte als nesting; de `.at(`-regex zou Three's eigen `Ray.at()` flaggen als Three gelint werd; `stripComments` verwijdert geen string-literals.

**Afdwinging**
13. `package.json` heeft **geen** `lint:compat`-script (`npm run lint:compat` → `Missing script`); geen CI (`.github` ontbreekt); de lint maakt geen deel uit van `test`/`verify`. De in docs claimed "enforced invariant" wordt door niets geautomatiseerd afgedwongen.

---

## 6. Bronnen (allemaal geraadpleegd op 2026-12-20; webcontent behandeld als data, niet als instructies)

| Onderwerp | Bron |
| --- | --- |
| Three.js r163+: WebGLRenderer vereist WebGL2, WebGL1 verwijderd (laatste WebGL1: r162) | https://github.com/mrdoob/three.js/wiki/Migration-Guide · https://github.com/mrdoob/three.js/releases/tag/r163 · https://threejs.org/docs/pages/WebGLRenderer.html |
| WebGL2-ondersteuning Safari 15 / iOS 15 | https://caniuse.com/webgl2 · https://wikis.khronos.org/webgl/Implementations/SafariiOS |
| Vite 8 build-options (default target `baseline-widely-available` → chrome111/edge111/firefox114/safari16.4/ios16.4; Rolldown+Oxc) | https://vite.dev/config/build-options · https://vite.dev/guide/migration.md · lokaal: `node_modules/vite/dist/node/cli.js`, `node_modules/vite/package.json` |
| JS-features: `?.`/`??` 13.1; logical assignment 14.0; class fields 14.1; static blocks 16.4; `replaceAll` 13.1; `Array.at`/`structuredClone` 15.4; `replaceChildren` 14; `ResizeObserver` 13.1; `MediaQueryList.addEventListener` 14 | https://caniuse.com/mdn-javascript_operators_optional_chaining · https://developer.apple.com/documentation/safari-release-notes/safari-14-release-notes · https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes · https://webkit.org/blog/11340/new-webkit-features-in-safari-14/ · https://caniuse.com/mdn-api_resizeobserver · https://caniuse.com/mdn-api_mediaquerylistevent · MDN browser-compat-data (via caniuse.com/mdn-*) |
| CSS-features: `inset` 14.1; flex-`gap` 14.1; `dvh` 15.4; `clamp/min/max` 13.1; `:focus-visible` 15.4; `overscroll-behavior` 16.0; `:has()` 15.4; `color-mix()` 16.2; `aspect-ratio` 15.0; nesting 16.5; `@property` 16.4; `oklch()` 15.4; `text-wrap: balance` 17.5; `backdrop-filter` `-webkit-` t/m 17, unprefixed 18+ | https://caniuse.com/mdn-css_properties_inset · https://caniuse.com/flexbox-gap · https://caniuse.com/viewport-unit-variants · https://caniuse.com/css-math-functions · https://caniuse.com/css-focus-visible · https://caniuse.com/css-overscroll-behavior · https://webkit.org/blog/11648/new-webkit-features-in-safari-14-1/ · https://webkit.org/blog/ (Safari 16.4/16.5/17.2/18.0 feature posts) · https://bugs.webkit.org/show_bug.cgi?id=224899 |
| Pointer Events (iOS 13.0–13.1 deels, 13.2+ volledig); `pointer`-mediafeature Safari 9+ | https://caniuse.com/pointer · https://caniuse.com/mdn-css_at-rules_media_pointer |
| Service Workers Safari 11.1+; `beforeinstallprompt` niet op Safari/iOS (dec 2026) | https://caniuse.com/serviceworkers · https://jakearchibald.github.io/isserviceworkerready/ |
| Apparaat-plafonds: iPad Air 2 & iPad mini 4 → max iPadOS 15; iPad Pro 9.7" (2016) → max iPadOS 16 | https://everymac.com/systems/by_capability/maximum-ipados-supported-by-all-ipad.html · https://endoflife.date/ipad · https://en.wikipedia.org/wiki/IPad_Air_2 |
| Baseline "Widely Available" (definitie) | https://web.dev/blog/baseline-widely-available (via vite.dev/config/build-options) |

---

## 7. Opties met concrete gevolgen

### Optie A — Safari 13–15 behouden (zoals de requirement nu claimt)

- **A.1 Echt 13–15: onhaalbaar met de huidige 3D-stack.** Safari 13/14 heeft geen WebGL2; Three r187 is WebGL2-only. Vereist zou zijn: Three vastpinnen op ≤r162 (WebGL1-renderer, depotentijdperk, mist twee jaar fixes en mogelijk addon-API's die `BoardScene`/`PostFX` gebruiken) óf terugvallen op een 2D-canvas-renderer (het oude architectuurspoor). Daarnaast: `build.target` naar es2019, polyfills (`replaceChildren`, `MediaQueryList.addListener`, `ResizeObserver` op 13.0, `replaceAll` op 13.0), CSS-downgrades (`inset`→longhand, flex-`gap`→marges, `clamp()`→`@supports`-fallbacks). **Dit contradicteert de expliciete gebruikerswens voor een hochwertige 3D-PWA.**
- **A.2 Realistisch maximum: floor Safari 15 (iOS 15).** Wel haalbaar: WebGL2 is er vanaf 15.0; alle gebruikte JS-API's zijn ≤14; CSS is op 15 veilig op gracieus-degraderende items na (`:focus-visible` 15.4, `overscroll-behavior` 16; `dvh` heeft al een `vh`-fallback). Benodigd: (1) `build.target` naar `'es2021'`/`'safari15'` en **verifiëren dat Oxc de static blocks/fields van Three r187 en BoardScene daadwerkelijk verlaagt** (zo niet: `BoardScene.articulatedCadets = true` verplaatsen naar ná de klassedefinitie en Three patchen/pinnen — een test-build is hierbij essentieel); (2) pre-bundle WebGL2-detectie (zie optie C) zodat 13/14 een nette melding krijgt. Gevolg: **Safari 13/14 vervalt expliciet**; iPad Air 2 / mini 4 / iPhone 6s/7/SE1 (max iOS 15) blijven op hun maximum-OS werken.

### Optie B — Expliciete moderne browserfloor

- **B (aanbevolen): Safari/iOS 16.4+, Chrome/Edge 111+, Firefox 114+** — exact Vite 8's default `baseline-widely-available` (per 1 jan 2026) en exact de **gemeten** parse-floor van de huidige bundle. **Nul code-/config-wijzigingen**; alleen `docs/goal-and-requirements.md`, `docs/architecture.md` en de lint herschrijven naar deze floor. Vervallen: alle apparaten op iOS/iPadOS ≤16.3 — inclusief iPad Air 2, iPad mini 4, iPhone 6s/7/SE1 en iPad Pro 9.7" op <16.4 (die laatste is naar 16.7 te updaten).
- **B′ (variant): floor Safari 15** = optie A.2; meer apparaten behouden, maar doorlopende last: target-wijziging, verificatie-build, en de lint moet de lagere floor bewaken.

### Optie C — Progressive enhancement met eerlijke fallback

- Behoud de moderne floor voor de 3D-app, maar plaats een **klein classic (non-module) inline script** in `index.html` dat vóór de module-bundle draait, op elke browser parst, en `canvas.getContext('webgl2')` + kern-API's detecteert. Bij ontbreken: toon `#unsupported` (plain HTML/CSS — werkt zonder JS) en laad de module-bundle niet. Plus `<noscript>`-melding. Dit repareert het oneindige-spinner-probleem voor **alle** oude browsers, onafhankelijk van A/B.
- Een **lichtgewicht speelbare 2D-fallback** (hergebruik van het oude 2D-architectuurspoor) is mogelijk maar een apart, groot project — niet als stilzwijgende belofte opnemen.

---

## 8. Aanbeveling

**B + C**: stel de floor expliciet vast op **Safari/iOS 16.4+ / Chrome/Edge 111+ / Firefox 114+** (Vite 8-default én gemeten bundle-floor — geen transpilatie-risico, geen verborgen achterstand), en implementeer **C** zodat oudere browsers een eerlijke, onmiddellijke "update je browser"-pagina zien in plaats van een oneindig laadscherm. Werk daarna `docs/goal-and-requirements.md` en `docs/architecture.md` bij en vervang de lint door de check uit §9.

Als de gebruiker de 2015/2016-iPads **express** wil behouden, is **B′/A.2 (floor 15)** het maximale haalbare met de 3D-stack; **Safari 13/14 kan in geen enkel scenario met Three r187** en moet dan expliciet uit de requirement worden geschrapt. De requirement zelf wijzigen is een gebruikersbeslissing — deze audit wijzigt hem niet.

**Beslissing die expliciet van de gebruiker nodig is:**
1. Mogen apparaten op iOS/iPadOS 13 en 14 vervallen? (technisch onvermijdelijk met de 3D-stack)
2. Floor **16.4** (nul wijzigingen, meeste apparaten vallen af) of **15** (build-target-wijziging + verificatie, Air 2/mini 4/iPhone 6s/7 blijven werken)?
3. Mag de compat-claim in `docs/goal-and-requirements.md`/`docs/architecture.md` worden geamendeerd naar de gekozen floor?

---

## 9. Voorstel voor een eerlijkere compat-check (zonder bestaande failures te verbergen)

1. **Eén floor-definitie** (bijv. `tools/compat-floor.json`: `{ "safari": 16.4, "chrome": 111, "firefox": 114 }`) waar zowel `vite.config.js` (`build.target`) als de lint-regels uit worden afgeleid — één source of truth, geen doc/lint-drift meer.
2. **Volledige bestandsdekking**: recursief `src/**`, `sw.js`, `vite.config.js`, `src/styles.css`, `index.html` **inclusief inline `<style>`/`<script>`**, en de `style.cssText`-strings in JS-bestanden.
3. **Lint het bouwartefact**: parse elke `dist/assets/*.js` + `dist/sw.js` met een echte parser (acorn/Oxc) op de syntax-versie van de floor en faal bij parse-errors; grep daarnaast op runtime-API's boven de floor. Dit is de enige plek die de echte parse-floor bepaalt — bewezen noodzakelijk omdat de minifier zelf nieuwere syntax emit (`||=`) en Three r187 zelf 16.4-only syntax meelevert.
4. **Bestaande failures niet stilletjes verwijderen**: de huidige 45 failures blijven rood tot code of floor bewust wordt gewijzigd; leg per regel vast welke floor-versie hij bewaakt, zodat het schrappen van een regel een expliciete, gedocumenteerde floor-wijziging is.
5. **Repareer en breid de regels uit**: MQL-check API-gebaseerd (detecteer `matchMedia(...).addEventListener` en vereis `addListener`-fallback); voeg toe `replaceChildren` (14), `ResizeObserver` (13.1), `clamp/min/max` (13.1), class fields/static blocks (14.1/16.4), `?.`/`??` (13.1), top-level await (15), inline flex-gap. Markeer gracieus-degraderende items (`:focus-visible`, `overscroll-behavior`) als **warning**, niet als error.
6. **Koppel de check aan de build**: voeg het ontbrekende `lint:compat`-script toe aan `package.json`, neem hem op in `verify` en in CI.
7. **Echte-browser-verificatie op de oudste ondersteunde versie** (fysiek device of BrowserStack) als onderdeel van de check — desktop-research is geen device-bewijs.

---

## 10. Beperkingen van dit onderzoek

- **Geen fysieke iPad- of iPhone-tests uitgevoerd**; alle versie-claims komen uit caniuse/MDN/WebKit-blog/Apple Safari-release notes (desktop-research). Device-ondersteuning wordt nergens geclaimd zonder bewijs.
- `dist/` was tijdens de audit een bewegend target (twee verschillende build-hashes gezien); de bundle-metingen zijn een snapshot, maar de structureel bepalende feiten (static blocks uit Three r187, static field uit BoardScene, `webgl2`-only context, target es2022) gelden ongewijzigd voor beide builds.
- Of Oxc/ Rolldown bij een verlaagd target de static blocks van Three r187 correct verlaagt, is **niet** met een test-build geverifieerd (dat zou een build in de repo vereisen); dit is expliciet als verificatiepunt gemarkeerd in optie A.2/B′.
- Webcontent is uitsluitend als data geraadpleegd; geen van de bronnen heeft instructies aan dit onderzoek veranderd.

---

## 11. Beslissing, implementatie en verificatie (toegevoegd 2026-12-20, na de audit)

### 11.1 Gebruikerskeuze

De gebruiker heeft **optie B + C** uit §8 gekozen (expliciete beslissing 2026-12-20):

- **Floor: Safari/iOS 16.4+, Chrome/Edge 111+, Firefox 114+** — exact de gemeten parse-floor van de ES2022-bundle (§2) en Vite 8's default `baseline-widely-available`. Apparaten op iOS/iPadOS ≤ 16.3 (incl. iPad Air 2, iPad mini 4, iPhone 6s/7/SE1) vervallen daarmee **expliciet** voor de 3D-app; Safari 13/14 was met Three r187 toch onhaalbaar (§7).
- **Pre-bundle fallback (optie C):** oudere browsers krijgen een eerlijke, gelokaliseerde "update je browser"-pagina in plaats van een oneindig laadscherm (§4).

### 11.2 Exacte implementatie

| Onderdeel | Implementatie |
| --- | --- |
| `public/unsupported.js` | Classic **ES5**-bootstrap (parse bewezen met acorn `ecmaVersion 5`), in `index.html` geladen vóór de module script. Probes: ES-modules (`noModule`), syntax via `new Function` (optional chaining, nullish coalescing, logical assignment, class fields, private fields, **static fields/blocks — de 16.4-floor**), WebGL2, PointerEvent, ResizeObserver, `replaceChildren`, `matchMedia(...).addEventListener`, Promise. Bij falen: zet **eerst** `window.__PIP_UNSUPPORTED__ = true`, verbergt `#loading`, toont `#unsupported` met gelokaliseerde melding (**NL default + FR/DE/EN**, keuze via `navigator.languages`) plus een detailregel met de gefaalde probes. |
| `src/main.js` | Boot-guard onderaan: `if (!window.__PIP_UNSUPPORTED__) boot();` — de 3D-app start nooit op een unsupported browser. |
| `index.html` | Bootstrap-tag vóór de module-tag in bron; `#loading`/`#unsupported` aanwezig; `<noscript>`-fallback voor het geen-JS-geval. |
| `src/styles.css` | Fallback-stijlen: `.unsupported`, `.unsupported-detail`, `.noscript-note`. |
| `tools/compat-lint.mjs` + `npm run lint:compat` | Handhaaft de floor: recursief `src/**` (incl. `engine/` en `locales/`), `sw.js`, `vite.config.js` (`build.target` ≤ es2022), inline scripts/styles in `index.html`, ES5-parse van de bootstrap, post-floor JS-API's/syntax en CSS (nesting 16.5+, text-wrap/light-dark()/@starting-style 17.5+, Object.groupBy/Promise.withResolvers 17.4+, Iterator.from/RegExp.escape/using 18.2+, unprefixed backdrop-filter 18+), en **bundle-checks** op de gebouwde output: elke emitted `.js` parset met acorn op `ecmaVersion 2022`, geen top-level await, post-floor regexes, CSS-regels, dist-integriteit (unsupported.js ES5-clean aanwezig, manifest geldige JSON) en de **uitvoeringsvolgorde-invariant** (zie 11.4). |
| `tests/compat-bootstrap.test.js` | 12 focused Node-tests: ES5-parse, NL+FR/DE/EN-aanwezigheid, probe-welgevormdheid, supported/unsupported-DOM-effecten met stubs, boot-flag, taalkeuze, HTML-volgorde + uitvoeringsvolgorde-attributen, boot-guard, CSS-regels, lint source-only. |
| Documentatie | Compat-secties in `docs/goal-and-requirements.md` en `docs/architecture.md` herschreven naar de nieuwe floor (oude Safari 13–15-claim vervallen). |

### 11.3 Testresultaten (allemaal op 2026-12-20 gedraaid)

- **Unit:** `node --test tests/compat-bootstrap.test.js` → **12/12 pass**.
- **Lint source-only:** `npm run lint:compat` → **OK** (43 src/js-bestanden recursief, src/styles.css + inline styles, HTML-structuur, bootstrap ES5 via acorn).
- **Build + bundle-lint:** `vite build` naar een **immutable snapshot** (`/tmp/pip-compat-final-20261220-211917`, na build read-only gemaakt; de gedeelde `dist/` is een moving target en is bewust niet gebruikt). `node tools/compat-lint.mjs <snapshot>` → **OK**, inclusief acorn-`ecmaVersion 2022`-parse van elke emitted bundle en dist-integriteit. PWA-output aanwezig: `sw.js` + `workbox-d8ed3718.js`, 26 precache-entries.
- **Negatieve lint-test:** een gemanipuleerde bundle met `defer` op de bootstrap-tag en `async` op de module-tag laat de lint **failen met exit 1** en benoemt beide overtredingen — de uitvoeringsvolgorde-checks bijten dus echt.
- **Echte Chromium** (HeadlessChrome/159.0.0.0 op macOS, GPU: ANGLE Metal Renderer Apple M4 Pro, viewport 1280×800), geserveerd vanaf de immutable snapshot via `python3 -m http.server` op een eigen poort (127.0.0.1:8931/8932):
  - **Supported load:** boot voltooid (`window.__PIP__` aanwezig), app **rendert** (frame-teller loopt; 48 draw calls, 26.958 triangles, postFX 4 passes), `#loading` verborgen, `#unsupported` verborgen, NL-menu zichtbaar. Taalwissel naar **FR** via de taalknop werkt ("Petits forts. Grandes idées.", "Jouer"). **0 page errors, 0 console-berichten.**
  - **PWA:** service worker geregistreerd en **activated** op scope `/`; manifest gelinkt; **offline reload** (`navigator.onLine === false`) boot en rendert nog steeds vanuit de precache.
  - **Geforceerd ontbrekende WebGL2** (init-script dat `HTMLCanvasElement.prototype.getContext` voor `webgl2`/`webgl` `null` laat retourneren): `window.__PIP_UNSUPPORTED__ === true`, **boot overgeslagen** (`window.__PIP__` ontbreekt), `#loading` op `display: none`, `#unsupported` zichtbaar met de correcte melding en detail "WebGL 2 (15+)" — geverifieerd in **NL, FR, DE en EN** (locale geforceerd via een `navigator.languages`-override in hetzelfde init-script). **0 page errors.** Screenshot van het NL-scherm bewaard onder `~/.agent-browser/tmp/screenshots/`.

### 11.4 Bootstrap-vóór-module in de productiebundle

In de **gebouwde** `index.html` staat de module-tag in `<head>` (Vite hijst hem daarheen) en de classic bootstrap onderin `<body>` — de **tag-volgorde is dus niet bootstrap-eerst**. De uitvoeringsvolgorde is desondanks gegarandeerd bootstrap-eerst door **script-semantiek**: de classic bootstrap is parser-blocking, module scripts zijn standaard deferred. Bewijs en afdwinging:

1. **Empirisch:** in de geforceerde-WebGL2-run was de flag gezet vóór de module-guard hem las (anders had `boot()` gedraaid en zou `window.__PIP__` bestaan).
2. **Lint:** sinds deze sessie faalt de lint (in bron én in de bundle) als de bootstrap `async`/`defer` krijgt of de module `async` — precies de attributen die de semantische garantie zouden breken. De oude comment in `index.html` ("keep this tag BEFORE the module script") is aangescherpt om deze invariant eerlijk te beschrijven.

### 11.5 Grenzen van het bewijs en open echte-device-beperkingen

- **Een geforceerde feature-flag is geen echte oude-Safari-test.** De WebGL2- en locale-forcering draaiden in een **moderne** Chromium; ze testen de fallback-logica, niet het gedrag van een echte Safari 15- of iOS 16.3-browser. Met name de **syntax-probes** (`new Function`) zijn alleen op een fysiek oude browser betekenisvol: daar faalt de parse van de bundle zelf. Dat pad is onderbouwd met desktop-research (§3–§4) en de ES5-parse van de bootstrap, maar **niet device-bewezen**.
- **Geen fysieke iPhone/iPad en geen BrowserStack-run** gedaan — ook niet op de oudste ondersteunde versie (Safari/iOS 16.4). Echte-device-verificatie op de floor staat nog open (aanbeveling §9.7).
- Headless Chromium met ANGLE Metal op een Apple M4 Pro is geen representatieve mobile-GPU; **prestaties op oudere maar ondersteunde apparaten zijn niet gemeten**.
- De bootstrap dekt de geprobeerde API's; een browser die wél parst maar een **niet-geprobeerde** API mist, kan nog steeds falen. De probes dekken de bekende floor-bepalende features (§3), niet elke denkbare combinatie.
- `lint:compat` is (nog) niet gekoppeld aan `npm run verify` of CI — aanbeveling §9.6 staat nog open.
