/** The game has its own sixteen languages: no page lets a browser translate it, and the device's order counts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectBrowserLocale, setLocale } from '../src/ui/i18n.js';
import { LOCALE_IDS } from 'pips-engine/i18n/locale-list.js';
import { loadStore } from '../src/platform/store.js';

const read = (file) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
const PRIVACY_PAGE = read('public/privacy.html');

const unlike = (page, lang) => {
  assert.match(page, new RegExp(`<html lang="${lang}" translate="no">`));
  assert.match(page, /<meta name="google" content="notranslate"/);
};

test('every page asks the browser not to translate it', () => {
  unlike(read('index.html'), 'nl');
  unlike(PRIVACY_PAGE, 'en');
});

test('the game takes the first language of the device that it speaks', () => {
  assert.equal(detectBrowserLocale({ languages: ['nl-BE'] }), 'nl');
  assert.equal(detectBrowserLocale({ languages: ['en-US', 'nl'] }), 'en');
  assert.equal(detectBrowserLocale({ languages: ['sv-SE', 'nl-BE'] }), 'nl');
  assert.equal(detectBrowserLocale({ languages: ['sv-SE'] }), 'nl');
});

test('the page says which language is on the screen, and a saved choice beats the device', () => {
  globalThis.document = { documentElement: {} };
  globalThis.localStorage = {
    getItem: () => JSON.stringify({ version: 2, localeChosen: true, locale: 'ar' }),
    setItem() {},
    removeItem() {},
  };
  // As src/main.js starts.
  setLocale(loadStore().locale || detectBrowserLocale({ languages: ['nl-BE'] }));
  assert.equal(document.documentElement.lang, 'ar');
  assert.equal(document.documentElement.dir, 'rtl');
});

/** Run the fallback script on a browser that has nothing, and read the language of its words. */
function fallbackLang(languages) {
  const nodes = { h1: {}, p: {} };
  const attributes = {};
  const unsupported = {
    getElementsByTagName: (name) => [nodes[name]],
    setAttribute: (name, value) => { attributes[name] = value; },
    appendChild() {},
  };
  const document = {
    createElement: () => ({}),
    getElementById: (id) => (id === 'unsupported' ? unsupported : null),
  };
  new Function('window', 'document', 'navigator', read('public/unsupported.js'))({ console }, document, { languages });
  return attributes.lang;
}

test('the fallback screen takes a second language when the first is not spoken', () => {
  assert.equal(fallbackLang(['sv-SE', 'fr-BE']), 'fr');
  assert.equal(fallbackLang(['en-US', 'nl']), 'en');
  assert.equal(fallbackLang(['zh-TW']), 'zh-Hans');
  assert.equal(fallbackLang(['sv-SE']), 'nl');
});

/** Run the privacy page's own script on a device with these languages. */
function privacyShown(languages, hash = '') {
  const script = PRIVACY_PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];
  const links = LOCALE_IDS.map((id) => ({ getAttribute: () => id }));
  const sections = LOCALE_IDS.map((id) => ({ id: `t-${id}`, getAttribute: () => 'Privacy' }));
  let asksNot = true;
  const root = { translate: 'no', setAttribute(name, value) { this[name] = value; } };
  const document = {
    documentElement: root,
    getElementsByTagName: (name) => [{ getElementsByTagName: () => (name === 'main' ? sections : links) }],
    getElementById: () => (asksNot ? { parentNode: { removeChild: () => { asksNot = false; } } } : null),
  };
  new Function('window', 'document', 'navigator', 'location', script)(
    { addEventListener() {} }, document, { languages, language: languages[0] }, { hash },
  );
  return { lang: root.lang, translate: root.translate, asksNot };
}

test('the privacy page takes the language asked for, else the first of the device it speaks', () => {
  assert.equal(privacyShown(['nl-BE', 'en']).lang, 'nl');
  assert.equal(privacyShown(['en-US', 'nl']).lang, 'en');
  assert.equal(privacyShown(['sv-SE', 'nl-BE']).lang, 'nl');
  assert.equal(privacyShown(['en-US'], '#fr').lang, 'fr');
});

test('the privacy page may be translated only for somebody who reads none of its languages', () => {
  assert.deepEqual(privacyShown(['nl']), { lang: 'nl', translate: 'no', asksNot: true });
  assert.deepEqual(privacyShown(['sv-SE']), { lang: 'en', translate: 'yes', asksNot: false });
});
