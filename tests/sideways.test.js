import test from 'node:test';
import assert from 'node:assert/strict';
import { isSideways } from 'pips-engine/platform/sideways.js';

const view = (width, height, screenWidth, screenHeight, coarse = true) => ({ coarse, width, height, screenWidth, screenHeight });

test('a phone on its side, with the screen as iOS or as Android gives it', () => {
  assert.equal(isSideways(view(750, 342, 390, 844)), true);
  assert.equal(isSideways(view(800, 312, 800, 360)), true);
});

test('a phone that is upright, also with a keyboard that leaves the page low', () => {
  assert.equal(isSideways(view(390, 664, 390, 844)), false);
  assert.equal(isSideways(view(390, 330, 390, 844)), false);
});

test('a tablet keeps both ways up, also when the browser leaves a low page', () => {
  assert.equal(isSideways(view(1024, 521, 768, 1024)), false);
  assert.equal(isSideways(view(1133, 590, 744, 1133)), false);
  assert.equal(isSideways(view(960, 520, 960, 600)), false);
});

test('a low window on a computer is no phone', () => {
  assert.equal(isSideways(view(900, 400, 1920, 1080, false)), false);
  assert.equal(isSideways(view(500, 300, 500, 300, false)), false);
});
