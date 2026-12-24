/**
 * @file Keeps the world far below the island (world-below.js) in step with the
 * level, the island's size and the graphics tier: makes it in small pieces,
 * hands it to the engine and frees it. Battery saver has none and keeps the
 * plain colour of the sky.
 */

import { worldBelowSteps } from './world-below.js';

/** Milliseconds of work before the screen gets its turn; one step may run past it. */
const SLICE = 8;

export class BelowLayer {
  /** @param {{ setBackdrop?: (mesh: object|null) => void }} engine */
  constructor(engine) {
    this.engine = engine;
    this.mesh = null;
    this.key = '';
    this.place = '';
    this.job = null;
    this.timer = 0;
  }

  /**
   * @param {object} biome
   * @param {{ seed: number, tier: string, width: number, depth: number }} options
   */
  sync(biome, options) {
    const { seed, tier, width, depth } = options;
    const key = `${biome.id}|${seed}|${tier}|${width.toFixed(2)}|${depth.toFixed(2)}`;
    if (key === this.key) return;
    // Another level or tier: the old world goes at once. The same level in another shape keeps it until the new one is there.
    const place = `${biome.id}|${seed}|${tier}`;
    if (place !== this.place) this.clear();
    this.cancel();
    this.key = key;
    this.place = place;
    if (tier === 'low') return;
    this.job = worldBelowSteps(biome, options);
    this.job.next();
    this.timer = setTimeout(() => this.step(), 0);
  }

  /** As many steps as fit in one slice; then the screen gets its turn. */
  step() {
    const until = performance.now() + SLICE;
    let next = this.job.next();
    while (!next.done && performance.now() < until) next = this.job.next();
    if (next.done) this.show(next.value);
    else this.timer = setTimeout(() => this.step(), 0);
  }

  /** Make the rest now (tests). */
  // fallow-ignore-next-line unused-class-member
  flush() {
    clearTimeout(this.timer);
    let next = this.job?.next();
    while (next && !next.done) next = this.job.next();
    if (next) this.show(next.value);
  }

  show(mesh) {
    this.job = null;
    const old = this.mesh;
    this.mesh = mesh;
    this.engine.setBackdrop?.(mesh);
    free(old);
  }

  cancel() {
    clearTimeout(this.timer);
    this.job = null;
  }

  clear() {
    this.cancel();
    this.key = '';
    this.place = '';
    if (!this.mesh) return;
    this.engine.setBackdrop?.(null);
    free(this.mesh);
    this.mesh = null;
  }
}

function free(mesh) {
  mesh?.geometry.dispose();
  mesh?.material.dispose();
}
