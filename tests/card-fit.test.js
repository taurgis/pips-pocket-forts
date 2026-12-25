// A card's main button must stay in view on a short screen: a phone on its side has some 320 px of height.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles.css');
const ui = read('../src/ui/ui.js');

/** The rules inside every @media block whose query holds all the given parts. */
function rulesFor(...parts) {
  const out = [];
  for (const match of css.matchAll(/@media ([^{]+)\{\n((?:[ \t]+[^\n]*\n)+)\}/g)) {
    if (parts.every((part) => match[1].includes(part))) out.push(match[2]);
  }
  return out.join('');
}

const landscape = rulesFor('max-height: 520px', 'orientation: landscape');

test('on a phone on its side the card after a level puts its buttons beside the story, in view', () => {
  assert.match(ui, /<div class="result-col result-story">/);
  assert.match(ui, /<div class="result-col result-do">\$\{statsHtml\}[\s\S]*result-actions">\$\{actions\}<\/div><\/div>/);
  assert.match(css, /\.result-col \{ display: contents; \}/, 'one column elsewhere');
  assert.match(landscape, /\.modal-card\.result-card \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
  assert.match(landscape, /\.result-card \.result-do \{ position: sticky; top: 0; \}/);
});

test('other cards keep their buttons at the bottom edge, and the sum fits whole', () => {
  assert.match(landscape, /\.modal-card:not\(\.result-card\):not\(\.gate-card\) > \.modal-actions \{ position: sticky/);
  assert.match(rulesFor('max-height: 700px', 'orientation: portrait'), /> \.modal-actions \{ position: sticky/);
  assert.match(rulesFor('max-height: 520px', 'orientation: landscape', 'max-height: 600px'), /\.gate-card \.gate-key \{ min-height: 44px; \}/);
  assert.match(landscape, /\.how-card-sheet \.how-list \{ grid-template-columns: repeat\(3, /);
  assert.match(landscape, /\.pause-card \.modal-actions \{ grid-template-columns: repeat\(2, /);
  assert.match(ui, /classList\.toggle\('pause-card', this\.modalType === 'pause'\)/);
});

test('the island map opens scrolled to the next island, with the focus on its title', () => {
  const open = ui.slice(ui.indexOf('  showLevelSelect() {'), ui.indexOf('  scrollBehavior() {'));
  assert.match(open, /this\.renderLevelGrid\(\{ focusCurrent: true \}\);\s*focusScreen\([^\n]*'h2'[^\n]*\{ preventScroll: true \}\);/);
});

test('the way back stays on the island map, however far down it has opened', () => {
  const html = read('../index.html');
  const header = html.split('\n').find((line) => line.includes('class="panel-header"'));
  assert.match(header, /id="map-back"/);
  assert.doesNotMatch(header, /select\.subtitle/, 'only one low row stays');
  assert.match(css, /\n\.panel-header \{ position: sticky; top: var\(--safe-top\); [^}]*background: #/);
  assert.match(css, /\n\.level-select \{[^}]*scroll-padding-top: calc\(var\(--safe-top\) \+ var\(--map-bar\)/);
});

test('on a tall screen the row of worlds stays too, and a picked world starts below it', () => {
  assert.match(rulesFor('min-height: 700px'), /\.chapter-tabs \{ position: sticky; top: calc\(var\(--safe-top\) \+ var\(--map-bar\)\)/);
  assert.match(ui, /this\.renderChapterPanel\(\);\s*this\.revealPanelStart\(\);/);
});

test('every button on the pause card has a picture, on every phone: a child who cannot read can choose', () => {
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const card = ui.split('\n').find((line) => line.includes('id="pause-resume"'));
  const buttons = card.match(/<button id="pause-[a-z]+"[^>]*>\$\{[a-z]+\(/g) ?? [];
  assert.equal(card.match(/<button id="pause-/g).length, 5);
  assert.equal(buttons.filter((b) => b.endsWith('${icon(')).length, 5);
  assert.doesNotMatch(css, /\.secondary-button \.icon \{[^}]*display: none/);
});
