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
// Required export for regex assertion in tests/glowup.test.js.
// fallow-ignore-next-line unused-export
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
// Required export for regex assertion in tests/glowup.test.js.
// fallow-ignore-next-line unused-export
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
async function requestPersistentStorage() {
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
 * @returns {(reloadPage?: boolean) => Promise<void>} Service-worker update handle from VitePWA.
 */
export function initPWA({ onInstall, onIOSInstall, onOfflineReady, onInstalled, onUpdateReady }) {
  requestPersistentStorage();

  // registerType is 'prompt' (vite.config.js): a new version waits instead of
  // reloading the page in the middle of a level. We apply it only while the
  // app is hidden (child switched apps / locked the screen), so the next time
  // they look, the fresh version is simply there.
  let updatePending = false;
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      updatePending = true;
      if (document.visibilityState === 'hidden') update(true);
      else onUpdateReady?.(() => update(true));
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // An installed app can stay open for days: look for a new version every
      // 30 minutes and whenever the child comes back to the app.
      const check = () => { if (navigator.onLine !== false) registration.update().catch(() => {}); };
      setInterval(check, UPDATE_CHECK_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
    onOfflineReady() { onOfflineReady?.(); },
    onRegisterError() { /* HTTP LAN preview can still be played online. */ },
  });
  document.addEventListener('visibilitychange', () => {
    if (updatePending && document.visibilityState === 'hidden') {
      updatePending = false;
      update(true);
    }
  });

  if (isStandaloneMode()) {
    onInstall?.(null);
    return update;
  }

  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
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
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    onInstall?.(null);
    onInstalled?.();
  });

  // iOS/iPadOS Safari never fires beforeinstallprompt; offer a 2-step guide button.
  if (isIOSSafari() && typeof onIOSInstall === 'function') {
    onInstall?.(() => onIOSInstall());
  }

  return update;
}
