// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PathBatch } from '../src/render/board/PathBatch.js';
import { buildRoadNetwork } from '../src/render/board/road-curves.js';
import { LEVELS } from '../src/levels/index.js';

const ASPECTS = Object.freeze([
  Object.freeze({ name: 'desktop-1280x800', width: 16.5, depth: 13.0 }),
  Object.freeze({ name: 'mobile-390x844', width: 13.0, depth: 18.0 }),
]);

function positionsFor(level, width, depth) {
  return new Map(level.towers.map((tower) => [tower.id,
    new THREE.Vector3((tower.x - 0.5) * width, 0.2, (tower.y - 0.5) * depth),
  ]));
}

test('merged road buffers cover every link, stay inside the vertex budget and keep three draw calls', () => {
  let roads = 0;
  let worstVertices = 0;
  let worstTriangles = 0;
  for (const aspect of ASPECTS) {
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect.width, aspect.depth);
      const links = level.links.map(([a, b]) => ({ a, b }));
      // Worst case for the overlay: both directions on every undirected link.
      const streams = level.links.flatMap(([a, b]) => [
        { from: a, to: b, owner: 'player', timer: 0 },
        { from: b, to: a, owner: 'enemy', timer: 0 },
      ]);
      const capacity = Math.max(32, level.links.length * 2); // BoardScene.loadLevel formula
      const path = new PathBatch(new THREE.Group(), capacity);
      const network = buildRoadNetwork(links, positions, { worldWidth: aspect.width, worldDepth: aspect.depth, seed: level.id });
      path.setRoadCurves(network, { positions, biomeId: 'meadow', seed: level.id });
      path.sync(links, streams, positions);

      assert.equal(path.recs.length, new Set(level.links.map(([a, b]) => (a < b ? `${a}|${b}` : `${b}|${a}`))).size,
        `${aspect.name} L${level.id}: every link has a road record`);
      for (const rec of path.recs) {
        assert.ok(rec.vCount > 0 || rec.road.underground, `${aspect.name} L${level.id} ${rec.key}: road mesh emitted`);
        assert.ok(rec.fwd.count > 0 && rec.rev.count > 0 || rec.road.length < 3, `${aspect.name} L${level.id} ${rec.key}: overlay emitted`);
      }
      assert.ok(path.arrows.count <= path.maxLinks * 2, `${aspect.name} L${level.id}: arrow capacity`);
      const vertices = path.base.geometry.getAttribute('position').count + path.active.geometry.getAttribute('position').count;
      const triangles = (path.base.geometry.index.count + path.active.geometry.index.count) / 3;
      worstVertices = Math.max(worstVertices, vertices);
      worstTriangles = Math.max(worstTriangles, triangles);
      let meshes = 0;
      path.group.traverse((object) => { if (object.isMesh) meshes++; });
      assert.equal(meshes, 3, 'roads + overlays + arrows');
      roads += path.recs.length;
      path.dispose();
    }
  }
  assert.ok(roads > 1000, `sweep covered ${roads} roads`);
  assert.ok(worstVertices < 60000, `worst level uses ${worstVertices} road vertices`);
  assert.ok(worstTriangles < 60000, `worst level uses ${worstTriangles} road triangles`);
  console.log(`    worst level: ${worstVertices} vertices, ${worstTriangles} triangles`);
});
