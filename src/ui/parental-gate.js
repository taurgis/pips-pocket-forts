/**
 * @file Parental gate: a small, randomised arithmetic question in words.
 *
 * Follows Apple's parental-gate guidance (an adult-level task such as a math
 * problem) and common practice: questions are randomised so they cannot be
 * memorised, shown in words, and wrong answers trigger a calm cooldown.
 * Pure logic; the DOM lives in `ui.js`.
 */

import { numberWords } from './number-words.js';

const GATE_MAX_TRIES = 3;
export const GATE_COOLDOWN_MS = 30000;
/** Longest answer the keypad accepts (sum of two two-digit numbers < 200). */
export const GATE_MAX_DIGITS = 3;

/** Operator words as a grown-up reads a sum aloud ("seven times eight"). */
const TIMES = {
  nl: 'keer', fr: 'fois', de: 'mal', en: 'times', es: 'por', pt: 'vezes', it: 'per', pl: 'razy', ru: 'умножить на',
  tr: 'çarpı', id: 'kali', ar: 'ضرب', hi: 'गुणा', 'zh-Hans': '乘', ja: 'かける', ko: '곱하기',
};
const PLUS = {
  nl: 'plus', fr: 'plus', de: 'plus', en: 'plus', es: 'más', pt: 'mais', it: 'più', pl: 'plus', ru: 'плюс',
  tr: 'artı', id: 'tambah', ar: 'زائد', hi: 'जमा', 'zh-Hans': '加', ja: 'たす', ko: '더하기',
};

/**
 * @typedef {Object} GateChallenge
 * @property {'times'|'plus'} kind - Question style.
 * @property {number} a - First number.
 * @property {number} b - Second number.
 * @property {number} answer - Expected result.
 */

/** @param {() => number} rng @param {number} min @param {number} max */
const between = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

/**
 * Build a random challenge: 7 × 8 or 37 + 48. Never just "type this number":
 * many 7-year-olds can read number words.
 *
 * @param {() => number} [rng] - Random source in [0, 1) (injectable for tests).
 * @returns {GateChallenge}
 */
export function makeChallenge(rng = Math.random) {
  const roll = rng();
  if (roll < 0.5) {
    const a = between(rng, 6, 9);
    const b = between(rng, 6, 9);
    return { kind: 'times', a, b, answer: a * b };
  }
  const a = between(rng, 13, 58);
  const b = between(rng, 13, 58);
  return { kind: 'plus', a, b, answer: a + b };
}

/**
 * The question as words only (no digits), plus the operator word, so that the
 * numbers cannot be copied by a child who has not learned to read them yet.
 *
 * @param {GateChallenge} challenge
 * @param {string} locale
 * @returns {{ words: string, kind: string }}
 */
export function challengeWords(challenge, locale) {
  const a = numberWords(challenge.a, locale);
  const b = numberWords(challenge.b, locale);
  const op = (challenge.kind === 'times' ? TIMES : PLUS)[locale] || (challenge.kind === 'times' ? TIMES.nl : PLUS.nl);
  return { words: `${a} ${op} ${b}`, kind: challenge.kind };
}

/** The zero of each other row of digits a keyboard may type: Arabic, Persian, Hindi, full width. */
const ZEROS = [0x0660, 0x06f0, 0x0966, 0xff10];

/** @param {string} text @returns {string} The same text with those digits as 0 to 9. */
export function toAsciiDigits(text) {
  return String(text).replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\uff10-\uff19]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code - ZEROS.find((zero) => code >= zero && code <= zero + 9));
  });
}

/**
 * Is the typed text the right answer?
 *
 * @param {GateChallenge} challenge
 * @param {string} typed - Digits typed on the keypad.
 * @returns {boolean}
 */
export function isCorrect(challenge, typed) {
  return /^\d{1,3}$/.test(String(typed)) && Number(typed) === challenge.answer;
}

/**
 * @typedef {Object} GateState
 * @property {number} fails - Wrong answers since the last cooldown/success.
 * @property {number} lockedUntil - Epoch ms until which the keypad is locked.
 */

/** @returns {GateState} */
export function createGateState() {
  return { fails: 0, lockedUntil: 0 };
}

/** @param {GateState} state @param {number} now @returns {number} Seconds left (0 when open). */
export function lockSecondsLeft(state, now) {
  return Math.max(0, Math.ceil((state.lockedUntil - now) / 1000));
}

/**
 * Record one attempt. Three wrong answers lock the gate for a short cooldown.
 *
 * @param {GateState} state
 * @param {boolean} ok
 * @param {number} now - Epoch ms.
 * @returns {{ state: GateState, locked: boolean, triesLeft: number }}
 */
export function registerAttempt(state, ok, now) {
  if (ok) return { state: createGateState(), locked: false, triesLeft: GATE_MAX_TRIES };
  const fails = state.fails + 1;
  if (fails >= GATE_MAX_TRIES) {
    return { state: { fails: 0, lockedUntil: now + GATE_COOLDOWN_MS }, locked: true, triesLeft: 0 };
  }
  return { state: { fails, lockedUntil: state.lockedUntil }, locked: false, triesLeft: GATE_MAX_TRIES - fails };
}
