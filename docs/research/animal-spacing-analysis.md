# Animal convoy spacing — full-scale clearance, layout and rule trade-offs

**Datum:** 2026-12-20  
**Status:** read-only measurement and design. **Geen engine-, level-, road-, balance- of productie-wijziging doorgevoerd. Geen commit.**

## 1. Aanleiding en antwoord in het kort

De melding “als de afstand kort is tussen hutjes zitten ze heel dicht op elkaar” is geen animatie-smoothingprobleem. De metingen tonen een fundamenteel conflict tussen:

- de huidige regel `GROUP_SPEED = 0.4` link-fraction/s en `STREAM_INTERVAL = 1 s`;
- de clearance-getrimde rendered segmentlengte;
- de geregistreerde swept animation envelope per species;
- fort-habitats, derde forten, world bounds en de gewenste visibility floor.

**Aanbeveling:**

1. **Wijzig de laterale convoy-formatie niet.** Alle geteste amplitudes laten elke problematische run bestaan en introduceren extra shrink/below-floor samples.
2. **Aanvaard de huidige trim/scale-fallback niet als oplossing.** De baseline heeft al below-`VISIBILITY_FLOOR` samples; verder verkleinen, verbergen of de floor verzwakken is expliciet uitgesloten.
3. **Prioriteer een truthful geometry/layout-pass voor korte links.** Geselecteerde korte links hebben geen full-scale center-point voor de unie van alle vijf soorten; routing alleen kan daar niet starten. Endpoint/layout-wijzigingen zijn daarom onvermijdelijk als de huidige convoy-regel en full-scale zichtbaarheid behouden moeten blijven.
4. **Beoordeel medium-link road detours alleen als ontwerpkandidaat.** Alle 48 geselecteerde medium-links hebben een bounded candidate, maar alle 48 zijn lengte-padding detours met mediaan **3,4935×** de directe zichtbare endpoint-afstand. Dat is geen kant-en-klare weg.
5. **Wijzig speed/spawn/balance-regels alleen na expliciete parent-autorisatie.** In de slechtste gevallen levert “zero overlap” alleen op doordat er geen convoy meer is. Dat is een product/balance-keuze, geen gratis visuele fix.

Er is geen rendering-only fix gevonden die tegelijk full scale, visibility floor, waarheid over positie/arrival en de huidige simulatieregels behoudt.

## 2. Datasets, hashes en eerdere correcties

| Dataset | Dataset hash | Envelope hash | Bands hash |
|---|---|---|---|
| Dynamic + statische formatie + balance-alternatieven | `396f3d65` | `db460d69` | `db710ad3` |
| Full-scale/layout/routing, method 4 | `40358a33` | `db460d69` | `db710ad3` |

De full-scale dataset is een andere methodiek en heeft daarom terecht een eigen hash. Absoluute aantallen nooit zonder deze labels vergelijken. Manifest en raw SHA-256: `docs/reference/animal-spacing-evidence-manifest.json`.

**Eerdere routingresultaten zijn ingetrokken als bewijs.** De oude runs `a4dfc1f4`, `d8228c06` en `1bca48ca` hadden achtereenvolgens deze meetproblemen:

- route-eindpunten op de basis-klaringsgrens terwijl edges een extra marge eisten;
- alleen de kortste route werd op benodigde lengte beoordeeld;
- geen harde world-bounds-constraint (acht all-species kandidaten in v3 lagen buiten de world);
- per-soort geoptimaliseerde paden werden ten onrechte als exhaustieve all-species zoektocht gelezen;
- “full-scale sufficient” gebruikte aanvankelijk 11 scale-samples in plaats van exacte intervalbevatting.

De huidige tool gebruikt dezelfde inflated margin voor endpoints en edges, exacte clear-intervals, een aparte production-sampled metric, de unie van alle species-obstakels, world bounds en een expliciet begrensde one/two-waypoint length search. Ook dan geldt: **geen kandidaat bij eindige sampling is geen impossibility proof**.

Bestanden:

- `docs/reference/animal-spacing-fullscale-layout.json` — 22.660 records gecompacteerd tot 1,4 MB, inclusief alle uitzonderingen en 144 all-species routing-pogingen.
- `docs/reference/animal-spacing-metrics.json` — dynamic/statische data gecompacteerd tot 1,0 MB.
- `docs/reference/animal-spacing-balance-alternatives.json` — representatieve her-simulaties.
- Tools: `tools/spacing-fullscale-layout.mjs`, `tools/spacing-metrics.mjs`, `tools/spacing-balance-alternatives.mjs`, `tools/spacing-evidence-compact.mjs`.

## 3. Metodiek en betekenis van de metrics

### 3.1 Benodigde full-scale segmentlengte

Voor twee dezelfde species-envelopes met maximale registered radius `r` is de benodigde hart-op-hart-afstand conservatief `2r`. Bij de nominale huidige regel is de progress-afstand tussen opeenvolgende groups:

`GROUP_SPEED × STREAM_INTERVAL = 0.4 × 1 = 0.4`.

Daarom is het benodigde rendered segment:

`requiredSegment = 2r / 0.4 = 5r`.

Voor drie gelijktijdige cadetten is de center-span twee gaps (`4r`); bij `segment >= 5r` is ook `0.8 × segment >= 4r` automatisch voldaan. De tool rapporteert beide toch afzonderlijk.

| Species | Registered radius `r` (wu) | Adjacent center gap `2r` | Required segment `5r` (wu) |
|---|---:|---:|---:|
| squirrel | 0.52875 | 1.05750 | 2.64376 |
| hedgehog | 0.44352 | 0.88705 | 2.21762 |
| fox | 0.62488 | 1.24976 | 3.12441 |
| rabbit | 0.37721 | 0.75441 | 1.88603 |
| owl | 0.55239 | 1.10478 | 2.76195 |

Dit is een **conservative swept-envelope requirement**, geen claim dat zichtbare triangles daadwerkelijk intersecteren. De dynamic pair-checks bekijken bovendien alleen paren binnen één directed link/species-stream; ze zijn geen exhaustieve cross-link/cross-species verkeerssimulatie.

### 3.2 Geometrisch versus production-sampled

De full-scale tool rapporteert bewust twee verschillende uitslagen:

- **Geometric sufficient:** exacte bevatting van het productie-segment in de clear intervals plus voldoende lengte.
- **Production-sampled sufficient:** daarnaast `clearanceAt >= 0.999` op alle 11 samples.

Op een exact berekende klaringsgrens kan floating-point/scanning productie 0,98 teruggeven in plaats van 1,0. Die verschillen worden niet weggemoffeld en niet als hetzelfde resultaat gepresenteerd. Een uiteindelijk layout-ontwerp moet zowel de canonieke clearance-sweep als echte productie-poses opnieuw doorlopen.

### 3.3 Normal en reduced motion

Alle **720 normal/reduced-paren zijn identiek**, omdat beide labels dezelfde productie-poses en dezelfde geregistreerde normal+reduced **superset envelope** gebruiken. Er zijn dus 1.440 labels maar **720 unieke scenario's**, en **0 onafhankelijke reduced-motion-simulaties met een kleinere envelope**. De `uniqueScenario*`-velden tellen elk paar één keer. Dit is conservatieve coverage, geen onafhankelijk reduced-motion-bewijs.

## 4. Dynamic baseline — korte, medium en lange links

Selectie per aspect: shortest 12 + middle 12 + longest 12 undirected links, beide richtingen, vijf species, 180 frames op 1/60. Onderstaande tellingen gebruiken de 720 unieke scenario's.

| Bucket | Unieke runs | Runs met potential envelope overlap | Overlap pair-frames | Mean segment (wu) | Mean opeenvolgende hart-afstand (wu) | Coexisting-pair interval-schatting mediaan / max (s) |
|---|---:|---:|---:|---:|---:|---:|
| short | 240 | **240** | 28.800 | 0.067897 | 0.027159 | 20.369 / 55.239 |
| medium | 240 | **238** | 28.560 | 1.431343 | 0.572537 | 1.779 / 3.685 |
| long | 240 | **0** | 0 | 7.702059 | 3.080824 | 0.332 / 0.458 |

Totaal baseline: **478/720 unieke runs** met potential overlap en 57.360 overlap pair-frames. Op de oude dubbele labels is dat 956/1.440 en 114.720 frames; beide tellingen zijn in JSON bewaard, maar alleen de unieke telling is interpretatie-leidend.

De interval-schatting betekent: **een coexisting adjacent pair scheiden op de gemeten poses**. Het is geen minimale zero-overlap-regel. Als de schatting boven de reistijd van 2,5 s uitkomt, kan een no-convoy-drempel lager zijn; de balance-tool re-simuleert dat expliciet.

### Bestaande fallback is al below floor

Over alle 1.440 labels:

- 473.760 pose-samples, **0 hidden poses**;
- **838 below-`VISIBILITY_FLOOR` samples** (419 uniek over 720 scenario's);
- minimum baseline scale **0,04**, terwijl `VISIBILITY_FLOOR = 0.05` en de hide-drempel 0,02 is.

Uniek: 236.880 pose-samples, 0 hidden, 419 below floor. De statische sweep heeft eveneens 0 hidden op 249.260 baseline-samples; de full-scale records hebben 0 midpoint-hidden op 22.660 records (alleen progress 0,5). **Zero hidden verwijdert de below-floor-samples niet.** Deze bestaande fallback is gemeten, maar niet geaccepteerd als oplossingsrichting.

### Worst case: L103 mobile `q→e1`, owl

- link length: **2,7274 wu**;
- owl required segment: **2,76195 wu**;
- longest owl full-scale clear interval: **0,02949 wu**;
- huidige rendered segment: **0,05 wu**;
- exact full-scale fraction van dat segment: **0,5899**;
- production scale-grid: min **0,90**, full-scale fraction **0,4545**;
- deficit: **2,73246 wu**;
- dynamic min gap ratio: **0.018103**;
- max conservative overlap depth: **1.084782 wu**;
- all-species union: longest clear **0**, required **3,12441 wu**, geen route-endpoints bij de vereiste route-marge.

De lokale endpoint-separatie-schatting is 2,73246 wu en valt binnen [0,1], maar is **geen goedgekeurde coördinaatpatch**: alle incident links en andere habitats moeten opnieuw worden gesweept.

## 5. Full-scale haalbaarheid over alle levels

Elke cel hieronder heeft 2.266 directed link-species records per aspect/species. “Geometry feasible” betekent dat ergens een full-scale clear interval de huidige convoy zou kunnen dragen; het zegt niet dat het huidige segment dat al doet.

| Aspect / species | Geometry feasible | Huidig segment geometrisch sufficient | Huidig segment production-sampled sufficient | Mediaan langste clear / required (wu) |
|---|---:|---:|---:|---:|
| desktop squirrel | 366/2266 (16,152%) | 152 (6,708%) | 60 (2,648%) | 1,22490 / 2,64376 |
| desktop hedgehog | 760/2266 (33,539%) | 464 (20,477%) | 242 (10,680%) | 1,55823 / 2,21762 |
| desktop fox | 246/2266 (10,856%) | 86 (3,795%) | 36 (1,589%) | 1,03264 / 3,12441 |
| desktop rabbit | 718/2266 (31,686%) | 324 (14,298%) | 124 (5,472%) | 1,23298 / 1,88603 |
| desktop owl | 330/2266 (14,563%) | 144 (6,355%) | 60 (2,648%) | 1,22278 / 2,76195 |
| mobile squirrel | 544/2266 (24,007%) | 352 (15,534%) | 244 (10,768%) | 1,59688 / 2,64376 |
| mobile hedgehog | 922/2266 (40,688%) | 638 (28,155%) | 428 (18,888%) | 1,89823 / 2,21762 |
| mobile fox | 352/2266 (15,534%) | 214 (9,444%) | 158 (6,973%) | 1,48537 / 3,12441 |
| mobile rabbit | 868/2266 (38,305%) | 460 (20,300%) | 304 (13,416%) | 1,58595 / 1,88603 |
| mobile owl | 496/2266 (21,889%) | 330 (14,563%) | 252 (11,121%) | 1,56510 / 2,76195 |

Over alle 4.532 directed links:

- **494** hebben voor minstens één species geen full-scale center-point;
- **110 directed links in 38 levels** hebben voor **alle vijf species** geen full-scale center-point.

De volledige lijst van die 110 links, met alle vijf species-records, staat in `animal-spacing-fullscale-layout.json → noCenterPointLinks`. Level-ID's: 1, 4, 11, 12, 16, 17, 20, 29, 35, 40, 42, 43, 48, 52, 53, 54, 55, 57, 61, 67, 68, 70, 71, 73, 77, 79, 81, 83, 84, 85, 87, 101, 105, 110, 111, 112, 115, 118.

Er zijn 15.138 lokale endpoint-separatie-schattingsrecords: 13.634 binnen en **1.504 buiten** de genormaliseerde [0,1]-world. Dat zijn uitsluitend lokale schattingen, geen toepasbare patches. Bijvoorbeeld L108 desktop `q→e3` fox heeft een kandidaat met `from.x = 1.001268`, dus buiten de world.

## 6. Routing: wat is gevonden en wat betekent dat?

De aparte all-species router gebruikt de exact concentrische unie van alle vijf soorten-obstakels, de strengste required segment (`3,12441 wu` voor fox), `ROUTE_MARGIN = 0.05`, 12/24 hoeken en harde world bounds. Elk gevonden pad wordt daarna voor elke species opnieuw getest.

| Selectie | Direct full-scale geometry feasible | Binnen-bounds kandidaat gevonden | Aard van de kandidaat |
|---|---:|---:|---|
| 48 short directed links | 0 | **0** | Alle 48: no full-scale center-point; routing kan niet starten. |
| 48 medium directed links | 0 | **48** | Alle 48: bounded-length detour; mediaan ratio **3,4935×**; alle 48 waren direct infeasible. |
| 48 long directed links | 44 | **48** | 44 full-scale-length-sufficient + 4 third-fort routes; 24 ratio ≤1 en 24 detour; mediaan ratio 1. |

Totaal: 96 gevonden kandidaten, alle 96 length-sufficient en verified all-species safe met de route-marge; 52 daarvan waren direct infeasible. Van de 96 hebben 24 ratio ≤1 en 72 een detour. **Dit is geen integratie-bewijs.** Shared roads, andere links, simultane cross-link traffic, road meshes, overlays en echte productie-mapping moeten nog volledig worden gesweept. De bounded search sluit langere routes of routes met meer waypoints niet uit.

### Gerichte voorbeelden

- **L107 mobile `n1→n5` squirrel:** link 4,508; required 2,64376; longest clear 1,56379; huidig segment 1,485998; deficit 1,07997. Het segment is geometrisch contained, maar production scale-grid min is 0,98 op de grens. De all-species bounded candidate is 4,114737 wu lang (ratio 3,0790) en veilig voor alle vijf soorten, maar is een ontwerpkandidaat, geen natuurlijke weg.
- **L108 desktop `q→e3` fox:** link 4,16; required 3,12441; longest clear 1,01145; huidig segment 0,847836; deficit 2,11296. De all-species bounded candidate is 3,758945 wu (ratio 4,1251). De lokale endpoint-kandidaat ligt buiten [0,1].
- **L103 mobile `q→e1` owl:** zoals §4; geen all-species center-point en geen route-endpoints bij de vereiste marge.

## 7. Laterale formatie — gemeten en afgewezen

Kandidaat: stabiele per-group lane in `{-1,0,+1}`, laterale offset `lane × A × sin(π progress)` loodrecht op de route. Progress en arrival blijven exact gelijk; identity komt niet uit slot/groupIndex. De offset is numeriek nul op beide eindpunten (`max abs ≈ 9,18e-17`).

### Dynamic resultaat over 720 unieke scenario's

| Amplitude `A` | Runs met overlap | Overlap pair-frames | Extra shrink-samples | Below-floor samples |
|---:|---:|---:|---:|---:|
| 0 (baseline) | 478 | 57.360 | 0 | 419 |
| 0,35 | 478 | 49.970 | 2.666 | 540 |
| 0,55 | 478 | 43.197 | 3.112 | 1.015 |
| 0,75 | 478 | 36.032 | 3.398 | 1.592 |
| 0,95 | 478 | 28.223 | 3.984 | 1.999 |

Elke amplitude laat **alle 478 problematische runs** bestaan. De frames nemen af, maar er ontstaat extra shrink en below-floor fallback. Dat is geen veilige fix.

Voor `A = 0,75` per bucket:

- short: nog steeds 240/240 runs met overlap; 14.026 frames, 181 extra-shrink en 127 below-floor samples;
- medium: nog steeds 238/240; 22.006 frames, geen extra shrink/below floor in deze sample;
- long: nog steeds 0 overlap-runs, maar **3.217 extra-shrink en 1.465 below-floor samples**.

### Statische all-level sweep `A = 0,75`

- 401.671/407.880 shifted samples veilig zonder shrink: **98,478%**;
- toch **6.209 extra-shrink** en **1.058 below-floor** samples;
- **88 levels en 505 links** geraakt;
- minimale verticale road/furniture-marge **+0,0044 wu**;
- eindpunt-offset numeriek nul.

Het hoge veilige percentage is dus geen globale veiligheid. De onveilige minderheid is wijdverspreid en de dynamic convoy-overlap blijft. **Conclusie: geen globale formatie implementeren.**

## 8. Balance-alternatieven — alleen trade-offmeting

De tool re-simuleert group spawn/advance/sort/arrival-removal met echte `CadetBatch`-poses. Ze simuleert **geen** troepenvoorraad, regrowth, combat of capture. Spawn/arrival-rates zijn daarom stream-throughput upper bounds, geen balance-uitkomst. `worldSpeed` is nominaal `V` in `progressRate = V/linkLength`; de echte rendered trimmed-segment speed is `V × segmentLength/linkLength`. Een naïeve implementatie zou simulatie viewport-afhankelijk maken.

Alle drie normal/reduced-case-paren zijn identiek; ook hier is geen onafhankelijke reduced-motion-simulatie.

### L107 mobile `n1→n5` squirrel — medium-typical

Baseline: 950/1.240 pair-samples met overlap, 660/720 frames, max 3 groups, min gap 0,5621, max depth 0,4631. Formatie 0,75: 731 overlaps, 567 frames, nog steeds max 3 groups; progress/arrival-hash exact gelijk.

| Optie | Overlap | Pair-samples / max groups | Reistijd | Throughput Upper bound | Trade-off |
|---|---:|---:|---:|---:|---|
| spawn interval 1,779 s | 0 | 252 / 2 | 2,5 s | 35/min vs 60/min baseline | Convoy blijft, maar circa 42% minder dispatch-upper-bound. |
| spawn rule 2,04585 s (15% headroom) | 0 | 130 / 2 | 2,5 s | 30/min | Circa 50% minder; min gap 1,1523. |
| world speed 3,208 wu/s | **264 strict overlaps** | 264 / 2 | 1,4052 s | 60/min | Max depth nog 0,00003391 wu; niet als zero-claim afronden. |
| world speed 3,6892 wu/s | 0 | 143 / 2 | 1,2219 s | 60/min | 2,045× huidige nominale 1,8032 wu/s; snellere arrival/balance-impact. |
| interval 2,49 of 2,50 s | 0 | **0 / 1** | 2,5 s | 25/min | Geen convoy meer; 2,49 is een testwaarde, geen gemeten exacte grens. |
| world speed 4,508 wu/s | 0 | **0 / 1** | 1,0 s | 60/min | Geen convoy meer. |

### L108 desktop `q→e3` fox — medium-worst

Baseline: 1.240/1.240 pair-samples met overlap, 660/720 frames, max 3 groups, min gap 0,2714, max depth 0,9106. Formatie 0,75: nog 1.201 overlaps en 621 frames.

- Spawn interval 3,685 s geeft zero overlap met **0 pair-samples en max 1 group**; het interval overschrijdt de reistijd van 2,5 s. Throughput upper bound 20/min versus 60/min.
- World speed 6,132 wu/s geeft zero overlap eveneens met **0 pair-samples en max 1 group**; reistijd 0,6784 s. Dat is 3,685× de huidige nominale 1,664 wu/s.
- De 15%-regels cappen op 2,5 s respectievelijk 4,16 wu/s (1 s reistijd), opnieuw zonder convoy.

**Zero overlap betekent hier geen readable convoy; de convoy is verdwenen.**

### L103 mobile `q→e1` owl — short-extreme

Baseline: 1.240/1.240 overlaps, 660/720 frames, max 3 groups, min gap 0,0181, max depth 1,0848. Formatie 0,75: nog 1.108 overlaps, max depth 1,0794.

- Spawn interval **2 s** heeft nog 140/140 overlap pair-samples en 140 overlap-frames, max depth 1,0313.
- De coexisting-pair-schatting is **55,239 s** respectievelijk **60,263 wu/s**. Beide geven alleen zero overlap met **0 pair-samples en max 1 group**.
- 4 s of 8 s spawn interval geeft eveneens geen convoy; 2,5 s of world speed 2,7274 wu/s (1 s reistijd) evenzo.

Dit is een fundamenteel geometrie/regel-conflict, geen formatieprobleem.

## 9. Aanbevolen oplossingsrichting en vereiste autorisatie

### Voorkeur als simultaneous convoys behouden moeten blijven

**Een truthful geometry/layout-pass**, in deze volgorde:

1. **Short links eerst.** Gebruik de volledige `noCenterPointLinks`-lijst en per-species required segments. Endpoint/layout-wijzigingen zijn hier onvermijdelijk als full scale en de huidige regels behouden blijven. Routing alleen heeft geen veilig start-/einddomein.
2. **Medium links daarna.** Beoordeel of een natuurlijke road detour binnen world bounds, shared roads en derde habitats past. De huidige 48 bounded candidates zijn alleen bewijs dat een geometrische kandidaat bestaat, niet dat die visueel of simulatie-technisch eerlijk is.
3. **Long links en third-fort routes verifiëren.** 44 long links zijn direct full-scale feasible; vier hebben third-fort-routing nodig. Productie-sampled en canonieke clearance blijven verplicht.
4. **Behoud graph/topologie en identiteit.** Tower-ID's, link-ID's, directed/undirected graph en simulatie-data moeten ongewijzigd blijven. Coördinaatwijzingen mogen geen stille level- of balance-wijziging worden.
5. **Geen shrink-to-fit.** Geen scale-to-zero, verborgen cadetten, zwakkere clearance/visibility floor of formatie die extra shrink nodig heeft.

### Als level-coördinaten niet mogen veranderen

**Stop en vraag expliciete parent-autorisatie voor een regelkeuze.** De gemeten alternatieven zijn:

- wereld-eenheid reissnelheid met volledige rebalance en een viewport-onafhankelijk ontwerp;
- link-afhankelijke spawn-intervallen met throughput/arrival-gevolgen;
- een andere expliciete productregel.

De huidige metingen tonen dat deze opties op L108/L103 vooral werken door de convoy te elimineren. Dat moet een bewuste productchoice zijn, geen stille animatiefix.

### Verplichte runs vóór enige integratie

Voor **layout of routing**:

- volledige layout- en oracle-runs vóór/na, met graph/tower/link-identiteit en simulatie-pariteit;
- `npm test`, `npm run verify`, `npm run oracle` en de canonieke cadet-clearance-sweep;
- dynamic/statistische spacing + full-scale routing opnieuw met nieuwe dataset-hashes;
- een **nieuwe simultane multi-link/cross-species traffic-sweep**, want de huidige pair-metingen zijn niet exhaustief;
- PathBatch/BoardScene-ownerreview voor shared roads, road meshes, overlays en eerlijke progress→path-mapping;
- echte Chromium/GPU op desktop 1280×800 en echte CDP CSS 390×844, alle species, normal en reduced, met screenshots, zichtbare pixels/dieren, `renderer.info`, `glError` en mobiele draw-call/triangle-budgetten.

Voor **regelwijzigingen** bovendien:

- volledige balance/oracle-matrix en expliciete parent-autorisatie;
- inventory/regrowth/combat/capture-simulatie; de huidige tool dekt die niet;
- bewijs dat world-speed niet per ongeluk desktop/mobile simulatie verschilt;
- throughput-, reistijd- en arrival-order-analyse.

## 10. Relatie met vibratie en fox-anatomie

De convoy-state- en 120 Hz-vibratiefixes zijn afzonderlijk afgerond in `docs/research/animal-vibration-fix.md`; ze lossen dit spacing-probleem niet op. Overlappende convoy-lichamen kunnen poten extra occluden, maar connected components bewijzen geen exact anatomisch zichtbaarheidsaantal. De vos heeft vier poten; spacing- en camera-leesbaarheid moeten samen in live BoardScene worden beoordeeld zonder een vijfde poot toe te voegen of de soort te veranderen.

**Geen engine, `GROUP_SPEED`, `STREAM_INTERVAL`, leveldata, graph, PathBatch, FortBatch, BoardScene of balance-regel gewijzigd. Geen commit.**
