/** How the notes are played and what they are made of: small, never the same twice, and sound on one speaker too. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { THEMES } from '../src/audio/music/themes.js';
import { express, tensionAt } from 'pips-engine/audio/music/express.js';
import { padApart, renderNote } from 'pips-engine/audio/music/instruments.js';
import { bodyGain } from 'pips-engine/audio/music/partials.js';
import { MusicEngine } from '../src/audio/music/engine.js';
import { createReverb } from 'pips-engine/audio/music/reverb.js';
import { midiToFrequency } from '../src/audio/music/theory.js';
import { fakeAudioContext } from './helpers/fake-audio-context.js';

const SONGS = Object.values(THEMES).filter((theme) => theme.song);
const flat = { song: THEMES.menu.song, from: 0, rootOf: () => 60 };
const alike = (a, b) => {
  let [ab, aa, bb] = [0, 0, 0];
  a.forEach((v, i) => { ab += v * b[i]; aa += v * v; bb += b[i] * b[i]; });
  return ab / Math.sqrt(aa * bb);
};

test('a line breathes before a leap and between two equal notes, and never by much', () => {
  const [step, leap, same, last] = express([[0, 60, 8], [8, 62, 8], [16, 71, 8], [24, 71, 8]], flat).map((how) => how.hold);
  assert.ok(step > leap && leap >= same && last > same, `${step} ${leap} ${same} ${last}`);
  for (const theme of SONGS) {
    for (const { gain, hold } of express(theme.song.tune, { song: theme.song, from: 0, rootOf: () => 60 })) {
      assert.ok(gain >= 0.7 && gain <= 1.42 && hold >= 0.5 && hold < 1, theme.id);
    }
  }
});

test('the harmony swells towards the V and comes to rest in the last bar of the answer', () => {
  for (const { id, song } of SONGS) {
    const bar = song.beats * 4;
    // The meadow answers home and then turns round on the V again, so the whole last bar counts.
    const rest = Math.min(tensionAt(song, 7 * bar), tensionAt(song, 7 * bar + 8));
    assert.ok(tensionAt(song, 3 * bar + 8) > rest, `${id}: the question stays open, the answer comes home`);
  }
  assert.equal(tensionAt(THEMES.menu.song, 7 * THEMES.menu.song.beats * 4 + 8), 0, 'home');
});

test('a repeated note seldom sounds the same twice, and the filters are shared', () => {
  const ctx = fakeAudioContext();
  const engine = new MusicEngine(ctx, { music: ctx.createGain() }, { seed: 4 });
  engine.setTheme('menu');
  engine.prepare('menu');
  const seats = [];
  const toned = engine._toned.bind(engine);
  engine._toned = (instrument, side, tone) => {
    seats.push(`${instrument} ${tone}`);
    return toned(instrument, side, tone);
  };
  for (let i = 0; i < 256; i++) engine.onStep(i, 0.1 + i * 0.15);
  const names = [...new Set(seats.map((seat) => seat.split(' ')[0]))];
  const busy = names.filter((name) => seats.filter((seat) => seat.startsWith(`${name} `)).length > 60);
  assert.ok(busy.length >= 2, `${names}`);
  for (const name of busy) {
    const tones = seats.filter((seat) => seat.startsWith(`${name} `));
    const usual = Math.max(...[0, 1, 2].map((tone) => tones.filter((seat) => seat === `${name} ${tone}`).length));
    assert.ok(usual < tones.length * 0.9, `${name}: ${usual} of ${tones.length}`);
  }
  assert.ok(ctx.nodes.filter((node) => node.kind === 'filter').length <= 36);
  assert.ok(Object.values(engine.wander).every((off) => Math.abs(off) < 0.04));
});

test('the wood round a string sings along in some places and not in others', () => {
  for (const name of ['violin', 'bass', 'board']) {
    const all = Array.from({ length: 60 }, (_, i) => bodyGain(name, 80 * 2 ** (i / 10)));
    assert.ok(Math.max(...all) > 1.15 && Math.min(...all) < 0.9 && Math.max(...all) < 4, `${name}: ${Math.min(...all)} to ${Math.max(...all)}`);
  }
});

test('the pad is wide on two speakers and whole on one', () => {
  for (const midi of [52, 56, 60, 64, 68]) {
    const { data, sampleRate } = renderNote('pad', midi);
    const from = Math.round(padApart(midiToFrequency(midi)) * sampleRate);
    const right = data.map((_, i) => data[(i + from) % data.length]);
    const same = alike(data, right);
    assert.ok(same > 0.1 && same < 0.9, `${midi}: ${same.toFixed(2)}`);
  }
});

test('the room is a little different in each ear, not another room', () => {
  const { convolver } = createReverb(fakeAudioContext({ sampleRate: 22050 }), { seed: 11 });
  const same = alike(convolver.buffer.getChannelData(0), convolver.buffer.getChannelData(1));
  assert.ok(same > 0.3 && same < 0.7, same.toFixed(2));
});
