import test from 'node:test';
import assert from 'node:assert/strict';
import { watchButtons } from '../src/ui/button-sound.js';

function tap(button) {
  let listener;
  let presses = 0;
  watchButtons({ addEventListener: (type, fn) => { listener = fn; } }, () => { presses += 1; });
  listener({ target: { closest: () => button } });
  return presses;
}

const button = (selector, extra = {}) => ({ matches: (list) => list.split(', ').includes(selector), ...extra });

test('a button answers a tap, unless it is disabled or has a sound of its own', () => {
  assert.equal(tap(button('#map-back')), 1);
  assert.equal(tap(null), 0);
  assert.equal(tap(button('#map-back', { disabled: true })), 0);
  for (const own of ['#game-sound', '#sound-switch', '.line-read', '.gate-card button']) assert.equal(tap(button(own)), 0, own);
});
