// SPDX-License-Identifier: MIT
// Measures the cost of one AI think on the biggest campaign islands.
// Run: node tools/ai-perf.mjs   (prints ms per think; iPad Air 2 is roughly 8-12x slower than a recent Mac)
import { LEVELS } from '../src/levels/index.js';
import { createGame, step, toggleStream, PLAYER } from '../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from '../src/core/adaptive-ai.js';
import { getDifficulty } from '../src/core/player-model.js';

const biggest = LEVELS.slice().sort((a, b) => b.towers.length - a.towers.length || a.id - b.id)[0];
const difficulty = getDifficulty({ skill: 90 }, 'auto');
function run(level, seconds) {
  const game = createGame(level);
  const ai = createAdaptiveAI({ seed: level.id });
  // Keep the board busy: the player opens a stream from every fort it owns every 5 s.
  let thinks = 0; let thinkMs = 0; let idleMs = 0; let idleCalls = 0;
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60 && game.phase === 'playing'; i++) {
    if (i % 300 === 0) {
      for (const t of game.towers) if (t.owner === PLAYER) {
        const l = game.links.find((x) => x.a === t.id || x.b === t.id);
        if (l) toggleStream(game, t.id, l.a === t.id ? l.b : l.a, PLAYER);
      }
    }
    step(game, dt);
    const before = ai.decisions;
    const t0 = performance.now();
    stepAdaptiveAI(game, ai, dt, difficulty);
    const ms = performance.now() - t0;
    if (ai.decisions !== before) { thinks += ai.decisions - before; thinkMs += ms; } else { idleMs += ms; idleCalls++; }
  }
  return { thinks, avg: thinkMs / Math.max(1, thinks), idleAvgUs: (idleMs / Math.max(1, idleCalls)) * 1000 };
}
for (const level of [biggest, LEVELS.find((l) => l.id === 200), LEVELS.find((l) => l.id === 100)]) {
  const r = run(level, 120);
  console.log(`L${level.id} ${level.towers.length} forts: ${r.thinks} thinks, ${r.avg.toFixed(3)} ms/think avg, idle frame ${r.idleAvgUs.toFixed(2)} us`);
}
