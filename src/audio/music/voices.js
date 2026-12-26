// The voices and the little effects of the shared engine, and the kick drum that only the
// drums of the islands' own themes play.

import {
  playVoice as playShared, soundingLength as sharedLength,
} from 'pips-engine/audio/music/voices.js';

export { playWhoosh, playPop, playGlide } from 'pips-engine/audio/music/voices.js';

const FLOOR = 0.0001;
const KICK_S = 0.25;

/** Soft kick: sine thump with a quick pitch drop. */
function kick(ctx, dest, at, vel) {
  const end = at + 0.22;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = 120;
  o.start(at);
  o.stop(end + 0.03);
  o.frequency.exponentialRampToValueAtTime(46, at + 0.14);
  const g = ctx.createGain();
  g.gain.setValueAtTime(FLOOR, at);
  g.gain.linearRampToValueAtTime(Math.max(FLOOR * 2, vel * 0.5), at + 0.004);
  g.gain.exponentialRampToValueAtTime(FLOOR, end);
  o.connect(g);
  g.connect(dest);
}

/** As the engine's playVoice, with `kick`. */
export function playVoice(ctx, name, dest, freq, at, dur, vel, variation) {
  if (name !== 'kick') return playShared(ctx, name, dest, freq, at, dur, vel, variation);
  kick(ctx, dest, at, vel);
  return KICK_S;
}

/** Upper bound of how long a voice stays audible (used by VoiceBudget). */
export const soundingLength = (name, dur) => (name === 'kick' ? KICK_S : sharedLength(name, dur));
