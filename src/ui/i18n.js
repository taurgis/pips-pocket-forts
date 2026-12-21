/**
 * @file Lightweight internationalization (i18n) helper.
 *
 * Every language (see `locale-list.js`) is lazy-loaded as its own chunk
 * (`locales/<id>.js`, precached by the service worker so offline play stays
 * intact) so cold boot only downloads and parses the active locale. Missing
 * keys fall back to English (when loaded) and finally to the raw key string so
 * the UI never crashes on an incomplete locale.
 *
 * Message values are strings or CLDR plural objects (`{ one, few, many, other }`)
 * resolved with `Intl.PluralRules` on the `count` (or `n`) variable.
 */

import { LEVELS } from '../levels/index.js';
import { LOCALES, LOCALE_IDS, matchLocale } from './locale-list.js';

/** The four core languages for which feature modules register their own copy. */
const CORE_LOCALES = ['nl', 'fr', 'de', 'en'];
const dictionaries = {};
/** Per-locale feature translations stored independently of loaded core dictionaries. */
const featureMessages = { nl: {}, fr: {}, de: {}, en: {} };
/** In-flight locale load promises so concurrent calls share one dynamic import. */
const pending = new Map();
/** Lazy loaders for every language (literal paths so Vite emits one chunk each). */
const LOADERS = {
  nl: () => import('./locales/nl.js').then((mod) => mod.nl),
  fr: () => import('./locales/fr.js').then((mod) => mod.fr),
  de: () => import('./locales/de.js').then((mod) => mod.de),
  en: () => import('./locales/en.js').then((mod) => mod.en),
  es: () => import('./locales/es.js').then((mod) => mod.default),
  pt: () => import('./locales/pt.js').then((mod) => mod.default),
  it: () => import('./locales/it.js').then((mod) => mod.default),
  pl: () => import('./locales/pl.js').then((mod) => mod.default),
  tr: () => import('./locales/tr.js').then((mod) => mod.default),
  id: () => import('./locales/id.js').then((mod) => mod.default),
  ru: () => import('./locales/ru.js').then((mod) => mod.default),
  ar: () => import('./locales/ar.js').then((mod) => mod.default),
  hi: () => import('./locales/hi.js').then((mod) => mod.default),
  'zh-Hans': () => import('./locales/zh-Hans.js').then((mod) => mod.default),
  ja: () => import('./locales/ja.js').then((mod) => mod.default),
  ko: () => import('./locales/ko.js').then((mod) => mod.default),
};
let locale = 'nl';
const pluralRules = new Map();

/** Text direction of a locale (`'rtl'` for Arabic). */
export function localeDir(id) {
  return LOCALES.find((entry) => entry.id === id)?.dir || 'ltr';
}

/**
 * Set the active language and update `<html lang>` and `<html dir>`.
 * Unknown codes fall back to `'nl'`. Synchronous for already-loaded locales;
 * call `loadLocale` when switching to a locale that may not be loaded yet.
 *
 * @param {string} next - Target locale identifier.
 * @returns {string} The applied locale identifier.
 */
export function setLocale(next) {
  locale = LOCALE_IDS.includes(next) ? next : 'nl';
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (root) {
    root.lang = locale;
    root.dir = localeDir(locale);
  }
  return locale;
}

/** Merge any registered feature translations into a loaded core dictionary. */
function attachFeatureMessages(id, dictionary) {
  const registered = featureMessages[id];
  if (!registered || !Object.keys(registered).length) return;
  dictionary.features = dictionary.features || {};
  Object.assign(dictionary.features, registered);
}

/**
 * Make sure a locale's dictionary is loaded and cached.
 *
 * @param {string} id
 * @returns {Promise<boolean>} true when the dictionary is available.
 */
export async function ensureLocale(id) {
  if (dictionaries[id]) {
    attachFeatureMessages(id, dictionaries[id]);
    return true;
  }
  const load = LOADERS[id];
  if (!load) return false;
  if (!pending.has(id)) {
    const task = load().then((dictionary) => {
      attachFeatureMessages(id, dictionary);
      dictionaries[id] = dictionary;
      return true;
    }).catch((error) => {
      console.warn(`Could not load locale "${id}"`, error);
      return false;
    }).finally(() => {
      pending.delete(id);
    });
    pending.set(id, task);
  }
  return pending.get(id);
}

/**
 * Load and cache the requested locale dictionary, fall back to `'nl'` for
 * unsupported codes (or load failures), set it active, and update `<html lang>`
 * and `<html dir>`.
 *
 * @param {string} next - Target locale identifier.
 * @returns {Promise<string>} The applied locale identifier.
 */
export async function loadLocale(next) {
  const target = LOCALE_IDS.includes(next) ? next : 'nl';
  const loaded = await ensureLocale(target);
  if (!loaded && target !== 'nl') {
    await ensureLocale('nl');
    return setLocale('nl');
  }
  return setLocale(target);
}

/**
 * Pick the best supported language from the browser/device settings
 * (`navigator.languages`, e.g. `['fr-BE', 'nl']` → `'fr'`, `zh-TW` → `'zh-Hans'`,
 * `pt-PT` → `'pt'`). Falls back to Dutch when none is supported.
 *
 * @param {{ languages?: readonly string[], language?: string }} [nav] - Navigator (stub in tests).
 * @returns {string}
 */
export function detectBrowserLocale(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const preferred = nav.languages && nav.languages.length ? nav.languages : [nav.language];
  for (const tag of preferred) {
    const id = matchLocale(tag);
    if (id) return id;
  }
  return 'nl';
}

/**
 * Get the currently active locale code.
 *
 * @returns {string}
 */
export function getLocale() {
  return locale;
}

/**
 * Register a feature's own translations under `features.<id>.*` so feature
 * modules (src/ui/features/*) ship their copy without editing the big locale
 * files. Every feature provides the four core languages; the other lazy-loaded
 * languages carry their feature copy inside their own locale file.
 *
 * @param {string} id - Feature id (e.g. `'ghostHand'`).
 * @param {{ nl: object, fr: object, de: object, en: object }} messages
 */
export function registerFeatureMessages(id, messages) {
  for (const code of CORE_LOCALES) {
    if (!messages[code]) throw new Error(`feature "${id}" is missing locale "${code}"`);
    featureMessages[code][id] = messages[code];
    if (dictionaries[code]) {
      dictionaries[code].features = dictionaries[code].features || {};
      dictionaries[code].features[id] = messages[code];
    }
  }
}

/** @param {string} id */
function pluralRule(id) {
  if (!pluralRules.has(id)) {
    let rule = null;
    try { rule = new Intl.PluralRules(id); } catch { /* very old engine: always "other" */ }
    pluralRules.set(id, rule);
  }
  return pluralRules.get(id);
}

/**
 * Pick the plural form of a `{ one, few, many, other }` message.
 *
 * @param {Record<string, string>} forms
 * @param {number} count
 * @param {string} id - Locale whose rules apply.
 * @returns {string}
 */
function selectPlural(forms, count, id) {
  const category = pluralRule(id)?.select(Number(count)) || 'other';
  return forms[category] ?? forms.other;
}

/** Read a dot-separated key from a locale's loaded dictionary or registered feature messages. */
function readKey(code, key) {
  const parts = key.split('.');
  const fromDict = parts.reduce((value, part) => value?.[part], dictionaries[code]);
  if (fromDict !== undefined) return fromDict;
  if (parts[0] === 'features' && featureMessages[code]) {
    return parts.slice(1).reduce((value, part) => value?.[part], featureMessages[code]);
  }
  return undefined;
}

/**
 * Translate a dot-separated key with optional `{variable}` interpolation.
 *
 * @param {string} key - Dot path inside the locale dictionary (e.g. `'menu.play'`).
 * @param {Record<string, string|number>} [variables] - Placeholder values to substitute.
 * @returns {string}
 */
export function t(key, variables = {}) {
  const own = readKey(locale, key);
  let text = own ?? readKey('en', key) ?? key;
  if (text && typeof text === 'object') {
    const count = variables.count ?? variables.n;
    text = 'other' in text ? selectPlural(text, count, own != null ? locale : 'en') : key;
  }
  for (const [name, value] of Object.entries(variables)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

// English data names from the level definitions, used only when a locale is
// missing a key: the UI should never show a raw "levels.N" key.
const dataNames = new Map(LEVELS.map((level) => [level.id, level.name]));

/**
 * Look up the localized display name for a campaign level.
 *
 * @param {number} id - Level ID (1..120).
 * @returns {string}
 */
export function levelName(id) {
  const key = `levels.${id}`;
  const text = t(key);
  return text === key ? (dataNames.get(id) ?? key) : text;
}

/**
 * Format a duration in seconds as `M:SS` (clamped at 0).
 *
 * @param {number} seconds - Duration in seconds.
 * @returns {string}
 */
export function formatTime(seconds) {
  const safe = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(safe / 60);
  const remainder = String(safe % 60).padStart(2, '0');
  return `${minutes}:${remainder}`;
}

/**
 * Apply translations to all elements with `data-i18n`, `data-i18n-aria`,
 * or `data-i18n-title` attributes under `root`.
 *
 * @param {ParentNode} [root=document] - Subtree to translate.
 */
export function applyTranslations(root = document) {
  document.title = t('app.title');
  root.querySelectorAll('[data-i18n]').forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAria));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((element) => {
    element.setAttribute('title', t(element.dataset.i18nTitle));
  });
}
