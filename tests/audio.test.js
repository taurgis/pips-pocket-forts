import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AudioManager, MUSIC_SCORE, PHRASES, LOOP_SEQUENCE, midiToFrequency,
  STEPS_PER_LOOP, STEP_DURATION,
} from '../src/engine/AudioManager.js';

test('the score is a deterministic 4-phrase cycle: 4 x 20 s loops = 80 s', () => {
  assert.equal(MUSIC_SCORE.bpm, 96);
  assert.equal(MUSIC_SCORE.stepsPerBar, 8);
  assert.equal(MUSIC_SCORE.barsPerPhrase, 8);
  // Backward-compatible alias: phrase A is still the original 8-bar loop.
  assert.equal(MUSIC_SCORE.bars.length, 8);
  assert.strictEqual(MUSIC_SCORE.bars, PHRASES.A.bars);
  assert.equal(STEPS_PER_LOOP, 64);
  assert.equal(STEP_DURATION, 0.3125);
  assert.equal(MUSIC_SCORE.stepsPerLoop, 64);
  assert.equal(MUSIC_SCORE.loopSeconds, 20);
  assert.deepEqual([...LOOP_SEQUENCE], ['A', 'B', 'Aprime', 'Bprime']);
  assert.equal(MUSIC_SCORE.cycleLoops, 4);
  assert.equal(MUSIC_SCORE.cycleSeconds, 80);
  assert.ok(Object.isFrozen(MUSIC_SCORE));
  assert.ok(Object.isFrozen(MUSIC_SCORE.bars));
  assert.ok(Object.isFrozen(MUSIC_SCORE.bars[0].melody));
  assert.ok(Object.isFrozen(PHRASES));
  for (const phrase of Object.values(PHRASES)) {
    assert.ok(Object.isFrozen(phrase));
    assert.ok(Object.isFrozen(phrase.bars));
    assert.equal(phrase.bars.length, 8);
  }
});

test('every bar in every phrase has warm triads, safe MIDI ranges, and breathing room', () => {
  for (const phrase of Object.values(PHRASES)) {
    for (const bar of phrase.bars) {
      assert.equal(bar.chord.length, 3, `phrase ${phrase.id}: triad`);
      assert.ok(bar.root >= 40 && bar.root <= 48, `phrase ${phrase.id}: root range`);
      assert.equal(bar.melody.length, MUSIC_SCORE.stepsPerBar);
      assert.ok(bar.melody.filter((note) => note === null).length >= 4, `phrase ${phrase.id}: >= 4 rests per bar`);
      for (const note of [...bar.chord, ...bar.melody.filter(Number.isFinite)]) {
        assert.ok(note >= 48 && note <= 84, `phrase ${phrase.id}: note ${note} in 48..84`);
        const frequency = midiToFrequency(note);
        assert.ok(frequency > 100 && frequency < 1200, `phrase ${phrase.id}: freq ${frequency}`);
      }
    }
  }
});

test('MIDI tuning and initial audio state are correct', () => {
  assert.equal(midiToFrequency(69), 440);
  assert.ok(Math.abs(midiToFrequency(60) - 261.6256) < 0.001);
  assert.equal(midiToFrequency(81), 880);
  const audio = new AudioManager(false);
  assert.equal(audio.stepDuration, 0.3125);
  assert.equal(audio.mood, 'menu');
  assert.equal(audio.pendingMood, null);
  assert.deepEqual(audio.getStats(), {
    state: 'locked', mood: 'menu', pendingMood: null, step: 0, loopIndex: 0, phraseId: 'A', barIndex: 0,
    muted: false, paused: false, ducked: false, musicGain: 0, voiceGain: 0, nextNoteIn: 0,
    loopSeconds: 20, cycleSeconds: 80,
  });
});
