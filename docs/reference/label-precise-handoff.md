# Precise component-hull anchors — FortBatch handoff

## Status en scope

- **Niet door deze child in `FortBatch.js` toegepast.** Het bestand is door de eigenaar wijzigbaar; deze child heeft het niet bewerkt.
- De bestaande `LabelBatch.js` accepteert de onderstaande kandidaten al via `entry.anchorCandidates`. Er is geen BoardScene- of LabelBatch-wijziging nodig.
- De proof-referentie staat in `tools/label-proof.js`: `hullPointsForGeometry()`, `proofConvexHull2D()`, `componentHullCandidates()` en `setPreciseAnchorProvider()`.
- Dit is een **anchor-verbetering, geen versoepeling van obstakels**. Behoud de bestaande habitat+flag+pole union-AABB, alle strict conflictmetrics, labelplacement, owner kit, hit testing, clearance metadata en disposal.

## Gemeten aanleiding

Op de immutable build `b85f6f6bb6b8530decb45a073f6eff2fbb264d3d84759dbd3f250978989b1f44` ligt een union-rand niet noodzakelijk op zichtbare geometrie:

| Case | Union-dot versus echte component-hull | Precieze dot versus eigen component-hull |
|---|---:|---:|
| L120 `e3` | 31,0876 px; buiten combined hull (29,2794 px) | 0 px (≤ 1,14×10⁻¹³); binnen combined silhouette |
| L120 `n2` | 9,1608 px; buiten combined hull | 0 px; binnen combined silhouette |
| L12 `r4` | 17,1011 px; buiten combined hull | 0 px op pole-hull-edge; verplaatsing 16,0016 → **1,7590 px** |

Alle zeven gemeten standaard-union-dots in L7/L12/L120 lagen buiten de combined hull (9,1608–48,3122 px van een component-rand). Alle zeven precieze dots lagen op hun eigen component-hull (0 tot 1,14×10⁻¹³ px) en binnen de combined silhouette. Onafhankelijke berekening gebruikte alle oorspronkelijke geometry-vertices, niet de provider-cache. Zie `label-precise-mesh-validation.json`.

De gerichte precieze matrix over L7/L12/L30/L100/L120, beide viewports en default/zoom-orbit/zoom-out/pan is **40/40 groen**: nul strict labelfouten, leader→label, cross-fort, terminale en leader→leader-conflicten; minimaal 16 px; één label-call; max 54 totale calls; 20/20 dot-pixels. Achttien keuzes zijn `mesh-hull:*`, twee zijn `safe-bounds`; geen union-fallback werd geselecteerd. Zie `label-leader-precise-targeted.json`.

## Exacte integratie

### 1. Import en lazy cache

Voeg toe aan `FortBatch.js`:

```js
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
```

Initialiseer in de constructor (of lazy in de eerste methode):

```js
this._anchorHullCache = new WeakMap();
this._anchorMatrix = new THREE.Matrix4();
```

### 2. Methodes in `FortBatch`

Plaats deze methodes in de class. Ze gebruiken alleen CPU-geometrie en bestaande instance-matrices; er wordt geen GPU-geometry of material aangemaakt.

```js
_anchorHullPoints(geometry) {
  if (this._anchorHullCache.has(geometry)) return this._anchorHullCache.get(geometry);
  const attribute = geometry.attributes.position;
  const input = [];
  const seen = new Set();
  for (let i = 0; i < attribute.count; i += 1) {
    const point = new THREE.Vector3().fromBufferAttribute(attribute, i);
    const key = point.toArray().map((value) => value.toFixed(6)).join('|');
    if (!seen.has(key)) { seen.add(key); input.push(point); }
  }
  let faces = [];
  try { faces = new ConvexHull().setFromPoints(input).faces; } catch { faces = []; }
  const points = [];
  if (!faces.length) {
    // Coplanar flags/degenerate geometry: retain real vertices.
    points.push(...input.map((point) => point.clone()));
  } else {
    const hullSeen = new Set();
    for (const face of faces) {
      let edge = face.edge;
      do {
        const point = edge.head().point;
        const key = point.toArray().map((value) => value.toFixed(6)).join('|');
        if (!hullSeen.has(key)) { hullSeen.add(key); points.push(point.clone()); }
        edge = edge.next;
      } while (edge !== face.edge);
    }
  }
  this._anchorHullCache.set(geometry, points);
  return points;
}

_anchorHull2D(points) {
  const sorted = [...new Map(points.map((point, index) => [
    `${point.x.toFixed(6)}|${point.y.toFixed(6)}`, { ...point, index },
  ])).values()].sort((a, b) => a.x - b.x || a.y - b.y || a.index - b.index);
  if (sorted.length <= 2) return sorted;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

_componentAnchorCandidates(state, stateIndex, habitat) {
  const camera = this.cameraProvider?.();
  const batch = this.labelBatch;
  const supplied = this.viewportProvider?.() || this.viewport;
  const width = Array.isArray(supplied) ? supplied[0] : supplied?.width;
  const height = Array.isArray(supplied) ? supplied[1] : supplied?.height;
  if (!camera || !batch || !(width > 0) || !(height > 0)) return [];
  const components = [
    ['habitat', habitat.structure, state.habitatIndex],
    ['flag', this.flag, stateIndex],
    ['pole', this.pole, stateIndex],
  ];
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix?.();
  batch.mesh.updateWorldMatrix(true, false);
  const candidates = [];
  for (const [name, mesh, instanceIndex] of components) {
    const localHull = this._anchorHullPoints(mesh.geometry);
    mesh.getMatrixAt(instanceIndex, this._anchorMatrix);
    const projected = localHull.map((local, index) => {
      const world = local.clone().applyMatrix4(this._anchorMatrix);
      const screen = world.clone().applyMatrix4(batch.mesh.matrixWorld).project(camera);
      return {
        x: (screen.x * 0.5 + 0.5) * width,
        y: (1 - (screen.y * 0.5 + 0.5)) * height,
        local: world,
        index,
      };
    });
    const hull = this._anchorHull2D(projected);
    const add = (local, source) => candidates.push({
      x: local.x, y: local.y, z: local.z,
      component: name, source, confidence: 0,
    });
    for (const point of hull) add(point.local, `mesh-hull:${name}:vertex`);
    const edgeCount = hull.length > 2 ? hull.length : Math.max(0, hull.length - 1);
    for (let i = 0; i < edgeCount; i += 1) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      // Orthographic projection preserves this local-space midpoint.
      add(a.local.clone().add(b.local).multiplyScalar(0.5), `mesh-hull:${name}:edge`);
    }
  }
  return candidates;
}
```

### 3. Eén veld in de bestaande label-entry

Roep de methode aan **nadat** de habitat/pole/flag-matrices in `sync()` zijn gezet en voeg alleen dit veld toe aan de bestaande `labelEntries.push({ ... })`:

```js
anchorCandidates: this._componentAnchorCandidates(state, i, habitat),
```

De bestaande `obstacle: { min: obstacle.min.toArray(), max: obstacle.max.toArray() }` blijft ongewijzigd. Bij ontbrekende camera/viewport geeft de methode `[]`; dan blijft de huidige union-edge/safe-bounds-fallback werken.

### 4. Disposal en caching

- De WeakMap bevat alleen CPU `Vector3`-punten en geen GPU-resources. Reassign `this._anchorHullCache = new WeakMap()` in `dispose()` als de owner expliciete release wil.
- De proof doet nog geen per-state kandidaatcache. Gemeten over de 40 gerichte frames: max **0,9 ms** voor de laatste sync per frame, max cumulatief gemiddelde **3,3579 ms** inclusief eerste hull-build, en een eenmalige eerste sync van **24 ms**. Max **510** kandidaten over alle forten in een sync; max **1,8 ms** voor één geometry-hull.
- Dit is **geen FPS-meting**. Allocaties/GC, een per-state kandidaatcache en echte mobiele frame timing moeten bij integratie nog worden gemeten. Een cache-key moet minstens camera/projection/viewport en de drie instance-matrices bevatten.

## Acceptatie na integratie door de owner

1. Draai de bestaande label/fort/camera/biome-tests en de volledige standaardmatrix zonder proof-provider.
2. Controleer dat geselecteerde anchors in de echte game `anchorSource: 'mesh-hull:…'` hebben en dat `originalTarget` behouden blijft.
3. Behoud nul strict AABB/leader-conflicten, minimaal 16 CSS px, één label-drawcall, safe-area/offscreen-indicators en owner shape+icon+color.
4. Meet opnieuw alle levels en een fysiek mobiel apparaat; claim geen all-level precieze dekking of mobiele FPS op basis van deze gerichte proof.

## Beperkingen

- Een convex component-hull is conservatief voor concave meshes; het is geen per-pixel mesh-occlusion bewijs.
- Een component-rand kan binnen de combined silhouette liggen en door een ander component worden bedekt. De dot heeft `depthTest=false` en blijft zichtbaar, maar associatie en kindvriendelijkheid behoeven een gebruikerstest.
- De precieze provider is momenteel proof-only. Tot de owner bovenstaande hook integreert, blijft de productieroute de gemeten union/safe-bounds-route gebruiken.
