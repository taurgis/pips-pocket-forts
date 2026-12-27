/**
 * @file Is this a phone on its side? The games are played upright on a phone; a tablet and a
 * computer keep both ways up.
 */

/** Screens with a short side below this many CSS pixels are phones. An iPad mini has 744. */
const PHONE_SHORT_SIDE = 600;

/**
 * The short side of the screen says what kind of device it is, not the height of the page: a
 * tablet on its side with the browser's bars can leave little more than 500 px. The page has to
 * be wider than the screen's short side too, so that a keyboard that makes an upright page low
 * does not count.
 *
 * @param {{ coarse: boolean, width: number, height: number, screenWidth: number, screenHeight: number }} view
 *   `coarse`: fingers, not a mouse. `width` and `height`: the page. `screen…`: the whole screen.
 */
export function isSideways({ coarse, width, height, screenWidth, screenHeight }) {
  const short = Math.min(screenWidth, screenHeight);
  return coarse && short < PHONE_SHORT_SIDE && width > height && width > short;
}
