/**
 * @file Shared feature dialog shell.
 *
 * Mounts feature overlays (Album, Daily, future sheets) inside the same core
 * `.modal` / `.modal-backdrop` / `.modal-card` / `.icon-button.modal-close`
 * chrome used by `src/ui/ui.js`, with `Escape` dismissal, opener focus
 * restoration, and `Tab`/`Shift+Tab` focus trapping.
 */

const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function isVisibleFocusable(el) {
  if (!el || el.hidden) return false;
  if (typeof el.closest === 'function' && el.closest('[hidden], .is-hidden')) return false;
  return true;
}

/**
 * Open a modal dialog using the shared core chrome and keyboard focus trap.
 *
 * @param {object} options
 * @param {string} options.label Accessible dialog name (`aria-label`).
 * @param {string} options.closeLabel Accessible label for the close button.
 * @param {string} [options.overlayClass] Extra class name(s) on the overlay wrapper.
 * @param {string} [options.cardClass] Extra class name(s) on the `.modal-card` dialog.
 * @param {boolean} [options.calm] Suppresses entrance animation when calm motion is active.
 * @param {string} [options.contentHtml] Inner HTML appended after the shared close button.
 * @param {string|((card: HTMLElement) => HTMLElement|null)} [options.initialFocus]
 * @param {(event: KeyboardEvent) => void} [options.onKeyDown] Extra key handler (e.g. arrow paging).
 * @param {() => void} [options.onClose] Called once when the dialog closes.
 * @param {Document} [options.doc] Document override for tests.
 */
export function openFeatureDialog({
  label,
  closeLabel,
  overlayClass = '',
  cardClass = '',
  calm = false,
  contentHtml = '',
  initialFocus = '.modal-close',
  onKeyDown = null,
  onClose = null,
  doc = document,
}) {
  const opener = doc.activeElement;
  const overlay = doc.createElement('div');
  overlay.className = ['modal', 'feature-dialog', overlayClass, calm ? 'is-calm' : ''].filter(Boolean).join(' ');
  overlay.setAttribute('role', 'presentation');

  const backdrop = doc.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('data-dialog-close', '');

  const card = doc.createElement('section');
  card.className = ['modal-card', cardClass].filter(Boolean).join(' ');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', label);
  card.innerHTML = `<button type="button" class="icon-button modal-close" data-dialog-close aria-label="${closeLabel}">${CLOSE_ICON}</button>
      ${contentHtml}`;

  overlay.appendChild(backdrop);
  overlay.appendChild(card);

  const closeButton = card.querySelector('.modal-close');
  let closed = false;

  function focusables() {
    return [...card.querySelectorAll(FOCUSABLE)].filter(isVisibleFocusable);
  }

  function close(options) {
    if (closed) return;
    closed = true;
    overlay.remove();
    doc.removeEventListener('keydown', handleKeyDown, true);
    onClose?.(options);
    if (opener && opener.isConnected !== false) opener.focus?.();
  }

  function handleKeyDown(event) {
    if (closed) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = doc.activeElement;
      const inside = typeof card.contains === 'function' ? card.contains(active) : items.includes(active);
      if (event.shiftKey) {
        if (!inside || active === first) {
          last.focus();
          event.preventDefault();
        }
      } else if (!inside || active === last) {
        first.focus();
        event.preventDefault();
      }
      return;
    }
    onKeyDown?.(event);
  }

  overlay.addEventListener('click', (event) => {
    const closer = event.target?.closest?.('[data-dialog-close]');
    if (closer) close();
  });

  doc.body.appendChild(overlay);
  doc.addEventListener('keydown', handleKeyDown, true);

  const focusInitial = () => {
    if (closed) return;
    const target = typeof initialFocus === 'function'
      ? initialFocus(card)
      : card.querySelector(initialFocus);
    (target || closeButton)?.focus?.();
  };

  return { overlay, card, closeButton, close, focusInitial };
}
