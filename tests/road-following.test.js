import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';
import { PathBatch } from '../src/render/board/PathBatch.js';
import { evalLinkCurve } from '../src/render/animals/cadet-spatial.js';
import {
  ROAD_HALF_WIDTH,
  LANE_PATTERN,
  LANE_SPACING,
  buildRoadCurve,
  buildRoadNetwork,
  distanceToRoad,
  roadKey,
  sampleRoad,
} from '../src/render/board/road-curves.js';
import { LEVELS } from '../src/levels/index.js';

const LEVEL_IDS = [1, 40, 120, 160, 200];
const LAYOUTS = [
  { name: 'landscape', width: 16.5, depth: 13.0 },
  { name: 'portrait', width: 13.0, depth: 18.0 },
];

function setup(level, layout) {
  const positions = new Map(level.towers.map((t) => [t.id,
    new THREE.Vector3((t.x - 0.5) * layout.width, 0.2, (t.y - 0.5) * layout.depth)]));
  const links = level.links.map(([a, b]) => ({ a, b }));
  const roads = buildRoadNetwork(links, positions, { worldWidth: layout.width, worldDepth: layout.depth });
  return { positions, links, roads };
}

test('root cause regression: ArticulatedCadetBatch forwards road curves to the pose pipeline', () => {
  const batch = new ArticulatedCadetBatch(new THREE.Group());
  const roads = new Map();
  batch.setRoadCurves(roads);
  assert.equal(batch.legacy.roadCurves, roads);
  batch.dispose();
});

test('road curve LUT: arc length is monotonic and matches the analytic polyline', () => {
  const road = buildRoadCurve('A', 'B', 0, 0, 8, 0, 0.5, 0.2);
  assert.ok(road.length > 8, 'curved road is longer than its chord');
  for (let i = 1; i <= road.n; i++) assert.ok(road.cum[i] > road.cum[i - 1]);
  const out = { x: 0, z: 0, tx: 0, tz: 0 };
  sampleRoad(road, 0, false, out);
  assert.ok(Math.hypot(out.x, out.z) < 1e-6, 'starts at lo');
  sampleRoad(road, road.length, false, out);
  assert.ok(Math.hypot(out.x - 8, out.z) < 1e-6, 'ends at hi');
  // Reverse travel walks the same polyline backwards with a flipped tangent.
  const fwd = sampleRoad(road, 3, false, { x: 0, z: 0, tx: 0, tz: 0 });
  const rev = sampleRoad(road, road.length - 3, true, { x: 0, z: 0, tx: 0, tz: 0 });
  assert.ok(Math.hypot(fwd.x - rev.x, fwd.z - rev.z) < 1e-6);
  assert.ok(fwd.tx * rev.tx + fwd.tz * rev.tz < -0.999, 'tangent flips in reverse');
});

test('animals stay on the drawn road: every sampled pose lies within the road half-width', () => {
  let poses = 0;
  for (const id of LEVEL_IDS) {
    const level = LEVELS.find((l) => l.id === id);
    for (const layout of LAYOUTS) {
      const { positions, roads } = setup(level, layout);
      const batch = new CadetBatch(new THREE.Group(), 160);
      batch.reducedMotion = true;
      batch.setRoadCurves(roads);
      for (const [from, to] of level.links) {
        for (const [a, b] of [[from, to], [to, from]]) {
          const groups = [0, 1, 2].map(() => ({ from: a, to: b, owner: 'player', count: 1, progress: 0 }));
          const road = roads.get(roadKey(a, b));
          assert.ok(road, `${id}/${layout.name} ${a}->${b}: road exists`);
          for (let step = 0; step <= 20; step++) {
            for (const g of groups) g.progress = step / 20;
            batch.computePoses(groups, positions, 0);
            for (let k = 0; k < batch.poseCount; k++) {
              const pose = batch.poses[k];
              const d = distanceToRoad(road, pose.x, pose.z);
              assert.ok(d <= LANE_SPACING + 1e-3,
                `L${id} ${layout.name} ${a}->${b} p=${step / 20}: ${d.toFixed(3)} from centreline`);
              assert.ok(d < ROAD_HALF_WIDTH, 'inside the road surface');
              poses++;
            }
          }
        }
      }
      batch.dispose();
    }
  }
  assert.ok(poses > 1000, `sampled enough poses (${poses})`);
});

test('mesh and animals share one curve: ribbon centreline == animal road polyline', () => {
  for (const id of LEVEL_IDS) {
    const level = LEVELS.find((l) => l.id === id);
    const { positions, links, roads } = setup(level, LAYOUTS[0]);
    const path = new PathBatch(new THREE.Group(), Math.max(32, links.length * 2));
    path.setRoadCurves(roads);
    path.sync(links, [], positions);
    // Walk the road instances in the same order sync() wrote them.
    let index = 0;
    for (const link of links) {
      const a = positions.get(link.a);
      const b = positions.get(link.b);
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const segs = path.linkSegments(a, b, link.a, link.b, 0.88, 1.17);
      const road = roads.get(roadKey(link.a, link.b));
      for (let s = 0; s < segs; s++, index++) {
        const arc = path.baseCurve[index * 4];
        const sWave = path.baseCurve[index * 4 + 1];
        const t = (path.baseCurve[index * 4 + 2] + path.baseCurve[index * 4 + 3]) / 2;
        const off = evalLinkCurve(arc, sWave, t);
        const ux = (b.x - a.x) / L;
        const uz = (b.z - a.z) / L;
        const x = a.x + (b.x - a.x) * t + uz * off;
        const z = a.z + (b.z - a.z) * t - ux * off;
        assert.ok(distanceToRoad(road, x, z) < 2e-3, `L${id} ${link.a}-${link.b}: mesh centreline off the shared road`);
      }
    }
    assert.equal(index, path.base.count);
  }
});

test('uniform speed: equal progress steps cover equal road distance', () => {
  const level = LEVELS.find((l) => l.id === 120);
  const { positions, roads } = setup(level, LAYOUTS[0]);
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  batch.setRoadCurves(roads);
  let checked = 0;
  for (const [a, b] of level.links) {
    const group = { from: a, to: b, owner: 'player', count: 1, progress: 0 };
    let prev = null;
    const steps = [];
    for (let i = 0; i <= 40; i++) {
      group.progress = i / 40;
      batch.computePoses([group], positions, 0);
      const pose = batch.poses[0];
      if (!pose) { prev = null; continue; }
      if (prev) steps.push(Math.hypot(pose.x - prev.x, pose.z - prev.z));
      prev = { x: pose.x, z: pose.z };
    }
    if (steps.length < 30) continue;
    const mean = steps.reduce((s, v) => s + v, 0) / steps.length;
    for (const s of steps) {
      // lane taper near the forts adds a little lateral drift; the along-road pace stays constant.
      assert.ok(Math.abs(s - mean) / mean < 0.25, `${a}->${b}: step ${s.toFixed(3)} vs mean ${mean.toFixed(3)}`);
    }
    checked++;
  }
  assert.ok(checked > 3, 'checked several links');
  batch.dispose();
});

test('lanes: consecutive groups on a link get distinct stable lanes inside the road', () => {
  const positions = new Map([['A', new THREE.Vector3(0, 0.2, 0)], ['B', new THREE.Vector3(8, 0.2, 0)]]);
  const roads = new Map([['A|B', buildRoadCurve('A', 'B', 0, 0, 8, 0, 0, 0)]]);
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  batch.setRoadCurves(roads);
  const groups = [0, 1, 2, 3].map((i) => ({ from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.3 + i * 0.1 }));
  batch.computePoses(groups, positions, 0);
  const lateral = new Map();
  for (let k = 0; k < batch.poseCount; k++) lateral.set(batch.poses[k].group, batch.poses[k].z);
  const lanes = groups.map((g) => Math.round(lateral.get(g) / LANE_SPACING) * -1);
  // z axis is perp-right = (uz, -ux) = (0, -1) -> lateral = -z.
  assert.deepEqual(lanes.map(Math.abs).slice(0, 3), LANE_PATTERN.map(Math.abs));
  assert.equal(new Set(lanes.slice(0, 3)).size, 3, 'three distinct lanes');
  // Stable: lanes survive reordering and later frames.
  const reordered = [groups[3], groups[1], groups[0], groups[2]];
  batch.computePoses(reordered, positions, 0.1);
  for (let k = 0; k < batch.poseCount; k++) {
    assert.ok(Math.abs(batch.poses[k].z - lateral.get(batch.poses[k].group)) < 1e-6, 'lane is stable per animal');
    assert.ok(Math.abs(batch.poses[k].z) <= LANE_SPACING + 1e-6 && Math.abs(batch.poses[k].z) < ROAD_HALF_WIDTH);
  }
  batch.dispose();
});

test('stale road network after a layout change falls back instead of drifting', () => {
  const positions = new Map([['A', new THREE.Vector3(0, 0.2, 0)], ['B', new THREE.Vector3(9, 0.2, 0)]]);
  const stale = new Map([['A|B', buildRoadCurve('A', 'B', 0, 0, 8, 0, 0.4, 0)]]);
  const batch = new CadetBatch(new THREE.Group(), 8);
  batch.reducedMotion = true;
  batch.setRoadCurves(stale);
  const group = { from: 'A', to: 'B', owner: 'player', count: 1, progress: 0.5 };
  batch.computePoses([group], positions, 0);
  const road = batch.roadInfoFor(group, positions.get('A'), positions.get('B')).road;
  assert.notEqual(road, stale.get('A|B'));
  assert.ok(distanceToRoad(road, batch.poses[0].x, batch.poses[0].z) < 1e-3);
  batch.dispose();
});
