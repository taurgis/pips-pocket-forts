# Label-camera-integratie en 16px-proof

## Scope en status

Dit rapport hoort bij de LabelBatch/atlas-route in `src/render/board/LabelBatch.js` en `src/render/board/FortBatch.js`. De opdracht was om de echte camera en viewport per frame te gebruiken, zodat het cijferdoel van 16 CSS px ook na resize, orbit en zoom klopt, zonder BoardScene zelf te wijzigen.

**Gewijzigd in deze beurt:**

- `src/render/board/LabelBatch.js`
- `src/render/board/FortBatch.js`
- `tests/label-batch.test.js`
- `tests/fort-habitats.test.js`
- `tools/label-proof.js`
- `docs/research/label-camera-integration.md`
- `docs/reference/label-camera-metrics.json`
- `docs/reference/label-camera-all-levels.json`
- `docs/reference/label-camera-before-390.png`
- `docs/reference/label-camera-after-390.png`
- `docs/reference/label-camera-after-density-390.png`
- `docs/reference/label-camera-after-desktop.png`
- `docs/reference/label-camera-zoomout-390.png`

**Niet door mij gewijzigd:** `src/render/board/BoardScene.js`, `src/main.js`, `src/styles.css` en `src/render/canvas-textures.js`. Habitatgeometry, owner kit, hit testing, clearance-metadata en disposal zijn in FortBatch niet veranderd. Bij de laatste lezing had de biome-integrator al een camera-hook en een live `labelFitExtents()` in BoardScene gezet; die regels zijn hieronder als integratiecontract beschreven, niet als mijn eigen BoardScene-wijziging weergegeven.

## 1. Geverifieerde feiten

### Implementatie

- `FortBatch` bewaart `cameraProvider`, `viewportProvider` en een statische viewport ook wanneer de label-mode wisselt tussen `sprites` en `atlas`. `_createLabelBatch()` geeft ze bij elke nieuwe atlas door.
- `LabelBatch.sync()` leest de camera en viewport bij elke sync. `pxPerWorld()` en `pxPerWorldX()` gebruiken de orthografische projectiematrix, inclusief frustum-wijzigingen en `camera.zoom`; de projectie- en world-matrices worden ververst voordat collisions en `measure()` worden berekend.
- Een dynamische viewport-provider mag een object met `width`/`height` teruggeven, inclusief BoardScene zelf. Een statische `setViewport(width, height)` blijft als fallback werken en schakelt een expliciete dynamische provider niet meer uit.
- De oude knellende `minQuadH=0.9` / `maxQuadH=2.6` is vervangen door brede veiligheidsrails `0.05` / `8`. Binnen het geteste zoombereik wordt de fit niet meer door die rails vervormd; `debugInfo().fitClamped` maakt een eventuele clamp zichtbaar.
- `DIGIT_CAP_FRACTION` is een conservatieve ondergrens van **0,40**. De predictie is daarom 16 px als ondergrens, niet een belofte dat elke glyph exact 16,00 px rastert. De echte readback meet in de definitieve runs minimaal 17 px.
- Positie-only wijzigingen zit nu in de change-key (`x/z`), zodat resize/`setPositions()` labels niet op hun oude quads laat staan. De projectie gebruikt dezelfde mesh-transform als de vertex shader. Opnieuw enable na een A/B-switch herstelt de pooled instance-count.
- De placement behoudt de bestaande expliciete **2% AABB-tolerantie** voor eigen obstacles en label-label. Alleen bij zoom-out onder 20 px/world wordt de iteration cap vergroot; normale 24–45 px/world layouts behouden de zes-staps route. Restoverlap en `unresolved` worden in `debugInfo().collision` gerapporteerd.
- *Gewijzigd (2026-12-23):* vindt een label geen vrije plek, dan dekt het liever een fort of het landschap af dan een ander getal; daarna mijdt het de knoppen (`_leastCovering`). Vroeger koos het alleen uit plekken zonder obstakel, waardoor getallen op 320×568 op elkaar stapelden (113 van de 200 levels, nu 8 met hooguit 6% van een randje; 360 en 375 px breed: geen).

### Nieuwe geëxporteerde contractwaarden

Deze waarden staan nu in `src/render/board/LabelBatch.js` en in `LABEL_CAMERA_CONTRACT`:

| Constante | Oud | Nieuw | Aanleiding |
|---|---:|---:|---|
| `REFERENCE_PX_PER_WORLD` | 15,8 | **23,66** | Bijgewerkte default-game referentie van camera-controls; alleen fallback, geen zoomgarantie. |
| `DIGIT_CAP_FRACTION` | 0,42 | **0,40** | Conservatieve rastermarge; gemeten minimum wordt daardoor 17 px in plaats van een fragiele 15/16-grens. |
| `FORT_TOP_Y` | 3,5 | **3,91** | Hoogste habitat 2,52 × capture scale 1,16 + platform 0,26 + flag top 0,72, naar boven afgerond. |
| `LABEL_ANCHOR_Y` | 7,4 | **10,0** | Zes default-staggers en margin boven de 120-level HUD-sample (max gemeten bottom 9,0704). |
| `LABEL_HALF_W` | 2,4 | **2,1** | Breedste MAX-chip plus margin; sample maximum was 1,6727. |
| `LABEL_VIEW_H` | 1,4 | **1,25** | Quad half-height plus raster/layout margin; sample maximum was 0,8213. |
| `maxDefaultStagger` | 3 (commentaar) | **6** | Gemeten default placement in de 120-level sample. |

De hogere anchor is bewust: een eerdere, kleinere schatting werd door de echte level-sample weerlegd. De live layout-extents blijven na de eerste sync leidend, vooral bij orbit en zoom.

### Browsermatrix (echte Chromium, geen browser-simulatie)

De volledige matrix staat in `docs/reference/label-camera-metrics.json`. Alle 28 configuraties zijn zonder error uitgevoerd. Elke config gebruikt de echte BoardScene/camera/renderer en drie fit/update-settlepasses.

| Arm | Cijferpixels (readback) | Digit-dekking | Draw calls |
|---|---:|---:|---:|
| Live atlas, alle levels/viewports/tiers | **17–28 CSS px**, minimum overal **17** | **100%**, 0 outside | high **47–50**, medium **46–49**, low **31–33** |
| Legacy sprites | 14–25 CSS px | 100% in deze matrix | high 54–58, medium 53–57, low 38–41 |
| Atlas met bewust losgekoppelde provider (reference) | 20–57 CSS px | 100%, maar veel te groot | high/medium/low zoals de bijbehorende scene |

De low-tier sprites-arm haalt op dense level 120 **41 calls**, boven het eerdere low-budget van 40; de atlas-arm blijft daar op **33**. De definitieve high-tier postFX-metingen zijn **50–53 calls** (level 12/120, 390×844 en 1440×900). De eerder genoemde 75 calls is in deze runs niet gereproduceerd; het gemeten maximum in de definitieve postFX-set is 53.

### Echte game met HUD en CSS-pixel-readback

Deze metingen gebruiken `window.__PIP__` op de echte gamepagina (geopend met `?pip-proof=1` — sinds de diagnostics-lockdown van 2026-12-20 is de muteerbare proof-API opt-in), met zichtbare game-UI en een labels-only `WebGLRenderTarget` op CSS-grootte. De root-probe rendert aanvullend direct de scene voor een vergelijkbare call-telling; gebruik de proof/postFX-tabel hierboven voor composer-budgetten.

| Level / viewport | Gemeten px/world | Cijferpixels | Digits gemeten | Outside | Label anchorY | Directe scene calls |
|---|---:|---:|---:|---:|---:|---:|
| Level 1, 390×844 | 24,861 | **17–20** | 5/5 | 0 | 4,535 | 42 |
| Level 120, 390×844 | 24,753 | **17–20** | 12/12 | 0 | 4,539 | 50 |
| Level 12, 1440×900 | 44,945 | **17–21** | 10/10 | 0 | 4,139 | 47 |

De root-readback gebruikt bij deze runs pixel ratio 1,25; de RT is bijvoorbeeld 390×844 terwijl de drawing buffer 487×1055 is. Daarom zijn de gerapporteerde cijferpixels CSS pixels, niet device pixels.

Camera-controls rapporteerde 24,83 / 39,95 / 23,66 px per world. De herhaalde probes in deze workspace meten 24,861 / 44,945 / 24,753 voor de hierboven genoemde level- en UI-staten. Dat zijn verschillende meetstaten; de waarden worden niet stilzwijgend aan elkaar gelijkgesteld.

### Doorlopende resize/orbit/zoom-sequentie

Dezelfde board-instantie en een dynamische viewport-provider zijn gebruikt. De predictie blijft in elke stap 16 px als conservatieve ondergrens.

| Stap | px/world | Gemeten cijfers | Dekking | Outside | Calls | Opmerking |
|---|---:|---:|---:|---|---:|---|
| Initial 390×844 | 28,86 | 17–21 | 100% | geen | 46 | own habitat/label AABB max 0 in deze proof |
| Zoom 2× | 57,71 | 17–19 | 80% | `p1` | 43 | vrije zoom kan labels buiten beeld brengen |
| Orbit na zoom | 57,71 | 17–23 | 80% | `p1`, `r2`, `r5` | 45 | geen universele zichtbaarheidsclaim |
| Zoom 0,55× na orbit | 15,87 | 17–29 | 100% | geen | 46 | cap 16, unresolved 0, label AABB max **0,91%**, live anchorY **17,51** |
| Resize desktop, dynamische provider | 44,95 | 17–21 | 100% | geen | 46 | provider blijft attached na statische resize-hook |
| Terug naar 390×844 | 28,86 | 17–21 | 100% | geen | 46 | fit herstelt correct |

### 120-level sample voor de constanten

`docs/reference/label-camera-all-levels.json` bevat alle 120 rows. De game-UI was expliciet gestart voordat de sample liep, zodat de HUD-insets niet per ongeluk nul waren.

- Minimum gemeten scale: **24,3524 px/world**.
- Maximum label bottom/anchor: **9,0704** (level 34).
- Maximum half-width: **1,6727** (level 34).
- Maximum view-height: **0,8213** (level 34).
- Outside labels: **0**.
- Unresolved AABB-cases: **2**, op **level 7 en level 30**.

Alle rows liggen boven de 20 px/world-drempel; voor deze default-sample is de definitieve conditional cap dus dezelfde zes-staps route als waarmee de constanten zijn afgeleid.

### Tests

- Gerichte label/fort/camera-tests: **38/38 pass**.
- Volledige `npm test` aan het einde: **285/285 pass**.

## 2. Exacte hook voor de biome-integrator

De minimale hook die in BoardScene moet staan is:

```js
// loadLevel(), direct na het aanmaken van this.fortBatch:
this.fortBatch.setCameraProvider(() => this.engine.camera);
this.fortBatch.setViewport(this.width, this.height);

// resize(width, height):
this.fortBatch.setViewport(width, height);
```

Bij de laatste lezing stond deze minimale vorm al in `BoardScene.js` (rond regels 445–446 en 522), geplaatst door de biome-integrator. Die regels zijn niet door mij aangepast.

Voor de nieuwe dynamische route is dit de volledige, aanbevolen vorm:

```js
// loadLevel(), direct na new FortBatch(...):
this.fortBatch.setCameraProvider(() => this.engine.camera);
this.fortBatch.setViewportProvider(() => this); // BoardScene heeft width/height

// resize(width, height): statische fallback behouden
this.fortBatch.setViewport(width, height);
```

`() => this` is bewust geen nieuwe viewport-allocatie per frame: LabelBatch leest `width` en `height` van het teruggegeven object. De statische resize-call overschrijft alleen de fallback en koppelt de dynamische provider niet los. Wie alleen de minimale hook gebruikt, krijgt ook een correcte fit zolang `resize()` de statische viewport bijwerkt.

De oude lokale BoardScene-constanten moeten door de integrator worden vervangen door de exports uit LabelBatch (of door exact dezelfde waarden):

```js
import {
  FORT_TOP_Y,
  LABEL_ANCHOR_Y,
  LABEL_HALF_W,
  LABEL_VIEW_H,
} from './LabelBatch.js';

// Verwijder de oude lokale declaraties met dezelfde namen.
// Behoud de bestaande live labelFitExtents()-route na de eerste sync.
```

Zonder deze constantenovername blijft BoardScene formeel de oude fallback 3,5 / 7,4 / 2,4 / 1,4 gebruiken vóór de eerste live layout. Dat is een integratieactie voor de BoardScene-eigenaar, bewust geen stille wijziging in dit rapport.

## 3. Open visuele risico’s en aanbevelingen (geen behaalde claims)

1. **Occlusie tussen verschillende forten is nog niet opgelost.** In de definitieve proof is `ownHabitatMax` nul, maar `allHabitatMax` loopt op tot **77,3% op 390px** en **53,5% op desktop**. De screenshots laten zien dat een chip nog een ander dak kan dekken. Een verticale all-obstacle-oplossing is echt getest en afgekeurd: die duwde labels naar/over de bovenrand. Aanbevolen volgstap: een echte 2D screen-space placement met horizontale kandidaten, veilige margins en eventueel leader lines, gevolgd door dezelfde all-fort pixel/AABB-meting.
2. **Vrije zoom/orbit kan labels buiten beeld brengen.** Bij zoom 2 en orbit is de digit-dekking 80%; de minimale 17 px geldt alleen voor de werkelijk gemeten, zichtbare digits. `label-camera-zoomout-390.png` laat bovendien de hoge stapel en restocclusie bij 0,55× zien. Voeg safe-area clamping of een expliciete offscreen-indicator toe en test dit op een fysiek telefoonformaat.
3. **Level 7 en 30 hebben nog unresolved AABB-cases in de default sample.** Maak deze twee levels vaste regressie-screenshots en los ze op met de 2D placement, niet door de tolerantie stilletjes te verhogen.
4. **Neem de hook en constanten over in BoardScene.** De exports zijn klaar, maar de oude lokale declaraties staan nog in BoardScene. Dit is de enige nog nodige integratie-stap voor de fallback- en first-frame-contractwaarden.
5. **Behoud de metingen als release-gate.** Controleer na elke placement-wijziging cijferpixels, `digitMeasurementCoverage`, `outsideViewport`, own/all occlusion, `renderer.info` per tier en postFX. De huidige call-budgetten zijn goed, maar er is geen fysieke-mobile-FPS-meting gedaan en dus geen framerate-claim.

## Evidence

- `docs/reference/label-camera-metrics.json` — matrix, sequentie, postFX, root-readbacks en limitations.
- `docs/reference/label-camera-all-levels.json` — alle 120 level-rows en sample-summary.
- `docs/reference/label-camera-before-390.png`
- `docs/reference/label-camera-after-390.png`
- `docs/reference/label-camera-after-density-390.png`
- `docs/reference/label-camera-after-desktop.png`
- `docs/reference/label-camera-zoomout-390.png`
