import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream } from '../src/core/simulation.js';

function el() {
  const classes = new Set();
  return {
    style: {}, children: [],
    classList: {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
      toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
    },
    set className(value) { this.name = value; },
    get className() { return this.name; },
    setAttribute() {}, remove() {},
    addEventListener(type, handler) { this[`on${type}`] = handler; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
  };
}

test('the paw first rings only the fort to look at, and shows the move on the next tap', async () => {
  const before = globalThis.document;
  globalThis.document = { createElement: el, createElementNS: el, head: el(), getElementById: () => null, activeElement: null };
  try {
    const { createFeature } = await import('../src/ui/features/hint-paw.js');
    const fort = (id, owner, troops) => ({ id, owner, troops, x: 0, y: 0 });
    const game = createGame({ id: 1, chapter: 0, towers: [fort('a', 'player', 20), fort('b', 'neutral', 5)], links: [['a', 'b']] });
    const layer = el();
    const paw = createFeature({
      layer, t: (key) => key, calmMotion: () => false, getGame: () => game,
      fortScreen: () => ({ x: 1, y: 1, visible: true }),
    });
    const [svg, ringFrom, ringTo, button, line] = layer.children;
    const shown = () => [line.textContent, svg.classList.contains('is-on'), ringFrom.classList.contains('is-on'), ringTo.classList.contains('is-on'), button.classList.contains('is-on')];
    paw.onEvent('levelStart', { level: { id: 1 } });
    paw.onEvent('idle', { seconds: 20 });
    button.onclick();
    assert.deepEqual(shown(), ['features.hintPaw.look', false, false, true, true]);
    button.onclick();
    assert.deepEqual(shown(), ['features.hintPaw.move', true, true, true, false]);
    // A move of the child's own starts the two steps again.
    toggleStream(game, 'a', 'b', 'player');
    toggleStream(game, 'a', 'b', 'player');
    paw.onEvent('stream', { owner: 'player', action: 'opened' });
    paw.onEvent('idle', { seconds: 20 });
    button.onclick();
    assert.equal(line.textContent, 'features.hintPaw.look');
  } finally {
    globalThis.document = before;
  }
});
