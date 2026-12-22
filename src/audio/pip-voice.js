/**
 * @file Pip's "animalese" voice: short procedural syllable blips instead of
 * speech. Licence-free (pure oscillators), offline, deterministic per string.
 *
 * - `planPipLine(text, mood)` is PURE: text -> list of syllable blips (time,
 *   pitch, formant). Same text + mood => identical plan. Length follows the
 *   text (about one blip per spoken syllable, capped so a long line never drones).
 * - Pitch contour per line: questions rise at the end, cheers bounce upward,
 *   calm statements drift down.
 * - `PipVoiceGate` decides whether a line may play (muted / still talking /
 *   rate limit), so Pip never overlaps with itself or chatters.
 * - `playPipPlan(ctx, destination, plan, at)` renders a plan: per blip 2
 *   oscillators + 1 band-pass filter + 1 gain (<= 3 oscillators alive per blip).
 *
 * AudioManager owns the context and routes the destination into the SFX bus.
 */
import { hashSeed, mulberry32 } from './music/theory.js';

const PIP_MOODS = Object.freeze(['auto', 'ask', 'cheer', 'calm']);
export const MAX_SYLLABLES = 16;
export const MIN_GAP_S = 0.8;       // silence required after a line before the next may start
const BASE_HZ = 470;
const PENTATONIC = [0, 2, 4, 7, 9];
const VOWEL_FORMANT = { a: 850, e: 1750, i: 2300, o: 1000, u: 1250, y: 2000 };
const ACCENTED = { à: 'a', â: 'a', ä: 'a', é: 'e', è: 'e', ê: 'e', ë: 'e', î: 'i', ï: 'i', ô: 'o', ö: 'o', ù: 'u', û: 'u', ü: 'u', œ: 'e' };

/** 'ask' for "?" (also Arabic and full-width), 'cheer' for "!", otherwise 'calm' (explicit moods win). */
export function pipMoodFor(text, mood = 'auto') {
  if (mood !== 'auto' && PIP_MOODS.includes(mood)) return mood;
  const trimmed = String(text || '').trim();
  if (/[?¿؟？]\s*$/.test(trimmed)) return 'ask';
  if (/[!！]+\s*$/.test(trimmed)) return 'cheer';
  return 'calm';
}

/** Semitone offset of the pitch contour at progress p in [0,1]. */
export function contourSemitones(mood, p) {
  if (mood === 'ask') return p < 0.55 ? -0.5 * p : -0.3 + ((p - 0.55) / 0.45) ** 1.5 * 8.5;
  if (mood === 'cheer') return 2.5 + 2.5 * Math.sin(p * Math.PI * 5) * (1 - 0.35 * p) + 3 * p;
  return 1.5 - 4 * p;
}

function vowelsOf(word) {
  const out = [];
  for (const group of word.toLowerCase().match(/[aeiouyàâäéèêëîïôöùûüœ]+/g) || []) {
    const c = group[0];
    out.push(ACCENTED[c] || c);
  }
  if (out.length) return out;
  // Scripts without Latin vowels (Arabic, Hindi, Japanese...): about a blip per two letters.
  return Array.from({ length: Math.ceil(Array.from(word).length / 2) || 1 }, (_, i) => 'aoeiu'[i % 5]);
}

/**
 * Pure plan for one line.
 * @returns {{ mood: string, duration: number, syllables: Array<{at:number,dur:number,freq:number,formant:number,vel:number}> }}
 */
export function planPipLine(text, mood = 'auto') {
  const line = String(text || '').trim();
  const kind = pipMoodFor(line, mood);
  const rng = mulberry32(hashSeed('pip-voice', line, kind));
  const baseHz = BASE_HZ * (0.94 + rng() * 0.12);
  const blips = [];
  for (const word of line.split(/\s+/).filter(Boolean)) {
    const vowels = vowelsOf(word);
    vowels.forEach((vowel, i) => blips.push({ vowel, wordEnd: i === vowels.length - 1 }));
  }
  const used = blips.length > MAX_SYLLABLES
    ? Array.from({ length: MAX_SYLLABLES }, (_, i) => blips[Math.floor(i * blips.length / MAX_SYLLABLES)])
    : blips;
  const syllables = [];
  let at = 0;
  used.forEach((blip, i) => {
    const p = used.length > 1 ? i / (used.length - 1) : 0;
    const step = PENTATONIC[Math.floor(rng() * PENTATONIC.length)];
    const semis = step + contourSemitones(kind, p) * 1.0;
    const freq = Math.max(300, Math.min(1100, baseHz * 2 ** (semis / 12)));
    const dur = 0.085 + rng() * 0.04;
    syllables.push({
      at, dur, freq, formant: VOWEL_FORMANT[blip.vowel] || 1200,
      vel: 0.75 + rng() * 0.25 - (i === used.length - 1 ? 0.15 : 0),
    });
    at += dur + (blip.wordEnd ? 0.07 : 0.025);
  });
  return { mood: kind, duration: at, syllables };
}

/** Decides whether a line may be voiced now: never muted, never overlapping, rate limited. */
export class PipVoiceGate {
  constructor({ minGap = MIN_GAP_S } = {}) {
    this.minGap = minGap;
    this.busyUntil = -Infinity;
    this.lines = 0;
    this.dropped = 0;
  }

  /** @returns the plan to play, or null when the line is dropped. `now` is the audio-clock time. */
  request(text, mood, now, { muted = false } = {}) {
    const line = String(text || '').trim();
    if (muted || line.length < 2 || now < this.busyUntil + this.minGap) {
      if (!muted && line.length >= 2) this.dropped += 1;
      return null;
    }
    const plan = planPipLine(line, mood);
    this.busyUntil = now + plan.duration;
    this.lines += 1;
    return plan;
  }
}

/** Render a plan: per blip 2 oscillators (triangle + soft octave saw) -> band-pass "vowel" -> envelope -> destination. */
export function playPipPlan(ctx, destination, plan, at, peak = 0.3) {
  for (const s of plan.syllables) {
    const start = at + s.at;
    const end = start + s.dur;
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    a.type = 'triangle';
    b.type = 'sawtooth';
    a.frequency.setValueAtTime(s.freq * 0.97, start);
    a.frequency.linearRampToValueAtTime(s.freq * 1.03, end);
    b.frequency.setValueAtTime(s.freq * 2 * 0.97, start);
    b.frequency.linearRampToValueAtTime(s.freq * 2 * 1.03, end);
    b.detune.value = 9;
    filter.type = 'bandpass';
    filter.frequency.value = s.formant;
    filter.Q.value = 3.5;
    const level = peak * s.vel;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.015);
    const octave = ctx.createGain();
    octave.gain.value = 0.3;
    a.connect(filter);
    b.connect(octave);
    octave.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    a.start(start);
    b.start(start);
    a.stop(end + 0.03);
    b.stop(end + 0.03);
  }
}
