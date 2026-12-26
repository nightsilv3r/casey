import * as THREE from 'three';
import { csgSubtract, csgUnion } from '../../js/csg-engine.js';
import { buildGlyphExtrusionGeometries } from '../layout/builders.js';
import {
  makeBox,
  makeCylinder,
  makeRectFrame,
  makeRing,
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
  const unitsX = cfg.params.keyUnitsX ?? 1;
  const clearance = cfg.params.socketClearance ?? 0.05;
  const bezelH = Math.max(0, cfg.params.bezelHeight ?? 0.6);
  const skirtDepth = Math.max(1.5, cfg.skirtDepth ?? 3.0);
  const outerW = Math.max(17.5, unitsX * u + Math.max(0, unitsX - 1) * gap - 0.5);
  const outerD = Math.max(17.5, u - 0.5);

  const hole = 14.0 + clearance * 2;        // 14.1 mm default for FDM snap-fit
  const clipRelief = 15.6 + clearance * 2;  // 15.7 mm underside relief for MX snap-clips
  const lipThickness = 1.5;                 // Official Cherry MX plate lip thickness
  const topY = bezelH;
  const lipBottomY = topY - lipThickness;   // Exact 1.5 mm below top seating surface
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  // 1. Exact 1.5 mm top snap-in retention lip (14.0 × 14.0 mm opening)
  const snapLip = makeRectFrame(outerW, outerD, hole, hole, lipThickness, lipBottomY, 1.2);
  parts.push({
    geometry: snapLip,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // 2. Lower skirt below the 1.5 mm lip (overlapped 0.15 mm upward for watertight Manifold union!)
  const lowerSkirtH = lipBottomY - (-skirtDepth);
  if (lowerSkirtH > 0.1) {
    parts.push({
      geometry: makeRectFrame(outerW, outerD, clipRelief, clipRelief, lowerSkirtH + 0.15, -skirtDepth, 1.2),
      colorSlot: cfg.colorSlot,
      role: 'skirt',
    });
  }

  // 3. Automatic Stepped Host Cutout (two separate manifold primitives for reliable three-bvh-csg):
  //    - Upper 14×14 mm opening through the top 1.5 mm lip
  //    - Lower 15.6×15.6 mm snap-clip relief undercut from lipBottomY down through the host plate
  const upperCut = makeBox(hole, lipThickness + 2.0, hole, 0, lipBottomY - 0.1, 0);
  const reliefH = Math.max(2.0, lipBottomY - (-cutDepth));
  const lowerReliefCut = makeBox(clipRelief, reliefH, clipRelief, 0, -cutDepth, 0);
  parts.push({ geometry: upperCut, isHostCutout: true });
  parts.push({ geometry: lowerReliefCut, isHostCutout: true });

  // 4. Optional Keycap variant (watertight CSG union + real Cherry MX '+' stem cavity!)
  const capType = cfg.variants.keycap ?? 'dsa';
  if (capType !== 'none') {
    const capW = Math.max(14.5, outerW - 1.2);
    const capD = Math.max(14.5, outerD - 1.2);
    const capGeos = [];
    const stemBottomY = topY + 0.4;
    const capBaseY = topY + 4.4;

    // Outer Ø5.6 mm stem cylinder (overlaps +0.5 mm into cap base for watertight union)
    capGeos.push(makeCylinder(2.8, 2.8, 4.5, 24, 0, stemBottomY, 0));

    if (capType === 'dsa') {
      const base = makeBox(capW, 2.35, capD, 0, capBaseY, 0);
      const mid = makeBox(capW - 2.2, 2.55, capD - 2.2, 0, capBaseY + 2.2, 0);
      const top = makeBox(capW - 4.0, 1.6, capD - 4.0, 0, capBaseY + 4.6, 0);
      capGeos.push(base, mid, top);
    } else if (capType === 'cherry') {
      const base = makeBox(capW, 3.2, capD, 0, capBaseY, 0);
      const top = makeBox(capW - 3.6, 3.4, capD - 3.6, 0, capBaseY + 2.6, -0.4);
      top.rotateX(0.11);
      capGeos.push(base, top);
    } else if (capType === 'dome') {
      // Closed watertight sphere scaled into a smooth dome cap
      const dome = new THREE.SphereGeometry(Math.min(capW, capD) * 0.48, 24, 16);
      dome.scale(1, 0.52, 1);
      dome.translate(0, capBaseY + 2.2, 0);
      capGeos.push(dome);
    }

    // Fuse stem + cap body, then carve the real Cherry MX '+' cross cavity (4.20 × 1.28 × 4.0 mm)
    const solidCap = csgUnion(capGeos);
    const crossSpan = 4.2;
    const crossArm = 1.28;
    const crossDepth = 4.0;
    const crossBarX = makeBox(crossSpan, crossDepth + 0.4, crossArm, 0, stemBottomY - 0.4, 0);
    const crossBarZ = makeBox(crossArm, crossDepth + 0.4, crossSpan, 0, stemBottomY - 0.4, 0);
    const capCuts = [crossBarX, crossBarZ];

    // Optional etched or extruded Material Icon / Emoji / Text legend on the top of the keycap
    const iconKind = cfg.variants?.capIconKind ?? 'none';
    const iconVal =
      cfg.variants?.capIconValue ??
      (iconKind === 'text' ? 'ESC' : iconKind === 'emoji' ? '⚡' : 'bolt');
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
      const topY = solidCap.boundingBox ? solidCap.boundingBox.max.y : capBaseY + 5.6;
      const iconSize = iconKind === 'text' ? Math.min(capW * 0.72, capD * 0.72) : Math.min(capW, capD) * 0.56;
      const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
      if (iconStyle === 'etch') {
        const glyphCuts = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 1.5, topY - 0.85, iconFont);
        finalCap = csgSubtract(solidCap, [...capCuts, ...glyphCuts]);
        const inlayGeos = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 0.22, topY - 0.82, iconFont);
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
        const glyphSolids = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 1.05, topY - 0.35, iconFont);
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
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const baseSize = Math.max(17, tokens.unitMm - 0.5);

  const collar = makeRing(baseSize / 2, 3.6, 2.0 + Math.min(0.5, skirtDepth), -Math.min(0.5, skirtDepth));
  parts.push({
    geometry: collar,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });
  // Anti-rotation index notch boss (sunk 0.2 mm into collar for watertight Manifold union)
  const tab = makeBox(2.2, 2.0, 2.2, baseSize / 2 - 2.6, -0.2, 0);
  parts.push({
    geometry: tab,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  // Automatic Stepped Host Cutout (two separate manifold primitives for reliable three-bvh-csg):
  // Ø7.2 mm top M7 bushing bore + 13×13 mm underside EC11 body relief
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  const bushingTopY = 2.0;
  const nutGripBottomY = bushingTopY - 2.5; // Exact 2.5 mm grip thickness for M7 threaded bushing
  const shaftCut = makeCylinder(3.6, 3.6, 4.5, 24, 0, nutGripBottomY - 0.1, 0);
  const bodyReliefH = Math.max(2.0, nutGripBottomY - (-cutDepth));
  const bodyReliefCut = makeBox(13.0, bodyReliefH, 13.0, 0, -cutDepth, 0);
  parts.push({ geometry: shaftCut, isHostCutout: true });
  parts.push({ geometry: bodyReliefCut, isHostCutout: true });

  const knobStyle = cfg.variants.knob ?? 'knurled';
  if (knobStyle !== 'none') {
    const r = (cfg.params.knobDiameter ?? 15) / 2;
    const h = cfg.params.knobHeight ?? 14;
    const iconKind = cfg.variants?.capIconKind ?? 'none';
    const knobIconVal =
      cfg.variants?.capIconValue ??
      (iconKind === 'text' ? 'VOL' : iconKind === 'emoji' ? '⚡' : 'volume_up');
    const hasIcon =
      (iconKind === 'material' || iconKind === 'emoji' || iconKind === 'text') &&
      String(knobIconVal).trim().length > 0;
    const knobGeos = [];
    if (knobStyle === 'knurled') {
      knobGeos.push(makeCylinder(r, r, h, 28, 0, 4.5, 0));
      // Knurl ridges around circumference
      const ridges = 18;
      for (let i = 0; i < ridges; i++) {
        const a = (i / ridges) * Math.PI * 2;
        const ridge = makeBox(0.9, h - 1.5, 0.9, Math.cos(a) * r, 5.2, Math.sin(a) * r);
        knobGeos.push(ridge);
      }
      // Pointer indicator bar on top (omitted when an icon is etched/extruded on top)
      if (!hasIcon) {
        knobGeos.push(makeBox(1.4, 1.0, r * 0.7, 0, 4.3 + h, -r * 0.35));
      }
    } else {
      // Smooth tapered studio knob
      knobGeos.push(makeCylinder(r * 0.84, r, h, 32, 0, 4.5, 0));
      if (!hasIcon) {
        knobGeos.push(makeBox(1.4, 1.0, r * 0.6, 0, 4.3 + h, -r * 0.3));
      }
    }

    let finalKnob = csgUnion(knobGeos);

    // Carve real underside shaft bore so the printed knob presses onto EC11 / 6 mm potentiometers!
    const shaftType = cfg.variants?.shaftType ?? 'd_shaft';
    const boreDepth = Math.min(11.0, Math.max(4.0, h - 2.8));
    let shaftBoreGeo;
    if (shaftType === 'round_6mm') {
      // 6.0 mm knurled T18 / round shaft (+0.16 mm FDM press-fit clearance -> Ø6.16 mm)
      shaftBoreGeo = makeCylinder(3.08, 3.08, boreDepth + 0.5, 32, 0, 4.5 - 0.5, 0);
    } else {
      // Standard 6.0 mm EC11 / potentiometer D-shaft (Ø6.25 mm bore, 4.75 mm across D-flat)
      const shaftR = 3.125;
      const flatY = 1.625; // shaftR + flatY = 4.75 mm (4.5 mm nominal D-flat + 0.25 mm clearance)
      const cutAng = Math.asin(flatY / shaftR);
      const dShape = new THREE.Shape();
      dShape.absarc(0, 0, shaftR, Math.PI - cutAng, Math.PI * 2 + cutAng, false);
      dShape.closePath();
      shaftBoreGeo = extrudeVertical(dShape, boreDepth + 0.5, 4.5 - 0.5, false);
    }

    const knobCuts = [shaftBoreGeo];
    const knobSlot = cfg.capColorSlot ?? cfg.params.knobColorSlot ?? 3;
    const iconColorSlot = Number(cfg.variants?.capIconColorSlot ?? 1);
    let extraKnobIconPart = null;

    if (hasIcon) {
      const iconVal = knobIconVal;
      const iconStyle = cfg.variants?.capIconStyle ?? 'etch';
      const iconFont = cfg.variants?.capIconFont || 'Roboto Flex';
      const topY = 4.5 + h;
      const iconSize = r * (iconKind === 'text' ? 1.28 : knobStyle === 'knurled' ? 1.15 : 1.0);
      if (iconStyle === 'etch') {
        const glyphCuts = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 1.4, topY - 0.85, iconFont);
        finalKnob = csgSubtract(finalKnob, [...knobCuts, ...glyphCuts]);
        const inlayGeos = buildGlyphExtrusionGeometries(iconKind, iconVal, iconSize, 0.22, topY - 0.82, iconFont);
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
 * Tactile Button 12x12mm:
 * Fixed 12.2mm pocket collar + skirt + round/square actuator cap.
 */
export function buildTactileButton(cfg, tokens) {
  const parts = [];
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const outer = Math.max(16, tokens.unitMm - 0.5);

  const housing = makeRectFrame(outer, outer, 12.2, 12.2, 2.8 + skirtDepth, -skirtDepth, 1.4);
  parts.push({
    geometry: housing,
    colorSlot: cfg.colorSlot,
    role: 'core',
  });

  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;
  parts.push({
    geometry: makeBox(12.2, cutDepth + 1.5, 12.2, 0, -cutDepth, 0),
    isHostCutout: true,
  });

  const capShape = cfg.variants.capShape ?? 'round';
  if (capShape !== 'none') {
    const capH = cfg.params.capHeight ?? 6;
    const capGeo =
      capShape === 'round'
        ? makeCylinder(5.2, 5.6, capH, 28, 0, 2.8, 0)
        : makeBox(10.6, capH, 10.6, 0, 2.8, 0);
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
 * Fixed 2.8mm travel slot + mounting frame + optional concave studio fader cap.
 */
export function buildPotentiometer(cfg, tokens) {
  const parts = [];
  const travel = cfg.params.travelMm ?? 45;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const outerW = Math.max(16, tokens.unitMm - 0.5);
  const outerD = travel + 14;

  const plate = makeRectFrame(outerW, outerD, 3.0, travel, 2.4 + skirtDepth, -skirtDepth, 1.5);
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

  if ((cfg.variants.faderCap ?? 'concave') !== 'none') {
    const stem = makeBox(2.2, 5.9, 4.0, 0, 2.4, 0);
    const capBase = makeBox(12.5, 4.7, 16, 0, 7.5, 0);
    const lip1 = makeBox(12.5, 2.2, 3.0, 0, 11.8, -6.5);
    const lip2 = makeBox(12.5, 2.2, 3.0, 0, 11.8, 6.5);
    parts.push({
      geometry: csgUnion([stem, capBase, lip1, lip2]),
      colorSlot: cfg.capColorSlot ?? 3,
      role: 'cap',
    });
  }

  return parts;
}
