/**
 * @file Utility-based, stream-legal adaptive opponent and AI director.
 *
 * The AI plays by the exact same rules as the player: the only game-state
 * mutation it performs is calling `engine.toggleStream`. Decisions are
 * deterministic for a given seed, level, difficulty, and timestep sequence.
 */
import {
  toggleStream, towerById, connected, canReach, hasStream, isEnemy, PLAYER, ENEMY_OWNERS,
} from './simulation.js';

const DEFAULT_CADENCE = 3;
const DEFAULT_SEED = 0x51f15e;
const BASE_RESERVE = 2; // Same for every difficulty: difficulty never changes troop rules.
const MAX_DT = 60;
const MAX_DECISIONS_PER_CALL = 4;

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

  return { seed, rngState: seed, timer: 0, decisions: 0, owners };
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

function buildContext(game) {
  const towers = new Map();
  const adjacency = new Map();
  const streamsBySource = new Map();
  for (const tower of game.towers) {
    towers.set(tower.id, tower);
    adjacency.set(tower.id, []);
    streamsBySource.set(tower.id, []);
  }
  for (const link of game.links) {
    if (link.a === link.b || !towers.has(link.a) || !towers.has(link.b)) continue;
    adjacency.get(link.a).push(link.b);
    adjacency.get(link.b).push(link.a);
  }
  for (const list of adjacency.values()) list.sort();
  for (const stream of game.streams) {
    if (streamsBySource.has(stream.from)) streamsBySource.get(stream.from).push(stream);
  }
  for (const list of streamsBySource.values()) {
    list.sort((a, b) => a.to < b.to ? -1 : a.to > b.to ? 1 : 0);
  }
  return { game, towers, adjacency, streamsBySource };
}

function neighbors(context, id) {
  return context.adjacency.get(id) || [];
}

function groupCount(group) {
  return clamp(finiteOr(group.count, 0), 0, 10000);
}

// Every visible hostile group counts; prediction changes planning, not threat visibility.
function threatsFor(context, owner) {
  const threats = new Map();
  for (const group of context.game.groups) {
    const target = context.towers.get(group.to);
    if (!target || target.owner !== owner || group.owner === owner) continue;
    const count = groupCount(group);
    if (count <= 0) continue;
    const remaining = clamp(1 - finiteOr(group.progress, 0), 0, 1);
    const previous = threats.get(target.id) || { count: 0, urgency: 0 };
    previous.count = Math.min(10000, previous.count + count);
    previous.urgency += count / (0.2 + remaining);
    threats.set(target.id, previous);
  }
  return threats;
}

function sortedThreats(context, threats) {
  return Array.from(threats.entries()).map(([id, threat]) => ({
    tower: context.towers.get(id),
    count: threat.count,
    score: threat.count + threat.urgency * 0.25,
  })).sort((a, b) => b.score - a.score || (a.tower.id < b.tower.id ? -1 : 1));
}

function predictedDefense(context, target, prediction) {
  let arrivalDelta = 0;
  for (const group of context.game.groups) {
    if (group.to !== target.id) continue;
    const count = groupCount(group);
    arrivalDelta += group.owner === target.owner ? count : -count;
  }
  return clamp(finiteOr(target.troops, 0) + prediction * arrivalDelta, 0, 10000);
}

function hasOwnedStream(context, from, to, owner) {
  return (context.streamsBySource.get(from) || []).some((stream) => (
    stream.to === to && stream.owner === owner
  ));
}

function availableFor(context, source, owner, targetId, prediction) {
  const otherAttackLines = (context.streamsBySource.get(source.id) || []).filter((stream) => {
    if (stream.owner !== owner || stream.to === targetId) return false;
    const target = context.towers.get(stream.to);
    return !target || target.owner !== owner;
  }).length;
  const committed = otherAttackLines * (1 + prediction);
  return clamp(finiteOr(source.troops, 0) - BASE_RESERVE - committed, 0, 10000);
}

function maxLinesPerSource(coordination) {
  return coordination >= 0.65 ? 2 : 1;
}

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

// Defense has priority: stop one drain, then reinforce the visible threat from safe allies.
function defendOwner(game, owner, difficulty, budget, actions) {
  const context = buildContext(game);
  const threats = threatsFor(context, owner);
  const threatened = sortedThreats(context, threats);
  const lineLimit = maxLinesPerSource(difficulty.coordination);
  let used = 0;

  for (const threat of threatened) {
    if (used >= budget) break;
    const target = threat.tower;
    const outgoing = (context.streamsBySource.get(target.id) || []).filter((stream) => {
      if (stream.owner !== owner) return false;
      const destination = context.towers.get(stream.to);
      return destination && destination.owner !== owner;
    });
    if (outgoing.length && severStream(game, actions, target.id, outgoing[0].to, owner)) used++;
    if (used >= budget) break;

    const helpers = neighbors(context, target.id).map((id) => context.towers.get(id)).filter((source) => {
      if (!source || source.owner !== owner || threats.has(source.id)) return false;
      // Require a real advantage before reinforcing: tiny sources otherwise repeatedly
      // open, drain, get recalled, and reopen without changing the battle. A helper
      // smaller than the fort it supports is better off regrowing for a counterpush.
      const reinforcementThreshold = Math.max(6, finiteOr(target.troops, 0) + 4);
      if (finiteOr(source.troops, 0) < reinforcementThreshold || availableFor(context, source, owner, target.id, difficulty.prediction) <= 0) return false;
      if (hasOwnedStream(context, source.id, target.id, owner)) return false;
      const lines = (context.streamsBySource.get(source.id) || []).filter((stream) => stream.owner === owner);
      return lines.length < lineLimit;
    }).sort((a, b) => b.troops - a.troops || (a.id < b.id ? -1 : 1));

    const helperLimit = 1 + Math.floor(difficulty.coordination * 2);
    let opened = 0;
    for (const helper of helpers) {
      if (opened >= helperLimit || used >= budget) break;
      if (openStream(game, actions, helper.id, target.id, owner)) {
        used++;
        opened++;
      }
    }
  }

  // Pull empty sources and obsolete reinforcements back. Otherwise two capped forts
  // can trade useless regrowth forever while their commanders wait for a better moment.
  if (used < budget) {
    const maintained = game.streams.slice().filter((stream) => stream.owner === owner).sort((a, b) => (
      a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1
    ));
    for (const stream of maintained) {
      if (used >= budget) break;
      const source = towerById(game, stream.from);
      const target = towerById(game, stream.to);
      if (!source || !target || source.owner !== owner) continue;
      const emptySource = finiteOr(source.troops, 0) <= 1;
      const staleReinforcement = target.owner === owner && !threats.has(target.id)
        && finiteOr(target.troops, 0) >= finiteOr(source.troops, 0) - 2;
      if ((emptySource || staleReinforcement) && severStream(game, actions, stream.from, stream.to, owner)) used++;
    }
  }
  return used;
}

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
      for (const next of neighbors(context, current)) {
        if (next !== removed && !seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
  }
  return components;
}

// Degree plus a removal test gives transparent chokepoint scores on these small graphs.
function chokepointScores(context) {
  const ids = Array.from(context.towers.keys()).sort();
  const baseComponents = componentCount(context, ids, null);
  const scores = new Map();
  for (const id of ids) {
    const degree = neighbors(context, id).length;
    const splitsGraph = componentCount(context, ids, id) > baseComponents;
    scores.set(id, (degree > 2 ? (degree - 2) * 8 : 0) + (splitsGraph ? 25 : 0));
  }
  return scores;
}

// Build attacks with enough force to make progress against predicted defenders and
// regrowth. High coordination may combine sources; noise can reorder or defer, never cheat.
function attackOwner(game, ai, owner, difficulty, budget, actions) {
  if (budget <= 0) return 0;
  const context = buildContext(game);
  const threats = threatsFor(context, owner);
  const chokepoints = chokepointScores(context);
  const lineLimit = maxLinesPerSource(difficulty.coordination);
  const sourceLimit = 1 + Math.floor(difficulty.coordination * 3);
  const plans = [];
  const targets = game.towers.slice().filter((target) => target.owner !== owner)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  for (const target of targets) {
    const defense = predictedDefense(context, target, difficulty.prediction);
    // A stream deals 1 troop/s against 0.5/s regrowth. Attacking within four
    // defenders is therefore useful pressure, not a suicidal all-in order.
    const requiredForce = Math.max(1, defense - 4) + (target.owner === PLAYER ? 1 : 0);
    const existing = [];
    const fresh = [];

    for (const id of neighbors(context, target.id)) {
      const source = context.towers.get(id);
      if (!source || source.owner !== owner || threats.has(source.id)) continue;
      const available = availableFor(context, source, owner, target.id, difficulty.prediction);
      if (hasOwnedStream(context, source.id, target.id, owner)) {
        existing.push({ source, available });
        continue;
      }
      const lines = (context.streamsBySource.get(source.id) || [])
        .filter((stream) => stream.owner === owner).length;
      if (available > 0 && lines < lineLimit) fresh.push({ source, available });
    }
    // Allow enemy-owned Balloon Treehouses to launch occasional sky-drop raids
    // once they have built a healthy garrison (>= 14 troops).
    for (const source of game.towers) {
      if (source.owner !== owner || source.special !== 'balloon' || source.id === target.id) continue;
      if (threats.has(source.id) || finiteOr(source.troops, 0) < 14) continue;
      if (connected(game, source.id, target.id)) continue;
      const available = availableFor(context, source, owner, target.id, difficulty.prediction);
      if (hasOwnedStream(context, source.id, target.id, owner)) {
        existing.push({ source, available });
        continue;
      }
      const lines = (context.streamsBySource.get(source.id) || [])
        .filter((stream) => stream.owner === owner).length;
      if (available > 0 && lines < lineLimit) fresh.push({ source, available });
    }

    let force = existing.reduce((sum, entry) => sum + entry.available, 0);
    if (force > requiredForce) continue; // Already adequately attacked.
    fresh.sort((a, b) => b.available - a.available || (a.source.id < b.source.id ? -1 : 1));
    const selected = [];
    for (const candidate of fresh) {
      if (selected.length >= sourceLimit) break;
      selected.push(candidate);
      force += candidate.available;
      if (force > requiredForce) break;
    }
    if (!selected.length || force <= requiredForce) continue;

    const base = target.owner === 'neutral' ? 100 : target.owner === PLAYER ? 80 : 60;
    let overextensionBonus = 0;
    if (typeof game.level?.chapter === 'number' && target.owner === PLAYER) {
      const outgoing = (context.streamsBySource.get(target.id) || []).some((s) => s.owner === PLAYER);
      if (outgoing && finiteOr(target.troops, 0) <= 8) overextensionBonus = 24;
    }
    const utility = base + overextensionBonus + Math.min(50, (force - defense) * 1.5) - defense * 0.35
      + (chokepoints.get(target.id) || 0);
    const noise = difficulty.noise > 0 ? (random(ai) * 2 - 1) * difficulty.noise * 50 : 0;
    plans.push({ target, selected, score: utility + noise });
  }

  plans.sort((a, b) => b.score - a.score || (a.target.id < b.target.id ? -1 : 1));
  const affordable = plans.filter((plan) => plan.selected.length <= budget);
  if (!affordable.length) return 0;
  let plan = affordable[0];
  // Low-skill hesitation/suboptimal choice is seeded and never affects defense or legality.
  if (difficulty.noise > 0 && random(ai) < difficulty.noise * 0.18) {
    if (affordable.length < 2) return 0;
    plan = affordable[1];
  }

  let used = 0;
  for (const entry of plan.selected) {
    if (openStream(game, actions, entry.source.id, plan.target.id, owner)) used++;
  }
  return used;
}

// When no attack is needed, move a surplus garrison to a weaker linked ally.
function reinforceOwner(game, owner, difficulty, budget, actions) {
  if (budget <= 0) return 0;
  const context = buildContext(game);
  const threats = threatsFor(context, owner);
  const chokepoints = chokepointScores(context);
  const lineLimit = maxLinesPerSource(difficulty.coordination);
  const candidates = [];

  for (const source of game.towers) {
    if (source.owner !== owner || threats.has(source.id)) continue;
    const lines = (context.streamsBySource.get(source.id) || [])
      .filter((stream) => stream.owner === owner).length;
    if (lines >= lineLimit) continue;
    for (const id of neighbors(context, source.id)) {
      const target = context.towers.get(id);
      if (!target || target.owner !== owner || threats.has(target.id)) continue;
      if (hasOwnedStream(context, source.id, target.id, owner)) continue;
      if (finiteOr(source.troops, 0) <= finiteOr(target.troops, 0) + 2) continue;
      const available = availableFor(context, source, owner, target.id, difficulty.prediction);
      if (available <= 0) continue;
      candidates.push({
        source,
        target,
        score: (source.troops - target.troops) * 2 + (chokepoints.get(target.id) || 0),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || (
    a.source.id < b.source.id ? -1 : a.source.id > b.source.id ? 1 : a.target.id < b.target.id ? -1 : 1
  ));
  if (!candidates.length) return 0;
  const best = candidates[0];
  return openStream(game, actions, best.source.id, best.target.id, owner) ? 1 : 0;
}

function act(game, ai, difficulty) {
  const actions = [];
  const restricted = Array.isArray(ai.owners);
  for (const owner of ENEMY_OWNERS) {
    if (restricted && !ai.owners.includes(owner)) continue;
    if (!game.towers.some((tower) => tower.owner === owner)) continue;
    const budget = clamp(2 + Math.floor(difficulty.coordination * 3), 2, 5);
    let used = defendOwner(game, owner, difficulty, budget, actions);
    if (used < budget) used += attackOwner(game, ai, owner, difficulty, budget - used, actions);
    if (used < budget) used += reinforceOwner(game, owner, difficulty, budget - used, actions);
  }
  return actions;
}

/**
 * In-match Adaptive AI Director (campaign levels only; synthetic unit tests
 * keep cadenceMul = 1.0). Prevents mindless opening rushes AND gives a trailing
 * player breathing room to mount an exciting, earned comeback.
 */
export function computeDirectorState(game, ai) {
  if (!game || typeof game.level?.chapter !== 'number') return { cadenceMul: 1, mode: 'neutral' };
  let playerTowers = 0;
  let enemyTowers = 0;
  for (const t of game.towers) {
    if (t.owner === PLAYER) playerTowers++;
    else if (isEnemy(t.owner)) enemyTowers++;
  }
  const playerRushed = ai && ai.decisions === 0 && game.streams.some((s) => s.owner === PLAYER);
  if (playerRushed && playerTowers >= 1) return { cadenceMul: 0.72, mode: 'anti-rush' };
  if (playerTowers === 1 && enemyTowers >= 2) return { cadenceMul: 1.45, mode: 'comeback' };
  if (playerTowers < enemyTowers) return { cadenceMul: 1.25, mode: 'relief' };
  if (playerTowers > enemyTowers + 1) return { cadenceMul: 0.82, mode: 'pushback' };
  return { cadenceMul: 1, mode: 'even' };
}

/**
 * Advance AI time and return actions performed: [{from,to,owner,action:'opened'|'severed'}].
 * Cadence is level.aiCadence * difficulty.cadenceScale * director.cadenceMul, with safe bounds and no stat changes.
 */
export function stepAdaptiveAI(game, ai, dt, difficulty) {
  if (!game || !ai || game.phase !== 'playing') return [];
  const elapsed = finiteOr(dt, 0);
  if (elapsed <= 0) return [];
  const settings = cleanDifficulty(difficulty);
  const rawCadence = finiteOr(game.level && game.level.aiCadence, DEFAULT_CADENCE);
  const baseCadence = rawCadence > 0 ? clamp(rawCadence, 0.25, 30) : DEFAULT_CADENCE;
  const director = computeDirectorState(game, ai);
  const cadence = clamp(baseCadence * settings.cadenceScale * director.cadenceMul, 0.25, 30);

  ai.timer = Math.max(0, finiteOr(ai.timer, 0)) + Math.min(elapsed, MAX_DT);
  ai.rngState = finiteOr(ai.rngState, makeSeed(ai.seed)) >>> 0;
  ai.decisions = Math.max(0, Math.floor(finiteOr(ai.decisions, 0)));
  if (!Object.prototype.hasOwnProperty.call(ai, 'owners')) ai.owners = null;

  const actions = [];
  let decisions = 0;
  while (ai.timer >= cadence && decisions < MAX_DECISIONS_PER_CALL) {
    ai.timer -= cadence;
    ai.decisions = (ai.decisions + 1) % 1000000000;
    actions.push(...actionsForDecision(game, ai, settings));
    decisions++;
  }
  if (ai.timer >= cadence) ai.timer %= cadence; // Avoid a spiral after a very large dt.
  ai.timer = clamp(ai.timer, 0, cadence);
  return actions;
}

// Kept separate so each decision uses a fresh view after earlier colors have acted.
function actionsForDecision(game, ai, difficulty) {
  return act(game, ai, difficulty);
}
