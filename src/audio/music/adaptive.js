// Adaptive (vertical) layering: pure functions that turn battle state into
// layer weights. Intensity 0..1 adds energy (rhythm section, bells, fills);
// tension 0..1 adds a gentle, never-scary "we need to hurry" layer when the
// player is losing. Smoothing is slow so layers fade in/out over seconds.

import { clamp } from './theory.js';

const ramp = (value, start, width = 0.15) => clamp((value - start) / width, 0, 1);

/** Per-layer velocity weights (0 = silent). Monotonic in intensity for energy layers. */
export function layerWeights(intensity, tension = 0, { calm = false } = {}) {
  const i = clamp(calm ? Math.min(intensity, 0.45) : intensity, 0, 1);
  const t = calm ? 0 : clamp(tension, 0, 1);
  return {
    pad: 1,
    // The chords and the second voice of a theme with a tune: part of its arrangement, always there.
    keys: 1,
    counter: 1,
    arp: 0.75 + 0.25 * i,
    melody: 0.85 + 0.15 * i,
    bass: ramp(i, 0.12),
    shaker: ramp(i, 0.25),
    kick: ramp(i, 0.4),
    tick: ramp(i, 0.55),
    bell: ramp(i, 0.7),
    fill: ramp(i, 0.3),
    tension: t * 0.6,
  };
}

/**
 * Battle summary -> target { intensity, tension }.
 * `towers` is the live tower list ({ owner }); `activeStreams` counts the
 * player's open streams; `clashEnergy` is the decayed recent-clash level 0..1.
 */
export function battleTargets({ player = 0, enemy = 0, neutral = 0, activeStreams = 0, clashEnergy = 0 } = {}) {
  const total = Math.max(1, player + enemy + neutral);
  const contested = Math.max(1, player + enemy);
  const share = player / contested;
  const activity = clamp(activeStreams / 3, 0, 1);
  const progress = clamp((player / total - 0.3) / 0.7, 0, 1);
  const nearWin = enemy > 0 && enemy <= 1 && player >= 3 ? 0.18 : 0;
  let intensity = 0.2 + 0.3 * activity + 0.25 * progress + 0.15 * clamp(clashEnergy, 0, 1) + nearWin;
  const losing = player > 0 && enemy > player ? clamp((0.42 - share) / 0.3, 0, 1) : 0;
  intensity = clamp(intensity, 0, 1);
  // A losing player gets calmer, softer energy plus the tension layer, not a louder mix.
  return { intensity: clamp(intensity - 0.15 * losing, 0, 1), tension: losing };
}

/** Counts owners in a tower list without allocating arrays. */
export function countOwners(towers) {
  let player = 0;
  let enemy = 0;
  let neutral = 0;
  for (let i = 0; i < towers.length; i++) {
    const owner = towers[i].owner;
    if (owner === 'player') player++;
    else if (owner === 'neutral') neutral++;
    else enemy++;
  }
  return { player, enemy, neutral };
}

/** Number of open streams owned by the player (no allocation). */
export function countPlayerStreams(streams) {
  let count = 0;
  for (let i = 0; i < streams.length; i++) if (streams[i].owner === 'player') count++;
  return count;
}

/** One-pole smoothing toward a target; faster up than down so energy builds quickly and fades gently. */
export function smoothToward(current, target, dt, up = 0.12, down = 0.05) {
  const rate = target > current ? up : down;
  const step = rate * dt;
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step;
}
