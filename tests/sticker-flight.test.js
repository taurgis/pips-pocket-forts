// GF6: a new sticker flies small into Pip's book, one at a time, and never
// lies over the island with words. The win is left to the forts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStickerFlight, FLIGHT } from '../src/ui/features/album-flight.js';
import { createCheer, cheerOrder, CHEER_SPREAD } from '../src/render/board/cheer.js';

function element() {
  const classes = new Set();
  return {
    style: {}, hidden: false, textContent: '', innerHTML: '', children: [], offsetWidth: 0,
    set className(value) { classes.clear(); for (const name of value.split(' ')) if (name) classes.add(name); },
    get className() { return [...classes].join(' '); },
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
    setAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    getBoundingClientRect: () => ({ left: 300, top: 96, width: 60, height: 60 }),
    remove() {},
  };
}

function setup({ calm = false } = {}) {
  globalThis.document = { createElement: element };
  globalThis.window = { innerWidth: 375, innerHeight: 667 };
  const layer = element();
  const flight = createStickerFlight({
    layer, fortScreen: () => ({ x: 100, y: 400, visible: true }), calmMotion: () => calm,
    art: (id) => `<svg data-id="${id}"></svg>`, label: (id) => `New sticker! ${id}`, bookIcon: '<svg></svg>',
  });
  const parts = () => ({ book: layer.children[0], flyer: layer.children[1], status: layer.children[2] });
  return { flight, parts };
}

const at = (flyer) => [flyer.style.transform, flyer.children[0].style.transform];

test.afterEach(() => { delete globalThis.document; delete globalThis.window; });

test('a sticker appears above its fort, flies to the book and leaves', () => {
  const { flight, parts } = setup();
  flight.add('bridge', 'n1');
  flight.update(0.016);
  const { book, flyer, status } = parts();
  assert.equal(flyer.hidden, false);
  assert.deepEqual(at(flyer), ['translateX(100px)', 'translateY(344px)']);
  assert.equal(status.textContent, 'New sticker! bridge', 'a screen reader still hears which one');
  flight.update(FLIGHT.lift);
  assert.deepEqual(at(flyer), ['translateX(330px)', 'translateY(126px)']);
  flight.update(FLIGHT.fly);
  assert.ok(book.classList.contains('is-full'));
  flight.update(FLIGHT.rest);
  flight.update(FLIGHT.fade);
  assert.equal(flyer.hidden, true);
  assert.equal(book.hidden, true);
  assert.equal(flight.busy, false);
});

test('one at a time: the next sticker waits for the one under way', () => {
  const { flight, parts } = setup();
  flight.add('first', 'n1');
  flight.add('double', 'n2');
  flight.update(0.016);
  const { status, flyer } = parts();
  assert.match(status.textContent, /first/);
  for (const seconds of [FLIGHT.lift, FLIGHT.fly, FLIGHT.rest]) flight.update(seconds);
  assert.match(status.textContent, /first/);
  flight.update(FLIGHT.fade);
  assert.match(status.textContent, /double/);
  assert.equal(flyer.hidden, false);
});

test('calm motion: no flight, the sticker shows on the book and goes', () => {
  const { flight, parts } = setup({ calm: true });
  flight.add('clash', 'n1');
  flight.update(0.016);
  const { book, flyer } = parts();
  assert.deepEqual(at(flyer), ['translateX(330px)', 'translateY(126px)']);
  assert.ok(book.classList.contains('is-full'));
  flight.update(FLIGHT.calmRest);
  flight.update(FLIGHT.fade);
  assert.equal(book.hidden, true);
});

test('clear takes the sticker and the waiting ones off at once', () => {
  const { flight, parts } = setup();
  flight.add('first', 'n1');
  flight.add('double', 'n2');
  flight.update(0.016);
  flight.clear();
  const { book, flyer } = parts();
  assert.equal(book.hidden, true);
  assert.equal(flyer.hidden, true);
  assert.equal(flight.busy, false);
  flight.update(1);
  assert.equal(flyer.hidden, true);
});

test('the win is cheered by the child\'s forts, from the last one taken outwards, within its second', () => {
  const towers = [
    { id: 'home', owner: 'player' }, { id: 'near', owner: 'player' },
    { id: 'last', owner: 'player' }, { id: 'grey', owner: 'neutral' },
  ];
  const positions = new Map([['home', { x: 0, z: 0 }], ['near', { x: 8, z: 0 }], ['last', { x: 10, z: 0 }], ['grey', { x: 9, z: 0 }]]);
  const order = cheerOrder(towers, positions, 'last');
  assert.deepEqual(order, ['last', 'near', 'home']);

  const hopped = [];
  const cheer = createCheer((id) => hopped.push(id));
  cheer.start(order);
  cheer.update(0.016);
  assert.deepEqual(hopped, ['last'], 'one after another, not all at once');
  cheer.update(CHEER_SPREAD);
  assert.deepEqual(hopped, order);

  const many = Array.from({ length: 12 }, (_, i) => `f${i}`);
  hopped.length = 0;
  cheer.start(many);
  for (let i = 0; i < 50; i++) cheer.update(1 / 60);
  assert.equal(hopped.length, 12, 'a long row still fits before the card');
  cheer.start(many);
  cheer.clear();
  hopped.length = 0;
  cheer.update(1);
  assert.equal(hopped.length, 0);
});
