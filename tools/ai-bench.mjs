// SPDX-License-Identifier: MIT
// Per-chapter oracle benchmark: win rate, mean duration and mean towers lost per bot profile.
// Run: node tools/ai-bench.mjs [--seeds 3] [--skill 30] [--ai-mode auto] [--levels 1-200] [--json]
// Uses the same live-parity recipe as tools/verify-levels.mjs (dt=1/60, seed=id*1009+battles*97).
import { LEVELS } from '../src/levels/index.js';
import { simulateLevel, PROFILES } from '../src/core/level-runner.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const seeds = Number(arg('seeds', 3));
const skill = Number(arg('skill', 30));
const aiMode = arg('ai-mode', 'auto');
const [lo, hi] = String(arg('levels', '1-200')).split('-').map(Number);
const json = process.argv.includes('--json');

const rows = new Map();
for (const level of LEVELS) {
  if (level.id < lo || level.id > (hi || lo)) continue;
  for (let b = 0; b < seeds; b++) {
    for (const profile of PROFILES) {
      const r = simulateLevel(level, { profile, seed: level.id * 1009 + b * 97, skill, aiMode });
      const key = `${level.chapter}|${profile}`;
      const row = rows.get(key) || { n: 0, wins: 0, winTime: 0, lost: 0, timeouts: 0, loses: 0 };
      row.n++;
      if (r.won) { row.wins++; row.winTime += r.time; }
      else if (r.outcome === 'timeout') row.timeouts++;
      else row.loses++;
      row.lost += r.lostTowers;
      rows.set(key, row);
    }
  }
}
const chapters = [...new Set(LEVELS.map((l) => l.chapter))].sort((a, b) => a - b);
const out = {};
for (const ch of chapters) {
  out[ch] = {};
  for (const p of PROFILES) {
    const row = rows.get(`${ch}|${p}`);
    if (!row) continue;
    out[ch][p] = {
      win: Math.round((row.wins / row.n) * 100),
      dur: row.wins ? Math.round(row.winTime / row.wins) : null,
      lost: Math.round((row.lost / row.n) * 10) / 10,
      to: row.timeouts,
      L: row.loses,
    };
  }
}
if (json) console.log(JSON.stringify(out));
else {
  console.log(`seeds=${seeds} skill=${skill} aiMode=${aiMode}   cell = win% / mean win secs / mean towers lost (timeouts t, losses L)`);
  console.log(['ch', ...PROFILES].map((s) => s.padEnd(22)).join(''));
  for (const ch of chapters) {
    console.log([String(ch).padEnd(22), ...PROFILES.map((p) => {
      const c = out[ch][p];
      return c ? `${c.win}%/${c.dur ?? '-'}s/${c.lost} t${c.to}L${c.L}`.padEnd(22) : ''.padEnd(22);
    })].join(''));
  }
}
