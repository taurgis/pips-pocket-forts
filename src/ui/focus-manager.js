/**
 * @file Shared keyboard focus handoff and WAI-ARIA tablist helpers.
 *
 * Keeps keyboard focus predictable across screen transitions and interactive
 * tablists without destructive DOM re-renders (WCAG 2.2 SC 2.4.3 & SC 4.1.2).
 */

const NATIVELY_FOCUSABLE_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

function isNativelyFocusable(element) {
  const tag = element.tagName?.toUpperCase();
  if (!tag) return false;
  if (NATIVELY_FOCUSABLE_TAGS.has(tag)) return true;
  return tag === 'A' && Boolean(element.hasAttribute?.('href'));
}

/**
 * Move keyboard focus to a screen heading or primary control.
 *
 * Non-interactive targets (such as headings) automatically receive
 * `tabindex="-1"` so programmatic focus succeeds without adding them to the
 * natural Tab order.
 *
 * @param {HTMLElement | null | undefined} element
 * @param {{ preventScroll?: boolean }} [options]
 * @returns {boolean} True when focus was applied to a connected element.
 */
export function focusScreen(element, options = {}) {
  if (!element || typeof element.focus !== 'function') return false;
  if (element.isConnected === false) return false;
  if (!isNativelyFocusable(element) && !element.hasAttribute?.('tabindex')) {
    element.setAttribute?.('tabindex', '-1');
  }
  const preventScroll = Boolean(options.preventScroll);
  try {
    element.focus({ preventScroll });
  } catch {
    element.focus();
  }
  return true;
}

/**
 * Bind WAI-ARIA `tablist` roving-tabindex and arrow-key navigation to a
 * container of `role="tab"` buttons.
 *
 * Supports `ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `Home`, and
 * `End` with wrap-around, plus click delegation, updating tab attributes in
 * place so the active tab node is never detached.
 *
 * @param {HTMLElement | null | undefined} container
 * @param {{
 *   tabSelector?: string,
 *   activeClass?: string,
 *   onSelect?: (tab: HTMLElement, index: number) => void,
 * }} [options]
 * @returns {{
 *   activate: (tabOrIndex: HTMLElement | number, opts?: { focus?: boolean, notify?: boolean }) => HTMLElement | null,
 *   sync: (tabOrIndex: HTMLElement | number) => HTMLElement | null,
 *   destroy: () => void,
 * }}
 */
export function bindTablist(container, options = {}) {
  const tabSelector = options.tabSelector || '[role="tab"]';
  const activeClass = options.activeClass === undefined ? 'active' : options.activeClass;
  const onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;

  if (!container) {
    return {
      activate: () => null,
      sync: () => null,
      destroy: () => {},
    };
  }

  if (container.getAttribute?.('role') !== 'tablist') {
    container.setAttribute?.('role', 'tablist');
  }

  const getTabs = () => [...container.querySelectorAll(tabSelector)].filter((tab) => !tab.disabled);

  const activate = (tabOrIndex, opts = {}) => {
    const tabs = getTabs();
    if (!tabs.length) return null;
    let index = -1;
    if (typeof tabOrIndex === 'number') {
      index = Math.max(0, Math.min(tabs.length - 1, tabOrIndex));
    } else {
      index = tabs.indexOf(tabOrIndex);
    }
    if (index < 0) return null;
    const target = tabs[index];

    for (const tab of tabs) {
      const selected = tab === target;
      tab.setAttribute('aria-selected', String(selected));
      tab.setAttribute('tabindex', selected ? '0' : '-1');
      if (activeClass) tab.classList.toggle(activeClass, selected);
    }

    if (opts.focus) focusScreen(target, { preventScroll: false });
    if (opts.notify !== false) onSelect?.(target, index);
    return target;
  };

  const sync = (tabOrIndex) => activate(tabOrIndex, { focus: false, notify: false });

  const onClick = (event) => {
    const tab = event.target?.closest?.(tabSelector);
    if (!tab || !container.contains(tab) || tab.disabled) return;
    activate(tab, { focus: false, notify: true });
    if (typeof document !== 'undefined' && document.activeElement !== tab) {
      focusScreen(tab, { preventScroll: false });
    }
  };

  const onKeyDown = (event) => {
    const tab = event.target?.closest?.(tabSelector);
    if (!tab || !container.contains(tab)) return;
    const tabs = getTabs();
    const index = tabs.indexOf(tab);
    if (index < 0) return;

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex < 0) return;
    event.preventDefault();
    activate(tabs[nextIndex], { focus: true, notify: true });
  };

  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);

  const initialTabs = getTabs();
  if (initialTabs.length) {
    const initialIndex = initialTabs.findIndex(
      (tab) => tab.getAttribute('aria-selected') === 'true' || (activeClass && tab.classList.contains(activeClass)),
    );
    sync(initialIndex >= 0 ? initialIndex : 0);
  }

  return {
    activate,
    sync,
    destroy() {
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
    },
  };
}
