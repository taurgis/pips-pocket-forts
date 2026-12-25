/** Styles for think time / plan mode (JS string so Node tests can import the feature graph). */
export const PLAN_CSS = `
.pip-think { position: absolute; left: max(14px, env(safe-area-inset-left)); bottom: calc(170px + env(safe-area-inset-bottom)); width: 56px; height: 56px; padding: 0; border: 3px solid var(--ink); border-radius: 50%; background: var(--paper); color: var(--ink); box-shadow: 0 4px 0 var(--ink); display: none; align-items: center; justify-content: center; cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent; }
.pip-think::after, .pip-paw::after { content: ''; position: absolute; inset: -6px -6px -12px -12px; }
body.layout-left .pip-think { left: auto; right: max(14px, env(safe-area-inset-right)); }
.pip-think.is-ready { display: flex; }
.pip-think svg { width: 30px; height: 30px; }
.pip-think .t-play { display: none; }
.pip-think.is-planning { background: var(--yellow); }
.pip-think.is-planning .t-glass { display: none; }
.pip-think.is-planning .t-play { display: block; }
.pip-think:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--ink); }
.pip-think-count { position: absolute; right: -6px; top: -6px; min-width: 22px; height: 22px; padding: 0 5px; border: 2.5px solid var(--ink); border-radius: 99px; background: var(--coral-badge); color: #fff; font: 900 12px/17px var(--display); text-align: center; display: none; }
.pip-think.is-planning .pip-think-count.has-items { display: block; }
.pip-think-banner { display: none; max-width: 100%; padding: 7px 16px; border: 2.5px solid var(--lavender); border-radius: 99px; background: var(--paper); box-shadow: 0 3px 0 var(--lavender); color: var(--ink); font-size: 14px; font-weight: 850; text-align: center; pointer-events: none; }
.pip-think-banner.is-on { display: block; opacity: .96; }
.pip-think-tint { position: absolute; inset: 0; box-shadow: inset 0 0 0 5px rgba(135,102,224,.45), inset 0 0 70px rgba(135,102,224,.18); opacity: 0; pointer-events: none; transition: opacity .35s ease; }
.pip-think-tint.is-on { opacity: 1; }
.pip-think-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.pip-think-svg line { stroke: var(--lavender); stroke-width: 5; stroke-linecap: round; stroke-dasharray: 3 11; }
.pip-think-svg line.is-sever { stroke: var(--coral); }
.pip-think-svg circle { fill: var(--paper); stroke: var(--lavender); stroke-width: 3.5; }
.pip-think-svg circle.is-sever { stroke: var(--coral); }
.pip-think-svg:not(.is-calm) line { animation: pip-think-dash 1.2s linear infinite; }
@keyframes pip-think-dash { to { stroke-dashoffset: -14; } }
/* A phone held upright: in the strip above Pip's sentence, where no fort stands. */
@media (max-width: 700px) and (orientation: portrait) {
  .pip-think { bottom: calc(var(--dock, 96px) + 6px); width: 48px; height: 48px; }
  .pip-think svg { width: 26px; height: 26px; }
}
@media (max-height: 520px) and (orientation: landscape) {
  .pip-think { bottom: calc(74px + env(safe-area-inset-bottom)); width: 48px; height: 48px; }
  .pip-think svg { width: 26px; height: 26px; }
}
`;
