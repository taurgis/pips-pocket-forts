// SPDX-License-Identifier: MIT
// Headless, deterministic level runner shared by the agent CLI and tests.
// No DOM, canvas, renderer, or browser APIs are imported here.
//
// Friction metrics (timeToFirstAction, timeToFirstCapture, playerStreamToggles,
// invalidScriptActions/invalidScriptRate, timeoutClass) are deterministic headless
// PROXIES for input friction and stalls. They never measure fun or felt frustration,
// which only human playtests can assess (docs/research/frustration-metrics.md Part A).
import {
  createGame, toggleStream, hasStream, step, on,
  PLAYER, NEUTRAL, ENEMY_OWNERS, isEnemy,
} from './simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from './adaptive-ai.js';
import { createPlayerModel, getDifficulty } from './player-model.js';

export const PROFILES = Object.freeze(['rush', 'aggressive', 'defensive', 'careful', 'kid', 'casual']);

// `kid` is a slow but competent child. `casual` is deliberately simpler: one line,
// no defensive micro and no helper reinforcement. The latter catches false positives
// from a verifier that only proves a perfect player can win.
export const PROFILE_SETTINGS = Object.freeze({
  rush: { minTroops: 2, maxLines: 4, sourceLines: 2, enemyFactor: 0.4, thinkEvery: 0.25, cap: 360, defend: false, sustain: true, reinforce: true },
  aggressive: { minTroops: 4, maxLines: 3, sourceLines: 2, enemyFactor: 0.65, thinkEvery: 0.5, cap: 360, defend: true, sustain: true, reinforce: true },
  defensive: { minTroops: 10, maxLines: 2, sourceLines: 2, enemyFactor: 0.85, thinkEvery: 0.5, cap: 360, defend: true, sustain: true, reinforce: true },
  careful: { minTroops: 12, maxLines: 1, sourceLines: 1, enemyFactor: 1.1, thinkEvery: 0.75, cap: 360, defend: true, sustain: true, reinforce: true },
  kid: { minTroops: 6, maxLines: 2, sourceLines: 1, enemyFactor: 0.75, thinkEvery: 4, cap: 420, defend: false, sustain: true, reinforce: true },
  casual: { minTroops: 8, maxLines: 1, sourceLines: 1, enemyFactor: 1, thinkEvery: 6, cap: 420, defend: false, sustain: false, reinforce: false },
});

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Timeout classification: a cap hit with no capture for at least `stalemateIdle`
 * seconds is a `stalemate` (no recent progress); otherwise `slow` (captures were
 * still happening recently). Non-timeout outcomes classify as null. This is a
 * stall detector, not a frustration measure — a bot cannot rage-quit.
 */
export function classifyTimeout(outcome, idleAfterCapture, stalemateIdle = 60) {
  if (outcome !== 'timeout') return null;
  return idleAfterCapture >= stalemateIdle ? 'stalemate' : 'slow';
}

/** Round for compact reports; non-finite/missing values become null (JSON-safe). */
function roundTo(value, decimals) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function profileSettings(profile) {
  return PROFILE_SETTINGS[profile] || PROFILE_SETTINGS.kid;
}

export function linked(game, id) {
  const out = [];
  for (const link of game.links) {
    const other = link.a === id ? link.b : link.b === id ? link.a : null;
    if (other != null) out.push(game.towers.find((tower) => tower.id === other));
  }
  return out.filter(Boolean);
}

function incomingByTarget(game, predicate) {
  const map = new Map();
  for (const group of game.groups) {
    if (!predicate(group)) continue;
    map.set(group.to, (map.get(group.to) || 0) + group.count);
  }
  return map;
}

/** A deterministic stream-only player policy. It never edits troops or ownership. */
export function policy(game, mode = 'kid') {
  const cfg = profileSettings(mode);
  const inEnemy = incomingByTarget(game, (group) => group.owner !== PLAYER && isEnemy(group.owner));
  const myStreams = (id) => game.streams.filter((stream) => stream.from === id && stream.owner === PLAYER);
  const tower = (id) => game.towers.find((item) => item.id === id);
  const attacked = (item) => (inEnemy.get(item.id) || 0) > 0;

  // Competent profiles defend first. Kid/casual intentionally do not micro-defend.
  if (cfg.defend) {
    for (const item of game.towers) {
      if (item.owner !== PLAYER || !attacked(item)) continue;
      for (const stream of myStreams(item.id)) {
        if (tower(stream.to)?.owner !== PLAYER) toggleStream(game, stream.from, stream.to, PLAYER);
      }
      const helpers = linked(game, item.id)
        .filter((source) => source.owner === PLAYER && source.id !== item.id && source.troops >= 3
          && !attacked(source) && !hasStream(game, source.id, item.id) && myStreams(source.id).length < 2)
        .sort((a, b) => b.troops - a.troops);
      for (const source of helpers.slice(0, 3)) toggleStream(game, source.id, item.id, PLAYER);
    }
  }

  const candidates = [];
  for (const target of game.towers) {
    if (target.owner === PLAYER) continue;
    const sources = linked(game, target.id)
      .filter((source) => source.owner === PLAYER && source.troops >= cfg.minTroops
        && (target.owner === NEUTRAL ? !attacked(source) : true));
    // Owned Balloon Treehouses can sky-drop troops onto ANY enemy or neutral fort.
    for (const source of game.towers) {
      if (source.owner !== PLAYER || source.special !== 'balloon' || source.id === target.id) continue;
      if (source.troops < cfg.minTroops || sources.some((entry) => entry.id === source.id)) continue;
      if (target.owner === NEUTRAL && attacked(source)) continue;
      sources.push(source);
    }
    sources.sort((a, b) => b.troops - a.troops);
    if (!sources.length) continue;
    const available = sources.reduce((sum, source) => sum + source.troops, 0);
    if (target.owner === NEUTRAL) {
      candidates.push({ to: target, sources, key: target.troops <= 12 ? target.troops : 500 + target.troops });
    } else if (available >= target.troops * cfg.enemyFactor) {
      candidates.push({ to: target, sources, key: 200 + target.troops });
    }
  }
  candidates.sort((a, b) => a.key - b.key || (a.to.id < b.to.id ? -1 : 1));
  const desired = candidates[0] || null;
  const attackLines = (id) => game.streams.filter((stream) => (
    stream.from === id && stream.owner === PLAYER && tower(stream.to)?.owner !== PLAYER
  )).length;

  // Recall empty or obsolete lines. A stream is toggled through the real game rule.
  for (const stream of game.streams.slice()) {
    if (stream.owner !== PLAYER) continue;
    const to = tower(stream.to);
    const from = tower(stream.from);
    if (!from || !to) continue;
    if (to.owner !== PLAYER && from.troops < 2) toggleStream(game, stream.from, stream.to, PLAYER);
    else if (to.owner === PLAYER && from.troops < 8 && !attacked(to)) toggleStream(game, stream.from, stream.to, PLAYER);
    else if (from.owner === PLAYER && to.owner === PLAYER && !attacked(to) && to.troops >= from.troops - 2) {
      toggleStream(game, stream.from, stream.to, PLAYER);
    }
  }

  if (desired) {
    const ready = desired.sources.filter((source) => attackLines(source.id) === 0
      && myStreams(source.id).length < cfg.sourceLines);
    let lines = desired.sources.filter((source) => hasStream(game, source.id, desired.to.id)).length;
    for (const source of ready) {
      if (lines >= cfg.maxLines) break;
      if (!hasStream(game, source.id, desired.to.id)) {
        toggleStream(game, source.id, desired.to.id, PLAYER);
        lines++;
      }
    }

    // Sustaining a push is a learned skill; casual players do not do this automatically.
    if (cfg.sustain) {
      for (const source of desired.sources) {
        if (!hasStream(game, source.id, desired.to.id) || source.troops > desired.to.troops + 4) continue;
        const helpers = linked(game, source.id).filter((helper) => (
          helper.owner === PLAYER && helper.id !== source.id && helper.troops > source.troops + 4
          && !attacked(helper) && myStreams(helper).length < cfg.sourceLines && attackLines(helper.id) === 0
          && !hasStream(game, helper.id, source.id)
        )).sort((a, b) => b.troops - a.troops);
        if (helpers.length) toggleStream(game, helpers[0].id, source.id, PLAYER);
      }
    }
  }

  if (cfg.reinforce && (!desired || mode === 'defensive')) {
    let from = null;
    for (const item of game.towers) {
      if (item.owner === PLAYER && myStreams(item.id).length === 0 && (!from || item.troops > from.troops)) from = item;
    }
    if (from && from.troops >= 6) {
      const own = linked(game, from.id).filter((item) => item.owner === PLAYER && item.troops < from.troops - 2);
      if (own.length) {
        own.sort((a, b) => a.troops - b.troops);
        if (!hasStream(game, from.id, own[0].id)) toggleStream(game, from.id, own[0].id, PLAYER);
      }
    }
  }
}

function cleanScript(script) {
  if (!Array.isArray(script)) return [];
  return script.map((action, index) => {
    if (Array.isArray(action)) return { at: Math.max(0, finiteOr(action[0], 0)), from: action[1], to: action[2], owner: action[3] || PLAYER, index };
    return {
      at: Math.max(0, finiteOr(action.at, 0)),
      from: action.from,
      to: action.to,
      owner: action.owner || PLAYER,
      index,
    };
  }).filter((action) => action.from && action.to).sort((a, b) => a.at - b.at || a.index - b.index);
}

function snapshot(game) {
  return {
    time: game.time,
    phase: game.phase,
    towers: game.towers.map((tower) => ({ id: tower.id, owner: tower.owner, troops: tower.troops })),
    streams: game.streams.map((stream) => ({ from: stream.from, to: stream.to, owner: stream.owner })),
    groups: game.groups.length,
  };
}

/**
 * Simulate one level with a policy or an explicit timed input script.
 * Options: profile, seed, skill, aiMode, dt, cap, thinkEvery, trace, traceEvery,
 * script, onGame(game) / onStep(game) observer hooks (read-only, e.g. goal oracle), stalemateIdle (seconds without a capture before a timeout classifies as
 * 'stalemate' instead of 'slow'; default 60), allowScriptOwners (debug only;
 * default false).
 * Script replay is player-only by default — the same toggleStream rules as real
 * touch input (src/input/GameInput.js hardcodes 'player'). A tape containing a
 * non-player owner throws before any step runs, unless allowScriptOwners is true;
 * such debug runs are marked debugScriptOwners and parityProof:false and must
 * never be used as parity/winner evidence.
 * The returned object is JSON-safe and contains no live game references.
 * Friction fields are headless proxies, not measures of fun or felt frustration.
 */
export function simulateLevel(level, options = {}) {
  const profile = PROFILES.includes(options.profile) ? options.profile : 'kid';
  const cfg = profileSettings(profile);
  const dt = clamp(finiteOr(options.dt, 1 / 60), 1 / 240, 0.25);
  const cap = clamp(finiteOr(options.cap, cfg.cap), dt, 3600);
  const thinkEvery = clamp(finiteOr(options.thinkEvery, cfg.thinkEvery), dt, 60);
  const seed = options.seed ?? (level.id * 1009);
  const skill = clamp(finiteOr(options.skill, 30), 0, 100);
  const aiMode = options.aiMode || 'auto';
  const script = cleanScript(options.script);
  const useScript = Array.isArray(options.script);
  const allowScriptOwners = options.allowScriptOwners === true;
  if (useScript && !allowScriptOwners) {
    // Default script replay is player-only, matching real input (GameInput.js).
    // Reject foreign owners before any simulation step — loud, never silent.
    const foreign = script.find((action) => action.owner !== PLAYER);
    if (foreign) {
      throw new Error(`script action #${foreign.index} (${foreign.from}>${foreign.to}) has owner "${foreign.owner}"; default script replay is player-only — pass allowScriptOwners: true for labeled debug tapes`);
    }
  }
  const debugScriptOwners = useScript && allowScriptOwners && script.some((action) => action.owner !== PLAYER);
  const trace = Boolean(options.trace);
  const traceEvery = clamp(finiteOr(options.traceEvery, 5), dt, 120);
  const stalemateIdle = clamp(finiteOr(options.stalemateIdle, 60), 0, 3600);
  const game = createGame(level);
  if (typeof options.onGame === 'function') options.onGame(game);
  const ai = createAdaptiveAI({ seed });
  const difficulty = getDifficulty(createPlayerModel({ skill }), aiMode);
  const events = [];
  const samples = [];
  const scriptResults = [];
  let lostTowers = 0;
  let captures = 0;
  let lastCaptureAt = 0;
  // Friction proxies — tracked on every run, not only under trace.
  let firstPlayerActionAt = null;
  let firstCaptureAt = null;
  let playerStreamToggles = 0;
  let policyTimer = 0;
  let nextSample = 0;
  let scriptIndex = 0;
  let steps = 0;
  let maxGroups = 0;

  on(game, 'stream', (event) => {
    if (event.owner === PLAYER) {
      playerStreamToggles++;
      if (firstPlayerActionAt === null) firstPlayerActionAt = game.time;
    }
    if (!trace) return;
    events.push({ time: game.time, type: 'stream', from: event.from, to: event.to, owner: event.owner, action: event.action });
  });
  on(game, 'capture', (event) => {
    if (event.prev === PLAYER && event.by !== PLAYER) lostTowers++;
    if (event.by === PLAYER && event.prev !== PLAYER) {
      captures++;
      if (firstCaptureAt === null) firstCaptureAt = game.time;
    }
    lastCaptureAt = game.time;
    if (trace) events.push({ time: game.time, type: 'capture', tower: event.tower.id, by: event.by, prev: event.prev, troops: event.tower.troops });
  });
  on(game, 'win', () => { if (trace) events.push({ time: game.time, type: 'win' }); });
  on(game, 'lose', () => { if (trace) events.push({ time: game.time, type: 'lose' }); });

  while (game.phase === 'playing' && game.time < cap) {
    if (useScript) {
      while (scriptIndex < script.length && script[scriptIndex].at <= game.time + 1e-9) {
        const action = script[scriptIndex++];
        const result = toggleStream(game, action.from, action.to, action.owner);
        scriptResults.push({ ...action, result: result || 'invalid', time: game.time });
      }
    } else {
      policyTimer += dt;
      if (policyTimer + 1e-9 >= thinkEvery) {
        policyTimer = 0;
        policy(game, profile);
      }
    }

    // Keep the same order as the live game: simulation, then the legal stream AI.
    step(game, dt);
    stepAdaptiveAI(game, ai, dt, difficulty);
    steps++;
    if (typeof options.onStep === 'function') options.onStep(game);
    maxGroups = Math.max(maxGroups, game.groups.length);
    if (trace && game.time + 1e-9 >= nextSample) {
      samples.push(snapshot(game));
      nextSample += traceEvery;
    }
  }

  const final = snapshot(game);
  const outcome = game.phase === 'playing' ? 'timeout' : game.phase;
  const idleAfterCapture = Math.max(0, game.time - lastCaptureAt);
  // Script-mode input quality: invalid actions are mistap proxies, not confusion proof.
  const invalidScriptActions = useScript ? scriptResults.filter((row) => row.result === 'invalid').length : undefined;
  return {
    levelId: level.id,
    levelName: level.name,
    profile: useScript ? 'script' : profile,
    seed,
    skill,
    aiMode,
    dt,
    thinkEvery: useScript ? null : thinkEvery,
    cap,
    stalemateIdle,
    steps,
    phase: game.phase,
    outcome,
    // Stall classification for timeouts: 'stalemate' (no capture for >= stalemateIdle
    // seconds) vs 'slow' (captures were still happening). Null for won/lost.
    timeoutClass: classifyTimeout(outcome, idleAfterCapture, stalemateIdle),
    won: game.phase === 'won',
    time: game.time,
    lostTowers,
    captures,
    lastCaptureAt,
    idleAfterCapture,
    // Friction proxies (seconds; null when the signal never occurred).
    timeToFirstAction: firstPlayerActionAt,
    timeToFirstCapture: firstCaptureAt,
    playerStreamToggles,
    invalidScriptActions,
    invalidScriptRate: useScript ? invalidScriptActions / Math.max(1, scriptResults.length) : undefined,
    aiDecisions: ai.decisions,
    maxGroups,
    towers: final.towers,
    streams: final.streams,
    groups: final.groups,
    // Debug-owner tapes are explicitly labeled and can never serve as
    // parity/winner proof. parityProof is true for policy runs and player-only
    // script replays, false only for allowScriptOwners debug tapes.
    debugScriptOwners: debugScriptOwners ? true : undefined,
    parityProof: !debugScriptOwners,
    scriptResults: useScript ? scriptResults : undefined,
    events: trace ? events : undefined,
    samples: trace ? samples : undefined,
  };
}

export function summarizeResult(result) {
  return {
    levelId: result.levelId,
    profile: result.profile,
    seed: result.seed,
    skill: result.skill,
    aiMode: result.aiMode,
    dt: result.dt,
    cap: result.cap,
    thinkEvery: result.thinkEvery,
    stalemateIdle: result.stalemateIdle,
    parityProof: result.parityProof !== false,
    debugScriptOwners: result.debugScriptOwners === true,
    outcome: result.outcome,
    timeoutClass: result.timeoutClass ?? null,
    won: result.won,
    time: Math.round(result.time * 100) / 100,
    lostTowers: result.lostTowers,
    captures: result.captures,
    aiDecisions: result.aiDecisions,
    idleAfterCapture: Math.round(result.idleAfterCapture * 100) / 100,
    timeToFirstAction: roundTo(result.timeToFirstAction, 2),
    timeToFirstCapture: roundTo(result.timeToFirstCapture, 2),
    playerStreamToggles: result.playerStreamToggles,
    invalidScriptActions: result.invalidScriptActions ?? null,
    invalidScriptRate: roundTo(result.invalidScriptRate, 4),
    maxGroups: result.maxGroups,
    towers: result.towers,
    streams: result.streams,
  };
}

/**
 * Compact friction-proxy summary for logs, reports, and tests.
 * PROXY METRICS ONLY: a headless run has no player, so these signals flag input
 * friction, stalls, and stalemates for human playtest follow-up; they never measure
 * fun or felt frustration (docs/research/frustration-metrics.md Part A4).
 */
export function summarizeFriction(result) {
  return {
    levelId: result.levelId,
    profile: result.profile,
    seed: result.seed,
    outcome: result.outcome,
    timeoutClass: result.timeoutClass ?? null,
    won: result.won,
    time: roundTo(result.time, 2),
    timeToFirstAction: roundTo(result.timeToFirstAction, 2),
    timeToFirstCapture: roundTo(result.timeToFirstCapture, 2),
    playerStreamToggles: result.playerStreamToggles ?? 0,
    captures: result.captures,
    lostTowers: result.lostTowers,
    idleAfterCapture: roundTo(result.idleAfterCapture, 2),
    invalidScriptActions: result.invalidScriptActions ?? null,
    invalidScriptRate: roundTo(result.invalidScriptRate, 4),
    maxGroups: result.maxGroups,
    aiDecisions: result.aiDecisions,
    metricsAreProxies: true,
  };
}

/** Band-1 on-ramp levels (difficulty-scaling.md): the child-friendly gates apply here. */
export const DEFAULT_GATE_LEVELS = Object.freeze([1, 2, 3, 4, 5]);

function describeCell(cell) {
  const outcome = cell.won
    ? `won t=${cell.time.toFixed(1)}`
    : cell.outcome === 'lost'
    ? `lost t=${cell.time.toFixed(1)}`
    : `timeout:${cell.timeoutClass} t=${cell.time.toFixed(1)}`;
  return `${cell.profile} ${outcome} lost=${cell.lostTowers} seed=${cell.seed}`;
}

/**
 * Evaluate the campaign gates for one level from its simulation cells.
 * Cells are simulateLevel results at live parity (dt=1/60, live-formula seeds
 * level.id*1009+battles*97, profile caps) — one per profile x sampled seed.
 * Gates (all required):
 * - winnable: every sampled seed has at least one winning profile. The full
 *   matrix always runs; there is no any-one-profile early break.
 * - kid-guard (gate levels only): kid wins with zero tower losses on every seed.
 * - casual-guard (gate levels only): casual wins on every seed (losses are
 *   reported in the detail, not gated).
 * Timeouts keep their stalemate/slow classification in the criterion details.
 * Returns a JSON-safe evaluation; `passed` is true only when every criterion
 * passes. A gate profile that was not simulated fails loudly (no silent pass).
 */
export function evaluateLevelGates(level, cells, options = {}) {
  const gateLevels = new Set(options.gateLevels ?? DEFAULT_GATE_LEVELS);
  const bySeed = new Map();
  for (const cell of cells) {
    const list = bySeed.get(cell.seed) || [];
    list.push(cell);
    bySeed.set(cell.seed, list);
  }
  const seeds = [...bySeed.keys()];
  const criteria = [];
  const emptySeeds = seeds.filter((seed) => !bySeed.get(seed).some((cell) => cell.won));
  criteria.push({
    id: 'winnable',
    required: true,
    pass: cells.length > 0 && emptySeeds.length === 0,
    detail: cells.length === 0
      ? 'no cells simulated'
      : emptySeeds.length === 0
      ? `winners: ${[...new Set(cells.filter((cell) => cell.won).map((cell) => cell.profile))].join('+')}`
      : `no profile wins seed(s) ${emptySeeds.join(', ')}`,
  });
  if (gateLevels.has(level.id)) {
    for (const [id, profile, zeroLoss] of [['kid-guard', 'kid', true], ['casual-guard', 'casual', false]]) {
      const profileCells = cells.filter((cell) => cell.profile === profile);
      const pass = profileCells.length > 0
        && profileCells.every((cell) => cell.won && (!zeroLoss || cell.lostTowers === 0));
      criteria.push({
        id,
        required: true,
        pass,
        detail: profileCells.length === 0
          ? `${profile} profile was not run`
          : profileCells.map(describeCell).join('; '),
      });
    }
  }
  return {
    levelId: level.id,
    levelName: level.name,
    passed: criteria.every((criterion) => criterion.pass),
    criteria,
    winners: [...new Set(cells.filter((cell) => cell.won).map((cell) => cell.profile))],
    seeds,
  };
}
