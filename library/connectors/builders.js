import {
  extrudeVertical,
  makeBox,
  makePillFrame,
  makePillGroove,
  makeRectFrame,
  makeRectGroove,
  pillShape,
  roundedRectShape,
} from '../../js/geometry-utils.js';

/**
 * Unified USB Port (USB-C, Micro-USB, USB-A, USB-B).
 * Dual additive/subtractive: flush by default (Y <= 0) with etched graphic border groove
 * for support-free printing, plus optional raised bezel and internal MCU cable boot clearance.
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
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;
  const depth = cfg.params.cutDepth ?? 12;
  const skirtDepth = Math.max(1.5, cfg.skirtDepth ?? 2.5);

  const parts = [];

  if (s.pill) {
    if (border > 0.05) {
      const innerBorder = isFlush ? Math.max(0.35, border - 1.05) : border;
      parts.push({
        geometry: makePillFrame(s.w, s.h, innerBorder, bezelH + skirtDepth, -skirtDepth),
        colorSlot: cfg.colorSlot,
        role: 'core',
      });
      // Clear the Host surface pocket behind the bezel so flush Y=0 faces never z-fight
      // (stops 0.15 mm short of -skirtDepth so same-color CSG union stays watertight!)
      const pocketShape = pillShape(s.w + innerBorder * 2, s.h + innerBorder * 2);
      parts.push({
        geometry: extrudeVertical(pocketShape, skirtDepth + 0.5, -skirtDepth + 0.15, false),
        isHostCutout: true,
        role: 'cutout',
      });
      if (isFlush) {
        parts.push({
          geometry: makePillGroove(s.w, s.h, border, 0.95, 0.6),
          isHostCutout: true,
          role: 'cutout',
        });
      }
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
      const frameW = isFlush ? Math.max(s.w + 0.7, outerW - 2.0) : outerW;
      const frameD = isFlush ? Math.max(s.h + 0.7, outerD - 2.0) : outerD;
      const cr = Math.min(1.0, border * 0.6);
      parts.push({
        geometry: makeRectFrame(
          frameW,
          frameD,
          s.w,
          s.h,
          bezelH + skirtDepth,
          -skirtDepth,
          cr
        ),
        colorSlot: cfg.colorSlot,
        role: 'core',
      });
      // Clear the Host surface pocket behind the bezel so flush Y=0 faces never z-fight
      const pocketShape = roundedRectShape(frameW, frameD, cr);
      parts.push({
        geometry: extrudeVertical(pocketShape, skirtDepth + 0.5, -skirtDepth + 0.15, false),
        isHostCutout: true,
        role: 'cutout',
      });
      if (isFlush) {
        parts.push({
          geometry: makeRectGroove(outerW, outerD, 0.95, 0.6, cr),
          isHostCutout: true,
          role: 'cutout',
        });
      }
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
 * Cable Pass-Through Grommet (Flush by default with etched pill groove, or raised collar).
 */
export function buildCableGrommet(cfg) {
  const w = cfg.params.slotWidth ?? 6.0;
  const len = Math.max(cfg.params.slotLength ?? 12.0, w + 0.5);
  const border = Math.max(0, cfg.params.borderWidth ?? 2.2);
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;
  const depth = cfg.params.cutDepth ?? 12;
  const skirtDepth = Math.max(1.5, cfg.skirtDepth ?? 2.5);

  const parts = [];

  if (border > 0.05) {
    const innerBorder = isFlush ? Math.max(0.35, border - 1.05) : border;
    parts.push({
      geometry: makePillFrame(len, w, innerBorder, bezelH + skirtDepth, -skirtDepth),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    if (isFlush) {
      parts.push({
        geometry: makePillGroove(len, w, border, 0.95, 0.6),
        isHostCutout: true,
        role: 'cutout',
      });
    }
  }

  const cutShape = pillShape(len, w);
  parts.push({
    geometry: extrudeVertical(cutShape, depth, -depth + 2.0, false),
    isHostCutout: true,
    role: 'cutout',
  });

  return parts;
}
