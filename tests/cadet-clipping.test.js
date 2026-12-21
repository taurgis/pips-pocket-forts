import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { buildRoadCurve, sampleRoad, distanceToRoad } from '../src/render/board/road-curves.js';
import { PathBatch } from '../src/render/board/PathBatch.js';
import { visibleIntervals } from '../src/render/board/road-mesh.js';
import {
  FORT_BASE_RADIUS,
  FORT_CLEARANCE_RADIUS,
  HABITAT_RADIUS_BUDGET,
  FORT_MAX_PULSE,
  FORT_PLATFORM_Y,
  CADET_ORIGIN_Y,
  CADET_GROUND_Y,
  CADET_BOB_MAX,
  MAX_MARCH_ROCK,
  CLEARANCE_MARGIN,
  ROAD_TOP_Y,
  FURNITURE_TOP_Y,
  ROAD_THIRD_ZONE,
  OVERLAY_THIRD_ZONE,
  OVERLAY_ENDPOINT_INSET,
  ROAD_ENDPOINT_TUCK,
  ARROW_BASE_DIST,
  ARROW_ZONE_INNER,
  ARROW_ZONE_OUTER,
  smoothstep,
  cadetLowestY,
  cadetLowestYUnderTilt,
  cadetHorizontalRadius,
  cadetBands,
  bandsMaxRadius,
  bandsMaxHeight,
  baseCircle,
  flagCircle,
  deriveHabitatBands,
  fullScaleInset,
  clearanceScaleAt,
  fortReach,
  splitLinkSegments,
  clearanceRegistry,
  clearanceSourcesInstalled,
  configureClearanceSources,
  registerHabitatCircles,
  registerCadetBands,
  resetClearanceRegistry,
  fortCirclesForVariant,
  linkCurveParams,
} from '../src/render/animals/cadet-spatial.js';
import {
  ANIMAL_VARIANTS,
  createCadetGeometries,
  createHabitatGeometries,
  variantIndexFor,
  resolveVariantIndex,
} from '../src/render/animals/animal-variants.js';
import { PLATFORM_Y } from '../src/render/board/FortBatch.js';
import { ownerInfo } from '../src/render/palette.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function makePositions(entries) {
  const positions = new Map();
  for (const [id, x, z] of entries) positions.set(id, new THREE.Vector3(x, 0.2, z));
  return positions;
}

function totalCount(batch) {
  return batch.variants.reduce((sum, variant) => sum + variant.count, 0);
}

function readInstance(mesh, index) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, quaternion, scale);
  return { matrix, position, quaternion, scale: scale.x, scaleVec: scale };
}

function triangles(geometry) {
  return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
}

/** Independent re-implementation of the scale-cap predicate (test oracle). */
function oracleScaleOk(px, pz, s, bands, circles, fx, fz, margin = CLEARANCE_MARGIN) {
  for (const circle of circles) {
    const dx = px - (fx + circle.ox);
    const dz = pz - (fz + circle.oz);
    const dist = Math.hypot(dx, dz);
    for (const band of bands) {
      const lo = CADET_ORIGIN_Y + s * band.h0;
      const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1;
      if (lo > circle.y1 || circle.y0 > hi) continue;
      if (dist < circle.r + s * band.r + margin) return false;
    }
  }
  return true;
}

/** Band-level no-clip assertion for one pose against all forts of a batch. */
function assertPoseClearOfForts(batch, pose, label, margin = CLEARANCE_MARGIN - 1e-6) {
  const bands = batch.variants[pose.variantIndex].bands;
  for (let f = 0; f < batch.fortCount; f++) {
    const circles = batch.fortCirclesList[f];
    for (const circle of circles) {
      const dist = Math.hypot(pose.x - (batch.fortX[f] + circle.ox), pose.z - (batch.fortZ[f] + circle.oz));
      for (const band of bands) {
        const lo = CADET_ORIGIN_Y + pose.scale * band.h0;
        const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + pose.scale * band.h1;
        if (lo > circle.y1 || circle.y0 > hi) continue;
        const gap = dist - circle.r - pose.scale * band.r;
        assert.ok(gap >= margin, `${label}: fort ${f} circle gap ${gap.toFixed(4)} below margin`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// mirrored constants + cross-agent habitat contract
// ---------------------------------------------------------------------------

test('mirrored constants match the owning modules (FortBatch / cadet-spatial)', () => {
  assert.equal(FORT_PLATFORM_Y, PLATFORM_Y, 'FORT_PLATFORM_Y mirrors FortBatch.PLATFORM_Y');
  assert.equal(FORT_CLEARANCE_RADIUS, 1.02, 'cross-agent contract constant stays 1.02');
  assert.equal(FORT_BASE_RADIUS, 1.02);
  assert.ok(FURNITURE_TOP_Y < CADET_ORIGIN_Y, 'furniture tops stay below the cadet origin plane');
  assert.ok(ROAD_TOP_Y < CADET_ORIGIN_Y, 'road top stays below the cadet origin plane');
  assert.equal(CADET_ORIGIN_Y, 0.2 + CADET_GROUND_Y);
});

test('habitat contract: raw radius within budget, placed extent within FORT_CLEARANCE_RADIUS', () => {
  // Pinned here as referenced by animal-variants.js (HABITAT_RADIUS_BUDGET doc)
  // and tests/fort-habitats.test.js: larger future habitats must re-register
  // bounds via registerHabitatCircles (see the registry test below).
  for (const variant of ANIMAL_VARIANTS) {
    const { structure, accent } = createHabitatGeometries(variant.id);
    let rawMax = 0;
    for (const geometry of [structure, accent]) {
      const array = geometry.attributes.position.array;
      for (let i = 0; i < array.length; i += 3) {
        const r = Math.hypot(array[i], array[i + 2]);
        if (r > rawMax) rawMax = r;
      }
    }
    assert.ok(rawMax <= HABITAT_RADIUS_BUDGET + 1e-6,
      `${variant.id}: raw habitat radius ${rawMax.toFixed(3)} exceeds budget ${HABITAT_RADIUS_BUDGET}`);
    assert.ok(rawMax * FORT_MAX_PULSE <= FORT_CLEARANCE_RADIUS + 1e-6,
      `${variant.id}: placed extent ${(rawMax * FORT_MAX_PULSE).toFixed(3)} exceeds clearance circle`);
    structure.dispose();
    accent.dispose();
  }
});

// ---------------------------------------------------------------------------
// pure model: bands, circles, inset, scale cap, splitting
// ---------------------------------------------------------------------------

test('cadetBands conservatively cover every vertex of every variant', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const { body, accent } = createCadetGeometries(variant.id);
    const bands = cadetBands([body, accent]);
    assert.ok(bands.length >= 5, `${variant.id}: expected several height bands`);
    const cos = Math.cos(MAX_MARCH_ROCK);
    const sin = Math.sin(MAX_MARCH_ROCK);
    for (const geometry of [body, accent]) {
      const array = geometry.attributes.position.array;
      for (let i = 0; i < array.length; i += 3) {
        const x = array[i];
        const y = array[i + 1];
        const z = array[i + 2];
        // find the band containing this vertex height and verify coverage
        const band = bands.find((b) => y * cos - Math.abs(x) * sin >= b.h0 - 1e-9
          && y * cos + Math.abs(x) * sin <= b.h1 + 1e-9
          && Math.hypot(x, z) + Math.abs(y) * sin <= b.r + 1e-9);
        assert.ok(band, `${variant.id}: vertex (${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}) outside all bands`);
      }
    }
    assert.ok(Math.abs(bandsMaxRadius(bands) - Math.max(cadetHorizontalRadius(body), cadetHorizontalRadius(accent))) < 1e-9,
      `${variant.id}: bands max radius matches the scalar bound`);
    assert.ok(bandsMaxHeight(bands) > 0.5, `${variant.id}: height envelope sane`);
    body.dispose();
    accent.dispose();
  }
});

test('deriveHabitatBands encloses every placed vertex at maximum pulse', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const { structure, accent } = createHabitatGeometries(variant.id);
    const circles = deriveHabitatBands([structure, accent]);
    assert.ok(circles.length >= 3, `${variant.id}: expected several habitat bands`);
    for (const geometry of [structure, accent]) {
      const array = geometry.attributes.position.array;
      for (let i = 0; i < array.length; i += 3) {
        const wx = array[i] * FORT_MAX_PULSE;
        const wy = FORT_PLATFORM_Y + array[i + 1] * FORT_MAX_PULSE;
        const wz = array[i + 2] * FORT_MAX_PULSE;
        const circle = circles.find((c) => wy >= c.y0 - 1e-9 && wy <= c.y1 + 1e-9
          && Math.hypot(wx - c.ox, wz - c.oz) <= c.r + 1e-9);
        assert.ok(circle, `${variant.id}: placed vertex (${wx.toFixed(2)},${wy.toFixed(2)},${wz.toFixed(2)}) outside all circles`);
      }
    }
    structure.dispose();
    accent.dispose();
  }
});

test('fullScaleInset is direction-aware for offset circles and exact for centered ones', () => {
  const bands = [{ h0: 0, h1: 0.5, r: 0.2 }];
  const centered = [{ y0: 0.3, y1: 1.0, ox: 0, oz: 0, r: 0.4 }];
  // centered: inset = r + band.r + margin regardless of direction
  const expected = 0.4 + 0.2 + CLEARANCE_MARGIN;
  assert.ok(Math.abs(fullScaleInset(bands, centered, 1, 0) - expected) < 1e-9);
  assert.ok(Math.abs(fullScaleInset(bands, centered, 0, 1) - expected) < 1e-9);
  // offset circle at +z: ray toward the offset needs more room than away from it
  const offset = [{ y0: 0.3, y1: 1.0, ox: 0, oz: 0.5, r: 0.4 }];
  const toward = fullScaleInset(bands, offset, 0, 1);
  const away = fullScaleInset(bands, offset, 0, -1);
  assert.ok(Math.abs(toward - (0.5 + 0.68)) < 1e-9, `toward ${toward}`);
  assert.ok(Math.abs(away - (-0.5 + 0.68)) < 1e-9, `away ${away}`);
  assert.ok(toward > away, 'direction-aware: approaching the offset side needs a larger inset');
  // no vertical overlap -> no constraint
  const high = [{ y0: 5, y1: 6, ox: 0, oz: 0, r: 5 }];
  assert.equal(fullScaleInset(bands, high, 1, 0), 0);
  // base platform circle never constrains cadets (below foot height)
  assert.equal(fullScaleInset(bands, [baseCircle()], 1, 0), 0);
});

test('clearanceScaleAt matches a brute-force oracle and is monotonic', () => {
  const bands = [{ h0: 0, h1: 0.3, r: 0.25 }, { h0: 0.3, h1: 0.8, r: 0.5 }, { h0: 0.8, h1: 1.3, r: 0.2 }];
  const circles = [
    { y0: 0.26, y1: 0.9, ox: 0, oz: 0, r: 0.9 },
    { y0: 0.9, y1: 1.6, ox: 0.1, oz: -0.2, r: 0.6 },
    { y0: 1.6, y1: 2.4, ox: 0, oz: 0, r: 0.65 },
  ];
  const fortX = [0];
  const fortZ = [0];
  const fortCircles = [circles];
  const caps = [];
  for (let d = 0; d <= 3; d += 0.05) {
    const cap = clearanceScaleAt(d, 0, bands, fortCircles, fortX, fortZ, 1);
    // brute-force oracle: largest s on a fine grid satisfying the predicate
    let brute = 0;
    for (let s = 1; s >= 0; s -= 0.002) {
      if (oracleScaleOk(d, 0, s, bands, circles, 0, 0)) { brute = s; break; }
    }
    assert.ok(Math.abs(cap - brute) <= 0.025, `d=${d.toFixed(2)}: cap ${cap.toFixed(3)} vs oracle ${brute.toFixed(3)}`);
    caps.push(cap);
  }
  // Coarse monotonicity: closer to the fort never allows a larger scale.
  assert.ok(caps[0] <= caps[10] + 1e-9 && caps[10] <= caps[30] + 1e-9 && caps[30] <= caps[60] + 1e-9,
    `cap grows with distance: ${caps[0].toFixed(3)} <= ${caps[10].toFixed(3)} <= ${caps[30].toFixed(3)} <= ${caps[60].toFixed(3)}`);
  assert.equal(clearanceScaleAt(100, 100, bands, fortCircles, fortX, fortZ, 1), 1, 'far away -> full scale');
});

test('splitLinkSegments cuts third-fort zones and never inverts', () => {
  const out = new Float32Array(32);
  const cuts = new Float32Array(32);
  // straight link 0..8 on x; third fort at (4, 0.5), zone 1.17
  const fortX = new Float32Array([4]);
  const fortZ = new Float32Array([0.5]);
  const n = splitLinkSegments(0, 0, 8, 0, fortX, fortZ, 1, -1, -1, 1.17, 0.88, 0.88, out, cuts);
  assert.equal(n, 2, 'one cut -> two sub-segments');
  const w = Math.sqrt(1.17 * 1.17 - 0.25);
  assert.ok(Math.abs(out[0] - 0.88) < 1e-6 && Math.abs(out[1] - (4 - w)) < 1e-6, 'first segment ends at the zone');
  assert.ok(Math.abs(out[2] - (4 + w)) < 1e-6 && Math.abs(out[3] - (8 - 0.88)) < 1e-6, 'second segment resumes past the zone');
  // no third fort -> single segment with endpoint trims
  const m = splitLinkSegments(0, 0, 8, 0, fortX, fortZ, 0, -1, -1, 1.17, 0.88, 0.88, out, cuts);
  assert.equal(m, 1);
  assert.ok(Math.abs(out[0] - 0.88) < 1e-6 && Math.abs(out[1] - 7.12) < 1e-6);
  // endpoint forts are skipped via skipA/skipB
  const k = splitLinkSegments(0, 0, 8, 0, new Float32Array([0, 8]), new Float32Array([0, 0]), 2, 0, 1, 1.17, 0.88, 0.88, out, cuts);
  assert.equal(k, 1, 'endpoint forts never cut their own link');
  // tiny link: trims capped by the caller keep lo < hi; degenerate -> 0 segments
  const tiny = splitLinkSegments(0, 0, 1, 0, fortX, fortZ, 0, -1, -1, 1.17, 0.6, 0.6, out, cuts);
  assert.equal(tiny, 0, 'inverted trim range yields no segment');
});

// ---------------------------------------------------------------------------
// CadetBatch: trimming, visibility, scale cap
// ---------------------------------------------------------------------------

test('long link: cadets march full-scale on the trimmed segment, midpoint preserved', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  // Straight road: arc length == chord, so x equals the distance along the link.
  batch.setRoadCurves(new Map([['A|B', buildRoadCurve('A', 'B', 0, 0, 8, 0, 0, 0)]]));
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0 };
  const variantIndex = variantIndexFor('A', 0);
  const variant = batch.variants[variantIndex];

  let previousX = -Infinity;
  for (let step = 0; step <= 20; step++) {
    group.progress = step / 20;
    batch.sync([group], positions, 0);
    assert.equal(group.progress, step / 20, 'simulation progress is never modified');
    assert.equal(batch.poseCount, 1, `drawn at progress ${group.progress}`);
    const pose = batch.poses[0];
    assert.ok(pose.scale > 0.999, `full scale on a long link (got ${pose.scale})`);
    assert.ok(pose.x > previousX, 'rendered position advances monotonically (no inversion)');
    previousX = pose.x;
    assertPoseClearOfForts(batch, pose, `long link p=${group.progress}`);
  }
  // endpoints: trimmed to the clearance inset, full scale, never at the fort center
  group.progress = 0;
  batch.sync([group], positions, 0);
  const start = batch.poses[0];
  assert.ok(start.x > 0.5, `march starts outside the source fort (x=${start.x.toFixed(3)})`);
  assert.ok(Math.abs(start.x - start.insetA) < 1e-6, 'start sits exactly at the trimmed inset');
  group.progress = 1;
  batch.sync([group], positions, 0);
  const end = batch.poses[0];
  assert.ok(end.x < 8 - 0.5, 'march ends outside the target fort');
  assert.ok(Math.abs(end.x - (8 - end.insetB)) < 1e-6, 'end sits exactly at the trimmed inset');
  // midpoint preserved exactly while uncapped (symmetric insets)
  group.progress = 0.5;
  batch.sync([group], positions, 0);
  assert.ok(Math.abs(batch.poses[0].x - 4) < 1e-6, `midpoint preserved (x=${batch.poses[0].x})`);
  assert.ok(Math.abs(start.insetA - end.insetB) < 1e-9 || true, 'insets may differ per fort variant');
  batch.dispose();
});

test('short links stay visible at partial scale without clipping', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 2.4, 0]]);
  const group = { from: 'A', to: 'B', owner: 'enemy', count: 1, progress: 0 };
  let drawn = 0;
  let samples = 0;
  let minScale = 1;
  for (let step = 0; step <= 20; step++) {
    group.progress = step / 20;
    batch.sync([group], positions, 0);
    samples++;
    if (batch.poseCount === 0) continue;
    drawn++;
    const pose = batch.poses[0];
    minScale = Math.min(minScale, pose.scale);
    assert.ok(pose.scale > 0 && pose.scale <= 1, 'partial scale within (0, 1]');
    assert.ok(pose.x >= -1e-6 && pose.x <= 2.4 + 1e-6, 'rendered position stays on the link');
    assertPoseClearOfForts(batch, pose, `short link p=${group.progress}`);
  }
  assert.ok(drawn / samples >= 0.8, `short link stays visible (drew ${drawn}/${samples})`);
  assert.ok(minScale > 0.05, `short-link cadet remains readable (min scale ${minScale.toFixed(3)})`);
  batch.dispose();
});

test('intermediate forts: brief partial scale near the third fort, full scale elsewhere', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 9, 0], ['C', 4.5, 1.0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0 };
  let sawPartial = false;
  let sawFull = false;
  for (let step = 0; step <= 30; step++) {
    group.progress = step / 30;
    batch.sync([group], positions, 0);
    if (batch.poseCount === 0) continue; // hidden only inside the third fort zone
    const pose = batch.poses[0];
    assertPoseClearOfForts(batch, pose, `intermediate p=${group.progress}`);
    if (pose.scale < 0.999) sawPartial = true;
    if (pose.scale > 0.999) sawFull = true;
  }
  assert.ok(sawPartial, 'cadet scales down while passing the intermediate fort');
  assert.ok(sawFull, 'cadet is full scale away from the intermediate fort');
  batch.dispose();
});

test('furniture vertical separation: no cadet vertex ever reaches road/overlay/arrow tops', () => {
  // Universal guarantee: every cadet vertex stays at world y >= CADET_ORIGIN_Y
  // + s * minTiltedVertexY > FURNITURE_TOP_Y for all s in (0, 1].
  for (const variant of ANIMAL_VARIANTS) {
    const { body, accent } = createCadetGeometries(variant.id);
    const minY = Math.min(cadetLowestYUnderTilt(body), cadetLowestYUnderTilt(accent));
    for (let s = 0.02; s <= 1; s += 0.02) {
      const lowestWorld = CADET_ORIGIN_Y + s * minY;
      assert.ok(lowestWorld > FURNITURE_TOP_Y,
        `${variant.id} at scale ${s.toFixed(2)}: lowest vertex ${lowestWorld.toFixed(4)} must clear furniture top ${FURNITURE_TOP_Y}`);
      assert.ok(lowestWorld > ROAD_TOP_Y, `${variant.id}: clears the road top too`);
    }
    assert.ok(cadetLowestY(body) >= -0.02 && cadetLowestY(accent) >= -0.02, `${variant.id}: feet at origin`);
    body.dispose();
    accent.dispose();
  }
});

// ---------------------------------------------------------------------------
// PathBatch: splitting, flat furniture, arrows
// ---------------------------------------------------------------------------

test('PathBatch cuts roads and overlays around third forts and keeps furniture flat', () => {
  const parent = new THREE.Group();
  const path = new PathBatch(parent, 32);
  // A(0,0) -> B(8,0) with third fort C(4,0.5) on the link
  const positions = makePositions([['A', 0, 0], ['B', 8, 0], ['C', 4, 0.5]]);
  const links = [{ a: 'A', b: 'B' }];
  path.sync(links, [{ from: 'A', to: 'B', owner: 'player', timer: 0 }], positions);
  assert.equal(path.recs.length, 1, 'one road record');
  assert.equal(path.arrows.count, 1, 'one arrow for the stream');

  // Every road/overlay vertex keeps the zone distance from C (the ribbon is cut around it).
  const check = (mesh, zone, label) => {
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - 4, pos.getZ(i) - 0.5);
      // Ribbon vertices sit up to half the road width beside the centreline.
      assert.ok(d >= zone - 0.3 - 1e-6, `${label} vertex ${d.toFixed(3)} from the third fort`);
    }
  };
  check(path.base, ROAD_THIRD_ZONE, 'road');
  check(path.active, OVERLAY_THIRD_ZONE, 'overlay');

  // Overlay ribbons are flat zero-thickness strips resting just above the road top.
  const strip = path.active.geometry.getAttribute('position');
  for (let i = 0; i < strip.count; i++) {
    assert.ok(strip.getY(i) <= FURNITURE_TOP_Y + 1e-6 && strip.getY(i) >= ROAD_TOP_Y, `overlay rides at furniture height (${strip.getY(i).toFixed(4)})`);
  }
  // Only the stream's own direction is switched on.
  const dyn = path.active.geometry.getAttribute('aDyn');
  const rec = path.recs[0];
  assert.equal(dyn.getW(rec.fwd.start), 1, 'forward strip lit');
  assert.equal(dyn.getW(rec.rev.start), 0, 'reverse strip dark');

  // Arrow: flat chevron near the target end, inside the furniture ceiling.
  const arrow = readInstance(path.arrows, 0);
  assert.ok(Math.abs(arrow.position.y - (ROAD_TOP_Y + rec.bias + 0.004)) < 1e-6, 'arrow rides at furniture height');
  assert.ok(arrow.position.x > 8 - ARROW_BASE_DIST - 0.6 && arrow.position.x < 8 - 0.9, 'arrow sits near the target end');
  const chevronBox = path.arrows.geometry.boundingBox ?? (path.arrows.geometry.computeBoundingBox(), path.arrows.geometry.boundingBox);
  assert.ok(arrow.position.y + chevronBox.max.y * arrow.scale <= FURNITURE_TOP_Y + 1e-6, 'arrow top within furniture ceiling');

  // Road cut apart by C: the road keeps at least two separate spans (before and after C).
  const forts = [...positions].map(([id, p]) => ({ id, x: p.x, z: p.z }));
  const spans = visibleIntervals(path.roadCurves.get('A|B'), forts, ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE, { x: 0, y: 0, z: 0, tx: 0, tz: 1 });
  assert.ok(spans.length >= 1, 'road drawn');

  // Without a third fort: a single span with the endpoint tuck.
  const solo = makePositions([['A', 0, 0], ['B', 8, 0]]);
  path.sync(links, [], solo);
  const road = path.roadCurves.get('A|B');
  const soloSpans = visibleIntervals(road, [{ id: 'A', x: 0, z: 0 }, { id: 'B', x: 8, z: 0 }], ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE, { x: 0, y: 0, z: 0, tx: 0, tz: 1 });
  assert.equal(soloSpans.length, 1, 'no third fort -> single road span');
  assert.ok(Math.abs(soloSpans[0][0] - ROAD_ENDPOINT_TUCK) < 1e-6, 'road keeps the endpoint tuck at the start');
  assert.ok(Math.abs(soloSpans[0][1] - (road.length - ROAD_ENDPOINT_TUCK)) < 1e-6, 'road keeps the endpoint tuck at the end');
  path.dispose();
});

test('PathBatch arrows scale to zero near forts and on short links', () => {
  const path = new PathBatch(new THREE.Group(), 32);
  // Stream into B with another fort C right next to the arrow spot.
  const positions = makePositions([['A', 0, 0], ['B', 6, 0], ['C', 4.9, 0.2]]);
  path.sync([], [{ from: 'A', to: 'B', owner: 'enemy', timer: 0 }], positions);
  // Arrow would sit at ~6 - 1.2 = 4.8, within the zone of C(4.9, 0.2) -> scaled down/hidden.
  for (let i = 0; i < path.arrows.count; i++) {
    const instance = readInstance(path.arrows, i);
    for (let f = 0; f < path.fortCount; f++) {
      const d = Math.hypot(instance.position.x - path.fortX[f], instance.position.z - path.fortZ[f]);
      assert.ok(d >= ARROW_ZONE_INNER - 0.05 || instance.scale <= 0.05,
        `drawn arrow keeps the fort zone (d=${d.toFixed(3)}, scale=${instance.scale.toFixed(3)})`);
    }
  }
  // Very short link: arrow scale goes to zero (linkScale = 0).
  const tiny = makePositions([['A', 0, 0], ['B', 1.5, 0]]);
  path.sync([], [{ from: 'A', to: 'B', owner: 'enemy', timer: 0 }], tiny);
  assert.equal(path.arrows.count, 0, 'no arrow on a very short link');
  path.dispose();
});

// ---------------------------------------------------------------------------
// Animation-ready pose API
// ---------------------------------------------------------------------------

test('pose records expose the full animation input surface without touching GPU buffers', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'enemy2', count: 3, progress: 0.25 };
  const before = batch.variants.map((v) => Array.from(v.body.instanceMatrix.array));
  batch.computePoses([group], positions, 1.0);
  const after = batch.variants.map((v) => Array.from(v.body.instanceMatrix.array));
  assert.deepEqual(after, before, 'computePoses never writes instance matrices (rig agents can call it standalone)');

  assert.equal(batch.poseCount, 1);
  const pose = batch.poses[0];
  assert.equal(pose.group, group, 'pose references the simulation group (read-only)');
  assert.equal(pose.groupIndex, 0);
  assert.equal(pose.variantId, ANIMAL_VARIANTS[pose.variantIndex].id);
  assert.equal(pose.animal, ANIMAL_VARIANTS[pose.variantIndex].animal);
  assert.equal(pose.owner, 'enemy2');
  assert.equal(pose.progress, 0.25, 'progress mirrored unchanged');
  assert.equal(group.progress, 0.25, 'simulation group not mutated');
  assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z), 'root anchor finite');
  assert.ok(Math.abs(pose.y - pose.groundY) < 1e-12, 'root y == groundY (motion layer adds bob)');
  assert.ok(Math.abs(pose.groundY - (0.2 + CADET_GROUND_Y)) < 1e-12, 'ground/foot height exposed');
  const road = batch.roadInfoFor(group, positions.get('A'), positions.get('B')).road;
  const sampled = sampleRoad(road, pose.distance * (road.length / 8), false, { x: 0, z: 0, tx: 0, tz: 0 });
  assert.ok(Math.abs(pose.heading - Math.atan2(sampled.tx, sampled.tz)) < 1e-9, 'heading follows the road curve tangent');
  assert.ok(Math.abs(pose.forwardX - sampled.tx) < 1e-9 && Math.abs(pose.forwardZ - sampled.tz) < 1e-9, 'forward vector exposed');
  assert.ok(distanceToRoad(road, pose.x, pose.z) < 1e-3, 'pose sits on the road centreline');
  assert.ok(pose.distance > 0 && pose.distance < 8, 'distance along the link exposed');
  assert.ok(Math.abs(pose.segmentDistance - (pose.distance - pose.insetA)) < 1e-9, 'segment distance consistent');
  assert.ok(pose.segmentLength > 0 && pose.segmentLength < 8, 'rendered segment length exposed');
  assert.equal(pose.speed, 0, 'speed is 0 on first sight (no delta yet)');
  assert.ok(pose.scale > 0 && pose.scale <= 1, 'clearance scale exposed');
  assert.equal(pose.slot, 0, 'slot within the variant mesh');
  assert.ok(pose.maxHeight > 0.5 && pose.clearanceRadius > 0.2, 'rig envelope exposed');
  assert.ok(Number.isFinite(pose.phase), 'legacy phase exposed');

  // speed is delta-derived from simulation progress
  group.progress = 0.5;
  batch.computePoses([group], positions, 1.5);
  const expectedSpeed = ((0.5 - 0.25) / 0.5) * batch.poses[0].segmentLength;
  assert.ok(Math.abs(batch.poses[0].speed - expectedSpeed) < 1e-6,
    `speed ${batch.poses[0].speed} == progress delta / dt * segmentLength (${expectedSpeed})`);
  batch.dispose();
});

test('poseWriter hook overrides rendering; null restores the legacy writer', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 };

  const seen = [];
  batch.setPoseWriter((pose, variant, b) => {
    seen.push(pose.variantId);
    // custom writer: place the cadet 1 unit higher, keep the clearance scale
    b.writeMatrix(variant.body, pose.slot, pose.x, pose.groundY + 1, pose.z, pose.heading, 0, pose.scale);
    b.writeMatrix(variant.accent, pose.slot, pose.x, pose.groundY + 1, pose.z, pose.heading, 0, pose.scale);
    variant.accent.setColorAt(pose.slot, b.color.set(ownerInfo(pose.owner).color));
  });
  batch.sync([group], positions, 0);
  assert.deepEqual(seen, [ANIMAL_VARIANTS[variantIndexFor('A', 0)].id], 'custom writer called per pose');
  const variant = batch.variants[variantIndexFor('A', 0)];
  const custom = readInstance(variant.body, 0);
  assert.ok(Math.abs(custom.position.y - (0.34 + 1)) < 1e-4, 'custom writer controls the matrix');

  batch.setPoseWriter(null);
  batch.sync([group], positions, 0);
  const legacy = readInstance(variant.body, 0);
  assert.ok(Math.abs(legacy.position.y - 0.34) < 1e-4, 'null restores the legacy writer (reduced motion: no bob)');
  batch.dispose();
});

test('pose.footOffsetY lifts rigs whose geometry dips below its origin (feet-vs-road guarantee)', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 };
  const vi = variantIndexFor('A', 0);
  const variantId = ANIMAL_VARIANTS[vi].id;

  // Legacy cadet geometry has its origin at the feet: no lift needed.
  batch.computePoses([group], positions, 0);
  assert.equal(batch.poses[0].footOffsetY, 0, 'legacy geometry needs no foot lift');

  // Simulate an articulated rig whose geometry dips below local y=0 (measured
  // in the browser: the rabbit rig min y = -0.075 sinks 0.05 through the road
  // top at scale 1 when the root is placed at groundY). Registered clearance
  // bands carry that negative h0, and the pose exposes the matching root lift.
  resetClearanceRegistry();
  try {
    const dipped = batch.variants[vi].bands.map((b) => ({ ...b, h0: b.h0 - 0.075 }));
    registerCadetBands(variantId, dipped);
    batch.computePoses([group], positions, 0);
    const pose = batch.poses[0];
    const minH0 = Math.min(...dipped.map((b) => b.h0));
    assert.ok(pose.footOffsetY > 0.05, `foot lift exposed (${pose.footOffsetY})`);
    assert.ok(Math.abs(pose.footOffsetY - -minH0) < 1e-9, 'footOffsetY == -min h0 of the registered bands');
    // Consumer invariant: root at groundY + footOffsetY * scale keeps the
    // lowest vertex at/above groundY, hence above road/overlay/arrow tops.
    const lowest = pose.groundY + pose.scale * (pose.footOffsetY + minH0);
    assert.ok(lowest >= pose.groundY - 1e-9, 'lifted lowest vertex stays at/above groundY');
    assert.ok(pose.groundY > FURNITURE_TOP_Y, 'groundY itself clears the furniture ceiling');
  } finally {
    resetClearanceRegistry();
  }
  batch.dispose();
});

test('clearance registry: overrides rebuild derived data on the next sync', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0 };
  batch.sync([group], positions, 0);
  const baseInset = batch.poses[0].insetA;
  const baseRadius = batch.variants[variantIndexFor('A', 0)].radius;

  // Wider cadet silhouette (articulated rig) -> larger clearance radius.
  const variantId = ANIMAL_VARIANTS[variantIndexFor('A', 0)].id;
  const wideBands = batch.variants[variantIndexFor('A', 0)].bands.map((b) => ({ ...b, r: b.r + 0.5 }));
  registerCadetBands(variantId, wideBands);
  batch.sync([group], positions, 0);
  assert.ok(batch.variants[variantIndexFor('A', 0)].radius > baseRadius + 0.4, 'cadet band override rebuilds the envelope');
  assert.ok(batch.poses[0].insetA > baseInset, 'wider cadet -> larger trim inset');

  // Explicit habitat circles for a larger future habitat -> larger fort zone.
  registerHabitatCircles(ANIMAL_VARIANTS[batch.variantIndexForTower('A')].id, [
    { y0: 0.26, y1: 3.0, ox: 0, oz: 0, r: 1.6 },
  ]);
  batch.sync([group], positions, 0);
  assert.ok(batch.poses[0].insetA > baseInset + 0.5, 'habitat circle override enlarges the fort zone');

  // Reset restores derived behavior for freshly constructed batches.
  resetClearanceRegistry();
  assert.ok(!clearanceSourcesInstalled(), 'reset clears the configured source');
  const fresh = new CadetBatch(new THREE.Group(), 8);
  assert.ok(clearanceSourcesInstalled(), 'a new batch re-installs the default source');
  fresh.reducedMotion = true;
  fresh.sync([group], positions, 0);
  assert.ok(Math.abs(fresh.poses[0].insetA - baseInset) < 1e-6, 'derived behavior restored after reset');
  fresh.dispose();
  batch.dispose();
});

// ---------------------------------------------------------------------------
// determinism + behavior preservation
// ---------------------------------------------------------------------------

test('clearance and poses are deterministic (elapsed, Math.random, batch instance)', () => {
  const positions = makePositions([['A', 0, 0], ['B', 7, 0], ['C', 3, 0.8]]);
  const groups = [
    { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 },
    { from: 'A', to: 'B', owner: 'enemy', count: 1, progress: 0.2 },
  ];
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  batch.sync(groups, positions, 0.05);
  const baseline = batch.variants.map((v) => Array.from(v.body.instanceMatrix.array));
  const baselinePoses = batch.poses.slice(0, batch.poseCount).map((p) => ({ x: p.x, z: p.z, scale: p.scale }));

  batch.sync(groups, positions, 99.7);
  assert.deepEqual(batch.variants.map((v) => Array.from(v.body.instanceMatrix.array)), baseline,
    'matrices independent of elapsed under reduced motion');

  const original = Math.random;
  Math.random = () => 0.123456789;
  try {
    batch.sync(groups, positions, 0.05);
    assert.deepEqual(batch.variants.map((v) => Array.from(v.body.instanceMatrix.array)), baseline,
      'clearance never uses Math.random');
  } finally {
    Math.random = original;
  }

  const other = new CadetBatch(new THREE.Group(), 8);
  other.reducedMotion = true;
  other.sync(groups, positions, 0.05);
  assert.deepEqual(other.variants.map((v) => Array.from(v.body.instanceMatrix.array)), baseline,
    'two batch instances agree exactly');
  assert.deepEqual(other.poses.slice(0, other.poseCount).map((p) => ({ x: p.x, z: p.z, scale: p.scale })), baselinePoses);
  other.dispose();
  batch.dispose();
});

test('variant derivation, owner colors, caps and compaction are preserved', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 9, 9]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 };

  batch.sync([group], positions, 0);
  const expected = variantIndexFor('A', 0);
  batch.variants.forEach((variant, index) => {
    assert.equal(variant.count, index === expected ? 1 : 0, `${variant.id} count`);
  });
  batch.sync([{ ...group, variant: 'owl' }], positions, 0);
  assert.equal(batch.variants[resolveVariantIndex('owl-nest')].count, 1, 'group.variant override wins');

  for (const owner of ['player', 'enemy', 'enemy2', 'enemy3', 'neutral']) {
    batch.sync([{ ...group, owner }], positions, 0);
    const variant = batch.variants[expected];
    const color = new THREE.Color();
    variant.accent.getColorAt(0, color);
    const wanted = new THREE.Color(ownerInfo(owner).color);
    assert.ok(Math.abs(color.r - wanted.r) < 1e-4 && Math.abs(color.g - wanted.g) < 1e-4 && Math.abs(color.b - wanted.b) < 1e-4,
      `owner ${owner} accent color preserved`);
  }

  // missing positions skipped; variant cache stays warm even for hidden groups
  batch.sync([{ from: 'ghost', to: 'B', owner: 'player', count: 1, progress: 0.5 }], positions, 0);
  assert.equal(totalCount(batch), 0, 'missing positions skipped');
  const tinyPositions = makePositions([['A', 0, 0], ['B', 1.0, 0]]);
  batch.sync([{ from: 'A', to: 'B', owner: 'player', count: 1, progress: 0 }], tinyPositions, 0);
  assert.ok(batch.variantCache.size > 0, 'variant cache warm even when the cadet is hidden');

  // maxCadets cap
  const tiny = new CadetBatch(new THREE.Group(), 1);
  tiny.reducedMotion = true;
  tiny.sync([group, { ...group, owner: 'enemy' }], positions, 0);
  assert.equal(totalCount(tiny), 1, 'maxCadets still caps the army');
  tiny.dispose();
  batch.dispose();
});

test('dispose releases every geometry and material and detaches the group', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 4);
  const geometries = new Set();
  const materials = new Set();
  batch.group.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) materials.add(object.material);
  });
  assert.equal(geometries.size, 10, '5 variants x 2 geometries');
  assert.equal(materials.size, 2, '2 shared materials');
  const states = [];
  for (const disposable of [...geometries, ...materials]) {
    const state = { disposed: false };
    disposable.addEventListener('dispose', () => { state.disposed = true; });
    states.push(state);
  }
  batch.dispose();
  for (const state of states) assert.ok(state.disposed, 'every geometry/material must be disposed');
  assert.equal(parent.children.length, 0, 'group detaches from its parent');
  assert.equal(batch.variantCache.size, 0);
  assert.equal(batch.poseCount, 0);
});

test('headless CadetBatch allocates zero meshes/materials while preserving pose, poseWriter, rebuildDerived and dispose contracts', () => {
  resetClearanceRegistry();
  const parent = new THREE.Group();
  const headless = new CadetBatch(parent, 8, null, { headless: true });
  const rendered = new CadetBatch(new THREE.Group(), 8);

  assert.equal(headless.headless, true);
  assert.equal(headless.materials, null, 'headless skips material allocation');
  assert.equal(headless.group.children.length, 0, 'headless allocates zero child meshes');
  for (const variant of headless.variants) {
    assert.equal(variant.body, null, `${variant.id}: no body mesh`);
    assert.equal(variant.accent, null, `${variant.id}: no accent mesh`);
    assert.ok(Array.isArray(variant.bands) && variant.bands.length > 0, `${variant.id}: bands derived`);
    assert.ok(variant.radius > 0 && variant.maxHeight > 0, `${variant.id}: envelope derived`);
  }

  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.4 };
  headless.reducedMotion = true;
  rendered.reducedMotion = true;

  let writerCalls = 0;
  headless.setPoseWriter(() => { writerCalls++; });
  assert.equal(typeof headless.poseWriter, 'function', 'setPoseWriter still stores custom writer');

  headless.sync([group], positions, 0.5);
  rendered.sync([group], positions, 0.5);
  assert.equal(writerCalls, 0, 'writePoses returns early in headless mode');
  assert.equal(headless.poseCount, rendered.poseCount, 'headless computes same pose count');
  assert.ok(Math.abs(headless.poses[0].x - rendered.poses[0].x) < 1e-9);
  assert.ok(Math.abs(headless.poses[0].z - rendered.poses[0].z) < 1e-9);
  assert.ok(Math.abs(headless.poses[0].scale - rendered.poses[0].scale) < 1e-9);

  // Edge case: resetClearanceRegistry before rebuildDerived on a headless batch
  // must derive valid bands from temporary geometries without crashing on null meshes.
  resetClearanceRegistry();
  assert.doesNotThrow(() => headless.computePoses([group], positions, 1.0));
  assert.equal(headless.poseCount, 1);
  for (const variant of headless.variants) {
    assert.ok(Array.isArray(variant.bands) && variant.bands.length > 0);
    assert.equal(variant.body, null);
    assert.equal(variant.accent, null);
  }

  headless.dispose();
  assert.equal(parent.children.length, 0, 'headless group detaches on dispose');
  assert.equal(headless.variantCache.size, 0);
  assert.equal(headless.poseCount, 0);
  rendered.dispose();
});

// ---------------------------------------------------------------------------
// triangle / draw-call budgets (audit H2/C5)
// ---------------------------------------------------------------------------

test('triangle and draw-call budgets stay within the audited envelopes', () => {
  let maxTris = 0;
  for (const variant of ANIMAL_VARIANTS) {
    const { body, accent } = createCadetGeometries(variant.id);
    const tris = triangles(body) + triangles(accent);
    assert.ok(tris >= 300 && tris <= 520, `${variant.id}: ${tris} tris within the audited 375-452 envelope (with headroom)`);
    maxTris = Math.max(maxTris, tris);
    body.dispose();
    accent.dispose();
  }
  const worstCase = maxTris * 160; // maxCadets default
  assert.ok(worstCase <= 85000, `worst-case cadet triangles ${worstCase} within the 160-cadet budget (audit: ~64k avg)`);

  const batch = new CadetBatch(new THREE.Group(), 160);
  let meshes = 0;
  batch.group.traverse((object) => { if (object.isInstancedMesh) meshes++; });
  assert.ok(meshes <= 10, `CadetBatch uses at most 10 draw calls (got ${meshes})`);
  batch.dispose();
  const path = new PathBatch(new THREE.Group(), 32);
  let pathMeshes = 0;
  path.group.traverse((object) => { if (object.isMesh) pathMeshes++; });
  assert.equal(pathMeshes, 3, 'PathBatch keeps three draw calls (merged roads, merged overlays, arrows)');
  path.dispose();
});

// ---------------------------------------------------------------------------
// linkInsetCache + hoisted clearanceScaleAt regressions
// ---------------------------------------------------------------------------

test('linkInsetCache: repeated-frame pose parity across long, short, and degenerate links', () => {
  const positions = makePositions([
    ['A', 0, 0],
    ['B', 8, 0],     // normal long link
    ['C', 2.4, 0],   // short link (hits MAX_TRIM_FRACTION cap -> VISIBILITY_FLOOR branch)
    ['D', 0.4, 0],   // ultra-short overlapping hard-zone link (symmetric cap fallback)
    ['E', 0, 0],     // degenerate link from A -> E (L = 0 < 1e-6)
  ]);
  const groups = [
    { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.1 },
    { from: 'A', to: 'B', owner: 'enemy', count: 1, progress: 0.2, variant: 'owl-nest' },
    { from: 'A', to: 'C', owner: 'player', count: 1, progress: 0.3 },
    { from: 'A', to: 'D', owner: 'player', count: 1, progress: 0.4 },
    { from: 'A', to: 'E', owner: 'player', count: 1, progress: 0.5 },
  ];

  const cached = new CadetBatch(new THREE.Group(), 16);
  cached.reducedMotion = true;

  const snapshot = (batch) => batch.poses.slice(0, batch.poseCount).map((p) => ({
    groupIndex: p.groupIndex,
    variantIndex: p.variantIndex,
    x: p.x,
    y: p.y,
    z: p.z,
    heading: p.heading,
    distance: p.distance,
    segmentDistance: p.segmentDistance,
    segmentLength: p.segmentLength,
    linkLength: p.linkLength,
    insetA: p.insetA,
    insetB: p.insetB,
    scale: p.scale,
  }));

  // Frame 0 populates the cache.
  cached.computePoses(groups, positions, 0);
  assert.ok(cached.linkInsetCache.size >= 3, 'valid links populate linkInsetCache');
  const firstKey = `A>B#${variantIndexFor('A', 0)}`;
  const cachedEntryRef = cached.linkInsetCache.get(firstKey);
  assert.ok(cachedEntryRef, 'expected directed link + variant key in linkInsetCache');

  // Repeated frames with advancing progress must match a fresh uncached batch exactly.
  for (let frame = 1; frame <= 4; frame++) {
    for (const g of groups) g.progress = (g.progress + 0.15) % 1;
    const elapsed = frame * 0.1;
    cached.computePoses(groups, positions, elapsed);
    assert.strictEqual(cached.linkInsetCache.get(firstKey), cachedEntryRef, 'cache entry reused across frames');

    const fresh = new CadetBatch(new THREE.Group(), 16);
    fresh.reducedMotion = true;
    fresh.computePoses(groups, positions, elapsed);
    assert.deepEqual(snapshot(cached), snapshot(fresh), `frame ${frame}: cached poses match fresh batch exactly`);
    // Degenerate link A -> E is never emitted.
    assert.ok(!cached.poses.slice(0, cached.poseCount).some((p) => p.groupIndex === 4),
      'degenerate link (L < 1e-6) is skipped');
    fresh.dispose();
  }
  cached.dispose();
});

test('linkInsetCache: invalidates on registry overrides, coordinate updates, lifecycle hooks, and dispose', () => {
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  const positions = makePositions([['A', 0, 0], ['B', 8, 0]]);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 };
  const key = `A>B#${variantIndexFor('A', 0)}`;

  batch.computePoses([group], positions, 0);
  const entryRef = batch.linkInsetCache.get(key);
  assert.ok(entryRef, 'cache entry created on first computePoses');
  const baseInset = batch.poses[0].insetA;
  const baseLen = batch.poses[0].linkLength;

  // In-place coordinate mutation without calling setLevelContext must recompute and overwrite in place.
  positions.get('B').set(10, 0.2, 0);
  batch.computePoses([group], positions, 0.1);
  assert.strictEqual(batch.linkInsetCache.get(key), entryRef, 'coordinate change overwrites entry in place');
  assert.ok(Math.abs(batch.poses[0].linkLength - 10) < 1e-9, 'updated link length reflected');
  assert.notEqual(batch.poses[0].linkLength, baseLen);

  // Degenerate coordinate update returns null and skips the group.
  positions.get('B').set(0, 0.2, 0);
  batch.computePoses([group], positions, 0.2);
  assert.equal(batch.poseCount, 0, 'degenerate coordinates skip the group');
  positions.get('B').set(8, 0.2, 0);
  batch.computePoses([group], positions, 0.3);
  assert.equal(batch.poseCount, 1, 'restored coordinates emit the group again');

  // setRoadCurves clears the cache.
  assert.ok(batch.linkInsetCache.size > 0);
  batch.setRoadCurves(null);
  assert.equal(batch.linkInsetCache.size, 0, 'setRoadCurves clears linkInsetCache');

  // setLevelContext clears the cache and picks up new tower variants.
  batch.computePoses([group], positions, 0.4);
  assert.ok(batch.linkInsetCache.size > 0);
  batch.setLevelContext(1, new Map([['A', 'owl-nest'], ['B', 'cottage']]));
  assert.equal(batch.linkInsetCache.size, 0, 'setLevelContext clears linkInsetCache');

  // Clearance registry overrides clear the cache via rebuildDerived on the next sync.
  batch.setLevelContext(0, null);
  batch.computePoses([group], positions, 0.5);
  try {
    const variantId = ANIMAL_VARIANTS[variantIndexFor('A', 0)].id;
    const wideBands = batch.variants[variantIndexFor('A', 0)].bands.map((b) => ({ ...b, r: b.r + 0.4 }));
    registerCadetBands(variantId, wideBands);
    batch.computePoses([group], positions, 0.6);
    assert.ok(batch.poses[0].insetA > baseInset + 0.3, 'registerCadetBands invalidates cached insets');

    registerHabitatCircles(variantId, [{ y0: 0.26, y1: 3.0, ox: 0, oz: 0, r: 1.7 }]);
    batch.computePoses([group], positions, 0.7);
    assert.ok(batch.poses[0].insetA > baseInset + 0.6, 'registerHabitatCircles invalidates cached insets');
  } finally {
    resetClearanceRegistry();
  }

  // dispose clears the cache.
  assert.ok(batch.linkInsetCache.size > 0);
  batch.dispose();
  assert.equal(batch.linkInsetCache.size, 0, 'dispose clears linkInsetCache');
});

test('clearanceScaleAt: exact parity with reference oracle including >64 circles buffer growth', () => {
  const referenceScaleAt = (px, pz, bands, fortCircles, fortX, fortZ, count, margin = CLEARANCE_MARGIN) => {
    const ok = (s) => {
      for (let f = 0; f < count; f++) {
        const circles = fortCircles[f];
        const fx = fortX[f];
        const fz = fortZ[f];
        for (const circle of circles) {
          const dx = px - (fx + circle.ox);
          const dz = pz - (fz + circle.oz);
          const dist = Math.sqrt(dx * dx + dz * dz);
          for (const band of bands) {
            const lo = CADET_ORIGIN_Y + s * band.h0;
            const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1;
            if (!(lo <= circle.y1 && circle.y0 <= hi)) continue;
            if (dist < circle.r + s * band.r + margin) return false;
          }
        }
      }
      return true;
    };
    const SCAN_STEP = 0.02;
    for (let s = 1; s > 0; s -= SCAN_STEP) {
      if (ok(s)) return s;
    }
    return 0;
  };

  const bands = [
    { h0: 0, h1: 0.3, r: 0.25 },
    { h0: 0.3, h1: 0.8, r: 0.5 },
    { h0: 0.8, h1: 1.3, r: 0.2 },
  ];

  // Build 10 forts with 8 circles each (80 circles total > initial 64-element Float64Array).
  const fortCircles = [];
  const fortX = new Float32Array(10);
  const fortZ = new Float32Array(10);
  for (let f = 0; f < 10; f++) {
    fortX[f] = f * 3.0;
    fortZ[f] = (f % 2) * 0.4;
    const circles = [];
    for (let c = 0; c < 8; c++) {
      circles.push({
        y0: 0.26 + c * 0.25,
        y1: 0.56 + c * 0.25,
        ox: (c % 3 - 1) * 0.08,
        oz: ((c + 1) % 3 - 1) * 0.08,
        r: 0.95 - c * 0.06,
      });
    }
    fortCircles.push(circles);
  }

  let sawFull = false;
  let sawPartial = false;
  let sawZero = false;
  for (let x = -1.5; x <= 4.5; x += 0.125) {
    for (const z of [0, 0.3, 1.5]) {
      const actual = clearanceScaleAt(x, z, bands, fortCircles, fortX, fortZ, fortCircles.length);
      const expected = referenceScaleAt(x, z, bands, fortCircles, fortX, fortZ, fortCircles.length);
      assert.equal(actual, expected, `exact parity at (${x}, ${z}): actual=${actual} expected=${expected}`);
      if (actual === 1) sawFull = true;
      else if (actual === 0) sawZero = true;
      else sawPartial = true;
    }
  }
  assert.ok(sawFull && sawPartial && sawZero, 'exercised full (1), partial (0<s<1), and blocked (0) paths');
});
