/**
 * @file A tap on a button is answered with one soft sound, on every screen.
 *
 * Left out, so that no tap gives two: the sound switches, which answer for
 * themselves, the buttons that read aloud, and the sum for grown-ups, which
 * stays quiet as a whole. With the sound off `audio/` plays nothing.
 */

const OWN_SOUND = [
  '#menu-sound', '#game-sound', '#sound-switch', '#vol-unmute', '.sound-invite',
  '#menu-read', '#coach-read', '#how-read', '#result-read', '.line-read', '.line-read-btn',
  '.gate-card button',
].join(', ');

/**
 * @param {Pick<Document, 'addEventListener'>} page
 * @param {() => void} onPress
 */
export function watchButtons(page, onPress) {
  // On the way down: before the button's own handler changes or removes anything.
  page.addEventListener('click', (event) => {
    const button = event.target?.closest?.('button');
    if (!button || button.disabled || button.matches(OWN_SOUND)) return;
    onPress();
  }, true);
}
