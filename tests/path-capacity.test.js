import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PathBatch } from '../src/render/board/PathBatch.js';
import { LEVELS } from '../src/levels/index.js';
import {
  ROAD_ENDPOINT_TUCK,
  ROAD_THIRD_ZONE,
  OVERLAY_ENDPOINT_INSET,
  OVERLAY_THIRD_ZONE,
} from '../src/render/animals/cadet-spatial.js';

const ASPECTS = Object.freeze([
  Object.freeze({ name: 'desktop-1280x800', width: 16.5, depth: 13.0 }),
  Object.freeze({ name: 'mobile-390x844', width: 13.0, depth: 18.0 }),
]);

function positionsFor(level, width, depth) {
  return new Map(level.towers.map((tower) => [tower.id,
    new THREE.Vector3((tower.x - 0.5) * width, 0.2, (tower.y - 0.5) * depth),
  ]));
}

function segmentTotal(path, positions, links, endpointInset, zone) {
  let total = 0;
  for (const link of links) {
    const a = positions.get(link.a ?? link.from);
    const b = positions.get(link.b ?? link.to);
    total += path.linkSegments(a, b, link.a ?? link.from, link.b ?? link.to, endpointInset, zone);
  }
  return total;
}

test('production capacity never silently drops road or active-overlay segments', () => {
  let roadSegments = 0;
  let overlaySegments = 0;
  for (const aspect of ASPECTS) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect.width, aspect.depth);
      const links = level.links.map(([a, b]) => ({ a, b }));
      // Worst case for the active batch: both directions on every undirected link.
      const streams = level.links.flatMap(([a, b]) => [
        { from: a, to: b, owner: 'player', timer: 0 },
        { from: b, to: a, owner: 'player', timer: 0 },
      ]);
      const capacity = Math.max(32, level.links.length * 2); // BoardScene.loadLevel formula
      const path = new PathBatch(new THREE.Group(), capacity);
      path.updateForts(positions);
      const expectedRoad = segmentTotal(path, positions, links, ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE);
      const expectedOverlay = segmentTotal(path, positions, streams, OVERLAY_ENDPOINT_INSET, OVERLAY_THIRD_ZONE);

      path.sync(links, streams, positions);

      assert.equal(path.base.count, expectedRoad,
        `${aspect.name} L${level.id}: road instances were truncated or invented`);
      assert.equal(path.active.count, expectedOverlay,
        `${aspect.name} L${level.id}: active-overlay instances were truncated or invented`);
      assert.ok(path.base.count <= path.maxLinks, `${aspect.name} L${level.id}: road capacity`);
      assert.ok(path.active.count <= path.maxLinks * 2, `${aspect.name} L${level.id}: overlay capacity`);
      assert.ok(path.arrows.count <= path.maxLinks * 2, `${aspect.name} L${level.id}: arrow capacity`);
      roadSegments += expectedRoad;
      overlaySegments += expectedOverlay;
      path.dispose();
    }
  }
  assert.ok(roadSegments > 1000, `road sweep covered ${roadSegments} segments`);
  assert.ok(overlaySegments > 2000, `overlay sweep covered ${overlaySegments} segments`);
});
