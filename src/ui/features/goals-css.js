/** Styles for Pip's challenge (CSS string so Node tests can import the feature graph). */
export const GOALS_CSS = `
.pip-goal-badge { position: absolute; left: max(10px, env(safe-area-inset-left)); top: calc(96px + env(safe-area-inset-top)); display: flex; align-items: center; gap: 4px; min-width: 48px; height: 48px; padding: 0 10px 0 6px; border: 3px solid var(--ink); border-radius: 99px; background: var(--paper); box-shadow: 0 3px 0 var(--ink); font: 850 14px/1 var(--display); color: var(--ink); cursor: pointer; pointer-events: auto; -webkit-tap-highlight-color: transparent; }
.pip-goal-badge::after { content: ''; position: absolute; inset: -9px; }
body.layout-left .pip-goal-badge { left: auto; right: max(10px, env(safe-area-inset-right)); }
/* The island card reaches further down on a phone held upright. */
@media (max-width: 420px) and (orientation: portrait) {
  .pip-goal-badge { top: calc(110px + env(safe-area-inset-top)); }
}
.pip-goal-badge[hidden], .pip-goal-card[hidden], .pip-goal-ring[hidden] { display: none; }
.pip-goal-badge[data-state='failed'] { opacity: .6; border-style: dashed; }
.pip-goal-badge[data-state='ok'] { border-color: var(--status-success); }
.pip-goal-icon { width: 34px; height: 34px; display: block; flex: none; }
.pip-goal-icon svg, .pip-goal-medal svg { width: 100%; height: 100%; display: block; }
.pip-goal-mark { width: 16px; height: 16px; flex: none; }
.pip-goal-mark svg { width: 100%; height: 100%; display: block; }
.pip-goal-num:empty { display: none; }
.pip-goal-card { display: none; align-items: center; gap: 12px; max-width: 100%; min-height: 48px; padding: 10px 18px 10px 12px; border: 3px solid var(--ink); border-radius: 22px; background: var(--paper); box-shadow: 0 4px 0 var(--ink); cursor: pointer; pointer-events: none; }
.pip-goal-card.is-on { display: flex; pointer-events: auto; }
.pip-goal-card[hidden] { display: none; }
.pip-goal-card .pip-goal-icon { width: 64px; height: 64px; }
.pip-goal-text { display: flex; flex-direction: column; gap: 2px; text-align: start; }
.pip-goal-text small { font: 800 11px/1.1 var(--body); letter-spacing: .5px; text-transform: uppercase; opacity: .65; }
.pip-goal-text strong { font: 850 16px/1.2 var(--display); color: var(--ink); }
.pip-goal-ring { position: absolute; left: 0; top: 0; width: 70px; height: 70px; margin: -35px 0 0 -35px; border: 4px dashed var(--muted-ring); border-radius: 50%; background: rgba(255, 255, 255, .25); pointer-events: none; }
.pip-goal-result { display: flex; align-items: center; gap: 12px; margin: 10px 0 10px; padding: 8px 14px; border: 3px solid var(--ink); border-radius: 18px; background: var(--warm-card); text-align: left; }
.pip-goal-result.is-pending { background: transparent; border-style: dashed; opacity: .85; }
.pip-goal-result .pip-goal-medal { width: 54px; height: 54px; flex: none; }
.pip-goal-result strong { font: 850 15px/1.2 var(--display); display: block; }
.pip-goal-result span { font: 700 13px/1.2 var(--body); opacity: .8; }
.pip-goal-result:not(.is-pending) .pip-goal-medal { animation: pip-goal-pop .6s cubic-bezier(.3, 1.6, .5, 1) both; }
.level-medal { display: inline-block; width: 14px; height: 14px; margin-left: 3px; flex: none; }
.level-medal svg { width: 100%; height: 100%; display: block; }
.is-calm .pip-goal-result:not(.is-pending) .pip-goal-medal { animation: none; }
@keyframes pip-goal-pop { from { transform: scale(.3) rotate(-20deg); opacity: 0; } to { transform: none; opacity: 1; } }
@media (max-width: 480px) {
  .pip-goal-card .pip-goal-icon { width: 52px; height: 52px; }
  .pip-goal-text strong { font-size: 15px; }
}
/* On the narrowest phones the island card stacks the two teams and reaches
   about 125px down: the clock goes beneath it. */
@media (max-width: 340px) and (orientation: portrait) {
  .pip-goal-badge { top: calc(132px + env(safe-area-inset-top)); }
}
@media (max-height: 520px) and (orientation: landscape) {
  .pip-goal-badge { top: calc(64px + env(safe-area-inset-top)); }
}
`;
