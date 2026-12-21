/**
 * @file Lightweight internationalization (i18n) helper supporting NL, FR, DE, and EN.
 *
 * Dutch (`nl`) is the default language. Missing keys gracefully fall back to English
 * and finally to the raw key string so the UI never crashes on an incomplete locale.
 */

import { nl } from './locales/nl.js';
import { fr } from './locales/fr.js';
import { de } from './locales/de.js';
import { en } from './locales/en.js';
import { LEVELS } from '../levels/index.js';

/** Metadata for every supported UI locale shown in the language switcher. */
export const LOCALES = [
  { id: 'nl', label: 'NL', name: 'Nederlands' },
  { id: 'fr', label: 'FR', name: 'Français' },
  { id: 'de', label: 'DE', name: 'Deutsch' },
  { id: 'en', label: 'EN', name: 'English' },
];

const dictionaries = { nl, fr, de, en };
let locale = 'nl';

/**
 * Set the active language code and update `<html lang="...">`.
 * Falls back to `'nl'` for unsupported locale codes.
 *
 * @param {'nl'|'fr'|'de'|'en'} next - Target locale identifier.
 * @returns {'nl'|'fr'|'de'|'en'} The applied locale identifier.
 */
export function setLocale(next) {
  locale = dictionaries[next] ? next : 'nl';
  document.documentElement.lang = locale;
  return locale;
}

/**
 * Pick the best supported language from the browser/device settings
 * (`navigator.languages`, e.g. `['fr-BE', 'nl']` → `'fr'`). Falls back to
 * Dutch when none of the preferred languages is supported.
 *
 * @param {{ languages?: readonly string[], language?: string }} [nav] - Navigator (stub in tests).
 * @returns {'nl'|'fr'|'de'|'en'}
 */
export function detectBrowserLocale(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const preferred = nav.languages && nav.languages.length ? nav.languages : [nav.language];
  for (const tag of preferred) {
    const code = String(tag || '').toLowerCase().slice(0, 2);
    if (dictionaries[code]) return code;
  }
  return 'nl';
}

/**
 * Get the currently active locale code.
 *
 * @returns {'nl'|'fr'|'de'|'en'}
 */
export function getLocale() {
  return locale;
}

/**
 * Register a feature's own translations under `features.<id>.*` so feature
 * modules (src/ui/features/*) ship their copy without editing the big locale
 * files. Every feature must provide all four languages.
 *
 * @param {string} id - Feature id (e.g. `'ghostHand'`).
 * @param {{ nl: object, fr: object, de: object, en: object }} messages
 */
export function registerFeatureMessages(id, messages) {
  for (const code of Object.keys(dictionaries)) {
    if (!messages[code]) throw new Error(`feature "${id}" is missing locale "${code}"`);
    const dictionary = dictionaries[code];
    dictionary.features = dictionary.features || {};
    dictionary.features[id] = messages[code];
  }
}

/**
 * Translate a dot-separated key with optional `{variable}` interpolation.
 *
 * @param {string} key - Dot path inside the locale dictionary (e.g. `'menu.play'`).
 * @param {Record<string, string|number>} [variables] - Placeholder values to substitute.
 * @returns {string}
 */
export function t(key, variables = {}) {
  const read = (dictionary) => key.split('.').reduce((value, part) => value?.[part], dictionary);
  let text = read(dictionaries[locale]) ?? read(dictionaries.en) ?? key;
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
