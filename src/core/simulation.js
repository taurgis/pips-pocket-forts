/**
 * @file Pure, DOM-free simulation engine for Pip's Pocket Forts.
 *
 * This module implements the game rules exactly once and is shared by both the
 * live Three.js game loop and the headless Node level-verification oracle.
 *
 * Core rules:
 * - Drawing/tapping toggles a persistent stream on a connected road.
 * - An active stream dispatches 1 troop every `STREAM_INTERVAL` seconds
 *   (faster at higher player Tower Tiers) until severed or captured.
 * - Every tower regrows troops up to its cap (`MAX_TROOPS` for owned towers,
 *   `max(initialTroops, NEUTRAL_SOFT_CAP)` for neutral towers).
 * - Opposing troops meeting on the same road clash 1:1 mid-road when enabled.
 * - Arrivals resolve 1:1 in arrival order; outnumbering flips tower ownership.
 * - Win: zero enemy towers remain. Lose: zero player towers remain.
 */

/** @typedef {'player'|'enemy'|'enemy2'|'enemy3'|'neutral'} Owner */

/**
 * @typedef {Object} Tower
 * @property {string} id - Unique tower identifier inside the level.
 * @property {number} x - Normalized board X coordinate (0..1).
 * @property {number} y - Normalized board Y coordinate (0..1).
 * @property {Owner} owner - Current owner of the fort.
 * @property {number} troops - Current garrison count.
 * @property {number} growth - Accumulated fractional regrowth time (seconds).
 * @property {number} initialTroops - Starting troop count used for neutral soft caps.
 * @property {number} tier - Current visual/gameplay tier (1, 2, or 3).
 */

/**
 * @typedef {Object} Link
 * @property {string} a - First endpoint tower ID.
 * @property {string} b - Second endpoint tower ID.
 */

/**
 * @typedef {Object} TroopGroup
 * @property {string} from - Origin tower ID.
 * @property {string} to - Destination tower ID.
 * @property {Owner} owner - Owner of the marching troops.
 * @property {number} count - Number of troops in this group.
 * @property {number} progress - Fraction of the road traveled (0..1).
 */

/**
 * @typedef {Object} TroopStream
 * @property {string} from - Origin tower ID.
 * @property {string} to - Destination tower ID.
 * @property {Owner} owner - Owner when the stream was opened.
 * @property {number} timer - Countdown in seconds until the next troop dispatches.
 */

/**
 * @typedef {Object} GameRules
 * @property {boolean} tiers - Whether Tower Tiers (12 / 28 troops) are active.
 * @property {number} enemyRegrowth - Base seconds per +1 troop for enemy forts.
 * @property {number} neutralRegrowth - Base seconds per +1 troop for neutral forts.
 * @property {boolean} clash - Whether opposing marching troops cancel 1:1 mid-road.
 */

/**
 * @typedef {Object} GameState
 * @property {Object} level - Original level definition object.
 * @property {GameRules} rules - Active simulation rule configuration.
 * @property {Tower[]} towers - Mutable list of forts on the board.
 * @property {Link[]} links - Undirected road connections between forts.
 * @property {TroopGroup[]} groups - Troops currently marching along roads.
 * @property {TroopStream[]} streams - Currently open outgoing supply streams.
 * @property {number} time - Elapsed simulation time in seconds.
 * @property {'playing'|'won'|'lost'} phase - Current match status.
 * @property {boolean} comebackActive - Whether the player underdog boost is active.
 * @property {Record<string, Array<(payload: any) => void>>} listeners - Event handlers.
 */

export const PLAYER = 'player';
export const ENEMY = 'enemy'; // Red enemy color — kept for single-enemy levels/tests.
export const NEUTRAL = 'neutral';

/** All enemy faction identifiers (red, green, yellow). */
export const ENEMY_OWNERS = ['enemy', 'enemy2', 'enemy3'];

/**
 * Check whether an owner string belongs to any enemy faction.
 *
 * @param {string} owner - Tower or group owner identifier.
 * @returns {boolean}
 */
export const isEnemy = (owner) => ENEMY_OWNERS.includes(owner);

/** Base seconds per +1 troop for player forts. */
export const REGROWTH_INTERVAL = 2;

/** Gentler base regrowth for neutral forts so young players have time to plan. */
export const NEUTRAL_REGROWTH_INTERVAL = 2.6;

/** Neutrals stop regrowing at `max(initialTroops, NEUTRAL_SOFT_CAP)`. */
export const NEUTRAL_SOFT_CAP = 18;

/** Troop threshold for player Tower Tier 2. */
export const TOWER_TIER_2 = 12;

/** Troop threshold for player Tower Tier 3. */
export const TOWER_TIER_3 = 28;

/** Underdog regrowth multiplier applied when the player is heavily outnumbered. */
export const COMEBACK_REGROWTH_MUL = 1.3;

/** Hard troop cap for owned towers. */
export const MAX_TROOPS = 99;

/** Road fraction traveled per second by marching troop groups. */
export const GROUP_SPEED = 0.4;

/** Base seconds between dispatched troops on an open stream. */
export const STREAM_INTERVAL = 1;

/** Canonical sorted key for an undirected road pair. */
export function linkKey(a, b) {
  const first = String(a);
  const second = String(b);
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

/**
 * Determine the travel medium for a directed pair: `'road'`, `'bridge'`,
 * `'tunnel'`, or `'air'` (when launching from a Balloon Treehouse to a non-linked fort).
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} fromId - Origin tower ID.
 * @param {string} toId - Destination tower ID.
 * @returns {'road'|'bridge'|'tunnel'|'air'}
 */
export function linkKind(game, fromId, toId) {
  const link = game.links.find(
    (entry) => (entry.a === fromId && entry.b === toId) || (entry.a === toId && entry.b === fromId),
  );
  if (link) return link.kind || 'road';
  const from = towerById(game, fromId);
  if (from?.special === 'balloon' && fromId !== toId) return 'air';
  return 'road';
}

/**
 * Return true if troops can legally travel from `fromId` to `toId`
 * (either via a ground road/bridge/tunnel, or via sky-drop from a Balloon Treehouse).
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} fromId - Origin tower ID.
 * @param {string} toId - Destination tower ID.
 * @returns {boolean}
 */
export function canReach(game, fromId, toId) {
  if (fromId === toId) return false;
  if (connected(game, fromId, toId)) return true;
  const from = towerById(game, fromId);
  const to = towerById(game, toId);
  return Boolean(from && to && from.special === 'balloon');
}

// Early chapters keep the computer a little slower (a gentle learning curve);
// from chapter 4 on the computer produces at exactly the player's base rate.
const ENEMY_REGROWTH_BY_CHAPTER = [
  REGROWTH_INTERVAL,
  2.35, 2.25, 2.12, 2.0, 2.0, 2.0,
  2.0, 2.0, 2.0, 2.0,
];

const KIND_SPEED_MULTIPLIER = {
  road: 1,
  bridge: 1.22,
  tunnel: 1.45,
  air: 0.88,
};

/**
 * Compute a tower's tier (1, 2, or 3) from its current garrison count.
 * Neutral towers always remain tier 1.
 *
 * @param {Tower|null|undefined} tower - Tower to evaluate.
 * @returns {1|2|3}
 */
export function towerTier(tower) {
  if (!tower || tower.owner === NEUTRAL) return 1;
  if (tower.troops >= TOWER_TIER_3) return 3;
  if (tower.troops >= TOWER_TIER_2) return 2;
  return 1;
}

/**
 * Look up the base enemy regrowth interval (seconds per troop) for a campaign chapter.
 *
 * @param {number|undefined} chapter - Campaign chapter index (1..6).
 * @returns {number}
 */
export function enemyRegrowthForChapter(chapter) {
  if (!Number.isInteger(chapter) || chapter < 1) return REGROWTH_INTERVAL;
  const lastIndex = ENEMY_REGROWTH_BY_CHAPTER.length - 1;
  return ENEMY_REGROWTH_BY_CHAPTER[Math.min(lastIndex, chapter)];
}

const forceSummaryScratch = {
  playerTowers: 0,
  enemyTowers: 0,
  playerTroops: 0,
  enemyTroops: 0,
};

/**
 * Summarize player and enemy fort counts and total troops (garrisons plus
 * marching groups) into `out` (defaults to a reusable module-level object so
 * per-frame callers allocate nothing).
 *
 * @param {GameState} game - Current simulation state.
 * @param {{ playerTowers: number, enemyTowers: number, playerTroops: number, enemyTroops: number }} [out] - Optional output object.
 * @returns {{ playerTowers: number, enemyTowers: number, playerTroops: number, enemyTroops: number }}
 */
export function summarizeForces(game, out = forceSummaryScratch) {
  let playerTowers = 0;
  let enemyTowers = 0;
  let playerTroops = 0;
  let enemyTroops = 0;
  if (game?.towers) {
    for (const tower of game.towers) {
      const troops = tower.troops > 0 ? tower.troops : 0;
      if (tower.owner === PLAYER) {
        playerTowers++;
        playerTroops += troops;
      } else if (isEnemy(tower.owner)) {
        enemyTowers++;
        enemyTroops += troops;
      }
    }
  }
  if (game?.groups) {
    for (const group of game.groups) {
      const count = group.count > 0 ? group.count : 0;
      if (group.owner === PLAYER) playerTroops += count;
      else if (isEnemy(group.owner)) enemyTroops += count;
    }
  }
  out.playerTowers = playerTowers;
  out.enemyTowers = enemyTowers;
  out.playerTroops = playerTroops;
  out.enemyTroops = enemyTroops;
  return out;
}

/**
 * Return true on campaign levels when the player is heavily outnumbered
 * in both forts and total troops and qualifies for the Heroic Comeback regrowth rally.
 *
 * @param {GameState} game - Current simulation state.
 * @returns {boolean}
 */
export function isPlayerUnderdog(game) {
  if (!game?.rules?.tiers) return false;
  const { playerTowers, enemyTowers, playerTroops, enemyTroops } = summarizeForces(game);
  const fortDeficit = playerTowers > 0 && (enemyTowers >= playerTowers * 2 || (playerTowers === 1 && enemyTowers >= 2));
  return fortDeficit && playerTroops < enemyTroops;
}

/**
 * Road travel time in seconds for a march of the given kind (progress 0..1).
 * Travel time is independent of road length in this simulation.
 *
 * @param {'road'|'bridge'|'tunnel'|'air'|undefined} kind - Travel medium.
 * @returns {number}
 */
export function travelSeconds(kind) {
  return 1 / (GROUP_SPEED * (KIND_SPEED_MULTIPLIER[kind || 'road'] || 1));
}

/** Troop cap for a tower given its current owner (shared by regrowth and the AI forecast). */
export function towerCap(tower) {
  return tower.owner === NEUTRAL ? Math.max(tower.initialTroops ?? 0, NEUTRAL_SOFT_CAP) : MAX_TROOPS;
}

/**
 * Regrowth in troops per second for one tower under the live rules (tier
 * multipliers, comeback rally). Single source of truth for `step` and for AI forecasts.
 *
 * @param {GameState} game - Active simulation state.
 * @param {Tower} tower - Tower to evaluate.
 * @returns {number}
 */
export function regrowthPerSecond(game, tower) {
  const rules = game.rules;
  let multiplier = rules.tiers && tower.owner !== NEUTRAL
    ? tierRegrowthMultiplier(tower.owner, tower.tier || 1, rules)
    : 1;
  if (game.comebackActive && tower.owner === PLAYER) multiplier *= COMEBACK_REGROWTH_MUL;
  const baseInterval = tower.owner === NEUTRAL
    ? rules.neutralRegrowth
    : (tower.owner === PLAYER ? REGROWTH_INTERVAL : rules.enemyRegrowth);
  return multiplier / baseInterval;
}

/**
 * Troops per second an open stream from `tower` dispatches (tier multiplier included).
 *
 * @param {GameState} game - Active simulation state.
 * @param {Tower} tower - Source tower.
 * @returns {number}
 */
export function streamRate(game, tower) {
  const multiplier = game.rules.tiers ? tierStreamMultiplier(tower.owner, tower.tier || 1, game.rules) : 1;
  return multiplier / STREAM_INTERVAL;
}

/** Whether tier bonuses apply to this owner (always the player; enemies when `rules.enemyTiers`). */
function tierApplies(owner, rules) {
  return owner === PLAYER || (rules && rules.enemyTiers === true && owner !== NEUTRAL);
}

function tierRegrowthMultiplier(owner, tier, rules) {
  if (!tierApplies(owner, rules)) return 1;
  if (tier === 3) return 1.35;
  if (tier === 2) return 1.2;
  return 1;
}

function tierStreamMultiplier(owner, tier, rules) {
  if (!tierApplies(owner, rules)) return 1;
  if (tier === 3) return 1.28;
  if (tier === 2) return 1.15;
  return 1;
}

function updateTowerTier(game, tower, notify) {
  if (!game.rules?.tiers) {
    tower.tier = 1;
    return;
  }
  const previousTier = tower.tier || 1;
  const nextTier = towerTier(tower);
  tower.tier = nextTier;
  if (notify && tower.owner !== NEUTRAL && nextTier > previousTier) {
    emit(game, 'tierUp', { tower, tier: nextTier });
  }
}

/**
 * Create a fresh match simulation state from a level definition.
 *
 * @param {Object} level - Level definition with `towers`, `links`, and optional `chapter`.
 * @param {{ enableTiers?: boolean, enemyRegrowthInterval?: number, neutralRegrowthInterval?: number, enableClash?: boolean }} [options] - Optional rule overrides.
 * @returns {GameState}
 */
export function createGame(level, options = {}) {
  const rules = {
    tiers: Boolean(options.enableTiers ?? level.chapter),
    enemyRegrowth: options.enemyRegrowthInterval ?? enemyRegrowthForChapter(level.chapter),
    neutralRegrowth: options.neutralRegrowthInterval ?? NEUTRAL_REGROWTH_INTERVAL,
    clash: options.enableClash ?? true,
    // Tier bonuses are the same rule for every faction once enabled; the computer
    // never receives extra troops, only the same production rules the player follows.
    enemyTiers: Boolean(options.enableEnemyTiers ?? false),
  };
  const balloonIds = Array.isArray(level.balloonIds) ? level.balloonIds : [];
  const linkKinds = level.linkKinds && typeof level.linkKinds === 'object' ? level.linkKinds : {};
  const towers = level.towers.map((sourceTower) => {
    const special = (balloonIds.includes(sourceTower.id) || sourceTower.special === 'balloon')
      ? 'balloon'
      : null;
    const tower = { ...sourceTower, growth: 0, initialTroops: sourceTower.troops, tier: 1, special };
    if (rules.tiers) tower.tier = towerTier(tower);
    return tower;
  });
  const towerMap = new Map();
  for (const tower of towers) towerMap.set(tower.id, tower);
  return {
    level,
    rules,
    towers,
    towerMap,
    links: level.links.map(([a, b]) => ({ a, b, kind: linkKinds[linkKey(a, b)] || 'road' })),
    groups: [],
    streams: [],
    time: 0,
    phase: 'playing',
    comebackActive: false,
    listeners: {},
  };
}

/**
 * Subscribe a listener to a simulation event (`stream`, `send`, `clash`,
 * `capture`, `tierUp`, `comeback`, `win`, or `lose`).
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} event - Event name.
 * @param {(payload: any) => void} listener - Callback invoked when the event fires.
 */
export function on(game, event, listener) {
  // Keep this pure module within the project's ES2022 browser floor.
  if (!game.listeners[event]) game.listeners[event] = [];
  game.listeners[event].push(listener);
}

/**
 * Emit a simulation event to subscribers (also used by the AI for `aiIntent`).
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} event - Event name.
 * @param {any} payload - Event payload.
 */
export function emit(game, event, payload) {
  const handlers = game.listeners[event] || [];
  for (const handler of handlers) handler(payload);
}

/**
 * Find a tower by its ID inside a game state.
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} id - Tower identifier.
 * @returns {Tower|undefined}
 */
export function towerById(game, id) {
  if (game.towerMap && game.towerMap.size === game.towers.length) {
    return game.towerMap.get(id);
  }
  return game.towers.find((tower) => tower.id === id);
}

/**
 * Check whether two towers are directly linked by a road (direction-independent).
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} a - First tower ID.
 * @param {string} b - Second tower ID.
 * @returns {boolean}
 */
export function connected(game, a, b) {
  return game.links.some((link) => (link.a === a && link.b === b) || (link.a === b && link.b === a));
}

/**
 * Check whether a directed stream is currently open from `fromId` to `toId`.
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} fromId - Origin tower ID.
 * @param {string} toId - Destination tower ID.
 * @returns {boolean}
 */
export function hasStream(game, fromId, toId) {
  return game.streams.some((stream) => stream.from === fromId && stream.to === toId);
}

/**
 * Toggle a troop stream on the road `fromId -> toId`.
 * Opens the stream when absent and severs it when present.
 *
 * @param {GameState} game - Active simulation state.
 * @param {string} fromId - Source tower ID (must belong to `owner`).
 * @param {string} toId - Target tower ID (must be directly linked to `fromId`).
 * @param {Owner} owner - Faction requesting the toggle.
 * @returns {'opened'|'severed'|false} Action taken, or `false` if illegal.
 */
export function toggleStream(game, fromId, toId, owner) {
  if (game.phase !== 'playing') return false;
  const from = towerById(game, fromId);
  const to = towerById(game, toId);
  if (!from || !to || fromId === toId || from.owner !== owner) return false;
  if (!canReach(game, fromId, toId)) return false;

  const existingIndex = game.streams.findIndex((stream) => stream.from === fromId && stream.to === toId);
  if (existingIndex >= 0) {
    game.streams.splice(existingIndex, 1);
    emit(game, 'stream', { from: fromId, to: toId, owner, action: 'severed' });
    return 'severed';
  }

  // timer = 0 dispatches the first troop immediately on the next step,
  // then one additional troop per STREAM_INTERVAL (scaled by player tier).
  const kind = linkKind(game, fromId, toId);
  game.streams.push({ from: fromId, to: toId, owner, timer: 0, kind });
  emit(game, 'stream', { from: fromId, to: toId, owner, action: 'opened', kind });
  return 'opened';
}

/**
 * Advance the simulation by one fixed timestep `dt` (seconds).
 * No-op once `game.phase` is `'won'` or `'lost'`.
 *
 * @param {GameState} game - Active simulation state to mutate in place.
 * @param {number} dt - Elapsed step duration in seconds (live loop uses 1/60 s).
 */
export function step(game, dt) {
  if (game.phase !== 'playing') return;
  game.time += dt;

  const rules = game.rules || {
    tiers: false,
    enemyRegrowth: REGROWTH_INTERVAL,
    neutralRegrowth: NEUTRAL_REGROWTH_INTERVAL,
    clash: true,
  };
  const isUnderdog = updateComebackState(game);

  regrowTowers(game, dt, rules, isUnderdog);
  pruneAndDispatchStreams(game, dt, rules);
  advanceAndResolveArrivals(game, dt, rules);
  checkEnd(game);
}

/** Sync the underdog comeback flag and emit once when it activates. */
function updateComebackState(game) {
  const isUnderdog = isPlayerUnderdog(game);
  if (isUnderdog && !game.comebackActive) {
    game.comebackActive = true;
    emit(game, 'comeback', { active: true });
  } else if (!isUnderdog && game.comebackActive) {
    game.comebackActive = false;
  }
  return isUnderdog;
}

/** Grow troops inside every tower up to its owner-specific cap. */
function regrowTowers(game, dt, rules, isUnderdog) {
  for (const tower of game.towers) {
    const cap = towerCap(tower);
    if (tower.troops >= cap) {
      tower.growth = 0;
      continue;
    }

    let multiplier = rules.tiers && tower.owner !== NEUTRAL
      ? tierRegrowthMultiplier(tower.owner, tower.tier || 1, rules)
      : 1;
    if (isUnderdog && tower.owner === PLAYER) multiplier *= COMEBACK_REGROWTH_MUL;

    const baseInterval = tower.owner === NEUTRAL
      ? rules.neutralRegrowth
      : (tower.owner === PLAYER ? REGROWTH_INTERVAL : rules.enemyRegrowth);
    const interval = baseInterval / multiplier;

    tower.growth += dt;
    while (tower.growth >= interval) {
      tower.growth -= interval;
      if (tower.troops < cap) {
        tower.troops += 1;
        updateTowerTier(game, tower, true);
      }
    }
  }
}

// Per-game reusable road buckets for resolveMidRoadClashes (cleared before returning).
const clashRoadMaps = new WeakMap();
const clashActiveBuckets = [];

function compareGroupProgress(a, b) {
  return a.progress - b.progress;
}

function createClashRoadBucket(roadMap, lo, hi) {
  let inner = roadMap.get(lo);
  if (!inner) {
    inner = new Map();
    roadMap.set(lo, inner);
  }
  const bucket = {
    forward: [],
    backward: [],
    maxForward: -Infinity,
    maxBackward: -Infinity,
    active: false,
    canClash: false,
  };
  inner.set(hi, bucket);
  return bucket;
}

function compactGroupsInPlace(groups) {
  let writeIndex = 0;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (group.count > 0) {
      if (writeIndex !== i) groups[writeIndex] = group;
      writeIndex++;
    }
  }
  if (writeIndex !== groups.length) groups.length = writeIndex;
}

function resetClashBuckets(clearArrays) {
  for (let b = 0; b < clashActiveBuckets.length; b++) {
    const bucket = clashActiveBuckets[b];
    if (clearArrays && bucket.canClash) {
      bucket.forward.length = 0;
      bucket.backward.length = 0;
    }
    bucket.maxForward = -Infinity;
    bucket.maxBackward = -Infinity;
    bucket.active = false;
    bucket.canClash = false;
  }
  clashActiveBuckets.length = 0;
}

function applyRoadClashes(game, groups, roadMap) {
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (group.count <= 0) continue;
    if (group.kind === 'tunnel' || group.kind === 'air') continue;

    const isForward = group.from < group.to;
    const lo = isForward ? group.from : group.to;
    const hi = isForward ? group.to : group.from;
    const bucket = roadMap.get(lo)?.get(hi);
    if (!bucket || !bucket.canClash) continue;

    if (isForward) bucket.forward.push(i);
    else bucket.backward.push(i);
  }

  let hasDepleted = false;
  for (let i = 0; i < groups.length; i++) {
    const groupA = groups[i];
    if (groupA.count <= 0) continue;
    if (groupA.kind === 'tunnel' || groupA.kind === 'air') continue;

    const isForward = groupA.from < groupA.to;
    const lo = isForward ? groupA.from : groupA.to;
    const hi = isForward ? groupA.to : groupA.from;
    const bucket = roadMap.get(lo)?.get(hi);
    if (!bucket || !bucket.canClash) continue;

    const maxOpposite = isForward ? bucket.maxBackward : bucket.maxForward;
    if (groupA.progress + maxOpposite < 1) continue;

    const opposite = isForward ? bucket.backward : bucket.forward;
    for (let k = 0; k < opposite.length; k++) {
      const j = opposite[k];
      if (j <= i) continue;
      const groupB = groups[j];
      if (groupB.count <= 0) continue;
      if (groupA.owner === groupB.owner) continue;
      if (groupA.progress + groupB.progress < 1) continue;

      const cancelCount = Math.min(groupA.count, groupB.count);
      groupA.count -= cancelCount;
      groupB.count -= cancelCount;
      if (groupA.count <= 0 || groupB.count <= 0) hasDepleted = true;
      emit(game, 'clash', {
        from: groupA.from,
        to: groupA.to,
        progress: Math.min(1, Math.max(0, groupA.progress)),
        ownerA: groupA.owner,
        ownerB: groupB.owner,
      });
      if (groupA.count <= 0) break;
    }
  }
  return hasDepleted;
}

/** Sever streams whose source fort changed hands and dispatch due troops. */
function pruneAndDispatchStreams(game, dt, rules) {
  const streams = game.streams;
  let writeIndex = 0;
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    const source = towerById(game, stream.from);
    if (source && source.owner === stream.owner) {
      if (writeIndex !== i) streams[writeIndex] = stream;
      writeIndex++;
    }
  }
  if (writeIndex !== streams.length) streams.length = writeIndex;

  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    stream.timer -= dt;
    if (stream.timer > 0) continue;

    const source = towerById(game, stream.from);
    if (source.troops > 0) {
      source.troops -= 1;
      const streamMultiplier = rules.tiers
        ? tierStreamMultiplier(source.owner, source.tier || 1, rules)
        : 1;
      updateTowerTier(game, source, false);
      const kind = stream.kind || linkKind(game, stream.from, stream.to);
      game.groups.push({ from: stream.from, to: stream.to, owner: stream.owner, count: 1, progress: 0, kind });
      emit(game, 'send', { from: stream.from, to: stream.to, amount: 1, kind, owner: stream.owner });
      stream.timer = STREAM_INTERVAL / streamMultiplier;
    } else {
      // Source fort is empty: hold timer at 0 so the next regrown troop leaves immediately.
      stream.timer = 0;
    }
  }
}

/** Cancel opposing groups marching toward each other on the same road (1:1). */
function resolveMidRoadClashes(game) {
  const groups = game.groups;
  if (groups.length < 2) return;

  let roadMap = clashRoadMaps.get(game);
  if (!roadMap) {
    roadMap = new Map();
    clashRoadMaps.set(game, roadMap);
  }

  let hasDepleted = false;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (group.count <= 0) {
      hasDepleted = true;
      continue;
    }
    if (group.kind === 'tunnel' || group.kind === 'air') continue;

    const isForward = group.from < group.to;
    const lo = isForward ? group.from : group.to;
    const hi = isForward ? group.to : group.from;
    const inner = roadMap.get(lo);
    const bucket = (inner && inner.get(hi)) || createClashRoadBucket(roadMap, lo, hi);
    if (!bucket.active) {
      bucket.active = true;
      clashActiveBuckets.push(bucket);
    }
    if (isForward) {
      if (group.progress > bucket.maxForward) bucket.maxForward = group.progress;
    } else if (group.progress > bucket.maxBackward) {
      bucket.maxBackward = group.progress;
    }
  }

  let anyCanClash = false;
  for (let b = 0; b < clashActiveBuckets.length; b++) {
    const bucket = clashActiveBuckets[b];
    if (bucket.maxForward + bucket.maxBackward >= 1) {
      bucket.canClash = true;
      anyCanClash = true;
    }
  }

  if (!anyCanClash) {
    resetClashBuckets(false);
    if (hasDepleted) compactGroupsInPlace(groups);
    return;
  }

  try {
    if (applyRoadClashes(game, groups, roadMap)) hasDepleted = true;
    if (hasDepleted) compactGroupsInPlace(groups);
  } finally {
    resetClashBuckets(true);
  }
}

/** Move marching troops forward, resolve mid-road clashes, and apply arrivals in order. */
function advanceAndResolveArrivals(game, dt, rules) {
  const groups = game.groups;
  let isSorted = true;
  let hasArrival = false;
  let prevProgress = -Infinity;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    const speedMultiplier = KIND_SPEED_MULTIPLIER[group.kind || 'road'] || 1;
    const nextProgress = group.progress + dt * GROUP_SPEED * speedMultiplier;
    group.progress = nextProgress;
    if (nextProgress < prevProgress) isSorted = false;
    prevProgress = nextProgress;
    if (nextProgress >= 1) hasArrival = true;
  }

  if (rules.clash) resolveMidRoadClashes(game);

  // Resolve in deterministic progress order so simultaneous arrivals behave predictably.
  if (!isSorted) groups.sort(compareGroupProgress);
  if (!hasArrival) return;

  let arrivalStart = groups.length;
  while (arrivalStart > 0 && groups[arrivalStart - 1].progress >= 1) {
    arrivalStart--;
  }
  if (arrivalStart === groups.length) return;

  const arriving = groups.slice(arrivalStart);
  groups.length = arrivalStart;
  for (let i = 0; i < arriving.length; i++) resolveArrival(game, arriving[i]);
}

function resolveArrival(game, group) {
  const target = towerById(game, group.to);
  if (target.owner === group.owner) {
    target.troops = Math.min(MAX_TROOPS, target.troops + group.count);
    updateTowerTier(game, target, true);
    return;
  }

  if (group.count > target.troops) {
    const previousOwner = target.owner;
    target.troops = group.count - target.troops;
    target.owner = group.owner;
    updateTowerTier(game, target, false);
    emit(game, 'capture', { tower: target, by: group.owner, prev: previousOwner, kind: group.kind });
  } else {
    target.troops -= group.count;
    updateTowerTier(game, target, false);
  }
}

function checkEnd(game) {
  if (!game.towers.some((tower) => isEnemy(tower.owner))) {
    game.phase = 'won';
    emit(game, 'win', {});
  } else if (!game.towers.some((tower) => tower.owner === PLAYER)) {
    game.phase = 'lost';
    emit(game, 'lose', {});
  }
}
