import * as THREE from 'three';
import {
  GEOMETRY_HELPERS,
  applyVertexNormalOffset,
  createSubHoleGeometry,
  extrudeVertical,
  mergeNormalized,
  normalizeGeometry,
  roundedRectShape,
} from './geometry-utils.js';
import { csgSubtract, csgUnion } from './csg-engine.js';
import { getHostDimensions } from './host-engine.js';
import { getFilamentColor, state } from './state.js';

import {
  buildFreeformButton,
  buildGamepadDpad,
  buildMxKey,
  buildPotentiometer,
  buildRotaryEncoder,
  buildRotaryPoti,
  buildShoulderTrigger,
  buildSwitchMount,
  buildTactileButton,
} from '../library/inputs/builders.js';
import { buildCameraModule, buildIrSensor, buildUltrasonicHcsr04 } from '../library/sensors/builders.js';
import { buildLedBezel, buildOled096, buildTftDisplay } from '../library/feedback/builders.js';
import { buildBatteryCompartment, buildMcuMount, buildPerfboard } from '../library/electronics/builders.js';
import {
  buildCableGrommet,
  buildUsbPort,
} from '../library/connectors/builders.js';
import {
  buildCableClip,
  buildMagnetPocket,
  buildScrewStandoff,
} from '../library/mounting/builders.js';
import { buildAngledWedge, buildBlankTile, buildIconDecal } from '../library/layout/builders.js';

const BUILDERS = {
  mx_key: buildMxKey,
  rotary_encoder: buildRotaryEncoder,
  rotary_poti: buildRotaryPoti,
  tactile_button: buildTactileButton,
  switch_mount: buildSwitchMount,
  gamepad_dpad: buildGamepadDpad,
  potentiometer: buildPotentiometer,
  shoulder_trigger: buildShoulderTrigger,
  freeform_button: buildFreeformButton,
  ultrasonic_hcsr04: buildUltrasonicHcsr04,
  ir_sensor: buildIrSensor,
  camera_module: buildCameraModule,
  oled_096: buildOled096,
  tft_display: buildTftDisplay,
  led_bezel: buildLedBezel,
  perfboard: buildPerfboard,
  mcu_mount: buildMcuMount,
  battery_compartment: buildBatteryCompartment,
  usb_port: buildUsbPort,
  cable_grommet: buildCableGrommet,
  magnet_pocket: buildMagnetPocket,
  screw_standoff: buildScrewStandoff,
  cable_clip: buildCableClip,
  icon_decal: buildIconDecal,
  blank_tile: buildBlankTile,
  angled_wedge: buildAngledWedge,
};

// Live user-edited code overrides: compId -> { fn, bodySource }
const CUSTOM_BUILDER_OVERRIDES = new Map();

export function hasCustomBuilderOverride(compId) {
  return CUSTOM_BUILDER_OVERRIDES.has(compId);
}

export function clearCustomBuilderOverride(compId) {
  CUSTOM_BUILDER_OVERRIDES.delete(compId);
}

/**
 * Extract the editable function body of a component's builder (or its active override).
 */
export function getBuilderBodySource(compId) {
  if (CUSTOM_BUILDER_OVERRIDES.has(compId)) {
    return CUSTOM_BUILDER_OVERRIDES.get(compId).bodySource;
  }
  const fn = BUILDERS[compId];
  if (!fn) {
    return `function build(cfg, tokens) {\n  // Custom STL component\n  return [];\n}`;
  }
  return fn.toString().replace(/^export\s+/, '').replace(/^function\s+\w+/, 'function build');
}

/**
 * Format the full live editable code snippet showing current live `cfg` + `tokens`
 * alongside the component's procedural Three.js `build(cfg, tokens)` function.
 */
export function generateLiveComponentCode(compId, cfg, tokens = state.tokens) {
  const effectiveTokens = {
    unitMm: tokens.unitMm,
    gapMm: tokens.gapMm,
    marginMm: tokens.marginMm,
    hostThickness: state.host?.thickness ?? 4.0,
  };
  const liveCfg = {
    mode: cfg.mode,
    colorSlot: cfg.colorSlot,
    skirtDepth: cfg.skirtDepth,
    rotation: cfg.rotation,
    tilt: cfg.tilt,
    zOffset: cfg.zOffset,
    variants: cfg.variants,
    params: cfg.params,
  };
  const body = getBuilderBodySource(compId);
  return `// Live state (auto-updates when you change UI controls)
const cfg = ${JSON.stringify(liveCfg, null, 2)};
const tokens = ${JSON.stringify(effectiveTokens, null, 2)};

// Procedural Three.js Builder (edit & press ⌘/Ctrl+Enter or click Run)
${body}

return build(cfg, tokens);`;
}

/**
 * Compile and validate user-edited builder code in a sandboxed Function scope
 * with THREE + GEOMETRY_HELPERS available.
 * Saves the edited `function build(cfg, tokens)` as a live override so UI sliders
 * continue driving the customized geometry!
 */
export function applyCustomComponentCode(compId, fullCode) {
  const helperNames = [...Object.keys(GEOMETRY_HELPERS), 'csgUnion', 'csgSubtract'];
  const helperValues = [...Object.values(GEOMETRY_HELPERS), csgUnion, csgSubtract];

  // Extract `function build(...) { ... }` if present so sliders still drive the edited builder
  const fnMatch = fullCode.match(/function\s+build\s*\([^)]*\)\s*\{[\s\S]*\}/);
  let compiledBuildFn;
  let bodySource;

  if (fnMatch) {
    // Strip trailing `return build(...)` from match if captured
    const raw = fnMatch[0].replace(/\n\s*return\s+build\s*\([^)]*\)\s*;?\s*$/, '');
    bodySource = raw;
    const factory = new Function(
      'THREE',
      ...helperNames,
      `${raw}\nreturn build;`
    );
    compiledBuildFn = factory(THREE, ...helperValues);
  } else {
    // Fallback: evaluate whole snippet directly
    bodySource = fullCode;
    const direct = new Function('THREE', ...helperNames, fullCode);
    compiledBuildFn = () => direct(THREE, ...helperValues);
  }

  // Smoke-test the compiled function immediately with current state so errors are caught cleanly
  const testTokens = {
    ...state.tokens,
    hostThickness: state.host?.thickness ?? 4.0,
  };
  const testResult = compiledBuildFn(state.config, testTokens);
  if (!Array.isArray(testResult)) {
    throw new Error('build(cfg, tokens) must return an array of { geometry, colorSlot } parts.');
  }
  testResult.forEach((p) => {
    if (p && p.geometry && typeof p.geometry.dispose === 'function') {
      p.geometry.dispose();
    }
  });

  CUSTOM_BUILDER_OVERRIDES.set(compId, { fn: compiledBuildFn, bodySource });
}

function buildCustomStlParts(compId, cfg, tokens) {
  const custom = state.customStls.find((c) => c.id === compId);
  if (!custom) return [];
  const scale = cfg.params.scale ?? 1.0;
  const g = normalizeGeometry(custom.geometry);
  if (Math.abs(scale - 1.0) > 1e-4) {
    g.scale(scale, scale, scale);
  }
  const parts = [
    {
      geometry: g,
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
  ];

  // Auto-generated snap-ready adapter plate if enabled and not in Bool mode
  if ((cfg.variants.adapterPlate ?? true) && cfg.mode !== 'bool') {
    const box = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
    const sz = new THREE.Vector3();
    box.getSize(sz);
    const u = tokens.unitMm;
    const plateW = Math.max(u - tokens.gapMm, Math.ceil(sz.x / u) * u - tokens.gapMm);
    const plateD = Math.max(u - tokens.gapMm, Math.ceil(sz.z / u) * u - tokens.gapMm);
    const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
    const shape = roundedRectShape(plateW, plateD, 1.4);
    const plateGeo = extrudeVertical(shape, 1.6 + skirtDepth, -skirtDepth, false);
    parts.push({
      geometry: plateGeo,
      colorSlot: 1,
      role: 'skirt',
    });
  }
  return parts;
}

/**
 * Build raw part descriptors [{ geometry, colorSlot, previewOnly, role }]
 * for a component ID + config.
 */
export function buildComponentParts(compId, cfg, tokens = state.tokens) {
  const h = state.host || {};
  const hostDims = getHostDimensions(h, tokens);
  let effectiveRadius = hostDims.radius;
  if (h.shape === 'sphere') {
    const pct = THREE.MathUtils.clamp(h.sphereHeightPct ?? 50, 25, 100);
    const flatY = hostDims.radius - (pct / 100) * (2 * hostDims.radius);
    // Exact radius of the flat cut-off base circle for ANY cut percentage (low dome <50%, half 50%, or cut sphere >50%)
    effectiveRadius =
      pct >= 99.5
        ? hostDims.radius
        : Math.sqrt(Math.max(4, hostDims.radius * hostDims.radius - flatY * flatY));
  }
  const effectiveTokens = {
    ...tokens,
    hostThickness: h.thickness ?? 4.0,
    hostShape: h.shape ?? 'square',
    hostWidth: hostDims.width,
    hostDepth: hostDims.depth,
    hostRadius: effectiveRadius,
    hostCornerRadius: h.shape === 'square' ? (h.cornerRadius ?? 3.5) : 2.0,
  };
  let parts = [];
  if (CUSTOM_BUILDER_OVERRIDES.has(compId)) {
    parts = CUSTOM_BUILDER_OVERRIDES.get(compId).fn(cfg, effectiveTokens);
  } else if (BUILDERS[compId]) {
    parts = BUILDERS[compId](cfg, effectiveTokens);
  } else {
    parts = buildCustomStlParts(compId, cfg, effectiveTokens);
  }

  // Universal Bool / Negative Mode:
  // Merge printable geometries (excluding automatic host cutouts),
  // apply Vertex-Normal Offset (v + n * tolerance_mm),
  // and optionally union a Sub-Cutout (Add Hole).
  if (cfg.mode === 'bool') {
    let geos = parts
      .filter((p) => !p.previewOnly && !p.isHostCutout)
      .map((p) => p.geometry);
    if (geos.length === 0) {
      geos = parts.filter((p) => p.isHostCutout).map((p) => p.geometry);
    } else {
      parts.filter((p) => p.isHostCutout).forEach((p) => p.geometry.dispose());
    }
    if (geos.length === 0) return [];
    let merged = mergeNormalized(geos);
    if (cfg.boolTolerance && cfg.boolTolerance > 0) {
      const offsetGeo = applyVertexNormalOffset(merged, cfg.boolTolerance);
      merged.dispose();
      merged = offsetGeo;
    }

    const finalGeos = [merged];
    const subHole = createSubHoleGeometry(
      cfg.subHoleType,
      cfg.subHoleDia ?? 4.0,
      cfg.subHoleLen ?? 10.0,
      48.0
    );
    if (subHole) {
      finalGeos.push(subHole);
    }

    return [
      {
        geometry: mergeNormalized(finalGeos),
        colorSlot: cfg.colorSlot,
        previewOnly: false,
        isBool: true,
        role: 'cutout',
      },
    ];
  }

  return parts;
}

/**
 * Create a Three.js Group for rendering a component in either the Preview or Scene viewport.
 * Local transform applies Z-Offset (along local +Y normal), Rotation (around Y), and Tilt (around X).
 */
export function createComponentMeshGroup(compId, cfg, options = {}) {
  const { isGhost = false, isSelected = false, hideCaps = false, tokens = state.tokens } = options;
  const parts = buildComponentParts(compId, cfg, tokens);
  const root = new THREE.Group();
  const inner = new THREE.Group();

  // Apply local offset, rotation, tilt relative to the surface normal (+Y)
  inner.position.y = cfg.zOffset ?? 0;
  inner.rotation.order = 'YXZ';
  inner.rotation.y = THREE.MathUtils.degToRad(cfg.rotation ?? 0);
  inner.rotation.x = THREE.MathUtils.degToRad(cfg.tilt ?? 0);
  root.add(inner);

  const hasVisiblePositive = parts.some((p) => !p.isHostCutout);

  for (const part of parts) {
    // Skip detached caps/knobs/plungers/diffusers when global No Caps mode is active
    if (hideCaps && part.role === 'cap') {
      part.geometry.dispose();
      continue;
    }
    // If there are positive parts, hide internal hostCutout volumes.
    // If borderWidth === 0 (cutout-only), render the cutout as a translucent wireframe guide (previewOnly).
    if (part.isHostCutout && hasVisiblePositive) {
      part.geometry.dispose();
      continue;
    }
    const renderAsCutoutGuide = cfg.mode === 'bool' || part.isHostCutout;
    let mat;
    if (renderAsCutoutGuide) {
      mat = new THREE.MeshStandardMaterial({
        color: 0xe07a9f,
        roughness: 0.35,
        metalness: 0.05,
        transparent: true,
        opacity: isGhost ? 0.36 : 0.42,
        depthWrite: false,
        depthTest: !isGhost,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
    } else {
      const hex = getFilamentColor(part.colorSlot ?? cfg.colorSlot);
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        roughness: 0.48,
        metalness: 0.08,
        transparent: Boolean(isGhost || part.previewOnly),
        opacity: isGhost ? 0.48 : part.previewOnly ? 0.6 : 1.0,
        depthWrite: !isGhost,
        depthTest: !isGhost,
        emissive: isSelected ? new THREE.Color(0x1d4ed8) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.28 : 0.0,
      });
    }

    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = !isGhost && !renderAsCutoutGuide;
    mesh.receiveShadow = !isGhost;
    if (isGhost) mesh.renderOrder = 15;
    mesh.userData = {
      colorSlot: part.colorSlot ?? cfg.colorSlot,
      previewOnly: Boolean(part.previewOnly) || Boolean(part.isHostCutout),
      isBool: renderAsCutoutGuide,
      role: part.role || 'core',
      capGroup: part.capGroup || '',
    };

    // Add wireframe outline on Bool/cutout volumes AND on placement ghosts so flush Y<=0 parts stay clearly visible before clicking!
    if (renderAsCutoutGuide || isGhost) {
      const edges = new THREE.EdgesGeometry(part.geometry, 25);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: renderAsCutoutGuide ? 0xe07a9f : 0x1b2121,
          transparent: true,
          opacity: isGhost ? 0.78 : 0.85,
          depthTest: !isGhost,
        })
      );
      if (isGhost) line.renderOrder = 16;
      mesh.add(line);
    }

    inner.add(mesh);
  }

  return root;
}
