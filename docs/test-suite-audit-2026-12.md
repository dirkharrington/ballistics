# Ballistics App 2.0 — test suite audit (8 Dec 2026)

Repo: `dirkharrington/ballistics`, `main` @ `820a8cc`. Static review of every test title plus spot reads of tests and app code. The suite was not executed (no npm packages in the review environment), so there are no timing, coverage or mutation numbers here. Counts come from test titles and are approximate.

## Size and gates

- 54 Jest suites + 4 Puppeteer E2E suites; about 2,235 `test`/`it` call sites (about 2,196 unit, 39 E2E) before `.each` expansion.
- About 31,400 lines of tests against about 13,250 lines of app code (2.4 : 1).
- Coverage gate: 100 % branches, functions, lines and statements, global (`package.json` → `jest.coverageThreshold.global`). `istanbul ignore` budget enforced at ≤ 40 by `tests/sec-audit.test.js` (28 in use).
- CI runs the full unit suite with coverage on every frontend change, then E2E against the built `dist/`.

## Core tests to protect

### Safety: untrusted input and security
| Area | Where |
|---|---|
| Result-file import (size, count and point caps, `__proto__`, colour sanitising, version rejection) | `io.test.js`, `import-migrate.test.js` I2–I4, I17, `ballistics-io-tabs.test.js` import block |
| Share URLs (decode validation, latitude/azimuth never in URL, strict `cb=` parsing, length caps) | `url-state.test.js`, `ballistics-share.test.js` (Unicode anti-spoof, caps, duplicate names) |
| Custom bullets and storage (control/bidi characters, built-in name spoofing, names render as text, corrupt storage, 50-record cap) | `custom-bullets.test.js`, `prefs.test.js`, `profiles.test.js`, `ballistics-init.test.js` N2/N4 |
| CSV formula injection on export | `io.test.js` `csvCell` |
| DOM sinks and CSP | `sec-audit.test.js`, `index-html.test.js` SEC-3 |
| Hang / DoS guards | `physics-accuracy` A1, A2, C6; `physics-adr011` N11, N12, N16 V4, N17, N18; `physics-los` L14; `custom-bullets` "Simulate compatibility" |
| Service worker (GET only, non-OK responses never cached, offline 503) | `sw.test.js` |

### Safety: numbers a shooter acts on
| Area | Where |
|---|---|
| Engine against external references | golden fixture (`physics-engine`), ADR-011 N1 acceptance bands, Federal GM308M published table (`physics-los` E-EXT), independent RK4 reference (`tests/physics/los-reference.js`, `physics-accuracy` C3), hand-checked spin drift and Coriolis |
| Sign conventions (hold direction, MOA sign, wind clock) | `wind-direction.test.js`, `tools.test.js` `renderDopeCard`, `elev-display.test.js` |
| Never show untrustworthy values | BUG-DOPE-EXTRAPOLATE, provenance and unverified cells (`range-card`, `io` I19), legacy correction applied once only (`import-migrate` I5–I16) |
| Never show stale results | PERF-18 cancellation, BUG-LASTREQ, BUG-STALE-TOOLS, BUG-SWEEP-STATE, `effective-range-card` "replies that arrive after something changed" |
| Units and conversions | `units`, ENH-3 exports, `mach`, `clicks`, `mv-sens` |

### Behavioural
- The 39 E2E tests: boot, selection, lazy tabs, exports, custom bullets, drag models, sweep, URL restore, profiles, unit toggle, theme, MV/BC truing, line of sight, range card, drag preview, mobile drawer, keyboard tabs, 3D view.
- Feature-logic suites: `effective-range`, `frhp`, `range-card`, `sweep`, MPBR and BC solver in `tools`.

## Reduction candidates — first pass

Jest counts each `.each` row as a test; "after" counts rows.

| Candidate | ~Now | Approach | ~After |
|---|---|---|---|
| Parameter bounds re-tested per layer: `physics-engine` rules 1–12 (60) and twist/lat/az; `url-state` numeric bounds (re-tests `param-schema` through `decodeState`) | ~100 | One boundary table generated from `REQUIRED_/OPTIONAL_NUMERIC_PARAMS`; one delegation test per consumer; one engine-vs-schema parity test | ~30 |
| Drag-table rules in `drag-csv`, engine `customDragTable`, `custom-bullets` `isValidCustomDragTable` (all three use `DRAG_TABLE_LIMITS`) | ~55 | One shared case table run against all three validators | ~25 |
| Custom-bullet record and `cb=` field checks (`custom-bullets` `isValidCustomBulletRecord`/input bounds; `url-state` `decodeCbRaw`) | ~65 | Field × fault tables | ~25 |
| Import validation in `ballistics-io-tabs` (`ballistics.js` `importResultsFromFile` is a thin wrapper over `io.js`) | 24 | Move cases into `io.test.js` (which already has a partial table); keep 2 wiring tests | 2 |
| Missing-element and "coverage only" tests, e.g. 12 of 37 FRHP UI tests in `tools.test.js` (L1935, L2145–L2213); titles citing source lines ("line 1299") | ~75 | One required-DOM contract (global 100 % stays) | ~10 |
| Constant pins (`URL_BULLET_KEY is "b"`, `MAX_URL_CB is 3`, `DEFAULT_MAX_URL_LENGTH is 2048`, `POINT_STRIDE equals 9`, `returns 10 bullets`) | ~20 | Delete; behaviour tests already exercise the limits | 0 |
| CSS/HTML/docs text-matching (`css-perf` 52, `fonts`, `index-html`, `static-hygiene`, `docs-integrity`) | 76 | Move hygiene to Stylelint/ESLint/link check; keep contrast, CSP, print isolation | ~30 |
| One-off pins already subsumed: `mach.js removes dead FPS_PER_MPS` (vs "zero unused locals"), `dead pulse-border keyframe` (vs "zero unused @keyframes"), FEAT-2 test 8 Coriolis bracket (subset of `physics-accuracy` C1; tests 6–7 likely covered by C5) | ~6 | Delete | 0 |

First-pass net: roughly 300 fewer tests (about 13 %).

## Reduction candidates — second pass

Found by cross-referencing which test files call each exported function, comparing the `ballistics.js` wrappers with their modules, reading the E2E bodies side by side, and scanning for tests whose only assertions are weak. Rows exclude tests already counted above.

| Candidate | ~Now | Approach | ~After |
|---|---|---|---|
| Sweep tests left in `ballistics.test.js` (MH-4: `runSweep` 10, `clearSweep` 3, `renderSweepCharts` 6, button visibility 5). The logic moved to `sweep.js` (ENH-7) and `sweep.test.js` covers it (S1–S13, R1–R10); 10 titles cite source lines (e.g. "line 1256") that now point at unrelated `init()` code. `sweep.js` is not mocked, so these re-run the module through a 20-line wrapper. | 24 | Keep 1 run wiring, 1 clear wiring, 1 visibility test | 3 |
| Theme toggle re-tested through the wrapper (`ballistics-init` UX-9). `prefs.test.js` already covers restore, toggle-and-persist, absent button. | 10 | Keep "init wires the toggle and re-themes charts" + a direct-call wrapper test; storage failure stays in `prefs.test.js` | 2 |
| Export wrappers in `ballistics-io-tabs` (`exportCSV/JSON/Markdown/PNG`, `.export-btn`, `#exportCsvBtn`) re-checking `io.js` output | 11 | Keep empty-results guard, toast + menu close, PNG button | 4 |
| Tab switching: `switchTab` (4) + click wiring per tab (3) | 7 | One table test; S26-5 keyboard test stays | 2 |
| Truing wiring in `ballistics-custom-form` repeating `mv-truing` / `tools` UI cases ("no simulation" guidance, disabled before a run, unreachable drop, save failure) | 5 | Delete the repeats | 1 |
| `convertUnit`: 24 pairwise examples (`tools.test.js` L56–L160) | 24 | Round-trip + transitivity properties over every pair, plus 2 anchors (m/s→ft/s, cm→in) | 4 |
| Chart label layout examples (`charts.test.js` S25-4 "label layout") | 17 | 4 properties: no overlap, inside plot area, ≥ 2 px gap, flip only at right edge | 4 |
| Physics: 5 wind tests in `physics-engine` (L196–L226) superseded by `wind-direction.test.js`; slow-bullet tests L234/L243/L432 vs N11a/N11c; `solveBC` round trips in 5 places (A1, N9, L11, PERF-17 L219, PERF-30 L314) | 13 | Delete wind and slow-bullet repeats; one round-trip table (keep A1's limit check) | 3 |
| Perf tests that pin how, not what: Chart.js registers Decimation and not CategoryScale; `parsing: false`/LTTB config flags; tension/animation thresholds; instance reuse without `destroy()`; single delegated listener set; card update touches no siblings; single DOM pass; `_bulletById` index sync; `setItem` skipped for unchanged keys; per-table compile cache; warm-bracket hint | ~14 | Nightly benchmark with 2–3 budgets (simulate 5 bullets, render compare mode, sweep) | 3 |
| FRHP and preset constants/data: `FRHP_CROSSOVER_C` (5), FRHP bounds (3 not counted above), `ATMOSPHERIC_PRESETS` (6, ranges hard-coded rather than read from `param-schema`), FRHP "both bad → target" = "target checked first" | 15 | Keep the 2 √(−ln p) derivation checks; one preset test against `param-schema` | 3 |
| Duplicated code tested three times: roving keyboard index (`bullet-selector.js`, `custom-bullets.js`, tab bar in `ballistics.js`); busy-button handling (3 copies in `tools.js`) | ~10 | Extract `rovingIndex()` and `withBusyButton()`, test once, keep one wiring test each | ~4 |
| E2E duplicates: `features` S23-5a ×2 (same flow and empty-name error as `app` "custom bullet catalog"); S23-5b export (the import test already exports); multi-bullet (fold deselect into `app` toggle test); S23-5c theme (fold reload into `ux` light-mode test); `physics` S25-1-4 notice (fold into boot test); S25-1-1 + S25-1-2 (one test); MODEL pill + G5 run (one test) | 39 | Fold 8 into existing tests | 31 |

Second-pass net: about 110 more after removing overlap with the first pass (several sweep and FRHP tests were already in the missing-element row). Combined: about 410 fewer, about 18 % of the suite, and 8 fewer E2E tests (the slowest kind).

## Tests that don't test what they claim

- `physics-engine.test.js` L78 "accepts 0.1" (rule 3, BC) runs `simulate(BASE_BULLET, BASE_PARAMS)` with BC 0.475; L107 "accepts 10" (rule 6, step) runs with step 100. L143, L152, L162 ("accepts absent") are the same call. Five tests, one assertion (`toBeDefined`), two boundaries never exercised. (Fixed in the first trim pass, PR 275.)
- L202 "wind drift is computed when wind is nonzero" only checks that points exist.
- A heuristic scan finds about 120 tests whose only assertions are `toBeDefined`, `not.toThrow`, `toHaveBeenCalled()` or "length > 0". Most are already in the rows above (engine "accepts" tests, missing-element tests); about 20 others need a real assertion or deletion. Mutation testing will confirm which.

## Drift found while checking

`app/physics/engine.ts` `validate()` keeps its own bounds instead of reading `param-schema.js`, and they differ:
- sight height: engine accepts anything ≤ 150 mm, including 0 and negatives; schema requires > 0. The engine's rule-11 tests have no negative case.
- wind: engine has no upper limit; schema caps at 200.
- altitude: engine has no upper limit; schema caps at 10,000.

Every UI, URL and profile path checks the schema before simulating, so this does not appear reachable today. A parity test would make each difference deliberate or remove it.

## Strategies

1. Mutation testing (StrykerJS, Jest runner, `perTest` coverage analysis) on `physics/engine.ts`, `io.js`, `url-state.js`, `custom-bullets.js`, `import-migrate.js`, `drag-csv.js` and the DOPE code in `tools.js`. Take a baseline before cutting; tests that kill no unique mutant are deletion candidates, and the score must not drop after. Slow on the RK4 engine: scope it and run nightly or incrementally.
2. **Not adopted (decision 8 Dec 2026): the global 100 % gate stays.** Per-path coverage thresholds (originally proposed): keep 100 % on `app/physics/**` and the safety modules; about 90 % branches on DOM orchestration (`ballistics.js`, `charts.js`, `view3d.js`, `tools.js` UI). This removes the pressure that creates coverage-only tests.
3. Schema-driven validation tests plus parity tests (see table and drift).
4. Shared case tables across layers that share limits (drag tables, custom-bullet records).
5. Property-based tests (e.g. fast-check) where many examples stand in for one rule: URL encode/decode, packed-points, export→import and unit round-trips; `convertUnit`; chart label layout; physics metamorphic properties (monotonic in BC/MV, azimuth and hemisphere symmetry, twist/Coriolis/Eötvös leave other fields unchanged); fuzzing the drag CSV, `cb=` and import-JSON parsers. Fixed seeds for reproducibility.
6. Lint instead of text-matching tests for CSS and code hygiene.
7. Required-DOM contract: one list of IDs the app needs, one test that `index.html` has them, a `requireEl()` helper that fails fast; drop per-element `if (el)` guards and their tests.
8. Test impact on PRs (`jest --changedSince=origin/main`), full suite on `main`. Fewer tests run, not fewer written.
9. Regression-test policy: add a ticket-specific test only when no existing test would have caught the bug; put it in the behaviour's section, not a ticket-named block.
10. Wrapper rule: `ballistics.js` tests check wiring only (the right module is called with the right state, and the result reaches the page). Module behaviour is tested in the module's own file. When code moves to a module, its tests move too; titles that cite source lines are a sign they didn't.
11. Deduplicate code to deduplicate tests: one helper per behaviour that exists in several places (roving keyboard nav, busy buttons, drag-table rules), tested once.
12. Perf checks as a benchmark, not as assertions about which internal calls happen.

Not a test-count change: the eight `ballistics-*.test.js` files each repeat the same `engine-async` mock and DOM mount; a shared setup file would cut lines, not tests.

## Suggested order

0. Stryker baseline on the safety modules.
1. Delete constant pins and subsumed one-off pins; fix or delete the five identical engine "accepts" tests.
2. Move import and export cases to `io.test.js`; remove the MH-4 sweep fossils and UX-9 theme repeats; dedupe the Coriolis, wind and slow-bullet physics tests.
3. Fold the 8 E2E duplicates.
4. (Per-path thresholds not adopted; global 100 % stays.) Remove coverage-only and missing-element tests only as the guards they cover are removed.
5. Schema-driven parameter tests + engine parity test (decide on the drift).
6. Shared drag-table and custom-bullet case tables; extract `rovingIndex()` / `withBusyButton()`; property tests for round-trips, `convertUnit`, label layout and parsers.
7. Replace perf-implementation tests with a nightly benchmark.
8. Re-run Stryker and confirm the score holds.
