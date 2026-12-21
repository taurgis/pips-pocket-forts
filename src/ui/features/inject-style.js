/**
 * @file Shared style injector for UI feature modules.
 * Leaf module (no imports) to avoid circular dependencies with `index.js`.
 */

/**
 * Append a `<style>` tag to `document.head` once per unique element ID.
 * @param {string} id
 * @param {string} css
 */
export function injectStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}
