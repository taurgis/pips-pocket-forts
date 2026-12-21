/**
 * @file Read-only world model for the adaptive AI: board context, arrival-time
 * forecasting and the influence (pressure) map.
 *
 * Nothing in here mutates the game. Forecasts use only what any player can see
 * (garrisons, open streams, marching groups) plus the published production
 * rules, so the AI never knows more than a careful human reading the board.
 */
import {
  NEUTRAL, PLAYER, towerCap, regrowthPerSecond, streamRate, travelSeconds,
  linkKind, NEUTRAL_REGROWTH_INTERVAL, REGROWTH_INTERVAL, MAX_TROOPS, GROUP_SPEED,
} from './simulation.js';

const EMPTY = Object.freeze([]);
const MAX_EVENTS = 64;

// Scratch buffers for project(): the forecast runs many times per think, so it
// reuses fixed arrays instead of allocating event objects (iPad Air 2 budget).
const evT = new Float64Array(MAX_EVENTS);
const evN = new Float64Array(MAX_EVENTS);
const evO = new Array(MAX_EVENTS).fill('');

/** Result of the latest `project` call. Read the fields immediately; the object is reused. */
export const projection = { owner: NEUTRAL, troops: 0 };

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const KIND_SPEED = { road: 1, bridge: 1.22, tunnel: 1.45, air: 0.88 };

/** Seconds until a marching group arrives (0 when already there). */
export function arrivalSeconds(group) {
  const speed = GROUP_SPEED * (KIND_SPEED[group.kind || 'road'] || 1);
  return Math.max(0, 1 - finite(group.progress, 0)) / speed;
}

const topologyCache = new WeakMap();

function getTopology(game) {
  const towerCount = game.towers.length;
  const linkCount = game.links.length;
  let cached = topologyCache.get(game);
  if (cached && cached.towerCount === towerCount && cached.linkCount === linkCount
    && cached.towersRef === game.towers && cached.linksRef === game.links) {
    return cached;
  }
  const towers = new Map();
  const adjacency = new Map();
  for (const tower of game.towers) {
    towers.set(tower.id, tower);
    adjacency.set(tower.id, []);
  }
  for (const link of game.links) {
    if (link.a === link.b || !towers.has(link.a) || !towers.has(link.b)) continue;
    adjacency.get(link.a).push(link.b);
    adjacency.get(link.b).push(link.a);
  }
  for (const list of adjacency.values()) list.sort();
  cached = { towerCount, linkCount, towersRef: game.towers, linksRef: game.links, towers, adjacency };
  topologyCache.set(game, cached);
  return cached;
}

/**
 * Build the per-think context for one AI colour: adjacency, streams by source and
 * target, incoming marches and hostile pressure ("influence") per fort.
 *
 * @param {import('./simulation.js').GameState} game - Active simulation state.
 * @param {string} owner - AI colour the context is built for.
 */
export function buildContext(game, owner) {
  const { towers, adjacency } = getTopology(game);
  const outStreams = new Map();
  const inStreams = new Map();
  const incoming = new Map();
  for (const tower of game.towers) {
    outStreams.set(tower.id, []);
    inStreams.set(tower.id, []);
    incoming.set(tower.id, []);
  }
  for (const stream of game.streams) {
    const out = outStreams.get(stream.from);
    if (out) out.push(stream);
    const inc = inStreams.get(stream.to);
    if (inc) inc.push(stream);
  }
  for (const group of game.groups) {
    const inc = incoming.get(group.to);
    if (inc && finite(group.count, 0) > 0) inc.push(group);
  }
  const context = { game, owner, towers, adjacency, outStreams, inStreams, incoming, pressure: new Map() };
  computePressure(context);
  return context;
}

/**
 * Refresh `outStreams` and `inStreams` arrays in place from `context.game.streams`.
 * Leaves `incoming` and `pressure` untouched because AI thinks only toggle streams
 * and never mutate `game.towers` or `game.groups`.
 *
 * @param {ReturnType<typeof buildContext>} context - Per-think context.
 */
export function refreshContextStreams(context) {
  const { game, outStreams, inStreams } = context;
  for (const list of outStreams.values()) list.length = 0;
  for (const list of inStreams.values()) list.length = 0;
  for (const stream of game.streams) {
    const out = outStreams.get(stream.from);
    if (out) out.push(stream);
    const inc = inStreams.get(stream.to);
    if (inc) inc.push(stream);
  }
  return context;
}

/** Fort ids adjacent to `id` (sorted, stable). */
export function neighborsOf(context, id) {
  return context.adjacency.get(id) || EMPTY;
}

function hostileTo(owner, other) {
  return other !== NEUTRAL && other !== owner;
}

/**
 * Influence map: for every fort, how much hostile force can reach it soon.
 * Sum of hostile garrisons next door (halved: they must keep a reserve), hostile
 * groups already marching on it, and a share of any hostile Balloon Treehouse
 * (a sky-drop can land anywhere). Used for reserves, reinforcement and risk.
 */
function computePressure(context) {
  const { game, owner, towers, pressure } = context;
  let skyForce = 0;
  for (const tower of game.towers) {
    if (tower.special === 'balloon' && hostileTo(owner, tower.owner)) skyForce += Math.max(0, tower.troops - 6) * 0.35;
  }
  for (const tower of game.towers) {
    let force = skyForce;
    for (const id of neighborsOf(context, tower.id)) {
      const near = towers.get(id);
      if (hostileTo(owner, near.owner) && near.owner !== tower.owner) force += near.troops * 0.5;
    }
    for (const group of context.incoming.get(tower.id)) {
      if (hostileTo(owner, group.owner) && group.owner !== tower.owner) force += group.count;
    }
    pressure.set(tower.id, force);
  }
}

/** Hostile pressure on a fort (see computePressure). */
export function pressureAt(context, id) {
  return context.pressure.get(id) || 0;
}

function growthFor(context, tower, owner) {
  if (owner === tower.owner) return regrowthPerSecond(context.game, tower);
  const rules = context.game.rules;
  if (owner === NEUTRAL) return 1 / (rules.neutralRegrowth || NEUTRAL_REGROWTH_INTERVAL);
  if (owner === PLAYER) return 1 / REGROWTH_INTERVAL;
  return 1 / (rules.enemyRegrowth || REGROWTH_INTERVAL);
}

function drainFor(context, tower, owner) {
  let drain = 0;
  for (const stream of context.outStreams.get(tower.id)) {
    if (stream.owner === owner) drain += streamRate(context.game, tower);
  }
  return drain;
}

function push(count, time, owner, amount) {
  if (count >= MAX_EVENTS || amount <= 0) return count;
  evT[count] = time;
  evO[count] = owner;
  evN[count] = amount;
  return count + 1;
}

/**
 * Forecast a fort `horizon` seconds ahead, assuming every open stream and
 * marching group continues untouched: regrowth, drain by its own open streams,
 * marching groups arriving in time order, and the expected flow of open streams
 * that will still be travelling. Writes into the shared `projection` object.
 *
 * troops-at-arrival = current + production x time - incoming (and + friendly arrivals).
 *
 * @param {ReturnType<typeof buildContext>} context - Per-think context.
 * @param {string} id - Fort id.
 * @param {number} horizon - Seconds ahead (>= 0).
 */
export function project(context, id, horizon) {
  const tower = context.towers.get(id);
  let count = 0;
  for (const group of context.incoming.get(id)) {
    const time = arrivalSeconds(group);
    if (time <= horizon) count = push(count, time, group.owner, group.count);
  }
  for (const stream of context.inStreams.get(id)) {
    const source = context.towers.get(stream.from);
    if (!source || source.owner !== stream.owner) continue;
    const sent = Math.min(source.troops, streamRate(context.game, source) * (horizon - travelSeconds(stream.kind)) + 1);
    if (sent >= 1) count = push(count, horizon, stream.owner, Math.floor(sent));
  }
  // Insertion sort: at most a handful of events.
  for (let i = 1; i < count; i++) {
    const t = evT[i];
    const n = evN[i];
    const o = evO[i];
    let j = i - 1;
    while (j >= 0 && evT[j] > t) {
      evT[j + 1] = evT[j];
      evN[j + 1] = evN[j];
      evO[j + 1] = evO[j];
      j--;
    }
    evT[j + 1] = t;
    evN[j + 1] = n;
    evO[j + 1] = o;
  }

  let owner = tower.owner;
  let troops = finite(tower.troops, 0);
  let now = 0;
  const advance = (until) => {
    const dt = until - now;
    if (dt <= 0) return;
    const cap = towerCap({ owner, initialTroops: tower.initialTroops });
    const net = growthFor(context, tower, owner) - drainFor(context, tower, owner);
    troops = Math.min(cap, Math.max(0, troops + net * dt));
    now = until;
  };
  for (let i = 0; i < count; i++) {
    advance(evT[i]);
    if (evO[i] === owner) {
      troops = Math.min(MAX_TROOPS, troops + evN[i]);
    } else if (evN[i] > troops) {
      troops = evN[i] - troops;
      owner = evO[i];
    } else {
      troops -= evN[i];
    }
  }
  advance(horizon);
  projection.owner = owner;
  projection.troops = troops;
  return projection;
}

/** Hostile (non-neutral, non-self) marching troops heading for a fort, any owner except its own. */
export function hostileIncoming(context, id) {
  const tower = context.towers.get(id);
  let total = 0;
  for (const group of context.incoming.get(id)) {
    if (group.owner !== tower.owner) total += group.count;
  }
  return total;
}

/** Hostile open streams aimed straight at a fort (they will keep arriving). */
export function hostileStreamsAt(context, id) {
  const tower = context.towers.get(id);
  let total = 0;
  for (const stream of context.inStreams.get(id)) {
    if (stream.owner !== tower.owner) total++;
  }
  return total;
}

/** Travel time for the road/bridge/tunnel/air hop `fromId -> toId`. */
export function hopSeconds(context, fromId, toId) {
  return travelSeconds(linkKind(context.game, fromId, toId));
}
