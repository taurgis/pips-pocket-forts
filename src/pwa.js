/**
 * @file Progressive Web App registration and cross-platform install helper.
 *
 * Registers the VitePWA-generated service worker for offline play, exposes the
 * Chromium `beforeinstallprompt` flow when available, and detects iOS/iPadOS
 * Safari so the UI can show a friendly 2-step "Add to Home Screen" guide.
 */

import { registerSW } from 'virtual:pwa-register';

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
 * Register the service worker and wire install callbacks.
 *
 * @param {Object} handlers - Lifecycle callbacks for the UI.
 * @param {(trigger: (() => void)|null) => void} [handlers.onInstall] - Called with an install trigger function or `null` to hide the button.
 * @param {() => void} [handlers.onIOSInstall] - Opens the localized iOS 2-step install modal.
 * @param {() => void} [handlers.onOfflineReady] - Called when precaching finishes.
 * @param {() => void} [handlers.onInstalled] - Called after installation completes.
 * @returns {(reloadPage?: boolean) => Promise<void>} Service-worker update handle from VitePWA.
 */
export function initPWA({ onInstall, onIOSInstall, onOfflineReady, onInstalled }) {
  const update = registerSW({
    immediate: true,
    onOfflineReady() { onOfflineReady?.(); },
    onRegisterError() { /* HTTP LAN preview can still be played online. */ },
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
