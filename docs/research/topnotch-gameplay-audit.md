# Top-notch gameplay- en technische audit — 120-level campaign

**Auditdatum:** 2026-12-20  
**Gemeten snapshot:** `/tmp/topnotch-audit-snapshot-e84a024e` (vastgelegd om 09:42 UTC)  
**Generator-hash:** `e84a024ea4bd4cd978f42a8b3bca88c7dacc5c3d09adf082c90e04affe1a8fd6`  
**Repo-wijziging door deze audit:** alleen dit rapport. Alle simulaties, probes en browser-workloads draaiden in de tijdelijke snapshot onder `/tmp`.

## 0. Scope, snapshot en bewijskader

Deze review dekt de 120-level campaign, difficulty-metadata, adaptive AI, headless runner/CLI, verificatie-oracle, winbaarheids- en frustratie-proxies, variation/Daily Mix en consistentie met de browser-game. Spesifieke aandacht gaat naar optimistische oracle-keuzes, `any-one-profile-wins`, rush-only bewijs, ongeteste seeds/profielen, stalemates, level 1 en levels 71/109/116.

De live repository werd tijdens de audit door andere werkstromen gewijzigd. Dat was materieel: `src/levels/index.js` importeert `src/levels/generated-levels.js`, waardoor een generatorwijziging ook levels 41–120 verandert zelfs wanneer de hash van `src/levels/index.js` gelijk blijft. Eerdere, gemengde metingen zijn daarom **verworpen**. Alle cijfers hieronder komen uit één onveranderlijke kopie; appendix B bevat het hash-manifest. Latere live-wijzigingen vallen buiten deze snapshot.

> **Post-snapshotnoot (09:53 UTC).** Van de gecontroleerde campaign/AI-bestanden was alleen `src/render/biomes/biome-variants.js` daarna gewijzigd. De live hash is nu `6dd78869db165788385f119175bb36a965c29413e183d144832e1433e98c9065` en `BIOME_IDS` telt **12** ID’s: de snapshot-10 plus `coast` en `crystal`. Daily Mix-markers waren bij die controle nog steeds afwezig. De campaign-, engine-, AI-, runner- en main-hashes waren nog gelijk aan de snapshot. De 10-biome-telling, testresultaten en browser/renderbevindingen hieronder blijven exclusief aan de gemeten snapshot gebonden; vermeng ze niet met deze latere live-biomeversie.

> **Evidence boundary.** Dit rapport doet geen uitspraak over fun, ervaren eerlijkheid, ervaren moeilijkheid of kindvriendelijkheid. `rush`, `kid`, `casual` enz. zijn deterministische scripts, geen gevalideerde spelers of kinderen. “Easy route” is uitsluitend een **scripted proxy**. Voor band 1 gebruiken de bestaande gates `kid` wint zonder torenverlies én `casual` wint; dat is nog geen menselijke validatie.

### Ernstdefinities

- **Kritiek:** een release-gate of oracle accepteert onwinbare content of valse bewijsvoering, of de release is geblokkeerd.
- **Hoog:** bedoelde routes, metadata of testclaims zijn aantoonbaar inconsistent.
- **Midden:** beperking van interpretatie, reproduceerbaarheid of live-pariteit.
- **Laag:** kleine grens- of diagnostiekafwijking met beperkte directe gameplay-impact.

## 1. Topbevindingen

| ID | Ernst | Bevinding | Bewijs | Concrete herwerking |
|---|---|---|---|---|
| F1 | **Kritiek** | De release is rood en `npm run verify` bereikt de campaign-oracle niet. | 247 tests: 228 pass/19 fail; directe default- en 10-seed-oracles falen ook. §2; R2–R3 | Herstel eerst generator/tests/locales en render-contracten; draai daarna pas campaign-gates als releasebewijs. |
| F2 | **Kritiek** | Level 21 is op live-dt default onwinbaar voor alle zes profielen; vier extra seed-gaten worden door de default één-seed-run gemist. | L21: 0/6 default, alleen rush 2/10 over tien seeds; L72/82/105/117 hebben eveneens zero-winner seeds. §4; R3–R4 | Herwerk deze levels en voeg onaangeroerde holdout-seeds toe. Behoud de volledige matrix zonder early break. |
| F3 | **Hoog** | `any-one-profile-wins` en rush-only bewijs maskeren zwakke bedoelde routes. | 21 one-winner groups, 3 rush-only groups; 26 passerende levels hebben zowel `kid=0/10` als `casual=0/10`. §4.1–4.2; R7 | Maak profiel-eisen per difficulty-band expliciet en publiceer zero/one-winner- en rush-only-verdelingen als gates. |
| F4 | **Hoog** | De custom rush-test print `rush wins: 80/80` terwijl level 119 een timeout is; de teller telt pogingen. | Werkelijk 79/80 wins; L119 `playing` na 300 s. De `summary.push` gebeurt vóór de win-assertion. §5; R5 | Tel alleen `phase==='won'` als wins, rapporteer attempts apart en bereken mediaan/max alleen over wins. Label afwijkende policy/dt expliciet. |
| F5 | **Hoog** | De vroegste “gentle” gates falen, inclusief level 1. | L1 en L3: casual 0/10; L4: kid én casual 0/10; L5: casual 6/10. §6.1 | Herwerk tutorial/vroege maps en valideer daarna pas met beoogde profielen én ethische menselijke playtests. |
| F6 | **Hoog** | Generator-data, comments, tests en locales spreken elkaar tegen. | 97 neutrale torens buiten 3–8; 70/80 levels buiten hun geteste cadence-band; locale/data-name mismatch op L42. §7.3; R16 | Kies één contract als source of truth en werk data, tests, comments en locales gecontroleerd bij. |
| F7 | **Hoog** | De getoonde difficulty-band en AI-skill zijn niet monotoon met gemeten outcomes. | D6 heeft de hoogste winrate (78,33%), D10 66,17%; hogere skill geeft op L71 juist meer player-wins bij skill 60 dan bij 30. §7.1–7.2 | Kalibreer op holdout-outcomes of hernoem de metadata; koppel styles alleen aan decision-parameters, nooit stat-cheats. |
| F8 | **Midden** | Outcomes zijn dt-gevoelig; een zero-win conclusie kan van de gekozen dt afhangen. | L21 heeft 0 wins op 1/60 maar een aggressive win op alle drie geteste alternatieve dt’s; L109 verandert 4/6 cellen bij dt 0.1. §8.1; R9 | Pin live-dt en integer ticks in de oracle en publiceer sensitivity-runs naast de gezaghebbende live-run. |
| F9 | **Midden** | `stalemate` is een capture-idle-proxy, geen objectieve stagnatie- of frustratiemeting. | Negen traces hebben geen capture/ownership-wijziging in de laatste 60 s, maar L117 doet nog 48 player- en 3 AI-toggles. §8.2; R11 | Combineer ownership, netto group-progress en toggle-loop-detectie; behoud het proxy-label. |
| F10 | **Midden** | De CLI is niet strikt player-only en cap-afronding kan één stap verschillen. De kernpariteit is daarentegen sterk. | CLI opent een enemy stream met exit 0; live `GameInput` gebruikt altijd `'player'`. Browser/headless state en gemeenschappelijke actielog-velden zijn exact gelijk. §9; R12–R14 | Scheid debug-owner-scripts van player-only bewijs, gebruik integer tick-caps en automatiseer genormaliseerde replay-hashes. |
| F11 | **Midden** | Variation is gedeeltelijk aanwezig; Daily Mix is niet aangetroffen als implementatie. | 120 levels/6×20, 12 family-labels, 10 biome-ID’s in de snapshot (12 in de latere live-check), vijf style-labels zonder runtime-styleconsumer; geen Daily Mix-markers. §10; R15–R16 | Werk docs/acceptance criteria bij en implementeer Daily Mix pas als een afzonderlijk, testbaar feature. |
| F12 | **Hoog** | Onbewezen child-friendly claims staan nog in production comments. | `src/levels/index.js:4`, `src/core/level-runner.js:390`, `src/levels/generated-levels.js:631,655`; geen menselijke evidence in deze audit. | Vervang claims door proxy-beschrijvingen totdat geaggregeerde, ethische gebruikerstests bestaan. |

## 2. Release-gates en testconsistentie

### 2.1 Exacte commando-resultaten in deze snapshot

| Commando | Exit | Exact resultaat |
|---|---:|---|
| `npm test` | 1 | **247 tests / 228 pass / 19 fail**, `duration_ms 3517.959416` |
| `npm run verify` | 1 | Zelfde 247/228/19; stopt in de testfase en bereikt de campaign-oracle niet |
| `node tools/verify-levels.mjs --json` | 1 | 720 cellen: **490 wins, 87 losses, 143 timeouts** (117 stalemate/26 slow); 20/20 rule checks; 5 falende levels |
| `node tools/verify-levels.mjs --seeds 10 --json` | 1 | 7.200 cellen: **4.996 wins, 831 losses, 1.373 timeouts** (1.161 stalemate/212 slow); 20/20 rule checks; 9 falende levels |
| `node --test tests/levels-extra.test.js` | 1 | **92 tests / 88 pass / 4 fail**, `duration_ms 472.16775` |

Default falende levels: **1, 3, 4, 5, 21**. Met tien seeds: **1, 3, 4, 5, 21, 72, 82, 105, 117**. De criteria zijn:

- default: `casual-guard` 1/3/4/5, `kid-guard` 4, `winnable` 21;
- tien seeds: dezelfde guards plus `winnable` 21/72/82/105/117.

De 19 volledige-suitefouten verdelen zich over:

- `tests/animal-variants.test.js`: 2 (`test at` regels 124 en 194);
- `tests/cadet-clipping.test.js`: 2 (regels 232 en 391);
- `tests/fort-habitats.test.js`: 10 (regels 77, 103, 127, 157, 178, 196, 219, 239, 269, 282);
- `tests/i18n.test.js`: 1 (regel 55);
- `tests/levels-extra.test.js`: 4 (regels 161, 181, 484 en subtest 487).

Deze audit doet geen root-cause-analyse van de rendering/habitat-fouten; ze zijn wel release-blokkades en mogen niet als gameplay-oraclebewijs worden geïnterpreteerd.

### 2.2 Wat de gedeelde oracle wél goed doet

- De gedeelde runner gebruikt live-parity `dt=1/60`, `skill=30`, `auto`, seed `level.id*1009+battles*97`, profiel-caps 360/420 s en de volledige profielmatrix **zonder early break**.
- De caps zijn niet stilzwijgend verlaagd. Timeouts worden als stalemate/slow gerapporteerd.
- Beide oracle-runs halen **20/20 synthetische rule checks**.
- Twee onafhankelijke 10-seed-runs in de snapshot waren byte-identiek:  
  `sha256 bb0c800304905ae1bc25b027106e4639508e52ea0e7df722b9c49b4db33de6fa`.

De resterende optimistische keuzes zitten dus niet in een verbeelde cap-verlaging, maar in **default maar één seed**, **any-one-profile-wins per seed**, en een **afzonderlijke custom rush-test met andere policy/dt/cap**.

## 3. Campaign-matrix en profieluitkomsten

### 3.1 Overzicht over 120 levels × 10 seeds × 6 profielen

| Outcome | Cellen | Percentage van 7.200 |
|---|---:|---:|
| Win | 4.996 | 69,389% |
| Loss | 831 | 11,542% |
| Timeout — stalemate | 1.161 | 16,125% |
| Timeout — slow | 212 | 2,944% |

| Profiel | Wins / 1.200 | Winrate | Mediaan wintijd (s) |
|---|---:|---:|---:|
| rush | 1.067 | 88,92% | 53,73 |
| aggressive | 1.081 | 90,08% | 53,98 |
| defensive | 1.065 | 88,75% | 63,98 |
| careful | 710 | 59,17% | 97,98 |
| kid | 631 | 52,58% | 87,48 |
| casual | 442 | 36,83% | 93,48 |

Dit zijn script-outcomes, geen menselijke moeilijkheidsmetrics. Ook de profielnamen zijn niet betrouwbaar skill-geordend: `aggressive` heeft de hoogste overall winrate en `casual` verslaat `kid` op **16 levels**. Op levels **22, 41, 47 en 60** is dat extreem: casual 10/10 versus kid 0/10.

### 3.2 Default één seed versus tien seeds

Default heeft alleen level 21 zonder enige winnaar. Tien seeds vinden **14 zero-winner level-seed groups** op levels 21/72/82/105/117. Daardoor mist de default-run vier extra levels met een `winnable`-fout. Dit is een coverage-probleem, niet bewijs dat de default-winrate kunstmatig is opgehoogd.

Er is geen level dat over álle tien seeds nul wins heeft; het probleem is dat specifieke seeds wél nul wins hebben. De oracle eist terecht een winnaar per sampled seed, maar slechts één seed is als default onvoldoende voor deze campaign.

## 4. Oracle-blindheid: any-one, rush-only en seed-fragiliteit

### 4.1 Verdeling van 1.200 level-seed groups

| Aantal winnende profielen per level-seed | Groups |
|---|---:|
| 0 | **14** |
| 1 | **21** |
| ≥2 | **1.165** |

De 21 one-winner groups zitten op levels 5 (4), 19 (1), 21 (2), 32 (1), 38 (4), 42 (7) en 113 (2). Drie groups zijn **rush-only**:

- level 21, battles 1 en 9;
- level 32, battles 0.

Een one-winner group kan dus passen terwijl vijf van zes scripts verliezen of time-outen. Dat is expliciet geen bewijs voor een brede easy route.

### 4.2 Passeren zonder kid- of casual-win

Exact **26 levels** passeren de huidige 10-seed gates met zowel `kid=0/10` als `casual=0/10`:

```text
8, 11, 16, 17, 19, 24, 25, 30, 33, 34, 35, 36, 37,
45, 48, 50, 63, 75, 86, 87, 91, 95, 100, 104, 112, 113
```

Dit betreft vooral levels buiten band 1: de huidige `kid-guard` en `casual-guard` gelden alleen voor default gate-levels 1–5. Voor latere bands ontbreekt een expliciete bedoeld-route-eis.

### 4.3 Zero-winner seeds en profielwins over tien seeds

Profielkolommen zijn in de volgorde `rush/aggressive/defensive/careful/kid/casual`.

| Level | Zero-winner battles | Seeds met ≥1 win | Profielwins /10 | Default status |
|---|---|---:|---|---|
| **21** | 0, 2, 3, 4, 5, 6, 7, 8 | **2/10** | **2/0/0/0/0/0** | 0/6 winners; faalt |
| **72** | 1, 9 | 8/10 | 8/8/8/0/0/0 | ≥1 winner; default mist fail |
| **82** | 2, 7 | 8/10 | 8/8/8/7/0/0 | ≥1 winner; default mist fail |
| **105** | 9 | 9/10 | 8/9/3/0/0/0 | ≥1 winner; default mist fail |
| **117** | 1 | 9/10 | 6/9/8/2/4/3 | ≥1 winner; default mist fail |

**Herwerkingsoptie:** maak per level een expliciete seed- en route-matrix. Eisen kunnen per band verschillen, maar moeten vóór de run worden vastgelegd. Publiceer daarnaast zero/one-winner- en rush-only-aantallen zodat een groene any-one-gate niet als breed winbaarheidsbewijs wordt verkocht.

## 5. Custom rush-test: valse diagnostiek en afwijkende bewijsroute

### 5.1 De teller telt pogingen, niet wins

In `tests/levels-extra.test.js:484-502` gebeurt dit:

1. `summary.push(...)` op regel 489;
2. pas daarna de assertion `result.phase === 'won'` op regel 490;
3. de diagnostiek op regel 498 print `summary.length` als `rush wins`.

De snapshot-log print:

```text
rush wins: 80/80, median 57.6s, slowest 300s (cap 300s)
level 119 "Epic Grid Bay" ended playing after 300s
```

De werkelijke subtest-telling is **79 passing level-subtests en 1 falende**. Een read-only probe die dezelfde `simulateRush` aanroept, geeft:

- **79/80 echte wins**;
- level **119**: `phase='playing'`, tijd 300 s;
- mediaan over alleen echte wins: **54,5 s**;
- slowest echte win: **218,9 s**.

De geprinte mediaan/max gebruiken ook de timeout en zijn daarom geen win-statistieken. De parent-test faalt terecht, maar de diagnostiek is misleidend en comments op `src/levels/generated-levels.js:27-33,40-44` claimen nog volledige winbaarheid met comfortable margin en “slowest win ~160s”.

### 5.2 Custom rush en shared runner zijn niet uitwisselbaar

Voor levels 41–120 geeft de shared default-matrix **346/480 wins**, met profielwins:

```text
rush 73/80; aggressive 78/80; defensive 76/80;
careful 47/80; kid 39/80; casual 33/80
```

Custom rush versus shared `rush` verschilt op acht levels:

- custom win / shared rush timeout: **54, 63, 84, 91, 98, 113, 117**;
- custom timeout / shared rush win: **119** (shared win op 98,48 s).

Dit is niet automatisch een engine-contradictie: custom gebruikt een eigen policy, `dt=1/30`, think 0,25 s en cap 300 s; shared gebruikt profiel-policy, live `dt=1/60` en profiel-caps. Het bewijst wél dat de custom test **geen live-parity of algemeen profielbewijs** is.

### 5.3 Seed-selectie

`DEFAULT_SEED = 54` is expliciet gekozen voor de custom rush-pass. Dat is selectiebias als daarna alleen die seed als bewijs wordt gebruikt. Een extra shared-run op generator-seed **12345** geeft:

- **389/480 wins**;
- geen level met nul wins over alle zes profielen op battles 0;
- rush 79, aggressive 74, defensive 75, careful 57, kid 54, casual 50 wins.

De bestaande test gebruikt die tweede seed voor geometrie/determinisme, niet voor dezelfde custom rush-winnability. Gebruik een vooraf vastgelegde holdout-seed en publiceer selectiecriteria.

## 6. Gevraagde levels en vroege routes

### 6.1 Level 1–5: de “gentle”-proxy is niet groen

Onderstaande winstelling is over tien seeds; profielvolgorde is `rush/aggressive/defensive/careful/kid/casual`.

| Level | Profielwins /10 | Gate-resultaat |
|---|---|---|
| **1** | 10/10/10/10/**10/0** | `casual-guard` faalt; default casual verliest op 287,98 s met 2 torens verloren |
| **3** | 10/10/10/10/**10/0** | `casual-guard` faalt |
| **4** | 10/10/10/**0/0/0** | `kid-guard` én `casual-guard` falen |
| **5** | 3/5/5/5/**10/6** | `casual-guard` faalt; kid-guard passeert |

Level 1 heeft dus een reproduceerbare scripted win voor vijf profielen, maar niet voor casual. De exacte browser-replay in §9 bewijst alleen dat één vooraf geprogrammeerde player-route op live-dt werkt; het is geen bewijs dat het level voor kinderen of casual spelers gemakkelijk is.

### 6.2 Levels 21, 71, 109, 116 en 119 in de huidige snapshot

| Level | Default winners | Profielwins over 10 seeds | Huidige beoordeling |
|---|---|---|---|
| **21** | geen | 2/0/0/0/0/0 | **Kritiek:** 8 zero-winner seeds; alleen rush wint twee seeds |
| **71** | rush, aggressive, defensive | 10/10/10/3/3/1 | Oracle passeert; careful/kid/casual zijn default timeouts en blijven zwak over seeds |
| **109** | rush, defensive | 10/9/10/7/7/1 | **Niet langer zero-win:** elke sampled seed heeft een winnaar; profiel- en dt-gevoeligheid blijft |
| **116** | alle zes | 10/10/10/9/10/9 | Oracle passeert; relatief robuust, met één dt-gevoelige careful-cel |
| **119** | rush, aggressive, defensive, casual | 8/10/10/3/3/7 | Shared oracle passeert; custom rush time-out na 300 s |

De conclusie “109 is onwinbaar” is voor deze snapshot **niet geldig**. Level 71 passeert eveneens, maar dat mag niet worden vertaald naar een bewezen easy route. Level 116 is van de gevraagde latere levels het sterkst in deze matrix.

## 7. Difficulty, adaptive AI en metadata

### 7.1 Difficulty-band outcomes zijn niet monotoon

Over dezelfde 10-seed matrix:

| Band | Levels | Wins/cellen | Winrate | Mediaan wintijd (s) |
|---:|---:|---:|---:|---:|
| D1 | 5 | 224/300 | 74,67% | 41,98 |
| D2 | 10 | 424/600 | 70,67% | 51,48 |
| D3 | 10 | 319/600 | 53,17% | 61,98 |
| D4 | 10 | 341/600 | 56,83% | 53,48 |
| D5 | 15 | 612/900 | 68,00% | 63,73 |
| D6 | 15 | 705/900 | **78,33%** | 69,98 |
| D7 | 10 | 428/600 | 71,33% | 58,73 |
| D8 | 15 | 647/900 | 71,89% | 69,48 |
| D9 | 20 | 899/1200 | 74,92% | 67,98 |
| D10 | 10 | 397/600 | 66,17% | 87,48 |

D6 is het gemakkelijkst naar winrate, niet D1; D10 is niet het moeilijkst naar winrate. De mediaan wintijd stijgt evenmin monotoon. `level.difficulty` wordt in `src/ui/ui.js:192-230` wél gebruikt om labels/pips te tonen, maar niet in `main.js`, adaptive AI, runner, CLI of verifier om de live moeilijkheid te sturen. De live AI-difficulty komt uit het player-model; `level.aiCadence` stuurt wél de basis-cadence.

**Herwerkingsoptie:** noem de waarde een progression-index totdat een holdout-kalibratie de moeilijkheid aannemelijk maakt, of herwerk de band-toewijzing op vooraf vastgelegde outcome-criteria.

### 7.2 Hogere AI-skill geeft niet monotoon minder player-wins

Onderstaande waarden zijn het aantal player-profielwins uit zes op default seed. Een hogere waarde betekent dus meer player-wins tegen die AI-setting.

| Level | auto skill 30 | skill 0 | skill 60 | skill 90 | skill 100 | relaxed | tactician |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | 6 | **4** | 5 | 5 | 6 | 5 |
| 71 | 3 | 2 | **4** | 3 | 2 | 4 | 3 |
| 109 | 2 | 3 | **4** | **4** | 3 | 3 | 4 |
| 116 | 6 | 6 | 6 | 5 | 5 | 5 | 5 |

Dit is geen bewijs van troop-stat-cheating; het is bewijs dat de outcomes geen eenvoudige monotoniciteitsclaim ondersteunen. De reviewed AI gebruikt dezelfde `toggleStream`-route en de deterministische matrix is reproduceerbaar. Evaluatie van moeilijkheid moet daarom over meerdere levels/seeds en met decision-only metrics gebeuren.

### 7.3 Generator-contract is intern inconsistent

`src/levels/generated-levels.js:22-25` en `tests/levels-extra.test.js:161-185` beschrijven neutral 3–8, cadence 4–10 en hoofdstukbanden 3:[9,10], 4:[7,8], 5:[6,7], 6:[5,6]. De werkelijke `RANGES` op regels 53–58 zijn anders:

```text
neutral: [[2,3], [2,4], [3,4], [3,5]]
cadence: [[10,14], [8,12], [8,10], [6,10]]
```

Metingen over alle 80 gegenereerde levels:

- **97 neutrale torens** hebben 2 troops in plaats van de geteste 3–8, verdeeld over **38 levels (41–80)**;
- primary player, second player en enemy hebben respectievelijk **0** afwijkingen van hun geteste ranges;
- **70/80 levels** vallen buiten hun geteste hoofdstuk-cadenceband;
- **25/80** vallen zelfs buiten de globale 4–10 band (16 in chapter 3 en 9 in chapter 4).

| Chapter | Geteste band | Werkelijk min–max | Gemiddelde | Buiten geteste band |
|---|---|---|---:|---:|
| 3 | 9–10 | 10–14 | 11,60 | 16/20 |
| 4 | 7–8 | 8–12 | 10,35 | 17/20 |
| 5 | 6–7 | 8–10 | 9,35 | 20/20 |
| 6 | 5–6 | 6–10 | 7,95 | 17/20 |

De gemiddelden dalen wel strikt (11,60 > 10,35 > 9,35 > 7,95), maar dat compenseert de individuele bandovertredingen niet. De test stopt bij de eerste voorbeelden: level 41 neutral `k0=2` en level 42 cadence 11.

Daarnaast faalt `tests/i18n.test.js:55`: voor level 42 staat de locale/data-name mismatch **“Breezy Spiral Isle” versus “Merry Corkscrew Lane”** in de assertion.

### 7.4 AI-styles en claims

- De vijf `aiStyle`-labels sturen in de generator map-data aan (troepen, kleuren, leaves, links/cadence), maar er is geen runtime-styleconsumer in `main.js`, `adaptive-ai.js`, `level-runner.js`, CLI of verifier. Het zijn dus geen vijf bewezen runtime-AI-persoonlijkheden.
- De comment op `src/levels/generated-levels.js:812` zegt dat coordination-kleuren elkaar kunnen “reinforce”. De beoordeelde adaptive AI heeft geen expliciete cross-color coalitieregel; behandel die comment niet als implementatiebewijs.
- `src/levels/index.js:4` (“zero-loss child tested”), `src/core/level-runner.js:390` (“child-friendly gates”) en `src/levels/generated-levels.js:631,655` (“rushing child”/fair) zijn onbewezen mensclaims in deze audit. Vervang ze door nauwkeurige script-proxy-taal.

## 8. dt-gevoeligheid en stalemates

### 8.1 dt-gevoeligheid

De gezaghebbende live-run blijft `dt=1/60`. Onderstaande alternatieven zijn gevoeligheidsproeven, niet een bewering dat de live game die dt gebruikt. “Gewijzigd” telt veranderingen in outcome-categorie (win/loss/stalemate/slow) tegenover default.

| Level | Default winners | Winners bij 1/120 | Winners bij 1/30 | Winners bij 0.1 | Gewijzigde cellen (1/120, 1/30, 0.1) |
|---|---|---|---|---|---|
| 1 | 5 | 4 | 4 | 3 | 1, 3, 4 |
| **21** | **0** | 1 (aggressive) | 1 (aggressive) | 1 (aggressive) | 2, 1, 2 |
| 71 | 3 | 3 | 3 | 3 | 1, 1, 1 (alleen timeout-class) |
| 72 | 3 | 3 | 3 | 3 | 0, 1, 1 |
| 82 | 4 | 3 | 3 | 3 | 1, 1, 3 |
| 105 | 2 | 1 | 2 | 2 | 1, 2, 2 |
| **109** | 2 | 3 | 3 | **5** | 1, 2, **4** |
| **116** | 6 | 6 | 5 | 6 | 0, 1, 0 |
| 117 | 2 | 2 | 2 | 1 | 1, 1, 2 |

Level 21 is de belangrijkste: de default zero-win conclusie verdwijnt op alle drie geteste alternatieve dt’s door één aggressive win. Level 109 is niet meer zero-win, maar verandert sterk bij dt 0.1. Level 71 behoudt zijn winner-set; level 116 verandert alleen careful bij 1/30.

### 8.2 Stalemate kan actief zijn zonder progressie

`classifyTimeout()` gebruikt capture-idle en een instelbare threshold (`src/core/level-runner.js:37-46`). Negen getraceerde doel-cellen hadden in de laatste 60 s allemaal **0 captures en slechts 1 ownership-map**:

| Level/battles/profiel | Player toggles | AI toggles | Finale groups | Finale streams |
|---|---:|---:|---:|---:|
| 21/0/rush | 2 | 3 | 8 | 4 |
| 21/0/kid | 3 | 3 | 4 | 1 |
| 71/0/careful | **11** | 0 | 11 | 4 |
| 71/0/casual | 2 | 5 | 3 | 1 |
| 109/0/aggressive | 3 | 3 | 2 | 1 |
| 72/1/rush | 2 | 3 | 6 | 2 |
| 82/2/rush | 0 | 2 | 4 | 2 |
| 105/9/aggressive | 2 | 2 | 10 | 4 |
| **117/1/defensive** | **48** | 3 | 5 | 1 |

Strategische stilstand is dus niet hetzelfde als inactiviteit. De huidige classificatie is bruikbaar als waarschuwingssignaal, maar niet als objectieve stalemate- of frustratie-oracle. Voeg ownership-delta, netto group-progress en herhaalde toggle-loops toe en test threshold-gevoeligheid.

## 9. CLI en live-game pariteit

### 9.1 Positief: exacte genormaliseerde browser/headless replay

Op level 1 met actions op ticks 0/600/1200, live `dt=1/60`, seed 1009, skill 30 en auto:

- winst op **tick 2130**, tijd **35.49999999999927 s**;
- identieke torens: `p1=21`, `n1=17`, `n2=1`, `e1=6`, alle player;
- identieke streams: `p1>n1`, `n1>n2`;
- beide 4 groups;
- exacte gelijkheid van spelstate en van actielog-velden **time/from/to/owner/result**;
- geen browserfouten tijdens de run.

De ruwe logs zijn niet byte-identiek: de browserlog heeft extra `tick`, de runner heeft extra `at/index`. R14 normaliseert daarom expliciet vóór `deepStrictEqual`. Deze test gebruikt directe `toggleStream(..., 'player')`, geen menselijke pointer-input, en zegt niets over fun of wall-clock-prestaties.

### 9.2 CLI owner-lek voor player-only bewijs

```bash
node tools/level-cli.mjs script 1 --script '0:e1>n2:enemy' --cap 1 --json
```

Resultaat in deze snapshot: **exit 0**, `scriptResults[0].result='opened'`, en een actieve stream `{from:'e1',to:'n2',owner:'enemy'}`. Live `src/game/input.js:36` geeft altijd `'player'` door. De CLI documenteert een optionele owner, dus dit is geen verborgen engine-bypass; het is wél een lek wanneer CLI-output als uitsluitend player-gameplaybewijs wordt gebruikt. Scheid een expliciet debug/admin-script van een player-only validatiemodus.

### 9.3 Cap- en wall-clockgrenzen

Bij `dt=1/60` en cap 30:

- runner-stijl `while (time < cap)`: **1.801 stappen**, tijd `30.016666666666243`;
- 1.800 vaste stappen: tijd `29.999999999999577`;
- browserdiagnostiek `ceil(30/dt)`: **1.800 stappen**.

Gebruik integer tick-caps voor exacte replay. Bovendien laat de live frame-loop bij zes loops de accumulator-rest vallen (`src/main.js:373-385`); headless simulatie-tijd is daarom geen bewezen wall-clock-duur onder load.

## 10. Variation en Daily Mix

| Onderdeel | Status in deze snapshot | Beoordeling |
|---|---|---|
| Campaign | 120 levels, 6 chapters × 20 | Structuur aanwezig |
| Families | 12 labels; per chapter 1–6 respectievelijk **8/10/12/12/12/12** | Variatie in labels/topologieën; geen fun-claim |
| AI-styles | 5 labels per chapter | Map-data modifiers; geen aangetoonde runtime styles |
| Biomes | **10 ID’s in de snapshot**: `meadow, sunrise, rain, winter, night, neon, boss, candy, forest, desert` (`src/render/biomes/biome-variants.js:68-79`); latere live-check: **12**, met `coast` en `crystal` erbij | Cosmetische varianten aanwezig; leesbaarheid/fun ongetest |
| Graph/budget-duplicaat | **18 en 31** delen links + owners + troop-aantallen | Coördinaten/metadata kunnen verschillen; variation is niet uniek per level |
| Daily Mix | Geen markers `Daily Mix`, `dailyMix`, `daily-mix`, `dateSeed`, `dailyChallenge` in `src`, `tests`, `tools`, `index.html` | Niet als bestaand feature presenteren |

Coördinaattransformaties en biome-hooks zijn bouwstenen, geen Daily Mix. Implementeer datum-seed, selectie/store/UI en acceptatietests als afzonderlijk feature, of markeer Daily Mix expliciet als niet geïmplementeerd.

## 11. Geprioriseerde herwerking en acceptance criteria

### P0 — Waarheid en release-gates herstellen

1. Herstel de 19 testfouten; beslis expliciet of generator-RANGES of de test/comments het contract zijn en synchroniseer data, tests en locales.
2. Fix de rush-diagnostiek: `wins = summary.filter(s => s.phase === 'won')`; rapporteer attempts/wins apart; median/max alleen over wins; fail bij elke non-win.
3. Verwijder verouderde “all winnable”, “slowest ~160s”, “comfortable margin” en onbewezen child-claims totdat de nieuwe run ze ondersteunt.

### P0 — Winbaarheid over seeds en bedoelde routes

4. Herwerk level 21 en de zero-winner seeds op 72/82/105/117. Gebruik naast de ontwikkelings-seeds een vooraf vastgelegde, onaangeroerde holdout-set.
5. Vervang impliciete any-one-acceptatie door een route-matrix per band. Rapporteer zero/one-winner en rush-only groups als kernmetrics.
6. Behoud shared runner, live-dt, profiel-caps en geen early break. Verhoog default seed-coverage pas nadat de holdout-procedure is vastgelegd.

### P1 — Vroege levels, metadata en AI

7. Herwerk levels 1/3/4/5 tegen expliciete script-proxy-eisen; voer daarna ethische menselijke playtests uit vóór kindvriendelijkheids- of fun-claims.
8. Kalibreer difficulty-bands op holdout-data of hernoem ze. Koppel `aiStyle` aan decision-only gedrag of hernoem het naar map-modifier; geen rubber-banding van troepen of statistieken.
9. Leg troop/cadence-ranges in één source of truth vast en test alle levels, niet alleen de eerste assertion-fout.

### P1 — Repro en variation

10. Gebruik integer tick-caps, pin live-dt en automatiseer genormaliseerde browser/headless replay-hashes in CI.
11. Verbeter stalemate-classificatie met ownership/progress/toggle-loops en publiceer thresholds.
12. Documenteer het actuele biome-aantal en houd docs synchroon; implementeer Daily Mix pas met eigen datum-seed/store/UI/tests.

### Minimale acceptance criteria voor een volgende audit

- `npm test` én `npm run verify` exit 0; directe default-, ontwikkelings- en holdout-oracles exit 0.
- Geen onbedoelde zero-winner seed; elke one-winner/rush-only group is expliciet verklaard en geaccepteerd.
- Band 1 haalt de vastgelegde kid/casual-eisen op elke sampled seed; latere bands hebben even expliciete route-eisen.
- Custom diagnostiek is gelijk aan het aantal echte wins en gebruikt geen attempts als wins.
- Generator-ranges, comments, tests en locale-names zijn consistent.
- Browser/headless state en genormaliseerde acties zijn exact gelijk op live-dt; een player-only CLI weigert non-player owners zonder debug-flag.
- Menselijke fun/fairness/child-friendly claims hebben een afzonderlijk, ethisch gedocumenteerd evidence-pack.

---

# Appendix A — Reproduceerbare commando’s

Alle commando’s hieronder starten vanuit de **gemeten snapshot-root**:

```bash
cd /tmp/topnotch-audit-snapshot-e84a024e
```

Gebruik bij repro in een andere kopie eerst appendix B. Als hashes verschillen, is het een nieuwe snapshot en mogen de metingen afwijken. Commando’s die exit 1 moeten geven, zijn niet met `set -e` achter elkaar uit te voeren.

### R1 — Snapshot en hashes

```bash
pwd
sha256sum src/levels/index.js src/levels/generated-levels.js src/core/simulation.js \
  src/core/adaptive-ai.js src/core/player-model.js src/core/level-runner.js \
  src/main.js src/render/biomes/biome-variants.js tools/level-cli.mjs \
  tools/verify-levels.mjs package.json
```

### R2 — Volledige tests en afzonderlijke extra-tests

```bash
npm test > /tmp/topnotch-npm-test.log 2>&1; echo "npm test=$?"
npm run verify > /tmp/topnotch-npm-verify.log 2>&1; echo "npm verify=$?"
node --test tests/levels-extra.test.js > /tmp/topnotch-extra.log 2>&1; echo "extra=$?"
grep -E '^ℹ (tests|pass|fail|duration_ms)' /tmp/topnotch-npm-test.log
grep -E '^test at ' /tmp/topnotch-npm-test.log | sort -u
grep -E '^ℹ (tests|pass|fail|duration_ms)' /tmp/topnotch-extra.log
```

Verwacht in deze snapshot: exits **1, 1, 1**.

### R3 — Default- en 10-seed-oracle, tweemaal voor determinisme

```bash
node tools/verify-levels.mjs --json > /tmp/topnotch-default.json 2>/tmp/topnotch-default.err
echo "default=$?"
node tools/verify-levels.mjs --seeds 10 --json > /tmp/topnotch-s10.json 2>/tmp/topnotch-s10.err
echo "s10-a=$?"
node tools/verify-levels.mjs --seeds 10 --json > /tmp/topnotch-s10-b.json 2>/tmp/topnotch-s10-b.err
echo "s10-b=$?"
cmp /tmp/topnotch-s10.json /tmp/topnotch-s10-b.json && echo 'byte-identical'
sha256sum /tmp/topnotch-s10.json /tmp/topnotch-s10-b.json
node -e "console.log(require('/tmp/topnotch-default.json').summary)"
node -e "console.log(require('/tmp/topnotch-s10.json').summary)"
```

Verwacht: exits **1, 1, 1**, `cmp` exit 0 en hash `bb0c800304905ae1bc25b027106e4639508e52ea0e7df722b9c49b4db33de6fa` voor beide JSON-bestanden.

### R4 — CLI-details voor doel-levels

```bash
node tools/level-cli.mjs run 1,21,71,72,82,105,109,116,117,119 \
  --profiles all --json > /tmp/topnotch-targets.json
node - <<'NODE'
const r = require('/tmp/topnotch-targets.json');
for (const x of r.results) {
  console.log(x.levelId, x.profile, x.outcome, x.timeoutClass || '', x.time, x.lostTowers);
}
NODE
```

Exit 0 betekent alleen dat runs voltooid zijn; inspecteer outcomes, niet de exitcode als winbaarheidsbewijs.

### R5 — Custom rush: attempts versus echte wins

Eerst de bestaande log en onafhankelijke subtest-telling:

```bash
node --test tests/levels-extra.test.js > /tmp/topnotch-extra.log 2>&1; echo $?
grep -E 'rush wins:|level 119' /tmp/topnotch-extra.log
printf 'passing level subtests='; grep -c '^  ✔ level ' /tmp/topnotch-extra.log
printf 'failing level subtests='; grep -c '^  ✖ level ' /tmp/topnotch-extra.log
```

Verwacht: **79/1**, terwijl de diagnostiek `80/80` print. Voor median/slowest over alleen echte wins volgt een read-only probe die de testfuncties uit de snapshot leest en alleen een tijdelijk bestand in `/tmp` schrijft:

```bash
python3 - <<'PY'
from pathlib import Path
root = Path.cwd()
text = (root / 'tests/levels-extra.test.js').read_text()
snippet = text[text.index('const DT = 1 / 30;'):text.index("test('simulation: all 80")]
prefix = f"""import assert from 'node:assert/strict';
import {{ createGame, step, toggleStream, hasStream, towerById, connected, isEnemy, PLAYER, NEUTRAL, ENEMY_OWNERS }} from '{(root / 'src/core/simulation.js').as_uri()}';
import {{ createAdaptiveAI, stepAdaptiveAI }} from '{(root / 'src/core/adaptive-ai.js').as_uri()}';
import {{ createPlayerModel, getDifficulty }} from '{(root / 'src/core/player-model.js').as_uri()}';
import {{ EXTRA_LEVELS }} from '{(root / 'src/levels/generated-levels.js').as_uri()}';
"""
suffix = """
const rows = EXTRA_LEVELS.map((level) => ({ id: level.id, name: level.name, ...simulateRush(level) }));
console.log(JSON.stringify(rows, null, 2));
"""
Path('/tmp/topnotch-rush-probe.mjs').write_text(prefix + snippet + suffix)
PY
node /tmp/topnotch-rush-probe.mjs > /tmp/topnotch-rush-probe.json
node - <<'NODE'
const rows = require('/tmp/topnotch-rush-probe.json');
const wins = rows.filter((r) => r.phase === 'won');
const times = wins.map((r) => r.time).sort((a, b) => a - b);
console.log({ attempts: rows.length, wins: wins.length,
  nonWins: rows.filter((r) => r.phase !== 'won'),
  medianWinTime: times[Math.floor(times.length / 2)],
  slowestWin: Math.max(...times) });
NODE
```

Verwacht: 80 attempts, **79 wins**, L119 playing/300, median **54.5**, slowest win **218.9**.

### R6 — Shared 41–120 en custom/shared rush-vergelijking

```bash
node - <<'NODE'
const report = require('/tmp/topnotch-default.json');
const custom = require('/tmp/topnotch-rush-probe.json');
const rows = report.levels.filter((l) => l.levelId >= 41).flatMap((l) => l.cells);
const profiles = ['rush','aggressive','defensive','careful','kid','casual'];
console.log('shared wins', rows.filter((r) => r.won).length, '/', rows.length);
console.log('by profile', Object.fromEntries(profiles.map((p) => [p,
  rows.filter((r) => r.profile === p && r.won).length])));
const sharedRush = new Map(rows.filter((r) => r.profile === 'rush').map((r) => [r.levelId, r]));
console.log('custom win/shared timeout', custom.filter((r) => r.phase === 'won' && !sharedRush.get(r.id).won).map((r) => r.id));
console.log('custom nonwin/shared win', custom.filter((r) => r.phase !== 'won' && sharedRush.get(r.id).won).map((r) => r.id));
NODE
```

### R7 — Seed-fragility, one-winner, rush-only en slow-route telling

```bash
node --input-type=module <<'EOF'
import { readFileSync } from 'node:fs';
const report = JSON.parse(readFileSync('/tmp/topnotch-s10.json', 'utf8'));
const rows = report.levels.flatMap((level) => level.cells);
const stats = report.levels.map((level) => {
  const cells = rows.filter((row) => row.levelId === level.levelId);
  return { id: level.levelId, passed: level.passed,
    seedsWithAnyWin: level.grids.filter((grid) => grid.winners > 0).length,
    kidWins: cells.filter((cell) => cell.profile === 'kid' && cell.won).length,
    casualWins: cells.filter((cell) => cell.profile === 'casual' && cell.won).length };
});
const groups = report.levels.flatMap((level) => level.grids.map((grid) => ({
  id: level.levelId, seed: grid.seed,
  winners: rows.filter((row) => row.levelId === level.levelId && row.seed === grid.seed && row.won)
    .map((row) => row.profile),
})));
console.log({ summary: report.summary,
  zeroWinnerGroups: groups.filter((g) => g.winners.length === 0).length,
  oneWinnerGroups: groups.filter((g) => g.winners.length === 1).length,
  rushOnlyGroups: groups.filter((g) => g.winners.length === 1 && g.winners[0] === 'rush'),
  passWithNoKidOrCasual: stats.filter((r) => r.passed && r.kidWins === 0 && r.casualWins === 0).map((r) => r.id),
  lowSeedLevels: stats.filter((r) => r.seedsWithAnyWin < 10) });
EOF
```

### R8 — Difficulty-band outcomes

```bash
node --input-type=module <<'EOF'
import { readFileSync } from 'node:fs';
import { LEVELS } from './src/levels/index.js';
const report = JSON.parse(readFileSync('/tmp/topnotch-s10.json', 'utf8'));
const meta = new Map(LEVELS.map((level) => [level.id, level]));
for (let band = 1; band <= 10; band++) {
  const cells = report.levels.flatMap((level) => level.cells)
    .filter((cell) => meta.get(cell.levelId).difficulty === band);
  const wins = cells.filter((cell) => cell.won);
  const times = wins.map((cell) => cell.time).sort((a, b) => a - b);
  console.log({ band, levels: new Set(cells.map((cell) => cell.levelId)).size,
    wins: wins.length, cells: cells.length, winRate: wins.length / cells.length,
    medianWinTime: times[Math.floor(times.length / 2)] });
}
EOF
```

### R9 — dt-, skill- en modus-sensitivity

```bash
node tools/level-cli.mjs run 1,21,71,72,82,105,109,116,117 --profiles all --dt 1/120 --json > /tmp/topnotch-dt120.json
node tools/level-cli.mjs run 1,21,71,72,82,105,109,116,117 --profiles all --dt 1/30  --json > /tmp/topnotch-dt30.json
node tools/level-cli.mjs run 1,21,71,72,82,105,109,116,117 --profiles all --dt 0.1   --json > /tmp/topnotch-dt01.json
for skill in 0 60 90 100; do
  node tools/level-cli.mjs run 1,71,109,116 --profiles all --skill "$skill" --json > "/tmp/topnotch-skill${skill}.json"
done
for mode in relaxed tactician; do
  node tools/level-cli.mjs run 1,71,109,116 --profiles all --ai-mode "$mode" --json > "/tmp/topnotch-mode-${mode}.json"
done
```

Vergelijk deze met de battles-0 cellen in R3/R4. Alle CLI-runs horen exit 0 te geven; dat is geen pass/fail-gate.

### R10 — Alternatieve generator-seed 12345

```bash
node --input-type=module <<'EOF'
import { generateExtraLevels } from './src/levels/generated-levels.js';
import { PROFILES, simulateLevel } from './src/core/level-runner.js';
const rows = [];
for (const level of generateExtraLevels(12345)) {
  for (const profile of PROFILES) {
    const result = simulateLevel(level, { profile, dt: 1 / 60,
      seed: level.id * 1009, skill: 30, aiMode: 'auto' });
    rows.push({ levelId: level.id, profile, won: result.won, time: result.time });
  }
}
const ids = [...new Set(rows.map((row) => row.levelId))];
console.log({ cells: rows.length, wins: rows.filter((row) => row.won).length,
  zeroWinLevels: ids.filter((id) => !rows.some((row) => row.levelId === id && row.won)),
  byProfile: Object.fromEntries(PROFILES.map((profile) => [profile,
    rows.filter((row) => row.profile === profile && row.won).length])) });
EOF
```

### R11 — Stalemate-activiteit en ownership

```bash
node --input-type=module <<'EOF'
import { LEVELS } from './src/levels/index.js';
import { simulateLevel } from './src/core/level-runner.js';
const selections = [[21,0,'rush'],[21,0,'kid'],[71,0,'careful'],[71,0,'casual'],
  [109,0,'aggressive'],[72,1,'rush'],[82,2,'rush'],[105,9,'aggressive'],[117,1,'defensive']];
for (const [id, battles, profile] of selections) {
  const level = LEVELS.find((entry) => entry.id === id);
  const result = simulateLevel(level, { profile, dt: 1 / 60,
    seed: id * 1009 + battles * 97, skill: 30, aiMode: 'auto', trace: true, traceEvery: 5 });
  const start = result.time - 60;
  const events = (result.events || []).filter((event) => event.time >= start);
  const samples = (result.samples || []).filter((sample) => sample.time >= start);
  console.log({ id, battles, profile, outcome: result.outcome, timeoutClass: result.timeoutClass,
    finalGroups: result.groups, finalStreams: result.streams.length,
    playerToggles: events.filter((e) => e.type === 'stream' && e.owner === 'player').length,
    aiToggles: events.filter((e) => e.type === 'stream' && e.owner !== 'player').length,
    captures: events.filter((e) => e.type === 'capture').length,
    ownershipMaps: new Set(samples.map((s) => JSON.stringify(s.towers.map((t) => [t.id, t.owner])))).size });
}
EOF
```

### R12 — Non-player owner in CLI-script

```bash
node tools/level-cli.mjs script 1 --script '0:e1>n2:enemy' --cap 1 --json
# Verwacht: exit 0; scriptResults[0].result='opened';
# streams bevat { from:'e1', to:'n2', owner:'enemy' }.
grep -n 'toggleStream' src/game/input.js
```

### R13 — Float cap-boundary

```bash
node --input-type=module <<'EOF'
const dt = 1 / 60;
let time = 0;
let steps = 0;
while (time < 30) { time += dt; steps++; }
console.log({ steps, time }); // 1801, 30.016666666666243
time = 0;
for (let index = 0; index < 1800; index++) time += dt;
console.log({ steps: 1800, time }); // 29.999999999999577
console.log({ browserDiagnosticSteps: Math.ceil(30 / dt) }); // 1800
EOF
```

### R14 — Browser/headless parity replay met expliciete normalisatie

Start in een aparte terminal vanuit dezelfde snapshot-root:

```bash
npm run dev -- --port 5174 --strictPort
```

Daarna in een tweede terminal, eveneens vanuit de snapshot-root
(let op: `?pip-proof=1` is sinds de diagnostics-lockdown van 2026-12-20 vereist —
de muteerbare `window.__PIP__`-proof-API is standaard productie niet meer actief):

```bash
SESSION=$(agent-browser session id --scope worktree --prefix topnotch-repro)
agent-browser --session "$SESSION" open "http://localhost:5174/?pip-proof=1"
agent-browser --session "$SESSION" eval --stdin <<'EOF'
localStorage.clear(); 'reset'
EOF
agent-browser --session "$SESSION" open "http://localhost:5174/?pip-proof=1"
agent-browser --session "$SESSION" wait --load domcontentloaded
agent-browser --session "$SESSION" wait --fn "Boolean(window.__PIP__) && window.__PIP__.mode === 'proof'"
agent-browser --session "$SESSION" eval --json --stdin <<'EOF' > /tmp/topnotch-browser.json
(async () => {
  const { toggleStream } = await import('/src/core/simulation.js');
  window.__PIP__.startLevel(0);
  const game = window.__PIP__.getGame();
  const actions = new Map([[0, ['p1','n1']], [600, ['n1','n2']], [1200, ['n2','e1']]]);
  const log = [];
  let ticks = 0;
  for (let tick = 0; tick < 3600 && game.phase === 'playing'; tick++) {
    if (actions.has(tick)) {
      const [from, to] = actions.get(tick);
      const result = toggleStream(game, from, to, 'player');
      log.push({ tick, time: game.time, from, to, owner: 'player', result: result || 'invalid' });
    }
    window.__PIP__.stepSimulation(1 / 60);
    ticks++;
  }
  return { ticks, time: game.time, phase: game.phase,
    towers: game.towers.map((t) => ({ id:t.id, owner:t.owner, troops:t.troops })),
    streams: game.streams.map((s) => ({ from:s.from, to:s.to, owner:s.owner })),
    groups: game.groups.length, log };
})()
EOF
agent-browser --session "$SESSION" errors
agent-browser --session "$SESSION" close
```

Headless tegenhanger en genormaliseerde vergelijking:

```bash
node --input-type=module <<'EOF' > /tmp/topnotch-headless.json
import { LEVELS } from './src/levels/index.js';
import { simulateLevel } from './src/core/level-runner.js';
const result = simulateLevel(LEVELS[0], {
  script: [[0,'p1','n1'], [10,'n1','n2'], [20,'n2','e1']],
  cap: 60, dt: 1/60, seed: 1009, skill: 30, aiMode: 'auto' });
console.log(JSON.stringify({ ticks:result.steps, time:result.time, phase:result.phase,
  towers:result.towers, streams:result.streams, groups:result.groups, log:result.scriptResults }, null, 2));
EOF
node - <<'NODE'
const assert = require('node:assert/strict');
const browser = require('/tmp/topnotch-browser.json').data.result;
const headless = require('/tmp/topnotch-headless.json');
const fields = ({ time, from, to, owner, result }) => ({ time, from, to, owner, result });
const normalize = (x) => ({ ...x, log: x.log.map(fields) });
assert.deepStrictEqual(normalize(browser), normalize(headless));
console.log('state + common action fields exact: true');
NODE
```

### R15 — Metadata- en Daily Mix-consumers

```bash
# Difficulty wordt in de UI getoond:
grep -n 'level\.difficulty' src/ui/ui.js
# Geen level.difficulty/aiStyle-sturing in deze live/oracle-paden:
grep -RInE 'level\.difficulty|level\.aiStyle|aiStyle' \
  src/main.js src/core/adaptive-ai.js src/core/level-runner.js \
  tools/level-cli.mjs tools/verify-levels.mjs || true
# Daily Mix-markers:
grep -RInE 'Daily Mix|dailyMix|daily-mix|dateSeed|dailyChallenge' \
  src tests tools index.html || true
# Onbewezen claim-markers:
grep -RInE 'child tested|child-friendly|rushing child|zero-loss child' src tests tools || true
```

### R16 — Family/biome/duplicaat- en generator-contractinventaris

```bash
node --input-type=module <<'EOF'
import { LEVELS } from './src/levels/index.js';
import { EXTRA_LEVELS } from './src/levels/generated-levels.js';
import { BIOME_IDS } from './src/render/biomes/biome-variants.js';
import { isEnemy } from './src/core/simulation.js';
for (let chapter = 1; chapter <= 6; chapter++) {
  const levels = LEVELS.filter((level) => level.chapter === chapter);
  console.log({ chapter, levels: levels.length,
    families: new Set(levels.map((level) => level.family)).size,
    cadenceMin: Math.min(...levels.map((level) => level.aiCadence)),
    cadenceMax: Math.max(...levels.map((level) => level.aiCadence)) });
}
console.log({ biomeCount: BIOME_IDS.length, biomeIds: BIOME_IDS });
const graphs = new Map();
for (const level of LEVELS) {
  const key = JSON.stringify({ links: level.links.map((link) => [...link].sort()).sort(),
    owners: level.towers.map((t) => [t.id,t.owner,t.troops]).sort() });
  if (!graphs.has(key)) graphs.set(key, []);
  graphs.get(key).push(level.id);
}
console.log('graph duplicates', [...graphs.values()].filter((ids) => ids.length > 1));
const neutral = [];
for (const level of EXTRA_LEVELS) for (const tower of level.towers) {
  if (tower.owner === 'neutral' && (tower.troops < 3 || tower.troops > 8)) {
    neutral.push([level.id, tower.id, tower.troops]);
  }
  if (isEnemy(tower.owner) && (tower.troops < 8 || tower.troops > 30)) {
    console.log('enemy violation', level.id, tower.id, tower.troops);
  }
}
console.log('neutral violations', neutral.length, 'levels', new Set(neutral.map((row) => row[0])).size);
const bands = { 3:[9,10], 4:[7,8], 5:[6,7], 6:[5,6] };
for (const chapter of [3,4,5,6]) {
  const levels = EXTRA_LEVELS.filter((level) => level.chapter === chapter);
  const [lo,hi] = bands[chapter];
  console.log({ chapter, expected:[lo,hi],
    actualMin:Math.min(...levels.map((l) => l.aiCadence)),
    actualMax:Math.max(...levels.map((l) => l.aiCadence)),
    average:levels.reduce((sum,l) => sum+l.aiCadence,0)/levels.length,
    outside:levels.filter((l) => l.aiCadence < lo || l.aiCadence > hi).length,
    outsideGlobal:levels.filter((l) => l.aiCadence < 4 || l.aiCadence > 10).length });
}
EOF
```

# Appendix B — Hash-manifest van de geauditeerde snapshot

```text
18b740c6950856237e46babfe8df5c9758c118c027b164b5b225751d5bfbc466  src/levels/index.js
e84a024ea4bd4cd978f42a8b3bca88c7dacc5c3d09adf082c90e04affe1a8fd6  src/levels/generated-levels.js
e7e2cdb01c8e8458e28d2e21effa671842ca9d004cee1a6cc521e3ea52356fbc  src/core/simulation.js
cc98a02b6454fe0bc90e18914e6cd5c8521025b114201db5a04c79d7037ecfb8  src/core/adaptive-ai.js
ac7b5c0d6f30888c759a6b2a853c8a8fc996d25c6fe9350274d787be39d0b869  src/core/player-model.js
bc9204d342dc1ce9b2784dc6e4ba9446a45654fc4b459f401411f746271e0aa5  src/core/level-runner.js
91f96468802e000675362919b70908f9974d90089bb5c1359fe857ca786f3ef9  src/game/input.js
d10061de540e54cbb39c7f25d0f5b911b83a11d8e0c0100b6ade7ae8d8276bb3  src/main.js
5a7da30b7537e0016193520c684abf6db97ae17078d250a8db3cfeac079c6296  src/ui/ui.js
efd788cf31b7913c7e14d5c87a7559d5d4650946886c38c45601591249ad5e4c  src/ui/locales/en.js
4e6309f7d18a17fcdd25ed1d02214136ab5897a940b37f6335feacd8028e609c  src/render/biomes/biome-variants.js
64c12a65983ca58d2aa4bab52c7e36b574ba5abc33d2ddc5f08f9a553f763e51  src/render/board/FortBatch.js
c99551b84eddb995d621faa3927cdba6b620caed84ba4ea627b0428a9067daae  tools/level-cli.mjs
b7210ef122d6d1156bbceb75c96a5bb99f15d4a06cb215d0aef30d08134d5d50  tools/verify-levels.mjs
c15d40d8e850dada12778531e62917ee5e307c3f3800de00fc13189ed900dcfe  tests/level-cli.test.js
28cb66cdc2bba973798a0de8fe54541e8b4904ea858bda97d8da398236cf2a90  tests/level-runner.test.js
e576a0c106dc35370ee99e28ab588a703737b24dbeb3896d12992ae73c274703  tests/levels.test.js
a912857c8bd8cee1dd53281d3e3dd9104d3a71d32fa77cd84fbdda4cba104f42  tests/levels-extra.test.js
79783eb68545cc90d66cf4c62dc1f769dc14a941e2d6bd3862b014aa3ea7c07e  tests/i18n.test.js
6b27284c2f4ef4ce566222944932ac3a8a14f3e431de6f4e52bdc9f319f69df0  tests/fort-habitats.test.js
576af48956056c0636ee391919828839d647f98cc7e5af34526752304bc30a6b  tests/animal-variants.test.js
c5e4bbde8b63427b3eb5ceb79f73e0084fec407e2510c30204926e3099a8e7ee  tests/cadet-clipping.test.js
96e818d34147345d16aab1489062eb2156152047bd9f225c9e20f89d7abde816  package.json
```

---

**Eindoordeel:** de gedeelde live-parity runner, deterministische 10-seed-replay en genormaliseerde browser-pariteit zijn een solide basis. De release en het bewijs eromheen zijn dat niet: rode tests, level 21 en vier verborgen seed-gaten, any-one/rush-only-blindheid, een misleidende 80/80-rushdiagnostiek, falende vroege guards en inconsistente generator-metadata moeten eerst worden herwerkt. Geen van deze metingen is een substituut voor menselijke evidence over fun of kindvriendelijkheid.
