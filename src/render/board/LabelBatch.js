import * as THREE from 'three';
import { ownerInfo } from '../palette.js';

/**
 * LabelBatch — one shared texture atlas + ONE draw call for every troop label.
 *
 * The attached-camera route is a deterministic 2D screen-space placer, not a
 * vertical stagger with an overlap tolerance. Every fort's habitat/flag/pole
 * AABB is projected through the live BoardScene camera and every label searches
 * horizontal, vertical, edge and grid candidates in CSS pixels. Labels are
 * clamped to the safe viewport; displaced labels get a leader and an offscreen
 * anchor gets an indicator. Those extras are quads in the SAME instanced mesh
 * and atlas, so labels + leaders still cost one draw call and one texture.
 *
 * Owner is encoded by SHAPE + ICON + COLOR (never color alone): player =
 * pill/star, enemy = tag/triangle, enemy2 = square/square, enemy3 = hex/sun,
 * neutral = cloud/diamond. Digits are ink with a light halo. The cap label is
 * configurable and defaults to MAX, which is identical in NL/FR/DE/EN.
 *
 * The no-camera route remains a small deterministic world-space fallback for
 * Node/tools and old integrations. It is not used for browser proof or claimed
 * to solve screen occlusion. With a camera + viewport, placement is strict:
 * collision checks have no percentage tolerance and unresolved conflicts are
 * counted and exposed in collisionStats/debugInfo rather than hidden.
 *
 * Numeric camera/pixel metrics: pxPerWorld(), fitQuadHeight(), measure() and
 * debugInfo() expose predicted CSS-pixel sizes. tools/label-proof.* measures
 * actual rendered digit pixels and AABBs in a real browser; predictions are not
 * represented as browser measurements.
 *
 * Pooling: stable id→slot map, lowest-free-slot reuse, deterministic id ordering,
 * per-quad GPU change keys (including screen offset/rotation), and dispose().
 * Unchanged syncs perform zero attribute writes. Capacity clamping never
 * silently changes the placement metrics for the labels that are present.
 *
 * Integration API (FortBatch owns the instance):
 *   const batch = new FortBatch(parent, maxForts, {
 *     cameraProvider: () => engine.camera,
 *     viewportProvider: () => ({ width: cssWidth, height: cssHeight }),
 *   });
 *   batch.setCameraProvider(() => engine.camera);
 *   batch.setViewport(cssWidth, cssHeight);             // static resize fallback
 *   batch.setViewportProvider(() => ({ width, height })); // live alternative
 *   batch.setLabelMode('sprites' | 'atlas');            // A/B + legacy fallback
 * A viewport provider may return BoardScene itself. In that case its
 * measureSafeInsets() is used automatically, so HUD/camera-control chrome is
 * included in the safe rectangle without a BoardScene edit.
 */

export const ATLAS_W = 1024;
export const ATLAS_H = 192;
export const TILE_H = 96;
export const CHIP_W = 72;
// Fixed tabular digit cell (S5/S6, docs/research/readable-numbers.md): the
// bundled font's default figures are PROPORTIONAL (measured advance '1' 30.2px
// vs '0' 56.3px at 84px) and canvas 2D cannot select OpenType `tnum`, so the
// atlas enforces fixed cells manually: widest digit advance 56.28px + ~2px pad.
export const DIGIT_W = 60;
export const MAX_W = 216;
export const LEADER_W = 24;
export const ARROW_W = 64;
export const DOT_W = 48;
// Glyph raster size inside a tile. 84px gives a measured minimum digit cap
// ascent of 55.44px (digit '1') = 0.5775 of TILE_H; DIGIT_CAP_FRACTION stays
// slightly conservative so the fitted quad never under-delivers the target.
export const DIGIT_FONT_PX = 84;
// MAX keeps digit cap-height parity (was 42px → measured 12px rendered cap).
export const CAP_FONT_PX = 84;
export const UV_INSET = 1.5; // px inset per tile edge against LinearFilter bleeding
// Conservative digit cap-height lower bound / tile height. The browser proof
// measures the actual raster; this value is deliberately only a fitting bound.
export const DIGIT_CAP_FRACTION = 0.56;
// Opaque warm-white rounded plate behind the complete number group (readability
// redesign, docs/research/readable-numbers.md): INK digits on HALO plate
// calculate to 11.01:1. The edge is an OPAQUE warm gray — a semi-transparent
// ink border would read as digit-ink pixels in readback metrics.
export const PLATE_PAD_X = 6;
export const PLATE_H = 76;
export const PLATE_RADIUS = 18;
export const PLATE_BORDER = '#d8cfc0';
// Plate cells live in row 0 right of the dot furniture; widths match the number
// groups exactly (1 digit / 2 digits / MAX) so no plate is ever stretched.
export const PLATE_CELLS = Object.freeze([
  Object.freeze({ key: 'plate:1', px: 496, w: DIGIT_W + PLATE_PAD_X * 2 }),
  Object.freeze({ key: 'plate:2', px: 568, w: DIGIT_W * 2 + PLATE_PAD_X * 2 }),
  Object.freeze({ key: 'plate:max', px: 700, w: MAX_W + PLATE_PAD_X * 2 }),
]);
export const INK = '#173f45';
export const HALO = '#fffaf0';
export const LEADER_INK = '#7c4f3d'; // outside the proof's digit-ink colour gate
export const INDICATOR_INK = '#c94545';
export const DEFAULT_SAFE_MARGIN_PX = 8;
export const DEFAULT_LABEL_GAP_PX = 4;
export const DEFAULT_OBSTACLE_PADDING_PX = 2;
/** How many covered px² weigh as much as one px further from the own fort. */
export const COVER_PX2_PER_PX = 20;
/** A number stands at most this far (CSS px) from the edge of its own fort. */
export const NEAR_LIMIT_PX = 14;
/** Another go with the numbers that found no such spot placed first. */
const PLACE_ROUNDS = 8;
/**
 * A number reads as its own fort's when every other fort is this many times
 * further from the middle of the number than its own. Where no such spot
 * exists, a short line ties the number to its fort.
 */
export const CLEAR_RATIO = 1.4;
/**
 * Number sizes, as a share of targetDigitPx. The second is for islands where a
 * number cannot be read at its own fort at full size; the last one only where
 * the numbers do not all fit at their forts otherwise.
 */
export const SIZE_STEPS = Object.freeze([1, 5 / 6, 2 / 3]);
const SEARCH_STEP_PX = 4;
// A ready-made spot is taken at once when it stands this well; else the best one is sought.
const CLOSE_PX = 6;
// How many px² of its own fort a number may hide for each px it would otherwise stand away.
const ROOF_PX2_PER_PX = 8;
// Smaller sizes drop the space between the owner sign and the number: the
// transparent margin of the sign's atlas cell then lies over the plate's edge.
const NARROW_GAP = -4 / TILE_H;
const SHORT_LINE_INSET_PX = 6;
// Conservative geometry rail for Float32 vertex attributes and rasterization.
// This is additional safe-area space, never a collision/metric tolerance.
export const DEFAULT_RASTER_MARGIN_PX = 1;
export const DEFAULT_LEADER_CLEARANCE_PX = 3;
export const DEFAULT_LEADER_CROSSING_PENALTY_PX = 2000;
export const MAX_LEADER_SEGMENTS = 12;
export const MAX_ANCHOR_CANDIDATES = 12;
export const OFFSCREEN_INDICATOR_SLOT_PX = 28;
export const OFFSCREEN_ARROW_SIZE_PX = 18;
export const ALTERNATE_ANCHOR_DOT_PX = 9;

/** Owner encoding beyond color: distinct silhouette + icon per owner. */
export const OWNER_LABEL_STYLES = Object.freeze({
  // `ink` icons are dark on the light chip fills: white fails WCAG 3:1 there
  // (tools/cvd-check.mjs, docs/reference/cvd/).
  player: Object.freeze({ shape: 'pill', icon: 'star', ink: true }),
  enemy: Object.freeze({ shape: 'tag', icon: 'triangle', ink: true }),
  enemy2: Object.freeze({ shape: 'square', icon: 'square', ink: false }),
  enemy3: Object.freeze({ shape: 'hex', icon: 'sun', ink: true }),
  neutral: Object.freeze({ shape: 'cloud', icon: 'diamond', ink: true }),
});

/**
 * Fallback scale for tools/tests that deliberately run without a camera
 * provider. It is not a guarantee for an unattached camera at arbitrary zoom;
 * exact sizing comes from the live projection matrix when the hook is present.
 */
export const REFERENCE_PX_PER_WORLD = 23.66;

// Conservative world-fit exports remain available for the BoardScene owner.
// Screen-space labels are clamped in CSS pixels; getCameraFitExtents() exposes
// the live values and the proof documents the optional BoardScene fit hook.
export const FORT_TOP_Y = 3.91;
// Floating game chrome inside the label safe area: the hourglass, the challenge badge, and Pip in his corner.
export const UI_OBSTACLE_SELECTOR = '.pip-think.is-ready, .pip-goal-badge:not([hidden]), body.coach-folded .coach-card, [data-label-obstacle]';
export const LABEL_ANCHOR_Y = 10.0;
export const LABEL_HALF_W = 2.1;
export const LABEL_VIEW_H = 1.25;
export const LABEL_CAMERA_CONTRACT = Object.freeze({
  referencePxPerWorld: REFERENCE_PX_PER_WORLD,
  captureScale: 1.16,
  anchorClearance: 0.15,
  maxDefaultStagger: 6,
  fortTopY: FORT_TOP_Y,
  labelAnchorY: LABEL_ANCHOR_Y,
  labelHalfW: LABEL_HALF_W,
  labelViewH: LABEL_VIEW_H,
  screenSpacePlacement: true,
  safeMarginPx: DEFAULT_SAFE_MARGIN_PX,
  labelGapPx: DEFAULT_LABEL_GAP_PX,
  obstaclePaddingPx: DEFAULT_OBSTACLE_PADDING_PX,
  rasterMarginPx: DEFAULT_RASTER_MARGIN_PX,
});

function pixelRectToUv(px, py, pw, ph) {
  const u0 = (px + UV_INSET) / ATLAS_W;
  const u1 = (px + pw - UV_INSET) / ATLAS_W;
  const v0 = 1 - (py + ph - UV_INSET) / ATLAS_H;
  const v1 = 1 - (py + UV_INSET) / ATLAS_H;
  return [u0, v0, u1, v1];
}

function chipPath(ctx, shape, x, y, w, h) {
  const cy = y + h / 2;
  ctx.beginPath();
  switch (shape) {
    case 'pill': {
      const r = h / 2;
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.arc(x + w - r, cy, r, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(x + r, y + h);
      ctx.arc(x + r, cy, r, Math.PI / 2, -Math.PI / 2);
      ctx.closePath();
      break;
    }
    case 'tag': {
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w * 0.22, y);
      ctx.lineTo(x + w - 10, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + 10);
      ctx.lineTo(x + w, y + h - 10);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 10, y + h);
      ctx.lineTo(x + w * 0.22, y + h);
      ctx.closePath();
      break;
    }
    case 'square': {
      const r = 10;
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      break;
    }
    case 'hex': {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = x + w / 2 + Math.cos(a) * (w / 2);
        const py = cy + Math.sin(a) * (h / 2);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'cloud':
    default: {
      // Two top puffs meeting in a valley over rounded bottom corners (from PR #48;
      // the old last arc swept 270 degrees and broke the silhouette).
      const r = Math.min(h * 0.28, w * 0.30);
      const rTop = w * 0.27;
      const cxLeft = x + w * 0.33;
      const cxRight = x + w * 0.67;
      const cyTop = y + h * 0.36;
      const halfSpan = (cxRight - cxLeft) / 2;
      const valley = Math.acos(Math.min(1, halfSpan / rTop));
      ctx.moveTo(x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
      ctx.arc(cxLeft, cyTop, rTop, Math.PI * 0.85, -valley, false);
      ctx.arc(cxRight, cyTop, rTop, -Math.PI + valley, Math.PI * 0.15, false);
      ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
      ctx.closePath();
      break;
    }
  }
}

function iconPath(ctx, icon, cx, cy, r) {
  ctx.beginPath();
  switch (icon) {
    case 'star': {
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? r : r * 0.45;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'triangle':
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.9, cy + r * 0.8);
      ctx.lineTo(cx - r * 0.9, cy + r * 0.8);
      ctx.closePath();
      break;
    case 'square':
      ctx.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'sun': {
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i;
        ctx.moveTo(cx + Math.cos(a) * r * 0.75, cy + Math.sin(a) * r * 0.75);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      break;
    }
    case 'diamond':
    default:
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.8, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 0.8, cy);
      ctx.closePath();
      break;
  }
}

/** Draws one owner chip into its atlas cell. Exported for tests. */
export function drawChip(ctx, owner, px, py) {
  const style = OWNER_LABEL_STYLES[owner] || OWNER_LABEL_STYLES.neutral;
  const color = ownerInfo(owner).color;
  const x = px + 4;
  const y = py + 12;
  const w = CHIP_W - 8;
  const h = TILE_H - 24;
  chipPath(ctx, style.shape, x, y, w, h);
  ctx.lineWidth = 5;
  ctx.strokeStyle = HALO;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = style.ink ? INK : HALO;
  ctx.strokeStyle = style.ink ? INK : HALO;
  ctx.lineWidth = 3;
  iconPath(ctx, style.icon, x + w / 2, y + h / 2, Math.min(w, h) * 0.24);
  ctx.fill();
  if (style.icon === 'sun') ctx.stroke();
}

/** Draws one glyph (digit or cap label) into its atlas cell. Exported for tests. */
export function drawGlyph(ctx, text, px, py, w, fontPx) {
  ctx.font = `800 ${fontPx}px "Bricolage Grotesque Variable", "Manrope Variable", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Readability redesign (docs/research/readable-numbers.md): solid INK digits
  // on the opaque warm-white plate. The old light halo stroke produced a hollow
  // outlined look over dark biomes; a same-color stroke only emboldens the glyph.
  ctx.lineWidth = Math.max(2, fontPx * 0.028);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, px + w / 2, py + TILE_H / 2 + 2);
  ctx.fillStyle = INK;
  ctx.fillText(text, px + w / 2, py + TILE_H / 2 + 2);
}

/** Opaque warm-white rounded plate behind the complete number group. Exported for tests. */
export function drawPlate(ctx, px, py, w, h) {
  const r = Math.min(PLATE_RADIUS, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(px + r, py);
  ctx.arcTo(px + w, py, px + w, py + h, r);
  ctx.arcTo(px + w, py + h, px, py + h, r);
  ctx.arcTo(px, py + h, px, py, r);
  ctx.arcTo(px, py, px + w, py, r);
  ctx.closePath();
  ctx.fillStyle = HALO;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PLATE_BORDER;
  ctx.stroke();
}

/** Atlas furniture for leaders/indicators; all use the same texture as labels. */
export function drawLeader(ctx, px, py, w = LEADER_W, h = TILE_H) {
  const x = px + w / 2;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(7, w * 0.56);
  ctx.strokeStyle = HALO;
  ctx.beginPath(); ctx.moveTo(x, py + h - 5); ctx.lineTo(x, py + 5); ctx.stroke();
  ctx.lineWidth = Math.max(3.5, w * 0.28);
  ctx.strokeStyle = LEADER_INK;
  ctx.beginPath(); ctx.moveTo(x, py + h - 5); ctx.lineTo(x, py + 5); ctx.stroke();
}

export function drawArrow(ctx, px, py, w = ARROW_W, h = TILE_H) {
  const cx = px + w / 2;
  const top = py + 8;
  const bottom = py + h - 8;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(px + w - 8, py + h * 0.52);
  ctx.lineTo(cx + w * 0.16, py + h * 0.52);
  ctx.lineTo(cx + w * 0.16, bottom);
  ctx.lineTo(cx - w * 0.16, bottom);
  ctx.lineTo(cx - w * 0.16, py + h * 0.52);
  ctx.lineTo(px + 8, py + h * 0.52);
  ctx.closePath();
  ctx.lineWidth = 5;
  ctx.strokeStyle = HALO;
  ctx.stroke();
  ctx.fillStyle = INDICATOR_INK;
  ctx.fill();
}

export function drawDot(ctx, px, py, w = DOT_W, h = TILE_H) {
  const r = Math.min(w, h) * 0.28;
  ctx.beginPath(); ctx.arc(px + w / 2, py + h / 2, r + 3, 0, Math.PI * 2);
  ctx.fillStyle = HALO; ctx.fill();
  ctx.beginPath(); ctx.arc(px + w / 2, py + h / 2, r, 0, Math.PI * 2);
  ctx.fillStyle = LEADER_INK; ctx.fill();
}

const VERT = /* glsl */`
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  attribute vec3 aCenter;
  attribute vec2 aSize;
  attribute vec4 aUv;
  attribute vec2 aOffset;   // view-space xy; derived from a CSS-pixel placement
  attribute float aRotation; // view-plane rotation for leader/indicator quads
  attribute float aKind;     // 0 label, 1 leader, 2 arrow, 3 dot
  uniform float uKindFilter; // -1 renders all; proof uses 0 for digit readback
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  varying vec2 vUv;
  void main() {
    vUv = mix(aUv.xy, aUv.zw, uv);
    if (uKindFilter >= 0.0 && abs(aKind - uKindFilter) > 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec4 centerView = modelViewMatrix * vec4(aCenter, 1.0);
    centerView.xy += aOffset;
    vec2 corner = vec2(position.x * aSize.x, position.y * aSize.y);
    float c = cos(aRotation);
    float s = sin(aRotation);
    vec2 rotated = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);
    gl_Position = projectionMatrix * (centerView + vec4(rotated, 0.0, 0.0));
  }
`;

const FRAG = /* glsl */`
  precision mediump float;
  uniform sampler2D uAtlas;
  varying vec2 vUv;
  void main() {
    vec4 texel = texture2D(uAtlas, vUv);
    if (texel.a < 0.02) discard;
    gl_FragColor = texel;
  }
`;

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

/** Shortest distance between two rectangles; 0 when they touch or overlap. */
function rectGap(a, b) {
  return Math.hypot(Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0), Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0));
}

function intersects(a, b) {
  // Deliberately no percentage/area tolerance: touching edges are allowed,
  // every positive-area intersection is a conflict.
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function inflate(rect, amount) {
  return { x: rect.x - amount, y: rect.y - amount, w: rect.w + amount * 2, h: rect.h + amount * 2 };
}

function unionRects(rects) {
  if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: right - x, h: bottom - y };
}

function pointInside(p, w, h) {
  return p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;
}

const CACHE_HASH_BUF = new ArrayBuffer(4);
const CACHE_HASH_F32 = new Float32Array(CACHE_HASH_BUF);
const CACHE_HASH_U32 = new Uint32Array(CACHE_HASH_BUF);

/** Mix one float's exact bits into a 32-bit hash (no quantization, no alloc). */
function mixFloat(h, value) {
  CACHE_HASH_F32[0] = value === 0 ? 0 : value;
  let x = (CACHE_HASH_U32[0] ^ h) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}

function mixInt(h, value) {
  let x = ((value | 0) ^ h) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}

function mixStr(h, str) {
  const len = str.length;
  h = mixInt(h, len);
  for (let i = 0; i < len; i += 1) h = mixInt(h, str.charCodeAt(i));
  return h;
}

function mixMatrix(h, elements) {
  if (!elements) return mixInt(h, 0);
  const len = elements.length;
  h = mixInt(h, len);
  for (let i = 0; i < len; i += 1) h = mixFloat(h, elements[i]);
  return h;
}

function mixAnchorCandidates(h, entry) {
  const candidates = entry.anchorCandidates;
  if (!candidates) return mixInt(h, 0);
  if (typeof candidates.cacheKey === 'string') {
    h = mixInt(h, 1);
    return mixStr(h, candidates.cacheKey);
  }
  if (!Array.isArray(candidates)) return mixInt(h, 0);
  h = mixInt(h, 2);
  h = mixInt(h, candidates.length);
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const point = candidate?.point || candidate?.position || candidate;
    h = mixFloat(h, point?.x ?? NaN);
    h = mixFloat(h, point?.y ?? NaN);
    h = mixFloat(h, point?.z ?? NaN);
    if (candidate?.source) h = mixStr(h, String(candidate.source));
    else h = mixInt(h, 0);
    h = mixFloat(h, Number.isFinite(candidate?.confidence) ? candidate.confidence : 0);
  }
  return h;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pointStrictlyInsideRect(point, rect) {
  const epsilon = 1e-7;
  return point.x > rect.x + epsilon && point.x < rect.x + rect.w - epsilon
    && point.y > rect.y + epsilon && point.y < rect.y + rect.h - epsilon;
}

/** Positive-interior segment/AABB intersection; boundary touches are allowed. */
function segmentIntersectsRect(a, b, rect) {
  const epsilon = 1e-7;
  const r = {
    x: rect.x + epsilon, y: rect.y + epsilon,
    w: Math.max(0, rect.w - epsilon * 2), h: Math.max(0, rect.h - epsilon * 2),
  };
  if (!(r.w > 0 && r.h > 0)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, a.x - r.x) && clip(dx, r.x + r.w - a.x)
    && clip(-dy, a.y - r.y) && clip(dy, r.y + r.h - a.y)
    && t1 - t0 > epsilon;
}

/** Strict proper crossing: collinear and endpoint-only contact is not a crossing. */
function segmentsProperlyCross(a, b, c, d) {
  const orientation = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const epsilon = 1e-7;
  return ((o1 > epsilon && o2 < -epsilon) || (o1 < -epsilon && o2 > epsilon))
    && ((o3 > epsilon && o4 < -epsilon) || (o3 < -epsilon && o4 > epsilon));
}

function leaderPathLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return length;
}

function simplifyLeaderPath(points) {
  if (points.length <= 2) return points.map((point) => ({ ...point }));
  const out = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const bcx = c.x - b.x;
    const bcy = c.y - b.y;
    const cross = abx * bcy - aby * bcx;
    const dot = abx * bcx + aby * bcy;
    if (Math.abs(cross) > 1e-6 || dot < 0) out.push({ ...b });
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

function pointGapSq(x, y, r) {
  const dx = Math.max(r.x - x, 0, x - r.x - r.w);
  const dy = Math.max(r.y - y, 0, y - r.y - r.h);
  return dx * dx + dy * dy;
}

/**
 * How badly a number stands at its fort, in px: how far off, how much of the
 * fort it hides, and how far it hangs off a corner instead of standing right
 * above, below or beside it, where a child reads it at a glance.
 */
function standingCost(rect, body, ownRect) {
  const dx = Math.abs(rect.x + rect.w / 2 - body.x - body.w / 2);
  const dy = Math.abs(rect.y + rect.h / 2 - body.y - body.h / 2);
  const corner = Math.min(Math.max(0, dx - rect.w / 2), Math.max(0, dy - rect.h / 2));
  return rectGap(rect, body) + overlapArea(rect, ownRect) / ROOF_PX2_PER_PX + corner + Math.min(dx, dy) / 8;
}

export class LabelBatch {
  constructor(parent, options = {}) {
    this.capacity = options.capacity ?? 32;
    this.maxQuadsPerLabel = options.maxQuadsPerLabel ?? 8;
    this.maxLeaderSegments = Math.max(1, Math.min(MAX_LEADER_SEGMENTS, options.maxLeaderSegments ?? MAX_LEADER_SEGMENTS));
    // Chip + plate + two digits + arrow + every routed segment + alternate-dot
    // must fit. Reject an over-long route instead of truncating it or writing
    // past the attributes.
    this.quadsPerLabelCapacity = Math.max(8, this.maxQuadsPerLabel, this.maxLeaderSegments + 5);
    // Readability target: ACTUAL rasterized digit cap height in CSS px
    // (docs/research/readable-numbers.md product target >= 24; may be a
    // function(viewport) for viewport-responsive sizing). The old default 16
    // measured 17-19px rendered and was reported unreadable.
    this.targetDigitPx = options.targetDigitPx ?? 24;
    this.minQuadH = options.minQuadH ?? 0.05;
    // Raised from 8: at the rig's minimum zoom (0.55) on the smallest supported
    // viewport the needed quad height is ~3.2 world units at a 28px target, so
    // supported zoom-out can no longer silently clamp digits below the target.
    // Beyond the supported range fitClamped reports honestly.
    this.maxQuadH = options.maxQuadH ?? 16;
    this.anchorClearance = options.anchorClearance ?? 0.15;
    this.capLabel = options.capLabel ?? 'MAX';
    this.capAt = options.capAt ?? 99;
    this.digitCapFraction = options.digitCapFraction ?? DIGIT_CAP_FRACTION;
    this.cameraProvider = options.cameraProvider ?? null;
    this.viewportProvider = options.viewportProvider ?? null;
    this.viewport = options.viewport ?? null;
    this.safeInsetsProvider = options.safeInsetsProvider ?? null;
    this.safeInsets = options.safeInsets ?? null;
    // Floating UI buttons inside the safe rectangle (e.g. Pip's think/hourglass button on
    // phones) are screen-space obstacles labels must not sit under (visual audit 2026-12).
    this.uiObstaclesProvider = options.uiObstaclesProvider ?? null;
    this.safeMargin = options.safeMargin ?? DEFAULT_SAFE_MARGIN_PX;
    this.labelGap = options.labelGap ?? DEFAULT_LABEL_GAP_PX;
    this.obstaclePadding = options.obstaclePadding ?? DEFAULT_OBSTACLE_PADDING_PX;
    this.rasterMargin = options.rasterMargin ?? DEFAULT_RASTER_MARGIN_PX;
    this.leaderThreshold = options.leaderThreshold ?? 12;
    this.leaderClearance = options.leaderClearance ?? DEFAULT_LEADER_CLEARANCE_PX;
    this.leaderRouting = options.leaderRouting !== false;
    this.leaderCrossingPenalty = options.leaderCrossingPenalty ?? DEFAULT_LEADER_CROSSING_PENALTY_PX;
    this.maxAnchorCandidates = Math.max(0, Math.min(MAX_ANCHOR_CANDIDATES, options.maxAnchorCandidates ?? MAX_ANCHOR_CANDIDATES));
    this.leaderOptimizationPasses = Math.max(0, Math.min(2, options.leaderOptimizationPasses ?? 2));
    this.leaderRepairPasses = Math.max(0, Math.min(4, options.leaderRepairPasses ?? 4));
    this.maxCandidates = options.maxCandidates ?? 2048;
    this.repairNodeCap = options.repairNodeCap ?? 4000;
    this.placementMode = options.placementMode === 'legacy' ? 'legacy' : 'screen';
    this._activeCamera = null;
    this._activeViewport = null;
    this._activeViewportSource = null;
    this.fitClamped = false;
    this.collisionStats = {
      mode: 'not-synced', cap: this.maxCandidates, maxStagger: 0, unresolved: 0,
      candidateTests: 0, repairNodes: 0, indicatorCount: 0, offscreenAnchors: [],
    };
    this.enabled = true;
    this.stats = { writes: 0, syncs: 0 };

    // --- Static atlas, drawn once -----------------------------------------
    const factory = options.canvasFactory ?? (() => document.createElement('canvas'));
    this.canvas = factory();
    this.canvas.width = ATLAS_W;
    this.canvas.height = ATLAS_H;
    const ctx = this.canvas.getContext('2d');
    this.atlasRects = new Map();
    const registerFurniture = () => {
      this.atlasRects.set('leader', pixelRectToUv(360, 0, LEADER_W, TILE_H));
      this.atlasRects.set('arrow', pixelRectToUv(384, 0, ARROW_W, TILE_H));
      this.atlasRects.set('dot', pixelRectToUv(448, 0, DOT_W, TILE_H));
    };
    const plateY = (TILE_H - PLATE_H) / 2;
    const registerPlates = () => {
      for (const cell of PLATE_CELLS) this.atlasRects.set(cell.key, pixelRectToUv(cell.px, plateY, cell.w, PLATE_H));
    };
    if (ctx) {
      ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
      const owners = ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'];
      owners.forEach((owner, i) => {
        drawChip(ctx, owner, i * CHIP_W, 0);
        this.atlasRects.set(`chip:${owner}`, pixelRectToUv(i * CHIP_W, 0, CHIP_W, TILE_H));
      });
      for (let d = 0; d <= 9; d++) {
        drawGlyph(ctx, String(d), d * DIGIT_W, TILE_H, DIGIT_W, DIGIT_FONT_PX);
        this.atlasRects.set(`digit:${d}`, pixelRectToUv(d * DIGIT_W, TILE_H, DIGIT_W, TILE_H));
      }
      drawGlyph(ctx, this.capLabel, 10 * DIGIT_W, TILE_H, MAX_W, CAP_FONT_PX);
      this.atlasRects.set('cap', pixelRectToUv(10 * DIGIT_W, TILE_H, MAX_W, TILE_H));
      drawLeader(ctx, 360, 0);
      drawArrow(ctx, 384, 0);
      drawDot(ctx, 448, 0);
      for (const cell of PLATE_CELLS) drawPlate(ctx, cell.px, plateY, cell.w, PLATE_H);
      registerPlates();
      registerFurniture();
    } else {
      ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'].forEach((owner, i) => {
        this.atlasRects.set(`chip:${owner}`, pixelRectToUv(i * CHIP_W, 0, CHIP_W, TILE_H));
      });
      for (let d = 0; d <= 9; d++) this.atlasRects.set(`digit:${d}`, pixelRectToUv(d * DIGIT_W, TILE_H, DIGIT_W, TILE_H));
      this.atlasRects.set('cap', pixelRectToUv(10 * DIGIT_W, TILE_H, MAX_W, TILE_H));
      registerPlates();
      registerFurniture();
    }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    // --- One mesh, instanced quads, one draw call --------------------------
    const base = new THREE.PlaneGeometry(1, 1);
    base.translate(0, 0.5, 0); // origin at bottom-center
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = base.index;
    this.geometry.attributes.position = base.attributes.position;
    this.geometry.attributes.uv = base.attributes.uv;
    this.maxQuads = this.capacity * this.quadsPerLabelCapacity;
    this.aCenter = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aUv = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aOffset = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aRotation = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads), 1).setUsage(THREE.DynamicDrawUsage);
    this.aKind = new THREE.InstancedBufferAttribute(new Float32Array(this.maxQuads), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aCenter', this.aCenter);
    this.geometry.setAttribute('aSize', this.aSize);
    this.geometry.setAttribute('aUv', this.aUv);
    this.geometry.setAttribute('aOffset', this.aOffset);
    this.geometry.setAttribute('aRotation', this.aRotation);
    this.geometry.setAttribute('aKind', this.aKind);
    this.geometry.instanceCount = 0;
    this.material = new THREE.RawShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uAtlas: { value: this.texture }, uKindFilter: { value: -1 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'LabelBatch atlas labels + leaders (1 draw call)';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    parent.add(this.mesh);
    this.parent = parent;

    // --- Pooling state ------------------------------------------------------
    this.slots = new Map();
    this.freeSlots = [];
    for (let i = this.capacity - 1; i >= 0; i--) this.freeSlots.push(i);
    this.layout = new Map();
    this.quadH = this.fitQuadHeight();
    this._lastOrderKey = '';
    this._screenCache = null;
    this.cacheStats = { hits: 0, misses: 0 };
    this._leaderRouteEvaluations = 0;
    this.leaderOptimizationStats = null;
  }

  setCameraProvider(fn) { this.cameraProvider = fn || null; this._screenCache = null; this.quadH = this.fitQuadHeight(); }
  setViewportProvider(fn) { this.viewportProvider = fn || null; this._screenCache = null; this.quadH = this.fitQuadHeight(); }
  setUiObstaclesProvider(fn) { this.uiObstaclesProvider = fn || null; this._screenCache = null; }

  /** CSS-pixel rects of floating chrome labels must avoid ([] in Node / lab pages). */
  _uiObstacles(viewport) {
    let rects = this.uiObstaclesProvider?.();
    if (!rects && globalThis.document && typeof globalThis.document.querySelectorAll === 'function') {
      rects = [];
      try {
        for (const el of globalThis.document.querySelectorAll(UI_OBSTACLE_SELECTOR)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
        }
      } catch { rects = []; }
    }
    return (rects || []).filter((r) => r && r.w > 0 && r.h > 0 && r.x < viewport.width && r.y < viewport.height && r.x + r.w > 0 && r.y + r.h > 0)
      .map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
  }

  setSafeInsets(insets) { this.safeInsets = insets || null; this._screenCache = null; }
  setPlacementMode(mode) {
    this.placementMode = mode === 'legacy' ? 'legacy' : 'screen';
    this._screenCache = null;
    this.collisionStats = { ...this.collisionStats, mode: this.placementMode };
  }
  setViewport(width, height) {
    this.viewport = { width, height };
    this._screenCache = null;
    this.quadH = this.fitQuadHeight();
  }
  setEnabled(enabled) {
    this.enabled = enabled;
    this.mesh.visible = enabled;
    if (!enabled) this.geometry.instanceCount = 0;
    else this.geometry.instanceCount = [...this.layout.values()].reduce((count, layout) => count + layout.quads.length, 0);
  }

  /** CSS px per world unit, including orthographic zoom and frustum changes. */
  static pxPerWorld(camera, cssHeight) {
    if (!camera || !(cssHeight > 0)) return 0;
    if (camera.isOrthographicCamera) {
      camera.updateProjectionMatrix();
      const scaleY = Math.abs(camera.projectionMatrix.elements[5]);
      if (scaleY > 0) return cssHeight * scaleY / 2;
    }
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    const viewH = (camera.top - camera.bottom) / zoom;
    return viewH > 0 ? cssHeight / viewH : 0;
  }

  static pxPerWorldX(camera, cssWidth) {
    if (!camera || !(cssWidth > 0)) return 0;
    if (camera.isOrthographicCamera) {
      camera.updateProjectionMatrix();
      const scaleX = Math.abs(camera.projectionMatrix.elements[0]);
      if (scaleX > 0) return cssWidth * scaleX / 2;
    }
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    const viewW = (camera.right - camera.left) / zoom;
    return viewW > 0 ? cssWidth / viewW : 0;
  }

  _viewportNow() {
    const supplied = this.viewportProvider?.();
    const value = supplied || this.viewport;
    this._activeViewportSource = value || null;
    if (!value) return null;
    const width = Array.isArray(value) ? value[0] : value.width;
    const height = Array.isArray(value) ? value[1] : value.height;
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
      ? { width, height }
      : null;
  }

  /** Resolved readability target in CSS px (number or function(viewport)). */
  _targetDigitPxNow() {
    const value = typeof this.targetDigitPx === 'function'
      ? this.targetDigitPx(this._activeViewport || this._viewportNow())
      : this.targetDigitPx;
    return Number.isFinite(value) && value > 0 ? value : 24;
  }

  pxPerWorld() {
    const camera = this.cameraProvider?.() || null;
    const viewport = this._viewportNow();
    this._activeCamera = camera;
    this._activeViewport = viewport;
    if (camera && viewport) {
      camera.updateMatrixWorld?.();
      return LabelBatch.pxPerWorld(camera, viewport.height);
    }
    return REFERENCE_PX_PER_WORLD;
  }

  fitQuadHeight(targetPx = null) {
    const pxPerWorld = this.pxPerWorld();
    if (!(pxPerWorld > 0)) { this.fitClamped = true; return this.minQuadH; }
    const needed = (targetPx ?? this._targetDigitPxNow()) / (this.digitCapFraction * pxPerWorld);
    this.fitClamped = needed < this.minQuadH || needed > this.maxQuadH;
    return Math.min(this.maxQuadH, Math.max(this.minQuadH, needed));
  }

  predictedDigitPx() {
    return this.digitCapFraction * this.quadH * this.pxPerWorld();
  }

  _glyphsFor(troops) {
    if (troops >= this.capAt) return ['cap'];
    const text = String(Math.max(0, Math.min(99, Math.floor(troops))));
    return text.split('').map((ch) => `digit:${ch}`);
  }

  /** World-space measures of one number: owner chip, gap and plate. */
  _layoutFor(entry, quadH, glyphs, narrow = false) {
    const chipW = quadH * (CHIP_W / TILE_H);
    // Gap between the owner chip and the number plate; digits themselves have
    // ZERO inter-digit gap (fixed tabular cells touch on one continuous plate).
    const gap = quadH * (narrow ? NARROW_GAP : 0.05);
    const glyphWs = glyphs.map((g) => quadH * ((g === 'cap' ? MAX_W : DIGIT_W) / TILE_H));
    const numberW = glyphWs.reduce((a, w) => a + w, 0);
    const isCap = glyphs[0] === 'cap';
    const plateKey = isCap ? 'plate:max' : `plate:${glyphs.length}`;
    const plateW = quadH * (((isCap ? MAX_W : DIGIT_W * glyphs.length) + PLATE_PAD_X * 2) / TILE_H);
    const plateH = quadH * (PLATE_H / TILE_H);
    const width = chipW + gap + plateW;
    return { entry, glyphs, quadH, chipW, gap, glyphWs, numberW, plateKey, plateW, plateH, width, stagger: 0, screenSpace: false };
  }

  /**
   * The number size for this island: full size when every number can be read
   * at its own fort, else one step smaller if that reads better, and the
   * smallest only when the numbers do not fit at their forts otherwise. Chosen
   * once per scene (island, screen, camera), with room for two digits
   * everywhere, so a number never changes size while troops grow.
   */
  _sizeForScene(entries, camera, viewport) {
    const full = this._targetDigitPxNow();
    camera.updateMatrixWorld?.();
    const insets = this._safeInsets(viewport);
    const round = (v) => Math.round(v * 100) / 100;
    const shown = entries.filter((e) => e.visible !== false);
    const key = [
      full, viewport.width, viewport.height, insets.left, insets.right, insets.top, insets.bottom,
      ...camera.projectionMatrix.elements.map(round), ...camera.matrixWorldInverse.elements.map(round),
      ...this._uiObstacles(viewport).flatMap((r) => [r.x, r.y, r.w, r.h]),
      ...shown.flatMap((e) => [e.id, round(e.x), round(e.z)]),
    ].join(',');
    if (key === this._sizeKey) return this._size;
    const smallest = full * SIZE_STEPS[SIZE_STEPS.length - 1];
    const attempt = (px, smallId) => {
      const layouts = shown.map((e) => {
        const own = e.id === smallId ? smallest : px;
        return this._layoutFor(e, this.fitQuadHeight(own), e.troops >= this.capAt ? ['cap'] : ['digit:8', 'digit:8'], own < full);
      });
      const { far, unclear } = this._placeGreedy(layouts, this._prepareScene(layouts, entries, camera, viewport));
      return { px, smallId: far.length ? null : smallId, unclear, far };
    };
    let best = null;
    for (const step of SIZE_STEPS.slice(0, -1)) {
      let result = attempt(full * step, null);
      // One number that does not fit is made small alone; the rest stay.
      if (step < 1 && !best && result.far.length === 1) result = attempt(full * step, result.far[0]);
      if (result.far.length || (best && result.unclear >= best.unclear)) continue;
      best = result;
      if (!best.unclear) break;
    }
    this._sizeKey = key;
    this._size = best || { px: smallest, smallId: null };
    return this._size;
  }

  _acquireSlot(id) {
    let slot = this.slots.get(id);
    if (slot) return slot;
    const index = this.freeSlots.pop();
    if (index === undefined) return null;
    slot = { id, index, key: '', quadStart: index * this.quadsPerLabelCapacity, quadCount: 0 };
    this.slots.set(id, slot);
    return slot;
  }

  _releaseSlot(id) {
    const slot = this.slots.get(id);
    if (!slot) return;
    this.slots.delete(id);
    this.layout.delete(id);
    this.freeSlots.push(slot.index);
    this.freeSlots.sort((a, b) => b - a);
  }

  /** Project local coordinates through the same mesh/camera chain as VERT. */
  _projector(camera, cssW, cssH) {
    camera.updateMatrixWorld?.();
    camera.updateProjectionMatrix?.();
    this.mesh.updateWorldMatrix(true, false);
    const meshMatrix = this.mesh.matrixWorld;
    return (x, y, z) => {
      const v = new THREE.Vector3(x, y, z)
        .applyMatrix4(meshMatrix)
        .applyMatrix4(camera.matrixWorldInverse)
        .applyMatrix4(camera.projectionMatrix);
      const w = v.w || 1;
      return { x: (v.x / w * 0.5 + 0.5) * cssW, y: (1 - (v.y / w * 0.5 + 0.5)) * cssH };
    };
  }

  _viewProjector(camera, cssW, cssH) {
    camera.updateMatrixWorld?.();
    camera.updateProjectionMatrix?.();
    this.mesh.updateWorldMatrix(true, false);
    const meshMatrix = this.mesh.matrixWorld;
    const viewMatrix = camera.matrixWorldInverse;
    const projection = camera.projectionMatrix;
    const toView = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(meshMatrix).applyMatrix4(viewMatrix);
    const toCss = (view) => {
      const p = view.clone().applyMatrix4(projection);
      const w = p.w || 1;
      return { x: (p.x / w * 0.5 + 0.5) * cssW, y: (1 - (p.y / w * 0.5 + 0.5)) * cssH };
    };
    return { toView, toCss };
  }

  _projectBox(box, project) {
    if (!box?.min || !box?.max) return null;
    const min = Array.isArray(box.min) ? box.min : box.min.toArray();
    const max = Array.isArray(box.max) ? box.max : box.max.toArray();
    const points = [];
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) points.push(project(x, y, z));
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  _safeInsets(viewport) {
    const source = this._activeViewportSource;
    let supplied = this.safeInsetsProvider?.();
    if (!supplied && source && typeof source.measureSafeInsets === 'function') supplied = source.measureSafeInsets({ foldedCoach: false });
    if (!supplied) supplied = source?.safeInsets || this.safeInsets;
    // Standalone/proof pages have no BoardScene provider. Use the same chrome
    // ids as BoardScene when available, but keep Node and lab pages deterministic.
    if (!supplied && globalThis.document && typeof globalThis.document.getElementById === 'function') {
      try {
        const doc = globalThis.document;
        const hud = doc.getElementById('game-hud')?.getBoundingClientRect();
        const bottom = doc.getElementById('game-bottom')?.getBoundingClientRect();
        const controls = doc.getElementById('camera-controls');
        const controlsRect = controls?.getBoundingClientRect();
        let left = 0;
        let right = 0;
        if (controlsRect?.width) {
          if (controlsRect.left + controlsRect.width / 2 < viewport.width / 2) {
            left = Math.max(0, controlsRect.right ?? (controlsRect.left + controlsRect.width));
          } else {
            right = Math.max(0, viewport.width - controlsRect.left);
          }
        }
        supplied = {
          top: hud?.height ? Math.max(0, hud.bottom) : 0,
          bottom: bottom?.height ? Math.max(0, viewport.height - bottom.top) : 0,
          right,
          left,
        };
      } catch { supplied = null; }
    }
    const value = supplied || {};
    const number = (v) => Number.isFinite(v) ? Math.max(0, v) : 0;
    return {
      left: number(value.left) + this.safeMargin,
      right: number(value.right) + this.safeMargin,
      top: number(value.top) + this.safeMargin,
      bottom: number(value.bottom) + this.safeMargin,
    };
  }

  _boundsFor(viewport, layouts) {
    const insets = this._safeInsets(viewport);
    const withRasterRail = (value) => ({
      minX: value.minX + this.rasterMargin, minY: value.minY + this.rasterMargin,
      maxX: value.maxX - this.rasterMargin, maxY: value.maxY - this.rasterMargin,
    });
    let bounds = withRasterRail({
      minX: insets.left, minY: insets.top,
      maxX: viewport.width - insets.right, maxY: viewport.height - insets.bottom,
    });
    const maxW = Math.max(0, ...layouts.map((l) => l.widthPx));
    const maxH = Math.max(0, ...layouts.map((l) => l.heightPx));
    let clamped = false;
    if (bounds.maxX - bounds.minX < maxW || bounds.maxY - bounds.minY < maxH) {
      clamped = true;
      bounds = withRasterRail({ minX: this.safeMargin, minY: this.safeMargin, maxX: viewport.width - this.safeMargin, maxY: viewport.height - this.safeMargin });
    }
    if (bounds.maxX - bounds.minX < maxW || bounds.maxY - bounds.minY < maxH) {
      clamped = true;
      bounds = withRasterRail({ minX: 0, minY: 0, maxX: viewport.width, maxY: viewport.height });
    }
    if (bounds.maxX - bounds.minX < maxW || bounds.maxY - bounds.minY < maxH) {
      // Too small for the requested label + rail: retain an honest clamped
      // report rather than silently claiming the safe area was satisfied.
      clamped = true;
      bounds = { minX: 0, minY: 0, maxX: viewport.width, maxY: viewport.height };
    }
    return { bounds, insets, clamped, rasterMargin: this.rasterMargin };
  }

  _createCandidateState(l, anchor, bounds, ownRect = null) {
    const w = l.widthPx;
    const h = l.heightPx;
    const found = new Map();
    const maxX = Math.max(bounds.minX, bounds.maxX - w);
    const maxY = Math.max(bounds.minY, bounds.maxY - h);
    const minX = bounds.minX;
    const minY = bounds.minY;
    const add = (x, y, kind, penalty = 0, stagger = 0) => {
      const rx = clamp(x, minX, maxX);
      const ry = clamp(y, minY, maxY);
      const distance = ownRect
        ? Math.hypot(
          Math.max(ownRect.x - (rx + w), rx - (ownRect.x + ownRect.w), 0),
          Math.max(ownRect.y - (ry + h), ry - (ownRect.y + ownRect.h), 0),
        )
        : Math.hypot(rx + w / 2 - anchor.x, ry + h - anchor.y);
      const cost = distance + penalty;
      const key = `${rx.toFixed(3)}|${ry.toFixed(3)}|${w.toFixed(3)}|${h.toFixed(3)}`;
      const previous = found.get(key);
      if (!previous || cost < previous.cost) {
        found.set(key, { rect: { x: rx, y: ry, w, h }, kind, stagger, cost });
      }
    };
    return {
      l, anchor, bounds, ownRect, w, h, found, add,
      localReady: false, fullReady: false,
      localCandidates: null, fullCandidates: null,
    };
  }

  _addTier1Candidates(state) {
    const { w, h, anchor, ownRect, add } = state;
    const gap = this.labelGap + 4;
    // Tier 1: High-priority tight-hug candidates directly around the own fort
    // silhouette so unobstructed labels stay unmistakably attached before rings or grid.
    if (ownRect) {
      const hugGap = this.obstaclePadding * 2 + 2;
      const ownCenterX = ownRect.x + ownRect.w / 2 - w / 2;
      const ownCheekY = ownRect.y + ownRect.h * 0.45 - h / 2;
      add(ownCenterX, ownRect.y - h - hugGap, 'own-top', 0, 0);
      add(ownCenterX, ownRect.y + ownRect.h + hugGap, 'own-bottom', 1, 0);
      add(ownRect.x - w - hugGap, ownCheekY, 'own-left', 2, 0);
      add(ownRect.x + ownRect.w + hugGap, ownCheekY, 'own-right', 2, 0);
      add(ownRect.x - w - hugGap, ownRect.y - h - hugGap, 'own-top-left', 3, 0);
      add(ownRect.x + ownRect.w + hugGap, ownRect.y - h - hugGap, 'own-top-right', 3, 0);
      add(ownRect.x - w - hugGap, ownRect.y + ownRect.h + hugGap, 'own-bottom-left', 3, 0);
      add(ownRect.x + ownRect.w + hugGap, ownRect.y + ownRect.h + hugGap, 'own-bottom-right', 3, 0);
    }
    // Preferred local candidates: above/below, left/right and diagonals.
    add(anchor.x - w / 2, anchor.y - h, 'above', 0, 0);
    add(anchor.x - w / 2, anchor.y + gap, 'below', 2, 1);
    add(anchor.x - gap - w, anchor.y - h / 2, 'left', 4, 1);
    add(anchor.x + gap, anchor.y - h / 2, 'right', 4, 1);
    add(anchor.x - gap - w, anchor.y - h - gap, 'above-left', 5, 1);
    add(anchor.x + gap, anchor.y - h - gap, 'above-right', 5, 1);
    add(anchor.x - gap - w, anchor.y + gap, 'below-left', 6, 1);
    add(anchor.x + gap, anchor.y + gap, 'below-right', 6, 1);
  }

  _addTier2Candidates(state) {
    const { w, h, anchor, add } = state;
    const gap = this.labelGap + 4;
    // Tier 2: Horizontal and vertical rings provide real 2D alternatives,
    // rather than repeatedly raising a label until it leaves the viewport.
    for (let k = 1; k <= 6; k++) {
      const dx = k * (w + gap);
      const dy = k * (h + gap);
      add(anchor.x - w / 2 + dx, anchor.y - h, 'horizontal-right', 5 + k * 2, k);
      add(anchor.x - w / 2 - dx, anchor.y - h, 'horizontal-left', 5 + k * 2, k);
      add(anchor.x - w / 2, anchor.y - h + dy, 'vertical-down', 5 + k * 2, k);
      add(anchor.x - w / 2, anchor.y - h - dy, 'vertical-up', 5 + k * 2, k);
    }
  }

  _addTier3Candidates(state) {
    const { w, h, bounds, add } = state;
    // Tier 3: Edge rails, corners, and full-viewport deterministic grid for
    // offscreen anchors or dense clusters when local tiers are blocked.
    const stepX = Math.max(20, Math.min(48, w * 0.60));
    const stepY = Math.max(20, Math.min(48, h * 0.80));
    for (let x = bounds.minX; x <= bounds.maxX - w + 1e-6; x += stepX) {
      add(x, bounds.minY, 'edge-top', 18);
      add(x, bounds.maxY - h, 'edge-bottom', 18);
    }
    for (let y = bounds.minY; y <= bounds.maxY - h + 1e-6; y += stepY) {
      add(bounds.minX, y, 'edge-left', 18);
      add(bounds.maxX - w, y, 'edge-right', 18);
    }
    add(bounds.minX, bounds.minY, 'corner', 16);
    add(bounds.maxX - w, bounds.minY, 'corner', 16);
    add(bounds.minX, bounds.maxY - h, 'corner', 16);
    add(bounds.maxX - w, bounds.maxY - h, 'corner', 16);
    for (let y = bounds.minY; y <= bounds.maxY - h + 1e-6; y += stepY) {
      for (let x = bounds.minX; x <= bounds.maxX - w + 1e-6; x += stepX) add(x, y, 'grid', 12);
    }
    // Always include the exact far edges, even when the loop step did not land
    // on them. The fixed cap limits work, not collision strictness.
    add(bounds.maxX - w, bounds.minY, 'edge-top', 18);
    add(bounds.maxX - w, bounds.maxY - h, 'edge-bottom', 18);
    add(bounds.minX, bounds.maxY - h, 'edge-left', 18);
    add(bounds.maxX - w, bounds.maxY - h, 'edge-right', 18);
  }

  _finalizeCandidates(found) {
    return [...found.values()]
      .sort((a, b) => a.cost - b.cost || a.rect.y - b.rect.y || a.rect.x - b.rect.x || (String(a.kind) < String(b.kind) ? -1 : String(a.kind) > String(b.kind) ? 1 : 0))
      .slice(0, this.maxCandidates);
  }

  _ensureLocalCandidates(state) {
    if (!state.localReady) {
      this._addTier1Candidates(state);
      this._addTier2Candidates(state);
      state.localCandidates = this._finalizeCandidates(state.found);
      state.localReady = true;
    }
    return state.localCandidates;
  }

  _ensureFullCandidates(state) {
    if (!state.localReady) this._ensureLocalCandidates(state);
    if (!state.fullReady) {
      this._addTier3Candidates(state);
      state.fullCandidates = this._finalizeCandidates(state.found);
      state.fullReady = true;
    }
    return state.fullCandidates;
  }

  _candidates(l, anchor, bounds, ownRect = null) {
    const state = this._createCandidateState(l, anchor, bounds, ownRect);
    return this._ensureFullCandidates(state);
  }

  _prepareObstacleBounds(obstacles) {
    const op = this.obstaclePadding;
    const out = new Array(obstacles.length);
    for (let i = 0; i < obstacles.length; i += 1) {
      const obs = obstacles[i];
      const r = obs.rect;
      out[i] = { id: obs.id, x0: r.x - op, y0: r.y - op, x1: r.x + r.w + op, y1: r.y + r.h + op };
    }
    return out;
  }

  _inflateLabelBound(id, rect) {
    const lg = this.labelGap * 0.5;
    return { id, x0: rect.x - lg, y0: rect.y - lg, x1: rect.x + rect.w + lg, y1: rect.y + rect.h + lg };
  }

  _hasConflictPrepared(rect, preObstacles, prePlaced, ignoreId = null) {
    const op = this.obstaclePadding;
    const oax0 = rect.x - op;
    const oay0 = rect.y - op;
    const oax1 = rect.x + rect.w + op;
    const oay1 = rect.y + rect.h + op;
    for (let i = 0; i < preObstacles.length; i += 1) {
      const o = preObstacles[i];
      if (oax0 < o.x1 && oax1 > o.x0 && oay0 < o.y1 && oay1 > o.y0) return true;
    }
    const lg = this.labelGap * 0.5;
    const lax0 = rect.x - lg;
    const lay0 = rect.y - lg;
    const lax1 = rect.x + rect.w + lg;
    const lay1 = rect.y + rect.h + lg;
    for (let i = 0; i < prePlaced.length; i += 1) {
      const p = prePlaced[i];
      if (!p || p.id === ignoreId) continue;
      if (lax0 < p.x1 && lax1 > p.x0 && lay0 < p.y1 && lay1 > p.y0) return true;
    }
    return false;
  }

  _conflictPrepared(rect, preObstacles, prePlaced, ignoreId = null) {
    let area = 0;
    let hits = 0;
    const op = this.obstaclePadding;
    const oax0 = rect.x - op;
    const oay0 = rect.y - op;
    const oax1 = rect.x + rect.w + op;
    const oay1 = rect.y + rect.h + op;
    for (let i = 0; i < preObstacles.length; i += 1) {
      const o = preObstacles[i];
      const ox = Math.min(oax1, o.x1) - Math.max(oax0, o.x0);
      if (ox > 0) {
        const oy = Math.min(oay1, o.y1) - Math.max(oay0, o.y0);
        if (oy > 0) { area += ox * oy; hits += 1; }
      }
    }
    const lg = this.labelGap * 0.5;
    const lax0 = rect.x - lg;
    const lay0 = rect.y - lg;
    const lax1 = rect.x + rect.w + lg;
    const lay1 = rect.y + rect.h + lg;
    for (let i = 0; i < prePlaced.length; i += 1) {
      const p = prePlaced[i];
      if (!p || p.id === ignoreId) continue;
      const ox = Math.min(lax1, p.x1) - Math.max(lax0, p.x0);
      if (ox > 0) {
        const oy = Math.min(lay1, p.y1) - Math.max(lay0, p.y0);
        if (oy > 0) { area += ox * oy; hits += 1; }
      }
    }
    return { area, hits };
  }

  _conflict(rect, obstacles, placed, ignoreId = null) {
    let area = 0;
    let hits = 0;
    const op = this.obstaclePadding;
    const oax0 = rect.x - op;
    const oay0 = rect.y - op;
    const oax1 = rect.x + rect.w + op;
    const oay1 = rect.y + rect.h + op;
    for (let i = 0; i < obstacles.length; i += 1) {
      const r = obstacles[i].rect;
      const ox = Math.min(oax1, r.x + r.w + op) - Math.max(oax0, r.x - op);
      if (ox > 0) {
        const oy = Math.min(oay1, r.y + r.h + op) - Math.max(oay0, r.y - op);
        if (oy > 0) { area += ox * oy; hits += 1; }
      }
    }
    const lg = this.labelGap * 0.5;
    const lax0 = rect.x - lg;
    const lay0 = rect.y - lg;
    const lax1 = rect.x + rect.w + lg;
    const lay1 = rect.y + rect.h + lg;
    for (let i = 0; i < placed.length; i += 1) {
      const other = placed[i];
      if (other.id === ignoreId) continue;
      const r = other.rect;
      const ox = Math.min(lax1, r.x + r.w + lg) - Math.max(lax0, r.x - lg);
      if (ox > 0) {
        const oy = Math.min(lay1, r.y + r.h + lg) - Math.max(lay0, r.y - lg);
        if (oy > 0) { area += ox * oy; hits += 1; }
      }
    }
    return { area, hits };
  }

  /**
   * The fallback when every candidate touches something: first the smallest
   * area shared with other labels, then the smallest area hidden under a
   * button, then the least covered fort or scenery, weighed against the
   * distance from the own fort.
   */
  _leastCovering(candidates, preObstacles, prePlaced, ignoreId) {
    const buttons = preObstacles.filter((o) => String(o.id).startsWith('__ui:'));
    let best = null;
    let bestKey = [Infinity, Infinity, Infinity];
    for (const candidate of candidates) {
      const shared = this._conflictPrepared(candidate.rect, [], prePlaced, ignoreId).area;
      if (shared > bestKey[0]) continue;
      const hidden = this._conflictPrepared(candidate.rect, buttons, [], ignoreId).area;
      const covered = this._conflictPrepared(candidate.rect, preObstacles, [], ignoreId).area;
      const key = [shared, hidden, covered + candidate.cost * COVER_PX2_PER_PX];
      if (this._compareKeys(key, bestKey) < 0) {
        best = candidate;
        bestKey = key;
      }
    }
    return best;
  }

  _compareKeys(a, b) {
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  }

  _limitedDomain(domain) {
    // Backtracking is only a repair path. Keep a deterministic, diverse subset
    // so a pathological dense level cannot create an unbounded search.
    if (domain.length <= 64) return domain;
    const out = [];
    const stride = domain.length / 64;
    for (let i = 0; i < 64; i++) out.push(domain[Math.min(domain.length - 1, Math.floor(i * stride))]);
    return out;
  }

  _repairWithBacktracking(layouts, domains, obstacles, preObstacles = null) {
    const n = layouts.length;
    const limited = domains.map((domain) => this._limitedDomain(domain));
    const preparedObstacles = preObstacles || this._prepareObstacleBounds(obstacles);
    const assignment = new Array(n).fill(null);
    const preAssigned = new Array(n).fill(null);
    let nodes = 0;
    let solution = null;
    const compatible = (index, candidate) => !this._hasConflictPrepared(
      candidate.rect, preparedObstacles, preAssigned, layouts[index].entry.id,
    );
    const visit = (remaining) => {
      if (solution || nodes >= this.repairNodeCap) return;
      nodes += 1;
      if (!remaining.length) { solution = assignment.slice(); return; }
      // Minimum-remaining-values ordering, with stable id tie-breaking.
      let chosen = remaining[0];
      let chosenOptions = null;
      for (const index of remaining) {
        const options = limited[index].filter((candidate) => compatible(index, candidate));
        if (!chosenOptions || options.length < chosenOptions.length || (options.length === chosenOptions.length && String(layouts[index].entry.id) < String(layouts[chosen].entry.id))) {
          chosen = index; chosenOptions = options;
        }
      }
      const nextRemaining = remaining.filter((index) => index !== chosen);
      for (const candidate of chosenOptions || []) {
        if (nodes >= this.repairNodeCap || solution) return;
        assignment[chosen] = candidate;
        preAssigned[chosen] = this._inflateLabelBound(layouts[chosen].entry.id, candidate.rect);
        visit(nextRemaining);
        assignment[chosen] = null;
        preAssigned[chosen] = null;
      }
    };
    visit(layouts.map((_, index) => index));
    return { solution, nodes };
  }

  _rectEdge(rect, point) {
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const dx = point.x - cx;
    const dy = point.y - cy;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return { x: cx, y: rect.y };
    const scale = 1 / Math.max(Math.abs(dx) / Math.max(1, rect.w / 2), Math.abs(dy) / Math.max(1, rect.h / 2));
    return { x: cx + dx * scale, y: cy + dy * scale };
  }

  _leaderConstraints(l, layouts, obstacles, clearance = 0) {
    const constraints = [];
    for (const other of layouts) {
      if (other.entry.id === l.entry.id || !other.placement?.rect) continue;
      constraints.push({ type: 'label', id: other.entry.id, rect: inflate(other.placement.rect, clearance) });
    }
    for (const obstacle of obstacles) {
      // The destination belongs to the own fort. Other forts remain real
      // obstacles; own-fort AABB contact is reported separately by the proof.
      if (obstacle.id === l.entry.id || !obstacle.rect) continue;
      constraints.push({ type: 'obstacle', id: obstacle.id, rect: inflate(obstacle.rect, clearance) });
    }
    return constraints;
  }

  _leaderConflicts(l, points, layouts, obstacles) {
    const constraints = this._leaderConstraints(l, layouts, obstacles, 0);
    const conflicts = [];
    const seen = new Set();
    for (let segment = 1; segment < points.length; segment += 1) {
      const a = points[segment - 1];
      const b = points[segment];
      for (const constraint of constraints) {
        if (!segmentIntersectsRect(a, b, constraint.rect)) continue;
        const key = `${segment}|${constraint.type}|${constraint.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const terminal = segment === points.length - 1 && pointStrictlyInsideRect(points[segment], constraint.rect);
        conflicts.push({ segment: segment - 1, type: constraint.type, id: constraint.id, terminal });
      }
    }
    return conflicts;
  }

  _leaderSegments(leader) {
    const points = leader?.points || (leader ? [leader.start, leader.end] : []);
    const segments = [];
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      if (Math.hypot(b.x - a.x, b.y - a.y) <= 1e-7) continue;
      segments.push({ a, b, index: i - 1 });
    }
    return segments;
  }

  _crossingsBetween(a, b) {
    if (!a || !b || a.id === b.id) return [];
    const crossings = [];
    for (const sa of this._leaderSegments(a)) for (const sb of this._leaderSegments(b)) {
      if (segmentsProperlyCross(sa.a, sa.b, sb.a, sb.b)) crossings.push({ a: a.id, b: b.id, aSegment: sa.index, bSegment: sb.index });
    }
    return crossings;
  }

  _leaderPointSets(layouts, leaders = null) {
    return layouts.map((l) => {
      const leader = leaders ? leaders.get(l.entry.id) : l.leader;
      return { id: l.entry.id, points: leader?.points || (leader ? [leader.start, leader.end] : []) };
    }).filter((leader) => leader.points.length > 1);
  }

  _leaderLeaderCrossings(layouts, leaders = null) {
    const pointSets = this._leaderPointSets(layouts, leaders);
    const crossings = [];
    for (let i = 0; i < pointSets.length; i += 1) for (let j = i + 1; j < pointSets.length; j += 1) {
      crossings.push(...this._crossingsBetween(pointSets[i], pointSets[j]));
    }
    return crossings;
  }

  _crossingsWithOtherLeaders(leader, otherLeaders) {
    if (!leader) return [];
    const self = { id: leader.id, points: leader.points || [leader.start, leader.end] };
    return otherLeaders.flatMap((other) => this._crossingsBetween(self, other));
  }

  _leaderRouteCost(leader, otherLeaders = []) {
    const conflicts = leader?.conflicts || [];
    return {
      label: conflicts.filter((conflict) => conflict.type === 'label').length,
      obstacle: conflicts.filter((conflict) => conflict.type === 'obstacle').length,
      crossings: this._crossingsWithOtherLeaders(leader, otherLeaders).length,
      alternates: leader?.alternateAnchor ? 1 : 0,
      confidence: leader?.anchorConfidence || 0,
      length: leader?.lengthPx || 0,
      segments: leader?.segmentCount || 0,
    };
  }

  _compareCosts(a, b) {
    for (const key of ['label', 'obstacle', 'crossings', 'alternates', 'confidence', 'length', 'segments']) {
      const delta = (a[key] || 0) - (b[key] || 0);
      if (delta < -1e-7) return -1;
      if (delta > 1e-7) return 1;
    }
    return 0;
  }

  _layoutsCost(layouts, leaders = null) {
    const assigned = layouts.map((l) => leaders ? leaders.get(l.entry.id) : l.leader).filter(Boolean);
    const conflicts = assigned.flatMap((leader) => leader.conflicts || []);
    return {
      label: conflicts.filter((conflict) => conflict.type === 'label').length,
      obstacle: conflicts.filter((conflict) => conflict.type === 'obstacle').length,
      crossings: this._leaderLeaderCrossings(layouts, leaders).length,
      alternates: assigned.filter((leader) => leader.alternateAnchor).length,
      confidence: assigned.reduce((sum, leader) => sum + (leader.anchorConfidence || 0), 0),
      length: assigned.reduce((sum, leader) => sum + (leader.lengthPx || 0), 0),
      segments: assigned.reduce((sum, leader) => sum + (leader.segmentCount || 0), 0),
    };
  }

  _finalizeLeader(base, l, layouts, obstacles, routing) {
    const points = (base.points || [base.start, base.end]).map((point) => ({ ...point }));
    const conflicts = this._leaderConflicts(l, points, layouts, obstacles);
    let direction = base.direction || { x: 0, y: -1 };
    let segmentCount = 0;
    for (let i = 1; i < points.length; i += 1) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      const length = Math.hypot(dx, dy);
      if (!(length > 1e-7)) continue;
      segmentCount += 1;
      direction = { x: dx / length, y: dy / length };
    }
    const lengthPx = leaderPathLength(points);
    return {
      ...base, id: l.entry.id, points, routing,
      start: { ...points[0] }, end: { ...points[points.length - 1] },
      direction, lengthPx: lengthPx > 0 ? lengthPx : base.lengthPx,
      segmentCount, routingNodes: base.routingNodes || 0,
      conflicts, unresolved: conflicts.length > 0,
    };
  }

  /** Bounded deterministic visibility-graph routing with leader-crossing costs. */
  _routeLeader(direct, l, viewport, bounds, layouts, obstacles, otherLeaders = []) {
    const constraints = [
      ...this._leaderConstraints(l, layouts, [], this.leaderClearance),
      // Fort anchors often sit close to a neighbouring projected AABB. A large
      // clearance there can falsely declare the terminal unreachable; keep a
      // small rail while the actual conflict audit remains strictly zero-area.
      ...this._leaderConstraints(l, [], obstacles, Math.min(1, this.leaderClearance)),
    ];
    if (!constraints.length && !otherLeaders.length) return direct;
    // A terminal inside another fort/label cannot be reached without a
    // conflict. Alternative anchors are evaluated by the caller; never hide it.
    if (constraints.some((constraint) => pointStrictlyInsideRect(direct.start, constraint.rect)
      || pointStrictlyInsideRect(direct.end, constraint.rect))) return direct;
    // The first point lies on this rectangle's edge. Including the uninflated
    // own rect prevents a detour from doubling back across its own digits.
    constraints.push({ type: 'own-label', id: l.entry.id, rect: { ...l.placement.rect } });
    const nodes = [{ ...direct.start }, { ...direct.end }];
    const keys = new Set(nodes.map((point) => `${point.x.toFixed(3)}|${point.y.toFixed(3)}`));
    for (const constraint of constraints) {
      const r = constraint.rect;
      const corners = [
        { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y },
        { x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h },
      ];
      for (const corner of corners) {
        const point = {
          x: clamp(corner.x, bounds.minX, bounds.maxX),
          y: clamp(corner.y, bounds.minY, bounds.maxY),
        };
        const key = `${point.x.toFixed(3)}|${point.y.toFixed(3)}`;
        if (keys.has(key)) continue;
        if (constraints.some((other) => pointStrictlyInsideRect(point, other.rect))) continue;
        keys.add(key);
        nodes.push(point);
      }
    }
    const count = nodes.length;
    const distances = new Array(count).fill(Infinity);
    const previous = new Array(count).fill(-1);
    const visited = new Array(count).fill(false);
    const edgeCache = new Map();
    distances[0] = 0;
    const edgeCost = (a, b) => {
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      const key = `${low}|${high}`;
      if (edgeCache.has(key)) return edgeCache.get(key);
      const clear = constraints.every((constraint) => !segmentIntersectsRect(nodes[low], nodes[high], constraint.rect));
      const crossings = clear ? this._crossingsWithOtherLeaders({ id: l.entry.id, points: [nodes[low], nodes[high]] }, otherLeaders).length : 0;
      const result = { clear, crossings };
      edgeCache.set(key, result);
      return result;
    };
    for (let iteration = 0; iteration < count; iteration += 1) {
      let current = -1;
      for (let i = 0; i < count; i += 1) {
        if (visited[i] || !Number.isFinite(distances[i])) continue;
        if (current < 0 || distances[i] < distances[current] - 1e-9) current = i;
      }
      if (current < 0 || current === 1) break;
      visited[current] = true;
      for (let next = 0; next < count; next += 1) {
        if (next === current || visited[next]) continue;
        const edge = edgeCost(current, next);
        if (!edge.clear) continue;
        const length = Math.hypot(nodes[next].x - nodes[current].x, nodes[next].y - nodes[current].y);
        // Distance and bends remain secondary to a large, explicit crossing cost.
        const alternative = distances[current] + length + 4 + edge.crossings * this.leaderCrossingPenalty;
        if (alternative < distances[next] - 1e-9
          || (Math.abs(alternative - distances[next]) <= 1e-9 && (previous[next] < 0 || current < previous[next]))) {
          distances[next] = alternative;
          previous[next] = current;
        }
      }
    }
    if (!Number.isFinite(distances[1])) return direct;
    const indices = [1];
    for (let at = 1; previous[at] >= 0; at = previous[at]) indices.push(previous[at]);
    indices.reverse();
    const points = simplifyLeaderPath(indices.map((index) => nodes[index]));
    if (points.length - 1 > this.maxLeaderSegments) return direct;
    const candidate = this._finalizeLeader({ ...direct, points, routingNodes: count }, l, layouts, obstacles, 'visibility');
    return this._compareCosts(this._leaderRouteCost(candidate, otherLeaders), this._leaderRouteCost(direct, otherLeaders)) < 0 ? candidate : direct;
  }

  /** A number that reads at its own fort needs no line, or only a short one. */
  _makeLeader(...args) {
    const [l, , , layouts = [], obstacles = []] = args;
    if (!l.placement.atFort || l.placement.offscreen) return this._makeLongLeader(...args);
    return l.placement.line ? this._makeShortLeader(l, layouts, obstacles) : null;
  }

  _makeLongLeader(l, viewport, bounds, layouts = [], obstacles = [], anchor = null, otherLeaders = [], forceRouting = false) {
    this._leaderRouteEvaluations += 1;
    const rect = l.placement.rect;
    const primaryTarget = l.targetScreen;
    const offscreen = l.placement.offscreen;
    const target = offscreen ? primaryTarget : (anchor?.point || primaryTarget);
    const center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    const anchorMeta = {
      originalTarget: { ...primaryTarget },
      alternateAnchor: Boolean(anchor),
      anchorSource: anchor?.source || 'primary',
      anchorConfidence: anchor?.confidence ?? 0,
      anchorDistancePx: anchor ? Math.hypot(target.x - primaryTarget.x, target.y - primaryTarget.y) : 0,
    };
    if (offscreen) {
      // The fort itself is not visible, so a long line to a clamped point would
      // be ambiguous and can cross unrelated labels. Keep the complete chip,
      // digits and a direction arrow in a reserved, measured indicator slot.
      let direction = { x: target.x - center.x, y: target.y - center.y };
      const length = Math.hypot(direction.x, direction.y) || 1;
      direction = { x: direction.x / length, y: direction.y / length };
      const point = { ...center };
      return this._finalizeLeader({
        ...anchorMeta, start: point, end: point, points: [point, point], target: { x: target.x, y: target.y },
        direction, offscreen: true, indicator: true, lengthPx: 0,
      }, l, layouts, obstacles, 'offscreen-indicator');
    }
    // A natural above-anchor label needs no leader. Measure displacement from
    // that position, not the (always nonzero) distance to the label center.
    const naturalX = l.anchorScreen?.x ?? target.x;
    const naturalBottom = l.anchorScreen?.y ?? target.y;
    const displacement = Math.hypot(center.x - naturalX, rect.y + rect.h - naturalBottom);
    const displaced = displacement > this.leaderThreshold;
    if (!offscreen && !displaced) return null;
    const outsideSafeBounds = pointInside(target, viewport.width, viewport.height)
      && (target.x < bounds.minX || target.y < bounds.minY || target.x > bounds.maxX || target.y > bounds.maxY);
    const end = outsideSafeBounds || !pointInside(target, viewport.width, viewport.height)
      ? { x: clamp(target.x, bounds.minX, bounds.maxX), y: clamp(target.y, bounds.minY, bounds.maxY) }
      : { x: target.x, y: target.y };
    if (outsideSafeBounds && !anchor) {
      // The real fort anchor is onscreen but under the safe-area rail. Keep the
      // original target in evidence and show the clamped association explicitly.
      anchorMeta.alternateAnchor = true;
      anchorMeta.anchorSource = 'safe-bounds';
      anchorMeta.anchorConfidence = 0;
      anchorMeta.anchorDistancePx = Math.hypot(end.x - primaryTarget.x, end.y - primaryTarget.y);
    }
    const start = this._rectEdge(rect, end);
    const lengthPx = Math.hypot(end.x - start.x, end.y - start.y);
    let direction = { x: end.x - center.x, y: end.y - center.y };
    const directionLength = Math.hypot(direction.x, direction.y) || 1;
    direction = { x: direction.x / directionLength, y: direction.y / directionLength };
    if (lengthPx < 4) return null;
    const direct = this._finalizeLeader({
      ...anchorMeta, start, end, points: [start, end], target: { x: primaryTarget.x, y: primaryTarget.y },
      direction, offscreen, indicator: false, lengthPx,
    }, l, layouts, obstacles, 'direct');
    if (!this.leaderRouting) return direct;
    const directCost = this._leaderRouteCost(direct, otherLeaders);
    if (!forceRouting && directCost.label === 0 && directCost.obstacle === 0 && directCost.crossings === 0) return direct;
    const routed = this._routeLeader(direct, l, viewport, bounds, layouts, obstacles, otherLeaders);
    const chosen = this._compareCosts(this._leaderRouteCost(routed, otherLeaders), directCost) < 0 ? routed : direct;
    if (chosen === direct && direct.unresolved) return { ...direct, routing: 'direct-fallback' };
    return chosen;
  }

  /** A short straight line from a number into the nearest side of its own fort. */
  _makeShortLeader(l, layouts, obstacles) {
    const own = l.bodyScreen || obstacles.find((obstacle) => obstacle.id === l.entry.id)?.rect;
    if (!own) return null;
    const rect = l.placement.rect;
    const center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    const near = { x: clamp(center.x, own.x, own.x + own.w), y: clamp(center.y, own.y, own.y + own.h) };
    const inward = { x: own.x + own.w / 2 - near.x, y: own.y + own.h / 2 - near.y };
    const step = Math.min(1, SHORT_LINE_INSET_PX / (Math.hypot(inward.x, inward.y) || 1));
    const end = { x: near.x + inward.x * step, y: near.y + inward.y * step };
    const start = this._rectEdge(rect, end);
    const lengthPx = Math.hypot(end.x - start.x, end.y - start.y);
    if (lengthPx < 4) return null;
    return this._finalizeLeader({
      originalTarget: { ...l.targetScreen }, target: { ...l.targetScreen }, alternateAnchor: false,
      anchorSource: 'own-fort', anchorConfidence: 0, anchorDistancePx: 0,
      start, end, points: [start, end], offscreen: false, indicator: false, lengthPx,
      direction: { x: (end.x - start.x) / lengthPx, y: (end.y - start.y) / lengthPx },
    }, l, layouts, obstacles, 'short');
  }

  _leaderAnchorCandidates(l, viewport, bounds, layouts, obstacles) {
    const primaryTarget = l.targetScreen;
    const primary = { point: { ...primaryTarget }, source: 'primary', confidence: 0, alternate: false, distance: 0 };
    const candidates = new Map();
    const add = (point, source, confidence) => {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      if (!pointInside(point, viewport.width, viewport.height)) return;
      if (point.x < bounds.minX || point.y < bounds.minY || point.x > bounds.maxX || point.y > bounds.maxY) return;
      if (obstacles.some((obstacle) => obstacle.id !== l.entry.id && pointStrictlyInsideRect(point, obstacle.rect))) return;
      if (layouts.some((other) => other.entry.id !== l.entry.id && pointStrictlyInsideRect(point, other.placement.rect))) return;
      const candidate = {
        point: { x: point.x, y: point.y }, source, confidence, alternate: true,
        distance: Math.hypot(point.x - primaryTarget.x, point.y - primaryTarget.y),
      };
      const key = `${point.x.toFixed(3)}|${point.y.toFixed(3)}`;
      const previous = candidates.get(key);
      if (!previous || candidate.confidence < previous.confidence || (candidate.confidence === previous.confidence && candidate.source < previous.source)) candidates.set(key, candidate);
    };
    for (const anchor of l.anchorCandidatesScreen || []) add(anchor, anchor.source || 'mesh-anchor', anchor.confidence ?? 0);
    const own = obstacles.find((obstacle) => obstacle.id === l.entry.id)?.rect;
    if (own) {
      for (let i = 0; i <= 16; i += 1) {
        const t = i / 16;
        add({ x: own.x + own.w * t, y: own.y }, 'union-edge:top', 1);
        add({ x: own.x + own.w * t, y: own.y + own.h }, 'union-edge:bottom', 1);
        add({ x: own.x, y: own.y + own.h * t }, 'union-edge:left', 1);
        add({ x: own.x + own.w, y: own.y + own.h * t }, 'union-edge:right', 1);
      }
    }
    // Precise mesh anchors are the preferred pool; union-edge samples are a
    // fallback, not competitors that can fill the cap before a mesh anchor is
    // ever evaluated. Distance orders candidates within each confidence class.
    const alternates = [...candidates.values()].sort((a, b) => a.confidence - b.confidence || a.distance - b.distance || a.source.localeCompare(b.source) || a.point.y - b.point.y || a.point.x - b.point.x);
    return [primary, ...alternates.slice(0, this.maxAnchorCandidates)];
  }

  _makeSequentialLeader(l, viewport, bounds, layouts, obstacles, previous) {
    const primary = this._makeLeader(l, viewport, bounds, layouts, obstacles, null, previous, true);
    if (!primary) return null;
    let best = primary;
    let bestCost = this._leaderRouteCost(primary, previous);
    if (bestCost.label === 0 && bestCost.obstacle === 0 && bestCost.crossings === 0) return best;
    const candidates = this._leaderAnchorCandidates(l, viewport, bounds, layouts, obstacles);
    for (let i = 1; i < candidates.length; i += 1) {
      const candidate = this._makeLeader(l, viewport, bounds, layouts, obstacles, candidates[i], previous, true);
      if (!candidate) continue;
      const cost = this._leaderRouteCost(candidate, previous);
      if (this._compareCosts(cost, bestCost) < 0) { best = candidate; bestCost = cost; }
    }
    return best;
  }

  _runLeaderPass(layouts, viewport, bounds, obstacles, direction) {
    const ordered = [...layouts].sort((a, b) => String(a.entry.id).localeCompare(String(b.entry.id)));
    if (direction === 'reverse') ordered.reverse();
    const previous = [];
    const assigned = new Map();
    for (const l of ordered) {
      const leader = this._makeSequentialLeader(l, viewport, bounds, layouts, obstacles, previous);
      assigned.set(l.entry.id, leader);
      if (leader) previous.push({ id: l.entry.id, points: leader.points || [leader.start, leader.end] });
    }
    return assigned;
  }

  _repairLeaders(layouts, viewport, bounds, obstacles, initial) {
    let best = initial;
    let rounds = 0;
    let changes = 0;
    if (!this.leaderRouting || this.leaderRepairPasses <= 0) return { best, rounds, changes };
    const problematic = (cost) => cost.label > 0 || cost.obstacle > 0 || cost.crossings > 0;
    while (rounds < this.leaderRepairPasses && problematic(best.cost)) {
      const ids = new Set();
      for (const crossing of this._leaderLeaderCrossings(layouts, best.leaders)) { ids.add(crossing.a); ids.add(crossing.b); }
      for (const [id, leader] of best.leaders) if (leader?.unresolved) ids.add(id);
      if (!ids.size) break;
      let improved = false;
      for (const id of [...ids].sort((a, b) => String(a).localeCompare(String(b)))) {
        const layout = layouts.find((item) => item.entry.id === id);
        if (!layout) continue;
        // Keep every other route fixed. This supplies the global future/past
        // knowledge that a single forward or reverse greedy pass cannot have.
        const others = [...best.leaders.entries()].filter(([otherId, leader]) => otherId !== id && leader)
          .map(([otherId, leader]) => ({ id: otherId, points: leader.points || [leader.start, leader.end] }));
        const candidate = this._makeSequentialLeader(layout, viewport, bounds, layouts, obstacles, others);
        // Never erase a visible leader to make the cost function pass.
        if (!candidate) continue;
        const leaders = new Map(best.leaders);
        leaders.set(id, candidate);
        const cost = this._layoutsCost(layouts, leaders);
        if (this._compareCosts(cost, best.cost) < 0) {
          best = { leaders, cost };
          improved = true;
          changes += 1;
        }
      }
      rounds += 1;
      if (!improved || !problematic(best.cost)) break;
    }
    return { best, rounds, changes };
  }

  _resolveLeaders(layouts, viewport, bounds, obstacles) {
    this._leaderRouteEvaluations = 0;
    const baseline = new Map();
    for (const l of layouts) {
      const leader = this._makeLeader(l, viewport, bounds, layouts, obstacles);
      l.leader = leader;
      baseline.set(l.entry.id, leader);
    }
    const baselineCost = this._layoutsCost(layouts, baseline);
    let best = { leaders: baseline, cost: baselineCost };
    let passes = 0;
    if (this.leaderRouting && this.leaderOptimizationPasses > 0 && (baselineCost.label > 0 || baselineCost.obstacle > 0 || baselineCost.crossings > 0)) {
      for (const direction of ['forward', 'reverse'].slice(0, this.leaderOptimizationPasses)) {
        const leaders = this._runLeaderPass(layouts, viewport, bounds, obstacles, direction);
        const cost = this._layoutsCost(layouts, leaders);
        passes += 1;
        if (this._compareCosts(cost, best.cost) < 0) best = { leaders, cost };
      }
    }
    const repaired = this._repairLeaders(layouts, viewport, bounds, obstacles, best);
    best = repaired.best;
    for (const l of layouts) l.leader = best.leaders.get(l.entry.id);
    this.leaderOptimizationStats = {
      baseline: { ...baselineCost }, selected: { ...best.cost }, passes,
      repairPasses: repaired.rounds, repairChanges: repaired.changes,
      routeEvaluations: this._leaderRouteEvaluations,
      crossingPenaltyPx: this.leaderCrossingPenalty,
    };
  }

  _leaderStats(layouts) {
    const leaders = layouts.map((layout) => layout.leader).filter(Boolean);
    const conflicts = leaders.flatMap((leader) => leader.conflicts || []);
    const crossings = this._leaderLeaderCrossings(layouts);
    return {
      leaderUnresolved: leaders.filter((leader) => leader.unresolved).length,
      leaderRerouted: leaders.filter((leader) => leader.routing === 'visibility').length,
      leaderOffscreenIndicators: leaders.filter((leader) => leader.routing === 'offscreen-indicator').length,
      leaderSegments: leaders.reduce((sum, leader) => sum + leader.segmentCount, 0),
      leaderMaxSegments: Math.max(0, ...leaders.map((leader) => leader.segmentCount)),
      leaderConflicts: conflicts.length,
      leaderLabelConflicts: conflicts.filter((conflict) => conflict.type === 'label').length,
      leaderCrossFortConflicts: conflicts.filter((conflict) => conflict.type === 'obstacle').length,
      leaderTerminalConflicts: conflicts.filter((conflict) => conflict.terminal).length,
      leaderTerminalUnresolved: leaders.filter((leader) => (leader.conflicts || []).some((conflict) => conflict.terminal)).length,
      leaderLeaderCrossings: crossings.length,
      leaderLeaderCrossingCases: crossings,
      leaderAlternateAnchors: leaders.filter((leader) => leader.alternateAnchor).length,
      leaderCoarseAnchors: leaders.filter((leader) => leader.alternateAnchor && (leader.anchorConfidence || 0) > 0).length,
      leaderSafeBoundsAnchors: leaders.filter((leader) => leader.anchorSource === 'safe-bounds').length,
    };
  }

  _anchorInfo(l, context) {
    const view = context.toView(l.anchor.x, l.anchor.y, l.anchor.z);
    return { view, css: context.toCss(view) };
  }

  _quadAtScreen(l, anchorInfo, key, desiredBottom, w, h, pxX, pxY, kind = 'label', rotation = 0) {
    return {
      key, kind, cx: l.anchor.x, cy: l.anchor.y, cz: l.anchor.z, w, h, rotation,
      offsetView: {
        x: (desiredBottom.x - anchorInfo.css.x) / pxX,
        y: -(desiredBottom.y - anchorInfo.css.y) / pxY,
      },
      screenBottom: { x: desiredBottom.x, y: desiredBottom.y },
    };
  }

  _segmentQuad(l, anchorInfo, segment, key, widthPx, pxX, pxY, kind) {
    const dx = segment.end.x - segment.start.x;
    const dy = segment.end.y - segment.start.y;
    const vx = dx / pxX;
    const vy = -dy / pxY;
    const length = Math.hypot(vx, vy);
    if (!(length > 0)) return null;
    // Local +Y is the segment direction; the atlas leader/arrow points +Y.
    const rotation = Math.atan2(-vx, vy);
    return this._quadAtScreen(l, anchorInfo, key, segment.start, widthPx / pxX, length, pxX, pxY, kind, rotation);
  }

  _buildScreenQuads(l, context, pxX, pxY) {
    const anchorInfo = this._anchorInfo(l, context);
    const rect = l.placement.rect;
    const quads = [];
    let cursor = rect.x;
    // Owner chip first (shape+icon+color preserved), then the opaque warm-white
    // plate behind the complete number group, then digit quads with ZERO
    // inter-digit gap drawn on top of the plate (readability redesign).
    const chipWpx = l.chipW * pxX;
    quads.push(this._quadAtScreen(l, anchorInfo, `chip:${l.entry.owner}`, { x: cursor + chipWpx / 2, y: rect.y + rect.h }, l.chipW, l.quadH, pxX, pxY));
    cursor += chipWpx + l.gap * pxX;
    const plateWpx = l.plateW * pxX;
    const plateHpx = l.plateH * pxY;
    const plateBottom = rect.y + rect.h - (rect.h - plateHpx) / 2;
    quads.push(this._quadAtScreen(l, anchorInfo, l.plateKey, { x: cursor + plateWpx / 2, y: plateBottom }, l.plateW, l.plateH, pxX, pxY));
    // Digit cells start after the plate's left padding and touch each other.
    cursor += (PLATE_PAD_X / TILE_H) * l.quadH * pxX;
    for (let i = 0; i < l.glyphs.length; i += 1) {
      const widthPx = l.glyphWs[i] * pxX;
      quads.push(this._quadAtScreen(l, anchorInfo, l.glyphs[i], { x: cursor + widthPx / 2, y: rect.y + rect.h }, l.glyphWs[i], l.quadH, pxX, pxY));
      cursor += widthPx;
    }
    const leader = l.leader;
    if (leader?.offscreen) {
      const direction = leader.direction || { x: 0, y: -1 };
      const center = {
        x: rect.x + rect.w - OFFSCREEN_INDICATOR_SLOT_PX / 2,
        y: rect.y + rect.h / 2,
      };
      const half = OFFSCREEN_ARROW_SIZE_PX / 2;
      const arrowSegment = {
        start: { x: center.x - direction.x * half, y: center.y - direction.y * half },
        end: { x: center.x + direction.x * half, y: center.y + direction.y * half },
      };
      const arrow = this._segmentQuad(l, anchorInfo, arrowSegment, 'arrow', OFFSCREEN_ARROW_SIZE_PX, pxX, pxY, 'arrow');
      if (arrow) quads.push(arrow);
    } else if (leader) {
      const points = leader.points || [leader.start, leader.end];
      for (let i = 1; i < points.length; i += 1) {
        const line = this._segmentQuad(l, anchorInfo, { start: points[i - 1], end: points[i] }, 'leader', 5, pxX, pxY, 'leader');
        if (line) quads.push(line);
      }
      if (leader.alternateAnchor) {
        // drawDot's opaque diameter is 0.28 of its tile height. Preserve the
        // atlas aspect so the visible marker is a circle, not a stretched oval.
        const dotH = ALTERNATE_ANCHOR_DOT_PX / 0.28;
        const dotW = dotH * (DOT_W / TILE_H);
        const dot = this._quadAtScreen(l, anchorInfo, 'dot', {
          x: leader.end.x, y: leader.end.y + dotH / 2,
        }, dotW / pxX, dotH / pxY, pxX, pxY, 'dot');
        quads.push(dot);
      }
    }
    return quads;
  }

  _buildLegacyQuads(l) {
    const bottomY = l.entry.anchorY + this.anchorClearance + l.stagger * l.quadH * 0.55;
    const quads = [];
    let cursorX = l.entry.x - l.width / 2;
    const push = (key, w) => {
      quads.push({ key, kind: 'label', cx: cursorX + w / 2, cy: bottomY, cz: l.entry.z, w, h: l.quadH, offsetView: { x: 0, y: 0 }, rotation: 0 });
      cursorX += w + l.gap;
    };
    push(`chip:${l.entry.owner}`, l.chipW);
    l.glyphs.forEach((key, i) => push(key, l.glyphWs[i]));
    return { quads, bottomY };
  }

  _resolveLegacy(layouts) {
    // Kept only for detached/tools use. The real camera route below replaces
    // this heuristic; no browser proof uses this branch as its final arm.
    for (let i = 0; i < layouts.length; i++) {
      for (let j = i + 1; j < layouts.length; j++) {
        const a = layouts[i];
        const b = layouts[j];
        const bottomA = a.entry.anchorY + this.anchorClearance + a.stagger * a.quadH * 0.55;
        const bottomB = b.entry.anchorY + this.anchorClearance + b.stagger * b.quadH * 0.55;
        const aRect = { x: a.entry.x - a.width / 2, y: bottomA, w: a.width, h: a.quadH };
        const bRect = { x: b.entry.x - b.width / 2, y: bottomB, w: b.width, h: b.quadH };
        if (Math.abs(a.entry.z - b.entry.z) < 1.5 && intersects(aRect, bRect) && b.stagger < 6) b.stagger += 1;
      }
    }
    let unresolved = 0;
    for (let i = 0; i < layouts.length; i++) {
      const a = layouts[i];
      const ar = { x: a.entry.x - a.width / 2, y: a.entry.anchorY + this.anchorClearance + a.stagger * a.quadH * 0.55, w: a.width, h: a.quadH };
      for (let j = i + 1; j < layouts.length; j++) {
        const b = layouts[j];
        const br = { x: b.entry.x - b.width / 2, y: b.entry.anchorY + this.anchorClearance + b.stagger * b.quadH * 0.55, w: b.width, h: b.quadH };
        if (intersects(ar, br)) { unresolved += 1; break; }
      }
    }
    this.collisionStats = {
      mode: 'legacy-world-detached', cap: 6,
      maxStagger: Math.max(0, ...layouts.map((l) => l.stagger)), unresolved,
      candidateTests: 0, repairNodes: 0, indicatorCount: 0, offscreenAnchors: [],
    };
  }

  _screenCacheKey(layouts, camera, viewport, bounds, insets, ui = []) {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;

    h1 = mixInt(h1, ui.length);
    for (let i = 0; i < ui.length; i += 1) {
      const r = ui[i];
      h1 = mixFloat(h1, r.x);
      h1 = mixFloat(h1, r.y);
      h1 = mixFloat(h1, r.w);
      h1 = mixFloat(h1, r.h);
    }
    h2 = mixInt(h2, h1 ^ 0x9e3779b9);

    h1 = mixMatrix(h1, camera.matrixWorld?.elements);
    h1 = mixMatrix(h1, camera.projectionMatrix?.elements);
    h1 = mixFloat(h1, camera.zoom ?? 1);
    h1 = mixFloat(h1, viewport.width);
    h1 = mixFloat(h1, viewport.height);
    h1 = mixFloat(h1, bounds?.minX ?? 0);
    h1 = mixFloat(h1, bounds?.minY ?? 0);
    h1 = mixFloat(h1, bounds?.maxX ?? 0);
    h1 = mixFloat(h1, bounds?.maxY ?? 0);
    h1 = mixFloat(h1, insets?.left ?? 0);
    h1 = mixFloat(h1, insets?.right ?? 0);
    h1 = mixFloat(h1, insets?.top ?? 0);
    h1 = mixFloat(h1, insets?.bottom ?? 0);
    h2 = mixInt(h2, h1 ^ 0x9e3779b9);

    h1 = mixInt(h1, layouts.length);
    for (let i = 0; i < layouts.length; i += 1) {
      const l = layouts[i];
      const e = l.entry;
      h1 = mixStr(h1, typeof e.id === 'string' ? e.id : String(e.id));
      h1 = mixFloat(h1, e.x);
      h1 = mixFloat(h1, e.z);
      h1 = mixFloat(h1, e.anchorY);
      h1 = mixFloat(h1, l.quadH);
      h1 = mixFloat(h1, l.width);
      h1 = mixFloat(h1, l.widthPx);
      h1 = mixFloat(h1, l.heightPx);
      h1 = mixAnchorCandidates(h1, e);
      h2 = mixInt(h2, h1 ^ 0x9e3779b9);
    }

    h1 = mixFloat(h1, this.anchorClearance);
    h1 = mixFloat(h1, typeof this.targetDigitPx === 'number' ? this.targetDigitPx : 0);
    h1 = mixFloat(h1, this.digitCapFraction);
    h1 = mixFloat(h1, this.safeMargin);
    h1 = mixFloat(h1, this.labelGap);
    h1 = mixFloat(h1, this.obstaclePadding);
    h1 = mixFloat(h1, this.rasterMargin);
    h1 = mixFloat(h1, this.leaderThreshold);
    h1 = mixFloat(h1, this.maxCandidates);
    h1 = mixFloat(h1, this.repairNodeCap);
    h1 = mixFloat(h1, this.leaderClearance);
    h1 = mixInt(h1, this.leaderRouting ? 1 : 0);
    h1 = mixFloat(h1, this.maxLeaderSegments);
    h1 = mixFloat(h1, this.leaderCrossingPenalty);
    h1 = mixFloat(h1, this.maxAnchorCandidates);
    h1 = mixFloat(h1, this.leaderOptimizationPasses);
    h1 = mixFloat(h1, this.leaderRepairPasses);
    h2 = mixInt(h2, h1 ^ 0x9e3779b9);

    return h1 * 0x200000 + (h2 & 0x1fffff);
  }

  _cloneLeader(leader) {
    if (!leader) return null;
    return {
      ...leader,
      start: { ...leader.start }, end: { ...leader.end }, target: { ...leader.target },
      direction: leader.direction ? { ...leader.direction } : undefined,
      points: leader.points?.map((point) => ({ ...point })),
      originalTarget: leader.originalTarget ? { ...leader.originalTarget } : undefined,
      conflicts: leader.conflicts?.map((conflict) => ({ ...conflict })),
    };
  }

  _restoreScreenCache(layouts, obstacles, key, bounds, insets, clamped, viewport) {
    const cache = this._screenCache;
    if (!cache || cache.key !== key || cache.placements.size !== layouts.length) return false;
    const recovered = [];
    const placed = [];
    // Validate against THIS frame's obstacles before reusing anything. Flag
    // animation and capture pulses therefore cannot make a stale cache hit.
    for (const l of layouts) {
      const saved = cache.placements.get(l.entry.id);
      if (!saved) return false;
      const rect = saved.placement.rect;
      if (rect.x < bounds.minX || rect.y < bounds.minY || rect.x + rect.w > bounds.maxX || rect.y + rect.h > bounds.maxY) return false;
      const solid = saved.placement.candidate === 'own-roof' ? obstacles.filter((o) => o.id !== l.entry.id) : obstacles;
      if (this._conflict(rect, solid, placed, l.entry.id).hits > 0) return false;
      recovered.push(saved);
      placed.push({ id: l.entry.id, rect });
    }
    // Strict raw-AABB audit as well as the padded validation above.
    for (let i = 0; i < recovered.length; i++) {
      const rect = recovered[i].placement.rect;
      const own = recovered[i].placement.candidate === 'own-roof' ? layouts[i].entry.id : null;
      for (const obstacle of obstacles) if (obstacle.id !== own && overlapArea(rect, obstacle.rect) > 0) return false;
      for (let j = i + 1; j < recovered.length; j++) if (overlapArea(rect, recovered[j].placement.rect) > 0) return false;
    }
    let indicatorCount = 0;
    const offscreenAnchors = [];
    // Restore every rectangle first: leader validation needs the complete
    // current-frame layout, not a partially restored set of obstacles.
    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      const saved = recovered[i];
      const offscreen = !pointInside(l.targetScreen, viewport.width, viewport.height) || !pointInside(l.anchorScreen, viewport.width, viewport.height);
      l.placement = { ...saved.placement, rect: { ...saved.placement.rect }, offscreen, indicator: offscreen || saved.placement.indicator };
      l.stagger = saved.stagger;
      if (offscreen) { offscreenAnchors.push(l.entry.id); indicatorCount += 1; }
    }
    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      l.leader = this._cloneLeader(recovered[i].leader);
      if (l.placement.offscreen && !l.leader) l.leader = this._makeLeader(l, viewport, bounds, layouts, obstacles);
      if (!l.leader) continue;
      const points = l.leader.points || [l.leader.start, l.leader.end];
      const conflicts = this._leaderConflicts(l, points, layouts, obstacles);
      l.leader = { ...l.leader, conflicts, unresolved: conflicts.length > 0 };
      // A moved flag/habitat may invalidate only the leader while the label
      // rectangle remains valid. Recompute instead of accepting a stale route.
      if (l.leader.unresolved) return false;
    }
    // Never reuse a route with a proper leader→leader crossing, even when all
    // label rectangles and obstacle conflicts happen to remain valid.
    if (this._leaderLeaderCrossings(layouts).length > 0) return false;
    this.collisionStats = {
      ...cache.stats, ...this._leaderStats(layouts), mode: 'screen-space-2d-v1', cap: this.maxCandidates,
      maxStagger: Math.max(0, ...layouts.map((l) => l.stagger)), unresolved: 0,
      candidateTests: 0, repairNodes: 0, indicatorCount, offscreenAnchors,
      labelOverlapMax: 0, obstacleOverlapMax: 0, safeAreaClamped: clamped,
      safeInsets: insets, placementBounds: { ...bounds }, rasterMargin: this.rasterMargin,
      obstacleCount: obstacles.length, backtrackingUsed: false, cacheHit: true,
    };
    this.cacheStats.hits += 1;
    return true;
  }

  _storeScreenCache(key, layouts) {
    if (this.collisionStats.unresolved > 0 || this.collisionStats.leaderUnresolved > 0 || this.collisionStats.leaderLeaderCrossings > 0) { this._screenCache = null; return; }
    const placements = new Map();
    for (const l of layouts) placements.set(l.entry.id, {
      placement: { ...l.placement, rect: { ...l.placement.rect } },
      stagger: l.stagger, leader: this._cloneLeader(l.leader),
    });
    this._screenCache = { key, placements, stats: { ...this.collisionStats, cacheHit: false } };
  }

  /**
   * Strict deterministic leader-length reduction (association quality for young
   * players). After the greedy/backtracking placement, try (a) relocating each
   * label to a nearer candidate and (b) swapping label pairs when that reduces
   * total displacement. ONLY zero-conflict configurations are accepted — the
   * collision gates are not weakened, no label is hidden or shrunk — and the
   * final strict audit below re-verifies every rectangle independently.
   * Bounded: one relocation pass + one swap pass over stable id order.
   */
  _improvePlacements(layouts, domains, obstacles, placements, viewport = null, expandDomain = null) {
    const viewportRect = viewport ? { x: 0, y: 0, w: viewport.width, h: viewport.height } : null;
    const ownRects = layouts.map((l) => {
      const obs = obstacles.find((o) => o.id === l.entry.id)?.rect || null;
      return obs && (!viewportRect || intersects(obs, viewportRect)) ? obs : null;
    });
    const preObstacles = this._prepareObstacleBounds(obstacles);
    const prePlaced = placements.map((p, index) => (
      p ? this._inflateLabelBound(layouts[index].entry.id, p.rect) : null
    ));
    const distance = (index, rect) => {
      const own = ownRects[index];
      if (own) {
        return Math.hypot(
          Math.max(own.x - (rect.x + rect.w), rect.x - (own.x + own.w), 0),
          Math.max(own.y - (rect.y + rect.h), rect.y - (own.y + own.h), 0),
        );
      }
      const l = layouts[index];
      return Math.hypot(rect.x + rect.w / 2 - l.anchorScreen.x, rect.y + rect.h - l.anchorScreen.y);
    };
    const conflictFree = (index, rect) => !this._hasConflictPrepared(
      rect, preObstacles, prePlaced, layouts[index].entry.id,
    );
    // (a) Relocation: nearest strictly conflict-free candidate nearer than current.
    for (let i = 0; i < layouts.length; i += 1) {
      const current = placements[i];
      // A number that stands at its own fort stays: greedy chose it for that.
      if (!current || current.atFort) continue;
      const currentDistance = distance(i, current.rect);
      if (expandDomain && currentDistance > this.leaderThreshold) {
        domains[i] = expandDomain(i);
      }
      let best = null;
      let bestDistance = currentDistance;
      for (const candidate of domains[i] || []) {
        const d = distance(i, candidate.rect);
        if (d >= bestDistance - 1e-9) continue;
        if (candidate.rect.x === current.rect.x && candidate.rect.y === current.rect.y) continue;
        if (!conflictFree(i, candidate.rect)) continue;
        best = candidate;
        bestDistance = d;
      }
      if (best) {
        placements[i] = best;
        prePlaced[i] = this._inflateLabelBound(layouts[i].entry.id, best.rect);
      }
    }
    // (b) Swaps: exchange two labels' spots when both stay strictly conflict-free
    // and total displacement strictly decreases (untangles id-order greedy crossings).
    // Only equal-size pairs may swap: _buildScreenQuads lays quads out from
    // rect.x with the label's OWN chip/plate/digit widths, so a candidate with
    // different dimensions would break the quad<->placement.rect invariant that
    // the strict audit and measure() rely on.
    for (let i = 0; i < layouts.length; i += 1) {
      for (let j = i + 1; j < layouts.length; j += 1) {
        const a = placements[i];
        const b = placements[j];
        if (!a || !b) continue;
        if (Math.abs(a.rect.w - b.rect.w) > 1e-9 || Math.abs(a.rect.h - b.rect.h) > 1e-9) continue;
        if (a.atFort || b.atFort) continue;
        const before = distance(i, a.rect) + distance(j, b.rect);
        const after = distance(i, b.rect) + distance(j, a.rect);
        if (after >= before - 1e-9) continue;
        const prevPreI = prePlaced[i];
        const prevPreJ = prePlaced[j];
        placements[i] = b;
        placements[j] = a;
        prePlaced[i] = this._inflateLabelBound(layouts[i].entry.id, b.rect);
        prePlaced[j] = this._inflateLabelBound(layouts[j].entry.id, a.rect);
        if (conflictFree(i, b.rect) && conflictFree(j, a.rect)) continue; // keep the swap
        placements[i] = a;
        placements[j] = b; // revert
        prePlaced[i] = prevPreI;
        prePlaced[j] = prevPreJ;
      }
    }
  }

  /** Screen anchors, safe bounds and everything a number must keep clear of. */
  _prepareScene(layouts, obstacleSources, camera, viewport) {
    const cssW = viewport.width;
    const cssH = viewport.height;
    const pxY = LabelBatch.pxPerWorld(camera, cssH);
    const pxX = LabelBatch.pxPerWorldX(camera, cssW) || pxY;
    const context = this._viewProjector(camera, cssW, cssH);
    const project = (x, y, z) => context.toCss(context.toView(x, y, z));
    for (const l of layouts) {
      l.anchor = { x: l.entry.x, y: l.entry.anchorY + this.anchorClearance, z: l.entry.z };
      l.anchorScreen = project(l.anchor.x, l.anchor.y, l.anchor.z);
      l.targetScreen = project(l.entry.x, l.entry.anchorY, l.entry.z);
      // Optional precise world-space anchors are supplied by the fort owner.
      // They are diagnostic candidates until selected; the original target is
      // always retained and every selected alternate gets a visible atlas dot.
      l.anchorCandidatesScreen = (Array.isArray(l.entry.anchorCandidates) ? l.entry.anchorCandidates : []).map((candidate) => {
        const point = candidate?.point || candidate?.position || candidate;
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
        const screen = project(point.x, point.y, Number.isFinite(point.z) ? point.z : l.entry.z);
        return {
          ...screen,
          source: String(candidate?.source || 'mesh-anchor'),
          confidence: Number.isFinite(candidate?.confidence) ? candidate.confidence : 0,
        };
      }).filter(Boolean);
      l.offscreen = !pointInside(l.targetScreen, cssW, cssH) || !pointInside(l.anchorScreen, cssW, cssH);
      // Room for two digits whatever the number is, so no number moves as troops grow.
      l.sparePx = l.glyphs.length < 2 && l.glyphs[0] !== 'cap' ? l.quadH * (DIGIT_W / TILE_H) * pxX : 0;
      l.widthPx = l.width * pxX + l.sparePx + (l.offscreen ? OFFSCREEN_INDICATOR_SLOT_PX : 0);
      l.heightPx = l.quadH * pxY;
      l.screenSpace = true;
      l.bottomY = l.anchor.y;
    }
    const { bounds, insets, clamped } = this._boundsFor(viewport, layouts);
    const obstacles = [];
    const seenObstacles = new Set();
    for (const entry of obstacleSources) {
      const boxes = Array.isArray(entry.obstacles) ? entry.obstacles : [entry.obstacle];
      for (const box of boxes) {
        if (!box) continue;
        const rect = this._projectBox(box, project);
        if (!rect || !(rect.w >= 0) || !(rect.h >= 0)) continue;
        const key = `${entry.id}|${rect.x}|${rect.y}|${rect.w}|${rect.h}`;
        if (seenObstacles.has(key)) continue;
        seenObstacles.add(key);
        obstacles.push({ id: entry.id, rect });
      }
    }
    const ui = this._uiObstacles(viewport);
    ui.forEach((rect, index) => obstacles.push({ id: `__ui:${index}`, rect }));
    // Where each building itself stands on screen: a number reads at that.
    for (const l of layouts) l.bodyScreen = l.entry.body ? this._projectBox(l.entry.body, project) : null;
    // Silhouette-top screen anchor. Under a tilted camera a fort's union-AABB
    // projects its far-top corner ABOVE the anchor point projection (measured on
    // real levels: 7-16px), so the fixed world clearance cannot keep the natural
    // above-anchor label clear of its OWN fort and ~100% of labels were
    // displaced onto leaders. Raise the screen-space anchor to the own
    // silhouette's projected top edge (plus strict padding + raster margin) so
    // the natural position is genuinely adjacent and leader-free. World anchors
    // (l.anchor), precise candidate points, leader targets (targetScreen) and
    // every conflict gate are unchanged; the strict final audit still checks
    // raw overlap against every obstacle including the own fort.
    for (const l of layouts) {
      let ownTopY = Infinity;
      for (const obstacle of obstacles) {
        if (obstacle.id === l.entry.id && obstacle.rect.y < ownTopY) ownTopY = obstacle.rect.y;
      }
      if (ownTopY < Infinity) {
        const raisedY = ownTopY - 2 * this.obstaclePadding - this.rasterMargin;
        if (raisedY < l.anchorScreen.y) l.anchorScreen = { ...l.anchorScreen, y: raisedY };
      }
    }
    return { bounds, insets, clamped, obstacles, ui, cssW, cssH };
  }

  /**
   * Every spot within reach of the own fort, a few px apart: the free one that
   * is nearest to the building and hides least of it. It may cover a bit of its
   * own roof or flag, but shares nothing with numbers, buttons or other forts.
   */
  _searchAtFort(state, preObstacles, prePlaced, id, misleads) {
    const { w, h, ownRect, body, bounds } = state;
    const others = preObstacles.filter((o) => o.id !== id);
    const mine = preObstacles.filter((o) => o.id === id);
    const reach = NEAR_LIMIT_PX;
    let best = null;
    let bestKey = Infinity;
    // Steps counted from the middle of the fort, so a centred spot is among them.
    const across = Math.ceil((reach + (w + body.w) / 2) / SEARCH_STEP_PX);
    const down = Math.ceil((reach + (h + body.h) / 2) / SEARCH_STEP_PX);
    for (let i = -across; i <= across; i++) {
      for (let j = -down; j <= down; j++) {
        const left = body.x + (body.w - w) / 2 + i * SEARCH_STEP_PX;
        const top = body.y + (body.h - h) / 2 + j * SEARCH_STEP_PX;
        const rect = { x: clamp(left, bounds.minX, Math.max(bounds.minX, bounds.maxX - w)), y: clamp(top, bounds.minY, Math.max(bounds.minY, bounds.maxY - h)), w, h };
        const gap = rectGap(rect, body);
        if (gap > reach) continue;
        const key = standingCost(rect, body, ownRect);
        if (key >= bestKey || this._hasConflictPrepared(rect, others, prePlaced, id) || misleads(rect)) continue;
        bestKey = key;
        // 'own-roof' also when it only touches the padding round its own fort.
        best = { rect, kind: this._hasConflictPrepared(rect, mine, [], id) ? 'own-roof' : 'near', stagger: 0, cost: key };
      }
    }
    return best;
  }

  /**
   * A number takes the free spot where it clearly reads as its own fort's:
   * right above, below or beside it, else partly over it. Else a spot at its
   * fort with a short line; only then does it go further away, and at worst
   * shares the least possible area.
   */
  _placeGreedy(layouts, scene) {
    // A number placed early can take the only spot beside a later one's fort:
    // place those that came out badly first, and keep the best round.
    let order = layouts.map((_, i) => i);
    const missed = layouts.map(() => 0);
    let best = null;
    for (let round = 0, stale = 0; round < PLACE_ROUNDS && (stale < 2 || best.far.length || best.tightened); round++) {
      const result = this._placeInOrder(layouts, scene, order);
      // A number sent far away is worse than any number of short lines.
      const worse = best && (result.far.length - best.far.length || result.tightened - best.tightened || result.bad.size - best.bad.size);
      if (!best || worse < 0) { best = result; stale = 0; } else stale += 1;
      if (!result.bad.size) break;
      for (const i of result.bad) missed[i] += 1;
      // The number that missed most often goes first, so two cannot keep swapping turns.
      order = [...order].sort((a, b) => missed[b] - missed[a]);
    }
    return best;
  }

  _placeInOrder(layouts, scene, order) {
    const { bounds, obstacles, cssW, cssH } = scene;
    const preObstacles = this._prepareObstacleBounds(obstacles);
    const viewportRect = { x: 0, y: 0, w: cssW, h: cssH };
    const candidateStates = new Array(layouts.length);
    const domains = new Array(layouts.length);
    const placements = new Array(layouts.length).fill(null);
    const prePlaced = [];
    let candidateTests = 0;
    const far = [];
    const bad = new Set();
    let unclear = 0;
    let tightened = 0;
    const ownRects = layouts.map((l) => {
      const rect = obstacles.find((o) => o.id === l.entry.id)?.rect || null;
      return rect && intersects(rect, viewportRect) ? rect : null;
    });
    const bodies = layouts.map((l, i) => ownRects[i] && (l.bodyScreen || ownRects[i]));
    // Stage 1: generate and test only Tier 1 + Tier 2 (<= 40 local/ring candidates)
    // in deterministic cost order, stopping on the first zero-conflict match.
    // Stage 2 (lazy): expand Tier 3 (edge rails, corners, full-viewport grid)
    // only when nothing at the fort itself will do.
    for (const i of order) {
      const l = layouts[i];
      const ownRect = ownRects[i];
      const body = bodies[i];
      const state = this._createCandidateState(l, l.anchorScreen, bounds, ownRect);
      state.body = body;
      candidateStates[i] = state;
      const localCandidates = this._ensureLocalCandidates(state);
      domains[i] = localCandidates;
      // Nearer to another fort than to its own reads as that fort's number.
      const nearer = (rect, ratio) => {
        if (!ownRect) return false;
        // Squared distances: this runs for every spot tried, and Math.hypot is slow.
        const x = rect.x + rect.w / 2;
        const y = rect.y + rect.h / 2;
        const mine = pointGapSq(x, y, body) * ratio * ratio;
        for (let j = 0; j < bodies.length; j++) if (j !== i && bodies[j] && pointGapSq(x, y, bodies[j]) < mine) return true;
        return false;
      };
      const misleads = (rect) => nearer(rect, 1);
      const unclearly = (rect) => nearer(rect, CLEAR_RATIO);
      const free = (candidate) => {
        candidateTests += 1;
        return !this._hasConflictPrepared(candidate.rect, preObstacles, prePlaced, l.entry.id);
      };
      const atFort = (candidate) => rectGap(candidate.rect, body) <= NEAR_LIMIT_PX && !misleads(candidate.rect);
      let chosen = null;
      if (ownRect) {
        chosen = localCandidates.find((c) => standingCost(c.rect, body, ownRect) <= CLOSE_PX && atFort(c) && !unclearly(c.rect) && free(c))
          || this._searchAtFort(state, preObstacles, prePlaced, l.entry.id, unclearly);
        if (!chosen) {
          const near = localCandidates.find((c) => atFort(c) && free(c))
            || this._searchAtFort(state, preObstacles, prePlaced, l.entry.id, misleads);
          if (near) { chosen = { ...near, line: true }; unclear += 1; bad.add(i); }
        }
        // Tightly packed forts: give up the room for a second digit before going far.
        if (!chosen && l.sparePx) {
          const tight = { ...state, w: state.w - l.sparePx };
          chosen = this._searchAtFort(tight, preObstacles, prePlaced, l.entry.id, unclearly)
            || this._searchAtFort(tight, preObstacles, prePlaced, l.entry.id, misleads);
          if (chosen) { tightened += 1; bad.add(i); }
        }
        if (chosen) chosen = { ...chosen, atFort: true };
      } else chosen = localCandidates.find(free) || null;
      let best = null;
      if (!chosen) {
        far.push(l.entry.id);
        bad.add(i);
        const fullCandidates = this._ensureFullCandidates(state);
        domains[i] = fullCandidates;
        chosen = fullCandidates.find(free) || null;
        // No free spot (small screens): cover scenery or a fort rather than
        // another number, which would make both unreadable.
        if (!chosen) best = this._leastCovering(fullCandidates, preObstacles, prePlaced, l.entry.id);
      }
      const picked = chosen || best || localCandidates[0];
      // A fort more than half hidden by its number: try another order.
      if (body && overlapArea(picked.rect, body) * 2 > body.w * body.h) { bad.add(i); unclear += 1; }
      placements[i] = picked;
      prePlaced.push(this._inflateLabelBound(l.entry.id, picked.rect));
    }
    return { placements, prePlaced, preObstacles, candidateStates, domains, candidateTests, far, unclear, tightened, bad };
  }

  /**
   * A one-digit number sits in the middle of the room kept for two, moved only
   * as far as needed to stay up against its fort.
   */
  static _drawnRect(l) {
    const { rect } = l.placement;
    if (!l.sparePx || rect.w <= l.widthPx - l.sparePx) return;
    const body = l.bodyScreen;
    const w = rect.w - l.sparePx;
    const within = (v) => clamp(v, 0, l.sparePx);
    const shift = body ? clamp(l.sparePx / 2, within(body.x - (rect.x + w)), within(body.x + body.w - rect.x)) : l.sparePx / 2;
    l.placement.rect = { ...rect, x: rect.x + shift, w };
  }

  _resolveScreenSpace(layouts, obstacleSources, camera, viewport) {
    const scene = this._prepareScene(layouts, obstacleSources, camera, viewport);
    const { bounds, insets, clamped, obstacles, ui, cssW, cssH } = scene;
    const cacheKey = this._screenCacheKey(layouts, camera, viewport, bounds, insets, ui);
    if (this._restoreScreenCache(layouts, obstacles, cacheKey, bounds, insets, clamped, viewport)) return;
    this.cacheStats.misses += 1;
    const { placements, preObstacles, candidateStates, domains, candidateTests } = this._placeGreedy(layouts, scene);
    const prePlaced = placements.map((p, index) => this._inflateLabelBound(layouts[index].entry.id, p.rect));
    const ensureFullDomain = (index) => {
      const state = candidateStates[index];
      const fullCandidates = this._ensureFullCandidates(state);
      const obstacleFree = fullCandidates.filter((candidate) => !this._hasConflictPrepared(candidate.rect, preObstacles, []));
      const domain = obstacleFree.length ? obstacleFree : fullCandidates;
      domains[index] = domain;
      return domain;
    };
    // A number on its own roof is there on purpose: that is no conflict.
    const obstaclesFor = (list, index) => (placements[index].kind === 'own-roof' ? list.filter((o) => o.id !== layouts[index].entry.id) : list);
    const conflictCount = () => {
      let count = 0;
      for (let i = 0; i < layouts.length; i++) {
        if (this._hasConflictPrepared(placements[i].rect, obstaclesFor(preObstacles, i), prePlaced, layouts[i].entry.id)) count += 1;
      }
      return count;
    };
    let repairNodes = 0;
    if (layouts.length && conflictCount() > 0) {
      for (let i = 0; i < layouts.length; i++) ensureFullDomain(i);
      const repair = this._repairWithBacktracking(layouts, domains, obstacles, preObstacles);
      repairNodes = repair.nodes;
      if (repair.solution) for (let i = 0; i < layouts.length; i++) placements[i] = repair.solution[i];
    }
    // Strict leader-length reduction (see _improvePlacements): only zero-conflict
    // moves are accepted; the strict final audit below re-verifies everything.
    if (layouts.length > 1) this._improvePlacements(layouts, domains, obstacles, placements, viewport, ensureFullDomain);
    let indicatorCount = 0;
    const offscreenAnchors = [];
    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      const candidate = placements[i];
      const offscreen = !pointInside(l.targetScreen, cssW, cssH) || !pointInside(l.anchorScreen, cssW, cssH);
      l.placement = {
        rect: { ...candidate.rect }, candidate: candidate.kind, cost: candidate.cost,
        atFort: Boolean(candidate.atFort), line: Boolean(candidate.line),
        stagger: candidate.stagger, offscreen, indicator: offscreen,
      };
      l.stagger = candidate.stagger || 0;
      if (offscreen) { offscreenAnchors.push(l.entry.id); indicatorCount += 1; }
    }
    // Route only after every label rectangle is final, so each leader sees all
    // other labels and all cross-fort obstacles from this exact frame.
    this._resolveLeaders(layouts, viewport, bounds, obstacles);
    for (const l of layouts) if (l.leader?.indicator) l.placement.indicator = true;
    // Strict final audit on the actual chosen CSS rectangles. No tolerance and
    // no label dropping: a residual conflict remains visible in these metrics.
    let unresolved = 0;
    let labelOverlapMax = 0;
    let obstacleOverlapMax = 0;
    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      const rect = l.placement.rect;
      const area = rect.w * rect.h;
      let hit = false;
      for (const obstacle of obstaclesFor(obstacles, i)) {
        const fraction = overlapArea(rect, obstacle.rect) / area;
        obstacleOverlapMax = Math.max(obstacleOverlapMax, fraction);
        if (fraction > 0) hit = true;
      }
      for (let j = 0; j < layouts.length; j++) {
        if (i === j) continue;
        const fraction = overlapArea(rect, layouts[j].placement.rect) / area;
        labelOverlapMax = Math.max(labelOverlapMax, fraction);
        if (fraction > 0) hit = true;
      }
      if (hit) unresolved += 1;
    }
    this.collisionStats = {
      ...this._leaderStats(layouts),
      mode: 'screen-space-2d-v1', cap: this.maxCandidates,
      maxStagger: Math.max(0, ...layouts.map((l) => l.stagger)), unresolved,
      candidateTests, repairNodes, indicatorCount, offscreenAnchors,
      labelOverlapMax, obstacleOverlapMax, safeAreaClamped: clamped,
      safeInsets: insets, placementBounds: { ...bounds }, rasterMargin: this.rasterMargin,
      obstacleCount: obstacles.length, backtrackingUsed: repairNodes > 0, cacheHit: false,
    };
    this._storeScreenCache(cacheKey, layouts);
  }

  /**
   * entries: [{ id, x, z, anchorY, troops, owner, visible, obstacle?, obstacles? }]
   * obstacle is the fort-local habitat+flag+pole AABB. Every supplied obstacle
   * is used for every label in the attached-camera route (cross-fort safety).
   */
  sync(entries) {
    this.stats.syncs += 1;
    if (!this.enabled) return;
    this.quadH = this.fitQuadHeight();
    const sorted = [...entries].sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
    const camera = this._activeCamera;
    let size = null;
    if (this.placementMode === 'screen' && camera && this._activeViewport) {
      size = this._sizeForScene(sorted, camera, this._activeViewport);
    }
    const full = this._targetDigitPxNow();
    if (size) this.quadH = this.fitQuadHeight(size.px);
    const seen = new Set();
    const layouts = [];
    for (const entry of sorted) {
      seen.add(entry.id);
      if (entry.visible === false) continue;
      const slot = this._acquireSlot(entry.id);
      if (!slot) continue;
      const px = entry.id === size?.smallId ? full * SIZE_STEPS[SIZE_STEPS.length - 1] : size?.px;
      const quadH = px ? this.fitQuadHeight(px) : this.quadH;
      layouts.push({ slot, ...this._layoutFor(entry, quadH, this._glyphsFor(entry.troops), px < full) });
    }
    let releasedAny = false;
    for (const id of [...this.slots.keys()]) {
      if (!seen.has(id) || !layouts.some((l) => l.entry.id === id)) { this._releaseSlot(id); releasedAny = true; }
    }
    const cam = this._activeCamera;
    const viewport = this._activeViewport;
    const useScreen = this.placementMode === 'screen' && cam && viewport;
    if (useScreen) {
      this._resolveScreenSpace(layouts, sorted, cam, viewport);
      for (const l of layouts) LabelBatch._drawnRect(l);
    }
    else { this._screenCache = null; this._resolveLegacy(layouts); }

    const context = useScreen ? this._viewProjector(cam, viewport.width, viewport.height) : null;
    const pxY = useScreen ? LabelBatch.pxPerWorld(cam, viewport.height) : 0;
    const pxX = useScreen ? LabelBatch.pxPerWorldX(cam, viewport.width) || pxY : 0;
    const orderKey = layouts.map((l) => l.entry.id).join(',');
    let changedAny = releasedAny || orderKey !== this._lastOrderKey;
    let changedCount = 0;
    const newLayout = new Map();
    let quadCursor = 0;
    for (const l of layouts) {
      let quads;
      if (useScreen) {
        quads = this._buildScreenQuads(l, context, pxX, pxY);
        l.bottomY = l.anchor.y;
      } else {
        const legacy = this._buildLegacyQuads(l);
        quads = legacy.quads;
        l.bottomY = legacy.bottomY;
      }
      // Never truncate quads to make a measurement pass. Capacity covers chip
      // + two digits + arrow + maxLeaderSegments; over-long routes are rejected
      // by the router. Every label/digit remains present, including offscreen.
      l.quads = quads;
      l.z = l.entry.z;
      const gpuKey = quads.map((q) => [
        q.key, q.kind || 'label', q.cx, q.cy, q.cz, q.w, q.h, q.offsetView?.x || 0, q.offsetView?.y || 0, q.rotation || 0,
      ].join(':')).join('|');
      if (l.slot.key !== gpuKey) { changedAny = true; changedCount += 1; l.slot.key = gpuKey; }
      l.slot.quadCount = quads.length;
      l.slot.quadStart = quadCursor;
      quadCursor += quads.length;
      newLayout.set(l.entry.id, l);
    }
    this._lastOrderKey = orderKey;
    this.stats.writes += changedCount;
    this.layout = newLayout;
    this.geometry.instanceCount = quadCursor;
    if (changedAny) {
      const centers = this.aCenter.array;
      const sizes = this.aSize.array;
      const uvs = this.aUv.array;
      const offsets = this.aOffset.array;
      const rotations = this.aRotation.array;
      const kinds = this.aKind.array;
      let cursor = 0;
      for (const l of layouts) {
        for (const q of l.quads) {
          centers[cursor * 3] = q.cx;
          centers[cursor * 3 + 1] = q.cy;
          centers[cursor * 3 + 2] = q.cz ?? l.entry.z;
          sizes[cursor * 2] = q.w;
          sizes[cursor * 2 + 1] = q.h;
          const uv = this.atlasRects.get(q.key);
          uvs[cursor * 4] = uv[0]; uvs[cursor * 4 + 1] = uv[1]; uvs[cursor * 4 + 2] = uv[2]; uvs[cursor * 4 + 3] = uv[3];
          offsets[cursor * 2] = q.offsetView?.x || 0;
          offsets[cursor * 2 + 1] = q.offsetView?.y || 0;
          rotations[cursor] = q.rotation || 0;
          kinds[cursor] = q.kind === 'leader' ? 1 : q.kind === 'arrow' ? 2 : q.kind === 'dot' ? 3 : 0;
          cursor += 1;
        }
      }
      this.aCenter.needsUpdate = true;
      this.aSize.needsUpdate = true;
      this.aUv.needsUpdate = true;
      this.aOffset.needsUpdate = true;
      this.aRotation.needsUpdate = true;
      this.aKind.needsUpdate = true;
    }
  }

  _quadRect(q, anchor, context) {
    const base = context.toView(anchor.x, anchor.y, anchor.z);
    base.x += q.offsetView?.x || 0;
    base.y += q.offsetView?.y || 0;
    const c = Math.cos(q.rotation || 0);
    const s = Math.sin(q.rotation || 0);
    const points = [];
    for (const px of [-0.5, 0.5]) for (const py of [0, 1]) {
      const x = px * q.w;
      const y = py * q.h;
      const view = base.clone();
      view.x += c * x - s * y;
      view.y += s * x + c * y;
      points.push(context.toCss(view));
    }
    return unionRects(points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })));
  }

  /** Numeric camera/pixel metrics; rects are calculated from the same quads as VERT. */
  measure(camera, cssWidth, cssHeight) {
    const pxPerWorldY = LabelBatch.pxPerWorld(camera, cssHeight);
    const pxPerWorldX = LabelBatch.pxPerWorldX(camera, cssWidth) || pxPerWorldY;
    const context = this._viewProjector(camera, cssWidth, cssHeight);
    const labels = [];
    for (const [id, l] of this.layout) {
      const labelQuads = l.quads.filter((q) => (q.kind || 'label') === 'label' || (l.leader?.offscreen && q.kind === 'arrow'));
      const rects = labelQuads.map((q) => this._quadRect(q, l.screenSpace ? l.anchor : { x: q.cx, y: q.cy, z: q.cz ?? l.z }, context));
      const rect = unionRects(rects);
      const digitRects = [];
      for (let i = 0; i < labelQuads.length; i++) {
        const q = labelQuads[i];
        if (q.key === 'cap' || q.key.startsWith('digit:')) digitRects.push(rects[i]);
      }
      labels.push({
        id, rect, bottomY: l.bottomY, quadH: l.quadH,
        digitPxPredicted: this.digitCapFraction * l.quadH * pxPerWorldY,
        digitRects, screenSpace: Boolean(l.screenSpace),
        anchorScreen: l.anchorScreen ? { ...l.anchorScreen } : null,
        targetScreen: l.targetScreen ? { ...l.targetScreen } : null,
        anchorCandidatesScreen: (l.anchorCandidatesScreen || []).map((candidate) => ({ ...candidate })),
        placement: l.placement ? {
          candidate: l.placement.candidate, offscreen: l.placement.offscreen,
          indicator: l.placement.indicator, cost: l.placement.cost, line: Boolean(l.placement.line),
        } : null,
        leader: l.leader ? {
          start: { ...l.leader.start }, end: { ...l.leader.end },
          points: l.leader.points?.map((point) => ({ ...point })),
          target: { ...l.leader.target }, offscreen: l.leader.offscreen,
          indicator: l.leader.indicator, lengthPx: l.leader.lengthPx,
          direction: l.leader.direction ? { ...l.leader.direction } : null,
          routing: l.leader.routing, segmentCount: l.leader.segmentCount,
          routingNodes: l.leader.routingNodes, unresolved: l.leader.unresolved,
          originalTarget: l.leader.originalTarget ? { ...l.leader.originalTarget } : null,
          alternateAnchor: Boolean(l.leader.alternateAnchor),
          anchorSource: l.leader.anchorSource || 'primary',
          anchorConfidence: l.leader.anchorConfidence || 0,
          anchorDistancePx: l.leader.anchorDistancePx || 0,
          conflicts: l.leader.conflicts?.map((conflict) => ({ ...conflict })),
        } : null,
      });
    }
    return {
      pxPerWorldX, pxPerWorldY, quadH: this.quadH,
      predictedDigitPx: this.digitCapFraction * this.quadH * pxPerWorldY,
      cameraZoom: camera.zoom ?? 1,
      viewport: { width: cssWidth, height: cssHeight },
      fitClamped: this.fitClamped, labels,
    };
  }

  get usesScreenSpacePlacement() {
    return [...this.layout.values()].some((layout) => layout.screenSpace);
  }

  /** Live values for the optional BoardScene labelFitExtents() integration hook. */
  getCameraFitExtents() {
    const layouts = [...this.layout.values()];
    const screenSpace = this.usesScreenSpacePlacement;
    if (!layouts.length) return {
      anchorY: LABEL_ANCHOR_Y, halfW: LABEL_HALF_W, viewH: LABEL_VIEW_H,
      screenSpace: false, overlayClamped: false, maxScreenDisplacement: 0,
    };
    const maxScreenDisplacement = layouts.reduce((max, layout) => {
      if (!layout.placement || !layout.anchorScreen) return max;
      const rect = layout.placement.rect;
      return Math.max(max, Math.hypot(
        rect.x + rect.w / 2 - layout.anchorScreen.x,
        rect.y + rect.h - layout.anchorScreen.y,
      ));
    }, 0);
    return {
      anchorY: Math.max(...layouts.map((l) => l.bottomY)) + 0.15,
      halfW: Math.max(...layouts.map((l) => l.width / 2)) + 0.15,
      viewH: Math.max(...layouts.map((l) => l.quadH / 2)) + 0.28,
      screenSpace, overlayClamped: screenSpace, maxScreenDisplacement,
      placementBounds: this.collisionStats.placementBounds ? { ...this.collisionStats.placementBounds } : null,
    };
  }

  debugInfo() {
    const pxPerWorld = this.pxPerWorld();
    const camera = this._activeCamera;
    const viewport = this._activeViewport;
    const layouts = [...this.layout.values()];
    return {
      drawCalls: this.enabled && this.geometry.instanceCount > 0 ? 1 : 0,
      labels: this.slots.size,
      quads: this.geometry.instanceCount,
      labelQuads: layouts.reduce((n, l) => n + l.quads.filter((q) => (q.kind || 'label') === 'label').length, 0),
      leaderQuads: layouts.reduce((n, l) => n + l.quads.filter((q) => q.kind === 'leader' || q.kind === 'arrow' || q.kind === 'dot').length, 0),
      capacity: this.capacity,
      maxLeaderSegments: this.maxLeaderSegments,
      quadsPerLabelCapacity: this.quadsPerLabelCapacity,
      targetDigitPx: this._targetDigitPxNow(),
      targetDigitPxRaw: typeof this.targetDigitPx === 'function' ? 'function(viewport)' : this.targetDigitPx,
      quadH: this.quadH,
      predictedDigitPx: this.digitCapFraction * this.quadH * pxPerWorld,
      pxPerWorld,
      pxPerWorldX: camera && viewport ? LabelBatch.pxPerWorldX(camera, viewport.width) : pxPerWorld,
      cameraAttached: Boolean(camera && viewport),
      cameraZoom: camera?.zoom ?? 1,
      viewport: viewport ? { ...viewport } : null,
      fitClamped: this.fitClamped,
      placementMode: this.placementMode,
      screenSpace: layouts.some((l) => l.screenSpace),
      collision: { ...this.collisionStats },
      leaderOptimization: this.leaderOptimizationStats ? {
        ...this.leaderOptimizationStats,
        baseline: { ...this.leaderOptimizationStats.baseline },
        selected: { ...this.leaderOptimizationStats.selected },
      } : null,
      cacheStats: { ...this.cacheStats },
      fitExtents: this.getCameraFitExtents(),
      atlas: { width: ATLAS_W, height: ATLAS_H, textures: 1 },
      stats: { ...this.stats },
    };
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.slots.clear();
    this.layout.clear();
    this.freeSlots.length = 0;
    this._screenCache = null;
  }
}
