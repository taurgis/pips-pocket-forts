/** The shortcuts of the installed icon ("Play now", "Island map"), also while the game is open. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaunchHandlers, initLaunchRouting } from '../src/platform/launch-routing.js';

/** A window started with `search`, whose later shortcuts come in through `relaunch`. */
function start(search, game) {
  const calls = [];
  let consume;
  const win = {
    location: { href: `https://game/${search}`, search, pathname: '/' },
    history: { replaceState() {} },
    launchQueue: { setConsumer: (fn) => { consume = fn; } },
  };
  initLaunchRouting(win, createLaunchHandlers({
    battleOn: () => Boolean(game.battle),
    resting: () => Boolean(game.resting),
    showMenu: () => calls.push('menu'),
    play: () => calls.push('play'),
    openMap: () => calls.push('map'),
  }));
  return { calls, relaunch: (action) => consume({ targetURL: `https://game/?action=${action}` }) };
}

test('"Play now" with the play time used up puts the menu under the rest card', () => {
  assert.deepEqual(start('?action=play', { resting: true }).calls, ['menu', 'play']);
  assert.deepEqual(start('?action=play', {}).calls, ['play']);
  assert.deepEqual(start('', {}).calls, ['menu']);
});

test('a shortcut leaves a battle that is being played alone', () => {
  const game = {};
  const { calls, relaunch } = start('', game);
  game.battle = true;
  relaunch('map');
  relaunch('play');
  assert.deepEqual(calls, ['menu']);
  game.battle = false;
  relaunch('map');
  relaunch('play');
  assert.deepEqual(calls, ['menu', 'map', 'play']);
});

test('main.js routes the shortcuts through these handlers', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /initLaunchRouting\(window, createLaunchHandlers\(/);
});
