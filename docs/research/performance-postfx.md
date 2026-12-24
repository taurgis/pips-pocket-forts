# Performance — PostFX en gedeelde particle-budgetten

Opdracht: **H6/M2** uit [topnotch-visual-technical-audit.md](topnotch-visual-technical-audit.md), plus de follow-up voor de low particle-allocatie. Oorspronkelijke scope: `src/render/Engine.js`, `PostFX.js`, `QualityManager.js` en `src/render/board/Effects.js`, plus gerichte tests/tools en dit rapport met referentiebeelden. In de follow-up zijn alleen `QualityManager.js`, gerichte tests/tools en referentie/docs gewijzigd; `Effects.js`, `main.js` en `BoardScene.js` zijn daarbij bewust ongemoeid gebleven.

Markering: **[Run]** = hier uitgevoerd · **[Code]** = uit de gewijzigde bron · **[Rec]** = aanbeveling voor vervolg. De oorspronkelijke PostFX-metingen zijn van **2026-12-20 10:42–10:47 UTC**; de definitieve particle-A/B-runs hebben JSON-timestamps **11:13:52–11:15:02 UTC** (zie §5).

> **Evidence boundary.** Dit is hardware-accelerated **desktop** Chromium op een Apple M4 Pro, niet software-GL en niet een telefoon. Draw calls en driehoeken bewijzen verwijderd renderwerk, niet FPS. De rAF-steekproef is vsync/scheduler-gebonden en laat geen renderverschil zien. Mobile GPU-fill, bandwidth, thermals, accuduur en kinderleesbaarheid op een echt apparaat blijven open.

## 1. Besluit

**Verwijder de `UnrealBloomPass`; behoud de composer met `RenderPass → OutputPass → matte grade → FXAA`.** [Run][Code]

- Op het bevroren neon-frame zijn legacy bloom en bloom-bypass **pixel-identiek**: 0 gewijzigde pixels van 513.785 en dezelfde raw-pixel SHA-256. De controlled after-build heeft diezelfde hash.
- Bloom-bypass en after brengen het frame van **57 naar 44 calls** en van **19.409 naar 19.396 driehoeken**. Omdat de bloom-targets nooit meer worden aangemaakt, dalen `renderer.info.memory.textures` van **19 naar 8**.
- Een retune op threshold/strength/radius **0.90/0.18/0.30** is wél zichtbaar, maar behoudt alle 13 extra calls en voegt decoratieve gloed zonder aantoonbare leesbaarheidswinst toe. De sterkere kandidaat **0.85/0.25/0.40** geeft meer waas rond lichte paden en labels. Geen van beide is daarom gekozen. [Run]
- Direct renderen is evenmin gekozen: dat verwijdert de volledige output/grade/FXAA-keten, geeft een harde, minder matte beeldkleur en wijkt op 77,51% van de pixels meer dan 2/255 af van de composer. [Run]
- De definitieve before/after-screenshots zijn **ook exact identiek**. Er is dus geen nieuwe of overmatige gloed geïntroduceerd; matte graphics, grade, FXAA, owner-kleuren en labels blijven behouden. [Run]

**Particle follow-up — optie A is geïmplementeerd:** low blijft **36 totaal**, maar verschuift van **32 weather + 4 effects** naar **24 weather + 12 effects**. Bij de echte capture+celebrate-sequentie stijgt het gelijktijdig actieve effectaantal van **4 naar 12 (3×)**, daalt cumulatief dropped van **352 naar 328** en wordt **8 weatherDropped** expliciet gerapporteerd. Medium (**80+10=90**) en high (**160+20=180**) zijn numeriek en visueel exact ongewijzigd. De low capture-scène behoudt **27 draw calls** en daalt van **7.096 naar 7.032 driehoeken**; dit is geen FPS-, mobiele-GPU- of kinderveiligheidsclaim. [Run][Code]

## 2. Gecontroleerde en reproduceerbare opstelling

### 2.1 Immutable builds en concurrentiewijzigingen

| Build | Pad | Combined SHA-256 van alle dist-bestanden |
|---|---|---|
| Baseline | `/tmp/pip-postfx-baseline.yHbeBb/dist` | `d6ca59588b20ac8f2770fbc0a29130fd52fe8e544ff1ee0d08b6f03d4854ac76` |
| Controlled after | `/tmp/pip-postfx-controlled.0iC7Fl/dist` | `7ea4ecd634632b9dabf4a79f025795c8e0f7154fd2efed8c41a78ed6c62c7b68` |

Beide mappen zijn met `chmod -R a-w` read-only gemaakt; de tool weigert een writable dist. [Run]

Andere agents wijzigden tijdens de opdracht onder meer `palette.js`, `FortBatch.js`, `LabelBatch.js` en `levels-extra.js`. Een eerste after-vergelijking bevatte daarom ook hun labelwijzigingen. Voor de gerapporteerde attributie is de controlled after-build daarom uit de **baseline-sourcemaps** reconstructed en daarna uitsluitend overschreven met:

1. `src/render/Engine.js`
2. `src/render/PostFX.js`
3. `src/render/QualityManager.js`
4. `src/render/board/Effects.js`

Een geautomatiseerde vergelijking bevestigde dat dit de **enige vier live-sourceverschillen** met baseline zijn (`/tmp/pip-postfx-controlled.0iC7Fl/controlled-source-diff.json`). De gewone gedeelde `npm run build` is daarnaast afzonderlijk geslaagd. [Run]

### 2.2 Exacte browser, renderer en viewport

| Onderdeel | Vastgelegde waarde |
|---|---|
| Browser | `HeadlessChrome/159.0.0.0` via agent-browser `0.45.0` |
| OS/hardware | macOS `27.2.1`, Apple M4 Pro |
| WebGL | `WebGL 2.0 (OpenGL ES 3.0 Chromium)`; GLSL ES 3.00 |
| Vendor | `WebKit`; unmasked `Google Inc. (Apple)` |
| Renderer | `WebKit WebGL`; unmasked `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)` |
| Viewport | **390×844 CSS px**, deviceScaleFactor **1**, colorDepth 24 |
| High drawing buffer | pixelRatio **1.25** → **487×1055 = 513.785 pixels** |
| Medium/low drawing buffer | pixelRatio **1** → **390×844** |
| Bloom-scène | level **6**, biome **neon**, reduced motion **aan**, elapsed **8 s**, geen confetti |
| Oorspronkelijke PostFX particle-scène | level **3**, biome **rain**, reduced motion **uit**, **160 confetti requested** |
| Follow-up particle-scène (§5) | level **3**, biome **rain**, reduced motion **uit**, echte `capture(..., true)` + `celebrate()` = **364 requests**; reduced-motion-capture = **44 requests** |

Voor de oorspronkelijke PostFX-A/B zijn simulatie en scene-updates bevroren, maar presentatie blijft via rAF lopen. Eerst wordt `BoardScene.scheduleChromeRefit()` afgerond en daarna de default camera expliciet gezet. Raw pixels worden met `readPixels` **binnen dezelfde rAF na het renderen** gelezen; een gestopte WebGL-loop geeft immers soms lege captures. Camera-position en frustum zijn in de JSON vastgelegd en zijn voor baseline/after exact gelijk. De follow-up gebruikt een aparte probe met een expliciete synchrone render vóór elke `renderer.info`-snapshot; die methode en haar grenzen staan in §5. [Run]

### 2.3 Reproductie

`tools/postfx-ab.mjs` start een tijdelijke statische server en een geïsoleerde browser; `tools/postfx-probe.js` wordt alleen in die browser geïnjecteerd en zit niet in de app-bundle. Geen nieuwe package-dependency.

```bash
# Legacy neon-A/B (baseline-dist is read-only)
node tools/postfx-ab.mjs --dist /tmp/pip-postfx-baseline.yHbeBb/dist \
  --out /tmp/postfx-before-neon --level 6 --frames 90 \
  --modes baseline,bypass,retuned,documented,direct

# Controlled after, zelfde scène en viewport
node tools/postfx-ab.mjs --dist /tmp/pip-postfx-controlled.0iC7Fl/dist \
  --out /tmp/postfx-after-neon --level 6 --frames 90 --modes after,direct

# Worst-case rain + 160 confetti; Herhaal met --quality balanced/battery --modes direct
node tools/postfx-ab.mjs --dist /tmp/pip-postfx-baseline.yHbeBb/dist \
  --out /tmp/postfx-before-rain --level 3 --frames 30 --effects 160 \
  --reduced-motion false --modes baseline,bypass
node tools/postfx-ab.mjs --dist /tmp/pip-postfx-controlled.0iC7Fl/dist \
  --out /tmp/postfx-after-rain --level 3 --frames 30 --effects 160 \
  --reduced-motion false --modes after
```

Elke run schrijft `result.json` met dist-hashes, browser/GL-metadata, camera, `renderer.info`, particle-stats, raw-pixel hashes/diffs en frame-intervalsamples. Alle vastgelegde runs hebben een lege browser-console-errorlijst. [Run]

## 3. Visuele A/B en `renderer.info` — neon, high tier

### 3.1 Numeriek

| Modus | Calls | Driehoeken | Textures | Composer-passentries | Raw-pixelresultaat |
|---|---:|---:|---:|---:|---|
| Legacy bloom 1.05/0.045/0.18 | 57 | 19.409 | 19 | 5 | hash `e07e8f…b893` |
| Legacy bloom bypass | 44 | 19.396 | 19 | 5, bloom disabled | **dezelfde hash**, 0 diff |
| **Controlled after, bloom verwijderd** | **44** | **19.396** | **8** | **4** | **dezelfde hash**, 0 diff |
| Controlled direct, hele composer uit | 41 | 19.393 | 8 | n.v.t. | andere hash; grade/output/FXAA weg |

De volledige gemeenschappelijke hash voor baseline, bypass en after is:

```text
e07e8fd700d0e911213741c2df3a12955b3d22f337e0f2d7078dfcca80bab893
```

Direct renderen heeft in baseline en controlled after eveneens exact dezelfde onderlinge hash (`339e6528…d478`), wat bevestigt dat de scènes zelf gelijk zijn. [Run]

### 3.2 Pixelverschil ten opzichte van legacy bloom

`>2` en `>12` zijn fracties pixels waarvan het grootste RGB-kanaalverschil respectievelijk meer dan 2 of 12 van 255 is. Mean ABS is per R/G/B-kanaal.

| Kandidaat | >2 | >12 | Mean ABS RGB | Beoordeling |
|---|---:|---:|---|---|
| Bypass / after | **0%** | **0%** | **0 / 0 / 0** | Legacy bloom deed hier niets; verwijderen is visueel ongewijzigd. |
| Retuned 0.90/0.18/0.30 | 7,8286% | 0,9463% | 1,108 / 0,649 / 0,458 | Subtiel zichtbaar, maar 57 calls en geen leesbaarheidswinst. |
| Documented 0.85/0.25/0.40 | 21,6324% | 2,4970% | 2,064 / 1,394 / 0,965 | Meer waas; past niet bij de matte leesbaarheidsprioriteit. |
| Direct | 77,5132% | 72,0735% | 17,938 / 15,150 / 11,369 | Verwijdert te veel van de gewenste output/grade/FXAA-keten. |

Ook op rain waren legacy bloom en bypass pixel-identiek (raw hash `90cb71ef…e768`). Het rain-beeld verandert na de patch bewust wél door het lagere confetti-aantal, niet door een nieuwe bloom-look. [Run]

### 3.3 Referentiebeelden

| Voor — legacy bloom | Na — zonder bloom, grade + FXAA behouden |
|---|---|
| ![Neon voor](../reference/performance-before-390x844.png) | ![Neon na](../reference/performance-after-390x844.png) |

Aanvullende captures: [bypass](../reference/performance-ab-neon-bypass-390x844.png), [retuned](../reference/performance-ab-neon-retuned-390x844.png), [documented](../reference/performance-ab-neon-documented-390x844.png) en [direct](../reference/performance-ab-neon-direct-390x844.png).

## 4. Frame-time steekproef — expliciet geen FPS-claim

Voor neon zijn per modus **90 rAF-intervalsamples** verzameld, met 10 warmup-frames en twee passes in tegenovergestelde modusvolgorde. `readPixels`-captures zijn niet in deze timing opgenomen.

| Modus | Median | p95 | Mean |
|---|---:|---:|---:|
| Legacy bloom | circa 16,70 ms | 16,70–16,80 ms | circa 16,666 ms |
| Legacy bypass | circa 16,70 ms | 16,70–16,80 ms | circa 16,666 ms |
| Controlled after | circa 16,70 ms | 16,70–16,80 ms | circa 16,666 ms |
| Direct | circa 16,70 ms | 16,70–16,80 ms | circa 16,666 ms |

Dit zijn **rAF-timestampintervallen**, inclusief presentation scheduling en vsync, geen pure CPU- of GPU-rendertijd. De desktop-browser levert vrijwel elke sample op de vsync-grens; het experiment kan dus geen FPS- of GPU-tijdwinstresolutie claimen. De aangetoonde winst is het verdwenen werk: **13 calls, 13 fullscreen-driehoeken en 11 bloom-textures per bemonsterd neon-frame**. [Run]

## 5. Follow-up: low particle-allocatie — 24 weather + 12 effects

### 5.1 Keuze en integratie

Deze voor/na vergelijkt de **reeds gedeelde budgetintegratie** vóór en na uitsluitend de low-presetwijziging. Het is dus een andere, gecontroleerde vergelijking dan de oudere legacy-naar-shared-budgetmeting uit de eerste H6/M2-run. De biome-integrator heeft de caller-owned `ParticleBudget` inmiddels volledig in `main.js` en `BoardScene.js` geïntegreerd; de live route gebruikt een expliciete weather-mesh en budgetinstantie, niet meer de legacy weatherdetectie. `Effects.js` is in deze follow-up **niet gewijzigd**. [Code][Run]

**Gekozen: optie A — low totaal blijft 36, weather 32→24 en `minEffectParticles` 4→12.** Binnen een vast totaal van 36 volgt uit een gegarandeerd minimum van 12 effects dat weather maximaal 24 mag zijn. Dit is dus de weather-behoudendste allocatie die de gevraagde 12 feedbackdeeltjes garandeert. Een alternatief zoals **20+16** zou nog meer weather wegcappen zonder dat een meting dat nodig maakte; **28+8** voldoet niet aan het minimum en verhogen naar **48** is expliciet afgewezen. Medium en high blijven ongemoeid omdat hun volledige telemetry en screenshots exact gelijk blijven. [Run][Code]

### 5.2 Immutable builds, browser en meetmethode

| Build | Pad | Combined SHA-256 van alle dist-bestanden |
|---|---|---|
| Before — shared budget met low 32+4 | `/tmp/pip-particle-before.YFY7z9/dist` | `638511beca5e4b3d1828a868c500f3f31c15b60def1ccc1ca5b9a4ad671c1230` |
| Controlled after — alleen low 24+12 | `/tmp/pip-particle-controlled-after.10VzWB/dist` | `1db5d21f7aeef567b5e8b96cf23ca5d229d3e4594e7732d75a7f5ab6957f1b75` |
| Actuele gedeelde after-build — aparte integratiecheck | `/tmp/pip-particle-after.ZraHh3/dist` | `10b01df71c05cdc5671c2a39f3a70edc4f514d1a43ec3ed78fc774404de83d78` |

Alle drie dists zijn read-only; de runner weigert een writable snapshot. De controlled after is uit de baseline gereconstrueerd met **alleen** `src/render/QualityManager.js` als live-sourceverschil (`controlled-source-diff.json`). Die bron is hash-identiek aan de huidige `QualityManager.js`: `70779b3f0338d41850b76b85b632fc7fe5d9a2404791f37af178cf328acc3f7a`. De actuele gedeelde build slaagt eveneens voor alle browservalidaties, maar is niet gebruikt voor de zuivere visuele attributie: andere agents wijzigden tegelijk `AudioManager.js`, `LabelBatch.js` en `levels.js`. De shared capture heeft bovendien overal 8 driehoeken meer dan de controlled after; die cijfers zijn daarom niet vermengd. [Run]

Browser, OS, WebGL-vendor/renderer en viewport zijn exact zoals in §2.2: **HeadlessChrome 159.0.0.0**, macOS 27.2.1, Apple M4 Pro, WebGL 2 via ANGLE Metal, **390×844 CSS px @1**. Low/medium renderen op **390×844**, high op DPR 1.25 en **487×1055**. Het scenario is level **3 / rain**. De probe voert de echte acties `board.capture(tower, 'player', true)` en `board.celebrate()` uit: **44 + 160 + 160 = 364 effectrequests**. Onder reduced motion zijn dat **44 requests**. [Run]

Elke snapshot doet nu expliciet `renderer.info.reset()` gevolgd door `engine.render(0)`. Zo kan een zojuist gewijzigde deeltjesstand niet per ongeluk met de GL-stats van het vorige frame worden gerapporteerd. Dit zijn synchrone **render-work samples**, geen frame-timemeting; `frameTimeMeasured` is in alle drie JSON-runs `false`. De runner wacht ook tot de loading-overlay volledig verborgen is voordat screenshots worden gemaakt. [Run]

```bash
node tools/particle-budget-ab.mjs \
  --dist /tmp/pip-particle-before.YFY7z9/dist \
  --out docs/reference/performance-allocation-before.json \
  --label before --expect-low 32/4 --screenshot-dir docs/reference

node tools/particle-budget-ab.mjs \
  --dist /tmp/pip-particle-controlled-after.10VzWB/dist \
  --out docs/reference/performance-allocation-after.json \
  --label after --expect-low 24/12 --screenshot-dir docs/reference

# Aparte controle van de gedeelde worktree-build, zonder formele A/B-attributie:
node tools/particle-budget-ab.mjs \
  --dist /tmp/pip-particle-after.ZraHh3/dist \
  --out /tmp/performance-allocation-current-after.json \
  --label current-after --expect-low 24/12
```

`tools/particle-budget-probe.js` wordt alleen in de geïsoleerde browser geïnjecteerd. De runner start/stopt een tijdelijke statische server en browser-sessies en schrijft dist-hashes, GL-metadata, alle particle-statistieken, transities, validaties en screenshotpaden. [Run]

### 5.3 Rain worst-case + echte capture/celebrate

Alle tiers krijgen in deze sequentie **364 requests**. Onderstaande tellers zijn cumulatief na die sequentie; “actief” is het gelijktijdig zichtbare ring-aantal. [Run]

| Tier | Totaal | Weather request | Weather toegewezen voor → na | Effects limit / actief voor → na | Spawned voor → na | Dropped voor → na | Weather dropped voor → na | Combined actief / limiet na |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Low | **36** | 32 | 32 → **24** | 4 / 4 → **12 / 12** | 12 → **36** | 352 → **328** | 0 → **8** | **36 / 36** |
| Medium | 90 | 80 | 80 → 80 | 10 / 10 → 10 / 10 | 30 → 30 | 334 → 334 | 0 → 0 | 90 / 90 |
| High | 180 | 160 | 160 → 160 | 20 / 20 → 20 / 20 | 60 → 60 | 304 → 304 | 0 → 0 | 180 / 180 |

Low toont daarmee na de wijziging **12 actieve effectdeeltjes bij rain**, terwijl `combinedActive` en `combinedLimit` exact op het presetplafond van 36 blijven. De drie spawn-aanroepen laten elk 8 extra deeltjes toe: cumulatief spawned stijgt daarom met 24 en dropped daalt met 24, terwijl het gelijktijdig actieve aantal met 8 stijgt. De resterende 328 dropped requests en 8 weatherDropped maken beide caps zichtbaar; weather en gameplay-effects worden niet stilletjes uitgeschakeld. [Run]

**Synchrone `renderer.info`-samples:**

| Tier / scène | Calls voor → na | Driehoeken voor → na |
|---|---:|---:|
| Low — rain | 26 → 26 | 7.048 → **6.888** |
| Low — capture + celebrate | 27 → 27 | 7.096 → **7.032** |
| Low — reduced-motion capture | 26 → 26 | 6.840 → 6.840 |
| Low — hersteld na reduced motion | 27 → 27 | 7.096 → **7.032** |
| Medium — rain | 39 → 39 | 14.234 → 14.234 |
| Medium — capture + celebrate | 40 → 40 | 14.354 → 14.354 |
| Medium — reduced-motion capture | 39 → 39 | 13.162 → 13.162 |
| Medium — hersteld | 40 → 40 | 14.354 → 14.354 |
| High — rain | 43 → 43 | 19.917 → 19.917 |
| High — capture + celebrate | 44 → 44 | 20.157 → 20.157 |
| High — reduced-motion capture | 43 → 43 | 17.245 → 17.245 |
| High — hersteld | 44 → 44 | 20.157 → 20.157 |

Bij low rain verdwijnen 8 rain-cilinders van 20 driehoeken: **−160**. Bij capture komen daar 8 effect-boxen van 12 driehoeken bij (**+96**), zodat het netto verschil **−64** is. Het totale instance-plafond blijft 36 en er komt geen extra draw call. Deze tellers meten geen fill-rate, overdraw, bandwidth of mobiele frame-tijd; een algemene “geen extra perf-kost”- of 60fps-claim is daarmee niet bewezen. [Run]

### 5.4 Tierwissels en reduced motion

Alle tierwissels zijn via de echte settings-UI uitgevoerd. Geen enkele wisselsetup vroeg nieuwe effects aan (`setupDelta.requested === 0`) en na elke wissel gevolgd door capture/celebrate geldt `combinedActive <= preset.particles`. [Run]

- **Low → balanced:** voor 4 actief / 0 retired bij de setup; na 12→10 actief / 2 retired. De volgende capture/celebrate eindigt in beide builds op **80+10=90**.
- **Balanced → high:** in beide builds 10 actief / 0 retired bij de setup; daarna **160+20=180**.
- **High → battery:** voor 20→4 actief / 16 retired; na 20→12 actief / 8 retired. Daarna is de allocatie respectievelijk **32+4=36** en **24+12=36**.
- **Reduced motion:** rain wordt 0 en effects krijgt het volledige low-totaal; beide builds tonen **36 actief** na de reduced capture (44 requests, 36 spawned, 8 dropped in de delta). Herstellen vraagt **0 nieuwe requests** en eindigt voor op **32+4=36**, na op **24+12=36**. Retirement bij herstel is 32 respectievelijk 24. [Run]

### 5.5 Visuele A/B en machine-readable bewijs

| Low rain — voor 32+4 | Low rain — na 24+12 |
|---|---|
| ![Low rain voor](../reference/performance-allocation-before-low-rain-390x844.png) | ![Low rain na](../reference/performance-allocation-after-low-rain-390x844.png) |

| Low capture + celebrate — voor 4 actief | Low capture + celebrate — na 12 actief |
|---|---|
| ![Low capture voor](../reference/performance-allocation-before-low-capture-celebrate-390x844.png) | ![Low capture na](../reference/performance-allocation-after-low-capture-celebrate-390x844.png) |

Visuele inspectie ziet meer verspreid confetti na de wijziging en iets minder rain; fortlabels, paden en DOM-HUD blijven in deze desktopcapture zichtbaar en er is geen nieuwe gloed geïntroduceerd. De PNG-pixeldiff telt **42 gewijzigde pixels (0,0128%)** voor low rain en **463 (0,1407%)** voor low capture/celebrate van 329.160 pixels. Medium en high hebben in beide scenario’s **0 gewijzigde pixels** en identieke SHA-256-hashes. Dit is een gerichte desktopinspectie, **geen human playtest of kinderveiligheidsclaim**. [Run]

Aanvullende beeldparen: medium ([rain voor](../reference/performance-allocation-before-medium-rain-390x844.png) / [na](../reference/performance-allocation-after-medium-rain-390x844.png), [capture voor](../reference/performance-allocation-before-medium-capture-celebrate-390x844.png) / [na](../reference/performance-allocation-after-medium-capture-celebrate-390x844.png)); high ([rain voor](../reference/performance-allocation-before-high-rain-390x844.png) / [na](../reference/performance-allocation-after-high-rain-390x844.png), [capture voor](../reference/performance-allocation-before-high-capture-celebrate-390x844.png) / [na](../reference/performance-allocation-after-high-capture-celebrate-390x844.png)).

Machine-readable bestanden: [volledige before-metrics](../reference/performance-allocation-before.json), [volledige controlled after-metrics](../reference/performance-allocation-after.json) en [comparison met delta’s, transities, renderstats, screenshot-hashes/pixeldiffs en expliciete checks](../reference/performance-allocation-comparison.json). De volledige per-file dist-hashes staan in de before/after-JSON. Alle browservalidaties slagen en alle browser-console-errorlijsten zijn leeg. [Run]

## 6. Implementatie per bestand

- **`PostFX.js`** [Code]: `UnrealBloomPass` en zijn import/targets verwijderd; OutputPass, matte grade en FXAA behouden. Resize gebruikt ook voor FXAA een minimaal 1×1-buffer. `dispose()` ruimt nu elke pass plus de composer op.
- **`Engine.js`** [Code]: centrale `render(dt)`, diagnostische `getRenderInfo()` met calls/triangles/memory/passcount/pixelRatio/drawing buffer, en verwijdering van de visibility-listener bij dispose.
- **`QualityManager.js`** [Code]: caller-owned `ParticleBudget` uit de eerste H6/M2. Weather wordt op `weatherParticles` gecapt zodat `minEffectParticles` overblijft; `weatherDropped` maakt de cap zichtbaar. Definitieve presets: **160+20=180**, **80+10=90**, **24+12=36**. De follow-up wijzigt alleen de low-allocatie; het totaal blijft 36.
- **`Effects.js`** [Code]: de eerste H6/M2 voegde de optionele shared-budgetAPI, read-only legacy weather-adapter, conservatieve tiertransitie, veilige cursor/limit-shrink, retirement, geen idle instance-uploads en expliciete `InstancedMesh.dispose()` toe. In de follow-up is dit bestand bewust **ongewijzigd** (SHA-256 `6efb7ee9b05c0c3efabf74211e14e2f730693e67c844937f750908e095b8cc65`).
- **Gerichte tests/tools** [Code][Run]: `tests/quality.test.js`, `tests/particle-budget.test.js` en `tests/biome-integration.test.js` bevatten nu intentionele assertions voor 24+12, inclusief 364/36/328, reduced motion en herstel zonder drift. `tools/particle-budget-ab.mjs` en `tools/particle-budget-probe.js` meten immutable production dists met echte UI-tierwissels en synchrone renderstats.

## 7. Integratiestatus en resterende hooks voor `main` / `BoardScene`

De eerder openstaande integratiehooks zijn door de biome-integrator **afgerond en browser-bevestigd**. Deze follow-up heeft `main.js` en `BoardScene.js` niet gewijzigd. De actuele implementatie doet het volgende: [Code][Run]

1. **Main — budget-eigenaar:** bij een tierwissel maakt `main.js` een nieuwe `ParticleBudget(preset)` **vóór** `board.setQuality(preset, particleBudget)` en geeft dezelfde instantie aan de BoardScene-constructor. Een tier-mismatch wordt expliciet afgewezen.
2. **BoardScene — weather alloceren vóór tekenen:** `refreshWeather()` leest de oorspronkelijke `descriptor.count`, roept `budget.setWeather(requested)` aan en zet zowel `weatherState.count` als `weatherMesh.count` op `budget.weather` vóór `updateWeather()`. Zo blijft de weatherrequest van 32 rain behouden terwijl low 24 toewijst en 8 dropped rapporteert, zonder same-tier drift.
3. **Expliciete Effects-koppeling:** BoardScene geeft de gedeelde budgetinstantie en weather-mesh aan Effects. De browserchecks bevestigen `effects.sharedBudget === board.particleBudget`, `effects.weatherMesh === board.weatherMesh`, `weather === budget.weather` en `effects.limit === budget.effects`.
4. **Diagnostics en tests:** `__PIP__.getRenderInfo()` bevat renderinfo, effects-stats, weather en particle-budgetstats (beschikbaar in de standaard read-only diagnostics én in proof-modus `?pip-proof=1`). Unit-/integratietests en de browserrunner controleren `combinedActive` en `combinedLimit` tegen `preset.particles` bij levelload, capture, celebrate, tierwissels en reduced motion.

**Resterende vereiste hooks voor deze allocatie: geen.** De legacy weatheradapter in `Effects.js` blijft alleen voor legacy callers behouden; het verwijderen ervan is een aparte refactor en is niet nodig voor deze fix. Voor bloom is evenmin een extra main-hook nodig: de bestaande dynamische import en `engine.postFX`-toewijzing blijven API-compatibel. Real-device- en human-validatie blijft open zoals in §8. [Code][Rec]

## 8. Open real-device tests

1. **Mobile GPU-meting PostFX:** mid-tier Android en iPhone SE-klasse, plus een recente iPhone; portrait en landscape. Meet met Chrome tracing/Safari Web Inspector en waar beschikbaar GPU-timerqueries de echte render-/GPU-tijd van composer-zonder-bloom versus direct. rAF-intervallen alleen zijn onvoldoende.
2. **Mobile particle-A/B:** vergelijk op dezelfde apparaten low rain + echte capture/celebrate voor **32+4 versus 24+12**. Meet GPU-tijd, fill/overdraw waar mogelijk, geheugen en thermals; de desktop-drawcalls/driehoeken in §5 zijn hiervoor geen vervanging. Bevestig ook medium/high en reduced motion op het echte device.
3. **Thermals en hysteresis:** minstens 20 minuten rain + marches + captures + celebrate per tier; controleer downgrade/upgrade, DPR, shadow-wissels en throttling. Leg apparaat, OS, browser, viewport, DPR en unmasked renderer vast.
4. **Feedbackleesbaarheid:** beoordeel worst-case rain met **20/10/12** effectdeeltjes, afzonderlijke capture-bursts en celebrate. Controleer of low=12 op het echte scherm voldoende opvalt en of de resterende 24 rain-deeltjes nog voldoende zichtbare weather opleveren. Als een meting of human playtest een andere allocatie binnen 36 rechtvaardigt, documenteer die afweging; verhoog low niet stilletjes naar 48 en schakel weather of effects niet stil uit.
5. **Beeld en tekst:** neon/night/rain, owner-kleuren en -symbolen, canvas-trooplabels, DOM-HUD, FXAA en matte contrast op het kleinste scherm. Controleer dat er nergens nieuwe gloed of waas is.
6. **Lifecycle:** tien level-restarts en herhaaldelijke tierwissels; vergelijk `renderer.info.memory`, PostFX-dispose, instance-buffers en context-loss/recovery.
7. **Human playtest — geen veiligheidsclaim:** laat echte zevenjarigen met begeleiders capture/celebrate-feedback en labelleesbaarheid beoordelen. Desktop-captures en het hogere deeltjesaantal bewijzen geen kinderveiligheid, universele leesbaarheid of geschiktheid voor elke zevenjarige.

## 9. Tests en build

- **Focused [Run]:** `node --test tests/particle-budget.test.js tests/quality.test.js tests/biome-integration.test.js tests/biome-variants.test.js` → **43/43 pass**, 0 fail. Dit omvat alle 12 biomes × 3 tiers, exacte low 24+12-caps, echte capture/celebrate (364 requests, 36 spawned, 328 dropped), reduced motion/herstel, tierwissels, ring-shrink en idle buffer-uploads.
- **Volledige suite [Run]:** `npm test` → **309/317 pass, 8 fail**. Alle acht failures zitten in de out-of-scope level-gates/CLI: vier in `tests/level-cli.test.js`, één in `tests/level-runner.test.js` en drie in `tests/verify-levels.test.js`. Er zijn geen particle-, quality- of biome-failures. `src/levels/index.js` werd tijdens deze werkessie tegelijk door een andere agent gewijzigd; die levels en tests zijn bewust niet door mij aangepast. Een volledig groene integratiesuite is daarom nog een open punt voor die eigenaar en wordt hier niet als groen gerapporteerd.
- **Build [Run]:** `npm run build` → **geslaagd** met Vite 8.4.4 en **60 modules**. De bestaande waarschuwing voor de >500 kB main-chunk blijft. De PostFX-chunk is in deze build **17,26 kB raw / 4,50 kB gzip**; dit is geen claim over de totale bundle of runtime-FPS.
- **Browser [Run]:** de before-, controlled after- en actuele shared-runs hebben allemaal `validation.passed: true` en lege browser-console-errorlijsten. Ze dekken low/medium/high rain, echte capture+celebrate, reduced motion/herstel en low→balanced→high→battery.

**Buiten scope gebleven:** `main.js`, `BoardScene.js`, `Effects.js` (alleen in de follow-up), `LabelBatch.js`, `FortBatch.js`, `CadetBatch.js`, `PathBatch.js`, `AudioManager.js`, levels/biome-bestanden, `src/styles.css`, Vite-config en service worker zijn door deze follow-up niet gewijzigd. Hun gelijktijdige wijzigingen van andere agents zijn niet teruggedraaid. Er is geen commit gemaakt.

## 10. The grade moved behind a normal canvas frame (2026-12-24)

**Found.** On High the numbers and roads looked washed out. The composer drew
the board into a float target, where three.js applies no tone mapping, and
`OutputPass` then tone-mapped the whole frame, including everything that says
`toneMapped: false`. On level 9 at 1024x768 the red marker plate was RGB
253,129,99 on High and 250,39,27 on Balanced.

**Changed.** The composer, `OutputPass` and FXAA are gone. High draws the board
straight to the canvas, like every other tier, copies the frame into one
texture and lays it back through the same matte grade. The canvas's own
anti-aliasing smooths the edges (FXAA on top of it only softened the digits).
The marker plate is now 255,32,19. High needs no float render targets any more
and holds one screen-sized 8-bit texture in place of two float targets.

Lit scenery is still tone-mapped, by its own material, as on Balanced.
"Direct rendering" was turned down in section 1 because it dropped the grade;
the grade stays.

**Not measured.** A real iPad or phone, and the GPU time of the copy.
