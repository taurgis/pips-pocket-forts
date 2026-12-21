/**
 * @file Pip's album — pure sticker logic and procedural SVG art.
 *
 * Each island id maps deterministically to one sticker:
 *   animal species (cycle of 11) × biome motif (cycle of 12) × chapter frame (10).
 * Because 11 and 12 are coprime and the chapter changes every 20 islands, all
 * 200 stickers are distinct. Everything is generated as an SVG string from
 * constants in this file, so there are no image files and no licensing issues.
 * No DOM, no storage and no randomness here: it runs unchanged in Node tests.
 */
import { biomeForLevel } from '../../render/biomes/biome-variants.js';

export const SPECIES = Object.freeze([
  'fox', 'bunny', 'bear', 'owl', 'frog', 'penguin', 'cat', 'hedgehog', 'panda', 'turtle', 'mouse',
]);
const CHAPTER_SIZE = 20;
const CHAPTER_COUNT = 10;

const HEX = /^#[0-9a-f]{6}$/i;
const safe = (color, fallback) => (typeof color === 'string' && HEX.test(color) ? color : fallback);
const INK = '#173f45';
const SILHOUETTE = '#c9d4d1';

/** Frame ring colour per chapter (index = chapter - 1). */
const FRAME_COLORS = Object.freeze([
  '#f6c94c', '#ff6f61', '#19b8d0', '#9b7ede', '#83cfa0',
  '#ff9f43', '#e86aa6', '#4f8cff', '#8d6e63', '#d4af37',
]);

/** Look of each species: fur, belly, ear shape, markings. */
const LOOKS = Object.freeze({
  fox: { fur: '#f08a3c', belly: '#fff1dc', ear: 'point', inner: '#3d2b25', cheeks: true },
  bunny: { fur: '#f3eee6', belly: '#ffffff', ear: 'long', inner: '#f7a8b8' },
  bear: { fur: '#a9703f', belly: '#e9c79a', ear: 'round', inner: '#e9c79a' },
  owl: { fur: '#8a6a4c', belly: '#f1e2c4', ear: 'tuft', inner: '#5d4631', rings: true },
  frog: { fur: '#6cc26b', belly: '#d8f2b8', ear: 'none', bumps: true },
  penguin: { fur: '#2f4858', belly: '#ffffff', ear: 'none', beak: true },
  cat: { fur: '#9aa3ad', belly: '#eef1f3', ear: 'point', inner: '#f7a8b8', whiskers: true },
  hedgehog: { fur: '#c79a6b', belly: '#f6dfc0', ear: 'round', inner: '#f6dfc0', spikes: true },
  panda: { fur: '#ffffff', belly: '#ffffff', ear: 'round', inner: '#2b2f33', ears: '#2b2f33', patches: true },
  turtle: { fur: '#7bc47f', belly: '#e6f4c8', ear: 'none', shell: true },
  mouse: { fur: '#c9b8d9', belly: '#f4ecfa', ear: 'biground', inner: '#f7a8b8' },
});

/** Palette used when a silhouette is drawn (everything collapses to one grey). */
function palette(look, mono) {
  if (mono) {
    return { fur: SILHOUETTE, belly: SILHOUETTE, inner: SILHOUETTE, ears: SILHOUETTE, ink: SILHOUETTE };
  }
  return { fur: look.fur, belly: look.belly, inner: look.inner || look.belly, ears: look.ears || look.fur, ink: INK };
}

/**
 * Deterministic sticker description for a level id.
 * @param {number} levelId 1-based island id
 */
export function stickerFor(levelId) {
  const id = Math.max(1, Math.floor(Number(levelId)) || 1);
  const biome = biomeForLevel(id);
  const chapter = Math.min(CHAPTER_COUNT, Math.ceil(id / CHAPTER_SIZE));
  return Object.freeze({
    id,
    species: SPECIES[(id - 1) % SPECIES.length],
    biome: biome.id,
    chapter,
    frame: (chapter - 1) % 5,
    ring: FRAME_COLORS[(chapter - 1) % FRAME_COLORS.length],
    sky: safe(biome.sky, '#b9e3d7'),
    ground: safe(biome.grass, '#83cfa0'),
    accent: safe(biome.grassLight, '#a8e3b4'),
  });
}

/** Level ids the player owns a sticker for, ascending, ignoring junk. */
export function ownedIds(beaten, total) {
  const set = new Set();
  for (const value of Array.isArray(beaten) ? beaten : []) {
    const id = Number(value);
    if (Number.isInteger(id) && id >= 1 && id <= total) set.add(id);
  }
  return [...set].sort((a, b) => a - b);
}

/** Number of album pages for `total` levels. */
export function pagesFor(total) {
  return Math.max(1, Math.min(CHAPTER_COUNT, Math.ceil(total / CHAPTER_SIZE)));
}

/** The chapter page (1-based) a given level id lives on. */
export function chapterOfLevel(id) {
  return Math.min(CHAPTER_COUNT, Math.max(1, Math.ceil(id / CHAPTER_SIZE)));
}

/** Level ids on a chapter page, limited to `total` levels. */
export function levelsOnPage(chapter, total) {
  const first = (chapter - 1) * CHAPTER_SIZE + 1;
  const ids = [];
  for (let id = first; id < first + CHAPTER_SIZE && id <= total; id += 1) ids.push(id);
  return ids;
}

const num = (value) => Math.round(value * 10) / 10;

function polygon(points, attrs) {
  return `<polygon points="${points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ')}" ${attrs}/>`;
}

function regular(sides, radius, rotation = -Math.PI / 2) {
  const points = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i * 2 * Math.PI) / sides;
    points.push([50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)]);
  }
  return points;
}

function badge(outer, inner, spikes) {
  const points = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / spikes;
    const radius = i % 2 ? inner : outer;
    points.push([50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)]);
  }
  return points;
}

/** Frame outline (0 circle, 1 rounded square, 2 hexagon, 3 scallop badge, 4 octagon). */
function frameShape(kind, attrs) {
  switch (kind) {
    case 0: return `<circle cx="50" cy="50" r="46" ${attrs}/>`;
    case 1: return `<rect x="6" y="6" width="88" height="88" rx="22" ${attrs}/>`;
    case 2: return polygon(regular(6, 47), `stroke-linejoin="round" ${attrs}`);
    case 3: return polygon(badge(47, 42, 14), `stroke-linejoin="round" ${attrs}`);
    default: return polygon(regular(8, 47, Math.PI / 8), `stroke-linejoin="round" ${attrs}`);
  }
}

/** Small themed backdrop per biome; all drawn inside a radius of about 40. */
function motif(biome, s) {
  const g = s.ground;
  const light = '#ffffff';
  switch (biome) {
    case 'meadow': return `<path d="M10 74q40-16 80 0v20H10z" fill="${g}"/><circle cx="24" cy="70" r="3" fill="#ff6f61"/><circle cx="76" cy="72" r="3" fill="#f6c94c"/><circle cx="68" cy="26" r="7" fill="#f6c94c"/>`;
    case 'sunrise': return `<circle cx="50" cy="70" r="26" fill="#ffb26b"/><path d="M10 74h80v20H10z" fill="${g}"/><path d="M50 30v-6M26 40l-4-4M74 40l4-4" stroke="#ffb26b" stroke-width="3" stroke-linecap="round"/>`;
    case 'rain': return `<path d="M24 34q-2-9 8-9 3-8 12-4 9-2 11 7 9 0 9 7H24z" fill="${light}" opacity=".85"/><path d="M30 46l-3 8M46 46l-3 8M62 46l-3 8M74 50l-3 8" stroke="#4f8cff" stroke-width="2.5" stroke-linecap="round"/>`;
    case 'winter': return `<path d="M10 76q40-14 80 0v18H10z" fill="${light}"/><g stroke="${light}" stroke-width="2.5" stroke-linecap="round"><path d="M24 26v10M19 31h10M76 30v10M71 35h10M50 18v6M47 21h6"/></g>`;
    case 'night': return `<path d="M72 22a10 10 0 1 0 6 16 8 8 0 0 1-6-16z" fill="#f6e6a0"/><g fill="#f6e6a0"><circle cx="22" cy="28" r="2"/><circle cx="36" cy="20" r="1.6"/><circle cx="84" cy="52" r="1.8"/><circle cx="16" cy="56" r="1.6"/></g>`;
    case 'neon': return `<g stroke="#19e0ff" stroke-width="2" opacity=".85" fill="none"><path d="M10 70h80M10 82h80M30 62l-14 32M50 62v32M70 62l14 32"/></g><circle cx="76" cy="26" r="6" fill="none" stroke="#ff4fd8" stroke-width="2.5"/>`;
    case 'boss': return `<path d="M14 94l24-44h24l24 44z" fill="#4a3030"/><path d="M38 50l6-6h12l6 6z" fill="#ff6f3c"/><path d="M50 50v10M44 64l-2 12" stroke="#ff6f3c" stroke-width="2.5" stroke-linecap="round"/>`;
    case 'candy': return `<circle cx="24" cy="32" r="8" fill="#ff8fc7"/><path d="M18 32h12M24 26v12" stroke="${light}" stroke-width="2" stroke-linecap="round"/><circle cx="76" cy="36" r="6" fill="#9b7ede"/><path d="M10 78q20-10 40 0t40 0v16H10z" fill="#ffd1e8"/>`;
    case 'forest': return `<path d="M20 74l10-28 10 28zM66 74l12-34 12 34z" fill="${g}"/><path d="M28 74h4v10h-4zM76 74h4v10h-4z" fill="#7a5230"/>`;
    case 'desert': return `<circle cx="72" cy="26" r="8" fill="#ffd36b"/><path d="M6 78q30-24 56-4 14 8 32-4v24H6z" fill="#e9c37a"/><path d="M22 62v-10m0 4h-5m5 2h5" stroke="#6aa86a" stroke-width="3" stroke-linecap="round"/>`;
    case 'coast': return `<path d="M6 70q11-8 22 0t22 0 22 0 22 0v24H6z" fill="#4fc3e8"/><path d="M6 80q11-8 22 0t22 0 22 0 22 0" fill="none" stroke="${light}" stroke-width="2" opacity=".8"/><circle cx="76" cy="26" r="6" fill="#ffd36b"/>`;
    case 'crystal': return `<path d="M20 82l8-26 8 26zM62 82l10-34 10 34z" fill="#b58cff"/><path d="M28 56l-3 26M72 48l-4 34" stroke="${light}" stroke-width="1.6" opacity=".7"/>`;
    default: return `<circle cx="26" cy="30" r="4" fill="${s.accent}"/><circle cx="76" cy="34" r="3" fill="${s.accent}"/>`;
  }
}

function ears(look, c) {
  switch (look.ear) {
    case 'point': return `<path d="M30 46l-2-22 18 12z" fill="${c.ears}"/><path d="M70 46l2-22-18 12z" fill="${c.ears}"/><path d="M33 40l-1-10 8 6z" fill="${c.inner}"/><path d="M67 40l1-10-8 6z" fill="${c.inner}"/>`;
    case 'tuft': return `<path d="M32 44l-5-20 16 10z" fill="${c.ears}"/><path d="M68 44l5-20-16 10z" fill="${c.ears}"/>`;
    case 'long': return `<ellipse cx="38" cy="26" rx="6" ry="17" fill="${c.ears}" transform="rotate(-8 38 26)"/><ellipse cx="62" cy="26" rx="6" ry="17" fill="${c.ears}" transform="rotate(8 62 26)"/><ellipse cx="38" cy="27" rx="2.8" ry="12" fill="${c.inner}" transform="rotate(-8 38 27)"/><ellipse cx="62" cy="27" rx="2.8" ry="12" fill="${c.inner}" transform="rotate(8 62 27)"/>`;
    case 'round': return `<circle cx="31" cy="38" r="8" fill="${c.ears}"/><circle cx="69" cy="38" r="8" fill="${c.ears}"/><circle cx="31" cy="38" r="4" fill="${c.inner}"/><circle cx="69" cy="38" r="4" fill="${c.inner}"/>`;
    case 'biground': return `<circle cx="28" cy="36" r="11" fill="${c.ears}"/><circle cx="72" cy="36" r="11" fill="${c.ears}"/><circle cx="28" cy="36" r="6.5" fill="${c.inner}"/><circle cx="72" cy="36" r="6.5" fill="${c.inner}"/>`;
    default: return '';
  }
}

/** The animal's face, centred at (50, 58), about 54 wide. */
function animal(species, mono) {
  const look = LOOKS[species];
  const c = palette(look, mono);
  let out = '';
  if (look.spikes) {
    out += `<path d="M24 56l-6-12 10 3-2-13 10 8 2-13 8 9 4-13 4 13 8-9 2 13 10-8-2 13 10-3-6 12z" fill="${mono ? SILHOUETTE : '#7a5a3a'}"/>`;
  }
  if (look.shell) {
    out += `<ellipse cx="50" cy="78" rx="30" ry="17" fill="${mono ? SILHOUETTE : '#4f8f55'}"/>`;
    if (!mono) out += '<path d="M34 72l8 8M50 66v16M66 72l-8 8" stroke="#3b6e42" stroke-width="2" stroke-linecap="round"/>';
  }
  out += ears(look, c);
  out += `<circle cx="50" cy="58" r="27" fill="${c.fur}"/>`;
  if (look.patches) out += `<ellipse cx="38" cy="54" rx="6" ry="8" fill="${mono ? SILHOUETTE : '#2b2f33'}" transform="rotate(20 38 54)"/><ellipse cx="62" cy="54" rx="6" ry="8" fill="${mono ? SILHOUETTE : '#2b2f33'}" transform="rotate(-20 62 54)"/>`;
  if (look.cheeks) out += `<path d="M24 62l6-6 4 12zM76 62l-6-6-4 12z" fill="${c.belly}"/>`;
  if (look.bumps) out += `<circle cx="36" cy="36" r="9" fill="${c.fur}"/><circle cx="64" cy="36" r="9" fill="${c.fur}"/>`;
  if (look.rings) out += `<circle cx="38" cy="54" r="11" fill="${c.belly}"/><circle cx="62" cy="54" r="11" fill="${c.belly}"/>`;
  if (look.beak === undefined && !look.rings) out += `<ellipse cx="50" cy="68" rx="14" ry="10" fill="${c.belly}"/>`;
  if (look.beak) out += `<path d="M34 50q16-10 32 0-2 22-16 24-14-2-16-24z" fill="${c.belly}"/>`;
  if (mono) return out;
  const eye = (x) => `<circle cx="${x}" cy="55" r="4.2" fill="${c.ink}"/><circle cx="${x + 1.3}" cy="53.6" r="1.4" fill="#ffffff"/>`;
  out += eye(39) + eye(61);
  if (look.beak) out += '<path d="M44 62h12l-6 7z" fill="#ff9f43"/>';
  else if (look.rings) out += '<path d="M46 62h8l-4 8z" fill="#ff9f43"/>';
  else out += `<ellipse cx="50" cy="63" rx="3.6" ry="2.8" fill="${species === 'cat' || species === 'bunny' || species === 'mouse' ? '#f08aa0' : c.ink}"/>`;
  if (!look.beak && !look.rings) {
    const mouth = look.bumps ? 'M38 70q12 9 24 0' : 'M44 67q6 6 12 0';
    out += `<path d="${mouth}" fill="none" stroke="${c.ink}" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  if (look.whiskers) out += `<path d="M22 62l14 2M22 70l14-3M78 62l-14 2M78 70l-14-3" stroke="${c.ink}" stroke-width="1.6" stroke-linecap="round"/>`;
  out += '<circle cx="31" cy="64" r="4" fill="#ff8fa3" opacity=".45"/><circle cx="69" cy="64" r="4" fill="#ff8fa3" opacity=".45"/>';
  return out;
}

/**
 * SVG markup for a sticker (or its empty silhouette when `locked`).
 * The string only contains constants from this module (colours are validated
 * hex values), so it is safe to inject with innerHTML.
 * @param {number} levelId
 * @param {{ locked?: boolean }} [options]
 */
export function stickerSvg(levelId, { locked = false } = {}) {
  const s = stickerFor(levelId);
  if (locked) {
    const outline = frameShape(s.frame, `fill="#eef2f0" stroke="#aebdb9" stroke-width="3" stroke-dasharray="6 5"`);
    return `<svg class="pa-svg is-locked" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${outline}<g opacity=".9">${animal(s.species, true)}</g></svg>`;
  }
  const clip = `pa-clip-${s.id}`;
  const body = frameShape(s.frame, `fill="${s.sky}" stroke="${s.ring}" stroke-width="6"`);
  const clipDef = `<clipPath id="${clip}">${frameShape(s.frame, '')}</clipPath>`;
  const inner = s.chapter > 5
    ? frameShape(s.frame, `fill="none" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="2 4" transform="translate(50 50) scale(.9) translate(-50 -50)"`)
    : '';
  return `<svg class="pa-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><defs>${clipDef}</defs>${body}<g clip-path="url(#${clip})">${motif(s.biome, s)}</g>${inner}${animal(s.species, false)}</svg>`;
}
