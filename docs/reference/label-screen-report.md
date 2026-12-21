# Label screen-space placement — definitieve leader- en productie-evidence (v8)

## 1. Eindstatus en scope

De twee laatst open leaderproblemen uit de vorige versie van dit rapport zijn in de **gemeten v8-scope** opgelost:

- de desktop leader-terminals op medium L7, L12 en L120 zijn verdwenen door echte alternate anchors en omroutes;
- de leader→leader-kruisingen op phone zijn verdwenen door visibility-graph-routing, forward/reverse-optimalisatie en een globale reparatieronde.

De definitieve standaardroute is **960/960 frames groen per quality tier** voor high, medium en low: 120 levels × twee viewports × vier camera-acties. Daarnaast zijn 32 gerichte high+PostFX-frames en 40 gerichte precieze-anchorframes groen. Dit is geen claim voor willekeurige, niet-gesweepte camerapaden of voor een fysieke mobiele FPS.

Er zijn geen AABB’s, toleranties, asserties of occlusion-metrics versoepeld. Er zijn geen labels, cijfers, leaders of indicators verborgen om de meting groen te maken. De strict label-rechthoeken, minimaal 16 CSS px digits, owner shape+icon+color, safe-area/offscreen-indicators en één label-drawcall zijn behouden.

| Onderdeel | Status |
|---|---|
| Standaard high/medium/low, alle 120 levels | **3 × 960/960 groen** |
| High + PostFX, L7/L12/L30/L120 | **32/32 groen; gericht, niet all-level** |
| Precise component-hull anchors, L7/L12/L30/L100/L120 | **40/40 groen; proof-only, niet all-level** |
| Relevante label/fort/camera/biome-tests | **97/97 groen** |
| Volledige `npm test` | **345/353 groen; acht buiten-scope level-failures blijven** |

Deze child heeft in de leader-iteratie alleen `src/game/LabelBatch.js`, `tests/label-batch.test.js`, `tools/label-proof.*` en `docs/reference/label-*` gewijzigd. `BoardScene.js` is niet door deze child gewijzigd; de parent had de hieronder gedocumenteerde hook al toegepast. `FortBatch.js` is eveneens niet door deze child gewijzigd. Main, styles, levels, animal/audio/config, PathBatch en service worker zijn niet gewijzigd.

## 2. Implementatiefeiten uit de source

- Eén atlas van **768×192**, één `InstancedMesh` en één label-drawcall voor chips, cijfers, leaders, dots en pijlen.
- Owner-codering is **vorm + icoon + kleur**: player pill/star, enemy tag/triangle, enemy2 square/square, enemy3 hex/sun, neutral cloud/diamond.
- Placement gebruikt de live camera/viewport en deterministische CSS-pixelkandidaten. Cache-hits worden tegen de actuele rechthoeken, obstakels en leaders gevalideerd; de cache-key bevat ook de routing-opties en anchor-kandidaten.
- Een vrije directe leader blijft behouden. Anders zoekt een visibility graph om labels en cross-fort-AABB’s heen. De crossing-penalty is **2000 px**, met maximaal **12 segmenten** per leader.
- Proper leader→leader-kruisingen gebruiken een numerieke epsilon van `1e-7`; endpoint- en collineaire contacten zijn geen proper crossing. Dit is een geometrische definitie, geen verzwakte AABB-tolerantie.
- Forward- en reverse-passes worden gevolgd door maximaal **vier globale reparatierondes**. Daarin wordt één problematische leader met alle andere routes vast opnieuw gerouteerd; alleen een lexicografisch echte verbetering wordt geaccepteerd.
- Maximaal **12 alternatieve anchors** per leader worden overwogen. Een alternatieve anchor krijgt een zichtbare **9 CSS px** atlas-dot; `originalTarget`, `target`, source, confidence en afstand blijven in de metrics.
- Platte `entry.anchorCandidates` met `confidence: 0` hebben voorrang op de union-edge-fallback met `confidence: 1`. Een onscreen doel buiten de safe bounds krijgt een expliciete dotted `safe-bounds`-anchor. Visibility-helpervertices worden op de placement bounds geclamped.
- Een offscreen-anker behoudt chip en cijfers en krijgt een **28 CSS px** indicatorslot met een **18 CSS px** richtingsarrow. Er wordt geen lange lijn naar een onzichtbaar fort getekend.
- Pooling, deterministische updates en `dispose()` zijn behouden. De capaciteit dekt chip, cijfers, arrow, dots en alle toegestane route-segmenten; een route wordt niet stilletjes afgekapt.

### Camera-hook: toegepast feit, niet langer een aanbeveling

`BoardScene.labelFitExtents()` bevat nu exact:

```js
const labels = this.fortBatch?.labelBatch;
if (labels?.usesScreenSpacePlacement) {
  return { anchorY: FORT_TOP_Y, halfW: 0, viewH: 0 };
}
```

Legacy layouts behouden hun live extents. De exported fallback/contractconstanten in `LabelBatch.js` zijn ongewijzigd:

```text
REFERENCE_PX_PER_WORLD = 23.66
FORT_TOP_Y             = 3.91
LABEL_ANCHOR_Y         = 10.0
LABEL_HALF_W           = 2.1
LABEL_VIEW_H           = 1.25
```

Voor screen-space labels stuurt BoardScene dus alleen `FORT_TOP_Y` mee en geen world-space labelbreedte/-hoogte meer. De constanten `LABEL_ANCHOR_Y/HALF_W/VIEW_H` zijn geen garantie voor de CSS-geclampte route. Een broncommentaar in `LabelBatch.getCameraFitExtents()` noemt de hook nog “optional”; de toegepaste BoardScene-code en deze gemeten v8-build zijn leidend.

## 3. Bewijsomgeving en source-integriteit

| Onderdeel | Vastgelegd feit |
|---|---|
| Immutable productiebundle | `/tmp/pip-label-leader-final-v8`; geen dev-HMR |
| Manifest SHA-256 | `b85f6f6bb6b8530decb45a073f6eff2fbb264d3d84759dbd3f250978989b1f44` |
| Buildverificatie | Emitted bytes/hashes en sourcesContent waren bij de build geverifieerd: `manifestVerified: true`, `sourcesVerified: true` |
| Browser | HeadlessChrome 159 op macOS |
| GPU | `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)` |
| Viewports | 390×844 en 1440×900 CSS px |
| Acties | default, zoom-orbit, zoom-out, pan |
| Renderer-DPR | high 1,25; medium/low 1,0; device-DPR in deze definitieve matrix 1 |
| Digitmeting | Daadwerkelijke pixel-readback op CSS-grootte met tijdelijk `uKindFilter=0`; normale rendering en draw calls bevatten alle quads |
| Dotmeting | Onafhankelijke pixel-readback met `uKindFilter=3`; verwacht versus gemeten dot-centroid wordt gerapporteerd |

`quality.fps: 60` in de proof is een **geconfigureerd quality-target**, geen gemeten FPS. Alle browserresultaten hieronder zijn headless desktop-GPU-metingen, geen fysieke mobiele metingen.

### Actuele sourcevergelijking na de metingen

| Bron | SHA-256 in v8 | Actuele SHA-256 | Verschil |
|---|---|---|---|
| `LabelBatch.js` | `db4c4508…33ff3ee0` | `db4c4508…33ff3ee0` | byte-identiek |
| `BoardScene.js` | `12ab4d13…e67da3` | `12ab4d13…e67da3` | byte-identiek; parent-hook aanwezig |
| `tools/label-proof.js` | `78dff0c2…16cb` | `78dff0c2…16cb` | byte-identiek |
| `FortBatch.js` | `fa04569a…68a4fa` | `0a4c7689…dd794` | drie commentaarhunks; geen executabele regel gewijzigd |

De volledige 33-regelige diff en hashes staan in [`label-leader-source-comparison.json`](label-leader-source-comparison.json). De manifestverificatie is nu nog steeds `true`. De byte-voor-byte sourceverifier geeft voor de actuele `FortBatch.js` uiteraard `false` omdat de comments verschillen; dit wordt niet verzwegen. Op basis van handmatige inspectie van de volledige diff is de wijziging comment-only. Bij een latere functionele FortBatch-wijziging moeten de getroffen matrices opnieuw worden gedraaid.

Buildbewijs: [`label-leader-final-build.json`](label-leader-final-build.json). Compacte machine-readable eindstand: [`label-leader-summary.json`](label-leader-summary.json).

## 4. Definitieve matrixresultaten

### 4.1 Alle 120 levels, standaardroute

Elke tier dekt 120 levels × 390×844/1440×900 × default/zoom-orbit/zoom-out/pan. Alle acht viewport/actie-cellen per tier zijn volledig: 120/120 frames.

| Tier | Frames | Issue frames | Digit min | Max. calls | Max. triangles | Label calls | Strict label | Leader→label | Cross-fort | Terminal | Leader→leader | Label/leader buiten viewport |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| high | 960 | **0** | 16 px | 58 | 55.263 | 1 | 0 | 0 | 0 | 0 | 0 | 0 / 0 |
| medium | 960 | **0** | 16 px | 57 | 40.015 | 1 | 0 | 0 | 0 | 0 | 0 | 0 / 0 |
| low | 960 | **0** | 16 px | 37 | 16.229 | 1 | 0 | 0 | 0 | 0 | 0 | 0 / 0 |

Ook `labelsOutsideSafeArea`, `leadersOutsidePlacementBounds`, digit-count-mismatches, offscreen-indicator-mismatches en product/proof-mismatches zijn overal **0**. Medium blijft binnen het eerder gestelde budget **≤60 calls**; low blijft binnen **≤40**. Voor high wordt alleen de gemeten 58 gerapporteerd, zonder een niet-afgesproken budgetclaim.

Aanvullende totalen, identiek voor elk van de drie standaardtiers:

| Metriek | Waarde over 960 frames |
|---|---:|
| Baseline direct-route leader→leader / geselecteerd | **124 → 0** |
| Baseline obstacle-conflicten / geselecteerd | **143 → 0** |
| Alternate anchors / coarse union / safe-bounds | 186 / 141 / 45 |
| Verwachte / werkelijk gemeten dot-pixels | **186 / 186** |
| Max. dot-centroiddelta | 0,8966444 CSS px |
| Offscreen-indicators / mismatches | 474 / 0 |
| Max. atlas-quads / leader-segmenten / offscreen anchors | 50 / 9 / 6 |
| Max. route-evaluaties / globale repair changes | 99 / 1 |

De enige globale repair change in de definitieve all-level matrix is de L100 phone-pan-regressie. De oudere pre-repairmatrix had daar nog één restkruising; de dezelfde v8-capture met routing/repair/anchors uit versus aan toont hieronder de directe voor/na-meting.

Ruwe data: [high](label-leader-final-high.json) · [medium](label-leader-final-medium.json) · [low](label-leader-final-low.json) · [pre-repair, oudere build](label-leader-medium-pre-repair.json).

### 4.2 Exacte viewportuitsplitsing

“Buiten” is labels buiten viewport plus leaders buiten viewport; safe-area- en placement-bounds-overtredingen zijn eveneens nul en staan in de JSON.

| Route | Viewport | Frames | Issues | Digit min | Max. calls | Strict | Leader→label | Cross-fort | Terminal | Leader→leader | Buiten |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| high | 390×844 | 480 | 0 | 16 px | 58 | 0 | 0 | 0 | 0 | 0 | 0 |
| high | 1440×900 | 480 | 0 | 16 px | 58 | 0 | 0 | 0 | 0 | 0 | 0 |
| medium | 390×844 | 480 | 0 | 16 px | 57 | 0 | 0 | 0 | 0 | 0 | 0 |
| medium | 1440×900 | 480 | 0 | 16 px | 57 | 0 | 0 | 0 | 0 | 0 | 0 |
| low | 390×844 | 480 | 0 | 16 px | 37 | 0 | 0 | 0 | 0 | 0 | 0 |
| low | 1440×900 | 480 | 0 | 16 px | 37 | 0 | 0 | 0 | 0 | 0 | 0 |
| high+PostFX, gericht | 390×844 | 16 | 0 | 17 px | 53 | 0 | 0 | 0 | 0 | 0 | 0 |
| high+PostFX, gericht | 1440×900 | 16 | 0 | 16 px | 53 | 0 | 0 | 0 | 0 | 0 | 0 |
| precise, gericht | 390×844 | 20 | 0 | 17 px | 54 | 0 | 0 | 0 | 0 | 0 | 0 |
| precise, gericht | 1440×900 | 20 | 0 | 16 px | 54 | 0 | 0 | 0 | 0 | 0 | 0 |

Voor elke standaardtier zijn de actie-totalen over beide viewports eveneens groen:

| Tier | default | zoom-orbit | zoom-out | pan |
|---|---|---|---|---|
| high | 240 frames; 16 px; max 58 calls; 0 issues | 240; 16 px; 58; 0 | 240; 16 px; 58; 0 | 240; 16 px; 58; 0 |
| medium | 240 frames; 16 px; max 57 calls; 0 issues | 240; 16 px; 57; 0 | 240; 16 px; 57; 0 | 240; 16 px; 57; 0 |
| low | 240 frames; 16 px; max 37 calls; 0 issues | 240; 16 px; 37; 0 | 240; 16 px; 37; 0 | 240; 16 px; 37; 0 |

In al deze actiecells zijn strict label, leader→label, cross-fort, terminal, leader→leader en viewport-overschrijdingen nul. De exacte driehoektallen per actie en alle coverage-cellen staan in `label-leader-summary.json`.

### 4.3 Gerichte PostFX- en precise-matrices

| Route | Dekking | Frames | Digit min | Max. calls | Max. triangles | Dots | Baseline crossings / obstacles → geselecteerd |
|---|---|---:|---:|---:|---:|---:|---:|
| high + PostFX | L7/L12/L30/L120 × 2 viewports × 4 acties | 32/32 groen | 16 px | 53 | 25.122 | 19/19 | 9 / 17 → 0 / 0 |
| precise medium | L7/L12/L30/L100/L120 × 2 viewports × 4 acties | 40/40 groen | 16 px | 54 | 24.442 | 20/20 | 11 / 18 → 0 / 0 |

PostFX heeft 17 coarse union- en twee safe-bounds-dots, tien offscreen-indicators en max. 0,8655 px dot-centroiddelta. Precise heeft **18 `mesh-hull:*`- en twee safe-bounds-dots**, geen geselecteerde coarse fallback, veertien offscreen-indicators, één repair change en max. 0,8381859 px dot-centroiddelta. Geen van beide is een all-level claim.

Data: [`label-leader-final-postfx.json`](label-leader-final-postfx.json) en [`label-leader-precise-targeted.json`](label-leader-precise-targeted.json).

## 5. Voor/na-regressies en echte PNG-pixeldiffs

De capture-arm **independent** zet optimization passes, global repair en alternate anchors uit; **after** gebruikt de volledige route. Alleen de proof-HUD is voor beeldhelderheid verborgen, nooit game-labels of leaders. Pixel-diffs zijn decoded RGBA-vergelijkingen met Pillow/NumPy; een gewijzigde pixel betekent dat minstens één R/G/B/A-kanaal verschilt. Het is geen perceptuele of occlusion-fractie.

### 5.1 Vaste L7/L30 phone-regressies

| Level | Arm | Digit min | Strict unresolved | Obstacle overlap max | Totaal / label calls | Gewijzigde pixels t.o.v. after |
|---|---|---:|---:|---:|---:|---:|
| L7 / 390×844 | legacy sprites | 15 px | 7 | 37,7973% | 46 / 7 | 146.718 / 329.160 |
| L7 / 390×844 | **after** | **17 px** | **0** | **0%** | **40 / 1** | — |
| L30 / 390×844 | legacy sprites | 16 px | 5 | 41,7186% | 51 / 5 | 112.565 / 329.160 |
| L30 / 390×844 | **after** | **17 px** | **0** | **0%** | **47 / 1** | — |

Voor beide levels is **independent → after pixel-identiek (0 gewijzigde pixels)**: er was in deze default phone-views geen extra leaderprobleem. De verbetering ten opzichte van sprites zit in labelplacement en atlasrendering, niet in een verzonnen leader-reparatie.

Beelden: [L7 sprites](label-leader-l7-390-sprites.png) · [L7 independent](label-leader-l7-390-independent.png) · [L7 after](label-leader-l7-390-after.png) · [L30 sprites](label-leader-l30-390-sprites.png) · [L30 independent](label-leader-l30-390-independent.png) · [L30 after](label-leader-l30-390-after.png).

### 5.2 Leader-specifieke voor/na-cases

Alle onderstaande after-frames hebben 17 px minimale digits, strict AABB 0 en één label-call.

| Case | Conflict voor → na | Alternate anchors / dots voor → na | Calls | Gewijzigde pixels |
|---|---|---|---:|---:|
| L7 desktop | terminal 2→0; cross-fort 2→0 | 0/0 → 2/2 | 40 | 1.156 |
| L12 desktop | terminal 3→0; cross-fort 3→0 | 0/0 → 3/3 | 46 | 1.426 |
| L120 desktop | terminal 2→0; cross-fort 2→0 | 0/0 → 2/2 | 49 | 887 |
| L12 phone pan | leader→leader 4→0 | 0/0 → 0/0 | 44 | 2.587 |
| L100 phone pan | leader→leader 2→0 | 0/0 → 0/0 | 54 | 767 |
| L12 phone zoom-orbit | al 0→0 | 2/2 → 2/2 | 45 | **0; pixel-identiek** |

De L100-after behoudt zijn ene offscreen-indicator. De desktop-diffs blijven lokaal rond de leader/dot-regio’s; de phone-pan-diffs tonen echte omroutes in plaats van verdwenen labels.

Beelden: [L7 voor](label-leader-l7-desktop-independent.png) / [na](label-leader-l7-desktop-after.png) · [L12 voor](label-leader-l12-desktop-independent.png) / [na](label-leader-l12-desktop-after.png) · [L120 voor](label-leader-l120-desktop-independent.png) / [na](label-leader-l120-desktop-after.png) · [L12 pan voor](label-leader-l12-390-pan-independent.png) / [na](label-leader-l12-390-pan-after.png) · [L100 pan voor](label-leader-l100-390-pan-independent.png) / [na](label-leader-l100-390-pan-after.png).

Alle capture-metrics en hashes: [`label-leader-screenshots.json`](label-leader-screenshots.json). Alle 15 paarsgewijze decoded-pixeldiffs: [`label-leader-pixel-diffs.json`](label-leader-pixel-diffs.json).

## 6. Precise anchors: gemeten verbetering en nog open integratie

De standaard union-edge is conflictvrij in de final matrix, maar een union-rand ligt niet noodzakelijk op zichtbare mesh-geometrie. Dat is zowel numeriek als visueel gecontroleerd.

- Alle **7/7** bemonsterde standaarddots in L7/L12/L120 liggen buiten de combined component-hull. De afstand tot de dichtstbijzijnde component-rand is **9,1608–48,3122 CSS px**.
- Alle **7/7** precieze dots liggen op hun eigen component-hull (max. afstand **1,14×10⁻¹³ px**) en binnen de combined silhouette.
- Voorbeelden: L120 `e3` verplaatst de anchor **47,3742 → 28,9184 px** en vermindert de component-afstand **31,0876 → ~0 px**; L120 `n2` vermindert die afstand **9,1608 → 0 px**; L12 `r4` verplaatst **16,0016 → 1,7590 px** op een pole-edge.

| Case | Standaard anchor-afstand → precise | Standaard dichtstbijzijnde component → precise |
|---|---:|---:|
| L120 `e3` | 47,3742 → 28,9184 px | 31,0876 → ~0 px |
| L120 `n2` | 33,4408 → 31,1108 px | 9,1608 → 0 px |
| L12 `r4` | 16,0016 → 1,7590 px | 17,1011 → 0 px |

De visuele review van alle **18 standaard- + 10 precise definitieve PNG’s** bevestigt dat standaarddots soms ambigu op lege grond of nabij decoratie overkomen, terwijl de precieze desktopdots zichtbaar op fortcomponenten terechtkomen. De precieze desktop-diffs zijn lokaal: L7 1.292, L12 1.528 en L120 1.022 gewijzigde pixels. De L12/L100 phone-panframes zijn standard versus precise pixel-identiek omdat die frames geen alternate anchor gebruiken.

Beelden: [L7 standard](label-leader-l7-desktop-standard.png) / [precise](label-leader-l7-desktop-precise.png) · [L12 standard](label-leader-l12-desktop-standard.png) / [precise](label-leader-l12-desktop-precise.png) · [L120 standard](label-leader-l120-desktop-standard.png) / [precise](label-leader-l120-desktop-precise.png). Metrics: [`label-precise-screenshots.json`](label-precise-screenshots.json) en [`label-precise-mesh-validation.json`](label-precise-mesh-validation.json).

### Proof-only timing — geen FPS-claim

Over de 40 gerichte precieze frames: max. **0,9 ms** voor de laatste sync per frame, max. **24 ms** voor een eerste/cumulatieve max-sync, max. cumulatief gemiddelde **3,3579 ms** inclusief eerste hull-build, max. **510 kandidaten**, en max. **1,8 ms** voor één geometry-hull. Dit zijn CPU-timings in HeadlessChrome, geen frame-rate-, GC- of fysieke mobiele meting.

**Aanbeveling voor de FortBatch-owner:** integreer de compileerbare component-hull-provider uit [`label-precise-handoff.md`](label-precise-handoff.md), met behoud van de strict union-obstakels en alle bestaande habitat/clearance/hit-test/disposal-API. De provider is nu alleen in `tools/label-proof.js` actief bij `preciseAnchors: true`; hij is **niet actief in productie**. Een convex hull is conservatief voor concave meshes en blijft geen per-pixel-occlusionbewijs.

## 7. Tests

Gericht opnieuw gedraaid:

```bash
node --test tests/label-batch.test.js tests/fort-habitats.test.js \
  tests/camera-fit.test.js tests/biome-geometry.test.js \
  tests/biome-integration.test.js tests/biome-variants.test.js
# tests 97, pass 97, fail 0
```

Daarin zitten **36/36 label-batch-tests**, inclusief crossing-kosten, forward/reverse, terminale alternatieve anchors met zichtbare dot en behouden origineel doel, kandidaatcap/confidence/deduplicatie, cache-invalidatie, safe bounds en de exacte L100-regressie. De unitfixture toont repair 0 → één kruising en repair 4 → nul met een echte langere deterministische omweg.

Volledig opnieuw gedraaid: `npm test` → **353 tests, 345 pass, 8 fail**. De failures zijn exact:

- `tests/level-cli.test.js:40`, `:52`, `:88`, `:135`;
- `tests/level-runner.test.js:393`;
- `tests/verify-levels.test.js:45`, `:54`, `:86`.

Deze level-CLI/runner/verify-bestanden vallen buiten de afgesproken scope en zijn niet gewijzigd. De volledige suite is daarom expliciet **niet groen**.

## 8. Reduced motion, kleur en i18n — feit versus validatie

- **Owner-codering niet alleen via kleur:** vijf silhouetten en iconen zijn een source- en unit-testfeit. Er is geen kleurblindsimulatie of gebruikerstest uitgevoerd.
- **Reduced motion:** er is geen nieuwe autonome leader-tween toegevoegd; leaders volgen de camera en de bestaande reduced-motion-route is ongemoeid gelaten. Vestibulaire gebruikerstests zijn niet gedaan.
- **NL/FR/DE/EN:** cijfers en de default cap `MAX` zijn taal-onafhankelijk. Er is geen afzonderlijke browser-pixelrun per locale gedaan.

## 9. Open punten en expliciete aanbevelingen

1. **Standaarddots zijn niet mesh-exact.** De gemeten nulconflicten gelden voor de gedefinieerde strict AABB/leader-metrics, niet voor per-pixel mesh-occlusion. Integreer de precieze handoff en meet daarna opnieuw.
2. **Precise is proof-only.** Er is nog geen productie-FortBatch-integratie, geen all-level precise-sweep en geen mobiele timing/GC-meting.
3. **Extreme pan/zoom-out blijft visueel dicht.** De definitieve phone-captures tonen nog steeds bundels lange leaders, ondanks nul gemeten proper crossings. Dit is een resterende UX-observatie, geen verborgen metric. Een toekomstig ontwerp mag labels niet stilletjes verbergen; kies een expliciet zichtbaar alternatief en beoordeel het met kinderen.
4. **De geometrie blijft conservatief.** Union-AABB’s en convex component-hulls zijn geen per-pixel silhouette- of occlusionbewijs. Own-fort-contacten blijven aparte diagnostiek.
5. **De coverage is exact begrensd.** PostFX is alleen 32 gerichte frames; precise alleen 40. Willekeurige niet-gesweepte camera-inspectie wordt niet universeel groen verklaard.
6. **Geen fysieke mobiele of kindertest.** Mobiele FPS, accuduur, touch-leesbaarheid, kleurblindheid, locale-pixels en kindvriendelijkheid zijn niet gemeten.
7. **Acht buiten-scope testfailures blijven.** Zie §7.
8. **Externe FortBatch-diff:** nu comment-only; elke functionele wijziging van de owner vereist een nieuwe immutable build en getroffen hermeting.

## 10. Bestanden en reproductie

Kernbestanden:

- `src/game/LabelBatch.js` — placement, visibility-routing, alternate anchors, repair, cache en atlasrendering.
- `tests/label-batch.test.js` — 36 gerichte tests.
- `tools/label-proof.js` — onafhankelijke leader/AABB/crossing/terminal/viewport-diagnostiek, digit- en dot-readback, precise proof-provider.
- `tools/label-proof.build.mjs`, `.verify.mjs`, `.matrix.mjs`, `.capture.mjs` — immutable build, verificatie, chunked matrix en captures.
- `docs/reference/label-leader-summary.json` — compacte machine-readable eindstand met per-viewport/actie-uitsplitsing.
- `docs/reference/label-leader-source-comparison.json` en `label-leader-pixel-diffs.json` — actuele sourcediff en decoded PNG-diffs.
- `docs/reference/label-precise-handoff.md` — exacte FortBatch-integratie-API voor de owner.

Reproduceer met een **nieuwe** outputdirectory en gebruik de daarbij behorende nieuwe manifest-hash; meng nooit een rebuild met de v8-evidence:

```bash
LABEL_PROOF_OUT=/tmp/pip-label-leader-repro node tools/label-proof.build.mjs
node tools/label-proof.verify.mjs /tmp/pip-label-leader-repro
python3 -m http.server 8131 --bind 127.0.0.1 --directory /tmp/pip-label-leader-repro

# Nadat de proof in een eigen agent-browser-sessie is geopend:
AGENT_BROWSER_SESSION=<eigen-sessie> \
LABEL_PROOF_URL=http://127.0.0.1:8131/tools/label-proof.html \
LABEL_PROOF_MANIFEST=<hash-van-deze-build> \
LABEL_PROOF_TIERS=medium \
LABEL_PROOF_OUT=docs/reference/label-leader-repro-medium.json \
node tools/label-proof.matrix.mjs
```

Geen commit is gemaakt.
