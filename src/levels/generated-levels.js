// Data-driven extra campaign — levels 41..120 (chapters 3..6, 20 levels each).
//
// The generator is deterministic and data-only at runtime. It uses a seeded
// mulberry32 PRNG for metadata decks, square transforms and small data choices;
// it never runs the engine or the AI while producing levels. Every returned
// level is a plain JSON-able object with the shared campaign shape:
//   { id, name, aiCadence, chapter, family, variant, aiStyle, towers, links }
//
// Balance design (measured separately with src/core/level-runner.js):
// - Player start forts sit on one side, the 12 neutral topology patterns sit in
//   the contested center band, and enemy forts sit on the opposite side. Both
//   sides expand into the neutral middle before clashing.
// - Enemy troops rise only modestly along the enemy column. Later chapters add
//   topology, colors and second starts, not troop spikes.
// - Every multi-enemy layout gets a second player start `q` on the player side,
//   linked to `p` and to a player-facing neutral entry fort so two clear fronts
//   advance into the middle without crossing roads. Twelve explicitly listed late
//   robustness layouts use one enemy instead; this is outcome-calibrated
//   topology, not a claim that difficulty or aiStyle is a calibrated scale.
// - Cadence bands are nonincreasing for chapters 3..6 (higher means a gentler
//   AI) and stay inside the original 4..10 data contract.
//
// Geometry is validated on every candidate. In addition to the campaign's
// 0.18 tower spacing and 0.08 link clearance minimums, this generator targets
// 0.24 linked-tower spacing and 0.12 third-fort clearance. The stronger rules
// keep marches readable in the physical board aspects; they do not relax any
// existing check. Canonical patterns have a simple chain fallback.

import { en } from '../ui/locales/en.js';
import { clarifyLinks } from './clarity.js';

export const EXTRA_FAMILIES = [
  'spiral', 'ring', 'web', 'bridge', 'star', 'zigzag',
  'diamond', 'grid', 'pincer', 'maze', 'crown', 'snake',
];
export const EXTRA_AI_STYLES = ['balanced', 'expansion', 'defense', 'coordination', 'chaos'];
export const DEFAULT_SEED = 54;

// Outcome-calibrated level design, not a runtime AI/difficulty claim. These
// late layouts repeatedly produced slow-profile stalemates in development and
// holdout matrices. Keeping one enemy on this small robustness class preserves
// a legal slow route; all other multi-enemy layouts retain their color and
// strategy variation. This is initial level data, never a simulation mutation.
const SINGLE_ENEMY_IDS = new Set([101, 105, 107, 109, 110, 111, 112, 114, 116, 117, 118, 119]);

const BOUND_LO = 0.06;
const BOUND_HI = 0.94;
const MIN_SPACING = 0.18;
const MIN_LINK_SPACING = 0.24;
const MIN_CLEARANCE = 0.12; // stricter than the campaign minimum of 0.08
const MAX_TOWERS = 10;
const CLARITY = { maxDegree: 3, maxRatio: 1.3, maxDirect: 3 };

// ---------------------------------------------------------------------------
// Seeded PRNG and small deterministic helpers.
// ---------------------------------------------------------------------------
function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round3 = (value) => Math.round(value * 1000) / 1000;

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Returns null for a valid layout, otherwise a human-readable reason.
function validateLayout(nodes, links) {
  if (nodes.length > MAX_TOWERS) return `too many towers (${nodes.length})`;
  const byId = new Map();
  for (const node of nodes) {
    if (byId.has(node.id)) return `duplicate tower id ${node.id}`;
    byId.set(node.id, node);
    if (node.x < BOUND_LO - 1e-9 || node.x > BOUND_HI + 1e-9
      || node.y < BOUND_LO - 1e-9 || node.y > BOUND_HI + 1e-9) {
      return `tower ${node.id} out of bounds`;
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const distance = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (distance < MIN_SPACING - 1e-9) {
        return `towers ${nodes[i].id}/${nodes[j].id} closer than ${MIN_SPACING}`;
      }
    }
  }
  const seen = new Set();
  const adjacency = new Map(nodes.map((node) => [node.id, []]));
  for (const [a, b] of links) {
    if (a === b) return `self link ${a}`;
    if (!byId.has(a) || !byId.has(b)) return `dangling link ${a}-${b}`;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return `duplicate link ${key}`;
    seen.add(key);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
    const distance = Math.hypot(byId.get(a).x - byId.get(b).x, byId.get(a).y - byId.get(b).y);
    if (distance < MIN_LINK_SPACING - 1e-9) return `link ${a}-${b} shorter than ${MIN_LINK_SPACING}`;
  }
  const visited = new Set([nodes[0].id]);
  const stack = [nodes[0].id];
  while (stack.length) {
    const current = stack.pop();
    for (const next of adjacency.get(current)) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  if (visited.size !== nodes.length) return 'graph not connected';
  for (const [a, b] of links) {
    const na = byId.get(a);
    const nb = byId.get(b);
    for (const node of nodes) {
      if (node.id === a || node.id === b) continue;
      if (segDist(node.x, node.y, na.x, na.y, nb.x, nb.y) < MIN_CLEARANCE - 1e-9) {
        return `link ${a}-${b} passes within ${MIN_CLEARANCE} of ${node.id}`;
      }
    }
  }
  return null;
}

// The eight symmetries of the square canvas. They preserve normalized
// distances; physical visibility is additionally measured in both board aspects.
function transformPoint(x, y, transform) {
  let dx = x - 0.5;
  let dy = y - 0.5;
  if (transform >= 4) dx = -dx;
  for (let i = 0; i < (transform % 4); i++) {
    const nx = -dy;
    dy = dx;
    dx = nx;
  }
  return [0.5 + dx, 0.5 + dy];
}

// ---------------------------------------------------------------------------
// Topology patterns in the contested center band (x in [0.36, 0.64]).
// Player forts sit on the left (x = 0.08), enemy forts on the right (x = 0.92),
// and each of the 12 families shapes the middle neutral graph between them.
// Grid points are >= 0.26 apart vertically and 0.28 apart horizontally.
// `entries` are player-facing neutral indices (top-to-bottom); `exits` are
// enemy-facing neutral indices (top-to-bottom).
// ---------------------------------------------------------------------------
const A = [0.36, 0.89];
const B = [0.64, 0.89];
const C = [0.36, 0.63];
const D = [0.64, 0.63];
const E = [0.36, 0.37];
const F = [0.64, 0.37];
const G = [0.36, 0.11];
const H = [0.64, 0.11];

const CENTER_PATTERNS = {
  spiral: { nodes: [E, F, D, C], edges: [[0, 1], [1, 2], [2, 3]], entries: [0, 3], exits: [1, 2] },
  ring: { nodes: [E, F, D, C], edges: [[0, 1], [1, 2], [2, 3], [3, 0]], entries: [0, 3], exits: [1, 2] },
  web: { nodes: [G, C, D, F], edges: [[1, 0], [1, 2], [1, 3], [0, 3]], entries: [0, 1], exits: [3, 2] },
  bridge: {
    nodes: [[0.36, 0.24], [0.64, 0.24], [0.36, 0.76], [0.64, 0.76]],
    edges: [[0, 1], [2, 3], [0, 2], [1, 3]],
    entries: [0, 2],
    exits: [1, 3],
  },
  star: { nodes: [E, G, F, C], edges: [[0, 1], [0, 2], [0, 3]], entries: [1, 3], exits: [2, 3] },
  zigzag: { nodes: [G, F, C, B], edges: [[0, 1], [1, 2], [2, 3]], entries: [0, 2], exits: [1, 3] },
  diamond: {
    nodes: [[0.50, 0.14], [0.64, 0.50], [0.50, 0.86], [0.36, 0.50]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 0]],
    entries: [0, 3],
    singleEntry: [3],
    exits: [1, 2],
    singleExit: [1],
  },
  grid: { nodes: [E, F, C, D], edges: [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3]], entries: [0, 2], exits: [1, 3] },
  pincer: { nodes: [G, H, A, B], edges: [[0, 1], [2, 3], [0, 2], [1, 3]], entries: [0, 2], exits: [1, 3] },
  maze: { nodes: [G, F, D, A], edges: [[0, 1], [1, 2], [2, 3], [3, 0]], entries: [0, 3], exits: [1, 2] },
  crown: {
    nodes: [[0.50, 0.50], G, H, B, A],
    edges: [[1, 2], [2, 3], [3, 4], [4, 1], [0, 1], [0, 2], [0, 3], [0, 4]],
    entries: [1, 4],
    exits: [2, 3],
  },
  snake: { nodes: [G, F, C, B], edges: [[0, 1], [1, 2], [2, 3], [0, 2], [1, 3]], entries: [0, 2], exits: [1, 3] },
};

const FALLBACK_PATTERN = {
  nodes: [G, F, C, B],
  edges: [[0, 1], [1, 2], [2, 3]],
  entries: [0, 2],
  exits: [1, 3],
};

const ENEMY_COORDS = {
  1: [[0.92, 0.50]],
  2: [[0.92, 0.26], [0.92, 0.74]],
  3: [[0.92, 0.16], [0.92, 0.50], [0.92, 0.84]],
};

function makeLayout(enemyCount, secondPlayer, pattern, transform) {
  const nodes = secondPlayer
    ? [{ id: 'p', x: 0.08, y: 0.26, role: 'p' }]
    : [{ id: 'p', x: 0.08, y: 0.50, role: 'p' }];
  const enemies = ENEMY_COORDS[enemyCount].map(([x, y], index) => ({
    id: `e${index + 1}`, x, y, role: 'e',
  }));
  nodes.push(...enemies);
  const center = pattern.nodes.map(([x, y], index) => ({ id: `n${index + 1}`, x, y, role: 'n' }));
  nodes.push(...center);
  if (secondPlayer) nodes.push({ id: 'q', x: 0.08, y: 0.74, role: 'q' });

  const links = [];
  const add = (a, b) => {
    if (a === b) return;
    if (!links.some(([c, d]) => (c === a && d === b) || (c === b && d === a))) links.push([a, b]);
  };

  // Player side connects into player-facing neutral entries (no direct p-e bypass).
  const entries = !secondPlayer && pattern.singleEntry ? pattern.singleEntry : pattern.entries;
  if (secondPlayer) {
    add('p', 'q');
    add('p', center[entries[0]].id);
    add('q', center[entries[entries.length - 1]].id);
  } else {
    for (const idx of entries) add('p', center[idx].id);
  }

  // Neutral center topology pattern.
  for (const [a, b] of pattern.edges) add(center[a].id, center[b].id);

  // Enemy side connects into enemy-facing neutral exits, plus adjacent enemy chain.
  const exits = enemyCount === 1 && pattern.singleExit ? pattern.singleExit : pattern.exits;
  if (enemyCount === 1) {
    for (const idx of exits) add(enemies[0].id, center[idx].id);
  } else if (enemyCount === 2) {
    add(enemies[0].id, center[exits[0]].id);
    add(enemies[1].id, center[exits[exits.length - 1]].id);
    add(enemies[0].id, enemies[1].id);
  } else {
    add(enemies[0].id, center[exits[0]].id);
    add(enemies[2].id, center[exits[exits.length - 1]].id);
    add(enemies[0].id, enemies[1].id);
    add(enemies[1].id, enemies[2].id);
  }

  const transformed = nodes.map((node) => {
    const [x, y] = transformPoint(node.x, node.y, transform);
    return {
      ...node,
      x: round3(clamp(x, BOUND_LO, BOUND_HI)),
      y: round3(clamp(y, BOUND_LO, BOUND_HI)),
    };
  });
  return { nodes: transformed, links };
}

// Pick the first valid square transform for the family pattern, falling back to
// the simple chain only if rounding ever makes a boundary candidate invalid.
function chooseLayout(rng, family, enemyCount, secondPlayer) {
  const baseTransform = Math.floor(rng() * 8);
  const patterns = [CENTER_PATTERNS[family], FALLBACK_PATTERN];
  for (const pattern of patterns) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const transform = (baseTransform + attempt) % 8;
      const layout = makeLayout(enemyCount, secondPlayer, pattern, transform);
      if (validateLayout(layout.nodes, layout.links) === null) return layout;
    }
  }
  throw new Error(`no valid layout for ${family}/${enemyCount}/${secondPlayer}`);
}

// ---------------------------------------------------------------------------
// Metadata decks. Every chapter deals all 12 families; styles are map/data
// modifiers only. They are not represented as runtime AI personalities.
// ---------------------------------------------------------------------------
const STYLE_DECKS = {
  3: [['balanced', 8], ['expansion', 6], ['defense', 4], ['coordination', 1], ['chaos', 1]],
  4: [['balanced', 6], ['expansion', 5], ['defense', 4], ['coordination', 3], ['chaos', 2]],
  5: [['balanced', 4], ['expansion', 4], ['defense', 4], ['coordination', 5], ['chaos', 3]],
  6: [['balanced', 3], ['expansion', 3], ['defense', 4], ['coordination', 5], ['chaos', 5]],
};

function shuffled(rng, cards) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function dealFamilies(rng) {
  return shuffled(rng, EXTRA_FAMILIES).concat(shuffled(rng, EXTRA_FAMILIES).slice(0, 8));
}

function dealStyles(rng, chapter) {
  const cards = [];
  for (const [style, count] of STYLE_DECKS[chapter]) {
    for (let i = 0; i < count; i++) cards.push(style);
  }
  return shuffled(rng, cards);
}

// ---------------------------------------------------------------------------
// Level assembly.
// ---------------------------------------------------------------------------
function makePlan(spec) {
  const tier = spec.chapter - 3;
  let enemyColors = [1, 2, 2, 3][tier];
  if (spec.aiStyle === 'coordination' || spec.aiStyle === 'chaos') {
    enemyColors = Math.max(2, enemyColors);
  }
  if (spec.aiStyle === 'chaos' && tier >= 2) enemyColors = 3;
  // The robustness class is an explicit topology choice, not an aiStyle
  // personality or a hidden troop/owner mutation during play.
  if (SINGLE_ENEMY_IDS.has(spec.id) || spec.singleEnemy) enemyColors = 1;
  return {
    tier,
    enemyColors,
    // The base plan keeps the alternating late-game schedule. A separate,
    // validated route pass below adds a second start to multi-enemy layouts,
    // including early ones; single-enemy early layouts retain one start.
    secondPlayer: tier >= 2 && spec.variant % 2 === 0,
  };
}

// Calibrated budgets per chapter 3..6 (index = chapter - 3) for center-neutral
// topologies: both sides expand into the contested middle before clashing, so
// player starts carry enough troops to claim early neutral forts while keeping
// slow and child-like play styles winnable without abrupt difficulty spikes.
const PLAYER_START = [60, 68, 74, 78];
const SECOND_START = [30, 30, 30, 30];
const ENEMY_BASE = [8, 8, 8, 8];

function troopsFor(plan, node) {
  if (node.role === 'p') return PLAYER_START[plan.tier];
  if (node.role === 'q') return SECOND_START[plan.tier];
  // Neutral tail reserves start stronger than 3 so the adaptive AI cannot snowball
  // them into 99-troop enemy fortresses that stall single-stream (kid/casual/careful)
  // profiles on extended seeds. Expansion maps keep the gentler <=5 contract cap;
  // all other styles use 6 (inside the shared 3..8 neutral budget).
  if (node.role === 'n') return plan.aiStyle === 'expansion' ? 5 : 6;
  const index = Number(node.id.slice(1)) - 1;
  let troops = ENEMY_BASE[plan.tier] + index;
  // The base plan's second start already adds pressure on the player. On
  // chapter-5 defense maps, keep the base backbone instead of stacking another
  // +2 on top. The later route pass adds starts without changing these budgets.
  const stackedSecondStartDefense = plan.tier === 2 && plan.secondPlayer && plan.aiStyle === 'defense';
  if (plan.aiStyle === 'defense' && !stackedSecondStartDefense) troops += 2;
  else if (plan.aiStyle === 'expansion') troops = Math.min(18, Math.max(8, troops - 1));
  return troops;
}

function ownerFor(node) {
  if (node.role === 'p' || node.role === 'q') return 'player';
  if (node.role === 'e') {
    if (node.id === 'e2') return 'enemy2';
    if (node.id === 'e3') return 'enemy3';
    return 'enemy';
  }
  return 'neutral';
}

function cadenceFor(plan) {
  return [10, 10, 9, 8][plan.tier];
}

function buildLevel(rng, spec) {
  const plan = { ...makePlan(spec), aiStyle: spec.aiStyle };
  const hasSecondPlayer = plan.secondPlayer || plan.enemyColors >= 2;
  const layout = chooseLayout(rng, spec.family, plan.enemyColors, hasSecondPlayer);
  const towers = layout.nodes.map((node) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    owner: ownerFor(node),
    troops: troopsFor(plan, node),
  }));
  return {
    id: spec.id,
    // Stable English fallback names keep the existing locale data consistent.
    name: en.levels[spec.id],
    aiCadence: cadenceFor(plan),
    chapter: spec.chapter,
    family: spec.family,
    variant: spec.variant,
    aiStyle: spec.aiStyle,
    towers,
    links: layout.links.map(([a, b]) => [a, b]),
  };
}

// Readability pass (docs/research/level-clarity.md): thin the raw pattern links
// into a planar, low-degree road map with at most three direct first moves.
// Towers never move, so every geometry rule above still holds; only links drop.
function clarify(level) {
  // Keep direct player-to-neutral and enemy-to-neutral links so both sides
  // keep their fronts into the contested middle instead of collapsing to 1 lane.
  const keep = new Set();
  const byId = new Map(level.towers.map((t) => [t.id, t]));
  const keyOf = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  for (const [a, b] of level.links) {
    const ta = byId.get(a);
    const tb = byId.get(b);
    const aNeut = ta.owner === 'neutral';
    const bNeut = tb.owner === 'neutral';
    if (aNeut !== bNeut) keep.add(keyOf(a, b));
  }
  return { ...level, links: clarifyLinks(level.towers, level.links, { ...CLARITY, keep }) };
}

/**
 * Generate ids 41..120 deterministically from seed. No engine, AI, DOM, clock,
 * network or mutable module state is consulted during generation.
 */
export function generateExtraLevels(seed = DEFAULT_SEED) {
  const rng = makeRng(seed);
  const levels = [];
  for (let chapter = 3; chapter <= 6; chapter++) {
    const families = dealFamilies(rng);
    const styles = dealStyles(rng, chapter);
    for (let variant = 1; variant <= 20; variant++) {
      const id = 41 + (chapter - 3) * 20 + (variant - 1);
      levels.push(clarify(buildLevel(rng, {
        id,
        chapter,
        variant,
        family: families[variant - 1],
        aiStyle: styles[variant - 1],
      })));
    }
  }
  return levels;
}

export const EXTRA_LEVELS = generateExtraLevels(DEFAULT_SEED);

/**
 * Build ONE island with the campaign generator (same geometry validator and
 * clarity pass as ids 41..120) from an explicit seed and spec
 * `{ id, chapter 3..6, variant, family, aiStyle, singleEnemy? }`. Used by the
 * daily island (src/levels/daily.js); pure and deterministic.
 */
export function buildExtraLevel(seed, spec) {
  const rng = makeRng(seed);
  return clarify(buildLevel(rng, spec));
}
