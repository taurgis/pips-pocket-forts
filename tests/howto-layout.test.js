// Guards for the animated "How to play" (R16) and the left-handed layout (R18).
// The DOM itself is checked in a real browser (docs/screenshots/wave2/howto-layout/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { howAnimation } from '../src/ui/how-anim.js';
import { nl } from '../src/ui/locales/nl.js';
import { fr } from '../src/ui/locales/fr.js';
import { de } from '../src/ui/locales/de.js';
import { en } from '../src/ui/locales/en.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles.css');
const ui = read('../src/ui/ui.js');
const main = read('../src/main.js');

test('each how-to picture is an accessible SVG with a label, and the scenes differ', () => {
  const pictures = [1, 2, 3].map((step) => howAnimation(step, `label "${step}"`));
  for (const [index, svg] of pictures.entries()) {
    assert.match(svg, /^<svg class="how-anim how-anim--\d" viewBox="0 0 240 120" role="img" aria-label="label &quot;\d&quot;">/);
    assert.ok(svg.includes(`how-anim--${index + 1}`));
    assert.ok(!svg.includes('<script') && !svg.includes('onload'), 'no scripts in the pictures');
  }
  assert.equal(new Set(pictures).size, 3);
  assert.ok(pictures[0].includes('how-paw'), 'step 1 drags a paw');
  assert.ok(pictures[1].includes('how-roof--beat'), 'step 2 recolours a fort');
  assert.ok(pictures[2].includes('how-balloon-fly'), 'step 3 shows the balloon shortcut');
});

test('every locale has a caption and a spoken description per picture', () => {
  for (const dictionary of [nl, fr, de, en]) {
    for (const step of [1, 2, 3]) {
      assert.ok(dictionary.how[`anim${step}`]?.length > 8, `anim${step}`);
      assert.ok(dictionary.how[`alt${step}`]?.length > 30, `alt${step}`);
    }
    assert.ok(dictionary.how.plan?.length > 15, 'how.plan');
    assert.ok(dictionary.coach.help?.length > 3, 'coach.help');
    assert.ok(dictionary.settings.leftHand && dictionary.settings.leftHandHelp);
  }
});

test('calm motion and reduced motion turn the how-to loops into still frames with arrows', () => {
  assert.match(css, /body\.calm-motion \.how-anim \*[^{]*\{ animation: none !important; \}/);
  assert.match(css, /body\.calm-motion \.how-arrow \{ display: block; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.how-anim \* \{ animation: none !important; \}\n\s+\.how-arrow \{ display: block; \}/);
  assert.match(css, /\.how-arrow \{ display: none; \}/);
});

test('the how-to modal reads the pictures through the shared renderer and keeps Got it! reachable', () => {
  assert.match(ui, /howAnimation\(step, t\(`how\.alt\$\{step\}`\)\)/);
  assert.match(css, /\.how-card-sheet \.modal-actions \{ position: sticky|\.modal-card\.how-card-sheet \.modal-actions \{ position: sticky/);
});

test('left-handed layout: store-backed switch, body class and mirrored HUD / camera / paw / coach / plan', () => {
  assert.match(ui, /'left-switch'/);
  assert.match(ui, /onSetting\('leftHanded'/);
  assert.match(ui, /classList\.toggle\('layout-left', Boolean\(this\.store\.leftHanded\)\)/);
  assert.match(main, /key === 'leftHanded'/);
  assert.match(main, /key === 'leftHanded' && board\.mode === 'game'.*board\.fitCamera\(\)/);
  for (const selector of [
    'body.layout-left .game-hud .hud-group:first-child', 'body.layout-left .game-hud .hud-group:last-child',
    'body.layout-left #camera-controls', 'body.layout-left .coach-toggle', 'body.layout-left .pip-paw',
  ]) assert.ok(css.includes(selector), selector);
  assert.match(css, /body\.layout-left #camera-controls \{ right: auto; left: max\(14px/);
  const planCss = read('../src/ui/features/plan-mode-css.js');
  assert.match(planCss, /body\.layout-left \.pip-think \{ left: auto; right: max\(14px, env\(safe-area-inset-right\)\); \}/);
  assert.ok(planCss.includes('body.layout-left .pip-think-tip'), 'body.layout-left .pip-think-tip');
  assert.match(read('../src/ui/features/goals-css.js'), /body\.layout-left \.pip-goal-badge \{ left: auto; right: max\(10px, env\(safe-area-inset-right\)\); \}/);
  const html = read('../index.html');
  assert.ok(!html.includes('id="forts-left"'), '#forts-left removed from DOM');
  assert.ok(!css.includes('.forts-left'), '.forts-left removed from CSS');
  assert.match(ui, /scoreEnemy\.setAttribute\('aria-label', t\('hud\.fortsLeft'/);
});

test('the coach box steps aside while the ghost-hand caption shows', () => {
  const ghost = read('../src/ui/features/ghost-hand.css');
  assert.match(ghost, /body\.gh-active \.coach-card \{ opacity: 0; visibility: hidden; pointer-events: none;/);
  assert.match(read('../src/ui/features/ghost-hand.js'), /classList\.toggle\('gh-active', next\)/);
});

test('phones: primary menu action sits low and dialogs are bottom sheets (thumb zone)', () => {
  assert.match(css, /@media \(max-width: 700px\) and \(min-height: 760px\) and \(orientation: portrait\) \{\n\s+\.menu-copy \{ bottom: 0;/);
  assert.match(css, /\.modal \{ align-items: end;/);
});
