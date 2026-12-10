# Contract: Required-DOM contract (TEST-3)

Version: 1.0.2 · Date: 2026-12-09 · Status: **Accepted** (user review 2026-12-08; §9 questions resolved). All five phases shipped (§7).
Story: `BACKLOG.md` "TEST-3 · Required-DOM contract, without lowering any coverage threshold"
Background: `docs/test-suite-audit-2026-12.md` (strategy 7; the "Missing-element and coverage only" row, about 75 tests)
ADR: [`docs/adr/014-required-dom-elements-throw.md`](../docs/adr/014-required-dom-elements-throw.md)

## 1. Problem and goals

App modules look elements up with `document.getElementById('x')` and then guard with `if (!x) return` or `x?.…`. There are 340 lookup call sites in 17 modules, plus about 85 more behind local aliases (`$`, `get`, `_el`). None of those guards can fire in the shipped app, because `app/index.html` and the JS are built and hashed together. The guards exist anyway, so 100 % branch coverage needs about 75 tests whose only job is to delete an element and check that nothing throws.

Goals:
- One helper, `requireEl(id)`, that throws when a required element is missing (user decision 1).
- One registry of every ID the app looks up, and two contract tests that fail CI when code, registry and `index.html` drift apart. A third contract test, added in Phase 5, locks in the end state (§5.3).
- Remove the dead guards and their tests. Global coverage stays at 100/100/100/100. No new `istanbul ignore` directives.
- Delivery in phases, one PR per module group, `tools.js` first, each PR through devsecops (user decision 2).

Non-goals: changing behaviour that users can see; per-path coverage thresholds (rejected, see ADR 014); removing guards that protect against real runtime conditions (§4.3); `querySelector` lookups by class or attribute.

## 2. Helper API: `app/dom.js`

A new ES module with two exports and no imports.

```js
/**
 * The element with `id`. Throws when it is missing.
 * Use for static IDs from app/index.html, and for runtime-created IDs only after their creator ran.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function requireEl(id) {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Required element #${id} is missing from the page`);
  return el;
}

/**
 * The element with `id`, or null. Only for lookups classified optional in the registry (§4.3).
 * @param {string} id
 * @returns {HTMLElement|null}
 */
export function optionalEl(id) {
  return document.getElementById(id);
}
```

### 2.1 Throw semantics (exact)

| Aspect | Rule |
|---|---|
| Trigger | `document.getElementById(id) === null`. Nothing else: hidden, `display:none`, disabled or detached-then-reattached elements are found and returned. |
| Type | A plain `Error` (no subclass, no custom `name`). |
| Message | Exactly `` `Required element #${id} is missing from the page` ``, for example `Required element #dopeTable is missing from the page`. Tests match the whole string. |
| Timing | Synchronous, at the call. In an `async` handler the throw becomes a rejected promise. Neither the helper nor its callers catch it. |
| Side effects | None. No logging, no toast, no telemetry. The browser reports the uncaught error, and the E2E suite fails on any `pageerror` or `console.error` (`tests/e2e/helpers.js`). |
| Caching | None. Every call queries the document again, so tests that remount the shell never see stale nodes. |
| Argument | Not validated. `requireEl('')` throws with `#` and an empty name, which is fine. |

### 2.2 Call-site rules (all checked by §5.2 except where marked *review*)

1. Call `requireEl` or `optionalEl` with a **string literal** wherever the ID is static. Computed IDs are allowed only when declared in `DYNAMIC` (§3).
2. No aliases: `const $ = id => requireEl(id)`, `const get = requireEl` and the like are forbidden. The existing aliases (`tools.js` `$` ×2, `params-form.js` `get` ×2, `ballistics.js` `get`, `view3d.js` `_el`) are removed in their module's phase.
3. Do not call `requireEl` at module scope. Call it inside the function that needs the element. Init functions may keep the result in a closure. *(review)*
4. Do not use `?.` on a `requireEl` result, and do not test it with `if (!el)`. The coverage gate catches the dead branch anyway.
5. Do not wrap `requireEl` in a `try/catch` that swallows the error. *(review)*
6. A migrated module contains no `getElementById` token at all. All lookups go through `app/dom.js`.
7. `querySelector('#id …')` and `querySelectorAll('#id …')` with a literal selector count as a lookup of `id` for drift purposes (§5.2). Prefer `requireEl('id').querySelector('…')` when the scope element is required.

`app/dom.js` is added to `collectCoverageFrom` in `package.json`. It is covered by `tests/dom.test.js` (three tests: found element is returned, missing element throws the exact message, `optionalEl` returns `null` for a missing ID). knip sees both exports used by app modules once `tools.js` imports `requireEl`. `optionalEl` is first imported in Phase 2. Until then, the knip run in Phase 1 must still pass: `tests/dom.test.js` imports it, and knip's Jest entries count exports used by tests (the same reason `_resetToolsState` passes today).

## 3. Registry: the single source of truth

**File:** `tests/fixtures/dom-contract.js` (CommonJS, like the other test helpers).

**Why there:** app code doesn't need the list at runtime. `requireEl` throws whatever the list says, so shipping it would only add bytes to the main chunk. `tests/fixtures/**/*.js` is already a knip Jest entry (`knip.config.ts`), so the file is not reported as unused and its exports need no app consumer. Builders edit it as part of each phase. It is not under `contracts/`, so builders are allowed to change it.

```js
'use strict';
// TEST-3 DOM contract registry. Rules: contracts/required-dom.md. Keep every object's keys sorted.

/** Modules that look elements up only through app/dom.js. One group is added per phase (§7). */
const MIGRATED = ['app/ballistics.js', /* … all 17 modules after Phase 5 … */ 'app/view3d.js'];

/** Static IDs: each must exist exactly once in app/index.html. Value = migrated modules that requireEl() it. */
const REQUIRED = {
  applyBcBtn: ['app/tools.js'],
  // …
};

/** IDs that app code creates at runtime. Never in index.html. */
const RUNTIME = {
  adjustChart:       { createdIn: 'app/charts.js',        note: 'canvas written into #chartContainer by renderCharts' },
  customBulletGroup: { createdIn: 'app/custom-bullets.js', note: 'group element appended to #bulletList when custom bullets exist' },
};

/** Lookups that may legitimately return null. The guard stays. Reasons are listed in §4.3. */
const OPTIONAL = {
  bulletList: { in: ['app/ballistics.js'], reason: 'boot-probe', note: 'importing app/ballistics.js without the app shell must not boot the app' },
  customBulletGroup: { in: ['app/bullet-selector.js'], reason: 'state-dependent', note: 'the custom group exists only while custom bullets are rendered into #bulletList, so it is absent before the first render and when none are saved' },
};

/** Non-literal lookups in migrated modules, one entry per call site. */
const DYNAMIC = {
  // 'app/unit-dom.js': [{ kind: 'required', expr: 'id of UNIT_INPUT_CONFIG in syncUnitToggleUI', ids: ['zeroRange', /* … */] }],
};

module.exports = { MIGRATED, REQUIRED, RUNTIME, OPTIONAL, DYNAMIC };
```

Field rules:
- `REQUIRED[id]`: a non-empty array of migrated module paths.
- `RUNTIME[id].createdIn`: the module that assigns the ID. `note` is free text.
- `OPTIONAL[id]`: `in` is an array of module paths (migrated or not), `reason` comes from the §4.3 enum, and `note` is non-empty and names the condition under which the element is absent.
- `DYNAMIC[file][i]`: `kind` is `'required'` or `'optional'`. `expr` names the source of the ID. `ids` lists every possible ID when the set is closed (lookups in loops over literal tables). A `prefix` replaces `ids` for open sets such as `'card-'`. An optional entry also carries `reason` and `note`.

Phase 1 seeds `RUNTIME` with every literal ID that any module in `app/` looks up but `index.html` does not contain. The two known at design time were `adjustChart` and `customBulletGroup`, shown above. The §5.2 pending check lists any others when it first runs; add each one with its creator, or with an `OPTIONAL` reason.

An ID can be in both `RUNTIME` and `OPTIONAL`: `RUNTIME` records where it is created, `OPTIONAL` records a lookup that can run before it exists (§4.2). `customBulletGroup` is the example: `custom-bullets.js` creates it, and `bullet-selector.js` looks it up with `optionalEl` (`state-dependent`). After Phase 5 the registry holds 17 `MIGRATED` modules, nine `RUNTIME` IDs (the eight chart canvases and `customBulletGroup`), two `OPTIONAL` IDs (`bulletList`, `boot-probe`; `customBulletGroup`, `state-dependent`) and 45 `DYNAMIC` entries (38 after Phase 4, plus seven in `ballistics.js`).

## 4. Classification rules

Classify every lookup in a module during its phase. Work through the categories in this order.

### 4.1 (a) Required static: `requireEl('id')`

The ID is in `app/index.html` and the code runs only after the shell is mounted. In the app that means any code reached from `init()` or from a lazily imported chunk. Remove the guard, add the ID to `REQUIRED`. This covers almost every lookup: inputs, buttons, result containers, tab panels, and elements that are `hidden` or empty in some states. Hidden does not mean absent.

### 4.2 (b) Runtime-created: `requireEl('id')` after the creator, or `optionalEl` when the order isn't guaranteed

The element is created by app code (`innerHTML` templates, `createElement` plus `.id =`).
- If the lookup can **only** happen after the creating code has run, use `requireEl`. That holds when it's in the same synchronous function after the write, or in a function reachable only from the render that created it (document the caller in the `RUNTIME` note). Example: `charts.js` L1140 and L1164 look up a canvas right after writing `<canvas id="${def.id}">` and `<canvas id="adjustChart">`.
- If the lookup can happen before the creator runs or after a re-render removed the element, it's state-dependent. Use `optionalEl` and keep the guard (§4.3). Examples: `charts.js` L1031, where `canReuse` probes whether the chart canvases still exist; `bullet-selector.js` `optionalEl('customBulletGroup')`, which can run before `custom-bullets.js` has created the group.
- Add a literal ID to `RUNTIME`. Declare computed IDs (`def.id`, `'card-' + id`) in `DYNAMIC`.

### 4.3 (c) Genuinely optional: `optionalEl('id')`, the guard stays

Only these reasons are allowed (`reason` enum):

| `reason` | When | Examples |
|---|---|---|
| `boot-probe` | Detecting whether the app shell is present at module scope, so importing a module without the shell does nothing. | `ballistics.js` L1373 `if (optionalEl('bulletList')) { init(); … }` (registry `OPTIONAL.bulletList`; covered by `tests/ballistics-boot-probe.test.js`) |
| `state-dependent` | The element exists only in some UI states (runtime-created and not yet created, filtered out, or removed by a re-render). | `charts.js` L1031 reuse probe; `#customBulletGroup`, absent before the first render and when no custom bullets are saved; `card-<id>` bullet cards, absent when filtered out of `#bulletList` |
| `focus-fallback` | Restoring focus where the target may be absent or detached at that moment. The fallback (`?? document.body`) stays. | None today; any use needs a note naming when the target is absent. The only candidate, `ballistics.js` `importJsonBtn ?? document.body`, became `requireEl('importJsonBtn')` in Phase 5: the button is static in `index.html` (L388) and never removed. |
| `optional-ui` | UI that is deliberately missing from the shell in some build or page variant. There is none today; any use needs a note naming the variant. | none |

These are **not DOM lookups**. They stay untouched and are outside this contract: `try/catch` around `localStorage`, `history` and URL parsing (storage failure); capability checks (`navigator.clipboard?.writeText`, `typeof window.matchMedia === 'function'`); data guards (`r.request?.windSpeedKph`, `_lastDopeResults` null checks); and the two existing `istanbul ignore` directives on disabled buttons in `tools.js` (L274, L319), which guard state, not existence.

### 4.4 Rule of thumb for the other modules

1. Is the ID in `index.html`? Use `requireEl`, unless the code can run with no shell at all (`boot-probe`).
2. Is it created by app code? Use `requireEl` if the lookup always comes after the creator, otherwise `optionalEl` with `state-dependent`.
3. Does a test have to *delete* the element to reach the branch? Then the branch is dead. Remove it together with its test.
4. Does a test reach the branch by putting the app into a real state (empty results, no selection, a filtered list)? Then it's a state guard, not an existence guard. Keep the guard and the test, but rewrite the test to use the real shell (§6.2).
5. Loops over literal ID tables (`unit-dom.js` `UNIT_INPUT_CONFIG` and `ALL_UNIT_INPUTS`; `prefs.js` `DOM_ID_FOR_PREF`; `ballistics.js` `autoParamIds`) become `requireEl(id)` with a `DYNAMIC` entry listing every ID. The `if (!el) continue` goes.

## 5. Contract tests: `tests/dom-contract.test.js` (jsdom environment)

The test reads `app/index.html` with `DOMParser`, as `tests/helpers/dom-fixture.js` does, and reads app sources with `fs`. Files scanned: every `app/**/*.{js,ts}` except `app/dom.js`, `app/sw.js`, `*.d.ts`, `app/physics/**` and `app/data/**`.

Patterns:
- Literal call: `` /\b(requireEl|optionalEl|getElementById)\(\s*(['"`])([A-Za-z][\w:.-]*)\2\s*\)/g `` (template literals containing `${` don't match).
- Any call: `/\b(requireEl|optionalEl|getElementById)\(/g`. Dynamic call sites are the difference between the two counts.
- Literal `#id` selector: `` /querySelector(?:All)?\(\s*(['"`])#([A-Za-z][\w-]*)/g ``

### 5.1 Test 1: required IDs exist exactly once in `index.html`

- For each key of `REQUIRED`, and each `id` in a `DYNAMIC` entry of kind `required` that isn't in `RUNTIME`: `doc.querySelectorAll('[id="<id>"]').length === 1`. On failure, list every missing or duplicated ID, not just the first.
- For each key of `RUNTIME`: the ID is **not** in `index.html`, and the source of `createdIn` contains it as a quoted literal.
- For each key of `OPTIONAL`: `reason` is in the §4.3 enum and `note` is non-empty.
- The keys of `REQUIRED`, `RUNTIME` and `OPTIONAL` are sorted. That keeps diffs readable.

### 5.2 Test 2: every lookup in `app/` is classified (drift fails CI)

For each **migrated** file F:
- (a) F contains no `getElementById` token, and no reference to `requireEl` or `optionalEl` that is not a call (`/\b(requireEl|optionalEl)\b(?!\s*\()/` outside its `import` line). This forbids aliases.
- (b) Every literal `requireEl('x')` has `x` in `REQUIRED` with F listed, or in `RUNTIME`.
- (c) Every literal `optionalEl('x')` has `x` in `OPTIONAL` with F listed.
- (d) The other direction, so the registry can't go stale: every `REQUIRED` entry listing F, and every `OPTIONAL` entry listing F, is actually looked up by literal in F.
- (e) The number of dynamic `requireEl` and `optionalEl` call sites in F equals `DYNAMIC[F].length` (0 when absent).
- (f) No `requireEl(…)?.` (`/\brequireEl\([^)]*\)\s*\?\./`).

For each **pending** (not yet migrated) file F:
- (g) Every literal `getElementById('x')`, and every literal `#x` selector, has `x` in `index.html`, `RUNTIME` or `OPTIONAL`. A renamed or deleted shell ID therefore fails CI from Phase 1 on, even in modules not yet migrated. Lookups behind aliases in pending modules are not visible to the scan. They become visible when their module migrates. After Phase 5 there are no pending files that look anything up; test 3 (§5.3) enforces that.

For all files: (h) every path in `MIGRATED` and in `REQUIRED`, `RUNTIME`, `OPTIONAL` and `DYNAMIC` exists; (i) in migrated files too, every literal `#x` selector has `x` in `index.html`, `RUNTIME` or `OPTIONAL`.

### 5.3 Test 3: end state (implemented in Phase 5)

Every scanned file that looks anything up is in `MIGRATED`, so (g) checks nothing. Test 3 locks that in with two assertions:
- No pending (non-`MIGRATED`) scanned file contains a `getElementById` token, a literal `#id` selector, any `requireEl`/`optionalEl`/`getElementById` call, any mention of `requireEl` or `optionalEl`, or an import from `dom.js`. A module that starts using `app/dom.js` must therefore be added to `MIGRATED`.
- `getElementById` appears in no file under `app/` other than `app/dom.js`. This scan covers every `app/**/*.{js,ts,mjs,cjs}` with no exclusions, so it includes `app/sw.js`, `app/physics/**` and `app/data/**`.

## 6. Test migration rules

### 6.1 Fixtures

Once a module uses `requireEl`, its tests mount the real shell:
- **Default: `mountAppDOM()`** (`tests/helpers/dom-fixture.js`). It costs one cached clone per call. Call it in `beforeEach`, because tests modify the DOM.
- **Documented minimal fixture: `mountAppFragment(...rootIds)`**, a new helper in `dom-fixture.js`. It replaces `document.body` with clones of the named subtrees, taken from the same cached real `index.html` body. It may be used only when every function the test calls looks up IDs inside those subtrees, and the `requireEl` throw enforces that. `range-card.test.js` (`RANGE_CARD_HTML`) and `effective-range-card.test.js` (`CARD`) already follow this pattern.
- **Hand-written markup containing a required ID is not allowed** in tests of migrated modules *(review)*. It drifts from the shell (option lists, default values, `aria-*`). Tests that need another state change the real DOM: set values, select options, clear text, insert an extra `<option>`.
- Tests that relied on a fixture's default values set those values explicitly. The shell's defaults may differ (for example `#effRangeThreshold` 1500, `#mpbrVitalCm`, `#frhpTargetCm`, `#clickValue`).
- Tests whose assertions depended on an element being absent from the fixture are adjusted. For example, `mv-truing.test.js` L108 expects `getContext` not to have been called; with the real shell `initMvTruing` calls it once for `#mvTruingTarget`, so the test clears the mock after init.

### 6.2 Delete, rewrite or keep

| Test kind | Action |
|---|---|
| Removes, replaces or omits an element only to show that the code doesn't throw or does nothing (`document.body.innerHTML = ''`, `.remove()`, replacing an input with a `<div>`) | **Delete** in the same PR that removes the guard. |
| Reaches a guard branch that is also reachable through a real state (empty note text, no results, no selection) | **Rewrite** on the real shell, using that state. |
| Behaviour test on a partial fixture | **Keep**, switch it to `mountAppDOM()` or `mountAppFragment()`. |
| Pins source line numbers in titles or comments ("covers line 886") | Drop the line reference when touching it. |

### 6.3 Coverage without new ignores

- Removing a guard removes both of its branches, so no new uncovered branch appears. The only branch added in any phase is the `requireEl` throw, which `tests/dom.test.js` covers.
- No new `istanbul ignore` in any phase. The `sec-audit` count goes down: 28 before Phase 1, 26 after Phase 1 (`tools.js` L463, L479), 19 after Phase 2, 19 after Phase 3, 17 after Phase 4 and 17 after Phase 5 (§7).
- Each phase also lowers the ceiling in `tests/sec-audit.test.js` (`≤ 40` before Phase 1, `≤ 17` after Phases 4 and 5) to the new actual count, so a removed ignore can't come back unnoticed (Q1).
- If deleting a test leaves a branch uncovered, that branch is either a state guard, which needs a real-state test (§6.2 rewrite), or a dead guard the PR missed, which should be removed. It must never be ignored.
- Coverage, knip, the random-order Jest run and E2E all pass in every PR.

## 7. Phase plan (one PR per row, each through devsecops)

| Phase | Modules | Lookups (`getElementById` + alias calls) | Test files touched | Tests deleted (planned, approx.) | Ignores removed (planned) | Shipped (`BACKLOG.md` TEST-3) |
|---|---|---|---|---|---|---|
| **1** | `tools.js`, plus `app/dom.js`, the registry, `tests/dom.test.js`, `tests/dom-contract.test.js`, `mountAppFragment` | 64 + 30 | `tools`, `effective-range-card`, `mv-truing`, `wind-direction`, and the DOPE (D2) and MPBR (D4) blocks of `elev-display` | 25 | 2 | Done: 70 required IDs; 25 deleted, 5 added; ignores 28 → 26 |
| 2 | Leaf helpers: `range-card.js`, `clicks.js`, `prefs.js`, `table.js`, `mv-sens.js`, `unit-dom.js`, `io.js` | 30 | `range-card`, `clicks`, `prefs`, `table`, `mv-sens`, `io`, and the table block of `elev-display` | ~10 | 6–7 (`prefs` L169, L188, L196, maybe L223; `table` L94, L99, L104) | Done: 9 deleted, 4 rewritten; ignores 26 → 19 (7) |
| 3 | Charts and lazy panels: `charts.js`, `sweep.js`, `drag-preview.js`, `view3d.js` | 64 + 21 | `charts`, `sweep`, `sweep-chartjs`, `drag-preview`, `view3d`, and the chart blocks of `elev-display` | ~12 | 0 | Done: 4 deleted, 1 added; 8 chart canvases in `RUNTIME`; ignores stay 19 |
| 4 | Sidebar controllers: `bullet-selector.js`, `custom-bullet-form.js`, `profile-bar.js`, `params-form.js` | 108 + 24 | `custom-bullets`, `ballistics-custom-form`, `ballistics-profiles`, `ballistics-selection` | ~15 | 2 (`bullet-selector` L31, `params-form` L129) | Done: 5 deleted, 1 added, 4 segments rewritten; ignores 19 → 17 |
| 5 | `ballistics.js`, then the final scan flip (§5.2) | 74 + 10 | `ballistics*.test.js` (already on `mountAppDOM`) | ~15 | 0 | Done: `ballistics.js` migrated; 3 deleted, 4 added (contract test 3; two boot-probe tests in `tests/ballistics-boot-probe.test.js`), 7 segments rewritten; tests 2,699 → 2,700; ignores stay 17; `getElementById` only in `app/dom.js`, enforced by contract test 3 |

The order goes from leaves to the orchestrator. Each phase's lookups depend only on markup, so phases are independent, but later phases share test files with earlier ones (`elev-display`). Phase 3 modules own eight of the nine `RUNTIME` entries (the chart canvases) and 11 of the 45 `DYNAMIC` entries. Phase 4 modules own the most `DYNAMIC` entries (19, 15 of them in `custom-bullet-form.js`), and Phase 4 already classified the `bullet-selector.js` `card-<id>` lookups and `#customBulletGroup` as `state-dependent`. Phase 5 shipped the only `boot-probe` (`bulletList`), the remaining `card-<id>` lookups, and seven `DYNAMIC` entries in `ballistics.js`.

### 7.1 Phase 1: classification of `tools.js` (all 70 IDs are required static)

Every lookup in `tools.js` is category (a). Every ID below exists once in `app/index.html` (checked 2026-12-08). Phase 1 adds no `RUNTIME`, `OPTIONAL` or `DYNAMIC` entries for `tools.js`. `#frhpR95` and `#frhpR50` are assigned at runtime (L1031) but never looked up by app code, so they stay out of the registry.

| Function (lines) | IDs → `requireEl` | Guards removed |
|---|---|---|
| `_buildDopeTable` (139–148, 242–248) | `dopeTable`, `dopeClickNote`, `dopeSignNote`, `dopePrintStack` | `if (!table) return`; `stack?.`; `if (note)` ×2; `if (signNote)` ×2; `if (stack)` |
| `_renderDopeDistanceInputs` (252–255) | `dopeDistanceRow`, `dopeAddDistBtn` | `if (addBtn)`; `if (!row) return` |
| `_copyDopeText` (290–293) | `dopeTable`, `dopeClickNote`, `dopeSignNote` | `if (!table) return`; `?.textContent` ×2. **Keep** `note ? … : ''` and `signNote ? … : ''`, because empty text is a real state. |
| `initDopeCard` (323–348) | `dopeAddDistBtn`, `dopeResetDistBtn`, `clickValue`, `clickValueCustom`, `dopeCopyBtn`, `dopePrintBtn` | six `?.addEventListener` |
| `initBcSolver` (376–401) | `bcCalcPrefillBtn`, `bcCalcBtn`, `bcCalcWeightG`, `bcCalcMvMps`, `bcCalcDropCm`, `bcCalcRangeM`, `bcCalcAltM`, `bcCalcTempC`, `bcCalcResult` | `?.` ×2; `if (!result) return`; `if (btn)` ×2; `rawTemp == null ? 15 :` (an input's `.value` is never null; `+''` is 0, as before) |
| `initTools` (452–523) | `toolCalcBtn`, `toolDrop`, `toolRange`, `toolResults`, `unitCalcBtn`, `unitValue`, `unitFrom`, `unitTo`, `unitSwapBtn`, `unitResults` | `istanbul ignore if` + `if (!resultsEl)` and `if (!container)` (−2 ignores); `if (calcBtn && dropEl && rangeEl)`; `if (unitBtn && valEl && fromEl && toEl)`; `swapBtn?.` |
| `renderMpbrTool` (600–614) | `mpbrCard` (scope for the existing `[data-unit-kind="vitalZone"]` query, now unguarded: `requireEl('mpbrCard').querySelector(…).textContent = vUnit`), `mpbrResults`, `mpbrVitalCm` | `if (unitEl)`; `if (!container) return`; `vitalInput ? … : NaN` |
| `initMpbrTool` (642–643) | `mpbrVitalCm` | `if (!inp) return` |
| `_updateTruingTargets` (745–748) | `mvTruingTarget`, `bcTruingTarget` | `if (mvEl)`; `if (bcEl)` |
| `refreshBcTruing` (754–755) | `solveBcBtn` | `if (btn)` |
| `initBcTruing` (767–829) | `bcTruingError`, `applyBcBtn`, `solveBcBtn`, `bcTruingResult`, `bcTruingApplyMsg`, `bcTruingRange`, `bcTruingDrop`, `bcTruingDropUnit`, `bcTruingValue`, `bcTruingCatalog`, `bcTruingDelta` | `$` alias; `?.addEventListener` ×2 |
| `initMvTruing` (842–899) | `truingError`, `mvTruingTarget` (through `_updateTruingTargets`), `truingCalc`, `truingResult`, `truingApplyMsg`, `truingRange`, `truingDrop`, `truingDropUnit`, `truingMV`, `truingDelta`, `truingApply` | `$` alias; `if ($('mvTruingTarget'))` (the call becomes unconditional); `?.addEventListener` ×2 |
| `initFrhpTool` (921–941) | `frhpTargetCm`, `frhpDispersionMoa`, `frhpTableDetails` | `if (!targetEl) return`; `if (detailsEl)`; `if (dispEl)`. **Keep** the `typeof window.matchMedia` check. |
| `renderFrhpTool` (956–1163) | `frhpSummary`, `frhpTable`, `frhpCompare`, `frhpCompareTable`, `frhpTableBullet`, `frhpError`, `frhpTargetCm`, `frhpDispersionMoa` | `if (!summaryEl) return`; the `if (!targetEl \|\| !dispEl) { showEmpty('') }` block; `if (tableEl)` ×2; `if (compareDivEl)`; `if (compareTableEl)`; `if (bulletSpanEl)` ×2; `if (errorEl)` ×2; `if (compareDivEl && compareTableEl)` |
| `_paintEffectiveRange` (1263–1273) | `effRangeResults`, `effRangeThreshold`, `effRangeError`, `effRangeThresholdJ` | `if (!output) return` |
| `initEffectiveRangeTool` (1328–1330) | `effRangeThreshold`, `effRangePreset` | `if (!input) return` |

Distinct `REQUIRED` IDs added in Phase 1: 70. That includes `mpbrCard`, which is new because the scope of the existing `querySelector` moves to `requireEl`.

Cross-card note: `setToolsUnitSystem` touches the DOPE card and the Effective Range card, and `renderDopeCard` reads `#clickValue`. Every test file that imports `tools.js` therefore uses `mountAppDOM()`, not `mountAppFragment`.

**Phase 1 tests deleted** (all in `tests/tools.test.js` unless marked):
L223 initTools absent · L460 copy with no `dopeTable` · L480 DOPE absent · L967 missing `#dopeSignNote` · L1145 `bcCalcBtn` absent · L1150 `bcCalcResult` absent · L1174 non-input `bcCalcTempC` · L1218 button removed mid-click · L1337 MPBR missing DOM · L1576 `refreshBcTruing` without button · L1941 missing `#frhpTargetCm` · L2151, L2157, L2163, L2170, L2179, L2186, L2194, L2199, L2205, L2212, L2219 (FRHP missing elements, 11 tests) · L2285 `renderDopeCard` without table · L2298 without click note · `effective-range-card.test.js` L176 "no-ops without the card". **25 in total.**

**Phase 1 tests rewritten:** `tools.test.js` L1037 becomes "COPY TEXT before any results omits the click-note line", using the real empty `#dopeClickNote`. This keeps the `note ? … : ''` false branch covered.

**Phase 1 fixtures replaced by `mountAppDOM()`:** `buildDopeDOM`, `buildFrhpDOM`, the inline fixtures at `tools.test.js` L176, L1549, L1803, L1839, L2241 and L2291; `effective-range-card.test.js` `CARD` (L90, L661); `mv-truing.test.js` L86; `wind-direction.test.js` L80; `elev-display.test.js` L140 and L194.

## 8. Acceptance criteria (every phase)

1. Every lookup in the phase's modules is classified per §4, and the registry is updated.
2. `tests/dom-contract.test.js` passes. As a temporary local check, misspelling one ID in `index.html` makes test 1 fail with that ID, and adding a stray `requireEl('nope')` makes test 2 fail.
3. Coverage is 100/100/100/100. The `istanbul ignore` count is at most the pre-phase count (§7), and the `sec-audit` ceiling equals the new count. knip is clean. Jest passes in random order. E2E passes with zero `pageerror`.
4. No change users can see: same text, same DOM output, same events.
5. `BACKLOG.md` TEST-3 records the phase and the new test and ignore counts. The final phase marks the story done.

## 9. Decisions (resolved 2026-12-08)

- **Q1 (ignore ceiling): yes.** Each phase lowers the `tests/sec-audit.test.js` ceiling from `≤ 40` to the actual count after that phase (28 → 26 → about 18), so removed ignores can't return. It only tightens a gate.
- **Q2 (`optionalEl`): keep it.** A one-line pass-through, so a migrated module has no raw `getElementById` and every optional lookup is greppable and checked against the registry (§5.2 (a), (c)).
