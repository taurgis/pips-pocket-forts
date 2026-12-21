// SPDX-License-Identifier: MIT
/**
 * Species-specific procedural gait engine for the articulated animal cadets
 * (Pip's Pocket Forts). PURE JavaScript — no three.js import — so every rule
 * is unit-testable in node (tests/animal-motion.test.js).
 *
 * Implements, per species (sourced rationale in docs/research/animal-animation.md):
 *   - distance-based stride phase (frame-rate independent; phase advances with
 *     ground distance, not wall-clock) [S15]. A FIXED per-species reference
 *     stride keeps phase a pure function of distance (exact at any frame rate)
 *     and keeps stance feet exactly planted; gait blends vary duty factor,
 *     footfall phases, step height, bob, pitch/roll and squash — not stride.
 *   - speed thresholds + smooth gait blending (walk/trot/bound/gallop/hop)
 *   - deterministic per-instance phase offsets (string hash, no Math.random)
 *   - idle / march / land state machine with exponentially smoothed weights
 *   - exact foot planting on flat straight paths: during stance the foot target
 *     is fixed in root space while the root advances, and analytic 2-bone IK
 *     absorbs body bob + torso pitch so the foot stays world-planted
 *   - reduced-motion-safe amplitude modes (amplitude scale + shorter strides,
 *     scans/sniffs disabled; planting stays exact)
 *   - secondary motion: squirrel/fox tail, rabbit ears (head children), owl
 *     head stabilization + scan/triangulation + wing flare/glide poses
 *
 * Output contract (written into caller-preallocated buffers, no allocations):
 *   outRoot  = { x, y, z, yaw, scale }         root transform (world); y includes
 *              the pose.footOffsetY * pose.scale lift (clipping-fix rule 3) + bob
 *   outParts = Float32Array(P * 9)             per part, in RIG_SPECS order:
 *                [ pivotX, pivotY, pivotZ, qx, qy, qz, qw, scaleY, scaleXZ ]
 *              pivot = flattened (hierarchy-composed) joint position in
 *              root-local space, world units; quat = flattened orientation.
 * The batch packs these into the part DataTexture (3 RGBA texels per part);
 * the vertex shader rotates each vertex around its part pivot by the quat.
 */

import { RIG_SPECS, CADET_SCALE } from './animal-rig-data.js';

export const MOTION_STATES = Object.freeze({ IDLE: 0, MARCH: 1, LAND: 2 });
// Rendering can run faster than the game's fixed simulation tick (main.js DT).
// This constant is only for distinguishing a no-new-sim-sample render frame
// from a real stop; it does not change simulation speed or game parity.
export const FIXED_SIM_DT = 1 / 60;
const STOP_DEBOUNCE_SECONDS = 2.5 * FIXED_SIM_DT;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const frac = (x) => x - Math.floor(x);
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-12), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic string hash -> [0,1). cyrb-style; no Math.random anywhere. */
export function hash01(str) {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
// Quaternion helpers (CPU mirror of the shader's artRotQuat; XYZ euler order)
// ---------------------------------------------------------------------------

export function quatFromEuler(x, y, z, out, o = 0) {
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2);
  const cy = Math.cos(y / 2), sy = Math.sin(y / 2);
  const cz = Math.cos(z / 2), sz = Math.sin(z / 2);
  out[o] = sx * cy * cz + cx * sy * sz;
  out[o + 1] = cx * sy * cz - sx * cy * sz;
  out[o + 2] = cx * cy * sz + sx * sy * cz;
  out[o + 3] = cx * cy * cz - sx * sy * sz;
  return out;
}

/** out = a ⊗ b (apply b first, then a) — same convention as THREE.Quaternion. */
export function quatMultiply(a, ao, b, bo, out, oo = 0) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3];
  const bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  out[oo] = aw * bx + ax * bw + ay * bz - az * by;
  out[oo + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[oo + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[oo + 3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

/** out = q ⊗ (v,0) ⊗ q⁻¹ — matches GLSL: p + 2*cross(q.xyz, cross(q.xyz,p) + q.w*p). */
export function quatRotateVec(q, qo, v, vo, out, oo = 0) {
  const qx = q[qo], qy = q[qo + 1], qz = q[qo + 2], qw = q[qo + 3];
  const vx = v[vo], vy = v[vo + 1], vz = v[vo + 2];
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out[oo] = vx + qw * tx + (qy * tz - qz * ty);
  out[oo + 1] = vy + qw * ty + (qz * tx - qx * tz);
  out[oo + 2] = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// ---------------------------------------------------------------------------
// Gait data (world units; cadet ≈ 1.3 wu tall, leg ≈ 0.3 wu).
// Speed thresholds are calibrated to the engine's real march speed:
// GROUP_SPEED = 0.4 link-fraction/s (engine.js) x clearance-trimmed segment
// length (typically ~0.7-4 wu -> ~0.3-1.6 wu/s; long links faster). Starting
// points — re-tune after measuring in game (see implementation doc).
// ---------------------------------------------------------------------------

const lateralWalk = { HL: 0.0, FL: 0.25, HR: 0.5, FR: 0.75 };

export const GAITS = Object.freeze({
  squirrel: Object.freeze({
    strideRef: 0.55, // fixed reference stride (wu/cycle): phase is a pure function of distance
    gaits: Object.freeze([
      Object.freeze({ name: 'walk', duty: 0.62, stepHeight: 0.03, tuck: 0,
        legPhase: lateralWalk, bob: { type: 'abssin', amp: 0.015, freqMul: 2 },
        pitch: { amp: 0.03, phase: 0 }, roll: { amp: 0.02, freqMul: 1 }, scalePulses: [], suspension: [] }),
      Object.freeze({ name: 'bound', duty: 0.36, stepHeight: 0.09, tuck: 0.05,
        legPhase: Object.freeze({ FL: 0.0, FR: 0.0, HL: 0.5, HR: 0.5 }),
        bob: { type: 'pulses', amp: 0.11, pulses: [[0.43, 0.10], [0.93, 0.10]] },
        pitch: { amp: 0.14, phase: -0.05 }, roll: { amp: 0.03, freqMul: 1 },
        scalePulses: [[0.34, 0.06, 0.06], [0.84, 0.06, 0.06], [0.02, 0.05, -0.10], [0.52, 0.05, -0.10]],
        suspension: [[0.36, 0.50], [0.86, 1.0]] }),
    ]),
    blends: Object.freeze([Object.freeze({ range: Object.freeze([0.35, 0.7]) })]),
    kneeDir: Object.freeze({ FL: -1, FR: -1, HL: 1, HR: 1 }),
    tail: Object.freeze({ amp: 0.22, lag: 0.22, counter: 0.5, yawAmp: 0.0 }),
    idle: Object.freeze({ breatheHz: 0.5, breatheAmp: 0.015,
      events: Object.freeze([Object.freeze({ type: 'tailFlick', every: Object.freeze([2.5, 4.5]), amp: 0.30, dur: 0.6 })]) }),
    land: Object.freeze({ duration: 0.32, squash: -0.12, pitchKick: -0.18, tailFlick: 0.35 }),
    reducedScale: 0.12,
  }),
  hedgehog: Object.freeze({
    strideRef: 0.16,
    gaits: Object.freeze([
      Object.freeze({ name: 'toddle', duty: 0.68, stepHeight: 0.02, tuck: 0,
        legPhase: lateralWalk, bob: { type: 'abssin', amp: 0.012, freqMul: 4 },
        pitch: { amp: 0.02, phase: 0 }, roll: { amp: 0.07, freqMul: 1 }, scalePulses: [], suspension: [] }),
      Object.freeze({ name: 'burst', duty: 0.55, stepHeight: 0.035, tuck: 0.02,
        legPhase: lateralWalk, bob: { type: 'abssin', amp: 0.03, freqMul: 4 },
        pitch: { amp: 0.05, phase: 0 }, roll: { amp: 0.05, freqMul: 1 }, scalePulses: [],
        suspension: [[0.55, 0.75]] }),
    ]),
    blends: Object.freeze([Object.freeze({ range: Object.freeze([0.8, 1.3]) })]),
    kneeDir: Object.freeze({ FL: -1, FR: -1, HL: 1, HR: 1 }),
    lowStance: 0.94, // plantigrade low posture; lerped to 1 by the burst gait weight
    tail: null,
    idle: Object.freeze({ breatheHz: 0.6, breatheAmp: 0.012,
      events: Object.freeze([Object.freeze({ type: 'sniff', every: Object.freeze([2.5, 4.0]), amp: -0.12, dur: 0.5 })]) }),
    land: Object.freeze({ duration: 0.25, squash: -0.08, pitchKick: -0.06 }),
    reducedScale: 0.12,
  }),
  fox: Object.freeze({
    strideRef: 0.65,
    gaits: Object.freeze([
      Object.freeze({ name: 'walk', duty: 0.62, stepHeight: 0.03, tuck: 0,
        legPhase: lateralWalk, bob: { type: 'abssin', amp: 0.015, freqMul: 2 },
        pitch: { amp: 0.03, phase: 0 }, roll: { amp: 0.02, freqMul: 1 }, scalePulses: [], suspension: [] }),
      Object.freeze({ name: 'trot', duty: 0.42, stepHeight: 0.06, tuck: 0.03,
        legPhase: Object.freeze({ FL: 0.0, HR: 0.0, FR: 0.5, HL: 0.5 }),
        bob: { type: 'abssin', amp: 0.035, freqMul: 2 },
        pitch: { amp: 0.04, phase: 0.1 }, roll: { amp: 0.04, freqMul: 1 }, scalePulses: [],
        suspension: [[0.42, 0.5], [0.92, 1.0]] }),
      Object.freeze({ name: 'gallop', duty: 0.32, stepHeight: 0.10, tuck: 0.06,
        legPhase: Object.freeze({ HR: 0.0, HL: 0.08, FR: 0.45, FL: 0.53 }),
        bob: { type: 'pulses', amp: 0.09, pulses: [[0.38, 0.12], [0.88, 0.12]] },
        pitch: { amp: 0.10, phase: -0.05 }, roll: { amp: 0.03, freqMul: 1 },
        scalePulses: [[0.40, 0.08, 0.05], [0.90, 0.08, 0.05]],
        suspension: [[0.32, 0.45], [0.82, 0.95]] }),
    ]),
    blends: Object.freeze([
      Object.freeze({ range: Object.freeze([0.3, 0.6]) }),
      Object.freeze({ range: Object.freeze([1.6, 2.4]) }),
    ]),
    kneeDir: Object.freeze({ FL: -1, FR: -1, HL: 1, HR: 1 }),
    tail: Object.freeze({ amp: 0.05, lag: 0.25, counter: 0.3, yawAmp: 0.10 }),
    idle: Object.freeze({ breatheHz: 0.45, breatheAmp: 0.012,
      events: Object.freeze([Object.freeze({ type: 'tailSway', every: Object.freeze([3.0, 5.0]), amp: 0.12, dur: 1.2 })]) }),
    land: Object.freeze({ duration: 0.28, squash: -0.08, pitchKick: -0.10, tailFlick: 0.15 }),
    reducedScale: 0.12,
  }),
  rabbit: Object.freeze({
    strideRef: 0.70,
    gaits: Object.freeze([
      Object.freeze({ name: 'hop', duty: 0.30, dutyFore: 0.26,
        stepHeight: 0.10, stepHeightFore: 0.07, tuck: 0.05,
        legPhase: Object.freeze({ HL: 0.0, HR: 0.0, FL: 0.52, FR: 0.66 }),
        bob: { type: 'pulses', amp: 0.14, pulses: [[0.41, 0.12], [0.96, 0.08]] },
        pitch: { amp: 0.16, phase: -0.08 }, roll: { amp: 0.02, freqMul: 1 },
        scalePulses: [[0.30, 0.06, 0.08], [0.41, 0.08, 0.08], [0.52, 0.05, -0.12], [0.85, 0.07, -0.10]],
        suspension: [[0.30, 0.52], [0.92, 1.0]] }),
    ]),
    blends: Object.freeze([]),
    kneeDir: Object.freeze({ FL: -1, FR: -1, HL: 1, HR: 1 }),
    head: Object.freeze({ stabilize: 0.5, hopFollow: 0.15 }),
    ears: Object.freeze({ amp: 0.30, lag: 0.18, asym: 0.03 }),
    idle: Object.freeze({ breatheHz: 0.55, breatheAmp: 0.014,
      events: Object.freeze([Object.freeze({ type: 'earTwitch', every: Object.freeze([2.0, 4.0]), amp: 0.25, dur: 0.18 })]) }),
    land: Object.freeze({ duration: 0.30, squash: -0.14, pitchKick: -0.10, earOvershoot: 0.35 }),
    reducedScale: 0.12,
  }),
  owl: Object.freeze({
    strideRef: 0.36,
    gaits: Object.freeze([
      Object.freeze({ name: 'walk', duty: 0.62, stepHeight: 0.035, tuck: 0,
        legPhase: Object.freeze({ L: 0.0, R: 0.5 }),
        bob: { type: 'abssin', amp: 0.012, freqMul: 2 },
        pitch: { amp: 0.03, phase: 0 }, roll: { amp: 0.02, freqMul: 1 }, scalePulses: [], suspension: [] }),
      Object.freeze({ name: 'glide', duty: 0.45, stepHeight: 0.05, tuck: 0.04,
        legPhase: Object.freeze({ L: 0.0, R: 0.5 }),
        bob: { type: 'abssin', amp: 0.02, freqMul: 2 },
        pitch: { amp: 0.05, phase: 0.1 }, roll: { amp: 0.03, freqMul: 1 }, scalePulses: [],
        suspension: [[0.45, 0.6]] }),
    ]),
    blends: Object.freeze([Object.freeze({ range: Object.freeze([1.4, 2.2]) })]),
    kneeDir: Object.freeze({ L: 1, R: 1 }),
    head: Object.freeze({ stabilize: 0.9, scanEvery: Object.freeze([3.0, 5.0]),
      marchScanEvery: Object.freeze([5.0, 8.0]), scanAmp: 1.1, scanHold: 0.4, scanReturn: 0.3,
      microBobHz: 2.5, microBobAmp: 0.03 }),
    wings: Object.freeze({ flareAmp: 0.06, flareOsc: 0.04, glideRoll: 0.55, glidePitch: -0.12, landFlare: 0.35 }),
    idle: Object.freeze({ breatheHz: 0.4, breatheAmp: 0.012, events: Object.freeze([]) }),
    land: Object.freeze({ duration: 0.35, squash: -0.06, pitchKick: -0.05, wingFlare: 0.35 }),
    reducedScale: 0.12,
  }),
});

// ---------------------------------------------------------------------------
// Derived per-species rig runtime data (module-load once, deterministic)
// ---------------------------------------------------------------------------

const SPECIES_RUNTIME = {};
for (const species of Object.keys(RIG_SPECS)) {
  const spec = RIG_SPECS[species];
  const P = spec.parts.length;
  const idx = new Map();
  spec.parts.forEach((p, i) => idx.set(p.name, i));
  const parents = new Int32Array(P);
  const restPivots = new Float32Array(P * 3);
  const roles = new Array(P);
  spec.parts.forEach((p, i) => {
    parents[i] = p.parent ? idx.get(p.parent) : -1;
    restPivots[i * 3] = p.pivot[0] * CADET_SCALE;
    restPivots[i * 3 + 1] = p.pivot[1] * CADET_SCALE;
    restPivots[i * 3 + 2] = p.pivot[2] * CADET_SCALE;
    roles[i] = p.role;
  });
  const legs = [];
  for (const p of spec.parts) {
    if (p.role !== 'thigh') continue;
    const shin = spec.parts.find((q) => q.role === 'shin' && q.parent === p.name);
    const G = GAITS[species];
    legs.push({
      legId: p.leg,
      thighIdx: idx.get(p.name),
      shinIdx: idx.get(shin.name),
      hip: [p.pivot[0] * CADET_SCALE, p.pivot[1] * CADET_SCALE, p.pivot[2] * CADET_SCALE],
      L1: p.L1 * CADET_SCALE,
      L2: shin.L2 * CADET_SCALE,
      kneeDir: (G.kneeDir && G.kneeDir[p.leg]) || 1,
      fore: p.leg.startsWith('F'),
    });
  }
  SPECIES_RUNTIME[species] = { P, idx, parents, restPivots, roles, legs, torsoIdx: idx.get('torso') };
}

export function speciesRuntime(species) {
  const rt = SPECIES_RUNTIME[species];
  if (!rt) throw new Error(`animal-motion: unknown species "${species}"`);
  return rt;
}

// ---------------------------------------------------------------------------
// Gait evaluation helpers (exported for tests)
// ---------------------------------------------------------------------------

/** Blend weights over G.gaits for a speed; out.length >= G.gaits.length, sums to 1. */
export function gaitWeights(G, speed, out) {
  const n = G.gaits.length;
  out.fill(0);
  if (n === 1) { out[0] = 1; return out; }
  let g = 0;
  for (let i = 0; i < n - 1; i++) {
    const [v0, v1] = G.blends[i].range;
    if (speed >= v1) { g = i + 1; continue; }
    g = speed > v0 ? i + smoothstep(v0, v1, speed) : i;
    break;
  }
  const i0 = Math.min(n - 1, Math.floor(g));
  const i1 = Math.min(n - 1, i0 + 1);
  const f = g - i0;
  out[i0] = 1 - f;
  out[i1] += f;
  return out;
}

/** Bob height for one gait at cycle fraction u (0..1). */
export function evalBob(bob, u) {
  if (bob.type === 'abssin') return bob.amp * Math.abs(Math.sin(Math.PI * bob.freqMul * u));
  let v = 0;
  for (const [c, w] of bob.pulses) {
    const d = (u - c) / w;
    if (Math.abs(d) < 1) v += 1 - d * d;
  }
  return bob.amp * v;
}

/** Sum of parabolic scale pulses [[center, width, amp], ...] at cycle fraction u. */
export function evalPulses(pulses, u) {
  let v = 0;
  for (const [c, w, amp] of pulses) {
    const d = (u - c) / w;
    if (Math.abs(d) < 1) v += amp * (1 - d * d);
  }
  return v;
}

/** Suspension pulse (0..1) for tuck during flight windows [[a,b], ...]. */
export function evalSuspension(windows, u) {
  let v = 0;
  for (const [a, b] of windows) {
    const c = (a + b) / 2;
    const w = Math.max(1e-6, (b - a) / 2);
    const d = (u - c) / w;
    if (Math.abs(d) < 1) v = Math.max(v, 1 - d * d);
  }
  return v;
}

function dutyFor(gait, leg) {
  return leg.fore && gait.dutyFore != null ? gait.dutyFore : gait.duty;
}
function stepHeightFor(gait, leg) {
  return leg.fore && gait.stepHeightFore != null ? gait.stepHeightFore : gait.stepHeight;
}

/**
 * Foot target for one leg under one gait, in ROOT-LOCAL space.
 * Stance = exact plant: zRel decreases at exactly body speed (stride/cycle),
 * y = -bob keeps the foot at world ground height while the root rises.
 * `stride` is the species reference stride (reduced-motion scaled by caller):
 * using one fixed stride per species keeps the phase a pure function of
 * distance (frame-rate independent) AND the plant exact at every frame rate.
 * @returns {{ y: number, z: number }} y = root-local height, z = root-local z
 */
export function footTarget(gait, leg, u, bob, out, stride) {
  const phase = frac(u + (gait.legPhase[leg.legId] || 0));
  const duty = dutyFor(gait, leg);
  const hipZ = leg.hip[2];
  if (phase < duty) {
    // stance: planted. zRel sweeps +stride*duty/2 -> -stride*duty/2.
    out.z = hipZ + stride * duty * (0.5 - phase / duty);
    out.y = -bob;
  } else {
    const w = (phase - duty) / (1 - duty);
    const ease = w * w * (3 - 2 * w);
    out.z = hipZ + stride * duty * (-0.5 + ease);
    out.y = -bob + stepHeightFor(gait, leg) * Math.sin(Math.PI * w)
      + (gait.tuck || 0) * evalSuspension(gait.suspension, u);
  }
  return out;
}

/**
 * Analytic 2-bone IK in the sagittal plane, angles in the shader's rotX
 * convention (positive angle swings a down-pointing segment toward -Z).
 * @param kneeDir +1/-1 selects the knee-bend side (tune per leg visually)
 * @returns out = { thigh, shin, reachable } — shin is LOCAL to the thigh
 */
export function solveTwoBoneIK(hipY, hipZ, footY, footZ, L1, L2, kneeDir, out) {
  const dy = footY - hipY;
  const dz = footZ - hipZ;
  let d = Math.hypot(dy, dz);
  const dMax = L1 + L2 - 1e-5;
  const dMin = Math.abs(L1 - L2) + 1e-5;
  let reachable = true;
  if (d > dMax) { d = dMax; reachable = false; }
  else if (d < dMin) { d = dMin; reachable = false; }
  if (d < 1e-9) { out.thigh = 0; out.shin = 0; out.reachable = false; return out; }
  const phi = Math.atan2(-dz, -dy);
  const cosB = clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const b = Math.acos(cosB);
  const delta = Math.atan2(L2 * Math.sin(b), L1 + L2 * Math.cos(b));
  out.thigh = phi - kneeDir * delta;
  out.shin = kneeDir * b;
  out.reachable = reachable;
  return out;
}

/** Forward kinematics mirror (tests): foot (y,z) for given hip + angles. */
export function fkFoot(hipY, hipZ, L1, L2, thigh, shin, out) {
  const c1 = Math.cos(thigh), s1 = Math.sin(thigh);
  const ky = hipY - L1 * c1;
  const kz = hipZ - L1 * s1;
  const a2 = thigh + shin;
  const c2 = Math.cos(a2), s2 = Math.sin(a2);
  out[0] = ky - L2 * c2;
  out[1] = kz - L2 * s2;
  return out;
}

const landPulse = (t, dur) => Math.sin(Math.PI * clamp(t / dur, 0, 1));
const dampedOsc = (t) => Math.exp(-6 * t) * Math.sin(20 * t);

// ---------------------------------------------------------------------------
// AnimalMotion — per-group state + per-frame pose evaluation
// ---------------------------------------------------------------------------

export class AnimalMotion {
  constructor(maxCadets = 160) {
    this.maxCadets = maxCadets;
    this.reducedMotion = false;
    /** Bob clamp: root y may only rise above groundY, by at most this much
     *  (CadetBatch coupling rule 3 — batch sets CADET_BOB_MAX). */
    this.maxBob = Infinity;
    this.time = 0;
    this.dt = 0;
    // Motion state identity (vibration fix): the live engine marches CONVOYS —
    // several distinct group objects on the same directed link/owner/variant at
    // once (engine.js spawns one per STREAM_INTERVAL). Keying state by the
    // string "from→to#owner#variantId" made all convoy members share ONE state:
    // prevDistance jumped between different cadets, phase advanced N times per
    // frame and the speed EMA interleaved — measured as ~12 gait cycles per
    // frame (visible vibration). State is therefore keyed by GROUP OBJECT
    // identity (WeakMap, mirroring CadetBatch's own group->motion WeakMap);
    // the string key only seeds the deterministic per-instance offset.
    // WeakMap entries are garbage-collected with their group object when the
    // engine removes arrived groups, so memory is bounded by construction.
    this._groupStates = new WeakMap(); // group object -> state (live poses)
    this._spawnCount = new Map(); // string key -> spawned instance count (offset salt)
    this._states = new Map(); // fallback for synthetic poses WITHOUT a group object (tests)
    this._weights = new Float32Array(8);
    this._ik = { thigh: 0, shin: 0, reachable: true };
    this._target = { y: 0, z: 0 };
    this._targetGait = { y: 0, z: 0 };
    this._flatPivot = new Float32Array(64 * 3);
    this._flatQuat = new Float32Array(64 * 4);
    this._localQuat = new Float32Array(64 * 4);
    this._legAngles = new Float32Array(16 * 2); // per leg: thigh, shin
    this._v = new Float32Array(3);
    this._q = new Float32Array(4);
    this._q2 = new Float32Array(4);
  }

  reset() {
    this._states.clear();
    this._groupStates = new WeakMap();
    this._spawnCount.clear();
    this.time = 0;
    this.dt = 0;
  }

  /**
   * Drop fallback (string-keyed) states not seen for maxAge seconds; bounds
   * memory for synthetic poses without a group object. Live group-object
   * states live in a WeakMap and are collected automatically when the engine
   * drops the group object (arrival removal), so they need no pruning.
   */
  pruneStale(maxAge = 5) {
    for (const [k, s] of this._states) {
      if (this.time - s.lastSeen > maxAge) this._states.delete(k);
    }
  }

  /** Call once per sync() with the clamped frame delta. */
  beginFrame(dt) {
    this.dt = clamp(dt, 0, 0.1);
    this.time += this.dt;
  }

  /**
   * State for one cadet instance. `group` is the live engine group object
   * (pose.group): distinct objects get distinct states even when their string
   * key collides (convoy). The string key only seeds deterministic offsets:
   * the first instance of a key keeps hash01(key) (solo trajectories are
   * byte-identical to the pre-fix behavior); later instances get
   * hash01(key#n) with n the deterministic spawn counter, so convoy members
   * are desynchronized and a respawned group never inherits an arrived
   * group's phase/speed. Synthetic poses without a group object fall back to
   * the string-keyed Map (unit tests, envelope sweep).
   */
  _state(key, group = null) {
    if (group !== null && (typeof group === 'object' || typeof group === 'function')) {
      let s = this._groupStates.get(group);
      if (s === undefined) {
        const n = this._spawnCount.get(key) || 0;
        this._spawnCount.set(key, n + 1);
        const salt = n === 0 ? '' : `#${n}`;
        s = this._createState(n === 0 ? hash01(key) : hash01(`${key}#${n}`), key + salt);
        this._groupStates.set(group, s);
      }
      return s;
    }
    let s = this._states.get(key);
    if (s === undefined) {
      s = this._createState(hash01(key), key);
      this._states.set(key, s);
    }
    return s;
  }

  _createState(offsetFrac, saltedKey) {
    return {
      key: saltedKey, // per-instance salted key for event/scan hash schedules
      phase: 0,
      prevDistance: null,
      speed: 0,
      lastMovingTime: null,
      stillTime: 0,
      wasMoving: false,
      idleTimer: 0,
      state: MOTION_STATES.IDLE,
      stateTime: 0,
      marchW: 0,
      idleW: 1,
      landW: 0,
      yaw: 0,
      offsetFrac,
      idleClock: 0,
      nextEventAt: 1 + hash01(saltedKey + ':evt0') * 3,
      eventIndex: 0,
      eventActive: false,
      eventType: '',
      eventAmp: 0,
      eventDur: 1,
      eventTime: 0,
      scanClock: 0,
      nextScanAt: 2 + hash01(saltedKey + ':scan0') * 3,
      scanIndex: 0,
      scanActive: false,
      scanT: 0,
      scanDir: 1,
      headYaw: 0,
      lastSeen: 0,
    };
  }

  /**
   * Advance one group and write its pose.
   * @param {string} key stable group key (e.g. "from→to#owner#variantId"); only
   *   seeds deterministic per-instance offsets — state identity comes from
   *   pose.group (object identity), so simultaneous groups sharing a key never
   *   share phase/speed/state (vibration fix).
   * @param {string} species one of SPECIES_IDS
   * @param {object} pose clearance-safe pose record from CadetBatch.computePoses:
   *   { progress, distance, speed, x, z, groundY, heading, scale, footOffsetY, group }
   *   (progress/distance/speed are READ-ONLY simulation values; distance drives
   *   the stride phase per coupling rule 5, scale is the clearance cap,
   *   footOffsetY is the root lift that keeps the lowest vertex at/above
   *   groundY — required for rigs whose origin is not at their feet)
   * @param outRoot { x, y, z, yaw, scale } reused object
   * @param outParts Float32Array(P * 9) reused buffer
   */
  update(key, species, pose, outRoot, outParts) {
    const G = GAITS[species];
    const rt = speciesRuntime(species);
    const spec = RIG_SPECS[species];
    const s = this._state(key, pose.group || null);
    const dt = this.dt;
    const m = this.reducedMotion ? G.reducedScale : 1;
    const P = rt.P;

    // --- distance, speed EMA, state machine -------------------------------
    // State detection is MOVEMENT-based (distance advanced this frame), not
    // absolute-speed-based: ground speed = GROUP_SPEED (0.4 link/s) x segment
    // length, which varies per link and per clearance trim. prevDistance is
    // PER INSTANCE (WeakMap), so dDist is always this cadet's own movement —
    // never the gap to another convoy member.
    const p = clamp(pose.progress, 0, 1);
    const prevDist = s.prevDistance === null ? pose.distance : s.prevDistance;
    s.prevDistance = pose.distance;
    const signedDist = pose.distance - prevDist;
    const dDist = Math.abs(signedDist);
    s.lastSeen = this.time;
    const moving = dDist > 1e-7;
    // CadetBatch computes pose.speed from render-frame progress deltas. With a
    // 120Hz renderer and the game's fixed 60Hz simulation this alternates
    // 0 / 2x speed even though the cadet maintains one constant world speed.
    // Feeding those samples to the gait EMA makes fox/owl cross blend thresholds
    // on every zero-tick frame (measured high-frequency vibration). At high
    // refresh, hold the last speed when no new distance arrived and measure a
    // new sample over the time since the previous MOVING sample. At 30/60Hz the
    // original expression is retained byte-for-byte. This is sample correction,
    // not stronger smoothing: the EMA time constant is unchanged. A 2.5-tick
    // debounce distinguishes no-sim-tick frames from a real stop at high refresh.
    const highRefresh = dt > 0 && dt < FIXED_SIM_DT - 1e-9;
    if (!highRefresh) {
      s.speed += (pose.speed - s.speed) * (1 - Math.exp(-dt / 0.125));
      if (moving) { s.lastMovingTime = this.time; s.stillTime = 0; }
      else s.stillTime += dt;
    } else if (moving) {
      const restarting = s.stillTime > STOP_DEBOUNCE_SECONDS;
      const sampleDt = s.lastMovingTime === null || restarting
        ? Math.max(dt, FIXED_SIM_DT)
        : Math.max(1e-9, this.time - s.lastMovingTime);
      const measuredSpeed = dDist / sampleDt;
      s.speed += (measuredSpeed - s.speed) * (1 - Math.exp(-sampleDt / 0.125));
      s.lastMovingTime = this.time;
      s.stillTime = 0;
    } else {
      s.stillTime += dt;
      if (s.stillTime > STOP_DEBOUNCE_SECONDS) {
        s.speed += (0 - s.speed) * (1 - Math.exp(-dt / 0.125));
      }
    }

    const IDLE_DELAY = 0.6;
    if (s.state === MOTION_STATES.MARCH) {
      if (p >= 1 || (s.wasMoving && !moving && s.speed < 0.05)) {
        s.state = MOTION_STATES.LAND; s.stateTime = 0;
      } else if (!moving) {
        s.idleTimer += dt;
        if (s.idleTimer > IDLE_DELAY) { s.state = MOTION_STATES.IDLE; s.stateTime = 0; }
      } else s.idleTimer = 0;
      if (moving) s.wasMoving = true;
    } else if (s.state === MOTION_STATES.LAND) {
      if (s.stateTime >= G.land.duration) { s.state = MOTION_STATES.IDLE; s.stateTime = 0; }
    } else if (moving) {
      s.state = MOTION_STATES.MARCH; s.stateTime = 0; s.wasMoving = true; s.idleTimer = 0;
    }
    s.stateTime += dt;

    // --- smoothed state weights (continuous transitions, no pops) ---------
    const kFast = 1 - Math.exp(-dt / 0.06);
    const kSlow = 1 - Math.exp(-dt / 0.10);
    const landEnv = s.state === MOTION_STATES.LAND
      ? Math.min(1, s.stateTime / 0.05) * (1 - smoothstep(G.land.duration * 0.6, G.land.duration, s.stateTime))
      : 0;
    s.marchW += ((s.state === MOTION_STATES.MARCH ? 1 : 0) - s.marchW) * kSlow;
    s.idleW += ((s.state === MOTION_STATES.IDLE ? 1 : 0) - s.idleW) * kSlow;
    s.landW += (landEnv - s.landW) * kFast;

    // --- gait weights + distance-based phase ------------------------------
    // Fixed reference stride => phase is a pure function of ground distance
    // (exact frame-rate independence); reduced motion shortens the stride.
    // The phase advance uses the SIGNED delta clamped to >= 0: a backward
    // distance jump (clearance re-trim, level reload) must not snap the gait
    // forward by the whole jump (the old abs() did exactly that).
    const w = gaitWeights(G, s.speed, this._weights);
    const stride = G.strideRef * (0.35 + 0.65 * m);
    if (s.state === MOTION_STATES.MARCH && dDist > 0) {
      s.phase += (2 * Math.PI * Math.max(0, signedDist)) / Math.max(0.05, stride);
    }
    const u = frac(s.phase / (2 * Math.PI) + s.offsetFrac);

    // --- idle events (deterministic schedule; disabled under reduced motion)
    if (s.idleW > 0.01 && !this.reducedMotion && G.idle.events.length) {
      s.idleClock += dt;
      if (s.idleClock >= s.nextEventAt) {
        const ev = G.idle.events[s.eventIndex % G.idle.events.length];
        s.eventActive = true;
        s.eventType = ev.type;
        s.eventAmp = ev.amp;
        s.eventDur = ev.dur;
        s.eventTime = 0;
        s.eventIndex++;
        const [e0, e1] = ev.every;
        s.nextEventAt = s.idleClock + e0 + hash01(`${s.key}:evt${s.eventIndex}`) * (e1 - e0);
      }
    }
    if (s.eventActive) {
      s.eventTime += dt;
      if (s.eventTime >= s.eventDur) s.eventActive = false;
    }
    const evEnv = s.eventActive ? Math.sin(Math.PI * clamp(s.eventTime / s.eventDur, 0, 1)) : 0;

    // --- owl scan / triangulation (runs in idle and march; disabled reduced)
    if (G.head && G.head.scanEvery && !this.reducedMotion) {
      s.scanClock += dt;
      if (!s.scanActive && s.scanClock >= s.nextScanAt) {
        s.scanActive = true;
        s.scanT = 0;
        s.scanDir = hash01(`${s.key}:scan${s.scanIndex}`) < 0.5 ? -1 : 1;
        s.scanIndex++;
        const range = s.state === MOTION_STATES.IDLE ? G.head.scanEvery : (G.head.marchScanEvery || G.head.scanEvery);
        s.nextScanAt = s.scanClock + range[0] + hash01(`${s.key}:scanT${s.scanIndex}`) * (range[1] - range[0]);
      }
    }
    let scanYaw = 0;
    let microBob = 0;
    if (s.scanActive && !(G.head && G.head.scanEvery)) s.scanActive = false; // species guard
    if (s.scanActive) {
      s.scanT += dt;
      const H = G.head;
      const outT = 0.25;
      const total = outT + H.scanHold + H.scanReturn;
      if (s.scanT >= total) s.scanActive = false;
      else {
        const t = s.scanT;
        const env = t < outT ? smoothstep(0, outT, t)
          : t < outT + H.scanHold ? 1
          : 1 - smoothstep(outT + H.scanHold, total, t);
        scanYaw = s.scanDir * H.scanAmp * env;
        if (t >= outT && t < outT + H.scanHold) {
          microBob = H.microBobAmp * Math.sin(2 * Math.PI * H.microBobHz * (t - outT));
        }
      }
    }
    s.headYaw += (scanYaw - s.headYaw) * (1 - Math.exp(-dt / 0.08));

    // --- root bob (clamped: may only raise, at most maxBob — coupling rule 3)
    let bob = 0;
    for (let i = 0; i < G.gaits.length; i++) bob += w[i] * evalBob(G.gaits[i].bob, u);
    bob *= s.marchW * m;
    bob += s.landW * -0.02 * landPulse(s.stateTime, G.land.duration);
    bob = clamp(bob, 0, this.maxBob);

    // --- root transform (pose provides the clearance-safe anchor) ----------
    // Clipping-fix contract (CadetBatch coupling rule 3): rig geometry whose
    // origin is NOT at its feet (min local y < 0) MUST lift the root by
    // pose.footOffsetY * pose.scale, otherwise the feet sink through roads and
    // stream overlays. CadetBatch derives footOffsetY from the registered
    // clearance bands (lowest h0), so the lift always matches the silhouette
    // the clearance guarantee covers. Bob still only raises (clamped to
    // maxBob), so root y stays within
    // [groundY + footOffsetY*scale, groundY + footOffsetY*scale + maxBob].
    // Stance feet keep their exact plant: footTarget yields root-local y=-bob,
    // so at scale 1 the world foot height is the constant groundY + lift.
    // --- doorway portal envelope (smooth hut exit/entry) ------------------
    // Purely a function of segmentDistance / segmentLength (frame-rate
    // independent). Omitted in legacy unit-test poses -> neutral (1, 0).
    let doorScale = 1;
    let doorZ = 0;
    let doorPitch = 0;
    let doorScaleY = 0;
    if (pose.segmentLength > 0.25 && Number.isFinite(pose.segmentDistance)) {
      const doorDist = Math.min(0.62, pose.segmentLength * 0.24);
      const exitT = clamp(pose.segmentDistance / doorDist, 0, 1);
      const enterT = clamp((pose.segmentLength - pose.segmentDistance) / doorDist, 0, 1);
      let exitScale;
      let enterScale;
      if (this.reducedMotion) {
        exitScale = 0.45 + 0.55 * smoothstep(0, 1, exitT);
        enterScale = 0.45 + 0.55 * smoothstep(0, 1, enterT);
      } else {
        const invExit = 1 - exitT;
        const invEnter = 1 - enterT;
        exitScale = 0.24 + 0.76 * (1 - invExit * invExit * invExit);
        enterScale = 0.24 + 0.76 * smoothstep(0, 1, enterT);
        doorZ = -0.34 * invExit * invExit + 0.34 * invEnter * invEnter;
        doorPitch = invExit * 0.18 + invEnter * 0.24;
        doorScaleY = Math.sin(Math.PI * exitT) * 0.11 - Math.sin(Math.PI * enterT) * 0.08;
      }
      doorScale = Math.min(exitScale, enterScale);
    }

    const footLift = (pose.footOffsetY || 0) * pose.scale;
    outRoot.x = pose.x;
    outRoot.z = pose.z;
    outRoot.y = pose.groundY + footLift + bob;
    outRoot.yaw = pose.heading;
    outRoot.scale = pose.scale;
    outRoot.doorScale = doorScale;
    outRoot.doorZ = doorZ;

    // --- torso attitude ----------------------------------------------------
    let pitch = 0;
    let roll = 0;
    let scaleDelta = 0;
    for (let i = 0; i < G.gaits.length; i++) {
      const g = G.gaits[i];
      pitch += w[i] * g.pitch.amp * Math.sin(2 * Math.PI * (u + g.pitch.phase));
      roll += w[i] * g.roll.amp * Math.sin(2 * Math.PI * g.roll.freqMul * u);
      scaleDelta += w[i] * evalPulses(g.scalePulses, u);
    }
    pitch *= s.marchW * m;
    roll *= s.marchW * m;
    scaleDelta *= s.marchW * m;
    pitch += s.landW * G.land.pitchKick * landPulse(s.stateTime, G.land.duration) + doorPitch;
    let scaleY = 1 + scaleDelta + s.landW * G.land.squash * landPulse(s.stateTime, G.land.duration) + doorScaleY;
    if (G.lowStance) scaleY *= G.lowStance + (1 - G.lowStance) * (w[1] || 0);
    // idle breathe + sniff event
    scaleY += s.idleW * G.idle.breatheAmp * Math.sin(2 * Math.PI * G.idle.breatheHz * this.time + s.offsetFrac * 2 * Math.PI);
    if (s.eventActive && s.eventType === 'sniff') pitch += s.eventAmp * evEnv * s.idleW * m;
    const scaleXZ = 1 - 0.5 * (scaleY - 1); // approximate volume preservation [S66]

    // --- leg targets + IK (pre-pass) --------------------------------------
    const legs = rt.legs;
    for (let li = 0; li < legs.length; li++) {
      const leg = legs[li];
      // blended gait target
      let ty = 0;
      let tz = 0;
      for (let i = 0; i < G.gaits.length; i++) {
        if (w[i] <= 0) continue;
        footTarget(G.gaits[i], leg, u, bob, this._targetGait, stride);
        ty += w[i] * this._targetGait.y;
        tz += w[i] * this._targetGait.z;
      }
      // blend toward a neutral under-hip stance when not marching
      const idleZ = leg.hip[2];
      const idleY = -bob;
      ty = s.marchW * ty + (1 - s.marchW) * idleY;
      tz = s.marchW * tz + (1 - s.marchW) * idleZ;
      // flattened hip (torso child): torso pivot + R_torso * (hipRest - torsoRest)
      const tI = rt.torsoIdx;
      const tpx = rt.restPivots[tI * 3], tpy = rt.restPivots[tI * 3 + 1], tpz = rt.restPivots[tI * 3 + 2];
      quatFromEuler(pitch, 0, roll, this._q, 0);
      this._v[0] = leg.hip[0] - tpx;
      this._v[1] = leg.hip[1] - tpy;
      this._v[2] = leg.hip[2] - tpz;
      quatRotateVec(this._q, 0, this._v, 0, this._v, 0);
      const hipY = tpy + this._v[1];
      const hipZ = tpz + this._v[2];
      solveTwoBoneIK(hipY, hipZ, ty, tz, leg.L1, leg.L2, leg.kneeDir, this._ik);
      this._legAngles[li * 2] = this._ik.thigh;
      this._legAngles[li * 2 + 1] = this._ik.shin;
    }

    // --- part loop: local transforms + hierarchy flattening + write --------
    const glideW = G.gaits.length > 1 ? w[G.gaits.length - 1] : 0;
    for (let i = 0; i < P; i++) {
      const partDef = spec.parts[i];
      const role = rt.roles[i];
      let lx = 0, ly = 0, lz = 0;
      let sy = 1, sxz = 1;
      let legLi = -1;

      switch (role) {
        case 'torso':
          lx = pitch; lz = roll; sy = scaleY; sxz = scaleXZ;
          break;
        case 'tail': {
          const T = G.tail;
          lx = (T.amp * Math.sin(2 * Math.PI * (u - T.lag)) - T.counter * pitch) * s.marchW * m
            + s.landW * (G.land.tailFlick || 0) * dampedOsc(s.stateTime);
          ly = T.yawAmp * Math.sin(2 * Math.PI * (u - T.lag)) * s.marchW * m;
          if (s.eventActive && s.eventType === 'tailFlick') {
            lx += s.eventAmp * evEnv * Math.sin(2 * Math.PI * 3 * (s.eventTime / s.eventDur)) * s.idleW * m;
          } else if (s.eventActive && s.eventType === 'tailSway') {
            ly += s.eventAmp * evEnv * Math.sin(2 * Math.PI * (s.eventTime / s.eventDur)) * s.idleW * m;
          }
          break;
        }
        case 'head': {
          const H = G.head;
          lx = -H.stabilize * pitch + microBob * m;
          if (H.hopFollow) lx += H.hopFollow * Math.sin(2 * Math.PI * (u - 0.1)) * s.marchW * m;
          ly = s.headYaw;
          break;
        }
        case 'ear': {
          const E = G.ears;
          const side = partDef.side || 1;
          lx = E.amp * Math.sin(2 * Math.PI * (u - E.lag + E.asym * side)) * s.marchW * m
            + s.landW * (G.land.earOvershoot || 0) * dampedOsc(s.stateTime);
          if (s.eventActive && s.eventType === 'earTwitch') {
            lx += s.eventAmp * evEnv * side * s.idleW * m;
          }
          break;
        }
        case 'wing': {
          const W = G.wings;
          const side = partDef.side || 1;
          lz = side * ((W.flareAmp + W.flareOsc * Math.sin(2 * Math.PI * u)) * s.marchW * m
            + W.glideRoll * glideW * m
            + (G.land.wingFlare || W.landFlare) * s.landW * m);
          lx = W.glidePitch * glideW * m;
          break;
        }
        case 'thigh': {
          legLi = legs.findIndex((l) => l.thighIdx === i);
          lx = this._legAngles[legLi * 2];
          break;
        }
        case 'shin': {
          legLi = legs.findIndex((l) => l.shinIdx === i);
          lx = this._legAngles[legLi * 2 + 1];
          break;
        }
        default:
          break;
      }

      quatFromEuler(lx, ly, lz, this._localQuat, i * 4);

      // flatten hierarchy: pivot and orientation compose through parents
      const parent = rt.parents[i];
      const fp = this._flatPivot;
      const fq = this._flatQuat;
      if (parent < 0) {
        fp[i * 3] = rt.restPivots[i * 3];
        fp[i * 3 + 1] = rt.restPivots[i * 3 + 1];
        fp[i * 3 + 2] = rt.restPivots[i * 3 + 2];
        fq[i * 4] = this._localQuat[i * 4];
        fq[i * 4 + 1] = this._localQuat[i * 4 + 1];
        fq[i * 4 + 2] = this._localQuat[i * 4 + 2];
        fq[i * 4 + 3] = this._localQuat[i * 4 + 3];
      } else {
        this._v[0] = rt.restPivots[i * 3] - rt.restPivots[parent * 3];
        this._v[1] = rt.restPivots[i * 3 + 1] - rt.restPivots[parent * 3 + 1];
        this._v[2] = rt.restPivots[i * 3 + 2] - rt.restPivots[parent * 3 + 2];
        quatRotateVec(fq, parent * 4, this._v, 0, this._v, 0);
        fp[i * 3] = fp[parent * 3] + this._v[0];
        fp[i * 3 + 1] = fp[parent * 3 + 1] + this._v[1];
        fp[i * 3 + 2] = fp[parent * 3 + 2] + this._v[2];
        quatMultiply(fq, parent * 4, this._localQuat, i * 4, fq, i * 4);
      }

      const o = i * 9;
      outParts[o] = fp[i * 3];
      outParts[o + 1] = fp[i * 3 + 1];
      outParts[o + 2] = fp[i * 3 + 2];
      outParts[o + 3] = fq[i * 4];
      outParts[o + 4] = fq[i * 4 + 1];
      outParts[o + 5] = fq[i * 4 + 2];
      outParts[o + 6] = fq[i * 4 + 3];
      outParts[o + 7] = sy;
      outParts[o + 8] = sxz;
    }
  }
}
