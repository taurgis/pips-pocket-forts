/**
 * @file Progressive Web App registration and cross-platform install helper.
 *
 * Registers the VitePWA-generated service worker for offline play, exposes the
 * Chromium `beforeinstallprompt` flow when available, and detects iOS/iPadOS
 * Safari so the UI can show a friendly 2-step "Add to Home Screen" guide.
 */

import { registerSW } from 'virtual:pwa-register';
import {
  isStandaloneMode,
  isIOSSafari,
  requestPersistentStorage,
  initPWA as initPWACore,
} from './pwa-core.js';

export { isStandaloneMode, isIOSSafari, requestPersistentStorage };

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
export function initPWA(handlers) {
  return initPWACore(handlers, { registerSW });
}
