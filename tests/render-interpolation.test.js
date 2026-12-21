// SPDX-License-Identifier: MIT
// DOM-vrije tests voor src/render/render-interpolation.js (fase 1).
//
// De harness below is een trouwe replica van de LIVE frame-loop:
//   - src/render/Engine.js frame(): dt = Math.min(0.1, Math.max(0, rawdt))
//   - src/main.js frame() game-tak: accumulator += dt; while (accumulator >= DT
//     && loops < 6 && game.phase === 'playing') { step(game, DT); stepAdaptiveAI(...);
//     accumulator -= DT; loops++; } if (loops === 6) accumulator = 0;
//   - inputs landen tussen frames (vóór de step-loop van een frame), zoals GameInput.
// Met useView=true worden de module-hooks op exact de geplande fase-2 posities
// aangeroepen (snapshot vóór step, collectArrivals erna, finishRenderFrame +
// renderArrived + collectRenderGroups na de loop). De simulatie zelf (step,
// stepAdaptiveAI, dt=1/60, caps) is in beide modi identiek — dat is de pariteit.
//
// Run: node --test tests/render-interpolation.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, toggleStream, step, on, GROUP_SPEED, PLAYER, ENEMY, NEUTRAL,
} from '../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from '../src/core/adaptive-ai.js';
import { getDifficulty, DEFAULT_PLAYER_MODEL } from '../src/core/player-model.js';
import {
  createRenderView, resetRenderView, snapshotRenderView, collectArrivals,
  finishRenderFrame, resolveRenderProgress, collectRenderGroups,
} from '../src/render/render-interpolation.js';

const DT = 1 / 60;
const PPT = DT * GROUP_SPEED; // progress per tick = 0.006666...
const RATES = [30, 60, 120, 144];

// ---------------------------------------------------------------------------
// Deterministic timestamp series (seconds per frame, like Engine.frame receives)
// ---------------------------------------------------------------------------

// FAITHFUL model — what src/render/Engine.js frame() actually computes:
//   dt = (now - last) / 1000 from ABSOLUTE rAF timestamps (ms since time origin).
// now_k = k * 1000 / refresh ms (unquantized doubles); dt from subtraction.
// A real browser never delivers a constant dt; it delivers absolute timestamps.
function exactSeries(refresh, frames) {
  const dts = [];
  let prev = 0;
  for (let k = 1; k <= frames; k++) {
    const now = (k * 1000) / refresh;
    dts.push((now - prev) / 1000);
    prev = now;
  }
  return dts;
}

// IDEALIZED model (not browser-realistic): a constant incremental dt =
// fl(1/refresh) every frame. Kept ONLY for the dedicated FP-behavior test:
// at 30/60/120Hz fl(1/refresh) is an exact binary multiple of DT (remainder
// stays exactly 0), but fl(1/144) is not, so incremental summation drifts
// (after 120 frames the remainder sits exactly 10 ulps below DT) and a
// boundary tick slips one frame. See the characterization tests below for
// the exact measured values.
function constantDtSeries(refresh, frames) {
  const dts = [];
  for (let k = 0; k < frames; k++) dts.push(1 / refresh);
  return dts;
}

// Chrome-like: absolute rAF timestamps quantized to 0.1 ms; dt from differences.
function quantizedSeries(refresh, frames) {
  const dts = [];
  let prev = 0;
  for (let k = 1; k <= frames; k++) {
    const now = Math.round(((k * 1000) / refresh) * 10) / 10;
    dts.push((now - prev) / 1000);
    prev = now;
  }
  return dts;
}

// Deterministic +/-0.75 ms jitter (seeded LCG) on top of 0.1 ms quantization.
function jitteredSeries(refresh, frames, seed = 42) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const dts = [];
  let prev = 0;
  for (let k = 1; k <= frames; k++) {
    const now = Math.round(((k * 1000) / refresh + (rnd() - 0.5) * 1.5) * 10) / 10;
    dts.push(Math.max(0, (now - prev) / 1000));
    prev = now;
  }
  return dts;
}

// Jitter plus periodic missed vsyncs (frame takes 2.5x as long) — load model.
function missedVsyncSeries(refresh, frames, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const dts = [];
  let prev = 0;
  for (let k = 1; k <= frames; k++) {
    let ms = 1000 / refresh + (rnd() - 0.5) * 1.5;
    if (k % 47 === 0) ms *= 2.5;
    const now = Math.round((prev + ms) * 10) / 10;
    dts.push(Math.max(0, (now - prev) / 1000));
    prev = now;
  }
  return dts;
}

const SERIES = {
  exact: exactSeries,
  quantized: quantizedSeries,
  jittered: jitteredSeries,
  missedVsync: missedVsyncSeries,
};

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

// Long march on one link; the isolated enemy dummy keeps phase 'playing'
// (win = no enemy tower remains), mirroring tests/engine.test.js.
function marchLevel() {
  return {
    id: 99, name: 'RenderInterp', aiCadence: 8,
    towers: [
      { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 99 },
      { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 99 },
      { id: 'dummy', x: 0.5, y: 0.5, owner: ENEMY, troops: 1 },
    ],
    links: [['a', 'b']],
  };
}

// Small battle that produces dispatches, arrivals, a capture and a win.
function battleLevel() {
  return {
    id: 98, name: 'RenderInterpBattle', aiCadence: 8,
    towers: [
      { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 },
      { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 3 },
      { id: 'c', x: 0.5, y: 1, owner: NEUTRAL, troops: 5 },
    ],
    links: [['a', 'b'], ['b', 'c'], ['a', 'c']],
  };
}

// ---------------------------------------------------------------------------
// Faithful frame-loop replica (see header). Returns per-frame records plus the
// final game, the event log and the tracked rendered-progress series.
// ---------------------------------------------------------------------------
function driveGame(dts, options = {}) {
  const {
    useView = false,
    pauseFrames = null,
    inputs = [],
    level = null,
    withAI = false,
    track = null,
    demoCaps = false, // replica of updateDemo: cap 5, no remainder drop, no phase check
  } = options;
  const game = createGame(level || marchLevel());
  const events = [];
  for (const name of ['send', 'capture', 'win', 'lose', 'stream']) {
    on(game, name, (data) => events.push(name + ':' + JSON.stringify(data)));
  }
  let ai = null;
  let difficulty = null;
  if (withAI) {
    ai = createAdaptiveAI({ seed: 12345 });
    difficulty = getDifficulty(DEFAULT_PLAYER_MODEL, 'auto');
  }
  const view = useView ? createRenderView(DT) : null;
  const renderList = [];
  let accumulator = 0;
  let ticks = 0;
  const frames = [];
  const tracked = [];
  const inputTicks = [];
  const cap = demoCaps ? 5 : 6;
  for (let f = 0; f < dts.length; f++) {
    const dt = Math.min(0.1, Math.max(0, dts[f])); // Engine.frame clamp
    const paused = pauseFrames ? pauseFrames.has(f) : false;
    for (const input of inputs) {
      if (input.frame === f) {
        inputTicks.push(ticks);
        toggleStream(game, input.from, input.to, input.owner);
      }
    }
    let loops = 0;
    const active = demoCaps ? !paused : (!paused && game.phase === 'playing');
    if (active) {
      accumulator += dt;
      while (accumulator >= DT && loops < cap && (demoCaps || game.phase === 'playing')) {
        if (view) snapshotRenderView(view, game.groups);
        step(game, DT);
        if (withAI) stepAdaptiveAI(game, ai, DT, difficulty);
        if (view) collectArrivals(view);
        accumulator -= DT;
        loops++;
        ticks++;
      }
      if (!demoCaps && loops === 6) accumulator = 0;
    }
    if (view) {
      finishRenderFrame(view, accumulator, DT);
      view.renderArrived = !paused && game.phase === 'playing';
      collectRenderGroups(view, game.groups, renderList);
    }
    frames.push({ f, dt, loops, accumulator, alpha: view ? view.alpha : 0, ticks });
    if (track) tracked.push(track(game, view, renderList, f));
  }
  return { game, view, events, frames, tracked, renderList, inputTicks, ticks };
}

// Tracks the first group object ever seen (by identity) and returns its rendered
// progress each frame, or null when it is not rendered (not yet spawned, or
// arrived and dropped from the render window).
function makeFirstGroupTracker() {
  let ref = null;
  return (game, view, renderList) => {
    if (ref === null) {
      if (game.groups.length === 0) return null;
      ref = game.groups[0];
    }
    const list = view ? renderList : game.groups;
    if (!list.includes(ref)) return null;
    return view
      ? resolveRenderProgress(view, ref)
      : Math.min(1, Math.max(0, ref.progress || 0));
  };
}

// Consecutive deltas of a rendered series over [from, to), skipping null pairs.
function deltasOf(series, from, to) {
  const out = [];
  for (let i = from + 1; i < to; i++) {
    if (series[i] === null || series[i - 1] === null) continue;
    out.push(series[i] - series[i - 1]);
  }
  return out;
}

function countZeros(deltas, eps = 1e-9) {
  return deltas.filter((d) => Math.abs(d) < eps).length;
}

function maxAdjacentRatio(deltas) {
  let ratio = 1;
  for (let i = 1; i < deltas.length; i++) {
    const a = Math.abs(deltas[i - 1]);
    const b = Math.abs(deltas[i]);
    if (a > 1e-9 && b > 1e-9) ratio = Math.max(ratio, b / a, a / b);
  }
  return ratio;
}

function stateJSON(game) {
  return JSON.stringify({
    time: game.time,
    phase: game.phase,
    towers: game.towers.map((t) => [t.id, t.owner, t.troops, t.growth]),
    streams: game.streams.map((s) => [s.from, s.to, s.owner, s.timer]),
    groups: game.groups.map((g) => [g.from, g.to, g.owner, g.count, g.progress]),
  });
}

// ---------------------------------------------------------------------------
// 1. Characterization + tick conservation of the live accumulator (no view)
// ---------------------------------------------------------------------------
test('constant-dt idealization: FP-exact patterns at 30/60/120Hz, exact 144Hz boundary slip', () => {
  // Model A (constantDtSeries): a constant incremental dt = fl(1/refresh).
  // At 30/60/120Hz fl(1/refresh) is an exact binary multiple of DT
  // (fl(1/30) === 2*DT, fl(1/60) === DT, fl(1/120) === DT/2), so the
  // accumulator is FP-perfect: strict patterns, remainder exactly 0.
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  const g30 = driveGame(constantDtSeries(30, 240), { inputs });
  assert.ok(g30.frames.every((fr) => fr.loops === 2), '30Hz constant-dt: exactly 2 ticks/frame');
  assert.equal(g30.ticks, 480);
  assert.equal(g30.frames[239].accumulator, 0, '30Hz: remainder exactly 0');

  const g60 = driveGame(constantDtSeries(60, 240), { inputs });
  assert.ok(g60.frames.every((fr) => fr.loops === 1), '60Hz constant-dt: exactly 1 tick/frame');
  assert.equal(g60.ticks, 240);
  assert.equal(g60.frames[239].accumulator, 0, '60Hz: remainder exactly 0');

  const g120 = driveGame(constantDtSeries(120, 240), { inputs });
  g120.frames.forEach((fr, f) => {
    assert.equal(fr.loops, f % 2, `120Hz constant-dt frame ${f}: strict 0,1,0,1,...`);
  });
  assert.equal(g120.ticks, 120);
  assert.equal(g120.frames[239].accumulator, 0, '120Hz: remainder exactly 0');

  // 144Hz: fl(1/144) is NOT an exact binary multiple of DT. Incremental
  // summation of 120x fl(1/144) drifts below the real 120/144 s, so after
  // 120 frames the accumulator holds 49 consumed ticks plus a remainder of
  // exactly 0.016666666666666632 — which is DT - 3.469446951953614e-17, i.e.
  // 10 ulps below DT (ulp at DT's 2^-6 magnitude is 2^-58 = 3.469446951953614e-18).
  // The 50th tick therefore does not fit at frame index 119; it fires one
  // frame later (frame index 120, "frame 121" counting from 1). The tick is
  // NOT lost — the remainder carries it. All values below are exact reproduced
  // constants (IEEE-754 double arithmetic is deterministic), not tolerances.
  const g144 = driveGame(constantDtSeries(144, 240), { inputs });
  const first120 = g144.frames.slice(0, 120);
  assert.equal(first120.reduce((a, fr) => a + fr.loops, 0), 49, '144Hz constant-dt: exactly 49 ticks in 120 frames');
  assert.equal(g144.frames[119].accumulator, 0.016666666666666632, 'exact reproduced remainder after 120 frames');
  assert.equal(DT - g144.frames[119].accumulator, 3.469446951953614e-17, 'remainder sits exactly 10 ulps below DT');
  // Next-frame recovery: frame index 120 (1-based "frame 121") crosses the
  // boundary and brings the cumulative count to exactly 50.
  assert.equal(g144.frames[120].loops, 1, 'the slipped 50th tick fires at frame index 120');
  assert.equal(first120.reduce((a, fr) => a + fr.loops, 0) + g144.frames[120].loops, 50, 'cumulative recovery to exactly 50');
  assert.equal(g144.ticks, 99, '144Hz constant-dt: 99 ticks in 240 frames (100th sits in the carried remainder)');
  assert.ok(g144.frames[239].accumulator > 0.9999 * DT, 'remainder still carries the 100th tick');
});

test('faithful absolute-timestamp model (Engine.frame): strict totals and exact boundary frames', () => {
  // Model C (exactSeries): dt = (now_k - now_{k-1})/1000 from absolute
  // timestamps now_k = k*1000/refresh ms — what Engine.frame really computes.
  // Per-frame patterns are NOT uniform (ulp oscillation of k*1000/refresh),
  // but totals are exact and boundary ticks land on exact frames.
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];

  const g144 = driveGame(exactSeries(144, 240), { inputs });
  assert.equal(g144.frames.slice(0, 120).reduce((a, fr) => a + fr.loops, 0), 50, '144Hz: exactly 50 ticks per 120 frames');
  assert.equal(g144.ticks, 100, '144Hz: exactly 100 ticks per 240 frames');
  // Tick 50 fires at frame 119 (on time) and tick 100 at frame 239:
  // frame 119 is the first frame whose cumulative loop count reaches 50.
  const cum = [];
  let c = 0;
  for (const fr of g144.frames) { c += fr.loops; cum.push(c); }
  assert.equal(cum[119], 50, 'tick 50 completed at frame 119');
  assert.equal(cum[118], 49, 'frame 118 still at 49');
  assert.equal(cum[239], 100, 'tick 100 completed at frame 239');

  const g120 = driveGame(exactSeries(120, 60), { inputs });
  assert.equal(g120.ticks, 30, '120Hz: exactly 30 ticks per 60 frames');
  assert.ok(g120.frames.every((fr) => fr.loops === 0 || fr.loops === 1), '120Hz: at most 1 tick/frame');

  const g30 = driveGame(exactSeries(30, 60), { inputs });
  assert.equal(g30.ticks, 120, '30Hz: exactly 120 ticks per 60 frames');

  // 60Hz absolute-timestamp model: short horizons can slip one boundary tick
  // (59 ticks in 60 frames; tick 60 fires at frame 60) and self-correct over
  // longer horizons — long-run conservation vs offered wall time is exact.
  const g60short = driveGame(exactSeries(60, 60), { inputs });
  assert.equal(g60short.ticks, 59, '60Hz model C: 59 ticks in 60 frames (boundary slip, documented)');
  assert.equal(g60short.frames[59].loops, 0, 'frame 59 runs no tick; the 60th fires at frame 60');
  const g60long = driveGame(exactSeries(60, 2000), { inputs });
  const wall60 = exactSeries(60, 2000).reduce((a, b) => a + b, 0) / DT;
  assert.ok(Math.abs(g60long.ticks - wall60) <= 1, `60Hz long run conserves offered wall time (${g60long.ticks} vs ${wall60})`);
});

test('the view stays continuous across the 144Hz constant-dt boundary slip (no main.js correction needed)', () => {
  // Under the constant-dt idealization the accumulator sits at
  // alpha = 0.99999999999999789 on the slip frame (no tick), then fires the
  // tick one frame later. Rendered motion must not jump or stall there.
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  const run = driveGame(constantDtSeries(144, 240), { inputs, useView: true, track: makeFirstGroupTracker() });
  // The tracked group marches from frame ~0; analyze frames 100..140 (well
  // inside the march, across the frame-119/120 boundary slip).
  for (let f = 101; f <= 140; f++) {
    const a = run.tracked[f - 1];
    const b = run.tracked[f];
    assert.ok(a !== null && b !== null, `frame ${f} rendered`);
    const expected = GROUP_SPEED * run.frames[f].dt;
    assert.ok(Math.abs(b - a - expected) < 1e-9,
      `frame ${f}: delta ${b - a} vs expected ${expected} (slip-frame continuity)`);
    assert.ok(Math.abs(b - a) > 1e-9, `frame ${f}: no zero-motion frame`);
  }
  assert.ok(Math.abs(run.frames[119].alpha - 0.99999999999999789) < 1e-15,
    `slip-frame alpha is just below 1 (got ${run.frames[119].alpha})`);
});

test('tick conservation: the accumulator never creates ticks; without cap hits it loses none', () => {
  for (const refresh of RATES) {
    for (const [name, gen] of Object.entries(SERIES)) {
      const frames = 2000;
      const dts = gen(refresh, frames);
      const run = driveGame(dts, {
        inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
      });
      const total = run.frames.reduce((a, fr) => a + fr.loops, 0);
      // Wall-clock ticks offered to the accumulator (after the Engine dt clamp).
      const wallTicks = dts.reduce((a, dt) => a + Math.min(0.1, Math.max(0, dt)), 0) / DT;
      // Never creates ticks (only FP/boundary slack of a couple of ticks).
      assert.ok(total <= wallTicks + 2, `${refresh}Hz ${name}: ${total} ticks > wall ${wallTicks}`);
      if (name !== 'missedVsync') {
        // These series never reach the 6-loop cap (max accumulator < 100ms), so
        // conservation is exact up to FP/boundary slack.
        assert.ok(total >= wallTicks - 2, `${refresh}Hz ${name}: ${total} ticks < wall ${wallTicks}`);
      } else {
        // Missed vsyncs can hit the 6-loop cap, which only DROPS time (the
        // documented remainder drop); the loss stays bounded.
        assert.ok(total >= wallTicks - 100, `${refresh}Hz ${name}: cap loss too large (${total} vs ${wallTicks})`);
      }
      assert.ok(run.frames.every((fr) => fr.loops >= 0 && fr.loops <= 6), 'loops within [0,6]');
    }
  }
});

test('quantized/jittered timestamps produce 0- and multi-tick frames (the judder pattern)', () => {
  // Documents the defect this module fixes: even at 60Hz, realistic timestamp
  // quantization yields frames with 0 ticks and frames with 2 ticks.
  const run = driveGame(quantizedSeries(60, 300), {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
  });
  const zeros = run.frames.filter((fr) => fr.loops === 0).length;
  const twos = run.frames.filter((fr) => fr.loops === 2).length;
  assert.ok(zeros > 0, 'quantized 60Hz must contain 0-tick frames');
  assert.ok(twos > 0, 'quantized 60Hz must contain 2-tick frames');
  const run120 = driveGame(jitteredSeries(120, 600), {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
  });
  const zeros120 = run120.frames.filter((fr) => fr.loops === 0).length;
  assert.ok(zeros120 > 200, 'jittered 120Hz: about half the frames run zero ticks');
});

// ---------------------------------------------------------------------------
// 2. Zero-motion reduction + smoothness with the view (the fix)
// ---------------------------------------------------------------------------
test('view eliminates zero-motion frames and makes rendered delta proportional to frame dt', () => {
  for (const refresh of RATES) {
    for (const [name, gen] of Object.entries(SERIES)) {
      const frames = refresh >= 120 ? 900 : 400;
      const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
      const current = driveGame(gen(refresh, frames), { inputs, track: makeFirstGroupTracker() });
      const withView = driveGame(gen(refresh, frames), { inputs, useView: true, track: makeFirstGroupTracker() });
      // Analysis window: after warmup/spawn transient, before the tracked
      // group's arrival (first null after being non-null).
      const firstNull = withView.tracked.indexOf(null, 5);
      const to = firstNull === -1 ? frames : firstNull;
      const from = 10;
      assert.ok(to - from > 20, `${refresh}Hz ${name}: analysis window too small (${from}..${to})`);

      const dCurrent = deltasOf(current.tracked, from, to);
      const dView = deltasOf(withView.tracked, from, to);

      // With the view: every per-frame delta equals GROUP_SPEED * that frame's
      // dt (rendered motion is a linear function of wall-clock time), within FP
      // tolerance — on every series, including jitter and missed vsyncs.
      let checked = 0;
      for (let i = from + 1; i < to; i++) {
        const a = withView.tracked[i - 1];
        const b = withView.tracked[i];
        if (a === null || b === null) continue;
        const expected = GROUP_SPEED * withView.frames[i].dt;
        assert.ok(
          Math.abs(b - a - expected) < 1e-9,
          `${refresh}Hz ${name} frame ${i}: delta ${b - a} vs expected ${expected}`,
        );
        checked++;
      }
      assert.ok(checked > 20, 'enough frames checked');
      assert.equal(countZeros(dView), 0, `${refresh}Hz ${name}: view must have zero zero-motion frames`);

      // Without the view, high refresh rates show many zero-motion frames.
      if (refresh >= 120) {
        assert.ok(
          countZeros(dCurrent) > dCurrent.length * 0.3,
          `${refresh}Hz ${name}: current build should show >=30% zero-motion frames (got ${countZeros(dCurrent)}/${dCurrent.length})`,
        );
      }
      // Adjacent-delta ratio (judder metric) drops to ~1 with the view.
      if (name === 'exact' || name === 'quantized') {
        assert.ok(maxAdjacentRatio(dView) < 1.5, `${refresh}Hz ${name}: view ratio ${maxAdjacentRatio(dView)}`);
      }
    }
  }
});

test('honest limitation: constant-dt 30Hz gains nothing (alpha is always 0); jittered 30Hz improves', () => {
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  // The no-gain premise holds under the constant-dt idealization: fl(1/30)
  // === 2*DT exactly, so every frame runs exactly 2 ticks and the accumulator
  // remainder — and therefore alpha — is exactly 0 on every frame. The view
  // then renders prev = one tick behind, advancing the same 2 ticks per frame:
  // identical per-frame deltas, only phase-shifted. No gain, no harm.
  const cur = driveGame(constantDtSeries(30, 200), { inputs, track: makeFirstGroupTracker() });
  const view = driveGame(constantDtSeries(30, 200), { inputs, useView: true, track: makeFirstGroupTracker() });
  assert.ok(view.frames.every((fr) => fr.alpha === 0), 'constant-dt 30Hz: alpha is exactly 0 on every frame');
  const dCur = deltasOf(cur.tracked, 10, 70);
  const dView = deltasOf(view.tracked, 10, 70);
  assert.ok(dCur.every((d) => Math.abs(d - 2 * PPT) < 1e-9), 'current 30Hz: uniform 2-tick deltas');
  assert.ok(dView.every((d) => Math.abs(d - 2 * PPT) < 1e-9), 'view constant-dt 30Hz: same uniform deltas');

  // Under the faithful absolute-timestamp model, 30Hz frame times oscillate by
  // ulps (k*1000/30 ms), so ticks split 1/3 across frames and the view DOES
  // smooth that lumpiness — the no-gain claim is specific to constant dt.
  const curC = driveGame(exactSeries(30, 200), { inputs, track: makeFirstGroupTracker() });
  const viewC = driveGame(exactSeries(30, 200), { inputs, useView: true, track: makeFirstGroupTracker() });
  const dCurC = deltasOf(curC.tracked, 10, 70);
  const dViewC = deltasOf(viewC.tracked, 10, 70);
  assert.ok(maxAdjacentRatio(dCurC) > 1.5, 'absolute-ts 30Hz current: ulp-lumpy deltas');
  assert.ok(maxAdjacentRatio(dViewC) < 1.5, 'absolute-ts 30Hz view: smoothed deltas');

  // Jittered 30Hz: same story — current is lumpy, the view smooths.
  const curJ = driveGame(jitteredSeries(30, 200), { inputs, track: makeFirstGroupTracker() });
  const viewJ = driveGame(jitteredSeries(30, 200), { inputs, useView: true, track: makeFirstGroupTracker() });
  const dCurJ = deltasOf(curJ.tracked, 10, 70);
  const dViewJ = deltasOf(viewJ.tracked, 10, 70);
  assert.ok(maxAdjacentRatio(dCurJ) > 1.5, 'jittered 30Hz current: lumpy deltas');
  assert.ok(maxAdjacentRatio(dViewJ) < 1.5, 'jittered 30Hz view: smoothed deltas');
});

// ---------------------------------------------------------------------------
// 3. Simulation parity: byte-identical state with view on/off
// ---------------------------------------------------------------------------
test('parity: byte-identical game state and event log with view on/off (all rates x series, with AI)', () => {
  const inputs = [
    { frame: 5, from: 'a', to: 'b', owner: PLAYER },
    { frame: 40, from: 'a', to: 'c', owner: PLAYER },
    { frame: 120, from: 'a', to: 'b', owner: PLAYER }, // sever
  ];
  for (const refresh of RATES) {
    for (const [name, gen] of Object.entries(SERIES)) {
      const dts = gen(refresh, 900);
      const off = driveGame(dts, { inputs, level: battleLevel(), withAI: true });
      const on = driveGame(dts, { inputs, level: battleLevel(), withAI: true, useView: true });
      assert.equal(on.ticks, off.ticks, `${refresh}Hz ${name}: same tick count`);
      assert.equal(stateJSON(on.game), stateJSON(off.game), `${refresh}Hz ${name}: identical state`);
      assert.deepEqual(on.events, off.events, `${refresh}Hz ${name}: identical event log`);
      assert.deepEqual(on.inputTicks, off.inputTicks, `${refresh}Hz ${name}: inputs at same ticks`);
    }
  }
});

test('parity: the frame-loop replica matches oracle-style plain stepping at the same ticks', () => {
  const inputs = [
    { frame: 5, from: 'a', to: 'b', owner: PLAYER },
    { frame: 40, from: 'a', to: 'c', owner: PLAYER },
  ];
  const dts = jitteredSeries(120, 600);
  const run = driveGame(dts, { inputs, level: battleLevel(), withAI: true, useView: true });
  // Plain oracle-style loop: same total ticks, inputs at the same tick indices.
  const game = createGame(battleLevel());
  const ai = createAdaptiveAI({ seed: 12345 });
  const difficulty = getDifficulty(DEFAULT_PLAYER_MODEL, 'auto');
  let tick = 0;
  let inputIdx = 0;
  while (tick < run.ticks && game.phase === 'playing') {
    while (inputIdx < run.inputTicks.length && run.inputTicks[inputIdx] === tick) {
      const input = inputs[inputIdx];
      toggleStream(game, input.from, input.to, input.owner);
      inputIdx++;
    }
    step(game, DT);
    stepAdaptiveAI(game, ai, DT, difficulty);
    tick++;
  }
  assert.equal(stateJSON(game), stateJSON(run.game), 'plain stepping must match the frame loop');
});

test('presentation calls never mutate simulation state', () => {
  const dts = exactSeries(60, 120);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
  });
  const before = stateJSON(run.game);
  const view = run.view;
  // A render-only frame: no steps, just the presentation calls.
  finishRenderFrame(view, view.alpha * DT, DT);
  const out = [];
  collectRenderGroups(view, run.game.groups, out);
  for (const g of out) resolveRenderProgress(view, g);
  snapshotRenderView(view, run.game.groups); // read-only by contract
  collectArrivals(view);
  assert.equal(stateJSON(run.game), before, 'presentation calls must not change game state');
  // And resolveRenderProgress specifically never writes group.progress:
  const g = run.game.groups[0];
  if (g) {
    const p = g.progress;
    resolveRenderProgress(view, g);
    assert.equal(g.progress, p);
  }
});

// ---------------------------------------------------------------------------
// 4. Spawn rule
// ---------------------------------------------------------------------------
test('spawn: a group dispatched during the last step renders from 0, never negative, never above current', () => {
  const refresh = 120;
  const dts = exactSeries(refresh, 400);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
    track: makeFirstGroupTracker(),
  });
  // First non-null tracked value = the spawn frame render.
  const firstIdx = run.tracked.findIndex((v) => v !== null);
  assert.ok(firstIdx > 0, 'group spawns after frame 0');
  const first = run.tracked[firstIdx];
  assert.ok(first >= 0, 'spawn render >= 0');
  assert.ok(first <= PPT + 1e-12, `spawn render ${first} <= one tick (${PPT})`);
  // Monotonic non-decreasing afterwards until arrival.
  let prev = first;
  for (let i = firstIdx + 1; i < run.tracked.length; i++) {
    const v = run.tracked[i];
    if (v === null) break;
    assert.ok(v >= prev - 1e-12, `monotonic at frame ${i}: ${v} >= ${prev}`);
    assert.ok(v <= 1, 'never above 1');
    prev = v;
  }
  // The spawn rule also holds directly: a fresh group (progress = PPT after its
  // dispatch step) with no snapshot entry resolves from prev = 0.
  const view = createRenderView(DT);
  snapshotRenderView(view, []); // snapshot without the group
  const fresh = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: PPT };
  finishRenderFrame(view, 0.5 * DT, DT);
  const r = resolveRenderProgress(view, fresh);
  assert.ok(Math.abs(r - 0.5 * PPT) < 1e-12, `fresh group renders lerp(0, PPT, 0.5) = ${0.5 * PPT}, got ${r}`);
});

// ---------------------------------------------------------------------------
// 5. Arrival: never > 1, arrival window gated by renderArrived
// ---------------------------------------------------------------------------
test('arrival: rendered progress never exceeds 1 and approaches the target inside the arrival window', () => {
  for (const refresh of [60, 120, 144]) {
    const dts = exactSeries(refresh, Math.ceil(refresh * 4));
    const run = driveGame(dts, {
      inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
      useView: true,
      track: makeFirstGroupTracker(),
    });
    const series = run.tracked;
    const nonNull = series.filter((v) => v !== null);
    assert.ok(nonNull.length > 10, `${refresh}Hz: group rendered`);
    for (const v of nonNull) {
      assert.ok(v <= 1, `${refresh}Hz: rendered ${v} must never exceed 1`);
      assert.ok(v >= 0, `${refresh}Hz: rendered ${v} must never be negative`);
    }
    // The group arrives (~2.5s march): the series ends in null (dropped after
    // the arrival window), and the last rendered values approach 1.
    const lastIdx = series.length - 1 - [...series].reverse().findIndex((v) => v !== null);
    assert.ok(series.slice(lastIdx + 1).every((v) => v === null), `${refresh}Hz: dropped after arrival window`);
    assert.ok(nonNull[nonNull.length - 1] > 0.99, `${refresh}Hz: last render approaches 1 (got ${nonNull[nonNull.length - 1]})`);
    // Monotonic approach inside the window.
    for (let i = 1; i < nonNull.length; i++) {
      assert.ok(nonNull[i] >= nonNull[i - 1] - 1e-12, `${refresh}Hz: monotonic approach`);
    }
  }
});

test('arrival: renderArrived=false drops arrived groups immediately (pause/result-screen guard)', () => {
  const view = createRenderView(DT);
  const g = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.5 };
  snapshotRenderView(view, [g]);
  g.progress = 1.2; // engine removed it during the step (progress >= 1)
  collectArrivals(view);
  assert.equal(view.arrived.length, 1);
  assert.equal(view.arrived[0], g, 'arrived holds the same group object');
  finishRenderFrame(view, 0.5 * DT, DT);
  const out = [];
  view.renderArrived = false;
  collectRenderGroups(view, [], out);
  assert.equal(out.length, 0, 'renderArrived=false: arrived group not rendered');
  view.renderArrived = true;
  collectRenderGroups(view, [], out);
  assert.equal(out.length, 1, 'renderArrived=true: arrived group rendered');
  assert.equal(out[0], g, 'same object identity');
  const r = resolveRenderProgress(view, g);
  assert.ok(r <= 1, `arrived render ${r} never exceeds 1`);
  assert.ok(r > 0.5, `arrived render ${r} approaches 1 from prev 0.5`);
  assert.ok(Math.abs(r - (0.5 + 0.5 * 0.5)) < 1e-12, 'lerp(0.5, 1, 0.5) = 0.75');
  // Next snapshot (the next step) drops the arrived group from the window.
  snapshotRenderView(view, []);
  assert.equal(view.arrived.length, 0);
  collectRenderGroups(view, [], out);
  assert.equal(out.length, 0, 'arrived group gone after the next snapshot');
});

test('multi-step frames: only the LAST step\'s arrivals stay in the render window', () => {
  // 30Hz exact runs 2 steps per frame. A group arriving in the FIRST of the two
  // steps lies outside the render window [T(N-1), T(N)) and must not render.
  const view = createRenderView(DT);
  const early = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.999 };
  const late = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.5 };
  // Step 1 of the frame:
  snapshotRenderView(view, [early, late]);
  early.progress = 1.1; // arrives in step 1
  late.progress = 0.5 + PPT;
  collectArrivals(view);
  assert.deepEqual(view.arrived, [early]);
  // Step 2 of the same frame: snapshot clears step 1's arrivals.
  snapshotRenderView(view, [late]);
  late.progress = 0.5 + 2 * PPT;
  collectArrivals(view);
  assert.equal(view.arrived.length, 0, 'step-1 arrival cleared by the step-2 snapshot');
  const out = [];
  view.renderArrived = true;
  collectRenderGroups(view, [late], out);
  assert.deepEqual(out, [late], 'only current groups render; early arrival not drawn');
});

// ---------------------------------------------------------------------------
// 6. Pause / resume
// ---------------------------------------------------------------------------
test('pause freezes the rendered frame exactly; resume continues within one frame of motion', () => {
  const refresh = 120;
  const dts = exactSeries(refresh, 120);
  const pause = new Set();
  for (let f = 30; f < 60; f++) pause.add(f);
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  const run = driveGame(dts, { inputs, useView: true, pauseFrames: pause, track: makeFirstGroupTracker() });
  // During pause: no ticks, frozen alpha, identical rendered value.
  const pauseValues = run.tracked.slice(30, 60);
  assert.ok(pauseValues.every((v) => v !== null), 'tracked group rendered during pause');
  assert.ok(pauseValues.every((v) => v === pauseValues[0]), 'rendered value frozen during entire pause');
  assert.ok(run.frames.slice(30, 60).every((fr) => fr.loops === 0), 'no ticks while paused');
  const alphas = run.frames.slice(30, 60).map((fr) => fr.alpha);
  assert.ok(alphas.every((a) => a === alphas[0]), 'alpha frozen while paused');
  const timeBefore = run.frames[29].ticks * DT;
  assert.equal(run.frames[59].ticks * DT, timeBefore, 'sim time unchanged during pause');
  // Resume: the first moving frame advances at most one frame of motion.
  const resumeDelta = run.tracked[60] - run.tracked[59];
  assert.ok(resumeDelta >= -1e-12, 'no backward jump on resume');
  assert.ok(resumeDelta <= GROUP_SPEED * dts[60] + 1e-9, `resume delta ${resumeDelta} <= one frame of motion`);
});

// ---------------------------------------------------------------------------
// 7. Long tab gaps and the 6-loop cap
// ---------------------------------------------------------------------------
test('long gap: dt clamps to 0.1, cap runs 6 loops, remainder drops; view stays continuous and parity holds', () => {
  const dts = [];
  for (let i = 0; i < 60; i++) dts.push(1 / 120);
  dts.push(5.0); // tab hidden for 5s; Engine.frame clamps to 0.1
  dts.push(0.0001); // visibilitychange resets Engine.last -> ~0 dt on resume
  for (let i = 0; i < 60; i++) dts.push(1 / 120);
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  const off = driveGame(dts, { inputs, track: makeFirstGroupTracker() });
  const on = driveGame(dts, { inputs, useView: true, track: makeFirstGroupTracker() });
  const gapFrame = on.frames[60];
  assert.equal(gapFrame.dt, 0.1, 'dt clamped to 0.1');
  assert.equal(gapFrame.loops, 6, 'exactly 6 catch-up loops');
  assert.equal(gapFrame.accumulator, 0, 'remainder dropped at the cap');
  assert.equal(gapFrame.alpha, 0, 'alpha 0 after the drop');
  assert.equal(on.frames[61].loops, 0, 'resume frame with ~0 dt runs no ticks');
  // Rendered jump across the gap is bounded by the catch-up itself (6 ticks),
  // identical to the current build — the gap cost is inherent, not added.
  let maxJump = 0;
  for (let i = 1; i < on.tracked.length; i++) {
    const a = on.tracked[i - 1];
    const b = on.tracked[i];
    if (a !== null && b !== null) maxJump = Math.max(maxJump, Math.abs(b - a));
  }
  assert.ok(maxJump <= 6 * PPT + 1e-9, `max jump ${maxJump} <= 6 ticks (${6 * PPT})`);
  // Sim-time accounting is identical with and without the view.
  assert.equal(stateJSON(on.game), stateJSON(off.game), 'gap run: identical final state');
  assert.equal(on.ticks, off.ticks, 'gap run: identical tick count');
});

test('sustained 100ms frames: the 6-loop cap keeps sim/wall at 1.0 and the view does not change it', () => {
  const dts = [];
  for (let i = 0; i < 30; i++) dts.push(0.1);
  const inputs = [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }];
  const off = driveGame(dts, { inputs });
  const on = driveGame(dts, { inputs, useView: true });
  assert.ok(off.frames.every((fr) => fr.loops === 6), 'every frame hits the cap');
  assert.equal(on.ticks, off.ticks);
  assert.equal(stateJSON(on.game), stateJSON(off.game));
  assert.ok(Math.abs(on.game.time - 30 * 0.1) < 1e-9, 'sim keeps up exactly at the cap');
});

// ---------------------------------------------------------------------------
// 8. Resets
// ---------------------------------------------------------------------------
test('resetRenderView clears all snapshot state; resolve then returns current progress', () => {
  const view = createRenderView(DT);
  const g = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.3 };
  snapshotRenderView(view, [g]);
  g.progress = 0.4;
  finishRenderFrame(view, 0.5 * DT, DT);
  view.renderArrived = true;
  const lerped = resolveRenderProgress(view, g);
  assert.ok(Math.abs(lerped - 0.35) < 1e-12, 'before reset: lerp(0.3, 0.4, 0.5)');
  resetRenderView(view);
  assert.equal(view.hasPrev, false);
  assert.equal(view.alpha, 0);
  assert.equal(view.renderArrived, false);
  assert.equal(view.prevGroups.length, 0);
  assert.equal(view.arrived.length, 0);
  assert.equal(resolveRenderProgress(view, g), 0.4, 'after reset: current progress, no stale lerp');
  // Old keys are gone from the fresh WeakMap: even with hasPrev forced, a
  // pre-reset group resolves via the spawn rule, not its old snapshot value.
  view.hasPrev = true;
  const r = resolveRenderProgress(view, g);
  const back = 0.4 - PPT;
  assert.ok(Math.abs(r - back) < 1e-12, `old snapshot entry gone (got ${r}, expected spawn-rule ${back})`);
  // The view works again after a fresh snapshot.
  snapshotRenderView(view, [g]);
  g.progress = 0.5;
  finishRenderFrame(view, 0, DT);
  assert.equal(resolveRenderProgress(view, g), 0.4, 'fresh snapshot: alpha 0 renders prev');
});

test('level-switch style reset: no stale groups render after resetRenderView', () => {
  const dts = exactSeries(60, 200);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
  });
  const view = run.view;
  assert.ok(view.prevGroups.length > 0, 'snapshot exists before reset');
  resetRenderView(view); // startLevel/showMenu/stepSimulation path
  const out = [];
  view.renderArrived = true; // even if a caller forgets to clear the flag
  collectRenderGroups(view, run.game.groups, out);
  assert.deepEqual(out, run.game.groups, 'only current groups after reset');
  assert.ok(out.every((g) => run.game.groups.includes(g)), 'no stale refs');
});

// ---------------------------------------------------------------------------
// 9. Identity (convoy-fix guard) and null-view legacy behavior
// ---------------------------------------------------------------------------
test('identity: render list and snapshots hold the same group objects (no clones)', () => {
  const dts = exactSeries(60, 200);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
  });
  const view = run.view;
  const out = [];
  collectRenderGroups(view, run.game.groups, out);
  for (let i = 0; i < run.game.groups.length; i++) {
    assert.equal(out[i], run.game.groups[i], 'current groups keep identity and order');
  }
  for (const g of view.prevGroups) {
    assert.ok(typeof g === 'object' && g !== null, 'snapshot holds object refs');
  }
  // Convoy: after >1s of streaming, two groups share from/to/owner but are
  // distinct objects with independent snapshot entries (the convoy fix keys
  // per-cadet state by object identity — this test guards that assumption).
  const convoys = run.game.groups.filter((g) => g.from === 'a' && g.to === 'b');
  assert.ok(convoys.length >= 2, 'convoy formed on the stream');
  const [g1, g2] = convoys;
  assert.notEqual(g1, g2, 'convoy members are distinct objects');
  assert.notEqual(view.prevProgress.get(g1), view.prevProgress.get(g2), 'independent progress entries');
});

test('null view reproduces legacy behavior exactly (kill-switch)', () => {
  const groups = [
    { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.25 },
    { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 1.4 },
    { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: undefined },
    { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: -0.5 },
  ];
  const out = [];
  collectRenderGroups(null, groups, out);
  assert.deepEqual(out, groups, 'null view: current groups only, same refs');
  assert.equal(resolveRenderProgress(null, groups[0]), 0.25);
  assert.equal(resolveRenderProgress(null, groups[1]), 1, 'clamped to 1');
  assert.equal(resolveRenderProgress(null, groups[2]), 0, 'undefined progress -> 0 (legacy || 0)');
  assert.equal(resolveRenderProgress(null, groups[3]), 0, 'clamped to 0');
  // Legacy formula parity: Math.min(1, Math.max(0, group.progress || 0)).
  for (const g of groups) {
    assert.equal(resolveRenderProgress(null, g), Math.min(1, Math.max(0, g.progress || 0)));
  }
});

// ---------------------------------------------------------------------------
// 10. Alpha clamping edges
// ---------------------------------------------------------------------------
test('finishRenderFrame clamps alpha to [0, 1] including the phase-exit edge', () => {
  const view = createRenderView(DT);
  finishRenderFrame(view, 0.25 * DT, DT);
  assert.equal(view.alpha, 0.25);
  finishRenderFrame(view, 1.5 * DT, DT); // loop exited early on win/lose with accumulator >= DT
  assert.equal(view.alpha, 1, 'upper clamp');
  finishRenderFrame(view, -0.5 * DT, DT);
  assert.equal(view.alpha, 0, 'lower clamp');
  finishRenderFrame(view, 0.5 * DT, 0);
  assert.equal(view.alpha, 0, 'defensive dt <= 0');
  // With alpha clamped to 1, resolve returns current progress (never beyond):
  const g = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.6 };
  snapshotRenderView(view, [g]);
  g.progress = 0.7;
  finishRenderFrame(view, 5 * DT, DT);
  assert.equal(view.alpha, 1);
  assert.equal(resolveRenderProgress(view, g), 0.7, 'alpha 1 renders current, never past it');
});

test('phase-exit edge in the live loop: a win mid-frame never renders past 1', () => {
  // Battle level where the player wins quickly; the while-loop exits on the
  // phase change with a possibly non-zero accumulator.
  const level = {
    id: 97, name: 'QuickWin', aiCadence: 8,
    towers: [
      { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 50 },
      { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 1 },
    ],
    links: [['a', 'b']],
  };
  const dts = jitteredSeries(144, 1500); // ~10s: capture lands around 5.5s (regrowth delays it)
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    level,
    useView: true,
    track: makeFirstGroupTracker(),
  });
  assert.equal(run.game.phase, 'won', 'battle was won');
  for (const v of run.tracked) {
    if (v === null) continue;
    assert.ok(v >= 0 && v <= 1, `rendered ${v} within [0,1] after win`);
  }
  for (const fr of run.frames) {
    assert.ok(fr.alpha >= 0 && fr.alpha <= 1, `alpha ${fr.alpha} clamped`);
  }
});

// ---------------------------------------------------------------------------
// 11. Steady-state pools (no per-frame allocations)
// ---------------------------------------------------------------------------
test('steady state: view arrays and caller pool are reused, lengths stay bounded', () => {
  const dts = jitteredSeries(120, 900);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
  });
  const view = run.view;
  // Drive more frames manually to observe pool identity across frames.
  const prevGroupsRef = view.prevGroups;
  const arrivedRef = view.arrived;
  const renderListRef = run.renderList;
  const game = run.game;
  let accumulator = 0;
  let maxPrev = 0;
  let maxArrived = 0;
  let maxRender = 0;
  for (let f = 0; f < 600; f++) {
    accumulator += dts[f % dts.length];
    let loops = 0;
    while (accumulator >= DT && loops < 6 && game.phase === 'playing') {
      snapshotRenderView(view, game.groups);
      step(game, DT);
      collectArrivals(view);
      accumulator -= DT;
      loops++;
    }
    if (loops === 6) accumulator = 0;
    finishRenderFrame(view, accumulator, DT);
    view.renderArrived = game.phase === 'playing';
    collectRenderGroups(view, game.groups, run.renderList);
    maxPrev = Math.max(maxPrev, view.prevGroups.length);
    maxArrived = Math.max(maxArrived, view.arrived.length);
    maxRender = Math.max(maxRender, run.renderList.length);
    assert.equal(view.prevGroups, prevGroupsRef, 'prevGroups array identity stable');
    assert.equal(view.arrived, arrivedRef, 'arrived array identity stable');
    assert.equal(run.renderList, renderListRef, 'caller pool identity stable');
  }
  // One stream dispatches 1/s and a march takes 2.5s: at most ~3 concurrent
  // groups plus at most a few arrivals per step — pools stay small and bounded.
  assert.ok(maxPrev <= 8, `prevGroups bounded (max ${maxPrev})`);
  assert.ok(maxArrived <= 8, `arrived bounded (max ${maxArrived})`);
  assert.ok(maxRender <= 16, `renderList bounded (max ${maxRender})`);
});

// ---------------------------------------------------------------------------
// 12. Demo-style accumulator (cap 5, no remainder drop) works with the module
// ---------------------------------------------------------------------------
test('demo-style loop (cap 5, no remainder drop) stays smooth and resets cleanly', () => {
  const dts = exactSeries(120, 600);
  const run = driveGame(dts, {
    inputs: [{ frame: 0, from: 'a', to: 'b', owner: PLAYER }],
    useView: true,
    demoCaps: true,
    track: makeFirstGroupTracker(),
  });
  const firstNull = run.tracked.indexOf(null, 5);
  const to = firstNull === -1 ? 600 : firstNull;
  const dView = deltasOf(run.tracked, 10, to);
  assert.equal(countZeros(dView), 0, 'demo loop: no zero-motion frames with the view');
  assert.ok(maxAdjacentRatio(dView) < 1.5, 'demo loop: smooth deltas');
  // Demo reset path: resetRenderView on recreate clears everything.
  resetRenderView(run.view);
  assert.equal(run.view.hasPrev, false);
  assert.equal(run.view.arrived.length, 0);
});
