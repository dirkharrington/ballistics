# Ballistics Visualizer

[![CI](https://github.com/dirkharrington/ballistics/actions/workflows/ci.yml/badge.svg)](https://github.com/dirkharrington/ballistics/actions/workflows/ci.yml)

A physics-accurate external ballistics calculator and trajectory visualizer. Compare up to five of 37 built-in rifle cartridges (G1 + G7 BCs) or custom loads side-by-side across drop, velocity, retained energy, wind drift, and scope adjustments — out to 2,000 metres.

![Ballistics Visualizer UI](docs/screenshots/ui-overview.png)

---

## Table of Contents

- [Features](#features)
- [Physics Model](#physics-model)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Bullet Catalog](#bullet-catalog)
- [Architecture](#architecture)
- [Testing](#testing)
- [Project Structure](#project-structure)

---

## Features

| Feature | Detail |
|---|---|
| **Multi-round comparison** | Select up to 5 rounds from the 37 built-in cartridges (G1 + G7 BCs) or saved custom bullets and plot them on the same axes |
| **Custom bullets** | Add, edit, and save reusable custom bullets locally (weight, muzzle velocity, G1/G7 BCs, diameter, optional drag CSV), with automatic migration of legacy `bv_customRounds` presets |
| **Named rifle profiles** | Save and recall complete rifle/zero/optic/ammo setups locally |
| **Five charts** | Bullet drop (cm), velocity (m/s), energy (J), wind drift (cm), and dual-axis elevation adjustment (MOA / MRAD) vs. range |
| **3D trajectory view** | Lazy-loaded Three.js WebGL scene (`#tab-3d`) with Mach-colored tube, 5 camera presets + `OrbitControls`, playback/range scrubber + telemetry HUD, downrange target plate & wind indicator, configurable scale exaggeration, theme/unit sync, PNG snapshot export, and WebGL fallback |
| **Data table** | Sortable full tabular output — range, drop, velocity, energy, wind drift, time of flight, MOA, MRAD, spin drift, Coriolis |
| **CSV / JSON / Markdown / PNG export** | Download trajectory tables as CSV, JSON, or Markdown, re-import exported JSON, or save any chart as a PNG |
| **Spin drift** | Litz simplified formula; displayed in wind drift chart and data table when twist rate is set |
| **Coriolis & Eötvös** | First-order Coriolis (both horizontal terms) and opt-in Eötvös, with drag acting on the deflection; displayed when latitude and azimuth are set |
| **Custom drag table** | Upload a `Mach,CD` CSV on any custom bullet in `#customBulletForm`; overrides G1/G7 drag |
| **Configurable atmosphere & units** | Zero range, max range, step interval, wind speed/direction, altitude, temperature, station pressure & humidity, plus Metric / Imperial toggle |
| **DOPE, MPBR & ballistics tools** | Interactive & printable DOPE come-ups card, Maximum Point Blank Range (MPBR) calculator, worker-backed BC back-calculator, MOA/MRAD & unit converters |
| **Offline capable & themes** | Service Worker with navigation preload caches all assets for offline runs; light/dark theme toggle persisted to `localStorage` |

---

## Physics Model

The trajectory solver uses a zero-allocation **4th-order Runge-Kutta (RK4)** integrator (velocity and position) at 0.5 ms timesteps, implemented in TypeScript at `app/physics/engine.ts` and executed off the main thread in a Web Worker pool.

### Drop and the line of sight

The engine's drop value (`dropCm`) is the bullet's **path relative to the line of sight**, measured perpendicular to it. **Negative means below** the line of sight. At the muzzle it equals minus the sight height (−3.8 cm for the default 38.1 mm), and on level fire it is zero at the zero range, apart from rounding. The maximum ordinate is the highest point of that path above the line of sight, within the maximum range.

The BC back-calculator takes drop in the same sense. It assumes a 100 m zero and a 38.1 mm sight height, and needs a range beyond 100 m.

### Uphill and downhill shots

The rifle is zeroed once, on **level ground**, in the atmosphere of the run. For an inclined shot (positive angle = uphill) the same bore-to-sight angle is used and the trajectory is integrated in the line-of-sight frame, with gravity split into a part along the line of sight (`g·sin φ`) and a part across it (`g·cos φ`). Ranges are distances **along the line of sight** (rangefinder distance), not horizontal distances.

### Drag

**G1**, **G5**, and **G7** BRL standard drag tables (plus optional custom `Mach,CD` drag tables) are compiled into flat `Float64Array` lookup structures (`app/data/physics-tables.yaml`) with O(1) amortized local-bracket interpolation. The standard drag formula applied at each RK4 step is:

```
a = ρ_ratio · CD_TO_RETARD · Cd(M) · v² / BC
```

where `CD_TO_RETARD = 2.08551×10⁻⁴` ft⁻¹ is the unit-conversion constant, `v` is the total bullet speed (fps), `M` is the Mach number, and `ρ_ratio` is the air density ratio corrected for altitude, temperature, station pressure, and relative humidity.

**BC model selection:** if `ballisticCoefficientG7` is set, the G7 table is used; if `ballisticCoefficientG5` is set (and no G7), the G5 table is used; otherwise G1 is used. A custom drag CSV overrides all standard tables and uses sectional density (`SD = weight_lb / diameter_in²`) as the BC denominator.

### Atmosphere model

```
pressureRatio = (1 − 6.876×10⁻⁶ × altFt)^5.256
tempRatio     = (459.67 + T_std_at_alt) / (459.67 + T_actual)
ρ             = pressureRatio × tempRatio
```

### Zero-angle solver

A safeguarded bracketed secant solver converges the launch angle until the bullet crosses the line-of-sight at the zero range on level ground, accounting for sight height (default 38.1 mm / 1.5 in). The crossing height is linearly interpolated between the two integration steps bracketing the zero range.

### Wind drift, spin drift & Coriolis / Eötvös

Wind drift uses the Pejsa time-of-flight method. Lateral drift is proportional to the difference between actual TOF and vacuum TOF at the same earth-horizontal range using initial horizontal speed (reducing on level fire to `rangeYd × 3 / (mv × cos θ)`), eliminating the constant-velocity approximation:

```
drift = windSpeed_fps × (TOF_actual − horizFt / muzzleHoriz_fps) × 12
```

`windSpeed_fps` is the crosswind component, positive toward the right: `−windSpeed × sin(windDirection)`. Wind direction is where the wind comes **from**, relative to the line of fire (N / 0° = headwind, E / 90° = from the right).

All lateral values (wind drift, spin drift, Coriolis) use **positive = bullet moves right**. Wind from the right therefore gives negative wind drift, and the DOPE card wind clicks say to dial `R`. DOPE wind clicks correct for wind drift only, not spin drift or Coriolis.

When barrel twist rate is supplied, gyroscopic spin drift (right-hand twist) is computed via the Litz simplified formula using the Miller stability factor. When latitude and shooting azimuth are supplied, first-order Coriolis (both horizontal terms) and opt-in Eötvös, with drag acting on the deflection, are computed. Spin drift, Coriolis and Eötvös are reported separately and are not added into the drop or wind drift values.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language | TypeScript (physics engine & Web Worker pool) + Vanilla JavaScript ES6 modules (UI) |
| Build tool | Vite 8 (`vite.config.mjs` + Rolldown bundler + Lightning CSS) |
| Charts | Chart.js 4 (tree-shaken via `app/chart-loader.js`, LTTB decimation) |
| 3D view | Three.js 0.187 (tree-shaken via `app/view3d-loader.js`, isolated lazy `three` chunk excluded from initial SW precache) |
| Fonts | Orbitron, Rajdhani, Share Tech Mono (with metric-matched fallback `@font-face` rules) |
| Tests | Jest 30 + jsdom (100 / 100 / 100 / 100 Istanbul) + Puppeteer E2E (`npm run test:e2e`) |
| CI | GitHub Actions (`frontend-build`, `e2e-smoke`, CodeQL, Trivy, GitHub Pages deploy) |
| Offline | Service Worker (`app/sw.js`) — navigation preload + deterministic SHA-256 precache manifest |

---

## Getting Started

**Prerequisites:** Node.js 24+ (CI runs Node 24.22.3)

```bash
git clone https://github.com/dirkharrington/ballistics.git
cd ballistics
npm install
npm run dev
```

Open [http://localhost:5173/ballistics/](http://localhost:5173/ballistics/).

### Build for production

```bash
npm run build
```

Output is written to `dist/`. Serve `dist/` from any static host (e.g. GitHub Pages, Netlify, a plain `nginx`).

### Run tests

```bash
npm test
npm run build && npm run test:e2e
```

---

## Bullet Catalog

The catalog lives in [`app/data/bullets.yaml`](app/data/bullets.yaml) and defines **37 built-in rounds** spanning rimfire, intermediate, full-power, and long-range magnum cartridges (with G1 and G7 BCs). At build time, `catalog-projection.cjs` embeds only runtime physics and UI fields into `virtual:bullet-catalog`, stripping unused prose (`description`, `caliber`). Adding a round requires no code changes.

Representative rounds from the 37-cartridge catalog:

| Round | BC (G1) | MV (m/s) | Weight (g) |
|---|---|---|---|
| .223 Rem 55gr FMJ | 0.243 | 987.6 | 3.56 |
| .243 Win 95gr BT | 0.379 | 920.0 | 6.16 |
| .270 Win 130gr AccuBond | 0.480 | 939.0 | 8.42 |
| .30-06 Springfield 150gr | 0.435 | 887.0 | 9.72 |
| .308 Win 168gr BTHP | 0.475 | 807.7 | 10.89 |
| .300 Win Mag 190gr SMK | 0.533 | 930.0 | 12.31 |
| .338 Lapua 250gr SMK | 0.587 | 905.0 | 16.20 |
| 6mm Creedmoor 108gr Hybrid | 0.536 | 885.0 | 7.00 |
| 6.5 Creedmoor 140gr ELD | 0.646 | 826.0 | 9.07 |
| 7mm Rem Mag 160gr Partition | 0.531 | 930.0 | 10.36 |

### Adding a round

Edit `app/data/bullets.yaml` and add an entry following this schema:

```yaml
- id: "my-custom-round"          # unique kebab-case identifier
  name: "My Custom Round"
  caliber: "7mm"
  bulletWeightGrams: 10.36
  muzzleVelocityMps: 900.0
  ballisticCoefficient: 0.520
  bulletDiameterMm: 7.21
  muzzleEnergyJoules: 4200.0
  description: "Description shown in catalog documentation."
  hexColor: "#FF6B6B"            # must be quoted — # starts a YAML comment
```

Then re-run `npm run build`. The new round is bundled into the app automatically.

---

## Architecture

Ballistics Visualizer is a **pure-browser single-page application** with no server-side component and a strict `<meta http-equiv="Content-Security-Policy">` policy.

```
ballistics/
  app/                           ← Vite root
    ├── index.html               ← App shell + CSP meta + font preloads
    ├── ballistics.js            ← UI orchestration & lazy chunk loaders (ES6 module)
    ├── chart-loader.js          ← Tree-shaken Chart.js named-export lazy wrapper
    ├── io.js / tools.js / ...   ← Modular lazy-loaded & UI feature modules
    ├── physics/
    │   ├── engine.ts            ← Zero-allocation RK4 integrator & solveBC (TypeScript)
    │   ├── engine.worker.ts     ← Dedicated module Web Worker
    │   ├── engine-async.ts      ← Bounded worker pool, AbortSignal & LRU cache
    │   └── packed-points.ts     ← Zero-copy Transferable Float64Array serializer
    ├── data/
    │   └── bullets.yaml         ← 37-round catalog (projected at build time via Vite plugin)
    └── sw.js                    ← Service Worker (navigation preload + hashed cache reuse)
          │
          ▼
  dist/                          ← Vite 8 / Rolldown build output (static files; deploy anywhere)
```

**Build pipeline:**  
`npm run build` → Vite 8 (`vite.config.mjs`) bundles `app/` via Rolldown and Lightning CSS → content-hashed JS/CSS/font assets, minified HTML, and deterministic `sw.js` in `dist/`. Secondary modules (`chart-loader.js`, `tools.js`, `io.js`, `drag-csv.js`, `sweep.js`, `view3d.js`) and the isolated `three` vendor chunk are split into lazy chunks loaded on demand.

**Physics pipeline:**  
Trajectory calculations run off the main thread in a bounded Web Worker pool (`app/physics/engine.worker.ts`, `app/physics/engine-async.ts`) using zero-copy Transferable `Float64Array` buffers (`app/physics/packed-points.ts`) and an LRU result cache, keeping the UI thread responsive. All inputs come from the in-memory bullet catalog (bundled at build time) or from the UI form; no network requests are made at runtime.

**Offline:**  
`sw.js` registers after `window.load`, uses Service Worker navigation preload, and copies already-cached immutable Vite-hashed chunks across deploys while precaching app assets for offline use.

---

## Testing

```bash
npm test
```

Run the end-to-end smoke suite against the built `dist/` bundle (`scripts/e2e-server.cjs`):

```bash
npm run build && npm run test:e2e
```

### Coverage thresholds (Jest / Istanbul)

All four gates are enforced in every CI run — a failure blocks the build.

| Metric | Threshold |
|---|---|
| Statements | 100 % |
| Branches | 100 % |
| Functions | 100 % |
| Lines | 100 % |

### Test suites (58 Jest unit suites + 6 Puppeteer E2E suites)

| File | What it covers |
|---|---|
| `tests/physics-engine.test.js` | Input validation, RK4 kinematics, drag clamping, golden fixture, spin drift, Coriolis, custom drag |
| `tests/physics-solvers.test.js` | Compiled drag lookup (`findBracket`), `findZeroAngleFps`, `solveBC`, `solveTruedMV`, `solveTruedBC`, atmosphere/Eötvös |
| `tests/physics-adr011.test.js` | ADR 011 drag calibration & bounded solver contracts (`N1–N19`) |
| `tests/physics-los.test.js` | ELEV-1 line-of-sight drop, incline invariance, vacuum parabola & Federal GM308M reference checks |
| `tests/physics-accuracy.test.js` | ENG-ACC trajectory accuracy, `simulateEnergyProfile`, Coriolis 3D reference & steep-angle stability |
| `tests/physics/engine-async.test.ts` | Bounded Web Worker pool, `AbortSignal` cancellation, LRU cache, `solveBCAsync`, truing & energy profile async APIs |
| `tests/physics/packed-points.test.ts` | Zero-copy `Float64Array` trajectory & energy sample packing and unpacking |
| `tests/physics/los-reference.js` | Test helper: independent full-RK4 reference integrator used by line-of-sight & Coriolis tests |
| `tests/ballistics.test.js` | Core UI orchestration, delegated sidebar events, auto-compute, simulation queue & roving nav |
| `tests/ballistics-init.test.js` | Initialization, first-visit defaults, physics notice lifecycle & input debounce/persistence |
| `tests/ballistics-selection.test.js` | Bullet catalog selection, search, quick-filter chips, recent combos & unit sync |
| `tests/ballistics-profiles.test.js` | Profile selector bar wiring, click settings & unit-system state integration |
| `tests/ballistics-custom-form.test.js` | Custom bullet drawer validation, CRUD wiring & truing save integration |
| `tests/ballistics-render.test.js` & `tests/ballistics-lazy-chunks.test.js` | Tool-tab flush wiring, FRHP/range-card/drag-preview lazy loading, `lastReq` & stale-card guards |
| `tests/ballistics-io-tabs.test.js` & `tests/ballistics-boot-probe.test.js` | Tab switching, keyboard navigation, lazy chunk loading & clean shell boot probe |
| `tests/ballistics-share.test.js` | Share-URL custom-bullet encoding, effective-range wiring & state restoration |
| `tests/charts.test.js` | Chart rendering & in-place reuse, viewport crosshair sync, readout & stat cards |
| `tests/table.test.js` | Data table formatting, sorting, chunked rendering, Eötvös/spin/Coriolis columns |
| `tests/sweep.test.js` & `tests/sweep-chartjs.test.js` | Parameter sensitivity sweep calculation & multi-series chart reuse |
| `tests/range-card.test.js` | Printable range card formatting, provenance checks, continuation rows & print isolation |
| `tests/effective-range.test.js` & `tests/effective-range-card.test.js` | Effective range threshold solver & card UI rendering across 37 bullets |
| `tests/frhp.test.js` | First-round hit probability (FRHP) dispersion model & card rendering |
| `tests/prefs.test.js` & `tests/clicks.test.js` | Preference persistence, theme toggle, click presets, toast & aria-live helpers |
| `tests/units.test.js` & `tests/elev-display.test.js` | Metric / Imperial converters, drift-free input helpers & elevation unit formatting |
| `tests/profiles.test.js` & `tests/param-schema.test.js` | Named rifle profile CRUD & normalized input schema |
| `tests/custom-bullets.test.js` & `tests/import-migrate.test.js` | Custom bullet CRUD, persistence & legacy `bv_customRounds` migration |
| `tests/bullet-catalog.test.js` & `tests/drag-tables.test.js` | Build-time `catalog-projection.cjs` & `physics-tables-projection.cjs` YAML projections |
| `tests/sw.test.js` | Service Worker install, immutable chunk copy, navigation preload & fetch intercept |
| `tests/tools.test.js`, `tests/mach.test.js`, `tests/mv-sens.test.js`, `tests/mv-truing.test.js`, `tests/wind-direction.test.js` | DOPE card, MPBR/BC/MV truing, MOA/MRAD, Mach, MV temp sensitivity & wind clock converters |
| `tests/io.test.js`, `tests/provenance.test.js`, `tests/presets.test.js` | CSV/JSON/Markdown/PNG export, sanitized JSON import, provenance & preset checks |
| `tests/url-state.test.js` | URL-encoded state round-trips |
| `tests/drag-csv.test.js` & `tests/drag-preview.test.js` | Custom `Mach,CD` CSV drag table parsing, validation & preview chart |
| `tests/fonts.test.js`, `tests/index-html.test.js`, `tests/css-perf.test.js` | Font deduplication, CSP `<meta>`, preloads & CSS compositor/perf hygiene |
| `tests/static-hygiene.test.js`, `tests/sec-audit.test.js`, `tests/docs-integrity.test.js`, `tests/dom.test.js`, `tests/dom-contract.test.js` | Unused JS locals, DOM sink audit, documentation link checks & required-DOM contract (`TEST-3`) |
| `tests/view3d-loader.test.js`, `tests/view3d-math.test.js`, `tests/view3d.test.js` | Three.js lazy loader, 3D geometry/camera math & WebGL/fallback scene renderer |
| `tests/e2e/app.e2e.test.js`, `features.e2e.test.js`, `physics-los.e2e.test.js`, `sweep.e2e.test.js`, `tabs.e2e.test.js`, `ux.e2e.test.js` | Parallel Puppeteer end-to-end smoke suites in shared headless Chrome browsers against built `dist/` (`scripts/run-e2e.cjs`, `scripts/e2e-server.cjs`) |

---

## Project Structure

```
ballistics/
├── vite.config.mjs                    # Vite 8 config (Rolldown + Lightning CSS + SW/HTML plugins)
├── catalog-projection.cjs             # Strips unread prose from virtual:bullet-catalog
├── physics-tables-projection.cjs      # Projects G1/G5/G7 tables & atmosphere for virtual:physics-tables
├── package.json                       # JS deps, Jest config, npm scripts
├── tsconfig.json                      # TypeScript config (physics engine)
├── tsconfig.node.json                 # TypeScript config (knip.config.ts)
│
├── scripts/
│   ├── typecheck.cjs                  # Native tsc (tsgo) typecheck + unused-locals check
│   ├── run-tests.cjs                  # Parallel typecheck + Jest unit runner
│   ├── run-e2e.cjs                    # Shared headless Chrome Puppeteer E2E runner
│   ├── jest-transform.cjs             # Zero-Babel SHA-1 cache-key Jest transformer
│   ├── jest-sequencer.cjs             # Longest-first Jest suite sequencer
│   ├── jest-run-precompile.cjs        # Precompiles TS/JS modules before worker startup
│   ├── check-unused-locals.cjs        # Zero-unused-locals gate for app/*.js
│   └── e2e-server.cjs                 # Lightweight in-memory static HTTP server for E2E against dist/
│
├── app/                               # Application source (Vite root)
│   ├── index.html                     # App shell, CSP meta, font preloads
│   ├── ballistics.js                  # ES6 module — UI orchestration & lazy chunk loaders
│   ├── ballistics.css                 # Styles, themes, metric-matched font fallbacks
│   ├── chart-loader.js                # Named Chart.js exports for Rolldown tree-shaking
│   ├── charts.js                      # Trajectory chart rendering, reuse & crosshair sync
│   ├── custom-bullets.js              # Custom bullet catalog management & legacy migration
│   ├── dom.js                         # Required-DOM (`requireEl`) & optional-DOM (`optionalEl`) helpers
│   ├── drag-csv.js                    # Custom Mach,CD CSV parser (lazy chunk)
│   ├── io.js                          # CSV/JSON/Markdown/PNG export & JSON import (lazy chunk)
│   ├── prefs.js                       # localStorage prefs, theme toggle & DOM feedback
│   ├── profiles.js                    # Named rifle/load profile persistence
│   ├── sw.js                          # Service worker (offline / navigation preload)
│   ├── sweep.js                       # Parameter sensitivity sweep (lazy chunk)
│   ├── table.js                       # Sortable, rAF-chunked data table renderer
│   ├── tools.js                       # DOPE, MPBR, BC solver, MOA/MRAD & unit tools (lazy chunk)
│   ├── units.js                       # Global Metric / Imperial unit system & converters
│   ├── url-state.js                   # URL query parameter state codec
│   ├── view3d-loader.js               # Named Three.js & OrbitControls re-exports (lazy chunk)
│   ├── view3d-math.js                 # Pure 3D trajectory geometry, scaling & camera math
│   ├── view3d.js                      # Three.js 3D trajectory scene renderer & controls (lazy chunk)
│   ├── fonts/                         # Orbitron, Rajdhani (400/600), Share Tech Mono woff2
│   ├── physics/
│   │   ├── create-physics-worker.ts   # Vite module worker factory
│   │   ├── engine.ts                  # Zero-allocation RK4 integrator, G1/G7 drag, solveBC
│   │   ├── engine.worker.ts           # Module Web Worker entrypoint
│   │   ├── engine-async.ts            # Bounded worker pool, AbortSignal, LRU cache
│   │   ├── errors.ts                  # TrajectoryInputError
│   │   ├── packed-points.ts           # Transferable Float64Array trajectory packer
│   │   ├── types.ts                   # Shared TypeScript physics interfaces
│   │   └── virtual-physics-tables.d.ts
│   ├── data/
│   │   ├── bullets.yaml               # Canonical 37-round bullet catalog
│   │   └── physics-tables.yaml        # G1/G7 drag tables + atmosphere constants
│   └── public/                        # Copied to dist/ root verbatim
│       ├── apple-touch-icon.png
│       ├── favicon.svg
│       └── manifest.json
│
├── tests/                             # 58 Jest unit & 6 Puppeteer E2E suites
│   ├── helpers/
│   │   ├── dom-fixture.js             # Shared real app/index.html DOM mount & reset helpers
│   │   └── physics-fixture.js         # Shared physics test constants & bracket assertions
│   ├── physics-engine.test.js         # (+ physics-solvers, physics-adr011, physics-los, physics-accuracy)
│   ├── ballistics.test.js             # (+ ballistics-{boot-probe,custom-form,init,io-tabs,lazy-chunks,profiles,render,selection,share})
│   ├── physics/
│   │   ├── engine-async.test.ts
│   │   └── packed-points.test.ts
│   ├── e2e/
│   │   ├── app.e2e.test.js            # Core boot, units, custom bullet & JSON roundtrip E2E
│   │   ├── features.e2e.test.js       # Sprint 23 features, drag model & URL state E2E
│   │   ├── physics-los.e2e.test.js    # ADR 011, ELEV-1, BC truing & drag preview E2E
│   │   ├── sweep.e2e.test.js          # 3D trajectory view, sensitivity sweeps & profiles E2E
│   │   ├── tabs.e2e.test.js           # Tab switching & multi-round comparison E2E
│   │   ├── ux.e2e.test.js             # Mobile UX, chart pin, theme & bullet filters E2E
│   │   └── helpers.js                 # Shared Puppeteer E2E helpers
│   ├── fixtures/
│   │   └── spa1-golden.json
│   └── __mocks__/
│       ├── bullet-catalog.js          # Jest mock for virtual:bullet-catalog
│       ├── chart.js                   # Jest mock for Chart.js
│       ├── physics-tables.js          # Jest mock for virtual:physics-tables
│       ├── three-orbit-controls.js    # Jest mock for Three.js OrbitControls addon
│       └── three.js                   # Jest mock for Three.js primitives
│
├── contracts/                         # Current-era Architecture Decision Records & contracts
├── docs/                              # Architecture Decision Records, security audits & screenshots
│
└── dist/                              # Vite build output (gitignored; deployed by CI)
```
