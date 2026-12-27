// The table and totals of built.mjs.
import { PROFILES } from '../../../src/core/level-runner.js';

export function summarize(title, rows, cost) {
  const pct = (list) => (100 * list.filter((r) => r.won).length / list.length);
  const mean = (list, key) => list.reduce((sum, r) => sum + r[key], 0) / list.length;
  console.log(`${title}\nchapter  won%  (lost, no end) seconds | per bot: ${PROFILES.join(' ')}`);
  for (const chapter of [...new Set(rows.map((r) => r.chapter))].sort((a, b) => a - b)) {
    const list = rows.filter((r) => r.chapter === chapter);
    const lost = list.filter((r) => r.lost).length;
    const open = list.filter((r) => !r.won && !r.lost).length;
    console.log(`${String(chapter).padEnd(9)}${pct(list).toFixed(0).padStart(3)}%  (${lost}, ${open}) ${mean(list, 'time').toFixed(0)}s | ${
      PROFILES.map((p) => `${pct(list.filter((r) => r.profile === p)).toFixed(0)}%`).join(' ')}`);
  }
  console.log(`won ${pct(rows).toFixed(1)}% of ${rows.length} games; line stopped again within 4 s: ${mean(rows, 'flips').toFixed(2)} a game; ${mean(rows, 'time').toFixed(0)} s a game`);
  if (cost.turns) {
    console.log(`opponent ${(cost.ms / cost.steps).toFixed(2)} ms a game step (worst ${cost.worst.toFixed(0)}); a colour's think lasts ${
      (cost.turnSteps / cost.turns / 60).toFixed(2)} s of game time, at most ${(cost.longest / 60).toFixed(1)} s`);
  }
}
