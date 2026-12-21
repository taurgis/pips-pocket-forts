// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERIFY = fileURLToPath(new URL('../tools/verify-levels.mjs', import.meta.url));
const SOURCE = readFileSync(VERIFY, 'utf8');

function verify(args = [], env = {}) {
  const proc = spawnSync(process.execPath, [VERIFY, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
}

test('legacy inline campaign route is retired (static source guards)', () => {
  assert.match(SOURCE, /from '\.\.\/src\/core\/level-runner\.js'/, 'must import the shared runner');
  assert.match(SOURCE, /evaluateLevelGates/, 'gates come from the shared runner');
  assert.doesNotMatch(SOURCE, /function policy\(/, 'inline policy must be gone');
  assert.doesNotMatch(SOURCE, /function simulate\(/, 'inline simulate must be gone');
  assert.doesNotMatch(SOURCE, /1 \/ 30/, 'divergent dt=1/30 must be gone');
  assert.doesNotMatch(SOURCE, /createAdaptiveAI/, 'no separate AI wiring outside the runner');
});

test('synthetic rule checks are preserved', () => {
  const proc = verify([], { LEVEL: '2' });
  assert.match(proc.stdout, /toggle opens a stream/);
  assert.match(proc.stdout, /regrowth: \+1 after 2s/);
  assert.match(proc.stdout, /losing last player tower -> phase lost/);
  assert.match(proc.stdout, /rule checks 20\/20/);
});

test('a passing level exits 0 at live parity with a full-matrix grid', () => {
  const proc = verify([], { LEVEL: '2' });
  assert.equal(proc.status, 0, proc.stdout + proc.stderr);
  assert.match(proc.stdout, /dt=1\/60/);
  assert.match(proc.stdout, /seed=level\.id\*1009\+battles\*97/);
  assert.match(proc.stdout, /caps=profile defaults/);
  assert.match(proc.stdout, /\b2 WWWWWW {2}seed=2018 {2}winners=6\/6 {2}PASS/);
  assert.match(proc.stdout, /All checks passed/);
});

test('gate violations fail honestly with measured detail (kid-guard anchor)', () => {
  // No campaign level is unwinnable, so failure reporting is anchored on a measured
  // gate violation: extending --gate-levels to level 15 makes kid-guard apply there,
  // and kid wins but loses a tower (measured after the smarter-AI pass: the computer
  // now expands and counter-attacks, so the zero-loss guard only holds on the band-1
  // on-ramp levels 1-5; level 20 used to be the anchor). Stalemate-
  // classification-in-reports coverage lives in the CLI passive-tape test and
  // the runner's synthetic micro-level tests.
  const proc = verify(['--gate-levels', '15'], { LEVEL: '15' });
  assert.equal(proc.status, 1);
  assert.match(proc.stdout, /15 WWWWWW {2}seed=15135 {2}winners=6\/6 {2}FAIL kid-guard\(kid won t=[\d.]+ lost=1 seed=15135\)/);
  assert.match(proc.stdout, /FAIL: 1\/1 level\(s\) failing/);
  assert.match(proc.stdout, /kid-guard: L15/);
});

test('gates report violations honestly and pass when satisfied', () => {
  // kid-guard negative (measured): level 15 under extended gate-levels — kid wins
  // but loses a tower, so the zero-loss guard fails loudly.
  const kid = verify(['--gate-levels', '15'], { LEVEL: '15' });
  assert.equal(kid.status, 1);
  assert.match(kid.stdout, /kid-guard\(kid won t=[\d.]+ lost=1/);

  // casual-guard positive (measured): level 1 under default gate levels passes
  // every gate — kid wins with zero losses and casual wins (grid WWWWWW).
  // casual-guard negative coverage lives in the runner unit tests (synthetic
  // cells), since no campaign level currently fails the win-only casual gate.
  const casual = verify([], { LEVEL: '1' });
  assert.equal(casual.status, 0, casual.stdout + casual.stderr);
  assert.match(casual.stdout, /\b1 WWWWWW {2}seed=1009 {2}winners=6\/6 {2}PASS/);
});

test('--json emits a machine-readable report with config, criteria and cells', () => {
  const proc = verify(['--json'], { LEVEL: '2' });
  assert.equal(proc.status, 0, proc.stderr);
  const body = JSON.parse(proc.stdout);
  assert.equal(body.tool, 'verify-levels');
  assert.equal(body.config.dt, 1 / 60);
  assert.equal(body.config.seedFormula, 'level.id*1009 + battles*97');
  assert.equal(body.config.caps, 'profile-default');
  assert.deepEqual(body.config.profiles, ['rush', 'aggressive', 'defensive', 'careful', 'kid', 'casual']);
  assert.deepEqual(body.config.gateLevels, [1, 2, 3, 4, 5]);
  assert.equal(body.rules.failed, 0);
  assert.equal(body.levels.length, 1);
  assert.equal(body.levels[0].levelId, 2);
  assert.equal(body.levels[0].cells.length, 6);
  assert.deepEqual(body.levels[0].criteria.map((c) => c.id), ['winnable', 'kid-guard', 'casual-guard']);
  assert.equal(body.summary.passed, true);
  // Cells carry the friction-proxy summary shape (labeled as proxies).
  assert.equal(body.levels[0].cells[0].metricsAreProxies, true);
});

test('--json reports failures with exit 1 and failing criteria', () => {
  // Measured anchor: level 15 under extended gate-levels fails kid-guard
  // (kid wins but loses a tower); casual-guard passes (win-only gate).
  const proc = verify(['--gate-levels', '15', '--json'], { LEVEL: '15' });
  assert.equal(proc.status, 1);
  const body = JSON.parse(proc.stdout);
  assert.equal(body.summary.passed, false);
  assert.deepEqual(body.summary.failingLevels, [15]);
  assert.deepEqual(body.summary.failedCriteria['kid-guard'], [15]);
  const kidGuard = body.levels[0].criteria.find((c) => c.id === 'kid-guard');
  assert.equal(kidGuard.pass, false);
  assert.match(kidGuard.detail, /kid won t=[\d.]+ lost=1 seed=15135/);
  // Measured cell evidence behind the violation.
  const kidCell = body.levels[0].cells.find((cell) => cell.profile === 'kid');
  assert.equal(kidCell.won, true);
  assert.equal(kidCell.lostTowers, 1);
  const casualGuard = body.levels[0].criteria.find((c) => c.id === 'casual-guard');
  assert.equal(casualGuard.pass, true);
  assert.match(casualGuard.detail, /casual won t=[\d.]+ lost=0/);
});

test('T9: verify JSON and human output carry parity and proxy labels', () => {
  const proc = verify(['--json'], { LEVEL: '2' });
  assert.equal(proc.status, 0, proc.stderr);
  const body = JSON.parse(proc.stdout);
  assert.equal(body.config.parity, 'live');
  assert.match(body.notice, /proxies/);
  assert.match(body.notice, /do not measure fun or felt frustration/);

  const human = verify([], { LEVEL: '2' });
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /headless proxies/);
});

test('--seeds samples live-formula seeds and stays deterministic', () => {
  const a = verify(['--seeds', '2', '--json'], { LEVEL: '2' });
  const b = verify(['--seeds', '2', '--json'], { LEVEL: '2' });
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout, b.stdout);
  const body = JSON.parse(a.stdout);
  assert.deepEqual(body.config.battles, [0, 1]);
  assert.equal(body.levels[0].cells.length, 12);
  assert.deepEqual(body.levels[0].grids.map((g) => g.seed), [2018, 2115]);
  const seeds = [...new Set(body.levels[0].cells.map((cell) => cell.seed))].sort((x, y) => x - y);
  assert.deepEqual(seeds, [2 * 1009, 2 * 1009 + 97]);
});

test('bad options exit 2 with a clear message', () => {
  for (const args of [['--seeds', 'abc'], ['--seeds'], ['--seeds', '0'], ['--gate-levels', 'x']]) {
    const proc = verify(args, { LEVEL: '2' });
    assert.equal(proc.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.match(proc.stderr, /verify-levels:/);
  }
});

test('a level filter matching nothing exits 2 (no vacuous pass)', () => {
  for (const level of ['abc', '999']) {
    const proc = verify([], { LEVEL: level });
    assert.equal(proc.status, 2, `expected exit 2 for LEVEL=${level}`);
    assert.match(proc.stderr, /matched no campaign level/);
    assert.doesNotMatch(proc.stdout, /All checks passed/);
  }
});

test('human output is deterministic across runs', () => {
  const a = verify([], { LEVEL: '2' });
  const b = verify([], { LEVEL: '2' });
  assert.equal(a.status, 0);
  assert.equal(a.stdout, b.stdout);
});
