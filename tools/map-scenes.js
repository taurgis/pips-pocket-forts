/**
 * @file What the island map shows, drawn by the game's own code, for
 * `npm run map` of pips-engine: the sea of each chapter seen from above, one
 * real island for every ten levels, and a cloud.
 */

import { Box3, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { createGame } from '../src/core/simulation.js';
import { LEVELS } from '../src/levels/index.js';
import { Engine } from '../src/render/Engine.js';
import { QUALITY_PRESETS } from '../src/render/QualityManager.js';
import { getBiomeVariant } from '../src/render/biomes/biome-variants.js';
import { BoardScene } from '../src/render/board/BoardScene.js';
import { cloudGeometry } from '../src/render/board/clouds.js';
import { createWorldBelow } from '../src/render/board/world-below.js';
import { ISLANDS, LANDS } from '../src/ui/map/lands.js';

export const map = {
  folder: 'src/ui/map/places',
  places: [...new Set(LANDS)],
  wide: 960,
  // The map itself shows him, alive (src/ui/pip/).
  pip: false,
  budget: 500,
  things: Object.fromEntries([...ISLANDS.map((id) => [`island-${id}`, 400]), ['cloud', 300]]),
};

/** What hangs in the air or tells the state of a battle. */
const AWAY = /cloud|weather|label|world below|aura|mist|rain|halo|drag|stream|balloon|constellation|aurora|fireflies|foam|wave/i;

/** Straight on. The land from as high as on a phone; an island a little lower, so that it is seen to hang. */
const PITCH = { land: 0.95, thing: 0.8 };
const AWAY_FROM = 26;

function look(camera, half, middle, pitch = PITCH.thing) {
  camera.position.set(middle.x, middle.y + Math.sin(pitch) * AWAY_FROM, middle.z + Math.cos(pitch) * AWAY_FROM);
  camera.lookAt(middle);
  camera.far = 200;
  Object.assign(camera, { left: -half * 4 / 3, right: half * 4 / 3, top: half, bottom: -half });
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

function setUp(canvas) {
  const engine = new Engine(canvas);
  engine.renderer.setPixelRatio(2);
  engine.renderer.setSize(1024, 768, false);
  return engine;
}

/** The land far below an island of that landscape. */
export function place(name, canvas) {
  const { renderer, scene, camera } = setUp(canvas);
  const biome = getBiomeVariant(name);
  // No island hangs over it, so it throws no shade.
  const below = createWorldBelow(biome, { seed: 7 + LANDS.indexOf(name), tier: 'high', width: 0.001, depth: 0.001 });
  scene.add(below);
  Object.assign(scene.fog, { near: 900, far: 1000 });
  look(camera, 21, new Vector3(0, -13, -4), PITCH.land);
  return { renderer, scene, camera, sky: biome.sky, behind: biome.sky, foot: false };
}

/** On so small a picture the forts would be dots: each stands there larger, on its own place. */
function largerForts({ fortBatch, positions }, times = 1.7) {
  const [at, matrix, grown] = [new Vector3(), new Matrix4(), new Matrix4()];
  const places = [...positions.values()];
  fortBatch.group.traverse((node) => {
    if (!node.isInstancedMesh) return;
    for (let i = 0; i < node.count; i += 1) {
      node.getMatrixAt(i, matrix);
      at.setFromMatrixPosition(matrix);
      const near = places.reduce((a, b) => (Math.hypot(a.x - at.x, a.z - at.z) <= Math.hypot(b.x - at.x, b.z - at.z) ? a : b));
      grown.makeTranslation(near.x * (1 - times), near.y * (1 - times), near.z * (1 - times)).scale(new Vector3(times, times, times));
      node.setMatrixAt(i, grown.multiply(matrix));
    }
    node.instanceMatrix.needsUpdate = true;
  });
}

export function thing(name, canvas) {
  const engine = setUp(canvas);
  const { renderer, scene, camera } = engine;
  if (name === 'cloud') {
    scene.add(new Mesh(cloudGeometry(getBiomeVariant('meadow')), new MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
    look(camera, 2.2, new Vector3());
    return { renderer, scene, camera };
  }
  const level = LEVELS[Number(name.split('-')[1]) - 1];
  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  board.resize(1024, 768);
  board.loadLevel(level, QUALITY_PRESETS.high);
  board.setMode('game');
  board.setReducedMotion(true);
  board.update(0, 0, createGame(level));
  scene.traverse((node) => { if (node !== scene && AWAY.test(node.name)) node.visible = false; });
  Object.assign(scene.fog, { near: 900, far: 1000 });
  largerForts(board);
  const bounds = board.islandBounds();
  const middle = new Vector3((bounds.minX + bounds.maxX) / 2, -0.4, (bounds.minZ + bounds.maxZ) / 2);
  look(camera, 10, middle);
  // Near enough to fill the picture.
  const box = new Box3(new Vector3(bounds.minX, -3, bounds.minZ), new Vector3(bounds.maxX, 7, bounds.maxZ));
  const seen = box.clone().applyMatrix4(new Matrix4().copy(camera.matrixWorldInverse));
  look(camera, Math.max(seen.max.y - seen.min.y, (seen.max.x - seen.min.x) * 0.75) / 2, middle);
  return { renderer, scene, camera, edge: { colour: '#173f45', wide: 4 } };
}
