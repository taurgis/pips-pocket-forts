// Procedural storybook diorama textures for Pip's Pocket Forts.
// Zero extra draw calls, zero runtime network, deterministic via seededRandom.
// Every factory returns null gracefully when document/2D canvas is unavailable
// (e.g. Node unit tests).

import * as THREE from 'three';
import { seededRandom } from './canvas-textures.js';

const MAX_CACHE_ENTRIES = 64;
const TIER_ANISOTROPY = Object.freeze({ low: 1, medium: 2, high: 4 });
const textureCache = new Map();
let activeAnisotropy = TIER_ANISOTROPY.high;

/**
 * Update the active anisotropy for newly created and already-cached procedural
 * textures based on the active quality tier (`low` -> 1, `medium` -> 2, `high` -> 4).
 */
export function setTextureQuality(tier) {
  const next = Object.prototype.hasOwnProperty.call(TIER_ANISOTROPY, tier)
    ? TIER_ANISOTROPY[tier]
    : TIER_ANISOTROPY.high;
  if (next === activeAnisotropy) return activeAnisotropy;
  activeAnisotropy = next;
  for (const texture of textureCache.values()) {
    if (!texture) continue;
    texture.anisotropy = activeAnisotropy;
    texture.needsUpdate = true;
  }
  return activeAnisotropy;
}

function makeCanvas(width, height) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function cacheTexture(key, texture) {
  if (textureCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = textureCache.keys().next().value;
    const prev = textureCache.get(oldest);
    if (prev && typeof prev.dispose === 'function') prev.dispose();
    textureCache.delete(oldest);
  }
  if (texture) {
    texture.userData = texture.userData || {};
    texture.userData.shared = true;
  }
  textureCache.set(key, texture);
  return texture;
}

function configureTexture(canvas, { repeatX = 1, repeatY = 1, anisotropy = activeAnisotropy, wrap = THREE.RepeatWrapping } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = wrap;
  texture.wrapT = wrap;
  if (texture.repeat && typeof texture.repeat.set === 'function') texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function hashSeed(text) {
  let h = 2166136261;
  const s = String(text || 'meadow');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mixHex(a, b, t) {
  const c1 = new THREE.Color(a);
  const c2 = new THREE.Color(b);
  c1.lerp(c2, Math.max(0, Math.min(1, t)));
  return `#${c1.getHexString()}`;
}

/** Draw soft wrapped circles so tiled textures remain seamless across edges. */
function wrappedDot(ctx, size, x, y, r, fill) {
  ctx.fillStyle = fill;
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      const px = x + ox;
      const py = y + oy;
      if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * 256x256 seamless storybook terrain surface texture tailored to biome.id.
 * Applied as a subtle detail map on top of the material base color (tinted white
 * or biome color — we paint near-white / biome-harmonized values so multiplying
 * by the base color preserves the biome palette while adding rich painterly depth).
 */
export function createTerrainSurfaceTexture(biome) {
  const id = biome?.id || 'meadow';
  const key = `terrain:${id}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const surface = makeCanvas(256, 256);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const size = 256;
  const rand = seededRandom(hashSeed(key) + 17);

  // Use bright neutral base so multiplying with material color preserves biome hue & readability.
  ctx.fillStyle = '#f6f6f0';
  ctx.fillRect(0, 0, size, size);

  if (id === 'desert' || id === 'coast') {
    // Soft wind-swept sand ripples & warm pebble flecks.
    for (let y = 0; y < size; y += 16) {
      ctx.strokeStyle = y % 32 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(180,150,115,0.16)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const wave = Math.sin((x / size) * Math.PI * 2 + y * 0.1) * 3.5;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 140; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 1.2 + rand() * 2.2,
        rand() < 0.5 ? 'rgba(255,252,240,0.45)' : 'rgba(165,130,90,0.18)');
    }
  } else if (id === 'winter' || id === 'crystal') {
    // Powdery snow drifts with crisp crystalline glints.
    for (let i = 0; i < 42; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 16 + rand() * 28;
      wrappedDot(ctx, size, x, y, r,
        rand() < 0.55 ? 'rgba(255,255,255,0.34)' : 'rgba(185,205,235,0.18)');
    }
    for (let i = 0; i < 65; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const s = 1.5 + rand() * 2.5;
      ctx.fillStyle = id === 'crystal' ? 'rgba(225,200,255,0.55)' : 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.6, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s * 0.6, y);
      ctx.closePath();
      ctx.fill();
    }
  } else if (id === 'candy') {
    // Pastel frosting swirls and colorful sugar sprinkles.
    for (let i = 0; i < 34; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 14 + rand() * 22,
        rand() < 0.5 ? 'rgba(255,255,255,0.36)' : 'rgba(255,215,235,0.2)');
    }
    const sprinkles = ['rgba(255,140,170,0.38)', 'rgba(155,220,255,0.4)', 'rgba(255,220,120,0.42)', 'rgba(205,175,255,0.38)'];
    for (let i = 0; i < 80; i++) {
      ctx.save();
      ctx.translate(rand() * size, rand() * size);
      ctx.rotate(rand() * Math.PI);
      ctx.fillStyle = sprinkles[i % sprinkles.length];
      ctx.fillRect(-3.5, -1.2, 7, 2.4);
      ctx.restore();
    }
  } else if (id === 'boss') {
    // Matte volcanic basalt grain with subtle warm ash speckles.
    for (let i = 0; i < 48; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 10 + rand() * 22,
        rand() < 0.5 ? 'rgba(255,225,205,0.16)' : 'rgba(65,40,35,0.22)');
    }
    for (let i = 0; i < 120; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 1 + rand() * 2.2,
        rand() < 0.35 ? 'rgba(255,180,140,0.22)' : 'rgba(40,25,25,0.22)');
    }
  } else if (id === 'neon') {
    // Geometric circuit-tile seams & crisp matte micro-grid.
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(130,115,200,0.14)';
    for (let y = 0; y < size; y += 64) {
      for (let x = 0; x < size; x += 64) {
        if (((x + y) / 64) % 2 === 0) ctx.fillRect(x + 2, y + 2, 28, 28);
      }
    }
  } else if (id === 'night') {
    // Velvety moonlit meadow with gentle silver-blue stippling.
    for (let i = 0; i < 46; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 12 + rand() * 24,
        rand() < 0.5 ? 'rgba(225,240,255,0.18)' : 'rgba(60,80,120,0.18)');
    }
    for (let i = 0; i < 90; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 1.2 + rand() * 1.8, 'rgba(255,255,255,0.26)');
    }
  } else {
    // meadow / sunrise / forest / rain: warm painterly grass mottling & blade tufts.
    const lightTint = biome?.grassLight ? mixHex('#ffffff', biome.grassLight, 0.25) : 'rgba(255,255,240,0.35)';
    for (let i = 0; i < 48; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 14 + rand() * 26,
        rand() < 0.52 ? 'rgba(255,255,235,0.28)' : 'rgba(75,125,90,0.14)');
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 110; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 4 + rand() * 6;
      const lean = (rand() - 0.5) * 4;
      ctx.strokeStyle = rand() < 0.45 ? 'rgba(255,255,230,0.38)' : 'rgba(55,105,72,0.16)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + lean * 0.5, y - h * 0.5, x + lean, y - h);
      ctx.stroke();
    }
    for (let i = 0; i < 24; i++) {
      wrappedDot(ctx, size, rand() * size, rand() * size, 1.5 + rand() * 1.2, lightTint);
    }
  }

  return cacheTexture(key, configureTexture(canvas, { repeatX: 0.24, repeatY: 0.24 }));
}

/** 128x128 stratified cliff/earth texture for the floating island rim. */
export function createIslandSideTexture(biome) {
  const id = biome?.id || 'meadow';
  const key = `side:${id}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const surface = makeCanvas(128, 128);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const rand = seededRandom(hashSeed(key) + 53);

  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 0, 128, 128);

  // Horizontal storybook geological strata bands.
  const bands = [0.22, 0.46, 0.72, 0.92];
  let prev = 0;
  bands.forEach((b, i) => {
    const y = Math.round(b * 128);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(65,55,70,0.12)';
    ctx.fillRect(0, prev, 128, y - prev);
    prev = y;
  });

  // Subtle carved bevel strokes and miniature pebble flecks.
  for (let i = 0; i < 40; i++) {
    const x = rand() * 128;
    const y = rand() * 128;
    const w = 10 + rand() * 20;
    const h = 3 + rand() * 5;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(50,45,60,0.12)';
    ctx.fillRect(x, y, w, h);
  }

  return cacheTexture(key, configureTexture(canvas, { repeatX: 0.35, repeatY: 0.55 }));
}

/** 128x128 stepping-stone / cobblestone trail texture for roads. */
export function createRoadTexture(biome) {
  const id = biome?.id || 'meadow';
  const key = `road:${id}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const surface = makeCanvas(128, 128);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const rand = seededRandom(hashSeed(key) + 97);

  ctx.fillStyle = '#ede8dc';
  ctx.fillRect(0, 0, 128, 128);

  // Soft stepping-stone pavers repeating smoothly along the road cylinder.
  for (let row = 0; row < 4; row++) {
    const y = row * 32 + 16;
    const xOff = (row % 2) * 32;
    for (let col = -1; col < 3; col++) {
      const x = col * 64 + xOff + 16;
      const w = 44 + (rand() - 0.5) * 6;
      const h = 22 + (rand() - 0.5) * 3;
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,250,0.58)' : 'rgba(225,215,198,0.45)';
      ctx.strokeStyle = 'rgba(130,115,98,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  return cacheTexture(key, configureTexture(canvas, { repeatX: 1, repeatY: 2.5 }));
}

/** 128x128 carved cream stone / warm plaster texture for FortBatch bases. */
export function createFortBaseTexture() {
  const key = 'fort:base';
  if (textureCache.has(key)) return textureCache.get(key);
  const surface = makeCanvas(128, 128);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const rand = seededRandom(4242);

  ctx.fillStyle = '#f8f4ec';
  ctx.fillRect(0, 0, 128, 128);

  // Faint concentric plaster / masonry lines.
  for (let i = 0; i < 4; i++) {
    const y = i * 32;
    ctx.strokeStyle = 'rgba(140,120,95,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
    const x = ((i % 2) * 32 + 16) % 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 32);
    ctx.stroke();
  }
  for (let i = 0; i < 60; i++) {
    wrappedDot(ctx, 128, rand() * 128, rand() * 128, 1 + rand() * 2,
      rand() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(155,135,110,0.1)');
  }

  return cacheTexture(key, configureTexture(canvas, { repeatX: 2, repeatY: 1 }));
}

/** 128x128 vertical sunlit canopy gradient + painterly leaf dappling for tree crowns. */
export function createTreeFoliageTexture(biome) {
  const id = biome?.id || 'meadow';
  const key = `foliage:${id}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const surface = makeCanvas(128, 128);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const rand = seededRandom(hashSeed(key) + 193);

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.55, '#ecece6');
  grad.addColorStop(1, '#c8cec8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  for (let i = 0; i < 64; i++) {
    wrappedDot(ctx, 128, rand() * 128, rand() * 128, 4 + rand() * 8,
      rand() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(40,60,50,0.12)');
  }

  return cacheTexture(key, configureTexture(canvas, { repeatX: 1, repeatY: 1 }));
}

/** Dispose all cached procedural textures (safe to call in tests or teardown). */
export function disposeTextureCache() {
  for (const texture of textureCache.values()) {
    if (texture && typeof texture.dispose === 'function') texture.dispose();
  }
  textureCache.clear();
}
