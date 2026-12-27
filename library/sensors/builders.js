import * as THREE from 'three';
import {
  extrudeVertical,
  makeBox,
  makeCircleGroove,
  makeCylinder,
  makeRectFrame,
  makeRectGroove,
  makeRing,
  mergeNormalized,
  roundedRectShape,
} from '../../js/geometry-utils.js';

/**
 * Ultrasonic HC-SR04 Sensor Bezel:
 * Fixed dual 16mm transducer holes at exact 26mm center-to-center spacing.
 * Flush by default (Y <= 0) with etched graphic grooves for support-free face-down printing.
 */
export function buildUltrasonicHcsr04(cfg, tokens = {}) {
  const skirtDepth = Math.max(3.0, cfg.skirtDepth ?? 3.0);
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;
  const clearance = cfg.params.clearance ?? 0.25;
  const holeR = 8.0 + clearance;
  const spacing = 26.0;
  const outerW = 47.0;
  const outerD = 22.0;
  const frameW = isFlush ? outerW - 2.2 : outerW;
  const frameD = isFlush ? outerD - 2.2 : outerD;

  const shape = roundedRectShape(frameW, frameD, 2.6);
  for (const cx of [-spacing / 2, spacing / 2]) {
    const hole = new THREE.Path();
    hole.absarc(cx, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geos = [extrudeVertical(shape, (isFlush ? 0 : 2.2) + skirtDepth, -skirtDepth, false)];
  if (!isFlush) {
    const ringL = makeRing(holeR + 1.8, holeR, bezelH, 2.2);
    ringL.translate(-spacing / 2, 0, 0);
    const ringR = makeRing(holeR + 1.8, holeR, bezelH, 2.2);
    ringR.translate(spacing / 2, 0, 0);
    geos.push(ringL, ringR);
  }

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  const cutL = makeCylinder(holeR, holeR, cutDepth + 1.5, 28, -spacing / 2, -cutDepth, 0);
  const cutR = makeCylinder(holeR, holeR, cutDepth + 1.5, 28, spacing / 2, -cutDepth, 0);
  const parts = [
    {
      geometry: mergeNormalized(geos),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: mergeNormalized([cutL, cutR]),
      isHostCutout: true,
    },
  ];

  if (isFlush) {
    parts.push({ geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 3.0), isHostCutout: true });
  }

  return parts;
}

/**
 * IR / Optical Sensor Mount:
 * Flush by default (Y <= 0) with etched circular groove, or optional ambient-light hood.
 */
export function buildIrSensor(cfg, tokens) {
  const skirtDepth = Math.max(3.0, cfg.skirtDepth ?? 3.0);
  const apertureR = (cfg.params.apertureDia ?? 5.2) / 2;
  const shroudH = Math.max(0, cfg.params.shroudHeight ?? 0);
  const isFlush = shroudH <= 0.01;
  const outerR = Math.max(apertureR + 3.5, (tokens.unitMm - 0.5) * 0.45);
  const frameR = isFlush ? Math.max(apertureR + 1.0, outerR - 1.15) : outerR;

  const geos = [makeRing(frameR, apertureR, (isFlush ? 0 : 2.0) + skirtDepth, -skirtDepth)];
  if (!isFlush) {
    geos.push(makeRing(apertureR + 2.0, apertureR, shroudH, 2.0));
  }
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  const parts = [
    {
      geometry: mergeNormalized(geos),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: makeCylinder(apertureR, apertureR, cutDepth + 1.5, 24, 0, -cutDepth, 0),
      isHostCutout: true,
    },
  ];
  if (isFlush) {
    parts.push({ geometry: makeCircleGroove(outerR, 1.05, 0.6, 36), isHostCutout: true });
  }
  return parts;
}

/**
 * Camera Module (ESP32-CAM OV2640, Raspberry Pi Camera v2/v3, OV7670):
 * Flush Y <= 0 lens opening with etched graphic bezel groove, optional raised lens hood,
 * and datasheet-accurate underside PCB cradle / M2 & M3 mounting bosses.
 */
export function buildCameraModule(cfg, tokens = {}) {
  const model = cfg.variants?.model ?? 'esp32_cam';
  const flashHole = cfg.variants?.flashHole ?? true;
  const hoodH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = hoodH <= 0.01;
  const skirtDepth = Math.max(3.5, cfg.skirtDepth ?? 3.5);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.5;

  const specs = {
    esp32_cam: {
      lensR: 4.3,      // Ø8.6 mm OV2640 lens barrel + clearance
      grooveR: 9.2,
      cradleW: 27.6,
      cradleD: 40.6,
      holes: [],
      flashOffset: [9.2, 0],
      flashR: 2.1,
    },
    rpi_cam: {
      lensR: 4.4,      // Ø8.8 mm Pi Cam v2/v3 lens barrel + clearance
      outerW: 26.0,
      outerD: 25.0,
      // Exact Raspberry Pi Camera v2/v3 4× M2 hole coordinates relative to lens center
      holes: [
        [-10.5, -2.0],
        [10.5, -2.0],
        [-10.5, 10.5],
        [10.5, 10.5],
      ],
      holeR: 1.1,
    },
    ov7670: {
      lensR: 6.2,      // Ø12.4 mm OV7670 lens barrel
      outerW: 35.0,
      outerD: 35.0,
      holes: [
        [-14.5, -14.5],
        [14.5, -14.5],
        [-14.5, 14.5],
        [14.5, 14.5],
      ],
      holeR: 1.5,
    },
  };
  const s = specs[model] ?? specs.esp32_cam;

  const geos = [];
  const parts = [];

  // 1. Flush lens collar (+ optional raised lens hood)
  const collarOuterR = model === 'esp32_cam' ? s.grooveR - 1.15 : s.lensR + 2.4;
  geos.push(makeRing(collarOuterR, s.lensR, skirtDepth, -skirtDepth, 32));
  if (!isFlush) {
    geos.push(makeRing(s.lensR + 2.0, s.lensR, hoodH, 0, 32));
  }

  // 2. Underside PCB retention cradle or datasheet mounting bosses
  if (model === 'esp32_cam') {
    const cradleH = 4.2;
    geos.push(
      makeRectFrame(s.cradleW + 3.2, s.cradleD + 3.2, s.cradleW, s.cradleD, cradleH, -skirtDepth - cradleH + 0.5, 1.4)
    );
  } else if (s.holes.length > 0) {
    const bossH = 4.2;
    for (const [hx, hz] of s.holes) {
      const boss = makeRing(s.holeR + 1.8, s.holeR, bossH, -skirtDepth - bossH + 1.0, 20);
      boss.translate(hx, 0, hz);
      geos.push(boss);
    }
  }

  parts.push({
    geometry: mergeNormalized(geos),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 3. Host Cutouts: lens bore + optional flash LED cutout + mounting holes + etched graphic groove
  parts.push({
    geometry: makeCylinder(s.lensR, s.lensR, cutDepth + 1.5, 32, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });

  if (model === 'esp32_cam' && flashHole) {
    parts.push({
      geometry: makeCylinder(s.flashR, s.flashR, cutDepth + 1.5, 20, s.flashOffset[0], -cutDepth, s.flashOffset[1]),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  if (s.holes.length > 0) {
    for (const [hx, hz] of s.holes) {
      parts.push({
        geometry: makeCylinder(s.holeR, s.holeR, cutDepth + 2.0, 18, hx, -cutDepth, hz),
        isHostCutout: true,
        role: 'cutout',
      });
    }
  }

  if (isFlush) {
    parts.push({
      geometry:
        model === 'esp32_cam'
          ? makeCircleGroove(s.grooveR, 1.05, 0.6, 40)
          : makeRectGroove(s.outerW, s.outerD, 1.05, 0.6, 2.0),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  // Subtle dark preview lens glass inside the aperture (excluded from STL export)
  parts.push({
    geometry: makeCylinder(s.lensR - 0.35, s.lensR - 0.35, 1.0, 28, 0, -1.2, 0),
    colorSlot: 4,
    previewOnly: true,
    role: 'cap',
  });

  return parts;
}
