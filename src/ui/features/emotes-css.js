// SPDX-License-Identifier: MIT
/** Styles for fort emotes (JS string so Node tests can import the feature graph). */
export const EMOTES_CSS = `
.pip-emote { position: absolute; left: 0; top: 0; width: 30px; height: 30px; margin: -58px 0 0 14px; pointer-events: none; will-change: transform; visibility: hidden; transition: visibility 0s linear .3s; }
.pip-emote > span { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; border: 2.5px solid var(--ink); border-radius: 50%; box-shadow: 0 3px 0 var(--ink); opacity: 0; transform: translateY(6px) scale(.6); transition: opacity .25s ease, transform .3s ease; }
.pip-emote[data-kind='star'] > span { background: var(--yellow); }
.pip-emote[data-kind='heart'] > span { background: var(--coral); }
.pip-emote svg { width: 18px; height: 18px; display: none; }
.pip-emote[data-kind='star'] .e-star, .pip-emote[data-kind='heart'] .e-heart { display: block; }
.pip-emote.is-on { visibility: visible; transition-delay: 0s; }
.pip-emote.is-on > span { opacity: 1; transform: translateY(-8px) scale(1); }
.pip-emote.is-calm > span { transform: none; transition: opacity .25s ease; }
`;
