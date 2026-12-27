import * as THREE from 'three';
import {
  extrudeVertical,
  makeCircleGroove,
  makeCylinder,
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
