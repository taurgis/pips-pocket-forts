/** Styles for Pip's challenge (CSS string so Node tests can import the feature graph). */
export const GOALS_CSS = `
.pip-goal-badge { position: absolute; left: max(10px, env(safe-area-inset-left)); top: calc(96px + env(safe-area-inset-top)); display: flex; align-items: center; gap: 4px; min-width: 48px; height: 48px; padding: 0 10px 0 6px; border: 3px solid var(--ink); border-radius: 99px; background: var(--paper); box-shadow: 0 3px 0 var(--ink); font: 850 14px/1 system-ui, sans-serif; color: var(--ink); cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent; }
body.layout-left .pip-goal-badge { left: auto; right: max(10px, env(safe-area-inset-right)); }
.pip-goal-badge[hidden], .pip-goal-card[hidden], .pip-goal-ring[hidden] { display: none; }
.pip-goal-badge:focus-visible, .pip-goal-card:focus-visible { outline: 3px solid var(--teal-dark); outline-offset: 3px; }
.pip-goal-badge[data-state='failed'] { opacity: .6; border-style: dashed; }
.pip-goal-badge[data-state='ok'] { border-color: #14532d; }
.pip-goal-icon { width: 34px; height: 34px; display: block; flex: none; }
.pip-goal-icon svg, .pip-goal-medal svg { width: 100%; height: 100%; display: block; }
.pip-goal-mark { width: 16px; height: 16px; flex: none; }
.pip-goal-mark svg { width: 100%; height: 100%; display: block; }
.pip-goal-num:empty { display: none; }
.pip-goal-card { position: absolute; left: 50%; top: calc(132px + env(safe-area-inset-top)); transform: translateX(-50%); display: flex; align-items: center; gap: 12px; max-width: calc(100% - 32px); padding: 10px 18px 10px 12px; border: 3px solid var(--ink); border-radius: 22px; background: var(--paper); box-shadow: 0 4px 0 var(--ink); cursor: pointer; pointer-events: auto; opacity: 0; visibility: hidden; transition: opacity .3s ease, visibility 0s linear .3s; }
.pip-goal-card.is-on { opacity: 1; visibility: visible; transition-delay: 0s; }
.pip-goal-card .pip-goal-icon { width: 64px; height: 64px; }
.pip-goal-text { display: flex; flex-direction: column; gap: 2px; text-align: start; }
.pip-goal-text small { font: 800 11px/1.1 system-ui, sans-serif; letter-spacing: .5px; text-transform: uppercase; opacity: .65; }
.pip-goal-text strong { font: 850 16px/1.2 system-ui, sans-serif; color: var(--ink); }
.pip-goal-ring { position: absolute; left: 0; top: 0; width: 70px; height: 70px; margin: -35px 0 0 -35px; border: 4px dashed #6b7280; border-radius: 50%; background: rgba(255, 255, 255, .25); pointer-events: none; }
.pip-goal-result { display: flex; align-items: center; gap: 12px; margin: 10px 0 10px; padding: 8px 14px; border: 3px solid var(--ink); border-radius: 18px; background: #fff7d6; text-align: left; }
.pip-goal-result.is-pending { background: transparent; border-style: dashed; opacity: .85; }
.pip-goal-result .pip-goal-medal { width: 54px; height: 54px; flex: none; }
.pip-goal-result strong { font: 850 15px/1.2 system-ui, sans-serif; display: block; }
.pip-goal-result span { font: 700 13px/1.2 system-ui, sans-serif; opacity: .8; }
.pip-goal-result:not(.is-pending) .pip-goal-medal { animation: pip-goal-pop .6s cubic-bezier(.3, 1.6, .5, 1) both; }
.level-medal { display: inline-block; width: 14px; height: 14px; margin-left: 3px; flex: none; }
.level-medal svg { width: 100%; height: 100%; display: block; }
.is-calm .pip-goal-result:not(.is-pending) .pip-goal-medal { animation: none; }
@keyframes pip-goal-pop { from { transform: scale(.3) rotate(-20deg); opacity: 0; } to { transform: none; opacity: 1; } }
@media (max-width: 480px) {
  .pip-goal-card .pip-goal-icon { width: 52px; height: 52px; }
  .pip-goal-text strong { font-size: 15px; }
}
`;
