// SPDX-License-Identifier: MIT
/**
 * @file Pip's album — pure sticker art and layout (procedural SVG, no image files).
 *
 * One sticker per tactical feat (`src/core/sticker-feats.js`): an animal (11
 * soft-toy animals and 8 dog breeds) with a pose/prop that matches the feat —
 * a flag for the first capture, a bridge, a balloon, a crown, a shield, a
 * trophy. Unearned stickers are drawn as a grey silhouette of the animal.
 * No DOM, no storage, no randomness: it runs unchanged in Node tests.
 */
import { FEATS, FEAT_GROUPS } from '../../core/sticker-feats.js';

export const ANIMALS = Object.freeze([
  'fox', 'bunny', 'bear', 'owl', 'frog', 'penguin', 'cat', 'hedgehog', 'panda', 'turtle', 'mouse',
]);
export const DOGS = Object.freeze([
  'corgi', 'dalmatian', 'beagle', 'poodle', 'collie', 'dachshund', 'pug', 'husky',
]);
export const SPECIES = Object.freeze([...ANIMALS, ...DOGS]);

const INK = '#173f45';
const SILHOUETTE = '#c9d4d1';
const GOLD = '#ffd23f';
const GOLD_DARK = '#c99a1d';

/** Per album page: backdrop, frame ring colour and frame shape (0 circle … 4 octagon). */
const GROUP_LOOK = Object.freeze({
  start: { sky: '#cdeccf', ring: '#f6c94c', frame: 0 },
  routes: { sky: '#c3e6f7', ring: '#19b8d0', frame: 1 },
  clever: { sky: '#ffe3b8', ring: '#ff9f43', frame: 2 },
  brave: { sky: '#f6d3df', ring: '#e86aa6', frame: 3 },
  wins: { sky: '#e4d9ff', ring: '#9b7ede', frame: 4 },
});

/** Which animal wears which feat (dogs on 14 of the 28). */
const SPECIES_OF = Object.freeze({
  first: 'corgi', tier2: 'hedgehog', clash: 'pug', juggler: 'frog', helper: 'cat', neutralSweep: 'bunny', kingdom: 'poodle',
  bridge: 'beagle', tunnel: 'dachshund', balloon: 'husky', takeBalloon: 'owl', explorer: 'fox',
  twin: 'panda', chain: 'dachshund', double: 'poodle', pincer: 'dalmatian', justEnough: 'mouse', snipe: 'beagle', giant: 'bear', rainbow: 'penguin',
  rescue: 'dalmatian', hold: 'turtle', tier3: 'owl', stopBig: 'collie', lastFort: 'bear',
  quickWin: 'fox', flawless: 'collie', comebackWin: 'corgi',
});

/** Language-neutral icon hint for pre-readers: what to do, as a few symbols. */
export const HINT_ICONS = Object.freeze({
  first: '👆🏰', tier2: '🏰⬆️', clash: '⚔️', juggler: '🤹', helper: '🏰❤️🏰', neutralSweep: '🏰🏰🏰', kingdom: '👑🏰🏰🏰',
  bridge: '🌉➡️🏰', tunnel: '⛰️➡️🏰', balloon: '🎈➡️🏰', takeBalloon: '🎈🏰', explorer: '🌉⛰️🎈',
  twin: '🏰⚡🏰', chain: '🏰🏰🏰⚡', double: '🏰🏰➡️🏰', pincer: '➡️🏰⬅️', justEnough: '😅🏰', snipe: '🎯🏰', giant: '💪🏰', rainbow: '🔴🟢🏰',
  rescue: '🏰↩️', hold: '⚔️⚔️⚔️', tier3: '🏰⭐⭐⭐', stopBig: '⚠️🛡️', lastFort: '1️⃣🏰🛡️',
  quickWin: '⏱️🏆', flawless: '✨🏆', comebackWin: '📉🏆',
});

const FEAT_BY_ID = new Map(FEATS.map((feat) => [feat.id, feat]));

/** Deterministic description of one sticker. Unknown ids fall back to the first feat. */
export function stickerFor(featId) {
  const feat = FEAT_BY_ID.get(featId) || FEATS[0];
  const look = GROUP_LOOK[feat.group];
  return Object.freeze({
    id: feat.id,
    group: feat.group,
    level: feat.level,
    species: SPECIES_OF[feat.id],
    isDog: DOGS.includes(SPECIES_OF[feat.id]),
    sky: look.sky,
    ring: look.ring,
    frame: look.frame,
  });
}

/** Number of album pages (one per feat group). */
export const pagesFor = () => FEAT_GROUPS.length;

/** Group (album page) name for a 1-based page number. */
export const groupOfPage = (page) => FEAT_GROUPS[Math.min(FEAT_GROUPS.length, Math.max(1, page)) - 1];

/** Album page (1-based) that holds a feat. */
export const pageOfFeat = (featId) => Math.max(1, FEAT_GROUPS.indexOf(stickerFor(featId).group) + 1);

/** Feat ids on a page, in album order. */
export const featsOnPage = (page) => FEATS.filter((feat) => feat.group === groupOfPage(page)).map((feat) => feat.id);

/** Feat ids the player owns (known ids with a count >= 1), in album order. */
export function ownedFeats(stickers) {
  const map = stickers && typeof stickers === 'object' ? stickers : {};
  return FEATS.filter((feat) => Number.isInteger(map[feat.id]) && map[feat.id] >= 1).map((feat) => feat.id);
}

// ---------------------------------------------------------------------------
// Faces
// ---------------------------------------------------------------------------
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

function frameShape(kind, attrs) {
  switch (kind) {
    case 0: return `<circle cx="50" cy="50" r="46" ${attrs}/>`;
    case 1: return `<rect x="6" y="6" width="88" height="88" rx="22" ${attrs}/>`;
    case 2: return polygon(regular(6, 47), `stroke-linejoin="round" ${attrs}`);
    case 3: return polygon(badge(47, 42, 14), `stroke-linejoin="round" ${attrs}`);
    default: return polygon(regular(8, 47, Math.PI / 8), `stroke-linejoin="round" ${attrs}`);
  }
}

/** Look of each classic animal: fur, belly, ear shape, markings. */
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

/** Look of each dog breed. `ear`: upright | floppy | longfloppy | fluff | semi | fold. */
const DOG_LOOKS = Object.freeze({
  corgi: { fur: '#f0a14e', ear: 'upright', earColor: '#f0a14e', inner: '#f9cfa4', blaze: '#ffffff', muzzle: '#fff4e4', tongue: true },
  dalmatian: { fur: '#ffffff', ear: 'floppy', earColor: '#2b2f33', muzzle: '#ffffff', spots: true, tongue: true },
  beagle: { fur: '#c98a4d', ear: 'floppy', earColor: '#7a4524', blaze: '#ffffff', muzzle: '#fff4e4', patch: '#7a4524' },
  poodle: { fur: '#f0e0cc', ear: 'fluff', earColor: '#f0e0cc', muzzle: '#fbf2e6', puff: true },
  collie: { fur: '#2b2f33', ear: 'semi', earColor: '#2b2f33', blaze: '#ffffff', muzzle: '#ffffff', tongue: true },
  dachshund: { fur: '#9a5a32', ear: 'longfloppy', earColor: '#74411f', muzzle: '#c98a4d' },
  pug: { fur: '#ead2a2', ear: 'fold', earColor: '#4a3b32', muzzle: '#4a3b32', mask: true },
  husky: { fur: '#8e9aa6', ear: 'upright', earColor: '#8e9aa6', inner: '#f2f4f6', blaze: '#ffffff', muzzle: '#ffffff', cap: '#5d6873' },
});

function palette(look, mono) {
  if (mono) {
    return { fur: SILHOUETTE, belly: SILHOUETTE, inner: SILHOUETTE, ears: SILHOUETTE, ink: SILHOUETTE };
  }
  return { fur: look.fur, belly: look.belly, inner: look.inner || look.belly, ears: look.ears || look.fur, ink: INK };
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

/** A classic animal's face, centred at (50, 58), about 54 wide. */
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

/** Ears that sit behind the face (upright, semi) and ears drawn over it (floppy, fluff, fold). */
function dogEars(look, color, mono) {
  const c = mono ? SILHOUETTE : color;
  const inner = mono ? SILHOUETTE : (look.inner || color);
  switch (look.ear) {
    case 'upright': return { back: `<path d="M27 50l-2-34 24 20z" fill="${c}"/><path d="M73 50l2-34-24 20z" fill="${c}"/><path d="M30 42l-1-18 12 11z" fill="${inner}"/><path d="M70 42l1-18-12 11z" fill="${inner}"/>`, front: '' };
    case 'semi': return { back: `<path d="M28 48l-3-26q9-6 22 12z" fill="${c}"/><path d="M72 48l3-26q-9-6-22 12z" fill="${c}"/>`, front: '' };
    case 'floppy': return { back: '', front: `<ellipse cx="25" cy="56" rx="9" ry="17" fill="${c}" transform="rotate(14 25 56)"/><ellipse cx="75" cy="56" rx="9" ry="17" fill="${c}" transform="rotate(-14 75 56)"/>` };
    case 'longfloppy': return { back: '', front: `<ellipse cx="24" cy="64" rx="9" ry="21" fill="${c}" transform="rotate(8 24 64)"/><ellipse cx="76" cy="64" rx="9" ry="21" fill="${c}" transform="rotate(-8 76 64)"/>` };
    case 'fluff': return { back: '', front: `<circle cx="22" cy="60" r="12" fill="${c}"/><circle cx="78" cy="60" r="12" fill="${c}"/><circle cx="50" cy="29" r="11" fill="${c}"/><circle cx="39" cy="32" r="8" fill="${c}"/><circle cx="61" cy="32" r="8" fill="${c}"/>` };
    default: return { back: '', front: `<path d="M31 36q-11-3-9 12 10-1 15-9z" fill="${c}"/><path d="M69 36q11-3 9 12-10-1-15-9z" fill="${c}"/>` };
  }
}

/** A dog's face, drawn on the same 100×100 canvas as `animal()`. */
function dog(species, mono) {
  const look = DOG_LOOKS[species];
  const fill = (color) => (mono ? SILHOUETTE : color);
  const earSet = dogEars(look, look.earColor, mono);
  let out = earSet.back;
  out += `<circle cx="50" cy="58" r="27" fill="${fill(look.fur)}"/>`;
  if (!mono) {
    if (look.cap) out += `<path d="M26 52q0-26 24-26t24 26q-10-10-24-8-14-2-24 8z" fill="${look.cap}"/>`;
    if (look.blaze) out += `<path d="M44 33h12l3 24H41z" fill="${look.blaze}"/>`;
    if (look.patch) out += `<ellipse cx="34" cy="50" rx="7" ry="9" fill="${look.patch}"/>`;
    if (look.spots) out += '<circle cx="35" cy="45" r="3.4" fill="#2b2f33"/><circle cx="64" cy="43" r="2.8" fill="#2b2f33"/><circle cx="55" cy="38" r="2.2" fill="#2b2f33"/><circle cx="30" cy="62" r="2.4" fill="#2b2f33"/><circle cx="72" cy="58" r="3" fill="#2b2f33"/>';
    if (look.mask) out += '<ellipse cx="50" cy="60" rx="19" ry="17" fill="#4a3b32"/>';
  }
  const muzzleRy = species === 'dachshund' ? 12 : 10;
  out += `<ellipse cx="50" cy="${species === 'dachshund' ? 69 : 67}" rx="${species === 'dachshund' ? 12 : 14}" ry="${muzzleRy}" fill="${fill(look.mask ? '#6a5546' : look.muzzle)}"/>`;
  out += earSet.front;
  if (look.puff && !mono) out += '<circle cx="50" cy="27" r="3" fill="#f0e0cc"/>';
  if (mono) return out;
  const eye = (x) => `<circle cx="${x}" cy="54" r="4.2" fill="${INK}"/><circle cx="${x + 1.3}" cy="52.6" r="1.4" fill="#ffffff"/>`;
  out += eye(39) + eye(61);
  const noseY = species === 'dachshund' ? 64 : 62.5;
  out += `<ellipse cx="50" cy="${noseY}" rx="4.6" ry="3.3" fill="${INK}"/>`;
  out += `<path d="M50 ${noseY + 3}v3.5M50 ${noseY + 6.5}q-5 4-9 1M50 ${noseY + 6.5}q5 4 9 1" fill="none" stroke="${mono ? SILHOUETTE : INK}" stroke-width="2" stroke-linecap="round"/>`;
  if (look.tongue) out += `<path d="M46 ${noseY + 9}q4 9 8 0z" fill="#ff8fa3"/>`;
  out += '<circle cx="31" cy="64" r="4" fill="#ff8fa3" opacity=".4"/><circle cx="69" cy="64" r="4" fill="#ff8fa3" opacity=".4"/>';
  return out;
}

const face = (species, mono) => (DOG_LOOKS[species] ? dog(species, mono) : animal(species, mono));

// ---------------------------------------------------------------------------
// Props: what the animal is doing. `back` is drawn behind it, `front` over it.
// ---------------------------------------------------------------------------
function star(cx, cy, r, fill) {
  return polygon(badge(r, r * 0.45, 5).map(([x, y]) => [cx + (x - 50), cy + (y - 50)]), `fill="${fill}" stroke-linejoin="round"`);
}

const PROPS = Object.freeze({
  first: { front: '<path d="M84 96V58" stroke="#7a5230" stroke-width="3" stroke-linecap="round"/><path d="M84 58l13 6-13 7z" fill="#ff6f61"/>' },
  tier2: { back: '<path d="M6 96V74h5v-4h4v4h4v-4h4v4h5v22z" fill="#d9c9ae" stroke="#173f45" stroke-width="1.6" stroke-linejoin="round"/>', front: '<path d="M76 32l9-9 9 9M76 44l9-9 9 9" fill="none" stroke="#46b86a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>' },
  clash: { front: `<path d="M64 98l30-30M94 98L64 68" stroke="#a9703f" stroke-width="5.5" stroke-linecap="round"/>${star(79, 62, 8, GOLD)}` },
  juggler: { front: '<circle cx="16" cy="24" r="7" fill="#ff9f43"/><circle cx="50" cy="12" r="7" fill="#19b8d0"/><circle cx="84" cy="24" r="7" fill="#e86aa6"/><path d="M22 34q6 14 14 18M78 34q-6 14-14 18" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="3 4" stroke-linecap="round"/>' },
  helper: { front: '<path d="M80 98c-18-11-18-24-8-24 5 0 8 4 8 4s3-4 8-4c10 0 10 13-8 24z" fill="#ff6f61" stroke="#c24a40" stroke-width="2" stroke-linejoin="round"/><path d="M80 82v8M76 86h8" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>' },
  neutralSweep: { back: '<path d="M10 98V70M24 98V70M38 98V70" stroke="#7a5230" stroke-width="3" stroke-linecap="round"/><path d="M10 70l11 5-11 5zM24 70l11 5-11 5zM38 70l11 5-11 5z" fill="#46b86a"/>' },
  kingdom: { front: `<path d="M33 40l3-17 8 8 6-12 6 12 8-8 3 17z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="2" stroke-linejoin="round"/><circle cx="36" cy="22" r="2.4" fill="#ff6f61"/><circle cx="50" cy="17" r="2.4" fill="#4f8cff"/><circle cx="64" cy="22" r="2.4" fill="#ff6f61"/>` },
  bridge: { back: '<rect x="0" y="84" width="100" height="16" fill="#6ec3e8"/><path d="M0 86Q50 46 100 86" fill="none" stroke="#a9703f" stroke-width="8"/><path d="M14 76v10M32 66v20M68 66v20M86 76v10" stroke="#8a5a2f" stroke-width="3"/><path d="M0 92q12-5 25 0t25 0 25 0 25 0" fill="none" stroke="#ffffff" stroke-width="2" opacity=".8"/>' },
  tunnel: { back: '<path d="M0 100V72q26-38 56-2 22-20 44 6v24z" fill="#7bb36b"/><path d="M8 100V88q12-20 24 0v12z" fill="#3a2f2a"/><path d="M72 100V90q8-12 16 0v10z" fill="#3a2f2a"/>' },
  balloon: { back: '<ellipse cx="80" cy="26" rx="12" ry="14" fill="#ff6f61"/><path d="M74 14q-4 12 2 26M86 14q4 12-2 26" fill="none" stroke="#ffffff" stroke-width="2" opacity=".8"/><path d="M80 40l-6 9h12z" fill="#ff6f61"/><path d="M74 49l-2 7M86 49l2 7" stroke="#7a5230" stroke-width="1.4"/><rect x="72" y="56" width="16" height="9" rx="2" fill="#a9703f"/>' },
  takeBalloon: { back: '<ellipse cx="22" cy="26" rx="12" ry="14" fill="#4f8cff"/><path d="M22 40l-6 9h12z" fill="#4f8cff"/><path d="M16 49l-2 7M28 49l2 7" stroke="#7a5230" stroke-width="1.4"/><rect x="14" y="56" width="16" height="9" rx="2" fill="#a9703f"/><path d="M22 56V44" stroke="#173f45" stroke-width="1.6"/>', front: '<path d="M84 96V60" stroke="#7a5230" stroke-width="3" stroke-linecap="round"/><path d="M84 60l13 6-13 7z" fill="#46b86a"/>' },
  explorer: { front: '<circle cx="80" cy="80" r="14" fill="#ffffff" stroke="#173f45" stroke-width="3"/><path d="M80 69l4 11-4 11-4-11z" fill="#e5484d"/><path d="M80 91l4-11H76z" fill="#8a97a5"/><circle cx="80" cy="80" r="1.8" fill="#173f45"/>' },
  twin: { front: `<path d="M84 62l-9 15h7l-5 14 13-18h-8l6-11z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M16 62l9 15h-7l5 14-13-18h8l-6-11z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linejoin="round"/>` },
  chain: { front: '<g fill="none" stroke="#8a97a5" stroke-width="4"><ellipse cx="30" cy="91" rx="10" ry="5.5"/><ellipse cx="50" cy="91" rx="10" ry="5.5"/><ellipse cx="70" cy="91" rx="10" ry="5.5"/></g>' },
  double: { front: '<g fill="none" stroke="#ff7a1a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 74h20M16 66l8 8-8 8"/><path d="M96 74H76M84 66l-8 8 8 8"/></g>' },
  pincer: { front: '<g fill="none" stroke="#e5484d" stroke-width="6" stroke-linecap="round"><path d="M8 66q-2-26 22-28"/><path d="M92 66q2-26-22-28"/></g><path d="M30 38l-8-3 3 8zM70 38l8-3-3 8z" fill="#e5484d"/>' },
  justEnough: { front: '<path d="M80 36q-8 11 0 15 8-4 0-15z" fill="#8fd9ff" stroke="#3a9fd0" stroke-width="1.5" stroke-linejoin="round"/><path d="M90 52q-6 8 0 11 6-3 0-11z" fill="#8fd9ff" stroke="#3a9fd0" stroke-width="1.5" stroke-linejoin="round"/>' },
  snipe: { front: '<g fill="none" stroke="#e5484d" stroke-width="3.2" stroke-linecap="round"><circle cx="80" cy="80" r="13"/><path d="M80 62v11M80 87v11M62 80h11M87 80h11"/></g><circle cx="80" cy="80" r="2.4" fill="#e5484d"/>' },
  giant: { front: '<path d="M86 14l5 5v40h-10V19z" fill="#e3eaee" stroke="#8a97a5" stroke-width="1.6" stroke-linejoin="round"/><rect x="76" y="59" width="20" height="5" rx="2.5" fill="#a9703f"/><rect x="83" y="64" width="6" height="14" rx="2" fill="#7a5230"/>' },
  rainbow: { back: '<g fill="none" stroke-width="4.5"><path d="M4 84A46 46 0 0 1 96 84" stroke="#ff6f61"/><path d="M10 84A40 40 0 0 1 90 84" stroke="#ffb64d"/><path d="M16 84A34 34 0 0 1 84 84" stroke="#ffd23f"/><path d="M22 84A28 28 0 0 1 78 84" stroke="#83cfa0"/><path d="M28 84A22 22 0 0 1 72 84" stroke="#4fc3e8"/></g>' },
  rescue: { front: '<circle cx="80" cy="80" r="13" fill="none" stroke="#ffffff" stroke-width="8"/><circle cx="80" cy="80" r="13" fill="none" stroke="#e5484d" stroke-width="8" stroke-dasharray="10.2 10.2"/>' },
  hold: { front: '<rect x="2" y="82" width="96" height="16" rx="3" fill="#d98b6c" stroke="#a85f45" stroke-width="2"/><path d="M2 90h96M26 82v8M50 82v8M74 82v8M14 90v8M38 90v8M62 90v8M86 90v8" stroke="#a85f45" stroke-width="2"/>' },
  tier3: { front: `${star(26, 22, 9, GOLD)}${star(50, 12, 10, GOLD)}${star(74, 22, 9, GOLD)}` },
  stopBig: { front: '<path d="M62 62h32v17q0 14-16 20-16-6-16-20z" fill="#4f8cff" stroke="#173f45" stroke-width="3" stroke-linejoin="round"/><path d="M71 79l6 6 10-12" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' },
  lastFort: { front: '<path d="M68 98V77h5v-4h5v4h5v-4h5v4h5v-4h5v25z" fill="#d9c9ae" stroke="#173f45" stroke-width="2" stroke-linejoin="round"/><path d="M80 98v-9q5-6 10 0v9z" fill="#7a5230"/><path d="M82 73V60" stroke="#173f45" stroke-width="2"/><path d="M82 60l9 3.5-9 3.5z" fill="#ff6f61"/>' },
  quickWin: { front: '<path d="M4 60h16M8 70h14M4 80h16" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/><circle cx="80" cy="80" r="14" fill="#ffffff" stroke="#173f45" stroke-width="3"/><rect x="75" y="61" width="10" height="5" rx="1.5" fill="#173f45"/><path d="M80 80V70M80 80l8 4" stroke="#e5484d" stroke-width="3" stroke-linecap="round"/>' },
  flawless: { front: `<path d="M72 80l-5 18 13-6 13 6-5-18z" fill="#4f8cff"/><circle cx="80" cy="72" r="13" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="2.5"/>${star(80, 72, 7, '#ffffff')}` },
  comebackWin: { front: `<path d="M68 62h24v10q0 12-12 14-12-2-12-14z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="2.4" stroke-linejoin="round"/><path d="M68 65q-10 0-8 9t10 7M92 65q10 0 8 9t-10 7" fill="none" stroke="${GOLD_DARK}" stroke-width="3"/><rect x="77" y="86" width="6" height="6" fill="${GOLD_DARK}"/><rect x="70" y="92" width="20" height="6" rx="2.5" fill="${GOLD_DARK}"/>${star(80, 70, 5, '#ffffff')}` },
});

/** The animal sits a little smaller and lower so props have room around it. */
const POSE = 'transform="translate(50 62) scale(.82) translate(-50 -58)"';

/**
 * SVG markup for a sticker (or its grey silhouette when `locked`).
 * The string only contains constants from this module, so it is safe for innerHTML.
 * @param {string} featId
 * @param {{ locked?: boolean }} [options]
 */
export function stickerSvg(featId, { locked = false } = {}) {
  const s = stickerFor(featId);
  const open = '<svg class="pa-svg%CLASS%" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">';
  if (locked) {
    const outline = frameShape(s.frame, 'fill="#eef2f0" stroke="#aebdb9" stroke-width="3" stroke-dasharray="6 5"');
    return `${open.replace('%CLASS%', ' is-locked')}${outline}<g ${POSE} opacity=".9">${face(s.species, true)}</g></svg>`;
  }
  const prop = PROPS[s.id] || {};
  const clip = `pa-clip-${s.id}`;
  const body = frameShape(s.frame, `fill="${s.sky}" stroke="${s.ring}" stroke-width="6"`);
  const clipDef = `<clipPath id="${clip}">${frameShape(s.frame, '')}</clipPath>`;
  return `${open.replace('%CLASS%', '')}<defs>${clipDef}</defs>${body}<g clip-path="url(#${clip})">${prop.back || ''}<g ${POSE}>${face(s.species, false)}</g>${prop.front ? `<g transform="translate(50 50) scale(.88) translate(-50 -50)">${prop.front}</g>` : ''}</g></svg>`;
}
