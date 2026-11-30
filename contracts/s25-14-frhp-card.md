# Contract: First-round hit probability (FRHP) card (S25-14)

**Version:** 1.0.0 · **Date:** 2026-11-29 · **Status:** Proposed. Q1 must be answered before the builder starts (§9).
**Owner:** architect · **Builder:** ux-frontend (there is no backend; the SPA is pure-browser)
**Wire impact:** none. All work is local, synchronous and on the main thread.

---

## 0. Goal, non-goals, files

**Goal.** Add a Tools-tab card. The user enters a target diameter and a system dispersion. The card shows the probability of a first-round hit at the zero range and at every trajectory step, and it calls out the ranges where FRHP falls to 95% and to 50%.

**Non-goals**
- No wind-call, range-estimation, aiming or MV-spread error terms (see §9 Q3).
- Inputs are not persisted to localStorage or URL state.
- No chart or sparkline (§5).
- No new physics in `app/physics/`. FRHP is a post-processing step on `rangeMeters` only.

**Corrections to the brief** (verified against the code)
- `ctx.results` does not exist. `getContext()` (`_getTruingContext`) returns only `{ baseBullet, bullet, req }`. Tool cards that depend on results receive them through a render call from `renderResults()` and `switchTab()`. **FRHP follows the MPBR card pattern** (`initMpbrTool` / `renderMpbrTool`), not the MV/BC-truing `getContext` pattern.
- The app has no 768 px breakpoint. The mobile breakpoint is `max-width: 900px` (`ballistics.css` §responsive), and this contract uses 900/901 px.

**Files**

| File | Change |
|---|---|
| `app/frhp.js` | **NEW.** Pure math and validation, with no DOM access (§1–§2, §7.1). Imported only by `tools.js`, so Rolldown bundles it into the lazy tools chunk. |
| `app/tools.js` | `initFrhpTool()`, `renderFrhpTool(results, req, unitSystem)`, added to the exports (§4). |
| `app/index.html` | `#frhpCard` markup directly after `#mpbrCard` (§3). |
| `app/ballistics.css` | FRHP classes (§3.3). Inline `style=` attributes are not allowed in generated markup. |
| `app/ballistics.js` | Unit-toggle registration and three call sites (§4.3). |
| `tests/frhp.test.js` | **NEW** (§7.1). |
| `tests/tools.test.js`, `tests/ballistics.test.js` | Additions (§7.2, §7.3). |
| `BACKLOG.md` | Mark S25-14 done in the same PR. |

---

## 1. `erf` approximation

### 1.1 Source and constants

**Abramowitz & Stegun, *Handbook of Mathematical Functions* (1964), eq. 7.1.26.** The rational approximation is valid for x ≥ 0, with |ε(x)| ≤ 1.5 × 10⁻⁷.

```
t      = 1 / (1 + p·x)
erf(x) = 1 − (a1·t + a2·t² + a3·t³ + a4·t⁴ + a5·t⁵) · e^(−x²) + ε(x)
```

Use these exact constants, copied character for character. Export them from `app/frhp.js` so the tests can pin them.

| Name | Value |
|---|---|
| `p`  | `0.3275911` |
| `a1` | `0.254829592` |
| `a2` | `-0.284496736` |
| `a3` | `1.421413741` |
| `a4` | `-1.453152027` |
| `a5` | `1.061405429` |

```js
export const ERF_P = 0.3275911;
export const ERF_A = Object.freeze([0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429]);
```

### 1.2 Required evaluation (Horner form plus odd extension)

```
erf(x):
  if x is NaN          → NaN
  s  = x < 0 ? −1 : 1          // -0 counts as positive
  ax = |x|
  t  = 1 / (1 + ERF_P · ax)
  poly = t · (a1 + t · (a2 + t · (a3 + t · (a4 + t · a5))))      // Horner, this nesting order
  return s · (1 − poly · Math.exp(−ax · ax))
```

- `erf(±Infinity)` falls out as `±1`, because t → 0 and exp → 0. No special case is needed.
- `erf(0)` returns about `1.0e-9`, not exactly 0, because Σaᵢ = 0.999999999. **Do not special-case it.** The tests allow for this value (§7.1), and range 0 is handled before `erf` is called (§2.3).
- Odd symmetry `erf(−x) === −erf(x)` must hold exactly. That follows from the sign-factor form above.

### 1.3 Worked example (fixed assertion)

`x = 1.0`:

| Step | Value |
|---|---|
| t = 1 / 1.3275911 | 0.753243977 |
| a4 + t·a5 | −0.65365478 |
| a3 + t·(…) | 0.92905222 |
| a2 + t·(…) | 0.41530625 |
| a1 + t·(…) | 0.56765653 |
| poly = t·(…) | 0.42758386 |
| × e⁻¹ (0.367879441) | 0.15729933 |
| **erf(1.0) ≈ 1 − 0.15729933** | **0.84270067** |
| true erf(1) | 0.8427007929 (|ε| ≈ 1.2 × 10⁻⁷ ✓) |

Test assertion: `expect(Math.abs(erf(1) - 0.8427007929497149)).toBeLessThanOrEqual(1.5e-7)`.

---

## 2. FRHP model and the `σ_linear` derivation

### 2.1 MOA to radians, step by step

1 MOA = 1/60 degree, and 1 degree = π/180 rad, so:

```
θ_rad = dispersion_moa × (1/60) × (π/180) = dispersion_moa × π / 10 800
```

- 1 MOA = 2.908882086657216 × 10⁻⁴ rad.
- `moaToRadians(moa)` **must** be written as `moa * Math.PI / 10800`. Do not use 3437.75, 1.047 or 0.000291 shortcuts.

### 2.2 Angular to linear dispersion

```
σ_linear_m = range_m × tan(θ_rad)
```

`sigmaLinearM(rangeM, dispersionMoa)` returns `rangeM * Math.tan(moaToRadians(dispersionMoa))`.

Sanity check: at 100 yd (91.44 m) and 1 MOA, σ = 0.02659882 m = **1.04720 in**. Since 3600·π/10 800 = π/3, this is the familiar "1 MOA ≈ 1.047 in at 100 yd".

### 2.3 Hit probability (Variant A, the formula in the AC, and the default)

```
r_target_m = target_diameter_cm / 100 / 2          // RADIUS in metres. Halve the TARGET only.
x          = r_target_m / (√2 · σ_linear_m)         // √2 is the erf normalisation, NOT a diameter factor
P          = erf(x)
```

Factor-of-2 rules (each one is pinned by a test in §7.1):
1. The dispersion input **is** σ (1-sigma, per axis). Do **not** halve it and do **not** double it.
2. Only the target diameter is halved.
3. `Math.SQRT2` sits in the denominator next to σ. It is not applied to r.

When σ = r, x = 1/√2 and P = 0.682689 (the "68%" rule). If you get 0.9545 instead, a factor of 2 has gone wrong.

`frhpProbability(rangeM, targetDiameterCm, dispersionMoa)` edge cases, in this order:
- any argument non-finite → `NaN`
- `targetDiameterCm <= 0` → `0`
- `rangeM <= 0` or `dispersionMoa <= 0` → `1` (σ = 0, so every shot hits)
- otherwise `erf(x)`

### 2.4 Crossover ranges (analytic, so they don't depend on the step size)

Solve P(R) = p for R: `R_p = r_target_m / (√2 · c_p · tan θ_rad)`, where `c_p = erfinv(p)`.

```js
export const FRHP_CROSSOVER_C = Object.freeze({ 95: 1.3859038243496777, 50: 0.4769362762044699 }); // erfinv(0.95), erfinv(0.5)
```

`frhpCrossoverRangeM(level, targetDiameterCm, dispersionMoa)` takes `level ∈ {95, 50}`. Any other level throws `RangeError`. It returns `Infinity` when `dispersionMoa <= 0`.

### 2.5 Variant B (circular Gaussian / Rayleigh). Use it only if the user approves Q1

The AC formula `erf(r/(√2σ))` is the probability of landing within ±r **along one axis**. For a round target with σ in both axes, the exact hit probability is the Rayleigh CDF. It uses the same `x`:

```
P = 1 − Math.exp(−x²)        c_p = √(−ln(1 − p)):  { 95: 1.7308183826022854, 50: 0.8325546111576977 }
```

If Variant B is chosen:
- `frhpProbability` uses this body.
- `FRHP_CROSSOVER_C` takes these values.
- The tooltip text switches (§8).
- §7.1 uses the B vectors.
- **`erf` and `ERF_*` are not shipped**, because they would be dead code and break the 100% coverage gate.

Nothing else in this contract changes.

---

## 3. Card HTML structure

### 3.1 Template

Use **`#mpbrCard`** as the template. Like FRHP, it is result-driven, has live inputs and no Calculate button, and renders on every simulation. Use the `field-error` / `role="alert"` pattern from `#bcTruingCard`. Use `<section>` like the truing cards.

### 3.2 Markup (insert directly after `#mpbrCard` in `app/index.html`)

```html
<!-- FRHP (S25-14) -->
<section class="tool-card" id="frhpCard" aria-labelledby="frhpTitle">
  <h3 class="tool-title" id="frhpTitle">FIRST-ROUND HIT PROBABILITY
    <span id="frhpInfo" title="{TOOLTIP §8}" aria-label="{TOOLTIP §8}">ℹ</span></h3>
  <div class="tool-row">
    <label for="frhpTargetCm">Target dia. (<span data-unit-kind="vitalZone">cm</span>)</label>
    <input type="number" id="frhpTargetCm" value="25" min="2.5" max="250" step="0.5"
           inputmode="decimal" aria-describedby="frhpError">
  </div>
  <div class="tool-row">
    <label for="frhpDispersionMoa">Dispersion (1σ, MOA)</label>
    <input type="number" id="frhpDispersionMoa" value="1.0" min="0.1" max="10" step="0.1"
           inputmode="decimal" aria-describedby="frhpError">
  </div>
  <small class="field-error" id="frhpError" role="alert"></small>
  <div class="tool-results" id="frhpSummary" aria-live="polite"></div>
  <p class="tool-note" id="frhpAssumption">Normal dispersion only. Excludes wind &amp; ranging error.</p>
  <div id="frhpCompare" hidden>
    <table id="frhpCompareTable" class="frhp-table"></table>
  </div>
  <details id="frhpTableDetails">
    <summary>Per-range table: <span id="frhpTableBullet"></span></summary>
    <div id="frhpTableWrap" class="frhp-table-wrap">
      <table id="frhpTable" class="frhp-table"></table>
    </div>
  </details>
</section>
```

| id | Purpose |
|---|---|
| `frhpTargetCm` | Target diameter, displayed in `vitalZone` units (cm or in) |
| `frhpDispersionMoa` | 1σ dispersion in MOA. Has no unit kind (MOA in both systems) |
| `frhpError` | Inline validation message |
| `frhpSummary` | Holds `#frhpR95` and `#frhpR50` (built by JS; §4.2) |
| `frhpCompare` / `frhpCompareTable` | Multi-bullet 95% rows (§6) |
| `frhpTableDetails` / `frhpTableBullet` / `frhpTable` | Per-range table for `results[0]` (§5) |

**Default target.** The stored value is 25 cm, which the unit toggle shows as 9.8 in in imperial (the same behaviour as `mpbrVitalCm`). The AC asks for "10 in / 25 cm", but a single canonical metric value can't give both. I chose metric-first to match every other unit-aware input.

### 3.3 CSS (`app/ballistics.css`, Tools panel section)

- `.frhp-table-wrap { max-height: 320px; overflow-y: auto; -webkit-overflow-scrolling: touch; }`
- `.frhp-table { width: 100%; border-collapse: collapse; }`. Cells use the same mono font and `var(--font-xs)` as the tools.
- `#frhpTable thead th { position: sticky; top: 0; background: var(--panel); }`
- Row band classes: `.frhp-band-hi` (P ≥ 0.95, `color: var(--accent)`), `.frhp-band-mid` (default text), `.frhp-band-lo` (P < 0.5, `color: var(--accent2)`). Colour is never the only cue, because the Limit column carries text.
- `.tool-note`: dim, `var(--font-xs)`, `margin: 4px 0`. The rule is new: the class is already used by `#dopeClickNote` but has no styling yet.
- No print rule is needed. The existing `.tool-card:not(#dopeCard) { display:none }` already hides the card.

---

## 4. Integration (`tools.js` and `ballistics.js`)

### 4.1 Data source

- **Range per step:** `results[i].points[j].rangeMeters`. This is `TrajectoryPoint.rangeMeters` (number, metres) in `app/physics/types.ts`, and it is present on every point. No other point field is read. `energyJoules` is not used.
- **Order:** `results` follow `selectedIds` insertion order (`computeClientSide` maps `req.bulletIds`, and `renderCharts` only filters). So `results[0]` is the first selected bullet, which matches `_getTruingContext`.
- **Zero range:** `req?.zeroRangeMeters ?? results[0].request?.zeroRangeMeters`. When this is not finite or ≤ 0 (for example after a JSON import, where `req = {}`), no zero row is added.
- **Bullet's simulated extent:** `lastRangeM(r) = r.points[r.points.length − 1].rangeMeters`.

### 4.2 `app/tools.js`

Module state is `let _lastFrhpResults = null, _lastFrhpReq = null;`.

**`initFrhpTool()`**
- Return early if `#frhpTargetCm` is missing.
- On `input` and `change` of both inputs, re-render: `if (_lastFrhpResults) renderFrhpTool(_lastFrhpResults, _lastFrhpReq, _toolsUnitSystem)`.
- Set the initial `<details>` state (§5): `open = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 901px)').matches`.

**`renderFrhpTool(results, req, unitSystem = 'metric')`**
1. `sys = normalizeUnitSystem(unitSystem)`. Set `_toolsUnitSystem = sys`, `_lastFrhpResults = results`, `_lastFrhpReq = req`.
2. If `#frhpSummary` is missing, return.
3. If `!results?.length` or `!results[0].points?.length`: set the summary text to `Run a simulation to see hit probability.`, clear both tables, hide `#frhpCompare`, and return.
4. Call `validateFrhpInputs(targetEl.value, dispEl.value, sys)` (§7.1).
   - **Invalid:** set `#frhpError` text, set `aria-invalid="true"` on the failing input and remove it from the other, clear the summary and both tables, hide `#frhpCompare`, and return.
   - **Valid:** clear `#frhpError` and remove `aria-invalid` from both inputs.
5. Read the canonical target with `readMetricInputValue(targetEl, 'vitalZone', sys)` (from `units.js`). This avoids toggle drift. Do not use `fromDisplay(parseFloat(...))`. Read dispersion as `+dispEl.value`.
6. **Summary.** For level 95, then 50, compute `R = frhpCrossoverRangeM(level, cm, moa)`.
   - If `R > lastRangeM(results[0])`, the value text is `> ${fmtRange(lastRangeM)} ${rUnit}`.
   - Otherwise it is `${fmtRange(R)} ${rUnit}`.
   - Build `<span class="tool-label">95% FRHP to</span><span class="tool-value" id="frhpR95">…</span>`, and the same with `50%` / `id="frhpR50"`.
   - `fmtRange(m) = Math.round(toDisplay('range', m, sys))`.
7. **Comparison** (§6).
8. **Per-range table** (§5).
9. **DOM construction:** use `createElement` and `textContent` only. Bullet names come from user-editable custom bullets and from imported JSON, so they must never be interpolated into `innerHTML`.

Add `initFrhpTool` and `renderFrhpTool` to the second `export { … }` list.

### 4.3 `app/ballistics.js`

- `ALL_UNIT_INPUTS`: add `frhpTargetCm: 'vitalZone'`.
- `UNIT_INPUT_CONFIG`: add `frhpTargetCm: { kind: 'vitalZone', metric: { min: '2.5', max: '250', step: '0.5' }, imperial: { min: '1', max: '100', step: '0.1' } }`. These values must equal `FRHP_TARGET_BOUNDS` (§7.1).
- `_ensureToolsLoaded()`: call `toolsMod.initFrhpTool();` right after `initMpbrTool()`.
- `renderResults()`, in the tools-active branch: call `toolsMod.renderFrhpTool(results, req, sys);` right after `renderMpbrTool`.
- `switchTab('tools')`, in the `_dopeDirty` branch: call `toolsMod.renderFrhpTool(pendingResults, _pendingDopeReq, unitSystem);` right after `renderMpbrTool`.

The unit toggle needs no extra wiring. `setUnitSystem` converts the input value, relabels the `data-unit-kind` span, and calls `renderResults(lastResults, …)`, which re-renders FRHP.

---

## 5. Mobile UX decision: always render the full table, inside a native `<details>` with a height-capped scroller

**Decision.** This is option (a), with two constraints:
1. The per-range table always renders in full (every step), inside `#frhpTableWrap`, which has `max-height: 320px` and `overflow-y: auto` with a sticky header.
2. The table sits in a native `<details id="frhpTableDetails">`. It starts **open at ≥ 901 px** and **closed at ≤ 900 px**, set once in `initFrhpTool`. It is not re-evaluated on resize, and the user's toggle wins for the session. No state is persisted.

**Why.**
- The Tools grid is `repeat(auto-fill, minmax(280px, 1fr))`, and grid rows stretch. An uncapped table of up to 200 rows (2000 m at a 10 m step) would stretch the neighbouring cards on desktop and push every card below it a long way down on a phone. The 320 px cap fixes both.
- The 95%/50% verdict, which is what most users want, is always visible in `#frhpSummary` above the fold. On a phone the table stays one tap away.
- A sparkline (option b) would need a canvas or SVG renderer. Chart.js lives in the charts chunk, so this would either add weight to the tools chunk or introduce a new pattern.
- Pagination (option c) is a new pattern and hides the crossover rows behind page turns.
- `<details>` is already used in the app (`#recentCombos`). It is keyboard- and screen-reader-accessible with zero JS state.
- The existing DOPE card also renders its full table (in `#dopeTableWrap`, `overflow-x:auto`), so (a) is the established Tools pattern.

**Table layout (`#frhpTable`)**
- `<thead>`: `Range (${rUnit})` | `FRHP` | `Limit`. All header cells use `scope="col"`.
- One `<tbody>` row per `buildFrhpRows(...)` entry (§7.1).
  - Range cell: `fmtRange(rangeM)`, plus the suffix ` (zero)` when `isZero`.
  - FRHP cell: `(p * 100).toFixed(1) + '%'`. Values like 0.99998 show as `100.0%`.
- Row class: `frhp-band-hi` if p ≥ 0.95, `frhp-band-lo` if p < 0.5, otherwise `frhp-band-mid`. Compare on the unrounded p.
- **Limit column:**
  - The **last row with p ≥ 0.95** gets the text `95%` and `data-frhp-limit="95"`.
  - The **last row with p ≥ 0.5** gets `50%` and `data-frhp-limit="50"`.
  - If both land on the same row, the text is `95% · 50%` and `data-frhp-limit="95 50"`.
  - Every other row's Limit cell is empty.
  - If no row reaches a threshold, no row is marked for it. The summary still shows the analytic value.
- `#frhpTableBullet.textContent = results[0].bullet.name`.

---

## 6. Multi-bullet comparison rows

- **Shown only when `results.length ≥ 2`.** Then `#frhpCompare` loses `hidden`; otherwise it gets `hidden` and the table is emptied.
- **Position:** directly below `#frhpSummary` and `#frhpAssumption`, above the per-range `<details>`.
- **Content:** `<thead>` is `Bullet` | `95% FRHP to (${rUnit})`. There is one `<tbody>` row per result, in `results` order, each with `data-bullet-index="${i}"`.
  - Cell 1 is `r.bullet.name`.
  - Cell 2 is `fmtRange(R95)` when `R95 ≤ lastRangeM(r)`, otherwise `> ${fmtRange(lastRangeM(r))}`.
  - Here `R95 = frhpCrossoverRangeM(95, cm, moa)`.
- **Note:** with the AC formula, R95 does **not** depend on the bullet. Rows differ only when a bullet's trajectory ends early (the engine's `vx` stop, or an imported short result). See §9 Q3.

---

## 7. Test outline (Jest, 100% line/branch/function coverage required)

### 7.1 `tests/frhp.test.js` (new). Public API of `app/frhp.js`

```
ERF_P, ERF_A, erf(x), moaToRadians(moa), sigmaLinearM(rangeM, moa),
FRHP_CROSSOVER_C, frhpProbability(rangeM, targetDiameterCm, moa),
frhpCrossoverRangeM(level, targetDiameterCm, moa),
buildFrhpRows(points, zeroRangeM, targetDiameterCm, moa) → [{ rangeM, p, isZero }],
FRHP_TARGET_BOUNDS = { metric: { min: 2.5, max: 250 }, imperial: { min: 1, max: 100 } },
FRHP_DISPERSION_BOUNDS = { min: 0.1, max: 10 },
validateFrhpInputs(targetRaw, dispersionRaw, unitSystem) → { ok: true } | { ok: false, field: 'target'|'dispersion', error }
```

**`buildFrhpRows` rules**
- Take every point with `rangeMeters > 0`.
- If `zeroRangeM` is finite and > 0:
  - If a point lies within 1e-6 m of it, mark that point `isZero: true`.
  - Otherwise insert a row at `zeroRangeM` with `isZero: true`.
- Sort ascending by `rangeM`. `p = frhpProbability(rangeM, …)`.

**`validateFrhpInputs` rules**
- Empty, non-finite or out-of-bounds (inclusive bounds, checked in **display** units for the active system) fails.
- The target is checked before dispersion, and the first failure is returned.
- Exact error strings:
  - `Target diameter must be between 2.5 and 250 cm.`
  - `Target diameter must be between 1 and 100 in.`
  - `Dispersion must be between 0.1 and 10 MOA.`

**`erf`**
- Pin the coefficients: `ERF_P === 0.3275911`, and `ERF_A` deep-equals the §1.1 array and is frozen.
- Accuracy: for each (x, ref) below, assert `|erf(x) − ref| ≤ 1.5e-7`:

  | x | ref (true erf) |
  |---|---|
  | 0.1 | 0.1124629160182849 |
  | 0.5 | 0.5204998778130465 |
  | 1 | 0.8427007929497149 (§1.3) |
  | 1.5 | 0.9661051464753108 |
  | 2 | 0.9953222650189527 |
  | 3 | 0.9999779095030014 |
  | `Math.SQRT1_2` | 0.6826894921370859 |
  | `Math.SQRT2` | 0.9544997361036416 |
  | `FRHP_CROSSOVER_C[95]` | 0.95 |
  | `FRHP_CROSSOVER_C[50]` | 0.5 |
- `Math.abs(erf(0)) < 1e-8`.
- Odd symmetry: `erf(-x) === -erf(x)` for x ∈ {0.3, 1, 2.5}.
- `erf(Infinity) === 1`, `erf(-Infinity) === -1`, `Number.isNaN(erf(NaN))`.

**`moaToRadians` / `sigmaLinearM`**
- `moaToRadians(1)` toBeCloseTo `2.908882086657216e-4`, 15 digits.
- `moaToRadians(60)` toBeCloseTo `Math.PI / 180`, 15 digits.
- `sigmaLinearM(100, 1)` toBeCloseTo `0.0290888217`, 9 digits.
- `sigmaLinearM(91.44, 1) / 0.0254` toBeCloseTo `1.04720`, 4 digits (the 100 yd check).
- `sigmaLinearM(0, 1) === 0`.

**Factor-of-2 guards** (with `R1 = 0.125 / Math.tan(Math.PI / 10800)` ≈ 429.718 m, target 25 cm, 1 MOA, so σ(R1) = r)
- `frhpProbability(R1, 25, 1)` is within 1.5e-7 of `0.6826894921`. A result of 0.9545 means a factor of 2 has gone wrong.
- `frhpProbability(R1 / 2, 25, 1)` is within 1.5e-7 of `0.9544997361`.
- `frhpProbability(R1 / 3, 25, 1)` is within 1.5e-7 of `0.9973002039`.
- Scale invariance:
  - `frhpProbability(2*R, 50, 1)` equals `frhpProbability(R, 25, 1)` within 1e-12 (exact geometry).
  - `frhpProbability(2*R, 25, 0.5)` equals `frhpProbability(R, 25, 1)` within 1e-7. The tolerance is looser because tan(θ/2) ≠ tan(θ)/2, a difference of about θ²/4.

**`frhpProbability` edge cases**
- Range 0 or −5 returns `1`.
- Target 0 returns `0`.
- Dispersion 0 returns `1`.
- `NaN` or `Infinity` in any argument returns `NaN`.

**Fixed vector (Variant A).** Target 25 cm, 1 MOA, metric. With K = r/(√2·tan θ) = 303.8567 m, x = K/R. Assert toBeCloseTo(p, 4):

| Range (m) | p | Display |
|---|---|---|
| 100 | > 0.9999 (assert `> 0.9999`) | 100.0% |
| 200 | 0.968333 | 96.8% |
| 300 | 0.847969 | 84.8% |
| 400 | 0.717310 | 71.7% |
| 500 | 0.609900 | 61.0% |
| 600 | 0.526131 | 52.6% |
| 700 | 0.460708 | 46.1% |
| 800 | 0.408835 | 40.9% |
| 900 | 0.366969 | 36.7% |
| 1000 | 0.332599 | 33.3% |

**Crossovers (A)**, same inputs
- `frhpCrossoverRangeM(95, 25, 1)` toBeCloseTo `219.25`, 1 digit.
- `frhpCrossoverRangeM(50, 25, 1)` toBeCloseTo `637.10`, 1 digit.
- Round trip: `frhpProbability(frhpCrossoverRangeM(95, c, m), c, m)` is within 1.5e-7 of 0.95, for (c, m) ∈ {(25, 1), (10, 0.5), (250, 10)}.
- Level 90 throws `RangeError`. Dispersion 0 returns `Infinity`.

**Variant B vectors** (replace the two blocks above only if Q1 = B)

| Case | Expected | Precision |
|---|---|---|
| p at 200 m | 0.900562 | toBeCloseTo, 4 |
| p at 300 m | 0.641518 | toBeCloseTo, 4 |
| p at 400 m | 0.438451 | toBeCloseTo, 4 |
| p at 500 m | 0.308793 | toBeCloseTo, 4 |
| p at R1 | `1 − Math.exp(−0.5)` = 0.3934693 | within 1e-12 |
| R95 | 175.56 | toBeCloseTo, 1 |
| R50 | 364.97 | toBeCloseTo, 1 |

**`buildFrhpRows`**
- Points 0…1000 step 100, zero 100: 10 rows, row at 100 has `isZero`, and no 0-m row.
- Zero 150: 11 rows, with an inserted row at 150 (`isZero`, p toBeCloseTo 0.99583, 4 → displays `99.6%`).
- Zero `undefined` or `0`: no `isZero` row.

**`validateFrhpInputs`**
- Both bounds are inclusive and pass: `'2.5'`/`'250'` metric and `'1'`/`'100'` imperial; dispersion `'0.1'`/`'10'`.
- Each of the following returns the matching field and exact string: `''`, `'abc'`, `'2.4'`, `'251'` (metric), `'0.9'`, `'101'` (imperial), and dispersion `'0.09'`, `'10.1'`, `''`.
- When both inputs are bad, `field === 'target'`.

### 7.2 `tests/tools.test.js` additions (jsdom, with the §3.2 markup injected)

- `renderFrhpTool` handles `null`, `[]`, and a result with `points: []` without throwing, and shows the empty-state text.
- **Metric**, one result (points 0–1000/100, `req.zeroRangeMeters = 100`), defaults 25 / 1.0:
  - `#frhpR95` = `219 m`, `#frhpR50` = `637 m`.
  - `#frhpTable` has 10 body rows. The row at 100 has its range cell ending ` (zero)` and FRHP `100.0%`. The 500 row shows `61.0%`.
  - The 200 row has `data-frhp-limit="95"` and class `frhp-band-hi`. The 600 row has `data-frhp-limit="50"`. The 700 row has `frhp-band-lo`.
  - `#frhpCompare` is `hidden`.
- **Imperial**: target input `'10'`, dispersion `'1'`, `unitSystem 'imperial'`, same points: `#frhpR95` = `244 yd`, `#frhpR50` = `708 yd`, and the header reads `Range (yd)`.
- **Clip**: points only to 200 m: `#frhpR50` = `> 200 m`.
- **Multi-bullet**: results A (to 1000 m) and B (to 200 m): `#frhpCompare` not hidden, 2 body rows. A's row has `219`, B's row has `> 200`. The table caption span `#frhpTableBullet` shows A's name only.
- **XSS**: a bullet named `<img src=x onerror=alert(1)>` renders as literal text in `#frhpTableBullet` and the compare row, and `querySelector('img')` is null.
- **Validation**: setting `#frhpTargetCm` to `'300'` and dispatching `input` shows the exact metric error in `#frhpError`, sets `aria-invalid="true"` on the target only, and empties `#frhpTable`. Fixing it clears the error and `aria-invalid` and re-renders.
- **Live update**: `initFrhpTool()`, render, change dispersion to `'2'`, dispatch `change`: `#frhpR95` = `110 m` (R95 halves, 219.25/2 = 109.6 → 110). Before any render, an input event is a no-op.
- **`<details>` initial state**:
  - `window.matchMedia` mocked to match gives `open === true`.
  - Mocked not to match gives `false`.
  - `matchMedia` undefined gives `false`.
  - Missing `#frhpTargetCm` makes `initFrhpTool` return without throwing.

### 7.3 `tests/ballistics.test.js` additions

- With the Tools panel active, `renderResults` calls `renderFrhpTool(results, req, sys)`.
- `switchTab('tools')` with dirty results calls it with `_pendingDopeReq`.
- `_ensureToolsLoaded` calls `initFrhpTool` exactly once.
- Unit toggle metric→imperial→metric on `#frhpTargetCm`: 25 → 9.8 → 25 with no drift (canonical round trip), and `min`/`max`/`step` attributes match `UNIT_INPUT_CONFIG` for each system.

---

## 8. Circular-Gaussian disclosure

**Decision.** Use both:
- an **ℹ `title` tooltip** in the card header, following the existing `<span title="…">ℹ</span>` pattern from the sidebar labels, with `aria-label` set to the same text;
- a short **always-visible note** `#frhpAssumption`.

`title` tooltips don't appear on touch screens or on keyboard focus, so the visible note carries the essential caveat on mobile.

**Tooltip text, Variant A (default):**
> Assumes shot dispersion is normally distributed with 1σ equal to the dispersion you enter (MOA), centred on the aim point and measured along one axis: P = erf(r ÷ (√2·σ)). Ignores wind-call, range-estimation and aiming error, so real-world hit rates will be lower.

**Tooltip text, Variant B (if Q1 = B):**
> Assumes circular Gaussian dispersion: shots are normally distributed with 1σ equal to the dispersion you enter (MOA) in both axes, centred on the aim point: P = 1 − e^(−r²/2σ²). Ignores wind-call, range-estimation and aiming error, so real-world hit rates will be lower.

The visible note is the same in both variants: `Normal dispersion only. Excludes wind & ranging error.`

Under Variant A, the tooltip must **not** say "circular Gaussian", because the AC formula is one-axis.

---

## 9. Open questions (need the user)

1. **Q1. Model (blocking).** The AC formula `erf(r/(√2σ))` gives one-axis hit probability. For a round target with σ in both axes (circular Gaussian), the exact result is `1 − exp(−r²/2σ²)`. With A, the 95% range comes out **25% longer** (219 m vs 176 m at 25 cm / 1 MOA), so A overstates FRHP on round targets.
   - **Architect recommends B**, because the story's purpose is "a true effective-range verdict".
   - Both variants are fully specified here (§2.5, §7.1, §8). If the user doesn't answer, build A as written in the AC.
2. **Q2. Dispersion meaning.** The input is labelled `1σ, MOA` as the AC formula requires. Many shooters think in 5-shot group size (extreme spread ≈ 3σ). Should a later story add a "group size" input mode that converts to σ?
3. **Q3. Bullet independence.** With either variant, P depends only on range, target and dispersion, so the multi-bullet comparison rows are identical unless a trajectory ends early. Making the comparison meaningful needs per-bullet error terms, for example a wind-call σ from each bullet's `windDriftCm` per km/h, or a velocity-spread σ from drop sensitivity. That would be a follow-up story; it is out of scope here.

---

## 10. Threat model (STRIDE-lite)

**Assets:** the integrity of the displayed FRHP, and the DOM. Trust boundaries: user inputs, and imported JSON results (bullet names, points).

| Threat | Risk | Required mitigation |
|---|---|---|
| **T**ampering / XSS through a bullet name from a custom bullet or imported JSON | High impact | Build all FRHP DOM with `createElement`/`textContent`; no `innerHTML` interpolation (§4.2 step 9). Covered by the XSS test in §7.2. |
| **D**oS through extreme inputs | Low | Inclusive bounds (§7.1). Out-of-range or non-finite values never reach the math. Row count is bounded by `points.length`, which is already bounded by the engine and import sanitisation. |
| **I**nfo disclosure | None | No storage, URL, network or logging. |
| Misleading output (safety-adjacent) | Medium | Disclosure in §8. The model choice is in Q1. Crossovers are analytic, so they don't depend on the step size. |

---

## 11. Frontend tasks and acceptance criteria

| # | Task | Done when |
|---|---|---|
| F1 | `app/frhp.js` per §1, §2 and §7.1 | Every assertion in `tests/frhp.test.js` passes, at 100% coverage |
| F2 | Card markup (§3.2) and CSS (§3.3) | The ids in §3.2 exist; there are no inline `style=` attributes in generated markup |
| F3 | `initFrhpTool` / `renderFrhpTool` (§4.2, §5, §6) | §7.2 passes |
| F4 | `ballistics.js` wiring (§4.3) | §7.3 passes; the unit toggle round-trips with no drift |
| F5 | Disclosure (§8) using the text for the chosen variant | Tooltip and note present |
| F6 | BACKLOG: S25-14 marked done | Included in the same PR |

**Backend tasks:** none.
