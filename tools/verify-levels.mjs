// Headless verification of the game rules and the campaign — the strict oracle.
//
// Run: node tools/verify-levels.mjs   (exit 0 = all checks pass, 1 = any failure, 2 = bad options)
//      npm run verify                 (runs the test suite first)
//
// Two parts:
// 1. Synthetic rule checks (below): stream mechanic, regrowth, capture, win/lose —
//    engine-level unit checks that stay independent of the campaign.
// 2. Campaign oracle: every shipped level x every named profile x sampled live-formula
//    seeds, simulated EXCLUSIVELY by the shared runner (src/core/level-runner.js) —
//    the same core tools/level-cli.mjs uses. The legacy inline policy/simulate route
//    (divergent threat counting, dt=1/30, any-one-profile-wins early break) is retired:
//    it manufactured passes the live game cannot reproduce.
//
// Parity recipe (matches src/main.js): dt=1/60, seed=level.id*1009+battles*97,
// skill=30, aiMode='auto', thinkEvery=profile default, cap=profile default
// (360s/420s — a stalemate detector, never silently lowered). Timeouts are classified
// stalemate vs slow (idleAfterCapture vs --stalemate-idle, default 60s).
//
// Gates (evaluated by evaluateLevelGates in the shared runner):
//   winnable     — every sampled seed has >=1 winning profile (full matrix, no early break)
//   kid-guard    — on --gate-levels (default 1-5, band 1): kid wins with zero tower losses
//   casual-guard — on --gate-levels: casual wins (tower losses reported, not gated)
//
// Options: --seeds N (sample battles=0..N-1, default 1) · --gate-levels 1-5 ·
//   --stalemate-idle 60 · --json (machine-readable report on stdout)
// Env (kept for compatibility): LEVEL=<id> single-level filter · DEBUG=1 cell dumps (stderr).
//
// Rules under test (stream mechanic, like Tower War): drawing a line toggles a stream on that
// link; an active stream dispatches 1 troop per STREAM_INTERVAL until severed or until the
// source tower changes owner; an empty source waits for regrowth.
import {
  createGame, toggleStream, hasStream, step, on,
  MAX_TROOPS, REGROWTH_INTERVAL, STREAM_INTERVAL, PLAYER, ENEMY, NEUTRAL,
} from '../src/core/simulation.js';
import { LEVELS } from '../src/levels/index.js';
import {
  simulateLevel, PROFILES, PROFILE_SETTINGS, evaluateLevelGates, DEFAULT_GATE_LEVELS, summarizeFriction,
} from '../src/core/level-runner.js';

// Proxy label for reports: cell friction metrics never measure fun or frustration.
const PROXY_NOTICE = 'Cell friction metrics (summarizeFriction) are deterministic headless proxies for input friction and stalls only; they do not measure fun or felt frustration — see docs/research/frustration-metrics.md.';

// --- options (parsed before the rule checks so --json can silence human output) ---
function parseOptions() {
  const argValue = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`);
    if (index === -1) return fallback;
    const value = process.argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for --${name}`);
    return value;
  };
  const numberArg = (name, fallback) => {
    const raw = argValue(name, String(fallback));
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`Invalid --${name}: ${raw}`);
    return value;
  };
  const parseLevelSet = (spec) => {
    const ids = new Set();
    for (const part of String(spec).split(',')) {
      const match = part.trim().match(/^(\d+)(?:-(\d+))?$/);
      if (!match) throw new Error(`Invalid level selection: ${part}`);
      const start = Number(match[1]);
      const end = Number(match[2] || match[1]);
      if (end < start) throw new Error(`Invalid level range: ${part}`);
      for (let id = start; id <= end; id++) ids.add(id);
    }
    return [...ids].sort((a, b) => a - b);
  };
  const seeds = Math.floor(numberArg('seeds', 1));
  if (seeds < 1) throw new Error('--seeds must be >= 1');
  return {
    json: process.argv.includes('--json'),
    seedCount: seeds,
    gateLevels: parseLevelSet(argValue('gate-levels', DEFAULT_GATE_LEVELS.join(','))),
    stalemateIdle: Math.max(0, numberArg('stalemate-idle', 60)),
  };
}

let OPTIONS;
try {
  OPTIONS = parseOptions();
} catch (error) {
  process.stderr.write(`verify-levels: ${error.message}\n`);
  process.exit(2);
}
const {
  json: JSON_OUTPUT, seedCount: SEED_COUNT, gateLevels: GATE_LEVELS, stalemateIdle: STALEMATE_IDLE,
} = OPTIONS;

let ruleChecks = 0;
let ruleFailures = 0;
function check(name, cond) {
  ruleChecks++;
  if (!JSON_OUTPUT) console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) ruleFailures++;
}

const run = (g, seconds, dt = 0.1) => { for (let i = 0; i < Math.round(seconds / dt); i++) step(g, dt); };

// Synthetic levels get a dummy unlinked enemy tower so the game doesn't instantly "win".
const lv = (towers, links, { dummy = true } = {}) => ({
  name: 'test',
  towers: dummy ? [...towers, { id: 'dummy-e', x: 0.5, y: 0.5, owner: ENEMY, troops: 1 }] : towers,
  links,
});

// --- rule: drawing a line opens a stream; the first troop leaves immediately, then 1 per second ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 5 }, { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 3 }],
    [['a', 'b']],
  ));
  check('toggle opens a stream', toggleStream(g, 'a', 'b', PLAYER) === 'opened' && hasStream(g, 'a', 'b'));
  let dispatched = 0;
  on(g, 'send', () => { dispatched++; });
  step(g, 1 / 60);
  check('first troop dispatches immediately (5 -> 4, group of 1)',
    g.towers[0].troops === 4 && g.groups.length === 1 && g.groups[0].count === 1 && dispatched === 1);
  run(g, STREAM_INTERVAL + 0.05); // just over 1s more
  check('after ~1s another single troop (4 -> 3, dispatched 2)',
    g.towers[0].troops === 3 && dispatched === 2);
}

// --- rule: drawing the same line again severs the stream ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 }, { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 3 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  let dispatched = 0;
  on(g, 'send', () => { dispatched++; });
  run(g, 2.5);
  const before = dispatched;
  check('toggle again severs', toggleStream(g, 'a', 'b', PLAYER) === 'severed' && !hasStream(g, 'a', 'b'));
  run(g, 3);
  check('severed stream dispatches nothing more', dispatched === before);
}

// --- rule: cannot open a stream from a tower you don't own, to yourself, or to an unlinked tower ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: NEUTRAL, troops: 10 }, { id: 'b', x: 1, y: 0, owner: PLAYER, troops: 10 }, { id: 'c', x: 0.5, y: 1, owner: NEUTRAL, troops: 1 }],
    [['a', 'b']],
  ));
  check('cannot open from enemy/neutral tower', toggleStream(g, 'a', 'b', PLAYER) === false);
  check('cannot open to unlinked tower', toggleStream(g, 'b', 'c', PLAYER) === false);
  check('cannot open a line to itself', toggleStream(g, 'b', 'b', PLAYER) === false);
  check('no streams were created', g.streams.length === 0);
}

// --- rule: an empty source waits; the regrown troop is dispatched immediately ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 1 }, { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 50 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  step(g, 1 / 60); // dispatches the only troop
  check('last troop leaves (1 -> 0)', g.towers[0].troops === 0 && g.groups.length === 1);
  run(g, REGROWTH_INTERVAL - 0.2); // not yet regrown
  check('empty source dispatches nothing', g.groups.length === 1);
  run(g, 0.5); // regrowth +1 at 2s -> stream dispatches it at once
  check('regrown troop is sent immediately (a stays 0, +1 group)',
    g.towers[0].troops === 0 && g.groups.length === 2);
}

// --- rule: regrowth +1 per 2s, capped at 99 ---
{
  const g = createGame(lv([{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 5 }], []));
  step(g, REGROWTH_INTERVAL);
  check('regrowth: +1 after 2s', g.towers[0].troops === 6);
  g.towers[0].troops = MAX_TROOPS;
  step(g, 10);
  check(`regrowth capped at ${MAX_TROOPS}`, g.towers[0].troops === MAX_TROOPS);
}

// --- rule: a stream whittles a stronger defender down until capture (1:1 per arrival) ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 40 }, { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 6 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  run(g, 120, 0.05);
  check('trickle stream eventually captures (40 vs 6 + regrowth)', g.towers[1].owner === PLAYER);
}

// --- rule: a too-weak stream only whittles the defender ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 3 }, { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 20 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  run(g, 30, 0.05);
  const b = g.towers[1];
  check('weak stream fails but whittles (20 + regrowth - 3 arrivals)',
    b.owner === ENEMY && b.troops < 20 + 15 - 3 && b.troops > 0);
}

// --- rule: reinforcing your own tower adds troops ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 }, { id: 'b', x: 1, y: 0, owner: PLAYER, troops: 2 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  run(g, 20, 0.05);
  const b = g.towers[1];
  check('reinforce stream adds troops to own tower', b.owner === PLAYER && b.troops > 2);
}

// --- rule: capturing the source tower severs its outgoing streams ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 }, { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 3 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'a', 'b', PLAYER);
  g.towers[0].owner = ENEMY; // simulate capture of the source
  step(g, 0.1);
  check('captured source loses its streams', g.streams.length === 0);
}

// --- rule: capturing the last enemy tower wins ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 40 }, { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 3 }],
    [['a', 'b']],
    { dummy: false },
  ));
  let won = false;
  on(g, 'win', () => { won = true; });
  toggleStream(g, 'a', 'b', PLAYER);
  run(g, 120, 0.05);
  check('capturing last enemy tower -> win event + phase', g.phase === 'won' && won);
}

// --- rule: losing your last tower loses ---
{
  const g = createGame(lv(
    [{ id: 'a', x: 0, y: 0, owner: PLAYER, troops: 2 }, { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 30 }],
    [['a', 'b']],
  ));
  toggleStream(g, 'b', 'a', ENEMY); // enemy line drains onto the player's last tower
  run(g, 60, 0.05);
  check('losing last player tower -> phase lost', g.phase === 'lost');
}

// --- campaign oracle: strict live parity on the shared runner ---
// Simulation comes only from simulateLevel (src/core/level-runner.js). No inline
// policy, no divergent dt, no any-one-profile early break, no cap injection.
const DT = 1 / 60; // live parity with src/main.js
const SKILL = 30;
const AI_MODE = 'auto';

const gridChar = (cell) => (cell.won ? 'W' : cell.outcome === 'lost' ? 'L' : cell.timeoutClass === 'stalemate' ? 'S' : 't');

const campaign = [];
const totals = { cells: 0, wins: 0, losses: 0, stalemates: 0, slow: 0 };

if (!JSON_OUTPUT) {
  console.log('\ncampaign oracle — shared runner (src/core/level-runner.js), live parity');
  console.log(`config: dt=1/60 · seed=level.id*1009+battles*97 (battles=0..${SEED_COUNT - 1}) · skill=${SKILL} · aiMode=${AI_MODE} · caps=profile defaults (${PROFILE_SETTINGS.rush.cap}s/${PROFILE_SETTINGS.kid.cap}s) · stalemateIdle=${STALEMATE_IDLE}s`);
  console.log(`profiles: ${PROFILES.join(' ')}  (W=win L=lost S=stalemate t=slow-timeout)`);
  console.log(`gates: winnable (every sampled seed) · kid-guard + casual-guard on levels ${GATE_LEVELS.join(',')}`);
  console.log('notice: cell friction metrics are headless proxies — they do not measure fun or felt frustration');
}

for (const level of LEVELS) {
  if (process.env.LEVEL && level.id !== Number(process.env.LEVEL)) continue;
  const cells = [];
  const grids = [];
  for (let battles = 0; battles < SEED_COUNT; battles++) {
    const seed = level.id * 1009 + battles * 97; // live formula (src/main.js)
    const seedCells = [];
    for (const profile of PROFILES) {
      // Full matrix, no early break: every named profile runs on every sampled seed.
      const cell = simulateLevel(level, {
        profile, seed, dt: DT, skill: SKILL, aiMode: AI_MODE, stalemateIdle: STALEMATE_IDLE,
      });
      cells.push(cell);
      seedCells.push(cell);
      if (process.env.DEBUG) console.error('DEBUG', JSON.stringify(summarizeFriction(cell)));
    }
    grids.push({ seed, grid: seedCells.map(gridChar).join(''), winners: seedCells.filter((cell) => cell.won).length });
  }
  for (const cell of cells) {
    totals.cells++;
    if (cell.won) totals.wins++;
    else if (cell.outcome === 'lost') totals.losses++;
    else if (cell.timeoutClass === 'stalemate') totals.stalemates++;
    else totals.slow++;
  }
  const evaluation = evaluateLevelGates(level, cells, { gateLevels: GATE_LEVELS });
  campaign.push({ level, cells, grids, evaluation });
  if (!JSON_OUTPUT) {
    const failed = evaluation.criteria.filter((criterion) => !criterion.pass);
    const status = evaluation.passed
      ? 'PASS'
      : `FAIL ${failed.map((criterion) => `${criterion.id}(${criterion.detail})`).join(' ')}`;
    const gridText = grids.map((g) => g.grid).join(' ');
    const seedText = SEED_COUNT > 1 ? `seeds=${grids.map((g) => g.seed).join(',')}` : `seed=${grids[0].seed}`;
    const winnersText = grids.map((g) => `${g.winners}/${PROFILES.length}`).join(',');
    console.log(`  ${String(level.id).padStart(3)} ${gridText}  ${seedText}  winners=${winnersText}  ${status}`);
  }
}

const failing = campaign.filter((entry) => !entry.evaluation.passed);
// A level filter that matches nothing must never report a vacuous pass.
if (process.env.LEVEL && campaign.length === 0) {
  process.stderr.write(`verify-levels: LEVEL=${process.env.LEVEL} matched no campaign level\n`);
  process.exit(2);
}
const failedCriteria = {};
for (const entry of failing) {
  for (const criterion of entry.evaluation.criteria) {
    if (criterion.pass) continue;
    (failedCriteria[criterion.id] || (failedCriteria[criterion.id] = [])).push(entry.level.id);
  }
}
const summary = {
  levels: campaign.length,
  cells: totals.cells,
  wins: totals.wins,
  losses: totals.losses,
  timeouts: totals.stalemates + totals.slow,
  stalemates: totals.stalemates,
  slow: totals.slow,
  failingLevels: failing.map((entry) => entry.level.id),
  failedCriteria,
  ruleChecks,
  ruleFailures,
  passed: ruleFailures === 0 && failing.length === 0,
};

if (JSON_OUTPUT) {
  process.stdout.write(`${JSON.stringify({
    tool: 'verify-levels',
    notice: PROXY_NOTICE,
    config: {
      parity: 'live',
      dt: DT,
      seedFormula: 'level.id*1009 + battles*97',
      battles: Array.from({ length: SEED_COUNT }, (_, i) => i),
      skill: SKILL,
      aiMode: AI_MODE,
      caps: 'profile-default',
      thinkEvery: 'profile-default',
      profiles: PROFILES,
      gateLevels: GATE_LEVELS,
      stalemateIdle: STALEMATE_IDLE,
    },
    rules: { passed: ruleChecks - ruleFailures, failed: ruleFailures },
    levels: campaign.map((entry) => ({
      levelId: entry.level.id,
      levelName: entry.level.name,
      grids: entry.grids,
      winners: entry.evaluation.winners,
      passed: entry.evaluation.passed,
      criteria: entry.evaluation.criteria,
      cells: entry.cells.map(summarizeFriction),
    })),
    summary,
  }, null, 2)}\n`);
} else {
  console.log(`\nSUMMARY: ${summary.levels} levels · ${summary.cells} cells · wins ${summary.wins} · losses ${summary.losses} · timeouts ${summary.timeouts} (stalemate ${summary.stalemates}, slow ${summary.slow}) · rule checks ${ruleChecks - ruleFailures}/${ruleChecks}`);
  if (summary.passed) {
    console.log(`All checks passed (${summary.levels} level(s) at live parity).`);
  } else {
    console.log(`FAIL: ${failing.length}/${summary.levels} level(s) failing${ruleFailures ? ` · ${ruleFailures} rule check(s) failing` : ''}`);
    for (const [id, ids] of Object.entries(failedCriteria)) console.log(`  ${id}: L${ids.join(', L')}`);
    console.log('Strict live-parity gates: report these to the level-balance owner; do not weaken gates to go green.');
  }
}
// exitCode (not process.exit) so a large --json report on a pipe is fully flushed.
process.exitCode = summary.passed ? 0 : 1;
