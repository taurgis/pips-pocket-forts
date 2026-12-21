# Articulated cadet vibration — root causes, fixes and evidence

**Datum:** 2026-12-20  
**Scope:** animal-motion/rig/rig-data/envelope, ArticulatedCadetBatch, eigen tests/proof-tools en documentatie. Geen `main.js`, `BoardScene.js`, `engine.js`, levels, `PathBatch.js`, `FortBatch.js`, `LabelBatch.js`, quality/audio of vite-config gewijzigd. **Geen commit.**

## 1. Conclusie en grenzen

Er zijn **twee verschillende, meetbaar bevestigde oorzaken** gevonden en in de animatiemodules gecorrigeerd:

1. **Convoy-state-collisie:** meerdere simultane engine-groups met dezelfde `from→to#owner#variantId` deelden één `AnimalMotion`-state. De fix gebruikt de groep-objectidentity via een `WeakMap`; de string key seedt alleen nog deterministische offsets.
2. **High-refresh speed-sample-oscillatie:** bij exact 120 render Hz en 60 sim Hz is de accumulator-route **0/1 sim-tick, niet 0/2**. `pose.speed` wisselde echter 0/2×, waardoor de speed-EMA van met name fox en owl over gait-drempels oscilleerde. De fix corrigeert de sample bij `dt < 1/60`; de EMA-tijdconstante en het 30/60 Hz-gedrag blijven ongewijzigd.

Dit is **geen claim dat alle vibratie of elke zichtbare spawn/arrival-pop is verdwenen**. Er blijven zero-tick gewrichtssamples boven 0,01°, fixed-tick presentatie-quantisatie totdat render-interpolatie fase 2 live is gekoppeld, en een aparte visible lifecycle-vraag bij appearance/removal. Er is geen realtime video, geen fysieke 120/144 Hz-device en geen fysieke iPhone getest.

Machine-readable hoofddata: `docs/reference/animal-vibration-metrics.json`.  
Volledige run-metrics vóór/na: `docs/reference/animal-open-points-metrics.json` en de afzonderlijk bewaarde `animal-open-points-{before,after}-metrics.json`.  
Gecategoriseerde traces: `docs/reference/animal-open-points-traces.json`.

## 2. Bewijslabels en snapshots

De cijfers mogen niet zonder snapshotlabel worden gemengd:

| Label | Betekenis |
|---|---|
| `before` | Originele shared-string `AnimalMotion`-state. |
| `convoyFix` | Group-object `WeakMap`-fix, vóór de high-refresh samplefix. |
| `after` | Convoy-fix **plus** high-refresh samplefix. |
| Mobiele vergelijking | `before→after` combineert beide fixes; er is geen aparte true-390×844 `convoyFix`-only volledige matrix captured. |

De oude top-level datum `2025-12-20` was onjuist. De oude mobiele run was bovendien **500×757 @2x**, niet 390×844. Die data is in de nieuwe metrics expliciet als `supersededEvidence` gelabeld en wordt niet als 390×844-bewijs gebruikt.

## 3. Root cause 1 — gedeelde convoy-state

### Hypothese en bevestiging

`ArticulatedCadetBatch.sync()` bouwde de motion-key als `group.from→group.to#owner#variantId`. De engine kan meerdere afzonderlijke group-objecten tegelijk op dezelfde directed link/owner/variant hebben. Binnen één sync werd `update()` voor elk van die groups aangeroepen:

- `prevDistance` sprong tussen verschillende cadetten;
- `dDist`, phase, `stateTime`, speed-EMA en idle/land-events advanced meerdere keren per frame;
- een nieuwe group kon de stale state van een arrived group op dezelfde string key erven.

De regressietest gebruikt twee simultane groups met identieke from/to/owner/variant maar verschillende progress. Vóór de fix was dit een state-collisie; nu houden ze onafhankelijke, continue phases. De identity is **niet** `pose.slot` of `groupIndex`, want sortering verandert die.

### Exacte wijziging

- `src/render/animals/animal-motion.js`
  - `_groupStates = new WeakMap()` voor live group-objecten;
  - `_state(key, group)` gebruikt group-objectidentity;
  - de string key seedt `hash01(key)` voor de eerste instance en `hash01(key#n)` voor volgende deterministische instances;
  - event/scan-schedules gebruiken de gesalte key;
  - phase advance gebruikt signed distance delta clamped to `>= 0`, zodat een backward re-trim niet als een grote voorwaartse sprong wordt geïnterpreteerd;
  - WeakMap-entries verdwijnen met de group-objecten na arrival; `pruneStale()` begrenst nog steeds de synthetische fallback-Map.
- `src/render/animals/ArticulatedCadetBatch.js`
  - `pose.group` blijft het echte engine-object en wordt aan `motion.update()` doorgegeven;
  - de string key blijft alleen voor deterministische offsets.
- `tests/animal-motion.test.js` en `tests/articulated-cadet-batch.test.js`
  - convoy-isolatie, deterministische replay, geheugenbegrenzing en identity-behoud.

### Desktop-meting vóór → convoyFix

120 browser-runs: **50 veranderd**, uitsluitend in `convoy` (15), `convoy-mixed` (15), `turn` (5) en `respawn` (15). De controls `solo-walk`, `idle`, `near-fort` en `capture` hadden **0 veranderde runs en max aggregate difference 0**.

Representatieve `convoy`-gewrichtsmetrics (graden per frame; volledige data in JSON):

| Species | Hz | Mean vóór | Mean convoyFix | Max vóór | Max convoyFix |
|---|---:|---:|---:|---:|---:|
| squirrel | 30 | 15.8093 | 11.0951 | 63.2001 | 44.7047 |
| squirrel | 60 | 13.5618 | 8.1610 | 63.1347 | 39.7188 |
| squirrel | 120 | 12.7498 | 9.2393 | 77.5711 | 40.7173 |
| hedgehog | 30 | 9.8934 | 9.1168 | 41.5533 | 30.9805 |
| hedgehog | 60 | 7.5552 | 10.0774 | 42.7556 | 43.1437 |
| hedgehog | 120 | 10.7542 | 12.2350 | 45.8263 | 45.6901 |
| fox | 30 | 5.7138 | 4.8505 | 52.8848 | 30.6516 |
| fox | 60 | 6.9501 | 2.2305 | 49.7245 | 22.2957 |
| fox | 120 | 8.9625 | 3.3052 | 54.1680 | 31.2304 |
| rabbit | 30 | 12.3773 | 8.1419 | 77.3337 | 40.3939 |
| rabbit | 60 | 12.2433 | 4.3865 | 67.5148 | 37.6010 |
| rabbit | 120 | 13.1694 | 6.2725 | 60.4227 | 39.8421 |
| owl | 30 | 8.6661 | 7.1456 | 45.6024 | 42.9339 |
| owl | 60 | 7.3720 | 3.0456 | 50.9077 | 28.7720 |
| owl | 120 | 7.0618 | 5.3898 | 48.5934 | 35.7715 |

**Interpretatiegrens:** niet elke metric daalt. Hedgehog 60/120 Hz stijgt in mean joint delta. De oude gedeelde state kon dus aliasen naar schijnbaar rustiger beweging terwijl die objectief fout was. Een lagere delta alleen is geen correctheidscriterium; onafhankelijke state en solo-/convoy-continuïteit zijn dat wel.

## 4. Root cause 2 — 120 Hz speed samples

### Exacte frame-route

De gemeten route is:

`Engine.frame(dt, elapsed) → main.frame accumulator → while accumulator >= 1/60 (max 6) → step(game, DT) → BoardScene.update → cadetBatch.sync → render`.

Bij exact 120 Hz bevat de browser-fox-trace 480 render-routes: **240 frames met 0 tick en 240 met 1 tick**. Er zijn in deze run geen 0/2-wisselingen. Poses bestaan tot solo arrival op frame 284; daarom zijn er 285 pose-frames en niet 480.

De oude comment/metric die 0/2 ticks claimde, is dus feitelijk onjuist. Het wél gemeten probleem is dat `CadetBatch.pose.speed` op een 0-tick frame 0 wordt en op een 1-tick frame ongeveer 2× de gemiddelde snelheid, waarna de animatie-EMA dat als gait-input gebruikt.

### Exacte wijziging

In `src/render/animals/animal-motion.js`:

- `FIXED_SIM_DT = 1/60` en `STOP_DEBOUNCE_SECONDS = 2.5 * FIXED_SIM_DT` toegevoegd;
- `lastMovingTime` en `stillTime` per instance-state toegevoegd;
- alleen wanneer `dt > 0 && dt < FIXED_SIM_DT - 1e-9`:
  - bij geen afstand: houd de laatste geldige speed vast;
  - bij een nieuwe bewegende sample: meet `dDist / (time - lastMovingTime)` en gebruik die sample-duur ook in de bestaande EMA;
  - na een echte stop langer dan de 2,5-tick debounce: decay speed naar 0.
- Bij 30/60 Hz blijft de oude expressie exact:
  `s.speed += (pose.speed - s.speed) * (1 - Math.exp(-dt / 0.125))`.

Dit is **sample-correctie, geen sterkere smoothing**: de 0,125 s-tijdconstante is niet verhoogd en amplitudes zijn niet verlaagd.

### Node vóór/na — volledige run-records

100 echte pipeline-runs (`CadetBatch.computePoses + ArticulatedCadetBatch.sync + AnimalMotion`):

- **86/100 complete run-JSON records byte-identiek**;
- **14 veranderd, allemaal 120 Hz**;
- **0 veranderingen op 30 of 60 Hz**.

Solo-walk zero-sim-tick metrics, normale motion:

| Species | Zero-tick mean vóór → na | Zero-tick max vóór → na | Samples >0,01° vóór → na |
|---|---:|---:|---:|
| squirrel | 0.0755 → 0.0730 | 4.0108 → 4.0108 | 109 → 109 |
| hedgehog | 0.0632 → 0.0579 | 2.5597 → 1.5743 | 109 → 109 |
| fox | 3.6779 → 0.0607 | 16.6599 → 3.0289 | 119 → 110 |
| rabbit | 0.0769 → 0.0769 | 3.0224 → 3.0224 | 116 → 116 |
| owl | 1.4823 → 0.0533 | 8.6121 → 2.3063 | 119 → 107 |

Dit toont een soort-specifiek effect, niet een universele eliminatie. Squirrel en rabbit veranderen in deze controle nauwelijks; fox en owl hadden de gait-drempeloscillatie.

### Echte Chromium/GPU — steady zero-tick fox

Filter: `simTicks=0`, `frame>=60`, `pid=0`, `hasPrevious=true`; **113 samples** in zowel vóór als na.

| Metric | Vóór | Na |
|---|---:|---:|
| Mean of per-frame **mean** joint angle | 4.156130° | 0.016833° |
| Max of per-frame **mean** joint angle | 6.064517° | 0.048976° |
| Mean of per-frame **max** joint angle | 11.985253° | 0.040339° |
| Max of per-frame **max** joint angle | 16.659877° | 0.078842° |

Tick-frame beweging is intentional gait-beweging. De aggregate mean over álle frames kan daarom stijgen na het verwijderen van zero-tick-oscillatie (fox 3.3549 → 4.0992) en is **geen geldig standalone verbeteringscriterium**.

### Desktop browser-matrix convoyFix → after

120 runs: **22 veranderd, allemaal op 120 Hz; 98 ongewijzigd**. Verandering per scenario: solo-walk 4, convoy 4, convoy-mixed 4, turn 4, capture 4, respawn 2. Er waren 0 veranderingen op 30/60 Hz in deze aggregate-vergelijking.

## 5. Wat niet de hoofdoorzaak was in deze scenario's

- **Clearance-scale-oscillatie:** in zowel de desktop- als true-390×844 after-matrix is `scaleDirectionChanges = 0` over alle 120 runs. Near-fort max scale delta is 0,02 voor squirrel/hedgehog/fox/rabbit en 0 voor owl; dat is de `cadet-spatial` scan-gridstap, geen gemeten heen-en-weer-oscillatie. Dit is geen bewijs voor elk level of pad.
- **Root-lift/footOffsetY:** het contract `root.y = pose.groundY + pose.footOffsetY * pose.scale + clamped bob` is behouden. Deze scenario's isoleren geen root-lift-oscillatie als hoofdoorzaak.
- **Shared DataTexture-uploads:** de eerdere visibilitybug is apart aangepakt met full uploads in plaats van multi-row `updateRanges`; de regression test bewaakt dat. De huidige vibratiemetingen hebben `errors=[]` en zichtbare rigs, maar `errors=[]` alleen was nooit visibility-bewijs.

## 6. Respawn en appearance/arrival — eerlijk open punt

De oude respawnmetric vergeleek verschillende pids/posities (oud eindpunt versus nieuw startpunt) en was daarom geen same-instance pop-bewijs. De nieuwe metrics vergelijken alleen opeenvolgende poses van **dezelfde pid** en sluiten reappearance na hidden frames uit.

- Die same-pid metrics rechtvaardigden geen extra respawn-codewijziging.
- De 60 Hz fox screenshots vóór/na de high-refresh fix zijn byte-identiek:  
  SHA-256 `ec26f1a727fd44bd6036dc18e1e073959b72a072448510c92a42a318b8d2eb2a`.
- Appearance en removal zijn echter **verschillende group-identiteiten**. Same-pid continuïteit kan niet bewijzen dat de zichtbare spawn/arrival-lifecycle geen pop heeft.
- Er is dus geen deterministic fade/scale-to-zero of verborgen cadet geïntroduceerd. De echte appearance/arrival-lifecycle blijft een open visueel integratiepunt voor live BoardScene en human review.

## 7. Render-interpolatie — status en exacte owner-hook

**Fase 1 is geïmplementeerd**, niet langer een open researchvraag:

- `src/render/render-interpolation.js`
- `tests/render-interpolation.test.js` — **25/25 pass**
- `docs/reference/render-interpolation-measurements.md`

De module test presentatie-interpolatie tussen vorige/huidige simulatiestates, group-objectidentity, arrival-clamping, reset/pause, pool-hergebruik en byte-identieke simulatie-pariteit. Er is nog geen live integratie gevonden in `main.js`, `BoardScene.js`, `CadetBatch.js` of `ArticulatedCadetBatch.js`.

**Fase 2 blijft pending en is van een aparte owner.** De exacte hooks staan in `docs/reference/render-interpolation-measurements.md` §5:

1. `main.js`: views aanmaken/resetten, een snapshot vóór elke fixed step, arrivals verzamelen na elke step, `finishRenderFrame()` per render-frame en de view doorgeven aan `board.update()`.
2. `BoardScene.js`: optionele `view`-parameter doorgeven aan `cadetBatch.sync()`.
3. `CadetBatch.js`: gepoolde render-list via `collectRenderGroups()` en `resolveRenderProgress()`; null-view blijft legacy exact.
4. `ArticulatedCadetBatch.js`: view doorgeven aan `legacy.computePoses()`.

Wijzig daar **niet** de accumulator-while, dt=1/60 game-parity, step/AI-volgorde of arrival-regels. Na integratie zijn volledige tests, compat-lint, oracle voor/na en echte 60/120/144 Hz-browsermetingen nodig. De huidige speed-samplefix maakt fase 2 niet overbodig: residual zero-tick joint motion en presentatie-quantisatie zijn apart gemeten.

## 8. Omgeving en exacte evidence-viewports

| Evidence | CSS viewport / window | DPR en canvas | Betekenis |
|---|---|---|---|
| Desktop probe | `innerWidth/innerHeight = 1280/800`; visualViewport 1280×800 | DPR 1; probe drawing buffer 1280×800 | Echte desktop Chromium/GPU-run. |
| Mobiele probe | `innerWidth/innerHeight = 390/844`; visualViewport 390×844 | DPR 2; canvas/drawing buffer **780×1688** | Geldige CDP CSS-viewportemulatie, geen fysieke iPhone. |
| Mobiele window-metadata | `outerWidth/outerHeight = 500/987`; host `screen = 800×600` | DPR 2 | Outer/host afmetingen zijn **niet** de CSS viewport. |
| Production dist desktop | inner 1280×800 | DPR 1; canvas 1600×1000 door quality-pixelratio | Menu/demo-smoke, geen live BoardScene-bewijs. |
| Production dist mobiel | inner 390×844; visualViewport 390×844 | DPR 2; canvas 780×1688 | Menu/demo-smoke met zichtbare dieren; `glError=0`, agent error null; renderer.info niet captured. |

Browser: HeadlessChrome 159, ANGLE Metal Apple M4 Pro, echte GPU. De numerieke simulatietraces zijn deterministisch; rendering gebruikt de echte GPU.

## 9. Tests en reproduceerbaarheid

Actueel gedraaid op 2026-12-20:

| Suite | Resultaat |
|---|---:|
| `tests/animal-anatomy.test.js` | 3/3 pass |
| `tests/animal-motion.test.js` | 23/23 pass |
| `tests/articulated-cadet-batch.test.js` | 15/15 pass |
| `tests/render-interpolation.test.js` | 25/25 pass |
| Gezamenlijke gerichte run | **66/66 pass** |
| Volledige `npm test` | **389/389 pass** |

Nuttige commando's:

```sh
node --test tests/animal-motion.test.js tests/articulated-cadet-batch.test.js \
  tests/animal-anatomy.test.js tests/render-interpolation.test.js
npm test
node tools/animation-open-points.mjs --label high-refresh-speed-fix \
  --out /tmp/animal-open-points-after-metrics.json \
  --traces-out /tmp/animal-open-points-after-traces.json
node tools/vibration-evidence-compact.mjs
```

De tracecompactie bewaart alle retained tick/progress-routes, lifecycle-frames en periodieke zero-tick-samples. Volledige part-arrays en niet-gesampelde pose-details zijn bewust weggelaten uit `docs/reference`; de aggregates voor alle 100 runs blijven bewaard. De vóór-traces zijn volledige vensters uit een eerdere toolrevisie; de na-traces zijn sparse lifecycle/parts-vensters. **Frame-align die niet.** Alleen de volledige run-metrics en de expliciete browser-fox-trace zijn directe vóór/na-vergelijkingen. Het tracebestand is daardoor 3,6 MB in plaats van 30 MB.

## 10. Open punten en verplichte menselijke checks

1. **Fase-2 live-integratie:** interpolatie koppelen, daarna pariteit en echte 60/120/144 Hz-metingen. Fase 1 is niet live bewijs.
2. **Residual high-refresh motion:** zero-tick samples boven 0,01° blijven bestaan (bijvoorbeeld fox 110 en owl 107 in de Node solo-run). Oorzaak en acceptatie moeten met fase 2/live data worden beoordeeld, niet als bijzaak worden afgedaan.
3. **Respawn/arrival:** zichtbare appearance/removal in live BoardScene beoordelen; same-pid metrics zijn daarvoor onvoldoende.
4. **Fysieke devices:** echte 120/144 Hz-schermen en een fysieke iPhone zijn niet getest.
5. **Live integratie:** production dist proof is menu/demo. Road, active overlay, convoy, default camera en alle species in live BoardScene moeten nog worden getest.
6. **Geen realtime video:** tijdelijke bewijsvoering bestaat uit contact sheets en numerieke traces; er is geen perceptual-quality- of FPS-claim.
7. **Korte-link spacing:** dit is een fundamenteel layout/regel-probleem, geen vibratie-smoothingprobleem. Zie `docs/research/animal-spacing-analysis.md` voor de full-scale measurements en de vereiste parent-autorisatie.

**Geen commit gemaakt.**
