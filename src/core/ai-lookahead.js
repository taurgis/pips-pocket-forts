/**
 * @file The opponent that tries its moves "in its head" before it makes them.
 * See docs/research/smarter-opponent.md; the choosing is in `ai-plans.js`.
 *
 * It keeps the promises of `adaptive-ai.js`: the only change it makes to the game is
 * `toggleStream`, it sees only what is on the board, it announces attacks on the player, and the
 * same seed and steps play the same game.
 *
 * One play-out runs per call (one game step), for all colours together, so an old iPad keeps its
 * frame rate. A colour therefore thinks about a copy of the island as it was when its turn began,
 * and what it chose is checked against the island as it is when it is done.
 */
import { toggleStream, towerById, hasStream, linkKind, emit, ENEMY_OWNERS, PLAYER } from './simulation.js';
import { sparesPlayer } from './next-door.js';
import { tickClock, random, queueIntent, publicIntent } from './adaptive-ai.js';
import { createBoard, copyBoard } from './ai-playout.js';
import { think, DEFAULTS } from './ai-plans.js';

/** Stopping a line that was drawn less than this ago looks like dithering and costs points. */
const YOUNG_SECONDS = 5;
/** Up to this skill the opponent judges as `DEFAULTS` say; from `KEEN_FULL` it judges as `KEEN` says. */
const KEEN_FROM = 45;
const KEEN_FULL = 90;
const KEEN = Object.freeze({ reply: 0.7, quiet: 0.3, sibling: 0.25 });
/**
 * How much more often this opponent thinks and acts than the difficulty's pace (the owner asked for
 * about 30% more challenge). The warning before an attack is as long as before. Not on the island of
 * the day: its layouts were checked at the old pace (tools/daily-oracle.mjs).
 */
export const PACE = 1.3;
const EMPTY = Object.freeze([]);

/**
 * How the opponent thinks at a skill. Slips and the imagined quickness of the player follow the same
 * skill as the thinking pace. Above `KEEN_FROM` the child keeps winning, so it also judges better: it
 * guards its own forts more, and minds it less when another computer colour does well. In full from
 * `KEEN_FULL` ("Tactician").
 */
export function mindFor(skill) {
  const points = Math.min(100, Math.max(0, Number.isFinite(skill) ? skill : 30));
  const t = points / 100;
  const keen = Math.min(1, Math.max(0, (points - KEEN_FROM) / (KEEN_FULL - KEEN_FROM)));
  const toward = (from, to) => from + (to - from) * keen;
  return {
    slip: Math.max(0, 0.6 - 0.65 * t),
    replyAfter: Math.round(7 - 4 * t),
    reply: toward(DEFAULTS.reply, KEEN.reply),
    quiet: toward(DEFAULTS.quiet, KEEN.quiet),
    sibling: toward(DEFAULTS.sibling, KEEN.sibling),
  };
}

function createMind() {
  return { board: createBoard(), scratch: createBoard(), born: new Map(), queue: [], turn: null };
}

/** Forget a half-finished think (the game switches to the other opponent). */
export function dropThink(ai) {
  if (!ai.mind) return;
  ai.mind.turn = null;
  ai.mind.queue.length = 0;
}

function toggle(game, actions, from, to, owner) {
  const action = toggleStream(game, from, to, owner);
  if (action) actions.push({ from, to, owner, action });
  return action;
}

function open(game, ai, actions, from, to, owner) {
  if (hasStream(game, from, to)) return false; // never toggle a line off by accident
  if (toggle(game, actions, from, to, owner) !== 'opened') return false;
  ai.mind.born.set(`${from}>${to}`, ai.clock);
  return true;
}

function launchDue(game, ai, actions) {
  const later = [];
  for (const intent of ai.pending) {
    if (ai.clock < intent.executeAt) {
      later.push(intent);
      continue;
    }
    let opened = 0;
    if (towerById(game, intent.target).owner !== intent.owner) {
      for (const id of intent.sources) {
        const source = towerById(game, id);
        if (source.owner === intent.owner && open(game, ai, actions, id, intent.target, intent.owner)) opened++;
      }
    }
    intent.phase = opened ? 'launch' : 'cancel';
    emit(game, 'aiIntent', publicIntent(intent, 0));
  }
  ai.pending = later;
  ai.intent = later.length ? later[later.length - 1] : null;
}

/** Take a line out of an announced attack that has not started yet; call the attack off when none is left. */
function withdraw(game, ai, owner, from, to) {
  for (const intent of ai.pending) {
    if (intent.owner !== owner || intent.target !== to || !intent.sources.includes(from)) continue;
    intent.sources = intent.sources.filter((id) => id !== from);
    if (intent.sources.length) return true;
    ai.pending = ai.pending.filter((other) => other !== intent);
    intent.phase = 'cancel';
    emit(game, 'aiIntent', publicIntent(intent, 0));
    if (ai.intent === intent) ai.intent = ai.pending.length ? ai.pending[ai.pending.length - 1] : null;
    return true;
  }
  return false;
}

/** Carry out what was chosen, as far as it still makes sense. */
function carryOut(game, ai, owner, chain, actions) {
  for (const plan of chain) {
    if (plan.delay) continue; // "save up first": the next think decides again
    const target = plan.target === undefined ? null : towerById(game, plan.target);
    if (target && (target.owner === owner) !== (plan.kind === 'help')) continue;
    for (const [from, to] of plan.cut) {
      if (!withdraw(game, ai, owner, from, to) && hasStream(game, from, to)) toggle(game, actions, from, to, owner);
    }
    const sources = plan.open.map(([from]) => from).filter((id) => {
      const source = towerById(game, id);
      return source.owner === owner && !hasStream(game, id, plan.target);
    });
    if (!sources.length) continue;
    if (target.owner === PLAYER) {
      const strength = sources.reduce((sum, id) => sum + towerById(game, id).troops, 0);
      queueIntent(game, ai, { owner, target: target.id, sources, strength });
    } else {
      for (const id of sources) open(game, ai, actions, id, target.id, owner);
    }
  }
}

/** Start the turn of the next colour that still has a fort. */
function nextTurn(game, ai, skill) {
  const mind = ai.mind;
  while (mind.queue.length) {
    const owner = mind.queue.shift();
    if (!game.towers.some((tower) => tower.owner === owner)) continue;
    const board = copyBoard(game, mind.board);
    // An announced attack counts as drawn: its lines start in the head when they will in the game.
    for (const intent of ai.pending) {
      if (intent.owner !== owner) continue;
      for (const from of intent.sources) {
        if (towerById(board, from).owner !== owner || hasStream(board, from, intent.target)) continue;
        const timer = Math.max(0, intent.executeAt - ai.clock);
        board.streams.push({ from, to: intent.target, owner, timer, kind: linkKind(board, from, intent.target) });
      }
    }
    const young = new Set();
    for (const [line, at] of mind.born) if (ai.clock - at < YOUNG_SECONDS) young.add(line);
    mind.turn = { owner, run: think(board, mind.scratch, owner, { ...mindFor(skill), young, spare: sparesPlayer(game) }, () => random(ai)) };
    return;
  }
}

/**
 * One game step of the look-ahead opponent; `ai` comes from `createAdaptiveAI`.
 * Same shape as `stepAdaptiveAI`: returns the actions performed.
 */
export function stepLookaheadAI(game, ai, dt, difficulty) {
  if (!game || !ai || game.phase !== 'playing' || !(dt > 0)) return EMPTY;
  tickClock(game, ai, dt, difficulty, game.level?.daily ? 1 : PACE);
  const mind = ai.mind || (ai.mind = createMind());

  const actions = [];
  if (ai.pending.length && ai.clock >= ai.pending[0].executeAt) launchDue(game, ai, actions);

  if (ai.timer >= 1) {
    if (mind.turn || mind.queue.length) {
      ai.timer = 1; // still busy: the next think follows at once
    } else {
      ai.timer %= 1;
      ai.decisions = (ai.decisions + 1) % 1000000000;
      mind.queue = ENEMY_OWNERS.filter((owner) => !ai.owners || ai.owners.includes(owner));
    }
  }

  if (!mind.turn) nextTurn(game, ai, difficulty && difficulty.skill);
  if (mind.turn) {
    const result = mind.turn.run.next();
    if (result.done) {
      carryOut(game, ai, mind.turn.owner, result.value.chain, actions);
      mind.turn = null;
    }
  }
  return actions.length ? actions : EMPTY;
}
