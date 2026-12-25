/**
 * @file A child taps again while the screen is already changing, and the next screen has another
 * button in that place (Menu on the pause card lies over buttons of the start screen). Such a tap
 * is dropped: soon after the one before, at the same place, on something else. A second tap on the
 * same button counts, and so does a key.
 */

/** Milliseconds, and pixels, within which a tap is the same finger still going. */
const SOON_MS = 450;
const NEAR_PX = 32;

/** What a tap does something on: a button, or the shade behind a dialog, which closes it. */
const DOES = 'button, [data-dialog-close]';

/** Call before anything else listens for taps on the page. @param {Pick<Document, 'addEventListener'>} [page] */
export function guardGhostTaps(page = document) {
  let last = { at: -Infinity, x: 0, y: 0, on: /** @type {unknown} */ (null) };
  page.addEventListener('click', (/** @type {MouseEvent} */ event) => {
    // A key press, or a click made by the game itself, is meant.
    if (!event.detail) return;
    const hit = /** @type {HTMLElement|null} */ (/** @type {Element} */ (event.target).closest?.(DOES));
    // A button that was drawn again is the same button.
    const on = hit?.dataset.key ?? hit;
    const { clientX: x, clientY: y, timeStamp: at } = event;
    const ghost = Boolean(hit) && on !== last.on && at - last.at < SOON_MS && Math.hypot(x - last.x, y - last.y) < NEAR_PX;
    // A dropped tap keeps the burst going, on what was meant.
    last = { at, x, y, on: ghost ? last.on : on };
    if (!ghost) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
