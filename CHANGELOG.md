# Changelog

All notable changes are documented here following [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) and [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Interactive lazy-loaded Three.js **3D View** (`#tab-3d`, `app/view3d.js`, `app/view3d-math.js`, `app/view3d-loader.js`): Mach-regime-colored 3D trajectory tube (`+X` right / `+Y` up / `-Z` downrange), dashed optical line-of-sight, downrange target plate + wind vector indicator, ghost multi-round overlays & milestones, 5 camera presets with `300 ms` easing (`prefers-reduced-motion` aware) + `OrbitControls`, `bv_view3dScale` exaggeration (`Auto` / `1×` / `10×` / `25×`), projectile playback + range scrubber + telemetry HUD (`textContent`-only), light/dark + Metric/Imperial sync, PNG export, WebGL fallback, and isolated `three` bundle chunk excluded from SW precache (`S28-1`–`S28-9`).
- `knip` dead-code / unused-export / phantom-dependency gate integrated into CI and `npm run knip`, plus `scripts/check-unused-locals.cjs` check on JS/TS modules (`S16`–`S22`).
- `G5` drag model selection, reactive `MODEL` status pill (with G1 fallback tooltip), incremental Chart.js diffing, and Recent Combinations quick-reselect (`HIST-1`).
- Range card (Tools tab): one row per trajectory step from 0 to max range for every selected bullet, showing range, drop, elevation MOA, wind drift (linear and MOA), velocity and energy in the active units, with the zero, sight height, shooting angle, wind, temperature and altitude the results were computed for. Imported results show no conditions line, and each bullet's rows stop at its own max range. For imported results, drop and elevation MOA are hidden unless elevation is verified or corrected, and wind shows its size only (±) unless its direction is verified or corrected. **Print Range Card** prints only this card on A5, with the conditions and column header on every page and the bullet name on each page of a long table; **Print DOPE** and Ctrl/Cmd+P still print the DOPE card. Drop and MOA values are the same as in the data table. (S25-12, PR #249)
- Per-bullet supersonic limits in compare mode: the drop and velocity charts mark each bullet's limit with a "Trans. N" line in that bullet's color (limits within 5 m share a line; labels stagger when within 20 m, and move to a free row or to the left of their line so they do not overlap; on screens up to 500 px wide these two charts are taller in compare mode). Bullets still supersonic at max range get no line. JSON import now keeps each result's max range (greater than 0, at most 5000 m) so imported comparisons get the same lines; a result without a usable max range gets none. If every bullet shares one limit, the single "SUPERSONIC ←" line remains; single-bullet charts and the energy, wind and adjustment charts are unchanged. (S25-4, PR #243)
- Wind hold column in the DOPE card: "Hold MOA/10 MPH" (metric "Hold MOA/10 KPH") after Wind MRAD gives the wind hold in MOA per 10 units of the simulated wind speed, so it can be scaled to the wind observed in the field. Like Wind Clicks, it shows the correction with a direction letter (for example `2.9 L` for drift to the right; `0.0` has no letter). Included in COPY TEXT and print; omitted when the simulated wind speed is below 5 km/h (metric) or 3 mph (imperial), for imported JSON results, and in a pure head or tail wind. Printed DOPE card headers no longer use extra letter spacing, so a one-bullet card with the new column fits an A5 page. (S25-6, PR #244)
- Effective Range card (Tools tab): shows the range at which each selected load drops below a minimum kinetic energy (100–5000 ft-lbf, default 1500, with Small Game, Deer, Elk and Large Bear presets). The threshold is entered in ft-lbf in both unit modes (metric also shows it in J); range and energy follow the unit toggle and are rounded down. Each load is re-simulated at a fine step, so the answer does not depend on the selected step; imported results, which cannot be re-simulated, show "≥" the last stored point at or above the threshold. The card empties when every bullet is deselected with auto-compute on. (S25-8, PR #246)
- Drag curve preview for custom bullets: after a drag CSV is parsed, or when editing a bullet with a saved drag table, the form charts Cd against Mach with a switchable G1/G5/G7 reference curve. Points with Cd below 0.1 or above 1.5 are drawn as red triangles, with a tooltip and a text list; they do not block saving. (S25-13, PR #248)
- First-round hit probability card (Tools tab): enter target diameter and 1σ dispersion (MOA) to see hit probability by range and the 95% and 50% crossover ranges, with a 95% crossover comparison when several bullets are selected. Assumes circular Gaussian dispersion and excludes wind and ranging error. (S25-14, PR #233)
- Multi-bullet sweep comparison: a sweep now covers every selected bullet, with each bullet drawn in its own color, a line style per sweep step, and charts that update as results arrive. (S25-7, PR #234)
- Custom bullets in share URLs: up to 3 selected custom bullets are encoded as `cb=` parameters (512 characters each, 2048 for the whole URL; bullets with a custom drag table are excluded). Recipients see them marked "Shared" and nothing is stored until they click Save. (S25-10, PR #232)
- Profile backup and restore: Export downloads all saved profiles as `ballistics-profiles-YYYY-MM-DD.json`; Import merges a file of up to 256 KB, skips invalid entries, asks before replacing a profile with the same name, and respects the 20-profile limit. (S25-9, PR #228)
- Atmospheric presets dropdown (ISA Sea Level, Denver, Cold Morning, Hot Desert, Mile High + Hot) that fills altitude, temperature, and pressure. Humidity is unchanged, and the selection is not saved in profiles or share URLs. (S25-11, PR #227)
- G5 ballistic coefficients for all 37 catalog rounds derived from G7 × 1.27 (mean Cd_G5/Cd_G7 over Mach 1.5–3.0 from physics-tables.yaml); selecting G5 drag for any catalog round now uses the G5 Cd table with no G1 fallback. (S25-3, PR #231)
- MV temperature sensitivity input (`#mvSens`, fps/°F · m/s/°C) on the main form; effective MV shown in stat card when it differs from nominal. Persisted and included in profiles and share URL. (S23-1, PR #211)
- Transonic (Mach 1.2) and subsonic (Mach 1.0) range markers in bullet stat cards; Mach column in data table and exports; dashed Mach 1.2 annotation line on velocity chart. (S23-2, PR #212)
- Scope click values in DOPE card (¼/½/1 MOA, 0.1/0.05 MRAD, Custom) with Elev Clicks and Wind Clicks columns; included in COPY TEXT and print. (S23-3, PR #213)
- MV truing tool (Tools tab): enter observed range and drop → `solveTruedMVAsync` worker bisection solver finds the muzzle velocity that reproduces it; Apply saves a `(trued)` custom bullet. (S23-4, PR #214; S27-5)
- Temperature-dependent sound speed in physics engine: `simulate()` now derives `soundFps` from ambient temperature instead of using a fixed 1125 fps constant; engine and UI Mach column now agree. (S24-1/TECH-1, PR #216)
- Scope click settings (`clickValue`, `clickValueCustom`) and active workspace `tab` included in share URL. (S24-2, PR #217; S26-5)
- Standard external ballistics drag formula: `a = ρ_ratio · CD_TO_RETARD · Cd(M) · v² / BC` with constant `2.08551×10⁻⁴ ft⁻¹`; replaces near-vacuum placeholder with authoritative BRL G1 (79-row), G5 (76-row), and G7 (84-row) Mach-keyed Cd tables. G5 and G7 BC model selection added. Sectional-density BC for custom drag tables. BC back-calculator (`solveBC`) extended with feasibility probe. Zero-angle bracket expanded to 0.5 rad. (ADR 011/S24-4, PRs #220, #221)
- BC truing tool (Tools tab): enter observed range and drop → `solveTruedBCAsync` worker bisection solver finds the ballistic coefficient that reproduces it; Apply saves a `(trued-BC)` custom bullet. Re-truing notice shown when previously trued custom bullets exist. (S24-4b, PR #219; S27-5)
- Sprint 26 mobile & UX overhaul (`S26-1`–`S26-10`): responsive single-row header, slide-out parameter drawer & mobile layout polish, scrollable Tools workspace, WAI-ARIA tabs keyboard navigation + URL tab sync, non-blocking busy progress indicator, sidebar parameter reset & collapsible advanced parameter accordions, custom bullet catalog template cloning + metric/imperial entry toggle, and quick-filter chips (`All` / `Selected` / `Custom`).
- Sprint 27 architecture, security & test hardening (`S27-1`–`S27-9`): shared parameter validation schema (`app/param-schema.js`), unified Chart.js dataset builder (`_buildTrajectoryDatasets`), shared Mach helpers (`app/mach.js`), worker-only physics truing solvers (`app/physics/engine.worker.ts`), extracted UI controllers (`app/unit-dom.js`, `app/profile-bar.js`, `app/custom-bullet-form.js`, `app/bullet-selector.js`, `app/params-form.js`), real `app/index.html` DOM fixture (`tests/helpers/dom-fixture.js`) with split `ballistics*.test.js` suites, `tests/sec-audit.test.js`, `tests/docs-integrity.test.js`, and CI `frontend-dist` artifact reuse in `e2e-smoke`.

### Changed

- Mutation testing with StrykerJS on the physics engine, import/export, share URLs, custom bullets, drag CSV and DOPE code: `npm run test:mutation`, and a nightly workflow (one job per module, not a PR gate) that uploads the report. Baseline score 80.94 %, recorded per module in BACKLOG.md. (TEST-1)
- Parameter limits are tested from one table generated from `app/param-schema.js`, run against share-URL decoding, saved profiles and the physics engine. A parity test lists the three places the engine deliberately accepts more than the schema (wind and altitude have no upper limit; sight height accepts 0 and negatives), each with the contract that decides it, and fails on any new difference. (TEST-4)
- CI build-and-test path roughly halved: `e2e-smoke` no longer waits for `frontend-build` (it builds `dist/` itself and uploads the Pages artifact after the smoke suite, so the deployed files are the ones E2E tested); `frontend-build` and `e2e-smoke` run the shared path filter (`.github/path-filters.yml`) themselves instead of waiting for the `changes` job; `node_modules` is cached on an exact lockfile + Node version key and `npm ci` runs only on a miss; Jest uses every core in CI (`--maxWorkers=100%`). Deploy still requires unit tests, E2E, CodeQL and Trivy. (PR #287)
- **Engine accuracy bundle (`ENG-CORIOLIS`, `ENG-INCLINE-WIND`, `ENG-ZERO-INTERP`, `ENG-TRAIL-ROW`, `ENG-SOLVEBC-BOUNDS`):** Coriolis and Eötvös values are smaller and now account for drag (including the vertical-velocity sideways Coriolis term); wind drift on uphill and downhill shots uses earth-horizontal lag; the zero crossing is linearly interpolated to the exact zero range; trajectory tables stop after the first row at or past max range (eliminating phase-dependent trailing rows); and `solveBC` bounds inputs to `rangeM ≤ 5000` and `altM ≤ 10000`.
- **Privacy hardening (`SEC-LAT-URL`):** `latitudeDeg` and `azimuthDeg` are stripped from share URLs and ignored if supplied via URL query parameters so location metadata stays strictly local in `localStorage`.
- **All previously computed trajectory values (drop, velocity, wind drift, time of flight, energy) changed** when the standard drag formula replaced the near-vacuum approximation in PRs #220–#221. The old engine produced drag approximately 7000× too low; all results are now physically realistic. Previously trued muzzle velocity and BC custom bullets may require re-truing.

- Signed wind drift is now labelled so it is not read as a correction (UX-DOPE-WIND-SIGN, PR #265). The DOPE card headers "Wind MOA" and "Wind MRAD" are now "Drift MOA" and "Drift MRAD", with a note under the table (also in COPY TEXT and print) that + means the bullet drifts right in the two drift columns and that Wind Clicks show the correction to dial; the note names Hold only when the Hold column is shown. The range card shows "Drift" headers and a legend ("Drift and Drift MOA columns: + = bullet drifts right.") that is hidden until the card has results, and its print headers wrap so the imperial card fits A5; the Data table, crosshair readout, wind and sweep wind chart axes, CSV and Markdown headers add "[+ = right]". Values and signs are unchanged.
- Added automatic one-time startup migration of legacy `localStorage['bv_customRounds']` presets (and `ballistics.customDragTable` if present) into Custom Bullets (`ballistics:custom-bullets:v1`) before clearing legacy storage keys (`CLN-11`).
- Replaced duplicate `_esc()` and inline MOA/MRAD arithmetic in `app/tools.js` with shared `escapeHtml` and `computeAdjustments` from `app/prefs.js`, collapsed tool unit tracking into `_toolsUnitSystem`, and simplified `initDopeCard()` / `initBcSolver()` to the worker-backed signature (`CLN-5`).
- Consolidated `customDragTable` `localStorage` validation in `app/ballistics.js` onto `isValidCustomDragTable` from `app/custom-bullets.js`, renamed `getMockBullets()` to `getBuiltInBullets()`, passed `{ signal }` to all static `init()` event listeners, and replaced raw Unicode bidi characters in `FORBIDDEN_CHARS_RE` with explicit escape sequences (`CLN-6`).
- Updated `docs/adr/008-typescript-sole-physics-engine.md` status to `Accepted`, refreshed `docs/sec2-innerHTML-audit.md` for the modular frontend architecture, converted broken relative links in `contracts/spa1-ts-engine.md` and ADR 008 to plain historical references, and updated `README.md` and `BACKLOG.md` (`CLN-9`).

### Removed

- Retired the legacy `<details class="custom-section">` accordion (`app/custom-rounds.js`, `tests/custom-rounds.test.js`, `#customForm`, `#customError`, `#savePresetBtn`, `#customPresetSection`, and `runCustom` orchestration in `app/ballistics.js`) in favor of the unified Custom Bullets workflow (`CLN-11`).
- Deleted 6 obsolete pre-SPA Java/Spring/WASM files under `docs/adr/` and `docs/architecture/` plus redundant `docs/screenshots/.gitkeep` (`CLN-9`).
- Removed dead `maven` and `docker` blocks from `.github/dependabot.yml`, `target/**` from `.github/workflows/ci.yml` CodeQL `paths-ignore`, `target/` from `.gitignore`, unused `bulletCatalogPlugin()` from `worker.plugins` in `vite.config.mjs`, and unused `@tootallnate/once` (`3.0.1`) override from `package.json` (`CLN-3`).
- Removed unused CSS tokens (`--green`, `--orange`, `--blue`, `--purple`), dead `@keyframes pulse-border`, dead `.bullet-custom-item:focus-visible` rule, and orphan Bootstrap HTML classes in `app/index.html` (`CLN-4`).
- Removed dead pre-worker `calcBC()` / `_bcSimulateFn` / `_simulateBulletFn` code from `app/tools.js` (`CLN-5`), unused `evalCompiledDrag()` / `interpolateDragTable()` helpers from `app/physics/engine.ts` (`CLN-7`), duplicate `updateSweepButtonVisibility` from `app/sweep.js`, dead internal `export` modifiers across `app/` (`CLN-6`, `CLN-7`), ~40 legacy passthrough re-exports from `app/ballistics.js`, and obsolete JSON-RPC / `fetch` / `alert` server mocks from `tests/ballistics.test.js` (`CLN-8`).

### Fixed

- **Safety: elevation was wrong in earlier versions. Throw away DOPE cards, printouts and exported tables made before this update.** Drop and come-ups were measured from the bore instead of your line of sight, so the DOPE card told you to dial about 2 to 4 MOA too much elevation. Drop is now measured from your line of sight: it starts at minus the sight height at the muzzle and is about zero at your zero range. Trued custom bullets were calculated from the wrong values: re-run MV or BC truing with your own observed drops. A one-time notice says this to returning users and lists any trued bullets. Related changes (ELEV-1, ELEV-2):
  - Importing a JSON file made by an earlier version converts its elevation, and reversed wind drift, where the file records enough to do so safely, and says which rounds were converted. Where it does not (for example an inclined shot, a file without its zero range, a zero that is not on or within 1 m of a stored range, or stored points more than 101 m apart around the zero, as with steps over 100 m), drop and elevation are hidden (`–`) and wind of unknown direction is shown as a size only (`±`, `L/R?`). Re-run the simulation to see them.
  - Exported JSON now carries `exportVersion: 2`. A cached older copy of the app can still open these files. This version refuses files marked with a newer or unrecognised version.
  - At the muzzle, MOA and MRAD show `–` (blank in CSV, a gap in the chart). Markdown exports end with a line stating the sign conventions.
  - MV truing and BC truing need an observed range beyond your zero range; the BC back-calculator needs a range beyond its fixed 100 m zero.
- **Safety: wind drift direction was reversed. Every earlier wind drift sign and DOPE card wind click letter (L/R) for a crosswind pointed the wrong way.** Wind from the right (E, NE, SE) pushes the bullet left, so wind drift is now negative and the DOPE card says to dial `R`; wind from the left (W, NW, SW) now gives positive drift and `L`. Drift amounts are unchanged. Discard any DOPE card, printout, copied text or export made earlier with a crosswind and recompute it. This also applies to previously exported JSON files: importing one now corrects the direction where the file records enough to tell, and otherwise shows the size only (see the elevation entry above). The wind menu now reads "E (from right)" and "W (from left)"; saved settings, profiles and share links keep the same meaning (the direction the wind comes from). If you chose E or W by the old menu arrow rather than the compass letter, check your saved direction. (PR #247)
- BC truing now solves for the active drag model's coefficient (G1, G5, or G7) instead of always adjusting G1, which failed with "Cannot converge" in G5 and G7 mode; the trued value is saved to the matching field. (S25-2, PR #226)
- Fixed undefined CSS custom property references in `app/ballistics.css` (`--hover`, `--input-bg`, `--bg-secondary`, `--color-error`, `--color-error-bg`, `--color-error-border`) and `app/tools.js` (`--warn`, `--surface`) across dark and light themes (`CLN-4`).
- Removed unreachable fallback loops and redundant post-render DOM syncs in `app/ballistics.js`, dead `nameOk` local and unused fallback branches in `app/custom-bullets.js`, and stale `WA-13` JSDoc reference in `app/physics/engine.ts` (`CLN-6`, `CLN-7`).
- SWEEP with two or more bullets selected drew nothing and failed with an error. The three sweep charts now render, their legends toggle bullets and sweep steps, and the legend text uses the chart's label color. (BUG-SWEEP-MULTI, PR #256)
- Clear Sweep now cancels a sweep that is still running, so it no longer returns to sweep mode after being cleared. (BUG-STALE-TOOLS, `clearSweep` part, PR #256)
- A sweep over a custom bullet with a drag table now uses that table, as a normal run does, instead of the dropdown drag model and the stored BC. This applies to single- and multi-bullet sweeps over wind, altitude and temperature; before, a bullet whose table implied more drag than its BC showed several percent too little drop and drift. (BUG-SWEEP-DRAG-TABLE, PR #264)
- Sweep state no longer goes stale: deselecting every bullet with auto-compute on now cancels a running sweep, so it cannot redraw charts with nothing selected; a normal run that replaces a sweep resets the "SWEEPING..." button label, hides Clear Sweep and leaves sweep mode (a later unit toggle no longer redraws the sweep over the run); clicking Sweep while Clear Sweep is still redrawing the previous results no longer lets the old results draw over the new sweep; and Clear Sweep with no simulation run now removes the sweep charts and shows the empty state. (BUG-SWEEP-STATE, PR #264)
- A run that fails no longer changes the settings used by later redraws, truing and sweeps; they keep the last successful run. Imported results are never labelled with an earlier run's settings: after a unit toggle or clearing a sweep, the drop and wind chart subtitles read "zero range not recorded" and "wind not recorded", and the hit probability table marks no zero row. (BUG-LASTREQ)
- With auto-compute on, deselecting every bullet now empties the DOPE, MPBR, hit probability and range cards as well as Effective Range, so they can no longer show or print the old bullets. A unit toggle during a sweep now updates the DOPE, MPBR and hit probability cards too. (BUG-STALE-TOOLS)
- Printed DOPE cards with two or more bullets are no longer cut off on A5 or Letter: each bullet prints as its own table, one under another (up to two bullets on one page). Column headings wrap in print, so a card with the Coriolis and Eötvös columns also fits A5. The on-screen table and COPY TEXT are unchanged. (UX-DOPE-PRINT)
- Dark theme contrast now meets WCAG AA: secondary text and input placeholders (at least 5.4:1 on every dark background, was about 3.2:1), chart tick labels and axis titles (5.5:1, was 2.0:1) and chart axis lines (3.9:1). Chart axes, including the drag curve preview, follow a theme change; light theme tick labels and titles are unchanged. (A11Y-DARK-CONTRAST)
- JSON import keeps each result's temperature (−50 to 60 °C), so Mach columns, stat cards, exports and the Mach 1.2 line use it instead of 15 °C. It is saved again when the import is re-exported. Files without a usable temperature still use 15 °C. (IO-IMPORT-TEMP)
- Shared bullets: the "Shared" badge now sits between the name and the specs, where screen readers read it as part of the card's name and the round filter finds it by "shared". The Save button is named "Save {name} to my custom bullets", and the save messages quote the name with curly quotes. (UX-SHARE-COPY)
- The range card cuts each bullet's rows at that bullet's own max range. Before, an imported file with different max ranges cut every bullet at the first one's. (RANGE-IMPORT-CAP)

### Security

- Updated the development dependency `cross-spawn` from 7.0.6 to 7.1.2 to fix command injection on Windows (GHSA-ghv9-86vm-4v8m, and GHSA-w3gc-668g-rf8f which also affects 7.1.0). It is used by the test tooling only and is not part of the published app. (PR #256)

## [3.0.0] — 2026-11-19

### Added

- **Physics & external ballistics:**
  - Gyroscopic spin drift using the Litz simplified formula with barrel twist-rate input, displayed in the wind drift chart and data table (PR #139, #148).
  - First-order Coriolis horizontal deflection with latitude and azimuth inputs (PR #147), alongside Eötvös vertical correction.
  - Dual G1 and G7 drag model support across the 37-round built-in catalog and custom rounds.
  - Station pressure and relative humidity atmosphere parameters alongside altitude and temperature.
  - Custom drag table CSV upload (`Mach,CD`) overriding G1/G7 drag curves for custom-round runs (PR #144, #145).
  - Density altitude readout in simulation stat cards (PR #141).
- **UI, tools & accessibility:**
  - Metric / Imperial unit system toggle, Maximum Point Blank Range (MPBR) solver, printable DOPE cards, and named rifle profiles.
  - Light/dark theme toggle with `localStorage` persistence and `prefers-color-scheme` detection on first load (PR #137).
  - Trajectory JSON re-import with schema validation and sanitization (PR #138).
  - Trajectory CSV export with full physics columns and Markdown export (PR #113).
  - Custom bullet catalog — add, edit, and delete rounds persisted in `localStorage` (PR #113).
  - Keyboard-navigable bullet selector with ARIA roles, `Enter`/`Space` activation, and `:focus-visible` ring (PR #140), plus `aria-live` announcements for simulation status (PR #136).
  - Sticky "Compute Trajectories" action bar in the sidebar (PR #133) and nearest-mode tooltip readability for multi-bullet charts (PR #134).
  - VS Code workspace settings and extension recommendations (PR #131).
- **Performance & worker architecture (Sprints 9, 12, 13):**
  - Bounded multi-core Web Worker pool (`app/physics/engine.worker.ts`, `app/physics/engine-async.ts`) with `AbortSignal` stale-run cancellation, 64-entry LRU result memoization, idle warm-up, and zero-copy Transferable `Float64Array` point packing (`app/physics/packed-points.ts`) (PR #99, #135, #156, #157, #163).
  - Zero-allocation RK4 integration hot loops using compiled `Float64Array` drag tables and hoisted branchless lookup (PR #153, #164).
  - Safeguarded bracketed secant zero-angle solver and single-round-trip worker `solveBC` back-calculator with warm-hint bracketing (PR #154, #155, #164).
  - Tree-shaken Chart.js lazy wrapper (`app/chart-loader.js`) and code-split lazy chunks for `app/tools.js`, `app/io.js`, `app/drag-csv.js`, and `app/sweep.js` (PR #106, #160, #162).
  - Modular decomposition of `app/ballistics.js` into `app/prefs.js`, `app/charts.js`, `app/table.js`, `app/sweep.js`, `app/units.js`, and `app/profiles.js`.
  - Chart.js fast path: `parsing: false`, LTTB decimation, chart instance reuse across trajectory and sweep renders, `rAF`-coalesced crosshair sync, and `IntersectionObserver` viewport-aware `chart.draw()` (PR #152, #166).
  - Deferred hidden-tab Data Table and DOPE rendering with cached `Intl.NumberFormat`, cached row records, and `rAF`-chunked table insertion (PR #152).
  - Delegated sidebar event listeners, O(1) bullet `Map` index, debounced preference and URL persistence, compositor-only CSS transitions, `content-visibility: auto`, and passive touch listeners (PR #128, #152, #159, #165).
  - Service Worker navigation preload, deferred registration past `window.load`, deterministic SHA-256 precache manifest, and immutable hashed chunk reuse across deploys (PR #125, #128, #158).
  - Metric-matched fallback `@font-face` declarations, Orbitron variable font deduplication, and native HTML/SW/Lightning CSS minification in `vite.config.mjs` (PR #167, #168).

### Changed

- Moved the physics engine from Java/Spring Boot and Rust/WASM to TypeScript (`app/physics/engine.ts`) running wholly in the browser with no server required.
- Flattened source layout from Maven conventions (`src/main/resources/static/`) to `app/` and `tests/`, and moved build output from `target/classes/static/` to `dist/`.
- Upgraded the build pipeline to Vite 8 (`vite.config.mjs`) with Rolldown bundling, `esnext` target, Lightning CSS, and automated Service Worker precache manifest generation (PR #117, #168).
- Stripped unread `description` and `caliber` catalog prose from the `virtual:bullet-catalog` runtime bundle via `catalog-projection.cjs` (PR #161).
- Upgraded CI to Node.js 24 LTS, `actions/cache` v6, `actions/setup-node` v7, single-build GitHub Pages artifact reuse (PR #149, #150, #169), and Puppeteer E2E smoke tests running against built `dist/` (`vite preview`).
- Changed first-visit default from selecting all built-in bullets to selecting only the first built-in round, and capped simultaneous comparisons at 5 rounds.

### Removed

- Java/Spring Boot REST API (`POST /api/rpc`, `POST /api/trajectories/custom`, `GET /api/trajectories/compare/stream`, `POST /api/trajectories/compare`, `GET /api/bullets`).
- Rust/`wasm-pack` engine workspace (`engine/`), Docker / `docker-compose` infrastructure, Maven build (`pom.xml`, `mvnw`), `src/main/java/`, `src/test/java/`, `monitoring/` dashboards, and bundled `node/` binary.
- `#statusPill` online/offline indicator, retry timer, WASM loader, and `simulateBulletJS` JS fallback.
- Unused `rajdhani-700.woff2` and duplicate `orbitron-{400,700,900}.woff2` font files (PR #167), along with 28 obsolete backend/WASM contract documents from `contracts/`.

### Security

- Added a strict `<meta http-equiv="Content-Security-Policy">` policy (`default-src 'self'`, `script-src 'self'`, `worker-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`) with no `'unsafe-eval'`.
- Pinned `minimatch` (`11.0.8`, GHSA-g3hv-75wg-m249), `glob` (`14.0.6`, GHSA-3g3m-2fjr-6pw4), `deepmerge` (`4.3.1`, GHSA-gcqx-w48m-w2h4), and `@tootallnate/once` (`3.0.1`) via npm `overrides` for test-only transitive dependencies (PR #146).
- Pinned all GitHub Actions to full commit SHAs and added explicit job-level least-privilege `permissions` blocks.
- Added CodeQL JavaScript SAST and Trivy filesystem scanning to CI, plus HTML escaping and CSV formula-injection neutralization (PR #113).

## Migration notes — upgrading from 1.x (REST API) to 3.0.0

The REST API endpoints (`GET /api/bullets`, `POST /api/trajectories/compare`, `POST /api/trajectories/custom`, `GET /api/trajectories/compare/stream`, and `POST /api/rpc`) **no longer exist**. The application is a static site with no server-side component.

- **Calling the API programmatically:** use `simulate(bullet, params)` from `app/physics/engine.ts` directly in your own TypeScript/JavaScript project, or copy the engine file (MIT-licensed). The function signature is documented in `app/physics/types.ts`.
- **Hosting the Java/Spring Boot server:** the server can be decommissioned. Deploy the contents of `dist/` to any static host (GitHub Pages, Netlify, nginx, CDN). Run `npm run build` to produce `dist/`.
- **JSON exports from 1.x:** results exported before the SPA migration may contain `spinDriftCm: null`, `coriolisDeflectionCm: null`, or `densityAltitudeMeters: null`. The import feature treats `null` as `0` and renders correctly.
- **URL state:** existing bookmarked URLs using the `?` state parameter continue to work — the URL state format is backward-compatible.

[Unreleased]: https://github.com/dirkharrington/ballistics/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/dirkharrington/ballistics/releases/tag/v3.0.0
