// Pip's drawing is in index.html as <symbol id="pip-fox">. A <use> copy can only be moved as one piece
// (CSS does not reach inside it, certainly not on Safari 15), so every Pip on the page gets the parts
// themselves. styles.css moves them; this file only says which mood he is in (data-pip).

const FIRST_MOOD = [['pip-cheer', 'cheer'], ['pip-oops', 'oops'], ['pip-tired', 'tired'], ['recovery-hero', 'think'], ['modal-hero', 'wave']];
const timers = new WeakMap();

const firstMood = (svg) => FIRST_MOOD.find(([name]) => svg.classList.contains(name))?.[1]
  ?? (svg.parentNode?.classList?.contains('pip-greeting') ? 'wave' : 'idle');

/** Give every `<use href="#pip-fox">` under `root` the parts of the drawing. */
export function enlivenPips(root) {
  const parts = globalThis.document?.getElementById?.('pip-fox')?.children;
  if (!parts?.length) return;
  for (const use of root?.querySelectorAll?.('use[href="#pip-fox"]') ?? []) {
    const svg = use.parentNode;
    svg.replaceChildren(...Array.from(parts, (part) => part.cloneNode(true)));
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.classList.add('pip-live');
    svg.setAttribute('data-pip', firstMood(svg));
  }
}

/** Set an attribute so that the animations hanging on it start from the beginning. */
function restart(svg, name, value) {
  svg.removeAttribute(name);
  svg.getBoundingClientRect?.();
  svg.setAttribute(name, value);
}

/** The mood Pip stays in, until `reactPip` interrupts it for a moment. */
export function restPip(svg, mood) {
  if (!svg?.setAttribute) return;
  svg.setAttribute('data-rest', mood);
  if (!timers.has(svg) && svg.getAttribute('data-pip') !== mood) restart(svg, 'data-pip', mood);
}

/** A short reaction (cheer, oops), then back to the resting mood. */
export function reactPip(svg, mood, ms) {
  if (!svg?.setAttribute) return;
  clearTimeout(timers.get(svg));
  restart(svg, 'data-pip', mood);
  timers.set(svg, setTimeout(() => {
    timers.delete(svg);
    restart(svg, 'data-pip', svg.getAttribute('data-rest') || 'idle');
  }, ms));
}

/** His mouth moves while he says a new line. */
export function talkPip(svg) {
  if (svg?.setAttribute) restart(svg, 'data-talk', '');
}
