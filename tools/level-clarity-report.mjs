// SPDX-License-Identifier: MIT
// Per-chapter readability metrics for the campaign (rules: docs/research/level-clarity.md).
// Usage: node tools/level-clarity-report.mjs [--root <dir containing src/>] [--json]
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { levelMetrics, clarityViolations } from '../tests/helpers/level-graph-metrics.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : process.argv[i + 1];
};
const root = resolve(arg('root') || '.');
const { LEVELS } = await import(pathToFileURL(`${root}/src/levels/index.js`).href);

const rows = [];
for (let chapter = 1; chapter <= 10; chapter++) {
  const levels = LEVELS.filter((l) => l.chapter === chapter);
  const ms = levels.map((l) => ({ l, m: levelMetrics(l), v: clarityViolations(l) }));
  const avg = (f) => ms.reduce((s, x) => s + f(x), 0) / ms.length;
  rows.push({
    chapter,
    forts: +avg((x) => x.m.forts).toFixed(1),
    ratio: +avg((x) => x.m.ratio).toFixed(2),
    maxDegree: Math.max(...ms.map((x) => x.m.maxDegree)),
    deg4plus: ms.filter((x) => x.m.maxDegree >= 4).length,
    deg5plus: ms.filter((x) => x.m.maxDegree >= 5).length,
    crossLevels: ms.filter((x) => x.m.crossings.length > 0).length,
    crossings: ms.reduce((s, x) => s + x.m.crossings.length, 0),
    maxDirect: Math.max(...ms.map((x) => x.m.directFirstMoves)),
    avgDirect: +avg((x) => x.m.directFirstMoves).toFixed(1),
    maxBalloonMoves: Math.max(...ms.map((x) => x.m.balloonFirstMoves)),
    violating: ms.filter((x) => x.v.length).length,
  });
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else {
  console.log('ch | forts | links/forts | maxDeg | lv deg>=4 | lv deg>=5 | lv w/ crossings (total) | max/avg direct | max balloon moves | lv violating');
  for (const r of rows) {
    console.log(`${String(r.chapter).padStart(2)} | ${r.forts} | ${r.ratio} | ${r.maxDegree} | ${r.deg4plus} | ${r.deg5plus} | ${r.crossLevels} (${r.crossings}) | ${r.maxDirect}/${r.avgDirect} | ${r.maxBalloonMoves} | ${r.violating}`);
  }
}
