import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Normalize a BufferGeometry for safe merging, CSG, and STL/3MF export.
 * Ensures non-indexed geometry with position, normal, and uv attributes.
 */
export function normalizeGeometry(geo) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  // Sanitize any NaN/Infinity positions from degenerate CSG or extrusions so bounding boxes never become NaN
  const pos = g.attributes.position;
  if (pos) {
    let fixed = false;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        pos.setXYZ(i, 0, 0, 0);
        fixed = true;
      }
    }
    if (fixed) pos.needsUpdate = true;
  }
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  // Ensure uv attribute exists (three-bvh-csg expects matching attributes across brushes)
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Strip any extra attributes so mergeGeometries never fails
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

/**
 * Safely merge an array of BufferGeometries.
 */
export function mergeNormalized(geometries) {
  const valid = geometries.filter(Boolean).map(normalizeGeometry);
  if (valid.length === 0) return new THREE.BoxGeometry(1, 1, 1);
  if (valid.length === 1) return valid[0];
  const merged = mergeGeometries(valid, false);
  valid.forEach((g) => g.dispose());
  return merged;
}

/**
 * Create a translated BoxGeometry where Y spans [yMin, yMax].
 */
export function makeBox(w, h, d, x = 0, yMin = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, Math.max(0.05, h), d);
  g.translate(x, yMin + Math.max(0.05, h) / 2, z);
  return g;
}

/**
 * Create a vertical CylinderGeometry where Y spans [yMin, yMax].
 */
export function makeCylinder(rTop, rBot, h, segments = 32, x = 0, yMin = 0, z = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBot, Math.max(0.05, h), segments);
  g.translate(x, yMin + Math.max(0.05, h) / 2, z);
  return g;
}

/**
 * Extrude a 2D THREE.Shape vertically along +Y starting at yMin.
 */
export function extrudeVertical(shape, depth, yMin = 0, bevel = false) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.05, depth),
    bevelEnabled: bevel,
    bevelThickness: bevel ? 0.35 : 0,
    bevelSize: bevel ? 0.35 : 0,
    bevelSegments: bevel ? 2 : 1,
    curveSegments: 24,
  });
  // ExtrudeGeometry extrudes along +Z; rotate -90° around X so it extrudes along +Y
  g.rotateX(-Math.PI / 2);
  g.translate(0, yMin, 0);
  return g;
}

/**
 * Create a rounded rectangle THREE.Shape centered at (0,0).
 * Set clockwise = true when using as a hole inside another THREE.Shape!
 */
export function roundedRectShape(w, d, r = 1.2, clockwise = false) {
  const rr = Math.min(r, w / 2 - 0.05, d / 2 - 0.05);
  const s = clockwise ? new THREE.Path() : new THREE.Shape();
  const hw = w / 2;
  const hd = d / 2;
  if (!clockwise) {
    // Counter-clockwise (outer boundary)
    s.moveTo(-hw + rr, -hd);
    s.lineTo(hw - rr, -hd);
    s.quadraticCurveTo(hw, -hd, hw, -hd + rr);
    s.lineTo(hw, hd - rr);
    s.quadraticCurveTo(hw, hd, hw - rr, hd);
    s.lineTo(-hw + rr, hd);
    s.quadraticCurveTo(-hw, hd, -hw, hd - rr);
    s.lineTo(-hw, -hd + rr);
    s.quadraticCurveTo(-hw, -hd, -hw + rr, -hd);
  } else {
    // Clockwise (inner hole — ensures outward-facing side walls in ExtrudeGeometry!)
    s.moveTo(-hw + rr, -hd);
    s.quadraticCurveTo(-hw, -hd, -hw, -hd + rr);
    s.lineTo(-hw, hd - rr);
    s.quadraticCurveTo(-hw, hd, -hw + rr, hd);
    s.lineTo(hw - rr, hd);
    s.quadraticCurveTo(hw, hd, hw, hd - rr);
    s.lineTo(hw, -hd + rr);
    s.quadraticCurveTo(hw, -hd, hw - rr, -hd);
    s.lineTo(-hw + rr, -hd);
  }
  return s;
}

/**
 * Create a rectangular frame (outer W x D with centered inner cutout holeW x holeD).
 */
export function makeRectFrame(outerW, outerD, holeW, holeD, height, yMin = 0, cornerR = 1.0) {
  const shape = roundedRectShape(outerW, outerD, cornerR, false);
  const hw = Math.min(holeW, outerW - 0.8) / 2;
  const hd = Math.min(holeD, outerD - 0.8) / 2;
  // Clockwise hole winding for outward-facing inner walls
  const hole = new THREE.Path();
  hole.moveTo(-hw, -hd);
  hole.lineTo(-hw, hd);
  hole.lineTo(hw, hd);
  hole.lineTo(hw, -hd);
  hole.closePath();
  shape.holes.push(hole);
  return extrudeVertical(shape, height, yMin, false);
}

/**
 * Create a hollow ring/tube extruded vertically from yMin to yMin + height.
 */
export function makeRing(outerR, innerR, height, yMin = 0) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  if (innerR > 0.1 && innerR < outerR - 0.1) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return extrudeVertical(shape, height, yMin, false);
}

/**
 * Create a pill/stadium shape centered at (0,0) with width >= height.
 * Set clockwise = true when using as a hole inside another THREE.Shape!
 */
export function pillShape(width, height, clockwise = false) {
  const w = Math.max(width, height + 0.1);
  const r = height / 2;
  const straight = w - height;
  const hs = straight / 2;
  const s = clockwise ? new THREE.Path() : new THREE.Shape();
  if (!clockwise) {
    s.moveTo(-hs, -r);
    s.lineTo(hs, -r);
    s.absarc(hs, 0, r, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(-hs, r);
    s.absarc(-hs, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  } else {
    s.moveTo(-hs, -r);
    s.absarc(-hs, 0, r, -Math.PI / 2, Math.PI / 2, true);
    s.lineTo(hs, r);
    s.absarc(hs, 0, r, Math.PI / 2, -Math.PI / 2, true);
    s.lineTo(-hs, -r);
  }
  return s;
}

/**
 * Create a hollow pill bezel/frame (outer pill with CW inner pill hole).
 */
export function makePillFrame(innerW, innerH, borderW, height, yMin = 0) {
  const outerShape = pillShape(innerW + borderW * 2, innerH + borderW * 2, false);
  const innerHole = pillShape(innerW, innerH, true);
  outerShape.holes.push(innerHole);
  return extrudeVertical(outerShape, height, yMin, false);
}

/**
 * Etched rectangular graphic groove (isHostCutout) — cuts a crisp recessed panel line
 * into a flat Y = 0 faceplate so enclosures print face-down with zero supports.
 */
export function makeRectGroove(outerW, outerD, lineW = 1.05, depth = 0.6, radius = 1.4) {
  const innerW = Math.max(1.0, outerW - lineW * 2);
  const innerD = Math.max(1.0, outerD - lineW * 2);
  return makeRectFrame(outerW, outerD, innerW, innerD, depth + 0.5, -depth, radius);
}

/**
 * Etched circular graphic groove (isHostCutout) — crisp recessed ring on a flat Y = 0 plate.
 */
export function makeCircleGroove(outerR, lineW = 1.05, depth = 0.6, segs = 40) {
  const innerR = Math.max(0.5, outerR - lineW);
  return makeRing(outerR, innerR, depth + 0.5, -depth, segs);
}

/**
 * Etched pill/stadium graphic groove (isHostCutout) around USB-C / grommet openings.
 */
export function makePillGroove(innerW, innerH, borderW, lineW = 1.0, depth = 0.6) {
  const outerW = innerW + borderW * 2;
  const outerH = innerH + borderW * 2;
  const grooveInnerW = Math.max(innerW + 0.2, outerW - lineW * 2);
  const grooveInnerH = Math.max(innerH + 0.2, outerH - lineW * 2);
  const outerShape = pillShape(outerW, outerH, false);
  outerShape.holes.push(pillShape(grooveInnerW, grooveInnerH, true));
  return extrudeVertical(outerShape, depth + 0.5, -depth, false);
}

/**
 * Watertight 2-manifold tapered rounded-rectangle frustum (ideal for smooth DSA / Cherry keycap shells).
 * Bottom rests at yMin (botW × botD); top rests at yMin + height (topW × topD), optional Z shift & X tilt.
 */
export function makeTaperedRoundedBox(
  botW,
  botD,
  topW,
  topD,
  height,
  yMin = 0,
  radius = 1.6,
  topOffsetZ = 0,
  topTiltRad = 0,
  cornerSegs = 5
) {
  const sampleRing = (w, d, r) => {
    const hw = Math.max(0.2, w / 2);
    const hd = Math.max(0.2, d / 2);
    const cr = Math.min(Math.max(0.05, r), hw * 0.9, hd * 0.9);
    const pts = [];
    // 4 corners in CCW order when viewed from +Y:
    // Front-Right (+x, +z) -> Back-Right (+x, -z) -> Back-Left (-x, -z) -> Front-Left (-x, +z)
    const corners = [
      { cx: hw - cr, cz: hd - cr, a0: -Math.PI / 2, a1: 0 },
      { cx: hw - cr, cz: -(hd - cr), a0: 0, a1: Math.PI / 2 },
      { cx: -(hw - cr), cz: -(hd - cr), a0: Math.PI / 2, a1: Math.PI },
      { cx: -(hw - cr), cz: hd - cr, a0: Math.PI, a1: (3 * Math.PI) / 2 },
    ];
    for (const c of corners) {
      for (let s = 0; s <= cornerSegs; s++) {
        const a = c.a0 + (s / cornerSegs) * (c.a1 - c.a0);
        pts.push([c.cx + Math.cos(a) * cr, c.cz - Math.sin(a) * cr]);
      }
    }
    return pts;
  };

  const botRing = sampleRing(botW, botD, radius);
  const topRing = sampleRing(topW, topD, Math.max(0.2, radius * 0.78));
  const n = botRing.length;
  const yTop = yMin + height;

  const botPts = botRing.map(([x, z]) => [x, yMin, z]);
  const topPts = topRing.map(([x, z]) => [
    x,
    yTop - z * Math.sin(topTiltRad),
    z * Math.cos(topTiltRad) + topOffsetZ,
  ]);
  const bc = [0, yMin, 0];
  const tc = [0, yTop, topOffsetZ];

  const pos = [];
  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // Outward side quad
    pushTri(botPts[i], botPts[j], topPts[j]);
    pushTri(botPts[i], topPts[j], topPts[i]);
    // Top cap (+Y outward)
    pushTri(tc, topPts[i], topPts[j]);
    // Bottom cap (-Y outward)
    pushTri(bc, botPts[j], botPts[i]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared geometry helper bundle exposed to the Live Editable Code View.
 */
export const GEOMETRY_HELPERS = {
  normalizeGeometry,
  mergeNormalized,
  makeBox,
  makeCylinder,
  extrudeVertical,
  roundedRectShape,
  makeRectFrame,
  makeRing,
  pillShape,
  makePillFrame,
  makeRectGroove,
  makeCircleGroove,
  makePillGroove,
  makeTaperedRoundedBox,
};

/**
 * Universal Vertex-Normal Offset: v' = v + n * tolerance_mm.
 * Computes averaged smooth normals per welded vertex position so hard-edged boxes
 * expand uniformly outward without splitting seams!
 */
export function applyVertexNormalOffset(geometry, toleranceMm) {
  if (!toleranceMm || Math.abs(toleranceMm) < 1e-5) return geometry.clone();

  const g = normalizeGeometry(geometry);
  const pos = g.attributes.position;
  const norm = g.attributes.normal;
  const map = new Map();

  const quant = (v) => Math.round(v * 1000);
  const keyOf = (i) => `${quant(pos.getX(i))}_${quant(pos.getY(i))}_${quant(pos.getZ(i))}`;

  // Accumulate unique face normals per vertex position
  for (let i = 0; i < pos.count; i++) {
    const key = keyOf(i);
    let acc = map.get(key);
    if (!acc) {
      acc = { nx: 0, ny: 0, nz: 0, seen: new Set() };
      map.set(key, acc);
    }
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const nKey = `${Math.round(nx * 100)}_${Math.round(ny * 100)}_${Math.round(nz * 100)}`;
    if (!acc.seen.has(nKey)) {
      acc.seen.add(nKey);
      acc.nx += nx;
      acc.ny += ny;
      acc.nz += nz;
    }
  }

  // Offset each vertex along its averaged normal
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const acc = map.get(keyOf(i));
    v.set(acc.nx, acc.ny, acc.nz);
    const len = v.length();
    if (len > 1e-5) {
      // Scale factor compensates slightly for corner beveling so faces move by ~toleranceMm
      const scale = toleranceMm / Math.max(0.577, len / Math.max(1, acc.seen.size));
      v.normalize().multiplyScalar(Math.min(toleranceMm * 1.45, scale));
      pos.setXYZ(i, pos.getX(i) + v.x, pos.getY(i) + v.y, pos.getZ(i) + v.z);
    }
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * Create an optional Sub-Cutout (Add Hole) geometry attached to a Bool cutout.
 */
export function createSubHoleGeometry(type, diameter = 4.0, length = 10.0, depth = 40.0) {
  if (!type || type === 'none') return null;
  if (type === 'round') {
    return makeCylinder(diameter / 2, diameter / 2, depth, 28, 0, -depth / 2, 0);
  }
  if (type === 'slot') {
    const shape = pillShape(Math.max(length, diameter + 0.5), diameter);
    return extrudeVertical(shape, depth, -depth / 2, false);
  }
  return null;
}
