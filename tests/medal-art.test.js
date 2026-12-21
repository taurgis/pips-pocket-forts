// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEDAL_CSS, medalMiniSVG, medalReveal, medalSVG, medalTier } from '../src/ui/features/medal-art.js';
import { sfxPlan } from '../src/audio/sfx.js';
import { THEMES } from '../src/audio/music/themes.js';

test('medal tier follows the chapter: bronze 2-4, silver 5-7, gold 8-10', () => {
  assert.equal(medalTier(21), 'bronze');
  assert.equal(medalTier(80), 'bronze');
  assert.equal(medalTier(81), 'silver');
  assert.equal(medalTier(140), 'silver');
  assert.equal(medalTier(141), 'gold');
  assert.equal(medalTier(200), 'gold');
});

test('a medal is layered (ribbon, rim, edge, face, emblem, tier pips, sheen) with unique ids', () => {
  const a = medalSVG({ tier: 'gold', emblem: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#fff"/></svg>', label: 'Challenge "medal"' });
  const b = medalSVG({ tier: 'gold' });
  for (const part of ['pm-ribbon', 'pm-body', 'stroke-dasharray', 'pm-sheen', 'clipPath', 'role="img"']) assert.ok(a.includes(part), part);
  assert.ok(!a.includes('"medal""'), 'label is escaped');
  const ids = (s) => [...s.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids(a).every((id) => !ids(b).includes(id)), 'gradient ids never collide between medals');
  const pips = (tier) => (medalSVG({ tier }).match(/stroke-width="0.9"/g) || []).length;
  assert.deepEqual([pips('bronze'), pips('silver'), pips('gold')], [1, 2, 3], 'tier is shown by pips, not only colour');
  const open = (a.match(/<(svg|g|defs|linearGradient|radialGradient|clipPath)\b/g) || []).length;
  const close = (a.match(/<\/(svg|g|defs|linearGradient|radialGradient|clipPath)>/g) || []).length;
  assert.equal(open, close, 'well-formed nesting');
  assert.ok(medalMiniSVG({ tier: 'silver' }).startsWith('<svg'));
});

test('the reveal stays light and turns off completely for calm / reduced motion', () => {
  const sparks = (medalReveal('<svg></svg>').match(/pm-spark/g) || []).length;
  assert.ok(sparks > 0 && sparks <= 12, 'max 12 sparkles');
  assert.match(MEDAL_CSS, /body\.calm-motion \.pm-reveal \*[^{]*\{ animation: none !important; \}/);
  assert.match(MEDAL_CSS, /prefers-reduced-motion: reduce/);
  for (const [, body] of MEDAL_CSS.matchAll(/@keyframes [\w-]+ \{([^@]*?)\}\s*\n/g)) {
    assert.ok(!/\b(width|height|top|left|filter)\s*:/.test(body), 'only transform/opacity are animated');
  }
});

test('the medal sound is a short rising bell figure; gold only adds shimmer', () => {
  const rng = () => 0.5;
  const plans = ['bronze', 'gold'].map((tier) => sfxPlan('medal', THEMES.meadow, rng, { tier }));
  const end = (plan) => Math.max(...plan.map((s) => s.at + (s.dur || 0)));
  assert.ok(end(plans[1]) <= 0.9, 'short');
  assert.ok(plans[1].length > plans[0].length, 'gold has more shimmer');
  const first = plans[0].slice(0, 3).map((s) => s.midi);
  assert.ok(first[0] < first[1] && first[1] < first[2], 'rising');
});
