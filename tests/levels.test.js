import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LEVELS, CHAPTER_COUNT, CHAPTER_SIZE, DIFFICULTY_MAX, FAMILIES, AI_STYLES,
  chapterOf, variantOf, difficultyFor, levelsOfChapter, OPENING_ENEMY_MARGIN,
} from '../src/levels/index.js';
import { EXTRA_LEVELS } from '../src/levels/generated-levels.js';
import { isEnemy } from '../src/core/simulation.js';

// Reference snapshot of levels 1..40 (id, name, aiCadence, towers, links).
// Originally taken before the 41..120 integration; intentionally updated by the
// final campaign-balance pass (see docs/research/campaign-balance-final.md) to the
// rebalanced, oracle-green tuning. It now pins the SHIPPED data against regressions;
// it is no longer a pristine pre-integration snapshot.
const ORIGINAL_REFERENCE = JSON.parse(
  fs.readFileSync(new URL('./reference/original-levels.json', import.meta.url), 'utf8'),
);

// Expected difficulty bands per chapter for variant groups 1-5/6-10/11-15/16-20.
const EXPECTED_BANDS = {
  1: [1, 1, 2, 2],
  2: [2, 3, 3, 4],
  3: [4, 4, 5, 5],
  4: [5, 5, 6, 6],
  5: [6, 6, 7, 7],
  6: [7, 7, 8, 8],
  7: [8, 8, 8, 9],
  8: [9, 9, 9, 9],
  9: [9, 9, 10, 10],
  10: [10, 10, 10, 10],
};

function assertConnected(level) {
  const adj = new Map(level.towers.map((tower) => [tower.id, []]));
  for (const [a, b] of level.links) {
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const visited = new Set([level.towers[0].id]);
  const stack = [level.towers[0].id];
  while (stack.length) {
    const current = stack.pop();
    for (const next of adj.get(current)) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  assert.equal(visited.size, level.towers.length, `level ${level.id} graph must be connected`);
}

test('campaign contains 200 unique, playable graph definitions with ids 1..200', () => {
  assert.equal(LEVELS.length, 200);
  assert.deepEqual(LEVELS.map((level) => level.id), Array.from({ length: 200 }, (_, i) => i + 1));
  assert.equal(new Set(LEVELS.map((level) => level.id)).size, 200);
  for (const level of LEVELS) {
    assert.ok(level.towers.some((tower) => tower.owner === 'player'), `level ${level.id} needs a player`);
    assert.ok(level.towers.some((tower) => isEnemy(tower.owner)), `level ${level.id} needs an enemy`);
    assert.ok(level.aiCadence > 0);
    const ids = new Set(level.towers.map((tower) => tower.id));
    assert.equal(ids.size, level.towers.length, `level ${level.id} tower ids must be unique`);
    const links = new Set();
    for (const tower of level.towers) {
      assert.ok(tower.x >= 0 && tower.x <= 1 && tower.y >= 0 && tower.y <= 1);
      assert.ok(Number.isInteger(tower.troops) && tower.troops >= 0);
    }
    for (const [a, b] of level.links) {
      assert.ok(ids.has(a) && ids.has(b), `level ${level.id} has a dangling link`);
      assert.notEqual(a, b);
      const key = [a, b].sort().join(':');
      assert.ok(!links.has(key), `level ${level.id} has duplicate link ${key}`);
      links.add(key);
    }
    assertConnected(level);
  }
});

test('metadata: ten chapters of 20 with valid family, aiStyle and difficulty', () => {
  assert.equal(CHAPTER_COUNT, 10);
  assert.equal(CHAPTER_SIZE, 20);
  for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
    const levels = levelsOfChapter(chapter);
    assert.equal(levels.length, CHAPTER_SIZE, `chapter ${chapter} should hold 20 levels`);
    assert.deepEqual(levels.map((level) => level.variant),
      Array.from({ length: CHAPTER_SIZE }, (_, i) => i + 1), `chapter ${chapter} variants`);
  }
  for (const level of LEVELS) {
    assert.equal(level.chapter, chapterOf(level.id), `level ${level.id} chapter`);
    assert.equal(level.variant, variantOf(level.id), `level ${level.id} variant`);
    assert.ok(FAMILIES.includes(level.family), `level ${level.id} family ${level.family}`);
    assert.ok(AI_STYLES.includes(level.aiStyle), `level ${level.id} aiStyle ${level.aiStyle}`);
    assert.ok(Number.isInteger(level.difficulty)
      && level.difficulty >= 1 && level.difficulty <= DIFFICULTY_MAX,
    `level ${level.id} difficulty ${level.difficulty} outside 1..${DIFFICULTY_MAX}`);
  }
});

test('difficulty is nondecreasing across ids 1..200 and matches the chapter bands', () => {
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].difficulty >= LEVELS[i - 1].difficulty,
      `difficulty drops at id ${LEVELS[i].id}: ${LEVELS[i - 1].difficulty} -> ${LEVELS[i].difficulty}`);
  }
  for (const level of LEVELS) {
    const group = Math.floor((level.variant - 1) / 5);
    assert.equal(level.difficulty, EXPECTED_BANDS[level.chapter][group], `level ${level.id} difficulty band`);
    assert.equal(level.difficulty, difficultyFor(level.chapter, level.variant));
  }
  assert.equal(LEVELS[0].difficulty, 1);
  assert.equal(LEVELS[LEVELS.length - 1].difficulty, DIFFICULTY_MAX);
});

test('original levels 1..40 match the campaign-balance reference data', () => {
  assert.equal(ORIGINAL_REFERENCE.length, 40);
  for (const reference of ORIGINAL_REFERENCE) {
    const level = LEVELS[reference.id - 1];
    assert.equal(level.id, reference.id);
    assert.equal(level.name, reference.name, `level ${reference.id} name changed`);
    assert.equal(level.aiCadence, reference.aiCadence, `level ${reference.id} aiCadence changed`);
    // Only change allowed: computer forts get a first move (strongest neutral
    // neighbour + OPENING_ENEMY_MARGIN); everything else is verbatim.
    const expected = reference.towers.map((tower) => {
      if (tower.owner === 'player' || tower.owner === 'neutral') return tower;
      let strongest = 0;
      for (const [a, b] of reference.links) {
        const otherId = a === tower.id ? b : (b === tower.id ? a : null);
        const other = reference.towers.find((t) => t.id === otherId);
        if (other && other.owner === 'neutral') strongest = Math.max(strongest, other.troops);
      }
      return { ...tower, troops: Math.max(tower.troops, strongest + OPENING_ENEMY_MARGIN) };
    });
    assert.deepEqual(level.towers, expected, `level ${reference.id} towers changed`);
    assert.deepEqual(level.links, reference.links, `level ${reference.id} links changed`);
    // Metadata was added, not baked into the reference snapshot.
    assert.equal(level.chapter, chapterOf(reference.id));
    assert.equal(level.variant, variantOf(reference.id));
    assert.ok(FAMILIES.includes(level.family));
    assert.ok(AI_STYLES.includes(level.aiStyle));
  }
});

test('extra levels 41..120 keep generator data and metadata, gaining only difficulty', () => {
  assert.equal(EXTRA_LEVELS.length, 80);
  for (const extra of EXTRA_LEVELS) {
    const level = LEVELS[extra.id - 1];
    assert.equal(level.id, extra.id);
    for (const key of ['name', 'aiCadence', 'chapter', 'variant', 'family', 'aiStyle']) {
      assert.equal(level[key], extra[key], `level ${extra.id} ${key} changed`);
    }
    assert.deepEqual(level.towers, extra.towers, `level ${extra.id} towers changed`);
    assert.deepEqual(level.links, extra.links, `level ${extra.id} links changed`);
    assert.equal(level.difficulty, difficultyFor(extra.chapter, extra.variant),
      `level ${extra.id} difficulty should come from the shared band table`);
  }
});

test('all 200 campaign levels carry explicit aiPersonality with 15%-25% share overall and per chapter', () => {
  const valid = new Set(['balanced', 'builder', 'rusher', 'sniper', 'turtle']);
  const overall = new Map();
  for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
    const counts = new Map();
    for (const level of levelsOfChapter(chapter)) {
      assert.ok(valid.has(level.aiPersonality), `level ${level.id}: invalid aiPersonality ${level.aiPersonality}`);
      counts.set(level.aiPersonality, (counts.get(level.aiPersonality) || 0) + 1);
      overall.set(level.aiPersonality, (overall.get(level.aiPersonality) || 0) + 1);
    }
    assert.equal(counts.size, 5, `chapter ${chapter}: missing personalities`);
    for (const [id, n] of counts) {
      assert.ok(n >= 3 && n <= 5, `chapter ${chapter}: ${id} share ${n}/20 outside 15%-25%`);
    }
  }
  for (const [id, n] of overall) {
    assert.ok(n >= 30 && n <= 50, `overall ${id} share ${n}/200 outside 15%-25%`);
  }
});

