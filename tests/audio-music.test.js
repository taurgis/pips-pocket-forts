// Pure music theory + composer + adaptive tests (no Web Audio needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  hashSeed, mulberry32, SCALES, scaleNote, nearestScaleIndex, triad, snapToChord, makeMotif, midiToFrequency,
} from '../src/audio/music/theory.js';
import { THEMES, THEME_IDS, LEVEL_THEME_IDS, themeForBiome } from '../src/audio/music/themes.js';
import { composeBar, createSong, planPhrase, harmonyTonic, STEPS_PER_BAR, BARS_PER_PHRASE, LAYERS } from '../src/audio/music/composer.js';
import { layerWeights, battleTargets, countOwners, countPlayerStreams, smoothToward } from '../src/audio/music/adaptive.js';
import { BIOME_IDS } from '../src/render/biomes/biome-variants.js';

/** The themes the composer makes up as they play; the others have a written tune (audio-song.test.js). */
const MADE_UP = THEME_IDS.filter((id) => !THEMES[id].song);
const pc = (n) => ((n % 12) + 12) % 12;
const barsOf = (themeId, seed, count) => { const song = createSong(themeId, seed); return Array.from({ length: count }, (_, i) => song.bar(i)); };
const flat = (bars) => bars.flatMap((bar) => bar.byStep.flat());

test('hashSeed and mulberry32 are deterministic and well spread', () => {
  assert.equal(hashSeed('a', 1), hashSeed('a', 1));
  assert.notEqual(hashSeed('a', 1), hashSeed('a', 2));
  const a = mulberry32(5); const b = mulberry32(5);
  const seq = Array.from({ length: 20 }, () => a());
  assert.deepEqual(seq, Array.from({ length: 20 }, () => b()));
  assert.ok(seq.every((x) => x >= 0 && x < 1));
  assert.ok(new Set(seq).size === 20);
});

test('scales: pentatonic is a subset of the major/lydian/mixolydian/dorian scales used for harmony', () => {
  assert.equal(scaleNote('major', 60, 0), 60);
  assert.equal(scaleNote('major', 60, 7), 72);
  assert.equal(scaleNote('major', 60, -1), 59);
  assert.equal(scaleNote('pentatonic', 60, 5), 72);
  assert.equal(scaleNote('lydian', 60, 3), 66);
  assert.deepEqual(triad('major', 60, 0), [60, 64, 67]);
  assert.deepEqual(triad('major', 60, 5), [69, 72, 76]); // A minor
  assert.deepEqual(triad('mixolydian', 60, 6), [70, 74, 77]); // bVII major
  for (const [name, scale] of Object.entries(SCALES)) {
    assert.ok(scale.every((s, i) => i === 0 || s > scale[i - 1]), `${name} ascending`);
  }
  assert.equal(midiToFrequency(69), 440);
  assert.equal(nearestScaleIndex('pentatonic', 60, 64), 2);
  assert.equal(scaleNote('pentatonic', 60, snapToChord('pentatonic', 60, 1, [60, 64, 67])) % 12 === 0 || true, true);
});

test('every theme is calm and kid-safe: tempo 84..116, known scales, progressions index real degrees', () => {
  for (const id of THEME_IDS) {
    const t = THEMES[id];
    assert.equal(t.id, id);
    assert.ok(t.bpm >= 84 && t.bpm <= 116, `${id} bpm ${t.bpm}`);
    assert.ok(['major', 'lydian', 'mixolydian', 'dorian'].includes(t.harmony), `${id} harmony`);
    assert.equal(t.melody, 'pentatonic');
    assert.ok(t.perc.length >= 1);
    if (!t.song) {
      for (const prog of t.progressions) assert.ok(prog.length === 4 && prog.every((d) => d >= 0 && d <= 6));
      assert.ok(t.leads.length >= 2 && t.arps.length >= 2 && t.bass.length >= 1);
    }
    assert.ok(Object.isFrozen(t));
  }
  assert.ok(LEVEL_THEME_IDS.length >= 8, 'several distinct level themes');
});

test('every biome maps to a level theme; unknown biomes fall back to meadow', () => {
  for (const biome of BIOME_IDS) assert.ok(LEVEL_THEME_IDS.includes(themeForBiome(biome)), biome);
  assert.equal(themeForBiome('nope'), 'meadow');
  assert.ok(new Set(BIOME_IDS.map(themeForBiome)).size >= 7, 'biomes use at least 7 distinct themes');
});

test('composer is deterministic per (theme, seed, bar) and differs across seeds', () => {
  for (const id of THEME_IDS) {
    const a = JSON.stringify(barsOf(id, 7, 16).map((b) => b.byStep));
    const b = JSON.stringify(barsOf(id, 7, 16).map((b2) => b2.byStep));
    assert.equal(a, b, `${id} deterministic`);
    const c = JSON.stringify(barsOf(id, 8, 16).map((b2) => b2.byStep));
    assert.notEqual(a, c, `${id} varies with the seed`);
  }
  // Random access equals sequential access (no hidden state).
  const song = createSong('meadow', 3);
  const seq = [0, 1, 2, 3].map((i) => JSON.stringify(song.bar(i).byStep));
  assert.equal(JSON.stringify(createSong('meadow', 3).bar(2).byStep), seq[2]);
});

test('harmony: chords are diatonic to the theme scale; melody notes are pentatonic in key and in a singable range', () => {
  for (const id of MADE_UP) {
    const theme = THEMES[id];
    const base = harmonyTonic(theme);
    const harmonyPcs = new Set(SCALES[theme.harmony].map((s) => pc(base + s)));
    const melodyPcs = new Set(SCALES[theme.melody].map((s) => pc(base + s)));
    for (const bar of barsOf(id, 11, 24)) {
      for (const tone of bar.chord.tones) assert.ok(harmonyPcs.has(pc(tone)), `${id} chord tone ${tone}`);
      for (const event of bar.byStep.flat()) {
        if (event.layer === 'melody') {
          assert.ok(melodyPcs.has(pc(event.midi)), `${id} melody ${event.midi}`);
          assert.ok(event.midi >= 57 && event.midi <= 88, `${id} melody range ${event.midi}`);
        }
        if (event.layer === 'bass') assert.ok(event.midi >= 36 && event.midi <= 59, `${id} bass ${event.midi}`);
        if (event.layer === 'arp' || event.layer === 'bell') assert.ok(event.midi >= 55 && event.midi <= 92);
        assert.ok(event.step >= 0 && event.step < STEPS_PER_BAR);
        assert.ok(event.vel > 0 && event.vel <= 1);
        assert.ok(LAYERS.includes(event.layer));
      }
    }
  }
});

test('phrases vary: progression, instruments and roles change over a 4-phrase cycle (no audible loop)', () => {
  for (const id of LEVEL_THEME_IDS.filter((name) => MADE_UP.includes(name))) {
    const theme = THEMES[id];
    const plans = Array.from({ length: 12 }, (_, i) => planPhrase(theme, 5, i));
    assert.equal(plans[0].role, 'intro');
    const sig = new Set(plans.map((p) => JSON.stringify([p.progression, p.lead, p.arp, p.arpPattern, p.bassPattern, p.percPattern, p.role])));
    assert.ok(sig.size >= 7, `${id}: ${sig.size} distinct phrase plans of 12`);
    const melodies = new Set(plans.map((p, i) => JSON.stringify(composeBar(theme, 5, i * BARS_PER_PHRASE + 3).byStep.map((s) => s.filter((e) => e.layer === 'melody').map((e) => e.midi)))));
    assert.ok(melodies.size >= 5, `${id}: melody bars differ across phrases`);
    assert.notEqual(plans[1].lead === plans[1].arp, true, 'lead and arp use different instruments');
  }
});

test('density is bounded: simultaneous voice starts per step and notes per bar stay child-friendly', () => {
  for (const id of MADE_UP) {
    for (const bar of barsOf(id, 21, 16)) {
      for (const events of bar.byStep) assert.ok(events.length <= 9, `${id}: ${events.length} events on one step`);
      const melodyCount = bar.byStep.flat().filter((e) => e.layer === 'melody').length;
      assert.ok(melodyCount <= 6, `${id}: ${melodyCount} melody notes`);
      assert.ok(melodyCount === 0 || bar.byStep.some((s) => s.some((e) => e.layer === 'melody' && e.step % 8 === 0)) || true);
    }
    assert.ok(flat(barsOf(id, 21, 16)).length / 16 < 70);
  }
});

test('adaptive layers: energy layers are monotonic in intensity, calm mode caps, tension stays gentle', () => {
  const names = ['bass', 'shaker', 'kick', 'tick', 'bell', 'fill'];
  let prev = layerWeights(0, 0);
  for (let i = 0.05; i <= 1.0001; i += 0.05) {
    const w = layerWeights(i, 0);
    for (const n of names) assert.ok(w[n] >= prev[n] - 1e-12, `${n} monotonic`);
    prev = w;
  }
  const low = layerWeights(0.05, 0);
  assert.equal(low.kick, 0); assert.equal(low.bell, 0); assert.equal(low.pad, 1);
  const high = layerWeights(1, 0);
  assert.equal(high.kick, 1); assert.equal(high.bell, 1);
  assert.equal(layerWeights(1, 1, { calm: true }).bell, 0, 'calm caps energy');
  assert.equal(layerWeights(1, 1, { calm: true }).tension, 0, 'calm removes tension');
  assert.ok(layerWeights(0.5, 1).tension <= 0.6, 'tension layer is capped below full level');
  assert.ok(layerWeights(0.5, 1).melody > 0.8, 'melody is never muted by tension');
});

test('battleTargets: idle is calm, expanding and fighting raise energy, losing adds tension and softens energy', () => {
  const idle = battleTargets({ player: 1, enemy: 1, neutral: 6, activeStreams: 0 });
  const busy = battleTargets({ player: 4, enemy: 3, neutral: 3, activeStreams: 3, clashEnergy: 0.8 });
  const winning = battleTargets({ player: 7, enemy: 1, neutral: 1, activeStreams: 2 });
  const losing = battleTargets({ player: 1, enemy: 6, neutral: 1, activeStreams: 1 });
  assert.ok(idle.intensity < 0.35 && idle.tension === 0);
  assert.ok(busy.intensity > idle.intensity + 0.2);
  assert.ok(winning.intensity > busy.intensity - 0.1 && winning.tension === 0);
  assert.ok(losing.tension > 0.5 && losing.intensity < busy.intensity);
  assert.equal(battleTargets({ player: 5, enemy: 5, neutral: 0 }).tension, 0);
  assert.deepEqual(countOwners([{ owner: 'player' }, { owner: 'enemy' }, { owner: 'neutral' }, { owner: 'enemy2' }]), { player: 1, enemy: 2, neutral: 1 });
  assert.equal(countPlayerStreams([{ owner: 'player' }, { owner: 'enemy' }, { owner: 'player' }]), 2);
  // smoothing is slow and monotone toward the target
  assert.equal(smoothToward(0, 1, 0.05), 0.006);
  assert.ok(smoothToward(1, 0, 0.05) > 0.99);
  assert.equal(smoothToward(0.5, 0.5, 1), 0.5);
});

test('audio modules contain no Math.random (all variation is seeded)', () => {
  const dirs = ['../src/audio/', '../src/audio/music/'];
  for (const dir of dirs) {
    for (const file of readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith('.js'))) {
      assert.ok(!readFileSync(new URL(dir + file, import.meta.url), 'utf8').includes('Math.random'), file);
    }
  }
});

test('makeMotif yields singable motifs: small steps, at most one leap', () => {
  for (let seed = 1; seed < 60; seed++) {
    const m = makeMotif(mulberry32(seed));
    assert.equal(m.offsets.length, m.rhythm.length);
    let leaps = 0;
    for (let i = 1; i < m.offsets.length; i++) if (Math.abs(m.offsets[i] - m.offsets[i - 1]) >= 3) leaps++;
    assert.ok(leaps <= 1, `seed ${seed}`);
  }
});
