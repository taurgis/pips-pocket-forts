// SPDX-License-Identifier: MIT
// Presentation-only render interpolation for marching groups.
//
// Fase 1 of the render-interpolation plan (docs/reference/render-interpolation-measurements.md).
// Pure module: no DOM, no three.js, no imports except the simulation constant
// GROUP_SPEED from engine.js. Node-testable (tests/render-interpolation.test.js).
//
// PURPOSE
//   The live loop runs the simulation at a fixed DT = 1/60 inside an accumulator
//   (src/main.js frame()). On displays faster than 60Hz — and on any display whose
//   frame timestamps are not exact multiples of DT — a render frame often runs zero
//   simulation ticks, followed by a frame that runs one or more. Rendered group
//   positions then alternate between "no movement" and "multi-tick jump", which
//   reads as judder/vibration (measured in docs/reference/render-interpolation-measurements.md
//   and docs/reference/animal-vibration-metrics.json -> highRefreshQuantization).
//
//   This module computes a smooth RENDER progress per marching group:
//     renderProgress = lerp(progress before the last step, progress now, alpha)
//   with alpha = accumulator / DT. The world is rendered one fixed tick behind the
//   simulation (a deliberate, documented +1 tick = 16.7ms presentation latency for
//   group motion only), which makes rendered motion a linear function of wall-clock
//   time at any refresh rate. Discrete state (towers, troop counts, streams,
//   captures, labels, HUD) is NOT interpolated and keeps rendering current state.
//
// CONTRACT (do not break)
//   1. Presentation only. Nothing here ever writes simulation state: group objects,
//      game.groups, towers and streams are only read. The adaptive AI and the
//      headless oracle keep reading the true group.progress, so simulation parity
//      (dt = 1/60, arrival order, oracle results) is preserved by construction.
//   2. Group-object identity is preserved. prevProgress is a WeakMap keyed by the
//      group object and the pooled arrays hold those same references, because
//      CadetBatch.motion and AnimalMotion._groupStates key per-cadet state by group
//      object (the convoy/vibration fix). Never clone, wrap or proxy groups.
//   3. No per-frame allocations in steady state: prevGroups/arrived are pooled
//      arrays owned by the view, collectRenderGroups writes into a caller-owned
//      pooled array, and the WeakMap is created once per view (and on reset).
//   4. dt stays 1/60 and the accumulator caps in main.js are untouched; this module
//      only observes the accumulator through finishRenderFrame.
//   5. progressPerTick (dt * GROUP_SPEED) must equal the per-step progress advance
//      in engine.js step() (`g.progress += dt * GROUP_SPEED` with the same dt);
//      createRenderView(dt) derives it from the same GROUP_SPEED export.
//
// CALL SEQUENCE
//   Per fixed step, inside the accumulator while-loop in main.js frame():
//     snapshotRenderView(view, game.groups); // BEFORE step(game, DT)
//     step(game, DT);                        // the only simulation writer
//     collectArrivals(view);                 // AFTER step: detect this step's arrivals
//   Once per rendered frame, after the loop (also when paused: the frozen
//   accumulator reproduces the frozen alpha):
//     finishRenderFrame(view, accumulator, DT);
//     view.renderArrived = <actively stepping>; // see below
//     collectRenderGroups(view, game.groups, renderList); // caller-owned pool
//     resolveRenderProgress(view, group)     // per group in renderList
//
//   renderArrived: arrived groups stay renderable only while the game is actively
//   stepping (!paused && game.phase === 'playing'). When stepping stops (pause,
//   win/lose, map, menu) the caller sets renderArrived = false so an arrived cadet
//   never hangs frozen mid-link on a result screen. The caller calls
//   resetRenderView(view) on level switches, menu/demo transitions and after
//   window.__PIP__.stepSimulation (which steps without snapshots).
//
//   A null view is accepted by collectRenderGroups/resolveRenderProgress and
//   reproduces the legacy behavior exactly (current groups only, clamped current
//   progress), so call sites can call unconditionally and use view = null as a
//   kill-switch.

import { GROUP_SPEED } from '../core/simulation.js';

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Create the per-game presentation state. One view per independently stepped
 * game: the live battle and the menu demo each need their own (main.js owns
 * gameView and demoView). `dt` is the fixed simulation step (1/60 in main.js).
 */
export function createRenderView(dt) {
  return {
    alpha: 0, // accumulator / dt, clamped to [0, 1]; frozen while paused
    hasPrev: false, // false until the first snapshot: resolve then returns current
    renderArrived: false, // caller-set: may arrived groups be rendered?
    prevGroups: [], // pooled: group refs as of before the last step
    arrived: [], // pooled: groups that arrived during the last step
    prevProgress: new WeakMap(), // group object -> progress before the last step
    progressPerTick: dt * GROUP_SPEED,
  };
}

/**
 * Full reset for level switches, menu/demo transitions and diagnostic stepping
 * (window.__PIP__.stepSimulation). Drops all snapshot state so the next render
 * returns current progress until a fresh snapshot exists — never a stale lerp.
 */
export function resetRenderView(view) {
  view.alpha = 0;
  view.hasPrev = false;
  view.renderArrived = false;
  view.prevGroups.length = 0;
  view.arrived.length = 0;
  view.prevProgress = new WeakMap();
}

/**
 * Snapshot the current groups BEFORE a fixed step. Pooled: the same array and
 * WeakMap are reused every step; only entries are overwritten. Also clears
 * `arrived`, so after a multi-step frame only the LAST step's arrivals remain
 * renderable — earlier arrivals in the same frame lie outside the render window
 * [T(N-1), T(N)) and must not be drawn.
 */
export function snapshotRenderView(view, groups) {
  view.prevGroups.length = 0;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    view.prevGroups.push(group);
    view.prevProgress.set(group, group.progress);
  }
  view.arrived.length = 0;
  view.hasPrev = true;
}

/**
 * Collect this step's arrivals AFTER the step. The engine removes groups with
 * progress >= 1 during step(); any snapshot entry that now reads >= 1 arrived
 * during this step. Their pre-step progress stays available in prevProgress.
 */
export function collectArrivals(view) {
  const prev = view.prevGroups;
  for (let i = 0; i < prev.length; i++) {
    if (prev[i].progress >= 1) view.arrived.push(prev[i]);
  }
}

/**
 * Observe the accumulator once per rendered frame, after the step loop.
 * alpha is clamped to [0, 1]: the upper clamp covers the edge where the loop
 * exits early on a phase change (win/lose) with accumulator still >= dt, and
 * the lower clamp is defensive. While paused the accumulator does not move, so
 * alpha — and therefore the rendered frame — stays frozen.
 */
export function finishRenderFrame(view, accumulator, dt) {
  if (!(dt > 0)) {
    view.alpha = 0;
    return;
  }
  view.alpha = clamp01(accumulator / dt);
}

/**
 * Fill the caller-owned pooled array `out` with the groups to render this
 * frame: all current groups (in their current order, so existing pose slots
 * keep their indices), then — only while view.renderArrived — the groups that
 * arrived during the last step. Arrived groups render toward progress 1 during
 * the arrival window and drop out at the next snapshot. With a null view, `out`
 * receives exactly the current groups (legacy behavior).
 */
export function collectRenderGroups(view, groups, out) {
  out.length = 0;
  for (let i = 0; i < groups.length; i++) out.push(groups[i]);
  if (view && view.renderArrived) {
    for (let i = 0; i < view.arrived.length; i++) out.push(view.arrived[i]);
  }
  return out;
}

/**
 * Render progress for one group, in [0, 1]. Reads group.progress; never writes
 * it. Rules:
 *   - no snapshot yet (or null view): current progress, clamped (legacy);
 *   - group present in the last snapshot: lerp(prev, min(cur, 1), alpha);
 *   - group spawned during the last step (no snapshot entry): the engine
 *     dispatches BEFORE the progress advance, so a fresh group moved exactly
 *     one tick from 0 and prev = max(0, cur - progressPerTick) = 0 — it renders
 *     from the segment start instead of popping in at one tick of progress;
 *   - arrived groups (cur >= 1): cur clamps to 1, so they render
 *     lerp(prev, 1, alpha) — approaching the target, never past it, never
 *     predicting an outcome. Arrival stays tick-quantized but honest.
 */
export function resolveRenderProgress(view, group) {
  const raw = group.progress || 0;
  if (!view || !view.hasPrev) return clamp01(raw);
  const cur = raw < 1 ? raw : 1;
  const prev = view.prevProgress.get(group);
  // Spawn rule: no snapshot entry means the group was dispatched during the
  // last step and advanced exactly one tick from 0.
  const back = cur - view.progressPerTick;
  const from = prev !== undefined ? prev : (back > 0 ? back : 0);
  return clamp01(from + (cur - from) * view.alpha);
}
