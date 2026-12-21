// SPDX-License-Identifier: MIT
/**
 * Re-simulate representative spacing alternatives without changing game files.
 * Input is the read-only baseline produced by tools/spacing-metrics.mjs.
 *
 * Options compared per case/species/reduced-motion pass:
 *   baseline; lateral formation 0.75; estimated link-dependent spawn interval;
 *   estimated constant-centerline world speed. Extreme short links also get
 *   fixed 2/4/8s spawn intervals to expose residual overlap and throughput cost.
 *
 * Zero overlap is reported together with pair samples and max simultaneous
 * groups: eliminating every convoy is not presented as a free visual win.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS, variantIndexFor } from '../src/render/animals/animal-variants.js';
import { registerProductionEnvelope, hashString } from '../src/render/animals/animal-envelope.js';
import { VISIBILITY_FLOOR } from '../src/render/animals/cadet-spatial.js';

const DT = 1 / 60;
const GROUP_SPEED = 0.4;
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const INPUT = arg('input', 'docs/reference/animal-spacing-dynamic.json');
const OUT = arg('out', 'docs/reference/animal-spacing-balance-alternatives.json');
const baseline = JSON.parse(readFileSync(INPUT, 'utf8'));
const ASPECTS = {
  'desktop-1280x800': { width: 13, depth: 10.5 },
  'mobile-390x844': { width: 10.5, depth: 14.5 },
};
const CASES = [
  { label: 'medium-typical', levelId: 107, aspect: 'mobile-390x844', from: 'n1', to: 'n5', species: 'squirrel' },
  { label: 'medium-worst', levelId: 108, aspect: 'desktop-1280x800', from: 'q', to: 'e3', species: 'fox' },
  { label: 'short-extreme', levelId: 103, aspect: 'mobile-390x844', from: 'q', to: 'e1', species: 'owl' },
];
const round = (v, n = 6) => +Number(v).toFixed(n);

registerProductionEnvelope();
const batch = new CadetBatch(new THREE.Group(), 16);

function positionsFor(level, aspectName) {
  const aspect = ASPECTS[aspectName];
  return new Map(level.towers.map((t) => [t.id,
    new THREE.Vector3((t.x - 0.5) * aspect.width, 0.2, (t.y - 0.5) * aspect.depth)]));
}

function setLevel(level) {
  const variants = new Map(level.towers.map((t) => [t.id,
    ANIMAL_VARIANTS[variantIndexFor(String(t.id), level.id)].id]));
  batch.setLevelContext(level.id, variants);
}

function simulate({ level, positions, run, option }) {
  const interval = option.interval ?? 1;
  const worldSpeed = option.worldSpeed ?? null;
  const amplitude = option.amplitude ?? 0;
  const progressRate = worldSpeed === null ? GROUP_SPEED : worldSpeed / run.linkLength;
  const duration = option.duration ?? 12;
  const frames = Math.round(duration / DT);
  const groups = [];
  const timeline = [];
  let timer = 0, nextPid = 1, spawnCount = 0, spawns = 0, arrivals = 0;
  let maxSimultaneousGroups = 0, pairSamples = 0, overlapPairs = 0, overlapPairFrames = 0;
  let minGapRatio = Infinity, maxOverlapDepth = 0;
  let additionalShrinkSamples = 0, belowVisibilityFloorSamples = 0;
  let minBaseScale = Infinity, minShiftedCap = Infinity;
  for (let frame = 0; frame < frames; frame++) {
    timer -= DT;
    if (timer <= 0) {
      groups.push({
        from: run.from, to: run.to, owner: 'player', count: 1, progress: 0,
        variant: run.species, pid: nextPid++, lane: [-1, 0, 1][spawnCount % 3],
      });
      spawnCount++; spawns++; timer = interval;
    }
    for (const g of groups) g.progress += progressRate * DT;
    groups.sort((a, b) => a.progress - b.progress);
    const arrived = groups.filter((g) => g.progress >= 1);
    if (arrived.length) {
      arrivals += arrived.length;
      for (let i = groups.length - 1; i >= 0; i--) if (groups[i].progress >= 1) groups.splice(i, 1);
    }
    maxSimultaneousGroups = Math.max(maxSimultaneousGroups, groups.length);
    timeline.push(groups.map((g) => [g.pid, round(g.progress, 9)]));
    batch.computePoses(groups, positions, (frame + 1) * DT);
    const poses = [];
    for (let i = 0; i < batch.poseCount; i++) {
      const p = batch.poses[i];
      const offset = p.group.lane * amplitude * Math.sin(Math.PI * p.progress);
      const x = p.x + (-p.forwardZ) * offset;
      const z = p.z + p.forwardX * offset;
      const cap = amplitude === 0 ? p.scale : batch.clearanceAt(x, z, p.variantIndex);
      if (p.scale - cap > 1e-6) additionalShrinkSamples++;
      if (cap <= VISIBILITY_FLOOR) belowVisibilityFloorSamples++;
      minBaseScale = Math.min(minBaseScale, p.scale);
      minShiftedCap = Math.min(minShiftedCap, cap);
      poses.push({
        pid: p.group.pid, x, z, scale: p.scale,
        radius: p.clearanceRadius, segmentLength: p.segmentLength,
      });
    }
    let frameOverlap = false;
    for (let i = 0; i < poses.length; i++) {
      for (let j = i + 1; j < poses.length; j++) {
        const a = poses[i], b = poses[j];
        const distance = Math.hypot(a.x - b.x, a.z - b.z);
        const radiusSum = a.radius * a.scale + b.radius * b.scale;
        const depth = radiusSum - distance;
        pairSamples++;
        minGapRatio = Math.min(minGapRatio, distance / Math.max(1e-9, radiusSum));
        maxOverlapDepth = Math.max(maxOverlapDepth, depth);
        if (depth > 0) { overlapPairs++; frameOverlap = true; }
      }
    }
    if (frameOverlap) overlapPairFrames++;
  }
  const travelTime = worldSpeed === null ? 1 / GROUP_SPEED : run.linkLength / worldSpeed;
  return {
    option: option.label,
    type: option.type,
    intervalSeconds: interval,
    worldSpeedWuPerSec: worldSpeed,
    worldSpeedMeaning: worldSpeed === null ? null : 'nominal V in progressRate=V/linkLength; actual rendered trimmed-segment speed is V*segmentLength/linkLength and is not constant across links',
    formationAmplitude: amplitude,
    durationSeconds: duration,
    progressRatePerSecond: progressRate,
    travelTimeSeconds: round(travelTime, 4),
    travelTimeSimTicks: round(travelTime / DT, 3),
    theoreticalSpawnsPerMinute: round(60 / interval, 3),
    measuredSpawnsPerMinute: round(60 * spawns / duration, 3),
    measuredArrivalsPerMinute: round(60 * arrivals / duration, 3),
    spawns, arrivals, maxSimultaneousGroups,
    pairSamples, overlapPairs, overlapPairFrames,
    overlapPairFramePct: round(100 * overlapPairFrames / frames, 3),
    minGapRatio: Number.isFinite(minGapRatio) ? round(minGapRatio, 4) : null,
    maxOverlapDepth: round(maxOverlapDepth, 4),
    minGapRatioExact: Number.isFinite(minGapRatio) ? minGapRatio : null,
    maxOverlapDepthExact: maxOverlapDepth,
    overlapComparison: 'strict depth>0 without epsilon; exact fields preserve floating-point residue and rounded fields are display-only',
    additionalShrinkSamples, belowVisibilityFloorSamples,
    minBaseScale: Number.isFinite(minBaseScale) ? round(minBaseScale, 4) : null,
    minShiftedCap: Number.isFinite(minShiftedCap) ? round(minShiftedCap, 4) : null,
    progressTimelineHash: hashString(JSON.stringify(timeline)),
    arrivalRule: 'group removal at progress>=1 mirrors engine ordering; troop inventory, regrowth, combat resolution and capture are NOT simulated; spawn/arrival rates are stream-throughput upper bounds, not balance outcomes',
  };
}

const results = [];
for (const testCase of CASES) {
  const level = LEVELS.find((l) => l.id === testCase.levelId);
  const positions = positionsFor(level, testCase.aspect);
  setLevel(level);
  for (const reduced of [false, true]) {
    const run = baseline.dynamic.runs.find((r) => r.levelId === testCase.levelId &&
      r.aspect === testCase.aspect && r.from === testCase.from && r.to === testCase.to &&
      r.species === testCase.species && r.reducedMotion === reduced);
    if (!run) throw new Error(`Missing baseline run for ${JSON.stringify(testCase)} reduced=${reduced}`);
    const base = run.candidates.find((c) => c.amplitude === 0);
    const estimatedInterval = base.pair.estimatedCoexistingPairSpawnIntervalSeconds ?? 1;
    const estimatedSpeed = base.pair.estimatedCoexistingPairWorldSpeedWuPerSec ?? GROUP_SPEED * run.linkLength;
    const context = { level, positions, run };
    const caseResult = {
      ...testCase, reducedMotion: reduced, linkLength: run.linkLength,
      baselineEstimatedCoexistingPairIntervalSeconds: estimatedInterval,
      baselineEstimatedCoexistingPairWorldSpeedWuPerSec: estimatedSpeed,
      currentWorldSpeedWuPerSec: round(GROUP_SPEED * run.linkLength, 4),
      baselineMeanSegmentLength: base.meanSegmentLength,
      baselineMeanConsecutiveHeartDistance: base.pair.consecutiveMeanHeartDistance,
      datasetHash: baseline.datasetHash, envelopeDataHash: baseline.envelopeDataHash, bandsHash: baseline.bandsHash,
      alternatives: [],
    };
    const baselineResult = simulate({ ...context, option: { label: 'baseline', type: 'baseline', duration: 12 } });
    caseResult.alternatives.push(baselineResult);
    const formation = simulate({ ...context, option: { label: 'formation-0.75', type: 'formation', amplitude: 0.75, duration: 12 } });
    formation.progressArrivalParityWithBaseline = formation.progressTimelineHash === baselineResult.progressTimelineHash;
    caseResult.alternatives.push(formation);

    const spawnIterations = [];
    let interval = estimatedInterval;
    for (let iteration = 0; iteration < 5; iteration++) {
      const duration = Math.max(12, Math.min(120, interval * 2 + 4));
      const result = simulate({ ...context, option: {
        label: `spawn-interval-estimate${iteration ? `-iter${iteration}` : ''}`,
        type: 'spawn-interval', interval, duration,
      } });
      spawnIterations.push(result);
      if (result.overlapPairs === 0 || interval >= 10) break;
      interval *= 1.15;
    }
    caseResult.alternatives.push(...spawnIterations);

    const speedIterations = [];
    let speed = estimatedSpeed;
    for (let iteration = 0; iteration < 5; iteration++) {
      const travel = run.linkLength / speed;
      const result = simulate({ ...context, option: {
        label: `world-speed-estimate${iteration ? `-iter${iteration}` : ''}`,
        type: 'world-speed', worldSpeed: speed, duration: Math.max(12, Math.min(120, travel + 4)),
      } });
      speedIterations.push(result);
      if (result.overlapPairs === 0 || travel <= 0.25) break;
      speed *= 1.15;
    }
    caseResult.alternatives.push(...speedIterations);

    // Distinguish separating a coexisting pair from simply having no convoy.
    // Candidate rules use 15% headroom and never claim global balance approval.
    const ruleInterval = Math.min(2.5, Math.max(1, estimatedInterval * 1.15));
    const ruleSpeed = Math.max(GROUP_SPEED * run.linkLength,
      Math.min(estimatedSpeed * 1.15, run.linkLength)); // L / 1s = no-convoy threshold
    for (const option of [
      { label: 'spawn-interval-test-2.49s', type: 'spawn-interval', interval: 2.49, duration: 12 },
      { label: 'spawn-interval-travel-2.5s', type: 'spawn-interval', interval: 2.5, duration: 12 },
      { label: 'spawn-rule-min-travel-estimated-plus15pct', type: 'spawn-interval', interval: ruleInterval, duration: 12 },
      { label: 'world-speed-no-convoy-1s-travel', type: 'world-speed', worldSpeed: run.linkLength, duration: 12 },
      { label: 'world-speed-rule-min-estimated-plus15pct', type: 'world-speed', worldSpeed: ruleSpeed, duration: 12 },
    ]) {
      caseResult.alternatives.push(simulate({ ...context, option }));
    }

    if (testCase.label === 'short-extreme') {
      for (const interval of [2, 4, 8]) {
        caseResult.alternatives.push(simulate({ ...context, option: {
          label: `spawn-interval-cap-${interval}s`, type: 'spawn-interval', interval, duration: 12,
        } }));
      }
    }
    caseResult.candidateRule = { intervalSeconds: ruleInterval, worldSpeedWuPerSec: ruleSpeed, headroomFactor: 1.15 };
    results.push(caseResult);
    console.log(`${testCase.label} reduced=${reduced}: ${caseResult.alternatives.length} alternatives`);
  }
}

const caseKey = (r) => [r.label, r.aspect, r.from, r.to, r.species].join('|');
const reducedCases = new Map(results.filter((r) => r.reducedMotion).map((r) => [caseKey(r), r]));
const normalCases = results.filter((r) => !r.reducedMotion);
let identicalAlternativePairs = 0;
for (const normal of normalCases) {
  const reduced = reducedCases.get(caseKey(normal));
  if (reduced && JSON.stringify(normal.alternatives) === JSON.stringify(reduced.alternatives) &&
    JSON.stringify(normal.candidateRule) === JSON.stringify(reduced.candidateRule)) identicalAlternativePairs++;
}
const coverage = {
  representativeCasePairs: normalCases.length,
  identicalAlternativePairs,
  independentReducedMotionSimulations: 0,
  meaning: 'The input normal/reduced labels share identical poses and the same conservative superset envelope, so their alternative results are expected to be identical. This is not independent reduced-motion evidence.',
};

writeFileSync(OUT, JSON.stringify({
  measuredAt: new Date().toISOString(),
  input: INPUT,
  inputDatasetHash: baseline.datasetHash,
  inputEnvelopeDataHash: baseline.envelopeDataHash,
  inputBandsHash: baseline.bandsHash,
  method: 'actual group spawn/advance/sort/arrival-removal re-simulation with real CadetBatch poses; no engine/level files changed; inventory, regrowth, combat and capture are not simulated',
  worldSpeedCaveat: 'worldSpeed is nominal V in progressRate=V/linkLength on aspect-dependent BoardScene centerlines; rendered trimmed-segment speed is V*segmentLength/linkLength; a naive implementation would make simulation viewport-dependent',
  zeroOverlapCaveat: 'check pairSamples and maxSimultaneousGroups: zero pairs can mean the option eliminated the convoy rather than made it readable',
  scopeCaveat: 'three representative cases only, not a global safety or balance proof; spawn/arrival rates are stream-throughput upper bounds without source inventory or combat',
  balanceAuthorization: 'none granted; world-speed, spawn-interval and level/layout changes require explicit parent authorization and full balance/oracle/layout runs',
  reducedMotionCaveat: coverage.meaning,
  coverage,
  results,
}, null, 2));
console.log(`Wrote ${OUT}`);
batch.dispose();
