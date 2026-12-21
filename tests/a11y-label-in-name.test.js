// Static guards for WCAG 2.2 SC 2.5.3 (Label in Name): text-bearing buttons
// derive their accessible names from visible DOM text, using .sr-only spans for
// supplementary screen-reader context while icon-only buttons retain aria-label.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles.css');
const ui = read('../src/ui/ui.js');
const daily = read('../src/ui/features/daily.js');
const dailySheet = read('../src/ui/features/daily-sheet.js');

test('shared .sr-only visually hidden utility exists in src/styles.css', () => {
  assert.match(css, /\.sr-only\s*\{[^}]*position:\s*absolute;[^}]*width:\s*1px;[^}]*height:\s*1px;[^}]*overflow:\s*hidden;[^}]*clip-path:\s*inset\(50%\);/);
});

test('parental gate digit buttons use native visible digits while icon keys keep aria-label', () => {
  const start = ui.indexOf('renderGate(card, close) {');
  const end = ui.indexOf('updateGateDisplay() {');
  const gate = ui.slice(start, end);
  assert.match(gate, /data-gate="erase" aria-label="/);
  assert.match(gate, /data-gate="ok" aria-label="/);
  assert.match(gate, /<button type="button" class="gate-key" data-gate="\$\{key\}">\$\{key\}<\/button>/);
  assert.ok(!gate.includes('numberWords('), 'digit keys must not override visible numerals with spelled-out words');
});

test('chapter tabs and level buttons use .sr-only instead of overriding aria-label', () => {
  const tabsStart = ui.indexOf('renderChapterTabs() {');
  const tabsEnd = ui.indexOf('renderLevelButton(level, currentIndex) {');
  const tabs = ui.slice(tabsStart, tabsEnd);
  assert.ok(!tabs.includes("button.setAttribute('aria-label'"), 'chapter tabs must not override visible text with aria-label');
  assert.match(tabs, /className = 'sr-only'/);
  assert.match(tabs, /select\.chapterTab/);

  const levelEnd = ui.indexOf('setLevel(level) {');
  const levelBtn = ui.slice(tabsEnd, levelEnd);
  assert.ok(!levelBtn.includes("button.setAttribute('aria-label'"), 'level buttons must not override visible text with aria-label');
  assert.match(levelBtn, /className = 'sr-only'/);
  assert.match(levelBtn, /select\.completed/);
  assert.match(levelBtn, /select\.locked/);
});

test('daily island buttons rely on native visible text while desktop icon button keeps aria-label', () => {
  // Day buttons are rendered in renderSheet() (re-rendered on a language change, PR #32).
  const sheetStart = dailySheet.indexOf('function renderSheet() {');
  const sheetEnd = dailySheet.indexOf('function openSheet(');
  const sheet = dailySheet.slice(sheetStart, sheetEnd);
  assert.match(sheet, /class="pd-day/);
  assert.ok(!/class="pd-day[^"]*"[^>]*aria-label=/.test(sheet), '.pd-day buttons must not override visible text with aria-label');

  const refreshStart = daily.indexOf('function refreshMenuButton() {');
  const refreshEnd = daily.indexOf('function ensureMenuButton() {');
  const refresh = daily.slice(refreshStart, refreshEnd);
  assert.match(refresh, /menuButton\.classList\.contains\('pd-pill'\)/);
  assert.match(refresh, /menuButton\.removeAttribute\('aria-label'\)/);
  assert.match(refresh, /menuButton\.setAttribute\('aria-label', text\('open'\)\)/);
});
