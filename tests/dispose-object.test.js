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

const { disposeObject } = await import('../src/engine/Entity.js');
const { createFortBaseTexture } = await import('../src/render/textures.js');
const { FortBatch } = await import('../src/render/board/FortBatch.js');
const { PathBatch } = await import('../src/render/board/PathBatch.js');
const { CadetBatch } = await import('../src/render/animals/CadetBatch.js');
const { ArticulatedCadetBatch } = await import('../src/render/animals/ArticulatedCadetBatch.js');
const { BalloonFlightBatch } = await import('../src/render/animals/BalloonFlightBatch.js');

function spyDispose(target) {
  let calls = 0;
  const original = target.dispose.bind(target);
  target.dispose = () => {
    calls += 1;
    return original();
  };
  return () => calls;
}

test('disposeObject(root) defaults to disposing deduplicated geometries, single/array materials, and textures', () => {
  const root = new THREE.Group();
  const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
  const uniqueGeo = new THREE.SphereGeometry(0.5, 6, 4);
  const sharedTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const arrayTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);

  const sharedMat = new THREE.MeshStandardMaterial({ map: sharedTex });
  const arrayMatA = new THREE.MeshBasicMaterial({ map: sharedTex });
  const arrayMatB = new THREE.MeshBasicMaterial({ alphaMap: arrayTex });

  const geoCalls = [spyDispose(sharedGeo), spyDispose(uniqueGeo)];
  const matCalls = [spyDispose(sharedMat), spyDispose(arrayMatA), spyDispose(arrayMatB)];
  const texCalls = [spyDispose(sharedTex), spyDispose(arrayTex)];

  const child = new THREE.Group();
  child.add(new THREE.Mesh(sharedGeo, sharedMat));
  child.add(new THREE.Mesh(sharedGeo, [sharedMat, arrayMatA, arrayMatB]));
  root.add(child, new THREE.Mesh(uniqueGeo, [arrayMatA, arrayMatB]));

  disposeObject(root);

  for (const count of geoCalls) assert.equal(count(), 1, 'each unique geometry disposed once');
  for (const count of matCalls) assert.equal(count(), 1, 'each unique material disposed once');
  for (const count of texCalls) assert.equal(count(), 1, 'each unique texture disposed once');
});

test('disposeObject(root, { disposeTextures: false }) disposes geometries and materials without disposing textures', () => {
  const root = new THREE.Group();
  const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
  const singleTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const arrayTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);

  const singleMat = new THREE.MeshStandardMaterial({ map: singleTex });
  const arrayMat = new THREE.MeshBasicMaterial({ map: arrayTex });

  const geoCalls = spyDispose(sharedGeo);
  const singleMatCalls = spyDispose(singleMat);
  const arrayMatCalls = spyDispose(arrayMat);
  const singleTexCalls = spyDispose(singleTex);
  const arrayTexCalls = spyDispose(arrayTex);

  root.add(new THREE.Mesh(sharedGeo, singleMat));
  root.add(new THREE.Mesh(sharedGeo, [singleMat, arrayMat]));

  disposeObject(root, { disposeTextures: false });

  assert.equal(geoCalls(), 1, 'shared geometry disposed once');
  assert.equal(singleMatCalls(), 1, 'single material disposed once');
  assert.equal(arrayMatCalls(), 1, 'array material disposed once');
  assert.equal(singleTexCalls(), 0, 'single material texture must not be disposed');
  assert.equal(arrayTexCalls(), 0, 'array material texture must not be disposed');
});

test('FortBatch.dispose() disposes contact.map once and preserves the shared cached fort base texture', () => {
  const cachedBaseTex = createFortBaseTexture();
  assert.ok(cachedBaseTex, 'cached fort base texture should be created with DOM stub');
  const baseTexCalls = spyDispose(cachedBaseTex);

  const parent = new THREE.Group();
  const batch = new FortBatch(parent, 8);
  assert.equal(batch.materials.cream.map, cachedBaseTex, 'cream material uses shared cached texture');

  const contactMap = batch.materials.contact.map;
  assert.ok(contactMap, 'contact material owns a contact shadow texture');
  const contactMapCalls = spyDispose(contactMap);

  const geoSpies = new Map();
  const matSpies = new Map();
  batch.group.traverse((object) => {
    if (object.geometry && !geoSpies.has(object.geometry)) {
      geoSpies.set(object.geometry, spyDispose(object.geometry));
    }
    const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const mat of list) {
      if (!matSpies.has(mat)) matSpies.set(mat, spyDispose(mat));
    }
  });

  batch.dispose();

  assert.equal(baseTexCalls(), 0, 'cached createFortBaseTexture() must never be disposed');
  assert.equal(contactMapCalls(), 1, 'batch-owned contact.map must be disposed once');
  for (const count of geoSpies.values()) assert.equal(count(), 1, 'each FortBatch geometry disposed once');
  for (const count of matSpies.values()) assert.equal(count(), 1, 'each FortBatch material disposed once');
  assert.equal(parent.children.length, 0, 'FortBatch group removed from parent');
});

test('BalloonFlightBatch.dispose() disposes shared geometries and materials only once', () => {
  const parent = new THREE.Group();
  const batch = new BalloonFlightBatch(parent, { tier: 'high' });
  assert.equal(batch.hull.geometry, batch.envelope.geometry, 'hull shares envelope geometry');

  const sharedMat = batch.envelopeMaterial;
  const extraMesh = new THREE.Mesh(batch.envelope.geometry, sharedMat);
  batch.group.add(extraMesh);

  const geoSpies = new Map();
  const matSpies = new Map();
  batch.group.traverse((object) => {
    if (object.geometry && !geoSpies.has(object.geometry)) {
      geoSpies.set(object.geometry, spyDispose(object.geometry));
    }
    if (object.material && !matSpies.has(object.material)) {
      matSpies.set(object.material, spyDispose(object.material));
    }
  });

  batch.dispose();

  assert.equal(geoSpies.get(batch.envelope.geometry)(), 1, 'shared envelope/hull geometry disposed once');
  assert.equal(matSpies.get(sharedMat)(), 1, 'shared envelope material disposed once');
  for (const count of geoSpies.values()) assert.equal(count(), 1, 'each BalloonFlightBatch geometry disposed once');
  for (const count of matSpies.values()) assert.equal(count(), 1, 'each BalloonFlightBatch material disposed once');
  assert.equal(parent.children.length, 0, 'BalloonFlightBatch group removed from parent');
});

test('ArticulatedCadetBatch.dispose() disposes every variant partTex.texture and variant material cleanly', () => {
  const parent = new THREE.Group();
  const batch = new ArticulatedCadetBatch(parent, 16);

  // Also test a detached variant material not attached to any mesh in this.group.
  const detachedOutline = new THREE.MeshBasicMaterial();
  const originalOutline = batch.variants[0].outlineMaterial;
  batch.variants[0].outlineMaterial = detachedOutline;

  const partTexSpies = batch.variants.map((v) => spyDispose(v.partTex.texture));
  const variantMatSpies = new Map();
  for (const v of batch.variants) {
    for (const mat of [v.materials.body, v.materials.accent, v.outlineMaterial]) {
      if (!variantMatSpies.has(mat)) variantMatSpies.set(mat, spyDispose(mat));
    }
  }
  const originalOutlineCalls = spyDispose(originalOutline);

  const geoSpies = new Map();
  batch.group.traverse((object) => {
    if (object.geometry && !geoSpies.has(object.geometry)) {
      geoSpies.set(object.geometry, spyDispose(object.geometry));
    }
  });

  batch.dispose();

  for (const count of partTexSpies) assert.equal(count(), 1, 'every variant partTex.texture disposed once');
  for (const count of variantMatSpies.values()) assert.equal(count(), 1, 'every variant material disposed once');
  assert.equal(originalOutlineCalls(), 1, 'group-attached outline material disposed once');
  for (const count of geoSpies.values()) assert.equal(count(), 1, 'each ArticulatedCadetBatch geometry disposed once');
  assert.equal(parent.children.length, 0, 'ArticulatedCadetBatch and owned legacy groups removed from parent');
});

test('CadetBatch.dispose() and PathBatch.dispose() deduplicate disposal and clean up state', () => {
  const cadetParent = new THREE.Group();
  const cadets = new CadetBatch(cadetParent, 16);
  const cadetGeoSpies = new Map();
  const cadetMatSpies = new Map();
  cadets.group.traverse((object) => {
    if (object.geometry && !cadetGeoSpies.has(object.geometry)) {
      cadetGeoSpies.set(object.geometry, spyDispose(object.geometry));
    }
    if (object.material && !cadetMatSpies.has(object.material)) {
      cadetMatSpies.set(object.material, spyDispose(object.material));
    }
  });
  cadets.dispose();
  for (const count of cadetGeoSpies.values()) assert.equal(count(), 1);
  for (const count of cadetMatSpies.values()) assert.equal(count(), 1);
  assert.equal(cadetParent.children.length, 0);
  assert.equal(cadets.poseCount, 0);
  assert.equal(cadets.poses.length, 0);

  const pathParent = new THREE.Group();
  const paths = new PathBatch(pathParent);
  const pathGeoSpies = new Map();
  const pathMatSpies = new Map();
  paths.group.traverse((object) => {
    if (object.geometry && !pathGeoSpies.has(object.geometry)) {
      pathGeoSpies.set(object.geometry, spyDispose(object.geometry));
    }
    if (object.material && !pathMatSpies.has(object.material)) {
      pathMatSpies.set(object.material, spyDispose(object.material));
    }
  });
  paths.dispose();
  for (const count of pathGeoSpies.values()) assert.equal(count(), 1);
  for (const count of pathMatSpies.values()) assert.equal(count(), 1);
  assert.equal(pathParent.children.length, 0);
});
