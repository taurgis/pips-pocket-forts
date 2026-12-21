/**
 * @file AI personalities: weight sets that make levels feel different.
 *
 * A personality only changes *taste* (what the AI values, how long it is willing
 * to wait, how much it keeps at home). It never changes troop counts or rules.
 * Weights are jittered per level with a seeded hash so a level always plays the
 * same way, while two levels with the same style still differ a little.
 */

/**
 * @typedef {Object} Personality
 * @property {string} id - builder | rusher | sniper | turtle | balanced
 * @property {number} expand - Value multiplier for neutral forts.
 * @property {number} pressure - Value multiplier for the player's forts.
 * @property {number} sibling - Value multiplier for forts of another AI colour.
 * @property {number} cost - How much troops spent weigh against the prize.
 * @property {number} snipe - Bonus multiplier for fast strikes on weakened forts.
 * @property {number} guard - How much exposure keeps troops at home.
 * @property {number} reserve - Troops always kept in a source fort.
 * @property {number} horizon - Longest siege (seconds) the AI will plan.
 * @property {number} minUtility - Utility an attack must clear.
 * @property {number} sky - Value multiplier for Balloon Treehouses.
 * @property {number} reinforce - Eagerness to feed threatened or frontier forts.
 * @property {number} plans - Extra parallel plans allowed per think.
 */

export const PERSONALITIES = Object.freeze({
  balanced: Object.freeze({
    id: 'balanced', expand: 1, pressure: 1, sibling: 0.85, cost: 1, snipe: 1, guard: 1, reserve: 3,
    horizon: 12, minUtility: 6, sky: 1, reinforce: 1, plans: 0,
  }),
  // Grabs neutrals early, snowballs, then strikes.
  builder: Object.freeze({
    id: 'builder', expand: 1.5, pressure: 0.8, sibling: 0.75, cost: 1.1, snipe: 0.8, guard: 0.9, reserve: 3,
    horizon: 12, minUtility: 6, sky: 1.2, reinforce: 1, plans: 1,
  }),
  // Early, committed pushes at the player; keeps little at home.
  rusher: Object.freeze({
    id: 'rusher', expand: 0.8, pressure: 1.4, sibling: 1.1, cost: 0.8, snipe: 1.1, guard: 0.45, reserve: 2,
    horizon: 15, minUtility: 2, sky: 1, reinforce: 0.7, plans: 1,
  }),
  // Waits for weakness (drained or freshly attacked forts) and then hits fast.
  sniper: Object.freeze({
    id: 'sniper', expand: 0.9, pressure: 1.05, sibling: 1.0, cost: 1.15, snipe: 2.2, guard: 0.8, reserve: 3,
    horizon: 9, minUtility: 10, sky: 1.4, reinforce: 0.9, plans: 0,
  }),
  // Defends deep, reinforces early, counter-strikes whoever overreaches.
  turtle: Object.freeze({
    id: 'turtle', expand: 1.1, pressure: 0.85, sibling: 0.8, cost: 1.25, snipe: 1.4, guard: 1.7, reserve: 5,
    horizon: 9, minUtility: 9, sky: 0.9, reinforce: 1.6, plans: 0,
  }),
});

export const PERSONALITY_IDS = Object.freeze(['balanced', 'builder', 'rusher', 'sniper', 'turtle']);

/** Level `aiStyle` -> personality id. `chaos` and `balanced` pick a seeded variant. */
const STYLE_TO_PERSONALITY = {
  expansion: ['builder'],
  defense: ['turtle'],
  coordination: ['rusher', 'sniper'],
  chaos: ['rusher', 'sniper', 'builder', 'turtle'],
  balanced: ['balanced', 'builder', 'sniper'],
};

/** Complementary personality order so multi-colour islands do not play identically. */
const ROTATION = ['balanced', 'builder', 'rusher', 'sniper', 'turtle'];

/** Small deterministic hash -> [0,1). Independent of the AI's own RNG stream. */
export function hash01(a, b) {
  let h = 2166136261 >>> 0;
  const text = `${a}:${b}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Resolve the personality of one AI colour on one level. Deterministic in
 * (level id, aiStyle, owner); `level.aiPersonality` overrides the style map.
 *
 * @param {{id?: any, aiStyle?: string, aiPersonality?: string}|undefined} level - Level data.
 * @param {string} owner - AI colour.
 * @returns {Personality}
 */
export function personalityFor(level, owner) {
  const id = level && level.id !== undefined ? level.id : 'anon';
  const colour = owner === 'enemy2' ? 1 : owner === 'enemy3' ? 2 : 0;
  let base;
  if (level && PERSONALITIES[level.aiPersonality]) {
    base = level.aiPersonality;
  } else {
    const deck = STYLE_TO_PERSONALITY[level && level.aiStyle] || STYLE_TO_PERSONALITY.balanced;
    base = deck[Math.floor(hash01(id, 'style') * deck.length) % deck.length];
  }
  const personaId = colour === 0 ? base : ROTATION[(ROTATION.indexOf(base) + colour * 2) % ROTATION.length];
  const source = PERSONALITIES[personaId];
  const out = { id: source.id };
  for (const key of Object.keys(source)) {
    if (key === 'id') continue;
    const jitter = key === 'plans' ? 0 : 0.88 + hash01(`${id}:${owner}`, key) * 0.24; // +-12%
    out[key] = key === 'plans' ? source[key] : source[key] * jitter;
  }
  return out;
}
