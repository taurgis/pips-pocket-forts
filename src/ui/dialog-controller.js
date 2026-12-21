/**
 * @file Shared modal dialog controller.
 *
 * Coordinates focus trapping, Escape dismissal, single-dialog exclusivity,
 * focus restoration, and background isolation (`inert` + `aria-hidden="true"`)
 * across `#modal`, Sticker Album (`.pa-overlay`), and Daily Island (`.pd-overlay`).
 *
 * Keeps Safari/iOS 15 compatibility: `inert` is applied for modern browsers
 * while `aria-hidden="true"` and an explicit Tab/Shift+Tab trap backstop
 * Safari 15.0–15.4.
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const BACKGROUND_IDS = [
  'scene-wrap',
  'menu',
  'level-select',
  'game-hud',
  'game-bottom',
  'camera-controls',
  'feature-layer',
  'update-banner',
];

const DOCUMENT_POSITION_FOLLOWING = 4;

/**
 * Check whether an element and its ancestors inside `root` are visible and interactable.
 * @param {Element} el
 * @param {Element} root
 * @returns {boolean}
 */
function isVisibleInContainer(el, root) {
  if (!el || el.disabled || el.hidden) return false;
  if (el.getAttribute?.('tabindex') === '-1') return false;
  let cur = el;
  while (cur && cur !== root) {
    if (cur.hidden || cur.classList?.contains('is-hidden')) return false;
    if (cur.hasAttribute?.('inert') || cur.getAttribute?.('aria-hidden') === 'true') return false;
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Return visible, keyboard-focusable elements within `container` in DOM order.
 * Never matches SVG `<use href="...">` because links use `a[href]`.
 *
 * @param {Element|null} container
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return [];
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter((el) => isVisibleInContainer(el, container));
}

/**
 * Compare whether node `a` appears before node `b` in document order.
 * @param {Node|null} a
 * @param {Node|null} b
 * @returns {boolean}
 */
function precedes(a, b) {
  if (!a || !b || a === b || typeof a.compareDocumentPosition !== 'function') return false;
  return Boolean(a.compareDocumentPosition(b) & DOCUMENT_POSITION_FOLLOWING);
}

/**
 * Create a dialog controller bound to `doc` (defaults to global `document`).
 * @param {Document} [doc]
 */
export function createDialogController(explicitDoc = null) {
  let active = null;
  let isolated = [];
  let closing = false;
  let listenerDoc = null;

  const getDoc = () => explicitDoc || (typeof document !== 'undefined' ? document : null);

  function isolateBackground(dialogRoot) {
    const doc = getDoc();
    if (!doc || isolated.length > 0) return;
    for (const id of BACKGROUND_IDS) {
      const el = doc.getElementById?.(id);
      if (!el || el === dialogRoot || el.contains?.(dialogRoot)) continue;
      isolated.push({
        el,
        hadInert: Boolean(el.hasAttribute?.('inert')),
        prevAriaHidden: el.getAttribute?.('aria-hidden') ?? null,
      });
      el.setAttribute?.('inert', '');
      el.inert = true;
      el.setAttribute?.('aria-hidden', 'true');
    }
  }

  function restoreBackground() {
    if (!isolated.length) return;
    for (const { el, hadInert, prevAriaHidden } of isolated) {
      if (!hadInert) {
        el.removeAttribute?.('inert');
        el.inert = false;
      }
      if (prevAriaHidden === null) el.removeAttribute?.('aria-hidden');
      else el.setAttribute?.('aria-hidden', prevAriaHidden);
    }
    isolated = [];
  }

  function handleTab(event) {
    const doc = getDoc();
    if (!active || !doc) return;
    const container = active.element;
    const focusable = getFocusableElements(container);
    if (!focusable.length) {
      event.preventDefault();
      container.focus?.({ preventScroll: true });
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = doc.activeElement;
    const inside = Boolean(current && container.contains?.(current));

    if (!inside) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus?.();
      return;
    }

    if (event.shiftKey) {
      if (current === first || current === container || precedes(current, first)) {
        event.preventDefault();
        last.focus?.();
      }
    } else if (current === last || precedes(last, current)) {
      event.preventDefault();
      first.focus?.();
    }
  }

  function onKeyDown(event) {
    if (!active) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (active.onEscape) active.onEscape(event);
      else closeActiveDialog();
      return;
    }
    if (event.key === 'Tab') {
      handleTab(event);
      return;
    }
    active.onKeyDown?.(event);
  }

  function attachKeyListener() {
    const doc = getDoc();
    if (!doc) return;
    if (listenerDoc && listenerDoc !== doc) {
      listenerDoc.removeEventListener?.('keydown', onKeyDown, true);
    }
    listenerDoc = doc;
    doc.addEventListener?.('keydown', onKeyDown, true);
  }

  function detachKeyListener() {
    listenerDoc?.removeEventListener?.('keydown', onKeyDown, true);
    listenerDoc = null;
  }

  function cleanupActive(restoreFocus) {
    if (!active) return;
    const opener = active.opener;
    active = null;
    detachKeyListener();
    restoreBackground();
    if (restoreFocus && opener && opener.isConnected !== false) {
      opener.focus?.();
    }
  }

  /**
   * Register a dialog as active. Enforces single-dialog exclusivity by closing
   * any previously active dialog first.
   *
   * @param {object} config
   * @param {HTMLElement} config.element - Focus-trap container (e.g. `#modal-card`, `.pa-overlay`).
   * @param {HTMLElement} [config.root] - Outer dialog root excluded from background isolation.
   * @param {(opts?: { restoreFocus?: boolean }) => void} config.onClose - Callback to dismiss this dialog.
   * @param {(event: KeyboardEvent) => void} [config.onEscape] - Optional custom Escape handler.
   * @param {(event: KeyboardEvent) => void} [config.onKeyDown] - Optional handler for non-Tab/Escape keys.
   * @param {HTMLElement|null} [config.opener] - Explicit trigger element to restore focus to on close.
   */
  function open(config) {
    const { element, root = element, onClose, onEscape = null, onKeyDown: extraKeyDown = null } = config;
    if (!element) return;
    const doc = getDoc();

    if (active && active.element === element) {
      active.root = root;
      active.onClose = onClose;
      active.onEscape = onEscape;
      active.onKeyDown = extraKeyDown;
      return;
    }

    let inheritedOpener = null;
    if (active) {
      const currentFocus = doc?.activeElement;
      if (currentFocus && active.root?.contains?.(currentFocus)) {
        inheritedOpener = active.opener;
      }
      closeActiveDialog({ restoreFocus: false });
    }

    const opener = config.opener !== undefined
      ? config.opener
      : (inheritedOpener || doc?.activeElement || null);

    active = {
      element,
      root,
      onClose,
      onEscape,
      onKeyDown: extraKeyDown,
      opener,
    };
    isolateBackground(root);
    attachKeyListener();
  }

  /**
   * Unregister `element` after it has closed itself.
   * @param {HTMLElement|null} element
   * @param {{ restoreFocus?: boolean }} [options]
   */
  function close(element, { restoreFocus = true } = {}) {
    if (!active || active.element !== element) return;
    cleanupActive(restoreFocus);
  }

  /**
   * Programmatically close whichever dialog is currently active.
   * @param {{ restoreFocus?: boolean }} [options]
   * @returns {boolean} True if an active dialog was closed.
   */
  function closeActiveDialog({ restoreFocus = true } = {}) {
    if (!active || closing) return false;
    const target = active;
    closing = true;
    try {
      target.onClose?.({ restoreFocus });
    } finally {
      closing = false;
      if (active === target) cleanupActive(restoreFocus);
    }
    return true;
  }

  return {
    open,
    close,
    closeActiveDialog,
    getActive: () => active,
  };
}

export const dialogController = createDialogController();
