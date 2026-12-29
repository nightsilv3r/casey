import * as THREE from 'three';
import { csgSubtract } from '../../js/csg-engine.js';
import {
  extrudeVertical,
  makeBox,
  makeCylinder,
  mergeNormalized,
  roundedRectShape,
} from '../../js/geometry-utils.js';

/**
 * Blank Modular Tile:
 * Parametric multi-U surface tile with skirt.
 */
export function buildBlankTile(cfg, tokens) {
  const ux = cfg.params.unitsX ?? 1;
  const uy = cfg.params.unitsY ?? 1;
  const h = cfg.params.heightMm ?? 4.0;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 2.0);
  const gap = Math.max(0, tokens.gapMm ?? 0);
  const w =
    cfg.params.widthMm !== undefined
      ? Math.max(4, cfg.params.widthMm - 0.5)
      : Math.max(4, ux * tokens.unitMm + Math.max(0, ux - 1) * gap - 0.5);
  const d =
    cfg.params.depthMm !== undefined
      ? Math.max(4, cfg.params.depthMm - 0.5)
      : Math.max(4, uy * tokens.unitMm + Math.max(0, uy - 1) * gap - 0.5);

  const shape = roundedRectShape(w, d, 1.2);
  const tile = extrudeVertical(shape, h + skirtDepth, -skirtDepth, false);

  return [
    {
      geometry: tile,
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];
}

/**
 * Ergonomic Tenting Wedge / Wrist Rest / Lipped Stand:
 * Supports Linear Ramp, Convex Wrist Rest, Concave Sculpted Cradle, & Lipped Stand,
 * with configurable Width/Depth (U), Angle (°), Front Height, Edge Bevel,
 * Hollow Underside, and Silicone Foot / 6×3 Magnet pockets!
 */
export function buildAngledWedge(cfg, tokens) {
  const ux = cfg.params.unitsX ?? 3;
  const uy = cfg.params.unitsY ?? 1.5;
  const angleDeg = THREE.MathUtils.clamp(cfg.params.angleDeg ?? 12, 2, 55);
  const frontH = Math.max(1.5, cfg.params.frontHeight ?? 2.5);
  const bevel = THREE.MathUtils.clamp(cfg.params.bevelMm ?? 1.0, 0, 3.0);
  const profile = cfg.variants?.profile ?? 'ramp';
  const footPockets = cfg.variants?.footPockets ?? 'none';
  const hollow = Boolean(cfg.variants?.hollow);
  const skirtDepth = Math.max(0, cfg.skirtDepth ?? 0.5);
  const gap = Math.max(0, tokens.gapMm ?? 0);

  const w =
    cfg.params.widthMm !== undefined
      ? Math.max(12, cfg.params.widthMm - 0.5)
      : Math.max(12, ux * tokens.unitMm + Math.max(0, ux - 1) * gap - 0.5);
  const d =
    cfg.params.depthMm !== undefined
      ? Math.max(12, cfg.params.depthMm - 0.5)
      : Math.max(12, uy * tokens.unitMm + Math.max(0, uy - 1) * gap - 0.5);
  const rise = Math.tan((angleDeg * Math.PI) / 180) * d;
  const backH = frontH + rise;
  const baseY = -skirtDepth;

  // Profile in YZ plane (X in 2D shape -> Z after rotateY(PI/2): +d/2 = front, -d/2 = back)
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, baseY);
  shape.lineTo(d / 2, baseY);

  if (profile === 'lipped') {
    const lipH = Math.min(8, Math.max(3.5, frontH * 1.4));
    const lipT = 3.2;
    shape.lineTo(d / 2, frontH + lipH);
    shape.lineTo(d / 2 - lipT, frontH + lipH);
    shape.lineTo(d / 2 - lipT, frontH);
    shape.lineTo(-d / 2, backH);
  } else if (profile === 'wrist') {
    // Smooth ergonomic convex arch for palm/wrist support
    shape.lineTo(d / 2, frontH);
    const archPeakY = (frontH + backH) / 2 + Math.min(7, d * 0.14);
    shape.quadraticCurveTo(0, archPeakY, -d / 2, backH);
  } else if (profile === 'dish') {
    // Subtle ergonomic concave cradle scoop
    shape.lineTo(d / 2, frontH + 1.5);
    const dishMidY = Math.max(frontH * 0.65, (frontH + backH) / 2 - Math.min(4.5, d * 0.09));
    shape.quadraticCurveTo(0, dishMidY, -d / 2, backH);
  } else {
    // Clean Linear Ramp
    shape.lineTo(d / 2, frontH);
    shape.lineTo(-d / 2, backH);
  }
  shape.closePath();

  const clampedBevel = Math.min(bevel, frontH * 0.4, w * 0.15, d * 0.15);
  const extrudeDepth = Math.max(2, w - clampedBevel * 2);
  let g = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: clampedBevel > 0.05,
    bevelThickness: clampedBevel,
    bevelSize: clampedBevel,
    bevelSegments: 2,
    curveSegments: 20,
  });
  g.translate(0, 0, -extrudeDepth / 2);
  g.rotateY(Math.PI / 2);
  g = mergeNormalized([g]);

  // Optional underside hollowing & silicone foot / magnet pockets
  const cuts = [];
  if (hollow && w > 18 && d > 16 && backH > 5.5) {
    const wall = 3.2;
    const cavH = Math.max(2.0, (frontH + backH) * 0.42 - 2.0);
    cuts.push(makeBox(w - wall * 2, cavH + 1.0, d - wall * 2, 0, baseY - 0.5, 0));
  }

  if (footPockets !== 'none') {
    const isMag = footPockets === 'magnets_6x3';
    const pR = isMag ? 3.1 : 4.1;
    const pH = isMag ? 3.2 : 1.6;
    const ox = Math.max(0, w / 2 - pR - 2.8);
    const oz = Math.max(0, d / 2 - pR - 2.8);
    const pts =
      oz > pR + 1.5
        ? [
            [-ox, -oz],
            [ox, -oz],
            [-ox, oz],
            [ox, oz],
          ]
        : [
            [-ox, 0],
            [ox, 0],
          ];
    for (const [px, pz] of pts) {
      cuts.push(makeCylinder(pR, pR, pH + 0.6, 24, px, baseY - 0.6, pz));
    }
  }

  const finalGeo = cuts.length > 0 ? csgSubtract(g, cuts) : g;

  return [
    {
      geometry: finalGeo,
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];
}

// ---------- Glyph (Google Material Symbol / Emoji) -> Watertight 3D Extrusion / Etch Tracer ----------

const _glyphShapeCache = new Map();

function _signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function _pointInPoly(pt, poly) {
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function _chaikinClosed(pts) {
  if (pts.length < 3) return pts;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
    out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}

function _simplifyClosed(pts, eps) {
  if (pts.length <= 4) return pts;
  const epsSq = eps * eps;
  const perpDistSq = (p, a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
    const px = a[0] + t * dx;
    const py = a[1] + t * dy;
    return (p[0] - px) ** 2 + (p[1] - py) ** 2;
  };
  const dp = (arr) => {
    let maxD = 0;
    let idx = 0;
    const end = arr.length - 1;
    for (let i = 1; i < end; i++) {
      const d = perpDistSq(arr[i], arr[0], arr[end]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > epsSq) {
      const l = dp(arr.slice(0, idx + 1));
      const r = dp(arr.slice(idx));
      return l.slice(0, -1).concat(r);
    }
    return [arr[0], arr[end]];
  };
  const closed = pts.concat([pts[0]]);
  const res = dp(closed);
  res.pop();
  return res.length >= 3 ? res : pts;
}

function traceGlyphToNormalizedLoops(kind, value, fontFamily = 'Roboto Flex') {
  const safeFont = fontFamily || 'Roboto Flex';
  const key = `${kind}:${safeFont}:${value}`;
  if (_glyphShapeCache.has(key)) return _glyphShapeCache.get(key);

  const H = 96;
  let W = 96;
  const textStr = String(value || (kind === 'text' ? 'CASEY' : kind === 'emoji' ? '⚡' : 'bolt'));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  let ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (kind === 'text') {
    const px = safeFont === 'Press Start 2P' ? 42 : 58;
    const fontStr = `800 ${px}px "${safeFont}", "Roboto Flex", sans-serif`;
    ctx.font = fontStr;
    const measured = ctx.measureText(textStr).width;
    W = Math.min(420, Math.max(96, Math.ceil(measured + 28)));
    canvas.width = W;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = fontStr;
    ctx.fillText(textStr, W / 2, H / 2 + 2);
  } else {
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    if (kind === 'material') {
      ctx.font = '500 72px "Material Symbols Rounded"';
      ctx.fillText(textStr, W / 2, H / 2 + 1);
    } else {
      ctx.font = '68px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Roboto Flex", sans-serif';
      ctx.fillText(textStr, W / 2, H / 2 + 2);
    }
  }

  const data = ctx.getImageData(0, 0, W, H).data;
  const mask = new Uint8Array(W * H);
  let minX = W, maxX = 0, minY = H, maxY = 0;
  let filledCount = 0;
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const a = data[(y * W + x) * 4 + 3];
      if (a >= 100) {
        mask[y * W + x] = 1;
        filledCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (filledCount < 10) {
    const star = [];
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? 0.5 : 0.22;
      star.push([Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    return [{ outer: star, holes: [] }];
  }

  const segMap = new Map();
  const ptKey = (x, y) => `${Math.round(x * 2)}_${Math.round(y * 2)}`;
  const addSeg = (p0, p1) => {
    const k = ptKey(p0[0], p0[1]);
    if (!segMap.has(k)) segMap.set(k, []);
    segMap.get(k).push([p0, p1]);
  };

  const MS_CASES = {
    1: [[3, 2]],
    2: [[2, 1]],
    3: [[3, 1]],
    4: [[1, 0]],
    5: [[3, 0], [1, 2]],
    6: [[2, 0]],
    7: [[3, 0]],
    8: [[0, 3]],
    9: [[0, 2]],
    10: [[0, 1], [2, 3]],
    11: [[0, 1]],
    12: [[1, 3]],
    13: [[1, 2]],
    14: [[2, 3]],
  };

  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const tl = mask[y * W + x];
      const tr = mask[y * W + x + 1];
      const br = mask[(y + 1) * W + x + 1];
      const bl = mask[(y + 1) * W + x];
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      const segs = MS_CASES[code];
      if (!segs) continue;
      const edgePt = [
        [x + 0.5, y],
        [x + 1, y + 0.5],
        [x + 0.5, y + 1],
        [x, y + 0.5],
      ];
      for (const [e0, e1] of segs) {
        addSeg(edgePt[e0], edgePt[e1]);
      }
    }
  }

  const rawLoops = [];
  for (const [, list] of segMap) {
    while (list.length > 0) {
      const [start, next] = list.pop();
      const loop = [start];
      let cur = next;
      const startK = ptKey(start[0], start[1]);
      let guard = 0;
      while (ptKey(cur[0], cur[1]) !== startK && guard++ < 4000) {
        loop.push(cur);
        const ck = ptKey(cur[0], cur[1]);
        const nxtList = segMap.get(ck);
        if (!nxtList || nxtList.length === 0) break;
        const seg = nxtList.pop();
        cur = seg[1];
      }
      if (loop.length >= 4) {
        const smoothed = _simplifyClosed(_chaikinClosed(loop), 0.5);
        if (smoothed.length >= 3 && Math.abs(_signedArea(smoothed)) >= 8) {
          rawLoops.push(smoothed);
        }
      }
    }
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(8, maxX - minX, maxY - minY);
  const normLoops = rawLoops.map((loop) =>
    loop.map(([px, py]) => [(px - cx) / span, (cy - py) / span])
  );

  const areas = normLoops.map((l) => Math.abs(_signedArea(l)));
  const outers = [];
  const holes = [];

  for (let i = 0; i < normLoops.length; i++) {
    let depth = 0;
    let parentIdx = -1;
    let parentArea = Infinity;
    for (let j = 0; j < normLoops.length; j++) {
      if (i === j || areas[j] <= areas[i]) continue;
      if (_pointInPoly(normLoops[i][0], normLoops[j])) {
        depth++;
        if (areas[j] < parentArea) {
          parentArea = areas[j];
          parentIdx = j;
        }
      }
    }
    if (depth % 2 === 0) {
      let pts = normLoops[i];
      if (_signedArea(pts) < 0) pts = pts.slice().reverse();
      outers.push({ origIdx: i, outer: pts, holes: [] });
    } else {
      let pts = normLoops[i];
      if (_signedArea(pts) > 0) pts = pts.slice().reverse();
      holes.push({ parentIdx, pts });
    }
  }

  for (const h of holes) {
    const parent = outers.find((o) => o.origIdx === h.parentIdx);
    if (parent) parent.holes.push(h.pts);
  }

  const result = outers.map(({ outer, holes: hs }) => ({ outer, holes: hs }));
  if (result.length > 0) {
    _glyphShapeCache.set(key, result);
  }
  return result;
}

/**
 * Reusable helper: trace any Google Material Symbol or Emoji into watertight extruded BufferGeometries.
 */
export function buildGlyphExtrusionGeometries(
  kind,
  glyph,
  sizeMm,
  heightMm,
  yBottom = 0,
  fontFamily = 'Roboto Flex'
) {
  if (!String(glyph ?? '').trim()) return [];
  const loops = traceGlyphToNormalizedLoops(kind, glyph, fontFamily);
  const geos = [];
  for (const { outer, holes } of loops) {
    const sh = new THREE.Shape();
    sh.moveTo(outer[0][0] * sizeMm, outer[0][1] * sizeMm);
    for (let i = 1; i < outer.length; i++) {
      sh.lineTo(outer[i][0] * sizeMm, outer[i][1] * sizeMm);
    }
    sh.closePath();
    for (const holePts of holes) {
      const path = new THREE.Path();
      path.moveTo(holePts[0][0] * sizeMm, holePts[0][1] * sizeMm);
      for (let i = 1; i < holePts.length; i++) {
        path.lineTo(holePts[i][0] * sizeMm, holePts[i][1] * sizeMm);
      }
      path.closePath();
      sh.holes.push(path);
    }
    geos.push(extrudeVertical(sh, heightMm, yBottom, false));
  }
  return geos;
}

/**
 * Icon / Emoji Decal (Google Material Symbols or Emojis):
 * Either extruded proud above the surface (multi-color relief) OR etched cleanly into the Host via Manifold CSG.
 */
export function buildIconDecal(cfg) {
  const kind = cfg.variants?.iconKind ?? 'material';
  const glyph =
    kind === 'text'
      ? (cfg.variants?.textValue ?? 'CASEY')
      : kind === 'emoji'
      ? (cfg.variants?.emojiValue ?? '⚡')
      : (cfg.variants?.iconName ?? 'bolt');
  const fontFamily = cfg.variants?.textFont || 'Roboto Flex';
  const etchBool = Boolean(cfg.variants?.etchBool);
  const sizeMm = Math.max(5, Math.min(80, cfg.params.sizeMm ?? 14.0));
  const depthMm = Math.max(0.3, Math.min(8.0, cfg.params.depthMm ?? 1.2));
  if (!String(glyph ?? '').trim()) return [];

  const loops = traceGlyphToNormalizedLoops(kind, glyph, fontFamily);
  const shapes = loops.map(({ outer, holes }) => {
    const sh = new THREE.Shape();
    sh.moveTo(outer[0][0] * sizeMm, outer[0][1] * sizeMm);
    for (let i = 1; i < outer.length; i++) {
      sh.lineTo(outer[i][0] * sizeMm, outer[i][1] * sizeMm);
    }
    sh.closePath();
    for (const holePts of holes) {
      const path = new THREE.Path();
      path.moveTo(holePts[0][0] * sizeMm, holePts[0][1] * sizeMm);
      for (let i = 1; i < holePts.length; i++) {
        path.lineTo(holePts[i][0] * sizeMm, holePts[i][1] * sizeMm);
      }
      path.closePath();
      sh.holes.push(path);
    }
    return sh;
  });

  if (etchBool) {
    const parts = [];
    const previewGeos = [];
    for (const sh of shapes) {
      parts.push({
        geometry: extrudeVertical(sh, depthMm + 0.6, -depthMm, false),
        isHostCutout: true,
        role: 'cutout',
      });
      previewGeos.push(extrudeVertical(sh, 0.25, -depthMm + 0.05, false));
    }
    if (previewGeos.length > 0) {
      parts.push({
        geometry: mergeNormalized(previewGeos),
        colorSlot: cfg.colorSlot,
        previewOnly: true,
        role: 'core',
      });
    }
    return parts;
  }

  const solidGeos = shapes.map((sh) => extrudeVertical(sh, depthMm + 0.3, -0.3, false));
  return [
    {
      geometry: mergeNormalized(solidGeos),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];
}
