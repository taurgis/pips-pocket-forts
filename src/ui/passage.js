/**
 * @file From the map or the last island to the next: clouds close over the screen from both
 * sides and part again. The engine keeps the timing (`pips-engine/feel/passage.js`); this
 * is only the picture.
 */
import { rise, settle } from 'pips-engine/feel/ease.js';
import { seeded } from 'pips-engine/world/random.js';

const COVER = 0.36;
const LEAVE = 0.46;

/** One cloud, drawn once: round on top, flat below, with a soft shadow. @type {HTMLCanvasElement | undefined} */
let cloud;
function cloudOf(/** @type {Document} */ doc) {
  if (cloud) return cloud;
  cloud = doc.createElement('canvas');
  cloud.width = 520;
  cloud.height = 320;
  const g = /** @type {CanvasRenderingContext2D} */ (cloud.getContext('2d'));
  const fill = g.createLinearGradient(0, 40, 0, 300);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.62, '#fdfaf2');
  fill.addColorStop(1, '#cfe6e6');
  g.fillStyle = fill;
  g.shadowColor = 'rgba(23,63,69,0.28)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 10;
  g.beginPath();
  for (const [x, y, r] of [[150, 200, 92], [250, 150, 112], [360, 185, 98], [430, 220, 68], [80, 230, 62]]) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, Math.PI * 2);
  }
  g.rect(80, 200, 350, 92);
  g.fill();
  return cloud;
}

/** Rows of clouds from each side, enough to leave no gap where they meet. */
function cloudsFor(/** @type {number} */ width, /** @type {number} */ height) {
  const chance = seeded(3);
  const size = Math.min(1.6, Math.min(width, height) / 375);
  const columns = Math.max(2, Math.ceil(width / 2 / (135 * size)));
  const rows = Math.ceil(height / (118 * size)) + 1;
  const puffs = [];
  for (let row = 0; row < rows; row++) {
    for (const side of [-1, 1]) {
      for (let column = 0; column < columns; column++) {
        const inward = (40 + column * 130) * size;
        const wide = (270 + chance() * 60) * size;
        puffs.push({
          side,
          wide,
          x: (side < 0 ? inward : width - inward) + (chance() - 0.5) * 36 * size,
          y: (-20 + row * 118 + (column % 2) * 56 + (chance() - 0.5) * 20) * size,
          lag: column * 0.04 + chance() * 0.04,
        });
      }
    }
  }
  return puffs.sort((a, b) => a.y - b.y);
}

/** @type {import('pips-engine/feel/passage.js').Look} */
export const LOOK = {
  cover: COVER,
  leave: LEAVE,
  colour: '#f4fbfc',
  // Clouds are soft: one canvas pixel per CSS pixel is enough.
  ratio: 1,
  scene(ctx, width, height) {
    const puffs = cloudsFor(width, height);
    const art = cloudOf(/** @type {Document} */ (ctx.canvas.ownerDocument));
    const size = Math.min(1.6, Math.min(width, height) / 375);
    // So far out that every cloud is off the screen.
    const away = width / 2 + 360 * size;
    /** How far a cloud is still on its way in, or already on its way out: 0 in place, 1 off the screen. */
    const gone = (/** @type {'in'|'out'} */ phase, /** @type {number} */ seconds, /** @type {number} */ lag) => (
      phase === 'in' ? 1 - settle((seconds - lag) / (COVER - lag)) : rise((seconds - (0.1 - lag)) / (LEAVE - 0.1)));
    return (phase, seconds) => {
      // Behind each side a sheet of the same white, so that no gap is left between two clouds. It comes
      // after its clouds and goes before them, so that its straight edge is never seen.
      const behind = gone(phase, seconds, phase === 'in' ? 0.16 : 0.14) * away * 1.3;
      ctx.fillStyle = '#f7faf6';
      ctx.fillRect(-behind, 0, width / 2 + 12, height);
      ctx.fillRect(width / 2 - 12 + behind, 0, width / 2 + 13, height);
      for (const puff of puffs) {
        const x = puff.x + puff.side * gone(phase, seconds, puff.lag) * away;
        const tall = (puff.wide * 320) / 520;
        ctx.drawImage(art, x - puff.wide / 2, puff.y - tall / 2, puff.wide, tall);
      }
    };
  },
};
