/**
 * Conservative, height/shape-aware visual-clearance math for marching cadets
 * and path furniture (roads, stream overlays, arrows).
 *
 * Pure module: no project imports, no DOM, no Math.random. Every function
 * operates on plain numbers, flat arrays or geometry-like objects
 * ({ attributes: { position: { array } } }), so it is unit-testable in Node
 * and deterministic under replay. CadetBatch and PathBatch consume this
 * module; FortBatch/animal-variants supply geometry metadata through the
 * registry at the bottom (see "Clearance metadata interface").
 *
 * WHY: cadets lerp between tower-center positions, so without intervention
 * they walk through the source fort, the target fort and any intermediate
 * fort near the link. group.progress and engine arrivals are simulation
 * state and never change here — all fixes are visual only.
 *
 * THE MODEL — fort = set of horizontal circles with height bands:
 *   Each fort is approximated by conservative circles { y0, y1, ox, oz, r }:
 *   a solid occupies horizontal circle (ox, oz, r) (offset from the fort
 *   center) for world heights y in [y0, y1]. Circles derive from the REAL
 *   geometry (see deriveHabitatBands) at the maximum capture-pulse scale, so
 *   pulsing forts stay covered. The cream base platform (r 1.02, y 0..0.26)
 *   sits below cadet foot height and never overlaps a cadet band; it matters
 *   for road tuck only. Flag/pole get one band above each habitat's topY.
 *
 * THE MODEL — cadet = height-banded bounding circles around its root:
 *   cadetBands() bins the real merged geometry into height bands
 *   { h0, h1, r } (h above the foot origin). Radii include a march-rock tilt
 *   allowance (|y| * sin(MAX_MARCH_ROCK) per vertex, plus tilted h0/h1), so
 *   every pose CadetBatch produces stays inside the bands. Yaw preserves
 *   hypot(x, z); bob only moves Y.
 *
 * CLEARANCE LAW (no scale-to-zero on ordinary links):
 *   1. Segment trimming: each march is rendered on the link segment between
 *      the source and target clearance zones. fullScaleInset() computes, per
 *      link end, the ray-exit distance at which a FULL-SCALE cadet clears
 *      every circle of that fort (direction-aware via circle offsets). The
 *      rendered distance is d(p) = trim + p * (L - trimA - trimB); when no
 *      cap binds, trimA == trimB == max(insetA, insetB) so the geometric
 *      midpoint is preserved exactly. Caps (0.48 * L per side) guarantee the
 *      segment never inverts on short links.
 *   2. Per-position scale cap: clearanceScaleAt() binary-searches the largest
 *      scale s in [0, 1] whose banded cadet clears every fort circle at the
 *      rendered position (monotonic conservative overlap rule, see code).
 *      On long links this is exactly 1 everywhere on the trimmed segment;
 *      on short links or when passing an intermediate fort it dips to a
 *      partial, still-visible scale instead of hiding the cadet.
 *   3. Furniture vertical separation: every cadet vertex stays at world
 *      y >= CADET_ORIGIN_Y + s * minVertexY > FURNITURE_TOP_Y for all s > 0,
 *      so road/overlay/arrow geometry whose top is <= FURNITURE_TOP_Y can
 *      never clip a cadet at any scale, bob or rock (proof in tests).
 *
 * Safety margin: CLEARANCE_MARGIN (0.08 world units) is included in every
 * circle/band sum above; it covers low-poly faceting (32-segment base cone
 * sagitta ~0.005) and between-vertex surface detail.
 */

// ---------------------------------------------------------------------------
// Mirrored constants (kept in sync with the owning modules by tests)
// ---------------------------------------------------------------------------

/** Largest solid fort radius: cream base platform bottom (FortBatch base cone). */
export const FORT_BASE_RADIUS = 1.02;
/**
 * Cross-agent contract constant (imported by tests/fort-habitats.test.js and
 * referenced by animal-variants.js): placed habitat extent
 * (HABITAT_RADIUS_BUDGET * HABITAT_MAX_SCALE <= 0.99) stays inside this circle.
 */
export const FORT_CLEARANCE_RADIUS = 1.02;
/** Raw habitat horizontal radius budget (mirrors animal-variants HABITAT_RADIUS_BUDGET). */
export const HABITAT_RADIUS_BUDGET = 0.85;
/** Maximum uniform capture-pulse scale (mirrors animal-variants HABITAT_MAX_SCALE). */
export const FORT_MAX_PULSE = 1.16;
/** Top of the cream base platform (mirrors FortBatch PLATFORM_Y). */
export const FORT_PLATFORM_Y = 0.26;
/** Positions-map plane height (BoardScene.computePositions sets y = 0.2). */
export const POSITIONS_PLANE_Y = 0.2;
/** Cadet foot height above the positions plane (mirrors CadetBatch GROUND_Y). */
export const CADET_GROUND_Y = 0.14;
/** World y of a cadet's foot origin: plane + ground offset. */
export const CADET_ORIGIN_Y = POSITIONS_PLANE_Y + CADET_GROUND_Y; // 0.34
/** Maximum bob height (mirrors CadetBatch BOB_HEIGHT); bob only ever raises. */
export const CADET_BOB_MAX = 0.09;
/** Maximum march rock amplitude in radians (mirrors CadetBatch MARCH_ROCK). */
export const MAX_MARCH_ROCK = 0.07;
/** Guaranteed minimum gap in every circle/band clearance sum. */
export const CLEARANCE_MARGIN = 0.08;
/**
 * Visibility floor: on capped short links the rendered segment is kept outside
 * the zone where the scale cap would drop below this floor, so a cadet stays
 * visible for its whole (shorter) march instead of vanishing near the forts.
 */
export const VISIBILITY_FLOOR = 0.05;
/** Road tube top (PathBatch base: center y 0.2, radius 0.115). */
export const ROAD_TOP_Y = 0.315;
/**
 * Maximum top of any road furniture (overlay strips, arrows). Every cadet
 * vertex stays strictly above CADET_ORIGIN_Y (0.34) at any scale > 0, so
 * furniture with top <= FURNITURE_TOP_Y can never clip a cadet.
 */
export const FURNITURE_TOP_Y = 0.336;
/** Centered exclusion zone around third forts for road tubes (base 1.02 + road half-width 0.115 + margin). */
export const ROAD_THIRD_ZONE = 1.17;
/** Centered exclusion zone around third forts for overlay strips (habitat 0.99 + strip half-width + margin). */
export const OVERLAY_THIRD_ZONE = 1.05;
/** Overlay strip endpoint inset from fort centers (clears habitat extent 0.99 + half-width). */
export const OVERLAY_ENDPOINT_INSET = 1.06;
/** Road endpoint tuck under the base rim (intentional, hides the cut tube end). */
export const ROAD_ENDPOINT_TUCK = 0.88;
/** Arrow chevron base distance from the target fort center (clears habitat + chevron half-size). */
export const ARROW_BASE_DIST = 1.2;
/** Arrow scale-down zone around any fort (habitat extent + chevron half-size + margin). */
export const ARROW_ZONE_INNER = 1.0;
export const ARROW_ZONE_OUTER = 1.13;

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------

/** Classic Hermite smoothstep, clamped to [0, 1]. Degenerate band -> step. */
export function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Lowest vertex Y of a geometry (feet bottom above the cadet origin). */
export function cadetLowestY(geometry) {
  const array = geometry.attributes.position.array;
  let min = Infinity;
  for (let i = 1; i < array.length; i += 3) {
    if (array[i] < min) min = array[i];
  }
  return min;
}

/**
 * Lowest possible vertex Y under a march-rock tilt of +/-tilt radians:
 * min over vertices of y * cos(tilt) - |x| * sin(tilt).
 */
export function cadetLowestYUnderTilt(geometry, tilt = MAX_MARCH_ROCK) {
  const array = geometry.attributes.position.array;
  const cos = Math.cos(tilt);
  const sin = Math.sin(Math.abs(tilt));
  let min = Infinity;
  for (let i = 0; i < array.length; i += 3) {
    const y = array[i + 1] * cos - Math.abs(array[i]) * sin;
    if (y < min) min = y;
  }
  return min;
}

/**
 * Conservative horizontal bounding radius of a geometry at scale 1:
 * max over vertices of hypot(x, z) + |y| * sin(tilt) (worst-case sideways
 * swing under a march-rock tilt; yaw preserves hypot(x, z)).
 */
export function cadetHorizontalRadius(geometry, tilt = MAX_MARCH_ROCK) {
  const array = geometry.attributes.position.array;
  const sin = Math.sin(Math.abs(tilt));
  let radius = 0;
  for (let i = 0; i < array.length; i += 3) {
    const r = Math.hypot(array[i], array[i + 2]) + Math.abs(array[i + 1]) * sin;
    if (r > radius) radius = r;
  }
  return radius;
}

// ---------------------------------------------------------------------------
// Cadet height bands
// ---------------------------------------------------------------------------

/**
 * Height-banded bounding circles of a cadet geometry around its foot origin.
 * Returns [{ h0, h1, r }] sorted by height: vertices in each band stay within
 * horizontal radius r (including the march-rock tilt allowance) and within
 * heights [h0, h1] (including tilt swing). Conservative for every yaw, bob
 * and rock pose. `geometries` is an array (body + accent).
 */
export function cadetBands(geometries, bandHeight = 0.1, tilt = MAX_MARCH_ROCK) {
  const cos = Math.cos(tilt);
  const sin = Math.sin(Math.abs(tilt));
  const bands = new Map();
  for (const geometry of geometries) {
    const array = geometry.attributes.position.array;
    for (let i = 0; i < array.length; i += 3) {
      const x = array[i];
      const y = array[i + 1];
      const z = array[i + 2];
      const key = Math.floor(y / bandHeight);
      let band = bands.get(key);
      if (!band) {
        band = { h0: Infinity, h1: -Infinity, r: 0 };
        bands.set(key, band);
      }
      const r = Math.hypot(x, z) + Math.abs(y) * sin;
      if (r > band.r) band.r = r;
      const lo = y * cos - Math.abs(x) * sin;
      const hi = y * cos + Math.abs(x) * sin;
      if (lo < band.h0) band.h0 = lo;
      if (hi > band.h1) band.h1 = hi;
    }
  }
  return [...bands.values()].sort((a, b) => a.h0 - b.h0);
}

/** Largest radius over a band list (cadet envelope at scale 1). */
export function bandsMaxRadius(bands) {
  let r = 0;
  for (const band of bands) if (band.r > r) r = band.r;
  return r;
}

/** Highest h1 over a band list (cadet height envelope at scale 1). */
export function bandsMaxHeight(bands) {
  let h = 0;
  for (const band of bands) if (band.h1 > h) h = band.h1;
  return h;
}

// ---------------------------------------------------------------------------
// Fort circles (height-banded, optionally offset from the fort center)
// ---------------------------------------------------------------------------

/**
 * Cream base platform circle (below cadet foot height; relevant for roads).
 * Included so the model describes the whole fort.
 */
export function baseCircle() {
  return { y0: 0, y1: FORT_PLATFORM_Y, ox: 0, oz: 0, r: FORT_BASE_RADIUS };
}

/**
 * Flag + pole band above a habitat of height topY (world units, structure
 * bounding-box max.y). The flag waves (rotation z in [-0.53, -0.17], x scale
 * up to 1.045) and the pole rides worldTop = PLATFORM_Y + topY * spring with
 * spring in [1, FORT_MAX_PULSE]; the band covers the whole envelope.
 */
export function flagCircle(topY) {
  return {
    y0: FORT_PLATFORM_Y + topY + 0.1,
    y1: FORT_PLATFORM_Y + topY * FORT_MAX_PULSE + 0.75,
    ox: 0,
    oz: 0,
    r: 0.65,
  };
}

/**
 * Height-banded enclosing circles of a placed habitat architecture.
 * `geometries` = [structure, accent] in world units with origin at the
 * platform top, centered on the fort. Every vertex is placed at the maximum
 * capture pulse (uniform scale FORT_MAX_PULSE around the platform origin),
 * then binned by world height; each band gets the enclosing circle of its
 * vertices' bounding-box center (tighter than a fort-centered circle for
 * one-sided parts like ladders or canopies, still fully conservative).
 * Returns [{ y0, y1, ox, oz, r }] with world-space offsets from fort center.
 */
export function deriveHabitatBands(geometries, bandHeight = 0.15, maxPulse = FORT_MAX_PULSE) {
  const bands = new Map();
  for (const geometry of geometries) {
    const array = geometry.attributes.position.array;
    for (let i = 0; i < array.length; i += 3) {
      const wx = array[i] * maxPulse;
      const wy = FORT_PLATFORM_Y + array[i + 1] * maxPulse;
      const wz = array[i + 2] * maxPulse;
      const key = Math.floor(wy / bandHeight);
      let band = bands.get(key);
      if (!band) {
        band = { y0: Infinity, y1: -Infinity, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, pts: [] };
        bands.set(key, band);
      }
      if (wy < band.y0) band.y0 = wy;
      if (wy > band.y1) band.y1 = wy;
      if (wx < band.minX) band.minX = wx;
      if (wx > band.maxX) band.maxX = wx;
      if (wz < band.minZ) band.minZ = wz;
      if (wz > band.maxZ) band.maxZ = wz;
      band.pts.push(wx, wz);
    }
  }
  const circles = [];
  for (const band of bands.values()) {
    const ox = (band.minX + band.maxX) / 2;
    const oz = (band.minZ + band.maxZ) / 2;
    let r = 0;
    for (let i = 0; i < band.pts.length; i += 2) {
      const d = Math.hypot(band.pts[i] - ox, band.pts[i + 1] - oz);
      if (d > r) r = d;
    }
    circles.push({ y0: band.y0, y1: band.y1, ox, oz, r });
  }
  circles.sort((a, b) => a.y0 - b.y0);
  return circles;
}

// ---------------------------------------------------------------------------
// Clearance law
// ---------------------------------------------------------------------------

/**
 * Vertical overlap predicate shared by inset and scale-cap computations.
 * At scale s a cadet band occupies world heights
 * [CADET_ORIGIN_Y + s * band.h0, CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1]
 * (bob only raises, so the upper bound includes the full bob range; h0/h1
 * already include the march-rock tilt swing). The overlap test is exact for
 * that range — no artificial extension down to the origin — which keeps
 * insets tight while staying conservative. Because the range shifts with s,
 * the predicate is NOT monotonic in s; clearanceScaleAt therefore scans
 * downward from full scale instead of binary-searching.
 */
function bandOverlapsCircle(band, circle, s) {
  const lo = CADET_ORIGIN_Y + s * band.h0;
  const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1;
  return lo <= circle.y1 && circle.y0 <= hi;
}

/**
 * Clearance inset for one link end at cadet scale `s` (default 1 = full
 * scale): the distance along the ray from the fort center in direction
 * (dirX, dirZ) at which a cadet of that scale clears every circle of
 * `circles`. For each vertically overlapping (circle, cadet band) pair the
 * required center distance is R = circle.r + s * band.r + margin; the ray
 * exits that circle at d = dot + sqrt(dot^2 - |o|^2 + R^2) with o the circle
 * offset and dot = dir . o. Returns the maximum exit distance (0 when
 * unobstructed). With s = VISIBILITY_FLOOR this yields the near-invisible
 * "hard zone" boundary used to keep short-link segments visible.
 */
export function fullScaleInset(bands, circles, dirX, dirZ, margin = CLEARANCE_MARGIN, s = 1) {
  let inset = 0;
  for (const circle of circles) {
    const ox = circle.ox;
    const oz = circle.oz;
    const dot = dirX * ox + dirZ * oz;
    const o2 = ox * ox + oz * oz;
    for (const band of bands) {
      if (!bandOverlapsCircle(band, circle, s)) continue;
      const R = circle.r + s * band.r + margin;
      const disc = dot * dot - o2 + R * R;
      if (disc <= 0) continue; // ray never enters this circle
      const d = dot + Math.sqrt(disc);
      if (d > inset) inset = d;
    }
  }
  return inset;
}

/**
 * Largest scale s in [0, 1] at which the cadet clears every circle at world
 * position (px, pz). `fortCircles` is an array of per-fort circle lists;
 * `fortX`/`fortZ` are the matching fort centers. The exact height-range
 * overlap predicate is not monotonic in s (bands move down as they shrink),
 * so this scans downward from full scale in SCAN_STEP increments and returns
 * the first scale that clears everything — the largest valid scale on the
 * grid, conservative by up to one step. Returns 1 when fully clear.
 */
export function clearanceScaleAt(px, pz, bands, fortCircles, fortX, fortZ, count = fortCircles.length, margin = CLEARANCE_MARGIN) {
  const ok = (s) => {
    for (let f = 0; f < count; f++) {
      const circles = fortCircles[f];
      const fx = fortX[f];
      const fz = fortZ[f];
      for (const circle of circles) {
        const dx = px - (fx + circle.ox);
        const dz = pz - (fz + circle.oz);
        const dist = Math.sqrt(dx * dx + dz * dz);
        for (const band of bands) {
          if (!bandOverlapsCircle(band, circle, s)) continue;
          if (dist < circle.r + s * band.r + margin) return false;
        }
      }
    }
    return true;
  };
  const SCAN_STEP = 0.02;
  for (let s = 1; s > 0; s -= SCAN_STEP) {
    if (ok(s)) return s;
  }
  return 0;
}

/** Quick-reject reach: distance from a fort center beyond which scale is 1. */
export function fortReach(circles, bands, margin = CLEARANCE_MARGIN) {
  let reach = 0;
  for (const circle of circles) {
    const r = Math.hypot(circle.ox, circle.oz) + circle.r;
    if (r > reach) reach = r;
  }
  return reach + bandsMaxRadius(bands) + margin + CADET_BOB_MAX;
}

// ---------------------------------------------------------------------------
// Link segment splitting (roads / overlays around third forts)
// ---------------------------------------------------------------------------

/**
 * Split a link into rendered sub-segments that keep `zone` distance from
 * every fort except the two endpoints. Distances are measured along the link
 * from a; [trimStart, L - trimEnd] is the base segment (endpoint tuck/inset
 * already applied by the caller). Emits into `out` as flat [d0, d1, d0, d1,
 * ...] and returns the number of segments. Sub-segments shorter than
 * minLength are dropped. Allocation-free when `out` and `cuts` are reused.
 */
export function splitLinkSegments(
  ax, az, bx, bz,
  fortX, fortZ, fortCount, skipA, skipB,
  zone, trimStart, trimEnd,
  out, cuts, minLength = 0.02,
) {
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  if (L < 1e-6) return 0;
  const ux = dx / L;
  const uz = dz / L;
  const lo = trimStart;
  const hi = L - trimEnd;
  if (hi <= lo) return 0;
  let cutCount = 0;
  for (let i = 0; i < fortCount; i++) {
    if (i === skipA || i === skipB) continue;
    const cx = fortX[i] - ax;
    const cz = fortZ[i] - az;
    const t = cx * ux + cz * uz;
    const dp2 = cx * cx + cz * cz - t * t;
    if (dp2 >= zone * zone) continue;
    const w = Math.sqrt(zone * zone - dp2);
    const c0 = Math.max(lo, t - w);
    const c1 = Math.min(hi, t + w);
    if (c1 > c0) {
      cuts[cutCount * 2] = c0;
      cuts[cutCount * 2 + 1] = c1;
      cutCount++;
    }
  }
  // Sort cuts by start (insertion sort; few cuts per link).
  for (let i = 1; i < cutCount; i++) {
    const c0 = cuts[i * 2];
    const c1 = cuts[i * 2 + 1];
    let j = i - 1;
    while (j >= 0 && cuts[j * 2] > c0) {
      cuts[(j + 1) * 2] = cuts[j * 2];
      cuts[(j + 1) * 2 + 1] = cuts[j * 2 + 1];
      j--;
    }
    cuts[(j + 1) * 2] = c0;
    cuts[(j + 1) * 2 + 1] = c1;
  }
  let count = 0;
  let cursor = lo;
  for (let i = 0; i < cutCount; i++) {
    const c0 = cuts[i * 2];
    const c1 = cuts[i * 2 + 1];
    if (c0 - cursor >= minLength) {
      out[count * 2] = cursor;
      out[count * 2 + 1] = c0;
      count++;
    }
    if (c1 > cursor) cursor = c1;
  }
  if (hi - cursor >= minLength) {
    out[count * 2] = cursor;
    out[count * 2 + 1] = hi;
    count++;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Deterministic procedural road curves (shared by PathBatch, CadetBatch, clash)
// ---------------------------------------------------------------------------

function hashLinkKey(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic winding-curve amplitudes for link (idA -> idB).
 * Canonicalized by sorted endpoint IDs so A->B and B->A trace the exact same
 * world-space curve (perp = (uz, -ux)). Short links (< 3.4) stay straight and
 * third forts within 2.6 wu smoothly damp the curve down to 0.
 */
export function linkCurveParams(
  idA, idB, ax, az, bx, bz,
  fortX = null, fortZ = null, fortCount = 0, skipA = -1, skipB = -1,
) {
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  if (L < 3.4) return { arc: 0, sWave: 0 };

  const aStr = String(idA);
  const bStr = String(idB);
  const flip = aStr > bStr;
  const lo = flip ? bStr : aStr;
  const hi = flip ? aStr : bStr;
  const h = hashLinkKey(`${lo}|${hi}`);
  const arcSign = (h & 1) ? 1 : -1;
  const sSign = (h & 2) ? 1 : -1;

  let arc = arcSign * Math.min(0.38, (L - 3.2) * 0.12);
  let sWave = L >= 5.2 ? sSign * Math.min(0.26, (L - 4.8) * 0.09) : 0;

  if (fortX && fortZ && fortCount > 0) {
    const ux = dx / L;
    const uz = dz / L;
    let minThird = Infinity;
    for (let i = 0; i < fortCount; i++) {
      if (i === skipA || i === skipB) continue;
      const cx = fortX[i] - ax;
      const cz = fortZ[i] - az;
      const proj = Math.max(0, Math.min(L, cx * ux + cz * uz));
      const d = Math.hypot(cx - ux * proj, cz - uz * proj);
      if (d < minThird) minThird = d;
    }
    if (minThird < 2.6) {
      const damp = smoothstep(1.6, 2.6, minThird);
      arc *= damp;
      sWave *= damp;
    }
  }

  // Reversing endpoints flips perp and maps t -> 1 - t (sin(pi*t) even, sin(2*pi*t) odd).
  return flip ? { arc: -arc, sWave } : { arc, sWave };
}

/** Lateral offset along perp = (uz, -ux) for normalized link parameter t in [0, 1]. */
export function evalLinkCurve(arc, sWave, t) {
  const s1 = Math.sin(Math.PI * t);
  return arc * s1 + sWave * Math.sin(2 * Math.PI * t) * s1;
}

/** Derivative d(offset)/dt for tangent heading along the winding road. */
export function evalLinkCurveDerivative(arc, sWave, t) {
  const piT = Math.PI * t;
  const s1 = Math.sin(piT);
  const c1 = Math.cos(piT);
  const s2 = Math.sin(2 * piT);
  const c2 = Math.cos(2 * piT);
  return arc * Math.PI * c1 + sWave * Math.PI * (2 * c2 * s1 + s2 * c1);
}

/**
 * Exact minimum world-space distance from point (px, pz) to the curved road
 * polyline for link (ax, az) -> (bx, bz) with parameters { arc, sWave }.
 */
export function pointCurvedLinkDistance(px, pz, ax, az, bx, bz, curve, samples = 14) {
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  if (L < 1e-6) return Math.hypot(px - ax, pz - az);
  const ux = dx / L;
  const uz = dz / L;
  const arc = curve?.arc || 0;
  const sWave = curve?.sWave || 0;

  let minD2 = Infinity;
  let prevX = ax;
  let prevZ = az;
  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const off = (arc !== 0 || sWave !== 0) ? evalLinkCurve(arc, sWave, t) : 0;
    const currX = ax + dx * t + uz * off;
    const currZ = az + dz * t - ux * off;
    const sx = currX - prevX;
    const sz = currZ - prevZ;
    const len2 = sx * sx + sz * sz;
    const proj = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - prevX) * sx + (pz - prevZ) * sz) / len2)) : 0;
    const cx = prevX + sx * proj;
    const cz = prevZ + sz * proj;
    const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    if (d2 < minD2) minD2 = d2;
    prevX = currX;
    prevZ = currZ;
  }
  return Math.sqrt(minD2);
}

/**
 * Look up a solved road curve for directed pair (idA -> idB), automatically
 * flipping `arc` sign when queried in reverse direction so A->B and B->A trace
 * the exact same world-space path.
 */
export function lookupRoadCurve(roadCurves, idA, idB) {
  if (!roadCurves) return null;
  const aStr = String(idA);
  const bStr = String(idB);
  const flip = aStr > bStr;
  const key = flip ? `${bStr}|${aStr}` : `${aStr}|${bStr}`;
  const curve = roadCurves.get(key);
  if (!curve) return null;
  return flip ? { arc: -curve.arc, sWave: curve.sWave } : curve;
}

/**
 * Smart deterministic road-curve solver for an entire board.
 * Chooses expressive storybook meanders (arc + S-wave) while actively avoiding:
 *  - third forts (clearance >= 1.85 wu)
 *  - overlapping or hugging other roads (interior clearance >= 1.15 wu)
 *  - stepping outside the island interior margins
 */
export function solveRoadCurves(links, positions, { worldWidth = 16.5, worldDepth = 13.0 } = {}) {
  const solved = new Map();
  const forts = [];
  for (const [id, p] of positions) forts.push({ id: String(id), x: p.x, z: p.z });

  const entries = [];
  const seen = new Set();
  for (const link of links || []) {
    const aId = Array.isArray(link) ? link[0] : link.a;
    const bId = Array.isArray(link) ? link[1] : link.b;
    const aStr = String(aId);
    const bStr = String(bId);
    const lo = aStr < bStr ? aStr : bStr;
    const hi = aStr < bStr ? bStr : aStr;
    const key = `${lo}|${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = positions.get(lo);
    const b = positions.get(hi);
    if (!a || !b) continue;
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    entries.push({ key, lo, hi, ax: a.x, az: a.z, bx: b.x, bz: b.z, L });
  }

  // Solve longest links first so broad scenic arcs claim open space naturally.
  entries.sort((e1, e2) => e2.L - e1.L || (e1.key < e2.key ? -1 : 1));

  const maxX = worldWidth * 0.46;
  const maxZ = worldDepth * 0.46;
  const solvedSegments = [];
  const scales = [1.0, 0.72, 0.48, 0.25, 0];

  const sampleInterior = (entry, curve, count = 9) => {
    const dx = entry.bx - entry.ax;
    const dz = entry.bz - entry.az;
    const ux = dx / entry.L;
    const uz = dz / entry.L;
    const pts = [];
    for (let i = 1; i <= count; i++) {
      const t = 0.18 + (0.64 * (i - 1)) / Math.max(1, count - 1);
      const off = evalLinkCurve(curve.arc, curve.sWave, t);
      pts.push({ x: entry.ax + dx * t + uz * off, z: entry.az + dz * t - ux * off });
    }
    return pts;
  };

  for (const entry of entries) {
    if (entry.L < 3.4) {
      const flat = { arc: 0, sWave: 0 };
      solved.set(entry.key, flat);
      solvedSegments.push({ entry, curve: flat, pts: sampleInterior(entry, flat, 5) });
      continue;
    }

    const h = hashLinkKey(entry.key);
    const prefArcSign = (h & 1) ? 1 : -1;
    const prefSSign = (h & 2) ? 1 : -1;
    const baseArc = Math.min(0.68, (entry.L - 3.0) * 0.16);
    const baseSWave = entry.L >= 5.2 ? Math.min(0.34, (entry.L - 4.8) * 0.10) : 0;

    let bestCurve = { arc: 0, sWave: 0 };
    let bestPts = sampleInterior(entry, bestCurve, 7);
    let bestScore = -Infinity;

    for (const s of scales) {
      const signPairs = s === 0
        ? [[1, 1]]
        : [
            [prefArcSign, prefSSign],
            [-prefArcSign, prefSSign],
            [prefArcSign, -prefSSign],
            [-prefArcSign, -prefSSign],
          ];
      for (const [aSign, wSign] of signPairs) {
        const candidate = { arc: aSign * baseArc * s, sWave: wSign * baseSWave * s };
        const pts = sampleInterior(entry, candidate, 9);

        let minFort = Infinity;
        let minRoad = Infinity;
        let outOfBounds = false;

        for (const p of pts) {
          if (Math.abs(p.x) > maxX || Math.abs(p.z) > maxZ) {
            outOfBounds = true;
            break;
          }
          for (const f of forts) {
            if (f.id === entry.lo || f.id === entry.hi) continue;
            const df = Math.hypot(p.x - f.x, p.z - f.z);
            if (df < minFort) minFort = df;
          }
          for (const other of solvedSegments) {
            // Skip clearance checks against links sharing an endpoint fort right next to it,
            // only measuring separation across interior spans.
            const sharesFort = other.entry.lo === entry.lo || other.entry.lo === entry.hi
              || other.entry.hi === entry.lo || other.entry.hi === entry.hi;
            for (const op of other.pts) {
              const dr = Math.hypot(p.x - op.x, p.z - op.z);
              if (!sharesFort || dr < 1.15) {
                if (dr < minRoad) minRoad = dr;
              }
            }
          }
        }

        if (outOfBounds) continue;
        // Prefer expressive curves that clear every third fort (>= 1.85) and every other road (>= 1.15).
        const fortPenalty = minFort < 1.85 ? (1.85 - minFort) * 8 : 0;
        const roadPenalty = minRoad < 1.15 ? (1.15 - minRoad) * 10 : 0;
        const expressiveness = s * 1.4 + Math.min(0.6, Math.max(0, minRoad - 1.15) * 0.25);
        const prefBonus = (aSign === prefArcSign ? 0.08 : 0) + (wSign === prefSSign ? 0.04 : 0);
        const score = expressiveness + prefBonus - fortPenalty - roadPenalty;

        if (score > bestScore) {
          bestScore = score;
          bestCurve = candidate;
          bestPts = pts;
        }
      }
    }

    solved.set(entry.key, bestCurve);
    solvedSegments.push({ entry, curve: bestCurve, pts: bestPts });
  }

  return solved;
}

// ---------------------------------------------------------------------------
// Clearance metadata interface (for the FortBatch / animal-variants owners)
// ---------------------------------------------------------------------------

/**
 * Registry version. Bumped by every register/configure call; CadetBatch
 * compares it once per sync and rebuilds derived circles/bands on change.
 */
export const clearanceRegistry = { version: 0 };

const habitatCircleOverrides = new Map(); // variantId -> circles[]
const cadetBandOverrides = new Map(); // variantId -> bands[]
let habitatCirclesSource = null; // (variantIndex) -> circles[] (precomputed via deriveHabitatBands)
let configuredTopY = null; // (variantIndex) -> structure topY (world units)

/**
 * Install the default habitat clearance source (called once by CadetBatch,
 * which owns the imports of animal-variants/FortBatch constants and disposes
 * the source geometries after deriving):
 *   configureClearanceSources({
 *     habitatCirclesFor: (variantIndex) => circles[],  // deriveHabitatBands output
 *     topYFor: (variantIndex) => number,               // structure bounding-box max.y
 *   })
 * After this, fortCirclesForVariant() returns real per-variant circles.
 */
export function configureClearanceSources({ habitatCirclesFor, topYFor }) {
  habitatCirclesSource = habitatCirclesFor || null;
  configuredTopY = topYFor || null;
  clearanceRegistry.version++;
}

/**
 * Override the clearance circles of one habitat variant (explicit metadata
 * for larger future habitats that cannot be derived from geometry alone).
 * circles: [{ y0, y1, ox, oz, r }] in world units, offsets from fort center.
 */
export function registerHabitatCircles(variantId, circles) {
  habitatCircleOverrides.set(String(variantId), circles);
  clearanceRegistry.version++;
}

/** Override the cadet height bands of one variant (e.g. articulated rigs
 *  with a wider silhouette than the static geometry). */
export function registerCadetBands(variantId, bands) {
  cadetBandOverrides.set(String(variantId), bands);
  clearanceRegistry.version++;
}

/** Clear all overrides and the configured source (test hygiene). */
export function resetClearanceRegistry() {
  habitatCircleOverrides.clear();
  cadetBandOverrides.clear();
  habitatCirclesSource = null;
  configuredTopY = null;
  clearanceRegistry.version++;
}

/** True once configureClearanceSources() installed a habitat source. */
export function clearanceSourcesInstalled() {
  return habitatCirclesSource !== null;
}

/** Explicit override lookups (used by CadetBatch when deriving). */
export function habitatCircleOverride(variantId) {
  return habitatCircleOverrides.get(String(variantId)) || null;
}

export function cadetBandOverride(variantId) {
  return cadetBandOverrides.get(String(variantId)) || null;
}

/**
 * Full fort circle list for one variant: base platform + habitat bands
 * (explicit override, or the configured precomputed source, or a
 * conservative centered fallback) + flag/pole band. Cached per registry
 * version by the caller (CadetBatch), not here.
 */
export function fortCirclesForVariant(variantIndex, variantId) {
  const circles = [baseCircle()];
  const override = habitatCircleOverride(variantId);
  if (override) {
    for (const circle of override) circles.push(circle);
  } else if (habitatCirclesSource) {
    const derived = habitatCirclesSource(variantIndex);
    if (derived) for (const circle of derived) circles.push(circle);
  } else {
    // Conservative fallback before any source is configured: centered circle
    // at the documented maximum placed extent, full possible height range.
    circles.push({ y0: FORT_PLATFORM_Y, y1: FORT_PLATFORM_Y + 3.2, ox: 0, oz: 0, r: HABITAT_RADIUS_BUDGET * FORT_MAX_PULSE });
  }
  const top = configuredTopY ? configuredTopY(variantIndex) : 2.6;
  circles.push(flagCircle(top));
  return circles;
}
