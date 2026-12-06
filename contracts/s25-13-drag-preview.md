# Contract: Drag curve (Cd vs Mach) preview for custom bullets (S25-13)

**Version:** 1.0.2 · **Date:** 2026-11-30 (amended 2026-12-06) · **Status:** Implemented (PR #248). Q1 and Q2 are non-blocking.
**1.0.2 (documentation only, matches the merged code):** §5 scale colours come from `axisStyle()` in `app/charts.js` (A11Y-DARK-CONTRAST), not a literal `#3a5060`, and the preview chart follows theme changes through `followChartTheme`.
**1.0.1 (documentation only, matches the merged code):** §1 reason 2 corrected (the reference tables are in the preloaded `physics` chunk, not a lazy one). §3.4 lists the three `.cb-drag-ref` rules the implementation added for the radio controls.
**Owner:** architect · **Builder:** ux-frontend (there is no backend; the SPA is pure-browser)
**Wire impact:** none. The preview runs locally on the main thread from already-parsed data. No simulation runs, and nothing new is stored or sent.

---

## 0. Goal, non-goals, files

**Goal.** When the custom bullet form holds a drag table, show a small Chart.js line chart of the user's Cd against Mach, with a dashed G1, G5 or G7 reference curve the user can switch between. Points with Cd < 0.1 or Cd > 1.5 are drawn in red with a warning tooltip. The form holds a table in two cases: a CSV was just parsed (before saving), or an existing custom bullet that has a saved table is opened with **Edit**.

**Non-goals**
- No simulation, and no change to physics or `app/physics/**`.
- Unusual points do **not** block saving (§10 Q1).
- No preview for catalog bullets (they have no drag table) or for shared bullets (§7).
- No live theme switching for this chart. It uses the same hard-coded dark palette as the trajectory charts; S26-3 owns chart theming.

**Corrections to the story** (checked against the code)
- **"The compiled G1/G5/G7 `Float64Array` drag tables already exist in `engine.ts`."** Not in a form the preview can use. `engine.ts` holds `CompiledDragTable { v, f, dv, df: Float64Array }`. These are **fps-keyed**, built per run at the ambient speed of sound (`referenceDragTable(model, soundFps)` → `toDragTable` multiplies Mach by `soundFps`), compiled lazily into a private `WeakMap`, and none of them is exported. The **Mach-keyed** `{ mach, cd }` source of truth is the Vite virtual module **`virtual:physics-tables`** (`G1_CD_TABLE`, `G5_CD_TABLE`, `G7_CD_TABLE`), generated from `app/data/physics-tables.yaml`. It has 79, 76 and 84 rows, Mach 0.00–5.00. Jest maps it to `tests/__mocks__/physics-tables.js`, which reads the same YAML. **No reshaping accessor is needed**, only a read-only re-export (§1).
- **"Using the existing Chart.js instance."** This means the **shared, lazily-loaded Chart.js module** that `charts.js` loads and registers once (`_loadChart()` → `import('./chart-loader.js')` → `Chart.register(LineController, LineElement, PointElement, LinearScale, Decimation, Tooltip, Legend)`). The preview creates its **own** `Chart` object on its own canvas; a chart object cannot be shared across canvases. It must use only the registered components: `type: 'line'` with linear scales. `ScatterController` and `CategoryScale` are **not** registered.
- **"Custom bullet detail/edit view."** There is no separate detail view. **Edit** (`openCustomBulletEdit(id)`) reopens the same `#customBulletForm` and copies the record's `customDragTable` into `_cbPendingDragTable`. One code path, keyed on `_cbPendingDragTable`, therefore covers both AC1 (parsed, not yet saved) and AC4 (saved table in edit).
- **Tooltips only work with a mouse.** A hover tooltip is not reachable by keyboard or on touch screens, and a canvas is invisible to screen readers. The contract adds a visible text list of unusual points (§3.3) and an `aria-label` on the canvas. The red colour is backed by a different point shape, so colour is not the only cue.

**Files**

| File | Change |
|---|---|
| `app/drag-tables.js` | **NEW.** Read-only accessor for the reference Cd curves (§1, §2.1). |
| `app/drag-preview.js` | **NEW.** Pure config builders plus the chart lifecycle and DOM (§2.2, §3, §4). Loaded on demand by `ballistics.js`. |
| `app/index.html` | `#cbDragPreview` block inside the Drag CSV `param-group` of `#customBulletForm` (§3.1). |
| `app/ballistics.css` | Preview rules next to `.cb-drag-csv-status` (§3.4). |
| `app/ballistics.js` | `_loadDragPreview`, `_syncCbDragPreview`, one call in `_syncCbDragCsvUI`, the `_lazyModPromises` key and `_resetState` (§4.2). |
| `package.json` | Add `"app/drag-preview.js"` and `"app/drag-tables.js"` to `jest.collectCoverageFrom`, **directly after `"app/drag-csv.js"`**. S25-12 inserts after `"app/tools.js"`, so the two hunks don't touch. |
| `tests/drag-tables.test.js`, `tests/drag-preview.test.js` | **NEW** (§8.1, §8.2). |
| `tests/ballistics.test.js` | Additions (§8.3). |
| `tests/fixtures/drag-unusual.csv` | **NEW**, for the recommended E2E test (§8.4). |
| `BACKLOG.md` | Mark S25-13 done in the same PR. |

`charts.js` is **not edited**. The preview only imports `_loadChart` and `CHART_LOAD_ERROR_MSG` from it, which avoids any conflict with S25-4.

---

## 1. Decision: a new `app/drag-tables.js` that re-exports `virtual:physics-tables`, not an accessor in `engine.ts`

**Decision.** Add `app/drag-tables.js`. It imports `G1_CD_TABLE`, `G5_CD_TABLE` and `G7_CD_TABLE` from `virtual:physics-tables` and exposes frozen copies through `referenceCdCurve(model)`. Nothing in `app/physics/` changes.

**Why**
1. **Right data, no conversion.** The preview needs Mach-keyed `{ mach, cd }`, which is exactly what the virtual module exports. The engine's compiled tables are fps-keyed and temperature-dependent, so an `engine.ts` accessor would either return the raw `REFERENCE_CD` (a re-export with extra steps) or have to divide fps back by a sound speed.
2. **Bundle weight (corrected in 1.0.1).** The original text said the ~7 KB virtual module "lands in whichever lazy chunk imports it … and never in the critical path". That is wrong. `virtual:physics-tables` is bundled into the `physics` code-split group chunk (`vite.config.mjs`: `/app[\\/]physics[\\/]/`) together with the engine modules, and the main entry preloads that chunk (review finding). So the tables are already downloaded on first load, and `drag-tables.js` adds no download for them. This reason therefore no longer favours the decision on size. The decision stands on reasons 1, 3, 4 and 5, and because `drag-tables.js` keeps the engine module out of UI code.
3. **One source of truth is kept.** The engine and the preview read the same virtual module, generated from the same YAML. Test DT7 (§8.1) locks parity with the engine's `referenceDragTable` output.
4. **Engine API hygiene.** `engine.ts` exports are either the public `simulate`/`solveBC` or explicitly `@internal`. A UI-only accessor there would widen the engine's surface and fall under the strict TypeScript check (`tsconfig.json` includes only `app/physics/**/*.ts`) for no benefit.
5. **Immutability.** The virtual-module arrays are plain, mutable JS objects shared with the engine in the main build (the MV/BC truing tools import `engine.ts` on the main thread). Handing out **frozen copies** means a preview bug can never corrupt engine drag data.

**Main alternative considered: `export function referenceCdTable(model)` in `engine.ts`, returning `REFERENCE_CD[model]`.** It would add one line and use an existing table map. It was rejected for reasons 2, 4 and 5: the engine chunk would load on the main thread just for chart data, the engine surface would widen, and the engine's live arrays would be exposed to UI code.

**Wiring decision: load `drag-preview.js` on demand.** `ballistics.js` imports `drag-preview.js` with a dynamic `import()` through the existing `_lazyLoad` helper, only when a drag table is present. `drag-preview.js` statically imports `drag-tables.js`, so the tables travel with the preview chunk. It also statically imports `charts.js` and `custom-bullets.js`; both are already in the main chunk, so this costs nothing. Chart.js itself is fetched by `_loadChart()` only when a preview is first shown.

---

## 2. Public APIs

### 2.1 `app/drag-tables.js`

```js
import { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE } from 'virtual:physics-tables';

/** The reference models the preview can overlay, in toggle order. */
export const REFERENCE_DRAG_MODELS = Object.freeze(['G1', 'G5', 'G7']);

/**
 * Frozen, Mach-ascending reference Cd curve for `model`.
 * Repeated calls return the SAME frozen array (built once at module load).
 * @param {'G1'|'G5'|'G7'} model
 * @returns {ReadonlyArray<Readonly<{ mach: number, cd: number }>>}
 * @throws {RangeError} `Unknown reference drag model: ${String(model)}` for anything else
 */
export function referenceCdCurve(model);
```

Implementation rules:
- Build at module load: `Object.freeze(src.map(({ mach, cd }) => Object.freeze({ mach, cd })))` for each table.
- Look the model up with `Object.hasOwn(CURVES, model)`, so keys like `'toString'` or `'__proto__'` throw `RangeError` instead of resolving.
- **Do not** freeze or mutate the imported arrays themselves.

### 2.2 `app/drag-preview.js`

```js
import { _loadChart, CHART_LOAD_ERROR_MSG } from './charts.js';
import { isValidCustomDragTable } from './custom-bullets.js';
import { REFERENCE_DRAG_MODELS, referenceCdCurve } from './drag-tables.js';

export const CD_UNUSUAL_MIN = 0.1;
export const CD_UNUSUAL_MAX = 1.5;
export const UNUSUAL_CD_TOOLTIP = 'Unusual value — verify source data.';   // U+2014 em dash

/** cd < 0.1 || cd > 1.5 (strict: exactly 0.1 and 1.5 are NOT unusual). */
export function isUnusualCd(cd);

/** x-axis max: Math.min(5, Math.max(0.5, Math.ceil(lastMach * 2) / 2)). */
export function previewXMax(table);

/** Pure Chart.js config (§3.2). No DOM, no Chart.js import. */
export function buildDragPreviewConfig(table, refModel = 'G1');

/** Show or refresh the preview for a validated table (§4.1). Resolves when the chart is drawn, or on failure. */
export async function showDragPreview(table);

/** Hide the preview, destroy the chart, reset the toggle to G1 (§4.1). Idempotent. */
export function hideDragPreview();

/** Test seam: hide, abort listeners, reset all module state. */
export function _resetDragPreviewForTest();
```

These are the only exports.

---

## 3. UI

### 3.1 Markup (`app/index.html`): inside the Drag CSV `param-group`, directly after `<small class="field-error" id="cbDragCsv-error"></small>`

```html
<div id="cbDragPreview" class="cb-drag-preview" hidden>
  <div class="cb-drag-preview-title" id="cbDragPreviewTitle">Cd curve preview</div>
  <fieldset class="cb-drag-ref">
    <legend>Reference curve</legend>
    <label><input type="radio" name="cbDragRef" id="cbDragRefG1" value="G1" checked> G1</label>
    <label><input type="radio" name="cbDragRef" id="cbDragRefG5" value="G5"> G5</label>
    <label><input type="radio" name="cbDragRef" id="cbDragRefG7" value="G7"> G7</label>
  </fieldset>
  <div class="cb-drag-preview-wrap">
    <canvas id="cbDragPreviewChart" role="img"
            aria-label="Drag coefficient versus Mach chart."></canvas>
  </div>
  <p class="tool-note" id="cbDragPreviewSummary" aria-live="polite"></p>
  <ul id="cbDragPreviewWarnings" class="cb-drag-preview-warnings"
      aria-label="Unusual drag values" hidden></ul>
  <small class="field-error" id="cbDragPreviewError" role="alert"></small>
</div>
```

| id | Purpose |
|---|---|
| `cbDragPreview` | Container; `hidden` whenever there is no pending table |
| `cbDragPreviewTitle` | Visible title `Cd curve preview` |
| `cbDragRefG1` / `cbDragRefG5` / `cbDragRefG7` | Three-way reference toggle. Native radios give arrow-key navigation and screen-reader semantics with no extra JavaScript. |
| `cbDragPreviewChart` | Chart canvas; its `aria-label` is updated (§3.3) |
| `cbDragPreviewSummary` | One-line text summary (§3.3) |
| `cbDragPreviewWarnings` | Visible list of unusual points (§3.3); `hidden` when there are none |
| `cbDragPreviewError` | Chart.js or chunk load failure message |

Native radios in `<form novalidate>` are not read by `_handleCustomBulletSubmit`, which reads fields by id, so they never reach the saved record. Pressing Enter on a radio submits the form, the same as Enter in any other field of this form does today.

### 3.2 Chart config (`buildDragPreviewConfig(table, refModel)`)

`refModel` is normalised first: `REFERENCE_DRAG_MODELS.includes(refModel) ? refModel : 'G1'`.

| Path | Value |
|---|---|
| `type` | `'line'` |
| `data.datasets[0]` (user data) | `label: 'Your data'`, `data: table.map(p => ({ x: p.mach, y: p.cd }))`, `borderColor: '#00d4ff'`, `borderWidth: 1.5`, `showLine: true`, `pointRadius: table.map(p => isUnusualCd(p.cd) ? 5 : 3)`, `pointStyle: table.map(p => isUnusualCd(p.cd) ? 'triangle' : 'circle')`, `pointBackgroundColor` and `pointBorderColor`: `table.map(p => isUnusualCd(p.cd) ? '#ff3333' : '#00d4ff')` |
| `data.datasets[1]` (reference) | `label: \`${model} reference\``, `data: referenceCdCurve(model).map(p => ({ x: p.mach, y: p.cd }))`, `borderColor: '#7090a8'`, `borderDash: [6, 4]`, `borderWidth: 1`, `pointRadius: 0`, `pointHoverRadius: 0` |
| `options.parsing` / `normalized` | `false` / `true` (data is already `{x,y}` and Mach-ascending) |
| `options.animation` | `false` |
| `options.responsive` / `maintainAspectRatio` | `true` / `false` |
| `options.interaction` | `{ mode: 'nearest', intersect: false }` |
| `options.scales.x` | `type: 'linear'`, `min: 0`, `max: previewXMax(table)`, `title.text: 'Mach'` |
| `options.scales.y` | `type: 'linear'`, `beginAtZero: true`, `title.text: 'Cd'` |
| Scale colours and fonts (1.0.2) | Each scale spreads `axisStyle(title)` from `charts.js`, the same helper the trajectory charts use: title, ticks and axis line in the current theme's palette (`getChartThemePalette`), `Share Tech Mono` size 9. Dark: titles and ticks `#7a9eb0`, axis line `#5a7e92`. Light: title `#334e68`, ticks `#486581`, axis line `#7090a8`. Do not hard-code these; read them through `axisStyle`. Grid stays `rgba(30,48,64,0.6)`. The chart is registered with `followChartTheme(chart)` so its axes update on a theme change, and unregistered when the preview is destroyed |
| `options.plugins.legend` | `display: true`, labels `#c8dde8`, `Rajdhani` 11 |
| `options.plugins.tooltip.filter` | `item => item.datasetIndex === 0` (tooltips only for the user's points) |
| `options.plugins.tooltip.callbacks.label` | `ctx => \`Mach ${ctx.parsed.x.toFixed(2)} · Cd ${ctx.parsed.y.toFixed(3)}\`` |
| `options.plugins.tooltip.callbacks.afterLabel` | `ctx => (ctx.datasetIndex === 0 && isUnusualCd(ctx.parsed.y)) ? UNUSUAL_CD_TOOLTIP : ''` |
| Tooltip styling | Same colours and fonts as `buildChartConfig`'s tooltip |

**Forbidden:** `options.plugins.tooltip.external` and any HTML tooltip (§7). Chart.js draws legend and tooltip text on the canvas.

The line chart clips the reference curve at `x.max`. That is intended: the axis follows the user's data range, and the reference is drawn only over that range.

### 3.3 Exact text

| Element | Text |
|---|---|
| Summary | `{n} points · Mach {minMach}–{maxMach} · Cd {minCd}–{maxCd}`. Mach uses `toFixed(2)`, Cd uses `toFixed(3)`, the separator is ` · ` (U+00B7), and the range dash is U+2013. Mach min/max are the first and last points. |
| Warning item (one `<li>` per unusual point, in table order, **at most 10**) | `Point {i+1}: Mach {mach.toFixed(2)}, Cd {cd.toFixed(3)}. Unusual value — verify source data.` |
| Overflow item (when more than 10) | `…and {k} more.` (U+2026), where k is the number not listed |
| Canvas `aria-label` | `Drag coefficient versus Mach chart: {n} points from your data with the {model} reference curve.`, plus ` {u} unusual.` when u > 0 |
| Chart.js load failure (`#cbDragPreviewError`) | `CHART_LOAD_ERROR_MSG` from `charts.js`: `Couldn't load the chart library. Check your connection and try again.` |
| Preview chunk load failure (`#cbDragPreviewError`, set by `ballistics.js`) | `Couldn't load the drag curve preview. Check your connection and try again.` (new constant `DRAG_PREVIEW_LOAD_ERROR_MSG` in `ballistics.js`, following the existing `*_LOAD_ERROR_MSG` pattern) |
| Legend | `Your data`, `G1 reference` / `G5 reference` / `G7 reference` |

### 3.4 CSS (`app/ballistics.css`, next to `.cb-drag-csv-status`)

```css
.cb-drag-preview { margin-top: 6px; }
.cb-drag-preview-title { font-size: var(--font-xs); letter-spacing: 1px; text-transform: uppercase; color: var(--text-dim); }
.cb-drag-ref { display: flex; gap: 10px; align-items: center; border: none; margin: 4px 0; padding: 0; font-size: var(--font-xs); }
.cb-drag-ref legend { float: left; margin-right: 6px; padding: 0; color: var(--text-dim); }
/* Undo the full-width, outline-less .param-group input styles for the radios. */
.cb-drag-ref label { display: inline-flex; align-items: center; gap: 4px; min-height: 24px; }
.cb-drag-ref input { width: auto; padding: 0; }
.cb-drag-ref input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.cb-drag-preview-wrap { position: relative; height: 160px; }
.cb-drag-preview-warnings { margin: 4px 0 0; padding-left: 16px; color: var(--error-text); font-size: var(--font-xs); }
```

Use existing custom properties only. No print rule is needed, because the sidebar is already hidden in print.

**Why the three `.cb-drag-ref` label/input rules (added to this contract in 1.0.1; already in `app/ballistics.css`).** The radios sit inside the form's `.param-group`, whose input rules make every input full-width and remove the outline. Without these rules the radios stretch across the row and lose their focus ring. `min-height: 24px` keeps each label a 24 px target (WCAG 2.5.8), and `:focus-visible` restores a visible keyboard focus indicator (WCAG 2.4.7).

---

## 4. Chart lifecycle

### 4.1 `drag-preview.js` module state and behaviour

```
let _chart     = null;     // the single Chart instance, or null
let _seq       = 0;        // render token; incremented on every show and hide
let _refModel  = 'G1';
let _table     = null;     // the table currently shown
let _listeners = null;     // AbortController for the radio 'change' listener
```

**`showDragPreview(table)`**
1. If `!isValidCustomDragTable(table)`, call `hideDragPreview()` and return. This is a defence-in-depth re-check with the same rule as storage validation.
2. `const seq = ++_seq; _table = table;`
3. Wire the reference toggle once: if `_listeners` is null, create an `AbortController` and add **one** `change` listener on `#cbDragPreview` (delegated: act only when `e.target.name === 'cbDragRef'`). See "Toggle change" below.
4. Unhide `#cbDragPreview` **before** creating the chart, so Chart.js measures a laid-out canvas.
5. Synchronously render `#cbDragPreviewSummary`, `#cbDragPreviewWarnings` and the canvas `aria-label` (§3.3), and clear `#cbDragPreviewError`. These parts need no Chart.js, so they appear even if the chart library fails to load.
6. `try { ({ Chart } = await _loadChart()); } catch { if (seq === _seq) errorEl.textContent = CHART_LOAD_ERROR_MSG; return; }`. `_loadChart` evicts its cached promise on failure, so the next show retries.
7. `if (seq !== _seq) return;` A newer show or a hide happened while Chart.js loaded. This prevents creating a chart after the form has closed.
8. `cfg = buildDragPreviewConfig(table, _refModel)`.
   - **If `_chart` exists, update it in place:** `_chart.data.datasets = cfg.data.datasets; _chart.options.scales.x.max = cfg.options.scales.x.max; _chart.update('none');`. Never destroy and recreate on a re-upload, because that leaks the old ResizeObserver if a destroy is ever missed, and it flickers.
   - **Otherwise create it:** `_chart = new Chart(document.getElementById('cbDragPreviewChart'), cfg)`. Pass the canvas element, not `getContext('2d')`; Chart.js accepts either, and jsdom has no 2D context.

**`hideDragPreview()`** (idempotent; safe to call before any show)
1. `_seq++`
2. `if (_chart) { _chart.destroy(); _chart = null; }`
3. `_table = null; _refModel = 'G1'`. Set `#cbDragRefG1.checked = true`. Each new preview starts on G1, as the AC requires.
4. Set `#cbDragPreview.hidden = true`. Empty the summary, empty and hide the warnings list, and clear the error.

**Toggle change**
1. `_refModel = REFERENCE_DRAG_MODELS.includes(value) ? value : 'G1'`
2. Update the canvas `aria-label`.
3. If `_chart` exists: `_chart.data.datasets[1] = buildDragPreviewConfig(_table, _refModel).data.datasets[1]; _chart.update('none')`.
4. If the chart is still loading, the pending step 8 picks up `_refModel` when it builds `cfg`.

**`_resetDragPreviewForTest()`**: `hideDragPreview()`, `_listeners?.abort()`, `_listeners = null`, `_seq = 0`.

DOM lookups go through `document.getElementById` each time; no elements are cached across calls. **One guard only:** `showDragPreview` and `hideDragPreview` return early if `#cbDragPreview` is missing (P15b). Every other id in §3.1 lives inside it and is used without a null check, so there are no uncoverable branches. Every DOM write uses `textContent`, `hidden`, `checked` or `setAttribute('aria-label', …)`. Warning items are `createElement('li')`, inserted with `replaceChildren`.

### 4.2 `app/ballistics.js` wiring

```js
const DRAG_PREVIEW_LOAD_ERROR_MSG = "Couldn't load the drag curve preview. Check your connection and try again.";

// _lazyModPromises gains the key  dragPreview: null
function _loadDragPreview() { return _lazyLoad('dragPreview', () => import('./drag-preview.js')); }

/** Keep the preview in step with _cbPendingDragTable. Returns a promise for tests. */
function _syncCbDragPreview() {
  const box   = document.getElementById('cbDragPreview');
  const errEl = document.getElementById('cbDragPreviewError');
  if (!_cbPendingDragTable) {
    /* istanbul ignore else -- #cbDragPreview is always present in the app shell */
    if (box) box.hidden = true;                                      // synchronous: no chunk needed to hide
    if (!_lazyModPromises.dragPreview) return Promise.resolve();     // never loaded → nothing to destroy
  }
  return _loadDragPreview().then(
    m => (_cbPendingDragTable ? m.showDragPreview(_cbPendingDragTable) : m.hideDragPreview()),
    () => {
      if (!_cbPendingDragTable) return;            // cleared before the import rejected (B-DP8b)
      /* istanbul ignore else -- preview elements are always present in the app shell */
      if (box && errEl) { box.hidden = false; errEl.textContent = DRAG_PREVIEW_LOAD_ERROR_MSG; }
    },
  );
}
```

- **The single hook:** add `_syncCbDragPreview();` as the **last statement of `_syncCbDragCsvUI(errMsg)`**. That function already runs on every change to `_cbPendingDragTable`: CSV parse success, CSV parse error, Clear, `openCustomBulletAdd`, `openCustomBulletEdit`, `closeCustomBulletForm` (which Save, Cancel and deleting the edited bullet all reach). So no other call site changes.
- **Race safety.** The `.then` reads the **current** `_cbPendingDragTable` when the chunk resolves, not the value at call time. Inside the module, `_seq` covers the `_loadChart` await. Rapid upload → Clear → upload sequences settle on the final state.
- **The chunk never loads when it isn't needed.** Opening Add, or Edit on a bullet without a table, never triggers `import('./drag-preview.js')`.
- `_resetState()` adds `_lazyModPromises.dragPreview = null;`.

---

## 5. When the preview is visible

| Trigger | `_cbPendingDragTable` after | Preview |
|---|---|---|
| Add form opened (`openCustomBulletAdd`) | `null` | Hidden; chunk not loaded |
| CSV chosen and parsed OK | parsed table | Shown (AC1) |
| CSV chosen and parse fails | `null` | Hidden; the CSV error shows in `#cbDragCsv-error` as today |
| A different CSV re-uploaded | new table | Updated in place; reference selection kept |
| **Clear** | `null` | Hidden; chart destroyed |
| Edit on a bullet **with** a saved table (`openCustomBulletEdit`) | copy of the record's table | Shown (AC4) |
| Edit on a bullet **without** a table | `null` | Hidden |
| Save, Cancel, or deleting the bullet being edited (`closeCustomBulletForm`) | `null` | Hidden; chart destroyed; toggle reset to G1 |
| Shared bullet (`source: 'shared'`) | n/a | Unreachable: shared cards have no Edit button, and the S25-10 `cb=` v1 format never carries `customDragTable` |

---

## 6. Edge cases

| Case | Behaviour |
|---|---|
| Cd exactly 0.1 or 1.5 | Not unusual (strict comparison) |
| Cd 0.001–0.0999 or 1.5001–2.0 (allowed by `parseDragCsv`) | Red triangle, warning item, and the tooltip second line |
| Many unusual points (up to 100) | All drawn red; the list shows the first 10 plus `…and k more.` |
| Last Mach 2.0 / 2.2 / 3.0 / 4.99 / 5.0 | x max 2 / 2.5 / 3 / 5 / 5 |
| Reference curves extend past the x max | Clipped by Chart.js at the axis max |
| Chart.js chunk offline (the vendor chunk is excluded from SW precache, PERF-24) | Summary and warnings still show; `#cbDragPreviewError` shows `CHART_LOAD_ERROR_MSG`; the next show retries |
| `drag-preview.js` chunk fails | `#cbDragPreview` shown with `DRAG_PREVIEW_LOAD_ERROR_MSG` only; a later sync retries |
| Form closed while Chart.js is loading | `_seq` guard: no chart is created |
| Unit toggle | No effect (Mach and Cd are dimensionless) |
| Theme toggle | No live update; matches the trajectory charts (S26-3) |
| Tampered localStorage record | Already rejected by `isValidCustomBulletRecord` on load; `showDragPreview` re-checks with `isValidCustomDragTable` and hides on failure |
| Sidebar height | The form grows by about 230 px. `.sidebar-tools` overflow on short viewports is already tracked in S26-1, which must include this block when it bounds the panel. |

---

## 7. Threat model (STRIDE-lite)

**Assets:** DOM integrity, the integrity of the engine's reference drag data, and the user's correct reading of their drag data. **Trust boundaries:**
- (a) The **drag CSV file**: user-chosen, possibly downloaded from the internet, so untrusted.
- (b) **Custom bullet records** in localStorage: tamperable by other same-origin script or the user.
- (c) **Shared bullets from `cb=` URL params**: attacker-controlled links, including their names.

| Threat | Risk | Required mitigation |
|---|---|---|
| **T**ampering / XSS through CSV content | Low (existing controls) | Unchanged pipeline: ≤ 64 KB file cap, strict `DECIMAL_RE`, Mach 0–5, Cd 0.001–2, 3–100 strictly increasing rows. Only numbers reach the preview. The existing CSV error text, which echoes raw cell text, and the file-name status stay `textContent`, and this story must not change that. The preview never renders file names or bullet names. |
| **T**ampering / XSS through the preview DOM | Low | `drag-preview.js` uses only `textContent`, `hidden`, `checked` and `setAttribute('aria-label')`, with `createElement('li')` for warnings. **No `innerHTML`, `insertAdjacentHTML`, `outerHTML` or `tooltip.external`.** Source guard test P16. |
| **T**ampering with the engine's drag data | Medium impact if it happened | `referenceCdCurve` returns frozen **copies**, and the virtual-module arrays are never handed to UI code. DT3 proves writes throw. |
| **T**ampered localStorage table | Low | Validated on load (`isValidCustomBulletRecord`) and re-validated in `showDragPreview` (`isValidCustomDragTable`). An invalid table hides the preview and never throws. |
| Shared-bullet name spoofing / XSS | None for this story | Shared bullets cannot reach the preview (§5), and the preview renders no names. If a future `cb=` version carries drag tables, `isValidCustomDragTable` still gates the preview. |
| **D**oS (many uploads, huge tables) | Low | Tables ≤ 100 points and the reference ≤ 84. There is a single `Chart` instance, updated in place, destroyed when the preview hides, and guarded by `_seq` (P7–P9). |
| Misleading output (safety-adjacent) | Medium | Unusual points use colour, shape, a tooltip and a visible text list. The reference overlay gives scale. The preview is advisory and does not block Save (§10 Q1). |
| **I**nfo disclosure / supply chain | None | No storage, URL or network change. No new dependency; Chart.js is already shipped. |

---

## 8. Tests (Jest, 100% line/branch/function/statement coverage required)

Fixtures:
```
T4    = [ {mach:0.0,cd:0.25}, {mach:0.9,cd:0.05}, {mach:1.2,cd:0.45}, {mach:2.5,cd:0.30} ]   // one unusual (index 1)
THIGH = [ {mach:0.0,cd:0.30}, {mach:1.0,cd:1.60}, {mach:2.0,cd:0.40} ]                       // one unusual (index 1)
T13   = 13 points, mach 0.0..2.4 step 0.2; cd 0.05 for the first 12, 0.30 for the last           // 12 unusual
TOK   = [ {mach:0.0,cd:0.25}, {mach:1.0,cd:0.10}, {mach:2.0,cd:1.50} ]                       // boundaries only, none unusual
```

### 8.1 `tests/drag-tables.test.js` (new)

| Name | Assertion |
|---|---|
| DT1 G1 shape | `referenceCdCurve('G1')` has length 79; first is `{mach:0, cd:0.2629}`; last is `{mach:5, cd:0.4988}` |
| DT2 G5/G7 shape | G5: length 76, `(0, 0.1710)` … `(5, 0.2280)`. G7: length 84, `(0, 0.1198)` … `(5, 0.1618)` |
| DT3 frozen copies | `Object.isFrozen(curve)` and `Object.isFrozen(curve[0])`. `() => { curve[0].cd = 9 }` throws `TypeError`. The `virtual:physics-tables` `G1_CD_TABLE[0].cd` is still `0.2629` and `!Object.isFrozen(G1_CD_TABLE)`. |
| DT4 memoised | `referenceCdCurve('G7') === referenceCdCurve('G7')` |
| DT5 unknown model | `'G2'`, `'custom'`, `undefined`, `'toString'` and `'__proto__'` each throw `RangeError` with message `Unknown reference drag model: <value>` |
| DT6 ascending | For each model, Mach is strictly increasing |
| DT7 engine parity | For each model `m`: `referenceDragTable(m, 1000).map(([v, cd]) => ({ mach: v / 1000, cd }))` matches `referenceCdCurve(m)` element-wise (`mach` toBeCloseTo 10 digits, `cd` exact). `referenceDragTable` is imported from `app/physics/engine.ts`. |
| DT8 models list | `REFERENCE_DRAG_MODELS` equals `['G1','G5','G7']` and is frozen |

### 8.2 `tests/drag-preview.test.js` (new, jsdom, with the §3.1 markup; Chart.js uses the existing `tests/__mocks__/chart.js`)

| Name | Assertion |
|---|---|
| P1 thresholds | `isUnusualCd`: 0.0999 → true, 0.1 → false, 1.5 → false, 1.5001 → true, 0.001 → true, 2 → true, 0.5 → false |
| P2 x max | `previewXMax` for last Mach 2.0, 2.2, 3.0, 4.99, 5.0 gives 2, 2.5, 3, 5, 5 |
| P3 config shape | `buildDragPreviewConfig(T4)`: `type 'line'`; 2 datasets; ds0 label `Your data` with 4 `{x,y}` points; ds1 label `G1 reference` with 79 points, `borderDash [6,4]` and `pointRadius 0`; `scales.x.min 0`, `max 2.5`; `parsing false`; `animation false` |
| P4 unusual styling | T4 ds0: `pointBackgroundColor` is `['#00d4ff','#ff3333','#00d4ff','#00d4ff']`, `pointStyle` is `['circle','triangle','circle','circle']`, `pointRadius` is `[3,5,3,3]`. TOK has no red. |
| P5 tooltip text | `afterLabel({datasetIndex:0, parsed:{x:0.9,y:0.05}})` is exactly `Unusual value — verify source data.`. It returns `''` for `y:0.45` and `''` for `datasetIndex:1` with `y:0.05`. `filter({datasetIndex:1})` is false and `filter({datasetIndex:0})` is true. |
| P6 tooltip label | `label({parsed:{x:0.9,y:0.05}})` is `Mach 0.90 · Cd 0.050` |
| P7 show creates one chart | `await showDragPreview(T4)`: `#cbDragPreview` is not hidden; summary is `4 points · Mach 0.00–2.50 · Cd 0.050–0.450`; `Chart` was called once, with the canvas element as its first argument |
| P8 re-show updates in place | A second `await showDragPreview(THIGH)` does not call `Chart` again or `_mockDestroy`; it calls `_mockUpdate` with `'none'`; the summary is updated |
| P9 hide destroys | `hideDragPreview()` calls `_mockDestroy` once; the container is hidden, the summary is empty, and the warnings are hidden and empty. A second `hideDragPreview()` doesn't throw and doesn't destroy again. |
| P10 race guard | Calling `showDragPreview(T4)` without awaiting, then `hideDragPreview()`, then awaiting the show promise: `Chart` was never called |
| P11 toggle | After show, set `#cbDragRefG7.checked` and dispatch `change` (bubbles): `datasets[1].label === 'G7 reference'`, its data length is 84, `_mockUpdate('none')` was called, and the `aria-label` contains `G7 reference curve` |
| P12 toggle resets | After a G7 toggle, `hideDragPreview()` then `showDragPreview(T4)` gives `#cbDragRefG1.checked === true` and ds1 `G1 reference` |
| P13 warnings list | T4 gives one `li`: `Point 2: Mach 0.90, Cd 0.050. Unusual value — verify source data.`. THIGH gives `Point 2: Mach 1.00, Cd 1.600. Unusual value — verify source data.`. T13 gives 11 `li` (10 points plus `…and 2 more.`). TOK leaves the list hidden and empty. The `aria-label` ends ` 1 unusual.` for T4 and has no such suffix for TOK. |
| P14 Chart.js load failure | With `_loadChart` mocked to reject once, `await showDragPreview(T4)`: `#cbDragPreviewError` is the exact `CHART_LOAD_ERROR_MSG`, the summary and warnings are still rendered, and no chart exists. The next `showDragPreview` (load resolves) creates the chart and clears the error. |
| P14b stale failure | `_loadChart` rejects after a `hideDragPreview()` that ran during the load: `#cbDragPreviewError` stays empty |
| P15b missing container | With `#cbDragPreview` removed, `showDragPreview(T4)` and `hideDragPreview()` return without throwing, and `Chart` is not called |
| P15 invalid input | `showDragPreview` with `null`, `[]`, a 2-point table, or `[{mach:NaN,cd:0.3}, …]` leaves the container hidden, never calls `Chart`, and doesn't throw |
| P16 no HTML sinks (source guard) | `app/drag-preview.js` and `app/drag-tables.js`, read as text, do not match `/innerHTML\|insertAdjacentHTML\|outerHTML\|external\s*:/` |
| P17 listener wired once | After two shows, one toggle `change` triggers exactly one `_mockUpdate` call. After `_resetDragPreviewForTest()`, a `change` is a no-op. |

### 8.3 `tests/ballistics.test.js` additions (mock `../app/drag-preview.js` where noted)

| Name | Assertion |
|---|---|
| B-DP1 CSV success shows | A valid CSV through `#cbDragCsv` `change` (existing FileReader test pattern), then flushed promises: `showDragPreview` is called with the parsed table |
| B-DP2 Edit with table | `openCustomBulletEdit(id)` for a record with `customDragTable`: `showDragPreview` is called with an equal (copied) table |
| B-DP3 Add / Edit without table | `openCustomBulletAdd()` and edit of a record without a table: `#cbDragPreview.hidden === true` and the `drag-preview.js` module factory never ran (`_lazyModPromises.dragPreview` stays null) |
| B-DP4 Clear hides | After B-DP1, clicking `#cbDragCsvClearBtn` calls `hideDragPreview` |
| B-DP5 parse error hides | After B-DP1, an invalid CSV calls `hideDragPreview`, and `#cbDragCsv-error` shows the parser message |
| B-DP6 close / save hides | `closeCustomBulletForm()` and a successful Save both call `hideDragPreview` |
| B-DP7 latest state wins | With the chunk import deferred: upload, then Clear before it resolves, then resolve: only `hideDragPreview` runs, not `showDragPreview` |
| B-DP8 chunk failure | `import('./drag-preview.js')` rejects: `#cbDragPreview` is visible and `#cbDragPreviewError` has the exact `DRAG_PREVIEW_LOAD_ERROR_MSG`. A later sync retries (the lazy promise was evicted). Clear after the failure hides the box synchronously. |
| B-DP8b failure after Clear | With the import deferred and set to reject: upload, then Clear, then reject. `#cbDragPreview` stays hidden and `#cbDragPreviewError` stays empty. |
| B-DP9 reset | `_resetState()` nulls `_lazyModPromises.dragPreview` |

### 8.4 E2E (recommended, `tests/e2e/app.e2e.test.js`)

- E-DP1: Open **+ Add custom bullet**, then upload `tests/fixtures/drag-unusual.csv` (header `Mach,CD`, rows `0.0,0.25` / `0.9,0.05` / `1.2,0.45` / `2.5,0.30`). `#cbDragPreview` is visible, `#cbDragPreviewChart` has a non-zero client width, and `#cbDragPreviewWarnings li` count is 1. Click **Cancel**: `#cbDragPreview` is hidden.

---

## 9. Overlap with parallel Sprint 25 work

| Story | Shared surface | Risk and handling |
|---|---|---|
| **S25-4** (`charts.js` per-bullet annotations) | `charts.js` | **None, provided S25-4 keeps the names `_loadChart` and `CHART_LOAD_ERROR_MSG`.** This story imports them and edits nothing in `charts.js`. Ask the S25-4 builder not to rename them. |
| **S25-6** (DOPE column) / **S25-8** (Effective Range card) | `tools.js`, Tools-tab wiring in `ballistics.js` | None. This story touches the custom-bullet form region of `ballistics.js` (`_syncCbDragCsvUI`, `_lazyModPromises`, `_resetState`). If S25-8 also edits `_resetState`, expect a trivial adjacent-line conflict. |
| **S25-12** (range card) | `package.json` coverage list, `contracts/CHANGELOG.md` | The coverage insertion points are separated (§0). CHANGELOG: one entry for both. |
| **S26-1 / S26-3 / S26-8** (later) | Form height, chart theming, form markup | S26-1 must bound the taller form. S26-3 must add this chart to the theme work. S26-8 edits the same form, so keep `#cbDragPreview` inside the Drag CSV `param-group`. |

---

## 10. Open questions (non-blocking; the defaults are what this contract specifies)

1. **Q1. Should unusual values block saving?** Default: **no**. Red points and the warning list are advisory, and the user can still save. Cd 0.001–2.0 is already enforced by the parser and the engine. An optional "Save anyway?" confirmation could follow later.
2. **Q2. Default reference curve.** The AC says G1. Starting on the sidebar's current Drag Model (G1/G5/G7) might be more useful. Default: **G1, as the AC says**.

---

## 11. Frontend tasks and acceptance criteria

| # | Task | Done when |
|---|---|---|
| F1 | `app/drag-tables.js` (§2.1) | DT1–DT8 pass |
| F2 | `app/drag-preview.js` pure builders (§2.2, §3.2, §3.3) | P1–P6 pass |
| F3 | Markup (§3.1) and CSS (§3.4) | All ids in §3.1 present; no inline `style=`; existing CSS hygiene tests pass |
| F4 | Chart lifecycle (§4.1) | P7–P17 pass |
| F5 | `ballistics.js` wiring (§4.2) and the `package.json` coverage entries | B-DP1–B-DP9 (including B-DP8b) pass; `npm test` at 100/100/100/100; `npm run knip` clean |
| F6 | Manual check | In Chrome, Safari and Firefox: upload, toggle G1/G5/G7, hover a red point to see the tooltip, Clear, Edit a saved bullet with a CSV, and Cancel. The chart never duplicates and the dev-tools console is clean. |
| F7 | BACKLOG: S25-13 marked done | Included in the same PR |

**Backend tasks:** none.
