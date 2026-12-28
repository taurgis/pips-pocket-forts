/**
 * @file Choosing a plan for the look-ahead opponent: list what it could sensibly do, play each
 * one out (`ai-playout.js`) and keep the best. See docs/research/smarter-opponent.md.
 */
import { towerById, hasStream, canReach, PLAYER } from './simulation.js';
import { playOut } from './ai-playout.js';

export const DEFAULTS = Object.freeze({
  // Step of the look-ahead (the game itself uses 1/60). A hair over 0.2: five steps of exactly 0.2
  // leave a 1 s stream timer a hair above zero, and lines in the head would run 20% slow.
  dt: 0.2000001,
  horizon: 20,      // seconds played out
  fortValue: 35,    // a fort is worth about 70 s of its own growth
  sibling: 0.5,     // how much forts of another computer colour count against us
  delays: Object.freeze([0, 5]), // start a plan now, or save up first
  passes: 2,        // after the best plan, look for one that goes with it
  stay: 1.5,        // a new plan must be this much better than carrying on
  reply: 0.5,       // how much the play-out against a player who strikes back counts
  quiet: 0.05,      // the same, as long as no troops of the player are on their way to us
  young: null,      // lines opened a moment ago ('from>to'); stopping one costs `dither`
  dither: 6,
  replyAfter: 3,    // seconds before the player in our head strikes back (a child is not that quick)
  end: 200,         // what being out of the game, or having won, is worth
  meet: 3,          // bonus for sending troops towards an attack: as good as waiting, but a child sees it
  slip: 0,          // 0 = always the best plan; higher = sometimes a good but lesser one
  close: 25,        // a slip only takes a plan that scores within this much of the best
});

/** Everything a colour could sensibly do now: `{ kind, target?, cut: [[from, to]], open: [[from, to]], delay }`. */
export function plansFor(game, owner, cfg) {
  const mine = game.towers.filter((tower) => tower.owner === owner);
  const lines = game.streams.filter((stream) => stream.owner === owner);
  const plans = [{ kind: 'carry-on', cut: [], open: [], delay: 0 }];
  if (lines.length) plans.push({ kind: 'stop-all', cut: lines.map((s) => [s.from, s.to]), open: [], delay: 0 });
  if (lines.length > 1) for (const s of lines) plans.push({ kind: 'stop', cut: [[s.from, s.to]], open: [], delay: 0 });
  for (const target of game.towers) {
    if (cfg.spare && target.owner === PLAYER) continue; // a calm start: next-door.js
    const own = target.owner === owner;
    const sources = mine.filter((s) => s.id !== target.id && s.troops >= 2 && canReach(game, s.id, target.id)
      && !hasStream(game, s.id, target.id) && !(own && hasStream(game, target.id, s.id)));
    if (!sources.length) continue;
    sources.sort((a, b) => b.troops - a.troops || (a.id < b.id ? -1 : 1));
    for (let n = 1; n <= Math.min(3, sources.length); n++) {
      const picks = sources.slice(0, n);
      const open = picks.map((s) => [s.id, target.id]);
      // A fort does one thing at a time: its other lines stop.
      const cut = lines.filter((l) => picks.some((s) => s.id === l.from) || (own && l.from === target.id))
        .map((l) => [l.from, l.to]);
      for (const delay of cfg.delays) {
        if (delay && own) continue;
        plans.push({ kind: own ? 'help' : 'attack', target: target.id, cut, open, delay });
      }
    }
  }
  return plans;
}

/** Does this plan send troops up a road along which this very target is attacking us? */
function meets(game, owner, plan) {
  return plan.kind === 'attack' && !plan.delay && plan.open.some(([from, to]) => (
    game.streams.some((s) => s.from === to && s.to === from && s.owner !== owner)
  ));
}

/**
 * Think about `board` for one colour. A generator that pauses after every play-out, so the game
 * can spread a think over its steps; `board` must not change until it is done.
 * Returns `{ chain, score }`: the plans to carry out (a delayed one means "wait").
 */
export function* think(board, scratch, owner, options = {}, random = () => 0.5) {
  const cfg = { ...DEFAULTS, ...options };
  const plans = plansFor(board, owner, cfg);
  // Stay home when the player is on the way, expand while the player is quiet.
  const aimed = (x) => x.owner === PLAYER && towerById(board, x.to).owner === owner;
  if (!board.streams.some(aimed) && !board.groups.some(aimed)) cfg.reply = Math.min(cfg.reply, cfg.quiet);
  const chain = [];
  let best = -Infinity;
  for (let pass = 0; pass < cfg.passes; pass++) {
    const busy = new Set(chain.flatMap((p) => p.open.map((o) => o[0])));
    const scored = [];
    for (const plan of plans) {
      // The second plan must add lines, elsewhere, from forts that are still free.
      if (pass && (!plan.open.length || plan.target === chain[0].target
        || plan.open.some((o) => busy.has(o[0]) || o[0] === chain[0].target))) continue;
      const moves = [...chain, plan];
      let value = playOut(board, scratch, owner, moves, cfg, false);
      yield;
      if (cfg.reply) {
        value = (1 - cfg.reply) * value + cfg.reply * playOut(board, scratch, owner, moves, cfg, true);
        yield;
      }
      const dithers = cfg.young ? plan.cut.filter(([a, b]) => cfg.young.has(`${a}>${b}`)).length : 0;
      const score = value - (plan.kind === 'carry-on' ? 0 : cfg.stay)
        + (meets(board, owner, plan) ? cfg.meet : 0) - dithers * cfg.dither;
      scored.push({ plan, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (!scored.length || (pass && scored[0].score <= best + cfg.stay)) break;
    // A believable mistake: another plan that also looked good, never a senseless one.
    let pick = scored[0];
    if (cfg.slip > 0 && random() < cfg.slip) {
      const good = scored.filter((s) => s.score > scored[0].score - cfg.close && s.plan.target !== scored[0].plan.target);
      if (good.length) pick = good[0];
    }
    chain.push(pick.plan);
    best = pick.score;
    if (!pick.plan.open.length) break;
  }
  return { chain, score: best };
}

/** `think` in one go, for tests and tools. */
export function choosePlan(board, scratch, owner, options, random) {
  const run = think(board, scratch, owner, options, random);
  let result = run.next();
  while (!result.done) result = run.next();
  return result.value;
}
