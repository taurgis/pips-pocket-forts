/** Styles for the hint paw (kept as a JS string so Node tests can import the feature graph). */
export const HINT_PAW_CSS = `
.pip-paw { position: absolute; right: max(14px, env(safe-area-inset-right)); bottom: calc(170px + env(safe-area-inset-bottom)); width: 56px; height: 56px; padding: 0; border: 3px solid var(--ink); border-radius: 50%; background: var(--paper); box-shadow: 0 4px 0 var(--ink); font-size: 28px; line-height: 1; cursor: pointer; pointer-events: auto; opacity: 0; transform: translateY(12px) scale(.9); visibility: hidden; transition: opacity .5s ease, transform .5s ease, visibility 0s linear .5s; -webkit-tap-highlight-color: transparent; }
.pip-paw.is-on { opacity: 1; transform: none; visibility: visible; transition-delay: 0s; }
.pip-paw.is-on:not(.is-calm) { animation: pip-paw-bob 2.4s ease-in-out 3; }
.pip-paw:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--ink); }
.pip-paw-line { display: none; max-width: 100%; padding: 8px 16px; border: 2.5px solid var(--ink); border-radius: 99px; background: var(--paper); box-shadow: 0 3px 0 var(--ink); font-size: 14px; font-weight: 850; text-align: center; pointer-events: none; }
.pip-paw-line.is-on { display: block; }
.pip-paw-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; opacity: 0; transition: opacity .3s ease; pointer-events: none; }
.pip-paw-svg.is-on { opacity: 1; }
.pip-paw-svg line { stroke: var(--teal-dark); stroke-width: 5; stroke-linecap: round; stroke-dasharray: 2 12; }
.pip-paw-svg:not(.is-calm) line { animation: pip-paw-dash 1s linear infinite; }
.pip-paw-ring { position: absolute; left: 0; top: 0; width: 76px; height: 76px; margin: -38px 0 0 -38px; border: 4px dashed var(--teal-dark); border-radius: 50%; opacity: 0; transition: opacity .3s ease; pointer-events: none; }
.pip-paw-ring.is-on { opacity: .95; }
.pip-paw-ring.is-to { border-color: var(--coral); }
@keyframes pip-paw-bob { 0%, 100% { transform: none; } 50% { transform: translateY(-5px); } }
@keyframes pip-paw-dash { to { stroke-dashoffset: -14; } }
/* A phone held upright: beside the sandglass, in the strip above Pip's sentence. */
@media (max-width: 700px) and (orientation: portrait) {
  .pip-paw { right: auto; left: calc(max(14px, env(safe-area-inset-left)) + 60px); bottom: calc(var(--dock, 96px) + 6px); width: 48px; height: 48px; font-size: 24px; }
  body.layout-left .pip-paw { left: auto; right: calc(max(14px, env(safe-area-inset-right)) + 60px); }
}
/* A tablet on its side under the browser's bars: the camera column covers the paw's usual place, so it
   sits in the corner under the column, or beside it where Pip's sentence reaches the corner. */
@media (min-width: 701px) and (min-height: 521px) and (max-height: 800px) {
  .pip-paw { right: calc(max(14px, env(safe-area-inset-right)) + 83px); }
  body.layout-left .pip-paw { right: auto; left: calc(max(14px, env(safe-area-inset-left)) + 83px); }
}
@media (min-width: 780px) and (min-height: 521px) and (max-height: 800px) {
  .pip-paw { right: max(14px, env(safe-area-inset-right)); bottom: max(16px, env(safe-area-inset-bottom)); }
  body.layout-left .pip-paw { left: max(14px, env(safe-area-inset-left)); }
}
@media (max-height: 520px) and (orientation: landscape) {
  .pip-paw { bottom: calc(74px + env(safe-area-inset-bottom)); width: 48px; height: 48px; font-size: 24px; }
}
`;
