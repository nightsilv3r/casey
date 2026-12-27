import * as THREE from 'three';
import {
  extrudeVertical,
  makeBox,
  makeCircleGroove,
  makeCylinder,
  makeRectGroove,
  mergeNormalized,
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

  // Dimensions in cm (converted to mm), auto-filling maximum 2.54 mm pitch holes inside a clean 1.8 mm margin
  const w = Math.max(10, Math.min(80, (cfg.params.widthCm ?? 3.0) * 10));
  const d = isRound ? w : Math.max(10, Math.min(80, (cfg.params.heightCm ?? 2.0) * 10));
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
  // Datasheet PCB envelopes (+0.4 mm FDM clearance) + exact USB connector & cable-boot specs
  pro_micro: { w: 18.4, l: 33.8, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  xiao: { w: 18.2, l: 21.4, pcbT: 1.2, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  esp32_c3_mini: { w: 18.4, l: 22.9, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  pico: { w: 21.4, l: 51.4, pcbT: 1.0, usbW: 8.2, usbH: 3.0, bootW: 12.0, bootH: 7.0, usbOffsetX: 0 },
  nano: { w: 18.4, l: 45.4, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  esp32: { w: 28.9, l: 51.8, pcbT: 1.6, usbW: 9.2, usbH: 3.4, bootW: 13.0, bootH: 7.5, usbOffsetX: 0 },
  esp32_s3: { w: 25.8, l: 63.1, pcbT: 1.6, usbW: 18.0, usbH: 3.4, bootW: 22.0, bootH: 7.5, usbOffsetX: 0 },
  uno_r3: { w: 53.8, l: 69.0, pcbT: 1.6, usbW: 12.0, usbH: 10.8, bootW: 14.5, bootH: 12.5, usbOffsetX: 10.9 },
};

/**
 * MCU Cradle (Pro Micro, XIAO, ESP32-C3/S3/DevKit, Pico, Nano, ELEGOO/Arduino Uno R3):
 * Snap-fit side rails + end stops + corner standoffs + datasheet-accurate USB port indicator & wall cutout.
 * Open USB end faces +Z.
 */
export function buildMcuMount(cfg) {
  const board = MCU_PROFILES[cfg.variants.board ?? 'pro_micro'] ?? MCU_PROFILES.pico;
  const standoffH = cfg.params.standoffHeight ?? 4.0;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 2.0);
  const wall = 2.0;

  const geos = [];
  // Base tray
  geos.push(makeBox(board.w + wall * 2, 1.6 + skirtDepth, board.l + wall * 2, 0, -skirtDepth, 0));
  // Side retention walls with snap clips
  const wallH = standoffH + board.pcbT + 1.4;
  geos.push(makeBox(wall, wallH, board.l + wall * 2, -(board.w / 2 + wall / 2), 1.6, 0));
  geos.push(makeBox(wall, wallH, board.l + wall * 2, board.w / 2 + wall / 2, 1.6, 0));
  // Back stop (front +Z open for USB cable)
  geos.push(makeBox(board.w, wallH, wall, 0, 1.6, -(board.l / 2 + wall / 2)));
  // 4 internal corner ledges for PCB seating
  for (const sx of [-(board.w / 2 - 2), board.w / 2 - 2]) {
    for (const sz of [-(board.l / 2 - 2.5), board.l / 2 - 2.5]) {
      geos.push(makeBox(3.5, standoffH, 4.0, sx, 1.6, sz));
    }
  }

  const parts = [
    {
      geometry: mergeNormalized(geos),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];

  // Exact per-board USB port Z/Y/X position: sits on top of PCB (trayFloor 1.6 + standoffH + pcbT)
  const usbX = board.usbOffsetX ?? 0;
  const usbBottomY = 1.6 + standoffH + board.pcbT;
  const usbCenterY = usbBottomY + board.usbH / 2;
  parts.push({
    geometry: makeBox(board.usbW, board.usbH, 7.0, usbX, usbBottomY, board.l / 2 - 1.5),
    colorSlot: 3,
    previewOnly: true,
    role: 'core',
  });

  // Optional automatic USB cable-boot cutout centered on the exact board USB axis
  if ((cfg.variants?.alignWithWall ?? true) && (cfg.variants?.autoUsbCutout ?? true)) {
    const cutLen = 18.0;
    const cutBottomY = Math.max(0.8, usbCenterY - board.bootH / 2);
    parts.push({
      geometry: makeBox(board.bootW, board.bootH, cutLen, usbX, cutBottomY, board.l / 2 + cutLen / 2 - 1.0),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  return parts;
}
