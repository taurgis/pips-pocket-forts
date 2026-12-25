/**
 * @file How high Pip's sentence stands at the bottom of a match, as `--dock` on
 * the body. On a phone held upright the round buttons sit just above it, in the
 * strip the camera keeps free, and not on top of a fort.
 */
export function watchBottomDock(win = window) {
  const doc = win.document;
  const card = doc.querySelector('#game-bottom .coach-card');
  if (!card) return;
  const sync = () => {
    const rect = card.getBoundingClientRect();
    if (rect.height) doc.body.style.setProperty('--dock', `${Math.round(win.innerHeight - rect.top)}px`);
  };
  // The sentence grows and shrinks with its language and with a hint.
  if (win.ResizeObserver) new win.ResizeObserver(sync).observe(card);
  win.addEventListener('resize', sync);
  sync();
}
