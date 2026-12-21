#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Agent-friendly, headless campaign lab. No browser or renderer is started.
// Examples:
//   node tools/level-cli.mjs list
//   node tools/level-cli.mjs run 1 --profile kid --trace --json
//   node tools/level-cli.mjs check --levels 1-40 --profiles kid,casual --json
//   node tools/level-cli.mjs script 1 --script '0:p1>n1,12:n1>n2,24:n2>e1'
//   node tools/level-cli.mjs sweep 1 --path towers.e1.troops --values 4,6,8 --profiles kid,casual
import { writeFileSync } from 'node:fs';
import { LEVELS } from '../src/levels/index.js';
import {
  PROFILES, simulateLevel, summarizeResult,
} from '../src/core/level-runner.js';

const BOOLEAN = new Set(['json', 'trace', 'any', 'fail-fast', 'verbose', 'help', 'allow-script-owners']);
const ALIASES = { j: 'json', p: 'profile', l: 'levels', o: 'output' };
const EXPECTATIONS = new Set(['won', 'lost', 'timeout', 'stalemate', 'slow']);
// Every report that carries friction metrics repeats this label: headless proxies
// never measure fun or felt frustration (docs/research/frustration-metrics.md Part A).
const PROXY_NOTICE = 'Friction metrics (timeToFirstAction, timeToFirstCapture, playerStreamToggles, invalidScriptRate, timeoutClass) are deterministic headless proxies for input friction and stalls only; they do not measure fun or felt frustration — see docs/research/frustration-metrics.md.';

function usage() {
  return `Pip's Pocket Forts — headless level lab

Usage:
  node tools/level-cli.mjs list [--levels 1-5] [--json]
  node tools/level-cli.mjs run <id|all> [--profile kid|all] [--profiles kid,casual]
      [--seed 1009 | --battles 0 | --seeds 3] [--skill 30] [--ai-mode auto|relaxed|tactician]
      [--dt 1/60] [--cap 240] [--think 4] [--stalemate-idle 60]
      [--trace] [--trace-every 5] [--expect won|lost|timeout|stalemate|slow] [--json]
  node tools/level-cli.mjs check [--levels 1-40] [--profiles kid,casual] [--any]
      [--max-losses 2] [--zero-loss-levels 1-5] [--max-time 240] [--cap 420]
      [--seeds 3] [--stalemate-idle 60] [--fail-fast] [--json]
  node tools/level-cli.mjs trace <id> [--profile kid] [--trace-every 5] [--json]
  node tools/level-cli.mjs script <id> --script '0:p1>n1,12:n1>n2,24:n2>e1'
      [--cap 120] [--stalemate-idle 60] [--expect won] [--json]
      [--allow-script-owners]   (debug only: non-player owners, never winner proof)
  node tools/level-cli.mjs sweep <id> --path towers.e1.troops --values 4,6,8
      [--profiles kid,casual] [--seeds 3] [--expect won] [--json]

Levels accept comma/range syntax: 1,3,5-8. Profiles: ${PROFILES.join(', ')} or all.
Script actions are seconds:from>to and are player-only by default, like real touch
input; a ':owner' suffix is rejected unless --allow-script-owners explicitly labels
the run as debug (debugScriptOwners/parityProof:false, and --expect is refused —
debug tapes never count as winner proof). Invalid actions are reported.
--seeds N samples live-formula seeds (battles=0..N-1); N>1 is a sensitivity axis.
Every JSON report carries config.parity: 'live' = exact oracle parity (dt=1/60,
skill=30, aiMode=auto, profile-default cap/think, default seed battles=0); anything
else is 'custom' — a sensitivity axis, never campaign/winner proof.
Ranges are validated, never silently clamped: dt in [1/240, 0.25], cap in [dt, 3600]
(cap == dt runs exactly one step and cannot win), think in [dt, 60], skill in [0, 100].
Empty profile/level selections and empty script tapes are usage errors (exit 2) —
they never report green. Friction metrics (timeToFirstAction, timeToFirstCapture,
playerStreamToggles, invalidScriptRate, timeoutClass) are headless proxies only —
they do not measure fun or felt frustration. timeoutClass splits timeouts into
'stalemate' (no capture for --stalemate-idle seconds, default 60) and 'slow'
(captures still happening).
JSON is stable machine-readable output and includes seed/config metadata per run.
Exit codes: 0 = command completed (and --expect matched, when given);
1 = check gates failed or --expect mismatch; 2 = usage/input error; 3 = internal error.
--output <file> also writes the JSON report to a file. With --json, failures still
print a JSON error envelope on stdout.
Strict campaign gates (kid/casual guards, per-seed winnable) live in
tools/verify-levels.mjs via 'npm run verify' — it uses this same shared runner.`;
}

/** Input/usage failures exit 2; unexpected exceptions exit 3 (see catch below). */
function usageError(message) {
  const error = new Error(message);
  error.isUsage = true;
  return error;
}

function parseArgs(argv) {
  const result = { _: [], set: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      result._.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      result._.push(arg);
      continue;
    }
    const raw = arg.replace(/^--?/, '');
    const [rawKey, inline] = raw.split(/=(.*)/s, 2);
    const key = ALIASES[rawKey] || rawKey;
    if (BOOLEAN.has(key)) {
      result[key] = inline === undefined ? true : inline !== 'false';
      continue;
    }
    const value = inline !== undefined ? inline : argv[++i];
    // Do not swallow a following flag as this flag's value.
    if (value === undefined || (inline === undefined && value.startsWith('--'))) {
      throw usageError(`Missing value for --${key}`);
    }
    if (key === 'set') result.set.push(value);
    else result[key] = value;
  }
  return result;
}

function numberValue(value, fallback, label = 'value') {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value);
  const parsed = text.includes('/') ? text.split('/').map(Number).reduce((a, b) => a / b) : Number(text);
  if (!Number.isFinite(parsed)) throw usageError(`Invalid ${label}: ${value}`);
  return parsed;
}

function seedValue(value) {
  if (value === undefined) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) && String(value).trim() !== '' ? numeric : String(value);
}

/**
 * Live-formula seed list for one level. Default [undefined] lets the runner apply
 * its own default (level.id * 1009, i.e. battles=0) — identical to previous behavior.
 * --seeds N samples battles=0..N-1 (N>1 is a seed-sweep sensitivity axis);
 * --seed/--battles pick a single seed and cannot be combined with --seeds or each
 * other (loud error instead of a silent ignore).
 */
function seedList(args, level) {
  if (args.seeds !== undefined) {
    if (args.seed !== undefined || args.battles !== undefined) {
      throw usageError('--seeds cannot be combined with --seed or --battles');
    }
    const count = numberValue(args.seeds, undefined, 'seeds');
    if (!Number.isInteger(count) || count < 1) throw usageError('--seeds must be an integer >= 1');
    return Array.from({ length: count }, (_, battles) => level.id * 1009 + battles * 97);
  }
  if (args.seed !== undefined && args.battles !== undefined) {
    throw usageError('--seed and --battles are mutually exclusive');
  }
  if (args.seed !== undefined) return [seedValue(args.seed)];
  if (args.battles !== undefined) {
    const battles = numberValue(args.battles, undefined, 'battles');
    if (!Number.isInteger(battles) || battles < 0) throw usageError('--battles must be an integer >= 0');
    return [level.id * 1009 + battles * 97];
  }
  return [undefined]; // runner default: level.id * 1009 (live formula, battles=0)
}

function levelSelection(spec) {
  if (spec === undefined || spec === 'all') return LEVELS.slice();
  const ids = new Set();
  for (const part of String(spec).split(',')) {
    const match = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!match) throw usageError(`Invalid level selection: ${part}`);
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (end < start) throw usageError(`Invalid level range: ${part}`);
    for (let id = start; id <= end; id++) ids.add(id);
  }
  const selected = LEVELS.filter((level) => ids.has(level.id));
  const missing = [...ids].filter((id) => !selected.some((level) => level.id === id));
  if (missing.length) throw usageError(`Unknown level id(s): ${missing.join(', ')}`);
  if (!selected.length) throw usageError('empty level selection');
  return selected;
}

function profileSelection(spec, fallback = ['kid']) {
  if (spec === undefined) return fallback;
  const profiles = String(spec).split(',').map((item) => item.trim()).filter(Boolean);
  if (profiles.includes('all')) return PROFILES.slice();
  const invalid = profiles.filter((profile) => !PROFILES.includes(profile));
  if (invalid.length) throw usageError(`Unknown profile(s): ${invalid.join(', ')}; choose ${PROFILES.join(', ')}`);
  const unique = [...new Set(profiles)];
  // An empty selection must never report green (vacuous pass).
  if (!unique.length) throw usageError(`empty profile selection; choose ${PROFILES.join(', ')} or all`);
  return unique;
}

function scriptValue(value, allowOwners = false) {
  if (!value) throw usageError('--script is required, for example 0:p1>n1,12:n1>n2');
  const actions = String(value).split(/[;,\n]/).map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const match = entry.match(/^([^:]+):([^>]+)>([^:]+?)(?::([^:]+))?$/);
    if (!match) throw usageError(`Invalid script action "${entry}"; expected seconds:from>to[:owner]`);
    return { at: numberValue(match[1], NaN, 'script time'), from: match[2], to: match[3], owner: match[4] || 'player' };
  });
  if (!actions.length) throw usageError('script tape has no actions, for example 0:p1>n1,12:n1>n2');
  if (!allowOwners) {
    // Default script replay is player-only, exactly like real touch input
    // (src/input/GameInput.js hardcodes 'player'). Foreign owners are debug-only
    // and must be explicitly labeled via --allow-script-owners.
    const foreign = actions.find((action) => action.owner !== 'player');
    if (foreign) {
      throw usageError(`script action "${foreign.at}:${foreign.from}>${foreign.to}:${foreign.owner}" has a non-player owner; default script replay is player-only — use --allow-script-owners for labeled debug tapes (never winner proof)`);
    }
  }
  return actions;
}

function parseExpect(args) {
  if (args.expect === undefined) return null;
  const expect = String(args.expect);
  if (!EXPECTATIONS.has(expect)) {
    throw usageError(`Invalid --expect "${args.expect}"; choose ${[...EXPECTATIONS].join(', ')}`);
  }
  return expect;
}

function expectMatches(results, expect) {
  if (expect === null) return true;
  // An empty result set never satisfies an expectation — no vacuous passes.
  if (results.length === 0) return false;
  return results.every((result) => {
    if (expect === 'won') return result.won === true;
    if (expect === 'lost') return result.outcome === 'lost';
    if (expect === 'timeout') return result.outcome === 'timeout';
    return result.timeoutClass === expect; // 'stalemate' | 'slow'
  });
}

function cloneLevel(level) {
  return JSON.parse(JSON.stringify(level));
}

function pathPart(target, part, path) {
  // Towers are arrays in the data files, but agents think in stable tower IDs.
  // Accept both towers.0.troops and towers.p1.troops.
  if (target === null || typeof target !== 'object') {
    throw usageError(`Override path "${path}" walks through a non-object at "${part}"`);
  }
  if (Array.isArray(target) && !/^\d+$/.test(part)) {
    const found = target.find((item) => item && item.id === part);
    if (!found) throw usageError(`Unknown id "${part}" in override path: ${path}`);
    return found;
  }
  const value = target[part];
  if (value === undefined) throw usageError(`Unknown override path: ${path}`);
  return value;
}

function setPath(object, path, value) {
  const parts = path.split('.');
  let target = object;
  for (let i = 0; i < parts.length - 1; i++) target = pathPart(target, parts[i], path);
  const key = parts.at(-1);
  if (target === null || typeof target !== 'object') {
    throw usageError(`Override path "${path}" does not reach an object`);
  }
  if (Array.isArray(target) && !/^\d+$/.test(key)) {
    const found = target.find((item) => item && item.id === key);
    if (!found) throw usageError(`Unknown id "${key}" in override path: ${path}`);
    throw usageError(`Override path must name a field, not an object: ${path}`);
  }
  if (!(key in target)) throw usageError(`Unknown override path: ${path}`);
  // Only primitive leaves may be overridden; replacing an object/array would
  // corrupt the level definition (e.g. --path links.0 used to crash the engine).
  if (target[key] !== null && typeof target[key] === 'object') {
    throw usageError(`Override path must name a primitive field (number/string/boolean), not an object or array: ${path}`);
  }
  target[key] = value;
}

/** Defense in depth: an override must leave a structurally valid level behind. */
function validateLevelShape(level, path) {
  const towersOk = Array.isArray(level.towers) && level.towers.every((tower) => (
    tower && typeof tower === 'object' && typeof tower.id === 'string'
    && typeof tower.owner === 'string' && Number.isFinite(tower.troops)
  ));
  const linksOk = Array.isArray(level.links) && level.links.every((link) => (
    Array.isArray(link) && link.length === 2 && typeof link[0] === 'string' && typeof link[1] === 'string'
  ));
  if (!towersOk || !linksOk) throw usageError(`Override "${path}" produced an invalid level definition`);
}

function commonOptions(args, profile, seed) {
  const dt = numberValue(args.dt, 1 / 60, 'dt');
  // Validate instead of silently clamping: the runner keeps its clamps as a
  // safety net, but the CLI must never rewrite a requested config unannounced.
  if (dt < 1 / 240 || dt > 0.25) {
    throw usageError(`dt ${args.dt} outside allowed range [1/240, 0.25] (live parity is 1/60)`);
  }
  const skill = numberValue(args.skill, 30, 'skill');
  if (skill < 0 || skill > 100) throw usageError(`skill ${args.skill} outside allowed range [0, 100]`);
  const cap = numberValue(args.cap, undefined, 'cap');
  if (cap !== undefined && (cap < dt || cap > 3600)) {
    throw usageError(`cap ${args.cap} outside allowed range [dt=${dt}, 3600]; cap == dt runs exactly one step and cannot win`);
  }
  const thinkEvery = numberValue(args.think, undefined, 'think');
  if (thinkEvery !== undefined && (thinkEvery < dt || thinkEvery > 60)) {
    throw usageError(`think ${args.think} outside allowed range [dt=${dt}, 60]`);
  }
  const stalemateIdle = numberValue(args['stalemate-idle'], undefined, 'stalemate-idle');
  if (stalemateIdle !== undefined && (stalemateIdle < 0 || stalemateIdle > 3600)) {
    throw usageError(`stalemate-idle ${args['stalemate-idle']} outside allowed range [0, 3600]`);
  }
  const allowScriptOwners = Boolean(args['allow-script-owners']);
  return {
    profile,
    seed,
    skill,
    aiMode: args['ai-mode'] || 'auto',
    dt,
    cap,
    thinkEvery,
    stalemateIdle,
    trace: Boolean(args.trace),
    // traceEvery only changes sampling density, never simulation outcomes.
    traceEvery: numberValue(args['trace-every'], 5, 'trace-every'),
    // '' is an error (scriptValue throws), never a silent fallback to policy mode.
    script: args.script === undefined ? undefined : scriptValue(args.script, allowScriptOwners),
    allowScriptOwners,
  };
}

function runLevel(level, profile, args, seed) {
  const options = commonOptions(args, profile, seed);
  // Undefined options must not overwrite runner defaults (e.g. cap, seed).
  for (const key of Object.keys(options)) if (options[key] === undefined) delete options[key];
  return simulateLevel(level, options);
}

/**
 * Parity label for a config: 'live' means exact oracle parity (dt=1/60, skill=30,
 * aiMode=auto, profile-default cap/think, default live-formula seed battles=0).
 * Anything else is a 'custom' sensitivity axis — never campaign/winner proof.
 * trace/trace-every/stalemate-idle/expect/output do not change the simulation and
 * are excluded; --seeds 1 is live, --seeds N>1 is a seed-sweep sensitivity axis.
 */
function parityLabel(args) {
  const dt = numberValue(args.dt, 1 / 60, 'dt');
  const skill = numberValue(args.skill, 30, 'skill');
  const seeds = args.seeds === undefined ? 1 : numberValue(args.seeds, 1, 'seeds');
  const live = dt === 1 / 60 && skill === 30 && (args['ai-mode'] || 'auto') === 'auto'
    && args.cap === undefined && args.think === undefined
    && args.seed === undefined && args.battles === undefined && seeds === 1;
  return live ? 'live' : 'custom';
}

/** Echo of the repro recipe for report headers (parsed values, JSON-safe). */
function configEcho(args, extra = {}) {
  return {
    parity: parityLabel(args),
    dt: numberValue(args.dt, 1 / 60, 'dt'),
    skill: numberValue(args.skill, 30, 'skill'),
    aiMode: args['ai-mode'] || 'auto',
    cap: args.cap === undefined ? 'profile-default' : numberValue(args.cap, undefined, 'cap'),
    thinkEvery: args.think === undefined ? 'profile-default' : numberValue(args.think, undefined, 'think'),
    stalemateIdle: numberValue(args['stalemate-idle'], 60, 'stalemate-idle'),
    seeds: args.seeds === undefined ? 1 : numberValue(args.seeds, 1, 'seeds'),
    seed: args.seeds !== undefined
      ? `level.id*1009+battles*97 (battles=0..${numberValue(args.seeds, 1, 'seeds') - 1})`
      : (args.seed !== undefined
        ? seedValue(args.seed)
        : (args.battles !== undefined ? `level.id*1009+${numberValue(args.battles, 0, 'battles')}*97` : 'level.id*1009')),
    ...extra,
  };
}

function formatSeconds(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(2)}s` : '-';
}

// One compact line of friction proxies. Labeled [proxy]: these signals flag input
// friction and stalls for human playtest follow-up; they are not fun measurements.
function frictionLine(result) {
  const parts = [
    `firstAction=${formatSeconds(result.timeToFirstAction)}`,
    `firstCapture=${formatSeconds(result.timeToFirstCapture)}`,
    `toggles=${result.playerStreamToggles ?? 0}`,
    `lost=${result.lostTowers}`,
    `idle=${result.idleAfterCapture.toFixed(1)}s`,
  ];
  if (result.outcome === 'timeout') parts.push(`class=${result.timeoutClass}`);
  if (result.scriptResults) {
    parts.push(`invalid=${result.invalidScriptActions}/${result.scriptResults.length} (${Math.round((result.invalidScriptRate || 0) * 100)}%)`);
  }
  return `  friction[proxy]: ${parts.join(' ')}`;
}

function printResult(result, verbose = false, showFriction = false) {
  if (result.debugScriptOwners) {
    console.log('  DEBUG-OWNERS tape: non-player owners executed — debug only, never parity/winner proof');
  }
  const status = result.won ? 'WON' : result.phase === 'lost' ? 'LOST' : `TIMEOUT(${result.timeoutClass || '?'})`;
  console.log(`${result.won ? 'PASS' : 'FAIL'} level ${result.levelId} ${result.levelName} [${result.profile}] ${status} ${result.time.toFixed(2)}s lost=${result.lostTowers} captures=${result.captures} idle=${result.idleAfterCapture.toFixed(1)}s`);
  if (showFriction || verbose || !result.won) console.log(frictionLine(result));
  if (verbose || !result.won) {
    console.log(`  towers: ${result.towers.map((tower) => `${tower.id}=${tower.owner}:${tower.troops}`).join(' ')}`);
    console.log(`  streams: ${result.streams.length ? result.streams.map((stream) => `${stream.from}>${stream.to}(${stream.owner})`).join(' ') : 'none'}`);
  }
  if (result.scriptResults) {
    for (const action of result.scriptResults) console.log(`  script ${action.time.toFixed(2)}s ${action.from}>${action.to} (${action.owner}): ${action.result}`);
  }
}

function printTrace(result) {
  printResult(result, true, true);
  for (const event of result.events || []) {
    const detail = event.type === 'stream' ? `${event.owner} ${event.from}>${event.to} ${event.action}` : event.type === 'capture' ? `${event.prev}->${event.by} ${event.tower} troops=${event.troops}` : '';
    console.log(`  ${event.time.toFixed(2)}s ${event.type} ${detail}`);
  }
  for (const sample of result.samples || []) {
    console.log(`  sample ${sample.time.toFixed(2)}s ${sample.phase} groups=${sample.groups} towers=${sample.towers.map((tower) => `${tower.id}:${tower.owner}:${tower.troops}`).join(',')}`);
  }
}

function checkReport(levels, profiles, args) {
  if (!profiles.length) throw usageError('check requires at least one profile');
  const any = Boolean(args.any);
  const maxLosses = numberValue(args['max-losses'], 2, 'max-losses');
  const maxTime = numberValue(args['max-time'], 240, 'max-time');
  const zeroLossIds = new Set(args['zero-loss-levels'] === undefined ? [1, 2, 3, 4, 5] : levelSelection(args['zero-loss-levels']).map((level) => level.id));
  const results = [];
  let failed = 0;
  for (const level of levels) {
    // The sim cap stays at the runner/profile default (a stalemate detector).
    // --max-time is a separate gate and must not be injected as the sim cap.
    // --seeds N samples live-formula seeds; every sampled seed must pass the gates.
    const seeds = seedList(args, level);
    const rows = [];
    let passed = true;
    for (const seed of seeds) {
      const evaluations = profiles.map((profile) => {
        const result = runLevel(level, profile, args, seed);
        const allowedLosses = zeroLossIds.has(level.id) ? 0 : maxLosses;
        const reasons = [];
        if (!result.won) reasons.push(result.phase === 'lost' ? 'lost' : 'timeout');
        if (result.time > maxTime + 1e-6) reasons.push(`over-time:${result.time.toFixed(2)}>${maxTime}`);
        if (result.lostTowers > allowedLosses) reasons.push(`towers-lost:${result.lostTowers}>${allowedLosses}`);
        return { result, allowedLosses, reasons, passed: reasons.length === 0 };
      });
      const seedPassed = any ? evaluations.some((item) => item.passed) : evaluations.every((item) => item.passed);
      if (!seedPassed) passed = false;
      for (const item of evaluations) {
        rows.push({ ...summarizeResult(item.result), allowedLosses: item.allowedLosses, passed: item.passed, reasons: item.reasons });
      }
      if (!args.json) {
        for (const item of evaluations) printResult(item.result, Boolean(args.verbose));
      }
    }
    if (!passed) failed++;
    results.push({
      levelId: level.id,
      levelName: level.name,
      passed,
      mode: any ? 'any' : 'all',
      seeds: seeds.length,
      profiles: rows,
    });
    if (!args.json) {
      const reasons = rows.filter((row) => !row.passed).flatMap((row) => row.reasons);
      console.log(`${passed ? 'PASS' : 'FAIL'} level ${level.id} gate (${any ? 'any' : 'all'} profiles${seeds.length > 1 ? `, ${seeds.length} seeds` : ''})${passed ? '' : ` :: ${reasons.join(', ')}`}`);
    }
    if (!passed && args['fail-fast']) break;
  }
  return {
    command: 'check',
    config: configEcho(args, {
      profiles,
      any,
      maxLosses,
      maxTime,
      zeroLossLevels: [...zeroLossIds].sort((a, b) => a - b),
      singleProfile: profiles.length < 2,
    }),
    notice: PROXY_NOTICE,
    levelCount: levels.length,
    profileCount: profiles.length,
    passed: results.filter((item) => item.passed).length,
    failed,
    results,
  };
}

function sweepReport(level, profiles, args) {
  const path = args.path;
  if (!path) throw usageError('sweep requires --path, for example towers.e1.troops');
  const values = String(args.values || '').split(',').map((value) => numberValue(value, NaN, 'sweep value'));
  if (!values.length || values.some((value) => !Number.isFinite(value))) throw usageError('sweep requires numeric --values, for example 4,6,8');
  if (!profiles.length) throw usageError('sweep requires at least one profile');
  const runs = [];
  for (const value of values) {
    const changed = cloneLevel(level);
    setPath(changed, path, value);
    validateLevelShape(changed, path);
    // --seeds N samples live-formula seeds per (value, profile) cell.
    for (const seed of seedList(args, level)) {
      for (const profile of profiles) {
        const result = runLevel(changed, profile, args, seed);
        runs.push({ value, profile, ...summarizeResult(result) });
        if (!args.json) printResult(result, Boolean(args.verbose));
      }
    }
  }
  if (!runs.length) throw usageError('sweep produced no runs (empty selection)');
  return {
    command: 'sweep',
    levelId: level.id,
    levelName: level.name,
    path,
    values,
    config: configEcho(args, { profiles, path }),
    notice: PROXY_NOTICE,
    runs,
  };
}

function emit(report, args) {
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (args.output) {
    try {
      writeFileSync(args.output, text);
    } catch (error) {
      throw usageError(`Cannot write --output file "${args.output}": ${error.message}`);
    }
  }
  if (args.json) process.stdout.write(text);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._.shift() || (args.help ? 'help' : 'help');
  if (command === 'help' || args.help) {
    console.log(usage());
    return 0;
  }
  if (command === 'list') {
    const levels = levelSelection(args.levels || args._.join(',') || undefined);
    const report = { command: 'list', count: levels.length, levels: levels.map((level) => ({ id: level.id, name: level.name, towers: level.towers.length, links: level.links.length, aiCadence: level.aiCadence })) };
    if (!args.json) for (const level of report.levels) console.log(`${String(level.id).padStart(3)} ${level.name} towers=${level.towers} links=${level.links} cadence=${level.aiCadence}`);
    emit(report, args);
    return 0;
  }
  if (command === 'check') {
    const levels = levelSelection(args.levels || args._.join(',') || undefined);
    const profiles = profileSelection(args.profiles || args.profile, ['kid', 'casual']);
    if (profiles.length < 2) {
      console.error('note: single-profile check is a sensitivity axis, not campaign proof (campaign proof: npm run verify)');
    }
    const report = checkReport(levels, profiles, args);
    emit(report, args);
    return report.failed ? 1 : 0;
  }
  if (command === 'sweep') {
    const id = args._.shift();
    const levels = levelSelection(id);
    if (levels.length !== 1) throw usageError('sweep requires exactly one level id');
    const profiles = profileSelection(args.profiles || args.profile, ['kid', 'casual']);
    const expect = parseExpect(args);
    const report = sweepReport(levels[0], profiles, args);
    emit(report, args);
    const matches = expectMatches(report.runs, expect);
    if (expect !== null && !matches && !args.json) console.log(`EXPECT FAIL sweep level ${report.levelId} ${report.path}: expected ${expect} for every cell`);
    return matches ? 0 : 1;
  }
  if (['run', 'trace', 'script'].includes(command)) {
    const id = args._.shift();
    if (!id) throw usageError(`${command} requires a level id or all`);
    const levels = levelSelection(id);
    const profiles = command === 'script' ? ['script'] : profileSelection(args.profiles || args.profile, ['kid']);
    if (command === 'script' && args.script === undefined) throw usageError('script command requires --script');
    const expect = parseExpect(args);
    const allowOwners = Boolean(args['allow-script-owners']);
    // Pre-scan the tape before any simulation: scriptValue rejects foreign owners
    // unless the debug flag is set; debug tapes can never serve as winner proof.
    let debugTape = false;
    if (args.script !== undefined) {
      const actions = scriptValue(args.script, allowOwners);
      debugTape = actions.some((action) => action.owner !== 'player');
    }
    if (debugTape && expect !== null) {
      throw usageError('--expect cannot be used with a debug-owner tape (--allow-script-owners): debug runs never count as winner proof');
    }
    const results = [];
    for (const level of levels) {
      const seeds = seedList(args, level);
      for (const profile of profiles) {
        for (const seed of seeds) {
          const result = runLevel(level, profile, { ...args, trace: command === 'trace' || args.trace }, seed);
          results.push(result);
          if (!args.json) (command === 'trace' ? printTrace(result) : printResult(result, Boolean(args.verbose), true));
        }
      }
    }
    if (!results.length) throw usageError('no runs executed (empty selection)');
    const debugUsed = results.some((result) => result.debugScriptOwners);
    // Full result objects (not summaries) keep seed/config metadata and
    // scriptResults in JSON output. Config echo carries the parity label.
    const report = {
      command,
      count: results.length,
      config: configEcho(args, { profiles, ...(debugUsed ? { debugOwners: true, parityProof: false } : {}) }),
      notice: PROXY_NOTICE,
      ...(expect ? { expect } : {}),
      ...(debugUsed ? { debugOwners: true, parityProof: false } : {}),
      results,
    };
    emit(report, args);
    const matches = expectMatches(results, expect);
    if (expect !== null && !matches && !args.json) {
      for (const result of results) {
        if (!expectMatches([result], expect)) {
          console.log(`EXPECT FAIL level ${result.levelId} [${result.profile}]: expected ${expect}, got ${result.outcome}${result.timeoutClass ? ` (${result.timeoutClass})` : ''}`);
        }
      }
    }
    return matches ? 0 : 1;
  }
  throw usageError(`Unknown command: ${command}\n\n${usage()}`);
}

try {
  process.exitCode = main();
} catch (error) {
  const argv = process.argv.slice(2);
  const wantsJson = argv.includes('--json') || argv.includes('-j') || argv.some((arg) => arg.startsWith('--json='));
  if (wantsJson) {
    // Machine-readable failure envelope so agents always get valid JSON on stdout.
    process.stdout.write(`${JSON.stringify({
      command: null,
      error: { code: error.isUsage ? 'usage' : 'internal', message: error.message },
    }, null, 2)}\n`);
  }
  process.stderr.write(`level-cli: ${error.isUsage ? '' : 'internal error: '}${error.message}\n`);
  process.exitCode = error.isUsage ? 2 : 3;
}
