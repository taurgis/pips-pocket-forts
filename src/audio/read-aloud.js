// SPDX-License-Identifier: MIT
/**
 * @file Per-line read-aloud through the device's own `speechSynthesis` voices.
 *
 * Why live synthesis: it needs no shipped recordings (no redistribution of OS
 * voice output) and works offline on iOS when a local voice exists. It is a
 * progressive enhancement: with no matching voice nothing is spoken and the
 * caller falls back silently (a toast). See docs/research/pip-voice-read-aloud.md.
 */

/** Region preference per UI locale (first match wins), e.g. a Belgian child gets nl-BE if present. */
const REGION_ORDER = {
  nl: ['nl-BE', 'nl-NL', 'nl'],
  fr: ['fr-FR', 'fr-BE', 'fr-CA', 'fr'],
  de: ['de-DE', 'de-AT', 'de-CH', 'de'],
  en: ['en-GB', 'en-US', 'en-AU', 'en-IE', 'en'],
  es: ['es-ES', 'es-MX', 'es-US', 'es'],
  pt: ['pt-BR', 'pt-PT', 'pt'],
  it: ['it-IT', 'it'],
  pl: ['pl-PL', 'pl'],
  tr: ['tr-TR', 'tr'],
  id: ['id-ID', 'id'],
  ru: ['ru-RU', 'ru'],
  ar: ['ar-SA', 'ar-001', 'ar-EG', 'ar'],
  hi: ['hi-IN', 'hi'],
  // Simplified Chinese text: Mandarin (mainland) first, Taiwan Mandarin next, Cantonese last.
  zh: ['zh-CN', 'zh-TW', 'zh-HK', 'zh'],
  ja: ['ja-JP', 'ja'],
  ko: ['ko-KR', 'ko'],
};

export const READ_RATE = 0.85;   // slower than normal for early readers
const READ_PITCH = 1.08;
const MAX_READ_CHARS = 400;

const normTag = (lang) => String(lang || '').replace('_', '-').toLowerCase();

/**
 * Best voice for a locale or null. Skips nameless voices (iOS 14 bug), other
 * languages, and prefers on-device (`localService`) voices, then region order.
 */
export function pickVoice(voices, locale) {
  const prefix = String(locale || '').toLowerCase().slice(0, 2);
  const order = (REGION_ORDER[prefix] || [prefix]).map((tag) => tag.toLowerCase());
  const candidates = Array.from(voices || []).filter((voice) => voice && voice.name
    && (normTag(voice.lang) === prefix || normTag(voice.lang).startsWith(`${prefix}-`)));
  let best = null;
  let bestScore = -1;
  for (const voice of candidates) {
    const rank = order.indexOf(normTag(voice.lang));
    const score = (voice.localService ? 100 : 0) + (rank < 0 ? 0 : 50 - rank * 10);
    if (score > bestScore) { best = voice; bestScore = score; }
  }
  return best;
}

/** One reader: speaks one line at a time, cancels the previous one. */
export class LineReader {
  /** @param {{ synth?: object, Utterance?: Function }} [env] injectable for tests */
  constructor({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance } = {}) {
    this.synth = synth || null;
    this.Utterance = Utterance || null;
    this.current = null;
  }

  get supported() { return Boolean(this.synth && this.Utterance); }

  /**
   * Can a line in `locale` be spoken? False without speechSynthesis or when the
   * device lists voices but none for this language. An empty voice list means
   * "not loaded yet" (Chrome/Safari fill it asynchronously), so we stay hopeful
   * and re-check on `voiceschanged`.
   *
   * @param {string} locale
   * @returns {boolean}
   */
  canSpeak(locale) {
    if (!this.supported) return false;
    let voices = [];
    try { voices = this.synth.getVoices() || []; } catch { return false; }
    return voices.length === 0 || Boolean(pickVoice(voices, locale));
  }

  /** Call `handler` when the device's voice list changes (voices load lazily). */
  onVoicesChanged(handler) {
    try { this.synth?.addEventListener?.('voiceschanged', handler); } catch { /* ignore */ }
  }

  voiceFor(locale) {
    try { return pickVoice(this.synth.getVoices(), locale); } catch { return null; }
  }

  /**
   * @param {string} text
   * @param {string} locale UI locale id (see src/ui/locale-list.js)
   * @param {{ onEnd?: () => void }} [hooks]
   * @returns {boolean} true when speech was handed to the browser
   */
  speak(text, locale, { onEnd = null } = {}) {
    this.cancel();
    const line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_READ_CHARS);
    if (!line || !this.supported) return false;
    const voice = this.voiceFor(locale);
    if (!voice) return false;
    try {
      const utterance = new this.Utterance(line);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = READ_RATE;
      utterance.pitch = READ_PITCH;
      utterance.volume = 1;
      const done = () => { if (this.current !== utterance) return; this.current = null; onEnd?.(); };
      utterance.onend = done;
      utterance.onerror = done;
      this.current = utterance;
      this.synth.speak(utterance);
      return true;
    } catch {
      this.current = null;
      return false;
    }
  }

  /** Stops speech; a cancelled line's onEnd is NOT called (the caller restores state itself). */
  cancel() {
    this.current = null;
    try { this.synth?.cancel(); } catch { /* ignore */ }
  }
}
