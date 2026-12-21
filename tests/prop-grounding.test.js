import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

function installDomStub() {
  const makeContext = () => new Proxy({}, {
    get(target, prop) {
      if (prop === 'measureText') return () => ({ width: 8 });
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (!(prop in target)) target[prop] = () => undefined;
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => makeContext() }),
  };
}
installDomStub();

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { BalloonFortBatch } = await import('../src/render/board/BalloonFort.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { LEVELS } = await import('../src/levels/index.js');

const PLAY_DECK_Y = 0.13;
const GROUND_TOL = 0.02;

// Features that are intentionally off-coast, airborne, underwater/rim-hanging, or sky overlays.
const NON_GROUND_FEATURES = new Set([
  'mesa-landmark', 'mirage', 'skyline-towers', 'wave-ribbons',
  'dock', 'constellation', 'fireflies', 'icicles', 'aurora', 'mist',
]);

// Expected Y offset from island.heightAt(x, z) for each instanced mesh inside a feature.
// Values are functions (scaleY, meshIndex) => expectedOffsetFromGroundY.
const INSTANCE_Y_EXPECTATIONS = {
  logs: () => 0,
  ferns: () => 0,
  conduits: () => 0.04,
  'tide-pools': () => 0.02,
  'crystal-clusters': () => 0,
  'glow-mushrooms': (_sy, idx) => (idx === 0 ? 0.09 : 0.2),
  'basalt-columns': (sy) => sy / 2,
  ripples: () => 0.035,
  lollipops: (sy, idx) => (idx === 0 ? 0.78 * sy : 0.35 * sy),
  'candy-rocks': (sy) => 0.18 * sy,
  'crop-rows': (_sy, idx) => (idx === 0 ? 0.02 : 0.09),
  fence: (_sy, idx) => (idx === 0 ? 0.2 : null), // rails span between posts at average height
};

function makeBoard() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  scene.fog = new THREE.Fog('#ffffff', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  const board = new BoardScene({ scene, camera, setEnvironment() {} }, QUALITY_PRESETS.high);
  board.resize(1280, 800);
  return board;
}

test('ground-contacting biome features and terrain landmarks across levels 1-12 stay on-island and grounded', () => {
  const board = makeBoard();
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const box = new THREE.Box3();
  let checkedFeatures = 0;
  let checkedLandmarks = 0;

  for (let i = 0; i < 12; i++) {
    const level = LEVELS[i];
    board.loadLevel(level, QUALITY_PRESETS.high);
    board.setMode('game');
    board.environment.updateMatrixWorld(true);
    const island = board.island;
    assert.ok(island, `level ${level.id} builds a procedural island`);

    // 1. Check every ground-contacting feature system.
    for (const system of board.featureSystems) {
      if (NON_GROUND_FEATURES.has(system.id)) continue;
      checkedFeatures += 1;

      if (system.id in INSTANCE_Y_EXPECTATIONS) {
        const expectedFn = INSTANCE_Y_EXPECTATIONS[system.id];
        let instMeshIdx = 0;
        system.group.traverse((obj) => {
          if (!obj.isInstancedMesh) return;
          const idx = instMeshIdx++;
          for (let k = 0; k < obj.count; k++) {
            obj.getMatrixAt(k, mat);
            mat.premultiply(obj.matrixWorld);
            mat.decompose(pos, quat, scl);
            assert.ok(
              island.contains(pos.x, pos.z),
              `level ${level.id} (${board.biome.id}) ${system.id}[${idx}][${k}] at (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)}) must be on-island`,
            );
            const expectedOffset = expectedFn(scl.y, idx);
            if (expectedOffset !== null) {
              const targetY = island.heightAt(pos.x, pos.z) + expectedOffset;
              const diff = Math.abs(pos.y - targetY);
              assert.ok(
                diff <= GROUND_TOL,
                `level ${level.id} (${board.biome.id}) ${system.id}[${idx}][${k}] y=${pos.y.toFixed(4)} expected ${targetY.toFixed(4)} (diff ${diff.toFixed(4)})`,
              );
            }
          }
        });
        continue;
      }

      if (system.id === 'frosting') {
        system.group.traverse((obj) => {
          if (!obj.isInstancedMesh) return;
          for (let k = 0; k < obj.count; k++) {
            obj.getMatrixAt(k, mat);
            mat.premultiply(obj.matrixWorld);
            pos.setFromMatrixPosition(mat);
            assert.ok(island.contains(pos.x, pos.z), `level ${level.id} frosting[${k}] must be on-island`);
            const groundY = island.heightAt(pos.x, pos.z);
            assert.ok(
              pos.y <= groundY - 0.02 && pos.y >= groundY - 0.16,
              `level ${level.id} frosting[${k}] y=${pos.y.toFixed(4)} should hang from coast lip height ${groundY.toFixed(4)}`,
            );
          }
        });
        continue;
      }

      if (system.id === 'snowman') {
        const mesh = system.group.children[0];
        if (mesh) {
          mesh.getWorldPosition(pos);
          assert.ok(island.contains(pos.x, pos.z), `level ${level.id} snowman must be on-island`);
          const diff = Math.abs(pos.y - island.heightAt(pos.x, pos.z));
          assert.ok(diff <= GROUND_TOL, `level ${level.id} snowman diff ${diff.toFixed(4)}`);
        }
        continue;
      }

      if (system.id === 'frozen-pond') {
        const pond = system.group.children[0];
        if (pond) {
          pond.getWorldPosition(pos);
          assert.ok(island.contains(pos.x, pos.z), `level ${level.id} frozen-pond must be on-island`);
          const diff = Math.abs(pos.y - (island.heightAt(pos.x, pos.z) + 0.02));
          assert.ok(diff <= GROUND_TOL, `level ${level.id} frozen-pond diff ${diff.toFixed(4)}`);
        }
        continue;
      }

      if (system.id === 'tumbleweed') {
        const mesh = system.group.children[0];
        if (mesh && mesh.visible) {
          mesh.getWorldPosition(pos);
          assert.ok(island.contains(pos.x, pos.z), `level ${level.id} tumbleweed must be on-island`);
          const expectedY = island.heightAt(pos.x, pos.z) + 0.29 * mesh.scale.y;
          const diff = Math.abs(pos.y - expectedY);
          assert.ok(diff <= GROUND_TOL, `level ${level.id} tumbleweed diff ${diff.toFixed(4)}`);
        }
        continue;
      }

      // Ground-resting anchored landmarks (rootstack, circuit-stack, hologram-card, lighthouse, echo-arch):
      // Verify the landmark's anchored XZ is on-island and its Y shift matches island.heightAt(x, z) - 0.13 * scale.
      if (['rootstack', 'circuit-stack', 'hologram-card', 'lighthouse', 'echo-arch'].includes(system.id)) {
        box.setFromObject(system.group);
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        assert.ok(island.contains(cx, cz), `level ${level.id} ${system.id} center must be on-island`);
        // The landmark's group.position.y was shifted from 0 by island.heightAt(anchor) - PLAY_DECK_Y * scale.
        // Confirm it is elevated onto the terrain (not stuck at legacy y = 0 when terrain rises).
        const s = system.group.scale.y;
        const groundAtCenter = island.heightAt(cx, cz);
        assert.ok(
          Math.abs(system.group.position.y - (groundAtCenter - PLAY_DECK_Y * s)) < 0.35,
          `level ${level.id} ${system.id} y shift ${system.group.position.y.toFixed(3)} tracks terrain ${groundAtCenter.toFixed(3)}`,
        );
      }
    }

    // 2. Check terrain landmarks inside Terrain: <style>.
    const terrainGroup = board.environment.children.find((c) => c.name && c.name.startsWith('Terrain:'));
    if (terrainGroup) {
      terrainGroup.traverse((obj) => {
        if (!obj.isMesh || obj.isInstancedMesh) return;
        checkedLandmarks += 1;
        obj.updateMatrixWorld(true);
        // Volcano pillars merge left/right into one mesh with position.y === 0 and per-pillar Y baked into vertices.
        if (terrainGroup.name === 'Terrain: volcano' && obj.position.y === 0) {
          const positionAttr = obj.geometry.attributes.position;
          const left = { minY: Infinity, sumX: 0, count: 0 };
          const right = { minY: Infinity, sumX: 0, count: 0 };
          for (let v = 0; v < positionAttr.count; v++) {
            pos.fromBufferAttribute(positionAttr, v).applyMatrix4(obj.matrixWorld);
            const bucket = positionAttr.getX(v) < 0 ? left : right;
            if (pos.y < bucket.minY) bucket.minY = pos.y;
            bucket.sumX += pos.x;
            bucket.count += 1;
          }
          for (const side of [left, right]) {
            if (!side.count) continue;
            const px = side.sumX / side.count;
            const pz = obj.position.z;
            assert.ok(island.contains(px, pz), `level ${level.id} volcano pillar at (${px.toFixed(2)}, ${pz.toFixed(2)}) must be on-island`);
            const diff = Math.abs(side.minY - island.heightAt(px, pz));
            assert.ok(diff <= GROUND_TOL, `level ${level.id} volcano pillar minY=${side.minY.toFixed(4)} expected ${island.heightAt(px, pz).toFixed(4)}`);
          }
          return;
        }
        pos.setFromMatrixPosition(obj.matrixWorld);
        assert.ok(
          island.contains(pos.x, pos.z),
          `level ${level.id} ${terrainGroup.name} landmark at (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)}) must be on-island`,
        );
        const diff = Math.abs(pos.y - island.heightAt(pos.x, pos.z));
        assert.ok(
          diff <= GROUND_TOL,
          `level ${level.id} ${terrainGroup.name} landmark y=${pos.y.toFixed(4)} expected ${island.heightAt(pos.x, pos.z).toFixed(4)} (diff ${diff.toFixed(4)})`,
        );
      });
    }
  }

  assert.ok(checkedFeatures >= 15, `checked ground-contacting features (${checkedFeatures})`);
  assert.ok(checkedLandmarks >= 4, `checked terrain landmarks (${checkedLandmarks})`);
  board.dispose();
});

test('BalloonFortBatch tethers stay anchored to mooring posts and swaying basket across 0-20s', () => {
  const POSTS = [[0.52, -0.74], [0.9, -0.34]];
  const cx = 1.0;
  const cy = 2.75;
  const cz = -0.8;
  const R = 0.72;
  const neckY = cy + R * 1.18 * Math.cos(Math.PI * 0.94);
  const basketY = neckY - 0.62;

  const parent = new THREE.Group();
  const batch = new BalloonFortBatch(parent, 4);

  // Zero balloon forts edge case: tether count stays 0.
  batch.load([], new Map());
  assert.equal(batch.tethers.count, 0, 'zero balloon forts sets tether count to 0');

  const positions = new Map([
    ['f1', new THREE.Vector3(-3.2, 0.13, 1.4)],
    ['f2', new THREE.Vector3(2.8, 0.13, -1.9)],
    ['f3', new THREE.Vector3(0.5, 0.13, 2.2)],
  ]);
  const ids = ['f1', 'f2', 'f3'];
  const towers = ids.map((id) => ({ id, owner: 'player' }));
  batch.load(ids, positions);
  assert.equal(batch.tethers.count, ids.length * POSTS.length, 'two tethers per balloon fort');

  const creamMat = new THREE.Matrix4();
  const tetherMat = new THREE.Matrix4();
  const bottom = new THREE.Vector3();
  const top = new THREE.Vector3();
  const expectedPost = new THREE.Vector3();
  const expectedBasket = new THREE.Vector3();

  const sweep = (reducedMotion) => {
    batch.setReducedMotion(reducedMotion);
    let firstSnapshot = null;
    for (let step = 0; step <= 80; step++) {
      const elapsed = (step / 80) * 20;
      batch.sync(towers, elapsed);
      for (let i = 0; i < ids.length; i++) {
        const p = positions.get(ids[i]);
        batch.cream.getMatrixAt(i, creamMat);
        for (let j = 0; j < POSTS.length; j++) {
          const [px, pz] = POSTS[j];
          batch.tethers.getMatrixAt(i * POSTS.length + j, tetherMat);
          bottom.set(0, 0, 0).applyMatrix4(tetherMat);
          top.set(0, 1, 0).applyMatrix4(tetherMat);
          expectedPost.set(p.x + px, p.y + 0.6, p.z + pz);
          expectedBasket.set(cx + (px - cx) * 0.25, basketY + 0.05, cz + (pz - cz) * 0.25).applyMatrix4(creamMat);
          const postErr = bottom.distanceTo(expectedPost);
          const basketErr = top.distanceTo(expectedBasket);
          assert.ok(
            postErr < 0.0001,
            `t=${elapsed.toFixed(2)}s fort=${ids[i]} post=${j} reduced=${reducedMotion}: post error ${postErr}`,
          );
          assert.ok(
            basketErr < 0.0001,
            `t=${elapsed.toFixed(2)}s fort=${ids[i]} post=${j} reduced=${reducedMotion}: basket error ${basketErr}`,
          );
        }
      }
      if (reducedMotion) {
        const snap = Array.from(batch.tethers.instanceMatrix.array.slice(0, batch.tethers.count * 16));
        if (!firstSnapshot) firstSnapshot = snap;
        else assert.deepEqual(snap, firstSnapshot, 'reducedMotion freezes tether matrices');
      }
    }
  };

  sweep(false);
  sweep(true);
  assert.doesNotThrow(() => batch.dispose(), 'BalloonFortBatch disposes cleanly');
});
