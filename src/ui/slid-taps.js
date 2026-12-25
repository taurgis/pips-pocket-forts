/**
 * @file A finger that slides a little while it taps a button still means that
 * button. A browser gives such a tap up after about 15 px, which is under 3 mm
 * on an iPad, and a child's finger does that often.
 */

/** Pixels: up to the first the browser's own tap counts; up to the second a slid one still does. */
const OWN_PX = 10;
const MOST_PX = 30;

/** @param {Document} [page] */
export function countSlidTaps(page = document) {
  /** The one finger on a button, and where that stood.
   *  @type {{ id: number, x: number, y: number, top: number, button: HTMLButtonElement }|null} */
  let down = null;
  const forget = () => {
    down = null;
  };
  page.addEventListener('touchstart', (event) => {
    const [finger] = event.changedTouches;
    const button = /** @type {Element} */ (event.target).closest?.('button');
    down = button && event.touches.length === 1
      ? { id: finger.identifier, x: finger.clientX, y: finger.clientY, top: button.getBoundingClientRect().top, button } : null;
  }, { capture: true, passive: true });
  // Something scrolls under the finger: it was no tap.
  page.addEventListener('scroll', forget, { capture: true, passive: true });
  page.addEventListener('touchcancel', forget, { capture: true, passive: true });
  page.addEventListener('touchend', (event) => {
    const was = down;
    forget();
    if (!was) return;
    const finger = Array.from(event.changedTouches).find((touch) => touch.identifier === was.id);
    if (!finger) return;
    const { clientX, clientY } = finger;
    const off = Math.hypot(clientX - was.x, clientY - was.y);
    if (off <= OWN_PX || off > MOST_PX) return;
    // Slid off the button: the child thought better of it. A button that moved was scrolled.
    if (page.elementFromPoint(clientX, clientY)?.closest('button') !== was.button || was.button.disabled) return;
    if (Math.abs(was.button.getBoundingClientRect().top - was.top) > 2) return;
    // The browser's own tap goes, so that there is never a second one. One that cannot be
    // stopped is a browser that took the slide for a scroll, and such a slide is no tap to it.
    if (event.cancelable) event.preventDefault();
    // Said as a finger's click, so that what guards against stray taps sees it as one.
    was.button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX, clientY }));
  }, { capture: true, passive: false });
}
