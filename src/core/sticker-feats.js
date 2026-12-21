// SPDX-License-Identifier: MIT
/**
 * @file Pip's album — tactical "feats" that earn a sticker.
 *
 * A feat is a clever moment in a battle (a capture over a bridge, a rescue,
 * stopping a telegraphed attack, …), never "you finished a level". The tracker
 * listens to the simulation's own events and looks at the game state a few
 * times per second, so it is pure, deterministic and cheap: no DOM, no
 * randomness, no wall-clock time (only `game.time`). It runs unchanged in the
 * live game, in Node tests and in the bot level-runner (`tools/sticker-rates.mjs`).
 *
 * Healthy reward design (docs/research/tactical-stickers.md): a feat can be
 * earned once, nothing is ever taken away, there are no streaks or timers for
 * the child, and a feat is never tied to merely beating an island.
 */
import { on, towerById, PLAYER, isEnemy, NEUTRAL } from './simulation.js';

/**
 * All feats in album order. `group` is the album page; `level` is a rough
 * difficulty hint (1 easy … 3 clever) used for ordering inside a page.
 */
export const FEATS = Object.freeze([
  // Page 1 — first steps
  { id: 'first', group: 'start', level: 1 },
  { id: 'tier2', group: 'start', level: 1 },
  { id: 'clash', group: 'start', level: 1 },
  { id: 'juggler', group: 'start', level: 1 },
  { id: 'helper', group: 'start', level: 1 },
  { id: 'neutralSweep', group: 'start', level: 2 },
  { id: 'kingdom', group: 'start', level: 2 },
  // Page 2 — roads and sky
  { id: 'bridge', group: 'routes', level: 1 },
  { id: 'tunnel', group: 'routes', level: 1 },
  { id: 'balloon', group: 'routes', level: 1 },
  { id: 'takeBalloon', group: 'routes', level: 2 },
  { id: 'explorer', group: 'routes', level: 3 },
  // Page 3 — clever attacks
  { id: 'twin', group: 'clever', level: 2 },
  { id: 'chain', group: 'clever', level: 2 },
  { id: 'double', group: 'clever', level: 2 },
  { id: 'pincer', group: 'clever', level: 3 },
  { id: 'justEnough', group: 'clever', level: 3 },
  { id: 'snipe', group: 'clever', level: 3 },
  { id: 'giant', group: 'clever', level: 3 },
  { id: 'rainbow', group: 'clever', level: 3 },
  // Page 4 — brave defence
  { id: 'rescue', group: 'brave', level: 2 },
  { id: 'hold', group: 'brave', level: 2 },
  { id: 'tier3', group: 'brave', level: 2 },
  { id: 'stopBig', group: 'brave', level: 3 },
  { id: 'lastFort', group: 'brave', level: 3 },
  // Page 5 — winning well (only ever earned by a win that was also clever)
  { id: 'quickWin', group: 'wins', level: 2 },
  { id: 'flawless', group: 'wins', level: 2 },
  { id: 'comebackWin', group: 'wins', level: 3 },
]);

export const FEAT_IDS = Object.freeze(FEATS.map((feat) => feat.id));
export const FEAT_GROUPS = Object.freeze(['start', 'routes', 'clever', 'brave', 'wins']);

/** Tuning (seconds are simulation seconds). Chosen to be reachable by a child. */
export const THRESHOLDS = Object.freeze({
  chainCaptures: 3, chainWindow: 12,
  twinWindow: 3,
  justEnoughSpare: 2, justEnoughMinGarrison: 8, justEnoughInFlight: 2,
  peakWindow: 8,
  rescueWindow: 10,
  stopBigHold: 14,
  snipeMaxGarrison: 8,
  giantGarrison: 12,
  neutralSweep: 3,
  kingdomForts: 5,
  jugglerStreams: 3,
  holdClashes: 5, holdWindow: 10,
  lastFortHold: 15,
  helperMaxGarrison: 12,
  quickWinSeconds: 75, minWinCaptures: 3,
  pincerDot: -0.2,
  tickEvery: 0.1,
});

/**
 * Create a tracker for one battle. It subscribes to `game`'s events itself.
 *
 * @param {object} game simulation state from `createGame`
 * @param {(featId: string, towerId: string|null) => void} [onFeat] called once per feat per battle
 */
export function createStickerTracker(game, onFeat = () => {}) {
  const T = THRESHOLDS;
  const earned = new Set();
  const stats = { captures: 0, lost: 0 };
  const peaks = new Map(); // non-player fort id -> { value, at }: highest garrison in the last `peakWindow` s
  const lostAt = new Map(); // player's fort id -> time it was lost
  const captureTimes = [];
  const clashTimes = [];
  const kindsUsed = new Set();
  const rivals = new Set();
  const watches = []; // announced attacks on the player: { target, launchAt }
  let acted = false; // the player opened at least one stream: growing alone while idle earns nothing
  let neutralTaken = 0;
  let maxForts = 0;
  let behind = false;
  let lastFortSince = -1;
  let lastFortHit = false;
  let lastTick = -1;
  let lastTower = null;

  function award(id, towerId = null) {
    if (earned.has(id)) return;
    earned.add(id);
    try { onFeat(id, towerId || lastTower); } catch { /* a UI hiccup never touches the battle */ }
  }

  const direction = (from, to) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  };

  function onCapture(event) {
    const tower = event.tower;
    if (!tower) return;
    const time = game.time;
    if (event.prev === PLAYER && event.by !== PLAYER) {
      stats.lost += 1;
      lostAt.set(tower.id, time);
      const at = watches.findIndex((watch) => watch.target === tower.id);
      if (at >= 0) watches.splice(at, 1);
      return;
    }
    if (event.by !== PLAYER || event.prev === PLAYER) return;
    stats.captures += 1;
    lastTower = tower.id;
    const prevTroops = peaks.get(tower.id)?.value ?? 0;
    award('first', tower.id);
    if (event.kind === 'bridge') award('bridge', tower.id);
    if (event.kind === 'tunnel') award('tunnel', tower.id);
    if (event.kind === 'air') award('balloon', tower.id);
    if (tower.special === 'balloon') award('takeBalloon', tower.id);
    if (tower.troops <= T.justEnoughSpare && prevTroops >= T.justEnoughMinGarrison) {
      // Tight: hardly any of your troops are still marching in behind the winning one.
      let inFlight = 0;
      for (const group of game.groups) if (group.to === tower.id && group.owner === PLAYER) inFlight += group.count;
      if (inFlight <= T.justEnoughInFlight) award('justEnough', tower.id);
    }
    if (lostAt.has(tower.id) && time - lostAt.get(tower.id) <= T.rescueWindow) award('rescue', tower.id);
    if (event.prev === NEUTRAL) {
      neutralTaken += 1;
      if (neutralTaken >= T.neutralSweep) award('neutralSweep', tower.id);
    } else if (isEnemy(event.prev)) {
      rivals.add(event.prev);
      if (rivals.size >= 2) award('rainbow', tower.id);
      if (prevTroops >= T.giantGarrison) award('giant', tower.id);
      // The enemy fort was still pouring troops out through its own streams: a smart moment to strike.
      if (prevTroops <= T.snipeMaxGarrison
        && game.streams.some((stream) => stream.from === tower.id && stream.owner === event.prev)) award('snipe', tower.id);
    }
    // Several of your forts streaming into the same target when it falls.
    const sources = [];
    for (const stream of game.streams) {
      if (stream.to === tower.id && stream.owner === PLAYER) sources.push(towerById(game, stream.from));
    }
    const live = sources.filter(Boolean);
    if (live.length >= 2) {
      award('double', tower.id);
      for (let i = 0; i < live.length; i += 1) {
        for (let j = i + 1; j < live.length; j += 1) {
          const [ax, ay] = direction(tower, live[i]);
          const [bx, by] = direction(tower, live[j]);
          if (ax * bx + ay * by <= T.pincerDot) award('pincer', tower.id);
        }
      }
    }
    captureTimes.push(time);
    while (captureTimes.length > T.chainCaptures) captureTimes.shift();
    const n = captureTimes.length;
    if (n >= 2 && time - captureTimes[n - 2] <= T.twinWindow) award('twin', tower.id);
    if (n >= T.chainCaptures && time - captureTimes[0] <= T.chainWindow) award('chain', tower.id);
  }

  on(game, 'capture', onCapture);

  on(game, 'stream', (event) => {
    if (event.owner === PLAYER && event.action === 'opened') acted = true;
  });

  on(game, 'clash', (event) => {
    if (event.ownerA !== PLAYER && event.ownerB !== PLAYER) return;
    award('clash', event.from);
    clashTimes.push(game.time);
    while (clashTimes.length > T.holdClashes) clashTimes.shift();
    if (clashTimes.length >= T.holdClashes && game.time - clashTimes[0] <= T.holdWindow) award('hold', event.from);
  });

  on(game, 'tierUp', (event) => {
    if (!event.tower || event.tower.owner !== PLAYER) return;
    if (!acted) return;
    if (event.tier >= 2) award('tier2', event.tower.id);
    if (event.tier >= 3) award('tier3', event.tower.id);
  });

  on(game, 'send', (event) => {
    if (event.owner !== PLAYER) return;
    if (event.kind && event.kind !== 'road') {
      kindsUsed.add(event.kind);
      if (kindsUsed.size >= 3) award('explorer', event.to);
    }
    if (earned.has('helper')) return;
    const target = towerById(game, event.to);
    if (!target || target.owner !== PLAYER || target.troops >= T.helperMaxGarrison) return;
    if (game.groups.some((group) => group.to === target.id && isEnemy(group.owner))) award('helper', target.id);
  });

  on(game, 'aiIntent', (event) => {
    if (!event || !isEnemy(event.owner)) return;
    const at = watches.findIndex((watch) => watch.target === event.target);
    if (event.phase === 'gathering') {
      const target = towerById(game, event.target);
      if (target && target.owner === PLAYER && at < 0) watches.push({ target: event.target, launchAt: -1 });
    } else if (event.phase === 'launch') {
      if (at >= 0) watches[at].launchAt = game.time;
    } else if (at >= 0) {
      watches.splice(at, 1); // The attack was called off by the AI: no credit.
    }
  });

  on(game, 'win', () => {
    if (stats.lost === 0 && stats.captures >= T.minWinCaptures) award('flawless');
    if (game.time <= T.quickWinSeconds && stats.captures >= T.minWinCaptures) award('quickWin');
    if (behind) award('comebackWin');
  });

  /** Look at the board; cheap (runs at most every `tickEvery` simulated seconds). */
  function tick(state = game) {
    const time = state.time;
    if (lastTick >= 0 && time - lastTick < T.tickEvery) return;
    lastTick = time;
    let mine = 0;
    let streams = 0;
    let soleId = null;
    let bestRival = 0;
    let rivalCounts = null;
    for (const tower of state.towers) {
      if (tower.owner !== PLAYER) {
        const peak = peaks.get(tower.id);
        if (!peak) peaks.set(tower.id, { value: tower.troops, at: time });
        else if (tower.troops >= peak.value || time - peak.at > T.peakWindow) { peak.value = tower.troops; peak.at = time; }
      }
      if (tower.owner === PLAYER) { mine += 1; soleId = tower.id; } else if (isEnemy(tower.owner)) {
        rivalCounts = rivalCounts || {};
        rivalCounts[tower.owner] = (rivalCounts[tower.owner] || 0) + 1;
        if (rivalCounts[tower.owner] > bestRival) bestRival = rivalCounts[tower.owner];
      }
    }
    for (const stream of state.streams) if (stream.owner === PLAYER) streams += 1;
    if (mine > maxForts) maxForts = mine;
    if (stats.captures >= 1 && mine >= T.kingdomForts) award('kingdom', soleId);
    if (streams >= T.jugglerStreams) award('juggler', soleId);
    if (stats.captures >= 1 && mine > 0 && mine < bestRival) behind = true;

    // Last fort standing: the only fort you have is under attack and still yours.
    if (mine === 1 && maxForts >= 2) {
      if (lastFortSince < 0) lastFortSince = time;
      if (!lastFortHit && state.groups.some((group) => group.to === soleId && isEnemy(group.owner))) lastFortHit = true;
      if (lastFortHit && time - lastFortSince >= T.lastFortHold) award('lastFort', soleId);
    } else {
      lastFortSince = -1;
      lastFortHit = false;
    }

    // A telegraphed attack was launched and your fort is still yours afterwards.
    for (let i = watches.length - 1; i >= 0; i -= 1) {
      const watch = watches[i];
      const target = towerById(state, watch.target);
      if (!target || target.owner !== PLAYER) { watches.splice(i, 1); continue; }
      if (watch.launchAt >= 0 && time - watch.launchAt >= T.stopBigHold) {
        award('stopBig', watch.target);
        watches.splice(i, 1);
      }
    }
  }

  return {
    tick,
    earned,
    stats,
    /** Feat ids earned so far in this battle, in the order they happened. */
    list: () => [...earned],
  };
}

/**
 * Add one earned battle's feats to the save map (`store.stickers`).
 * @param {{stickers?: Record<string, number>}} store
 * @param {string} featId
 * @returns {boolean} true when this is the first time the sticker is earned
 */
export function recordFeat(store, featId) {
  if (!FEAT_IDS.includes(featId)) return false;
  if (!store.stickers || typeof store.stickers !== 'object') store.stickers = {};
  const fresh = !(store.stickers[featId] > 0);
  store.stickers[featId] = Math.min(9999, (store.stickers[featId] || 0) + 1);
  return fresh;
}
