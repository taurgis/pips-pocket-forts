/**
 * @file Read-only world model for the adaptive AI: board context, arrival-time
 * forecasting and the influence (pressure) map.
 *
 * Nothing in here mutates the game. Forecasts use only what any player can see
 * (garrisons, open streams, marching groups) plus the published production
 * rules, so the AI never knows more than a careful human reading the board.
 */
import {
  NEUTRAL, towerCap, towerTier, regrowthPerSecond, streamRate, travelSeconds,
  linkKind, MAX_TROOPS, GROUP_SPEED,
} from './simulation.js';

const EMPTY = Object.freeze([]);
const MAX_EVENTS = 64;

// Scratch buffers for project(): the forecast runs many times per think, so it
// reuses fixed arrays instead of allocating event objects (iPad Air 2 budget).
const evT = new Float64Array(MAX_EVENTS);
const evN = new Float64Array(MAX_EVENTS);
const evO = new Array(MAX_EVENTS).fill('');
const evFrom = new Array(MAX_EVENTS).fill('');
const evClash = new Uint8Array(MAX_EVENTS);
const outRem = new Float64Array(MAX_EVENTS);
const scratchTower = { owner: NEUTRAL, troops: 0, tier: 1, initialTroops: 0 };

/** Result of the latest `project` call. Read the fields immediately; the object is reused. */
export const projection = { owner: NEUTRAL, troops: 0 };

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const KIND_SPEED = { road: 1, bridge: 1.22, tunnel: 1.45, air: 0.88 };

function isClashExempt(kind) {
  return kind === 'tunnel' || kind === 'air';
}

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
 * target, incoming/outgoing marches and hostile pressure ("influence") per fort.
 *
 * @param {import('./simulation.js').GameState} game - Active simulation state.
 * @param {string} owner - AI colour the context is built for.
 */
export function buildContext(game, owner) {
  const { towers, adjacency } = getTopology(game);
  const outStreams = new Map();
  const inStreams = new Map();
  const incoming = new Map();
  const outgoing = new Map();
  for (const tower of game.towers) {
    outStreams.set(tower.id, []);
    inStreams.set(tower.id, []);
    incoming.set(tower.id, []);
    outgoing.set(tower.id, []);
  }
  for (const stream of game.streams) {
    const out = outStreams.get(stream.from);
    if (out) out.push(stream);
    const inc = inStreams.get(stream.to);
    if (inc) inc.push(stream);
  }
  for (const group of game.groups) {
    if (finite(group.count, 0) <= 0) continue;
    const inc = incoming.get(group.to);
    if (inc) inc.push(group);
    const out = outgoing.get(group.from);
    if (out) out.push(group);
  }
  const context = {
    game, owner, towers, adjacency, outStreams, inStreams, incoming, outgoing, pressure: new Map(),
  };
  computePressure(context);
  return context;
}

/**
 * Refresh `outStreams` and `inStreams` arrays in place from `context.game.streams`.
 * Leaves `incoming`, `outgoing` and `pressure` untouched because AI thinks only toggle streams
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

function growthFor(context, owner, troops) {
  scratchTower.owner = owner;
  scratchTower.troops = troops;
  scratchTower.tier = context.game.rules.tiers ? towerTier(scratchTower) : 1;
  return regrowthPerSecond(context.game, scratchTower);
}

function activeOutStreamCount(context, towerId, owner) {
  let count = 0;
  for (const stream of context.outStreams.get(towerId)) {
    if (stream.owner === owner) count++;
  }
  return count;
}

function drainFor(context, tower, owner) {
  let drain = 0;
  for (const stream of context.outStreams.get(tower.id)) {
    if (stream.owner === owner) drain += streamRate(context.game, tower);
  }
  return drain;
}

function push(count, time, owner, amount, fromId, canClash) {
  if (count >= MAX_EVENTS || amount <= 0) return count;
  evT[count] = time;
  evO[count] = owner;
  evN[count] = amount;
  evFrom[count] = fromId;
  evClash[count] = canClash ? 1 : 0;
  return count + 1;
}

function sortEvents(count) {
  // Insertion sort: at most a handful of events.
  for (let i = 1; i < count; i++) {
    const t = evT[i];
    const n = evN[i];
    const o = evO[i];
    const f = evFrom[i];
    const c = evClash[i];
    let j = i - 1;
    while (j >= 0 && evT[j] > t) {
      evT[j + 1] = evT[j];
      evN[j + 1] = evN[j];
      evO[j + 1] = evO[j];
      evFrom[j + 1] = evFrom[j];
      evClash[j + 1] = evClash[j];
      j--;
    }
    evT[j + 1] = t;
    evN[j + 1] = n;
    evO[j + 1] = o;
    evFrom[j + 1] = f;
    evClash[j + 1] = c;
  }
}

function opposingStreamFlow(context, tower, fromId, incomingOwner, window) {
  let opp = 0;
  for (const outStream of context.outStreams.get(tower.id)) {
    if (outStream.to !== fromId || outStream.owner === incomingOwner || isClashExempt(outStream.kind)) continue;
    if (tower.owner !== outStream.owner) continue;
    const outCount = Math.max(1, activeOutStreamCount(context, tower.id, outStream.owner));
    const supply = (finite(tower.troops, 0) + regrowthPerSecond(context.game, tower) * window) / outCount;
    opp += Math.min(supply, streamRate(context.game, tower) * window + 1);
  }
  return opp;
}

/**
 * Forecast a fort `horizon` seconds ahead, assuming every open stream and
 * marching group continues untouched: regrowth (with Tier and Comeback rules),
 * drain by its own open streams, mid-road 1:1 clashes, marching groups arriving
 * in time order, and the expected flow of open streams (split across a source's
 * active outgoing lines). Writes into the shared `projection` object.
 *
 * troops-at-arrival = current + production x time - incoming (and + friendly arrivals).
 *
 * @param {ReturnType<typeof buildContext>} context - Per-think context.
 * @param {string} id - Fort id.
 * @param {number} horizon - Seconds ahead (>= 0).
 */
export function project(context, id, horizon) {
  const tower = context.towers.get(id);
  const clashEnabled = Boolean(context.game.rules && context.game.rules.clash);
  let count = 0;
  for (const group of context.incoming.get(id)) {
    const time = arrivalSeconds(group);
    if (time <= horizon) {
      count = push(count, time, group.owner, group.count, group.from, clashEnabled && !isClashExempt(group.kind));
    }
  }
  sortEvents(count);

  const outGroups = context.outgoing.get(id);
  const outLen = clashEnabled && outGroups ? Math.min(outGroups.length, MAX_EVENTS) : 0;
  if (outLen > 0) {
    for (let k = 0; k < outLen; k++) {
      const out = outGroups[k];
      let rem = isClashExempt(out.kind) ? 0 : finite(out.count, 0);
      if (rem > 0) {
        for (let i = 0; i < count; i++) {
          if (!evClash[i] || evN[i] <= 0 || evFrom[i] !== out.to || evO[i] === out.owner) continue;
          const cancel = Math.min(evN[i], rem);
          evN[i] -= cancel;
          rem -= cancel;
          if (rem <= 0) break;
        }
      }
      outRem[k] = rem;
    }
  }

  for (const stream of context.inStreams.get(id)) {
    const travel = travelSeconds(stream.kind);
    if (horizon < travel) continue;
    const source = context.towers.get(stream.from);
    if (!source || source.owner !== stream.owner) continue;
    const window = horizon - travel;
    const srcOut = Math.max(1, activeOutStreamCount(context, source.id, stream.owner));
    const supply = (finite(source.troops, 0) + regrowthPerSecond(context.game, source) * window) / srcOut;
    let sent = Math.min(supply, streamRate(context.game, source) * window + 1);
    if (clashEnabled && !isClashExempt(stream.kind)) {
      for (let k = 0; k < outLen && sent > 0; k++) {
        if (outRem[k] <= 0) continue;
        const out = outGroups[k];
        if (out.to !== stream.from || out.owner === stream.owner) continue;
        const cancel = Math.min(sent, outRem[k]);
        sent -= cancel;
        outRem[k] -= cancel;
      }
      if (sent > 0) sent -= opposingStreamFlow(context, tower, stream.from, stream.owner, window);
    }
    if (sent >= 1) count = push(count, horizon, stream.owner, Math.floor(sent), stream.from, false);
  }

  let owner = tower.owner;
  let troops = finite(tower.troops, 0);
  let now = 0;
  const advance = (until) => {
    const dt = until - now;
    if (dt <= 0) return;
    scratchTower.owner = owner;
    scratchTower.initialTroops = tower.initialTroops;
    const cap = towerCap(scratchTower);
    const net = growthFor(context, owner, troops) - drainFor(context, tower, owner);
    troops = Math.min(cap, Math.max(0, troops + net * dt));
    now = until;
  };
  for (let i = 0; i < count; i++) {
    if (evN[i] <= 0) continue;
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
