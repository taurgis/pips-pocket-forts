// SPDX-License-Identifier: MIT
export const OWNER_INFO = {
  player: { label: 'Pip’s crew', color: '#19b8d0', dark: '#087f95', light: '#b3f3f9', symbol: '●' },
  enemy: { label: 'Coral crew', color: '#fd6d5c', dark: '#c94545', light: '#d9ac99', symbol: '▲' },
  enemy2: { label: 'Berry crew', color: '#8766e0', dark: '#6550a5', light: '#bcaffb', symbol: '■' },
  enemy3: { label: 'Sunny crew', color: '#ffd031', dark: '#b57a22', light: '#fcec96', symbol: '★' },
  neutral: { label: 'Sleepy fort', color: '#829792', dark: '#52676f', light: '#f5ffe8', symbol: '◆' },
};

export function ownerInfo(owner) {
  return OWNER_INFO[owner] || OWNER_INFO.neutral;
}
