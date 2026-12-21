// SPDX-License-Identifier: MIT
// Bot oracle for "Pip's challenge" goals (R12): every assigned goal must be
// achievable (win + goal met in the SAME battle) by at least one bot profile.
//
// Run: node tools/verify-goals.mjs [--levels 21-60] [--seeds 2] [--json] [--write]
//   exit 0 = every assigned goal achievable, 1 = some goal is not.
//   --write  prints a GOAL_SALT map (re-rolled goal types) to paste into src/core/goals.js.
// Parity recipe as tools/verify-levels.mjs: dt=1/60, seed=id*1009+battles*97, skill 30.
import { LEVELS } from '../src/levels/index.js';
import { on, toggleStream, canReach, hasStream, linkKind, PLAYER } from '../src/core/simulation.js';
import { simulateLevel, PROFILES } from '../src/core/level-runner.js';
import { assignGoal, createGoalTracker, FIRST_GOAL_LEVEL } from '../src/core/goals.js';

/** Goal-aware opening move: open ONE stream that serves the goal, if possible. */
function aim(game, goal) {
  if (goal.type === 'rescue') {
    const source = game.towers.find((tower) => tower.owner === PLAYER && canReach(game, tower.id, goal.target));
    if (source && !hasStream(game, source.id, goal.target)) toggleStream(game, source.id, goal.target, PLAYER);
    return;
  }
  if (goal.kind === 'air') {
    // First take the balloon fort (a reachable grey one), then drop troops from it.
    const balloon = game.towers.find((tower) => tower.special === 'balloon');
    if (balloon && balloon.owner !== PLAYER) {
      const source = game.towers.find((tower) => tower.owner === PLAYER && canReach(game, tower.id, balloon.id));
      if (source && !hasStream(game, source.id, balloon.id)) toggleStream(game, source.id, balloon.id, PLAYER);
      return;
    }
  }
  for (const from of game.towers) {
    if (from.owner !== PLAYER || from.troops < (goal.kind === 'air' ? 2 : 4)) continue;
    for (const to of game.towers) {
      if (to.owner === PLAYER || !canReach(game, from.id, to.id) || linkKind(game, from.id, to.id) !== goal.kind) continue;
      if (!hasStream(game, from.id, to.id)) toggleStream(game, from.id, to.id, PLAYER);
      return;
    }
  }
}

/**
 * Try every profile x seed; report which of them win AND meet the goal.
 * @param {object} level
 * @param {object} goal
 * @param {{seeds?: number, profiles?: string[]}} [options]
 */
export function goalOracle(level, goal, options = {}) {
  const seeds = options.seeds ?? 1;
  const profiles = options.profiles ?? PROFILES;
  const achievedBy = [];
  let wins = 0;
  let runs = 0;
  // A goal-aware child (and bot) for `rescue` opens the very first stream at the grey fort.
  // `use` bots likewise aim a stream over the bridge/tunnel (or out of the balloon fort) once they can.
  const openers = goal.type === 'rescue' || goal.type === 'use' ? [false, true] : [false];
  for (const opener of openers) for (const profile of profiles) {
    for (let battle = 0; battle < seeds; battle++) {
      const tracker = createGoalTracker(goal);
      const result = simulateLevel(level, {
        profile,
        seed: level.id * 1009 + battle * 97,
        onGame: (game) => {
          on(game, 'capture', (event) => tracker.onCapture(event));
          if (opener) aim(game, goal);
        },
        onStep: (game) => {
          tracker.tick(game);
          if (opener && goal.type === 'use' && Math.abs(game.time - Math.round(game.time)) < 1 / 120) aim(game, goal);
        },
      });
      runs++;
      if (result.won) wins++;
      if (tracker.result(result.won, result.time)) achievedBy.push(`${opener ? 'aim+' : ''}${profile}#${battle}`);
    }
  }
  return { levelId: level.id, goal, runs, wins, achievedBy, ok: achievedBy.length > 0 };
}

/** Find the smallest re-roll (salt) whose goal passes the oracle. */
export function findWorkingSalt(level, options = {}) {
  for (let salt = 0; salt < 12; salt++) {
    const goal = assignGoal(level, salt);
    if (goal && goalOracle(level, goal, options).ok) return { salt, goal };
  }
  return null;
}

function parseArgs(argv) {
  const value = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i === -1 ? fallback : argv[i + 1]; };
  const range = String(value('levels', `${FIRST_GOAL_LEVEL}-${LEVELS.length}`)).split('-').map(Number);
  return { from: range[0], to: range[1] ?? range[0], seeds: Math.max(1, Number(value('seeds', 1))), json: argv.includes('--json'), write: argv.includes('--write') };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rows = [];
  const salts = {};
  for (const level of LEVELS) {
    if (level.id < args.from || level.id > args.to) continue;
    const goal = assignGoal(level);
    if (!goal) continue;
    const row = goalOracle(level, goal, { seeds: args.seeds });
    if (!row.ok && args.write) {
      const found = findWorkingSalt(level, { seeds: args.seeds });
      if (found) { salts[level.id] = found.salt; row.rerolled = found; }
    }
    rows.push(row);
  }
  const byType = {};
  for (const row of rows) {
    const bucket = (byType[row.goal.type] ||= { total: 0, ok: 0 });
    bucket.total++;
    if (row.ok) bucket.ok++;
  }
  const failed = rows.filter((row) => !row.ok);
  if (args.json) console.log(JSON.stringify({ levels: rows.length, failed: failed.map((r) => ({ id: r.levelId, goal: r.goal, rerolled: r.rerolled })), byType, salts }, null, 2));
  else {
    console.log(`goal oracle: ${rows.length - failed.length}/${rows.length} levels achievable`, JSON.stringify(byType));
    for (const row of failed) console.log(`  FAIL level ${row.levelId} ${JSON.stringify(row.goal)} wins=${row.wins}/${row.runs}${row.rerolled ? ` -> salt ${row.rerolled.salt} ${JSON.stringify(row.rerolled.goal)}` : ''}`);
    if (args.write) console.log('GOAL_SALT =', JSON.stringify(salts));
  }
  process.exit(failed.length && !args.write ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
