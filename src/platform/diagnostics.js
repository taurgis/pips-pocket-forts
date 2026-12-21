// SPDX-License-Identifier: MIT
// Production diagnostics lockdown for `window.__PIP__` (audit finding M5,
// docs/research/topnotch-visual-technical-audit.md §2.11).
//
// Two modes, selected per page load by the query string:
//
//   - Default production (no query flag): `window.__PIP__` exposes ONLY safe
//     read-only diagnostics. Every getter returns a detached snapshot of
//     JSON-safe primitives — never a live game/board/engine object and never a
//     mutator. The API object itself is frozen.
//   - Proof mode (`?pip-proof=1`, explicit opt-in): the full mutable proof API
//     used by the browser proof harnesses (tools/path-ab-proof.mjs,
//     tools/postfx-ab.mjs, tools/particle-budget-ab.mjs, tools/audio-proof/,
//     tools/live-anatomy-runtime.js): live getGame/getDemo/getBoard objects plus
//     startLevel/showMenu/stepSimulation/recordAudio.
//
// This module is pure (no browser globals at import time) so
// tests/diagnostics.test.js can verify both modes in Node. src/main.js wires
// the real getters via exposeDiagnostics(window, location.search, deps).
//
// The mutable API requires the exact value `?pip-proof=1`; a bare parameter,
// `?pip-proof=0`, or any other value stays in read-only diagnostics mode.
// The flag is not a security boundary — it keeps the mutable handle out of
// the default production surface.

export const PROOF_QUERY_PARAM = 'pip-proof';

/** True when the query string explicitly opts in to the mutable proof API. */
export function isProofMode(search) {
  return new URLSearchParams(typeof search === 'string' ? search : '').get(PROOF_QUERY_PARAM) === '1';
}

/** Keys present in BOTH modes (read-only diagnostics). */
export const DIAGNOSTIC_KEYS = Object.freeze([
  'mode', 'getState', 'getRenderInfo', 'getQuality', 'getAudioStats',
]);

/** Keys present ONLY in proof mode (live objects + mutators). */
export const PROOF_KEYS = Object.freeze([
  'getGame', 'getDemo', 'getBoard', 'startLevel', 'showMenu', 'stepSimulation', 'recordAudio',
]);

/**
 * Detached JSON-safe copy enforced at the diagnostics boundary: even if a dep
 * getter regresses and returns a live object (or a function), default-mode
 * callers only ever see plain data. undefined maps to null (JSON cannot
 * represent it); functions are dropped by the round-trip.
 */
function snapshot(value) {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

/**
 * Default production API. Frozen; getters return snapshots only.
 * deps must provide: getState, getRenderInfo, getQuality, getAudioStats.
 */
export function createDiagnosticsApi(deps) {
  return Object.freeze({
    mode: 'diagnostics',
    getState: () => snapshot(deps.getState()),
    getRenderInfo: () => snapshot(deps.getRenderInfo()),
    getQuality: () => snapshot(deps.getQuality()),
    getAudioStats: () => snapshot(deps.getAudioStats()),
  });
}

/**
 * Full mutable proof API (?pip-proof=1 only). NOT frozen and NOT snapshotted:
 * proof harnesses intentionally reach into live objects and mutate state.
 * deps must provide everything createDiagnosticsApi needs plus:
 * getGame, getDemo, getBoard, startLevel, showMenu, stepSimulation, recordAudio.
 */
export function createProofApi(deps) {
  return {
    mode: 'proof',
    getState: () => deps.getState(),
    getRenderInfo: () => deps.getRenderInfo(),
    getQuality: () => deps.getQuality(),
    getAudioStats: () => deps.getAudioStats(),
    getGame: () => deps.getGame(),
    getDemo: () => deps.getDemo(),
    getBoard: () => deps.getBoard(),
    startLevel: (index) => deps.startLevel(index),
    showMenu: () => deps.showMenu(),
    stepSimulation: (seconds) => deps.stepSimulation(seconds),
    recordAudio: (seconds) => deps.recordAudio(seconds),
  };
}

/**
 * Install the mode-appropriate API as `target.__PIP__` and return it.
 * `search` is a query string such as window.location.search.
 */
export function exposeDiagnostics(target, search, deps) {
  const api = isProofMode(search) ? createProofApi(deps) : createDiagnosticsApi(deps);
  target.__PIP__ = api;
  return api;
}
