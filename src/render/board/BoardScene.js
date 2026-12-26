import * as THREE from 'three';
import { BelowLayer } from './below-layer.js';
import { createCloudRing, createSmoke } from './clouds.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeObject } from '../../engine/Entity.js';
import { seededRandom } from '../canvas-textures.js';
import { ownerInfo } from '../palette.js';
import {
  biomeForLevel, weatherForBiome, createWeatherState, sampleWeather,
} from '../biomes/biome-variants.js';
import { createTerrain, tierRank, coloredMesh } from '../biomes/biome-geometry.js';
import {
  styleFor, generateIsland, roadPolyline, scatterIsland, scatterAccents, spreadOrder,
  PLAY_Y, TREE_CLEAR,
} from '../biomes/island-shape.js';
import { buildIslandShell, buildAccentMesh } from '../biomes/island-mesh.js';
import { planRiver, bridgeForCrossing } from '../biomes/river.js';
import { buildWaterSystem } from '../biomes/water-mesh.js';
import { createFeatureSystem, getFeatureMinTier } from '../biomes/biome-features.js';
import { variantIndexFor } from '../animals/animal-variants.js';
import { FortBatch } from './FortBatch.js';
import { PathBatch } from './PathBatch.js';
import { CadetBatch } from '../animals/CadetBatch.js';
import { ArticulatedCadetBatch } from '../animals/ArticulatedCadetBatch.js';
import { Effects } from './Effects.js';
import { BalloonFlightBatch } from '../animals/BalloonFlightBatch.js';
import { ParticleBudget } from '../QualityManager.js';
import { FORT_TOP_Y, LABEL_ANCHOR_Y, LABEL_HALF_W, LABEL_VIEW_H } from './LabelBatch.js';
import {
  linkCurveParams,
  lookupRoadCurve,
  pointCurvedLinkDistance,
  evalLinkCurve,
} from '../animals/cadet-spatial.js';
import { buildRoadNetwork } from './road-curves.js';
import { applyRiverBridges } from './road-grade.js';
import { hillPalette, tunnelSites } from './tunnel-hill.js';
import { BalloonFortBatch } from './BalloonFort.js';
import { createCheer, cheerOrder } from './cheer.js';
import {
  createTreeFoliageTexture,
  disposeTextureCache,
  setTextureQuality,
} from '../textures.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Island-shape input: the drawn road polyline as ~17 {x, z} points (the baked
 * curve has ~65 samples; the island's corridor/clearance work scales with the
 * point count, so keep it as cheap as the analytic 16-segment polyline).
 */
export function bakedRoadPoints(road, segments = 16) {
  const pts = [];
  for (let k = 0; k <= segments; k++) {
    const i = Math.round((k / segments) * road.n);
    pts.push({ x: road.px[i], z: road.pz[i] });
  }
  return pts;
}

// Bounded camera rig: orbit yaw/pitch, ground pan and zoom around the fitted view.
const LOOK_Y = 0.35;
const MIN_PITCH = 0.42; // ~24°: keeps every orthographic ray pointing at the ground plane.
const MAX_PITCH = 1.32; // ~76°: near top-down without gimbal flip.
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 3;
const PAN_MARGIN = 3.5;
const RESET_TWEEN_SECONDS = 0.32;

import {
  LANDSCAPE_WIDTH, LANDSCAPE_DEPTH, PORTRAIT_WIDTH, PORTRAIT_DEPTH, MIN_HUT_DISTANCE, PORTRAIT_ASPECT, computeBoardLayout,
} from './board-layout.js';
export { LANDSCAPE_WIDTH, LANDSCAPE_DEPTH, PORTRAIT_WIDTH, PORTRAIT_DEPTH, MIN_HUT_DISTANCE };

// --- Portrait game framing ---------------------------------------------------
// Phones in portrait get a dedicated fit: the default pose looks straight down
// the island's long axis from a higher elevation, and the fit targets the safe
// area between the HUD chrome instead of the full viewport. Desktop, landscape
// and menu framing keep the legacy path byte-identical.
const PORTRAIT_PITCH = 0.95; // ~54° elevation: tall projection, still readable 3D
const PORTRAIT_PAD = 1.06; // breathing room around the fitted content
const PHONE_WIDTH = 700; // the stylesheet's phone breakpoint
const LOW_SCREEN_HEIGHT = 520; // a phone on its side: fit between the bars, look down more steeply
const GAME_CAMERA_POS = Object.freeze({ x: 8, y: 18, z: 20 });
const MENU_CAMERA_POS = Object.freeze({ x: 11, y: 15, z: 19 });
// Content contract for the portrait fit (conservative maxima, verified in-browser):
// - the procedural island (render/biomes/island-shape.js + island-mesh.js) reports its own
//   bounds and bottom; these are only the fallback box used before an island exists.
const ISLAND_EDGE = 1.125;
const ISLAND_BOTTOM_Y = -1.42;
// - Fort/label fit extents are LabelBatch's exported contract constants
//   (FORT_TOP_Y, LABEL_ANCHOR_Y, LABEL_HALF_W, LABEL_VIEW_H — imported above;
//   see docs/research/label-camera-integration.md §2). labelFitExtents()
//   overrides them with the live atlas layout after the first sync.

// --- Biome decoration vocabulary (docs/research/biome-variants.md) ----------
// Each biome pins a tree style, ground cover, prop, silhouette, clouds and
// weather. Everything below is built once per level load; per-frame updates
// only write matrices/rotations into these cached objects — no per-frame
// geometry/material creation and no allocations in the weather update.

// Trunk colors per biome. Meadow keeps the legacy brown exactly.
const TRUNK_COLORS = {
  meadow: '#9a6a47', sunrise: '#9a6a47', rain: '#7a6a5a', winter: '#8a6a4f',
  night: '#5a7089', neon: '#4a5f96', boss: '#6f4a38', candy: '#f6cfa8',
  forest: '#5a4632', desert: '#4a7c59', coast: '#b08954', crystal: '#7d6fa8',
};

// Crown/tip colors per biome. Meadow keeps the legacy greens exactly.
const CROWN_COLORS = {
  meadow: ['#3fa67b', '#55b988', '#78c70a'],
  sunrise: ['#7fbf7f', '#a5d6a7', '#c8e6b0'],
  rain: ['#4f8f7a', '#7fb8a4', '#9ccab8'],
  winter: ['#3f6f5f', '#5f8f7f', '#ffffff'],
  night: ['#4f7292', '#6f8fb0', '#8fa8c8'],
  neon: ['#19e6d2', '#ff4fd8', '#f6c94c'],
  boss: ['#8a5f48', '#6f4a38', '#a87a58'],
  candy: ['#ffd9ec', '#d7c5ff', '#b8f3ef'],
  forest: ['#2f5d3a', '#3f7a4a', '#5f9f5f'],
  desert: ['#4a7c59', '#5f9f6f', '#7fbf8f'],
  coast: ['#3f9f6f', '#5fbf8f', '#7fdf9f'],
  crystal: ['#d7c5ff', '#8fd8ff', '#c8b8f0'],
};

/**
 * Per-tree-style geometry. Trunk and crown stay separate geometries so the two
 * legacy InstancedMeshes (trunks + crowns) keep working. trunkY/crownY are
 * center-height factors (multiplied by instance scale, +0.15 ground offset);
 * the lollipop defaults match the legacy values so meadow looks as before.
 * Silhouettes are deliberately distinct: round cone (lollipop), stacked tiers
 * (pine), tall crossbar pole + tip (antenna), leafless branches (bare),
 * ringed sphere (swirl).
 */
function treeStyleGeometry(kind) {
  switch (kind) {
    case 'pine': {
      const trunk = new THREE.CylinderGeometry(0.08, 0.12, 0.5, 6);
      const tiers = [
        new THREE.ConeGeometry(0.5, 0.7, 7).translate(0, 0.35, 0),
        new THREE.ConeGeometry(0.38, 0.6, 7).translate(0, 0.72, 0),
        new THREE.ConeGeometry(0.24, 0.45, 7).translate(0, 1.05, 0),
      ];
      const crown = mergeGeometries(tiers, false);
      tiers.forEach((tier) => tier.dispose());
      crown.translate(0, -0.66, 0); // center the merged crown on its origin
      return { trunk, crown, trunkY: 0.43, crownY: 1.2, crownBasic: false };
    }
    case 'antenna': {
      const parts = [
        new THREE.CylinderGeometry(0.045, 0.06, 1.5, 6),
        new THREE.BoxGeometry(0.5, 0.035, 0.035).translate(0, 0.45, 0),
        new THREE.BoxGeometry(0.32, 0.035, 0.035).translate(0, 0.62, 0),
      ];
      const trunk = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      const crown = new THREE.OctahedronGeometry(0.15, 0);
      return { trunk, crown, trunkY: 0.85, crownY: 1.72, crownBasic: true };
    }
    case 'bare': {
      const trunk = new THREE.CylinderGeometry(0.07, 0.11, 0.62, 6);
      const branch = (rx, rz, x, y, z) => new THREE.CylinderGeometry(0.025, 0.04, 0.55, 4)
        .rotateX(rx).rotateZ(rz).translate(x, y, z);
      const branches = [
        branch(0, 0.7, 0.14, 0.2, 0),
        branch(0, -0.8, -0.15, 0.24, 0),
        branch(0.7, 0, 0, 0.22, 0.13),
        branch(-0.5, 0.3, 0.05, 0.3, -0.1),
      ];
      const crown = mergeGeometries(branches, false);
      branches.forEach((part) => part.dispose());
      return { trunk, crown, trunkY: 0.5, crownY: 1.05, crownBasic: false };
    }
    case 'swirl': {
      const trunk = new THREE.CylinderGeometry(0.09, 0.12, 0.55, 6);
      const parts = [
        new THREE.SphereGeometry(0.34, 8, 6).scale(1, 1.15, 1).translate(0, 0.1, 0),
        new THREE.TorusGeometry(0.3, 0.07, 6, 14).rotateX(Math.PI / 2).translate(0, -0.12, 0),
        new THREE.TorusGeometry(0.2, 0.06, 6, 12).rotateX(Math.PI / 2).translate(0, 0.3, 0),
      ];
      const crown = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      return { trunk, crown, trunkY: 0.46, crownY: 1.05, crownBasic: false };
    }
    case 'emergent': {
      // Forest emergent tree: tall trunk with two stacked canopy blobs.
      const trunk = new THREE.CylinderGeometry(0.1, 0.16, 1.5, 6);
      const parts = [
        new THREE.SphereGeometry(0.55, 7, 5).scale(1.2, 0.7, 1.2).translate(0, 1.35, 0),
        new THREE.SphereGeometry(0.38, 7, 5).scale(1.15, 0.75, 1.15).translate(0.12, 1.85, 0.05),
      ];
      const crown = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      crown.translate(0, -1.5, 0); // center on origin
      return { trunk, crown, trunkY: 0.9, crownY: 2.35, crownBasic: false };
    }
    case 'cactus': {
      // Desert saguaro: ribbed trunk with two raised arms (merged into the crown).
      const trunk = new THREE.CylinderGeometry(0.14, 0.17, 1.1, 7);
      const parts = [
        new THREE.CylinderGeometry(0.09, 0.1, 0.5, 6).translate(0.32, 0.75, 0),
        new THREE.CylinderGeometry(0.07, 0.08, 0.3, 6).rotateZ(Math.PI / 2).translate(0.2, 0.55, 0),
        new THREE.CylinderGeometry(0.08, 0.09, 0.42, 6).translate(-0.28, 0.95, 0),
        new THREE.CylinderGeometry(0.06, 0.07, 0.26, 6).rotateZ(Math.PI / 2).translate(-0.17, 0.78, 0),
      ];
      const crown = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      return { trunk, crown, trunkY: 0.7, crownY: 1.15, crownBasic: false };
    }
    case 'palm': {
      // Coast palm: curved leaning trunk with a frond fan crown.
      const trunk = new THREE.CylinderGeometry(0.07, 0.11, 1.3, 6).rotateZ(0.18);
      const parts = [];
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        parts.push(new THREE.ConeGeometry(0.09, 0.75, 4)
          .rotateZ(Math.PI / 2.6)
          .rotateY(angle)
          .translate(Math.sin(angle) * 0.28, 0.12, Math.cos(angle) * 0.28));
      }
      parts.push(new THREE.SphereGeometry(0.12, 6, 5).translate(0, 0.02, 0)); // coconut cluster
      const crown = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      return { trunk, crown, trunkY: 0.8, crownY: 1.62, crownBasic: false };
    }
    case 'crystal': {
      // Echo Geode "tree": blunt hexagonal crystal spire with a small side shard.
      const trunk = new THREE.CylinderGeometry(0.1, 0.16, 0.5, 6);
      const parts = [
        new THREE.CylinderGeometry(0.14, 0.2, 0.9, 6).translate(0, 0.45, 0),
        new THREE.ConeGeometry(0.14, 0.22, 6).translate(0, 1.0, 0),
        new THREE.CylinderGeometry(0.08, 0.11, 0.5, 6).rotateZ(0.4).translate(0.2, 0.3, 0.05),
        new THREE.ConeGeometry(0.08, 0.14, 6).rotateZ(0.4).translate(0.3, 0.6, 0.05),
      ];
      const crown = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      return { trunk, crown, trunkY: 0.4, crownY: 0.95, crownBasic: false };
    }
    case 'lollipop':
    default:
      // Legacy meadow tree: single cone crown on a short trunk.
      return {
        trunk: new THREE.CylinderGeometry(0.09, 0.13, 0.58, 6),
        crown: new THREE.ConeGeometry(0.46, 0.95, 8),
        trunkY: 0.48,
        crownY: 1.05,
        crownBasic: false,
      };
  }
}

// One InstancedMesh per level renders the biome's weather. Unit geometries are
// scaled per particle by sampleWeather's output (x, y, z, scale stride 4);
// scaleMul stretches the unit shape per kind (rain = thin falling streaks).
// All materials are matte MeshBasicMaterial with NormalBlending — never
// additive glow — and colors come from per-instance instanceColor.
const WEATHER_STYLES = {
  motes: { geometry: () => new THREE.SphereGeometry(1, 6, 4), opacity: 0.46, scaleMul: [1, 1, 1] },
  rain: { geometry: () => new THREE.CylinderGeometry(1, 1, 1, 5), opacity: 0.5, scaleMul: [0.4, 8, 0.4] },
  snow: { geometry: () => new THREE.SphereGeometry(1, 6, 4), opacity: 0.9, scaleMul: [1, 1, 1] },
  stars: { geometry: () => new THREE.OctahedronGeometry(1, 0), opacity: 0.95, scaleMul: [1, 1, 1] },
  embers: { geometry: () => new THREE.TetrahedronGeometry(1, 0), opacity: 0.9, scaleMul: [1, 1, 1] },
  sparkles: { geometry: () => new THREE.OctahedronGeometry(1, 0), opacity: 0.85, scaleMul: [1, 1, 1] },
  spores: { geometry: () => new THREE.SphereGeometry(1, 5, 4), opacity: 0.55, scaleMul: [1, 1, 1] },
  // Dust storms blow along +x: stretch the unit shape into horizontal streaks.
  dust: { geometry: () => new THREE.BoxGeometry(1, 1, 1), opacity: 0.38, scaleMul: [6, 0.5, 0.5] },
  data: { geometry: () => new THREE.OctahedronGeometry(1, 0), opacity: 0.9, scaleMul: [1, 1.6, 1] },
  spray: { geometry: () => new THREE.SphereGeometry(1, 5, 4), opacity: 0.5, scaleMul: [1, 1.4, 1] },
  shimmer: { geometry: () => new THREE.OctahedronGeometry(1, 0), opacity: 0.85, scaleMul: [1, 1, 1] },
  none: { geometry: () => new THREE.SphereGeometry(1, 4, 3), opacity: 0, scaleMul: [1, 1, 1] },
};

/** Diagonal red/white candy-cane stripes. Returns null without a DOM (Node tests). */
function candyStripeTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff6ec';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#ff6f61';
  ctx.lineWidth = 18;
  for (let i = -128; i < 256; i += 36) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * disposeObject() plus explicit InstancedMesh.dispose() so instanceMatrix /
 * instanceColor GPU buffers are released on level changes (the renderer
 * frees them from the mesh's 'dispose' event, not from geometry.dispose()).
 */
function disposeEnvironment(root) {
  root.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
  });
  disposeObject(root);
}

function angleDelta(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function pointSegmentDistance(px, pz, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / length));
  return Math.hypot(px - (a.x + t * dx), pz - (a.z + t * dz));
}

/**
 * Cadet batch factory: the articulated rig (animal-rig.js/animal-motion.js, GPU
 * part animation via DataTexture/texelFetch) is the live default. Set
 * BoardScene.articulatedCadets = false — or a constructor failure — falls back
 * to the legacy CadetBatch, so a target browser without working vertex-texture
 * fetch still renders marching cadets. The fallback is a real code path, not a
 * claim: it is exercised by tests/biome-integration.test.js.
 */
function createCadetBatch(parent, tier) {
  if (BoardScene.articulatedCadets !== false) {
    try {
      return new ArticulatedCadetBatch(parent, 160, { tier });
    } catch (error) {
      console.warn('Articulated cadets unavailable; using legacy CadetBatch fallback', error);
    }
  }
  return new CadetBatch(parent);
}

/** Data-driven 3D board: simulation state in, instanced views out. */
export class BoardScene {
  // Live cadet renderer switch (see createCadetBatch). Additive public API.
  static articulatedCadets = true;

  constructor(engine, preset, particleBudget = null) {
    this.engine = engine;
    this.preset = preset;
    // Caller-owned shared particle budget (performance-postfx §7). The caller may
    // pass one as the third argument; otherwise one is created for the initial
    // preset. It is preserved across level loads and only replaced on a tier
    // change (setQuality) or an explicit setParticleBudget() swap.
    if (particleBudget && particleBudget.tier !== preset.tier) {
      throw new Error(`ParticleBudget tier ${particleBudget.tier} does not match initial preset tier ${preset.tier}`);
    }
    this.particleBudget = particleBudget || new ParticleBudget(preset);
    this.root = new THREE.Group();
    this.root.name = 'Pocket Forts world';
    engine.scene.add(this.root);
    this.below = new BelowLayer(engine);
    this.positions = new Map();
    this.cheering = createCheer((towerId) => this.hop(towerId));
    this.width = 1;
    this.height = 1;
    this.worldWidth = LANDSCAPE_WIDTH;
    this.worldDepth = LANDSCAPE_DEPTH;
    this.mode = 'menu';
    this.reducedMotion = false;
    this.level = null;
    this.biome = null;
    this.weatherState = null;
    this.weatherElapsed = 0;
    this.groundCoverFactor = 1;
    this.cloudSmoke = false;
    this.featureSystems = null;
    this.featureUpdaters = null;
    this.deferredFeatures = null;
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3);
    this.dragPoint = new THREE.Vector3();
    this.dragDirection = new THREE.Vector3();
    this.dragMiddle = new THREE.Vector3();
    this.dragQuaternion = new THREE.Quaternion();
    this.cameraBox = new THREE.Box3();
    this.cameraCorner = new THREE.Vector3();
    this.baseTarget = new THREE.Vector3(0, LOOK_Y, 0);
    this.camTarget = new THREE.Vector3();
    this.camOffset = new THREE.Vector3();
    this.baseView = null;
    this.baseDistance = 1;
    this.baseYaw = 0;
    this.basePitch = MIN_PITCH;
    this.rig = null;
    this.camTween = null;
    this.chromeRefitScheduled = false;
    this.shakeTime = 0;
    this.shakeDuration = 0.16;
    this.shakeStrength = 0;
    this.shakeOffset = new THREE.Vector3();
    this.shockwaveDummy = new THREE.Object3D();
    this.shockwaveColor = new THREE.Color();
    this.shockwaves = Array.from({ length: 4 }, () => ({
      active: false, age: 0, duration: 0.48, x: 0, z: 0, color: new THREE.Color('#fff3a6'),
    }));
    this.shockwaveCursor = 0;
    this.dragTargetPos = new THREE.Vector3();
    this.dragSnapId = null;
    this.setupLights();
    this.setupDrag();
  }

  setupLights() {
    this.hemi = new THREE.HemisphereLight('#fff7df', '#7d70a8', 1.55);
    this.engine.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff0d2', 2.35);
    this.sun.position.set(-7, 14, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.preset.shadowMapSize, this.preset.shadowMapSize);
    this.sun.shadow.camera.left = -16;
    this.sun.shadow.camera.right = 16;
    this.sun.shadow.camera.top = 16;
    this.sun.shadow.camera.bottom = -16;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 40;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.035;
    this.engine.scene.add(this.sun);
    this.fill = new THREE.DirectionalLight('#b9e8ff', 0.45);
    this.fill.position.set(8, 6, -10);
    // Biome emissive accent (neon/boss): always present on medium/high so the
    // scene light count never changes between levels (no shader recompile);
    // intensity 0 unless the biome pins light.emissive. Detached on low tier.
    this.accent = new THREE.DirectionalLight('#ffffff', 0);
    this.accent.position.set(0, -6, 3);
    this.syncLightAttachments();
  }

  /** Attaches fill/accent lights on medium/high and detaches them on low tier. */
  syncLightAttachments() {
    const low = this.preset?.tier === 'low';
    for (const light of [this.fill, this.accent]) {
      if (!light) continue;
      if (low) {
        if (light.parent) light.removeFromParent();
      } else if (light.parent !== this.engine.scene) {
        this.engine.scene.add(light);
      }
    }
  }

  /** Applies biome.light to hemi/sun/fill (+ emissive accent) on every level load. */
  applyBiomeLighting() {
    const light = this.biome && this.biome.light;
    if (!light || !this.hemi) return;
    const accentIntensity = light.emissive ? light.emissiveIntensity * 2.2 : 0;
    const low = this.preset?.tier === 'low';
    const hemiCompensation = low ? (light.fillIntensity || 0) * 0.45 + accentIntensity * 0.25 : 0;
    this.hemi.color.set(light.hemiSky);
    this.hemi.groundColor.set(light.hemiGround);
    this.hemi.intensity = light.hemiIntensity + hemiCompensation;
    this.sun.color.set(light.keyColor);
    this.sun.intensity = light.keyIntensity;
    this.sun.position.set(light.keyPosition[0], light.keyPosition[1], light.keyPosition[2]);
    this.fill.color.set(light.fillColor);
    this.fill.intensity = light.fillIntensity;
    this.fill.position.set(light.fillPosition[0], light.fillPosition[1], light.fillPosition[2]);
    if (this.accent) {
      this.accent.color.set(light.emissive || '#ffffff');
      this.accent.intensity = accentIntensity;
    }
  }

  setupDrag() {
    this.dragGroup = new THREE.Group();
    this.dragGroup.name = 'Drag guideline';
    const lineMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLength: { value: 1 },
        uSnapped: { value: 0 },
        uColorA: { value: new THREE.Color('#fff3a6') },
        uColorB: { value: new THREE.Color('#19b8d0') },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform float uLength;
        uniform float uSnapped;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float phase = fract(vUv.y * max(1.5, uLength * 1.15) - uTime * 2.8);
          float chevron = smoothstep(0.08, 0.28, phase) * (1.0 - smoothstep(0.58, 0.85, phase));
          vec3 col = mix(uColorA, uColorB, uSnapped * 0.55 + chevron * 0.35);
          float alpha = mix(0.62, 0.98, chevron);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.dragLineMaterial = lineMaterial;
    this.dragLine = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 1, 8, 1, true), lineMaterial);
    this.dragLine.renderOrder = 30;
    const dotMaterial = new THREE.MeshBasicMaterial({ color: '#fff3a6', depthTest: false, depthWrite: false, transparent: true, opacity: 0.96, toneMapped: false });
    this.dragDotMaterial = dotMaterial;
    this.dragDot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), dotMaterial);
    this.dragDot.renderOrder = 31;
    const ringMaterial = new THREE.MeshBasicMaterial({ color: '#fff3a6', depthTest: false, depthWrite: false, transparent: true, opacity: 0.92, toneMapped: false });
    this.dragTargetRingMaterial = ringMaterial;
    this.dragTargetRing = new THREE.Mesh(new THREE.RingGeometry(1.16, 1.38, 40).rotateX(-Math.PI / 2), ringMaterial);
    this.dragTargetRing.renderOrder = 32;
    this.dragTargetRing.visible = false;
    this.dragGroup.add(this.dragLine, this.dragDot, this.dragTargetRing);
    this.dragGroup.visible = false;
    this.root.add(this.dragGroup);
  }

  loadLevel(level, preset = this.preset) {
    this.clearLevel();
    this.level = level;
    this.linkObjects = level.links.map(([a, b]) => ({ a, b }));
    this.preset = preset;
    setTextureQuality(preset?.tier);
    // Keep the shared budget tier in sync before Effects is constructed below.
    if (!this.particleBudget || this.particleBudget.tier !== preset.tier) {
      this.particleBudget = new ParticleBudget(preset);
    }
    // biomeForLevel(level) honors an explicit level.biome pin; plain numeric
    // ids map deterministically via (id - 1) % 8 (level 1 is always meadow).
    this.biome = biomeForLevel(level);
    this.engine.setEnvironment(this.biome.sky);
    if (this.engine.scene.fog) this.engine.scene.fog.color.set(this.biome.fog);
    this.applyBiomeLighting();
    this.computePositions(this.width, this.height);
    this.levelRoot = new THREE.Group();
    this.levelRoot.name = `Island ${level.id}`;
    this.root.add(this.levelRoot);
    this.root.add(this.dragGroup);
    this.environment = new THREE.Group();
    this.levelRoot.add(this.environment);
    this.fortBatch = new FortBatch(this.levelRoot, Math.max(16, level.towers.length));
    // LabelBatch hook (label-agent contract, LabelBatch.js header): live camera
    // provider + viewport so atlas labels refit their quadH every sync — labels
    // stay correctly scaled after camera-fit/resize/orbit/zoom. Optional chaining
    // keeps sprite-mode/older FortBatch and node tests safe.
    this.fortBatch.setCameraProvider?.(() => this.engine.camera);
    // Dynamic viewport provider (label-camera-integration.md §2): LabelBatch reads
    // width/height from the returned object each sync — no per-frame allocation.
    // The static setViewport calls below/in resize() remain the fallback.
    this.fortBatch.setViewportProvider?.(() => this);
    if (this.width > 0 && this.height > 0) this.fortBatch.setViewport?.(this.width, this.height);
    this.fortBatch.load(level.towers, this.positions);
    this.fortBatch.setReducedMotion(this.reducedMotion);
    this.pathBatch = new PathBatch(this.levelRoot, Math.max(32, level.links.length * 2), this.biome.path);
    this.cadetBatch = createCadetBatch(this.levelRoot, this.preset?.tier);
    this.cadetBatch.attach(this.levelRoot);
    this.cadetBatch.reducedMotion = this.reducedMotion;
    this.rebuildRoads();
    // Wire the per-level animal-variant salt explicitly (audit R6): BOTH batches get
    // the SAME level id and the SAME explicit tower→variant map, derived with
    // animal-variants' own variantIndexFor — so a fort's habitat and its marching
    // cadets always match, and tower ids recurring across levels get different animals.
    const towerVariants = new Map(
      level.towers.map((tower) => [tower.id, variantIndexFor(String(tower.id), level.id)]),
    );
    this.towerVariants = towerVariants;
    this.fortBatch.setLevelContext(level.id, towerVariants);
    this.cadetBatch.setLevelContext(level.id, towerVariants);
    // Effects pool starts at the active tier's capacity and grows lazily on
    // tier upgrades via Effects.ensureCapacity; the shared budget stays caller-owned.
    this.effects = new Effects(this.levelRoot, preset.particles, { budget: this.particleBudget });
    this.setupShockwaves();
    this.buildEnvironment();
    this.buildSpecialFeatures();
    if (Array.isArray(level.balloonIds) && level.balloonIds.length > 0) {
      this.balloonFlights = new BalloonFlightBatch(this.levelRoot, { tier: preset?.tier, effects: this.effects });
      this.balloonFlights.reducedMotion = this.reducedMotion;
    }
    this.setQuality(preset);
    this.resetCamera();
  }

  clearLevel() {
    this.cheering.clear();
    this.dragGroup.visible = false;
    this.camTween = null;
    if (!this.levelRoot) return;
    this.fortBatch?.dispose();
    this.pathBatch?.dispose();
    this.cadetBatch?.dispose();
    this.cadetBatch = null;
    this.towerVariants = null;
    this.balloonFlights?.dispose();
    this.balloonFlights = null;
    this.balloonForts?.dispose();
    this.balloonForts = null;
    this.effects?.dispose();
    if (this.shockwaveMesh) {
      this.shockwaveMesh.dispose();
      this.shockwaveMesh.geometry.dispose();
      this.shockwaveMesh.material.dispose();
      this.shockwaveMesh.removeFromParent();
      this.shockwaveMesh = null;
    }
    this.shakeTime = 0;
    this.shakeStrength = 0;
    for (const sw of this.shockwaves) sw.active = false;
    if (this.specialGroup) {
      disposeObject(this.specialGroup);
      this.specialGroup.removeFromParent();
      this.specialGroup = null;
    }
    if (this.environment) disposeEnvironment(this.environment);
    this.below.clear();
    this.levelRoot.removeFromParent();
    this.levelRoot = null;
    this.environment = null;
    this.island = null;
    this.islandStats = null;
    this.islandLayerNodes = null;
    this.water = null;
    this.river = null;
    this.plannedIsland = null;
    this.treeTrunks = null;
    this.treeCrowns = null;
    this.treeData = null;
    this.rockMesh = null;
    this.rockData = null;
    this.groundCoverMesh = null;
    this.groundCoverData = null;
    this.accentMesh = null;
    this.silhouetteMesh = null;
    this.silhouetteData = null;
    this.cloudMesh = null;
    this.cloudData = null;
    this.weatherMesh = null;
    this.weatherState = null;
    this.propGroup = null;
    this.propSpinners = null;
    this.propAnchor = null;
    this.balloon = null;
    this.balloonBase = null;
    this.haloMaterial = null;
    this.haloMesh = null;
    this.featureSystems = null;
    this.featureUpdaters = null;
    this.deferredFeatures = null;
  }

  computePositions(width, height) {
    const layout = computeBoardLayout(this.level, width, height);
    const nextWidth = layout.worldWidth;
    const nextDepth = layout.worldDepth;
    const changed = Math.abs(nextWidth - this.worldWidth) > 0.01 || Math.abs(nextDepth - this.worldDepth) > 0.01;
    this.worldWidth = nextWidth;
    this.worldDepth = nextDepth;
    if (this.sun?.shadow?.camera) {
      const half = Math.max(this.worldWidth, this.worldDepth) * 0.65 + 4;
      this.sun.shadow.camera.left = -half;
      this.sun.shadow.camera.right = half;
      this.sun.shadow.camera.top = half;
      this.sun.shadow.camera.bottom = -half;
      this.sun.shadow.camera.updateProjectionMatrix();
    }
    if (this.engine.scene.fog) {
      const span = Math.max(this.worldWidth, this.worldDepth);
      this.engine.scene.fog.near = Math.max(48, span * 2.4);
      this.engine.scene.fog.far = this.engine.scene.fog.near + 60;
    }
    this.positions.clear();
    for (const c of layout.coords) {
      this.positions.set(c.id, new THREE.Vector3((c.nx - 0.5) * this.worldWidth, 0.2, (c.ny - 0.5) * this.worldDepth));
    }
    return changed;
  }

  /**
   * Solve the road network once and hand the SAME RoadCurve objects to the road
   * mesh and the marching animals (single source of truth, road-curves.js).
   * Re-run whenever fort positions change (level load, layout switch).
   */
  rebuildRoads() {
    const seed = this.level?.id || 0;
    this.roadCurves = buildRoadNetwork(this.linkObjects, this.positions, {
      worldWidth: this.worldWidth,
      worldDepth: this.worldDepth,
      seed,
      linkKinds: this.level?.linkKinds || null,
    });
    this.planWaterways();
    const moundColor = this.biome?.terrain?.top || this.biome?.grass;
    this.pathBatch?.setRoadCurves?.(this.roadCurves, {
      positions: this.positions, biomeId: this.biome?.id, seed, moundColor, hill: hillPalette(this.biome), tier: this.preset?.tier || 'high',
    });
    this.cadetBatch?.setRoadCurves?.(this.roadCurves);
  }

  /** Island coast for the current roads/forts (tier-specific detail; the coast itself never changes). */
  makeIsland(tier) {
    const forts = [...this.positions.values()].map((p) => ({ x: p.x, z: p.z }));
    const roads = this.level.links.map(([a, b]) => {
      const road = this.roadCurves?.get(String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`);
      // Prefer the solved, baked polyline (the exact drawn road); fall back to
      // the analytic curve for roads that are not in the network.
      return road?.px ? bakedRoadPoints(road) : roadPolyline(this.positions.get(a), this.positions.get(b), road || { arc: 0, sWave: 0 });
    });
    return generateIsland({
      levelId: this.level.id,
      forts,
      roads,
      worldWidth: this.worldWidth,
      worldDepth: this.worldDepth,
      style: styleFor(this.biome),
      tier,
      sites: this.roadCurves ? tunnelSites(this.roadCurves) : null,
    });
  }

  /**
   * Plan the island's creek (river.js) and give every road that crosses it a low
   * bridge. Runs between the road solve and the road mesh build, so the bridges
   * are part of the merged road mesh and the walking animals follow them.
   */
  planWaterways() {
    this.river = null;
    if (!this.level || !this.roadCurves || !this.biome) return;
    const tier = this.preset?.tier || 'high';
    const island = this.makeIsland(tier);
    const forts = [...this.positions].map(([id, p]) => ({ id: String(id), x: p.x, z: p.z }));
    const river = planRiver({ level: this.level, biomeId: this.biome.id, island, roads: this.roadCurves, forts });
    if (river) {
      applyRiverBridges(this.roadCurves, river.crossings, bridgeForCrossing);
      island.attachRiver(river);
    }
    this.river = river;
    this.plannedIsland = { island, tier, roads: this.roadCurves };
  }

  resize(width, height) {
    const wasLow = this.isLowGameScreen();
    this.width = width;
    this.height = height;
    // LabelBatch hook: keep the atlas label fit in sync with the new viewport.
    this.fortBatch?.setViewport?.(width, height);
    this.updateLabelVisibility();
    this.updateBalloonVisibility();
    if (!this.level) return;
    const changed = this.computePositions(width, height);
    this.fortBatch.setPositions(this.positions);
    this.balloonForts?.setPositions(this.positions);
    if (changed) {
      this.rebuildRoads();
      // Crossing the portrait threshold changes the world dims and the default
      // pose: reset the rig instead of preserving a camera fitted for the old
      // composition (plain resizes keep the player's camera via fitCamera).
      this.buildEnvironment();
      this.resetCamera();
    } else if (wasLow !== this.isLowGameScreen()) this.resetCamera(); // Another default pose.
    else this.fitCamera();
  }

  // On a phone the numbers of the moving island on the start screen run through the title.
  updateLabelVisibility() {
    const small = this.width <= PHONE_WIDTH || this.height <= LOW_SCREEN_HEIGHT;
    this.fortBatch?.labelBatch?.setEnabled(!(this.mode === 'menu' && small));
  }

  setMode(mode) {
    this.mode = mode;
    this.updateLabelVisibility();
    this.dragGroup.visible = false;
    this.updateBalloonVisibility();
    this.resetCamera();
  }

  setReducedMotion(reduced) {
    this.reducedMotion = reduced;
    this.cloudsDirty = true;
    this.fortBatch?.setReducedMotion(reduced);
    if (this.cadetBatch) this.cadetBatch.reducedMotion = reduced;
    if (this.balloonFlights) this.balloonFlights.reducedMotion = reduced;
    this.balloonForts?.setReducedMotion(reduced);
    this.refreshWeather();
    if (reduced) {
      this.levelRoot.position.y = 0;
      this.levelRoot.rotation.y = 0;
      if (this.camTween) { // Calm motion snaps a pending camera reset instead of animating it.
        this.camTween = null;
        this.resetRig();
        this.applyCamera();
      }
    }
  }

  setQuality(preset, budget = null) {
    if (budget && budget.tier !== preset.tier) {
      throw new Error(`ParticleBudget tier ${budget.tier} does not match preset tier ${preset.tier}`);
    }
    this.preset = preset;
    setTextureQuality(preset?.tier);
    // Choose the caller-owned budget BEFORE effects.setQuality: the provided
    // one, the current one when the tier is unchanged, or a fresh one on a tier
    // change — so Effects never falls back to its legacy self-budget path.
    if (budget) this.particleBudget = budget;
    else if (!this.particleBudget || this.particleBudget.tier !== preset.tier) {
      this.particleBudget = new ParticleBudget(preset);
    }
    const activeBudget = this.particleBudget;
    this.fortBatch?.setQuality(preset);
    this.pathBatch?.setQuality?.(preset);
    this.cadetBatch?.setQuality?.(preset);
    this.balloonFlights?.setQuality(preset);
    this.balloonForts?.setQuality(preset);
    this.effects?.setQuality(preset, activeBudget);
    this.syncLightAttachments();
    this.applyBiomeLighting();
    if (this.sun) {
      this.sun.castShadow = preset.shadows;
      if (this.sun.shadow.mapSize.x !== preset.shadowMapSize) {
        this.sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
    }
    // Mesh resolution, relief and scatter density are tier-dependent: swap just the island
    // layer when the tier changes under a live level (the coast itself never changes).
    // Rebuild before environment quality so deferred features anchor to the upgraded island.
    if (this.island && this.levelRoot && this.islandTier !== preset.tier) {
      this.rebuildIslandLayer();
    }
    this.applyEnvironmentQuality(preset);
    if (this.environment) this.syncBelow();
  }

  /** The world far below the island; see below-layer.js. */
  syncBelow() {
    this.below.sync(this.biome, { seed: this.level.id, tier: this.preset.tier, width: this.worldWidth, depth: this.worldDepth });
  }

  /** Applies tier-dependent instance counts to island scenery meshes. */
  applyIslandSceneryQuality(preset) {
    // Low tier (power saving) hides secondary scenery; main landmarks stay.
    const showSecondary = tierRank(preset.tier) >= 1;
    if (this.treeTrunks) {
      this.treeTrunks.count = this.treeCrowns.count = Math.min(preset.decorations, this.treeData.length);
      this.rockMesh.count = Math.min(Math.ceil(preset.decorations / 3), this.rockData.length);
    }
    if (this.groundCoverMesh) {
      this.groundCoverMesh.count = Math.min(Math.ceil(preset.decorations * this.groundCoverFactor), this.groundCoverData.length);
      this.groundCoverMesh.visible = showSecondary;
    }
    if (this.accentMesh) this.accentMesh.visible = showSecondary;
    if (this.propGroup) this.propGroup.visible = showSecondary;
  }

  /** Applies quality settings to environment scenery, deferred features, halo, weather, and balloon. */
  applyEnvironmentQuality(preset) {
    this.applyIslandSceneryQuality(preset);
    if (this.cloudMesh) {
      // Smoke is made of small balls, four to a cluster; a cloud of the ring is one.
      this.cloudMesh.count = Math.min(this.cloudSmoke ? preset.clouds * 4 : preset.clouds + 2, this.cloudData.length);
      this.cloudsDirty = true;
    }
    if (this.silhouetteMesh) this.silhouetteMesh.count = Math.min(preset.clouds * 2 + 2, this.silhouetteData.length);
    const rank = tierRank(preset.tier);
    // Materialize deferred features whose minTier is now satisfied, preserving
    // each feature's original (index + 1) RNG salt.
    if (this.deferredFeatures && this.deferredFeatures.length && this.environment) {
      const remaining = [];
      for (const entry of this.deferredFeatures) {
        if (rank >= tierRank(entry.minTier)) {
          const system = createFeatureSystem(entry.id, this.featureContext(entry.index + 1));
          if (system) {
            this.environment.add(system.group);
            this.featureSystems.push(system);
            if (system.update) this.featureUpdaters.push(system.update);
          }
        } else {
          remaining.push(entry);
        }
      }
      this.deferredFeatures = remaining;
    }
    // Feature systems: minTier gates visibility (draw-call budgets), applyQuality
    // scales instance counts within their pre-allocated capacities.
    if (this.featureSystems) {
      for (const system of this.featureSystems) {
        system.group.visible = rank >= tierRank(system.minTier);
        if (system.applyQuality) system.applyQuality(preset);
      }
    }
    const showHalo = rank >= 1;
    if (showHalo && !this.haloMesh) this.ensureHaloMesh();
    if (this.haloMesh) this.haloMesh.visible = showHalo;
    this.refreshWeather();
    this.updateBalloonVisibility();
  }

  /**
   * Public caller-owned budget swap (main/diagnostics). Validates the tier
   * against the active preset, then updates effects + weather through the
   * shared budget. The budget object stays caller-owned; BoardScene only reads
   * it and re-registers the weather request in refreshWeather().
   */
  setParticleBudget(budget) {
    if (!budget || typeof budget.setWeather !== 'function' || typeof budget.tier !== 'string') {
      throw new Error('setParticleBudget requires a ParticleBudget instance');
    }
    if (this.preset && budget.tier !== this.preset.tier) {
      throw new Error(`ParticleBudget tier ${budget.tier} does not match preset tier ${this.preset.tier}`);
    }
    this.particleBudget = budget;
    this.effects?.setParticleBudget(budget);
    this.refreshWeather();
  }

  buildEnvironment() {
    if (!this.level || !this.levelRoot) return;
    if (this.environment) {
      this.environment.removeFromParent();
      disposeEnvironment(this.environment);
    }
    this.environment = new THREE.Group();
    this.environment.name = 'Procedural island and instanced scenery';
    this.levelRoot.add(this.environment);
    this.buildAtmosphere();
    this.buildIslandLayer();
    this.buildSilhouette();
    this.buildProp();
    this.buildClouds();
    this.buildWeather();
    this.buildBalloon();
    this.buildFeatures();
    this.applyEnvironmentQuality(this.preset);
  }

  /** Deterministic per-feature random stream + shared world context. */
  featureContext(salt) {
    const index = typeof salt === 'number' ? salt : String(salt).length;
    return {
      random: seededRandom(this.level.id * 1013 + index * 131 + 7),
      level: this.level,
      biome: this.biome,
      worldWidth: this.worldWidth,
      worldDepth: this.worldDepth,
      positions: this.positions,
      preset: this.preset,
      island: this.island,
    };
  }

  /**
   * World feature systems from biome-geometry.js: biome.features plus the
   * ambient-derived systems (ambient.mist → mist, ambient.fireflies → fireflies).
   * Updaters run per frame (allocation-free, reduced-motion aware); applyQuality
   * handlers scale instance counts; minTier gates visibility for draw-call budgets.
   */
  buildFeatures() {
    this.featureSystems = [];
    this.featureUpdaters = [];
    this.deferredFeatures = [];
    const ids = [...(this.biome.features || [])];
    if (this.biome.ambient && this.biome.ambient.mist) ids.push('mist');
    if (this.biome.ambient && this.biome.ambient.fireflies) ids.push('fireflies');
    const currentRank = tierRank(this.preset.tier);
    ids.forEach((id, index) => {
      const minTier = getFeatureMinTier(id);
      if (currentRank < tierRank(minTier)) {
        this.deferredFeatures.push({ id, index, minTier });
        return;
      }
      const system = createFeatureSystem(id, this.featureContext(index + 1));
      if (!system) return;
      this.environment.add(system.group);
      this.featureSystems.push(system);
      if (system.update) this.featureUpdaters.push(system.update);
    });
  }

  /**
   * Island shell + landmarks + scatter (trees, rocks, ground cover, accents). Built as one
   * contiguous block of environment children so a quality-tier change can swap just this
   * layer (outline resolution, relief and scatter density are tier-dependent) without
   * rebuilding weather, balloon or feature systems.
   */
  buildIslandLayer() {
    const first = this.environment.children.length;
    this.buildIsland();
    this.buildScenery();
    this.buildWater();
    this.islandLayerNodes = this.environment.children.slice(first);
  }

  /** Creek + waterfall (+ mist/rainbow on medium/high): one merged mesh on every tier. */
  buildWater() {
    this.water = null;
    if (!this.river || !this.island) return;
    this.water = buildWaterSystem(this.island, this.river, this.biome, this.preset.tier, seededRandom(this.level.id * 6203 + 3));
    this.environment.add(this.water.group);
  }

  rebuildIslandLayer() {
    for (const node of this.islandLayerNodes || []) {
      node.removeFromParent();
      disposeEnvironment(node);
    }
    this.buildIslandLayer();
  }

  /**
   * Procedural island for this level (render/biomes/island-*.js): a seeded organic
   * coast around every fort and road, flat play corridor, relief and scatter outside
   * it. Styles with landmarks (forest/desert/tech/volcano/geode…) add them on top via
   * createTerrain (names stay `Terrain: <style>`). The old rectangular slab only
   * survives inside createTerrain for callers that pass no island (unit tests).
   */
  buildIsland() {
    const planned = this.plannedIsland;
    if (planned && planned.roads === this.roadCurves && planned.tier === this.preset.tier) {
      this.island = planned.island;
    } else {
      this.island = this.makeIsland(this.preset.tier);
      if (this.river) this.island.attachRiver(this.river);
    }
    this.plannedIsland = null;
    this.islandTier = this.preset.tier;
    const shell = buildIslandShell(this.island, this.biome);
    this.islandStats = { triangles: shell.triangles, drawCalls: shell.drawCalls, bottomY: shell.bottomY };
    this.environment.add(shell.group);
    const style = this.biome.terrain ? this.biome.terrain.style : 'island';
    if (style && style !== 'island') {
      this.environment.add(createTerrain(style, this.featureContext('terrain')));
    }
  }

  buildScenery() {
    const random = seededRandom(this.level.id * 3571 + 19);
    const candidates = [];
    const towers = [...this.positions.values()];
    const links = this.level.links.map(([a, b]) => {
      const pa = this.positions.get(a);
      const pb = this.positions.get(b);
      const curve = lookupRoadCurve(this.roadCurves, a, b) || { arc: 0, sWave: 0 };
      return { a, b, pa, pb, curve };
    });

    const clearsAllCurvedRoads = (x, z, minDist) => links.every(
      (link) => pointCurvedLinkDistance(x, z, link.pa.x, link.pa.z, link.pb.x, link.pb.z, link.curve) >= minDist,
    );

    // First pass: place scenic focal trees nestled cleanly inside the concave
    // inner pockets of curved roads so bends feel intentionally routed around them.
    for (const link of links) {
      if (candidates.length >= 10) break;
      const absArc = Math.abs(link.curve.arc);
      if (absArc < 0.28) continue;
      const dx = link.pb.x - link.pa.x;
      const dz = link.pb.z - link.pa.z;
      const L = Math.hypot(dx, dz);
      if (L < 3.6) continue;
      const ux = dx / L;
      const uz = dz / L;
      const midOff = evalLinkCurve(link.curve.arc, link.curve.sWave, 0.5);
      // Pocket side is opposite the curve bulge.
      const side = link.curve.arc > 0 ? -1 : 1;
      const fx = link.pa.x + dx * 0.5 + uz * (midOff + side * 1.48);
      const fz = link.pa.z + dz * 0.5 - ux * (midOff + side * 1.48);
      if (this.island.inset(fx, fz) < 1.0) continue;
      if (towers.some((position) => Math.hypot(fx - position.x, fz - position.z) < 1.85)) continue;
      if (!clearsAllCurvedRoads(fx, fz, 1.25)) continue;
      // Same creek/burrow clearance as the Poisson scatter (audit 2026-12: focal trees stood in the creek).
      if (!this.island.mask.clears(fx, fz, TREE_CLEAR)) continue;
      if (candidates.some((position) => Math.hypot(fx - position.x, fz - position.z) < 0.95)) continue;
      candidates.push({ x: fx, z: fz, scale: 0.92 + random() * 0.35, rotation: random() * Math.PI * 2 });
    }

    // Second pass: Poisson-disc scatter over the island (island-shape.js), clear of every
    // curved road & fort and of the coast. Final order is farthest-point-first so the
    // first N instances (quality tiers) are always evenly spread over the island.
    const scatter = scatterIsland(this.island, seededRandom(this.level.id * 3571 + 23));
    for (const tree of scatter.trees) {
      if (candidates.length >= 30) break;
      if (!clearsAllCurvedRoads(tree.x, tree.z, TREE_CLEAR.road)) continue;
      if (candidates.some((position) => Math.hypot(tree.x - position.x, tree.z - position.z) < 0.92)) continue;
      candidates.push(tree);
    }
    candidates.splice(0, candidates.length, ...spreadOrder(candidates, 30));
    for (const item of candidates) item.ground = this.island.heightAt(item.x, item.z);
    this.treeData = candidates;

    const biomeId = this.biome.id;
    const style = treeStyleGeometry(this.biome.decorations.tree);
    const crownColors = CROWN_COLORS[biomeId] || CROWN_COLORS.meadow;
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: TRUNK_COLORS[biomeId] || '#9a6a47', roughness: 1 });
    const foliageMap = style.crownBasic ? null : createTreeFoliageTexture(this.biome);
    const crownMaterial = style.crownBasic
      ? new THREE.MeshBasicMaterial({ color: '#ffffff' }) // unlit tips read as matte neon
      : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, ...(foliageMap ? { map: foliageMap } : {}) });
    this.treeTrunks = new THREE.InstancedMesh(style.trunk, trunkMaterial, 30);
    this.treeCrowns = new THREE.InstancedMesh(style.crown, crownMaterial, 30);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    candidates.forEach((item, index) => {
      dummy.position.set(item.x, style.trunkY * item.scale + item.ground + 0.02, item.z);
      dummy.rotation.set(0, item.rotation, 0);
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      this.treeTrunks.setMatrixAt(index, dummy.matrix);
      dummy.position.y = style.crownY * item.scale + item.ground + 0.02;
      dummy.updateMatrix();
      this.treeCrowns.setMatrixAt(index, dummy.matrix);
      this.treeCrowns.setColorAt(index, color.set(crownColors[index % crownColors.length]));
    });
    this.treeTrunks.castShadow = this.treeCrowns.castShadow = true;
    this.treeTrunks.receiveShadow = this.treeCrowns.receiveShadow = true;
    this.treeTrunks.name = 'Scenery tree trunks';
    this.treeCrowns.name = 'Scenery tree crowns';
    this.environment.add(this.treeTrunks, this.treeCrowns);

    this.rockData = spreadOrder(scatter.rocks.filter((rock) => (
      !towers.some((p) => Math.hypot(rock.x - p.x, rock.z - p.z) < 1.55)
      && clearsAllCurvedRoads(rock.x, rock.z, 1.0)
    )), 10);
    // Meadow keeps the legacy lavender; other biomes tint rocks with biome.rock. Very
    // dark rock tints (night/neon/boss) read as black holes in the ground under biome
    // lighting (visual audit 2026-12), so they are lifted toward the light grass tone.
    const rockColor = new THREE.Color(biomeId === 'meadow' ? '#b7a9c9' : this.biome.rock);
    const rockHsl = rockColor.getHSL({ h: 0, s: 0, l: 0 });
    if (rockHsl.l < 0.22) rockColor.lerp(new THREE.Color(this.biome.grassLight || this.biome.grass), 0.38);
    this.rockMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.38, 0),
      new THREE.MeshStandardMaterial({ color: rockColor, roughness: 1 }),
      10,
    );
    this.rockData.forEach((item, index) => {
      dummy.position.set(item.x, this.island.heightAt(item.x, item.z) + 0.19, item.z);
      dummy.rotation.set(random(), random(), random());
      dummy.scale.set(item.scale * 1.3, item.scale * 0.75, item.scale);
      dummy.updateMatrix();
      this.rockMesh.setMatrixAt(index, dummy.matrix);
    });
    this.rockMesh.castShadow = true;
    this.rockMesh.name = 'Scenery rocks';
    this.environment.add(this.rockMesh);

    this.buildGroundCover(scatter.ground, random, dummy, color);
    this.buildAccents();
  }

  /** Shells, pebbles, bushes, cacti… baked into ONE vertex-coloured mesh (tier-scaled). */
  buildAccents() {
    const spots = scatterAccents(this.island, seededRandom(this.level.id * 6113 + 41), this.island.detail.accents);
    // Keep accents clear of trees so silhouettes stay clean.
    const kept = spots.filter((spot) => !this.treeData.some((tree) => Math.hypot(spot.x - tree.x, spot.z - tree.z) < 0.5));
    const accents = buildAccentMesh(this.island, kept);
    this.accentTriangles = accents.triangles;
    this.accentMesh = accents.mesh;
    this.environment.add(accents.mesh);
  }

  /** Instanced ground detail driven by biome.decorations.groundCover. */
  buildGroundCover(candidates, random, dummy, color) {
    const kind = this.biome.decorations.groundCover;
    const data = [];
    this.groundCoverData = data;
    this.groundCoverMesh = null;
    this.groundCoverFactor = 1;
    let geometry = null;
    let material = null;
    switch (kind) {
      case 'none':
        return; // night: bare ground
      case 'puddles':
        geometry = new THREE.CircleGeometry(0.3, 12).rotateX(-Math.PI / 2);
        material = new THREE.MeshStandardMaterial({ color: '#9db8d9', roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.85 });
        for (const item of candidates.slice(0, 14)) {
          const s = 0.7 + random() * 0.6;
          data.push({ x: item.x, y: 0.155, z: item.z, rotation: random() * Math.PI, sx: s * 1.4, sy: 1, sz: s });
        }
        break;
      case 'snowmounds':
        geometry = new THREE.SphereGeometry(0.22, 7, 5);
        material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 });
        for (const item of candidates.slice(0, 16)) {
          const s = 0.7 + random() * 0.7;
          data.push({ x: item.x, y: 0.14, z: item.z, rotation: random() * Math.PI, sx: s * 1.3, sy: s * 0.55, sz: s * 1.3 });
        }
        break;
      case 'grid': {
        // Futuristic holo-grid: subtle framing lines so active roads & huts stay razor-clear.
        geometry = new THREE.BoxGeometry(1, 0.025, 0.045);
        material = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false });
        // Grid lines are clipped to the island (inset >= 0.9) so nothing hangs over the coast.
        const b = this.island.bounds;
        const clip = (fixed, horizontal, tint) => {
          let start = null;
          const step = 0.4;
          const lo = horizontal ? b.minX : b.minZ;
          const hi = horizontal ? b.maxX : b.maxZ;
          for (let t = lo; t <= hi + step; t += step) {
            const x = horizontal ? t : fixed;
            const z = horizontal ? fixed : t;
            const inside = t <= hi && this.island.inset(x, z) >= 0.9 && this.island.riverDistance(x, z) >= 0.75;
            if (inside && start === null) start = t;
            if ((!inside || t + step > hi) && start !== null) {
              const end = inside ? t : t - step;
              if (end - start > 0.8) {
                const mid = (start + end) / 2;
                data.push({ x: horizontal ? mid : fixed, y: 0.16, z: horizontal ? fixed : mid, rotation: horizontal ? 0 : Math.PI / 2, sx: end - start, sy: 1, sz: 1, tint });
              }
              start = null;
            }
          }
        };
        const gridStep = 3.2;
        const gridZ0 = Math.ceil(b.minZ / gridStep) * gridStep;
        const gridX0 = Math.ceil(b.minX / gridStep) * gridStep;
        let gi = 0;
        for (let z = gridZ0; z <= b.maxZ; z += gridStep) clip(z, true, gi++ % 2 === 0 ? '#19e6d2' : '#ff4fd8');
        for (let x = gridX0; x <= b.maxX; x += gridStep) clip(x, false, gi++ % 2 === 0 ? '#ff4fd8' : '#19e6d2');
        break;
      }
      case 'lava-cracks':
        geometry = new THREE.BoxGeometry(0.55, 0.025, 0.08);
        material = new THREE.MeshStandardMaterial({ color: '#2e1a1f', emissive: '#ff6f61', emissiveIntensity: 0.75, roughness: 1 });
        for (const item of candidates.slice(0, 12)) {
          const s = 0.7 + random() * 0.8;
          data.push({ x: item.x, y: 0.16, z: item.z, rotation: random() * Math.PI, sx: s, sy: 1, sz: 1, tint: random() < 0.5 ? '#ff6f61' : '#f6c94c' });
        }
        break;
      case 'gumdrops': {
        geometry = new THREE.SphereGeometry(0.11, 7, 5);
        material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
        const tints = ['#ffd9ec', '#d7c5ff', '#b8f3ef', '#fff3a6'];
        for (const item of candidates.slice(0, 16)) {
          const s = 0.8 + random() * 0.6;
          data.push({ x: item.x, y: 0.2, z: item.z, rotation: random() * Math.PI, sx: s, sy: s * 0.85, sz: s, tint: tints[data.length % tints.length] });
        }
        break;
      }
      case 'mushrooms': {
        // Forest floor: red-capped mushrooms with pale stems (merged two-tone geometry).
        const parts = [
          new THREE.CylinderGeometry(0.03, 0.04, 0.12, 6).translate(0, 0.06, 0),
          new THREE.SphereGeometry(0.09, 7, 5).scale(1, 0.6, 1).translate(0, 0.14, 0),
        ];
        geometry = mergeGeometries(parts, false);
        parts.forEach((part) => part.dispose());
        material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, flatShading: true });
        for (const item of candidates.slice(0, 14)) {
          const s = 0.7 + random() * 0.7;
          data.push({ x: item.x, y: 0.13, z: item.z, rotation: random() * Math.PI, sx: s, sy: s, sz: s, tint: random() < 0.6 ? '#ff6f61' : '#f6c94c' });
        }
        break;
      }
      case 'tufts': {
        // Desert dry-grass tufts: small fan of tan spikes.
        const parts = [0, 1, 2].map((i) => new THREE.ConeGeometry(0.03, 0.22, 4)
          .rotateZ((i - 1) * 0.5).translate((i - 1) * 0.05, 0.11, 0));
        geometry = mergeGeometries(parts, false);
        parts.forEach((part) => part.dispose());
        material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
        for (const item of candidates.slice(0, 16)) {
          const s = 0.7 + random() * 0.8;
          data.push({ x: item.x, y: 0.13, z: item.z, rotation: random() * Math.PI, sx: s, sy: s, sz: s, tint: random() < 0.5 ? '#d9b98a' : '#c8a97e' });
        }
        break;
      }
      case 'flowers':
      default:
        // Legacy meadow flowers: two tinted blossoms near each scenery candidate.
        geometry = new THREE.SphereGeometry(0.065, 6, 4);
        material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
        this.groundCoverFactor = 2;
        for (const item of candidates.slice(0, 20)) {
          data.push({ x: item.x + 0.22, y: 0.26, z: item.z + 0.1, rotation: 0, sx: 1, sy: 1, sz: 1, tint: '#fff3a6' });
          data.push({ x: item.x - 0.2, y: 0.26, z: item.z + 0.2, rotation: 0, sx: 1, sy: 1, sz: 1, tint: indexColor(this.level.id) });
        }
        break;
    }
    for (const item of data) item.y += this.island.heightAt(item.x, item.z) - PLAY_Y;
    if (!geometry || data.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, material, data.length);
    data.forEach((item, index) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(0, item.rotation, 0);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      if (item.tint) mesh.setColorAt(index, color.set(item.tint));
    });
    this.groundCoverMesh = mesh;
    mesh.name = `Ground cover: ${kind}`;
    this.environment.add(mesh);
  }

  /**
   * Distant backdrop ridge driven by biome.decorations.silhouette. 'round'
   * biomes (meadow/sunrise/rain/night) keep the open legacy horizon; peaks,
   * skyline, crown and swirl get one bounded InstancedMesh on a back arc.
   */
  buildSilhouette() {
    this.silhouetteMesh = null;
    this.silhouetteData = [];
    const kind = this.biome.decorations.silhouette;
    if (!kind || kind === 'round') return;
    const random = seededRandom(this.level.id * 613 + 29);
    const count = 9;
    const data = this.silhouetteData;
    const radius = Math.max(this.worldWidth, this.worldDepth) * 0.5 + 3.2;
    let geometry = null;
    let material = null;
    if (kind === 'peaks') {
      geometry = new THREE.ConeGeometry(1, 2.4, 5);
      material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
      for (let i = 0; i < count; i++) {
        const angle = Math.PI * (0.55 + 0.9 * (i / (count - 1)));
        const s = 0.8 + random() * 0.9;
        data.push({ x: Math.sin(angle) * radius, y: -1.1, z: Math.cos(angle) * radius, rotation: random() * Math.PI, sx: s, sy: 0.8 + random() * 0.9, sz: s, tint: ['#ffffff', '#dfe9f5', '#c9d6e8'][i % 3] });
      }
    } else if (kind === 'skyline') {
      geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0.2, emissive: '#19e6d2', emissiveIntensity: 0.18, flatShading: true });
      for (let i = 0; i < count; i++) {
        const angle = Math.PI * (0.55 + 0.9 * (i / (count - 1)));
        data.push({ x: Math.sin(angle) * radius, y: -1.0, z: Math.cos(angle) * radius, rotation: Math.round(random() * 2) * Math.PI / 2, sx: 0.5 + random() * 0.5, sy: 1.6 + random() * 2.6, sz: 0.5 + random() * 0.5, tint: ['#1f2c4d', '#241d4d', '#2e3f6e'][i % 3] });
      }
    } else if (kind === 'crown') {
      geometry = new THREE.ConeGeometry(0.75, 1.7, 4);
      material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ff6f61', emissiveIntensity: 0.3, flatShading: true });
      for (let i = 0; i < count; i++) {
        const angle = Math.PI * (0.55 + 0.9 * (i / (count - 1)));
        const middle = Math.sin((i / (count - 1)) * Math.PI);
        const s = 0.7 + random() * 0.5;
        data.push({ x: Math.sin(angle) * radius, y: -1.0, z: Math.cos(angle) * radius, rotation: random() * Math.PI, sx: s, sy: 0.7 + middle * 1.5, sz: s, tint: ['#2e1a1f', '#4a2c2a', '#5c3a3a'][i % 3] });
      }
    } else {
      // 'swirl': candy cones with a ring, pastel tinted.
      const parts = [
        new THREE.ConeGeometry(0.65, 1.9, 6).translate(0, 0.95, 0),
        new THREE.TorusGeometry(0.5, 0.1, 6, 14).rotateX(Math.PI / 2).translate(0, 0.7, 0),
      ];
      geometry = mergeGeometries(parts, false);
      parts.forEach((part) => part.dispose());
      material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, flatShading: true });
      for (let i = 0; i < count; i++) {
        const angle = Math.PI * (0.55 + 0.9 * (i / (count - 1)));
        const s = 0.7 + random() * 0.6;
        data.push({ x: Math.sin(angle) * radius, y: -1.0, z: Math.cos(angle) * radius, rotation: random() * Math.PI, sx: s, sy: s, sz: s, tint: ['#ffd9ec', '#d7c5ff', '#b8f3ef'][i % 3] });
      }
    }
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    data.forEach((item, index) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(0, item.rotation, 0);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.set(item.tint));
    });
    mesh.frustumCulled = false;
    this.silhouetteMesh = mesh;
    mesh.name = 'Backdrop silhouette';
    this.environment.add(mesh);
  }

  /** Rejection-samples a prop spot clear of towers and links (deterministic). */
  pickPropSpot(backBias = false) {
    const random = seededRandom(this.level.id * 777 + 13);
    const towers = [...this.positions.values()];
    const links = this.level.links.map(([a, b]) => [this.positions.get(a), this.positions.get(b)]);
    for (let attempt = 0; attempt < 60; attempt++) {
      const x = (random() - 0.5) * (this.worldWidth + 1.2);
      const z = backBias ? -(0.12 + random() * 0.3) * this.worldDepth : (random() - 0.5) * (this.worldDepth + 1.2);
      if (towers.some((position) => Math.hypot(x - position.x, z - position.z) < 1.9)) continue;
      if (links.some(([a, b]) => pointSegmentDistance(x, z, a, b) < 0.9)) continue;
      if (this.island && (this.island.inset(x, z) < 1.4 || !this.island.mask.clears(x, z, { road: 1.2, fort: 1.9 }))) continue;
      return { x, z };
    }
    if (this.island) {
      const spot = this.island.anchor(backBias ? 'back' : 'right', 1.6);
      return { x: spot.x, z: spot.z };
    }
    return { x: this.worldWidth * 0.34, z: -this.worldDepth * 0.34 };
  }

  /**
   * One simple low-poly prop group per level from biome.decorations.prop
   * (windmill/umbrella/lantern/hologram/volcano/candy-cane). 'balloon' is
   * handled by buildBalloon via ambient.balloon. A few extra draw calls per
   * level are acceptable; animated parts register closures in propSpinners.
   */
  buildProp() {
    this.propGroup = null;
    this.propSpinners = null;
    this.propAnchor = null;
    const kind = this.biome.decorations.prop;
    if (!kind || kind === 'balloon') return;
    const spot = this.pickPropSpot(kind === 'volcano');
    this.propAnchor = spot;
    const group = new THREE.Group();
    group.name = `Biome prop: ${kind}`;
    group.position.set(spot.x, this.island ? this.island.heightAt(spot.x, spot.z) + 0.01 : 0.14, spot.z);
    const spinners = [];
    const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
    const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });
    switch (kind) {
      case 'windmill': {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.0, 8), standard('#fff3d6'));
        tower.position.y = 0.5;
        tower.castShadow = true;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 8), standard('#ff6f61'));
        cap.position.y = 1.15;
        const bladeParts = [0, 1, 2, 3].map((i) => new THREE.BoxGeometry(0.07, 0.62, 0.03).translate(0, 0.36, 0).rotateZ((i * Math.PI) / 2));
        const blades = new THREE.Mesh(mergeGeometries(bladeParts, false), standard('#9a6a47'));
        bladeParts.forEach((part) => part.dispose());
        blades.position.set(0, 0.95, 0.3);
        const hub = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), standard('#173f45'));
        hub.position.set(0, 0.95, 0.34);
        group.add(tower, cap, blades, hub);
        spinners.push((t) => { blades.rotation.z = t * 0.9; });
        break;
      }
      case 'umbrella': {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6), standard('#173f45'));
        pole.position.y = 0.47;
        const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.3, 8, 1, true), standard('#ff6f61', { side: THREE.DoubleSide }));
        canopy.position.y = 1.0;
        canopy.castShadow = true;
        group.add(pole, canopy);
        group.rotation.z = 0.14;
        break;
      }
      case 'lantern': {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.0, 6), standard('#173f45'));
        post.position.y = 0.5;
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.22, 0.17), basic('#fff3a6'));
        lamp.position.y = 1.08;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 4), standard('#173f45'));
        cap.position.y = 1.26;
        group.add(post, lamp, cap);
        spinners.push((t) => { lamp.scale.y = 1 + Math.sin(t * 3.1) * 0.07; });
        break;
      }
      case 'hologram': {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.14, 12), standard('#241d4d'));
        base.position.y = 0.07;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 18).rotateX(Math.PI / 2), basic('#19e6d2'));
        ring.position.y = 0.17;
        const holo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), basic('#19e6d2', { wireframe: true, transparent: true, opacity: 0.85 }));
        holo.position.y = 1.0;
        group.add(base, ring, holo);
        spinners.push((t) => { holo.rotation.y = t * 0.9; holo.position.y = 1.0 + Math.sin(t * 1.2) * 0.08; });
        break;
      }
      case 'volcano': {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(1.0, 1.5, 8),
          standard('#2e1a1f', { emissive: '#ff6f61', emissiveIntensity: 0.12, flatShading: true, roughness: 1 }),
        );
        cone.position.y = 0.75;
        cone.castShadow = true;
        const crater = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.18, 8), basic('#ff6f61'));
        crater.position.y = 1.42;
        group.add(cone, crater);
        group.scale.setScalar(1.15);
        break;
      }
      case 'candy-cane': {
        const texture = candyStripeTexture();
        const stripe = standard(texture ? '#ffffff' : '#fff6ec', texture ? { map: texture } : {});
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 10), stripe);
        pole.position.y = 0.55;
        pole.castShadow = true;
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.06, 8, 14, Math.PI), standard('#ff6f61'));
        hook.position.y = 1.1;
        group.add(pole, hook);
        group.rotation.y = Math.PI * 0.25;
        break;
      }
      case 'stump': {
        // Forest stump: wide trunk with growth-ring top and a small sprout (1 draw call).
        const stump = coloredMesh([
          [new THREE.CylinderGeometry(0.34, 0.42, 0.5, 9).translate(0, 0.25, 0), '#5a4632'],
          [new THREE.CylinderGeometry(0.3, 0.3, 0.04, 9).translate(0, 0.51, 0), '#c8a97e'],
          [new THREE.ConeGeometry(0.1, 0.3, 5).translate(0.12, 0.66, 0.05), '#5f9f5f'],
        ], { flatShading: true, roughness: 1 });
        stump.castShadow = true;
        group.add(stump);
        break;
      }
      case 'arch': {
        // Desert rock arch: two weathered pillars with a lintel span (1 draw call).
        const arch = coloredMesh([
          [new THREE.CylinderGeometry(0.16, 0.24, 1.3, 6).rotateZ(0.08).translate(-0.55, 0.65, 0), '#a5683a'],
          [new THREE.CylinderGeometry(0.16, 0.24, 1.3, 6).rotateZ(-0.06).translate(0.55, 0.65, 0), '#c68a4e'],
          [new THREE.BoxGeometry(1.5, 0.22, 0.34).rotateZ(0.03).translate(0, 1.34, 0), '#d9a05b'],
        ], { flatShading: true, roughness: 1 });
        arch.castShadow = true;
        group.add(arch);
        break;
      }
      case 'pylon': {
        // High-tech pylon: tapered mast (standard) + emissive bands/tip (basic),
        // two merged meshes = 2 draw calls. Holo-rings orbit it.
        const mast = coloredMesh([
          [new THREE.CylinderGeometry(0.1, 0.22, 1.7, 8).translate(0, 0.85, 0), '#241d4d'],
        ], { metalness: 0.6, roughness: 0.35 });
        mast.castShadow = true;
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), basic('#f6c94c'));
        tip.position.y = 1.85;
        const bands = new THREE.Mesh(mergeGeometries([
          new THREE.TorusGeometry(0.16, 0.03, 6, 16).rotateX(Math.PI / 2).translate(0, 0.7, 0),
          new THREE.TorusGeometry(0.13, 0.03, 6, 16).rotateX(Math.PI / 2).translate(0, 1.15, 0),
        ], false), basic('#19e6d2'));
        group.add(mast, bands, tip);
        spinners.push((t) => { tip.rotation.y = t * 1.4; });
        break;
      }
      case 'terminal': {
        // Circuit Stack terminal: chunky console with an emissive screen (2 calls).
        const body = coloredMesh([
          [new THREE.BoxGeometry(0.5, 0.35, 0.4).translate(0, 0.18, 0), '#3a2f6e'],
          [new THREE.BoxGeometry(0.56, 0.08, 0.46).translate(0, 0.39, 0), '#1c2b4a'],
          [new THREE.CylinderGeometry(0.05, 0.05, 0.3, 6).translate(0.18, 0.55, 0), '#9b7ede'],
        ], { flatShading: true });
        body.castShadow = true;
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.24), basic('#19e6d2', { side: THREE.DoubleSide }));
        screen.position.set(0, 0.62, 0.02);
        screen.rotation.x = -0.35;
        group.add(body, screen);
        break;
      }
      case 'vent': {
        // Basalt Kettle cooling vent: squat pipe with an emissive cap (2 calls).
        const body = coloredMesh([
          [new THREE.CylinderGeometry(0.16, 0.22, 0.5, 7).translate(0, 0.25, 0), '#3a2a2e'],
          [new THREE.CylinderGeometry(0.24, 0.24, 0.08, 7).translate(0, 0.52, 0), '#2e1a1f'],
        ], { flatShading: true });
        body.castShadow = true;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 7), basic('#ff6f61'));
        cap.position.y = 0.58;
        group.add(body, cap);
        break;
      }
      case 'buoy': {
        // Crescent Tide buoy: rounded float with a small mast; bobs on the swell.
        const buoy = coloredMesh([
          [new THREE.SphereGeometry(0.2, 9, 7).scale(1, 0.8, 1).translate(0, 0.16, 0), '#ff6f61'],
          [new THREE.CylinderGeometry(0.03, 0.03, 0.4, 5).translate(0, 0.42, 0), '#1c2b4a'],
          [new THREE.SphereGeometry(0.05, 6, 4).translate(0, 0.64, 0), '#f6c94c'],
        ], { flatShading: true });
        buoy.position.set(this.worldWidth * 0.42, -0.25, this.worldDepth * 0.42);
        group.add(buoy);
        group.position.set(0, 0, 0); // buoy keeps its own off-island anchor
        spinners.push((t) => { buoy.position.y = -0.25 + Math.sin(t * 1.1) * 0.06; buoy.rotation.z = Math.sin(t * 0.9) * 0.08; });
        break;
      }
      case 'geode': {
        // Echo Geode prop: split geode rock with a crystal core (2 calls).
        const shell = coloredMesh([
          [new THREE.DodecahedronGeometry(0.32, 0).scale(1, 0.75, 1).translate(0, 0.22, 0), '#4a3f6e'],
          [new THREE.DodecahedronGeometry(0.2, 0).scale(1, 0.6, 1).translate(0.28, 0.16, 0.1), '#3a3158'],
        ], { flatShading: true });
        shell.castShadow = true;
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), basic('#d7c5ff'));
        core.position.set(0, 0.34, 0);
        group.add(shell, core);
        spinners.push((t) => { core.rotation.y = t * 0.8; });
        break;
      }
      default:
        return; // unknown prop vocabulary: no prop
    }
    this.propGroup = group;
    this.propSpinners = spinners.length > 0 ? spinners : null;
    this.environment.add(group);
  }

  buildClouds() {
    this.cloudData = [];
    this.cloudMesh = null;
    this.cloudSmoke = false;
    const descriptor = this.biome.decorations.clouds;
    if (!descriptor) return; // neon, desert, crystal: a clear sky
    this.cloudSmoke = descriptor.kind === 'smoke';
    const where = { seed: this.level.id, width: this.worldWidth, depth: this.worldDepth };
    // Smoke rises from the volcano cone's crater at the back coast (createTerrain
    // 'volcano' anchor). The level prop (vent) can sit mid-board, and smoke above it
    // drew a dark plume over forts and badges (visual audit 2026-12, e.g. 31/163/175).
    const volcano = this.cloudSmoke && this.island && this.biome.terrain?.style === 'volcano';
    const clouds = this.cloudSmoke
      ? createSmoke(descriptor, { ...where, source: volcano ? this.island.anchor('back', 1.6) : this.propAnchor, base: volcano ? 2.5 : 1.9 })
      : createCloudRing(this.biome, where);
    this.cloudData = clouds.data;
    this.cloudMesh = clouds.mesh;
    this.cloudsDirty = true;
    this.environment.add(this.cloudMesh);
    this.updateClouds(0);
  }

  /**
   * ONE InstancedMesh weather system per level, driven by createWeatherState /
   * sampleWeather from biome-variants.js. Capacity starts at the active tier's
   * capped count and grows lazily in refreshWeather() on tier upgrades.
   */
  _createWeatherMesh(descriptor, capacity) {
    const style = WEATHER_STYLES[descriptor.kind] || WEATHER_STYLES.none;
    const material = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: style.opacity,
      blending: THREE.NormalBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.InstancedMesh(style.geometry(), material, capacity);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.count = 0;
    const color = new THREE.Color();
    for (let i = 0; i < capacity; i++) mesh.setColorAt(i, color.set(descriptor.colors[i % descriptor.colors.length]));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.weatherScaleX = style.scaleMul[0];
    this.weatherScaleY = style.scaleMul[1];
    this.weatherScaleZ = style.scaleMul[2];
    this.weatherMesh = mesh;
    mesh.name = 'Weather particles';
    this.environment.add(mesh);
    return mesh;
  }

  buildWeather() {
    this.weatherMesh = null;
    this.weatherState = null;
    const descriptor = weatherForBiome(this.biome, { tier: this.preset.tier });
    const capacity = Math.max(1, Math.min(descriptor.count, this.preset.weatherParticles));
    this._createWeatherMesh(descriptor, capacity);
    this.refreshWeather();
  }

  /** Rebuilds the weather state when tier / reduced-motion / biome changed. */
  refreshWeather() {
    if (!this.weatherMesh || !this.biome || !this.level) return;
    const tier = this.preset.tier;
    const reducedMotion = this.reducedMotion;
    const current = this.weatherState ? this.weatherState.descriptor : null;
    if (!current || current.tier !== tier || current.reducedMotion !== reducedMotion) {
      this.weatherState = createWeatherState(this.biome, { tier, reducedMotion, seed: this.level.id });
    }
    // Shared caller-owned budget (performance-postfx §7): register the weather
    // request after create/read, then clamp state + mesh to the allocation — all
    // before updateWeather writes matrices. descriptor.count is the frozen
    // request from weatherForBiome; using it (not the previously clamped
    // state.count) keeps same-tier budget swaps from drifting downward.
    let budget = this.particleBudget;
    if (!budget || budget.tier !== tier) {
      budget = this.particleBudget = new ParticleBudget(this.preset);
    }
    const requested = this.weatherState.descriptor ? this.weatherState.descriptor.count : this.weatherState.count;
    budget.setWeather(requested);
    if (budget.weather > this.weatherMesh.instanceMatrix.count) {
      const oldMesh = this.weatherMesh;
      oldMesh.removeFromParent();
      oldMesh.geometry.dispose();
      oldMesh.material.dispose();
      oldMesh.dispose();
      const descriptor = this.weatherState.descriptor || weatherForBiome(this.biome, { tier });
      this._createWeatherMesh(descriptor, budget.weather);
    }
    this.weatherState.count = budget.weather;
    this.weatherMesh.count = budget.weather;
    if (this.effects) {
      // Explicit mesh + budget: the live route never needs Effects' legacy
      // renderOrder/toneMapped weather detection (kept there for legacy callers).
      this.effects.weatherMesh = this.weatherMesh;
      this.effects.explicitWeatherMesh = true;
      this.effects.setParticleBudget(budget);
    }
    this.updateWeather(this.weatherElapsed);
  }

  buildBalloon() {
    this.balloon = null;
    this.balloonBase = null;
    if (!this.biome.ambient || !this.biome.ambient.balloon) return; // meadow + candy only
    if (this.preset.tier === 'low') return;
    let texture = null;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      const stripes = ['#ff6f61', '#fff3d6', '#f6c94c', '#fff3d6', '#19b8d0', '#fff3d6', '#9b7ede', '#fff3d6'];
      stripes.forEach((color, index) => { ctx.fillStyle = color; ctx.fillRect(index * 32, 0, 32, 128); });
      ctx.fillStyle = 'rgba(23,63,69,.18)';
      ctx.fillRect(0, 104, 256, 24);
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
    }
    this.balloon = new THREE.Group();
    this.balloon.name = 'Procedural storybook balloon';
    const envelope = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 20, 14),
      new THREE.MeshStandardMaterial({ map: texture, color: texture ? '#ffffff' : '#ff6f61', roughness: 0.78 }),
    );
    envelope.scale.y = 1.18;
    envelope.castShadow = true;
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.32), new THREE.MeshStandardMaterial({ color: '#9a6a47', roughness: 1 }));
    basket.position.y = -1.08;
    const ropeParts = [];
    for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) ropeParts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 4).translate(x, -0.79, z));
    const ropeGeometry = mergeGeometries(ropeParts, false);
    ropeParts.forEach((part) => part.dispose());
    const ropes = new THREE.Mesh(ropeGeometry, new THREE.MeshStandardMaterial({ color: '#173f45', roughness: 1 }));
    this.balloon.add(envelope, basket, ropes);
    this.balloon.position.set(this.worldWidth * 0.5, 4.8, -this.worldDepth * 0.45);
    this.balloon.scale.setScalar(0.85);
    this.balloonBase = this.balloon.position.clone();
    this.environment.add(this.balloon);
    this.updateBalloon(0);
    this.updateBalloonVisibility();
  }

  /**
   * Balloon visibility: tier-gated as before, plus the narrow-menu fix — the
   * balloon overlaps the menu column only when mode === 'menu' && width < 700.
   * Gameplay (including mobile portrait) and wide desktop menus keep it.
   */
  updateBalloonVisibility() {
    if (!this.balloon) {
      if (this.preset.tier === 'low' || !this.environment || !this.biome?.ambient?.balloon) return;
      this.buildBalloon();
      return;
    }
    const narrowMenu = this.mode === 'menu' && this.width < 700;
    this.balloon.visible = this.preset.tier !== 'low' && !narrowMenu;
  }

  /**
   * Per-frame weather update: sampleWeather writes into the pre-allocated
   * Float32Array, then matrices are composed with the cached dummy. No
   * allocations, no geometry/material work.
   */
  updateWeather(elapsed) {
    const state = this.weatherState;
    const mesh = this.weatherMesh;
    if (!state || !mesh) return;
    this.weatherElapsed = elapsed;
    if (state.count === 0) {
      mesh.count = 0;
      return;
    }
    sampleWeather(state, elapsed);
    const dummy = this.weatherDummy || (this.weatherDummy = new THREE.Object3D());
    const positions = state.positions;
    const scaleX = this.weatherScaleX;
    const scaleY = this.weatherScaleY;
    const scaleZ = this.weatherScaleZ;
    for (let i = 0; i < state.count; i++) {
      const p = i * 4;
      const s = positions[p + 3];
      dummy.position.set(positions[p], positions[p + 1], positions[p + 2]);
      dummy.scale.set(s * scaleX, s * scaleY, s * scaleZ);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = state.count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  updateBalloon(elapsed) {
    if (!this.balloon || !this.balloonBase || !this.balloon.visible) return;
    const drift = this.reducedMotion ? 0 : 1;
    this.balloon.position.x = this.balloonBase.x + Math.sin(elapsed * 0.12) * 1.1 * drift;
    this.balloon.position.y = this.balloonBase.y + Math.sin(elapsed * 0.65) * 0.22 * drift;
    this.balloon.rotation.z = -0.08 + Math.sin(elapsed * 0.4) * 0.04 * drift;
  }

  updateClouds(elapsed) {
    if (!this.cloudMesh) return;
    if (this.reducedMotion && !this.cloudsDirty) return;
    const dummy = this.cloudDummy || (this.cloudDummy = new THREE.Object3D());
    const drift = this.reducedMotion ? 0 : 1;
    for (let i = 0; i < this.cloudMesh.count; i++) {
      const cloud = this.cloudData[i];
      const sway = Math.sin(elapsed * 0.18 + cloud.phase) * 0.65 * drift;
      // Volcano smoke rises and wraps; puff clouds keep the legacy drift.
      const y = this.cloudSmoke && drift ? cloud.y + ((elapsed * 0.35 + cloud.phase) % 2.2) : cloud.y;
      dummy.position.set(cloud.x + sway, y, cloud.z);
      dummy.scale.set(cloud.sx, cloud.sy, cloud.sz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.cloudsDirty = !this.reducedMotion;
  }

  /** Animated prop parts (windmill blades, hologram, lantern flicker). */
  updateProps(elapsed) {
    if (!this.propSpinners || !this.propGroup?.visible) return;
    const t = this.reducedMotion ? 0 : elapsed;
    for (const spin of this.propSpinners) spin(t);
  }

  /** The world far below and the glow round the floating island (zero sim impact). */
  buildAtmosphere() {
    this.syncBelow();
    this.haloMaterial = null;
    this.haloMesh = null;
    if (tierRank(this.preset.tier) >= 1) {
      this.ensureHaloMesh();
    }
  }

  /** Floating island aura / cloud-ripple halo (medium & high tiers only). */
  ensureHaloMesh() {
    if (this.haloMesh || !this.environment || !this.biome) return;
    const skyBase = new THREE.Color(this.biome.sky);
    const haloRadius = Math.max(this.worldWidth, this.worldDepth) * 0.68;
    const haloGeo = new THREE.RingGeometry(0.18, 1.0, 48).rotateX(-Math.PI / 2);
    const haloColor = skyBase.clone().lerp(new THREE.Color('#ffffff'), 0.45);
    const haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: haloColor },
      },
      vertexShader: /* glsl */`
        varying vec2 vPos;
        void main() {
          vPos = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          float ripple = 0.5 + 0.5 * sin(r * 16.0 - uTime * 1.4);
          float band = smoothstep(0.28, 0.52, r) * (1.0 - smoothstep(0.72, 1.0, r));
          float alpha = band * (0.07 + 0.05 * ripple);
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.name = 'Floating island aura';
    haloMesh.position.y = -2.35;
    haloMesh.scale.set(haloRadius, 1, haloRadius * (this.worldDepth / Math.max(1, this.worldWidth)) * 1.05);
    haloMesh.visible = tierRank(this.preset.tier) >= 1;
    haloMesh.renderOrder = -2;
    this.haloMaterial = haloMat;
    this.haloMesh = haloMesh;
    this.environment.add(haloMesh);
  }

  /** Lightweight 4-slot shockwave ring pool separate from Effects/ParticleBudget. */
  setupShockwaves() {
    const mesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.75, 1.0, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false }),
      this.shockwaves.length,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 5;
    for (let i = 0; i < this.shockwaves.length; i++) mesh.setColorAt(i, this.shockwaveColor.set('#ffffff'));
    this.shockwaveMesh = mesh;
    this.levelRoot.add(mesh);
  }

  updateShockwaves(dt) {
    if (!this.shockwaveMesh) return;
    let active = 0;
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.duration) {
        sw.active = false;
        continue;
      }
      const p = sw.age / sw.duration;
      const eased = 1 - (1 - p) * (1 - p);
      const scale = 0.9 + eased * 1.75;
      this.shockwaveDummy.position.set(sw.x, 0.29 + p * 0.06, sw.z);
      this.shockwaveDummy.rotation.set(0, 0, 0);
      this.shockwaveDummy.scale.set(scale, 1, scale * (1 - p * 0.15));
      this.shockwaveDummy.updateMatrix();
      this.shockwaveMesh.setMatrixAt(active, this.shockwaveDummy.matrix);
      this.shockwaveMesh.setColorAt(active, sw.color);
      active++;
    }
    this.shockwaveMesh.count = active;
    if (active > 0) {
      this.shockwaveMesh.instanceMatrix.needsUpdate = true;
      if (this.shockwaveMesh.instanceColor) this.shockwaveMesh.instanceColor.needsUpdate = true;
    }
  }

  update(dt, elapsed, game, interaction = {}, view = null) {
    if (!this.level || !game) return;
    this.stepCameraTween(dt);
    // Damped micro camera-punch on capture (never mutates rig state).
    if (this.shakeTime > 0 && !this.reducedMotion && this.engine?.camera) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const falloff = this.shakeTime / this.shakeDuration;
      const mag = this.shakeStrength * falloff;
      const ox = Math.sin(elapsed * 65) * mag;
      const oy = Math.cos(elapsed * 52) * mag * 0.6;
      this.applyCamera();
      this.engine.camera.position.x += ox;
      this.engine.camera.position.y += oy;
      this.engine.camera.updateMatrixWorld();
    } else if (this.shakeStrength > 0 && this.shakeTime === 0) {
      this.shakeStrength = 0;
      this.applyCamera();
    }
    if (this.haloMaterial && !this.reducedMotion) this.haloMaterial.uniforms.uTime.value = elapsed;
    if (this.dragLineMaterial && this.dragGroup.visible) {
      this.dragLineMaterial.uniforms.uTime.value = this.reducedMotion ? 0 : elapsed;
      if (this.dragTargetRing?.visible) {
        const pulse = this.reducedMotion ? 1 : 1 + Math.sin(elapsed * 7.5) * 0.06;
        this.dragTargetRing.scale.setScalar(pulse);
      }
    }
    if (this.mode === 'menu' && this.levelRoot) {
      this.levelRoot.position.y = 0;
      this.levelRoot.rotation.y = 0;
    }
    this.fortBatch.setInteraction(interaction);
    this.fortBatch.sync(game.towers, dt, elapsed, game.rules);
    this.pathBatch.sync(this.linkObjects, game.streams, this.positions, elapsed, this.reducedMotion);
    this.cadetBatch.sync(game.groups, this.positions, elapsed, view);
    this.balloonFlights?.sync(game.groups, this.positions, elapsed, view, game.streams);
    this.cheering.update(dt);
    this.effects.update(dt);
    this.updateShockwaves(dt);
    this.updateClouds(elapsed);
    this.updateWeather(elapsed);
    this.updateProps(elapsed);
    if (this.featureUpdaters) {
      for (const update of this.featureUpdaters) update(elapsed, this.reducedMotion);
    }
    this.updateBalloon(elapsed);
    this.updateSpecialFeatures(elapsed, game.towers);
    if (this.mode === 'menu' && !this.reducedMotion) {
      this.levelRoot.position.y = Math.sin(elapsed * 0.72) * 0.11;
      this.levelRoot.rotation.y = Math.sin(elapsed * 0.2) * 0.045;
    } else {
      this.levelRoot.position.y = 0;
      this.levelRoot.rotation.y = 0;
    }
  }

  _projectFort(pos, y, out) {
    const camera = this.engine?.camera;
    const canvas = this.engine?.renderer?.domElement || this.engine?.canvas;
    if (!pos || !camera || (!this.engine?.canvasRect && !canvas)) { out.visible = false; return out; }
    const v = this._fortScreenVec || (this._fortScreenVec = new THREE.Vector3());
    v.set(pos.x, y, pos.z).project(camera);
    const rect = this.engine.canvasRect || this.engine.updateCanvasRect?.() || canvas.getBoundingClientRect();
    out.x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
    out.y = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
    const right = rect.right ?? (rect.left + rect.width);
    const bottom = rect.bottom ?? (rect.top + rect.height);
    out.visible = v.z > -1 && v.z < 1 && out.x >= rect.left && out.x <= right && out.y >= rect.top && out.y <= bottom;
    return out;
  }

  /**
   * CSS-pixel screen position of a fort's base (for HTML overlays such as the
   * tutorial ghost hand). Reuses one vector; returns a shared object — copy it
   * if you need to keep it.
   * @param {string} towerId
   * @returns {{x: number, y: number, visible: boolean}}
   */
  fortScreen(towerId) {
    const out = this._fortScreenOut || (this._fortScreenOut = { x: 0, y: 0, visible: false });
    const pos = this.positions.get(towerId);
    return this._projectFort(pos, pos ? (pos.y ?? 0.2) : 0.2, out);
  }

  /**
   * CSS-pixel screen position of a fort's 3D hit-sphere center
   * `(pos.x, PLATFORM_Y + topY * 0.5, pos.z)` for touch picking alignment.
   * Reuses one vector; returns a shared object — copy it if you need to keep it.
   * @param {string} towerId
   * @returns {{x: number, y: number, visible: boolean}}
   */
  fortHitScreen(towerId) {
    const out = this._fortHitScreenOut || (this._fortHitScreenOut = { x: 0, y: 0, visible: false });
    const pos = this.positions.get(towerId);
    const hitY = this.fortBatch?.hitCenterY?.(towerId);
    return this._projectFort(pos, hitY ?? (pos?.y ?? 0.2), out);
  }

  /** Small bounce on one fort (e.g. "not yours yet" feedback). */
  pulseFort(towerId) { this.fortBatch?.pulse(towerId); }

  capture(towerId, owner, celebrate = false) {
    const position = this.positions.get(towerId);
    if (!position) return;
    this.fortBatch.pulse(towerId);
    const burstPosition = position.clone();
    burstPosition.y = 1.1;
    this.effects.burst(burstPosition, owner, celebrate ? 44 : 26);
    if (!this.reducedMotion) {
      const sw = this.shockwaves[this.shockwaveCursor];
      this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaves.length;
      sw.active = true;
      sw.age = 0;
      sw.duration = celebrate ? 0.62 : 0.46;
      sw.x = position.x;
      sw.z = position.z;
      sw.color.set(ownerInfo(owner).light);
      this.shakeTime = this.shakeDuration;
      this.shakeStrength = celebrate ? 0.14 : 0.08;
    }
    if (celebrate && !this.reducedMotion) this.effects.confetti(new THREE.Vector3(0, 0, 0), 160);
  }

  clash(fromId, toId, progress, ownerA, ownerB) {
    if (this.reducedMotion || !this.effects) return;
    const a = this.positions.get(fromId);
    const b = this.positions.get(toId);
    if (!a || !b) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz);
    const point = new THREE.Vector3().lerpVectors(a, b, progress);
    if (L >= 3.4) {
      const fortX = [];
      const fortZ = [];
      let skipA = -1;
      let skipB = -1;
      let idx = 0;
      for (const [id, p] of this.positions) {
        if (id === fromId) skipA = idx;
        if (id === toId) skipB = idx;
        fortX.push(p.x);
        fortZ.push(p.z);
        idx++;
      }
      const curve = lookupRoadCurve(this.roadCurves, fromId, toId)
        || linkCurveParams(fromId, toId, a.x, a.z, b.x, b.z, fortX, fortZ, idx, skipA, skipB);
      const off = evalLinkCurve(curve.arc, curve.sWave, progress);
      point.x += (dz / L) * off;
      point.z -= (dx / L) * off;
    }
    point.y = 0.55;
    this.effects.burst(point, ownerA, 5);
    this.effects.burst(point, ownerB, 4);
  }

  tierUp(towerId, tier = 2) {
    const position = this.positions.get(towerId);
    if (!position) return;
    this.fortBatch?.pulse(towerId);
    if (this.reducedMotion) return;
    const burstPosition = position.clone();
    burstPosition.y = 1.4;
    this.effects?.burst(burstPosition, 'player', tier >= 3 ? 20 : 14);
    const sw = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaves.length;
    sw.active = true;
    sw.age = 0;
    sw.duration = 0.52;
    sw.x = position.x;
    sw.z = position.z;
    sw.color.set('#f6c94c');
  }

  /** The win: confetti, and the child's forts cheer one by one from where it was decided. */
  celebrate(towers = [], fromId = null) {
    if (this.reducedMotion) return;
    this.effects?.confetti(new THREE.Vector3(0, 0, 0), 160);
    this.cheering.start(cheerOrder(towers, this.positions, fromId));
  }

  /** One fort of that row: its house springs up in a burst with a gold ring. */
  hop(towerId) {
    this.tierUp(towerId, 3);
  }

  /**
   * Landmarks for special strategic mechanics:
   * - River bridges and secret-tunnel hills are part of the merged road mesh
   *   (road-mesh.js) and the creek is the water mesh (buildWater): a bridge only
   *   ever exists where a road really crosses water, never as a free-standing prop.
   * - Balloon Treehouses (`level.balloonIds`) get a tethered balloon + windsock
   *   marker (BalloonFort.js). Air-route balloons live in animals/BalloonFlightBatch.js.
   */
  buildSpecialFeatures() {
    this.balloonForts?.dispose();
    this.balloonForts = null;
    this.specialGroup = new THREE.Group();
    this.levelRoot.add(this.specialGroup);
    const balloonIds = Array.isArray(this.level.balloonIds) ? this.level.balloonIds : [];
    if (!balloonIds.length) return;
    this.balloonForts = new BalloonFortBatch(this.specialGroup, Math.max(2, balloonIds.length));
    this.balloonForts.setReducedMotion(this.reducedMotion);
    this.balloonForts.load(balloonIds, this.positions);
    if (this.preset) this.balloonForts.setQuality(this.preset);
  }

  updateSpecialFeatures(elapsed, towers) {
    this.water?.update(elapsed, this.reducedMotion);
    this.balloonForts?.sync(towers, elapsed);
  }

  hitTest(raycaster) { return this.fortBatch?.hitTest(raycaster) || null; }
  groundPoint(raycaster, target) { return raycaster.ray.intersectPlane(this.groundPlane, target); }

  setDrag(active, fromId = null, point = null, snapTargetId = null) {
    const snappedPos = snapTargetId ? this.positions.get(snapTargetId) : null;
    const endPoint = snappedPos || point;
    this.dragGroup.visible = active && Boolean(fromId && endPoint);
    this.dragSnapId = this.dragGroup.visible && snappedPos ? snapTargetId : null;
    if (!this.dragGroup.visible) {
      if (this.dragTargetRing) this.dragTargetRing.visible = false;
      this.balloonFlights?.clearPlan();
      return;
    }
    const start = this.positions.get(fromId);
    if (!start) { this.dragGroup.visible = false; this.balloonFlights?.clearPlan(); return; }
    // Balloon Treehouses fly: show a dashed sky arc instead of the straight ground guide.
    const airDrag = Boolean(this.balloonFlights && this.level?.balloonIds?.includes(fromId));
    if (airDrag) this.balloonFlights.setPlan(start, endPoint);
    else this.balloonFlights?.clearPlan();
    this.dragDirection.subVectors(endPoint, start).setY(0);
    const length = this.dragDirection.length();
    if (length < 0.01) { this.dragGroup.visible = false; return; }
    this.dragDirection.normalize();
    this.dragMiddle.addVectors(start, endPoint).multiplyScalar(0.5);
    this.dragMiddle.y = 0.65;
    this.dragQuaternion.setFromUnitVectors(UP, this.dragDirection);
    this.dragLine.position.copy(this.dragMiddle);
    this.dragLine.quaternion.copy(this.dragQuaternion);
    this.dragLine.scale.set(1, length, 1);
    this.dragLine.visible = !airDrag;
    this.dragDot.position.copy(endPoint);
    this.dragDot.position.y = 0.65;
    if (this.dragLineMaterial) {
      this.dragLineMaterial.uniforms.uLength.value = length;
      this.dragLineMaterial.uniforms.uSnapped.value = snappedPos ? 1 : 0;
    }
    if (this.dragDotMaterial) this.dragDotMaterial.color.set(snappedPos ? '#19e6d2' : '#fff3a6');
    if (this.dragTargetRing) {
      this.dragTargetRing.visible = Boolean(snappedPos);
      if (snappedPos) {
        this.dragTargetRing.position.set(snappedPos.x, 0.17, snappedPos.z);
        this.dragTargetRingMaterial?.color.set('#19e6d2');
      }
    }
  }

  isLowGameScreen() { return this.mode === 'game' && this.height <= LOW_SCREEN_HEIGHT && this.width / this.height >= PORTRAIT_ASPECT; }

  // Recomputes the fitted frustum for the default pose of the current mode.
  // The rig state is preserved so resizes keep the player's camera.
  computeBaseFit() {
    if (!this.level || !this.width || !this.height) return;
    const camera = this.engine.camera;
    const aspect = this.width / this.height;
    const portraitGame = this.mode === 'game' && aspect < PORTRAIT_ASPECT;
    const fitBetweenBars = portraitGame || this.isLowGameScreen();
    if (this.mode === 'menu') camera.position.set(MENU_CAMERA_POS.x, MENU_CAMERA_POS.y, MENU_CAMERA_POS.z);
    else if (fitBetweenBars) {
      // Look straight down the island's long axis from a higher elevation so the
      // tall portrait safe area is filled instead of a wide letterbox. The distance
      // matches the landscape game pose so fog and shadows are unchanged.
      const distance = Math.hypot(GAME_CAMERA_POS.x, GAME_CAMERA_POS.y - LOOK_Y, GAME_CAMERA_POS.z);
      camera.position.set(0, LOOK_Y + Math.sin(PORTRAIT_PITCH) * distance, Math.cos(PORTRAIT_PITCH) * distance);
    } else camera.position.set(GAME_CAMERA_POS.x, GAME_CAMERA_POS.y, GAME_CAMERA_POS.z);
    camera.lookAt(this.baseTarget);
    camera.updateMatrixWorld();
    let minX, maxX, minY, maxY, viewWidth, viewHeight, centerX, centerY;
    if (fitBetweenBars) {
      // On a low screen the rock under the island may hang behind the bars: the board gets its height.
      ({ minX, maxX, minY, maxY } = this.portraitContentBounds(camera, portraitGame));
      const insets = this.measureSafeInsets();
      const safeW = Math.max(160, this.width - insets.left - insets.right);
      const safeH = Math.max(160, this.height - insets.top - insets.bottom);
      const pxPerWorld = Math.min(safeW / ((maxX - minX) * PORTRAIT_PAD), safeH / ((maxY - minY) * PORTRAIT_PAD));
      viewWidth = this.width / pxPerWorld;
      viewHeight = this.height / pxPerWorld;
      // Place the content center on the safe-area center, not the viewport center.
      const ndcX = ((insets.left + safeW / 2) / this.width) * 2 - 1;
      const ndcY = 1 - ((insets.top + safeH / 2) / this.height) * 2;
      centerX = (minX + maxX) / 2 - ndcX * viewWidth * 0.5;
      centerY = (minY + maxY) / 2 - ndcY * viewHeight * 0.5;
      this.scheduleChromeRefit(insets);
    } else {
      // Frame the generated island: coast outline (+ islets) pushed out by the old 1.4 breathing
      // room, at the old box heights (-2.6 underside … 4.6 landmarks/labels). Fitting the outline
      // instead of its bounding box stops rounded coasts from wasting screen space.
      const bounds = this.islandBounds();
      this.cameraBox.min.set(bounds.minX - 1.4, -2.6, bounds.minZ - 1.4);
      this.cameraBox.max.set(bounds.maxX + 1.4, 4.6, bounds.maxZ + 1.4);
      minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity;
      for (const point of this.islandFitPoints(1.4)) {
        for (const y of [this.cameraBox.min.y, this.cameraBox.max.y]) {
          this.cameraCorner.set(point.x, y, point.z).applyMatrix4(camera.matrixWorldInverse);
          minX = Math.min(minX, this.cameraCorner.x);
          maxX = Math.max(maxX, this.cameraCorner.x);
          minY = Math.min(minY, this.cameraCorner.y);
          maxY = Math.max(maxY, this.cameraCorner.y);
        }
      }
      const padding = this.mode === 'menu' ? 1.22 : 1.17;
      viewWidth = (maxX - minX) * padding;
      viewHeight = (maxY - minY) * padding;
      if (viewWidth / viewHeight < aspect) viewWidth = viewHeight * aspect;
      else viewHeight = viewWidth / aspect;
      centerX = (minX + maxX) / 2;
      centerY = (minY + maxY) / 2;
      const offsetX = this.mode === 'menu' && this.width > 900 ? 0.34 : 0;
      const offsetY = this.mode === 'menu' && this.width < 700 ? -0.12 : 0;
      centerX -= offsetX * viewWidth * 0.5;
      centerY -= offsetY * viewHeight * 0.5;
    }
    this.baseView = { width: viewWidth, height: viewHeight, centerX, centerY };
    this.camOffset.copy(camera.position).sub(this.baseTarget);
    this.baseDistance = this.camOffset.length() || 1;
    this.baseYaw = Math.atan2(this.camOffset.x, this.camOffset.z);
    this.basePitch = Math.asin(Math.min(1, Math.max(-1, this.camOffset.y / this.baseDistance)));
    if (!this.rig) this.resetRig();
  }

  // Screen-space labels are positioned and clamped in CSS pixels. Feeding their
  // world-space layout back into the portrait camera fit creates a feedback loop,
  // so only the fort top contributes on that route. Legacy layouts retain their
  // live extents and the exported constants remain the pre-sync fallback.
  labelFitExtents() {
    const labels = this.fortBatch?.labelBatch;
    if (labels?.usesScreenSpacePlacement) {
      return { anchorY: FORT_TOP_Y, halfW: 0, viewH: 0 };
    }
    const layout = labels?.layout;
    if (layout && layout.size) {
      let anchorY = 0, halfW = 0, viewH = 0;
      for (const l of layout.values()) {
        anchorY = Math.max(anchorY, l.bottomY);
        halfW = Math.max(halfW, l.width / 2);
        viewH = Math.max(viewH, l.quadH / 2);
      }
      return { anchorY: anchorY + 0.15, halfW: halfW + 0.15, viewH: viewH + 0.28 };
    }
    return { anchorY: LABEL_ANCHOR_Y, halfW: LABEL_HALF_W, viewH: LABEL_VIEW_H };
  }

  /** Coast/islet outline points pushed out by `pad`; four box corners before an island exists. */
  islandFitPoints(pad) {
    if (this.island) return this.island.fitPoints(pad);
    const b = this.islandBounds();
    return [
      { x: b.minX - pad, z: b.minZ - pad }, { x: b.maxX + pad, z: b.minZ - pad },
      { x: b.minX - pad, z: b.maxZ + pad }, { x: b.maxX + pad, z: b.maxZ + pad },
    ];
  }

  /** XZ bounds of the generated island; the legacy rectangle before one exists. */
  islandBounds() {
    if (this.island) return this.island.bounds;
    const hw = this.worldWidth / 2 + ISLAND_EDGE;
    const hd = this.worldDepth / 2 + ISLAND_EDGE;
    return { minX: -hw, maxX: hw, minZ: -hd, maxZ: hd };
  }

  portraitContentBounds(camera, withUnderside = true) {
    const bottomY = this.islandStats ? this.islandStats.bottomY : ISLAND_BOTTOM_Y;
    const labelExtents = this.labelFitExtents();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const accumulate = (x, y, z, dx = 0, dy = 0) => {
      this.cameraCorner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      minX = Math.min(minX, this.cameraCorner.x - dx);
      maxX = Math.max(maxX, this.cameraCorner.x + dx);
      minY = Math.min(minY, this.cameraCorner.y - dy);
      maxY = Math.max(maxY, this.cameraCorner.y + dy);
    };
    for (const point of this.islandFitPoints(0.35)) {
      if (withUnderside) accumulate(point.x, bottomY, point.z);
      accumulate(point.x, 0.2, point.z);
    }
    for (const position of this.positions.values()) {
      accumulate(position.x, 0.2, position.z);
      accumulate(position.x, FORT_TOP_Y, position.z);
      accumulate(position.x, labelExtents.anchorY, position.z, labelExtents.halfW, labelExtents.viewH);
    }
    return { minX, maxX, minY, maxY };
  }

  // Pip's folded card and the sandglass above it stand in a bottom corner of a phone on its side.
  insetFoldedCoach(insets) {
    if (!this.isLowGameScreen()) return;
    const card = document.querySelector?.('body.coach-folded .coach-card:not(.coach-hint)')?.getBoundingClientRect();
    if (!card?.width) return;
    if (card.left + card.width / 2 < this.width / 2) insets.left = Math.max(insets.left, card.right);
    else insets.right = Math.max(insets.right, this.width - card.left);
  }

  // The interface is put up after the level loads: a phone on its side measures it again.
  refitChrome() { if (this.level && this.isLowGameScreen()) this.fitCamera(); }

  // Safe area between the game chrome, in CSS pixels. All zero when the DOM is
  // unavailable (node tests) or the chrome has not been laid out yet. The camera
  // keeps the forts clear of Pip's folded card; the numbers only avoid the card itself.
  measureSafeInsets({ foldedCoach = true } = {}) {
    const insets = { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return insets;
    try {
      const hud = document.getElementById('game-hud')?.getBoundingClientRect();
      if (hud?.height) insets.top = Math.max(0, hud.bottom);
      const bottom = document.getElementById('game-bottom')?.getBoundingClientRect();
      if (bottom?.height) insets.bottom = Math.max(0, this.height - bottom.top);
      const controls = document.getElementById('camera-controls');
      const controlsRect = controls?.getBoundingClientRect();
      if (controlsRect?.width && typeof getComputedStyle === 'function' && getComputedStyle(controls).display !== 'none') {
        if (controlsRect.left + controlsRect.width / 2 < this.width / 2) {
          insets.left = Math.max(0, controlsRect.right ?? (controlsRect.left + controlsRect.width));
        } else {
          insets.right = Math.max(0, this.width - controlsRect.left);
        }
      }
      if (foldedCoach) this.insetFoldedCoach(insets);
    } catch { /* Chrome not measurable: fall back to the full viewport. */ }
    return insets;
  }

  // loadLevel() runs before the UI shows the game chrome, so the first portrait
  // fit can measure zero insets. Re-fit once on the next frame, when the HUD,
  // coach card and camera buttons have been laid out.
  scheduleChromeRefit(insets) {
    if (insets.top || insets.right || insets.bottom || insets.left || this.chromeRefitScheduled) return;
    if (typeof requestAnimationFrame !== 'function') return;
    this.chromeRefitScheduled = true;
    requestAnimationFrame(() => {
      this.chromeRefitScheduled = false;
      if (this.mode === 'game' && this.level) this.fitCamera();
    });
  }

  resetRig() {
    this.rig = { yaw: this.baseYaw, pitch: this.basePitch, zoom: 1, panX: 0, panZ: 0 };
  }

  // Applies the rig to the orthographic camera. Always refreshes matrixWorld and
  // the projection matrix so raycasting (fort hits, ground points) stays exact.
  applyCamera() {
    const camera = this.engine.camera;
    const rig = this.rig;
    if (!camera || !rig || !this.baseView) return;
    rig.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, rig.pitch));
    rig.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rig.zoom));
    const limitX = this.worldWidth / 2 + PAN_MARGIN;
    const limitZ = this.worldDepth / 2 + PAN_MARGIN;
    rig.panX = Math.min(limitX, Math.max(-limitX, rig.panX));
    rig.panZ = Math.min(limitZ, Math.max(-limitZ, rig.panZ));
    const cosPitch = Math.cos(rig.pitch);
    this.camTarget.set(rig.panX, LOOK_Y, rig.panZ);
    this.camOffset.set(Math.sin(rig.yaw) * cosPitch, Math.sin(rig.pitch), Math.cos(rig.yaw) * cosPitch).multiplyScalar(this.baseDistance);
    camera.position.copy(this.camTarget).add(this.camOffset);
    camera.lookAt(this.camTarget);
    camera.updateMatrixWorld();
    const viewWidth = this.baseView.width / rig.zoom;
    const viewHeight = this.baseView.height / rig.zoom;
    camera.left = this.baseView.centerX - viewWidth / 2;
    camera.right = this.baseView.centerX + viewWidth / 2;
    camera.top = this.baseView.centerY + viewHeight / 2;
    camera.bottom = this.baseView.centerY - viewHeight / 2;
    camera.updateProjectionMatrix();
  }

  fitCamera() {
    this.computeBaseFit();
    this.applyCamera();
  }

  // Snaps or tweens back to the fitted default view for the current mode.
  resetCamera(animate = false) {
    this.computeBaseFit();
    if (!this.rig) return;
    if (animate && !this.reducedMotion) {
      this.camTween = { t: 0, from: { ...this.rig } };
    } else {
      this.camTween = null;
      this.resetRig();
      this.applyCamera();
    }
  }

  stepCameraTween(dt) {
    const tween = this.camTween;
    if (!tween || !this.rig) return;
    tween.t = Math.min(1, tween.t + dt / RESET_TWEEN_SECONDS);
    const k = tween.t * tween.t * (3 - 2 * tween.t); // smoothstep
    const rig = this.rig;
    rig.yaw = tween.from.yaw + angleDelta(tween.from.yaw, this.baseYaw) * k;
    rig.pitch = tween.from.pitch + (this.basePitch - tween.from.pitch) * k;
    rig.zoom = tween.from.zoom + (1 - tween.from.zoom) * k;
    rig.panX = tween.from.panX * (1 - k);
    rig.panZ = tween.from.panZ * (1 - k);
    this.applyCamera();
    if (tween.t >= 1) this.camTween = null;
  }

  // Grab-metaphor pan in CSS pixels: the world follows the pointer.
  panByScreen(dx, dy) {
    if (!this.rig || !this.baseView || !this.width || !this.height) return;
    const viewWidth = this.baseView.width / this.rig.zoom;
    const viewHeight = this.baseView.height / this.rig.zoom;
    const perX = viewWidth / this.width;
    const perY = viewHeight / this.height / Math.max(0.35, Math.sin(this.rig.pitch));
    this.panWorld(-dx * perX, dy * perY);
  }

  // Pan in world units along the camera-relative ground axes.
  panWorld(right, away) {
    if (!this.rig) return;
    this.camTween = null;
    const yaw = this.rig.yaw;
    this.rig.panX += right * Math.cos(yaw) - away * Math.sin(yaw);
    this.rig.panZ += -right * Math.sin(yaw) - away * Math.cos(yaw);
    this.applyCamera();
  }

  /**
   * Orbit the camera. With a screen anchor (canvas css px) the ground point
   * under the anchor stays put, so a two-finger twist turns the map around the
   * fingers instead of sliding it out from under them.
   */
  rotateBy(yawDelta, pitchDelta, anchorX, anchorY) {
    if (!this.rig) return;
    this.camTween = null;
    const camera = this.engine?.camera;
    const anchored = Number.isFinite(anchorX) && Number.isFinite(anchorY) && camera && this.width && this.height;
    let hit = null;
    if (anchored) {
      const scratch = this._rotateScratch || (this._rotateScratch = {
        ray: new THREE.Raycaster(), ndc: new THREE.Vector2(), point: new THREE.Vector3(),
      });
      scratch.ndc.set((anchorX / this.width) * 2 - 1, -(anchorY / this.height) * 2 + 1);
      scratch.ray.setFromCamera(scratch.ndc, camera);
      hit = scratch.ray.ray.intersectPlane(this.groundPlane, scratch.point);
    }
    this.rig.yaw += yawDelta;
    this.rig.pitch += pitchDelta;
    this.applyCamera();
    if (!hit) return;
    camera.updateMatrixWorld();
    hit.project(camera);
    this.panByScreen(anchorX - (hit.x * 0.5 + 0.5) * this.width, anchorY - (-hit.y * 0.5 + 0.5) * this.height);
  }

  zoomBy(factor, anchorX, anchorY) {
    if (!this.rig) return;
    this.camTween = null;
    const prevZoom = this.rig.zoom;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prevZoom * factor));
    this.rig.zoom = nextZoom;
    if (Number.isFinite(anchorX) && Number.isFinite(anchorY) && this.baseView && this.width && this.height && prevZoom > 0) {
      const ratio = nextZoom / prevZoom;
      if (ratio !== 1) {
        const offsetX = anchorX - this.width / 2;
        const offsetY = anchorY - this.height / 2;
        this.panByScreen(-offsetX * (ratio - 1), -offsetY * (ratio - 1));
        return;
      }
    }
    this.applyCamera();
  }

  refreshAfterContextRestore(sim = null, interaction = {}, view = null, elapsed = 0) {
    const markTexture = (tex) => { if (tex?.isTexture) tex.needsUpdate = true; };
    this.root.traverse((obj) => {
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
      for (const mat of mats) {
        for (const key of ['map', 'alphaMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'aoMap']) {
          markTexture(mat[key]);
        }
        if (mat.uniforms) {
          for (const uniform of Object.values(mat.uniforms)) markTexture(uniform?.value);
        }
      }
    });
    if (this.engine?.renderer?.shadowMap) this.engine.renderer.shadowMap.needsUpdate = true;
    if (this.biome) {
      this.engine.setEnvironment(this.biome.sky);
      if (this.engine.scene.fog) this.engine.scene.fog.color.set(this.biome.fog);
    }
    this.applyCamera();
    if (sim) this.update(0, elapsed, sim, interaction, view);
  }

  dispose() {
    this.clearLevel();
    disposeObject(this.dragGroup);
    disposeTextureCache();
    this.root.removeFromParent();
    this.engine.scene.remove(this.hemi, this.sun, this.fill, this.accent);
  }
}

function indexColor(id) {
  return ['#ff8f80', '#fff3a6', '#d7c5ff', '#ffffff'][id % 4];
}
