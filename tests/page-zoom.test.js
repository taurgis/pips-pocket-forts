// Nothing in a match may zoom the page, and a page that is zoomed already must be able to get out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPageZoomed, watchPageZoom } from '../src/platform/page-zoom.js';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
/** The touch-action that the rules for `selector` set. */
const touchAction = (selector) => css.split('\n')
  .filter((line) => line.includes('{') && line.slice(0, line.indexOf('{')).split(',').map((s) => s.trim()).includes(selector))
  .map((line) => line.match(/touch-action:\s*([a-z-]+)/)?.[1])
  .filter(Boolean)
  .at(-1);

const GAME = "body[data-screen='game']";

test('in a match no button, badge or toast lets two fingers zoom the page', () => {
  for (const what of ['button', '#feature-layer *', '.toast', '.update-banner', '.game-hud', '.game-bottom', '#camera-controls']) {
    assert.equal(touchAction(`${GAME} ${what}`), 'none', what);
  }
});

test('cards over the island still scroll', () => {
  assert.equal(touchAction(`${GAME} .modal`), 'pan-y');
  assert.equal(touchAction(`${GAME} .modal *`), 'pan-y');
});

test('a zoomed page can zoom out again in a match, over the board and every button', () => {
  assert.equal(touchAction(`${GAME}.is-zoomed *`), 'pinch-zoom');
  assert.equal(touchAction(`${GAME}.is-zoomed .modal *`), 'manipulation');
});

test('the zoom of the page is seen and marked on the body', () => {
  const classes = new Set();
  let onResize = null;
  const win = {
    visualViewport: { scale: 1, addEventListener: (type, fn) => { if (type === 'resize') onResize = fn; } },
    document: { body: { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } } },
  };
  watchPageZoom(win);
  assert.equal(classes.has('is-zoomed'), false);
  win.visualViewport.scale = 3;
  onResize();
  assert.equal(classes.has('is-zoomed'), true);
  win.visualViewport.scale = 1.0000001;
  onResize();
  assert.equal(classes.has('is-zoomed'), false);
  assert.equal(isPageZoomed({}), false);
});
