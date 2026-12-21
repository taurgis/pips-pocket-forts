// SPDX-License-Identifier: MIT
// Bot-oracle for the tactical stickers: which feats does each bot profile earn?
// Usage: node tools/sticker-rates.mjs [stride=7] [profiles=all] [--json]
import { LEVELS } from '../src/levels/index.js';
import { simulateLevel, PROFILES } from '../src/core/level-runner.js';
import { createStickerTracker, FEAT_IDS } from '../src/core/sticker-feats.js';

const stride = Number(process.argv[2]) || 7;
const profiles = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : PROFILES;
const rows = {};
for (const id of FEAT_IDS) rows[id] = { runs: 0, byProfile: {}, firstLevels: [] };
let runs = 0;
for (let i = 0; i < LEVELS.length; i += stride) {
  const level = LEVELS[i];
  for (const profile of profiles) {
    let tracker = null;
    simulateLevel(level, {
      profile,
      onGame: (game) => { tracker = createStickerTracker(game); },
      onStep: (game) => tracker.tick(game),
    });
    runs += 1;
    for (const id of tracker.earned) {
      rows[id].runs += 1;
      rows[id].byProfile[profile] = (rows[id].byProfile[profile] || 0) + 1;
      if (rows[id].firstLevels.length < 4) rows[id].firstLevels.push(level.id);
    }
  }
}
const earnedSomewhere = FEAT_IDS.filter((id) => rows[id].runs > 0);
console.log(`runs: ${runs} (levels every ${stride}th, profiles ${profiles.join(',')})`);
for (const id of FEAT_IDS) {
  const row = rows[id];
  console.log(`${id.padEnd(13)} ${String(row.runs).padStart(4)} ${(100 * row.runs / runs).toFixed(1).padStart(5)}%  ${JSON.stringify(row.byProfile)}  e.g. levels ${row.firstLevels.join(',')}`);
}
console.log(`earned by some bot: ${earnedSomewhere.length}/${FEAT_IDS.length}`);
console.log(`never: ${FEAT_IDS.filter((id) => rows[id].runs === 0).join(', ') || '-'}`);
