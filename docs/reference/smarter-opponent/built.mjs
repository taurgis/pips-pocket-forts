// The six bot players of the level runner against the opponent as it is in the game, at live parity
// (steps of 1/60 s, one play-out a step). See docs/research/smarter-opponent.md.
// node built.mjs old|new [lo] [hi] [skill] [every=3] [wait=25] [seeds=1] [json=true]
import { LEVELS } from '../../../src/levels/index.js';
import { createGame, step, on } from '../../../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from '../../../src/core/adaptive-ai.js';
import { stepLookaheadAI } from '../../../src/core/ai-lookahead.js';
import { getDifficulty, createPlayerModel } from '../../../src/core/player-model.js';
import { policy, PROFILES, profileSettings } from '../../../src/core/level-runner.js';

const args = process.argv.slice(2);
const opts = Object.fromEntries(args.filter((a) => a.includes('=')).map((r) => { const [k, v] = r.split('='); return [k, JSON.parse(v)]; }));
const [which = 'new', lo = 41, hi = 200, skill = 30] = args.filter((a) => !a.includes('='));
const { every = 1, wait = 0, seeds = 1, json = false } = opts;
const difficulty = getDifficulty(createPlayerModel({ skill: +skill }), 'auto');
const DT = 1 / 60;
const rows = [];
const cost = { steps: 0, ms: 0, worst: 0, turns: 0, turnSteps: 0, longest: 0 };

for (const level of LEVELS) {
  if (level.id < +lo || level.id > +hi || level.id % every) continue;
  for (let s = 0; s < seeds; s++) for (const profile of PROFILES) {
    const game = createGame(level);
    const ai = createAdaptiveAI({ seed: level.id * 1009 + s * 97 });
    const cfg = profileSettings(profile);
    const row = { id: level.id, chapter: level.chapter, profile, won: false, lost: false, time: 0, flips: 0 };
    const opened = new Map();
    on(game, 'stream', (e) => {
      if (e.owner === 'player') return;
      const key = e.from + e.to;
      if (e.action === 'opened') opened.set(key, game.time);
      else if (game.time - (opened.get(key) ?? -99) < 4) row.flips++;
    });
    let timer = 0;
    let turn = null;
    let turnSteps = 0;
    while (game.phase === 'playing' && game.time < cfg.cap) {
      timer += DT;
      if (timer >= cfg.thinkEvery && game.time >= wait) { timer = 0; policy(game, profile); }
      step(game, DT);
      if (which === 'old') { stepAdaptiveAI(game, ai, DT, difficulty); continue; }
      const t0 = performance.now();
      stepLookaheadAI(game, ai, DT, difficulty);
      const ms = performance.now() - t0;
      cost.steps++; cost.ms += ms; cost.worst = Math.max(cost.worst, ms);
      const now = ai.mind?.turn || null;
      if (now && now === turn) turnSteps++;
      else {
        if (turn) { cost.turns++; cost.turnSteps += turnSteps; cost.longest = Math.max(cost.longest, turnSteps); }
        turn = now; turnSteps = 1;
      }
    }
    row.won = game.phase === 'won';
    row.lost = game.phase === 'lost';
    row.time = game.time;
    rows.push(row);
  }
}
if (json) console.log(JSON.stringify({ rows, cost }));
else {
  const { summarize } = await import('./summarize.mjs');
  summarize(args.join(' '), rows, cost);
}
