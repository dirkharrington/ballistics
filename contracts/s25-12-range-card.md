# Contract: Printable step-interval range card (S25-12)

**Version:** 1.3.1 · **Date:** 2026-12-06 · **Status:** Proposed. The builder can start with the defaults in §10. Q1 and Q2 are non-blocking; Q3 is resolved; Q4 is new and non-blocking.

**1.3.1 amendments (documentation only; catches up with UX-DOPE-WIND-SIGN, PR #265, and UX-DOPE-PRINT).** Columns 4 and 5 are now `Drift ({unit})` and `Drift MOA` (§3.1, RC1, RC2). A legend `#rangeCardLegend` reads `Drift and Drift MOA columns: + = bullet drifts right.` and is hidden while the empty state shows (§3.4, §4.1, §4.3). Print column headers wrap (§5.1, §5.1a). Values and signs are unchanged.

**1.3.0 amendments (PR #249 head 90e3419). Two code changes:**
- **A9 No `lastReq` fallback (devsecops Medium).** After compute → import → unit toggle, `setUnitSystem` passes the stale `lastReq` with the imported results. The 1.1.0 fallback then printed the previous run's zero, wind and max range over imported rows and cut them at the old cap. Conditions now come **only** from `results[0].request` when it has a usable zero; otherwise there are none. The row cap for a result without a request comes from the imported top-level `maxRangeMeters`. `req` is no longer read. §4.2 step 3, RC17 rewritten, new RC29. The alternative, resetting `lastReq` on import, was rejected: sweep and truing read `lastReq`, and the card should not depend on that global.
- **A10 Fail-closed withholding.** The card withheld only an exact `'unverified'`. It now uses `isElevationTrusted`/`isWindTrusted` from `provenance.js`, the single fail-closed rule in `elevation-line-of-sight.md` §6.6 (1.3.0): a value is trusted only if provenance is absent, or the axis is exactly `'verified'` or `'corrected'`. §3.2, RC25. This needs PR #252 (ELEV-2) underneath, which the integration-branch order already provides.

**1.2.0 amendments (PR #249 rework, head 996a309). The contract catches up with three review fixes:**
- **A6 Fourth call site.** `setUnitSystem` re-renders the card during a sweep (§4.4). Already implemented; add test B-RC5.
- **A7 Print continuation.** Print-only rows carry the title, the conditions and "(continued)" headings; the print rules are listed (§4.2 step 4a, §5.1). Already implemented; add RC27, RC28, CSS-RC3. The row-count logic assumes A5 portrait at 100 % scale (§5.1a, Q4).
- **A8 Note-row colour.** `--text-dim` is 3.2:1 on `--panel` in the dark theme, which fails WCAG 1.4.3 AA. Note rows now use `--text` plus italics (§4.3). **One CSS line to change.**

**1.1.0 amendments (rework PR #249 against these):**
- **A1 Wind sign in the test vectors.** Since PR #247, wind from 90° gives *negative* drift. Fixture P500 now has `windDriftCm: -30.0`; RC3 and RC4 change to match (§8.1).
- **A2 Conditions source (devsecops Medium finding).** `lastReq` is assigned before a run succeeds (`ballistics.js` line 767), so a failed run followed by a unit toggle printed the failed run's conditions above the previous results. §4.2 step 3 now prefers `results[0].request` (the exact object the results were computed from) and falls back to `req` only when the result has none (imports). RC17 is rewritten.
- **A3 Q3 corrected.** At 1000 m / 25 m, two bullets print on **two** pages, not one (§0, §10).
- **A4 Elevation (ELEV-1, `elevation-line-of-sight.md`).** `dropCm` is the path relative to the line of sight. The conditions line adds the sight height and angle, because elevation now depends on them (§3.3). Imported results whose elevation or wind could not be verified are withheld (§3.2, RC25).
- **A5 Merge order.** This card prints elevation, so it must not reach `main` before ELEV-1 (`elevation-line-of-sight.md` §10.3).
**Owner:** architect · **Builder:** ux-frontend (there is no backend; the SPA is pure-browser)
**Wire impact:** none. All work is local, synchronous DOM rendering on the main thread. No storage, URL or network change.

---

## 0. Goal, non-goals, files

**Goal.** Add a "Range Card" to the Tools tab. It shows one row per trajectory step, from 0 to `maxRange`, for every selected bullet: range, drop (linear and MOA), wind drift (linear and MOA), velocity and energy. A **Print Range Card** button prints only this card. The existing **Print DOPE** button and the browser's own print command (Ctrl/Cmd+P) keep printing only the DOPE card, as they do today.

**Non-goals**
- No interpolation. Rows are the engine's own step points.
- No MRAD, click or TOF columns (see §10 Q1).
- No COPY TEXT or CSV export of the range card. The sidebar CSV export already covers step data.
- No persistence of anything to localStorage or URL state.
- No change to `app/table.js`, the Data tab, or the DOPE card logic in `tools.js`.

**Corrections to the story** (checked against the code)
- **Packed `Float64Array`.** The slot layout in the story is right. `app/physics/packed-points.ts` uses `POINT_STRIDE = 9` with slots `[0] rangeMeters, [1] dropCm, [2] velocityMps, [3] energyJoules, [4] windDriftCm, [5] timeOfFlightSec, [6] spinDriftCm, [7] coriolisDeflectionCm, [8] coriolisVerticalCm`. **However, the main thread never sees that buffer.** `engine-async.ts` calls `unpackPoints()` before it resolves `simulateAsync`, and both cached results and imported JSON results are plain object arrays. The range card therefore reads `results[i].points[j].rangeMeters / dropCm / windDriftCm / velocityMps / energyJoules`, the `TrajectoryPoint` fields in `app/physics/types.ts`. It must **not** read a packed buffer. (The same correction applies to the S25-8 note "POINT_STRIDE slot [3]".)
- **Rows are not exact multiples of the step.** The engine steps in yards (`stepYd = stepMeters / 0.9144`) and rounds `rangeMeters` to 0.1 m, so a 25 m step yields 925, 950.1, 975.1, 1000 (see `tests/fixtures/spa1-golden.json`). Display values are rounded to whole units (§3).
- **The engine can emit one point past `maxRange`.** The loop condition is `x/3 <= maxRangeYd + stepYd`, so a point at `maxRange + step` is possible, though rare. Rows are filtered to `rangeMeters <= maxRangeMeters + 0.5` (§3.2).
- **The trajectory can end early.** The loop stops when the horizontal speed drops below 100 ft/s (`MIN_VEL_FPS`). §4.2 adds a note row for that case.
- **"Single page" is not always possible.** At the default 1000 m / 25 m, one bullet is 41 step rows plus its heading and fits a page. Two bullets print on **two pages**: each section is kept together (`break-inside: avoid-page`), and two sections don't fit one sheet (corrected in 1.1.0; 1.0.0 said two fit). At 2000 m / 10 m with 5 bullets it is 1005 rows. Print CSS repeats the header on each page and avoids splitting rows (§5). See §10 Q3.

**Files**

| File | Change |
|---|---|
| `app/range-card.js` | **NEW.** Pure row and format builders plus DOM rendering and print wiring (§2–§5). Imported only by `tools.js`, so Rolldown bundles it into the lazy tools chunk. |
| `app/tools.js` | **One line only**, at the end of the file: `export { initRangeCard, renderRangeCard } from './range-card.js';` |
| `app/index.html` | `#rangeCard` markup as the **last** child of `.tools-grid`, after the Unit converter card (§4.1). |
| `app/ballistics.css` | Screen rules (§4.3) plus a **new, separate** `@media print` block appended after the existing one (§5). The existing print block is **not edited**. |
| `app/ballistics.js` | Three call sites (§4.4). No new state. |
| `package.json` | Add `"app/range-card.js"` to `jest.collectCoverageFrom`, **directly after `"app/tools.js"`**. It is an explicit list, so a new module is not covered unless it is added. S25-13 inserts after `"app/drag-csv.js"`, so the two hunks do not touch. |
| `tests/range-card.test.js` | **NEW** (§8.1). |
| `tests/ballistics.test.js`, `tests/css-perf.test.js` | Additions (§8.2, §8.3). |
| `BACKLOG.md` | Mark S25-12 done in the same PR. |

---

## 1. Decision: a new `app/range-card.js`, not a new export in `app/table.js`

**Decision.** Create `app/range-card.js` and re-export its two entry points from `tools.js`.

**Why**
1. **Bundle placement.** `table.js` is imported statically by `ballistics.js` (`import { renderTable, … } from './table.js'`), so it is in the critical-path main chunk. The range card is a Tools-tab feature. Putting it in `range-card.js` and importing it only from `tools.js` keeps it in the lazy tools chunk (PERF-28), like `frhp.js`.
2. **Different rendering model.** `table.js` owns Data-tab state (sort column, row cache, rAF chunking, dirty flag) and builds rows as HTML strings with `escapeHtml`. The range card needs none of that state. Its section headings carry untrusted bullet names (§7), so it uses `createElement`/`textContent`, as `renderFrhpTool` does. Mixing the two models in one module invites a future `innerHTML` regression.
3. **Lifecycle fit.** The range card renders with the other Tools cards through the existing `_dopeDirty` deferral in `renderResults` and `switchTab`. `table.js` renders through `setTablePendingResults`/`flushTableIfDirty` for the Data tab. Putting the range card in `table.js` would force either a second dirty flag in `table.js` or an import from `tools.js` into `table.js`.
4. **Parallel-work overlap.** S25-6 edits `_buildDopeTable`/`_copyDopeText` in `tools.js`, and S25-8 adds a card to `tools.js`. A separate file keeps this story's `tools.js` change to one line.

**Main alternative considered: `export function renderRangeCard` in `table.js`.** It would reuse `_formatTableRow`'s unit formatting and avoid a new file. It was rejected because the formatting reuse is small (it is `toDisplay` + `unitLabel` either way), and the cost is the main-chunk weight, the `innerHTML` row model, and the coupling to Data-tab state described above.

**Alternative wiring considered: a separate lazy chunk** (`_lazyLoad('rangeCard', …)` in `ballistics.js`). It was rejected because it adds a fourth lazy loader, a `_resetState` entry and a new failure path, while the range card only ever renders when the tools chunk is already loaded.

---

## 2. Public API of `app/range-card.js`

```js
import { normalizeUnitSystem, toDisplay, unitLabel } from './units.js';
import { computeAdjustments } from './prefs.js';

/** Class set on <html> while a range-card print is in progress. */
export const RANGE_CARD_PRINT_CLASS = 'print-range-card';

/** @returns {string[]} the 7 column header labels for `unitSystem` (§3.1). */
export function rangeCardHeaders(unitSystem);

/**
 * @param {object[]} points           TrajectoryPoint objects (not a packed buffer)
 * @param {number}   [maxRangeMeters] rows with rangeMeters > maxRangeMeters + 0.5 are dropped; non-finite or ≤ 0 means no cap
 * @param {'metric'|'imperial'} [unitSystem='metric']
 * @param {{ elevation?: string, wind?: string }} [provenance]  result.provenance of an imported result (1.1.0); absent = trusted
 * @returns {RangeCardRow[]}
 */
export function buildRangeCardRows(points, maxRangeMeters, unitSystem = 'metric', provenance = undefined);

/** @returns {string} the conditions line (§3.3), or '' when the request lacks required fields. */
export function formatRangeCardConditions(req, unitSystem = 'metric');

/** Wire #rangeCardPrintBtn and the window beforeprint/afterprint listeners (§5.2). Call once. */
export function initRangeCard();

/**
 * Render (or re-render) #rangeCardTable from the latest results.
 * @param {object[]|null} results
 * @param {object|null}   _req       ignored since 1.3.0 (kept so call sites don't change); conditions come only from results[0].request (§4.2 step 3)
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
export function renderRangeCard(results, req, unitSystem = 'metric');
```

```ts
// Shape of one row. Every value is a display-ready string.
type RangeCardRow = {
  rangeM:   number;   // canonical metres, used for the "ends early" check
  range:    string;   // e.g. '500'
  drop:     string;   // e.g. '-150.0', or '–' when elevation is unverified (1.1.0)
  elevMoa:  string;   // e.g. '+10.3', or '–' at range 0 or when elevation is unverified
  wind:     string;   // e.g. '-30.0', or '±30.0' when wind direction is unverified (1.1.0)
  windMoa:  string;   // e.g. '-2.1', '±2.1', or '–' at range 0
  velocity: string;   // e.g. '600'
  energy:   string;   // e.g. '2000'
};
```

Only these exports. Anything else (formatters, state) stays module-private so knip stays clean.

---

## 3. Columns, formatting and exact strings

### 3.1 Headers (`rangeCardHeaders`)

| # | Metric | Imperial | Source |
|---|---|---|---|
| 1 | `Range (m)` | `Range (yd)` | `rangeMeters` |
| 2 | `Drop (cm)` | `Drop (in)` | `dropCm` |
| 3 | `MOA↑` | `MOA↑` | `computeAdjustments(dropCm, rangeMeters).moa` |
| 4 | `Drift (cm)` | `Drift (in)` | `windDriftCm` |
| 5 | `Drift MOA` | `Drift MOA` | drift angle (§3.2) |
| 6 | `Vel (m/s)` | `Vel (fps)` | `velocityMps` |
| 7 | `Energy (J)` | `Energy (ft·lb)` | `energyJoules` |

Build the unit parts with `unitLabel(kind, sys)` for kinds `range`, `drop`, `drift`, `velocity` and `energy`. Do not hard-code them. The imperial energy label is the app's existing `ft·lb`, not the story's "ft-lbf".

**Sign conventions.** These are the app's existing vocabulary, so the printed card agrees with the screen:
- `Drop` is signed as in the Data table: negative means below the line of sight. Since ELEV-1 the engine's `dropCm` *is* the line-of-sight path, so the muzzle row reads minus the sight height and the zero row reads about 0 (1.1.0; before ELEV-1 it was the bore-line drop and this card would have printed the wrong elevation).
- `MOA↑` is the **elevation correction**: positive means dial up. It is the same number as the Data table's `MOA` column and the DOPE card's `MOA↑` column. This is how the card reads the story's "drop (MOA)" requirement.
- `Drift` and `Drift MOA` are signed as drift (positive means the bullet drifts right), as in the DOPE card's `Drift MOA` column. Wind from 0°–180° (from the right) gives negative values (PR #247). They are not corrections; the legend `#rangeCardLegend` says so on screen and in print (1.3.1, UX-DOPE-WIND-SIGN).
- `Range` is the distance along the line of sight (slant range on an incline, ELEV-1).

### 3.2 Row values (`buildRangeCardRows`)

```
fmt1(v)  = v not finite → '–'
           r = Math.round(v * 10) / 10 + 0        // +0 normalises -0
           (r > 0 ? '+' : '') + r.toFixed(1)
fmtInt(v)= v not finite → '–'  else  String(Math.round(v))

rows = points
  .filter(p => Number.isFinite(p.rangeMeters))
  .filter(p => !(maxRangeMeters > 0 && Number.isFinite(maxRangeMeters)) || p.rangeMeters <= maxRangeMeters + 0.5)
  .map(p => ({
    rangeM:   p.rangeMeters,
    range:    fmtInt(toDisplay('range', p.rangeMeters, sys)),
    drop:     fmt1(toDisplay('drop', p.dropCm, sys)),
    elevMoa:  p.rangeMeters > 0 && Number.isFinite(p.dropCm)
                ? fmt1(computeAdjustments(p.dropCm, p.rangeMeters).moa) : '–',
    wind:     fmt1(toDisplay('drift', p.windDriftCm, sys)),
    windMoa:  p.rangeMeters > 0 && Number.isFinite(p.windDriftCm)
                ? fmt1(Math.atan2(p.windDriftCm / 100, p.rangeMeters) * (180 / Math.PI) * 60) : '–',
    velocity: fmtInt(toDisplay('velocity', p.velocityMps, sys)),
    energy:   fmtInt(toDisplay('energy', p.energyJoules, sys)),
  }))
```

- **Provenance (1.1.0; fail-closed since 1.3.0).** `buildRangeCardRows` receives `result.provenance` (only imported results have one; see `elevation-line-of-sight.md` §6). It decides trust with `isElevationTrusted({ provenance })` and `isWindTrusted({ provenance })` imported from `./provenance.js`. It does **not** compare strings itself, so the card can't drift from the other surfaces.
  - Elevation not trusted → `drop` and `elevMoa` are `'–'` on every row.
  - Wind not trusted → `wind` and `windMoa` are `fmtAbs(v)`: `'–'` if not finite; otherwise `r = Math.round(Math.abs(v) * 10) / 10`, and the text is `r.toFixed(1)` when `r === 0`, else `'±' + r.toFixed(1)` (U+00B1). `v` is the same display value the signed path uses.
  - Any other value, or no provenance: the signed values above.
- Keep the input order. Engine points are already ascending.
- `toDisplay` returns non-numbers unchanged, so `fmt1` and `fmtInt` must check `Number.isFinite` on their argument. A missing or `NaN` field renders `–` (U+2013).
- Do **not** use `formatNumber` (Intl thousands separators). Plain integers keep the tests locale-independent and the print columns narrow.

### 3.3 Conditions line (`formatRangeCardConditions`)

A printed card with no conditions is easy to misuse in the field, so the card states the inputs it was computed for.

```
Zero {zero} {rUnit} · Sight {sh} {shUnit} · Angle {ang}° · Wind {ws} {wsUnit} from {dir}° · {temp} {tUnit} · Alt {alt} {aUnit}
```

| Token | Value |
|---|---|
| `zero` | `Math.round(toDisplay('range', req.zeroRangeMeters, sys))` |
| `sh` (1.1.0) | `String(toDisplay('sightHeight', req.sightHeightMm ?? 38.1, sys))` (the engine default when absent; `toDisplay` already rounds to 0.01 in) |
| `ang` (1.1.0) | `Math.round(req.shootingAngleDegrees ?? 0) + 0` (`+ 0` avoids `-0°`) |
| `ws` | `Math.round(toDisplay('windSpeed', req.windSpeedKph, sys))` |
| `dir` | `Math.round(req.windDirectionDeg ?? 90)` (the engine default; the sidebar label says this is the direction the wind blows FROM) |
| `temp` | `Math.round(toDisplay('temp', req.temperatureC, sys))` |
| `alt` | `Math.round(toDisplay('altitude', req.altitudeMeters, sys))` |
| units | `unitLabel('range' / 'sightHeight' / 'windSpeed' / 'temp' / 'altitude', sys)` |

- The separator is ` · ` (space, U+00B7, space).
- Return `''` when `req` is null or not an object, or when any of `zeroRangeMeters`, `windSpeedKph`, `temperatureC`, `altitudeMeters` is not finite, or when `sightHeightMm` or `shootingAngleDegrees` is present (not `null`/`undefined`) but not finite.
- Examples (exact, 1.1.0):
  - Metric, `{ zeroRangeMeters: 200, sightHeightMm: 38.1, shootingAngleDegrees: 0, windSpeedKph: 16, windDirectionDeg: 90, temperatureC: 15, altitudeMeters: 0 }` → `Zero 200 m · Sight 38.1 mm · Angle 0° · Wind 16 km/h from 90° · 15 °C · Alt 0 m`
  - Same request, imperial → `Zero 219 yd · Sight 1.5 in · Angle 0° · Wind 10 mph from 90° · 59 °F · Alt 0 ft`
  - Metric with `sightHeightMm` and `shootingAngleDegrees` absent → same metric string (defaults 38.1 and 0). With `shootingAngleDegrees: -30` → `… · Angle -30° · …`

### 3.4 Other exact strings

| Where | Text |
|---|---|
| Card title `#rangeCardTitle` | `RANGE CARD` |
| Empty state `#rangeCardEmpty` | `Run a simulation to build the range card.` |
| Legend `#rangeCardLegend` (1.3.1) | `Drift and Drift MOA columns: + = bullet drifts right.` Static markup; hidden while `#rangeCardEmpty` is shown |
| Print button `#rangeCardPrintBtn` | `PRINT RANGE CARD` |
| Bullet heading row | `{bullet.name}` + suffix: ` · G1`, ` · G5` or ` · G7` when `r.dragModel` is one of those; ` · CUSTOM` when `r.dragModel === 'custom'`; no suffix otherwise (for example, imported JSON with no `dragModel`) |
| Early-end note row | `Trajectory ends at {range} {rUnit}.`, where `{range}` is the last row's `range` string |
| Result with no points | A single row: `No trajectory data.` |

---

## 4. Markup, rendering and integration

### 4.1 Markup (`app/index.html`): the last child of `.tools-grid`, after the Unit converter card

```html
<!-- Range Card (S25-12) -->
<section class="tool-card" id="rangeCard" aria-labelledby="rangeCardTitle">
  <h3 class="tool-title" id="rangeCardTitle">RANGE CARD</h3>
  <p class="tool-note" id="rangeCardConditions" hidden></p>
  <p class="tool-note" id="rangeCardEmpty">Run a simulation to build the range card.</p>
  <div id="rangeCardTableWrap" class="range-card-table-wrap" role="region"
       aria-labelledby="rangeCardTitle" tabindex="0">
    <table id="rangeCardTable" class="range-card-table"></table>
  </div>
  <p class="tool-note" id="rangeCardLegend">Drift and Drift MOA columns: + = bullet drifts right.</p>
  <button type="button" class="tool-calc-btn" id="rangeCardPrintBtn" disabled>PRINT RANGE CARD</button>
</section>
```

| id | Purpose |
|---|---|
| `rangeCard` | Card container and print target |
| `rangeCardTitle` | Heading, and the label for the scroll region |
| `rangeCardConditions` | Conditions line (§3.3); `hidden` when the line is `''` |
| `rangeCardEmpty` | Empty-state text; `hidden` once rows render |
| `rangeCardTableWrap` | Scroll region. `tabindex="0"` makes it keyboard-scrollable (WCAG 2.1.1). |
| `rangeCardTable` | Table built by JS |
| `rangeCardLegend` (1.3.1) | Drift sign legend (§3.4). Static text, so JS never writes it; CSS hides it while the empty state shows (§4.3) |
| `rangeCardPrintBtn` | Native `<button>`, so it is keyboard-focusable and Enter/Space activate it. `disabled` until rows exist. |

**Why the last grid position.** The card spans the full grid row (`grid-column: 1 / -1`, §4.3) because a 7-column table does not fit a 280 px cell. With the default (non-dense) grid flow, a full-row item placed in the middle leaves an empty hole in the row before it. At the end of the grid it leaves none.

### 4.2 `renderRangeCard(results, req, unitSystem)`

1. `sys = normalizeUnitSystem(unitSystem)`. Get `#rangeCardTable`, `#rangeCardEmpty`, `#rangeCardConditions` and `#rangeCardPrintBtn`. **Return early unless all four exist.** That is one branch, and it is covered by RC24. It avoids four separately-guarded accesses that would each need a coverage test or an `istanbul ignore`.
2. **Empty case.** If `!Array.isArray(results)`, or `results.length === 0`, or no result has a non-empty `points` array:
   - `table.replaceChildren()`
   - show `#rangeCardEmpty`
   - hide `#rangeCardConditions` and empty its text
   - set `#rangeCardPrintBtn.disabled = true`
   - return.
3. **(Changed again in 1.3.0.)** `hasZero = o => o != null && typeof o === 'object' && Number.isFinite(o.zeroRangeMeters) && o.zeroRangeMeters > 0`. `effReq = hasZero(results[0].request) ? results[0].request : null`. **The `req` argument is not read.** `maxM = effReq ? effReq.maxRangeMeters : results[0].maxRangeMeters`: the second is the top-level value `io.js` keeps on imported results. Non-finite or ≤ 0 means no cap.
   - Why 1.3.0: the only case where `results[0]` lacks a request is an import, and for an import the `req` the card receives is either `{}` (render on import) or a **stale** `lastReq` (any later re-render, e.g. a unit toggle). A stale one printed the previous run's conditions over imported rows and cut them at the previous cap. There is no case where the fallback is both used and right.
   - Why: `results[0].request` is the exact object the displayed rows were computed from (`engine-async.ts` returns the caller's `params`). `lastReq` is assigned before a run succeeds (`ballistics.js` line 767), so after a failed run it describes inputs that produced no results. JSON imports have no `request`, so they still fall back to `req` (`{}` today, so no conditions line and no cap).
   - 1.0.0 had the opposite order (`req` first).
4. Build into a `DocumentFragment`, then `table.replaceChildren(fragment)` **once**. This makes re-renders idempotent, with no duplicate `thead`/`tbody` on a unit toggle or rerun.
   - `<thead>` (1.2.0: two rows):
     - **Print-only title row** `<tr class="range-card-print-only"><td colspan="7">`, with `textContent` = `RANGE CARD`, plus ` · {conditions}` when the §3.3 line is not `''`. It sits in `<thead>` so that print repeats it on every page. Hidden on screen.
     - The column row: 7 × `<th scope="col">` from `rangeCardHeaders(sys)`.
   - For each `r` at index `i`, in `results` order (that is `selectedIds` insertion order; see S25-14 §4.1):
     - `<tbody class="range-card-section" data-bullet-index="{i}">`
     - Heading row: `<tr class="range-card-bullet-row"><th scope="rowgroup" colspan="7">` with `textContent` = name + suffix (§3.4).
     - One `<tr>` per `buildRangeCardRows(r.points ?? [], maxM, sys, r.provenance)` row. The first cell is `<th scope="row">` (range), and the other six are `<td>`, in header order.
     - **4a. Continuation rows (1.2.0).** `ROWS_PER_PRINT_PAGE = 40`. Before data row `k` (0-based) with `k > 0`, `k % 40 === 0` and `k < rows.length − 1`, insert `<tr class="range-card-print-only range-card-continued-row"><td colspan="7">{name + suffix} (continued)</td></tr>`, and add the class `range-card-section--long` to the `tbody`. A lone last row gets no break; it still fits the page before it. The default card (1000 m / 25 m: 41 data rows) has **no** continuation row, so it is still 1 heading + 41 data rows = 42 body rows (E2E §8.4 unchanged).
     - If the row list is empty: one `<tr class="range-card-note-row"><td colspan="7">No trajectory data.</td></tr>`.
     - Otherwise, if `maxM` is finite and > 0 and the last row's `rangeM < maxM − 0.5`: append `<tr class="range-card-note-row"><td colspan="7">Trajectory ends at {range} {rUnit}.</td></tr>`.
5. Hide `#rangeCardEmpty`. Set `#rangeCardConditions.textContent = formatRangeCardConditions(effReq, sys)`, and `hidden = (text === '')`. Set `#rangeCardPrintBtn.disabled = false`.
6. **Use `createElement`/`textContent` only.** No `innerHTML`, `insertAdjacentHTML` or inline `style=` (§7).

Size bound: at most 5 bullets × 201 rows (2000 m / 10 m) × 7 cells, about 7 000 cells. One fragment insert is well under a frame on a mid-range phone, and it only runs while the Tools tab is visible (§4.4).

### 4.3 Screen CSS (`app/ballistics.css`, next to the FRHP block)

```css
/* ── Range card (S25-12) ── */
#rangeCard { grid-column: 1 / -1; }
.range-card-table-wrap { max-height: 420px; overflow: auto; -webkit-overflow-scrolling: touch; }
.range-card-table { width: 100%; border-collapse: collapse;
  font-family: 'Share Tech Mono', 'Share Tech Mono Fallback', monospace; font-size: var(--font-xs); }
.range-card-table th, .range-card-table td { padding: 2px 6px; text-align: right; white-space: nowrap; }
.range-card-table thead th { position: sticky; top: 0; background: var(--panel); }
.range-card-bullet-row th { text-align: left; color: var(--accent); padding-top: 8px; }
.range-card-note-row td { text-align: left; color: var(--text); font-style: italic; }   /* 1.2.0: was --text-dim */
/* Legibility (1.2.0): the global `th` rule is sticky, dim and letter-spaced. Only the
   column header should stick, and every heading needs full-contrast text. */
.range-card-table tbody th { position: static; letter-spacing: normal; }
.range-card-table thead th,
.range-card-table tbody th[scope="row"],
#rangeCard .tool-note { color: var(--text); }
.range-card-table .range-card-print-only { display: none; }
/* 1.3.1 (UX-DOPE-WIND-SIGN): no legend before a run (the empty message is showing). */
#rangeCardEmpty:not([hidden]) ~ #rangeCardLegend { display: none; }
```

Use only existing custom properties (`--panel`, `--accent`, `--text`, `--font-xs`). `tests/css-perf.test.js` already fails on undefined `var(--*)` references.

**Note-row colour (1.2.0 decision).** The note rows ("Trajectory ends at …", "No trajectory data.") carry safety-relevant information. `--text-dim` (#4a7080) on `--panel` (#141d26) is about 3.2:1 in the dark theme, below the 4.5:1 WCAG 1.4.3 needs for 11 px text; it passes only in the light theme (about 5.2:1). 1.0.0 mandated it, and that was wrong. Use `--text` (about 12:1 dark, 14:1 light), the colour the rest of the card already uses. Italics keep the notes distinct from data, so colour isn't the cue. Print forces `#000` anyway.

### 4.4 `app/ballistics.js` (four call sites since 1.2.0; no new state)

The range card reuses the existing PERF-22 Tools deferral (`_dopeDirty` / `_pendingDopeReq`). That gives the "updates live" behaviour: the card re-renders on every `renderResults` while the Tools tab is open, and on the `switchTab('tools')` flush otherwise. Outside sweep mode the unit toggle needs no extra wiring, because `setUnitSystem` already calls `renderResults(lastResults, lastReq ?? {}, unitSystem)`.

**Sweep mode (1.2.0).** During a sweep, `setUnitSystem` calls `renderSweepCharts` instead of `renderResults`, so the card kept the old units (review finding). 1.0.0's "three call sites" was wrong for that path. Fourth call site, inside the `if (_toolsInitialized)` block after `toolsMod.setToolsUnitSystem(unitSystem);`:
```js
// A sweep redraws only its own charts below, so redraw the range card here.
if (sweepMode && sweepResults) toolsMod.renderRangeCard(lastResults, lastReq ?? {}, unitSystem);
```
It runs whether or not the Tools tab is visible. That is acceptable because the render is bounded (§4.2 size bound) and happens only on a unit toggle. The DOPE, MPBR and FRHP cards have the same gap during a sweep. They are outside this story; it is noted as a follow-up.

| Where | Insert |
|---|---|
| `_ensureToolsLoaded()` | `toolsMod.initRangeCard();` directly after `toolsMod.initDopeCard();` |
| `renderResults()`, Tools-active branch | `toolsMod.renderRangeCard(results, req, sys);` directly after `toolsMod.renderDopeCard(results, req, sys);` |
| `switchTab('tools')`, `_dopeDirty` branch | `toolsMod.renderRangeCard(pendingResults, _pendingDopeReq, unitSystem);` directly after `toolsMod.renderDopeCard(...)` |
| `setUnitSystem()`, `_toolsInitialized` block (1.2.0) | The sweep-mode line above |

Insert **directly after the DOPE lines**, not at the end of each list. S25-8 will most likely append its call after `renderFrhpTool`. Keeping at least one unchanged line between the two insertions lets git merge them without a conflict.

**Sweep mode.** `runSweep` does not call `renderResults`, so the card keeps showing the last non-sweep results. That matches the DOPE card.

---

## 5. Print isolation

### 5.1 Mechanism: a class on `<html>`, set only by the range card's button

The existing print stylesheet (`ballistics.css`, the `@media print` block) always prints the DOPE card. It hides `header`, `.sidebar`, `.tabs`, `#chartsPanel`, `#dataPanel`, the DOPE controls and **`.tool-card:not(#dopeCard)`**, and it forces `#toolsPanel { display: block !important }`. That block is **left unchanged**, so Print DOPE and Ctrl/Cmd+P behave exactly as before.

The range card adds a **second, separate** `@media print` block, appended at the end of `ballistics.css`. Its rules apply only while `html.print-range-card` is set:

```css
/* ── Range card print (S25-12): active only while <html class="print-range-card"> ── */
@media print {
  html.print-range-card .tool-card:not(#rangeCard) { display: none !important; }   /* hides #dopeCard too */
  html.print-range-card #rangeCard {
    display: block !important; background: #fff; color: #000; border: none; padding: 0;
  }
  html.print-range-card #rangeCard .tool-title { color: #000; font-size: 12px; margin-bottom: 4px; }
  html.print-range-card #rangeCard .tool-note  { color: #000; }
  html.print-range-card #rangeCardPrintBtn,
  html.print-range-card #rangeCardEmpty { display: none !important; }
  html.print-range-card #rangeCardTableWrap { max-height: none !important; overflow: visible !important; }
  html.print-range-card #rangeCardTable { font-size: 9px; color: #000; background: #fff; }
  html.print-range-card #rangeCardTable th,
  html.print-range-card #rangeCardTable td {
    position: static; background: #fff; color: #000; border: 1px solid #000; padding: 2px 4px;
  }
  html.print-range-card #rangeCardTable thead th { white-space: normal; }       /* 1.3.1: headers wrap so the imperial table fits A5 without page shrink */
  html.print-range-card #rangeCardTable thead { display: table-header-group; }   /* repeat header on each page */
  html.print-range-card #rangeCardTable tr    { break-inside: avoid; }
  html.print-range-card .range-card-section   { break-inside: avoid-page; }       /* keep a bullet together when it fits */
  /* 1.2.0: title, conditions and bullet name on every page. The <thead> row replaces the
     card's own title and conditions; long sections break under a "(continued)" row. */
  html.print-range-card #rangeCardTitle,
  html.print-range-card #rangeCardConditions { display: none !important; }
  html.print-range-card #rangeCardTable .range-card-print-only { display: table-row; }
  html.print-range-card #rangeCardTable .range-card-print-only td,
  html.print-range-card #rangeCardTable .range-card-bullet-row th {
    text-align: left; white-space: normal; overflow-wrap: anywhere;
  }
  html.print-range-card #rangeCardTable .range-card-continued-row,
  html.print-range-card #rangeCardTable .range-card-section--long:not([data-bullet-index="0"]) {
    break-before: page;
  }
}
```

`#rangeCardLegend` is a `.tool-note`, so it prints in black under the table (1.3.1). The standalone `#rangeCardTitle` and `#rangeCardConditions` are hidden in print **only because** the `<thead>` title row repeats the same text on every page; on screen they stay. A long section other than the first starts on a new page, so its first page carries its heading row.

**Specificity check** (both sides use `!important`, so specificity decides):
- The existing rule `.tool-card:not(#dopeCard)` has specificity (1,1,0), and it matches `#rangeCard`.
- `html.print-range-card #rangeCard` has (1,1,1), so it wins and the card is shown.
- `html.print-range-card .tool-card:not(#rangeCard)` has (1,2,1). It matches `#dopeCard` and every other card, so they are hidden.
- **Without the class** none of the new rules match, the existing rule hides `#rangeCard`, and DOPE printing is unchanged.

**Why a class and not a new stylesheet or `media` swap.** A class toggle is the smallest change that leaves the DOPE block untouched. It is CSP-safe: no inline `<style>` and no `style=` on nodes. It is easy to test in jsdom: assert the class, and read the CSS text in `css-perf.test.js`.

### 5.1a Paper-size assumption (1.2.0)

`ROWS_PER_PRINT_PAGE = 40` was measured for **A5 portrait at 100 % scale** (9 px rows plus the two `<thead>` rows and a heading). What that means:
- **Paper A5 or larger at ≤ 100 %** (A5, A4, Letter): every printed page carries the title, the conditions and the bullet name, either from the section's heading or from a "(continued)" row. On larger paper the forced breaks waste some space but stay correct.
- **Smaller paper or larger scale** (A6 pocket card, 150 % zoom): the browser breaks naturally before row 40. Those pages still repeat the title, conditions and column headers (`<thead>`), but **not the bullet name**. With several bullets, a reader could take rows for the wrong bullet. This residual risk is accepted for this story and raised as Q4.
- Manual check (F4): Chrome, Safari and Firefox, A5 and A4, with 1 and 3 bullets at 2000 m / 10 m. Every page shows the title row and a bullet name. Also confirm that `break-before: page` on table rows is honoured; if a browser ignores it, report the browser rather than changing the row count.
- **Header wrap (1.3.1, UX-DOPE-WIND-SIGN).** Print column headers wrap (`thead th { white-space: normal }`), so the imperial card fits A5 portrait without the browser shrinking the page. A wrapped header row is taller; recheck that 40 rows still fit an A5 page in the F4 manual check.
- **Per-bullet layout.** The range card prints **one table**, with one `<tbody>` section per bullet stacked one under another (each kept together with `break-inside: avoid-page` when it fits, §5.1). It does not use separate tables, so Q4 stays open. The DOPE card is different: since UX-DOPE-PRINT, two or more bullets print from `#dopePrintStack`, one `<table>` per bullet stacked vertically, instead of the side-by-side screen table. Do not confuse the two.

### 5.2 JS lifecycle (`initRangeCard`)

Module state: `let _printRequested = false;`

```
printBtn.click →                       // a disabled <button> never fires click, so no extra guard (and no uncoverable branch)
  _printRequested = true
  document.documentElement.classList.add(RANGE_CARD_PRINT_CLASS)
  window.print()

window 'beforeprint' →
  document.documentElement.classList.toggle(RANGE_CARD_PRINT_CLASS, _printRequested)
  _printRequested = false

window 'afterprint' →
  document.documentElement.classList.remove(RANGE_CARD_PRINT_CLASS)
```

- **Chrome and Safari** block in `window.print()`. **Firefox** snapshots the document for print preview at call time. In every case the class is present when layout happens, because the button sets it before calling `print()`.
- **Self-healing.** If a browser fails to fire `afterprint`, the next Ctrl/Cmd+P or Print DOPE still prints the DOPE card. Its `beforeprint` sees `_printRequested === false` and removes the stale class. This is why the request flag is consumed in `beforeprint` rather than in the click handler.
- The DOPE print handler in `tools.js` (`() => window.print()`) is **not changed**. That avoids a conflict with S25-6.
- `initRangeCard` returns early without throwing when `#rangeCardPrintBtn` is missing. The window listeners are still added only when the button exists.

---

## 6. Edge cases

| Case | Behaviour |
|---|---|
| No results, `[]`, `null`, or every result has `points: []` | Empty state (§4.2 step 2); Print is disabled |
| JSON import, any later re-render (1.3.0) | Imported results have no `request`: no conditions line, and the cap is the imported `maxRangeMeters` (if any). A stale `lastReq` passed as `req` is ignored. |
| Failed run, then a unit toggle (1.1.0) | The card re-renders the previous results with **their own** request's conditions, not the failed inputs |
| Imported result with `provenance.elevation === 'unverified'` (1.1.0) | `Drop` and `MOA↑` show `–` |
| Imported result with `provenance.wind === 'unverified'` (1.1.0) | `Drift` and `Drift MOA` show `±` and the size, e.g. `±30.0` |
| Shooting angle set (1.1.0) | Ranges are slant ranges; the conditions line shows `Angle {n}°` |
| Point past `maxRange` (`rangeMeters > max + 0.5`) | Dropped |
| `rangeMeters` like 950.1 | Shown as `950` (metric). Imperial rounds the converted value to a whole yard. |
| Imperial with a metric-born step (25 m → 27 yd) | Rows show 27, 55, 82 yd…, as in the Data table. The rows follow the step the user entered in the active unit system. |
| Range 0 (muzzle) row | `MOA↑` and `Drift MOA` show `–`; drop is minus the sight height |
| Bullet above the line of sight | `Drop` is `+`, and `MOA↑` is `-` (dial down) |
| Zero wind | Drift columns show `0.0`, and the conditions line shows `Wind 0 …`. The columns are kept (see §10 Q2). |
| Non-finite field (malformed import) | `–` in that cell |
| Trajectory stops early (vx < 100 ft/s) | Note row `Trajectory ends at {range} {unit}.` |
| 5 bullets × 201 rows | Renders. Print spans several pages with the header repeated (§10 Q3). |
| Unit toggle or rerun while Tools is visible | Full idempotent re-render (single `replaceChildren`) |
| Tools tab hidden during reruns | Deferred until `switchTab('tools')` (existing `_dopeDirty` flow) |
| Sweep active | Shows the last non-sweep results |
| Tools chunk fails to load | Existing `TOOLS_LOAD_ERROR_MSG` path; nothing new |

---

## 7. Threat model (STRIDE-lite)

**Assets:** DOM integrity, and the correctness of the printed numbers. **Trust boundaries:** bullet names from (a) custom bullets in localStorage, (b) **shared bullets decoded from `cb=` URL params** (S25-10: attacker-controlled links, validated against the 64-char limit and `FORBIDDEN_CHARS_RE`, then held in memory) and (c) **imported trajectory JSON** (`io.js`: `bullet.name` is any string up to 200 characters, not character-filtered).

| Threat | Risk | Required mitigation |
|---|---|---|
| **T**ampering / XSS via a bullet name in the section heading | High impact. A shared link or crafted JSON reaches the DOM. | Build every node with `createElement` and `textContent`. No `innerHTML`, `insertAdjacentHTML` or template-string HTML anywhere in `range-card.js`. Test RC15 plus the source guard RC23. |
| **T**ampering via `hexColor` or another style input | None | The card does not render colour swatches or inline styles |
| **D**oS through a huge table | Low | Rows are bounded by the engine (`maxRange` ≤ 5000 m, step > 0; UI ≤ 2000 m / ≥ 10 m), by import sanitisation, and by `MAX_SELECTED_BULLETS = 5`. Rendering runs only while Tools is visible. |
| Misleading printed output (safety-adjacent) | **High** (raised in 1.1.0: the card prints elevation) | The conditions line (§3.3) puts zero, sight height, angle, wind, temperature and altitude on the paper, and the drag model is in each heading. The conditions come from the results' own request (§4.2 step 3). The sign conventions match the on-screen DOPE and Data tables (§3.1). Unverified imported values are withheld (§3.2). The card must not ship before ELEV-1 (bore-line elevation). |
| **I**nfo disclosure | None | No storage, URL, network or logging. The print output is user-initiated. |
| Clickjacking / print abuse | None | `window.print()` runs only from a trusted user click; no programmatic trigger is exported |

---

## 8. Tests (Jest, 100% line/branch/function/statement coverage required)

### 8.1 `tests/range-card.test.js` (new, jsdom, with the §4.1 markup plus a `#dopeCard` that has `#dopePrintBtn`)

Fixtures (canonical metric; synthetic, so they don't depend on the engine):
```
P0   = { rangeMeters:   0, dropCm:   -3.8, velocityMps: 800, energyJoules: 3500, windDriftCm:  0    }
P100 = { rangeMeters: 100, dropCm:    2.0, velocityMps: 760, energyJoules: 3150, windDriftCm: -1.2  }
P500 = { rangeMeters: 500, dropCm: -150.0, velocityMps: 600, energyJoules: 2000, windDriftCm: -30.0 }
REQ  = { zeroRangeMeters: 200, maxRangeMeters: 500, sightHeightMm: 38.1, shootingAngleDegrees: 0,
         windSpeedKph: 16, windDirectionDeg: 90, temperatureC: 15, altitudeMeters: 0 }
OTHER = { ...REQ, zeroRangeMeters: 300 }    // stands in for a failed run's lastReq
```
1.3.0: because `req` is no longer read (§4.2 step 3), every test result that expects a conditions line or a REQ cap (RC12, RC13, RC16, RC18, RC26) carries `request: REQ` on the result object itself. Passing REQ only as the second argument now gives no conditions, and RC17(c) asserts exactly that.

1.1.0: P500's drift is negative because wind from 90° comes from the right (PR #247). REQ's zero moves to 200 m so that P100 (above the line of sight, before the zero) and P500 are physically consistent with it.

| Name | Assertion |
|---|---|
| RC1 headers metric | `rangeCardHeaders('metric')` equals `['Range (m)','Drop (cm)','MOA↑','Drift (cm)','Drift MOA','Vel (m/s)','Energy (J)']` (1.3.1) |
| RC2 headers imperial | `['Range (yd)','Drop (in)','MOA↑','Drift (in)','Drift MOA','Vel (fps)','Energy (ft·lb)']` (1.3.1). An unknown system falls back to metric. |
| RC3 metric vector | Row for P500: `range '500'`, `drop '-150.0'`, `elevMoa '+10.3'`, `wind '-30.0'`, `windMoa '-2.1'`, `velocity '600'`, `energy '2000'` |
| RC4 imperial vector | Row for P500: `'547'`, `'-59.1'`, `'+10.3'`, `'-11.8'`, `'-2.1'`, `'1969'`, `'1475'` |
| RC5 muzzle row | P0 metric: `'0'`, `'-3.8'`, `'–'`, `'0.0'`, `'–'`, `'800'`, `'3500'` |
| RC6 above LoS | P100 metric: `drop '+2.0'`, `elevMoa '-0.7'`, `wind '-1.2'`, `windMoa '-0.4'` |
| RC7 max-range cap | Points at 0, 500, 1000.4, 1025 with max 1000 give 3 rows. Max `undefined`, `NaN` or `0` gives 4 rows. |
| RC8 non-finite | `energyJoules: NaN` → `energy '–'`. `dropCm: undefined` → `drop '–'` and `elevMoa '–'`. A point with `rangeMeters: NaN` is skipped. |
| RC9 negative zero | `windDriftCm: -0` and `-0.04` → `wind '0.0'` (no sign) |
| RC10 conditions | Metric REQ gives the exact §3.3 metric string. Imperial gives the exact imperial string. With `windDirectionDeg` absent, the text contains `from 90°`. With `sightHeightMm` and `shootingAngleDegrees` absent, the metric string is unchanged. `shootingAngleDegrees: -30` gives `Angle -30°`; `-0.2` gives `Angle 0°`. `{}`, `null`, `{...REQ, temperatureC: NaN}`, `{...REQ, sightHeightMm: NaN}` and `{...REQ, shootingAngleDegrees: '5'}` give `''`. |
| RC11 empty state | For `null`, `[]` and `[{ points: [] }]`: `#rangeCardTable` has no children, `#rangeCardEmpty` is visible with the exact text, `#rangeCardConditions` is hidden, and Print is `disabled` |
| RC12 single bullet DOM | `renderRangeCard([{ bullet:{name:'A'}, dragModel:'G7', points:[P0,P100,P500] }], REQ, 'metric')` gives 7 `thead th[scope="col"]` and one `tbody.range-card-section[data-bullet-index="0"]`. The heading `th[scope="rowgroup"][colspan="7"]` reads `A · G7`. There are 3 data rows, each starting with `th[scope="row"]`. Conditions are shown, and Print is enabled. |
| RC13 multi-bullet | Two results give two sections in order, with indexes 0 and 1, and exactly one `#rangeCardPrintBtn` |
| RC14 heading suffix | `dragModel` of `'custom'` gives `· CUSTOM`. A missing `dragModel` gives the name only. `'G1'` gives `· G1`. |
| RC15 XSS | Bullet name `<img src=x onerror=alert(1)>` appears as literal heading text, and `document.querySelector('#rangeCard img')` is `null` |
| RC16 trajectory ends early | Points up to 300 with REQ max 500 → the last row is `.range-card-note-row` with text `Trajectory ends at 300 m.`. A result with `points: []` next to a normal one shows `No trajectory data.` |
| RC17 request source (rewritten in 1.3.0) | (a) `results[0].request = REQ`, `req = {}` → conditions from REQ (`Zero 200 m`), cap 500. (b) `results[0].request = REQ`, `req = OTHER` → still REQ, never `Zero 300 m`. (c) `results[0]` has no `request`, `req = REQ` → **no** conditions line, print title row exactly `RANGE CARD`, and no cap unless `results[0].maxRangeMeters` is set. (d) neither has a zero → conditions hidden, no cap. (e) `results[0].request = { zeroRangeMeters: 0 }`, `req = REQ` → no conditions |
| RC18 idempotent re-render | Rendering twice (metric, then imperial) leaves exactly one `thead`, and the first header is `Range (yd)` |
| RC19 print sets the class | After `initRangeCard()` and a render, `window.print` is mocked to record `documentElement.classList.contains('print-range-card')`. Clicking `#rangeCardPrintBtn` records `true`. Dispatching `beforeprint` keeps it; dispatching `afterprint` removes it. |
| RC20 stale-class self-heal | Add the class manually, then dispatch `beforeprint` with no click: the class is removed |
| RC21 DOPE print unaffected | Call `initRangeCard()`, wire `#dopePrintBtn` → `window.print` (as `initDopeCard` does), click it, and dispatch `beforeprint` inside the mock: the class is absent |
| RC22 disabled before results | After `initRangeCard()` and before any render, `#rangeCardPrintBtn.disabled === true`, and `btn.click()` does not call `window.print` (native disabled semantics) |
| RC23 no HTML sinks (source guard) | Reading `app/range-card.js` as text: it does not match `/innerHTML\|insertAdjacentHTML\|outerHTML/` |
| RC24 missing DOM | `initRangeCard()` without the button does not throw and adds no window listeners. `renderRangeCard(...)` with `#rangeCardTable` removed returns without throwing. |
| RC25 provenance (1.1.0) | `buildRangeCardRows([P0, P500], 500, 'metric', { elevation: 'unverified', wind: 'verified' })`: P500 `drop '–'`, `elevMoa '–'`, `wind '-30.0'`. With `{ elevation: 'verified', wind: 'unverified' }`: P500 `drop '-150.0'`, `wind '±30.0'`, `windMoa '±2.1'`; P0 `wind '0.0'`, `windMoa '–'`. Imperial wind unverified: `'±11.8'`. **Fail-closed (1.3.0):** `undefined` and `{ elevation: 'corrected', wind: 'verified' }` → both trusted. `{ elevation: 'corrected' }` → elevation trusted, **wind withheld** (missing axis). `{ elevation: 'bogus', wind: 'verified' }` → elevation withheld. `null`, `'verified'` and `[]` as the provenance → both withheld. `renderRangeCard` passes `r.provenance` through. With `provenance.js` mocked to distrust everything, both axes are withheld, which proves the card delegates |
| RC29 compute → import → unit toggle (1.3.0, the devsecops Medium) | `renderRangeCard([computed with request REQ], REQ, 'metric')`. Then `renderRangeCard([imported: no request, maxRangeMeters 1000, points to 1000 m], {}, 'metric')`. Then the same imported results with `req = REQ` (the stale `lastReq`) in `'imperial'`. After the last render: `#rangeCardConditions` hidden and empty; the print title row is exactly `RANGE CARD`; the last data row is the 1000 m point (≈ `1094` yd), not cut at REQ's 500 m; no text in the card contains `Zero` |
| RC27 print title row (1.2.0) | After RC12's render, the first `thead tr` is `.range-card-print-only` with one `td[colspan="7"]` whose text is `RANGE CARD · ` + the exact §3.3 metric string. With `req = {}` and no `results[0].request`, it is exactly `RANGE CARD`. The column row is the second `thead tr` |
| RC28 continuation rows (1.2.0) | 41 data points: no `.range-card-continued-row`, no `--long` class, 42 body rows. 81 points: 1 continuation row, placed before data row 40, text `{name} · G1 (continued)`, and the `tbody` has `range-card-section--long`. 82 points: 2 (before rows 40 and 80). 80 points: 1 (row 80 doesn't exist). Bullet name `<b>x</b> (continued)` stays literal text |
| RC26 failed-run scenario (1.1.0) | Render with `results[0].request = REQ` and `req = REQ`, then re-render the same `results` with `req = OTHER` in imperial: conditions read `Zero 219 yd`, not `Zero 328 yd` |

### 8.2 `tests/ballistics.test.js` additions

- B-RC1: `_ensureToolsLoaded` calls `initRangeCard` exactly once across two tool-tab activations.
- B-RC2: With the Tools panel active, `renderResults(results, req)` calls `renderRangeCard(results, req, sys)`.
- B-RC3: `switchTab('tools')` with dirty results calls `renderRangeCard(pendingResults, _pendingDopeReq, unitSystem)`.
- B-RC4: Unit toggle with Tools active re-invokes `renderRangeCard` with `'imperial'`.
- B-RC5 (1.2.0): With `sweepMode` and `sweepResults` set and the tools chunk initialised, `setUnitSystem('imperial')` calls `renderRangeCard(lastResults, lastReq ?? {}, 'imperial')` exactly once. Outside sweep mode it isn't called from that line, and before `_toolsInitialized` it isn't called at all.

### 8.3 `tests/css-perf.test.js` additions

- CSS-RC1: The stylesheet contains a `@media print` block with `html.print-range-card #rangeCard` setting `display: block !important`, and `html.print-range-card .tool-card:not(#rangeCard)` setting `display: none !important`.
- CSS-RC2: The original `.tool-card:not(#dopeCard)` print rule is still present (a regression lock on default DOPE printing).
- CSS-RC3 (1.2.0): The range-card print block contains the §5.1 1.2.0 rules: `#rangeCardTitle` and `#rangeCardConditions` hidden, `.range-card-print-only` shown as `table-row`, and `break-before: page` on `.range-card-continued-row`. The screen rule `.range-card-table .range-card-print-only { display: none; }` is present.
- CSS-RC4 (1.2.0): `.range-card-note-row td` uses `var(--text)`, and no range-card rule uses `var(--text-dim)`.
- The existing hygiene tests (undefined `var(--*)`, unused tokens) must pass unchanged.

### 8.4 E2E (recommended, `tests/e2e/app.e2e.test.js`)

- Default bullet with defaults (1000 m / 25 m), open Tools: `#rangeCardTable tbody tr` count is 42 (one heading + 41 step rows), and `#rangeCardPrintBtn` is enabled.

---

## 9. Overlap with parallel Sprint 25 work

| Story | Shared surface | Risk and handling |
|---|---|---|
| **S25-6** (DOPE wind-hold column) | `@media print` in `ballistics.css`; `tools.js` | S25-6 may edit the **existing** print block for its column. This story appends a **separate** block at the end of the file and never edits the existing one. It also does not edit any DOPE code in `tools.js`. Low risk. If both PRs append at end-of-file, resolve by keeping both blocks. CSS-RC2 locks the DOPE rule. |
| **S25-8** (Effective Range card) | `index.html` `.tools-grid`; the `tools.js` export list; the three `ballistics.js` call sites | It will very likely touch the same three `ballistics.js` lists. This story inserts directly after the DOPE lines (§4.4), so the hunks should not touch. If S25-8 also appends its card at the very end of `.tools-grid`, keep `#rangeCard` **last** (full-width row). The second PR to merge rebases; the conflicts are trivial. |
| **S25-4** (`charts.js`) | none | No overlap. |
| **S26-1** (later: Tools scroll) | `.tools-panel` | Compatible. The card's own 420 px scroll cap stays useful. |

---

## 10. Open questions (non-blocking; the defaults are what this contract specifies)

1. **Q1. Angular unit.** The story asks for MOA only. Should the card also show MRAD (or follow the DOPE click-value unit)? Default: MOA only. Adding MRAD later is additive: two more columns.
2. **Q2. Zero wind.** The DOPE card hides its wind columns when there is no wind, and S25-6 hides its column the same way. This card keeps them (showing `0.0`) so every printed card has the same layout. Should it hide them instead, for consistency with the DOPE card?
3. **Q3. "Single page." Resolved in 1.1.0 (no behaviour change).** 1.0.0 said up to 2 bullets fit one page at 1000 m / 25 m; that was wrong. One bullet (42 rows) fits one page; two bullets print on two pages because each section is kept together. Larger tables print on several pages with the header repeated. The story's "single page" holds for one bullet at the default step. If the user wants a hard limit, add a hint to increase the step; that is a separate change.
4. **Q4 (1.2.0). Pocket-size printing.** Print continuation is tuned for A5 or larger at 100 % (§5.1a). On A6 or at larger scales, some pages lack the bullet name. If pocket cards matter, the robust fix is one `<table>` per bullet, each with its own repeating `<thead>` (title, conditions, bullet name), with no row counting. That is a markup and test change, so it is offered as a follow-up. Default: **accept the A5+ assumption for this story.**

---

## 11. Frontend tasks and acceptance criteria

| # | Task | Done when |
|---|---|---|
| F1 | `app/range-card.js` pure builders (§2, §3) | RC1–RC10 pass |
| F2 | Markup (§4.1) and screen CSS (§4.3) | All ids in §4.1 present; no inline `style=` in generated markup |
| F3 | `renderRangeCard` (§4.2) | RC11–RC18, RC23 and RC24 pass |
| F4 | Print isolation (§5) | RC19–RC22 and CSS-RC1/CSS-RC2 pass; a manual check in Chrome, Safari and Firefox shows that Print Range Card prints only the range card, while Print DOPE and Ctrl/Cmd+P print only the DOPE card |
| F5 | Wiring: the `tools.js` re-export line, the 3 `ballistics.js` call sites, and the `package.json` coverage entry | B-RC1–B-RC4 pass; `npm test` at 100/100/100/100; `npm run knip` clean |
| F6 | BACKLOG: S25-12 marked done | Included in the same PR |
| F7 (1.1.0) | Rework PR #249 for A1–A4: fixtures and RC3/RC4/RC10/RC17, `effReq` precedence, conditions tokens, provenance parameter | RC1–RC26 pass at 100 % coverage |
| F8 (1.1.0) | Merge only after ELEV-1, through `chore/elev-integration` (`elevation-line-of-sight.md` §10.3) | Not on `main` before ELEV-1 |
| F10 (1.3.0) | **Code changes:** §4.2 step 3 (no `req` fallback; imported `maxRangeMeters` as cap) and §3.2 (trust via `provenance.js`). Rebase on ELEV-2. Update RC17 and RC25; add RC29 | RC1–RC29 pass at 100 % coverage; knip clean |
| F9 (1.2.0) | Code already at 996a309: the fourth call site and the print continuation. **Change required:** `.range-card-note-row td` to `color: var(--text); font-style: italic;`. Add tests B-RC5, RC27, RC28, CSS-RC3, CSS-RC4 where missing; run the §5.1a manual print check | Tests pass at 100 % coverage; manual check recorded in the PR |

**Backend tasks:** none.
