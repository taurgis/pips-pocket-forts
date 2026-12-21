// SPDX-License-Identifier: MIT
// Rest-pose turntable of the animal rigs for look-development.
//   ?species=all|squirrel|...  ?tier=low|medium|high  ?yaw=<deg>  ?pitch=<deg>
//   ?zoom=<k> (1 = whole row / single animal framed)  ?owner=<css colour>
//   ?w=<px>&h=<px> canvas size (default window).
import * as THREE from 'three';
import { ANIMAL_VARIANTS } from '/src/render/animals/animal-variants.js';
import { buildSpeciesRig } from '/src/render/animals/animal-rig.js';
import { VARIANT_TO_SPECIES } from '/src/render/animals/animal-rig-data.js';

const q = new URLSearchParams(location.search);
const tier = q.get('tier') || 'high';
const which = q.get('species') || 'all';
const yaw = THREE.MathUtils.degToRad(parseFloat(q.get('yaw') || '28'));
const pitch = THREE.MathUtils.degToRad(parseFloat(q.get('pitch') || '34'));
const zoom = parseFloat(q.get('zoom') || '1');
const W = parseInt(q.get('w') || window.innerWidth, 10);
const H = parseInt(q.get('h') || window.innerHeight, 10);
const owner = new THREE.Color(q.get('owner') || '#19b8d0');

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfe9d8');
scene.add(new THREE.HemisphereLight('#fff6e6', '#8fbf9f', 2.0));
const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
sun.position.set(-3, 6, 4);
scene.add(sun);

const list = ANIMAL_VARIANTS.filter((v) => which === 'all' || VARIANT_TO_SPECIES[v.id] === which);
const spacing = 1.1;
const stats = [];
list.forEach((variant, i) => {
  const species = VARIANT_TO_SPECIES[variant.id];
  const rig = buildSpeciesRig(species, variant.colors, tier);
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const accMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, color: owner });
  g.add(new THREE.Mesh(rig.body, bodyMat), new THREE.Mesh(rig.accent, accMat));
  g.position.x = (i - (list.length - 1) / 2) * spacing;
  scene.add(g);
  stats.push(`${species}: ${rig.triangles.total} tris (body ${rig.triangles.body} + accent ${rig.triangles.accent})`);
});
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e9dcb8', roughness: 1 }));
ground.position.y = -0.02;
scene.add(ground);

const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
const dist = (list.length === 1 ? 2.7 : 5.6) / zoom;
const target = new THREE.Vector3(0, 0.55, 0);
cam.position.set(
  Math.sin(yaw) * Math.cos(pitch) * dist,
  target.y + Math.sin(pitch) * dist,
  Math.cos(yaw) * Math.cos(pitch) * dist,
);
cam.lookAt(target);
renderer.render(scene, cam);
document.getElementById('out').textContent = `tier=${tier}\n${stats.join('\n')}`;
document.title = 'DONE';
window.__DONE__ = true;
