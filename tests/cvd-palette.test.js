// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_INFO } from '../src/render/palette.js';
import { OWNER_LABEL_STYLES, INK, HALO } from '../src/render/board/LabelBatch.js';
import {
  TARGET_DE, TARGET_CONTRAST, ICON_COLOR, summarize, deltaE2000, simulate, contrastRatio,
} from '../tools/cvd-check.mjs';

test('CIEDE2000 sanity: identity is 0, black vs white is large', () => {
  assert.ok(deltaE2000('#336699', '#336699') < 1e-9);
  assert.ok(deltaE2000('#ffffff', '#000000') > 90);
});

test('Machado simulation leaves greys grey and shifts red/green', () => {
  assert.equal(simulate('#808080', 'protanopia'), '#808080');
  assert.notEqual(simulate('#ff0000', 'deuteranopia'), '#ff0000');
});

test('owners stay separable under protan/deutan/tritan simulation (dE2000 >= 15)', () => {
  const s = summarize(OWNER_INFO);
  assert.deepEqual(s.failingPairs.map((r) => `${r.channel} ${r.a}/${r.b} ${r.sim} ${r.de.toFixed(1)}`), []);
  assert.ok(s.minPair.de >= TARGET_DE);
});

test('chip icons keep WCAG contrast >= 3:1 on every owner fill, normal and simulated', () => {
  const s = summarize(OWNER_INFO);
  assert.deepEqual(s.failingContrast.map((r) => `${r.owner} ${r.sim} ${r.ratio.toFixed(2)}`), []);
  assert.ok(s.minContrast.ratio >= TARGET_CONTRAST);
});

test('cvd-check icon colours mirror what LabelBatch actually draws', () => {
  for (const owner of Object.keys(OWNER_INFO)) {
    const drawn = OWNER_LABEL_STYLES[owner].ink ? INK : HALO;
    assert.equal(ICON_COLOR[owner], drawn, `${owner} icon colour`);
    assert.ok(contrastRatio(OWNER_INFO[owner].color, drawn) >= TARGET_CONTRAST);
  }
});
