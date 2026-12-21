/**
 * @file Lightweight internationalization (i18n) helper.
 *
 * Every language (see `locale-list.js`) is a lazy-loaded chunk (`locales/<id>.js`,
 * precached by the service worker so offline play works without network access)
 * so only the active locale loads at boot. Missing keys fall back to English (if
 * loaded) and finally to the raw key string so the UI never crashes on an
 * incomplete locale.
 *
 * Message values are strings or CLDR plural objects (`{ one, few, many, other }`)
 * resolved with `Intl.PluralRules` on the `count` (or `n`) variable.
 */

import { ORIGINAL_LEVELS } from '../levels/catalog.js';
import { EN_LEVEL_NAMES } from '../levels/level-names.js';
import { LOCALES, LOCALE_IDS, matchLocale } from './locale-list.js';

/** The four original locales whose feature copy is supplied by `registerFeatureMessages`. */
const FEATURE_LOCALES = ['nl', 'fr', 'de', 'en'];
const dictionaries = {};
const featureMessages = new Map();
const pendingLoads = new Map();
/** Lazy loaders for every supported language (literal paths so Vite emits one chunk each). */
const LOADERS = {
  nl: () => import('./locales/nl.js'),
  fr: () => import('./locales/fr.js'),
  de: () => import('./locales/de.js'),
  en: () => import('./locales/en.js'),
  es: () => import('./locales/es.js'),
  pt: () => import('./locales/pt.js'),
  it: () => import('./locales/it.js'),
  pl: () => import('./locales/pl.js'),
  tr: () => import('./locales/tr.js'),
  id: () => import('./locales/id.js'),
  ru: () => import('./locales/ru.js'),
  ar: () => import('./locales/ar.js'),
  hi: () => import('./locales/hi.js'),
  'zh-Hans': () => import('./locales/zh-Hans.js'),
  ja: () => import('./locales/ja.js'),
  ko: () => import('./locales/ko.js'),
};
let locale = 'nl';
const pluralRules = new Map();

/** Attach all registered feature messages for `code` onto its loaded dictionary. */
function applyFeatureMessages(code, dictionary) {
  if (!FEATURE_LOCALES.includes(code) || !dictionary) return;
  for (const [id, messages] of featureMessages.entries()) {
    dictionary.features = dictionary.features || {};
    dictionary.features[id] = messages[code];
  }
}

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

/**
 * Make sure a locale's dictionary is loaded (cached ones resolve at once).
 *
 * @param {string} id
 * @returns {Promise<boolean>} true when the dictionary is available.
 */
export async function ensureLocale(id) {
  // English is the fallback for any key a locale lacks: always have it loaded
  // first, otherwise a missing key would show as a raw "a.b.c" key.
  if (id !== 'en' && !dictionaries.en && LOADERS.en) await ensureLocale('en');
  if (dictionaries[id]) return true;
  const load = LOADERS[id];
  if (!load) return false;
  if (pendingLoads.has(id)) return pendingLoads.get(id);
  const task = load()
    .then((mod) => {
      const dictionary = mod.default ?? mod[id];
      if (!dictionary) return false;
      dictionaries[id] = dictionary;
      applyFeatureMessages(id, dictionary);
      return true;
    })
    .catch((error) => {
      console.warn(`Could not load locale "${id}"`, error);
      return false;
    })
    .finally(() => {
      pendingLoads.delete(id);
    });
  pendingLoads.set(id, task);
  return task;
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
    if (await ensureLocale('nl')) return setLocale('nl');
    await ensureLocale('en');
    return setLocale('en');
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
 * files. Every feature provides the four original languages (`nl`, `fr`, `de`,
 * `en`); the other languages carry their feature copy inside their own locale
 * file. Messages apply to any already-loaded locale immediately and to any
 * future locale loaded via `ensureLocale`.
 *
 * @param {string} id - Feature id (e.g. `'ghostHand'`).
 * @param {{ nl: object, fr: object, de: object, en: object }} messages
 */
export function registerFeatureMessages(id, messages) {
  for (const code of FEATURE_LOCALES) {
    if (!messages[code]) throw new Error(`feature "${id}" is missing locale "${code}"`);
  }
  featureMessages.set(id, messages);
  for (const code of FEATURE_LOCALES) {
    const dictionary = dictionaries[code];
    if (!dictionary) continue;
    dictionary.features = dictionary.features || {};
    dictionary.features[id] = messages[code];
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

/** Read a `features.<id>.*` key directly from registered feature messages if a locale isn't loaded yet. */
function readRegisteredFeature(code, parts) {
  if (parts[0] !== 'features' || parts.length < 3) return undefined;
  const entry = featureMessages.get(parts[1]);
  if (!entry || !entry[code]) return undefined;
  return parts.slice(2).reduce((value, part) => value?.[part], entry[code]);
}

/**
 * Translate a dot-separated key with optional `{variable}` interpolation.
 *
 * @param {string} key - Dot path inside the locale dictionary (e.g. `'menu.play'`).
 * @param {Record<string, string|number>} [variables] - Placeholder values to substitute.
 * @returns {string}
 */
export function t(key, variables = {}) {
  const parts = key.split('.');
  const read = (dictionary) => parts.reduce((value, part) => value?.[part], dictionary);
  const own = read(dictionaries[locale]) ?? readRegisteredFeature(locale, parts);
  let text = own ?? read(dictionaries.en) ?? readRegisteredFeature('en', parts) ?? key;
  if (text && typeof text === 'object') {
    const count = variables.count ?? variables.n;
    text = 'other' in text ? selectPlural(text, count, own != null ? locale : 'en') : key;
  }
  for (const [name, value] of Object.entries(variables)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

// English data names from the authored level definitions, used only when a locale is
// missing a key: the UI should never show a raw "levels.N" key.
const dataNames = new Map(ORIGINAL_LEVELS.map((level) => [level.id, level.name]));

/**
 * Look up the localized display name for a campaign level.
 *
 * @param {number} id - Level ID (1..200).
 * @returns {string}
 */
export function levelName(id) {
  const key = `levels.${id}`;
  const text = t(key);
  return text === key ? (dataNames.get(id) ?? EN_LEVEL_NAMES[id] ?? key) : text;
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
