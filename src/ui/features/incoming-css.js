// SPDX-License-Identifier: MIT
/** Styles for the "Incoming!" bubbles (JS string so Node tests can import the feature graph). */
export const INCOMING_CSS = `
.pip-incoming { position: absolute; left: 0; top: 0; width: 34px; height: 34px; margin: -74px 0 0 -17px; display: flex; align-items: center; justify-content: center; border: 3px solid var(--ink); border-radius: 50%; background: var(--yellow); color: var(--ink); box-shadow: 0 3px 0 var(--ink); font: 900 20px/1 var(--display); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .35s ease, visibility 0s linear .35s; will-change: transform; }
.pip-incoming.is-on { opacity: .95; visibility: visible; transition-delay: 0s; }
.pip-incoming.is-on:not(.is-calm) > span { animation: pip-incoming-pulse 1.2s ease-in-out 4; }
.pip-incoming::after { content: ''; position: absolute; left: 50%; bottom: -9px; margin-left: -6px; border: 6px solid transparent; border-top: 8px solid var(--ink); border-bottom: 0; }
.pip-sense { position: absolute; left: 0; top: 0; max-width: 220px; padding: 5px 12px; border: 2.5px solid var(--lavender); border-radius: 99px; background: var(--paper); color: var(--ink); box-shadow: 0 3px 0 var(--lavender); font-size: 12px; font-weight: 850; text-align: center; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .5s ease, visibility 0s linear .5s; will-change: transform; }
.pip-sense.is-on { opacity: .95; visibility: visible; transition-delay: 0s; }
@keyframes pip-incoming-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.18); } }
`;
