// The six bot players of the level runner against the old opponent or the trial one, with the rules of the live game.
// node children.mjs old|new [lo] [hi] [skill] [mode] [seeds] [key=value ...]
import { LEVELS } from '../../../src/levels/index.js';
import { createGame, step, on, summarizeForces } from '../../../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI, computeDirectorState, chapterRamp } from '../../../src/core/adaptive-ai.js';
import { getDifficulty, createPlayerModel } from '../../../src/core/player-model.js';
import { policy, PROFILES, profileSettings } from '../../../src/core/level-runner.js';
import { choosePlan, applyPlan } from './lookahead.mjs';

const args = process.argv.slice(2);
const opts = Object.fromEntries(args.filter((a) => a.includes('=')).map((r) => { const [k, v] = r.split('='); return [k, JSON.parse(v)]; }));
const [which = 'new', lo = 1, hi = 200, skill = 30, mode = 'auto', seeds = 1] = args.filter((a) => !a.includes('='));
const difficulty = getDifficulty(createPlayerModel({ skill: +skill }), mode);
const DT = 1 / 30;
// every=3: only each third island; wait=25: a child that looks around first; more=4: that many extra troops for the opponent at the start; near=3: troops in the neutral forts next to it; lag=true: one play-out a game step, as in the plan
const { every = 1, wait = 0, lag = false, more = 0, near = 6, ...brain } = opts;
// Slips and imagined quickness of the player follow the same skill as the thinking pace does.
const t = difficulty.skill / 100;
const ramped = { slip: Math.max(0, 0.6 - 0.65 * t), replyAfter: Math.round(7 - 4 * t), ...brain };

function trial(level, game, seed, count) {
  const born = new Map();
  on(game, 'stream', (e) => { if (e.action === 'opened') born.set(`${e.from}>${e.to}`, game.time); });
  const ramp = chapterRamp(level.chapter);
  const owners = [...new Set(game.towers.map((t) => t.owner).filter((o) => o.startsWith('enemy')))];
  const ai = { timer: 0, decisions: 0, clock: 0 };
  let rng = seed >>> 0 || 1;
  const random = () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; rng >>>= 0; return rng / 4294967296; };
  const pending = [];
  return () => {
    ai.clock += DT;
    while (pending.length && pending[0].at <= ai.clock) {
      const { owner, plan } = pending.shift();
      applyPlan(game, owner, { cut: plan.late ? plan.cut : [], open: plan.open.filter(([a]) => game.towerMap.get(a).owner === owner) });
    }
    const director = computeDirectorState(game, ai);
    ai.timer += DT / Math.max(0.25, level.aiCadence * 0.45 * difficulty.cadenceScale * director.cadenceMul * ramp.cadenceMul);
    if (ai.timer < 1) return;
    ai.timer = 0; ai.decisions++;
    for (const owner of owners) {
      if (!game.towers.some((t) => t.owner === owner)) continue;
      const t0 = performance.now();
      const { chain, playouts } = choosePlan(game, owner, { ...ramped, young: new Set([...born].filter(([, at]) => game.time - at < 5).map(([k]) => k)) }, random);
      count.thinks++; const ms = performance.now() - t0; count.ms += ms; count.worst = Math.max(count.worst, ms); count.playouts += playouts; count.maxPlayouts = Math.max(count.maxPlayouts, playouts);
      for (const plan of chain) {
        if (plan.delay) continue;
        const late = lag ? playouts / 60 : 0;
        const announced = game.towerMap.get(plan.target)?.owner === 'player' ? 1.5 : 0;
        if (late) { pending.push({ at: ai.clock + late + announced, owner, plan: { ...plan, late: true } }); pending.sort((a, b) => a.at - b.at); continue; }
        applyPlan(game, owner, { cut: plan.cut, open: [] });
        if (game.towerMap.get(plan.target)?.owner === 'player') pending.push({ at: ai.clock + 1.5, owner, plan });
        else applyPlan(game, owner, plan);
      }
    }
  };
}
const table = {};
const count = { thinks: 0, ms: 0, playouts: 0, maxPlayouts: 0, worst: 0 };
for (const level of LEVELS) {
  if (level.id < +lo || level.id > +hi || level.id % every) continue;
  for (let s = 0; s < +seeds; s++) for (const profile of PROFILES) {
    const seed = level.id * 1009 + s * 97;
    const beside = new Set(level.links.flatMap(([a, b]) => [[a, b], [b, a]]).filter(([a]) => level.towers.find((t) => t.id === a).owner.startsWith('enemy')).map(([, b]) => b));
    const game = createGame(!more && near === 6 ? level : { ...level, towers: level.towers.map((t) => ({ ...t, troops: t.owner.startsWith('enemy') ? t.troops + more : t.owner === 'neutral' && beside.has(t.id) ? Math.min(near, t.troops) : t.troops })) });
    const cfg = profileSettings(profile);
    let opp;
    if (which === 'old') { const ai = createAdaptiveAI({ seed }); opp = () => stepAdaptiveAI(game, ai, DT, difficulty); } else opp = trial(level, game, seed, count);
    const row = ((table[level.chapter] ??= {})[profile] ??= { n: 0, win: 0, lose: 0, slow: 0, time: 0, lost: 0, taken: 0, flips: 0, first: 0 });
    const opened = new Map(); let first = null;
    on(game, 'stream', (e) => { if (e.owner === 'player') return; const k = e.from + e.to; if (e.action === 'opened') { opened.set(k, game.time); first ??= game.time; } else if (game.time - (opened.get(k) ?? -99) < 4) row.flips++; });
    on(game, 'capture', (e) => { if (e.prev === 'player') row.lost++; if (e.prev === 'neutral' && e.by !== 'player') row.taken++; });
    let t = 0;
    while (game.phase === 'playing' && game.time < cfg.cap) { t += DT; if (t >= cfg.thinkEvery && game.time >= wait) { t = 0; policy(game, profile); } step(game, DT); opp(); }
    row.n++; row.time += game.time; row.first += first ?? game.time;
    if (game.phase === 'won') row.win++; else if (game.phase === 'lost') row.lose++; else row.slow++;
  }
}
console.log(`${args.join(' ')}   cell = won% (lost, stuck) seconds | forts the bot lost, neutrals the opponent took`);
for (const [ch, row] of Object.entries(table)) console.log(ch.padEnd(3) + PROFILES.map((p) => { const r = row[p]; return `${Math.round(100 * r.win / r.n)}% (${r.lose},${r.slow}) ${Math.round(r.time / r.n)}s|${(r.lost / r.n).toFixed(1)},${(r.taken / r.n).toFixed(1)}`.padEnd(25); }).join(''));
const all = Object.values(table).flatMap((r) => Object.values(r)); const sum = (k) => all.reduce((a, r) => a + r[k], 0);
console.log(`won ${(100 * sum('win') / sum('n')).toFixed(1)}%  line opened and stopped again within 4 s: ${(sum('flips') / sum('n')).toFixed(2)} a game  first move ${(sum('first') / sum('n')).toFixed(1)} s` + (count.thinks ? `  think ${(count.ms / count.thinks).toFixed(1)} ms (worst ${count.worst.toFixed(0)}), ${(count.playouts / count.thinks).toFixed(0)} play-outs, most ${count.maxPlayouts}` : ''));
