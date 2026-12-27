// Old opponent against the trial one, on the real islands, each from both seats, with equal rules.
// node duel.mjs [lo] [hi] [key=value ...]
import { LEVELS } from '../../../src/levels/index.js';
import { createGame, step, toggleStream } from '../../../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from '../../../src/core/adaptive-ai.js';
import { getDifficulty, createPlayerModel } from '../../../src/core/player-model.js';
import { choosePlan, applyPlan } from './lookahead.mjs';

const [lo = 1, hi = 200, ...rest] = process.argv.slice(2);
const opts = Object.fromEntries(rest.map((r) => { const [k, v] = r.split('='); return [k, JSON.parse(v)]; }));
const swap = (o) => (o === 'player' ? 'enemy' : o === 'enemy' ? 'player' : o);
const skill = getDifficulty(createPlayerModel({}), 'tactician');

// The old one only knows how to be the enemy, so in the player's seat it looks at a mirrored board.
function mirrored(game) {
  const towers = game.towers.map((t) => ({ ...t, owner: swap(t.owner) }));
  return { ...game, towers, towerMap: new Map(towers.map((t) => [t.id, t])), listeners: {},
    groups: game.groups.map((g) => ({ ...g, owner: swap(g.owner) })), streams: game.streams.map((s) => ({ ...s, owner: swap(s.owner) })) };
}
function oldBrain(seat, level) {
  const ai = createAdaptiveAI({ seed: level.id * 1009, owner: 'enemy' });
  return (game, dt) => {
    if (seat === 'enemy') { stepAdaptiveAI(game, ai, dt, skill); return; }
    for (const a of stepAdaptiveAI(mirrored(game), ai, dt, skill)) toggleStream(game, a.from, a.to, 'player');
  };
}
function newBrain(seat, level) {
  const every = level.aiCadence * 0.45 * skill.cadenceScale;
  let timer = 0;
  return (game, dt) => {
    timer += dt;
    if (timer < every) return;
    timer = 0;
    const { chain } = choosePlan(game, seat, { ...opts, main: swap(seat) });
    for (const plan of chain) if (!plan.delay) applyPlan(game, seat, plan);
  };
}
function duel(level, a, b) { // a sits in the player's seat
  const game = createGame({ ...level, chapter: undefined });
  const one = a('player', level); const two = b('enemy', level);
  while (game.phase === 'playing' && game.time < 180) { step(game, 1 / 30); one(game, 1 / 30); two(game, 1 / 30); }
  return game.phase === 'won' ? 'a' : game.phase === 'lost' ? 'b' : '-';
}
const levels = LEVELS.filter((l) => l.id >= lo && l.id <= hi && new Set(l.towers.map((t) => t.owner).filter((o) => o.startsWith('enemy'))).size === 1);
const n = { levels: levels.length, newBoth: 0, oldBoth: 0, seatDecides: 0, draw: 0, newWins: 0, oldWins: 0 };
for (const level of levels) {
  const x = duel(level, newBrain, oldBrain); const y = duel(level, oldBrain, newBrain);
  n.newWins += (x === 'a') + (y === 'b'); n.oldWins += (x === 'b') + (y === 'a');
  if (x === 'a' && y === 'b') n.newBoth++; else if (x === 'b' && y === 'a') n.oldBoth++;
  else if (x === '-' || y === '-') n.draw++; else n.seatDecides++;
}
console.log(JSON.stringify(n));
