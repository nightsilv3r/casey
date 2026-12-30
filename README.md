# Casey (v1.4)

**Try it live:** [https://nightsilv3r.github.io/casey/](https://nightsilv3r.github.io/casey/) · **Explore Possibilities:** [https://nightsilv3r.github.io/casey/explore/](https://nightsilv3r.github.io/casey/explore/)

> [!CAUTION]
> Not all hardware elements and tolerances have been physically 3D-printed and fit-tested. Please double-check dimensions and run a quick test print for tight-fitting parts (switches, displays, MCU trays, magnets, and knobs).

**A modular design system for 3D-printing custom cases around off-the-shelf standard hardware components — directly in your browser.**

![Casey Workbench](./assets/casey-workbench.png)

Instead of re-measuring calipers and rebuilding CAD cutouts from scratch every time you start a hardware project, **Casey** treats standard electronics and mechanical parts (Cherry MX switches, EC11 rotary encoders, push buttons, gamepad D-pads, shoulder triggers, freeform buttons, slide potentiometers, OLED/TFT displays, Arduino/ESP32/Pico microcontrollers, USB ports, perfboards, magnets, and screws) like reusable components in a UI design system. Inspired by Figma (components, variants, tokens, auto-layout) and built with a **Material Design 3** workbench, you simply pick a parametric enclosure, snap standard components into place, and export watertight, flat-on-bed **`.stl` parts** in a single `.zip` ready for Bambu Studio, OrcaSlicer, or PrusaSlicer.

No backend. No build step. Runs **100% client-side** as vanilla ES Modules on **GitHub Pages**.

---

## What's New in v1.4

![Casey Explore Possibilities](./assets/casey-explore.gif)

- **[Explore Possibilities (`/explore`)](https://nightsilv3r.github.io/casey/explore/) & Studio Render Overhaul:**
  - Launch **Explore Possibilities** directly from the top bar or via **`/explore`** to browse a full-bleed **10×10 Studio grid of 100 unique procedural designs** (zero repeated templates, 8-way no-adjacent-duplicate host families & palettes) — click any device to open it immediately in Casey as your starting point.
  - Upgraded **Studio Render Mode (`3`)** with 3-point architectural lighting, 4096×4096 soft shadows, procedural **Table** surfaces (**`Oak`**, **`Studio`**, **`Blush`**, **`Slate`**, plus Sci-Fi **`Tron`** cyan neon grid and **`Matrix`** green digital rain), independent **Color Modes** (14 curated studio palettes), smooth turntable **Drift**, **PNG** export (with crisp canvas-native `Shrikhand` Casey branding in Explore), and **`Render All`** inside the **Load** modal to view all your saved projects together on the Studio table.
- **New `Gamepad Case` Host:**
  - Authentic original-size retro controller enclosures (**`SNES` 144×62 mm**, **`NES` 123×53 mm**, **`PSX` 155×95 mm**, **`N64` 160×150 mm**) with **`Scale (%)`**, **`Bottom Shape: Flat | Ergonomic`**, contour-clipped outer/inner side-wall grids, symmetrical side-wall snapping, and movable **Magnet Boss Trays** (`Boss Spread` / `Boss Shift Y` on rectangular/gamepad hosts; `Boss Angle` / `Boss Inset` on Circle/Sphere).
- **New `Shoulder Trigger` & `Freeform Button` Components:**
  - **`Shoulder Trigger`:** Printable **`Single (L1)`** or **`Dual (L1+L2)`** curved/flat shoulder triggers with open-top drop-in `6×6 mm` switch cradles, automatic mating Top Shell trigger lips, and a separate flat-printable **`trigger_divider`** ("Trenner") between L1 & L2.
  - **`Freeform Button`:** Captive 3-piece `6×6 mm` tactile button in **10 shapes** (`circle`, `box`, `pill`, `star`, `heart`, `triangle`, `hexagon`, `octagon`, `diamond`, `plus`) with independent Width/Depth/Cap Height/Corner Radius and full **Material Icon / Emoji / Text** etch & raise support (plus etched `X/A/B/Y` and `△/○/×/□` legends on `Gamepad D-Pad` `4 Buttons`).
- **Embedded Print-Over Magnets (`+0.5 mm` Drop-In Clearance):**
  - Opt-in **`Embedded (Print-Over)`** toggle (OFF by default) on Host Closure magnets, Gridfinity Base magnets, and standalone **`Magnet Pocket`** — seals magnet cavities under a `0.4 mm` (2-layer) print-over bridge roof with full `+0.2 mm` vertical nozzle clearance and wider **`+0.5 mm` Ø** safe drop-in fit so magnets lay in effortlessly mid-print without pressing on the build plate.
- **Sphere Symmetry, Reverse Board & Workbench Quality-of-Life:**
  - Added Sphere-only **`Mirror Top → Bottom`** button to clone all Top Dome elements symmetrically across the equator onto the Bottom Hemisphere, fixed Sphere lower-hemisphere snapping, and expanded the randomizer to generate **Saucer (`32–38%`)**, **Half (`50%`)**, **3/4 Orb (`76–84%`)**, and **Full Sphere (`95–100%`)** pods with bottom-hemisphere & game controls.
  - Added **`Reverse Board`** checkbox on **MCU Tray** (shifts USB housing, auto wall cutout, and external USB snap anchor underneath the PCB), **`⌘/Ctrl + C / V / D`** Copy / Paste / Duplicate, and eliminated coplanar Z-fighting on flush OLED/TFT display bezels.

## What's New in v1.3

- **Native Host `Gridfinity Base` (`42 mm` Spec):**
  - Toggle **`Gridfinity Base`** directly on any **Square Box**, **Circle Box**, **Cube Host**, or cut-off **Sphere Dome** (`Bottom Cut > 0%`) to attach official 3-tier 45° stepped-chamfer Gridfinity feet (`41.5 → 37.2 → 35.6 mm`, `4.75 mm` tall) cleanly onto the underside.
  - Supports **`Gridfinity Holes`** (`6×2 Mag` | `Mag + M3` | `Solid`) with automatic `PARTS_REFERENCE.md` BOM tracking, plus **`Partial Cells`** (starts with complete `42 mm` cells and cleanly clips remainder segments to the exact Square, Circle, or cut-off Dome contour via watertight CSG intersection).
- **3D Point-to-Point CAD Ruler Tool (`Q`) & L-Shaped XY/Z Coordinate Rulers (`R`):**
  - **`Ruler Tool` (`Q`):** Click any two points to measure exact `mm` distances across Hosts, Bottom Parts, and components. Uses 25° sharp CAD feature-edge detection (`EdgesGeometry`) to snap accurately to corners, sharp edges, and grids across **Square, Cube, Circle, and Sphere Dome**.
  - **`Grid Millimeter Ruler` (`R`):** Displays adaptive-color **L-shaped XY/Z coordinate axes** (with full `1U` / `½U` steps on X, Y, and vertical height axes) around every Host surface including **Sphere Dome**, plus live dashed **hover helper lines** projecting from the cursor directly onto the ruler.
- **Sphere Dome Fit & Interior Grids:**
  - Added **`Alignment Lip On: Bottom Part | Top Dome`** (with a matching recessed ring groove on `≤ 50%` flat bottom plates), slimmer `1.2–1.6 mm` alignment lips with **4 generous magnet/screw Auslässe**, face-to-face magnet seating on flat bottom plates, and mirrored boss columns + radial structural ribs on `> 50%` lower bowls.
  - Added full **interior wall, ceiling, and bowl-floor grids** across all 4 Host shapes in Box Mode.
- **Unified `mm` + `U` Scrubbable Value Pills & Viewport Shortcuts:**
  - Standardized all 23 component sliders to `mm` with dual compact editable **`mm` & `U`** pills, **`1/8 U`** slider stepping, and Blender/Figma-style **vertical drag-to-scrub** (`0.1` steps, `Shift` fine, `Alt` coarse, `ns-resize` cursor).
  - Added keyboard navigation: **`WASD` / `Arrow Keys`** pan in screen-aligned steps (`Shift` = 3×, `Alt + Arrows` nudges selected parts), **`1 / 2 / 3`** switch Wireframe / Simple / Studio without shifting your camera, **`Q`** Ruler Tool, **`E`** Toggle Grid, **`R`** Toggle Measure Ruler.

## What's New in v1.2

- **New `Switch` Component, `4 Buttons (ABXY)` Gamepad Mode & Upgraded `Tenting Wedge`:**
  - Added flush panel mounts for **Toggle 6 mm (`MTS-102`)**, **Slide PCB (`SS12D00`)**, **Caliper-Verified 2-Hole Panel Slide Switches (`SS-12F15` 14.75 mm / `10.75 × 6.05 mm` & `23 mm` 19 mm)**, and **KCD1 Snap-In Rockers**.
  - Upgraded **`Gamepad D-Pad`** with **`4 Buttons (ABXY)`** mode (4 separate captive buttons + 4-hole circular cover), **4-Way Arm Icons** (Up/Right/Down/Left radio selector), **Center Style & Icon**, separate **`Cover Filament`**, and **`Switch Height`** (`4.3 / 5.0 / 6.0 mm`).
  - Upgraded **`Tenting Wedge`** with 4 ergonomic profiles (`Linear Ramp`, `Curved Wrist Rest`, `Sculpted Cradle`, `Lipped Stand`), underside silicone-feet/magnet pockets, and hollow-base weight reduction.
- **Physical Print-Tested Fit & `TESTED` Starburst Seal:**
  - Components physically 3D-printed and fit-tested (**Mechanical Key MX**, **MCU Tray**, **Switch**, **Gamepad D-Pad**) now display an Electabuzz Gold **`TESTED`** retro starburst badge in their Detail Sheet header, tracked in [PRINT_TESTS.md](./PRINT_TESTS.md).
  - **MCU Tray:** Flush inside the box floor (zero underside protrusion), datasheet **M-screw bosses** (`Pico M2`, `Nano M1.6/M2`, `ESP32/S3 M2.5`, `Uno R3 M3`), direct **`USB Cutout`** (`Auto`, `USB-C`, `Micro-USB`, `USB-A`, `USB-B`), **`Cable Clearance`** (cable-boot vs. snug Arduino USB), and **`USB Height Offset`** slider.
  - **External USB Port Cover & Auto Thin-Lid Host Screws:** External **`USB Port`** magnetically snaps to an internal MCU Tray's USB axis and cleanly replaces its raw hole with a zero-z-fighting pocket bezel; **Host `Screws` mode** automatically enters through the thinner lid side (Top Deckel or Bottom Plate) into blind self-tapping pillars.
  - **Zero-Sanding Push Buttons & Locking D-Pad Cover:** Calibrated all 6 **Push Button** sizes for FDM shrinkage and added **8 micro crush-ribs + lead-in taper** to the Press-Fit D-Pad cover.
- **Workbench, BOM Export & Guidelines:** Added automatic **`PARTS_REFERENCE.md`** Bill of Materials inside every **`Export Parts .ZIP`**, toggleable **`mm` Grid Ruler** (`1` & `1/2` steps on Top Shell, Bottom Part & Side Walls), **24U / 160 mm** dynamic auto-expanding M3 sliders, **Save / Load** top-down Deckel 3D thumbnails + **Rename** + **Export / Import `.JSON`**, **Clear All** on **`Not Used`**, [GUIDELINES.md](./GUIDELINES.md), Sphere Dome magnet ribs & bulletproof Print Bed flattening, and occlusion/gizmo-aware 3D selection.

## What's New in v1.1

- **Support-Free Flat Faceplates + Etched Panel Grooves:** All surface-mounted components now sit **100% flush (`Y <= 0`)** by default for face-down printing without supports, framed by bold **`1.05 × 0.60 mm` recessed graphic grooves**.
- **Real-World Enclosure Fit Fixes:** Added configurable **`Shell Fit Clearance (mm)`** (default `0.45 mm`), aligned corner magnet/screw bosses cleanly inside the mating lip so lids drop shut smoothly, and added customizable **Outer Screw-Head Counterbore Bools** for M2–M4 closures.
- **Hollow-Skirt & Typewriter Keycaps:** Upgraded MX keycaps to smooth tapered rounded shells with toggleable **Hollow Side Skirt (Support-Free)**, a new vintage **`Typewriter (Round)`** profile, and deeper profile-aware icon/text carving (`1.35–1.85 mm`).
- **New & Expanded Hardware:** Added **`Gamepad D-Pad (4× 6×6)`** (top-down 3-piece assembly with press-fit/screw/glue bezel), expanded **`Push Button`** to all 6 standard sizes (`6×6`, `12×12`, `Ø12`, `Ø16`, `Ø24`, `Ø30` Sanwa arcade), and upgraded **Perfboard** to **`cm` dimensions** with **Round / Disc** support and direct wall perforation.
- **M3 Expressive Workbench Polish:** Added **M3 Expressive Sliders** across all Dimensions & Fit controls, 8 distinct Casey-harmonized category colors, live font preview in Text mode, clicking any 3D Host part opens its Detail Sheet, X-ray placement ghosts for flush components, zero-jump center-anchored Move gizmo dragging, upright Print Bed cap flattening from curved domes/side walls, wrap-around underside/inner grids, Circle tub radial USB snapping, and a **100% packed generative `Surprise Me`** engine.

---

## Core Concepts

- **Parametric `1U` Hardware Grid:** All hosts and snapping align to the mechanical keyboard standard **`1U = 19.05 mm`**, with live **Padding** (cell-to-cell spacing) and **Margin** (outer border) tokens.
- **Core + Skirt Principle:** Precision mechanical CAD zones (`14.0 × 14.0 mm` Cherry MX snap-in sockets, `6 mm` D-shaft knob bores, USB port cutouts, magnet pockets, screw bosses, `2.54 mm` perfboard grids) **never scale or distort** when you resize the enclosure or adjust padding.
- **Dual Add + Cut Architecture:** Components aren't just positive or negative — each part generates both its additive 3D body and its automatic `isHostCutout` boolean cavities, subtracted live from the Host via **Manifold-3D (WASM)** so every exported mesh is watertight.
- **Design Mode vs. Print Bed View:** Design naturally in 3D on the assembled Top Shell & Bottom Tub, then switch to **Print Bed** (`256 × 256 mm`) where every printable body (Top Shell, Bottom Part, detached Keycaps & Knobs) is automatically laid upright and flat at `Z = 0` with optional flip toggles.

---

## Features

### Parametric Enclosures (Hosts)
- **5 Host Shapes:** **Square Box**, **Circle Box**, **Cube Host**, **Sphere Dome** (with configurable `Bottom Cut %` from `0%` full sphere to `50%` half-sphere dome to `75%` low saucer + **`Mirror Top → Bottom`** equatorial symmetry), and **Gamepad Case** (`SNES`, `NES`, `PSX`, `N64` with Flat or Ergonomic bottoms & Scale %).
- **Box Mode (Top Shell + Bottom Part):** Hollow printable enclosures with **`High Walls On: Bottom Tub | Top Shell`** and **`Shell Fit Clearance (mm)`** tuning.
- **Auto-Scaling Closures & Embedded Magnets:** Switch between **Snap Magnets** (`3×2` .. `10×3 mm`, open push-in `+0.2 mm` Ø or **Embedded Print-Over** sealed under a `0.4 mm` bridge with `+0.5 mm` Ø drop-in clearance), **Corner Screws** (`M2`–`M4` with outer counterbores), or **Friction Alignment Lip**, plus movable boss positions and native **`Gridfinity Base`**.
- **Closed Assembly Preview & Wrap-Around Grids:** Host previews show the complete mated Top + Bottom enclosure with live parametric grid overlays across top, side, inner, and underside faces.

### Datasheet-Accurate Hardware Library
- **Inputs:**
  - **Mechanical Key MX** — `14.0 × 14.0 mm` snap-in lip (`1.5 mm` thick) + `15.6 × 15.6 mm` underside clip relief, `1U–3U` widths, **`DSA` / `Cherry` / `Dome` / `Typewriter (Round)`** keycaps with toggleable **Hollow Side Skirt** and real **`4.20 × 1.28 × 4.2 mm` Cherry MX `+` cross stem cavities**.
  - **Rotary Encoder EC11** & **Rotary Potentiometer (Poti)** — `WH148 16mm`, `Alpha 9mm (RV09)`, and `Alpha 24mm` mounts with anti-rotation tab pockets, `Ø7.2 mm` / `3/8"` bushing bores, and printable **Knurled / Smooth / Synth Skirted / Davies Fluted** knobs with carved **`6 mm` D-Shaft** or **T18 Round** bores.
  - **Switch** — Flush panel mounts for **Toggle 6 mm (`MTS-102`)**, **Slide PCB (`SS12D00`)**, **2-Hole Metal-Plate Slide Switches (`SS-12F15` 15 mm & `23 mm` 19 mm with M2 screw holes)**, and **KCD1 Snap-In Rockers**.
  - **Push Button** — All 6 standard maker sizes (`6×6 mm` & `12×12 mm` tactile, `Ø12 mm` PBS-33B, `Ø16 mm` metal/LED, `Ø24 mm` & `Ø30 mm` Sanwa arcade) with FDM-calibrated clearances and optional round/square plungers.
  - **Gamepad D-Pad** — Top-down 3-piece assembly (4× molded `6×6 mm` tactile switch cradles, captive Classic Cross / 8-Way Disc rocker, and flush micro-ribbed Press-Fit / 4× M2 Screw / Glue Header Bezel).
  - **Linear Slide Potentiometer (Fader)**.
- **Output (Displays & LEDs):**
  - **TFT / LCD Display** — `2.8" ILI9341 Touch (ARCELI / MSP2807)`, `2.4" ILI9341`, `1.8" ST7735`, `1.28" Round IPS (GC9A01)`, and `16×2 Character LCD (HD44780)` with exact viewing window cutouts and 4× M3 mounting bores.
  - **0.96" I2C OLED** (with 4× M2 bores) & **5mm LED Bezel + Diffuser Dome**.
- **Electronics:**
  - **MCU Tray** — 8 datasheet-accurate profiles (**Arduino Pro Micro / Nice!Nano**, **Seeed XIAO**, **ESP32-C3 SuperMini**, **Raspberry Pi Pico**, **Arduino / ELEGOO Nano**, **ESP32 DevKit V1 30-Pin**, **ESP32-S3-DevKitC-1**, **ELEGOO / Arduino Uno R3**) with **datasheet M-screw bosses**, **`Align to Wall`** snapping, and **`Auto Wall Cutout`** (which automatically yields to an external **USB Port** cover placed on the outside wall).
  - **Perfboard Grid** — Configurable in **`cm`** (`Rectangle` or `Round / Disc`), toggling between **Stand on Feet** (elevated for solder clearance) and **Flush Cutout** (direct wall perforation with zero added thickness).
- **Connectors, Sensors, Mounting & Layout:**
  - Unified **USB Port** (`USB-C`, `Micro-USB`, `USB-A`, `USB-B`) with magnetic MCU USB-axis snapping, clean wall-cover pocket cutout, configurable outer border, and **Cable Clearance**, plus **Cable Grommet**.
  - **Ultrasonic HC-SR04**, **IR Sensor**, & **Camera Module** (`ESP32-CAM OV2640` with flash LED cutout & PCB cradle, `Raspberry Pi Camera v2/v3` with 4× M2 bosses, and `OV7670` with 4× M3 bosses).
  - **Magnet Pocket**, **Screw Standoff**, **Cable Clip**, **Blank Tile**, & **Tenting Wedge** (4 ergonomic profiles + silicone feet / magnet base pockets + hollow base).
- **3D Icons, Emojis & Text (Etch or Extrude):**
  - Search **382 Google Material Symbols** (or type any Material Symbol name), **208 keyword-searchable Emojis**, or custom **Text** with live font preview across 6 Google Fonts (`Roboto Flex`, `Space Grotesk`, `Roboto Mono`, `Orbitron`, `Press Start 2P`, `Playfair Display`).
  - Place as standalone embossed/etched decals on any case surface, **or etch/extrude directly onto Keycaps and Knobs** with individual filament color slots.

### Workbench & Export

![Casey Print Bed](./assets/casey-printbed.jpg)

- **Interactive 3D Editor:** Click-and-drag placement across Top Shell, Side Walls, and Bottom Tub/Lid with X-ray placement ghosts; center-anchored **3D Move + Rotate Gizmo**; **26-zone CAD ViewCube** (faces, edges, corners + `⟲ ISO ⟳`); smooth screen-space **Panning** (Right-click / Shift+Drag / Middle-click); `Grid` snap resolution (`1`, `1/2`, `1/4`, `1/8`); **M3 Expressive Sliders**; and a **3-Stage Shading Toggle** (**Wire** · **Simple** · **Studio** 3-point lighting with soft shadows & reflections).
- **M3 Expressive Scene Graph:** Independent resizable Standard Side Sheet with segmented expandable groups (**Top Shell**, **Bottom Part**, **Not Used**), drag-and-drop between folders or directly onto the 3D Host, drag-off-host to stash in **Not Used**, non-destructive Host switching, **No Caps** toggle, and per-part visibility.
- **Live Code Tab:** Inspect and live-edit each component's Three.js geometry builder directly in the Detail Sheet.
- **Project Tools:** Generative **`Surprise Me`** engine (100%-packed Square, Circle & Cube designs permuting the 4 canonical Casey filaments), **New Project**, **Undo / Redo** (`⌘Z` / `⌘Y` / `⌘⇧Z`), **Save / Load** to browser `localStorage` with **3D preview thumbnails**, **Clear All** on **`Not Used`**, and **Export Parts .ZIP** with custom project naming and an M3 Linear Progress Indicator.

---

## Running Locally

Because Casey uses native ES Modules and fetches JSON files from `library/`, serve the folder with any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open **[http://localhost:8080](http://localhost:8080)**.

To deploy on **GitHub Pages**, push this repository and enable Pages from the root branch — no build step required.

---

## Project Structure

```text
/
├── index.html                  # Main 4-pane M3 workbench app & dialogs
├── explore/index.html          # Direct /explore entry point into Explore Possibilities
├── styles.css                  # Flat Dark Material Design 3 theme & Casey palette
├── README.md
├── GUIDELINES.md               # Standardized M3 component UI & CAD guidelines
├── PRINT_TESTS.md              # Physical 3D-print fit-test & calibration log
├── assets/
│   ├── casey-explore.gif       # Explore Possibilities & Studio Render showcase GIF
│   ├── casey-workbench.png     # Workbench screenshot
│   └── casey-printbed.jpg      # Print Bed screenshot
├── js/
│   ├── main.js                 # App bootstrap, event bus, undo/redo, storage, randomizer
│   ├── explore-generator.js    # 10×10 unique procedural hardware generator for Explore
│   ├── state.js                # Central reactive state store & footprint helper
│   ├── host-engine.js          # Parametric Square/Circle/Cube/Sphere/Gamepad builders & snapping
│   ├── csg-engine.js           # Manifold-3D (WASM) boolean engine with three-bvh-csg fallback
│   ├── component-factory.js    # Component builder registry & live-code evaluator
│   ├── scene-manager.js        # Main Three.js stage, Studio/Explore renderer, gizmo & ViewCube
│   ├── preview-manager.js      # Detail Sheet live 3D mini-viewport
│   ├── print-layout.js         # Automatic Z=0 Print Bed separation & packing
│   ├── exporter.js             # Direct binary STL encoder & JSZip archive builder
│   └── ui-manager.js           # M3 Nav Rail, Library, Configurator & Scene Graph UI
└── library/
    ├── manifest.json           # Component catalog (categories, variants, params, defaults)
    ├── glyphs.json             # 382 Material Symbols & 208 keyword-searchable Emojis
    ├── startup.json            # Random Design generator rules & bounds
    ├── inputs/builders.js      # MX Key, Rotary Encoder, Tactile Button, Potentiometer
    ├── sensors/builders.js     # HC-SR04 Ultrasonic, IR Sensor
    ├── feedback/builders.js    # 0.96" OLED, TFT/LCD Displays, 5mm LED
    ├── electronics/builders.js # Perfboard, MCU Trays (MCU_PROFILES)
    ├── connectors/builders.js  # Unified USB Port, Cable Grommet
    ├── mounting/builders.js    # Magnet Cutout (Bool), Screw Standoff, Cable Clip
    └── layout/builders.js      # Icon/Emoji/Text tracer & decal, Blank Tile, Wedge
```

---

## How to Add New Entries

### 1. Add a New Component to the Library

Adding a new parametric hardware component takes **4 small steps**:

#### Step 1 — Define the entry in `library/manifest.json`
Add an object to the `"components"` array in `library/manifest.json`:

```json
{
  "id": "toggle_switch",
  "category": "inputs",
  "name": "Toggle Switch (6 mm)",
  "description": "Mini SPDT toggle switch mount with 6.2 mm panel bore.",
  "footprint": [1, 1],
  "defaultMode": "positive",
  "defaultColorSlot": 1,
  "hasCapColor": true,
  "defaultCapColorSlot": 3,
  "variants": [
    {
      "id": "guard",
      "label": "Safety Guard Flip Cover",
      "type": "checkbox",
      "default": false
    }
  ],
  "params": [
    { "id": "boreDia", "label": "Bore Dia (mm)", "type": "number", "default": 6.2, "min": 4, "max": 12, "step": 0.2 }
  ]
}
```

Supported `category` IDs: `inputs`, `sensors`, `feedback` *(Output)*, `electronics`, `connectors`, `mounting`, `layout`.
Supported variant types: `"select"` (dropdown), `"checkbox"` (renders as an M3 pill switch), and `"hidden"`.

#### Step 2 — Write the 3D Geometry Builder
Add a builder function in `library/<category>/builders.js` (e.g. `library/inputs/builders.js`):

```js
export function buildToggleSwitch(cfg, tokens = {}) {
  const r = (cfg.params.boreDia ?? 6.2) / 2;
  const skirtDepth = Math.max(0.5, cfg.skirtDepth ?? 3.0);
  const cutDepth = Math.max(tokens.hostThickness ?? 6, skirtDepth) + 3.0;

  return [
    // Additive bezel ring (printed fused to the Host)
    {
      geometry: makeRing(r + 3.0, r, 2.0 + skirtDepth, -skirtDepth),
      colorSlot: cfg.colorSlot,
      role: 'core',
    },
    // Automatic boolean cutout punched straight through the Host
    {
      geometry: makeCylinder(r, r, cutDepth + 1.5, 24, 0, -cutDepth, 0),
      isHostCutout: true,
      role: 'cutout',
    },
  ];
}
```

**Part object flags:**
- `role: 'core'` — stays fused to the Top Shell / Bottom Part on the Print Bed.
- `role: 'cap'` — automatically detached and laid flat at `Z = 0` on the Print Bed (and hidden by **No Caps**).
- `isHostCutout: true` — subtracted from the Host via Manifold-3D CSG (never rendered as a solid).
- `previewOnly: true` — shown in Design Mode for visual context/selection, excluded from Print Bed & STL exports.

#### Step 3 — Register the Builder in `js/component-factory.js`
Import your builder and add it to the `BUILDERS` map:

```js
import { buildToggleSwitch } from '../library/inputs/builders.js';

const BUILDERS = {
  // ...
  toggle_switch: buildToggleSwitch,
};
```

#### Step 4 — Assign a Material Icon in `js/ui-manager.js`
Add an entry to `COMP_ICONS` at the top of `js/ui-manager.js` (any [Material Symbols Rounded](https://fonts.google.com/icons) name):

```js
const COMP_ICONS = {
  // ...
  toggle_switch: 'toggle_on',
};
```

*(Optional: if your component has dynamic multi-U dimensions like a wide key or display, add its footprint calculation in `getComponentFootprint()` in `js/state.js`.)*

---

### 2. Add a New MCU Board Profile
1. Add its PCB envelope (`+0.4 mm` clearance) and USB port specs to `MCU_PROFILES` in `library/electronics/builders.js`.
2. Add the matching option to `mcu_mount`'s `board` variant in `library/manifest.json`.

Wall alignment and automatic wall USB cutouts will pick up the new board automatically.

---

### 3. Add More Material Icons or Searchable Emojis
Edit `library/glyphs.json`:
- Append any Google Material Symbol ligature name to `"material"`.
- Append `["🔥", "fire flame hot"]` entries to `"emojis"` with space-separated search keywords.

---

## Tech Stack

- **[Three.js](https://threejs.org/)** (`r170`, `OrbitControls`)
- **[manifold-3d](https://github.com/elalish/manifold)** (`v3.0.0` WASM) + **`three-bvh-csg`** fallback
- **[JSZip](https://stuk.github.io/jszip/)** (client-side `.zip` packaging)
- **Material Design 3** design tokens, **Roboto Flex**, **Roboto Mono**, **Shrikhand**, and **Material Symbols Rounded**

---

## License

**Casey** is licensed under **[Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)](./LICENSE)** — © 2026 Steffen Mitschelen (`nightsilv3r`).

- **Attribution required:** Please credit **Steffen Mitschelen** and link to this repository when sharing or adapting Casey.
- **Non-Commercial only:** Commercial use, paid hosting, or selling Casey or derivatives without explicit permission is not permitted.
- **ShareAlike:** Any remixes or adaptations must be shared under the same license.

---

## Support

If Casey saved you time or sparked an idea, you can **[Support Casey on Ko-fi](https://ko-fi.com/steffen69128)** to help fuel late-night prototypes, filament spools, and more open releases. ☕️
