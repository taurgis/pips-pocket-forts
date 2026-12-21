import * as THREE from 'three';
import { disposeObject } from '../../engine/Entity.js';
import { ownerInfo } from '../palette.js';
import { ANIMAL_VARIANTS } from './animal-variants.js';
import { CadetBatch } from './CadetBatch.js';
import {
  CADET_BOB_MAX,
  cadetBands,
  registerCadetBands,
} from './cadet-spatial.js';
import { VARIANT_TO_SPECIES } from './animal-rig-data.js';
import {
  buildSpeciesRig,
  createPartTexture,
  createArticulatedMaterials,
  createArticulatedDepthMaterial,
  createInstanceRowAttribute,
  patchArticulatedMaterial,
} from './animal-rig.js';
import { createOutlineHull, createOutlineMaterial } from '../materials.js';
import { AnimalMotion } from './animal-motion.js';
import { ENVELOPE_DATA } from './animal-envelope-data.js';

/**
 * Articulated marching animal cadets — built ON TOP OF CadetBatch's
 * animation-ready pose API (see the "ANIMATION-READY POSE API" comment in
 * src/render/animals/CadetBatch.js, which explicitly addresses rig agents).
 *
 * Integration contract (coupling rules from CadetBatch, all honored here):
 *   1. Root stays at pose.x/pose.z on the rendered segment; all articulation
 *      happens in local space. The motion envelope is registered via
 *      registerCadetBands(variantId, bands) — by default the vertex-swept
 *      per-species bands from animal-envelope-data.js (see animal-envelope.js),
 *      so clearance stays conservative while legs/tail/ears swing.
 *   2. The whole rig is multiplied by pose.scale (uniform clearance cap).
 *   3. Feet stay at/above pose.groundY: the root is lifted by
 *      pose.footOffsetY * pose.scale (derived by CadetBatch from the registered
 *      bands — REQUIRED because this rig's origin is not at its feet) and bob
 *      is clamped to [0, CADET_BOB_MAX] (AnimalMotion.maxBob).
 *   4. Heading comes from pose.heading (yaw only).
 *   5. Gait phase is driven by pose.distance deltas (deterministic), never
 *      wall-clock; pose.speed feeds the gait-blend speed EMA.
 *
 * How it works:
 *   - sync() calls legacy.computePoses(groups, positions, elapsed) — which
 *     never touches GPU buffers and only READS simulation state — then renders
 *     each pose with its own articulated InstancedMeshes and hides the legacy
 *     group. Clipping behavior is therefore IDENTICAL to CadetBatch by
 *     construction (same poses, same scale caps, same skip rules).
 *   - Each variant renders an articulated rig (2-bone IK legs, tail, head,
 *     ears, wings per species) built by animal-rig.js; per-frame part
 *     transforms from animal-motion.js are applied in the vertex shader
 *     around part pivots via a float DataTexture (texelFetch).
 *   - Draw calls UNCHANGED vs CadetBatch: 2 per active variant (body +
 *     accent), <= 10 total. Owner accent preserved (white-painted accent
 *     geometry tinted per instance via instanceColor). Species matching
 *     preserved (pose.variantIndex from the legacy derivation). Determinism
 *     preserved (no Math.random; hash-keyed per-group motion state).
 *
 * Public API mirrors CadetBatch so BoardScene needs only the constructor swap:
 *   constructor(parent, maxCadets = 160, options = {})
 *   attach(parent), setLevelContext(levelId, towerVariants),
 *   sync(groups, positions, elapsed), reducedMotion (property), dispose().
 * options: { legacyBatch?: CadetBatch (external owner — not disposed here),
 *            envelope?: 'swept' (default, vertex-measured bands) | 'scale',
 *            motionEnvelopeScale?: number (only for envelope:'scale', default 1.5),
 *            onPose?: (pose, root, variant) => void (read-only observation hook) }
 */
/** Outline thickness in rig units (instances are scaled by pose.scale). */
const OUTLINE_THICKNESS = 0.032; // thin soft-toy seam, not a comic-book stroke
/** Contact shadow disc footprint in world units (scaled by pose scale and doorScale). */
const CONTACT_SHADOW_WIDTH = 0.78;
const CONTACT_SHADOW_LENGTH = 0.92;
const CONTACT_SHADOW_Y_OFFSET = 0.004;

/** Render tier → animal tessellation tier (QualityManager downshifts on slow devices). */
const ANIMAL_GEOMETRY_TIER = { low: 'low', medium: 'medium', high: 'high' };
function animalGeometryTier(renderTier) {
  return ANIMAL_GEOMETRY_TIER[renderTier] || 'low';
}

function createContactShadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uInk: { value: new THREE.Color('#173f45') } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uInk;
      varying vec2 vUv;
      void main() {
        float d = length( vUv - 0.5 ) * 2.0;
        float a = ( 1.0 - smoothstep( 0.25, 1.0, d ) ) * 0.34;
        gl_FragColor = vec4( uInk, a );
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export class ArticulatedCadetBatch {
  constructor(parent, maxCadets = 160, options = {}) {
    this.maxCadets = maxCadets;
    this.group = new THREE.Group();
    this.group.name = 'Articulated marching animal cadets';
    parent.add(this.group);

    // Legacy pose source (clipping + variant derivation + simulation reads).
    // The optional pool remains caller-owned and is shared with the legacy
    // pose pipeline; an external legacy batch keeps its own existing pool.
    this.legacy = options.legacyBatch
      || new CadetBatch(parent, maxCadets, options.renderList || null, { headless: true });
    this.ownsLegacy = !options.legacyBatch;
    this.renderList = this.legacy.renderList;
    this.legacy.group.visible = false; // we render our own meshes

    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.reducedMotion = false;
    this.prevElapsed = null;
    // Optional observation hook called per pose AFTER the root + part buffers
    // are written: onPose(pose, root, variant) with root = this._root (reused)
    // and variant.scratch holding this pose's part transforms. Read-only
    // observability for the animation lab and tests; no simulation effect.
    this.onPose = options.onPose || null;

    this.motion = new AnimalMotion(maxCadets);
    this.motion.maxBob = CADET_BOB_MAX;
    this._root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, doorScale: 1, doorZ: 0 };
    this._rowAttr = createInstanceRowAttribute(maxCadets);

    // Soft instanced radial contact shadow disc (rendered on every tier, including
    // custom-shader roads that do not sample Three.js shadow maps).
    const shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowMaterial = createContactShadowMaterial();
    this.shadow = new THREE.InstancedMesh(shadowGeometry, this.shadowMaterial, maxCadets);
    this.shadow.name = 'Cadet contact shadows';
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadow.frustumCulled = false;
    this.shadow.castShadow = false;
    this.shadow.receiveShadow = false;
    this.shadow.count = 0;
    this.shadow.visible = false;
    this.shadow.renderOrder = 2;
    this.group.add(this.shadow);

    // Envelope registration (coupling rule 1). Default 'swept': per-species
    // height bands MEASURED by vertex-sweeping the real motion engine through
    // every gait blend speed, idle events, land/stop transitions and reduced
    // motion (src/render/animals/animal-envelope.js; static generated data in
    // animal-envelope-data.js). This replaces the old blind 1.5x rest-pose
    // scale, which was both too wide horizontally (readability loss on short
    // links) and too shallow vertically (rotating feet dip below the rest
    // pose, so the derived footOffsetY lift under-covered them).
    // options.envelope = 'scale' keeps the old behavior for A/B measurement
    // (options.motionEnvelopeScale, default 1.5).
    // Geometry LOD tier (tessellation only; identical silhouette/envelope).
    this.geometryTier = animalGeometryTier(options.tier || 'medium');
    const envelopeMode = options.envelope || 'swept';
    this.variants = ANIMAL_VARIANTS.map((variant) => {
      const species = VARIANT_TO_SPECIES[variant.id];
      const rig = buildSpeciesRig(species, variant.colors, this.geometryTier);
      const partTex = createPartTexture(maxCadets, rig.partCount);
      const materials = createArticulatedMaterials(partTex);
      const depthMaterial = createArticulatedDepthMaterial(partTex);
      const body = this.make(rig.body, materials.body, maxCadets, false);
      body.customDepthMaterial = depthMaterial;
      const accent = this.make(rig.accent, materials.accent, maxCadets, true);
      // Ink outline (high tier): inverted hull sharing the body's instance matrices,
      // with the same per-instance part-transform shader patch applied.
      const outlineMaterial = createOutlineMaterial({
        thickness: OUTLINE_THICKNESS,
        patch: (m) => patchArticulatedMaterial(m, partTex, { programTag: 'articulated-outline-v1' }),
      });
      const hull = createOutlineHull(body, outlineMaterial);
      this.group.add(hull);

      if (envelopeMode === 'swept') {
        const data = ENVELOPE_DATA[species];
        if (!data) {
          throw new Error(`ArticulatedCadetBatch: no swept envelope for species "${species}" — regenerate with tools/animation-envelope-sweep.mjs`);
        }
        registerCadetBands(variant.id, data.bands);
      } else {
        const envelope = options.motionEnvelopeScale || 1.5;
        const envBody = rig.body.clone();
        const envAccent = rig.accent.clone();
        envBody.scale(envelope, 1, envelope);
        envAccent.scale(envelope, 1, envelope);
        registerCadetBands(variant.id, cadetBands([envBody, envAccent]));
        envBody.dispose();
        envAccent.dispose();
      }

      return {
        id: variant.id,
        animal: variant.animal,
        species,
        rig,
        partTex,
        materials,
        depthMaterial,
        body,
        accent,
        hull,
        outlineMaterial,
        scratch: new Float32Array(rig.partCount * 9),
      };
    });
    // Pick up the freshly registered bands immediately.
    this.legacy.rebuildDerived();
  }

  /**
   * Apply a quality preset: animal tessellation tier, ink outlines, and shadow casting.
   *
   * Each render tier maps to its matching animal geometry tier; QualityManager's
   * adaptive downshifting drops slow devices to `low` when frame times rise.
   * @param {{tier: string, outlines?: string, shadows?: boolean}} preset quality preset (QUALITY_PRESETS entry)
   */
  setQuality(preset) {
    const outlines = preset?.outlines === 'all';
    const castShadow = Boolean(preset?.shadows && preset?.tier === 'high');
    const tier = animalGeometryTier(preset?.tier);
    if (tier !== this.geometryTier) {
      this.geometryTier = tier;
      for (const variant of this.variants) {
        const rig = buildSpeciesRig(variant.species, ANIMAL_VARIANTS.find((a) => a.id === variant.id).colors, tier);
        for (const [mesh, geometry] of [[variant.body, rig.body], [variant.accent, rig.accent]]) {
          geometry.setAttribute('aInstanceRow', this._rowAttr);
          const old = mesh.geometry;
          mesh.geometry = geometry;
          old.dispose();
        }
        // The outline hull draws the body geometry: keep it in sync.
        if (variant.hull) variant.hull.geometry = variant.body.geometry;
        variant.rig = rig;
      }
    }
    for (const variant of this.variants) {
      variant.body.castShadow = castShadow;
      variant.accent.castShadow = false;
      if (variant.hull) variant.hull.visible = outlines;
    }
  }

  make(geometry, material, count, colors) {
    geometry.setAttribute('aInstanceRow', this._rowAttr);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    if (colors) for (let i = 0; i < count; i++) mesh.setColorAt(i, this.color.set('#ffffff'));
    this.group.add(mesh);
    return mesh;
  }

  attach(parent) {
    parent.add(this.group);
    this.legacy.attach(parent);
    this.legacy.group.visible = false;
  }

  /** Delegates to the legacy batch (same derivation context) + resets motion. */
  setLevelContext(levelId = 0, towerVariants = null) {
    this.legacy.setLevelContext(levelId, towerVariants);
    this.motion.reset();
    this.prevElapsed = null;
  }

  /** Delegates to the legacy batch, which owns pose computation. */
  setRoadCurves(roadCurves) {
    this.legacy.setRoadCurves(roadCurves);
  }

  sync(groups, positions, elapsed, view = null) {
    let dt = 0;
    if (this.prevElapsed !== null) dt = elapsed - this.prevElapsed;
    this.prevElapsed = elapsed;
    this.motion.reducedMotion = this.reducedMotion;
    this.legacy.reducedMotion = this.reducedMotion;
    this.motion.beginFrame(dt);
    // Bound per-group motion state memory (removed groups) — cheap, periodic.
    this._frame = (this._frame || 0) + 1;
    if (this._frame % 30 === 0) this.motion.pruneStale(5);

    // Clipping-safe poses; never touches GPU buffers, only reads simulation.
    this.legacy.computePoses(groups, positions, elapsed, view);

    for (let k = 0; k < this.legacy.poseCount; k++) {
      const pose = this.legacy.poses[k];
      const variant = this.variants[pose.variantIndex];
      const group = pose.group;
      // The string key only seeds deterministic per-instance offsets in
      // AnimalMotion; state identity is pose.group (object identity, WeakMap),
      // so convoy groups sharing from/to/owner/variant never share phase,
      // speed or state-machine state (vibration fix, see animal-motion.js).
      // The variant stays in the key so species overrides get distinct offsets.
      const key = `${group.from}→${group.to}#${pose.owner}#${pose.variantId}`;
      this.motion.update(key, variant.species, pose, this._root, variant.scratch);

      this.dummy.position.set(this._root.x, this._root.y, this._root.z);
      this.dummy.rotation.set(0, this._root.yaw, 0);
      this.dummy.scale.setScalar(this._root.scale);
      this.dummy.updateMatrix();
      variant.body.setMatrixAt(pose.slot, this.dummy.matrix);
      variant.accent.setMatrixAt(pose.slot, this.dummy.matrix);
      const shadowScale = this._root.scale * (this._root.doorScale ?? 1);
      this.dummy.position.set(this._root.x, pose.groundY + CONTACT_SHADOW_Y_OFFSET, this._root.z);
      this.dummy.rotation.set(0, this._root.yaw, 0);
      this.dummy.scale.set(
        CONTACT_SHADOW_WIDTH * shadowScale,
        1,
        CONTACT_SHADOW_LENGTH * shadowScale,
      );
      this.dummy.updateMatrix();
      this.shadow.setMatrixAt(k, this.dummy.matrix);
      this.packParts(variant, pose.slot);
      variant.accent.setColorAt(pose.slot, this.color.set(ownerInfo(pose.owner).color));
      if (this.onPose) this.onPose(pose, this._root, variant);
    }

    const shadowCount = this.legacy.poseCount;
    this.shadow.count = shadowCount;
    this.shadow.visible = shadowCount > 0;
    if (shadowCount > 0) this.shadow.instanceMatrix.needsUpdate = true;

    for (let vi = 0; vi < this.variants.length; vi++) {
      const variant = this.variants[vi];
      const count = this.legacy.variants[vi].count;
      const active = count > 0;
      variant.body.count = variant.accent.count = count;
      variant.body.visible = variant.accent.visible = active;
      if (!active) continue;
      for (const mesh of [variant.body, variant.accent]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      const tex = variant.partTex;
      // FULL upload every frame — do NOT use texture.updateRanges here.
      // three r187's DataTexture update-range path collapses a multi-row range
      // into ONE texSubImage2D row (width = pixelCount, height = 1), so any
      // range spanning more rows than the texture is wide is rejected by GL
      // (INVALID_OPERATION) and the texture keeps its previous all-zero content.
      // All-zero part data means gPartScale = (0,0,0) in the vertex shader,
      // which collapses every vertex onto its pivot: zero visible pixels while
      // renderer.info still counts the triangles and console stays clean.
      // Measured in tools/animation-lab.html (mode=diag): count=1 uploads fine,
      // count>=2 -> glError 1282 + 0 pixels. Full upload = 1 texSubImage2D per
      // active variant per frame (~92KB at maxCadets=160, width<=36).
      tex.texture.needsUpdate = true;
    }
  }

  /** Pack outParts (P*9 floats) into the texture row for one instance slot. */
  packParts(variant, slot) {
    const { data, width } = variant.partTex;
    const src = variant.scratch;
    const P = variant.rig.partCount;
    const rowBase = slot * width * 4;
    for (let p = 0; p < P; p++) {
      const s = p * 9;
      const t = rowBase + p * 3 * 4;
      data[t] = src[s]; data[t + 1] = src[s + 1]; data[t + 2] = src[s + 2]; data[t + 3] = src[s + 3];
      data[t + 4] = src[s + 4]; data[t + 5] = src[s + 5]; data[t + 6] = src[s + 6]; data[t + 7] = src[s + 7];
      data[t + 8] = src[s + 8]; data[t + 9] = this._root.doorScale ?? 1; data[t + 10] = this._root.doorZ ?? 0; data[t + 11] = 0;
    }
  }

  dispose() {
    const { materials: disposedMaterials } = disposeObject(this.group, { disposeTextures: false });
    const extraMaterials = new Set();
    const textures = new Set();
    for (const variant of this.variants) {
      if (variant.partTex?.texture) textures.add(variant.partTex.texture);
      for (const material of [
        variant.materials?.body,
        variant.materials?.accent,
        variant.depthMaterial,
        variant.outlineMaterial,
      ]) {
        if (material && !disposedMaterials.has(material)) extraMaterials.add(material);
      }
    }
    if (this.shadowMaterial && !disposedMaterials.has(this.shadowMaterial)) {
      extraMaterials.add(this.shadowMaterial);
    }
    extraMaterials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    this.group.removeFromParent();
    this.motion.reset();
    if (this.ownsLegacy) this.legacy.dispose();
    else this.legacy.group.visible = true;
  }
}
