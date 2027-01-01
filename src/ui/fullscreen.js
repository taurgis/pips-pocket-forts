/**
 * @file The whole screen in a browser tab: the button in the menu and the tile in the
 * settings. The browser part and the words are pips-engine's.
 */

import { createFullscreen } from 'pips-engine/platform/fullscreen.js';
import words from 'pips-engine/ui/base/fullscreen-messages.js';
import { getLocale } from './i18n.js';

export const fullscreen = createFullscreen();

/** Whether there is anything to offer: not on an iPhone, not in the installed game, not when the browser is full already. */
export const canFill = () => fullscreen.offered() && !fullscreen.filled();

export const fullscreenName = () => (words[getLocale()] ?? words.en).name;

/** An iPad is offered no button, as a drag would leave the full screen there: the settings name the home screen instead. */
export const homeScreenNote = () => (fullscreen.fromHomeScreen() ? `<p class="set-note">${(words[getLocale()] ?? words.en).homeScreen}</p>` : '');

/** The button in the menu shows how the screen is now. */
export function syncFullscreenButton(button = document.getElementById('menu-fullscreen')) {
  if (!button) return;
  const on = fullscreen.on();
  button.classList.toggle('is-hidden', !canFill());
  button.setAttribute('aria-pressed', String(on));
  button.setAttribute('aria-label', fullscreenName());
  button.querySelector('use')?.setAttribute('href', on ? '#icon-fullscreen-exit' : '#icon-fullscreen');
}
