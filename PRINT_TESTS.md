# Casey — Physical 3D-Print Fit-Test Log

Running tracker of real-world 3D-printed fit tests, caliper verifications, and resulting CAD tolerance adjustments.

| Component | Status | Real-World Finding | CAD Adjustment Made |
| :--- | :--- | :--- | :--- |
| **Mechanical Key MX** (`mx_key`) | **Verified** | `0.05 mm` socket clearance snaps Cherry MX switches cleanly. | Locked socket clearance to `0.05 mm`; removed redundant FDM Tolerance input. |
| **MCU Tray** (`mcu_mount`) | **Board Fit Verified** *(re-test bosses & flat floor)* | Board cradle fit worked extremely well. Noted 3 things: (1) `3.0 mm` skirt poked `0.6 mm` out the bottom of the `2.4 mm` box floor; (2) wanted M-screw holes; (3) wanted external `USB Port` to cover the MCU cutout + board-tight USB option & height slider. | Clamped base overlap to `0.4 mm` (100% flat bottom); added datasheet M-screw bosses (`Pico M2`, `Nano M1.6/M2`, `ESP32/S3 M2.5`, `Uno R3 M3`); added external `USB Port` magnetic snap/cover + `USB Cutout`, `Cable Clearance`, & `USB Height Offset`. |
| **Box Enclosures (Lid / Bosses)** (`host-engine.js`) | **Adjusted — Re-test** | Outer dimensions were exact, but lids wouldn't close cleanly because corner magnet/screw bosses protruded past the mating lip and lacked shell clearance. | Added `Shell Fit Clearance (mm)` (`0.45 mm` default) and inset corner bosses strictly inside the alignment lip (`width/2 - wall - clearance - bossOuterR`). |
| **Push Buttons** (`tactile_button`) | **Adjusted — Re-test** | Small tactile push buttons were extremely tight at `+0.2 mm` (`6.2 mm` pocket) and required sanding. | Increased FDM clearances across all 6 sizes (`6.55 mm` / `Ø4.3 mm` stem, `12.55 mm`, `Ø12.6`, `Ø16.6`, `Ø24.5`, `Ø30.5 mm`). |
| **Gamepad D-Pad** (`gamepad_dpad`) | **Verified** | **Test 1:** Press-fit cover fell out → added 8 micro crush-ribs.<br>**Test 2:** Ground plate sat too high → deepened well +2 mm.<br>**Test 3:** Physical print fit & action confirmed! | `0.06 mm` clearance + `0.08 mm` lead-in taper + **8 micro crush-ribs**; `-10.8 mm` pocket depth (`5.0 mm` switches, `2.2 mm` cover headroom, `4.3 / 5.0 / 6.0 mm` selector), `6.55 × 6.55 mm` switch pockets, flat D-Pad underside, + `4 Buttons (ABXY)` mode. |
| **Panel Slide Switch 15 mm** (`switch_mount`) | **Verified** | Caliper-measured **`10.6 × 5.9 mm`** body, holes **`17.5 mm`** outer / **`12.0 mm`** inner → **`14.75 mm`** pitch. Physical print fit confirmed! | **`10.75 × 6.05 mm`** body cutout (`+0.15 mm` snug fit), `Ø2.2 mm` M2 holes at **`14.75 mm`** pitch, and **`21.6 × 9.6 mm`** outer border. |

## Not Yet Physically Print-Tested
- **Displays:** `TFT / LCD Display` (2.8" / 2.4" / 1.8" / 1.28" Round / 16×2), `0.96" OLED`
- **Rotary Controls:** `Rotary Encoder EC11`, `Rotary Poti` (`16 / 9 / 24 mm` + knobs), `Slide Potentiometer`
- **Other Switches:** `Toggle 6 mm (MTS-102)`, `Slide PCB (SS12D00)`, `Slide Panel 19 mm`, `Rocker KCD1`
- **Sensors & Camera:** `Camera Module` (`ESP32-CAM`, `Pi Cam`, `OV7670`), `Ultrasonic HC-SR04`, `IR Sensor`
- **Boards, Ports & Layout:** `Perfboard Grid`, `USB Port` (external cover), `Cable Grommet`, `Tenting Wedge`, `Sphere Dome` magnet ribs
