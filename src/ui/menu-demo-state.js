/**
 * @file Pure state helpers for the main-menu attract battle pause and fade guard.
 */

/**
 * Create initial menu demo playback state, defaulting to paused when reduced
 * motion (`calmMotion`) is active.
 *
 * @param {boolean} [initialCalmMotion=false]
 * @returns {{ paused: boolean, demoSwitch: { hold: number, fading: boolean } | null, elapsed: number }}
 */
export function createMenuDemoState(initialCalmMotion = false) {
  return {
    paused: Boolean(initialCalmMotion),
    demoSwitch: null,
    elapsed: 0,
  };
}

/**
 * Update the menu demo pause state. Pausing during an active cross-fade cancels
 * the pending island switch so the scene is never left dimmed.
 *
 * @param {{ paused: boolean, demoSwitch: { hold: number, fading: boolean } | null }} demoState
 * @param {boolean} paused
 * @returns {{ paused: boolean, clearedFade: boolean }}
 */
export function setMenuDemoPaused(demoState, paused) {
  demoState.paused = Boolean(paused);
  let clearedFade = false;
  if (demoState.paused && demoState.demoSwitch?.fading) {
    demoState.demoSwitch = null;
    clearedFade = true;
  }
  return { paused: demoState.paused, clearedFade };
}

/**
 * Sync reduced-motion changes into the menu demo state: enabling calm motion
 * pauses the attract battle and cancels any active cross-fade.
 *
 * @param {{ paused: boolean, demoSwitch: { hold: number, fading: boolean } | null }} demoState
 * @param {boolean} calm
 * @returns {{ paused: boolean, clearedFade: boolean }}
 */
export function syncMenuDemoCalmMotion(demoState, calm) {
  if (calm) return setMenuDemoPaused(demoState, true);
  return { paused: demoState.paused, clearedFade: false };
}

/**
 * Returns true only when the main-menu attract battle should advance its
 * simulation, island-switch timer, and ambient animations.
 *
 * @param {{ paused: boolean }} demoState
 * @param {{ screenState: string, modalPaused: boolean }} context
 * @returns {boolean}
 */
export function shouldStepMenuDemo(demoState, { screenState, modalPaused }) {
  return screenState === 'menu' && !modalPaused && !demoState.paused;
}
