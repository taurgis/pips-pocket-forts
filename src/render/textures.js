// Procedural storybook diorama textures for Pip's Pocket Forts.
// Zero extra draw calls, zero runtime network, deterministic via seededRandom.
// Every factory returns null gracefully when document/2D canvas is unavailable
// (e.g. Node unit tests).

import * as THREE from 'three';
import { seededRandom } from './canvas-textures.js';

const MAX_CACHE_ENTRIES = 64;
const textureCache = new Map();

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
  textureCache.set(key, texture);
  return texture;
}

function configureTexture(canvas, { repeatX = 1, repeatY = 1, anisotropy = 4, wrap = THREE.RepeatWrapping } = {}) {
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
