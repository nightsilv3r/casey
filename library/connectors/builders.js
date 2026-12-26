import {
  extrudeVertical,
  makeBox,
  makePillFrame,
  makeRectFrame,
  mergeNormalized,
  pillShape,
} from '../../js/geometry-utils.js';

/**
 * Unified USB Port (USB-C, Micro-USB, USB-A, USB-B).
 * Dual additive/subtractive: punches exact port opening through host wall/plate
 * with configurable outer bezel border (0 = flush cutout) and internal MCU cable boot clearance.
 */
export function buildUsbPort(cfg) {
  const std = cfg.variants?.standard ?? 'usb_c';
  const boot = cfg.variants?.cableBootClearance ?? true;
  const specs = boot
    ? {
        usb_c: { w: 13.0, h: 7.5, pill: true },
        micro: { w: 12.0, h: 7.0, pill: false },
        usb_a: { w: 17.5, h: 10.5, pill: false },
        usb_b: { w: 15.0, h: 13.5, pill: false },
      }
    : {
        usb_c: { w: 9.4, h: 3.6, pill: true },
        micro: { w: 8.2, h: 3.2, pill: false },
        usb_a: { w: 14.5, h: 6.8, pill: false },
        usb_b: { w: 12.2, h: 11.0, pill: false },
      };
  const s = specs[std] ?? specs.usb_c;
  const border = Math.max(0, cfg.params.borderWidth ?? 1.8);
  const bezelH = Math.max(0.4, cfg.params.bezelHeight ?? 2.0);
  const depth = cfg.params.cutDepth ?? 12;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 2.5);

  const parts = [];

  if (s.pill) {
    if (border > 0.05) {
      parts.push({
        geometry: makePillFrame(s.w, s.h, border, bezelH + skirtDepth, -skirtDepth),
        colorSlot: cfg.colorSlot,
        role: 'core',
      });
    }
    const cutShape = pillShape(s.w, s.h);
    parts.push({
      geometry: extrudeVertical(cutShape, depth, -depth + 2.0, false),
      isHostCutout: true,
      role: 'cutout',
    });
  } else {
    if (border > 0.05) {
      const outerW = s.w + border * 2;
      const outerD = s.h + border * 2;
      parts.push({
        geometry: makeRectFrame(
          outerW,
          outerD,
          s.w,
          s.h,
          bezelH + skirtDepth,
          -skirtDepth,
          Math.min(1.0, border * 0.6)
        ),
        colorSlot: cfg.colorSlot,
        role: 'core',
      });
    }
    parts.push({
      geometry: makeBox(s.w, depth, s.h, 0, -depth + 2.0, 0),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  return parts;
}

/**
 * Cable Pass-Through Grommet (Dual: Subtractive rounded slot + Configurable strain-relief border collar).
 */
export function buildCableGrommet(cfg) {
  const w = cfg.params.slotWidth ?? 6.0;
  const len = Math.max(cfg.params.slotLength ?? 12.0, w + 0.5);
  const border = Math.max(0, cfg.params.borderWidth ?? 2.2);
  const bezelH = Math.max(0.4, cfg.params.bezelHeight ?? 3.0);
  const depth = cfg.params.cutDepth ?? 12;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 2.5);

  const parts = [];

  if (border > 0.05) {
    parts.push({
      geometry: makePillFrame(len, w, border, bezelH + skirtDepth, -skirtDepth),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
  }

  const cutShape = pillShape(len, w);
  parts.push({
    geometry: extrudeVertical(cutShape, depth, -depth + 2.0, false),
    isHostCutout: true,
    role: 'cutout',
  });

  return parts;
}
