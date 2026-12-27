// Trial opponent that plays every plan out in its head with the real rules before it chooses.
// Not used by the game. See docs/research/smarter-opponent.md.
import { step, toggleStream, towerById, NEUTRAL, hasStream, canReach } from '../../../src/core/simulation.js';

export const DEFAULTS = Object.freeze({
  dt: 0.1,          // step of the look-ahead (the game itself uses 1/60)
  horizon: 20,      // seconds played out
  fortValue: 35,    // a fort is worth about 70 s of its own growth
  sibling: 0.5,     // how much forts of another computer colour count against us
  delays: [0, 5],   // start a plan now, or save up first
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
});

const other = (link, id) => (link.a === id ? link.b : link.b === id ? link.a : null);

function neighbours(game, id) {
  const out = [];
  for (const link of game.links) {
    const next = other(link, id);
    if (next !== null) out.push(towerById(game, next));
  }
  return out;
}

export function cloneGame(game) {
  const towers = game.towers.map((t) => ({ ...t }));
  return {
    level: game.level, rules: game.rules, towers, towerMap: new Map(towers.map((t) => [t.id, t])),
    links: game.links, groups: game.groups.map((g) => ({ ...g })), streams: game.streams.map((s) => ({ ...s })),
    time: 0, phase: 'playing', comebackActive: game.comebackActive, listeners: {},
  };
}

/** Everything a colour could sensibly do now: { cut: [[from,to]], open: [[from,to]], delay, kind, target }. */
export function plansFor(game, owner, cfg) {
  const mine = game.towers.filter((t) => t.owner === owner);
  const lines = game.streams.filter((s) => s.owner === owner);
  const plans = [{ kind: 'carry-on', cut: [], open: [], delay: 0 }];
  if (lines.length) plans.push({ kind: 'stop-all', cut: lines.map((s) => [s.from, s.to]), open: [], delay: 0 });
  if (lines.length > 1) for (const s of lines) plans.push({ kind: 'stop', cut: [[s.from, s.to]], open: [], delay: 0 });
  for (const target of game.towers) {
    const sources = mine.filter((s) => s.id !== target.id && s.troops >= 2 && canReach(game, s.id, target.id)
      && !hasStream(game, s.id, target.id) && !(target.owner === owner && hasStream(game, target.id, s.id)));
    if (!sources.length) continue;
    sources.sort((a, b) => b.troops - a.troops || (a.id < b.id ? -1 : 1));
    for (let n = 1; n <= Math.min(3, sources.length); n++) {
      const picks = sources.slice(0, n);
      const open = picks.map((s) => [s.id, target.id]);
      // A fort does one thing at a time: its other lines stop.
      const cut = lines.filter((l) => picks.some((s) => s.id === l.from) || (l.from === target.id && target.owner === owner))
        .map((l) => [l.from, l.to]);
      for (const delay of cfg.delays) {
        if (delay && target.owner === owner) continue;
        plans.push({ kind: target.owner === owner ? 'help' : 'attack', target: target.id, cut, open, delay });
      }
    }
  }
  return plans;
}

export function applyPlan(game, owner, plan) {
  for (const [a, b] of plan.cut) if (hasStream(game, a, b)) toggleStream(game, a, b, owner);
  for (const [a, b] of plan.open) if (!hasStream(game, a, b)) toggleStream(game, a, b, owner);
}

// The player in our head: strikes a weaker neighbour of `owner` with every fort that is doing nothing.
function strikeBack(game, owner) {
  for (const t of game.towers) {
    if (t.owner === owner || t.owner === NEUTRAL || t.troops < 5) continue;
    if (game.streams.some((s) => s.from === t.id)) continue;
    let weakest = null;
    for (const n of neighbours(game, t.id)) {
      if (n.owner === owner && n.troops + 2 < t.troops && (!weakest || n.troops < weakest.troops)) weakest = n;
    }
    if (weakest) toggleStream(game, t.id, weakest.id, t.owner);
  }
}

// Our own habits between two thinks: a fort in danger stops sending its troops away, and a
// fort that has been taken gets no more troops unless it is under attack.
function tidy(game, owner) {
  for (const t of game.towers) {
    if (t.owner !== owner) continue;
    let coming = 0;
    for (const g of game.groups) if (g.to === t.id && g.owner !== owner) coming += g.count;
    if (coming && t.troops < coming + 6) {
      for (const s of game.streams.slice()) if (s.from === t.id && s.owner === owner) toggleStream(game, s.from, s.to, owner);
    }
  }
  for (const s of game.streams.slice()) {
    if (s.owner !== owner) continue;
    const to = towerById(game, s.to);
    if (to.owner !== owner) continue;
    if (!game.groups.some((g) => g.to === to.id && g.owner !== owner)) toggleStream(game, s.from, s.to, owner);
  }
}

export function evaluate(game, owner, cfg) {
  let score = 0;
  let mine = 0;
  let theirs = 0;
  const weight = (o) => (o === owner ? 1 : o === cfg.main ? -1 : -cfg.sibling);
  for (const t of game.towers) {
    if (t.owner === NEUTRAL) continue;
    if (t.owner === owner) mine++;
    else if (t.owner === cfg.main) theirs++;
    score += weight(t.owner) * (cfg.fortValue + t.troops);
  }
  for (const g of game.groups) score += weight(g.owner) * g.count;
  if (!mine) score -= cfg.end;
  if (!theirs) score += cfg.end;
  return score;
}

export function playOut(game, owner, chain, cfg, reply) {
  const g = cloneGame(game);
  const steps = Math.round(cfg.horizon / cfg.dt);
  const second = Math.round(1 / cfg.dt);
  let half = 0;
  let end = steps;
  for (let i = 0; i < steps; i++) {
    for (const plan of chain) if (Math.round(plan.delay / cfg.dt) === i) applyPlan(g, owner, plan);
    step(g, cfg.dt);
    if (i % second === second - 1) {
      if (i > second) tidy(g, owner);
      if (reply && i >= cfg.replyAfter * second && i % (2 * second) === second - 1) strikeBack(g, owner);
    }
    if (i === steps >> 1) half = evaluate(g, owner, cfg);
    if (g.phase !== 'playing') { end = i; break; }
  }
  const last = evaluate(g, owner, cfg);
  if (end < steps) return last + Math.sign(last) * (steps - end) * cfg.dt; // sooner is better
  return last * 0.7 + half * 0.3;
}

/** Does this plan send troops up a road along which this very target is attacking us? */
function meets(game, owner, plan) {
  return plan.kind === 'attack' && !plan.delay && plan.open.some(([from, to]) => game.streams.some((s) => s.from === to && s.to === from && s.owner !== owner));
}

export function choosePlan(game, owner, options = {}, random = () => 0.5) {
  const cfg = { ...DEFAULTS, main: 'player', ...options };
  const plans = plansFor(game, owner, cfg);
  const aimed = (x) => x.owner === cfg.main && towerById(game, x.to).owner === owner;
  if (!game.streams.some(aimed) && !game.groups.some(aimed)) cfg.reply = Math.min(cfg.reply, cfg.quiet);
  const value = (chain) => {
    const calm = playOut(game, owner, chain, cfg, false);
    return cfg.reply ? (1 - cfg.reply) * calm + cfg.reply * playOut(game, owner, chain, cfg, true) : calm;
  };
  let playouts = 0;
  const chain = [];
  let best = -Infinity;
  for (let pass = 0; pass < cfg.passes; pass++) {
    const busy = new Set(chain.flatMap((p) => p.open.map((o) => o[0])));
    const scored = [];
    for (const plan of plans) {
      if (pass && (!plan.open.length || plan.target === chain[0].target || plan.open.some((o) => busy.has(o[0]) || o[0] === chain[0].target))) continue;
      playouts += cfg.reply ? 2 : 1;
      const score = value([...chain, plan]) - (plan.kind === 'carry-on' ? 0 : cfg.stay) + (meets(game, owner, plan) ? cfg.meet : 0)
        - (cfg.young ? plan.cut.filter(([a, b]) => cfg.young.has(`${a}>${b}`)).length * cfg.dither : 0);
      scored.push({ plan, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (!scored.length || (pass && scored[0].score <= best + cfg.stay)) break;
    // A believable mistake: another plan that also looked good, never a senseless one.
    let pick = scored[0];
    if (cfg.slip > 0 && random() < cfg.slip) {
      const good = scored.filter((s) => s.score > scored[0].score - 25 && s.plan.target !== scored[0].plan.target);
      if (good.length) pick = good[0];
    }
    chain.push(pick.plan);
    best = pick.score;
    if (!pick.plan.open.length) break;
  }
  return { chain, score: best, playouts, plans: plans.length };
}
