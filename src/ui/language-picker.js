// SPDX-License-Identifier: MIT
/**
 * @file Shared language picker: one entry button (globe + current language)
 * used in the menu top bar and the child settings card, and one sheet with a
 * grid of endonym tiles (each language in its own name and script, never a
 * flag). Pure HTML builders + a small keyboard binder; the modal lives in ui.js.
 * Research: docs/research/languages.md.
 */
import { LOCALES } from './locale-list.js';

const displayNames = new Map();

/** Escape text for HTML attributes/content. */
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Name of language `id` written in the UI language `uiLocale` (e.g. Arabic in
 * Dutch = "Arabisch"), via `Intl.DisplayNames` (Safari 14.1+). Falls back to
 * the English name.
 *
 * @param {string} id
 * @param {string} uiLocale
 * @returns {string}
 */
export function languageNameIn(id, uiLocale) {
  const entry = LOCALES.find((locale) => locale.id === id);
  try {
    if (!displayNames.has(uiLocale)) displayNames.set(uiLocale, new Intl.DisplayNames([uiLocale], { type: 'language' }));
    const name = displayNames.get(uiLocale).of(id === 'pt' ? 'pt-BR' : id);
    if (name && name !== id) return name.charAt(0).toLocaleUpperCase(uiLocale) + name.slice(1);
  } catch { /* old engine */ }
  return entry?.english || id;
}

/** Endonym of a locale id. */
export function endonym(id) {
  return LOCALES.find((locale) => locale.id === id)?.name || id;
}

/**
 * The entry button: globe, the current language in its own script, chevron.
 *
 * @param {string} current - Active locale id.
 * @param {{ id: string, label: string, className?: string, globe: string, chevron: string }} options
 * @returns {string}
 */
export function languageEntryHtml(current, { id, label, className = '', globe, chevron }) {
  const entry = LOCALES.find((locale) => locale.id === current);
  return `<button id="${id}" type="button" class="lang-entry ${className}" aria-haspopup="dialog" aria-label="${esc(label)}">${globe}<span class="lang-entry-name" lang="${current}" dir="${entry?.dir || 'ltr'}">${esc(endonym(current))}</span>${chevron}</button>`;
}

/**
 * The grid of tiles: endonym big, the name in the current UI language small,
 * the chosen language marked with a check and `aria-current`.
 *
 * @param {string} current
 * @param {{ chosenLabel: string, check: string }} options
 * @returns {string}
 */
export function languageGridHtml(current, { chosenLabel, check }) {
  const tiles = LOCALES.map((locale) => {
    const chosen = locale.id === current;
    const local = languageNameIn(locale.id, current);
    const sub = chosen ? chosenLabel : local;
    return `<li><button type="button" class="lang-tile${chosen ? ' is-current' : ''}" data-lang="${locale.id}" data-fk="lang-${locale.id}"${chosen ? ' aria-current="true"' : ''} aria-label="${esc(locale.name)}${local !== locale.name ? `, ${esc(local)}` : ''}${chosen ? `, ${esc(chosenLabel)}` : ''}">`
      + `<span class="lang-tile-name" lang="${locale.id}" dir="${locale.dir || 'ltr'}">${esc(locale.name)}</span>`
      + `<small class="lang-tile-sub">${esc(sub)}</small>${chosen ? `<span class="lang-tile-check" aria-hidden="true">${check}</span>` : ''}</button></li>`;
  }).join('');
  return `<ul class="lang-grid" role="list">${tiles}</ul>`;
}

/**
 * Click + arrow-key navigation for the tile grid (arrows follow the visual
 * order, mirrored in right-to-left layouts).
 *
 * @param {ParentNode} root
 * @param {(id: string) => void} onPick
 */
export function bindLanguageGrid(root, onPick) {
  const tiles = [...root.querySelectorAll('.lang-tile')];
  tiles.forEach((tile, index) => {
    tile.addEventListener('click', () => onPick(tile.dataset.lang));
    tile.addEventListener('keydown', (event) => {
      const rtl = document.documentElement.dir === 'rtl';
      const columns = Math.max(1, tiles.filter((other) => other.offsetTop === tiles[0].offsetTop).length);
      const step = {
        ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: columns, ArrowUp: -columns,
        Home: -index, End: tiles.length - 1 - index,
      }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      tiles[Math.max(0, Math.min(tiles.length - 1, index + step))].focus();
    });
  });
}
