// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { RIG_SPECS } from '/src/render/animals/animal-rig-data.js';
import { quatRotateVec } from '/src/render/animals/animal-motion.js';
import { forEachPosedVertex } from '/src/render/animals/animal-envelope.js';

/**
 * Shared geometric anatomy evidence for the standalone exact-camera probe and
 * the live BoardScene probe. This is proof tooling, not production animation
 * code. Every target-cadet raycast uses CPU-posed merged geometry with the same
 * part transforms as the vertex shader; Three's unposed rest geometry is never
 * used for the target cadet.
 *
 * Metrics are geometric center rays, exact foot-triangle-centroid samples and
 * projected bounds/center distances in CSS pixels. They are NOT exact visible
 * pixel counts, human readability scores, or proof that unsampled surface is
 * hidden. Environment raycasts are only as exact as the objects supplied by
 * the caller; the live probe filters and labels those objects explicitly.
 */

export const ANATOMY_DISTINCT_PX = 2;
const CYL_VERTS = new THREE.CylinderGeometry(1, 1, 1, 4, 1, false).toNonIndexed().attributes.position.count;
const FOOT_VERTS = new THREE.SphereGeometry(1, 4, 3).toNonIndexed().attributes.position.count;

function partPointToRootLocal(point, parts, partIndex, restPivot) {
  const o = partIndex * 9;
  const px = parts[o], py = parts[o + 1], pz = parts[o + 2];
  const rx = restPivot ? restPivot[0] : px, ry = restPivot ? restPivot[1] : py, rz = restPivot ? restPivot[2] : pz;
  const v = [(point[0] - rx) * parts[o + 8], (point[1] - ry) * parts[o + 7], (point[2] - rz) * parts[o + 8]];
  quatRotateVec(parts, o + 3, v, 0, v, 0);
  return [v[0] + px, v[1] + py, v[2] + pz];
}

function composeRootMatrix(root) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(root.x, root.y, root.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, root.yaw, 0, 'XYZ')),
    new THREE.Vector3(root.scale, root.scale, root.scale),
  );
}

/** Derive real foot centers, bounds and exact global vertex ranges per foot part. */
export function footDefinitions(species, rig) {
  const spec = RIG_SPECS[species];
  if (!spec) throw new Error(`No rig contract for ${species}`);
  if (rig.body.index) throw new Error(`${species}: anatomy evidence expects non-indexed merged geometry`);
  const positions = rig.body.attributes.position;
  const partAttribute = rig.body.attributes.aPart;
  const feet = [];
  for (const thigh of spec.parts) {
    if (thigh.role !== 'thigh') continue;
    const shin = spec.parts.find((p) => p.role === 'shin' && p.parent === thigh.name);
    const foot = spec.parts.find((p) => p.role === 'foot' && p.parent === shin?.name);
    if (!shin || !foot) throw new Error(`Missing shin/foot for ${thigh.name}`);
    const shinIndex = rig.partIndexByName.get(shin.name);
    const footIndex = rig.partIndexByName.get(foot.name);
    const shinVertices = [];
    const vertices = [];
    for (let i = 0; i < partAttribute.count; i++) {
      const part = partAttribute.getX(i);
      if (part === shinIndex) shinVertices.push(i);
      if (part === footIndex) vertices.push(i);
    }
    if (shinVertices.length !== CYL_VERTS) {
      throw new Error(`${species}/${shin.name}: expected one cylinder, got ${shinVertices.length} vertices`);
    }
    if (vertices.length !== FOOT_VERTS) {
      throw new Error(`${species}/${foot.name}: expected ONE foot sphere, got ${vertices.length} vertices`);
    }
    const first = vertices[0], last = vertices[vertices.length - 1];
    if (vertices.some((vertex, i) => vertex !== first + i)) {
      throw new Error(`${species}/${foot.name}: foot primitive is not contiguous in merged geometry`);
    }
    const footVertexStart = first, footVertexEnd = last;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const i of vertices) {
      for (let axis = 0; axis < 3; axis++) {
        const value = positions.getComponent(i, axis);
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
    feet.push({
      leg: thigh.leg,
      thighIndex: rig.partIndexByName.get(thigh.name),
      shinIndex, footIndex, footVertexStart, footVertexEnd,
      center: min.map((value, axis) => (value + max[axis]) / 2),
      boundsHalfExtents: min.map((value, axis) => (max[axis] - value) / 2),
      restBounds: { min, max }, footVertexCount: vertices.length,
    });
  }
  return feet;
}

function posedRaycastMeshes(observation, feet, rootMatrix) {
  const { rig, parts } = observation;
  const meshes = [];
  for (const [kind, source] of [['body', rig.body], ['accent', rig.accent]]) {
    // Keep root-local posed vertices here. rootMatrix includes the instance
    // root and, for live BoardScene evidence, all ancestor world transforms.
    const posed = new Float32Array(source.attributes.position.array.length);
    let vertex = 0;
    forEachPosedVertex(source, parts, (x, y, z) => {
      const j = vertex * 3;
      posed[j] = x; posed[j + 1] = y; posed[j + 2] = z;
      vertex++;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(posed, 3));
    if (source.index) geometry.setIndex(source.index.clone());
    const faceParts = [], faceFoot = [];
    const footRanges = new Map(feet.map((foot) => [foot.footIndex, foot]));
    const triangles = (source.index ? source.index.count : source.attributes.position.count) / 3;
    for (let i = 0; i < triangles; i++) {
      const vi = source.index ? source.index.getX(i * 3) : i * 3;
      const partIndex = source.attributes.aPart.getX(vi);
      const foot = footRanges.get(partIndex);
      faceParts.push(partIndex);
      faceFoot.push(Boolean(foot && vi >= foot.footVertexStart && vi <= foot.footVertexEnd));
    }
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.userData.faceParts = faceParts;
    mesh.userData.faceFoot = faceFoot;
    mesh.userData.kind = kind;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(rootMatrix);
    mesh.matrixWorld.copy(rootMatrix);
    meshes.push(mesh);
  }
  return meshes;
}

function environmentLabel(object) {
  return object.userData.probeLabel || object.userData.kind || object.name || object.type;
}

function projectedRigBounds(meshes, camera, W, H) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity,
    vertexCount: 0, inFrameVertexCount: 0 };
  const vertex = new THREE.Vector3();
  for (const mesh of meshes) {
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).project(camera);
      const x = (vertex.x + 1) * 0.5 * W, y = (1 - vertex.y) * 0.5 * H;
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
      bounds.vertexCount++;
      if (vertex.x >= -1 && vertex.x <= 1 && vertex.y >= -1 && vertex.y <= 1 && vertex.z >= -1 && vertex.z <= 1) {
        bounds.inFrameVertexCount++;
      }
    }
  }
  return {
    minX: bounds.minX, minY: bounds.minY, maxX: bounds.maxX, maxY: bounds.maxY,
    width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY,
    vertexCount: bounds.vertexCount, inFrameVertexCount: bounds.inFrameVertexCount,
    meaning: 'projected geometric vertex bounds in CSS pixels, not visible-pixel bounds',
  };
}

export function measureFeet(observation, camera, species, viewport) {
  const { W, H } = viewport;
  const spec = RIG_SPECS[species];
  const feet = footDefinitions(species, observation.rig);
  const rootMatrix = observation.rootMatrix
    ? observation.rootMatrix.clone()
    : composeRootMatrix(observation.root);
  const meshes = posedRaycastMeshes(observation, feet, rootMatrix);
  const bodyMesh = meshes.find((mesh) => mesh.userData.kind === 'body');
  const environment = viewport.objects || [viewport.ground];
  const objects = [...meshes, ...environment.filter(Boolean)];
  const raycaster = new THREE.Raycaster();
  const projectedBounds = projectedRigBounds(meshes, camera, W, H);

  const rows = feet.map((foot) => {
    const restAttribute = observation.rig.body.attributes.aRestPivot;
    const restPivot = restAttribute ? [
      restAttribute.getX(foot.footVertexStart), restAttribute.getY(foot.footVertexStart), restAttribute.getZ(foot.footVertexStart),
    ] : null;
    const rootLocal = partPointToRootLocal(foot.center, observation.parts, foot.footIndex, restPivot);
    const world = new THREE.Vector3().fromArray(rootLocal).applyMatrix4(rootMatrix);
    const ndc = world.clone().project(camera);
    const fullPx = { x: (ndc.x + 1) * 0.5 * W, y: (1 - ndc.y) * 0.5 * H };
    const inFullFrame = ndc.x >= -1 && ndc.x <= 1 && ndc.y >= -1 && ndc.y <= 1 && ndc.z >= -1 && ndc.z <= 1;
    const direction = world.clone().sub(camera.position);
    const targetDistance = direction.length();
    raycaster.set(camera.position, direction.normalize());
    raycaster.near = 0;
    raycaster.far = targetDistance + 0.0001;
    const hits = raycaster.intersectObjects(objects, false);
    const hit = hits.find((h) => h.distance <= targetDistance + 0.0001) || null;
    let hitPart = -1, hitName = 'none', hitRole = 'none', hitLeg = null, hitFoot = false;
    if (hit) {
      const faceParts = hit.object.userData.faceParts;
      const faceFoot = hit.object.userData.faceFoot;
      hitPart = faceParts ? faceParts[hit.faceIndex] : -1;
      hitFoot = faceFoot ? faceFoot[hit.faceIndex] : false;
      if (hit.object === bodyMesh && hitPart >= 0 && spec.parts[hitPart]) {
        hitName = spec.parts[hitPart].name;
        hitRole = spec.parts[hitPart].role;
        hitLeg = spec.parts[hitPart].leg || null;
      } else {
        hitName = environmentLabel(hit.object);
        hitRole = 'environment';
      }
    }
    const rayHitTargetFoot = Boolean(hit && hit.object === bodyMesh && hitPart === foot.footIndex && hitFoot);
    return {
      leg: foot.leg, thighIndex: foot.thighIndex, shinIndex: foot.shinIndex, footIndex: foot.footIndex,
      centerRest: foot.center, boundsHalfExtentsRest: foot.boundsHalfExtents,
      restBounds: foot.restBounds, footVertexCount: foot.footVertexCount,
      footVertexStart: foot.footVertexStart, footVertexEnd: foot.footVertexEnd,
      centerWorld: world.toArray(), ndc: { x: ndc.x, y: ndc.y, z: ndc.z }, fullPx, inFullFrame,
      targetDistance,
      firstHit: hit ? {
        part: hitPart, name: hitName, role: hitRole, leg: hitLeg,
        object: environmentLabel(hit.object), footPrimitive: hitFoot, distance: hit.distance,
        deltaFromTarget: targetDistance - hit.distance,
      } : null,
      chainRayHit: Boolean(hit && hit.object === bodyMesh && (hitPart === foot.shinIndex || hitPart === foot.footIndex)),
      rayHitTargetFoot,
      visibleFootCenter: rayHitTargetFoot && inFullFrame,
      minOtherDistancePx: null,
      distinctAt2px: false,
    };
  });

  // A blocked center ray does NOT prove that the whole foot is hidden. Cast
  // one ray to every real foot-triangle centroid and require the same triangle
  // to be the first hit. This is geometric sample coverage, not pixel area.
  const samplePositions = bodyMesh.geometry.attributes.position;
  const sampleParts = bodyMesh.userData.faceParts;
  const sampleFoot = bodyMesh.userData.faceFoot;
  for (let footIndex = 0; footIndex < feet.length; footIndex++) {
    const foot = feet[footIndex], row = rows[footIndex];
    const occluders = {};
    let total = 0, visible = 0;
    for (let face = 0; face < sampleParts.length; face++) {
      if (sampleParts[face] !== foot.footIndex || !sampleFoot[face]) continue;
      total++;
      const target = new THREE.Vector3();
      for (let corner = 0; corner < 3; corner++) {
        const vi = face * 3 + corner;
        target.x += samplePositions.getX(vi) / 3;
        target.y += samplePositions.getY(vi) / 3;
        target.z += samplePositions.getZ(vi) / 3;
      }
      target.applyMatrix4(bodyMesh.matrixWorld);
      const ndc = target.clone().project(camera);
      const inFrame = ndc.x >= -1 && ndc.x <= 1 && ndc.y >= -1 && ndc.y <= 1 && ndc.z >= -1 && ndc.z <= 1;
      const direction = target.clone().sub(camera.position);
      const targetDistance = direction.length();
      raycaster.set(camera.position, direction.normalize());
      raycaster.near = 0;
      raycaster.far = targetDistance + 0.0001;
      const hits = raycaster.intersectObjects(objects, false);
      const hit = hits.find((h) => h.distance <= targetDistance + 0.0001) || null;
      if (hit && hit.object === bodyMesh && hit.faceIndex === face && inFrame) {
        visible++;
      } else {
        const part = hit && hit.object === bodyMesh ? sampleParts[hit.faceIndex] : -1;
        const name = hit ? (part >= 0 && spec.parts[part] ? spec.parts[part].name : environmentLabel(hit.object)) : 'none';
        occluders[name] = (occluders[name] || 0) + 1;
      }
    }
    row.triangleSamples = { total, visibleSameTriangleInFrame: visible,
      ratio: total ? visible / total : 0, occluders };
    row.anyFootSurfaceSampleVisible = visible > 0;
  }

  const pairwise = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const distancePx = Math.hypot(rows[i].fullPx.x - rows[j].fullPx.x, rows[i].fullPx.y - rows[j].fullPx.y);
      pairwise.push({ a: rows[i].leg, b: rows[j].leg, distancePx,
        bothFootCentersVisible: rows[i].visibleFootCenter && rows[j].visibleFootCenter });
      if (rows[i].visibleFootCenter && rows[j].visibleFootCenter) {
        rows[i].minOtherDistancePx = rows[i].minOtherDistancePx === null ? distancePx : Math.min(rows[i].minOtherDistancePx, distancePx);
        rows[j].minOtherDistancePx = rows[j].minOtherDistancePx === null ? distancePx : Math.min(rows[j].minOtherDistancePx, distancePx);
      }
    }
  }
  for (const row of rows) row.distinctAt2px = row.visibleFootCenter && row.minOtherDistancePx !== null && row.minOtherDistancePx >= ANATOMY_DISTINCT_PX;
  const summary = {
    expectedFootCount: rows.length,
    chainRayHitCount: rows.filter((r) => r.chainRayHit && r.inFullFrame).length,
    footCenterSurfaceVisibleCount: rows.filter((r) => r.visibleFootCenter).length,
    anyFootSurfaceSampleVisibleCount: rows.filter((r) => r.anyFootSurfaceSampleVisible).length,
    distinctFootCentersAt2pxCount: rows.filter((r) => r.distinctAt2px).length,
    allExpectedFootCentersVisible: rows.every((r) => r.visibleFootCenter),
    allExpectedFeetHaveAnyVisibleTriangleSample: rows.every((r) => r.anyFootSurfaceSampleVisible),
    allExpectedFootCentersDistinctAt2px: rows.every((r) => r.distinctAt2px),
    minPairDistancePx: pairwise.length ? Math.min(...pairwise.map((p) => p.distancePx)) : null,
    distinctThresholdPx: ANATOMY_DISTINCT_PX,
    projectedRigBoundsPx: projectedBounds,
    meaning: 'CPU-posed center rays plus exact foot-triangle-centroid samples, projected bounds and center distances; not human readability, exact visible-pixel counts or proof that an unsampled region is hidden',
  };
  for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
  return { summary, feet: rows, pairwise, rootMatrix: rootMatrix.toArray() };
}
