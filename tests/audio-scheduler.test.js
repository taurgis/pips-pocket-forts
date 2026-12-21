// Pure scheduler tests: lookahead window, 100-loop drift, jitter tolerance,
// resync after stalls, hidden/muted/running gates and bar-line mood quantization.
// No Web Audio needed — advanceTransport is a pure function of (transport, now).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTransport, createTransport, moodAppliesAtStep, barForStep,
  STEP_DURATION, STEPS_PER_LOOP, LOOKAHEAD_S,
} from '../src/engine/AudioManager.js';

// Runs the pure transport over `seconds` of audio-clock time in `tick` steps,
// optionally with deterministic jitter, and collects every scheduled event
// together with the `now` at which it was scheduled.
function simulate({ seconds, tick = 0.05, startTime = 0.125, startStep = 0, jitter = null }) {
  let transport = createTransport(startTime, startStep);
  let now = 0;
  const events = [];
  let i = 0;
  while (now < seconds) {
    const result = advanceTransport(transport, now, { lookahead: LOOKAHEAD_S });
    transport = result.transport;
    for (const event of result.events) events.push({ ...event, scheduledAt: now });
    now += tick + (jitter ? jitter(i) : 0);
    i += 1;
  }
  return { events, transport };
}

test('lookahead window: events are scheduled ahead, inside [now, now+lookahead)', () => {
  const transport = createTransport(100.125, 0);
  const result = advanceTransport(transport, 100.125, { lookahead: 0.25 });
  assert.equal(result.action, 'scheduled');
  assert.ok(result.events.length >= 1);
  for (const event of result.events) {
    assert.ok(event.time >= 100.125, 'not in the past');
    assert.ok(event.time < 100.125 + 0.25, 'inside the lookahead window');
  }
  // Steps are contiguous from the transport step.
  result.events.forEach((event, index) => assert.equal(event.step, index));
  assert.ok(result.transport.nextNoteTime >= 100.125 + 0.25);
});

test('100-loop drift: 6400 steps over 2000 s land exactly on the beat grid', () => {
  const { events } = simulate({ seconds: 2000, startTime: 0.125 });
  const inRange = events.filter((event) => event.time < 2000);
  assert.equal(inRange.length, 100 * STEPS_PER_LOOP); // 100 loops x 64 steps
  inRange.forEach((event, index) => {
    assert.equal(event.step, index, 'contiguous, no skipped or duplicated steps');
    // 0.125 and 0.3125 are exact in binary FP, so the grid is exact.
    assert.equal(event.time, 0.125 + event.step * STEP_DURATION, `drift at step ${event.step}`);
    assert.ok(event.time > event.scheduledAt, 'always scheduled strictly ahead of the audio clock');
  });
});

test('drift stays bounded with an inexact start time (FP accumulation < 1 ns over 100 loops)', () => {
  const { events } = simulate({ seconds: 2000, startTime: 0.08 });
  let maxDrift = 0;
  for (const event of events) {
    if (event.time >= 2000) continue;
    maxDrift = Math.max(maxDrift, Math.abs(event.time - (0.08 + event.step * STEP_DURATION)));
  }
  assert.ok(maxDrift < 1e-9, `max drift ${maxDrift}`);
});

test('timer jitter up to 130 ms is absorbed by the 250 ms lookahead', () => {
  const { events } = simulate({
    seconds: 60,
    jitter: (i) => ((i * 7) % 5) * 0.02, // 0, 20, 40, 60, 80 ms extra per tick
  });
  const inRange = events.filter((event) => event.time < 60);
  assert.equal(inRange.length, Math.floor((60 - 0.125) / STEP_DURATION) + 1);
  inRange.forEach((event, index) => {
    assert.equal(event.step, index, 'no skipped steps under jitter');
    assert.ok(event.time > event.scheduledAt, `step ${event.step} scheduled late`);
  });
});

test('a stalled transport resyncs instead of firing a catch-up burst', () => {
  const stalled = createTransport(5, 100); // last note was 95 s ago
  const result = advanceTransport(stalled, 100, { lookahead: 0.25 });
  assert.equal(result.action, 'resynced');
  assert.ok(result.events.length <= 2, `no burst: ${result.events.length} events`);
  for (const event of result.events) {
    assert.ok(event.time >= 100 && event.time < 100.25, 'resynced events are in the future window');
  }
  assert.ok(result.transport.nextNoteTime > 100);
});

test('hidden, not-running and muted transports schedule nothing and stay untouched', () => {
  const transport = createTransport(10, 42);
  for (const options of [{ hidden: true }, { running: false }, { muted: true }]) {
    const result = advanceTransport(transport, 10, options);
    assert.equal(result.action, 'skipped');
    assert.deepEqual(result.events, []);
    assert.deepEqual(result.transport, transport);
  }
});

test('mood changes are quantized to bar lines', () => {
  assert.equal(moodAppliesAtStep(0), true);
  assert.equal(moodAppliesAtStep(1), false);
  assert.equal(moodAppliesAtStep(7), false);
  assert.equal(moodAppliesAtStep(8), true); // next bar
  assert.equal(moodAppliesAtStep(64), true); // next loop/phrase
  assert.equal(moodAppliesAtStep(65), false);
  assert.equal(barForStep(8).barIndex, 1);
  assert.equal(barForStep(64).phraseId, 'B');
});
