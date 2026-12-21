import * as THREE from 'three';
import { disposeObject } from '../../engine/Entity.js';
import { ownerInfo } from '../palette.js';
import {
  ANIMAL_VARIANTS,
  createCadetGeometries,
  createCadetMaterials,
  createHabitatGeometries,
  resolveVariantIndex,
  variantIndexFor,
} from './animal-variants.js';
import {
  CADET_GROUND_Y,
  CADET_BOB_MAX,
  MAX_MARCH_ROCK,
  CLEARANCE_MARGIN,
  VISIBILITY_FLOOR,
  clearanceRegistry,
  clearanceSourcesInstalled,
  configureClearanceSources,
  fortCirclesForVariant,
  cadetBands,
  bandsMaxRadius,
  bandsMaxHeight,
  cadetBandOverride,
  deriveHabitatBands,
  fullScaleInset,
  clearanceScaleAt,
  fortReach,
} from './cadet-spatial.js';
import {
  LANE_PATTERN,
  LANE_SPACING,
  buildFallbackRoad,
  roadKey,
  roadMatches,
  sampleRoad,
} from '../board/road-curves.js';
import { UNDERGROUND_Y, undergroundHop, undergroundScale } from '../board/road-grade.js';
import { collectRenderGroups, resolveRenderProgress } from '../render-interpolation.js';

const GROUND_Y = CADET_GROUND_Y; // foot height above the positions-map plane (0.14)
const BOB_HEIGHT = CADET_BOB_MAX; // legacy bob amplitude (default writer only)
const MARCH_ROCK = MAX_MARCH_ROCK; // legacy rock amplitude (default writer only)
const MIN_VISIBLE_SCALE = 0.02; // below this a cadet is sub-pixel: skip the instance
const LANE_TAPER = 0.5; // world units over which lane offset eases in/out at the forts
const MAX_TRIM_FRACTION = 0.48; // per-side trim cap: the rendered segment never inverts

// ---------------------------------------------------------------------------
// One-time clearance source configuration. CadetBatch owns the imports of the
// habitat geometry factory; it derives the clearance circles once, disposes
// the source geometries, and installs the derived data into cadet-spatial's
// registry so PathBatch and tests share the same model.
// ---------------------------------------------------------------------------
function ensureClearanceSources() {
  if (clearanceSourcesInstalled()) return;
  const circles = [];
  const tops = [];
  for (const variant of ANIMAL_VARIANTS) {
    const { structure, accent } = createHabitatGeometries(variant.id);
    tops.push(structure.boundingBox.max.y);
    circles.push(deriveHabitatBands([structure, accent]));
    structure.dispose();
    accent.dispose();
  }
  configureClearanceSources({
    habitatCirclesFor: (index) => circles[index],
    topYFor: (index) => tops[index],
  });
}

/**
 * Marching animal cadets, instanced per habitat variant.
 *
 * Every cadet's silhouette matches the animal of the tower it marched from
 * (squirrel with curled tail, hedgehog with spines, fox with pointed ears/snout/
 * tail, rabbit with long ears, owl with facial disks/wings). Owner color rides
 * on the white-painted accent geometry (scarf + headwear) via instanceColor, so
 * fur stays natural and matte (high roughness, no emissive/additive glow).
 *
 * Draw calls: 2 per variant with marchers on screen (body + accent), 10 max,
 * independent of army size; empty variants are hidden. Geometries and materials
 * are built once in the constructor — sync() only writes matrices/colors.
 *
 * CLIPPING-FREE MARCHING (visual only; simulation untouched):
 *   group.progress still maps each cadet along its link exactly as before, but
 *   the RENDERED march is trimmed to the segment between the source and target
 *   clearance zones (fullScaleInset, direction- and height/shape-aware) and a
 *   per-position scale cap (clearanceScaleAt) guarantees the cadet's banded
 *   bounding circles never intersect any fort circle — source, target or
 *   intermediate. On ordinary links the cap is exactly 1 (full size) everywhere
 *   on the trimmed segment; on short links or when passing a third fort it dips
 *   to a partial, still-visible scale. Zero/near-zero instances are skipped.
 *   When no trim cap binds, both ends use the same inset, so the geometric
 *   midpoint at progress 0.5 is preserved exactly. See cadet-spatial.js for the
 *   model, the safety margin (CLEARANCE_MARGIN = 0.08) and the furniture
 *   vertical-separation guarantee (road/overlay/arrow tops stay below every
 *   cadet vertex at any scale).
 *
 * ANIMATION-READY POSE API (for the animal-motion/animal-rig agent):
 *   - computePoses(groups, positions, elapsed) fills this.poses[0..poseCount)
 *     with per-cadet pose records (pooled, reused — treat as read-only):
 *       { groupIndex, group, variantIndex, variantId, animal, owner,
 *         x, y, z, groundY, heading, forwardX, forwardZ,
 *         progress, distance, segmentDistance, segmentLength, linkLength,
 *         insetA, insetB, speed, scale, phase, slot,
 *         maxHeight, clearanceRadius, footOffsetY }
 *     x/y/z is the rig ROOT anchor (y == groundY, motion adds bob).
 *     progress is the clamped simulation progress (never modified). distance is
 *     world units along the link from the source center; segmentDistance along
 *     the rendered segment; speed is world units/sec along the segment
 *     (delta-derived, 0 on first sight). scale is the clearance cap.
 *     footOffsetY (>= 0) is the root lift that keeps the lowest vertex at or
 *     above groundY for geometry whose origin is NOT at its feet: place the
 *     root at groundY + footOffsetY * scale. It is derived from the registered
 *     clearance bands (lowest h0, incl. rock-tilt swing), so it always matches
 *     the silhouette the clearance guarantee covers. Legacy cadet geometry has
 *     its origin at the feet, so footOffsetY is 0 there.
 *   - sync() = computePoses() + writePoses(). writePoses() delegates each pose
 *     to this.poseWriter(pose, variant, batch) when set, else to the legacy
 *     bob/rock writer (writeLegacyPose). Low-level helper:
 *     batch.writeMatrix(mesh, index, x, y, z, heading, rock, scale).
 *   - setPoseWriter(fn | null) installs a custom writer.
 *   COUPLING RULES for articulated rigs (do not break clipping guarantees):
 *     1. Keep the root at pose.x/pose.z on the rendered segment; articulate in
 *        local space only. Any limb swing must keep every vertex within
 *        pose.clearanceRadius * pose.scale horizontally of the root (register
 *        wider silhouettes via registerCadetBands(variantId, bands)).
 *     2. Multiply the whole rig by pose.scale (uniform); never replace it.
 *     3. Feet stay at or above pose.groundY (bob may only raise): furniture
 *        tops are below CADET_ORIGIN_Y, so this keeps the road/overlay/arrow
 *        separation guarantee. Root y may range
 *        [groundY + footOffsetY * scale, groundY + footOffsetY * scale + CADET_BOB_MAX].
 *        Rig geometry that dips below its own origin (min local y < 0) MUST
 *        apply the footOffsetY lift, otherwise its feet sink through roads and
 *        stream overlays (measured: rabbit rig min y = -0.075 sinks 0.05 below
 *        the road top at scale 1).
 *     4. Heading changes are safe (yaw preserves the horizontal radius).
 *     5. Drive gait phase from pose.distance / pose.speed (deterministic), not
 *        from wall-clock, so replays stay deterministic.
 *   A rig agent that renders its own meshes should call computePoses() itself
 *   (it never touches GPU buffers) and hide this.group.
 *
 * API compatible with BoardScene: constructor(parent, maxCadets), attach(parent),
 * sync(groups, positions, elapsed), reducedMotion, dispose().
 *
 * Variant derivation for a group (deterministic, no Math.random), in order:
 *   1. group.variant — optional per-group override (index, id, animal or pair)
 *   2. this.towerVariants.get(group.from) — optional explicit per-tower map
 *   3. variantIndexFor(group.from, this.levelId) — hash fallback, cached per
 *      tower id; works with today's BoardScene calls completely unchanged.
 * Fort habitat circles use the same per-tower derivation (without the group
 * override), mirroring FortBatch.variantIndexForTower exactly.
 *
 * Optional BoardScene integration (NOT required — the fallback above is active
 * by default; owned by the BoardScene agent, documented here for them):
 *   this.cadetBatch.setLevelContext(level.id);                            // per-level salt
 *   this.cadetBatch.setLevelContext(level.id, new Map([['p1', 'owl']]));  // explicit per-tower
 * Call with the SAME arguments on fortBatch and cadetBatch so fort habitat and
 * marching cadets always match (and the clearance circles follow the habitat).
 */
export class CadetBatch {
  constructor(parent, maxCadets = 160, renderList = null, options = {}) {
    if (renderList !== null && !Array.isArray(renderList)) {
      throw new TypeError('CadetBatch: renderList must be a caller-owned Array or null');
    }
    this.maxCadets = maxCadets;
    this.headless = Boolean(options?.headless);
    // Presentation-only pool. The caller may share/reuse this exact array;
    // computePoses only clears/refills it and never clones group objects.
    this.renderList = renderList || [];
    this.group = new THREE.Group();
    this.group.name = 'Instanced marching animal cadets';
    parent.add(this.group);
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.reducedMotion = false;
    this.levelId = 0;
    this.towerVariants = null;
    this.variantCache = new Map();
    this.linkInsetCache = new Map();
    this.materials = this.headless ? null : createCadetMaterials();

    // Animation-ready pose pipeline state.
    this.poses = []; // pooled pose records, reused every frame
    this.poseCount = 0;
    this.poseWriter = null; // optional custom writer(pose, variant, batch)
    this.motion = new WeakMap(); // group -> { progress, elapsed } for speed deltas

    // Road following: one shared RoadCurve per link (see board/road-curves.js).
    this.roadCurves = null; // Map(key -> RoadCurve) installed by BoardScene
    this.roadVersion = 0; // bumped when the network changes (drops cached lookups)
    this.groupRoad = new WeakMap(); // group -> { road, reversed, lane, version }
    this.fallbackRoads = new Map(); // key -> RoadCurve for links missing in the network
    this.laneCounters = new Map(); // directed link key -> next lane slot
    this.roadSample = { x: 0, z: 0, tx: 0, tz: 1 }; // reused sampler output

    // Fort clearance state (rebuilt per sync from the positions map).
    this.fortX = new Float32Array(16);
    this.fortZ = new Float32Array(16);
    this.fortVariant = new Int8Array(16);
    this.fortCirclesList = new Array(16);
    this.fortIndex = new Map();
    this.fortCount = 0;
    this.nearCircles = new Array(16);
    this.nearX = new Float32Array(16);
    this.nearZ = new Float32Array(16);

    ensureClearanceSources();
    this.derivedVersion = -1;
    this.fortCircles = [];
    this.reachTable = [];

    this.variants = ANIMAL_VARIANTS.map((variant) => {
      let bodyMesh = null;
      let accentMesh = null;
      if (!this.headless) {
        const { body, accent } = createCadetGeometries(variant.id);
        bodyMesh = this.make(body, this.materials.body, maxCadets, false);
        accentMesh = this.make(accent, this.materials.accent, maxCadets, true);
      }
      return {
        id: variant.id,
        animal: variant.animal,
        body: bodyMesh,
        accent: accentMesh,
        count: 0,
        bands: null, // height-banded bounding circles (clearance + rig envelope)
        radius: 0, // conservative horizontal radius at scale 1
        maxHeight: 0, // height envelope at scale 1
        footOffsetY: 0, // root lift so the lowest vertex stays at/above groundY
      };
    });
    this.rebuildDerived();
  }

  make(geometry, material, count, colors) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    if (colors) for (let i = 0; i < count; i++) mesh.setColorAt(i, this.color.set('#ffffff'));
    this.group.add(mesh);
    return mesh;
  }

  attach(parent) { parent.add(this.group); }

  /**
   * Optional integration hook: salt the deterministic derivation with a level id
   * and/or pin specific towers to variants (Map of towerId -> index/id/animal/pair).
   * Clears the derivation cache. Call with the same arguments on FortBatch.
   * Never required for correct rendering.
   */
  setLevelContext(levelId = 0, towerVariants = null) {
    this.levelId = levelId;
    this.towerVariants = towerVariants;
    this.variantCache.clear();
    this.linkInsetCache.clear();
  }

  /** Install solved non-overlapping curves so marching animals match the exact roads. */
  setRoadCurves(roadCurves) {
    this.roadCurves = roadCurves || null;
    this.roadVersion++;
    this.fallbackRoads.clear();
    this.linkInsetCache.clear();
  }

  /**
   * Road + stable lane for one group (cached per group object; allocation only
   * when a group is first seen or the road network changed). Falls back to a
   * legacy-parameter curve (cached) when the network lacks the link or is stale.
   */
  roadInfoFor(group, a, b) {
    let info = this.groupRoad.get(group);
    if (info && info.version === this.roadVersion && roadMatches(info.road, a, b, info.reversed)) return info;
    const key = roadKey(group.from, group.to);
    const reversed = String(group.from) > String(group.to);
    let road = this.roadCurves ? this.roadCurves.get(key) : null;
    if (!road || !roadMatches(road, a, b, reversed)) {
      road = this.fallbackRoads.get(key);
      if (!road || !roadMatches(road, a, b, reversed)) {
        const skipA = this.fortIndex.has(group.from) ? this.fortIndex.get(group.from) : -1;
        const skipB = this.fortIndex.has(group.to) ? this.fortIndex.get(group.to) : -1;
        road = buildFallbackRoad(group.from, group.to, a, b, {
          x: this.fortX, z: this.fortZ, count: this.fortCount, skipA, skipB,
        });
        this.fallbackRoads.set(key, road);
      }
    }
    if (!info) {
      // Stable lane: dispatch order per directed link, centre lane first.
      const dirKey = `${group.from}>${group.to}`;
      const slot = this.laneCounters.get(dirKey) || 0;
      this.laneCounters.set(dirKey, slot + 1);
      info = { road, reversed, lane: LANE_PATTERN[slot % LANE_PATTERN.length], version: this.roadVersion };
      this.groupRoad.set(group, info);
    } else {
      info.road = road;
      info.reversed = reversed;
      info.version = this.roadVersion;
    }
    return info;
  }

  /** Variant index for a tower id (no group override) — mirrors FortBatch. */
  variantIndexForTower(towerId) {
    const explicit = this.towerVariants ? resolveVariantIndex(this.towerVariants.get(towerId)) : -1;
    if (explicit >= 0) return explicit;
    const key = String(towerId);
    let index = this.variantCache.get(key);
    if (index === undefined) {
      index = variantIndexFor(key, this.levelId);
      this.variantCache.set(key, index);
    }
    return index;
  }

  variantIndexForGroup(group) {
    const override = resolveVariantIndex(group.variant);
    if (override >= 0) return override;
    return this.variantIndexForTower(group.from);
  }

  /** Rebuild cadet bands and fort circles when the clearance registry changed. */
  rebuildDerived() {
    this.derivedVersion = clearanceRegistry.version;
    this.variants.forEach((variant) => {
      let bands = cadetBandOverride(variant.id);
      if (!bands) {
        if (variant.body && variant.accent) {
          bands = cadetBands([variant.body.geometry, variant.accent.geometry]);
        } else {
          const { body, accent } = createCadetGeometries(variant.id);
          bands = cadetBands([body, accent]);
          body.dispose();
          accent.dispose();
        }
      }
      variant.bands = bands;
      variant.radius = bandsMaxRadius(bands);
      variant.maxHeight = bandsMaxHeight(bands);
      // Lowest band height (includes march-rock tilt swing). Geometry whose
      // origin is NOT at its feet (some articulated rigs dip below local y=0)
      // needs a root lift to keep every vertex at/above groundY; consumers read
      // this as pose.footOffsetY. Legacy cadet geometry has its origin at the
      // feet (min h0 > 0), so footOffsetY is 0 and nothing changes for it.
      let minH0 = Infinity;
      for (const band of bands) if (band.h0 < minH0) minH0 = band.h0;
      variant.footOffsetY = minH0 < 0 ? -minH0 : 0;
    });
    this.fortCircles = ANIMAL_VARIANTS.map((variant, index) => fortCirclesForVariant(index, variant.id));
    // Quick-reject reach per (cadet variant, fort variant) pair.
    this.reachTable = this.variants.map((cadet) => this.fortCircles.map((circles) => fortReach(circles, cadet.bands)));
    this.linkInsetCache.clear();
  }

  /** Rebuild the flat fort arrays from the positions map (once per sync). */
  updateForts(positions) {
    let n = 0;
    this.fortIndex.clear();
    for (const [id, p] of positions) {
      if (n >= this.fortX.length) this.growForts();
      this.fortX[n] = p.x;
      this.fortZ[n] = p.z;
      this.fortIndex.set(id, n);
      const variantIndex = this.variantIndexForTower(id);
      this.fortVariant[n] = variantIndex;
      this.fortCirclesList[n] = this.fortCircles[variantIndex];
      n++;
    }
    this.fortCount = n;
  }

  growForts() {
    const cap = this.fortX.length * 2;
    const x = new Float32Array(cap); x.set(this.fortX); this.fortX = x;
    const z = new Float32Array(cap); z.set(this.fortZ); this.fortZ = z;
    const v = new Int8Array(cap); v.set(this.fortVariant); this.fortVariant = v;
    this.fortCirclesList.length = cap;
    this.nearCircles.length = cap;
    const nx = new Float32Array(cap); nx.set(this.nearX); this.nearX = nx;
    const nz = new Float32Array(cap); nz.set(this.nearZ); this.nearZ = nz;
  }

  /**
   * Clearance scale cap at (px, pz) for one cadet variant: 1 when every fort
   * is beyond its quick-reject reach, else the binary-searched band-exact cap.
   */
  clearanceAt(px, pz, variantIndex) {
    const bands = this.variants[variantIndex].bands;
    const reachRow = this.reachTable[variantIndex];
    let n = 0;
    for (let f = 0; f < this.fortCount; f++) {
      const dx = px - this.fortX[f];
      const dz = pz - this.fortZ[f];
      const reach = reachRow[this.fortVariant[f]];
      if (dx * dx + dz * dz > reach * reach) continue;
      this.nearCircles[n] = this.fortCirclesList[f];
      this.nearX[n] = this.fortX[f];
      this.nearZ[n] = this.fortZ[f];
      n++;
    }
    if (n === 0) return 1;
    return clearanceScaleAt(px, pz, bands, this.nearCircles, this.nearX, this.nearZ, n);
  }

  /**
   * Cached direction- and height/shape-aware trim geometry for one directed
   * link and cadet variant. Reused across frames when endpoint coordinates and
   * tower variants match; overwritten in place on coordinate or variant change.
   * Returns null for degenerate links (L < 1e-6).
   */
  linkTrimFor(fromId, toId, a, b, variantIndex) {
    const fromVariant = this.variantIndexForTower(fromId);
    const toVariant = this.variantIndexForTower(toId);
    const key = `${fromId}>${toId}#${variantIndex}`;
    let entry = this.linkInsetCache.get(key);
    if (
      entry
      && entry.ax === a.x && entry.az === a.z
      && entry.bx === b.x && entry.bz === b.z
      && entry.fromVariant === fromVariant
      && entry.toVariant === toVariant
    ) {
      return entry;
    }
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz);
    if (L < 1e-6) return null;
    const ux = dx / L;
    const uz = dz / L;

    // Direction- and height/shape-aware clearance insets at both ends.
    const bands = this.variants[variantIndex].bands;
    const circlesA = this.fortCircles[fromVariant];
    const circlesB = this.fortCircles[toVariant];
    const insetA = fullScaleInset(bands, circlesA, ux, uz);
    const insetB = fullScaleInset(bands, circlesB, -ux, -uz);
    // Symmetric while uncapped (preserves the geometric midpoint exactly and
    // keeps full scale everywhere on the segment). On capped short links the
    // segment is placed between the two near-invisible hard zones (cap <
    // VISIBILITY_FLOOR), asymmetrically when needed, so the cadet stays
    // visible for its whole shorter march instead of vanishing near the
    // forts. Links whose hard zones overlap are physically hopeless (fort
    // habitats overlap) and fall back to the symmetric cap; the 120-level
    // sweep reports those as level-design conflicts.
    const cap = MAX_TRIM_FRACTION * L;
    let trimA;
    let trimB;
    if (Math.max(insetA, insetB) <= cap) {
      trimA = Math.max(insetA, insetB);
      trimB = trimA;
    } else {
      const hardA = fullScaleInset(bands, circlesA, ux, uz, CLEARANCE_MARGIN, VISIBILITY_FLOOR);
      const hardB = fullScaleInset(bands, circlesB, -ux, -uz, CLEARANCE_MARGIN, VISIBILITY_FLOOR);
      const MIN_SEGMENT = 0.05;
      if (hardA + hardB <= L - MIN_SEGMENT) {
        // Longest visible segment: start at the full-scale inset when it
        // fits, else at the hard-zone boundary (partial but visible scale).
        trimA = Math.min(Math.max(insetA, hardA), L - hardB - MIN_SEGMENT);
        trimB = Math.min(Math.max(insetB, hardB), L - trimA - MIN_SEGMENT);
      } else {
        trimA = cap;
        trimB = cap;
      }
    }
    const segLen = L - trimA - trimB;
    if (!entry) {
      entry = { ax: a.x, az: a.z, bx: b.x, bz: b.z, fromVariant, toVariant, L, ux, uz, trimA, trimB, segLen };
      this.linkInsetCache.set(key, entry);
    } else {
      entry.ax = a.x;
      entry.az = a.z;
      entry.bx = b.x;
      entry.bz = b.z;
      entry.fromVariant = fromVariant;
      entry.toVariant = toVariant;
      entry.L = L;
      entry.ux = ux;
      entry.uz = uz;
      entry.trimA = trimA;
      entry.trimB = trimB;
      entry.segLen = segLen;
    }
    return entry;
  }

  /**
   * Compute per-cadet pose records (the animation-ready pipeline). Never
   * touches GPU buffers: a rig agent may call this instead of sync() and
   * render this.poses with its own articulated meshes. Simulation state
   * (group.progress, arrivals) is only read, never written.
   */
  computePoses(groups, positions, elapsed, view = null) {
    const renderGroups = collectRenderGroups(view, groups, this.renderList);
    if (clearanceRegistry.version !== this.derivedVersion) this.rebuildDerived();
    for (const variant of this.variants) variant.count = 0;
    this.poseCount = 0;
    this.updateForts(positions);
    const limit = Math.min(renderGroups.length, this.maxCadets);
    for (let i = 0; i < limit; i++) {
      const group = renderGroups[i];
      const a = positions.get(group.from);
      const b = positions.get(group.to);
      if (!a || !b) continue;
      // Air groups ride balloons (BalloonFlightBatch), never the walking pipeline.
      if (group.kind === 'air') continue;
      const variantIndex = this.variantIndexForGroup(group);
      const variant = this.variants[variantIndex];
      if (variant.count >= this.maxCadets) continue;
      const trim = this.linkTrimFor(group.from, group.to, a, b, variantIndex);
      if (!trim) continue;
      const { L, ux, uz, trimA, trimB, segLen } = trim;
      const progress = resolveRenderProgress(view, group);
      const dist = trimA + progress * segLen;
      const isAir = false; // air groups are skipped above (balloons); branch kept to avoid merge churn
      let px = a.x + ux * dist;
      let pz = a.z + uz * dist;
      let py = a.y + GROUND_Y;
      let heading = Math.atan2(ux, uz);
      let fwdX = ux;
      let fwdZ = uz;
      let scale = 1;
      let hop = 0;
      let curveRatio = 1;

      if (isAir) {
        // Parabolic sky-drop arc soaring visibly over huts and trees.
        py += Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI) * 3.1;
      } else {
        // Walk the drawn road: sample the shared RoadCurve by distance (uniform
        // speed, heading = curve tangent), then offset into the group's lane.
        const info = this.roadInfoFor(group, a, b);
        const road = info.road;
        curveRatio = road.length / L;
        const sample = this.roadSample;
        sampleRoad(road, dist * curveRatio, info.reversed, sample);
        fwdX = sample.tx;
        fwdZ = sample.tz;
        // Lanes fan out gently after the fort exit and merge back before entry.
        const edge = Math.min(dist - trimA, segLen - (dist - trimA));
        const taper = edge <= 0 ? 0 : edge >= LANE_TAPER ? 1 : edge / LANE_TAPER;
        const lateral = info.lane * LANE_SPACING * taper * taper * (3 - 2 * taper);
        px = sample.x + fwdZ * lateral;
        pz = sample.z - fwdX * lateral;
        heading = Math.atan2(fwdX, fwdZ);
        // Bridges lift and tunnels sink the animals with the road (sample.y is the
        // profile offset); they shrink into the portal while sinking underground.
        py += sample.y;
        scale = this.clearanceAt(px, pz, variantIndex);
        if (sample.y < -0.02) {
          if (sample.y <= UNDERGROUND_Y) continue;
          scale *= Math.max(0.05, 1 - (-0.02 - sample.y) / (-0.02 - UNDERGROUND_Y));
        }
        if (road.underground) {
          // Secret-tunnel link: walk into the dark portal, stay hidden for the real
          // length of the hill, reappear at the far portal (same distance-based walk).
          const canonical = info.reversed ? road.length - dist * curveRatio : dist * curveRatio;
          scale *= undergroundScale(road, canonical);
          hop = undergroundHop(road, canonical);
        }
      }
      if (scale <= MIN_VISIBLE_SCALE) continue; // sub-pixel: skip the instance

      // Speed from simulation deltas (group objects persist across frames).
      const prev = this.motion.get(group);
      const dt = prev ? elapsed - prev.elapsed : 0;
      const speed = prev && dt > 1e-6 ? ((progress - prev.progress) / dt) * segLen : 0;
      this.motion.set(group, { progress, elapsed });

      const pose = this.poses[this.poseCount] || (this.poses[this.poseCount] = {});
      pose.groupIndex = i;
      pose.group = group;
      pose.variantIndex = variantIndex;
      pose.variantId = variant.id;
      pose.animal = variant.animal;
      pose.owner = group.owner;
      pose.x = px;
      pose.z = pz;
      pose.groundY = py + hop;
      pose.y = py + hop;
      pose.heading = heading;
      pose.forwardX = fwdX;
      pose.forwardZ = fwdZ;
      pose.progress = progress;
      pose.distance = dist; // world units along the link from the source center
      pose.segmentDistance = dist - trimA; // world units along the rendered segment
      pose.segmentLength = segLen;
      pose.linkLength = L;
      pose.insetA = trimA;
      pose.insetB = trimB;
      pose.speed = speed;
      pose.scale = scale;
      pose.phase = elapsed * 10 + i; // legacy motion phase (default writer)
      pose.slot = variant.count; // index within the variant's instanced meshes
      pose.maxHeight = variant.maxHeight;
      pose.clearanceRadius = variant.radius;
      pose.footOffsetY = variant.footOffsetY;
      this.poseCount++;
      variant.count++;
    }
  }

  /** Install a custom per-cadet writer(pose, variant, batch), or null to restore the default. */
  setPoseWriter(writer) {
    this.poseWriter = writer || null;
  }

  sync(groups, positions, elapsed, view = null) {
    this.computePoses(groups, positions, elapsed, view);
    this.writePoses();
  }

  /** Write all computed poses to the instanced meshes (counts, matrices, colors). */
  writePoses() {
    if (this.headless) return;
    for (const variant of this.variants) {
      const active = variant.count > 0;
      variant.body.count = variant.accent.count = variant.count;
      variant.body.visible = variant.accent.visible = active;
    }
    for (let k = 0; k < this.poseCount; k++) {
      const pose = this.poses[k];
      const variant = this.variants[pose.variantIndex];
      if (this.poseWriter) this.poseWriter(pose, variant, this);
      else this.writeLegacyPose(pose, variant);
    }
    for (const variant of this.variants) {
      if (variant.count === 0) continue;
      for (const mesh of [variant.body, variant.accent]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Default writer: the legacy shared bob/rock march on top of the clearance-
   * safe pose. Kept as the default so current visuals are unchanged until an
   * animation agent installs a poseWriter or consumes computePoses() directly.
   */
  writeLegacyPose(pose, variant) {
    const bob = this.reducedMotion ? 0 : Math.abs(Math.sin(pose.phase)) * BOB_HEIGHT;
    const rock = this.reducedMotion ? 0 : Math.sin(pose.phase) * MARCH_ROCK;
    const y = pose.groundY + bob;
    this.writeMatrix(variant.body, pose.slot, pose.x, y, pose.z, pose.heading, rock, pose.scale);
    this.writeMatrix(variant.accent, pose.slot, pose.x, y, pose.z, pose.heading, rock, pose.scale);
    variant.accent.setColorAt(pose.slot, this.color.set(ownerInfo(pose.owner).color));
  }

  /** Low-level matrix writer for custom pose writers. */
  writeMatrix(mesh, index, x, y, z, heading, rock, scale) {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, heading, rock);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
  }

  dispose() {
    disposeObject(this.group, { disposeTextures: false });
    this.group.removeFromParent();
    this.variantCache.clear();
    this.linkInsetCache.clear();
    this.motion = new WeakMap();
    this.poses.length = 0;
    this.poseCount = 0;
  }
}
