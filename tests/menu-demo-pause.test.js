import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMenuDemoState,
  setMenuDemoPaused,
  syncMenuDemoCalmMotion,
  shouldStepMenuDemo,
} from '../src/ui/menu-demo-state.js';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('menu demo starts paused when calmMotion is active and running otherwise', () => {
  const calmState = createMenuDemoState(true);
  assert.equal(calmState.paused, true);
  assert.equal(shouldStepMenuDemo(calmState, { screenState: 'menu', modalPaused: false }), false);

  const normalState = createMenuDemoState(false);
  assert.equal(normalState.paused, false);
  assert.equal(shouldStepMenuDemo(normalState, { screenState: 'menu', modalPaused: false }), true);
});

test('demo step guard halts simulation and island switching when paused, in modal, or off-menu', () => {
  const demoState = createMenuDemoState(false);

  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'menu', modalPaused: false }), true);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'menu', modalPaused: true }), false);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'map', modalPaused: false }), false);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'game', modalPaused: false }), false);

  setMenuDemoPaused(demoState, true);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'menu', modalPaused: false }), false);

  setMenuDemoPaused(demoState, false);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'menu', modalPaused: false }), true);
});

test('pausing during an active island cross-fade cancels the pending fade', () => {
  const demoState = createMenuDemoState(false);
  demoState.demoSwitch = { hold: 0.4, fading: true };

  const res = setMenuDemoPaused(demoState, true);
  assert.equal(res.paused, true);
  assert.equal(res.clearedFade, true);
  assert.equal(demoState.demoSwitch, null);
});

test('enabling calmMotion pauses the demo and clears any active fade', () => {
  const demoState = createMenuDemoState(false);
  demoState.demoSwitch = { hold: 0.3, fading: true };

  const res = syncMenuDemoCalmMotion(demoState, true);
  assert.equal(res.paused, true);
  assert.equal(res.clearedFade, true);
  assert.equal(demoState.demoSwitch, null);
  assert.equal(shouldStepMenuDemo(demoState, { screenState: 'menu', modalPaused: false }), false);
});

test('main menu markup, UI controller, and frame loop wire #menu-demo-pause cleanly', () => {
  assert.match(indexHtml, /<button id="menu-demo-pause" class="icon-button" type="button"[^>]*aria-pressed="false"[^>]*><svg class="icon" aria-hidden="true"><use href="#icon-pause"\/><\/svg><\/button>/);
  assert.match(uiSource, /on\('menu-demo-pause', 'click', \(\) => this\.callbacks\.onToggleDemoPause\?\.\(\)\)/);
  assert.match(uiSource, /setDemoPaused\(paused\)/);
  assert.match(uiSource, /this\.demoPaused \? '#icon-play' : '#icon-pause'/);
  assert.match(mainSource, /onToggleDemoPause:/);
  assert.match(mainSource, /board\.update\(demoRunning \? dt : 0, menuDemo\.elapsed, demo, \{\}, demoView\)/);
});
