import {
  makeBox,
  makeCylinder,
  makeRing,
  mergeNormalized,
} from '../../js/geometry-utils.js';

/**
 * Neodymium Magnet Cutout (Bool) / Pocket:
 * Default: Flush cylindrical Bool pocket carved directly into the Host surface (+0.2 mm FDM clearance)
 * with a preview-only magnet disc so it is easy to see, select, and drag without exporting extra geometry.
 * Matches all 7 Host magnet size presets (3x2 .. 10x3 mm) + Custom.
 */
export function buildMagnetPocket(cfg) {
  const presets = {
    '3x2': { d: 3.0, h: 2.0 },
    '4x2': { d: 4.0, h: 2.0 },
    '5x2': { d: 5.0, h: 2.0 },
    '6x2': { d: 6.0, h: 2.0 },
    '6x3': { d: 6.0, h: 3.0 },
    '8x3': { d: 8.0, h: 3.0 },
    '10x3': { d: 10.0, h: 3.0 },
  };
  const p = presets[cfg.variants?.preset];
  const magR = (p ? p.d : (cfg.params.magnetDia ?? 6.0)) / 2;
  const rawH = p ? p.h : (cfg.params.magnetHeight ?? 3.0);
  const magH = rawH + 0.2; // +0.2mm FDM depth clearance
  const flushBool = cfg.variants?.flushBool ?? true;
  const embedPrintOver = Boolean(cfg.variants?.embedPrintOver);
  // Open push-in: +0.2 mm dia (+0.10 mm R) press-fit; Embedded print-over: +0.5 mm dia (+0.25 mm R) safe drop-in fit!
  const pocketR = magR + (embedPrintOver ? 0.25 : 0.1);
  const skinT = embedPrintOver ? 0.4 : 0; // 0.4 mm (2-layer) solid print-over bridge skin when Embedded is ON

  if (flushBool) {
    // Recessed Bool cutout (open at Y = 0 by default, or sealed under a 0.4 mm print-over skin when Embedded!)
    const cutGeo = embedPrintOver
      ? makeCylinder(pocketR, pocketR, magH, 32, 0, -magH - skinT, 0)
      : makeCylinder(pocketR, pocketR, magH + 0.8, 32, 0, -magH, 0);
    // Preview-only visual magnet disc seated inside the cutout (clickable in editor, never exported)
    const previewMagnet = makeCylinder(magR, magR, rawH, 32, 0, -magH - skinT + 0.1, 0);
    return [
      {
        geometry: previewMagnet,
        colorSlot: cfg.colorSlot,
        previewOnly: true,
        role: 'core',
      },
      {
        geometry: cutGeo,
        isHostCutout: true,
        role: 'cutout',
      },
    ];
  }

  // Optional raised additive boss mode
  const wall = cfg.params.wallThickness ?? 1.6;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const outerR = pocketR + wall;
  const base = makeCylinder(outerR, outerR, 1.2 + skirtDepth, 32, 0, -skirtDepth, 0);
  if (embedPrintOver) {
    // Solid raised boss with sealed internal magnet cavity under a 0.4 mm print-over roof
    const fullBoss = makeCylinder(outerR, outerR, 1.2 + skirtDepth + magH + skinT, 32, 0, -skirtDepth, 0);
    return [
      {
        geometry: fullBoss,
        colorSlot: cfg.colorSlot,
        role: 'core',
      },
      {
        geometry: makeCylinder(pocketR, pocketR, magH, 28, 0, 1.2, 0),
        isHostCutout: true,
      },
    ];
  }
  const pocketWall = makeRing(outerR, pocketR, magH, 1.2);

  return [
    {
      geometry: mergeNormalized([base, pocketWall]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: makeCylinder(pocketR, pocketR, magH + 4.0, 28, 0, 1.2, 0),
      isHostCutout: true,
    },
  ];
}

/**
 * Screw Standoff (M2 / M2.5 / M3):
 * Fixed bore & outer boss diameter that never distorts when skirt depth changes.
 */
export function buildScrewStandoff(cfg, tokens = {}) {
  const specs = {
    m2: { bore: 2.2, outer: 5.4 },
    m25: { bore: 2.7, outer: 6.2 },
    m3: { bore: 3.2, outer: 7.2 },
  };
  const s = specs[cfg.variants.thread ?? 'm3'] ?? specs.m3;
  const h = cfg.params.bossHeight ?? 8.0;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);

  const boss = makeRing(s.outer / 2, s.bore / 2, h, 0);
  const skirt = makeRing(s.outer / 2 + 1.0, s.bore / 2, skirtDepth, -skirtDepth);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  return [
    {
      geometry: mergeNormalized([boss, skirt]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    {
      geometry: makeCylinder(s.bore / 2, s.bore / 2, cutDepth + 1.5, 24, 0, -cutDepth, 0),
      isHostCutout: true,
    },
  ];
}

/**
 * Cable Tie / Retention Clip:
 * Low-profile arch with zip-tie channel.
 */
export function buildCableClip(cfg) {
  const dia = cfg.params.cableDia ?? 4.5;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 2.5);
  const w = dia + 6.0;
  const d = 8.0;

  const base = makeBox(w, 1.5 + skirtDepth, d, 0, -skirtDepth, 0);
  const legL = makeBox(2.2, dia + 1.5, d, -(dia / 2 + 1.1), 1.5, 0);
  const legR = makeBox(2.2, dia + 1.5, d, dia / 2 + 1.1, 1.5, 0);
  const bridge = makeBox(w, 2.0, d, 0, 1.5 + dia + 1.0, 0);

  return [
    {
      geometry: mergeNormalized([base, legL, legR, bridge]),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];
}
