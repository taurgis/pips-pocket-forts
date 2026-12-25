/**
 * @file The result card comes by itself, at the end of a battle, and may come
 * right under a finger that is still tapping on the island. So its buttons take a
 * tap only once there was no tap for a moment, or else after a while: a child who
 * keeps on tapping sees what was earned, and is not held up for long. As in the
 * other Pip games.
 */

/** A pause this long between two taps: the finger is not hammering. @internal */
export const QUIET_MS = 500;
/** From then on a tap counts, however the taps came. @internal */
export const LATEST_MS = 2000;

/** @param {Pick<Document, 'addEventListener'>|undefined} page @param {() => number} [now] */
export function createSettle(page, now = () => performance.now()) {
  let last = -Infinity;
  let shown = 0;
  let open = true;
  let showing = () => false;
  // On the way down, so that the answer is there before the click.
  page?.addEventListener?.('pointerdown', (event) => {
    // By when the finger landed: a slow device may hear of it late, after the card has come.
    const at = Math.min(event?.timeStamp || Infinity, now());
    // A finger that landed before the card came cannot have meant it.
    open ||= at >= shown && (at - last >= QUIET_MS || at - shown >= LATEST_MS);
    last = at;
  }, true);
  // One function for every card, so that a card that stays in the page gets it once.
  const hold = (event) => {
    // A key counts at once.
    if (open || !showing() || !(event.detail > 0)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  return {
    /** A card has come. @param {HTMLElement} card @param {() => boolean} isShowing whether it is still the one on screen */
    come(card, isShowing) {
      shown = now();
      open = false;
      showing = isShowing;
      card?.addEventListener?.('click', hold, true);
    },
  };
}
