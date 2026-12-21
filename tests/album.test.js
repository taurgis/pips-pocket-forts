// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATS, FEAT_IDS, FEAT_GROUPS } from '../src/core/sticker-feats.js';
import {
  SPECIES, ANIMALS, DOGS, HINT_ICONS, stickerFor, stickerSvg, ownedFeats, featsOnPage, pagesFor, pageOfFeat, groupOfPage,
} from '../src/ui/features/album-art.js';
import { MESSAGES } from '../src/ui/features/album.js';

test('every feat has its own deterministic sticker', () => {
  for (const id of FEAT_IDS) {
    assert.deepEqual(stickerFor(id), stickerFor(id));
    assert.equal(stickerSvg(id), stickerSvg(id));
    assert.ok(SPECIES.includes(stickerFor(id).species), id);
  }
  const art = new Set(FEAT_IDS.map((id) => stickerSvg(id)));
  assert.equal(art.size, FEAT_IDS.length, 'all stickers look different');
  const silhouettes = new Set(FEAT_IDS.map((id) => stickerSvg(id, { locked: true })));
  assert.ok(silhouettes.size >= 15, 'silhouettes are the animal only, so they repeat per animal but still vary');
  const combos = new Set(FEAT_IDS.map((id) => `${stickerFor(id).species}|${id}`));
  assert.equal(combos.size, FEAT_IDS.length);
});

test('dogs are prominent: at least 5 breeds, at least 10 dog stickers', () => {
  assert.ok(DOGS.length >= 5);
  assert.deepEqual(DOGS.filter((d) => ANIMALS.includes(d)), []);
  const dogStickers = FEAT_IDS.filter((id) => stickerFor(id).isDog);
  assert.ok(dogStickers.length >= 10, `only ${dogStickers.length} dog stickers`);
  const breeds = new Set(dogStickers.map((id) => stickerFor(id).species));
  assert.ok(breeds.size >= 5, [...breeds].join());
  for (const breed of ['corgi', 'dalmatian', 'beagle', 'poodle', 'collie', 'dachshund']) assert.ok(breeds.has(breed), breed);
  const classic = new Set(FEAT_IDS.filter((id) => !stickerFor(id).isDog).map((id) => stickerFor(id).species));
  assert.ok(classic.size >= 8, 'the existing animals are still there too');
});

test('SVG is well-formed (balanced tags, valid numbers, no scripts) for owned and locked', () => {
  for (const id of FEAT_IDS) {
    for (const locked of [false, true]) {
      const svg = stickerSvg(id, { locked });
      assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
      const stack = [];
      for (const match of svg.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
        const [, closing, tag, , selfClose] = match;
        if (selfClose) continue;
        if (closing) assert.equal(stack.pop(), tag, `unbalanced ${tag} in ${id}`);
        else stack.push(tag);
      }
      assert.deepEqual(stack, []);
      assert.ok(!/undefined|NaN|\[object|%CLASS%/.test(svg), id);
      assert.ok(!/<script|on\w+=/i.test(svg));
      assert.equal(svg.includes('is-locked'), locked);
    }
  }
});

test('unearned stickers are a grey silhouette: no colour from the real art leaks into it', () => {
  const svg = stickerSvg('first', { locked: true });
  assert.ok(!/#f0a14e|#ff6f61|#173f45/i.test(svg));
});

test('pages: five groups cover every feat exactly once, in album order', () => {
  assert.equal(pagesFor(), FEAT_GROUPS.length);
  const seen = [];
  for (let page = 1; page <= pagesFor(); page += 1) {
    const ids = featsOnPage(page);
    assert.ok(ids.length >= 3 && ids.length <= 8, `page ${page} has ${ids.length}`);
    for (const id of ids) assert.equal(pageOfFeat(id), page);
    seen.push(...ids);
    assert.equal(stickerFor(ids[0]).group, groupOfPage(page));
  }
  assert.deepEqual([...seen].sort(), [...FEAT_IDS].sort());
});

test('ownership comes only from store.stickers and ignores junk', () => {
  assert.deepEqual(ownedFeats({ rescue: 1, first: 2, nope: 3, bridge: 0, tunnel: 'x', chain: 1.5 }), ['first', 'rescue']);
  assert.deepEqual(ownedFeats(undefined), []);
  assert.deepEqual(ownedFeats('junk'), []);
});

test('every feat has an icon hint', () => {
  for (const feat of FEATS) assert.ok(HINT_ICONS[feat.id] && HINT_ICONS[feat.id].length >= 2, feat.id);
});

test('all four locales cover every UI string, species, page and feat', () => {
  const base = Object.keys(MESSAGES.en).sort();
  for (const code of ['nl', 'fr', 'de', 'en']) {
    assert.deepEqual(Object.keys(MESSAGES[code]).sort(), base, code);
    assert.deepEqual(Object.keys(MESSAGES[code].species).sort(), [...SPECIES].sort(), code);
    assert.deepEqual(Object.keys(MESSAGES[code].pages).sort(), [...FEAT_GROUPS].sort(), code);
    assert.deepEqual(Object.keys(MESSAGES[code].feats).sort(), [...FEAT_IDS].sort(), code);
    for (const value of Object.values(MESSAGES[code])) assert.ok(value);
    for (const group of ['species', 'pages', 'feats']) for (const value of Object.values(MESSAGES[code][group])) assert.ok(value && value.length < 80);
  }
  for (const code of ['nl', 'fr', 'de']) {
    assert.notEqual(MESSAGES[code].feats.first, MESSAGES.en.feats.first, `${code} is translated`);
  }
});

test('no sticker is tied to merely finishing an island', () => {
  for (const code of ['en', 'nl', 'fr', 'de']) {
    for (const text of Object.values(MESSAGES[code].feats)) assert.ok(!/\b(island|eiland|île|ile|insel)\b/i.test(text), text);
  }
});
