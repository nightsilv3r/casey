# Casey — Exhaustive Design, Engineering & Print-Test Progress Log

> **Project:** Casey (`v1.0` → `v1.2`) — Browser-Based Modular 3D Hardware Design System  
> **Repository:** `git@github.com:nightsilv3r/casey.git` · **Live:** `https://nightsilv3r.github.io/casey/`  
> **Architecture:** 100% client-side, zero-build Vanilla ES Modules · Three.js + Manifold-3D (WASM) + JSZip · Material Design 3 Workbench  
> **Timeline Covered:** December 26–28, 2026 (`77e6977` → `9062068`)

---

## 1. Conceptual Framing & Aesthetic Critique

Our session began with a critical design review of the live Casey prototype from the perspective of an industrial/interaction design committee, contextualized around a background in **Interaction Design (Master's)** and **Philosophy of Technology (PhD)** — including how Casey functions as a flagship research-through-design artifact for an academic professorship portfolio.

### Core Thesis of Casey
- **Parametric Hardware as a Design System:** Translates UI design-system concepts (Figma components, variants, tokens, auto-layout, constraints) directly into physical 3D-printable CAD.
- **Core + Skirt Principle:** Precision mechanical tolerances (`14.0 × 14.0 mm` Cherry MX snap-in lips, `6 mm` shaft bores, `2.54 mm` perfboard pitch, USB cutouts, M-screw bosses) never scale or distort when the user resizes an enclosure or changes spacing tokens.
- **Dual Additive + Subtractive Architecture:** Every component emits both printable positive geometry (`core`, `cap`) and automatic `isHostCutout` cavities subtracted live from the Host via watertight **Manifold-3D (WASM)** CSG.
- **Zero-Barrier Fabrication:** Runs entirely client-side on GitHub Pages with no account, backend, or CAD install — outputting flat-at-`Z = 0` binary `.STL` parts + a hardware Bill of Materials in a single `.ZIP`.

---

## 2. Visual Identity & Material Design 3 System

We unified Casey's visual language around a cohesive **Flat Dark Material Design 3** theme derived directly from Casey's anime reference palette:

- **Surface Ladder (Cap Brim Charcoal):** `#0e1111` → `#131717` → `#1b2121` → `#222929` → `#2b3434` → `#364040`, paired with **Mint Chalk** (`#e8efe8`) typography and **Berry Crimson** (`#6f2a45` / `#e07a9f`) scrollbars.
- **4 Canonical Filaments (`S1–S4`):** **Electabuzz Gold** (`#ecc726`), **Mint Chalk** (`#d8e4d8`), **Sneaker Berry** (`#7c2e4d`), and **Cap Charcoal** (`#384241`). Startup and `Surprise Me` always use these 4 exact filaments (permuting which slot gets which color with guaranteed contrast), while **`New Project`** preserves the current session's filament assignment.
- **8 Distinct Category Hues (`.cat-*`):** Hosts `#ecc726`, Inputs `#c4a8e6`, Sensors `#8fd9be`, Output `#f5a673`, Boards `#aed97e`, Ports `#e887ab`, Mount `#8cc2e8`, Layout `#dce8dc`.
- **Standardized Component UI ([GUIDELINES.md](./GUIDELINES.md)):**
  - Formalized naming (2–3 word Title Case titles, `Label (unit)` parameters), 3-card Detail Sheet anatomy (`Variants & Options` → `Dimensions & Fit` → `Placement & Filament`), contextual `showWhen` visibility rules, and auto M3 Segmented Buttons for 2–3 concise choices.
  - Replaced plain numeric inputs with **M3 Expressive Sliders** (`_createM3SliderRow`), upgraded to **dynamic auto-expanding ranges** so typing beyond a slider's default min/max expands its live track range automatically.
  - Added **M3 trailing clear (`close`) buttons** on catalog search and Icon/Emoji/Text search fields, and replaced preset text word chips with a **live Font Preview** defaulting to `"Text"`.
- **Verification Seal & Community Support:**
  - Added an **oldschool 14-prong oval Electabuzz Gold `TESTED` starburst sticker** (`60 × 29 px`) in the Detail Sheet header for physically print-tested components (`printTested: true`).
  - Replaced Buy Me a Coffee with a bottom-left Navigation Rail **`Tip Jar`** utility link (`36 × 36` transparent Ko-fi mug + Berry heart below a centered M3 divider) pointing to `https://ko-fi.com/steffen69128`, after discussing German employment/Nebentätigkeit and PayPal privacy considerations.
  - Clicking the **Casey** logo opens the live `README.md` Welcome / Release Notes popup with `cache: 'no-cache'` revalidation.

---

## 3. Physical 3D-Printing Iterations & Caliper-Driven Engineering

A defining theme of this session was closing the loop between **real-world FDM 3D test prints** and **parametric CAD geometry** (tracked permanently in [PRINT_TESTS.md](./PRINT_TESTS.md)):

### 3.1 Support-Free Flush Faceplates + Bold Etched Grooves
- **Observation:** Raised frames looked good on screen, but printing lids face-down without supports required a completely flat top surface (`Y <= 0`).
- **Engineering Fix:** Defaulted all surface-mounted components to `bezelHeight = 0` (sinking hardware frames flush into the Host plate) while carving bold **`1.05 × 0.60 mm` recessed graphic grooves** (`makeRectGroove`, `makeCircleGroove`, `makePillGroove`) into the faceplate so visual framing survives support-free face-down printing.

### 3.2 Enclosure Mating Fit, Corner Bosses & Auto Thin-Lid Screws
- **Observation 1:** Test-printed box outer dimensions were exact, but lids wouldn't close because corner magnet/screw bosses protruded `+0.5 mm` past the alignment lip and lacked real-world mating clearance.
- **Fix 1:** Added configurable **`Shell Fit Clearance (mm)`** (`host.lidClearance`, default `0.45 mm`), inset corner bosses strictly inside the lip (`width/2 - wall - clearance - bossOuterR`), and raised default Host max sizes to **`24U`** / **`160 mm` depth**.
- **Observation 2:** Host `Screws` mode didn't immediately rebuild on click (caused by a `ReferenceError: addSwitch is not defined` typo in `ui-manager.js`) and always cut from the bottom even when `High Walls On = Bottom Tub`.
- **Fix 2:** Fixed `addSwitch` → `addCheckbox`, added customizable **Screw Head Counterbore** diameter/depth sliders, and implemented **auto thin-lid screw direction**:
  - `High Walls On = Bottom Tub` → screws enter from **TOP of Deckel** (clearance through-bore + top counterbore) into blind Bottom Tub pilot holes.
  - `High Walls On = Top Shell` (and **Sphere Dome**) → screws enter from **BOTTOM plate** into blind Top Shell pilot holes.
- **Observation 3:** On **Sphere Dome**, small `3×2` / `4×2` magnet bosses floated away from the curved wall.
- **Fix 3:** Extended bosses up into the inner dome ceiling and added **radial structural ribs** above the alignment-lip zone (`y >= domeFloorY + 2.8`) fusing every boss solidly into the dome wall.

### 3.3 Mechanical Key MX & Keycaps — `VERIFIED`
- **Observation:** Cherry MX sockets printed with `0.05 mm` clearance snapped switches in cleanly; keycaps lacked optional side skirts and needed deeper icon carving + a vintage typewriter option.
- **Fixes:** Locked socket clearance to `0.05 mm` (removed redundant FDM Tolerance UI control), upgraded keycaps to smooth `makeTaperedRoundedBox()` shells with toggleable **`Hollow Skirt`**, added **`Typewriter (Round)`** profile, and deepened profile-aware icon/text carving (`1.35–1.85 mm`).

### 3.4 Push Buttons (`tactile_button`)
- **Observation:** Expanded from a single tactile button to all 6 standard maker sizes (`6×6`, `12×12`, `Ø12`, `Ø16`, `Ø24`, `Ø30` Sanwa arcade), defaulting to **no cap**. Physical test print of small tactile buttons was **extremely tight and required sanding** at `+0.2 mm` (`6.2 mm` pocket).
- **Fix:** Calibrated all 6 sizes for zero-sanding FDM push-fit: `6.55 mm` (`Ø4.3 mm` stem), `12.55 mm`, `Ø12.6 mm`, `Ø16.6 mm`, `Ø24.5 mm`, and `Ø30.5 mm`.

### 3.5 Gamepad D-Pad & `4 Buttons (ABXY)` — `VERIFIED`
- **Design Evolution:** Built a top-down 3-piece assembly: (1) Host well with 4× molded `6×6 mm` tactile switch cradles, (2) captive rocker Cross / 8-Way Disc, and (3) flush circular Header Bezel (`Press-Fit` / `M2 Screws` / `Glue`), separated via `capGroup` on the Print Bed.
- **Print Test 1:** Press-fit cover fit exact to size but fell back out → tightened radial clearance to `0.06 mm`, added a `0.08 mm` bottom lead-in taper, and added **8 internal micro crush-ribs** (`0.18–0.20 mm` radial).
- **Print Test 2:** With tactile switches installed, the D-Pad ground plate sat right at cover height (~2 mm too high) → recalculated the full vertical stack-up, added **`Switch Height`** (`4.3` | `5.0` | `6.0 mm`), deepened pockets to `-10.8 mm` (with `2.2 mm` cover headroom), opened switch cradles to `6.55 × 6.55 mm`, and flattened the D-Pad underside for clean Print Bed printing.
- **Customization & `4 Buttons (ABXY)` Mode:** Added `Cap Height (2–12 mm)`, `Arm Markings` (`None`, `Arrows`, `NES Ridges`, `Dots`, **`Icons (4-Way)`** with Up/Right/Down/Left radio selector), `Center Style` (`Dimple`, `Flat`, `Ring`), `Center Icon`, separate **`Cover Filament`**, and **`4 Buttons (ABXY)`** mode (4 separate captive buttons + 4-hole circular cover).
- **Print Test 3:** Confirmed physical fit & click action → marked **`VERIFIED`**.

### 3.6 Panel Slide Switch (`switch_mount`) — `VERIFIED`
- **Research & Caliper Calibration:** Added `Switch` (`Toggle 6 mm MTS-102`, `Slide PCB SS12D00`, `Slide Panel 15 mm SS-12F15`, `Slide Panel 19 mm`, `Rocker KCD1`).
- **Print Test & Exact Measurements:** Initial `+0.55 mm` (`11.15 × 6.55 mm`) cutout was too loose on the smooth-sided switch body. Exact caliper readings (**`10.6 × 5.9 mm`** body, **`17.5 mm`** outer / **`12.0 mm`** inner hole span → **`14.75 mm`** center pitch) yielded a snug **`10.75 × 6.05 mm`** (`+0.15 mm`) cutout, `Ø2.2 mm` M2 holes at **`14.75 mm`** pitch through full solid wall thickness, and a compact **`21.6 × 9.6 mm`** etched border.
- **Re-Test:** Physical fit confirmed → marked **`VERIFIED`**.

### 3.7 MCU Tray (`mcu_mount`) & External USB Port Cover — `VERIFIED`
- **Print Test:** Board cradle fit worked **extremely well**! Three real-world improvements followed directly from the print:
  1. **Zero Underside Protrusion:** Replaced the `3.0 mm` underside skirt (which poked `0.6 mm` through the `2.4 mm` box floor) with a `0.4 mm` internal floor overlap (`Y = -0.4 .. 1.6 mm`).
  2. **Datasheet M-Screw Bosses:** Added toggleable **`Screw Holes`** with self-tapping pilot bosses for **Pico (M2)**, **Nano (M1.6/M2)**, **ESP32 / ESP32-S3 (M2.5)**, and **Uno R3 (asymmetric M3)**.
  3. **Direct USB Cutout Controls + External `USB Port` Cover:** Added **`USB Cutout`** (`Auto`, `USB-C`, `Micro-USB`, `USB-A`, `USB-B`), **`Cable Clearance`** (cable-boot vs. snug Arduino USB port), and **`USB Height Offset`** slider; plus placing an external **`USB Port`** on the outside wall **magnetically snaps** to the MCU's USB axis, suppresses the raw rectangular hole, and cuts a shallow pocket behind the bezel to eliminate coplanar z-fighting.

---

## 4. Hardware Library Additions & Upgrades

Beyond the print-tested core components above, we expanded the parametric library across categories:
- **Camera Module (`camera_module`):** `ESP32-CAM (OV2640)` with flash LED cutout & PCB cradle, `Raspberry Pi Camera v2/v3` (4× M2 bosses), and `OV7670` (4× M3 bosses).
- **Rotary Potentiometer (`rotary_poti`):** `16 mm` (WH148), `9 mm` (RV09), and `24 mm` (Alpha) mounts with anti-rotation tab holes and `Synth Skirted`, `Davies Fluted`, & `Smooth` pointer knobs (`6 mm` T18 / D-shaft bores).
- **Perfboard Grid (`perfboard`):** Switched to **`cm` dimensions**, added **`Rectangle | Round`** shape toggle, and fixed **`Flush Cutout`** mode to perforate the existing wall directly with zero added thickness.
- **Tenting Wedge (`angled_wedge`):** Expanded to 4 ergonomic profiles (`Linear Ramp`, `Curved Wrist Rest`, `Sculpted Cradle`, `Lipped Stand`), underside `Silicone Feet` / `6×3 Magnets` pockets, and `Hollow Base`.

---

## 5. 3D Workbench, Rendering & UX Engineering

- **3-Stage Shading & Grids:** `Wire` | `Simple` | `Studio` (toned-down 3-point lighting, `ACESFilmicToneMapping`, `RoomEnvironment`, shadow catcher). Fixed `gridOverlayGroup.visible` so grids remain visible in **Studio** and **Wireframe** modes, wrapped grids around undersides & Sphere Dome interiors, and added a toggleable **`mm` Grid Ruler** (hidden by default; `1` & `1/2` steps on Top Shell, Bottom Part & Side Walls).
- **Selection & Gizmo Precision:**
  - Fixed Move gizmo cursor-jump via tangent-plane grab offset (`_beginInstanceDrag`).
  - Matched the rotator grab knob to the Sneaker Berry ring color (`#b83b6a`), tightened the invisible rotate hit-torus, and added click-through fallback (`_gizmoFallbackInstId`) so adjacent 1U elements are never blocked by the active gizmo.
  - Added `_pickVisibleInstanceAtPointer()` with solid `rawHostCollider` occlusion and front-facing surface-normal rejection (`toCam.dot(instNormal) > -0.15`) so clicks never shoot through cutout holes or pick back-wall elements.
  - Clicking any 3D Host part both focuses the camera and opens the Host in the Detail Sheet.
  - Enabled X-ray placement ghosts (`depthTest: false` + wireframe edges) so flush `Y <= 0` elements like displays are visible before clicking.
- **Bulletproof Print Bed Layout:**
  - `cloneUprightCapGeo()` strips both curved-dome / side-wall normals and manual `Tilt (°)` so every detached cap/knob/bezel lands flat at `Z = 0`.
  - Auto-flips `> 50%` Sphere Dome lower bowls onto their flat equator rim, and wraps curved-Dome `csgUnion()` with cloned backups + `NaN`/empty-box guards falling back to `mergeNormalized()`.
  - Fixed Circle Box Bottom Tub radial USB dragging so ports stay locked to the cylinder radius.
- **Generative `Surprise Me`:** Rebuilt around a 2D occupancy-grid packer across Square Box, Circle Box, and Cube Host for genuinely varied, 100%-packed hardware layouts.

---

## 6. Project Persistence & Export Pipeline

- **Save / Load / Rename with Top-Down 3D Thumbnails:**
  - Built an offscreen **`THREE.WebGLRenderTarget(220, 148)` + `readRenderTargetPixels()`** capture with a **Linear → sRGB LUT** and opaque alpha (`255`) that isolates the **Top Shell (Deckel) + its elements**, auto-frames them from straight above, and embeds a compact `~6 KB` JPEG inside each saved project (with auto-backfill on Load for older projects).
  - Added **Rename (`edit`)**, **`Export Casey Projects .JSON`**, and **`Import .JSON`** (merging bundles, arrays, or single projects without overwriting existing saves) inside the Load modal.
  - Added **`Clear All`** (`delete_sweep`, undoable) on the **`Not Used`** folder header in the Scene Graph.
- **Hardware BOM in `.ZIP` Exports:**
  - Every **`Export Parts .ZIP`** now automatically includes **`PARTS_REFERENCE.md`** — an auto-counted Bill of Materials listing every placed electronic component, required fasteners (magnets, M2/M2.5/M3/M4 screws, silicone feet), enclosure specs, filament palette, and exported `.STL` dimensions.

---

## 7. Complete Git Milestone History

| Commit | Milestone Summary |
| :--- | :--- |
| `77e6977` | **Casey v1.0** — Modular 3D Hardware Design System |
| `fa019ec` | **Casey v1.1** — Flush support-free faceplates, enclosure fit fixes, Gamepad D-Pad, Push Buttons, Typewriter & hollow keycaps, M3 sliders |
| `9912a31` | Force fresh `README.md` revalidation for release notes popup |
| `562d636` | Add M3 trailing clear button to catalog & icon search bars |
| `b31df94` | Add Camera Module (`ESP32-CAM`, RPi Cam, `OV7670`) & switch support link to Ko-fi |
| `c266a12` | Use Ko-fi mug icon and label in Navigation Rail & README |
| `1bea8b2` | Add Rotary Potentiometer (`Poti`) & refine Ko-fi `Tip Jar` in Navigation Rail |
| `dca1ca8` | Add `Switch` (incl. 15/19 mm panel slides), upgraded `Tenting Wedge`, `GUIDELINES.md`, FDM button clearances & UX fixes |
| `f245110` | Add MCU ↔ external USB Port cover snap & z-fight fix, D-Pad press-fit crush-ribs, and Load preview thumbnails |
| `c34c8b6` | Add datasheet M-screw bosses to MCU Trays and update README to **v1.2** |
| `748bae8` | Fix Gamepad D-Pad vertical stack-up depth & add `Switch Height` (`4.3 / 5.0 / 6.0 mm`) selector |
| `1ee8ff1` | Add D-Pad arm markings, center style/icon, separate `Cover Filament`, `+2 mm` depth, and Saved Project rename |
| `95985a9` | MCU USB cutout/height/flat floor, 24U dynamic M3 sliders, JSON export/import, 4-way D-Pad arm icons, slide switch & top-down thumbnails |
| `aa6f4a7` | Calibrate `SS-12F15` panel slide switch body cutout |
| `189148f` | Add `PRINT_TESTS.md`, auto thin-lid Host Screws (`+addCheckbox` fix), and sRGB offscreen `WebGLRenderTarget` Load thumbnails |
| `9893904` | *(Local experiment — reverted in `1d90f17` to keep random showcase on startup)* |
| `1d90f17` | Add `4 Buttons (ABXY)` gamepad mode, `PARTS_REFERENCE.md` BOM in `.ZIP`, toggleable `mm` grid ruler, `14.75 mm` `SS-12F15` fit & starburst badges |
| `9062068` | Oval **`VERIFIED`** starburst badge (Detail Sheet headline only), mark `Switch` & `Gamepad D-Pad` verified, and update README |

---

## 8. Open Next Steps (Physical Print-Test Queue)

Tracked in [PRINT_TESTS.md](./PRINT_TESTS.md) — ready to print, verify, and award the **`VERIFIED`** seal next:
- **Re-test adjusted tolerances:** Push Buttons (`6.55` / `12.55` / `Ø12.6–30.5 mm`), Box Enclosures (lid clearance + auto thin-lid screws), MCU Tray (flat floor + M-screw bosses).
- **First physical print tests:** Displays (`2.8"`/`2.4"`/`1.8"` TFT, `1.28"` Round IPS, `16×2` LCD, `0.96"` OLED), Rotary Controls (`EC11`, `WH148`/`RV09`/`Alpha` Poti + knobs, Fader), Camera Modules & Sensors, Perfboard Grid, external `USB Port` cover, `Tenting Wedge`, and `Sphere Dome` magnet ribs.
