import * as THREE from 'three';
import { csgSubtract, csgUnion } from '../../js/csg-engine.js';
import {
  extrudeVertical,
  makeBox,
  makeCircleGroove,
  makeCylinder,
  makeRectGroove,
  mergeNormalized,
  pillShape,
  roundedRectShape,
} from '../../js/geometry-utils.js';

/**
 * Parametric Perfboard (2.54mm or custom pitch):
 * Configurable cols, rows, pitchMm, holeDia, thicknessMm.
 */
export function buildPerfboard(cfg, tokens = {}) {
  const isRound = (cfg.variants?.shape ?? 'rect') === 'round';
  const pitch = Math.max(1.27, cfg.params.pitchMm ?? 2.54);
  const holeR = Math.max(0.3, (cfg.params.holeDia ?? 1.2) / 2);
  const clampedR = Math.min(holeR, pitch * 0.42);
  const thick = cfg.params.thicknessMm ?? 2.0;
  const standoffH = Math.max(0.5, cfg.params.standoffHeight ?? 3.5);
  const flushBool = Boolean(cfg.variants?.flushBool);

  // Dimensions in mm (with legacy cm fallback), auto-filling maximum 2.54 mm pitch holes inside a clean 1.8 mm margin
  const w = Math.max(10, Math.min(200, cfg.params.widthMm ?? (cfg.params.widthCm ?? 3.0) * 10));
  const d = isRound
    ? w
    : Math.max(10, Math.min(200, cfg.params.heightMm ?? (cfg.params.heightCm ?? 2.0) * 10));
  const edgeMargin = 1.8;
  const cols = Math.max(2, Math.floor((w - edgeMargin * 2) / pitch) + 1);
  const rows = Math.max(2, Math.floor((d - edgeMargin * 2) / pitch) + 1);
  const startX = -((cols - 1) * pitch) / 2;
  const startY = -((rows - 1) * pitch) / 2;
  const rad = w / 2;
  const maxHoleDist = Math.max(1.0, rad - edgeMargin - clampedR);

  // Collect valid hole centers (clipped to circle when Round)
  const holeCenters = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const hx = startX + c * pitch;
      const hz = startY + r * pitch;
      if (isRound && Math.hypot(hx, hz) > maxHoleDist) continue;
      holeCenters.push([hx, hz]);
    }
  }

  if (flushBool) {
    // Flush Bool mode: perforate existing host wall directly (adds ZERO wall thickness) + etched border groove!
    const cutDepth = Math.max(tokens.hostThickness ?? 6, 4.0) + 3.0;
    const holeCyls = holeCenters.map(([hx, hz]) =>
      makeCylinder(clampedR, clampedR, cutDepth + 1.5, 12, hx, -cutDepth, hz)
    );
    const out = [];
    if (holeCyls.length > 0) {
      out.push({
        geometry: mergeNormalized(holeCyls),
        isHostCutout: true,
        role: 'cutout',
      });
    }
    out.push({
      geometry: isRound
        ? makeCircleGroove(rad, 1.05, 0.6, 44)
        : makeRectGroove(w, d, 1.05, 0.6, 1.2),
      isHostCutout: true,
      role: 'cutout',
    });
    return out;
  }

  // Stand on Feet mode: elevated board cleanly ABOVE the host surface for underside solder clearance
  let shape;
  if (isRound) {
    shape = new THREE.Shape();
    shape.absarc(0, 0, rad, 0, Math.PI * 2, false);
  } else {
    shape = roundedRectShape(w, d, 1.2);
  }
  for (const [hx, hz] of holeCenters) {
    const hole = new THREE.Path();
    hole.absarc(hx, hz, clampedR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const board = extrudeVertical(shape, thick, standoffH, false);
  const standoffs = [];
  if (isRound) {
    const footR = Math.max(2.0, rad - 2.0);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      standoffs.push(
        makeCylinder(1.5, 1.5, standoffH + 0.4, 16, Math.cos(a) * footR, -0.2, Math.sin(a) * footR)
      );
    }
  } else {
    const offX = w / 2 - 1.5;
    const offZ = d / 2 - 1.5;
    for (const sx of [-offX, offX]) {
      for (const sz of [-offZ, offZ]) {
        standoffs.push(makeBox(2.8, standoffH + 0.4, 2.8, sx, -0.2, sz));
      }
    }
  }

  return [
    {
      geometry: mergeNormalized([board, ...standoffs]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];
}

export const MCU_PROFILES = {
  // Datasheet PCB envelopes (+0.4 mm FDM clearance) + exact USB connector, cable-boot & M-screw mounting hole specs
  pro_micro: { w: 18.4, l: 33.8, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  xiao: { w: 18.2, l: 21.4, pcbT: 1.2, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  esp32_c3_mini: { w: 18.4, l: 22.9, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  pico: {
    w: 21.4, l: 51.4, pcbT: 1.0, usbW: 8.2, usbH: 3.0, bootW: 12.0, bootH: 7.0, usbOffsetX: 0,
    // Official Pico 4× M2 holes: 11.4 × 47.0 mm pitch (Ø1.7 mm self-tapping pilot)
    mountHoles: { bossR: 2.3, pilotR: 0.85, coords: [[-5.7, -23.5], [5.7, -23.5], [-5.7, 23.5], [5.7, 23.5]] },
  },
  nano: {
    w: 18.4, l: 45.4, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0,
    // Arduino Nano 4× M1.6/M2 holes: 15.24 × 40.64 mm pitch (Ø1.5 mm self-tapping pilot)
    mountHoles: { bossR: 1.85, pilotR: 0.75, coords: [[-7.62, -20.32], [7.62, -20.32], [-7.62, 20.32], [7.62, 20.32]] },
  },
  esp32: {
    w: 28.9, l: 51.8, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0,
    // ESP32 DevKit V1 4× M2.5/M3 holes: 23.0 × 46.4 mm pitch (Ø2.2 mm self-tapping pilot)
    mountHoles: { bossR: 2.6, pilotR: 1.1, coords: [[-11.5, -23.2], [11.5, -23.2], [-11.5, 23.2], [11.5, 23.2]] },
  },
  esp32_s3: {
    w: 25.8, l: 63.1, pcbT: 1.6, usbW: 18.0, usbH: 3.4, bootW: 22.0, bootH: 7.5, usbOffsetX: 0,
    // ESP32-S3-DevKitC-1 4× M2.5 holes: 20.4 × 57.4 mm pitch (Ø2.2 mm self-tapping pilot)
    mountHoles: { bossR: 2.5, pilotR: 1.1, coords: [[-10.2, -28.7], [10.2, -28.7], [-10.2, 28.7], [10.2, 28.7]] },
  },
  uno_r3: {
    w: 53.8, l: 69.0, pcbT: 1.6, usbW: 12.0, usbH: 10.8, bootW: 14.5, bootH: 12.5, usbOffsetX: 10.9,
    // Official asymmetric Arduino Uno R3 4× M3 holes (Ø2.6 mm self-tapping pilot)
    mountHoles: {
      bossR: 3.0,
      pilotR: 1.3,
      coords: [
        [-24.15, 20.3],
        [24.05, 19.0],
        [-19.05, -31.8],
        [8.85, -31.8],
      ],
    },
  },
};

/**
 * MCU Cradle (Pro Micro, XIAO, ESP32-C3/S3/DevKit, Pico, Nano, ELEGOO/Arduino Uno R3):
 * Snap-fit side rails + end stops + corner standoffs / M-screw bosses + datasheet-accurate USB wall cutout.
 * Open USB end faces +Z.
 */
export function buildMcuMount(cfg) {
  const board = MCU_PROFILES[cfg.variants.board ?? 'pro_micro'] ?? MCU_PROFILES.pico;
  const reverseBoard = Boolean(cfg.variants?.reverseBoard);
  const rawStandoffH = cfg.params.standoffHeight ?? 4.0;
  // When mounting upside-down (USB underneath PCB), guarantee enough standoff clearance for the USB housing!
  const standoffH = reverseBoard ? Math.max(rawStandoffH, board.usbH + 0.4) : rawStandoffH;
  // Tiny 0.4 mm overlap into the 2.4 mm enclosure floor for watertight CSG fusion — never protrudes out the bottom!
  const floorOverlap = 0.4;
  const useScrewBosses = Boolean(board.mountHoles) && (cfg.variants?.mountingHoles ?? true);
  const wall = 2.0;

  const geos = [];
  // Base tray (Y = -0.4 .. 1.6 mm: sits flush inside the box floor without sticking out underneath!)
  geos.push(makeBox(board.w + wall * 2, 1.6 + floorOverlap, board.l + wall * 2, 0, -floorOverlap, 0));
  // Side retention walls with snap clips
  const wallH = standoffH + board.pcbT + 1.4;
  geos.push(makeBox(wall, wallH, board.l + wall * 2, -(board.w / 2 + wall / 2), 1.6, 0));
  geos.push(makeBox(wall, wallH, board.l + wall * 2, board.w / 2 + wall / 2, 1.6, 0));
  // Back stop (front +Z open for USB cable)
  geos.push(makeBox(board.w, wallH, wall, 0, 1.6, -(board.l / 2 + wall / 2)));

  let trayGeo;
  if (useScrewBosses) {
    // Datasheet-positioned cylindrical M-screw standoffs with self-tapping pilot holes!
    const { bossR, pilotR, coords } = board.mountHoles;
    const holes = [];
    for (const [hx, hz] of coords) {
      geos.push(makeCylinder(bossR, bossR, standoffH + 0.3, 20, hx, 1.3, hz));
      holes.push(makeCylinder(pilotR, pilotR, standoffH + 1.8, 16, hx, 0.5, hz));
    }
    trayGeo = csgSubtract(csgUnion(geos), holes);
  } else {
    // 4 internal corner ledges for PCB seating (Pro Micro, XIAO, ESP32-C3 Mini, or Screw Holes OFF)
    for (const sx of [-(board.w / 2 - 2), board.w / 2 - 2]) {
      for (const sz of [-(board.l / 2 - 2.5), board.l / 2 - 2.5]) {
        geos.push(makeBox(3.5, standoffH, 4.0, sx, 1.6, sz));
      }
    }
    trayGeo = mergeNormalized(geos);
  }

  const parts = [
    {
      geometry: trayGeo,
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];

  // Exact per-board USB port Z/Y/X position:
  // Normal: sits ON TOP of PCB (1.6 + standoffH + pcbT)
  // Reverse Board: hangs UNDERNEATH PCB (1.6 + standoffH - usbH) & mirrors asymmetric usbOffsetX (e.g. Uno R3)!
  const usbX = reverseBoard ? -(board.usbOffsetX ?? 0) : (board.usbOffsetX ?? 0);
  const usbHeightOffset = cfg.params.usbHeightOffset ?? 0;
  const usbBottomY = reverseBoard
    ? 1.6 + standoffH - board.usbH
    : 1.6 + standoffH + board.pcbT;
  const usbCenterY = usbBottomY + board.usbH / 2 + usbHeightOffset;
  parts.push({
    geometry: makeBox(board.usbW, board.usbH, 7.0, usbX, usbBottomY, board.l / 2 - 1.5),
    colorSlot: 3,
    previewOnly: true,
    role: 'core',
  });

  // Optional automatic USB cutout centered on the exact board USB axis (Board-tight or Cable Boot + all USB standards + height offset!)
  if ((cfg.variants?.alignWithWall ?? true) && (cfg.variants?.autoUsbCutout ?? true)) {
    const usbType = cfg.variants?.usbCutoutType ?? 'auto';
    const boot = cfg.variants?.cableBootClearance ?? true;
    const usbCutSpecs = boot
      ? {
          auto: { w: board.bootW, h: board.bootH, pill: false },
          usb_c: { w: 13.0, h: 7.5, pill: true },
          micro: { w: 12.0, h: 7.0, pill: false },
          usb_a: { w: 17.5, h: 10.5, pill: false },
          usb_b: { w: 15.0, h: 13.5, pill: false },
        }
      : {
          auto: { w: board.usbW + 0.4, h: board.usbH + 0.4, pill: false },
          usb_c: { w: 9.4, h: 3.6, pill: true },
          micro: { w: 8.2, h: 3.2, pill: false },
          usb_a: { w: 14.5, h: 6.8, pill: false },
          usb_b: { w: 12.2, h: 11.0, pill: false },
        };
    const cutSpec = usbCutSpecs[usbType] ?? usbCutSpecs.auto;
    const cutLen = 18.0;
    const cutZStart = board.l / 2 - 1.0;
    const clampedCenterY = Math.max(cutSpec.h / 2 + 0.8, usbCenterY);

    let cutGeo;
    if (cutSpec.pill) {
      cutGeo = extrudeVertical(pillShape(cutSpec.w, cutSpec.h), cutLen, 0, false);
      cutGeo.rotateX(Math.PI / 2);
      cutGeo.translate(usbX, clampedCenterY, cutZStart);
    } else {
      cutGeo = makeBox(
        cutSpec.w,
        cutSpec.h,
        cutLen,
        usbX,
        clampedCenterY - cutSpec.h / 2,
        cutZStart + cutLen / 2
      );
    }
    parts.push({
      geometry: cutGeo,
      isHostCutout: true,
      role: 'cutout',
    });
  }

  return parts;
}

/**
 * Adjustable 4-Wall Battery Compartment:
 * User specifies exact battery dimensions in mm; generates 4 perimeter walls fused cleanly
 * into the enclosure floor, with per-wall toggleable & movable cable cutouts.
 */
export function buildBatteryCompartment(cfg) {
  const batW = Math.max(6, Math.min(200, cfg.params.batteryWidth ?? 30));
  const batL = Math.max(6, Math.min(200, cfg.params.batteryLength ?? 50));
  const wallH = Math.max(2, Math.min(60, cfg.params.batteryHeight ?? 8));
  const clear = Math.max(0, Math.min(4, cfg.params.clearance ?? 0.6));
  const wallT = Math.max(1.0, Math.min(5.0, cfg.params.wallThickness ?? 2.0));

  const innerW = batW + clear;
  const innerL = batL + clear;
  const outerW = innerW + wallT * 2;
  const outerL = innerL + wallT * 2;
  // Tiny 0.4 mm downward overlap for watertight CSG fusion into the host floor
  const floorOverlap = 0.4;

  // Hollow 4-wall perimeter frame (single watertight extrusion)
  const outerShape = roundedRectShape(outerW, outerL, Math.min(1.2, wallT * 0.5));
  const innerHole = roundedRectShape(innerW, innerL, 0.2, true);
  outerShape.holes.push(innerHole);
  const baseFrame = extrudeVertical(outerShape, wallH + floorOverlap, -floorOverlap, false);

  // Per-wall cable cutouts (Front +Z, Back -Z, Left -X, Right +X)
  const holeStyle = cfg.variants?.holeStyle ?? 'slot';
  const holeW = Math.max(2.0, cfg.params.holeWidth ?? 6.0);
  const holeH = Math.max(2.0, cfg.params.holeHeight ?? 5.0);
  const holeElevPct = THREE.MathUtils.clamp(cfg.params.holeElevation ?? 50, 0, 100);
  const cutThick = wallT + 2.4;

  const wallSpecs = [
    {
      enabled: cfg.variants?.holeFront ?? true,
      posPct: cfg.params.holeFrontPos ?? 0,
      span: innerW,
      axis: 'z',
      wallCoord: innerL / 2 + wallT / 2,
    },
    {
      enabled: Boolean(cfg.variants?.holeBack),
      posPct: cfg.params.holeBackPos ?? 0,
      span: innerW,
      axis: 'z',
      wallCoord: -(innerL / 2 + wallT / 2),
    },
    {
      enabled: Boolean(cfg.variants?.holeLeft),
      posPct: cfg.params.holeLeftPos ?? 0,
      span: innerL,
      axis: 'x',
      wallCoord: -(innerW / 2 + wallT / 2),
    },
    {
      enabled: Boolean(cfg.variants?.holeRight),
      posPct: cfg.params.holeRightPos ?? 0,
      span: innerL,
      axis: 'x',
      wallCoord: innerW / 2 + wallT / 2,
    },
  ];

  const holes = [];
  for (const w of wallSpecs) {
    if (!w.enabled) continue;
    const cornerMargin = 0.8;
    const effW = Math.min(holeW, Math.max(2.0, w.span - cornerMargin * 2));
    const maxTravel = Math.max(0, (w.span - effW) / 2 - cornerMargin);
    const offset = (THREE.MathUtils.clamp(w.posPct, -100, 100) / 100) * maxTravel;

    let cutGeo;
    if (holeStyle === 'hole') {
      // Closed pass-through rounded/pill hole movable horizontally & vertically
      const effH = Math.min(holeH, Math.max(1.6, wallH - 1.2));
      const minCy = effH / 2 + 0.4;
      const maxCy = Math.max(minCy, wallH - effH / 2 - 0.8);
      const cy = minCy + (holeElevPct / 100) * (maxCy - minCy);
      const profile = roundedRectShape(effW, effH, Math.min(effW, effH) * 0.48);
      cutGeo = extrudeVertical(profile, cutThick, -cutThick / 2, false);
      // extrudeVertical extrudes along +Y (shape X->X, shape Y->-Z).
      // RotateX(+PI/2): shape X->X, shape Y->+Y, extrude +Y->+Z!
      cutGeo.rotateX(Math.PI / 2);
      if (w.axis === 'z') {
        cutGeo.translate(offset, cy, w.wallCoord);
      } else {
        cutGeo.rotateY(Math.PI / 2);
        cutGeo.translate(w.wallCoord, cy, offset);
      }
    } else {
      // Open-top U-slot from top of wall down by holeH (flushes to floor when holeH >= wallH)
      const yBottom = Math.max(0.0, wallH - holeH);
      const yTop = wallH + 1.2;
      const cutH = yTop - yBottom;
      const cy = (yBottom + yTop) / 2;
      const cornerR = yBottom > 0.15 ? Math.min(effW * 0.45, cutH * 0.35) : 0.05;
      const profile = roundedRectShape(effW, cutH, cornerR);
      cutGeo = extrudeVertical(profile, cutThick, -cutThick / 2, false);
      cutGeo.rotateX(Math.PI / 2);
      if (w.axis === 'z') {
        cutGeo.translate(offset, cy, w.wallCoord);
      } else {
        cutGeo.rotateY(Math.PI / 2);
        cutGeo.translate(w.wallCoord, cy, offset);
      }
    }
    holes.push(cutGeo);
  }

  const finalGeo = holes.length > 0 ? csgSubtract(baseFrame, holes) : baseFrame;
  const parts = [
    {
      geometry: finalGeo,
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];

  // Optional non-exported visual battery block to verify fit & clearance inside the bay
  if (cfg.variants?.previewBattery ?? true) {
    const batPreviewH = Math.max(1.2, wallH - 0.4);
    parts.push({
      geometry: makeBox(batW, batPreviewH, batL, 0, 0.2, 0),
      colorSlot: 3,
      previewOnly: true,
      role: 'core',
    });
  }

  return parts;
}
