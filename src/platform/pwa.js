/**
 * @file Progressive Web App registration and cross-platform install helper.
 *
 * Registers the VitePWA-generated service worker for offline play, exposes the
 * Chromium `beforeinstallprompt` flow when available, and detects iOS/iPadOS
 * Safari so the UI can show a friendly 2-step "Add to Home Screen" guide.
 */

import { registerSW } from 'virtual:pwa-register';

/** How often an open app checks GitHub Pages for a new version. */
const UPDATE_CHECK_MS = 30 * 60 * 1000;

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
    return Boolean(win.matchMedia?.('(display-mode: standalone)').matches);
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
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return !isOtherBrowser;
}

/**
 * Ask the browser to keep our storage (save game + offline cache) even when the
 * device is low on space. Safari 15.2+, Chrome and Firefox support this; older
 * browsers simply skip it. Installed (Home Screen) apps on iOS are also exempt
 * from Safari's 7-day cleanup of website data.
 *
 * @returns {Promise<boolean>} Whether storage is (now) persistent.
 */
export async function requestPersistentStorage() {
  try {
    const storage = navigator.storage;
    if (!storage || typeof storage.persist !== 'function') return false;
    if (typeof storage.persisted === 'function' && await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

/**
 * Register the service worker and wire install callbacks.
 *
 * @param {Object} handlers - Lifecycle callbacks for the UI.
 * @param {(trigger: (() => void)|null) => void} [handlers.onInstall] - Called with an install trigger function or `null` to hide the button.
 * @param {() => void} [handlers.onIOSInstall] - Opens the localized iOS 2-step install modal.
 * @param {() => void} [handlers.onOfflineReady] - Called when precaching finishes.
 * @param {() => void} [handlers.onInstalled] - Called after installation completes.
 * @param {(apply: () => void) => void} [handlers.onUpdateReady] - A new version is waiting; call `apply` to reload into it.
 * @param {() => boolean} [handlers.canApplyUpdate] - Returns true only on safe screens where reloading will not wipe active match progress.
 * @returns {{ update: (reloadPage?: boolean) => Promise<void>, flushPendingUpdate: () => boolean, dispose: () => void }} PWA lifecycle handle.
 */
export function initPWA({
  onInstall,
  onIOSInstall,
  onOfflineReady,
  onInstalled,
  onUpdateReady,
  canApplyUpdate,
} = {}) {
  requestPersistentStorage();

  // registerType is 'prompt' (vite.config.js): a new version waits instead of
  // reloading the page in the middle of a level. We apply it only when
  // canApplyUpdate() confirms the player is on a safe screen (menu / map).
  let updatePending = false;
  let reloadPending = false;
  let disposed = false;
  const cleanups = [];

  const canApply = () => (typeof canApplyUpdate === 'function' ? Boolean(canApplyUpdate()) : true);
  const reloadPage = () => {
    reloadPending = false;
    updatePending = false;
    window.location.reload();
  };

  let update = () => Promise.resolve();
  const applyUpdate = () => {
    updatePending = false;
    return update(true);
  };

  const flushPendingUpdate = () => {
    if (!canApply()) return false;
    if (reloadPending) {
      reloadPage();
      return true;
    }
    if (updatePending) {
      applyUpdate();
      return true;
    }
    return false;
  };

  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      updatePending = true;
      if (document.visibilityState === 'hidden' && canApply()) {
        applyUpdate();
      } else {
        onUpdateReady?.(() => { applyUpdate(); });
      }
    },
    onNeedReload() {
      updatePending = false;
      if (canApply()) {
        reloadPage();
      } else {
        reloadPending = true;
      }
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration || disposed) return;
      // An installed app can stay open for days: look for a new version every
      // 30 minutes, whenever the child comes back to the app, and on reconnect.
      let checking = false;
      const check = () => {
        if (disposed || checking || navigator.onLine === false) return;
        checking = true;
        try {
          Promise.resolve(registration.update())
            .catch(() => {})
            .finally(() => { checking = false; });
        } catch {
          checking = false;
        }
      };
      const intervalId = setInterval(check, UPDATE_CHECK_MS);
      const onVisible = () => {
        if (document.visibilityState === 'visible') check();
      };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', check);
      cleanups.push(() => clearInterval(intervalId));
      cleanups.push(() => document.removeEventListener('visibilitychange', onVisible));
      cleanups.push(() => window.removeEventListener('online', check));
    },
    onOfflineReady() { onOfflineReady?.(); },
    onRegisterError(error) {
      console.warn('Service worker registration failed', error);
    },
  });

  const onHiddenApply = () => {
    if (document.visibilityState !== 'hidden' || !canApply()) return;
    if (reloadPending) {
      reloadPage();
    } else if (updatePending) {
      applyUpdate();
    }
  };
  document.addEventListener('visibilitychange', onHiddenApply);
  cleanups.push(() => document.removeEventListener('visibilitychange', onHiddenApply));

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      cleanup();
    }
  };

  const handle = { update, flushPendingUpdate, dispose };

  if (isStandaloneMode()) {
    onInstall?.(null);
    return handle;
  }

  let deferredPrompt = null;
  const onBeforeInstallPrompt = (event) => {
    event.preventDefault();
    deferredPrompt = event;
    onInstall?.(async () => {
      if (!deferredPrompt) return;
      const prompt = deferredPrompt;
      deferredPrompt = null;
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') onInstall?.(null);
    });
  };
  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  cleanups.push(() => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt));

  const onAppInstalled = () => {
    deferredPrompt = null;
    onInstall?.(null);
    onInstalled?.();
  };
  window.addEventListener('appinstalled', onAppInstalled);
  cleanups.push(() => window.removeEventListener('appinstalled', onAppInstalled));

  // iOS/iPadOS Safari never fires beforeinstallprompt; offer a 2-step guide button.
  if (isIOSSafari() && typeof onIOSInstall === 'function') {
    onInstall?.(() => onIOSInstall());
  }

  return handle;
}
