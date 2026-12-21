// SPDX-License-Identifier: MIT
// A/B PROOF FIXTURE — do not edit by hand.
// Verbatim pre-fix src/render/board/FortBatch.js recovered from the immutable
// /tmp/pip-path-ab/dist-after source map, except for this provenance header
// and relative import specifiers (fixture lives in tools/proof/fixtures/).
// Original source sha256: c6c752bef26c3583c447bbbb357e5a4ca5d56c49aa008b85520d9ff2cea9e9d5.
// Built into dist-before by tools/proof/vite.fort-before.config.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Group, Sprite, SpriteMaterial } from 'three';
import { ownerInfo } from '../../../src/render/palette.js';
import { createTroopLabel, updateTroopLabel } from '../../../src/render/canvas-textures.js';
import { LabelBatch } from '../../../src/render/board/LabelBatch.js';
import {
  ANIMAL_VARIANTS,
  createHabitatGeometries,
  createHabitatMaterials,
  resolveVariantIndex,
  variantIndexFor,
} from '../../../src/render/animals/animal-variants.js';

const CREAM = '#fff3d6';
const INK = '#173f45';

/** Top of the cream base platform; every habitat architecture stands on it. */
export const PLATFORM_Y = 0.26;
/**
 * World-Y offset from a fort's worldTop to the top of its flag (the flag
 * instance sits at worldTop + 0.37 and the flag geometry spans y 0..0.35).
 * Label anchors use worldTop + FLAG_TOP_Y so labels never cover flags, roofs
 * or entrances (audit R2; see docs/research/topnotch-visual-technical-audit.md).
 */
export const FLAG_TOP_Y = 0.72;

function transformed(geometry, x, y, z, rx = 0, ry = 0, rz = 0) {
  geometry.rotateX(rx);
  geometry.rotateY(ry);
  geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

function makeFlagGeometry() {
  const shape = new THREE.Shape();
  // x starts at 0.04 (pole radius is 0.025) so the waving flag plane never cuts through the pole.
  shape.moveTo(0.04, 0);
  shape.lineTo(0.54, 0.05);
  shape.lineTo(0.4, 0.2);
  shape.lineTo(0.54, 0.35);
  shape.lineTo(0.04, 0.3);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function makeContactTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 5, 64, 64, 64);
  // Early fade-out so the annulus inner edge (see constructor) shows no hard ring.
  gradient.addColorStop(0, 'rgba(23,63,69,.38)');
  gradient.addColorStop(0.45, 'rgba(23,63,69,.18)');
  gradient.addColorStop(0.72, 'rgba(23,63,69,.05)');
  gradient.addColorStop(1, 'rgba(23,63,69,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeGlowMaterial() {
  return new THREE.RawShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    toneMapped: false,
    vertexShader: /* glsl */`
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      attribute mat4 instanceMatrix;
      attribute vec3 instanceColor;
      uniform mat4 modelViewMatrix;
      uniform mat4 projectionMatrix;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision mediump float;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        float radius = length(vUv - 0.5) * 2.0;
        float alpha = pow(max(0.0, 1.0 - radius), 3.2) * 0.055;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
  });
}

/**
 * Instanced toy forts whose superstructure IS the animal habitat: a full
 * treehouse, cottage, fox den, rabbit warren or owl hollow-tree per tower
 * (docs/research/habitat-design-directions.md), matching the cadets that
 * march out of that fort. The cream base platform, owner ring band, flag pole
 * + flag, contact shadow, glow, selection ring and troop labels are retained;
 * the generic body/merlons/roof/door are replaced by the architecture.
 *
 * Owner color reads via the base ring, the flag, and each habitat's owner kit
 * (entrance frame + one prop accent: awning, flower boxes, banner, gate/sign,
 * ribbon/lantern) on a white-painted accent mesh tinted per instance — nature
 * materials (incl. roofs/canopies) stay matte and muted.
 *
 * Habitats: one structure + one accent InstancedMesh per variant (5 variants,
 * only variants present in the level are visible) → +2 draw calls per variant
 * present, never per fort. Structures may cast shadows on high/medium tiers;
 * accents never do (shadow-pass budget). All materials matte (roughness high,
 * no emissive/additive glow).
 *
 * Clearance contract with cadet-spatial.js: architectures are centered on the
 * fort at scale 1 with a uniform capture pulse <= HABITAT_MAX_SCALE (1.16) and
 * raw radius <= HABITAT_RADIUS_BUDGET (0.85), so placed extent <= 0.99 stays
 * inside FORT_CLEARANCE_RADIUS (1.02) and cadets never clip a habitat.
 *
 * Variant derivation mirrors CadetBatch exactly (variantIndexFor(towerId,
 * levelId), levelId 0 by default), so a fort and its cadets always show the
 * same animal; the optional setLevelContext(levelId, towerVariants) hook must
 * be called with the same arguments on both batches (BoardScene note).
 *
 * Public API (BoardScene contract, unchanged): constructor(parent, maxForts,
 * options?), load(towers, positions), setPositions, setInteraction,
 * setReducedMotion, pulse, sync(towers, dt, elapsed), hitTest, setQuality,
 * dispose. Optional label integration: options.cameraProvider,
 * options.viewportProvider, setCameraProvider(), setViewportProvider(), and
 * the existing static setViewport(width, height) resize hook.
 */
export class FortBatch {
  constructor(parent, maxForts = 16, options = {}) {
    // labels: 'atlas' (default — LabelBatch, 1 draw call for all labels) or
    // 'sprites' (legacy per-fort sprites, kept for A/B measurement + fallback).
    this.labelMode = options.labels === 'sprites' ? 'sprites' : 'atlas';
    this.labelOptions = options.labelOptions || {};
    // Keep the providers on FortBatch as well as on LabelBatch. BoardScene can
    // attach them before load(), and an A/B switch to sprites must not lose them.
    // viewportProvider may return any { width, height } object (including the
    // BoardScene itself), so resize does not require a second per-frame hook.
    this.cameraProvider = options.cameraProvider ?? this.labelOptions.cameraProvider ?? null;
    this.viewportProvider = options.viewportProvider ?? this.labelOptions.viewportProvider ?? null;
    this.viewport = options.viewport ?? this.labelOptions.viewport ?? null;
    this.maxForts = maxForts;
    this.group = new Group();
    this.group.name = 'Instanced toy forts';
    parent.add(this.group);
    this.states = [];
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.hitSphere = new THREE.Sphere();
    this.hitPoint = new THREE.Vector3();
    this.interaction = { selectedId: null, validIds: [], focusId: null };
    this.reducedMotion = false;
    this.levelId = 0;
    this.towerVariants = null;

    const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, ...extra });
    const habitatMaterials = createHabitatMaterials();
    this.materials = {
      cream: standard(CREAM),
      door: standard(INK),
      ring: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      flag: standard('#ffffff', { side: THREE.DoubleSide }),
      selection: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }),
      contact: new THREE.MeshBasicMaterial({ map: makeContactTexture(), transparent: true, depthWrite: false, opacity: 0.72, toneMapped: false }),
      glow: makeGlowMaterial(),
      habitatStructure: habitatMaterials.structure,
      habitatAccent: habitatMaterials.accent,
    };

    // Ring-shaped shadows: a full plane at this height slices through the base cone along a
    // circle and z-fights; the annulus inner radius (1.0) clears the cone (radius <= 0.96 here).
    this.contact = this.instance(new THREE.RingGeometry(1.0, 1.325, 40, 1).rotateX(-Math.PI / 2), this.materials.contact, maxForts);
    this.contact.renderOrder = 1;
    this.glow = this.instance(new THREE.RingGeometry(1.0, 1.75, 40, 1).rotateX(-Math.PI / 2), this.materials.glow, maxForts, false, true);
    this.glow.renderOrder = 2;
    this.base = this.instance(new THREE.CylinderGeometry(0.91, 1.02, 0.26, 32).translate(0, 0.13, 0), this.materials.cream, maxForts, true);
    // Owner ring is a cone band parallel to the base cone (same slope, offset +0.012 radially,
    // y 0.15-0.25): the old torus sat half-buried in the base cone and below the grass, which
    // z-fought into a dashed ring. The parallel band never intersects the base at any scale.
    this.ring = this.instance(new THREE.CylinderGeometry(0.926, 0.969, 0.1, 32, 1, true), this.materials.ring, maxForts, false, true);
    this.pole = this.instance(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6).translate(0, 0.36, 0), this.materials.door, maxForts, false);
    this.flag = this.instance(makeFlagGeometry(), this.materials.flag, maxForts, false, true);
    this.selection = this.instance(transformed(new THREE.TorusGeometry(1.14, 0.045, 6, 40), 0, 0, 0, Math.PI / 2), this.materials.selection, maxForts, false, true);
    this.selection.renderOrder = 4;
    this.meshes = [this.contact, this.glow, this.base, this.ring, this.pole, this.flag];
    // One structure + one accent InstancedMesh per habitat variant (capacity
    // maxForts each). Counts are per-variant (assignHabitats), NOT states.length,
    // so these stay out of this.meshes. topY anchors pole/flag/label per variant.
    this.habitats = ANIMAL_VARIANTS.map((variant) => {
      const { structure, accent } = createHabitatGeometries(variant.id);
      const structureMesh = this.instance(structure, this.materials.habitatStructure, maxForts, false, false);
      const accentMesh = this.instance(accent, this.materials.habitatAccent, maxForts, false, true);
      structureMesh.visible = accentMesh.visible = false;
      return { id: variant.id, structure: structureMesh, accent: accentMesh, topY: structure.boundingBox.max.y };
    });
    this.labels = new Group();
    this.group.add(this.labels);
    this.labelBatch = this.labelMode === 'atlas' ? this._createLabelBatch() : null;
    // Scratch objects for per-frame label obstacle boxes (no allocations in sync).
    this._box = new THREE.Box3();
    this._box2 = new THREE.Box3();
    this._m4 = new THREE.Matrix4();
    this.flag.geometry.computeBoundingBox();
    this.pole.geometry.computeBoundingBox();
  }

  /** Create the atlas with the current providers, including after an A/B switch. */
  _createLabelBatch() {
    this.labelBatch = new LabelBatch(this.labels, {
      capacity: Math.max(16, this.maxForts),
      ...this.labelOptions,
      cameraProvider: this.cameraProvider,
      viewportProvider: this.viewportProvider,
      viewport: this.viewport,
    });
    return this.labelBatch;
  }

  instance(geometry, material, count, shadows = false, colors = false) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.frustumCulled = false;
    mesh.count = 0;
    if (colors) for (let i = 0; i < count; i++) mesh.setColorAt(i, this.color.set('#ffffff'));
    this.group.add(mesh);
    return mesh;
  }

  load(towers, positions) {
    this._disposeSprites();
    this.states = towers.map((tower, index) => {
      let sprite = null;
      let data = null;
      if (this.labelMode === 'sprites') {
        data = createTroopLabel();
        const material = new SpriteMaterial({ map: data.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
        sprite = new Sprite(material);
        sprite.scale.set(1.85, 1.16, 1);
        sprite.renderOrder = 20;
        this.labels.add(sprite);
      }
      return { id: tower.id, owner: tower.owner, troops: -1, pulse: 0, phase: index * 1.73, position: positions.get(tower.id), sprite, data, variantIndex: 0, habitatIndex: 0 };
    });
    for (const mesh of this.meshes) mesh.count = this.states.length;
    this.assignHabitats();
  }

  setPositions(positions) { for (const state of this.states) state.position = positions.get(state.id); }

  /** Disposes legacy per-fort sprite labels (no-op in atlas mode). */
  _disposeSprites() {
    for (const state of this.states) {
      if (!state.sprite) continue;
      state.sprite.removeFromParent();
      state.sprite.material.dispose();
      state.data.texture.dispose();
      state.sprite = null;
      state.data = null;
    }
  }

  _ensureSprites() {
    for (const state of this.states) {
      if (state.sprite) continue;
      const data = createTroopLabel();
      const material = new SpriteMaterial({ map: data.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      const sprite = new Sprite(material);
      sprite.scale.set(1.85, 1.16, 1);
      sprite.renderOrder = 20;
      this.labels.add(sprite);
      state.sprite = sprite;
      state.data = data;
      state.troops = -1; // force label refresh on next sync
    }
  }

  /** Runtime A/B switch for proof tooling + fallback. Default is 'atlas'. */
  setLabelMode(mode) {
    const next = mode === 'sprites' ? 'sprites' : 'atlas';
    if (next === this.labelMode) return;
    if (next === 'sprites') {
      if (!this.labelBatch) this._createLabelBatch();
      this.labelBatch.setEnabled(false);
      this.labelMode = 'sprites';
      this._ensureSprites();
    } else {
      this._disposeSprites();
      this.labelMode = 'atlas';
      if (!this.labelBatch) this._createLabelBatch();
      this.labelBatch.setEnabled(true);
    }
  }

  /** Attach the live camera; LabelBatch re-reads it on every sync(). */
  setCameraProvider(fn) {
    this.cameraProvider = fn || null;
    this.labelBatch?.setCameraProvider(this.cameraProvider);
  }

  /** Attach a live { width, height } provider; useful when resize is external. */
  setViewportProvider(fn) {
    this.viewportProvider = fn || null;
    this.labelBatch?.setViewportProvider(this.viewportProvider);
  }

  /** Static CSS viewport fallback (kept for the existing BoardScene resize hook).
   * An explicitly attached viewportProvider remains authoritative across resize. */
  setViewport(width, height) {
    this.viewport = { width, height };
    this.labelBatch?.setViewport(width, height);
  }
  setInteraction(interaction) { this.interaction = interaction; }
  setReducedMotion(reduced) { this.reducedMotion = reduced; }

  pulse(id) {
    const state = this.states.find((item) => item.id === id);
    if (state) state.pulse = 1;
  }

  /**
   * Optional integration hook mirroring CadetBatch.setLevelContext: salt the
   * deterministic variant derivation with a level id and/or pin towers to
   * variants (Map of towerId -> index/id/animal/pair). Re-derives immediately.
   * Call with the SAME arguments on fortBatch and cadetBatch so a fort and its
   * cadets always match. Never required — both default to levelId 0.
   */
  setLevelContext(levelId = 0, towerVariants = null) {
    this.levelId = levelId;
    this.towerVariants = towerVariants;
    this.assignHabitats();
  }

  /** Variant index for a tower id — identical derivation to CadetBatch. */
  variantIndexForTower(towerId) {
    const explicit = this.towerVariants ? resolveVariantIndex(this.towerVariants.get(towerId)) : -1;
    if (explicit >= 0) return explicit;
    return variantIndexFor(String(towerId), this.levelId);
  }

  /**
   * Assign every fort its habitat variant and its slot within that variant's
   * instanced meshes, then set per-variant counts/visibility. Runs on load()
   * and on setLevelContext(); slot assignment is stable for a given tower list.
   */
  assignHabitats() {
    const slots = new Array(ANIMAL_VARIANTS.length).fill(0);
    for (const state of this.states) {
      state.variantIndex = this.variantIndexForTower(state.id);
      state.habitatIndex = slots[state.variantIndex];
      slots[state.variantIndex] += 1;
    }
    this.habitats.forEach((habitat, index) => {
      habitat.structure.count = slots[index];
      habitat.accent.count = slots[index];
      habitat.structure.visible = slots[index] > 0;
      habitat.accent.visible = slots[index] > 0;
    });
  }

  sync(towers, dt, elapsed) {
    const labelEntries = [];
    for (let i = 0; i < this.states.length; i++) {
      const state = this.states[i];
      const tower = towers[i];
      if (!tower || !state.position) continue;
      if (state.owner !== tower.owner || state.troops !== tower.troops) {
        state.owner = tower.owner;
        state.troops = tower.troops;
        if (this.labelMode === 'sprites' && state.data) updateTroopLabel(state.data, tower.troops, tower.owner);
      }
      state.pulse = Math.max(0, state.pulse - dt * 1.8);
      const info = ownerInfo(tower.owner);
      const spring = state.pulse > 0 && !this.reducedMotion ? 1 + Math.sin((1 - state.pulse) * Math.PI * 4) * state.pulse * 0.16 : 1;
      const x = state.position.x;
      const z = state.position.z;
      const habitat = this.habitats[state.variantIndex];
      const worldTop = PLATFORM_Y + habitat.topY * spring;
      const glowPulse = this.reducedMotion ? 1 : 1 + Math.sin(elapsed * 2.1 + state.phase) * 0.035;

      this.matrix(this.contact, i, x, 0.155, z, spring, spring, spring, 0);
      this.matrix(this.glow, i, x, 0.165, z, glowPulse, glowPulse, glowPulse, 0, info.color);
      this.matrix(this.base, i, x, 0, z, 1, 1, 1, 0);
      // Ring keeps unit scale: it is parallel-offset from the base cone, so pulsing it would
      // sink the band into the base. The pulse still reads on the habitat, glow and flag.
      this.matrix(this.ring, i, x, 0.2, z, 1, 1, 1, 0, info.color);
      // Full habitat architecture on the platform; uniform capture pulse (extent
      // stays inside the cadet clearance circle — see class docstring).
      this.matrix(habitat.structure, state.habitatIndex, x, PLATFORM_Y, z, spring, spring, spring, 0);
      this.matrix(habitat.accent, state.habitatIndex, x, PLATFORM_Y, z, spring, spring, spring, 0, info.color);
      // Flag pole + flag ride the building top; the atlas world anchor starts above them.
      this.matrix(this.pole, i, x, worldTop - 0.05, z, 1, 1, 1, 0);
      const wave = this.reducedMotion ? 0 : Math.sin(elapsed * 3.2 + state.phase) * 0.18;
      this.matrix(this.flag, i, x, worldTop + 0.37, z, 1 + wave * 0.25, 1, 1, wave - 0.35, info.color);
      if (this.labelMode === 'sprites' && state.sprite) {
        state.sprite.position.set(x, worldTop + 1.1, z);
      } else if (this.labelBatch) {
        // The atlas world anchor starts above the flag top. LabelBatch's
        // attached-camera solver may move the CSS rect horizontally/vertically
        // and attach a leader; every fort's habitat+flag+pole AABB is supplied
        // so cross-fort occlusion is avoided rather than only own-fort overlap.
        habitat.structure.getMatrixAt(state.habitatIndex, this._m4);
        const obstacle = this._box.copy(habitat.structure.geometry.boundingBox).applyMatrix4(this._m4);
        this.flag.getMatrixAt(i, this._m4);
        obstacle.union(this._box2.copy(this.flag.geometry.boundingBox).applyMatrix4(this._m4));
        this.pole.getMatrixAt(i, this._m4);
        obstacle.union(this._box2.copy(this.pole.geometry.boundingBox).applyMatrix4(this._m4));
        labelEntries.push({
          id: state.id,
          x,
          z,
          anchorY: worldTop + FLAG_TOP_Y,
          troops: tower.troops,
          owner: tower.owner,
          visible: true,
          obstacle: { min: obstacle.min.toArray(), max: obstacle.max.toArray() },
        });
      }
    }
    if (this.labelBatch && this.labelMode === 'atlas') this.labelBatch.sync(labelEntries);
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (const habitat of this.habitats) {
      if (habitat.structure.count === 0) continue;
      habitat.structure.instanceMatrix.needsUpdate = true;
      habitat.accent.instanceMatrix.needsUpdate = true;
      if (habitat.accent.instanceColor) habitat.accent.instanceColor.needsUpdate = true;
    }
    this.syncSelection(elapsed);
  }

  matrix(mesh, index, x, y, z, sx, sy, sz, ry = 0, color = null) {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, ry, 0);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
    if (color && mesh.instanceColor) mesh.setColorAt(index, this.color.set(color));
  }

  syncSelection(elapsed) {
    if (!this.interaction.selectedId && !this.interaction.focusId && !(this.interaction.validIds || []).length) {
      this.selection.count = 0;
      return;
    }
    const ids = [];
    if (this.interaction.selectedId) ids.push({ id: this.interaction.selectedId, color: '#fff3a6' });
    for (const id of this.interaction.validIds || []) if (id !== this.interaction.selectedId) ids.push({ id, color: '#ffffff' });
    if (this.interaction.focusId && !ids.some((item) => item.id === this.interaction.focusId)) ids.push({ id: this.interaction.focusId, color: '#ffcf4a' });
    this.selection.count = Math.min(ids.length, this.maxForts);
    for (let i = 0; i < this.selection.count; i++) {
      const state = this.states.find((item) => item.id === ids[i].id);
      if (!state?.position) continue;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(elapsed * 5 + i) * 0.07;
      this.matrix(this.selection, i, state.position.x, 0.2, state.position.z, pulse, pulse, pulse, 0, ids[i].color);
    }
    this.selection.instanceMatrix.needsUpdate = true;
    if (this.selection.instanceColor) this.selection.instanceColor.needsUpdate = true;
  }

  hitTest(raycaster) {
    let bestId = null;
    let bestDistance = Infinity;
    for (const state of this.states) {
      if (!state.position) continue;
      // Sphere sized to the habitat architecture (taller buildings get a
      // higher center and larger radius) so the whole building stays tappable.
      const topY = this.habitats[state.variantIndex].topY;
      this.hitSphere.center.set(state.position.x, PLATFORM_Y + topY * 0.5, state.position.z);
      this.hitSphere.radius = 1.3 + topY * 0.3;
      const hit = raycaster.ray.intersectSphere(this.hitSphere, this.hitPoint);
      if (!hit) continue;
      const distance = raycaster.ray.origin.distanceToSquared(hit);
      if (distance < bestDistance) { bestDistance = distance; bestId = state.id; }
    }
    return bestId;
  }

  setQuality(preset) {
    this.base.castShadow = preset.shadows;
    this.base.receiveShadow = preset.shadows;
    // Habitat structures cast/receive shadows except on the low tier (shadow-pass
    // draw budget); accents never cast (owner-kit detail, budget-safe). Habitats
    // are gameplay identity, so they stay visible on every tier; empty variants
    // stay hidden (no draw call).
    for (const habitat of this.habitats) {
      const shadows = preset.shadows && preset.tier !== 'low';
      habitat.structure.castShadow = shadows;
      habitat.structure.receiveShadow = shadows;
      habitat.structure.visible = habitat.structure.count > 0;
      habitat.accent.visible = habitat.accent.count > 0;
    }
    this.glow.visible = preset.tier === 'high';
    for (const material of Object.values(this.materials)) material.needsUpdate = true;
  }

  dispose() {
    if (this.labelBatch) {
      this.labelBatch.dispose();
      this.labelBatch = null;
    }
    this._disposeSprites();
    const geometries = new Set();
    const materials = new Set();
    this.group.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material && !Array.isArray(object.material)) materials.add(object.material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.materials.contact.map.dispose();
    this.group.removeFromParent();
  }
}
