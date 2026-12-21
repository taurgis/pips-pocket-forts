// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AnimalMotion,
  GAITS,
  MOTION_STATES,
  speciesRuntime,
  hash01,
  clamp,
  frac,
  smoothstep,
  gaitWeights,
  evalBob,
  evalPulses,
  evalSuspension,
  footTarget,
  solveTwoBoneIK,
  fkFoot,
  quatFromEuler,
  quatMultiply,
  quatRotateVec,
} from '../src/render/animals/animal-motion.js';
import { RIG_SPECS, SPECIES_IDS, CADET_SCALE } from '../src/render/animals/animal-rig-data.js';

const DT = 1 / 60;

/** Synthetic clearance-safe pose (mirrors CadetBatch.computePoses output). */
function makePose(over = {}) {
  return {
    progress: 0, distance: 0, speed: 0,
    x: 0, z: 0, groundY: 0.34, heading: 0, scale: 1,
    ...over,
  };
}

/** Run a march: distance advances linearly at `speed` wu/s for `seconds`. */
function runMarch(motion, species, key, seconds, speed, outRoot, outParts, poseOver = {}) {
  const L = 10;
  const frames = Math.round(seconds / DT);
  for (let f = 0; f < frames; f++) {
    motion.beginFrame(DT);
    const dist = speed * (f + 1) * DT;
    const pose = makePose({
      progress: Math.min(1, dist / L),
      distance: dist,
      speed,
      x: dist,
      ...poseOver,
    });
    motion.update(key, species, pose, outRoot, outParts);
  }
}

test('hash01 is deterministic, in [0,1), and well spread', () => {
  assert.equal(hash01('abc'), hash01('abc'));
  assert.notEqual(hash01('abc'), hash01('abd'));
  const values = new Set();
  for (let i = 0; i < 200; i++) {
    const v = hash01(`key-${i}`);
    assert.ok(v >= 0 && v < 1);
    values.add(v);
  }
  assert.ok(values.size > 190, 'hash should spread across keys');
});

test('no Math.random anywhere in the animation modules (determinism rule)', () => {
  const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  for (const f of ['animal-rig-data.js', 'animal-rig.js', 'animal-motion.js', 'ArticulatedCadetBatch.js']) {
    const src = stripComments(readFileSync(new URL(`../src/render/animals/${f}`, import.meta.url), 'utf8'));
    assert.ok(!src.includes('Math.random'), `${f} must not use Math.random`);
  }
});

test('gaitWeights sums to 1 and blends across thresholds', () => {
  const out = new Float32Array(8);
  const fox = GAITS.fox;
  gaitWeights(fox, 0.1, out);
  assert.deepEqual(Array.from(out.slice(0, 3)), [1, 0, 0]);
  gaitWeights(fox, 10, out);
  assert.deepEqual(Array.from(out.slice(0, 3)), [0, 0, 1]);
  gaitWeights(fox, 0.45, out); // mid walk->trot blend [0.3, 0.6]
  const sum = out[0] + out[1] + out[2];
  assert.ok(Math.abs(sum - 1) < 1e-6);
  assert.ok(out[0] > 0 && out[1] > 0, 'mid-blend mixes walk and trot');
  assert.equal(out[2], 0);
  // single-gait species always full weight
  gaitWeights(GAITS.rabbit, 0.01, out);
  assert.equal(out[0], 1);
  gaitWeights(GAITS.rabbit, 99, out);
  assert.equal(out[0], 1);
});

test('evalBob shapes: abssin peak count and pulse localization', () => {
  const abssin = { type: 'abssin', amp: 0.05, freqMul: 2 };
  let peaks = 0;
  let prevPrev = evalBob(abssin, 0);
  let prev = evalBob(abssin, 0.001);
  for (let i = 2; i <= 1000; i++) {
    const v = evalBob(abssin, i / 1000);
    if (prev >= prevPrev && v < prev && prev > 0.04) peaks++; // local maximum
    prevPrev = prev;
    prev = v;
  }
  assert.equal(peaks, 2, 'freqMul 2 -> two bob peaks per cycle');
  const pulses = { type: 'pulses', amp: 0.1, pulses: [[0.5, 0.1]] };
  assert.ok(evalBob(pulses, 0.5) > 0.09);
  assert.equal(evalBob(pulses, 0.1), 0);
  assert.equal(evalBob(pulses, 0.9), 0);
});

test('evalPulses and evalSuspension behave', () => {
  assert.ok(Math.abs(evalPulses([[0.5, 0.1, 0.2]], 0.5) - 0.2) < 1e-9);
  assert.equal(evalPulses([[0.5, 0.1, 0.2]], 0.0), 0);
  assert.ok(evalSuspension([[0.4, 0.6]], 0.5) > 0.99);
  assert.equal(evalSuspension([[0.4, 0.6]], 0.1), 0);
});

test('foot planting: stance foot is world-fixed (target-level invariant)', () => {
  // For every species/gait/leg: during stance, foot world z = rootZ + target.z
  // must stay constant while the root advances exactly `stride` per cycle.
  const out = { y: 0, z: 0 };
  for (const species of SPECIES_IDS) {
    const G = GAITS[species];
    const rt = speciesRuntime(species);
    for (const gait of G.gaits) {
      for (const leg of rt.legs) {
        const duty = leg.fore && gait.dutyFore != null ? gait.dutyFore : gait.duty;
        const bob = 0.05; // arbitrary constant root rise
        const stride = G.strideRef;
        const legPhase = gait.legPhase[leg.legId] || 0;
        let worldZ0 = null;
        for (let k = 0; k <= 20; k++) {
          const phase = (k / 20) * duty * 0.999; // inside stance
          // footTarget adds legPhase internally, so pass u = phase - legPhase
          footTarget(gait, leg, frac(phase - legPhase), bob, out, stride);
          // root advances `stride` per cycle: at cycle fraction `phase`, rootZ = stride*phase
          const worldZ = stride * phase + out.z;
          if (worldZ0 === null) worldZ0 = worldZ;
          assert.ok(Math.abs(worldZ - worldZ0) < 1e-9,
            `${species}/${gait.name}/${leg.legId} stance foot must be world-fixed (got ${worldZ} vs ${worldZ0})`);
          assert.ok(Math.abs(out.y - -bob) < 1e-12, 'stance foot y compensates bob exactly');
        }
      }
    }
  }
});

test('foot target is continuous across the cycle boundary (swing returns)', () => {
  const out = { y: 0, z: 0 };
  const G = GAITS.squirrel;
  const gait = G.gaits[1]; // bound
  const rt = speciesRuntime('squirrel');
  const leg = rt.legs[0];
  const legPhase = gait.legPhase[leg.legId] || 0;
  footTarget(gait, leg, frac(0.9999 - legPhase), 0, out, G.strideRef);
  const zEnd = out.z;
  footTarget(gait, leg, frac(0 - legPhase), 0, out, G.strideRef);
  const zStart = out.z;
  assert.ok(Math.abs(zEnd - zStart) < 0.02, `cycle wrap z continuity (${zEnd} vs ${zStart})`);
});

test('2-bone IK roundtrip: FK reaches reachable targets exactly', () => {
  const ik = { thigh: 0, shin: 0, reachable: true };
  const fk = [0, 0];
  const L1 = 0.165, L2 = 0.165;
  for (const kneeDir of [1, -1]) {
    for (let i = 0; i < 50; i++) {
      const footY = -0.05 + 0.2 * hash01(`y${i}`);
      const footZ = -0.25 + 0.5 * hash01(`z${i}`);
      const hipY = 0.30, hipZ = 0;
      const d = Math.hypot(footY - hipY, footZ - hipZ);
      if (d > L1 + L2 - 1e-4 || d < Math.abs(L1 - L2) + 1e-4) continue; // reachable only
      solveTwoBoneIK(hipY, hipZ, footY, footZ, L1, L2, kneeDir, ik);
      assert.ok(ik.reachable);
      fkFoot(hipY, hipZ, L1, L2, ik.thigh, ik.shin, fk);
      assert.ok(Math.abs(fk[0] - footY) < 1e-6, `FK y ${fk[0]} vs ${footY}`);
      assert.ok(Math.abs(fk[1] - footZ) < 1e-6, `FK z ${fk[1]} vs ${footZ}`);
    }
  }
});

test('2-bone IK clamps unreachable targets without NaN', () => {
  const ik = { thigh: 0, shin: 0, reachable: true };
  const fk = [0, 0];
  solveTwoBoneIK(0.3, 0, -5, 5, 0.165, 0.165, 1, ik); // far outside reach
  assert.equal(ik.reachable, false);
  assert.ok(Number.isFinite(ik.thigh) && Number.isFinite(ik.shin));
  fkFoot(0.3, 0, 0.165, 0.165, ik.thigh, ik.shin, fk);
  const d = Math.hypot(fk[0] - 0.3, fk[1]);
  assert.ok(Math.abs(d - (0.165 + 0.165 - 1e-5)) < 1e-4, 'clamped to max reach');
  solveTwoBoneIK(0.3, 0, 0.3, 0, 0.165, 0.165, 1, ik); // target at hip (degenerate)
  assert.ok(Number.isFinite(ik.thigh) && Number.isFinite(ik.shin));
});

test('quaternion helpers compose like the shader (rotate + multiply)', () => {
  const q = new Float32Array(4);
  const v = new Float32Array(3);
  const out = new Float32Array(3);
  quatFromEuler(Math.PI / 2, 0, 0, q, 0); // +90deg around X
  v[0] = 0; v[1] = -1; v[2] = 0; // down vector
  quatRotateVec(q, 0, v, 0, out, 0);
  // rotX(+90): y' = -z... down (0,-1,0) -> (0, 0, -1) (toward -Z)
  assert.ok(Math.abs(out[0]) < 1e-6 && Math.abs(out[1]) < 1e-6 && Math.abs(out[2] + 1) < 1e-6);
  // multiply: two 90deg X rotations = 180deg
  const q2 = new Float32Array(4);
  quatMultiply(q, 0, q, 0, q2, 0);
  quatRotateVec(q2, 0, v, 0, out, 0);
  assert.ok(Math.abs(out[1] - 1) < 1e-6 && Math.abs(out[2]) < 1e-6, '180deg flips down to up');
});

test('frame-rate independence: same distance -> same pose at 30 vs 120 fps', () => {
  const rootA = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const rootB = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const rt = speciesRuntime('squirrel');
  const partsA = new Float32Array(rt.P * 9);
  const partsB = new Float32Array(rt.P * 9);
  const mA = new AnimalMotion(8);
  const mB = new AnimalMotion(8);
  const speed = 0.5;
  // Both runs cover EXACTLY 1.0 wu starting from distance 0 (frame 0 = no move),
  // so the distance-driven phase must match to floating-point precision.
  const runTo = (m, fps, root, parts) => {
    for (let f = 0; ; f++) {
      const dist = (speed * f) / fps;
      if (dist > 1.0 + 1e-9) break;
      m.beginFrame(1 / fps);
      m.update('k', 'squirrel', makePose({ progress: dist / 10, distance: dist, speed, x: dist }), root, parts);
    }
  };
  runTo(mA, 30, rootA, partsA);
  runTo(mB, 120, rootB, partsB);
  assert.ok(Math.abs(rootA.y - rootB.y) < 1e-3, `root y ${rootA.y} vs ${rootB.y}`);
  for (let i = 0; i < partsA.length; i++) {
    assert.ok(Math.abs(partsA[i] - partsB[i]) < 2e-3, `part[${i}] ${partsA[i]} vs ${partsB[i]}`);
  }
});

test('state machine: idle -> march -> land -> idle with finite output throughout', () => {
  const m = new AnimalMotion(8);
  const rt = speciesRuntime('fox');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const key = 'sf';
  const stateOf = () => m._states.get(key).state;
  // idle (no movement)
  for (let f = 0; f < 30; f++) { m.beginFrame(DT); m.update(key, 'fox', makePose(), root, parts); }
  assert.equal(stateOf(), MOTION_STATES.IDLE);
  // march
  runMarch(m, 'fox', key, 1.0, 0.5, root, parts);
  assert.equal(stateOf(), MOTION_STATES.MARCH);
  // arrival -> land
  m.beginFrame(DT);
  m.update(key, 'fox', makePose({ progress: 1, distance: 10, speed: 0 }), root, parts);
  assert.equal(stateOf(), MOTION_STATES.LAND);
  // land -> idle after duration
  for (let f = 0; f < 60; f++) { m.beginFrame(DT); m.update(key, 'fox', makePose({ progress: 1, distance: 10, speed: 0 }), root, parts); }
  assert.equal(stateOf(), MOTION_STATES.IDLE);
  // all outputs finite across the whole run
  for (let i = 0; i < parts.length; i++) assert.ok(Number.isFinite(parts[i]));
  assert.ok(Number.isFinite(root.y));
});

test('march -> idle after 0.6s without movement', () => {
  const m = new AnimalMotion(8);
  const rt = speciesRuntime('owl');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  runMarch(m, 'owl', 'k2', 0.5, 0.5, root, parts); // ends at distance 0.25
  assert.equal(m._states.get('k2').state, MOTION_STATES.MARCH);
  for (let f = 0; f < 45; f++) { m.beginFrame(DT); m.update('k2', 'owl', makePose({ distance: 0.25, speed: 0 }), root, parts); }
  assert.equal(m._states.get('k2').state, MOTION_STATES.IDLE);
});

test('reduced motion scales amplitudes, disables scans, keeps planting exact', () => {
  const run = (reduced) => {
    const m = new AnimalMotion(8);
    m.reducedMotion = reduced;
    const rt = speciesRuntime('rabbit');
    const parts = new Float32Array(rt.P * 9);
    const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
    let maxBob = 0;
    const frames = 240;
    for (let f = 0; f < frames; f++) {
      m.beginFrame(DT);
      const dist = 0.5 * (f + 1) * DT;
      m.update('r', 'rabbit', makePose({ progress: dist / 10, distance: dist, speed: 0.5, x: dist, footOffsetY: 0.08 }), root, parts);
      // root.y = groundY + footOffsetY * scale + bob (clipping-fix rule 3):
      // subtract the lift, otherwise the old no-lift code would pass here.
      maxBob = Math.max(maxBob, root.y - (0.34 + 0.08));
    }
    return { m, parts, root, maxBob };
  };
  const normal = run(false);
  const reduced = run(true);
  assert.ok(reduced.maxBob < normal.maxBob * 0.5,
    `reduced bob ${reduced.maxBob} should be well under normal ${normal.maxBob}`);
  // owl scan disabled under reduced motion
  const scanMax = (reduced) => {
    const m = new AnimalMotion(8);
    m.reducedMotion = reduced;
    const rtOwl = speciesRuntime('owl');
    const partsOwl = new Float32Array(rtOwl.P * 9);
    const rootOwl = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
    let maxYaw = 0;
    for (let f = 0; f < 900; f++) {
      m.beginFrame(DT);
      m.update('owl1', 'owl', makePose(), rootOwl, partsOwl);
      maxYaw = Math.max(maxYaw, Math.abs(m._states.get('owl1').headYaw));
    }
    return maxYaw;
  };
  assert.ok(scanMax(true) < 1e-6, 'no head scan under reduced motion');
  assert.ok(scanMax(false) > 0.2, 'scan active without reduced motion');
});

test('determinism: identical inputs -> identical outputs; distinct keys desynchronize', () => {
  const run = (key) => {
    const m = new AnimalMotion(8);
    const rt = speciesRuntime('squirrel');
    const parts = new Float32Array(rt.P * 9);
    const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
    runMarch(m, 'squirrel', key, 1.5, 0.5, root, parts);
    return { parts: Array.from(parts), root: { ...root } };
  };
  const a = run('link#1');
  const b = run('link#1');
  const c = run('link#2');
  assert.deepEqual(a.parts, b.parts);
  assert.deepEqual(a.root, b.root);
  assert.notDeepEqual(a.parts, c.parts, 'different keys must desynchronize phase');
});

test('hierarchy flattening: child pivots move with parent rotation', () => {
  const m = new AnimalMotion(8);
  const rt = speciesRuntime('rabbit');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const earIdx = rt.idx.get('earL');
  const restEar = [rt.restPivots[earIdx * 3], rt.restPivots[earIdx * 3 + 1], rt.restPivots[earIdx * 3 + 2]];
  let maxDelta = 0;
  for (let f = 0; f < 240; f++) {
    m.beginFrame(DT);
    const dist = 0.5 * (f + 1) * DT;
    m.update('rab', 'rabbit', makePose({ progress: dist / 10, distance: dist, speed: 0.5, x: dist }), root, parts);
    const dx = parts[earIdx * 9] - restEar[0];
    const dy = parts[earIdx * 9 + 1] - restEar[1];
    const dz = parts[earIdx * 9 + 2] - restEar[2];
    maxDelta = Math.max(maxDelta, Math.hypot(dx, dy, dz));
  }
  assert.ok(maxDelta > 1e-3, 'ear pivot must move with head/torso motion');
});

test('no NaN across a seeded sweep of speeds/progress for all species', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const species of SPECIES_IDS) {
    const m = new AnimalMotion(8);
    const rt = speciesRuntime(species);
    const parts = new Float32Array(rt.P * 9);
    const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
    let dist = 0;
    for (let f = 0; f < 400; f++) {
      m.beginFrame(DT * (0.5 + rnd()));
      dist += rnd() * 0.05;
      const pose = makePose({
        progress: rnd() < 0.05 ? 1 : (dist % 10) / 10,
        distance: dist,
        speed: rnd() * 3,
        x: dist, z: rnd() * 2 - 1,
        heading: rnd() * Math.PI * 2,
        scale: 0.5 + rnd() * 0.5,
      });
      m.update(`sweep-${species}`, species, pose, root, parts);
      for (let i = 0; i < parts.length; i++) assert.ok(Number.isFinite(parts[i]), `${species} part[${i}] NaN at frame ${f}`);
      assert.ok(Number.isFinite(root.x) && Number.isFinite(root.y) && Number.isFinite(root.z) && Number.isFinite(root.yaw));
    }
  }
});

test('pruneStale bounds state memory', () => {
  const m = new AnimalMotion(8);
  const rt = speciesRuntime('owl');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  for (let i = 0; i < 50; i++) {
    m.beginFrame(DT);
    m.update(`g${i}`, 'owl', makePose({ distance: i * 0.01, speed: 0.4 }), root, parts);
  }
  assert.equal(m._states.size, 50);
  m.time += 10; // age all states
  m.beginFrame(DT);
  m.update('g49', 'owl', makePose({ distance: 1, speed: 0.4 }), root, parts); // refresh one
  m.pruneStale(5);
  assert.equal(m._states.size, 1);
  assert.ok(m._states.has('g49'));
});

test('bob clamp honors maxBob above the footOffsetY lift (coupling rule 3)', () => {
  const m = new AnimalMotion(8);
  m.maxBob = 0.09;
  const rt = speciesRuntime('rabbit');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const FOOT = 0.08; // nonzero on purpose: the pre-fix no-lift code must fail here
  let maxY = -Infinity;
  let minY = Infinity;
  for (let f = 0; f < 300; f++) {
    m.beginFrame(DT);
    const dist = 0.5 * (f + 1) * DT;
    m.update('clamp', 'rabbit', makePose({ progress: dist / 10, distance: dist, speed: 0.5, x: dist, footOffsetY: FOOT }), root, parts);
    maxY = Math.max(maxY, root.y);
    minY = Math.min(minY, root.y);
  }
  assert.ok(maxY <= 0.34 + FOOT + 0.09 + 1e-9, `root y ${maxY} exceeds groundY + lift + maxBob`);
  assert.ok(minY >= 0.34 + FOOT - 1e-9, `root y ${minY} below groundY + lift (footOffsetY not applied?)`);
  assert.ok(maxY > 0.34 + FOOT + 0.05, 'bob still visibly raises the root above the lift');
});

test('root y applies pose.footOffsetY * pose.scale exactly (clipping-fix rule 3)', () => {
  // The first idle frame has bob exactly 0 (marchW/landW start at 0), so root.y
  // must equal groundY + footOffsetY * scale EXACTLY. The pre-fix code returned
  // groundY + bob and fails every nonzero-lift case in this sweep.
  for (const scale of [1, 0.5, 0.25]) {
    for (const footOffsetY of [0, 0.043, 0.0751, 0.0917]) {
      const m = new AnimalMotion(8);
      m.maxBob = 0.09;
      const rt = speciesRuntime('rabbit');
      const parts = new Float32Array(rt.P * 9);
      const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
      m.beginFrame(DT);
      m.update('lift', 'rabbit', makePose({ scale, footOffsetY }), root, parts);
      const expected = 0.34 + footOffsetY * scale;
      assert.ok(Math.abs(root.y - expected) < 1e-12,
        `scale ${scale} footOffsetY ${footOffsetY}: root y ${root.y} != ${expected}`);
      assert.equal(root.scale, scale, 'root scale still equals pose.scale (rule 2)');
    }
  }
});

test('convoy isolation: simultaneous groups with identical from/to/owner/variant keep independent continuous phases', () => {
  // Live engine pattern (engine.js step): a stream spawns one group per
  // STREAM_INTERVAL, so several DISTINCT group objects march the same directed
  // link with the same owner and variant simultaneously. They must NOT share
  // one AnimalMotion state: sharing corrupts prevDistance (cross-instance
  // deltas), advances phase N times per frame and interleaves the speed EMA —
  // measured pre-fix as ~20 gait cycles within 0.1s (visible vibration).
  const DT2 = 1 / 60;
  const makeConvoyMotion = () => {
    const m = new AnimalMotion(8);
    m.maxBob = 0.09;
    return m;
  };
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const parts = new Float32Array(64 * 9);
  const key = 'a→b#player#fox-den';
  const groups = [0, 1].map((i) => ({
    from: 'a', to: 'b', owner: 'player', progress: 0.1 + i * 0.2, pid: i,
  }));
  const poseOf = (g) => makePose({
    progress: g.progress, distance: g.progress * 4, speed: 1.6,
    x: g.progress * 4, footOffsetY: 0.1, group: g,
  });

  // --- two simultaneous groups, same key, different progress -----------------
  const m = makeConvoyMotion();
  const phaseOf = (g) => m._state(key, g).phase;
  for (let f = 0; f < 30; f++) {
    m.beginFrame(DT2);
    for (const g of groups) {
      g.progress = Math.min(1, g.progress + 0.4 * DT2);
      m.update(key, 'fox', poseOf(g), root, parts);
    }
  }
  const p0 = phaseOf(groups[0]);
  const p1 = phaseOf(groups[1]);
  // Independent states: each phase advanced by its OWN distance only.
  // A fresh state sees dDist = 0 on its first frame (prevDistance initialized
  // to the current distance), so 30 frames yield 29 own-distance increments.
  const stride = GAITS.fox.strideRef;
  const expected = 29 * (2 * Math.PI * (0.4 * DT2 * 4)) / stride;
  assert.ok(Math.abs(p0 - expected) < 1e-6,
    `group 0 phase ${p0} != own-distance advance ${expected} (shared state?)`);
  assert.ok(Math.abs(p1 - expected) < 1e-6,
    `group 1 phase ${p1} != own-distance advance ${expected} (shared state?)`);
  assert.notEqual(m._state(key, groups[0]), m._state(key, groups[1]),
    'distinct group objects must get distinct motion states');

  // Continuity: per-frame phase delta stays at the own-distance increment
  // (no cross-instance jumps), for every frame, not just the total.
  const m2 = makeConvoyMotion();
  const g2 = [0, 1].map((i) => ({ from: 'a', to: 'b', owner: 'player', progress: 0.1 + i * 0.2, pid: i }));
  const prevPhase = new Map();
  const maxDelta = 2 * Math.PI * (0.4 * DT2 * 4) / stride + 1e-9;
  for (let f = 0; f < 60; f++) {
    m2.beginFrame(DT2);
    for (const g of g2) {
      g.progress = Math.min(1, g.progress + 0.4 * DT2);
      const before = m2._state(key, g).phase;
      m2.update(key, 'fox', poseOf(g), root, parts);
      const delta = m2._state(key, g).phase - before;
      if (f > 0) {
        assert.ok(delta <= maxDelta && delta >= -1e-9,
          `frame ${f} group ${g.pid}: phase delta ${delta} exceeds own-distance increment ${maxDelta}`);
      }
      prevPhase.set(g.pid, delta);
    }
  }

  // --- arrival removal + respawn on the same link ---------------------------
  // Engine removes arrived groups (game.groups.filter) and later spawns a new
  // group object on the same link. The new group must get FRESH state (no stale
  // phase/speed inheritance) and a deterministic per-instance offset.
  const m3 = makeConvoyMotion();
  const first = { from: 'a', to: 'b', owner: 'player', progress: 0.9, pid: 0 };
  for (let f = 0; f < 10; f++) {
    m3.beginFrame(DT2);
    first.progress = Math.min(1, first.progress + 0.4 * DT2);
    m3.update(key, 'fox', poseOf(first), root, parts);
  }
  const oldState = m3._state(key, first);
  const oldPhase = oldState.phase;
  // first group arrives and is dropped by the engine; a new group spawns.
  const second = { from: 'a', to: 'b', owner: 'player', progress: 0, pid: 1 };
  m3.beginFrame(DT2);
  m3.update(key, 'fox', poseOf(second), root, parts);
  const newState = m3._state(key, second);
  assert.notEqual(newState, oldState, 'respawned group must not inherit the arrived group state');
  assert.equal(newState.phase, 0, 'fresh group starts at phase 0 (first frame dDist = 0)');
  assert.equal(newState.prevDistance, 0, 'fresh group has no cross-instance prevDistance');
  assert.notEqual(newState.offsetFrac, oldState.offsetFrac,
    'per-instance deterministic offset desynchronizes convoy members');
  // determinism: the same spawn sequence on a fresh motion yields the same offset
  const m4 = makeConvoyMotion();
  const a1 = { from: 'a', to: 'b', owner: 'player', progress: 0.9, pid: 0 };
  m4.beginFrame(DT2);
  m4.update(key, 'fox', poseOf(a1), root, parts);
  const a2 = { from: 'a', to: 'b', owner: 'player', progress: 0, pid: 1 };
  m4.beginFrame(DT2);
  m4.update(key, 'fox', poseOf(a2), root, parts);
  assert.equal(m4._state(key, a2).offsetFrac, newState.offsetFrac,
    'same spawn sequence -> same deterministic offset (replay)');
});

test('high-refresh fixed-tick speed samples do not oscillate gait input on zero-tick frames', () => {
  // Mirror main.js: 120 render Hz + 60 sim Hz produces 0/1 ticks. CadetBatch
  // consequently reports alternating 0 / 2x pose.speed for one constant world
  // speed. The animation must not turn that sampling artifact into gait motion.
  const run = (species, hz) => {
    const m = new AnimalMotion(8);
    const rt = speciesRuntime(species);
    const parts = new Float32Array(rt.P * 9);
    const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
    const key = `fixed-tick-${species}`;
    const dt = 1 / hz;
    const actualSpeed = 1.9; // inside fox/owl blend ranges, not saturated
    let accumulator = 0;
    let distance = 0;
    const samples = [];
    for (let f = 0; f < hz * 3; f++) {
      accumulator += dt;
      let ticks = 0;
      while (accumulator >= DT && ticks < 6) { accumulator -= DT; ticks++; }
      distance += actualSpeed * ticks * DT;
      const poseSpeed = ticks ? actualSpeed * ticks * DT / dt : 0;
      m.beginFrame(dt);
      m.update(key, species, makePose({
        progress: distance / 100, distance, speed: poseSpeed, x: distance,
      }), root, parts);
      samples.push({ ticks, speed: m._states.get(key).speed });
    }
    return { m, key, samples, root, parts, distance, dt };
  };

  for (const species of SPECIES_IDS) {
    const result = run(species, 120);
    const { samples } = result;
    for (let i = 121; i < samples.length; i++) {
      if (samples[i].ticks !== 0) continue;
      assert.equal(samples[i].speed, samples[i - 1].speed,
        `${species}: zero-sim-tick frame ${i} must hold the last valid speed sample`);
    }
    const late = samples.slice(-60).map((s) => s.speed);
    const ripple = Math.max(...late) - Math.min(...late);
    assert.ok(ripple < 0.001, `${species}: late speed ripple ${ripple} must be < 0.001 wu/s`);
    assert.ok(Math.abs(samples.at(-1).speed - 1.9) < 1e-6,
      `${species}: corrected sample converges to actual world speed`);
    const at60 = run(species, 60);
    assert.ok(Math.abs(samples.at(-1).speed - at60.samples.at(-1).speed) < 1e-6,
      `${species}: 60/120Hz steady speed parity`);
  }

  // A real stop must still decay after the debounce; holding zero-tick samples
  // must never become a permanent "stuck walking" state.
  const stopped = run('fox', 120);
  const { m, key, root, parts, distance, dt } = stopped;
  const beforeStop = m._states.get(key).speed;
  for (let i = 0; i < 12; i++) {
    m.beginFrame(dt);
    m.update(key, 'fox', makePose({ progress: distance / 100, distance, speed: 0, x: distance }), root, parts);
    if (i === 1) assert.equal(m._states.get(key).speed, beforeStop, 'short zero-tick gap is not a stop');
  }
  assert.ok(m._states.get(key).speed < beforeStop * 0.95, 'real stop decays after debounce');

  // The established 30/60Hz EMA expression remains exact (byte-identity guard).
  const regular = new AnimalMotion(8);
  const rt = speciesRuntime('fox');
  const regularParts = new Float32Array(rt.P * 9);
  const regularRoot = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  regular.beginFrame(DT);
  regular.update('regular', 'fox', makePose({ speed: 1.9 }), regularRoot, regularParts);
  assert.equal(regular._states.get('regular').speed, 1.9 * (1 - Math.exp(-DT / 0.125)));
});

test('rig-data constants are consistent', () => {
  assert.equal(CADET_SCALE, 1.5);
  for (const species of SPECIES_IDS) {
    const spec = RIG_SPECS[species];
    assert.ok(spec.parts.length >= 5);
    // parents always precede children (flattening requires it)
    const seen = new Set();
    for (const p of spec.parts) {
      if (p.parent) assert.ok(seen.has(p.parent), `${species}: parent ${p.parent} must precede ${p.name}`);
      seen.add(p.name);
    }
  }
});
