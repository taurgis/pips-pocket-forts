import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../src/levels/index.js';
import {
  generateDaily, dailyIsland, dayIndexOf, dateKeyOf, recentDays, bandForUnlocked, biomeOfDay,
  DAILY_BIOMES, DAILY_ID_BASE, BAND_MAX, isDailyId, saltFor,
} from '../src/levels/daily.js';
import { DAILY_SALTS } from '../src/levels/daily-salts.js';
import { BIOME_IDS } from '../src/render/biomes/biome-variants.js';
import { simulateLevel, PROFILES } from '../src/core/level-runner.js';
import { createGame } from '../src/core/simulation.js';
import { clarityViolations, levelMetrics } from './helpers/level-graph-metrics.mjs';
import { calendarEntries, dayLabel, badgeSvg, playedKey } from '../src/ui/features/daily-logic.js';
import { MESSAGES } from '../src/ui/features/daily.js';

const START = dayIndexOf(new Date(2026, 0, 1));
// ~60 dates spread over a full year (every 6th day).
const SAMPLE_DAYS = Array.from({ length: 61 }, (_, i) => START + i * 6);
const BANDS = [1, 2, 3, 4, 5, 6];

test('same date gives the identical island; consecutive dates differ', () => {
  for (const band of BANDS) {
    assert.deepEqual(generateDaily(START + 40, band), generateDaily(START + 40, band));
  }
  const a = dailyIsland(new Date(2026, 11, 21, 8, 0), 50);
  const b = dailyIsland(new Date(2026, 11, 21, 23, 59), 50);
  assert.deepEqual(a, b);
  // Map + theme together identify "the island"; layouts alone repeat sometimes (8 mirror/rotations).
  const sigs = new Set(SAMPLE_DAYS.map((day) => {
    const level = generateDaily(day, 3);
    return JSON.stringify([level.towers, level.links, level.biome]);
  }));
  assert.ok(sigs.size >= 59, `only ${sigs.size} distinct islands in 61 days`);
  const families = new Set(SAMPLE_DAYS.map((day) => generateDaily(day, 3).family));
  assert.ok(families.size >= 8);
});

test('biome, family and layout seed are the same for every player on a date', () => {
  for (const day of SAMPLE_DAYS.slice(0, 12)) {
    const biomes = new Set(BANDS.map((band) => generateDaily(day, band).biome));
    assert.equal(biomes.size, 1);
    assert.equal([...biomes][0], biomeOfDay(day));
    // Bands 3 and 4..6 may change the generator tier but never the date's family.
    assert.equal(new Set(BANDS.map((band) => generateDaily(day, band, 0).family)).size, 1);
  }
});

test('biome list matches the renderer and every biome shows up in a year', () => {
  assert.deepEqual([...DAILY_BIOMES], [...BIOME_IDS]);
  const seen = new Set(Array.from({ length: 365 }, (_, i) => biomeOfDay(START + i)));
  assert.equal(seen.size, BIOME_IDS.length);
});

test('local date handling: day index follows the calendar date, not the time of day', () => {
  assert.equal(dayIndexOf(new Date(2026, 2, 29, 0, 5)), dayIndexOf(new Date(2026, 2, 29, 23, 55))); // DST day in EU
  assert.equal(dayIndexOf(new Date(2026, 2, 30, 0, 5)) - dayIndexOf(new Date(2026, 2, 29, 23, 55)), 1);
  assert.equal(dateKeyOf(dayIndexOf(new Date(2026, 11, 21))), '2026-12-21');
  const days = recentDays(new Date(2026, 11, 21));
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((d) => days[0] - d), [0, 1, 2, 3, 4, 5, 6]);
});

test('progress bands follow the highest unlocked chapter and are capped', () => {
  assert.equal(bandForUnlocked(1), 1);
  assert.equal(bandForUnlocked(20), 1);
  assert.equal(bandForUnlocked(21), 2);
  assert.equal(bandForUnlocked(120), 6);
  assert.equal(bandForUnlocked(200), BAND_MAX);
  assert.equal(bandForUnlocked(undefined), 1);
  const easy = generateDaily(START + 3, 1);
  const hard = generateDaily(START + 3, 6);
  const sum = (level, pick) => level.towers.filter(pick).reduce((s, t) => s + t.troops, 0);
  assert.ok(sum(easy, (t) => t.owner === 'player') > sum(hard, (t) => t.owner === 'player') || easy.aiCadence > hard.aiCadence);
  assert.ok(easy.aiCadence >= hard.aiCadence);
});

test('islands obey the clarity rules and the generator geometry (61 dates x 6 bands)', () => {
  const failures = [];
  for (const day of SAMPLE_DAYS) {
    for (const band of BANDS) {
      const level = generateDaily(day, band);
      const metrics = levelMetrics(level);
      for (const v of clarityViolations(level)) failures.push(`${level.daily.date}/b${band}: ${v}`);
      if (metrics.crossings.length) failures.push(`${level.daily.date}/b${band}: crossing roads`);
      if (metrics.maxDegree > 3) failures.push(`${level.daily.date}/b${band}: degree ${metrics.maxDegree}`);
      if (!metrics.connected) failures.push(`${level.daily.date}/b${band}: not connected`);
      if (level.towers.length > 10) failures.push(`${level.daily.date}/b${band}: ${level.towers.length} forts`);
      if (!level.towers.some((t) => t.owner === 'player')) failures.push('no player fort');
      for (const t of level.towers) {
        if (!(t.troops >= 1 && t.troops <= 99)) failures.push(`troops ${t.troops}`);
      }
      createGame(level); // engine accepts it
    }
  }
  assert.equal(failures.length, 0, failures.slice(0, 10).join('\n'));
});

test('always winnable: >=2 bot profiles win every sampled island (61 dates x 6 bands)', () => {
  const losers = [];
  const totals = Object.fromEntries(PROFILES.map((p) => [p, 0]));
  for (const day of SAMPLE_DAYS) {
    for (const band of BANDS) {
      const level = generateDaily(day, band);
      const winners = PROFILES.filter((profile) => simulateLevel(level, { profile, seed: level.id * 1009 }).won);
      for (const w of winners) totals[w]++;
      if (winners.length < 2) losers.push(`${level.daily.date}/b${band}: ${winners.join(',') || 'nobody'}`);
    }
  }
  assert.equal(losers.length, 0, `${losers.join('\n')}\nwins per profile: ${JSON.stringify(totals)}`);
});

test('baked salts: re-rolled islands are winnable and generation stays deterministic', () => {
  const keys = Object.keys(DAILY_SALTS).slice(0, 40);
  assert.ok(keys.length > 0);
  for (const key of keys) {
    const [day, band] = key.split(':').map(Number);
    assert.equal(saltFor(day, band), DAILY_SALTS[key]);
    const level = generateDaily(day, band);
    assert.equal(level.daily.salt, DAILY_SALTS[key]);
    const winners = PROFILES.filter((profile) => simulateLevel(level, { profile, seed: level.id * 1009 }).won);
    assert.ok(winners.length >= 3, `${key} winners ${winners}`);
    assert.deepEqual(level, generateDaily(day, band));
  }
});

test('generation is fast', { skip: Boolean(process.env.CI) }, () => {
  generateDaily(START, 3); // warm up
  let worst = 0;
  for (const day of SAMPLE_DAYS) {
    for (const band of BANDS) {
      const t0 = performance.now();
      generateDaily(day, band);
      worst = Math.max(worst, performance.now() - t0);
    }
  }
  assert.ok(worst < 50, `slowest generation ${worst.toFixed(1)} ms`);
});

test('daily islands never touch the campaign: separate id space, LEVELS untouched', async () => {
  const before = JSON.stringify(LEVELS);
  for (const day of SAMPLE_DAYS.slice(0, 20)) {
    const level = generateDaily(day, 4);
    assert.ok(isDailyId(level.id) && level.id >= DAILY_ID_BASE);
    assert.ok(!LEVELS.some((l) => l.id === level.id));
    simulateLevel(level, { profile: 'kid', seed: 1 });
  }
  assert.equal(JSON.stringify(LEVELS), before);
  assert.equal(LEVELS.length, 200);
  // main.js: free play must skip beaten / unlocked / stars / skill model writes.
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /shouldUpdatePlayerModel\(\{[^}]*\bdaily\b/);
  const { shouldUpdatePlayerModel } = await import('../src/core/player-model.js');
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', daily: true, won: false }), false, 'daily never moves the skill model');
  assert.match(main, /if \(!daily\) \{\s*if \(!store\.beaten\.includes/);
  assert.match(main, /earnedStars = daily \? 0/);
  assert.match(main, /hasNext: !daily &&/);
});

test('calendar: today + 6 days, no streak or missed state, session-only played marks', () => {
  const now = new Date(2026, 11, 21);
  const played = new Set([playedKey(dayIndexOf(now), 3)]);
  const entries = calendarEntries(now, 45, played); // unlocked 45 = chapter 3 = band 3
  assert.equal(entries.length, 7);
  assert.equal(entries[0].today, true);
  assert.equal(entries[0].played, true);
  assert.equal(entries.filter((e) => e.played).length, 1);
  assert.deepEqual(Object.keys(entries[0]).sort(), ['biome', 'dayIndex', 'offset', 'played', 'today']);
  assert.equal(calendarEntries(now, 45, new Set())[0].played, false);
  // Played marks belong to a band: a different progress band starts unmarked.
  assert.equal(calendarEntries(now, 150, played)[0].played, false);
});

test('labels and badge art are safe and localised', () => {
  const day = dayIndexOf(new Date(2026, 11, 21));
  assert.match(dayLabel(day, 'en'), /21/);
  assert.ok(dayLabel(day, 'nl').length > 3);
  assert.equal(dayLabel(day, 'xx-invalid-locale-zzzzzzzzzzzzzzz'), '2026-12-21');
  for (const id of BIOME_IDS) {
    const svg = badgeSvg(id);
    assert.match(svg, /^<svg /);
    assert.ok(!/undefined|NaN/.test(svg));
    assert.notEqual(badgeSvg(id, { stamp: true }), svg);
  }
});

test('feature messages cover all four languages with identical keys', () => {
  const keys = (o) => Object.keys(o).sort().join(',');
  for (const code of ['nl', 'fr', 'de']) assert.equal(keys(MESSAGES[code]), keys(MESSAGES.en), code);
  for (const code of Object.keys(MESSAGES)) {
    for (const [k, v] of Object.entries(MESSAGES[code])) assert.ok(v.length > 0, `${code}.${k}`);
  }
});

test('daily sheet layout: today spans li grid item, tracks shrink, and compact phones collapse at 400px', () => {
  const js = readFileSync(new URL('../src/ui/features/daily.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/ui/features/daily.css', import.meta.url), 'utf8');

  // openSheet marks the <li> grid item with is-today while preserving is-today on the inner button.
  assert.match(js, /<li class="pd-item\$\{entry\.today \? ' is-today' : ''\}"><button type="button" class="pd-day\$\{entry\.today \? ' is-today' : ''\}"/);

  // Grid tracks allow shrinking and list items / buttons can shrink below intrinsic content width.
  assert.match(css, /\.pd-list\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.pd-list\s*>\s*li\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.pd-day\s*\{[^}]*min-width:\s*0/);

  // Today's full-row span is applied to the <li> grid item, not the inner .pd-day button.
  assert.match(css, /\.pd-list\s*>\s*li\.is-today\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.doesNotMatch(css, /\.pd-day\.is-today\s*\{[^}]*grid-column:/);

  // Localized labels wrap inside their card without expanding grid tracks.
  assert.match(css, /\.pd-day-copy strong\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.pd-day-copy small\s*\{[^}]*overflow-wrap:\s*anywhere/);

  // Compact phones (<= 400px, including 360px) collapse to a single column and reset the span.
  assert.match(
    css,
    /@media\s*\(max-width:\s*400px\)\s*\{[^}]*\.pd-list\s*\{[^}]*grid-template-columns:\s*1fr[^}]*\}[^}]*\.pd-list\s*>\s*li\.is-today\s*\{[^}]*grid-column:\s*auto/
  );
});

test('island of the day never starts you next to the computer: neutral forts come first', () => {
  for (const day of SAMPLE_DAYS) {
    for (let band = 1; band <= BAND_MAX; band++) {
      const level = generateDaily(day, band);
      const owner = Object.fromEntries(level.towers.map((t) => [t.id, t.owner]));
      const adj = new Map(level.towers.map((t) => [t.id, []]));
      for (const [a, b] of level.links) { adj.get(a).push(b); adj.get(b).push(a); }
      for (const start of level.towers.filter((t) => t.owner === 'player')) {
        assert.ok(adj.get(start.id).every((id) => owner[id] === 'neutral' || owner[id] === 'player'),
          `day ${day} band ${band}: ${start.id} has a road straight to an enemy`);
        const dist = new Map([[start.id, 0]]);
        const queue = [start.id];
        while (queue.length) {
          const id = queue.shift();
          for (const next of adj.get(id)) if (!dist.has(next)) { dist.set(next, dist.get(id) + 1); queue.push(next); }
        }
        const enemyHops = [...dist].filter(([id]) => String(owner[id]).startsWith('enemy')).map(([, d]) => d);
        assert.ok(Math.min(...enemyHops) >= 2, `day ${day} band ${band}: enemy too close to ${start.id}`);
      }
    }
  }
});
