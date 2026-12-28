// A finger never decides by accident: the result card waits, quick taps on what
// has just changed are dropped, and a tap that slid a little still counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSettle, LATEST_MS, QUIET_MS } from '../src/ui/settle.js';
import { guardGhostTaps } from 'pips-engine/ui/base/ghost-taps.js';
import { countSlidTaps } from 'pips-engine/ui/base/slid-taps.js';

/** A finger and a clock: `tap` says whether a tap on the card would count. */
function setupCard() {
  let now = 0;
  let down = () => {};
  const clicks = new Set();
  const settle = createSettle({ addEventListener: (_, listener) => { down = listener; } }, () => now);
  const card = { addEventListener: (_, listener) => clicks.add(listener) };
  let showing = true;
  const tap = (at, landed = at, detail = 1) => {
    now = at;
    down({ timeStamp: landed });
    let counts = true;
    for (const click of clicks) click({ detail, preventDefault() { counts = false; }, stopImmediatePropagation() {} });
    return counts;
  };
  const come = (at) => { now = at; showing = true; settle.come(card, () => showing); };
  return { tap, come, clicks, away: () => { showing = false; } };
}

test('a child who keeps on tapping does not skip the result card, but is not held up for long', () => {
  const { tap, come } = setupCard();
  tap(1);
  come(100);
  for (let at = 230; at < 100 + LATEST_MS; at += 230) assert.equal(tap(at), false, `a tap at ${at} ms`);
  assert.equal(tap(100 + LATEST_MS), true);
});

test('after a moment without taps a tap on the card counts, and a key always does', () => {
  const quiet = setupCard();
  quiet.tap(1000);
  quiet.come(1100);
  assert.equal(quiet.tap(1000 + QUIET_MS), true);
  const keys = setupCard();
  keys.tap(1000);
  keys.come(1100);
  assert.equal(keys.tap(1150, 1150, 0), true);
});

test('a tap from before the card, heard late, does not count', () => {
  const { tap, come } = setupCard();
  come(5000);
  assert.equal(tap(5200, 4900), false);
  assert.equal(tap(6000, 5990), true);
});

test('the guard is on the card once, and lets go of the dialog that takes its place', () => {
  const card = setupCard();
  card.come(100);
  card.tap(4900);
  card.come(5000);
  assert.equal(card.clicks.size, 1);
  assert.equal(card.tap(5100), false);
  card.away();
  assert.equal(card.tap(5200), true);
});

test('the result card is the one that waits', () => {
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const show = ui.slice(ui.indexOf('showResult(data) {'), ui.indexOf('showInstallGuide()'));
  assert.match(show, /this\.settle\.come\(this\.elements\['modal-card'\], \(\) => this\.modalType === 'result'\)/);
});

/** A tap as the page hears it; says whether it still reached anybody. */
function ghostSetup() {
  let click = () => {};
  guardGhostTaps({ addEventListener: (_, listener) => { click = listener; } });
  const button = () => ({ dataset: {}, closest() { return this; } });
  const tap = (target, at, x = 100, y = 100, detail = 1) => {
    let reached = true;
    click({ detail, target, clientX: x, clientY: y, timeStamp: at, preventDefault() { reached = false; }, stopImmediatePropagation() {} });
    return reached;
  };
  return { tap, button };
}

test('quick taps press one button, not the one that comes in its place', () => {
  const { tap, button } = ghostSetup();
  const menu = button();
  const under = button();
  assert.equal(tap(menu, 1000), true);
  assert.equal(tap(under, 1120), false);
  assert.equal(tap(under, 1240), false);
  // A moment later it is meant.
  assert.equal(tap(under, 1800), true);
});

test('the same button, another place and a key are never held back', () => {
  const { tap, button } = ghostSetup();
  const plus = button();
  assert.equal(tap(plus, 1000), true);
  assert.equal(tap(plus, 1100), true);
  assert.equal(tap(button(), 1150, 300, 100), true);
  assert.equal(tap(button(), 1200, 300, 100, 0), true);
});

/** One finger on a button that slides `dx` pixels; returns the clicks said for it. */
function slide(dx, { moved = 0 } = {}) {
  const listeners = {};
  const clicks = [];
  let top = 10;
  const button = {
    disabled: false,
    closest() { return this; },
    getBoundingClientRect: () => ({ top }),
    dispatchEvent: (event) => clicks.push(event),
  };
  const before = globalThis.MouseEvent;
  globalThis.MouseEvent = class { constructor(type, init) { Object.assign(this, { type }, init); } };
  try {
    countSlidTaps({ addEventListener: (name, listener) => { listeners[name] = listener; }, elementFromPoint: () => button });
    const finger = { identifier: 1, clientX: 50, clientY: 20 };
    listeners.touchstart({ changedTouches: [finger], touches: [finger], target: button });
    top += moved;
    listeners.touchend({ changedTouches: [{ ...finger, clientX: 50 + dx }], cancelable: true, preventDefault() {} });
  } finally {
    globalThis.MouseEvent = before;
  }
  return clicks;
}

test('a tap that slid a little still counts, once, as a finger’s click', () => {
  assert.equal(slide(4).length, 0, 'the browser hears this one itself');
  const [click, ...more] = slide(20);
  assert.equal(more.length, 0);
  assert.equal(click.type, 'click');
  assert.equal(click.detail, 1);
  assert.equal(slide(40).length, 0, 'a swipe is no tap');
  assert.equal(slide(20, { moved: 30 }).length, 0, 'a button that scrolled is no tap');
});

test('the game starts both guards before anything else listens', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const boot = main.slice(main.indexOf('async function boot() {'));
  assert.ok(boot.indexOf('guardGhostTaps();') > 0 && boot.indexOf('guardGhostTaps();') < boot.indexOf('new UI('));
  assert.ok(boot.indexOf('countSlidTaps();') > 0 && boot.indexOf('countSlidTaps();') < boot.indexOf('new UI('));
});
