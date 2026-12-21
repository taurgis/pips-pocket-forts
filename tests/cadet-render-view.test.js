// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';
import { resetClearanceRegistry } from '../src/render/animals/cadet-spatial.js';
import {
  createRenderView,
  snapshotRenderView,
  collectArrivals,
  finishRenderFrame,
} from '../src/render/render-interpolation.js';

const DT = 1 / 60;

function world(linkLength = 20) {
  const positions = new Map([
    ['a', new THREE.Vector3(0, 0.2, 0)],
    ['b', new THREE.Vector3(linkLength, 0.2, 0)],
  ]);
  return { parent: new THREE.Group(), positions };
}

function group(progress, pid = 'g') {
  return { from: 'a', to: 'b', owner: 'player', progress, variant: 'fox', pid };
}

function poseJson(batch) {
  return JSON.stringify(batch.poses.slice(0, batch.poseCount));
}

function digestArticulated(batch) {
  const hash = createHash('sha256');
  hash.update(poseJson(batch.legacy));
  for (const variant of batch.variants) {
    for (const mesh of [variant.body, variant.accent]) {
      hash.update(Buffer.from(mesh.instanceMatrix.array.buffer));
    }
    hash.update(Buffer.from(variant.partTex.data.buffer));
  }
  return hash.digest('hex');
}

function withLegacyBatch(fn, pool = []) {
  resetClearanceRegistry();
  const { parent, positions } = world();
  const batch = new CadetBatch(parent, 16, pool);
  try {
    return fn(batch, positions, pool);
  } finally {
    batch.dispose();
    resetClearanceRegistry();
  }
}

test('null view is byte-identical to omitted view, including speed deltas and clamped progress', () => {
  const run = (omitView) => withLegacyBatch((batch, positions, pool) => {
    const groups = [group(0.25, 'a'), group(1.4, 'b'), group(undefined, 'c'), group(-0.5, 'd')];
    const poolRef = batch.renderList;
    const frames = [];
    for (let frame = 0; frame < 3; frame++) {
      const values = frame === 0 ? [0.25, 1.4, undefined, -0.5] : frame === 1 ? [0.5, 1.2, 0.1, 0.2] : [0.75, 1.0, 0.3, 0.4];
      groups.forEach((g, i) => { g.progress = values[i]; });
      const elapsed = frame * DT;
      if (omitView) batch.computePoses(groups, positions, elapsed);
      else batch.computePoses(groups, positions, elapsed, null);
      frames.push(poseJson(batch));
      assert.equal(batch.renderList, poolRef, 'caller pool identity is stable');
      assert.equal(batch.renderList, pool, 'caller-owned array is used directly');
      assert.deepEqual(batch.renderList, groups, 'null view keeps current group order and refs');
    }
    return frames;
  });
  assert.deepEqual(run(false), run(true));
});

test('interpolated progress drives the pose but never mutates simulation progress or group identity', () => {
  withLegacyBatch((batch, positions, pool) => {
    const g = group(0.2, 'lerp');
    const view = createRenderView(DT);
    snapshotRenderView(view, [g]);
    g.progress = 0.3;
    finishRenderFrame(view, 0.25 * DT, DT);
    batch.computePoses([g], positions, DT, view);
    assert.equal(batch.poseCount, 1);
    const pose = batch.poses[0];
    assert.ok(Math.abs(pose.progress - 0.225) < 1e-12, `render progress ${pose.progress}`);
    assert.ok(Math.abs(pose.distance - (pose.insetA + 0.225 * pose.segmentLength)) < 1e-9);
    assert.equal(pose.group, g, 'pose retains the original group object');
    assert.equal(batch.renderList[0], g, 'render pool retains the original group object');
    assert.equal(g.progress, 0.3, 'simulation progress is read-only');
    const poolRef = batch.renderList;
    finishRenderFrame(view, 0.75 * DT, DT);
    batch.computePoses([g], positions, 2 * DT, view);
    assert.equal(batch.renderList, poolRef, 'pool is reused on the next frame');
    assert.ok(Math.abs(batch.poses[0].progress - 0.275) < 1e-12);
    assert.equal(g.progress, 0.3);
    assert.equal(pool, batch.renderList);
  });
});

test('arrived groups render only inside the gated window and retain identity and clamped lerp', () => {
  withLegacyBatch((batch, positions) => {
    const live = group(0.4, 'live');
    const arrived = group(0.8, 'arrived');
    const view = createRenderView(DT);
    snapshotRenderView(view, [live, arrived]);
    live.progress = 0.4;
    arrived.progress = 1;
    collectArrivals(view);
    finishRenderFrame(view, 0.5 * DT, DT);
    view.renderArrived = true;
    batch.computePoses([live], positions, DT, view);
    assert.equal(batch.renderList.length, 2, 'current + last-step arrival');
    assert.equal(batch.renderList[0], live);
    assert.equal(batch.renderList[1], arrived, 'arrival is the original object, not a clone');
    const arrivedPose = batch.poses.find((pose) => pose.group === arrived);
    assert.ok(arrivedPose, 'arrived group has a pose inside the window');
    assert.ok(Math.abs(arrivedPose.progress - 0.9) < 1e-12, `arrival lerp ${arrivedPose.progress}`);
    assert.equal(arrived.progress, 1, 'arrival simulation state is unchanged');
    view.renderArrived = false;
    batch.computePoses([live], positions, 2 * DT, view);
    assert.equal(batch.renderList.length, 1, 'arrival drops when the window closes');
    assert.equal(batch.renderList[0], live);
    assert.ok(!batch.poses.slice(0, batch.poseCount).some((pose) => pose.group === arrived));
  });
});

test('simultaneous convoy groups keep independent identities and motion records under a view', () => {
  withLegacyBatch((batch, positions) => {
    const first = group(0.2, 'first');
    const second = group(0.4, 'second');
    const view = createRenderView(DT);
    snapshotRenderView(view, [first, second]);
    first.progress = 0.3;
    second.progress = 0.5;
    finishRenderFrame(view, 0.5 * DT, DT);
    batch.computePoses([first, second], positions, DT, view);
    assert.equal(batch.poseCount, 2);
    assert.equal(batch.poses[0].group, first);
    assert.equal(batch.poses[1].group, second);
    assert.notEqual(batch.motion.get(first), batch.motion.get(second));
    assert.ok(Math.abs(batch.motion.get(first).progress - 0.25) < 1e-12);
    assert.ok(Math.abs(batch.motion.get(second).progress - 0.45) < 1e-12);
    assert.equal(first.progress, 0.3);
    assert.equal(second.progress, 0.5);
  });
});

test('ArticulatedCadetBatch forwards view and shares the caller-owned render pool', () => {
  resetClearanceRegistry();
  const { parent, positions } = world();
  const pool = [];
  const batch = new ArticulatedCadetBatch(parent, 8, { renderList: pool });
  try {
    const g = group(0.2, 'articulated');
    const view = createRenderView(DT);
    snapshotRenderView(view, [g]);
    g.progress = 0.3;
    finishRenderFrame(view, 0.25 * DT, DT);
    batch.sync([g], positions, DT, view);
    assert.equal(batch.renderList, pool);
    assert.equal(batch.legacy.renderList, pool);
    assert.equal(batch.legacy.poses[0].group, g);
    assert.ok(Math.abs(batch.legacy.poses[0].progress - 0.225) < 1e-12);
    assert.equal(g.progress, 0.3);
  } finally {
    batch.dispose();
    resetClearanceRegistry();
  }
});

test('Articulated null-view sync is byte-identical to omitted-view sync', () => {
  const run = (omitView) => {
    resetClearanceRegistry();
    const { parent, positions } = world();
    const batch = new ArticulatedCadetBatch(parent, 8);
    try {
      const groups = [group(0.2, 'a'), group(0.4, 'b')];
      for (let frame = 0; frame < 3; frame++) {
        groups[0].progress = 0.2 + frame * 0.1;
        groups[1].progress = 0.4 + frame * 0.1;
        const elapsed = frame * DT;
        if (omitView) batch.sync(groups, positions, elapsed);
        else batch.sync(groups, positions, elapsed, null);
      }
      return digestArticulated(batch);
    } finally {
      batch.dispose();
      resetClearanceRegistry();
    }
  };
  assert.equal(run(false), run(true));
});
