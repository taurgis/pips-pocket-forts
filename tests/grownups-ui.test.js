// Static guards for the Grown-ups corner, kind lose screen, hold-to-restart and camera toggle.
// (The DOM itself is verified in a real browser; see docs/research/parental-controls.md.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ui = read('../src/ui/ui.js');
const css = read('../src/styles.css');
const html = read('../index.html');

test('the support link exists exactly once, inside the gated corner, with a safe rel', () => {
  assert.equal(ui.split('buymeacoffee.com/taurgis').length - 1, 1);
  assert.ok(!html.includes('buymeacoffee'), 'never in the always-visible HTML');
  const start = ui.indexOf('renderGrownups(card, close) {');
  const end = ui.indexOf('renderAbout(card) {');
  const corner = ui.slice(start, end);
  assert.match(corner, /SUPPORT_URL/);
  assert.match(corner, /rel="noopener noreferrer"/);
  // Corner pages are unreachable without the gate.
  assert.match(ui, /this\.gateOpen === false && \['grownups', 'about', 'reset'\]/);
});

test('no outside link is reachable by a child (licences are shown in-app)', () => {
  assert.ok(!ui.includes('THIRD_PARTY_NOTICES.txt" target'), 'no _blank licence link');
  const blanks = ui.match(/target="_blank"/g) || [];
  assert.equal(blanks.length, 1, 'only the support link opens a new tab');
});

test('the HUD restart button needs a hold and is not wired straight to restart', () => {
  assert.ok(!/on\('restart-button'/.test(ui));
  assert.match(ui, /bindRestartHold\(document\.getElementById\('restart-button'\)\)/);
  assert.match(css, /#restart-button\.holding::before/);
});

test('camera buttons collapse behind one toggle on phones', () => {
  assert.match(html, /id="camera-toggle"/);
  assert.match(css, /#camera-controls:not\(\.open\) \.camera-button \{ display: none; \}/);
  assert.match(css, /\.camera-toggle \{ display: none; \}/);
});

test('the sound invitation never starts audio by itself', () => {
  const start = ui.indexOf('maybeInviteSound() {');
  const end = ui.indexOf('hideSoundInvite() {');
  const invite = ui.slice(start, end);
  assert.ok(!/audio|ensure|AudioContext/.test(invite));
  assert.match(invite, /onSetting\('soundInvited', true\)/);
});
