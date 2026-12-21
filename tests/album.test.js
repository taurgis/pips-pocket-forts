import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { SPECIES, stickerFor, stickerSvg, ownedIds, levelsOnPage, chapterOfLevel } from '../src/ui/features/album-art.js';
import { MESSAGES } from '../src/ui/features/album.js';

test('sticker is deterministic per level id', () => {
  for (const id of [1, 7, 42, 200]) {
    assert.deepEqual(stickerFor(id), stickerFor(id));
    assert.equal(stickerSvg(id), stickerSvg(id));
  }
});

test('all campaign stickers are distinct by species, biome and chapter', () => {
  const keys = new Set(LEVELS.map((level) => {
    const s = stickerFor(level.id);
    return `${s.species}|${s.biome}|${s.chapter}`;
  }));
  assert.equal(keys.size, LEVELS.length);
  const art = new Set(LEVELS.map((level) => stickerSvg(level.id)));
  assert.equal(art.size, LEVELS.length);
});

test('ownership derives from the beaten list and ignores junk', () => {
  assert.deepEqual(ownedIds([3, 1, 3, 'x', -2, 9999, 2.5, '5'], 200), [1, 3, 5]);
  assert.deepEqual(ownedIds(undefined, 200), []);
  assert.deepEqual(levelsOnPage(10, 200).length, 20);
  assert.equal(chapterOfLevel(21), 2);
  assert.equal(chapterOfLevel(200), 10);
});

test('SVG is well-formed (balanced tags, no stray attributes) for owned and locked', () => {
  for (const level of LEVELS) {
    for (const locked of [false, true]) {
      const svg = stickerSvg(level.id, { locked });
      assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
      const stack = [];
      for (const match of svg.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
        const [, closing, tag, , selfClose] = match;
        if (selfClose) continue;
        if (closing) assert.equal(stack.pop(), tag, `unbalanced ${tag} in level ${level.id}`);
        else stack.push(tag);
      }
      assert.deepEqual(stack, []);
      assert.ok(!/undefined|NaN|\[object/.test(svg));
      assert.ok(!/<script|on\w+=/i.test(svg));
    }
  }
});

test('all four locales cover every species and UI string', () => {
  const base = Object.keys(MESSAGES.en).sort();
  for (const code of ['nl', 'fr', 'de', 'en']) {
    assert.deepEqual(Object.keys(MESSAGES[code]).sort(), base, code);
    assert.deepEqual(Object.keys(MESSAGES[code].species).sort(), [...SPECIES].sort(), code);
    for (const value of Object.values(MESSAGES[code])) assert.ok(value);
  }
});
