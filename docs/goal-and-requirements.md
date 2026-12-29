---
id: tower-conquest-pwa
type: goal-and-requirements
status: active
title: Pip's Pocket Forts — kindvriendelijke installeerbare 3D-veroveringsgame
tags: [pwa, game, tower-conquest]
---

# Pip's Pocket Forts

*Een kindvriendelijke, advertentievrije, installeerbare **3D-strategiegame als PWA** — na de
eerste load volledig offline speelbaar, op telefoon, tablet en desktop.*

## Overzicht

Pip's Pocket Forts is een veroveringsspel met lijnen tussen forten: een eiland met forten die door
lijnen verbonden zijn, elk met een troepenaantal dat langzaam regenereert. De speler
commandeert de blauwe forten (Pip's crew); vijanden zijn koraal, berry en sunny; neutrale
forten zijn grijs-groen. Veeg (touch) of sleep/tik-tik (muis) van een eigen fort naar een
verbonden fort opent een lijn waar daarna **één diertje per seconde** langs marcheert; wie
een fort met meer troepen bereikt, verovert het.

De huidige stand (bijgewerkt op 2026-12-29; op 2026-12-20 waren het nog 120 levels en vier
talen): **200 levels** in 10 hoofdstukken, **zestien talen** (NL als de taal van het apparaat
ontbreekt), een **eerlijke adaptieve
AI**, gearticuleerde dierencadetten met vijf habitats, **12 biomes**, procedurele
WebAudio-score plus voorlezen met de stemmen van het apparaat, adaptieve grafische kwaliteit, en een lokale
v2-store. Techniek: **Three.js (WebGL2) + Vite/VitePWA** — geen backend, geen
runtime-netwerk, geen ads, accounts of tracking (enige uitzondering: optionele crashrapporten, standaard uit, alleen aan te zetten door een volwassene).

## Probleem

Spellen in dit genre zijn vaak alleen als app beschikbaar — met advertenties, in-app
aankopen, een store-account en een verbinding. Er is geen installeerbare, advertentievrije
webversie die op elk apparaat draait, ook offline. Dit project bouwt die wel, met een
kindvriendelijke presentatie en een eerlijke tegenstander.

## Doelgebruikers

- Kinderen vanaf ongeveer 7 jaar (met een ouder in de buurt voor instellingen), die een
  kort, duidelijk strategiespel zoeken met grote doelen en directe feedback.
- Casual spelers die onderweg of offline een paar minuten willen spelen.
- Tactiek-liefhebbers die multi-front plannen tegen een AI die meedenkt maar niet
  cheat.

## Jobs to Be Done

- "Ik zit zonder bereik in de trein en wil vanaf mijn beginscherm een snel strategiespel
  openen dat offline werkt, zonder ads of account."
- "Ik wil de game als PWA installeren zodat hij als een native app start."
- "Ik wil met één veeg een lijn openen die blijft doorsturen, zodat ik meerdere fronten
  tegelijk kan balanceren."

## Doelen

- De shipped campaign: core loop + **200 levels** + adaptieve AI + zestien talen, als
  installeerbare PWA die na de eerste load 100% offline speelt.
- Elk level is in enkele minuten op te lossen (productiedoel; de oracle-caps van 360/420 s
  zijn stalemate-detectoren, geen duurbelofte).
- Kindvriendelijk: grote touch-doelen, één hoofdgebaar, nooit alleen kleur als
  informatiekanaal, aanmoedigende verliescopy, reduced-motion-ondersteuning.
- Eerlijk en transparant: de AI volgt exact dezelfde regels als de speler; moeilijkheid
  komt uit beslissingskwaliteit, nooit uit extra troepen.

## Non-goals

Uitgesloten door beslissing: advertenties of monetisering van welke vorm dan ook; in-app
aankopen; online multiplayer, accounts en leaderboards (alleen single-player tegen AI);
distributie via app stores (alleen PWA); tracking, analytics, loot boxes en FOMO-mechaniek.

## Succesvoorwaarden en verificatie

- `npm run verify` is de poort: Node-testsuite + productiebuild + `lint:compat` +
  campaign-oracle (`node tools/verify-levels.mjs`).
- Oracle-gates per level: **winnable** (elke gesampelde seed heeft minstens één winnend
  profiel over de volledige profielmatrix), plus **kid-guard** (kid-profiel wint met nul
  verloren forten) en **casual-guard** (casual-profiel wint) op de gate-levels 1–5.
  Gesimuleerd op live pariteit: dt = 1/60, seed `level.id * 1009 + battles * 97`,
  skill 30, aiMode `auto`.
- Na de eerste load werkt elk scherm — menu, eilandenkaart, alle 200 levels, overlays — met
  het netwerk uit (VitePWA-precache; te controleren via de open checklist in
  `docs/research.md`).
- Installability: geldig manifest (via VitePWA, iconen incl. maskable,
  `display: standalone`) en `beforeinstallprompt` die de app als install-knop toont.
- De browserfloor (Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+) wordt in bron én
  bundle gehandhaafd door `npm run lint:compat`; oudere browsers krijgen een
  gelokaliseerde unsupported-melding in plaats van een eindeloos laadscherm.
- **Bewijsgrenzen**: headless frictiemetrieken zijn proxy's en meten geen plezier of
  frustratie; draw calls zijn workloadtellers en geen FPS-meting; geëmuleerde viewports
  zijn geen echte apparaten. Echte-apparaatmetingen, kinder-playtests en menselijke
  luistertests zijn open werk (zie hieronder) — zonder die bewijsvoering claimen we geen
  kindvriendelijkheid, prestaties op echte hardware of plezier.

## Capabilities (huidige stand)

- **Conquest board**: forten met troepenaantallen verbonden door lijnen. Een geopende
  stream stuurt 1 troep per seconde (`STREAM_INTERVAL = 1`) totdat hij gestopt wordt
  (dezelfde lijn opnieuw tekenen) of de bron van eigenaar wisselt; een lege bron wacht en
  stuurt zijn regrowth meteen. Regrowth +1 per 2 s (`REGROWTH_INTERVAL = 2`), cap 99
  (`MAX_TROOPS`). Aankomstgevecht 1:1 in aankomstvolgorde; capture bij overmacht met
  overschot; lijnen tussen eigen forten versterken. Elke link duurt ~2,5 s
  (`GROUP_SPEED = 0.4` linkfractie/s), ongeacht getekende lengte.
- **Win/verlies en sterren**: win als geen vijandige kleur (enemy/enemy2/enemy3) meer
  over is (neutralen mogen blijven); verlies als geen enkel blauw fort over is. Overlays
  bieden volgend level / opnieuw / kaart. Sterren: par = `120 + level.id * 4` s; 3 bij 0
  verloren forten binnen par, 2 bij ≤ 2 verloren of binnen 1,5 × par, anders 1.
- **Campaign**: 200 levels als data — ids 1–40 handgetuned, ids 41–120 en 121–200
  deterministisch gegenereerd (`generated-levels.js`, `master-levels.js`) — in 10
  hoofdstukken van 20 (7–10 met bruggen, tunnels en ballonboomhutten), met families
  (spiral/ring/web/bridge/star/…), aiStyles en difficulty-banden 1–10. Biomes rouleren
  via `(id - 1) % 12` over 12 thema's (meadow … crystal). Een verslagen level N ontgrendelt
  N+1; de eilandenkaart toont de eilanden, hun levels, voltooiing en sterren. Voortgang, taal en
  instellingen persisteren alleen lokaal in `localStorage` onder `pip-pocket-forts.v2`
  (legacy-sleutel `towertactics.v1` wordt eenmalig meegelezen).
- **AI-tegenstander**: utility-based en stream-legale AI (`src/core/adaptive-ai.js`) die
  uitsluitend via dezelfde `toggleStream` speelt als de speler. Een serialiseerbaar
  speler-skillmodel (0–100, default 30) stuurt tussen gevechten de beslissingskwaliteit
  (`cadenceScale`/`noise`/`coordination`/`prediction`); modi `auto`/`relaxed`/`tactician`
  zijn instelbaar. Per vijandkleur: verdedigen → aanvallen → versterken, met een
  actie-budget en seeded ruis. Nooit extra troepen of regelwijzigingen.
  Vanaf eiland 41 speelt voor een kind dat het goed doet een tegenstander die plannen eerst
  vooruit speelt (`src/core/ai-lookahead.js`, zie `research/smarter-opponent.md`).
- **Bediening**: sleep van blauw fort naar buur (of tik-tik); dezelfde lijn opnieuw =
  stoppen. Toetsenbord: pijltjes + Enter/Space voor doelen, Escape voor pauze, WASD/QE/
  +/−/R voor de camera; camera-knoppen op scherm; twee-vinger-camera pas na een bewuste
  bevestiging (kinderveiligheid). Fort-gebaar wint altijd van camera-gebaar.
- **Presentatie**: 3D orthografisch eiland per biome; forten zijn habitats (treehouse,
  cottage, fox-den, rabbit-burrow, owl-nest) waarvan de marcherende dierencadetten de
  bijpassende diersoort krijgen (gearticuleerde rigs met afstandsgedreven gang en exacte
  voetplanting). Wegen, actieve-stream-overlays en richtingpijlen als instanced batches;
  troeplabels in één atlas-draw-call met eigenaarschap als **vorm + icoon + kleur**;
  deeltjespool voor captures/confetti binnen een gedeeld budget per kwaliteitstier;
  weather is puur cosmetisch.
- **Audio** (de score is sindsdien vervangen, zie `docs/research/audio-music-glowup.md`):
  procedurele WebAudio-score (96 BPM, 80 s A/B/A′/B′-variatie, moods
  menu/battle/celebrate) plus SFX (swipe, mars, capture, win/verlies) en voorlezen per
  regel met de stemmen van het apparaat (`speechSynthesis`) met ducking; mute-toggle wordt
  bewaard.
- **Instellingen (voor ouders)**: taal (zestien), computertegenstander
  (auto/rustig/slim), grafische kwaliteit (auto/hoog/gebalanceerd/batterijbesparing),
  rustige beweging, geluid aan/uit — alles direct bewaard.
- **PWA-shell**: installeerbaar (standalone, iconen incl. maskable), offline na eerste
  load, responsive in portrait en landscape; onder de browserfloor een gelokaliseerde
  unsupported-melding (zestien talen) via de ES5-bootstrap.

## Niet-functionele eisen

- **Performance**: adaptieve kwaliteit in drie tiers (high/medium/low) met pixel-ratio-
  caps, shadow-budgetten en één gedeeld deeltjesbudget voor weather + effects;
  `QualityManager` stapt in auto-modus één begrensde stap op/af op basis van gemeten
  frame-levering. Harde FPS-getallen op echte apparaten zijn **niet** bewezen — zie
  Open werk.
- **Offline en privacy**: na de eerste load zero runtime-netwerk; de enige persistentie
  is `localStorage`; geen analytics, advertentienetwerken, accounts of externe runtime-
  CDN's. Enige uitzondering: **crashrapporten (Sentry), standaard uit**, alleen aan te
  zetten in de ouderhoek; alleen foutmelding + stack trace, geen PII, apparaat- of
  spelgegevens (zie `docs/research/crash-reports.md`).
- **Installability**: manifest + service worker via VitePWA (`vite.config.js`); de
  root-`sw.js` is alleen een development-shim.
- **Compatibiliteit**: floor Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+
  (gebruikerskeuze 2026-12-21, daarvoor 16.4); Three.js r187 is WebGL2-only en de bundle
  wordt voor `es2021`/`safari15` gebouwd. Handhaving en fallback: zie de compatibiliteits-
  invariant in `tower-tactics-architecture`.
- **Touch-doelen en toegankelijkheid**: interactieve doelen ≥ 44 px (WCAG 2.5.5-floor,
  machine-getest in `tests/ui-targets.test.js`; primaire speelknop volgens de 88 px-
  richtlijn); forten zijn de primaire doelen met ruime ray/sphere-hitareas; volledige
  toetsenbordbediening; aria-labels en live regions; reduced motion via instelling én
  `prefers-reduced-motion`; eigenaarschap nooit alleen via kleur.

## Technologie (huidig)

| Aspect | Keuze | Reden |
| --- | --- | --- |
| Build | Vite 8 + `vite-plugin-pwa` 2 (`build.target: ['es2021', 'safari15']`) | Moderne toolchain, immutable `dist/`, gegenereerde service worker + precache |
| Rendering | Three.js ^0.187 (WebGL2), orthografische camera | Echte 3D-eilanden, biomes en gearticuleerde dieren binnen mobiele budgetten |
| Code | ES-modules, geen UI-framework | Kleine, headless-testbare simulatiekern met een dunne presentatielaag |
| Fonts | `@fontsource-variable/bricolage-grotesque` + `manrope` (geprecachet) | Consistente typografie offline, in alle talen |
| Audio | Procedurele WebAudio-score/SFX + voorlezen met `speechSynthesis` | Geen streaming; voicebus met ducking; offline |
| Persistentie | `localStorage` (`pip-pocket-forts.v2`, legacy `towertactics.v1`) | Voortgang overleeft sessies zonder account of netwerk |
| Tests | `node --test tests/*.test.js` + headless runner `src/core/level-runner.js` | Zelfde simulator voor live game, CLI en oracle (live pariteit dt = 1/60) |
| Hosting | Elke statische HTTPS-host (inhoud van `dist/`) | Geen backend; service worker werkt op HTTPS of localhost |

## Open werk en bewijsgrenzen (eerlijk, niet als gedaan claimen)

- **Render-interpolatie**: op 2026-12-20 was alleen de module klaar. *Gewijzigd (gezien op
  2026-12-29):* de dierenbatches gebruiken haar nu; op een echt 120 Hz-scherm is het niet
  gemeten.
- **Burrows** (ondergronds reizen in latere hoofdstukken): alleen een ontwerpvoorstel;
  **niet geïmplementeerd** en niet speelgetest.
- **Korte-link spacing/clipping**: fundamenteel onderzoek **loopt nog** (o.a. voeten vs.
  stream-overlay, wegen door derde forten in levels 41–120, scenery, link-kruisingen,
  cadet-spacing op korte links). Bestaande fixes (clearance-model) zijn live; de rest is
  open.
- **Precieze label-ankers**: alleen bewezen in het aparte label-proof-harnas; integratie
  in de productie-verificatie (`npm run verify`) is **open**.
- **`window.__PIP__`**: de productie-beperking is **geïmplementeerd (2026-12-20,
  auditbevinding M5)** — standaard productie exposes alleen een bevroren read-only
  snapshot-API (`getState`/`getRenderInfo`/`getQuality`/`getAudioStats`); de
  muteerbare debug-handle vereist de expliciete opt-in `?pip-proof=1`
  (`src/platform/diagnostics.js`, getest in `tests/diagnostics.test.js`).
- **Menselijk en echt-apparaatbewijs**: echte-apparaatmetingen (frametijd, accu, safe
  areas, 0 netwerk-requests offline in alle talen), kinder-playtests (Part F-protocol in
  `docs/research/frustration-metrics.md`, nog niet uitgevoerd) en menselijke luistertests
  (`docs/research/audio.md` §10, expliciet OPEN) ontbreken. Alle numerieke kind- en
  frustratiedrempels in de research-documenten zijn hypothesen totdat die tests er zijn.

Technische invarianten en de volledige module-topologie staan in
[`docs/architecture.md`](docs/architecture.md) (`tower-tactics-architecture`).
