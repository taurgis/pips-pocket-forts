// SPDX-License-Identifier: MIT
/**
 * Targeted open-point evidence for the articulated cadet animation.
 *
 * Runs the REAL CadetBatch -> ArticulatedCadetBatch -> AnimalMotion pipeline in
 * Node (no renderer required) and mirrors src/main.js's fixed-DT accumulator.
 * It separates:
 *   - render frames with zero/one/multiple simulation ticks (high-refresh);
 *   - consecutive poses of the SAME group object (valid pop metrics);
 *   - group removal/appearance events (NOT same-instance joint deltas).
 *
 * Usage:
 *   node tools/animation-open-points.mjs --label current
 *   node tools/animation-open-points.mjs --label before --out /tmp/before.json --traces-out /tmp/before-traces.json
 *
 * Proof-tool allocations are intentional. Production animation code remains
 * allocation-free per frame. No simulation files are modified by this tool.
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';
import { ANIMAL_VARIANTS } from '../src/render/animals/animal-variants.js';

const DT = 1 / 60;
const GROUP_SPEED = 0.4;
const STREAM_INTERVAL = 1;
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const LABEL = arg('label', 'current');
const OUT = arg('out', 'docs/reference/animal-open-points-metrics.json');
const TRACES_OUT = arg('traces-out', 'docs/reference/animal-open-points-traces.json');
const SPECIES = ANIMAL_VARIANTS.map((v) => v.animal);
const VARIANT = Object.fromEntries(ANIMAL_VARIANTS.map((v) => [v.animal, v.id]));

const parent = new THREE.Group();
const legacy = new CadetBatch(parent, 16);
const batch = new ArticulatedCadetBatch(parent, 16, { legacyBatch: legacy });
let active = null;

const round = (v, n = 6) => +Number(v).toFixed(n);
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const max = (values) => values.length ? Math.max(...values) : 0;

function quatAngleDeg(a, b, offset) {
  let dot = 0;
  for (let k = 3; k < 7; k++) dot += a[offset + k] * b[offset + k];
  return 2 * Math.acos(Math.min(1, Math.abs(dot))) * 180 / Math.PI;
}

batch.onPose = (pose, root, variant) => {
  if (!active) return;
  const frame = active.frame;
  const pid = pose.group.pid;
  const seen = active.seen.get(pid);
  const prev = active.previous.get(pid);
  const parts = variant.scratch;
  const P = variant.rig.partCount;
  let maxJointDeg = null;
  let meanJointDeg = null;
  let maxPivotDelta = null;
  if (prev && prev.parts.length === parts.length) {
    let sum = 0;
    maxJointDeg = 0;
    maxPivotDelta = 0;
    for (let i = 0; i < P; i++) {
      const o = i * 9;
      const angle = quatAngleDeg(prev.parts, parts, o);
      maxJointDeg = Math.max(maxJointDeg, angle);
      sum += angle;
      maxPivotDelta = Math.max(maxPivotDelta,
        Math.abs(prev.parts[o] - parts[o]),
        Math.abs(prev.parts[o + 1] - parts[o + 1]),
        Math.abs(prev.parts[o + 2] - parts[o + 2]));
    }
    meanJointDeg = sum / P;
  }
  const state = batch.motion._groupStates.get(pose.group);
  const record = {
    pid,
    age: frame.index - seen.firstFrame,
    spawn: seen.firstFrame === frame.index,
    reappearAfterHidden: Boolean(seen.everPosed && !prev),
    root: { x: root.x, y: root.y, z: root.z, yaw: root.yaw, scale: root.scale },
    rootDelta: prev ? {
      x: root.x - prev.root.x, y: root.y - prev.root.y, z: root.z - prev.root.z,
      yaw: root.yaw - prev.root.yaw, scale: root.scale - prev.root.scale,
    } : null,
    pose: {
      progress: pose.progress, distance: pose.distance, speed: pose.speed,
      scale: pose.scale, footOffsetY: pose.footOffsetY,
      segmentLength: pose.segmentLength, linkLength: pose.linkLength,
      insetA: pose.insetA, insetB: pose.insetB, slot: pose.slot,
    },
    motion: state ? {
      phase: state.phase, speed: state.speed, state: state.state,
      marchW: state.marchW, idleW: state.idleW, landW: state.landW,
      offsetFrac: state.offsetFrac,
    } : null,
    maxJointDeg, meanJointDeg, maxPivotDelta,
  };
  if (active.captureParts(frame, record)) {
    record.parts = Array.from(parts);
  }
  frame.poses.push(record);
  active.previous.set(pid, { root: { ...root }, parts: Float32Array.from(parts) });
  seen.everPosed = true;
};

function makePositions(linkLength) {
  return new Map([
    ['a', new THREE.Vector3(-linkLength / 2, 0.2, 0)],
    ['b', new THREE.Vector3(linkLength / 2, 0.2, 0)],
  ]);
}

function runScenario({ scenario, species, hz, reduced, duration, linkLength, retain = false }) {
  const dt = 1 / hz;
  const positions = makePositions(linkLength);
  batch.setLevelContext(0, new Map([['a', VARIANT[species]], ['b', VARIANT[species]]]));
  batch.reducedMotion = reduced;
  let nextPid = 1;
  const newGroup = (progress = 0) => ({
    from: 'a', to: 'b', owner: 'player', count: 1, progress,
    variant: species, pid: nextPid++,
  });
  let groups = scenario === 'stream' ? [] : [newGroup(scenario === 'idle' ? 0.5 : 0.05)];
  let streamTimer = 0;
  let accumulator = 0;
  let elapsed = 0;
  let simTime = 0;
  let priorGroups = new Map();
  const run = {
    scenario, species, hz, reduced, duration, linkLength,
    frames: [], tickCounts: {}, accumulatorDrops: 0,
    seen: new Map(), previous: new Map(), frame: null,
    captureParts: (frame, record) => retain && (
      scenario === 'solo-walk' || scenario === 'idle' ||
      record.age < 12 || frame.added.length > 0 || frame.removed.length > 0
    ),
  };
  active = run;
  const frameCount = Math.round(duration * hz);
  for (let index = 0; index < frameCount; index++) {
    accumulator += dt;
    let simTicks = 0;
    if (scenario !== 'idle') {
      while (accumulator >= DT && simTicks < 6) {
        if (scenario === 'stream') {
          streamTimer -= DT;
          if (streamTimer <= 0) {
            groups.push(newGroup(0));
            streamTimer = STREAM_INTERVAL;
          }
        }
        for (const g of groups) g.progress += GROUP_SPEED * DT;
        groups.sort((a, b) => a.progress - b.progress);
        const arrived = groups.filter((g) => g.progress >= 1);
        if (arrived.length) {
          groups = groups.filter((g) => g.progress < 1);
          if (scenario === 'respawn') {
            // Same immediate-replacement pattern as the original probe. This is
            // measured separately from the live independent stream schedule.
            for (const g of arrived) groups.push(newGroup(0));
          }
        }
        accumulator -= DT;
        simTime += DT;
        simTicks++;
      }
    }
    if (simTicks === 6) { accumulator = 0; run.accumulatorDrops++; }
    elapsed += dt;
    run.tickCounts[simTicks] = (run.tickCounts[simTicks] || 0) + 1;
    const currentGroups = new Map(groups.map((g) => [g.pid, g]));
    const added = [...currentGroups.keys()].filter((pid) => !priorGroups.has(pid));
    const removed = [...priorGroups.keys()].filter((pid) => !currentGroups.has(pid)).map((pid) => {
      const prev = run.previous.get(pid);
      return { pid, lastRoot: prev ? prev.root : null };
    });
    for (const g of groups) {
      if (!run.seen.has(g.pid)) run.seen.set(g.pid, { firstFrame: index, everPosed: false });
    }
    const frame = {
      index, elapsed, simTime, simTicks, accumulatorAfter: accumulator,
      added, removed, progress: groups.map((g) => ({ pid: g.pid, progress: g.progress })),
      poses: [], hidden: [],
    };
    run.frame = frame;
    batch.sync(groups, positions, elapsed);
    const posed = new Set(frame.poses.map((p) => p.pid));
    for (const g of groups) {
      if (posed.has(g.pid)) continue;
      frame.hidden.push(g.pid);
      run.previous.delete(g.pid);
    }
    for (const event of removed) run.previous.delete(event.pid);
    run.frames.push(frame);
    priorGroups = currentGroups;
  }
  active = null;
  return run;
}

function summarize(run) {
  const all = run.frames.flatMap((f) => f.poses.map((p) => ({ frame: f, pose: p })));
  const consecutive = all.filter((x) => x.pose.maxJointDeg !== null && !x.pose.reappearAfterHidden);
  const spawn = consecutive.filter((x) => x.pose.age < 12);
  const steady = consecutive.filter((x) => x.pose.age >= 12);
  const zeroTick = consecutive.filter((x) => x.frame.simTicks === 0);
  const tick = consecutive.filter((x) => x.frame.simTicks > 0);
  const stats = (rows) => ({
    samples: rows.length,
    maxJointDeg: round(max(rows.map((x) => x.pose.maxJointDeg)), 4),
    meanJointDeg: round(mean(rows.map((x) => x.pose.meanJointDeg)), 4),
    maxAbsRootYDelta: round(max(rows.map((x) => Math.abs(x.pose.rootDelta.y))), 6),
    maxAbsRootScaleDelta: round(max(rows.map((x) => Math.abs(x.pose.rootDelta.scale))), 6),
  });
  const appearances = run.frames.flatMap((f) => f.added.map((pid) => {
    const pose = f.poses.find((p) => p.pid === pid);
    return { frame: f.index, elapsed: f.elapsed, pid, root: pose ? pose.root : null, hidden: !pose };
  }));
  const removals = run.frames.flatMap((f) => f.removed.map((event) => ({
    frame: f.index, elapsed: f.elapsed, pid: event.pid, lastRoot: event.lastRoot,
  })));
  const scales = all.map((x) => x.pose.root.scale);
  let scaleDirectionChanges = 0;
  let previousScaleDelta = 0;
  const byPid = new Map();
  for (const x of all) {
    const prev = byPid.get(x.pose.pid);
    if (prev) {
      const d = x.pose.root.scale - prev;
      if (d && previousScaleDelta && Math.sign(d) !== Math.sign(previousScaleDelta)) scaleDirectionChanges++;
      if (d) previousScaleDelta = d;
    }
    byPid.set(x.pose.pid, x.pose.root.scale);
  }
  return {
    scenario: run.scenario, species: run.species, hz: run.hz, reduced: run.reduced,
    duration: run.duration, linkLength: run.linkLength,
    renderFrames: run.frames.length,
    simTicks: Object.entries(run.tickCounts).reduce((n, [k, v]) => n + Number(k) * v, 0),
    simSeconds: round(run.frames.at(-1)?.simTime || 0),
    tickCounts: run.tickCounts,
    accumulatorDrops: run.accumulatorDrops,
    first24TickPattern: run.frames.slice(0, 24).map((f) => f.simTicks).join(''),
    allConsecutive: stats(consecutive),
    spawnFirst12Frames: stats(spawn),
    steadyAfter12Frames: stats(steady),
    zeroSimTickFrames: stats(zeroTick),
    positiveSimTickFrames: stats(tick),
    zeroTickFramesWithJointMotionOver001Deg: zeroTick.filter((x) => x.pose.maxJointDeg > 0.01).length,
    hiddenPoses: run.frames.reduce((n, f) => n + f.hidden.length, 0),
    minScale: round(Math.min(...scales)),
    maxScale: round(Math.max(...scales)),
    scaleDirectionChanges,
    appearances,
    removals,
    interpretation: {
      sameInstanceSpawnMetricsValid: true,
      appearanceRemovalAreNotJointPops: true,
      note: 'Appearance at the source and removal at the destination are separate group lifecycles. Joint angles are compared only between consecutive rendered poses of the same pid; reappearance after a hidden frame is excluded.',
    },
  };
}

const runs = [];
const traces = [];
for (const scenario of ['solo-walk', 'idle', 'respawn']) {
  for (const species of SPECIES) {
    for (const hz of [30, 60, 120]) {
      for (const reduced of [false, true]) {
        const retain = (scenario === 'solo-walk' && hz === 120 && (species === 'fox' || species === 'rabbit' || species === 'owl')) ||
          (scenario === 'respawn' && reduced === false && (hz === 60 || hz === 120));
        const run = runScenario({
          scenario, species, hz, reduced,
          duration: scenario === 'solo-walk' || scenario === 'idle' ? 2 : 6,
          linkLength: scenario === 'respawn' ? 4 : 8,
          retain,
        });
        runs.push(summarize(run));
        if (retain) traces.push({ ...run, frames: run.frames });
        console.log(`${scenario} ${species} ${hz}Hz reduced=${reduced}: ticks=${JSON.stringify(run.tickCounts)} spawnMax=${runs.at(-1).spawnFirst12Frames.maxJointDeg} steadyMax=${runs.at(-1).steadyAfter12Frames.maxJointDeg}`);
      }
    }
  }
}
for (const species of SPECIES) {
  for (const hz of [60, 120]) {
    const run = runScenario({ scenario: 'stream', species, hz, reduced: false, duration: 6, linkLength: 4, retain: hz === 120 });
    runs.push(summarize(run));
    if (hz === 120) traces.push({ ...run, frames: run.frames });
    console.log(`stream ${species} ${hz}Hz: ticks=${JSON.stringify(run.tickCounts)} appearances=${runs.at(-1).appearances.length}`);
  }
}

const metadata = {
  label: LABEL,
  measuredAt: new Date().toISOString(),
  route: 'Engine.frame(dt, elapsed) -> main.frame -> accumulator while accumulator >= 1/60 (max 6) -> step(game, DT) -> BoardScene.update(dt, elapsed) -> cadetBatch.sync(groups, positions, elapsed) -> Engine.render(dt)',
  fixedDt: DT,
  groupSpeed: GROUP_SPEED,
  streamInterval: STREAM_INTERVAL,
  importantCorrection: 'At exact 120Hz the accumulator pattern is 0/1 sim ticks, not 0/2. Quantization and per-render speed/gait updates are measured separately below.',
  pipeline: 'real CadetBatch.computePoses + ArticulatedCadetBatch.sync + AnimalMotion; Node numeric evidence, browser/GPU evidence is captured separately',
};
writeFileSync(OUT, JSON.stringify({ ...metadata, runs }, null, 2));
const compactTraces = traces.map((trace) => ({
  scenario: trace.scenario, species: trace.species, hz: trace.hz,
  reduced: trace.reduced, duration: trace.duration, linkLength: trace.linkLength,
  frames: trace.frames.filter((frame) => trace.scenario === 'solo-walk' ||
    frame.poses.some((pose) => pose.parts) || frame.added.length || frame.removed.length || frame.hidden.length),
}));
writeFileSync(TRACES_OUT, JSON.stringify({ ...metadata, traces: compactTraces }, null, 2));
console.log(`Wrote ${OUT} (${runs.length} runs) and ${TRACES_OUT} (${compactTraces.length} compact traces)`);
batch.dispose();
legacy.dispose();
