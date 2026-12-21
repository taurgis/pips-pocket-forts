// SPDX-License-Identifier: MIT
// Focused tests for the production diagnostics lockdown (audit finding M5):
// default production exposes only frozen read-only snapshot diagnostics on
// window.__PIP__; the full mutable proof API requires the explicit
// ?pip-proof=1 opt-in. See src/platform/diagnostics.js and src/main.js.
//
// The API factories are pure and tested here in Node with mock deps. The
// wiring tests read the real sources to guard the integration points that
// cannot run in Node: main.js must delegate to exposeDiagnostics (no direct
// window.__PIP__ assignment), the browser proof runners must opt in via
// ?pip-proof=1, and the PWA offline smoke must keep working against the
// default read-only surface (it may not reference proof-only keys).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROOF_QUERY_PARAM,
  isProofMode,
  createDiagnosticsApi,
  createProofApi,
  exposeDiagnostics,
  DIAGNOSTIC_KEYS,
  PROOF_KEYS,
} from '../src/platform/diagnostics.js';

const rootUrl = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, rootUrl), 'utf8');

function makeDeps(overrides = {}) {
  const calls = [];
  const liveGame = { phase: 'playing', streams: [] };
  const liveBoard = { engine: { renderer: {} } };
  const deps = {
    getState: () => 'menu',
    getRenderInfo: () => ({ calls: 42, triangles: 1000, render: { calls: 42 }, nested: { list: [1, 2] } }),
    getQuality: () => ({ tier: 'high', total: 180 }),
    getAudioStats: () => ({ state: 'running', muted: false }),
    getGame: () => liveGame,
    getDemo: () => null,
    getBoard: () => liveBoard,
    startLevel: (index) => calls.push(['startLevel', index]),
    showMenu: () => calls.push(['showMenu']),
    stepSimulation: (seconds) => calls.push(['stepSimulation', seconds]),
    recordAudio: (seconds) => calls.push(['recordAudio', seconds]),
    ...overrides,
  };
  return { deps, calls, liveGame, liveBoard };
}

// --- query flag parsing -------------------------------------------------------

test('isProofMode: only the explicit pip-proof parameter opts in', () => {
  assert.equal(PROOF_QUERY_PARAM, 'pip-proof');
  assert.equal(isProofMode(''), false);
  assert.equal(isProofMode('?'), false);
  assert.equal(isProofMode('?audio-proof=1'), false, 'audio-proof alone must not enable the mutable API');
  assert.equal(isProofMode('?x=pip-proof'), false, 'parameter value must not count');
  assert.equal(isProofMode('?PIP-PROOF=1'), false, 'parameter names are case-sensitive');
  assert.equal(isProofMode('?pip-proof=1'), true);
  assert.equal(isProofMode('?pip-proof'), false, 'a bare parameter must not enable mutable proof mode');
  assert.equal(isProofMode('?pip-proof=0'), false, 'an explicit zero must not enable mutable proof mode');
  assert.equal(isProofMode('?pip-proof=true'), false, 'only the exact value 1 opts in');
  assert.equal(isProofMode('?audio-proof=1&pip-proof=1'), true);
  assert.equal(isProofMode('?pip-proof=1&audio-proof=1'), true);
  assert.equal(isProofMode(undefined), false);
  assert.equal(isProofMode(null), false);
});

// --- default mode: read-only diagnostics only ---------------------------------

test('default API exposes exactly the read-only diagnostic keys and is frozen', () => {
  const { deps } = makeDeps();
  const api = createDiagnosticsApi(deps);
  assert.deepEqual(Object.keys(api).sort(), [...DIAGNOSTIC_KEYS].sort());
  assert.equal(api.mode, 'diagnostics');
  assert.ok(Object.isFrozen(api));
  for (const key of PROOF_KEYS) {
    assert.equal(api[key], undefined, `default mode must not expose ${key}`);
    assert.ok(!(key in api), `default mode must not have ${key} on the prototype chain either`);
  }
  // ESM is strict mode: writing to the frozen API throws.
  assert.throws(() => { api.getState = () => 'hacked'; }, TypeError);
  assert.throws(() => { api.startLevel = () => {}; }, TypeError);
});

test('default API getters return detached snapshots, never live references', () => {
  const { deps, liveGame } = makeDeps({
    // Simulate a regression: a dep leaking a live object + a function.
    getRenderInfo: () => ({ calls: 7, ref: liveGame, fn: () => 'nope', nested: { list: [1, 2] } }),
  });
  const api = createDiagnosticsApi(deps);

  const first = api.getRenderInfo();
  assert.equal(first.calls, 7);
  assert.equal(typeof first.fn, 'undefined', 'functions must be stripped at the snapshot boundary');
  assert.notEqual(first.ref, liveGame, 'live object references must be detached');
  assert.deepEqual(first.ref, { phase: 'playing', streams: [] });

  // Mutating a returned snapshot must not affect later calls or the source.
  first.calls = -1;
  first.nested.list.push(99);
  first.ref.phase = 'mutated';
  const second = api.getRenderInfo();
  assert.equal(second.calls, 7);
  assert.deepEqual(second.nested.list, [1, 2]);
  assert.equal(second.ref.phase, 'playing');
  assert.equal(liveGame.phase, 'playing');
  assert.notEqual(first, second);
  assert.notEqual(first.nested, second.nested);

  assert.equal(api.getState(), 'menu');
  assert.deepEqual(api.getQuality(), { tier: 'high', total: 180 });
  assert.deepEqual(api.getAudioStats(), { state: 'running', muted: false });
});

test('default API maps undefined dep results to null (JSON-safe)', () => {
  const { deps } = makeDeps({ getDemo: () => undefined, getRenderInfo: () => undefined });
  const api = createDiagnosticsApi(deps);
  assert.equal(api.getRenderInfo(), null);
});

// --- proof mode: full mutable API ---------------------------------------------

test('proof API exposes diagnostics + proof keys and delegates mutators', () => {
  const { deps, calls, liveGame, liveBoard } = makeDeps();
  const api = createProofApi(deps);
  assert.deepEqual(Object.keys(api).sort(), [...DIAGNOSTIC_KEYS, ...PROOF_KEYS].sort());
  assert.equal(api.mode, 'proof');

  // Live identity: proof harnesses intentionally mutate through these.
  assert.equal(api.getGame(), liveGame);
  assert.equal(api.getBoard(), liveBoard);
  assert.equal(api.getDemo(), null);

  api.startLevel(3);
  api.showMenu();
  api.stepSimulation(1 / 60);
  api.recordAudio(6);
  api.recordAudio(); // default seconds is applied by the main.js dep, not here
  assert.deepEqual(calls, [
    ['startLevel', 3],
    ['showMenu'],
    ['stepSimulation', 1 / 60],
    ['recordAudio', 6],
    ['recordAudio', undefined],
  ]);

  assert.equal(api.getState(), 'menu');
  assert.deepEqual(api.getQuality(), { tier: 'high', total: 180 });
  assert.deepEqual(api.getAudioStats(), { state: 'running', muted: false });
});

test('proof API does not snapshot: dep results pass through by reference', () => {
  const stableInfo = { calls: 1, nested: { list: [1] } };
  const { deps } = makeDeps({ getRenderInfo: () => stableInfo });
  const api = createProofApi(deps);
  assert.equal(api.getRenderInfo(), stableInfo, 'proof mode must not detach live diagnostics');
});

// --- exposeDiagnostics mode selection ------------------------------------------

test('exposeDiagnostics installs the mode-appropriate API on the target', () => {
  const { deps } = makeDeps();

  const plain = {};
  const diagApi = exposeDiagnostics(plain, '', deps);
  assert.equal(plain.__PIP__, diagApi);
  assert.equal(diagApi.mode, 'diagnostics');
  assert.ok(Object.isFrozen(diagApi));
  assert.equal(diagApi.startLevel, undefined);

  const audioOnly = {};
  assert.equal(exposeDiagnostics(audioOnly, '?audio-proof=1', deps).mode, 'diagnostics');

  const proof = {};
  const proofApi = exposeDiagnostics(proof, '?pip-proof=1', deps);
  assert.equal(proof.__PIP__, proofApi);
  assert.equal(proofApi.mode, 'proof');
  assert.equal(typeof proofApi.startLevel, 'function');
  assert.equal(typeof proofApi.getBoard, 'function');

  const both = {};
  assert.equal(exposeDiagnostics(both, '?audio-proof=1&pip-proof=1', deps).mode, 'proof');
});

// --- wiring guards (source-level; no browser needed) ---------------------------

test('src/main.js delegates to exposeDiagnostics and keeps the boot guard', () => {
  const main = read('src/main.js');
  assert.ok(main.includes("import { exposeDiagnostics } from './platform/diagnostics.js';"),
    'main.js must import exposeDiagnostics from src/platform/diagnostics.js');
  assert.ok(main.includes('exposeDiagnostics(window, window.location.search,'),
    'main.js must select the API mode from window.location.search');
  assert.ok(!/window\.__PIP__\s*=/.test(main),
    'main.js must not assign window.__PIP__ directly (bypasses the lockdown)');
  assert.ok(main.includes('__PIP_UNSUPPORTED__'),
    'main.js must keep the unsupported-browser boot guard');
});

test('browser proof runners explicitly opt in with ?pip-proof=1', () => {
  for (const file of ['tools/path-ab-proof.mjs', 'tools/postfx-ab.mjs', 'tools/particle-budget-ab.mjs']) {
    const source = read(file);
    assert.ok(source.includes('?pip-proof=1'), `${file} must open the app with ?pip-proof=1`);
    assert.ok(source.includes("mode === 'proof'"), `${file} boot check must assert proof mode`);
  }
  const audioRun = read('tools/audio-proof/run.mjs');
  assert.ok(audioRun.includes('audio-proof=1&pip-proof=1'),
    'tools/audio-proof/run.mjs must open with ?audio-proof=1&pip-proof=1');
  const audioProof = read('tools/audio-proof/proof.js');
  assert.ok(audioProof.includes("PIP.mode !== 'proof'"),
    'tools/audio-proof/proof.js must fail loudly when proof mode is missing');
  const anatomy = read('tools/live-anatomy-runtime.js');
  assert.ok(anatomy.includes('?pip-proof=1'),
    'tools/live-anatomy-runtime.js must document/guard the ?pip-proof=1 opt-in');
});

test('PWA offline smoke only relies on the default read-only surface', () => {
  const smoke = read('tests/helpers/pwa-offline-smoke.mjs');
  assert.ok(smoke.includes('Boolean(window.__PIP__)'), 'smoke still waits for window.__PIP__');
  assert.ok(smoke.includes('window.__PIP__.getRenderInfo()'), 'smoke still reads render diagnostics');
  assert.ok(smoke.includes('window.__PIP__.getState()'), 'smoke still reads the app state');
  for (const key of PROOF_KEYS) {
    assert.ok(!smoke.includes(`__PIP__.${key}`),
      `pwa-offline-smoke.mjs must not use proof-only __PIP__.${key} (it runs against default production)`);
  }
});
