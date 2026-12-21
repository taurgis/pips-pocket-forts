// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmoteLimiter } from '../src/ui/features/emotes-logic.js';

function make(options) {
  const log = [];
  const limiter = createEmoteLimiter({
    onShow: (slot, id, kind) => log.push(['show', slot, id, kind]),
    onHide: (slot) => log.push(['hide', slot]),
  }, options);
  return { limiter, log };
}

test('max 2 at once, third is dropped', () => {
  const { limiter } = make({ minGap: 0 });
  assert.equal(limiter.request('a', 'heart', 0), 0);
  assert.equal(limiter.request('b', 'heart', 0.1), 1);
  assert.equal(limiter.request('c', 'heart', 0.2), -1);
  assert.equal(limiter.active, 2);
});

test('emotes expire after 1.5 s and free their slot', () => {
  const { limiter, log } = make({ minGap: 0 });
  limiter.request('a', 'star', 0);
  limiter.tick(1.4);
  assert.equal(limiter.active, 1);
  limiter.tick(1.5);
  assert.equal(limiter.active, 0);
  assert.deepEqual(log.at(-1), ['hide', 0]);
  assert.equal(limiter.request('b', 'star', 1.6), 0);
});

test('minimum gap between new emotes and per-fort cooldown', () => {
  const { limiter } = make();
  assert.equal(limiter.request('a', 'star', 0), 0);
  assert.equal(limiter.request('b', 'star', 0.1), -1, 'gap');
  assert.equal(limiter.request('b', 'star', 0.4), 1);
  limiter.tick(2);
  assert.equal(limiter.request('a', 'heart', 2), -1, 'same fort cooldown');
  assert.equal(limiter.request('a', 'heart', 2.6), 0);
});

test('a star evicts a heart when full; a heart never evicts', () => {
  const { limiter } = make({ minGap: 0 });
  limiter.request('a', 'heart', 0);
  limiter.request('b', 'star', 0);
  assert.equal(limiter.request('c', 'heart', 0.1), -1);
  assert.equal(limiter.request('d', 'star', 0.1), 0, 'took the heart slot');
  assert.equal(limiter.slots[0].id, 'd');
  assert.equal(limiter.request('e', 'star', 0.2), -1, 'two stars: nothing to evict');
});

test('clear hides everything and resets cooldowns', () => {
  const { limiter } = make();
  limiter.request('a', 'star', 0);
  limiter.clear();
  assert.equal(limiter.active, 0);
  assert.equal(limiter.request('a', 'star', 0.01), 0);
});
