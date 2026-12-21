// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import {
  simulateLevel, summarizeResult, summarizeFriction, classifyTimeout,
  evaluateLevelGates, DEFAULT_GATE_LEVELS,
} from '../src/core/level-runner.js';

// Micro levels keep metric expectations hand-computable and isolate the player
// from the adaptive AI (an isolated enemy tower has no links, so the AI can never
// act). Every micro level keeps at least one enemy tower: with none, the first
// step would end the game as a win.
function microLevel(towers, links) {
  return { id: 901, name: 'Micro', aiCadence: 8, towers, links };
}

function tower(id, owner, troops) {
  return { id, x: 0.5, y: 0.5, owner, troops };
}

// p1 -> n1 are linked; e1 is isolated, so only scripted/player actions matter.
function isolatedEnemyLevel() {
  return microLevel([
    tower('p1', 'player', 10),
    tower('n1', 'neutral', 1),
    tower('e1', 'enemy', 5),
  ], [['p1', 'n1']]);
}

function assertJsonSafe(value, path = 'result') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} must be finite, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonSafe(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) assertJsonSafe(item, `${path}.${key}`);
    return;
  }
  assert.ok(
    value === null || ['string', 'boolean', 'undefined'].includes(typeof value),
    `${path} has unsafe type ${typeof value}`,
  );
}

function firstPlayerCaptureEvent(result) {
  return (result.events || []).find((event) => event.type === 'capture' && event.by === 'player');
}

test('classifyTimeout splits timeouts on the idle threshold and ignores other outcomes', () => {
  assert.equal(classifyTimeout('timeout', 60, 60), 'stalemate'); // boundary is inclusive
  assert.equal(classifyTimeout('timeout', 59.99, 60), 'slow');
  assert.equal(classifyTimeout('timeout', 0, 60), 'slow');
  assert.equal(classifyTimeout('timeout', 60), 'stalemate'); // default stalemateIdle = 60
  assert.equal(classifyTimeout('timeout', 59), 'slow');
  assert.equal(classifyTimeout('won', 999, 60), null);
  assert.equal(classifyTimeout('lost', 0, 60), null);
});

test('stalemate classification: a cap hit with no captures is a stalemate at the default 60s', () => {
  const result = simulateLevel(isolatedEnemyLevel(), { script: [], cap: 70 });
  assert.equal(result.outcome, 'timeout');
  assert.equal(result.captures, 0);
  assert.equal(result.timeToFirstCapture, null);
  assert.equal(result.timeToFirstAction, null);
  assert.equal(result.playerStreamToggles, 0);
  assert.equal(result.stalemateIdle, 60); // default echoed in config metadata
  assert.ok(result.idleAfterCapture >= 60, `idle ${result.idleAfterCapture} should exceed 60`);
  assert.equal(result.timeoutClass, 'stalemate');
  // Empty script: no invalid actions, and the rate is 0 (not NaN).
  assert.equal(result.invalidScriptActions, 0);
  assert.equal(result.invalidScriptRate, 0);

  // The threshold is an option: the same run classifies 'slow' when the window
  // exceeds the observed idle time.
  const relaxed = simulateLevel(isolatedEnemyLevel(), { script: [], cap: 70, stalemateIdle: 100 });
  assert.equal(relaxed.outcome, 'timeout');
  assert.equal(relaxed.stalemateIdle, 100);
  assert.equal(relaxed.timeoutClass, 'slow');
  assert.equal(relaxed.idleAfterCapture, result.idleAfterCapture); // same simulation
});

test('slow classification: a recent capture before the cap means still progressing', () => {
  const result = simulateLevel(isolatedEnemyLevel(), { script: [[40, 'p1', 'n1']], cap: 120, trace: true });
  assert.equal(result.outcome, 'timeout');
  assert.equal(result.captures, 1);
  assert.ok(result.idleAfterCapture < 60, `idle ${result.idleAfterCapture} should be under 60`);
  assert.equal(result.timeoutClass, 'slow');
  // The scripted action at t=40 is the first player action (float drift ~1e-9).
  assert.ok(Math.abs(result.timeToFirstAction - 40) < 1e-6, `timeToFirstAction ${result.timeToFirstAction}`);
  // timeToFirstCapture matches the first player capture in the trace event log.
  const captureEvent = firstPlayerCaptureEvent(result);
  assert.ok(captureEvent, 'trace should contain the player capture');
  assert.equal(result.timeToFirstCapture, captureEvent.time);
  // idleAfterCapture stays consistent with lastCaptureAt.
  assert.ok(Math.abs(result.idleAfterCapture - (result.time - result.lastCaptureAt)) < 1e-9);
});

test('won runs classify as null and record first action and first capture', () => {
  const level = microLevel([
    tower('p1', 'player', 99),
    tower('e1', 'enemy', 0),
  ], [['p1', 'e1']]);
  const result = simulateLevel(level, { script: [[0, 'p1', 'e1']], trace: true });
  assert.equal(result.outcome, 'won');
  assert.equal(result.won, true);
  assert.equal(result.timeoutClass, null);
  assert.equal(result.timeToFirstAction, 0); // script action at t=0 fires immediately
  assert.equal(result.playerStreamToggles, 1);
  assert.equal(result.captures, 1);
  const captureEvent = firstPlayerCaptureEvent(result);
  assert.ok(captureEvent, 'trace should contain the player capture');
  assert.equal(result.timeToFirstCapture, captureEvent.time);
  assert.ok(result.timeToFirstCapture > 0 && result.timeToFirstCapture <= result.time);
});

test('script invalid actions are counted with a rate; only successful toggles count as actions', () => {
  const script = [
    [0, 'p1', 'n1'], // opened (valid)
    [1, 'p1', 'n1'], // severed (valid toggle)
    [2, 'n1', 'p1'], // invalid: n1 is still neutral at t=2
    [3, 'p1', 'zz'], // invalid: unknown tower
    [4, 'p1', 'p1'], // invalid: same tower
  ];
  const result = simulateLevel(isolatedEnemyLevel(), { script, cap: 10 });
  assert.equal(result.outcome, 'timeout');
  assert.deepEqual(result.scriptResults.map((row) => row.result), ['opened', 'severed', 'invalid', 'invalid', 'invalid']);
  assert.equal(result.scriptResults.length, 5);
  assert.equal(result.invalidScriptActions, 3);
  assert.equal(result.invalidScriptRate, 3 / 5);
  assert.equal(result.playerStreamToggles, 2); // invalid actions emit no stream event
  assert.equal(result.timeToFirstAction, 0);
  assert.equal(result.captures, 0);
  assert.equal(result.timeToFirstCapture, null);

  // Policy mode has no script rows: invalid metrics stay undefined (dropped by JSON).
  const policy = simulateLevel(isolatedEnemyLevel(), { profile: 'kid', cap: 10 });
  assert.equal(policy.invalidScriptActions, undefined);
  assert.equal(policy.invalidScriptRate, undefined);
  assert.equal(policy.scriptResults, undefined);
});

test('friction metrics are tracked without trace; trace only adds events/samples', () => {
  const script = [[0, 'p1', 'n1'], [1, 'p1', 'n1'], [2, 'n1', 'p1'], [3, 'p1', 'zz'], [4, 'p1', 'p1']];
  const plain = simulateLevel(isolatedEnemyLevel(), { script, cap: 10 });
  const traced = simulateLevel(isolatedEnemyLevel(), { script, cap: 10, trace: true });
  assert.equal(plain.events, undefined);
  assert.equal(plain.samples, undefined);
  assert.ok(Array.isArray(traced.events) && traced.events.length > 0);
  for (const key of ['timeToFirstAction', 'timeToFirstCapture', 'playerStreamToggles', 'invalidScriptActions', 'invalidScriptRate', 'timeoutClass', 'idleAfterCapture']) {
    assert.deepEqual(plain[key], traced[key], `metric ${key} must not depend on trace`);
  }
});

test('policy runs record friction proxies with thinkEvery quantization', () => {
  // kid thinks every 4s, so the first policy action lands at ~4s, not 0.
  const result = simulateLevel(isolatedEnemyLevel(), { profile: 'kid', cap: 90 });
  assert.equal(result.outcome, 'timeout');
  assert.ok(result.timeToFirstAction !== null);
  assert.ok(Math.abs(result.timeToFirstAction - 4) < 0.1, `kid first action ${result.timeToFirstAction} should quantize to thinkEvery=4`);
  assert.ok(result.playerStreamToggles >= 1);
  assert.ok(result.timeToFirstCapture !== null); // kid captures n1, then has no targets
  assert.equal(result.timeoutClass, 'stalemate'); // no capture for the last ~76s of the 90s cap
  assert.ok(result.idleAfterCapture >= result.stalemateIdle);

  // Real campaign smoke test: level 1 is guarded as kid-winnable by the project.
  const campaign = simulateLevel(LEVELS[0], { profile: 'kid' });
  assert.equal(campaign.outcome, 'won');
  assert.equal(campaign.timeoutClass, null);
  assert.ok(campaign.timeToFirstAction !== null && campaign.timeToFirstCapture !== null);
  assert.ok(campaign.playerStreamToggles > 0);
});

test('seed and config metadata echo the repro recipe', () => {
  const kid = simulateLevel(LEVELS[0], { profile: 'kid' });
  assert.equal(kid.seed, LEVELS[0].id * 1009); // default seed formula
  assert.equal(kid.skill, 30);
  assert.equal(kid.aiMode, 'auto');
  assert.equal(kid.dt, 1 / 60);
  assert.equal(kid.cap, 420); // kid profile cap
  assert.equal(kid.thinkEvery, 4);
  assert.equal(kid.stalemateIdle, 60);

  const rush = simulateLevel(LEVELS[0], { profile: 'rush' });
  assert.equal(rush.cap, 360); // rush profile cap
  assert.equal(rush.thinkEvery, 0.25);

  const custom = simulateLevel(LEVELS[0], { profile: 'kid', seed: 'abc', skill: 90, aiMode: 'relaxed', dt: 1 / 30, cap: 100, thinkEvery: 2, stalemateIdle: 30 });
  assert.equal(custom.seed, 'abc'); // string seeds stay JSON-safe
  assert.equal(custom.skill, 90);
  assert.equal(custom.aiMode, 'relaxed');
  assert.equal(custom.dt, 1 / 30);
  assert.equal(custom.cap, 100);
  assert.equal(custom.thinkEvery, 2);
  assert.equal(custom.stalemateIdle, 30);

  const scripted = simulateLevel(LEVELS[0], { script: [[0, 'p1', 'n1']], cap: 10 });
  assert.equal(scripted.profile, 'script');
  assert.equal(scripted.thinkEvery, null); // no policy cadence in script mode
});

test('determinism: identical options produce byte-identical JSON', () => {
  const options = { profile: 'kid', trace: true };
  const a = JSON.stringify(simulateLevel(LEVELS[0], options));
  const b = JSON.stringify(simulateLevel(LEVELS[0], options));
  assert.equal(a, b);

  const scriptOptions = { script: [[0, 'p1', 'n1'], [12, 'n1', 'n2']], cap: 60, trace: true };
  const c = JSON.stringify(simulateLevel(LEVELS[0], scriptOptions));
  const d = JSON.stringify(simulateLevel(LEVELS[0], scriptOptions));
  assert.equal(c, d);
});

test('results and summaries are JSON-safe (finite numbers, idempotent stringify)', () => {
  const runs = [
    simulateLevel(LEVELS[0], { profile: 'kid' }),
    simulateLevel(LEVELS[0], { profile: 'rush', trace: true }),
    simulateLevel(isolatedEnemyLevel(), { script: [], cap: 70 }),
    simulateLevel(isolatedEnemyLevel(), { script: [[0, 'p1', 'n1'], [2, 'n1', 'p1'], [3, 'p1', 'zz']], cap: 10, trace: true }),
  ];
  for (const result of runs) {
    assertJsonSafe(result);
    assertJsonSafe(summarizeResult(result));
    assertJsonSafe(summarizeFriction(result));
    // JSON round-trip is idempotent: no NaN/Infinity/function leakage.
    const text = JSON.stringify(result);
    assert.equal(JSON.stringify(JSON.parse(text)), text);
  }
});

test('metric invariants hold across a level x profile matrix', () => {
  const runs = [];
  for (const level of LEVELS.slice(0, 3)) {
    for (const profile of ['kid', 'rush']) runs.push(simulateLevel(level, { profile }));
  }
  runs.push(simulateLevel(LEVELS[0], { script: [[0, 'p1', 'n1'], [1, 'p1', 'zz']], cap: 30 }));

  for (const result of runs) {
    // Time metrics are null or within the simulated window.
    for (const key of ['timeToFirstAction', 'timeToFirstCapture']) {
      const value = result[key];
      assert.ok(value === null || (value >= 0 && value <= result.time + 1e-9), `${key}=${value} outside [0, ${result.time}]`);
    }
    // Capture and action counters agree with their timestamps.
    assert.equal(result.captures === 0, result.timeToFirstCapture === null, 'captures/timeToFirstCapture disagree');
    assert.equal(result.playerStreamToggles === 0, result.timeToFirstAction === null, 'toggles/timeToFirstAction disagree');
    // Invalid rate is a fraction when present.
    if (result.invalidScriptRate !== undefined) {
      assert.ok(result.invalidScriptRate >= 0 && result.invalidScriptRate <= 1, `invalidScriptRate=${result.invalidScriptRate}`);
      assert.equal(result.invalidScriptActions, result.scriptResults.filter((row) => row.result === 'invalid').length);
    }
    // Timeout classification is consistent with idleAfterCapture and the threshold.
    assert.ok(result.idleAfterCapture >= 0);
    if (result.outcome === 'timeout') {
      assert.ok(['stalemate', 'slow'].includes(result.timeoutClass));
      const expected = result.idleAfterCapture >= result.stalemateIdle ? 'stalemate' : 'slow';
      assert.equal(result.timeoutClass, expected);
    } else {
      assert.equal(result.timeoutClass, null);
    }
  }
});

test('summarizeFriction returns a compact, proxy-labeled, JSON-safe summary', () => {
  const result = simulateLevel(isolatedEnemyLevel(), {
    script: [[0, 'p1', 'n1'], [1, 'p1', 'n1'], [2, 'n1', 'p1'], [3, 'p1', 'zz'], [4, 'p1', 'p1']],
    cap: 10,
  });
  const friction = summarizeFriction(result);
  assert.equal(friction.levelId, result.levelId);
  assert.equal(friction.profile, 'script');
  assert.equal(friction.seed, result.seed);
  assert.equal(friction.outcome, 'timeout');
  assert.equal(friction.timeoutClass, 'slow');
  assert.equal(friction.won, false);
  assert.equal(friction.timeToFirstAction, 0);
  assert.equal(friction.timeToFirstCapture, null);
  assert.equal(friction.playerStreamToggles, 2);
  assert.equal(friction.invalidScriptActions, 3);
  assert.equal(friction.invalidScriptRate, 0.6);
  assert.equal(friction.metricsAreProxies, true); // explicit proxy label travels with the numbers
  assertJsonSafe(friction);

  // Policy mode reports null (not 0) for script-only signals.
  const policy = summarizeFriction(simulateLevel(LEVELS[0], { profile: 'kid' }));
  assert.equal(policy.invalidScriptActions, null);
  assert.equal(policy.invalidScriptRate, null);
  assert.equal(policy.metricsAreProxies, true);
});

test('summarizeResult carries config metadata and the new metrics', () => {
  const result = simulateLevel(LEVELS[0], { profile: 'kid' });
  const summary = summarizeResult(result);
  assert.equal(summary.seed, result.seed);
  assert.equal(summary.dt, result.dt);
  assert.equal(summary.cap, result.cap);
  assert.equal(summary.skill, result.skill);
  assert.equal(summary.aiMode, result.aiMode);
  assert.equal(summary.thinkEvery, result.thinkEvery);
  assert.equal(summary.stalemateIdle, result.stalemateIdle);
  assert.equal(summary.outcome, result.outcome);
  assert.equal(summary.timeoutClass, result.timeoutClass);
  assert.equal(summary.playerStreamToggles, result.playerStreamToggles);
  assert.equal(summary.invalidScriptActions, null); // policy mode
  assert.equal(summary.invalidScriptRate, null);
  // Times are rounded to two decimals in summaries.
  assert.equal(summary.time, Math.round(result.time * 100) / 100);
  assert.equal(summary.timeToFirstAction, Math.round(result.timeToFirstAction * 100) / 100);
  assert.equal(summary.timeToFirstCapture, Math.round(result.timeToFirstCapture * 100) / 100);
});

// --- evaluateLevelGates: the shared campaign-gate evaluation ---

function gateCell(profile, seed, won, extra = {}) {
  return {
    profile,
    seed,
    won,
    outcome: won ? 'won' : 'timeout',
    timeoutClass: won ? null : 'stalemate',
    lostTowers: 0,
    time: 100,
    ...extra,
  };
}

test('evaluateLevelGates: winnable requires a winner on every sampled seed', () => {
  const level = { id: 42, name: 'Gate Test' };
  // One seed with no winner -> fail, and the failing seed is named.
  const failing = evaluateLevelGates(level, [gateCell('rush', 1, true), gateCell('kid', 2, false)]);
  assert.equal(failing.passed, false);
  const winnable = failing.criteria.find((c) => c.id === 'winnable');
  assert.equal(winnable.pass, false);
  assert.match(winnable.detail, /seed\(s\) 2/);
  // Every seed has a winner -> pass (non-gate level: no kid/casual criteria).
  const passing = evaluateLevelGates(level, [gateCell('rush', 1, true), gateCell('kid', 2, true)]);
  assert.equal(passing.passed, true);
  assert.deepEqual(passing.criteria.map((c) => c.id), ['winnable']);
  // No cells at all -> fail loudly.
  const empty = evaluateLevelGates(level, []);
  assert.equal(empty.passed, false);
  assert.match(empty.criteria[0].detail, /no cells/);
});

test('evaluateLevelGates: kid/casual gates apply on gate levels and need every seed', () => {
  const gateLevel = { id: 3, name: 'Gate Level' };
  const rushWin = (seed) => gateCell('rush', seed, true, { outcome: 'won', time: 40 });
  const kidWin = (seed, lostTowers = 0) => gateCell('kid', seed, true, { outcome: 'won', lostTowers, time: 50 });
  const casualWin = (seed) => gateCell('casual', seed, true, { outcome: 'won', lostTowers: 1, time: 60 });

  // All good: casual may lose towers (only a win is gated), kid must be zero-loss.
  const ok = evaluateLevelGates(gateLevel, [rushWin(1), kidWin(1), casualWin(1)]);
  assert.equal(ok.passed, true);
  assert.deepEqual(ok.criteria.map((c) => c.id), ['winnable', 'kid-guard', 'casual-guard']);

  // Kid loses a tower -> kid-guard fails.
  const kidLoss = evaluateLevelGates(gateLevel, [rushWin(1), kidWin(1, 1), casualWin(1)]);
  assert.equal(kidLoss.criteria.find((c) => c.id === 'kid-guard').pass, false);

  // Casual stalemate-timeout -> casual-guard fails with the classification in the detail.
  const casualStale = evaluateLevelGates(gateLevel, [
    rushWin(1), kidWin(1),
    gateCell('casual', 1, false, { outcome: 'timeout', timeoutClass: 'stalemate', time: 420 }),
  ]);
  const casualCriterion = casualStale.criteria.find((c) => c.id === 'casual-guard');
  assert.equal(casualCriterion.pass, false);
  assert.match(casualCriterion.detail, /timeout:stalemate/);

  // A gate profile that was not simulated fails loudly (no silent pass).
  const missing = evaluateLevelGates(gateLevel, [rushWin(1), casualWin(1)]);
  const kidCriterion = missing.criteria.find((c) => c.id === 'kid-guard');
  assert.equal(kidCriterion.pass, false);
  assert.match(kidCriterion.detail, /not run/);

  // Every sampled seed must pass: a kid loss on seed 2 fails the gate.
  const multiSeed = evaluateLevelGates(gateLevel, [
    rushWin(1), kidWin(1), casualWin(1),
    rushWin(2), gateCell('kid', 2, false, { outcome: 'lost' }), casualWin(2),
  ]);
  assert.equal(multiSeed.criteria.find((c) => c.id === 'kid-guard').pass, false);

  // Non-gate levels carry no kid/casual criteria; custom gate levels opt in.
  const nonGate = evaluateLevelGates({ id: 42, name: 'N' }, [rushWin(1)]);
  assert.deepEqual(nonGate.criteria.map((c) => c.id), ['winnable']);
  const custom = evaluateLevelGates({ id: 42, name: 'N' }, [rushWin(1), kidWin(1), casualWin(1)], { gateLevels: [42] });
  assert.deepEqual(custom.criteria.map((c) => c.id), ['winnable', 'kid-guard', 'casual-guard']);
  assert.deepEqual(DEFAULT_GATE_LEVELS, [1, 2, 3, 4, 5]);
});

test('evaluateLevelGates agrees with simulateLevel cells at live parity', () => {
  // Positive anchor (measured post-balance-final): level 2 passes every gate at
  // the default live-formula seed — all six profiles win, kid with zero losses.
  const level2 = LEVELS.find((l) => l.id === 2);
  const cells2 = ['rush', 'aggressive', 'defensive', 'careful', 'kid', 'casual']
    .map((profile) => simulateLevel(level2, { profile, dt: 1 / 60, seed: level2.id * 1009 }));
  const evaluation2 = evaluateLevelGates(level2, cells2);
  assert.equal(evaluation2.passed, true, JSON.stringify(evaluation2.criteria));
  assert.equal(evaluation2.winners.length, 6);

  // Negative anchor is SYNTHETIC (balance-independent): the isolated-enemy micro
  // level is unwinnable by construction — e1 has no links, so no profile can ever
  // capture it. Every cell times out; the kid captures n1 early and then stalls,
  // so timeouts classify as stalemates at the default 60s window.
  const unwinnable = isolatedEnemyLevel();
  const cellsLost = ['rush', 'aggressive', 'defensive', 'careful', 'kid', 'casual']
    .map((profile) => simulateLevel(unwinnable, { profile, dt: 1 / 60, seed: unwinnable.id * 1009 }));
  const evaluationLost = evaluateLevelGates(unwinnable, cellsLost);
  assert.equal(evaluationLost.passed, false);
  assert.equal(evaluationLost.winners.length, 0);
  const winnable = evaluationLost.criteria.find((c) => c.id === 'winnable');
  assert.equal(winnable.pass, false);
  assert.match(winnable.detail, /no profile wins seed/);
  // Timeouts keep their stalemate/slow classification in the cells.
  assert.ok(cellsLost.every((cell) => cell.outcome === 'timeout'));
  assert.ok(cellsLost.some((cell) => cell.timeoutClass === 'stalemate'));
});

// --- CLI parity plan: P1 player-only script replay + P2 cap boundaries ---

test('T7: script replay is player-only by default; debug owners are labeled', () => {
  const level = isolatedEnemyLevel();
  // Default: a foreign-owner tape throws before any simulation step.
  assert.throws(
    () => simulateLevel(level, { script: [[0, 'e1', 'n1', 'enemy']], cap: 5 }),
    /player-only|allowScriptOwners/,
  );
  assert.throws(
    () => simulateLevel(level, { script: [{ at: 0, from: 'e1', to: 'n1', owner: 'enemy2' }], cap: 5 }),
    /player-only|allowScriptOwners/,
  );

  // Debug mode: executes, and is explicitly labeled as not parity/winner proof.
  // Use a level where e1 is actually linked to n1 so the enemy toggle is legal.
  const linkedLevel = microLevel([
    tower('p1', 'player', 10),
    tower('n1', 'neutral', 1),
    tower('e1', 'enemy', 5),
  ], [['p1', 'n1'], ['n1', 'e1']]);
  const debug = simulateLevel(linkedLevel, { script: [[0, 'e1', 'n1', 'enemy']], cap: 5, allowScriptOwners: true });
  assert.equal(debug.debugScriptOwners, true);
  assert.equal(debug.parityProof, false);
  assert.equal(debug.scriptResults[0].result, 'opened'); // e1 is enemy-owned and linked

  // Player-only tapes and policy runs keep parityProof true and no debug marker.
  const clean = simulateLevel(level, { script: [[0, 'p1', 'n1']], cap: 5 });
  assert.equal(clean.parityProof, true);
  assert.equal(clean.debugScriptOwners, undefined);
  const policy = simulateLevel(level, { profile: 'kid', cap: 5 });
  assert.equal(policy.parityProof, true);
  assert.equal(policy.debugScriptOwners, undefined);

  // allowScriptOwners with an all-player tape is not a debug run.
  const allowedClean = simulateLevel(level, { script: [[0, 'p1', 'n1']], cap: 5, allowScriptOwners: true });
  assert.equal(allowedClean.parityProof, true);
  assert.equal(allowedClean.debugScriptOwners, undefined);
});

test('T8: cap == dt runs exactly one step and cannot win', () => {
  const level = microLevel([
    tower('p1', 'player', 99),
    tower('e1', 'enemy', 0),
  ], [['p1', 'e1']]);
  const result = simulateLevel(level, { profile: 'kid', dt: 1 / 60, cap: 1 / 60 });
  assert.equal(result.steps, 1);
  assert.equal(result.outcome, 'timeout');
  assert.equal(result.won, false);
  assert.equal(result.timeoutClass, 'slow'); // idle (~dt) < default 60s window
});
