import test from 'node:test';
import assert from 'node:assert/strict';
import { numberWords } from 'pips-engine/i18n/number-words.js';
import {
  makeChallenge, challengeWords, isCorrect, createGateState, registerAttempt, lockSecondsLeft,
  GATE_COOLDOWN_MS, GATE_MAX_DIGITS,
  toAsciiDigits,
} from 'pips-engine/ui/base/parental-gate.js';
import { pickLoseTip } from '../src/ui/lose-tip.js';
import {
  localDay, rollDay, addPlayTime, limitReached, registerIsland, restKind, grantExtraTime, minutesToday,
} from '../src/platform/play-limits.js';

test('number words are right in all four languages', () => {
  const cases = {
    nl: { 7: 'zeven', 21: 'eenentwintig', 22: 'tweeëntwintig', 42: 'tweeënveertig', 99: 'negenennegentig' },
    fr: { 21: 'vingt et un', 42: 'quarante-deux', 71: 'soixante et onze', 80: 'quatre-vingts', 97: 'quatre-vingt-dix-sept' },
    de: { 1: 'eins', 21: 'einundzwanzig', 42: 'zweiundvierzig', 30: 'dreißig' },
    en: { 13: 'thirteen', 42: 'forty-two', 90: 'ninety' },
  };
  for (const [locale, table] of Object.entries(cases)) {
    for (const [n, words] of Object.entries(table)) assert.equal(numberWords(Number(n), locale), words, `${locale} ${n}`);
  }
  for (const locale of ['nl', 'fr', 'de', 'en']) {
    const all = Array.from({ length: 100 }, (_, n) => numberWords(n, locale));
    assert.equal(new Set(all).size, 100, `${locale} words unique`);
    assert.ok(all.every((w) => w && !/undefined/.test(w)));
  }
});

test('challenges are randomised, solvable, within keypad length and shown without digits', () => {
  const kinds = new Set();
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const c = makeChallenge();
    kinds.add(c.kind);
    seen.add(`${c.kind}${c.a}${c.b}`);
    assert.ok(String(c.answer).length <= GATE_MAX_DIGITS);
    if (c.kind === 'times') assert.equal(c.answer, c.a * c.b);
    if (c.kind === 'plus') assert.equal(c.answer, c.a + c.b);
    assert.ok(isCorrect(c, String(c.answer)));
    assert.ok(!isCorrect(c, String(c.answer + 1)));
    for (const locale of ['nl', 'fr', 'de', 'en']) assert.doesNotMatch(challengeWords(c, locale).words, /\d/);
  }
  assert.deepEqual([...kinds].sort(), ['plus', 'times'], 'never a number a child could simply copy');
  assert.ok(seen.size > 50);
  assert.equal(challengeWords({ kind: 'times', a: 7, b: 8, answer: 56 }, 'nl').words, 'zeven keer acht');
  assert.equal(isCorrect({ answer: 56 }, ''), false);
  assert.equal(isCorrect({ answer: 56 }, '5e1'), false);
});

test('a keyboard with its own digits can answer the sum', () => {
  assert.equal(toAsciiDigits('٤٩'), '49');
  assert.equal(toAsciiDigits('۴९７'), '497');
  assert.equal(toAsciiDigits('a'), 'a');
});

test('three wrong answers lock the gate for a calm cooldown', () => {
  let state = createGateState();
  let r = registerAttempt(state, false, 1000);
  assert.equal(r.triesLeft, 2); state = r.state;
  r = registerAttempt(state, false, 1000); assert.equal(r.triesLeft, 1); state = r.state;
  r = registerAttempt(state, false, 1000);
  assert.ok(r.locked);
  assert.equal(lockSecondsLeft(r.state, 1000), GATE_COOLDOWN_MS / 1000);
  assert.equal(lockSecondsLeft(r.state, 1000 + GATE_COOLDOWN_MS), 0);
  assert.equal(registerAttempt(r.state, true, 5000).state.fails, 0);
});

test('lose tip never blames and is chosen from battle stats', () => {
  assert.equal(pickLoseTip({ captures: 0 }).id, 'start');
  assert.equal(pickLoseTip({ captures: 2, towersLost: 3 }).id, 'defend');
  assert.equal(pickLoseTip({ captures: 2, towersLost: 0, time: 200 }).id, 'patient');
  assert.equal(pickLoseTip({ captures: 2, towersLost: 1, time: 60 }).id, 'small');
});

test('play time is per local day, capped per tick and never cuts mid-battle', () => {
  const store = { parental: { limitMin: 15, breakEvery: 3 } };
  const day1 = new Date(2026, 11, 21, 10, 0, 0);
  assert.equal(localDay(day1), '2026-12-21');
  assert.equal(limitReached(store, day1), false);
  let crossed = false;
  for (let i = 0; i < 900; i += 1) crossed = addPlayTime(store, 1, day1) || crossed;
  assert.ok(crossed);
  assert.equal(minutesToday(store, day1), 15);
  assert.equal(limitReached(store, day1), true);
  assert.equal(restKind(store, day1), 'limit');
  grantExtraTime(store, day1);
  assert.equal(limitReached(store, day1), false);
  // A new local day starts fresh.
  const day2 = new Date(2026, 11, 22, 8, 0, 0);
  assert.equal(limitReached(store, day2), false);
  assert.equal(rollDay(store, day2).seconds, 0);
  // A frozen tab cannot book a huge dt.
  addPlayTime(store, 9999, day2);
  assert.equal(store.playToday.seconds, 5);
});

test('extra time is a full 15 minutes, also after a long island ran past the limit', () => {
  const store = { parental: { limitMin: 15, breakEvery: 0 } };
  const now = new Date(2026, 11, 21, 10, 0, 0);
  rollDay(store, now).seconds = 33 * 60 + 20;
  grantExtraTime(store, now);
  assert.equal(limitReached(store, now), false);
  store.playToday.seconds += 15 * 60 - 1;
  assert.equal(limitReached(store, now), false);
});

test('break reminder fires every N islands and then resets', () => {
  const store = { parental: { limitMin: 0, breakEvery: 3 } };
  const now = new Date(2026, 11, 21, 10, 0, 0);
  registerIsland(store, now); registerIsland(store, now);
  assert.equal(restKind(store, now), null);
  registerIsland(store, now);
  assert.equal(restKind(store, now), 'break');
  assert.equal(restKind(store, now), null);
  store.parental.breakEvery = 0;
  for (let i = 0; i < 9; i += 1) registerIsland(store, now);
  assert.equal(restKind(store, now), null);
});
