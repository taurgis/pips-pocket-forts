# Reference- en bewijsindex

Deze map bevat de ontwerpvisuals en meetrapporten achter **Pip’s Pocket Forts**. De gebruiker vroeg expliciet om onderzoek en referentiebeelden; die blijven daarom in de repository.

## Bewaarbeleid

- **In Git:** leesbare rapporten, compacte metrische JSON, SVG-ontwerpbeelden en een zorgvuldig geselecteerde keuze aan voor/na-screenshots.
- **Alleen lokaal (`docs/reference/`-regels in `.gitignore`):** grote per-frame traces, volledige labelmatrices en redundante scenario-/screenshotdumps. Ze blijven op de ontwikkelmachine staan en zijn met de onderstaande tools reproduceerbaar.
- Een genegeerd ruw bestand is **geen bewijs op zich**. Claims moeten naar een compact rapport of een gecommitte metrische samenvatting verwijzen. Browserclaims gebruiken een immutable productie-`dist`; draw calls zijn workloadtellers, geen FPS-metingen.

## Reproduceer ruwe bewijsdata

Voer commando’s uit vanuit de repository-root. Browserproofs vereisen de eigen `agent-browser`-sessie en een onveranderlijke productiebuild; gebruik geen dev-HMR-build als bewijs.

```bash
# Animatie: compacte metrics + optionele grote per-frame traces
node tools/animation-open-points.mjs --label current

# Labels: een draaiende proof-sessie en immutable dist zijn vereist
AGENT_BROWSER_SESSION=<sessie> \
LABEL_PROOF_URL=http://127.0.0.1:8131/tools/label-proof.html \
LABEL_PROOF_OUT=docs/reference/label-leader-matrix.json \
node tools/label-proof.matrix.mjs

# Fort-/lijnflicker: bouw twee read-only productie-armen en draai de A/B-matrix
node tools/fort-flicker-build.mjs --out /tmp/pip-fort-flicker
node tools/fort-flicker-run.mjs
node tools/fort-flicker-verify.mjs

# Pad-/overlaybewijs (zie docs/reference/path-ab-proof.md voor de volledige matrix)
node tools/path-ab-proof.mjs --help
```

`tools/fort-flicker-verify.mjs` controleert ook de aangemaakte screenshots en hasht de
`result.json`-bestanden tegen `fort-flicker/integrity.json`. Na een fresh clone zonder de
genegeerde ruwe dumps moet je dus eerst de fort-flickermatrix opnieuw genereren;
`npm test` is daarvan onafhankelijk.

## Belangrijkste rapporten

- `cli-parity-flags.md` — strikt reproduceren via de agentic level-CLI.
- `render-interpolation-measurements.md` — fixed-timestep-presentatie en 30/60/120/144Hz-pariteit.
- `../research/animal-vibration-fix.md` en `animal-vibration-metrics.json` — dierenanimatie, convoy-identity en high-refresh-metingen.
- `label-screen-report.md` en `label-precise-handoff.md` — labelroutering, conflicten en ankerbewijs.
- `path-ab-proof.md`, `fort-flicker-report.md` en `fort-flicker/` — pad-, overlay- en fortlijnmetingen, inclusief eerlijke restvariantie.
- `audio-proof.md` — gemeten audiomix; geen vervanging voor menselijk luisteren of tests op echte apparaten.

De volledige onderzoeksindex staat in `../research.md`; product- en architectuurafspraken staan in `../../goal-and-requirements.md` en `../../architecture.md`.

## Curatie-index en verificatie (2026-12-20)

- **[`EVIDENCE-INDEX.md`](EVIDENCE-INDEX.md)** — compacte index van de belangrijkste
  gemeten resultaten per onderzoeksgebied, met links naar de gecommitte rapporten,
  compacte metrics en gekozen visuals, plus de tabel van lokale ruwe data met per klasse
  het reproductiecommando, de eerlijke beperkingen en de open curatiekeuzes.
  Machine-leesbare spiegel: [`evidence-index.json`](evidence-index.json).
- **`node tools/reference-curation.mjs`** — read-only controle: print het would-commit- versus
  genegeerde-bytesbudget (via `git ls-files`), verifieert dat de verplichte keep-set
  (immutable-build hashes, viewport/DPR-bewijs, manifests, compacte metrics, rapporten)
  aanwezig én ongenegeerd is, en classificeert markdown-links naar `docs/reference` als
  committed / local-only / missing. Exitcode 1 bij een ontbrekende of genegeerde keep-file.
- De `.gitignore`-regels zijn in 2026-12-20 uitgebreid met expliciete klassen voor
  reproduceerbare ruwe matrices/traces/dumps (label per-frame matrices, leesbaarheidsmatrices,
  capture-dumps, redundante screenshot-generaties, animal-proportion browser-traces,
  fort-flicker `result.json`, gesupersedeerde vibratie- en performance-shots).
  **Er is niets verwijderd of overschreven**; elke regel is omkeerbaar en de ruwe bestanden
  blijven lokaal staan. Zie `EVIDENCE-INDEX.md` voor de afwegingen en open punten.
