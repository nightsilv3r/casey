/**
 * Central Reactive State Store for Casey
 */
export const state = {
  manifest: null,
  glyphs: { material: [], emojis: [] },
  customStls: [], // { id, name, geometry, size: [w,h,d] }

  // Global Hardware Design Tokens
  tokens: {
    unitMm: 19.05,
    gapMm: 0.5,
    marginMm: 4.0,
    snapFraction: 0.25, // 1, 0.5, 0.25, 0.125
  },

  // Multi-Color Filament Slots (Color-Theory Balanced Casey / Electabuzz: 2 Neutrals + 2 Accents)
  filaments: [
    { slot: 1, name: 'Electabuzz Gold', color: '#ecc726' },
    { slot: 2, name: 'Mint Chalk', color: '#d8e4d8' },
    { slot: 3, name: 'Sneaker Berry', color: '#7c2e4d' },
    { slot: 4, name: 'Cap Charcoal', color: '#384241' },
  ],

  // Host Surface & Enclosure Config (all primary sizes in U grid units!)
  host: {
    shape: 'square', // 'square' | 'circle' | 'cube' | 'sphere'
    cols: 4,
    rows: 3,
    heightU: 3,      // Cube vertical grid height in U
    diameterU: 5,    // Circle & Sphere diameter in U
    thickness: 4.0,
    cornerRadius: 3.5,
    boxMode: false,
    wallsOn: 'bottom', // 'bottom' (flat Top Lid + deep Bottom Tub) | 'top' (deep Top Shell + flat Bottom)
    depth: 18.0,
    wall: 2.4,
    lidClearance: 0.45, // Real-world mating clearance (mm per side) between Top Shell & Bottom Part
    connectorType: 'magnets', // 'magnets' | 'screws' | 'lip'
    magnetPreset: '6x3', // '3x2' | '4x2' | '5x2' | '6x2' | '6x3' | '8x3' | '10x3'
    magnetEmbed: false, // Seal magnet pockets under a 0.4 mm (2-layer) print-over bridge skin
    screwPreset: 'm3', // 'm2' | 'm2_5' | 'm3' | 'm4'
    screwCounterbore: true, // Carve recessed outer screw-head pocket on Bottom Part
    screwHeadDia: 6.0,      // Custom outer screw-head bool diameter (mm)
    screwHeadDepth: 2.8,    // Custom outer screw-head bool depth (mm)
    bossShiftX: 0,          // Symmetrical X spread offset (mm) for Host magnet/screw bosses
    bossShiftY: 0,          // Z/Y shift offset (mm) for Host magnet/screw bosses
    bossAngleDeg: 45,       // Radial angle (°) for Circle & Sphere magnet/screw bosses
    bossInsetMm: 0,         // Extra radial inset (mm) for Circle & Sphere magnet/screw bosses
    sphereHeightPct: 50, // 30% (low dome) -> 50% (Half-Sphere) -> 75% (3/4) -> 100% (Full Sphere)
    sphereLipOn: 'bottom', // 'bottom' | 'top' (alignment lip on Bottom Part vs Upper Dome in Box Mode)
    gamepadStyle: 'snes', // 'snes' | 'nes' | 'psx' | 'n64' | 'gameboy'
    gamepadBottom: 'flat', // 'flat' | 'ergonomic'
    gamepadScale: 100, // Percentage scale of original controller dimensions (100 = 1:1 original)
    gamepadScaleX: 100, // Independent X (width) scale % for Game Boy
    gamepadScaleY: 100, // Independent Y (length) scale % for Game Boy
    gridfinityBase: false, // Attach official 42 mm Gridfinity stepped-chamfer base to Host underside
    gridfinityHoles: 'magnets', // 'magnets' | 'magnets_m3' | 'none'
    gridfinityPartial: true, // Include clipped partial cells along edges (e.g. 8 mm remainder of 50 mm)
    showTopShell: true,
    showBottomPlate: true,
    colorSlot: 1,
  },

  // Active Component in Center Configurator
  activeComponentId: 'mx_key',
  draftHost: null, // Non-null when previewing a different Host before clicking "Apply Host to Scene"
  config: {
    mode: 'positive', // 'positive' | 'bool'
    rotation: 0,
    tilt: 0,
    zOffset: 0,
    skirtDepth: 3.0,
    colorSlot: 1,
    capColorSlot: 2,
    boolTolerance: 0.2,
    subHoleType: 'none', // 'none' | 'round' | 'slot'
    subHoleDia: 4.0,
    subHoleLen: 10.0,
    variants: {},
    params: {},
  },

  // Scene Instances
  instances: [], // Array of placed component instances
  selectedInstanceId: null,
  placingMode: false,
  measureMode: false,
  showGrid: true,
  showGridMm: false,
  renderMode: 'simple', // 'wireframe' | 'simple' | 'studio'
  hideCaps: false, // Global toggle in Scene Parts to disable & exclude all caps/knobs/diffusers

  // View Mode: 'design' (interactive assembly) vs 'export' (flat Print Bed layout)
  viewMode: 'design',
  printOptions: {
    flipDeckel: false,
    flipBottom: false,
  },
};

let nextInstanceId = 1;
export function genInstanceId() {
  return `inst_${nextInstanceId++}`;
}

export function isHostComponentId(id) {
  return typeof id === 'string' && id.startsWith('host_');
}

/**
 * Compute live [spanX, spanZ] footprint (in U units) for a component + config,
 * accounting for dynamic width/depth params (e.g. 2U MX key, multi-U blank tile) and 90°/270° rotation.
 */
export function getComponentFootprint(compId, cfg) {
  const def = getComponentDef(compId);
  let [fx, fz] = def?.footprint ? [...def.footprint] : [1, 1];
  const p = cfg?.params || {};

  if (compId === 'mx_key' && (p.keyWidthMm !== undefined || p.keyUnitsX !== undefined)) {
    fx =
      p.keyWidthMm !== undefined
        ? Math.max(1, Math.round((p.keyWidthMm / state.tokens.unitMm) * 4) / 4)
        : p.keyUnitsX;
    fz = 1;
  } else if (compId === 'tactile_button') {
    const sz = cfg?.variants?.buttonSize ?? 'tac_12x12';
    if (sz === 'arcade_24' || sz === 'arcade_30') {
      fx = 2;
      fz = 2;
    } else {
      fx = 1;
      fz = 1;
    }
  } else if (compId === 'perfboard') {
    const isRound = (cfg?.variants?.shape ?? 'rect') === 'round';
    const wMm = p.widthMm ?? (p.widthCm ?? 3.0) * 10;
    const dMm = isRound ? wMm : p.heightMm ?? (p.heightCm ?? 2.0) * 10;
    fx = Math.max(1, Math.round(wMm / state.tokens.unitMm));
    fz = Math.max(1, Math.round(dMm / state.tokens.unitMm));
  } else if (compId === 'blank_tile') {
    fx = p.widthMm !== undefined ? Math.max(0.5, p.widthMm / state.tokens.unitMm) : p.unitsX ?? 1;
    fz = p.depthMm !== undefined ? Math.max(0.5, p.depthMm / state.tokens.unitMm) : p.unitsY ?? 1;
  } else if (compId === 'tft_display') {
    const model = cfg?.variants?.model ?? 'ili9341_28';
    const map = {
      ili9341_28: [4, 3],
      ili9341_24: [4, 2],
      st7735_18: [3, 2],
      gc9a01_128: [2, 2],
      lcd_1602: [4, 2],
    };
    [fx, fz] = map[model] || [4, 3];
  } else if (compId === 'angled_wedge') {
    fx = p.widthMm !== undefined ? Math.max(0.5, p.widthMm / state.tokens.unitMm) : p.unitsX ?? 3;
    fz = p.depthMm !== undefined ? Math.max(0.5, p.depthMm / state.tokens.unitMm) : p.unitsY ?? 1.5;
  } else if (compId === 'potentiometer' && p.travelMm !== undefined) {
    fx = 1;
    fz = Math.max(2, Math.round((p.travelMm + 14) / state.tokens.unitMm));
  } else if (compId === 'freeform_button') {
    const bw = (p.btnWidth ?? 16) + 5.6;
    const bd = (p.btnDepth ?? 16) + 5.6;
    fx = Math.max(1, Math.round(bw / state.tokens.unitMm));
    fz = Math.max(1, Math.round(bd / state.tokens.unitMm));
  }

  // Swap X/Z span when rotated by 90° or 270°
  const rotSteps = Math.abs(Math.round((cfg?.rotation ?? 0) / 90)) % 2;
  return rotSteps === 1 ? [fz, fx] : [fx, fz];
}

export function getComponentDef(id) {
  if (!state.manifest) return null;
  const builtin = state.manifest.components.find((c) => c.id === id);
  if (builtin) return builtin;
  const custom = state.customStls.find((c) => c.id === id);
  if (custom) {
    return {
      id: custom.id,
      category: 'custom',
      name: custom.name,
      description: `Custom STL (${custom.size[0].toFixed(1)}×${custom.size[2].toFixed(1)}×${custom.size[1].toFixed(1)} mm) auto-centered on snap plate.`,
      footprint: [
        Math.max(1, Math.ceil(custom.size[0] / state.tokens.unitMm)),
        Math.max(1, Math.ceil(custom.size[2] / state.tokens.unitMm)),
      ],
      defaultMode: 'positive',
      defaultColorSlot: 2,
      isCustomStl: true,
      variants: [
        {
          id: 'adapterPlate',
          label: 'Include Snap Adapter Plate',
          type: 'checkbox',
          default: true,
        },
      ],
      params: [
        { id: 'scale', label: 'Scale Factor', type: 'number', default: 1.0, min: 0.1, max: 5, step: 0.1 },
      ],
    };
  }
  return null;
}

export function getFilamentColor(slot) {
  const f = state.filaments.find((item) => item.slot === Number(slot));
  return f ? f.color : '#8899aa';
}

export function resetConfigForComponent(compId) {
  const def = getComponentDef(compId);
  if (!def) return;
  state.activeComponentId = compId;
  const variants = {};
  (def.variants || []).forEach((v) => {
    variants[v.id] = v.default;
  });
  const params = {};
  (def.params || []).forEach((p) => {
    params[p.id] = p.default;
  });

  state.config = {
    mode: def.defaultMode || 'positive',
    rotation: 0,
    tilt: 0,
    zOffset: 0,
    skirtDepth: 3.0,
    colorSlot: def.defaultColorSlot || 1,
    capColorSlot: def.defaultCapColorSlot || 2,
    boolTolerance: 0.2,
    subHoleType: 'none',
    subHoleDia: 4.0,
    subHoleLen: 10.0,
    variants,
    params,
  };
}

// Simple pub/sub event bus
const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
}
export function emit(event, payload) {
  const set = listeners.get(event);
  if (set) set.forEach((fn) => fn(payload));
}
