// SPDX-License-Identifier: MIT
import { CanvasTexture, SRGBColorSpace } from 'three';
import { ownerInfo } from './palette.js';

export function seededRandom(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

export function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function createTroopLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = 1006; // LinearFilter
  texture.generateMipmaps = false;
  return { canvas, texture, key: '' };
}

export function updateTroopLabel(label, troops, owner) {
  const key = `${troops}:${owner}`;
  if (label.key === key) return;
  label.key = key;
  const ctx = label.canvas.getContext('2d');
  const info = ownerInfo(owner);
  ctx.clearRect(0, 0, 256, 160);
  ctx.save();
  // A small dark offset gives depth without a neon halo around every number.
  ctx.shadowColor = 'rgba(23,63,69,.22)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 6;
  roundedRect(ctx, 22, 14, 212, 122, 42);
  ctx.fillStyle = '#173f45';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  roundedRect(ctx, 22, 6, 212, 122, 42);
  ctx.fillStyle = info.color;
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#fffaf0';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${troops >= 100 ? 62 : 76}px "Bricolage Grotesque Variable", sans-serif`;
  ctx.fillText(troops >= 99 ? 'MAX' : String(troops), 128, 70, 184);
  ctx.font = '700 25px "Manrope Variable", sans-serif';
  ctx.fillText(info.symbol, 128, 113);
  ctx.restore();
  label.texture.needsUpdate = true;
}
