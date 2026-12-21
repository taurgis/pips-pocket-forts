# C4/C4b/C4c repo-hygiene — service worker, precache en legacy-verwijdering

**Laatste update (C4c):** 2026-12-20T11:04:45Z  
**Huidige status:** **25 ruwe Workbox-entries / 25 unieke resources / 0 URL+revision-duplicaten**. De echte productie-offline-smoke op een read-only dist is geslaagd; browserconsole en browser-errors zijn online én offline leeg.  
**C4c validatie-snapshot:** `/tmp/c4c-final-snapshot` (vastgelegd om 2026-12-20T11:02:49.684Z)  
**Commit:** geen commit gemaakt.

## C4c — duplicate-precache-optimalisatie en strengere smoke

### 1. Besluit en gewijzigde scope

Alleen de voor deze follow-up toegestane bestanden zijn gewijzigd:

| Bestand | C4c-wijziging |
|---|---|
| `vite.config.js` | `includeAssets` verwijderd en `includeManifestIcons: false` gezet (`:16-18`). `workbox.globPatterns` is ongewijzigd en dekt nog steeds PNG en SVG (`:37-38`). |
| `tests/helpers/pwa-offline-smoke.mjs` | Ruwe manifest-parser, duplicaatassertie vóór deduplicatie, raw/unique-rapportage, echte browserconsole/page-errors en import-veilige main-guard toegevoegd. |
| `tests/repo-hygiene.test.js` | Twee tests toegevoegd voor enkelvoudige asset-injectie en raw URL+revision-duplicaten (`:58-86`). |
| `docs/research/c4-repo-hygiene.md` | Deze nieuwe meting toegevoegd; de C4b-resultaten hieronder blijven als geschiedenis bewaard. |

`main.js`, levels, `BoardScene.js`, `LabelBatch.js`, `FortBatch.js`, `src/styles.css` en `src/ui/i18n.js` zijn niet door C4c gewijzigd. De compat-lint en het browserdoel zijn niet veranderd; er is in deze follow-up geen compat-lint of CSS-herschrijving uitgevoerd.

### 2. Oorzaak: twee overlappende injectieroutes

De bevroren baseline-worker `/tmp/c4c-before-sw.js` had **31 ruwe entries, 25 unieke cache-URL’s en zes exact dubbele URL+revision-groepen**:

| Pad | Aantal | Ruwe indices |
|---|---:|---|
| `favicon.svg` | 2 | 1, 24 |
| `icons/icon-maskable-512.png` | 2 | 2, 29 |
| `icons/icon-maskable-192.png` | 2 | 3, 28 |
| `icons/icon-512.png` | 2 | 4, 27 |
| `icons/icon-192.png` | 2 | 5, 26 |
| `icons/apple-touch-icon.png` | 2 | 6, 25 |

Een diagnostische tussenbuild met alleen `includeAssets` verwijderd gaf 29 entries en vier resterende duplicaatgroepen. Die tussenmeting was niet immutable en wordt niet als eindbewijs gebruikt. Ze isoleerde wel een tweede route: VitePWA heeft standaard `includeManifestIcons = true` en voegt manifest-iconen via `additionalManifestEntries` toe. Dit staat in de geïnstalleerde dependency op `node_modules/vite-plugin-pwa/dist/index.js:71-77,103-105,125-142,806-808`.

De definitieve configuratie schakelt daarom beide extra injectieroutes uit. De bestaande Workbox-glob is de enige route die `favicon.svg` en de vijf iconen aan de precache toevoegt; de overige Workbox-instellingen zijn ongewijzigd. Een aparte padcontrole van de definitieve worker geeft voor elk van deze zes paden exact `rawCount: 1`; samen met `missingFromCache: []` en 25 gecachte resources bewijst dit dat geen image is verloren. Bewijs: `/tmp/c4c-final-assets.json`.

### 3. De smoke faalt nu op ruwe duplicaten

De belangrijkste nieuwe code-punten:

- `parseWorkboxManifest` bewaart iedere ruwe entry (smoke `:93-103`).
- `findDuplicateWorkboxEntries` groepeert op genormaliseerde **URL + revision**, niet op URL alleen (`:105-120`). Dezelfde URL met een andere revision is dus geen false positive.
- Pas daarna dedupliceert `uniqueWorkboxEntries` voor de bestaande online/cache-controles (`:122-129`).
- De smoke rapporteert `rawEntryCount`, `uniqueResources` en `duplicateEntries` (`:204-210`) en assert op `:212`:
  ```js
  assert.deepEqual(duplicateEntries, [], 'exact duplicate Workbox URL+revision entries');
  ```
- Bestaande eisen voor online resources, Cache Storage, echte offline status, rendering, page errors, rejections en mislukte resources zijn behouden.
- `agent-browser console --json` en `errors --json` leveren nu werkelijke browserdiagnostiek (`:48-65,238-245,272-275`). Console-`error`/`assert` en browser-page-errors falen; alle console-types worden gerapporteerd. De diagnostiek wordt tussen online en offline gewist zodat de twee resultaatsets afzonderlijk zijn.
- De main-guard op `:327-328` maakt parser-unit-tests mogelijk zonder per ongeluk een build of browser te starten.

#### Negatieve controle op het oude artefact

De bijgewerkte smoke is tegen een bevroren kopie van de oude 31-entry dist gedraaid, zonder opnieuw te bouwen:

```bash
cd /tmp/c4c-negative-snapshot
C4_SMOKE_PORT=5185 \
C4_SMOKE_OUTPUT=/tmp/c4c-negative-frozen-result.json \
  node tests/helpers/pwa-offline-smoke.mjs --no-build
```

**Verwacht en gemeten: exit 1.** Resultaat: `success: false`, 31 raw entries, 25 unieke resources, zes duplicaatgroepen en:

```text
AssertionError [ERR_ASSERTION]: exact duplicate Workbox URL+revision entries
```

Bewijs: `/tmp/c4c-negative-frozen-result.json`, `/tmp/c4c-negative-frozen-summary.json` en `/tmp/c4c-negative-frozen.log`.

### 4. Eenmalige build en immutable dist

De definitieve build is één keer gemaakt in `/tmp/c4c-final-snapshot`; daarna is geen tweede build voor de smoke uitgevoerd.

```text
npm run build: exit 0
60 modules transformed
built in 196ms
PWA mode: generateSW
precache: 25 entries (1500.76 KiB)
```

Direct na de build mat de nieuwe parser:

```json
{
  "rawEntryCount": 25,
  "uniqueResources": 25,
  "duplicateEntries": []
}
```

Vervolgens zijn alle write-bits van `dist` verwijderd (`chmod -R a-w dist`). De smoke draaide uitsluitend met `--no-build`.

| Immutable-controle | Voor smoke | Na smoke |
|---|---|---|
| Bestanden in dist | 32 | 32 |
| Paden met write-bit | `[]` | `[]` |
| SHA256 van gesorteerde bestands-hashmanifest | `2b83590a2d41d5819d44638765d72a01308bef259dced1b29da8bbc764b6ddc1` | `2b83590a2d41d5819d44638765d72a01308bef259dced1b29da8bbc764b6ddc1` |
| SHA256 `dist/sw.js` | `994c50192e694b5ee40bdf3fefd6c70887906b7d21f966b659b4592fa28b7ecb` | `994c50192e694b5ee40bdf3fefd6c70887906b7d21f966b659b4592fa28b7ecb` |

`cmp /tmp/c4c-dist-before.sha256 /tmp/c4c-dist-after.sha256` gaf **exit 0**. Het geteste artefact is dus niet tijdens de browsertest vervangen of gewijzigd.

Vastgelegde commando-volgorde (voor repro een **nieuwe** snapshot gebruiken; niet opnieuw bouwen in de read-only snapshot):

```bash
cd /tmp/c4c-final-snapshot
npm run build
find dist -type f -print0 | sort -z | xargs -0 sha256sum > /tmp/c4c-dist-before.sha256
chmod -R a-w dist
C4_SMOKE_PORT=5184 C4_SMOKE_OUTPUT=/tmp/c4c-offline-smoke-result.json \
  node tests/helpers/pwa-offline-smoke.mjs --no-build
find dist -type f -print0 | sort -z | xargs -0 sha256sum > /tmp/c4c-dist-after.sha256
cmp /tmp/c4c-dist-before.sha256 /tmp/c4c-dist-after.sha256
```

### 5. Finale productie-offline-meting

**Smoke exit 0** op `http://localhost:5184/` met actieve worker `http://localhost:5184/sw.js`, scope `/`.

| Controle | Exact resultaat |
|---|---|
| Ruwe manifest-entries | **25** |
| Unieke resources | **25** |
| Exacte URL+revision-duplicaten | **0** — `duplicateEntries: []` |
| Online resources | **25/25**; `onlineFailures: []` |
| Cache | `workbox-precache-v2-http://localhost:5184/`; **25/25** gecachet; `missingFromCache: []` |
| Eerste load | state `menu`; 48 calls; frame 179; 23.810 triangles |
| Eerste-load errors | `errors: []`, `rejections: []` |
| Offline reload | `onLine: false`; state `menu`; 48 calls; frame 19; 23.810 triangles |
| Offline resources/errors | `badResources: []`, `errors: []`, `rejections: []` |

#### Browserconsole

De werkelijke browserconsole was niet alleen vrij van errors, maar bevatte **geen enkel bericht**:

```json
{
  "firstLoad": {
    "console": [],
    "browserErrors": []
  },
  "offlineReload": {
    "console": [],
    "browserErrors": []
  }
}
```

Dus 0 log/info/warning/error/assert-berichten online en 0 offline; ook de afzonderlijke browser-page-errors zijn in beide fasen leeg. Ruwe meetdata staat in `/tmp/c4c-offline-smoke-result.json` en `/tmp/c4c-offline-smoke.log`.

### 6. Tests en reproduceerbaarheid

Alle finale resultaten komen uit dezelfde C4c-snapshot:

| Commando | Exact resultaat |
|---|---|
| `node --test tests/repo-hygiene.test.js` | **5/5 pass**, 0 fail; `duration_ms 55.39475` |
| Focused suite (hygiene, AI, motion, biome, cadet, audio, input) | **106/106 pass**, 0 fail; `duration_ms 3240.982583` |
| `npm test` | **289/289 pass**, 0 fail/skipped; `duration_ms 10577.596` |
| `npm run build` | **exit 0**; 25 precache-entries |
| Productie-smoke `--no-build` op read-only dist | **exit 0**; 25 raw/25 unique/0 duplicates |
| Negatieve controle oude dist | **exit 1 zoals vereist**; 31 raw/25 unique/6 duplicate groups |
| Dist hashvergelijking | **exit 0**; alle 32 bestanden identiek |

Logs en exitcodes: `/tmp/c4c-snapshot-hygiene.log`, `/tmp/c4c-focused-final.log`, `/tmp/c4c-npm-test.log`, `/tmp/c4c-build.log`, `/tmp/c4c-offline-smoke.log` en de bijbehorende `.exit`-bestanden.

**Concurrency-notitie:** `BoardScene.js` werd extern om 10:59:44Z gewijzigd, vóór de eerste C4c-config-edit om 11:00:09Z. C4c heeft dat bestand niet aangepast. De definitieve snapshot bevat de externe stand met SHA256 `8e16076ffe62a8e9ee63d9859040c1beca678c05012f91a05c5b909e4aafa863`; alle hierboven gerapporteerde tests en buildresultaten zijn aan die snapshot gebonden.

---

# C4b — historische service-worker- en legacy-metingen

**C4b afgerond:** 2026-12-20T10:53:32Z  
**Atomaire validatie-snapshot:** `/tmp/c4b-final-snapshot` (vastgelegd om 2026-12-20T10:50:31Z)  
**Pre-delete reproductie-snapshot:** `/tmp/c4b-predelete-repro`  
**C4b-resultaat:** root `sw.js` is gemoderniseerd tot een development-compatibiliteitsshim; daarna zijn **zes bewezen onbereikbare legacy-modules (848 regels) verwijderd**. De toen vereiste focused tests, volledige testsuite, productiebuild en echte productie-offline-reload zijn geslaagd.

Dit rapport vervangt de eerdere tussenstand in dit bestand die nog “0 legacy-bestanden verwijderd” meldde. Die tussenstand was correct vóór de expliciet verruimde scope voor `sw.js`, maar is nu verouderd.

## 1. Exacte wijzigingsset

| Bestand | Actie | Reden |
|---|---|---|
| `sw.js` | **Gewijzigd:** 52 → 6 regels | De oude manuele `SHELL`-precache was een tweede, verouderde offline-source-of-truth. De nieuwe shim delegeert alleen naar de gegenereerde dev-worker. |
| `src/game/render.js` | **Verwijderd** | Niet reachable vanuit main/tests/tools; ná de shim ook geen precache-referentie meer. |
| `src/game/ai.js` | **Verwijderd** | Zelfde bewijs; actieve AI is `adaptive-ai.js`. |
| `src/game/audio.js` | **Verwijderd** | Zelfde bewijs; actieve audio is `src/audio/AudioManager.js`. |
| `src/game/input.js` | **Verwijderd** | Zelfde bewijs; actieve input is `GameInput.js`. |
| `src/game/board.js` | **Verwijderd** | Zelfde bewijs; actieve board/render-route is `BoardScene.js` en zijn batches. |
| `src/game/motion.js` | **Verwijderd** | Zelfde bewijs; `animal-motion.js` is een afzonderlijk actief contract en is behouden. |
| `src/render/palette.js` | **Eerder opgeruimd, in deze follow-up ongewijzigd** | Alleen duplicate `BIOMES`/palette-`biomeForLevel` waren eerder verwijderd; `OWNER_INFO` en `ownerInfo` zijn exact behouden. |
| `tests/repo-hygiene.test.js` | **Bijgewerkt:** 3 tests | Owner-contract, shim zonder legacy-precache, en afwezig/aanwezig-bestandscontract. |
| `tests/helpers/c4-import-graph.mjs` | **Bijgewerkt** | Rapporteert naast imports ook de shim en laat bewust verwijderde kandidaten als `exists=false` zien. |
| `tests/helpers/pwa-offline-smoke.mjs` | **Nieuw** | Echte Chrome/agent-browser-test met build/preview, eerste load, manifest- en Cache Storage-controle, offline reload en render/error-asserties. |
| `docs/research/c4-repo-hygiene.md` | **Bijgewerkt** | Dit reproduceerbare eindrapport met volledige voor/na-grafen. |

`src/platform/pwa.js`, `vite.config.js`, `package.json`, levels, engine, runner, CLI en actieve gameplay/visual-modules zijn niet gewijzigd. De PWA-bestanden zijn alleen gemeten/gelezen zoals de opdracht voorschreef.

### Verwijderingsmanifest

De regels zijn gemeten in de bewaarde pre-delete bron; SHA256 identificeert exact wat is verwijderd.

| Verwijderd bestand | Regels | SHA256 |
|---|---:|---|
| `src/game/render.js` | 579 | `460dbe29fd6da84c2f25edf0f5d205f9ca0c1ae46926866f1f89ca32c7a128d4` |
| `src/game/ai.js` | 99 | `ee865b6a2ae8478284cd56b51108d969064bceecc63b21def378bc4e12477eb4` |
| `src/game/audio.js` | 69 | `862b6938a02ef0095288c2347a62c989602b9825c6d88616c4a3a5f9e66a0aae` |
| `src/game/input.js` | 44 | `91f96468802e000675362919b70908f9974d90089bb5c1359fe857ca786f3ef9` |
| `src/game/board.js` | 21 | `29a7402facc6ff21e7ff7980cf0827c891510369cb4c32b5e4e0c772e173fedc` |
| `src/game/motion.js` | 36 | `52ecd717bb022002a960dc43ede8de7d4df6d580ec90c572573b2db354a06a94` |
| **Totaal** | **848** | Manifest ook bewaard als `/tmp/c4b-deleted-files.sha256` |

Root `sw.js` ging daarnaast van 52 naar 6 regels. Hash vóór: `4e35b457a7a3eb917f053d451bd717a136c6bacb1c5832d3746ab2c5519953be`; hash ná: `a0e5e350729dbfbc83f00a5c54ac3f1863804c83741aaec76e6b0bbe112cc35e`.

De huidige shim is volledig:

```js
// Development compatibility entry for older direct `/sw.js` registrations.
// The app registers VitePWA's worker through `virtual:pwa-register` (src/platform/pwa.js).
// Development serves that generated worker at `/dev-sw.js?dev-sw`; production
// builds generate `dist/sw.js` and do not use this source file. Keep this shim
// free of a second precache manifest so there is one owner of offline policy.
importScripts('./dev-sw.js?dev-sw');
```

## 2. Wordt root `sw.js` werkelijk gebruikt?

### Meetresultaat vóór de wijziging

| Omgeving | Registratie en geserveerde bytes | Conclusie |
|---|---|---|
| Development (`http://localhost:5180/`, 10:45Z) | Actieve registratie was `http://localhost:5180/dev-sw.js?dev-sw`, scope `/`. De virtuele module wees naar dezelfde URL. Een directe GET van `/sw.js` gaf wél HTTP 200 en de oude root-bron, maar die URL stond **niet** in `getRegistrations()`. | De app gebruikte VitePWA's dev-worker, niet de root-bron. |
| Productie (`http://localhost:5181/`, 10:45Z) | Actieve registratie was `http://localhost:5181/sw.js`, scope `/`. De geserveerde bytes waren Workbox en waren byte-identiek aan de toen gebouwde `dist/sw.js`: SHA256 `8c0f6055906b55fdf4a6610d5e21189b36e56a556e877599d47c06f99a19d937`. Root-bron had hash `4e35b457…` en was dus **niet** wat op die URL werd geserveerd. | De URL `/sw.js` is in productie de door VitePWA gegenereerde worker, niet het root-bronbestand. |

Bewijsbestanden: `/tmp/c4b-dev-registration.json`, `/tmp/c4b-dev-virtual-actual.js`, `/tmp/c4b-prod-registration.json` en `/tmp/c4b-prod-served-sw.js`.

De actieve route volgt rechtstreeks uit de ongewijzigde code:

- `src/platform/pwa.js:1` importeert `registerSW` uit `virtual:pwa-register`; `src/platform/pwa.js:4-8` registreert immediate.
- `vite.config.js:11-16` configureert VitePWA met `autoUpdate` en `devOptions.enabled`.
- `vite.config.js:35-42` configureert Workbox met `navigateFallback`, `clientsClaim` en `skipWaiting`.
- De productiebuild rapporteert `mode generateSW` en schrijft `dist/sw.js` plus een Workbox-runtime.

**Besluit:** de oude root-worker was voor de huidige app overbodig. Volledig verwijderen was niet de conservatieve keuze omdat `tools/compat-lint.mjs:11-12` root `sw.js` expliciet verwacht en oudere directe `/sw.js`-registraties in development nog een compatibel entry-point kunnen gebruiken. Moderniseren tot een shim zonder eigen precache verwijdert de duplicate source-of-truth zonder dat contract te breken.

### Shim bewijs ná de wijziging

Een eerste poging vanuit de draaiende app was ongeldig als geïsoleerd shim-bewijs: `autoUpdate` herlaadt bij een workerwissel en registreert daarna opnieuw `/dev-sw.js?dev-sw`. De geldige test gebruikte daarom een **nieuwe geïsoleerde browser**, zonder ooit de app te laden, op de same-origin statische pagina `http://127.0.0.1:5183/src/platform/pwa.js`.

Gemeten om 10:52:38Z:

```json
{
  "before": [],
  "root": { "status": 200, "hasShim": true, "hasLegacyPrecache": false },
  "after": [{
    "active": { "state": "activated", "url": "http://127.0.0.1:5183/sw.js" },
    "scope": "http://127.0.0.1:5183/"
  }],
  "readyScript": "http://127.0.0.1:5183/sw.js",
  "readyState": "activated",
  "controller": "http://127.0.0.1:5183/sw.js"
}
```

Dit bewijst dat een oude directe root-registratie in development de shim succesvol installeert en activeert; een mislukte `importScripts` zou geen activated worker opleveren. Ruwe meetdata: `/tmp/c4b-dev-shim-isolated-result.raw.json`.

**Grens van het bewijs:** dit is geen claim dat development volledig offline werkt. De dev-server rapporteerde zelf `precache 1 entries (0.00 KiB)` en een lege-glob-waarschuwing. De volledige offline-claim hieronder geldt alleen voor de geteste productiebuild.

## 3. Import/reference-graaf: voor en na

### Methode

`tests/helpers/c4-import-graph.mjs` start bij:

1. `src/main.js`;
2. iedere `tests/*.test.js`;
3. ieder `.js`/`.mjs`-bestand onder `tools`.

De helper volgt statische imports, side-effect imports, re-exports en **literal** `import('...')`, recursief voor lokale JS-modules. Comments worden gemaskeerd zodat documentatie-voorbeelden geen edges worden. Packages/assets worden gemarkeerd; non-literal dynamische imports en unresolved paden worden afzonderlijk gerapporteerd in plaats van geraden. Root `sw.js` wordt afzonderlijk op `SHELL`-entries en exists-status gecontroleerd.

### Metingen

| Metric | Initieel, oude root-precache (10:44:35Z) | Net vóór delete, mét shim (10:47:43Z) | Final snapshot (10:50:45Z) |
|---|---:|---:|---:|
| Main roots / bereikbare modules | 1 / 39 | 1 / 39 | 1 / 39 |
| Test roots / bereikbare modules | 27 / 62 | 27 / 62 | 27 / 62 |
| Tool roots / bereikbare modules | 9 / 38 | 9 / 38 | 9 / 38 |
| Totale edges | 327 | 327 | 327 |
| Literal dynamische edges | 23 | 23 | 23 |
| Non-literal dynamische expressies | 0 | 0 | 0 |
| Unresolved imports | 0 | 0 | 0 |
| Root-`SHELL`-entries | 21 | **0** | **0** |
| Graaftekst regels | 433 | 406 | 406 |
| Graaftekst SHA256 | `5d802bf9873809b6f58007bea07dee5344959361089d775141f352e72288bcb7` | `12efce11304550168d89cafbae9a404abc66c3629270fd32a41490611c8c46c9` | `555ab27c3cc5815dcfbbcf9c823a518e89ee41da43226623e5203db69ec55fa3` |

De pre-delete reproductie vanuit `/tmp/c4b-predelete-repro` was **byte-for-byte identiek** aan de oorspronkelijk gemeten pre-delete graaf: beide SHA256 `12efce11304550168d89cafbae9a404abc66c3629270fd32a41490611c8c46c9`.

Vóór de shim verwees de oude root-precache naar alle zes kandidaten op `sw.js:14-19`. In de initiële graaftekst staan die op regels 384-389 en de kandidaat-kruisverwijzingen op regels 397-408. Ná de shim was `SW-PRECACHE` leeg (pre-delete graafregel 373), terwijl alle zes bestanden nog bestonden maar nergens reachable waren (regels 376-381). **Pas ná die meting zijn ze verwijderd.**

De volledige diff van net-vóór naar na verwijderen bevat uitsluitend deze zes bestaanswijzigingen; er verdwijnt geen enkele import-edge:

```diff
@@ -373,12 +373,12 @@
 SW-PRECACHE
 
 CANDIDATES
-src/game/render.js exists=true reachable={"main":false,"tests":false,"tools":false}
-src/game/ai.js exists=true reachable={"main":false,"tests":false,"tools":false}
-src/game/audio.js exists=true reachable={"main":false,"tests":false,"tools":false}
-src/game/input.js exists=true reachable={"main":false,"tests":false,"tools":false}
-src/game/board.js exists=true reachable={"main":false,"tests":false,"tools":false}
-src/game/motion.js exists=true reachable={"main":false,"tests":false,"tools":false}
+src/game/render.js exists=false reachable={"main":false,"tests":false,"tools":false}
+src/game/ai.js exists=false reachable={"main":false,"tests":false,"tools":false}
+src/game/audio.js exists=false reachable={"main":false,"tests":false,"tools":false}
+src/game/input.js exists=false reachable={"main":false,"tests":false,"tools":false}
+src/game/board.js exists=false reachable={"main":false,"tests":false,"tools":false}
+src/game/motion.js exists=false reachable={"main":false,"tests":false,"tools":false}
 src/render/animals/animal-motion.js exists=true reachable={"main":true,"tests":true,"tools":true}
```

De final-graaf bevestigt op regels 382-406 dat `animal-motion.js` en `palette.js` nog vanuit main, tests én tools reachable zijn. Actieve main-edges staan onder meer op graafregels 130, 134-136:

```text
src/main.js:6  -> src/core/adaptive-ai.js
src/main.js:10 -> src/audio/AudioManager.js
src/main.js:11 -> src/render/board/BoardScene.js
src/main.js:12 -> src/input/GameInput.js
```

De volledige 406-regelige grafen met alle bronregelnummers staan in appendix A (voor) en B (na).

### Waarom interne legacy-imports de kandidaten niet actief maken

De oude bestanden verwijzen alleen binnen de oude, onbereikbare cluster naar elkaar:

- `render.js:8` → `motion.js`, `render.js:9` → `engine.js`;
- `ai.js:10` → `engine.js`;
- `input.js:3` → `board.js`, `input.js:4` → `engine.js`.

Omdat `render.js` en `input.js` zelf geen incoming edge vanuit de gevraagde roots hebben, maken deze uitgaande edges hun cluster niet actief. Er was ná de shim ook geen precache- of andere code-referentie meer. Een naamzoektocht in `src`, `tests`, `tools`, `index.html`, `sw.js`, `vite.config.js` en `package.json` vond daarna alleen de bewuste kandidaatlijst in de nieuwe hygiene-helper/tests.

## 4. Offline-veiligheid en echte PWA-smoketest

### Uitgevoerde test

Vanuit `/tmp/c4b-final-snapshot`, ná de geslaagde build:

```bash
C4_SMOKE_OUTPUT=/tmp/c4b-offline-smoke-result.json \
  node tests/helpers/pwa-offline-smoke.mjs --no-build
```

**Exit 0.** Het script start zelf een productie-preview op poort 5182, gebruikt een eigen agent-browser-sessie en ruimt browser/server op. Zonder `--no-build` voert hetzelfde script eerst zelf `npm run build` uit.

| Controle | Exact resultaat |
|---|---|
| Actieve worker | `http://localhost:5182/sw.js`, scope `/` |
| Workbox-manifest | 31 entries, **25 unieke resources** |
| Online resource-control | 25/25 HTTP-success; `onlineFailures: []` |
| Cache Storage | 25/25 unieke resources aanwezig; `missingFromCache: []` |
| Eerste load | state `menu`; 48 render calls, frame 219, 25.377 triangles, PostFX true |
| Eerste-load fouten | `errors: []`, `rejections: []` |
| Offline reload | `navigator.onLine === false`; state opnieuw `menu` |
| Offline rendering | 48 render calls, frame 19, 23.810 triangles, PostFX true |
| Offline fouten | `badResources: []`, `errors: []`, `rejections: []` |

Ruwe meetdata: `/tmp/c4b-offline-smoke-result.json`; log en exitcode: `/tmp/c4b-offline-smoke.log` en `/tmp/c4b-offline-smoke.exit`.

De test vereist `window.__PIP__` en `getRenderInfo().calls > 0`, en registreert de applicatiestatus (in deze run telkens `menu`); een willekeurige HTML-fallback zonder werkende applicatie slaagt dus niet. Hij controleert tevens page errors, unhandled rejections en mislukte resource-responses.

### Waarom verwijdering offline veilig is

1. Productie serveert de gegenereerde `dist/sw.js`, niet de root-bron; dat is zowel vóór als na de wijziging gemeten.
2. De zes legacy-modules waren geen reachable applicatiemodule en hadden vóór verwijdering al nul precache-referenties.
3. De nieuwe root-shim heeft geen eigen cache- of precache-policy en wijzigt de productie-Workbox niet.
4. De echte productie-offline-reload laadt en rendert de applicatie met alle 25 unieke manifest-resources in Cache Storage en zonder ontbrekende of mislukte resources.
5. Oude directe development-registraties blijven via de shim werken; het actieve development- en productiepad blijft respectievelijk VitePWA dev-sw en Workbox generateSW.

### C4b-restpunt: duplicate Workbox-entries (opgelost in C4c)

De build meldt 31 entries maar er zijn 25 unieke URL’s. Extractie van de finale `dist/sw.js` toont zes **exact dubbele** entries (dezelfde URL én revision): `favicon.svg`, `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-maskable-192.png`, `icons/icon-maskable-512.png` en `icons/apple-touch-icon.png`. De dubbele entries passen bij overlap tussen `includeAssets: ['favicon.svg', 'icons/*.png']` (`vite.config.js:16`) en de brede `globPatterns` (`:36`).

Dit veroorzaakt in de gemeten test geen ontbrekende resource of offline-fout. De config is bewust niet gewijzigd omdat deze follow-up haar alleen voor service-worker-analyse toestond. Een aparte optimalisatie kan de duplicates verwijderen, maar moet daarna deze smoketest opnieuw draaien. De smoketest vergelijkt bewust unieke genormaliseerde URL’s in plaats van het ruwe entry-aantal.

## 5. Palette en actieve contracten

`src/render/palette.js` is in deze follow-up hash-identiek gebleven:

```text
0f1146e75f3469a02c5f7fda9831a708b1ab9b512a551f93f9a0dfcf8305986c
```

- `OWNER_INFO` staat ongewijzigd op `palette.js:1-7`; `ownerInfo` met neutral-fallback op `:9-11`.
- `tests/repo-hygiene.test.js:6-12,23-31` assert alle vijf exact owner-records, iedere mapping, unknown/undefined-fallback en dat alleen `OWNER_INFO`/`ownerInfo` worden geëxporteerd.
- Actieve `ownerInfo`-imports blijven onder meer op `BoardScene.js:5`, `FortBatch.js:4`, `CadetBatch.js:2`, `ArticulatedCadetBatch.js:2`, `Effects.js:4`, `LabelBatch.js:2`, `PathBatch.js:2` en `src/render/canvas-textures.js:2`.
- De actieve biome-implementatie is niet verwijderd: `biomeForLevel` staat in `src/render/biomes/biome-variants.js:485`, wordt geïmporteerd via `BoardScene.js:6-8` en gebruikt op `BoardScene.js:429`.
- `src/render/animals/animal-motion.js` is niet de verwijderde legacy `motion.js`; de final-graaf toont incoming edges vanaf `ArticulatedCadetBatch.js:18` en `animal-envelope.js:42` en paden vanuit alle drie root-groepen.

Andere behouden hashes in de final snapshot:

| Actief bestand | SHA256 |
|---|---|
| `src/render/animals/animal-motion.js` | `988edda77f99141215fb8b4dd548e34b30ef5fba1cafc74bc1d88aa4b1097af2` |
| `src/input/GameInput.js` | `25d164572b83967d092b2e4e936969e3d6178092038bc5177517f59e466bbd41` |
| `src/render/board/BoardScene.js` | `ac5aa1b0255fc5ff86fe6d4a505daebd240bf5d3d898818687f38cf418a3ae03` |
| `src/audio/AudioManager.js` | `4bf0245aabd3f81ef01e05a23726e2b07b7026321be468e43049c1e7d1ce8416` |
| `src/core/adaptive-ai.js` | `cc98a02b6454fe0bc90e18914e6cd5c8521025b114201db5a04c79d7037ecfb8` |
| `src/platform/pwa.js` | `fe1195c5c5af113f6a1770f3b9403ef8dcabe35e569f4e50cf188e0a0bdd0f7c` |
| `vite.config.js` | `fe4f78ad4eafd3108e651977ecce3ad3eeaeb97c244e23fbdc48d5e832e595c9` |

## 6. Tests, build en lint: exact resultaat

Onderstaande commando’s zijn vanuit `/tmp/c4b-final-snapshot` gedraaid om gelijktijdige wijzigingen van andere agents uit het meetresultaat te houden.

### Syntax en focused tests

```bash
node --check sw.js
node --check tests/repo-hygiene.test.js
node --check tests/helpers/c4-import-graph.mjs
node --check tests/helpers/pwa-offline-smoke.mjs

node --test tests/repo-hygiene.test.js tests/adaptive-ai.test.js \
  tests/animal-motion.test.js tests/animal-envelope.test.js \
  tests/biome-variants.test.js tests/articulated-cadet-batch.test.js \
  tests/animal-variants.test.js tests/audio.test.js tests/browser-input.test.js
```

**Exit 0 — 104 tests / 104 pass / 0 fail**, `duration_ms 3461.539334`.

Alleen de drie nieuwe hygiene-tests afzonderlijk: **3/3 pass**, `duration_ms 42.084792`.

### Volledige suite

```bash
npm test
```

**Exit 0 — 285 tests / 285 pass / 0 fail / 0 skipped**, `duration_ms 10634.699375`.

### Productiebuild

```bash
npm run build
```

**Exit 0** — 60 modules getransformeerd; built in 294 ms; PWA `mode generateSW`; **31 precache-entries (1499.29 KiB)**; `dist/sw.js`, `dist/sw.js.map` en Workbox-runtime gegenereerd. De bestaande niet-fatale waarschuwing over chunks groter dan 500 kB blijft zichtbaar.

### Compat-lint: bestaande failures, geen regressie

```bash
node tools/compat-lint.mjs
```

Deze aanvullende lint geeft **exit 1** op bestaande `src/styles.css`-regels (onder meer `inset` en flex `gap`) en `src/ui/i18n.js` (`replaceAll`). De log vóór verwijderen in `/tmp/c4-final-snapshot` en de log ná verwijderen zijn **byte-for-byte identiek**, beide 46 regels; zie `/tmp/c4b-compat-before.log` en `/tmp/c4b-compat-after.log`. Er is dus geen nieuwe compat-lintfout door deze hygiene-wijziging, maar deze bestaande lint-schuld wordt niet ten onrechte als groen gerapporteerd. Deze bestanden vielen buiten scope en zijn niet aangepast.

## 7. Reproduceerbare commando’s

### Graaf op de bewaarde voor/na-snapshots

```bash
cd /tmp/c4b-predelete-repro
node /tmp/c4b-final-snapshot/tests/helpers/c4-import-graph.mjs . /tmp/c4-repro-before
cmp /tmp/c4-repro-before.txt /tmp/c4b-graph-shim-predelete.txt

cd /tmp/c4b-final-snapshot
node tests/helpers/c4-import-graph.mjs . /tmp/c4-repro-after
cmp /tmp/c4-repro-after.txt /tmp/c4b-graph-final.txt
diff -u /tmp/c4-repro-before.txt /tmp/c4-repro-after.txt
```

Voor een nieuwe controle op de huidige working tree:

```bash
cd <repository-root>
node tests/helpers/c4-import-graph.mjs . /tmp/c4-graph-current
```

### Tests, build en productie-offline-smoke

```bash
cd /tmp/c4b-final-snapshot
node --test tests/repo-hygiene.test.js
npm test
npm run build
C4_SMOKE_OUTPUT=/tmp/c4-offline-smoke.json \
  node tests/helpers/pwa-offline-smoke.mjs --no-build
```

Voor een volledig zelfstandige smoke inclusief nieuwe build:

```bash
cd <repository-root>
C4_SMOKE_PORT=5182 C4_SMOKE_OUTPUT=/tmp/pwa-offline-smoke.json \
  node tests/helpers/pwa-offline-smoke.mjs
```

Vereisten: Node, de repo-dependencies, de globale `agent-browser`-CLI en Chrome. Poort 5182 moet vrij zijn. De smoke is bewust een afzonderlijk commando en geen standaard-`npm test`, zodat de gewone unit-suite geen globale browserdependency krijgt; `package.json` is daarom ongewijzigd.

### Development-shim zonder app-interferentie

Start eerst in een eigen terminal:

```bash
cd <repository-root>
./node_modules/.bin/vite --host 127.0.0.1 --port 5183 --strictPort --bypass-lock
```

Maak daarna een nieuwe geïsoleerde browser-sessie en open bewust **niet** de app, maar een same-origin statische module:

```bash
SESSION=$(agent-browser session id --scope worktree \
  --prefix "c4b-dev-shim-repro-$(date +%s)")
agent-browser --session "$SESSION" open http://127.0.0.1:5183/src/platform/pwa.js
cat <<'EOF' | agent-browser --session "$SESSION" eval --stdin --json
(async () => {
  const before = await navigator.serviceWorker.getRegistrations();
  const response = await fetch('/sw.js', { cache: 'no-store' });
  const source = await response.text();
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (registration.active?.scriptURL === location.origin + '/sw.js' &&
        registration.active.state === 'activated') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const ready = await navigator.serviceWorker.ready;
  return {
    beforeCount: before.length,
    rootStatus: response.status,
    hasShim: source.includes("importScripts('./dev-sw.js?dev-sw')"),
    hasLegacyPrecache: source.includes('src/game/ai.js'),
    active: ready.active?.scriptURL,
    state: ready.active?.state,
    controller: navigator.serviceWorker.controller?.scriptURL,
  };
})()
EOF
agent-browser --session "$SESSION" close
```

Verwacht: `beforeCount: 0`, HTTP 200, `hasShim: true`, `hasLegacyPrecache: false`, en active/controller `http://127.0.0.1:5183/sw.js` met state `activated`.

## 8. Scope, concurrency en grenzen

- De eerste C4b-schrijfactie was de root-shim om 10:47:39Z; de final snapshot volgde om 10:50:31Z. Geen actief sourcebestand buiten de toegestane wijzigingsset heeft in die schrijfperiode een nieuwe mtime. Andere agents wijzigden wel research/reference-documenten en `.fallow`-cachebestanden; die zijn niet door C4b aangepast en niet als validatiebasis gebruikt.
- De oudere `/tmp/c4-final-snapshot` is alleen als bewaarde legacy-bron en compat-baseline gebruikt, niet als veronderstelde schone baseline voor iedere actieve file. Bijvoorbeeld `FortBatch.js` en `levels-extra.js` hadden al externe wijzigingen vóór de C4b-schrijfperiode. Alle genoemde test- en buildresultaten zijn daarom expliciet aan de nieuwere atomaire final snapshot gebonden.
- Het verwijderingsbewijs geldt voor de volledige zichtbare repo-routes die zijn doorzocht en voor de gemeten app. Er wordt geen onbewezen claim gedaan over onbekende externe clients die ooit rechtstreeks een verwijderde source-URL zouden hebben gebruikt. De openbare worker-entry `/sw.js` is juist bewaard als development-shim.
- De productie-offline-test dekt eerste load, precache, Cache Storage en één echte offline reload in Chrome. Ze is geen uitputtend bewijs voor iedere browser, ieder device of iedere toekomstige build; voer het script bij PWA-/buildwijzigingen opnieuw uit.
- Er zijn geen claims over gameplay, fun of child-friendly gedrag in dit hygiene-rapport.

---

# Appendix A — Volledige import/reference-graaf VÓÓR verwijdering

Bron: `/tmp/c4b-graph-shim-predelete.txt`, 406 regels, SHA256 `12efce11304550168d89cafbae9a404abc66c3629270fd32a41490611c8c46c9`. Dit is de staat **met de nieuwe shim en vóór het verwijderen van de zes bestanden**. De reproductie `/tmp/c4b-graph-predelete-repro.txt` is byte-identiek.

<details><summary>Toon de volledige 406-regelige voor-graaf</summary>

```text
ROOT-GROUP main roots=1 reachable=39
  ROOT src/main.js
ROOT-GROUP tests roots=27 reachable=62
  ROOT tests/adaptive-ai.test.js
  ROOT tests/animal-envelope.test.js
  ROOT tests/animal-motion.test.js
  ROOT tests/animal-rig.test.js
  ROOT tests/animal-variants.test.js
  ROOT tests/articulated-cadet-batch.test.js
  ROOT tests/audio.test.js
  ROOT tests/biome-geometry.test.js
  ROOT tests/biome-integration.test.js
  ROOT tests/biome-variants.test.js
  ROOT tests/browser-input.test.js
  ROOT tests/cadet-clearance-sweep.test.js
  ROOT tests/cadet-clipping.test.js
  ROOT tests/camera-fit.test.js
  ROOT tests/engine.test.js
  ROOT tests/fort-habitats.test.js
  ROOT tests/i18n.test.js
  ROOT tests/label-batch.test.js
  ROOT tests/level-cli.test.js
  ROOT tests/level-runner.test.js
  ROOT tests/levels-extra.test.js
  ROOT tests/levels.test.js
  ROOT tests/particle-budget.test.js
  ROOT tests/quality.test.js
  ROOT tests/repo-hygiene.test.js
  ROOT tests/ui-targets.test.js
  ROOT tests/verify-levels.test.js
ROOT-GROUP tools roots=9 reachable=38
  ROOT tools/animation-envelope-metrics.mjs
  ROOT tools/animation-envelope-sweep.mjs
  ROOT tools/cadet-clearance-sweep.mjs
  ROOT tools/compat-lint.mjs
  ROOT tools/label-proof.js
  ROOT tools/level-cli.mjs
  ROOT tools/postfx-ab.mjs
  ROOT tools/postfx-probe.js
  ROOT tools/verify-levels.mjs

EDGES
src/render/Engine.js:1 -> three [static,external; main]
src/engine/Entity.js:1 -> three [static,external; main,tests,tools]
src/render/PostFX.js:1 -> three/addons/postprocessing/EffectComposer.js [static,external; main,tools]
src/render/PostFX.js:2 -> three/addons/postprocessing/RenderPass.js [static,external; main,tools]
src/render/PostFX.js:3 -> three/addons/postprocessing/OutputPass.js [static,external; main,tools]
src/render/PostFX.js:4 -> three/addons/postprocessing/ShaderPass.js [static,external; main,tools]
src/render/PostFX.js:5 -> three/addons/shaders/FXAAShader.js [static,external; main,tools]
src/render/canvas-textures.js:1 -> three [static,external; main,tests,tools]
src/render/canvas-textures.js:2 -> src/render/palette.js [static; main,tests,tools]
src/core/adaptive-ai.js:2 -> src/core/simulation.js [static; main,tests,tools]
src/render/animals/animal-envelope.js:39 -> src/render/animals/animal-variants.js [static; tests,tools]
src/render/animals/animal-envelope.js:40 -> src/render/animals/animal-rig-data.js [static; tests,tools]
src/render/animals/animal-envelope.js:41 -> src/render/animals/animal-rig.js [static; tests,tools]
src/render/animals/animal-envelope.js:42 -> src/render/animals/animal-motion.js [static; tests,tools]
src/render/animals/animal-envelope.js:43 -> src/render/animals/cadet-spatial.js [static; tests,tools]
src/render/animals/animal-envelope.js:44 -> src/render/animals/animal-envelope-data.js [static; tests,tools]
src/render/animals/animal-motion.js:34 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/animal-rig.js:1 -> three [static,external; main,tests,tools]
src/render/animals/animal-rig.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/animals/animal-rig.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/animal-rig.js:4 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/animal-variants.js:1 -> three [static,external; main,tests,tools]
src/render/animals/animal-variants.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:1 -> three [static,external; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:4 -> src/render/animals/CadetBatch.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:5 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:10 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:11 -> src/render/animals/animal-rig.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:18 -> src/render/animals/animal-motion.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:19 -> src/render/animals/animal-envelope-data.js [static; main,tests,tools]
src/render/biomes/biome-features.js:16 -> three [static,external; main,tests,tools]
src/render/biomes/biome-features.js:17 -> src/render/biomes/biome-geometry.js [static; main,tests,tools]
src/render/biomes/biome-geometry.js:21 -> three [static,external; main,tests,tools]
src/render/biomes/biome-geometry.js:22 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/BoardScene.js:1 -> three [static,external; main,tests,tools]
src/render/board/BoardScene.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/BoardScene.js:3 -> src/engine/Entity.js [static; main,tests,tools]
src/render/board/BoardScene.js:4 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/BoardScene.js:5 -> src/render/palette.js [static; main,tests,tools]
src/render/board/BoardScene.js:6 -> src/render/biomes/biome-variants.js [static; main,tests,tools]
src/render/board/BoardScene.js:9 -> src/render/biomes/biome-geometry.js [static; main,tests,tools]
src/render/board/BoardScene.js:10 -> src/render/biomes/biome-features.js [static; main,tests,tools]
src/render/board/BoardScene.js:11 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/board/BoardScene.js:12 -> src/render/board/FortBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:13 -> src/render/board/PathBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:14 -> src/render/animals/CadetBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:15 -> src/render/animals/ArticulatedCadetBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:16 -> src/render/board/Effects.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:1 -> three [static,external; main,tests,tools]
src/render/animals/CadetBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:11 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/render/board/Effects.js:1 -> three [static,external; main,tests,tools]
src/render/board/Effects.js:2 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/Effects.js:3 -> src/render/QualityManager.js [static; main,tests,tools]
src/render/board/Effects.js:4 -> src/render/palette.js [static; main,tests,tools]
src/render/board/FortBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/FortBatch.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/FortBatch.js:3 -> three [static,external; main,tests,tools]
src/render/board/FortBatch.js:4 -> src/render/palette.js [static; main,tests,tools]
src/render/board/FortBatch.js:5 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/FortBatch.js:6 -> src/render/board/LabelBatch.js [static; main,tests,tools]
src/render/board/FortBatch.js:7 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/input/GameInput.js:1 -> three [static,external; main,tests]
src/input/GameInput.js:2 -> src/core/simulation.js [static; main,tests]
src/render/board/LabelBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/LabelBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/core/level-runner.js:8 -> src/core/simulation.js [static; tests,tools]
src/core/level-runner.js:12 -> src/core/adaptive-ai.js [static; tests,tools]
src/core/level-runner.js:13 -> src/core/player-model.js [static; tests,tools]
src/render/board/PathBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/PathBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/board/PathBatch.js:3 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/ui/i18n.js:1 -> src/ui/locales/nl.js [static; main,tests]
src/ui/i18n.js:2 -> src/ui/locales/fr.js [static; main,tests]
src/ui/i18n.js:3 -> src/ui/locales/de.js [static; main,tests]
src/ui/i18n.js:4 -> src/ui/locales/en.js [static; main,tests]
src/ui/i18n.js:5 -> src/levels/index.js [static; main,tests]
src/levels/generated-levels.js:30 -> src/ui/locales/en.js [static; main,tests,tools]
src/levels/index.js:19 -> src/levels/generated-levels.js [static; main,tests,tools]
src/main.js:1 -> @fontsource-variable/bricolage-grotesque [static,external; main]
src/main.js:2 -> @fontsource-variable/manrope [static,external; main]
src/main.js:3 -> src/styles.css [static,asset; main]
src/main.js:4 -> src/levels/index.js [static; main]
src/main.js:5 -> src/core/simulation.js [static; main]
src/main.js:6 -> src/core/adaptive-ai.js [static; main]
src/main.js:7 -> src/core/player-model.js [static; main]
src/main.js:8 -> src/render/Engine.js [static; main]
src/main.js:9 -> src/render/QualityManager.js [static; main]
src/main.js:10 -> src/audio/AudioManager.js [static; main]
src/main.js:11 -> src/render/board/BoardScene.js [static; main]
src/main.js:12 -> src/input/GameInput.js [static; main]
src/main.js:13 -> src/ui/ui.js [static; main]
src/main.js:14 -> src/platform/store.js [static; main]
src/main.js:15 -> src/ui/i18n.js [static; main]
src/main.js:16 -> src/platform/pwa.js [static; main]
src/main.js:17 -> src/audio/speech.js [static; main]
src/main.js:279 -> src/render/PostFX.js [dynamic; main]
src/platform/pwa.js:1 -> virtual:pwa-register [static,external; main]
src/audio/speech.js:1 -> src/ui/i18n.js [static; main]
src/platform/store.js:1 -> src/core/player-model.js [static; main]
src/platform/store.js:2 -> src/levels/index.js [static; main]
src/ui/ui.js:1 -> src/ui/i18n.js [static; main]
src/ui/ui.js:2 -> src/levels/index.js [static; main]
tests/adaptive-ai.test.js:1 -> node:test [static,external; tests]
tests/adaptive-ai.test.js:2 -> node:assert/strict [static,external; tests]
tests/adaptive-ai.test.js:3 -> src/core/simulation.js [static; tests]
tests/adaptive-ai.test.js:6 -> src/core/player-model.js [static; tests]
tests/adaptive-ai.test.js:9 -> src/core/adaptive-ai.js [static; tests]
tests/animal-envelope.test.js:1 -> node:test [static,external; tests]
tests/animal-envelope.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-envelope.test.js:3 -> three [static,external; tests]
tests/animal-envelope.test.js:4 -> src/render/animals/animal-envelope-data.js [static; tests]
tests/animal-envelope.test.js:5 -> src/render/animals/animal-envelope.js [static; tests]
tests/animal-envelope.test.js:14 -> src/render/animals/animal-rig.js [static; tests]
tests/animal-envelope.test.js:15 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-envelope.test.js:16 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-envelope.test.js:17 -> src/render/animals/cadet-spatial.js [static; tests]
tests/animal-envelope.test.js:18 -> src/render/animals/animal-motion.js [static; tests]
tests/animal-envelope.test.js:19 -> src/render/animals/CadetBatch.js [static; tests]
tests/animal-envelope.test.js:20 -> src/render/animals/ArticulatedCadetBatch.js [static; tests]
tests/animal-motion.test.js:1 -> node:test [static,external; tests]
tests/animal-motion.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-motion.test.js:3 -> node:fs [static,external; tests]
tests/animal-motion.test.js:4 -> src/render/animals/animal-motion.js [static; tests]
tests/animal-motion.test.js:24 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-rig.test.js:1 -> node:test [static,external; tests]
tests/animal-rig.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-rig.test.js:3 -> three [static,external; tests]
tests/animal-rig.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-rig.test.js:5 -> src/render/animals/cadet-spatial.js [static; tests]
tests/animal-rig.test.js:6 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-rig.test.js:7 -> src/render/animals/animal-rig.js [static; tests]
tests/animal-variants.test.js:1 -> node:test [static,external; tests]
tests/animal-variants.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-variants.test.js:3 -> three [static,external; tests]
tests/animal-variants.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-variants.test.js:21 -> src/render/animals/CadetBatch.js [static; tests]
tests/animal-variants.test.js:22 -> src/levels/index.js [static; tests]
tests/animal-variants.test.js:23 -> src/render/palette.js [static; tests]
tests/articulated-cadet-batch.test.js:1 -> node:test [static,external; tests]
tests/articulated-cadet-batch.test.js:2 -> node:assert/strict [static,external; tests]
tests/articulated-cadet-batch.test.js:3 -> three [static,external; tests]
tests/articulated-cadet-batch.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/articulated-cadet-batch.test.js:5 -> src/render/animals/CadetBatch.js [static; tests]
tests/articulated-cadet-batch.test.js:6 -> src/render/animals/cadet-spatial.js [static; tests]
tests/articulated-cadet-batch.test.js:7 -> src/render/palette.js [static; tests]
tests/articulated-cadet-batch.test.js:8 -> src/render/animals/ArticulatedCadetBatch.js [static; tests]
tests/audio.test.js:1 -> node:test [static,external; tests]
tests/audio.test.js:2 -> node:assert/strict [static,external; tests]
tests/audio.test.js:3 -> src/audio/AudioManager.js [static; tests]
tests/biome-geometry.test.js:1 -> node:test [static,external; tests]
tests/biome-geometry.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-geometry.test.js:3 -> node:fs [static,external; tests]
tests/biome-geometry.test.js:4 -> three [static,external; tests]
tests/biome-geometry.test.js:27 -> src/render/biomes/biome-geometry.js [dynamic; tests]
tests/biome-geometry.test.js:30 -> src/render/biomes/biome-features.js [dynamic; tests]
tests/biome-geometry.test.js:31 -> src/render/biomes/biome-variants.js [dynamic; tests]
tests/biome-geometry.test.js:32 -> src/render/QualityManager.js [dynamic; tests]
tests/biome-geometry.test.js:33 -> src/render/canvas-textures.js [dynamic; tests]
tests/biome-integration.test.js:1 -> node:test [static,external; tests]
tests/biome-integration.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-integration.test.js:3 -> three [static,external; tests]
tests/biome-integration.test.js:26 -> src/render/board/BoardScene.js [dynamic; tests]
tests/biome-integration.test.js:27 -> src/render/QualityManager.js [dynamic; tests]
tests/biome-integration.test.js:28 -> src/render/biomes/biome-variants.js [dynamic; tests]
tests/biome-integration.test.js:29 -> src/core/simulation.js [dynamic; tests]
tests/biome-integration.test.js:30 -> src/render/animals/animal-variants.js [dynamic; tests]
tests/biome-variants.test.js:1 -> node:test [static,external; tests]
tests/biome-variants.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-variants.test.js:3 -> node:fs [static,external; tests]
tests/biome-variants.test.js:4 -> src/render/biomes/biome-variants.js [static; tests]
tests/biome-variants.test.js:17 -> src/render/QualityManager.js [static; tests]
tests/biome-variants.test.js:18 -> src/render/biomes/biome-features.js [static; tests]
tests/browser-input.test.js:6 -> node:test [static,external; tests]
tests/browser-input.test.js:7 -> node:assert/strict [static,external; tests]
tests/browser-input.test.js:8 -> three [static,external; tests]
tests/browser-input.test.js:9 -> src/input/GameInput.js [static; tests]
tests/browser-input.test.js:10 -> src/core/simulation.js [static; tests]
tests/cadet-clearance-sweep.test.js:1 -> node:test [static,external; tests]
tests/cadet-clearance-sweep.test.js:2 -> node:assert/strict [static,external; tests]
tests/cadet-clearance-sweep.test.js:3 -> three [static,external; tests]
tests/cadet-clearance-sweep.test.js:4 -> src/render/animals/CadetBatch.js [static; tests]
tests/cadet-clearance-sweep.test.js:5 -> src/render/board/PathBatch.js [static; tests]
tests/cadet-clearance-sweep.test.js:6 -> src/levels/index.js [static; tests]
tests/cadet-clearance-sweep.test.js:7 -> src/render/animals/animal-variants.js [static; tests]
tests/cadet-clearance-sweep.test.js:8 -> tools/cadet-clearance-sweep.mjs [static; tests]
tests/cadet-clearance-sweep.test.js:9 -> src/render/animals/cadet-spatial.js [static; tests]
tests/cadet-clipping.test.js:1 -> node:test [static,external; tests]
tests/cadet-clipping.test.js:2 -> node:assert/strict [static,external; tests]
tests/cadet-clipping.test.js:3 -> three [static,external; tests]
tests/cadet-clipping.test.js:4 -> src/render/animals/CadetBatch.js [static; tests]
tests/cadet-clipping.test.js:5 -> src/render/board/PathBatch.js [static; tests]
tests/cadet-clipping.test.js:6 -> src/render/animals/cadet-spatial.js [static; tests]
tests/cadet-clipping.test.js:48 -> src/render/animals/animal-variants.js [static; tests]
tests/cadet-clipping.test.js:57 -> src/render/board/FortBatch.js [static; tests]
tests/cadet-clipping.test.js:58 -> src/render/palette.js [static; tests]
tests/camera-fit.test.js:7 -> node:test [static,external; tests]
tests/camera-fit.test.js:8 -> node:assert/strict [static,external; tests]
tests/camera-fit.test.js:9 -> three [static,external; tests]
tests/camera-fit.test.js:29 -> src/render/board/BoardScene.js [dynamic; tests]
tests/camera-fit.test.js:30 -> src/render/QualityManager.js [dynamic; tests]
tests/engine.test.js:1 -> node:test [static,external; tests]
tests/engine.test.js:2 -> node:assert/strict [static,external; tests]
tests/engine.test.js:3 -> src/core/simulation.js [static; tests]
tests/fort-habitats.test.js:1 -> node:test [static,external; tests]
tests/fort-habitats.test.js:2 -> node:assert/strict [static,external; tests]
tests/fort-habitats.test.js:3 -> three [static,external; tests]
tests/fort-habitats.test.js:27 -> src/render/board/FortBatch.js [dynamic; tests]
tests/fort-habitats.test.js:28 -> src/render/animals/CadetBatch.js [dynamic; tests]
tests/fort-habitats.test.js:37 -> src/render/animals/animal-variants.js [dynamic; tests]
tests/fort-habitats.test.js:47 -> src/render/animals/cadet-spatial.js [dynamic; tests]
tests/fort-habitats.test.js:48 -> src/render/QualityManager.js [dynamic; tests]
tests/fort-habitats.test.js:49 -> src/render/palette.js [dynamic; tests]
tests/fort-habitats.test.js:50 -> src/levels/index.js [dynamic; tests]
tests/i18n.test.js:1 -> node:test [static,external; tests]
tests/i18n.test.js:2 -> node:assert/strict [static,external; tests]
tests/i18n.test.js:3 -> src/ui/locales/nl.js [static; tests]
tests/i18n.test.js:4 -> src/ui/locales/fr.js [static; tests]
tests/i18n.test.js:5 -> src/ui/locales/de.js [static; tests]
tests/i18n.test.js:6 -> src/ui/locales/en.js [static; tests]
tests/i18n.test.js:7 -> src/levels/index.js [static; tests]
tests/i18n.test.js:10 -> src/ui/i18n.js [dynamic; tests]
tests/label-batch.test.js:1 -> node:test [static,external; tests]
tests/label-batch.test.js:2 -> node:assert/strict [static,external; tests]
tests/label-batch.test.js:3 -> three [static,external; tests]
tests/label-batch.test.js:28 -> src/render/board/LabelBatch.js [dynamic; tests]
tests/level-cli.test.js:1 -> node:test [static,external; tests]
tests/level-cli.test.js:2 -> node:assert/strict [static,external; tests]
tests/level-cli.test.js:3 -> node:child_process [static,external; tests]
tests/level-cli.test.js:4 -> node:fs [static,external; tests]
tests/level-cli.test.js:5 -> node:os [static,external; tests]
tests/level-cli.test.js:6 -> node:path [static,external; tests]
tests/level-cli.test.js:7 -> node:url [static,external; tests]
tests/level-runner.test.js:1 -> node:test [static,external; tests]
tests/level-runner.test.js:2 -> node:assert/strict [static,external; tests]
tests/level-runner.test.js:3 -> src/levels/index.js [static; tests]
tests/level-runner.test.js:4 -> src/core/level-runner.js [static; tests]
tests/levels-extra.test.js:13 -> node:test [static,external; tests]
tests/levels-extra.test.js:14 -> node:assert/strict [static,external; tests]
tests/levels-extra.test.js:15 -> src/levels/generated-levels.js [static; tests]
tests/levels-extra.test.js:18 -> src/core/level-runner.js [static; tests]
tests/levels-extra.test.js:19 -> src/core/simulation.js [static; tests]
tests/levels-extra.test.js:20 -> src/ui/locales/en.js [static; tests]
tests/levels.test.js:1 -> node:test [static,external; tests]
tests/levels.test.js:2 -> node:assert/strict [static,external; tests]
tests/levels.test.js:3 -> node:fs [static,external; tests]
tests/levels.test.js:4 -> src/levels/index.js [static; tests]
tests/levels.test.js:8 -> src/levels/generated-levels.js [static; tests]
tests/levels.test.js:9 -> src/core/simulation.js [static; tests]
tests/particle-budget.test.js:1 -> node:test [static,external; tests]
tests/particle-budget.test.js:2 -> node:assert/strict [static,external; tests]
tests/particle-budget.test.js:3 -> three [static,external; tests]
tests/particle-budget.test.js:4 -> src/render/board/Effects.js [static; tests]
tests/particle-budget.test.js:5 -> src/render/QualityManager.js [static; tests]
tests/particle-budget.test.js:6 -> src/render/biomes/biome-variants.js [static; tests]
tests/quality.test.js:1 -> node:test [static,external; tests]
tests/quality.test.js:2 -> node:assert/strict [static,external; tests]
tests/quality.test.js:3 -> src/render/QualityManager.js [static; tests]
tests/repo-hygiene.test.js:1 -> node:test [static,external; tests]
tests/repo-hygiene.test.js:2 -> node:assert/strict [static,external; tests]
tests/repo-hygiene.test.js:3 -> node:fs [static,external; tests]
tests/repo-hygiene.test.js:4 -> src/render/palette.js [static; tests]
tests/ui-targets.test.js:6 -> node:test [static,external; tests]
tests/ui-targets.test.js:7 -> node:assert/strict [static,external; tests]
tests/ui-targets.test.js:8 -> node:fs [static,external; tests]
tests/verify-levels.test.js:1 -> node:test [static,external; tests]
tests/verify-levels.test.js:2 -> node:assert/strict [static,external; tests]
tests/verify-levels.test.js:3 -> node:child_process [static,external; tests]
tests/verify-levels.test.js:4 -> node:fs [static,external; tests]
tests/verify-levels.test.js:5 -> node:url [static,external; tests]
tools/animation-envelope-metrics.mjs:28 -> node:fs [static,external; tools]
tools/animation-envelope-metrics.mjs:29 -> node:url [static,external; tools]
tools/animation-envelope-metrics.mjs:30 -> three [static,external; tools]
tools/animation-envelope-metrics.mjs:31 -> src/render/animals/CadetBatch.js [static; tools]
tools/animation-envelope-metrics.mjs:32 -> src/levels/index.js [static; tools]
tools/animation-envelope-metrics.mjs:33 -> src/render/animals/animal-variants.js [static; tools]
tools/animation-envelope-metrics.mjs:34 -> src/render/animals/animal-rig.js [static; tools]
tools/animation-envelope-metrics.mjs:35 -> src/render/animals/animal-rig-data.js [static; tools]
tools/animation-envelope-metrics.mjs:36 -> src/render/animals/cadet-spatial.js [static; tools]
tools/animation-envelope-metrics.mjs:41 -> src/render/animals/animal-envelope.js [static; tools]
tools/animation-envelope-sweep.mjs:12 -> node:fs [static,external; tools]
tools/animation-envelope-sweep.mjs:13 -> node:url [static,external; tools]
tools/animation-envelope-sweep.mjs:14 -> src/render/animals/animal-rig-data.js [static; tools]
tools/animation-envelope-sweep.mjs:15 -> src/render/animals/animal-variants.js [static; tools]
tools/animation-envelope-sweep.mjs:16 -> src/render/animals/animal-rig.js [static; tools]
tools/animation-envelope-sweep.mjs:17 -> src/render/animals/animal-envelope.js [static; tools]
tools/animation-envelope-sweep.mjs:18 -> src/render/animals/cadet-spatial.js [static; tools]
tools/cadet-clearance-sweep.mjs:27 -> node:crypto [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:28 -> node:fs [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:29 -> node:url [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:30 -> three [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:31 -> src/render/animals/ArticulatedCadetBatch.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:32 -> src/levels/index.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:33 -> src/render/animals/animal-variants.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:34 -> src/render/animals/animal-envelope-data.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:35 -> src/render/animals/animal-rig-data.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:36 -> src/render/animals/cadet-spatial.js [static; tests,tools]
tools/compat-lint.mjs:4 -> node:fs [static,external; tools]
tools/compat-lint.mjs:5 -> node:path [static,external; tools]
tools/compat-lint.mjs:6 -> node:url [static,external; tools]
tools/label-proof.js:11 -> @fontsource-variable/bricolage-grotesque [static,external; tools]
tools/label-proof.js:12 -> @fontsource-variable/manrope [static,external; tools]
tools/label-proof.js:13 -> three [static,external; tools]
tools/label-proof.js:14 -> src/render/board/BoardScene.js [static; tools]
tools/label-proof.js:15 -> src/render/QualityManager.js [static; tools]
tools/label-proof.js:16 -> src/levels/index.js [static; tools]
tools/label-proof.js:17 -> src/core/simulation.js [static; tools]
tools/label-proof.js:18 -> src/render/board/FortBatch.js [static; tools]
tools/label-proof.js:19 -> src/render/board/LabelBatch.js [static; tools]
tools/label-proof.js:44 -> src/render/PostFX.js [dynamic; tools]
tools/level-cli.mjs:9 -> node:fs [static,external; tools]
tools/level-cli.mjs:10 -> src/levels/index.js [static; tools]
tools/level-cli.mjs:11 -> src/core/level-runner.js [static; tools]
tools/postfx-ab.mjs:12 -> node:child_process [static,external; tools]
tools/postfx-ab.mjs:13 -> node:crypto [static,external; tools]
tools/postfx-ab.mjs:14 -> node:fs [static,external; tools]
tools/postfx-ab.mjs:15 -> node:fs/promises [static,external; tools]
tools/postfx-ab.mjs:16 -> node:http [static,external; tools]
tools/postfx-ab.mjs:17 -> node:os [static,external; tools]
tools/postfx-ab.mjs:18 -> node:path [static,external; tools]
tools/postfx-ab.mjs:19 -> node:url [static,external; tools]
tools/verify-levels.mjs:32 -> src/core/simulation.js [static; tools]
tools/verify-levels.mjs:36 -> src/levels/index.js [static; tools]
tools/verify-levels.mjs:37 -> src/core/level-runner.js [static; tools]

DYNAMIC-EXPRESSIONS

SW-PRECACHE

CANDIDATES
src/game/render.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/game/ai.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/game/audio.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/game/input.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/game/board.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/game/motion.js exists=true reachable={"main":false,"tests":false,"tools":false}
src/render/animals/animal-motion.js exists=true reachable={"main":true,"tests":true,"tools":true}
  IN src/render/animals/animal-envelope.js:42 [static; tests,tools]
  IN src/render/animals/ArticulatedCadetBatch.js:18 [static; main,tests,tools]
  IN tests/animal-envelope.test.js:18 [static; tests]
  IN tests/animal-motion.test.js:4 [static; tests]
  PATH main: src/main.js -> src/render/board/BoardScene.js -> src/render/animals/ArticulatedCadetBatch.js -> src/render/animals/animal-motion.js
  PATH tests: tests/animal-envelope.test.js -> src/render/animals/animal-motion.js
  PATH tools: tools/animation-envelope-metrics.mjs -> src/render/animals/animal-envelope.js -> src/render/animals/animal-motion.js
src/render/palette.js exists=true reachable={"main":true,"tests":true,"tools":true}
  IN src/render/canvas-textures.js:2 [static; main,tests,tools]
  IN src/render/animals/ArticulatedCadetBatch.js:2 [static; main,tests,tools]
  IN src/render/board/BoardScene.js:5 [static; main,tests,tools]
  IN src/render/animals/CadetBatch.js:2 [static; main,tests,tools]
  IN src/render/board/Effects.js:4 [static; main,tests,tools]
  IN src/render/board/FortBatch.js:4 [static; main,tests,tools]
  IN src/render/board/LabelBatch.js:2 [static; main,tests,tools]
  IN src/render/board/PathBatch.js:2 [static; main,tests,tools]
  IN tests/animal-variants.test.js:23 [static; tests]
  IN tests/articulated-cadet-batch.test.js:7 [static; tests]
  IN tests/cadet-clipping.test.js:58 [static; tests]
  IN tests/fort-habitats.test.js:49 [dynamic; tests]
  IN tests/repo-hygiene.test.js:4 [static; tests]
  PATH main: src/main.js -> src/render/board/BoardScene.js -> src/render/palette.js
  PATH tests: tests/animal-variants.test.js -> src/render/palette.js
  PATH tools: tools/animation-envelope-metrics.mjs -> src/render/animals/CadetBatch.js -> src/render/palette.js
```
</details>

# Appendix B — Volledige import/reference-graaf NA verwijdering

Bron: `/tmp/c4b-graph-final.txt`, 406 regels, SHA256 `555ab27c3cc5815dcfbbcf9c823a518e89ee41da43226623e5203db69ec55fa3`. JSON-data staat in `/tmp/c4b-graph-final.json` met SHA256 `e782e2cb9346393b61cedaa2f4a6d9a1640d387ff6762cee173f35ac48197360`.

<details><summary>Toon de volledige 406-regelige na-graaf</summary>

```text
ROOT-GROUP main roots=1 reachable=39
  ROOT src/main.js
ROOT-GROUP tests roots=27 reachable=62
  ROOT tests/adaptive-ai.test.js
  ROOT tests/animal-envelope.test.js
  ROOT tests/animal-motion.test.js
  ROOT tests/animal-rig.test.js
  ROOT tests/animal-variants.test.js
  ROOT tests/articulated-cadet-batch.test.js
  ROOT tests/audio.test.js
  ROOT tests/biome-geometry.test.js
  ROOT tests/biome-integration.test.js
  ROOT tests/biome-variants.test.js
  ROOT tests/browser-input.test.js
  ROOT tests/cadet-clearance-sweep.test.js
  ROOT tests/cadet-clipping.test.js
  ROOT tests/camera-fit.test.js
  ROOT tests/engine.test.js
  ROOT tests/fort-habitats.test.js
  ROOT tests/i18n.test.js
  ROOT tests/label-batch.test.js
  ROOT tests/level-cli.test.js
  ROOT tests/level-runner.test.js
  ROOT tests/levels-extra.test.js
  ROOT tests/levels.test.js
  ROOT tests/particle-budget.test.js
  ROOT tests/quality.test.js
  ROOT tests/repo-hygiene.test.js
  ROOT tests/ui-targets.test.js
  ROOT tests/verify-levels.test.js
ROOT-GROUP tools roots=9 reachable=38
  ROOT tools/animation-envelope-metrics.mjs
  ROOT tools/animation-envelope-sweep.mjs
  ROOT tools/cadet-clearance-sweep.mjs
  ROOT tools/compat-lint.mjs
  ROOT tools/label-proof.js
  ROOT tools/level-cli.mjs
  ROOT tools/postfx-ab.mjs
  ROOT tools/postfx-probe.js
  ROOT tools/verify-levels.mjs

EDGES
src/render/Engine.js:1 -> three [static,external; main]
src/engine/Entity.js:1 -> three [static,external; main,tests,tools]
src/render/PostFX.js:1 -> three/addons/postprocessing/EffectComposer.js [static,external; main,tools]
src/render/PostFX.js:2 -> three/addons/postprocessing/RenderPass.js [static,external; main,tools]
src/render/PostFX.js:3 -> three/addons/postprocessing/OutputPass.js [static,external; main,tools]
src/render/PostFX.js:4 -> three/addons/postprocessing/ShaderPass.js [static,external; main,tools]
src/render/PostFX.js:5 -> three/addons/shaders/FXAAShader.js [static,external; main,tools]
src/render/canvas-textures.js:1 -> three [static,external; main,tests,tools]
src/render/canvas-textures.js:2 -> src/render/palette.js [static; main,tests,tools]
src/core/adaptive-ai.js:2 -> src/core/simulation.js [static; main,tests,tools]
src/render/animals/animal-envelope.js:39 -> src/render/animals/animal-variants.js [static; tests,tools]
src/render/animals/animal-envelope.js:40 -> src/render/animals/animal-rig-data.js [static; tests,tools]
src/render/animals/animal-envelope.js:41 -> src/render/animals/animal-rig.js [static; tests,tools]
src/render/animals/animal-envelope.js:42 -> src/render/animals/animal-motion.js [static; tests,tools]
src/render/animals/animal-envelope.js:43 -> src/render/animals/cadet-spatial.js [static; tests,tools]
src/render/animals/animal-envelope.js:44 -> src/render/animals/animal-envelope-data.js [static; tests,tools]
src/render/animals/animal-motion.js:34 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/animal-rig.js:1 -> three [static,external; main,tests,tools]
src/render/animals/animal-rig.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/animals/animal-rig.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/animal-rig.js:4 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/animal-variants.js:1 -> three [static,external; main,tests,tools]
src/render/animals/animal-variants.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:1 -> three [static,external; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:4 -> src/render/animals/CadetBatch.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:5 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:10 -> src/render/animals/animal-rig-data.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:11 -> src/render/animals/animal-rig.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:18 -> src/render/animals/animal-motion.js [static; main,tests,tools]
src/render/animals/ArticulatedCadetBatch.js:19 -> src/render/animals/animal-envelope-data.js [static; main,tests,tools]
src/render/biomes/biome-features.js:16 -> three [static,external; main,tests,tools]
src/render/biomes/biome-features.js:17 -> src/render/biomes/biome-geometry.js [static; main,tests,tools]
src/render/biomes/biome-geometry.js:21 -> three [static,external; main,tests,tools]
src/render/biomes/biome-geometry.js:22 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/BoardScene.js:1 -> three [static,external; main,tests,tools]
src/render/board/BoardScene.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/BoardScene.js:3 -> src/engine/Entity.js [static; main,tests,tools]
src/render/board/BoardScene.js:4 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/BoardScene.js:5 -> src/render/palette.js [static; main,tests,tools]
src/render/board/BoardScene.js:6 -> src/render/biomes/biome-variants.js [static; main,tests,tools]
src/render/board/BoardScene.js:9 -> src/render/biomes/biome-geometry.js [static; main,tests,tools]
src/render/board/BoardScene.js:10 -> src/render/biomes/biome-features.js [static; main,tests,tools]
src/render/board/BoardScene.js:11 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/board/BoardScene.js:12 -> src/render/board/FortBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:13 -> src/render/board/PathBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:14 -> src/render/animals/CadetBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:15 -> src/render/animals/ArticulatedCadetBatch.js [static; main,tests,tools]
src/render/board/BoardScene.js:16 -> src/render/board/Effects.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:1 -> three [static,external; main,tests,tools]
src/render/animals/CadetBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:3 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/render/animals/CadetBatch.js:11 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/render/board/Effects.js:1 -> three [static,external; main,tests,tools]
src/render/board/Effects.js:2 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/Effects.js:3 -> src/render/QualityManager.js [static; main,tests,tools]
src/render/board/Effects.js:4 -> src/render/palette.js [static; main,tests,tools]
src/render/board/FortBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/FortBatch.js:2 -> three/addons/utils/BufferGeometryUtils.js [static,external; main,tests,tools]
src/render/board/FortBatch.js:3 -> three [static,external; main,tests,tools]
src/render/board/FortBatch.js:4 -> src/render/palette.js [static; main,tests,tools]
src/render/board/FortBatch.js:5 -> src/render/canvas-textures.js [static; main,tests,tools]
src/render/board/FortBatch.js:6 -> src/render/board/LabelBatch.js [static; main,tests,tools]
src/render/board/FortBatch.js:7 -> src/render/animals/animal-variants.js [static; main,tests,tools]
src/input/GameInput.js:1 -> three [static,external; main,tests]
src/input/GameInput.js:2 -> src/core/simulation.js [static; main,tests]
src/render/board/LabelBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/LabelBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/core/level-runner.js:8 -> src/core/simulation.js [static; tests,tools]
src/core/level-runner.js:12 -> src/core/adaptive-ai.js [static; tests,tools]
src/core/level-runner.js:13 -> src/core/player-model.js [static; tests,tools]
src/render/board/PathBatch.js:1 -> three [static,external; main,tests,tools]
src/render/board/PathBatch.js:2 -> src/render/palette.js [static; main,tests,tools]
src/render/board/PathBatch.js:3 -> src/render/animals/cadet-spatial.js [static; main,tests,tools]
src/ui/i18n.js:1 -> src/ui/locales/nl.js [static; main,tests]
src/ui/i18n.js:2 -> src/ui/locales/fr.js [static; main,tests]
src/ui/i18n.js:3 -> src/ui/locales/de.js [static; main,tests]
src/ui/i18n.js:4 -> src/ui/locales/en.js [static; main,tests]
src/ui/i18n.js:5 -> src/levels/index.js [static; main,tests]
src/levels/generated-levels.js:30 -> src/ui/locales/en.js [static; main,tests,tools]
src/levels/index.js:19 -> src/levels/generated-levels.js [static; main,tests,tools]
src/main.js:1 -> @fontsource-variable/bricolage-grotesque [static,external; main]
src/main.js:2 -> @fontsource-variable/manrope [static,external; main]
src/main.js:3 -> src/styles.css [static,asset; main]
src/main.js:4 -> src/levels/index.js [static; main]
src/main.js:5 -> src/core/simulation.js [static; main]
src/main.js:6 -> src/core/adaptive-ai.js [static; main]
src/main.js:7 -> src/core/player-model.js [static; main]
src/main.js:8 -> src/render/Engine.js [static; main]
src/main.js:9 -> src/render/QualityManager.js [static; main]
src/main.js:10 -> src/audio/AudioManager.js [static; main]
src/main.js:11 -> src/render/board/BoardScene.js [static; main]
src/main.js:12 -> src/input/GameInput.js [static; main]
src/main.js:13 -> src/ui/ui.js [static; main]
src/main.js:14 -> src/platform/store.js [static; main]
src/main.js:15 -> src/ui/i18n.js [static; main]
src/main.js:16 -> src/platform/pwa.js [static; main]
src/main.js:17 -> src/audio/speech.js [static; main]
src/main.js:279 -> src/render/PostFX.js [dynamic; main]
src/platform/pwa.js:1 -> virtual:pwa-register [static,external; main]
src/audio/speech.js:1 -> src/ui/i18n.js [static; main]
src/platform/store.js:1 -> src/core/player-model.js [static; main]
src/platform/store.js:2 -> src/levels/index.js [static; main]
src/ui/ui.js:1 -> src/ui/i18n.js [static; main]
src/ui/ui.js:2 -> src/levels/index.js [static; main]
tests/adaptive-ai.test.js:1 -> node:test [static,external; tests]
tests/adaptive-ai.test.js:2 -> node:assert/strict [static,external; tests]
tests/adaptive-ai.test.js:3 -> src/core/simulation.js [static; tests]
tests/adaptive-ai.test.js:6 -> src/core/player-model.js [static; tests]
tests/adaptive-ai.test.js:9 -> src/core/adaptive-ai.js [static; tests]
tests/animal-envelope.test.js:1 -> node:test [static,external; tests]
tests/animal-envelope.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-envelope.test.js:3 -> three [static,external; tests]
tests/animal-envelope.test.js:4 -> src/render/animals/animal-envelope-data.js [static; tests]
tests/animal-envelope.test.js:5 -> src/render/animals/animal-envelope.js [static; tests]
tests/animal-envelope.test.js:14 -> src/render/animals/animal-rig.js [static; tests]
tests/animal-envelope.test.js:15 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-envelope.test.js:16 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-envelope.test.js:17 -> src/render/animals/cadet-spatial.js [static; tests]
tests/animal-envelope.test.js:18 -> src/render/animals/animal-motion.js [static; tests]
tests/animal-envelope.test.js:19 -> src/render/animals/CadetBatch.js [static; tests]
tests/animal-envelope.test.js:20 -> src/render/animals/ArticulatedCadetBatch.js [static; tests]
tests/animal-motion.test.js:1 -> node:test [static,external; tests]
tests/animal-motion.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-motion.test.js:3 -> node:fs [static,external; tests]
tests/animal-motion.test.js:4 -> src/render/animals/animal-motion.js [static; tests]
tests/animal-motion.test.js:24 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-rig.test.js:1 -> node:test [static,external; tests]
tests/animal-rig.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-rig.test.js:3 -> three [static,external; tests]
tests/animal-rig.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-rig.test.js:5 -> src/render/animals/cadet-spatial.js [static; tests]
tests/animal-rig.test.js:6 -> src/render/animals/animal-rig-data.js [static; tests]
tests/animal-rig.test.js:7 -> src/render/animals/animal-rig.js [static; tests]
tests/animal-variants.test.js:1 -> node:test [static,external; tests]
tests/animal-variants.test.js:2 -> node:assert/strict [static,external; tests]
tests/animal-variants.test.js:3 -> three [static,external; tests]
tests/animal-variants.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/animal-variants.test.js:21 -> src/render/animals/CadetBatch.js [static; tests]
tests/animal-variants.test.js:22 -> src/levels/index.js [static; tests]
tests/animal-variants.test.js:23 -> src/render/palette.js [static; tests]
tests/articulated-cadet-batch.test.js:1 -> node:test [static,external; tests]
tests/articulated-cadet-batch.test.js:2 -> node:assert/strict [static,external; tests]
tests/articulated-cadet-batch.test.js:3 -> three [static,external; tests]
tests/articulated-cadet-batch.test.js:4 -> src/render/animals/animal-variants.js [static; tests]
tests/articulated-cadet-batch.test.js:5 -> src/render/animals/CadetBatch.js [static; tests]
tests/articulated-cadet-batch.test.js:6 -> src/render/animals/cadet-spatial.js [static; tests]
tests/articulated-cadet-batch.test.js:7 -> src/render/palette.js [static; tests]
tests/articulated-cadet-batch.test.js:8 -> src/render/animals/ArticulatedCadetBatch.js [static; tests]
tests/audio.test.js:1 -> node:test [static,external; tests]
tests/audio.test.js:2 -> node:assert/strict [static,external; tests]
tests/audio.test.js:3 -> src/audio/AudioManager.js [static; tests]
tests/biome-geometry.test.js:1 -> node:test [static,external; tests]
tests/biome-geometry.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-geometry.test.js:3 -> node:fs [static,external; tests]
tests/biome-geometry.test.js:4 -> three [static,external; tests]
tests/biome-geometry.test.js:27 -> src/render/biomes/biome-geometry.js [dynamic; tests]
tests/biome-geometry.test.js:30 -> src/render/biomes/biome-features.js [dynamic; tests]
tests/biome-geometry.test.js:31 -> src/render/biomes/biome-variants.js [dynamic; tests]
tests/biome-geometry.test.js:32 -> src/render/QualityManager.js [dynamic; tests]
tests/biome-geometry.test.js:33 -> src/render/canvas-textures.js [dynamic; tests]
tests/biome-integration.test.js:1 -> node:test [static,external; tests]
tests/biome-integration.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-integration.test.js:3 -> three [static,external; tests]
tests/biome-integration.test.js:26 -> src/render/board/BoardScene.js [dynamic; tests]
tests/biome-integration.test.js:27 -> src/render/QualityManager.js [dynamic; tests]
tests/biome-integration.test.js:28 -> src/render/biomes/biome-variants.js [dynamic; tests]
tests/biome-integration.test.js:29 -> src/core/simulation.js [dynamic; tests]
tests/biome-integration.test.js:30 -> src/render/animals/animal-variants.js [dynamic; tests]
tests/biome-variants.test.js:1 -> node:test [static,external; tests]
tests/biome-variants.test.js:2 -> node:assert/strict [static,external; tests]
tests/biome-variants.test.js:3 -> node:fs [static,external; tests]
tests/biome-variants.test.js:4 -> src/render/biomes/biome-variants.js [static; tests]
tests/biome-variants.test.js:17 -> src/render/QualityManager.js [static; tests]
tests/biome-variants.test.js:18 -> src/render/biomes/biome-features.js [static; tests]
tests/browser-input.test.js:6 -> node:test [static,external; tests]
tests/browser-input.test.js:7 -> node:assert/strict [static,external; tests]
tests/browser-input.test.js:8 -> three [static,external; tests]
tests/browser-input.test.js:9 -> src/input/GameInput.js [static; tests]
tests/browser-input.test.js:10 -> src/core/simulation.js [static; tests]
tests/cadet-clearance-sweep.test.js:1 -> node:test [static,external; tests]
tests/cadet-clearance-sweep.test.js:2 -> node:assert/strict [static,external; tests]
tests/cadet-clearance-sweep.test.js:3 -> three [static,external; tests]
tests/cadet-clearance-sweep.test.js:4 -> src/render/animals/CadetBatch.js [static; tests]
tests/cadet-clearance-sweep.test.js:5 -> src/render/board/PathBatch.js [static; tests]
tests/cadet-clearance-sweep.test.js:6 -> src/levels/index.js [static; tests]
tests/cadet-clearance-sweep.test.js:7 -> src/render/animals/animal-variants.js [static; tests]
tests/cadet-clearance-sweep.test.js:8 -> tools/cadet-clearance-sweep.mjs [static; tests]
tests/cadet-clearance-sweep.test.js:9 -> src/render/animals/cadet-spatial.js [static; tests]
tests/cadet-clipping.test.js:1 -> node:test [static,external; tests]
tests/cadet-clipping.test.js:2 -> node:assert/strict [static,external; tests]
tests/cadet-clipping.test.js:3 -> three [static,external; tests]
tests/cadet-clipping.test.js:4 -> src/render/animals/CadetBatch.js [static; tests]
tests/cadet-clipping.test.js:5 -> src/render/board/PathBatch.js [static; tests]
tests/cadet-clipping.test.js:6 -> src/render/animals/cadet-spatial.js [static; tests]
tests/cadet-clipping.test.js:48 -> src/render/animals/animal-variants.js [static; tests]
tests/cadet-clipping.test.js:57 -> src/render/board/FortBatch.js [static; tests]
tests/cadet-clipping.test.js:58 -> src/render/palette.js [static; tests]
tests/camera-fit.test.js:7 -> node:test [static,external; tests]
tests/camera-fit.test.js:8 -> node:assert/strict [static,external; tests]
tests/camera-fit.test.js:9 -> three [static,external; tests]
tests/camera-fit.test.js:29 -> src/render/board/BoardScene.js [dynamic; tests]
tests/camera-fit.test.js:30 -> src/render/QualityManager.js [dynamic; tests]
tests/engine.test.js:1 -> node:test [static,external; tests]
tests/engine.test.js:2 -> node:assert/strict [static,external; tests]
tests/engine.test.js:3 -> src/core/simulation.js [static; tests]
tests/fort-habitats.test.js:1 -> node:test [static,external; tests]
tests/fort-habitats.test.js:2 -> node:assert/strict [static,external; tests]
tests/fort-habitats.test.js:3 -> three [static,external; tests]
tests/fort-habitats.test.js:27 -> src/render/board/FortBatch.js [dynamic; tests]
tests/fort-habitats.test.js:28 -> src/render/animals/CadetBatch.js [dynamic; tests]
tests/fort-habitats.test.js:37 -> src/render/animals/animal-variants.js [dynamic; tests]
tests/fort-habitats.test.js:47 -> src/render/animals/cadet-spatial.js [dynamic; tests]
tests/fort-habitats.test.js:48 -> src/render/QualityManager.js [dynamic; tests]
tests/fort-habitats.test.js:49 -> src/render/palette.js [dynamic; tests]
tests/fort-habitats.test.js:50 -> src/levels/index.js [dynamic; tests]
tests/i18n.test.js:1 -> node:test [static,external; tests]
tests/i18n.test.js:2 -> node:assert/strict [static,external; tests]
tests/i18n.test.js:3 -> src/ui/locales/nl.js [static; tests]
tests/i18n.test.js:4 -> src/ui/locales/fr.js [static; tests]
tests/i18n.test.js:5 -> src/ui/locales/de.js [static; tests]
tests/i18n.test.js:6 -> src/ui/locales/en.js [static; tests]
tests/i18n.test.js:7 -> src/levels/index.js [static; tests]
tests/i18n.test.js:10 -> src/ui/i18n.js [dynamic; tests]
tests/label-batch.test.js:1 -> node:test [static,external; tests]
tests/label-batch.test.js:2 -> node:assert/strict [static,external; tests]
tests/label-batch.test.js:3 -> three [static,external; tests]
tests/label-batch.test.js:28 -> src/render/board/LabelBatch.js [dynamic; tests]
tests/level-cli.test.js:1 -> node:test [static,external; tests]
tests/level-cli.test.js:2 -> node:assert/strict [static,external; tests]
tests/level-cli.test.js:3 -> node:child_process [static,external; tests]
tests/level-cli.test.js:4 -> node:fs [static,external; tests]
tests/level-cli.test.js:5 -> node:os [static,external; tests]
tests/level-cli.test.js:6 -> node:path [static,external; tests]
tests/level-cli.test.js:7 -> node:url [static,external; tests]
tests/level-runner.test.js:1 -> node:test [static,external; tests]
tests/level-runner.test.js:2 -> node:assert/strict [static,external; tests]
tests/level-runner.test.js:3 -> src/levels/index.js [static; tests]
tests/level-runner.test.js:4 -> src/core/level-runner.js [static; tests]
tests/levels-extra.test.js:13 -> node:test [static,external; tests]
tests/levels-extra.test.js:14 -> node:assert/strict [static,external; tests]
tests/levels-extra.test.js:15 -> src/levels/generated-levels.js [static; tests]
tests/levels-extra.test.js:18 -> src/core/level-runner.js [static; tests]
tests/levels-extra.test.js:19 -> src/core/simulation.js [static; tests]
tests/levels-extra.test.js:20 -> src/ui/locales/en.js [static; tests]
tests/levels.test.js:1 -> node:test [static,external; tests]
tests/levels.test.js:2 -> node:assert/strict [static,external; tests]
tests/levels.test.js:3 -> node:fs [static,external; tests]
tests/levels.test.js:4 -> src/levels/index.js [static; tests]
tests/levels.test.js:8 -> src/levels/generated-levels.js [static; tests]
tests/levels.test.js:9 -> src/core/simulation.js [static; tests]
tests/particle-budget.test.js:1 -> node:test [static,external; tests]
tests/particle-budget.test.js:2 -> node:assert/strict [static,external; tests]
tests/particle-budget.test.js:3 -> three [static,external; tests]
tests/particle-budget.test.js:4 -> src/render/board/Effects.js [static; tests]
tests/particle-budget.test.js:5 -> src/render/QualityManager.js [static; tests]
tests/particle-budget.test.js:6 -> src/render/biomes/biome-variants.js [static; tests]
tests/quality.test.js:1 -> node:test [static,external; tests]
tests/quality.test.js:2 -> node:assert/strict [static,external; tests]
tests/quality.test.js:3 -> src/render/QualityManager.js [static; tests]
tests/repo-hygiene.test.js:1 -> node:test [static,external; tests]
tests/repo-hygiene.test.js:2 -> node:assert/strict [static,external; tests]
tests/repo-hygiene.test.js:3 -> node:fs [static,external; tests]
tests/repo-hygiene.test.js:4 -> src/render/palette.js [static; tests]
tests/ui-targets.test.js:6 -> node:test [static,external; tests]
tests/ui-targets.test.js:7 -> node:assert/strict [static,external; tests]
tests/ui-targets.test.js:8 -> node:fs [static,external; tests]
tests/verify-levels.test.js:1 -> node:test [static,external; tests]
tests/verify-levels.test.js:2 -> node:assert/strict [static,external; tests]
tests/verify-levels.test.js:3 -> node:child_process [static,external; tests]
tests/verify-levels.test.js:4 -> node:fs [static,external; tests]
tests/verify-levels.test.js:5 -> node:url [static,external; tests]
tools/animation-envelope-metrics.mjs:28 -> node:fs [static,external; tools]
tools/animation-envelope-metrics.mjs:29 -> node:url [static,external; tools]
tools/animation-envelope-metrics.mjs:30 -> three [static,external; tools]
tools/animation-envelope-metrics.mjs:31 -> src/render/animals/CadetBatch.js [static; tools]
tools/animation-envelope-metrics.mjs:32 -> src/levels/index.js [static; tools]
tools/animation-envelope-metrics.mjs:33 -> src/render/animals/animal-variants.js [static; tools]
tools/animation-envelope-metrics.mjs:34 -> src/render/animals/animal-rig.js [static; tools]
tools/animation-envelope-metrics.mjs:35 -> src/render/animals/animal-rig-data.js [static; tools]
tools/animation-envelope-metrics.mjs:36 -> src/render/animals/cadet-spatial.js [static; tools]
tools/animation-envelope-metrics.mjs:41 -> src/render/animals/animal-envelope.js [static; tools]
tools/animation-envelope-sweep.mjs:12 -> node:fs [static,external; tools]
tools/animation-envelope-sweep.mjs:13 -> node:url [static,external; tools]
tools/animation-envelope-sweep.mjs:14 -> src/render/animals/animal-rig-data.js [static; tools]
tools/animation-envelope-sweep.mjs:15 -> src/render/animals/animal-variants.js [static; tools]
tools/animation-envelope-sweep.mjs:16 -> src/render/animals/animal-rig.js [static; tools]
tools/animation-envelope-sweep.mjs:17 -> src/render/animals/animal-envelope.js [static; tools]
tools/animation-envelope-sweep.mjs:18 -> src/render/animals/cadet-spatial.js [static; tools]
tools/cadet-clearance-sweep.mjs:27 -> node:crypto [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:28 -> node:fs [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:29 -> node:url [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:30 -> three [static,external; tests,tools]
tools/cadet-clearance-sweep.mjs:31 -> src/render/animals/ArticulatedCadetBatch.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:32 -> src/levels/index.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:33 -> src/render/animals/animal-variants.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:34 -> src/render/animals/animal-envelope-data.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:35 -> src/render/animals/animal-rig-data.js [static; tests,tools]
tools/cadet-clearance-sweep.mjs:36 -> src/render/animals/cadet-spatial.js [static; tests,tools]
tools/compat-lint.mjs:4 -> node:fs [static,external; tools]
tools/compat-lint.mjs:5 -> node:path [static,external; tools]
tools/compat-lint.mjs:6 -> node:url [static,external; tools]
tools/label-proof.js:11 -> @fontsource-variable/bricolage-grotesque [static,external; tools]
tools/label-proof.js:12 -> @fontsource-variable/manrope [static,external; tools]
tools/label-proof.js:13 -> three [static,external; tools]
tools/label-proof.js:14 -> src/render/board/BoardScene.js [static; tools]
tools/label-proof.js:15 -> src/render/QualityManager.js [static; tools]
tools/label-proof.js:16 -> src/levels/index.js [static; tools]
tools/label-proof.js:17 -> src/core/simulation.js [static; tools]
tools/label-proof.js:18 -> src/render/board/FortBatch.js [static; tools]
tools/label-proof.js:19 -> src/render/board/LabelBatch.js [static; tools]
tools/label-proof.js:44 -> src/render/PostFX.js [dynamic; tools]
tools/level-cli.mjs:9 -> node:fs [static,external; tools]
tools/level-cli.mjs:10 -> src/levels/index.js [static; tools]
tools/level-cli.mjs:11 -> src/core/level-runner.js [static; tools]
tools/postfx-ab.mjs:12 -> node:child_process [static,external; tools]
tools/postfx-ab.mjs:13 -> node:crypto [static,external; tools]
tools/postfx-ab.mjs:14 -> node:fs [static,external; tools]
tools/postfx-ab.mjs:15 -> node:fs/promises [static,external; tools]
tools/postfx-ab.mjs:16 -> node:http [static,external; tools]
tools/postfx-ab.mjs:17 -> node:os [static,external; tools]
tools/postfx-ab.mjs:18 -> node:path [static,external; tools]
tools/postfx-ab.mjs:19 -> node:url [static,external; tools]
tools/verify-levels.mjs:32 -> src/core/simulation.js [static; tools]
tools/verify-levels.mjs:36 -> src/levels/index.js [static; tools]
tools/verify-levels.mjs:37 -> src/core/level-runner.js [static; tools]

DYNAMIC-EXPRESSIONS

SW-PRECACHE

CANDIDATES
src/game/render.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/game/ai.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/game/audio.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/game/input.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/game/board.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/game/motion.js exists=false reachable={"main":false,"tests":false,"tools":false}
src/render/animals/animal-motion.js exists=true reachable={"main":true,"tests":true,"tools":true}
  IN src/render/animals/animal-envelope.js:42 [static; tests,tools]
  IN src/render/animals/ArticulatedCadetBatch.js:18 [static; main,tests,tools]
  IN tests/animal-envelope.test.js:18 [static; tests]
  IN tests/animal-motion.test.js:4 [static; tests]
  PATH main: src/main.js -> src/render/board/BoardScene.js -> src/render/animals/ArticulatedCadetBatch.js -> src/render/animals/animal-motion.js
  PATH tests: tests/animal-envelope.test.js -> src/render/animals/animal-motion.js
  PATH tools: tools/animation-envelope-metrics.mjs -> src/render/animals/animal-envelope.js -> src/render/animals/animal-motion.js
src/render/palette.js exists=true reachable={"main":true,"tests":true,"tools":true}
  IN src/render/canvas-textures.js:2 [static; main,tests,tools]
  IN src/render/animals/ArticulatedCadetBatch.js:2 [static; main,tests,tools]
  IN src/render/board/BoardScene.js:5 [static; main,tests,tools]
  IN src/render/animals/CadetBatch.js:2 [static; main,tests,tools]
  IN src/render/board/Effects.js:4 [static; main,tests,tools]
  IN src/render/board/FortBatch.js:4 [static; main,tests,tools]
  IN src/render/board/LabelBatch.js:2 [static; main,tests,tools]
  IN src/render/board/PathBatch.js:2 [static; main,tests,tools]
  IN tests/animal-variants.test.js:23 [static; tests]
  IN tests/articulated-cadet-batch.test.js:7 [static; tests]
  IN tests/cadet-clipping.test.js:58 [static; tests]
  IN tests/fort-habitats.test.js:49 [dynamic; tests]
  IN tests/repo-hygiene.test.js:4 [static; tests]
  PATH main: src/main.js -> src/render/board/BoardScene.js -> src/render/palette.js
  PATH tests: tests/animal-variants.test.js -> src/render/palette.js
  PATH tools: tools/animation-envelope-metrics.mjs -> src/render/animals/CadetBatch.js -> src/render/palette.js
```
</details>

**Einde rapport.** De graafbestanden bevatten bronregelnummers bij iedere edge; de kandidaatsectie staat in beide grafen op regels 375-406.
