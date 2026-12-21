import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Group, Sprite, SpriteMaterial } from 'three';
import { disposeObject } from '../../engine/Entity.js';
import { ownerInfo } from '../palette.js';
import { createFortBaseTexture } from '../textures.js';
import { createOutlineHull, createOutlineMaterial } from '../materials.js';
import { createTroopLabel, updateTroopLabel } from '../canvas-textures.js';
import { LabelBatch } from './LabelBatch.js';
import {
  ANIMAL_VARIANTS,
  createHabitatGeometries,
  createHabitatMaterials,
  createHabitatUpgradeGeometries,
  createUpgradeSharedGeometries,
  resolveVariantIndex,
  variantIndexFor,
} from '../animals/animal-variants.js';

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
/** Fixed flag yaw: the old animated yaw swept the silhouette across nearby roads. */
export const FLAG_YAW = -0.35;
/**
 * Static selection ring just above the play surface (y 0.13) and below the
 * contact plane (y 0.155). It stays below every cadet/habitat, while its
 * outer diameter (2.48) clears the closest current fort spacing (2.52).
 * Roads cross this plane, so the material offset layers the ties explicitly:
 * grass (offset 0) loses to selection (-0.5), and roads (offset -1) win.
 */
export const SELECTION_Y = 0.135;
export const SELECTION_INNER_RADIUS = 1.14;
export const SELECTION_OUTER_RADIUS = 1.24;
export const SELECTION_POLYGON_OFFSET = -0.5;

function mergeOutlineGeometry(geometries) {
  const parts = geometries.map((source) => {
    const g = source.index ? source.toNonIndexed() : source.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    return g;
  });
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}
function makeFlagGeometry() {
  const shape = new THREE.Shape();
  // x starts at 0.04 (pole radius is 0.025) so the flag plane never cuts through the pole.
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
const DOWNGRADE_DELAY = 1;
const approach = (value, target, step) => (value < target ? Math.min(target, value + step) : Math.max(target, value - step));

/** Upgrade-kit scale for an animation value 0..1: soft overshoot on the way in. */
function growScale(t, reduced) {
  if (t <= 0) return 0;
  if (reduced || t >= 1) return 1;
  const c = 1.6; // easeOutBack, peak ~1.06
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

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
    // Shared tint scratches for non-geometric glow/selection feedback.
    this.glowTint = new THREE.Color();
    this.selectionTint = new THREE.Color();
    this.hitSphere = new THREE.Sphere();
    this.hitPoint = new THREE.Vector3();
    this.interaction = { selectedId: null, validIds: [], focusId: null };
    this.reducedMotion = false;
    this.levelId = 0;
    this.towerVariants = null;

    const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, ...extra });
    const baseTexture = createFortBaseTexture();
    const creamExtra = baseTexture ? { map: baseTexture, roughness: 0.86 } : {};
    const habitatMaterials = createHabitatMaterials();
    this.materials = {
      cream: standard(CREAM, creamExtra),
      door: standard(INK),
      ring: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      // The opaque flag keeps normal depth occlusion so roads/terrain cannot
      // erase it. Its transform and owner tint stay fixed between capture pulses.
      flag: standard('#ffffff', { side: THREE.DoubleSide }),
      selection: new THREE.MeshBasicMaterial({
        color: '#ffffff', transparent: true, opacity: 0.95,
        depthTest: true, depthWrite: false, toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: SELECTION_POLYGON_OFFSET,
        polygonOffsetUnits: SELECTION_POLYGON_OFFSET,
      }),
      contact: new THREE.MeshBasicMaterial({ map: makeContactTexture(), transparent: true, depthWrite: false, opacity: 0.72, toneMapped: false }),
      glow: null,
      outline: null,
      habitatStructure: habitatMaterials.structure,
      habitatAccent: habitatMaterials.accent,
    };

    // Ring-shaped shadows: a full plane at this height slices through the base cone along a
    // circle and z-fights; the annulus inner radius (1.0) clears the cone (radius <= 0.96 here).
    this.contact = this.instance(new THREE.RingGeometry(1.0, 1.325, 40, 1).rotateX(-Math.PI / 2), this.materials.contact, maxForts);
    this.contact.renderOrder = 1;
    this.glow = null;
    this.base = this.instance(new THREE.CylinderGeometry(0.91, 1.02, 0.26, 32).translate(0, 0.13, 0), this.materials.cream, maxForts, true);
    this.baseOutline = null;
    // Owner ring is a cone band parallel to the base cone (same slope, offset +0.012 radially,
    // y 0.15-0.25): the old torus sat half-buried in the base cone and below the grass, which
    // z-fought into a dashed ring. The parallel band never intersects the base at any scale.
    this.ring = this.instance(new THREE.CylinderGeometry(0.926, 0.969, 0.1, 32, 1, true), this.materials.ring, maxForts, false, true);
    this.pole = this.instance(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6).translate(0, 0.36, 0), this.materials.door, maxForts, false);
    this.flag = this.instance(makeFlagGeometry(), this.materials.flag, maxForts, false, true);
    this.flag.castShadow = false;
    this.flag.receiveShadow = false;
    // Flat, static selection geometry: no animated torus intersection or
    // per-frame scale change can crawl across road pixels; offsets layer ties.
    this.selection = this.instance(
      new THREE.RingGeometry(SELECTION_INNER_RADIUS, SELECTION_OUTER_RADIUS, 40, 1).rotateX(-Math.PI / 2),
      this.materials.selection, maxForts, false, true,
    );
    this.selection.renderOrder = 4;
    this.meshes = [this.contact, this.base, this.ring, this.pole, this.flag];
    // One structure + one accent InstancedMesh per habitat variant (capacity
    // maxForts each). Counts are per-variant (assignHabitats), NOT states.length,
    // so these stay out of this.meshes. topY anchors pole/flag/label per variant.
    this.habitats = ANIMAL_VARIANTS.map((variant) => {
      const { structure, accent } = createHabitatGeometries(variant.id);
      const structureMesh = this.instance(structure, this.materials.habitatStructure, maxForts, false, false);
      const accentMesh = this.instance(accent, this.materials.habitatAccent, maxForts, false, true);
      structureMesh.visible = accentMesh.visible = false;
      // Upgrade kits (docs/research/fort-upgrade-looks.md): tier 2 adds kit2,
      // tier 3 adds kit3 on top of it. Vertex-colored, matte, same material as
      // the structure; slots mirror habitatIndex; hidden while no fort shows them.
      const kits = createHabitatUpgradeGeometries(variant.id);
      const kit2 = this.instance(kits.tier2, this.materials.habitatStructure, maxForts, false, false);
      const kit3 = this.instance(kits.tier3, this.materials.habitatStructure, maxForts, false, false);
      kit2.visible = kit3.visible = false;
      return { id: variant.id, structure: structureMesh, accent: accentMesh, kit2, kit3, hull: null, topY: structure.boundingBox.max.y };
    });
    // Shared tier grammar for every hut: a gold trim band on the platform from
    // tier 2, a gold star finial on the flag pole at tier 3 (one draw call each,
    // only while some fort shows it). Owner colour stays on ring + flag.
    const shared = createUpgradeSharedGeometries();
    this.trim = this.instance(shared.trim, this.materials.habitatStructure, maxForts, false, false);
    this.star = this.instance(shared.star, this.materials.habitatStructure, maxForts, false, false);
    this.trim.visible = this.star.visible = false;
    this.labels = new Group();
    this.group.add(this.labels);
    this.labelBatch = this.labelMode === 'atlas' ? this._createLabelBatch() : null;
    // Scratch objects for per-frame label obstacle boxes (no allocations in sync).
    this._box = new THREE.Box3();
    this._box2 = new THREE.Box3();
    this._m4 = new THREE.Matrix4();
    this.flag.geometry.computeBoundingBox();
    this.pole.geometry.computeBoundingBox();

    // --- Precise component-hull label anchors (docs/reference/label-precise-handoff.md) ---
    // Performance-conscious integration: candidates are cached per fort and only
    // recomputed when a cache key changes. The key hashes the camera world +
    // projection matrices, the viewport, the label mesh world matrix and the three
    // relevant instance matrices (habitat structure, flag, pole) plus the habitat
    // slot state — so a static camera with no capture pulse is a pure cache hit
    // (zero allocations, zero projection work) instead of the proof's per-frame
    // allocation-heavy recompute. Set preciseAnchors: false to A/B the legacy
    // union-edge route; the union-AABB obstacles themselves never change.
    this.preciseAnchors = options.preciseAnchors ?? this.labelOptions.preciseAnchors ?? true;
    this._anchorHullCache = new WeakMap(); // geometry -> { points: Float32Array, count }
    this._anchorCandidateCache = new Map(); // state.id -> { h1, h2, candidates }
    this._anchorStats = { hits: 0, misses: 0, hullBuilds: 0, lastCandidates: 0, maxCandidates: 0, lastComputeMs: 0, maxComputeMs: 0 };
    this._anchorScratch = {
      instanceMatrices: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()],
      combined: new THREE.Matrix4(),
      viewProj: new THREE.Matrix4(),
      f32: new Float32Array(1),
      projX: new Float64Array(64),
      projY: new Float64Array(64),
      worldX: new Float64Array(64),
      worldY: new Float64Array(64),
      worldZ: new Float64Array(64),
      order: new Int32Array(64),
      stack: new Int32Array(64),
      hull: new Int32Array(64),
    };
    // Exact float-bit hashing for cache keys (no quantization, no string alloc).
    this._anchorScratch.u32 = new Uint32Array(this._anchorScratch.f32.buffer);
    // Reused per-sync work list (zero steady-state allocation) + viewport scratch.
    this._anchorWork = { entries: [], states: [], habitats: [], indices: new Int32Array(64), count: 0 };
    this._anchorViewport = { width: 0, height: 0 };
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
      return { id: tower.id, owner: tower.owner, troops: -1, pulse: 0, phase: index * 1.73, position: positions.get(tower.id), sprite, data, variantIndex: 0, habitatIndex: 0, tier: 1, kit2: 0, kit3: 0 };
    });
    for (const mesh of this.meshes) mesh.count = this.states.length;
    if (this.glow) this.glow.count = this.states.length;
    this.trim.count = this.star.count = this.states.length;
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
      habitat.kit2.count = slots[index];
      habitat.kit3.count = slots[index];
      habitat.structure.visible = slots[index] > 0;
      habitat.accent.visible = slots[index] > 0;
    });
  }

  sync(towers, dt, elapsed, rules = null) {
    const labelEntries = [];
    const anchorWork = this._anchorWork;
    anchorWork.count = 0;
    const updateGlow = Boolean(this.glow && this.glow.visible);
    let kitsShown2 = false;
    let kitsShown3 = false;
    for (let i = 0; i < this.states.length; i++) {
      const state = this.states[i];
      const tower = towers[i];
      if (!tower || !state.position) continue;
      const captured = state.owner !== tower.owner;
      if (captured || state.troops !== tower.troops) {
        state.owner = tower.owner;
        state.troops = tower.troops;
        if (this.labelMode === 'sprites' && state.data) updateTroopLabel(state.data, tower.troops, tower.owner);
      }
      state.pulse = Math.max(0, state.pulse - dt * 1.8);
      // Upgrade kits grow in (with a small overshoot) and shrink out gently on a
      // downgrade; reduced motion snaps. Show only a strength that is real: neutrals never, enemies only when their
      // tier bonus applies (rules.enemyTiers). Going up is instant; going down
      // waits DOWNGRADE_DELAY so a fort streaming troops around 12/28 never
      // flickers between looks (docs/research/fort-upgrade-looks.md).
      const owned = tower.owner === 'player' || (tower.owner !== 'neutral' && rules?.enemyTiers === true);
      const simTier = owned ? (tower.tier || 1) : 1;
      if (simTier >= state.tier) {
        state.tier = simTier;
        state.downTimer = 0;
      } else if (captured) {
        state.tier = simTier; // captured: the new owner starts from its own look
        state.downTimer = 0;
      } else {
        state.downTimer = (state.downTimer || 0) + dt;
        if (state.downTimer >= DOWNGRADE_DELAY) { state.tier = simTier; state.downTimer = 0; }
      }
      const kitStep = this.reducedMotion ? 1 : dt * 3.2;
      state.kit2 = approach(state.kit2, state.tier >= 2 ? 1 : 0, kitStep);
      state.kit3 = approach(state.kit3, state.tier >= 3 ? 1 : 0, kitStep);
      if (state.kit2 > 0) kitsShown2 = true;
      if (state.kit3 > 0) kitsShown3 = true;
      const info = ownerInfo(tower.owner);
      const spring = state.pulse > 0 && !this.reducedMotion ? 1 + Math.sin((1 - state.pulse) * Math.PI * 4) * state.pulse * 0.16 : 1;
      const x = state.position.x;
      const z = state.position.z;
      const habitat = this.habitats[state.variantIndex];
      const worldTop = PLATFORM_Y + habitat.topY * spring;
      this.matrix(this.contact, i, x, 0.155, z, spring, spring, spring, 0);
      if (updateGlow) {
        // Keep the glow footprint static: its moving annulus edge crawled across
        // nearby road pixels. The matte NormalBlending shader is unchanged; only
        // the owner tint pulses, and reduced motion fixes that tint as well.
        const glowPulse = this.reducedMotion ? 1 : 0.9 + 0.1 * (0.5 + 0.5 * Math.sin(elapsed * 2.1 + state.phase));
        const glowTint = this.glowTint.set(info.color).multiplyScalar(glowPulse);
        this.matrix(this.glow, i, x, 0.165, z, 1, 1, 1, 0, glowTint);
      }
      this.matrix(this.base, i, x, 0, z, 1, 1, 1, 0);
      // Ring keeps unit scale: it is parallel-offset from the base cone, so pulsing it would
      // sink the band into the base. Capture feedback still reads on habitat and flag.
      this.matrix(this.ring, i, x, 0.2, z, 1, 1, 1, 0, info.color);
      // Full habitat architecture on the platform; uniform capture pulse (extent
      // stays inside the cadet clearance circle — see class docstring).
      this.matrix(habitat.structure, state.habitatIndex, x, PLATFORM_Y, z, spring, spring, spring, 0);
      this.matrix(habitat.accent, state.habitatIndex, x, PLATFORM_Y, z, spring, spring, spring, 0, info.color);
      const k2 = growScale(state.kit2, this.reducedMotion);
      const k3 = growScale(state.kit3, this.reducedMotion);
      // Kits scale about the fort centre (x/z) and grow up from the platform;
      // a zero scale hides the instance without a draw call per fort.
      this.matrix(habitat.kit2, state.habitatIndex, x, PLATFORM_Y, z, spring * k2, spring * k2, spring * k2, 0);
      this.matrix(habitat.kit3, state.habitatIndex, x, PLATFORM_Y, z, spring * k3, spring * k3, spring * k3, 0);
      this.matrix(this.trim, i, x, 0, z, k2 > 0 ? 1 : 0, k2, k2 > 0 ? 1 : 0, 0);
      // Flag pole + flag ride the building top; the atlas world anchor starts above them.
      this.matrix(this.pole, i, x, worldTop - 0.05, z, 1, 1, 1, 0);
      // Keep the flag transform and owner tint static between intentional
      // capture pulses. The old geometric wave moved its silhouette over road
      // pixels (direct occlusion, not a shadow-map effect). The capture spring
      // still moves pole/flag through worldTop; selection keeps its own tint pulse.
      this.matrix(this.flag, i, x, worldTop + 0.37, z, 1, 1, 1, FLAG_YAW, info.color);
      this.matrix(this.star, i, x, worldTop - 0.05 + 0.72, z, k3, k3, k3, 0);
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
        if (this.preciseAnchors) {
          // Record for the post-loop cache-checked anchor pass (reused slots,
          // no per-frame allocation on the steady-state cache-hit path).
          const w = anchorWork;
          if (w.indices.length <= w.count) {
            const grown = new Int32Array(w.indices.length * 2);
            grown.set(w.indices);
            w.indices = grown;
          }
          w.entries[w.count] = labelEntries[labelEntries.length - 1];
          w.states[w.count] = state;
          w.habitats[w.count] = habitat;
          w.indices[w.count] = i;
          w.count += 1;
        }
      }
    }
    if (this.labelBatch && this.labelMode === 'atlas') {
      if (this.preciseAnchors) this._syncAnchorCandidates();
      this.labelBatch.sync(labelEntries);
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (updateGlow) {
      this.glow.instanceMatrix.needsUpdate = true;
      if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
    }
    this.trim.visible = kitsShown2;
    this.star.visible = kitsShown3;
    if (kitsShown2) this.trim.instanceMatrix.needsUpdate = true;
    if (kitsShown3) this.star.instanceMatrix.needsUpdate = true;
    for (const habitat of this.habitats) {
      if (habitat.structure.count === 0) continue;
      habitat.kit2.visible = kitsShown2;
      habitat.kit3.visible = kitsShown3;
      if (kitsShown2) habitat.kit2.instanceMatrix.needsUpdate = true;
      if (kitsShown3) habitat.kit3.instanceMatrix.needsUpdate = true;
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

  // --- Precise component-hull anchors (cache-checked; see constructor note) ---

  /** Mix one float's exact bits into a 32-bit hash (no quantization, no alloc). */
  _anchorMix(h, value) {
    const s = this._anchorScratch;
    s.f32[0] = value;
    let x = (s.u32[0] ^ h) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
    return (x ^ (x >>> 16)) >>> 0;
  }

  _anchorHashMatrix(h, matrix) {
    const e = matrix.elements;
    for (let i = 0; i < 16; i += 1) h = this._anchorMix(h, e[i]);
    return h;
  }

  /**
   * Local-space convex hull points of a geometry, cached per geometry in a
   * WeakMap (CPU only, built once; no GPU resources). Coplanar/degenerate
   * geometry (the flag) keeps its unique real vertices, as in the proof.
   */
  _anchorHullPoints(geometry) {
    const cached = this._anchorHullCache.get(geometry);
    if (cached) return cached;
    const attribute = geometry.attributes.position;
    const input = [];
    const seen = new Set();
    for (let i = 0; i < attribute.count; i += 1) {
      const x = attribute.getX(i); const y = attribute.getY(i); const z = attribute.getZ(i);
      const key = `${x.toFixed(6)}|${y.toFixed(6)}|${z.toFixed(6)}`;
      if (!seen.has(key)) { seen.add(key); input.push(new THREE.Vector3(x, y, z)); }
    }
    let faces = [];
    try { faces = new ConvexHull().setFromPoints(input).faces; } catch { faces = []; }
    const points = [];
    if (!faces.length) {
      for (const point of input) points.push(point);
    } else {
      const hullSeen = new Set();
      for (const face of faces) {
        let edge = face.edge;
        do {
          const point = edge.head().point;
          const key = `${point.x.toFixed(6)}|${point.y.toFixed(6)}|${point.z.toFixed(6)}`;
          if (!hullSeen.has(key)) { hullSeen.add(key); points.push(point.clone()); }
          edge = edge.next;
        } while (edge !== face.edge);
      }
    }
    const flat = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i += 1) {
      flat[i * 3] = points[i].x; flat[i * 3 + 1] = points[i].y; flat[i * 3 + 2] = points[i].z;
    }
    const record = { points: flat, count: points.length };
    this._anchorHullCache.set(geometry, record);
    this._anchorStats.hullBuilds += 1;
    return record;
  }

  _anchorEnsureCapacity(count) {
    const s = this._anchorScratch;
    if (s.projX.length >= count) return;
    let cap = s.projX.length;
    while (cap < count) cap *= 2;
    s.projX = new Float64Array(cap); s.projY = new Float64Array(cap);
    s.worldX = new Float64Array(cap); s.worldY = new Float64Array(cap); s.worldZ = new Float64Array(cap);
    s.order = new Int32Array(cap); s.stack = new Int32Array(cap); s.hull = new Int32Array(cap);
  }

  /**
   * Project local hull points to screen (deduped by screen position) and keep
   * their fort-space world coordinates. Fills the scratch arrays, returns count.
   */
  _anchorProjectPoints(hull, instanceElements, combinedElements, viewport, s) {
    const seen = new Set();
    const width = viewport.width;
    const height = viewport.height;
    let count = 0;
    for (let i = 0; i < hull.count; i += 1) {
      const x = hull.points[i * 3]; const y = hull.points[i * 3 + 1]; const z = hull.points[i * 3 + 2];
      const im = instanceElements;
      const wx = im[0] * x + im[4] * y + im[8] * z + im[12];
      const wy = im[1] * x + im[5] * y + im[9] * z + im[13];
      const wz = im[2] * x + im[6] * y + im[10] * z + im[14];
      const e = combinedElements;
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const cy = e[1] * x + e[5] * y + e[9] * z + e[13];
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15];
      const w = cw || 1;
      const sx = ((cx / w) * 0.5 + 0.5) * width;
      const sy = (1 - ((cy / w) * 0.5 + 0.5)) * height;
      const key = `${sx.toFixed(6)}|${sy.toFixed(6)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      s.projX[count] = sx; s.projY[count] = sy;
      s.worldX[count] = wx; s.worldY[count] = wy; s.worldZ[count] = wz;
      count += 1;
    }
    return count;
  }

  /** Monotone-chain 2D hull over the scratch projection arrays; fills s.hull. */
  _anchorHull2DIndices(count, s) {
    if (count <= 2) {
      for (let i = 0; i < count; i += 1) s.hull[i] = i;
      return count;
    }
    const { projX, projY, order, stack, hull } = s;
    for (let i = 0; i < count; i += 1) order[i] = i;
    order.subarray(0, count).sort((a, b) => (projX[a] - projX[b]) || (projY[a] - projY[b]) || (a - b));
    const cross = (o, a, b) => (projX[a] - projX[o]) * (projY[b] - projY[o]) - (projY[a] - projY[o]) * (projX[b] - projX[o]);
    let k = 0;
    for (let i = 0; i < count; i += 1) {
      const p = order[i];
      while (k >= 2 && cross(stack[k - 2], stack[k - 1], p) <= 0) k -= 1;
      stack[k] = p; k += 1;
    }
    const lower = k + 1;
    for (let i = count - 2; i >= 0; i -= 1) {
      const p = order[i];
      while (k >= lower && cross(stack[k - 2], stack[k - 1], p) <= 0) k -= 1;
      stack[k] = p; k += 1;
    }
    const hullCount = k - 1;
    for (let i = 0; i < hullCount; i += 1) hull[i] = stack[i];
    return hullCount;
  }

  /** Recompute candidates for one fort (cache miss path; allocates on purpose). */
  _computeAnchorCandidates(state, stateIndex, habitat, camera, viewport, batch, instanceMatrices, h1, h2) {
    const s = this._anchorScratch;
    // viewProj = projection * matrixWorldInverse * labelMesh.matrixWorld
    s.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    s.viewProj.multiplyMatrices(s.viewProj, batch.mesh.matrixWorld);
    const meshes = [habitat.structure, this.flag, this.pole];
    const names = ['habitat', 'flag', 'pole'];
    const candidates = [];
    for (let c = 0; c < 3; c += 1) {
      const hull = this._anchorHullPoints(meshes[c].geometry);
      this._anchorEnsureCapacity(hull.count);
      s.combined.multiplyMatrices(s.viewProj, instanceMatrices[c]);
      const count = this._anchorProjectPoints(hull, instanceMatrices[c].elements, s.combined.elements, viewport, s);
      const hullCount = this._anchorHull2DIndices(count, s);
      for (let i = 0; i < hullCount; i += 1) {
        const p = s.hull[i];
        candidates.push({ x: s.worldX[p], y: s.worldY[p], z: s.worldZ[p], component: names[c], source: `mesh-hull:${names[c]}:vertex`, confidence: 0 });
      }
      const edgeCount = hullCount > 2 ? hullCount : Math.max(0, hullCount - 1);
      for (let i = 0; i < edgeCount; i += 1) {
        const a = s.hull[i];
        const b = s.hull[(i + 1) % hullCount];
        // Orthographic projection preserves this world-space midpoint.
        candidates.push({
          x: (s.worldX[a] + s.worldX[b]) / 2,
          y: (s.worldY[a] + s.worldY[b]) / 2,
          z: (s.worldZ[a] + s.worldZ[b]) / 2,
          component: names[c], source: `mesh-hull:${names[c]}:edge`, confidence: 0,
        });
      }
    }
    // O(1) identity for LabelBatch's placement-cache key (avoids JSON-serializing
    // up to hundreds of candidates per frame); plain arrays keep the old path.
    candidates.cacheKey = `${h1}:${h2}`;
    this._anchorCandidateCache.set(state.id, { h1, h2, candidates });
    return candidates;
  }

  /**
   * Cache-checked precise anchor candidates for one fort. The cache key hashes
   * the camera world+projection matrices, viewport, label mesh world matrix and
   * the three instance matrices (habitat structure, flag, pole) plus habitat
   * slot state. A static camera without capture pulse is a pure hit: the SAME
   * array instance is returned with zero allocations and zero projection work.
   */
  _componentAnchorCandidates(state, stateIndex, habitat, camera, viewport, batch) {
    const s = this._anchorScratch;
    const im = s.instanceMatrices;
    habitat.structure.getMatrixAt(state.habitatIndex, im[0]);
    this.flag.getMatrixAt(stateIndex, im[1]);
    this.pole.getMatrixAt(stateIndex, im[2]);
    let h2 = 0x01000193;
    h2 = this._anchorHashMatrix(h2, im[0]);
    h2 = this._anchorHashMatrix(h2, im[1]);
    h2 = this._anchorHashMatrix(h2, im[2]);
    h2 = this._anchorMix(h2, state.variantIndex);
    h2 = this._anchorMix(h2, state.habitatIndex);
    let h1 = 0x811c9dc5;
    h1 = this._anchorHashMatrix(h1, camera.matrixWorld);
    h1 = this._anchorHashMatrix(h1, camera.projectionMatrix);
    h1 = this._anchorMix(h1, viewport.width);
    h1 = this._anchorMix(h1, viewport.height);
    h1 = this._anchorHashMatrix(h1, batch.mesh.matrixWorld);
    const cached = this._anchorCandidateCache.get(state.id);
    if (cached && cached.h1 === h1 && cached.h2 === h2) {
      this._anchorStats.hits += 1;
      return cached.candidates;
    }
    this._anchorStats.misses += 1;
    const started = performance.now();
    const candidates = this._computeAnchorCandidates(state, stateIndex, habitat, camera, viewport, batch, im, h1, h2);
    this._anchorStats.lastComputeMs = performance.now() - started;
    this._anchorStats.maxComputeMs = Math.max(this._anchorStats.maxComputeMs, this._anchorStats.lastComputeMs);
    this._anchorStats.lastCandidates = candidates.length;
    this._anchorStats.maxCandidates = Math.max(this._anchorStats.maxCandidates, candidates.length);
    return candidates;
  }

  /** Attach cached precise candidates to this sync's label entries. */
  _syncAnchorCandidates() {
    const work = this._anchorWork;
    const camera = this.cameraProvider?.();
    const batch = this.labelBatch;
    const supplied = this.viewportProvider?.() || this.viewport;
    const width = Array.isArray(supplied) ? supplied[0] : supplied?.width;
    const height = Array.isArray(supplied) ? supplied[1] : supplied?.height;
    if (!camera || !batch || !(width > 0) || !(height > 0) || work.count === 0) { work.count = 0; return; }
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix?.();
    batch.mesh.updateWorldMatrix(true, false);
    const viewport = this._anchorViewport;
    viewport.width = width;
    viewport.height = height;
    for (let i = 0; i < work.count; i += 1) {
      work.entries[i].anchorCandidates = this._componentAnchorCandidates(work.states[i], work.indices[i], work.habitats[i], camera, viewport, batch);
    }
    work.count = 0;
  }

  /** Drop all cached anchor candidates (proof workload measurement + dispose). */
  clearAnchorCache() {
    this._anchorCandidateCache.clear();
    if (this.labelBatch) this.labelBatch._screenCache = null;
  }

  /** Cache effectiveness counters for proof/tooling (not per-frame hot path). */
  anchorStats() {
    return { ...this._anchorStats, cachedStates: this._anchorCandidateCache.size, enabled: this.preciseAnchors };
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
      // Selection feedback is color-only. The ring matrix never moves, so a
      // road crossing cannot crawl or shimmer as the feedback animates.
      const pulse = this.reducedMotion ? 1 : 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(elapsed * 5 + i));
      const tint = this.selectionTint.set(ids[i].color).multiplyScalar(pulse);
      this.matrix(this.selection, i, state.position.x, SELECTION_Y, state.position.z, 1, 1, 1, 0, tint);
    }
    this.selection.instanceMatrix.needsUpdate = true;
    if (this.selection.instanceColor) this.selection.instanceColor.needsUpdate = true;
  }

  /** World-Y center of the 3D hit sphere for `towerId` (matches hitTest). */
  hitCenterY(towerId) {
    const state = this.states.find((item) => item.id === towerId);
    if (!state) return null;
    const habitat = this.habitats[state.variantIndex];
    if (!habitat) return null;
    return PLATFORM_Y + habitat.topY * 0.5;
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
    const prevBaseReceiveShadow = this.base.receiveShadow;
    this.base.castShadow = preset.shadows;
    this.base.receiveShadow = preset.shadows;
    if (this.base.receiveShadow !== prevBaseReceiveShadow) {
      this.materials.cream.needsUpdate = true;
    }
    // Targeted policy: flag/selection never add shadow-pass draws. The opaque
    // flag keeps depth occlusion; only the transparent selection skips depth
    // writes. Habitat/base shadows and the contact annulus stay unchanged.
    this.flag.castShadow = false;
    this.flag.receiveShadow = false;
    this.flag.material.depthWrite = true;
    this.selection.castShadow = false;
    this.selection.receiveShadow = false;
    this.selection.material.depthWrite = false;
    // Habitat structures cast/receive shadows except on the low tier (shadow-pass
    // draw budget); accents never cast (owner-kit detail, budget-safe). Habitats
    // are gameplay identity, so they stay visible on every tier; empty variants
    // stay hidden (no draw call).
    const habitatShadows = preset.shadows && preset.tier !== 'low';
    let habitatShadowChanged = false;
    for (const habitat of this.habitats) {
      if (habitat.structure.receiveShadow !== habitatShadows) habitatShadowChanged = true;
      habitat.structure.castShadow = habitatShadows;
      habitat.structure.receiveShadow = habitatShadows;
      habitat.kit2.castShadow = habitat.kit3.castShadow = habitatShadows;
      habitat.kit2.receiveShadow = habitat.kit3.receiveShadow = habitatShadows;
      habitat.structure.visible = habitat.structure.count > 0;
      habitat.accent.visible = habitat.accent.count > 0;
    }
    if (habitatShadowChanged) {
      this.materials.habitatStructure.needsUpdate = true;
    }
    const showGlow = preset.tier === 'high';
    if (showGlow && !this.glow) {
      this.materials.glow = makeGlowMaterial();
      this.glow = this.instance(
        new THREE.RingGeometry(1.0, 1.75, 40, 1).rotateX(-Math.PI / 2),
        this.materials.glow,
        this.maxForts,
        false,
        true,
      );
      this.glow.renderOrder = 2;
      this.glow.count = this.states.length;
    }
    if (this.glow) this.glow.visible = showGlow;
    // Ink outlines (inverted hull): forts from the medium tier up.
    const showOutlines = preset.outlines !== 'none';
    if (showOutlines) {
      if (!this.materials.outline) {
        this.materials.outline = createOutlineMaterial({ thickness: 0.026 });
      }
      if (!this.baseOutline) {
        this.baseOutline = createOutlineHull(this.base, this.materials.outline);
        this.group.add(this.baseOutline);
      }
      this.baseOutline.visible = true;
      for (const habitat of this.habitats) {
        if (!habitat.hull) {
          habitat.hull = createOutlineHull(habitat.structure, this.materials.outline);
          habitat.hull.geometry = mergeOutlineGeometry([habitat.structure.geometry, habitat.accent.geometry]);
          this.group.add(habitat.hull);
        }
        habitat.hull.visible = true;
        // Upgrade kits share the ink line so they read as part of the hut;
        // the hull draws nothing while its kit is hidden.
        if (!habitat.kitHulls) {
          habitat.kitHulls = [habitat.kit2, habitat.kit3].map((kit) => createOutlineHull(kit, this.materials.outline));
          for (const hull of habitat.kitHulls) this.group.add(hull);
        }
        for (const hull of habitat.kitHulls) hull.visible = true;
      }
    } else {
      if (this.baseOutline) this.baseOutline.visible = false;
      for (const habitat of this.habitats) {
        if (habitat.hull) habitat.hull.visible = false;
        if (habitat.kitHulls) for (const hull of habitat.kitHulls) hull.visible = false;
      }
    }
  }

  dispose() {
    if (this.labelBatch) {
      this.labelBatch.dispose();
      this.labelBatch = null;
    }
    this._disposeSprites();
    // Explicit release of the CPU-only anchor caches (no GPU resources inside).
    this._anchorHullCache = new WeakMap();
    this._anchorCandidateCache.clear();
    this._anchorWork.count = 0;
    disposeObject(this.group, { disposeTextures: false });
    this.materials.contact.map.dispose();
    this.group.removeFromParent();
  }
}
