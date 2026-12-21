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

test('child settings: three icon cards with big switch tiles and every existing hook id', () => {
  const start = ui.indexOf('renderSettings(card, close) {');
  const end = ui.indexOf('renderGate(card, close) {');
  const child = ui.slice(start, end);
  assert.equal((child.match(/class="set-card"/g) || []).length, 3);
  for (const id of ['sound-switch', 'read-switch', 'motion-switch', 'left-switch', 'open-grownups', 'settings-done']) assert.match(child, new RegExp(id));
  assert.match(child, /role="switch" aria-checked=/);
  assert.match(child, /languageEntryHtml\(getLocale\(\), \{\s*id: 'settings-language'/, 'shared language entry (same component as the top bar)');
  assert.ok(!/buymeacoffee|SUPPORT_URL|reset-go|export-text/.test(child), 'no grown-up things in the child panel');
  assert.match(css, /\.tile-switch \{ position: relative; min-height: 88px;/);
});

test('grown-ups corner: five sections as sidebar/tab nav, danger zone separated, no :has()', () => {
  const start = ui.indexOf('renderGrownups(card, close) {');
  const end = ui.indexOf('renderAbout(card) {');
  const corner = ui.slice(start, end);
  for (const id of ['time', 'game', 'saves', 'access', 'about']) assert.match(corner, new RegExp(`\\['${id}', '`));
  assert.match(corner, /data-corner-tab/);
  assert.match(corner, /aria-current="page"/);
  assert.match(corner.slice(corner.indexOf('class="danger-zone"')), /id="reset-go"/);
  assert.ok(corner.indexOf('id="export-text"') < corner.indexOf('class="danger-zone"'), 'danger zone comes last in the saves pane');
  assert.match(css, /@media \(min-width: 900px\) \{\s*\.corner-shell \{ grid-template-columns: 220px 1fr;/);
  assert.ok(!/:has\(/.test(css), 'iOS 15.0-15.3 has no :has()');
  assert.match(ui, /openGate\('reset'/);
  assert.match(ui, /grownups\.resetAsk/);
});

test('phone menu top bar: language picker and install fold away so the gear is never clipped', () => {
  assert.match(css, /\.topbar-actions \.lang-entry--bar, #install-button \{ display: none; \}/);
  assert.match(html, /id="menu-settings"/);
  assert.doesNotMatch(css, /#install-button \{ width: 46px;/, 'dead mobile #install-button sizing rule removed');
  assert.doesNotMatch(css, /#install-button \{ position: absolute;/, 'dead narrow-phone #install-button rule removed');
});

test('mobile install CTA: dock pill and ungated Quick Settings install button stay in sync', () => {
  const dockStart = html.indexOf('<footer class="menu-dock">');
  const dockEnd = html.indexOf('</footer>', dockStart);
  const dock = html.slice(dockStart, dockEnd);
  assert.match(dock, /id="dock-install-button"[^>]*class="dock-install-button is-hidden"/);
  assert.match(css, /\.dock-install-button \{ display: none; min-height: 44px;/);
  assert.match(css, /@media \(max-width: 700px\) \{[\s\S]*?\.dock-install-button \{ display: flex;/);

  const installStart = ui.indexOf('setInstallHandler(handler) {');
  const installEnd = ui.indexOf('showToast(', installStart);
  const installMethod = ui.slice(installStart, installEnd);
  assert.match(installMethod, /'install-button',\s*'dock-install-button'/);

  const settingsStart = ui.indexOf('renderSettings(card, close) {');
  const settingsEnd = ui.indexOf('renderGate(card, close) {');
  const settings = ui.slice(settingsStart, settingsEnd);
  assert.match(settings, /this\.installHandler/);
  assert.match(settings, /id="quick-settings-install"/);
  assert.match(settings, /quick-settings-install'\);\s*if \(install\) install\.onclick = \(\) => this\.installHandler\?\.\(\);/);
});
