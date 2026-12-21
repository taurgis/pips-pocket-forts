/**
 * @file Persistent local save storage for Pip's Pocket Forts.
 *
 * All player data stays in the browser's `localStorage` under a single key.
 * No remote accounts, analytics, or tracking are used anywhere in the app.
 */

import { createPlayerModel } from './game/player-model.js';
import { LEVELS } from './levels.js';

const STORAGE_NAME = 'pip-pocket-forts.v2';
const LEGACY_STORAGE_NAME = 'towertactics.v1';

/**
 * @typedef {Object} SaveStore
 * @property {number} unlocked - Highest unlocked level ID (1..LEVELS.length).
 * @property {number[]} beaten - Level IDs that the player has won at least once.
 * @property {Record<string, number>} stars - Earned star ratings (1..3) keyed by level ID.
 * @property {boolean} muted - Whether sound effects and music are muted.
 * @property {'nl'|'fr'|'de'|'en'} locale - Active UI language code.
 * @property {'auto'|'relaxed'|'tactician'} aiMode - Chosen opponent difficulty mode.
 * @property {'auto'|'high'|'balanced'|'battery'} qualityMode - Graphics quality preset mode.
 * @property {boolean} reducedMotion - Whether animations and camera shakes are softened.
 * @property {boolean} coachSeen - Whether the introductory coach tooltip was dismissed.
 * @property {import('./game/player-model.js').PlayerModel} playerModel - Adaptive skill estimate.
 */

const DEFAULTS = {
  unlocked: 1,
  beaten: [],
  stars: {},
  muted: false,
  locale: 'nl',
  aiMode: 'auto',
  qualityMode: 'auto',
  reducedMotion: false,
  coachSeen: false,
  playerModel: createPlayerModel(),
};

/**
 * Load and sanitize the player's save state from `localStorage`.
 * Falls back cleanly to defaults if storage is empty, corrupt, or unavailable
 * (for example, in restricted private-browsing contexts).
 *
 * @returns {SaveStore}
 */
export function loadStore() {
  let saved = {};
  try {
    const currentRaw = localStorage.getItem(STORAGE_NAME) || 'null';
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_NAME) || '{}';
    saved = JSON.parse(currentRaw) || JSON.parse(legacyRaw);
  } catch {
    saved = {};
  }

  const store = { ...DEFAULTS, ...saved };
  store.unlocked = Math.max(1, Math.min(LEVELS.length, Number(store.unlocked) || 1));
  store.beaten = Array.isArray(store.beaten)
    ? store.beaten.filter((id) => Number.isInteger(id))
    : [];
  store.stars = store.stars && typeof store.stars === 'object' ? store.stars : {};
  store.locale = ['nl', 'fr', 'de', 'en'].includes(store.locale) ? store.locale : 'nl';
  store.aiMode = ['auto', 'relaxed', 'tactician'].includes(store.aiMode) ? store.aiMode : 'auto';
  store.qualityMode = ['auto', 'high', 'balanced', 'battery'].includes(store.qualityMode)
    ? store.qualityMode
    : 'auto';
  store.playerModel = createPlayerModel(store.playerModel);
  return store;
}

/**
 * Persist the player's save state to `localStorage`.
 * Silently ignores quota/privacy-mode write errors so gameplay is never interrupted.
 *
 * @param {SaveStore} store - Current save object to serialize.
 */
export function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_NAME, JSON.stringify(store));
  } catch {
    // Private browsing mode: keep progress in memory for this session only.
  }
}
