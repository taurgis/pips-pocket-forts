import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { PathBatch } from '../src/render/board/PathBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS, createCadetGeometries } from '../src/render/animals/animal-variants.js';
import { runClearanceSweep } from '../tools/cadet-clearance-sweep.mjs';
import {
  CADET_ORIGIN_Y,
  CADET_BOB_MAX,
  CLEARANCE_MARGIN,
  FURNITURE_TOP_Y,
  ROAD_TOP_Y,
  ROAD_THIRD_ZONE,
  OVERLAY_THIRD_ZONE,
  OVERLAY_ENDPOINT_INSET,
  ROAD_ENDPOINT_TUCK,
  ARROW_ZONE_INNER,
  cadetLowestYUnderTilt,
} from '../src/render/animals/cadet-spatial.js';

/**
 * Geometry sweeps over ALL 120 campaign levels x both BoardScene aspects
 * (landscape 13x10.5, portrait 10.5x14.5) x every link x all five cadet
 * variants x progress 0..1. Proves:
 *   1. no rendered cadet pose clips any fort circle (band-level oracle);
 *   2. rendered VERTICES (actual instance matrices) clear every fort circle
 *      on a deterministic sample incl. the shortest links and the closest
 *      third-fort approaches;
 *   3. every pose keeps every cadet vertex above the road/furniture tops;
 *   4. readability budgets (full-scale share, hidden share, short-link
 *      visibility) stay within the thresholds measured for this design;
 *   5. the LIVE production envelope (ArticulatedCadetBatch default 'swept'
 *      bands from animal-envelope-data.js, read back from the clearance
 *      registry) and the explicit 1.5x A/B both keep every no-clip assertion.
 *
 * The envelope sweep runs through the CANONICAL shared core
 * tools/cadet-clearance-sweep.mjs — the same implementation the CLI uses to
 * write docs/reference/cadet-clearance-metrics.json (dataset hash, aspects,
 * sample counts and config are pinned there and logged by the test).
 *   5. roads/overlays split around third forts on every real link and arrows
 *      keep their fort zone.
 */

const ASPECTS = [
  ['landscape', 16.5, 13.0],
  ['portrait', 13.0, 18.0],
];

function positionsFor(level, w, d) {
  const positions = new Map();
  for (const t of level.towers) {
    positions.set(t.id, new THREE.Vector3((t.x - 0.5) * w, 0.2, (t.y - 0.5) * d));
  }
  return positions;
}

// Per-variant lowest vertex under maximum rock tilt (furniture guarantee).
const MIN_VERTEX_Y = ANIMAL_VARIANTS.map((variant) => {
  const { body, accent } = createCadetGeometries(variant.id);
  const min = Math.min(cadetLowestYUnderTilt(body), cadetLowestYUnderTilt(accent));
  body.dispose();
  accent.dispose();
  return min;
});

// Collected by the first sweep test, asserted by the readability test.
const stats = {
  perVariant: ANIMAL_VARIANTS.map(() => ({ samples: 0, full: 0, hidden: 0, midFull: 0, links: 0 })),
  longLinks: { samples: 0, hidden: 0, ge05: 0, links: 0 }, // L >= 3.2
  shortLinks: { samples: 0, hidden: 0, ge05: 0, links: 0 }, // L < 2.6
  maxHiddenLinkLength: 0, // structural guarantee: hidden only on very short links
  fullyHiddenLinks: [], // diagnostic for the levels owner (fort habitats overlap)
  overall: { poses: 0, hidden: 0 },
};

test('sweep 120 levels x 2 aspects: no pose clips a fort circle; furniture guarantee holds', () => {
  const batch = new CadetBatch(new THREE.Group(), 4);
  batch.reducedMotion = true;
  let poses = 0;
  let hidden = 0;
  for (const [aspect, w, d] of ASPECTS) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, w, d);
      for (const [a, b] of level.links) {
        const A = positions.get(a);
        const B = positions.get(b);
        const L = Math.hypot(B.x - A.x, B.z - A.z);
        const bucket = L >= 3.2 ? stats.longLinks : L < 2.6 ? stats.shortLinks : null;
        if (bucket) bucket.links++;
        let linkHidden = 0;
        let linkSamples = 0;
        for (let vi = 0; vi < ANIMAL_VARIANTS.length; vi++) {
          const st = stats.perVariant[vi];
          st.links++;
          const group = { from: a, to: b, owner: 'player', count: 1, progress: 0, variant: ANIMAL_VARIANTS[vi].id };
          const bands = batch.variants[vi].bands;
          for (let step = 0; step <= 10; step++) {
            group.progress = step / 10;
            batch.computePoses([group], positions, 0);
            st.samples++;
            linkSamples++;
            if (bucket) bucket.samples++;
            poses++;
            if (batch.poseCount === 0) {
              hidden++;
              linkHidden++;
              st.hidden++;
              if (bucket) bucket.hidden++;
              continue;
            }
            const pose = batch.poses[0];
            const s = pose.scale;
            if (s > 0.999) st.full++;
            if (step === 5 && s > 0.999) st.midFull++;
            if (bucket && s >= 0.5) bucket.ge05++;
            // Furniture guarantee: lowest possible vertex stays above all tops.
            const lowestVertex = pose.groundY + s * MIN_VERTEX_Y[vi];
            assert.ok(lowestVertex > FURNITURE_TOP_Y,
              `${aspect} L${level.id} ${a}->${b} ${ANIMAL_VARIANTS[vi].id} p=${group.progress}: vertex ${lowestVertex.toFixed(4)} <= furniture top`);
            assert.ok(lowestVertex > ROAD_TOP_Y, 'vertex clears the road top');
            // Band-level no-clip oracle, recomputed independently from the pose.
            for (let f = 0; f < batch.fortCount; f++) {
              const circles = batch.fortCirclesList[f];
              for (const circle of circles) {
                const dist = Math.hypot(pose.x - (batch.fortX[f] + circle.ox), pose.z - (batch.fortZ[f] + circle.oz));
                for (const band of bands) {
                  const lo = CADET_ORIGIN_Y + s * band.h0;
                  const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1;
                  if (lo > circle.y1 || circle.y0 > hi) continue;
                  const gap = dist - circle.r - s * band.r;
                  assert.ok(gap >= CLEARANCE_MARGIN - 1e-6,
                    `${aspect} L${level.id} ${a}->${b} ${ANIMAL_VARIANTS[vi].id} p=${group.progress}: fort ${f} gap ${gap.toFixed(4)}`);
                }
              }
            }
          }
        }
        if (linkHidden > 0) {
          if (L > stats.maxHiddenLinkLength) stats.maxHiddenLinkLength = L;
          if (linkHidden === linkSamples) {
            stats.fullyHiddenLinks.push(`${aspect} L${level.id} ${a}->${b} len=${L.toFixed(2)}`);
          }
        }
      }
    }
  }
  batch.dispose();
  stats.overall.poses = poses;
  stats.overall.hidden = hidden;
  assert.ok(poses > 100000, `sweep covered ${poses} poses`);
  console.log(`    sweep: ${poses} poses, ${hidden} hidden (${(100 * hidden / poses).toFixed(3)}%)`);
  console.log(`    longest link with any hidden sample: ${stats.maxHiddenLinkLength.toFixed(2)} (intermediate-fort pass-throughs)`);
  if (stats.fullyHiddenLinks.length > 0) {
    console.log(`    fully hidden links (fort habitats physically overlap — level-design conflicts for the levels owner):`);
    for (const item of stats.fullyHiddenLinks) console.log(`      ${item}`);
  }
});

test('sweep: readability budgets (full-scale share, hidden share, short links)', () => {
  // Thresholds carry headroom over the measured values (logged below) because
  // the levels owner edits level data concurrently; the no-clip assertions in
  // the other sweep tests are data-independent and always strict. These
  // budgets distinguish the trimming design from the old scale-to-zero fade
  // (which scored ~47% mid-link full-scale for the fox and hid/faded cadets
  // near every fort on every march).
  const overallHidden = stats.overall.hidden / stats.overall.poses;
  assert.ok(overallHidden <= 0.02, `overall hidden share ${overallHidden.toFixed(4)} <= 0.02 (visible solution, not scale-to-zero)`);
  console.log('    readability per variant (full-scale samples / mid-link full links / hidden):');
  ANIMAL_VARIANTS.forEach((variant, vi) => {
    const st = stats.perVariant[vi];
    const fullShare = st.full / st.samples;
    const midShare = st.midFull / st.links;
    const hiddenShare = st.hidden / st.samples;
    console.log(`    ${variant.id.padEnd(14)} full ${(100 * fullShare).toFixed(1)}%  midFull ${(100 * midShare).toFixed(1)}%  hidden ${(100 * hiddenShare).toFixed(2)}%`);
    assert.ok(fullShare >= 0.6, `${variant.id}: full-scale sample share ${fullShare.toFixed(3)} >= 0.60`);
    assert.ok(midShare >= 0.6, `${variant.id}: mid-link full-scale link share ${midShare.toFixed(3)} >= 0.60`);
    assert.ok(hiddenShare <= 0.02, `${variant.id}: hidden share ${hiddenShare.toFixed(4)} <= 0.02`);
  });
  const longHidden = stats.longLinks.hidden / stats.longLinks.samples;
  const longGe05 = stats.longLinks.ge05 / stats.longLinks.samples;
  const shortHidden = stats.shortLinks.samples > 0 ? stats.shortLinks.hidden / stats.shortLinks.samples : 0;
  const shortGe05 = stats.shortLinks.samples > 0 ? stats.shortLinks.ge05 / stats.shortLinks.samples : 1;
  console.log(`    links >= 3.2 (${stats.longLinks.links}): hidden ${(100 * longHidden).toFixed(2)}%  scale>=0.5 ${(100 * longGe05).toFixed(1)}%`);
  console.log(`    links < 2.6 (${stats.shortLinks.links}): hidden ${(100 * shortHidden).toFixed(2)}%  scale>=0.5 ${(100 * shortGe05).toFixed(1)}%`);
  assert.ok(longHidden <= 0.01, `long links hidden ${longHidden.toFixed(4)} <= 0.01`);
  assert.ok(longGe05 >= 0.9, `long links readable ${longGe05.toFixed(3)} >= 0.90`);
  // Short links: visible solution, not scale-to-zero (0 short links = ideal).
  if (stats.shortLinks.samples > 0) {
    assert.ok(shortHidden <= 0.15, `short links hidden ${shortHidden.toFixed(4)} <= 0.15`);
    assert.ok(shortGe05 >= 0.15, `short links readable ${shortGe05.toFixed(3)} >= 0.15`);
  }
});

test('sweep: rendered vertices (actual matrices) clear every fort circle on the worst links', () => {
  const batch = new CadetBatch(new THREE.Group(), 4);
  batch.reducedMotion = false; // include bob/rock in the rendered matrices
  const elapsed = 0.37; // fixed -> deterministic rock/bob phases
  let checkedPoses = 0;
  let checkedVertices = 0;
  for (const [aspect, w, d] of ASPECTS) {
    // Pick the worst links: 12 shortest + 12 closest third-fort approaches + every 37th.
    const ranked = [];
    for (const level of LEVELS) {
      const positions = positionsFor(level, w, d);
      for (const [a, b] of level.links) {
        const A = positions.get(a);
        const B = positions.get(b);
        const L = Math.hypot(B.x - A.x, B.z - A.z);
        const ux = (B.x - A.x) / L;
        const uz = (B.z - A.z) / L;
        let minThird = Infinity;
        for (const t of level.towers) {
          if (t.id === a || t.id === b) continue;
          const C = positions.get(t.id);
          const t2 = Math.max(0, Math.min(L, (C.x - A.x) * ux + (C.z - A.z) * uz));
          minThird = Math.min(minThird, Math.hypot(C.x - (A.x + ux * t2), C.z - (A.z + uz * t2)));
        }
        ranked.push({ level, positions, a, b, L, minThird });
      }
    }
    const byLength = [...ranked].sort((x, y) => x.L - y.L).slice(0, 12);
    const byThird = [...ranked].sort((x, y) => x.minThird - y.minThird).slice(0, 12);
    const strided = ranked.filter((_, i) => i % 37 === 0);
    const seen = new Set();
    const selected = [...byLength, ...byThird, ...strided].filter((item) => {
      const key = `${item.level.id}:${item.a}:${item.b}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    for (const { level, positions, a, b } of selected) {
      // Precompute vertex arrays once per variant.
      for (let vi = 0; vi < ANIMAL_VARIANTS.length; vi++) {
        const variant = batch.variants[vi];
        const geometries = [variant.body.geometry, variant.accent.geometry];
        const group = { from: a, to: b, owner: 'player', count: 1, progress: 0, variant: ANIMAL_VARIANTS[vi].id };
        for (let step = 0; step <= 10; step++) {
          group.progress = step / 10;
          batch.sync([group], positions, elapsed);
          if (batch.poseCount === 0) continue;
          const pose = batch.poses[0];
          checkedPoses++;
          const matrix = new THREE.Matrix4();
          variant.body.getMatrixAt(pose.slot, matrix);
          const vertex = new THREE.Vector3();
          let minWorldY = Infinity;
          for (const geometry of geometries) {
            const array = geometry.attributes.position.array;
            for (let i = 0; i < array.length; i += 9) { // every 3rd vertex
              vertex.set(array[i], array[i + 1], array[i + 2]).applyMatrix4(matrix);
              checkedVertices++;
              if (vertex.y < minWorldY) minWorldY = vertex.y;
              for (let f = 0; f < batch.fortCount; f++) {
                const dx0 = vertex.x - batch.fortX[f];
                const dz0 = vertex.z - batch.fortZ[f];
                if (dx0 * dx0 + dz0 * dz0 > 9) continue; // quick reject: > 3 units away
                for (const circle of batch.fortCirclesList[f]) {
                  if (vertex.y < circle.y0 - 1e-9 || vertex.y > circle.y1 + 1e-9) continue;
                  const dist = Math.hypot(vertex.x - (batch.fortX[f] + circle.ox), vertex.z - (batch.fortZ[f] + circle.oz));
                  assert.ok(dist >= circle.r + 0.02,
                    `${aspect} L${level.id} ${a}->${b} ${ANIMAL_VARIANTS[vi].id} p=${group.progress}: vertex clips fort ${f} (dist ${dist.toFixed(4)} < r ${circle.r.toFixed(4)})`);
                }
              }
            }
          }
          assert.ok(minWorldY > FURNITURE_TOP_Y - 1e-6,
            `${aspect} L${level.id} ${a}->${b}: rendered vertex y ${minWorldY.toFixed(4)} reaches furniture top ${FURNITURE_TOP_Y}`);
        }
      }
    }
  }
  batch.dispose();
  console.log(`    vertex sweep: ${checkedPoses} poses, ${checkedVertices} vertices checked`);
  assert.ok(checkedPoses > 500, `vertex sweep covered ${checkedPoses} poses`);
});

test('sweep: roads and overlays split around third forts on every real link', () => {
  const path = new PathBatch(new THREE.Group(), 64);
  for (const [aspect, w, d] of ASPECTS) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, w, d);
      const links = level.links.map(([a, b]) => ({ a, b }));
      const streams = level.links.map(([a, b]) => ({ from: a, to: b, owner: 'player', timer: 0 }));
      path.sync(links, streams, positions);
      assert.ok(path.base.count <= path.maxLinks, `${aspect} L${level.id}: road capacity`);
      assert.ok(path.active.count <= path.maxLinks * 2, `${aspect} L${level.id}: overlay capacity`);
      assert.ok(path.arrows.count <= path.maxLinks * 2, `${aspect} L${level.id}: arrow capacity`);

      for (const [a, b] of level.links) {
        const A = positions.get(a);
        const B = positions.get(b);
        const L = Math.hypot(B.x - A.x, B.z - A.z);
        const ux = (B.x - A.x) / L;
        const uz = (B.z - A.z) / L;
        // Road segments via the batch's own splitter.
        const segs = path.linkSegments(A, B, a, b, ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE);
        assert.ok(segs >= 1, `${aspect} L${level.id} ${a}->${b}: at least one road segment`);
        const trim = Math.min(ROAD_ENDPOINT_TUCK, 0.48 * L);
        for (let s = 0; s < segs; s++) {
          const d0 = path.segOut[s * 2];
          const d1 = path.segOut[s * 2 + 1];
          assert.ok(d0 >= trim - 1e-6 && d1 <= L - trim + 1e-6, 'segment inside the trimmed range');
          assert.ok(d1 - d0 > 0.019, 'segment above minimum length');
          for (const t of [d0, (d0 + d1) / 2, d1]) {
            const px = A.x + ux * t;
            const pz = A.z + uz * t;
            for (const tower of level.towers) {
              if (tower.id === a || tower.id === b) continue;
              const C = positions.get(tower.id);
              const dist = Math.hypot(px - C.x, pz - C.z);
              assert.ok(dist >= ROAD_THIRD_ZONE - 1e-6,
                `${aspect} L${level.id} ${a}->${b}: road point at ${t.toFixed(2)} within ${dist.toFixed(3)} of third fort ${tower.id}`);
            }
          }
        }
        // Overlay segments with their own inset/zone.
        const osegs = path.linkSegments(A, B, a, b, OVERLAY_ENDPOINT_INSET, OVERLAY_THIRD_ZONE);
        const otrim = Math.min(OVERLAY_ENDPOINT_INSET, 0.48 * L);
        for (let s = 0; s < osegs; s++) {
          const d0 = path.segOut[s * 2];
          const d1 = path.segOut[s * 2 + 1];
          assert.ok(d0 >= otrim - 1e-6 && d1 <= L - otrim + 1e-6, 'overlay segment inside its trimmed range');
          for (const t of [d0, (d0 + d1) / 2, d1]) {
            const px = A.x + ux * t;
            const pz = A.z + uz * t;
            for (const tower of level.towers) {
              if (tower.id === a || tower.id === b) continue;
              const C = positions.get(tower.id);
              const dist = Math.hypot(px - C.x, pz - C.z);
              assert.ok(dist >= OVERLAY_THIRD_ZONE - 1e-6,
                `${aspect} L${level.id} ${a}->${b}: overlay point within ${dist.toFixed(3)} of third fort ${tower.id}`);
            }
          }
        }
      }

      // Drawn arrows keep the fort zone and the furniture ceiling.
      const chevronBox = path.arrows.geometry.boundingBox
        ?? (path.arrows.geometry.computeBoundingBox(), path.arrows.geometry.boundingBox);
      const matrix = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      for (let i = 0; i < path.arrows.count; i++) {
        path.arrows.getMatrixAt(i, matrix);
        matrix.decompose(pos, quat, scl);
        assert.ok(pos.y + chevronBox.max.y * scl.y <= FURNITURE_TOP_Y + 1e-6,
          `${aspect} L${level.id}: arrow top above furniture ceiling`);
        if (scl.x <= 0.01) continue;
        for (let f = 0; f < path.fortCount; f++) {
          const dist = Math.hypot(pos.x - path.fortX[f], pos.z - path.fortZ[f]);
          assert.ok(dist >= ARROW_ZONE_INNER - 1e-6,
            `${aspect} L${level.id}: drawn arrow within ${dist.toFixed(3)} of a fort`);
        }
      }
    }
  }
  path.dispose();
});

test('sweep: LIVE production envelope (swept default) + explicit 1.5x A/B keep the no-clip guarantee', () => {
  // Canonical sweep core: tools/cadet-clearance-sweep.mjs (single implementation
  // shared with the CLI that writes docs/reference/cadet-clearance-metrics.json).
  // It constructs the REAL ArticulatedCadetBatch per config and reads the bands
  // back from the clearance registry (cadetBandOverride), so this tests what
  // production actually registers — not a re-derivation here:
  //   - 'swept'    = live default (vertex-swept bands from animal-envelope-data.js)
  //   - 'scale-1.5' = explicit A/B comparison (options.envelope='scale').
  // Coordination with the animation agent runs only through these registry/data
  // interfaces; no animal-motion/rig file is modified here.
  const report = runClearanceSweep();
  const byConfig = Object.fromEntries(report.results.map((r) => [r.config, r]));

  // Canonical dataset + sample documentation (must match the metrics JSON).
  console.log(`    canonical dataset ${report.dataset.dataHash.slice(0, 12)}…  levels ${report.dataset.levelCount}  links ${report.dataset.linkCount}`);
  console.log(`    config: ${JSON.stringify(report.config.aspects)} x ${report.config.progressSteps} progress steps x ${ANIMAL_VARIANTS.length} variants, owner '${report.config.owner}'`);

  assert.deepEqual(Object.keys(byConfig).sort(), ['scale-1.5', 'swept'], 'both envelope configs swept');

  // Live default pin: the swept config must register exactly the generated
  // vertex-swept bands (data interface), read back from the registry.
  assert.ok(byConfig.swept.registeredBandsMatchEnvelopeData,
    'live default registers the vertex-swept bands from animal-envelope-data.js');

  for (const result of report.results) {
    const label = result.config;
    const m = result.metrics;
    console.log(
      `    ${label}: ${result.samples.poses} poses (landscape ${result.samples.perAspect.landscape.poses}, ` +
      `portrait ${result.samples.perAspect.portrait.poses}), hidden ${m.hiddenPct}%, scale>=0.5 ${m.ge05Pct}%, ` +
      `full ${m.fullPct}%, short>=0.5 ${m.shortGe05Pct}% (${result.samples.shortLinks} links), ` +
      `long>=0.5 ${m.longGe05Pct}% (${result.samples.longLinks} links), violations ${result.violations.count}`,
    );
    // ALL no-clip assertions preserved: zero oracle violations (band-level
    // clearance vs every fort circle) and zero foot-lift/furniture violations.
    assert.equal(result.violations.count, 0,
      `${label}: no-clip/foot-lift violations: ${result.violations.samples.join(' | ')}`);
    // Readability budgets with headroom over the measured values (levels are
    // edited concurrently; the canonical metrics JSON pins the exact numbers).
    // Still far from the old scale-to-zero design (cadets faded near every fort).
    assert.ok(m.hiddenPct <= 3, `${label}: hidden ${m.hiddenPct}% <= 3% (visible solution, not scale-to-zero)`);
    assert.ok(m.ge05Pct >= 70, `${label}: scale>=0.5 ${m.ge05Pct}% >= 70%`);
    assert.ok(m.longGe05Pct >= 90, `${label}: long links readable ${m.longGe05Pct}% >= 90%`);
    assert.ok(m.shortHiddenPct <= 15, `${label}: short links hidden ${m.shortHiddenPct}% <= 15%`);
    assert.ok(m.shortGe05Pct >= 15, `${label}: short links readable ${m.shortGe05Pct}% >= 15%`);
  }

  // A/B expectation (documentation, not a hard guarantee): the vertex-swept
  // live default is at least as readable as the blind 1.5x registration on the
  // canonical dataset (measured: 98% vs 96.8% >=0.5; short links 46.7% vs 33.3%).
  assert.ok(byConfig.swept.metrics.ge05Pct >= byConfig['scale-1.5'].metrics.ge05Pct - 2,
    'swept default is not meaningfully less readable than the 1.5x A/B');
});
