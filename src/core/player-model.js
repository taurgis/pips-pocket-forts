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
 */

/**
 * @typedef {Object} DifficultyProfile
 * @property {number} skill - Resolved skill used for this match (0..100).
 * @property {number} cadenceScale - Multiplier on level `aiCadence` (0.65..1.35).
 * @property {number} noise - Decision scoring noise (0.03..0.35).
 * @property {number} coordination - Multi-source coordination factor (0..1).
 * @property {number} prediction - Incoming troop prediction factor (0.1..1).
 * @property {'Adaptive'|'Relaxed'|'Tactician'} label - Human-readable preset label.
 */

const MIN_SKILL = 0;
const MAX_SKILL = 100;
const MAX_COUNT = 1000000;
const DEFAULT_SKILL = 30; // Gentle first impression for a new (often young) player.

export const DEFAULT_PLAYER_MODEL = Object.freeze({
  skill: DEFAULT_SKILL,
  battles: 0,
  wins: 0,
  losses: 0,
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
  };
}

/** Return a fresh, safe model; invalid fields fall back and all fields are bounded. */
export function createPlayerModel(saved) {
  return cleanModel(saved);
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
  });
}

/** Map player skill to bounded AI decision quality; explicit modes are stable presets. */
export function getDifficulty(model, mode) {
  const selected = mode === 'relaxed' || mode === 'tactician' ? mode : 'auto';
  const player = cleanModel(model);
  const skill = selected === 'relaxed' ? 20 : selected === 'tactician' ? 90 : player.skill;
  const t = clamp(skill / 100, 0, 1);
  const round = (value) => Math.round(value * 1000) / 1000;

  return {
    skill: round(clamp(skill, MIN_SKILL, MAX_SKILL)),
    cadenceScale: round(clamp(1.35 - 0.7 * t, 0.65, 1.35)),
    noise: round(clamp(0.35 - 0.32 * t, 0.03, 0.35)),
    coordination: round(clamp(t, 0, 1)),
    prediction: round(clamp(0.1 + 0.9 * t, 0.1, 1)),
    label: selected === 'auto' ? 'Adaptive' : selected === 'relaxed' ? 'Relaxed' : 'Tactician',
  };
}
