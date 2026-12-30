/**
 * @file Pure PWA shortcut and `window.launchQueue` boot routing helpers.
 *
 * Parses the `action` query parameter (`play` or `map`) from initial launches
 * and focused `launch_handler` relaunches, strips only `action` from the
 * address bar via `history.replaceState` (preserving `?pip-proof=1` and other
 * query/hash parameters), and never triggers audio before a user gesture.
 */

export const LAUNCH_ACTIONS = Object.freeze(['play', 'map']);

/**
 * Extract a supported shortcut action (`'play'` or `'map'`) from a query string
 * or full URL. Returns `null` when missing or unrecognized.
 *
 * @param {string|null|undefined} input - Search string (`?action=play`) or URL.
 * @returns {'play'|'map'|null}
 */
export function parseLaunchAction(input) {
  if (typeof input !== 'string' || !input) return null;
  let search = input;
  if (!input.startsWith('?')) {
    try {
      search = new URL(input, 'http://localhost').search;
    } catch {
      const qIndex = input.indexOf('?');
      search = qIndex >= 0 ? input.slice(qIndex) : '';
    }
  }
  const action = new URLSearchParams(search).get('action');
  return LAUNCH_ACTIONS.includes(action) ? action : null;
}

/**
 * Return a relative URL with only the `action` query parameter removed,
 * preserving pathname, all other query parameters (e.g. `pip-proof=1`), and
 * hash. Returns `null` when no `action` parameter is present.
 *
 * @param {{ pathname?: string, search?: string, hash?: string }|null|undefined} locationLike
 * @returns {string|null}
 */
export function stripActionParam(locationLike) {
  const search = locationLike?.search;
  if (typeof search !== 'string' || !search) return null;
  const params = new URLSearchParams(search);
  if (!params.has('action')) return null;
  params.delete('action');
  const nextSearch = params.toString();
  const pathname = locationLike.pathname || '';
  const hash = locationLike.hash || '';
  return `${pathname}${nextSearch ? `?${nextSearch}` : ''}${hash}`;
}

/**
 * Remove the `action` query parameter from the browser address bar without
 * triggering a navigation or dropping unrelated query parameters.
 *
 * @param {Window|null|undefined} win
 * @returns {boolean} True when `history.replaceState` was called.
 */
export function clearLaunchAction(win) {
  const nextUrl = stripActionParam(win?.location);
  if (nextUrl === null) return false;
  try {
    if (typeof win.history?.replaceState === 'function') {
      win.history.replaceState(win.history.state ?? null, '', nextUrl);
      return true;
    }
  } catch {
    // Sandboxed frames or restricted origins may disallow replaceState.
  }
  return false;
}

/**
 * Dispatch a parsed launch action to its screen handler.
 *
 * @param {'play'|'map'|null} action
 * @param {{ onPlay: () => void, onMap: () => void }} handlers
 * @returns {boolean} True when a known shortcut action was routed.
 */
export function routeLaunchAction(action, handlers) {
  if (action === 'play') {
    handlers.onPlay();
    return true;
  }
  if (action === 'map') {
    handlers.onMap();
    return true;
  }
  return false;
}

/**
 * What the shortcuts and a plain start do.
 *
 * @param {Object} game
 * @param {() => boolean} game.battleOn - A battle is being played. A shortcut must not throw it away: the
 *   game only comes to the front.
 * @param {() => boolean} game.resting - Today's play time is used up: "Play now" then gets the rest card,
 *   which needs the menu under it to close onto.
 * @param {() => void} game.showMenu
 * @param {() => void} game.play
 * @param {() => void} game.openMap
 * @returns {{ onPlay: () => void, onMap: () => void, onDefault: () => void }}
 */
export function createLaunchHandlers({ battleOn, resting, showMenu, play, openMap }) {
  return {
    onPlay() {
      if (battleOn()) return;
      if (resting()) showMenu();
      play();
    },
    onMap() {
      if (!battleOn()) openMap();
    },
    onDefault: () => showMenu(),
  };
}

/**
 * Route the initial page boot and subscribe to `window.launchQueue` for
 * `launch_handler: focus-existing` relaunches.
 *
 * @param {Window} win
 * @param {{ onPlay: () => void, onMap: () => void, onDefault: () => void }} handlers
 * @returns {'play'|'map'|null} The initial shortcut action handled, if any.
 */
export function initLaunchRouting(win, handlers) {
  const initialHref = win?.location?.href || null;
  const initialAction = parseLaunchAction(win?.location?.search);
  let pendingInitialHref = initialAction ? initialHref : null;

  if (routeLaunchAction(initialAction, handlers)) {
    clearLaunchAction(win);
  } else {
    handlers.onDefault();
  }

  if (win?.launchQueue && typeof win.launchQueue.setConsumer === 'function') {
    win.launchQueue.setConsumer((launchParams) => {
      const targetURL = launchParams?.targetURL;
      if (pendingInitialHref && targetURL === pendingInitialHref) {
        pendingInitialHref = null;
        return;
      }
      pendingInitialHref = null;
      const action = parseLaunchAction(targetURL);
      if (routeLaunchAction(action, handlers)) {
        clearLaunchAction(win);
      }
    });
  }

  return initialAction;
}
