# Casey — Design System & Component UI Guidelines

This document defines the standardized UI, naming, interaction, and fabrication rules for all **Hosts** and **Components** in **Casey**. Follow these guidelines whenever adding or updating entries in `library/manifest.json` and `library/*/builders.js`.

---

## 1. Naming & Copy Standards

### Component Card Titles (`name`)
- **2–3 words max**, Title Case, **no parenthetical lists or dimensions** (put model specs and dimensions in `description`).
- Examples:
  - Good: `Mechanical Key MX`, `Rotary Poti`, `Push Button`, `Gamepad D-Pad`, `TFT / LCD Display`, `MCU Tray`, `Camera Module`, `Magnet Pocket`, `Tenting Wedge`, `Icon & Text`.
  - Avoid: `TFT / LCD Display (2.8" / 2.4" / 1.8" / Round)`, `MCU Tray (Pro Micro / ESP32 / Uno)`.

### Option & Switch Labels
- **2–4 words max**, no parenthetical explanations inside the label (use `description` or tooltips for extra context).
- Standardized reusable labels across all components:
  - Preview-only toggles: `Preview-Only Cap`, `Preview-Only Knob`, `Preview Screen`
  - Flush / boolean toggles: `Flush Cutout`, `Hollow Skirt`, `Hollow Base`
  - Wall alignment toggles: `Align to Wall`, `Auto Wall Cutout`, `Cable Clearance`

### Parameter Labels (`params[].label`)
- Define manifest parameter labels as **`Label (unit)`** (`(mm)` for all linear component parameters, `(°)` for angles, `(%)` for percentages).
- `ui-manager.js` automatically strips the parenthetical unit from the displayed label and renders **two equal-sized editable pill inputs** (`mm` and `U`, with the unit suffix inside each box) for every linear slider. Grid/size sliders (`max >= 10 mm` and Host `U` sliders) snap in **`1/8 U` (`0.125 U`)** increments while fine fit/clearance sliders (`max < 10 mm`) keep fine `mm` slider steps.

---

## 2. Detail Sheet 3-Card Anatomy

Every Host and Component Detail Sheet follows the exact same 3-card vertical rhythm:

1. **Card 1 — `Variants & Options`:**
   - **2–3 mutually exclusive choices** (short labels) → **M3 Segmented Button** (auto-rendered by `ui-manager.js` for `type: "select"` with ≤ 3 concise options).
   - **4+ choices** (or long model names) → **M3 Dropdown (`select`)**.
   - **On / Off booleans** → **M3 Switch (`checkbox`)**.
2. **Card 2 — `Dimensions & Fit`:**
   - All numeric `params` render as **M3 Expressive Sliders** (6px track, Electabuzz Gold active fill, vertical pill handle) with a 2-way synced monospace numeric pill.
3. **Card 3 — `Placement & Filament`:**
   - Uniform `Rotation (°)`, `Tilt (°)`, `Z-Offset (mm)`, `Skirt (mm)` grid + `Body Filament` and (if `hasCapColor: true`) `Cap / Knob Filament` dot pickers.

---

## 3. Contextual Visibility (`showWhen`)

Never leave irrelevant controls visible when a variant makes them meaningless. Add an optional `showWhen` object on any `variant` or `param` in `library/manifest.json`:

```json
{ "id": "capHeight", "label": "Cap Height (mm)", "showWhen": { "capShape": { "not": "none" } } }
{ "id": "flashHole", "label": "Flash LED Cutout", "showWhen": { "model": "esp32_cam" } }
{ "id": "standoffHeight", "label": "Feet Height (mm)", "showWhen": { "flushBool": false } }
```

Supported `showWhen` matchers:
- Exact value: `{ "model": "esp32_cam" }` or `{ "flushBool": false }`
- Array (any of): `{ "model": ["ili9341_28", "st7735_18"] }`
- Negation: `{ "keycap": { "not": "none" } }`

---

## 4. Physical 3D-Printing & CAD Rules

- **Flush Support-Free Faceplates (`Y <= 0`):** Surface-mounted components default to `bezelHeight = 0` so the Top Shell prints **face-down with zero supports**, framed by a bold **`1.05 × 0.60 mm` etched graphic groove** (`makeRectGroove`, `makeCircleGroove`, `makePillGroove`).
- **Core + Skirt Principle:** Precision hardware cutouts (Cherry MX `14.0 mm` lip, `Ø7.2 mm` M7 bores, `6 mm` shaft bores, `2.54 mm` pitch grids, USB ports) never scale with padding or host size.
- **Enclosure Mating Fit:** Top Shell & Bottom Part alignment lips and corner magnet/screw bosses obey **`Shell Fit Clearance`** (`0.45 mm` default) so lids drop shut cleanly without colliding with outer walls.
- **Print Bed Separation:** Detached caps/knobs/bezels use `role: 'cap'` (and optional `capGroup` for multi-piece assemblies like D-Pad Cross + Header Bezel) so `print-layout.js` lays every body upright and flat at `Z = 0`.

---

## 5. Visual Identity & Color System

- **Surface Ladder (Cap Brim Charcoal):** `#0e1111` → `#131717` → `#1b2121` → `#222929` → `#2b3434` → `#364040`
- **4 Canonical Casey Filaments (`S1–S4`):** Electabuzz Gold `#ecc726`, Mint Chalk `#d8e4d8`, Sneaker Berry `#7c2e4d`, Cap Charcoal `#384241`.
- **8 Distinct Category Hues (`.cat-*`):**
  - Hosts `#ecc726` · Inputs `#c4a8e6` · Sensors `#8fd9be` · Output `#f5a673` · Boards `#aed97e` · Ports `#e887ab` · Mount `#8cc2e8` · Layout `#dce8dc`.
- **Host Grid Rulings:** Strictly M3 Neutral Variant (adaptive Cap Brim Charcoal `#161b1b` on light/mid hosts, Mint Chalk `#d8e4d8` on dark hosts).
- **Navigation Rail Labels:** Always concise 1–2 word labels; utility actions (like `Tip Jar`) sit below a centered M3 divider at the bottom of the rail.
