# Campaign balance — finale pass (120 levels), incl. pass-2 residu-fix

**Datum:** 2026-12-20 (UTC) · **Rol:** finale campaign-balance-eigenaar · **Status:** toegepast in de echte repository; strikte oracle groen op default/3/10/20/30; battles 0–29 = 21.600/21.600.

> **Evidence-boundary.** Alle gameplay-claims komen EXCLUSIEF uit de gedeelde deterministische runner (`src/core/level-runner.js` → `simulateLevel`) op live parity (`dt=1/60`, `skill=30`, `aiMode='auto'`, seed `= level.id*1009 + battles*97`, profile-default caps/think-intervallen, `stalemateIdle=60`), alle zes profielen (`rush, aggressive, defensive, careful, kid, casual`), volledige matrix zonder early-break. Er zijn **geen** gates, caps, timeout-classificatie, profielen of asserties verzwakt. Dit zijn bot-proxy-metingen: ze bewijzen winbaarheid en stall-vrijheid, **niet** menselijke fun of kindvriendelijkheid — daarvoor is een echte playtest nodig.

---

## 1. Resultaat in één oogopslag

### 1.1 Officiële oracle (`tools/verify-levels.mjs`) — allemaal exit 0

| Oracle-run | Baseline (voor pass 1) | Final (na pass 2) | Exit |
|---|---|---|---|
| `default` (battle 0) | 624/720 W · 44 L · 49 S · 3 slow | **720/720 W · 0 · 0 · 0** | 1 → **0** |
| `--seeds 3` | 1893/2160 W | **2160/2160 W · 0 · 0 · 0** | 1 → **0** |
| `--seeds 10` | 6278/7200 W | **7200/7200 W · 0 · 0 · 0** | 1 → **0** |
| `--seeds 20` | — | **14400/14400 W · 0 · 0 · 0** | **0** |
| `--seeds 30` (= battles 0–29) | — | **21600/21600 W · 0 · 0 · 0** | **0** |

### 1.2 Uitgebreide matrices (boven de vereiste range)

| Matrix | Cellen | Wins | Losses | Stalemates | Slow | Niet-all-win levels | Groep-issues |
|---|---:|---:|---:|---:|---:|---|---|
| battles 0–19 | 14.400 | **14.400** | 0 | 0 | 0 | **geen** | 0 one-winner / 0 rush-only / 0 no-kid-casual |
| battles 0–29 (**target**) | 21.600 | **21.600** | 0 | 0 | 0 | **geen** | 0 one-winner / 0 rush-only / 0 no-kid-casual |
| realistic first-play + retries (§6.3) | 4.320 | **4.320** | 0 | 0 | 0 | **geen** | — |
| battles 0–59 (beyond target, §6.4) | 43.200 | 43.172 | 13 | 14 | 1 | 11 (alle op b30–59) | 0 one-winner / 0 rush-only |

**Pass-2 heeft de vier openstaande residu-cellen opgelost** (L102, L31, L115, L120) én een vijfde realistisch-route cel (L29). De target-matrix (battles 0–29) en de realistisch-spelerroute zijn nu **volledig groen**.

---

## 2. Pass-2: exacte wijzigingen (deze sessie)

Drie gerichte fixes, elk met een getraceerde root cause. Alle validatie hieronder is na deze wijzigingen gedraaid.

### 2.1 Generator-fix — neutrale staart (lost L102/L115/L120 op)
- **Bestand:** `src/levels/generated-levels.js`, functie `troopsFor`.
- **Wijziging:** neutrale *tail*-troepen van `3` naar **`5` (aiStyle `expansion`) / `6` (overige styles)**.
- **Root cause (getraceerd):** de adaptieve AI verovert de neutrale staart (n1..n4 achter de laatste vijand) en snowballt die tot 99-troop vijandforten, waardoor er méér vijandtorens komen dan bij start en single-stream profielen (casual/careful/kid) stallen. Sterkere neutrale buffers kunnen niet gesnowballd worden.
- **Bewijs:** shipped seed + holdout generator-seeds 12345/99 → **14.400/14.400** op battles 0–29, 0 stalls. `tests/levels-extra.test.js` 11/11 (contracten incl. holdouts groen).

### 2.2 L31 "Four Color Fiesta" — config B (lost casual@b25 op)
- **Bestand:** `src/levels/index.js` (L31).
- **Wijziging:** `aiCadence 14→12`, `p1 97→77`, `n1/n2 4→6`, vijanden `e1/e2/e3` **blijven 6**, en **chain-links `e1–e2` en `e2–e3` verwijderd** (3 kleuren behouden; graph blijft connected via n1/n2).
- **Root cause (getraceerd, ánders dan de generator):** in de 3-vijand free-for-all consolideert één vijand (enemy3) via de enemy-chain (e1–e2–e3) plus neutrale captures, absorbeert de andere vijandtorens en **overrunt vervolgens de single-stream speler's home tower p1** (`casual@b25=LOST`, `lostTowers=18`, eindstand `p1 owner=enemy3`).
- **Bewijs (A/B):** zelfde parameters, enig verschil is de chain → **chain-verwijderd 600/600 vs chain-behouden 580/600** over 100 seeds. Chain-removal is daarmee noodzakelijk, niet arbitrair. Robuuste regio: `cad12 / p77–82 / e5–6 / n6 / chain-rm` (4 naburige configs 600/600).
- **Resultaat:** all-cell-win op 0–29; **zero-loss verbeterd** van kid 3/30, cas 5/29 naar **kid 7/30, cas 7/30**.

### 2.3 L29 "Marmalade Maze" — realistische-route cel (lost casual@b30 op)
- **Bestand:** `src/levels/index.js` (L29).
- **Wijziging:** `p1 67→80`, `e1 4→3` (`aiCadence` blijft 8).
- **Root cause:** single-seed stalemate voor het single-stream casual-profiel op b30 (timeout op de 420s-cap, `lostTowers=0` — de speler verliest niet maar kan niet afronden); b28/b29/b31 wonnen wel in 101s.
- **Bewijs:** kandidaten getest op battles 0–99; **`cad8/p80/e3` = 600/600 op 0–99** en 36/36 op de realistische route (b28–33). (Ter contrast: `p1=99` faalde op b79 — maxing verplaatst het probleem alleen.) Na deze fix is de realistic-align matrix **4.320/4.320** en heeft L29 **volledige zero-loss (30/30)** op 0–29.
- **Reference:** `tests/reference/original-levels.json` is intentioneel opnieuw gegenereerd (L29- en L31-entries).

---

## 3. Pass-1 wijzigingen (levels 1–40) — ongewijzigd van kracht

Pass 1 hertunede alle originale levels 1–40 (39 gewijzigd; L2 ongemoeid) via een kosten-geordende zoektocht over `aiCadence`/vijand-/speler-/neutraal-troepen. De volledige from→to-tabel staat in `docs/reference/campaign-balance-final.json` (`levels[]`). Pass 2 voegde daar **L29** en **L31** aan toe (zie §2); de overige pass-1-waarden zijn ongemoeid. Levels 41–120 zijn in pass 1 byte-identiek gebleven; in pass 2 wijzigde alleen de **generator** (`troopsFor`, §2.1), niet de gegenereerde level-instances zelf.

**Variatie behouden:** cadence spreidt over 3–14, vijand-troepen over 2–26, alle topologieën/namen/families/kleuren behouden (behalve L19 topologie in pass 1 en de L31 chain in pass 2 — beide gedocumenteerd en bewezen noodzakelijk). De `difficulty`-metadata is ongewijzigd en nondecreasing (test-afgedwongen; difficulty komt uit een chapter/variant-band-tabel, niet uit aiCadence/troepen).

---

## 4. Seed-model (belangrijke bevinding voor robuustheids-interpretatie)

- Het spel gebruikt **`seed = level.id*1009 + store.playerModel.battles*97`** (`src/main.js:106`).
- `store.playerModel.battles` is een **globale lifetime-teller**, verhoogd na elke battle (`src/core/player-model.js` → `updatePlayerModel`), begrensd 0..1.000.000 (`MAX_COUNT`). Het is **niet** per-level.
- **Implicatie:** de oracle/target-matrix (battles 0–29) sampled globale battle-counts 0–29 voor elk level. Een speler die level N voor het eerst speelt, doet dat op globale battles ≈ N−1 — dus **hoge levels worden realistisch éérst gespeeld bóven battle 29**. Daarom is de **realistic-align matrix** (level N op battles N−1..N+4 = eerste beurt + tot 5 retries) de meest speler-relevante robuustheidsmaat — en die is **volledig groen (4.320/4.320)**.

---

## 5. Validatie (na pass 2)

- **Oracle** `tools/verify-levels.mjs`: default / `--seeds 3` / `10` / `20` / `30` → allen **exit 0**, 0 losses, 0 timeouts (§1.1).
- **Level-data/graph-tests:** `node --test tests/levels.test.js tests/levels-extra.test.js` → **16/16 pass** (120 levels, connected graphs, nondecreasing difficulty, reference-match, generator-contracten incl. holdout seeds 12345/99).
- **Clearance-sweep:** `node --test tests/cadet-clearance-sweep.test.js` → **5/5 pass** (124.630 poses, 0 hidden, 0 violations).
- **Build:** `npm run build` → **exit 0**.
- **Volledige suite:** `npm test` → **345/353**; de 8 failures zijn old-behavior tests buiten mijn scope (§7). Count stabiel over herhaalde runs (353/345/8, tweemaal).

---

## 6. Residu-analyse (voorbij de groene oracle)

### 6.1 Binnen de target (battles 0–29)
**Volledig groen:** 21.600/21.600, 0 one-winner-groepen, 0 rush-only-groepen, 0 seeds zonder kid/casual-win. Geen residu meer.

### 6.2 Zero-loss (ZL) op multi-kleuren/boss-levels
Verbeterd waar dat zonder identiteit-verlies kan:
- **L31:** kid 3/30→**7/30**, cas 5/29→**7/30** (config B, 3 kleuren behouden).
- **L29:** nu **volledige ZL (30/30)** na de fix.
- **L15/L18/L20/L38/L40:** blijven all-cell-win maar met lagere ZL (multi-kleuren; volledige ZL vereist hier kleur-reductie = identiteit-verlies — een product-afweging, niet toegepast). Actuele ratios staan in `campaign-balance-final.json` (`residual.lowZeroLossLevels`).

### 6.3 Realistische spelerroute (eerste beurt + retries)
Level N gesimuleerd op globale battles N−1..N+4 (eerste speelbeurt + tot 5 retries), alle 6 profielen → **4.320/4.320 wins, 0 issues**. De primaire spelerroute is volledig winbaar.

### 6.4 Beyond target (battles 30–59) — eerlijke restpost
Op de uniforme matrix battles 0–59 (43.200 cellen) blijven **11 lage levels** met residu's **uitsluitend op battles 30–59**: L6, L8, L12, L14, L18, L19, L20, L21, L24, L38, L40 (43.172/43.200). Details in `campaign-balance-final.json` (`residual.beyondTarget`).

- **Geen van deze cellen valt op een realistisch eerste-speel+retry seed** (§6.3 is groen); het zijn extreme-replay/grind-scenario's op battle-counts ver bóven het eerste-speelmoment van deze lage levels.
- Geconcentreerd in single-stream profielen (casual/careful) en reflecting **chaotische seed-gevoeligheid**.
- **Eerlijke conclusie:** deze volledig wegwerken is whack-a-mole (fixes introduceren elders nieuwe cellen — aantoonbaar bij L29/L31) en riskeert de groene 0–29-staat en trivialisering. Dit is een **product-beslissing**: robuustheids-target uitbreiden voorbij 0–29 (grote hertuning, trade-offs) versus de 0–29-enveloppe accepteren. Niet unilateraal doorgevoerd.

---

## 7. Tests buiten mijn scope die falen (exact gerapporteerd, niet verzwakt)

`npm test`: **345 pass / 8 fail** (totaal 353). Alle 8 coderen het *voorgaande* gedrag en horen bij andere eigenaren (ongewijzigd t.o.v. pass 1):

1. `tests/level-cli.test.js` — *run exits 0 on completion and prints a labeled friction proxy line*
2. `tests/level-cli.test.js` — *run --expect turns outcomes into assertions*
3. `tests/level-cli.test.js` — *timeout classification is exposed end-to-end…*
4. `tests/level-cli.test.js` — *check uses the profile cap…*
5. `tests/level-runner.test.js` — *evaluateLevelGates agrees with simulateLevel cells at live parity*
6. `tests/verify-levels.test.js` — *an unwinnable level fails honestly with stalemate classification*
7. `tests/verify-levels.test.js` — *kid/casual gates fail honestly instead of being weakened*
8. `tests/verify-levels.test.js` — *--json reports failures with exit 1 and failing criteria*

Deze moeten door hun eigenaren worden bijgewerkt naar het nieuwe (winbare) gedrag. Ik heb ze **niet** aangepast of verzwakt. (Noot: het aggregate test-totaal wijkt af van het pass-1 doc — 317 toen, 353 nu — omdat andere eigenaren sindsdien test-bestanden hebben toegevoegd; level-data-wijzigingen veranderen geen test-structuur. De 8 out-of-scope failures zijn constant.)

---

## 8. Reproductie

```bash
node tools/verify-levels.mjs              # default — exit 0, 720/720
node tools/verify-levels.mjs --seeds 3    # — exit 0, 2160/2160
node tools/verify-levels.mjs --seeds 10   # — exit 0, 7200/7200
node tools/verify-levels.mjs --seeds 20   # — exit 0, 14400/14400
node tools/verify-levels.mjs --seeds 30   # — exit 0, 21600/21600 (battles 0-29 target)
node --test tests/levels.test.js tests/levels-extra.test.js   # 16/16
node --test tests/cadet-clearance-sweep.test.js               # 5/5
npm test                                                  # 345/353 (8 out-of-scope old-behavior)
npm run build                                             # exit 0
```

Uitgebreide matrices (0–19 / 0–29 / 0–59 / realistic-align) en de zoektochten zijn gereproduceerd met scripts onder `/tmp/balance/final/` (pass 1) en `/tmp/balance/final2/` (pass 2: o.a. `h2.mjs`, `realistic-align.mjs`, `l31-*.mjs`, `l29-*.mjs`, `apply-L31.mjs`, `apply-L29.mjs`). De finale waarden staan in `docs/reference/campaign-balance-final.json`.

---

## 9. Beperkingen en eerlijke kanttekeningen

- **Geen menselijke playtest:** kindvriendelijkheid, fun en ervaren frustratie zijn **niet** geclaimd. De kid/casual-profielen zijn deterministische bot-proxy's.
- **Moeilijkheidsprogressie** is als metadata nondecreasing (test-afgedwongen), maar de *uitkomst*-moeilijkheid is emergent en niet monotoon bewezen.
- **Multi-kleuren levels** winnen overal op de target maar met lagere zero-loss-rate (§6.2); kleur-reductie is de gedocumenteerde alternatief-route (product-afweging).
- **Beyond-target residu's** op battles 30–59 (§6.4) zijn eerlijck gedocumenteerd maar **niet** weggewerkt (whack-a-mole-risico; product-beslissing).
- **Seed-model:** de target sampled globale battle-counts 0–29; hoge levels worden realistisch eerst gespeeld op hogere counts (§4). De realistic-align matrix dekt de primaire route en is groen.
- De 8 old-behavior tests (§7) blokkeren een volledig groene `npm test` totdat hun eigenaren ze bijwerken.
- Er is **geen commit** gemaakt en niets gepusht.
