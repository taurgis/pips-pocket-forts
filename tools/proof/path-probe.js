// SPDX-License-Identifier: MIT
// In-page pixel probe for the path A/B proof (tools/path-ab-proof.mjs injects
// this file via `agent-browser eval --stdin` into a real Chromium running an
// immutable production dist). Measures the REAL rendered framebuffer with
// gl.readPixels immediately after each rendered frame — no screenshots, no DOM
// overlays, no mocks. World->screen projection uses the live orthographic
// camera matrices, so metrics land exactly on road/overlay pixels.
//
// Method notes (validated in smoke runs):
//   - Road samples project at the tube AXIS height (cfg.roadY): an oblique
//     ortho view centers a cylinder's screen footprint on its axis. Bands are
//     widened by the projected vertical radius so the tube's upper face is
//     covered. Overlay samples project at the strip/tube center (cfg.overlayY).
//   - Color classification uses RENDERED reference colors calibrated per arm at
//     frame 0 (median RGB of mid-link band pixels), not albedo values — the
//     scene lights + ACES tonemapping shift rendered colors substantially.
//   - Temporal-std masks EXCLUDE fort hulls (platform cone + body/roof
//     envelope) so capture-pulse animation of the fort itself cannot leak into
//     road/overlay variance. Platform-overlap evidence uses the platform hull
//     separately and counts color-matched pixels inside it.
//   - Moving-mode world-anchored samples that fall inside a fort hull in a
//     given frame are marked occluded and excluded from that frame.
//
// Contract with the runner:
//   window.__PATH_PROBE_CONFIG__ = { ... }   (set before injecting this file)
//   window.__PATH_PROBE__.start()            (hooks engine.render, captures N frames)
//   window.__PATH_PROBE__.done               (true when finished)
//   window.__PATH_PROBE__.result()           (compact aggregates, JSON-safe)
(() => {
  const cfg = window.__PATH_PROBE_CONFIG__;
  const pip = window.__PIP__;
  const board = pip.getBoard();
  const game = pip.getGame();
  const engine = board.engine;
  const renderer = engine.renderer;
  const gl = renderer.getContext();
  const camera = engine.camera;

  const W = gl.drawingBufferWidth;
  const H = gl.drawingBufferHeight;
  const pixels = new Uint8Array(W * H * 4);
  const point = [0, 0];

  // ---- column-major mat4 (three.js .elements layout) ----
  function multiply(a, b) {
    const out = new Float64Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        out[c * 4 + r] = s;
      }
    }
    return out;
  }
  let vp = null;
  function updateCamera() {
    vp = multiply(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements);
  }
  function project(x, y, z) {
    const e = vp;
    const cx = e[0] * x + e[4] * y + e[8] * z + e[12];
    const cy = e[1] * x + e[5] * y + e[9] * z + e[13];
    const cw = e[3] * x + e[7] * y + e[11] * z + e[15] || 1;
    point[0] = (cx / cw * 0.5 + 0.5) * W;
    point[1] = (1 - (cy / cw * 0.5 + 0.5)) * H;
    return point;
  }
  function sampleLum(px, py) {
    const x = Math.round(px);
    const yTop = Math.round(py);
    if (x < 0 || yTop < 0 || x >= W || yTop >= H) return -1;
    const row = H - 1 - yTop; // readPixels origin is bottom-left
    const i = (row * W + x) * 4;
    return 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  }
  function sampleRGB(px, py, out) {
    const x = Math.round(px);
    const yTop = Math.round(py);
    if (x < 0 || yTop < 0 || x >= W || yTop >= H) return false;
    const row = H - 1 - yTop;
    const i = (row * W + x) * 4;
    out[0] = pixels[i]; out[1] = pixels[i + 1]; out[2] = pixels[i + 2];
    return true;
  }
  const rgb = [0, 0, 0];
  const lumOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const colorDist = (r, g, b, c) => Math.hypot(r - c[0], g - c[1], b - c[2]);
  const medianChannel = (values) => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  // ---- world samples ----
  const positions = board.positions;
  const links = board.linkObjects.map((link, index) => {
    const a = positions.get(link.a);
    const b = positions.get(link.b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz) || 1e-6;
    return { index, a, b, idA: link.a, idB: link.b, ux: dx / L, uz: dz / L, L };
  });
  const forts = [...positions.entries()].map(([id, p]) => ({ id, x: p.x, z: p.z }));
  const streams = game.streams.map((s, index) => {
    const a = positions.get(s.from);
    const b = positions.get(s.to);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz) || 1e-6;
    return { index, from: s.from, to: s.to, owner: s.owner, a, b, ux: dx / L, uz: dz / L, L };
  });

  function makeSamples(list, y, step, kind) {
    const halfWidth = kind === 'road' ? cfg.roadHalfWidth : cfg.overlayHalfWidth;
    const samples = [];
    for (const item of list) {
      const n = Math.max(2, Math.min(600, Math.ceil(item.L / step)));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = item.a.x + (item.b.x - item.a.x) * t;
        const z = item.a.z + (item.b.z - item.a.z) * t;
        const distFort = Math.min(...forts.map((f) => Math.hypot(x - f.x, z - f.z)));
        samples.push({
          x, y, z, kind, item: item.index, t,
          distA: t * item.L, distB: (1 - t) * item.L,
          near: distFort < cfg.nearFortRadius,
          perpX: -item.uz * halfWidth,
          perpZ: item.ux * halfWidth,
          vertY: kind === 'road' ? cfg.roadHalfWidth : 0.01,
        });
      }
    }
    return samples;
  }
  const roadSamples = makeSamples(links, cfg.roadY, cfg.sampleStep, 'road');
  const overlaySamples = makeSamples(streams, cfg.overlayY, cfg.sampleStep, 'overlay');
  const movingRoad = makeSamples(links, cfg.roadY, cfg.movingSampleStep, 'road');
  const movingOverlay = makeSamples(streams, cfg.overlayY, cfg.movingSampleStep, 'overlay');

  // ---- fort hulls: platform cone (overlap evidence) + body/roof envelope
  // (excluded from temporal-std masks so fort pulse animation cannot leak in) ----
  function hull(points) {
    const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function ringPoints(f, ring) {
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2;
      const p = project(f.x + Math.cos(ang) * ring.r, ring.y, f.z + Math.sin(ang) * ring.r);
      pts.push([p[0], p[1]]);
    }
    return pts;
  }
  function fortHulls() {
    return forts.map((f) => ({
      id: f.id,
      platform: hull([
        ...ringPoints(f, { y: 0, r: cfg.baseRadius }),
        ...ringPoints(f, { y: cfg.platformY * 0.5, r: (cfg.baseRadius + cfg.platformTopRadius) / 2 }),
        ...ringPoints(f, { y: cfg.platformY, r: cfg.platformTopRadius }),
      ]),
      body: hull([
        ...ringPoints(f, { y: cfg.platformY, r: 0.78 }),
        ...ringPoints(f, { y: 1.2, r: 0.78 }),
        ...ringPoints(f, { y: 1.8, r: 0.55 }),
      ]),
    }));
  }
  function insidePolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0]; const yi = poly[i][1];
      const xj = poly[j][0]; const yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function insideAnyHull(x, y, hulls, key) {
    for (const f of hulls) if (insidePolygon(x, y, f[key])) return true;
    return false;
  }
  function clearHulls(mask, hulls) {
    for (const f of hulls) {
      for (const key of ['platform', 'body']) {
        const poly = f[key];
        let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
        for (const p of poly) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
        const x0 = Math.max(0, Math.floor(minX));
        const x1 = Math.min(W - 1, Math.ceil(maxX));
        const y0 = Math.max(0, Math.floor(minY));
        const y1 = Math.min(H - 1, Math.ceil(maxY));
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            if (mask[y * W + x] && insidePolygon(x, y, poly)) mask[y * W + x] = 0;
          }
        }
      }
    }
  }

  // ---- capture state ----
  const state = {
    frame: 0,
    done: false,
    origRender: null,
    rigStart: null,
    rigEnd: null,
    readPixelsError: null,
    sum: null, sumsq: null, count: null,
    sumR: null, sumG: null, sumB: null,
    overlaySeries: null,
    roadMask: null, overlayMask: null, maskPixels: null, overlayPixels: null,
    stdRoadPixels: null, stdOverlayPixels: null,
    nearFlag: null,
    refs: { road: null, overlay: {}, albedoRoad: null, albedoOverlay: {} },
    series: null, seriesSamples: null,
    dashFrames: [],
    geometryFirst: null, geometryLast: null,
    instanceGeometryFirst: null, instanceGeometryLast: null,
    hulls: null,
  };

  function markDisk(mask, cx, cy, r) {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) mask[y * W + x] = 1;
      }
    }
  }

  function buildMasks() {
    state.roadMask = new Uint8Array(W * H);
    state.overlayMask = new Uint8Array(W * H);
    state.nearFlag = new Uint8Array(W * H);
    const mark = (samples, mask) => {
      for (const s of samples) {
        const c = project(s.x, s.y, s.z);
        const cx = c[0]; const cy = c[1];
        const e = project(s.x + s.perpX, s.y, s.z + s.perpZ);
        const v = project(s.x, s.y + s.vertY, s.z);
        const r = Math.max(Math.hypot(e[0] - cx, e[1] - cy), Math.hypot(v[0] - cx, v[1] - cy)) + 1.5;
        markDisk(mask, cx, cy, r);
        if (s.near) markDisk(state.nearFlag, cx, cy, r);
      }
    };
    mark(roadSamples, state.roadMask);
    mark(overlaySamples, state.overlayMask);
    // Full masks keep hull pixels (platform-overlap evidence); std masks exclude them.
    const stdRoad = Uint8Array.from(state.roadMask);
    const stdOverlay = Uint8Array.from(state.overlayMask);
    clearHulls(stdRoad, state.hulls);
    clearHulls(stdOverlay, state.hulls);
    const collect = (mask) => {
      const list = [];
      for (let i = 0; i < W * H; i++) if (mask[i]) list.push(i);
      return Int32Array.from(list);
    };
    state.maskPixels = collect(state.roadMask);
    state.overlayPixels = collect(state.overlayMask);
    state.stdRoadPixels = collect(stdRoad);
    state.stdOverlayPixels = collect(stdOverlay);
  }

  // Rendered reference colors, calibrated per arm at frame 0 from mid-link
  // band pixels (lighting/ACES-invariant classification).
  function calibrateRefs() {
    const collectMedian = (samples) => {
      const rs = []; const gs = []; const bs = [];
      for (const s of samples) {
        if (s.t < 0.35 || s.t > 0.65) continue;
        const p = project(s.x, s.y, s.z);
        if (sampleRGB(p[0], p[1], rgb)) { rs.push(rgb[0]); gs.push(rgb[1]); bs.push(rgb[2]); }
      }
      return rs.length ? [medianChannel(rs), medianChannel(gs), medianChannel(bs)] : null;
    };
    state.refs.road = collectMedian(roadSamples.filter((s) => !s.near)) || collectMedian(roadSamples);
    state.refs.albedoRoad = cfg.roadColor;
    for (const s of streams) {
      const list = overlaySamples.filter((sample) => sample.item === s.index);
      state.refs.overlay[s.index] = collectMedian(list);
      state.refs.albedoOverlay[s.index] = cfg.streamColors[s.owner] || null;
    }
  }

  function accumulateStatic() {
    const accumulate = (list) => {
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const row = H - 1 - Math.floor(i / W);
        const x = i % W;
        const p = (row * W + x) * 4;
        const lum = lumOf(pixels[p], pixels[p + 1], pixels[p + 2]);
        state.sum[i] += lum;
        state.sumsq[i] += lum * lum;
        state.count[i] += 1;
        state.sumR[i] += pixels[p];
        state.sumG[i] += pixels[p + 1];
        state.sumB[i] += pixels[p + 2];
      }
    };
    accumulate(state.stdRoadPixels);
    accumulate(state.stdOverlayPixels);
    if (state.overlaySeries) {
      const list = state.stdOverlayPixels;
      const f = state.frame;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const row = H - 1 - Math.floor(i / W);
        const p = (row * W + (i % W)) * 4;
        const o = (k * cfg.frames + f) * 3;
        state.overlaySeries[o] = pixels[p];
        state.overlaySeries[o + 1] = pixels[p + 1];
        state.overlaySeries[o + 2] = pixels[p + 2];
      }
    }
  }

  // Spatial dash metric along centerlines for the current frame. Primary
  // indicator: match fraction against the calibrated rendered surface color +
  // transitions of that binary classification — z-fighting interleaves road and
  // grass pixels along the line. Luminance alternation (|diff| > 10) and
  // deviation-from-median are secondary diagnostics.
  function dashMetric(samples, label, colorFor) {
    const byItem = new Map();
    for (const s of samples) {
      if (!byItem.has(s.item)) byItem.set(s.item, []);
      byItem.get(s.item).push(s);
    }
    const perItem = [];
    for (const [item, list] of byItem) {
      list.sort((a, b) => a.t - b.t);
      const expected = colorFor(item);
      const lums = [];
      const matches = [];
      const nears = [];
      for (const s of list) {
        const p = project(s.x, s.y, s.z);
        lums.push(sampleLum(p[0], p[1]));
        if (sampleRGB(p[0], p[1], rgb) && expected) {
          matches.push(colorDist(rgb[0], rgb[1], rgb[2], expected) < cfg.dashColorThreshold ? 1 : 0);
        } else {
          matches.push(-1);
        }
        nears.push(s.near);
      }
      const validIdx = [];
      for (let i = 0; i < lums.length; i++) if (lums[i] >= 0) validIdx.push(i);
      if (validIdx.length < 8) continue;
      const valid = validIdx.map((i) => lums[i]);
      const sorted = [...valid].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      let deviations = 0; let alternations = 0; let diffs = 0; let secondSum = 0; let secondCount = 0;
      let rimDiffs = 0; let rimAlternations = 0;
      let matchCount = 0; let matchTotal = 0; let transitions = 0; let prevMatch = -1;
      let rimTransitions = 0; let rimMatchTotal = 0; let rimMatchCount = 0;
      let prevDiff = 0;
      for (let k = 0; k < validIdx.length; k++) {
        const i = validIdx[k];
        if (Math.abs(lums[i] - median) > cfg.dashThreshold) deviations++;
        if (matches[i] >= 0) {
          matchTotal++;
          if (matches[i]) matchCount++;
          if (nears[i]) { rimMatchTotal++; if (matches[i]) rimMatchCount++; }
          if (prevMatch >= 0 && matches[i] !== prevMatch) {
            transitions++;
            if (nears[i]) rimTransitions++;
          }
          prevMatch = matches[i];
        }
        if (k > 0) {
          const diff = lums[i] - lums[validIdx[k - 1]];
          if (Math.abs(diff) > 10) {
            diffs++;
            if (nears[i]) rimDiffs++;
            if (prevDiff !== 0 && Math.sign(diff) !== Math.sign(prevDiff)) {
              alternations++;
              if (nears[i]) rimAlternations++;
            }
            prevDiff = diff;
          }
        }
        if (k > 0 && k < validIdx.length - 1) {
          secondSum += Math.abs(lums[validIdx[k + 1]] - 2 * lums[i] + lums[validIdx[k - 1]]);
          secondCount++;
        }
      }
      perItem.push({
        item,
        samples: valid.length,
        deviationFrac: +(deviations / valid.length).toFixed(4),
        alternationRate: diffs ? +(alternations / diffs).toFixed(4) : 0,
        rimAlternationRate: rimDiffs ? +(rimAlternations / rimDiffs).toFixed(4) : null,
        secondMean: secondCount ? +(secondSum / secondCount).toFixed(3) : null,
        matchFrac: matchTotal ? +(matchCount / matchTotal).toFixed(4) : null,
        rimMatchFrac: rimMatchTotal ? +(rimMatchCount / rimMatchTotal).toFixed(4) : null,
        transitionRate: matchTotal > 1 ? +(transitions / (matchTotal - 1)).toFixed(4) : null,
        rimTransitionRate: rimMatchTotal > 1 ? +(rimTransitions / (rimMatchTotal - 1)).toFixed(4) : null,
      });
    }
    const mean = (key) => {
      const values = perItem.map((p) => p[key]).filter((v) => v !== null);
      return values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(4) : null;
    };
    const max = (key) => {
      const values = perItem.map((p) => p[key]).filter((v) => v !== null);
      return values.length ? +Math.max(...values).toFixed(4) : null;
    };
    return {
      label,
      items: perItem.length,
      alternationMean: mean('alternationRate'),
      alternationMax: max('alternationRate'),
      rimAlternationMean: mean('rimAlternationRate'),
      deviationMean: mean('deviationFrac'),
      secondMean: mean('secondMean'),
      matchFracMean: mean('matchFrac'),
      rimMatchFracMean: mean('rimMatchFrac'),
      transitionMean: mean('transitionRate'),
      transitionMax: max('transitionRate'),
      rimTransitionMean: mean('rimTransitionRate'),
      perItem,
    };
  }

  // Direct geometric evidence from the actual InstancedMesh matrices. PathBatch
  // writes instances in link order, then sub-segment order. Reproduce that expected
  // order with its pure clipping query and compare BOTH world-space endpoints of
  // every instance. A nearest-center heuristic is not sufficient: at road crossings
  // it can assign two instances to one link and zero to another (observed on L102
  // q->e1), which must never be mistaken for either full coverage or missing geometry.
  // Road cylinders use local Y; overlay boxes use local Z.
  function instanceEndpoints(mesh, items, axis, kind) {
    const normalized = items.map((item, index) => ({
      ...item,
      idA: item.idA ?? item.from ?? item.index ?? index,
      idB: item.idB ?? item.to ?? item.index ?? index,
    }));
    const inset = kind === 'road' ? cfg.contract.ROAD_ENDPOINT_TUCK : cfg.contract.OVERLAY_ENDPOINT_INSET;
    const zone = kind === 'road' ? cfg.contract.ROAD_THIRD_ZONE : cfg.contract.OVERLAY_THIRD_ZONE;
    const records = normalized.map((item) => {
      const expected = Math.min(inset, item.L * 0.48);
      return {
        idA: item.idA, idB: item.idB, linkLength: +item.L.toFixed(6),
        expectedEndA: +expected.toFixed(6), expectedEndB: +expected.toFixed(6),
        expectedSegments: 0, segments: 0, missingSegments: 0,
        endDistA: Infinity, endDistB: Infinity, maxDeviation: 0, maxPerp: 0,
      };
    });
    const expectedInstances = [];
    for (let itemIndex = 0; itemIndex < normalized.length; itemIndex++) {
      const item = normalized[itemIndex];
      const segments = board.pathBatch.linkSegments(item.a, item.b, item.idA, item.idB, inset, zone);
      records[itemIndex].expectedSegments = segments;
      for (let segment = 0; segment < segments; segment++) {
        expectedInstances.push({
          itemIndex,
          d0: board.pathBatch.segOut[segment * 2],
          d1: board.pathBatch.segOut[segment * 2 + 1],
        });
      }
    }

    const array = mesh?.instanceMatrix?.array;
    const count = mesh?.count || 0;
    const pairedCount = array ? Math.min(count, expectedInstances.length) : 0;
    let assignedCount = 0;
    const local = axis === 'y' ? [[0, -0.5, 0], [0, 0.5, 0]] : [[0, 0, -0.5], [0, 0, 0.5]];
    for (let instance = 0; instance < pairedCount; instance++) {
      const expected = expectedInstances[instance];
      const item = normalized[expected.itemIndex];
      const record = records[expected.itemIndex];
      const e = array.subarray(instance * 16, instance * 16 + 16);
      const distances = [expected.d0, expected.d1];
      record.segments += 1;
      assignedCount += 1;
      const expectedMid = (expected.d0 + expected.d1) * 0.5;
      const midX = item.a.x + item.ux * expectedMid;
      const midZ = item.a.z + item.uz * expectedMid;
      const perp = Math.abs((e[12] - midX) * item.uz - (e[14] - midZ) * item.ux);
      record.maxPerp = Math.max(record.maxPerp, perp);
      for (let end = 0; end < 2; end++) {
        const v = local[end];
        const x = e[0] * v[0] + e[4] * v[1] + e[8] * v[2] + e[12];
        const z = e[2] * v[0] + e[6] * v[1] + e[10] * v[2] + e[14];
        const expectedX = item.a.x + item.ux * distances[end];
        const expectedZ = item.a.z + item.uz * distances[end];
        record.maxDeviation = Math.max(record.maxDeviation, Math.hypot(x - expectedX, z - expectedZ));
        record.endDistA = Math.min(record.endDistA, Math.hypot(x - item.a.x, z - item.a.z));
        record.endDistB = Math.min(record.endDistB, Math.hypot(x - item.b.x, z - item.b.z));
      }
    }
    return {
      kind,
      instanceCount: count,
      expectedInstanceCount: expectedInstances.length,
      assignedCount,
      unassigned: array ? Math.max(0, count - expectedInstances.length) : count,
      items: records.map((record) => ({
        ...record,
        missingSegments: record.expectedSegments - record.segments,
        endDistA: record.segments ? +record.endDistA.toFixed(6) : null,
        endDistB: record.segments ? +record.endDistB.toFixed(6) : null,
        maxDeviation: +record.maxDeviation.toFixed(6),
        maxPerp: +record.maxPerp.toFixed(6),
      })),
    };
  }

  function instanceGeometryEvidence() {
    return {
      road: instanceEndpoints(board.pathBatch.base, links, 'y', 'road'),
      overlay: instanceEndpoints(board.pathBatch.active, streams, 'z', 'overlay'),
    };
  }

  function geometryEvidence(hulls) {
    const evidence = { platformOverlap: { road: null, overlay: null }, overlayEnd: [], diagnostics: {} };
    const overlayRefList = Object.values(state.refs.overlay).filter(Boolean);
    const countInside = (list, colorList, colorThreshold) => {
      let count = 0;
      let coloredCount = 0;
      let rSum = 0; let gSum = 0; let bSum = 0;
      let crSum = 0; let cgSum = 0; let cbSum = 0;
      if (!list) return { count: 0, coloredCount: 0, meanColor: null, coloredMeanColor: null };
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const x = i % W;
        const y = Math.floor(i / W);
        let inside = false;
        for (const f of hulls) {
          if (insidePolygon(x, y, f.platform)) { inside = true; break; }
        }
        if (!inside) continue;
        count++;
        const row = H - 1 - y;
        const p = (row * W + x) * 4;
        const r = pixels[p]; const g = pixels[p + 1]; const b = pixels[p + 2];
        rSum += r; gSum += g; bSum += b;
        if (colorList.some((c) => colorDist(r, g, b, c) < colorThreshold)) {
          coloredCount++; crSum += r; cgSum += g; cbSum += b;
        }
      }
      return {
        count,
        coloredCount,
        meanColor: count ? [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)] : null,
        coloredMeanColor: coloredCount ? [Math.round(crSum / coloredCount), Math.round(cgSum / coloredCount), Math.round(cbSum / coloredCount)] : null,
      };
    };
    evidence.platformOverlap.road = countInside(state.maskPixels, state.refs.road ? [state.refs.road] : [], cfg.roadColorThreshold);
    evidence.platformOverlap.overlay = countInside(state.overlayPixels, overlayRefList, cfg.overlayColorThreshold);

    // Overlay end distance from the target fort: walk from the target backwards
    // and stop at the first sample matching the stream's calibrated color.
    for (const s of streams) {
      const expected = state.refs.overlay[s.index] || cfg.streamColors[s.owner] || null;
      const list = overlaySamples.filter((sample) => sample.item === s.index).sort((a, b) => b.t - a.t);
      let endDist = null;
      let endColor = null;
      for (const sample of list) {
        const p = project(sample.x, sample.y, sample.z);
        if (!sampleRGB(p[0], p[1], rgb)) continue;
        if (expected && colorDist(rgb[0], rgb[1], rgb[2], expected) < cfg.overlayColorThreshold) {
          endDist = sample.distB;
          endColor = [...rgb];
          break;
        }
      }
      evidence.overlayEnd.push({
        from: s.from, to: s.to, owner: s.owner,
        linkLength: +s.L.toFixed(3),
        endDistFromTarget: endDist === null ? null : +endDist.toFixed(3),
        endColor,
        referenceColor: expected,
        albedoColor: cfg.streamColors[s.owner] || null,
      });
    }
    const meanColorAt = (samples, t0, t1) => {
      let rSum = 0; let gSum = 0; let bSum = 0; let n = 0;
      for (const sample of samples) {
        if (sample.t < t0 || sample.t > t1) continue;
        const p = project(sample.x, sample.y, sample.z);
        if (sampleRGB(p[0], p[1], rgb)) { rSum += rgb[0]; gSum += rgb[1]; bSum += rgb[2]; n++; }
      }
      return n ? [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)] : null;
    };
    evidence.diagnostics.midLinkRoadColor = meanColorAt(roadSamples, 0.4, 0.6);
    evidence.diagnostics.midOverlayColor = overlaySamples.length ? meanColorAt(overlaySamples, 0.4, 0.6) : null;
    evidence.diagnostics.roadColorReference = cfg.roadColor;
    evidence.diagnostics.calibratedRoadRef = state.refs.road;
    evidence.diagnostics.calibratedOverlayRefs = state.refs.overlay;
    return evidence;
  }

  function captureFrame() {
    if (state.done) return;
    updateCamera();
    try {
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } catch (error) {
      state.readPixelsError = String(error && error.message ? error.message : error);
      finish();
      return;
    }
    const frameIdx = state.frame;
    if (frameIdx === 0) {
      state.rigStart = { ...board.rig };
      state.hulls = fortHulls();
      buildMasks();
      calibrateRefs();
      if (cfg.mode === 'static') {
        state.sum = new Float32Array(W * H);
        state.sumsq = new Float32Array(W * H);
        state.count = new Uint16Array(W * H);
        state.sumR = new Float32Array(W * H);
        state.sumG = new Float32Array(W * H);
        state.sumB = new Float32Array(W * H);
        if (cfg.dumpSeries) {
          state.overlaySeries = new Uint8Array(state.stdOverlayPixels.length * cfg.frames * 3);
        }
      } else {
        state.seriesSamples = [...movingRoad, ...movingOverlay];
        state.series = new Float32Array(state.seriesSamples.length * cfg.frames).fill(-1);
      }
    } else if (cfg.mode !== 'static') {
      state.hulls = fortHulls();
    }
    if (cfg.mode === 'static') {
      accumulateStatic();
    } else {
      for (let i = 0; i < state.seriesSamples.length; i++) {
        const s = state.seriesSamples[i];
        const p = project(s.x, s.y, s.z);
        const px = p[0]; const py = p[1];
        if (px < 0 || py < 0 || px >= W || py >= H) { state.series[i * cfg.frames + frameIdx] = -1; continue; }
        if (insideAnyHull(Math.round(px), Math.round(py), state.hulls, 'platform')
          || insideAnyHull(Math.round(px), Math.round(py), state.hulls, 'body')) {
          state.series[i * cfg.frames + frameIdx] = -1; // occluded by a fort this frame
          continue;
        }
        state.series[i * cfg.frames + frameIdx] = sampleLum(px, py);
      }
    }
    state.dashFrames.push({
      frame: frameIdx,
      road: dashMetric(roadSamples, 'road', () => state.refs.road || cfg.roadColor),
      overlay: overlaySamples.length
        ? dashMetric(overlaySamples, 'overlay', (item) => state.refs.overlay[item] || cfg.streamColors[streams[item].owner])
        : null,
    });
    if (frameIdx === 0 || frameIdx === cfg.frames - 1) {
      if (frameIdx > 0) { buildMasks(); state.hulls = fortHulls(); }
      const evidence = geometryEvidence(state.hulls);
      const instanceEvidence = instanceGeometryEvidence();
      if (frameIdx === 0) {
        state.geometryFirst = evidence;
        state.instanceGeometryFirst = instanceEvidence;
      } else {
        state.geometryLast = evidence;
        state.instanceGeometryLast = instanceEvidence;
      }
    }
    if (cfg.pulseEvery > 0 && frameIdx % cfg.pulseEvery === 0 && board.fortBatch && board.fortBatch.pulse) {
      const fort = forts[(frameIdx / cfg.pulseEvery) % forts.length];
      if (fort) board.fortBatch.pulse(fort.id);
    }
    state.frame += 1;
    if (state.frame >= cfg.frames) {
      finish();
      return;
    }
    if (cfg.mode === 'orbit') board.rotateBy(cfg.yawStep, 0);
    else if (cfg.mode === 'zoom') board.zoomBy(cfg.zoomStep);
  }

  function stats(values) {
    const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
    if (!valid.length) return null;
    const sorted = [...valid].sort((a, b) => a - b);
    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    return {
      n: valid.length,
      mean: +mean.toFixed(4),
      p95: +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(4),
      max: +sorted[sorted.length - 1].toFixed(4),
    };
  }

  function finish() {
    if (state.done) return;
    state.done = true;
    state.rigEnd = { ...board.rig };
    if (state.origRender) engine.render = state.origRender;
  }

  function aggregateStatic() {
    const summarize = (list, maskName) => {
      const all = []; const near = []; const mid = [];
      const stdByPixel = [];
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const n = state.count[i];
        if (!n) continue;
        const mean = state.sum[i] / n;
        const variance = Math.max(0, state.sumsq[i] / n - mean * mean);
        const std = Math.sqrt(variance);
        all.push(std);
        if (state.nearFlag[i]) near.push(std); else mid.push(std);
        stdByPixel.push({ i, std });
      }
      const withFrac = (arr) => {
        const s = stats(arr);
        if (!s) return null;
        return {
          ...s,
          fracGt6: +(arr.filter((v) => v > 6).length / arr.length).toFixed(4),
          fracGt12: +(arr.filter((v) => v > 12).length / arr.length).toFixed(4),
        };
      };
      stdByPixel.sort((a, b) => b.std - a.std);
      const hotPixels = stdByPixel.slice(0, 10).map(({ i, std }) => {
        const n = state.count[i];
        return {
          x: i % W,
          y: Math.floor(i / W),
          std: +std.toFixed(3),
          meanLum: +(state.sum[i] / n).toFixed(2),
          meanRGB: [
            Math.round(state.sumR[i] / n),
            Math.round(state.sumG[i] / n),
            Math.round(state.sumB[i] / n),
          ],
          nearFort: Boolean(state.nearFlag[i]),
        };
      });
      return { [maskName]: { all: withFrac(all), nearFort: withFrac(near), midLink: withFrac(mid) }, [`${maskName}HotPixels`]: hotPixels };
    };
    return {
      ...summarize(state.stdRoadPixels, 'road'),
      ...summarize(state.stdOverlayPixels, 'overlay'),
      maskSizes: {
        road: state.maskPixels.length, overlay: state.overlayPixels.length,
        stdRoad: state.stdRoadPixels.length, stdOverlay: state.stdOverlayPixels.length,
      },
    };
  }

  function aggregateMoving() {
    const samples = state.seriesSamples;
    const stds = { all: [], near: [], mid: [] };
    let coverageSum = 0;
    for (let i = 0; i < samples.length; i++) {
      const values = [];
      for (let f = 0; f < cfg.frames; f++) {
        const v = state.series[i * cfg.frames + f];
        if (v >= 0) values.push(v);
      }
      coverageSum += values.length / cfg.frames;
      if (values.length < cfg.frames * 0.5) continue;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
      const std = Math.sqrt(variance);
      stds.all.push(std);
      if (samples[i].near) stds.near.push(std); else stds.mid.push(std);
    }
    return {
      worldAnchoredStd: {
        all: stats(stds.all), nearFort: stats(stds.near), midLink: stats(stds.mid),
      },
      meanCoverage: +(coverageSum / samples.length).toFixed(4),
      sampleCount: samples.length,
    };
  }

  function aggregateDash() {
    const summarizeSeries = (label) => {
      const frames = state.dashFrames.map((f) => f[label]).filter(Boolean);
      if (!frames.length) return null;
      const agg = (key) => stats(frames.map((f) => f[key]));
      const perItem = new Map();
      for (const f of frames) {
        for (const item of f.perItem) {
          if (!perItem.has(item.item)) perItem.set(item.item, []);
          perItem.get(item.item).push(item);
        }
      }
      return {
        alternationMean: agg('alternationMean'),
        alternationMax: agg('alternationMax'),
        rimAlternationMean: agg('rimAlternationMean'),
        deviationMean: agg('deviationMean'),
        secondMean: agg('secondMean'),
        matchFracMean: agg('matchFracMean'),
        rimMatchFracMean: agg('rimMatchFracMean'),
        transitionMean: agg('transitionMean'),
        transitionMax: agg('transitionMax'),
        rimTransitionMean: agg('rimTransitionMean'),
        perItem: [...perItem.entries()].map(([item, list]) => ({
          item,
          alternationMean: +(list.reduce((a, b) => a + b.alternationRate, 0) / list.length).toFixed(4),
          matchFracMean: +(list.reduce((a, b) => a + (b.matchFrac || 0), 0) / list.length).toFixed(4),
          transitionMean: +(list.reduce((a, b) => a + (b.transitionRate || 0), 0) / list.length).toFixed(4),
          deviationMean: +(list.reduce((a, b) => a + b.deviationFrac, 0) / list.length).toFixed(4),
        })),
      };
    };
    return { road: summarizeSeries('road'), overlay: summarizeSeries('overlay') };
  }

  window.__PATH_PROBE__ = {
    start() {
      state.origRender = engine.render.bind(engine);
      engine.render = (dt) => {
        state.origRender(dt);
        captureFrame();
      };
      return { W, H, frames: cfg.frames, mode: cfg.mode };
    },
    get done() { return state.done; },
    result() {
      const pathBatch = board.pathBatch;
      const materialInfo = (mesh) => mesh ? {
        geometry: mesh.geometry.type,
        polygonOffset: Boolean(mesh.material.polygonOffset),
        factor: mesh.material.polygonOffsetFactor,
        units: mesh.material.polygonOffsetUnits,
      } : null;
      const fortBatch = board.fortBatch;
      const fortMeshInfo = (mesh) => {
        if (!mesh) return null;
        const m = mesh.instanceMatrix ? Array.from(mesh.instanceMatrix.array.slice(0, 16)) : null;
        return {
          count: mesh.count,
          visible: mesh.visible,
          geometry: mesh.geometry.type,
          parameters: { ...mesh.geometry.parameters },
          renderOrder: mesh.renderOrder,
          castShadow: mesh.castShadow,
          receiveShadow: mesh.receiveShadow,
          material: {
            type: mesh.material.type,
            depthTest: mesh.material.depthTest,
            depthWrite: mesh.material.depthWrite,
            transparent: mesh.material.transparent,
            opacity: mesh.material.opacity,
            polygonOffset: Boolean(mesh.material.polygonOffset),
            polygonOffsetFactor: mesh.material.polygonOffsetFactor,
            polygonOffsetUnits: mesh.material.polygonOffsetUnits,
            roughness: mesh.material.roughness,
            metalness: mesh.material.metalness,
          },
          firstMatrix: m,
          firstPosition: m ? [m[12], m[13], m[14]] : null,
          firstScale: m ? [
            Math.hypot(m[0], m[1], m[2]),
            Math.hypot(m[4], m[5], m[6]),
            Math.hypot(m[8], m[9], m[10]),
          ] : null,
        };
      };
      const fort = fortBatch ? {
        reducedMotion: fortBatch.reducedMotion,
        interaction: {
          selectedId: fortBatch.interaction.selectedId,
          validIds: [...(fortBatch.interaction.validIds || [])],
          focusId: fortBatch.interaction.focusId,
        },
        selection: fortMeshInfo(fortBatch.selection),
        flag: fortMeshInfo(fortBatch.flag),
        ownerRing: fortMeshInfo(fortBatch.ring),
        render: { ...renderer.info.render },
      } : null;
      return {
        arm: cfg.arm,
        mode: cfg.mode,
        levelId: board.level ? board.level.id : null,
        biome: board.biome ? { id: board.biome.id, name: board.biome.name, path: board.biome.path } : null,
        frames: state.frame,
        viewport: { bufferW: W, bufferH: H, pixelRatio: renderer.getPixelRatio() },
        rig: { start: state.rigStart, end: state.rigEnd },
        streams: streams.map((s) => ({ from: s.from, to: s.to, owner: s.owner })),
        geometry: {
          base: materialInfo(pathBatch.base),
          active: materialInfo(pathBatch.active),
          arrows: materialInfo(pathBatch.arrows),
        },
        fort,
        readPixelsError: state.readPixelsError,
        metrics: cfg.mode === 'static' ? aggregateStatic() : aggregateMoving(),
        dash: aggregateDash(),
        geometryFirst: state.geometryFirst,
        geometryLast: state.geometryLast,
        instanceGeometryFirst: state.instanceGeometryFirst,
        instanceGeometryLast: state.instanceGeometryLast,
        seriesDump: state.overlaySeries ? (() => {
          const list = state.stdOverlayPixels;
          const xy = new Array(list.length * 2);
          for (let k = 0; k < list.length; k++) {
            xy[k * 2] = list[k] % W;
            xy[k * 2 + 1] = Math.floor(list[k] / W);
          }
          let binary = '';
          const chunk = 8192;
          for (let o = 0; o < state.overlaySeries.length; o += chunk) {
            binary += String.fromCharCode.apply(null, state.overlaySeries.subarray(o, o + chunk));
          }
          return { frames: cfg.frames, count: list.length, xy, dataB64: btoa(binary) };
        })() : null,
      };
    },
  };
})();
