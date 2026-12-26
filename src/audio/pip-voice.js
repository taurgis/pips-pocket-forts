// Pip's voice is the shared engine's. Pocket Forts plays him softer, under its own mix, and
// counts the lines said and dropped for AudioManager.getStats().

import { PipVoiceGate as Gate, playPipPlan as playShared } from 'pips-engine/audio/pip-voice.js';

export {
  planPipLine, pipMoodFor, contourSemitones, MAX_SYLLABLES, MIN_GAP_S,
} from 'pips-engine/audio/pip-voice.js';

const PEAK = 0.3;

export class PipVoiceGate extends Gate {
  /** @param {{ minGap?: number }} [options] */
  constructor(options) {
    super(options);
    this.lines = 0;
    this.dropped = 0;
  }

  /** @returns the plan to play, or null when the line is dropped. `now` is the audio-clock time. */
  request(text, mood, now, { muted = false } = {}) {
    if (muted) return null;
    const plan = super.request(text, mood, now);
    if (plan) this.lines += 1;
    else if (String(text || '').trim().length >= 2) this.dropped += 1;
    return plan;
  }
}

export const playPipPlan = (ctx, destination, plan, at, peak = PEAK) => playShared(ctx, destination, plan, at, peak);
