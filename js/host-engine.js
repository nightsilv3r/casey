import * as THREE from 'three';
import { csgSubtract, csgUnion } from './csg-engine.js';
import { getFilamentColor } from './state.js';
import {
  extrudeVertical,
  makeBox,
  makeCylinder,
  makeRing,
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
  const pocketR = p.dia / 2 + 0.1; // +0.2 mm FDM hole clearance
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

/**
 * Compute physical dimensions (mm) of the host surface from U grid units + design tokens.
 */
export function getHostDimensions(host, tokens) {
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
  const lipThick = Math.max(1.4, Math.min(2.0, clampedWall * 0.7));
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

  if (host.shape === 'square' || host.shape === 'cube') {
    const clampedWall = Math.min(wall, Math.min(width, depth) / 4);
    const cr = host.shape === 'square' ? Math.max(0.2, host.cornerRadius ?? 3.5) : 2.0;
    const innerCR = Math.max(0.5, cr - clampedWall);
    const cornerPull = Math.max(0, innerCR - bossOuterR) * 0.32;
    const bx = Math.max(0, width / 2 - clampedWall - clearance - bossOuterR - cornerPull);
    const bz = Math.max(0, depth / 2 - clampedWall - clearance - bossOuterR - cornerPull);
    return [
      [-bx, -bz],
      [bx, -bz],
      [-bx, bz],
      [bx, bz],
    ];
  }

  // Circle & Sphere: 4 radial positions at 45° diagonals tucked strictly inside the alignment lip
  const clampedWall = host.shape === 'sphere' ? Math.min(wall, radius / 4) : Math.min(wall, radius / 3);
  let rInner;
  if (host.shape === 'sphere') {
    const lipSpec = getSphereLipSpec(host, radius, clampedWall);
    rInner = lipSpec.lipOnTop
      ? Math.max(bossOuterR + 1, lipSpec.grooveInnerR - bossOuterR - 0.3)
      : Math.max(bossOuterR + 1, lipSpec.baseR - clampedWall - clearance - bossOuterR);
  } else {
    rInner = Math.max(bossOuterR + 1, radius - clampedWall - clearance - bossOuterR);
  }
  return [45, 135, 225, 315].map((deg) => {
    const rad = THREE.MathUtils.degToRad(deg);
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
    return makeCylinder(outerR, outerR, pocketH + 0.25, 24, x, yBase - 0.25, z);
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
      return extrudeVertical(outerShape, thick, -thick, false);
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
        const bossH = connType === 'magnets' ? magSpec.pocketH + 0.6 : 3.8;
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
      const bossBottomY = -boxDepth + (connType === 'magnets' ? magSpec.pocketH + 0.2 : 3.4);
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
      return makeCylinder(r, r, thick, 64, 0, -thick, 0);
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
        const bossH = connType === 'magnets' ? magSpec.pocketH + 0.6 : 3.8;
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
      const bossBottomY = -boxDepth + (connType === 'magnets' ? magSpec.pocketH + 0.2 : 3.4);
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
      return new THREE.BoxGeometry(width, cubeHeight, depth);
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
        const bossH = connType === 'magnets' ? magSpec.pocketH + 0.6 : 3.8;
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
      const bossBottomY = -halfH + (connType === 'magnets' ? magSpec.pocketH + 0.2 : 3.4);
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
      return buildSolidSphere(radius, flatY);
    }

    // Hollow Printable Upper Dome / Hemisphere Deckel
    const clampedWall = Math.min(wall, radius / 4);
    const lipSpec = getSphereLipSpec(host, radius, clampedWall);
    const shell = buildHollowUpperHemisphere(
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
    const geos = [shell];
    const cavities = [];

    if (connType !== 'lip') {
      const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
      const bBottom = domeFloorY + 0.2;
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

        // Radial structural rib above the alignment lip zone (y >= domeFloorY + 2.8) fusing the boss solidly into the dome wall
        const ribY0 = domeFloorY + 2.8;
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
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + 0.8 : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              makeCylinder(
                magSpec.pocketR,
                magSpec.pocketR,
                magSpec.pocketH + 1.0,
                24,
                bx,
                topBossY - magSpec.pocketH,
                bz
              )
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
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + 0.8 : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              makeCylinder(
                magSpec.pocketR,
                magSpec.pocketR,
                magSpec.pocketH + 1.0,
                24,
                bx,
                topBossY - magSpec.pocketH,
                bz
              )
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
        const topBossY = tubH - (connType === 'magnets' ? magSpec.pocketH + 0.8 : 4.0);
        const colH = Math.max(3.5, topBossY - plateThick) + 0.25;
        for (const [bx, bz] of positions) {
          geos.push(makeCylinder(bossOuterR, bossOuterR, colH, 24, bx, plateThick - 0.25, bz));
          if (connType === 'magnets') {
            cavities.push(
              makeCylinder(
                magSpec.pocketR,
                magSpec.pocketR,
                magSpec.pocketH + 1.0,
                24,
                bx,
                topBossY - magSpec.pocketH,
                bz
              )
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

    if (isDomeOnly) {
      // Half-Sphere (<= 50%) Bottom Part = Flat Circular Lid with either upward lip or recessed ring groove
      geos.push(makeCylinder(baseR, baseR, plateThick, 64, 0, 0, 0));
      if (lipSpec.lipOnTop) {
        // Recessed ring groove carved into top of flat plate to receive the Top Dome's downward lip
        cavities.push(
          makeRing(
            lipSpec.grooveOuterR,
            lipSpec.grooveInnerR,
            lipSpec.grooveDepth + 0.5,
            plateThick - lipSpec.grooveDepth
          )
        );
      } else {
        geos.push(makeRing(lipSpec.lipOuterR, lipSpec.lipInnerR, 2.6, plateThick - 0.2));
      }

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, plateThick, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, plateThick, host);
          if (cav) cavities.push(cav);
        }
      }
    } else {
      // > 50% Sphere Bottom Part = Hollow Lower Bowl sliced flat at flatY
      geos.push(
        buildHollowLowerHemisphere(radius, clampedWall, flatY, {
          withLip: !lipSpec.lipOnTop,
          clearance: lipSpec.clearance,
          lipOuterR: lipSpec.lipOuterR,
          lipInnerR: lipSpec.lipInnerR,
          lipH: 2.6,
        })
      );

      if (connType !== 'lip') {
        const positions = getScalingConnectorPositions(host, tokens, bossOuterR);
        const sphereBossY = -(magSpec.pocketH + 0.2);
        for (const [bx, bz] of positions) {
          const boss = buildBottomConnectorBoss(connType, bx, bz, sphereBossY, host);
          if (boss) geos.push(boss);
          const cav = buildBottomConnectorCavity(connType, bx, bz, sphereBossY, host);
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
  } else if (host.shape === 'sphere') {
    const { radius: r } = getHostDimensions(host, tokens);
    const { pct, flatY, isDomeOnly } = getSphereCutSpec(host, r);
    if (target === 'bottom' && isDomeOnly) {
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = n.y >= 0 ? 2.4 : 0;
      n.set(0, n.y >= 0 ? 1 : -1, 0);
    } else if (pct < 99.5 && n.y < -0.85) {
      // Flat bottom face on half-sphere / 3/4 sphere
      p.x = snapX(p.x);
      p.z = snapZ(p.z);
      p.y = flatY;
      n.set(0, -1, 0);
    } else {
      const dir = p.clone().normalize();
      const angularStep = Math.max(0.08, step / r);
      const phi = Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1));
      const theta = Math.atan2(dir.z, dir.x);
      const sPhi = Math.round(phi / angularStep) * angularStep;
      const sTheta = Math.round(theta / angularStep) * angularStep;
      n.set(
        Math.sin(sPhi) * Math.cos(sTheta),
        Math.cos(sPhi),
        Math.sin(sPhi) * Math.sin(sTheta)
      ).normalize();
      p.copy(n).multiplyScalar(r);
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
    }
  } else if (host.shape === 'square') {
    const halfGridW = (host.cols * u) / 2;
    const halfGridD = (host.rows * u) / 2;
    const totalX = Math.floor(host.cols * subDivs + 1e-6);
    const totalZ = Math.floor(host.rows * subDivs + 1e-6);

    // Top face grid (+ optional underside face grid at bottomY - eps)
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

    // Side-wall placing grids when Box Mode is active (frames the exact usable hollow wall)
    if (includeSides && host.boxMode) {
      const thick = Math.max(1.5, host.thickness);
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

      // Front (+Z) & Back (-Z) walls
      for (const sgn of [-1, 1]) {
        const wz = sgn * (halfD + eps);
        for (let i = 0; i <= totalX; i++) {
          const x = -halfGridW + i * step;
          const isMajor = i % subDivs === 0;
          (isMajor ? majorPts : minorPts).push(x, yBot, wz, x, yTop, wz);
        }
        if (Math.abs(-halfGridW + totalX * step - halfGridW) > 0.05) {
          majorPts.push(halfGridW, yBot, wz, halfGridW, yTop, wz);
        }
        for (const { y, isMajor } of yLevels) {
          (isMajor ? majorPts : minorPts).push(-halfGridW, y, wz, halfGridW, y, wz);
        }
      }

      // Left (-X) & Right (+X) walls
      for (const sgn of [-1, 1]) {
        const wx = sgn * (halfW + eps);
        for (let j = 0; j <= totalZ; j++) {
          const z = -halfGridD + j * step;
          const isMajor = j % subDivs === 0;
          (isMajor ? majorPts : minorPts).push(wx, yBot, z, wx, yTop, z);
        }
        if (Math.abs(-halfGridD + totalZ * step - halfGridD) > 0.05) {
          majorPts.push(wx, yBot, halfGridD, wx, yTop, halfGridD);
        }
        for (const { y, isMajor } of yLevels) {
          (isMajor ? majorPts : minorPts).push(wx, y, -halfGridD, wx, y, halfGridD);
        }
      }
    }
  } else if (host.shape === 'circle') {
    // Shift major cell boundaries by +0.5U so a 1U cell sits dead-center at (0, 0)
    // and every 1U element snaps cleanly to cell centers (0, ±1U, ±2U...)!
    const halfCells = Math.ceil(radius / u) + 1;
    const minCoord = -(halfCells - 0.5) * u;
    const totalSteps = (halfCells * 2 - 1) * subDivs;

    const circYPlanes = bottomY !== null ? [eps, bottomY - eps] : [eps];
    for (const py of circYPlanes) {
      for (let i = 0; i <= totalSteps; i++) {
        const x = minCoord + i * step;
        if (Math.abs(x) >= radius) continue;
        const isMajor = i % subDivs === 0;
        const zLim = Math.sqrt(radius * radius - x * x);
        (isMajor ? majorPts : minorPts).push(x, py, -zLim, x, py, zLim);
      }
      for (let j = 0; j <= totalSteps; j++) {
        const z = minCoord + j * step;
        if (Math.abs(z) >= radius) continue;
        const isMajor = j % subDivs === 0;
        const xLim = Math.sqrt(radius * radius - z * z);
        (isMajor ? majorPts : minorPts).push(-xLim, py, z, xLim, py, z);
      }
    }

    // Cylindrical side-wall placing grid in Box Mode
    if (includeSides && host.boxMode) {
      const thick = Math.max(1.5, host.thickness);
      const boxDepth = Math.max(thick + 4, host.depth);
      const yBot = sideRange ? sideRange[0] : -boxDepth;
      const yTop = sideRange ? sideRange[1] : 0;
      const wallCenterY = (yBot + yTop) / 2;
      const rOut = radius + eps;
      const radialCount = Math.max(8, Math.round(16 / tokens.snapFraction));
      for (let i = 0; i < radialCount; i++) {
        const a = (i / radialCount) * Math.PI * 2;
        const isMajor = i % Math.max(1, Math.round(radialCount / 8)) === 0;
        const cx = Math.cos(a) * rOut;
        const cz = Math.sin(a) * rOut;
        (isMajor ? majorPts : minorPts).push(cx, yBot, cz, cx, yTop, cz);
      }
      // Centerline ring around cylindrical wall
      const ringSegs = 48;
      for (let i = 0; i < ringSegs; i++) {
        const a0 = (i / ringSegs) * Math.PI * 2;
        const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
        majorPts.push(
          Math.cos(a0) * rOut, wallCenterY, Math.sin(a0) * rOut,
          Math.cos(a1) * rOut, wallCenterY, Math.sin(a1) * rOut
        );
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

    // Top (+Y) & Bottom (-Y) faces: cols × rows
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
    }

    // All 4 Side faces covered completely: Front/Back (cols × heightU) & Left/Right (rows × heightU)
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

  // Optional crisp millimeter ruler labels along the front (+Z) & left (-X) edges of the Top Shell
  // Shown strictly on the 1 and 1/2 U steps (never cluttering 1/4 or 1/8 sub-lines!)
  if (showMmLabels && (host.shape === 'square' || host.shape === 'cube' || host.shape === 'circle')) {
    const labelSubDivs = tokens.snapFraction >= 0.75 ? 1 : 2; // 1 step -> every 1U; 1/2, 1/4, 1/8 -> every 1/2U
    const labelStep = u / labelSubDivs;
    const topY = host.shape === 'cube' ? cubeHeight / 2 + 0.18 : 0.18;

    const fmtMm = (v, isLast = false) => {
      const rounded = Math.round(v * 10) / 10;
      const str = Math.abs(rounded - Math.round(rounded)) < 0.05 ? String(Math.round(rounded)) : rounded.toFixed(1);
      return isLast ? `${str}mm` : str;
    };

    const addMmLabel = (text, x, y, z, isMajor, rotX = -Math.PI / 2, rotY = 0) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const fontPx = isMajor ? 36 : 28;
      ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
      const textW = Math.ceil(ctx.measureText(text).width);
      canvas.width = Math.max(32, textW + 14);
      canvas.height = fontPx + 12;
      ctx.font = `700 ${fontPx}px "Roboto Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isMajor ? '#e8efe8' : '#9aa8a4';
      ctx.fillText(text, canvas.width / 2, canvas.height / 2);

      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const planeH = isMajor ? 3.2 : 2.5;
      const planeW = planeH * (canvas.width / canvas.height);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(planeW, planeH),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: isMajor ? 0.92 : 0.72,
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

    // Place horizontal border labels at the rim top (for Bottom Tub with sideRange, put at yTop of the tub!)
    const rimY =
      includeSides && host.boxMode && sideRange
        ? sideRange[1] + 0.18
        : topY;

    if (host.shape === 'square' || host.shape === 'cube') {
      const halfGridW = (host.cols * u) / 2;
      const halfGridD = (host.rows * u) / 2;
      const frontZ = depth / 2 + 2.8;
      const leftX = -(width / 2) - 3.8;
      const countX = Math.round(host.cols * labelSubDivs);
      const countZ = Math.round(host.rows * labelSubDivs);

      for (let i = 0; i <= countX; i++) {
        const mm = i * labelStep;
        const x = -halfGridW + mm;
        addMmLabel(fmtMm(mm, i === countX), x, rimY, frontZ, i % labelSubDivs === 0);
      }
      for (let j = 0; j <= countZ; j++) {
        const mm = j * labelStep;
        const z = -halfGridD + mm;
        addMmLabel(fmtMm(mm, j === countZ), leftX, rimY, z, j % labelSubDivs === 0);
      }

      // Vertical side-wall height mm labels (0, mid, top) on Front (+Z) & Left (-X) outer walls!
      if (includeSides && host.boxMode) {
        const thick = Math.max(1.5, host.thickness);
        const boxDepth = Math.max(thick + 4, host.depth);
        const yBot = sideRange ? sideRange[0] : host.shape === 'cube' ? -cubeHeight / 2 : -boxDepth;
        const yTop = sideRange ? sideRange[1] : host.shape === 'cube' ? cubeHeight / 2 : -thick;
        const hSpan = Math.max(1, yTop - yBot);
        const vSteps = labelSubDivs === 1 ? [0, 1] : [0, 0.5, 1];
        for (const t of vSteps) {
          const y = yBot + t * hSpan;
          const mm = t * hSpan;
          const isMaj = t === 0 || t === 1;
          const txt = fmtMm(mm, t === 1);
          // Front wall left edge (facing +Z)
          addMmLabel(txt, -(width / 2) - 3.2, y, depth / 2 + 0.15, isMaj, 0, 0);
          // Left wall front edge (facing -X)
          addMmLabel(txt, -(width / 2) - 0.15, y, depth / 2 + 3.2, isMaj, 0, -Math.PI / 2);
        }
      }
    } else if (host.shape === 'circle') {
      const diaU = Math.max(1, Math.round(host.diameterU ?? 5));
      const halfGrid = (diaU * u) / 2;
      const count = Math.round(diaU * labelSubDivs);
      const frontZ = radius + 2.8;
      const leftX = -radius - 3.8;

      for (let i = 0; i <= count; i++) {
        const mm = i * labelStep;
        const coord = -halfGrid + mm;
        addMmLabel(fmtMm(mm, i === count), coord, rimY, frontZ, i % labelSubDivs === 0);
        addMmLabel(fmtMm(mm, i === count), leftX, rimY, coord, i % labelSubDivs === 0);
      }

      // Vertical side-wall height mm labels on cylindrical outer wall
      if (includeSides && host.boxMode) {
        const thick = Math.max(1.5, host.thickness);
        const boxDepth = Math.max(thick + 4, host.depth);
        const yBot = sideRange ? sideRange[0] : -boxDepth;
        const yTop = sideRange ? sideRange[1] : -thick;
        const hSpan = Math.max(1, yTop - yBot);
        const vSteps = labelSubDivs === 1 ? [0, 1] : [0, 0.5, 1];
        for (const t of vSteps) {
          const y = yBot + t * hSpan;
          const mm = t * hSpan;
          const isMaj = t === 0 || t === 1;
          addMmLabel(fmtMm(mm, t === 1), -radius - 3.2, y, 0, isMaj, 0, 0);
        }
      }
    }
  }

  return group;
}
