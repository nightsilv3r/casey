import * as THREE from 'three';
import { csgUnion } from '../../js/csg-engine.js';
import {
  makeBox,
  makeCircleGroove,
  makeCylinder,
  makeRectFrame,
  makeRectGroove,
  makeRing,
  mergeNormalized,
} from '../../js/geometry-utils.js';

/**
 * 0.96" I2C OLED Display Bezel (SSD1306 4-Pin Module):
 * Datasheet-verified 27.3 × 27.8 mm PCB, 26.7 × 19.26 × 1.4 mm glass, 21.74 × 10.86 mm active area
 * (offset +1.97 mm toward bottom ribbon relative to active center), 4× M2 holes at 23.3 × 23.8 mm pitch,
 * plus underside PCB, glass & 4-pin I2C header fit-check preview.
 */
export function buildOled096(cfg, tokens = {}) {
  const parts = [];
  const hostT = Math.max(1.5, tokens.hostThickness ?? 4.0);
  const skirtDepth = Math.max(4.5, cfg.skirtDepth ?? 3.0);
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;

  const winW = 22.6; // 21.74 mm active area + 0.43 mm/side clearance
  const winD = 11.8; // 10.86 mm active area + 0.47 mm/side clearance
  const outerW = 28.0;
  const outerD = 18.0;
  const frameW = isFlush ? outerW - 2.2 : outerW;
  const frameD = isFlush ? outerD - 2.2 : outerD;

  // Active area starts ~6.5 mm from top 4-pin edge (center 11.93 mm vs 13.90 mm PCB center -> +1.97 mm Z shift)
  const pcbOffZ = 1.97;
  const glassThick = 1.4;
  const pcbThick = 1.6;
  const hx = 23.3 / 2; // 11.65 mm
  const hz = 23.8 / 2; // 11.90 mm
  const bossH = Math.max(skirtDepth, hostT + glassThick);

  const bezelTopY = isFlush ? -0.15 : bezelH;
  const bezel = makeRectFrame(frameW, frameD, winW, winD, bezelTopY + skirtDepth, -skirtDepth, 1.6);
  const bosses = [];
  const cutDepth = Math.max(tokens.hostThickness ?? 6, bossH) + 3.0;
  for (const sx of [-hx, hx]) {
    for (const sz of [-hz + pcbOffZ, hz + pcbOffZ]) {
      const boss = makeRing(2.2, 1.05, bossH, -bossH, 20);
      boss.translate(sx, 0, sz);
      bosses.push(boss);
    }
  }

  parts.push({
    geometry: mergeNormalized([bezel, ...bosses]),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Host Cutout: active viewing window + 4× M2 corner mounting bores + flush graphic groove
  parts.push({
    geometry: makeBox(winW, cutDepth + 1.5, winD, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  for (const sx of [-hx, hx]) {
    for (const sz of [-hz + pcbOffZ, hz + pcbOffZ]) {
      parts.push({
        geometry: makeCylinder(1.05, 1.05, cutDepth + bezelH + 2.0, 20, sx, -cutDepth, sz),
        isHostCutout: true,
        role: 'cutout',
      });
    }
  }
  if (isFlush) {
    parts.push({
      geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.8),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  if (cfg.variants.showScreen ?? true) {
    parts.push({
      geometry: makeBox(winW - 0.6, 1.0, winD - 0.6, 0, bezelH - 1.2, 0),
      colorSlot: 3,
      previewOnly: true,
      role: 'cap',
    });
    // Underside fit-check preview: 26.7 × 19.26 × 1.4 mm OLED glass + 27.3 × 27.8 × 1.6 mm PCB + 4-pin header
    parts.push({
      geometry: makeBox(26.7, glassThick, 19.26, 0, -(hostT + glassThick), pcbOffZ),
      colorSlot: 4,
      previewOnly: true,
      role: 'core',
    });
    parts.push({
      geometry: makeBox(27.3, pcbThick, 27.8, 0, -(hostT + glassThick + pcbThick), pcbOffZ),
      colorSlot: 2,
      previewOnly: true,
      role: 'core',
    });
    // 4-pin 2.54 mm I2C header (1.5 mm from top PCB edge, projecting ~8.5 mm behind PCB)
    parts.push({
      geometry: makeBox(10.16, 8.5, 2.54, 0, -(hostT + glassThick + pcbThick + 8.5), pcbOffZ - 13.9 + 1.5),
      colorSlot: 3,
      previewOnly: true,
      role: 'core',
    });
  }

  return parts;
}

/**
 * 5mm LED Bezel + Optional Diffuser Dome (flush Y <= 0 collar + etched circular groove).
 */
export function buildLedBezel(cfg, tokens) {
  const parts = [];
  const skirtDepth = Math.max(3.0, cfg.skirtDepth ?? 3.0);
  const r = (cfg.params.ledDia ?? 5.2) / 2;
  const outerR = Math.max(r + 3.0, (tokens.unitMm - 0.5) * 0.36);
  const innerCollarR = Math.max(r + 1.0, outerR - 1.15);

  const collar = makeRing(innerCollarR, r, skirtDepth, -skirtDepth);
  parts.push({
    geometry: collar,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  parts.push({
    geometry: makeCylinder(r, r, cutDepth + 1.5, 24, 0, -cutDepth, 0),
    isHostCutout: true,
  });
  parts.push({
    geometry: makeCircleGroove(outerR, 1.05, 0.6, 36),
    isHostCutout: true,
  });

  if ((cfg.variants.diffuser ?? 'dome') === 'dome') {
    // Watertight closed sphere unioned with stem cylinder (detached cap for support-free printing!)
    const dome = new THREE.SphereGeometry(r, 20, 14);
    dome.translate(0, 1.6, 0);
    const stem = makeCylinder(r * 0.92, r * 0.92, 2.0, 20, 0, -0.2, 0);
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
  const msp2807Spec = {
    round: false,
    pcbW: 86.0,
    pcbD: 50.0,
    pcbOffsetX: 4.9, // Active area starts 9.30 mm from no-header edge (center 38.10 mm) -> PCB center +4.90 mm (3.00 vs 6.92 mm overhang)
    glassW: 69.2,
    glassD: 50.0,
    glassOffsetX: 2.9, // Glass starts 6.40 mm from no-header edge (center 41.00 mm) -> +2.90 mm
    glassThick: 4.0, // 5.6 mm total module thickness minus 1.6 mm PCB
    winW: 58.4, // 57.6 mm active area + 0.4 mm/side clearance
    winD: 44.0, // 43.2 mm active area + 0.4 mm/side clearance
    holePitchX: 76.08,
    holePitchZ: 44.0,
    holeOffsetX: 2.94, // Holes at -35.10 mm (3.00 mm from -X edge) & +40.98 mm (6.92 mm from +X edge)
    holeR: 1.5,
    bossOuterR: 2.85,
    pinHeader: { offsetX: 45.9, offsetZ: 0, width: 2.54, length: 35.56, depth: 11.2 }, // 14-pin 2.54 mm header, 2.00 mm from +X edge
  };

  const specs = {
    ili9341_28: msp2807Spec,
    kmrtm28028_spi: msp2807Spec,
    ili9341_24: {
      // MSP2402 2.4" ILI9341 SPI: 77.18 × 42.72 mm PCB, 48.96 × 36.72 mm active area, hole-less perimeter cradle
      round: false,
      pcbW: 77.18,
      pcbD: 42.72,
      pcbOffsetX: 5.1, // Active area starts ~9.0 mm from no-header edge -> PCB shifted +5.1 mm toward 14-pin header
      glassW: 60.26,
      glassD: 42.72,
      glassOffsetX: 2.7,
      glassThick: 3.8,
      winW: 49.8, // 48.96 mm active area + 0.42 mm/side
      winD: 37.5, // 36.72 mm active area + 0.39 mm/side
      holePitchX: 0,
      holePitchZ: 0,
      holeR: 0,
      pinHeader: { offsetX: 41.7, offsetZ: 0, width: 2.54, length: 35.56, depth: 11.2 },
    },
    st7735_18: {
      // MSP1803 1.8" ST7735 Red PCB: 58.0 × 34.5 mm PCB, 35.04 × 28.03 mm active area, 52.0 × 28.5 mm M3 holes
      round: false,
      pcbW: 58.0,
      pcbD: 34.5,
      pcbOffsetX: 4.68, // Active area starts ~6.8 mm from top/SD edge (center 24.32 vs 29.00 PCB center)
      glassW: 46.5,
      glassD: 34.5,
      glassOffsetX: 2.0,
      glassThick: 3.2,
      winW: 35.8, // 35.04 mm active area + 0.38 mm/side
      winD: 28.8, // 28.03 mm active area + 0.38 mm/side
      holePitchX: 52.0,
      holePitchZ: 28.5,
      holeOffsetX: 4.68, // Holes 3.0 mm from all 4 PCB edges (centered on PCB)
      holeR: 1.5,
      bossOuterR: 2.85,
      pinHeader: { offsetX: 31.68, offsetZ: 0, width: 2.54, length: 20.32, depth: 10.5 }, // 8-pin 2.54 mm header
    },
    gc9a01_128: {
      // 1.28" Round IPS GC9A01: Ø32.40 mm active area, Ø35.4 mm glass, 38.0 × 45.8 mm breakout PCB w/ 7-pin tab
      round: true,
      outerR: 20.0,
      winR: 16.0, // Ø32.0 mm clean bezel over Ø32.4 mm active edge
      glassR: 17.7, // Ø35.4 mm glass module
      glassThick: 2.4,
      pcbW: 38.0,
      pcbD: 45.8,
      pcbOffsetZ: 3.9, // Bottom tab extends +7.8 mm toward +Z for 7-pin header
      pinHeader: { offsetX: 0, offsetZ: 20.9, width: 17.78, length: 2.54, depth: 10.5 }, // 7-pin 2.54 mm header
    },
    lcd_1602: {
      // 1602A 16×2 Character LCD (HD44780): 80.0 × 36.0 mm PCB, 71.2 × 25.2 × 8.6 mm metal bezel, 64.5 × 16.0 mm viewing area
      round: false,
      pcbW: 80.0,
      pcbD: 36.0,
      glassW: 71.2, // Metal bezel housing sitting 8.6 mm tall off the PCB
      glassD: 25.2,
      glassThick: 8.6,
      winW: 65.2, // 64.5 mm viewing area + 0.35 mm/side
      winD: 16.6, // 16.0 mm viewing area + 0.3 mm/side
      holePitchX: 75.0,
      holePitchZ: 31.0,
      holeR: 1.3, // Ø2.6 mm for M2.5 screws (datasheet Ø2.5 mm holes)
      bossOuterR: 2.6,
      pinHeader: { offsetX: -12.0, offsetZ: -15.5, width: 40.64, length: 2.54, depth: 10.5 }, // 16-pin top-edge header
    },
  };

  const s = specs[cfg.variants?.model ?? 'ili9341_28'] ?? specs.ili9341_28;
  const hostT = Math.max(1.5, tokens.hostThickness ?? 4.0);
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;
  const border = Math.max(1.2, cfg.params.borderWidth ?? 2.4);
  const skirtDepth = Math.max(3.5, cfg.skirtDepth ?? 3.5);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.5;

  const parts = [];

  if (s.round) {
    const outerR = Math.max(s.outerR, s.winR + border);
    const frameR = isFlush ? Math.max(s.winR + 0.9, outerR - 1.15) : outerR;
    const bezelTopY = isFlush ? -0.15 : bezelH;
    const collarDepth = Math.max(skirtDepth, hostT + (s.glassThick ?? 2.4));
    const bezel = makeRing(frameR, s.winR, bezelTopY + skirtDepth, -skirtDepth, 40);
    const retainCollar = makeRing(
      (s.glassR ?? 17.7) + 2.0,
      (s.glassR ?? 17.7) + 0.25,
      collarDepth - hostT + 0.6,
      -collarDepth,
      40
    );
    parts.push({
      geometry: mergeNormalized([bezel, retainCollar]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeCylinder(s.winR, s.winR, cutDepth + 1.5, 40, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    if (isFlush) {
      parts.push({
        geometry: makeCircleGroove(outerR, 1.05, 0.6, 44),
        isHostCutout: true,
        role: 'cutout',
      });
    }
    if (cfg.variants?.showScreen ?? true) {
      const gT = s.glassThick ?? 2.4;
      const pcbT = 1.6;
      parts.push({
        geometry: makeCylinder(s.winR - 0.3, s.winR - 0.3, 1.0, 40, 0, bezelH - 1.2, 0),
        colorSlot: 3,
        previewOnly: true,
        role: 'cap',
      });
      // Underside fit-check preview: Ø35.4 mm glass + 38.0 × 45.8 mm breakout PCB + 7-pin header
      parts.push({
        geometry: makeCylinder(s.glassR ?? 17.7, s.glassR ?? 17.7, gT, 40, 0, -(hostT + gT), 0),
        colorSlot: 4,
        previewOnly: true,
        role: 'core',
      });
      parts.push({
        geometry: makeBox(s.pcbW ?? 38.0, pcbT, s.pcbD ?? 45.8, 0, -(hostT + gT + pcbT), s.pcbOffsetZ ?? 3.9),
        colorSlot: 2,
        previewOnly: true,
        role: 'core',
      });
      if (s.pinHeader) {
        const ph = s.pinHeader;
        parts.push({
          geometry: makeBox(ph.width, ph.depth, ph.length, ph.offsetX ?? 0, -(hostT + gT + pcbT + ph.depth), ph.offsetZ ?? 0),
          colorSlot: 3,
          previewOnly: true,
          role: 'core',
        });
      }
    }
    return parts;
  }

  const outerW = s.winW + border * 2;
  const outerD = s.winD + border * 2;
  const frameW = isFlush ? Math.max(s.winW + 1.4, outerW - 2.2) : outerW;
  const frameD = isFlush ? Math.max(s.winD + 1.4, outerD - 2.2) : outerD;
  const bezelTopY = isFlush ? -0.15 : bezelH;
  const geos = [
    makeRectFrame(frameW, frameD, s.winW, s.winD, bezelTopY + skirtDepth, -skirtDepth, 1.8),
  ];

  // Underside 4x mounting bosses at exact datasheet spacing (extended to clear LCD glass thickness!)
  const glassThick = s.glassThick ?? 0;
  const holeOffX = s.holeOffsetX ?? 0;
  if (s.holePitchX > 0 && s.holePitchZ > 0) {
    const bossH = Math.max(4.0, skirtDepth + 1.5, glassThick > 0 ? hostT + glassThick : 0);
    const bossR = s.bossOuterR ?? (s.holeR + 1.8);
    const hx = s.holePitchX / 2;
    const hz = s.holePitchZ / 2;
    for (const sx of [-hx + holeOffX, hx + holeOffX]) {
      for (const sz of [-hz, hz]) {
        const boss = makeRing(bossR, s.holeR, bossH, -bossH, 20);
        boss.translate(sx, 0, sz);
        geos.push(boss);
      }
    }
  } else {
    // Underside perimeter PCB retention frame for hole-less breakout modules (e.g. 2.4" ILI9341 MSP2402)
    const cradleH = Math.max(4.0, skirtDepth + 1.5, hostT + glassThick + 1.8);
    const cradle = makeRectFrame(s.pcbW + 3.2, s.pcbD + 3.2, s.pcbW + 0.4, s.pcbD + 0.4, cradleH - hostT + 0.6, -cradleH, 1.5);
    if (s.pcbOffsetX) cradle.translate(s.pcbOffsetX, 0, 0);
    geos.push(cradle);
  }

  parts.push({
    geometry: mergeNormalized(geos),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Host Cutout: exact active touch/viewing window + 4x M3 mounting screw bores + flush graphic groove
  parts.push({
    geometry: makeBox(s.winW, cutDepth + 1.5, s.winD, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  if (isFlush) {
    parts.push({
      geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 2.0),
      isHostCutout: true,
      role: 'cutout',
    });
  }
  if (s.holePitchX > 0 && s.holePitchZ > 0) {
    const hx = s.holePitchX / 2;
    const hz = s.holePitchZ / 2;
    for (const sx of [-hx + holeOffX, hx + holeOffX]) {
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
    // Underside fit-check preview of the actual LCD glass module + full PCB envelope inside the case (never exported!)
    const gT = s.glassThick ?? 2.8;
    const pcbT = 1.6;
    if (s.glassW && s.glassD) {
      parts.push({
        geometry: makeBox(s.glassW, gT, s.glassD, s.glassOffsetX ?? 0, -(hostT + gT), 0),
        colorSlot: 4,
        previewOnly: true,
        role: 'core',
      });
    }
    if (s.pcbW && s.pcbD) {
      parts.push({
        geometry: makeBox(s.pcbW, pcbT, s.pcbD, s.pcbOffsetX ?? 0, -(hostT + gT + pcbT), 0),
        colorSlot: 2,
        previewOnly: true,
        role: 'core',
      });
    }
    if (s.pinHeader) {
      const ph = s.pinHeader;
      parts.push({
        geometry: makeBox(ph.width, ph.depth, ph.length, ph.offsetX ?? 0, -(hostT + gT + pcbT + ph.depth), ph.offsetZ ?? 0),
        colorSlot: 3,
        previewOnly: true,
        role: 'core',
      });
    }
  }

  return parts;
}
