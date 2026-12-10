# Contracts changelog — pure-browser SPA

This file tracks internal interface contract changes. All physics runs in
the browser; there is no server-side API.

## 2026-12-09: Required-DOM contract records TEST-3 Phase 5 (PR #285)

Documentation only. No rule, API or classification reason changes; every correction records what Phase 5 shipped.

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `required-dom.md` | 1.0.2 | §3 registry example: `OPTIONAL.bulletList` (`boot-probe`) is live, not commented out; `MIGRATED` lists all 17 modules; counts are 17 `MIGRATED`, 9 `RUNTIME`, 2 `OPTIONAL`, 45 `DYNAMIC`. §4.3 `boot-probe` example is `ballistics.js` L1373 `optionalEl('bulletList')`; `focus-fallback` has no current use, because `#importJsonBtn` is static (`index.html` L388) and became `requireEl`. New §5.3 describes contract test 3 (end state: no pending file looks anything up, mentions `requireEl`/`optionalEl` or imports `dom.js`; `getElementById` only in `app/dom.js`). §6.3 and §7 record Phase 5 as done (3 deleted, 4 added, 7 segments rewritten; tests 2,699 → 2,700; ignores stay 17). §1 mentions the third contract test. | No |

---

## 2026-12-09: Required-DOM contract catches up with TEST-3 Phases 1–4

Documentation only. No rule, API or classification reason changes; every correction records what Phases 1–4 shipped in `tests/fixtures/dom-contract.js`.

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `required-dom.md` | 1.0.1 | §3 registry example lists `customBulletGroup` in `OPTIONAL` (`app/bullet-selector.js`, `state-dependent`) as well as `RUNTIME`, matching the registry and §4.2; the `DYNAMIC` example uses the registry's `expr`. §3 adds the current registry counts (9 `RUNTIME`, 1 `OPTIONAL`, 38 `DYNAMIC`). Source line references updated (`charts.js` L1031, L1140, L1164; `ballistics.js` L1390; `tools.js` ignores L274, L319). §6.3 and §7 record the shipped test and `istanbul ignore` counts (28 → 26 → 19 → 19 → 17) and note that Phase 4, not Phase 5, classified the `bullet-selector.js` `card-<id>` lookups. | No |

---

## 2026-12-08: TEST-3 Required-DOM contract (`required-dom.md`, ADR 014)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `required-dom.md` | 1.0.0 | New. Adds `app/dom.js` with `requireEl(id)`, which throws `Required element #<id> is missing from the page`, and `optionalEl(id)`. Adds the registry `tests/fixtures/dom-contract.js` (`MIGRATED`, `REQUIRED`, `RUNTIME`, `OPTIONAL`, `DYNAMIC`) and `tests/dom-contract.test.js` (IDs exist once in `index.html`; every lookup is classified). Defines the classification rules, the test migration rules (`mountAppDOM` / `mountAppFragment`) and a five-phase plan. Phase 1 classifies all 70 `tools.js` IDs as required static. | Internal only. No visible or wire change. Tests that relied on partial DOM fixtures must mount the real shell. |
| `docs/adr/014-required-dom-elements-throw.md` | ADR 014 | Records the throw decision and why log-and-skip and per-path coverage thresholds were rejected. | n/a |

---

## 2026-12-06: Contract strings catch up with UX-DOPE-WIND-SIGN (PR #265) and related shipped fixes

Documentation only. Every change records behaviour already on `main`; no builder work follows from it.

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-12-range-card.md` | 1.3.1 | Headers `Wind (cm)`/`Wind MOA` → `Drift (cm)`/`Drift MOA` (§3.1, §6, RC1, RC2). New `#rangeCardLegend` (`Drift and Drift MOA columns: + = bullet drifts right.`, hidden with the empty state). Print headers wrap; §5.1a notes the range card prints one table with a section per bullet, while the DOPE card prints one table per bullet (UX-DOPE-PRINT). | No |
| `elevation-line-of-sight.md` | 1.3.3 | §6.1 adds top-level `temperatureC` kept on import (−50 to 60 °C, read by `resultSpeedOfSound`). §6.6 DOPE row uses `Drift MOA/MRAD`; CSV header carries `[+ = right]`. | No |
| `table-sort.md` | 1.0.1 | Header text `Wind Drift (cm) [+ = right]`. | No |
| `fe-sprint-notes.md` | 1.0.1 | MH-3 DOPE table and COPY TEXT examples use the shipped columns (`Drift MOA`, `Drift MRAD`, Hold only when shown, `#dopeSignNote` chosen by `hasHold`). | No |
| `s25-7-sweep-multi-bullet.md` | 1.0.1 | `buildSweepRequests` takes `getBulletById` and adds `customDragTable` (PR #264). Legend callbacks close over a local `sweepHidden`, and items carry `fontColor` (PR #256). | No |
| `s25-13-drag-preview.md` | 1.0.2 | Scale colours come from `axisStyle()` (dark ticks/titles `#7a9eb0`, axis line `#5a7e92`; light title `#334e68`, ticks `#486581`, line `#7090a8`) and follow theme changes. | No |

---

## 2026-12-05: Sprint 29 Engine Accuracy Bundle (`engine-accuracy.md`, ADR 013)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `engine-accuracy.md` | 1.0.0 | Accepted (Q1–Q5 resolved). Specifies drag-coupled first-order Coriolis (including vertical-velocity term `−2Ω·cos λ·cos az·w`) and opt-in Eötvös (`ENG-CORIOLIS`), earth-horizontal inclined wind lag (`ENG-INCLINE-WIND`), linear zero-crossing interpolation (`ENG-ZERO-INTERP`), stopping sampling after the first row at or past `maxRange` (`ENG-TRAIL-ROW`), and `solveBC` bounds `rangeM ≤ 5000`, `altM ≤ 10000` (`ENG-SOLVEBC-BOUNDS`). Added `app/view3d-math.js` to §6 Consumers. | Internal: **no** signature change (`PointExtras` is `@internal`). Output: numerical refinement + `solveBC` bounds; `exportVersion` stays `2`. Wire: **none** |
| `docs/adr/013-engine-accuracy.md` | ADR 013 (Accepted) | Records decisions D1–D9 and Q1–Q5 resolutions for the Engine Accuracy Bundle. | n/a |
| `elevation-line-of-sight.md` | 1.3.2 | Added amendment banner for `engine-accuracy.md` 1.0.0 (resolves Q1, Q6, Q7; moves §3.3a reference zero `'own'` and `windModel: 'ode'`, L15w, L18, Z1, Z2). | No |
| `feat2-coriolis-ts.md` | 1.0.1 | Added amendment banner for `engine-accuracy.md` 1.0.0 (§2 physics model and §6 tests 3–8). | No |
| `spa1-ts-engine.md` | 1.2.1 | Added amendment banner for `engine-accuracy.md` 1.0.0 (§4 sampling stops after first row at or past `maxRange`). | No |

---

## 2026-12-05: Sprint 28 Wave 3–4 contract completion (`view3d-trajectory.md`)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `view3d-trajectory.md` | 1.1.0 | Added `windCompassLabel`, `buildView3dPngFilename`, `app/view3d.js` public API (`VIEW3D_SCALE_KEY`, `OrbitControls`, camera presets, playback/scrubber, theme/unit sync, PNG snapshot export, disposal lifecycle), and Wave 4 E2E verification reference (`S28-5`–`S28-9`). | No |

---

## 2026-12-04: Sprint 28 Three.js 3D trajectory contract (`view3d-trajectory.md`)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `view3d-trajectory.md` | 1.0.0 | Defined Sprint 28 3D trajectory visualization contract: `three` `0.187.0` pin, right-handed Y-up coordinates (`+X` right, `+Y` up, `-Z` downrange), scale exaggeration (`SCALE_STEPS`), meteorological wind vector convention, lazy Vite `three` chunk + SW precache exclusion, and WebGL disposal/fallback guarantees. | No |

---

## 2026-12-04: S27-9 contract reconciliation (`url-state.md`, `custom-round-library.md`)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `custom-round-library.md` | 1.0.0 | Added `SUPERSEDED / RETIRED (CLN-11)` status banner pointing to `contracts/ux1-custom-bullet-catalog.md` (`app/custom-rounds.js` removed in `CLN-11`). | No |
| `url-state.md` | 1.2.0 | Reconciled header for `app/url-state.js`: documents `SEC-LAT-URL` (`latitudeDeg`/`azimuthDeg` excluded from URLs), `units`, `mvSens`, `clickValue`/`clickValueCustom`, `pressureHpa`, `humidityPercent`, `includeEotvos`, `tab`, and `G5` `dragModel`. | No |

---

## 2026-12-01: ELEV-1 stage-2 rulings (GG1′ trailing row, test edits, TOF table)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `elevation-line-of-sight.md` | 1.3.1 | **R13:** GG1′ compares point counts over in-range rows only (`rangeMeters ≤ maxRange + 0.5`). It allows at most one trailing row per stage, at `maxRange + step` ± 0.5 m, and GG-R still checks that row. Cause (verified at 6bfab30): the loop runs to `maxRange + step` but samples at `nextYd − 0.01`, so the trailing row depends on step phase (a ≈ 9 mm window). This predates ELEV-1 and is now a known limitation in §3.5. The two affected golden cases (`223`/`308 condB G7`) now pass; all 30 in-range counts match. Options (b) per-case exceptions and (c) an engine change were rejected. The fix is new **Q7** (default: separate story).<br>**R14:** four stage-2 test edits approved: ENH-2 compares at 2000 m (apply the same to the sibling pressure test); N16b zero 30.87 m; PERF-16 mirror uses the §2.2a update at 1e-9; direct integrator calls pass `losRad = 0`.<br>**R15:** the TOF change prediction `(Δt/2)(v₀/v − 1)` now states its resolution: ± Δt raw, or ± 0.1 m/v range-corrected. The reported examples of up to ≈ 1.9× (the largest excess quoted is +0.00035 s) are inside it, and the builder confirms the rest in the PR table. The table stays informational. | Internal: **no** (verification and test specifications only; engine unchanged). Wire: **none** |

---

## 2026-12-01: ELEV-1 full-RK4 position update (user decision), notice widening, range card 1.3.0

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `elevation-line-of-sight.md` | 1.3.0 | **R7 (user chose B):** all three integration loops (zero finder, trajectory, `solveBC` objective) advance position by classic RK4 from the stage velocities. Before, position used the updated velocity, which is first order (§2.2a). Performance budget: ≤ 5 %, benchmarked.<br>**Verification:** GG1 bit-identity can't hold, so ELEV-1 is verified in **two committed stages**. Stage 1 (frame change, old integrator) keeps its passed GG1/GG2. Stage 2 (integrator) adds GG1′ (structure, plus "never further from the reference than before") and GG-R (every golden point within rounding-derived tolerances of an independent full-RK4 reference). L18 is tightened to rounding level on path, velocity, TOF and wind. L15 becomes a discrimination test (three wrong reference variants must fail). New L19a–c vacuum tests catch a first-order regression at each site (exports `evalDropCmAtRange` as `@internal`), and L20 bounds the non-interpolated zero placement. §3.5 lists what can no longer be verified. The legacy-import text now states that old files keep the old integrator's error (≤ ≈ 0.11 MOA at 2000 m); I5 is unchanged, and its cross-check and acceptance 4 add that error.<br>**R8:** L16 becomes a 4-dp bracket test; every `solveBC` pin is re-evaluated at stage 2 (the PERF-30 −5000 cm case is asserted as interior or clamp, whichever it is); L17b's input becomes a criteria-based candidate.<br>**R9:** notice "returning user" = any `bv_*`/`ballistics*` key in a snapshot taken before init writes (N1a–N1c).<br>**R11:** E5 neighbour rule (≤ 101 m) replaces the 200 m span; the obsolete N9 stop sentence is removed; B5(c) corrected (the peak can lie beyond the zero; max-ordinate height isn't monotonic in sight height).<br>**R12:** fail-closed trust rule made exact (D7). New Q6 (interpolated zero). | Internal: **yes**. All engine outputs change slightly (≤ about 2 cm at 1000 m in the inclined cases); one new `@internal` export. Wire: **none** |
| `s25-12-range-card.md` | 1.3.0 | **A9:** conditions come only from `results[0].request`; `req` is ignored; imported top-level `maxRangeMeters` is the cap (fixes the compute → import → toggle Medium; RC17 rewritten, RC29 added; fixtures carry `request`). **A10:** fail-closed withholding via `provenance.js` (RC25 extended). | Internal: **yes** for PR #249 (behaviour of the `req` argument). Wire: **none** |
| `docs/adr/012-…` | — | Consequences: level-fire bit-identity replaced by the two-stage verification. | n/a |

User-visible: elevation, velocity and time-of-flight values shift slightly (sub-0.1 MOA at typical ranges) because position is now integrated to the same order as velocity. The one-time notice also reaches users who only changed saved settings.

---

## 2026-11-30: ELEV-1 second verification rulings (integrator reference, L17b)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `elevation-line-of-sight.md` | 1.2.0 | **R5:** the engine integrates velocity with RK4 but advances position with the new velocity: first order, error ≈ (Δt/2)·Δv. This predates ELEV-1 and GG1 locks it. The 1.1.0 full-RK4 reference therefore measured the engine's truncation error (up to 2.83× the frame tolerance) instead of the frame. The §3.3a frame reference now uses the engine's scheme at 0.0005 s with the same tolerance (0 misses, worst 0.47; dropping along-path gravity still misses by 1.1–2.5 cm at 600 m against 0.35). The section now states what this gate can and cannot catch. New committed **L18** (§3.3b) bounds the engine against a full-RK4 reference at `0.3 cm + 0.1 MOA·R`; measured worst 1.640 cm at 1000 m, 59 % of the bound. The limitation is recorded in §3.5 with a recommended low-priority "engine accuracy" follow-up, bundled with zero interpolation and Q1 for one golden re-baseline.<br>**R6:** L17b covering input is now `mvMps 1300, weightG 10.89, measuredDropCm −60, rangeM 500` → 0.5522 (the N9 round trips end on the bracket stop). `SOLVE_BC_PATH_TOL_CM` stays 1e-4. | Internal: **no** (test specifications only). Wire: **none** |

---

## 2026-11-30: ELEV-1 verification rulings after the first engine run; range card 1.2.0

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `elevation-line-of-sight.md` | 1.1.0 | Rulings on four ELEV-1 builder stops (checkpoint 771de17). The engine was right each time; the contract was wrong.<br>**R1 GG4:** the §3.3 improved-rifleman estimate ignores along-path gravity, whose effect grows with time of flight (about 12 % at 2000 m, −30°). It is now limited to ≤ 600 m. GG4 and the new committed test **L15** compare every inclined point with an independent earth-frame RK4 reference (Δt = 0.00025 s, rotated readout), within `0.3 cm + 2e-4·|path|` (§3.3a).<br>**R2:** pinned `solveBC` values (N16a 0.0683 and others) encoded the bore-line rule. They are re-pinned (N16a → 0.0655), and every pin must pass the **L16** frame check: the simulated path at the pinned BC is within ±0.5 cm of the measurement.<br>**R3:** the §3.4 spot values were estimated from rounded data (0.093747 vs the true 0.094040 cm/m). They are replaced by the engine's numbers (.223 1000 m → −1893.6). GG2 stays authoritative.<br>**R4:** two UI relational tests (max ordinate vs sight height; uphill/downhill symmetry) encoded the old physics. B5 gives replacement assertions: `Δpath = (x/x₀ − 1)·Δh`; `flat < up < down`, with an asymmetry ≤ 3 %.<br>**Engine:** the `solveBC` convergence break moves from 1e-7 cm to `SOLVE_BC_PATH_TOL_CM = 1e-4`, because the LOS objective's noise floor is about 1.5e-7 cm. Accuracy is unchanged (< 1e-6 BC). **L17** gives covering inputs for both `solveBC` branches.<br>Also: E-EXT results recorded; the zero-placement discretisation documented as a known limitation (≤ 0.005 mrad). | Internal: **no** interface change. One `@internal` tolerance constant and test specifications. Wire: **none** |
| `s25-12-range-card.md` | 1.2.0 | The contract catches up with three PR #249 review fixes (head 996a309).<br>**A6:** a fourth `ballistics.js` call site in `setUnitSystem` re-renders the card during a sweep (B-RC5).<br>**A7:** print continuation. A print-only `<thead>` title row (`RANGE CARD · conditions`) repeats on every page, and the standalone title and conditions are hidden in print. "(continued)" rows go every 40 data rows (never before a lone last row), long non-first sections start a new page, and the print rules are listed (RC27, RC28, CSS-RC3). The default card is still 42 body rows. Assumes A5 or larger at 100 % (§5.1a); new Q4 covers pocket sizes.<br>**A8:** note rows use `var(--text)` plus italics instead of `--text-dim` (3.2:1 in the dark theme fails WCAG AA; CSS-RC4). The legibility rules already in the code are now listed in §4.3. | Internal: **no** (the code already does A6/A7; A8 is a one-line CSS change). Wire: **none** |

---

## 2026-11-30: ELEV-1/ELEV-2 line-of-sight elevation and result file v2 (safety fix)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `elevation-line-of-sight.md` | 1.0.0 | New. **Bug:** `dropCm` was bore-line-relative and no UI converted it, so DOPE, table, charts, MPBR, exports and truing were off by `x·tan θ₀ − h` (about 2–4 MOA too much elevation for typical rounds).<br>**ELEV-1 (engine):** `dropCm` becomes the path relative to the line of sight (−sight height at the muzzle, ≈ 0 at the zero). Zero on level ground; inclined shots integrated in the line-of-sight frame with gravity split along/across the path; `rangeMeters` = slant range. `maxOrdinateCm` = line-of-sight peak, every RK4 step. `integrateTrajectoryFps` 9th parameter becomes `losAngleRad`, plus a trailing `sightHtFt`. `solveBC` is line-of-sight-relative and returns `null` for `rangeM ≤ 100`. Level-fire x/y/t/v stay bit-identical (golden gate GG1–GG4).<br>**ELEV-2 (UI/files):** JSON export adds `exportVersion: 2` per result. Import classifies legacy files: elevation corrected by an exact quadratic-zero rule when the request has zero, sight height and angle 0; wind sign corrected when every non-zero drift has the pre-#247 sign; anything else withheld (`–`, or `±` for wind). `exportVersion > 2` is rejected. New `#importNotice`; one-time `#physicsNotice` (`bv_physicsNotice = 'los1'`) for returning users and trued bullets; truing needs a range beyond the zero; labels for the angle and the BC back-calculator; muzzle row angles `–`.<br>Coriolis/Eötvös magnitude left as is pending Q1. | Internal: **yes** (meaning of `dropCm`, `maxOrdinateCm`, `rangeMeters` on inclines; zero model; `solveBC` domain; `@internal` signature). File format: **yes, versioned** (new files carry `exportVersion: 2`; old files are migrated on import; old app versions can still open new files). Wire: **none** |
| `docs/adr/012-line-of-sight-drop-and-result-file-v2.md` | ADR 012 (Proposed) | New. Engine emits line-of-sight values; per-result file version; correct-or-withhold import policy. | n/a |
| `spa1-ts-engine.md` | 1.2.0 | §4.2 `windDirectionDeg` row and §4.5 `windDriftCm` row corrected to the PR #247 sign (wind from 90° gives negative drift). §4.2 shooting-angle row and §4.5 `dropCm`/`maxOrdinateCm` rows marked superseded by ELEV-1 on merge. | No (documentation catches up with merged code) |
| `engine-drag-calibration.md` | 1.1.2 | §6.3 `windDriftCm` column negated (PR #247 sign); path column labelled as `dropCm` since ELEV-1 (two values re-rounded); §6.2 items 7–8, §6.4 bands and the §7.3 spot check (`windDriftCm < −90`) amended. | No (documentation) |
| `s25-12-range-card.md` | 1.1.0 | Wind vectors fixed (P500 −30.0, RC3/RC4). Conditions now prefer `results[0].request`, falling back to `req` (devsecops Medium: failed run + unit toggle printed wrong conditions); RC17 rewritten, RC26 added. Q3 corrected: two bullets at 1000 m / 25 m print on two pages. Conditions line adds `Sight` and `Angle`; `buildRangeCardRows` takes optional `provenance` (RC25). Must not merge before ELEV-1. | Internal: **yes** for PR #249 (unmerged): changed precedence, conditions string and test vectors. Wire: **none** |
| `s25-13-drag-preview.md` | 1.0.1 | §1 reason 2 corrected (reference tables are in the preloaded `physics` chunk). §3.4 adds the three `.cb-drag-ref` label/input rules already in `ballistics.css`. | No (documentation matches merged code) |

User-visible (once ELEV-1 and ELEV-2 ship): every elevation number changes and is now measured from the line of sight. The muzzle row shows minus the sight height. Inclined shots keep the level zero and read slant ranges. Old exported JSON files are corrected on import where that is safe, and anything that can't be checked is hidden or shown without a wind direction. Returning users see a one-time warning to discard old DOPE cards and to re-true bullets.

---

## 2026-11-30: S25-12 range card and S25-13 drag curve preview

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-12-range-card.md` | 1.0.0 | New.<br>**New module:** `app/range-card.js` (the decision was a new module, not a `table.js` export), re-exported from `tools.js` with one line so it stays in the lazy tools chunk. Exports `RANGE_CARD_PRINT_CLASS`, `rangeCardHeaders`, `buildRangeCardRows`, `formatRangeCardConditions`, `initRangeCard`, `renderRangeCard(results, req, unitSystem)`.<br>**Data:** reads unpacked `TrajectoryPoint` objects, never the packed `Float64Array`. The slot layout [0]–[4] was confirmed, but only the worker side sees it. Rows are capped at `maxRange + 0.5 m`.<br>**Columns:** Range, Drop, `MOA↑` (elevation correction), Wind, Wind MOA, Vel, Energy, plus a conditions line.<br>**Print:** a separate `@media print` block scoped to `html.print-range-card`, set by the button and kept in sync on `beforeprint`/`afterprint` (stale classes self-heal). The existing DOPE print block is unchanged.<br>**Markup:** `#rangeCard` is the last, full-width child of `.tools-grid`.<br>**`ballistics.js`:** three call sites after the DOPE lines. | Internal: **no** (additive). Wire: **none** |
| `s25-13-drag-preview.md` | 1.0.0 | New.<br>**New modules:** `app/drag-tables.js` (`REFERENCE_DRAG_MODELS`, `referenceCdCurve(model)`) returns frozen copies of `virtual:physics-tables` `G1/G5/G7_CD_TABLE`. This was chosen over an `engine.ts` accessor: the engine's compiled `Float64Array` tables are fps-keyed and private. `app/drag-preview.js` is lazy-loaded by `ballistics.js` and reuses `charts.js` `_loadChart()` (no `charts.js` edits). It exports `isUnusualCd`, `previewXMax`, `buildDragPreviewConfig`, `showDragPreview`, `hideDragPreview`.<br>**Lifecycle:** a single `Chart` instance, updated in place, destroyed on hide, with a `_seq` guard against load races. The single hook is `_syncCbDragPreview()`, called at the end of `_syncCbDragCsvUI`, which covers CSV parse, Clear, Add, Edit, Save and Cancel.<br>**UI:** `#cbDragPreview` sits inside the custom bullet form, with a G1/G5/G7 radio toggle and a visible list of unusual points (Cd < 0.1 or > 1.5) alongside the tooltip. | Internal: **no** (additive). Wire: **none** |

User-visible: Tools gains a printable step-interval range card. The custom bullet form shows a Cd-vs-Mach preview with a reference overlay whenever a drag table is loaded or edited. Existing DOPE printing is unchanged.

---

## 2026-11-29: S25-14 first-round hit probability (FRHP) card

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-14-frhp-card.md` | 1.0.0 | New.<br>**New module:** `app/frhp.js` (pure functions): A&S 7.1.26 `erf` with pinned `ERF_P`/`ERF_A`, `moaToRadians` (`moa·π/10800`), `sigmaLinearM`, `frhpProbability`, analytic `frhpCrossoverRangeM` (95/50 via `FRHP_CROSSOVER_C`), `buildFrhpRows`, `validateFrhpInputs`.<br>**`tools.js`:** new `initFrhpTool` and `renderFrhpTool(results, req, unitSystem)`, following the MPBR pattern.<br>**`index.html`:** `#frhpCard` after `#mpbrCard`.<br>**`ballistics.js`:** `frhpTargetCm` (`vitalZone` kind) added to `ALL_UNIT_INPUTS` and `UNIT_INPUT_CONFIG`.<br>**Mobile:** the full table sits in a native `<details>`, open by default only at ≥ 901 px, with a 320 px scroll cap.<br>**Pending Q1:** the AC model (one-axis erf) vs circular Rayleigh. Both are specified. | Internal: **no** (additive). Wire: **none** |

---

## 2026-11-29: S25-10 share URL custom bullet embedding

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-10-share-url-custom-bullets.md` | 1.0.0 | New. Selected custom bullets travel as `cb=` params: at most 3, each ≤ 512 chars, with the absolute URL ≤ 2048, enforced at runtime by `buildShareQuery`. Format v1 uses keyed abbreviations (`i n s w g1 g7 g5 d v`) form-urlencoded inside the `cb` value. There is no `JSON.parse`, and a fixed 9-key whitelist is copied into an object literal. `cb` is an **owned** key. On load, decoded records go into the in-memory `sharedRecords` (never localStorage) before selection is restored. A "Shared" badge and a one-click Save follow. Bullets with a `customDragTable` are not embedded. Anti-spoofing: built-in name collisions are rejected, and a local id wins. | Internal: **no**. Additive optional params, and the existing two-arg `mergeIntoSearch` is unchanged. URL format: **additive** (old links decode identically; old app versions ignore `cb`). Storage: **none** (v1 shape and key unchanged) |
| `url-state.md` | 1.1.0 | EXTENDED banner: `cb` owned key, `decodeState.customBulletParams`, `buildShareQuery`, `mergeIntoSearch(…, prefixLength)`. | No |
| `ux1-custom-bullet-catalog.md` | 1.1.0 | EXTENDED banner: shared records, encode/decode/classify helpers, `toBullet` `shared` option, `mergeCatalog` third arg, shared card variant. | No |

User-visible: share links now reproduce custom bullets on the recipient's device, marked "Shared" until saved.

---

## 2026-11-29: S25-3 catalog G5 BCs

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-3-g5-bc-derivation.md` | 1.0.0 | New. All 37 rounds in `bullets.yaml` gain a derived `ballisticCoefficientG5 = round(G7 × 1.27, 3)`. K = 1.27 is the mean Cd_G5/Cd_G7 over M 1.5–3.0 from `physics-tables.yaml`; the BC ratio is bullet-independent. The fallback rule `G1 × 0.63` is unused. `catalog-projection.cjs` emits 10 fields, and `virtual:bullet-catalog` emits G5 with no plugin change. New Jest locks: type, G7 < G5 < G1, ≤ 1.2, exact-formula equality, and G5 resolves to `dragModel: 'G5'` for all 37 rounds. One E2E pill check. `spa1-golden.json` unchanged. | Internal: **no** (new optional field populated). Public API: unchanged. Wire: **none** |

User-visible: G5 drag on built-in rounds now uses the G5 Cd table (previously a silent G1 fallback), and the pill no longer shows `G1 FALLBACK`. G1 and G7 results are unchanged.

---

## 2026-11-29: S25-7 multi-bullet sweep comparison

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `s25-7-sweep-multi-bullet.md` | 1.0.0 | New. Option B: `runSweep` produces a flat `SweepResult[]`. Each entry is a **copy** of the `TrajectoryResult` (the cache-aliasing rule R-IMM), tagged with `sweepStepIndex` and `sweepBulletCount`, and the list is ordered bullet-major then by step.<br>`buildSweepRequests` accepts `string \| string[]`; string output is unchanged.<br>The multi-bullet path fans out all N×5 tasks with one shared `AbortSignal` and renders progressively through a single-flight coalescer. It calls `onSweepStateChange` once, after the final render.<br>`renderSweepCharts` gains an optional `signal` opt and returns `Promise<boolean>` (additive). In multi mode, colours come from `colorFor(bullet)` and each step gets a line dash from the new `SWEEP_STEP_DASHES`. A custom two-group legend separates bullets from steps (`buildSweepLegendItems`, `applySweepVisibility`). `meta.sweepMode` mismatch forces a chart rebuild. The single-bullet path is unchanged. | Internal: **no**. All changes are additive, and the single-bullet path and its datasets are unchanged. Wire: **none** |

User-visible: when 2 or more rounds are selected, the sweep charts show every round in its trajectory colour, with a separate dash style per step. Single-round sweeps look the same as before.

---

## 2026-11-24: Engine drag calibration, stability amendment

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `engine-drag-calibration.md` | 1.1.1 | Adds the V4 stability guard for extreme custom-table inputs (devsecops Medium finding, PR #221). Before `findZeroAngleFps`, `simulate()` throws `TrajectoryInputError` when `CD_TO_RETARD·rho·maxCd·mvFps·DT_S/divisor > 0.5`. The field is `bullet.bulletDiameterMm` for custom runs, otherwise the BC field in use. `solveBC` starts its search at `max(0.001, bcStable)`. New `@internal` `STABILITY_LIMIT` and `maxCd()`. Tests: N16 (V4 a–f) and N16a. | Internal: **yes**. Tightened validation: inputs that previously produced divergent output now throw. Public API signatures: unchanged. Wire: **none** |
| `adr-engine-drag-calibration.md` | ADR 011 (amended) | §5.3: unstable-integration threat and its V4 mitigation. §5.2: R5c. | n/a |

---

## 2026-11-23: Engine drag calibration (ADR 011)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `engine-drag-calibration.md` | 1.1.0 | Records the user's Q1–Q4 decisions and adds a frontend task list (F1–F6).<br>**Q1:** new optional `Bullet.ballisticCoefficientG5`. The engine `resolveDrag()` picks the G5/G7 BC and falls back to G1 when one is absent; `result.dragModel` reports the resolved model; the UI `bulletForDragModel` swap is removed.<br>**Q2:** custom C_d tables divide by sectional density, derived and not stored; `bulletDiameterMm` is required with a table.<br>**Q3:** the zero bracket expands to 0.5 rad, and an unreachable zero now throws `TrajectoryInputError('zeroRangeMeters')` instead of clamping.<br>**Q4:** one-time "(trued)" re-truing notice (`bv_physicsNotice`).<br>Also: `simulationCacheKey` gains G5/G7 BCs and the diameter for custom runs; `G5` is accepted in profiles and URL state; new validation rules V1–V3; golden G7 cases gain `ballisticCoefficientG7`, and 2 G5 cases are added. | Internal: **yes**. `ballisticCoefficient` now always means the G1 BC; there is a new thrown error; custom-run results change. Public API signatures: unchanged. New optional field. Wire: **none** |
| `adr-engine-drag-calibration.md` | ADR 011 (Proposed, revised) | Decisions §7 added. §4.1 items 7–9 added. R3–R5 resolved; R5a and R5b added. Threat model extended. | n/a |
| `adr-engine-drag-calibration.md` | ADR 011 (Proposed) | New. Replaces the near-vacuum drag (`F(v)·rho/BC`, with no v² term and no unit constant) with standard point-mass retardation `a = 2.08551e-4 · rho · Cd(M) · v² / BC`. Standard BRL G1/G5/G7 Mach→Cd tables. Mach is converted per run at the ambient sound speed. | n/a |
| `engine-drag-calibration.md` | 1.0.0 | New. YAML keys `g1Table`/`g5Table`/`g7Table` `{v,f}` become `g1CdTable`/`g5CdTable`/`g7CdTable` `{mach,cd}`. The `virtual:physics-tables` exports `G1_TABLE`/`G5_TABLE`/`G7_TABLE` become `G1_CD_TABLE`/`G5_CD_TABLE`/`G7_CD_TABLE`. New `@internal` `CD_TO_RETARD` and `referenceDragTable(model, soundFps)`. The RK4 drag expression changes at 12 sites. The loop stop moves from total speed to `vx` (hang guard). `solveBC` gets a feasible-lower-bound search and a temperature-matched G1 table. Public API signatures are unchanged. The golden fixture is re-baselined. | Internal: **yes** (virtual-module export names and shapes; every numeric engine output). Public API: **no** (same signatures). Wire: **none** |
| `feat3-custom-drag-ts.md` | 1.1.0 | §3.4 "physics limitation" note SUPERSEDED by ADR 011. Custom `cd` is the bullet's own C_d, divided by sectional density (since contract 1.1.0). | No |
| `spa1-ts-engine.md` | 1.1.0 | §11.3 item 1 baseline (`a63f361`) SUPERSEDED. The fixture is re-baselined under ADR 011, and the exact-equality lock stays. | No |

User-visible: every trajectory output changes: drop, velocity, TOF, energy, wind drift, spin drift, Coriolis, supersonic limit, DOPE, MPBR, and the MV/BC truing tools. Results are now physically realistic. Wire-visible: none.

---

## 2026-11-17: Sprint 10 physics features (FEAT-1 to FEAT-3, stacked)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `feat1-spin-drift-ts.md` | 1.0.0 | New. Branch `claude/feat1-spin-drift` from `main`. `TrajectoryPoint.spinDriftCm: number` (always present, 0 when no twist). New `@internal` `stabilityFactor`, `spinDriftInches`, `PointExtras`. `integrateTrajectoryFps` gains an optional trailing `extras` param. Validation: twist [1, 100]; `bulletDiameterMm` [1, 30] when twist is set. Uses the corrected Miller SG and Litz inches formula (deviations D1/D2 from the brief; needs user approval). Reuses existing `Bullet.bulletDiameterMm` (no new `diameterMm`). Golden: `"spinDriftCm": 0` inserted into all existing points; 3 twist cases appended. | Internal: **yes** (new required `TrajectoryPoint` field; golden fixture amended). Wire: **none** |
| `feat2-coriolis-ts.md` | 1.0.0 | New. Branch `claude/feat2-coriolis` stacked on FEAT-1. `TrajectoryPoint.coriolisDeflectionCm?: number`, key absent unless both `latitudeDeg` and `azimuthDeg` are set. WA-13 first-order formula `Ω·sin(lat)·mv·t²`. `PointExtras.coriolisK`. Validation: lat [-90, 90], az [0, 360]. Golden: existing cases unchanged; 2 cases appended. | Internal: **no** (optional field). Wire: **none** |
| `feat3-custom-drag-ts.md` | 1.0.0 | New. Branch `claude/feat3-custom-drag` stacked on FEAT-2. A non-empty `customDragTable` replaces G1/G7 through `toDragTable` (`[mach × 1125, cd]`); `interpolateDragTable` is unchanged. New `EffectiveDragModel` type and `TrajectoryResult.dragModel`. Engine-side validation mirrors `parseDragCsv`, with the strictness check done on fps values. Copy-only UI fix for stale "requires server update" text and the MODEL pill (D2; user may strike it). Golden: `dragModel` asserted on all cases; 2 cases appended. | Internal: **yes** (new required `TrajectoryResult` field). Wire: **none** |

Wire-visible behaviour changes: **none** (pure in-browser engine). User-visible: spin drift, Coriolis and custom drag now affect local results.

---

## 2026-11-16: Sprint 9 performance (PERF-4 to PERF-13)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `adr-sprint9-performance.md` | ADR 010 (Proposed) | New. Records the 10 performance decisions (D1–D10), the measurement plan, and the stacked-PR order PERF-4 → PERF-13. | n/a |
| `perf6-font-audit.md` | 1.0.0 | New. Font usage audit method (CSS, UA bold, inline styles, JS markup, Chart.js canvas fonts). Deletes faces with no use (expected: Rajdhani 300/500, possibly 700). Adds `tests/fonts.test.js`, an orphan and preload guard. | Internal: **no**. Wire: **none** |
| `perf8-binary-search.md` | 1.0.0 | New. `interpolateDragTable` switches to a lower-bound binary search. Signature and output are unchanged (bit-identical, checked by `Object.is` against the old scan and by the SPA-1 golden fixture). The strictly-ascending table precondition is now documented. | Internal: **no**. Wire: **none** |
| `perf9-chart-memoize.md` | 1.0.0 | New. Adds `loadChart()` (memoized import + register, cache reset on rejection) and `_resetChartLoader()` exports in `app/ballistics.js`. Adds warm-up in `runSimulation`/`runCustom`/`runSweep`, a user-visible message when the chart library fails to load (table still renders), and `_setSimulationError(null)` at the start of `runCustom`/`runSweep`. | Internal: **no** (additive exports). Wire: **none** |
| `perf12-sw-nav-preload.md` | 1.0.0 | New. Adds the `enableNavigationPreload(registration)` export in `app/sw.js`. `networkFirstCacheFallback(request, preloadResponse?)` gains an optional 2nd parameter. `handleActivate` enables preload and `handleFetch` passes `event.preloadResponse` for navigations. | Internal: **no** (optional parameter, additive export). Wire: navigations now send the `Service-Worker-Navigation-Preload: true` request header |

Wire-visible behaviour changes: navigation requests made while the SW is booting carry `Service-Worker-Navigation-Preload: true` (PERF-12). GitHub Pages ignores it. Nothing else changes.

---

## 2026-11-15: perf1-web-worker (PERF-1)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `perf1-web-worker.md` | 1.0.0 | New. Specifies `app/physics/engine.worker.ts` (module worker, `{ id, bullet, params }` / `{ id, result }` / `{ id, error }` protocol), `app/physics/engine-async.ts` (pending-map wrapper, lazy worker, `pagehide` teardown), and 5 call-site changes in `app/ballistics.js`: `computeClientSide` and `runSimulation` become async; `runCustom` and `runSweep` gain `await simulateAsync`; `initDopeCard`/`initBcSolver` receive `simulateAsync` instead of `simulate`. Includes ADR 009 and test strategy (MockWorker, `jest.mock` for `engine-async.ts`). | Internal: **yes** (`computeClientSide` return type changes from `TrajectoryResult[]` to `Promise<TrajectoryResult[]>`). Wire: **none**. |

Wire-visible behaviour changes: **none**.

---

## 2026-11-15: spa4-flatten-layout (SPA-4)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `spa4-flatten-layout.md` | 1.0.0 | New. Renames `src/main/resources/static/` → `app/`; `src/main/resources/bullets.yaml` → `app/data/bullets.yaml`; `src/main/resources/physics-tables.yaml` → `app/data/physics-tables.yaml`; `src/test/js/` → `tests/`. Deletes leftover Spring Boot META-INF artefacts. Updates `vite.config.js` (root, outDir, all plugin readFileSync paths), `package.json` (Jest roots, testPathIgnorePatterns, coverageDirectory, collectCoverageFrom, moduleNameMapper), `jest.e2e.config.cjs`, `.github/workflows/ci.yml` (paths-filter, coverage upload path, trivy skip-dirs), `tsconfig.json` (include), `.gitignore` (dist/ added, target/ and Rust/WASM entries removed). No logic changes. | Internal: **yes** (project paths). Wire: **none**. Build output moves from `target/classes/static` to `dist/` |

Wire-visible behaviour changes: **none**. Build artefact path changes from `target/classes/static` to `dist/`; this is an input to SPA-5 (GitHub Pages deploy).

---

## 2026-11-15: spa3-delete-backend (SPA-3)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `spa3-delete-backend.md` | 1.0.0 | New. Deletes the entire Java/Spring Boot layer (`src/main/java/`, `src/test/java/`, `pom.xml`), the Rust workspace (`engine/`), and Docker infrastructure (`Dockerfile`, `docker-compose.yml`, `.dockerignore`). Updates `sw.js` to remove all `/api/` intercepts and inline physics engine — leaves a minimal static-asset SW. Updates `ci.yml`: removes `rust-build`, `java-build`, `dependency-check` jobs; simplifies `changes` to `frontend` only; shrinks CodeQL matrix to `javascript`; strips Maven prerequisites from `trivy`. Documents CSP/headers gap as a follow-on for SPA-4/SPA-5 | Internal: **yes**. Wire: **none** — no server existed after SPA-2. `sw.js` loses offline API fallback (no longer needed). `CACHE_VERSION` replaces `_wasmHash` in SW cache naming |

Wire-visible behaviour changes: **none** (the browser has made no `/api/` calls since SPA-2). The service worker no longer caches `/api/bullets` or intercepts `/api/trajectories/*`. Cache version token renamed from `_wasmHash` to `CACHE_VERSION` (build-output only).

---

## 2026-11-15: spa2-remove-api-calls (SPA-2)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `spa2-remove-api-calls.md` | 1.0.0 | New. Removes all 5 `fetch('/api/...')` call sites from `ballistics.js`: replaces the `streamCompare` + `compare` trajectory paths in `runSimulation` and the `custom` path in `runCustom` with direct `simulate()` calls; replaces the `bullets.list` RPC probe in `init()` with `getMockBullets()`; deletes `probeServer()`. Deletes the online/offline toggle (`offlineMode`, `retryTimer`, `setOfflineMode`, `#statusPill`, `#retryBtn`). Documents SW defer to SPA-3 and CSP `connect-src` tightening defer to SPA-3. Covers response-shape mapping (dropped `spinDriftCm`, `densityAltitudeMeters`, `coriolisDeflectionCm`), test update/delete list, and threat model delta | Internal: **yes**. `streamCompare`, `setOfflineMode`, `probeServer`, `_parseRejection`, `API_BASE` removed. Wire: **yes** — no `/api/` requests fired from the browser under any user interaction |

Wire-visible behaviour changes: **breaking** — the browser no longer contacts the server at all. `spinDriftCm`, `densityAltitudeMeters`, and `coriolisDeflectionCm` are absent from all results (were absent from offline results since SPA-1; now absent universally). The `#statusPill` online/offline indicator is removed from the UI.

---

## 2026-11-15: spa1-ts-engine (SPA-1)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `spa1-ts-engine.md` | 1.0.0 | New. TypeScript `simulate(bullet, params)` in `static/physics/engine.ts` is the only in-page engine. Covers `Bullet`, `TrajectoryParams` (with reserved `latitudeDeg`, `azimuthDeg`, and `customDragTable`), `DragPoint`, `TrajectoryPoint`, `TrajectoryResult`, `TrajectoryInputError` validation, the golden-fixture behaviour lock, the TS toolchain, delete and keep lists, merge order for the BE and OPS changes, and the threat delta | Internal: **yes**. `simulateBullet`, `simulateBulletJS`, `engine-client.js`, and the Computing overlay are removed. Wire: no |
| `wasm-integration.md` | 1.0.1 | Status banner: superseded by `spa1-ts-engine.md` when SPA-1 merges | — |
| `wa12-custom-drag.md`, `wa13-coriolis.md` | 0.1.1 | Status banner: FE sections on hold. They reference `engine-client.js` and `toEngineParams`, which SPA-1 deletes | — |
| ADR 008 | — | New: TypeScript port as the sole engine. Supersedes ADR 005 on acceptance | — |

Wire-visible behaviour changes: **none** to REST or JSON-RPC. The browser no longer calls the `trajectory.batch` RPC from sweep mode (it computes locally). Locally computed results no longer include `spinDriftCm` or `densityAltitudeMeters`. Static assets lose `/assets/*.wasm` and `/assets/engine.worker-*.js`. The CSP drops `'wasm-unsafe-eval'` (SPA1-BE-2).

---

## 2026-11-09: wasm-integration (WA-3 gap, WA-4, WA-5)

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `wasm-integration.md` | 1.0.0 | New. Covers Vite `virtual:wasm-engine` bundling, `engine/stage.sh` staging, the worker protocol, the engine client, the 3-tier fallback chain, the async `simulateBullet` facade with `simulateBulletJS`, the `computeFn` injection into `tools.js`, the Computing overlay, the threat delta, and the Jest strategy | Internal only |
| `wasm-engine.md` | 1.2.0 | §5 worker protocol superseded by `wasm-integration.md` (module worker, integer `id`, `ready` message, `error.name`, `pagehide`). §4.4 generated d.ts filename corrected to `ballistics_engine.d.ts`. WA-5 checklist superseded | Protocol: yes in shape, but §5 was never implemented, so no consumers are affected |
| `wasm-build-pipeline.md` | 1.1.0 | WASM executions move to `generate-sources`. Staging via `engine/stage.sh` allowlist. `static/wasm/` becomes staging-only, and the browser loads hashed `/assets/*` | Build: yes (Maven phases, CI copy step). Wire: no |
| `adr-004-wasm-engine.md` | — | Status note: invariant 5 amended by ADR 005 | — |

Wire-visible behaviour changes: **none** to JSON-RPC/REST. Static assets gain `/assets/*.wasm` and `/assets/engine.worker-*.js`. No CSP change.

---

## 2026-11-03 — sprint-sh1-sh3-mh1-mh2-mh3-mh4-sh2

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `be-jsonrpc-contract.md` | 1.1.0 | `TrajectoryParams`: add optional `twistRateInchesPerTurn`. `TrajectoryPoint`: add required `spinDriftCm`. `TrajectoryResult`: add required `densityAltitudeMeters` | Wire: **additive only** — new required fields on response schemas; clients must handle them |
| `spin-drift.md` | 1.0.0 | New. SH-1 gyroscopic spin drift contract (BE + FE) | — |
| `density-altitude.md` | 1.0.0 | New. SH-3 density altitude output contract (BE) | — |
| `fe-sprint-notes.md` | 1.0.0 | New. FE implementation notes for MH-1, MH-3, MH-4, SH-2 | — |
| `catalog-expansion.md` | 1.0.0 | New. MH-2 — 30 new rounds for `bullets.yaml` | — |

Wire-visible behaviour changes (all non-breaking unless marked):
- `TrajectoryPoint` gains `spinDriftCm` (required `number`). Consumers that iterate known fields are unaffected; consumers that strictly validate the schema must add this field.
- `TrajectoryResult` gains `densityAltitudeMeters` (required `number`). Same note.
- `TrajectoryParams` gains optional `twistRateInchesPerTurn`. Existing requests that omit it continue to work and get `spinDriftCm = 0.0` on every point.

---

## 2026-11-01 — trajectory-service-refactor

| Contract | Version | Change | Breaking |
|---|---|---|---|
| `trajectory-service.md` | 1.0.0 | New. `TrajectoryService` API, cache key `{#bullet, #req}`, `UnknownBulletException`. Executor renamed to `trajectoryExecutor` | Internal: yes (controllers and engine signature). Wire: no |
| `rate-limit-config.md` | 1.0.0 | New. `app.ratelimit.*` properties, per-client + global buckets, `@RateLimited` interceptor, proxy IP extraction | See below |
| `physics-tables-bean.md` | 1.0.0 | New. `PhysicsTables` bean. `BallisticsEngine(PhysicsTables, MeterRegistry)` | Internal: yes. Wire: no |

Wire-visible behaviour changes (all non-breaking unless marked):
- 429 responses now have an `application/problem+json` body, and `Retry-After` is computed (≥ 1 s) instead of fixed at `60`.
- `POST /api/trajectories/custom` is now rate-limited (`SINGLE` tier) and can return 429.
- Requests that fail validation now consume a rate-limit token.
- A null or absent `bulletId` on `POST /api/trajectory` and on batch items returns 400 instead of 500.
- Pending approval, **breaking** (tightened validation): `CustomBulletRequest.name` `maxLength` 64.
