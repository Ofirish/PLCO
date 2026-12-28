# PLCO

A complete, offline, single-file ladder-logic editor and live PLC simulator. PLCO follows the feature set of [PLC Fiddle](https://plcfiddle.com) and adds bilingual English / Hebrew, tablet-first controls, live diagnostics, exam-study tools, gate diagrams, and 20 ready-to-simulate templates plus exam practice.

The app is one self-contained `index.html`. There are no CDNs, fonts, or build steps. Open the file locally or host it as a static site.

## Features

- Ladder editor with standard symbols: NO `] [`, NC `]/[`, Output `( )`, Set `(S)`, Reset `(R)`, TON, TOF, RTO, CTU, CTD, RES, EQU, NEQ, GRT, GEQ, LES, LEQ, ADD, SUB, MUL, DIV, MOV, and parallel OR branches
- Continuous left-to-right, top-to-bottom scan with animated power flow. CTD Done follows Allen-Bradley: DN is on when ACC ≥ PRE. INT math wraps at 16 bits.
- Variables panel with physical-style toggle switches, momentary pushbuttons, numeric tags, timer/counter live values, lamp color swatches, and a device type for every BOOL output
- Animated machine devices (lamp, motor, reverse motor, fan, pump, conveyor, valve, diverter, buzzer, heater, traffic light, tank, relay) in the Variables panel, on ladder coils, and in a collapsible Machine view. Machine view shows the physical devices driven by outputs; a device appears there automatically when an output coil uses a tag with a device type
- Drag-and-drop placement, reordering, and delete-to-trash using pointer events (finger, stylus, mouse)
- Pinch-to-zoom, one-finger pan, mouse wheel, keyboard `+` / `-`, Fit to Screen
- Right-click empty canvas, or long-press empty canvas on touch, to insert an instruction at that spot. Drag from the top palette to place the same instructions.
- Three high-contrast themes: Black & White (default), Retro Green CRT, and Sci-Fi Neon Blue. Fresh visits open in Hebrew
- Instant English (LTR) / Hebrew (RTL) toggle; the ladder itself stays LTR; the product name stays **PLCO** in both languages
- Glossary, live diagnostics, 20 ready-to-simulate templates, idle hint highlighting
- Exam-study tools: SOURCE/SINK wiring view, truth tables and Boolean expressions, Boolean-to-ladder, nested OR branches, and 9 exam-practice circuits with Check my answer
- Gate diagram view (Function Block Diagram) with IEC or ANSI/US symbols, live 0/1 wire values, and a Ladder | Gates switch on the selected rung
- Touch editor uses a large tag picker and +/- steppers, and does not open the on-screen keyboard until a field is tapped
- Auto-save to `localStorage` (`plco.design.v1`), manual Save, JSON export/import (`plco-design.json`, including device types), Clear All with confirmation
- Tablet-first layout: one slim top bar, a Menu sheet, a slide-in Elements drawer, and Variables and Explanations as bottom sheets. Machine view opens from the menu or an element context menu. The ladder canvas fills most of the screen.
- Help modal in English and Hebrew, plus a scan counter that explains each PLC scan cycle
- Double-click, right-click, or long-press a placed element to edit its tag, sources, preset, and device type. On touch, the editor is a bottom sheet with a tag picker; text fields stay unfocused until tapped
- Rename tags and edit INT, REAL, and preset values in the Controls panel
- Undo and Redo for edits, with Ctrl+Z / Ctrl+Y and a Deleted — Undo toast
- Counter ACC is a 16-bit INT with OV/UN wrap. REAL EQU/NEQ use a 1e-6 tolerance. Tank level is saved with the design
- Advanced instructions: ONS/OSR/OSF, LIM, MEQ, NEG, CLR, CTUD, BSL/BSR, bit-of-word addressing, JMP/LBL, MCR, SQO, FFL/FFU, and PID
- Analog sliders and gauges for INT/REAL/DINT tags, rung comments, tag descriptions, a watch table, and I/O forces with an orange F badge
- Share by link with an in-house QR code, PNG/SVG export, print stylesheet, and an installable offline PWA
- Graded Code School with 12 bilingual lessons and saved progress
- The simulator starts paused; press Run to scan
- Large type and ≥44×44 px hit targets for phone and tablet use

## Run locally

Open `index.html` in Chrome, or serve the folder:

```bash
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

## GitHub Pages

This repository is meant to be served from GitHub Pages:

1. Open **Settings → Pages**
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**
3. Choose branch **main** and folder **/ (root)**
4. Save

The live site is then:

https://ofirish.github.io/PLCO/

`.nojekyll` is included so GitHub Pages serves the files as-is.

## Keyboard

| Key | Action |
| --- | --- |
| `+` / numpad Add | Zoom in |
| `-` / numpad Subtract | Zoom out |
| `0` | Fit to screen |
| `Space` | Run / pause scan |
| `.` | Single scan step |
| `Delete` | Delete selected element |
| `Esc` | Close menus and modals |

Shortcuts pause while a text or number field is focused.

## License

Educational simulator. Not a substitute for a certified PLC runtime.
