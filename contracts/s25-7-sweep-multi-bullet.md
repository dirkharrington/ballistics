# S25-7: Multi-bullet sweep comparison

**Version:** 1.0.1
**Status:** Shipped (PR #234); amended to match later fixes
**Date:** 2026-11-29 (amended 2026-12-06)

**1.0.1 (documentation only; catches up with `app/sweep.js` on `main`):**
- §4: `buildSweepRequests` takes an optional fourth argument `getBulletById`. A bullet with a custom drag table gets `customDragTable` on each of its requests, as a normal run does (BUG-SWEEP-DRAG-TABLE, PR #264). The "no extra properties" rule now applies only to bullets without a table.
- §6.1, §6.3: the multi-mode legend callbacks close over a local `sweepHidden` object instead of reading `_getChartMeta(def.id)`, because Chart.js calls `generateLabels` inside its constructor, before the chart's metadata is stored (BUG-SWEEP-MULTI, PR #256). Legend items carry `fontColor` from the chart's legend label colour.
**Author:** Architect
**Story:** BACKLOG.md, S25-7 (FE, Size M, Should Have)
**Files in scope:** `app/sweep.js`, `tests/sweep.test.js`, and optionally `tests/__mocks__/chart.js`. Expected to need no changes: `app/ballistics.js`, `app/charts.js`, `app/physics/*`.
**ADR:** none. The choice is internal and easy to reverse, with no new dependency or protocol.

---

## 1  Problem, goals, non-goals

Today `runSweep` sweeps only `[...selectedIds][0]`. It then renders 5 series, one per sweep step, coloured by `SWEEP_COLORS`.

**Goals**

- G1. When 2 or more bullets are selected, every selected bullet gets its own series (one per sweep step) on `sweepDropChart`, `sweepWindChart` and `sweepVelChart`.
- G2. Each bullet's series use `colorFor(bullet)`, the same colour as that bullet's main trajectory series.
- G3. The legend keeps bullet identity (colour) separate from sweep-step identity (line dash).
- G4. All requests fan out together into the existing worker pool (`simulateAsync`, pool cap 4). Results render progressively as tasks resolve.
- G5. One `AbortSignal` cancels every in-flight and queued task in the run.
- G6. With exactly 1 bullet, behaviour is unchanged: same code path, same datasets, same tests.

**Non-goals**

- N1. The range readout (`updateReadout`) still labels each row with `bullet.name` only. Today it already shows 5 identical rows in single-bullet sweep mode. See open question Q2.
- N2. No user-visible message when some sweep tasks fail. They still log `console.warn('[sweep]', …)` as today. See Q1.
- N3. Toggling units *during* an in-flight sweep can still end in mixed units. This race already exists today and is not made worse.
- N4. No new sweep parameters or step counts. `SWEEP_RANGES` is unchanged.

---

## 2  Background (verified against `main` @ d60bce1)

- `simulateAsync(bullet, params, { signal })` already resolves a `TrajectoryResult` that carries `bullet` and `request` (`app/physics/engine-async.ts`). Every result already says which bullet it belongs to.
- **Cache aliasing.** On a cache miss, `simulateAsync` returns **the same object it stores in the LRU cache** (`_cacheSet(key, result); return result;`). Mutating a resolved result would therefore taint the cache. See rule R-IMM.
- The abort listener is attached per task. On abort, queued tasks are spliced out of `_queue` and pending tasks are dropped from `_pending`. Each task rejects with `DOMException('…', 'AbortError')`. `pagehide` also rejects everything with `AbortError` without aborting the signal.
- The story note mentions `ctx.bullets`, which does not exist. `runSweep` receives `selectedIds: Set<string>` (insertion-ordered) and `getBulletById(id)`. Those are the inputs.
- `MAX_SELECTED_BULLETS = 5`, so one run has at most 5 × 5 = 25 tasks. That fits the 64-entry result cache.
- `ballistics.js` treats `sweepResults` as opaque: it stores whatever `onSweepStateChange(true, x)` passes and later calls `renderSweepCharts(x, sweepParam)` on a unit toggle. Whatever shape `x` has must be self-describing enough to re-render correctly.

---

## 3  Decision: data shape (Option B, flat tagged list)

**Chosen: Option B.** `runSweep` produces one flat array of tagged trajectory results, ordered bullet-major and then by ascending step.

```ts
/** One resolved sweep task. A NEW object, never the cached TrajectoryResult itself (R-IMM). */
type SweepResult = TrajectoryResult & {
  /** Index into SWEEP_RANGES[sweepParam] (0..4). */
  readonly sweepStepIndex: number;
  /** Number of bullets in the run that produced this entry (1..5). Drives single/multi mode. */
  readonly sweepBulletCount: number;
};

/**
 * Ordering: bullet-major in selection order, then sweepStepIndex ascending.
 * In a partial snapshot, missing tasks are left out (no null holes), and the
 * order of what remains still holds.
 */
type SweepResultList = ReadonlyArray<SweepResult | TrajectoryResult>; // untagged = legacy single path
```

**Why B and not the alternatives**

| | A: `{ bulletId, sweepResults[] }[]` | **B: flat, tagged** | C: per-bullet sequential |
|---|---|---|---|
| `buildSweepDatasets` change | Rewrite to a nested loop | **Same `.map`, with colour, dash and label keyed off the tags** | None, but it is still single-bullet |
| `meta.results` for crosshair and readout | Must be flattened | **Already a flat `TrajectoryResult[]`, so `charts.js` is unchanged** | Unchanged |
| `ballistics.js` (`sweepResults`, unit-toggle re-render) | Shape change leaks to caller | **Opaque and self-describing, so no change** | No change |
| Progressive rendering | Needs null slots | **Snapshot = `slots.filter(Boolean)`** | Staggered per bullet only |
| Parallel pool use / one AbortSignal | Yes | **Yes** | No: serialises bullets and leaves workers idle |
| Single-bullet legacy shape | Different | **Same array; tags optional** | Same |

`sweepBulletCount` is on each entry so the render mode is **stable during progressive rendering**. The first partial snapshot may hold only bullet A, but its entries still say `sweepBulletCount: 3`, so the charts start in multi mode and never flip. It also keeps the unit-toggle re-render from `ballistics.js` deterministic with no extra arguments.

**Render mode rule (normative)**

```js
const mode = list.some(r => (r.sweepBulletCount ?? 1) >= 2) ? 'multi' : 'single';
const stepIndexOf = (r, i) => r.sweepStepIndex ?? i;   // untagged legacy entries use array index
```

**R-IMM (normative).** Never mutate the value that `simulateAsync` resolves. Tag it by copying: `{ ...result, sweepStepIndex, sweepBulletCount }`. `points` may be shared by reference; treat it as read-only.

---

## 4  `buildSweepRequests` change

```ts
export function buildSweepRequests(
  baseReq: TrajectoryRequest,
  sweepParam: 'wind' | 'altitude' | 'temperature' | string,
  bulletIdOrIds: string | readonly string[],
  getBulletById?: ((id: string) => Bullet | null | undefined) | null,   // 1.0.1; default null
): TrajectoryRequest[];
```

- A `string` argument returns **exactly today's output**: 5 requests, each `{ ...baseReq, bulletIds: [bulletId], <param>: v }`, and nothing else. Do not add extra properties to requests, except as below.
- **Custom drag table (1.0.1, PR #264).** When `getBulletById(id)?.customDragTable` is a non-empty array, every request for that bullet also gets `customDragTable: table` (the same reference), as a normal run does. Without `getBulletById`, or for a bullet without a table, requests are unchanged. `runSweep` passes its `getBulletById` in both the single and multi paths.
- `readonly string[]` with length N returns `N × values.length` requests in **bullet-major** order. Request `k` belongs to bullet `ids[Math.floor(k / values.length)]` at step `k % values.length`. Each request has `bulletIds: [thatId]`.
- `[id]` deep-equals the result for `id`. `[]` returns `[]`.
- Unknown `sweepParam` falls back to `SWEEP_RANGES.wind` (unchanged), and no param field is overridden (unchanged).
- `baseReq` is never mutated.

---

## 5  `runSweep` change

The signature is unchanged:

```js
runSweep({ selectedIds, lastReq, getBulletById, nextSignal, onExportPNG, onSweepStateChange, unitSystem })
```

### 5.1  Bullet resolution and path selection

1. `if (!selectedIds || selectedIds.size === 0) return;` (unchanged).
2. `_setSimulationError(null)`, read `sweepParam`, set the button label to `'⏳ SWEEPING...'`, and build `base` (all unchanged). `base.bulletIds` defaults to the full selection, though each request overrides it anyway.
3. `ids = [...selectedIds]`, then `bullets = ids.map(id => [id, getBulletById?.(id)]).filter(([, b]) => b)`. Keep selection order.
4. **0 bullets resolve:** reset the label to `'SWEEP'` and return. This is today's "missing bullet" behaviour.
5. **Exactly 1 resolves:** run the **legacy single path** (§5.2) with that bullet. This also covers "2 selected, 1 missing".
6. **2 or more resolve:** run the **multi path** (§5.3).

### 5.2  Legacy single path (G6, must stay byte-for-byte equivalent)

This is today's code from `buildSweepRequests(base, sweepParam, bulletId)` (since 1.0.1 `buildSweepRequests(base, sweepParam, bulletId, getBulletById)`, §4) through the end of the function. It keeps `Promise.all` all-or-nothing semantics, calls `onSweepStateChange(true, results)` *before* `renderSweepCharts`, renders untagged results, and handles errors and aborts exactly as now. Factor it into a private helper if useful, but don't change its behaviour.

### 5.3  Multi path (new)

```text
requests  = buildSweepRequests(base, sweepParam, bulletIdsResolved, getBulletById)   // N*5, bullet-major (getBulletById since 1.0.1)
S         = SWEEP_RANGES[sweepParam]?.length ?? 5
_warmChart()
signal    = nextSignal ? nextSignal() : undefined
slots     = new Array(requests.length).fill(null)
aborted   = () => signal?.aborted || sawAbortError
```

- **Fan-out.** Start every request at once: `simulateAsync(applyMvSensitivity(bullet_k, r.mvSensMps, r.temperatureC), r, signal ? { signal } : undefined)`. Pass the same `signal` to every task. Submission order is bullet-major, and the pool's FIFO queue keeps it.
- **On each resolve** (task `k`): if `aborted()`, ignore it. Otherwise set `slots[k] = { ...result, sweepStepIndex: k % S, sweepBulletCount: N }` (R-IMM) and call `scheduleRender()`.
- **On each reject:** `AbortError` (`err?.name === 'AbortError'`) sets `sawAbortError = true`. `TrajectoryInputError` logs `console.warn('[sweep]', err.message)` and leaves the slot `null`. Other errors leave the slot `null` silently (`/* istanbul ignore else */`, as today).
- **Wait:** `await Promise.allSettled(tasks)`, then `await` the render coalescer until it drains (§5.4).
- **Completion:**
  - If `aborted()`, `return`. Do not reset the button label (a newer run owns it), do not call `onSweepStateChange`, and do not show `#clearSweepBtn`. This matches today's abort behaviour.
  - If **0 slots resolved**, reset the label to `'SWEEP'` and `return`. No state change. This matches today's all-failed behaviour.
  - Otherwise set `final = slots.filter(Boolean)`. This is the full resolved set. When the chart library loaded, it equals the last rendered snapshot. Call `onSweepStateChange?.(true, final)`, reset the label to `'SWEEP'`, and show `#clearSweepBtn` (`display = 'block'`).
- In the multi path, `onSweepStateChange(true, …)` is called **once, after the final render** and never during progressive updates. The callback must not see partial state.

### 5.4  Progressive render coalescing (normative)

At most one `renderSweepCharts` call is in flight per run. Results that arrive during a render mark the run dirty, and the next pass renders the **latest** snapshot.

```text
let rendering = null, dirty = false, renderFailed = false
scheduleRender():  dirty = true; if (!rendering && !renderFailed) rendering = drain(); return rendering
drain():           while (dirty && !aborted()) {
                     dirty = false
                     const snap = slots.filter(Boolean)          // new array each pass
                     const ok = await renderSweepCharts(snap, sweepParam, { onExportPNG, unitSystem: sys, signal })
                     if (ok === false) { renderFailed = true; break }  // chart lib failed or aborted: stop retrying
                   }
                   rendering = null
```

- A burst of same-tick resolutions produces at most 2 renders: the first pass, plus one more for the results that arrived while it ran.
- After `allSettled`, await `rendering`. The drain loop covers any last dirty flag.
- If the chart library fails to load, `renderSweepCharts` sets the existing `CHART_LOAD_ERROR_MSG` and returns `false`. The run still completes as in today's single path: state is entered, the label is reset and the clear button is shown. `final` is the full resolved snapshot, so a later unit-toggle re-render can retry.

### 5.5  AbortSignal path (G5)

- One `signal` is shared by all N × 5 tasks. Aborting it (via `_nextSimSignal()` from a newer simulate or sweep, or a direct `ac.abort()`) makes `engine-async` drop every queued task from `_queue` and every posted task from `_pending`. All of them reject with `AbortError`. Workers that are mid-computation finish, and their replies are discarded. No change to `engine-async.ts`.
- The run guards against late work in 3 places:
  1. Resolve handlers ignore results once `aborted()`.
  2. The coalescer loop condition checks `!aborted()`.
  3. `renderSweepCharts` gets the `signal` and returns `false` without touching the DOM or charts if `signal?.aborted` is true **immediately after `await _loadChart()`**.
- A `pagehide` `AbortError` (signal not aborted) sets `sawAbortError` and is treated like an abort.
- A signal that is already aborted at fan-out makes every `simulateAsync` reject at once. Nothing renders and the run returns silently.

---

## 6  `renderSweepCharts` change

```ts
export async function renderSweepCharts(
  sweepResultsList: SweepResultList,
  sweepParam: string,
  opts?: { onExportPNG?: (id: string) => void; unitSystem?: 'metric' | 'imperial'; signal?: AbortSignal },
): Promise<boolean>;   // true = rendered; false = chart load failed or aborted. Additive; existing callers ignore it.
```

### 6.1  New exports in `app/sweep.js`

```js
/** Per-step line dash for multi-bullet mode (index = sweepStepIndex). Step 0 is solid. */
export const SWEEP_STEP_DASHES = [[], [10, 4], [4, 4], [2, 3], [10, 3, 2, 3]];

/** Pure: build legend items for multi mode from datasets + hidden state. */
export function buildSweepLegendItems(datasets, hidden, { stepSwatchColor = '#c8dde8', textColor = '#c8dde8' } = {});   // textColor since 1.0.1

/** Pure: set ds.hidden on every dataset from hidden state; returns datasets. */
export function applySweepVisibility(datasets, hidden);

// hidden: { bullets: Set<string>, steps: Set<number> }
```

### 6.2  Dataset keying

**Single mode** (untagged list, or `sweepBulletCount` 1): datasets are **identical to today**. Each has `label: \`${dispValues[s]} ${unit}\``, `borderColor: SWEEP_COLORS[s % 5]`, no `borderDash`, and no extra properties, with `s = stepIndexOf(r, i)`. Untagged lists give `s === i`, which is today's behaviour exactly.

**Multi mode:** one dataset per list entry, in list order (bullet-major, then step):

| Property | Value |
|---|---|
| `label` | `` `${r.bullet.name} · ${dispValues[s]} ${unit}` `` (tooltip shows full identity) |
| `bulletId` | `r.bullet.id` |
| `bulletName` | `r.bullet.name` |
| `sweepStepIndex` | `s` |
| `sweepStepLabel` | `` `${dispValues[s]} ${unit}` `` |
| `borderColor` | `colorFor(r.bullet)` from `charts.js`. **Never** raw `bullet.hexColor`. |
| `borderDash` | `SWEEP_STEP_DASHES[s % SWEEP_STEP_DASHES.length]` |
| `hidden` | `hidden.bullets.has(bulletId) \|\| hidden.steps.has(s)` |
| `backgroundColor`, `borderWidth`, `pointRadius`, `pointHoverRadius`, `tension`, `data` | Same as single mode (`'transparent'`, `2`, `0`, `4`, `_lineTension(r.points)`, mapped points) |

**Subtitle** (`textContent` only). Single mode is unchanged. Multi mode appends `` ` · ${N} rounds` ``, where `N = max(sweepBulletCount)` (the requested count, so it doesn't change during progressive rendering).

### 6.3  Legend: separate bullet identity from step identity (multi mode only)

`buildSweepLegendItems(datasets, hidden, { textColor })` returns **bullet items first, then step items**, each group in first-appearance order within `datasets`:

```js
// bullet item (one per distinct bulletId)
{ text: bulletName, fontColor: textColor, fillStyle: color, strokeStyle: color, lineWidth: 2, lineDash: [],
  pointStyle: 'circle', hidden: hidden.bullets.has(bulletId),
  sweepLegend: { kind: 'bullet', bulletId } }
// step item (one per distinct sweepStepIndex present)
{ text: sweepStepLabel, fontColor: textColor, fillStyle: 'transparent', strokeStyle: stepSwatchColor, lineWidth: 2,
  lineDash: SWEEP_STEP_DASHES[s % SWEEP_STEP_DASHES.length], pointStyle: 'line', hidden: hidden.steps.has(s),
  sweepLegend: { kind: 'step', stepIndex: s } }
```

`fontColor` (1.0.1) is the chart's own legend label colour, so the legend text follows the theme (PR #256).

So 3 bullets × 5 steps gives 8 legend items, not 15.

Installed **only when creating a chart in multi mode**, by changing the config returned by `buildChartConfig` before `new ChartCtor(...)`. `charts.js` is not edited:

```js
// 1.0.1, as shipped: a local sweepHidden, created with the chart and stored on its meta.
const sweepHidden = { bullets: new Set(), steps: new Set() };
// ... meta = { results, unitSystem, sweepMode }; if multi, meta.sweepHidden = sweepHidden
const { labels: legendLabels } = cfg.options.plugins.legend;
const textColor = legendLabels.color;
legendLabels.generateLabels =
  chart => buildSweepLegendItems(chart.data.datasets, sweepHidden, { textColor });
cfg.options.plugins.legend.onClick = (_e, item, legend) => {
  const { kind, bulletId, stepIndex } = item.sweepLegend;
  const set = kind === 'bullet' ? sweepHidden.bullets : sweepHidden.steps;
  const key = kind === 'bullet' ? bulletId : stepIndex;
  set.has(key) ? set.delete(key) : set.add(key);
  applySweepVisibility(legend.chart.data.datasets, sweepHidden);
  legend.chart.update();
};
```

- **Use the local `sweepHidden` (changed in 1.0.1).** 1.0.0 said to look up `_getChartMeta(def.id).sweepHidden` lazily. That fails: Chart.js calls `generateLabels` inside the constructor, before `_setChartEntry` stores the meta, so the lookup found nothing and the multi-bullet sweep drew no charts (BUG-SWEEP-MULTI, PR #256). The callbacks must not read chart metadata. In-place reuse still works because the meta holds the **same** `sweepHidden` object (§6.4).
- Visibility uses `dataset.hidden`, not `setDatasetVisibility`. Our `onClick` replaces Chart.js's default handler, so `meta.hidden` stays `null` and `dataset.hidden` decides visibility. This keeps the logic pure and testable with the existing mock.
- Legend toggles apply per chart, as Chart.js's default legend does.

### 6.4  Chart reuse vs rebuild

- Store `sweepMode: 'single' | 'multi'` on each sweep chart's meta in **both** modes: `{ results, unitSystem, sweepMode }`, plus `sweepHidden: { bullets: new Set(), steps: new Set() }` in multi mode.
- `canReuse` adds one condition: `_getChartMeta(id).sweepMode === mode`. A mode switch (single to multi or back) rebuilds through the existing `cc.innerHTML = ''; destroyCharts();` path. This prevents single-mode charts from inheriting multi-mode legend overrides and avoids un-setting Chart.js option proxies.
- In-place reuse in multi mode keeps `meta.sweepHidden`, so legend toggles survive progressive updates and unit-toggle re-renders. A rebuild clears it.
- `meta.results = sweepResultsList`, unchanged. Crosshair and readout keep working: all bullets share one range grid (`stepMeters`, `maxRangeMeters`), and `updateReadout` already hides rows that have no point at `dataIndex`.
- Animation uses the existing `_chartAnimation(datasets)` rule in both modes.

---

## 7  Single-bullet invariant (G6)

With 1 selected bullet, or 1 that resolves, these hold:

- `simulateAsync` is called 5 times through `Promise.all`, with the same bullets and requests as today.
- `onSweepStateChange(true, results)` gets **untagged** results, before rendering.
- The datasets deep-equal today's: labels, `SWEEP_COLORS`, no `borderDash`, no `bulletId`.
- The legend uses Chart.js defaults (`generateLabels` and `onClick` not overridden).
- Abort, `TrajectoryInputError`, and missing-bullet behaviour are unchanged.

**Every existing test in `tests/sweep.test.js` must pass unmodified.**

---

## 8  Threat model (STRIDE-lite, client-only)

| Asset / boundary | Risk | Mitigation (required) |
|---|---|---|
| Custom bullet `name` (user-controlled, localStorage or URL import) shown in legend, tooltip and subtitle | Tampering/XSS through HTML injection | Legend and tooltip text is drawn on canvas by Chart.js, not parsed as HTML. The subtitle uses `textContent` only. **Never** put `bullet.name` into `innerHTML` or `insertAdjacentHTML`. |
| Custom bullet `hexColor` | Injection into style or canvas strokeStyle | Always use `colorFor()`, which validates against `HEX_COLOR_RE` and falls back to a safe colour. |
| Worker pool | DoS through task fan-out | Bounded at `MAX_SELECTED_BULLETS (5) × 5 = 25` tasks per run, with the pool capped at 4 and the cache at 64. A new run aborts the previous one through `_nextSimSignal`. |
| Result cache | Integrity (tagged objects leaking into later non-sweep results) | R-IMM: always tag a copy. |

---

## 9  Frontend tasks (single builder, `app/sweep.js` + tests)

| # | Task | Acceptance |
|---|---|---|
| F1 | `buildSweepRequests` accepts `string \| string[]` (§4) | B1–B4 pass. String output deep-equals pre-change output. |
| F2 | `runSweep` path selection plus multi-path fan-out, tagging and completion (§5.1, 5.3) | S1–S9 pass. Single path unchanged. |
| F3 | Progressive render coalescer (§5.4) | S10 passes. At most 1 render in flight, and the last render equals the final snapshot. |
| F4 | `renderSweepCharts`: mode rule, multi datasets, subtitle, `signal` early return, boolean return (§6.2, 6.4) | R1–R3, R6–R10 pass. |
| F5 | `SWEEP_STEP_DASHES`, `buildSweepLegendItems`, `applySweepVisibility`, multi-mode legend wiring (§6.1, 6.3) | R4, R5 pass. |
| F6 | Coverage | 100% Jest statements, branches, functions and lines on `app/sweep.js`, with no new `istanbul ignore` except the existing "non-TrajectoryInputError" pattern. |
| F7 | BACKLOG.md | Mark S25-7 done with the PR number, in the same PR. |

Backend tasks: none (no server).

---

## 10  Jest tests required (`tests/sweep.test.js`)

Use a `makeBullet(id, name, hexColor)` factory and a deferred-promise helper (`let res; new Promise(r => res = r)`) to control resolution order. Check that `tests/__mocks__/chart.js` exposes what the tests need. Prefer driving legend handlers directly from `MockChart.mock.calls[n][1]` (the config) over extending the mock.

**buildSweepRequests**

- B1: the string argument deep-equals a literal 5-request expectation (regression lock), and `[id]` deep-equals `id`.
- B2: `['a','b','c']` gives 15 requests, bullet-major (`bulletIds[0]` is `a`×5, then `b`×5, then `c`×5), with step values cycling through `SWEEP_RANGES[param]`.
- B3: `[]` returns `[]`. `baseReq` is not mutated (frozen-object check).
- B4: an unknown param with an array still returns 5 × N requests and overrides no param field.

**renderSweepCharts**

- R1: single mode on a legacy untagged list. Datasets deep-equal the pre-change shape, `config.options.plugins.legend.labels.generateLabels` is `undefined`, and `meta.sweepMode === 'single'`.
- R2: multi mode with 2 bullets × 5 tagged entries. Each chart has 10 datasets, and `borderColor === colorFor(bullet)`, `borderDash === SWEEP_STEP_DASHES[s]`, label `"<name> · <v> <unit>"`, `bulletId` and `sweepStepIndex` are set. The subtitle ends `· 2 rounds`, and `meta.sweepMode === 'multi'`.
- R3: a sparse multi list (for example A steps 0 and 3, B step 2). Datasets exist only for those entries, and dash and step label come from the **tag**, not the array index. The subtitle says `· 2 rounds` even if only bullet A is present (`sweepBulletCount` 2).
- R4: `buildSweepLegendItems` puts bullet items before step items, with no duplicates. `hidden` flags reflect the sets, the step item has `pointStyle: 'line'` with the correct `lineDash`, and it uses the custom `stepSwatchColor`.
- R5: the legend `onClick` toggles bullet B, so all B datasets get `hidden: true` and `update` is called. Toggling step 2 hides it across bullets. A second click restores. Hidden from both bullet and step stays hidden until both are cleared.
- R6: mode switching. Single to multi rebuilds (`MockChart` called 3 more times, `destroy` called). Multi to multi reuses (no new `MockChart`). Multi to single rebuilds.
- R7: `sweepHidden` survives an in-place multi reuse (new datasets come back with `hidden` applied) and is cleared on rebuild.
- R8: if `signal` is aborted while `_loadChart` is pending, the call resolves `false`, no charts are created, and `#chartContainer` is untouched. A successful render resolves `true`. A chart load failure resolves `false` and shows `CHART_LOAD_ERROR_MSG`.
- R9: a custom bullet with a valid `hexColor` uses it. An invalid `hexColor` falls back to catalog colour or `'#4ADE80'` (through `colorFor`).
- R10: imperial `unitSystem` gives step labels in imperial units for multi mode.

**runSweep**

- S1: a single selection keeps every existing test green, plus: `simulateAsync` is called 5 times, `onSweepStateChange` gets entries **without** `sweepStepIndex`, and the datasets use `SWEEP_COLORS`.
- S2: 2 bullets give 10 `simulateAsync` calls (bullet-major, each with `applyMvSensitivity(bullet)`). `onSweepStateChange` is called **once** with 10 tagged entries in bullet-major/step order (`sweepBulletCount: 2`). The label resets to `SWEEP` and `#clearSweepBtn` shows.
- S3: progressive. With deferred promises, resolving bullet B step 4 first creates charts with 1 dataset before the rest settle. Resolving the rest out of order gives a final dataset order of bullet-major, step ascending. `onSweepStateChange` is not called until all settle.
- S4: R-IMM. The resolved mock object is not mutated (no `sweepStepIndex` on it), and the entry passed to state `!==` the resolved object.
- S5: abort mid-flight. Calling `ac.abort()` after the first resolve stops further renders and does not call `onSweepStateChange`. The label stays `'⏳ SWEEPING...'`.
- S6: an `AbortError` rejection without aborting the signal (pagehide) behaves like S5.
- S7: partial failure. One task rejects with `TrajectoryInputError`: `console.warn` is called, state is entered with 9 entries, and the charts show 9 datasets.
- S8: every task rejects with `TrajectoryInputError`. The label resets, there is no state change, and no charts are created.
- S9: with 2 selected and 1 missing (`getBulletById` returns null for one), the single path runs (5 calls, `SWEEP_COLORS`). With 2 selected and both missing, the label resets and there are 0 calls.
- S10: coalescing. Resolve all 10 tasks in the same tick. Sweep-chart render passes (count `MockChart` constructions + `update` calls on the first chart) number ≤ 2, and the last-rendered `meta.results` has length 10.
- S11: if `nextSignal` returns an already-aborted signal and the mock rejects with `AbortError`, there are no renders, no state change, and the label is not reset.

No changes are expected in `tests/ballistics.test.js`, because `ballistics.js` is untouched. If the builder finds a reason to change `ballistics.js`, they must propose it to the architect first.

---

## 11  Open questions for the user

- **Q1.** When some sweep tasks fail (for example an unreachable zero at one altitude), should the UI say so? An example would be a toast reading "2 of 15 sweep runs failed". Today failures are `console.warn` only.
- **Q2.** The range readout in sweep mode labels every row with just the bullet name. That gives 5 identical rows today and 5 × N in multi mode. Should we file a follow-up to label rows as `"<name> · <step>"`? It would change single-bullet readout text, so it was kept out of this story.
- **Q3.** Two custom bullets with the same `hexColor` cannot be told apart by colour. The legend and tooltip names still identify them. Is that acceptable, or should duplicate colours get a fallback?
