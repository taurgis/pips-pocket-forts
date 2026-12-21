// SPDX-License-Identifier: MIT
/**
 * @file "Will it capture?" forecast: a pure, DOM-free prediction of what would
 * happen if the player opened a stream from one of their forts to a target.
 *
 * It reads the game state only (never mutates it) and replays a tiny fixed-step
 * model of the two forts involved with the same constants as `simulation.js`:
 * regrowth (per owner and tier), stream cadence (tier-scaled), group speed per
 * link kind (travel time does NOT depend on road length), arrivals resolved 1:1
 * in arrival order, and troops already marching to the target from either side.
 *
 * Approximations (documented on purpose, checked by tests/forecast.test.js):
 * - Mid-road clashes are ignored (opposing groups on the same road cancel 1:1).
 * - Streams that are not yet open (by the AI or the player) are not guessed.
 *   Troops already on the road count, and so do streams already open into the
 *   target (their source fort is modelled in isolation). Open streams leaving
 *   the source or the target are modelled as a steady drain on that fort.
 * - The comeback rally flag is frozen at its current value.
 * - Time is stepped at 1/30 s, the engine at 1/60 s (≤ 1 step arrival jitter).
 *
 * Verdicts: capture within `YES_SECONDS` → YES; within `ALMOST_SECONDS`, or
 * still standing with ≤ `ALMOST_LEFT` defenders at the end → ALMOST; else NO.
 * No allocations per call: all scratch memory is module-level and reused.
 */
import {
  PLAYER, NEUTRAL, MAX_TROOPS, NEUTRAL_SOFT_CAP, REGROWTH_INTERVAL, STREAM_INTERVAL,
  GROUP_SPEED, COMEBACK_REGROWTH_MUL, towerById, towerTier, canReach, linkKind,
  isPlayerUnderdog,
} from './simulation.js';

export const VERDICT_NO = 0;
export const VERDICT_ALMOST = 1;
export const VERDICT_YES = 2;

/** Capture inside this many seconds counts as a sure "yes". */
export const YES_SECONDS = 25;
/** Capture inside this many seconds counts as "almost" (needs patience). */
export const ALMOST_SECONDS = 45;
/** A fort still held at the end with this few defenders also counts as "almost". */
export const ALMOST_LEFT = 2;

const DT = 1 / 30;
const KIND_SPEED = { road: 1, bridge: 1.22, tunnel: 1.45, air: 0.88 };
const MAX_EVENTS = 512;
const MAX_DRAINS = 8;

// Scratch memory (reused between calls).
const evTime = new Float64Array(MAX_EVENTS); // existing groups heading to the target, sorted
const evCount = new Int16Array(MAX_EVENTS);
const evOwner = new Array(MAX_EVENTS).fill('');
const MAX_FEEDERS = 5; // feeder 0 is the simulated stream, 1.. are streams already open into the target
const QUEUE = 160;
const feedTime = new Float64Array(MAX_FEEDERS * QUEUE); // per-feeder arrival queues
const feedRead = new Int32Array(MAX_FEEDERS);
const feedWrite = new Int32Array(MAX_FEEDERS);
const feedTimer = new Float64Array(MAX_FEEDERS);
const feedTravel = new Float64Array(MAX_FEEDERS);
const feedOwner = new Array(MAX_FEEDERS).fill('');
const feedFort = Array.from({ length: MAX_FEEDERS }, () => ({ owner: PLAYER, troops: 0, growth: 0, initial: 0 }));
const drainTimer = new Float64Array(MAX_DRAINS);
const drainOnTarget = new Uint8Array(MAX_DRAINS); // 1: drains the target, 0: drains the source
const drainOwner = new Array(MAX_DRAINS).fill('');
const src = { owner: PLAYER, troops: 0, growth: 0, initial: 0 };
const tgt = { owner: NEUTRAL, troops: 0, growth: 0, initial: 0 };

function regrow(fort, dt, rules, underdog, tierOn) {
  const cap = fort.owner === NEUTRAL ? Math.max(fort.initial, NEUTRAL_SOFT_CAP) : MAX_TROOPS;
  if (fort.troops >= cap) { fort.growth = 0; return; }
  let mul = 1;
  if (tierOn && fort.owner === PLAYER) {
    const tier = towerTier(fort);
    mul = tier === 3 ? 1.35 : (tier === 2 ? 1.2 : 1);
  }
  if (underdog && fort.owner === PLAYER) mul *= COMEBACK_REGROWTH_MUL;
  const base = fort.owner === NEUTRAL ? rules.neutralRegrowth
    : (fort.owner === PLAYER ? REGROWTH_INTERVAL : rules.enemyRegrowth);
  const interval = base / mul;
  fort.growth += dt;
  while (fort.growth >= interval) {
    fort.growth -= interval;
    if (fort.troops < cap) fort.troops += 1;
  }
}

function streamPeriod(fort, rules) {
  if (!rules.tiers || fort.owner !== PLAYER) return STREAM_INTERVAL;
  const tier = towerTier(fort);
  return STREAM_INTERVAL / (tier === 3 ? 1.28 : (tier === 2 ? 1.15 : 1));
}

function arrive(count, owner) {
  if (tgt.owner === owner) {
    tgt.troops = Math.min(MAX_TROOPS, tgt.troops + count);
  } else if (count > tgt.troops) {
    tgt.troops = count - tgt.troops;
    tgt.owner = owner;
  } else {
    tgt.troops -= count;
  }
}

/**
 * Predict what a stream opened now from `fromId` to `toId` would achieve.
 *
 * @param {object} game - Simulation state (read only).
 * @param {string} fromId - Player fort that would send.
 * @param {string} toId - Target fort.
 * @param {{verdict:number, time:number, need:number}} out - Result (reused object):
 *   `verdict` VERDICT_*, `time` seconds to capture (or -1), `need` defenders still
 *   standing at the end (0 when captured).
 * @returns {boolean} false when no meaningful forecast exists (illegal pair,
 *   source not the player's, target already the player's).
 */
export function forecastStream(game, fromId, toId, out) {
  const from = towerById(game, fromId);
  const to = towerById(game, toId);
  out.verdict = VERDICT_NO; out.time = -1; out.need = 0;
  if (!from || !to || from.owner !== PLAYER || to.owner === PLAYER) return false;
  if (!canReach(game, fromId, toId)) return false;

  const rules = game.rules;
  const tierOn = Boolean(rules.tiers);
  const underdog = isPlayerUnderdog(game);

  src.owner = from.owner; src.troops = from.troops; src.growth = from.growth || 0; src.initial = from.initialTroops ?? 0;
  tgt.owner = to.owner; tgt.troops = to.troops; tgt.growth = to.growth || 0; tgt.initial = to.initialTroops ?? 0;

  // Troops already marching to the target (both sides), sorted by arrival.
  let events = 0;
  for (const group of game.groups) {
    if (group.to !== toId || group.count <= 0 || events >= MAX_EVENTS) continue;
    const time = (1 - group.progress) / (GROUP_SPEED * (KIND_SPEED[group.kind || 'road'] || 1));
    let i = events++;
    while (i > 0 && evTime[i - 1] > time) { evTime[i] = evTime[i - 1]; evCount[i] = evCount[i - 1]; evOwner[i] = evOwner[i - 1]; i--; }
    evTime[i] = time; evCount[i] = group.count; evOwner[i] = group.owner;
  }

  // Feeder 0 = the stream we simulate; other open streams into the target keep feeding it.
  let feeders = 1;
  feedTimer[0] = 0;
  feedTravel[0] = 1 / (GROUP_SPEED * (KIND_SPEED[linkKind(game, fromId, toId)] || 1));
  feedOwner[0] = PLAYER;
  let drains = 0;
  for (const stream of game.streams) {
    if (stream.from === fromId && stream.to === toId) { feedTimer[0] = Math.max(0, stream.timer); continue; }
    if (stream.to === toId && stream.from !== fromId) {
      const source = towerById(game, stream.from);
      if (!source || source.owner !== stream.owner || feeders >= MAX_FEEDERS) continue;
      const fort = feedFort[feeders];
      fort.owner = source.owner; fort.troops = source.troops; fort.growth = source.growth || 0; fort.initial = source.initialTroops ?? 0;
      feedTimer[feeders] = Math.max(0, stream.timer);
      feedTravel[feeders] = 1 / (GROUP_SPEED * (KIND_SPEED[stream.kind || linkKind(game, stream.from, toId)] || 1));
      feedOwner[feeders] = stream.owner;
      feeders++;
      continue;
    }
    if (drains >= MAX_DRAINS) continue;
    if (stream.from === fromId) drainOnTarget[drains] = 0;
    else if (stream.from === toId) drainOnTarget[drains] = 1;
    else continue;
    drainTimer[drains] = Math.max(0, stream.timer);
    drainOwner[drains] = stream.owner;
    drains++;
  }
  feedFort[0] = src;
  for (let f = 0; f < feeders; f++) { feedRead[f] = 0; feedWrite[f] = 0; }

  let evCursor = 0;
  let time = 0;
  let captureTime = -1;
  const horizon = ALMOST_SECONDS;
  while (time < horizon) {
    time += DT;
    regrow(src, DT, rules, underdog, tierOn);
    regrow(tgt, DT, rules, underdog, tierOn);

    // Existing drains, then the simulated stream (appended last, like toggleStream).
    for (let d = 0; d < drains; d++) {
      const fort = drainOnTarget[d] ? tgt : src;
      if (fort.owner !== drainOwner[d]) continue;
      drainTimer[d] -= DT;
      if (drainTimer[d] > 0) continue;
      if (fort.troops > 0) { fort.troops -= 1; drainTimer[d] = streamPeriod(fort, rules); } else drainTimer[d] = 0;
    }
    for (let f = 0; f < feeders; f++) {
      const fort = f === 0 ? src : feedFort[f];
      if (f > 0) regrow(fort, DT, rules, underdog, tierOn);
      feedTimer[f] -= DT;
      if (feedTimer[f] > 0) continue;
      if (fort.troops > 0 && feedWrite[f] < QUEUE) {
        fort.troops -= 1;
        feedTime[f * QUEUE + feedWrite[f]++] = time + feedTravel[f];
        feedTimer[f] = streamPeriod(fort, rules);
      } else feedTimer[f] = 0;
    }

    // Arrivals in time order (existing groups and feeder troops interleaved).
    for (;;) {
      let best = evCursor < events ? evTime[evCursor] : Infinity;
      let bestFeeder = -1;
      for (let f = 0; f < feeders; f++) {
        if (feedRead[f] < feedWrite[f] && feedTime[f * QUEUE + feedRead[f]] < best) { best = feedTime[f * QUEUE + feedRead[f]]; bestFeeder = f; }
      }
      if (best > time) break;
      if (bestFeeder < 0) { arrive(evCount[evCursor], evOwner[evCursor]); evCursor++; } else { arrive(1, feedOwner[bestFeeder]); feedRead[bestFeeder]++; }
    }
    if (tgt.owner === PLAYER) { captureTime = time; break; }
  }

  if (captureTime >= 0) {
    out.time = captureTime;
    out.verdict = captureTime <= YES_SECONDS ? VERDICT_YES : VERDICT_ALMOST;
  } else {
    out.need = tgt.troops;
    out.verdict = tgt.troops <= ALMOST_LEFT ? VERDICT_ALMOST : VERDICT_NO;
  }
  return true;
}
