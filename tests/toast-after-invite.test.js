/** "Ready to play offline" does not lie over the invitation to hear Pip: it comes after it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UI } from '../src/ui/ui.js';

/** Just enough of the screen for the two: what is shown, and the invitation that may be up. */
function screen(invited) {
  const shown = [];
  return {
    shown,
    inviteEl: invited ? { remove() {} } : null,
    laterToast: null,
    showToast: (...args) => shown.push(args),
  };
}

function withPage(run) {
  const before = [globalThis.window, globalThis.document];
  globalThis.window = { removeEventListener() {} };
  globalThis.document = { getElementById: () => null };
  try { run(); } finally { [globalThis.window, globalThis.document] = before; }
}

test('with no invitation up, the notice comes at once', () => {
  const at = screen(false);
  UI.prototype.showToastAfterInvite.call(at, 'ready', 2600, 'success');
  assert.deepEqual(at.shown, [['ready', 2600, 'success']]);
});

test('while the invitation is up the notice waits, and comes once when it goes', () => {
  const at = screen(true);
  UI.prototype.showToastAfterInvite.call(at, 'ready', 2600, 'success');
  assert.deepEqual(at.shown, []);
  withPage(() => {
    UI.prototype.hideSoundInvite.call(at);
    UI.prototype.hideSoundInvite.call(at);
  });
  assert.deepEqual(at.shown, [['ready', 2600, 'success']]);
});

test('the offline notice goes through it', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /onOfflineReady: \(\) => ui\.showToastAfterInvite\(t\('toast\.offlineReady'\)/);
});
