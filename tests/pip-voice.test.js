// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planPipLine, pipMoodFor, PipVoiceGate, playPipPlan, contourSemitones, MAX_SYLLABLES, MIN_GAP_S,
} from '../src/audio/pip-voice.js';
import { pickVoice, LineReader, READ_RATE } from '../src/audio/read-aloud.js';
import { AudioManager } from '../src/audio/AudioManager.js';

const freqs = (plan) => plan.syllables.map((s) => s.freq);

test('plan is deterministic per string and mood', () => {
  const a = planPipLine('Sleep van een blauw fortje naar een buurfortje.');
  const b = planPipLine('Sleep van een blauw fortje naar een buurfortje.');
  assert.deepEqual(a, b);
  assert.notDeepEqual(freqs(a), freqs(planPipLine('Sleep van een blauw fortje naar een buurfort.')));
});

test('mood detection and contours: questions rise, cheers bounce, statements fall', () => {
  assert.equal(pipMoodFor('Which fort?'), 'ask');
  assert.equal(pipMoodFor('Great job!'), 'cheer');
  assert.equal(pipMoodFor('Now tap a neighbor.'), 'calm');
  assert.equal(pipMoodFor('Now tap.', 'cheer'), 'cheer');
  assert.ok(contourSemitones('ask', 1) > contourSemitones('ask', 0.5) + 5);
  assert.ok(contourSemitones('calm', 1) < contourSemitones('calm', 0));
  const bounce = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((p) => contourSemitones('cheer', p));
  let turns = 0;
  for (let i = 2; i < bounce.length; i++) if ((bounce[i] - bounce[i - 1]) * (bounce[i - 1] - bounce[i - 2]) < 0) turns++;
  assert.ok(turns >= 1, 'cheer contour changes direction (bounces)');
  const ask = planPipLine('Which fort is next, my friend?').syllables;
  const calm = planPipLine('Which fort is next, my friend.').syllables;
  const tail = (s) => s.slice(-2).reduce((x, y) => x + y.freq, 0) / 2;
  assert.ok(tail(ask) > tail(calm), 'question ends higher than statement');
});

test('length follows the text and is capped', () => {
  const short = planPipLine('Hi!');
  const mid = planPipLine('Drag from a blue fort to a neighbor.');
  const long = planPipLine('word '.repeat(80));
  assert.ok(short.duration < mid.duration);
  assert.ok(long.syllables.length <= MAX_SYLLABLES);
  assert.ok(long.duration < 3);
  for (const s of mid.syllables) assert.ok(s.freq >= 300 && s.freq <= 1100 && s.dur > 0.05);
});

test('gate: never overlaps, rate limits, respects mute', () => {
  const gate = new PipVoiceGate();
  const first = gate.request('Hello there, little fox!', 'auto', 10);
  assert.ok(first);
  assert.equal(gate.request('Another line', 'auto', 10 + first.duration * 0.5), null, 'still talking');
  assert.equal(gate.request('Another line', 'auto', 10 + first.duration + MIN_GAP_S - 0.05), null, 'inside the gap');
  assert.ok(gate.request('Another line', 'auto', 10 + first.duration + MIN_GAP_S + 0.01));
  const muted = new PipVoiceGate();
  assert.equal(muted.request('Hello', 'auto', 0, { muted: true }), null);
  assert.equal(muted.request('', 'auto', 0), null);
  assert.equal(muted.lines, 0);
});

function fakeContext() {
  const counts = { osc: 0, filter: 0, gain: 0, peakOsc: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (kind) => ({ connect() {}, start() {}, stop() {}, frequency: param(), gain: param(), Q: param(), detune: param(), kind });
  return {
    counts,
    createOscillator() { counts.osc++; return node('osc'); },
    createBiquadFilter() { counts.filter++; return node('filter'); },
    createGain() { counts.gain++; return node('gain'); },
  };
}

test('each blip uses at most 3 oscillators and one filter', () => {
  const ctx = fakeContext();
  const plan = planPipLine('Great job, little fox!');
  playPipPlan(ctx, { connect() {} }, plan, 0);
  assert.equal(ctx.counts.osc, plan.syllables.length * 2);
  assert.equal(ctx.counts.filter, plan.syllables.length);
});

test('AudioManager.pipSay respects mute, locked context, and overlap', () => {
  const am = new AudioManager(false);
  assert.equal(am.pipSay('Hello Pip'), false, 'no context yet');
  const ctx = fakeContext();
  ctx.state = 'running';
  ctx.currentTime = 1;
  am.context = ctx;
  am._graph = { sfx: { connect() {} }, duck: { gain: { cancelScheduledValues() {}, setTargetAtTime() {} } } };
  assert.equal(am.pipSay('Hello Pip, hi!'), true);
  assert.ok(ctx.counts.osc > 0);
  assert.equal(am.pipSay('Second line right away'), false, 'overlap blocked');
  assert.equal(am.getStats().pipLines, 1);
  am.setMuted(true);
  ctx.currentTime = 100;
  assert.equal(am.pipSay('Muted line'), false);
  am.setMuted(false);
  ctx.state = 'suspended';
  assert.equal(am.pipSay('Suspended line'), false);
});

// --- read aloud -----------------------------------------------------------------
const voice = (name, lang, localService = true) => ({ name, lang, localService });
const VOICES = [
  voice('Samantha', 'en_US'), voice('Daniel', 'en-GB'), voice('Ellen', 'nl-BE'), voice('Xander', 'nl-NL'),
  voice('Thomas', 'fr-FR'), voice('Amelie', 'fr-CA'), voice('Anna', 'de-DE'), voice('', 'de-AT'), voice('Remote', 'nl-NL', false),
];

test('voice selection per locale prefers local, matching region, named voices', () => {
  assert.equal(pickVoice(VOICES, 'nl').name, 'Ellen');
  assert.equal(pickVoice(VOICES, 'fr').name, 'Thomas');
  assert.equal(pickVoice(VOICES, 'de').name, 'Anna');
  assert.equal(pickVoice(VOICES, 'en').name, 'Daniel');
  assert.equal(pickVoice([voice('Remote', 'nl-NL', false), voice('Local', 'nl-BE')], 'nl').name, 'Local');
  assert.equal(pickVoice([voice('Samantha', 'en-US')], 'nl'), null, 'never a wrong-language voice');
  assert.equal(pickVoice([], 'en'), null);
});

class FakeUtterance { constructor(text) { this.text = text; } }
function fakeSynth(voices) {
  const spoken = [];
  return {
    spoken, cancels: 0,
    getVoices: () => voices,
    speak(u) { spoken.push(u); },
    cancel() { this.cancels++; },
  };
}

test('LineReader speaks slowly in the locale voice, cancels, and falls back silently', () => {
  const synth = fakeSynth(VOICES);
  const reader = new LineReader({ synth, Utterance: FakeUtterance });
  let ended = 0;
  assert.equal(reader.speak('Hallo   Pip', 'nl', { onEnd: () => ended++ }), true);
  const u = synth.spoken[0];
  assert.equal(u.text, 'Hallo Pip');
  assert.equal(u.voice.name, 'Ellen');
  assert.equal(u.lang, 'nl-BE');
  assert.ok(u.rate === READ_RATE && u.rate < 1);
  u.onend();
  assert.equal(ended, 1);
  // a cancelled line must not fire its onEnd after a newer line started
  reader.speak('Eerste', 'nl', { onEnd: () => ended++ });
  const first = synth.spoken[1];
  reader.speak('Tweede', 'nl', { onEnd: () => ended++ });
  first.onend();
  assert.equal(ended, 1);
  assert.ok(synth.cancels >= 2);
  reader.cancel();
  assert.equal(reader.current, null);
  assert.equal(new LineReader({ synth: fakeSynth([]), Utterance: FakeUtterance }).speak('Hi', 'en'), false);
  assert.equal(new LineReader({ synth: null, Utterance: null }).speak('Hi', 'en'), false);
  assert.equal(reader.speak('   ', 'nl'), false);
});
