---
id: tower-tactics-architecture
type: architecture-design
status: active
title: Pip's Pocket Forts — Architectuur
parent: tower-conquest-pwa
depends-on: [tower-conquest-pwa]
tags: [pwa, game, architecture]
---

# Pip's Pocket Forts — Architectuur

Systeemtopologie, modulegrenzen en invarianten voor de PWA gedefinieerd in
`tower-conquest-pwa`. Dit document beschrijft de **huidige** code (geverifieerd tegen de
working tree op 2026-12-20; aantallen levels en talen, de browserfloor en de interpolatie
bijgewerkt op 2026-12-29): **Three.js (WebGL2) + Vite/VitePWA**, 200 levels, zestien talen,
een lokale v2-store en een gedeelde vaste simulatiestap van **dt = 1/60**. De eerdere
beschrijving (vanilla 2D-canvas, geen build-stap, 40 levels, handgeschreven `sw.js`) is
hiermee vervangen.

## Drivers

- Kern van het genre: een swipe opent een lijn op een link; een actieve stream stuurt
  daarna 1 troep per `STREAM_INTERVAL` (1 s) totdat de lijn wordt doorbroken of de
  bronfort van eigenaar wisselt. Forten regenereren +1 per `REGROWTH_INTERVAL` (2 s,
  cap `MAX_TROOPS` = 99); aankomstgevechten zijn 1:1; win = geen vijandige kleur meer,
  verlies = geen eigen fort meer. De regels zijn exact één keer geïmplementeerd, in
  `src/core/simulation.js`.
- Installeerbaar en 100% offline na de eerste load; geen backend, geen runtime-netwerk,
  geen tracking. De hele shell (code, fonts, audio, iconen, leveldata) wordt door
  VitePWA/workbox geprecachet.
- Telefoon (touch) en desktop (muis + toetsenbord), portrait en landscape; kindvriendelijk
  ontwerp (~7 jaar): grote doelen, één hoofdgebaar, nooit alleen kleur als informatiekanaal.
- Browserfloor **Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+** (gebruikerskeuze
  2026-12-21; op 2026-12-20 was het nog 16.4, zie `docs/research/compatibility-audit.md`).

## Topologie

Een Vite-app zonder backend. `index.html` + `src/styles.css` + ES-modules onder `src/`, met
`public/` voor de ES5-compat-bootstrap (`public/unsupported.js`), en iconen
(voorlezen gebeurt live met `speechSynthesis`, zie `docs/research/pip-voice-read-aloud.md`). `vite.config.js` zet `base: './'`,
`build.target: ['es2021', 'safari15']`, `sourcemap: true` en de VitePWA-plugin (manifest + workbox).
Productie is een immutable `dist/` die je naar een statische HTTPS-host uploadt.

- De **root-`sw.js` is alleen een development-shim** (`importScripts('./dev-sw.js?dev-sw')`);
  de echte service worker en het precachemanifest worden door VitePWA/workbox gegenereerd.
  Er is één eigenaar van offline-beleid: de VitePWA-config in `vite.config.js`.
- Het manifest ("Pip's Pocket Forts", `display: standalone`, theme `#173f45`, iconen incl.
  maskable) komt uit de VitePWA-config in `vite.config.js`, niet uit een handgeschreven
  root-manifest.
- Eén `requestAnimationFrame`-loop voor het spel, in `src/render/Engine.js` (Three.js `WebGLRenderer`,
  orthografische camera, dt-clamp 0,1 s, `ResizeObserver`). De simulatie draait in
  `src/main.js` `frame()` op een vaste stap **DT = 1/60** in een accumulator, losgekoppeld
  van de renderfrequentie. De levende Pip heeft een eigen kleine loop, alleen terwijl hij te zien is.

## Modulegrenzen

```
src/main.js                 boot, screen-state (menu | map | game), frame-loop, bedrading; enige compositieraad
src/ui/ui.js                   DOM-chrome: menu, HUD, modals (pause/settings/result/how), toasts
src/ui/map/island-map.js        de eilandenkaart: een brug langs twintig eilanden van tien levels, Pip waar het kind is, daarachter de tien levels van een eiland
src/ui/map/island-sketch.js     een level als tekeningetje (kust, forten en wegen uit de leveldata, zelfde kustlijn als op het bord)
src/ui/map/lands.js             welk land onder welk hoofdstuk ligt en welk level als eiland op de kaart staat
src/ui/map/places/              GEMAAKT, niet met de hand wijzigen: plaatjes van landen en eilanden (zie "De eilandenkaart")
src/ui/button-sound.js             één zacht geluid op elke knop zonder eigen geluid (niet op de oudersom)
src/ui/pip/                    Pip op de schermen, de 3D-vos uit pips-engine (zie "Pip op de schermen")
  pip-figure.js                  kiest per plek: levend, een strook plaatjes of één plaatje, en houdt zijn stemming bij
  pip-live.js, pip-scene.js      de ene levende Pip op zijn eigen kleine canvas; de scène is ook die van de plaatjes
  strip.js                       de strook plaatjes naast de tekstregel, verschoven met transforms
  pictures/                      GEMAAKT met `npm run pip`, niet met de hand wijzigen
src/ui/i18n.js + src/ui/locales/  t()-dictionary in zestien talen (fallback: en → key), levelName()-fallback op data-namen, data-i18n-attributen
src/platform/store.js                localStorage-sleutel 'pip-pocket-forts.v2' (legacy 'towertactics.v1' wordt gelezen); neemt een save van een ander tabblad over (watchStore, ook bij terugkeer uit de paginacache) en legt voor elke schrijfbeurt de stand van een ander tabblad erbij
src/platform/save-merge.js           welke wijziging wint als twee tabbladen dezelfde save hebben (createMerge uit pips-engine)
src/platform/launch-routing.js       de snelkoppelingen van het icoon (`?action=play|map`); tijdens een gevecht doen ze niets
src/platform/play-limits.js          speeltijd per dag; een dag die voorbij is gaat naar `playLog` (de laatste 28 speeldagen, pips-engine play-log.js)
src/ui/progress.js                   "Zo gaat het", het eerste deel van de ouderhoek: tegels uit de save alleen, en wat een tik op een tegel opent
src/platform/pwa.js                  registerSW ('virtual:pwa-register') + beforeinstallprompt → install-knop
src/audio/pip-voice.js            Pip-stem uit pips-engine, hier zachter en met tellers (AudioManager.pipSay)
node_modules/pips-engine/src/audio/ gedeeld met de andere Pip-spellen: voorlezen (createReader), Pips stem, instrumenten, stemmen, galm, frasen, expressie, sequencer, klokbewaking
node_modules/pips-engine/src/          verder gedeeld: de som voor volwassenen (ui/base/parental-gate), getallen in woorden en de talenlijst (i18n/),
                                       de bewaking van tikken (ui/base/slid-taps en ghost-taps), telefoon op zijn kant (platform/sideways),
                                       de ring onder de vinger (feel/touch) en het uiterlijk van de balk voor een nieuwe versie
                                       (ui/update/update.css) en de terugknop (platform/back-navigation)
src/levels/index.js               LEVELS = 200 levels (1..40 uit catalog.js, 41..120 en 121..200 gegenereerd), hoofdstuk-/familiemetadata
src/levels/generated-levels.js         ids 41..120 (hoofdstukken 3..6, extra-generator.js, deterministisch geseed)
src/levels/master-levels.js            ids 121..200 (hoofdstukken 7..10, master-generator.js: bruggen, tunnels, ballonnen)
src/levels/start-places.js             zet een eenzaam computerfort dat naast de speler begon een weg verder (hoofdstuk 3, 6, 7, 10; eiland 17 staat zo in `catalog.js`)
src/levels/early-islands.js            van eiland 11: de vooruitkijker en wat meer troepen voor de computer
src/core/simulation.js          pure simulatie — geen DOM, geen three, geen imports uit andere gamemodules
src/core/adaptive-ai.js     utility-based, stream-legale AI; enige writer is engine.toggleStream
src/core/opponent.js        kiest de tegenstander: adaptive-ai of ai-lookahead
src/core/next-door.js         twee fronten: de computer valt de speler de eerste 12 s niet aan
src/core/ai-lookahead.js    tegenstander die plannen eerst vooruit speelt (met ai-plans.js en ai-playout.js)
src/core/player-model.js    serialiseerbaar speler-skillmodel (skill 0..100) → AI-moeilijkheidsparameters
src/core/level-runner.js    gedeelde headless runner (profiles, simulateLevel, evaluateLevelGates) voor CLI + oracle + tests
src/render/render-interpolation.js  presentatie-only interpolatiemodule (fase 1; zie Open werk)
src/render/Engine.js        renderer, camera, resize, de rAF-loop van het spel
src/render/watch-shaders.js   geweigerde shader → `paintfailed`; ui/draw-failed.js vraagt om een grote mens. Geen array-constructors in shaders: Mali-chips weigeren die (tests/shader-rules.test.js)
src/render/QualityManager.js QUALITY_PRESETS (high/medium/low), ParticleBudget, detectInitialTier, QualityManager
src/render/PostFX.js        high-tier postprocessing (dynamisch geïmporteerd vanuit main.js)
src/render/backdrop.js      wat ver achter het bord ligt: eenmaal getekend en als plaatje bewaard zolang de camera stilstaat
src/render/board/world-below.js  de wereld onder het eiland: één mesh zonder lamp, in stappen opgebouwd (seed = levelnummer)
src/render/board/world-lands.js  de kleuren per landschap (data)
src/render/board/below-layer.js  houdt die wereld gelijk met level, eilandmaat en tier, en ruimt hem op
src/render/board/clouds.js       wolkenkring en vulkaanrook
src/audio/AudioManager.js  procedurele WebAudio-score + SFX + voicebus + record()
src/audio/music/           thema's, componist, melodieën (tunes.js, lines.js, song.js), berekende instrumenten (instruments.js, bank.js), engine
src/engine/Entity.js, procedural.js  lifecycle-helper, disposeObject, seededRandom (mulberry32), canvas-labelhelpers
src/render/board/BoardScene.js      Three.js-scène per level: eiland, biome, camera-rig, batches, weather, update()-sync
src/render/board/FortBatch.js       forten/habitats, vlaggen, selectiering; eigenaar van de LabelBatch-instantie
src/render/board/PathBatch.js       wegen, actieve-stream-overlays en richtingpijlen — drie instanced draw calls
src/render/animals/CadetBatch.js      marching cadets op de pose-API (leest alleen simulatiestate)
src/render/animals/ArticulatedCadetBatch.js  gearticuleerde dierenrigs bovenop CadetBatch (fallback naar CadetBatch)
src/render/board/LabelBatch.js      één texture-atlas + ÉÉN draw call voor alle troeplabels (schermruimte-plaatser)
src/render/board/Effects.js         fixed-size deeltjespool (één draw call) binnen de gedeelde ParticleBudget
src/render/palette.js         OWNER_INFO: speler/vijandkleuren + neutral, met symbool per eigenaar
src/render/animals/cadet-spatial.js   puur clearance-model (hoogtebanden) voor cadetten en padmeubilair
src/render/animals/animal-variants.js 5 habitat↔dier-paren + geometriefabrieken (puur data, geen DOM/Math.random)
src/render/animals/animal-rig.js      gearticuleerde rig-geometrie (aPart-attribuut + part-DataTexture)
src/render/animals/animal-rig-data.js RIG_SPECS, CADET_SCALE, VARIANT_TO_SPECIES (data)
src/render/animals/animal-motion.js   pure gait-engine (afstandsgedreven stride, 2-bone IK-voetplanting)
src/render/animals/animal-envelope.js vertex-sweep-metingsmodule voor bewegingsenveloppen
src/render/animals/animal-envelope-data.js GEGENEREERD (node tools/animation-envelope-sweep.mjs) — bands voor registerCadetBands
src/render/biomes/biome-variants.js  12 BIOME_IDS + weather; importeert niets (draait in browser, Node en tools)
src/render/biomes/biome-geometry.js  terrein-stijlen per biome (speelvlak blijft vlak op y ≈ 0.13)
src/render/biomes/biome-features.js  feature-systemen per biome (minTier-gating, draw-call-plafonds ≤ 80/60/40)
tools/                      level-cli.mjs, verify-levels.mjs, compat-lint.mjs en bewijs-harnassen (label-proof, spacing, audio-proof, …)
tests/                      node:test-suite (npm test) + browser-smokehelpers (tests/helpers/)
```

Dependency-regels:

- **Simulatie is puur en headless-testbaar.** `engine.js`, `adaptive-ai.js`,
  `player-model.js` en `level-runner.js` importeren geen DOM, geen three en geen
  presentatiemodules. `render-interpolation.js` importeert alleen `GROUP_SPEED` uit
  `engine.js`; `biome-variants.js` en `cadet-spatial.js` importeren niets;
  `animal-motion.js` importeert alleen `animal-rig-data.js`.
- **Presentatie muteert nooit simulatiestate.** Batches lezen de game-objecten
  (`CadetBatch.computePoses`/`sync` lezen alleen; het interpolatiecontract verbiedt
  schrijven expliciet). De AI en de oracle lezen de echte `group.progress`.
- `src/main.js` is de enige plek die simulatie ↔ presentatie/input/AI/ui verbindt.
- `src/core/level-runner.js` is de gedeelde simulator voor de live pariteit, de CLI
  (`tools/level-cli.mjs`) en de oracle (`tools/verify-levels.mjs`).

## Engine-contract (spelregels)

- Constanten in `src/core/simulation.js`: `REGROWTH_INTERVAL = 2` (s per +1), `MAX_TROOPS = 99`,
  `GROUP_SPEED = 0.4` (linkfractie per seconde → elke link duurt ~2,5 s ongeacht getekende
  lengte), `STREAM_INTERVAL = 1` (s tussen dispatched troepen).
- State is plain serializable data: towers `{id, x, y, owner, troops, growth}`, links
  `{a, b}`, marching groups `{from, to, owner, count, progress}`, streams
  `{from, to, owner, timer}` (max één per directed pair), `time`, `phase`
  (`'playing' | 'won' | 'lost'`), listeners.
- Owners: `player`, `neutral` en de vijandkleuren `enemy`/`enemy2`/`enemy3`
  (`ENEMY_OWNERS`, `isEnemy`). Win = geen tower meer met een vijandelijke kleur
  (neutralen mogen blijven); verlies = geen `player`-tower meer.
- `toggleStream(game, from, to, owner)` opent een stream op een gelinkte directed pair of
  sever't die als hij al bestaat; retourneert `'opened' | 'severed' | false` (verkeerde
  fase, bron niet van `owner`, zelfde tower, of niet gelinkt). De eerste troep vertrekt op
  de volgende step; een lege bron wacht en stuurt zijn regrowth meteen mee.
- `step(game, dt)`-volgorde: regrowth → streams filteren (een van eigenaar gewisselde bron
  verliest zijn uitgaande streams) → dispatch (1 troep per stream-tick) → groups
  `progress += dt * GROUP_SPEED`, gesorteerd op progress → aankomsten resolven in die
  volgorde (1:1; capture bij overmacht met overschot, anders houden verdedigers stand;
  eigen kleur = versterking tot de cap) → `checkEnd`.
- Events: `stream` (opened/severed), `send`, `capture` (`{tower, by, prev}`), `win`, `lose`.
- Determinisme: geen RNG in de regels; cosmetische RNG is geseed (`seededRandom`/mulberry32,
  AI xorshift32). Levelgeneratie in `extra-generator.js` en `master-generator.js` raadpleegt geen engine, AI, klok of
  netwerk.

## Simulatie/presentatie-pariteit

- Live loop (`src/main.js` `frame()`): per render-frame `quality.sample(dt)`; tijdens
  `state === 'game'` en niet-gepauzeerd loopt de accumulator `while (accumulator >= DT &&
  loops < 6 && game.phase === 'playing')` met per tick **`step(game, DT)` gevolgd door
  `stepOpponent(game, ai, DT, difficulty)`** (`core/opponent.js`); bij 6 loops wordt de rest gedropt
  (`accumulator = 0`). HUD ververst elke 0,15 s; `board.update(dt, elapsed, game,
  input.interaction)` draait altijd (ook gepauzeerd). Resultaat-modal volgt na
  `resultDelay` (1,25 s bij winst, 0,85 s bij verlies).
- De oracle deelt exact deze volgorde en stap: `simulateLevel` in `level-runner.js`
  (default `dt = 1/60`) en `tools/verify-levels.mjs` draaien op **live pariteit**:
  `dt = 1/60`, seed-formule **`level.id * 1009 + battles * 97`** (dezelfde formule als
  `startLevel` in `main.js`), `skill = 30`, `aiMode = 'auto'`, profile-default
  `thinkEvery` en caps (360 s/420 s — stalemate-detectoren, nooit stilletjes verlaagd).
- Script-replay is standaard **speler-only** (zoals echte touch-input in `GameInput.js`,
  die `'player'` hardcodeert). Niet-speler-eigenaren vereisen expliciet
  `allowScriptOwners` en worden gelabeld als `debugScriptOwners` met `parityProof: false` —
  zulke tapes zijn nooit win- of pariteitsbewijs.
- Timeouts worden geclassificeerd als `stalemate` (geen capture ≥ `stalemateIdle`, default
  60 s) of `slow`. Frictiemetrieken (`timeToFirstAction`, `timeToFirstCapture`,
  `playerStreamToggles`, `invalidScriptRate`, `timeoutClass`) zijn deterministische
  **headless proxy's** voor input-frictie en stalls — ze meten geen plezier of ervaren
  frustratie (`docs/research/frustration-metrics.md`).
- Het menu draait een attract-demo (`DEMO_LEVEL = { ...LEVELS[4], biome: 'meadow' }`) met
  exact dezelfde regels, opnieuw opgebouwd na 26 s of bij fasewissel.
- `window.__PIP__.stepSimulation(seconds)` is een diagnose-helper die stapt zónder
  render-snapshots; hij bestaat alleen in proof-modus (`?pip-proof=1`, zie hieronder).

## Input

`src/input/GameInput.js` (Pointer Events, ray/sphere-hit-testing via `board.hitTest`):

- **Stream-gebaar wint altijd van camera.** Sleep van een eigen fort naar een verbonden
  fort (drempel `DRAG_THRESHOLD` = 7 px) of tik-tik (selecteer bron, tik doel) →
  `toggleStream(game, from, to, 'player')`. Opnieuw dezelfde lijn = stoppen (sever).
  Loslaten elders = annuleren; ongeldig doel → `onInvalid`.
- **Camera**: leeg-grond-drag = pan (`PAN_THRESHOLD` = 6 px), rechtermuisknop/shift-drag =
  orbiten, middenknop = pan, wheel = zoom (wordt altijd ingeslikt, `passive: false`), en
  twee-vinger pan/pinch/rotate met kinderveiligheidspoort (`TWO_FINGER_CONFIRM_PX` = 12:
  beide vingers moeten bewust bewegen voordat de camera meegaat). Schermknoppen
  (`data-camera`: rotate-left/right, zoom-in/out, reset) en toetsenbord delen de
  stapgroottes.
- **Toetsenbord** (canvas heeft `tabindex="0"`): pijltjes cyclen door geldige doelen,
  Enter/Space bevestigt, Escape deselecteert of pauzeert; WASD pan, Q/E roteer, +/− zoom,
  R reset. `visibilitychange` pauzeert het spel; `pagehide` stopt gids en audio.

## Campaign

- `src/levels/index.js` exporteert **`LEVELS` = 200 levels**: ids 1..40 (oorspronkelijke
  handgetunede grafen in `catalog.js`, data behouden, metadata toegevoegd), ids 41..120 uit
  `src/levels/generated-levels.js` (hoofdstukken 3..6) en ids 121..200 uit
  `src/levels/master-levels.js` (hoofdstukken 7..10, met bruggen, tunnels en
  ballonboomhutten). De generatoren zijn deterministisch geseed; 20 levels per hoofdstuk.
- Elk level draagt `{ id, name, aiCadence, chapter, variant, family, aiStyle, difficulty,
  towers, links }` met genormaliseerde (0..1) coördinaten. `chapter = ceil(id / 20)`
  (`CHAPTER_SIZE = 20`, `CHAPTER_COUNT = 10`), `variant` = positie binnen het hoofdstuk,
  `difficulty` uit een bandtabel (`DIFFICULTY_MAX = 10`). Families o.a. spiral/ring/web/
  bridge/star/zigzag/diamond/grid/pincer/maze/crown/snake; `aiStyle` is metadata, geen
  gekalibreerde moeilijkheidsschaal.
- **Biome wordt niet op leveldata gepind**: `biomeForLevel` mapt `(id - 1) %
  BIOME_IDS.length` (12 biomes: meadow, sunrise, rain, winter, night, neon, boss, candy,
  forest, desert, coast, crystal); een expliciete `level.biome`-pin wordt gerespecteerd
  (de menu-demo pint 'meadow'). Level 1 is altijd 'meadow'.
- Geometrie-minima: campagne 0,18 tower-spacing en 0,08 link-clearance; de generator
  richt zich op 0,24 linked-tower-spacing en 0,12 third-fort-clearance (strengere doelen,
  geen versoepeling). Zie Open werk voor de nog open clipping-/spacing-onderzoekspunten.
- Sterren (`calculateStars` in `main.js`): par = `120 + level.id * 4` seconden; 3 sterren
  bij 0 verloren forten én tijd ≤ par; 2 bij ≤ 2 verloren forten óf tijd ≤ 1,5 × par;
  anders 1; verlies = 0. Winnen ontgrendelt het volgende level
  (`store.unlocked = max(unlocked, min(LEVELS.length, index + 2))`) en bewaart de beste
  sterren. `src/platform/store.js` valideert en persisteert alles onder `pip-pocket-forts.v2`.

## AI

- `src/core/adaptive-ai.js`: utility-based en **stream-legale** tegenstander — de enige
  game-state-writer is `engine.toggleStream`. Deterministisch via een geseede xorshift32.
- `src/core/ai-lookahead.js` (met `ai-plans.js` en `ai-playout.js`): tegenstander die per kleur
  de zinvolle plannen 20 s vooruit speelt op een kopie van het eiland met de echte regels, en
  de beste stand kiest. Eén proefpot per spelstap (alle kleuren samen), zodat een oude iPad
  zijn beeldsnelheid houdt. Zelfde beloftes: alleen `toggleStream`, geen extra troepen,
  aankondiging vóór een aanval op de speler, geseede toeval. Zie
  `docs/research/smarter-opponent.md`.
- Waar aan het begin een weg van een fort van de speler naar een computerfort loopt (de eilanden met twee fronten), valt de computer de speler de eerste 12 s niet aan (`core/next-door.js`).
- `src/core/opponent.js` kiest (`stepOpponent`): de vooruitkijker vanaf eiland 11 (vanaf 41 op elk eiland; daaronder volgens `levels/early-islands.js`)
  en vanaf skill 25, niet na twee of meer verliezen op rij (Auto). Hij denkt en handelt 1,3 keer zo
  vaak als het tempo van de moeilijkheid (`PACE`, niet op het eiland van de dag); het eiland van de dag kijkt
  hoe ver het kind in de campagne is. Anders speelt `adaptive-ai.js`.
- Moeilijkheid komt uit `src/core/player-model.js`: een serialiseerbaar skillmodel
  (0..100, default 30) dat na elk gevecht bijwerkt (`updatePlayerModel`: winst omhoog,
  verlies zacht omlaag) en via `getDifficulty(model, mode)` de parameters
  `cadenceScale` (0,65..1,35), `noise`, `coordination` en `prediction` levert. Modi:
  `auto` (volgt skill), `relaxed` (skill 20), `tactician` (skill 90) — opgeslagen als
  `store.aiMode`.
- Cadans = `level.aiCadence × cadenceScale` (begrensd 0,25..30 s). Per beslissing per
  vijandkleur een actie-budget (2..5) met vaste prioriteit **defend → attack → reinforce**:
  dreigingen uit zichtbare groups, chokepoint-scores uit de link-graaf, voorspelde
  verdediging, en seeded ruis die alleen planning beïnvloedt. `BASE_RESERVE = 2` is voor
  elke moeilijkheid gelijk: **de AI krijgt nooit extra troepen of regelwijzigingen**.

## Presentatie

- `BoardScene.loadLevel(level, preset)` bouwt per level: biome (`biomeForLevel`),
  omgeving/licht, eiland en scenery (`biome-geometry.js`/`biome-features.js`), `FortBatch`,
  `PathBatch`, cadet-batch (`createCadetBatch`: `ArticulatedCadetBatch` met fallback naar
  `CadetBatch` als vertex-textures niet werken), `Effects` binnen de gedeelde
  `ParticleBudget`, weather/clouds/balloon. Onder het eiland ligt op high en medium een
  geschilderde wereld (`world-below.js`); low houdt de effen hemelkleur. Een expliciete gedeelde `towerVariants`-map
  (`variantIndexFor(String(tower.id), level.id)`) gaat naar zowel `fortBatch` als
  `cadetBatch`, zodat het habitat van een fort en zijn marcherende dieren altijd matchen.
- `BoardScene.update(dt, elapsed, game, interaction)` synct per frame:
  `fortBatch.sync(game.towers)`, `pathBatch.sync(links, game.streams)`,
  `cadetBatch.sync(game.groups, positions, elapsed)`, effects, clouds, weather, props,
  feature-updaters en de camera-tween. Menu-modus wiegt het eiland licht (tenzij reduced
  motion).
- **De wereld onder het eiland wordt maar eenmaal getekend** (`backdrop.js`): ze beslaat het
  hele scherm en beweegt niet, dus zolang de camera stilstaat wordt per frame alleen het
  bewaarde plaatje getekend, ná alles wat ondoorzichtig is. Het plaatje is een kopie van het
  canvas (breedte × hoogte × 4 bytes) en wordt vrijgegeven op de achtergrond, bij een
  verloren canvas en bij elk ander level. Zolang de camera beweegt wordt de mesh zelf
  getekend, zodat bewegen geen plaatjes kost en er nooit een oud plaatje te zien is.
  De opbouw gaat in stappen (langste stap circa 25 ms bij zesvoudig vertraagde CPU).
- **Camera-rig** (begrensd): orbit yaw/pitch (`MIN_PITCH` 0,42 / `MAX_PITCH` 1,32),
  zoom 0,55..3, pan met marge; aparte portrait-fit (`PORTRAIT_ASPECT` 0,82,
  `PORTRAIT_PITCH` 0,95) die het veilige gebied tussen de HUD-chrome als doel heeft;
  `GAME_CAMERA_POS`/`MENU_CAMERA_POS`; reset-tween 0,32 s. `labelFitExtents()` en
  `measureSafeInsets()` voeren label- en chrome-marges in de fit. Op een liggende telefoon
  past het bord naast Pips ingevouwen kaartje (`refitChrome()` meet na het tonen van de
  interface opnieuw; `tests/folded-card.test.js` loopt alle eilanden na).
- **Dieren**: vijf vaste habitat↔dier-paren (treehouse/squirrel, cottage/hedgehog,
  fox-den/fox, rabbit-burrow/rabbit, owl-nest/owl). Gearticuleerde rigs dragen een
  `aPart`-attribuut; per-frame part-transformaties gaan via een float-`DataTexture` naar
  de vertex shader — de hele rig rendert in dezelfde 2 draw calls per variant als de
  legacy cadets. `animal-motion.js` is een pure gait-engine (afstandsgedreven stride-fase,
  walk/trot/bound/gallop/hop-blending, exacte 2-bone IK-voetplanting, reduced-motion-veilige
  amplitudes, secundaire beweging zoals staart/oren). Bewegingsenveloppen zijn **gemeten**
  (`animal-envelope.js`) en als gegenereerde bands geregistreerd in `cadet-spatial.js`.
- **Labels**: `LabelBatch` = één gedeelde texture-atlas + één draw call voor alle
  troeplabels; eigenaarschap wordt gecodeerd als **vorm + icoon + kleur** (nooit alleen
  kleur); cap-label default `MAX`. Met een camera + viewport is
  placement een deterministische schermruimte-plaatser met leaders/indicatoren en
  collision-statistieken; zonder camera blijft een wereldruimte-fallback voor Node/tools.
  Een getal staat bij het gebouw van zijn eigen fort, of krijgt een kort lijntje; op volle
  eilanden wordt de cijfergrootte kleiner (`docs/research/readable-numbers.md` §6).
  `FortBatch` is eigenaar van de instantie; `BoardScene` zet de live
  camera-/viewport-providers. Zie Open werk voor de status van de precieze ankers.
- **Biomes en weather**: 12 `BIOME_IDS`; weather is **alleen cosmetisch** (raakt nooit
  simulatie of regels), met `WEATHER_KINDS` en onder reduced motion verwijderde
  precipitatie (`PRECIPITATION_KINDS`: rain, snow, embers, dust, spray; ambient kinds
  bevriezen). Feature-systemen hebben `minTier`-gating binnen draw-call-plafonds
  (≤ 80/60/40 voor high/medium/low).
- **Adaptieve kwaliteit**: `QUALITY_PRESETS` high/medium/low (pixelRatioCap 2/1,5/1,
  shadows, shadowMapSize 2048/1024/512, particles 180/90/36, weatherParticles 160/80/24,
  minEffectParticles 20/10/12, decorations 30/16/7, clouds 7/4/2). Eén `ParticleBudget`
  wordt gedeeld door weather en effects. `detectInitialTier` kiest op
  hardwareConcurrency/deviceMemory/mobile; `QualityManager` in modus `auto` meet echte
  frame-levering in vensters van 2,5 s en stapt één begrensde stap omlaag bij < 43 fps
  (2 slechte vensters) of omhoog bij > 57 fps (4 goede vensters), met cooldowns. Modi
  `auto`/`high`/`balanced`/`battery` (`store.qualityMode`). `PostFX` (een matte grade
  over het afgewerkte beeld: het bord gaat net als op de andere standen rechtstreeks naar
  het canvas, zodat `toneMapped: false` geldt) wordt alleen voor tier `high` dynamisch
  geïmporteerd in `main.js`.
- **Audio**: `AudioManager` is volledig procedureel (WebAudio): 96 BPM, vier 8-maat-
  frasen A/B/A′/B′ van 20 s (80 s-cyclus), C-majeur-pentatonische melodieën, moods
  `menu`/`battle`/`celebrate` gequantiseerd op maatlijnen, scheduler met 50 ms interval en
  250 ms lookahead. SFX: `click/drag/send/capture/lost/win/lose`. Pip praat met procedurele
  piepjes (`pipSay`, `pip-voice.js`); voorlezen per regel loopt via `speechSynthesis`
  (`createReader` uit pips-engine) met muziek-ducking; mute wordt bewaard in de store;
  `record(seconds)` bestaat voor audio-proofs. Pure helpers zijn Node-testbaar.
  *Gewijzigd (2026-12-22):* de score is nu de set thema's in `src/audio/music/`. Startscherm,
  weide en sneeuw spelen een uitgeschreven melodie (uit AI-muziek, zie
  `docs/research/copyright-licensing.md`), de andere thema's worden tijdens het spelen gemaakt.
  De instrumenten worden in de browser berekend. Details: `docs/research/audio-music-glowup.md` §6.
  *Gewijzigd (2026-12-25):* dezelfde melodieën klinken rijker: een klankkast om elke snaar,
  zachtere tonen zijn doffer, speelregels (`express.js`), een brede pad, een drogere kamer en
  een andere mix. Details en metingen: `docs/research/sound.md`.

### Pip op de schermen

Pip is overal de 3D-vos van pips-engine, dezelfde als in de andere Pip-spellen. Het bord is al een zwaar
3D-beeld, dus hij is alleen echt 3D waar het gevecht stilstaat:

| Plek | Wat er staat |
|---|---|
| Kaarten (uitleg, pauze, uitslag, rust, grote mensen), eilandenkaart, begroeting op een breed startscherm | De levende vos: één voor de hele pagina, hij verhuist naar de plek die in beeld is. Hij wordt pas geladen als hij nodig is |
| De tekstregel in een gevecht | Een strook vooraf getekende plaatjes, verschoven door de browser zelf. Kost het bord geen tekenwerk |
| Laden, herstellen, draaischerm, de kleine Pip naast een zin in de uitslag | Eén plaatje |
| Rustige beweging, en als een tweede WebGL-canvas niet lukt | Eén plaatje per stemming |

- Three.js heeft één licht voor de hele pagina en dat is van het bord (`src/render/materials.js`). Pips eigen
  licht gaat daarom in zijn eigen materialen (`boardLight.aside`, `pip-scene.js`).
- De plaatjes komen uit dezelfde scène als de levende vos, zodat de een de ander zonder sprong vervangt. Samen
  hoogstens 700 KB, want ze blijven allemaal offline bewaard. Geen zijde boven 4096 pixels.
- `pip.css` staat in `main.js` voor `styles.css`: hoe groot hij op een kaart is, zegt `styles.css`.
- Het app-icoon toont de platte kop van pips-engine, net als de iconen van de andere spellen.
- De dieren op het bord zijn van het spel zelf en blijven dat.

### De eilandenkaart

De kaart is één weg over zee, van onder naar boven: twintig eilanden van tien levels, elk een
echt level uit die tien (`ISLANDS` in `src/ui/map/lands.js`), boven het land van hun hoofdstuk
(`LANDS`, gezien van bovenaf). Een houten brug loopt tot waar het kind is, daarna stippels. Pip
zit bij het eiland waar het kind verder speelt. Een eiland verderop is bleek en ligt onder een
wolk; er staat geen slot en geen getal bij. Een tik op een eiland opent de tien levels ervan, elk
met een tekeningetje van zijn eigen kust, forten en wegen (`island-sketch.js`).

- De kaart tekent niets met WebGL. Landen, eilanden en de wolk zijn WebP-plaatjes die
  `npm run map -- <deze map>` van `pips-engine` met de code van het spel zelf maakt
  (`tools/map-scenes.js` zegt wat). Draai dat opnieuw en commit de uitkomst als een van die
  levels, een land, een fort of de look verandert. Samen hoogstens 500 KB; ze staan in de
  precache, dus de kaart werkt offline.
- Kleur is nooit het enige teken: klaar is een geel bord met een vinkje, verderop is een wolk
  en een stippelweg, het huidige eiland heeft Pip.
- Tot 2026-12-28 was dit een raster met een tabblad per hoofdstuk.

## PWA en offline

- *Gewijzigd (2026-12-22):* het updatetype is `prompt`, niet meer `autoUpdate`. Een nieuwe versie
  wordt alleen vanzelf toegepast als de app dan verborgen is en er geen gevecht of venster openstaat
  (`src/platform/pwa-core.js`); anders verschijnt de knop Vernieuwen.
- `vite.config.js` → VitePWA: `registerType: 'prompt'`, `devOptions.enabled: true`,
  manifest zoals boven, workbox `globPatterns: ['**/*.{js,css,html,png,svg,woff2,txt}']`,
  `maximumFileSizeToCacheInBytes: 6 MiB`, `navigateFallback: 'index.html'`,
  `cleanupOutdatedCaches`, `clientsClaim`. Geen `skipWaiting`: een nieuwe versie wacht.
- *Gewijzigd (2026-12-25):* `clientsClaim` staat aan. De eerste service worker neemt ook de pagina
  over die hem meebracht; anders haalt die pagina alles wat ze later laadt (een taal, de licenties)
  nog van het netwerk, tot ze opnieuw wordt geopend.
- `src/platform/pwa.js`: `registerSW({ immediate: true })` en `beforeinstallprompt` →
  install-handler voor de UI-knop; `appinstalled` ruimt op.
- Na de eerste succesvolle load is alles geprecachet (code, fonts, audio, iconen,
  leveldata) en is er **zero runtime-netwerk**. De root-`sw.js` blijft een dev-shim.

## Compatibiliteitsfloor

**Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+** (gebruikerskeuze 2026-12-21, daarvoor
16.4). Drie pijlers, elk in de code afdwingbaar:

1. **Technische reden**: Three.js r187 is WebGL2-only. `build.target: ['es2021', 'safari15']`
   verlaagt de static blocks en fields van Three.js, en `src/polyfills.js` vult aan wat
   iOS 15.0 tot 15.3 mist (`.at`, `Object.hasOwn`).
2. **ES5-bootstrap** `public/unsupported.js` (classic script in `index.html` vóór de
   module): probeert de benodigde syntax (`new Function`) en API's (WebGL2, Pointer
   Events, ResizeObserver, `replaceChildren`, `MediaQueryList.addEventListener`); bij
   falen toont hij een gelokaliseerde unsupported-melding (zestien talen, anders NL) met de
   gefaalde probes, verbergt `#loading` en zet `window.__PIP_UNSUPPORTED__`, waardoor
   `src/main.js` de boot overslaat. `<noscript>` dekt het geen-JS-geval. De volgorde
   bootstrap-vóór-module is gegarandeerd door script-semantiek (parser-blocking classic vs.
   deferred module — Vite hijst de module-tag in builds naar `<head>`, dus tag-positie is
   niet de garantie).
   Sinds 2026-12-22 vangt dezelfde bootstrap ook een modulebundel op die niet te downloaden is:
   in plaats van een eeuwige lader verschijnt `#boot-error` met een herlaadknop, in 16 talen.
3. **`tools/compat-lint.mjs`** (`npm run lint:compat`) handhaaft de floor in bron én
   bundle: ES5-parse van de bootstrap, post-floor JS-API's/syntax in heel `src/**`
   (incl. `engine/` en `locales/`), `sw.js`, `vite.config.js` en inline scripts/styles,
   post-floor CSS (o.a. nesting 16.5+, text-wrap/light-dark()/@starting-style 17.5+,
   unprefixed backdrop-filter 18+), `index.html`-structuur, `build.target`, en
   bundle-checks op `dist/` (acorn op ecmaVersion 2022, geen top-level await,
   dist-integriteit van fallback + manifest). Bewust toegestaan op deze floor o.a.:
   inset, flex/grid-gap, dvh, `:has()`, `@property`, `oklch()`, `color-mix()`,
   aspect-ratio, `toSorted`, `Array.fromAsync`, static blocks.

## Verificatie

| Commando | Wat het bewijst |
| --- | --- |
| `npm run dev` / `npm run build` / `npm run preview` | Vite-devserver (HMR) / immutable productiebuild in `dist/` / lokaal serveren daarvan |
| `npm test` (`node --test tests/*.test.js`) | Node-suite: engine-regels, AI, player-model, level-runner, levels, biomes, dieren/rigs/motion, labels, kwaliteit/budget, audio, i18n, compat-bootstrap, ui-targets, repo-hygiëne |
| `npm run lint:compat` (`node tools/compat-lint.mjs [dist-pad]`) | Browserfloor in bron + gebouwde bundle (zie hierboven) |
| `node tools/verify-levels.mjs [--seeds N] [--gate-levels 1-5] [--stalemate-idle 60] [--json]` | Synthetische regelchecks + campaign-oracle op live pariteit; exit 0 = alles groen, 1 = falen, 2 = foutieve opties; env `LEVEL=<id>`, `DEBUG=1` |
| `npm run verify` | `test && build && lint:compat && node tools/verify-levels.mjs` — de volledige poort |
| `npm run oracle -- <list\|run\|check\|trace\|script\|sweep> …` (`node tools/level-cli.mjs`) | Headless level-lab op dezelfde gedeelde runner; `--json` draagt `config.parity: 'live'` of `'custom'` (sensitiviteitsas, nooit winbewijs) |
| `npm run icons` | `python3 tools/make_icons.py`: iconen en startplaatjes uit `docs/reference/app-icon*.svg` (ImageMagick met `rsvg-convert`). Pips kop daarin is `pipFaceMarkup()` van pips-engine; `tests/pip-figure.test.js` bewaakt dat |
| `npm run pip` | `node tools/pip-pictures.mjs`: de plaatjes van Pip opnieuw tekenen, na een pips-engine die Pip verandert |
| `tests/helpers/pwa-offline-smoke.mjs`, `tools/label-proof.*`, `tools/audio-proof/`, `tools/spacing-*.mjs` | Browser-/bewijs-harnassen (o.a. agent-browser, immutable proof-dists); geen onderdeel van `npm run verify` |

Oracle-gates (`evaluateLevelGates` in `level-runner.js`): **winnable** (elke gesampelde
seed heeft ≥ 1 winnend profiel; de volledige matrix draait, geen early break),
**kid-guard** en **casual-guard** op de gate-levels (default 1–5): kid wint met nul
verloren forten op elke seed, casual wint op elke seed. Een gate-profiel dat niet is
gesimuleerd faalt luid (geen stille pass); een `LEVEL`-filter dat niets matcht geeft
_exit 2_.

Status op 2026-12-20 (hier gemeten, geen belofte voor morgen): `npm test` 389/389
groen; `LEVELS.length === 120`; oracle-steekproeven `LEVEL=1` en `LEVEL=120` PASS
(6/6 profielen winst, 20/20 regelchecks). De volledige 120-level oracle-run is in deze
sessie niet gedraaid — draai `npm run verify` voor het actuele geheel.

Bewijsgrenzen die bij elke meting horen: draw calls zijn workloadtellers, **geen
FPS-meting**; geëmuleerde mobiele viewports zijn **geen fysieke apparaten**; headless
frictiemetrieken zijn proxy's, geen plezier-/frustratiemeting.

## Invarianten

1. De spelregels staan exact één keer in `src/core/simulation.js`; elke aanroeper (input, AI,
   script-replay) gaat via `toggleStream`.
2. Simulatiemodules importeren geen DOM/three/presentatie; presentatie muteert nooit
   simulatiestate; `main.js` is de enige compositieraad.
3. Live loop en oracle delen stapgrootte (**dt = 1/60**), volgorde (`step` →
   `stepOpponent`) en seed-formule (`level.id * 1009 + battles * 97`).
4. Determinisme: geen `Math.random`/wall-clock in simulatie, AI of levelgeneratie;
   cosmetische RNG is geseed.
5. De AI krijgt nooit extra troepen of regelwijzigingen; moeilijkheid is alleen
   beslissingskwaliteit (`cadenceScale`/`noise`/`coordination`/`prediction`).
6. Zolang een overlay (win/lose/pause/settings/map) open staat, staat de simulatie stil
   (rendering loopt door); `visibilitychange` pauzeert; het menu draait alleen de demo.
7. Offline-beleid heeft één eigenaar (VitePWA-config); na de eerste load zero
   runtime-netwerk; enige persistentie is `localStorage` (`pip-pocket-forts.v2`).
8. De compat-floor wordt in bron én bundle gehandhaafd door `tools/compat-lint.mjs`; de
   bootstrap-vóór-module-volgorde berust op script-semantiek, niet op tag-positie;
   `window.__PIP_UNSUPPORTED__` voorkomt boot onder de floor.
9. Reduced motion (`store.reducedMotion` of `prefers-reduced-motion`) zet de
   `calm-motion`-class en `board.setReducedMotion(true)`: camera-wieg/confetti uit,
   weather-precipitatie verwijderd, ambient bevroren; informatieve labels blijven.
10. Kind-UX: interactieve doelen ≥ 44 px (WCAG-floor, getest in
    `tests/ui-targets.test.js`), eigenaarschap nooit alleen via kleur (vorm + icoon +
    kleur), aanmoedigende verliescopy, haptiek bij capture (`navigator.vibrate?.`, niet bij rustige beweging),
    geen ads/accounts/tracking/externe links.
11. `window.__PIP__` is een diagnose-/testhandle met twee modi (geïmplementeerd
    2026-12-20, auditbevinding M5): standaard productie toont alleen een bevroren,
    read-only snapshot-API (`getState`/`getRenderInfo`/`getQuality`/`getAudioStats`);
    de volledige muteerbare proof-API (`getGame`/`getDemo`/`getBoard`, `startLevel`,
    `showMenu`, `stepSimulation`, `recordAudio`) vereist de expliciete opt-in
    `?pip-proof=1`. Moduskeuze en snapshot-handhaving zitten in `src/platform/diagnostics.js`
    (pure module, Node-getest in `tests/diagnostics.test.js`); `src/main.js`
    bedraadt de echte getters via `exposeDiagnostics(window, location.search, deps)`.
12. Een half gespeeld gevecht gaat niet met één tik verloren: bij Opnieuw beginnen, Hoofdmenu
    en het kiezen van een eiland op de kaart komt eerst een korte vraag, met Verder spelen als
    grote knop. Alleen als het kind al een weg getrokken heeft. De kaart zelf vraagt niets:
    terug brengt het gevecht weer. De knop Opnieuw boven in beeld moet je inhouden en vraagt
    niets.

## Open werk (bewust NIET als gedaan claimen)

- **Render-interpolatie**: op 2026-12-20 was alleen fase 1 klaar (module en tests, metingen
  in `docs/reference/render-interpolation-measurements.md`). *Gewijzigd (gezien op
  2026-12-29):* `CadetBatch` en `BalloonFlightBatch` gebruiken
  `src/render/render-interpolation.js` nu; op een echt 120 Hz-scherm is het niet gemeten.
- **Burrows**: alleen een ontwerpvoorstel (`docs/research/burrow-mechanic.md`, read-only
  audit — geen code gewijzigd, geen simulatie, geen playtest). `rabbit-burrow` in de
  animal-data is een habitat-id, geen mechanic. Er is geen burrow-implementatie.
- **Korte-link spacing/clipping**: het fundamentele onderzoek loopt. Live is het
  clearance-model in `cadet-spatial.js` (o.a. de fort-doorloop-fix); open volgens
  `docs/research/clipping-audit.md`: voeten vs. stream-overlay (#2), wegen door derde
  forten in levels 41–120 (#4), scenery-clipping (#5), link-kruisingen (#6) en
  cadet-tegen-cadet-spacing op korte links (#7). `tools/spacing-*.mjs` zijn read-only
  studies; de laterale formatie-hypothese is gemeten, **niet geïmplementeerd**.
- **Precieze label-ankers**: het bewijs zit in het aparte label-proof-harnas
  (`tools/label-proof.build/capture/verify/matrix.mjs` tegen een immutable proof-dist,
  met echte browser-readback van cijferpixels en AABB's). `BoardScene` heeft de live
  camera-/viewport-hook en `labelFitExtents()`, maar de precieze anker- en
  cijferpixel-garanties maken **geen deel uit van `npm run verify`** — integratie in de
  productie-verificatiestroom is open.
- **Echt-apparaat- en menselijk bewijs**: metingen op echte apparaten (frametijd, accu,
  safe areas), kinder-playtests (`docs/research/frustration-metrics.md` Part F — protocol
  bestaat, nog niet uitgevoerd) en menselijke luistertests (`docs/research/audio.md` §10 —
  expliciet OPEN) ontbreken nog. De open checklist staat in `docs/research.md`
  (o.a. 0 netwerk-requests na eerste load in alle talen, langste-string-locale op
  kleinste scherm). Zolang die er niet zijn, claimen we geen echte-apparaatprestaties,
  kindvriendelijkheid of plezier.

## Out of scope

Ads, IAP, accounts, leaderboards, online multiplayer, app-store-builds, tracking en
loot boxes/FOMO — per de non-goals in `tower-conquest-pwa`. Nieuwe mechanics zoals
burrows vallen onder Open werk hierboven, niet onder de shipped scope.
