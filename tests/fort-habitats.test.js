import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// --- Minimal DOM stub -------------------------------------------------------
// FortBatch builds canvas textures at construction (contact shadow) and label
// updates. Node has no document, so stub just enough 2D canvas surface for
// them (all drawing calls become no-ops). Same pattern as
// tests/biome-integration.test.js.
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

const {
  FortBatch,
  PLATFORM_Y,
  FLAG_TOP_Y,
  FLAG_YAW,
  SELECTION_Y,
  SELECTION_INNER_RADIUS,
  SELECTION_OUTER_RADIUS,
  SELECTION_POLYGON_OFFSET,
} = await import('../src/render/board/FortBatch.js');
const { CadetBatch } = await import('../src/render/animals/CadetBatch.js');
const {
  ANIMAL_VARIANTS,
  createHabitatGeometries,
  habitatClearanceReport,
  variantIndexFor,
  resolveVariantIndex,
} = await import('../src/render/animals/animal-variants.js');
const {
  FORT_CLEARANCE_RADIUS,
  FORT_MAX_PULSE,
  FORT_PLATFORM_Y,
  HABITAT_RADIUS_BUDGET,
  fortCirclesForVariant,
  deriveHabitatBands,
  configureClearanceSources,
  resetClearanceRegistry,
} = await import('../src/render/animals/cadet-spatial.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { ownerInfo } = await import('../src/render/palette.js');
const { LEVELS } = await import('../src/levels/index.js');

function makeTowers(ids) {
  return ids.map((id, index) => ({
    id,
    owner: ['player', 'neutral', 'enemy', 'enemy2', 'enemy3'][index % 5],
    troops: 3 + index * 7,
  }));
}

function makePositions(towers) {
  const positions = new Map();
  towers.forEach((tower, index) => positions.set(tower.id, new THREE.Vector3(index * 3.1 - 4, 0.2, (index % 2) * 2.2 - 1)));
  return positions;
}

function makeBatch(towers, maxForts = 16, options = {}) {
  const parent = new THREE.Group();
  const batch = new FortBatch(parent, maxForts, options);
  batch.reducedMotion = true; // spring = 1, no flag wave: deterministic matrices
  batch.load(towers, makePositions(towers));
  return { batch, parent };
}

function readInstance(mesh, index) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, quaternion, scale);
  return { matrix, position, scale: scale.x };
}

function countInstanced(batch) {
  let n = 0;
  batch.group.traverse((object) => { if (object.isInstancedMesh) n += 1; });
  return n;
}

test('public FortBatch API is unchanged (BoardScene contract)', () => {
  const { batch } = makeBatch(makeTowers(['p1']));
  for (const method of ['load', 'setPositions', 'setInteraction', 'setReducedMotion', 'pulse', 'sync', 'hitTest', 'setQuality', 'dispose']) {
    assert.equal(typeof batch[method], 'function', `${method} must stay public`);
  }
  // Optional integration hooks (documented, not required by BoardScene).
  assert.equal(typeof batch.setLevelContext, 'function');
  assert.equal(typeof batch.variantIndexForTower, 'function');
  // The generic superstructure is fully replaced by the habitat architectures.
  assert.equal(batch.body, undefined, 'generic body removed');
  assert.equal(batch.roof, undefined, 'generic roof removed');
  assert.equal(batch.bodyOutline, undefined, 'generic body outline removed');
  assert.equal(batch.meshes.length, 5, 'shared kit: contact, base, ring, pole, flag (glow is lazily allocated)');
  batch.dispose();
});

test('every fort derives the same variant as the cadets marching from it', () => {
  const { batch } = makeBatch(makeTowers(['p1', 'n1', 'e1']));
  const cadets = new CadetBatch(new THREE.Group(), 4);
  for (const level of LEVELS) {
    for (const tower of level.towers) {
      assert.equal(
        batch.variantIndexForTower(tower.id),
        cadets.variantIndexForGroup({ from: tower.id }),
        `fort/cadet mismatch for ${tower.id} (level ${level.id})`,
      );
      assert.equal(batch.variantIndexForTower(tower.id), variantIndexFor(tower.id, 0));
    }
  }
  cadets.dispose();
  batch.dispose();
});

test('habitats are instanced per variant: bounded draws, independent of fort count', () => {
  const ids = ['p1', 'n1', 'n2', 'n3', 'e1', 'e2', 'n4', 'n5', 'e3', 'n6', 'e4', 'p2'];
  const small = makeBatch(makeTowers(ids.slice(0, 4)));
  const large = makeBatch(makeTowers(ids));
  for (const { batch } of [small, large]) {
    assert.equal(batch.habitats.length, ANIMAL_VARIANTS.length, 'one habitat pair per variant, no more');
    const placed = batch.habitats.reduce((sum, habitat) => sum + habitat.structure.count, 0);
    assert.equal(placed, batch.states.length, 'every fort has exactly one habitat instance');
    for (const habitat of batch.habitats) {
      for (const mesh of [habitat.structure, habitat.accent]) {
        assert.ok(mesh.isInstancedMesh);
        assert.equal(mesh.visible, mesh.count > 0, 'empty variants are hidden (no draw call)');
        assert.equal(mesh.count, habitat.structure.count, 'structure and accent counts stay paired');
      }
      assert.equal(habitat.structure.instanceColor, null, 'nature structure carries no owner tint');
      assert.ok(habitat.accent.instanceColor, 'owner kit accent carries instanceColor');
      assert.equal(habitat.accent.castShadow, false, 'accents never add shadow-pass draws');
      assert.ok(Number.isFinite(habitat.topY) && habitat.topY > 0, 'topY anchors flag/label');
    }
  }
  assert.equal(countInstanced(small.batch), countInstanced(large.batch), 'mesh count is independent of fort count');
  // 6 shared kit meshes + selection + baseOutline + upgrade trim/star + 5 variants x
  // (structure + accent + merged ink-outline hull + tier-2/tier-3 upgrade kits and their
  // hulls). The upgrade meshes are hidden (no draw call) until a fort actually upgrades.
  assert.ok(countInstanced(large.batch) <= 6 + 1 + 1 + 2 + ANIMAL_VARIANTS.length * 7);
  small.batch.dispose();
  large.batch.dispose();
});

test('sync places each habitat on its fort platform and anchors flag/label at topY', () => {
  const towers = makeTowers(['p1', 'n1', 'n2', 'e1']);
  const { batch } = makeBatch(towers);
  const positions = makePositions(towers);
  batch.sync(towers, 0.016, 0.5);
  for (const state of batch.states) {
    const habitat = batch.habitats[state.variantIndex];
    const fort = positions.get(state.id);
    for (const mesh of [habitat.structure, habitat.accent]) {
      const instance = readInstance(mesh, state.habitatIndex);
      for (const value of instance.matrix.elements) assert.ok(Number.isFinite(value), 'finite habitat matrix');
      assert.ok(Math.abs(instance.position.x - fort.x) < 1e-4, `${state.id}: habitat x at fort`);
      assert.ok(Math.abs(instance.position.z - fort.z) < 1e-4, `${state.id}: habitat z at fort`);
      assert.ok(Math.abs(instance.position.y - PLATFORM_Y) < 1e-4, `${state.id}: habitat stands on the platform`);
      assert.ok(Math.abs(instance.scale - 1) < 1e-4, `${state.id}: scale 1 under reducedMotion`);
    }
    // Flag pole + flag + troop label ride the measured architecture top.
    const worldTop = PLATFORM_Y + habitat.topY;
    const pole = readInstance(batch.pole, batch.states.indexOf(state));
    assert.ok(Math.abs(pole.position.y - (worldTop - 0.05)) < 1e-4, `${state.id}: pole at worldTop`);
    const flag = readInstance(batch.flag, batch.states.indexOf(state));
    assert.ok(Math.abs(flag.position.y - (worldTop + 0.37)) < 1e-4, `${state.id}: flag above worldTop`);
    // Atlas labels (audit R2) anchor ABOVE the flag top: bottom >= worldTop + FLAG_TOP_Y + clearance.
    const layout = batch.labelBatch.layout.get(state.id);
    assert.ok(layout, `${state.id}: atlas label laid out`);
    assert.ok(
      layout.bottomY >= worldTop + FLAG_TOP_Y + batch.labelBatch.anchorClearance - 1e-6,
      `${state.id}: label bottom ${layout.bottomY.toFixed(3)} clears flag top ${(worldTop + FLAG_TOP_Y).toFixed(3)}`,
    );
  }
  batch.dispose();
});

test('capture pulse scales habitats uniformly and never exceeds FORT_MAX_PULSE', () => {
  const towers = makeTowers(['p1', 'n1']);
  const { batch } = makeBatch(towers);
  batch.reducedMotion = false;
  batch.pulse('p1');
  let maxScale = 0;
  for (let frame = 0; frame < 40; frame++) {
    batch.sync(towers, 0.016, frame * 0.016);
    for (const state of batch.states) {
      const habitat = batch.habitats[state.variantIndex];
      const scale = readInstance(habitat.structure, state.habitatIndex).scale;
      const accentScale = readInstance(habitat.accent, state.habitatIndex).scale;
      assert.ok(Math.abs(scale - accentScale) < 1e-6, 'structure and accent pulse together');
      maxScale = Math.max(maxScale, scale);
      assert.ok(scale <= FORT_MAX_PULSE + 1e-6, `pulse scale ${scale} exceeds contract ${FORT_MAX_PULSE}`);
    }
  }
  assert.ok(maxScale > 1, 'the capture pulse is visible on the habitat');
  // Reduced motion freezes the spring at exactly 1.
  batch.reducedMotion = true;
  batch.pulse('p1');
  batch.sync(towers, 0.016, 2);
  for (const state of batch.states) {
    const habitat = batch.habitats[state.variantIndex];
    assert.ok(Math.abs(readInstance(habitat.structure, state.habitatIndex).scale - 1) < 1e-6);
  }
  batch.dispose();
});

test('clearance contract matches cadet-spatial constants', () => {
  assert.equal(PLATFORM_Y, FORT_PLATFORM_Y, 'platform height mirrored');
  for (const entry of habitatClearanceReport()) {
    assert.ok(entry.rawRadius <= HABITAT_RADIUS_BUDGET, `${entry.id} raw radius within budget`);
    assert.ok(entry.placedRadius <= FORT_CLEARANCE_RADIUS,
      `${entry.id} placed radius ${entry.placedRadius.toFixed(3)} <= clearance ${FORT_CLEARANCE_RADIUS}`);
  }
});

test('every above-ground habitat vertex is covered by the cadet clearance circles', () => {
  // Cross-agent contract with cadet-spatial.js, tested against its real
  // exports in both modes: (a) the conservative centered fallback used before
  // any source is configured, and (b) the derived height-banded circles that
  // CadetBatch.ensureClearanceSources() installs from these same geometries.
  const ε = 1e-6;
  const coveredBy = (circles, x, y, z) => circles.some((circle) => (
    y >= circle.y0 - ε && y <= circle.y1 + ε
    && Math.hypot(x - circle.ox, z - circle.oz) <= circle.r + ε
  ));
  const assertCovered = (circlesFor, mode) => {
    ANIMAL_VARIANTS.forEach((variant, index) => {
      const { structure, accent } = createHabitatGeometries(variant.id);
      const circles = circlesFor(index, variant.id);
      for (const geometry of [structure, accent]) {
        const array = geometry.attributes.position.array;
        for (let i = 0; i < array.length; i += 3) {
          const wx = array[i] * FORT_MAX_PULSE;
          const wy = FORT_PLATFORM_Y + array[i + 1] * FORT_MAX_PULSE;
          const wz = array[i + 2] * FORT_MAX_PULSE;
          if (wy < -ε) continue; // buried mound/hill bulbs stay below ground
          assert.ok(coveredBy(circles, wx, wy, wz),
            `${mode}: ${variant.id} vertex (${wx.toFixed(2)}, ${wy.toFixed(2)}, ${wz.toFixed(2)}) uncovered`);
        }
      }
      structure.dispose();
      accent.dispose();
    });
  };

  resetClearanceRegistry();
  try {
    assertCovered((index, id) => fortCirclesForVariant(index, id), 'fallback');
    // Mimic CadetBatch.ensureClearanceSources(): derive bands from the real
    // geometries and install them through the explicit interface.
    const circles = [];
    const tops = [];
    ANIMAL_VARIANTS.forEach((variant) => {
      const { structure, accent } = createHabitatGeometries(variant.id);
      tops.push(structure.boundingBox.max.y);
      circles.push(deriveHabitatBands([structure, accent]));
      structure.dispose();
      accent.dispose();
    });
    configureClearanceSources({
      habitatCirclesFor: (index) => circles[index],
      topYFor: (index) => tops[index],
    });
    assertCovered((index, id) => fortCirclesForVariant(index, id), 'derived');
  } finally {
    resetClearanceRegistry(); // test hygiene for other tests in this process
  }
});

test('owner colors ride ring, glow, flag and accent kit; materials stay matte', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch } = makeBatch(towers);
  batch.setQuality(QUALITY_PRESETS.high);
  batch.sync(towers, 0.016, 0.5);
  const color = new THREE.Color();
  const channelClose = (a, b) => Math.abs(a.r - b.r) < 1e-4 && Math.abs(a.g - b.g) < 1e-4 && Math.abs(a.b - b.b) < 1e-4;
  batch.states.forEach((state, index) => {
    const expected = new THREE.Color(ownerInfo(towers[index].owner).color);
    const habitat = batch.habitats[state.variantIndex];
    for (const [name, mesh, slot] of [
      ['ring', batch.ring, index],
      ['glow', batch.glow, index],
      ['flag', batch.flag, index],
      ['accent', habitat.accent, state.habitatIndex],
    ]) {
      mesh.getColorAt(slot, color);
      // instanceColor is stored as float32, so compare with an epsilon.
      assert.ok(channelClose(color, expected), `${state.id}: owner color preserved on ${name}`);
    }
  });
  for (const material of [batch.materials.habitatStructure, batch.materials.habitatAccent]) {
    assert.ok(material.vertexColors, 'habitat material uses vertex colors');
    assert.ok(material.roughness >= 0.85, 'matte roughness');
    assert.equal(material.metalness, 0);
    assert.equal(material.emissive.getHex(), 0, 'no emissive glow');
    assert.equal(material.blending, THREE.NormalBlending, 'no additive blending');
  }
  assert.equal(batch.materials.glow.blending, THREE.NormalBlending, 'glow keeps matte normal blending');
  assert.equal(batch.materials.glow.transparent, true);
  assert.equal(batch.materials.glow.depthWrite, false, 'glow keeps its non-depth-writing overlay policy');
  batch.dispose();
});

test('line-flicker fixes are preserved (ring band, annulus contact, flag offset)', () => {
  const { batch } = makeBatch(makeTowers(['p1']));
  // Owner ring is the parallel cone band (not the old half-buried torus).
  assert.equal(batch.ring.geometry.type, 'CylinderGeometry');
  assert.equal(batch.ring.geometry.parameters.openEnded, true);
  assert.ok(batch.materials.ring.polygonOffset, 'ring material keeps polygonOffset');
  // Contact shadow is an annulus whose inner radius clears the base cone.
  assert.equal(batch.contact.geometry.type, 'RingGeometry');
  assert.equal(batch.contact.geometry.parameters.innerRadius, 1.0);
  // Flag plane starts at x 0.04 so it never cuts through the pole.
  batch.flag.geometry.computeBoundingBox();
  assert.ok(Math.abs(batch.flag.geometry.boundingBox.min.x - 0.04) < 1e-6, 'flag x offset fix');
  // Selection is a flat annulus, not a tube crossing the road volume. Its
  // explicit depth policy layers grass/selection/road without hiding roads.
  assert.equal(batch.selection.geometry.type, 'RingGeometry');
  assert.equal(batch.selection.geometry.parameters.innerRadius, SELECTION_INNER_RADIUS);
  assert.equal(batch.selection.geometry.parameters.outerRadius, SELECTION_OUTER_RADIUS);
  assert.equal(batch.selection.geometry.parameters.thetaSegments, 40);
  assert.equal(batch.selection.renderOrder, 4);
  assert.equal(batch.materials.selection.depthTest, true);
  assert.equal(batch.materials.selection.depthWrite, false);
  assert.equal(batch.materials.selection.polygonOffset, true);
  assert.equal(batch.materials.selection.polygonOffsetFactor, SELECTION_POLYGON_OFFSET);
  assert.equal(batch.materials.selection.polygonOffsetUnits, SELECTION_POLYGON_OFFSET);
  assert.equal(batch.selection.castShadow, false);
  assert.equal(batch.selection.receiveShadow, false);
  // The flag remains visible matte geometry with normal opaque depth occlusion;
  // it cannot cast/receive a dynamic shadow on any quality tier.
  assert.equal(batch.flag.visible, true);
  assert.equal(batch.flag.castShadow, false);
  assert.equal(batch.flag.receiveShadow, false);
  assert.equal(batch.materials.flag.depthWrite, true);
  assert.equal(batch.materials.flag.roughness, 0.88);
  assert.equal(batch.materials.flag.metalness, 0);
  batch.dispose();
});

test('glow and selection tint pulse while idle depth matrices stay static', () => {
  const towers = makeTowers(['p1', 'n1']);
  const { batch } = makeBatch(towers);
  batch.setQuality(QUALITY_PRESETS.high);
  batch.reducedMotion = false;
  batch.setInteraction({ selectedId: 'p1', validIds: ['n1'], focusId: null });
  const snapshot = (elapsed) => {
    batch.sync(towers, 0, elapsed);
    const read = (mesh) => {
      const matrix = new THREE.Matrix4();
      const color = new THREE.Color();
      mesh.getMatrixAt(0, matrix);
      mesh.getColorAt(0, color);
      return {
        matrix: matrix.elements.slice(),
        color: color.toArray(),
        position: new THREE.Vector3().setFromMatrixPosition(matrix).toArray(),
      };
    };
    return { flag: read(batch.flag), glow: read(batch.glow), selection: read(batch.selection) };
  };
  const first = snapshot(0.5);
  const second = snapshot(1.0);
  for (const name of ['flag', 'glow', 'selection']) {
    assert.deepEqual(second[name].matrix, first[name].matrix, `${name} transform never crawls`);
  }
  assert.deepEqual(second.flag.color, first.flag.color, 'flag owner tint is stable between captures');
  assert.notDeepEqual(second.glow.color, first.glow.color, 'matte glow tint feedback remains');
  assert.notDeepEqual(second.selection.color, first.selection.color, 'selection color feedback remains');
  assert.ok(Math.abs(first.selection.position[1] - SELECTION_Y) < 1e-6);
  assert.ok(Math.abs(first.flag.matrix[0] - Math.cos(FLAG_YAW)) < 1e-6, 'fixed flag yaw is applied');

  // Reduced motion freezes both tint pulses as well as all transforms.
  batch.setReducedMotion(true);
  const reducedA = snapshot(0.5);
  const reducedB = snapshot(1.0);
  for (const name of ['flag', 'glow', 'selection']) {
    assert.deepEqual(reducedB[name].matrix, reducedA[name].matrix);
    assert.deepEqual(reducedB[name].color, reducedA[name].color);
  }
  batch.dispose();
});

test('capture pulses still move the habitat and its flag as intentional feedback', () => {
  const towers = makeTowers(['p1']);
  const { batch } = makeBatch(towers);
  batch.reducedMotion = false;
  batch.sync(towers, 0, 0);
  const before = readInstance(batch.flag, 0).position.y;
  batch.pulse('p1');
  let moved = false;
  for (let frame = 0; frame < 12; frame++) {
    batch.sync(towers, 0.016, frame * 0.016);
    const flagY = readInstance(batch.flag, 0).position.y;
    if (Math.abs(flagY - before) > 1e-4) moved = true;
  }
  assert.ok(moved, 'capture feedback is not removed with the geometric flag wave');
  batch.dispose();
});

test('selection annulus clears the closest shipped fort pair in both aspect ratios', () => {
  let minimum = Infinity;
  for (const [width, depth] of [[16.5, 13.0], [13.0, 18.0]]) {
    for (const level of LEVELS) {
      for (let i = 0; i < level.towers.length; i++) {
        for (let j = i + 1; j < level.towers.length; j++) {
          const a = level.towers[i];
          const b = level.towers[j];
          minimum = Math.min(minimum, Math.hypot((a.x - b.x) * width, (a.y - b.y) * depth));
        }
      }
    }
  }
  assert.ok(Number.isFinite(minimum));
  assert.ok(SELECTION_OUTER_RADIUS * 2 < minimum,
    `selection diameter ${SELECTION_OUTER_RADIUS * 2} must clear closest fort spacing ${minimum}`);
});

test('setLevelContext re-derives variants and stays consistent with CadetBatch', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch } = makeBatch(towers);
  const cadets = new CadetBatch(new THREE.Group(), 4);

  // Explicit per-tower pin on both batches.
  const pin = new Map([['p1', 'owl']]);
  batch.setLevelContext(0, pin);
  cadets.setLevelContext(0, pin);
  assert.equal(batch.states[0].variantIndex, resolveVariantIndex('owl-nest'));
  const owlIndex = resolveVariantIndex('owl-nest');
  assert.equal(
    batch.habitats[owlIndex].structure.count,
    batch.states.filter((state) => state.variantIndex === owlIndex).length,
    'pinned tower joins the owl variant instances (others may hash there too)',
  );
  assert.ok(batch.habitats[owlIndex].structure.count >= 1);
  assert.equal(batch.variantIndexForTower('p1'), cadets.variantIndexForGroup({ from: 'p1' }));

  // Level-id salt on both batches follows the same deterministic hash.
  batch.setLevelContext(7);
  cadets.setLevelContext(7);
  for (const tower of towers) {
    assert.equal(batch.variantIndexForTower(tower.id), variantIndexFor(tower.id, 7));
    assert.equal(batch.variantIndexForTower(tower.id), cadets.variantIndexForGroup({ from: tower.id }));
  }

  // Two towers pinned to one variant get compacted slots 0 and 1.
  const duo = makeBatch(makeTowers(['n1', 'n1b']));
  duo.batch.setLevelContext(0, new Map([['n1', 'fox'], ['n1b', 'fox']]));
  assert.deepEqual(duo.batch.states.map((s) => s.variantIndex), [2, 2]);
  assert.deepEqual(duo.batch.states.map((s) => s.habitatIndex), [0, 1]);
  assert.equal(duo.batch.habitats[2].structure.count, 2);
  duo.batch.dispose();

  // Invalid pin falls back to the hash; resetting restores the default.
  batch.setLevelContext(0, new Map([['p1', 'dragon']]));
  assert.equal(batch.variantIndexForTower('p1'), variantIndexFor('p1', 0));
  batch.setLevelContext(0);
  assert.equal(batch.variantIndexForTower('p1'), variantIndexFor('p1', 0));
  cadets.dispose();
  batch.dispose();
});

test('setQuality keeps habitats visible on every tier with bounded shadow draws', () => {
  const { batch } = makeBatch(makeTowers(['p1', 'n1']));
  for (const preset of [QUALITY_PRESETS.low, QUALITY_PRESETS.medium, QUALITY_PRESETS.high]) {
    batch.setQuality(preset);
    for (const habitat of batch.habitats) {
      assert.equal(habitat.structure.visible, habitat.structure.count > 0, `tier ${preset.tier}: visible iff count > 0`);
      assert.equal(habitat.accent.visible, habitat.accent.count > 0, `tier ${preset.tier}: accent visible iff count > 0`);
      assert.equal(habitat.structure.castShadow, preset.shadows && preset.tier !== 'low', `tier ${preset.tier}: structure shadows`);
      assert.equal(habitat.accent.castShadow, false, `tier ${preset.tier}: accents never cast`);
    }
    assert.equal(Boolean(batch.glow?.visible), preset.tier === 'high', `tier ${preset.tier}: glow only on high`);
    const outlines = preset.outlines !== 'none';
    assert.equal(Boolean(batch.baseOutline?.visible), outlines, `tier ${preset.tier}: base outline follows preset.outlines`);
    for (const habitat of batch.habitats) {
      assert.equal(Boolean(habitat.hull?.visible), outlines, `tier ${preset.tier}: habitat hull outline follows preset.outlines`);
    }
    for (const mesh of [batch.flag, batch.selection]) {
      assert.equal(mesh.castShadow, false, `tier ${preset.tier}: decoration never casts shadows`);
      assert.equal(mesh.receiveShadow, false, `tier ${preset.tier}: decoration never receives shadows`);
    }
    assert.equal(batch.flag.material.depthWrite, true, `tier ${preset.tier}: opaque flag keeps depth occlusion`);
    assert.equal(batch.selection.material.depthWrite, false, `tier ${preset.tier}: transparent selection skips depth writes`);
    assert.equal(batch.flag.visible, true, `tier ${preset.tier}: flag stays visible`);
    assert.equal(batch.materials.flag.roughness, 0.88, `tier ${preset.tier}: flag stays matte`);
  }
  batch.dispose();
});

test('hitTest hits every habitat variant and misses empty space', () => {
  // Pin one tower per variant so all five architectures are exercised.
  const ids = ['t0', 't1', 't2', 't3', 't4'];
  const towers = makeTowers(ids);
  const { batch } = makeBatch(towers);
  batch.setLevelContext(0, new Map(ids.map((id, index) => [id, ANIMAL_VARIANTS[index].id])));
  const positions = makePositions(towers);
  batch.sync(towers, 0.016, 0.5);
  const raycaster = new THREE.Raycaster();
  ids.forEach((id, index) => {
    const fort = positions.get(id);
    const topY = batch.habitats[index].topY;
    // Aim at the habitat mid-height from the front-above (game camera angle).
    raycaster.set(
      new THREE.Vector3(fort.x, PLATFORM_Y + topY * 0.5 + 2.5, fort.z + 3),
      new THREE.Vector3(0, -0.55, -1).normalize(),
    );
    assert.equal(batch.hitTest(raycaster), id, `${ANIMAL_VARIANTS[index].id} must be hittable`);
  });
  raycaster.set(new THREE.Vector3(100, 5, 100), new THREE.Vector3(0, -0.55, -1).normalize());
  assert.equal(batch.hitTest(raycaster), null, 'empty space misses');
  batch.dispose();
});

test('dispose releases habitat geometries, materials, labels and detaches the group', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch, parent } = makeBatch(towers);
  batch.setQuality(QUALITY_PRESETS.medium);
  const states = [];
  const watch = (disposable) => {
    const state = { disposed: false };
    disposable.addEventListener('dispose', () => { state.disposed = true; });
    states.push(state);
  };
  for (const habitat of batch.habitats) {
    watch(habitat.structure.geometry);
    watch(habitat.accent.geometry);
    watch(habitat.hull.geometry);
  }
  watch(batch.base.geometry);
  watch(batch.materials.habitatStructure);
  watch(batch.materials.habitatAccent);
  if (batch.labelBatch) watch(batch.labelBatch.texture);
  for (const state of batch.states) if (state.data) watch(state.data.texture);
  batch.dispose();
  for (const state of states) assert.ok(state.disposed, 'every habitat geometry/material/label disposed');
  assert.equal(parent.children.length, 0, 'group detaches from parent');
});

test('fort outlines cover base, habitat structure and owner accent with shared instance matrices', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch } = makeBatch(towers);
  assert.equal(batch.baseOutline, null, 'baseOutline stays lazy until setQuality enables outlines');
  for (const habitat of batch.habitats) {
    assert.equal(habitat.hull, null, `${habitat.id}: hull stays lazy until setQuality enables outlines`);
  }
  batch.setQuality(QUALITY_PRESETS.medium);
  assert.ok(batch.baseOutline.isInstancedMesh, 'baseOutline is an InstancedMesh');
  assert.equal(batch.baseOutline.geometry, batch.base.geometry, 'baseOutline shares base geometry');
  assert.equal(batch.baseOutline.instanceMatrix, batch.base.instanceMatrix, 'baseOutline shares base instanceMatrix');
  assert.equal(batch.baseOutline.visible, true, 'baseOutline is visible on medium tier');
  for (const habitat of batch.habitats) {
    assert.equal(habitat.hull.instanceMatrix, habitat.structure.instanceMatrix, `${habitat.id}: hull shares structure instanceMatrix`);
    assert.notEqual(habitat.hull.geometry, habitat.structure.geometry, `${habitat.id}: hull uses merged geometry`);
    assert.notEqual(habitat.hull.geometry, habitat.accent.geometry, `${habitat.id}: hull uses merged geometry`);
    assert.ok(habitat.hull.geometry.attributes.position, `${habitat.id}: hull has position attribute`);
    assert.ok(habitat.hull.geometry.attributes.normal, `${habitat.id}: hull has normal attribute`);
    const expectedVerts = (habitat.structure.geometry.index ? habitat.structure.geometry.index.count : habitat.structure.geometry.attributes.position.count)
      + (habitat.accent.geometry.index ? habitat.accent.geometry.index.count : habitat.accent.geometry.attributes.position.count);
    assert.equal(habitat.hull.geometry.attributes.position.count, expectedVerts, `${habitat.id}: hull merges structure and accent vertices`);
  }
  batch.setQuality(QUALITY_PRESETS.low);
  assert.equal(batch.baseOutline.visible, false, 'baseOutline hides on low tier');
  for (const habitat of batch.habitats) {
    assert.equal(habitat.hull.visible, false, `${habitat.id}: hull hides on low tier`);
  }
  batch.dispose();
});

test('camera and viewport providers survive sprite/atlas mode switches', () => {
  const camera = new THREE.OrthographicCamera(-10, 10, 23.77, -23.77, 0.1, 120);
  camera.updateProjectionMatrix();
  const viewport = { width: 390, height: 844 };
  const cameraProvider = () => camera;
  const viewportProvider = () => viewport;
  const towers = makeTowers(['p1']);
  const { batch } = makeBatch(towers, 16, { labels: 'sprites', cameraProvider, viewportProvider });
  assert.equal(batch.labelBatch, null, 'sprite-only construction stays lazy');
  batch.setLabelMode('atlas');
  assert.equal(batch.labelBatch.cameraProvider, cameraProvider);
  assert.equal(batch.labelBatch.viewportProvider, viewportProvider);
  batch.sync(towers, 0.016, 0.5);
  assert.equal(batch.labelBatch.debugInfo().cameraAttached, true);
  assert.ok(Math.abs(batch.labelBatch.predictedDigitPx() - 24) < 1e-9, 'default readability target is 24 CSS px (was 16)');
  batch.setLabelMode('sprites');
  batch.setLabelMode('atlas');
  assert.equal(batch.labelBatch.cameraProvider, cameraProvider, 'camera provider survives A/B');
  assert.equal(batch.labelBatch.viewportProvider, viewportProvider, 'viewport provider survives A/B');
  assert.ok(batch.labelBatch.geometry.instanceCount > 0, 'atlas is visible after A/B');
  batch.dispose();
});

test('levels 7 and 30 are strict real-habitat screen-space label regressions', () => {
  for (const levelId of [7, 30]) {
    const level = LEVELS[levelId - 1];
    const towers = level.towers.map((tower) => ({ ...tower }));
    const viewport = { width: 390, height: 844 };
    const camera = new THREE.OrthographicCamera(-7, 7, 15, -15, 0.1, 120);
    camera.position.set(0, 23, 16);
    camera.lookAt(0, 0.35, 0);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const positions = new Map(towers.map((tower) => [tower.id, new THREE.Vector3((tower.x - 0.5) * 13.0, 0.2, (tower.y - 0.5) * 18.0)]));
    const batch = new FortBatch(new THREE.Group(), Math.max(16, towers.length), {
      cameraProvider: () => camera, viewportProvider: () => viewport,
    });
    batch.reducedMotion = true;
    batch.load(towers, positions);
    batch.setLevelContext(level.id);
    batch.sync(towers, 0.016, 0.5);
    const labels = batch.labelBatch;
    const measured = labels.measure(camera, viewport.width, viewport.height);
    const project = labels._projector(camera, viewport.width, viewport.height);
    const obstacles = [...labels.layout.values()].map((layout) => ({
      id: layout.entry.id, rect: labels._projectBox(layout.entry.obstacle, project),
    }));
    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    assert.equal(measured.labels.length, towers.length, `level ${levelId}: every fort keeps its label`);
    assert.equal(labels.collisionStats.unresolved, 0, `level ${levelId}: no unresolved AABB case`);
    assert.equal(labels.collisionStats.labelOverlapMax, 0, `level ${levelId}: no label-label overlap`);
    assert.equal(labels.collisionStats.obstacleOverlapMax, 0, `level ${levelId}: no cross-fort obstacle overlap`);
    for (const label of measured.labels) {
      assert.ok(label.rect.x >= -1e-6 && label.rect.y >= -1e-6 && label.rect.x + label.rect.w <= viewport.width + 1e-6 && label.rect.y + label.rect.h <= viewport.height + 1e-6, `level ${levelId}/${label.id}: label stays on-screen`);
      assert.ok(label.digitRects.length >= 1, `level ${levelId}/${label.id}: digits are not clipped`);
      for (const obstacle of obstacles) assert.equal(overlap(label.rect, obstacle.rect), 0, `level ${levelId}/${label.id} clears ${obstacle.id}`);
      for (const other of measured.labels) if (other.id !== label.id) assert.equal(overlap(label.rect, other.rect), 0, `level ${levelId}/${label.id} clears ${other.id}`);
    }
    assert.equal(labels.debugInfo().drawCalls, 1, `level ${levelId}: one atlas draw call`);
    batch.dispose();
  }
});

// --- Precise component-hull anchor cache (docs/reference/label-precise-handoff.md) ---

function makeAnchorBatch(towers, options = {}) {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 15, -15, 0.1, 120);
  camera.position.set(0, 23, 16);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const positions = new Map(towers.map((tower, index) => [tower.id, new THREE.Vector3(index * 3.1 - 4, 0.2, (index % 2) * 2.2 - 1)]));
  const batch = new FortBatch(new THREE.Group(), Math.max(16, towers.length), {
    cameraProvider: () => camera, viewportProvider: () => viewport, ...options,
  });
  batch.reducedMotion = true;
  batch.load(towers, positions);
  return { batch, camera, viewport, positions };
}

test('precise anchors: static camera sync is a pure cache hit (same array instance, zero recompute)', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch } = makeAnchorBatch(towers);
  batch.sync(towers, 0.016, 0.5);
  const first = new Map([...batch.labelBatch.layout.values()].map((l) => [l.entry.id, l.entry.anchorCandidates]));
  const missesAfterFirst = batch.anchorStats().misses;
  assert.ok(missesAfterFirst >= towers.length, 'first sync computes candidates per fort');
  for (const [, candidates] of first) {
    assert.ok(Array.isArray(candidates) && candidates.length > 0, 'candidates present');
    assert.equal(typeof candidates.cacheKey, 'string', 'O(1) cache identity attached');
  }
  batch.sync(towers, 0.016, 0.516);
  batch.sync(towers, 0.016, 0.533);
  const stats = batch.anchorStats();
  assert.ok(stats.hits >= towers.length * 2, `static syncs are cache hits (hits=${stats.hits})`);
  assert.equal(stats.misses, missesAfterFirst, 'no recompute while nothing moved');
  for (const l of batch.labelBatch.layout.values()) {
    assert.equal(l.entry.anchorCandidates, first.get(l.entry.id), 'same array instance returned (zero allocation)');
  }
  assert.ok(batch.labelBatch.cacheStats.hits >= 1, 'LabelBatch placement cache also hits');
  batch.dispose();
});

test('precise anchors: camera move and fort move invalidate the cache honestly', () => {
  const towers = makeTowers(['p1', 'n1', 'e1']);
  const { batch, camera, positions } = makeAnchorBatch(towers);
  batch.sync(towers, 0.016, 0.5);
  const missesBase = batch.anchorStats().misses;
  camera.position.set(4, 20, 18);
  camera.updateMatrixWorld();
  batch.sync(towers, 0.016, 0.516);
  assert.ok(batch.anchorStats().misses > missesBase, 'camera move recomputes candidates');
  const missesAfterCamera = batch.anchorStats().misses;
  batch.sync(towers, 0.016, 0.533);
  assert.equal(batch.anchorStats().misses, missesAfterCamera, 'static again: hits resume');
  const moved = new Map(positions);
  moved.set('p1', new THREE.Vector3(9, 0.2, 9));
  batch.setPositions(moved);
  batch.sync(towers, 0.016, 0.55);
  assert.ok(batch.anchorStats().misses > missesAfterCamera, 'fort move recomputes candidates');
  batch.dispose();
});

test('precise anchors: candidates carry mesh-hull sources, confidence 0 and finite fort-space coords', () => {
  const towers = makeTowers(['p1', 'n1']);
  const { batch } = makeAnchorBatch(towers);
  batch.sync(towers, 0.016, 0.5);
  const sources = new Set();
  for (const l of batch.labelBatch.layout.values()) {
    const candidates = l.entry.anchorCandidates;
    assert.ok(candidates.length > 0);
    for (const candidate of candidates) {
      sources.add(candidate.source);
      assert.equal(candidate.confidence, 0);
      assert.ok(Number.isFinite(candidate.x) && Number.isFinite(candidate.y) && Number.isFinite(candidate.z), 'finite coords');
      assert.ok(candidate.source.startsWith('mesh-hull:'), `source ${candidate.source}`);
    }
  }
  for (const component of ['habitat', 'flag', 'pole']) {
    assert.ok([...sources].some((s) => s === `mesh-hull:${component}:vertex` || s === `mesh-hull:${component}:edge`), `${component} contributes hull candidates`);
  }
  // Union-AABB obstacle is still supplied unchanged alongside the candidates.
  for (const l of batch.labelBatch.layout.values()) {
    assert.ok(l.entry.obstacle && Array.isArray(l.entry.obstacle.min) && Array.isArray(l.entry.obstacle.max), 'union-AABB obstacle retained');
  }
  batch.dispose();
});

test('precise anchors: disabled or detached camera keeps the legacy route (no anchorCandidates)', () => {
  const towers = makeTowers(['p1', 'n1']);
  const { batch: disabled } = makeAnchorBatch(towers, { preciseAnchors: false });
  disabled.sync(towers, 0.016, 0.5);
  for (const l of disabled.labelBatch.layout.values()) {
    assert.equal(l.entry.anchorCandidates, undefined, 'preciseAnchors:false leaves entries untouched');
  }
  assert.equal(disabled.anchorStats().misses, 0, 'no anchor work when disabled');
  disabled.dispose();
  // Detached: no camera provider at all (default options) must not crash or attach candidates.
  const parent = new THREE.Group();
  const detached = new FortBatch(parent, 16);
  detached.reducedMotion = true;
  detached.load(towers, new Map(towers.map((t, i) => [t.id, new THREE.Vector3(i * 3, 0.2, 0)])));
  detached.sync(towers, 0.016, 0.5);
  for (const l of detached.labelBatch.layout.values()) {
    assert.equal(l.entry.anchorCandidates, undefined, 'detached route unchanged');
  }
  detached.dispose();
});

test('precise anchors: clearAnchorCache forces recompute; dispose releases caches', () => {
  const towers = makeTowers(['p1', 'n1']);
  const { batch } = makeAnchorBatch(towers);
  batch.sync(towers, 0.016, 0.5);
  const missesBase = batch.anchorStats().misses;
  batch.clearAnchorCache();
  assert.equal(batch.anchorStats().cachedStates, 0, 'candidate cache cleared');
  batch.sync(towers, 0.016, 0.516);
  assert.ok(batch.anchorStats().misses > missesBase, 'recompute after clear');
  batch.dispose();
  assert.equal(batch.anchorStats().cachedStates, 0, 'dispose releases candidate cache');
});
