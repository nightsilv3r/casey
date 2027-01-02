import * as THREE from 'three';
import { csgIntersect, csgSubtract, csgUnion } from './csg-engine.js';
import { getFilamentColor } from './state.js';
import {
  extrudeVertical,
  makeBox,
  makeCylinder,
  makeRing,
  makeTaperedRoundedBox,
  mergeNormalized,
  roundedRectShape,
} from './geometry-utils.js';

function csgUnionGeos(geos) {
  return csgUnion(geos);
}

function subtractHostCavities(baseGeo, cavityGeos) {
  return csgSubtract(baseGeo, cavityGeos);
}

const MAGNET_PRESETS = {
  '3x2': { dia: 3.0, height: 2.0 },
  '4x2': { dia: 4.0, height: 2.0 },
  '5x2': { dia: 5.0, height: 2.0 },
  '6x2': { dia: 6.0, height: 2.0 },
  '6x3': { dia: 6.0, height: 3.0 },
  '8x3': { dia: 8.0, height: 3.0 },
  '10x3': { dia: 10.0, height: 3.0 },
};

const SCREW_PRESETS = {
  m2: { tapR: 0.9, clearR: 1.15, outerR: 3.1, headDia: 4.2, headDepth: 2.0 },
  m2_5: { tapR: 1.15, clearR: 1.4, outerR: 3.6, headDia: 5.0, headDepth: 2.4 },
  m3: { tapR: 1.45, clearR: 1.7, outerR: 4.2, headDia: 6.0, headDepth: 2.8 },
  m4: { tapR: 1.9, clearR: 2.25, outerR: 5.1, headDia: 7.6, headDepth: 3.6 },
};

function getHostMagnetSpec(host) {
  const p = MAGNET_PRESETS[host.magnetPreset || '6x3'] || MAGNET_PRESETS['6x3'];
  // Open push-in: snug +0.2 mm dia (+0.10 mm R) press-fit.
  // Embedded print-over: looser +0.5 mm dia (+0.25 mm R) drop-in fit so the magnet lays in safely mid-print without pressing on the build plate!
  const radialClearance = host.magnetEmbed ? 0.25 : 0.1;
  const pocketR = p.dia / 2 + radialClearance;
  const outerR = pocketR + 1.5;
  const pocketH = p.height + 0.2;
  return { pocketR, outerR, pocketH };
}

function getHostScrewSpec(host) {
  const p = SCREW_PRESETS[host.screwPreset || 'm3'] || SCREW_PRESETS.m3;
  const counterbore = host.screwCounterbore ?? true;
  const headDia = Math.max(p.clearR * 2 + 0.4, host.screwHeadDia ?? p.headDia);
  const headR = headDia / 2;
  const headDepth = Math.max(0.5, host.screwHeadDepth ?? p.headDepth);
  const outerR = counterbore ? Math.max(p.outerR, headR + 1.1) : p.outerR;
  return { tapR: p.tapR, clearR: p.clearR, outerR, counterbore, headR, headDepth };
}

/**
 * Build the exact negative cavity cylinder for a Top Shell or Bottom connection boss.
 * Screws ALWAYS enter from the thinner lid side:
 *  - High Walls On = Bottom Tub  -> screws enter from TOP of Deckel (through-bore + top counterbore) into blind Bottom Tub pilot holes.
 *  - High Walls On = Top Shell / Sphere Dome -> screws enter from BOTTOM plate (through-bore + bottom counterbore) into blind Top Shell pilot holes.
 */
function buildTopConnectorCavity(type, x, z, yTop, yBottom, host, surfaceTopY = 0) {
  const totalH = Math.max(3.5, yTop - yBottom);
  if (type === 'magnets') {
    const { pocketR, pocketH } = getHostMagnetSpec(host);
    if (host.magnetEmbed) {
      // Full pocketH (magnetHeight + 0.2 mm = 1 full layer nozzle clearance) sealed under a 0.4 mm (2-layer) bridge skin!
      const h = Math.min(pocketH, Math.max(1.2, totalH - 0.8));
      return makeCylinder(pocketR, pocketR, h, 24, x, yBottom + 0.4, z);
    }
    const h = Math.min(pocketH, totalH - 1.0);
    return makeCylinder(pocketR, pocketR, h + 1.0, 24, x, yBottom - 1.0, z);
  }
  if (type === 'screws') {
    const wallsOnBottom = (host.wallsOn || 'bottom') === 'bottom' && host.shape !== 'sphere';
    const { tapR, clearR, counterbore, headR, headDepth } = getHostScrewSpec(host);
    if (wallsOnBottom) {
      // Deckel is the thin lid: full clearance through-bore + top-side screw-head counterbore!
      const boreH = Math.max(totalH + 2.0, surfaceTopY - yBottom + 3.0);
      const bore = makeCylinder(clearR, clearR, boreH, 24, x, yBottom - 1.0, z);
      if (!counterbore) return bore;
      const cb = makeCylinder(headR, headR, headDepth + 2.0, 24, x, surfaceTopY - headDepth, z);
      return csgUnionGeos([bore, cb]);
    }
    // Top Shell has the high walls: blind self-tapping pilot hole upward from yBottom (top stays clean!)
    const pilotH = Math.min(totalH, 10.0);
    return makeCylinder(tapR, tapR, pilotH + 1.0, 24, x, yBottom - 1.0, z);
  }
  return null;
}

function buildBottomConnectorCavity(type, x, z, yBase, host) {
  if (type === 'magnets') {
    const { pocketR, pocketH } = getHostMagnetSpec(host);
    if (host.magnetEmbed) {
      // Sealed internal cavity under a 0.4 mm (2-layer) print-over bridge roof!
      return makeCylinder(pocketR, pocketR, pocketH, 24, x, yBase, z);
    }
    // Leaves solid bottom plate floor below yBase, cleanly carves out any lip inside the pocket
    return makeCylinder(pocketR, pocketR, pocketH + 3.0, 24, x, yBase, z);
  }
  if (type === 'screws') {
    // Called when Bottom Part is the thin lid (High Walls On = Top Shell or Sphere Dome):
    // full clearance through-bore + bottom-side screw-head counterbore!
    const { clearR, counterbore, headR, headDepth } = getHostScrewSpec(host);
    const bore = makeCylinder(clearR, clearR, 12.0, 24, x, yBase - 4.0, z);
    if (!counterbore) return bore;
    const cb = makeCylinder(headR, headR, headDepth + 1.0, 24, x, -1.0, z);
    return csgUnionGeos([bore, cb]);
  }
  return null;
}

export const GAMEPAD_PRESETS = {
  snes: { name: 'SNES', width: 144, depth: 62, defaultDepth: 18 },
  nes: { name: 'NES', width: 123, depth: 53, defaultDepth: 18 },
  psx: { name: 'PSX', width: 155, depth: 95, defaultDepth: 22 },
  n64: { name: 'N64', width: 160, depth: 150, defaultDepth: 22 },
  gameboy: { name: 'Game Boy', width: 90, depth: 148, defaultDepth: 24 },
};

/**
 * Exact 2D tangent capsule connecting circle (x0, y0, r0) to circle (x1, y1, r1) in THREE.Shape XY coords
 * (where +X -> +X and +Y -> -Z after extrudeVertical's -PI/2 X rotation).
 */
function makeTaperedCapsuleShape(x0, y0, r0, x1, y1, r1) {
  const shape = new THREE.Shape();
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const safeR0 = Math.max(1.2, r0);
  const safeR1 = Math.max(1.2, r1);
  if (dist < Math.abs(safeR0 - safeR1) + 0.2) {
    const r = Math.max(safeR0, safeR1);
    shape.absarc(x0, y0, r, 0, Math.PI * 2, false);
    return shape;
  }
  const baseAng = Math.atan2(dy, dx);
  const cosA = THREE.MathUtils.clamp((safeR0 - safeR1) / dist, -0.98, 0.98);
  const alpha = Math.acos(cosA);
  shape.absarc(x0, y0, safeR0, baseAng + alpha, baseAng + Math.PI * 2 - alpha, false);
  shape.absarc(x1, y1, safeR1, baseAng - alpha, baseAng + alpha, false);
  shape.closePath();
  return shape;
}

const GAMEPAD_GEO_CACHE = new Map();
function getCachedGamepadGeo(key, builderFn) {
  const hit = GAMEPAD_GEO_CACHE.get(key);
  if (hit) return hit.clone();
  const geo = builderFn();
  if (GAMEPAD_GEO_CACHE.size > 80) {
    const firstKey = GAMEPAD_GEO_CACHE.keys().next().value;
    GAMEPAD_GEO_CACHE.get(firstKey)?.dispose();
    GAMEPAD_GEO_CACHE.delete(firstKey);
  }
  GAMEPAD_GEO_CACHE.set(key, geo);
  return geo.clone();
}

/**
 * Exact 2D SNES dogbone THREE.Shape (zero CSG unions needed, < 0.4 ms!).
 */
function makeSnesShape(scale, inset) {
  const cx = 41 * scale;
  const r = Math.max(3, 31 * scale - inset);
  const bh = Math.min(r - 0.3, Math.max(2, 26 * scale - inset));
  const alpha = Math.asin(THREE.MathUtils.clamp(bh / r, 0.05, 0.98));
  const shape = new THREE.Shape();
  shape.absarc(cx, 0, r, -(Math.PI - alpha), Math.PI - alpha, false);
  shape.absarc(-cx, 0, r, alpha, Math.PI * 2 - alpha, false);
  shape.closePath();
  return shape;
}

function getGamepadScales(host) {
  const base = THREE.MathUtils.clamp(host.gamepadScale ?? 100, 50, 150) / 100;
  if ((host.gamepadStyle || 'snes') === 'gameboy') {
    const sx = THREE.MathUtils.clamp(host.gamepadScaleX ?? host.gamepadScale ?? 100, 50, 160) / 100;
    const sy = THREE.MathUtils.clamp(host.gamepadScaleY ?? host.gamepadScale ?? 100, 50, 160) / 100;
    return { sx, sy };
  }
  return { sx: base, sy: base };
}

/**
 * Exact 2D Original Game Boy (DMG-01, 90 × 148 mm) THREE.Shape with iconic sweeping
 * bottom-right corner radius (~22 mm) and crisp rounded corners on the other 3 sides.
 * Supports independent X (width) and Y (length) scaling!
 */
function makeGameboyShape(scaleX, scaleY, inset) {
  const hw = Math.max(6, (90 * scaleX) / 2 - inset);
  const hd = Math.max(8, (148 * scaleY) / 2 - inset);
  const rScale = Math.min(scaleX, scaleY);
  const r = Math.max(0.6, Math.min(5.0 * rScale - inset, hw - 1, hd - 1));
  const rBR = Math.max(r, Math.min(22.0 * rScale - inset, hw - 1, hd - 1));
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - rBR, -hd);
  shape.absarc(hw - rBR, -hd + rBR, rBR, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hd - r);
  shape.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hd);
  shape.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hd + r);
  shape.absarc(-hw + r, -hd + r, r, Math.PI, (3 * Math.PI) / 2, false);
  shape.closePath();
  return shape;
}

/**
 * Build a watertight solid vertical prism matching the exact original retro controller silhouette
 * ('snes' | 'nes' | 'psx' | 'n64' | 'gameboy') shrunk inward uniformly by `inset` mm.
 * Top sits at yMin + height; bottom sits at yMin. Cached for instant 60 FPS slider responsiveness!
 */
function buildGamepadSolid(style, scale, inset, height, yMin, scaleY = scale) {
  const s = Math.max(0.4, scale);
  const sy = Math.max(0.4, scaleY ?? scale);
  const ins = Math.max(0, inset);
  const h = Math.max(0.4, height);
  const key = `solid|${style}|${s.toFixed(3)}|${sy.toFixed(3)}|${ins.toFixed(2)}|${h.toFixed(2)}`;

  const baseGeo = getCachedGamepadGeo(key, () => {
    if (style === 'nes') {
      const w = Math.max(8, 123 * s - ins * 2);
      const d = Math.max(8, 53 * s - ins * 2);
      const cr = Math.max(0.6, 3.5 * s - ins);
      return extrudeVertical(roundedRectShape(w, d, cr), h, 0, false);
    }

    if (style === 'snes') {
      return extrudeVertical(makeSnesShape(s, ins), h, 0, false);
    }

    if (style === 'gameboy') {
      return extrudeVertical(makeGameboyShape(s, sy, ins), h, 0, false);
    }

    if (style === 'psx') {
      // Iconic PlayStation 1 (155 × 95 mm): dual circular face lobes + center bridge + angled twin grips
      const lobeR = Math.max(3, 28 * s - ins);
      const lobeX = 44 * s;
      const lobeZ = -16 * s;
      const leftLobe = makeCylinder(lobeR, lobeR, h, 24, -lobeX, 0, lobeZ);
      const rightLobe = makeCylinder(lobeR, lobeR, h, 24, lobeX, 0, lobeZ);
      const bridge = makeBox(lobeX * 2, h, Math.max(4, 42 * s - ins * 2), 0, 0, lobeZ);
      const gripL = extrudeVertical(
        makeTaperedCapsuleShape(-46 * s, 14 * s, 24 * s - ins, -61 * s, -32 * s, 15.5 * s - ins),
        h,
        0,
        false
      );
      const gripR = extrudeVertical(
        makeTaperedCapsuleShape(46 * s, 14 * s, 24 * s - ins, 61 * s, -32 * s, 15.5 * s - ins),
        h,
        0,
        false
      );
      return csgUnionGeos([leftLobe, rightLobe, bridge, gripL, gripR]);
    }

    // N64 Trident (160 × 150 mm): curved upper body + left, center, and right ergonomic prongs
    const shoulderR = Math.max(3, 28 * s - ins);
    const crownR = Math.max(3, 34 * s - ins);
    const leftShoulder = makeCylinder(shoulderR, shoulderR, h, 22, -52 * s, 0, -36 * s);
    const rightShoulder = makeCylinder(shoulderR, shoulderR, h, 22, 52 * s, 0, -36 * s);
    const crown = makeCylinder(crownR, crownR, h, 24, 0, 0, -40 * s);
    const upperBridge = extrudeVertical(
      makeTaperedCapsuleShape(-52 * s, 36 * s, 26 * s - ins, 52 * s, 36 * s, 26 * s - ins),
      h,
      0,
      false
    );
    const leftProng = extrudeVertical(
      makeTaperedCapsuleShape(-56 * s, 28 * s, 18 * s - ins, -64 * s, -36 * s, 13.5 * s - ins),
      h,
      0,
      false
    );
    const rightProng = extrudeVertical(
      makeTaperedCapsuleShape(56 * s, 28 * s, 18 * s - ins, 64 * s, -36 * s, 13.5 * s - ins),
      h,
      0,
      false
    );
    const centerProng = extrudeVertical(
      makeTaperedCapsuleShape(0, 22 * s, 21 * s - ins, 0, -58 * s, 15.5 * s - ins),
      h,
      0,
      false
    );
    return csgUnionGeos([
      leftShoulder,
      rightShoulder,
      crown,
      upperBridge,
      leftProng,
      rightProng,
      centerProng,
    ]);
  });

  if (Math.abs(yMin) > 1e-5) baseGeo.translate(0, yMin, 0);
  return baseGeo;
}

/**
 * Compute the ergonomic bottom bevel height for a given solid height.
 */
function getGamepadErgonomicBevelH(height) {
  const h = Math.max(1.0, height);
  return Math.min(5.2, Math.max(2.2, h * 0.4), Math.max(0.5, h - 0.5));
}

/**
 * Build a smoothly contoured Ergonomic Bottom solid (cached for instant slider updates!).
 * Optional `extraInset` + `bevelHOverride` let hollow inner cavities mirror the exact outer bevel
 * so walls and bottom floor stay solidly connected at full wall thickness everywhere.
 */
function buildGamepadErgonomicSolid(style, scale, height, yMin, extraInset = 0, bevelHOverride = null, scaleY = scale) {
  const s = Math.max(0.4, scale);
  const sy = Math.max(0.4, scaleY ?? scale);
  const h = Math.max(1.0, height);
  const extra = Math.max(0, extraInset);
  const bevelH = bevelHOverride != null
    ? Math.min(bevelHOverride, Math.max(0.5, h - 0.5))
    : getGamepadErgonomicBevelH(h);
  const key = `ergo|${style}|${s.toFixed(3)}|${sy.toFixed(3)}|${h.toFixed(2)}|${extra.toFixed(2)}|${bevelH.toFixed(2)}`;

  const baseGeo = getCachedGamepadGeo(key, () => {
    const steps = [
      { fracY: 0.0, ins: 4.4 },
      { fracY: 0.34, ins: 2.1 },
      { fracY: 0.68, ins: 0.7 },
      { fracY: 1.0, ins: 0.0 },
    ];
    const slices = [];
    for (let i = 0; i < steps.length - 1; i++) {
      const y0 = steps[i].fracY * bevelH;
      const y1 = steps[i + 1].fracY * bevelH;
      slices.push(buildGamepadSolid(style, s, steps[i].ins + extra, y1 - y0 + 0.15, y0, sy));
    }
    const upperH = Math.max(0.5, h - bevelH);
    slices.push(buildGamepadSolid(style, s, extra, upperH + 0.15, bevelH - 0.15, sy));
    return csgUnionGeos(slices);
  });

  if (Math.abs(yMin) > 1e-5) baseGeo.translate(0, yMin, 0);
  return baseGeo;
}

/**
 * Fast 2D point-in-gamepad test (in XZ plane) for crisp contour-clipped grid overlays.
 */
function isInsideGamepad2D(x, z, style, scale, inset = 0, scaleY = scale) {
  const s = Math.max(0.4, scale);
  const sy = Math.max(0.4, scaleY ?? scale);
  const ins = Math.max(0, inset);
  const inCircle = (cx, cz, r) => Math.hypot(x - cx, z - cz) <= Math.max(0.5, r);
  const inCapsule = (x0, z0, r0, x1, z1, r1) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const lenSq = Math.max(1e-6, dx * dx + dz * dz);
    const t = THREE.MathUtils.clamp(((x - x0) * dx + (z - z0) * dz) / lenSq, 0, 1);
    const px = x0 + t * dx;
    const pz = z0 + t * dz;
    const r = Math.max(0.5, r0 + (r1 - r0) * t);
    return Math.hypot(x - px, z - pz) <= r;
  };

  if (style === 'nes') {
    const hw = Math.max(4, (123 * s) / 2 - ins);
    const hd = Math.max(4, (53 * s) / 2 - ins);
    return Math.abs(x) <= hw && Math.abs(z) <= hd;
  }
  if (style === 'snes') {
    const cx = 41 * s;
    const r = 31 * s - ins;
    const bh = 26 * s - ins;
    return inCircle(-cx, 0, r) || inCircle(cx, 0, r) || (Math.abs(x) <= cx && Math.abs(z) <= bh);
  }
  if (style === 'gameboy') {
    const hw = Math.max(6, (90 * s) / 2 - ins);
    const hd = Math.max(8, (148 * sy) / 2 - ins);
    if (Math.abs(x) > hw || Math.abs(z) > hd) return false;
    const rScale = Math.min(s, sy);
    const r = Math.max(0.6, Math.min(5.0 * rScale - ins, hw - 1, hd - 1));
    const rBR = Math.max(r, Math.min(22.0 * rScale - ins, hw - 1, hd - 1));
    if (x > hw - rBR && z > hd - rBR) return Math.hypot(x - (hw - rBR), z - (hd - rBR)) <= rBR;
    if (x > hw - r && z < -hd + r) return Math.hypot(x - (hw - r), z - (-hd + r)) <= r;
    if (x < -hw + r && z < -hd + r) return Math.hypot(x - (-hw + r), z - (-hd + r)) <= r;
    if (x < -hw + r && z > hd - r) return Math.hypot(x - (-hw + r), z - (hd - r)) <= r;
    return true;
  }
  if (style === 'psx') {
    const lobeR = 28 * s - ins;
    const lobeX = 44 * s;
    const lobeZ = -16 * s;
    return (
      inCircle(-lobeX, lobeZ, lobeR) ||
      inCircle(lobeX, lobeZ, lobeR) ||
      (Math.abs(x) <= lobeX && Math.abs(z - lobeZ) <= 21 * s - ins) ||
      inCapsule(-46 * s, -14 * s, 24 * s - ins, -61 * s, 32 * s, 15.5 * s - ins) ||
      inCapsule(46 * s, -14 * s, 24 * s - ins, 61 * s, 32 * s, 15.5 * s - ins)
    );
  }
  // N64
  return (
    inCircle(-52 * s, -36 * s, 28 * s - ins) ||
    inCircle(52 * s, -36 * s, 28 * s - ins) ||
    inCircle(0, -40 * s, 34 * s - ins) ||
    inCapsule(-52 * s, -36 * s, 26 * s - ins, 52 * s, -36 * s, 26 * s - ins) ||
    inCapsule(-56 * s, -28 * s, 18 * s - ins, -64 * s, 36 * s, 13.5 * s - ins) ||
    inCapsule(56 * s, -28 * s, 18 * s - ins, 64 * s, 36 * s, 13.5 * s - ins) ||
    inCapsule(0, -22 * s, 21 * s - ins, 0, 58 * s, 15.5 * s - ins)
  );
}

/**
 * Compute physical dimensions (mm) of the host surface from U grid units + design tokens.
 */
export function getHostDimensions(host, tokens) {
  if (host.shape === 'gamepad') {
    const preset = GAMEPAD_PRESETS[host.gamepadStyle || 'snes'] || GAMEPAD_PRESETS.snes;
    const { sx, sy } = getGamepadScales(host);
    const width = preset.width * sx;
    const depth = preset.depth * sy;
    const radius = Math.max(width, depth) / 2;
    const cubeHeight = host.depth ?? preset.defaultDepth;
    return { width, depth, radius, cubeHeight };
  }
  const u = tokens.unitMm;
  const gap = Math.max(0, tokens.gapMm ?? 0);
  const margin = tokens.marginMm;
  const cols = Math.max(1, host.cols);
  const rows = Math.max(1, host.rows);
  const heightU = Math.max(1, host.heightU ?? 3);
  const diaU = Math.max(1, host.diameterU ?? 5);
  const width = cols * u + Math.max(0, cols - 1) * gap + margin * 2;
  const depth = rows * u + Math.max(0, rows - 1) * gap + margin * 2;
  const cubeHeight = heightU * u + Math.max(0, heightU - 1) * gap + margin * 2;
  const radius = (diaU * u + Math.max(0, diaU - 1) * gap) / 2 + margin;
  return { width, depth, radius, cubeHeight };
}

/**
 * Compute Sphere cut plane Y and base radius from sphereHeightPct (30..100%).
 * 50% = exact Half-Sphere (flatY = 0), 100% = Full Sphere (flatY = -radius).
 */
function getSphereCutSpec(host, radius) {
  const pct = THREE.MathUtils.clamp(host.sphereHeightPct ?? 50, 25, 100);
  const flatY = radius - (pct / 100) * (2 * radius);
  const isDomeOnly = pct <= 50.5;
  const domeFloorY = isDomeOnly ? Math.max(0, flatY) : 0;
  const baseR = Math.sqrt(Math.max(4, radius * radius - domeFloorY * domeFloorY));
  return { pct, flatY, isDomeOnly, domeFloorY, baseR };
}

/**
 * Compute Sphere Dome mating lip & groove geometry so Top Dome and Bottom Part
 * share exact radial dimensions and clearance in both 'bottom' and 'top' lip modes.
 */
function getSphereLipSpec(host, radius, clampedWall) {
  const { isDomeOnly, domeFloorY, baseR } = getSphereCutSpec(host, radius);
  const clearance = THREE.MathUtils.clamp(host.lidClearance ?? 0.45, 0.05, 2.0);
  const innerR = Math.max(4, radius - clampedWall);
  const innerBaseR = Math.sqrt(Math.max(4, innerR * innerR - domeFloorY * domeFloorY));
  const lipOnTop = (host.sphereLipOn || 'bottom') === 'top';
  const lipOuterR = Math.max(3, innerBaseR - clearance);
  const lipThick = Math.max(1.2, Math.min(1.6, clampedWall * 0.55));
  const lipInnerR = Math.max(1.5, lipOuterR - lipThick);
  const grooveOuterR = Math.min(baseR - 1.0, lipOuterR + clearance);
  const grooveInnerR = Math.max(1.2, lipInnerR - clearance);
  const lipH = isDomeOnly && lipOnTop ? 1.2 : 2.6;
  const grooveDepth = 1.4;
  return {
    lipOnTop,
    isDomeOnly,
    domeFloorY,
    baseR,
    innerR,
    innerBaseR,
    clearance,
    lipOuterR,
    lipInnerR,
    grooveOuterR,
    grooveInnerR,
    lipH,
    grooveDepth,
  };
}

/**
 * Compute auto-scaling 2D (x, z) positions for the 4 internal connection bosses
 * so BOTH Top Shell and Bottom Part bosses align concentrically AND stay strictly
 * inside the mating alignment lip (never colliding with the outer tub walls!).
 */
function getScalingConnectorPositions(host, tokens, bossOuterR) {
  const { width, depth, radius } = getHostDimensions(host, tokens);
  const wall = Math.max(1.2, host.wall);
  const clearance = THREE.MathUtils.clamp(host.lidClearance ?? 0.45, 0.05, 2.0);

  const shiftX = Number(host.bossShiftX ?? 0);
  const shiftY = Number(host.bossShiftY ?? 0);

  if (host.shape === 'gamepad') {
    const style = host.gamepadStyle || 'snes';
    const { sx: s, sy } = getGamepadScales(host);
    const clampedWall = Math.min(wall, 6.0);
    const pad = clampedWall + clearance + bossOuterR;
    let pts;
    if (style === 'nes') {
      const bx = Math.max(6, (123 * s) / 2 - pad);
      const bz = Math.max(6, (53 * s) / 2 - pad);
      pts = [
        [-bx, -bz],
        [bx, -bz],
        [-bx, bz],
        [bx, bz],
      ];
    } else if (style === 'snes') {
      // Positioned on the 4 center-bridge corners so BOTH left/right discs (D-Pad/ABXY) AND L/R curved shoulders stay 100% clear!
      const bx = 20 * s;
      const bz = Math.max(6, 26 * s - pad);
      pts = [
        [-bx, -bz],
        [bx, -bz],
        [-bx, bz],
        [bx, bz],
      ];
    } else if (style === 'gameboy') {
      // Original DMG-01: 3 tight corners + bottom-right boss tucked cleanly inside the sweeping 22 mm curve!
      const hw = (90 * s) / 2;
      const hd = (148 * sy) / 2;
      const bx = Math.max(6, hw - pad);
      const bz = Math.max(8, hd - pad);
      const rBR = 22.0 * Math.min(s, sy);
      const innerR = Math.max(2, rBR - clampedWall - clearance);
      const dDiag = Math.max(0, innerR - bossOuterR) * Math.SQRT1_2;
      const brX = Math.min(bx, hw - rBR + dDiag);
      const brZ = Math.min(bz, hd - rBR + dDiag);
      pts = [
        [-bx, -bz],
        [bx, -bz],
        [-bx, bz],
        [brX, brZ],
      ];
    } else if (style === 'psx') {
      // Top center bridge (clear of L1/R1 shoulders & D-Pad/ABXY) + bottom palm grip tips!
      const topZ = -16 * s - Math.max(6, 21 * s - pad);
      pts = [
        [-18 * s, topZ],
        [18 * s, topZ],
        [-60.5 * s, 31.5 * s],
        [60.5 * s, 31.5 * s],
      ];
    } else {
      // N64: top crown shoulders + very tips of all 3 prongs!
      const topZ = -36 * s - Math.max(6, 28 * s - pad);
      pts = [
        [-52 * s, topZ],
        [52 * s, topZ],
        [-64 * s, 35.5 * s],
        [64 * s, 35.5 * s],
        [0, 57.5 * s],
      ];
    }
    return pts.map(([x, z]) => [
      x === 0 ? 0 : Math.sign(x) * Math.max(bossOuterR + 1, Math.abs(x) + shiftX),
      z + shiftY,
    ]);
  }

  if (host.shape === 'square' || host.shape === 'cube') {
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const cr = host.shape === 'square' ? Math.max(0.2, host.cornerRadius ?? 3.5) : 2.0;
    const innerCR = Math.max(0.5, cr - clampedWall);
    const cornerPull = Math.max(0, innerCR - bossOuterR) * 0.32;
    const maxBx = Math.max(0, width / 2 - clampedWall - clearance - bossOuterR - cornerPull);
    const maxBz = Math.max(0, depth / 2 - clampedWall - clearance - bossOuterR - cornerPull);
    const bx = THREE.MathUtils.clamp(maxBx + shiftX, bossOuterR + 1, maxBx);
    const bzTop = THREE.MathUtils.clamp(-maxBz + shiftY, -maxBz, maxBz - bossOuterR * 2);
    const bzBot = THREE.MathUtils.clamp(maxBz + shiftY, -maxBz + bossOuterR * 2, maxBz);
    return [
      [-bx, bzTop],
      [bx, bzTop],
      [-bx, bzBot],
      [bx, bzBot],
    ];
  }

  // Circle & Sphere: 4 radial positions at configurable angle & inset tucked inside the inner wall
  const clampedWall = host.shape === 'sphere' ? Math.min(wall, radius / 4) : Math.min(wall, radius / 3);
  const extraInset = Math.max(0, Number(host.bossInsetMm ?? 0));
  const baseAngle = Number(host.bossAngleDeg ?? 45);
  let rInner;
  if (host.shape === 'sphere') {
    const lipSpec = getSphereLipSpec(host, radius, clampedWall);
    rInner = Math.max(bossOuterR + 1, lipSpec.innerBaseR - clearance - bossOuterR - extraInset);
  } else {
    rInner = Math.max(bossOuterR + 1, radius - clampedWall - clearance - bossOuterR - extraInset);
  }
  return [0, 90, 180, 270].map((offset) => {
    const rad = THREE.MathUtils.degToRad(baseAngle + offset);
    return [Math.cos(rad) * rInner, Math.sin(rad) * rInner];
  });
}

/**
 * Build a single Deckel (top-shell) internal connection boss extending downward from yTop to yBottom.
 * Core (magnet pocket or screw bore) stays fixed-precision while the column stretches with depth!
 */
/**
 * Build a solid Deckel connection boss column (extending slightly +0.2mm into top plate for watertight CSG union).
 * The magnet pocket or screw bore is cleanly carved out afterward by subtractHostCavities!
 */
function buildTopConnectorBoss(type, x, z, yTop, yBottom, host) {
  const totalH = Math.max(3.5, yTop - yBottom) + 0.25;
  if (type === 'magnets') {
    const { outerR } = getHostMagnetSpec(host);
    return makeCylinder(outerR, outerR, totalH, 24, x, yBottom, z);
  }
  if (type === 'screws') {
    const { outerR } = getHostScrewSpec(host);
    return makeCylinder(outerR, outerR, totalH, 24, x, yBottom, z);
  }
  return null;
}

/**
 * Build a solid Bottom-Part connection boss (sunk 0.2mm into bottom plate for watertight CSG union).
 * Its magnet pocket or screw through-bore is carved cleanly by subtractHostCavities!
 */
function buildBottomConnectorBoss(type, x, z, yBase, host) {
  if (type === 'magnets') {
    const { outerR, pocketH } = getHostMagnetSpec(host);
    const roofExtra = host.magnetEmbed ? 0.4 : 0;
    return makeCylinder(outerR, outerR, pocketH + roofExtra + 0.25, 24, x, yBase - 0.25, z);
  }
  if (type === 'screws') {
    const { outerR } = getHostScrewSpec(host);
    return makeCylinder(outerR, outerR, 3.85, 24, x, yBase - 0.25, z);
  }
  return null;
}

/**
 * Watertight hollow Upper Dome / Hemisphere (Deckel) via LatheGeometry (closed pole at r = 0).
 * Starts at Y = domeFloorY (0 for Half-Sphere+, or higher for low-profile domes) up to Y = +radius.
 */
function buildHollowUpperHemisphere(radius, wall, domeFloorY = 0, lipOpts = null) {
  const innerR = Math.max(4, radius - wall);
  const startA = Math.asin(THREE.MathUtils.clamp(domeFloorY / radius, 0, 0.85));
  const withLip = Boolean(lipOpts?.withLip);
  const shelfH = withLip ? Math.min(1.6, Math.max(0.4, (innerR - domeFloorY) * 0.35)) : 0;
  const innerFloorY = domeFloorY + shelfH;
  const innerStartA = Math.asin(THREE.MathUtils.clamp(innerFloorY / innerR, 0, 0.92));
  const segs = 24;
  const pts = [];

  for (let i = 0; i <= segs; i++) {
    const a = startA + (i / segs) * (Math.PI / 2 - startA);
    const r = i === segs ? 0 : Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    pts.push(new THREE.Vector2(r, y));
  }
  for (let i = segs; i >= 0; i--) {
    const a = innerStartA + (i / segs) * (Math.PI / 2 - innerStartA);
    const r = i === segs ? 0 : Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    pts.push(new THREE.Vector2(r, y));
  }
  if (withLip) {
    const rInnerShelf = Math.cos(innerStartA) * innerR;
    const lipOuterR = Math.max(2.5, Math.min(lipOpts.lipOuterR, Math.cos(startA) * radius - 0.8));
    const lipInnerR = Math.max(1.2, Math.min(lipOpts.lipInnerR, rInnerShelf - 0.2, lipOuterR - 1.2));
    const lipH = Math.max(0.8, lipOpts.lipH ?? 2.6);
    pts.push(new THREE.Vector2(lipInnerR, innerFloorY));
    pts.push(new THREE.Vector2(lipInnerR, domeFloorY - lipH));
    pts.push(new THREE.Vector2(lipOuterR, domeFloorY - lipH));
    pts.push(new THREE.Vector2(lipOuterR, domeFloorY));
  }
  pts.push(new THREE.Vector2(Math.cos(startA) * radius, domeFloorY));

  return new THREE.LatheGeometry(pts, 48);
}

/**
 * Watertight Solid Sphere sliced flat at flatY (from flatY up to +radius).
 */
function buildSolidSphere(radius, flatY) {
  if (flatY <= -radius + 0.2) {
    return new THREE.SphereGeometry(radius, 48, 32);
  }
  const startAngle = Math.asin(THREE.MathUtils.clamp(flatY / radius, -0.99, 0.85));
  const segs = 36;
  const pts = [new THREE.Vector2(0, flatY)];
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + (i / segs) * (Math.PI / 2 - startAngle);
    const r = i === segs ? 0 : Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    pts.push(new THREE.Vector2(r, y));
  }
  return new THREE.LatheGeometry(pts, 48);
}

/**
 * Watertight hollow Lower Hemisphere / Bowl (Boden) via LatheGeometry (for sphereHeightPct > 50%).
 */
function buildHollowLowerHemisphere(radius, wall, flatBottomY, lipOpts = null) {
  const innerR = Math.max(4, radius - wall);
  const withLip = lipOpts?.withLip !== false;
  const clearance = lipOpts?.clearance ?? 0.25;
  const lipOuterR = lipOpts?.lipOuterR ?? Math.max(3, innerR - clearance);
  const lipInnerR = lipOpts?.lipInnerR ?? Math.max(1.5, lipOuterR - Math.max(1.4, wall * 0.65));
  const lipH = lipOpts?.lipH ?? 2.6;
  const clampedFlatY = THREE.MathUtils.clamp(flatBottomY, -radius, -wall - 2);
  const innerBottomY = Math.min(-wall, clampedFlatY + wall);
  const shelfH = withLip ? Math.min(1.6, Math.max(0.4, -innerBottomY * 0.4)) : 0;
  const innerTopY = -shelfH;
  const segs = 22;
  const pts = [];

  pts.push(new THREE.Vector2(0, clampedFlatY));
  const startAngle = Math.asin(THREE.MathUtils.clamp(clampedFlatY / radius, -0.999, -0.05));
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + (i / segs) * (0 - startAngle);
    const r = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    pts.push(new THREE.Vector2(r, y));
  }
  if (withLip) {
    const innerTopAngle = Math.asin(THREE.MathUtils.clamp(innerTopY / innerR, -0.95, 0));
    const rInnerShelf = Math.cos(innerTopAngle) * innerR;
    const safeLipInnerR = Math.max(1.2, Math.min(lipInnerR, rInnerShelf - 0.2, lipOuterR - 1.2));
    pts.push(new THREE.Vector2(lipOuterR, 0));
    pts.push(new THREE.Vector2(lipOuterR, lipH));
    pts.push(new THREE.Vector2(safeLipInnerR, lipH));
    pts.push(new THREE.Vector2(safeLipInnerR, innerTopY));

    const innerStartAngle = Math.asin(THREE.MathUtils.clamp(innerBottomY / innerR, -0.999, -0.05));
    for (let i = segs; i >= 0; i--) {
      const a = innerStartAngle + (i / segs) * (innerTopAngle - innerStartAngle);
      const r = Math.cos(a) * innerR;
      const y = Math.sin(a) * innerR;
      pts.push(new THREE.Vector2(r, y));
    }
  } else {
    const innerStartAngle = Math.asin(THREE.MathUtils.clamp(innerBottomY / innerR, -0.999, -0.05));
    for (let i = segs; i >= 0; i--) {
      const a = innerStartAngle + (i / segs) * (0 - innerStartAngle);
      const r = Math.cos(a) * innerR;
      const y = Math.sin(a) * innerR;
      pts.push(new THREE.Vector2(r, y));
    }
  }
  pts.push(new THREE.Vector2(0, innerBottomY));

  return new THREE.LatheGeometry(pts, 48);
}

/**
 * Build an official 42.0 mm Gridfinity stepped-chamfer base foot attached directly to the underside
 * of any Host (Square, Circle, Cube, or cut-off Sphere Dome) at Y = bottomY (extending down to bottomY - 4.75 mm).
 * Starts with complete 42 mm cells and optionally clips partial remainder cells to the exact Host contour!
 */
function buildHostGridfinityFoot(host, tokens, bottomY) {
  if (!host.gridfinityBase) return null;
  if (host.shape === 'gamepad' && (host.gamepadBottom || 'flat') === 'ergonomic') {
    return null; // Ergonomic rounded bottom cannot carry a flat Gridfinity base
  }
  const { width, depth, radius } = getHostDimensions(host, tokens);
  const pitch = 42.0;
  const includePartial = host.gridfinityPartial ?? true;
  const baseHoles = host.gridfinityHoles || 'magnets';

  let isCircle = false;
  let surfW = width;
  let surfD = depth;
  let surfCR = host.shape === 'square' ? Math.max(0.2, host.cornerRadius ?? 3.5) : 2.0;

  if (host.shape === 'circle') {
    isCircle = true;
    surfW = radius * 2;
    surfD = radius * 2;
  } else if (host.shape === 'sphere') {
    const { pct, flatY } = getSphereCutSpec(host, radius);
    if (pct >= 99.5) return null; // Full uncut sphere has no flat bottom
    const rCut = Math.sqrt(Math.max(4, radius * radius - flatY * flatY));
    isCircle = true;
    surfW = rCut * 2;
    surfD = rCut * 2;
  }

  const cols = includePartial
    ? Math.max(1, Math.min(12, Math.ceil(surfW / pitch)))
    : Math.max(1, Math.min(12, Math.floor(surfW / pitch)));
  const rows = includePartial
    ? Math.max(1, Math.min(12, Math.ceil(surfD / pitch)))
    : Math.max(1, Math.min(12, Math.floor(surfD / pitch)));

  const anchorX = includePartial && cols > 1;
  const anchorZ = includePartial && rows > 1;
  const getCellCenter = (c, r) => [
    anchorX ? -surfW / 2 + pitch / 2 + c * pitch : (c - (cols - 1) / 2) * pitch,
    anchorZ ? -surfD / 2 + pitch / 2 + r * pitch : (r - (rows - 1) / 2) * pitch,
  ];

  const geos = [];
  const cuts = [];
  const overlap = 0.6; // Slight upward overlap into host floor for watertight Manifold union

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const [cx, cz] = getCellCenter(c, r);
      if (!includePartial && isCircle) {
        const cornerDist = Math.hypot(Math.abs(cx) + pitch / 2, Math.abs(cz) + pitch / 2);
        if (cornerDist > surfW / 2 + 0.5 && cols * rows > 1) continue;
      }

      // Official 3-tier Gridfinity stepped chamfer profile pointing downward from bottomY to bottomY - 4.75 mm
      const pad = makeTaperedRoundedBox(41.5, 41.5, 41.5, 41.5, overlap + 0.15, bottomY - 0.15, 3.75);
      const tier1 = makeTaperedRoundedBox(37.2, 37.2, 41.5, 41.5, 2.25, bottomY - 2.15, 1.6);
      const tier2 = makeTaperedRoundedBox(37.2, 37.2, 37.2, 37.2, 1.9, bottomY - 3.95, 1.6);
      const tier3 = makeTaperedRoundedBox(35.6, 35.6, 37.2, 37.2, 0.85, bottomY - 4.75, 1.0);
      pad.translate(cx, 0, cz);
      tier1.translate(cx, 0, cz);
      tier2.translate(cx, 0, cz);
      tier3.translate(cx, 0, cz);
      geos.push(pad, tier1, tier2, tier3);

      if (baseHoles !== 'none') {
        for (const mx of [-13.0, 13.0]) {
          for (const mz of [-13.0, 13.0]) {
            if (baseHoles === 'magnets' && host.magnetEmbed) {
              // Sealed 6×2 mm Gridfinity magnet cavity with drop-in Ø6.5 mm clearance under a 0.4 mm print-over skin!
              cuts.push(makeCylinder(3.25, 3.25, 2.2, 24, cx + mx, bottomY - 4.75 + 0.4, cz + mz));
            } else {
              // Standard 6×2 mm press-fit magnet pocket (Ø6.2 × 2.2 mm deep) facing downward
              cuts.push(makeCylinder(3.1, 3.1, 2.6, 24, cx + mx, bottomY - 4.75 - 0.4, cz + mz));
            }
            if (baseHoles === 'magnets_m3') {
              cuts.push(makeCylinder(1.6, 1.6, 4.4, 18, cx + mx, bottomY - 4.75 - 0.2, cz + mz));
            }
          }
        }
      }
    }
  }

  if (geos.length === 0) return null;
  let footGeo = csgUnionGeos(geos);
  if (cuts.length > 0) {
    footGeo = subtractHostCavities(footGeo, cuts);
  }
  if (includePartial) {
    const clipH = 4.75 + overlap + 4.0;
    const clipY = bottomY - 4.75 - 1.5;
    let clipGeo;
    if (host.shape === 'gamepad') {
      const style = host.gamepadStyle || 'snes';
      const { sx, sy } = getGamepadScales(host);
      clipGeo = buildGamepadSolid(style, sx, 0, clipH, clipY, sy);
    } else if (isCircle) {
      clipGeo = makeCylinder(surfW / 2, surfW / 2, clipH, 64, 0, clipY, 0);
    } else {
      clipGeo = extrudeVertical(roundedRectShape(surfW, surfD, surfCR), clipH, clipY, false);
    }
    footGeo = csgIntersect(footGeo, clipGeo);
  }
  return footGeo;
}

/**
 * Build the primary Host solid geometry (Deckel / Upper Housing in Box Mode, or Solid Plate/Host).
 * Top mounting surface is Y = 0 for flat hosts (Square/Circle).
 */
export function buildHostGeometry(host, tokens) {
  const { width, depth, radius, cubeHeight } = getHostDimensions(host, tokens);
  const thick = Math.max(1.5, host.thickness);
  const wall = Math.max(1.2, host.wall);
  const clearance = THREE.MathUtils.clamp(host.lidClearance ?? 0.45, 0.05, 2.0);
  const connType = host.connectorType || 'magnets';
  const wallsOnBottom = host.boxMode && (host.wallsOn || 'bottom') === 'bottom' && host.shape !== 'sphere';
  const magSpec = getHostMagnetSpec(host);
  const screwSpec = getHostScrewSpec(host);
  const bossOuterR = connType === 'screws' ? screwSpec.outerR : magSpec.outerR;

  if (host.shape === 'square') {
    const cr = Math.max(0.2, host.cornerRadius ?? 3.5);
    const outerShape = roundedRectShape(width, depth, cr);
    if (!host.boxMode) {
      const base = extrudeVertical(outerShape, thick, -thick, false);
      const gf = buildHostGridfinityFoot(host, tokens, -thick);
      return gf ? csgUnionGeos([base, gf]) : base;
    }

    const boxDepth = Math.max(thick + 4, host.depth);
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);

    if (wallsOnBottom) {
      // Flat Top Faceplate Lid + downward alignment lip & corner bosses (high walls are on Bottom Tub)
      const geos = [extrudeVertical(outerShape, thick, -thick, false)];
      const lipW = Math.max(4, width - clampedWall * 2 - clearance * 2);
      const lipD = Math.max(4, depth - clampedWall * 2 - clearance * 2);
      const lipShape = roundedRectShape(lipW, lipD, Math.max(0.5, cr - clampedWall), false);
      lipShape.holes.push(roundedRectShape(Math.max(2, lipW - 3.2), Math.max(2, lipD - 3.2), 0.5, true));
      geos.push(extrudeVertical(lipShape, 2.6, -thick - 2.4, false));

      const cavities = [];
      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const bossH = connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.0 : 0.6) : 3.8;
        for (const [bx, bz] of positions) {
          const boss = buildTopConnectorBoss(connType, bx, bz, -thick, -thick - bossH, host);
          if (boss) geos.push(boss);
          const cav = buildTopConnectorCavity(connType, bx, bz, -thick, -thick - bossH, host);
          if (cav) cavities.push(cav);
        }
      }
      return subtractHostCavities(csgUnionGeos(geos), cavities);
    }

    // Watertight hollow Square Top Shell = single solid outer block MINUS inner cavity (zero internal coplanar faces!)
    const outerBlock = extrudeVertical(outerShape, boxDepth, -boxDepth, false);
    const innerW = Math.max(4, width - clampedWall * 2);
    const innerD = Math.max(4, depth - clampedWall * 2);
    const innerCavity = extrudeVertical(
      roundedRectShape(innerW, innerD, Math.max(0.5, cr - clampedWall)),
      boxDepth - thick + 1.0,
      -boxDepth - 1.0,
      false
    );
    const shell = subtractHostCavities(outerBlock, [innerCavity]);

    const geos = [shell];
    const cavities = [];
    if (connType !== 'lip') {
      const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
      const bossBottomY = -boxDepth + (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 0.6 : 0.2) : 3.4);
      for (const [bx, bz] of positions) {
        const boss = buildTopConnectorBoss(connType, bx, bz, -thick, bossBottomY, host);
        if (boss) geos.push(boss);
        const cav = buildTopConnectorCavity(connType, bx, bz, -thick, bossBottomY, host);
        if (cav) cavities.push(cav);
      }
    }

    return subtractHostCavities(csgUnionGeos(geos), cavities);
  }

  if (host.shape === 'circle') {
    const r = radius;
    if (!host.boxMode) {
      const base = makeCylinder(r, r, thick, 64, 0, -thick, 0);
      const gf = buildHostGridfinityFoot(host, tokens, -thick);
      return gf ? csgUnionGeos([base, gf]) : base;
    }

    const boxDepth = Math.max(thick + 4, host.depth);
    const clampedWall = Math.min(wall, r / 3);

    if (wallsOnBottom) {
      const geos = [makeCylinder(r, r, thick, 64, 0, -thick, 0)];
      const lipOuter = Math.max(3, r - clampedWall - clearance);
      const lipInner = Math.max(1.5, lipOuter - 2.0);
      geos.push(makeRing(lipOuter, lipInner, 2.6, -thick - 2.4));

      const cavities = [];
      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const bossH = connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.0 : 0.6) : 3.8;
        for (const [bx, bz] of positions) {
          const boss = buildTopConnectorBoss(connType, bx, bz, -thick, -thick - bossH, host);
          if (boss) geos.push(boss);
          const cav = buildTopConnectorCavity(connType, bx, bz, -thick, -thick - bossH, host);
          if (cav) cavities.push(cav);
        }
      }
      return subtractHostCavities(csgUnionGeos(geos), cavities);
    }

    const outerCyl = makeCylinder(r, r, boxDepth, 64, 0, -boxDepth, 0);
    const innerCyl = makeCylinder(
      Math.max(2, r - clampedWall),
      Math.max(2, r - clampedWall),
      boxDepth - thick + 1.0,
      64,
      0,
      -boxDepth - 1.0,
      0
    );
    const shell = subtractHostCavities(outerCyl, [innerCyl]);

    const geos = [shell];
    const cavities = [];
    if (connType !== 'lip') {
      const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
      const bossBottomY = -boxDepth + (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 0.6 : 0.2) : 3.4);
      for (const [bx, bz] of positions) {
        const boss = buildTopConnectorBoss(connType, bx, bz, -thick, bossBottomY, host);
        if (boss) geos.push(boss);
        const cav = buildTopConnectorCavity(connType, bx, bz, -thick, bossBottomY, host);
        if (cav) cavities.push(cav);
      }
    }

    return subtractHostCavities(csgUnionGeos(geos), cavities);
  }

  if (host.shape === 'cube') {
    if (!host.boxMode) {
      const base = new THREE.BoxGeometry(width, cubeHeight, depth);
      const gf = buildHostGridfinityFoot(host, tokens, -cubeHeight / 2);
      return gf ? csgUnionGeos([base, gf]) : base;
    }

    // Watertight 5-sided Cube Deckel = outer solid MINUS inner cavity
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const halfH = cubeHeight / 2;

    if (wallsOnBottom) {
      const geos = [extrudeVertical(roundedRectShape(width, depth, 2.0), thick, halfH - thick, false)];
      const lipW = Math.max(4, width - clampedWall * 2 - clearance * 2);
      const lipD = Math.max(4, depth - clampedWall * 2 - clearance * 2);
      const lipShape = roundedRectShape(lipW, lipD, 0.8, false);
      lipShape.holes.push(roundedRectShape(Math.max(2, lipW - 3.2), Math.max(2, lipD - 3.2), 0.4, true));
      geos.push(extrudeVertical(lipShape, 2.8, halfH - thick - 2.6, false));

      const cavities = [];
      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const bossH = connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.0 : 0.6) : 3.8;
        for (const [bx, bz] of positions) {
          const boss = buildTopConnectorBoss(connType, bx, bz, halfH - thick, halfH - thick - bossH, host);
          if (boss) geos.push(boss);
          const cav = buildTopConnectorCavity(connType, bx, bz, halfH - thick, halfH - thick - bossH, host, halfH);
          if (cav) cavities.push(cav);
        }
      }
      return subtractHostCavities(csgUnionGeos(geos), cavities);
    }

    const outerBlock = extrudeVertical(roundedRectShape(width, depth, 2.0), cubeHeight, -halfH, false);
    const innerW = Math.max(6, width - clampedWall * 2);
    const innerD = Math.max(6, depth - clampedWall * 2);
    const innerCavity = extrudeVertical(
      roundedRectShape(innerW, innerD, 0.8),
      cubeHeight - thick + 1.0,
      -halfH - 1.0,
      false
    );
    const shell = subtractHostCavities(outerBlock, [innerCavity]);

    const geos = [shell];
    const cavities = [];
    if (connType !== 'lip') {
      const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
      const bossBottomY = -halfH + (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 0.6 : 0.2) : 3.4);
      const bossTopY = Math.min(halfH - thick, bossBottomY + 12);
      for (const [bx, bz] of positions) {
        const boss = buildTopConnectorBoss(connType, bx, bz, bossTopY, bossBottomY, host);
        if (boss) geos.push(boss);
        const cav = buildTopConnectorCavity(connType, bx, bz, bossTopY, bossBottomY, host, halfH);
        if (cav) cavities.push(cav);
      }
    }

    return subtractHostCavities(csgUnionGeos(geos), cavities);
  }

  if (host.shape === 'sphere') {
    const { flatY, domeFloorY } = getSphereCutSpec(host, radius);
    if (!host.boxMode) {
      const base = buildSolidSphere(radius, flatY);
      const gf = buildHostGridfinityFoot(host, tokens, flatY);
      return gf ? csgUnionGeos([base, gf]) : base;
    }

    // Hollow Printable Upper Dome / Hemisphere Deckel
    const clampedWall = Math.min(wall, radius / 4);
    const lipSpec = getSphereLipSpec(host, radius, clampedWall);
    let shell = buildHollowUpperHemisphere(
      radius,
      clampedWall,
      domeFloorY,
      lipSpec.lipOnTop
        ? {
            withLip: true,
            lipOuterR: lipSpec.lipOuterR,
            lipInnerR: lipSpec.lipInnerR,
            lipH: lipSpec.lipH,
          }
        : null
    );

    const positions = connType !== 'lip' ? getScalingConnectorPositions(host, tokens, bossOuterR) : [];

    // When Top Dome carries the downward lip, carve 4 generous radial cutouts (Auslässe) at the boss locations
    // so the downward lip clears both the magnet/screw bosses and ribs effortlessly after FDM printing!
    if (lipSpec.lipOnTop && positions.length > 0) {
      const notchR = bossOuterR + clearance + 1.0;
      const lipNotches = positions.map(([bx, bz]) =>
        makeCylinder(notchR, notchR, lipSpec.lipH + 1.0, 24, bx, domeFloorY - lipSpec.lipH - 0.5, bz)
      );
      shell = subtractHostCavities(shell, lipNotches);
    }

    const geos = [shell];
    const cavities = [];

    if (positions.length > 0) {
      // For flat Bottom Plate (<= 50%), Bottom bosses rise above domeFloorY by pocketH (or 3.6mm for screws),
      // so Top bosses start right above them to meet face-to-face instead of overlapping!
      const bottomBossRise = lipSpec.isDomeOnly
        ? connType === 'magnets'
          ? magSpec.pocketH + 0.15
          : 3.75
        : 0.15;
      const bBottom = domeFloorY + bottomBossRise;
      const innerR = Math.max(4, radius - clampedWall);
      const safeOuterR = Math.max(4, radius - 0.55);
      for (const [bx, bz] of positions) {
        const rBoss = Math.hypot(bx, bz);
        const rEdge = rBoss + bossOuterR;
        // Ceiling height of the inner dome above the boss center, clamped safely inside the outer sphere shell
        const yInnerCenter = Math.sqrt(Math.max(0, innerR * innerR - rBoss * rBoss));
        const yOuterSafe =
          rEdge < safeOuterR
            ? Math.sqrt(Math.max(0, safeOuterR * safeOuterR - rEdge * rEdge))
            : bBottom + 4.5;
        const bTop = Math.max(bBottom + 4.5, Math.min(yOuterSafe, yInnerCenter + clampedWall * 0.55));
        const boss = buildTopConnectorBoss(connType, bx, bz, bTop, bBottom, host);
        if (boss) geos.push(boss);

        // Radial structural rib fusing the boss solidly into the dome wall
        const ribY0 = bBottom;
        const ribRTarget = Math.min(radius - clampedWall * 0.45, Math.sqrt(Math.max(0, safeOuterR * safeOuterR - ribY0 * ribY0)));
        const ribLen = Math.max(0, ribRTarget - rBoss);
        const ribH = Math.max(2.0, bTop - ribY0);
        if (ribLen > 0.2 && ribH > 1.0) {
          const ang = Math.atan2(bz, bx);
          const rib = makeBox(ribLen + bossOuterR * 0.6, ribH, bossOuterR * 1.35, 0, ribY0, 0);
          rib.translate((ribLen - bossOuterR * 0.3) / 2, 0, 0);
          rib.rotateY(-ang);
          rib.translate(bx, 0, bz);
          geos.push(rib);
        }

        const yOuterTop = Math.sqrt(Math.max(0, radius * radius - rBoss * rBoss));
        const cav = buildTopConnectorCavity(connType, bx, bz, bTop, bBottom, host, yOuterTop);
        if (cav) cavities.push(cav);
      }
    }

    return subtractHostCavities(csgUnionGeos(geos), cavities);
  }

  if (host.shape === 'gamepad') {
    const style = host.gamepadStyle || 'snes';
    const { sx: scale, sy: scaleY } = getGamepadScales(host);
    const isErgo = (host.gamepadBottom || 'flat') === 'ergonomic';
    const boxDepth = Math.max(thick + 6, host.depth);
    const clampedWall = Math.min(wall, 6.0);

    if (!host.boxMode) {
      const solidH = Math.max(thick, isErgo ? boxDepth : thick);
      const base = isErgo
        ? buildGamepadErgonomicSolid(style, scale, solidH, -solidH, 0, null, scaleY)
        : buildGamepadSolid(style, scale, 0, solidH, -solidH, scaleY);
      const gf = buildHostGridfinityFoot(host, tokens, -solidH);
      return gf ? csgUnionGeos([base, gf]) : base;
    }

    if (wallsOnBottom) {
      // Flat Top Faceplate Lid + downward contoured alignment lip + corner bosses
      const geos = [buildGamepadSolid(style, scale, 0, thick, -thick, scaleY)];
      const lipOuter = buildGamepadSolid(style, scale, clampedWall + clearance, 2.6, -thick - 2.4, scaleY);
      const lipInner = buildGamepadSolid(style, scale, clampedWall + clearance + 1.8, 3.4, -thick - 2.8, scaleY);
      geos.push(subtractHostCavities(lipOuter, [lipInner]));

      const cavities = [];
      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const bossH = connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.0 : 0.6) : 3.8;
        for (const [bx, bz] of positions) {
          const boss = buildTopConnectorBoss(connType, bx, bz, -thick, -thick - bossH, host);
          if (boss) geos.push(boss);
          const cav = buildTopConnectorCavity(connType, bx, bz, -thick, -thick - bossH, host);
          if (cav) cavities.push(cav);
        }
      }
      return subtractHostCavities(csgUnionGeos(geos), cavities);
    }

    // Hollow Gamepad Top Shell = outer gamepad prism MINUS inner inset cavity
    const outerBlock = buildGamepadSolid(style, scale, 0, boxDepth, -boxDepth, scaleY);
    const innerCavity = buildGamepadSolid(style, scale, clampedWall, boxDepth - thick + 1.0, -boxDepth - 1.0, scaleY);
    const shell = subtractHostCavities(outerBlock, [innerCavity]);

    const geos = [shell];
    const cavities = [];
    if (connType !== 'lip') {
      const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
      const bossBottomY = -boxDepth + (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 0.6 : 0.2) : 3.4);
      for (const [bx, bz] of positions) {
        const boss = buildTopConnectorBoss(connType, bx, bz, -thick, bossBottomY, host);
        if (boss) geos.push(boss);
        const cav = buildTopConnectorCavity(connType, bx, bz, -thick, bossBottomY, host);
        if (cav) cavities.push(cav);
      }
    }
    return subtractHostCavities(csgUnionGeos(geos), cavities);
  }

  return makeBox(width, thick, depth, 0, -thick, 0);
}

/**
 * Build the matching Printable Bottom Part (Boden) for ALL 4 host shapes in Box Mode,
 * complete with scaling alignment lip, auto-scaling connection bosses, AND mirrored manual magnet pockets!
 */
export function buildBottomPlateGeometry(host, tokens, instances) {
  if (!host.boxMode || !host.showBottomPlate) return null;

  const { width, depth, radius, cubeHeight } = getHostDimensions(host, tokens);
  const thick = Math.max(1.5, host.thickness);
  const wall = Math.max(1.2, host.wall);
  const plateThick = 2.4;
  const clearance = THREE.MathUtils.clamp(host.lidClearance ?? 0.45, 0.05, 2.0);
  const connType = host.connectorType || 'magnets';
  const wallsOnBottom = (host.wallsOn || 'bottom') === 'bottom' && host.shape !== 'sphere';
  const magSpec = getHostMagnetSpec(host);
  const screwSpec = getHostScrewSpec(host);
  const bossOuterR = connType === 'screws' ? screwSpec.outerR : magSpec.outerR;
  const geos = [];
  const cavities = [];

  if (host.shape === 'square') {
    const cr = Math.max(0.2, host.cornerRadius ?? 3.5);
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const outer = roundedRectShape(width, depth, cr);

    if (wallsOnBottom) {
      // Deep hollow Bottom Tub (Y = 0 .. tubH) with upward corner bosses
      const tubH = Math.max(plateThick + 5, host.depth - thick);
      const outerTub = extrudeVertical(outer, tubH, 0, false);
      const innerW = Math.max(4, width - clampedWall * 2);
      const innerD = Math.max(4, depth - clampedWall * 2);
      const innerCav = extrudeVertical(
        roundedRectShape(innerW, innerD, Math.max(0.5, cr - clampedWall)),
        tubH - plateThick + 1.0,
        plateThick,
        false
      );
      geos.push(subtractHostCavities(outerTub, [innerCav]));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.2 : 0.8) : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              host.magnetEmbed
                ? makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH, 24, bx, topBossY - 0.4 - magSpec.pocketH, bz)
                : makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH + 1.0, 24, bx, topBossY - magSpec.pocketH, bz)
            );
          } else if (connType === 'screws') {
            // Blind self-tapping pilot hole down into the Bottom Tub corner pillar (screws enter from Top Deckel!)
            const pilotBotY = Math.max(1.2, topBossY - 9.0);
            cavities.push(
              makeCylinder(screwSpec.tapR, screwSpec.tapR, topBossY - pilotBotY + 1.5, 24, bx, pilotBotY, bz)
            );
          }
        }
      }
    } else {
      geos.push(extrudeVertical(outer, plateThick, 0, false));

      // Auto-scaling perimeter alignment lip (overlapped 0.2mm into base plate for watertight CSG union)
      const lipW = Math.max(4, width - clampedWall * 2 - clearance * 2);
      const lipD = Math.max(4, depth - clampedWall * 2 - clearance * 2);
      const lipShape = roundedRectShape(lipW, lipD, Math.max(0.5, cr - clampedWall), false);
      const innerLip = roundedRectShape(Math.max(2, lipW - 3.2), Math.max(2, lipD - 3.2), 0.5, true);
      lipShape.holes.push(innerLip);
      geos.push(extrudeVertical(lipShape, 2.6, plateThick - 0.2, false));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, plateThick, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, plateThick, host);
          if (cav) cavities.push(cav);
        }
      }
    }
  } else if (host.shape === 'circle') {
    const clampedWall = Math.min(wall, radius / 3);
    if (wallsOnBottom) {
      const tubH = Math.max(plateThick + 5, host.depth - thick);
      const outerTub = makeCylinder(radius, radius, tubH, 64, 0, 0, 0);
      const innerCav = makeCylinder(
        Math.max(2, radius - clampedWall),
        Math.max(2, radius - clampedWall),
        tubH - plateThick + 1.0,
        64,
        0,
        plateThick,
        0
      );
      geos.push(subtractHostCavities(outerTub, [innerCav]));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.2 : 0.8) : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              host.magnetEmbed
                ? makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH, 24, bx, topBossY - 0.4 - magSpec.pocketH, bz)
                : makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH + 1.0, 24, bx, topBossY - magSpec.pocketH, bz)
            );
          } else if (connType === 'screws') {
            // Blind self-tapping pilot hole down into the Bottom Tub corner pillar (screws enter from Top Deckel!)
            const pilotBotY = Math.max(1.2, topBossY - 9.0);
            cavities.push(
              makeCylinder(screwSpec.tapR, screwSpec.tapR, topBossY - pilotBotY + 1.5, 24, bx, pilotBotY, bz)
            );
          }
        }
      }
    } else {
      geos.push(makeCylinder(radius, radius, plateThick, 64, 0, 0, 0));

      // Auto-scaling circular alignment ring lip
      const lipOuter = Math.max(3, radius - clampedWall - clearance);
      const lipInner = Math.max(1.5, lipOuter - 2.0);
      geos.push(makeRing(lipOuter, lipInner, 2.6, plateThick - 0.2));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, plateThick, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, plateThick, host);
          if (cav) cavities.push(cav);
        }
      }
    }
  } else if (host.shape === 'cube') {
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const outer = roundedRectShape(width, depth, 2.0);
    if (wallsOnBottom) {
      const tubH = Math.max(plateThick + 6, cubeHeight - thick);
      const outerTub = extrudeVertical(outer, tubH, 0, false);
      const innerW = Math.max(6, width - clampedWall * 2);
      const innerD = Math.max(6, depth - clampedWall * 2);
      const innerCav = extrudeVertical(
        roundedRectShape(innerW, innerD, 0.8),
        tubH - plateThick + 1.0,
        plateThick,
        false
      );
      geos.push(subtractHostCavities(outerTub, [innerCav]));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.2 : 0.8) : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              host.magnetEmbed
                ? makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH, 24, bx, topBossY - 0.4 - magSpec.pocketH, bz)
                : makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH + 1.0, 24, bx, topBossY - magSpec.pocketH, bz)
            );
          } else if (connType === 'screws') {
            // Blind self-tapping pilot hole down into the Bottom Tub corner pillar (screws enter from Top Deckel!)
            const pilotBotY = Math.max(1.2, topBossY - 9.0);
            cavities.push(
              makeCylinder(screwSpec.tapR, screwSpec.tapR, topBossY - pilotBotY + 1.5, 24, bx, pilotBotY, bz)
            );
          }
        }
      }
    } else {
      geos.push(extrudeVertical(outer, plateThick, 0, false));

      // Auto-scaling inner alignment lip matching width × depth
      const lipW = Math.max(4, width - clampedWall * 2 - clearance * 2);
      const lipD = Math.max(4, depth - clampedWall * 2 - clearance * 2);
      const lipShape = roundedRectShape(lipW, lipD, 0.8, false);
      lipShape.holes.push(roundedRectShape(Math.max(2, lipW - 3.2), Math.max(2, lipD - 3.2), 0.4, true));
      geos.push(extrudeVertical(lipShape, 2.8, plateThick - 0.2, false));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, plateThick, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, plateThick, host);
          if (cav) cavities.push(cav);
        }
      }
    }
  } else if (host.shape === 'sphere') {
    const clampedWall = Math.min(wall, radius / 4);
    const { flatY, isDomeOnly, baseR } = getSphereCutSpec(host, radius);
    const lipSpec = getSphereLipSpec(host, radius, clampedWall);
    const positions = connType !== 'lip' ? getScalingConnectorPositions(host, tokens, bossOuterR) : [];

    if (isDomeOnly) {
      // Half-Sphere (<= 50%) Bottom Part = Flat Circular Lid with either upward lip or recessed ring groove
      let baseDisc = makeCylinder(baseR, baseR, plateThick, 64, 0, 0, 0);
      if (lipSpec.lipOnTop) {
        // Recessed ring groove carved into top of flat plate (notched around the 4 boss positions)
        let grooveRing = makeRing(
          lipSpec.grooveOuterR,
          lipSpec.grooveInnerR,
          lipSpec.grooveDepth + 0.5,
          plateThick - lipSpec.grooveDepth
        );
        if (positions.length > 0) {
          const bossMaskR = bossOuterR + clearance + 0.6;
          const masks = positions.map(([bx, bz]) =>
            makeCylinder(bossMaskR, bossMaskR, lipSpec.grooveDepth + 1.5, 24, bx, plateThick - lipSpec.grooveDepth - 0.5, bz)
          );
          grooveRing = subtractHostCavities(grooveRing, masks);
        }
        baseDisc = subtractHostCavities(baseDisc, [grooveRing]);
        geos.push(baseDisc);
      } else {
        geos.push(baseDisc);
        // Upward alignment ring with 4 generous cutouts (Auslässe) around the magnet/screw bosses
        let lipRing = makeRing(lipSpec.lipOuterR, lipSpec.lipInnerR, 2.6, plateThick - 0.2);
        if (positions.length > 0) {
          const notchR = bossOuterR + clearance + 1.0;
          const notches = positions.map(([bx, bz]) =>
            makeCylinder(notchR, notchR, 3.4, 24, bx, plateThick - 0.5, bz)
          );
          lipRing = subtractHostCavities(lipRing, notches);
        }
        geos.push(lipRing);
      }

      if (positions.length > 0) {
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, plateThick, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, plateThick, host);
          if (cav) cavities.push(cav);
        }
      }
    } else {
      // > 50% Sphere Bottom Part = Hollow Lower Bowl sliced flat at flatY
      let lowerBowl = buildHollowLowerHemisphere(radius, clampedWall, flatY, {
        withLip: !lipSpec.lipOnTop,
        clearance: lipSpec.clearance,
        lipOuterR: lipSpec.lipOuterR,
        lipInnerR: lipSpec.lipInnerR,
        lipH: 2.6,
      });

      // When Lower Bowl carries the upward lip, carve 4 generous cutouts (Auslässe) at the boss locations
      // so the upward lip clears both the magnet/screw bosses and ribs effortlessly after FDM printing!
      if (!lipSpec.lipOnTop && positions.length > 0) {
        const notchR = bossOuterR + clearance + 1.0;
        const lipNotches = positions.map(([bx, bz]) =>
          makeCylinder(notchR, notchR, 3.4, 24, bx, -0.2, bz)
        );
        lowerBowl = subtractHostCavities(lowerBowl, lipNotches);
      }
      geos.push(lowerBowl);

      if (positions.length > 0) {
        // Mirror the Top Dome's boss + radial structural rib onto the Lower Bowl so bosses fuse solidly into the curved wall!
        const clampedFlatY = THREE.MathUtils.clamp(flatY, -radius, -clampedWall - 2);
        const innerR = Math.max(4, radius - clampedWall);
        const safeOuterR = Math.max(4, radius - 0.55);
        const bTop = -0.15;
        for (const [bx, bz] of positions) {
          const rBoss = Math.hypot(bx, bz);
          const rEdge = rBoss + bossOuterR;
          const yInnerCenter = -Math.sqrt(Math.max(0, innerR * innerR - rBoss * rBoss));
          const yOuterSafe =
            rEdge < safeOuterR
              ? -Math.sqrt(Math.max(0, safeOuterR * safeOuterR - rEdge * rEdge))
              : bTop - 4.5;
          const bBottom = Math.min(
            bTop - 4.5,
            Math.max(clampedFlatY + 0.55, yOuterSafe, yInnerCenter - clampedWall * 0.55)
          );
          const bossH = Math.max(4.5, bTop - bBottom);
          geos.push(makeCylinder(bossOuterR, bossOuterR, bossH, 24, bx, bBottom, bz));

          // Radial structural rib fusing the bottom boss solidly into the curved lower bowl wall
          const ribRTarget = Math.min(
            radius - clampedWall * 0.45,
            Math.sqrt(Math.max(0, safeOuterR * safeOuterR - bTop * bTop))
          );
          const ribLen = Math.max(0, ribRTarget - rBoss);
          if (ribLen > 0.2 && bossH > 1.0) {
            const ang = Math.atan2(bz, bx);
            const rib = makeBox(ribLen + bossOuterR * 0.6, bossH, bossOuterR * 1.35, 0, bBottom, 0);
            rib.translate((ribLen - bossOuterR * 0.3) / 2, 0, 0);
            rib.rotateY(-ang);
            rib.translate(bx, 0, bz);
            geos.push(rib);
          }

          if (connType === 'magnets') {
            const h = Math.min(magSpec.pocketH, bossH - 1.2);
            cavities.push(
              host.magnetEmbed
                ? makeCylinder(magSpec.pocketR, magSpec.pocketR, h, 24, bx, bTop - 0.4 - h, bz)
                : makeCylinder(magSpec.pocketR, magSpec.pocketR, h + 1.0, 24, bx, bTop - h, bz)
            );
          } else if (connType === 'screws') {
            const yOuterBot = Math.max(
              clampedFlatY,
              -Math.sqrt(Math.max(0, radius * radius - rBoss * rBoss))
            );
            const boreH = bTop - yOuterBot + 3.0;
            const bore = makeCylinder(
              screwSpec.clearR,
              screwSpec.clearR,
              boreH,
              24,
              bx,
              yOuterBot - 1.5,
              bz
            );
            if (screwSpec.counterbore) {
              const cb = makeCylinder(
                screwSpec.headR,
                screwSpec.headR,
                screwSpec.headDepth + 2.0,
                24,
                bx,
                yOuterBot - 1.5,
                bz
              );
              cavities.push(csgUnionGeos([bore, cb]));
            } else {
              cavities.push(bore);
            }
          }
        }
      }
    }
  } else if (host.shape === 'gamepad') {
    const style = host.gamepadStyle || 'snes';
    const { sx: scale, sy: scaleY } = getGamepadScales(host);
    const isErgo = (host.gamepadBottom || 'flat') === 'ergonomic';
    const clampedWall = Math.min(wall, 6.0);

    if (wallsOnBottom) {
      const tubH = Math.max(plateThick + 6, host.depth - thick);
      const outerBevelH = isErgo ? getGamepadErgonomicBevelH(tubH) : 0;
      const outerTub = isErgo
        ? buildGamepadErgonomicSolid(style, scale, tubH, 0, 0, outerBevelH, scaleY)
        : buildGamepadSolid(style, scale, 0, tubH, 0, scaleY);
      const floorT = plateThick;
      // Mirror the ergonomic bevel inward by `clampedWall` so the cavity never pinches
      // or severs the lower bevel steps from the outer walls during 3D slicing.
      const innerCav = isErgo
        ? buildGamepadErgonomicSolid(style, scale, tubH - floorT + 1.0, floorT, clampedWall, outerBevelH, scaleY)
        : buildGamepadSolid(style, scale, clampedWall, tubH - floorT + 1.0, floorT, scaleY);
      geos.push(subtractHostCavities(outerTub, [innerCav]));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + (host.magnetEmbed ? 1.2 : 0.8) : 4.0);
        const colBaseY = isErgo && clampedWall + clearance < 2.1
          ? Math.max(floorT - 0.25, outerBevelH * 0.68)
          : floorT - 0.25;
        const colH = Math.max(3.5, topBossY - colBaseY);
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, colBaseY, bz));
          if (connType === 'magnets') {
            cavities.push(
              host.magnetEmbed
                ? makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH, 24, bx, topBossY - 0.4 - magSpec.pocketH, bz)
                : makeCylinder(magSpec.pocketR, magSpec.pocketR, magSpec.pocketH + 1.0, 24, bx, topBossY - magSpec.pocketH, bz)
            );
          } else if (connType === 'screws') {
            const pilotBotY = Math.max(1.2, topBossY - 9.0);
            cavities.push(
              makeCylinder(screwSpec.tapR, screwSpec.tapR, topBossY - pilotBotY + 1.5, 24, bx, pilotBotY, bz)
            );
          }
        }
      }
    } else {
      const baseH = isErgo ? 5.2 : plateThick;
      const baseGeo = isErgo
        ? buildGamepadErgonomicSolid(style, scale, baseH, 0, 0, null, scaleY)
        : buildGamepadSolid(style, scale, 0, baseH, 0, scaleY);
      geos.push(baseGeo);

      // Matching contoured upward alignment lip
      const lipOuter = buildGamepadSolid(style, scale, clampedWall + clearance, 2.6, baseH - 0.2, scaleY);
      const lipInner = buildGamepadSolid(style, scale, clampedWall + clearance + 1.8, 3.4, baseH - 0.6, scaleY);
      geos.push(subtractHostCavities(lipOuter, [lipInner]));

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, baseH, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, baseH, host);
          if (cav) cavities.push(cav);
        }
      }
    }
  }

  // Also mirror any manually placed raised-boss Magnet Pockets onto flat Bottom Plates
  if (host.shape === 'square' || host.shape === 'circle' || host.shape === 'cube') {
    const magnetInstances = instances.filter(
      (inst) =>
        inst.componentId === 'magnet_pocket' &&
        inst.target !== 'unused' &&
        inst.config.variants?.flushBool === false
    );
    for (const inst of magnetInstances) {
      const magR = (inst.config.params.magnetDia ?? 6.0) / 2;
      const magH = inst.config.params.magnetHeight ?? 3.0;
      const bossWall = inst.config.params.wallThickness ?? 1.6;
      const outerR = magR + bossWall;
      const pocket = makeRing(outerR, magR + 0.1, magH, plateThick);
      pocket.translate(inst.position[0], 0, inst.position[2]);
      geos.push(pocket);
      cavities.push(
        makeCylinder(magR + 0.1, magR + 0.1, magH + 2.0, 24, inst.position[0], plateThick, inst.position[2])
      );
    }
  }

  // Optional native Gridfinity Base attached directly to the underside of the Bottom Part
  if (host.gridfinityBase) {
    let gfBottomY = 0;
    if (host.shape === 'sphere') {
      const { flatY, isDomeOnly } = getSphereCutSpec(host, radius);
      if (!isDomeOnly) {
        const clampedWall = Math.min(wall, radius / 4);
        gfBottomY = THREE.MathUtils.clamp(flatY, -radius, -clampedWall - 2);
      }
    }
    const gf = buildHostGridfinityFoot(host, tokens, gfBottomY);
    if (gf) geos.push(gf);
  }

  return geos.length > 0 ? subtractHostCavities(csgUnionGeos(geos), cavities) : null;
}

/**
 * Snap a surface hit point + normal (in the target host/bottom local space)
 * onto the host's sub-grid (1, 1/2, 1/4, 1/8 of 1U), aligned to exact cell boundaries
 * for ANY component footprint [spanX, spanZ] (1U, 1.5U, 2U, 3U, etc.)!
 * Returns { position: [x,y,z], normal: [nx,ny,nz], quaternion: THREE.Quaternion }.
 */
export function snapToHostSurface(
  hitPoint,
  hitNormal,
  host,
  tokens,
  target = 'host',
  footprint = [1, 1]
) {
  const u = tokens.unitMm + Math.max(0, tokens.gapMm ?? 0);
  const step = u * tokens.snapFraction;
  const p = hitPoint.clone();
  const n = hitNormal.clone().normalize();

  // Universal cell-aligned origin: leftmost/topmost valid center for a component of size [spanX, spanZ]
  const [spanX, spanZ] = footprint;
  const ox =
    host.shape === 'square' || host.shape === 'cube'
      ? ((spanX - host.cols) / 2) * u
      : ((spanX - 1) / 2) * u;
  const oz =
    host.shape === 'square' || host.shape === 'cube'
      ? ((spanZ - host.rows) / 2) * u
      : ((spanZ - 1) / 2) * u;
  const snapX = (val) => Math.round((val - ox) / step) * step + ox;
  const snapZ = (val) => Math.round((val - oz) / step) * step + oz;

  if (host.shape === 'square') {
    const { width, depth } = getHostDimensions(host, tokens);
    const thick = Math.max(1.5, host.thickness);
    const boxDepth = host.boxMode ? Math.max(thick + 4, host.depth) : thick;
    const wallCenterY = host.boxMode ? -(thick + boxDepth) / 2 : -thick / 2;
    const usableWallH = Math.max(4, boxDepth - thick);
    const stepY = host.boxMode ? (usableWallH / 2) * tokens.snapFraction : Math.max(1.0, thick / 2);
    const snapY = (val) => Math.round((val - wallCenterY) / stepY) * stepY + wallCenterY;

    if (target === 'bottom') {
      const wallsOnBottom = host.boxMode && (host.wallsOn || 'bottom') === 'bottom';
      const tubH = Math.max(7.4, host.depth - thick);
      const tubCenterY = (2.4 + tubH) / 2;
      const tubStepY = Math.max(1.0, ((tubH - 2.4) / 2) * tokens.snapFraction);
      const snapTubY = (val) => Math.round((val - tubCenterY) / tubStepY) * tubStepY + tubCenterY;

      if (n.y > 0.7) {
        p.x = snapX(p.x);
        p.z = snapZ(p.z);
        p.y = 2.4;
        n.set(0, 1, 0);
      } else if (n.y < -0.7) {
        p.x = snapX(p.x);
        p.z = snapZ(p.z);
        p.y = 0;
        n.set(0, -1, 0);
      } else if (Math.abs(n.z) >= Math.abs(n.x)) {
        const sgn = Math.sign(n.z) || 1;
        p.z = sgn * (depth / 2);
        p.x = THREE.MathUtils.clamp(snapX(p.x), -width / 2 + 4, width / 2 - 4);
        p.y = wallsOnBottom
          ? THREE.MathUtils.clamp(snapTubY(p.y), 3.4, tubH - 1.5)
          : 1.2;
        n.set(0, 0, sgn);
      } else {
        const sgn = Math.sign(n.x) || 1;
        p.x = sgn * (width / 2);
        p.z = THREE.MathUtils.clamp(snapZ(p.z), -depth / 2 + 4, depth / 2 - 4);
        p.y = wallsOnBottom
          ? THREE.MathUtils.clamp(snapTubY(p.y), 3.4, tubH - 1.5)
          : 1.2;
        n.set(sgn, 0, 0);
      }
    } else if (n.y > 0.7) {
      // Top mounting surface of Deckel
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = 0;
      n.set(0, 1, 0);
    } else if (n.y < -0.7) {
      // Underside of Deckel plate
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      n.set(0, -1, 0);
    } else if (Math.abs(n.z) >= Math.abs(n.x)) {
      // Front (+Z) or Back (-Z) side wall: lock Z flush to outer wall!
      const sgn = Math.sign(n.z) || 1;
      p.z = sgn * (depth / 2);
      p.x = THREE.MathUtils.clamp(snapX(p.x), -width / 2 + 4, width / 2 - 4);
      p.y = THREE.MathUtils.clamp(snapY(p.y), -boxDepth + 2, -1);
      n.set(0, 0, sgn);
    } else {
      // Left (-X) or Right (+X) side wall: lock X flush to outer wall!
      const sgn = Math.sign(n.x) || 1;
      p.x = sgn * (width / 2);
      p.z = THREE.MathUtils.clamp(snapZ(p.z), -depth / 2 + 4, depth / 2 - 4);
      p.y = THREE.MathUtils.clamp(snapY(p.y), -boxDepth + 2, -1);
      n.set(sgn, 0, 0);
    }
  } else if (host.shape === 'circle') {
    const { radius: r } = getHostDimensions(host, tokens);
    const thick = Math.max(1.5, host.thickness);
    const boxDepth = host.boxMode ? Math.max(thick + 4, host.depth) : thick;
    const wallCenterY = host.boxMode ? -(thick + boxDepth) / 2 : -thick / 2;
    const stepY = Math.max(1.0, (u / 4) * tokens.snapFraction);
    const snapY = (val) => Math.round((val - wallCenterY) / stepY) * stepY + wallCenterY;

    if (target === 'bottom') {
      const wallsOnBottom = host.boxMode && (host.wallsOn || 'bottom') === 'bottom';
      const tubH = Math.max(7.4, host.depth - thick);
      const tubCenterY = (2.4 + tubH) / 2;
      const tubStepY = Math.max(1.0, ((tubH - 2.4) / 2) * tokens.snapFraction);
      const snapTubY = (val) => Math.round((val - tubCenterY) / tubStepY) * tubStepY + tubCenterY;

      if (n.y > 0.7) {
        p.x = snapX(p.x);
        p.z = snapZ(p.z);
        p.y = 2.4;
        n.set(0, 1, 0);
      } else if (n.y < -0.7) {
        p.x = snapX(p.x);
        p.z = snapZ(p.z);
        p.y = 0;
        n.set(0, -1, 0);
      } else {
        // Cylindrical Bottom Tub side wall: lock flush on exact radius R & snap angle cleanly!
        const angStep = Math.max(Math.PI / 32, (Math.PI / 8) * tokens.snapFraction);
        const theta = Math.round(Math.atan2(p.z, p.x) / angStep) * angStep;
        p.x = Math.cos(theta) * r;
        p.z = Math.sin(theta) * r;
        p.y = wallsOnBottom
          ? THREE.MathUtils.clamp(snapTubY(p.y), 3.4, tubH - 1.5)
          : 1.2;
        n.set(Math.cos(theta), 0, Math.sin(theta)).normalize();
      }
    } else if (n.y > 0.7) {
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = 0;
      n.set(0, 1, 0);
    } else if (n.y < -0.7) {
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      n.set(0, -1, 0);
    } else {
      // Cylindrical side wall: lock flush on radius R & snap angle cleanly
      const angStep = Math.max(Math.PI / 32, (Math.PI / 8) * tokens.snapFraction);
      const theta = Math.round(Math.atan2(p.z, p.x) / angStep) * angStep;
      p.x = Math.cos(theta) * r;
      p.z = Math.sin(theta) * r;
      p.y = THREE.MathUtils.clamp(snapY(p.y), -boxDepth + 2, -1);
      n.set(Math.cos(theta), 0, Math.sin(theta)).normalize();
    }
  } else if (host.shape === 'cube') {
    const { width, depth, cubeHeight } = getHostDimensions(host, tokens);
    const halfW = width / 2;
    const halfD = depth / 2;
    const halfH = cubeHeight / 2;
    const heightU = host.heightU ?? 3;
    const oy = ((spanZ - heightU) / 2) * u;
    const snapY = (val) => Math.round((val - oy) / step) * step + oy;

    if (Math.abs(n.y) > 0.7) {
      const sgn = Math.sign(n.y) || 1;
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      if (target === 'bottom') {
        p.y = sgn > 0 ? 2.4 : 0;
      } else {
        p.y = sgn * halfH;
      }
      n.set(0, sgn, 0);
    } else if (Math.abs(n.x) > 0.7) {
      const sgn = Math.sign(n.x) || 1;
      p.x = sgn * halfW;
      p.y = snapY(p.y);
      p.z = snapZ(p.z);
      n.set(sgn, 0, 0);
    } else {
      const sgn = Math.sign(n.z) || 1;
      p.z = sgn * halfD;
      p.x = snapX(p.x);
      p.y = snapY(p.y);
      n.set(0, 0, sgn);
    }
  } else if (host.shape === 'gamepad') {
    const style = host.gamepadStyle || 'snes';
    const { sx: s } = getGamepadScales(host);
    const thick = Math.max(1.5, host.thickness);
    const boxDepth = Math.max(thick + 6, host.depth);
    const isErgo = (host.gamepadBottom || 'flat') === 'ergonomic';
    const wallsOnBottom = host.boxMode && (host.wallsOn || 'bottom') === 'bottom';
    const floorH = wallsOnBottom ? 2.4 : isErgo ? 5.2 : 2.4;

    if (Math.abs(n.y) > 0.5) {
      p.x = Math.round((p.x - ox) / step) * step + ox;
      p.z = Math.round((p.z - oz) / step) * step + oz;
      if (target === 'bottom') {
        const sgn = n.y >= 0 ? 1 : -1;
        p.y = sgn > 0 ? floorH : 0;
        n.set(0, sgn, 0);
      } else {
        const sgn = n.y >= 0 ? 1 : -1;
        p.y = sgn > 0 ? 0 : -thick;
        n.set(0, sgn, 0);
      }
    } else {
      // Side walls of Gamepad Case: crisp vertical Y snapping + symmetrical perimeter/angular snapping!
      n.y = 0;
      if (n.lengthSq() > 1e-6) n.normalize();
      else n.set(0, 0, 1);

      if (target === 'bottom') {
        const tubH = Math.max(8.4, host.depth - thick);
        const tubCenterY = (floorH + tubH) / 2;
        const tubStepY = Math.max(1.0, ((tubH - floorH) / 2) * tokens.snapFraction);
        p.y = wallsOnBottom
          ? THREE.MathUtils.clamp(
              Math.round((p.y - tubCenterY) / tubStepY) * tubStepY + tubCenterY,
              floorH + 1.0,
              tubH - 1.5
            )
          : floorH / 2;
      } else if (host.boxMode && !wallsOnBottom) {
        const wallCenterY = -(thick + boxDepth) / 2;
        const wallStepY = Math.max(1.0, ((boxDepth - thick) / 2) * tokens.snapFraction);
        p.y = THREE.MathUtils.clamp(
          Math.round((p.y - wallCenterY) / wallStepY) * wallStepY + wallCenterY,
          -boxDepth + 2,
          -thick - 1
        );
      } else {
        p.y = -thick / 2;
      }

      // Horizontal / angular snapping along the controller's side border
      if (style === 'nes') {
        const halfW = (123 * s) / 2;
        const halfD = (53 * s) / 2;
        if (Math.abs(n.x) >= Math.abs(n.z)) {
          const sgn = Math.sign(n.x) || 1;
          p.x = sgn * halfW;
          p.z = Math.round((p.z - oz) / step) * step + oz;
          n.set(sgn, 0, 0);
        } else {
          const sgn = Math.sign(n.z) || 1;
          p.z = sgn * halfD;
          p.x = Math.round((p.x - ox) / step) * step + ox;
          n.set(0, 0, sgn);
        }
      } else if (style === 'snes') {
        const cx = 41 * s;
        const discR = 31 * s;
        const bridgeH = 26 * s;
        const angStep = Math.max(Math.PI / 32, (Math.PI / 8) * tokens.snapFraction);
        if (Math.abs(p.x) > 24 * s) {
          // Left or right SNES circular shoulder disc: lock flush to exact disc radius & snap angle symmetrically!
          const side = Math.sign(p.x) || 1;
          const centerX = side * cx;
          const theta = Math.round(Math.atan2(p.z, p.x - centerX) / angStep) * angStep;
          p.x = centerX + Math.cos(theta) * discR;
          p.z = Math.sin(theta) * discR;
          n.set(Math.cos(theta), 0, Math.sin(theta)).normalize();
        } else {
          // Flat center bridge top/bottom wall
          const sgn = Math.sign(n.z) || 1;
          p.x = Math.round((p.x - ox) / step) * step + ox;
          p.z = sgn * bridgeH;
          n.set(0, 0, sgn);
        }
      } else {
        // PSX & N64: snap along the wall's dominant axis (X or Z) to the sub-grid step for symmetrical L/R placement
        if (Math.abs(n.x) >= Math.abs(n.z)) {
          p.z = Math.round((p.z - oz) / step) * step + oz;
        } else {
          p.x = Math.round((p.x - ox) / step) * step + ox;
        }
      }
    }
  } else if (host.shape === 'sphere') {
    const { radius: r } = getHostDimensions(host, tokens);
    const { pct, flatY, isDomeOnly } = getSphereCutSpec(host, r);
    const clampedWall = Math.min(Math.max(1.2, host.wall), r / 4);
    const innerR = Math.max(4, r - clampedWall);
    const clampedFlatY = THREE.MathUtils.clamp(flatY, -r, -clampedWall - 2);
    const innerBottomY = Math.min(-clampedWall, clampedFlatY + clampedWall);

    if (target === 'bottom' && isDomeOnly) {
      // Half-Sphere / Low Dome (<= 50%) flat circular bottom lid: top (y = 2.4) & underside (y = 0)
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = n.y >= 0 ? 2.4 : 0;
      n.set(0, n.y >= 0 ? 1 : -1, 0);
    } else if (target === 'bottom' && !isDomeOnly && pct < 99.5 && n.y > 0.85 && p.y <= innerBottomY + 2.5) {
      // > 50% Lower Bowl: INSIDE flat circular floor (facing +Y)!
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = innerBottomY;
      n.set(0, 1, 0);
    } else if (pct < 99.5 && n.y < -0.85 && p.y <= clampedFlatY + 2.5) {
      // Flat outer bottom face on cut-off sphere / lower bowl (facing -Y)!
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = host.boxMode && target === 'bottom' ? clampedFlatY : flatY;
      n.set(0, -1, 0);
    } else {
      // Curved spherical surface (handles BOTH outer convex wall AND inner concave wall in Box Mode!)
      const isInnerWall = host.boxMode && p.dot(n) < 0;
      const surfR = isInnerWall ? innerR : r;
      const dir = p.clone().normalize();
      const angularStep = Math.max(0.08, step / r);
      const lonCount = Math.max(8, Math.round((Math.PI * 2) / angularStep));
      const thetaStep = (Math.PI * 2) / lonCount;
      const phi = Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1));
      const theta = Math.atan2(dir.z, dir.x);
      const sPhi = Math.round(phi / angularStep) * angularStep;
      const sTheta = Math.round(theta / thetaStep) * thetaStep;
      const outDir = new THREE.Vector3(
        Math.sin(sPhi) * Math.cos(sTheta),
        Math.cos(sPhi),
        Math.sin(sPhi) * Math.sin(sTheta)
      ).normalize();
      p.copy(outDir).multiplyScalar(surfR);
      n.copy(isInnerWall ? outDir.clone().negate() : outDir);
    }
  }

  const quat = normalToQuaternion(n);
  return {
    position: [p.x, p.y, p.z],
    normal: [n.x, n.y, n.z],
    quaternion: quat,
  };
}

/**
 * Convert a surface normal vector into a horizon-aligned Quaternion that aligns
 * local +Y with the surface normal while keeping local +X strictly horizontal
 * along Front, Back, Left, Right, Cylindrical, and Spherical side surfaces!
 */
export function normalToQuaternion(normalVec) {
  const up = new THREE.Vector3(0, 1, 0);
  const n = normalVec.clone().normalize();
  const q = new THREE.Quaternion();

  if (n.y > 0.999) {
    return q; // Identity (top flat face)
  }
  if (n.y < -0.999) {
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    return q; // Bottom flat face
  }

  // Horizon-aligned right-handed basis:
  // localY = outward normal, localX = horizontal tangent along wall, localZ = vertical along wall
  const localX = new THREE.Vector3().crossVectors(up, n).normalize();
  const localZ = new THREE.Vector3().crossVectors(localX, n).normalize();
  const basis = new THREE.Matrix4().makeBasis(localX, n, localZ);
  q.setFromRotationMatrix(basis);
  return q;
}

/**
 * Build a crisp sub-grid overlay helper for Host top AND side walls (Square, Circle, Cube),
 * drawing major cell boundaries around the exact `cols × rows` 1U grid + side-wall placing grids!
 */
export function createHostGridHelper(host, tokens, options = {}) {
  const {
    includeSides = true,
    spherePart = 'deckel',
    sideRange = null,
    bottomY = null,
    showMmLabels = false,
  } = options;
  const group = new THREE.Group();

  const u = tokens.unitMm + Math.max(0, tokens.gapMm ?? 0);
  const { width, depth, radius, cubeHeight } = getHostDimensions(host, tokens);
  const step = u * tokens.snapFraction;
  const subDivs = Math.max(1, Math.round(1 / tokens.snapFraction));

  const minorPts = [];
  const majorPts = [];
  const eps = 0.08;

  if (host.shape === 'sphere') {
    const r = radius + 0.14;
    const angularStep = Math.max(0.08, step / radius);
    const { pct, flatY, isDomeOnly, baseR } = getSphereCutSpec(host, radius);
    const maxPhiFull =
      pct < 99.5 ? Math.acos(THREE.MathUtils.clamp(flatY / radius, -1, 1)) : Math.PI;

    if (host.boxMode && spherePart === 'bottom' && isDomeOnly) {
      // Flat circular bottom lid (y = 0..2.4, radius = baseR): draw grid on BOTH inside top & underside!
      const halfCells = Math.ceil(baseR / u) + 1;
      const minCoord = -(halfCells - 0.5) * u;
      const totalSteps = (halfCells * 2 - 1) * subDivs;
      for (const lidY of [2.4 + eps, -eps]) {
        for (let i = 0; i <= totalSteps; i++) {
          const x = minCoord + i * step;
          if (Math.abs(x) >= baseR) continue;
          const isMajor = i % subDivs === 0;
          const zLim = Math.sqrt(baseR * baseR - x * x);
          (isMajor ? majorPts : minorPts).push(x, lidY, -zLim, x, lidY, zLim);
        }
        for (let j = 0; j <= totalSteps; j++) {
          const z = minCoord + j * step;
          if (Math.abs(z) >= baseR) continue;
          const isMajor = j % subDivs === 0;
          const xLim = Math.sqrt(baseR * baseR - z * z);
          (isMajor ? majorPts : minorPts).push(-xLim, lidY, z, xLim, lidY, z);
        }
      }
    } else {
      let phiStart = 0;
      let phiEnd = maxPhiFull;
      if (host.boxMode) {
        if (spherePart === 'bottom') {
          phiStart = Math.PI / 2;
          phiEnd = maxPhiFull;
        } else {
          phiStart = 0;
          phiEnd = Math.min(Math.PI / 2, maxPhiFull);
        }
      }

      // Draw spherical grid on outer surface (+ inner concave wall in Box Mode so the inside of the dome has a grid too!)
      const clampedWall = Math.min(Math.max(1.2, host.wall), radius / 4);
      const radii = host.boxMode ? [r, Math.max(4, radius - clampedWall - 0.14)] : [r];

      // Latitude rings (offset by +0.5 step so snapped positions land centered inside spherical cells)
      const latSegs = 64;
      const latCount = Math.ceil(Math.PI / angularStep);
      for (const rad of radii) {
        for (let i = 0; i <= latCount; i++) {
          const phi = (i + 0.5) * angularStep;
          if (phi <= phiStart + 0.02 || phi >= phiEnd - 0.02) continue;
          const isMajor = i % subDivs === 0;
          const target = isMajor ? majorPts : minorPts;
          const sinP = Math.sin(phi);
          const y = Math.cos(phi) * rad;
          for (let s = 0; s < latSegs; s++) {
            const t0 = (s / latSegs) * Math.PI * 2;
            const t1 = ((s + 1) / latSegs) * Math.PI * 2;
            target.push(
              sinP * Math.cos(t0) * rad, y, sinP * Math.sin(t0) * rad,
              sinP * Math.cos(t1) * rad, y, sinP * Math.sin(t1) * rad
            );
          }
        }

        // Longitude meridians
        const lonCount = Math.max(8, Math.round((Math.PI * 2) / angularStep));
        const arcSegs = 28;
        for (let j = 0; j < lonCount; j++) {
          const theta = ((j + 0.5) / lonCount) * Math.PI * 2;
          const isMajor = j % subDivs === 0;
          const target = isMajor ? majorPts : minorPts;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          for (let s = 0; s < arcSegs; s++) {
            const p0 = phiStart + (s / arcSegs) * (phiEnd - phiStart);
            const p1 = phiStart + ((s + 1) / arcSegs) * (phiEnd - phiStart);
            target.push(
              Math.sin(p0) * cosT * rad, Math.cos(p0) * rad, Math.sin(p0) * sinT * rad,
              Math.sin(p1) * cosT * rad, Math.cos(p1) * rad, Math.sin(p1) * sinT * rad
            );
          }
        }
      }

      // For >50% cut-off Sphere Lower Bowl, also draw grid on the flat inside floor & flat outer bottom!
      if (host.boxMode && spherePart === 'bottom' && pct < 99.5) {
        const clampedFlatY = THREE.MathUtils.clamp(flatY, -radius, -clampedWall - 2);
        const innerBottomY = Math.min(-clampedWall, clampedFlatY + clampedWall);
        const innerR = Math.max(4, radius - clampedWall);
        const rOutFloor = Math.sqrt(Math.max(4, radius * radius - clampedFlatY * clampedFlatY));
        const rInFloor = Math.sqrt(Math.max(2, innerR * innerR - innerBottomY * innerBottomY));
        const floorSpecs = [
          { y: innerBottomY + eps, limR: rInFloor },
          { y: clampedFlatY - eps, limR: rOutFloor },
        ];
        for (const { y, limR } of floorSpecs) {
          const halfCells = Math.ceil(limR / u) + 1;
          const minCoord = -(halfCells - 0.5) * u;
          const totalSteps = (halfCells * 2 - 1) * subDivs;
          for (let i = 0; i <= totalSteps; i++) {
            const x = minCoord + i * step;
            if (Math.abs(x) >= limR) continue;
            const isMajor = i % subDivs === 0;
            const zLim = Math.sqrt(limR * limR - x * x);
            (isMajor ? majorPts : minorPts).push(x, y, -zLim, x, y, zLim);
          }
          for (let j = 0; j <= totalSteps; j++) {
            const z = minCoord + j * step;
            if (Math.abs(z) >= limR) continue;
            const isMajor = j % subDivs === 0;
            const xLim = Math.sqrt(limR * limR - z * z);
            (isMajor ? majorPts : minorPts).push(-xLim, y, z, xLim, y, z);
          }
        }
      }
    }
  } else if (host.shape === 'square') {
    const halfGridW = (host.cols * u) / 2;
    const halfGridD = (host.rows * u) / 2;
    const totalX = Math.floor(host.cols * subDivs + 1e-6);
    const totalZ = Math.floor(host.rows * subDivs + 1e-6);
    const thick = Math.max(1.5, host.thickness);
    const wall = Math.max(1.2, host.wall);
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const innerHalfW = Math.max(2, width / 2 - clampedWall - eps);
    const innerHalfD = Math.max(2, depth / 2 - clampedWall - eps);

    // Top face grid (+ underside face grid, or inner ceiling grid when High Walls On = Top Shell)
    const sqYPlanes = bottomY !== null ? [eps, bottomY - eps] : [eps];
    for (const py of sqYPlanes) {
      for (let i = 0; i <= totalX; i++) {
        const x = -halfGridW + i * step;
        const isMajor = i % subDivs === 0;
        (isMajor ? majorPts : minorPts).push(x, py, -halfGridD, x, py, halfGridD);
      }
      if (Math.abs(-halfGridW + totalX * step - halfGridW) > 0.05) {
        majorPts.push(halfGridW, py, -halfGridD, halfGridW, py, halfGridD);
      }
      for (let j = 0; j <= totalZ; j++) {
        const z = -halfGridD + j * step;
        const isMajor = j % subDivs === 0;
        (isMajor ? majorPts : minorPts).push(-halfGridW, py, z, halfGridW, py, z);
      }
      if (Math.abs(-halfGridD + totalZ * step - halfGridD) > 0.05) {
        majorPts.push(-halfGridW, py, halfGridD, halfGridW, py, halfGridD);
      }
    }

    // Inner ceiling grid for hollow Top Shell (High Walls On = Top Shell)
    if (host.boxMode && bottomY === null) {
      const ceilY = -thick - eps;
      const gxLim = Math.min(halfGridW, innerHalfW);
      const gzLim = Math.min(halfGridD, innerHalfD);
      for (let i = 0; i <= totalX; i++) {
        const x = -halfGridW + i * step;
        if (Math.abs(x) > gxLim + 0.05) continue;
        const isMajor = i % subDivs === 0;
        (isMajor ? majorPts : minorPts).push(x, ceilY, -gzLim, x, ceilY, gzLim);
      }
      for (let j = 0; j <= totalZ; j++) {
        const z = -halfGridD + j * step;
        if (Math.abs(z) > gzLim + 0.05) continue;
        const isMajor = j % subDivs === 0;
        (isMajor ? majorPts : minorPts).push(-gxLim, ceilY, z, gxLim, ceilY, z);
      }
    }

    // Side-wall placing grids when Box Mode is active (BOTH outside AND inside of all 4 walls!)
    if (includeSides && host.boxMode) {
      const boxDepth = Math.max(thick + 4, host.depth);
      const yTop = sideRange ? sideRange[1] : -thick;
      const yBot = sideRange ? sideRange[0] : -boxDepth;
      const usableH = Math.max(0.5, yTop - yBot);
      const ySubSteps = subDivs * 2; // 2 halves at Snap=1 (top, center, bottom), subdividing cleanly for 1/2, 1/4, 1/8
      const halfW = width / 2;
      const halfD = depth / 2;

      const yLevels = [];
      for (let k = 0; k <= ySubSteps; k++) {
        const y = yBot + (k / ySubSteps) * usableH;
        const isMajor = k === 0 || k === ySubSteps || k === ySubSteps / 2;
        yLevels.push({ y, isMajor });
      }

      // Front (+Z) & Back (-Z) walls — both outer & inner faces
      for (const sgn of [-1, 1]) {
        const wallZPlanes = [
          { wz: sgn * (halfD + eps), xLim: halfGridW },
          { wz: sgn * innerHalfD, xLim: Math.min(halfGridW, innerHalfW) },
        ];
        for (const { wz, xLim } of wallZPlanes) {
          for (let i = 0; i <= totalX; i++) {
            const x = -halfGridW + i * step;
            if (Math.abs(x) > xLim + 0.05) continue;
            const isMajor = i % subDivs === 0;
            (isMajor ? majorPts : minorPts).push(x, yBot, wz, x, yTop, wz);
          }
          if (Math.abs(-halfGridW + totalX * step - halfGridW) > 0.05 && halfGridW <= xLim + 0.05) {
            majorPts.push(halfGridW, yBot, wz, halfGridW, yTop, wz);
          }
          for (const { y, isMajor } of yLevels) {
            (isMajor ? majorPts : minorPts).push(-xLim, y, wz, xLim, y, wz);
          }
        }
      }

      // Left (-X) & Right (+X) walls — both outer & inner faces
      for (const sgn of [-1, 1]) {
        const wallXPlanes = [
          { wx: sgn * (halfW + eps), zLim: halfGridD },
          { wx: sgn * innerHalfW, zLim: Math.min(halfGridD, innerHalfD) },
        ];
        for (const { wx, zLim } of wallXPlanes) {
          for (let j = 0; j <= totalZ; j++) {
            const z = -halfGridD + j * step;
            if (Math.abs(z) > zLim + 0.05) continue;
            const isMajor = j % subDivs === 0;
            (isMajor ? majorPts : minorPts).push(wx, yBot, z, wx, yTop, z);
          }
          if (Math.abs(-halfGridD + totalZ * step - halfGridD) > 0.05 && halfGridD <= zLim + 0.05) {
            majorPts.push(wx, yBot, halfGridD, wx, yTop, halfGridD);
          }
          for (const { y, isMajor } of yLevels) {
            (isMajor ? majorPts : minorPts).push(wx, y, -zLim, wx, y, zLim);
          }
        }
      }
    }
  } else if (host.shape === 'circle') {
    // Shift major cell boundaries by +0.5U so a 1U cell sits dead-center at (0, 0)
    // and every 1U element snaps cleanly to cell centers (0, ±1U, ±2U...)!
    const halfCells = Math.ceil(radius / u) + 1;
    const minCoord = -(halfCells - 0.5) * u;
    const totalSteps = (halfCells * 2 - 1) * subDivs;
    const thick = Math.max(1.5, host.thickness);
    const clampedWall = Math.min(Math.max(1.2, host.wall), radius / 3);
    const innerR = Math.max(2, radius - clampedWall);

    const circYPlanes =
      bottomY !== null
        ? [
            { py: eps, limR: radius },
            { py: bottomY - eps, limR: radius },
          ]
        : host.boxMode
        ? [
            { py: eps, limR: radius },
            { py: -thick - eps, limR: innerR },
          ]
        : [{ py: eps, limR: radius }];

    for (const { py, limR } of circYPlanes) {
      for (let i = 0; i <= totalSteps; i++) {
        const x = minCoord + i * step;
        if (Math.abs(x) >= limR) continue;
        const isMajor = i % subDivs === 0;
        const zLim = Math.sqrt(limR * limR - x * x);
        (isMajor ? majorPts : minorPts).push(x, py, -zLim, x, py, zLim);
      }
      for (let j = 0; j <= totalSteps; j++) {
        const z = minCoord + j * step;
        if (Math.abs(z) >= limR) continue;
        const isMajor = j % subDivs === 0;
        const xLim = Math.sqrt(limR * limR - z * z);
        (isMajor ? majorPts : minorPts).push(-xLim, py, z, xLim, py, z);
      }
    }

    // Cylindrical side-wall placing grid in Box Mode (BOTH outer & inner cylindrical wall!)
    if (includeSides && host.boxMode) {
      const boxDepth = Math.max(thick + 4, host.depth);
      const yBot = sideRange ? sideRange[0] : -boxDepth;
      const yTop = sideRange ? sideRange[1] : -thick;
      const wallCenterY = (yBot + yTop) / 2;
      const wallRadii = [radius + eps, Math.max(2, innerR - eps)];
      const radialCount = Math.max(8, Math.round(16 / tokens.snapFraction));
      const ringSegs = 48;
      for (const wr of wallRadii) {
        for (let i = 0; i < radialCount; i++) {
          const a = (i / radialCount) * Math.PI * 2;
          const isMajor = i % Math.max(1, Math.round(radialCount / 8)) === 0;
          const cx = Math.cos(a) * wr;
          const cz = Math.sin(a) * wr;
          (isMajor ? majorPts : minorPts).push(cx, yBot, cz, cx, yTop, cz);
        }
        // Centerline ring around cylindrical wall
        for (let i = 0; i < ringSegs; i++) {
          const a0 = (i / ringSegs) * Math.PI * 2;
          const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
          majorPts.push(
            Math.cos(a0) * wr, wallCenterY, Math.sin(a0) * wr,
            Math.cos(a1) * wr, wallCenterY, Math.sin(a1) * wr
          );
        }
      }
    }
  } else if (host.shape === 'gamepad') {
    const style = host.gamepadStyle || 'snes';
    const { sx: scale, sy: scaleY } = getGamepadScales(host);
    const halfW = width / 2;
    const halfD = depth / 2;
    const halfCellsX = Math.ceil(halfW / u) + 1;
    const halfCellsZ = Math.ceil(halfD / u) + 1;
    const minX = -(halfCellsX - 0.5) * u;
    const minZ = -(halfCellsZ - 0.5) * u;
    const stepsX = (halfCellsX * 2 - 1) * subDivs;
    const stepsZ = (halfCellsZ * 2 - 1) * subDivs;
    const thick = Math.max(1.5, host.thickness);
    const clampedWall = Math.min(Math.max(1.2, host.wall), 6.0);
    const isErgo = (host.gamepadBottom || 'flat') === 'ergonomic';

    const gpPlanes =
      bottomY !== null
        ? isErgo
          ? [{ py: eps, ins: 0.4 }]
          : [
              { py: eps, ins: 0.4 },
              { py: bottomY - eps, ins: 0.4 },
            ]
        : host.boxMode
        ? [
            { py: eps, ins: 0.4 },
            { py: -thick - eps, ins: clampedWall + 0.4 },
          ]
        : [{ py: eps, ins: 0.4 }];

    const sampleStep = 3.0;
    for (const { py, ins } of gpPlanes) {
      for (let i = 0; i <= stepsX; i++) {
        const x = minX + i * step;
        if (Math.abs(x) > halfW) continue;
        const target = i % subDivs === 0 ? majorPts : minorPts;
        let runStart = null;
        for (let z = -halfD - sampleStep; z <= halfD + sampleStep; z += sampleStep) {
          const inside = isInsideGamepad2D(x, z, style, scale, ins, scaleY);
          if (inside && runStart === null) {
            runStart = z;
          } else if (!inside && runStart !== null) {
            if (z - sampleStep - runStart > 0.5) {
              target.push(x, py, runStart, x, py, z - sampleStep);
            }
            runStart = null;
          }
        }
        if (runStart !== null) target.push(x, py, runStart, x, py, halfD);
      }

      for (let j = 0; j <= stepsZ; j++) {
        const z = minZ + j * step;
        if (Math.abs(z) > halfD) continue;
        const target = j % subDivs === 0 ? majorPts : minorPts;
        let runStart = null;
        for (let x = -halfW - sampleStep; x <= halfW + sampleStep; x += sampleStep) {
          const inside = isInsideGamepad2D(x, z, style, scale, ins, scaleY);
          if (inside && runStart === null) {
            runStart = x;
          } else if (!inside && runStart !== null) {
            if (x - sampleStep - runStart > 0.5) {
              target.push(runStart, py, z, x - sampleStep, py, z);
            }
            runStart = null;
          }
        }
        if (runStart !== null) target.push(runStart, py, z, halfW, py, z);
      }
    }

    // Outer & Inner Side-Wall Grids around the exact Gamepad perimeter (SNES / NES / PSX / N64)
    if (includeSides && host.boxMode) {
      const boxDepth = Math.max(thick + 6, host.depth);
      const yTop = sideRange ? sideRange[1] : -thick;
      const yBot = sideRange ? sideRange[0] : -boxDepth;
      const usableH = Math.max(0.5, yTop - yBot);
      const ySubSteps = subDivs * 2;
      const yLevels = [];
      for (let k = 0; k <= ySubSteps; k++) {
        const y = yBot + (k / ySubSteps) * usableH;
        const isMajor = k === 0 || k === ySubSteps || k === ySubSteps / 2;
        yLevels.push({ y, isMajor });
      }

      // 2D Marching-Squares contour extractor for exact concave/convex gamepad perimeter segments
      const extractContourSegments = (ins) => {
        const cell = 5.0;
        const nx = Math.ceil((width + cell * 4) / cell);
        const nz = Math.ceil((depth + cell * 4) / cell);
        const x0 = -(nx * cell) / 2;
        const z0 = -(nz * cell) / 2;
        const grid = new Uint8Array((nx + 1) * (nz + 1));
        for (let iz = 0; iz <= nz; iz++) {
          const pz = z0 + iz * cell;
          for (let ix = 0; ix <= nx; ix++) {
            const px = x0 + ix * cell;
            grid[iz * (nx + 1) + ix] = isInsideGamepad2D(px, pz, style, scale, ins, scaleY) ? 1 : 0;
          }
        }
        const segs = [];
        for (let iz = 0; iz < nz; iz++) {
          const pz = z0 + iz * cell;
          for (let ix = 0; ix < nx; ix++) {
            const px = x0 + ix * cell;
            const c0 = grid[iz * (nx + 1) + ix];
            const c1 = grid[iz * (nx + 1) + ix + 1];
            const c2 = grid[(iz + 1) * (nx + 1) + ix + 1];
            const c3 = grid[(iz + 1) * (nx + 1) + ix];
            const mask = c0 | (c1 << 1) | (c2 << 2) | (c3 << 3);
            if (mask === 0 || mask === 15) continue;
            const eTop = [px + cell * 0.5, pz];
            const eRight = [px + cell, pz + cell * 0.5];
            const eBot = [px + cell * 0.5, pz + cell];
            const eLeft = [px, pz + cell * 0.5];
            const table = {
              1: [[eLeft, eTop]],
              2: [[eTop, eRight]],
              3: [[eLeft, eRight]],
              4: [[eRight, eBot]],
              5: [[eLeft, eTop], [eRight, eBot]],
              6: [[eTop, eBot]],
              7: [[eLeft, eBot]],
              8: [[eBot, eLeft]],
              9: [[eBot, eTop]],
              10: [[eTop, eRight], [eBot, eLeft]],
              11: [[eBot, eRight]],
              12: [[eRight, eLeft]],
              13: [[eRight, eTop]],
              14: [[eTop, eLeft]],
            };
            const pairs = table[mask];
            if (pairs) {
              for (const [pA, pB] of pairs) segs.push([pA[0], pA[1], pB[0], pB[1]]);
            }
          }
        }
        return segs;
      };

      const wallSpecs = [
        { ins: -eps }, // Outer perimeter wall
        { ins: clampedWall + eps }, // Inner hollow perimeter wall
      ];
      for (const { ins } of wallSpecs) {
        const segs = extractContourSegments(ins);
        for (const [ax, az, bx, bz] of segs) {
          for (const { y, isMajor } of yLevels) {
            (isMajor ? majorPts : minorPts).push(ax, y, az, bx, y, bz);
          }
        }
        // Vertical wall grid lines wherever perimeter crosses X or Z snap lines
        const vertEvery = Math.max(1, Math.round(step / 5.0));
        for (let idx = 0; idx < segs.length; idx += vertEvery) {
          const [ax, az] = segs[idx];
          const isMajor = idx % (vertEvery * subDivs) === 0;
          (isMajor ? majorPts : minorPts).push(ax, yBot, az, ax, yTop, az);
        }
      }
    }
  } else if (host.shape === 'cube') {
    const halfW = width / 2;
    const halfD = depth / 2;
    const halfH = cubeHeight / 2;
    const heightU = host.heightU ?? 3;
    const halfGridW = (host.cols * u) / 2;
    const halfGridD = (host.rows * u) / 2;
    const halfGridH = (heightU * u) / 2;
    const totalX = Math.floor(host.cols * subDivs + 1e-6);
    const totalZ = Math.floor(host.rows * subDivs + 1e-6);
    const totalY = Math.floor(heightU * subDivs + 1e-6);

    const drawRectGrid = (
      uCount,
      vCount,
      halfU,
      halfV,
      emitLine
    ) => {
      for (let i = 0; i <= uCount; i++) {
        const uu = -halfU + i * step;
        emitLine(i % subDivs === 0, uu, -halfV, uu, halfV);
      }
      if (Math.abs(-halfU + uCount * step - halfU) > 0.05) {
        emitLine(true, halfU, -halfV, halfU, halfV);
      }
      for (let j = 0; j <= vCount; j++) {
        const vv = -halfV + j * step;
        emitLine(j % subDivs === 0, -halfU, vv, halfU, vv);
      }
      if (Math.abs(-halfV + vCount * step - halfV) > 0.05) {
        emitLine(true, -halfU, halfV, halfU, halfV);
      }
    };

    // Top (+Y) & Bottom (-Y) / Inner Ceiling faces: cols × rows
    const thick = Math.max(1.5, host.thickness);
    const clampedWall = Math.min(Math.max(1.2, host.wall), Math.min(width, depth) / 4);
    const innerHalfW = Math.max(2, halfW - clampedWall - eps);
    const innerHalfD = Math.max(2, halfD - clampedWall - eps);
    const ty = halfH + eps;
    drawRectGrid(totalX, totalZ, halfGridW, halfGridD, (maj, x0, z0, x1, z1) => {
      (maj ? majorPts : minorPts).push(x0, ty, z0, x1, ty, z1);
    });
    if (!host.boxMode) {
      const by = -(halfH + eps);
      drawRectGrid(totalX, totalZ, halfGridW, halfGridD, (maj, x0, z0, x1, z1) => {
        (maj ? majorPts : minorPts).push(x0, by, z0, x1, by, z1);
      });
    } else if (bottomY !== null) {
      const by = bottomY - eps;
      drawRectGrid(totalX, totalZ, halfGridW, halfGridD, (maj, x0, z0, x1, z1) => {
        (maj ? majorPts : minorPts).push(x0, by, z0, x1, by, z1);
      });
    } else {
      // Inner ceiling of hollow Cube Top Shell
      const ceilY = halfH - thick - eps;
      const gxLim = Math.min(halfGridW, innerHalfW);
      const gzLim = Math.min(halfGridD, innerHalfD);
      for (let i = 0; i <= totalX; i++) {
        const x = -halfGridW + i * step;
        if (Math.abs(x) > gxLim + 0.05) continue;
        (i % subDivs === 0 ? majorPts : minorPts).push(x, ceilY, -gzLim, x, ceilY, gzLim);
      }
      for (let j = 0; j <= totalZ; j++) {
        const z = -halfGridD + j * step;
        if (Math.abs(z) > gzLim + 0.05) continue;
        (j % subDivs === 0 ? majorPts : minorPts).push(-gxLim, ceilY, z, gxLim, ceilY, z);
      }
    }

    // All 4 Side faces covered completely: Front/Back (cols × heightU) & Left/Right (rows × heightU)
    // Plus inner side wall grids when Box Mode is active!
    if (includeSides) {
      for (const sgn of [-1, 1]) {
        const wz = sgn * (halfD + eps);
        drawRectGrid(totalX, totalY, halfGridW, halfGridH, (maj, x0, y0, x1, y1) => {
          (maj ? majorPts : minorPts).push(x0, y0, wz, x1, y1, wz);
        });
        const wx = sgn * (halfW + eps);
        drawRectGrid(totalZ, totalY, halfGridD, halfGridH, (maj, z0, y0, z1, y1) => {
          (maj ? majorPts : minorPts).push(wx, y0, z0, wx, y1, z1);
        });

        if (host.boxMode) {
          const iWz = sgn * innerHalfD;
          const gxLim = Math.min(halfGridW, innerHalfW);
          const gyTop = Math.min(halfGridH, halfH - thick - eps);
          const gyBot = -halfGridH;
          for (let i = 0; i <= totalX; i++) {
            const x = -halfGridW + i * step;
            if (Math.abs(x) > gxLim + 0.05) continue;
            (i % subDivs === 0 ? majorPts : minorPts).push(x, gyBot, iWz, x, gyTop, iWz);
          }
          for (let k = 0; k <= totalY; k++) {
            const y = -halfGridH + k * step;
            if (y > gyTop + 0.05) continue;
            (k % subDivs === 0 ? majorPts : minorPts).push(-gxLim, y, iWz, gxLim, y, iWz);
          }

          const iWx = sgn * innerHalfW;
          const gzLim = Math.min(halfGridD, innerHalfD);
          for (let j = 0; j <= totalZ; j++) {
            const z = -halfGridD + j * step;
            if (Math.abs(z) > gzLim + 0.05) continue;
            (j % subDivs === 0 ? majorPts : minorPts).push(iWx, gyBot, z, iWx, gyTop, z);
          }
          for (let k = 0; k <= totalY; k++) {
            const y = -halfGridH + k * step;
            if (y > gyTop + 0.05) continue;
            (k % subDivs === 0 ? majorPts : minorPts).push(iWx, y, -gzLim, iWx, y, gzLim);
          }
        }
      }
    }
  }

  const addThickGridBars = (pts, thickness, color, opacity) => {
    const segCount = Math.floor(pts.length / 6);
    if (segCount === 0) return;
    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    const barMat = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 0.99,
      opacity,
    });
    const inst = new THREE.InstancedMesh(barGeo, barMat, segCount);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const mat = new THREE.Matrix4();

    for (let i = 0; i < segCount; i++) {
      const o = i * 6;
      p0.set(pts[o], pts[o + 1], pts[o + 2]);
      p1.set(pts[o + 3], pts[o + 4], pts[o + 5]);
      dir.subVectors(p1, p0);
      const len = dir.length();
      if (len < 1e-4) {
        mat.makeScale(0, 0, 0);
        inst.setMatrixAt(i, mat);
        continue;
      }
      mid.addVectors(p0, p1).multiplyScalar(0.5);
      dir.divideScalar(len);
      if (dir.dot(zAxis) < -0.9999) {
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
      } else {
        quat.setFromUnitVectors(zAxis, dir);
      }
      scale.set(thickness, thickness, len + thickness * 0.5);
      mat.compose(mid, quat, scale);
      inst.setMatrixAt(i, mat);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };

  // M3 Neutral Variant adaptive grid rulings:
  // Cap Brim Charcoal on light/medium hosts, Mint Chalk on very dark hosts
  const hostCol = new THREE.Color(getFilamentColor(host.colorSlot ?? 1));
  const lum = hostCol.r * 0.2126 + hostCol.g * 0.7152 + hostCol.b * 0.0722;
  if (lum < 0.14) {
    addThickGridBars(minorPts, 0.20, 0xb3c1bb, 0.26);
    addThickGridBars(majorPts, 0.36, 0xd8e4d8, 0.50);
  } else {
    addThickGridBars(minorPts, 0.20, 0x222929, 0.38);
    addThickGridBars(majorPts, 0.36, 0x161b1b, 0.72);
  }

  // Optional L-shaped XY coordinate ruler next to each surface (same adaptive color as grid lines!)
  // Shown on 1 and 1/2 U steps for ALL 4 host shapes (Square, Cube, Circle, and Sphere Dome!)
  if (showMmLabels) {
    const labelSubDivs = tokens.snapFraction >= 0.75 ? 1 : 2; // 1 step -> every 1U; 1/2, 1/4, 1/8 -> every 1/2U
    const labelStep = u / labelSubDivs;
    const topY = host.shape === 'cube' ? cubeHeight / 2 + 0.18 : 0.18;
    const lblMajorHex = lum < 0.14 ? '#d8e4d8' : '#161b1b';
    const lblMinorHex = lum < 0.14 ? '#b3c1bb' : '#222929';
    const axisHex = lum < 0.14 ? 0xd8e4d8 : 0x161b1b;
    const lblMajorOp = lum < 0.14 ? 0.88 : 0.90;
    const lblMinorOp = lum < 0.14 ? 0.56 : 0.62;
    const rulerPts = [];

    const fmtMm = (v, isLast = false) => {
      const rounded = Math.round(v * 10) / 10;
      const str = Math.abs(rounded - Math.round(rounded)) < 0.05 ? String(Math.round(rounded)) : rounded.toFixed(1);
      return isLast ? `${str}mm` : str;
    };

    const addMmLabel = (text, x, y, z, isMajor, rotX = -Math.PI / 2, rotY = 0) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const fontPx = isMajor ? 34 : 26;
      ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
      const textW = Math.ceil(ctx.measureText(text).width);
      canvas.width = Math.max(32, textW + 12);
      canvas.height = fontPx + 10;
      ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isMajor ? lblMajorHex : lblMinorHex;
      ctx.fillText(text, canvas.width / 2, canvas.height / 2);

      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const planeH = isMajor ? 2.7 : 2.1;
      const planeW = planeH * (canvas.width / canvas.height);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(planeW, planeH),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: isMajor ? lblMajorOp : lblMinorOp,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = rotY;
      mesh.rotation.x = rotX;
      mesh.position.set(x, y, z);
      group.add(mesh);
    };

    // Helper: draw a clean L-shaped XY coordinate axis pair around a horizontal surface at yPlane
    const drawHorizontalLRuler = (halfX, halfZ, axisX, axisZ, yPlane, countX, countZ) => {
      // X-axis bar (along front +Z) & Y-axis bar (along left -X), meeting cleanly at corner (axisX, axisZ)
      rulerPts.push(axisX, yPlane, axisZ, halfX, yPlane, axisZ);
      rulerPts.push(axisX, yPlane, axisZ, axisX, yPlane, -halfZ);

      for (let i = 0; i <= countX; i++) {
        const mm = i * labelStep;
        const x = -halfX + mm;
        const isMaj = i % labelSubDivs === 0;
        const tickLen = isMaj ? 1.3 : 0.8;
        rulerPts.push(x, yPlane, axisZ, x, yPlane, axisZ + tickLen);
        addMmLabel(fmtMm(mm, i === countX), x, yPlane + 0.04, axisZ + 2.5, isMaj);
      }
      for (let j = 0; j <= countZ; j++) {
        const mm = j * labelStep;
        const z = halfZ - mm; // 0 at front-left origin, increasing toward -Z (classic XY coordinate system!)
        const isMaj = j % labelSubDivs === 0;
        const tickLen = isMaj ? 1.3 : 0.8;
        rulerPts.push(axisX, yPlane, z, axisX - tickLen, yPlane, z);
        if (j > 0) {
          addMmLabel(fmtMm(mm, j === countZ), axisX - 3.0, yPlane + 0.04, z, isMaj);
        }
      }
    };

    // Helper: draw a vertical height axis ruler stepping in the EXACT same labelStep (1U / 1/2U) as X & Y!
    const drawVerticalAxisRuler = (vAxisX, vAxisZ, yBot, yTop) => {
      const hSpan = Math.max(1, yTop - yBot);
      rulerPts.push(vAxisX, yBot, vAxisZ, vAxisX, yTop, vAxisZ);
      const countV = Math.floor(hSpan / labelStep + 1e-6);
      for (let k = 0; k <= countV; k++) {
        const mm = k * labelStep;
        const y = yBot + mm;
        const isTopExact = Math.abs(hSpan - mm) < 0.25;
        // Skip a tick that sits too close (< 4 mm) to the top cap label so numbers never overlap
        if (!isTopExact && hSpan - mm < 4.0) continue;
        const isMaj = k % labelSubDivs === 0 || isTopExact;
        rulerPts.push(vAxisX, y, vAxisZ, vAxisX - (isMaj ? 1.2 : 0.7), y, vAxisZ);
        addMmLabel(fmtMm(mm, isTopExact), vAxisX - 3.2, y, vAxisZ, isMaj, 0, 0);
      }
      // Always show the exact top height cap if hSpan isn't an exact multiple of labelStep
      if (Math.abs(hSpan - countV * labelStep) >= 0.25) {
        rulerPts.push(vAxisX, yTop, vAxisZ, vAxisX - 1.2, yTop, vAxisZ);
        addMmLabel(fmtMm(hSpan, true), vAxisX - 3.2, yTop, vAxisZ, true, 0, 0);
      }
    };

    if (host.shape === 'square' || host.shape === 'cube') {
      const halfGridW = (host.cols * u) / 2;
      const halfGridD = (host.rows * u) / 2;
      const axisZ = depth / 2 + 1.4;
      const axisX = -(width / 2) - 1.4;
      const countX = Math.round(host.cols * labelSubDivs);
      const countZ = Math.round(host.rows * labelSubDivs);
      const rimY = includeSides && host.boxMode && sideRange ? sideRange[1] + 0.18 : topY;

      drawHorizontalLRuler(halfGridW, halfGridD, axisX, axisZ, rimY, countX, countZ);

      // Vertical Z-height axis bar on Front (+Z) left edge when Box Mode has side walls
      if (includeSides && host.boxMode) {
        const thick = Math.max(1.5, host.thickness);
        const boxDepth = Math.max(thick + 4, host.depth);
        const yBot = sideRange ? sideRange[0] : host.shape === 'cube' ? -cubeHeight / 2 : -boxDepth;
        const yTop = sideRange ? sideRange[1] : host.shape === 'cube' ? cubeHeight / 2 : -thick;
        drawVerticalAxisRuler(-(width / 2) - 1.4, depth / 2 + 0.15, yBot, yTop);
      }
    } else if (host.shape === 'circle') {
      const diaU = Math.max(1, Math.round(host.diameterU ?? 5));
      const halfGrid = (diaU * u) / 2;
      const count = Math.round(diaU * labelSubDivs);
      const axisZ = radius + 1.4;
      const axisX = -radius - 1.4;
      const rimY = includeSides && host.boxMode && sideRange ? sideRange[1] + 0.18 : topY;

      drawHorizontalLRuler(halfGrid, halfGrid, axisX, axisZ, rimY, count, count);

      if (includeSides && host.boxMode) {
        const thick = Math.max(1.5, host.thickness);
        const boxDepth = Math.max(thick + 4, host.depth);
        const yBot = sideRange ? sideRange[0] : -boxDepth;
        const yTop = sideRange ? sideRange[1] : -thick;
        drawVerticalAxisRuler(-radius - 1.4, 0, yBot, yTop);
      }
    } else if (host.shape === 'gamepad') {
      const spanUX = Math.max(1, Math.floor(width / u));
      const spanUZ = Math.max(1, Math.floor(depth / u));
      const halfGridW = (spanUX * u) / 2;
      const halfGridD = (spanUZ * u) / 2;
      const axisZ = depth / 2 + 1.4;
      const axisX = -(width / 2) - 1.4;
      const countX = Math.round(spanUX * labelSubDivs);
      const countZ = Math.round(spanUZ * labelSubDivs);
      const rimY = includeSides && host.boxMode && sideRange ? sideRange[1] + 0.18 : topY;

      drawHorizontalLRuler(halfGridW, halfGridD, axisX, axisZ, rimY, countX, countZ);

      if (includeSides && host.boxMode) {
        const thick = Math.max(1.5, host.thickness);
        const boxDepth = Math.max(thick + 6, host.depth);
        const yBot = sideRange ? sideRange[0] : -boxDepth;
        const yTop = sideRange ? sideRange[1] : -thick;
        drawVerticalAxisRuler(-(width / 2) - 1.4, depth / 2 + 0.15, yBot, yTop);
      }
    } else if (host.shape === 'sphere') {
      const { pct, flatY, isDomeOnly, domeFloorY, baseR } = getSphereCutSpec(host, radius);
      const clampedWall = Math.min(Math.max(1.2, host.wall), radius / 4);
      let limR = baseR;
      let planeY = domeFloorY + 0.18;

      if (host.boxMode && spherePart === 'bottom') {
        if (isDomeOnly) {
          limR = baseR;
          planeY = 2.4 + 0.18;
        } else {
          const clampedFlatY = THREE.MathUtils.clamp(flatY, -radius, -clampedWall - 2);
          limR = pct < 99.5 ? Math.sqrt(Math.max(4, radius * radius - clampedFlatY * clampedFlatY)) : radius;
          planeY = clampedFlatY - 0.18;
        }
      }

      const spanU = Math.max(1, Math.floor((limR * 2) / u));
      const halfGrid = (spanU * u) / 2;
      const count = Math.round(spanU * labelSubDivs);
      const axisZ = limR + 1.4;
      const axisX = -limR - 1.4;

      drawHorizontalLRuler(halfGrid, halfGrid, axisX, axisZ, planeY, count, count);

      // Vertical dome height ruler on left edge for the upper dome
      if (spherePart !== 'bottom') {
        drawVerticalAxisRuler(-limR - 1.4, 0, domeFloorY, radius);
      }
    }

    if (rulerPts.length > 0) {
      addThickGridBars(rulerPts, 0.34, axisHex, lum < 0.14 ? 0.65 : 0.80);
    }
  }

  return group;
}
