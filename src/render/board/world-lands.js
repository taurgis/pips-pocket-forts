/**
 * @file What lies far below the island, per landscape. Colours only; the shapes
 * are made in world-below.js. Everything here is soft on purpose: the island,
 * its numbers, flags and roads stay the clearest thing on screen, and
 * tests/world-below.test.js holds every landscape to one limit of contrast.
 *
 * `bands`: colours from the deepest to the highest ground, each with the height
 * where it starts. `size`: of the shapes. `rise`: how hilly. `haze`: how much
 * air lies over it. `cloud`: lit top and shaded foot of the clouds.
 */

const water = (deep, sea, shallow, foam) => [[-9, deep], [-0.32, sea], [0.02, shallow], [0.17, foam]];

export const LANDS = {
  meadow: {
    bands: [...water('#5fb0c0', '#6cbcc8', '#87cfd2', '#c9ebe0'), [0.205, '#e9dcb0'], [0.27, '#8fca9d'], [0.45, '#75b98a']],
    trees: ['#5a9f79', '#69ac82'], haze: 0.26,
  },
  // Gold, not pink: a pink sea looks like skin.
  sunrise: {
    bands: [...water('#d99c4c', '#e4ac58', '#eec272', '#f8dfa4'), [0.205, '#f3d79c'], [0.27, '#b9bd7c'], [0.45, '#a0ab70']],
    trees: ['#81955f', '#90a26a'], cloud: ['#fff3dc', '#e9bd8c'], haze: 0.2,
    glint: '#ffe9ae',
  },
  rain: {
    bands: [...water('#6b86a5', '#7894b1', '#8ca6bf', '#b9ccd9'), [0.205, '#b4b4a3'], [0.27, '#83a89c'], [0.45, '#729a90']],
    trees: ['#5e8181', '#6a8e8a'], cloud: ['#dfe6ee', '#8d9db8'], haze: 0.26,
  },
  // The island is white, so the land down there is blue.
  winter: {
    bands: [[-9, '#5f8cbc'], [-0.25, '#6f9dc9'], [0, '#89afd6'], [0.1, '#b3cee9'], [0.45, '#a6c4e3']],
    size: 4.4, rise: 0.8, haze: 0.2, cloud: ['#f2f7fc', '#b6cbe0'],
  },
  night: {
    bands: [...water('#18284a', '#1d3155', '#263f68', '#39577f'), [0.205, '#2f4866'], [0.27, '#294758'], [0.45, '#263f4f']],
    trees: ['#1f3749', '#243f50'], lights: ['#6f6656', '#77705a'], cloud: ['#435880', '#24334f'], haze: 0.22,
  },
  neon: {
    bands: [[-9, '#1d2347']], city: true, roof: '#27315f', glow: '#2f7f8c', warm: '#86568a', haze: 0.34,
  },
  boss: {
    bands: [[-9, '#b4552c'], [0.05, '#8f3a26'], [0.095, '#5c2826'], [0.13, '#3f222b'], [0.5, '#47262e'], [0.8, '#502c32']],
    river: true, size: 9, rise: 1.8, haze: 0.22,
  },
  candy: {
    bands: [...water('#e4a6d6', '#ebb4dd', '#f2c8e6', '#f9e6f3'), [0.205, '#f8e9cc'], [0.27, '#b6e3d2'], [0.45, '#a3d7e2']],
    trees: ['#bfa9e4', '#efa6c4', '#97cfdc'], round: true, cloud: ['#fff8fc', '#ecbbdd'], haze: 0.24,
  },
  forest: {
    bands: [[-9, '#66acaf'], [0.07, '#7fbeb6'], [0.1, '#c6d3a6'], [0.14, '#7cb183'], [0.3, '#669e71']],
    river: true, size: 11, rise: 0.8, trees: ['#589664', '#69a673', '#4f8c60', '#7fb27d'], round: true, wood: true,
    cloud: ['#eef6e8', '#b4d3b8'], haze: 0.28,
  },
  desert: {
    bands: [[-9, '#66b0a4'], [0.05, '#93bd85'], [0.09, '#dfb57c'], [0.4, '#e5c08a'], [0.8, '#ebcb97']],
    river: true, size: 12, rise: 0.6, dunes: true, haze: 0.4,
  },
  coast: {
    bands: [[-9, '#48a2bc'], [-0.3, '#59b2c6'], [-0.02, '#76c6cb'], [0.12, '#a0dbd2'], [0.17, '#e8ecd6'], [0.21, '#e9daae'], [0.31, '#8cc89d'], [0.47, '#76b78d']],
    trees: ['#569b7a', '#66a884'], size: 5, haze: 0.24,
  },
  crystal: {
    bands: [[-9, '#6a55ae'], [0.05, '#4d4182'], [0.09, '#322c58'], [0.5, '#393264'], [0.8, '#433a70']],
    river: true, size: 9, rise: 1.4, spikes: ['#70639f', '#4f7a94', '#85628c'], haze: 0.2,
  },
};

/** The lit top and shaded foot of a cloud over this landscape. */
export function cloudColours(biomeId) {
  return LANDS[biomeId]?.cloud || ['#ffffff', '#bfdadd'];
}
