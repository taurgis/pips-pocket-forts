# Ouderhoek, ouderlijke poort en vriendelijk stoppen (december 2026)

Doel: een "Grown-ups corner" met speeltijdlimiet, pauzeherinnering, moeilijkheid, back-up/reset, licenties en een discrete steunknop, **zonder** accounts, tracking of netwerk. Alle copy in NL/FR/DE/EN. Gemarkeerd als **[S]** (bron) of **[Rec]** (onze keuze).

## Bronnen

| ID | Bron | Wat we eruit gebruiken |
| --- | --- | --- |
| P1 | Apple, Parental gates: <https://developer.apple.com/app-store/parental-gates/> | Een poort is een taak op volwassen niveau (bv. rekensom of vraag) vóór je verder mag; bedoeld om aankopen en links naar buiten te blokkeren. |
| P2 | Apple, App Review Guidelines (1.3 Kids Category, 5.1.4 Kids): <https://developer.apple.com/app-store/review/guidelines/> | Kids-apps: geen links naar buiten, aankopen of afleiding behalve in een afgeschermd gebied achter een ouderpoort; geen analytics/advertenties van derden of verzending van persoonsgegevens. (Samenvatting uit secundaire bronnen; controleer de exacte tekst.) |
| P3 | Apple, App Updates in the Kids Category: <https://developer.apple.com/news/?id=091202019a> | Handhaving van 1.3 en 5.1.4 sinds 2020. |
| P4 | Google Play Families-beleid: <https://support.google.com/googleplay/android-developer/answer/9893335> | Kinder-apps mogen geen advertentie-ID's/apparaat-ID's versturen; geen misleidende of agressieve commerciële tactieken. |
| P5 | Google, Designing engaging apps: <https://developers.google.com/building-for-kids/designing-engaging-apps> | Aanbeveling voor een apart, ouder-only deel van de app. |
| P6 | ICO Children's Code (Age Appropriate Design Code), standaarden: <https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/code-standards/> | Standaard 11 (ouderlijke controle: kind informeren) en 13 (nudge-technieken: niet duwen naar minder privacy; wél naar pauzes en ouderbetrokkenheid). |
| P7 | ICO, Top tips for games designers: <https://ico.org.uk/for-organisations/childrens-code-hub/top-tips-for-games-designers-how-to-comply-with-the-children-s-code> | Pro-welzijn nudges zoals "neem een pauze" zijn gewenst. |
| P8 | Flutter-plugin `parental_gates` (voorbeeld van praktijkadvies): <https://pub.dev/packages/parental_gates> | Vragen en antwoorden randomiseren zodat kinderen ze niet onthouden. |
| P9 | AAP-richtlijn via Apple Support: <https://support.apple.com/guide/aap-apple/dwpwek4yury5/web> en ABC News over de update 2026: <https://abcnews.com/US/new-report-screen-time-limits-children-longer/story?id=129368332> | Focus verschuift van pure tijdslimieten naar kwaliteit, context en autoplay/eindeloos doorgaan uitzetten; tijdslimiet alleen is niet genoeg. |
| P10 | Utah WIC (op AAP gebaseerd): <https://wic.utah.gov/wp-content/uploads/How-much-screen-time-should-my-child-have.pdf> | Timer starten bij begin en een andere activiteit klaar hebben als de tijd om is. |

**Niet gevonden:** online bronnen over de specifieke ouderschermen van Toca Boca, Sago Mini, PBS Kids, Khan Academy Kids of Lego (zoekopdracht gaf geen bruikbare pagina's). We beweren dus niets over hun ontwerp. De gate-ontwerpkeuzes steunen op P1, P2 en P8.

## Ontwerpkeuzes

1. **Poort [S P1, P8, Rec]** – willekeurige vraag in *woorden* (geen cijfers): "zeven keer acht", "zevenendertig plus achtenveertig" of "typ het getal tweeënveertig". Verdeling 40 % tafel (6–9), 45 % som (13–58), 15 % "typ het getal". Antwoord ≤ 3 cijfers. Cijfertoetsen ≥ 56 px, `aria-label` met het getal in woorden, fysiek toetsenbord werkt ook. Pure logica in `src/ui/parental-gate.js`, getalwoorden in `src/ui/number-words.js` (0–99 in 4 talen, standaard-Frans: *soixante-dix*, *quatre-vingts*).

   > **Gewijzigd 2026-12-22.** "Typ het getal" is geschrapt: veel kinderen van 7 lezen getalwoorden tot 100, dus die vraag liet hen door. Nu 50 % tafel en 50 % som. Past het scherm niet (telefoon plat), dan staan vraag en toetsen naast elkaar.
2. **Kalme mislukking [Rec]** – fout antwoord → nieuwe vraag + "Niet helemaal. Probeer opnieuw (nog 2)". Na 3 fouten 30 s wachttijd met aftelling (toetsen uit), daarna opnieuw. Geen alarm, geen geluid, geen beschuldiging.
3. **Poort-bereik [Rec]** – taal, geluid en rustige beweging blijven buiten de poort (kind-vriendelijke toegankelijkheid). Alles wat tijd, moeilijkheid, opslag of links naar buiten raakt zit erachter. De poort-status leeft alleen zolang de modal open is en is nooit opgeslagen. "Opnieuw beginnen" vraagt een tweede poort én een tweede bevestiging.
4. **Buiten de app [S P2]** – de enige link die de app verlaat ("Trakteer op een koffie", `rel="noopener noreferrer"`, nieuw tabblad) staat uitsluitend in de ouderhoek. Licenties en privacy worden in de app getoond (samenvatting + volledige tekst via `THIRD_PARTY_NOTICES.txt`, nu mee in de service-worker-cache, dus offline); geen `target=_blank` meer voor kinderen. Een test bewaakt dit (`tests/grownups-ui.test.js`).
4a. **Privacy [S P2, P4, P6]** – geen data, accounts, advertenties of aankopen; alles in `localStorage`; de pagina "Over" zegt dat in 4 talen.
5. **Speeltijd [S P6, P7, P9, P10, Rec]** – limiet uit/15/30/45/60 min per lokale dag (`src/platform/play-limits.js`), alleen geteld terwijl een gevecht echt loopt (niet in pauze/menu), per tick max. 5 s zodat een bevroren tabblad geen uren boekt. Nieuwe dag = nieuwe teller, geen netwerk. Een volwassene kan na de poort +15 min geven.
6. **Vriendelijk stoppen [S P9, P10, Rec]** – nooit midden in een gevecht. Bij het bereiken: een rustige toast ("Maak dit eiland af, dan gaat Pip rusten"). Na het eiland: resultaatscherm met "Pip is moe. Tijd voor een pauze!" en alleen *Hoofdmenu* en *Volwassene: meer tijd* (poort). Een nieuw eiland starten toont hetzelfde "Pip is moe"-scherm. Geen streaks, geen schuldgevoel, geen verlies van voortgang.
7. **Pauzeherinnering [S P6, P7]** – om de 3/5/10 eilanden (gewonnen of verloren) een zachte melding "rek je even uit en drink water" op het resultaatscherm; de gewone knoppen blijven beschikbaar (nudge, geen blokkade).
8. **Back-up/herstel [Rec]** – tekst kopiëren/plakken via bestaande `exportSave`/`importSave` (checksum, ongeldige tekst verandert niets). Reset wist alleen voortgang (`resetProgress`), instellingen blijven.

   > **Aangevuld 2026-12-22.** Een herstelde back-up zet crashrapporten nooit aan (wel uit); toestemming geldt per apparaat. De iOS-installatiehulp zegt nu dat voortgang niet meeverhuist: eerst de back-up kopiëren.
9. **Nieuwe save-velden** (`src/platform/store.js`, gesaneerd + migratie voor oude saves + tests): `parental {limitMin, breakEvery}`, `playToday {day, seconds, bonus, islands, sinceBreak}`, `readAloud`, `soundInvited`.

## Kinderkant (R6, R7)

- **Verlies-scherm** – Pip "oeps"-houding, geen sterren, één tip met icoon uit de gevechtsstatistiek (`src/ui/lose-tip.js`: nog niets veroverd → *begin meteen*; ≥2 fortjes verloren → *houd je grote fortjes sterk*; lang gevecht → *neem de tijd*; anders → *pak eerst kleine grijze fortjes*). *Probeer opnieuw* staat eerst en is primair. Na 3 verliezen op hetzelfde eiland (sessie) verschijnt "Probeer een makkelijker spel": alleen dit eiland draait de bestaande `relaxed`-AI-modus (tragere cadans, meer ruis; **nooit extra troepen**). De poging telt niet mee voor het vaardigheidsmodel, zodat de adaptieve AI niet vertekend wordt.
- **Vasthouden om te herstarten** – HUD-herstartknop moet 0,8 s ingedrukt blijven (vulring); een tik toont "Houd de knop ingedrukt". Toetsenbord: Enter/spatie vasthouden.
- **Camera-knoppen** – op telefoons (≤700 px breed of liggend ≤520 px hoog) staan ze achter één oog-knop; desktop ongewijzigd.
- **Geluidsuitnodiging** – eenmalig bij de eerste menu-weergave: wiebelend luidsprekericoon + tekstballon "Wil je Pip horen?". Tikken zet geluid aan met een korte tjilp; er start niets automatisch (gebruikersgebaar). `soundInvited` onthoudt dat het getoond is.

## Open punten / risico's

- Bedtijd/stille uren (klok-gebaseerd) is bewust niet gebouwd: lokale klok kan door een kind worden verzet, en limiet per dag dekt de meeste behoefte. Kandidaat voor later.
- De poort is een drempel voor kinderen van ±7, geen beveiliging tegen vastberaden tieners; tijdlimieten kunnen omzeild worden door de opslag te wissen. Dat is een bewuste afweging voor een offline-app zonder accounts.
- De steunknop gebruikt een externe site; Apple 1.3 staat dat toe *achter een ouderpoort*, dit is de enige uitgang.
- `resetProgress` kent alleen velden die in `store.js` bestaan; andere features (album/stickers) met eigen velden moeten dat daar zelf aanmelden.
- Screenshots: `docs/screenshots/grownups/`.
