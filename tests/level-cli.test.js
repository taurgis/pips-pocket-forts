// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../tools/level-cli.mjs', import.meta.url));

function cli(args) {
  const proc = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
}

function cliJson(args) {
  const proc = cli([...args, '--json']);
  let body = null;
  try {
    body = JSON.parse(proc.stdout);
  } catch {
    // leave body null; tests assert on it explicitly
  }
  return { ...proc, body };
}

test('list works bare and with --json (regression: bare list used to fail)', () => {
  const bare = cli(['list']);
  assert.equal(bare.status, 0, bare.stderr);
  assert.match(bare.stdout, /Sunny Start/);

  const json = cliJson(['list', '--levels', '1-3']);
  assert.equal(json.status, 0, json.stderr);
  assert.ok(json.body, 'stdout must be valid JSON');
  assert.equal(json.body.command, 'list');
  assert.equal(json.body.count, 3);
  assert.equal(json.body.levels[0].id, 1);
});

test('run exits 0 on completion and prints a labeled friction proxy line', () => {
  const won = cli(['run', '1', '--profile', 'kid']);
  assert.equal(won.status, 0, won.stderr);
  assert.match(won.stdout, /WON/);
  assert.match(won.stdout, /friction\[proxy\]: firstAction=\d+\.\d+s firstCapture=\d+\.\d+s toggles=\d+/);

  // Regression: a non-win run used to exit 1 without any assertion flag.
  // Post-balance-final no campaign run loses, so a 1s cap anchors a timeout
  // (measured: kid needs ~47s on level 1; a 1s cap cannot win).
  const timeout = cli(['run', '1', '--profile', 'kid', '--cap', '1']);
  assert.equal(timeout.status, 0, timeout.stderr);
  assert.match(timeout.stdout, /TIMEOUT/);
});

test('run --expect turns outcomes into assertions (exit 1 on mismatch)', () => {
  const match = cli(['run', '1', '--profile', 'kid', '--expect', 'won']);
  assert.equal(match.status, 0, match.stderr);

  // Mismatch: a 1s cap cannot win (measured: kid needs ~47s on level 1).
  const mismatch = cli(['run', '1', '--profile', 'kid', '--cap', '1', '--expect', 'won']);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stdout, /EXPECT FAIL/);

  // Timeout expectation matches the same capped run.
  const timeoutMatch = cli(['run', '1', '--profile', 'kid', '--cap', '1', '--expect', 'timeout']);
  assert.equal(timeoutMatch.status, 0, timeoutMatch.stderr);

  // 'lost' expectation matching on a measured mutation anchor: level 1 with e1
  // inflated to 99 troops loses for casual (measured post-balance: t=287.98).
  const lostMatch = cli(['sweep', '1', '--path', 'towers.e1.troops', '--values', '99', '--profiles', 'casual', '--expect', 'lost']);
  assert.equal(lostMatch.status, 0, lostMatch.stderr);
  const lostMismatch = cli(['sweep', '1', '--path', 'towers.e1.troops', '--values', '99', '--profiles', 'casual', '--expect', 'won']);
  assert.equal(lostMismatch.status, 1);

  const badExpect = cli(['run', '1', '--expect', 'banana']);
  assert.equal(badExpect.status, 2);
  assert.match(badExpect.stderr, /Invalid --expect/);
});

test('run --json keeps full results with seed/config metadata and friction metrics', () => {
  const { status, body, stderr } = cliJson(['run', '1', '--profile', 'kid']);
  assert.equal(status, 0, stderr);
  assert.ok(body, 'stdout must be valid JSON');
  assert.match(body.notice, /proxies/); // metrics are labeled as proxies in output
  const result = body.results[0];
  // Regression: summaries used to drop seed/config metadata from JSON output.
  for (const key of ['seed', 'skill', 'aiMode', 'dt', 'cap', 'thinkEvery', 'stalemateIdle', 'steps', 'phase']) {
    assert.ok(key in result, `result is missing config metadata ${key}`);
  }
  assert.equal(result.seed, 1009); // level.id * 1009 default
  assert.equal(result.cap, 420); // kid profile cap
  for (const key of ['timeToFirstAction', 'timeToFirstCapture', 'playerStreamToggles', 'timeoutClass', 'idleAfterCapture']) {
    assert.ok(key in result, `result is missing friction metric ${key}`);
  }
  assert.equal(result.outcome, 'won');
  assert.equal(result.timeoutClass, null);
  assert.ok(result.timeToFirstAction !== null && result.timeToFirstCapture !== null);
});

test('timeout classification is exposed end-to-end and --stalemate-idle moves the threshold', () => {
  // Post-balance-final every policy run wins, so classification is anchored on a
  // passive tape: one invalid player mistap ('p1>zz' — unknown tower; owner
  // defaults to player, so this stays a legal player-only tape). Measured on
  // level 1: the AI never captures within the 420s cap (lastCaptureAt=0), so
  // idleAfterCapture equals the full cap time.
  const stalemate = cliJson(['script', '1', '--script', '0:p1>zz']);
  assert.equal(stalemate.status, 0, stalemate.stderr);
  const cell = stalemate.body.results[0];
  assert.equal(cell.outcome, 'timeout');
  assert.equal(cell.timeoutClass, 'stalemate');
  assert.equal(cell.stalemateIdle, 60);
  assert.ok(cell.idleAfterCapture >= 60);

  // The threshold is an option: 420s idle < 500s window classifies 'slow'.
  const slow = cliJson(['script', '1', '--script', '0:p1>zz', '--stalemate-idle', '500']);
  assert.equal(slow.status, 0, slow.stderr);
  assert.equal(slow.body.results[0].timeoutClass, 'slow');
  assert.equal(slow.body.results[0].stalemateIdle, 500);

  // --expect can assert the classification itself.
  assert.equal(cli(['script', '1', '--script', '0:p1>zz', '--expect', 'stalemate']).status, 0);
  assert.equal(cli(['script', '1', '--script', '0:p1>zz', '--expect', 'won']).status, 1);
});

test('script mode keeps scriptResults and invalid metrics in JSON (regression: they were dropped)', () => {
  const { status, body, stderr } = cliJson(['script', '1', '--script', '0:p1>n1,1:p1>n1,2:n1>p1,3:p1>zz', '--cap', '10']);
  assert.equal(status, 0, stderr); // no --expect: completion exits 0 even on a timeout
  assert.ok(body, 'stdout must be valid JSON');
  const result = body.results[0];
  assert.equal(result.profile, 'script');
  assert.ok(Array.isArray(result.scriptResults), 'scriptResults must survive into JSON');
  assert.equal(result.scriptResults.length, 4);
  assert.equal(result.invalidScriptActions, result.scriptResults.filter((row) => row.result === 'invalid').length);
  assert.equal(result.invalidScriptRate, result.invalidScriptActions / result.scriptResults.length);
  // The action toward the unknown tower "zz" is invalid on any level.
  assert.equal(result.scriptResults.find((row) => row.to === 'zz').result, 'invalid');
  assert.ok(result.invalidScriptActions >= 1);

  // Human output lists each script action and the friction line with invalid counts.
  const human = cli(['script', '1', '--script', '0:p1>n1,3:p1>zz', '--cap', '10']);
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /script 0\.00s p1>n1 \(player\): opened/);
  assert.match(human.stdout, /script 3\.00s p1>zz \(player\): invalid/);
  assert.match(human.stdout, /friction\[proxy\]:.*invalid=1\/2 \(50%\)/);

  // --expect restores assertion behavior for tapes.
  assert.equal(cli(['script', '1', '--script', '0:p1>n1', '--cap', '10', '--expect', 'won']).status, 1);
  assert.equal(cli(['script', '1', '--script', '0:p1>n1', '--cap', '10', '--expect', 'timeout']).status, 0);
});

test('check uses the profile cap, not --max-time, as the sim cap (regression: cap was injected)', () => {
  // Measured post-balance-final: casual wins level 1 at t=55.48 with 0 towers lost.
  const { status, body, stderr } = cliJson(['check', '--levels', '1', '--profiles', 'casual']);
  assert.equal(status, 0, stderr);
  assert.ok(body, 'stdout must be valid JSON');
  const cell = body.results[0].profiles[0];
  // Regression core: the cell cap is the profile default (420), not the 240s
  // --max-time default — if check injected maxTime as the cap this would read 240.
  assert.equal(cell.cap, 420);
  assert.equal(body.config.cap, 'profile-default');
  assert.equal(cell.outcome, 'won');
  assert.match(body.notice, /proxies/);
  assert.ok(body.config && Array.isArray(body.config.profiles));

  // An explicit --cap passes through untouched (measured: casual still wins, t=55.48).
  const capped = cliJson(['check', '--levels', '1', '--profiles', 'casual', '--cap', '240']);
  assert.equal(capped.status, 0, capped.stderr);
  assert.equal(capped.body.results[0].profiles[0].cap, 240);
  assert.equal(capped.body.config.cap, 240);

  // --max-time still works as a separate gate (kid wins level 1 at ~47.5s > 10s).
  const gated = cliJson(['check', '--levels', '1', '--profiles', 'kid', '--max-time', '10']);
  assert.equal(gated.status, 1);
  assert.ok(gated.body.results[0].profiles[0].reasons.some((reason) => reason.startsWith('over-time:')));

  // A passing check exits 0.
  // (casual now needs ~255 s on level 2: the computer keeps building while the one-line bot dawdles.)
  assert.equal(cli(['check', '--levels', '2', '--profiles', 'kid,casual', '--max-time', '300']).status, 0);
});

test('sweep validates override paths with clean usage errors (regression: internal TypeError)', () => {
  const badLeaf = cli(['sweep', '1', '--path', 'links.0', '--values', '1']);
  assert.equal(badLeaf.status, 2);
  assert.match(badLeaf.stderr, /primitive field/);
  assert.doesNotMatch(badLeaf.stderr, /internal error/);

  const corrupt = cli(['sweep', '1', '--path', 'links.0.0', '--values', '1']);
  assert.equal(corrupt.status, 2);
  assert.match(corrupt.stderr, /invalid level definition/);

  const deep = cli(['sweep', '1', '--path', 'towers.e1.troops.x', '--values', '1']);
  assert.equal(deep.status, 2);
  assert.match(deep.stderr, /level-cli:/);

  const withJson = cliJson(['sweep', '1', '--path', 'links.0', '--values', '1']);
  assert.equal(withJson.status, 2);
  assert.ok(withJson.body, 'failures with --json must still emit a JSON envelope');
  assert.equal(withJson.body.error.code, 'usage');
});

test('sweep runs matrices with metadata and gates only via --expect', () => {
  const { status, body, stderr } = cliJson(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4,8', '--profiles', 'kid']);
  assert.equal(status, 0, stderr); // completion exits 0 (regression: any loss used to exit 1)
  assert.ok(body, 'stdout must be valid JSON');
  assert.equal(body.runs.length, 2);
  assert.deepEqual(body.runs.map((run) => run.value), [4, 8]);
  for (const run of body.runs) {
    assert.ok('seed' in run && 'cap' in run && 'timeoutClass' in run && 'timeToFirstAction' in run);
  }
  assert.equal(body.config.path, 'towers.e1.troops');

  // --expect won restores the old all-cells-must-win gating as an opt-in.
  assert.equal(cli(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4,8', '--profiles', 'kid', '--expect', 'won']).status, 0);
  assert.equal(cli(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4,8', '--profiles', 'kid', '--expect', 'stalemate']).status, 1);
});

test('trace emits events and samples and exits 0 on completion', () => {
  const { status, body, stderr } = cliJson(['trace', '1', '--profile', 'kid']);
  assert.equal(status, 0, stderr);
  assert.ok(body, 'stdout must be valid JSON');
  const result = body.results[0];
  assert.ok(Array.isArray(result.events) && result.events.length > 0);
  assert.ok(Array.isArray(result.samples) && result.samples.length > 0);
  // Regression: trace used to exit 1 whenever the run did not win.
  assert.equal(cli(['trace', '1', '--profile', 'casual']).status, 0);
});

test('usage errors exit 2 with a JSON envelope when --json is passed', () => {
  for (const args of [
    ['run', '999'], // unknown level (campaign currently spans ids 1..120)
    ['bogus'], // unknown command
    ['script', '1'], // missing --script
    ['run', '1', '--profile', '--json'], // missing flag value swallowed the next flag
    ['run', '1', '--profile', 'nobody'],
  ]) {
    const proc = cliJson(args);
    assert.equal(proc.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.ok(proc.body, `expected a JSON error envelope for ${args.join(' ')}`);
    assert.equal(proc.body.error.code, 'usage');
    assert.match(proc.stderr, /level-cli:/);
  }
  const missingValue = cli(['run', '1', '--profile', '--json']);
  assert.match(missingValue.stderr, /Missing value for --profile/);
});

test('--output writes the JSON report and bad paths are clean usage errors', () => {
  const file = join(tmpdir(), `level-cli-test-${process.pid}.json`);
  try {
    const proc = cli(['run', '1', '--profile', 'kid', '--output', file]);
    assert.equal(proc.status, 0, proc.stderr);
    assert.ok(existsSync(file));
    const written = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(written.command, 'run');
    assert.equal(written.results[0].levelId, 1);

    const bad = cli(['run', '1', '--output', join(tmpdir(), 'no-such-dir-xyz', 'x.json')]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /Cannot write --output file/);
  } finally {
    rmSync(file, { force: true });
  }
});

test('CLI output is deterministic across identical invocations', () => {
  const args = ['run', '1', '--profile', 'kid', '--trace', '--json'];
  const a = cli(args);
  const b = cli(args);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout, b.stdout);
});

// --- CLI parity plan: P1 player-only script replay + debug-owner mode ---

test('T1: enemy-owner script tapes are rejected loudly before simulation (repro pin)', () => {
  // Repro from the parity plan: this used to exit 0 with the enemy stream opened.
  for (const args of [
    ['script', '1', '--script', '0:e1>n2:enemy', '--cap', '1'],
    ['run', '1', '--script', '0:e1>n2:enemy', '--cap', '1'],
  ]) {
    const proc = cliJson(args);
    assert.equal(proc.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.match(proc.stderr, /player-only/);
    assert.ok(proc.body, 'expected a JSON error envelope');
    assert.equal(proc.body.error.code, 'usage');
    assert.match(proc.body.error.message, /non-player owner/);
  }
});

test('T2: --allow-script-owners is labeled debug and can never serve as winner proof', () => {
  const debug = cliJson(['script', '1', '--script', '0:e1>n2:enemy', '--cap', '1', '--allow-script-owners']);
  assert.equal(debug.status, 0, debug.stderr);
  const result = debug.body.results[0];
  assert.equal(result.debugScriptOwners, true);
  assert.equal(result.parityProof, false);
  assert.equal(result.scriptResults[0].result, 'opened'); // debug tape executes
  assert.equal(debug.body.parityProof, false);
  assert.equal(debug.body.debugOwners, true);
  assert.match(debug.body.notice, /proxies/);

  // The same tape with --expect is refused: debug runs are never winner proof.
  const refused = cli(['script', '1', '--script', '0:e1>n2:enemy', '--cap', '1', '--allow-script-owners', '--expect', 'won']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /winner proof/);

  // Human output carries the DEBUG-OWNERS label.
  const human = cli(['script', '1', '--script', '0:e1>n2:enemy', '--cap', '1', '--allow-script-owners']);
  assert.equal(human.status, 0, human.stderr);
  assert.match(human.stdout, /DEBUG-OWNERS/);

  // A player-only tape is unaffected: parityProof true, no debug marker.
  const clean = cliJson(['script', '1', '--script', '0:p1>n1', '--cap', '5']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.body.results[0].parityProof, true);
  assert.equal(clean.body.results[0].debugScriptOwners, undefined);
});

// --- CLI parity plan: P2 validation instead of silent clamps + parity labels ---

test('T3: out-of-range dt/cap/think/skill are usage errors, never silent clamps', () => {
  for (const args of [
    ['run', '1', '--profile', 'kid', '--cap', '0.001'],
    ['run', '1', '--profile', 'kid', '--cap', '0'],
    ['run', '1', '--profile', 'kid', '--dt', '1'],
    ['run', '1', '--profile', 'kid', '--dt', '0.0001'],
    ['run', '1', '--profile', 'kid', '--dt', '1/60', '--cap', '1/120'],
    ['run', '1', '--profile', 'kid', '--think', '0.001'],
    ['run', '1', '--profile', 'kid', '--skill', '200'],
  ]) {
    const proc = cli(args);
    assert.equal(proc.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.match(proc.stderr, /outside allowed range/);
  }

  // cap == dt is allowed and runs exactly one step — which cannot win.
  const one = cliJson(['run', '1', '--profile', 'kid', '--dt', '1/60', '--cap', '1/60']);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.body.results[0].steps, 1);
  assert.equal(one.body.results[0].outcome, 'timeout');
  assert.equal(one.body.results[0].won, false);
  assert.equal(cli(['run', '1', '--profile', 'kid', '--dt', '1/60', '--cap', '1/60', '--expect', 'won']).status, 1);
});

test('T6: JSON reports carry parity labels and proxy notices', () => {
  const live = cliJson(['run', '1', '--profile', 'kid']);
  assert.equal(live.body.config.parity, 'live');
  assert.match(live.body.notice, /proxies/);
  assert.match(live.body.notice, /do not measure fun or felt frustration/);

  // Value-based: explicitly passing the live value stays 'live'.
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--skill', '30']).body.config.parity, 'live');
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--dt', '1/60']).body.config.parity, 'live');

  // Any deviation is a labeled sensitivity axis, not campaign proof.
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--dt', '1/30']).body.config.parity, 'custom');
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--cap', '100']).body.config.parity, 'custom');
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--skill', '90']).body.config.parity, 'custom');
  assert.equal(cliJson(['run', '1', '--profile', 'kid', '--battles', '1']).body.config.parity, 'custom');

  // check/sweep reports carry the same label.
  assert.equal(cliJson(['check', '--levels', '2', '--profiles', 'kid']).body.config.parity, 'live');
  assert.equal(cliJson(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4', '--profiles', 'kid']).body.config.parity, 'live');
});

// --- CLI parity plan: P3 empty selections and empty scripts never report green ---

test('T4: empty profile selections are usage errors, never vacuous passes', () => {
  // Repro pins: these used to exit 0 with empty results (vacuous green).
  const check = cliJson(['check', '--levels', '2', '--profiles', ',']);
  assert.equal(check.status, 2);
  assert.match(check.stderr, /empty profile selection/);

  const run = cliJson(['run', '1', '--profiles', ',']);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /empty profile selection/);

  // Even with --expect won an empty sweep must not pass vacuously.
  const sweep = cliJson(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4', '--profiles', ',', '--expect', 'won']);
  assert.equal(sweep.status, 2);
  assert.match(sweep.stderr, /empty profile selection/);
});

test('T5: empty scripts are usage errors, never a silent policy fallback', () => {
  // Repro pin: `run 1 --script ''` used to silently run policy mode.
  const emptyValue = cli(['run', '1', '--script', '']);
  assert.equal(emptyValue.status, 2);
  assert.match(emptyValue.stderr, /--script is required/);

  // Repro pin: an empty tape (',') used to be accepted as a completed replay.
  const emptyTape = cli(['script', '1', '--script', ',']);
  assert.equal(emptyTape.status, 2);
  assert.match(emptyTape.stderr, /no actions/);
});

// --- CLI parity plan: P4 --seeds N live-formula seed sampling ---

test('P4: --seeds N samples live-formula seeds across run/check/sweep', () => {
  const run = cliJson(['run', '2', '--profile', 'kid', '--seeds', '2']);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.body.count, 2);
  assert.deepEqual(run.body.results.map((r) => r.seed), [2018, 2115]); // 2*1009 + battles*97
  assert.equal(run.body.config.seeds, 2);
  assert.equal(run.body.config.parity, 'custom'); // N>1 is a seed-sweep sensitivity axis

  // --seeds 1 is exactly the default live config.
  const one = cliJson(['run', '2', '--profile', 'kid', '--seeds', '1']);
  assert.equal(one.body.count, 1);
  assert.equal(one.body.results[0].seed, 2018);
  assert.equal(one.body.config.parity, 'live');

  // check evaluates every sampled seed; rows carry their seed.
  const check = cliJson(['check', '--levels', '2', '--profiles', 'kid', '--seeds', '2']);
  assert.equal(check.status, 0, check.stderr); // measured: kid wins level 2 on both seeds
  assert.equal(check.body.results[0].seeds, 2);
  assert.deepEqual(check.body.results[0].profiles.map((r) => r.seed), [2018, 2115]);

  // sweep multiplies cells by seeds.
  const sweep = cliJson(['sweep', '1', '--path', 'towers.e1.troops', '--values', '4,8', '--profiles', 'kid', '--seeds', '2']);
  assert.equal(sweep.status, 0, sweep.stderr);
  assert.equal(sweep.body.runs.length, 4); // 2 values x 1 profile x 2 seeds

  // Invalid combinations and values are loud errors.
  assert.equal(cli(['run', '2', '--seeds', '2', '--seed', '5']).status, 2);
  assert.equal(cli(['run', '2', '--seeds', '0']).status, 2);
  assert.equal(cli(['run', '2', '--seeds', 'abc']).status, 2);
  assert.equal(cli(['run', '2', '--seed', '5', '--battles', '1']).status, 2);

  // Deterministic across invocations.
  const a = cli(['run', '2', '--profile', 'kid', '--seeds', '2', '--json']);
  const b = cli(['run', '2', '--profile', 'kid', '--seeds', '2', '--json']);
  assert.equal(a.stdout, b.stdout);
});
