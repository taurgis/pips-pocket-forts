#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Reproducible geometry/proportion + scale=1 clearance baseline for all species.
 * Proof tooling only. Writes exact source hashes, connected-primitive bounds,
 * rig ratios, virtual mid-link data and (unless skipped) the canonical level /
 * aspect / directed-link / species / progress sweep.
 *
 * Usage:
 *   node tools/animal-proportion-metrics.mjs --label before --out /tmp/proportion-before.json
 *   node tools/animal-proportion-metrics.mjs --label after --out docs/reference/animal-proportion-after.json
 *   add --skip-level-sweep for quick geometry iteration (never final evidence).
 */
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { ANIMAL_VARIANTS, variantIndexFor } from '../src/render/animals/animal-variants.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';
import { buildSpeciesRig } from '../src/render/animals/animal-rig.js';
import * as rigData from '../src/render/animals/animal-rig-data.js';
import { GAITS } from '../src/render/animals/animal-motion.js';
import { envelopeDataHash } from '../src/render/animals/animal-envelope.js';
import { LEVELS } from '../src/levels/index.js';

const { RIG_SPECS, SPECIES_IDS, CADET_SCALE, VARIANT_TO_SPECIES } = rigData;
const args = process.argv.slice(2);
const value = (name, fallback = null) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const label = value('--label', 'unlabeled');
const out = value('--out');
const skipLevelSweep = args.includes('--skip-level-sweep');
if (!out) throw new Error('--out is required');
const measuredAt = new Date().toISOString();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const sourcePaths = [
  'src/render/animals/animal-rig.js', 'src/render/animals/animal-rig-data.js', 'src/render/animals/animal-motion.js',
  'src/render/animals/ArticulatedCadetBatch.js', 'src/render/animals/CadetBatch.js', 'src/render/animals/cadet-spatial.js',
  'src/render/animals/animal-envelope.js', 'src/render/animals/animal-envelope-data.js', 'src/levels/index.js',
];
const sourceHashes = {};
for (const path of sourcePaths) {
  const { readFileSync } = await import('node:fs');
  sourceHashes[path] = sha256(readFileSync(new URL(`../${path}`, import.meta.url)));
}
const colors = {};
for (const variant of ANIMAL_VARIANTS) colors[VARIANT_TO_SPECIES[variant.id]] = variant.colors;

function boundsForVertices(geometry, predicate = () => true) {
  const position = geometry.attributes.position;
  const part = geometry.attributes.aPart;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    if (!predicate(i, part ? part.getX(i) : 0)) continue;
    count++;
    for (let axis = 0; axis < 3; axis++) {
      const value = position.getComponent(i, axis);
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  if (!count) return null;
  return { min, max, size: max.map((value, axis) => value - min[axis]),
    center: max.map((value, axis) => (value + min[axis]) / 2), vertexCount: count };
}

/** Connected non-indexed primitives, joined only by identical positions within one part. */
function connectedComponents(geometry) {
  const position = geometry.attributes.position;
  const parts = geometry.attributes.aPart;
  const count = position.count;
  const parents = new Int32Array(count);
  for (let i = 0; i < count; i++) parents[i] = i;
  const find = (a) => {
    let root = a;
    while (parents[root] !== root) root = parents[root];
    while (parents[a] !== a) { const next = parents[a]; parents[a] = root; a = next; }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parents[rb] = ra;
  };
  const seen = new Map();
  for (let i = 0; i < count; i++) {
    const part = parts.getX(i);
    const key = `${part}/${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
    if (seen.has(key)) union(i, seen.get(key));
    else seen.set(key, i);
  }
  for (let i = 0; i < count; i += 3) { union(i, i + 1); union(i, i + 2); }
  const groups = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(i);
  }
  const components = [];
  for (const vertices of groups.values()) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const partSet = new Set();
    for (const i of vertices) {
      partSet.add(parts.getX(i));
      for (let axis = 0; axis < 3; axis++) {
        const value = position.getComponent(i, axis);
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
    const size = max.map((value, axis) => value - min[axis]);
    components.push({ vertices, partIndices: [...partSet], min, max, size,
      center: max.map((value, axis) => (value + min[axis]) / 2),
      vertexCount: vertices.length, triangleCount: vertices.length / 3,
      boundsVolume: size[0] * size[1] * size[2] });
  }
  return components.sort((a, b) => b.boundsVolume - a.boundsVolume);
}

function publicComponent(component, geometry, species, colorsForSpecies) {
  if (!component) return null;
  const color = geometry.attributes.color;
  const cream = new THREE.Color(colorsForSpecies.cream);
  let creamVertices = 0;
  for (const i of component.vertices) {
    if (Math.abs(color.getX(i) - cream.r) < 1e-6 &&
        Math.abs(color.getY(i) - cream.g) < 1e-6 &&
        Math.abs(color.getZ(i) - cream.b) < 1e-6) creamVertices++;
  }
  return { partIndices: component.partIndices, min: component.min, max: component.max,
    size: component.size, center: component.center, vertexCount: component.vertexCount,
    triangleCount: component.triangleCount, boundsVolume: component.boundsVolume,
    creamVertexFraction: component.vertexCount ? creamVertices / component.vertexCount : 0 };
}

function geometryMetrics(species) {
  const spec = RIG_SPECS[species];
  const rig = buildSpeciesRig(species, colors[species]);
  const bodyComponents = connectedComponents(rig.body);
  const torsoIndex = rig.partIndexByName.get('torso');
  const coreCandidate = bodyComponents.find((component) => component.partIndices.includes(torsoIndex)) || null;
  const parts = {};
  spec.parts.forEach((part, index) => {
    parts[part.name] = { role: part.role, leg: part.leg || null,
      bounds: boundsForVertices(rig.body, (i, partIndex) => partIndex === index) };
  });
  const thighs = spec.parts.filter((part) => part.role === 'thigh');
  const shins = spec.parts.filter((part) => part.role === 'shin');
  const legs = thighs.map((thigh) => {
    const shin = shins.find((part) => part.parent === thigh.name);
    const leftRightPair = thigh.leg.endsWith('L') ? thigh.leg.replace(/L$/, 'R') : null;
    const pair = leftRightPair ? thighs.find((part) => part.leg === leftRightPair) : null;
    return { leg: thigh.leg, hip: thigh.pivot, L1: thigh.L1, L2: shin.L2,
      legLengthWorld: (thigh.L1 + shin.L2) * CADET_SCALE,
      hipHeightWorld: thigh.pivot[1] * CADET_SCALE,
      legLengthOverHipHeight: (thigh.L1 + shin.L2) / thigh.pivot[1],
      stancePairWidthWorld: pair ? Math.abs(thigh.pivot[0] - pair.pivot[0]) * CADET_SCALE : null,
      shinComponentVertexCounts: bodyComponents.filter((component) => component.partIndices.includes(rig.partIndexByName.get(shin.name)))
        .map((component) => component.vertexCount).sort((a, b) => a - b) };
  });
  const front = thighs.filter((part) => part.leg.startsWith('F'));
  const hind = thighs.filter((part) => part.leg.startsWith('H'));
  const hipTrackWorld = front.length && hind.length
    ? (front.reduce((sum, part) => sum + part.pivot[2], 0) / front.length
      - hind.reduce((sum, part) => sum + part.pivot[2], 0) / hind.length) * CADET_SCALE : null;
  const overall = boundsForVertices(rig.body);
  const stanceValues = legs.map((leg) => leg.stancePairWidthWorld).filter((value) => value !== null);
  const anchors = null;
  let semanticCore = null;
  if (anchors?.body) {
    // The builder contract places the closed body volume first. Measure that
    // exact primitive rather than relying only on the heuristic component
    // above, and record the ventral flattening / lateral cream regression.
    const [widthSegments, heightSegments] = anchors.body.segments || [8, 6];
    const bodyVertexCount = new THREE.SphereGeometry(1, widthSegments, heightSegments).toNonIndexed().attributes.position.count;
    const coreBounds = boundsForVertices(rig.body, (i) => i < bodyVertexCount);
    const positions = rig.body.attributes.position, color = rig.body.attributes.color;
    const cream = new THREE.Color(colors[species].cream);
    let creamVertices = 0, creamTriangles = 0, lateralCreamTriangles = 0;
    for (let i = 0; i < bodyVertexCount; i++) {
      if (Math.abs(color.getX(i) - cream.r) < 1e-6 && Math.abs(color.getY(i) - cream.g) < 1e-6 &&
          Math.abs(color.getZ(i) - cream.b) < 1e-6) creamVertices++;
    }
    for (let i = 0; i < bodyVertexCount; i += 3) {
      if (Math.abs(color.getX(i) - cream.r) >= 1e-6 || Math.abs(color.getY(i) - cream.g) >= 1e-6 ||
          Math.abs(color.getZ(i) - cream.b) >= 1e-6) continue;
      creamTriangles++;
      let x = 0;
      for (let corner = 0; corner < 3; corner++) x += positions.getX(i + corner) / 3;
      const nx = (x - anchors.body.center[0] * CADET_SCALE) / (anchors.body.crossA * 0.5 * CADET_SCALE);
      if (Math.abs(nx) > 0.8) lateralCreamTriangles++;
    }
    const centerY = anchors.body.center[1] * CADET_SCALE;
    const ventralDepthWorld = centerY - coreBounds.min[1];
    const dorsalDepthWorld = coreBounds.max[1] - centerY;
    semanticCore = { ...coreBounds, creamVertexFraction: creamVertices / bodyVertexCount,
      creamTriangles, lateralCreamTriangles,
      ventralDepthWorld, dorsalDepthWorld,
      ventralOverDorsal: ventralDepthWorld / dorsalDepthWorld,
      anchorFlatten: anchors.body.belly?.flatten ?? null,
      selection: 'exact first closed body primitive from PROPORTION_ANCHORS builder contract' };
  }
  const result = {
    species, variantId: spec.variantId, triangles: rig.triangles,
    overallBodyBounds: overall,
    ratios: {
      lengthOverHeight: overall.size[2] / overall.size[1],
      widthOverHeight: overall.size[0] / overall.size[1],
      hipTrackWorld,
      hipTrackOverOverallLength: hipTrackWorld === null ? null : hipTrackWorld / overall.size[2],
      meanStanceWidthWorld: stanceValues.length ? stanceValues.reduce((a, b) => a + b, 0) / stanceValues.length : null,
      meanStanceOverOverallWidth: stanceValues.length ? stanceValues.reduce((a, b) => a + b, 0) / stanceValues.length / overall.size[0] : null,
      legLengthOverOverallHeight: legs.reduce((sum, leg) => sum + leg.legLengthWorld, 0) / legs.length / overall.size[1],
    },
    legs,
    parts,
    coreCandidate: { ...publicComponent(coreCandidate, rig.body, species, colors[species]),
      selection: 'heuristic: largest connected boundsVolume component tagged torso; not a semantic anchor' },
    semanticCore,
    connectedComponents: bodyComponents.map((component) => publicComponent(component, rig.body, species, colors[species])),
    proportionAnchors: null, // PROPORTION_ANCHORS was removed from animal-rig-data; v2 models need no anchors
    strideRef: GAITS[species].strideRef,
  };
  rig.body.dispose(); rig.accent.dispose();
  return result;
}

const geometry = Object.fromEntries(SPECIES_IDS.map((species) => [species, geometryMetrics(species)]));
const batch = new ArticulatedCadetBatch(new THREE.Group(), 1);
const positionsFor = (level, width, depth) => new Map(level.towers.map((tower) => [
  tower.id, new THREE.Vector3((tower.x - 0.5) * width, 0.2, (tower.y - 0.5) * depth),
]));
const aspects = [{ name: 'desktop-landscape', width: 13, depth: 10.5 },
  { name: 'mobile-portrait', width: 10.5, depth: 14.5 }];
const steps = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const datasetHash = sha256(JSON.stringify({ levels: LEVELS.map((level) => ({ id: level.id, towers: level.towers, links: level.links })), aspects, steps }));
const bandsHash = sha256(JSON.stringify(batch.legacy.variants.map((variant) => variant.bands)));

function newStats() {
  return { samples: 0, hidden: 0, fullScale: 0, belowScale1: 0, minScale: Infinity,
    belowByNearestRole: { source: 0, target: 0, third: 0 }, worst: [] };
}
const sweep = skipLevelSweep ? null : {
  datasetHash, bandsHash, aspects, steps, total: newStats(),
  arrival: newStats(), departure: newStats(), midLink: newStats(), perSpecies: {},
};
const worst = [];
function recordSample(stats, sample, collectWorst = false) {
  stats.samples++;
  if (sample.hidden) { stats.hidden++; return; }
  stats.minScale = Math.min(stats.minScale, sample.scale);
  if (sample.scale > 0.999) stats.fullScale++;
  else {
    stats.belowScale1++;
    stats.belowByNearestRole[sample.nearestRole]++;
    if (collectWorst && (worst.length < 100 || sample.scale < worst[worst.length - 1].scale)) {
      worst.push(sample);
      worst.sort((a, b) => a.scale - b.scale);
      if (worst.length > 100) worst.length = 100;
    }
  }
}

if (sweep) {
  for (const species of SPECIES_IDS) sweep.perSpecies[species] = newStats();
  for (const aspect of aspects) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect.width, aspect.depth);
      const towerVariants = new Map(level.towers.map((tower) => [tower.id, variantIndexFor(String(tower.id), level.id)]));
      batch.setLevelContext(level.id, towerVariants);
      for (const [from, to] of level.links) {
        for (const [a, b] of [[from, to], [to, from]]) {
          for (const variant of ANIMAL_VARIANTS) {
            const species = variant.animal;
            const group = { from: a, to: b, owner: 'player', count: 1, progress: 0, variant: variant.id };
            for (const progress of steps) {
              group.progress = progress;
              batch.legacy.computePoses([group], positions, 0);
              let sample;
              if (batch.legacy.poseCount === 0) {
                sample = { hidden: true, scale: 0, levelId: level.id, aspect: aspect.name, from: a, to: b,
                  species, progress, nearestRole: 'third', nearestFortId: null, nearestDistance: null, segmentLength: null };
              } else {
                const pose = batch.legacy.poses[0];
                let nearestRole = 'third', nearestFortId = null, nearestDistance = Infinity;
                for (const [id, position] of positions) {
                  const distance = Math.hypot(pose.x - position.x, pose.z - position.z);
                  if (distance < nearestDistance) {
                    nearestDistance = distance; nearestFortId = id;
                    nearestRole = id === a ? 'source' : (id === b ? 'target' : 'third');
                  }
                }
                sample = { hidden: false, scale: pose.scale, levelId: level.id, aspect: aspect.name,
                  from: a, to: b, species, progress, nearestRole, nearestFortId, nearestDistance,
                  segmentLength: pose.segmentLength, linkLength: pose.linkLength, x: pose.x, z: pose.z };
              }
              recordSample(sweep.total, sample, true);
              recordSample(sweep.perSpecies[species], sample);
              if (progress === 0) recordSample(sweep.departure, sample);
              if (progress === 0.5) recordSample(sweep.midLink, sample);
              if (progress === 1) recordSample(sweep.arrival, sample);
            }
          }
        }
      }
    }
  }
  sweep.worst = worst;
  for (const stats of [sweep.total, sweep.arrival, sweep.departure, sweep.midLink, ...Object.values(sweep.perSpecies)]) {
    stats.fullScaleFraction = stats.samples ? stats.fullScale / stats.samples : null;
    stats.belowScale1Fraction = stats.samples ? stats.belowScale1 / stats.samples : null;
    if (!Number.isFinite(stats.minScale)) stats.minScale = null;
    delete stats.worst;
  }
}

const virtualMid = {};
for (const variant of ANIMAL_VARIANTS) {
  const species = variant.animal;
  const index = ANIMAL_VARIANTS.indexOf(variant);
  batch.setLevelContext(0, new Map([['a', index], ['b', index]]));
  const positions = new Map([['a', new THREE.Vector3(-4, 0.2, 0)], ['b', new THREE.Vector3(4, 0.2, 0)]]);
  const group = { from: 'a', to: 'b', owner: 'player', count: 1, progress: 0.5, variant: variant.id };
  batch.legacy.computePoses([group], positions, 0);
  const pose = batch.legacy.poses[0];
  virtualMid[species] = pose ? { scale: pose.scale, linkLength: pose.linkLength, segmentLength: pose.segmentLength,
    insetA: pose.insetA, insetB: pose.insetB, footOffsetY: pose.footOffsetY,
    clearanceRadius: pose.clearanceRadius, maxHeight: pose.maxHeight,
    strideRef: GAITS[species].strideRef,
    cycleSecondsAtWorldSpeed: Object.fromEntries([0.2, 0.4, 0.5, 0.8, 0.9, 1, 1.8, 2].map((speed) => [speed, GAITS[species].strideRef / speed])) }
    : { hidden: true };
}
batch.dispose();

const result = { label, measuredAt, sourceHashes, datasetHash, bandsHash,
  envelopeDataHash: envelopeDataHash(),
  skipLevelSweep, cadetScale: CADET_SCALE, geometry, virtualMid, sweep,
  limitations: [
    'Connected components and coreCandidate are geometric heuristics unless PROPORTION_ANCHORS is present; they are not semantic labels by themselves.',
    'Scale sweep uses the registered production envelope and CadetBatch.computePoses; it does not prove perceptual readability or browser visibility.',
    'progress=0.5 is mid-link, not a guarantee of passing a third hut; belowScale1 samples carry nearestRole=third for that analysis.',
    'No level, engine, balance or BoardScene files are changed by this tool.',
  ] };
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ label, out, skipLevelSweep, datasetHash, bandsHash,
  triangles: Object.fromEntries(SPECIES_IDS.map((species) => [species, geometry[species].triangles.total])),
  virtualMid: Object.fromEntries(SPECIES_IDS.map((species) => [species, { scale: virtualMid[species].scale, segmentLength: virtualMid[species].segmentLength }])),
  sweep: sweep ? { samples: sweep.total.samples, fullScale: sweep.total.fullScale,
    arrivalFull: sweep.arrival.fullScale, arrivalSamples: sweep.arrival.samples,
    midFull: sweep.midLink.fullScale, midSamples: sweep.midLink.samples,
    minScale: sweep.total.minScale } : null }, null, 2));
