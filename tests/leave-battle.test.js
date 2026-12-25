/** A half-played battle is not thrown away by one tap: there is a question first. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UI } from '../src/ui/ui.js';

/** Just enough of the screen for `unlessLost`: what it opens, and what it asks the game. */
function screen({ played, open = null }) {
  const seen = [];
  return {
    seen,
    modalType: open,
    callbacks: { halfPlayed: () => played },
    goto: (type, data) => seen.push(['goto', type, data]),
    openModal: (type, data) => seen.push(['open', type, data]),
  };
}

test('with nothing played yet, leaving goes at once', () => {
  const at = screen({ played: false, open: 'pause' });
  let gone = 0;
  UI.prototype.unlessLost.call(at, 'restart', () => { gone += 1; });
  assert.equal(gone, 1);
  assert.deepEqual(at.seen, []);
});

test('a half-played battle is asked about first, and back leads to the pause card', () => {
  const at = screen({ played: true, open: 'pause' });
  let gone = 0;
  UI.prototype.unlessLost.call(at, 'menu', () => { gone += 1; });
  assert.equal(gone, 0);
  const [[how, type, data]] = at.seen;
  assert.deepEqual([how, type, data.kind, data.back.type], ['goto', 'leave', 'menu', 'pause']);
});

test('from the island map the question opens over the map', () => {
  const at = screen({ played: true });
  UI.prototype.unlessLost.call(at, 'island', () => {});
  const [[how, type, data]] = at.seen;
  assert.deepEqual([how, type, data.kind, data.back], ['open', 'leave', 'island', null]);
});

test('the three ways out of a battle go through the question, and the game counts a move of the child as played', () => {
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  for (const kind of ['restart', 'menu', 'island']) assert.ok(ui.includes(`this.unlessLost('${kind}'`), kind);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /event\.owner === 'player' && event\.action === 'opened'\) battlePlayed = true/);
  assert.match(main, /battlePlayed = false;/);
});
