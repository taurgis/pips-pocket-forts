// SPDX-License-Identifier: MIT
/**
 * Pip's challenge medals: layered procedural SVG (docs/research/medals.md).
 *
 * Back to front: notched ribbon, metal rim with a gradient, coin-edge dashes,
 * recessed inner face, the challenge emblem, 1-3 tier pips (so the tier is
 * never colour-only), a soft top-left highlight and a sheen band clipped to the
 * medal (animated only during the reveal). Tier follows the chapter: bronze for
 * chapters 2-4, silver 5-7, gold 8-10. No randomness: the same deed always
 * gives the same medal.
 */

/** @typedef {'bronze'|'silver'|'gold'} MedalTier */

const TIERS = Object.freeze({
  bronze: { light: '#f6c59a', mid: '#cd7f45', dark: '#8a4a22', face: '#e3a06c', ribbon: ['#2f6fb5', '#5fa3e6'], pips: 1 },
  silver: { light: '#ffffff', mid: '#c3cbd6', dark: '#7b8798', face: '#dde3ea', ribbon: ['#7a3fb0', '#b07ee0'], pips: 2 },
  gold: { light: '#fff3b0', mid: '#f5c02e', dark: '#a86f05', face: '#ffd95a', ribbon: ['#c8323c', '#ff6f6f'], pips: 3 },
});

/** Medal tier for a campaign level id (chapters of 20 islands). */
export function medalTier(levelId) {
  const id = Number(levelId) || 0;
  if (id > 200) return 'silver';
  const chapter = Math.ceil(id / 20);
  if (chapter >= 8) return 'gold';
  if (chapter >= 5) return 'silver';
  return 'bronze';
}

let uidCounter = 0;

/** Small 5-point star path centred on (cx, cy). */
function star(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/**
 * Full medal SVG (viewBox 64x84). `emblem` is an icon SVG string (24x24 viewBox)
 * drawn embossed on the face; without one a big star is used.
 * @param {{ tier?: MedalTier, emblem?: string, label?: string }} [opts]
 */
export function medalSVG({ tier = 'bronze', emblem = '', label = '' } = {}) {
  const t = TIERS[tier] || TIERS.bronze;
  const u = `pm${++uidCounter}`;
  const inner = emblem
    ? emblem.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    : `<path d="${star(12, 12.5, 9)}" fill="#fff" stroke="${t.dark}" stroke-width="1.4" stroke-linejoin="round"/>`;
  const pips = Array.from({ length: t.pips }, (_, i) => {
    const x = 32 + (i - (t.pips - 1) / 2) * 7;
    return `<path d="${star(x, 71.5, 2.9)}" fill="${t.light}" stroke="${t.dark}" stroke-width="0.9" stroke-linejoin="round"/>`;
  }).join('');
  const aria = label ? ` role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : ' aria-hidden="true"';
  return `<svg class="pm-medal pm-${tier}" viewBox="0 0 64 84"${aria}>
<defs>
<linearGradient id="${u}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.light}"/><stop offset=".45" stop-color="${t.mid}"/><stop offset="1" stop-color="${t.dark}"/></linearGradient>
<radialGradient id="${u}f" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${t.light}"/><stop offset=".55" stop-color="${t.face}"/><stop offset="1" stop-color="${t.mid}"/></radialGradient>
<clipPath id="${u}c"><circle cx="32" cy="56" r="24"/></clipPath>
</defs>
<g class="pm-ribbon">
<path d="M14 0h14l8 31-8 4z" fill="${t.ribbon[0]}" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M50 0H36l-8 31 8 4z" fill="${t.ribbon[1]}" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M19 0l6 24M45 0l-6 24" stroke="#fff" stroke-opacity=".55" stroke-width="2"/>
</g>
<g class="pm-body">
<circle cx="32" cy="56" r="24" fill="url(#${u}r)" stroke="#1f2937" stroke-width="2.2"/>
<circle cx="32" cy="56" r="21" fill="none" stroke="${t.light}" stroke-width="1.6" stroke-dasharray="1.6 2.1" opacity=".9"/>
<circle cx="32" cy="56" r="17.5" fill="url(#${u}f)" stroke="${t.dark}" stroke-width="1.6"/>
<path d="M17.5 53a15 15 0 0 1 27-8" fill="none" stroke="${t.dark}" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>
<svg x="21" y="44" width="22" height="22" viewBox="0 0 24 24" overflow="visible"><g transform="translate(.9 .9)" opacity=".35" style="filter:none">${inner.replace(/fill="[^"]*"/g, `fill="${t.dark}"`).replace(/stroke="[^"]*"/g, `stroke="${t.dark}"`)}</g>${inner}</svg>
${pips}
<ellipse cx="23" cy="44" rx="7" ry="4" transform="rotate(-35 23 44)" fill="#fff" opacity=".45"/>
<g clip-path="url(#${u}c)"><rect class="pm-sheen" x="-10" y="20" width="10" height="80" fill="#fff" opacity="0" transform="rotate(25 32 56)"/></g>
</g>
</svg>`;
}

/** Tiny map medal (stays legible at 16-22 px): ribbon, rim, star, no detail. */
export function medalMiniSVG({ tier = 'bronze', label = '' } = {}) {
  const t = TIERS[tier] || TIERS.bronze;
  const u = `pm${++uidCounter}`;
  const aria = label ? ` role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : ' aria-hidden="true"';
  return `<svg class="pm-mini pm-${tier}" viewBox="0 0 24 24"${aria}><defs><linearGradient id="${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.light}"/><stop offset=".5" stop-color="${t.mid}"/><stop offset="1" stop-color="${t.dark}"/></linearGradient></defs>`
    + `<path d="M6.5 1h4l1.5 7H8zM17.5 1h-4L12 8h4z" fill="${t.ribbon[0]}" stroke="#1f2937" stroke-width="1.4" stroke-linejoin="round"/>`
    + `<circle cx="12" cy="15" r="7.4" fill="url(#${u})" stroke="#1f2937" stroke-width="1.8"/>`
    + `<path d="${star(12, 15.3, 4.3)}" fill="#fff" stroke="${t.dark}" stroke-width=".9" stroke-linejoin="round"/></svg>`;
}

/** Reveal markup: the medal plus a few CSS-only sparkles (max 10). */
export function medalReveal(svg) {
  const sparks = Array.from({ length: 8 }, (_, i) => `<i class="pm-spark" style="--a:${i * 45}deg;--d:${(i % 2) * 60}ms"></i>`).join('');
  return `<span class="pm-reveal">${svg}${sparks}</span>`;
}

/**
 * Reveal timing (docs/research/medals.md): empty ring 0-250 ms, drop-in with
 * overshoot 250-650 ms, ribbon swing, one sheen sweep 450-950 ms, sparkles
 * 450-1100 ms, a short idle rock after. Only transform/opacity are animated.
 * Calm motion / reduced motion: no animation at all, full information.
 */
export const MEDAL_CSS = `
.pm-medal { display: block; width: 100%; height: 100%; overflow: visible; }
.pm-mini { display: block; width: 100%; height: 100%; }
.pm-reveal { position: relative; display: block; width: 100%; height: 100%; }
.pm-reveal .pm-body, .pm-reveal .pm-ribbon { transform-box: fill-box; transform-origin: 50% 0; }
.pm-reveal .pm-medal { animation: pm-drop .4s cubic-bezier(.2,1.6,.4,1) calc(var(--pm-delay, 0s) + .25s) both, pm-rock 1.4s ease-in-out calc(var(--pm-delay, 0s) + 1.1s) 2; transform-origin: 50% 0; }
.pm-reveal::before { content: ""; position: absolute; left: 12%; right: 12%; bottom: 0; aspect-ratio: 1; border-radius: 50%; border: 2px dashed rgba(31,41,55,.35); animation: pm-ring .65s ease-out var(--pm-delay, 0s) both; }
.pm-reveal .pm-ribbon { animation: pm-swing .7s ease-out calc(var(--pm-delay, 0s) + .45s) both; }
.pm-reveal .pm-sheen { animation: pm-sheen .5s ease-in-out calc(var(--pm-delay, 0s) + .45s) both; }
.pm-spark { position: absolute; left: 50%; top: 66%; width: 6px; height: 6px; margin: -3px; border-radius: 1px; background: #ffe066; box-shadow: 0 0 0 1px #b45309; transform: rotate(var(--a)) translateY(0) scale(0); opacity: 0; animation: pm-spark .65s ease-out calc(var(--pm-delay, 0s) + .45s + var(--d)) both; pointer-events: none; }
@keyframes pm-ring { 0% { opacity: 0; transform: scale(.7); } 40% { opacity: 1; } 100% { opacity: 0; transform: scale(1.05); } }
@keyframes pm-drop { 0% { opacity: 0; transform: translateY(-40%) scale(.6); } 100% { opacity: 1; transform: none; } }
@keyframes pm-swing { 0% { transform: rotate(0); } 30% { transform: rotate(6deg); } 65% { transform: rotate(-3deg); } 100% { transform: rotate(0); } }
@keyframes pm-sheen { 0% { opacity: .8; transform: rotate(25deg) translateX(0); } 85% { opacity: .8; } 100% { opacity: 0; transform: rotate(25deg) translateX(74px); } }
@keyframes pm-rock { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(3deg); } 75% { transform: rotate(-3deg); } }
@keyframes pm-spark { 0% { opacity: 0; transform: rotate(var(--a)) translateY(0) scale(.2); } 25% { opacity: 1; } 100% { opacity: 0; transform: rotate(var(--a)) translateY(-34px) scale(1); } }
/* Result strip: the medal tile itself fades in first, then the reveal plays. */
.result-rewards .pip-goal-medal.is-medal, .pip-goal-result .pip-goal-medal.is-medal { --pm-delay: 1.3s; width: 58px; height: 76px; margin: -14px 2px -6px -2px; animation: none !important; }
body.calm-motion .pm-reveal *, body.calm-motion .pm-reveal::before { animation: none !important; }
body.calm-motion .pm-reveal::before, body.calm-motion .pm-spark { display: none; }
@media (prefers-reduced-motion: reduce) {
  .pm-reveal *, .pm-reveal::before { animation: none !important; }
  .pm-reveal::before, .pm-spark { display: none; }
}
`;
