import * as THREE from 'three';
import { seededRandom } from '../canvas-textures.js';
import { ParticleBudget } from '../QualityManager.js';
import { ownerInfo } from '../palette.js';

function effectCount(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * Legacy BoardScene adapter, replaced by an explicit shared budget when its
 * owner wires one. Weather is currently the only instanced mesh with
 * renderOrder 3 + toneMapped=false. This reads count; it never caps weather.
 */
function findLegacyWeatherMesh(parent) {
  let found = null;
  parent?.traverse((object) => {
    if (!found && object.isInstancedMesh && object.renderOrder === 3 && object.material?.toneMapped === false) {
      found = object;
    }
  });
  return found;
}

/** Fixed-size particle pool: one draw call, no per-frame object allocation. */
export class Effects {
  constructor(parent, maxParticles = 180, { budget = null, weatherMesh = null } = {}) {
    this.parent = parent;
    this.maxParticles = effectCount(maxParticles);
    this.limit = this.maxParticles;
    this.cursor = 0;
    this.random = seededRandom(7331);
    this.dummy = new THREE.Object3D();
    this.confettiPosition = new THREE.Vector3();
    this.preset = null;
    this.tier = null;
    this.sharedBudget = budget;
    this.budget = budget;
    this.weatherMesh = weatherMesh;
    this.explicitWeatherMesh = Boolean(weatherMesh);
    this.requested = 0;
    this.spawned = 0;
    this.dropped = 0;
    this.retired = 0;
    this.pool = Array.from({ length: this.maxParticles }, () => ({
      life: 0, maxLife: 1, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
      rotation: new THREE.Vector3(), spin: new THREE.Vector3(), color: new THREE.Color(), size: 1, gravity: 1,
    }));
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.15, 0.038, 0.09),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }),
      this.maxParticles,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 8;
    for (let i = 0; i < this.maxParticles; i++) this.mesh.setColorAt(i, new THREE.Color('#ffffff'));
    parent.add(this.mesh);
  }

  /**
   * Existing BoardScene call remains valid. An owner with a shared budget can
   * pass it as the second argument; its tier must match the quality preset.
   */
  setQuality(preset, budget = null) {
    if (budget) this.setParticleBudget(budget);
    if (this.sharedBudget && this.sharedBudget.tier !== preset.tier) {
      throw new Error(`Shared particle budget tier ${this.sharedBudget.tier} does not match ${preset.tier}`);
    }
    this.preset = preset;
    this.ensureCapacity(preset.particles);
    if (this.sharedBudget) {
      this.budget = this.sharedBudget;
      this.applyLimit(this.budget.effects);
      return this.budget;
    }

    const previousTier = this.tier;
    this.tier = preset.tier;
    if (!this.explicitWeatherMesh) this.weatherMesh = findLegacyWeatherMesh(this.parent);
    const currentWeather = this.weatherMesh?.count ?? preset.weatherParticles ?? 0;
    // BoardScene calls effects.setQuality() immediately before refreshWeather().
    // On a tier change the old count is therefore stale: reserve the tier maximum
    // for this transition, then sync to the new count at the next update().
    const requested = previousTier && previousTier !== preset.tier
      ? Math.max(currentWeather, preset.weatherParticles ?? 0)
      : currentWeather;
    this.budget = new ParticleBudget(preset);
    this.budget.setWeather(requested, false);
    this.applyLimit(this.budget.effects);
    return this.budget;
  }

  /** Explicit integration hook for main/BoardScene; the budget remains caller-owned. */
  setParticleBudget(budget) {
    this.sharedBudget = budget;
    this.budget = budget;
    if (budget) {
      this.ensureCapacity(Math.max(budget.total ?? 0, budget.effects ?? 0));
      this.applyLimit(budget.effects);
    }
  }

  /**
   * Grows pool and instanced buffers only when a tier upgrade exceeds current
   * capacity. Downgrades keep the existing buffer and lower this.limit instead.
   */
  ensureCapacity(targetCapacity) {
    const nextCapacity = effectCount(targetCapacity);
    if (nextCapacity <= this.maxParticles) return false;
    for (let i = this.maxParticles; i < nextCapacity; i++) {
      this.pool.push({
        life: 0, maxLife: 1, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
        rotation: new THREE.Vector3(), spin: new THREE.Vector3(), color: new THREE.Color(), size: 1, gravity: 1,
      });
    }
    const oldMesh = this.mesh;
    const nextMesh = new THREE.InstancedMesh(oldMesh.geometry, oldMesh.material, nextCapacity);
    nextMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    nextMesh.frustumCulled = false;
    nextMesh.count = oldMesh.count;
    nextMesh.renderOrder = oldMesh.renderOrder;
    if (oldMesh.count > 0) {
      nextMesh.instanceMatrix.array.set(oldMesh.instanceMatrix.array.subarray(0, oldMesh.count * 16));
    }
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < nextCapacity; i++) nextMesh.setColorAt(i, white);
    if (oldMesh.count > 0 && oldMesh.instanceColor && nextMesh.instanceColor) {
      nextMesh.instanceColor.array.set(oldMesh.instanceColor.array.subarray(0, oldMesh.count * 3));
    }
    if (oldMesh.count > 0) {
      nextMesh.instanceMatrix.needsUpdate = true;
      if (nextMesh.instanceColor) nextMesh.instanceColor.needsUpdate = true;
    }
    if (this.parent) this.parent.add(nextMesh);
    oldMesh.removeFromParent();
    oldMesh.dispose();
    this.mesh = nextMesh;
    this.maxParticles = nextCapacity;
    return true;
  }

  syncBudget() {
    if (!this.preset || !this.budget) return;
    if (this.sharedBudget) {
      this.applyLimit(this.sharedBudget.effects);
      return;
    }
    const requested = this.weatherMesh?.count ?? this.preset.weatherParticles ?? 0;
    if (this.budget.setWeather(requested, false)) this.applyLimit(this.budget.effects);
  }

  applyLimit(value) {
    const limit = Math.min(this.maxParticles, effectCount(value));
    if (limit < this.limit) {
      for (let i = limit; i < this.maxParticles; i++) {
        if (this.pool[i].life > 0) {
          this.pool[i].life = 0;
          this.retired++;
        }
      }
    }
    this.limit = limit;
    if (this.cursor >= limit) this.cursor = 0;
    if (this.mesh.count > limit) this.mesh.count = limit;
  }

  clear() {
    for (const particle of this.pool) particle.life = 0;
    this.cursor = 0;
    this.mesh.count = 0;
  }

  spawn(position, color, { speed = 2.4, life = 1.1, upward = 2.8, gravity = 4.5, size = 1 } = {}) {
    const limit = Math.min(this.limit, this.maxParticles);
    if (limit === 0) return false;
    if (this.cursor >= limit) this.cursor = 0;
    const particle = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % limit;
    particle.life = particle.maxLife = life * (0.75 + this.random() * 0.5);
    particle.position.copy(position);
    const angle = this.random() * Math.PI * 2;
    const force = speed * (0.35 + this.random() * 0.65);
    particle.velocity.set(Math.cos(angle) * force, upward * (0.45 + this.random() * 0.75), Math.sin(angle) * force);
    particle.rotation.set(this.random() * 3, this.random() * 3, this.random() * 3);
    particle.spin.set((this.random() - 0.5) * 8, (this.random() - 0.5) * 8, (this.random() - 0.5) * 8);
    particle.color.set(color);
    particle.size = size * (0.65 + this.random() * 0.8);
    particle.gravity = gravity;
    return true;
  }

  recordRequest(requested, spawned) {
    this.requested += requested;
    this.spawned += spawned;
    this.dropped += requested - spawned;
  }

  burst(position, owner, amount = 26) {
    const info = ownerInfo(owner);
    const colors = [info.color, info.light, '#fff3a6', '#fffaf0'];
    const requested = effectCount(amount);
    const count = Math.min(requested, this.limit);
    for (let i = 0; i < count; i++) this.spawn(position, colors[i % colors.length], { speed: 2.1, upward: 3.4, life: 1.05, size: 1.15 });
    this.recordRequest(requested, count);
  }

  confetti(center, amount = 150) {
    const colors = ['#19b8d0', '#ff6f61', '#f6c94c', '#9b7ede', '#fffaf0', '#83cfa0'];
    const requested = effectCount(amount);
    const count = Math.min(requested, this.limit);
    for (let i = 0; i < count; i++) {
      this.confettiPosition.set(
        center.x + (this.random() - 0.5) * 12,
        7 + this.random() * 4,
        center.z + (this.random() - 0.5) * 9,
      );
      this.spawn(this.confettiPosition, colors[i % colors.length], { speed: 0.8, upward: -0.2, life: 3.4, gravity: 1.25, size: 1.25 });
    }
    this.recordRequest(requested, count);
  }

  update(dt) {
    this.syncBudget();
    const previousCount = this.mesh.count;
    if (this.limit === 0) {
      this.mesh.count = 0;
      return;
    }
    let active = 0;
    for (let i = 0; i < this.limit; i++) {
      const particle = this.pool[i];
      if (particle.life <= 0) continue;
      particle.life -= dt;
      if (particle.life <= 0) continue;
      particle.velocity.y -= particle.gravity * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      particle.rotation.addScaledVector(particle.spin, dt);
      const fadeScale = Math.min(1, particle.life * 3) * particle.size;
      this.dummy.position.copy(particle.position);
      this.dummy.rotation.set(particle.rotation.x, particle.rotation.y, particle.rotation.z);
      this.dummy.scale.setScalar(fadeScale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(active, this.dummy.matrix);
      this.mesh.setColorAt(active, particle.color);
      active++;
    }
    this.mesh.count = active;
    if (active > 0 || previousCount > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Diagnostics only. requested/spawned/dropped cover burst + confetti calls. */
  getStats() {
    const weather = this.weatherMesh?.count ?? this.budget?.weather ?? 0;
    return {
      active: this.mesh.count,
      limit: this.limit,
      capacity: this.maxParticles,
      requested: this.requested,
      spawned: this.spawned,
      dropped: this.dropped,
      retired: this.retired,
      weather,
      combinedActive: weather + this.mesh.count,
      combinedLimit: weather + this.limit,
      shared: Boolean(this.sharedBudget),
      budget: this.budget?.getStats() || null,
    };
  }

  dispose() {
    this.clear();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
    this.weatherMesh = null;
    this.sharedBudget = null;
    this.budget = null;
    this.parent = null;
  }
}
