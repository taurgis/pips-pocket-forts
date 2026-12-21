// SPDX-License-Identifier: MIT
/**
 * @file Serializable, between-battle player skill estimate.
 *
 * Tracks wins/losses and computes a gentle adaptive skill score (0..100).
 * No live match state is read or mutated here.
 */

/**
 * @typedef {Object} PlayerModel
 * @property {number} skill - Estimated player skill (0..100).
 * @property {number} battles - Total recorded battles.
 * @property {number} wins - Total won battles.
 * @property {number} losses - Total lost battles.
 * @property {number} streak - Recent form: consecutive comfortable wins (+) or losses (-), -8..8.
 */

/**
 * @typedef {Object} DifficultyProfile
 * @property {number} skill - Resolved skill used for this match (0..100), streak adjustment included.
 * @property {number} streakAdjust - Skill points added (+) or removed (-) by recent form (-20..12).
 * @property {number} cadenceScale - Multiplier on level `aiCadence` (0.65..1.35).
 * @property {number} noise - Decision scoring noise (0.03..0.35).
 * @property {number} coordination - Multi-source coordination factor (0..1).
 * @property {number} prediction - Incoming troop prediction factor (0.1..1).
 * @property {'Adaptive'|'Relaxed'|'Tactician'} label - Human-readable preset label.
 */

const MIN_SKILL = 0;
const MAX_SKILL = 100;
const MAX_COUNT = 1000000;
const MAX_STREAK = 8;
/** Largest skill drop (after repeated losses) and rise (after easy wins) from recent form. */
export const MAX_EASE = 20;
export const MAX_RAMP = 12;
const DEFAULT_SKILL = 30; // Gentle first impression for a new (often young) player.

export const DEFAULT_PLAYER_MODEL = Object.freeze({
  skill: DEFAULT_SKILL,
  battles: 0,
  wins: 0,
  losses: 0,
  streak: 0,
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function cleanCount(value) {
  return Math.floor(clamp(finiteOr(value, 0), 0, MAX_COUNT));
}

function cleanModel(value) {
  const source = value && typeof value === 'object' ? value : {};
  const wins = cleanCount(source.wins);
  const losses = cleanCount(source.losses);
  const recordedBattles = cleanCount(source.battles);
  return {
    skill: clamp(finiteOr(source.skill, DEFAULT_SKILL), MIN_SKILL, MAX_SKILL),
    // Keep ordinary saved data consistent even if an older save omitted battles.
    battles: Math.max(recordedBattles, Math.min(MAX_COUNT, wins + losses)),
    wins,
    losses,
    streak: Math.round(clamp(finiteOr(source.streak, 0), -MAX_STREAK, MAX_STREAK)),
  };
}

/** Return a fresh, safe model; invalid fields fall back and all fields are bounded. */
export function createPlayerModel(saved) {
  return cleanModel(saved);
}

// A comfortable win (fewer than 3 forts lost) extends a win streak; a hard-fought win ends
// it without counting as a loss; a loss extends a loss streak.
function nextStreak(streak, won, towersLost) {
  if (won) return towersLost >= 3 ? 0 : Math.max(0, streak) + 1;
  return Math.min(0, streak) - 1;
}

/**
 * Subtle between-battle dynamic difficulty: ease after repeated losses, ramp after
 * a run of easy wins. Only moves the AI's decision-quality knobs, never troops.
 * Returns skill points to add (-MAX_EASE..MAX_RAMP).
 */
export function streakAdjustment(streak) {
  const s = Math.round(clamp(finiteOr(streak, 0), -MAX_STREAK, MAX_STREAK));
  if (s <= -2) return -Math.min(MAX_EASE, 6 * (-s - 1));
  if (s >= 3) return Math.min(MAX_RAMP, 4 * (s - 2));
  return 0;
}

/**
 * Purely apply one battle result. Wins move skill up faster than losses move it down;
 * captures, speed, and towers lost only make a small, bounded performance adjustment.
 */
export function updatePlayerModel(model, result) {
  const current = cleanModel(model);
  if (!result || typeof result !== 'object' || typeof result.won !== 'boolean') {
    return current;
  }

  const duration = clamp(finiteOr(result.duration, 0), 0, 3600);
  const captures = clamp(finiteOr(result.captures, 0), 0, 100);
  const towersLost = clamp(finiteOr(result.towersLost, 0), 0, 100);
  const lossPressure = Math.min(0.5, towersLost * 0.05);
  let delta;

  if (result.won) {
    const captureBonus = Math.min(1, captures * 0.1);
    const speedBonus = duration > 0 && duration <= 120 ? 0.5 : 0;
    delta = 2 + captureBonus + speedBonus - lossPressure; // Always positive.
  } else {
    // A long, close battle is only very slightly less discouraging than a quick loss.
    const longBattleRelief = duration >= 300 ? 0.25 : 0;
    delta = -1 - lossPressure + longBattleRelief; // Always negative and gentle.
  }

  const skill = Math.round((current.skill + delta) * 100) / 100;
  return cleanModel({
    skill,
    battles: current.battles + 1,
    wins: current.wins + (result.won ? 1 : 0),
    losses: current.losses + (result.won ? 0 : 1),
    streak: nextStreak(current.streak, result.won, towersLost),
  });
}

/** Map player skill to bounded AI decision quality; explicit modes are stable presets. */
export function getDifficulty(model, mode) {
  const selected = mode === 'relaxed' || mode === 'tactician' ? mode : 'auto';
  const player = cleanModel(model);
  const streakAdjust = selected === 'auto' ? streakAdjustment(player.streak) : 0;
  const skill = selected === 'relaxed' ? 20 : selected === 'tactician' ? 90
    : clamp(player.skill + streakAdjust, MIN_SKILL, MAX_SKILL);
  const t = clamp(skill / 100, 0, 1);
  const round = (value) => Math.round(value * 1000) / 1000;

  return {
    skill: round(clamp(skill, MIN_SKILL, MAX_SKILL)),
    streakAdjust,
    cadenceScale: round(clamp(1.35 - 0.7 * t, 0.65, 1.35)),
    noise: round(clamp(0.35 - 0.32 * t, 0.03, 0.35)),
    coordination: round(clamp(0.2 + 0.8 * t, 0, 1)),
    prediction: round(clamp(0.25 + 0.75 * t, 0.1, 1)),
    label: selected === 'auto' ? 'Adaptive' : selected === 'relaxed' ? 'Relaxed' : 'Tactician',
  };
}
