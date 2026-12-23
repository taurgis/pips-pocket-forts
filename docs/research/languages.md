# Languages: more languages, a better picker, RTL and child-friendly localisation

December 2026. Owner request: "add more languages, the most popular in the world, improve the language
selection design following best practices, and make sure the translations make sense in context".

## 1. Which languages

Most-spoken languages by **total** speakers (L1 + L2), per Ethnologue as quoted by secondary sources
(numbers differ per edition; order is stable):

| # | Language | Total speakers (approx.) | Shipped |
|---|----------|--------------------------|---------|
| 1 | English | ~1.5 bn | yes (already) |
| 2 | Mandarin Chinese | ~1.2 bn | **zh-Hans** (new) |
| 3 | Hindi | ~600 m | **hi** (new) |
| 4 | Spanish | ~560 m | **es** (new) |
| 5 | Standard Arabic | ~335 m | **ar** (new, RTL) |
| 6 | French | ~310 m | yes (already) |
| 7 | Bengali | ~285 m | no (see below) |
| 8 | Portuguese | ~265 m | **pt** (new, pt-BR wording) |
| 9 | Russian | ~255 m | **ru** (new) |
| 10 | Indonesian | ~250 m | **id** (new) |
| – | Urdu, German, Japanese, Turkish, Korean, Italian, Polish … | | de (already), **ja, tr, ko, it, pl** (new) |

Sources: [Wikipedia – languages by total speakers](https://www.wikipedia.org/wiki/Languages_by_total_speakers),
[Berlitz – most spoken languages](https://www.berlitz.com/en-uy/blog/most-spoken-languages-world),
[Voronoi – most spoken by total speakers](https://www.voronoiapp.com/other/The-Worlds-Most-Spoken-Languages-by-Total-Speakers-7435).

For a **kids' web game** the relevant question is also "where do children play browser/PWA games on
tablets?" — that adds Japanese, Korean, Turkish, Italian and Polish (large app/game markets) on top of the
raw speaker ranking. **Bengali and Urdu are not shipped yet**: Bengali needs a second Indic script (Bengali
script, own fallback fonts, own conjunct rendering checks) and Urdu a second RTL script (Nastaliq style is
expected; Naskh fallbacks look wrong to readers). Both are good next candidates once a native reviewer is
available. Traditional Chinese (zh-Hant) is not a separate locale yet: zh-TW/zh-HK browsers get Simplified
Chinese (documented fallback, see detection below).

Result: **16 languages** — nl, fr, de, en (bundled) + es, pt, it, pl, tr, id, ru, ar, hi, zh-Hans, ja, ko
(lazy-loaded).

## 2. Language picker best practices → our design

| Practice | Source | Our implementation |
|----------|--------|--------------------|
| Show each language in its own name and script (endonym): "Español", "العربية", "日本語" | [SimpleLocalize](https://simplelocalize.io/blog/posts/language-selector-best-practices/), [Smashing](https://smashingmagazine.com/2022/05/designing-better-language-selector) | Tiles show the endonym big, with `lang`/`dir` set per tile so the right font and direction are used |
| No flags for languages (a flag is a country; Spanish/Arabic/Portuguese span many countries, Belgium/Switzerland have several languages) | [Smartling](https://www.smartling.com/resources/101/language-selector-best-practices/), [Localize](https://localizejs.com/articles/why-using-flag-icons-can-confuse-your-users), [SimpleLocalize – flags](https://simplelocalize.io/blog/posts/flags-as-language-in-language-selector/) | No flags. Globe icon + text |
| Globe icon and a fixed, expected place (header) as entry point | [Smart Interface Design Patterns](https://smart-interface-design-patterns.com/articles/language-selector/) | Top bar (≥701 px): globe + current endonym + chevron; settings card: same entry button |
| Few languages → inline/segmented; many (≥8–10) → sheet/overlay, grid or searchable list | [Linguise](https://www.linguise.com/blog/guide/best-practices-designing-language-selector/), [USWDS three-or-more](https://designsystem.digital.gov/patterns/select-a-language/three-or-more-languages/) | Sheet with a 2-column (phone) / 4-column (desktop) grid. 16 items fit on one screen, so no search field (search needs typing — hard for pre-readers); revisit at ~25+ |
| Secondary label in the current UI language helps parents who cannot read the script | [Smashing](https://smashingmagazine.com/2022/05/designing-better-language-selector) | Small subtitle via `Intl.DisplayNames` ("Arabisch" when the UI is Dutch) |
| Detect from browser, but let the user change, and remember the choice | [SimpleLocalize](https://simplelocalize.io/blog/posts/language-selector-best-practices/) | `navigator.languages` → first supported; a manual choice is saved (`localeChosen`) and always wins |
| Make the current language obvious | USWDS | Current tile filled teal with a yellow check badge, `aria-current="true"`, subtitle "Chosen" |
| Stable order | — | Latin-script endonyms A→Z, then Cyrillic, Arabic, Devanagari, CJK (a child finds a language in the same spot every time) |
| Big touch targets for kids | [child-ux.md](child-ux.md) tiers | Tiles ≥64 px high (child tier), entry buttons ≥56 px; enforced in `tests/ui-targets.test.js` |
| Keyboard | — | Tab reaches every tile, arrow keys move in the grid (mirrored in RTL), Home/End, Esc closes; focus starts on the current language |

One shared component (`src/ui/language-picker.js`) renders the entry button (top bar in `index.html` uses the
same `.lang-entry` markup) and the grid; `ui.js` hosts it as the `language` modal (from the settings card it
returns to settings, from the top bar it closes). Choosing a language applies it at once (lazy chunk loads
first, so there is no English flash) and closes the sheet.

## 3. Detection mapping

`matchLocale()` in `src/ui/locale-list.js`: lowercase, `_`→`-`, take the base subtag.
`zh-*` (CN, TW, HK, Hans, Hant) → `zh-Hans` for now; `pt-PT`/`pt-BR` → `pt`; `es-419` → `es`;
`ar-EG` → `ar`; unknown → next preference; nothing → Dutch (the original default). Saved choice beats
detection (`store.locale` + `localeChosen`).

## 4. RTL (Arabic)

* `<html dir="rtl" lang="ar">` set by `setLocale()` ([W3C: structural markup and RTL](https://www.w3.org/International/questions/qa-html-dir)).
* Flex/grid layouts mirror automatically with `dir`; where we touched CSS we use logical values
  (`text-align: start`, `inset-inline-end`, `padding-inline-end`) — supported on iOS 15.
* Direction-implying icons (forward arrow, back arrow) flip with `[dir='rtl'] svg[data-icon=…]`;
  play, clock, rotate, sound and check icons do not flip ([Mozilla RTL guidelines](https://firefox-source-docs.mozilla.org/code-quality/coding-style/rtl_guidelines.html), [WFP design system](https://designsystem.wfp.org/how-tos/support-rtl)).
* Number pads keep 1-2-3 left-to-right (as phone keypads in Arabic locales do).
* **Not mirrored on purpose:** the 3D board (a map, not text) and the HUD's corner buttons and camera
  controls. Their placement is about thumb reach, i.e. handedness, not reading direction; the
  "left-handed layout" setting still mirrors them in every language.
* Numerals: Western digits everywhere (forts on the board show 0–9; dates use `-u-nu-latn`), which is
  what most Arabic games/apps for children do and avoids two digit systems on one screen.
* Letter-spacing is forced to 0 for Arabic (it breaks joined letters), as for Devanagari and CJK.

## 5. Scripts and offline fonts (no web-font download)

The bundled Bricolage Grotesque has no Cyrillic/Arabic/Devanagari/CJK glyphs, so per-language CSS swaps
`--display`/`--body` to system fonts that ship on iOS 15 (checked against
[Apple's system font list](https://developer.apple.com/fonts/system-fonts/)) with Android/Windows fallbacks:

| Language | Stack |
|----------|-------|
| ru | Manrope (bundled, has Cyrillic) |
| ar | Geeza Pro → SF Arabic → Noto Sans Arabic → Segoe UI/Tahoma |
| hi | Kohinoor Devanagari → Devanagari Sangam MN → Noto Sans Devanagari → Nirmala UI |
| zh-Hans | PingFang SC → Hiragino Sans GB → Microsoft YaHei → Noto Sans CJK SC |
| ja | Hiragino Sans (W3–W8, real bold) → Yu Gothic → Meiryo → Noto Sans CJK JP |
| ko | Apple SD Gothic Neo → Malgun Gothic → Noto Sans CJK KR |

Also: Devanagari/Arabic headings get `line-height ≥ 1.2` (matras and dots were clipped at 0.93), and
CJK/Hindi/Arabic menu titles use a smaller size (square glyphs read large; avoids the title running into
the island). Endonym tiles always use their own script's stack, whatever the UI language.

## 6. Plurals, placeholders, text expansion

* `t()` accepts CLDR plural objects (`{ one, two, few, many, other }`) and picks the form with
  `Intl.PluralRules` on `count` (or `n`) — [MDN Intl.PluralRules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/PluralRules),
  [CLDR plural rules](https://cldr.unicode.org/index/cldr-spec/plural-rules). Russian/Polish use one/few/many,
  Arabic all six; zh/ja/ko/id/tr use plain strings. Tests require every category that real counts (0–200) can hit.
* Placeholders are checked per key by `tests/helpers/i18n-tree.mjs` (`compareTrees`) and the CLI
  `node tools/i18n-check.mjs <code>`.
* Text expansion: translators were asked to stay ≤1.3× English for buttons/labels (Indonesian is typically
  +40% — [Canva localisation guidelines](https://canva.dev/docs/apps/design-guidelines/localization));
  verified with screenshots at 375×667 and 1280×800 (`docs/screenshots/wave2/languages/`).
* Line breaks (added 2026-12-23): a French line could start with a lone `!` or `?`, so `t()` turns the space
  before `! ? : ;` and inside `« »` into a non-breaking one (without a regex lookbehind, which Safari only has
  from 16.4). Korean breaks between words everywhere, also in components that use `word-break: break-word`.
  Japanese titles have no spaces, so on screens up to 440px the dialog titles are smaller, to fit.

## 7. Localising for children

Guidance used in the translator brief ([Alconost/Medium – localising apps for kids](https://medium.com/software-and-games-localization/localizing-applications-for-kids-what-should-you-consider-df09fa653635),
[RevenueCat – Pok Pok localisation](https://www.revenuecat.com/blog/growth/why-localization-has-been-so-important-for-kids-app-pok-pok)):
short sentences, everyday words, no idioms or English-only puns, informal "you" for the child, a
parent-appropriate register in the grown-ups corner, gender-neutral phrasing where grammar allows (Russian/
Polish/Arabic past tense and Italian/Spanish adjectives were rephrased), culturally neutral names (several
translators replaced "Twin Towers" for level 14, and acorn → walnut where acorns are unknown).
Every string was translated *in context* with a game glossary: fort = small castle (never "strong"; Italian
uses "fortino", Spanish/Portuguese "fuerte/forte" as a noun only), march/stream = the line of animals on a
road (never water), tunnel = secret burrow, balloon fort, Pip's paw (hint), think time (frozen clock),
grown-ups corner.

## 8. Parental gate number words

`Intl` has no spell-out formatter, so `src/ui/number-words.js` has per-language rules for 0–99:
es (veintiuno… treinta y uno), pt-BR (dezesseis, vinte e um), it (ventuno, ventotto, ventitré), pl/ru
(units table + tens, space-joined), tr (yirmi bir), id (sebelas, dua puluh satu), ar (masculine counting
forms, unit + "و" + tens), hi (full 100-word table — every Hindi number 0–99 is irregular), zh-Hans/ja
(kanji numerals 七十七), ko (Sino-Korean Hangul 칠십칠). Operator words per language (por, vezes, per, razy,
умножить на, çarpı, kali, ضرب, गुणा, 乘, かける, 곱하기). Note: kanji/Hangul numerals are taught early in
East Asia, so for zh/ja/ko the gate relies on the *times table* (6–9 × 6–9) being the adult-level part,
which is what Apple's parental-gate guidance asks for; numbers still never appear as digits.

## 9. Read-aloud

`speechSynthesis` voices per language with region preference (zh-CN before zh-TW before zh-HK; pt-BR before
pt-PT; ar-SA/ar-001; hi-IN …). When the device lists voices but none for the current language, every
read-aloud control is hidden (`body.no-voice`) and the settings tile is disabled with a short explanation;
an empty voice list is treated as "still loading" and re-checked on `voiceschanged`.

## 10. Bundle size

The four original locales stay bundled; the 12 new ones are separate chunks (8–10 kB gzip each) loaded on
demand and precached by the service worker, so they work offline. Initial JS grew ~5 kB gzip (picker,
number-word tables, plural support), CSS ~1 kB gzip.

## 11. Needs native review (machine translation, not yet checked by native speakers)

Translators' own uncertainty lists, condensed. Priority items marked ★.

* **All languages:** the words for fort / crew / Pip's paw (hint) / think time / Gentle–Tricky / Calm motion /
  Left-handed layout; level names 41–200 are built from word tables and are formulaic.
* **es** ★ "fuerte" (fort) next to the adjective; "stickers" vs pegatinas/calcomanías; "Suave/Astuto".
* **pt** ★ "forte" as noun; pt-BR terms for pt-PT users (figurinhas/autocolantes, tela/ecrã, backup/cópia de segurança); "turminha".
* **it** "fortino"; "marce" (also car gears); "Leggimelo".
* **pl** "Wł./Wył." abbreviations; "Pip ziewa"; Safari's "Do ekranu początkowego" label.
* **tr** "kale" (castle) for a tiny fort; "Düşünme molası"; date suffix in "{date} adasını kazandın".
* **id** "Tapak Pip"; "barisan" for march; "Pojok Orang Tua".
* **ru** ★ Pip declined as masculine (Пипа, «Пип устал»); «норка» for tunnels; Safari «На экран „Домой“» label.
* **ar** ★ conventional masculine imperatives in coach/how-to texts; حصن vs قلعة; منطاد vs بالون; كفّ بيب for Pip's paw; ماكر for Tricky.
* **hi** किला/टोली; स्लेटी for grey; "होम स्क्रीन में जोड़ें" vs real iOS label; Pip kept gender-free (some phrasing may feel stiff).
* **zh-Hans** 城堡 vs 堡垒; 大人专区 vs 家长专区; 狡猾 tone; Pip的爪印 as a hint.
* **ja** ピップ in katakana; とりで; ききゅう vs ふうせん; コーヒーをおごる tone.
* **ko** 요새 vs 성; 어른 코너 vs 부모님 공간; 순하게/까다롭게 as labels.
* **Number words:** Hindi table spellings (variants exist, e.g. छह/छः, उनचास); Arabic uses masculine counting forms.
