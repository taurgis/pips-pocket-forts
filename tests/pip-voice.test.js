import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planPipLine, pipMoodFor, PipVoiceGate, playPipPlan, contourSemitones, MAX_SYLLABLES, MIN_GAP_S,
} from '../src/audio/pip-voice.js';
import { pickVoice, LineReader, READ_RATE, watchdogDelayMs } from 'pips-engine/audio/read-aloud.js';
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

test('a voice that runs on a server is never used: nothing leaves the device', () => {
  const remote = [voice('Remote', 'nl-NL', false)];
  assert.equal(pickVoice(remote, 'nl'), null);
  const reader = new LineReader({ synth: { getVoices: () => remote }, Utterance: class {} });
  assert.equal(reader.canSpeak('nl'), false);
  assert.equal(reader.speak('Hallo', 'nl'), false);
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

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    get activeCount() { return timers.size; },
    setTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    advance(ms) {
      now += ms;
      while (true) {
        let earliest = null;
        for (const [id, entry] of timers) {
          if (entry.at <= now && (!earliest || entry.at < earliest.entry.at)) {
            earliest = { id, entry };
          }
        }
        if (!earliest) break;
        timers.delete(earliest.id);
        earliest.entry.fn();
      }
    },
  };
}

function eventSynth(initialVoices = [], { useProp = false, cancelFiresError = false } = {}) {
  let voices = initialVoices;
  const listeners = new Set();
  const spoken = [];
  let active = null;
  const synth = {
    spoken,
    cancels: 0,
    getVoicesCalls: 0,
    getVoices() { this.getVoicesCalls++; return voices; },
    speak(u) { active = u; spoken.push(u); },
    cancel() {
      this.cancels++;
      const prev = active;
      active = null;
      if (cancelFiresError && prev?.onerror) prev.onerror();
    },
    setVoices(next, emit = true) {
      voices = next;
      if (!emit) return;
      if (useProp) this.onvoiceschanged?.();
      else for (const fn of listeners) fn();
    },
  };
  if (useProp) synth.onvoiceschanged = null;
  else synth.addEventListener = (type, fn) => { if (type === 'voiceschanged') listeners.add(fn); };
  return synth;
}

// Speech the child actually hears: the silent (volume 0) utterance that unlocks
// iOS speech inside the tap is left out.
const heard = (synth) => synth.spoken.filter((u) => u.volume !== 0);

test('LineReader pre-warms voices and defers first tap until voiceschanged delivers a match', () => {
  const clock = fakeClock();
  const synth = eventSynth([]);
  const reader = new LineReader({
    synth,
    Utterance: FakeUtterance,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  assert.equal(synth.getVoicesCalls, 1, 'pre-warms getVoices() in constructor');

  let ended = 0;
  let unavailable = 0;
  assert.equal(
    reader.speak('Hallo Pip', 'nl', { onEnd: () => ended++, onUnavailable: () => unavailable++ }),
    true,
  );
  assert.equal(heard(synth).length, 0, 'waits while voice list is empty');
  assert.equal(synth.spoken.filter((u) => u.volume === 0).length, 1, 'unlocks speech inside the tap with one silent utterance (iOS)');
  assert.equal(clock.activeCount, 1, 'schedules voice-wait timeout');

  // Unrelated voices arriving first do not speak or abort the wait
  synth.setVoices([voice('Samantha', 'en-US')]);
  assert.equal(heard(synth).length, 0);
  assert.equal(unavailable, 0);

  // Matching voice arrives before timeout -> speaks immediately and clears wait timer
  synth.setVoices(VOICES);
  assert.equal(heard(synth).length, 1);
  assert.equal(heard(synth)[0].text, 'Hallo Pip');
  assert.equal(heard(synth)[0].voice.name, 'Ellen');
  assert.equal(unavailable, 0);

  // Advancing past the original 1000 ms voice wait does not trigger onUnavailable
  clock.advance(1500);
  assert.equal(unavailable, 0);

  heard(synth)[0].onend();
  assert.equal(ended, 1);
  assert.equal(clock.activeCount, 0, 'all timers cleared on completion');
});

test('LineReader supports onvoiceschanged property and calls onUnavailable on voice-wait timeout', () => {
  const clock = fakeClock();
  const synth = eventSynth([], { useProp: true });
  const reader = new LineReader({
    synth,
    Utterance: FakeUtterance,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  let unavailable = 0;
  assert.equal(reader.speak('Bonjour Pip', 'fr', { onUnavailable: () => unavailable++ }), true);
  clock.advance(999);
  assert.equal(unavailable, 0);
  clock.advance(1);
  assert.equal(unavailable, 1, 'calls onUnavailable after 1000 ms without a matching voice');
  assert.equal(clock.activeCount, 0);

  // Subsequent deferred tap succeeds via onvoiceschanged property
  let ended = 0;
  assert.equal(reader.speak('Bonjour Pip', 'fr', { onEnd: () => ended++, onUnavailable: () => unavailable++ }), true);
  synth.setVoices(VOICES);
  assert.equal(heard(synth).length, 1);
  assert.equal(heard(synth)[0].voice.name, 'Thomas');
  heard(synth)[0].onend();
  assert.equal(ended, 1);
  assert.equal(unavailable, 1);
});

test('LineReader.cancel() aborts pending voice waits and prevents stale callbacks', () => {
  const clock = fakeClock();
  const synth = eventSynth([]);
  const reader = new LineReader({
    synth,
    Utterance: FakeUtterance,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  let ended = 0;
  let unavailable = 0;
  assert.equal(
    reader.speak('Eerste lijn', 'nl', { onEnd: () => ended++, onUnavailable: () => unavailable++ }),
    true,
  );
  reader.cancel();
  assert.equal(clock.activeCount, 0, 'pending timer cleared on cancel');

  // Neither voiceschanged nor advancing time fires callbacks for the cancelled wait
  synth.setVoices(VOICES);
  clock.advance(2000);
  assert.equal(heard(synth).length, 0);
  assert.equal(ended, 0);
  assert.equal(unavailable, 0);

  // Tapping a second line cancels the first line's watchdog so it cannot unduck new speech
  let firstEnded = 0;
  let secondEnded = 0;
  reader.speak('Kort', 'nl', { onEnd: () => firstEnded++ });
  const firstDelay = watchdogDelayMs('Kort');
  reader.speak('Een veel langere tweede zin voor Pip om voor te lezen.', 'nl', { onEnd: () => secondEnded++ });
  clock.advance(firstDelay);
  assert.equal(firstEnded, 0, 'stale watchdog never fires');
  assert.equal(secondEnded, 0, 'second line still active');
  reader.cancel();
  assert.equal(clock.activeCount, 0);
});

test('LineReader watchdog recovers when onend and onerror never fire', () => {
  const clock = fakeClock();
  const synth = eventSynth(VOICES, { cancelFiresError: true });
  const reader = new LineReader({
    synth,
    Utterance: FakeUtterance,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  const shortText = 'Hi Pip';
  const longText = 'Drag from a blue fort to a neighbor fort to send your animals marching.';
  assert.ok(watchdogDelayMs(longText) > watchdogDelayMs(shortText), 'watchdog scales with text length');
  assert.ok(watchdogDelayMs(shortText, 0.5) > watchdogDelayMs(shortText, 1), 'watchdog scales inversely with rate');

  let ended = 0;
  assert.equal(reader.speak(shortText, 'en', { onEnd: () => ended++ }), true);
  const cancelsBefore = synth.cancels;
  const delay = watchdogDelayMs(shortText);

  clock.advance(delay - 1);
  assert.equal(ended, 0);
  assert.equal(reader.current, synth.spoken[0]);

  clock.advance(1);
  assert.equal(ended, 1, 'watchdog invokes onEnd exactly once even when synth.cancel triggers onerror');
  assert.equal(reader.current, null, 'watchdog clears current utterance');
  assert.equal(synth.cancels, cancelsBefore + 1, 'watchdog cancels stuck utterance');
  assert.equal(clock.activeCount, 0);

  // Late onend after watchdog fired is a no-op
  synth.spoken[0].onend();
  assert.equal(ended, 1);
});

test('scripts without Latin vowels still chatter, and their punctuation sets the mood', () => {
  assert.ok(planPipLine('ピップのこえをききたい').syllables.length >= 5, 'Japanese: not a single blip');
  assert.ok(planPipLine('想听皮普说话吗').syllables.length >= 3, 'Chinese');
  assert.ok(planPipLine('هل تسمعني').syllables.length >= 3, 'Arabic');
  assert.equal(planPipLine('好吗？').mood, 'ask');
  assert.equal(planPipLine('ما هذا؟').mood, 'ask');
  assert.equal(planPipLine('すごい！').mood, 'cheer');
});
