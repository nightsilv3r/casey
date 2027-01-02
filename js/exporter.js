import * as THREE from 'three';
import JSZip from 'jszip';
import { csgUnion, isManifoldActive } from './csg-engine.js';
import { mergeNormalized, normalizeGeometry } from './geometry-utils.js';
import { buildPrintPlateItems } from './print-layout.js';
import { getComponentDef, state } from './state.js';

/**
 * Direct, spec-compliant Binary STL encoder.
 * Computes exact outward face normals from vertex winding and filters out any
 * degenerate zero-area or NaN triangles so slicers (Bambu Studio / OrcaSlicer / PrusaSlicer)
 * always load clean, valid geometry.
 */
function geometryToBinarySTL(geo) {
  const g = normalizeGeometry(geo);
  const pos = g.attributes.position;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  // First pass: collect valid non-degenerate triangles
  const validTris = [];
  for (let i = 0; i < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    if (
      !Number.isFinite(v0.x) || !Number.isFinite(v0.y) || !Number.isFinite(v0.z) ||
      !Number.isFinite(v1.x) || !Number.isFinite(v1.y) || !Number.isFinite(v1.z) ||
      !Number.isFinite(v2.x) || !Number.isFinite(v2.y) || !Number.isFinite(v2.z)
    ) {
      continue;
    }
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    n.crossVectors(e1, e2);
    const len = n.length();
    if (len > 0) {
      n.divideScalar(len);
    } else {
      n.set(0, 0, 1);
    }
    validTris.push(
      n.x, n.y, n.z,
      v0.x, v0.y, v0.z,
      v1.x, v1.y, v1.z,
      v2.x, v2.y, v2.z
    );
  }
  g.dispose();

  const triCount = validTris.length / 12;
  const byteLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = 'Casey Binary STL (mm)';
  for (let i = 0; i < header.length; i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < validTris.length; t += 12) {
    for (let k = 0; k < 12; k++) {
      view.setFloat32(offset, validTris[t + k], true);
      offset += 4;
    }
    view.setUint16(offset, 0, true); // attribute byte count
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Convert a Three.js Y-up BufferGeometry (resting at Y >= 0) to 3D-printing Z-up (resting at Z >= 0).
 */
function toSlicerZUp(geo) {
  const g = geo.clone();
  // Rotate +90° around X: (x, y, z) -> (x, -z, y), so Y=0 becomes Z=0!
  g.rotateX(Math.PI / 2);
  return g;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Export the laid-flat Print Bed layout as a single binary .STL (all parts flat at Z=0, no hovering caps!).
 */
export function exportBinarySTL(sceneManager, filename = 'casey-print-plate.stl') {
  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  const bodyGeos = [];
  for (const item of items) {
    const partGeos = item.parts.map((p) => {
      const zUp = toSlicerZUp(p.geometry);
      p.geometry.dispose();
      return zUp;
    });
    if (partGeos.length === 0) continue;
    // Fuse multi-color subparts of the SAME body (e.g. Deckel + USB bezel) into one watertight solid!
    const bodySolid =
      isManifoldActive() && partGeos.length > 1
        ? csgUnion(partGeos)
        : (() => {
            const m = mergeNormalized(partGeos);
            partGeos.forEach((g) => g.dispose());
            return m;
          })();
    bodyGeos.push(bodySolid);
  }
  if (bodyGeos.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const merged = mergeNormalized(bodyGeos);
  bodyGeos.forEach((g) => g.dispose());

  const buffer = geometryToBinarySTL(merged);
  merged.dispose();

  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, filename);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Generate a clean, human-readable Markdown Bill of Materials & Hardware Reference (`PARTS_REFERENCE.md`)
 * listing all off-the-shelf electronic/mechanical parts, fasteners, enclosure specs, and exported STL files.
 */
function generatePartsReferenceMarkdown(zipFilename, items, stateInstances) {
  const projectName = String(zipFilename || 'casey-project').replace(/\.zip$/i, '');
  const h = state.host || {};
  const activeInsts = (stateInstances || []).filter((i) => i.target !== 'unused');
  const bom = new Map();

  const addBom = (category, part, spec, qty = 1) => {
    const key = `${category}|${part}|${spec}`;
    if (!bom.has(key)) bom.set(key, { category, part, spec, qty: 0 });
    bom.get(key).qty += qty;
  };

  // 1. Enclosure closure hardware (magnets or screws)
  if (h.boxMode && h.showBottomPlate !== false) {
    const conn = h.connectorType || 'magnets';
    if (conn === 'magnets') {
      const m = (h.magnetPreset || '6x3').replace('x', '×');
      addBom('Fasteners', `Neodymium Magnet (${m} mm)`, 'Enclosure corner closure (4× Top Shell + 4× Bottom Part)', 8);
    } else if (conn === 'screws') {
      const sLbl = { m2: 'M2', m2_5: 'M2.5', m3: 'M3', m4: 'M4' }[h.screwPreset || 'm3'] || 'M3';
      const entrySide = (h.wallsOn || 'bottom') === 'bottom' && h.shape !== 'sphere' ? 'Top Deckel' : 'Bottom Plate';
      addBom('Fasteners', `${sLbl} Machine / Self-Tapping Screw`, `Enclosure corner closure (enters from ${entrySide})`, 4);
    }
  }

  // 1b. Host Gridfinity Base hardware (6×2 mm magnets & optional M3 screws)
  if (h.gridfinityBase && (h.gridfinityHoles || 'magnets') !== 'none') {
    const canGf = h.shape !== 'sphere' || (h.sphereHeightPct ?? 50) < 99.5;
    if (canGf) {
      addBom('Fasteners', 'Neodymium Magnet (6×2 mm)', 'Gridfinity Base underside pockets (4 per full cell)', 4);
      if (h.gridfinityHoles === 'magnets_m3') {
        addBom('Fasteners', 'M3 Screw (Gridfinity Base)', 'Gridfinity Base corner mounting holes', 4);
      }
    }
  }

  // 2. Placed electronic & mechanical components
  const mcuNames = {
    pro_micro: { name: 'Arduino Pro Micro / Nice!Nano', spec: '18×33 mm PCB, USB-C / Micro-USB', screw: null },
    xiao: { name: 'Seeed Studio XIAO', spec: '18×21 mm PCB, USB-C', screw: null },
    esp32_c3_mini: { name: 'ESP32-C3 SuperMini', spec: '18×22.5 mm PCB, USB-C', screw: null },
    pico: { name: 'Raspberry Pi Pico / W', spec: '21×51 mm PCB, Micro-USB', screw: 'M2' },
    nano: { name: 'Arduino / ELEGOO Nano', spec: '18×45 mm PCB', screw: 'M1.6 / M2' },
    esp32: { name: 'ESP32 DevKit V1 (30-Pin)', spec: '28.5×51 mm PCB', screw: 'M2.5' },
    esp32_s3: { name: 'ESP32-S3-DevKitC-1', spec: '25.4×63 mm PCB, Dual USB-C', screw: 'M2.5' },
    uno_r3: { name: 'Arduino / ELEGOO Uno R3', spec: '53×69 mm PCB, USB-B', screw: 'M3' },
  };
  const tftNames = {
    ili9341_28: { name: '2.8" ILI9341 TFT Touch Display (MSP2807)', spec: '50×86 mm PCB, 76.08×44 mm M3 pitch, SPI', screw: 'M3' },
    kmrtm28028_spi: { name: '2.8" TFT SPI Display (KMRTM28028-SPI)', spec: '50×86 mm PCB, 76.08×44 mm M3 pitch, SPI', screw: 'M3' },
    ili9341_24: { name: '2.4" ILI9341 TFT Display (MSP2402)', spec: '42.7×77.2 mm PCB, SPI', screw: null },
    st7735_18: { name: '1.8" ST7735 TFT Display (MSP1803)', spec: '34.5×58 mm PCB, 52×28.5 mm M3 pitch, SPI', screw: 'M3' },
    gc9a01_128: { name: '1.28" Round IPS Display (GC9A01)', spec: 'Ø35.4 mm glass, 38×45.8 mm breakout PCB, SPI', screw: null },
    lcd_1602: { name: '16×2 Character LCD (1602A / HD44780)', spec: '80×36 mm PCB, 75×31 mm M2.5 pitch', screw: 'M2.5' },
  };
  const btnNames = {
    tac_6x6: ['6×6 mm Tactile Push Button', 'PCB-mount 4-pin tactile switch'],
    tac_12x12: ['12×12 mm Tactile Push Button', 'PCB-mount 4-pin tactile switch'],
    panel_12: ['Ø12 mm Panel-Mount Push Button (PBS-33B)', 'Threaded Ø12 mm panel mount'],
    panel_16: ['Ø16 mm Panel-Mount Push Button', 'Threaded Ø16 mm metal/LED panel mount'],
    arcade_24: ['Ø24 mm Arcade Push Button (Sanwa OBSF-24)', 'Snap-in Ø24 mm arcade button'],
    arcade_30: ['Ø30 mm Arcade Push Button (Sanwa OBSF-30)', 'Snap-in Ø30 mm arcade button'],
  };
  const swNames = {
    toggle_6mm: { name: 'Mini Toggle Switch (MTS-102)', spec: 'Ø6 mm threaded M6 bushing, SPDT', screws: 0 },
    slide_mini: { name: 'Mini Slide Switch (SS12D00)', spec: '3-pin PCB-mount slide switch', screws: 0 },
    slide_panel_15: { name: 'Panel-Mount Slide Switch (SS-12F15)', spec: '10.6×5.9 mm body, 14.75 mm M2 hole pitch', screws: 2 },
    slide_panel_19: { name: 'Panel-Mount Slide Switch (23 mm / G128)', spec: '14.0×7.0 mm body, 19.0 mm M2 hole pitch', screws: 2 },
    rocker_kcd1: { name: 'Mini Rocker Switch (KCD1)', spec: '19.2×13.0 mm snap-in cutout', screws: 0 },
  };
  const potiNames = {
    wh148_16: 'WH148 16 mm Rotary Potentiometer (M7 bushing, 6 mm shaft)',
    rv09_9: 'Alpha RV09 9 mm Vertical Potentiometer (6 mm shaft)',
    alpha_24: 'Alpha 24 mm Guitar / Synth Potentiometer (3/8" bushing, 6 mm shaft)',
  };
  const camNames = {
    esp32_cam: { name: 'ESP32-CAM Module (OV2640)', spec: '27×40.5 mm PCB + OV2640 lens', screw: null },
    pi_cam_v2: { name: 'Raspberry Pi Camera Module v2 / v3', spec: '25×24 mm PCB, CSI ribbon', screw: 'M2' },
    ov7670: { name: 'OV7670 Camera Breakout Module', spec: '35×35 mm PCB', screw: 'M3' },
  };
  const usbNames = {
    usb_c: 'USB-C Connector / Cable Opening',
    micro: 'Micro-USB Connector / Cable Opening',
    usb_a: 'USB-A Connector / Cable Opening',
    usb_b: 'USB-B Connector / Cable Opening',
  };

  for (const inst of activeInsts) {
    const id = inst.componentId;
    const v = inst.config?.variants || {};
    const p = inst.config?.params || {};

    if (id === 'mx_key') {
      const unitMm = state.tokens?.unitMm || 19.05;
      const wMm = p.keyWidthMm ?? (p.keyUnitsX ?? 1) * unitMm;
      const u = Number((wMm / unitMm).toFixed(2));
      addBom('Inputs', 'Cherry MX / Gateron / Kailh Switch', `14×14 mm snap-in socket (${Number(wMm.toFixed(1))} mm / ${u}U keycap)`, 1);
    } else if (id === 'rotary_encoder') {
      addBom('Inputs', 'EC11 Rotary Encoder', 'M7 bushing, 6 mm D-shaft (with push switch)', 1);
    } else if (id === 'rotary_poti') {
      const m = v.potiModel ?? 'wh148_16';
      addBom('Inputs', potiNames[m] || potiNames.wh148_16, 'Linear / Log rotary potentiometer', 1);
    } else if (id === 'tactile_button') {
      const [name, spec] = btnNames[v.buttonSize ?? 'tac_12x12'] || btnNames.tac_12x12;
      addBom('Inputs', name, spec, 1);
    } else if (id === 'switch_mount') {
      const sw = swNames[v.switchType ?? 'toggle_6mm'] || swNames.toggle_6mm;
      addBom('Inputs', sw.name, sw.spec, 1);
      if (sw.screws > 0) addBom('Fasteners', 'M2 Screw (Panel Slide Switch)', 'Mounts 2-hole metal flange', sw.screws);
    } else if (id === 'gamepad_dpad') {
      const swH = v.switchHeight ?? '5.0';
      const styleLbl = v.dpadStyle === 'buttons_4' ? '4-Button ABXY Cluster' : 'Gamepad D-Pad';
      addBom('Inputs', `6×6×${swH} mm Tactile Push Button`, `4 per ${styleLbl}`, 4);
      if (v.headerFit === 'screws') {
        addBom('Fasteners', 'M2 Screw (Gamepad Header Bezel)', '4 per screw-mount D-Pad / ABXY cover', 4);
      }
    } else if (id === 'potentiometer') {
      addBom('Inputs', `Linear Slide Potentiometer (${p.travelMm ?? 45} mm travel)`, 'Standard fader / slide pot', 1);
    } else if (id === 'shoulder_trigger') {
      const swH = v.switchHeight ?? '5.0';
      const cnt = Number(v.triggerCount ?? 1) === 2 ? 2 : 1;
      addBom('Inputs', `6×6×${swH} mm Tactile Push Button`, cnt === 2 ? 'Dual Shoulder Trigger (L1+L2)' : 'Shoulder Trigger (L1/R1)', cnt);
    } else if (id === 'freeform_button') {
      const swH = v.switchHeight ?? '5.0';
      addBom('Inputs', `6×6×${swH} mm Tactile Push Button`, `Freeform Button (${v.btnShape ?? 'star'})`, 1);
      if (v.headerFit === 'screws') {
        addBom('Fasteners', 'M2 Screw (Freeform Button Bezel)', '2 per screw-mount bezel', 2);
      }
    } else if (id === 'oled_096') {
      addBom('Output', '0.96" I2C OLED Display (SSD1306)', '128×64 px, 4-pin I2C', 1);
      addBom('Fasteners', 'M2 Screw (0.96" OLED)', '4 corner mounting holes', 4);
    } else if (id === 'tft_display') {
      const d = tftNames[v.model ?? 'ili9341_28'] || tftNames.ili9341_28;
      addBom('Output', d.name, d.spec, 1);
      if (d.screw) addBom('Fasteners', `${d.screw} Screw (Display Mount)`, '4 corner mounting holes', 4);
    } else if (id === 'led_bezel') {
      addBom('Output', `${(p.ledDia ?? 5.2).toFixed(1)} mm Through-Hole LED`, 'Standard radial LED', 1);
    } else if (id === 'mcu_mount') {
      const m = mcuNames[v.board ?? 'pro_micro'] || mcuNames.pro_micro;
      addBom('Electronics', m.name, m.spec, 1);
      if (m.screw && (v.mountingHoles ?? true)) {
        addBom('Fasteners', `${m.screw} Screw (${m.name})`, '4 PCB standoff bosses', 4);
      }
    } else if (id === 'perfboard') {
      const wMm = p.widthMm ?? (p.widthCm ?? 3) * 10;
      const hMm = p.heightMm ?? (p.heightCm ?? 2) * 10;
      const shape = v.shape === 'round' ? `Round Ø${wMm} mm` : `${wMm}×${hMm} mm`;
      addBom('Electronics', `Perfboard / Solder Matrix (${p.pitchMm ?? 2.54} mm pitch)`, shape, 1);
    } else if (id === 'battery_compartment') {
      const bw = p.batteryWidth ?? 30;
      const bl = p.batteryLength ?? 50;
      const bh = p.batteryHeight ?? 8;
      addBom('Electronics', `Battery (${bw}×${bl}×${bh} mm)`, 'Adjustable 4-wall Battery Bay', 1);
    } else if (id === 'camera_module') {
      const c = camNames[v.model ?? 'esp32_cam'] || camNames.esp32_cam;
      addBom('Sensors', c.name, c.spec, 1);
      if (c.screw) addBom('Fasteners', `${c.screw} Screw (${c.name})`, '4 PCB mounting bosses', 4);
    } else if (id === 'ultrasonic_hcsr04') {
      addBom('Sensors', 'HC-SR04 Ultrasonic Distance Sensor', 'Dual Ø16 mm transducers, 26 mm pitch', 1);
    } else if (id === 'ir_sensor') {
      addBom('Sensors', 'IR Receiver / Obstacle Sensor Module', 'Infrared diode / photodiode window', 1);
    } else if (id === 'usb_port') {
      const std = v.standard ?? 'usb_c';
      addBom('Connectors', usbNames[std] || usbNames.usb_c, v.cableBootClearance !== false ? 'Cable-boot clearance' : 'Tight connector fit', 1);
    } else if (id === 'magnet_pocket') {
      const m = (v.preset || '6x3').replace('x', '×');
      addBom('Fasteners', `Neodymium Magnet (${m} mm)`, 'Manual magnet pocket', 1);
    } else if (id === 'screw_standoff') {
      addBom('Fasteners', `M${p.screwDia ?? 3} Mounting Screw`, `Standoff height ${p.height ?? 6} mm`, 1);
    } else if (id === 'angled_wedge') {
      const base = v.baseHardware || 'none';
      if (base === 'magnets') addBom('Fasteners', 'Neodymium Magnet (6×3 mm)', 'Tenting Wedge base pockets', 4);
      if (base === 'rubber_feet') addBom('Fasteners', 'Ø8×2 mm Silicone Bumper Foot', 'Tenting Wedge underside pockets', 4);
    } else if (!['icon_decal', 'blank_tile', 'cable_clip', 'cable_grommet'].includes(id)) {
      const def = getComponentDef(id);
      addBom('Other', def ? def.name : id, def?.description || '', 1);
    }
  }

  const shapeLabels = {
    square: 'Square Box',
    circle: 'Circle Box',
    cube: 'Cube Host',
    sphere: 'Sphere Dome',
    gamepad: `Gamepad Case (${(h.gamepadStyle || 'snes').toUpperCase()})`,
  };
  const hostDimTxt =
    h.shape === 'cube'
      ? `${h.cols}×${h.rows}×${h.heightU ?? 3}U`
      : h.shape === 'square'
      ? `${h.cols}×${h.rows}U`
      : h.shape === 'gamepad'
      ? `${
          (h.gamepadStyle || 'snes') === 'gameboy'
            ? `${h.gamepadScaleX ?? h.gamepadScale ?? 100}%×${h.gamepadScaleY ?? h.gamepadScale ?? 100}%`
            : `${h.gamepadScale ?? 100}%`
        } · ${(h.gamepadBottom || 'flat') === 'ergonomic' ? 'Ergonomic' : 'Flat'} Bottom`
      : `Ø${h.diameterU ?? 5}U`;

  const lines = [
    `# ${projectName} — Parts & Hardware Reference`,
    '',
    `> Generated by **Casey** on ${new Date().toISOString().slice(0, 10)}`,
    '',
    '## Enclosure Summary',
    '',
    `- **Host:** ${shapeLabels[h.shape] || h.shape} (${hostDimTxt})${h.boxMode ? ` · Box Mode (Depth ${h.depth} mm, Wall ${h.wall} mm, Fit Clearance ${h.lidClearance ?? 0.45} mm)` : ` · Flat Plate (${h.thickness} mm)`}`,
    `- **Grid Unit:** \`1U = ${state.tokens.unitMm} mm\` · Padding \`${state.tokens.gapMm} mm\` · Margin \`${state.tokens.marginMm} mm\``,
    `- **Filament Palette:** ${(state.filaments || []).map((f) => `S${f.slot} \`${f.color}\``).join(' · ')}`,
    '',
    '## Electronic & Hardware Bill of Materials (BOM)',
    '',
  ];

  const bomList = Array.from(bom.values()).sort((a, b) => a.category.localeCompare(b.category) || a.part.localeCompare(b.part));
  if (bomList.length === 0) {
    lines.push('_No off-the-shelf electronic or fastener components placed in this design._');
  } else {
    lines.push('| Qty | Category | Component | Notes / Spec |');
    lines.push('| ---: | :--- | :--- | :--- |');
    for (const row of bomList) {
      lines.push(`| **${row.qty}×** | ${row.category} | ${row.part} | ${row.spec} |`);
    }
  }

  lines.push('', '## Included 3D-Printable `.STL` Files', '');
  lines.push('| File | Part | Dimensions (W × D × H mm) |');
  lines.push('| :--- | :--- | :--- |');
  for (const item of items) {
    const [w, ht, d] = item.size || [0, 0, 0];
    lines.push(`| \`${item.slug}.stl\` | ${item.name} | ${w.toFixed(1)} × ${d.toFixed(1)} × ${ht.toFixed(1)} mm |`);
  }
  lines.push('', '_All `.stl` files are oriented Z-up and flat at `Z = 0` for direct import into Bambu Studio, OrcaSlicer, or PrusaSlicer._', '');

  // Complete Element Settings for 1:1 Reproduction
  const activeInstances = (stateInstances || []).filter((i) => i.target !== 'unused');
  lines.push('---', '', '## Complete Element Settings (Reproduction Reference)', '');

  // Full Host Settings Table
  lines.push('### Host Enclosure Settings', '');
  lines.push('| Setting | Value |');
  lines.push('| :--- | :--- |');
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined || v === null) continue;
    const valStr = typeof v === 'object' ? JSON.stringify(v) : String(v);
    lines.push(`| \`${k}\` | \`${valStr}\` |`);
  }
  lines.push('');

  // Full Per-Element Settings
  lines.push(`### Placed Elements (${activeInstances.length})`, '');
  if (activeInstances.length === 0) {
    lines.push('_No elements placed._', '');
  } else {
    activeInstances.forEach((inst, idx) => {
      const cfg = inst.config || {};
      const pos = (inst.position || [0, 0, 0]).map((n) => Number(n).toFixed(2)).join(', ');
      const norm = (inst.normal || [0, 1, 0]).map((n) => Number(n).toFixed(3)).join(', ');
      const targetLabel = inst.target === 'bottom' ? 'Bottom Part' : 'Top Shell';
      lines.push(`#### ${idx + 1}. ${inst.name || inst.componentId} (\`${inst.componentId}\`)`);
      lines.push(`- **Target:** ${targetLabel} · **Position:** \`[${pos}] mm\` · **Normal:** \`[${norm}]\``);
      lines.push(
        `- **Placement:** Mode \`${cfg.mode || 'positive'}\` · Rotation \`${cfg.rotation ?? 0}°\` · Tilt \`${cfg.tilt ?? 0}°\` · Z-Offset \`${cfg.zOffset ?? 0} mm\` · Skirt \`${cfg.skirtDepth ?? 3.0} mm\``
      );
      const slotBits = [`Body S${cfg.colorSlot ?? 1}`];
      if (cfg.capColorSlot != null) slotBits.push(`Cap S${cfg.capColorSlot}`);
      if (cfg.coverColorSlot != null) slotBits.push(`Cover S${cfg.coverColorSlot}`);
      lines.push(`- **Filaments:** ${slotBits.join(' · ')}`);

      const variants = cfg.variants || {};
      const varEntries = Object.entries(variants).filter(([, v]) => v !== undefined && v !== null && v !== '');
      if (varEntries.length > 0) {
        const varStr = varEntries
          .map(([k, v]) => `\`${k}=${typeof v === 'object' ? JSON.stringify(v) : v}\``)
          .join(', ');
        lines.push(`- **Variants:** ${varStr}`);
      }

      const params = cfg.params || {};
      const paramEntries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null);
      if (paramEntries.length > 0) {
        const paramStr = paramEntries
          .map(([k, v]) => `\`${k}=${typeof v === 'object' ? JSON.stringify(v) : v}\``)
          .join(', ');
        lines.push(`- **Dimensions & Fit:** ${paramStr}`);
      }
      lines.push('');
    });
  }

  // Exact Importable Casey Project JSON Snapshot (re-importable via Load -> Import .JSON)
  const snapshot = {
    format: 'casey-projects',
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: [
      {
        name: projectName,
        savedAt: new Date().toISOString(),
        host: h,
        tokens: state.tokens,
        filaments: state.filaments,
        instances: activeInstances,
      },
    ],
  };
  lines.push(
    '<details>',
    '<summary><strong>Reproducible Casey Project JSON</strong> (save as <code>.json</code> and import via <strong>Load → Import .JSON</strong>)</summary>',
    '',
    '```json',
    JSON.stringify(snapshot, null, 2),
    '```',
    '',
    '</details>',
    ''
  );

  return lines.join('\n');
}

/**
 * Export all printable parts separately collected into a single .ZIP archive:
 *  - Root of ZIP: every independent printable body (top-shell.stl, bottom-part.stl, cap-1-mx-key.stl, ...)
 *    plus PARTS_REFERENCE.md (auto-generated electronic/hardware Bill of Materials!)
 *  - separate-elements/: every individual placed element exported standalone & flat at Z = 0
 */
export async function exportSeparateSTLsZip(
  sceneManager,
  filename = 'casey-parts-stl.zip',
  onProgress = null
) {
  const report = (percent, label, detail = '') => {
    if (typeof onProgress === 'function') {
      onProgress({ percent: Math.max(0, Math.min(100, Math.round(percent))), label, detail });
    }
  };

  report(4, 'Laying out flat print bed…', 'Computing Z=0 orientations for Top Shell, Bottom & Caps');
  await nextFrame();

  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  if (items.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const zip = new JSZip();
  const stateInstances = sceneManager.getStateInstances();
  const totalSteps = Math.max(1, items.length + stateInstances.length);
  let completedSteps = 0;

  const writeFlatStl = (path, geos) => {
    const merged =
      isManifoldActive() && geos.length > 1
        ? csgUnion(geos)
        : (() => {
            const m = mergeNormalized(geos);
            geos.forEach((g) => g.dispose());
            return m;
          })();
    merged.computeBoundingBox();
    const c = new THREE.Vector3();
    merged.boundingBox.getCenter(c);
    merged.translate(-c.x, -c.y, -merged.boundingBox.min.z);
    const bytes = geometryToBinarySTL(merged);
    merged.dispose();
    zip.file(path, bytes);
  };

  // 1. All independent printable bodies (ready to drop into slicer without duplicates)
  for (const item of items) {
    const fileName = `${item.slug}.stl`;
    const pct = 10 + (completedSteps / totalSteps) * 62;
    report(pct, `Encoding ${fileName}…`, `Watertight manifold body (${completedSteps + 1}/${totalSteps})`);
    await nextFrame();

    const geos = item.parts.map((p) => {
      const zUp = toSlicerZUp(p.geometry);
      p.geometry.dispose();
      return zUp;
    });
    writeFlatStl(fileName, geos);
    completedSteps++;
  }

  // 2. Also export each placed element standalone inside separate-elements/
  let elemIdx = 1;
  for (const inst of stateInstances) {
    const group = sceneManager.instanceMeshes.get(inst.id);
    if (!group) {
      completedSteps++;
      continue;
    }
    const slug = String(inst.componentId || 'element').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const pad = String(elemIdx).padStart(2, '0');
    const relPath = `separate-elements/${pad}-${slug}.stl`;
    const pct = 10 + (completedSteps / totalSteps) * 62;
    report(pct, `Encoding ${pad}-${slug}.stl…`, `Standalone element (${completedSteps + 1}/${totalSteps})`);
    await nextFrame();

    const geos = [];
    group.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      if (obj.userData.previewOnly || obj.userData.isBool) return;
      obj.updateWorldMatrix(true, false);
      const g = normalizeGeometry(obj.geometry);
      g.applyMatrix4(obj.matrixWorld);
      const zUp = toSlicerZUp(g);
      g.dispose();
      geos.push(zUp);
    });
    if (geos.length > 0) {
      elemIdx++;
      writeFlatStl(relPath, geos);
    }
    completedSteps++;
  }

  // 3. Include auto-generated Electronic & Hardware Bill of Materials (PARTS_REFERENCE.md)
  zip.file('PARTS_REFERENCE.md', generatePartsReferenceMarkdown(filename, items, stateInstances));

  report(74, 'Compressing .ZIP archive…', `Packaging ${filename}`);
  await nextFrame();

  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      const zipPct = 74 + (meta.percent / 100) * 24;
      report(
        zipPct,
        'Compressing .ZIP archive…',
        meta.currentFile ? `Deflating ${meta.currentFile}` : `Packaging ${filename}`
      );
    }
  );

  report(100, 'Export complete!', `${filename} (${(blob.size / 1024).toFixed(0)} KB)`);
  triggerDownload(blob, filename);
}

/**
 * Build a 3MF <mesh> XML block from a non-indexed BufferGeometry.
 */
function geometryTo3mfMeshXml(geo) {
  const pos = geo.attributes.position;
  const vertMap = new Map();
  const vertices = [];
  const triangles = [];

  const getVertIndex = (x, y, z) => {
    const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = vertices.length;
      vertMap.set(key, idx);
      vertices.push(`          <vertex x="${x.toFixed(4)}" y="${y.toFixed(4)}" z="${z.toFixed(4)}" />`);
    }
    return idx;
  };

  for (let i = 0; i < pos.count; i += 3) {
    const v1 = getVertIndex(pos.getX(i), pos.getY(i), pos.getZ(i));
    const v2 = getVertIndex(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
    const v3 = getVertIndex(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    if (v1 !== v2 && v2 !== v3 && v3 !== v1) {
      triangles.push(`          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`);
    }
  }

  return `        <mesh>
          <vertices>
${vertices.join('\n')}
          </vertices>
          <triangles>
${triangles.join('\n')}
          </triangles>
        </mesh>`;
}

/**
 * Export the laid-flat Print Bed layout as a multi-color, multi-part .3MF archive
 * (each independent body + filament color slot as its own named 3MF object, resting flat on Z=0).
 */
export async function exportMultiColor3MF(sceneManager, filename = 'casey-print-plate.3mf') {
  const items = buildPrintPlateItems(sceneManager, state.printOptions);
  if (items.length === 0) {
    throw new Error('Nothing printable in scene.');
  }

  const baseMaterialsXml = state.filaments
    .map((f) => {
      const hex = f.color.toUpperCase();
      return `      <base name="${escapeXml(f.name)}" displaycolor="${hex}FF" />`;
    })
    .join('\n');

  const objectsXml = [];
  const buildItemsXml = [];
  let objectId = 2; // ID 1 is basematerials

  for (const item of items) {
    for (const part of item.parts) {
      const zUp = toSlicerZUp(part.geometry);
      part.geometry.dispose();

      const filament = state.filaments.find((f) => f.slot === part.colorSlot) || {
        slot: part.colorSlot,
        name: `Filament ${part.colorSlot}`,
      };
      const pindex = Math.max(0, state.filaments.findIndex((f) => f.slot === part.colorSlot));
      const meshXml = geometryTo3mfMeshXml(zUp);
      zUp.dispose();

      objectsXml.push(
        `    <object id="${objectId}" name="${escapeXml(item.name)} (Slot ${part.colorSlot} - ${escapeXml(filament.name)})" type="model" pid="1" pindex="${pindex}">
${meshXml}
    </object>`
      );
      buildItemsXml.push(`    <item objectid="${objectId}" />`);
      objectId++;
    }
  }

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">Casey Hardware Design System</metadata>
  <resources>
    <basematerials id="1">
${baseMaterialsXml}
    </basematerials>
${objectsXml.join('\n')}
  </resources>
  <build>
${buildItemsXml.join('\n')}
  </build>
</model>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', relsXml);
  zip.file('3D/3dmodel.model', modelXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  triggerDownload(blob, filename);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
