// The built instruments: the same everywhere, small enough, and built a little at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENTS, noteJob, renderNote } from 'pips-engine/audio/music/instruments.js';
import { createBank, notesFor, INSTRUMENT_OF, isHard } from '../src/audio/music/bank.js';
import { THEMES, THEME_IDS } from '../src/audio/music/themes.js';
import { composeBar } from '../src/audio/music/composer.js';
import { MusicEngine } from '../src/audio/music/engine.js';
import { stepSecondsFor } from 'pips-engine/audio/music/sequencer.js';
import { fakeAudioContext } from './helpers/fake-audio-context.js';

const MB = 1e6;
const rms = (data, from, length) => Math.sqrt(data.subarray(from, from + length).reduce((sum, v) => sum + v * v, 0) / length);

test('each instrument gives the same short note every time, at full level and without a click at the end', () => {
  for (const [name, spec] of Object.entries(INSTRUMENTS)) {
    const note = renderNote(name, 72);
    assert.deepEqual(note.data, renderNote(name, 72).data, name);
    assert.ok(note.data.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.0001), name);
    assert.ok(note.data.some((v) => Math.abs(v) > 0.99), name);
    assert.ok(note.data.length <= Math.ceil(spec.seconds * spec.rate) + 1, name);
    if (!note.loop) assert.ok(Math.abs(note.data.at(-1)) < 0.001, `${name} ends quietly`);
  }
});

test('a harder hit is brighter, and a note is built in small steps', () => {
  const brightness = (data) => data.reduce((sum, v, i) => sum + (i ? (v - data[i - 1]) ** 2 : 0), 0) / data.reduce((sum, v) => sum + v * v, 0);
  for (const name of ['kalimba', 'marimba', 'clarinet']) {
    assert.ok(brightness(renderNote(name, 72, true).data) > brightness(renderNote(name, 72, false).data), name);
  }
  const job = noteJob('kalimba', 72, true);
  let steps = 1;
  while (!job.step()) steps++;
  assert.ok(steps > 5, `${steps}`);
});

test('a repeating buffer has no seam, and a blown tone held for 3 s does not die away', () => {
  for (const name of ['flute', 'clarinet', 'organ', 'pad']) {
    for (const midi of [57, 72]) {
      const { data, loop, sampleRate } = renderNote(name, midi);
      const [from, to] = loop.map((seconds) => Math.round(seconds * sampleRate));
      let usual = 0;
      for (let i = from + 1; i < to; i++) usual = Math.max(usual, Math.abs(data[i] - data[i - 1]));
      assert.ok(Math.abs(data[from] - data[to - 1]) <= usual * 1.05, `${name} ${midi}: jump at the seam`);
      if (name === 'pad') continue; // its voices beat on purpose
      // Played for 3 s: the attack once, then the loop.
      const played = Float32Array.from({ length: 3 * sampleRate }, (_, i) => data[i < to ? i : from + ((i - from) % (to - from))]);
      const window = sampleRate / 2;
      const levels = [1, 2, 3, 4, 5].map((n) => rms(played, n * window, window));
      assert.ok(Math.min(...levels) > Math.max(...levels) / 2, `${name} ${midi}: ${levels.map((l) => l.toFixed(3))}`);
    }
  }
});

test('the notes of a theme take less than 6 MB, and only those of the theme before are kept besides', () => {
  const sizes = new Map(THEME_IDS.map((id) => {
    const bank = createBank(fakeAudioContext());
    bank.use(THEMES[id]);
    bank.buildAll();
    return [id, bank.bytes()];
  }));
  for (const [id, bytes] of sizes) assert.ok(bytes > MB && bytes < 6 * MB, `${id}: ${(bytes / MB).toFixed(2)} MB`);
  const bank = createBank(fakeAudioContext());
  let before = null;
  for (const id of ['menu', 'meadow', 'victory', 'snow', 'night', 'forest']) {
    bank.use(THEMES[id]);
    bank.buildAll();
    assert.ok(bank.bytes() <= sizes.get(id) + (before ? sizes.get(before) : 0), `${id}: ${(bank.bytes() / MB).toFixed(2)} MB`);
    before = id;
  }
});

test('back from the victory tune, the notes of the island are still there', () => {
  const bank = createBank(fakeAudioContext());
  for (const id of ['meadow', 'victory']) {
    bank.use(THEMES[id]);
    bank.buildAll();
  }
  bank.use(THEMES.meadow);
  assert.equal(bank.pending, false);
});

test('one call builds at most one note, and an instrument is used only when it is complete', () => {
  const ctx = fakeAudioContext();
  const bank = createBank(ctx, { now: () => 0 });
  bank.use(THEMES.meadow);
  const lead = INSTRUMENT_OF[THEMES.meadow.song.band.lead];
  const count = [...notesFor(THEMES.meadow).values()].filter((n) => n.group === `${lead}:hard`).length;
  for (let built = 1; built <= count; built++) {
    assert.equal(bank.get(lead, 72, true), null);
    bank.work();
    assert.equal(ctx.buffersMade, built);
  }
  assert.ok(bank.get(lead, 72, true));
});

test('every note the composer writes has a built note at most two semitones away', () => {
  for (const theme of Object.values(THEMES)) {
    const bank = createBank(fakeAudioContext());
    bank.use(theme);
    bank.buildAll();
    for (const seed of [1, 2, 3]) {
      for (let bar = 0; bar < 160; bar++) {
        for (const event of composeBar(theme, seed, bar).byStep.flat()) {
          // Left to the live voices: the kick, the run at the end of a phrase, a third lead
          // that would not fit (beach, forest, night) and the tension layer of the start screen, which never plays.
          if (event.layer === 'fill' || event.layer === 'kick' || (theme.id === 'menu' && event.layer === 'tension')) continue;
          if (['beach', 'forest', 'night'].includes(theme.id) && event.voice === 'flute') continue;
          const instrument = INSTRUMENT_OF[event.voice];
          for (const midi of event.tones ?? [event.midi || 60]) {
            const note = bank.get(instrument, midi, isHard(instrument, event.layer));
            assert.ok(note, `${theme.id} ${event.layer} ${event.voice} ${midi}`);
            assert.ok(Math.abs(12 * Math.log2(note.rate)) <= 2.001, `${theme.id} ${event.layer} ${midi}: ${note.rate}`);
          }
        }
      }
    }
  }
});

test('the engine plays the live voice until a note is built, then the built one', () => {
  const ctx = fakeAudioContext();
  const engine = new MusicEngine(ctx, { music: ctx.createGain() }, { seed: 4 });
  engine.setTheme('menu');
  const step = stepSecondsFor(THEMES.menu.bpm);
  const made = (kind) => ctx.nodes.filter((node) => node.kind === kind).length;
  for (let i = 0; i < 32; i++) engine.onStep(i, 0.1 + i * step);
  assert.ok(made('osc') > 0);
  assert.equal(made('source'), 0, 'no buffer is played yet');
  engine.prepare();
  const live = made('osc');
  for (let i = 32; i < 64; i++) engine.onStep(i, 0.1 + i * step);
  assert.equal(made('osc'), live, 'no oscillator is needed any more');
  assert.ok(made('source') > 0 && made('panner') > 0);
  assert.ok(made('panner') <= 24, 'the seats are made once, not per note');
});
