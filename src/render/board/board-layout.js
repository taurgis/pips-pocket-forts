// SPDX-License-Identifier: MIT
// Pure island layout (no three.js): maps level tower coordinates to world x/z
// and picks the island dimensions. Shared by BoardScene and the road tests.

// Spacious diorama dimensions tuned for airy, readable conquest-board spacing.
export const LANDSCAPE_WIDTH = 16.5;
export const LANDSCAPE_DEPTH = 13.0;
export const PORTRAIT_WIDTH = 13.0;
export const PORTRAIT_DEPTH = 18.0;
export const MIN_HUT_DISTANCE = 4.4;
export const PORTRAIT_ASPECT = 0.82;

/** Returns { worldWidth, worldDepth, coords: [{ id, x, z }] } for a viewport. */
export function computeBoardLayout(level, width, height) {
  const aspect = width / Math.max(1, height);
  const portrait = aspect < PORTRAIT_ASPECT;
  const baseW = portrait ? PORTRAIT_WIDTH : LANDSCAPE_WIDTH;
  const baseD = portrait ? PORTRAIT_DEPTH : LANDSCAPE_DEPTH;
  let densityScale = 1;
  let transpose = false;
  let flipX = false;
  const coords = [];
  if (level) {
    const towers = level.towers;
    if (towers.length > 6) {
      densityScale = Math.min(1.48, 1 + (towers.length - 6) * 0.065);
    }
    if (portrait && towers.length >= 2) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      let playerSumX = 0, playerCount = 0, enemySumX = 0, enemyCount = 0;
      for (const tower of towers) {
        if (tower.x < minX) minX = tower.x;
        if (tower.x > maxX) maxX = tower.x;
        if (tower.y < minY) minY = tower.y;
        if (tower.y > maxY) maxY = tower.y;
        if (tower.owner === 'player') { playerSumX += tower.x; playerCount++; }
        else if (tower.owner && tower.owner !== 'neutral') { enemySumX += tower.x; enemyCount++; }
      }
      if (maxX - minX > (maxY - minY) * 1.15) {
        transpose = true;
        const avgPlayerX = playerCount ? playerSumX / playerCount : 0;
        const avgEnemyX = enemyCount ? enemySumX / enemyCount : 1;
        flipX = avgPlayerX > avgEnemyX;
      }
    }
    for (const tower of towers) {
      const nx = transpose ? (flipX ? 1 - tower.y : tower.y) : tower.x;
      const ny = transpose ? (flipX ? tower.x : 1 - tower.x) : tower.y;
      coords.push({ id: tower.id, nx, ny });
    }
    if (coords.length >= 2) {
      const w0 = baseW * densityScale;
      const d0 = baseD * densityScale;
      let minDist = Infinity;
      for (let i = 0; i < coords.length; i++) {
        for (let j = i + 1; j < coords.length; j++) {
          const dist = Math.hypot((coords[i].nx - coords[j].nx) * w0, (coords[i].ny - coords[j].ny) * d0);
          if (dist < minDist) minDist = dist;
        }
      }
      if (minDist > 0 && minDist < MIN_HUT_DISTANCE) {
        densityScale = Math.min(1.85, densityScale * (MIN_HUT_DISTANCE / minDist));
      }
    }
  }
  return {
    worldWidth: baseW * densityScale,
    worldDepth: baseD * densityScale,
    coords: coords.map((c) => ({ id: c.id, nx: c.nx, ny: c.ny })),
  };
}
