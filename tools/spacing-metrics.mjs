// SPDX-License-Identifier: MIT
/**
 * Read-only short-link convoy spacing + deterministic lateral-formation study.
 *
 * No engine, level, GROUP_SPEED, STREAM_INTERVAL or production renderer file is
 * modified. Dynamic runs mirror engine.js spawn/advance/sort/arrival order and
 * use real CadetBatch.computePoses positions/scales on BoardScene world dims.
 *
 * Formation hypothesis (measured, NOT implemented):
 *   stable WeakMap-like per-group lane in {-1,0,+1};
 *   lateral = lane * amplitude * sin(pi * progress), along the left route normal.
 * Group progress and arrivals are never changed. Every shifted root is checked
 * again with clearanceAt(); pairwise registered swept-envelope radii are also
 * evaluated AFTER the shift. Requiring a smaller scale is reported as unsafe,
 * not silently accepted as a shrink-to-fit solution.
 *
 * Usage:
 *   node tools/spacing-metrics.mjs --dynamic-only --out /tmp/spacing-dynamic.json
 *   node tools/spacing-metrics.mjs --static-only --out /tmp/spacing-static.json
 *   node tools/spacing-metrics.mjs --out docs/reference/animal-spacing-metrics.json
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS, variantIndexFor } from '../src/render/animals/animal-variants.js';
import { envelopeDataHash, hashString, registerProductionEnvelope } from '../src/render/animals/animal-envelope.js';
import { ENVELOPE_DATA } from '../src/render/animals/animal-envelope-data.js';
import { VISIBILITY_FLOOR, FURNITURE_TOP_Y, ROAD_TOP_Y } from '../src/render/animals/cadet-spatial.js';

const DT = 1 / 60;
const GROUP_SPEED = 0.4;
const STREAM_INTERVAL = 1;
const MIN_VISIBLE_SCALE = 0.02; // mirror of CadetBatch's private skip threshold
const ASPECTS = Object.freeze([
  Object.freeze({ name: 'desktop-1280x800', width: 13, depth: 10.5, cssWidth: 1280, cssHeight: 800 }),
  Object.freeze({ name: 'mobile-390x844', width: 10.5, depth: 14.5, cssWidth: 390, cssHeight: 844 }),
]);
const SPECIES = ANIMAL_VARIANTS.map((v) => v.animal);
const VARIANT_ID = Object.fromEntries(ANIMAL_VARIANTS.map((v) => [v.animal, v.id]));
const DYNAMIC_AMPLITUDES = Object.freeze([0, 0.35, 0.55, 0.75, 0.95]);
const STATIC_AMPLITUDE = 0.75;
const PROGRESS_STEPS = Object.freeze([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
const args = process.argv.slice(2);
const has = (flag) => args.includes(`--${flag}`);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = arg('out', 'docs/reference/animal-spacing-metrics.json');
const DYNAMIC_ONLY = has('dynamic-only');
const STATIC_ONLY = has('static-only');

registerProductionEnvelope();
const parent = new THREE.Group();
const batch = new CadetBatch(parent, 16);
const bandsHash = hashString(JSON.stringify(batch.variants.map((v) => v.bands)));
const round = (v, n = 6) => +Number(v).toFixed(n);
const pct = (a, b) => b ? round(100 * a / b, 3) : 0;

function positionsFor(level, aspect) {
  const positions = new Map();
  for (const t of level.towers) {
    positions.set(t.id, new THREE.Vector3((t.x - 0.5) * aspect.width, 0.2, (t.y - 0.5) * aspect.depth));
  }
  return positions;
}

function towerVariantsFor(level) {
  const map = new Map();
  for (const t of level.towers) {
    map.set(t.id, ANIMAL_VARIANTS[variantIndexFor(String(t.id), level.id)].id);
  }
  return map;
}

function linkRecords(level, positions) {
  return level.links.map(([a, b]) => {
    const A = positions.get(a), B = positions.get(b);
    return { levelId: level.id, a, b, length: Math.hypot(B.x - A.x, B.z - A.z) };
  });
}

function copyPose(pose) {
  return {
    pid: pose.group.pid, lane: pose.group.lane, progress: pose.progress,
    x: pose.x, z: pose.z, scale: pose.scale, variantIndex: pose.variantIndex,
    radius: pose.clearanceRadius, groundY: pose.groundY, footOffsetY: pose.footOffsetY,
    forwardX: pose.forwardX, forwardZ: pose.forwardZ,
    segmentLength: pose.segmentLength, linkLength: pose.linkLength,
    insetA: pose.insetA, insetB: pose.insetB,
  };
}

function shiftedPose(pose, amplitude) {
  const offset = pose.lane * amplitude * Math.sin(Math.PI * pose.progress);
  const x = pose.x + (-pose.forwardZ) * offset;
  const z = pose.z + pose.forwardX * offset;
  const cap = batch.clearanceAt(x, z, pose.variantIndex);
  return { x, z, offset, cap };
}

function newPairStats() {
  return {
    pairSamples: 0, overlapPairs: 0, overlapPairFrames: 0,
    minHeartDistance: Infinity, minGapRatio: Infinity, maxOverlapDepth: 0,
    sumHeartDistance: 0, sumGapRatio: 0,
    consecutivePairSamples: 0, sumConsecutiveHeartDistance: 0, sumConsecutiveSegmentLength: 0,
    requiredSpawnIntervalMax: 0, requiredWorldSpeedMax: 0, linkLength: 0,
  };
}

function observePair(stats, a, b, frameIndex, frameHasOverlap, trackIntervals = false) {
  const dx = a.x - b.x, dz = a.z - b.z;
  const distance = Math.hypot(dx, dz);
  const radiusSum = a.radius * a.scale + b.radius * b.scale;
  const ratio = distance / Math.max(1e-9, radiusSum);
  const overlapDepth = radiusSum - distance;
  stats.pairSamples++;
  stats.sumHeartDistance += distance;
  stats.sumGapRatio += ratio;
  stats.minHeartDistance = Math.min(stats.minHeartDistance, distance);
  stats.minGapRatio = Math.min(stats.minGapRatio, ratio);
  stats.maxOverlapDepth = Math.max(stats.maxOverlapDepth, overlapDepth);
  if (Math.abs(a.pid - b.pid) === 1) {
    const segmentLength = (a.segmentLength + b.segmentLength) * 0.5;
    stats.consecutivePairSamples++;
    stats.sumConsecutiveHeartDistance += distance;
    stats.sumConsecutiveSegmentLength += segmentLength;
    if (trackIntervals && segmentLength > 1e-9) {
      // At interval I, adjacent progress gap = GROUP_SPEED * I and centerline
      // gap = that fraction * segmentLength. At world speed V with a 1s spawn
      // interval, gap = (V / linkLength) * segmentLength. These are estimates
      // to re-simulate, not claims that the changed balance is already safe.
      stats.requiredSpawnIntervalMax = Math.max(stats.requiredSpawnIntervalMax,
        radiusSum / (GROUP_SPEED * segmentLength));
      stats.requiredWorldSpeedMax = Math.max(stats.requiredWorldSpeedMax,
        radiusSum * a.linkLength / segmentLength);
      stats.linkLength = a.linkLength;
    }
  }
  if (overlapDepth > 0) {
    stats.overlapPairs++;
    frameHasOverlap.value = true;
  }
}

function finishPairStats(stats) {
  const consecutiveMeanSegmentLength = stats.consecutivePairSamples
    ? stats.sumConsecutiveSegmentLength / stats.consecutivePairSamples : null;
  return {
    pairSamples: stats.pairSamples,
    overlapPairs: stats.overlapPairs,
    overlapPairFrames: stats.overlapPairFrames,
    overlapPairFramePct: pct(stats.overlapPairFrames, stats.frames || 0),
    minHeartDistance: Number.isFinite(stats.minHeartDistance) ? round(stats.minHeartDistance) : null,
    meanHeartDistance: stats.pairSamples ? round(stats.sumHeartDistance / stats.pairSamples) : null,
    minGapRatio: Number.isFinite(stats.minGapRatio) ? round(stats.minGapRatio, 4) : null,
    meanGapRatio: stats.pairSamples ? round(stats.sumGapRatio / stats.pairSamples, 4) : null,
    maxOverlapDepth: round(stats.maxOverlapDepth),
    consecutivePairSamples: stats.consecutivePairSamples,
    consecutiveMeanHeartDistance: stats.consecutivePairSamples
      ? round(stats.sumConsecutiveHeartDistance / stats.consecutivePairSamples) : null,
    consecutiveMeanSegmentLength: consecutiveMeanSegmentLength === null ? null : round(consecutiveMeanSegmentLength),
    consecutiveExpectedGapAtCurrentRules: consecutiveMeanSegmentLength === null ? null : round(GROUP_SPEED * consecutiveMeanSegmentLength),
    estimatedCoexistingPairSpawnIntervalSeconds: stats.requiredSpawnIntervalMax > 0 ? round(stats.requiredSpawnIntervalMax, 3) : null,
    estimatedCoexistingPairWorldSpeedWuPerSec: stats.requiredWorldSpeedMax > 0 ? round(stats.requiredWorldSpeedMax, 3) : null,
    estimatedTravelTimeAtCoexistingPairWorldSpeedSeconds: stats.requiredWorldSpeedMax > 0
      ? round(stats.linkLength / stats.requiredWorldSpeedMax, 3) : null,
    estimateMeaning: 'separates a coexisting adjacent pair at measured poses; NOT a minimum zero-overlap rule. If the estimate exceeds travel time, a no-convoy threshold can be lower.',
  };
}

function newCandidateStats(amplitude) {
  return {
    amplitude, frames: 0, poseSamples: 0, baseHiddenPoses: 0,
    additionalShrinkSamples: 0, belowVisibilityFloorSamples: 0,
    minBaseScale: Infinity, minShiftedCap: Infinity, maxAdditionalShrink: 0,
    minSegmentLength: Infinity, maxSegmentLength: 0, sumSegmentLength: 0,
    minFurnitureMargin: Infinity, pair: newPairStats(),
  };
}

function observeCandidate(stats, basePoses, amplitude, frameIndex) {
  stats.frames++;
  stats.pair.frames = stats.frames;
  stats.baseHiddenPoses += basePoses.hidden;
  const shifted = [];
  for (const pose of basePoses.poses) {
    stats.poseSamples++;
    stats.minBaseScale = Math.min(stats.minBaseScale, pose.scale);
    stats.minSegmentLength = Math.min(stats.minSegmentLength, pose.segmentLength);
    stats.maxSegmentLength = Math.max(stats.maxSegmentLength, pose.segmentLength);
    stats.sumSegmentLength += pose.segmentLength;
    const p = amplitude === 0
      ? { x: pose.x, z: pose.z, offset: 0, cap: pose.scale }
      : shiftedPose(pose, amplitude);
    stats.minShiftedCap = Math.min(stats.minShiftedCap, p.cap);
    const shrink = pose.scale - p.cap;
    if (shrink > 1e-6) {
      stats.additionalShrinkSamples++;
      stats.maxAdditionalShrink = Math.max(stats.maxAdditionalShrink, shrink);
    }
    if (p.cap <= VISIBILITY_FLOOR) stats.belowVisibilityFloorSamples++;
    const envelope = ENVELOPE_DATA[SPECIES[pose.variantIndex]];
    const minWorldY = pose.groundY + pose.footOffsetY * pose.scale + envelope.minY * pose.scale;
    stats.minFurnitureMargin = Math.min(stats.minFurnitureMargin, minWorldY - FURNITURE_TOP_Y, minWorldY - ROAD_TOP_Y);
    shifted.push({ ...pose, x: p.x, z: p.z, shiftedCap: p.cap, lateralOffset: p.offset });
  }
  const frameHasOverlap = { value: false };
  for (let i = 0; i < shifted.length; i++) {
    for (let j = i + 1; j < shifted.length; j++) {
      // Deliberately keep BASE scale here. If the shifted cap is smaller, the
      // sample is already flagged unsafe; silently shrinking would hide that.
      observePair(stats.pair, shifted[i], shifted[j], frameIndex, frameHasOverlap, stats.amplitude === 0);
    }
  }
  if (frameHasOverlap.value) stats.pair.overlapPairFrames++;
}

function finishCandidate(stats) {
  return {
    amplitude: stats.amplitude,
    frames: stats.frames, poseSamples: stats.poseSamples, baseHiddenPoses: stats.baseHiddenPoses,
    additionalShrinkSamples: stats.additionalShrinkSamples,
    belowVisibilityFloorSamples: stats.belowVisibilityFloorSamples,
    minBaseScale: Number.isFinite(stats.minBaseScale) ? round(stats.minBaseScale, 4) : null,
    minShiftedCap: Number.isFinite(stats.minShiftedCap) ? round(stats.minShiftedCap, 4) : null,
    maxAdditionalShrink: round(stats.maxAdditionalShrink, 4),
    minSegmentLength: Number.isFinite(stats.minSegmentLength) ? round(stats.minSegmentLength) : null,
    maxSegmentLength: round(stats.maxSegmentLength),
    meanSegmentLength: stats.poseSamples ? round(stats.sumSegmentLength / stats.poseSamples) : null,
    minFurnitureMargin: Number.isFinite(stats.minFurnitureMargin) ? round(stats.minFurnitureMargin, 5) : null,
    pair: finishPairStats(stats.pair),
    safeWithoutShrink: stats.additionalShrinkSamples === 0 && stats.belowVisibilityFloorSamples === 0,
  };
}

function selectedDynamicLinks() {
  const selected = [];
  for (const aspect of ASPECTS) {
    const all = [];
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect);
      for (const link of linkRecords(level, positions)) all.push({ ...link, aspect, positions, level });
    }
    const byLength = [...all].sort((a, b) => a.length - b.length || a.levelId - b.levelId || a.a.localeCompare(b.a));
    const middle = Math.max(0, Math.floor(byLength.length / 2) - 6);
    const chosen = [
      ...byLength.slice(0, 12).map((link) => ({ ...link, selectionBucket: 'short' })),
      ...byLength.slice(middle, middle + 12).map((link) => ({ ...link, selectionBucket: 'medium' })),
      ...byLength.slice(-12).map((link) => ({ ...link, selectionBucket: 'long' })),
    ];
    const seen = new Set();
    for (const link of chosen) {
      const key = `${link.levelId}:${link.a}:${link.b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      selected.push(link);
    }
  }
  return selected;
}

function runDynamic() {
  const links = selectedDynamicLinks();
  const runs = [];
  for (const link of links) {
    const { level, aspect, positions } = link;
    batch.setLevelContext(level.id, towerVariantsFor(level));
    for (const [from, to] of [[link.a, link.b], [link.b, link.a]]) {
      for (const species of SPECIES) {
        for (const reduced of [false, true]) {
          const candidates = new Map(DYNAMIC_AMPLITUDES.map((a) => [a, newCandidateStats(a)]));
          const groups = [];
          const timeline = [];
          let streamTimer = 0, nextPid = 1, spawnCount = 0, arrivals = 0;
          const frames = 180; // 3s: full 2.5s life + replacement on the same link
          for (let frame = 0; frame < frames; frame++) {
            streamTimer -= DT;
            if (streamTimer <= 0) {
              const lane = [-1, 0, 1][spawnCount % 3];
              groups.push({ from, to, owner: 'player', count: 1, progress: 0, variant: species, pid: nextPid++, lane });
              spawnCount++;
              streamTimer = STREAM_INTERVAL;
            }
            for (const g of groups) g.progress += DT * GROUP_SPEED;
            groups.sort((a, b) => a.progress - b.progress);
            const arrived = groups.filter((g) => g.progress >= 1);
            if (arrived.length) {
              arrivals += arrived.length;
              for (let i = groups.length - 1; i >= 0; i--) if (groups[i].progress >= 1) groups.splice(i, 1);
            }
            const elapsed = (frame + 1) * DT;
            timeline.push(groups.map((g) => [g.pid, round(g.progress, 9)]));
            batch.computePoses(groups, positions, elapsed);
            const poses = [];
            for (let i = 0; i < batch.poseCount; i++) poses.push(copyPose(batch.poses[i]));
            const base = { poses, hidden: groups.length - poses.length };
            for (const stats of candidates.values()) observeCandidate(stats, base, stats.amplitude, frame);
          }
          const progressTimelineHash = hashString(JSON.stringify(timeline));
          runs.push({
            levelId: level.id, aspect: aspect.name, cssViewport: [aspect.cssWidth, aspect.cssHeight],
            worldDims: [aspect.width, aspect.depth], from, to, linkLength: round(link.length, 4),
            selectionBucket: link.selectionBucket,
            species, reducedMotion: reduced, arrivals, progressTimelineHash,
            simulationUnchangedByFormation: true,
            envelopeRadiusSource: 'registered production swept bands; conservative superset of normal + reduced motion',
            candidates: [...candidates.values()].map(finishCandidate),
          });
        }
      }
    }
    console.log(`dynamic level ${level.id} ${aspect.name} ${link.a}->${link.b} L=${link.length.toFixed(3)}`);
  }
  return summarizeDynamic(runs);
}

function summarizeDynamic(runs) {
  const amplitudes = DYNAMIC_AMPLITUDES;
  const summary = amplitudes.map((amplitude) => {
    const rows = runs.map((r) => ({ run: r, c: r.candidates.find((c) => c.amplitude === amplitude) }));
    const normalRows = rows.filter((x) => !x.run.reducedMotion);
    const pairFrames = rows.reduce((n, x) => n + x.c.pair.overlapPairFrames, 0);
    const shrink = rows.reduce((n, x) => n + x.c.additionalShrinkSamples, 0);
    const below = rows.reduce((n, x) => n + x.c.belowVisibilityFloorSamples, 0);
    const worst = rows.reduce((best, x) => !best || x.c.pair.minGapRatio < best.c.pair.minGapRatio ? x : best, null);
    const intervals = normalRows.map((x) => x.c.pair.estimatedCoexistingPairSpawnIntervalSeconds).filter((v) => v !== null).sort((a, b) => a - b);
    const speeds = normalRows.map((x) => x.c.pair.estimatedCoexistingPairWorldSpeedWuPerSec).filter((v) => v !== null).sort((a, b) => a - b);
    const quantile = (values, q) => values.length ? values[Math.min(values.length - 1, Math.floor(q * (values.length - 1)))] : null;
    return {
      amplitude,
      runs: rows.length,
      runsWithPotentialEnvelopeOverlap: rows.filter((x) => x.c.pair.overlapPairs > 0).length,
      overlapPairFrames: pairFrames,
      additionalShrinkSamples: shrink,
      belowVisibilityFloorSamples: below,
      runsRequiringAdditionalShrink: rows.filter((x) => x.c.additionalShrinkSamples > 0).length,
      uniqueScenarioRuns: normalRows.length,
      uniqueScenarioRunsWithPotentialEnvelopeOverlap: normalRows.filter((x) => x.c.pair.overlapPairs > 0).length,
      uniqueScenarioOverlapPairFrames: normalRows.reduce((n, x) => n + x.c.pair.overlapPairFrames, 0),
      uniqueScenarioAdditionalShrinkSamples: normalRows.reduce((n, x) => n + x.c.additionalShrinkSamples, 0),
      uniqueScenarioBelowVisibilityFloorSamples: normalRows.reduce((n, x) => n + x.c.belowVisibilityFloorSamples, 0),
      countCaveat: 'normal and reduced labels share identical poses and the same conservative superset envelope; uniqueScenario* counts one of each identical pair',
      balanceEstimates: amplitude === 0 ? {
        note: 'per-run maxima to separate a COEXISTING pair, then re-simulate; not minimum zero-overlap rules and not yet balance-approved',
        sampleBasis: '720 unique normal-label scenarios; the 720 reduced-label candidates are identical under the shared conservative superset envelope',
        coexistingPairSpawnIntervalSeconds: { median: quantile(intervals, 0.5), p95: quantile(intervals, 0.95), max: intervals.at(-1) ?? null },
        coexistingPairWorldSpeedWuPerSec: { median: quantile(speeds, 0.5), p95: quantile(speeds, 0.95), max: speeds.at(-1) ?? null },
      } : undefined,
      minGapRatio: worst ? worst.c.pair.minGapRatio : null,
      worstRun: worst ? {
        levelId: worst.run.levelId, aspect: worst.run.aspect, from: worst.run.from, to: worst.run.to,
        species: worst.run.species, reducedMotion: worst.run.reducedMotion,
        linkLength: worst.run.linkLength, minGapRatio: worst.c.pair.minGapRatio,
        maxOverlapDepth: worst.c.pair.maxOverlapDepth,
      } : null,
    };
  });
  const byBucket = {};
  for (const bucket of ['short', 'medium', 'long']) {
    const bucketRuns = runs.filter((r) => r.selectionBucket === bucket);
    const normalBucketRuns = bucketRuns.filter((r) => !r.reducedMotion);
    byBucket[bucket] = {
      runs: bucketRuns.length,
      uniqueScenarioRuns: normalBucketRuns.length,
      candidates: amplitudes.map((amplitude) => {
        const rows = bucketRuns.map((r) => r.candidates.find((c) => c.amplitude === amplitude));
        const normalRows = normalBucketRuns.map((r) => r.candidates.find((c) => c.amplitude === amplitude));
        const intervals = normalRows.map((c) => c.pair.estimatedCoexistingPairSpawnIntervalSeconds).filter((v) => v !== null).sort((a, b) => a - b);
        return {
          amplitude,
          runsWithPotentialEnvelopeOverlap: rows.filter((c) => c.pair.overlapPairs > 0).length,
          overlapPairFrames: rows.reduce((n, c) => n + c.pair.overlapPairFrames, 0),
          additionalShrinkSamples: rows.reduce((n, c) => n + c.additionalShrinkSamples, 0),
          belowVisibilityFloorSamples: rows.reduce((n, c) => n + c.belowVisibilityFloorSamples, 0),
          uniqueScenarioRunsWithPotentialEnvelopeOverlap: normalRows.filter((c) => c.pair.overlapPairs > 0).length,
          uniqueScenarioOverlapPairFrames: normalRows.reduce((n, c) => n + c.pair.overlapPairFrames, 0),
          uniqueScenarioAdditionalShrinkSamples: normalRows.reduce((n, c) => n + c.additionalShrinkSamples, 0),
          uniqueScenarioBelowVisibilityFloorSamples: normalRows.reduce((n, c) => n + c.belowVisibilityFloorSamples, 0),
          meanSegmentLength: amplitude === 0 && normalRows.length
            ? round(normalRows.reduce((n, c) => n + (c.meanSegmentLength || 0), 0) / normalRows.length) : undefined,
          meanConsecutiveHeartDistance: amplitude === 0 && normalRows.length
            ? round(normalRows.reduce((n, c) => n + (c.pair.consecutiveMeanHeartDistance || 0), 0) / normalRows.length) : undefined,
          coexistingPairSpawnIntervalSeconds: amplitude === 0 ? {
            median: intervals.length ? intervals[Math.floor((intervals.length - 1) * 0.5)] : null,
            p95: intervals.length ? intervals[Math.floor((intervals.length - 1) * 0.95)] : null,
            max: intervals.at(-1) ?? null,
          } : undefined,
        };
      }),
    };
  }
  const scenarioKey = (r) => [r.levelId, r.aspect, r.from, r.to, r.species, r.selectionBucket].join('|');
  const reducedByKey = new Map(runs.filter((r) => r.reducedMotion).map((r) => [scenarioKey(r), r]));
  const normalRuns = runs.filter((r) => !r.reducedMotion);
  let identicalCandidatePairs = 0;
  for (const normal of normalRuns) {
    const reduced = reducedByKey.get(scenarioKey(normal));
    if (reduced && JSON.stringify(normal.candidates) === JSON.stringify(reduced.candidates)) identicalCandidatePairs++;
  }
  const coverage = {
    normalLabelRuns: normalRuns.length,
    reducedLabelRuns: runs.length - normalRuns.length,
    identicalCandidatePairs,
    independentReducedMotionSimulations: 0,
    meaning: 'Both labels deliberately use identical production poses and the same registered normal+reduced superset envelope. This is conservative coverage, not an independent smaller-envelope reduced-motion simulation; uniqueScenario* fields avoid double counting.',
  };
  return { runs, summary, byBucket, coverage };
}

function runStaticFormationSweep() {
  const failures = new Map();
  const totals = {
    amplitude: STATIC_AMPLITUDE, basePoseSamples: 0, baseHiddenPoses: 0,
    evaluatedShiftedPoses: 0, endpointOffsetMaxAbs: 0,
    additionalShrinkSamples: 0, belowVisibilityFloorSamples: 0,
    safeShiftedPoses: 0, minFurnitureMargin: Infinity,
  };
  for (const aspect of ASPECTS) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect);
      batch.setLevelContext(level.id, towerVariantsFor(level));
      for (const link of linkRecords(level, positions)) {
        for (const [from, to] of [[link.a, link.b], [link.b, link.a]]) {
          for (const species of SPECIES) {
            const group = { from, to, owner: 'player', count: 1, progress: 0, variant: species, pid: 1, lane: 0 };
            for (let step = 0; step < PROGRESS_STEPS.length; step++) {
              const progress = PROGRESS_STEPS[step];
              group.progress = progress;
              batch.computePoses([group], positions, (step + 1) * DT);
              totals.basePoseSamples++;
              if (batch.poseCount === 0) { totals.baseHiddenPoses++; continue; }
              const pose = copyPose(batch.poses[0]);
              for (const lane of [-1, 1]) {
                pose.lane = lane;
                const shifted = shiftedPose(pose, STATIC_AMPLITUDE);
                totals.endpointOffsetMaxAbs = Math.max(totals.endpointOffsetMaxAbs,
                  progress === 0 || progress === 1 ? Math.abs(shifted.offset) : 0);
                // Endpoints have exactly zero offset and need no second cap call.
                if (progress === 0 || progress === 1) continue;
                totals.evaluatedShiftedPoses++;
                const shrink = pose.scale - shifted.cap;
                const below = shifted.cap <= VISIBILITY_FLOOR;
                const envelope = ENVELOPE_DATA[species];
                const minWorldY = pose.groundY + pose.footOffsetY * pose.scale + envelope.minY * pose.scale;
                totals.minFurnitureMargin = Math.min(totals.minFurnitureMargin,
                  minWorldY - FURNITURE_TOP_Y, minWorldY - ROAD_TOP_Y);
                if (shrink > 1e-6) totals.additionalShrinkSamples++;
                if (below) totals.belowVisibilityFloorSamples++;
                if (shrink <= 1e-6 && !below) { totals.safeShiftedPoses++; continue; }
                const key = [level.id, aspect.name, from, to, species, lane].join('|');
                let failure = failures.get(key);
                if (!failure) {
                  failure = {
                    levelId: level.id, aspect: aspect.name, from, to, species, lane,
                    linkLength: round(link.length, 4), samples: 0,
                    additionalShrinkSamples: 0, belowVisibilityFloorSamples: 0,
                    maxAdditionalShrink: 0, minShiftedCap: Infinity, minBaseScale: Infinity,
                    worstProgress: null, worstCap: Infinity, worstBaseScale: null,
                  };
                  failures.set(key, failure);
                }
                failure.samples++;
                if (shrink > 1e-6) failure.additionalShrinkSamples++;
                if (below) failure.belowVisibilityFloorSamples++;
                failure.maxAdditionalShrink = Math.max(failure.maxAdditionalShrink, shrink);
                failure.minShiftedCap = Math.min(failure.minShiftedCap, shifted.cap);
                failure.minBaseScale = Math.min(failure.minBaseScale, pose.scale);
                if (shifted.cap < failure.worstCap) {
                  failure.worstCap = shifted.cap;
                  failure.worstBaseScale = pose.scale;
                  failure.worstProgress = progress;
                }
              }
            }
          }
        }
      }
      console.log(`static level ${level.id} ${aspect.name}`);
    }
  }
  const failureList = [...failures.values()].map((f) => ({
    ...f,
    maxAdditionalShrink: round(f.maxAdditionalShrink, 5),
    minShiftedCap: round(f.minShiftedCap, 5), minBaseScale: round(f.minBaseScale, 5),
    worstCap: round(f.worstCap, 5), worstBaseScale: round(f.worstBaseScale, 5),
  }));
  return {
    totals: {
      ...totals,
      minFurnitureMargin: round(totals.minFurnitureMargin, 5),
      safeShiftedPct: pct(totals.safeShiftedPoses, totals.evaluatedShiftedPoses),
      affectedLevelIds: [...new Set(failureList.map((f) => f.levelId))],
      affectedLinks: new Set(failureList.map((f) => `${f.levelId}|${f.aspect}|${f.from}|${f.to}`)).size,
    },
    failures: failureList,
  };
}

const datasetHash = hashString(JSON.stringify({
  methodVersion: 2,
  reducedPassSharing: 'identical poses and conservative normal+reduced superset envelope',
  levels: LEVELS.map((l) => ({ id: l.id, towers: l.towers, links: l.links })),
  aspects: ASPECTS,
  species: SPECIES,
  dynamicSelection: 'shortest 12 + middle 12 + longest 12 per aspect; both directions; 180 frames at 1/60',
  dynamicFrames: 180,
  reducedPasses: [false, true],
  formationLanes: [-1, 0, 1],
  dynamic: DYNAMIC_AMPLITUDES,
  staticAmplitude: STATIC_AMPLITUDE,
  staticLanes: [-1, 1],
  progressSteps: PROGRESS_STEPS,
}));
const metadata = {
  measuredAt: new Date().toISOString(),
  datasetHash, envelopeDataHash: envelopeDataHash(), bandsHash,
  visibilityFloor: VISIBILITY_FLOOR,
  minVisibleScale: MIN_VISIBLE_SCALE,
  groupSpeed: GROUP_SPEED, streamInterval: STREAM_INTERVAL,
  formation: 'lane * amplitude * sin(pi * progress), left normal; stable per-group lane, never slot/groupIndex',
  overlapMeaning: 'CONSERVATIVE potential overlap of registered swept bounding envelopes, not proof of visible triangle intersection',
  roadOverlayMethod: 'vertical foot/envelope margin against FURNITURE_TOP_Y and ROAD_TOP_Y; lateral offset does not change Y',
  reducedMotionMethod: 'Both labels intentionally use identical production poses and the same registered normal+reduced superset envelope. All 720 pairs are expected to be identical; uniqueScenario* fields count each pair once. This is conservative coverage, NOT an independent reduced-motion simulation with a smaller envelope.',
};
const result = { ...metadata };
if (!STATIC_ONLY) {
  const dynamic = runDynamic();
  result.dynamic = dynamic;
}
if (!DYNAMIC_ONLY) {
  result.staticFormationSweep = runStaticFormationSweep();
}
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(`Wrote ${OUT}`);
batch.dispose();
