// All UI languages (docs/research/languages.md): parity of every key incl. the
// feature messages, placeholders, plural forms, unique level names, browser
// detection, RTL switching, gate number words and the shared picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadEnglishTree, compareTrees, leafKeys, readPath, isPluralLeaf } from './helpers/i18n-tree.mjs';

const english = await loadEnglishTree();
const i18n = await import('../src/ui/i18n.js');
const { LOCALES, LOCALE_IDS, matchLocale } = await import('pips-engine/i18n/locale-list.js');
const { numberWords } = await import('pips-engine/i18n/number-words.js');
const { challengeWords } = await import('pips-engine/ui/base/parental-gate.js');
const { pickVoice } = await import('pips-engine/audio/read-aloud.js');
const picker = await import('../src/ui/language-picker.js');

const LAZY = LOCALE_IDS.filter((id) => !['nl', 'fr', 'de', 'en'].includes(id));
const trees = {};
for (const id of LAZY) trees[id] = (await import(`../src/ui/locales/${id}.js`)).default;

test('at least the 16 planned languages ship, each with a unique endonym', () => {
  for (const id of ['nl', 'fr', 'de', 'en', 'es', 'pt', 'zh-Hans', 'hi', 'ar', 'ru', 'ja', 'id', 'tr', 'it', 'pl', 'ko']) assert.ok(LOCALE_IDS.includes(id), id);
  assert.equal(new Set(LOCALES.map((l) => l.name)).size, LOCALES.length);
  assert.deepEqual(LOCALES.filter((l) => l.dir === 'rtl').map((l) => l.id), ['ar']);
});

test('every lazy locale has every English key (core + all feature messages), same placeholders, full plural sets', () => {
  for (const id of LAZY) assert.deepEqual(compareTrees(trees[id], english, id), [], id);
});

test('the four original locales also carry every key and feature message', async () => {
  for (const id of ['nl', 'fr', 'de', 'en']) {
    assert.equal(await i18n.ensureLocale(id), true, id);
    const { [id]: dictionary } = await import(`../src/ui/locales/${id}.js`);
    assert.deepEqual(compareTrees(dictionary, english, id), [], id);
  }
});

test('lazy locales load through ensureLocale, translate every level name uniquely and never leak raw keys', async () => {
  for (const id of LAZY) {
    assert.equal(await i18n.ensureLocale(id), true, id);
    i18n.setLocale(id);
    const names = Array.from({ length: 200 }, (_, n) => i18n.levelName(n + 1));
    assert.equal(new Set(names).size, 200, `${id} unique level names`);
    assert.ok(names.every((name) => !name.startsWith('levels.')), id);
    assert.match(i18n.t('hud.island', { number: 7 }), /7/);
    assert.notEqual(i18n.t('menu.play'), english.menu.play, `${id} menu.play translated`);
  }
  assert.equal(await i18n.ensureLocale('xx'), false);
});

test('plural messages pick the CLDR form with Intl.PluralRules', async () => {
  await i18n.ensureLocale('ru');
  i18n.setLocale('ru');
  const ru = trees.ru.select.stars;
  assert.ok(isPluralLeaf(ru));
  assert.equal(i18n.t('select.stars', { count: 1 }), ru.one.replace('{count}', '1'));
  assert.equal(i18n.t('select.stars', { count: 3 }), ru.few.replace('{count}', '3'));
  assert.equal(i18n.t('select.stars', { count: 5 }), ru.many.replace('{count}', '5'));
  i18n.setLocale('en');
  assert.equal(i18n.t('select.stars', { count: 1 }), '1 star');
  assert.equal(i18n.t('select.stars', { count: 2 }), '2 stars');
  assert.equal(i18n.t('hud.fortsLeft', { count: 1 }), '1 enemy fort to go');
  i18n.setLocale('ar');
  const ar = trees.ar.select.stars;
  assert.equal(i18n.t('select.stars', { count: 2 }), ar.two.replace('{count}', '2'));
  assert.equal(i18n.t('select.stars', { count: 11 }), ar.many.replace('{count}', '11'));
  // {n} drives plurals too (forecast / goals messages).
  i18n.setLocale('pl');
  const need = trees.pl.features.forecast.need;
  if (isPluralLeaf(need)) assert.equal(i18n.t('features.forecast.need', { n: 5 }), need.many.replace('{n}', '5'));
});

test('browser language detection maps regional and script variants', () => {
  const detect = (languages) => i18n.detectBrowserLocale({ languages });
  assert.equal(detect(['zh-CN']), 'zh-Hans');
  assert.equal(detect(['zh-TW']), 'zh-Hans', 'Traditional falls back to Simplified for now');
  assert.equal(detect(['zh-Hant-HK']), 'zh-Hans');
  assert.equal(detect(['pt-PT']), 'pt');
  assert.equal(detect(['pt-BR']), 'pt');
  assert.equal(detect(['es-419']), 'es');
  assert.equal(detect(['ar-EG']), 'ar');
  assert.equal(detect(['hi-IN']), 'hi');
  assert.equal(detect(['sv-SE', 'ko-KR']), 'ko', 'first supported wins');
  assert.equal(detect(['in']), 'nl', 'unknown tags fall through');
  assert.equal(matchLocale('ID_id'), 'id');
  assert.equal(matchLocale(''), null);
});

test('Arabic switches <html dir> to rtl, every other language back to ltr', () => {
  i18n.setLocale('ar');
  assert.equal(document.documentElement.dir, 'rtl');
  assert.equal(document.documentElement.lang, 'ar');
  i18n.setLocale('zh-Hans');
  assert.equal(document.documentElement.dir, 'ltr');
  assert.equal(document.documentElement.lang, 'zh-Hans');
});

test('saved language survives: the store accepts every locale id the player chose', async () => {
  const store = readFileSync(new URL('../src/platform/store.js', import.meta.url), 'utf8');
  assert.match(store, /LOCALE_IDS\.includes\(saved\.locale\)/);
});

test('gate number words: known values per language, words never contain digits', () => {
  const expect = {
    es: [[21, 'veintiuno'], [77, 'setenta y siete'], [16, 'dieciséis']],
    pt: [[77, 'setenta e sete'], [19, 'dezenove']],
    it: [[21, 'ventuno'], [28, 'ventotto'], [23, 'ventitré'], [77, 'settantasette']],
    pl: [[77, 'siedemdziesiąt siedem'], [15, 'piętnaście']],
    ru: [[77, 'семьдесят семь'], [40, 'сорок']],
    tr: [[77, 'yetmiş yedi'], [10, 'on']],
    id: [[11, 'sebelas'], [77, 'tujuh puluh tujuh'], [15, 'lima belas']],
    ar: [[77, 'سبعة وسبعون'], [12, 'اثنا عشر']],
    hi: [[77, 'सतहत्तर'], [99, 'निन्यानवे'], [50, 'पचास']],
    'zh-Hans': [[77, '七十七'], [12, '十二'], [20, '二十']],
    ja: [[77, '七十七'], [10, '十']],
    ko: [[77, '칠십칠'], [16, '십육']],
  };
  for (const [id, pairs] of Object.entries(expect)) for (const [n, word] of pairs) assert.equal(numberWords(n, id), word, `${id} ${n}`);
  for (const id of LOCALE_IDS) {
    for (let n = 0; n < 100; n++) {
      const word = numberWords(n, id);
      assert.ok(word && !/\d/.test(word), `${id} ${n} → "${word}"`);
    }
    const { words } = challengeWords({ kind: 'times', a: 7, b: 8, answer: 56 }, id);
    assert.ok(!/\d/.test(words) && !/ keer /.test(words) === (id !== 'nl'), `${id} uses its own operator word: ${words}`);
  }
  assert.equal(new Set(Array.from({ length: 100 }, (_, n) => numberWords(n, 'hi'))).size, 100, 'Hindi table has 100 distinct words');
});

test('read-aloud picks a voice of the right language or none', () => {
  const voices = [{ name: 'A', lang: 'zh-TW' }, { name: 'B', lang: 'zh-CN', localService: true }, { name: 'C', lang: 'ar-SA' }, { name: 'D', lang: 'pt-PT' }, { name: 'E', lang: 'pt-BR' }];
  assert.equal(pickVoice(voices, 'zh-Hans').name, 'B');
  assert.equal(pickVoice(voices, 'ar').name, 'C');
  assert.equal(pickVoice(voices, 'pt').name, 'E', 'pt-BR wording prefers a Brazilian voice');
  assert.equal(pickVoice(voices, 'hi'), null);
});

test('shared picker: endonym tiles with own lang/dir, current one marked, no flags', () => {
  const html = picker.languageGridHtml('ar', { chosenLabel: 'X', check: '<svg></svg>' });
  assert.equal((html.match(/<button type="button" class="lang-tile/g) || []).length, LOCALES.length);
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1);
  assert.match(html, /data-lang="ar" data-fk="lang-ar" aria-current="true"/);
  assert.match(html, /lang="ar" dir="rtl">العربية</);
  assert.match(html, /lang="zh-Hans" dir="ltr">简体中文</);
  assert.ok(!/class="lang-tile[^>]*aria-label=/.test(html), 'a tile is named by the words on it');
  assert.equal((html.match(/<\/span> <small class="lang-tile-sub">/g) || []).length, LOCALES.length, 'and its two names are two words');
  assert.ok(!/[\u{1F1E6}-\u{1F1FF}]/u.test(html), 'no flag emoji');
  const entry = picker.languageEntryHtml('hi', { id: 'x', label: 'L', globe: 'G', chevron: 'C' });
  assert.match(entry, /aria-haspopup="dialog"/);
  assert.match(entry, /lang="hi" dir="ltr">हिन्दी</);
  assert.equal(picker.languageNameIn('ar', 'nl'), 'Arabisch');
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(index, /id="menu-language" class="lang-entry lang-entry--bar"/, 'top bar uses the same entry component class');
  assert.match(ui, /languageEntryHtml\(getLocale\(\)/, 'settings card uses the shared entry');
  assert.match(ui, /bindLanguageGrid\(card,/);
});

test('all locales are separate chunks (not statically imported)', () => {
  const source = readFileSync(new URL('../src/ui/i18n.js', import.meta.url), 'utf8');
  for (const id of LOCALE_IDS) {
    assert.ok(!new RegExp(`^import .*locales/${id}\\.js`, 'm').test(source), `${id} not static`);
    assert.ok(source.includes(`import('./locales/${id}.js')`), `${id} lazy loader`);
  }
});
