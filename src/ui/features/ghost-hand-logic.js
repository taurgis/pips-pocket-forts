/**
 * @file Pure helpers for the ghost-hand tutorial (no DOM, no game mutation):
 * which target to suggest, which levels get the hand, and the show/hide
 * state machine. Kept apart from ghost-hand.js so node tests can import it.
 */

const PLAYER = 'player';
const NEUTRAL = 'neutral';

/** Kid-bot threshold from `PROFILE_SETTINGS.kid` (level-runner.js). */
const KID_MIN_TROOPS = 6;

/** Levels that always get the hand until the child succeeded twice. */
const BASIC_LEVEL_MAX = 3;
/** Seconds without a stream before the hand first appears on a level. */
const FIRST_DELAY = 2;
/** Idle seconds (from the `idle` event) before the hand returns. */
const RETURN_IDLE = 8;
/** Successful captures after which a tutorial key stops showing. */
const SUCCESSES_NEEDED = 2;

/**
 * The first level that introduces each special mechanic, derived from data.
 * @param {Array<object>} levels LEVELS array (ordered)
 * @returns {{bridge: number|null, tunnel: number|null, balloon: number|null}} level ids
 */
export function findMechanicIntros(levels) {
  const intros = { bridge: null, tunnel: null, balloon: null };
  for (const level of levels) {
    const kinds = level.linkKinds ? Object.values(level.linkKinds) : [];
    if (intros.bridge === null && kinds.includes('bridge')) intros.bridge = level.id;
    if (intros.tunnel === null && kinds.includes('tunnel')) intros.tunnel = level.id;
    if (intros.balloon === null && Array.isArray(level.balloonIds) && level.balloonIds.length) intros.balloon = level.id;
  }
  return intros;
}

/**
 * Which tutorial applies to a level: `'basic'` (levels 1–3), a mechanic name,
 * or null. A mechanic intro wins over `basic` when both apply.
 * @param {object} level
 * @param {{bridge: number|null, tunnel: number|null, balloon: number|null}} intros
 * @returns {'basic'|'bridge'|'tunnel'|'balloon'|null}
 */
export function tutorialKind(level, intros) {
  if (!level) return null;
  for (const name of ['bridge', 'tunnel', 'balloon']) if (intros[name] === level.id) return name;
  return level.id <= BASIC_LEVEL_MAX ? 'basic' : null;
}

function towerById(game, id) {
  for (const tower of game.towers) if (tower.id === id) return tower;
  return null;
}

function linkedTo(game, a, b) {
  for (const link of game.links) if ((link.a === a && link.b === b) || (link.a === b && link.b === a)) return link;
  return null;
}

/**
 * Pick the move to demonstrate, mirroring the `kid` bot: the weakest reachable
 * neutral fort (≤ 12 troops first), launched from the player's strongest linked
 * fort. Read-only (policy() itself would open streams). Falls back to any
 * player fort if none has the kid threshold, so level 1 always has a hint.
 * Bridge/tunnel intros prefer a link of that kind; balloon intros demo the
 * sky-drop (or the capture of the launch fort when it is not yet owned).
 * @param {object} game running game
 * @param {'basic'|'bridge'|'tunnel'|'balloon'|null} [kind]
 * @returns {{from: string, to: string}|null}
 */
export function pickSuggestion(game, kind = 'basic') {
  if (!game) return null;
  const mine = game.towers.filter((tower) => tower.owner === PLAYER);
  if (!mine.length) return null;

  if (kind === 'balloon') {
    const pad = game.towers.find((tower) => tower.special === 'balloon');
    if (pad && pad.owner === PLAYER) {
      let best = null;
      for (const tower of game.towers) {
        if (tower.owner === PLAYER || linkedTo(game, pad.id, tower.id)) continue;
        if (!best || tower.troops < best.troops) best = tower;
      }
      if (best) return { from: pad.id, to: best.id };
    } else if (pad) {
      const from = strongestLinked(game, pad.id, 0);
      if (from) return { from: from.id, to: pad.id };
    }
  }

  const preferKind = kind === 'bridge' || kind === 'tunnel' ? kind : null;
  let best = null;
  for (const minTroops of [KID_MIN_TROOPS, 0]) {
    for (const target of game.towers) {
      if (target.owner !== NEUTRAL) continue;
      const source = strongestLinked(game, target.id, minTroops, preferKind);
      if (!source) continue;
      let key = target.troops <= 12 ? target.troops : 500 + target.troops;
      if (preferKind && linkedTo(game, source.id, target.id)?.kind === preferKind) key -= 1000;
      if (!best || key < best.key) best = { key, from: source.id, to: target.id };
    }
    if (best) break;
  }
  if (best) return { from: best.from, to: best.to };

  // No neutral left: attack the weakest enemy fort next to us (tutorial levels
  // normally never get here, but a hand must not point at nothing).
  for (const target of game.towers) {
    if (target.owner === PLAYER || target.owner === NEUTRAL) continue;
    const source = strongestLinked(game, target.id, 0, preferKind);
    if (!source) continue;
    let key = target.troops;
    if (preferKind && linkedTo(game, source.id, target.id)?.kind === preferKind) key -= 1000;
    if (!best || key < best.key) best = { key, from: source.id, to: target.id };
  }
  return best ? { from: best.from, to: best.to } : null;
}

function strongestLinked(game, targetId, minTroops, preferKind = null) {
  let best = null;
  let bestMatch = false;
  for (const link of game.links) {
    const otherId = link.a === targetId ? link.b : link.b === targetId ? link.a : null;
    if (otherId === null) continue;
    const other = towerById(game, otherId);
    if (!other || other.owner !== PLAYER || other.troops < minTroops) continue;
    const match = Boolean(preferKind && link.kind === preferKind);
    if (!best || (match && !bestMatch) || (match === bestMatch && other.troops > best.troops)) {
      best = other;
      bestMatch = match;
    }
  }
  return best;
}

/**
 * Show/hide state machine. Pure: feed it events and ticks, read `visible`.
 * - level start: arms the hand (if the tutorial kind still needs showing)
 * - FIRST_DELAY seconds without a stream → show
 * - player opens a stream → hide at once
 * - `idle` event with seconds ≥ RETURN_IDLE → show again
 * - SUCCESSES_NEEDED captures by the player (per tutorial key) → retire for the session
 * @param {{needed?: number, firstDelay?: number, returnIdle?: number}} [options]
 */
export function createGhostMachine(options = {}) {
  const needed = options.needed ?? SUCCESSES_NEEDED;
  const firstDelay = options.firstDelay ?? FIRST_DELAY;
  const returnIdle = options.returnIdle ?? RETURN_IDLE;
  const successes = Object.create(null);
  const machine = {
    key: null,
    armed: false,
    visible: false,
    wait: 0,
    paused: false,
    start(key) {
      machine.key = key;
      machine.visible = false;
      machine.wait = 0;
      machine.armed = Boolean(key) && (successes[key] || 0) < needed;
    },
    stop() { machine.key = null; machine.armed = false; machine.visible = false; },
    tick(dt) {
      if (!machine.armed || machine.visible || machine.paused) return machine.visible;
      if (machine.wait > 0) {
        machine.wait -= dt;
        if (machine.wait <= 0) machine.visible = true;
      }
      return machine.visible;
    },
    /** Level has begun: schedule the first appearance. */
    begin() { if (machine.armed) machine.wait = firstDelay; },
    streamOpened() { machine.visible = false; machine.wait = 0; },
    idle(seconds) { if (machine.armed && seconds >= returnIdle) machine.visible = true; },
    captured() {
      if (!machine.key) return;
      successes[machine.key] = (successes[machine.key] || 0) + 1;
      if (successes[machine.key] >= needed) { machine.armed = false; machine.visible = false; }
    },
    successesFor(key) { return successes[key] || 0; },
  };
  return machine;
}
