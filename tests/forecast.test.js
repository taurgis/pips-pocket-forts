import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, toggleStream, towerById } from '../src/core/simulation.js';
import {
  forecastStream, VERDICT_NO, VERDICT_ALMOST, VERDICT_YES, YES_SECONDS, ALMOST_SECONDS, ALMOST_LEFT,
} from '../src/core/forecast.js';

// Oracle: run the REAL simulation with the stream open and compare the outcome
// with the prediction made from the initial state.

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, a, b) => a + Math.floor(r() * (b - a + 1));

function fixture(r) {
  const kinds = ['road', 'bridge', 'tunnel'];
  const targetOwner = ['neutral', 'neutral', 'enemy', 'enemy2'][pick(r, 0, 3)];
  const towers = [
    { id: 'p', x: 0.1, y: 0.5, owner: 'player', troops: pick(r, 3, 45) },
    { id: 'p2', x: 0.1, y: 0.9, owner: 'player', troops: pick(r, 1, 20) },
    { id: 't', x: 0.5, y: 0.5, owner: targetOwner, troops: pick(r, 1, 40) },
    { id: 'e', x: 0.9, y: 0.5, owner: 'enemy', troops: pick(r, 2, 30) },
  ];
  const links = [['p', 't'], ['p2', 't'], ['t', 'e']];
  const linkKinds = { 'p|t': kinds[pick(r, 0, 2)] };
  const level = { id: 990, name: 'Oracle', aiCadence: 8, chapter: r() < 0.5 ? 1 : 0, towers, links, linkKinds };
  const game = createGame(level);
  // Let the board age a little so growth fractions, tiers and groups vary.
  const warm = pick(r, 0, 20) * 0.5;
  if (r() < 0.5) toggleStream(game, 'p2', 't', 'player'); // troops already marching in
  if (towerById(game, 't').owner !== 'neutral' && r() < 0.5) toggleStream(game, 't', 'e', towerById(game, 't').owner);
  for (let i = 0; i < warm * 60; i++) step(game, 1 / 60);
  return game;
}

function classifyReal(game, to) {
  let captured = -1;
  for (let i = 0; i < ALMOST_SECONDS * 60 && game.phase === 'playing'; i++) {
    step(game, 1 / 60);
    if (towerById(game, to).owner === 'player') { captured = game.time; break; }
  }
  return { captured, left: towerById(game, to).troops, owner: towerById(game, to).owner };
}

function runSample(seedBase, count) {
  const out = { verdict: 0, time: 0, need: 0 };
  let timeMiss = 0; let agree = 0; let clearTotal = 0; let clearAgree = 0; let total = 0;
  const confusion = {};
  for (let n = 0; n < count; n++) {
    const r = rng(seedBase + n);
    const game = fixture(r);
    const from = towerById(game, 'p');
    const target = towerById(game, 't');
    if (game.phase !== 'playing' || from.owner !== 'player' || target.owner === 'player') continue;
    const t0 = game.time;
    if (!forecastStream(game, 'p', 't', out)) continue;
    const predicted = out.verdict; const predictedTime = out.time;
    const frozen = JSON.stringify(game.towers.map((t) => t.troops));
    forecastStream(game, 'p', 't', out);
    assert.equal(JSON.stringify(game.towers.map((t) => t.troops)), frozen, 'forecast must not mutate the game');
    if (!game.streams.some((s) => s.from === 'p' && s.to === 't')) toggleStream(game, 'p', 't', 'player');
    const real = classifyReal(game, 't');
    let actual;
    if (real.captured >= 0) actual = (real.captured - t0) <= YES_SECONDS ? VERDICT_YES : VERDICT_ALMOST;
    else actual = real.left <= ALMOST_LEFT ? VERDICT_ALMOST : VERDICT_NO;
    total++;
    if (predicted === actual) agree++;
    confusion[`${predicted}->${actual}`] = (confusion[`${predicted}->${actual}`] || 0) + 1;
    // Clear-cut: real capture time well away from the thresholds.
    const t = real.captured >= 0 ? real.captured - t0 : null;
    const nearEdge = t !== null && (Math.abs(t - YES_SECONDS) < 2 || Math.abs(t - ALMOST_SECONDS) < 2);
    const nearLeft = t === null && Math.abs(real.left - ALMOST_LEFT) <= 1;
    if (!nearEdge && !nearLeft) { clearTotal++; if (predicted === actual) clearAgree++; }
    if (predicted === VERDICT_YES && actual === VERDICT_YES) if (Math.abs(predictedTime - (real.captured - t0)) >= 1.5) timeMiss++;
  }
  return { total, agree, clearTotal, clearAgree, confusion, timeMiss };
}

test('forecast matches the real simulation (≥ 90% on randomized fixtures, incl. clear-cut subset)', () => {
  const a = runSample(1, 600);
  const b = runSample(100000, 600);
  const total = a.total + b.total;
  const agree = a.agree + b.agree;
  const clearTotal = a.clearTotal + b.clearTotal;
  const clearAgree = a.clearAgree + b.clearAgree;
  console.log(`forecast oracle (timeMiss ${a.timeMiss}+${b.timeMiss}): all ${agree}/${total} = ${(100 * agree / total).toFixed(1)}%, clear-cut ${clearAgree}/${clearTotal} = ${(100 * clearAgree / clearTotal).toFixed(1)}%`, JSON.stringify(a.confusion), JSON.stringify(b.confusion));
  assert.ok(total > 800);
  assert.ok(agree / total >= 0.9, `overall agreement ${agree}/${total}`);
  assert.ok(clearAgree / clearTotal >= 0.95, `clear-cut agreement ${clearAgree}/${clearTotal}`);
});

test('forecast hand cases', () => {
  const out = { verdict: 0, time: 0, need: 0 };
  const mk = (pT, tOwner, tT) => createGame({ id: 991, name: 'h', aiCadence: 8, towers: [
    { id: 'p', x: 0, y: 0, owner: 'player', troops: pT },
    { id: 't', x: 1, y: 0, owner: tOwner, troops: tT },
    { id: 'e', x: 1, y: 1, owner: 'enemy', troops: 5 },
  ], links: [['p', 't']] });
  assert.equal(forecastStream(mk(30, 'neutral', 3), 'p', 't', out), true);
  assert.equal(out.verdict, VERDICT_YES);
  forecastStream(mk(3, 'enemy2', 60), 'p', 't', out);
  assert.equal(out.verdict, VERDICT_NO);
  assert.ok(out.need > ALMOST_LEFT);
  assert.equal(forecastStream(mk(5, 'player', 3), 'p', 't', out), false);
  assert.equal(forecastStream(mk(5, 'neutral', 3), 'e', 't', out), false);
});

test('forecast chips expose defender counts in aria-label and avoid redundant DOM writes', async () => {
  const prevDocument = globalThis.document;
  const makeEl = (tag) => {
    const attrs = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      hidden: false,
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      innerHTML: '',
      ariaLabelWrites: 0,
      append(...nodes) { this.children.push(...nodes); },
      appendChild(node) { this.children.push(node); return node; },
      setAttribute(name, value) {
        if (name === 'aria-label') this.ariaLabelWrites++;
        attrs.set(name, String(value));
      },
      getAttribute(name) { return attrs.get(name) ?? null; },
      remove() { this.removed = true; },
    };
    return el;
  };
  globalThis.document = {
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    createElement: (tag) => makeEl(tag),
  };
  try {
    const { setLocale, t } = await import('../src/ui/i18n.js');
    const { createFeature } = await import('../src/ui/features/forecast.js');
    setLocale('en');

    const game = createGame({
      id: 992,
      name: 'ForecastA11y',
      aiCadence: 8,
      towers: [
        { id: 'p', x: 0, y: 0, owner: 'player', troops: 5 },
        { id: 'strong', x: 1, y: 0, owner: 'enemy', troops: 60 },
        { id: 'weak', x: 0, y: 1, owner: 'neutral', troops: 1 },
      ],
      links: [['p', 'strong'], ['p', 'weak']],
    });
    const layer = makeEl('div');
    const feature = createFeature({
      layer,
      getGame: () => game,
      t,
      fortScreen: () => ({ visible: true, x: 100, y: 100 }),
    });

    feature.onEvent('select', { towerId: 'p' });
    const chips = layer.children[0].children;
    assert.equal(chips.length, 2);

    const strongChip = chips.find((chip) => chip.dataset.state === 'no');
    const weakChip = chips.find((chip) => chip.dataset.state === 'yes');
    assert.ok(strongChip, 'strong enemy chip rendered');
    assert.ok(weakChip, 'weak neutral chip rendered');
    assert.equal(strongChip.getAttribute('role'), 'img');
    assert.equal(weakChip.getAttribute('role'), 'img');

    const strongNeed = Number(strongChip.children[1].textContent);
    assert.ok(strongNeed > 0, 'strong enemy chip shows remaining defenders');
    assert.equal(
      strongChip.getAttribute('aria-label'),
      `${t('features.forecast.no')}, ${t('features.forecast.need', { n: strongNeed })}`,
    );
    assert.equal(weakChip.children[1].textContent, '');
    assert.equal(weakChip.getAttribute('aria-label'), t('features.forecast.yes'));

    // Unchanged state and defender count should not rewrite aria-label.
    const writesBefore = strongChip.ariaLabelWrites;
    feature.update(0.25);
    assert.equal(strongChip.ariaLabelWrites, writesBefore);

    // Changing defender count while verdict remains 'no' must refresh aria-label.
    towerById(game, 'strong').troops = 40;
    feature.update(0.25);
    const updatedNeed = Number(strongChip.children[1].textContent);
    assert.notEqual(updatedNeed, strongNeed);
    assert.equal(strongChip.ariaLabelWrites, writesBefore + 1);
    assert.equal(
      strongChip.getAttribute('aria-label'),
      `${t('features.forecast.no')}, ${t('features.forecast.need', { n: updatedNeed })}`,
    );

    feature.dispose();
  } finally {
    globalThis.document = prevDocument;
  }
});
