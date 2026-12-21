import * as THREE from 'three';
import { ownerInfo } from '../palette.js';
import {
  ROAD_THIRD_ZONE,
  OVERLAY_THIRD_ZONE,
  OVERLAY_ENDPOINT_INSET,
  ROAD_ENDPOINT_TUCK,
  ARROW_BASE_DIST,
  ARROW_ZONE_INNER,
  ARROW_ZONE_OUTER,
  smoothstep,
  splitLinkSegments,
  linkCurveParams,
  lookupRoadCurve,
  evalLinkCurve,
  evalLinkCurveDerivative,
} from '../animals/cadet-spatial.js';

const UP = new THREE.Vector3(0, 1, 0);
const ROAD_Y = 0.2; // road ribbon center; top = 0.315 (ROAD_TOP_Y in cadet-spatial)
const FURNITURE_Y = 0.325; // overlay strip / arrow center; tops stay <= FURNITURE_TOP_Y (0.336)
const MAX_TRIM_FRACTION = 0.48; // per-side inset cap: segments never invert on short links
const ARROW_SCALE_SPAN = 0.3; // link-length range over which the arrow reaches full size
const ARROW_MIN_LINK = 2.2; // below this link length the arrow scales to zero
const IDLE_ROAD_COLOR = '#b4b1a6'; // warm storybook cobblestone grey when unconnected/idle

/**
 * Storybook cobblestone brick roads, glowing flowing stream overlays and
 * direction arrows: three instanced draw calls.
 *
 * Connected roads render as winding grey brick paths (Yellow Brick Road style);
 * active supply streams light up the bricks in the owner's vibrant color with
 * animated directional chevrons curving seamlessly from source to target.
 *
 * Clipping invariants preserved (see cadet-spatial.js & tests/cadet-clipping.test.js):
 *   - Roads and overlays split around third forts (ROAD_THIRD_ZONE / OVERLAY_THIRD_ZONE).
 *   - Road top = 0.2 + 0.23/2 = 0.315 (ROAD_TOP_Y).
 *   - Overlay strip & arrow tops <= FURNITURE_TOP_Y (0.336) < CADET_ORIGIN_Y (0.34).
 *   - Road instance scaleVec.y === d1 - d0.
 */
export class PathBatch {
  constructor(parent, maxLinks = 32, pathColor = '#fff0c7') {
    this.group = new THREE.Group();
    this.group.name = 'Instanced roads and supply lines';
    parent.add(this.group);
    this.maxLinks = maxLinks;
    this.pathColor = pathColor;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.quaternion = new THREE.Quaternion();
    // Reused per-sync buffers (allocation-free steady state).
    this.segOut = new Float32Array(128);
    this.segCuts = new Float32Array(128);
    this.fortX = new Float32Array(32);
    this.fortZ = new Float32Array(32);
    this.fortId = new Array(32);
    this.fortIndex = new Map();
    this.fortCount = 0;
    this.roadCurves = null;

    // 1. Winding storybook cobblestone road ribbon (width 0.56, len 1 along Y, thickness 0.23 along Z).
    const roadGeo = new THREE.BoxGeometry(0.56, 1, 0.23, 1, 24, 1);
    this.baseCurve = new Float32Array(maxLinks * 4);
    this.baseCurveAttr = new THREE.InstancedBufferAttribute(this.baseCurve, 4);
    this.baseCurveAttr.setUsage(THREE.DynamicDrawUsage);
    roadGeo.setAttribute('aCurve', this.baseCurveAttr);
    this.baseActive = new Float32Array(maxLinks);
    this.baseActiveAttr = new THREE.InstancedBufferAttribute(this.baseActive, 1);
    this.baseActiveAttr.setUsage(THREE.DynamicDrawUsage);
    roadGeo.setAttribute('aActive', this.baseActiveAttr);

    this.baseMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */`
        attribute vec4 aCurve;
        attribute float aActive;
        varying vec3 vLocalPos;
        varying vec3 vNormal;
        varying float vLen;
        varying float vT;
        varying float vActive;
        varying vec3 vColor;
        void main() {
          float t = mix(aCurve.z, aCurve.w, position.y + 0.5);
          float s1 = sin(3.14159265 * t);
          float curveOff = aCurve.x * s1 + aCurve.y * sin(6.2831853 * t) * s1;
          vec3 curved = position;
          curved.x += curveOff;
          vLocalPos = position;
          vNormal = normal;
          vT = t;
          vActive = aActive;
          #ifdef USE_INSTANCING
            vLen = length(instanceMatrix[1].xyz);
            vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(curved, 1.0);
          #else
            vLen = 1.0;
            vec4 mvPosition = modelViewMatrix * vec4(curved, 1.0);
          #endif
          #ifdef USE_INSTANCING_COLOR
            vColor = instanceColor;
          #else
            vColor = vec3(0.71, 0.69, 0.65);
          #endif
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec3 vLocalPos;
        varying vec3 vNormal;
        varying float vLen;
        varying float vT;
        varying float vActive;
        varying vec3 vColor;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          // Running-bond storybook brick grid along road length & width.
          float across = (vLocalPos.x + 0.28) / 0.56;
          float rowPos = (vLocalPos.y + 0.5) * max(0.5, vLen) * 3.2;
          float row = floor(rowPos);
          float fy = fract(rowPos);
          float stagger = mod(row, 2.0) * 0.5;
          float colPos = across * 3.0 + stagger;
          float col = floor(colPos);
          float fx = fract(colPos);

          float mortarX = smoothstep(0.0, 0.08, fx) * smoothstep(1.0, 0.92, fx);
          float mortarY = smoothstep(0.0, 0.09, fy) * smoothstep(1.0, 0.91, fy);
          float brickMask = mortarX * mortarY;

          float brickTone = 0.90 + 0.19 * hash21(vec2(col, row));
          float isTop = step(0.5, abs(vNormal.z));
          float curb = smoothstep(0.215, 0.245, abs(vLocalPos.x));

          // Idle stone grey with warm dark mortar vs glowing active owner bricks.
          vec3 mortarColor = mix(vec3(0.36, 0.34, 0.30), vColor * 0.42, vActive);
          vec3 curbColor = mix(vec3(0.84, 0.82, 0.76), mix(vColor, vec3(1.0), 0.55), vActive);
          vec3 brickColor = vColor * brickTone;

          // Subtle shimmer pulse traveling along active bricks.
          float glowWave = 0.5 + 0.5 * sin(vT * 18.0 - uTime * 5.0);
          brickColor = mix(brickColor, mix(brickColor, vec3(1.0), 0.26), vActive * glowWave * 0.42);

          vec3 topCol = mix(mortarColor, brickColor, brickMask);
          topCol = mix(topCol, curbColor, curb);
          // Crisp dark border around outer curbs so roads pop on snow, sand, grass & holo-decks.
          float outerEdge = smoothstep(0.252, 0.278, abs(vLocalPos.x));
          topCol = mix(topCol, vec3(0.24, 0.25, 0.28), outerEdge * 0.72);

          // Gentle sunlit bevel shading on the road sides.
          vec3 sideCol = mix(vColor * 0.62, curbColor * 0.78, 0.35);
          vec3 finalCol = mix(sideCol, topCol, isTop);
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.base = this.make(roadGeo, this.baseMaterial, maxLinks, true);
    this.base.receiveShadow = true;

    // 2. Flat winding overlay strip (width 0.24, thickness 0.02, unit length along +Z) with
    //    animated scrolling directional chevrons flowing from source -> target.
    const activeCapacity = maxLinks * 2;
    const activeGeo = new THREE.BoxGeometry(0.24, 0.02, 1, 1, 1, 24);
    this.activeCurve = new Float32Array(activeCapacity * 4);
    this.activeCurveAttr = new THREE.InstancedBufferAttribute(this.activeCurve, 4);
    this.activeCurveAttr.setUsage(THREE.DynamicDrawUsage);
    activeGeo.setAttribute('aCurve', this.activeCurveAttr);

    this.activeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */`
        attribute vec4 aCurve;
        varying vec3 vLocalPos;
        varying float vLen;
        varying vec3 vColor;
        void main() {
          float t = mix(aCurve.z, aCurve.w, position.z + 0.5);
          float s1 = sin(3.14159265 * t);
          float curveOff = aCurve.x * s1 + aCurve.y * sin(6.2831853 * t) * s1;
          vec3 curved = position;
          curved.x += curveOff;
          vLocalPos = position;
          // Extract z-axis instance scale (segment length) from instanceMatrix column 2.
          #ifdef USE_INSTANCING
            vLen = length(instanceMatrix[2].xyz);
            vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(curved, 1.0);
          #else
            vLen = 1.0;
            vec4 mvPosition = modelViewMatrix * vec4(curved, 1.0);
          #endif
          #ifdef USE_INSTANCING_COLOR
            vColor = instanceColor;
          #else
            vColor = vec3(1.0);
          #endif
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec3 vLocalPos;
        varying float vLen;
        varying vec3 vColor;
        void main() {
          // Repeats ~1.6 bright directional chevrons per world unit along +Z.
          float along = (vLocalPos.z + 0.5) * max(0.5, vLen) * 1.6;
          float across = abs(vLocalPos.x) / 0.12;
          float flow = fract(along + across * 0.42 - uTime * 2.2);
          float chevron = smoothstep(0.16, 0.34, flow) * (1.0 - smoothstep(0.54, 0.78, flow));
          float edgeFade = 1.0 - smoothstep(0.75, 1.0, across);
          vec3 col = mix(vColor * 0.94, mix(vColor, vec3(1.0), 0.78), chevron);
          gl_FragColor = vec4(col, 0.55 + 0.45 * max(chevron, edgeFade * 0.6));
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    });
    this.active = this.make(activeGeo, this.activeMaterial, activeCapacity, true);

    // 3. Flat direction chevron pointing +Z: bolder cone rotated onto +Z and squashed flat (top 0.3346 <= FURNITURE_TOP_Y).
    const chevron = new THREE.ConeGeometry(0.16, 0.36, 8).rotateX(Math.PI / 2).scale(1, 0.06, 1);
    this.arrows = this.make(
      chevron,
      new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      activeCapacity,
      true,
    );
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

  /** Install solved non-overlapping curves from BoardScene. */
  setRoadCurves(roadCurves) {
    this.roadCurves = roadCurves || null;
  }

  /** Rebuild the flat fort arrays from the positions map (once per sync). */
  updateForts(positions) {
    let n = 0;
    this.fortIndex.clear();
    for (const [id, p] of positions) {
      if (n >= this.fortX.length) this.growForts();
      this.fortX[n] = p.x;
      this.fortZ[n] = p.z;
      this.fortId[n] = id;
      this.fortIndex.set(id, n);
      n++;
    }
    this.fortCount = n;
  }

  growForts() {
    const cap = this.fortX.length * 2;
    const x = new Float32Array(cap); x.set(this.fortX); this.fortX = x;
    const z = new Float32Array(cap); z.set(this.fortZ); this.fortZ = z;
    this.fortId.length = cap;
  }

  /**
   * Rendered sub-segments of one link as flat [d0, d1, ...] distances along
   * the link from a, split around third forts. Returns the segment count.
   */
  linkSegments(a, b, idA, idB, endpointInset, zone) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz);
    if (L < 1e-6) return 0;
    const trim = Math.min(endpointInset, MAX_TRIM_FRACTION * L);
    const skipA = this.fortIndex.has(idA) ? this.fortIndex.get(idA) : -1;
    const skipB = this.fortIndex.has(idB) ? this.fortIndex.get(idB) : -1;
    return splitLinkSegments(
      a.x, a.z, b.x, b.z,
      this.fortX, this.fortZ, this.fortCount, skipA, skipB,
      zone, trim, trim, this.segOut, this.segCuts,
    );
  }

  /** Winding cobblestone road sub-segment [d0, d1] along a->b. */
  writeRoadSegment(index, a, b, d0, d1, curve, L, isActive) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ux = dx / L;
    const uz = dz / L;
    // 'YXZ': Rx(+pi/2) maps +Y -> +Z (forward) and +X -> +X (perp right = uz, -ux),
    // keeping thickness Z vertical and scaleVec.y === d1 - d0.
    this.dummy.rotation.set(Math.PI / 2, Math.atan2(ux, uz), 0, 'YXZ');
    this.dummy.position.set(a.x + ux * (d0 + d1) / 2, ROAD_Y, a.z + uz * (d0 + d1) / 2);
    this.dummy.scale.set(1, d1 - d0, 1);
    this.dummy.updateMatrix();
    this.base.setMatrixAt(index, this.dummy.matrix);
    const o = index * 4;
    this.baseCurve[o] = curve.arc;
    this.baseCurve[o + 1] = curve.sWave;
    this.baseCurve[o + 2] = d0 / L;
    this.baseCurve[o + 3] = d1 / L;
    this.baseActive[index] = isActive ? 1 : 0;
  }

  /** Flat winding overlay strip sub-segment [d0, d1] along a->b (yaw-only, stays flat). */
  writeStripSegment(mesh, index, a, b, d0, d1, curve, L) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ux = dx / L;
    const uz = dz / L;
    this.quaternion.setFromAxisAngle(UP, Math.atan2(ux, uz));
    this.dummy.position.set(a.x + ux * (d0 + d1) / 2, FURNITURE_Y, a.z + uz * (d0 + d1) / 2);
    this.dummy.quaternion.copy(this.quaternion);
    this.dummy.scale.set(1, 1, d1 - d0);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
    const o = index * 4;
    this.activeCurve[o] = curve.arc;
    this.activeCurve[o + 1] = curve.sWave;
    this.activeCurve[o + 2] = d0 / L;
    this.activeCurve[o + 3] = d1 / L;
  }

  sync(links, streams, positions, elapsed = 0, reducedMotion = false) {
    const timeVal = reducedMotion ? 0 : elapsed;
    if (this.baseMaterial) this.baseMaterial.uniforms.uTime.value = timeVal;
    if (this.activeMaterial) this.activeMaterial.uniforms.uTime.value = timeVal;
    const arrowPulse = reducedMotion ? 1 : 1 + Math.sin(elapsed * 5.2) * 0.08;
    this.updateForts(positions);

    // Map undirected link keys to their active stream owner so connected brick roads light up.
    // Skip airborne Balloon Treehouse streams: they render as sky-arcs in BoardScene.
    const linkOwners = new Map();
    for (let i = 0; i < streams.length; i++) {
      const s = streams[i];
      if (s.kind === 'air') continue;
      const aStr = String(s.from);
      const bStr = String(s.to);
      const key = aStr < bStr ? `${aStr}|${bStr}` : `${bStr}|${aStr}`;
      if (!linkOwners.has(key)) linkOwners.set(key, s.owner);
    }

    // Roads: endpoint tuck unchanged; split around third forts; gently curved.
    let roadCount = 0;
    for (let i = 0; i < links.length && roadCount < this.maxLinks; i++) {
      const link = links[i];
      const a = positions.get(link.a);
      const b = positions.get(link.b);
      if (!a || !b) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 1e-6) continue;
      const skipA = this.fortIndex.has(link.a) ? this.fortIndex.get(link.a) : -1;
      const skipB = this.fortIndex.has(link.b) ? this.fortIndex.get(link.b) : -1;
      const curve = lookupRoadCurve(this.roadCurves, link.a, link.b)
        || linkCurveParams(link.a, link.b, a.x, a.z, b.x, b.z, this.fortX, this.fortZ, this.fortCount, skipA, skipB);
      const aStr = String(link.a);
      const bStr = String(link.b);
      const key = aStr < bStr ? `${aStr}|${bStr}` : `${bStr}|${aStr}`;
      const activeOwner = linkOwners.get(key) || null;
      const roadColor = activeOwner ? ownerInfo(activeOwner).color : IDLE_ROAD_COLOR;

      const segs = this.linkSegments(a, b, link.a, link.b, ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE);
      for (let s = 0; s < segs && roadCount < this.maxLinks; s++) {
        this.writeRoadSegment(roadCount, a, b, this.segOut[s * 2], this.segOut[s * 2 + 1], curve, L, Boolean(activeOwner));
        this.base.setColorAt(roadCount, this.color.set(roadColor));
        roadCount++;
      }
    }
    this.base.count = roadCount;

    // Active stream overlays (flat winding strips) + direction arrows (flat chevrons).
    let activeCount = 0;
    let arrowCount = 0;
    const capacity = this.maxLinks * 2;
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i];
      if (stream.kind === 'air') continue;
      const a = positions.get(stream.from);
      const b = positions.get(stream.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const L = Math.hypot(dx, dz);
      if (L < 1e-6) continue;
      const info = ownerInfo(stream.owner);
      const skipA = this.fortIndex.has(stream.from) ? this.fortIndex.get(stream.from) : -1;
      const skipB = this.fortIndex.has(stream.to) ? this.fortIndex.get(stream.to) : -1;
      const curve = lookupRoadCurve(this.roadCurves, stream.from, stream.to)
        || linkCurveParams(stream.from, stream.to, a.x, a.z, b.x, b.z, this.fortX, this.fortZ, this.fortCount, skipA, skipB);

      const segs = this.linkSegments(a, b, stream.from, stream.to, OVERLAY_ENDPOINT_INSET, OVERLAY_THIRD_ZONE);
      for (let s = 0; s < segs && activeCount < capacity; s++) {
        this.writeStripSegment(this.active, activeCount, a, b, this.segOut[s * 2], this.segOut[s * 2 + 1], curve, L);
        this.active.setColorAt(activeCount, this.color.set(info.color));
        activeCount++;
      }

      // Arrow chevron past the overlay end near the target fort, following the curve & tangent.
      const ux = dx / L;
      const uz = dz / L;
      const linkScale = Math.max(0, Math.min(1, (L - ARROW_MIN_LINK) / ARROW_SCALE_SPAN));
      const dist = ARROW_BASE_DIST + 0.14 * linkScale;
      const along = L - dist;
      const t = Math.max(0, Math.min(1, along / L));
      const off = evalLinkCurve(curve.arc, curve.sWave, t);
      const dOff = evalLinkCurveDerivative(curve.arc, curve.sWave, t) / L;
      const px = a.x + ux * along + uz * off;
      const pz = a.z + uz * along - ux * off;
      // Scale down near ANY fort (target included: dist >= ARROW_BASE_DIST
      // already clears it, so the factor stays 1 there).
      let factor = 1;
      for (let f = 0; f < this.fortCount; f++) {
        const ddx = px - this.fortX[f];
        const ddz = pz - this.fortZ[f];
        const d = Math.sqrt(ddx * ddx + ddz * ddz);
        const f2 = smoothstep(ARROW_ZONE_INNER, ARROW_ZONE_OUTER, d);
        if (f2 < factor) factor = f2;
      }
      const scale = linkScale * factor * arrowPulse;
      if (scale <= 0.01 || arrowCount >= capacity) continue;
      this.quaternion.setFromAxisAngle(UP, Math.atan2(ux + uz * dOff, uz - ux * dOff));
      this.dummy.position.set(px, FURNITURE_Y, pz);
      this.dummy.quaternion.copy(this.quaternion);
      this.dummy.scale.set(scale, 1, scale);
      this.dummy.updateMatrix();
      this.arrows.setMatrixAt(arrowCount, this.dummy.matrix);
      this.arrows.setColorAt(arrowCount, this.color.set(info.light));
      arrowCount++;
    }
    this.active.count = activeCount;
    this.arrows.count = arrowCount;

    this.baseCurveAttr.needsUpdate = true;
    this.baseActiveAttr.needsUpdate = true;
    this.activeCurveAttr.needsUpdate = true;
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
