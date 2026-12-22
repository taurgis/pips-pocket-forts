/**
 * @file Pure Progressive Web App detection and lifecycle orchestration.
 *
 * Kept free of Vite virtual modules (`virtual:pwa-register`) so Node unit tests
 * can import and exercise every helper and lifecycle path with mock browser
 * dependencies. `src/platform/pwa.js` binds the real `registerSW` entry point.
 */

/** After tapping Update, reload at the latest after this long (ms). */
const UPDATE_RELOAD_FALLBACK_MS = 2500;
/** How often an open app checks GitHub Pages for a new version. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

/**
 * Return true when the app is already running as an installed standalone PWA.
 *
 * @param {Window|null} [win] - Optional window stub for unit tests.
 * @returns {boolean}
 */
export function isStandaloneMode(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try {
    if (win.navigator?.standalone === true) return true;
    return Boolean(
      win.matchMedia?.('(display-mode: standalone)')?.matches
      || win.matchMedia?.('(display-mode: minimal-ui)')?.matches,
    );
  } catch {
    return false;
  }
}

/**
 * Return true on iOS/iPadOS Safari when the app is NOT yet installed.
 * Excludes alternative iOS browsers whose share sheets differ.
 *
 * @param {Window|null} [win] - Optional window stub for unit tests.
 * @returns {boolean}
 */
export function isIOSSafari(win = typeof window !== 'undefined' ? window : null) {
  if (!win || isStandaloneMode(win)) return false;
  const nav = win.navigator || {};
  const ua = String(nav.userAgent || '');
  const isIOS = /iPhone|iPad|iPod/i.test(ua)
    || (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1);
  if (!isIOS) return false;
  if (!/Safari\//i.test(ua)) return false; // in-app WebViews (no Share > Add to Home Screen)
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo/i.test(ua);
  return !isOtherBrowser;
}

/**
 * Ask the browser to keep our storage (save game + offline cache) even when the
 * device is low on space. Safari 15.2+, Chrome and Firefox support this; older
 * browsers simply skip it. Installed (Home Screen) apps on iOS are also exempt
 * from Safari's 7-day cleanup of website data.
 *
 * @param {Navigator|null} [nav] - Optional navigator stub for unit tests.
 * @returns {Promise<boolean>} Whether storage is (now) persistent.
 */
export async function requestPersistentStorage(nav = typeof navigator !== 'undefined' ? navigator : null) {
  try {
    const storage = nav?.storage;
    if (!storage || typeof storage.persist !== 'function') return false;
    if (typeof storage.persisted === 'function' && await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

/**
 * Register the service worker and wire install/update lifecycle callbacks using
 * injectable platform dependencies.
 *
 * @param {Object} [handlers] - Lifecycle callbacks for the UI.
 * @param {(trigger: (() => void)|null) => void} [handlers.onInstall] - Called with an install trigger function or `null` to hide the button.
 * @param {() => void} [handlers.onIOSInstall] - Opens the localized iOS 2-step install modal.
 * @param {() => void} [handlers.onOfflineReady] - Called when precaching finishes.
 * @param {() => void} [handlers.onInstalled] - Called after installation completes.
 * @param {(apply: () => void) => void} [handlers.onUpdateReady] - A new version is waiting; call `apply` to reload into it.
 * @param {() => boolean} [handlers.canApplyUpdate] - False while a level (or its result) or a dialog is on screen: a reload then would wipe it.
 * @param {Location|null} [deps.location] - Location implementation (for the onNeedReload page reload).
 * @param {Object} [deps] - Platform dependencies for unit testing.
 * @param {(options: Object) => ((reloadPage?: boolean) => Promise<void>)} deps.registerSW - VitePWA `registerSW` function.
 * @param {Window|null} [deps.win] - Window implementation.
 * @param {Document|null} [deps.doc] - Document implementation.
 * @param {Navigator|null} [deps.nav] - Navigator implementation.
 * @param {typeof setInterval|null} [deps.setIntervalFn] - Interval scheduler.
 * @param {number} [deps.updateCheckMs] - Periodic update check interval in ms.
 * @returns {(reloadPage?: boolean) => Promise<void>} Service-worker update handle from VitePWA.
 */
export function initPWA(
  { onInstall, onIOSInstall, onOfflineReady, onInstalled, onUpdateReady, canApplyUpdate } = {},
  deps = {},
) {
  const {
    registerSW,
    win = typeof window !== 'undefined' ? window : null,
    doc = typeof document !== 'undefined' ? document : null,
    setIntervalFn = typeof setInterval === 'function' ? setInterval : null,
    setTimeoutFn = typeof setTimeout === 'function' ? setTimeout : null,
    updateCheckMs = UPDATE_CHECK_MS,
  } = deps;
  const nav = 'nav' in deps
    ? deps.nav
    : (win?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null));

  requestPersistentStorage(nav);

  // registerType is 'prompt' (vite.config.js): a new version waits instead of
  // reloading the page in the middle of a level. We apply it automatically only
  // while the app is hidden (child switched apps / locked the screen) AND
  // canApplyUpdate() says no battle is in progress, so the next time they look
  // the fresh version is simply there. While visible, only the banner offers it:
  // the page never reloads under a child's eyes without them tapping.
  const canApply = () => (typeof canApplyUpdate === 'function' ? Boolean(canApplyUpdate()) : true);
  const isHidden = () => doc?.visibilityState === 'hidden';
  const location = 'location' in deps ? deps.location : (win?.location ?? null);
  let updatePending = false;
  let reloadPending = false;
  let registrationRef = null;
  // Apply a waiting version. VitePWA's update(true) only reloads on workbox's
  // 'controlling' event, which an iOS home-screen app (standalone) can miss,
  // so the "Update" button seemed to do nothing. Belt and braces: also tell
  // the waiting worker to activate, reload on controllerchange, and reload
  // anyway after a short wait so a tap always does something.
  const applyUpdate = (tapped = false) => {
    let done = false;
    let controlled = false;
    const reload = () => {
      if (done) return;
      done = true;
      // An automatic update may only reload while the app is still hidden and
      // safe: the child can be back before the new worker takes over (iOS even
      // freezes hidden pages, so the fallback timer fires on return).
      if (tapped || (isHidden() && canApply())) {
        location?.reload();
        return;
      }
      reloadPending = true;
      onUpdateReady?.(() => {
        reloadPending = false;
        if (controlled) location?.reload();
        else applyUpdate(true);
      });
    };
    nav?.serviceWorker?.addEventListener?.('controllerchange', () => { controlled = true; reload(); }, { once: true });
    try { Promise.resolve(update(true)).catch(() => {}); } catch { /* fall back below */ }
    try { registrationRef?.waiting?.postMessage({ type: 'SKIP_WAITING' }); } catch { /* worker gone */ }
    if (typeof setTimeoutFn === 'function') setTimeoutFn(reload, UPDATE_RELOAD_FALLBACK_MS);
  };
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (isHidden() && canApply()) {
        updatePending = false;
        applyUpdate();
      } else {
        updatePending = true;
        onUpdateReady?.(() => {
          updatePending = false;
          applyUpdate(true);
        });
      }
    },
    // A new worker took control (another tab applied it): reload only when safe.
    onNeedReload() {
      updatePending = false;
      if (isHidden() && canApply()) location?.reload();
      else reloadPending = true;
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      registrationRef = registration;
      // An installed app can stay open for days: look for a new version every
      // 30 minutes and whenever the child comes back to the app.
      const check = () => {
        if (nav?.onLine !== false) {
          Promise.resolve(registration.update()).catch(() => {});
        }
      };
      if (typeof setIntervalFn === 'function') setIntervalFn(check, updateCheckMs);
      doc?.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'visible') check();
      });
    },
    onOfflineReady() { onOfflineReady?.(); },
    onRegisterError() { /* HTTP LAN preview can still be played online. */ },
  });

  doc?.addEventListener('visibilitychange', () => {
    if (!isHidden() || !canApply()) return;
    if (reloadPending) {
      reloadPending = false;
      location?.reload();
    } else if (updatePending) {
      updatePending = false;
      applyUpdate();
    }
  });

  if (isStandaloneMode(win)) {
    onInstall?.(null);
    return update;
  }

  let deferredPrompt = null;
  win?.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    onInstall?.(async () => {
      if (!deferredPrompt) return;
      const prompt = deferredPrompt;
      deferredPrompt = null;
      // The prompt works once: accepted or dismissed, hide the button until the
      // browser fires a fresh beforeinstallprompt (from PR #43).
      try {
        await prompt.prompt();
        await prompt.userChoice;
      } finally {
        onInstall?.(null);
      }
    });
  });

  win?.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    onInstall?.(null);
    onInstalled?.();
  });

  // iOS/iPadOS Safari never fires beforeinstallprompt; offer a 2-step guide button.
  if (isIOSSafari(win) && typeof onIOSInstall === 'function') {
    onInstall?.(() => onIOSInstall());
  }

  return update;
}
