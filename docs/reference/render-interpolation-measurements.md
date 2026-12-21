# Render-interpolatie — fase 1: module, tests en metingen

**Status:** fase 1 geïmplementeerd en groen (25/25 nieuwe tests). Alleen nieuwe bestanden; geen bestaande applicatiecode gewijzigd. Fase 2 (koppeling in main.js/BoardScene/CadetBatch/ArticulatedCadetBatch) is een aparte parent-fase.
**Datum:** 2026-12-20 · **Plan:** `/tmp/render-interpolation-plan.md` · **Aanleiding:** judder-klacht + `docs/reference/animal-vibration-metrics.json` → `highRefreshQuantization`/`openPoints`.

**Bestanden in deze fase (allemaal nieuw, eigen):**
- `src/game/render-interpolation.js` — pure presentatiemodule (geen DOM/three; importeert alleen `GROUP_SPEED` uit engine.js).
- `tests/render-interpolation.test.js` — 25 DOM-vrije tests (node:test).
- `docs/reference/render-interpolation-measurements.md` — dit document.

---

## 1. Module-contract (samenvatting)

| Functie | Rol |
|---|---|
| `createRenderView(dt)` | Per-game presentatie-state (battle + demo krijgen elk een eigen view). `progressPerTick = dt * GROUP_SPEED`. |
| `resetRenderView(view)` | Volledige reset bij levelwissel/menu/demo-recreate/`__PIP__.stepSimulation`. |
| `snapshotRenderView(view, groups)` | Vóór élke fixed step: gepoolde array + WeakMap (group-object → progress). Leegt `arrived` (alleen de laatste step's arrivals blijven in het render-venster). |
| `collectArrivals(view)` | Ná élke step: snapshot-entries met `progress >= 1` zijn deze step gearriveerd. |
| `finishRenderFrame(view, accumulator, dt)` | Eenmaal per render-frame: `alpha = clamp(accumulator/dt, 0, 1)`. Bevriest mee bij pauze. |
| `collectRenderGroups(view, groups, out)` | Vult caller-eigen pool: huidige groepen (identiteit + volgorde behouden) + arriveerde groepen alleen als `view.renderArrived`. `null`-view = legacy. |
| `resolveRenderProgress(view, group)` | Render-progress in [0,1]: lerp(prev, min(cur,1), alpha); spawn-regel `prev = max(0, cur − progressPerTick)`; arrival clamt op 1. Leest alleen, schrijft nooit. `null`-view = legacy clamp. |

**Invarianten:** (1) geen simulatie-mutatie — AI/oracle lezen de echte `group.progress`; (2) group-objectidentity behouden (WeakMap convoy-fix in CadetBatch/AnimalMotion); (3) geen per-frame allocaties in steady state (gepoolde arrays, één WeakMap per view); (4) dt=1/60 en accumulator-caps ongemoeid; (5) `null`-view reproduceert legacy exact (kill-switch).

---

## 2. Voor/na-metingen (deterministische frame-reeksen)

Methode: trouwe replica van `Engine.frame` (dt-clamp 0,1) + `main.js frame()` (accumulator, `while (acc >= DT && loops < 6 && phase === 'playing')`, remainder-drop bij 6) met de echte `createGame`/`step`/`toggleStream`/`stepAdaptiveAI`. Timestamp-modellen: exact (absolute timestamps), 0,1 ms-gequantiseerd, seeded jitter (±0,75 ms), gemiste vsyncs (elke 47e frame 2,5×). Reproduceerbaar via `tests/render-interpolation.test.js` en de scripts onder `/tmp/render-interp-*.mjs`.

**Huidig (zonder view) — rendered progress-delta per frame** (1 tick = 0,006667 linkfractie = 0,0267 wu op een 4 wu-link):

| Refresh | Model | ticks/frame | zero-motion frames | delta min…max |
|---|---|---|---|---|
| 60Hz | gequantiseerd | `1,0,2,1,0,2…` | 40/118 | 0 … 0,0133 |
| 120Hz | exact (abs. ts) | `0,1,0,1,0,0,1,1…` | ~50% | 0 … 0,0067 |
| 120Hz | jitter | `0,0,1,0,1,0,1,0,1,1…` | 135/269 | 0 … 0,0067 |
| 144Hz | exact/gequantiseerd | `0,0,1,0,1,0,0,1…` | 192/329 | 0 … 0,0067 |
| 120Hz | gemiste vsync | `{0:589, 1:605, 2:6}` | 126/259 | 0 … 0,0133 |

**Met view — zelfde metingen:** per-frame delta = `GROUP_SPEED × dt_frame` binnen 1e-9 op **alle** rates × modellen; zero-motion frames = **0**; adjacent-delta ratio ≈ 1,00–1,48 (restvariatie volgt de echte frametijden, niet meer de tick-quantisatie). Gemiste-vsync-run: zero frames 126/259 → **0/259**, max delta 0,0133 → 0,0090.

**Pariteit:** scripted battle (streams, sever, capture, win) mét AI, view aan/uit → **byte-identieke state-JSON en event-log** op 30/60/120/144Hz × 4 timestamp-modellen (16/16); frame-loop-replica == oracle-stijl plain stepping op dezelfde ticks; presentatie-calls muteren nooit state (test).

---

## 3. Diagnose: de 144Hz-grens (49 vs 50 ticks) — floating-point, geen simulatie-defect

Aanleiding: een karakteriseringstest verwachtte bij "exact 144Hz" 50 ticks per 120 frames en mat 49. Onafhankelijke reproductie (parent + deze sessie) bevestigt identieke waarden.

**Drie timestamp-modellen door de exacte main.js-loop** (`acc += dt; while (acc >= DT && loops < 6) { acc -= DT; }`):

| Model | dt-herkomst | 120 frames @144Hz | Remainder na 120 frames |
|---|---|---|---|
| **A — constante incrementele dt** `fl(1/144)` | geïdealiseerd (bestaat niet in een browser) | **49 ticks** | `0.016666666666666632` = DT − **3.469446951953614e-17** (= exact **10 ulps**; ulp op DT's 2⁻⁶-magnitude is 2⁻⁵⁸) |
| **C — absolute timestamps** `now_k = k·1000/144` ms, `dt = (now_k − now_{k−1})/1000` | **wat Engine.frame echt doet** | **exact 50 ticks**, tick 50 op frame-index 119 | ~5e-17 (≈0) |
| **D — model C + 0,1 ms-quantisatie** | realistische browser | 49 ticks | 0,998×DT (aangeboden wandkloktijd is zelf gequantiseerd) |

**Grondoorzaak:** onder model A sommeert incrementele optelling van 120×`fl(1/144)` tot ~2e-15 s onder de reële 120/144 s (1/144 is geen exacte binaire veelvoud van DT; 1/30, 1/60, 1/120 wél — daar is model A FP-exact met remainder exact 0). De 50e tick past daardoor net niet op frame-index 119 en fired op **frame-index 120** (1-gebaseerd "frame 121"): cumulatief exact 50. **Er gaat geen tick verloren** — de remainder draagt hem. Onder het getrouwe model C is 144Hz exact (50/120, 100/240, tick 50 op frame 119, tick 100 op frame 239).

**Conservatie (apart getest):** over 2000 frames is ticks − aangeboden-wandkloktijd = 0,000000 op 30/60/120Hz (model C) en 833 + 0,333 remainder = exact 833,33 op 144Hz. De accumulator creëert nooit ticks; zonder 6-loop-cap-hits verliest hij er geen (grens-slips van één frame herstellen zichzelf; 60Hz model C: 59/60 kort, 2000/2000 lang). Met cap-hits (alleen gemiste-vsync-model) wordt alleen tijd gedropt — het gedocumenteerde remainder-drop-gedrag.

**View-continuïteit over de slip-frame (gemeten):** bij model A 144Hz zit alpha op de slip-frame op `0.99999999999999789`; de rendered delta's rond de grens zijn f118→119 = 2,778e-3, f119→120 = 2,778e-3, f120→121 = 2,778e-3 — exact `0,4/144`. **Geen sprong, geen stilstand.** De interpolatiemodule absorbeert het FP-grensgedrag volledig (getest).

**Gevolg voor fase 2: géén epsilon/grenscorrectie in main.js.** Redenering: (1) ticks gaan nooit verloren, alleen één-frame grensverschuivingen die zichzelf herstellen; (2) onder het getrouwe absolute-timestamp-model is 144Hz exact; (3) de view blijft metenbaar continu over slip-frames; (4) een epsilon in `while (accumulator >= DT − eps)` zou de tick-vs-input-uitlijning verschuiven en de live loop laten divergeren van de headless oracle-runner — pariteitsrisico zonder gebruikerszichtbaar defect. **Bestanden die hiervoor in fase 2 gewijzigd mogen worden: geen.** De accumulator-while blijft byte-identiek; alleen de geplande view-hooks worden toegevoegd. Een toekomstige accumulator-wijziging vereist een eigen oracle-herverificatie (`npm run oracle` voor/na) en valt buiten dit plan.

**Harness-correctie (met bewijs):** de test-harness repliceert de main.js-loop exact, maar de oude "exact series" gebruikte model A (constante dt) als input — niet wat Engine.frame produceert. `exactSeries` is gecorrigeerd naar model C (absolute timestamps); model A bestaat nu als expliciet gelabelde `constantDtSeries`, uitsluitend voor de FP-grens-test met exact gereproduceerde constanten (49 ticks; remainder `0.016666666666666632`; DT−acc = 3.469446951953614e-17 = 10 ulps; recovery naar 50 op frame-index 120; 99 ticks/240 frames). Geen verbrede toleranties: de eerdere `abs(total−50) <= 1` is vervangen door deze exacte asserties plus de strenge model-C totalen (exact 50/120).

---

## 4. Eerlijke trade-offs (vastgelegd, niet verbloemd)

1. **+1 tick (16,7 ms) presentatie-latentie voor groep-beweging.** Standaard fixed-timestep-interpolatie rendert één tick achter de simulatie. Discrete feedback (stream-overlay, capture-effecten, labels, HUD) blijft direct. Afgewogen tegen extrapolatie (zie 3).
2. **Constant-dt 30Hz wint niets** (alpha is daar exact 0 op élke frame; de view rendert één tick achter met identieke per-frame delta's — geen winst, geen schade; getest). Onder het getrouwe absolute-timestamp-model én onder jitter gladstrijkt de view de 1/3-tick-lumpiness wél (getest). Eerlijke formulering: "geen winst" geldt specifiek voor perfecte constante frametijden op 30Hz.
3. **Geen extrapolatie.** Renderen vóór de simulatie uit zou arriveerende groepen over `progress = 1` heen laten schieten (dwars door het fort) of bij clampen een stop-en-pop bij arrival geven, en capture-timing laten liegen. Afgewezen — arrival blijft tick-gekwantiseerd maar honest: nooit `> 1` gerenderd, nooit een outcome voorspeld; arriveerende groepen renderen binnen het arrival-venster richting 1 en verdwijnen bij de volgende snapshot (vandaag verdwijnen ze halverwege de link).
4. **Geen main.js-epsilon** (zie §3).
5. **Reduced motion:** interpolatie blijft aan onder `calmMotion()` — het verwijdert stotteren in plaats van beweging toe te voegen; bob/rock/weather blijven apart gegated. Kill-switch: `view = null` reproduceert legacy exact (getest).

---

## 5. Fase-2 hooks (exact nodig, nog NIET gedaan)

Alle wijzigingen aşağıda zijn voor de parent-fase; animal-animation-research werkt mogelijk nog aan CadetBatch/ArticulatedCadetBatch — regelnummers zijn een snapshot en moeten bij implementatie geverifieerd.

1. **`src/main.js`**
   - Import: `GROUP_SPEED` toevoegen aan de engine-import; nieuwe import van de zeven module-functies uit `./game/render-interpolation.js`.
   - Na `let demoAccumulator = 0;` (~regel 41): `const gameView = createRenderView(DT); const demoView = createRenderView(DT);`
   - `frame()` game-tak (~375–393): in de while-loop vóór `step(game, DT)`: `snapshotRenderView(gameView, game.groups);`; ná `stepAdaptiveAI(...)`: `collectArrivals(gameView);`. Na de loop (buiten het `if (!paused …)`-blok): `finishRenderFrame(gameView, accumulator, DT);` en `gameView.renderArrived = !paused && game.phase === 'playing';`. Regel 393: `board.update(dt, elapsed, game, input.interaction, gameView);`
   - `updateDemo()` (~359–373): zelfde patroon met `demoView`/`demoAccumulator` (cap 5 blijft); bij demo-recreate: `resetRenderView(demoView);`.
   - `frame()` demo-tak (~399–401): `demoView.renderArrived = state === 'menu' && !paused && demo.phase === 'playing';` en `board.update(dt, elapsed, demo, {}, demoView);`.
   - `startLevel()`: na `accumulator = 0;` → `resetRenderView(gameView);`. `showMenu()`: na `createDemo()` → `resetRenderView(gameView); resetRenderView(demoView);`. `stepSimulation` (~490): aan het eind `resetRenderView(gameView);`.
   - **Niet aankomen:** compat boot-guard (regel 506), accumulator-while/caps/remainder-drop, step/AI-volgorde, event-handlers.
2. **`src/game/BoardScene.js`** — `update()` (~1423): signatuur `update(dt, elapsed, game, interaction = {}, view = null)`; regel 1429: `this.cadetBatch.sync(game.groups, this.positions, elapsed, view);`. `fortBatch.sync`/`pathBatch.sync` ongemoeid (discrete state).
3. **`src/game/CadetBatch.js`** — constructor: `this.renderList = [];` (pool). `computePoses()` (~323): signatuur + `view = null`; render-lijst via `collectRenderGroups(view, groups, this.renderList)`; regel 343 vervangen door `const progress = resolveRenderProgress(view, group);` (null-view = legacy, dus achterwaarts compatibel). `sync()` (~430): `view`-parameter doorgeven. `pose.group = group` blijft het echte object (convoy-fix).
4. **`src/game/ArticulatedCadetBatch.js`** — `sync()` (~171): `view = null`-parameter; regel 183: `this.legacy.computePoses(groups, positions, elapsed, view);`.
5. **Na koppeling:** volledige suite + `npm run lint:compat` + `npm run oracle` (voor/na diff leeg) + browser-meting volgens §6 van het plan (before/after op 60/120/144Hz-apparaten; succescriteria: zero-delta-ratio → 0, delta ≈ 0,4·segLen/refresh, audit-metric `meanJointDegPerFrame` dt120 ≈ helft van dt60).

---

## 6. Testinventaris en draairesultaat

`node --test tests/render-interpolation.test.js` → **25/25 pass**. Dekking: karakterisering constant-dt (FP-exact 30/60/120; exacte 144Hz-grensconstanten), getrouwe absolute-timestamp totalen (exact 50/120 @144Hz, tick-frames), view-continuïteit over de slip-frame, tick-conservatie (nooit ticks creëren; zonder cap-hits geen verlies; cap alleen dropt), judder-patroon-documentatie, zero-motion-reductie + delta-lineariteit (4 rates × 4 modellen), eerlijke 30Hz-beperking, byte-identieke pariteit (16 combinaties, met AI) + oracle-stijl plain-stepping, geen-state-mutatie, spawn-regel, arrival nooit >1 + `renderArrived`-gating + multi-step-venster, pause/resume, lange gaps + 6-loop-cap, resets, identity/convoy, null-view legacy, alpha-clamping incl. phase-exit, steady-state pools, demo-cap-5-loop.

**Bestaande tests (ongewijzigd gedraaid):** engine 5/5, animal-motion 23/23, articulated-cadet-batch 15/15, cadet-clipping 21/21, adaptive-ai 9/9. Volledige suite op het moment van schrijven: 388/389 met één falende test in `tests/level-runner.test.js` die tussen runs wisselde van naam — veroorzaakt door de paralel actieve agents (mid-edit), **niet** door deze fase: bewezen doordat (a) alleen `src/game/render-interpolation.js` en `tests/render-interpolation.test.js` de module refereren (import-graaf), en (b) de level-runner-fout ook reproduceerde met beide nieuwe bestanden tijdelijk verplaatst. `npm run lint:compat`: **OK** (44 src/js-bestanden, inclusief de nieuwe module).

**Geen commit gemaakt.**
