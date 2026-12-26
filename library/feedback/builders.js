import * as THREE from 'three';
import { csgUnion } from '../../js/csg-engine.js';
import {
  makeBox,
  makeCylinder,
  makeRectFrame,
  makeRing,
  mergeNormalized,
} from '../../js/geometry-utils.js';

/**
 * 0.96" I2C OLED Display Bezel:
 * Fixed 27.3 x 27.8mm PCB envelope, 23.5 x 13.5mm viewing window, 4x M2 corner bosses.
 */
export function buildOled096(cfg, tokens = {}) {
  const parts = [];
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const bezelH = cfg.params.bezelHeight ?? 4.5;

  const outerW = 32.0;
  const outerD = 32.0;
  const winW = 24.0;
  const winD = 14.0;

  const bezel = makeRectFrame(outerW, outerD, winW, winD, bezelH + skirtDepth, -skirtDepth, 2.0);
  const bosses = [];
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  for (const sx of [-11.5, 11.5]) {
    for (const sz of [-11.5, 11.5]) {
      const boss = makeRing(2.4, 1.1, 3.0, -skirtDepth);
      boss.translate(sx, 0, sz);
      bosses.push(boss);
    }
  }

  parts.push({
    geometry: mergeNormalized([bezel, ...bosses]),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Host Cutout: viewing window + 4x M2 corner mounting bores through host plate
  parts.push({
    geometry: makeBox(winW, cutDepth + 1.5, winD, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  for (const sx of [-11.5, 11.5]) {
    for (const sz of [-11.5, 11.5]) {
      parts.push({
        geometry: makeCylinder(1.1, 1.1, cutDepth + bezelH + 2.0, 20, sx, -cutDepth, sz),
        isHostCutout: true,
        role: 'cutout',
      });
    }
  }

  if (cfg.variants.showScreen ?? true) {
    const glass = makeBox(winW - 0.6, 1.0, winD - 0.6, 0, bezelH - 1.4, 0);
    parts.push({
      geometry: glass,
      colorSlot: 3,
      previewOnly: true,
      role: 'cap',
    });
  }

  return parts;
}

/**
 * 5mm LED Bezel + Optional Diffuser Dome.
 */
export function buildLedBezel(cfg, tokens) {
  const parts = [];
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const r = (cfg.params.ledDia ?? 5.2) / 2;
  const outerR = Math.max(r + 3.0, (tokens.unitMm - 0.5) * 0.36);

  const collar = makeRing(outerR, r, 2.6 + skirtDepth, -skirtDepth);
  const rim = makeRing(r + 1.6, r, 2.2, 2.4);
  parts.push({
    geometry: csgUnion([collar, rim]),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  parts.push({
    geometry: makeCylinder(r, r, cutDepth + 1.5, 24, 0, -cutDepth, 0),
    isHostCutout: true,
  });

  if ((cfg.variants.diffuser ?? 'dome') === 'dome') {
    // Watertight closed sphere unioned with stem cylinder (no open hemisphere edges!)
    const dome = new THREE.SphereGeometry(r, 20, 14);
    dome.translate(0, 3.8, 0);
    const stem = makeCylinder(r * 0.92, r * 0.92, 2.4, 20, 0, 1.8, 0);
    parts.push({
      geometry: csgUnion([dome, stem]),
      colorSlot: cfg.capColorSlot ?? 4,
      role: 'cap',
    });
  }

  return parts;
}

/**
 * Unified TFT / LCD Display Mount (2.8" ILI9341 Touch, 2.4" ILI9341, 1.8" ST7735, 1.28" Round GC9A01, 16x2 LCD):
 * Auto-cuts the exact active viewing/touch window through the Host plate, adds a clean front bezel,
 * and builds underside M3 mounting bosses (at exact datasheet pitch) or retention collar.
 */
export function buildTftDisplay(cfg, tokens = {}) {
  const specs = {
    ili9341_28: {
      round: false,
      pcbW: 86.0,
      pcbD: 50.0,
      winW: 58.4,
      winD: 44.0,
      holePitchX: 76.1,
      holePitchZ: 44.0,
      holeR: 1.5,
    },
    ili9341_24: {
      round: false,
      pcbW: 77.2,
      pcbD: 42.8,
      winW: 49.8,
      winD: 37.5,
      holePitchX: 0,
      holePitchZ: 0,
      holeR: 0,
    },
    st7735_18: {
      round: false,
      pcbW: 58.0,
      pcbD: 34.5,
      winW: 35.8,
      winD: 28.8,
      holePitchX: 52.0,
      holePitchZ: 28.5,
      holeR: 1.5,
    },
    gc9a01_128: {
      round: true,
      outerR: 20.5,
      winR: 16.4,
    },
    lcd_1602: {
      round: false,
      pcbW: 80.0,
      pcbD: 36.0,
      winW: 72.0,
      winD: 25.0,
      holePitchX: 75.0,
      holePitchZ: 31.0,
      holeR: 1.5,
    },
  };

  const s = specs[cfg.variants?.model ?? 'ili9341_28'] ?? specs.ili9341_28;
  const bezelH = Math.max(0.4, cfg.params.bezelHeight ?? 2.2);
  const border = Math.max(1.2, cfg.params.borderWidth ?? 2.4);
  const skirtDepth = Math.max(1.0, cfg.skirtDepth ?? 3.5);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.5;

  const parts = [];

  if (s.round) {
    const outerR = Math.max(s.outerR, s.winR + border);
    const bezel = makeRing(outerR, s.winR, bezelH + skirtDepth, -skirtDepth, 40);
    parts.push({
      geometry: bezel,
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeCylinder(s.winR, s.winR, cutDepth + 1.5, 40, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    if (cfg.variants?.showScreen ?? true) {
      parts.push({
        geometry: makeCylinder(s.winR - 0.3, s.winR - 0.3, 1.0, 40, 0, bezelH - 1.2, 0),
        colorSlot: 3,
        previewOnly: true,
        role: 'cap',
      });
    }
    return parts;
  }

  const outerW = s.winW + border * 2;
  const outerD = s.winD + border * 2;
  const geos = [
    makeRectFrame(outerW, outerD, s.winW, s.winD, bezelH + skirtDepth, -skirtDepth, 2.0),
  ];

  // Underside 4x M3 mounting bosses at exact datasheet spacing (when board has corner holes)
  if (s.holePitchX > 0 && s.holePitchZ > 0) {
    const bossH = Math.max(4.0, skirtDepth + 1.5);
    const hx = s.holePitchX / 2;
    const hz = s.holePitchZ / 2;
    for (const sx of [-hx, hx]) {
      for (const sz of [-hz, hz]) {
        const boss = makeRing(s.holeR + 1.8, s.holeR, bossH, -bossH, 20);
        boss.translate(sx, 0, sz);
        geos.push(boss);
      }
    }
  } else {
    // Underside perimeter PCB retention frame for hole-less breakout modules (e.g. 2.4" ILI9341)
    const cradleH = Math.max(4.0, skirtDepth + 1.5);
    geos.push(makeRectFrame(s.pcbW + 3.2, s.pcbD + 3.2, s.pcbW + 0.4, s.pcbD + 0.4, cradleH, -cradleH, 1.5));
  }

  parts.push({
    geometry: mergeNormalized(geos),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Host Cutout: exact active touch/viewing window + 4x M3 mounting screw bores
  parts.push({
    geometry: makeBox(s.winW, cutDepth + 1.5, s.winD, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  if (s.holePitchX > 0 && s.holePitchZ > 0) {
    const hx = s.holePitchX / 2;
    const hz = s.holePitchZ / 2;
    for (const sx of [-hx, hx]) {
      for (const sz of [-hz, hz]) {
        parts.push({
          geometry: makeCylinder(s.holeR, s.holeR, cutDepth + bezelH + 2.0, 20, sx, -cutDepth, sz),
          isHostCutout: true,
          role: 'cutout',
        });
      }
    }
  }

  if (cfg.variants?.showScreen ?? true) {
    parts.push({
      geometry: makeBox(s.winW - 0.6, 1.0, s.winD - 0.6, 0, bezelH - 1.2, 0),
      colorSlot: 3,
      previewOnly: true,
      role: 'cap',
    });
  }

  return parts;
}
