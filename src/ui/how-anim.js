// SPDX-License-Identifier: MIT
/**
 * @file The three looping "How to play" pictures (R16): pure SVG strings, animated
 * by CSS (`.how-*` rules in styles.css). No JS timers, no images, no text inside the
 * pictures except the numbers, so they work for pre-readers in every language.
 *
 * The un-animated look of every element is a calm, still frame (with arrows from
 * `.how-arrow`, shown only for calm motion), so reduced motion needs no extra markup.
 */

const INK = '#173f45';

/** A soft-toy fort with a number badge; roof colour comes from the `how-roof` class. */
function fort(x, y, tone, numbers) {
  const digits = numbers.map(([value, cls]) => `<text class="${cls}" y="14.5" text-anchor="middle">${value}</text>`).join('');
  return `<g class="how-fort" transform="translate(${x} ${y})">
<ellipse cy="22" rx="25" ry="7" fill="#83cfa0" stroke="${INK}" stroke-width="2.5"/>
<rect x="-15" y="-2" width="30" height="24" rx="3" fill="#fff3d6" stroke="${INK}" stroke-width="2.5"/>
<path class="how-roof how-roof--${tone}" d="M-21 -1 0 -21 21 -1z" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
<circle cy="10" r="9.5" fill="#fff" stroke="${INK}" stroke-width="2"/>${digits}</g>`;
}

/** A tiny marching animal: a round body with ears. */
const walker = (cls, x, y, style = '') => `<g transform="translate(${x} ${y})"><g class="${cls}"${style ? ` style="${style}"` : ''}><circle r="5.5" fill="#fff3d6" stroke="${INK}" stroke-width="2"/><path d="m-4-4-1-5 4 2m5 3 1-5-4 2" fill="#f29a4a" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/></g></g>`;

const arrow = (x1, x2, y) => `<path class="how-arrow" d="M${x1} ${y}H${x2}m-7-6 7 6-7 6" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;

const PAW = `<circle r="10" fill="#ffb347" stroke="#fff" stroke-width="3"/><circle cx="-8" cy="-9" r="3.6" fill="#ffb347" stroke="#fff" stroke-width="2"/><circle cx="0" cy="-12.5" r="3.6" fill="#ffb347" stroke="#fff" stroke-width="2"/><circle cx="8" cy="-9" r="3.6" fill="#ffb347" stroke="#fff" stroke-width="2"/>`;

function sceneDrag() {
  const dots = Array.from({ length: 8 }, (_, i) => `<circle class="how-dot" cx="${92 + i * 8.6}" cy="80" r="2.8" style="animation-delay:${(0.85 + i * 0.13).toFixed(2)}s"/>`).join('');
  const walkers = [0, 0.3, 0.6].map((delay) => walker('how-walk', 90, 80, `animation-delay:${delay}s`)).join('');
  return `${fort(52, 62, 'blue', [[8, 'how-num']])}${fort(188, 62, 'grey', [[3, 'how-num']])}${dots}${walkers}${arrow(90, 150, 80)}<g transform="translate(88 82)"><g class="how-paw">${PAW}</g></g>`;
}

function sceneBeat() {
  const troops = [0, 0.22, 0.44].map((delay) => walker('how-walk how-walk--fight', 90, 80, `animation-delay:${delay}s`)).join('');
  const spark = `<path class="how-spark" d="m188 18 3 7 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1z" fill="#ffd84d" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;
  return `${fort(52, 62, 'blue', [[9, 'how-num']])}${fort(188, 62, 'beat', [[4, 'how-num how-num--old'], [5, 'how-num how-num--new']])}`
    + `<g class="how-badge"><rect x="88" y="14" width="64" height="30" rx="15" fill="#fff" stroke="${INK}" stroke-width="2.5"/><text x="120" y="35" text-anchor="middle">9 &gt; 4</text></g>`
    + `${troops}${arrow(90, 150, 80)}${spark}`;
}

function sceneShortcuts() {
  const ground = (cx) => `<ellipse cx="${cx}" cy="94" rx="36" ry="9" fill="#83cfa0" stroke="${INK}" stroke-width="2.5"/>`;
  const ends = (cx) => `<circle cx="${cx - 29}" cy="86" r="4.5" fill="#19b8d0" stroke="${INK}" stroke-width="2"/><circle cx="${cx + 29}" cy="86" r="4.5" fill="#19b8d0" stroke="${INK}" stroke-width="2"/>`;
  const bridge = `${ground(40)}<path d="M30 92h20v6H30z" fill="#a8e6f0"/><rect x="26" y="88" width="28" height="10" rx="3" fill="#a8e6f0" stroke="${INK}" stroke-width="2"/><path d="M13 86Q40 56 67 86" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M13 86Q40 56 67 86" fill="none" stroke="#d99a55" stroke-width="5" stroke-linecap="round"/>${ends(40)}${walker('how-walk how-walk--bridge', 11, 79)}`;
  const tunnel = `${ground(120)}<path d="M94 92Q94 58 120 58Q146 58 146 92z" fill="#83cfa0" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M111 92V82a9 9 0 0 1 18 0v10z" fill="${INK}"/>${ends(120)}${walker('how-walk how-walk--tunnel', 91, 80)}`;
  const balloon = `${ground(200)}${ends(200)}<g class="how-balloon-fly"><g transform="translate(200 50)"><path d="M-3 14 0 20l3-6" fill="none" stroke="${INK}" stroke-width="1.6"/><rect x="-5" y="19" width="10" height="7" rx="2" fill="#d99a55" stroke="${INK}" stroke-width="2"/><ellipse cy="5" rx="12" ry="14" fill="#ff6f61" stroke="${INK}" stroke-width="2.5"/><path d="M-4 -8Q-9 5-3 17M4 -8Q9 5 3 17" fill="none" stroke="#fff3d6" stroke-width="2"/></g></g>`;
  return `${bridge}${tunnel}${balloon}${arrow(26, 54, 112)}${arrow(106, 134, 112)}${arrow(186, 214, 112)}`;
}

/** Scene id → SVG builder. */
const SCENES = [sceneDrag, sceneBeat, sceneShortcuts];

/**
 * One picture as an SVG string.
 * @param {1|2|3} step
 * @param {string} label spoken/accessible description (an `aria-label` on a `role="img"`)
 */
export function howAnimation(step, label) {
  const scene = SCENES[step - 1] || SCENES[0];
  return `<svg class="how-anim how-anim--${step}" viewBox="0 0 240 120" role="img" aria-label="${label.replace(/"/g, '&quot;')}">${scene()}</svg>`;
}
