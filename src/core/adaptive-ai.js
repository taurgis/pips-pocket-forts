/**
 * @file Utility-based, stream-legal adaptive opponent and AI director.
 *
 * The AI plays by the exact same rules as the player: the only game-state
 * mutation it performs is calling `engine.toggleStream`, and it never receives
 * extra troops, faster production or hidden information beyond the visible
 * board. Decisions are deterministic for a given seed, level, difficulty and
 * timestep sequence.
 *
 * How a think works (see docs/research/ai-dynamics.md):
 *  1. Forecast: `project()` predicts every fort at arrival time
 *     (troops now + production x time - incoming, with open streams and marching
 *     groups), and an influence map scores hostile pressure per fort.
 *  2. Defend: sever self-draining attacks, reinforce threatened forts only when
 *     the help can arrive in time.
 *  3. Maintain: recall empty / overkill / futile lines (no wasted troops).
 *  4. Attack: score every target with a utility (prize + snipe opportunity -
 *     troops spent - time - exposure), pick coordinated source sets, run up to
 *     a few disjoint plans. Personalities weigh the terms differently.
 *  5. Redistribute: move surplus from calm forts to the front line.
 * Big coordinated attacks on the player are telegraphed: an `aiIntent` event
 * (phase `gathering`) fires about 1.5 s before the streams open so the UI can hint.
 */
import {
  toggleStream, towerById, canReach, hasStream, isEnemy, emit, streamRate, regrowthPerSecond,
  MAX_TROOPS, summarizeForces, PLAYER, NEUTRAL, ENEMY_OWNERS,
} from './simulation.js';
import {
  buildContext, refreshContextStreams, neighborsOf, pressureAt, project, hostileIncoming,
  hostileStreamsAt, hopSeconds,
} from './ai-forecast.js';
import { personalityFor } from './ai-personality.js';

const DEFAULT_CADENCE = 3;
const DEFAULT_SEED = 0x51f15e;
/** A think happens every `aiCadence * THINK_PER_CADENCE` seconds (scaled by difficulty and director). */
const THINK_PER_CADENCE = 0.45;
const MAX_DT = 60;
const MAX_DECISIONS_PER_CALL = 4;
/** Seconds between announcing a coordinated attack and opening its streams. */
export const INTENT_DELAY = 1.5;
const INTENT_LINGER = 1.2;
const EMPTY = Object.freeze([]);
const MAX_SIEGE_STEPS = 24;
const OVERFLOW_TROOPS = 70;
const NEUTRAL_HORIZON_BONUS = 12;
const DUAL_STREAM_SURPLUS = 14;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function makeSeed(value) {
  let seed = DEFAULT_SEED;
  if (typeof value === 'number' && Number.isFinite(value)) {
    seed = Math.floor(value) >>> 0;
  } else if (typeof value === 'string') {
    seed = 2166136261;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    seed >>>= 0;
  }
  return (seed === 0 ? 0x9e3779b9 : seed) >>> 0;
}

/** Create deterministic AI state. Optional owner/owners restricts play to enemy colors. */
export function createAdaptiveAI(options) {
  let opts = {};
  if (typeof options === 'number' || typeof options === 'string') opts = { seed: options };
  else if (options && typeof options === 'object') opts = options;

  const seed = makeSeed(opts.seed);
  let owners = null; // null means every enemy color.
  if (Object.prototype.hasOwnProperty.call(opts, 'owners')) {
    const requested = Array.isArray(opts.owners) ? opts.owners : [];
    owners = ENEMY_OWNERS.filter((owner) => requested.includes(owner));
  } else if (Object.prototype.hasOwnProperty.call(opts, 'owner')) {
    owners = isEnemy(opts.owner) ? [opts.owner] : [];
  }

  return {
    seed, rngState: seed, timer: 0, decisions: 0, owners,
    clock: 0, personas: {}, pending: [], intent: null,
  };
}

// Xorshift32: tiny, serializable, and reproducible across browsers and Node.
function random(ai) {
  let x = (ai.rngState >>> 0) || 0x9e3779b9;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  ai.rngState = x >>> 0;
  return ai.rngState / 4294967296;
}

function cleanDifficulty(difficulty) {
  const source = difficulty && typeof difficulty === 'object' ? difficulty : {};
  return {
    cadenceScale: clamp(finiteOr(source.cadenceScale, 1), 0.5, 1.5),
    noise: clamp(finiteOr(source.noise, 0.25), 0, 1),
    coordination: clamp(finiteOr(source.coordination, 0.3), 0, 1),
    prediction: clamp(finiteOr(source.prediction, 0.4), 0, 1),
  };
}

// ---------------------------------------------------------------------------
// Director: subtle, bounded dynamic difficulty. Changes tempo, noise and
// coordination only; never troops, production or rules.
// ---------------------------------------------------------------------------
const NEUTRAL_DIRECTOR = Object.freeze({ cadenceMul: 1, noiseAdd: 0, coordAdd: 0, mode: 'neutral' });
const DIRECTOR_MODES = Object.freeze({
  'anti-rush': Object.freeze({ cadenceMul: 0.72, noiseAdd: 0, coordAdd: 0, mode: 'anti-rush' }),
  comeback: Object.freeze({ cadenceMul: 1.45, noiseAdd: 0.15, coordAdd: -0.25, mode: 'comeback' }),
  relief: Object.freeze({ cadenceMul: 1.25, noiseAdd: 0.08, coordAdd: -0.1, mode: 'relief' }),
  pushback: Object.freeze({ cadenceMul: 0.82, noiseAdd: -0.05, coordAdd: 0.1, mode: 'pushback' }),
  even: Object.freeze({ cadenceMul: 1, noiseAdd: 0, coordAdd: 0, mode: 'even' }),
});

// Chapter ramp: the first islands are a tutorial, so the computer thinks more slowly and
// plays a little looser there. By chapter 4 the ramp is gone (same decision quality as the
// difficulty settings say). `pressureGate` raises the utility an attack on a PLAYER fort must clear,
// so early computers expand and defend but rarely start sieges. Only tempo / noise / coordination /
// willingness to attack change; never troops. `yieldContested` (chapters 1-2) makes the computer
// leave a neutral fort alone while the player is already marching on it, instead of a tug of war.
const NO_RAMP = Object.freeze({ cadenceMul: 1, noiseAdd: 0, coordAdd: 0, pressureGate: 0, yieldContested: false });
const CHAPTER_RAMP = Object.freeze([
  NO_RAMP,
  Object.freeze({ cadenceMul: 1.7, noiseAdd: 0.12, coordAdd: -0.2, pressureGate: 30, yieldContested: true }),
  Object.freeze({ cadenceMul: 1.35, noiseAdd: 0.08, coordAdd: -0.12, pressureGate: 18, yieldContested: true }),
  Object.freeze({ cadenceMul: 1.15, noiseAdd: 0.04, coordAdd: -0.05, pressureGate: 6, yieldContested: false }),
]);

/** Tempo / noise / coordination ramp for a campaign chapter (neutral outside chapters 1..3). */
export function chapterRamp(chapter) {
  return Number.isInteger(chapter) && chapter >= 1 && chapter < CHAPTER_RAMP.length ? CHAPTER_RAMP[chapter] : NO_RAMP;
}

/**
 * In-match Adaptive AI Director (campaign levels only; synthetic unit tests keep
 * the neutral director). Returns one of a few frozen presets, so calling it every
 * frame allocates nothing. Bounds: cadenceMul 0.72..1.45, noiseAdd -0.05..0.15,
 * coordAdd -0.25..0.1.
 * It eases when the player is outnumbered and presses back when the player is
 * well ahead; it never changes troop counts. Between-battle adaptation (loss and
 * win streaks) lives in `getDifficulty` (player-model.js).
 */
export function computeDirectorState(game, ai) {
  if (!game || typeof game.level?.chapter !== 'number') return NEUTRAL_DIRECTOR;
  const { playerTowers, enemyTowers, playerTroops, enemyTroops } = summarizeForces(game);
  // Any player stream before the AI's first decision counts as a rush (also an
  // early grab of a neutral fort): the AI must answer at once, never idle.
  const playerRushed = Boolean(ai && ai.decisions === 0 && playerTowers >= 1
    && game.streams?.some((stream) => stream.owner === PLAYER));
  if (playerRushed) return DIRECTOR_MODES['anti-rush'];
  if (playerTowers === 1 && enemyTowers >= 2 && playerTroops < enemyTroops) return DIRECTOR_MODES.comeback;
  if (playerTowers < enemyTowers && playerTroops < enemyTroops) return DIRECTOR_MODES.relief;
  if (playerTowers > enemyTowers + 1 && playerTroops > enemyTroops) return DIRECTOR_MODES.pushback;
  return DIRECTOR_MODES.even;
}

// ---------------------------------------------------------------------------
// Small helpers over the context.
// ---------------------------------------------------------------------------
function recordToggle(game, actions, from, to, owner) {
  const result = toggleStream(game, from, to, owner);
  if (result) actions.push({ from, to, owner, action: result });
  return result || false;
}

function openStream(game, actions, fromId, toId, owner) {
  const from = towerById(game, fromId);
  const to = towerById(game, toId);
  if (!from || !to || from.owner !== owner || fromId === toId) return false;
  if (finiteOr(from.troops, 0) <= 0 || !canReach(game, fromId, toId)) return false;
  if (hasStream(game, fromId, toId)) return false; // Never accidentally toggle a line off.
  return recordToggle(game, actions, fromId, toId, owner);
}

function severStream(game, actions, fromId, toId, owner) {
  const from = towerById(game, fromId);
  if (!from || from.owner !== owner) return false;
  const exists = game.streams.some((stream) => (
    stream.from === fromId && stream.to === toId && stream.owner === owner
  ));
  return exists ? recordToggle(game, actions, fromId, toId, owner) : false;
}

function personaFor(ai, game, owner) {
  if (!ai.personas) ai.personas = {};
  if (!ai.personas[owner]) ai.personas[owner] = personalityFor(game.level, owner);
  return ai.personas[owner];
}

function attackLines(context, tower, owner, exceptTarget) {
  let lines = 0;
  for (const stream of context.outStreams.get(tower.id)) {
    if (stream.owner !== owner || stream.to === exceptTarget) continue;
    const target = context.towers.get(stream.to);
    if (!target || target.owner !== owner) lines++;
  }
  return lines;
}

function ownLines(context, tower, owner) {
  let lines = 0;
  for (const stream of context.outStreams.get(tower.id)) if (stream.owner === owner) lines++;
  return lines;
}

function hasOwnedStream(context, from, to, owner) {
  for (const stream of context.outStreams.get(from)) {
    if (stream.to === to && stream.owner === owner) return true;
  }
  return false;
}

function reservedByIntent(ai, owner) {
  const ids = new Set();
  if (ai.pending) {
    for (const intent of ai.pending) {
      if (intent.owner !== owner) continue;
      for (const id of intent.sources) ids.add(id);
    }
  }
  return ids;
}

/** A fort is "under fire" when hostile troops are close enough to flip it soon. */
function underFire(context, tower) {
  const incoming = hostileIncoming(context, tower.id);
  return incoming > 0 && finiteOr(tower.troops, 0) - incoming < 4;
}

/** Shared garrison reserve floor for a fort: keeps personality reserve + pressure guard. */
function garrisonReserve(context, source, persona, targetOwner) {
  const pressure = pressureAt(context, source.id);
  // A stream drains its fort to zero, so against a (passive) neutral fort a safe
  // source may commit almost everything. Without this the opening AI, which
  // starts with 4-6 troops against equally fast-growing neutrals, never found a
  // winnable siege and sat idle for whole early levels (owner report).
  if (targetOwner === NEUTRAL && pressure <= 0) return 1;
  return persona.reserve + persona.guard * pressure * 0.4;
}

/** Skill-scaled reserve preservation precision (low at Relaxed -> 1 at Tactician). */
function reservePrecision(diff) {
  const skillFactor = 0.5 * diff.coordination + 0.5 * diff.prediction;
  return clamp((skillFactor - 0.30) / 0.60, 0, 1);
}

/** Effective garrison reserve floor enforced for a fort at the current skill level. */
function effectiveReserve(context, source, persona, targetOwner, diff) {
  const pressure = pressureAt(context, source.id);
  if (targetOwner === NEUTRAL && pressure <= 0) return 1;
  const base = garrisonReserve(context, source, persona, targetOwner);
  return Math.max(1, base * reservePrecision(diff));
}

/** Minimum garrison required before a fort may sustain a second simultaneous outgoing stream. */
function dualStreamThreshold(context, source, persona, targetOwner) {
  return garrisonReserve(context, source, persona, targetOwner) + DUAL_STREAM_SURPLUS;
}

/** Troops a source can spend on one more line: garrison minus skill-scaled reserve floor. */
function spareTroops(context, source, owner, persona, exceptTarget, targetOwner, diff) {
  const troops = finiteOr(source.troops, 0);
  const reserve = diff
    ? effectiveReserve(context, source, persona, targetOwner, diff)
    : garrisonReserve(context, source, persona, targetOwner);
  return Math.max(0, troops - reserve) / (1 + attackLines(context, source, owner, exceptTarget));
}

function maxLinesPerSource(coordination, context, source, persona, targetOwner) {
  if (coordination < 0.65) return 1;
  if (!context || !source || !persona) return 2;
  const troops = finiteOr(source.troops, 0);
  return troops >= dualStreamThreshold(context, source, persona, targetOwner) ? 2 : 1;
}

// Degree plus a removal test gives transparent chokepoint scores on these small graphs.
function componentCount(context, ids, removed) {
  const seen = new Set();
  let components = 0;
  for (const id of ids) {
    if (id === removed || seen.has(id)) continue;
    components++;
    const stack = [id];
    seen.add(id);
    while (stack.length) {
      const current = stack.pop();
      for (const next of neighborsOf(context, current)) {
        if (next !== removed && !seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
  }
  return components;
}

const chokepointCache = new WeakMap();

/** Static chokepoint scores per fort, cached per battle and guarded against board mutation. */
export function chokepointScores(context) {
  const game = context.game;
  const towerCount = game.towers.length;
  const linkCount = game.links.length;
  let cached = chokepointCache.get(game);
  if (cached && cached.towerCount === towerCount && cached.linkCount === linkCount
    && cached.towersRef === game.towers && cached.linksRef === game.links) {
    return cached.scores;
  }
  const ids = Array.from(context.towers.keys()).sort();
  const baseComponents = componentCount(context, ids, null);
  const scores = new Map();
  for (const id of ids) {
    const degree = neighborsOf(context, id).length;
    const splitsGraph = componentCount(context, ids, id) > baseComponents;
    scores.set(id, (degree > 2 ? (degree - 2) * 8 : 0) + (splitsGraph ? 25 : 0));
  }
  cached = { towerCount, linkCount, towersRef: game.towers, linksRef: game.links, scores };
  chokepointCache.set(game, cached);
  return scores;
}

// ---------------------------------------------------------------------------
// Defend: stop self-draining attacks on a threatened fort, reinforce when help can arrive.
// ---------------------------------------------------------------------------
function findThreatened(context, ai, owner, diff) {
  const threatened = [];
  const horizon = 2 + diff.prediction * 5;
  for (const tower of context.game.towers) {
    if (tower.owner !== owner) continue;
    const incoming = hostileIncoming(context, tower.id);
    if (incoming <= 0 && hostileStreamsAt(context, tower.id) === 0) continue;
    const forecast = project(context, tower.id, horizon);
    const forecastMargin = forecast.owner === owner ? forecast.troops : -forecast.troops;
    const naiveMargin = finiteOr(tower.troops, 0) - incoming;
    // Lower prediction blends toward what is already marching instead of full stream lookahead.
    const margin = naiveMargin + diff.prediction * (forecastMargin - naiveMargin);
    if (margin >= 6) continue;
    const need = 6 - margin;
    const priority = need + (diff.noise > 0 ? (random(ai) * 2 - 1) * diff.noise * 8 : 0);
    threatened.push({ tower, need, naiveMargin, priority });
  }
  threatened.sort((a, b) => b.priority - a.priority || (a.tower.id < b.tower.id ? -1 : 1));
  return threatened;
}

function defendOwner(context, ai, diff, persona, budget, actions) {
  const { game, owner } = context;
  const threatened = findThreatened(context, ai, owner, diff);
  if (!threatened.length) return 0;
  const threatenedIds = new Set(threatened.map((entry) => entry.tower.id));
  const helperLimit = 1 + Math.floor(diff.coordination * 2) + (persona.reinforce > 1.3 ? 1 : 0);
  const defendHorizon = 4 + diff.prediction * 3;
  const retakeHorizon = 8 + diff.prediction * 2.5;
  let used = 0;

  for (const { tower: target, need, naiveMargin } of threatened) {
    if (used >= budget) break;
    for (const stream of context.outStreams.get(target.id)) {
      if (used >= budget) break;
      const destination = context.towers.get(stream.to);
      if (stream.owner === owner && destination && destination.owner !== owner
        && severStream(game, actions, target.id, stream.to, owner)) used++;
    }
    if (used >= budget) break;

    // Lower skill / higher noise can hesitate before sending defensive reinforcements;
    // proactive defense hesitates more readily than an obvious incoming wave.
    const hesitateProb = naiveMargin >= 0 ? diff.noise * 0.85 : diff.noise * 0.35;
    if (diff.noise > 0 && random(ai) < hesitateProb) continue;

    const helpers = [];
    const seen = new Set();
    const considerHelper = (helper) => {
      if (!helper || helper.owner !== owner || helper.id === target.id || seen.has(helper.id)) return;
      seen.add(helper.id);
      if (threatenedIds.has(helper.id)) return;
      if (hasOwnedStream(context, helper.id, target.id, owner)
        || hasOwnedStream(context, target.id, helper.id, owner)) return;
      const lineLimit = maxLinesPerSource(diff.coordination, context, helper, persona, target.owner);
      if (ownLines(context, helper, owner) >= lineLimit) return;
      if (finiteOr(helper.troops, 0) < 5) return;
      const spare = spareTroops(context, helper, owner, persona, target.id, target.owner, diff);
      if (spare < 2) return;
      const score = spare + (diff.noise > 0 ? (random(ai) * 2 - 1) * diff.noise * 12 : 0);
      helpers.push({ helper, spare, score });
    };
    for (const id of neighborsOf(context, target.id)) considerHelper(context.towers.get(id));
    for (const tower of context.game.towers) {
      if (tower.owner === owner && tower.special === 'balloon' && finiteOr(tower.troops, 0) >= 10) considerHelper(tower);
    }
    helpers.sort((a, b) => b.score - a.score || (a.helper.id < b.helper.id ? -1 : 1));

    // Help only counts if it can arrive: a stream delivers ~1 troop/s after the travel time.
    // A fort that cannot be held can still be retaken: troops arriving after it flips fight
    // the (small) conquering garrison, so a larger window also counts at higher prediction.
    let promised = 0;
    let promisedLate = 0;
    const picked = [];
    for (const entry of helpers) {
      if (picked.length >= helperLimit) break;
      const travel = hopSeconds(context, entry.helper.id, target.id);
      const rate = streamRate(game, entry.helper);
      promised += Math.min(entry.spare, rate * Math.max(0, defendHorizon - travel) + 1);
      promisedLate += Math.min(entry.spare, rate * Math.max(0, retakeHorizon - travel) + 1);
      picked.push(entry);
      if (promised >= need) break;
    }
    const late = project(context, target.id, retakeHorizon);
    const retake = late.owner !== owner && promisedLate >= late.troops * 0.8;
    if (promised < need * 0.45 && !retake) continue; // Hopeless: keep the troops for a counter-strike.
    for (const entry of picked) {
      if (used >= budget) break;
      if (openStream(game, actions, entry.helper.id, target.id, owner)) used++;
    }
  }
  return used;
}

// ---------------------------------------------------------------------------
// Maintain: recall lines that waste troops or drain below garrison reserves.
// ---------------------------------------------------------------------------
function trimPriority(context, stream, owner) {
  const target = context.towers.get(stream.to);
  if (!target) return 1000;
  if (target.owner === owner) {
    const hot = hostileIncoming(context, target.id) > 0 || hostileStreamsAt(context, target.id) > 0;
    return hot ? 10 : 500 + finiteOr(target.troops, 0);
  }
  return 100 + finiteOr(target.troops, 0);
}

function maintainOwner(context, ai, diff, persona, budget, actions) {
  const { game, owner } = context;
  const maintained = game.streams.filter((stream) => stream.owner === owner).sort((a, b) => (
    a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0
  ));
  if (!maintained.length) return 0;

  let used = 0;
  const severed = new Set();
  const bySource = new Map();
  for (const stream of maintained) {
    let list = bySource.get(stream.from);
    if (!list) {
      list = [];
      bySource.set(stream.from, list);
    }
    list.push(stream);
  }

  // Pass 1: trim excess outgoing streams first when a dual-stream fort drops below surplus.
  for (const [sourceId, list] of bySource) {
    if (used >= budget || list.length <= 1) continue;
    const source = context.towers.get(sourceId);
    if (!source || source.owner !== owner) continue;
    const sourceTroops = finiteOr(source.troops, 0);
    const ranked = list.slice().sort((a, b) => (
      trimPriority(context, b, owner) - trimPriority(context, a, owner) || (a.to < b.to ? -1 : 1)
    ));
    let activeCount = list.length;
    for (const stream of ranked) {
      if (used >= budget || activeCount <= 1) break;
      const target = context.towers.get(stream.to);
      const allowed = maxLinesPerSource(diff.coordination, context, source, persona, target && target.owner);
      if (activeCount > allowed || sourceTroops < dualStreamThreshold(context, source, persona, target && target.owner)) {
        if (severStream(game, actions, stream.from, stream.to, owner)) {
          severed.add(stream);
          activeCount--;
          used++;
        }
      }
    }
  }

  // Pass 2: enforce skill-scaled garrison reserves and overkill/futile recall.
  for (const stream of maintained) {
    if (used >= budget) break;
    if (severed.has(stream)) continue;
    const source = context.towers.get(stream.from);
    const target = context.towers.get(stream.to);
    if (!source || !target || source.owner !== owner) continue;
    const sourceTroops = finiteOr(source.troops, 0);
    const reserveFloor = effectiveReserve(context, source, persona, target.owner, diff);

    let sever = sourceTroops <= 1;
    let discretionary = false;
    if (!sever && sourceTroops <= reserveFloor) {
      sever = true;
      discretionary = true;
    }
    if (!sever && target.owner === owner) {
      // Stale reinforcement, capped target, or a helper that is itself in danger.
      const targetTroops = finiteOr(target.troops, 0);
      const targetHot = hostileIncoming(context, target.id) > 0 || hostileStreamsAt(context, target.id) > 0;
      sever = targetTroops >= MAX_TROOPS
        || (!targetHot && targetTroops >= sourceTroops - 2)
        || underFire(context, source);
    } else if (!sever) {
      // Overkill: what is already marching is enough to take the fort. Futile: the
      // combined flow cannot outpace the fort's own regrowth (or reinforcements at high prediction).
      let marching = 0;
      for (const group of context.incoming.get(target.id)) if (group.owner === owner) marching += group.count;
      let flow = 0;
      for (const line of context.inStreams.get(target.id)) {
        const feeder = context.towers.get(line.from);
        if (line.owner === owner && feeder) flow += streamRate(game, feeder);
      }
      const regrowth = target.owner === NEUTRAL ? 1 / (game.rules.neutralRegrowth || 2.6) : 1 / (game.rules.enemyRegrowth || 2);
      const garrison = finiteOr(target.troops, 0);
      const overkillMargin = 2 + regrowth * 3 + (1 - diff.prediction) * 8;
      const overkill = marching >= garrison + overkillMargin;
      const futile = garrison >= 3 && flow <= regrowth + 0.2 && target.owner !== PLAYER;
      sever = overkill || futile;
      if (overkill && !futile) discretionary = true;
    }
    // Lower skill / higher noise occasionally misses discretionary reserve or overkill recalls.
    if (sever && discretionary && diff.noise > 0 && random(ai) < diff.noise * 0.75) sever = false;
    if (sever && severStream(game, actions, stream.from, stream.to, owner)) used++;
  }
  return used;
}

// ---------------------------------------------------------------------------
// Attack: utility of taking each fort, with siege-time forecasting.
// ---------------------------------------------------------------------------
function candidateSources(context, ai, owner, target, persona, diff, reserved) {
  const sources = [];
  const seen = new Set();
  const consider = (source) => {
    if (!source || source.owner !== owner || source.id === target.id || seen.has(source.id)) return;
    seen.add(source.id);
    if (reserved.has(source.id) || underFire(context, source)) return;
    if (hasOwnedStream(context, source.id, target.id, owner)) return;
    const lineLimit = maxLinesPerSource(diff.coordination, context, source, persona, target.owner);
    if (ownLines(context, source, owner) >= lineLimit) return;
    const floor = effectiveReserve(context, source, persona, target.owner, diff);
    if (finiteOr(source.troops, 0) <= floor) return;
    const spare = spareTroops(context, source, owner, persona, target.id, target.owner, diff);
    if (spare < 1) return;
    sources.push({
      source,
      spare,
      travel: hopSeconds(context, source.id, target.id),
      rate: streamRate(context.game, source),
      grow: regrowthPerSecond(context.game, source) * 0.8, // the source keeps producing while it sends
    });
  };
  for (const id of neighborsOf(context, target.id)) consider(context.towers.get(id));
  for (const tower of context.game.towers) {
    // Balloon Treehouses sky-drop onto any fort; they keep a healthy garrison first.
    if (tower.owner === owner && tower.special === 'balloon' && finiteOr(tower.troops, 0) >= 10) consider(tower);
  }
  sources.sort((a, b) => b.spare - a.spare || (a.source.id < b.source.id ? -1 : 1));
  return sources;
}

/** Smallest siege time (s) at which `count` of the sources out-deliver the forecast garrison. */
function siege(context, owner, target, sources, count, persona, prediction) {
  let firstArrival = Infinity;
  for (let i = 0; i < count; i++) firstArrival = Math.min(firstArrival, sources[i].travel);
  // A near-capped garrison wastes production, so it is willing to plan a longer siege.
  let richest = 0;
  for (let i = 0; i < count; i++) richest = Math.max(richest, finiteOr(sources[i].source.troops, 0));
  // Taking a growing neutral with ~1 troop/s streams takes longer than a raid:
  // give expansion a longer look-ahead, or early islands see no winnable move.
  const neutralBonus = target.owner === NEUTRAL ? NEUTRAL_HORIZON_BONUS : 0;
  const horizon = Math.max(persona.horizon + neutralBonus + (richest >= OVERFLOW_TROOPS ? 10 : 0), firstArrival + 2);
  const current = finiteOr(target.troops, 0);
  const start = Math.ceil(firstArrival) + 1;
  for (let step = 0; step < MAX_SIEGE_STEPS; step++) {
    const t = start + step;
    if (t > horizon) break;
    let arrivals = 0;
    for (let i = 0; i < count; i++) {
      const entry = sources[i];
      if (t <= entry.travel) continue;
      arrivals += Math.min(entry.spare + entry.grow * t, entry.rate * (t - entry.travel) + 1);
    }
    if (arrivals <= 0) continue;
    const forecast = project(context, target.id, t);
    if (forecast.owner === owner) return null; // Already being won by lines in place.
    // Prediction < 1 blends toward "what I see now": a weaker commander misjudges regrowth.
    const estimate = current + prediction * (forecast.troops - current);
    const need = Math.max(0, estimate) + 1;
    if (arrivals > need) {
      return { time: t, cost: Math.min(arrivals, need + count), arrivals, need };
    }
  }
  return null;
}

function targetValue(context, target, persona, chokepoints) {
  let value;
  if (target.owner === NEUTRAL) value = 34 * persona.expand;
  else if (target.owner === PLAYER) value = 52 * persona.pressure;
  else value = 22 * persona.sibling;
  if (target.special === 'balloon') value += 38 * persona.sky;
  return value + (chokepoints.get(target.id) || 0) * 0.5;
}

function planUtility(context, ai, target, picks, result, persona, diff, chokepoints) {
  const value = targetValue(context, target, persona, chokepoints);
  let snipe;
  if (target.owner === NEUTRAL) {
    snipe = Math.max(0, 6 - result.time) * 0.8;
  } else {
    // A fort draining itself through its own streams is the best opportunity on the board.
    const draining = context.outStreams.get(target.id).filter((s) => s.owner === target.owner).length;
    snipe = persona.snipe * (Math.max(0, 9 - result.time) * 2.2 + draining * 7);
  }
  let spare = 0;
  for (const entry of picks) spare += entry.spare;
  let risk = 0;
  for (const entry of picks) {
    const used = result.cost * (entry.spare / Math.max(1, spare));
    risk += pressureAt(context, entry.source.id) * (used / Math.max(1, finiteOr(entry.source.troops, 1)));
  }
  risk = persona.guard * risk * 0.35;
  const leftover = Math.max(0, result.arrivals - result.need);
  const exposure = persona.guard * 0.25 * Math.max(0, pressureAt(context, target.id) - leftover);
  const noise = diff.noise > 0 ? (random(ai) * 2 - 1) * diff.noise * 18 : 0;
  const coordination = picks.length > 1 ? 2 : 0;
  const neutralTarget = target.owner === NEUTRAL;
  const costScale = neutralTarget ? 0.6 : 1;
  const timeScale = neutralTarget ? 0.3 : 0.6;
  // Use it or lose it: forts near the 99 cap stop producing, so spending them is nearly free.
  let overflow = 0;
  for (const entry of picks) overflow += Math.max(0, finiteOr(entry.source.troops, 0) - OVERFLOW_TROOPS) * 0.9;
  return {
    // Expansion is an investment (the fort produces for you afterwards), so a slow
    // neutral siege is penalised less than a slow raid on an opponent.
    score: overflow + value + snipe - persona.cost * result.cost * costScale - result.time * timeScale - risk - exposure + noise + coordination,
    overflow,
  };
}

function planAttacks(context, ai, diff, persona, budget, actions, chokepoints) {
  if (budget <= 0) return 0;
  const { game, owner } = context;
  const sourceLimit = 1 + Math.floor(diff.coordination * 3);
  const reserved = reservedByIntent(ai, owner);
  const pendingTargets = new Set();
  for (const intent of ai.pending) if (intent.owner === owner) pendingTargets.add(intent.target);

  const plans = [];
  for (const target of game.towers) {
    if (target.owner === owner || pendingTargets.has(target.id)) continue;
    if (diff.yieldContested && target.owner === NEUTRAL && hostileStreamsAt(context, target.id) > 0) continue;
    const sources = candidateSources(context, ai, owner, target, persona, diff, reserved);
    if (!sources.length) continue;
    let best = null;
    const limit = Math.min(sourceLimit, sources.length);
    for (let count = 1; count <= limit; count++) {
      const result = siege(context, owner, target, sources, count, persona, diff.prediction);
      if (!result) continue;
      const picks = sources.slice(0, count);
      const { score, overflow } = planUtility(context, ai, target, picks, result, persona, diff, chokepoints);
      if (!best || score > best.score) best = { target, picks, result, score, overflow };
    }
    // The early-chapter gate (and any minimum) is relaxed by overflow: a capped fort must act.
    const gate = persona.minUtility + (target.owner === PLAYER ? diff.pressureGate : 0);
    if (best && best.score >= gate - best.overflow) plans.push(best);
  }
  plans.sort((a, b) => b.score - a.score || (a.target.id < b.target.id ? -1 : 1));
  if (!plans.length) return 0;

  // Low-skill hesitation is seeded and never affects defense or legality.
  let start = 0;
  if (diff.noise > 0 && plans.length > 1 && random(ai) < diff.noise * 0.4) start = 1;
  const maxPlans = 1 + Math.floor(persona.plans) + (diff.coordination >= 0.5 ? 1 : 0);
  const usedSources = new Set();
  let executed = 0;
  let used = 0;
  for (let i = start; i < plans.length && executed < maxPlans; i++) {
    const plan = plans[i];
    if (plan.picks.length > budget - used) continue;
    if (plan.picks.some((entry) => usedSources.has(entry.source.id))) continue;
    if (shouldTelegraph(plan)) {
      scheduleIntent(game, ai, owner, plan);
    } else {
      for (const entry of plan.picks) {
        if (openStream(game, actions, entry.source.id, plan.target.id, owner)) used++;
      }
    }
    for (const entry of plan.picks) usedSources.add(entry.source.id);
    executed++;
  }
  return used;
}

// ---------------------------------------------------------------------------
// Telegraphing: announce big coordinated attacks on the player.
// ---------------------------------------------------------------------------
function shouldTelegraph(plan) {
  return plan.target.owner === PLAYER && (plan.picks.length >= 2 || plan.result.cost >= 14);
}

function scheduleIntent(game, ai, owner, plan) {
  const intent = {
    phase: 'gathering',
    owner,
    target: plan.target.id,
    sources: plan.picks.map((entry) => entry.source.id),
    strength: Math.round(plan.result.cost),
    startedAt: ai.clock,
    executeAt: ai.clock + INTENT_DELAY,
    expireAt: ai.clock + INTENT_DELAY + INTENT_LINGER,
  };
  ai.pending.push(intent);
  ai.intent = intent;
  emit(game, 'aiIntent', publicIntent(intent, INTENT_DELAY));
}

function publicIntent(intent, delay) {
  return {
    phase: intent.phase,
    owner: intent.owner,
    target: intent.target,
    sources: intent.sources.slice(),
    strength: intent.strength,
    delay,
  };
}

function launchPending(game, ai, difficulty, director, ramp, actions) {
  const remaining = [];
  const settings = cleanDifficulty(difficulty);
  const coordination = clamp(settings.coordination + director.coordAdd + ramp.coordAdd, 0, 1);
  for (const intent of ai.pending) {
    if (ai.clock < intent.executeAt) {
      remaining.push(intent);
      continue;
    }
    const target = towerById(game, intent.target);
    let opened = 0;
    if (target && target.owner !== intent.owner) {
      const context = buildContext(game, intent.owner);
      const persona = personaFor(ai, game, intent.owner);
      for (const id of intent.sources) {
        const source = context.towers.get(id);
        if (!source || source.owner !== intent.owner || underFire(context, source)) continue;
        const lineLimit = maxLinesPerSource(coordination, context, source, persona, target.owner);
        if (ownLines(context, source, intent.owner) >= lineLimit) continue;
        const reserve = garrisonReserve(context, source, persona, target.owner);
        const troops = finiteOr(source.troops, 0);
        if (troops >= 2 && troops > reserve
          && openStream(game, actions, id, intent.target, intent.owner)) opened++;
      }
    }
    intent.phase = opened > 0 ? 'launch' : 'cancel';
    emit(game, 'aiIntent', publicIntent(intent, 0));
  }
  ai.pending = remaining;
}

// ---------------------------------------------------------------------------
// Redistribute: feed the front line from calm forts.
// ---------------------------------------------------------------------------
function redistributeOwner(context, ai, diff, persona, budget, actions, chokepoints) {
  if (budget <= 0) return 0;
  const { game, owner } = context;
  const reserved = reservedByIntent(ai, owner);
  const minGap = 2 + Math.round((1 - diff.coordination) * 6);
  const minScore = 3 + (1 - diff.coordination) * 5;
  const frontierWeight = 0.8 + diff.coordination * 0.8;
  const checkHorizon = 2 + diff.prediction * 4;
  let best = null;
  for (const source of game.towers) {
    if (source.owner !== owner || reserved.has(source.id) || underFire(context, source)) continue;
    if (attackLines(context, source, owner, null) > 0) continue;
    const lineLimit = maxLinesPerSource(diff.coordination, context, source, persona, owner);
    if (ownLines(context, source, owner) >= lineLimit) continue;
    for (const id of neighborsOf(context, source.id)) {
      const target = context.towers.get(id);
      if (!target || target.owner !== owner
        || hasOwnedStream(context, source.id, target.id, owner)
        || hasOwnedStream(context, target.id, source.id, owner)) continue;
      if (finiteOr(source.troops, 0) <= finiteOr(target.troops, 0) + minGap) continue;
      // Never pour troops into a fort that is already lost: keep them for the counter-strike.
      if (hostileIncoming(context, target.id) > 0 && project(context, target.id, checkHorizon).owner !== owner) continue;
      if (spareTroops(context, source, owner, persona, target.id, owner, diff) < 2) continue;
      const frontier = pressureAt(context, target.id) - pressureAt(context, source.id);
      const gap = finiteOr(source.troops, 0) - finiteOr(target.troops, 0);
      const noise = diff.noise > 0 ? (random(ai) * 2 - 1) * diff.noise * 10 : 0;
      const score = (gap * 0.6 + Math.max(0, frontier) * frontierWeight + (chokepoints.get(target.id) || 0) * 0.3) * persona.reinforce + noise;
      if (score < minScore) continue;
      if (!best || score > best.score || (score === best.score && (source.id + target.id) < (best.source.id + best.target.id))) {
        best = { source, target, score };
      }
    }
  }
  if (!best) return 0;
  if (diff.noise > 0 && random(ai) < diff.noise * 0.8) return 0;
  return openStream(game, actions, best.source.id, best.target.id, owner) ? 1 : 0;
}

function thinkOwner(game, ai, owner, diff, actions) {
  const persona = personaFor(ai, game, owner);
  const budget = clamp(2 + Math.floor(diff.coordination * 3), 2, 5);
  const context = buildContext(game, owner);

  let used = defendOwner(context, ai, diff, persona, budget, actions);
  if (used >= budget) return used;
  if (used > 0) refreshContextStreams(context);

  const maintained = maintainOwner(context, ai, diff, persona, budget - used, actions);
  used += maintained;
  if (used >= budget) return used;
  if (maintained > 0) refreshContextStreams(context);

  const chokepoints = chokepointScores(context);
  const attacked = planAttacks(context, ai, diff, persona, budget - used, actions, chokepoints);
  used += attacked;
  if (used >= budget) return used;
  if (attacked > 0) refreshContextStreams(context);

  used += redistributeOwner(context, ai, diff, persona, budget - used, actions, chokepoints);
  return used;
}

function actionsForDecision(game, ai, difficulty, director, ramp) {
  const diff = {
    noise: clamp(difficulty.noise + director.noiseAdd + ramp.noiseAdd, 0, 1),
    coordination: clamp(difficulty.coordination + director.coordAdd + ramp.coordAdd, 0, 1),
    prediction: difficulty.prediction,
    pressureGate: ramp.pressureGate,
    yieldContested: ramp.yieldContested,
  };
  const actions = [];
  const restricted = Array.isArray(ai.owners);
  for (const owner of ENEMY_OWNERS) {
    if (restricted && !ai.owners.includes(owner)) continue;
    if (!game.towers.some((tower) => tower.owner === owner)) continue;
    thinkOwner(game, ai, owner, diff, actions);
  }
  return actions;
}

/**
 * Advance AI time and return actions performed: [{from,to,owner,action:'opened'|'severed'}].
 * Think interval is level.aiCadence * 0.45 * difficulty.cadenceScale * director.cadenceMul
 * (bounded 0.25..30 s). Allocation-free on frames that do not think.
 * Announced attacks (`ai.intent`, event `aiIntent`) open their streams ~1.5 s after the announcement.
 */
export function stepAdaptiveAI(game, ai, dt, difficulty) {
  if (!game || !ai || game.phase !== 'playing') return EMPTY;
  const elapsed = finiteOr(dt, 0);
  if (elapsed <= 0) return EMPTY;
  const director = computeDirectorState(game, ai);
  const scale = clamp(finiteOr(difficulty && difficulty.cadenceScale, 1), 0.5, 1.5);
  const rawCadence = finiteOr(game.level && game.level.aiCadence, DEFAULT_CADENCE);
  const baseCadence = (rawCadence > 0 ? clamp(rawCadence, 0.25, 30) : DEFAULT_CADENCE) * THINK_PER_CADENCE;
  const ramp = chapterRamp(game.level && game.level.chapter);
  const cadence = clamp(baseCadence * scale * director.cadenceMul * ramp.cadenceMul, 0.25, 30);

  const step = Math.min(elapsed, MAX_DT);
  ai.timer = Math.max(0, finiteOr(ai.timer, 0)) + step / cadence;
  ai.clock = Math.max(0, finiteOr(ai.clock, 0)) + step;
  if (!ai.pending) ai.pending = [];
  if (!ai.personas) ai.personas = {};
  if (!Object.prototype.hasOwnProperty.call(ai, 'owners')) ai.owners = null;
  if (ai.intent && ai.clock >= ai.intent.expireAt) ai.intent = null;

  let actions = EMPTY;
  if (ai.pending.length && ai.clock >= ai.pending[0].executeAt) {
    actions = [];
    launchPending(game, ai, difficulty, director, ramp, actions);
  }
  if (ai.timer < 1) return actions;

  ai.rngState = finiteOr(ai.rngState, makeSeed(ai.seed)) >>> 0;
  ai.decisions = Math.max(0, Math.floor(finiteOr(ai.decisions, 0)));
  const settings = cleanDifficulty(difficulty);
  if (actions === EMPTY) actions = [];
  let decisions = 0;
  while (ai.timer >= 1 && decisions < MAX_DECISIONS_PER_CALL) {
    ai.timer -= 1;
    ai.decisions = (ai.decisions + 1) % 1000000000;
    const made = actionsForDecision(game, ai, settings, director, ramp);
    for (const action of made) actions.push(action);
    decisions++;
  }
  if (ai.timer >= 1) ai.timer %= 1; // Avoid a spiral after a very large dt.
  if (ai.timer < 0 || ai.timer >= 1) ai.timer = 0;
  return actions;
}
