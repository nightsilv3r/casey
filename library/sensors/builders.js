import * as THREE from 'three';
import {
  extrudeVertical,
  makeCylinder,
  makeRing,
  mergeNormalized,
  roundedRectShape,
} from '../../js/geometry-utils.js';

/**
 * Ultrasonic HC-SR04 Sensor Bezel:
 * Fixed dual 16mm transducer holes at exact 26mm center-to-center spacing.
 */
export function buildUltrasonicHcsr04(cfg, tokens = {}) {
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const bezelH = cfg.params.bezelHeight ?? 5.0;
  const clearance = cfg.params.clearance ?? 0.25;
  const holeR = 8.0 + clearance;
  const spacing = 26.0;
  const outerW = 47.0;
  const outerD = 22.0;

  const shape = roundedRectShape(outerW, outerD, 3.0);
  for (const cx of [-spacing / 2, spacing / 2]) {
    const hole = new THREE.Path();
    hole.absarc(cx, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const plate = extrudeVertical(shape, 2.2 + skirtDepth, -skirtDepth, false);
  const ringL = makeRing(holeR + 1.8, holeR, bezelH, 2.2);
  ringL.translate(-spacing / 2, 0, 0);
  const ringR = makeRing(holeR + 1.8, holeR, bezelH, 2.2);
  ringR.translate(spacing / 2, 0, 0);

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  const cutL = makeCylinder(holeR, holeR, cutDepth + 1.5, 28, -spacing / 2, -cutDepth, 0);
  const cutR = makeCylinder(holeR, holeR, cutDepth + 1.5, 28, spacing / 2, -cutDepth, 0);

  return [
    {
      geometry: mergeNormalized([plate, ringL, ringR]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: mergeNormalized([cutL, cutR]),
      isHostCutout: true,
    },
  ];
}

/**
 * IR / Optical Sensor Shroud:
 * Fixed aperture collar with ambient-light hood.
 */
export function buildIrSensor(cfg, tokens) {
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const apertureR = (cfg.params.apertureDia ?? 5.2) / 2;
  const shroudH = cfg.params.shroudHeight ?? 6.0;
  const outerR = Math.max(apertureR + 3.5, (tokens.unitMm - 0.5) * 0.45);

  const base = makeRing(outerR, apertureR, 2.0 + skirtDepth, -skirtDepth);
  const shroud = makeRing(apertureR + 2.0, apertureR, shroudH, 2.0);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  return [
    {
      geometry: mergeNormalized([base, shroud]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: makeCylinder(apertureR, apertureR, cutDepth + 1.5, 24, 0, -cutDepth, 0),
      isHostCutout: true,
    },
  ];
}
