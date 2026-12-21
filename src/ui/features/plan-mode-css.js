/** Styles for think time / plan mode (JS string so Node tests can import the feature graph). */
export const PLAN_CSS = `
.pip-think { position: absolute; left: max(14px, env(safe-area-inset-left)); bottom: calc(20px + env(safe-area-inset-bottom)); width: 56px; height: 56px; padding: 0; border: 3px solid var(--ink); border-radius: 50%; background: var(--paper); color: var(--ink); box-shadow: 0 4px 0 var(--ink); display: none; align-items: center; justify-content: center; cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent; }
body.layout-left .pip-think { left: auto; right: max(14px, env(safe-area-inset-right)); }
.pip-think.is-ready { display: flex; }
.pip-think svg { width: 30px; height: 30px; }
.pip-think .t-play { display: none; }
.pip-think.is-planning { background: var(--yellow); }
.pip-think.is-planning .t-glass { display: none; }
.pip-think.is-planning .t-play { display: block; }
.pip-think:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--ink); }
.pip-think:focus-visible { outline: 4px solid var(--yellow); outline-offset: 3px; }
.pip-think-count { position: absolute; right: -6px; top: -6px; min-width: 22px; height: 22px; padding: 0 5px; border: 2.5px solid var(--ink); border-radius: 99px; background: var(--coral); color: #fff; font: 900 12px/17px var(--display); text-align: center; display: none; }
.pip-think.is-planning .pip-think-count.has-items { display: block; }
.pip-think-tip { position: absolute; left: max(14px, env(safe-area-inset-left)); bottom: calc(88px + env(safe-area-inset-bottom)); max-width: min(260px, calc(100vw - 32px)); padding: 6px 4px 6px 14px; display: flex; align-items: center; gap: 4px; border: 2.5px solid var(--ink); border-radius: 18px; background: var(--paper); color: var(--ink); box-shadow: 0 4px 0 var(--ink); font: 800 13px/1.3 var(--body); pointer-events: none; opacity: 0; transform: translateY(8px) scale(.96); visibility: hidden; transition: opacity .22s ease, transform .22s ease, visibility 0s linear .22s; }
.pip-think-tip.is-on { opacity: 1; transform: none; visibility: visible; pointer-events: auto; transition-delay: 0s; }
.pip-think-tip::after { content: ''; position: absolute; bottom: -9px; left: 20px; width: 14px; height: 14px; transform: rotate(45deg); border-right: 2.5px solid var(--ink); border-bottom: 2.5px solid var(--ink); background: var(--paper); }
body.layout-left .pip-think-tip { left: auto; right: max(14px, env(safe-area-inset-right)); }
body.layout-left .pip-think-tip::after { left: auto; right: 20px; }
.pip-think-tip-text { flex: 1; min-width: 0; }
.pip-think-tip-close { flex: none; min-width: 48px; min-height: 48px; margin: -6px -4px -6px 0; padding: 0; border: 0; border-radius: 14px; background: transparent; color: var(--ink); font: 900 22px/1 var(--display); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.pip-think-tip-close:hover { background: rgba(23,63,69,.08); }
.pip-think-tip-close:focus-visible { outline: 4px solid var(--yellow); outline-offset: -2px; }
body.calm-motion .pip-think-tip { transition: none; }
@media (prefers-reduced-motion: reduce) { .pip-think-tip { transition: none; } }
.pip-think-banner { position: absolute; left: 50%; top: calc(134px + env(safe-area-inset-top)); max-width: calc(100% - 32px); padding: 7px 16px; transform: translateX(-50%); border: 2.5px solid var(--lavender); border-radius: 99px; background: var(--paper); box-shadow: 0 3px 0 var(--lavender); color: var(--ink); font-size: 14px; font-weight: 850; text-align: center; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .3s ease, visibility 0s linear .3s; }
.pip-think-banner.is-on { opacity: .96; visibility: visible; transition-delay: 0s; }
.pip-think-tint { position: absolute; inset: 0; box-shadow: inset 0 0 0 5px rgba(135,102,224,.45), inset 0 0 70px rgba(135,102,224,.18); opacity: 0; pointer-events: none; transition: opacity .35s ease; }
.pip-think-tint.is-on { opacity: 1; }
.pip-think-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.pip-think-svg line { stroke: var(--lavender); stroke-width: 5; stroke-linecap: round; stroke-dasharray: 3 11; }
.pip-think-svg line.is-sever { stroke: var(--coral); }
.pip-think-svg circle { fill: var(--paper); stroke: var(--lavender); stroke-width: 3.5; }
.pip-think-svg circle.is-sever { stroke: var(--coral); }
.pip-think-svg:not(.is-calm) line { animation: pip-think-dash 1.2s linear infinite; }
@keyframes pip-think-dash { to { stroke-dashoffset: -14; } }
`;
