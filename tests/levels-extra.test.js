// Tests for the generated extra campaign (src/levels/generated-levels.js, levels 41–120).
//
// Structural tests independently check graph geometry, metadata, determinism and
// data-only generation. Gameplay evidence comes ONLY from the shared runner:
// simulateLevel(..., { dt: 1/60, skill: 30, aiMode: 'auto' }) with the live seed
// formula and profile-default caps/think intervals. There is deliberately no
// custom rush policy, alternate dt, direct troop/owner mutation or any-one-win
// early break in this file.
//
// The scripts named kid/casual are deterministic proxies, not validated children
// or measures of fun. Human playtests are still required for those claims.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTRA_LEVELS, generateExtraLevels, DEFAULT_SEED, EXTRA_FAMILIES, EXTRA_AI_STYLES,
} from '../src/levels/generated-levels.js';
import { simulateLevel, PROFILES, PROFILE_SETTINGS } from '../src/core/level-runner.js';
import { PLAYER, NEUTRAL, isEnemy } from '../src/core/simulation.js';
import { en } from '../src/ui/locales/en.js';

const BOUND_LO = 0.06;
const BOUND_HI = 0.94;
const MIN_SPACING = 0.18;
const MIN_LINK_SPACING = 0.24; // generator target, stronger than the campaign minimum
const MIN_CLEARANCE = 0.12; // generator target, stronger than the campaign 0.08
const SECOND_SEED = 12345;
const ADDITIONAL_HOLDOUT_SEED = 99;
const SINGLE_ENEMY_IDS = new Set([101, 105, 107, 109, 110, 111, 112, 114, 116, 117, 118, 119]);
const DT = 1 / 60;
const SKILL = 30;
const AI_MODE = 'auto';
const STALEMATE_IDLE = 60;
const DEVELOPMENT_SEEDS = 3;

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Independent validator: this does not call the generator's own validateLayout.
function checkGraph(level) {
  const ids = new Set();
  assert.ok(level.towers.length <= 10, `level ${level.id}: too many towers`);
  for (const tower of level.towers) {
    assert.ok(!ids.has(tower.id), `level ${level.id}: duplicate tower id ${tower.id}`);
    ids.add(tower.id);
    assert.ok(tower.x >= BOUND_LO - 1e-9 && tower.x <= BOUND_HI + 1e-9
      && tower.y >= BOUND_LO - 1e-9 && tower.y <= BOUND_HI + 1e-9,
    `level ${level.id}: tower ${tower.id} out of bounds`);
    assert.ok(Number.isInteger(tower.troops) && tower.troops >= 0,
      `level ${level.id}: bad troops on ${tower.id}`);
  }
  for (let i = 0; i < level.towers.length; i++) {
    for (let j = i + 1; j < level.towers.length; j++) {
      const a = level.towers[i];
      const b = level.towers[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= MIN_SPACING - 1e-9,
        `level ${level.id}: towers ${a.id}/${b.id} exceed spacing minimum`);
    }
  }
  const byId = new Map(level.towers.map((tower) => [tower.id, tower]));
  const adjacency = new Map(level.towers.map((tower) => [tower.id, []]));
  const seen = new Set();
  for (const [a, b] of level.links) {
    assert.notEqual(a, b, `level ${level.id}: self link ${a}`);
    assert.ok(ids.has(a) && ids.has(b), `level ${level.id}: dangling link ${a}-${b}`);
    const key = [a, b].sort().join('|');
    assert.ok(!seen.has(key), `level ${level.id}: duplicate link ${key}`);
    seen.add(key);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
    assert.ok(Math.hypot(byId.get(a).x - byId.get(b).x, byId.get(a).y - byId.get(b).y)
      >= MIN_LINK_SPACING - 1e-9, `level ${level.id}: short linked pair ${a}-${b}`);
  }
  const visited = new Set([level.towers[0].id]);
  const stack = [level.towers[0].id];
  while (stack.length) {
    const current = stack.pop();
    for (const next of adjacency.get(current)) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  assert.equal(visited.size, level.towers.length, `level ${level.id}: graph not connected`);
  for (const [a, b] of level.links) {
    const na = byId.get(a);
    const nb = byId.get(b);
    for (const tower of level.towers) {
      if (tower.id === a || tower.id === b) continue;
      assert.ok(segDist(tower.x, tower.y, na.x, na.y, nb.x, nb.y) >= MIN_CLEARANCE - 1e-9,
        `level ${level.id}: link ${a}-${b} passes too close to ${tower.id}`);
    }
  }
  assert.ok(level.towers.some((tower) => tower.owner === PLAYER), `level ${level.id}: no player`);
  assert.ok(level.towers.some((tower) => isEnemy(tower.owner)), `level ${level.id}: no enemy`);
}

const playerTowersOf = (level) => level.towers.filter((tower) => tower.owner === PLAYER);
const enemyColorsOf = (level) => new Set(level.towers.filter((tower) => isEnemy(tower.owner)).map((tower) => tower.owner));
const hasSecondStart = (level) => playerTowersOf(level).length > 1;

// ---------------------------------------------------------------------------
// Structure and metadata.
// ---------------------------------------------------------------------------
test('extra campaign contains 80 levels with ids 41..120', () => {
  assert.equal(EXTRA_LEVELS.length, 80);
  assert.deepEqual(EXTRA_LEVELS.map((level) => level.id), Array.from({ length: 80 }, (_, i) => 41 + i));
});

test('every shipped and holdout layout passes independent graph and visibility-clearance checks', () => {
  for (const level of EXTRA_LEVELS) checkGraph(level);
  for (const seed of [SECOND_SEED, ADDITIONAL_HOLDOUT_SEED]) {
    for (const level of generateExtraLevels(seed)) checkGraph(level);
  }
});

test('metadata: chapters 3-6 hold 20 levels with unique variants and all families', () => {
  for (let chapter = 3; chapter <= 6; chapter++) {
    const levels = EXTRA_LEVELS.filter((level) => level.chapter === chapter);
    assert.equal(levels.length, 20);
    assert.deepEqual(levels.map((level) => level.variant), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.equal(new Set(levels.map((level) => level.family)).size, EXTRA_FAMILIES.length);
    for (const level of levels) {
      assert.ok(level.id >= 41 + (chapter - 3) * 20 && level.id < 41 + (chapter - 2) * 20);
      assert.ok(EXTRA_FAMILIES.includes(level.family));
      assert.ok(EXTRA_AI_STYLES.includes(level.aiStyle));
    }
  }
  for (const style of EXTRA_AI_STYLES) {
    assert.ok(EXTRA_LEVELS.some((level) => level.aiStyle === style), `missing aiStyle ${style}`);
  }
});

test('names are unique English fallbacks and remain consistent with locale data', () => {
  const names = EXTRA_LEVELS.map((level) => level.name);
  assert.equal(new Set(names).size, names.length);
  for (const level of EXTRA_LEVELS) {
    assert.ok(typeof level.name === 'string' && level.name.length > 0);
    assert.equal(level.name, en.levels[level.id], `locale fallback changed for level ${level.id}`);
  }
});

test('troop budgets stay bounded and later difficulty does not use troop spikes', () => {
  for (const level of EXTRA_LEVELS) {
    const players = playerTowersOf(level).map((tower) => tower.troops).sort((a, b) => b - a);
    assert.ok(players.length >= 1);
    assert.ok(players[0] >= 18 && players[0] <= 90, `level ${level.id}: primary player budget`);
    for (const troops of players.slice(1)) assert.ok(troops >= 10 && troops <= 30);
    const enemies = level.towers.filter((tower) => isEnemy(tower.owner)).map((tower) => tower.troops);
    assert.ok(enemies.length >= 1);
    assert.ok(Math.max(...enemies) - Math.min(...enemies) <= 4, `level ${level.id}: enemy troop spike`);
    for (const tower of level.towers) {
      if (tower.owner === NEUTRAL) assert.ok(tower.troops >= 3 && tower.troops <= 8);
      if (isEnemy(tower.owner)) assert.ok(tower.troops >= 8 && tower.troops <= 30);
    }
    if (level.aiStyle === 'expansion') {
      for (const tower of level.towers) {
        if (isEnemy(tower.owner)) assert.ok(tower.troops <= 18);
        if (tower.owner === NEUTRAL) assert.ok(tower.troops <= 5);
      }
    }
    // The base-plan chapter-5 second-start defense exception uses the base
    // backbone; the later route pass adds starts without changing troop budgets.
    // Other defense maps retain their modest +2 modifier.
    if (level.aiStyle === 'defense' && !(level.chapter === 5 && hasSecondStart(level))) {
      for (const tower of level.towers) if (isEnemy(tower.owner)) assert.ok(tower.troops >= 10);
    }
  }
});

test('aiCadence stays inside 4..10 with explicit nonincreasing chapter bands', () => {
  const expected = { 3: 9, 4: 8, 5: 7, 6: 6 };
  for (const level of EXTRA_LEVELS) {
    assert.ok(Number.isInteger(level.aiCadence));
    assert.ok(level.aiCadence >= 4 && level.aiCadence <= 10);
    assert.equal(level.aiCadence, expected[level.chapter], `level ${level.id}: cadence band`);
  }
  const average = (chapter) => {
    const levels = EXTRA_LEVELS.filter((level) => level.chapter === chapter);
    return levels.reduce((sum, level) => sum + level.aiCadence, 0) / levels.length;
  };
  assert.ok(average(3) >= average(4) && average(4) >= average(5) && average(5) >= average(6));
  assert.ok(average(3) > average(6), 'chapter 3 must be gentler than chapter 6');
});

test('multi-enemy layouts have second routes and the single-enemy robustness class is explicit', () => {
  for (const level of EXTRA_LEVELS) {
    const enemies = level.towers.filter((tower) => /^e\d+$/.test(tower.id));
    const players = playerTowersOf(level);
    if (SINGLE_ENEMY_IDS.has(level.id)) {
      assert.equal(enemies.length, 1, `level ${level.id}: robustness class must have one enemy`);
      assert.equal(enemyColorsOf(level).size, 1, `level ${level.id}: robustness class color count`);
      continue;
    }
    if (enemies.length > 1) {
      assert.equal(players.length, 2, `level ${level.id}: multi-enemy layout needs two starts`);
      assert.ok(level.towers.some((tower) => tower.id === 'q'), `level ${level.id}: missing route start`);
      // Level-clarity pass: q keeps at least one direct front and a road path to every
      // enemy, but no longer a spoke to each (fan-outs crossed and overloaded choices).
      const direct = enemies.filter((enemy) => level.links.some(([a, b]) => (a === 'q' && b === enemy.id) || (a === enemy.id && b === 'q')));
      assert.ok(direct.length >= 1, `level ${level.id}: q needs a direct enemy front`);
      const reach = new Set(['q']);
      for (let grow = true; grow;) {
        grow = false;
        for (const [a, b] of level.links) {
          if (reach.has(a) !== reach.has(b)) { reach.add(a); reach.add(b); grow = true; }
        }
      }
      for (const enemy of enemies) assert.ok(reach.has(enemy.id), `level ${level.id}: no road path q-${enemy.id}`);
    } else if (level.chapter <= 4) {
      assert.equal(players.length, 1, `level ${level.id}: early single-enemy layout must retain one start`);
    }
  }
  for (const chapter of [5, 6]) {
    const levels = EXTRA_LEVELS.filter((level) => level.chapter === chapter);
    assert.ok(levels.some((level) => enemyColorsOf(level).size >= 2), `chapter ${chapter}: no multi-color variation`);
    assert.ok(levels.some(hasSecondStart), `chapter ${chapter}: no second-start variation`);
  }
  assert.equal(EXTRA_LEVELS.filter((level) => SINGLE_ENEMY_IDS.has(level.id)).length, 12);
  assert.ok(EXTRA_LEVELS.some((level) => enemyColorsOf(level).size >= 3));
});

test('generation is deterministic, data-only and seed-sensitive', () => {
  const a = generateExtraLevels(DEFAULT_SEED);
  const b = generateExtraLevels(DEFAULT_SEED);
  assert.deepEqual(a, b);
  assert.notEqual(a, b, 'each call must return fresh objects');
  assert.deepEqual(a, EXTRA_LEVELS);
  assert.notDeepEqual(a, generateExtraLevels(SECOND_SEED));
  assert.deepEqual(JSON.parse(JSON.stringify(EXTRA_LEVELS)), EXTRA_LEVELS);
  for (const level of EXTRA_LEVELS) {
    assert.equal(typeof level.id, 'number');
    assert.equal(typeof level.name, 'string');
    assert.equal(typeof level.aiCadence, 'number');
    assert.equal(typeof level.chapter, 'number');
    assert.equal(typeof level.family, 'string');
    assert.equal(typeof level.variant, 'number');
    assert.equal(typeof level.aiStyle, 'string');
    assert.ok(Array.isArray(level.towers) && Array.isArray(level.links));
  }
});

// ---------------------------------------------------------------------------
// Shared-runner gameplay evidence. No policy or game-state writer lives here.
// ---------------------------------------------------------------------------
export function simulateExtraCampaign(levels = EXTRA_LEVELS, { seeds = DEVELOPMENT_SEEDS } = {}) {
  const rows = [];
  for (const level of levels) {
    for (let battles = 0; battles < seeds; battles++) {
      const seed = level.id * 1009 + battles * 97;
      const cells = PROFILES.map((profile) => simulateLevel(level, {
        profile,
        seed,
        dt: DT,
        skill: SKILL,
        aiMode: AI_MODE,
        stalemateIdle: STALEMATE_IDLE,
      }));
      rows.push({ level, seed, cells });
    }
  }
  return rows;
}

function outcomeInfo(row) {
  const winners = row.cells.filter((cell) => cell.won).map((cell) => cell.profile);
  return {
    winners,
    nonRush: winners.filter((profile) => profile !== 'rush'),
    slow: winners.filter((profile) => profile === 'kid' || profile === 'casual'),
  };
}

function assertLiveParityCell(cell, seed) {
  assert.equal(cell.seed, seed);
  assert.equal(cell.dt, DT);
  assert.equal(cell.skill, SKILL);
  assert.equal(cell.aiMode, AI_MODE);
  assert.equal(cell.cap, PROFILE_SETTINGS[cell.profile].cap);
  assert.equal(cell.thinkEvery, PROFILE_SETTINGS[cell.profile].thinkEvery);
  assert.equal(cell.stalemateIdle, STALEMATE_IDLE);
}

// Campaign fairness gates (smarter-AI rebalance). The computer is now a real opponent, so a
// weak scripted profile may lose or stall on the harder islands. What must hold:
//  - winnable: every level-seed group has >= 2 winning profiles, both non-rush;
//  - the strong profiles clear almost everything, the slow proxies most of it;
//  - the computer is NOT a pushover: it wins or stalls a few cells and careful play takes time.
function assertCampaignGates(rows, label) {
  let cells = 0;
  let wins = 0;
  let notWon = 0;
  let noSlowRoute = 0;
  const byProfile = Object.fromEntries(PROFILES.map((profile) => [profile, { n: 0, wins: 0 }]));
  let carefulTime = 0;
  let carefulWins = 0;
  for (const row of rows) {
    const { winners, nonRush, slow } = outcomeInfo(row);
    const tag = `${label} L${row.level.id} seed=${row.seed} winners=${winners.join(',') || 'none'}`;
    assert.ok(winners.length >= 2, `${tag}: fewer than two winning profiles`);
    assert.ok(nonRush.length >= 2, `${tag}: fewer than two non-rush winners`);
    assert.ok(!(winners.length === 1 && winners[0] === 'rush'), `${tag}: rush-only pass`);
    if (!slow.length) noSlowRoute++;
    for (const cell of row.cells) {
      assertLiveParityCell(cell, row.seed);
      cells++;
      byProfile[cell.profile].n++;
      if (cell.won) {
        wins++;
        byProfile[cell.profile].wins++;
        if (cell.profile === 'careful') { carefulTime += cell.time; carefulWins++; }
      } else {
        notWon++;
      }
    }
  }
  assert.ok(wins / cells >= 0.9, `${label}: overall win rate ${(wins / cells).toFixed(3)} below 0.90`);
  for (const [profile, tally] of Object.entries(byProfile)) {
    assert.ok(tally.wins / tally.n >= 0.85, `${label}: ${profile} win rate ${(tally.wins / tally.n).toFixed(3)} below 0.85`);
  }
  assert.ok(noSlowRoute / rows.length <= 0.06, `${label}: ${noSlowRoute}/${rows.length} groups have no kid/casual route`);
  assert.ok(notWon >= Math.ceil(cells * 0.01), `${label}: the computer only beat/stalled ${notWon}/${cells} cells; too easy`);
  assert.ok(carefulTime / carefulWins >= 30, `${label}: careful play wins in ${(carefulTime / carefulWins).toFixed(1)}s on average; too easy`);
  return { cells, wins, notWon, noSlowRoute };
}

test('shared runner: every shipped level is winnable, strong profiles clear it, the computer is a real opponent', (t) => {
  const rows = simulateExtraCampaign(EXTRA_LEVELS, { seeds: DEVELOPMENT_SEEDS });
  const tally = assertCampaignGates(rows, 'shipped');
  t.diagnostic(`shared matrix: ${rows.length} level-seed groups / ${tally.cells} cells; wins=${tally.wins}, not won=${tally.notWon}, groups without kid/casual route=${tally.noSlowRoute}`);
});

test('holdout generator seeds satisfy the same fairness gates', (t) => {
  for (const generatorSeed of [SECOND_SEED, ADDITIONAL_HOLDOUT_SEED]) {
    const rows = simulateExtraCampaign(generateExtraLevels(generatorSeed), { seeds: DEVELOPMENT_SEEDS });
    const tally = assertCampaignGates(rows, `holdout seed=${generatorSeed}`);
    t.diagnostic(`holdout generator seed ${generatorSeed}: ${rows.length} groups / ${tally.cells} cells; wins=${tally.wins}, not won=${tally.notWon}`);
  }
});

test('shared-runner simulation is deterministic across repeated runs', () => {
  const sample = [EXTRA_LEVELS[0], EXTRA_LEVELS[40], EXTRA_LEVELS[79]];
  const run = () => sample.map((level) => simulateLevel(level, {
    profile: 'kid', seed: level.id * 1009 + 97, dt: DT, skill: SKILL, aiMode: AI_MODE,
  }));
  assert.deepEqual(run(), run());
});

test('chapter 3 single-enemy layouts route through a contested midfield neutral fort', () => {
  const ch3Single = EXTRA_LEVELS.filter((level) => level.chapter === 3 && enemyColorsOf(level).size === 1);
  assert.ok(ch3Single.length >= 16, `expected >=16 single-enemy ch3 levels, got ${ch3Single.length}`);
  for (const level of ch3Single) {
    const mid = level.towers.find((tower) => tower.id === 'm');
    assert.ok(mid && mid.owner === NEUTRAL, `level ${level.id}: missing contested midfield neutral m`);
    const hasLink = (u, v) => level.links.some(([a, b]) => (a === u && b === v) || (a === v && b === u));
    assert.equal(hasLink('p', 'e1'), false, `level ${level.id}: must not have direct p -> e1 rush road`);
    assert.equal(hasLink('p', 'm'), true, `level ${level.id}: missing p -> m link`);
    assert.equal(hasLink('m', 'e1'), true, `level ${level.id}: missing m -> e1 link`);
  }
});

test('three-enemy extra levels maintain fair starting troop ratios and every chapter deals balanced personalities', () => {
  const threeEnemy = EXTRA_LEVELS.filter((level) => enemyColorsOf(level).size === 3);
  assert.ok(threeEnemy.length > 0);
  for (const level of threeEnemy) {
    const playerTroops = level.towers.filter((t) => t.owner === PLAYER).reduce((s, t) => s + t.troops, 0);
    const enemyTroops = level.towers.filter((t) => isEnemy(t.owner)).reduce((s, t) => s + t.troops, 0);
    const ratio = playerTroops / enemyTroops;
    assert.ok(ratio >= 0.8 && ratio <= 1.1, `level ${level.id}: 3-enemy ratio ${ratio.toFixed(2)} outside 0.80..1.10`);
  }
  for (let chapter = 3; chapter <= 6; chapter++) {
    const counts = new Map();
    for (const level of EXTRA_LEVELS.filter((l) => l.chapter === chapter)) {
      assert.ok(typeof level.aiPersonality === 'string', `level ${level.id}: missing aiPersonality`);
      counts.set(level.aiPersonality, (counts.get(level.aiPersonality) || 0) + 1);
    }
    assert.equal(counts.size, 5, `chapter ${chapter}: must include all 5 personalities`);
    for (const [id, n] of counts) {
      assert.ok(n >= 3 && n <= 5, `chapter ${chapter}: ${id} count ${n} outside 15%-25%`);
    }
  }
});

