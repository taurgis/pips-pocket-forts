/**
 * @file Made by `npm run pip` (tools/pip-pictures.mjs), not by hand: how the strips of Pip are cut.
 * `x`, `y`, `wide` and `tall` say where one picture stands, as parts of his box on the page.
 */
export const STRIPS = Object.freeze({
  idle: { columns: 8, rows: 7, fps: 12, x: 0.2167, y: -0.1167, wide: 0.7417, tall: 1.1 },
  talk: { columns: 8, rows: 3, fps: 12, x: 0.2167, y: -0.1167, wide: 0.7417, tall: 1.1 },
  point: { columns: 8, rows: 7, fps: 12, x: 0.05, y: -0.1167, wide: 0.9167, tall: 1.1 },
  cheer: { columns: 8, rows: 8, fps: 20, x: 0.0833, y: -0.1833, wide: 0.8583, tall: 1.2083 },
  oops: { columns: 8, rows: 6, fps: 15, x: 0.1917, y: -0.1083, wide: 0.7417, tall: 1.0917 },
});
