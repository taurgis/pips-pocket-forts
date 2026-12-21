# Requirements-traceability — Pip's Pocket Forts

**Audit:** onafhankelijke, read-only requirements-traceerbaarheidsaudit · **Datum:** 2026-12-20 (UTC) · **Auditor:** onafhankelijke agent-sessie (geen code, tests, config of bestaande docs gewijzigd; geen commit)

**Methode.** Elk requirement is getest tegen de *werkelijke* runtime-code (`src/`), leveldata (`src/levels*.js`), tests (`tests/`), tools (`tools/`) en bewijsdocumenten (`docs/`). Een designdocument alleen telt nooit als implementatie. Er is een verse run gedraaid van `node tools/verify-levels.mjs --json` (volledige campaign-oracle, 120 levels × 6 profielen, live-parity dt=1/60) en van `npm test` (287/287 groen).

**Bewijsklassen** (strikt gescheiden in de matrix):
- **[CODE]** implementatie aanwezig in runtime-code
- **[TEST]** geautomatiseerde test aanwezig en groen
- **[BROWSER]** browser-bewijs (screenshots/metrics/smoke) in `docs/reference` of `docs/research`
- **[HUMAN]** menselijke validatie (playtest met kinderen/ouders) — nergens in de repo aanwezig

---

## Samenvattend oordeel

**Nee — de game voldoet op dit moment niet aan het totale gebruikersverzoek.** De technische fundering is sterk en ongewoon eerlijk gedocumenteerd (evidence boundaries, proxy-waarschuwingen, bug-autopsies), maar er zijn twee harde blokkades:

1. **De eigen campaign-oracle faalt** (`tools/verify-levels.mjs` exit 1): level 21 is door **geen enkel** profiel winbaar, en de "foolproof" kinder-gates op levels 1–5 falen (details hieronder). Dus is "120+ gevarieerde én winbare levels" op dit moment niet waar.
2. **De underground/burrow-mechaniek en onderbroken wegen met alleen holletjes als verbinding zijn volledig afwezig in de gameplay-code** (0 referenties in engine, leveldata, runner, AI, rendering en input). Het enige burrow-document is een designvoorstel dat juist díe gebruikersvraag expliciet **NO-GO** verklaart.

Daarnaast is "120+" strikt genomen niet gehaald (exact 120), ontbreekt variatie-over-tijd in de muziek, en ontbreekt elke vorm van menselijke validatie voor een 7-jarige.

---

## Traceerbaarheidsmatrix

| # | Requirement (gebruikersverzoek) | Implementatiebestanden | Test / bewijs | Status | Exacte gap | Vervolgactie |
|---|---|---|---|---|---|---|
| 1 | 3D-engine-achtige mobiele web/PWA-game | `src/render/Engine.js`, `src/main.js`, three.js r187, `vite.config.js` (VitePWA) | [TEST] `tests/engine.test.js`, `tests/repo-hygiene.test.js`; [BROWSER] `docs/reference/desktop-glowup*.png` | **Aanwezig** [CODE][TEST][BROWSER] | WebGL2-vereiste sluit oude iPads uit (`src/ui/locales/nl.js` `unsupported.*`); doel "7-jarige" is ongevalideerd | — |
| 2 | Hoge framerate | `src/render/QualityManager.js` (adaptieve tiers), `src/render/PostFX.js` | [TEST] `tests/quality.test.js`, `tests/particle-budget.test.js`; [BROWSER] `docs/research/performance-postfx.md` | **Onvoldoende bewezen** | `performance-postfx.md` §4 erkent expliciet: desktop M4 Pro, rAF-samples vsync-gebonden, **"geen FPS-claim"**; geen meting op echte middenklasse-telefoon | Real-device FPS-metingen (mid-Android, iPhone SE-klasse); checklist in `docs/research.md` afvinken |
| 3 | Adaptieve AI die echt schaalt zonder cheats | `src/core/player-model.js` (`getDifficulty`), `src/core/adaptive-ai.js` (enige writer = `toggleStream`, `BASE_RESERVE=2` voor alle difficulties) | [TEST] `tests/adaptive-ai.test.js`: "AI … never edits towers" (regel 149), "monotonic in decision quality" (regel 119) | **Aanwezig** [CODE][TEST] | Schaling is alleen *besliskwaliteit* (cadence/noise/coordination/prediction); of dit merkbaar meebeweegt met een kind is [HUMAN]-open | Playtest-calibratie van skill-model (frustration-metrics.md Part F) |
| 4 | NL default + FR/DE/EN, volledige kopie | `src/ui/i18n.js` (`locale='nl'` default), `src/locales/{nl,en,fr,de}.js` | [TEST] `tests/i18n.test.js`; audit-telling: 244 keys per locale, 120 levelnamen per locale, 0 missende keys, 0 lege waarden, 1 identieke naam (en=fr, level 38 "Triple Trouble") | **Aanwezig** [CODE][TEST] | Vrijwel complet; level 38 is in FR ongewijzigd Engels | Vertaal `fr.levels[38]`;native-speaker review van kindcopy |
| 5 | Offline (PWA) | `vite.config.js` (Workbox precache incl. mp3/woff2), `src/platform/pwa.js`, `sw.js` (dev-shim) | [BROWSER] `tests/helpers/pwa-offline-smoke.mjs` gedraaid, resultaat in `docs/research/c4-repo-hygiene.md` §4 (productiebuild, offline reload, 25 unieke resources); **niet** onderdeel van `npm test` | **Aanwezig** [CODE][BROWSER] | Offline-bewijs geldt alleen voor de geteste productiebuild; smoke is handmatig commando, geen CI-gate; duplicate precache-entries = dependency (ai-engineer) | Smoke opnemen in CI; duplicate-icon/manifest-issue afwachten (ai-engineer) |
| 6 | 120+ gevarieerde én **winbare** levels | `src/levels/index.js` (1–40 handcrafted + merge), `src/levels/generated-levels.js` (41–120 geseed) | [TEST] `tests/levels.test.js`, `tests/levels-extra.test.js`; **[TEGENBEWIJS]** verse oracle-run 2026-12-20: `passed:false`, exit 1 | **Deels / faalt op winbaarheid** | Exact **120** levels (niet "120+"); oracle: **level 21 door geen profiel winbaar** (5/6 cellen stalemate); casual-guard faalt op levels **1, 3, 4, 5**; kid-guard faalt op **level 4** (kid stalemate op cap 420 s); 720 cellen: 624 wins, 44 losses, 52 timeouts waarvan **49 stalemates**, geconcentreerd in handcrafted levels ≤ 39 | **P0** — dependency: parallel topic *campaign balance (balance-final)*; leveldata 1–40 in `src/levels/index.js` hertunen; oracle weer groen vóór enige "winbaar"-claim |
| 7 | Nondecreasing moeilijkheid | `src/levels/index.js` `DIFFICULTY_BANDS` (1..10, nondecreasing), `difficultyFor()` | [TEST] `tests/levels.test.js` regel 94 ("difficulty is nondecreasing across ids 1..120") | **Deels** | Nondecreasing is alleen als **metadata-label** bewezen; ervaren moeilijkheid is niet bewezen — oracle toont juist stalemates in vroege levels (4, 6, 7, 8, 10, 11, 16–19, 21, 24–39) | Na balance-fix: ervaren curve meten via oracle-time-to-win per level |
| 8 | Onderzoek + referentievisuals in docs | `docs/research/` (30 docs met [S#]/[Rec]/[Hypothesis]-markering), `docs/research.md` (source registry), `docs/reference/` (50+ SVG/PNG/JSON) | [CODE]-n.v.t.; docs zelf zijn het bewijs | **Aanwezig** | Enkele docs zijn verouderd t.o.v. code (zie P2-3) | Doc-drift bijwerken |
| 9 | Agentic CLI zonder browser-rendering | `tools/level-cli.mjs` (imports: alleen `node:fs` + `src/levels/index.js` + `src/core/level-runner.js`), `tools/verify-levels.mjs` | [TEST] `tests/level-cli.test.js`, `tests/verify-levels.test.js`; audit: grep op playwright/puppeteer/window/document in `tools/*.mjs` = 0 hits | **Aanwezig** [CODE][TEST] | — | — |
| 10 | Frustratiemetriek als proxy met eerlijke grenzen | `src/core/level-runner.js` (`timeToFirstAction`, `timeToFirstCapture`, `playerStreamToggles`, `invalidScriptRate`, `timeoutClass`; commentaar: "never measure fun or felt frustration"), `tools/level-cli.mjs` `PROXY_NOTICE` | [TEST] `tests/level-runner.test.js`; [DOC] `docs/research/frustration-metrics.md` (evidence boundary: geen enkele drempel gevalideerd voor 7-jarigen) | **Aanwezig, eerlijk** [CODE][TEST] | Drempels zijn [Hypothesis]; kalibratie met echte kinderen ontbreekt | Part F playtest-protocol uitvoeren |
| 11 | Diersoorten gekoppeld aan volledige habitats (boomhut/eekhoorn, huisje/egel, vossenhol/vos, konijnenhol/konijn + varianten) | `src/render/animals/animal-variants.js` (5 pairs: treehouse/squirrel, cottage/hedgehog, fox-den/fox, rabbit-burrow/rabbit, **owl-nest/owl**), deterministische toewijzing `variantIndexFor(levelId,towerId)` (regel 149), `src/render/board/FortBatch.js` | [TEST] `tests/animal-variants.test.js`, `tests/fort-habitats.test.js` | **Aanwezig als visuele variant** [CODE][TEST] | Koppeling is alleen *visueel* (fort-skin); er is geen gameplay-gedrag per habitat (zie #13) | Bij burrow-beslissing: habitat-gedrag koppelen aan mechaniek |
| 12 | Eilandwerelden: zon/regen/winter/nacht/ochtend/bos/woestijn/high-tech/boss | `src/render/biomes/biome-variants.js` — 12 biomes: meadow(zon), sunrise(ochtend), rain, winter, night, neon(high-tech), boss, candy, forest(bos), desert(woestijn), coast, crystal; mapping `(id-1) % 12` | [TEST] `tests/biome-variants.test.js`, `tests/biome-integration.test.js`, `tests/biome-geometry.test.js`; [BROWSER] `docs/reference/biome-worlds/` | **Aanwezig** [CODE][TEST][BROWSER] | Alle 9 gevraagde werelden aanwezig + 3 extra; particle-integratie = dependency (biome-integrator) | — |
| 13 | **Latere-level variatie: sommige dieren ondergronds; sommige wegen onderbroken met alleen holletjes als verbinding** | **Nergens.** Audit-grep op `burrow\|underground\|tunnel\|hole\|subterranean\|interrupted` in `src/core/simulation.js`, `level-runner.js`, `adaptive-ai.js`, `PathBatch.js`, `BoardScene.js`, `GameInput.js`, `src/levels*.js`: **0 gameplay-referenties**. Engine normaliseert links als kale `{a,b}` (`src/core/simulation.js:26`) — geen `kind`-veld. Enige hits: `rabbit-burrow` = fort-skin (`animal-variants.js:112`) en `tunnels` = geode-decoratie (`biome-features.js:507`) | [TEST] geen; [DOC] `docs/research/burrow-mechanic.md` is expliciet een **designvoorstel** ("No source code was changed… nothing here claims implementation") en verklaart de load-bearing variant ("wegen onderbroken, alleen holletjes als verbinding") **NO-GO** | **Ontbreekt** | Volledig ontbrekend in engine, leveldata, runner, AI, rendering én input; bovendien botst het gebruikersverzoek met een vastgelegd designbesluit (NO-GO) dat nooit met de gebruiker is geverifieerd | **P0-beslissing**: gebruiker moet kiezen — (a) implementeren volgens Part C/E van burrow-mechanic.md (dan NO-GO heroverwegen), of (b) requirement formeel de-scoppen en dat vastleggen |
| 14 | Detailed species-animaties op basis van online onderzoek | `src/render/animals/animal-motion.js` (5 species gaits: squirrel/hedgehog/fox/rabbit/owl, foot-planting IK, frame-rate-onafhankelijk), `src/render/animals/animal-rig.js`, `ArticulatedCadetBatch.js` | [TEST] `tests/animal-motion.test.js`, `tests/animal-rig.test.js`, `tests/articulated-cadet-batch.test.js`; [BROWSER] `docs/research/animal-animation-browser-evidence.md` (eerlijke bug-autopsy met gl.readPixels A/B) | **Aanwezig** [CODE][TEST][BROWSER] | — | — |
| 15 | Geen clipping | `src/render/animals/cadet-spatial.js` (gedeelde clearance-constanten + bewijs), `src/render/board/PathBatch.js` (roads gesplitst rond derde forten, platte overlays) | [TEST] `tests/cadet-clipping.test.js` (740 regels), `tests/cadet-clearance-sweep.test.js`; [DOC] `docs/research/clipping-audit.md`, `animal-animation-clipping-integration.md` | **Aanwezig** [CODE][TEST] | Label-occlusie = dependency (character-glowup-audit) | — |
| 16 | Matte graphics, minder gloed | `src/render/PostFX.js` (bloom verwijderd; "pixel-identical to a bypass in the frozen neon A/B"), matte materials in `BoardScene.js:208` | [BROWSER] `docs/research/performance-postfx.md` (0 gewijzigde pixels van 513.785, SHA-256 gelijk; 57→44 draw calls), `docs/reference/performance-ab-neon-*.png` | **Aanwezig** [CODE][BROWSER] | — | — |
| 17 | Real-time muisrotatie zonder browser back/zoom-side-effects | `src/input/GameInput.js` (right-drag/shift-drag orbit 1:1 vanaf eerste pixel, regels 84–141; wheel altijd geslikt `passive:false`; contextmenu/dragstart/selectstart prevented), `src/styles.css` (`touch-action:none` op canvas, `overscroll-behavior:none`) | [TEST] `tests/browser-input.test.js` (17 tests incl. "no delayed catch-up jump", "wheel is always swallowed") | **Aanwezig** [CODE][TEST], met eerlijke grens | Code-commentaar erkent: OS-niveau history-swipes (macOS/Windows edge swipes) zijn **door geen enkele webpagina** te cancelen — restrisico blijft | Gedocumenteerd restrisico accepteren of native-shell overwegen |
| 18 | Volle, niet-flikkerende lijnen | `src/render/board/PathBatch.js` (polygonOffset per laag, splitting rond forten, platte strips) | [TEST] `tests/cadet-clipping.test.js` regel 395; [DOC] `docs/research/clipping-audit.md` (depth-tie shimmer) | **Deels** | Code + clearance-tests aanwezig, maar geen specifiek *flikker*-browserbewijs (voor/na-meting op echte GPU) gevonden | Gerichte flicker-A/B op real device vastleggen |
| 19 | Onderzoek én verbetering achtergrondmuziek, **variatie over tijd** | `src/audio/AudioManager.js` (`MUSIC_SCORE`: één vaste 8-bar/20 s-loop op 96 bpm; 3 mood-layers menu/battle/celebrate via gain+filter), routing in `src/main.js` (`setMood` op menu/battle/win) | [TEST] `tests/audio.test.js` test **alleen score-data en initiële staat** — geen scheduler-, routerings- of hoorbaarheidstest; `record()`/`recordAudio` debug-hook (`src/main.js:487`) wordt door geen test of tool gebruikt; [DOC] `docs/research/audio.md` | **Deels / onvoldoende bewezen** | (a) "Variatie over tijd" ontbreekt: één onveranderlijke 20 s-loop herhaalt eindeloos; variatie beperkt tot 3 mood-mixen. (b) Geen enkel bewijs dat muziek daadwerkelijk hoorbaar/routeerbaar is in de browser. (c) `audio.md` is deels verouderd (compressor-waarden wijk af van code; "store.js persists only muted" is achterhaald — `src/platform/store.js` bewaart nu 10 velden) | **P1** — horizontale resequencing of per-biome/per-hoofdstuk-varianten; OfflineAudioContext-render + ffmpeg ebur128 als CI-test (audio.md §10); luistertest met kinderen |
| 20 | Duidelijke instructies | `index.html` how-panel + coach-card, `src/main.js` (`ui.showHow()`, `ui.setCoach()`), `src/locales/*` `how.*`/`coach.*`, voorlees-guides `public/audio/guide-{nl,en,fr,de}.mp3` (`tools/generate_audio.py`) | [CODE] aanwezig; [TEST] `tests/i18n.test.js` dekt kopie-sleutels; **geen** begrips-test | **Aanwezig [CODE], onbewezen [HUMAN]** | Of een 7-jarige de instructies begrijpt is nergens getest; `.thinkrail`-todo "hands-on playtest" staat al sinds 2026-11-30 op *pending* | Kind-playtest van onboarding |
| 21 | Touch + desktop interactie | `src/input/GameInput.js` (pointer events, drag én tap-tap, tweevinger-camera met child-safety gate `TWO_FINGER_CONFIRM_PX=12`, keyboard WASD/QE/+/-), on-screen cameraknoppen (`index.html:128-133`) | [TEST] `tests/browser-input.test.js`, `tests/ui-targets.test.js` (44px WCAG-vloer, 88px play-knop) | **Aanwezig** [CODE][TEST] | — | — |
| 22 | Gebruik van subagents | — | Geen artefact-spoor: git-history is één squashed "Initial commit"; enige sporen zijn `.thinkrail/context/todos/*.json` (task-specs) | **Onvoldoende bewezen** | Procesrequirement is niet verifieerbaar uit de repo | Leg subagent-inzet vast in docs of sessielogs |
| 23 | Complete redesigns toegestaan; minieme cosmetische wijzigingen en optimistische claims afgekeurd | — | Doc-cultuur is hierop inbound: expliciete evidence boundaries in `frustration-metrics.md`, `performance-postfx.md`, `animal-animation-browser-evidence.md`, `burrow-mechanic.md` | **Deels zichtbaar** | Die cultuur is goed, maar de oracle faalt terwijl `npm test` groen is — dat is precies het soort optimistisch signaal dat afgekeurd was (zie P0-2) | CI-lat leggen op `npm run verify` i.p.v. `npm test` |

---

## Diepgaande bevinding A — Underground/burrow/holletjes (specifieke audit-focus)

Gezocht in **engine, leveldata, runner, AI, rendering en input**:

| Laag | Bestand | Resultaat |
|---|---|---|
| Engine | `src/core/simulation.js` | Links zijn kale `{a,b}` (regel 26); `connected()` kent alleen `game.links`; geen `kind`, geen tunnel/hole-logica |
| Leveldata | `src/levels/index.js`, `src/levels/generated-levels.js` | 0 burrow/underground-velden; geen onderbroken wegen |
| Runner | `src/core/level-runner.js` | Policy en scripts gebruiken uitsluitend `toggleStream` op bestaande links |
| AI | `src/core/adaptive-ai.js` | Adjacency uitsluitend uit `game.links` (regels 73–95) |
| Rendering | `src/render/board/PathBatch.js`, `BoardScene.js` | Alleen wegen/overlays; `tunnels` in `biome-features.js:507` is geode-**decoratie**, geen gameplay |
| Input | `src/input/GameInput.js` | Geen holletje-interactie |
| Tests | `tests/` | Geen enkele test voor underground-gedrag |

**Conclusie:** het requirement is **volledig afwezig** — niet gedeeltelijk, niet "binnenkort". Het enige designdocument (`docs/research/burrow-mechanic.md`) is een read-only audit-voorstel dat de exact gevraagde variant ("wegen onderbroken, verbonden alleen via holletjes") als **NO-GO** bestempelt voor een 7-jarige. Dat is een legitiem designargument, maar het is een **eenzijdig besluit zonder gebruikersbevestiging**: de gebruiker vroeg er expliciet om. Dit vereist een expliciete productbeslissing (implementeren vs. de-scoppen), geen stille afwezigheid.

## Diepgaande bevinding B — Verse campaign-oracle (2026-12-20, eigen run)

Commando: `node tools/verify-levels.mjs --json` → **exit 1**, `passed: false`.

- Config: dt=1/60, seed=`level.id*1009+battles*97`, skill=30, aiMode=auto, 6 profielen, caps 360/420 s.
- Totaal: 120 levels × 6 profielen = 720 cellen → **624 wins, 44 losses, 52 timeouts (49 stalemate, 3 slow)**.
- Falende levels: **1, 3, 4, 5, 21**.
  - `winnable` faalt op **level 21** ("Zigzag Zoom"): geen enkel profiel wint seed 21189; 5 van 6 cellen eindigen in stalemate.
  - `casual-guard` faalt op **levels 1, 3, 4, 5** (casual verliest o.a. level 1 na 288 s met 2 torens verloren).
  - `kid-guard` faalt op **level 4** ("Four Corners"): kid-profiel stalemate op de 420 s-cap.
- Stalemate-cellen concentreren zich in de handcrafted levels ≤ 39 (o.a. 21× op level 21 zelf, 4× op levels 32–37); de gegenereerde levels 41–120 zijn schoner.
- Regels (20 synthetische engine-checks): 20/20 geslaagd.

**Herverificatie 12:03 UTC** (de working tree werd tijdens deze audit actief gewijzigd door parallelle sessies): `LEVEL=21` faalt nog steeds (`wins 0 · timeouts 5, stalemate 5`) en `LEVEL=4` faalt nog steeds op `kid-guard` + `casual-guard`; burrow/underground-telling in de gameplay-bestanden is nog steeds 0. De tool zelf print daarbij: *"Strict live-parity gates: report these to the level-balance owner; do not weaken gates to go green"* — in lijn met de dependency op *balance-final* hieronder.

**CI-gap die dit maskeert:** `npm test` is 287/287 groen omdat `tests/verify-levels.test.js` de oracle alleen met `LEVEL=2`-filter (en synthetische levels) draait. De echte campaign-gate zit alleen in `npm run verify` — dat commando is op dit moment **rood**. Dit is een dependency van het parallelle topic *campaign balance (balance-final)*, maar de audit moet het als harde blokkade voor de gebruikersclaim "winbare levels" vastleggen.

## Diepgaande bevinding C — Muziek

- **Aanwezig:** procedurele WebAudio-score (`src/audio/AudioManager.js`), lookahead-scheduler, 3 mood-layers, ducking bij pauze/voorlezen, voice-bus voor read-aloud (`connectVoice`), mute-persistentie.
- **Ontbreekt (requirement "variatie over tijd"):** de score is één bevroren 8-bar loop van 20 s (`MUSIC_SCORE.bars.length = 8`); de step-teller wrapt modulo 64. Er is geen horizontale resequencing, geen per-hoofdstuk/biome-variant, geen evolutie tijdens een sessie. Mood-wisseling verandert alleen gain/filter/woodblock.
- **Onbevelen bewijs:** `tests/audio.test.js` controleert alleen nootdata en initiële staat. Er is geen test die scheduling, bus-routing of daadwerkelijke audio-output verifieert; de `record()`-capture-hook (`src/main.js:487`) wordt nergens gebruikt. `docs/research/audio.md` §10 beschrijft zelf hoe dit wél testbaar is (OfflineAudioContext → WAV → ffmpeg ebur128) — die pipeline bestaat niet.
- **Doc-drift:** `audio.md` noemt compressor-instellingen (threshold −18, attack 5 ms) die afwijken van de code (−12, 20 ms) en beweert dat `store.js` alleen `muted` persisteert (inmiddels 10 velden).

## Dependencies op actieve parallelle topics (niet opnieuw onderzocht)

| Topic | Bekend open punt | Raakt requirement |
|---|---|---|
| campaign balance (balance-final) | Oracle-gates op levels 1/3/4/5/21 | #6, #7 — P0 |
| label occlusie (character-glowup-audit) | Label-camera/occlusie | #15 |
| particle-integratie (biome-integrator) | Weather/effects-allocatie per biome | #12 |
| PWA duplicate icons (ai-engineer) | Duplicate precache-entries/manifest | #5 |
| browserfloor (compat-audit) | Browser/compatibiliteitsvloer (WebGL2 vs oude iPads) | #1, #17 |

---

## Prioriteitenlijst

### P0 — blokkades voor de gebruikersclaim

1. **Campaign-oracle rood; "winbare levels" is nu onwaar.**
   - Bewijs: verse run `tools/verify-levels.mjs` exit 1; level 21 onwinbaar voor alle 6 profielen; casual-guard faalt op levels 1, 3, 4, 5; kid-guard faalt op level 4 (stalemate op 420 s-cap); 49 stalemate-cellen in levels ≤ 39.
   - Bestanden: `src/levels/index.js` (data levels 1–40), `src/core/level-runner.js` (`evaluateLevelGates`), `tools/verify-levels.mjs`.
   - Actie: dependency *balance-final* — leveldata hertunen tot oracle groen; daarna pas "winbaar" claimen.
2. **CI-gate dekt de echte campaign niet.** `npm test` groen (287/287) terwijl `npm run verify` rood is; `tests/verify-levels.test.js` draait de oracle alleen met `LEVEL=2`/synthetisch. Actie: maak de volledige oracle onderdeel van de standaard-gate (of documenteer expliciet dat `npm test` geen campaign-bewijs is).
3. **Underground/burrow + onderbroken wegen ontbreekt volledig en is stilletjes NO-GO verklaard.**
   - Bewijs: 0 referenties in `src/core/simulation.js`, `level-runner.js`, `adaptive-ai.js`, `PathBatch.js`, `BoardScene.js`, `GameInput.js`, `src/levels*.js`, `tests/`; `docs/research/burrow-mechanic.md` is alleen design en zegt NO-GO voor de gevraagde load-bearing variant.
   - Actie: **gebruikersbeslissing** — implementeren (Part C/E van het design doc, inclusief heroverweging NO-GO) of requirement formeel de-scoppen met vastlegging.

### P1 — belangrijke gaps

4. **Muziek mist variatie over tijd en elke hoorbaarheidstest.** Eén vaste 20 s-loop; `tests/audio.test.js` test alleen data; `recordAudio`-hook onbenut; `docs/research/audio.md` deels verouderd. Bestanden: `src/audio/AudioManager.js`, `tests/audio.test.js`, `docs/research/audio.md`. Actie: resequencing/varianten + OfflineAudioContext+ebur128 CI-pipeline + luistertest.
5. **"120+" is exact 120.** `src/levels/index.js` (`LEVELS = 40 + 80`). Als de gebruiker strikt meer dan 120 bedoelde, ontbreekt dat; leg de interpretatie vast.
6. **Hoge framerate is niet bewezen op doelhardware.** `docs/research/performance-postfx.md` §4 doet expliciet geen FPS-claim (alleen desktop M4 Pro). Actie: real-device meting op middenklasse Android/iPhone; `src/render/QualityManager.js` is er klaar voor.
7. **Nondecreasing moeilijkheid alleen als label bewezen.** `src/levels/index.js` `DIFFICULTY_BANDS` + `tests/levels.test.js:94`; ervaren curve wijkt af (stalemates juist vroeg). Hangt aan P0-1; daarna time-to-win per level meten.

### P2 — overige open punten

8. **Geen menselijke validatie** voor kindvriendelijkheid, instructies-begrip, fun of muziek-beleving (requirement "voor een 7-jarige"); `.thinkrail`-playtest-todo staat sinds 2026-11-30 pending. Actie: Part F-protocol uit `docs/research/frustration-metrics.md`.
9. **Doc-drift:** `docs/research/audio.md` (compressor/store-beweringen verouderd); `docs/research/burrow-mechanic.md` A4 beweert dat levels 41–120 niet in de live game zitten — dat is inmiddels achterhaald (`src/levels/index.js` merged ze wel in `LEVELS`, `src/main.js:4`). Actie: docs bijwerken.
10. **Subagent-gebruik niet traceerbaar** in repo-artefacten (één squashed commit). Actie: vastleggen in docs/sessielogs.
11. **Flikker-bewijs voor lijnen ontbreekt** als specifiek voor/na-bewijs op echte GPU (`src/render/board/PathBatch.js` heeft polygonOffset + tests, maar geen gerichte flicker-A/B). Actie: gerichte browser-meting.
12. **FR level 38 heet nog "Triple Trouble"** (identiek aan EN) in `src/ui/locales/fr.js`. Actie: vertalen.

---

## Eerlijk eindoordeel

| Deel van het gebruikersverzoek | Oordeel |
|---|---|
| 3D/PWA/offline/locales/CLI/adaptieve-AI-zonder-cheats/animaties/biomes/matte-graphics/input | **Grotendeels geleverd**, met code + tests, deels met browser-bewijs |
| 120+ gevarieerde én winbare levels, nondecreasing moeilijkheid, kinder-gates | **Niet geleverd op dit moment** — eigen oracle faalt (exit 1) |
| Underground dieren + onderbroken wegen met holletjes | **Niet geleverd** — afwezig in alle gameplay-lagen; design doc zegt NO-GO zonder gebruikersakkoord |
| Muziekverbetering met variatie over tijd | **Deels** — onderzoek en basismootor aanwezig; variatie en hoorbaarheidsbewijs ontbreken |
| Hoge framerate, kindvriendelijkheid, duidelijke instructies, fun | **Onbewezen** — eerlijke grenzen zijn gedocumenteerd, maar er is geen real-device- of kinder-bewijs |

De repo-cultuur rond bewijs is opvallend eerlijk (proxy-waarschuwingen, evidence boundaries, bug-autopsies) — maar juist daarom weegt de rode campaign-oracle zwaar: de claim "120+ winbare levels voor een 7-jarige" is op 2026-12-20 **niet** waar, en de gevraagde underground-mechaniek is **niet** gebouwd.
