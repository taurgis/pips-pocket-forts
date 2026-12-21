// SPDX-License-Identifier: MIT
/**
 * @file Picks ONE short, kind tip for the lose screen from battle stats.
 * Never blames the child; each tip is a concrete thing to try next.
 */

/**
 * @param {{ captures?: number, towersLost?: number, time?: number }} data
 * @returns {{ id: 'start'|'defend'|'small'|'patient', icon: string }}
 */
export function pickLoseTip(data = {}) {
  const captures = Number(data.captures) || 0;
  const lost = Number(data.towersLost) || 0;
  if (captures === 0) return { id: 'start', icon: 'play' };
  if (lost >= 2) return { id: 'defend', icon: 'lock' };
  if ((Number(data.time) || 0) > 150) return { id: 'patient', icon: 'spark' };
  return { id: 'small', icon: 'star' };
}
