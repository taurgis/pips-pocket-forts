# Leesbare troepaantallen — bronnen en ontwerpgrenzen

**Datum:** 2026-12-20  
**Scope:** cijfers op forten in de WebGL-textureatlas, op mobiel en desktop.  
**Aanleiding:** gebruikersmelding “de aantallen zijn zeer onduidelijk leesbaar”.

## 1. Waargenomen probleem

De bestaande screenshots `docs/reference/label-leader-l7-390-after.png` en `label-leader-l7-desktop-after.png` tonen donkere cijfers met alleen een lichte contour op wisselende, vaak donkere achtergronden. Dat geeft een hol contour-effect en onvoldoende rust om snel te lezen.

In `src/render/board/LabelBatch.js` is de uitgangspositie:

- `targetDigitPx = 16`;
- `INK = '#173f45'` en `HALO = '#fffaf0'`;
- `drawGlyph()` gebruikt een lijn van 6 atlaseenheden maar geen opaque cijferplaat;
- cijfers hebben een tussenruimte en `fitQuadHeight()` heeft een `maxQuadH = 8`-clamp.

Dit zijn code- en beeldobservaties, nog geen meting van hoe een kind de cijfers ervaart.

## 2. Primaire bronnen

| ID | Bron | Wat de bron werkelijk zegt |
|----|------|----------------------------|
| S1 | [W3C — Understanding SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Normale tekst en **images of text** vragen 4,5:1; grote tekst vraagt 3:1. Groot is ongeveer 18 pt regulier of 14 pt bold (ongeveer 24 respectievelijk 18,5 CSS px). Opgehaald 2026-12-20. |
| S2 | [W3C — Technique G18](https://www.w3.org/WAI/WCAG22/Techniques/general/G18) | Bij een wisselende of gepatroneerde achtergrond mag de directe achtergrond rond letters worden afgeschaduwd; een halo is een expliciete techniek om het vereiste contrast te behouden. Opgehaald 2026-12-20. |
| S3 | [Apple HIG — Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | Gebruik goed leesbare groottes en gewichten; test game-tekst op elk platform en in verschillende contexten. Als tekst moeilijk leesbaar is: groter type, meer contrast of een beter leesbaar lettertype. Aangepaste lettertypen moeten ook toegankelijkheidsgedrag ondersteunen. Opgehaald 2026-12-20. |
| S4 | [Apple HIG — Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | Maak tekst/iconen verstelbaar; ideaal is vergroting tot 200%. Dikkere gewichten zijn bij kleine groottes makkelijker te lezen. Controleer contrast in lichte én donkere verschijning. Opgehaald 2026-12-20. |
| S5 | [Apple — `monospacedDigit()`](https://developer.apple.com/documentation/swiftui/view/monospaceddigit()) | Vaste cijferbreedtes maken getallen makkelijk uit te lijnen; dit heet tabular figures/numbers. Opgehaald 2026-12-20. |
| S6 | [Microsoft Learn — Figures for Latin 1](https://learn.microsoft.com/en-us/typography/develop/character-design-standards/figures) | Bij tabulaire cijfers is de advance width van elk cijfer gelijk; dat helpt bij het plaatsen van numerieke data in kolommen. Opgehaald 2026-12-20. |

Secundaire game-blogs zijn niet gebruikt als norm voor harde eisen. De bovenstaande punten zijn primaire documentatie; de toepassing op deze game is een ontwerpkeuze.

## 3. Ontwerpgrenzen voor de fix

1. **Minimaal 24 CSS px werkelijke cijferhoogte als productiedoel.** Dit is een strengere keuze voor jonge spelers, geen WCAG-wet. De meting moet de gerasterde glyphs gebruiken, niet alleen de fontconstante. Ook zoom, DPR en quality tiers mogen niet stilletjes onder dit doel zakken.
2. **Een opaque, warmwitte afgeronde plaat achter de volledige getalgroep**, met donkere `INK`-cijfers en zonder tussenruimte tussen de cijfers. De eigenaar-chip behoudt vorm + icoon + kleur; kleur blijft nooit het enige kanaal.
3. **Contrastdoel minimaal 7:1 waar haalbaar en nooit onder 4,5:1.** De bestaande kleuren `#173f45` op `#fffaf0` hebben volgens de WCAG-relatieve-luminantieformule een berekende ratio van **11,01:1**. Dat is een kleurberekening, nog geen bewijs dat elke gerasterde pixel in elke biome goed leesbaar is.
4. **Vaste cijferbreedtes en geen lay-outsprong** wanneer een aantal van 9 naar 10 of van 99 naar MAX verandert. De atlas gebruikt al vaste tegelbreedtes; dat principe blijft behouden.
5. **Geen labels verbergen of conflicttoleranties verzwakken.** Grotere platen moeten via de bestaande stricte plaatsings- en leaderroute worden opgelost. Draw calls zijn workloadtellers, geen FPS-bewijs.
6. **Aanpasbare vergroting onderzoeken.** Canvas-labels erven geen iOS Dynamic Type. Een eigen grote-cijfersmodus richting 200% is daarom een kandidaat voor de instellingen, maar we claimen die pas nadat lay-out, botsingen en tests op echte apparaten dit ondersteunen.

## 4. Verplichte verificatie

- Immutable productiebuild; geen dev-HMR als bewijs.
- Ware CSS-viewports **390×844** en **1280×800**, met vastgelegde `innerWidth`/`innerHeight`/DPR en raw drawing buffer.
- Lichte en donkere biomes; alle eigenaren; 1 cijfer, 2 cijfers en MAX; default-, zoom-out-, orbit- en pan-camera; alle kwaliteitsniveaus.
- Voor/na-pixelmetingen van glyph-hoogte en contrast tegen de directe plaatachtergrond, plus screenshots voor menselijke review.
- NL/FR/DE/EN alleen claimen voor zover daadwerkelijk getest. De standaardcap `MAX` is taal-onafhankelijk.
- Echte apparaten en een leesbaarheidstest met kinderen blijven open. Geen “kindvriendelijk bewezen”-claim op basis van code of screenshots alleen.

## 5. Relatie met andere werkstromen

De label-eigenaar werkt eerst aan deze leesbaarheid en pas daarna aan precieze component-hull anchors. De dieren- en spacing-eigenaar moet bovendien zorgen dat diertjes **overal op volle grootte** blijven, ook bij aankomst en bij het passeren van een andere hut; verkleinen is geen geaccepteerd middel om aantallen of dieren leesbaar te maken.

## 6. Gewijzigd (2026-12-25): elk getal bij zijn eigen fort

**Waargenomen:** op smalle telefoons stonden getallen op volle grootte vaak ver van hun fort of dichter bij een ander fort, zodat ze bij het verkeerde fort gelezen werden.

**Regels nu** (`LabelBatch.js`):

1. Een getal staat hooguit 32 CSS px van het gebouw van zijn fort (vlag en mast tellen niet mee). Het mag een stuk van zijn eigen dak of vlag bedekken.
2. Elk ander fort ligt minstens 1,4 keer zo ver van het midden van het getal als het eigen fort. Kan dat nergens, dan verbindt een kort lijntje het getal met zijn fort.
3. De 24 px uit §3 blijft het doel. Waar getallen zo niet bij hun fort passen, wordt het hele eiland 20 px. Past er dan precies één niet, dan wordt alleen dat getal 16 px. Alleen als ook dat niet lukt, wordt het hele eiland 16 px. Kleiner dan 24 px laat ook de ruimte tussen teken en cijfers weg. De grootte ligt vast per eiland en scherm en verandert niet tijdens het spel.

**Gemeten** over alle 200 eilanden in headless Chromium (bij de eerste versie van deze regels, met 32 px):

| Scherm | alles 24 px | alles 20 px | 20 px, één op 16 | alles 16 px |
|---|---|---|---|---|
| 320×568 | 44 | 74 | 36 | 46 |
| 375×553 | 97 | 60 | 31 | 12 |
| 667×331 | 116 | 72 | 10 | 2 |

## 7. Gewijzigd (2026-12-25): vlak tegen het eigen fort

**Waargenomen:** binnen 32 px kon een getal nog los boven zijn fort zweven of schuin aan een hoek hangen, dichter bij een ander fort dan men op het oog verwacht. Bij het groeien van 9 naar 10 versprongen getallen.

**Regels nu**, in plaats van de 32 px in §6.1:

1. Een getal staat hooguit 14 CSS px van het gebouw van zijn fort en dichter bij dat fort dan bij elk ander.
2. Het liefst recht boven, onder of naast het fort; een plek schuin aan een hoek telt als verder weg. Het eigen fort bedekken telt ook als verder weg.
3. Elk getal krijgt de ruimte van twee cijfers. Zo blijft het staan als de troepen groeien. Alleen waar forten zo dicht op elkaar staan dat dit niet past, geeft het die extra ruimte op.
4. Krijgt een getal geen goede plek, dan worden de getallen opnieuw geplaatst met dat getal eerst.
5. Pips opgevouwen kaartje houdt alleen zijn eigen hoek vrij van getallen, niet meer de hele kolom erboven.

**Gemeten** over alle 200 eilanden (`tests/fort-numbers.test.js` bewaakt regel 1 op vier telefoonmaten):

| Scherm | alles 24 px | alles 20 px | 20 px, één op 16 | alles 16 px |
|---|---|---|---|---|
| 320×568 | 10 | 148 | 27 | 15 |
| 375×667 | 143 | 56 | 1 | 0 |
| 568×320 | 60 | 137 | 2 | 1 |
| 667×375 | 160 | 40 | 0 | 0 |

Geen getal staat verder dan 14 px weg (voorheen tot meer dan 32 px). Waar forten heel dicht op elkaar staan, bedekt het getal soms meer dan de helft van zijn eigen fort: op 320×568 bij 90 van de 1473 getallen (voorheen 46), op 568×320 bij 53 (voorheen 49). Niet gemeten: echte apparaten en lezen door kinderen.
