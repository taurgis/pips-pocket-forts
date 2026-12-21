/**
 * @file Central History API back-navigation stack for screens, modals, and overlays.
 *
 * Mirrors a LIFO stack of active UI layers onto `window.history` using only
 * standard `history.replaceState`, `history.pushState`, `history.go`, and
 * `popstate` (Safari/iOS 15+, Chrome/Edge 111+, Firefox 114+ — no Navigation API).
 *
 * Invariants:
 * - Zero extra history entries at the idle root menu (depth 0 uses `replaceState`
 *   on boot), so system Back on the root menu exits the PWA or tab cleanly.
 * - Never passes a URL argument to `pushState`/`replaceState`, keeping
 *   `location.pathname` and `location.search` (including `?pip-proof=1`) intact.
 * - Programmatic closes coalesce `history.go(-n)` in a microtask and set a
 *   re-entrancy guard so programmatic pops never trigger duplicate `onBack` runs
 *   and same-tick close+open transitions never race against async `history.go`.
 * - Browser Forward navigation to a stale entry from this session is bounced
 *   back immediately so closed modals and parental-gated pages never re-open.
 */

export const NAV_STATE_KEY = '__pipNav';

function makeSessionId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildHistoryState(baseState, session, depth, id) {
  const next = baseState && typeof baseState === 'object' ? { ...baseState } : {};
  next[NAV_STATE_KEY] = { session, depth, id: id || null };
  return next;
}

/**
 * Create a central back-navigation stack synchronized with `window.history`.
 *
 * @param {object} [options]
 * @param {Window|object} [options.win] window-like EventTarget (`addEventListener`/`removeEventListener`)
 * @param {History|object} [options.history] history-like object (`state`, `pushState`, `replaceState`, `go`)
 */
export function createBackNavigation(options = {}) {
  const win = options.win !== undefined ? options.win : (typeof window !== 'undefined' ? window : null);
  const hist = options.history !== undefined ? options.history : (win?.history || null);
  const canUseHistory = Boolean(
    hist
    && typeof hist.pushState === 'function'
    && typeof hist.replaceState === 'function'
    && typeof hist.go === 'function',
  );

  const sessionId = makeSessionId();
  /** @type {Array<{ id: string, kind: string, onBack: () => void }>} */
  const stack = [];
  let nextSeq = 1;
  let syncedDepth = 0;
  let pendingProgrammaticPop = 0;
  let syncScheduled = false;
  let disposed = false;

  const safeReplace = (depth, id) => {
    if (!canUseHistory) return;
    try {
      hist.replaceState(buildHistoryState(depth === 0 ? hist.state : null, sessionId, depth, id), '');
    } catch {
      // Ignore restricted history contexts (e.g. opaque sandboxed origins).
    }
  };

  const safePush = (depth, id) => {
    if (!canUseHistory) return;
    try {
      hist.pushState(buildHistoryState(null, sessionId, depth, id), '');
    } catch {
      // Ignore restricted history contexts.
    }
  };

  const syncNow = () => {
    syncScheduled = false;
    if (disposed || !canUseHistory) return;
    const targetDepth = stack.length;
    const delta = targetDepth - syncedDepth;
    if (delta < 0) {
      pendingProgrammaticPop += 1;
      syncedDepth = targetDepth;
      try {
        hist.go(delta);
      } catch {
        pendingProgrammaticPop = Math.max(0, pendingProgrammaticPop - 1);
      }
    } else if (delta > 0) {
      for (let depth = syncedDepth + 1; depth <= targetDepth; depth++) {
        safePush(depth, stack[depth - 1].id);
      }
      syncedDepth = targetDepth;
    }
  };

  const scheduleSync = () => {
    if (syncScheduled || disposed || !canUseHistory) return;
    syncScheduled = true;
    Promise.resolve().then(syncNow);
  };

  // Mark the initial root entry at depth 0 without adding a history entry.
  safeReplace(0, null);

  function removeById(id) {
    const index = stack.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    stack.splice(index, 1);
    scheduleSync();
    return true;
  }

  /**
   * Push a navigation layer onto the stack and mirror it to browser history.
   * Returns an unregister function to call when the layer closes programmatically.
   *
   * @param {string} kind
   * @param {() => void} onBack
   * @returns {() => boolean}
   */
  function push(kind, onBack) {
    const id = `nav-${nextSeq++}`;
    const entry = { id, kind, onBack };
    stack.push(entry);
    if (canUseHistory) {
      if (stack.length > syncedDepth) {
        safePush(stack.length, id);
        syncedDepth = stack.length;
      } else if (stack.length === syncedDepth) {
        safeReplace(stack.length, id);
      } else {
        scheduleSync();
      }
    }
    return () => removeById(id);
  }

  /**
   * Replace the top stack entry in place (or push if the stack is empty).
   *
   * @param {string} kind
   * @param {() => void} onBack
   * @returns {() => boolean}
   */
  function replaceTop(kind, onBack) {
    if (!stack.length) return push(kind, onBack);
    const id = `nav-${nextSeq++}`;
    stack[stack.length - 1] = { id, kind, onBack };
    if (canUseHistory) {
      if (stack.length === syncedDepth) {
        safeReplace(stack.length, id);
      } else if (stack.length > syncedDepth) {
        safePush(stack.length, id);
        syncedDepth = stack.length;
      } else {
        scheduleSync();
      }
    }
    return () => removeById(id);
  }

  /** Remove all active entries and synchronize back to the idle root menu (depth 0). */
  function clear() {
    if (!stack.length) return;
    stack.length = 0;
    scheduleSync();
  }

  function onPopState(event) {
    if (disposed) return;

    // Re-entrancy guard: ignore popstate fired by our own programmatic history.go().
    if (pendingProgrammaticPop > 0) {
      pendingProgrammaticPop -= 1;
      return;
    }

    const navState = event?.state?.[NAV_STATE_KEY];
    const fromThisSession = Boolean(navState && navState.session === sessionId && typeof navState.depth === 'number');

    // Forward navigation (or jump) to a stale entry beyond our live stack:
    // bounce back immediately without re-opening closed modals or gated pages.
    if (fromThisSession && navState.depth > syncedDepth) {
      const overshoot = navState.depth - syncedDepth;
      if (canUseHistory && overshoot > 0) {
        pendingProgrammaticPop += 1;
        try {
          hist.go(-overshoot);
        } catch {
          pendingProgrammaticPop = Math.max(0, pendingProgrammaticPop - 1);
        }
      }
      return;
    }

    // Idle root menu: no synthetic trap, let the browser exit / navigate normally.
    if (!stack.length) {
      syncedDepth = 0;
      return;
    }

    const targetDepth = fromThisSession
      ? Math.max(0, Math.min(navState.depth, stack.length - 1))
      : stack.length - 1;

    syncedDepth = targetDepth;

    const popped = [];
    while (stack.length > targetDepth) {
      popped.push(stack.pop());
    }
    for (const entry of popped) {
      entry.onBack?.();
    }
  }

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('popstate', onPopState);
  }

  return {
    push,
    replaceTop,
    clear,
    get depth() { return stack.length; },
    get top() { return stack.length ? stack[stack.length - 1] : null; },
    dispose() {
      disposed = true;
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('popstate', onPopState);
      }
    },
  };
}
