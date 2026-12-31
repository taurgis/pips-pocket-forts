/**
 * @file Persistent local save storage for Pip's Pocket Forts.
 *
 * All player data stays in the browser's `localStorage` under a single key.
 * No remote accounts, analytics, or tracking are used anywhere in the app.
 */

import { createPlayerModel } from '../core/player-model.js';
import { LEVEL_COUNT } from '../levels/catalog.js';
import { FEAT_IDS } from '../core/sticker-feats.js';
import { LIMIT_CHOICES, BREAK_CHOICES, localDay } from './play-limits.js';
import { LOCALE_IDS } from 'pips-engine/i18n/locale-list.js';
import { cleanLog } from 'pips-engine/platform/play-log.js';
import { mergeSave } from './save-merge.js';

const STORAGE_NAME = 'pip-pocket-forts.v2';
const LEGACY_STORAGE_NAME = 'towertactics.v1';
const BACKUP_STORAGE_NAME = 'pip-pocket-forts.v2.backup';
const PROBE_NAME = 'pip-pocket-forts.v2.probe';
const ENVELOPE_VERSION = 2;

/**
 * @typedef {Object} SaveStore
 * @property {number} unlocked - Highest unlocked level ID (1..LEVELS.length).
 * @property {number[]} beaten - Level IDs that the player has won at least once.
 * @property {Record<string, number>} stars - Earned star ratings (1..3) keyed by level ID.
 * @property {Record<string, true>} medals - Challenge medals ("Pip's challenge" met) keyed by level ID; never removed by play.
 * @property {Record<string, number>} stickers - Pip's album: tactical sticker feat id → how often it was earned (1..9999). Never lowered by play; never derived from beaten islands.
 * @property {boolean} muted - Whether sound effects and music are muted.
 * @property {boolean} soundChosen - True once the player toggled sound themselves.
 * @property {string|null} locale - Language the player picked, or `null` to follow the browser language.
 * @property {boolean} localeChosen - True once the player picked a language in the menu.
 * @property {'auto'|'relaxed'|'tactician'} aiMode - Chosen opponent difficulty mode.
 * @property {'auto'|'high'|'balanced'|'battery'} qualityMode - Graphics quality preset mode.
 * @property {boolean} reducedMotion - Whether animations and camera shakes are softened.
 * @property {boolean} coachSeen - Whether the introductory coach tooltip was dismissed.
 * @property {boolean} soundInvited - True once the one-time "hear Pip?" invitation was shown.
 * @property {boolean} readAloud - Whether the read-aloud (voice) buttons are shown.
 * @property {boolean} crashReports - A grown-up opted in to anonymous crash reports (off by default).
 * @property {boolean} crashPromptDismissed - The grown-up said "no thanks" to the crash-report invitation.
 * @property {{master: number, music: number, sfx: number}} volumes - Player mix, 0-10 steps per bus.
 * @property {boolean} leftHanded - Mirror the in-game buttons to the other side (body class `layout-left`).
 * @property {{ limitMin: number, breakEvery: number }} parental - Grown-ups corner: daily limit in minutes (0 = off) and break reminder every N islands (0 = off).
 * @property {{ day: string, seconds: number, bonus: number, islands: number, sinceBreak: number }} playToday - Play time on one local day (resets itself on a new day).
 * @property {import('../core/player-model.js').PlayerModel} playerModel - Adaptive skill estimate.
 * @property {import('pips-engine/platform/play-log.js').PlayLog} playLog - The days before today, the last 28 with play: seconds and islands.
 */

const DEFAULTS = {
  unlocked: 1,
  beaten: [],
  stars: {},
  medals: {},
  stickers: {},
  // Sound starts OFF: a game that suddenly plays music can startle a child or
  // a classroom. Once the player turns it on, that choice is remembered.
  muted: true,
  soundChosen: false,
  locale: null,
  localeChosen: false,
  aiMode: 'auto',
  qualityMode: 'auto',
  reducedMotion: false,
  coachSeen: false,
  soundInvited: false,
  readAloud: true,
  leftHanded: false,
  volumes: { master: 10, music: 10, sfx: 8 },
  // Opt-in crash reports (grown-ups corner): never on unless a grown-up chose it.
  crashReports: false,
  crashPromptDismissed: false,
  // parental and playToday are built fresh in `sanitize()` (no shared objects).
  // playerModel is created fresh in `sanitize()` so no shared object leaks out.
};

/**
 * @typedef {Object} LoadInfo
 * @property {'main'|'backup'|'legacy'|'defaults'} source - Where the last load got its data.
 * @property {boolean} recovered - True when the main save was unusable and an older copy was used.
 */

/** @typedef {'ok'|'recovered'|'sessionOnly'} StorageHealth */
/** @typedef {'ok'|'invalid'|'storage_failed'} ImportStatus */
/** @typedef {{ ok: boolean, status: ImportStatus }} ImportResult */

/**
 * Per save object that a tab holds: the stored text it last read or wrote, and the save as it was then.
 * Without it a tab that heard nothing of another tab would write its own older save over the newer one.
 *
 * @type {WeakMap<SaveStore, { seen: string|null, base: SaveStore }>}
 */
const known = new WeakMap();

/** @type {LoadInfo} */
let lastLoadInfo = { source: 'defaults', recovered: false };
/** @type {StorageHealth} */
let storageHealth = 'ok';

/**
 * Tell which storage slot the last `loadStore()` used, and whether it had to recover.
 * Useful for showing a friendly "we restored your progress" message later.
 *
 * @returns {LoadInfo}
 */
/** Each bus is an integer step 0-10; anything else falls back to the default. */
function sanitizeVolumes(raw) {
  const out = { ...DEFAULTS.volumes };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of ['master', 'music', 'sfx']) {
    const v = raw[key];
    if (Number.isInteger(v) && v >= 0 && v <= 10) out[key] = v;
  }
  return out;
}

export function getLastLoadInfo() {
  return { ...lastLoadInfo };
}

/**
 * Report the current browser storage health (`'ok'`, `'recovered'`, or `'sessionOnly'`).
 *
 * @returns {StorageHealth}
 */
export function getStorageHealth() {
  return storageHealth;
}

/**
 * Small, fast string hash (FNV-1a, 32 bit) used to detect half-written saves.
 * Not for security, only for noticing accidental corruption.
 *
 * @param {string} text
 * @returns {string} Hash as 8 hex characters.
 */
function checksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** @param {unknown} value @returns {boolean} */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Turn any value into a complete, safe save object. Never throws.
 * Bad fields fall back to defaults; progress is never locked away.
 *
 * @param {unknown} input - Parsed (possibly garbage) save data.
 * @returns {SaveStore}
 */
function sanitize(input) {
  const saved = isPlainObject(input) ? input : {};
  const maxLevel = LEVEL_COUNT;
  const isLevelId = (id) => Number.isInteger(id) && id >= 1 && id <= maxLevel;

  const beaten = [...new Set(Array.isArray(saved.beaten) ? saved.beaten.filter(isLevelId) : [])]
    .sort((a, b) => a - b);

  const stars = {};
  if (isPlainObject(saved.stars)) {
    for (const [key, value] of Object.entries(saved.stars)) {
      const id = Number(key);
      if (isLevelId(id) && String(id) === key && Number.isInteger(value) && value >= 1 && value <= 3) {
        stars[key] = value;
      }
    }
  }

  const medals = {};
  if (isPlainObject(saved.medals)) {
    for (const [key, value] of Object.entries(saved.medals)) {
      const id = Number(key);
      if (isLevelId(id) && String(id) === key && value === true) medals[key] = true;
    }
  }

  const stickers = {};
  if (isPlainObject(saved.stickers)) {
    for (const id of FEAT_IDS) {
      const count = saved.stickers[id];
      if (Number.isInteger(count) && count >= 1) stickers[id] = Math.min(9999, count);
    }
  }

  // Never lock a child out of a level after they beat the one before it.
  const furthestBeaten = beaten.length ? beaten[beaten.length - 1] : 0;
  const unlocked = Math.min(
    maxLevel,
    Math.max(1, Math.floor(Number(saved.unlocked)) || 1, furthestBeaten + 1),
  );

  let playerModel;
  try {
    playerModel = createPlayerModel(saved.playerModel);
  } catch {
    playerModel = createPlayerModel();
  }

  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  return {
    ...DEFAULTS,
    unlocked,
    beaten,
    stars,
    medals,
    stickers,
    // Older saves always stored muted:false (the old default) without
    // `soundChosen`, so only a player's own choice is honoured.
    ...(saved.soundChosen === true
      ? { muted: Boolean(saved.muted), soundChosen: true }
      : { muted: true, soundChosen: false }),
    // Only a language the player picked themselves is remembered. Older saves
    // always stored 'nl' (the old default), so without `localeChosen` we follow
    // the browser language instead.
    ...pickLocale(saved),
    aiMode: pick(saved.aiMode, ['auto', 'relaxed', 'tactician'], DEFAULTS.aiMode),
    qualityMode: pick(saved.qualityMode, ['auto', 'high', 'balanced', 'battery'], DEFAULTS.qualityMode),
    reducedMotion: Boolean(saved.reducedMotion),
    coachSeen: Boolean(saved.coachSeen),
    soundInvited: Boolean(saved.soundInvited),
    readAloud: saved.readAloud !== false,
    leftHanded: saved.leftHanded === true,
    volumes: sanitizeVolumes(saved.volumes),
    crashReports: saved.crashReports === true,
    crashPromptDismissed: saved.crashPromptDismissed === true,
    parental: sanitizeParental(saved.parental),
    playToday: sanitizePlayToday(saved.playToday),
    playerModel,
    playLog: cleanLog(saved.playLog),
  };
}

/** @param {unknown} input @returns {SaveStore['parental']} */
function sanitizeParental(input) {
  const raw = isPlainObject(input) ? input : {};
  return {
    limitMin: LIMIT_CHOICES.includes(raw.limitMin) ? raw.limitMin : 0,
    breakEvery: BREAK_CHOICES.includes(raw.breakEvery) ? raw.breakEvery : 0,
  };
}

/** @param {unknown} input @returns {SaveStore['playToday']} */
function sanitizePlayToday(input) {
  const raw = isPlainObject(input) ? input : {};
  const count = (value, max) => (Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0);
  const day = typeof raw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.day) ? raw.day : '';
  return {
    day,
    seconds: count(raw.seconds, 86400),
    bonus: count(raw.bonus, 1440),
    islands: count(raw.islands, 9999),
    sinceBreak: count(raw.sinceBreak, 9999),
  };
}

/**
 * Wipe the campaign progress (islands, stars, skill) and the days of play, but keep the
 * grown-ups' settings (language, limits, graphics) and today's play time. Mutates and returns `store`.
 *
 * @param {SaveStore} store
 * @returns {SaveStore}
 */
export function resetProgress(store) {
  // First, or the save after it would bring back what another tab stored meanwhile.
  syncStore(store);
  const fresh = sanitize({});
  store.unlocked = fresh.unlocked;
  store.beaten = fresh.beaten;
  store.stars = fresh.stars;
  store.medals = fresh.medals;
  store.stickers = fresh.stickers;
  store.playerModel = fresh.playerModel;
  store.coachSeen = false;
  store.playLog = {};
  return store;
}

/**
 * Keep the saved language only when the player explicitly chose it.
 *
 * @param {Record<string, unknown>} saved - Raw (untrusted) save object.
 * @returns {{ locale: SaveStore['locale'], localeChosen: boolean }}
 */
function pickLocale(saved) {
  const valid = LOCALE_IDS.includes(saved.locale);
  if (saved.localeChosen === true && valid) return { locale: saved.locale, localeChosen: true };
  return { locale: null, localeChosen: false };
}

/**
 * Parse stored text into a save object, or `null` if it cannot be trusted.
 * Accepts the checksummed envelope and the old plain-object v2 format.
 *
 * @param {string|null|undefined} raw
 * @returns {SaveStore|null}
 */
function parseSave(raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const isEnvelope = 'checksum' in parsed && 'data' in parsed;
    if (isEnvelope) {
      if (parsed.version !== ENVELOPE_VERSION || !isPlainObject(parsed.data)) return null;
      if (parsed.checksum !== checksum(JSON.stringify(parsed.data))) return null;
      return sanitize(parsed.data);
    }
    return sanitize(parsed); // Old save from before envelopes existed.
  } catch {
    return null;
  }
}

/** @param {string} name @returns {string|null} */
function readKey(name) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

/**
 * Load and sanitize the player's save state from `localStorage`.
 * Tries the main save, then the backup, then the legacy key, then defaults.
 * Never throws (for example, in restricted private-browsing contexts).
 * Use `getLastLoadInfo()` to see which source was used.
 *
 * @returns {SaveStore}
 */
export function loadStore() {
  const mainRaw = readKey(STORAGE_NAME);
  const attempts = [
    ['main', mainRaw],
    ['backup', readKey(BACKUP_STORAGE_NAME)],
    ['legacy', readKey(LEGACY_STORAGE_NAME)],
  ];
  for (const [source, raw] of attempts) {
    const store = parseSave(raw);
    if (store) {
      const recovered = source === 'backup' || (source === 'legacy' && mainRaw !== null);
      lastLoadInfo = { source, recovered };
      storageHealth = recovered ? 'recovered' : 'ok';
      return remember(store, mainRaw);
    }
  }
  lastLoadInfo = { source: 'defaults', recovered: false };
  storageHealth = 'ok';
  return remember(sanitize({}), mainRaw);
}

/**
 * @param {SaveStore} store
 * @param {string|null} seen - What the main key holds, as far as this tab knows.
 * @param {SaveStore} [base] - The save that goes with it.
 * @returns {SaveStore} `store`
 */
function remember(store, seen, base = store) {
  // A copy: the game counts and awards in place, and that has to stay a change against `base`.
  known.set(store, { seen, base: sanitize(base) });
  return store;
}

/**
 * Take in what another tab or window stored since this one last read or wrote: its save, with what was
 * changed here on top. Changes `store` itself.
 *
 * @param {SaveStore} store - A save from `loadStore()`; any other object is left as it is.
 * @returns {SaveStore|null} How `store` was before, or null when nothing changed.
 */
export function syncStore(store) {
  const last = known.get(store);
  if (!last) return null;
  const raw = readKey(STORAGE_NAME);
  if (raw === last.seen) return null;
  const theirs = parseSave(raw);
  if (!theirs) return null;
  const before = sanitize(store);
  const merged = mergeSave(last.base, before, theirs);
  remember(store, raw, theirs);
  if (JSON.stringify(sanitize(merged)) === JSON.stringify(before)) return null;
  Object.assign(store, merged);
  return before;
}

/**
 * Wrap a save object in a checksummed envelope and return it as text.
 *
 * @param {SaveStore} store
 * @returns {string}
 */
function buildEnvelope(store) {
  const data = sanitize(store);
  return JSON.stringify({
    version: ENVELOPE_VERSION,
    savedAt: new Date().toISOString(),
    checksum: checksum(JSON.stringify(data)),
    data,
  });
}

/**
 * Persist the player's save state to `localStorage`, on top of what another tab may have stored.
 * The previous good save is kept as a backup, and the new write is read back
 * and verified. Silently ignores quota/privacy-mode errors so gameplay is
 * never interrupted.
 *
 * @param {SaveStore} store - Current save object to serialize.
 * @returns {boolean} True when the save was written and verified.
 */
export function saveStore(store) {
  syncStore(store);
  try {
    const envelope = buildEnvelope(store);
    const previous = readKey(STORAGE_NAME);
    // Only copy to the backup when the current main save is known to be good.
    if (previous !== null && parseSave(previous)) {
      try {
        localStorage.setItem(BACKUP_STORAGE_NAME, previous);
      } catch {
        // Backup is a bonus; keep going.
      }
    }
    localStorage.setItem(STORAGE_NAME, envelope);
    if (localStorage.getItem(STORAGE_NAME) === envelope) {
      remember(store, envelope);
      storageHealth = 'ok';
      return true;
    }
    // Write came back different: put the previous good save back if we can.
    if (previous !== null && parseSave(previous)) localStorage.setItem(STORAGE_NAME, previous);
    storageHealth = 'sessionOnly';
    return false;
  } catch {
    // Private browsing mode: keep progress in memory for this session only.
    storageHealth = 'sessionOnly';
    return false;
  }
}

/**
 * Whether this browser keeps the progress: the last write did not fail and a write works now.
 * It writes a key of its own and takes it away again, so no save changes.
 *
 * @returns {boolean}
 */
export function storageWorks() {
  if (storageHealth === 'sessionOnly') return false;
  try {
    localStorage.setItem(PROBE_NAME, 'x');
    localStorage.removeItem(PROBE_NAME);
    return true;
  } catch {
    return false;
  }
}

/**
 * Export a save as text a parent can copy somewhere safe.
 * Uses the provided live `store` when given, or falls back to `loadStore()`.
 *
 * @param {SaveStore} [store]
 * @returns {string} JSON text that `importSave()` understands.
 */
export function exportSave(store) {
  return buildEnvelope(store ?? loadStore());
}

/**
 * Restore a save from text made by `exportSave()` (or an old plain save),
 * distinguishing invalid backup text from browser storage write failures.
 *
 * @param {string} text
 * @returns {ImportResult}
 */
export function importSaveDetailed(text) {
  const store = parseSave(text);
  if (!store) return { ok: false, status: 'invalid' };
  const current = parseSave(readKey(STORAGE_NAME)) ?? parseSave(readKey(BACKUP_STORAGE_NAME));
  // A backup never switches crash reports on: a grown-up chooses that on this device.
  store.crashReports = store.crashReports && current?.crashReports === true;
  // Nor does it give back the time that was played today: what this device counted today stays.
  if (current?.playToday.day === localDay()) store.playToday = current.playToday;
  if (!saveStore(store)) return { ok: false, status: 'storage_failed' };
  return { ok: true, status: 'ok' };
}

/**
 * Restore a save from text made by `exportSave()` (or an old plain save).
 * Invalid text changes nothing.
 *
 * @param {string} text
 * @returns {boolean} True when the text was valid and has been saved.
 */
export function importSave(text) {
  return importSaveDetailed(text).ok;
}

/**
 * Take over what another tab or window of the game writes, as it happens and when this page comes back
 * from the page cache, which hears nothing while away. A write that changes nothing is skipped.
 *
 * @param {() => SaveStore} getCurrent - The save this tab holds now.
 * @param {(before: SaveStore) => void} onChange - After the current save took the other one in.
 * @param {Window|null} [target]
 */
export function watchStore(getCurrent, onChange, target = typeof window !== 'undefined' ? window : null) {
  const look = () => {
    const before = syncStore(getCurrent());
    if (before) onChange(before);
  };
  target?.addEventListener('storage', (event) => {
    if (event.key === STORAGE_NAME) look();
  });
  target?.addEventListener('pageshow', (event) => {
    if (event.persisted) look();
  });
}
