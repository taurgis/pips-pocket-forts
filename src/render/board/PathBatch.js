import * as THREE from 'three';
import { ownerInfo } from '../palette.js';
import {
  ARROW_BASE_DIST,
  ARROW_ZONE_INNER,
  ARROW_ZONE_OUTER,
  smoothstep,
} from '../animals/cadet-spatial.js';
import { buildRoadNetwork } from './road-curves.js';
import { sampleRoad, roadKey } from './road-geometry.js';
import { ROAD_TOP, buildRoadMeshData } from './road-mesh.js';

const UP = new THREE.Vector3(0, 1, 0);
const ARROW_LIFT = 0.004; // arrow centre above the road top (squashed flat; top stays <= FURNITURE_TOP_Y)
const ARROW_MIN_LINK = 2.2; // below this link length the arrow scales to zero
const ARROW_SCALE_SPAN = 0.3; // link-length range over which the arrow reaches full size
const IDLE_ROAD_COLOR = '#b4b1a6'; // warm storybook cobblestone grey when unconnected/idle

const ROAD_VERTEX_SHADER = /* glsl */`
  attribute vec3 aRoad;
  attribute float aStyle;
  attribute vec4 aDyn;
  varying vec3 vRoad;
  varying vec3 vNormalO;
  varying float vStyle;
  varying vec4 vDyn;
  varying float vHeight;
  uniform float uTime;
  uniform float uWobble;
  varying float vWobble;
  void main() {
    vRoad = aRoad;
    vNormalO = normal;
    vStyle = aStyle;
    vDyn = aDyn;
    vHeight = position.y;
    vec3 p = position;
    vWobble = 0.0;
    #ifndef LOW_TIER
    // Travelling ripple over a tunnel hill whose road carries animals (medium/high only).
    if (uWobble > 0.0 && aStyle > 7.5 && aStyle < 8.5 && aDyn.a > 0.5 && normal.y > 0.45) {
      float w = max(0.0, sin(aRoad.y * 4.2 - uTime * 2.4));
      vWobble = w * w;
      p.y += uWobble * 0.05 * vWobble * (0.5 + 0.5 * sin(aRoad.x * 7.0 + uTime));
    }
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const ROAD_FRAGMENT_SHADER = /* glsl */`
  uniform float uTime;
  uniform vec3 uMound;
  uniform vec3 uRock;
  uniform vec3 uLeaf;
  uniform vec3 uDust;
  uniform float uSnow;
  varying float vWobble;
  varying vec3 vRoad;
  varying vec3 vNormalO;
  varying float vStyle;
  varying vec4 vDyn;
  varying float vHeight;
  #ifdef LOW_TIER
  void main() {
    float isTop = step(0.5, vNormalO.y);
    float act = vDyn.a;
    vec3 owner = vDyn.rgb;
    vec3 col;
    if (vStyle < 7.5) {
      float shade = mix(0.72, 1.0, isTop);
      if (vStyle < 0.5) {
        col = owner * shade;
      } else if (vStyle < 2.5) {
        vec3 wood = vStyle < 1.5 ? vec3(0.74, 0.50, 0.28) : vec3(0.83, 0.66, 0.42);
        col = mix(wood, owner, act * 0.5) * shade;
      } else if (vStyle < 3.5) {
        vec3 stone = mix(vec3(0.62, 0.62, 0.60), mix(owner, vec3(1.0), 0.25), act * 0.7);
        col = stone * shade;
      } else if (vStyle < 4.5) {
        col = vec3(0.46, 0.46, 0.48) * shade;
      } else if (vStyle < 5.5) {
        col = vec3(0.07, 0.09, 0.13);
      } else if (vStyle < 6.5) {
        col = vec3(1.0, 0.84, 0.38);
      } else {
        col = vec3(0.47, 0.30, 0.17) * shade;
      }
    } else {
      float lit = clamp(0.55 + 0.5 * vNormalO.y, 0.55, 1.08);
      if (vStyle > 13.5) {
        col = vec3(0.56, 0.39, 0.25) * lit;
      } else if (vStyle > 12.5) {
        col = vec3(0.74, 0.72, 0.66) * lit;
      } else if (vStyle > 11.5) {
        col = vec3(0.02, 0.025, 0.04);
      } else if (vStyle > 10.5) {
        col = vec3(0.34, 0.22, 0.13) * lit;
      } else if (vStyle > 9.5) {
        col = uLeaf * lit;
      } else if (vStyle > 8.5) {
        col = uRock * lit;
      } else {
        col = mix(uMound, vec3(0.95, 0.97, 1.0), uSnow * step(0.65, vNormalO.y) * 0.75) * lit;
      }
    }
    gl_FragColor = vec4(col, 1.0);
  }
  #else
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  void main() {
    float across = vRoad.x / 0.56 + 0.5;
    float s = vRoad.y;
    float isTop = step(0.5, vNormalO.y);
    float act = vDyn.a;
    vec3 owner = vDyn.rgb;
    vec3 col;
    if (vStyle < 0.5) {
      // Storybook cobblestone: running-bond bricks with light curbs.
      float rowPos = s * 3.2;
      float row = floor(rowPos);
      float fy = fract(rowPos);
      float colPos = across * 3.0 + mod(row, 2.0) * 0.5;
      float bc = floor(colPos);
      float fx = fract(colPos);
      float mortarX = smoothstep(0.0, 0.08, fx) * smoothstep(1.0, 0.92, fx);
      float mortarY = smoothstep(0.0, 0.09, fy) * smoothstep(1.0, 0.91, fy);
      float brickMask = mortarX * mortarY;
      float brickTone = 0.90 + 0.19 * hash21(vec2(bc, row));
      float curb = smoothstep(0.215, 0.245, abs(vRoad.x));
      vec3 mortarColor = mix(vec3(0.36, 0.34, 0.30), owner * 0.42, act);
      vec3 curbColor = mix(vec3(0.84, 0.82, 0.76), mix(owner, vec3(1.0), 0.55), act);
      vec3 brickColor = owner * brickTone;
      float glowWave = 0.5 + 0.5 * sin(vRoad.z * 18.0 - uTime * 5.0);
      brickColor = mix(brickColor, mix(brickColor, vec3(1.0), 0.26), act * glowWave * 0.42);
      vec3 topCol = mix(mortarColor, brickColor, brickMask);
      topCol = mix(topCol, curbColor, curb);
      float outerEdge = smoothstep(0.252, 0.278, abs(vRoad.x));
      topCol = mix(topCol, vec3(0.24, 0.25, 0.28), outerEdge * 0.72);
      vec3 sideCol = mix(owner * 0.62, curbColor * 0.78, 0.35);
      col = mix(sideCol, topCol, isTop);
    } else if (vStyle < 2.5) {
      // Wooden deck (bridge) / sunlit boardwalk: planks across the road.
      float boardPos = s * (vStyle < 1.5 ? 5.0 : 4.0);
      float board = floor(boardPos);
      float fb = fract(boardPos);
      float gap = smoothstep(0.0, 0.07, fb) * smoothstep(1.0, 0.93, fb);
      float grain = 0.5 + 0.5 * sin(across * 26.0 + hash21(vec2(board, 3.0)) * 6.28);
      vec3 wood = vStyle < 1.5 ? vec3(0.74, 0.50, 0.28) : vec3(0.83, 0.66, 0.42);
      wood *= 0.9 + 0.2 * hash21(vec2(board, 1.0)) + 0.05 * grain;
      vec3 gapCol = vec3(0.24, 0.16, 0.10);
      vec3 top = mix(gapCol, wood, gap);
      top = mix(top, mix(top, owner, 0.5), act);
      col = mix(top * 0.7, top, isTop);
    } else if (vStyle < 3.5) {
      // Stepping stones: round flat stones with gaps (cut out of the ribbon).
      float cell = s * 1.85;
      float cid = floor(cell);
      float jitter = (hash21(vec2(cid, 7.0)) - 0.5) * 0.28;
      vec2 q = vec2((across - 0.5 - jitter) / 0.5, (fract(cell) - 0.5) / 0.37);
      float d = length(q);
      if (isTop < 0.5 || d > 1.0) discard;
      vec3 stone = vec3(0.62, 0.62, 0.60) * (0.88 + 0.2 * hash21(vec2(cid, 2.0)));
      stone = mix(stone, mix(owner, vec3(1.0), 0.25), act * 0.7);
      col = mix(stone, stone * 0.62, smoothstep(0.72, 1.0, d));
    } else if (vStyle < 5.5) {
      if (vStyle < 4.5) {
        // Stone blocks (bridge embankment / tunnel portal).
        float bs = vRoad.y * 2.6 + vHeight * 0.0;
        float rowB = floor(vHeight * 5.5);
        float fxB = fract(bs + mod(rowB, 2.0) * 0.5);
        float fyB = fract(vHeight * 5.5);
        float mortar = smoothstep(0.0, 0.06, fxB) * smoothstep(1.0, 0.94, fxB) * smoothstep(0.0, 0.08, fyB) * smoothstep(1.0, 0.92, fyB);
        vec3 stone = vec3(0.50, 0.50, 0.52) * (0.9 + 0.16 * hash21(vec2(floor(bs), rowB)));
        col = mix(vec3(0.27, 0.28, 0.31), stone, mortar);
        col = mix(col * 0.78, col, isTop);
      } else {
        col = vec3(0.07, 0.09, 0.13);
      }
    } else if (vStyle < 6.5) {
      col = vec3(1.0, 0.84, 0.38);
    } else if (vStyle > 7.5) {
      // Tunnel hill family: grassy hill (8), rock (9), foliage (10), trunk (11), dark mouth (12), keystone (13).
      float tone = vRoad.z;
      float lit = clamp(0.5 + 0.6 * vNormalO.y + 0.2 * vNormalO.x - 0.12 * vNormalO.z, 0.42, 1.25);
      float band = lit < 0.8 ? 0.62 : lit < 1.05 ? 0.86 : 1.1;
      if (vStyle > 13.5) {
        // Burrow earth and molehills: warm dug soil with crumbly tone.
        vec3 dirt = mix(vec3(0.50, 0.34, 0.21), vec3(0.62, 0.45, 0.29), tone) * (0.92 + 0.16 * hash21(floor(vRoad.xy * 11.0)));
        col = dirt * (0.72 + 0.38 * band);
        col = mix(col, vec3(0.95, 0.97, 1.0) * band, uSnow * smoothstep(0.7, 0.95, vNormalO.y) * 0.6);
      } else if (vStyle > 12.5) {
        col = vec3(0.74, 0.72, 0.66) * (0.94 + 0.1 * hash21(floor(vRoad.xy * 9.0))) * (0.8 + 0.3 * band);
      } else if (vStyle > 11.5) {
        // Near-black mouth: a hint of blue at the lip, pure black deep inside.
        float depth = clamp(vRoad.z, 0.0, 1.0);
        col = mix(vec3(0.03, 0.034, 0.055), vec3(0.0), smoothstep(0.0, 0.45, depth));
      } else if (vStyle > 10.5) {
        col = vec3(0.34, 0.22, 0.13) * band * (0.9 + 0.2 * hash21(floor(vRoad.xy * 5.0)));
      } else if (vStyle > 9.5) {
        col = uLeaf * (0.82 + 0.4 * tone) * band;
        col = mix(col, uLeaf * 1.5 + vec3(0.05), smoothstep(0.75, 1.0, vNormalO.y) * 0.45);
        col = mix(col, vec3(0.94, 0.97, 1.0) * band, uSnow * smoothstep(0.65, 0.95, vNormalO.y) * 0.7);
        col *= 0.62 + 0.38 * smoothstep(0.0, 0.5, vHeight - 0.1);
      } else if (vStyle > 8.5) {
        // Boulders and the rocky facade around the mouth.
        vec3 rock = uRock * (0.8 + 0.4 * tone) * (0.9 + 0.2 * hash21(floor(vRoad.xy * 6.0)));
        col = rock * band;
        col = mix(col, vec3(0.95, 0.97, 1.0) * band, uSnow * smoothstep(0.7, 0.95, vNormalO.y) * 0.8);
        col *= 0.55 + 0.45 * smoothstep(0.05, 0.6, vHeight - 0.05);
      } else {
        // Grassy hill: tone patches, steep faces turn to rock, base is shaded so it sits in the ground.
        vec3 hill = uMound * (0.88 + 0.26 * tone) * (0.97 + 0.06 * hash21(floor(vec2(vRoad.x, vRoad.y) * 4.0)));
        col = hill * band;
        col = mix(col, hill * 1.38, smoothstep(0.86, 1.0, vNormalO.y) * 0.34);
        float steep = 1.0 - smoothstep(0.18, 0.5, vNormalO.y);
        col = mix(col, uRock * (0.85 + 0.3 * tone) * band, steep * 0.6);
        col = mix(col, vec3(0.95, 0.97, 1.0) * band, uSnow * smoothstep(0.55, 0.85, vNormalO.y + (vHeight - 1.0) * 0.4) * 0.9);
        col *= 0.5 + 0.5 * smoothstep(0.05, 0.62, vHeight - 0.07);
        col = mix(col, uDust * (0.9 + 0.2 * band), vWobble * 0.28);
      }
    } else {
      // Bridge rails: darker wood.
      col = vec3(0.47, 0.30, 0.17) * (0.9 + 0.2 * hash21(vec2(floor(s * 6.0), 5.0)));
      col = mix(col * 0.8, col, isTop);
    }
    gl_FragColor = vec4(col, 1.0);
  }
  #endif
`;

/**
 * Storybook roads, glowing flowing stream overlays and direction arrows:
 * three draw calls, independent of the number of links.
 *
 * Roads are ONE merged, indexed ribbon mesh built once per level from the
 * shared RoadCurves (road-curves.js): the ribbon is offset along the true curve
 * normal (constant width on bends) and carries the height profile, so bridges
 * arch over crossing roads and tunnels dip under them with the road itself.
 * Bridge rails/embankments and tunnel portals live in the same buffers.
 * Active supply streams tint the bricks in the owner's colour and flow as
 * animated chevrons on a second merged ribbon (one strip per road direction).
 *
 * sync() is allocation-free in steady state: it only rewrites the small
 * per-vertex tint attributes of roads whose owner changed, and the arrow
 * instances.
 *
 * Clipping invariants (see cadet-spatial.js & tests/cadet-clipping.test.js):
 *   - Roads and overlays are cut around third forts (ROAD_THIRD_ZONE / OVERLAY_THIRD_ZONE).
 *   - Road top = ROAD_TOP (+ per-road bias <= 0.006) + the road's height profile.
 *   - Overlay strip / arrow tops stay <= FURNITURE_TOP_Y above the (raised) road.
 */
export class PathBatch {
  constructor(parent, maxLinks = 32, pathColor = '#fff0c7') {
    this.group = new THREE.Group();
    this.group.name = 'Merged roads and supply lines';
    parent.add(this.group);
    this.maxLinks = maxLinks;
    this.pathColor = pathColor;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.quaternion = new THREE.Quaternion();
    this.sample = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
    this.fortX = new Float32Array(32);
    this.fortZ = new Float32Array(32);
    this.fortId = new Array(32);
    this.fortIndex = new Map();
    this.fortCount = 0;
    this.roadCurves = null;
    this.context = {};
    this.recs = [];
    this.recByKey = new Map();
    this.dirty = true;
    this.ownNetwork = false;
    this.signature = '';

    // 1. Merged road ribbon (full procedural variant + LOW_TIER variant sharing uniforms).
    const roadUniforms = {
      uTime: { value: 0 },
      uMound: { value: new THREE.Vector3(0.05, 0.2, 0.07) },
      uRock: { value: new THREE.Vector3(0.28, 0.27, 0.25) },
      uLeaf: { value: new THREE.Vector3(0.03, 0.2, 0.06) },
      uDust: { value: new THREE.Vector3(0.7, 0.66, 0.5) },
      uSnow: { value: 0 },
      uWobble: { value: 0 },
    };
    this.baseMaterial = new THREE.ShaderMaterial({
      uniforms: roadUniforms,
      vertexShader: ROAD_VERTEX_SHADER,
      fragmentShader: ROAD_FRAGMENT_SHADER,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.lowBaseMaterial = new THREE.ShaderMaterial({
      uniforms: roadUniforms,
      defines: { LOW_TIER: 1 },
      vertexShader: ROAD_VERTEX_SHADER,
      fragmentShader: ROAD_FRAGMENT_SHADER,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.base = new THREE.Mesh(new THREE.BufferGeometry(), this.baseMaterial);
    this.base.name = 'Roads';
    this.base.frustumCulled = false;
    this.group.add(this.base);

    // 2. Merged overlay ribbon (flowing chevrons), one strip per road direction.
    this.activeMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec2 aStrip;
        attribute vec4 aDyn;
        varying vec2 vStrip;
        varying vec4 vDyn;
        void main() {
          vStrip = aStrip;
          vDyn = aDyn;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          // Inactive strips collapse outside the clip volume (no fragments).
          gl_Position = aDyn.a > 0.5 ? p : vec4(2.0, 2.0, 2.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec2 vStrip;
        varying vec4 vDyn;
        void main() {
          float across = abs(vStrip.x);
          float flow = fract(vStrip.y * 1.6 + across * 0.42 - uTime * 2.2);
          float chevron = smoothstep(0.16, 0.34, flow) * (1.0 - smoothstep(0.54, 0.78, flow));
          float edgeFade = 1.0 - smoothstep(0.75, 1.0, across);
          vec3 col = mix(vDyn.rgb * 0.94, mix(vDyn.rgb, vec3(1.0), 0.78), chevron);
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
    this.active = new THREE.Mesh(new THREE.BufferGeometry(), this.activeMaterial);
    this.active.name = 'Supply streams';
    this.active.frustumCulled = false;
    this.group.add(this.active);

    // 3. Flat direction chevron pointing +Z (instanced, one per active stream).
    const chevron = new THREE.ConeGeometry(0.16, 0.36, 8).rotateX(Math.PI / 2).scale(1, 0.06, 1);
    this.arrows = new THREE.InstancedMesh(
      chevron,
      new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      maxLinks * 2,
    );
    this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arrows.frustumCulled = false;
    this.arrows.count = 0;
    for (let i = 0; i < maxLinks * 2; i++) this.arrows.setColorAt(i, this.color.set('#ffffff'));
    this.group.add(this.arrows);
  }

  /**
   * Install the shared road network. `context` = { positions, biomeId, seed }
   * (positions are needed to cut roads around third forts).
   */
  setRoadCurves(roadCurves, context = {}) {
    this.roadCurves = roadCurves || null;
    this.context = context;
    this.ownNetwork = false;
    this.dirty = true;
    if (context.positions) this.rebuild(context.positions);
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

  /** Build the merged geometry from the installed network (called on level/layout changes). */
  rebuild(positions) {
    this.updateForts(positions);
    const u = this.baseMaterial.uniforms;
    const hill = this.context.hill;
    if (this.context.moundColor) {
      this.color.set(this.context.moundColor).multiplyScalar(0.94);
      u.uMound.value.set(this.color.r, this.color.g, this.color.b);
    }
    if (hill) {
      this.color.set(hill.rock);
      u.uRock.value.set(this.color.r, this.color.g, this.color.b);
      this.color.set(hill.leaf);
      u.uLeaf.value.set(this.color.r, this.color.g, this.color.b);
      this.color.set(hill.dust);
      u.uDust.value.set(this.color.r, this.color.g, this.color.b);
      u.uSnow.value = hill.snow;
    }
    if (this.context.tier) this.setQuality(this.context.tier);
    else this.wobbleOn = false;
    const forts = [];
    for (const [id, p] of positions) forts.push({ id: String(id), x: p.x, z: p.z });
    const data = buildRoadMeshData(this.roadCurves || new Map(), forts, {
      biomeId: this.context.biomeId, seed: this.context.seed || 0, tier: this.context.tier,
    });
    this.applyGeometry(this.base, data.road, [['position', 3], ['normal', 3], ['aRoad', 3], ['aStyle', 1], ['aDyn', 4]]);
    this.applyGeometry(this.active, data.strips, [['position', 3], ['aStrip', 2], ['aDyn', 4]]);
    this.recs = data.recs;
    this.recByKey.clear();
    for (const rec of this.recs) {
      rec.owner = null;
      rec.fwdOwner = null;
      rec.revOwner = null;
      rec.nextOwner = null;
      rec.nextFwd = null;
      rec.nextRev = null;
      this.recByKey.set(rec.key, rec);
    }
    this.dirty = false;
    this.paintedRoads = this.recs.length;
  }

  applyGeometry(mesh, data, attributes) {
    const old = mesh.geometry;
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of attributes) {
      const attribute = new THREE.BufferAttribute(data[name], size);
      if (name === 'aDyn') attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
    geometry.computeBoundingSphere();
    mesh.geometry = geometry;
    old.dispose();
  }

  /** Networks built here (tests / no BoardScene): rebuild when links or positions change. */
  ensureNetwork(links, positions) {
    if (this.roadCurves && !this.ownNetwork) {
      if (this.dirty) this.rebuild(positions);
      return;
    }
    let sig = `${links.length}:`;
    for (const [id, p] of positions) sig += `${id}@${p.x.toFixed(3)},${p.z.toFixed(3)};`;
    for (let i = 0; i < links.length; i++) sig += `${links[i].a}-${links[i].b},`;
    if (this.ownNetwork && sig === this.signature && !this.dirty) return;
    this.signature = sig;
    this.ownNetwork = true;
    this.roadCurves = buildRoadNetwork(links, positions, { worldWidth: 16.5, worldDepth: 13.0, seed: this.context.seed || 0 });
    this.rebuild(positions);
  }

  paintRoad(rec, owner) {
    const attr = this.base.geometry.getAttribute('aDyn');
    const array = attr.array;
    if (owner) this.color.set(ownerInfo(owner).color); else this.color.set(IDLE_ROAD_COLOR);
    const a = owner ? 1 : 0;
    for (let v = rec.vStart; v < rec.vStart + rec.vCount; v++) {
      array[v * 4] = this.color.r;
      array[v * 4 + 1] = this.color.g;
      array[v * 4 + 2] = this.color.b;
      array[v * 4 + 3] = a;
    }
    attr.needsUpdate = true;
  }

  paintStrip(strip, owner) {
    const attr = this.active.geometry.getAttribute('aDyn');
    const array = attr.array;
    if (owner) this.color.set(ownerInfo(owner).color);
    const on = owner ? 1 : 0;
    for (let v = strip.start; v < strip.start + strip.count; v++) {
      array[v * 4] = this.color.r;
      array[v * 4 + 1] = this.color.g;
      array[v * 4 + 2] = this.color.b;
      array[v * 4 + 3] = on;
    }
    attr.needsUpdate = true;
  }

  sync(links, streams, positions, elapsed = 0, reducedMotion = false) {
    const timeVal = reducedMotion ? 0 : elapsed;
    this.baseMaterial.uniforms.uTime.value = timeVal;
    this.baseMaterial.uniforms.uWobble.value = this.wobbleOn && !reducedMotion ? 1 : 0;
    this.activeMaterial.uniforms.uTime.value = timeVal;
    const arrowPulse = reducedMotion ? 1 : 1 + Math.sin(elapsed * 5.2) * 0.08;
    this.ensureNetwork(links, positions);
    this.updateForts(positions);

    for (let i = 0; i < this.recs.length; i++) {
      const rec = this.recs[i];
      rec.nextOwner = null;
      rec.nextFwd = null;
      rec.nextRev = null;
    }

    // Active roads light up in the owner's colour; airborne balloon streams render as sky arcs elsewhere.
    let arrowCount = 0;
    const capacity = this.maxLinks * 2;
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i];
      if (stream.kind === 'air') continue;
      const rec = this.recByKey.get(roadKey(stream.from, stream.to));
      if (!rec) continue;
      const forward = String(stream.from) === rec.lo;
      if (!rec.nextOwner) rec.nextOwner = stream.owner;
      if (forward) { if (!rec.nextFwd) rec.nextFwd = stream.owner; } else if (!rec.nextRev) rec.nextRev = stream.owner;
      if (arrowCount < capacity && this.writeArrow(arrowCount, stream, rec, !forward, positions, arrowPulse)) arrowCount++;
    }
    this.arrows.count = arrowCount;

    for (let i = 0; i < this.recs.length; i++) {
      const rec = this.recs[i];
      if (rec.nextOwner !== rec.owner) { rec.owner = rec.nextOwner; this.paintRoad(rec, rec.owner); }
      if (rec.nextFwd !== rec.fwdOwner) { rec.fwdOwner = rec.nextFwd; this.paintStrip(rec.fwd, rec.fwdOwner); }
      if (rec.nextRev !== rec.revOwner) { rec.revOwner = rec.nextRev; this.paintStrip(rec.rev, rec.revOwner); }
    }
    this.arrows.instanceMatrix.needsUpdate = true;
    if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }

  /** Direction chevron near the target end of a stream, on the road surface. Returns true when drawn. */
  writeArrow(index, stream, rec, reversed, positions, arrowPulse) {
    const a = positions.get(stream.from);
    const b = positions.get(stream.to);
    if (!a || !b) return false;
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) return false;
    const road = rec.road;
    const linkScale = Math.max(0, Math.min(1, (L - ARROW_MIN_LINK) / ARROW_SCALE_SPAN));
    const dist = ARROW_BASE_DIST + 0.14 * linkScale;
    const sample = this.sample;
    sampleRoad(road, road.length - dist, reversed, sample);
    // Scale down near ANY fort (target included: dist >= ARROW_BASE_DIST already clears it).
    let factor = 1;
    for (let f = 0; f < this.fortCount; f++) {
      const ddx = sample.x - this.fortX[f];
      const ddz = sample.z - this.fortZ[f];
      const f2 = smoothstep(ARROW_ZONE_INNER, ARROW_ZONE_OUTER, Math.sqrt(ddx * ddx + ddz * ddz));
      if (f2 < factor) factor = f2;
    }
    const scale = linkScale * factor * arrowPulse;
    if (scale <= 0.01) return false;
    this.quaternion.setFromAxisAngle(UP, Math.atan2(sample.tx, sample.tz));
    this.dummy.position.set(sample.x, ROAD_TOP + rec.bias + sample.y + ARROW_LIFT, sample.z);
    this.dummy.quaternion.copy(this.quaternion);
    this.dummy.scale.set(scale, 1, scale);
    this.dummy.updateMatrix();
    this.arrows.setMatrixAt(index, this.dummy.matrix);
    this.arrows.setColorAt(index, this.color.set(ownerInfo(stream.owner).light));
    return true;
  }

  setQuality(preset) {
    const tier = typeof preset === 'string' ? preset : preset?.tier;
    const low = tier === 'low';
    this.wobbleOn = tier === 'medium' || tier === 'high';
    const nextMaterial = low ? this.lowBaseMaterial : this.baseMaterial;
    if (this.base.material !== nextMaterial) this.base.material = nextMaterial;
  }

  dispose() {
    const geometries = new Set();
    const materials = new Set([this.baseMaterial, this.lowBaseMaterial]);
    this.group.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.group.removeFromParent();
  }
}
