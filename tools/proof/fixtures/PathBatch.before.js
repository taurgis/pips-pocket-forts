// SPDX-License-Identifier: MIT
// A/B PROOF FIXTURE — do not edit by hand.
// Verbatim copy of src/render/board/PathBatch.js as it existed when the user reported
// flickering/dashed road and overlay lines (tube overlays at y 0.34, cone
// arrows at y 0.42 buried in the target fort, endpoint inset min(0.88, L*0.25),
// no third-fort splitting, no polygonOffset). The ONLY change versus the
// original file is the palette import specifier below (fixture lives in
// tools/proof/fixtures/ instead of src/game/). Provenance hash of the
// original source is recorded in docs/reference/path-ab-proof.md.
// Built into the "before" dist by tools/proof/vite.path-before.config.js.
import * as THREE from 'three';
import { ownerInfo } from '../../../src/render/palette.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Roads, active stream overlays and direction arrows: three instanced draw calls. */
export class PathBatch {
  constructor(parent, maxLinks = 32, pathColor = '#fff0c7') {
    this.group = new THREE.Group();
    this.group.name = 'Instanced roads and supply lines';
    parent.add(this.group);
    this.maxLinks = maxLinks;
    this.dummy = new THREE.Object3D();
    this.direction = new THREE.Vector3();
    this.start = new THREE.Vector3();
    this.end = new THREE.Vector3();
    this.middle = new THREE.Vector3();
    this.color = new THREE.Color();
    this.quaternion = new THREE.Quaternion();
    this.base = this.make(new THREE.CylinderGeometry(0.115, 0.115, 1, 8), new THREE.MeshStandardMaterial({ color: pathColor, roughness: 0.9 }), maxLinks, false);
    this.active = this.make(new THREE.CylinderGeometry(0.065, 0.065, 1, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }), maxLinks * 2, true);
    this.arrows = this.make(new THREE.ConeGeometry(0.16, 0.34, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), maxLinks * 2, true);
    this.base.receiveShadow = true;
  }

  make(geometry, material, count, colors) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    if (colors) for (let i = 0; i < count; i++) mesh.setColorAt(i, this.color.set('#ffffff'));
    this.group.add(mesh);
    return mesh;
  }

  endpoints(a, b) {
    this.start.copy(a);
    this.end.copy(b);
    this.direction.subVectors(this.end, this.start).setY(0);
    const length = this.direction.length();
    this.direction.normalize();
    this.start.addScaledVector(this.direction, Math.min(0.88, length * 0.25));
    this.end.addScaledVector(this.direction, -Math.min(0.88, length * 0.25));
    return this.direction.subVectors(this.end, this.start).normalize();
  }

  cylinder(mesh, index, a, b, y) {
    const direction = this.endpoints(a, b);
    const length = this.start.distanceTo(this.end);
    this.middle.addVectors(this.start, this.end).multiplyScalar(0.5);
    this.middle.y = y;
    this.quaternion.setFromUnitVectors(UP, direction);
    this.dummy.position.copy(this.middle);
    this.dummy.quaternion.copy(this.quaternion);
    this.dummy.scale.set(1, length, 1);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
    return direction;
  }

  sync(links, streams, positions) {
    this.base.count = Math.min(links.length, this.maxLinks);
    for (let i = 0; i < this.base.count; i++) {
      const link = links[i];
      const a = positions.get(link.a);
      const b = positions.get(link.b);
      if (a && b) this.cylinder(this.base, i, a, b, 0.2);
    }
    const count = Math.min(streams.length, this.maxLinks * 2);
    this.active.count = this.arrows.count = count;
    for (let i = 0; i < count; i++) {
      const stream = streams[i];
      const a = positions.get(stream.from);
      const b = positions.get(stream.to);
      if (!a || !b) continue;
      const direction = this.cylinder(this.active, i, a, b, 0.34);
      const info = ownerInfo(stream.owner);
      this.active.setColorAt(i, this.color.set(info.color));
      this.end.addScaledVector(direction, -0.28);
      this.end.y = 0.42;
      this.quaternion.setFromUnitVectors(UP, direction);
      this.dummy.position.copy(this.end);
      this.dummy.quaternion.copy(this.quaternion);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.arrows.setMatrixAt(i, this.dummy.matrix);
      this.arrows.setColorAt(i, this.color.set(info.light));
    }
    for (const mesh of [this.base, this.active, this.arrows]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    const geometries = new Set();
    const materials = new Set();
    this.group.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.group.removeFromParent();
  }
}
