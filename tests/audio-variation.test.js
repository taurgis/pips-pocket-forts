// Deterministic horizontal variation: phrase cycling, pentatonic/diatonic
// safety, registration shifts, voice count and rest density. Pure data tests —
// no Web Audio needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MUSIC_SCORE, PHRASES, LOOP_SEQUENCE, MOODS,
  barForStep, phraseIdForStep, loopIndexForStep, scoreEventForStep, midiToFrequency,
  STEPS_PER_LOOP,
} from '../src/engine/AudioManager.js';

const pc = (note) => ((note % 12) + 12) % 12;
const PENTATONIC = new Set([0, 2, 4, 7, 9]); // C D E G A
const DIATONIC_C = new Set([0, 2, 4, 5, 7, 9, 11]); // no accidentals
const ACCIDENTALS = new Set([1, 3, 6, 8, 10]);

test('phrase cycling is deterministic and periodic with an 80 s cycle', () => {
  const n = LOOP_SEQUENCE.length;
  for (let step = 0; step < STEPS_PER_LOOP * n * 3; step++) {
    const expected = LOOP_SEQUENCE[Math.floor(step / STEPS_PER_LOOP) % n];
    assert.equal(phraseIdForStep(step), expected, `step ${step}`);
    assert.equal(loopIndexForStep(step), Math.floor(step / STEPS_PER_LOOP));
  }
  // Second pass gives identical results (no hidden state / randomness).
  for (let step = 0; step < STEPS_PER_LOOP * n * 3; step++) {
    assert.equal(phraseIdForStep(step), LOOP_SEQUENCE[Math.floor(step / STEPS_PER_LOOP) % n]);
  }
  assert.equal(phraseIdForStep(0), 'A');
  assert.equal(phraseIdForStep(64), 'B');
  assert.equal(phraseIdForStep(128), 'Aprime');
  assert.equal(phraseIdForStep(192), 'Bprime');
  assert.equal(phraseIdForStep(256), 'A'); // cycle wraps after 4 loops = 80 s
  assert.equal(phraseIdForStep(320), 'B');
  assert.equal(MUSIC_SCORE.cycleSeconds, 80);
});

test('the audio module contains no randomness', () => {
  const source = readFileSync(new URL('../src/engine/AudioManager.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(source, /crypto\.getRandomValues/);
});

test('all melodies are C-major-pentatonic and all chords are diatonic to C (no accidentals)', () => {
  for (const phrase of Object.values(PHRASES)) {
    for (const bar of phrase.bars) {
      for (const note of bar.melody.filter(Number.isFinite)) {
        assert.ok(PENTATONIC.has(pc(note)), `phrase ${phrase.id}: melody note ${note} (pc ${pc(note)}) not pentatonic`);
      }
      for (const note of bar.chord) {
        assert.ok(DIATONIC_C.has(pc(note)), `phrase ${phrase.id}: chord note ${note} not diatonic to C`);
        assert.ok(!ACCIDENTALS.has(pc(note)), `phrase ${phrase.id}: accidental in chord note ${note}`);
      }
    }
  }
});

test('phrase B/B′ tonicize G major with only C-diatonic chords (light, safe modulation)', () => {
  assert.equal(PHRASES.A.key, 'C');
  assert.equal(PHRASES.Aprime.key, 'C');
  assert.equal(PHRASES.B.key, 'G');
  assert.equal(PHRASES.Bprime.key, 'G');
  const gRoots = PHRASES.B.bars.filter((bar) => bar.root === 43).length;
  assert.ok(gRoots >= 3, 'phrase B centers on G (root 43)');
  assert.ok(PHRASES.B.bars.some((bar) => bar.root === 40), 'phrase B visits Em (root 40)');
  // Same harmonic rhythm as A: one chord per bar.
  for (const phrase of Object.values(PHRASES)) {
    assert.equal(phrase.bars.length, MUSIC_SCORE.barsPerPhrase);
  }
});

test('registration plan: A/B neutral, A′ +12 (bright), B′ −12 (warm, off-beat)', () => {
  assert.equal(PHRASES.A.pluckShift, 0);
  assert.equal(PHRASES.B.pluckShift, 0);
  assert.equal(PHRASES.Aprime.pluckShift, 12);
  assert.equal(PHRASES.Bprime.pluckShift, -12);
  // A′ melody is written an octave lower so the sounded notes stay in range.
  for (const bar of PHRASES.Aprime.bars) {
    for (const note of bar.melody.filter(Number.isFinite)) {
      assert.ok(note + 12 >= 48 && note + 12 <= 84, `A′ sounded note ${note + 12}`);
    }
  }
  for (const bar of PHRASES.Bprime.bars) {
    for (const note of bar.melody.filter(Number.isFinite)) {
      assert.ok(note - 12 >= 48 && note - 12 <= 84, `B′ sounded note ${note - 12}`);
    }
  }
});

test('phrases actually differ (horizontal variation is audible in the event data)', () => {
  // A bar 0 step 3 is a rest; A′ bar 0 step 3 has a note (syncopation) +12.
  assert.equal(scoreEventForStep(3, 'menu').pluck, null);
  assert.equal(scoreEventForStep(128 + 3, 'menu').phraseId, 'Aprime');
  assert.equal(scoreEventForStep(128 + 3, 'menu').pluck, 64 + 12);
  // B bar 0 step 1 is a rest; B′ bar 0 step 1 has an off-beat note −12.
  assert.equal(scoreEventForStep(64 + 1, 'menu').pluck, null);
  assert.equal(scoreEventForStep(192 + 1, 'menu').phraseId, 'Bprime');
  assert.equal(scoreEventForStep(192 + 1, 'menu').pluck, 67 - 12);
  // Different harmony between A and B at bar 0.
  assert.deepEqual(scoreEventForStep(0, 'menu').pad, [60, 64, 67]);
  assert.deepEqual(scoreEventForStep(64, 'menu').pad, [59, 62, 67]);
  // barForStep maps absolute steps to phrase/bar/step-in-bar correctly.
  assert.deepEqual(
    (({ loopIndex, phraseId, barIndex, stepInBar }) => ({ loopIndex, phraseId, barIndex, stepInBar }))(barForStep(0)),
    { loopIndex: 0, phraseId: 'A', barIndex: 0, stepInBar: 0 },
  );
  assert.deepEqual(
    (({ loopIndex, phraseId, barIndex, stepInBar }) => ({ loopIndex, phraseId, barIndex, stepInBar }))(barForStep(64)),
    { loopIndex: 1, phraseId: 'B', barIndex: 0, stepInBar: 0 },
  );
  assert.deepEqual(
    (({ loopIndex, phraseId, barIndex, stepInBar }) => ({ loopIndex, phraseId, barIndex, stepInBar }))(barForStep(255)),
    { loopIndex: 3, phraseId: 'Bprime', barIndex: 7, stepInBar: 7 },
  );
  assert.equal(barForStep(256).phraseId, 'A');
});

test('sounded ranges, voice count and rest density stay child-safe in every mood', () => {
  const maxVoices = { menu: 0, battle: 0, celebrate: 0 };
  for (const mood of MOODS) {
    let pluckSteps = 0;
    for (let step = 0; step < STEPS_PER_LOOP * LOOP_SEQUENCE.length; step++) {
      const event = scoreEventForStep(step, mood);
      for (const note of event.pad) assert.ok(note >= 48 && note <= 84, `pad note ${note}`);
      if (event.bass != null) assert.ok(event.bass >= 28 && event.bass <= 36, `bass ${event.bass}`);
      if (event.pluck != null) {
        pluckSteps += 1;
        assert.ok(event.pluck >= 48 && event.pluck <= 84, `pluck ${event.pluck} (phrase ${event.phraseId})`);
        if (event.pluckOctave) {
          assert.ok(event.pluck + 7 <= 91, `celebrate layer ${event.pluck + 7}`);
          assert.ok(midiToFrequency(event.pluck + 7) < 2000, 'celebrate layer stays below 2 kHz');
        }
      }
      assert.ok(event.voiceCount <= 4, `voiceCount ${event.voiceCount} at step ${step} (${mood})`);
      maxVoices[mood] = Math.max(maxVoices[mood], event.voiceCount);
    }
    // Melody density <= 50% of steps per 80 s cycle (rests carry the calm).
    assert.ok(pluckSteps <= (STEPS_PER_LOOP * LOOP_SEQUENCE.length) / 2, `${mood}: density ${pluckSteps}`);
  }
  assert.ok(maxVoices.menu <= 3, `menu max voices ${maxVoices.menu}`);
  assert.ok(maxVoices.battle <= 3, `battle max voices ${maxVoices.battle}`);
  assert.ok(maxVoices.celebrate <= 4, `celebrate max voices ${maxVoices.celebrate}`);
  // Battle adds the woodblock only on steps 2 and 6; celebrate adds the +7 layer.
  assert.equal(scoreEventForStep(2, 'battle').woodblock, true);
  assert.equal(scoreEventForStep(2, 'menu').woodblock, false);
  assert.equal(scoreEventForStep(0, 'celebrate').pluckOctave, true);
  assert.equal(scoreEventForStep(0, 'menu').pluckOctave, false);
});
