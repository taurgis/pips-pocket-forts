/**
 * @file Playing a plan out "in the head" of the look-ahead opponent: a copy of the island is run
 * forward with the real rules (`step`) and the board that comes out is scored.
 * See docs/research/smarter-opponent.md.
 *
 * Nothing here touches the live game. The copy is reused between play-outs, so a think costs an
 * old iPad little garbage.
 */
import { step, toggleStream, towerById, hasStream, NEUTRAL, PLAYER } from './simulation.js';

const NO_HANDLERS = Object.freeze([]);
// `step` and `toggleStream` announce what happens; in the head nobody listens.
const SILENT = Object.freeze({
  stream: NO_HANDLERS, send: NO_HANDLERS, clash: NO_HANDLERS, capture: NO_HANDLERS,
  tierUp: NO_HANDLERS, comeback: NO_HANDLERS, win: NO_HANDLERS, lose: NO_HANDLERS,
});

/** An empty board to copy islands into. */
export function createBoard() {
  return {
    level: null, rules: null, towers: [], towerMap: new Map(), links: [], groups: [], streams: [],
    time: 0, phase: 'playing', comebackActive: false, listeners: SILENT,
    groupPool: [], streamPool: [],
    runs: 0, // play-outs made on this board
  };
}

// Fill `list` with copies of `source`, reusing the objects of earlier copies. `step` may drop and
// reorder `list`, so the objects are kept in `pool`, not in the list itself.
function refill(list, pool, source) {
  list.length = source.length;
  for (let i = 0; i < source.length; i++) list[i] = Object.assign(pool[i] || (pool[i] = {}), source[i]);
}

/** Make `into` the same island as `from` (rules and roads are shared, everything that moves is copied). */
export function copyBoard(from, into) {
  if (into.level !== from.level || into.towers.length !== from.towers.length) {
    into.level = from.level;
    into.towers = from.towers.map((tower) => ({ ...tower }));
    into.towerMap = new Map(into.towers.map((tower) => [tower.id, tower]));
  } else {
    for (let i = 0; i < from.towers.length; i++) Object.assign(into.towers[i], from.towers[i]);
  }
  into.rules = from.rules;
  into.links = from.links;
  refill(into.groups, into.groupPool, from.groups);
  refill(into.streams, into.streamPool, from.streams);
  into.time = 0;
  into.phase = 'playing';
  into.comebackActive = from.comebackActive;
  return into;
}

/** Stop a plan's `cut` lines and draw its `open` lines, through the game's own rule. */
function applyPlan(game, owner, plan) {
  for (const [a, b] of plan.cut) if (hasStream(game, a, b)) toggleStream(game, a, b, owner);
  for (const [a, b] of plan.open) if (!hasStream(game, a, b)) toggleStream(game, a, b, owner);
}

// The player in our head: every fort that is doing nothing strikes a weaker neighbour of `owner`.
function strikeBack(game, owner) {
  for (const tower of game.towers) {
    if (tower.owner === owner || tower.owner === NEUTRAL || tower.troops < 5) continue;
    if (game.streams.some((stream) => stream.from === tower.id)) continue;
    let weakest = null;
    for (const link of game.links) {
      const id = link.a === tower.id ? link.b : link.b === tower.id ? link.a : null;
      if (id === null) continue;
      const next = towerById(game, id);
      if (next.owner === owner && next.troops + 2 < tower.troops && (!weakest || next.troops < weakest.troops)) weakest = next;
    }
    if (weakest) toggleStream(game, tower.id, weakest.id, tower.owner);
  }
}

// Our own habits between two thinks: a fort in danger stops sending its troops away, and a
// fort that has been taken gets no more troops unless it is under attack.
function tidy(game, owner) {
  for (const tower of game.towers) {
    if (tower.owner !== owner) continue;
    let coming = 0;
    for (const group of game.groups) if (group.to === tower.id && group.owner !== owner) coming += group.count;
    if (!coming || tower.troops >= coming + 6) continue;
    for (const stream of game.streams.slice()) {
      if (stream.from === tower.id && stream.owner === owner) toggleStream(game, stream.from, stream.to, owner);
    }
  }
  for (const stream of game.streams.slice()) {
    if (stream.owner !== owner) continue;
    const to = towerById(game, stream.to);
    if (to.owner !== owner) continue;
    if (!game.groups.some((group) => group.to === to.id && group.owner !== owner)) toggleStream(game, stream.from, stream.to, owner);
  }
}

/** How good a board is for `owner`: forts and troops against the player's, and winning or being out. */
function evaluate(game, owner, cfg) {
  let score = 0;
  let mine = 0;
  let theirs = 0;
  const weight = (o) => (o === owner ? 1 : o === PLAYER ? -1 : -cfg.sibling);
  for (const tower of game.towers) {
    if (tower.owner === NEUTRAL) continue;
    if (tower.owner === owner) mine++;
    else if (tower.owner === PLAYER) theirs++;
    score += weight(tower.owner) * (cfg.fortValue + tower.troops);
  }
  for (const group of game.groups) score += weight(group.owner) * group.count;
  if (!mine) score -= cfg.end;
  if (!theirs) score += cfg.end;
  return score;
}

/**
 * Play `chain` (plans, each after its own delay) `cfg.horizon` seconds forward on a copy of
 * `board` and score what comes out. With `reply` the player in our head strikes back.
 */
export function playOut(board, scratch, owner, chain, cfg, reply) {
  const game = copyBoard(board, scratch);
  game.runs++;
  const steps = Math.round(cfg.horizon / cfg.dt);
  const second = Math.round(1 / cfg.dt);
  let half = 0;
  let end = steps;
  for (let i = 0; i < steps; i++) {
    for (const plan of chain) if (Math.round(plan.delay / cfg.dt) === i) applyPlan(game, owner, plan);
    step(game, cfg.dt);
    if (i % second === second - 1) {
      if (i > second) tidy(game, owner);
      if (reply && i >= cfg.replyAfter * second && i % (2 * second) === second - 1) strikeBack(game, owner);
    }
    if (i === steps >> 1) half = evaluate(game, owner, cfg);
    if (game.phase !== 'playing') {
      end = i;
      break;
    }
  }
  const last = evaluate(game, owner, cfg);
  if (end < steps) return last + Math.sign(last) * (steps - end) * cfg.dt; // sooner is better
  return last * 0.7 + half * 0.3;
}
