/**
 * @file Is the whole page zoomed in (pinch zoom)?
 *
 * In a match nothing may zoom the page, but a page can arrive there already
 * zoomed: menus keep pinch zoom. Then two fingers must be able to zoom out
 * again, so the game stops swallowing the pinch for as long as this is true
 * (see `body.is-zoomed` in styles.css).
 */

export function isPageZoomed(win = globalThis.window) {
  return (win?.visualViewport?.scale ?? 1) > 1.01;
}

export function watchPageZoom(win = window) {
  const sync = () => win.document.body.classList.toggle('is-zoomed', isPageZoomed(win));
  win.visualViewport?.addEventListener('resize', sync);
  sync();
}
