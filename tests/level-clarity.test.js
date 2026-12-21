// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { clarityViolations, levelMetrics, chordsCross } from './helpers/level-graph-metrics.mjs';

// Rules (docs/research/level-clarity.md): few roads per fort, no crossing roads,
// few first moves, at most one balloon fort — so a ~7-year-old sees <=3 choices.

test('chord crossing helper ignores shared endpoints and detects X crossings', () => {
  const P = (x, y) => ({ x, y });
  assert.equal(chordsCross(P(0, 0), P(1, 1), P(0, 1), P(1, 0)), true);
  assert.equal(chordsCross(P(0, 0), P(1, 0), P(1, 0), P(1, 1)), false);
  assert.equal(chordsCross(P(0, 0), P(1, 0), P(0, 1), P(1, 1)), false);
});

test('all 200 levels satisfy the clarity rules', () => {
  const failures = [];
  for (const level of LEVELS) {
    for (const violation of clarityViolations(level)) failures.push(`level ${level.id}: ${violation}`);
  }
  assert.equal(failures.length, 0, `\n${failures.length} clarity violations:\n${failures.join('\n')}`);
});

test('progressive disclosure: chapters 1-2 stay the simplest', () => {
  for (const level of LEVELS.filter((l) => l.chapter <= 2)) {
    const m = levelMetrics(level);
    assert.ok(m.maxDegree <= 3, `level ${level.id} degree ${m.maxDegree}`);
    assert.equal(m.crossings.length, 0, `level ${level.id} has crossings`);
  }
});
