import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ANIMAL_VARIANTS } from '../src/render/animals/animal-variants.js';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { CADET_BOB_MAX, CADET_GROUND_Y, resetClearanceRegistry } from '../src/render/animals/cadet-spatial.js';
import { ownerInfo } from '../src/render/palette.js';
import { QUALITY_PRESETS } from '../src/render/QualityManager.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';

const DT = 1 / 60;

function makeWorld(linkLength = 4) {
  const parent = new THREE.Group();
  const positions = new Map();
  positions.set('t1', new THREE.Vector3(0, 0.2, 0));
  positions.set('t2', new THREE.Vector3(linkLength, 0.2, 0));
  positions.set('t3', new THREE.Vector3(linkLength * 2, 0.2, 0));
  const groups = ANIMAL_VARIANTS.map((v) => ({
    from: 't1', to: 't2', owner: 'p1', progress: 0, variant: v.animal,
  }));
  return { parent, positions, groups };
}

/** March all groups at the engine's real rate (GROUP_SPEED = 0.4 link/s). */
function march(batch, groups, positions, frames, rate = 0.4) {
  for (let f = 0; f < frames; f++) {
    for (const g of groups) g.progress = Math.min(1, g.progress + rate * DT);
    batch.sync(groups, positions, f * DT);
  }
}

test('API surface mirrors CadetBatch', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  for (const m of ['attach', 'setLevelContext', 'sync', 'dispose', 'packParts']) {
    assert.equal(typeof batch[m], 'function', `missing ${m}`);
  }
  assert.equal(batch.reducedMotion, false);
  assert.equal(batch.variants.length, 5);
  assert.ok(batch.legacy instanceof CadetBatch);
  assert.equal(batch.legacy.group.visible, false, 'legacy meshes hidden');
  batch.dispose();
  assert.equal(parent.children.length, 0);
});

test('sync renders every species; counts match the legacy pose pipeline', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  march(batch, groups, positions, 90);
  assert.ok(batch.legacy.poseCount >= 5);
  for (let vi = 0; vi < 5; vi++) {
    assert.equal(batch.variants[vi].body.count, batch.legacy.variants[vi].count, `variant ${vi} count`);
    assert.equal(batch.variants[vi].body.count, batch.variants[vi].accent.count);
    assert.ok(batch.variants[vi].body.count >= 1, `variant ${vi} should have a cadet`);
  }
  // matrices + part texture finite
  for (const v of batch.variants) {
    for (let i = 0; i < v.body.instanceMatrix.array.length; i++) {
      assert.ok(Number.isFinite(v.body.instanceMatrix.array[i]));
    }
    for (let i = 0; i < v.partTex.data.length; i++) assert.ok(Number.isFinite(v.partTex.data[i]));
  }
  batch.dispose();
});

test('species matching: pose.variantIndex maps to the same variant id', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  march(batch, groups, positions, 30);
  for (let k = 0; k < batch.legacy.poseCount; k++) {
    const pose = batch.legacy.poses[k];
    assert.equal(batch.variants[pose.variantIndex].id, pose.variantId);
    assert.equal(batch.variants[pose.variantIndex].animal, pose.animal);
  }
  batch.dispose();
});

test('coupling rule 2+3: root scale equals pose.scale; root y within [groundY + footOffsetY*scale, + CADET_BOB_MAX]', () => {
  const { parent, positions, groups } = makeWorld(6); // longer link -> faster march -> bigger bob
  const batch = new ArticulatedCadetBatch(parent, 32);
  let minY = Infinity;
  let maxY = -Infinity;
  let maxScaleErr = 0;
  let minLift = Infinity;
  let maxLift = -Infinity;
  let maxFootOffset = 0;
  let maxBobAboveLift = 0;
  for (let f = 0; f < 200; f++) {
    for (const g of groups) g.progress = Math.min(1, g.progress + 0.4 * DT);
    batch.sync(groups, positions, f * DT);
    for (let k = 0; k < batch.legacy.poseCount; k++) {
      const pose = batch.legacy.poses[k];
      const v = batch.variants[pose.variantIndex];
      const e = v.body.instanceMatrix.array;
      const o = pose.slot * 16;
      const y = e[o + 13];
      const lift = (pose.footOffsetY || 0) * pose.scale;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minLift = Math.min(minLift, lift);
      maxLift = Math.max(maxLift, lift);
      maxFootOffset = Math.max(maxFootOffset, pose.footOffsetY || 0);
      maxBobAboveLift = Math.max(maxBobAboveLift, y - pose.groundY - lift);
      const sx = Math.hypot(e[o], e[o + 1], e[o + 2]);
      maxScaleErr = Math.max(maxScaleErr, Math.abs(sx - pose.scale));
      // Rule 3 WITH the clipping-fix lift: every pose's root y must stay within
      // [groundY + footOffsetY*scale, groundY + footOffsetY*scale + CADET_BOB_MAX].
      // The pre-fix no-lift writer fails these bounds whenever footOffsetY > 0.
      assert.ok(y >= pose.groundY + lift - 1e-6, `root y ${y} below groundY+lift ${pose.groundY + lift}`);
      assert.ok(y <= pose.groundY + lift + CADET_BOB_MAX + 1e-6, `root y ${y} above lift+bob cap`);
    }
  }
  const groundY = 0.2 + CADET_GROUND_Y;
  assert.ok(maxFootOffset > 0, 'test has teeth: registered envelope bands yield nonzero footOffsetY');
  assert.ok(minY >= groundY + minLift - 1e-6, `root y ${minY} below groundY + min lift ${minLift}`);
  assert.ok(maxY <= groundY + maxLift + CADET_BOB_MAX + 1e-6, `root y ${maxY} above bob cap`); // float32 matrix storage
  assert.ok(maxBobAboveLift > 0.01, 'bob actually raises the root above the lift');
  assert.ok(maxScaleErr < 1e-6, `root scale must equal pose.scale (err ${maxScaleErr})`);
  batch.dispose();
});

test('clearance skip behavior matches legacy (short link near forts)', () => {
  const parent = new THREE.Group();
  const positions = new Map();
  // Very short link between two forts: clearance trims/skips most of it.
  positions.set('t1', new THREE.Vector3(0, 0.2, 0));
  positions.set('t2', new THREE.Vector3(0.6, 0.2, 0));
  const groups = ANIMAL_VARIANTS.map((v) => ({ from: 't1', to: 't2', owner: 'p1', progress: 0.5, variant: v.animal }));
  const batch = new ArticulatedCadetBatch(parent, 32);
  batch.sync(groups, positions, 0);
  batch.sync(groups, positions, DT);
  // My counts must equal the legacy pipeline's counts exactly (same skip rules).
  for (let vi = 0; vi < 5; vi++) {
    assert.equal(batch.variants[vi].body.count, batch.legacy.variants[vi].count);
  }
  assert.ok(batch.legacy.poseCount <= groups.length);
  batch.dispose();
});

test('owner accent: instanceColor matches ownerInfo for multiple owners', () => {
  const { parent, positions } = makeWorld();
  const groups = [
    { from: 't1', to: 't2', owner: 'p1', progress: 0.5, variant: 'squirrel' },
    { from: 't1', to: 't2', owner: 'e1', progress: 0.5, variant: 'squirrel' },
  ];
  const batch = new ArticulatedCadetBatch(parent, 32);
  batch.sync(groups, positions, 0);
  batch.sync(groups, positions, DT);
  const v = batch.variants[0]; // treehouse/squirrel
  assert.equal(v.body.count, 2);
  const c0 = new THREE.Color().fromBufferAttribute(v.accent.instanceColor, 0);
  const c1 = new THREE.Color().fromBufferAttribute(v.accent.instanceColor, 1);
  const e0 = new THREE.Color(ownerInfo('p1').color);
  const e1 = new THREE.Color(ownerInfo('e1').color);
  // instanceColor is float32: compare rounded hex, not exact float equality
  assert.equal(c0.getHexString(), e0.getHexString(), 'slot 0 owner color');
  assert.equal(c1.getHexString(), e1.getHexString(), 'slot 1 owner color');
  batch.dispose();
});

test('determinism: two batches fed identical inputs produce identical buffers', () => {
  const run = () => {
    const { parent, positions, groups } = makeWorld();
    const batch = new ArticulatedCadetBatch(parent, 32);
    march(batch, groups, positions, 120);
    const out = {
      matrices: batch.variants.map((v) => Array.from(v.body.instanceMatrix.array)),
      textures: batch.variants.map((v) => Array.from(v.partTex.data)),
    };
    batch.dispose();
    return out;
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.matrices, b.matrices);
  assert.deepEqual(a.textures, b.textures);
});

test('reduced motion shrinks bob amplitude and keeps output finite', () => {
  const run = (reduced) => {
    const { parent, positions, groups } = makeWorld(6);
    const batch = new ArticulatedCadetBatch(parent, 32);
    batch.reducedMotion = reduced;
    let maxBob = 0;
    for (let f = 0; f < 200; f++) {
      for (const g of groups) g.progress = Math.min(1, g.progress + 0.4 * DT);
      batch.sync(groups, positions, f * DT);
      for (let k = 0; k < batch.legacy.poseCount; k++) {
        const pose = batch.legacy.poses[k];
        const y = batch.variants[pose.variantIndex].body.instanceMatrix.array[pose.slot * 16 + 13];
        // Subtract the clipping-fix footOffsetY lift: bob is what remains above it.
        maxBob = Math.max(maxBob, y - pose.groundY - (pose.footOffsetY || 0) * pose.scale);
      }
      for (const v of batch.variants) {
        for (let i = 0; i < v.partTex.data.length; i++) assert.ok(Number.isFinite(v.partTex.data[i]));
      }
    }
    batch.dispose();
    return maxBob;
  };
  const normal = run(false);
  const reduced = run(true);
  assert.ok(normal > 0.01, 'normal march bobs');
  assert.ok(reduced < normal * 0.5, `reduced ${reduced} vs normal ${normal}`);
});

test('setLevelContext delegates to legacy and resets motion state', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  march(batch, groups, positions, 30);
  // Live poses key state by group object (WeakMap), not by string key.
  assert.ok(batch.motion._groupStates.get(groups[0]), 'group object has motion state after march');
  assert.ok(batch.motion._spawnCount.size > 0, 'spawn counters registered');
  const towerVariants = new Map([['t1', 'owl']]);
  batch.setLevelContext(7, towerVariants);
  assert.equal(batch.legacy.levelId, 7);
  assert.equal(batch.legacy.towerVariants, towerVariants);
  assert.equal(batch.motion._groupStates.get(groups[0]), undefined, 'reset clears group states');
  assert.equal(batch.motion._spawnCount.size, 0, 'reset clears spawn counters');
  assert.equal(batch.motion._states.size, 0, 'fallback map stays empty for live poses');
  batch.dispose();
});

test('dispose releases geometries, materials, textures and the owned legacy batch', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  march(batch, groups, positions, 10);
  let geoDisposed = 0;
  let texDisposed = 0;
  for (const v of batch.variants) {
    v.rig.body.addEventListener('dispose', () => geoDisposed++);
    v.rig.accent.addEventListener('dispose', () => geoDisposed++);
    v.partTex.texture.addEventListener('dispose', () => texDisposed++);
  }
  const legacyGroup = batch.legacy.group;
  batch.dispose();
  assert.equal(parent.children.length, 0, 'all groups removed from parent');
  assert.equal(legacyGroup.parent, null, 'owned legacy batch disposed');
  assert.ok(geoDisposed >= 10, `expected >=10 geometry disposals, got ${geoDisposed}`);
  assert.equal(texDisposed, 5, 'one part texture per variant');
});

test('external legacy batch is not disposed (caller owns it)', () => {
  const { parent, positions, groups } = makeWorld();
  const legacy = new CadetBatch(parent, 32);
  const batch = new ArticulatedCadetBatch(parent, 32, { legacyBatch: legacy });
  march(batch, groups, positions, 10);
  batch.dispose();
  assert.ok(legacy.group.parent === parent, 'external legacy group stays attached');
  assert.equal(legacy.group.visible, true, 'legacy visibility restored');
  legacy.dispose();
});

test('motion state memory stays bounded across many short-lived groups', () => {
  const { parent, positions } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 64);
  // Simulate many groups coming and going (each marches 10 frames then vanishes).
  for (let round = 0; round < 40; round++) {
    const groups = [{ from: 't1', to: 't2', owner: 'p1', progress: 0, variant: 'fox', id: round }];
    for (let f = 0; f < 10; f++) {
      groups[0].progress = Math.min(1, groups[0].progress + 0.4 * DT);
      batch.sync(groups, positions, (round * 10 + f) * DT);
    }
  }
  // pruneStale runs every 30 frames inside sync; give it time to catch up
  for (let f = 0; f < 400; f++) batch.sync([], positions, (400 + f) * DT);
  assert.ok(batch.motion._states.size <= 2, `states bounded, got ${batch.motion._states.size}`);
  batch.dispose();
});

test('registry hygiene: resetClearanceRegistry keeps later constructions working', () => {
  resetClearanceRegistry();
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 16);
  march(batch, groups, positions, 30);
  assert.ok(batch.legacy.poseCount >= 5);
  batch.dispose();
});

test('onPose observation hook does not alter outputs', () => {
  const w1 = makeWorld();
  const w2 = makeWorld();
  const a = new ArticulatedCadetBatch(w1.parent, 32);
  const b = new ArticulatedCadetBatch(w2.parent, 32);
  let calls = 0;
  b.onPose = () => { calls++; };
  march(a, w1.groups, w1.positions, 10);
  march(b, w2.groups, w2.positions, 10);
  assert.ok(calls > 0, 'hook fired');
  for (let vi = 0; vi < a.variants.length; vi++) {
    assert.deepEqual([...a.variants[vi].partTex.data], [...b.variants[vi].partTex.data], `variant ${vi} part data`);
    assert.deepEqual([...a.variants[vi].body.instanceMatrix.array], [...b.variants[vi].body.instanceMatrix.array], `variant ${vi} matrices`);
  }
  a.dispose();
  b.dispose();
});

test('regression: part texture uses full uploads, never multi-row updateRanges', () => {
  // three r187 collapses a multi-row DataTexture updateRange into ONE
  // texSubImage2D row wider than the texture; GL rejects the upload silently
  // (INVALID_OPERATION, no console.error) and the texture keeps its all-zero
  // content. All-zero part data means scale (0,0,0) in the vertex shader,
  // collapsing every vertex onto its pivot: ZERO visible pixels while
  // renderer.info still counts the triangles. Measured in the browser with
  // tools/animation-lab.html?mode=diag (minimal fox lane): variant count 1
  // uploaded fine (48328 px), count 2 and 4 gave glError 1282 + 0 px before
  // the fix; after the fix every count renders pixels with glError 0.
  // Node cannot reproduce the GL rejection, so this test guards the upload
  // strategy itself: full needsUpdate upload every sync, no updateRanges.
  const { parent, positions } = makeWorld();
  const groups = [];
  for (const v of ANIMAL_VARIANTS) {
    for (let i = 0; i < 3; i++) {
      groups.push({ from: 't1', to: 't2', owner: i % 2 ? 'e1' : 'p1', progress: 0, variant: v.animal });
    }
  }
  const batch = new ArticulatedCadetBatch(parent, 32);
  const spies = batch.variants.map((v) => {
    const tex = v.partTex.texture;
    let rangeCalls = 0;
    if (typeof tex.addUpdateRange === 'function') {
      const orig = tex.addUpdateRange.bind(tex);
      tex.addUpdateRange = (...a) => { rangeCalls++; return orig(...a); };
    }
    if (typeof tex.clearUpdateRanges === 'function') {
      const orig = tex.clearUpdateRanges.bind(tex);
      tex.clearUpdateRanges = (...a) => { rangeCalls++; return orig(...a); };
    }
    return { tex, rangeCalls: () => rangeCalls };
  });
  const versions = spies.map((s) => s.tex.version);
  for (let f = 0; f < 10; f++) {
    for (const g of groups) g.progress = Math.min(1, g.progress + 0.4 * DT);
    batch.sync(groups, positions, f * DT);
    spies.forEach((s, i) => {
      assert.ok(s.tex.version > versions[i], `variant ${i}: full upload requested every sync`);
      versions[i] = s.tex.version;
    });
  }
  spies.forEach((s, i) => assert.equal(s.rangeCalls(), 0, `variant ${i}: updateRanges must stay unused`));
  for (const v of batch.variants) {
    assert.ok(v.body.count === 3, 'multi-instance variant active (the failing case)');
    assert.ok(v.partTex.data.some((n) => Math.abs(n) > 0.5), 'packed part data is non-zero');
  }
  batch.dispose();
});

test('setQuality maps low, medium, and high presets to matching animal geometry tiers', () => {
  const { parent } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 16, { tier: 'low' });
  const limits = { low: [450, 760], medium: [1000, 1500], high: [2000, 3000] };
  const trisByTier = {};

  for (const tier of ['low', 'medium', 'high']) {
    batch.setQuality(QUALITY_PRESETS[tier]);
    assert.equal(batch.geometryTier, tier, `geometryTier matches ${tier}`);
    trisByTier[tier] = batch.variants.map((v) => {
      const total = v.rig.triangles.total;
      assert.ok(total >= limits[tier][0] && total <= limits[tier][1], `${v.species}/${tier} triangles ${total} within ${limits[tier]}`);
      assert.equal(v.hull.geometry, v.body.geometry, 'outline hull stays synced with swapped body geometry');
      return total;
    });
  }

  for (let i = 0; i < batch.variants.length; i++) {
    assert.ok(trisByTier.low[i] < trisByTier.medium[i], `variant ${i}: low < medium`);
    assert.ok(trisByTier.medium[i] < trisByTier.high[i], `variant ${i}: medium < high`);
  }
  batch.dispose();
});

test('high-tier shadow casting uses customDepthMaterial on body only', () => {
  const { parent } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 16);

  for (const v of batch.variants) {
    assert.ok(v.body.customDepthMaterial instanceof THREE.MeshDepthMaterial, `${v.species} body has customDepthMaterial`);
    assert.equal(v.body.customDepthMaterial, v.depthMaterial);
    assert.equal(v.body.customDepthMaterial.customProgramCacheKey(), 'articulated-cadet-depth-v1');
    assert.equal(v.body.castShadow, false, 'castShadow starts false');
    assert.equal(v.accent.castShadow, false, 'accent castShadow stays false');
  }

  batch.setQuality(QUALITY_PRESETS.low);
  for (const v of batch.variants) {
    assert.equal(v.body.castShadow, false, 'low tier: body castShadow false');
    assert.equal(v.accent.castShadow, false, 'low tier: accent castShadow false');
  }

  batch.setQuality(QUALITY_PRESETS.medium);
  for (const v of batch.variants) {
    assert.equal(v.body.castShadow, false, 'medium tier: body castShadow false');
    assert.equal(v.accent.castShadow, false, 'medium tier: accent castShadow false');
  }

  batch.setQuality(QUALITY_PRESETS.high);
  for (const v of batch.variants) {
    assert.equal(v.body.castShadow, true, 'high tier: body castShadow true');
    assert.equal(v.accent.castShadow, false, 'high tier: accent castShadow false');
  }

  batch.setQuality({ ...QUALITY_PRESETS.high, shadows: false });
  for (const v of batch.variants) {
    assert.equal(v.body.castShadow, false, 'high tier with shadows disabled: body castShadow false');
    assert.equal(v.accent.castShadow, false);
  }
  batch.dispose();
});

test('contact shadow discs track pose count, groundY + 0.004, scale, doorScale, and hide when empty', () => {
  const { parent, positions, groups } = makeWorld(6);
  const batch = new ArticulatedCadetBatch(parent, 32);

  assert.ok(batch.shadow instanceof THREE.InstancedMesh);
  assert.ok(batch.shadowMaterial instanceof THREE.ShaderMaterial);
  assert.equal(batch.shadowMaterial.polygonOffset, true);
  assert.equal(batch.shadowMaterial.depthWrite, false);
  assert.equal(batch.shadow.castShadow, false);
  assert.equal(batch.shadow.receiveShadow, false);
  assert.equal(batch.shadow.visible, false, 'hidden before any poses');
  assert.equal(batch.shadow.count, 0);

  const observed = [];
  batch.onPose = (pose, root) => {
    observed.push({ x: root.x, z: root.z, groundY: pose.groundY, scale: root.scale, doorScale: root.doorScale ?? 1 });
  };
  // March far enough to have active poses on the road
  march(batch, groups, positions, 40);
  observed.length = 0;
  batch.sync(groups, positions, 40 * DT);

  assert.ok(batch.legacy.poseCount >= 5, 'active poses present');
  assert.equal(batch.shadow.count, batch.legacy.poseCount, 'shadow count matches poseCount');
  assert.equal(batch.shadow.visible, true, 'shadow visible when poses > 0');

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  for (let k = 0; k < batch.legacy.poseCount; k++) {
    batch.shadow.getMatrixAt(k, mat);
    mat.decompose(pos, quat, scl);
    const o = observed[k];
    assert.ok(Math.abs(pos.x - o.x) < 1e-5, `disc ${k} x matches root`);
    assert.ok(Math.abs(pos.y - (o.groundY + 0.004)) < 1e-5, `disc ${k} y is groundY + 0.004`);
    assert.ok(Math.abs(pos.z - o.z) < 1e-5, `disc ${k} z matches root`);
    const expectedFactor = o.scale * o.doorScale;
    assert.ok(Math.abs(scl.x - 0.78 * expectedFactor) < 1e-5, `disc ${k} width scaled by scale * doorScale`);
    assert.ok(Math.abs(scl.z - 0.92 * expectedFactor) < 1e-5, `disc ${k} length scaled by scale * doorScale`);
  }

  // When poseCount drops to zero, shadow disc is hidden
  batch.sync([], positions, 41 * DT);
  assert.equal(batch.legacy.poseCount, 0);
  assert.equal(batch.shadow.count, 0);
  assert.equal(batch.shadow.visible, false, 'shadow hidden when poseCount is zero');
  batch.dispose();
});

test('dispose releases contact shadow geometry/material and all customDepthMaterials', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 16);
  march(batch, groups, positions, 5);

  let shadowGeoDisposed = 0;
  let shadowMatDisposed = 0;
  let depthMatDisposed = 0;
  batch.shadow.geometry.addEventListener('dispose', () => shadowGeoDisposed++);
  batch.shadowMaterial.addEventListener('dispose', () => shadowMatDisposed++);
  for (const v of batch.variants) {
    v.depthMaterial.addEventListener('dispose', () => depthMatDisposed++);
  }

  batch.dispose();
  assert.equal(shadowGeoDisposed, 1, 'shadow geometry disposed');
  assert.equal(shadowMatDisposed, 1, 'shadow material disposed');
  assert.equal(depthMatDisposed, batch.variants.length, 'all variant depth materials disposed');
});

test('internal legacy CadetBatch uses headless mode with zero meshes', () => {
  const { parent, positions, groups } = makeWorld();
  const batch = new ArticulatedCadetBatch(parent, 32);
  assert.equal(batch.legacy.headless, true, 'owned legacy batch is headless');
  assert.equal(batch.legacy.materials, null, 'owned legacy batch allocates no materials');
  assert.equal(batch.legacy.group.children.length, 0, 'owned legacy batch allocates zero InstancedMeshes');
  for (const v of batch.legacy.variants) {
    assert.equal(v.body, null);
    assert.equal(v.accent, null);
  }
  march(batch, groups, positions, 15);
  assert.ok(batch.legacy.poseCount >= 5, 'headless legacy batch still computes poses');
  batch.dispose();
  assert.equal(parent.children.length, 0);
});
