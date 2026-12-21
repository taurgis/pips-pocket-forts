import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../src/levels/index.js';
import { computeBoardLayout } from '../src/render/board/board-layout.js';
import { buildRoadNetwork, gradeViolations, sampleRoad } from '../src/render/board/road-curves.js';
import { applyRiverBridges, hiddenSpans, undergroundScale } from '../src/render/board/road-grade.js';
import { visibleIntervals } from '../src/render/board/road-mesh.js';
import { generateIsland, styleFor } from '../src/render/biomes/island-shape.js';
import { biomeForLevel } from '../src/render/biomes/biome-variants.js';
import {
  FORT_CLEAR, RIVER_HALF_WIDTH, bridgeForCrossing, mouthView, planRiver, riverPolicy,
} from '../src/render/biomes/river.js';

const VIEWS = [['landscape', 1600, 900], ['portrait', 500, 1000]];

function scene(level, w, h) {
  const lay = computeBoardLayout(level, w, h);
  const positions = new Map(lay.coords.map((c) => [c.id, { x: (c.nx - 0.5) * lay.worldWidth, y: 0.2, z: (c.ny - 0.5) * lay.worldDepth }]));
  const links = level.links.map(([a, b]) => ({ a, b }));
  const roads = buildRoadNetwork(links, positions, {
    worldWidth: lay.worldWidth, worldDepth: lay.worldDepth, seed: level.id, linkKinds: level.linkKinds,
  });
  const biome = biomeForLevel(level);
  const forts = [...positions].map(([id, p]) => ({ id: String(id), x: p.x, z: p.z }));
  const island = generateIsland({
    levelId: level.id,
    forts,
    roads: [...roads.values()].map((r) => Array.from({ length: r.n + 1 }, (_, i) => ({ x: r.px[i], z: r.pz[i] }))),
    worldWidth: lay.worldWidth,
    worldDepth: lay.worldDepth,
    style: styleFor(biome),
    tier: 'medium',
  });
  const river = planRiver({ level, biomeId: biome.id, island, roads, forts });
  if (river) applyRiverBridges(roads, river.crossings, bridgeForCrossing);
  return { roads, positions, forts, island, river, biome };
}

const SAMPLE = LEVELS.filter((l) => l.id % 4 === 1 || l.chapter === 7 || l.chapter === 8);
const cache = new Map();
function planned(level, name, w, h) {
  const key = `${level.id}|${name}`;
  if (!cache.has(key)) cache.set(key, scene(level, w, h));
  return cache.get(key);
}

function everyPlan(fn) {
  for (const [name, w, h] of VIEWS) {
    for (const level of SAMPLE) fn(level, name, planned(level, name, w, h));
  }
}

test('river policy is deterministic; bridge levels demand a river, volcano skips it', () => {
  for (const level of LEVELS) {
    const a = riverPolicy(level, biomeForLevel(level).id);
    const b = riverPolicy(level, biomeForLevel(level).id);
    assert.deepEqual(a, b);
    if (biomeForLevel(level).id === 'boss') assert.equal(a.want, false);
  }
});

test('river flows continuously from the spring pond to the coast, inside the island', () => {
  let rivers = 0;
  everyPlan((level, name, { river, island }) => {
    if (!river) return;
    rivers++;
    assert.ok(river.count >= 12, `level ${level.id} ${name}: enough samples`);
    for (let i = 1; i < river.count; i++) {
      const step = Math.hypot(river.xs[i] - river.xs[i - 1], river.zs[i] - river.zs[i - 1]);
      assert.ok(step > 0.01 && step < 0.2, `level ${level.id} ${name}: continuous (step ${step.toFixed(3)})`);
    }
    const dPond = Math.hypot(river.xs[0] - river.pond.x, river.zs[0] - river.pond.z);
    assert.ok(dPond < river.pond.r + 0.35, `level ${level.id} ${name}: starts at the spring pond`);
    // Source is inland, mouth is at the coast.
    assert.ok(island.inset(river.xs[0], river.zs[0]) > 0.5, `level ${level.id} ${name}: spring is inland`);
    const last = river.count - 1;
    assert.ok(island.inset(river.xs[last], river.zs[last]) < 0.35, `level ${level.id} ${name}: ends at the coast`);
    assert.ok(Math.hypot(river.xs[last] - river.mouth.x, river.zs[last] - river.mouth.z) < 0.4, `level ${level.id} ${name}: mouth matches the end`);
  });
  assert.ok(rivers >= 40, `rivers exist on sampled levels (${rivers})`);
});

test('no fort sits closer than the clearance to the river', () => {
  everyPlan((level, name, { river, forts }) => {
    if (!river) return;
    for (const fort of forts) {
      let best = Infinity;
      for (let i = 0; i < river.count; i++) best = Math.min(best, Math.hypot(river.xs[i] - fort.x, river.zs[i] - fort.z));
      assert.ok(best >= FORT_CLEAR - 0.1, `level ${level.id} ${name}: fort ${fort.id} is ${best.toFixed(2)} from the river`);
    }
  });
});

/** Brute-force intersections of the river polyline with the baked road polyline. */
function bruteCrossings(river, road) {
  const hits = [];
  for (let i = 0; i < road.n; i++) {
    for (let j = 0; j < river.count - 1; j++) {
      const ax = road.px[i]; const az = road.pz[i];
      const sx = road.px[i + 1] - ax; const sz = road.pz[i + 1] - az;
      const cx = river.xs[j]; const cz = river.zs[j];
      const dx = river.xs[j + 1] - cx; const dz = river.zs[j + 1] - cz;
      const den = sx * dz - sz * dx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * dz - (cz - az) * dx) / den;
      const u = ((cx - ax) * sz - (cz - az) * sx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) hits.push(road.cum[i] + t * (road.cum[i + 1] - road.cum[i]));
    }
  }
  return hits;
}

test('every road/river crossing has a bridge on the ROAD; the river itself is never raised', () => {
  let crossed = 0;
  everyPlan((level, name, { river, roads }) => {
    if (!river) return;
    assert.deepEqual(gradeViolations(roads), [], `level ${level.id} ${name}: grade violations after river bridges`);
    for (const road of roads.values()) {
      for (const s of bruteCrossings(river, road)) {
        crossed++;
        const f = road.features.find((q) => q.type === 'bridge' && q.water && s > q.c0 && s < q.c1);
        assert.ok(f, `level ${level.id} ${name}: ${road.key} crosses the river at s=${s.toFixed(2)} without a bridge`);
        const out = {};
        sampleRoad(road, s, false, out);
        assert.ok(out.y > 0.2, `level ${level.id} ${name}: road is lifted over the water (${out.y.toFixed(2)})`);
      }
    }
    assert.equal(river.y, undefined, 'the river has no height channel (ground level)');
    assert.equal(river.crossings.length, river.crossings.filter((c) => roads.has(c.roadKey)).length);
  });
  assert.ok(crossed >= 20, `fixture exercises river crossings (${crossed})`);
});

test('no decorative bridge without water: every water bridge spans the river, others span another road', () => {
  everyPlan((level, name, { river, roads }) => {
    for (const road of roads.values()) {
      for (const f of road.features) {
        if (f.type !== 'bridge' || !f.water) continue;
        assert.ok(river, `level ${level.id} ${name}: ${road.key} has a water bridge but the island has no river`);
        const hits = bruteCrossings(river, road);
        assert.ok(hits.some((s) => s > f.c0 - 0.2 && s < f.c1 + 0.2), `level ${level.id} ${name}: bridge on ${road.key} spans no water`);
        assert.ok(f.c1 - f.c0 >= RIVER_HALF_WIDTH * 2, 'plateau covers the water width');
      }
    }
  });
  const scene3d = readFileSync(new URL('../src/render/board/BoardScene.js', import.meta.url), 'utf8');
  assert.ok(!scene3d.includes('BoxGeometry(2.1, 0.06, 1.05)'), 'old isolated water strip is gone');
});

test('chapter-7 bridge links: the river crosses the linked road, or no bridge is drawn at all', () => {
  for (const level of LEVELS.filter((l) => l.chapter === 7 && l.linkKinds)) {
    for (const [name, w, h] of VIEWS) {
      const { river, roads } = planned(level, name, w, h);
      const waterBridges = [...roads.values()].flatMap((r) => r.features.filter((f) => f.water));
      if (river) assert.ok(waterBridges.length >= 1, `level ${level.id} ${name}: a river without a bridge on a bridge level`);
      else assert.equal(waterBridges.length, 0, `level ${level.id} ${name}: bridge without a river`);
    }
  }
});

test('tunnel roads: nothing is drawn between the portals', () => {
  let spansSeen = 0;
  for (const level of LEVELS.filter((l) => l.chapter === 8 || l.chapter === 10)) {
    for (const [name, w, h] of VIEWS) {
      const { roads, forts } = planned(level, name, w, h);
      const scratch = {};
      for (const road of roads.values()) {
        for (const span of hiddenSpans(road)) {
          spansSeen++;
          for (const [a, b] of visibleIntervals(road, forts, 0.2, 0.0, scratch)) {
            assert.ok(b <= span.s0 + 0.06 || a >= span.s1 - 0.06,
              `level ${level.id} ${name}: ${road.key} draws road [${a.toFixed(2)},${b.toFixed(2)}] inside the hidden span [${span.s0.toFixed(2)},${span.s1.toFixed(2)}]`);
          }
        }
      }
    }
  }
  assert.ok(spansSeen > 0, 'tunnel levels exist');
});

test('tunnel animals are hidden for the whole span, so hidden time is span / speed', () => {
  let links = 0;
  for (const level of LEVELS.filter((l) => l.linkKinds)) {
    const { roads } = planned(level, 'landscape', 1600, 900);
    for (const road of roads.values()) {
      const u = road.underground;
      if (!u) continue;
      links++;
      const speed = 1.45; // sim tunnel walk speed (world units / second)
      let hiddenLength = 0;
      const step = 0.02;
      for (let s = 0; s <= road.length; s += step) if (undergroundScale(road, s) === 0) hiddenLength += step;
      assert.ok(hiddenLength >= (u.s1 - u.s0) - 2 * step, `level ${level.id}: hidden ${hiddenLength.toFixed(2)} < span ${(u.s1 - u.s0).toFixed(2)}`);
      assert.ok(hiddenLength / speed >= (u.s1 - u.s0) / speed - 0.05, 'hidden time covers the span');
      assert.equal(undergroundScale(road, u.s0 - 0.5), 1, 'fully visible well before the portal');
      assert.equal(undergroundScale(road, u.s1 + 0.5), 1, 'fully visible well after the portal');
      assert.ok(undergroundScale(road, u.s0 - 0.01) < 0.3, 'shrinks into the portal');
    }
  }
  assert.ok(links >= 1, 'tunnel links exist');
});

test('river planning is deterministic and fast', () => {
  const level = LEVELS.find((l) => l.id === 131);
  const a = scene(level, 1600, 900).river;
  const b = scene(level, 1600, 900).river;
  assert.deepEqual(Array.from(a.xs.slice(0, a.count)), Array.from(b.xs.slice(0, b.count)));
  const started = performance.now();
  for (const l of LEVELS.slice(0, 12)) scene(l, 1600, 900);
  const perLevel = (performance.now() - started) / 12;
  assert.ok(perLevel < 250, `scene + river ${perLevel.toFixed(1)}ms per level`);
});

test('every waterfall faces the default camera and the creek runs over the lip, not along it', () => {
  // Owner report: a creek on the far coast seemed to stop dead because its
  // waterfall fell behind the island, out of view.
  let rivers = 0;
  everyPlan((level, name, { island, river }) => {
    if (!river) return;
    rivers++;
    const view = mouthView(island, river);
    assert.ok(view.facing >= 0.2, `level ${level.id} (${name}): mouth faces away from the camera (${view.facing.toFixed(2)})`);
    assert.ok(view.flow >= 0.55, `level ${level.id} (${name}): creek slides along the coast (${view.flow.toFixed(2)})`);
    // The fall sheet heads out over the lip.
    assert.ok(river.mouth.nx * view.nx + river.mouth.nz * view.nz > 0.8, `level ${level.id}: fall not over the lip`);
  });
  assert.ok(rivers > 40, `rivers planned: ${rivers}`);
});

function bruteIslandInset(island, x, z) {
  const { outline } = island;
  const n = outline.length;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const len2 = sx * sx + sz * sz;
    const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / len2)) : 0;
    const d = Math.hypot(x - (a.x + sx * t), z - (a.z + sz * t));
    if (d < best) best = d;
  }
  return island.contains(x, z) ? best : -best;
}

test('planRiver with optimized island.inset and step skipping matches brute-force inset and exact coast exit', () => {
  const checkIds = [25, 131, 140, 150, 200];
  let riversChecked = 0;
  for (const id of checkIds) {
    const level = LEVELS.find((l) => l.id === id);
    const lay = computeBoardLayout(level, 1280, 800);
    const positions = new Map(lay.coords.map((c) => [c.id, { x: (c.nx - 0.5) * lay.worldWidth, y: 0.2, z: (c.ny - 0.5) * lay.worldDepth }]));
    const links = level.links.map(([a, b]) => ({ a, b }));
    const roads = buildRoadNetwork(links, positions, {
      worldWidth: lay.worldWidth, worldDepth: lay.worldDepth, seed: level.id, linkKinds: level.linkKinds,
    });
    const biome = biomeForLevel(level);
    const forts = [...positions].map(([fid, p]) => ({ id: String(fid), x: p.x, z: p.z }));
    const island = generateIsland({
      levelId: level.id,
      forts,
      roads: [...roads.values()].map((r) => Array.from({ length: r.n + 1 }, (_, i) => ({ x: r.px[i], z: r.pz[i] }))),
      worldWidth: lay.worldWidth,
      worldDepth: lay.worldDepth,
      style: styleFor(biome),
      tier: 'high',
    });
    const river = planRiver({ level, biomeId: biome.id, island, roads, forts });
    const bruteIsland = { ...island, inset: (x, z) => bruteIslandInset(island, x, z) };
    const refRiver = planRiver({ level, biomeId: biome.id, island: bruteIsland, roads, forts });
    if (!refRiver) {
      assert.equal(river, null, `level ${id}: both null`);
      continue;
    }
    riversChecked++;
    assert.ok(river, `level ${id}: river planned`);
    assert.equal(river.count, refRiver.count, `level ${id}: identical sample count`);
    assert.deepEqual(Array.from(river.xs), Array.from(refRiver.xs), `level ${id}: identical xs`);
    assert.deepEqual(Array.from(river.zs), Array.from(refRiver.zs), `level ${id}: identical zs`);
    assert.deepEqual(river.crossings, refRiver.crossings, `level ${id}: identical crossings`);
    assert.deepEqual(river.pond, refRiver.pond, `level ${id}: identical pond`);
    assert.ok(Math.abs(river.mouth.x - refRiver.mouth.x) <= 1e-12);
    assert.ok(Math.abs(river.mouth.z - refRiver.mouth.z) <= 1e-12);
    assert.ok(Math.abs(river.mouth.nx - refRiver.mouth.nx) <= 1e-11);
    assert.ok(Math.abs(river.mouth.nz - refRiver.mouth.nz) <= 1e-11);
    // Verify Lipschitz step skipping never missed an earlier coast exit (< 0.06).
    assert.ok(bruteIslandInset(island, river.xs[0], river.zs[0]) >= 1.2, `level ${id}: start margin >= 1.2`);
    for (let i = 0; i < river.count - 1; i++) {
      assert.ok(bruteIslandInset(island, river.xs[i], river.zs[i]) >= 0.06, `level ${id}: sample ${i} stayed inland`);
    }
    assert.ok(bruteIslandInset(island, river.xs[river.count - 1], river.zs[river.count - 1]) < 0.06, `level ${id}: last sample exited coast`);
  }
  assert.ok(riversChecked >= 3, `checked ${riversChecked} rivers including forced levels`);
});

