// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  LANDING_Y, LIFTOFF_Y, airApex, airBalloonScale, airEase, sampleAirFlight, shadowScale, shadowStrength,
} from '../src/render/animals/balloon-flight.js';
import { BALLOON_CAPACITY, BalloonFlightBatch, TRAIL_CAPACITY } from '../src/render/animals/BalloonFlightBatch.js';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';

const A = { x: -4, y: 0, z: 1 };
const B = { x: 6, y: 0, z: -3 };

test('flight starts above the source fort and ends above the target fort', () => {
  const o = {};
  sampleAirFlight(A, B, 0, o);
  assert.ok(Math.hypot(o.x - A.x, o.z - A.z) < 1e-9);
  assert.ok(Math.abs(o.y - (A.y + LIFTOFF_Y)) < 1e-9);
  sampleAirFlight(A, B, 1, o);
  assert.ok(Math.hypot(o.x - B.x, o.z - B.z) < 1e-9);
  assert.ok(Math.abs(o.y - (B.y + LANDING_Y)) < 1e-9);
});

test('altitude is positive mid-flight, zero at both ends, apex grows with distance', () => {
  const o = {};
  sampleAirFlight(A, B, 0.5, o);
  assert.ok(o.altitude > 2);
  assert.ok(o.y > Math.max(A.y + LIFTOFF_Y, B.y + LANDING_Y) + 2);
  sampleAirFlight(A, B, 0, o);
  assert.equal(o.altitude, 0);
  sampleAirFlight(A, B, 1, o);
  assert.ok(Math.abs(o.altitude) < 1e-9);
  assert.ok(airApex(20) > airApex(2));
});

test('progress along the chord is monotonic and everything is finite', () => {
  const o = {};
  let prev = -1;
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const s = airEase(t);
    assert.ok(s >= prev - 1e-12, `ease must not go backwards at t=${t}`);
    prev = s;
    for (const time of [0, 3.7]) {
      sampleAirFlight(A, B, t, o, 1.3, time);
      for (const key of ['x', 'y', 'z', 'gx', 'gy', 'gz', 'altitude', 'tx', 'tz', 'roll', 's']) {
        assert.ok(Number.isFinite(o[key]), `${key} finite at t=${t}`);
      }
    }
  }
  assert.ok(Math.abs(airEase(1) - 1) < 1e-12);
  // Degenerate (same position) must not NaN.
  sampleAirFlight(A, A, 0.5, o);
  assert.ok(Number.isFinite(o.x) && Number.isFinite(o.tx));
});

test('balloon scale inflates at launch, relaxes on landing; shadow shrinks/fades with altitude', () => {
  assert.ok(airBalloonScale(0) < airBalloonScale(0.5));
  assert.equal(airBalloonScale(0.5), 1);
  assert.ok(airBalloonScale(1) < 1 && airBalloonScale(1) > 0);
  assert.ok(shadowScale(5) < shadowScale(0.5));
  assert.ok(shadowStrength(5) < shadowStrength(0));
  assert.ok(shadowStrength(100) > 0);
});

function air(from, to, progress, owner = 'player') {
  return { from, to, owner, count: 1, progress, kind: 'air' };
}
const positions = new Map([['a', new THREE.Vector3(-4, 0, 0)], ['b', new THREE.Vector3(5, 0, 2)], ['c', new THREE.Vector3(0, 0, -6)]]);

test('BalloonFlightBatch draws one balloon per air group, ignores road groups, respects tier caps', () => {
  const parent = new THREE.Group();
  const batch = new BalloonFlightBatch(parent, { tier: 'high' });
  const groups = [air('a', 'b', 0.2), air('a', 'c', 0.6, 'enemy'), { from: 'a', to: 'b', owner: 'player', count: 1, progress: 0.4, kind: 'road' }];
  batch.sync(groups, positions, 1, null, [{ from: 'a', to: 'b', owner: 'player', kind: 'air' }]);
  assert.equal(batch.count, 2);
  assert.equal(batch.envelope.count, 2);
  assert.equal(batch.cargo.count, 2);
  assert.equal(batch.shadow.count, 2);
  assert.ok(batch.trail.count > 0 && batch.trail.count <= TRAIL_CAPACITY);
  assert.equal(batch.hull.visible, false); // only on outlines:'all'
  for (const v of batch.envelope.instanceMatrix.array.slice(0, 32)) assert.ok(Number.isFinite(v));
  for (const v of batch.trail.instanceMatrix.array.slice(0, batch.trail.count * 16)) assert.ok(Number.isFinite(v));

  const many = Array.from({ length: 60 }, (_, i) => air('a', 'b', (i % 10) / 10));
  batch.sync(many, positions, 1, null, null);
  assert.equal(batch.count, BALLOON_CAPACITY.high);
  batch.setQuality({ tier: 'low', outlines: 'none' });
  batch.sync(many, positions, 2, null, [{ from: 'a', to: 'b', owner: 'player', kind: 'air' }]);
  assert.equal(batch.count, BALLOON_CAPACITY.low);
  assert.equal(batch.trail.visible, false);
  assert.equal(batch.trail.count, 0);
  batch.dispose();
});

test('planned route shows dashes and clears; landing/launch puffs fire once per group', () => {
  const parent = new THREE.Group();
  let spawned = 0;
  const batch = new BalloonFlightBatch(parent, { tier: 'medium', effects: { spawn: () => { spawned++; return true; } } });
  batch.setPlan(positions.get('a'), { x: 3, y: 0, z: 3 });
  batch.sync([], positions, 0, null, null);
  assert.ok(batch.trail.count >= 5);
  batch.clearPlan();
  batch.sync([], positions, 0, null, null);
  assert.equal(batch.trail.count, 0);
  const g = air('a', 'b', 0.2);
  batch.sync([g], positions, 0, null, null);
  const afterLaunch = spawned;
  assert.ok(afterLaunch > 0);
  batch.sync([g], positions, 0.1, null, null);
  assert.equal(spawned, afterLaunch);
  g.progress = 0.95;
  batch.sync([g], positions, 0.2, null, null);
  assert.ok(spawned > afterLaunch);
  batch.dispose();
});

test('CadetBatch no longer walks air groups', () => {
  const parent = new THREE.Group();
  const cadets = new CadetBatch(parent);
  cadets.computePoses([air('a', 'b', 0.5)], positions, 1, null);
  assert.equal(cadets.poseCount, 0);
  cadets.dispose();
});
