export const OWNER_INFO = {
  player: { label: 'Pip’s crew', color: '#19b8d0', dark: '#087f95', light: '#b8f3ef', symbol: '●' },
  enemy: { label: 'Coral crew', color: '#ff6f61', dark: '#c94545', light: '#ffd0bd', symbol: '▲' },
  enemy2: { label: 'Berry crew', color: '#9b7ede', dark: '#6550a5', light: '#e2d5ff', symbol: '■' },
  enemy3: { label: 'Sunny crew', color: '#f6c94c', dark: '#b57a22', light: '#fff0ad', symbol: '★' },
  neutral: { label: 'Sleepy fort', color: '#82968f', dark: '#52676f', light: '#e5ede7', symbol: '◆' },
};

export function ownerInfo(owner) {
  return OWNER_INFO[owner] || OWNER_INFO.neutral;
}
