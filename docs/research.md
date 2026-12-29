# Pip's Pocket Forts — Research Index

Practical research for a from-scratch mobile WebGL (Three.js) PWA strategy game for a 7-year-old. Compiled 2026-12-20.

> **Hard runtime constraint:** after the first successful load, the game must make **zero network requests**. All code, fonts, audio, icons, level data, and every language's copy ship in the repo and are precached by the service worker on first load. No CDNs, no external fonts, no analytics, no remote config.

> **Languages:** default **Dutch**, plus **French, German, English**. All copy is externalized; layouts are tested against longer translations (see [child-ux.md](research/child-ux.md) §8).

## How to read these docs

Every statement is marked as either:

- **[S#] Sourced fact** — traceable to a source in the registry below. IDs S1–S16 are shared; later reports may declare their own S17+ registry.
- **[Rec]** Recommendation — our design decision for Pip's Pocket Forts, not a source claim. Rationale is given; verify during implementation.

## Contents

### Speler, niveau en eerlijke moeilijkheid

| File | Topics |
|------|--------|
| [child-ux.md](research/child-ux.md) | UX voor 7-jarigen: touch targets, minimale leeslast, feedback, safe areas, reduced motion en NL/FR/DE/EN |
| [readable-numbers.md](research/readable-numbers.md) | Primaire bronnen en meetgrenzen voor grote, contrasterende troepaantallen |
| [fun.md](research/fun.md) | Wat spelletjes leuk en eerlijk maakt, zonder manipulatieve mechanieken |
| [variation.md](research/variation.md) | Duurzame variatie en 100+ levels |
| [difficulty-scaling.md](research/difficulty-scaling.md) | Moeilijkheidsopbouw, consistentie en schaalbaarheid |
| [adaptive-ai.md](research/adaptive-ai.md) | Eerlijke, transparante dynamische moeilijkheid en player modeling |
| [frustration-metrics.md](research/frustration-metrics.md) | Frustratie-proxy’s, meetgrenzen en menselijke playtests |
| [experience-opportunities.md](research/experience-opportunities.md) | Kansrijke verbeteringen aan de speelervaring |
| [campaign-balance-final.md](research/campaign-balance-final.md) | Gemeten campaign-balans en oracle-resultaten |
| [verification-oracle.md](research/verification-oracle.md) | Gedeelde deterministische runner en agentic CLI-contract |

> **Afspraak:** elk onderzoek (online research, audits, metingen, ontwerpkeuzes van de eigenaar) wordt opgeslagen als Markdown in `docs/research/` en hier in de index opgenomen. Meetbewijs en screenshots horen in `docs/reference/` en `docs/screenshots/`.

### Ronde december 2026 (iOS 15, PWA, visuele rework, wegen, AI, audio)

| File | Topics |
|------|--------|
| [ios15-pwa-saves-tooling.md](research/ios15-pwa-saves-tooling.md) | iOS 15-floor, GitHub Pages, offline-PWA en updatebanner, veilige saves, oxlint/fallow/pre-commit |
| [soft-toy-look-and-animals.md](research/soft-toy-look-and-animals.md) | Zacht-speelgoedstijl (toon, inktlijnen) en procedurele dieren v2 |
| [parental-controls.md](research/parental-controls.md) | Ouderhoek: ouderlijke poort (rekensom in woorden), speeltijdlimiet, pauzeherinnering, vriendelijk stoppen, privacy, steunlink achter de poort, kind-vriendelijk verliesscherm |
| [touch.md](research/touch.md) | Touch: tikzone rond forten (~2 cm voor kinderen), bedoeling kiest het fort, grotere pan-drempel; oude iPhones/iPads herkennen via iOS-versie → Auto start op Gebalanceerd (nooit Hoog) |
| [procedural-islands.md](research/procedural-islands.md) | Procedurele eilandvorm per level |
| [water-bridges-tunnels.md](research/water-bridges-tunnels.md) | Rivieren, waterval/regenboog, echte bruggen, tunnelheuvels, ballonfort-ontwerp |
| [roads-and-crossings.md](research/roads-and-crossings.md) | Wegcurves, kruisingen met brug/tunnel, wegmesh |
| [level-clarity.md](research/level-clarity.md) | Hoeveel wegen per fort: keuze-overload voorkomen (Hick, werkgeheugen, kruisingen) |
| [air-routes-balloons.md](research/air-routes-balloons.md) | Luchtroutes leesbaar maken: luchtballonnen; ballonfort nooit startfort |
| [audio-music-glowup.md](research/audio-music-glowup.md) | Procedurele adaptieve muziek en SFX voor kinderen |
| [daily-island.md](research/daily-island.md) | Eiland van de dag (R17): deterministisch per lokale datum, voortgangsband, bot-oracle + gebakken salts, 7-dagen-kalender zonder streaks |
| [ai-dynamics.md](research/ai-dynamics.md) | Slimmere AI: forecasting, utility, persoonlijkheden, eerlijke DDA, startaantallen |
| [smarter-opponent.md](research/smarter-opponent.md) | Tegenstander die plannen eerst vooruit speelt: online onderzoek, duels oud tegen nieuw, bouwplan E1-E3; E1 en E2 gebouwd |
| [pip-voice-read-aloud.md](research/pip-voice-read-aloud.md) | Pip-stem (procedurele "animalese"-piepjes), voorlezen per regel met `speechSynthesis` op iOS 15, licentie van `say`-mp3's, mp3's verwijderd |
| [settings-ux.md](research/settings-ux.md) | Instellingen-glow-up: groeperen, master–detail vs. tabs, touch targets, kinder-instellingen (icon-first) en ouderhoek-patronen (Screen Time, Family Link, Nintendo) |
| [result-screen.md](research/result-screen.md) | Resultaatscherm-glow-up: compacte kaart (max 480 px, ≤ 80% hoogte), sterren na elkaar, beloningsstrook (max 3 stickers + "+N", medaille, dagstempel), één primaire knop, bottom sheet op gsm, geen dark patterns, rustige beweging |
| [copyright-licensing.md](research/copyright-licensing.md) | Copyright-/licentie-audit en open punten |
| [improvement-roadmap-2026-12.md](research/improvement-roadmap-2026-12.md) | Verbeterplan: onboarding zonder tekst, hulp na verlies, AI-telegraphing, ouderhoek, album, toegankelijkheid; gefaseerde backlog |
| [cvd/palette-report.md](reference/cvd/palette-report.md) | R9: kleurenblind-audit (Machado 2009, CIEDE2000, WCAG) van alle eigenaarskleuren, vóór/na en `tools/cvd-check.mjs` |
| [playtest/protocol.md](playtest/protocol.md) | R10: kindvriendelijk playtest-protocol (toestemming, observeer-niet-help-script, waarnemingsblad, rapportage) |
| [mastery-goals.md](research/mastery-goals.md) | R12: Pips uitdaging: optionele icoon-doelen per level (gegenereerd), uitdagingsmedaille los van sterren, bot-oracle voor haalbaarheid |
| [tactical-stickers.md](research/tactical-stickers.md) | R8 v2: Pips album met 28 tactische stickers (geen level-beloning), 14 honden, pure feat-tracker, bot-oracle verdeling, onderzoek naar gezond beloningsontwerp voor kinderen |
| [medals.md](research/medals.md) | Medailles met gevoel van prestatie: competentie-gekoppeld en deterministisch, gelaagde SVG-medaille (lint, rand, embleem, tier per hoofdstuk), onthulling ~1,1 s, beloningsgeluid, rustige variant, medaillekast zonder druk |
| [visual-audit-2026-12.md](research/visual-audit-2026-12.md) | Visuele audit van alle 200 levels (desktop/tablet/mobiel): props van de kust, clipping op forten/wegen/beek, zwevende plank (141), lava, rook, labels onder de zandloper; fixes + `tests/visual-audit.test.js` |
| [languages.md](research/languages.md) | 16 talen (meest gesproken + kindergame-markten), taalkiezer met endoniemen zonder vlaggen (globe-knop + tegelraster), detectie via `navigator.languages`, RTL voor Arabisch, offline systeemlettertypen per schrift, meervoud via `Intl.PluralRules`, getalwoorden voor de ouderpoort, kindvriendelijke lokalisatie, lijst voor native review |

### Visuals, dieren, eilanden en interactie

| File | Topics |
|------|--------|
| [visual-3d.md](research/visual-3d.md) | Storybook-toy 3D-richting en materialen |
| [interaction-graphics.md](research/interaction-graphics.md) | Touch-, muis-, camera- en interactiegraphics |
| [character-glowup.md](research/character-glowup.md) | Karakter- en habitat-glow-up |
| [habitat-design-directions.md](research/habitat-design-directions.md) | Volwaardige huis-/habitatontwerpen |
| [fort-upgrade-looks.md](research/fort-upgrade-looks.md) | Tier-2/3-uiterlijk per hut: gedeelde regel (gouden ring = niveau 2, gouden ster = niveau 3), add-on-kits per hut, upgrade-/downgrademoment, kleurenblind-veilig, budget |
| [touch-gesture-audit.md](research/touch-gesture-audit.md) | Audit touch/pinch/trackpad: draaien rond de vingers, trackpad-pinch (ctrl+wheel + Safari gesture-events), 12px-slop voor wiebeltikken, iOS-paginazoom tijdens het spel geblokkeerd, audio-unlock op pointerup |
| [crash-reports.md](research/crash-reports.md) | Crashrapporten (Sentry) voor een kinderspel: standaard uit, alleen via de ouderhoek, alleen fouten + stack trace (geen PII/apparaat/replay/tracing), uitnodiging pas na een echte crash |
| [sound-settings.md](research/sound-settings.md) | Geluidsinstellingen: aparte schuiven voor alles/muziek/effecten, kubische volumecurve, effecten standaard ~6 dB onder de muziek, kindvriendelijke bediening |
| [island-design-directions.md](research/island-design-directions.md) | Eilandwerelden en visuele variatie |
| [biome-variants.md](research/biome-variants.md) | Biome- en weather-varianten |
| [biome-worlds.md](research/biome-worlds.md) | Geïntegreerde werelden en browserbewijs |
| [animal-animation.md](research/animal-animation.md) | Soortspecifieke gang en procedurale animatie |
| [animal-animation-clipping-integration.md](research/animal-animation-clipping-integration.md) | Voethoogte en swept-envelope-clippingfixes |
| [animal-animation-browser-evidence.md](research/animal-animation-browser-evidence.md) | Browser-autopsie en zichtbaarheidsbewijs voor dieren |
| [animal-vibration-fix.md](research/animal-vibration-fix.md) | Convoy-identity, 120Hz-speed-samples en eerlijke restpunten |
| [animal-spacing-analysis.md](research/animal-spacing-analysis.md) | Full-scale clearance, konvooireuimte en regel-/layoutafwegingen |
| [clipping-audit.md](research/clipping-audit.md) | Clipping-audit en clearance-contracten |
| [label-camera-integration.md](research/label-camera-integration.md) | Labels, camera’s en botsingsvrije routering |
| [performance-postfx.md](research/performance-postfx.md) | PostFX, particles en performancebudgetten |
| [audio.md](research/audio.md) | Achtergrondmuziek, SFX, variation en voorgelezen tekst |

### Techniek, compatibiliteit en audits

| File | Topics |
|------|--------|
| [performance.md](research/performance.md) | Framebudgetten, fixed timesteps, adaptive DPR, instancing, pooling en disposal |
| [pwa.md](research/pwa.md) | Service workers, offline-first en install/manifest |
| [compatibility-audit.md](research/compatibility-audit.md) | Browserfloor en Safari-fallback |
| [c4-repo-hygiene.md](research/c4-repo-hygiene.md) | Importgrafen en repositoryhygiëne |
| [requirements-traceability.md](research/requirements-traceability.md) | Traceerbaarheid van gebruikersvereisten naar bewijs |
| [topnotch-gameplay-audit.md](research/topnotch-gameplay-audit.md) | Onafhankelijke gameplay-audit |
| [topnotch-visual-technical-audit.md](research/topnotch-visual-technical-audit.md) | Onafhankelijke visuele/technische audit |
| [burrow-mechanic.md](research/burrow-mechanic.md) | Ontwerp voor zichtbare holen in late levels |

### Meetrapporten en referentiebeelden

Zie de [reference- en bewijsindex](reference/README.md) voor het bewaarbeleid en reproductiecommando’s. Belangrijkste rapporten: [CLI-pariteit](reference/cli-parity-flags.md), [render-interpolatie](reference/render-interpolation-measurements.md), [labels](reference/label-screen-report.md), [precieze anchors](reference/label-precise-handoff.md), [pad-/overlaybewijs](reference/path-ab-proof.md), [fortflicker](reference/fort-flicker-report.md) en [audiomix](reference/audio-proof.md).

Design system: [visual-direction.md](visual-direction.md) · Concept art: [diorama-direction.svg](reference/diorama-direction.svg), [mobile-loop.svg](reference/mobile-loop.svg)

## Source registry

| ID | Source | Access note |
|----|--------|-------------|
| S1 | [three.js manual — Responsive Design](https://threejs.org/manual/pages/responsive.html) | Full text retrieved |
| S2 | [three.js docs — WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) | JS-rendered; fetch returned docs index. API facts are the documented WebGLRenderer surface on that page — verify against live docs during implementation |
| S3 | [three.js example — webgl_instancing_performance](https://threejs.org/examples/webgl_instancing_performance.html) | Live demo; fetch returned title only. Claims kept qualitative |
| S4 | [three.js manual — Tips / Optimization section index](https://threejs.org/manual/pages/tips.html) | URL resolves to the manual **section index** (Tips: *Rendering On Demand*, debugging articles; Optimization: *Optimizing Lots of Objects*, *…Animated*, *OffscreenCanvas in a Web Worker*; Solutions: *Freeing Resources*; Next Steps: *How to dispose of Objects*). Individual article bodies were not retrievable via automated access — cited for existence/scope only; specific techniques drawn from them are marked **[Rec]** |
| S5 | [web.dev — Service workers](https://web.dev/learn/pwa/service-workers) | Full text retrieved |
| S6 | [MDN — PWA Best practices](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Best_practices) | Full text retrieved (page modified 2025-06-30) |
| S7 | [web.dev — Animations and performance](https://web.dev/articles/animations-and-performance) | Full text retrieved |
| S8 | [web.dev — Optimize long tasks](https://web.dev/articles/optimize-long-tasks) | Full text retrieved (2024-12-19) |
| S9 | [W3C WCAG 2.2 — Understanding SC 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) | Full text retrieved |
| S10 | [Apple Human Interface Guidelines — Layout](https://developer.apple.com/design/human-interface-guidelines/layout) | Full text retrieved via the page's Markdown variant (`.md`) |
| S11 | [Material Design 3 — Accessible design](https://m3.material.io/foundations/accessible-design/accessibility-basics) | **Original URL returns 404.** M3 accessibility overview exists at `/foundations/accessible-design/overview` (JS-required; metadata only). M3's 48×48dp target guidance confirmed via Material Design documentation search — treat specifics as **[Rec]** until verified |
| S12 | [W3C WCAG 2.2 — Understanding SC 2.3.3 Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) | Full text retrieved |
| S13 | [IntechOpen ch. 1228576 — *Dynamic Difficulty Adjustment in Games*](https://www.intechopen.com/chapters/1228576) (Fisher & Kulshreshth) | Abstract + introduction retrieved |
| S14 | [ACM Computing Surveys — *Transparent and Adaptive Gaming*](https://dl.acm.org/doi/10.1145/3841631), DOI 10.1145/3841631 | **Full text blocked to automated access.** Cited at title level only; no findings attributed |
| S15 | [Glenn Fiedler — *Fix Your Timestep!*](https://gafferongames.com/post/fix_your_timestep/) | Key sections retrieved |
| S16 | [Game Programming Patterns — Object Pool](https://gameprogrammingpatterns.com/object-pool.html) | Blocked by site verification; pooling guidance marked **[Rec]** |

## Cross-cutting verification checklist

- [ ] Network panel: after first load + sw activation, **0 requests** on reload, offline, airplane mode — in every language.
- [ ] `renderer.info` overlay: draw calls within tier budget; memory counters flat across 10 level restarts and 3 tier switches.
- [ ] Real devices (not just simulators): low/mid Android, iPhone SE-class small screen, recent iPhone, iPad — portrait + landscape, notched safe areas.
- [ ] Longest strings of any language on the smallest screen: no clipped labels, no overlapped targets.
- [ ] `prefers-reduced-motion` honored; in-game motion toggle works.
- [ ] DDA explainer screen matches actual player-model behavior (fixed-seed replay audit).
