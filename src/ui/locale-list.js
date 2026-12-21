// SPDX-License-Identifier: MIT
/**
 * @file Every UI language the game ships, in picker order. Dependency-free so
 * the save store, the i18n core and the picker can all share it.
 *
 * `name` is the endonym (the language in its own name and script, never a
 * flag); `english` is used for tests/docs. Order follows the common practice of
 * Latin-script endonyms alphabetically, then other scripts (Cyrillic, Arabic,
 * Devanagari, CJK), so a child always finds a language in the same spot.
 * See docs/research/languages.md.
 */
export const LOCALES = [
  { id: 'id', name: 'Bahasa Indonesia', english: 'Indonesian' },
  { id: 'de', name: 'Deutsch', english: 'German' },
  { id: 'en', name: 'English', english: 'English' },
  { id: 'es', name: 'Español', english: 'Spanish' },
  { id: 'fr', name: 'Français', english: 'French' },
  { id: 'it', name: 'Italiano', english: 'Italian' },
  { id: 'nl', name: 'Nederlands', english: 'Dutch' },
  { id: 'pl', name: 'Polski', english: 'Polish' },
  { id: 'pt', name: 'Português', english: 'Portuguese (Brazil)' },
  { id: 'tr', name: 'Türkçe', english: 'Turkish' },
  { id: 'ru', name: 'Русский', english: 'Russian' },
  { id: 'ar', name: 'العربية', english: 'Arabic', dir: 'rtl' },
  { id: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { id: 'zh-Hans', name: '简体中文', english: 'Chinese (Simplified)' },
  { id: 'ja', name: '日本語', english: 'Japanese' },
  { id: 'ko', name: '한국어', english: 'Korean' },
];

/** All supported locale ids. */
export const LOCALE_IDS = LOCALES.map((locale) => locale.id);

/**
 * Map one BCP 47 tag (e.g. `pt-PT`, `zh-CN`, `zh-Hant-TW`, `fr-BE`) to a
 * supported locale id, or null. All Chinese variants use Simplified Chinese
 * for now (no Traditional locale yet); Portuguese variants use `pt` (pt-BR wording).
 *
 * @param {string} tag
 * @returns {string|null}
 */
export function matchLocale(tag) {
  const lower = String(tag || '').trim().replace('_', '-').toLowerCase();
  if (!lower) return null;
  const base = lower.split('-')[0];
  if (base === 'zh') return 'zh-Hans';
  // Norwegian/Afrikaans etc. are not mapped: only exact base matches count.
  return LOCALE_IDS.includes(base) ? base : null;
}
