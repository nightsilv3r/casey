import * as THREE from 'three';
import { csgSubtract, csgUnion } from '../../js/csg-engine.js';
import { buildGlyphExtrusionGeometries } from '../layout/builders.js';
import {
  makeBox,
  makeCircleGroove,
  makeCylinder,
  makeRectFrame,
  makeRectGroove,
  makeRing,
  makeTaperedRoundedBox,
  mergeNormalized,
  roundedRectShape,
  extrudeVertical,
} from '../../js/geometry-utils.js';

/**
 * Mechanical Key MX (Datasheet-Accurate Snap-In Socket):
 * - Top 1.5 mm retention lip: exact 14.0 × 14.0 mm (+ clearance) so Cherry MX / Gateron / Kailh
 *   snap-clips lock firmly with a real click.
 * - Below 1.5 mm: 15.6 × 15.6 mm underside clip-relief undercut punched through the host plate
 *   so switches still click in cleanly even on thick 3–6 mm 3D-printed enclosures!
 * - Optional raised bezel (bezelHeight, default 0.6 mm) + skirt for curved hosts.
 */
export function buildMxKey(cfg, tokens) {
  const parts = [];
  const u = tokens.unitMm;
  const gap = Math.max(0, tokens.gapMm ?? 0);
  const unitsX =
    cfg.params.keyWidthMm !== undefined ? cfg.params.keyWidthMm / u : cfg.params.keyUnitsX ?? 1;
  const clearance = cfg.params.socketClearance ?? 0.05;
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const skirtDepth = Math.max(1.5, cfg.skirtDepth ?? 3.0);
  const outerW =
    cfg.params.keyWidthMm !== undefined
      ? Math.max(17.5, cfg.params.keyWidthMm - 0.5)
      : Math.max(17.5, unitsX * u + Math.max(0, unitsX - 1) * gap - 0.5);
  const outerD = Math.max(17.5, u - 0.5);
  const isFlush = bezelH <= 0.01;
  const frameW = isFlush ? Math.max(16.0, outerW - 2.2) : outerW;
  const frameD = isFlush ? Math.max(16.0, outerD - 2.2) : outerD;

  const hole = 14.0 + clearance * 2;        // 14.1 mm default for FDM snap-fit
  const clipRelief = 15.6 + clearance * 2;  // 15.7 mm underside relief for MX snap-clips
  const lipThickness = 1.5;                 // Official Cherry MX plate lip thickness
  const topY = bezelH;
  const lipBottomY = topY - lipThickness;   // Exact 1.5 mm below top seating surface
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  // 1. Exact 1.5 mm top snap-in retention lip (14.0 × 14.0 mm opening)
  const snapLip = makeRectFrame(frameW, frameD, hole, hole, lipThickness, lipBottomY, 1.0);
  parts.push({
    geometry: snapLip,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 2. Lower skirt below the 1.5 mm lip (overlapped 0.15 mm upward for watertight Manifold union!)
  const lowerSkirtH = lipBottomY - (-skirtDepth);
  if (lowerSkirtH > 0.1) {
    parts.push({
      geometry: makeRectFrame(frameW, frameD, clipRelief, clipRelief, lowerSkirtH + 0.15, -skirtDepth, 1.0),
      colorSlot: cfg.colorSlot,
      role: 'skirt',
    });
  }

  // 3. Automatic Stepped Host Cutout + Flush Graphic Frame Groove (zero-support face-down printing!)
  const upperCut = makeBox(hole, lipThickness + 2.0, hole, 0, lipBottomY - 0.1, 0);
  const reliefH = Math.max(2.0, lipBottomY - (-cutDepth));
  const lowerReliefCut = makeBox(clipRelief, reliefH, clipRelief, 0, -cutDepth, 0);
  parts.push({ geometry: upperCut, isHostCutout: true });
  parts.push({ geometry: lowerReliefCut, isHostCutout: true });
  if (isFlush) {
    parts.push({ geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.2), isHostCutout: true });
  }

  // 4. Optional Keycap variant (toggleable Hollow Side Skirt vs Open Floating Stem!)
  const capType = cfg.variants.keycap ?? 'dsa';
  if (capType !== 'none') {
    const hollowSkirt = cfg.variants.hollowSkirt ?? true;
    const capW = Math.max(15.2, outerW - 0.8);
    const capD = Math.max(15.2, outerD - 0.8);
    const stemBottomY = topY + 0.6;
    const wallT = 1.45;
    const roofT = 2.5;
    let solidCap;

    if (hollowSkirt) {
      let outerShell;
      let innerCav;
      let stemH;

      if (capType === 'dsa') {
        const capH = 7.6;
        const topW = Math.max(11.0, capW - 4.2);
        const topD = Math.max(11.0, capD - 4.2);
        outerShell = makeTaperedRoundedBox(capW, capD, topW, topD, capH, stemBottomY, 1.8);
        innerCav = makeTaperedRoundedBox(
          capW - wallT * 2,
          capD - wallT * 2,
          Math.max(7.2, topW - wallT * 2),
          Math.max(7.2, topD - wallT * 2),
          capH - roofT + 0.5,
          stemBottomY - 0.5,
          0.7
        );
        stemH = capH - roofT + 0.8;
      } else if (capType === 'cherry') {
        const capH = 8.4;
        const topW = Math.max(10.8, capW - 4.4);
        const topD = Math.max(10.4, capD - 4.6);
        outerShell = makeTaperedRoundedBox(capW, capD, topW, topD, capH, stemBottomY, 1.5, -0.7, 0.10);
        innerCav = makeTaperedRoundedBox(
          capW - wallT * 2,
          capD - wallT * 2,
          Math.max(7.2, topW - wallT * 2),
          Math.max(7.2, topD - wallT * 2),
          capH - roofT + 0.5,
          stemBottomY - 0.5,
          0.6,
          -0.5,
          0.06
        );
        stemH = capH - roofT + 0.8;
      } else if (capType === 'typewriter') {
        // Oldschool Typewriter: round tapered hollow skirt + flat recessed face + vintage outer bezel rim
        const capH = 7.4;
        const rBot = Math.min(capW, capD) * 0.49;
        const rTop = rBot * 0.88;
        const body = makeCylinder(rTop, rBot, capH, 36, 0, stemBottomY, 0);
        const rimRing = makeRing(rTop, Math.max(4.0, rTop - 1.15), 0.75, stemBottomY + capH - 0.1, 36);
        outerShell = csgUnion([body, rimRing]);
        innerCav = makeCylinder(
          Math.max(3.6, rTop - wallT),
          Math.max(3.8, rBot - wallT),
          capH - roofT + 0.5,
          36,
          0,
          stemBottomY - 0.5,
          0
        );
        stemH = capH - roofT + 0.8;
      } else {
        // Dome profile: tapered rounded skirt + smooth curved dome crown
        const skirtH = 5.4;
        const topW = Math.max(11.5, capW - 2.6);
        const topD = Math.max(11.5, capD - 2.6);
        const skirt = makeTaperedRoundedBox(capW, capD, topW, topD, skirtH, stemBottomY, 2.4);
        const dome = new THREE.SphereGeometry(Math.min(topW, topD) * 0.5, 24, 16);
        dome.scale(topW / Math.min(topW, topD), 0.42, topD / Math.min(topW, topD));
        dome.translate(0, stemBottomY + skirtH - 0.4, 0);
        outerShell = csgUnion([skirt, dome]);
        innerCav = makeTaperedRoundedBox(
          capW - wallT * 2,
          capD - wallT * 2,
          Math.max(7.4, topW - wallT * 2),
          Math.max(7.4, topD - wallT * 2),
          skirtH - 0.8 + 0.5,
          stemBottomY - 0.5,
          1.0
        );
        stemH = skirtH + 0.4;
      }

      // Hollow out the underside skirt, then fuse the Ø5.6 mm stem post inside (flush with skirt bottom!)
      const hollowShell = csgSubtract(outerShell, [innerCav]);
      const stemCyl = makeCylinder(2.8, 2.8, stemH, 24, 0, stemBottomY, 0);
      solidCap = csgUnion([hollowShell, stemCyl]);
    } else {
      // Open Floating Stem style (no side skirt walls around stem)
      const capBaseY = stemBottomY + 4.0;
      const capGeos = [makeCylinder(2.8, 2.8, 4.6, 24, 0, stemBottomY, 0)];
      if (capType === 'dsa') {
        const topW = Math.max(11.0, capW - 4.2);
        const topD = Math.max(11.0, capD - 4.2);
        capGeos.push(makeTaperedRoundedBox(capW, capD, topW, topD, 3.6, capBaseY, 1.8));
      } else if (capType === 'cherry') {
        const topW = Math.max(10.8, capW - 4.4);
        const topD = Math.max(10.4, capD - 4.6);
        capGeos.push(makeTaperedRoundedBox(capW, capD, topW, topD, 4.4, capBaseY, 1.5, -0.7, 0.10));
      } else if (capType === 'typewriter') {
        const rBot = Math.min(capW, capD) * 0.49;
        const rTop = rBot * 0.90;
        const discH = 3.2;
        capGeos.push(makeCylinder(rTop, rBot, discH, 36, 0, capBaseY, 0));
        capGeos.push(makeRing(rTop, Math.max(4.0, rTop - 1.15), 0.75, capBaseY + discH - 0.1, 36));
      } else {
        const dome = new THREE.SphereGeometry(Math.min(capW, capD) * 0.48, 24, 16);
        dome.scale(1, 0.52, 1);
        dome.translate(0, capBaseY + 2.0, 0);
        capGeos.push(dome);
      }
      solidCap = csgUnion(capGeos);
    }

    // Carve the real Cherry MX '+' cross cavity (4.20 × 1.28 × 4.2 mm)
    const crossSpan = 4.2;
    const crossArm = 1.28;
    const crossDepth = 4.2;
    const crossBarX = makeBox(crossSpan, crossDepth + 0.4, crossArm, 0, stemBottomY - 0.4, 0);
    const crossBarZ = makeBox(crossArm, crossDepth + 0.4, crossSpan, 0, stemBottomY - 0.4, 0);
    const capCuts = [crossBarX, crossBarZ];

    // Optional etched or extruded Material Icon / Emoji / Text legend on the top of the keycap
    const iconKind = cfg.variants?.capIconKind ?? 'none';
    const iconVal =
      cfg.variants?.capIconValue ??
      (iconKind === 'text' ? 'Text' : iconKind === 'emoji' ? '⚡' : 'bolt');
    const iconStyle = cfg.variants?.capIconStyle ?? 'etch';
    const iconColorSlot = Number(cfg.variants?.capIconColorSlot ?? 1);
    const capSlot = cfg.capColorSlot ?? cfg.params.capColorSlot ?? 2;
    let finalCap;
    let extraIconPart = null;

    if (
      (iconKind === 'material' || iconKind === 'emoji' || iconKind === 'text') &&
      String(iconVal).trim().length > 0
    ) {
      solidCap.computeBoundingBox();
      const rawTopY = solidCap.boundingBox ? solidCap.boundingBox.max.y : stemBottomY + 7.6;
      // On Typewriter caps, seat the legend on the recessed inner face inside the vintage bezel rim!
      const capTopY = capType === 'typewriter' ? rawTopY - 0.65 : rawTopY;
      const iconSize =
        capType === 'typewriter'
          ? Math.min(capW, capD) * (iconKind === 'text' ? 0.50 : 0.44)
          : iconKind === 'text'
          ? Math.min(capW * 0.62, capD * 0.62)
          : Math.min(capW, capD) * 0.50;
      const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
      const etchDepth =
        capType === 'dome' ? 1.85 : capType === 'cherry' ? 1.75 : 1.35;
      if (iconStyle === 'etch') {
        const glyphCuts = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          etchDepth + 1.2,
          capTopY - etchDepth,
          iconFont
        );
        finalCap = csgSubtract(solidCap, [...capCuts, ...glyphCuts]);
        const inlayGeos = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          0.25,
          capTopY - etchDepth + 0.03,
          iconFont
        );
        if (inlayGeos.length > 0) {
          extraIconPart = {
            geometry: mergeNormalized(inlayGeos),
            colorSlot: iconColorSlot,
            previewOnly: true,
            role: 'cap',
          };
        }
      } else {
        const carvedCap = csgSubtract(solidCap, capCuts);
        const sinkY = capType === 'dome' || capType === 'cherry' ? 0.95 : 0.4;
        const glyphSolids = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          sinkY + 0.85,
          capTopY - sinkY,
          iconFont
        );
        if (iconColorSlot === capSlot) {
          finalCap = csgUnion([carvedCap, ...glyphSolids]);
        } else {
          finalCap = carvedCap;
          if (glyphSolids.length > 0) {
            extraIconPart = {
              geometry: mergeNormalized(glyphSolids),
              colorSlot: iconColorSlot,
              previewOnly: Boolean(cfg.variants.previewOnlyCap),
              role: 'cap',
            };
          }
        }
      }
    } else {
      finalCap = csgSubtract(solidCap, capCuts);
    }

    parts.push({
      geometry: finalCap,
      colorSlot: capSlot,
      previewOnly: Boolean(cfg.variants.previewOnlyCap),
      role: 'cap',
    });
    if (extraIconPart) parts.push(extraIconPart);
  }

  return parts;
}


/**
 * Rotary Encoder EC11 (Datasheet-Accurate Mount):
 * - Top 2.5 mm bushing collar with exact Ø7.2 mm M7 shaft bore so the hex nut threads cleanly.
 * - Underside 13.0 × 13.0 mm body relief pocket punched through thicker host plates!
 */
export function buildRotaryEncoder(cfg, tokens) {
  const parts = [];
  const skirtDepth = Math.max(2.5, cfg.skirtDepth ?? 3.0);
  const baseSize = Math.max(17, tokens.unitMm - 0.5);
  const outerR = baseSize / 2;
  const innerCollarR = Math.max(5.5, outerR - 1.15);

  // Flush Y <= 0 M7 bushing grip plate (exact 2.5 mm nut grip depth inside plate, zero top protrusion!)
  const collar = makeRing(innerCollarR, 3.6, 2.5, -2.5);
  parts.push({
    geometry: collar,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Stepped Host Cutout + Etched Circular Graphic Groove:
  // Ø7.2 mm top M7 bushing bore + 13×13 mm underside EC11 body relief below -2.5 mm
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  const nutGripBottomY = -2.5; // Exact 2.5 mm grip thickness for M7 threaded bushing from Y = 0
  const shaftCut = makeCylinder(3.6, 3.6, 4.5, 24, 0, nutGripBottomY - 0.1, 0);
  const bodyReliefH = Math.max(2.0, nutGripBottomY - (-cutDepth));
  const bodyReliefCut = makeBox(13.0, bodyReliefH, 13.0, 0, -cutDepth, 0);
  parts.push({ geometry: shaftCut, isHostCutout: true });
  parts.push({ geometry: bodyReliefCut, isHostCutout: true });
  parts.push({ geometry: makeCircleGroove(outerR, 1.05, 0.6, 40), isHostCutout: true });

  const knobStyle = cfg.variants.knob ?? 'knurled';
  if (knobStyle !== 'none') {
    const r = (cfg.params.knobDiameter ?? 15) / 2;
    const h = cfg.params.knobHeight ?? 14;
    const knobBaseY = 2.2;
    const iconKind = cfg.variants?.capIconKind ?? 'none';
    const knobIconVal =
      cfg.variants?.capIconValue ??
      (iconKind === 'text' ? 'VOL' : iconKind === 'emoji' ? '⚡' : 'volume_up');
    const hasIcon =
      (iconKind === 'material' || iconKind === 'emoji' || iconKind === 'text') &&
      String(knobIconVal).trim().length > 0;
    const knobGeos = [];
    if (knobStyle === 'knurled') {
      knobGeos.push(makeCylinder(r, r, h, 28, 0, knobBaseY, 0));
      // Knurl ridges around circumference
      const ridges = 18;
      for (let i = 0; i < ridges; i++) {
        const a = (i / ridges) * Math.PI * 2;
        const ridge = makeBox(0.9, h - 1.5, 0.9, Math.cos(a) * r, knobBaseY + 0.7, Math.sin(a) * r);
        knobGeos.push(ridge);
      }
      // Pointer indicator bar on top (omitted when an icon is etched/extruded on top)
      if (!hasIcon) {
        knobGeos.push(makeBox(1.4, 1.0, r * 0.7, 0, knobBaseY - 0.2 + h, -r * 0.35));
      }
    } else {
      // Smooth tapered studio knob
      knobGeos.push(makeCylinder(r * 0.84, r, h, 32, 0, knobBaseY, 0));
      if (!hasIcon) {
        knobGeos.push(makeBox(1.4, 1.0, r * 0.6, 0, knobBaseY - 0.2 + h, -r * 0.3));
      }
    }

    let finalKnob = csgUnion(knobGeos);

    // Carve real underside shaft bore so the printed knob presses onto EC11 / 6 mm potentiometers!
    const shaftType = cfg.variants?.shaftType ?? 'd_shaft';
    const boreDepth = Math.min(11.0, Math.max(4.0, h - 2.8));
    let shaftBoreGeo;
    if (shaftType === 'round_6mm') {
      // 6.0 mm knurled T18 / round shaft (+0.16 mm FDM press-fit clearance -> Ø6.16 mm)
      shaftBoreGeo = makeCylinder(3.08, 3.08, boreDepth + 0.5, 32, 0, knobBaseY - 0.5, 0);
    } else {
      // Standard 6.0 mm EC11 / potentiometer D-shaft (Ø6.25 mm bore, 4.75 mm across D-flat)
      const shaftR = 3.125;
      const flatY = 1.625; // shaftR + flatY = 4.75 mm (4.5 mm nominal D-flat + 0.25 mm clearance)
      const cutAng = Math.asin(flatY / shaftR);
      const dShape = new THREE.Shape();
      dShape.absarc(0, 0, shaftR, Math.PI - cutAng, Math.PI * 2 + cutAng, false);
      dShape.closePath();
      shaftBoreGeo = extrudeVertical(dShape, boreDepth + 0.5, knobBaseY - 0.5, false);
    }

    const knobCuts = [shaftBoreGeo];
    const knobSlot = cfg.capColorSlot ?? cfg.params.knobColorSlot ?? 3;
    const iconColorSlot = Number(cfg.variants?.capIconColorSlot ?? 1);
    let extraKnobIconPart = null;

    if (hasIcon) {
      const iconVal = knobIconVal;
      const iconStyle = cfg.variants?.capIconStyle ?? 'etch';
      const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
      const topY = knobBaseY + h;
      const iconSize = r * (iconKind === 'text' ? 1.28 : knobStyle === 'knurled' ? 1.15 : 1.0);
      if (iconStyle === 'etch') {
        const glyphCuts = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 2.2, topY - 1.35, iconFont);
        finalKnob = csgSubtract(finalKnob, [...knobCuts, ...glyphCuts]);
        const inlayGeos = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 0.25, topY - 1.32, iconFont);
        if (inlayGeos.length > 0) {
          extraKnobIconPart = {
            geometry: mergeNormalized(inlayGeos),
            colorSlot: iconColorSlot,
            previewOnly: true,
            role: 'cap',
          };
        }
      } else {
        const boredKnob = csgSubtract(finalKnob, knobCuts);
        const glyphSolids = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 1.0, topY - 0.3, iconFont);
        if (iconColorSlot === knobSlot) {
          finalKnob = csgUnion([boredKnob, ...glyphSolids]);
        } else {
          finalKnob = boredKnob;
          if (glyphSolids.length > 0) {
            extraKnobIconPart = {
              geometry: mergeNormalized(glyphSolids),
              colorSlot: iconColorSlot,
              previewOnly: Boolean(cfg.variants.previewOnlyKnob),
              role: 'cap',
            };
          }
        }
      }
    } else {
      finalKnob = csgSubtract(finalKnob, knobCuts);
    }

    parts.push({
      geometry: finalKnob,
      colorSlot: knobSlot,
      previewOnly: Boolean(cfg.variants.previewOnlyKnob),
      role: 'cap',
    });
    if (extraKnobIconPart) parts.push(extraKnobIconPart);
  }

  return parts;
}


/**
 * Unified Push Button (6×6 & 12×12 Tactile, Ø12 & Ø16 Panel-Mount, Ø24 & Ø30 Sanwa Arcade):
 * Flush Y <= 0 housing with datasheet-accurate bores, underside tactile pockets, and etched graphic grooves.
 */
export function buildTactileButton(cfg, tokens) {
  const parts = [];
  const skirtDepth = Math.max(2.8, cfg.skirtDepth ?? 3.0);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  const sizeKey = cfg.variants?.buttonSize ?? 'tac_12x12';
  const capShape = cfg.variants?.capShape ?? 'none';
  const capH = cfg.params.capHeight ?? 6;

  const specs = {
    tac_6x6:   { kind: 'tactile', pocket: 6.55, plungerR: 2.15, outer: Math.max(12.5, tokens.unitMm - 4.5), capR: 3.4 },
    tac_12x12: { kind: 'tactile', pocket: 12.55, plungerR: 0, outer: Math.max(16.0, tokens.unitMm - 0.5), capR: 5.4 },
    panel_12:  { kind: 'round', boreR: 6.3, outerR: Math.max(8.8, (tokens.unitMm - 0.5) / 2), capR: 5.5 },
    panel_16:  { kind: 'round', boreR: 8.3, outerR: Math.max(10.8, (tokens.unitMm - 0.5) / 2 + 1.4), capR: 7.4 },
    arcade_24: { kind: 'round', boreR: 12.25, outerR: 15.2, capR: 10.6 },
    arcade_30: { kind: 'round', boreR: 15.25, outerR: 18.2, capR: 13.6 },
  };
  const s = specs[sizeKey] ?? specs.tac_12x12;

  if (s.kind === 'round') {
    const innerRingR = Math.max(s.boreR + 1.0, s.outerR - 1.15);
    parts.push({
      geometry: makeRing(innerRingR, s.boreR, skirtDepth, -skirtDepth, 36),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeCylinder(s.boreR, s.boreR, cutDepth + 1.5, 36, 0, -cutDepth, 0),
      isHostCutout: true,
    });
    parts.push({
      geometry: makeCircleGroove(s.outerR, 1.05, 0.6, 40),
      isHostCutout: true,
    });

    if (capShape !== 'none') {
      const capGeo =
        capShape === 'square'
          ? makeBox(s.capR * 1.8, capH, s.capR * 1.8, 0, 0.6, 0)
          : makeCylinder(s.capR * 0.94, s.capR, capH, 32, 0, 0.6, 0);
      parts.push({
        geometry: capGeo,
        colorSlot: cfg.capColorSlot ?? 2,
        role: 'cap',
      });
    }
    return parts;
  }

  // Square PCB Tactile Switch (6×6 mm or 12×12 mm)
  const outer = s.outer;
  const innerOuter = Math.max(s.pocket + 1.6, outer - 2.2);
  if (s.plungerR > 0) {
    // 6×6 mm tactile: Ø4.0 mm top plunger bore + 6.2×6.2 mm underside switch pocket starting at Y = -1.6
    const topLipH = 1.6;
    parts.push({
      geometry: makeRectFrame(innerOuter, innerOuter, s.pocket, s.pocket, skirtDepth, -skirtDepth, 1.0),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeCylinder(s.plungerR, s.plungerR, topLipH + 2.0, 24, 0, -topLipH - 0.1, 0),
      isHostCutout: true,
    });
    parts.push({
      geometry: makeBox(s.pocket, Math.max(2.0, cutDepth - topLipH), s.pocket, 0, -cutDepth, 0),
      isHostCutout: true,
    });
  } else {
    // 12×12 mm tactile: full 12.2×12.2 mm flush pocket opening
    parts.push({
      geometry: makeRectFrame(innerOuter, innerOuter, s.pocket, s.pocket, skirtDepth, -skirtDepth, 1.0),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeBox(s.pocket, cutDepth + 1.5, s.pocket, 0, -cutDepth, 0),
      isHostCutout: true,
    });
  }

  parts.push({
    geometry: makeRectGroove(outer, outer, 1.05, 0.6, 1.4),
    isHostCutout: true,
  });

  if (capShape !== 'none') {
    const capGeo =
      capShape === 'round'
        ? makeCylinder(s.capR * 0.94, s.capR, capH, 28, 0, 0.6, 0)
        : makeBox(s.capR * 1.9, capH, s.capR * 1.9, 0, 0.6, 0);
    parts.push({
      geometry: capGeo,
      colorSlot: cfg.capColorSlot ?? 2,
      role: 'cap',
    });
  }

  return parts;
}


/**
 * Slide Potentiometer (Fader):
 * Flush Y <= 0 mounting frame + 3.0 mm travel slot + etched graphic groove + optional concave fader cap.
 */
export function buildPotentiometer(cfg, tokens) {
  const parts = [];
  const travel = cfg.params.travelMm ?? 45;
  const skirtDepth = Math.max(2.4, cfg.skirtDepth ?? 3.0);
  const outerW = Math.max(16, tokens.unitMm - 0.5);
  const outerD = travel + 14;
  const innerW = Math.max(7.5, outerW - 2.2);
  const innerD = Math.max(travel + 3.5, outerD - 2.2);

  const plate = makeRectFrame(innerW, innerD, 3.0, travel, skirtDepth, -skirtDepth, 1.2);
  parts.push({
    geometry: plate,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  parts.push({
    geometry: makeBox(3.0, cutDepth + 1.5, travel, 0, -cutDepth, 0),
    isHostCutout: true,
  });
  parts.push({
    geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.5),
    isHostCutout: true,
  });

  if ((cfg.variants.faderCap ?? 'concave') !== 'none') {
    const stem = makeBox(2.2, 5.9, 4.0, 0, 0.6, 0);
    const capBase = makeBox(12.5, 4.7, 16, 0, 5.7, 0);
    const lip1 = makeBox(12.5, 2.2, 3.0, 0, 10.0, -6.5);
    const lip2 = makeBox(12.5, 2.2, 3.0, 0, 10.0, 6.5);
    parts.push({
      geometry: csgUnion([stem, capBase, lip1, lip2]),
      colorSlot: cfg.capColorSlot ?? 3,
      role: 'cap',
    });
  }

  return parts;
}


/**
 * Gamepad D-Pad (4× 6×6 mm Tactile Push Buttons — Top-Down 3-Step Assembly!):
 *  1. Host Well (core): Open circular top recess with 4× 6.2×6.2 mm tactile switch cradles
 *     molded into the floor (facing up) + center rocker pivot post + bottom pin exit slots.
 *  2. D-Pad Rocker Cross (cap / cross): Drops onto the 4 tactile switches from the top.
 *  3. Flush D-Pad Header Bezel (cap / header): Circular faceplate ring with '+' cross cutout
 *     that drops flush into the top recess (Y = -2..0) to lock the D-Pad captive!
 */
/**
 * Shared 6×6 mm tactile switch floor/backplate cutout generator for D-Pad, Shoulder Trigger & Freeform Button:
 * - 'center_cross' (default): 4 open corner/edge pin windows (2.55×2.55 mm at ±2.025 mm), leaving a solid 1.50 mm
 *   center '+' cross under the switch body so all 4 edge-mounted switch legs drop straight through unobstructed.
 * - 'corner_pads': cross-shaped pin/wire exit slot (5.8×3.8 + 3.8×5.8 mm), supporting all 4 outer corners.
 */
function makeTactileFloorCuts(x, y, z, floorThick = 1.4, seatMode = 'center_cross') {
  const cutH = floorThick + 1.0;
  const cutY = y - 0.5;
  if (seatMode === 'center_cross') {
    const cuts = [];
    for (const sx of [-2.025, 2.025]) {
      for (const sz of [-2.025, 2.025]) {
        cuts.push(makeBox(2.55, cutH, 2.55, x + sx, cutY, z + sz));
      }
    }
    return cuts;
  }
  return [
    makeBox(5.8, cutH, 3.8, x, cutY, z),
    makeBox(3.8, cutH, 5.8, x, cutY, z),
  ];
}

export function buildGamepadDpad(cfg, tokens = {}) {
  const parts = [];
  const span = Math.max(18, Math.min(36, cfg.params.dpadSize ?? 26));
  const armW = Math.max(6, Math.min(span * 0.45, cfg.params.armWidth ?? 8.4));
  const capH = Math.max(2.5, cfg.params.capHeight ?? 4.2);
  const style = cfg.variants?.dpadStyle ?? 'cross';
  const headerFit = cfg.variants?.headerFit ?? 'press_fit';
  const play = 0.45; // Smooth rocker clearance around cross opening

  const flangeR = span / 2 + 0.8;
  const swOffset = Math.max(5.8, span / 2 - 4.2);
  const isFourButtons = style === 'buttons_4';
  const btnR = Math.max(2.8, Math.min(armW * 0.48, swOffset * 0.56));
  const btnFlangeR = btnR + 1.1;
  const wellR = isFourButtons
    ? Math.max(flangeR + 0.45, swOffset + btnFlangeR + 0.35)
    : flangeR + 0.45;
  const headerR = wellR + (headerFit === 'screws' ? 2.6 : 1.5); // Sleek compact flush D-Pad Header Bezel
  const radialClear = headerFit === 'press_fit' ? 0.06 : headerFit === 'screws' ? 0.25 : 0.30;
  const recessR = headerR + radialClear;
  const outerR = recessR + 1.6;

  const headerThick = 2.0;      // Y = -2.0 .. 0.0 (flush cover!)
  const flangeH = 1.2;          // D-Pad / button ground plate thickness
  const coverGap = 2.2;         // Generous clearance between top of flange (-4.2) and underside of cover (-2.0)
  const flangeBaseY = -(headerThick + coverGap + flangeH); // -5.4 mm
  const switchH = Math.max(4.3, parseFloat(cfg.variants?.switchHeight ?? '5.0') || 5.0);
  const switchBodyH = 3.5;      // Standard 6×6 tactile plastic housing height
  const pocketFloorY = flangeBaseY - switchH - 0.4;   // +2.0 mm deeper overall (e.g. -10.8 mm for 5.0 mm switch)
  const wellFloorY = pocketFloorY + switchBodyH;      // e.g. -7.3 mm (switch body flush in cradle, plunger rises to -5.4)
  const cradleBotY = pocketFloorY - 1.4;              // 1.4 mm solid cradle floor under switches (with pin slots)
  const switchCenters = [
    [swOffset, 0],
    [-swOffset, 0],
    [0, swOffset],
    [0, -swOffset],
  ];
  const diagAngles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];

  // 1. Host Top-Down Recessed Well + 4× Molded Tactile Switch Cradles (role: 'core')
  const wellOuterBody = makeCylinder(recessR + 1.4, recessR + 1.4, Math.abs(cradleBotY), 44, 0, cradleBotY, 0);
  const wellCuts = [
    // Upper step for flush D-Pad Header Bezel (Y = -headerThick .. +1.0)
    makeCylinder(recessR, recessR, headerThick + 1.5, 44, 0, -headerThick, 0),
    // Lower rocking chamber for D-Pad flange (Y = wellFloorY .. -headerThick + 0.2)
    makeCylinder(wellR, wellR, headerThick - wellFloorY + 0.5, 40, 0, wellFloorY, 0),
  ];

  // Optional M2 pilot holes in the Host well rim (Press-Fit & Glue use a clean smooth circular wall!)
  if (headerFit === 'screws') {
    const screwR = (wellR + headerR) / 2;
    for (const a of diagAngles) {
      wellCuts.push(
        makeCylinder(0.85, 0.85, 5.5, 16, Math.cos(a) * screwR, -headerThick - 5.0, Math.sin(a) * screwR)
      );
    }
  }

  // Carve the 4× 6.55×6.55 mm tactile switch sockets straight down into the well floor + bottom pin exit slots
  const switchSeat = cfg.variants?.switchSeat ?? 'center_cross';
  for (const [sx, sz] of switchCenters) {
    // Top-entry 6.55×6.55 mm tactile switch pocket (Y = pocketFloorY .. wellFloorY + 0.5)
    wellCuts.push(makeBox(6.55, wellFloorY - pocketFloorY + 0.5, 6.55, sx, pocketFloorY, sz));
    // Bottom pin/wire exit cutouts through the 1.4 mm floor (Outer Corners or Center Cross)
    wellCuts.push(...makeTactileFloorCuts(sx, cradleBotY, sz, 1.4, switchSeat));
  }

  let cradleSolid = csgSubtract(wellOuterBody, wellCuts);
  // Central rocker pivot post (for Cross / 8-Way Disc D-Pad; omitted for 4 individual buttons)
  if (!isFourButtons) {
    const pivotPostH = Math.max(0.5, (flangeBaseY - 0.1) - wellFloorY);
    const centerPivotPost = makeCylinder(1.1, 1.8, pivotPostH, 20, 0, wellFloorY - 0.2, 0);
    cradleSolid = csgUnion([cradleSolid, centerPivotPost]);
  }

  parts.push({
    geometry: cradleSolid,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 2. Host Cutout: clear the top recess & well cleanly through the Host plate + M2 pilot holes + etched outer dish groove
  const cutDepth = Math.max(tokens.hostThickness ?? 6, Math.abs(wellFloorY)) + 3.0;
  parts.push({
    geometry: makeCylinder(recessR, recessR, headerThick + 1.5, 44, 0, -headerThick, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  parts.push({
    geometry: makeCylinder(wellR, wellR, cutDepth, 40, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  if (headerFit === 'screws') {
    const screwR = (wellR + headerR) / 2;
    const pilotHoles = diagAngles.map((a) =>
      makeCylinder(0.85, 0.85, 6.0, 16, Math.cos(a) * screwR, -headerThick - 5.2, Math.sin(a) * screwR)
    );
    parts.push({
      geometry: mergeNormalized(pilotHoles),
      isHostCutout: true,
      role: 'cutout',
    });
  }
  parts.push({
    geometry: makeCircleGroove(outerR, 1.05, 0.6, 48),
    isHostCutout: true,
    role: 'cutout',
  });

  // 3. Separate Printable Part A: Clean Circular Flush D-Pad Header Bezel (zero external appendices!)
  let headerBody = makeCylinder(
    headerR,
    headerFit === 'press_fit' ? headerR - 0.08 : headerR,
    headerThick,
    44,
    0,
    -headerThick,
    0
  );
  // Press-Fit: 8 tiny internal micro crush-ribs (0.18 mm radial, recessed 0.35 mm from bottom for easy lead-in)
  // that compress locally against the circular recess wall so the cover locks firmly and never falls out!
  if (headerFit === 'press_fit') {
    const ribs = [headerBody];
    const ribH = headerThick - 0.45;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const rib = makeCylinder(0.24, 0.16, ribH, 8, Math.cos(a) * (headerR - 0.04), -headerThick + 0.35, Math.sin(a) * (headerR - 0.04));
      ribs.push(rib);
    }
    headerBody = csgUnion(ribs);
  }
  const headerCuts = isFourButtons
    ? switchCenters.map(([sx, sz]) =>
        makeCylinder(btnR + play, btnR + play, headerThick + 1.2, 28, sx, -headerThick - 0.6, sz)
      )
    : [
        makeBox(span + play * 2, headerThick + 1.2, armW + play * 2, 0, -headerThick - 0.6, 0),
        makeBox(armW + play * 2, headerThick + 1.2, span + play * 2, 0, -headerThick - 0.6, 0),
      ];
  if (headerFit === 'screws') {
    const screwR = (wellR + headerR) / 2;
    for (const a of diagAngles) {
      headerCuts.push(
        makeCylinder(1.15, 1.15, headerThick + 1.2, 16, Math.cos(a) * screwR, -headerThick - 0.6, Math.sin(a) * screwR)
      );
    }
  }
  const headerBezel = csgSubtract(headerBody, headerCuts);
  parts.push({
    geometry: headerBezel,
    colorSlot: Number(cfg.variants?.coverColorSlot ?? 2),
    role: 'cap',
    capGroup: 'header',
  });

  // 4. Separate Printable Part B: Either 4 Individual Captive Buttons (ABXY) OR Captive D-Pad Rocker Cross
  if (isFourButtons) {
    const armMarkings = cfg.variants?.armMarkings ?? 'none';
    const defaultArmIcons = {
      up: { kind: 'material', value: 'keyboard_arrow_up', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      right: { kind: 'material', value: 'keyboard_arrow_right', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      down: { kind: 'material', value: 'keyboard_arrow_down', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      left: { kind: 'material', value: 'keyboard_arrow_left', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
    };
    const armIcons = cfg.variants?.armIcons || defaultArmIcons;
    const btnDirs = [
      { dir: 'up', x: 0, z: -swOffset, ang: -Math.PI / 2 },
      { dir: 'right', x: swOffset, z: 0, ang: 0 },
      { dir: 'down', x: 0, z: swOffset, ang: Math.PI / 2 },
      { dir: 'left', x: -swOffset, z: 0, ang: Math.PI },
    ];
    const btnTotalH = capH - flangeBaseY;
    const btnIconSize = Math.max(2.6, btnR * 1.15);

    for (const b of btnDirs) {
      const cg = `btn_${b.dir}`;
      let btnGeo = csgUnion([
        makeCylinder(btnFlangeR, btnFlangeR, flangeH, 28, b.x, flangeBaseY, b.z),
        makeCylinder(btnR * 0.96, btnR, btnTotalH, 28, b.x, flangeBaseY, b.z),
      ]);
      const bCuts = [];
      let bExtra = null;

      if (armMarkings === 'arrows') {
        const triLen = btnR * 0.95;
        const triHalfW = btnR * 0.45;
        const tri = new THREE.Shape();
        tri.moveTo(triLen * 0.55, 0);
        tri.lineTo(-triLen * 0.45, -triHalfW);
        tri.lineTo(-triLen * 0.45, triHalfW);
        tri.closePath();
        const g = extrudeVertical(tri, 1.4, capH - 0.7, false);
        g.rotateY(-b.ang);
        g.translate(b.x, 0, b.z);
        bCuts.push(g);
      } else if (armMarkings === 'ridges') {
        const barLen = btnR * 1.05;
        for (const off of [-1.2, 0, 1.2]) {
          const bar = makeBox(0.65, 1.3, barLen, off, capH - 0.65, 0);
          bar.rotateY(-b.ang);
          bar.translate(b.x, 0, b.z);
          bCuts.push(bar);
        }
      } else if (armMarkings === 'dots') {
        bCuts.push(makeCylinder(btnR * 0.3, btnR * 0.3, 1.3, 18, b.x, capH - 0.65, b.z));
      } else if (armMarkings === 'icons') {
        const spec = armIcons[b.dir] || defaultArmIcons[b.dir];
        const aKind = spec?.kind ?? 'none';
        const aVal = spec?.value ?? '';
        if (
          (aKind === 'material' || aKind === 'emoji' || aKind === 'text') &&
          String(aVal).trim().length > 0
        ) {
          const aStyle = spec.style ?? 'etch';
          const aSlot = Number(spec.colorSlot ?? 1);
          const aFont = spec.font || 'Roboto Flex';
          if (aStyle === 'etch') {
            const gCuts = buildGlyphExtrusionGeometries(aKind, aVal, btnIconSize, 1.9, capH - 0.75, aFont);
            gCuts.forEach((g) => g.translate(b.x, 0, b.z));
            bCuts.push(...gCuts);
            const inlays = buildGlyphExtrusionGeometries(aKind, aVal, btnIconSize, 0.22, capH - 0.72, aFont);
            if (inlays.length > 0) {
              inlays.forEach((g) => g.translate(b.x, 0, b.z));
              bExtra = {
                geometry: mergeNormalized(inlays),
                colorSlot: aSlot,
                previewOnly: true,
                role: 'cap',
                capGroup: cg,
              };
            }
          } else {
            const gRaise = buildGlyphExtrusionGeometries(aKind, aVal, btnIconSize, 1.05, capH - 0.25, aFont);
            if (gRaise.length > 0) {
              gRaise.forEach((g) => g.translate(b.x, 0, b.z));
              bExtra = {
                geometry: mergeNormalized(gRaise),
                colorSlot: aSlot,
                role: 'cap',
                capGroup: cg,
              };
            }
          }
        }
      }

      if (bCuts.length > 0) {
        btnGeo = csgSubtract(btnGeo, bCuts);
      }
      parts.push({
        geometry: btnGeo,
        colorSlot: cfg.capColorSlot ?? 3,
        role: 'cap',
        capGroup: cg,
      });
      if (bExtra) parts.push(bExtra);
    }
  } else if (style !== 'none') {
    const capGeos = [];
    capGeos.push(makeCylinder(flangeR, flangeR, flangeH, 36, 0, flangeBaseY, 0));

    if (style === 'disc') {
      capGeos.push(makeCylinder(span / 2 - 0.6, span / 2 - 0.2, capH * 0.62, 36, 0, 0, 0));
    }

    const armTotalH = capH - flangeBaseY;
    capGeos.push(makeBox(span - 0.3, armTotalH, armW - 0.3, 0, flangeBaseY, 0));
    capGeos.push(makeBox(armW - 0.3, armTotalH, span - 0.3, 0, flangeBaseY, 0));

    let dpadCap = csgUnion(capGeos);
    const capCuts = [];
    const centerStyle = cfg.variants?.centerStyle ?? 'dimple';
    const armMarkings = cfg.variants?.armMarkings ?? 'none';

    // Center Style: Dimple, Ring, or Flat
    if (centerStyle === 'dimple') {
      const dimple = new THREE.SphereGeometry(armW * 0.38, 18, 12);
      dimple.scale(1, 0.38, 1);
      dimple.translate(0, capH + 0.55, 0);
      capCuts.push(dimple);
    } else if (centerStyle === 'ring') {
      const rOut = Math.min(armW * 0.36, 3.6);
      const rIn = Math.max(0.8, rOut - 0.85);
      capCuts.push(makeRing(rOut, rIn, 1.2, capH - 0.65, 28));
    }

    // Arm / Side Markings on all 4 arms (+X, -X, +Z, -Z)
    const armMid = (armW / 2 + (span - 0.3) / 2) / 2;
    const armAngles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    if (armMarkings === 'arrows') {
      const triLen = Math.min(3.6, (span / 2 - armW / 2) * 0.52);
      const triHalfW = Math.min(2.2, armW * 0.26);
      for (const a of armAngles) {
        const tri = new THREE.Shape();
        tri.moveTo(triLen * 0.6, 0);
        tri.lineTo(-triLen * 0.45, -triHalfW);
        tri.lineTo(-triLen * 0.45, triHalfW);
        tri.closePath();
        const g = extrudeVertical(tri, 1.4, capH - 0.7, false);
        g.translate(armMid, 0, 0);
        g.rotateY(a);
        capCuts.push(g);
      }
    } else if (armMarkings === 'ridges') {
      const barLen = Math.max(2.4, armW * 0.56);
      const armSpan = Math.max(2.0, span / 2 - armW / 2 - 1.2);
      const spacing = Math.min(1.8, armSpan / 3);
      for (const a of armAngles) {
        for (const offset of [-spacing, 0, spacing]) {
          const bar = makeBox(0.75, 1.3, barLen, armMid + offset, capH - 0.65, 0);
          bar.rotateY(a);
          capCuts.push(bar);
        }
      }
    } else if (armMarkings === 'dots') {
      const dotR = Math.min(1.45, armW * 0.17);
      for (const a of armAngles) {
        const dot = makeCylinder(dotR, dotR, 1.3, 18, Math.cos(a) * armMid, capH - 0.65, Math.sin(a) * armMid);
        capCuts.push(dot);
      }
    }

    const extraArmIconParts = [];
    if (armMarkings === 'icons') {
      const defaultArmIcons = {
        up: { kind: 'material', value: 'keyboard_arrow_up', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
        right: { kind: 'material', value: 'keyboard_arrow_right', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
        down: { kind: 'material', value: 'keyboard_arrow_down', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
        left: { kind: 'material', value: 'keyboard_arrow_left', style: 'etch', colorSlot: 1, font: 'Roboto Flex' },
      };
      const armIcons = cfg.variants?.armIcons || defaultArmIcons;
      const armCoords = {
        up: [0, -armMid],
        right: [armMid, 0],
        down: [0, armMid],
        left: [-armMid, 0],
      };
      const armIconSize = Math.max(2.6, Math.min(armW * 0.64, (span / 2 - armW / 2) * 0.78));
      for (const dir of ['up', 'right', 'down', 'left']) {
        const spec = armIcons[dir] || defaultArmIcons[dir];
        if (!spec) continue;
        const aKind = spec.kind ?? 'none';
        const aVal = spec.value ?? '';
        if (
          (aKind !== 'material' && aKind !== 'emoji' && aKind !== 'text') ||
          String(aVal).trim().length === 0
        ) {
          continue;
        }
        const aStyle = spec.style ?? 'etch';
        const aSlot = Number(spec.colorSlot ?? 1);
        const aFont = spec.font || 'Roboto Flex';
        const [ax, az] = armCoords[dir];

        if (aStyle === 'etch') {
          const gCuts = buildGlyphExtrusionGeometries(aKind, aVal, armIconSize, 1.9, capH - 0.75, aFont);
          gCuts.forEach((g) => g.translate(ax, 0, az));
          capCuts.push(...gCuts);

          const inlays = buildGlyphExtrusionGeometries(aKind, aVal, armIconSize, 0.22, capH - 0.72, aFont);
          if (inlays.length > 0) {
            inlays.forEach((g) => g.translate(ax, 0, az));
            extraArmIconParts.push({
              geometry: mergeNormalized(inlays),
              colorSlot: aSlot,
              previewOnly: true,
              role: 'cap',
              capGroup: 'cross',
            });
          }
        } else {
          const gRaise = buildGlyphExtrusionGeometries(aKind, aVal, armIconSize, 1.05, capH - 0.25, aFont);
          if (gRaise.length > 0) {
            gRaise.forEach((g) => g.translate(ax, 0, az));
            extraArmIconParts.push({
              geometry: mergeNormalized(gRaise),
              colorSlot: aSlot,
              role: 'cap',
              capGroup: 'cross',
            });
          }
        }
      }
    }

    // Optional Center Icon / Emoji / Text (Etch or Extrude)
    const iconKind = cfg.variants?.capIconKind ?? 'none';
    const iconVal =
      cfg.variants?.capIconValue ??
      (iconKind === 'text' ? 'Text' : iconKind === 'emoji' ? '⚡' : 'sports_esports');
    const iconStyle = cfg.variants?.capIconStyle ?? 'etch';
    const iconColorSlot = Number(cfg.variants?.capIconColorSlot ?? 1);
    const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
    let extraIconPart = null;

    if (
      (iconKind === 'material' || iconKind === 'emoji' || iconKind === 'text') &&
      String(iconVal).trim().length > 0
    ) {
      const iconSize = Math.min(armW * 0.74, 7.6);
      const etchDepth = centerStyle === 'dimple' ? 1.05 : 0.8;
      if (iconStyle === 'etch') {
        const glyphCuts = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          etchDepth + 1.2,
          capH - etchDepth,
          iconFont
        );
        capCuts.push(...glyphCuts);
        const inlayGeos = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          0.25,
          capH - etchDepth + 0.03,
          iconFont
        );
        if (inlayGeos.length > 0) {
          extraIconPart = {
            geometry: mergeNormalized(inlayGeos),
            colorSlot: iconColorSlot,
            previewOnly: true,
            role: 'cap',
            capGroup: 'cross',
          };
        }
      } else {
        const extrudeBaseY = centerStyle === 'dimple' ? capH - 0.55 : capH - 0.25;
        const glyphGeos = buildGlyphExtrusionGeometries(
          iconKind,
          iconVal,
          iconSize,
          1.15,
          extrudeBaseY,
          iconFont
        );
        if (glyphGeos.length > 0) {
          extraIconPart = {
            geometry: mergeNormalized(glyphGeos),
            colorSlot: iconColorSlot,
            role: 'cap',
            capGroup: 'cross',
          };
        }
      }
    }

    if (capCuts.length > 0) {
      dpadCap = csgSubtract(dpadCap, capCuts);
    }

    parts.push({
      geometry: dpadCap,
      colorSlot: cfg.capColorSlot ?? 3,
      role: 'cap',
      capGroup: 'cross',
    });
    if (extraIconPart) {
      parts.push(extraIconPart);
    }
    for (const p of extraArmIconParts) {
      parts.push(p);
    }
  }

  return parts;
}


/**
 * Rotary Potentiometer (Poti — WH148 16mm, Alpha 9mm RV09, Alpha 24mm):
 * - Flush Y <= 0 mounting plate with exact 2.5 mm threaded bushing grip + underside body relief
 *   + optional anti-rotation tab pocket + bold etched circular dial groove.
 * - Printable Synth Skirted Pointer, Davies Fluted, or Smooth Minimal knobs with real
 *   6 mm T18 knurled/round or D-shaft underside bores!
 */
export function buildRotaryPoti(cfg, tokens = {}) {
  const parts = [];
  const model = cfg.variants?.potiModel ?? 'wh148_16';
  const knobStyle = cfg.variants?.knobStyle ?? 'skirted';
  const shaftType = cfg.variants?.shaftType ?? 'round_6mm';
  const hasTab = cfg.variants?.antiRotationTab ?? true;
  const skirtDepth = Math.max(2.5, cfg.skirtDepth ?? 3.0);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  const specs = {
    wh148_16: { boreR: 3.65, bodyR: 8.8, tabOffset: 7.8, tabR: 1.45, outerR: Math.max(8.8, ((tokens.unitMm || 19.05) - 0.5) / 2) },
    rv09_9:   { boreR: 3.6,  bodyR: 6.2, tabOffset: 0,   tabR: 0,    outerR: Math.max(8.0, ((tokens.unitMm || 19.05) - 0.5) / 2) },
    alpha_24: { boreR: 4.9,  bodyR: 12.6, tabOffset: 10.5, tabR: 1.65, outerR: 13.8 },
  };
  const s = specs[model] ?? specs.wh148_16;
  const innerCollarR = Math.max(s.boreR + 1.5, s.outerR - 1.15);

  // 1. Flush Y <= 0 bushing grip collar (2.5 mm thick so M7 / 3/8" hex nut threads cleanly)
  parts.push({
    geometry: makeRing(innerCollarR, s.boreR, 2.5, -2.5, 32),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 2. Host Cutouts: threaded bushing bore + underside body relief + optional anti-rotation tab + dial groove
  const nutGripBottomY = -2.5;
  parts.push({
    geometry: makeCylinder(s.boreR, s.boreR, 4.5, 28, 0, nutGripBottomY - 0.1, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  const reliefH = Math.max(2.0, nutGripBottomY - -cutDepth);
  parts.push({
    geometry: makeCylinder(s.bodyR, s.bodyR, reliefH, 32, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  if (hasTab && s.tabOffset > 0) {
    // Blind underside anti-rotation tab pocket (1.8 mm deep from -2.5 up to -0.7 — doesn't poke through top face!)
    parts.push({
      geometry: makeCylinder(s.tabR, s.tabR, 2.4, 16, -s.tabOffset, nutGripBottomY - 0.5, 0),
      isHostCutout: true,
      role: 'cutout',
    });
  }
  parts.push({
    geometry: makeCircleGroove(s.outerR, 1.05, 0.6, 40),
    isHostCutout: true,
    role: 'cutout',
  });

  // 3. Printable Poti Knob (role: 'cap') with real 6 mm T18/D-shaft underside bore
  if (knobStyle !== 'none') {
    const r = (cfg.params.knobDiameter ?? 15) / 2;
    const h = cfg.params.knobHeight ?? 14;
    const knobBaseY = 2.2;
    const knobGeos = [];

    if (knobStyle === 'skirted') {
      // Classic Moog/Roland tapered synth knob with wider base skirt + pointer ridge
      const skirtR = r * 1.12;
      knobGeos.push(makeCylinder(skirtR * 0.96, skirtR, 2.6, 32, 0, knobBaseY, 0));
      knobGeos.push(makeCylinder(r * 0.80, r * 0.94, h - 2.2, 32, 0, knobBaseY + 2.2, 0));
      // Raised pointer line down the front face & across top
      knobGeos.push(makeBox(1.4, h - 1.2, 1.6, 0, knobBaseY + 1.4, -(r * 0.86)));
      knobGeos.push(makeBox(1.4, 1.0, r * 0.72, 0, knobBaseY + h - 0.3, -(r * 0.42)));
    } else if (knobStyle === 'fluted') {
      // Classic Davies 1900H 6-flute synth knob + pointer bar
      knobGeos.push(makeCylinder(r * 0.84, r * 0.96, h, 32, 0, knobBaseY, 0));
      const flutes = 6;
      for (let i = 0; i < flutes; i++) {
        const a = (i / flutes) * Math.PI * 2;
        const rib = makeCylinder(r * 0.16, r * 0.20, h - 1.0, 14, Math.cos(a) * r * 0.84, knobBaseY + 0.5, Math.sin(a) * r * 0.84);
        knobGeos.push(rib);
      }
      knobGeos.push(makeBox(1.5, 1.1, r * 0.78, 0, knobBaseY + h - 0.3, -(r * 0.38)));
    } else {
      // Smooth Minimal Studio Dial
      knobGeos.push(makeCylinder(r * 0.92, r, h, 36, 0, knobBaseY, 0));
      knobGeos.push(makeBox(1.3, 0.9, r * 0.65, 0, knobBaseY + h - 0.25, -(r * 0.35)));
    }

    const solidKnob = csgUnion(knobGeos);

    // Underside 6 mm shaft bore (T18 knurled/round or D-shaft)
    const boreDepth = Math.min(11.0, Math.max(4.5, h - 2.8));
    let shaftBoreGeo;
    if (shaftType === 'd_shaft') {
      const shaftR = 3.125;
      const flatY = 1.625;
      const cutAng = Math.asin(flatY / shaftR);
      const dShape = new THREE.Shape();
      dShape.absarc(0, 0, shaftR, Math.PI - cutAng, Math.PI * 2 + cutAng, false);
      dShape.closePath();
      shaftBoreGeo = extrudeVertical(dShape, boreDepth + 0.5, knobBaseY - 0.5, false);
    } else {
      // 6.0 mm knurled T18 / round shaft (+0.16 mm FDM press-fit clearance -> Ø6.16 mm)
      shaftBoreGeo = makeCylinder(3.08, 3.08, boreDepth + 0.5, 32, 0, knobBaseY - 0.5, 0);
    }

    parts.push({
      geometry: csgSubtract(solidKnob, [shaftBoreGeo]),
      colorSlot: cfg.capColorSlot ?? 3,
      role: 'cap',
    });
  }

  return parts;
}


/**
 * Simple Switch Mount (Toggle 6 mm MTS-102, Mini Slide SS12D00, Rocker KCD1):
 * Flush Y <= 0 by default with bold etched graphic grooves & underside body reliefs.
 */
export function buildSwitchMount(cfg, tokens = {}) {
  const parts = [];
  const type = cfg.variants?.switchType ?? 'toggle_6mm';
  const showActuator = cfg.variants?.showActuator ?? true;
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0);
  const isFlush = bezelH <= 0.01;
  const skirtDepth = Math.max(2.5, cfg.skirtDepth ?? 3.0);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  if (type === 'toggle_6mm') {
    // Classic MTS-102 mini toggle switch: Ø6.2 mm M6 bushing + 13.5×8.5 mm underside body relief
    const boreR = 3.1;
    const outerR = Math.max(7.2, ((tokens.unitMm || 19.05) - 2.5) / 2);
    const collarR = isFlush ? Math.max(boreR + 1.4, outerR - 1.15) : outerR;
    parts.push({
      geometry: makeRing(collarR, boreR, 2.5 + bezelH, -2.5, 28),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeCylinder(boreR, boreR, 4.5 + bezelH, 28, 0, -2.6, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    parts.push({
      geometry: makeBox(13.5, Math.max(2.0, cutDepth - 2.5), 8.5, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    if (isFlush) {
      parts.push({ geometry: makeCircleGroove(outerR, 1.05, 0.6, 36), isHostCutout: true });
    }
    if (showActuator) {
      // Tilted toggle bat preview (excluded from STL export)
      const bat = makeCylinder(1.2, 1.6, 10.5, 16, 0, bezelH, 0);
      bat.rotateZ(0.32);
      parts.push({
        geometry: bat,
        colorSlot: cfg.capColorSlot ?? 3,
        previewOnly: true,
        role: 'cap',
      });
    }
    return parts;
  }

  if (type === 'slide_mini') {
    // Classic SS12D00 3-pin mini slide switch: 6.2×2.4 mm actuator slot + 9.2×4.8 mm underside body pocket
    const outerW = 14.5;
    const outerD = 10.5;
    const frameW = isFlush ? outerW - 2.2 : outerW;
    const frameD = isFlush ? outerD - 2.2 : outerD;
    const slotW = 6.2;
    const slotD = 2.4;
    parts.push({
      geometry: makeRectFrame(frameW, frameD, slotW, slotD, 1.8 + bezelH, -1.8, 1.0),
      colorSlot: cfg.colorSlot,
      role: 'core',
    });
    parts.push({
      geometry: makeBox(slotW, 3.6 + bezelH, slotD, 0, -1.9, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    parts.push({
      geometry: makeBox(9.2, Math.max(2.0, cutDepth - 1.8), 4.8, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    });
    if (isFlush) {
      parts.push({ geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.2), isHostCutout: true });
    }
    if (showActuator) {
      parts.push({
        geometry: makeBox(2.2, 4.2, 2.0, -1.4, bezelH - 0.5, 0),
        colorSlot: cfg.capColorSlot ?? 3,
        previewOnly: true,
        role: 'cap',
      });
    }
    return parts;
  }

  if (type === 'slide_panel_15' || type === 'slide_panel_19') {
    // 2-Hole Metal-Plate Panel-Mount Slide Switch (smooth-sided body -> tight +0.15 mm FDM fit):
    //   - SS-12F15: 10.6×5.9 mm switch body -> 10.75×6.05 mm through-cutout, 15.0 mm M2 hole pitch
    //   - 23 mm (G128 / SS-22F25): 14.0×7.0 mm switch body -> 14.15×7.15 mm, 19.0 mm M2 hole pitch
    const is19 = type === 'slide_panel_19';
    const holePitch = is19 ? 19.0 : 14.75; // Caliper-verified: 17.5 mm outer / 12.0 mm inner -> exact 14.75 mm pitch
    const screwR = 1.1; // M2 screw hole (Ø2.2 mm — centered in Ø2.75 mm metal ears, 0.9 mm solid bridge)
    const bodyW = is19 ? 14.15 : 10.75; // 10.6 + 0.15 mm snug fit (smooth sides, pins only on bottom)
    const bodyD = is19 ? 7.15 : 6.05;   // 5.9 + 0.15 mm snug fit
    const outerW = is19 ? 25.6 : 21.6;
    const outerD = is19 ? 10.8 : 9.6;
    const frameW = isFlush ? outerW - 2.2 : outerW;
    const frameD = isFlush ? outerD - 2.2 : outerD;
    const lipT = Math.max(2.0, skirtDepth);

    let frame = makeRectFrame(frameW, frameD, bodyW, bodyD, lipT + bezelH, -lipT, 1.2);
    const screwCutters = [-holePitch / 2, holePitch / 2].map((sx) =>
      makeCylinder(screwR, screwR, lipT + bezelH + 2.0, 20, sx, -lipT - 1.0, 0)
    );
    frame = csgSubtract(frame, screwCutters);

    parts.push({
      geometry: frame,
      colorSlot: cfg.colorSlot,
      role: 'core',
    });

    // Switch body through-cutout (11.15×6.55 mm for 10.6×6.0 mm SS-12F15 body — press-fits cleanly!)
    parts.push({
      geometry: makeBox(bodyW, cutDepth + bezelH + 2.0, bodyD, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    });

    // 2× M2 screw holes (Schraubenlöcher) at exact 15.0 mm / 19.0 mm pitch through full wall thickness
    for (const sx of [-holePitch / 2, holePitch / 2]) {
      parts.push({
        geometry: makeCylinder(screwR, screwR, cutDepth + bezelH + 2.0, 20, sx, -cutDepth, 0),
        isHostCutout: true,
        role: 'cutout',
      });
    }

    if (isFlush) {
      parts.push({ geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.4), isHostCutout: true });
    }

    if (showActuator) {
      parts.push({
        geometry: makeBox(is19 ? 3.8 : 3.0, 5.2, is19 ? 3.4 : 2.8, -(is19 ? 2.0 : 1.6), bezelH - 0.5, 0),
        colorSlot: cfg.capColorSlot ?? 3,
        previewOnly: true,
        role: 'cap',
      });
    }
    return parts;
  }

  // KCD1 Snap-In Mini Rocker Switch: exact 19.2 × 13.0 mm snap-in opening + 21.0 × 14.6 mm clip relief
  const holeW = 19.2;
  const holeD = 13.0;
  const outerW = 24.4;
  const outerD = 18.2;
  const frameW = isFlush ? outerW - 2.2 : outerW;
  const frameD = isFlush ? outerD - 2.2 : outerD;
  const lipT = 2.0;
  parts.push({
    geometry: makeRectFrame(frameW, frameD, holeW, holeD, lipT + bezelH, -lipT, 1.4),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });
  parts.push({
    geometry: makeBox(holeW, lipT + bezelH + 1.5, holeD, 0, -lipT - 0.1, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  parts.push({
    geometry: makeBox(21.0, Math.max(2.0, cutDepth - lipT), 14.6, 0, -cutDepth, 0),
    isHostCutout: true,
    role: 'cutout',
  });
  if (isFlush) {
    parts.push({ geometry: makeRectGroove(outerW, outerD, 1.05, 0.6, 1.6), isHostCutout: true });
  }
  if (showActuator) {
    const rocker = makeBox(15.5, 4.5, 9.8, 0, bezelH - 1.2, 0);
    rocker.rotateZ(0.20);
    parts.push({
      geometry: rocker,
      colorSlot: cfg.capColorSlot ?? 3,
      previewOnly: true,
      role: 'cap',
    });
  }
  return parts;
}


/**
 * Tactile Shoulder / Trigger Button (L / R / L1 / R1) — Real-World Support-Free 3D-Printable Assembly:
 * - Through-wall slot cutout (+0.35 mm FDM sliding clearance)
 * - Open-top 6×6 mm tactile switch cradle with 45° support-free underside gusset (drop switch in from top!)
 * - 100% flat-printable captive trigger paddle (Flat or Curved arc profile) with full-height inner retention
 *   wings and integrated rear contact pad so the entire cap prints flat on the bed with ZERO supports!
 */
export function buildShoulderTrigger(cfg, tokens = {}) {
  const parts = [];
  const count = Number(cfg.variants?.triggerCount ?? 1) === 2 ? 2 : 1;
  const isCurved = (cfg.variants?.triggerStyle ?? 'curved') === 'curved';
  const swH = Number(cfg.variants?.switchHeight ?? 5.0);
  const previewOnlyCap = Boolean(cfg.variants?.previewOnlyCap);

  const trigW = Math.max(12, cfg.params.triggerWidth ?? 24.0);
  const trigH = Math.max(4.0, cfg.params.triggerHeight ?? 6.0);
  const stackGap = Math.max(0.8, cfg.params.triggerSpacing ?? 1.6);
  const protrusion = Math.max(1.0, cfg.params.protrusion ?? 2.4);
  const curveR = Math.max(trigW * 0.65, cfg.params.curveRadius ?? 31.0);
  const wallT = Math.max(1.8, tokens.hostThickness ? Math.min(4.0, tokens.hostThickness) : 2.4);
  const clr = 0.4; // Smooth FDM sliding clearance per side (matching Freeform & D-Pad feel)

  const pitchZ = trigH + stackGap;
  const zOffsets = count === 2 ? [-pitchZ / 2, pitchZ / 2] : [0];
  const totalTrigSpan = count === 2 ? trigH * 2 + stackGap : trigH;

  const slotW = trigW + clr * 2;
  const slotH = totalTrigSpan + clr * 2;
  const sagitta = isCurved
    ? curveR - Math.sqrt(Math.max(1, curveR * curveR - Math.pow(Math.min(curveR * 0.88, slotW / 2), 2)))
    : 0;
  const cutDepth = Math.max(wallT + sagitta + 2.5, (cfg.skirtDepth ?? 3.0) + sagitta + 2.0);

  // 1. Open-top U-notch cutout through the wall (extends upward in -Z to the rim so both switch & trigger(s) drop straight in from above!)
  const notchExtraTop = 14.0;
  const notchH = slotH + notchExtraTop;
  const slotCut = extrudeVertical(
    roundedRectShape(slotW, notchH, Math.min(1.4, trigH * 0.25)),
    cutDepth + 2.5,
    -cutDepth,
    false
  );
  // Shift toward -Z (upward) so the bottom of the U-notch sits at exact +slotH/2 and the top opens cleanly through the wall rim
  slotCut.translate(0, 0, -notchExtraTop / 2);
  parts.push({ geometry: slotCut, isHostCutout: true, role: 'cutout' });

  // 2. Molded 6×6 mm Tactile Switch Holder (1 or 2 stacked) — exact D-Pad / Freeform pocket architecture:
  // 6.55×6.55 mm pocket, 1.4 mm solid walls & backplate, and cross-shaped 5.8×3.8 / 3.8×5.8 mm rear pin exit slot
  // so all 4 corners of the switch sit firmly while the 4 pins exit cleanly in either 0° or 90° orientation!
  const swBodyH = 3.5;
  const swGap = 6.55; // 6.0 mm switch + 0.55 mm comfortable FDM drop-in clearance (matching D-Pad & Freeform)
  const flangeFrontY = -wallT - 0.15;
  const flangeBackY = -wallT - 1.15; // Lean 1.0 mm captive retention flange
  const plungerTipY = flangeBackY - 0.55; // Compact switch contact gap
  const swBaseY = plungerTipY - swH;
  const backWallT = 1.4; // Solid 1.4 mm backplate under switch (matching D-Pad & Freeform)
  const cheekW = 1.4;
  const shelfT = 1.4;
  const cradleBackY = swBaseY - backWallT;
  const cradleW = swGap + cheekW * 2; // 9.35 mm
  const shelfDepthY = Math.max(2.0, -wallT + 0.4 - cradleBackY);
  const lowestZ = zOffsets[zOffsets.length - 1];
  const highestZ = zOffsets[0];
  const cradleTopZ = highestZ - swGap / 2;
  const cradleBotZ = lowestZ + swGap / 2 + shelfT;
  const cradleSpanZ = cradleBotZ - cradleTopZ;
  const cradleCenterZ = (cradleTopZ + cradleBotZ) / 2;
  const floorZ = lowestZ + swGap / 2 + shelfT / 2;

  const cradleGeos = [
    // Solid switch housing block (carved below with 6.55×6.55 pocket(s) & cross pin-exit slots)
    makeBox(cradleW, swBodyH + backWallT, cradleSpanZ, 0, cradleBackY, cradleCenterZ),
    // Bottom support shelf tying the holder solidly forward into the inner case wall
    makeBox(cradleW, shelfDepthY, shelfT, 0, cradleBackY, floorZ),
  ];

  // Support-free underside gusset tying the bottom shelf cleanly into the inner case wall
  const gHalfW = cradleW / 2;
  const gY0 = cradleBackY;
  const gY1 = -wallT + 0.4;
  const gZ0 = floorZ + shelfT / 2 - 0.1;
  const gZ1 = gZ0 + Math.min(3.0, Math.max(1.0, (gY1 - gY0) * 0.45));
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(gY0, gZ0);
  wedgeShape.lineTo(gY1, gZ0);
  wedgeShape.lineTo(gY1, gZ1);
  wedgeShape.closePath();
  const wedgeExtrude = new THREE.ExtrudeGeometry(wedgeShape, { depth: cradleW, bevelEnabled: false });
  const wPos = wedgeExtrude.attributes.position;
  for (let i = 0; i < wPos.count; i++) {
    const vx = wPos.getX(i); // Y
    const vy = wPos.getY(i); // Z
    const vz = wPos.getZ(i) - gHalfW; // X
    wPos.setXYZ(i, vz, vx, vy);
  }
  wedgeExtrude.computeVertexNormals();
  cradleGeos.push(wedgeExtrude);

  const switchSeat = cfg.variants?.switchSeat ?? 'center_cross';
  const cradleCuts = [];
  for (const zOff of zOffsets) {
    const isTop = zOff === highestZ;
    // 6.55×6.55 mm tactile switch pocket (open toward +Y front and open at -Z top for drop-in)
    cradleCuts.push(
      makeBox(swGap, swBodyH + 0.5, swGap + (isTop ? 0.5 : 0), 0, swBaseY, zOff - (isTop ? 0.25 : 0))
    );
    // Rear pin/wire exit cutouts through the 1.4 mm backplate (Outer Corners or Center Cross)
    cradleCuts.push(...makeTactileFloorCuts(0, cradleBackY, zOff, backWallT, switchSeat));
  }

  const cradleGeo = csgSubtract(csgUnion(cradleGeos), cradleCuts);
  parts.push({
    geometry: cradleGeo,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Preview-only 6×6 mm tactile switch visual reference(s) (never exported)
  const swPreviews = [];
  for (const zOff of zOffsets) {
    swPreviews.push(
      makeBox(6.0, swBodyH, 6.0, 0, swBaseY, zOff),
      makeCylinder(1.75, 1.75, Math.max(0.6, swH - swBodyH), 16, 0, swBaseY + swBodyH, zOff)
    );
  }
  parts.push({
    geometry: mergeNormalized(swPreviews),
    colorSlot: 4,
    previewOnly: true,
    role: 'core',
  });

  // 3. 100% Flat-Printable Captive Trigger Paddle(s) (each gets its own capGroup for flat Print Bed layout!)
  const halfAng = isCurved
    ? Math.asin(THREE.MathUtils.clamp(trigW / (2 * curveR), 0.08, 0.82))
    : 0;
  const halfTrigW = trigW / 2;
  const halfFlangeW = slotW / 2 + 1.6; // +1.6 mm captive stop wings on both sides
  const padHalfW = 2.6;
  const padTipY = plungerTipY + 0.15; // 0.15 mm crisp pre-travel to 6×6 switch button

  const capShape = new THREE.Shape();
  if (isCurved) {
    const rOut = curveR + protrusion;
    const segs = 20;
    capShape.moveTo(-halfFlangeW, flangeBackY);
    capShape.lineTo(-halfFlangeW, flangeFrontY);
    capShape.lineTo(-halfTrigW, flangeFrontY);
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI / 2 + halfAng - (i / segs) * (halfAng * 2);
      capShape.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut - curveR);
    }
    capShape.lineTo(halfTrigW, flangeFrontY);
    capShape.lineTo(halfFlangeW, flangeFrontY);
    capShape.lineTo(halfFlangeW, flangeBackY);
    capShape.lineTo(padHalfW, flangeBackY);
    capShape.lineTo(padHalfW, padTipY);
    capShape.lineTo(-padHalfW, padTipY);
    capShape.lineTo(-padHalfW, flangeBackY);
    capShape.closePath();
  } else {
    const ch = Math.min(1.2, protrusion * 0.4);
    capShape.moveTo(-halfFlangeW, flangeBackY);
    capShape.lineTo(-halfFlangeW, flangeFrontY);
    capShape.lineTo(-halfTrigW, flangeFrontY);
    capShape.lineTo(-halfTrigW, protrusion - ch);
    capShape.lineTo(-halfTrigW + ch, protrusion);
    capShape.lineTo(halfTrigW - ch, protrusion);
    capShape.lineTo(halfTrigW, protrusion - ch);
    capShape.lineTo(halfTrigW, flangeFrontY);
    capShape.lineTo(halfFlangeW, flangeFrontY);
    capShape.lineTo(halfFlangeW, flangeBackY);
    capShape.lineTo(padHalfW, flangeBackY);
    capShape.lineTo(padHalfW, padTipY);
    capShape.lineTo(-padHalfW, padTipY);
    capShape.lineTo(-padHalfW, flangeBackY);
    capShape.closePath();
  }

  for (let idx = 0; idx < zOffsets.length; idx++) {
    const zOff = zOffsets[idx];
    const capGeo = new THREE.ExtrudeGeometry(capShape, {
      depth: trigH,
      bevelEnabled: false,
      curveSegments: 16,
    });
    capGeo.translate(0, 0, zOff - trigH / 2);

    parts.push({
      geometry: mergeNormalized([capGeo]),
      colorSlot: cfg.capColorSlot ?? 3,
      previewOnly: previewOnlyCap,
      role: 'cap',
      capGroup: count === 2 ? `trigger_${idx + 1}` : undefined,
    });
  }

  // In Dual (L1+L2) mode, generate a separate flat-printable drop-in Plastic Divider ("Trenner")
  // that slides straight down into the U-notch between L2 and L1 so they never touch or rub!
  // Flush with the outer wall contour (Flat or Curved), with inner retention wings locking behind the wall.
  if (count === 2) {
    const divThick = Math.max(0.6, stackGap - 0.5); // 0.25 mm sliding clearance above L2 and below L1
    const divHalfW = slotW / 2 - 0.2; // Fits smoothly into the U-notch
    const divShape = new THREE.Shape();
    if (isCurved) {
      const divHalfAng = Math.asin(THREE.MathUtils.clamp((divHalfW * 2) / (2 * curveR), 0.08, 0.82));
      const rFlush = curveR; // Exact flush with outer curved wall
      const segs = 20;
      divShape.moveTo(-halfFlangeW, flangeBackY);
      divShape.lineTo(-halfFlangeW, flangeFrontY);
      divShape.lineTo(-divHalfW, flangeFrontY);
      for (let i = 0; i <= segs; i++) {
        const a = Math.PI / 2 + divHalfAng - (i / segs) * (divHalfAng * 2);
        divShape.lineTo(Math.cos(a) * rFlush, Math.sin(a) * rFlush - curveR);
      }
      divShape.lineTo(divHalfW, flangeFrontY);
      divShape.lineTo(halfFlangeW, flangeFrontY);
      divShape.lineTo(halfFlangeW, flangeBackY);
      divShape.closePath();
    } else {
      divShape.moveTo(-halfFlangeW, flangeBackY);
      divShape.lineTo(-halfFlangeW, flangeFrontY);
      divShape.lineTo(-divHalfW, flangeFrontY);
      divShape.lineTo(-divHalfW, 0); // Exact flush with outer flat wall
      divShape.lineTo(divHalfW, 0);
      divShape.lineTo(divHalfW, flangeFrontY);
      divShape.lineTo(halfFlangeW, flangeFrontY);
      divShape.lineTo(halfFlangeW, flangeBackY);
      divShape.closePath();
    }
    const divGeo = new THREE.ExtrudeGeometry(divShape, {
      depth: divThick,
      bevelEnabled: false,
      curveSegments: 16,
    });
    divGeo.translate(0, 0, -divThick / 2);

    parts.push({
      geometry: mergeNormalized([divGeo]),
      colorSlot: cfg.colorSlot,
      previewOnly: previewOnlyCap,
      role: 'cap',
      capGroup: 'trigger_divider',
    });
  }

  return parts;
}

/**
 * 2D Freeform Shape generator in THREE.Shape XY coords (fits inside [-w/2..+w/2] × [-d/2..+d/2]).
 * Supports: circle, box (sharp or rounded), pill, star, heart, triangle, hexagon, octagon, diamond, plus.
 */
function makeFreeformShape(kind, w, d, cornerR = 2.0) {
  const hw = Math.max(2, w / 2);
  const hd = Math.max(2, d / 2);
  const shape = new THREE.Shape();

  if (kind === 'circle') {
    shape.absellipse(0, 0, hw, hd, 0, Math.PI * 2, false, 0);
    return shape;
  }
  if (kind === 'pill') {
    const r = Math.min(hw, hd) - 0.05;
    return roundedRectShape(w, d, Math.max(0.2, r));
  }
  if (kind === 'box') {
    if (cornerR <= 0.15) {
      shape.moveTo(-hw, -hd);
      shape.lineTo(hw, -hd);
      shape.lineTo(hw, hd);
      shape.lineTo(-hw, hd);
      shape.closePath();
      return shape;
    }
    return roundedRectShape(w, d, Math.min(cornerR, hw - 0.1, hd - 0.1));
  }
  if (kind === 'star') {
    const pts = 5;
    for (let i = 0; i < pts * 2; i++) {
      const a = Math.PI / 2 + (i / (pts * 2)) * Math.PI * 2;
      const mult = i % 2 === 0 ? 1.0 : 0.46;
      const px = Math.cos(a) * hw * mult;
      const py = Math.sin(a) * hd * mult;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();
    return shape;
  }
  if (kind === 'heart') {
    const segs = 36;
    const raw = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      raw.push([x, y]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const sx = w / Math.max(1e-4, maxX - minX);
    const sy = d / Math.max(1e-4, maxY - minY);
    for (let i = 0; i < raw.length; i++) {
      const px = (raw[i][0] - cx) * sx;
      const py = (raw[i][1] - cy) * sy;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();
    return shape;
  }
  if (kind === 'triangle') {
    shape.moveTo(0, hd);
    shape.lineTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.closePath();
    return shape;
  }
  if (kind === 'hexagon' || kind === 'octagon') {
    const sides = kind === 'hexagon' ? 6 : 8;
    const offsetA = kind === 'hexagon' ? Math.PI / 6 : Math.PI / 8;
    for (let i = 0; i < sides; i++) {
      const a = offsetA + (i / sides) * Math.PI * 2;
      const px = Math.cos(a) * hw;
      const py = Math.sin(a) * hd;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();
    return shape;
  }
  if (kind === 'diamond') {
    shape.moveTo(0, hd);
    shape.lineTo(-hw, 0);
    shape.lineTo(0, -hd);
    shape.lineTo(hw, 0);
    shape.closePath();
    return shape;
  }
  if (kind === 'plus') {
    const ax = hw * 0.38;
    const ay = hd * 0.38;
    const pts = [
      [-ax, hd], [-ax, ay], [-hw, ay], [-hw, -ay],
      [-ax, -ay], [-ax, -hd], [ax, -hd], [ax, -ay],
      [hw, -ay], [hw, ay], [ax, ay], [ax, hd],
    ];
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) shape.moveTo(pts[i][0], pts[i][1]);
      else shape.lineTo(pts[i][0], pts[i][1]);
    }
    shape.closePath();
    return shape;
  }
  return roundedRectShape(w, d, Math.min(cornerR, hw - 0.1, hd - 0.1));
}

/**
 * Freeform Tactile Button (Top-Down 3-Piece Captive Assembly like Gamepad D-Pad):
 * - 10 shapes (Circle, Box sharp/rounded, Pill, Star, Heart, Triangle, Hexagon, Octagon, Diamond, Plus)
 * - Independent Width & Depth (mm), Cap Height (mm), and Corner Radius (mm)
 * - Molded internal 6×6 mm tactile switch cradle (4.3 / 5.0 / 6.0 mm switch height)
 * - Flush locking Header Bezel (Press-Fit / 2× M2 Screws / Glue) + Captive Button Cap with optional Icon/Emoji/Text!
 */
export function buildFreeformButton(cfg, tokens = {}) {
  const parts = [];
  const kind = cfg.variants?.btnShape ?? 'circle';
  const headerFit = cfg.variants?.headerFit ?? 'press_fit';
  const swH = Math.max(4.3, parseFloat(cfg.variants?.switchHeight ?? '5.0') || 5.0);
  const previewOnlyCap = Boolean(cfg.variants?.previewOnlyCap);

  const btnW = Math.max(7, cfg.params.btnWidth ?? 16.0);
  const btnD = Math.max(7, cfg.params.btnDepth ?? 16.0);
  const capH = Math.max(1.2, cfg.params.capHeight ?? 3.2);
  const cornerR = Math.max(0, cfg.params.cornerRadius ?? 2.0);
  const clr = 0.4; // Smooth FDM sliding clearance per side (matching D-Pad feel)

  const headerThick = 2.0; // Flush locking Header Bezel (Y = -2.0 .. 0.0, matching D-Pad)
  const bezelMargin = headerFit === 'screws' ? 3.2 : 2.6;
  const bezelW = btnW + bezelMargin * 2;
  const bezelD = btnD + bezelMargin * 2;
  const bezelKind = ['star', 'heart', 'triangle', 'plus'].includes(kind) ? 'circle' : kind;
  const bezelCR = kind === 'box' ? (cornerR <= 0.15 ? 0.6 : cornerR + 1.2) : 2.0;

  const radialClear = headerFit === 'press_fit' ? 0.08 : headerFit === 'screws' ? 0.25 : 0.30;
  const recessW = bezelW + radialClear * 2;
  const recessD = bezelD + radialClear * 2;
  const recessCR = bezelCR + radialClear;
  const outerW = recessW + 2.8; // 1.4 mm solid outer cup wall (matching D-Pad)
  const outerD = recessD + 2.8;
  const outerCR = recessCR + 1.4;

  const flangeT = 1.2;
  const flangeW = btnW + 2.2;
  const flangeD = btnD + 2.2;
  const innerCavW = Math.max(9.6, flangeW + 0.8);
  const innerCavD = Math.max(9.6, flangeD + 0.8);
  const innerCavCR = Math.max(0.4, bezelCR - 0.8);

  // Vertical stack modeled after Gamepad D-Pad: solid well floor + carved 6.55×6.55 switch pocket
  const capBaseY = -(headerThick + 0.25 + flangeT); // -3.45 mm
  const switchBodyH = 3.5; // Standard 6×6 tactile plastic housing height
  const pocketFloorY = capBaseY - swH - 0.25; // Slight clearance so switch isn't pre-loaded
  const wellFloorY = pocketFloorY + switchBodyH; // Switch body sits flush in solid well floor
  const cradleBotY = pocketFloorY - 1.4; // 1.4 mm solid cradle floor under switch (matching D-Pad)
  const cutDepth = Math.max(tokens.hostThickness ?? 6, Math.abs(wellFloorY)) + 3.0;

  const screwScale = bezelKind === 'hexagon' ? Math.cos(Math.PI / 6) : bezelKind === 'octagon' ? Math.cos(Math.PI / 8) : 1.0;
  const screwX = ((innerCavW / 2 + bezelW / 2) / 2) * screwScale;

  // 1. Host Top-Down Recessed Well + Molded 6.55×6.55 mm Tactile Switch Pocket (role: 'core', D-Pad architecture)
  let wellOuterBody = extrudeVertical(
    makeFreeformShape(bezelKind, outerW, outerD, outerCR),
    Math.abs(cradleBotY),
    cradleBotY,
    false
  );
  // Guarantee ≥1.5 mm wall around the 6.55×6.55 switch pocket even for compact/narrow/diamond buttons
  const switchReinforceH = Math.max(1.0, Math.abs(cradleBotY) - headerThick);
  wellOuterBody = csgUnion([
    wellOuterBody,
    makeBox(9.6, switchReinforceH, 9.6, 0, cradleBotY, 0),
  ]);

  const wellCuts = [
    // Upper step for flush Header Bezel (Y = -headerThick .. +1.5)
    extrudeVertical(
      makeFreeformShape(bezelKind, recessW, recessD, recessCR),
      headerThick + 1.5,
      -headerThick,
      false
    ),
    // Lower chamber for captive button flange (Y = wellFloorY .. -headerThick + 0.5)
    extrudeVertical(
      makeFreeformShape(bezelKind, innerCavW, innerCavD, innerCavCR),
      (-headerThick + 0.5) - wellFloorY,
      wellFloorY,
      false
    ),
    // Top-entry 6.55×6.55 mm tactile switch pocket carved into solid well floor (matching D-Pad clearance)
    makeBox(6.55, (-headerThick + 0.2) - pocketFloorY, 6.55, 0, pocketFloorY, 0),
    // Bottom pin/wire exit cutouts through 1.4 mm floor (Outer Corners or Center Cross)
    ...makeTactileFloorCuts(0, cradleBotY, 0, 1.4, cfg.variants?.switchSeat ?? 'center_cross'),
  ];

  // Optional 2× M2 pilot holes in the Host well rim (matching D-Pad 0.85 mm pilot radius)
  if (headerFit === 'screws') {
    for (const sx of [-screwX, screwX]) {
      wellCuts.push(makeCylinder(0.85, 0.85, 5.5, 16, sx, -headerThick - 5.0, 0));
    }
  }

  parts.push({
    geometry: csgSubtract(wellOuterBody, wellCuts),
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 2. Host Faceplate Cutouts (flush bezel pocket + through-chamber + optional M2 pilot holes)
  const pocketCut = extrudeVertical(
    makeFreeformShape(bezelKind, recessW, recessD, recessCR),
    headerThick + 1.5,
    -headerThick,
    false
  );
  parts.push({ geometry: pocketCut, isHostCutout: true, role: 'cutout' });

  const throughCut = extrudeVertical(
    makeFreeformShape(bezelKind, innerCavW, innerCavD, innerCavCR),
    cutDepth + 1.5,
    -cutDepth,
    false
  );
  parts.push({ geometry: throughCut, isHostCutout: true, role: 'cutout' });

  if (headerFit === 'screws') {
    const pilotHoles = [-screwX, screwX].map((sx) =>
      makeCylinder(0.85, 0.85, 6.0, 16, sx, -headerThick - 5.2, 0)
    );
    parts.push({
      geometry: mergeNormalized(pilotHoles),
      isHostCutout: true,
      role: 'cutout',
    });
  }

  // Preview-only 6×6 mm tactile switch reference
  parts.push({
    geometry: mergeNormalized([
      makeBox(6.0, switchBodyH, 6.0, 0, pocketFloorY, 0),
      makeCylinder(1.75, 1.75, Math.max(0.6, swH - switchBodyH), 16, 0, pocketFloorY + switchBodyH, 0),
    ]),
    colorSlot: 4,
    previewOnly: true,
    role: 'core',
  });

  // 3. Flush Locking Header Bezel (sits Y = -headerThick .. 0, prints flat on Print Bed!)
  const bezelOuterGeo = extrudeVertical(
    makeFreeformShape(bezelKind, bezelW, bezelD, bezelCR),
    headerThick,
    -headerThick,
    false
  );
  const bezelHoleGeo = extrudeVertical(
    makeFreeformShape(kind, btnW + clr * 2, btnD + clr * 2, cornerR),
    headerThick + 1.6,
    -headerThick - 0.8,
    false
  );
  const bezelCuts = [bezelHoleGeo];
  if (headerFit === 'screws') {
    for (const sx of [-screwX, screwX]) {
      bezelCuts.push(makeCylinder(1.15, 1.15, headerThick + 1.6, 16, sx, -headerThick - 0.8, 0));
    }
  }
  parts.push({
    geometry: csgSubtract(bezelOuterGeo, bezelCuts),
    colorSlot: cfg.colorSlot,
    previewOnly: previewOnlyCap,
    role: 'cap',
    capGroup: 'button_bezel',
  });

  // 4. Printable Captive Freeform Button Cap (bottom retention flange + main freeform body + optional Icon/Emoji/Text!)
  const flangeGeo = extrudeVertical(
    makeFreeformShape(bezelKind, flangeW, flangeD, Math.max(0.4, cornerR + 0.6)),
    flangeT,
    capBaseY,
    false
  );
  const bodyH = capH - capBaseY;
  const bodyGeo = extrudeVertical(
    makeFreeformShape(kind, btnW, btnD, cornerR),
    bodyH,
    capBaseY,
    false
  );
  let capGeo = csgUnion([flangeGeo, bodyGeo]);

  // Optional Material Icon / Emoji / Text on top of the Freeform Button Cap
  const iconKind = cfg.variants?.capIconKind ?? 'none';
  const iconValue = String(cfg.variants?.capIconValue ?? '').trim();
  const iconStyle = cfg.variants?.capIconStyle ?? 'etch';
  const iconColorSlot = Number(cfg.variants?.capIconColorSlot ?? cfg.colorSlot ?? 1);
  const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
  if ((iconKind === 'material' || iconKind === 'emoji' || iconKind === 'text') && iconValue.length > 0) {
    const glyphSize = Math.max(4.0, Math.min(btnW, btnD) * (iconKind === 'text' ? 0.58 : 0.52));
    if (iconStyle === 'etch') {
      const etchDepth = Math.min(1.0, Math.max(0.55, capH * 0.35));
      const glyphCuts = buildGlyphExtrusionGeometries(
        iconKind,
        iconValue,
        glyphSize,
        etchDepth + 1.0,
        capH - etchDepth,
        iconFont
      );
      if (glyphCuts.length > 0) {
        capGeo = csgSubtract(capGeo, glyphCuts);
        const inlayGeos = buildGlyphExtrusionGeometries(
          iconKind,
          iconValue,
          glyphSize,
          0.2,
          capH - etchDepth + 0.03,
          iconFont
        );
        if (inlayGeos.length > 0) {
          parts.push({
            geometry: mergeNormalized(inlayGeos),
            colorSlot: iconColorSlot,
            previewOnly: true,
            role: 'cap',
            capGroup: 'button_cap',
          });
        }
      }
    } else {
      const raisedGeos = buildGlyphExtrusionGeometries(
        iconKind,
        iconValue,
        glyphSize,
        0.95,
        capH - 0.15,
        iconFont
      );
      if (raisedGeos.length > 0) {
        parts.push({
          geometry: mergeNormalized(raisedGeos),
          colorSlot: iconColorSlot,
          previewOnly: previewOnlyCap,
          role: 'cap',
          capGroup: 'button_cap',
        });
      }
    }
  }

  parts.push({
    geometry: capGeo,
    colorSlot: cfg.capColorSlot ?? 2,
    previewOnly: previewOnlyCap,
    role: 'cap',
    capGroup: 'button_cap',
  });

  return parts;
}
