/**
 * @file A small drawing of a level's own island for its tile: its real coast,
 * its forts where they stand and the roads between them. Worked out from the
 * level, so it is always right and costs no picture.
 */

import { biomeForLevel } from '../../render/biomes/biome-variants.js';
import { generateIsland, roadPolyline, styleFor } from '../../render/biomes/island-shape.js';
import { computeBoardLayout } from '../../render/board/board-layout.js';

/** Seen from as high as on the board (PORTRAIT_PITCH of BoardScene.js). */
const LOW = 0.81;
/** How thick the island is. */
const THICK = 1.5;
const FORT = { player: '#19b8d0', neutral: '#fff8e8' };
const RIVAL = '#ff6f61';

const at = ({ x, z }) => `${x.toFixed(1)} ${(z * LOW).toFixed(1)}`;
const shape = (points) => `M${points.map(at).join('L')}Z`;

/**
 * @param {object} level
 * @param {{ done?: boolean }} [state] `done`: every fort is Pip's
 * @returns {string} an <svg>
 */
export function islandSketch(level, { done = false } = {}) {
  const { worldWidth, worldDepth, coords } = computeBoardLayout(level, 4, 3);
  const forts = new Map(coords.map(({ id, nx, ny }) => [id, { x: (nx - 0.5) * worldWidth, z: (ny - 0.5) * worldDepth }]));
  const roads = level.links.map(([a, b]) => roadPolyline(forts.get(a), forts.get(b), { arc: 0, sWave: 0 }));
  const biome = biomeForLevel(level);
  const style = styleFor(biome);
  const { outline, bounds } = generateIsland({ levelId: level.id, forts: [...forts.values()], roads, worldWidth, worldDepth, style, tier: 'low' });
  const middle = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  const land = outline.map(({ x, z }) => ({ x: middle.x + (x - middle.x) * 0.9, z: middle.z + (z - middle.z) * 0.88 }));
  const wide = bounds.maxX - bounds.minX + 1.4;
  const high = (bounds.maxZ - bounds.minZ) * LOW + THICK + 1.4;
  const coast = shape(outline);
  const way = roads.map((road) => `M${road.map(at).join('L')}`).join('');
  const towers = level.towers.map(({ id, owner }) => {
    const { x, z } = forts.get(id);
    const colour = done ? FORT.player : FORT[owner] ?? RIVAL;
    return `<circle cx="${x.toFixed(1)}" cy="${(z * LOW).toFixed(1)}" r="1.15" fill="${colour}"/>`;
  }).join('');
  return `<svg class="level-isle" viewBox="${(bounds.minX - 0.7).toFixed(1)} ${(bounds.minZ * LOW - 0.7).toFixed(1)} ${wide.toFixed(1)} ${high.toFixed(1)}" aria-hidden="true">`
    + `<g stroke="#173f45" stroke-width=".55" stroke-linejoin="round"><path transform="translate(0 ${THICK})" fill="${style.strata[1]}" d="${coast}"/><path fill="${style.sand}" d="${coast}"/></g>`
    + `<path fill="${biome.grass}" d="${shape(land)}"/>`
    + `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="#173f45" stroke-width="1.3" d="${way}"/><path stroke="${biome.path}" stroke-width=".75" d="${way}"/></g>`
    + `<g stroke="#173f45" stroke-width=".5">${towers}</g></svg>`;
}
