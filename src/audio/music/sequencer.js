// SPDX-License-Identifier: MIT
// Lookahead step sequencer ("A Tale of Two Clocks"): a JS timer wakes every
// ~50 ms, and everything due in the next LOOKAHEAD_S of *audio-clock* time is
// scheduled with exact start times. Pure: Web Audio is only reached through the
// onStep callback, so timing math is testable in node.

export const SCHEDULER_INTERVAL_MS = 50;
export const LOOKAHEAD_S = 0.25;
export const RESYNC_AFTER_S = 0.5;

export function createSequencer(startTime = 0) {
  return { step: 0, nextTime: startTime };
}

/** Seconds per 16th-note step at `bpm`. */
export const stepSecondsFor = (bpm) => 60 / bpm / 4;

/**
 * One scheduler tick. Calls onStep(step, time) for every step that starts inside
 * [now, now + lookahead), advancing by stepSeconds() after each (so the tempo may
 * change on a bar line). Hidden / not-running / muted sequencers schedule nothing
 * and are left untouched; one that fell > resyncAfter behind (page hidden, OS
 * suspend) resyncs to now + resyncLead instead of firing a catch-up burst.
 * Returns 'skipped' | 'resynced' | 'scheduled'.
 */
export function advanceSequencer(seq, now, {
  onStep, stepSeconds, lookahead = LOOKAHEAD_S, hidden = false, running = true, muted = false,
  resyncAfter = RESYNC_AFTER_S, resyncLead = 0.06,
}) {
  if (hidden || !running || muted) return 'skipped';
  let action = 'scheduled';
  if (!seq.nextTime || seq.nextTime < now - resyncAfter) {
    seq.nextTime = now + resyncLead;
    action = 'resynced';
  }
  while (seq.nextTime < now + lookahead) {
    const time = seq.nextTime;
    const step = seq.step;
    onStep(step, time);
    seq.step = step + 1;
    seq.nextTime = time + stepSeconds();
  }
  return action;
}

/** Bounded polyphony: counts voices still sounding at `at`; refuses when over the cap. */
export class VoiceBudget {
  constructor(cap, bonus = 3) {
    this.cap = cap;
    this.bonus = bonus; // extra headroom for priority voices (melody, bass, SFX accents)
    this.ends = [];
    this.denied = 0;
  }

  /** Reserve a voice sounding over [at, end]. Returns false (voice must be skipped) when full. */
  acquire(at, end, priority = false) {
    const ends = this.ends;
    let live = 0;
    let write = 0;
    for (let i = 0; i < ends.length; i++) {
      if (ends[i] > at) { ends[write++] = ends[i]; live++; }
    }
    ends.length = write;
    if (live >= this.cap + (priority ? this.bonus : 0)) { this.denied++; return false; }
    ends.push(end);
    return true;
  }
}
