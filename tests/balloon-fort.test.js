import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BalloonFortBatch } from '../src/render/board/BalloonFort.js';
import { QUALITY_PRESETS } from '../src/render/QualityManager.js';

function makeBalloonWorld() {
  const parent = new THREE.Group();
  const positions = new Map([
    ['f1', new THREE.Vector3(-2, 0.2, 1.5)],
    ['f2', new THREE.Vector3(3.5, 0.2, -1.0)],
  ]);
  return { parent, positions, ids: ['f1', 'f2'] };
}

test('setQuality toggles castShadow on medium/high, keeps receiveShadow false, and keeps outline hulls non-casting', () => {
  const { parent, positions, ids } = makeBalloonWorld();
  const batch = new BalloonFortBatch(parent, 4);
  batch.load(ids, positions);

  // Low tier: shadows off, outlines off
  batch.setQuality(QUALITY_PRESETS.low);
  for (const mesh of [batch.ground, batch.cream, batch.tint]) {
    assert.equal(mesh.castShadow, false, `low: ${mesh.name} castShadow false`);
    assert.equal(mesh.receiveShadow, false, `low: ${mesh.name} receiveShadow false`);
  }
  for (const hull of batch.hulls) {
    assert.equal(hull.visible, false, 'low: hull hidden');
    assert.equal(hull.castShadow, false, 'low: hull never casts shadow');
  }
  assert.equal(batch.shadow.visible, false, 'low: contact shadow hidden to preserve draw-call budget');
  assert.equal(batch.shadow.castShadow, false);
  assert.equal(batch.shadow.receiveShadow, false);

  // Medium tier: shadows on, outlines on, receiveShadow stays false
  batch.setQuality(QUALITY_PRESETS.medium);
  for (const mesh of [batch.ground, batch.cream, batch.tint]) {
    assert.equal(mesh.castShadow, true, `medium: ${mesh.name} castShadow true`);
    assert.equal(mesh.receiveShadow, false, `medium: ${mesh.name} receiveShadow false`);
  }
  for (const hull of batch.hulls) {
    assert.equal(hull.visible, true, 'medium: hull visible');
    assert.equal(hull.castShadow, false, 'medium: hull never casts shadow');
  }
  assert.equal(batch.shadow.visible, true, 'medium: contact shadow visible');

  // High tier: shadows on, outlines on, receiveShadow stays false
  batch.setQuality(QUALITY_PRESETS.high);
  for (const mesh of [batch.ground, batch.cream, batch.tint]) {
    assert.equal(mesh.castShadow, true, `high: ${mesh.name} castShadow true`);
    assert.equal(mesh.receiveShadow, false, `high: ${mesh.name} receiveShadow false`);
  }
  for (const hull of batch.hulls) {
    assert.equal(hull.visible, true, 'high: hull visible');
    assert.equal(hull.castShadow, false, 'high: hull never casts shadow');
  }
  assert.equal(batch.shadow.visible, true, 'high: contact shadow visible');

  // High tier with shadows explicitly disabled
  batch.setQuality({ ...QUALITY_PRESETS.high, shadows: false });
  for (const mesh of [batch.ground, batch.cream, batch.tint]) {
    assert.equal(mesh.castShadow, false, `shadows=false: ${mesh.name} castShadow false`);
  }

  batch.dispose();
});

test('contact shadow disc sits under BALLOON_LAYOUT (cx, cz) and scales with balloon bob in writeBalloons', () => {
  const { parent, positions, ids } = makeBalloonWorld();
  const batch = new BalloonFortBatch(parent, 4);

  assert.ok(batch.shadow instanceof THREE.InstancedMesh);
  assert.ok(batch.materials.shadow instanceof THREE.ShaderMaterial);
  assert.equal(batch.materials.shadow.polygonOffset, true);
  assert.equal(batch.materials.shadow.depthWrite, false);
  assert.equal(batch.shadow.visible, false, 'hidden before load');
  assert.equal(batch.shadow.count, 0);

  batch.load(ids, positions);
  assert.equal(batch.shadow.count, 2);
  assert.equal(batch.shadow.visible, true);

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const balloonMat = new THREE.Matrix4();
  const balloonPos = new THREE.Vector3();
  const balloonScl = new THREE.Vector3();

  // Sample two times to observe bobbing and inverse shadow scale change
  const samples = [];
  for (const elapsed of [0, 1.1, 2.3]) {
    batch.writeBalloons(elapsed);
    batch.shadow.getMatrixAt(0, mat);
    mat.decompose(pos, quat, scl);
    const p = positions.get('f1');
    assert.ok(Math.abs(pos.x - (p.x + 1.0)) < 1e-5, 'shadow x offset matches BALLOON_LAYOUT.cx');
    assert.ok(Math.abs(pos.y - (p.y + 0.015)) < 1e-5, 'shadow y sits just above ground');
    assert.ok(Math.abs(pos.z - (p.z - 0.8)) < 1e-5, 'shadow z offset matches BALLOON_LAYOUT.cz');
    assert.ok(Math.abs(scl.x - scl.z) < 1e-5, 'shadow disc is circular');

    // Verify balloon meshes still have unit scale after shadow writes
    batch.cream.getMatrixAt(0, balloonMat);
    balloonMat.decompose(balloonPos, quat, balloonScl);
    assert.ok(Math.abs(balloonScl.x - 1) < 1e-5 && Math.abs(balloonScl.y - 1) < 1e-5 && Math.abs(balloonScl.z - 1) < 1e-5);
    samples.push({ balloonY: balloonPos.y, shadowScale: scl.x });
  }

  // Higher balloon bob yields smaller shadow disc diameter
  samples.sort((a, b) => a.balloonY - b.balloonY);
  assert.ok(samples[0].balloonY < samples[2].balloonY, 'balloon bobs vertically');
  assert.ok(samples[0].shadowScale > samples[2].shadowScale, 'higher balloon shrinks contact shadow disc');

  // Reduced motion freezes bob and shadow scale
  batch.setReducedMotion(true);
  batch.writeBalloons(0.5);
  batch.shadow.getMatrixAt(0, mat);
  mat.decompose(pos, quat, scl);
  const reducedA = scl.x;
  batch.writeBalloons(2.5);
  batch.shadow.getMatrixAt(0, mat);
  mat.decompose(pos, quat, scl);
  assert.equal(scl.x, reducedA, 'reduced motion keeps shadow scale constant');

  // Empty load hides shadow
  batch.load([], positions);
  assert.equal(batch.shadow.count, 0);
  assert.equal(batch.shadow.visible, false);

  batch.dispose();
});

test('dispose releases balloon fort shadow mesh, material, and removes group from parent', () => {
  const { parent, positions, ids } = makeBalloonWorld();
  const batch = new BalloonFortBatch(parent, 4);
  batch.load(ids, positions);

  let shadowGeoDisposed = 0;
  let shadowMatDisposed = 0;
  let meshGeoDisposed = 0;
  let matDisposed = 0;
  batch.shadow.geometry.addEventListener('dispose', () => shadowGeoDisposed++);
  batch.materials.shadow.addEventListener('dispose', () => shadowMatDisposed++);
  for (const mesh of batch.meshes) mesh.geometry.addEventListener('dispose', () => meshGeoDisposed++);
  for (const mat of Object.values(batch.materials)) mat.addEventListener('dispose', () => matDisposed++);

  batch.dispose();
  assert.equal(shadowGeoDisposed, 1, 'shadow geometry disposed');
  assert.equal(shadowMatDisposed, 1, 'shadow material disposed');
  assert.equal(meshGeoDisposed, 3, 'all fort mesh geometries disposed');
  assert.equal(matDisposed, Object.keys(batch.materials).length, 'all materials disposed');
  assert.equal(parent.children.length, 0, 'group removed from parent');
});
