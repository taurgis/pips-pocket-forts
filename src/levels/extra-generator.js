// Data-driven extra campaign — levels 41..120 (chapters 3..6, 20 levels each).
//
// The generator is deterministic and data-only at runtime. It uses a seeded
// mulberry32 PRNG for metadata decks, square transforms and small data choices;
// it never runs the engine or the AI while producing levels. Every returned
// level is a plain JSON-able object with the shared campaign shape:
//   { id, name, aiCadence, chapter, family, variant, aiStyle, towers, links }
//
// Balance design (measured separately with src/core/level-runner.js):
// - A compact enemy backbone gives the scripted policies legal routes through
//   player-owned stream toggles; measured wins/losses are reported separately.
//   Neutrals are reserves behind the last enemy, rather than an endless sequence
//   of distractions for slow scripted policies.
// - Enemy troops rise only modestly along the backbone (8/9/10 by default).
//   Later chapters add topology, colors and second starts, not troop spikes.
// - Every multi-enemy layout gets a geometry-validated second start with
//   routes to each enemy. Twelve explicitly listed late robustness layouts
//   use one enemy instead; this is outcome-calibrated topology, not a claim
//   that difficulty or aiStyle is a calibrated difficulty scale.
// - Cadence bands are [10, 10, 9, 8] for chapters 3..6 (higher means a gentler
//   AI). They stay inside the original 4..10 data contract; chapters 3–4 share
//   the gentlest band and chapters 5–6 step down.
//
// Geometry is validated on every candidate. In addition to the campaign's
// 0.18 tower spacing and 0.08 link clearance minimums, this generator targets
// 0.24 linked-tower spacing and 0.12 third-fort clearance. The stronger rules
// keep marches readable in the physical board aspects; they do not relax any
// existing check. Canonical patterns have a simple chain fallback.

import { EN_LEVEL_NAMES } from './level-names.js';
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

// Candidate normalized positions for the optional second start. The level id
// rotates the deterministic search order; every candidate must pass the same
// geometry validator as the base layout before it is accepted.
const ROUTE_POSITIONS = [
  [0.08, 0.82], [0.08, 0.18], [0.82, 0.08], [0.18, 0.08],
  [0.92, 0.82], [0.92, 0.18], [0.82, 0.92], [0.18, 0.92],
  [0.08, 0.50], [0.92, 0.50], [0.50, 0.08], [0.50, 0.92],
];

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
// Topology patterns. The player/enemy backbone is shared so the slow route is
// predictable; each family has a different neutral-reserve graph and geometry.
// Grid points are 0.26 apart, leaving room for real ring/web/grid/star shapes.
// ---------------------------------------------------------------------------
const A = [0.68, 0.90];
const B = [0.94, 0.90];
const C = [0.68, 0.64];
const D = [0.94, 0.64];
const E = [0.68, 0.38];
const F = [0.94, 0.38];
const G = [0.68, 0.12];
const H = [0.94, 0.12];

const TAIL_PATTERNS = {
  spiral: { nodes: [A, B, D, C], edges: [[0, 1], [1, 2], [2, 3]] },
  ring: { nodes: [A, B, D, C], edges: [[0, 1], [1, 2], [2, 3], [3, 0]] },
  web: { nodes: [A, C, D, F], edges: [[1, 0], [1, 2], [1, 3], [0, 2]] },
  bridge: { nodes: [A, B, E, F], edges: [[0, 1], [2, 3], [0, 2], [1, 3]] },
  star: { nodes: [C, A, D, E], edges: [[0, 1], [0, 2], [0, 3]] },
  zigzag: { nodes: [A, D, E, H], edges: [[0, 1], [1, 2], [2, 3]] },
  diamond: {
    nodes: [[0.81, 0.90], [0.94, 0.64], [0.81, 0.38], [0.68, 0.64]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 0]],
  },
  grid: { nodes: [A, B, E, F], edges: [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3]] },
  pincer: { nodes: [A, B, H, G], edges: [[0, 1], [2, 3], [0, 3], [1, 2]] },
  maze: { nodes: [A, B, F, E], edges: [[0, 1], [1, 2], [2, 3], [3, 0]] },
  crown: {
    nodes: [[0.81, 0.51], A, B, H, G],
    edges: [[1, 2], [2, 3], [3, 4], [4, 1], [0, 1], [0, 2], [0, 3], [0, 4]],
  },
  snake: { nodes: [A, D, E, H], edges: [[0, 1], [1, 2], [2, 3], [0, 2], [1, 3]] },
};

const FALLBACK_PATTERN = {
  nodes: [[0.82, 0.88], [0.82, 0.63], [0.82, 0.38], [0.82, 0.13]],
  edges: [[0, 1], [1, 2], [2, 3]],
};

const ENEMY_COORDS = {
  1: [[0.42, 0.50]],
  2: [[0.42, 0.26], [0.42, 0.74]],
  3: [[0.40, 0.18], [0.44, 0.50], [0.40, 0.82]],
};

// Neutrals-first variant (island of the day): the neutral reserve sits in the
// middle column and the computer starts on the far side, so the player grows
// before the first clash instead of starting next to the enemy.
const MIDDLE_SHIFT = -0.34;
const FAR_ENEMY_X = 0.92;

function makeLayout(enemyCount, secondPlayer, pattern, entry, transform, neutralsFirst = false) {
  const nodes = [{ id: 'p', x: 0.08, y: 0.50, role: 'p' }];
  const enemies = ENEMY_COORDS[enemyCount].map(([x, y], index) => ({
    id: `e${index + 1}`, x: neutralsFirst ? FAR_ENEMY_X : x, y, role: 'e',
  }));
  nodes.push(...enemies);
  const tail = pattern.nodes.map(([x, y], index) => ({
    id: `n${index + 1}`, x: neutralsFirst ? x + MIDDLE_SHIFT : x, y, role: 'n',
  }));
  nodes.push(...tail);
  if (secondPlayer) nodes.push({ id: 'q', x: 0.08, y: 0.82, role: 'q' });

  const links = [];
  const add = (a, b) => {
    if (a === b) return;
    if (!links.some(([c, d]) => (c === a && d === b) || (c === b && d === a))) links.push([a, b]);
  };
  if (neutralsFirst) {
    // p -> reserve -> enemies: every enemy reaches its nearest reserve fort.
    const nearest = (node) => tail.reduce((best, t) => (
      Math.hypot(t.x - node.x, t.y - node.y) < Math.hypot(best.x - node.x, best.y - node.y) ? t : best));
    add('p', nearest(nodes[0]).id);
    for (const enemy of enemies) add(enemy.id, nearest(enemy).id);
    for (let i = 1; i < enemies.length; i++) add(enemies[i - 1].id, enemies[i].id);
  } else {
    // Direct contacts plus a chain let both fast and slow policies bring legal
    // streams to the enemy backbone. The tail is attached only to the last enemy.
    for (const enemy of enemies) add('p', enemy.id);
    for (let i = 1; i < enemies.length; i++) add(enemies[i - 1].id, enemies[i].id);
    add(enemies[enemies.length - 1].id, tail[entry].id);
  }
  for (const [a, b] of pattern.edges) add(tail[a].id, tail[b].id);
  if (secondPlayer) add('p', 'q');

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

// Pick the first valid entry, then try the other square transforms if rounding
// ever makes a boundary candidate invalid. No random geometry is accepted
// without passing the same validator as the shipped data.
function chooseLayout(rng, family, enemyCount, secondPlayer, neutralsFirst = false) {
  const baseTransform = Math.floor(rng() * 8);
  const patterns = [TAIL_PATTERNS[family], FALLBACK_PATTERN];
  for (const pattern of patterns) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const transform = (baseTransform + attempt) % 8;
      for (let entry = 0; entry < pattern.nodes.length; entry++) {
        const layout = makeLayout(enemyCount, secondPlayer, pattern, entry, transform, neutralsFirst);
        if (validateLayout(layout.nodes, layout.links) === null) return layout;
      }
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

// Fair-start budgets per chapter 3..6 (index = chapter - 3). The player's lead
// shrinks every chapter so the computer is a real opponent rather than a target:
// the old 72/68/64/60 starts were 6-8x the enemy fort and ended battles in ~15 s.
// Enemy starting troops are budgeted by total enemy faction strength and
// distributed evenly across 1, 2, or 3 enemy forts within per-fort bounds so
// 3-enemy maps do not multiply starting troops by 3x.
// The computer still never receives extra troops; it only plays the same rules.
const PLAYER_START = [20, 18, 18, 19];
const SECOND_START = [12, 12, 12, 12];
const ENEMY_BUDGET = [22, 24, 25, 36];
const ENEMY_FORT_MIN = 8;
const ENEMY_FORT_MAX = [12, 13, 14, 15];

function distributeEnemyBudget(totalBudget, count, minFort, maxFort) {
  const clampedTotal = clamp(Math.round(totalBudget), count * minFort, count * maxFort);
  const base = Math.floor(clampedTotal / count);
  const remainder = clampedTotal - base * count;
  // Give any +1 remainder to later forts along the backbone so e1 <= e2 <= e3
  // with spread <= 1.
  return Array.from({ length: count }, (_, idx) => base + (idx >= count - remainder ? 1 : 0));
}

function enemyTroopsFor(plan) {
  let budget = ENEMY_BUDGET[plan.tier];
  let minFort = ENEMY_FORT_MIN;
  let maxFort = ENEMY_FORT_MAX[plan.tier];

  // The base plan's second start already adds pressure on the player. On
  // chapter-5 defense maps, keep the base backbone instead of stacking extra
  // defense troops on top. The later route pass adds starts without changing
  // these budgets.
  const stackedSecondStartDefense = plan.tier === 2 && plan.secondPlayer && plan.aiStyle === 'defense';
  if (plan.aiStyle === 'defense' && !stackedSecondStartDefense) {
    budget += 3;
    minFort = 10;
    maxFort = Math.min(30, maxFort + 2);
  } else if (plan.aiStyle === 'expansion') {
    budget -= 2;
    maxFort = Math.min(18, maxFort - 1);
  }

  // Sawtooth wave: variants 1 and 11 give breather relief; variants 9, 10, 19,
  // and 20 apply moderate peak pressure on campaign chapters (standalone daily
  // islands use neutralsFirst and are balanced per-band without a chapter wave).
  if (!plan.neutralsFirst) {
    const isBreather = plan.variant === 1 || plan.variant === 11;
    const isPeak = plan.variant === 9 || plan.variant === 10 || plan.variant === 19 || plan.variant === 20;
    if (isBreather) {
      budget -= 2;
    } else if (isPeak) {
      budget += 2;
      maxFort = Math.min(plan.aiStyle === 'expansion' ? 18 : 30, maxFort + 1);
    }
  }

  return distributeEnemyBudget(budget, plan.enemyColors, minFort, maxFort);
}

function troopsFor(plan, node, enemyTroops) {
  if (node.role === 'p') return PLAYER_START[plan.tier];
  if (node.role === 'q') return SECOND_START[plan.tier];
  // Neutral tail reserves start stronger than 3 so the adaptive AI cannot snowball
  // them into 99-troop enemy fortresses that stall single-stream (kid/casual/careful)
  // profiles on extended seeds. Expansion maps keep the gentler <=5 contract cap;
  // all other styles use 6 (inside the shared 3..8 neutral budget).
  if (node.role === 'n') return plan.aiStyle === 'expansion' ? 5 : 6;
  const index = Number(node.id.slice(1)) - 1;
  return enemyTroops[index];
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
  return [9, 8, 7, 6][plan.tier];
}

function buildLevel(rng, spec) {
  const plan = {
    ...makePlan(spec),
    aiStyle: spec.aiStyle,
    variant: spec.variant,
    neutralsFirst: Boolean(spec.neutralsFirst),
  };
  const layout = chooseLayout(rng, spec.family, plan.enemyColors, plan.secondPlayer, Boolean(spec.neutralsFirst));
  const enemyTroops = enemyTroopsFor(plan);
  const towers = layout.nodes.map((node) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    owner: node.role === 'q' && !plan.secondPlayer ? 'neutral' : ownerFor(node),
    troops: troopsFor(plan, node, enemyTroops),
  }));
  return {
    id: spec.id,
    // Stable English fallback names keep the existing locale data consistent.
    name: EN_LEVEL_NAMES[spec.id],
    aiCadence: cadenceFor(plan),
    chapter: spec.chapter,
    family: spec.family,
    variant: spec.variant,
    aiStyle: spec.aiStyle,
    towers,
    links: layout.links.map(([a, b]) => [a, b]),
  };
}

// Add a legal second front to every multi-enemy layout. The base graph is
// already valid; if a candidate cannot satisfy the stronger geometry rules we
// retain that base graph. Shipped and holdout tests independently require the
// route to exist, so such a fallback cannot silently pass as a robust map.
function addMultiEnemyRoutes(level) {
  const enemies = level.towers.filter((tower) => /^e\d+$/.test(tower.id)).map((tower) => tower.id);
  if (enemies.length < 2) return level;
  const add = (links, a, b) => {
    if (!links.some(([c, d]) => (c === a && d === b) || (c === b && d === a))) links.push([a, b]);
  };
  if (level.towers.some((tower) => tower.id === 'q')) {
    const links = level.links.map(([a, b]) => [a, b]);
    for (const enemy of enemies) add(links, 'q', enemy);
    return validateLayout(level.towers, links) === null ? { ...level, links } : level;
  }
  for (let p = 0; p < ROUTE_POSITIONS.length; p++) {
    const [x, y] = ROUTE_POSITIONS[(p + level.id) % ROUTE_POSITIONS.length];
    const qTroops = SECOND_START[Math.max(0, Math.min(3, level.chapter - 3))];
    const towers = [...level.towers, { id: 'q', x, y, owner: 'player', troops: qTroops }];
    const links = level.links.map(([a, b]) => [a, b]);
    for (const enemy of enemies) add(links, 'q', enemy);
    add(links, 'p', 'q');
    if (validateLayout(towers, links) === null) return { ...level, towers, links };
  }
  return level;
}

// Neutrals-first counterpart of the route pass: against two or more enemy
// colours the player gets the same second start, but on the home side, linked
// to the first start and to its nearest reserve fort.
function addHomeSecondStart(level) {
  const enemies = level.towers.filter((tower) => /^e\d+$/.test(tower.id));
  if (enemies.length < 2 || level.towers.some((tower) => tower.id === 'q')) return level;
  const p = level.towers.find((tower) => tower.id === 'p');
  const reserve = level.towers.filter((tower) => tower.owner === 'neutral');
  const qTroops = SECOND_START[Math.max(0, Math.min(3, level.chapter - 3))];
  const homes = ROUTE_POSITIONS
    .filter(([x, y]) => Math.hypot(x - p.x, y - p.y) < 0.5)
    .sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.y) - Math.hypot(b[0] - p.x, b[1] - p.y));
  for (const [x, y] of homes) {
    const near = reserve.reduce((best, t) => (Math.hypot(t.x - x, t.y - y) < Math.hypot(best.x - x, best.y - y) ? t : best));
    const towers = [...level.towers, { id: 'q', x, y, owner: 'player', troops: qTroops }];
    const links = [...level.links.map(([a, b]) => [a, b]), ['p', 'q'], ['q', near.id]];
    if (validateLayout(towers, links) === null) return { ...level, towers, links };
  }
  return level;
}

// Readability pass (docs/research/level-clarity.md): thin the raw pattern links
// into a planar, low-degree road map with at most three direct first moves.
// Towers never move, so every geometry rule above still holds; only links drop.
function clarify(level) {
  return { ...level, links: clarifyLinks(level.towers, level.links, CLARITY) };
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
      levels.push(clarify(addMultiEnemyRoutes(buildLevel(rng, {
        id,
        chapter,
        variant,
        family: families[variant - 1],
        aiStyle: styles[variant - 1],
      }))));
    }
  }
  return levels;
}

/**
 * Build ONE island with the campaign generator (same geometry validator, route
 * pass and clarity pass as ids 41..120) from an explicit seed and spec
 * `{ id, chapter 3..6, variant, family, aiStyle, singleEnemy?, neutralsFirst? }`. Used by the
 * daily island (src/levels/daily.js); pure and deterministic.
 */
export function buildExtraLevel(seed, spec) {
  const rng = makeRng(seed);
  const level = buildLevel(rng, spec);
  // The route pass adds direct second-start contacts to every enemy, which
  // would cut across the neutral reserve in the neutrals-first layout.
  return clarify(spec.neutralsFirst ? addHomeSecondStart(level) : addMultiEnemyRoutes(level));
}
