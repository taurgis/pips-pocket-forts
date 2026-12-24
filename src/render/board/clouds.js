/**
 * @file The clouds round the floating island: solid puffs with a lit top that
 * drift below its rim, and the smoke of the volcano. BoardScene moves them
 * (updateClouds); here they are only made.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../canvas-textures.js';
import { cloudColours } from './world-lands.js';

/** One cloud: balls that sit in each other, lit from above, with a flat foot. */
export function cloudGeometry(biome) {
  const [top, under] = cloudColours(biome.id).map((c) => new THREE.Color(c));
  const sky = new THREE.Color(biome.sky);
  const parts = [[-1.5, 0, 0.1, 0.75], [-0.55, 0.28, -0.1, 1.1], [0.6, 0.18, 0.15, 0.95], [1.5, 0, 0, 0.62], [0.05, 0, 0.7, 0.8]].map(([x, y, z, r]) => {
    const ball = new THREE.SphereGeometry(r, 9, 6).toNonIndexed().translate(x, y, z);
    ball.deleteAttribute('uv');
    const at = ball.attributes.position;
    const colours = [];
    const c = new THREE.Color();
    for (let i = 0; i < at.count; i += 1) {
      const y0 = Math.max(-0.35, at.getY(i));
      at.setY(i, y0);
      const light = Math.max(0, Math.min(1, 0.32 + ((y0 - y) / r) * 0.6 - ((at.getX(i) - x) / r) * 0.2));
      c.copy(under).lerp(top, light).lerp(sky, 0.16);
      colours.push(c.r, c.g, c.b);
    }
    ball.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    return ball;
  });
  const cloud = mergeGeometries(parts, false);
  parts.forEach((part) => part.dispose());
  return cloud;
}

function cloudMesh(geometry, material, data) {
  const mesh = new THREE.InstancedMesh(geometry, material, data.length);
  mesh.frustumCulled = false;
  mesh.name = 'Clouds';
  return mesh;
}

/** Nine clouds round the island, below its rim: a ring, so that none lies under a fort. */
export function createCloudRing(biome, { seed, width, depth }) {
  const random = seededRandom(seed * 811 + 3);
  const data = [];
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2 + random() * 0.4;
    const far = 1.02 + random() * 0.75;
    const s = 0.8 + random() * 0.9;
    data.push({ x: Math.cos(a) * (width * 0.5 * far + 3.5), y: -4.5 - random() * 4, z: Math.sin(a) * (depth * 0.5 * far + 3.5), sx: s, sy: s * 0.62, sz: s * 0.8, phase: random() * 6 });
  }
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  return { mesh: cloudMesh(cloudGeometry(biome), material, data), data };
}

/**
 * Smoke in seven small clusters, rising above `source` (the crater), or low
 * round the island when there is none.
 */
export function createSmoke(descriptor, { seed, source, base, width, depth }) {
  const random = seededRandom(seed * 811 + 3);
  const data = [];
  for (let cloud = 0; cloud < 7; cloud += 1) {
    let baseX;
    let baseY;
    let baseZ;
    if (source) {
      baseX = source.x + (random() - 0.5) * 1.5;
      baseY = base + random() * 1.6;
      baseZ = source.z + (random() - 0.5) * 1.5;
    } else {
      baseX = (random() - 0.5) * (width + 12);
      baseY = -1.4 - random() * 2.2;
      baseZ = (random() - 0.5) * (depth + 8);
    }
    for (let part = 0; part < 4; part += 1) {
      data.push({ x: baseX + (part - 1.5) * 0.75, y: baseY + (part % 2) * 0.18, z: baseZ, sx: 0.85 + random() * 0.5, sy: 0.42 + random() * 0.2, sz: 0.65 + random() * 0.35, phase: random() * Math.PI * 2 });
    }
  }
  const material = new THREE.MeshBasicMaterial({ color: descriptor.color, transparent: true, opacity: descriptor.opacity, depthWrite: false });
  return { mesh: cloudMesh(new THREE.SphereGeometry(1, 12, 8), material, data), data };
}
