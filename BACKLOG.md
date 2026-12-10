# Backlog

_Baseline: 2026-11-13 · Pure-browser SPA. All physics in TypeScript. No Rust, no Java, no server._
_Sprint history archived in git (through PR #82)._

---

## Milestone 1 — TypeScript physics engine

### ~~SPA-1 · Type the physics engine · FE · Size S~~ ✅ Done (PR #86)

`simulateBulletJS()` already implements the full physics correctly and is the
current no-WASM fallback. This story promotes it to the one and only engine by
adding TypeScript types and removing everything above it in the stack (the WASM
loader, the web worker, and the WASM/JS dispatch layer).

**Work items:**

1. Add TypeScript to the project. Vite already transpiles TS natively — just add
   `tsconfig.json` and rename files from `.js` to `.ts` (or keep `.js` with JSDoc
   types if preferred; both work with Vite).
2. Define typed interfaces for the physics boundary:
   ```ts
   interface Bullet { id: string; name: string; massGrains: number; bcG1: number; bcG7?: number; diameterInch: number; muzzleVelocityFps: number; /* … */ }
   interface TrajectoryParams { rangeMeters: number; zeroRangeMeters: number; windSpeedMps: number; windAngleDeg: number; altitudeMeters: number; temperatureCelsius: number; shootingAngleDeg?: number; latitudeDeg?: number; azimuthDeg?: number; customDragTable?: DragPoint[]; }
   interface DragPoint { mach: number; cd: number; }
   interface TrajectoryPoint { rangeMeters: number; dropCm: number; windDriftCm: number; velocityMps: number; energyJ: number; timeOfFlightSec: number; moaAdjustment: number; mradAdjustment: number; spinDriftCm: number; coriolisDeflectionCm: number; }
   ```
3. Remove `engine-client.js`, `engine/loader.js`, `engine.worker.js`, the WASM
   init chain, and the `virtual:wasm-engine` Vite plugin. Delete the WASM
   dispatch logic in `ballistics.js` (the `try { WASM } catch { simulateBulletJS }`
   wrapper). `simulateBulletJS` becomes `simulate` — the only path.
4. Remove `virtual:physics-tables` plugin (the TS engine inlines its own
   constants, same as `simulateBulletJS` does today).
5. Keep the `virtual:bullet-catalog` Vite plugin — bullets still bundled at build
   time from `bullets.yaml`.
6. Keep the Service Worker — it still caches static assets for offline and repeat
   visits.

**Coverage:** 100% Jest. The JS fallback tests already cover the physics; rename
and retype them. Remove tests that exercised WASM loading, worker messaging, and
the WASM/JS dispatch path.

**Acceptance:**
- `npm run build` completes with no Rust toolchain present.
- `npm test` passes at 100/100/100/100.
- `simulateBulletJS` and all WASM references are gone from the codebase.

---

## Milestone 2 — Drop the server

### ~~SPA-2 · Remove server API calls · FE · Size M~~ ✅ Done (PR #89)

Replace every `fetch('/api/...')` call with direct calls to the TS engine from
SPA-1. No network requests are made at runtime.

**Call sites:**

| Call | Replacement |
|---|---|
| `POST /api/rpc` (trajectory, 2 sites) | `simulate(bullet, params)` — synchronous, inline |
| `POST /api/trajectories/custom` | `simulate(bullet, params)` — same call, custom fields already in `TrajectoryParams` |
| `GET /api/trajectories/compare/stream` (SSE) | `Promise.all([simulate(b1, req), simulate(b2, req)])` — both results arrive in one microtask; progressive rendering via `requestAnimationFrame` if needed |
| `POST /api/trajectories/compare` (non-streaming fallback) | Same `Promise.all` call |
| `POST /api/rpc` (`bullets.list` online probe) | Delete — remove all online/offline toggle logic; with no server the app is always "ready" |

**Coverage:** 100% Jest. All replaced paths need tests covering the TS engine call and the UI update that follows.

**Acceptance:**
- Loading `index.html` from `file://` (no server) works end-to-end.
- No requests to `/api/` under any interaction (verify with browser network tab).
- Compare tab returns both results.
- The "Offline" indicator and online-probe logic are gone.
- Jest passes at 100/100/100/100.

---

### ~~SPA-3 · Delete Java backend and Rust engine · DevSecOps · Size S~~ ✅ Done (PR #92)

Delete every artefact the Java backend and WASM pipeline produced. After SPA-1
and SPA-2, nothing in the runtime references them.

**Delete:**
- `src/main/java/` — Spring Boot application code
- `src/test/java/` — JUnit / JaCoCo tests
- `pom.xml`, `mvnw`, `mvnw.cmd`, `.mvn/`
- `engine/` — entire Rust / wasm-pack workspace (`ballistics-core`, `ballistics-wasm`)
- `Dockerfile`, `docker-compose.yml`, `docker-compose.monitoring.yml`
- `src/main/resources/physics-tables.yaml` — only consumed by Java engine
- `src/main/resources/application*.yml` — Spring config
- `engine/pkg/`, `src/main/resources/static/wasm/` build artefacts (if committed)

**Keep:**
- `src/main/resources/static/` — the entire frontend
- `src/main/resources/bullets.yaml` — bullet catalog source of truth

**CI:** Remove `rust-build` and `java-build` jobs and all `needs:` references to
them. Remove OWASP dependency check (Java-only). Remove Trivy container scan
(no container). Keep: `frontend-build` (Jest + Vite). Keep: Trivy filesystem
scan for npm dependencies. Keep: CodeQL JavaScript.

**Acceptance:**
- `git grep -r 'import.*java\|\.java\|pom\.xml\|wasm-pack\|ballistics-core'` returns nothing.
- CI has one job: `frontend-build`.
- `npm run build` succeeds from a clean checkout with only Node installed.

---

## Milestone 3 — Clean project structure

### ~~SPA-4 · Flatten source layout · FE · Size S~~ ✅ Done (PR #93)

The Maven directory convention (`src/main/resources/static/`) is a Java
artefact. Rename it. Contract: `contracts/spa4-flatten-layout.md` v1.0.0.

**Move:**
- `src/main/resources/static/` → `app/`
- `src/main/resources/bullets.yaml` → `app/data/bullets.yaml`
- `src/test/js/` → `app/tests/` (or keep at root `tests/` — pick one)

**Update:**
- `vite.config.js`: `root: 'app'`, `outDir: '../dist'`, update all
  `resolve(__dirname, 'src/main/resources/...')` paths in plugins
- `package.json` Jest `roots` and `testMatch`
- CI `paths-filter` entries
- `.gitignore` — add `dist/`, remove `target/`

**Acceptance:**
- No path in the repo references `src/main/resources`
- `npm run build` outputs to `dist/`
- `npm test` finds and runs all suites

---

## Milestone 4 — Deploy

### ~~SPA-5 · Static hosting · DevSecOps · Size S~~ ✅ Done (PR #107)

Publish the Vite output to a static host on every push to `main`.

**Recommended host:** GitHub Pages (zero infra, same repo).

**Work items:**
1. Add `deploy` job in `ci.yml` — runs after `frontend-build`, conditioned on
   `github.ref == 'refs/heads/main'` and `github.event_name == 'push'`
2. Use `actions/deploy-pages` to publish `dist/`
3. Set Vite `base` to match the deployed path (`/ballistics/` for a project site,
   `/` for a custom domain or org site)
4. Update Service Worker scope to match
5. Add `CNAME` file if using a custom domain

**Acceptance:**
- Push to `main` → site live at the configured URL within 2 minutes
- Service Worker registers and caches assets on first load
- Hard refresh at the deployed URL loads the app

---

## Milestone 5 — Maintenance & Cleanup

### ~~CLN-1 · Remove stale artefacts · FE · Size S~~ ✅ Done (PR #95)

Delete files and folders that existed only to support the Java/Maven/Docker
stack. None are referenced by the app or tests.

**Delete:**
- `monitoring/` — Grafana dashboard JSON + `prometheus.yml`; no Docker Compose
  stack remains to run them
- `node/` — Node.js binary and npm scripts bundled by `frontend-maven-plugin`
  for offline Maven builds; npm runs from PATH now
- `.vscode/settings.json` — contains only `java.compile.nullAnalysis.mode` and
  `java.configuration.updateBuildConfiguration`; delete the file entirely (or
  the two keys if other settings exist)

**Update:**
- `.gitignore` — add `target/` (JaCoCo / Vite cache directory still present
  locally but not ignored); `target/` currently not in `.gitignore`
- `app/drag-csv.js` — remove stale comment "drag model override requires server
  update" from the file input help text; server is gone

**Acceptance:**
- `monitoring/`, `node/` are deleted from the repo
- `git grep -r 'java\.' .vscode/` returns nothing
- `target/` appears in `.gitignore`
- No comment in `app/drag-csv.js` references "server"

---

### ~~CLN-2 · Rewrite README.md · FE · Size M~~ ✅ Done (PR #96)

The README documents a Java/Spring Boot/Docker/REST stack that no longer exists.
Rewrite it to reflect the current pure-browser SPA.

**Remove entirely:**
- "Run with Maven", "Run with Docker", "Run with Monitoring Stack" sections
- "API Reference" section (all `/api/` endpoints)
- "Configuration" section (Spring properties)
- Architecture diagram showing `fetch /api/...` and Spring Boot
- Prerequisites: Java 21+, Maven 3.9+, Docker

**Replace with:**
- **Getting started:** `npm install && npm run dev` → `http://localhost:5173`
- **Tech stack table:** Vite 6, TypeScript, Chart.js, Jest (100% coverage),
  GitHub Actions CI, GitHub Pages
- **Architecture:** single-page app — Vite bundles `app/` → `dist/`; physics
  in `app/physics/engine.ts`; Service Worker caches assets for offline use
- **Project structure:** `app/` (source), `tests/` (Jest), `dist/` (build
  output), `contracts/` (design docs)
- **Build:** `npm run build` → `dist/`; `npm test` → Jest

**Keep:** Physics model section (RK4 integrator description is still accurate),
bullet catalog section (update path to `app/data/bullets.yaml`).

**Acceptance:**
- `grep -c 'maven\|spring\|java\|docker\|/api/' README.md` returns 0
  (case-insensitive)
- README passes a "cold read" — a developer with only Node installed can follow
  it to run the app

---

## Milestone 6 — Performance

### ~~PERF-1 · Move `simulate()` to a Web Worker · FE · Size M~~ ✅ Done (PR #99)

`simulate()` is synchronous and runs on the main thread. In worst-case usage
(10 bullets, 2 000 m range, 1 m step) it performs ~20 000 RK4 iterations per
click, blocking input and frame rendering for a visible stutter.

**Contract:** [`contracts/perf1-web-worker.md`](contracts/perf1-web-worker.md) v1.0.0 (2026-11-15)

**Work items:**
1. Create `app/physics/engine.worker.ts` — a module worker that receives
   `{ bullet, params }` via `postMessage` and replies with the
   `TrajectoryResult`.
2. Add a thin async wrapper `simulateAsync(bullet, params): Promise<TrajectoryResult>`
   in `app/ballistics.js` (or a new `app/physics/engine-client.ts`) that
   dispatches to the worker and resolves on `message`.
3. Pool or re-use the worker across calls; terminate on `pagehide`.
4. Update `runSimulation()`, `runCustom()`, and the sweep/compare paths to
   `await simulateAsync(...)`. Wrap the chart-render step in
   `requestAnimationFrame` to let the browser paint between computation and
   render.
5. Keep the synchronous `simulate()` export for Jest (workers are unavailable
   in jsdom); tests import the engine directly, not through the worker.

**Coverage:** 100% Jest. Worker dispatch logic is covered by mocking
`Worker` in `tests/`; physics tests continue to call `simulate()` directly.

**Acceptance:**
- UI remains responsive (no jank) during a 10-bullet, 2 000 m simulation.
- `npm test` passes at 100/100/100/100.
- Worker is terminated on `pagehide`.

---

### ~~PERF-2 · Service Worker: precache all Vite-hashed assets · FE · Size S~~ ✅ Done (PR #98)

The current `sw.js` precaches only four un-hashed URLs (`/`, `/index.html`,
`/ballistics.css`, `/manifest.json`). Hashed JS/CSS/font assets are cached
only on first use. A full offline load after cache warm-up still fetches
~10 network requests.

**Work items:**
1. Use Vite's `vite-plugin-pwa` (or a custom `generateSW`-style plugin) to
   inject the full Vite asset manifest into `sw.js` at build time as the
   precache list.
2. The `STATIC_ASSETS_TO_PRECACHE` constant becomes the generated manifest;
   remove the hand-maintained list.
3. Keep the existing `cacheFirstNetworkFallback` / `networkFirstCacheFallback`
   strategies and lifecycle handlers.

**Acceptance:**
- After one full page load, `chrome://serviceworker-internals` shows all
  hashed assets in the cache.
- Hard refresh with network set to "Offline" in DevTools loads the app fully.
- `npm test` passes at 100/100/100/100 (SW tests updated for new precache list).

---

### ~~PERF-3 · Lazy-load Chart.js · FE · Size XS~~ ✅ Done (PR #106)

Chart.js adds ≈ 200 KB (gzipped ≈ 65 KB) to the initial bundle. It is not
needed until the user clicks "Simulate". Dynamic import reduces the initial
parse cost on mobile and slow connections.

**Work items:**
1. Replace the static `import { Chart, … } from 'chart.js'` at the top of
   `app/ballistics.js` with a dynamic `const { Chart, … } = await
   import('chart.js')` inside `renderCharts()`.
2. Register Chart.js components immediately after the dynamic import.
3. Show the existing "Computing…" spinner while the import resolves (it already
   covers the simulation; it also covers the first import latency).

**Coverage:** 100% Jest. Mock `import('chart.js')` in tests (already mocked
for Chart constructor; update mock path if needed).

**Acceptance:**
- `dist/` initial entry chunk no longer contains Chart.js code (verify with
  `vite build --reporter json` or `npx vite-bundle-visualizer`).
- First "Simulate" click loads Chart.js once; subsequent clicks use the
  cached module.
- `npm test` passes at 100/100/100/100.

---

## Milestone 7 — User Experience

### ~~UX-3 · Bullet list selection UX · FE · Size S~~ ✅ Done (PR #113)

The bullet list currently selects all rounds on first visit, has no way to
toggle all at once, and blocks simulation with a browser `alert()` when nothing
is selected. The user experience should start focused (one round), offer a
quick all/none toggle, and give the button itself the disabled feedback rather
than an interrupting dialog.

**Current behaviour (see `app/ballistics.js`):**
- `init()` line 1207: first visit selects all bullets (`bullets.forEach(b => selectedIds.add(b.id))`)
- `runSimulation()` line 169: zero-selection guard uses `alert('Select at least one round.')`
- No select-all control exists

**Work items:**
1. **First-visit default**: change line 1207 from selecting all bullets to
   selecting only `bullets[0]` (the first entry in the catalog).
   Returning visits still restore from `localStorage`; URL-driven selection is
   unchanged.
2. **Select-all / deselect-all checkbox**: add a `<label>` with an
   `<input type="checkbox" id="selectAllBullets">` above the `#bulletList`
   container in `index.html`. Wire it in `ballistics.js`:
   - **checked** → add every bullet id to `selectedIds`
   - **unchecked** → clear `selectedIds` (button becomes disabled; see below)
   - **indeterminate** (some but not all selected) → set
     `checkbox.indeterminate = true` whenever the count is between 0 and the
     total (exclusive)
   - Clicking an individual card must update the checkbox state to match.
3. **Disabled compute button**: replace the `alert()` guard in
   `runSimulation()` with a no-op early return; instead keep the `#runBtn`
   disabled while `selectedIds.size === 0` and re-enable it as soon as at
   least one bullet is selected. Update button disabled state in
   `updateBulletCards()` (called after every selection change).
4. Update `renderBulletList()` to call the new checkbox-sync helper so the
   state is correct after the initial render and after prefs/URL restore.

**Coverage:** 100% Jest. Test:
- First-visit default selects exactly one bullet (index 0).
- Selecting all individually checks the checkbox; deselecting one makes it
  indeterminate; deselecting the last unchecks it.
- Checking the select-all box adds all ids to `selectedIds`.
- Unchecking the select-all box clears `selectedIds`.
- `#runBtn` is disabled when `selectedIds` is empty; enabled when non-empty.
- `runSimulation()` returns early (no alert, no network/worker call) when
  `selectedIds` is empty.

**Acceptance:**
- Fresh load (cleared localStorage): exactly one bullet is selected and
  `#runBtn` is enabled.
- Unchecking that bullet disables `#runBtn`; checking any bullet re-enables it.
- The select-all checkbox reflects checked / indeterminate / unchecked
  accurately after every individual card click.
- Clicking select-all then deselect-all leaves zero bullets selected and
  `#runBtn` disabled.
- `npm test` passes at 100/100/100/100.

---

### ~~UX-1 · Custom bullet catalog · FE · Size M~~ ✅ Done (PR #113)

Users can only select bullets bundled at build time. Adding a custom load
(wildcat cartridge, handload, suppressor-specific subsonic) requires a code
change and a redeploy. This story lets users define and save custom bullets
locally without touching the source.

**Work items:**
1. Add a "Custom bullets" section to the bullet-selector UI with an **Add**
   button that opens an inline form: name, short name, mass (grains), BC G1,
   BC G7 (optional), diameter (inch), muzzle velocity (fps).
2. Validate inputs on submit (all required fields numeric and in range; name
   non-empty and unique within custom bullets).
3. Persist custom bullets to `localStorage` as a JSON array under a versioned
   key (e.g. `ballistics:custom-bullets:v1`). Wrap every read/write in
   try/catch — storage may be blocked or full.
4. Merge custom bullets with the bundled catalog at selector-population time.
   Custom bullets appear in a labelled group below built-in ones.
5. Add a **Delete** control per custom bullet (with a brief confirmation) that
   removes it from storage and from the selector. Prevent deletion of a bullet
   currently selected in either slot.
6. Pre-populate the form with the selected bullet when the user clicks an
   **Edit** control, saving back to the same entry.

**Coverage:** 100% Jest. Test: form validation (missing fields, out-of-range
values, duplicate name), localStorage serialisation/deserialisation, merge with
built-in catalog, delete guard when bullet is active, graceful degradation when
storage throws.

**Acceptance:**
- A custom bullet survives a hard refresh.
- Selecting a custom bullet and running Simulate produces a valid trajectory.
- Deleting a custom bullet removes it from the selector and storage.
- If `localStorage` is unavailable the UI renders with built-in bullets only
  and no uncaught error.
- `npm test` passes at 100/100/100/100.

---

### ~~UX-2 · Trajectory export · FE · Size S~~ ✅ Done (PR #113)

After a simulation the user has no way to take the data elsewhere — into a
spreadsheet, a ballistic card, or another tool. This story adds a one-click
CSV download of the full trajectory table.

**Work items:**
1. Add an **Export CSV** button to the results panel, visible only after a
   successful simulation (hidden or disabled before first run).
2. Build the CSV in-browser from the trajectory array:
   - Header row: `Range (m), Drop (cm), Wind Drift (cm), Velocity (m/s),
     Energy (J), Time of Flight (s), MOA Adjustment, MRAD Adjustment,
     Spin Drift (cm), Coriolis Deflection (cm)`
   - One data row per `TrajectoryPoint`; values rounded to two decimal places.
3. Trigger a download via a temporary `<a href="data:text/csv,...">` or
   `URL.createObjectURL` + `a.click()` pattern; revoke the object URL
   immediately after.
4. Name the file `<bullet-name>-<zero-range>m-zero.csv`
   (e.g. `Hornady-ELD-X-175gr-100m-zero.csv`), sanitising the bullet name
   (replace non-alphanumeric runs with `-`, trim leading/trailing dashes).
5. If the Compare tab is active, export both trajectories as a single CSV
   with a `Bullet` column prepended so rows are distinguishable.

**Coverage:** 100% Jest. Test: CSV header and row content, filename
sanitisation, compare-mode dual-trajectory output, button visibility state
before and after simulation.

**Acceptance:**
- Clicking Export CSV immediately downloads a file with the correct name.
- Opening the file in a spreadsheet shows labelled columns and one row per
  range step.
- Compare export contains rows for both bullets with the `Bullet` column
  populated.
- `npm test` passes at 100/100/100/100.

---

## Milestone 8 — Security hygiene

### ~~SEC-1 · Pin vulnerable transitive Jest dependencies · DevSecOps · Size XS~~ ✅ Done (PR #146)

Dependabot and Trivy report three open vulnerabilities (medium × 2, low × 1),
all transitive dependencies pulled in by Jest. None reach the browser bundle —
they exist only in the test environment — but they keep the security dashboard
red and will block any future devsecops gate that enforces zero open findings.

| Package | Version | Advisory | Severity | Via |
|---|---|---|---|---|
| `minimatch` | 10.2.6 | GHSA-g3hv-75wg-m249 | Medium | `jest` → `@jest/reporters` → `glob` → `minimatch` |
| `glob` | 13.0.6 | GHSA-3g3m-2fjr-6pw4 | Medium | `jest` → `@jest/reporters` → `glob` |
| `deepmerge` | 4.3.1 | GHSA-gcqx-w48m-w2h4 (CVE-2026-93753) | Low | `jest` → `jest-config` → `deepmerge` |

**Work items:**
1. Run `npm audit` and confirm all three are still open and unresolved upstream.
2. If a patched version is available for each package, add an `overrides` block
   to `package.json` to force the patched versions:
   ```json
   "overrides": {
     "minimatch": ">=<patched-version>",
     "glob": ">=<patched-version>",
     "deepmerge": ">=<patched-version>"
   }
   ```
3. Run `npm install` to regenerate `package-lock.json`, then `npm test` to
   confirm Jest still works with the pinned versions.
4. If no patched version exists for a package, dismiss the corresponding
   Dependabot alert with reason `tolerable_risk` and a note explaining the
   dev-only scope (these packages are never bundled into `dist/`).
5. Run `npm audit --audit-level=high` and confirm it exits 0 (medium/low
   findings that remain unresolvable are acceptable until upstream patches land).

**Coverage:** No coverage change — no app code changes.

**Acceptance:**
- `npm audit --audit-level=high` exits 0.
- Dependabot alerts #74 and #77 are closed (fixed or dismissed with rationale).
- Code-scanning alerts #83, #84, #85 are closed.
- `npm test` passes at 100/100/100/100.

---

### ~~SEC-2 · Resolve stale CodeQL XSS alert and audit innerHTML usage · DevSecOps · Size XS~~ ✅ Done (PR #113)

CodeQL alert #12 flags `innerHTML` usage as a potential DOM XSS vector at
`src/main/resources/static/tools.js` — a path that was deleted in SPA-4 (moved
to `app/tools.js`). The alert is stale: CodeQL's current analysis of the live
codebase does not re-raise it, suggesting the data flow does not reach a
sensitive sink. However, the alert remains open and the `innerHTML` calls in
`app/tools.js` should be audited before it is dismissed.

**Work items:**
1. Read `app/tools.js` lines ~110–145 (the two `innerHTML` assignments at the
   DOPE table render and the distance-input row render). Trace every value
   injected into the template literal:
   - `thCols`, `thSub` — confirm these come from computed constants, not
     user-controlled input.
   - `bodyRows` — confirm values are numeric trajectory results, not
     unsanitised strings.
   - `_dopeDistances[i]` in the input row — confirm values are validated
     integers before being written back into the DOM attribute.
2. If any path lets untrusted string data reach `innerHTML`:
   - Replace with `element.textContent`, `setAttribute`, or explicit
     `document.createElement` + `appendChild` calls so no HTML parsing occurs.
   - Write a regression test proving the sanitised path.
3. If all data flows are confirmed safe (computed numbers / controlled
   constants only):
   - Dismiss CodeQL alert #12 via the GitHub API with reason `false_positive`
     and a note that the flagged file no longer exists and the equivalent code
     in `app/tools.js` only writes numeric values.
4. Confirm no other `innerHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write`
   calls exist elsewhere in `app/` that accept user-supplied strings without
   sanitisation (`grep -rn "innerHTML\|insertAdjacentHTML" app/`).

**Coverage:** If any `innerHTML` call is replaced, add or update tests for the
affected render function to cover the data-flow fix.

**Acceptance:**
- CodeQL alert #12 is closed (dismissed as false positive or fixed).
- `grep -rn "innerHTML" app/` shows only calls where every interpolated value
  is a numeric expression, a trusted constant, or explicitly sanitised.
- `npm test` passes at 100/100/100/100.

---


## Sprint 9 — Performance

These ten stories ship as **stacked PRs**, merged in the order listed. Each branch is cut from the one before it. The decisions and rationale are in ADR 010, [`contracts/adr-sprint9-performance.md`](contracts/adr-sprint9-performance.md). Before PERF-4 merges, record the baseline from ADR 010 §4: Lighthouse mobile, the SW precache byte total, and the timing of a 10-bullet, 2 000 m, 1 m-step simulation.

Stack: PERF-4 → PERF-5 → PERF-6 → PERF-7 → PERF-8 → PERF-9 → PERF-10 → PERF-11 → PERF-12 → PERF-13

---

### ~~PERF-4 · Vite build target `esnext` and disable `reportCompressedSize` · DevSecOps · Size XS~~ ✅ Done (PR #115)

`vite.config.js` doesn't set `build.target`, so Vite 8 lowers syntax to its default browser baseline. The app already needs module workers (`create-physics-worker.ts`) and a module service worker (`navigator.serviceWorker.register(..., { type: 'module' })`), so lowering gains no browsers and only makes the output bigger. `reportCompressedSize` defaults to `true`, so every build gzips each chunk just to print a size column.

**Work items:**
1. In `vite.config.js`, add `target: 'esnext'` and `reportCompressedSize: false` to `build`.
2. Leave `build.cssTarget` unset, so it inherits `target`. Leave the `worker` block unchanged, since worker output also follows `build.target`.
3. Above `target`, add a one-line comment saying why: the browser floor is already set by module workers and module SWs. The fallback is `'es2022'` if a target browser breaks.
4. Record `npm run build` wall time before and after (median of 3 runs, `time npm run build`) in the PR description.

**Coverage:** No app code changes, so coverage is unchanged.

**Acceptance:**
- `npm run build` no longer prints the gzip size column.
- Served with `npm run build && npx vite preview`, the built app loads and completes a simulation in current Chrome, Firefox and Safari, on desktop and iOS.
- Build time is not slower.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-5 · Preload critical fonts · FE · Size XS~~ ✅ Done (PR #118)

`app/index.html` has no font preloads. The browser finds the woff2 files only after `ballistics.css` downloads and parses and an element that uses them is styled. With `font-display: swap`, the header then reflows visibly.

**Work items:**
1. In `app/index.html`, add three preloads immediately **before** `<link rel="stylesheet" href="./ballistics.css">`. Use the same root-relative `/fonts/…` form that `ballistics.css` uses, so Vite resolves both to the same fingerprinted asset:
   ```html
   <link rel="preload" href="/fonts/rajdhani-400.woff2"        as="font" type="font/woff2" crossorigin>
   <link rel="preload" href="/fonts/share-tech-mono-400.woff2" as="font" type="font/woff2" crossorigin>
   <link rel="preload" href="/fonts/orbitron-900.woff2"        as="font" type="font/woff2" crossorigin>
   ```
   Why these three: Rajdhani 400 is the `body` face. Share Tech Mono 400 is used by the header subtitle, `.section-label`, `.param-group label` and the inputs. Orbitron 900 is the `<h1>`. Orbitron 700 and Rajdhani 600 are left to normal discovery, so preloads stay capped at 3 and don't compete with the CSS and entry JS.
2. `crossorigin` is **required**. Without it the preload is fetched in no-cors mode, `@font-face` can't reuse it, and the font downloads twice.
3. Check that `vite build` rewrites the preload `href`s to the same `/ballistics/assets/<name>-<hash>.woff2` URLs that the built CSS references. If Vite leaves them untouched, inject the links from a `transformIndexHtml` hook (`order: 'post'`) in `vite.config.js` that looks up the emitted file names in `ctx.bundle`. Don't move the fonts to `public/`, because `serviceWorkerPlugin` only precaches bundled assets (PERF-2).
4. Add `tests/index-html.test.js` (Node-side, `fs` read only). It asserts the three preload tags exist with `as="font"`, `type="font/woff2"` and `crossorigin`.

**Coverage:** HTML only, plus a file-reading test. The JS coverage denominator is unchanged.

**Acceptance:**
- In `dist/index.html`, each of the three preload `href`s **exactly matches** a font URL referenced in `dist/assets/*.css`.
- DevTools → Network (cold cache, Fast 4G): each preloaded font is requested **once**, at Highest priority, with `index.html` as the initiator. The console has no "preloaded but not used within a few seconds" warning.
- The header text no longer swaps visibly on a throttled cold load. Attach before and after filmstrip screenshots to the PR.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-6 · Audit and drop unused font weights · FE · Size S~~ ✅ Done (PR #119)

`ballistics.css` declares 9 `@font-face` faces (123 KB). The PERF-2 SW precaches **every** woff2 Vite emits, so every visitor downloads all 9 on SW install. A preliminary audit found no rule that uses Rajdhani 300 or 500. Rajdhani 700 is only requested for a `✓` glyph that falls outside the faces' `unicode-range`.

**Contract:** [`contracts/perf6-font-audit.md`](contracts/perf6-font-audit.md) v1.0.0 (2026-11-16)

**Work items:**
1. Build the family × weight usage matrix from CSS rules (resolving inheritance), UA-default bold elements, inline `style=` attributes, JS-generated markup and Chart.js canvas `font` configs. The method is in contract §3.1. Put the matrix in the PR description.
2. For each face with zero use, delete its `@font-face` block and `git rm` its woff2. Expected: `rajdhani-300` and `rajdhani-500`, plus `rajdhani-700` if the audit confirms it's unused.
3. Update the per-family weight comments and the stale file-header comment ("served by Spring Boot").
4. Add `tests/fonts.test.js`. It checks: every `src` exists, no file in `app/fonts/` is orphaned, no duplicate family/weight, and every PERF-5 preload has a matching `@font-face`.

**Coverage:** No app JS changes. The new test reads files only. `npm test` stays at 100/100/100/100.

**Acceptance:**
- `app/fonts/` and `dist/assets/` contain only the faces in use.
- The precache list in `dist/sw.js` no longer contains the deleted faces. The PR states the byte savings.
- Visual check on desktop and at ≤500 px width (screenshots in the PR): no glyph changes weight or falls back to a system font.
- No `.woff2` 404s during a full UI walk-through.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-7 · Vite manual chunk split (physics + vendor) · FE · Size XS~~ ✅ Done (PR #120)

No chunk strategy is configured. `app/ballistics.js` imports `TrajectoryInputError` from `./physics/engine.ts`, so the **main-thread** bundle carries the whole RK4 engine plus the G1/G7/atmosphere tables, even though only the worker runs them. Every UI-only deploy also changes the hash of the single entry chunk.

Vite 8 builds with Rolldown. The object form of `manualChunks` is no longer supported and the function form is deprecated, so use `codeSplitting.groups`.

**Work items:**
1. Create `app/physics/errors.ts` and move `TrajectoryInputError` into it, verbatim. In `engine.ts`, replace the class with `export { TrajectoryInputError } from './errors.ts';` so `engine.worker.ts` and the tests that import from `engine.ts` keep working. Point `app/ballistics.js` and `app/physics/engine-async.ts` at `./physics/errors.ts` and `./errors.ts`. Add `app/physics/errors.ts` to `collectCoverageFrom` in `package.json`.
2. In `vite.config.js`, add:
   ```js
   build: {
     // …PERF-4 keys…
     rolldownOptions: {
       output: {
         codeSplitting: {
           groups: [
             { name: 'vendor',  test: /[\\/]node_modules[\\/](chart\.js|@kurkle)[\\/]/, priority: 20 },
             { name: 'physics', test: /[\\/]app[\\/]physics[\\/]/,                     priority: 10 },
           ],
         },
       },
     },
   },
   ```
   Check the option name against the installed Rolldown type definitions (`OutputOptions`). If this Vite 8 release only exposes `advancedChunks`, use that with the same `groups` shape.
3. Keep the `vendor` test **narrow**. A broad `/node_modules/` can pull Vite's preload helper or modulepreload polyfill into `vendor`. That makes `vendor` a static dependency of the entry, so Chart.js would load eagerly again and PERF-3 would regress.
4. Don't add groups under `worker`. The worker is already its own bundle.

**Coverage:** `errors.ts` is covered by the existing `TrajectoryInputError` tests. `npm test` stays at 100/100/100/100.

**Acceptance:**
- `dist/assets/` contains `vendor-*.js` (Chart.js) and `physics-*.js`.
- `dist/index.html` has no `modulepreload` for the `vendor` chunk, and the entry chunk has no static import of it. Network shows Chart.js fetched only on the first Compute.
- The entry and `physics` chunks contain no drag-table data (grep for a distinctive G1 table constant). Only the worker chunk does. The PR states the entry-JS byte reduction.
- If two builds differ only in a change to `app/ballistics.js`, only the entry chunk hash changes. `vendor-*` and `physics-*` hashes stay the same.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-8 · Binary search in `interpolateDragTable` · FE · Size S~~ ✅ Done (PR #121)

`interpolateDragTable` (`app/physics/engine.ts:68`) scans the 40–45-row drag table linearly. It runs 4 times per RK4 step in both the 64-pass zero-angle bisection and the trajectory integration, which is tens of thousands of calls per bullet.

**Contract:** [`contracts/perf8-binary-search.md`](contracts/perf8-binary-search.md) v1.0.0 (2026-11-16)

**Work items:**
1. Replace the linear loop with a lower-bound binary search over `[1, n-1]`. It must pick the **same** bracket as the scan: the smallest `i` with `|v| <= table[i][0]`.
2. Keep the clamps, the `NaN → NaN` result (now an explicit `Number.isNaN` guard) and the exact arithmetic order `a[1] + t * (b[1] - a[1])`, so output stays bit-identical.
3. Write the precondition (table `v` strictly ascending) in the JSDoc.
4. Leave the signature, the `DragTable` type and every caller unchanged.

**Coverage:** 100% Jest. Add an equivalence property test against a verbatim copy of the old linear scan, compared with `Object.is` on breakpoints, ±ε around them, midpoints, signed zeros, ±Infinity, `NaN` and 10 000 seeded-PRNG samples on both tables. Also add 2- and 3-row edge tables and a strictly-ascending check on `G1_TABLE`/`G7_TABLE`. The SPA-1 golden fixture must pass **without** being regenerated.

**Acceptance:**
- No linear loop remains in `interpolateDragTable`.
- The golden fixture and the equivalence test pass.
- The PR description gives the median of 5 runs of a 10-bullet, 2 000 m, 1 m-step `simulate()`, before and after. "After" is not slower.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-9 · Memoize Chart.js dynamic import and registration · FE · Size XS~~ ✅ Done (PR #122)

`renderResults` (~line 682) and `renderSweepCharts` (~line 1062) each run `await import('chart.js')` plus `Chart.register(...)` on every render. On a cold cache, the chunk fetch starts only **after** the worker returns. A failed chunk load causes an unhandled rejection inside an un-awaited `requestAnimationFrame` callback, so the user gets no charts and no message.

**Contract:** [`contracts/perf9-chart-memoize.md`](contracts/perf9-chart-memoize.md) v1.0.0 (2026-11-16)

**Work items:**
1. Add a module-level `loadChart()` that imports and registers the 7 components once, caches the promise, and **resets the cache on rejection** so the next call retries. Add `_resetChartLoader()` for tests and export both.
2. Replace both inline import/register pairs with `await loadChart()`.
3. Add `warmChart()`, which calls `loadChart().catch(_noop)`. Call it in `runSimulation`, `runCustom` and `runSweep` **before** awaiting the worker, so the chunk download overlaps the computation.
4. When the loader fails, `renderResults` shows "Couldn't load the chart library. Check your connection and try again." through `_setSimulationError`, skips the charts, and still renders the data table and DOPE card. `renderSweepCharts` shows the same message and returns.
5. Add `_setSimulationError(null)` at the start of `runCustom` and `runSweep`, so a stale error clears.

**Coverage:** 100% Jest. Tests: `Chart.register` is called exactly once across repeated renders, the cache resets after a failure, both renderer failure paths, the warm-up runs before the worker resolves, warm-up failures are swallowed, and the error clears. Contract §4 has the full list.

**Acceptance:**
- `app/ballistics.js` contains exactly one `import('chart.js')` and one `Chart.register`.
- On a cold cache, the Chart.js chunk request starts before the worker result returns.
- Offline with Chart.js not yet cached: you see the error message plus the data table and no uncaught error. Going back online and clicking Compute again renders the charts.
- `dist/index.html` still has no modulepreload for Chart.js.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-10 · `content-visibility: auto` on lazy result sections · FE · Size XS~~ ✅ Done (PR #123)

Each run renders 5 `.chart-panel`s (3 per sweep) into the scrolling `.chart-container`, but only 1–2 are on screen. All of them get style, layout and paint, both on the first render and on every crosshair hover, because `onHover` calls `update('none')` on every chart.

**Work items:**
1. In `app/ballistics.css`, add to `.chart-panel`:
   ```css
   content-visibility: auto;
   contain-intrinsic-size: auto 332px; /* chart-h 240 + padding 40 + header ~34 + gap 16 + border 2 */
   ```
   Measure the real panel height in DevTools and use that number. Inside the existing `@media (max-width: 900px)` and `@media (max-width: 500px)` blocks that change `.chart-wrap` height, override `contain-intrinsic-size` with the measured heights (about `auto 292px` and `auto 272px`).
2. Don't apply it to `.stats-grid`, `.range-readout` (positioned or sticky), table rows (`content-visibility` doesn't reliably apply to table-internal boxes) or `.tool-card` (that panel is `display:none` until it's opened).
3. Don't change any JS. Chart.js still draws to every canvas; only browser rendering of off-screen panels is skipped.

**Coverage:** CSS only. The JS coverage denominator is unchanged.

**Acceptance:**
- DevTools Performance: on a 5-bullet run, and while the crosshair hovers, Rendering/Painting time is lower than before. Attach before and after traces or summaries to the PR.
- Scrolling down shows every chart fully drawn at the correct size. The scrollbar thumb doesn't jump visibly as panels come into view.
- PNG export of a chart that hasn't been scrolled into view gives a correct, non-blank image.
- Crosshair hover and pin stay in sync across all charts, including off-screen ones once they're scrolled into view.
- Find-in-page (Ctrl/Cmd+F) finds the "WIND DRIFT" title while it's off-screen.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-11 · Passive event listeners for scroll and touch · FE · Size XS~~ ✅ Done (PR #124)

An audit on 2026-11-16 found **no** `scroll` or `wheel` listeners. It found exactly two `touchmove` listeners, both on chart canvases in `renderResults` (`app/ballistics.js` ~758 and ~856). They are registered `{ passive: false }` and call `preventDefault()` so the page doesn't scroll while the user scrubs a chart. Non-passive touch listeners make the compositor wait for the main thread, and Lighthouse flags them.

**Work items:**
1. Add `.chart-wrap canvas { touch-action: none; }` to `app/ballistics.css`. The browser then stops page panning on chart canvases without any JS involved. Users see the same behaviour as today, where `preventDefault` already blocks the scroll.
2. Replace the two inline forwarders with one helper, `forwardTouchAsMouse(canvas)`. It registers `touchmove` with `{ passive: true }`, **doesn't** call `preventDefault()`, and dispatches the synthetic `mousemove` exactly as today. Export it for tests and use it at both sites.
3. Repeat the audit and paste the output into the PR: `grep -rnE "addEventListener\(\s*'(scroll|wheel|mousewheel|touchstart|touchmove|touchend|touchcancel|pointermove)'" app/`. Any new match must be `{ passive: true }`. The only exception is a listener that genuinely calls `preventDefault()`, which needs a comment explaining why.
4. Don't change Chart.js's own `events` options. Chart.js already registers its listeners as passive.

**Coverage:** 100% Jest. Tests: the helper registers `touchmove` with `{ passive: true }` (spy on `addEventListener`), a dispatched `touchmove` produces one `mousemove` with the touch's `clientX`/`clientY`, `preventDefault` is not called, and both chart creation paths use the helper.

**Acceptance:**
- The Lighthouse "Uses passive listeners to improve scrolling performance" audit passes.
- On a real touch device (iOS Safari and Android Chrome), scrubbing a chart moves the crosshair and readout and doesn't scroll the page, the same as before.
- Scrolling the page outside the charts is unaffected.
- `npm test` passes at 100/100/100/100.

> Follow-up, needs user input and is not in scope: `touch-action: pan-y` would let users scroll vertically over charts while still scrubbing horizontally. It's a UX change, so raise it as its own story if you want it.

---

### ~~PERF-12 · Service Worker NavigationPreload · FE · Size S~~ ✅ Done (PR #125)

`app/sw.js` serves navigations network-first, but the `fetch` can't start until the SW has booted. Idle SWs are stopped often, especially on mobile, so every repeat visit pays the boot time before `index.html` is even requested. Navigation Preload sends the request at the same time as SW boot.

**Contract:** [`contracts/perf12-sw-nav-preload.md`](contracts/perf12-sw-nav-preload.md) v1.0.0 (2026-11-16)

**Work items:**
1. Add and export `enableNavigationPreload(registration)`. It feature-detects `registration.navigationPreload`, calls `enable()`, never throws, and returns a boolean.
2. Have `handleActivate()` call `await enableNavigationPreload(self.registration)` after the old-cache cleanup and before `clients.claim()`.
3. Give `networkFirstCacheFallback(request, preloadResponse?)` the response `(await preloadResponse) ?? await fetch(request)`. Keep the existing `response.ok` cache-put and the cache/503 fallback. A rejected preload (offline) goes to the fallback.
4. Have `handleFetch`'s navigate branch pass `event.preloadResponse`. Non-navigate requests stay unchanged.
5. Keep the `vite.config.js` substitution anchors (`let CACHE_VERSION = 'v1';`, `'__VITE_PRECACHE_MANIFEST__'`) byte-identical.

**Coverage:** 100% Jest (`tests/sw.test.js`, Node environment). Tests: all four `enableNavigationPreload` outcomes, the activate ordering, and that the preload is used without calling `fetch`. Also: an `undefined` preload falls back to `fetch`, a non-ok preload isn't cached, a rejected preload uses the cache or returns 503, the navigate branch passes `preloadResponse`, and non-navigate requests ignore it.

**Acceptance:**
- `(await navigator.serviceWorker.ready).navigationPreload.getState()` reports `enabled: true` after activation.
- After stopping the SW in DevTools and reloading, the document request carries `Service-Worker-Navigation-Preload: true` and starts before the SW finishes booting.
- An offline reload still serves the cached app (PERF-2 behaviour).
- The console has no "preload request was cancelled" warning.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-13 · CI Vite build-cache via `actions/cache` · DevSecOps · Size XS~~ ✅ Done (PR #126)

`ci.yml` caches `~/.npm` but no build or test intermediates. Vite documents `node_modules/.vite` as the dev-server dependency pre-bundling cache, so it's **not yet established** that `vite build` reads it. This story measures first and only merges a cache that pays off.

**Work items:**
1. **Measure.** Run `rm -rf node_modules/.vite && npm run build` and then `npm run build` again, 3 times each, locally or in a scratch CI run. Record whether `vite build` creates or reads `node_modules/.vite` and the median build-step times.
2. **If** the warm build is ≥10% faster, add a cache step to both `frontend-build` and `pages-build`, placed **after** `Install` (because `npm ci` deletes `node_modules`) and before `Build`:
   ```yaml
   - name: Cache Vite build cache
     if: needs.changes.outputs.frontend == 'true'   # omit in pages-build
     uses: actions/cache@caa296126883cff596d87d8935842f9db880ef25 # v5
     with:
       path: node_modules/.vite
       key: ${{ runner.os }}-vite-${{ hashFiles('package-lock.json', 'vite.config.js') }}
       restore-keys: ${{ runner.os }}-vite-
   ```
3. **Otherwise**, don't add a cache that does nothing. Cache Jest's babel transform cache in `frontend-build` instead. Change the test step to `npm test -- --ci --cacheDirectory=.jest-cache`, add an `actions/cache` step (same pinned SHA) for `.jest-cache` keyed on `hashFiles('package-lock.json', 'babel.config.js', 'tsconfig.json')`, and add `.jest-cache/` to `.gitignore`. Measure the `Test` step the same way.
4. Reuse the existing SHA-pinned `actions/cache`. Don't add any new action.
5. Don't cache `node_modules` itself, because it bypasses the `npm ci` integrity check.

**Coverage:** No app code changes, so coverage is unchanged.

**Acceptance:**
- The PR description has the step-1 measurement and states which branch (2 or 3) was taken, with before and after medians for the affected step.
- A second CI run on the PR logs a cache hit for the new key.
- No merged cache step saves less than 10% on the step it targets.
- CI passes. The deployed site is byte-identical apart from the SW `CACHE_VERSION` timestamp.
- `npm test` passes at 100/100/100/100.

---

## Sprint 10 — Physics Completeness & Accessibility

**Sprint Goal:** Spin drift and Coriolis are computed by the engine and appear in charts, data table, and DOPE card; the custom drag CSV changes the trajectory; the bullet selector is fully usable with a keyboard or screen reader; density altitude appears in stat cards.

Stack order for physics stories: FEAT-1 → FEAT-2 → FEAT-3 (all three touch `app/physics/engine.ts`, `app/physics/types.ts`, and `tests/fixtures/spa1-golden.json`; merge in sequence). UX-6 may merge independently before FEAT-3. ACC-1, ACC-2, UX-5, and DM-1 are fully independent and can run in parallel.

---

### ~~FEAT-1 · Gyroscopic spin drift in physics engine and data table · FE · Size S~~ ✅ Done (PR #139)

The barrel twist rate input has existed since Sprint 7 and round-trips through URL state, but the engine marks `twistRateInchesPerTurn` as IGNORED. The chart and readout rendering code already checks for `p.spinDriftCm` and will activate automatically; this story implements the Litz simplified formula in the TypeScript engine, adds `spinDriftCm` to `TrajectoryPoint`, and adds the missing "Spin Drift (cm)" header to the data table.

**Work items:**

1. In `app/physics/types.ts`, add `spinDriftCm: number` as the last field on `TrajectoryPoint`. It is a primitive (never optional): `0` when twist rate is absent; positive = rightward for a right-hand-twist barrel.
2. In `app/physics/engine.ts`, compute the Litz simplified formula inside `integrateTrajectoryFps`. Compute once before the loop:
   - `SG = (150 × d_in³) / (twist² × massGr × 21.25)` where `d_in = bullet.bulletDiameterMm / 25.4`, `massGr = bullet.bulletWeightGrams × 15.4324`, and `21.25 = 1 + 4.5²` (fixed L/d = 4.5 approximation).
   - Per point: `spinDriftCm = round1(1.25 × (SG + 1.2) × tof^1.83 × rangeMeters × π / 10800 × 100)`.
   - `spinDriftCm = 0` when `twistRateInchesPerTurn` is null/absent.
3. Remove the `IGNORED` comment from `twistRateInchesPerTurn` on `TrajectoryParams` in `types.ts`. Thread the value from `simulate()` into `integrateTrajectoryFps`; add it as an optional trailing parameter to avoid breaking existing test call sites.
4. In `app/index.html` `#dataTable`, add `<th id="spinDriftColHeader" style="display:none">Spin Drift (cm)</th>` immediately before the existing `id="coriolisColHeader"` column header.
5. In `app/ballistics.js` `renderTable()`, mirror the existing `showCoriolis` pattern: `const showSpinDrift = results.some(r => r.points.some(p => p.spinDriftCm !== 0))`. Show/hide `#spinDriftColHeader` and emit the cell formatted as `+3.2 cm` (sign-prefixed, 1 decimal) in each row.
6. Update `tests/fixtures/spa1-golden.json`: add `"spinDriftCm": 0` to every point (the golden run sends no twist rate; all zeros are correct).

**Coverage:** 100% Jest. Tests: (a) twist rate 1:10, `.308 Win 168gr`, 500 m — `spinDriftCm` is in the range 3–6 cm; (b) no twist rate — all `spinDriftCm = 0`; (c) `renderTable` shows the column when non-zero and hides it when all-zero; (d) golden fixture still passes.

**Acceptance:**
- `.308 Win 168gr`, 1:10 twist, 1 000 m: `spinDriftCm` ≈ 15–25 cm at 1 000 m.
- No twist rate: all `spinDriftCm = 0`, "Spin Drift (cm)" column hidden in data table.
- Spin drift dashed series appears on the wind drift chart (existing `hasSpinDrift` guard activates).
- Range readout shows "Spin Drift: X.X cm" cell when non-zero.
- `npm test` passes at 100/100/100/100.

**Out of scope:** Left-hand twist (negative values), bullet-length input for exact L/d, DOPE card spin drift column (UX-4).

---

### ~~FEAT-2 · Coriolis deflection in physics engine · FE · Size S~~ ✅ Done (PR #147)

The latitude and azimuth inputs were added in Sprint 7 and encoded in URL state. The engine marks both RESERVED. The chart, range readout, data table column, and DOPE card rendering code **all already conditionally handle `coriolisDeflectionCm`**; they never activate because the engine never produces the field.

**Work items:**

1. In `app/physics/types.ts`, add `coriolisDeflectionCm: number` as the last field on `TrajectoryPoint` (after `spinDriftCm`). Primitive, never optional: `0` when `latitudeDeg` is absent.
2. In `app/physics/engine.ts` `integrateTrajectoryFps`, after spin drift:
   - `coriolisDeflectionCm = 0` when `latitudeDeg` is null/undefined.
   - Otherwise: `const OMEGA = 7.2921e-5; const deflM = OMEGA * Math.sin(latitudeDeg * Math.PI / 180) * muzzleVelocityMps * tof * tof; coriolisDeflectionCm = round1(deflM * 100);`
   - Positive = right of bore (Northern Hemisphere). `azimuthDeg` is accepted but does not appear in this first-order formula.
3. Remove the `RESERVED, IGNORED` comments from `latitudeDeg` and `azimuthDeg` on `TrajectoryParams`. Thread `latitudeDeg` into `integrateTrajectoryFps` as a trailing optional parameter.
4. Update `tests/fixtures/spa1-golden.json`: add `"coriolisDeflectionCm": 0` to every point (golden run has no latitude).

**Coverage:** 100% Jest. Tests: (a) `.338 Lapua 250gr`, latitude 45°, 2 000 m — `coriolisDeflectionCm` ≈ 20–25 cm; (b) latitude −33° — all values negative; (c) latitude 0 or absent — all zeros; (d) golden fixture passes.

**Acceptance:**
- `.338 Lapua 250gr`, latitude 45°, 2 000 m: `coriolisDeflectionCm` ≈ 20–25 cm.
- Latitude −33°: all `coriolisDeflectionCm` values are negative.
- No latitude: all zeros; Coriolis chart series, data table column, and DOPE card column remain hidden.
- Setting latitude makes the DOPE card "Cor. (cm)" column appear (existing code activates without further changes).
- `npm test` passes at 100/100/100/100.

**Out of scope:** Higher-accuracy per-step velocity integral, azimuth-dependent magnitude, DOPE card spin drift column (UX-4).

---

### ~~FEAT-3 · Wire custom drag CSV to physics engine · FE · Size M~~ ✅ Done (PR #144)

The Custom Round panel has had a drag table CSV uploader since before Sprint 1. The engine marks `customDragTable` as RESERVED and ignores it — every trajectory still uses G1 or G7 regardless of what the user uploads.

**Engine work is delivered by FEAT-3 (PR #144). §6 UI copy (MODEL pill + drag-table help text) was intentionally deferred from #144 and completed in a follow-up PR (PR #145). `contracts/wa12-custom-drag.md` §2–§4 (Rust/Java) remain on hold.**

**Work items:**

1. In `app/physics/engine.ts` `simulate()`, when `params.customDragTable` is non-null and `.length >= 3`:
   - Convert each `{ mach, cd }` entry to `[fps, cd]` using `fps = mach * SOUND_FPS` (existing constant: 1125). Sort ascending by fps.
   - Pass the converted table to `findZeroAngleFps` and `integrateTrajectoryFps` instead of the G1/G7 reference table.
2. Add custom drag table validation inside `validate()`: `customDragTable.length >= 3` (throw `TrajectoryInputError` on `'customDragTable'`); every `mach` ∈ [0, 5] and every `cd > 0`.
3. In `app/physics/types.ts`, remove the `RESERVED, IGNORED` comment from `customDragTable` on `TrajectoryParams`.
4. Update help text in three places (matches UX-6; merge UX-6 first or together):
   - `app/index.html` `#dragTableHelp` → `"Mach,CD columns. Overrides G1/G7 drag when loaded."`
   - `app/ballistics.js` `_updateDragTableStatus()` → same string.
   - `app/ballistics.js` `_clearCustomDragTable()` → same string.

**Coverage:** 100% Jest. Tests: (a) sample table produces different `dropCm` than G1 for the same params; (b) table with 2 entries throws `TrajectoryInputError` on `'customDragTable'`; (c) table with `mach = 6` throws; (d) `customDragTable: null` or `[]` — G1 behavior byte-identical to current.

**Acceptance:**
- Uploading a sample custom table and clicking "Compute Custom" produces a trajectory different from G1 at supersonic ranges.
- An uploaded table with fewer than 3 rows shows the existing inline validation error; no trajectory is computed.
- Clearing the custom drag table reverts to G1 behavior.
- Help text reads "Mach,CD columns. Overrides G1/G7 drag when loaded." — no "server update" text anywhere.
- `npm test` passes at 100/100/100/100.

**Out of scope:** Custom drag for catalog bullets (Custom Round panel only), G7-indexed CSV format.

---

### ~~UX-6 · Remove stale "server update" drag table help text · FE · Size XS~~ ✅ Done (PR #130)

The drag table help text reads "Stored for future use — drag model override requires server update" in three places. The server was removed in Sprint 5 (SPA-3). CLN-1 fixed `app/drag-csv.js` but missed `app/ballistics.js` (two functions) and `app/index.html`. With FEAT-3 shipping this sprint the custom drag table is live; the copy must be accurate before it merges.

**Work items:**

1. `app/index.html` `#dragTableHelp` initial text → `"Mach,CD columns. Overrides G1/G7 drag when loaded."`.
2. `app/ballistics.js` `_updateDragTableStatus()` `helpEl.textContent` assignment → same string.
3. `app/ballistics.js` `_clearCustomDragTable()` `helpEl.textContent` assignment → same string.
4. Update any assertion in `tests/ballistics.test.js` that checks the old help text string.

**Coverage:** No new logic. Update text assertions in existing tests only.

**Acceptance:**
- `git grep -rn "server update\|stored for future use" app/` returns zero results.
- Help text in the Custom Round section reads "Mach,CD columns. Overrides G1/G7 drag when loaded."
- `npm test` passes at 100/100/100/100.

---

### ~~ACC-1 · Keyboard-navigable bullet selector · FE · Size S~~ ✅ Done (PR #140)

Bullet selection cards are `<div>` elements with click listeners only. They are unreachable by Tab and cannot be activated with Enter or Space. A keyboard-only user or screen reader user cannot select a round without a mouse.

**Work items:**

1. In `app/ballistics.js` `renderBulletList()`, add `role="checkbox"`, `tabindex="0"`, and `aria-checked="false"` (or `"true"` for pre-selected cards) to each card `<div>`.
2. In `updateBulletCards()`, toggle `aria-checked` between `"true"` and `"false"` in sync with the `.active` class.
3. In `renderBulletList()`, alongside each card's `click` listener, add a `keydown` listener: when `key === 'Enter' || key === ' '`, call `toggleBullet(b.id)` and `e.preventDefault()`.
4. In `app/custom-bullets.js` `renderCustomBulletGroup()`, apply the same `role="checkbox"`, `tabindex="0"`, `aria-checked`, and `keydown` pattern to custom bullet cards.
5. In `app/ballistics.css`, add an explicit `:focus-visible` rule to `.bullet-card`: `outline: 2px solid #00d4ff; outline-offset: 2px;`.

**Coverage:** 100% Jest. Tests: (a) `keydown` Enter calls `toggleBullet`; (b) `keydown` Space calls `toggleBullet` and calls `e.preventDefault()`; (c) `aria-checked` is `"true"` after selecting and `"false"` after deselecting; (d) rendered cards have `tabindex="0"`.

**Acceptance:**
- Tabbing through the sidebar reaches every built-in and custom bullet card in sequence.
- Pressing Enter or Space on a focused card toggles its selection.
- Focus ring (`:focus-visible` outline) is visible in Chrome, Firefox, and Safari.
- `npm test` passes at 100/100/100/100.

**Out of scope:** Arrow-key roving tabindex within the bullet list, grouping bullets under a `role="group"` container.

---

### ~~UX-4 · Spin drift column in trajectory table · FE · Size S~~ ✅ Done (PR #148)

Add `spinDriftCm` from FEAT-1 to the trajectory data table and per-range readout in `ballistics.js`.

**Delivered:**
- `app/index.html`: added `<th id="spinDriftColHeader">` before the Coriolis header
- `app/ballistics.js` `renderTable`: shows/hides "Spin Drift (cm)" column when any point has `spinDriftCm > 0`
- `app/ballistics.js` `updateReadout`: existing code verified correct — shows "Spin Drift: X.X cm" cell when `spinDriftCm > 0`
- 3 new Jest tests for `renderTable` spin drift; `updateReadout` spin drift tests already present

**Dependencies: FEAT-1**

---

### ~~UX-5 · Density altitude in result stat cards · FE · Size XS~~ ✅ Done (PR #141)

The stat card template in `renderStatCards` already conditionally renders `r.densityAltitudeMeters` as "X m density alt", but `TrajectoryResult` has no such field and the branch is dead code today. Density altitude converts altitude plus temperature into a single number describing how the air behaves relative to sea level.

**Work items:**

1. In `app/physics/types.ts`, add `densityAltitudeMeters: number` to `TrajectoryResult`.
2. In `app/physics/engine.ts` `simulate()`, compute density altitude before the return statement:
   ```ts
   const isa = 15 - 0.0065 * params.altitudeMeters;   // ISA temperature at altitude (°C/m lapse)
   const densityAltitudeMeters = Math.round(params.altitudeMeters + 36.2 * (params.temperatureC - isa));
   // 36.2 = 118.8 ft/°C × 0.3048 m/ft
   ```
3. No change to `renderStatCards` needed — the existing `r.densityAltitudeMeters !== undefined` conditional fires automatically.

**Coverage:** 100% Jest. Tests: (a) sea level 15°C → `densityAltitudeMeters ≈ 0`; (b) 1 500 m, 35°C → `densityAltitudeMeters > 1 500`; (c) stat card HTML contains the "density alt" string after simulation.

**Acceptance:**
- Stat cards show "X m density alt" after simulation for all runs.
- Sea level, ISA conditions: density altitude ≈ 0 m.
- 1 500 m, 35°C: `densityAltitudeMeters` noticeably greater than 1 500.
- `npm test` passes at 100/100/100/100.

---

### ~~ACC-2 · Screen reader announcements for simulation lifecycle · FE · Size XS~~ ✅ Done (PR #136)

A screen reader user clicking "Compute Trajectories" receives no feedback that the simulation is running or complete. `#simulationError` handles errors (`aria-live="assertive"`) and `#toast` handles toasts, but neither fires for in-progress or success states.

**Work items:**

1. In `app/index.html`, add a visually-hidden live region:
   ```html
   <div id="simStatus" class="sr-only" aria-live="polite" aria-atomic="true"></div>
   ```
2. In `app/ballistics.css`, add `.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }` if not already present.
3. In `runSimulation()`: set `#simStatus` to `"Computing trajectories…"` at entry; on success set it to `"Simulation complete. ${results.length} bullet(s) computed to ${req.maxRangeMeters} m."`; on error clear it. Apply the same pattern to `runCustom()` and `runSweep()`.

**Coverage:** 100% Jest. Tests: (a) `#simStatus` reads "Computing trajectories…" at start; (b) reads success string after render; (c) is cleared on error.

**Acceptance:**
- VoiceOver/NVDA announces "Computing trajectories…" when Compute is clicked.
- Announces a completion message when charts and table render.
- `npm test` passes at 100/100/100/100.

---

### ~~DM-1 · Re-import previously exported trajectory JSON · FE · Size S~~ ✅ Done (PR #138)

Users can export trajectory results as JSON but have no way to reload a saved session. The exported JSON file contains everything needed to redisplay the results.

**Work items:**

1. In `app/index.html`, add a hidden file input and visible import button near the export dropdown:
   ```html
   <input type="file" id="importJsonFile" accept=".json,application/json"
          style="display:none" aria-label="Import trajectory JSON">
   <button class="export-toggle" id="importJsonBtn">↑ IMPORT JSON</button>
   ```
2. In `app/ballistics.js`, wire `#importJsonBtn` to click `#importJsonFile`. On `change`: read with `FileReader.readAsText`, `JSON.parse` in a try/catch, validate structure (non-empty array, each element has `bullet.id`, `bullet.name`, `points`, `request`), call `_setSimulationError` on any failure.
3. On success: set `lastResults = parsed`, `lastReq = parsed[0].request`, call `renderResults(parsed, lastReq)`, reveal `#exportCsvBtn`. Do not re-simulate.
4. Import button always visible (not gated on existing results).

**Coverage:** 100% Jest. Tests: (a) valid JSON restores `lastResults` and calls `renderResults`; (b) non-array JSON shows error; (c) element missing `points` shows error; (d) `JSON.parse` failure shows error; (e) export buttons produce valid output on imported results.

**Acceptance:**
- Export a 2-bullet run to JSON then import it — identical charts and data table result.
- Importing a CSV (wrong format) shows error and leaves existing results intact.
- After import all three export formats produce valid output.
- `npm test` passes at 100/100/100/100.

**Out of scope:** Merging imports with existing results, importing CSV or from a URL, re-running simulation from imported data.

---

### ~~PERF-14 · Warm physics worker on idle · FE · Size XS~~ ✅ Done (PR #135)

The physics Web Worker is created lazily on the first `simulateAsync()` call. Worker startup on a mid-range mobile is 20–60 ms. Triggering `_getWorker()` during the idle period after `init()` completes removes that startup cost from the critical path of the first click.

**Work items:**

1. In `app/physics/engine-async.ts`, add and export `export function warmWorker(): void { try { _getWorker(); } catch (_) {} }`.
2. In `app/ballistics.js` `init()`, after the initial render:
   ```js
   const ric = window.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 100));
   ric(() => warmWorker());
   ```
3. `warmWorker` must not throw when Worker creation fails.

**Coverage:** 100% Jest. Tests: (a) `warmWorker` invokes the worker factory exactly once; (b) second call does not create a second worker (singleton); (c) does not throw when creation fails.

**Acceptance:**
- After page load (before any Compute click), the Worker instance exists.
- Worker startup cost does not appear on the critical path of the first Compute click.
- `npm test` passes at 100/100/100/100.

---

### ~~DX-3 · VS Code workspace settings · DX · Size XS~~ ✅ Done (PR #131)

The repo has no `.vscode/` directory. Developers opening the project in VS Code get no TypeScript path resolution, no recommended extensions, no task shortcuts, and the editor may index `dist/`, `node_modules/`, and `.claude/worktrees/` unnecessarily. This is a one-time setup cost that affects every contributor from their first checkout.

**Work items:**

1. Create `.vscode/settings.json`:
   - `"typescript.tsdk": "node_modules/typescript/lib"` — use the project's own TypeScript, not VS Code's bundled version.
   - `"editor.formatOnSave": false` — the project has no formatter configured; don't auto-corrupt files.
   - `"search.exclude"` and `"files.exclude"`: add `dist/`, `coverage/`, `.jest-cache/`, `.claude/worktrees/`, `node_modules/`.
   - `"jest.jestCommandLine": "npm test --"` — if the Jest extension is installed, point it at the npm script.
   - `"typescript.preferences.importModuleSpecifier": "relative"`.
2. Create `.vscode/extensions.json` with `"recommendations"`:
   - `"dbaeumer.vscode-eslint"` (if an ESLint config is ever added)
   - `"esbenp.prettier-vscode"` (if Prettier is ever added)
   - `"orta.vscode-jest"` — Jest test runner sidebar.
   - `"antfu.vite"` — Vite project support.
   - `"ms-vscode.vscode-typescript-next"` — latest TS language service.
3. Add `.vscode/` to `.gitignore`? No — commit it. These are project-level settings, not personal overrides. Personal overrides go in `.vscode/*.code-workspace` (gitignored).
4. Verify: open the repo in VS Code, check that TypeScript "Go to Definition" works for imports in `app/physics/engine.ts`, that the Jest sidebar shows tests, and that `dist/` and `.claude/` are absent from the Explorer tree.

**Coverage:** No app code changes; no test changes needed.

**Acceptance:**
- `git show HEAD:.vscode/settings.json` and `.vscode/extensions.json` are present and valid JSON.
- Opening `app/physics/engine.ts` in VS Code shows no "Cannot find module" errors.
- `dist/`, `coverage/`, `.jest-cache/`, and `.claude/worktrees/` do not appear in the VS Code Explorer or search results.
- `npm test` passes at 100/100/100/100 (no test changes).

---

### ~~UX-8 · Chart.js tooltip with many bullets · FE · Size S~~ ✅ Done (PR #134)

When 6 or more bullets are selected and the user hovers over the trajectory charts, the tooltip renders one item per dataset per chart — easily 10–15 lines for a full bullet selection — overflowing the viewport and obscuring the chart data the user is trying to read. The issue is that `interaction: { mode: 'index' }` shows all series at the hovered x-position simultaneously.

**Work items:**

1. In `app/ballistics.js`, in the trajectory chart options (the `buildChartConfig` helper, or wherever `interaction` is set for the main drop/velocity charts), change the tooltip filter strategy:
   - Keep `mode: 'index'` so all series fire (the crosshair plugin needs this), but add a `tooltip.filter` callback that limits displayed items to the **nearest 4 datasets** to the cursor's y-position (sorted by `Math.abs(item.parsed.y - pointerY)`). Pass `pointerY` through the `external` context or capture it in `onHover`.
   - Alternatively, if `filter` alone is sufficient: limit to `item.datasetIndex < maxVisible` where `maxVisible = Math.min(datasets.length, 5)`.
   - Add a `tooltip.footer` callback that, when datasets exceed the limit, appends `"+ N more"` so the user knows they're not seeing all series.
2. Apply the same change to the wind drift chart and the sweep chart.
3. Add a `tooltip.callbacks.label` that trims the bullet name to 20 characters with `…` to prevent long custom-bullet names from causing overflow.
4. If a `maxWidth` CSS constraint on `.chartjs-tooltip` exists (or if Chart.js allows `options.plugins.tooltip.boxWidth`), set a max-width of `280px`.

**Coverage:** 100% Jest. Tests: (a) `tooltip.filter` with 8 datasets returns at most 5 items; (b) `footer` callback appends `"+ 3 more"` when 8 datasets are present and filter cap is 5; (c) label callback truncates a 30-character bullet name to `"…"` at 20 chars.

**Acceptance:**
- With 8 bullets selected, hover shows at most 5 tooltip rows plus a `"+ 3 more"` footer.
- With 3 bullets selected, all 3 rows are shown and no footer appears.
- Tooltip never overflows the chart canvas boundary.
- Crosshair line and range readout still update for all visible series on hover.
- `npm test` passes at 100/100/100/100.

---

### ~~UX-9 · Light / dark mode toggle · FE · Size S~~ ✅ Done (PR #137)

The app ships with a fixed dark theme (deep navy/cyan). Users in bright environments or with accessibility needs that prefer high-contrast light backgrounds have no way to switch. The CSS already uses custom properties (`--bg`, `--text`, `--accent`, etc.) on `:root`, making a light theme a matter of overriding those variables. The toggle state persists in `localStorage` and respects `prefers-color-scheme` on first load.

**Work items:**

1. In `app/ballistics.css`, add a `[data-theme="light"]` selector on `:root` that overrides the core colour tokens:
   - `--bg: #f4f6f8; --bg-panel: #ffffff; --bg-raised: #e8ecf0;`
   - `--text: #1a2530; --text-dim: #4a5568; --border: #cbd5e0;`
   - `--accent: #0077b6; --accent-dim: #90caf9;`
   - Adjust chart canvas background (`--chart-bg: #ffffff`) and any hardcoded `#141d26` or `#1e3040` values in inline styles to use CSS variables instead.
2. In `app/index.html`, add a theme toggle button in the top-right of the `<header>`:
   ```html
   <button id="themeToggle" class="theme-btn" aria-label="Toggle light/dark mode" title="Toggle theme">☀</button>
   ```
3. In `app/ballistics.js` `init()`:
   - On load: read `localStorage.getItem('theme')` or fall back to `window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'`. Apply `document.documentElement.dataset.theme = theme`.
   - `#themeToggle` click: toggle between `'light'` and `'dark'`, update `document.documentElement.dataset.theme`, persist to `localStorage`, and update the button icon (`☀` / `☾`).
4. Chart.js chart instances must re-render with updated colours after a theme switch. In the click handler, after applying the theme, call `Chart.instances` and `chart.update('none')` on each active chart (or re-render results if `lastResults` is set).
5. In `app/ballistics.css`, add `.theme-btn` with appropriate sizing and placement.

**Coverage:** 100% Jest. Tests: (a) `init()` reads `localStorage.getItem('theme')` and sets `document.documentElement.dataset.theme`; (b) clicking `#themeToggle` toggles `dataset.theme` between `'light'` and `'dark'`; (c) the new value is written to `localStorage`; (d) on first load with no `localStorage` value, `prefers-color-scheme: light` media query result is used.

**Acceptance:**
- Clicking the toggle visibly switches the UI between dark (default) and light themes.
- Charts re-render with appropriate background and text colours in both themes.
- Theme preference persists across page reloads.
- On first load with no stored preference, `prefers-color-scheme: light` users see the light theme.
- `npm test` passes at 100/100/100/100.

---

### ~~UX-10 · Sticky compute button in sidebar · FE · Size XS~~ ✅ Done (PR #133)

The "COMPUTE TRAJECTORIES" button (`#runBtn`) sits below the entire parameter form in the sidebar — after the bullet list, custom bullet panel, and 10+ parameter inputs. On a typical laptop screen the button is off-screen below the fold when several bullets are selected or the custom bullet form is expanded, requiring users to scroll to the bottom of the sidebar to trigger a simulation.

**Work items:**

1. In `app/ballistics.css`, modify `.sidebar` to use `display: flex; flex-direction: column` (it may already be a flex column; verify). Give the scrollable content area above the button `flex: 1; overflow-y: auto; min-height: 0` via a new wrapper `<div class="sidebar-scroll">`.
2. In `app/index.html`, wrap the content above `#runBtn` in `<div class="sidebar-scroll">` (from the opening `<aside>` content through the end of the parameter form at line ~224). Leave `#runBtn`, `#sweepControls`, `#simulationError`, the export dropdown, and `#copyLinkBtn` outside that wrapper — they stay pinned to the bottom.
3. In `app/ballistics.css`, give the sticky bottom area (`#runBtn` and siblings outside `.sidebar-scroll`) `flex-shrink: 0; padding: 8px var(--space-sm) var(--space-sm)` with a `border-top: 1px solid var(--border)` separator.
4. On mobile (≤ 900 px the sidebar is a bottom drawer), verify the sticky bottom bar still looks correct inside the drawer. The drawer already has its own height constraints; test that the scrollable content doesn't push the button off the bottom edge of the drawer.

**Coverage:** No JS logic change; no test changes needed. If any existing test checks sidebar DOM structure, update the assertions to account for the new `.sidebar-scroll` wrapper.

**Acceptance:**
- `#runBtn` is always visible in the sidebar without scrolling, regardless of how many bullets are in the list or whether the custom bullet panel is expanded.
- The bullet list and parameter form scroll independently within their container.
- On mobile (drawer open), the compute button is visible at the bottom of the drawer when the drawer is fully open.
- Existing layout and spacing is preserved — no content is clipped or overlaps the button.
- `npm test` passes at 100/100/100/100.


---

### Icebox (future sprints)

- **~~ACC-3 · Arrow-key roving tabindex in bullet list~~** — Follow-on to ACC-1; Up/Down arrows navigate within the bullet list. 2 pts. ✅ Done (delivered via ENH-6, PR #172)
- **~~FEAT-4 · G7 BC on custom bullets~~** — Delivered in UX-1 (PR #113) and ENH-5. The optional `cbBcG7` field exists in the custom bullet form; `bulletForDragModel` swaps in the G7 BC when the drag model is G7. ✅ Done
- **~~UX-7 · Print-friendly DOPE card~~** — `@media print` stylesheet + "Print DOPE" button formatted for A5 paper. 3 pts. ✅ Done (delivered via ENH-4, PR #174)
- **~~DX-2 · Named session saves~~** — Extend URL state module to let users name and persist sessions in `localStorage`. 5 pts. ✅ Done / Superseded by ENH-5 (`app/profiles.js`, PR #176)
- **~~SEC-3 · Content Security Policy header audit~~** — GitHub Pages does not support custom headers; evaluate `<meta http-equiv="Content-Security-Policy">` or Cloudflare Pages migration. 3 pts. ✅ Done / Superseded by ENH-9 (`<meta http-equiv="Content-Security-Policy">` in `app/index.html`, PR #177)


---

## Sprint 11 — Release Prep (3.0.0)

**Sprint Goal:** By end of sprint the repo is tagged v3.0.0 with a published GitHub Release, a user-readable root `CHANGELOG.md` documenting all changes since the original Java/REST API baseline, the `contracts/` directory contains only current-era documents, and all project documentation accurately reflects the pure-browser SPA.

Merge order: REL-1 first (reduces noise in subsequent diffs). REL-2, REL-3, REL-4, and REL-5 are independent of each other and can run in parallel once REL-1 has landed on main. REL-4 must have REL-2 merged before the GitHub Release is created with release notes.

---

### ~~REL-1 · Delete stale backend/WASM contracts · DX · Size S [Must Have]~~ ✅ Done (delivered via ENH-9, PR #177)

The `contracts/` directory carries 28 artefacts from the deleted Java/Spring Boot backend and Rust/WASM engine. They describe interfaces that have not existed since Sprint 5 (SPA-3, PR #92), confuse new contributors about what the project does today, and add surface area to `git grep` and editor indexing. The opening paragraph of `contracts/CHANGELOG.md` still names "springdoc" and the REST API as the subject of that file, which is misleading.

**Work items:**

1. Delete each of the following files from `contracts/` (run from the repo root):
   ```
   git rm contracts/adr-004-wasm-engine.md
   git rm contracts/adr-006-ballistics-engine-crate.md
   git rm contracts/adr-007-rust-backend-framework.md
   git rm contracts/api-hardening.md
   git rm contracts/be-ballistics-engine-extraction.md
   git rm contracts/be-cacheable-key-fix.md
   git rm contracts/be-jsonrpc-contract.md
   git rm contracts/be-jsonrpc.md
   git rm contracts/be-modern-idioms.md
   git rm contracts/be-rk4-stepper-dedup.md
   git rm contracts/be-spring-boot-upgrade.md
   git rm contracts/ci-pipeline.md
   git rm contracts/compare-request-fields.md
   git rm contracts/density-altitude.md
   git rm contracts/engine-parity.md
   git rm contracts/physics-tables-bean.md
   git rm contracts/rate-limit-config.md
   git rm contracts/spin-drift.md
   git rm contracts/trajectory-service.md
   git rm contracts/wa9-simd.md
   git rm contracts/wa10-shared-crate.md
   git rm contracts/wa11-rust-backend.md
   git rm contracts/wa12-custom-drag.md
   git rm contracts/wa13-coriolis.md
   git rm contracts/wasm-build-pipeline.md
   git rm contracts/wasm-engine.md
   git rm contracts/wasm-integration.md
   git rm contracts/wasm-sprint3-overview.md
   ```
   Notes: `density-altitude.md` and `spin-drift.md` are the original Java BE versions; the TS implementations are in `feat1-spin-drift-ts.md` and engine.ts. `wa12-custom-drag.md` and `wa13-coriolis.md` referenced Java/WASM sections that were put on hold in FEAT-3 / FEAT-2 and were never implemented; the TS contracts (`feat3-custom-drag-ts.md`, `feat2-coriolis-ts.md`) supersede them.
2. Replace the opening two paragraphs of `contracts/CHANGELOG.md` (the lines referencing "springdoc" and "REST API spec") with:
   ```
   # Contracts changelog — pure-browser SPA

   This file tracks internal interface contract changes. All physics runs in
   the browser; there is no server-side API.
   ```
3. Verify no CI workflow or script references the deleted paths: `git grep -r 'adr-004\|be-jsonrpc\|wasm-integration\|rate-limit-config\|trajectory-service\|spin-drift\.md\|density-altitude\.md' -- .github/` should return nothing.

**Acceptance:**

- `ls contracts/ | wc -l` returns 24. The surviving files are exactly: `CHANGELOG.md`, `adr-sprint9-performance.md`, `catalog-expansion.md`, `custom-round-library.md`, `fe-esm-migration.md`, `fe-prefs-map-loop.md`, `fe-runSimulation-error-handling.md`, `fe-sprint-notes.md`, `feat1-spin-drift-ts.md`, `feat2-coriolis-ts.md`, `feat3-custom-drag-ts.md`, `perf1-web-worker.md`, `perf6-font-audit.md`, `perf8-binary-search.md`, `perf9-chart-memoize.md`, `perf12-sw-nav-preload.md`, `spa1-ts-engine.md`, `spa2-remove-api-calls.md`, `spa3-delete-backend.md`, `spa4-flatten-layout.md`, `spa5-github-pages.md`, `table-sort.md`, `url-state.md`, `ux1-custom-bullet-catalog.md`.
- `contracts/CHANGELOG.md` contains no reference to "springdoc" or "REST API spec".
- CI passes with no broken references.
- `npm test` passes at 100/100/100/100 (no code changes).

---

### ~~REL-2 · Write root CHANGELOG.md in Keep a Changelog format · DX · Size M [Must Have]~~ ✅ Done (delivered via ENH-9, PR #177)

No user-readable `CHANGELOG.md` exists at the repo root. GitHub's auto-generated release notes are just PR titles and are not meaningful to a user or deployer. The app has gone through three distinct eras (Java/REST API baseline → SPA migration → physics completeness) and anyone who deployed or integrated the old API needs an explicit migration guide. This file will also serve as the body of the GitHub Release created in REL-4.

**Work items:**

1. Create `CHANGELOG.md` at the repo root. Begin with the two-line link header required by Keep a Changelog:
   ```markdown
   # Changelog

   All notable changes are documented here following [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) and [SemVer](https://semver.org/).
   ```
   Add an `## [Unreleased]` section immediately below (empty body).
2. Add `## [3.0.0] — 2026-11-18` with the following subsections. Use `git log --oneline` and `BACKLOG.md` to verify PR numbers and merge dates where needed.
   - **Added:** Gyroscopic spin drift (Litz simplified formula, twist rate input; displayed in wind drift chart and data table, PR #139). Coriolis deflection (first-order formula; latitude input; PR #147). Custom drag table CSV upload — overrides G1/G7 drag for the custom round (PR #144 / #145). Density altitude in simulation stat cards (PR #141). Light/dark mode toggle with `localStorage` persistence and `prefers-color-scheme` on first load (PR #137). Re-import previously exported trajectory JSON (PR #138). Keyboard-navigable bullet selector: `role="checkbox"`, `tabindex="0"`, Enter/Space activation, `:focus-visible` ring (PR #140). Screen-reader `aria-live` announcements for simulation lifecycle (PR #136). Select-all / deselect-all bullet checkbox with indeterminate state (PR #113). Trajectory CSV export with all columns including spin drift and Coriolis (PR #113). Custom bullet catalog — add, edit, delete, persist to `localStorage` (PR #113). Web Worker physics engine — simulation no longer blocks the UI thread (PR #99). Service Worker navigation preload (PR #125 via PERF-12 stack). Lazy Chart.js dynamic import — chart library not in initial bundle (PR #106). Vite chunk split: `vendor` (Chart.js) and `physics` chunks with stable hashes (PERF-13 stack). `content-visibility: auto` on chart panels for off-screen rendering savings (PERF-13 stack). Passive touch listeners on chart canvases with `touch-action: none` (PERF-13 stack). Warm-up of physics Web Worker on `requestIdleCallback` (PR #135). VS Code workspace settings and extension recommendations (PR #131). Sticky "Compute Trajectories" button in sidebar (PR #133). Tooltip truncation and "N more" footer with many bullets selected (PR #134).
   - **Changed:** Physics engine moved from Java/Spring Boot + Rust/WASM to TypeScript running fully in the browser — no server required. Build output moved from `target/classes/static/` to `dist/`. Source layout flattened from Maven convention (`src/main/resources/static/`) to `app/`. Service Worker precache list is now generated from the full Vite asset manifest (no manual list). Vite upgraded to 8.x with `esnext` build target. Node.js 24 LTS in CI. `actions/cache` upgraded to v6; `actions/setup-node` upgraded to v7. First-visit default changed from all bullets selected to only the first bullet selected.
   - **Removed:** Java/Spring Boot REST API (`POST /api/rpc`, `POST /api/trajectories/custom`, `GET /api/trajectories/compare/stream`, `POST /api/trajectories/compare`, `GET /api/bullets`). Rust/wasm-pack build pipeline. Docker / docker-compose infrastructure. Maven build (`pom.xml`, `mvnw`). `src/main/java/` and `src/test/java/`. `engine/` Rust workspace. `monitoring/` (Grafana/Prometheus dashboards). `node/` (bundled Node.js binary for `frontend-maven-plugin`). `#statusPill` online/offline indicator and retry timer. WASM loader, Web Worker dispatch layer. `simulateBulletJS` JS fallback. Font weights Rajdhani 300, 500, 700 (unused — saves ~38 KB from precache).
   - **Security:** Pinned `minimatch` to 11.0.8 (GHSA-g3hv-75wg-m249), `glob` to 14.0.6 (GHSA-3g3m-2fjr-6pw4), `deepmerge` to 4.3.1 (GHSA-gcqx-w48m-w2h4) via npm `overrides` — all test-only transitive dependencies not reachable in the browser bundle (PR #146). All GitHub Actions pinned to full commit SHAs. CodeQL JavaScript SAST and Trivy filesystem scan added to CI.
3. After the version section add a `## Migration notes` section:
   ```markdown
   ## Migration notes — upgrading from 1.x (REST API) to 3.0.0

   The REST API endpoints **no longer exist**. The application is a static site
   with no server-side component.

   - **Calling the API programmatically:** use `simulate(bullet, params)` from
     `app/physics/engine.ts` directly in your own TypeScript/JavaScript project,
     or copy the engine file (MIT-licensed). The function signature is documented
     in `app/physics/types.ts`.
   - **Hosting the Java/Spring Boot server:** the server can be decommissioned.
     Deploy the contents of `dist/` to any static host (GitHub Pages, Netlify,
     nginx, CDN). Run `npm run build` to produce `dist/`.
   - **JSON exports from 1.x:** results exported before the SPA migration may
     contain `spinDriftCm: null`, `coriolisDeflectionCm: null`, or
     `densityAltitudeMeters: null`. The import feature treats `null` as `0` and
     renders correctly.
   - **URL state:** existing bookmarked URLs using the `?` state parameter
     continue to work — the URL state format is backward-compatible.
   ```
4. Add a bare link at the bottom of the file: `[3.0.0]: https://github.com/dirkharrington/ballistics/releases/tag/v3.0.0`

**Acceptance:**

- `CHANGELOG.md` exists at the repo root and passes `npx markdownlint CHANGELOG.md --config '{"MD013": false}'` (long lines expected in migration notes).
- File contains `## [Unreleased]`, `## [3.0.0]`, and `## Migration notes` sections.
- Each of the four subsections (Added, Changed, Removed, Security) under `[3.0.0]` is non-empty.
- Migration notes section names the three REST API endpoint paths explicitly.
- `npm test` passes at 100/100/100/100 (no code changes).

---

### ~~REL-3 · Fix BACKLOG.md hygiene and README accuracy · DX · Size XS [Must Have]~~ ✅ Done (README via ENH-9, PR #177; BACKLOG hygiene finalized in CLN-9)

`BACKLOG.md` has 15 stories marked done but missing PR numbers (`TBD` PR placeholders or no PR annotation at all), and done-story headings use at least five different formats (`✅ Done`, `✓ Done`, `DONE`, `— DONE`, `~~strikethrough~~ ✅ Done (PR #N)`) making the file inconsistent. `README.md` has two factual inaccuracies: the Tech Stack table says "Vite 6" (the app uses Vite 8), and the Architecture section says `simulate()` "runs synchronously on the main thread" (PERF-1 moved it to a Web Worker in PR #99). Three Sprint 10 features (spin drift, Coriolis deflection, custom drag table) and two Sprint 9 test files are absent from the README.

**Work items:**

1. In `BACKLOG.md`, fill in all missing PR numbers using the table below. For each story, replace each `TBD` PR placeholder with the actual PR number, or append `(PR #N)` after the done marker where none exists:

   | Story | PR |
   |---|---|
   | SPA-2 | #89 |
   | SPA-3 | #92 |
   | PERF-1 | #99 |
   | UX-3 | #113 |
   | UX-1 | #113 |
   | UX-2 | #113 |
   | FEAT-2 | #147 |
   | UX-4 | #148 |
   | UX-5 | #141 |
   | UX-8 | #134 |
   | UX-9 | #137 |
   | UX-10 | #133 |
   | ACC-1 | #140 |
   | ACC-2 | #136 |
   | DM-1 | #138 |
   | PERF-14 | #135 |

2. Normalize all done-story heading formats to: `### ~~STORY-ID · Title · Role · Size~~ ✅ Done (PR #N)`. Stories delivered together in one PR (e.g. UX-3, UX-1, UX-2 in PR #113) may each note the shared PR number. Existing entries that already match this pattern do not need to change.

3. In `README.md`, make the following targeted edits:
   - In the Tech Stack table, change `Vite 6` to `Vite 8`.
   - In the Architecture section **Physics pipeline** paragraph, replace "runs synchronously on the main thread. All inputs come from" with "runs in a dedicated Web Worker (`app/physics/engine.worker.ts`), keeping the UI thread responsive. All inputs come from".
   - In the Features table, insert three new rows after the "CSV / PNG export" row:
     ```
     | **Spin drift** | Litz simplified formula; displayed in wind drift chart and data table when twist rate is set |
     | **Coriolis deflection** | First-order formula; displayed when latitude is set |
     | **Custom drag table** | Upload a Mach,CD CSV for the custom round; overrides G1/G7 drag |
     ```
   - In the Test suites table, insert two rows after the `drag-csv.test.js` row:
     ```
     | `tests/fonts.test.js` | Font file existence, orphan check, preload and CSS consistency |
     | `tests/index-html.test.js` | Preload tag presence and href consistency with built CSS |
     ```
   - In the Project Structure tree under `physics/`, add `engine.worker.ts` and `engine-async.ts` as siblings of `engine.ts`.

**Acceptance:**

- `grep -c 'PR #[T]BD' BACKLOG.md` returns `0`.
- `grep -ic 'vite 6' README.md` returns `0`.
- `grep -ic 'synchronously on the main thread' README.md` returns `0`.
- README Features table contains rows for "Spin drift", "Coriolis deflection", and "Custom drag table".
- `npm test` passes at 100/100/100/100 (no code changes).

---

### ~~REL-4 · Bump version to 3.0.0 and create GitHub Release · DevSecOps · Size XS [Must Have]~~ ✅ Done (version bump via ENH-10, PR #179)

`package.json` still declares `"version": "1.0.0"`. There is no git tag or GitHub Release for the current state of the project. The 3.0.0 release represents a complete architectural rewrite (SPA migration from Java/REST) and two full feature sprints (Sprint 9 performance, Sprint 10 physics). Anyone checking `package.json` or the repository releases page cannot determine what version is running in production.

**Work items:**

1. In `package.json`, change `"version": "1.0.0"` to `"version": "3.0.0"`. Commit: `git commit -m "chore(release): bump version to 3.0.0"`.
2. Create and push an annotated tag:
   ```
   git tag -a v3.0.0 -m "Release 3.0.0 — pure-browser SPA"
   git push origin v3.0.0
   ```
3. Create the GitHub Release from the tag, using the root `CHANGELOG.md` as the release body (requires REL-2 merged first). If running in parallel with REL-2, use `--generate-notes` and edit the body after REL-2 lands:
   ```
   gh release create v3.0.0 \
     --title "v3.0.0 — Pure-Browser SPA" \
     --notes-file CHANGELOG.md \
     --latest
   ```
4. Verify the GitHub Pages deploy CI workflow triggers on the resulting push to `main`. Confirm the deployed app at the GitHub Pages URL loads successfully after the release commit lands.

**Acceptance:**

- `node -e "console.log(require('./package.json').version)"` prints `3.0.0`.
- `git tag -l 'v3.0.0'` returns `v3.0.0`.
- The GitHub Releases page shows v3.0.0 as the latest release with a non-empty description.
- `npm test` passes at 100/100/100/100.

**Dependencies:** REL-2 (`CHANGELOG.md`) should merge before the GitHub Release body is finalized.

---

### ~~REL-5 · Add explicit job-level CI permissions and dismiss remaining code scanning alert · DevSecOps · Size XS [Must Have]~~ ✅ Done (CI permissions via ENH-10, PR #179)

The CI workflow has a workflow-level `permissions: contents: read` block but the `changes` and `frontend-build` jobs do not declare their own `permissions:` blocks; they silently inherit whatever the workflow-level sets. Principle of least privilege requires every job to explicitly state what it needs so a future workflow expansion cannot accidentally broaden a job's access. Additionally, one code scanning alert for GHSA-gcqx-w48m-w2h4 (deepmerge, Prototype Pollution) has been open since the Dependabot alert was dismissed in PR #146; the GitHub code scanning alert was not separately closed, leaving the Security dashboard partially red.

**Work items:**

1. In `.github/workflows/ci.yml`, add `permissions: contents: read` as an explicit block to the `changes` job, immediately after the `runs-on:` line.
2. Add the same `permissions: contents: read` block to the `frontend-build` job immediately after `timeout-minutes:`. The `actions/upload-artifact` step uses the GITHUB_TOKEN internally and does not require a declared permission beyond `contents: read`.
3. Navigate to the repository's **Security → Code scanning → Alerts** page. Find the open alert for GHSA-gcqx-w48m-w2h4 (deepmerge, Prototype Pollution). Dismiss it with:
   - Reason: "Used in tests only"
   - Note: "deepmerge is a transitive Jest dependency and is never included in the browser bundle (dist/). No upstream patch is available. Risk is tolerable in the test-only scope. Dependabot alert dismissed in PR #146."
4. Navigate to **Security → Dependabot alerts**. Confirm all alerts are closed. If any remain open, assess whether they are dev-only transitive dependencies and dismiss with rationale, or pin via npm `overrides` in `package.json` if a patched version exists.

**Acceptance:**

- In `.github/workflows/ci.yml`, both the `changes` job and the `frontend-build` job have an explicit `permissions:` block with at least `contents: read`.
- `git grep 'permissions:' .github/workflows/ci.yml` returns a line inside the `changes` job and a line inside the `frontend-build` job in addition to the existing workflow-level block.
- The GitHub Code scanning alerts page shows zero open alerts.
- The GitHub Dependabot alerts page shows zero open alerts.
- CI passes on the PR (`npm test` 100/100/100/100 and all checks green).

---

### ~~REL-6 · Arrow-key roving tabindex in bullet list (from icebox) · FE · Size XS [Should Have — stretch]~~ ✅ Done (delivered via ENH-6, PR #172)

ACC-1 (PR #140) made bullet cards reachable by Tab and activatable with Enter/Space, but left roving tabindex as an explicit out-of-scope follow-on. Users navigating the bullet list with keyboard currently must Tab through every card in sequence; there is no way to jump down with the arrow keys, which is the standard interaction pattern for a list of `role="checkbox"` items. The pattern and CSS are already established by ACC-1, making this a contained follow-on.

**Work items:**

1. In `app/ballistics.js` `renderBulletList()`, after attaching the existing click and keydown listeners to each card, also attach an `ArrowDown` / `ArrowUp` keydown handler:
   - Set `tabindex="-1"` on every card during the initial render (all cards unreachable by Tab by default).
   - Set `tabindex="0"` only on the currently focused card. Track the focused index in a module-level variable `_focusedBulletIdx` (initialise to 0).
   - `ArrowDown`: move `_focusedBulletIdx` to `Math.min(idx + 1, cards.length - 1)`, call `cards[_focusedBulletIdx].focus()`. Call `e.preventDefault()` to stop the page from scrolling.
   - `ArrowUp`: move `_focusedBulletIdx` to `Math.max(idx - 1, 0)`, call `cards[_focusedBulletIdx].focus()`. Call `e.preventDefault()`.
   - On `focus` of any card, update `_focusedBulletIdx` to that card's index (handles mouse clicks that move focus).
2. The first card in the list (`tabindex="0"`) must be reachable via Tab from whatever element precedes the bullet list (REL-7 removes the select-all checkbox; the card list becomes the first Tab stop in the bullet-selector region).
3. Apply the same roving-tabindex pattern to `app/custom-bullets.js` `renderCustomBulletGroup()` if custom bullet cards also received `tabindex="0"` in ACC-1. If the custom bullet group is a separate region, give it its own roving index independent of the built-in list.

**Coverage:** 100% Jest. Tests: (a) initial render sets `tabindex="0"` on first card and `tabindex="-1"` on all others; (b) `ArrowDown` keydown on card 0 focuses card 1 and sets its `tabindex="0"`, resets card 0 to `tabindex="-1"`; (c) `ArrowUp` on card 0 stays on card 0 (no underflow); (d) `ArrowDown` on last card stays on last card (no overflow); (e) `e.preventDefault()` is called on both arrow keys; (f) the first card is the first Tab stop in the bullet-selector region.

**Acceptance:**

- Tab from outside the bullet list reaches the first bullet card.
- ArrowDown and ArrowUp move focus through the card list; only one card has `tabindex="0"` at any time.
- Pressing ArrowDown at the last card does not wrap or scroll the page.
- Mouse click on a card updates `_focusedBulletIdx` so subsequent arrow-key navigation starts from the clicked card.
- `npm test` passes at 100/100/100/100.

**Dependencies:** ACC-1 (PR #140). Implement after REL-7 (select-all removal).

---

### ~~REL-7 · Remove select-all and enforce 5-munition selection limit · FE · Size S [Must Have]~~ ✅ Done (delivered via ENH-6, PR #172)

The select-all / deselect-all checkbox currently allows every bullet in the catalog to be selected simultaneously. With an unbounded selection, the chart and physics worker receive an arbitrary number of trajectories, producing an overcrowded, unreadable chart and unbounded computation cost. The checkbox also adds UI complexity that conflicts with the more intentional per-bullet selection model. This story removes the select-all control entirely and caps simultaneous selection at five munitions; attempting to activate a sixth is silently ignored with a visual cue on the blocked card.

**Work items:**

1. In `app/index.html`, remove the select-all checkbox element and its associated label (search for `selectAll`, `select-all`, or `checkAll` — confirm the exact id/class by reading the file). Remove any wrapping container that becomes empty after the removal.
2. In `app/ballistics.js`:
   - Remove the `selectAll` / `checkAll` event listener and handler entirely.
   - Remove the `updateSelectAllState()` function (or equivalent indeterminate-state updater) if it exists.
   - In `renderBulletList()` (and `renderCustomBulletGroup()` in `app/custom-bullets.js` if it also has a select-all), remove any code that wires or resets the select-all checkbox state.
   - In the per-card click/keydown handler (the same handler that toggles bullet selection), add a guard before activating a bullet: if the card is not yet selected AND `selectedBulletIds.size >= 5` (or whatever the existing selection-state structure is — read the code to confirm), do not toggle the selection. Instead, add a CSS class such as `bullet-card--limit-reached` to the card being clicked and remove it after 600 ms (a brief visual shake or dim). Do not throw or log an error.
   - Export or expose a `MAX_SELECTED_BULLETS = 5` constant at the top of the module for testability.
3. Update CSS (in `app/index.html` `<style>` or the linked stylesheet) to add a `.bullet-card--limit-reached` rule — a subtle visual response such as a brief shake animation or a red border flash. Keep it accessible: do not rely on color alone; use `animation: shake 0.2s` or similar.
4. Update `tests/ballistics.test.js`:
   - Remove any tests that reference the select-all checkbox or `updateSelectAllState`.
   - Add tests: (a) selecting 5 bullets succeeds; (b) attempting to select a 6th bullet leaves the selection count at 5 and the 6th card unselected; (c) deselecting one of the 5 then selecting a different bullet succeeds (limit is on current count, not cumulative); (d) the `bullet-card--limit-reached` class is added to the blocked card on a blocked click attempt.
5. Update `BACKLOG.md` in this PR: mark REL-7 Done with its PR number.

**Acceptance:**

- The select-all / deselect-all checkbox is absent from the rendered HTML.
- Selecting 5 bullets works normally; a 6th click does not change the selection set.
- After deselecting any bullet, the next click on an unselected bullet succeeds.
- The blocked card receives the `bullet-card--limit-reached` CSS class momentarily.
- `grep -c 'selectAll\|checkAll\|select-all' app/index.html` returns 0 (or confirms the element is gone — verify the exact identifier first by reading the file).
- `npm test` passes at 100/100/100/100.

---

## Sprint 12 — Maximum Performance

**Sprint Goal:** Cut worst-case simulation wall time by an order of magnitude (zero-allocation RK4 hot loop, fast zero-angle convergence, worker-side BC solver, multi-core worker pool, and LRU result memoization), eliminate main-thread frame drops during chart rendering, crosshair scrubbing, table rendering, and input typing, and minimize first-load and repeat-deploy transfer cost.

**Baseline requirement:** Before PERF-15 merges, record baseline numbers on `main` (median of 5 runs):
1. Engine benchmark: 5-bullet, 2 000 m, 1 m-step `simulate()` wall time and heap allocation delta.
2. BC back-calculator wall time (`.308 Win 168gr`, 500 m drop) in Chrome DevTools Performance.
3. Crosshair hover over 5 charts (1 000 m, 10 m step): Scripting + Rendering ms/s and max frame time.
4. Repeat Compute click (unchanged inputs, then 1 modified param): total click-to-paint latency (INP).
5. Lighthouse mobile (throttled cold load & repeat-deploy SW update transfer bytes).

**Merge & parallelization plan:**
- **Track A (Physics Engine — stacked):** `PERF-15 → PERF-16 → PERF-17` (all three touch `app/physics/engine.ts`; merge in sequence).
- **Track B (Worker Concurrency & Caching — stacked):** `PERF-18 → PERF-19` (both touch `app/physics/engine-async.ts`; can run in parallel with Track A, except PERF-17's worker message type merges cleanly before or after PERF-18).
- **Track C (UI & Chart Rendering — stacked):** `PERF-20 → PERF-21 → PERF-22 → PERF-23` (all touch `app/ballistics.js`; merge in sequence).
- **Track D (Loading, SW Caching & CSS — independent):** `PERF-24` and `PERF-25` can run in parallel with Tracks A–C.

---

### ~~PERF-15 · Zero-allocation RK4 hot loop & flat `Float64Array` drag lookup · FE · Size S~~ ✅ Done (PR #153)

Every RK4 step in `findZeroAngleFps` (`app/physics/engine.ts:191-213`) and `integrateTrajectoryFps` (`app/physics/engine.ts:226-283`) invokes a nested `deriv` closure that allocates a 2-element `[ax, ay]` tuple 4 times per step and calls `Math.hypot(vx, vy)` 4 times per step. Over a 2 000 m trajectory plus 64 zero-finding passes (~23 000 RK4 steps per bullet), this creates ~92 000 short-lived array allocations and ~92 000 `Math.hypot` calls per bullet. `Math.hypot` performs IEEE overflow/underflow scaling that is unnecessary for bullet speeds (`0–5 000 fps`, where `vx² + vy² ≤ 2.5×10⁷`). Meanwhile `G1_TABLE` and `G7_TABLE` are arrays of boxed `[v, f]` tuples requiring double indirection and binary search on every drag lookup even though projectile speed decreases monotonically during flight.

**Work items:**

1. In `app/physics/engine.ts`, add an internal compiled table representation:
   ```ts
   interface CompiledDragTable {
     readonly v: Float64Array;
     readonly f: Float64Array;
     readonly dv: Float64Array; // dv[i] = v[i] - v[i - 1], length n (dv[0] unused)
     readonly df: Float64Array; // df[i] = f[i] - f[i - 1]
     readonly last: number;
   }
   ```
   Pre-compile `G1_COMPILED` and `G7_COMPILED` once at module load; compile custom tables once per `simulate()` call via `compileDragTable(table)`. Keep `interpolateDragTable(v, table)` pure, exported, and unchanged for external callers and existing tests.
2. Add an internal scalar lookup helper that uses a caller-local bracket index (`idx`) initialized via binary search on the first sample and decremented/incremented locally when `v` crosses a breakpoint (O(1) amortized — >99.8% single-comparison hit rate as speed decays monotonically). Preserve the exact arithmetic `f[lo - 1] + ((v - v[lo - 1]) / dv[lo]) * df[lo]` so output stays bit-identical.
3. In both `findZeroAngleFps` and `integrateTrajectoryFps`:
   - Inline the 4 RK4 stage derivatives into scalar locals (`ax1, ay1, … ax4, ay4`) — zero tuple allocations inside the `while` loop.
   - Replace `Math.hypot(vx, vy)` with `Math.sqrt(vx * vx + vy * vy)` (speed is strictly non-negative and bounded well within float64 normal range; drop the redundant `Math.abs(vel)`).
   - Precompute loop invariants before the loop: `const rhoOverBc = rho / bc`, `const halfDt = 0.5 * DT_S`, `const sixthDt = DT_S / 6`, `const tanAngle = Math.tan(angle)`, `const halfMassOverG = 0.5 * (wLbs / G_FPS2)`.
4. Record median wall time of 5 runs of a 5-bullet, 2 000 m, 1 m-step `simulate()` before and after in the PR description.

**Coverage:** 100% Jest. All existing tests plus unit tests for `compileDragTable` and the local-bracket lookup (covering monotonic decrease, brief speed increase on downhill shots, below-min/above-max clamps, and equivalence against `interpolateDragTable`). `tests/fixtures/spa1-golden.json` must pass **without** regeneration.

**Acceptance:**

- Zero array/object allocations occur inside the RK4 `while` loops in `findZeroAngleFps` and `integrateTrajectoryFps`.
- `Math.hypot` does not appear inside `app/physics/engine.ts`.
- `tests/fixtures/spa1-golden.json` passes bit-identically without changes.
- 5-bullet, 2 000 m, 1 m-step `simulate()` median wall time improves by ≥40%.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-16 · Fast bracketed secant/Brent zero-angle solver in `findZeroAngleFps` · FE · Size S~~ ✅ Done (PR #154)

`findZeroAngleFps` (`app/physics/engine.ts:196`) unconditionally runs **64 full RK4 integrations** from `x = 0` to `zeroFt` on every `simulate()` call. Because IEEE-754 float64 only has 53 bits of significand, iterations 53–64 make zero progress (`mid === lo || mid === hi`), and for a typical 100 m–300 m zero the zero-finder accounts for 50–70% of total simulation CPU time. Moreover, `f(θ) = y(θ; zeroFt) - sightHtFt` is smooth, strictly monotonic, and nearly linear over `[-0.05, 0.05]`, so a safeguarded secant/Illinois regula-falsi solver converges to sub-picoradian accuracy in 5–9 iterations instead of 64.

**Work items:**

1. Extract the single-pass zero-range integration into an internal helper `evalHeightAtZero(angle, mvFps, rhoOverBc, zeroFt, table): number`.
2. In `findZeroAngleFps`:
   - Start with bracket `[lo, hi] = [-0.05, 0.05]`. Evaluate `fLo` and `fHi` (if the root is outside the bracket, preserve the existing clamped boundary behavior).
   - At each step (up to 64 max iterations), compute a safeguarded secant candidate `s = hi - fHi * (hi - lo) / (fHi - fLo)` (or Illinois-damped regula falsi). Fall back to bisection `(lo + hi) / 2` whenever `s` is not strictly inside `(lo + 0.1 * (hi - lo), hi - 0.1 * (hi - lo))` or `fHi === fLo`.
   - Terminate early as soon as `Math.abs(fMid) <= 1e-9` (1 nanometre at zero range) OR `hi - lo <= 1e-13` OR `mid === lo || mid === hi`.
3. Verify against all cases in `tests/fixtures/spa1-golden.json` (plus extreme inputs: 3 000 m zero, 0 mm sight height, ultra-slow bullet hitting `vel < 50`).
4. Record median `findZeroAngleFps` iteration count and full `simulate()` wall time before and after in the PR description.

**Coverage:** 100% Jest. Tests: (a) solver converges in ≤12 iterations for standard catalog bullets at 100 m, 300 m, and 1 000 m zero; (b) agrees with 64-pass bisection within `1e-9` rad across a seeded sweep of velocities, BCs, altitudes, and sight heights; (c) handles ultra-slow bullet (`vel < 50`) and out-of-bracket roots via bisection fallback without infinite loops; (d) `spa1-golden.json` passes unchanged.

**Acceptance:**

- Typical zero-angle convergence takes ≤10 RK4 passes (down from 64 — ≥6× reduction in zero-finder work).
- `tests/fixtures/spa1-golden.json` passes **without** regeneration.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-15.

---

### ~~PERF-17 · Move BC back-calculator solver into physics worker with tight tolerance · FE · Size S~~ ✅ Done (PR #155)

`calcBC` (`app/tools.js:220-255`) executes **64 sequential `await simulateBulletFn(bullet, req)` calls** across the main-thread ↔ Web Worker `postMessage` boundary. Each iteration runs a full `simulate()` (including full zero-angle solve, allocating every 25 m `TrajectoryPoint` object, and structured-cloning the entire `TrajectoryResult` back to the main thread) just to read a single `dropCm` value, even though `calcBC` rounds its final output to 4 decimal places (`0.0001`). Over `[0.001, 1.5]`, 4-decimal precision needs only ~17 bisection iterations (or ~7–10 safeguarded secant iterations); the remaining ~47 full worker round-trips are pure waste.

**Work items:**

1. In `app/physics/engine.ts`, add and export `solveBC(params: SolveBCParams): number | null`:
   - Precomputes `rho`, `mvFps`, `sightHtFt`, `zeroFt`, and `targetFt` once before the solver loop.
   - Runs a lightweight trajectory pass that tracks only `dropCm` at `rangeM` (no `TrajectoryPoint[]` array allocation, no spin drift / Coriolis / energy / wind drift math).
   - Uses safeguarded secant with bisection fallback over `[0.001, 1.5]`, terminating once `hi - lo < 1e-5` or `Math.abs(dropCm - measuredDropCm) < 1e-4` (capped at 40 iterations), returning `Math.round((lo + hi) / 2 * 10000) / 10000`.
2. In `app/physics/engine.worker.ts` and `app/physics/engine-async.ts`, add a `'solveBC'` worker message type and export `solveBCAsync(params): Promise<number | null>` so the entire BC solve executes in **1 worker round-trip** instead of 64.
3. In `app/tools.js`, update `initBcSolver` to use `solveBCAsync` when provided (keeping `calcBC(simulateBulletFn, …)` working with early termination at `hi - lo < 1e-5` so existing injected-mock tests remain supported).
4. Record BC back-calculator wall time before and after (`.308 Win 168gr`, 500 m) in the PR description.

**Coverage:** 100% Jest. Tests: (a) `solveBC` recovers known G1 BCs to within `±0.0002` for `.223`, `.308`, and `.338 Lapua` at 300 m, 500 m, and 1 000 m; (b) handles non-convergent/invalid drops by returning `null`; (c) `solveBCAsync` sends exactly **1** `postMessage` to the worker; (d) `calcBC` early-exits in ≤18 calls.

**Acceptance:**

- Clicking CALCULATE in BC Back-Calculator sends **1** worker message instead of 64.
- Wall time drops by ≥10× (e.g. from ~150–400 ms to <15 ms).
- Solved BC values match the previous implementation to within `±0.0001`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-16.

---

### ~~PERF-18 · Bounded Web Worker pool & stale-run cancellation in `engine-async.ts` · FE · Size M~~ ✅ Done (PR #156)

`app/physics/engine-async.ts` maintains a single `_worker` instance. When `computeClientSide()` (`app/ballistics.js:144`) dispatches 5 selected bullets via `Promise.all(...)` or `runSweep()` (`app/ballistics.js:1295`) dispatches 5 sweep runs, all 5 tasks queue sequentially on a single CPU core. Additionally, rapid re-clicks or parameter changes have no cancellation mechanism, so stale work continues occupying workers and can overwrite newer UI state if not guarded.

**Work items:**

1. In `app/physics/engine-async.ts`, replace the single `_worker` with a bounded lazy pool of up to `POOL_SIZE = Math.max(1, Math.min(navigator.hardwareConcurrency || 2, 4))` workers:
   - `prewarmPhysicsWorker()` still warms **only 1** worker on idle (zero extra startup cost for 1-bullet runs).
   - Additional workers (up to `POOL_SIZE`) are spawned lazily only when concurrent in-flight jobs exceed currently idle workers.
   - Maintain a FIFO task queue with least-busy dispatch (each worker runs 1 active job at a time so no worker starves another).
   - Terminate all pool workers and reject all pending/queued promises on `pagehide` and `_resetForTest()`.
2. Add optional `{ signal?: AbortSignal }` support to `simulateAsync(bullet, params, options)`:
   - If aborted while queued (not yet sent to a worker), remove from the queue immediately and reject with `DOMException('Aborted', 'AbortError')` without running `simulate()`.
   - If aborted while in-flight, reject immediately and discard the worker's response when it arrives.
3. In `app/ballistics.js`, track a module-level `AbortController` for `runSimulation`, `runCustom`, and `runSweep`: starting a new run aborts any superseded run and ignores `AbortError` cleanly without flashing an error banner.

**Coverage:** 100% Jest. Tests: (a) single job creates 1 worker; (b) 5 concurrent jobs fan out across `POOL_SIZE` workers and resolve in input order; (c) queued jobs beyond `POOL_SIZE` drain as workers finish; (d) aborting a queued job prevents `postMessage` from ever being called for it; (e) aborting an in-flight job rejects with `AbortError` and ignores late worker replies; (f) `pagehide` terminates every spawned worker; (g) rapid double-click on Compute discards the stale run.

**Acceptance:**

- 5-bullet simulation and 5-step sweep execute in parallel across up to 4 CPU cores, cutting multi-bullet wall time by ≥2× on 4+ core machines.
- Single-bullet runs spawn only 1 worker (same memory footprint as today).
- Rapidly clicking Compute twice cancels queued work from the first run and never renders stale results.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-19 · Bounded LRU memoization cache for simulation results · FE · Size XS~~ ✅ Done (PR #157)

Every Compute click recomputes every selected bullet from scratch, even when the user only adds or removes one bullet from an existing comparison, re-clicks Compute without changing parameters, or switches between Sweep mode and Trajectory mode (`clearSweep` or repeating a sweep). Because `simulate(bullet, params)` is a pure deterministic function of the physics fields, identical inputs always yield identical trajectories.

**Work items:**

1. In `app/physics/engine-async.ts`, add a bounded LRU `Map<string, TrajectoryResult>` (`MAX_CACHE_ENTRIES = 64`).
2. Build a canonical cache key `simulationCacheKey(bullet, params)` from **only** the physics-affecting fields:
   - Bullet: `bulletWeightGrams`, `muzzleVelocityMps`, `ballisticCoefficient`, `bulletDiameterMm` (only when `twistRateInchesPerTurn != null`).
   - Params: `zeroRangeMeters`, `maxRangeMeters`, `stepMeters`, `windSpeedKph`, `windDirectionDeg ?? 90`, `altitudeMeters`, `temperatureC`, `sightHeightMm ?? 38.1`, `shootingAngleDegrees ?? 0`, `dragModel ?? 'G1'`, `twistRateInchesPerTurn ?? null`, `latitudeDeg ?? null`, `azimuthDeg ?? null`, and `customDragTable` (when non-empty).
   - Exclude non-physics display fields (`bulletIds`, `description`, `hexColor`, `name`) from the key, and attach the caller's `{ ...cached, bullet, request: params }` on a hit so display metadata and object references stay accurate.
3. On cache hit, promote the entry (delete + re-insert in `Map`) and return `Promise.resolve(result)` without touching any worker. On cache miss, store the resolved result and evict the oldest entry when `size > MAX_CACHE_ENTRIES`. Never cache rejected/aborted promises.
4. Clear the cache inside `_resetForTest()` and export `_getCacheStatsForTest()` (or `_clearCacheForTest()`).

**Coverage:** 100% Jest. Tests: (a) identical `(bullet, params)` hits cache and sends 0 worker messages on the second call; (b) changing any single physics param (e.g. `windSpeedKph`, `temperatureC`, `customDragTable`) misses cache; (c) changing display-only `hexColor` or `name` still reuses cached physics points with updated `bullet` metadata; (d) LRU evicts the least-recently-used entry past 64 entries; (e) validation errors and aborted calls are not cached.

**Acceptance:**

- Adding a 2nd bullet to an already-computed 1-bullet run dispatches only **1** worker job (for the new bullet) instead of 2.
- Re-clicking Compute with unchanged parameters resolves in <1 ms with 0 worker messages.
- Cache memory is strictly bounded at 64 entries.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-18.

---

### ~~PERF-20 · Coalesce crosshair hover updates with `rAF` & index-change guard · FE · Size XS~~ ✅ Done (PR #152)

Both `buildChartConfig`'s `onHover` (`app/ballistics.js:844-859`) and `adjustChart`'s `onHover` (`app/ballistics.js:1095-1107`) run synchronously on every `mousemove` / `touchmove` event without checking whether `crosshairIndex` actually changed. Moving the pointer a few pixels inside the same range bucket (90%+ of pointer events) repeatedly rewrites `#readoutBody.innerHTML` and invokes `c.update('none')` on all 4 sibling Chart.js instances, causing continuous main-thread scripting and canvas redraw spikes on 60–120 Hz displays.

**Work items:**

1. Extract a single shared helper `scheduleCrosshairSync(nextIndex, sourceChartId, results)` in `app/ballistics.js` and use it in both `buildChartConfig` and `adjustChart` (removing the duplicated `onHover` bodies).
2. Add an immediate no-op guard: if `nextIndex === crosshairIndex`, return immediately (zero DOM writes, zero `chart.update('none')` calls).
3. Update `crosshairIndex = nextIndex` and coalesce DOM + sibling-chart updates into a single pending `requestAnimationFrame` callback (`_crosshairRafId`):
   - If a frame callback is already scheduled, simply overwrite the pending target `{ index, sourceChartId, results }` — at most **1** readout update and **1** sibling redraw batch execute per display frame.
   - Inside the `rAF` callback, update `#rangeReadout` (or hide when `index === null`) and call `c.update('none')` only on sibling charts that are currently intersecting or mounted.
4. Cancel any pending `_crosshairRafId` inside `resetCrosshairState()` and `_resetState()`.
5. Attach DevTools Performance trace summaries (hovering across 5 charts for 3 s, before vs. after) in the PR description.

**Coverage:** 100% Jest. Tests: (a) consecutive `onHover` events at the same `elements[0].index` trigger 0 `updateReadout` calls and 0 `chart.update('none')` calls; (b) 5 rapid `onHover` events with different indices within one frame coalesce into 1 `rAF` execution using the latest index; (c) `resetCrosshairState` cancels a pending `rAF`; (d) both `buildChartConfig` charts and `adjustChart` use the shared helper.

**Acceptance:**

- Hovering slowly across a chart fires `#readoutBody` updates and sibling `chart.update('none')` only when the range index actually changes, and never more than once per animation frame.
- DevTools Performance shows ≥75% reduction in Scripting + Painting time during continuous crosshair scrubbing.
- Hovering, pinning, unpinning, and touch-scrubbing behave identically to before.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-21 · Chart.js fast path: `parsing: false`, LTTB decimation, instance reuse & single-pass MOA/MRAD · FE · Size M~~ ✅ Done (PR #152)

Every `renderResults()` call (`app/ballistics.js:930-1135`) destroys all 5 Chart.js instances, wipes `#chartContainer.innerHTML`, rebuilds all 5 panel DOM trees, and constructs 5 brand-new charts with a 600 ms animation (`animation: { duration: 600 }`) running across all 5 canvases simultaneously. Every dataset is passed as `{ x, y }` objects with Chart.js's default `parsing: true` and `normalized: false`, forcing Chart.js to re-parse and sort-check every point even though `x` (`rangeMeters`) is already numeric and strictly ascending. For fine step sizes (e.g. 2 000 m at 1 m step = 2 001 points × 5 bullets = 10 005 points per chart), bezier smoothing (`tension: 0.3`) and un-decimated rendering create multi-hundred-millisecond paint stalls. In addition, `adjustChart` (`app/ballistics.js:1062-1085`) calls `computeAdjustments()` **twice** per point (once for MOA, once for MRAD), and `Chart.register` (`app/ballistics.js:84`) still registers unused `CategoryScale`.

**Work items:**

1. In `_loadChart()` (`app/ballistics.js:82-85`), remove unused `CategoryScale` (every chart uses `x: { type: 'linear' }`) and register `Decimation` so Rolldown drops `CategoryScale` and enables built-in LTTB decimation.
2. In `buildChartConfig` and `adjustChart`:
   - Set `parsing: false` and `normalized: true` on chart options (all datasets are already `{ x: number, y: number }[]` sorted ascending by `x`).
   - Enable `plugins.decimation = { enabled: true, algorithm: 'lttb', samples: 250, threshold: 250 }` so fine-step trajectories (>250 points) decimate visually accurately in O(N) while coarse trajectories (≤250 points) draw every point untouched.
   - Adapt `animation` and `tension`: disable animation (`animation: false`) when `window.matchMedia('(prefers-reduced-motion: reduce)').matches` OR when total plotted points across datasets exceed 1 000 (otherwise keep a crisp `duration: 250`); set `tension: 0` when per-dataset points exceed 200 (at ≤10 m spacing, straight segments are visually indistinguishable from cubic splines and avoid 4× bezier control-point computation).
3. In `adjustChart`, compute `computeAdjustments(p.dropCm, p.rangeMeters)` **once** per point and populate both the MOA and MRAD point arrays in a single pass.
4. Reuse existing Chart.js instances on subsequent trajectory-mode renders:
   - When all 5 expected chart canvases (`dropChart`, `velocityChart`, `energyChart`, `windChart`, `adjustChart`) already exist in `charts` and we are not transitioning from sweep mode, update the stat cards container in place, update subtitles/annotations, replace `chart.data.datasets`, update hover/click `results` closure reference, and call `chart.update(animMode)` instead of `cc.innerHTML = ''` + `c.destroy()` + `new Chart(...)`.
   - Keep full teardown + rebuild when transitioning between sweep mode and trajectory mode (or on first render).

**Coverage:** 100% Jest. Tests: (a) `Chart.register` registers `Decimation` and does **not** register `CategoryScale`; (b) chart configs set `parsing: false`, `normalized: true`, and `decimation`; (c) `prefers-reduced-motion: reduce` or >1 000 points disables animation; (d) `computeAdjustments` is called once per point (not twice) for `adjustChart`; (e) two consecutive `renderResults` calls reuse existing Chart instances (`destroy` called 0 times, `update` called once per chart); (f) transitioning from sweep mode back to trajectory mode rebuilds cleanly.

**Acceptance:**

- `dist/assets/vendor-*.js` shrinks by removing `CategoryScale` (record before/after byte size in PR).
- Second Compute click (updating parameters) reuses all 5 Chart instances with zero canvas reallocations and ≥50% faster click-to-paint time.
- A 5-bullet, 2 000 m, 1 m-step simulation renders smoothly without >50 ms long tasks during chart draw.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-20.

---

### ~~PERF-22 · Lazy hidden-tab table/DOPE rendering, cached `Intl.NumberFormat` & cached sort rows · FE · Size S~~ ✅ Done (PR #152)

At the end of `renderResults()` (`app/ballistics.js:1139-1140`), the app synchronously builds and parses the full HTML for `#tableBody` (up to 10 000+ `<tr>` rows on small steps) AND `#dopeTable` even when the user is on the default **Trajectory Charts** tab and both `#dataPanel` and `#toolsPanel` are `display: none`. Inside `renderTable()` (`app/ballistics.js:1199-1200`), `p.velocityMps.toLocaleString()` and `p.energyJoules.toLocaleString()` are invoked on every row (each call does a slow locale lookup), and `onSortHeaderClick()` (`app/ballistics.js:1221`) re-runs `computeAdjustments()` and `escapeHtml()` for every single row on every sort click. Meanwhile `interpolateAt()` in `app/tools.js:68` still uses a linear scan over trajectory points.

**Work items:**

1. Add a single module-level cached formatter `const _numFmt = new Intl.NumberFormat();` in `app/ballistics.js` and replace per-row / per-card `.toLocaleString()` calls (`renderStatCards`, `renderTable`) with `_numFmt.format(...)`.
2. Defer hidden-tab rendering with dirty flags (`_tableDirty`, `_dopeDirty`, `_pendingDopeReq`):
   - In `renderResults(results, req)`: store `tableResults = results`, clear cached row records (`_cachedTableRows = null`), mark `_tableDirty = true` and `_dopeDirty = true`.
   - Call `renderTable(results)` immediately **only if** `#dataPanel` has `.active`; call `renderDopeCard(results, req)` immediately **only if** `#toolsPanel` has `.active`.
   - In `switchTab(name, el)`: when switching to `'data'` while `_tableDirty` is true, flush `renderTable(tableResults)` and clear `_tableDirty`; when switching to `'tools'` while `_dopeDirty` is true, flush `renderDopeCard(tableResults, _pendingDopeReq)` and clear `_dopeDirty`.
3. Cache precomputed table row objects (`{ r, p, adj, color, escapedName }`) in `_cachedTableRows` when `tableResults` changes, so `onSortHeaderClick` sorts the cached array in place without recomputing `computeAdjustments()`, `colorFor()`, or `escapeHtml()` on every click.
4. For large tables (>500 rows), render the first 250 rows synchronously and append remaining rows in `requestAnimationFrame` chunks (cancelled if a new render or sort starts), keeping Data Table tab-switch and sort INP under 50 ms.
5. In `app/tools.js`, replace the linear loop in `interpolateAt()` (line 68) with lower-bound binary search (same pattern as `PERF-8`).

**Coverage:** 100% Jest. Tests: (a) `renderResults` while on Charts tab does not populate `#tableBody` or `#dopeTable`; (b) switching to Data Table flushes `renderTable` once and clears `_tableDirty` (switching back and forth does not re-render); (c) switching to Tools tab flushes `renderDopeCard` once; (d) `renderResults` while Data Table is active renders immediately; (e) `onSortHeaderClick` reuses cached `adj` without calling `computeAdjustments` again; (f) chunked rendering appends all rows and cancels stale chunks on re-sort; (g) `interpolateAt` binary search matches linear scan across edge cases.

**Acceptance:**

- Clicking Compute while on the Charts tab performs **zero** `#dataTable` or `#dopeTable` DOM mutations.
- Sorting a 2 000-row table completes in <16 ms.
- Formatting 2 000 rows via cached `Intl.NumberFormat` is ≥5× faster than per-call `.toLocaleString()`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-21.

---

### ~~PERF-23 · Debounce sidebar input persistence (`savePrefs` / `syncUrl`) & overlap Chart.js warm-up · FE · Size XS~~ ✅ Done (PR #152)

Two subtle main-thread and waterfall issues remain in `app/ballistics.js`:
1. Parameter inputs (`app/ballistics.js:1556-1559`) run `savePrefs()` (11 synchronous `localStorage.setItem` calls) and `syncUrl()` (12 DOM lookups, 3 `URLSearchParams` allocations, and `history.replaceState`) on **every single `input` event** — causing keystroke jitter and risking Safari's `SecurityError` when `history.replaceState` is called >100 times within 30 s (e.g. holding a number-input spinner).
2. In `_loadChart()` (`app/ballistics.js:78-90`), a rejected dynamic import is never evicted from `_chartModPromise` (permanently breaking charts until reload after a transient offline error), and `runSimulation`, `runCustom`, and `runSweep` do not start `_loadChart()` before awaiting the worker — leaving Chart.js download serialized **after** worker completion on cold cache (this warm-up overlap was planned in PERF-9 but is absent on `main`).

**Work items:**

1. Add a lightweight trailing `debounce(fn, 200)` helper in `app/ballistics.js` with a `.flush()` method:
   - Wire the 10 parameter inputs (plus `twistRate`, `latitudeDeg`, `azimuthDeg`) to a debounced `persistInputs()` that calls `savePrefs()` + `syncUrl()`.
   - Flush any pending debounced persistence immediately inside `runSimulation()`, `runCustom()`, `copyLink()`, and a `pagehide` listener so no edit is ever lost.
   - Also optimize `savePrefs()` to write only keys whose serialized value changed since the last write (in-memory `_lastSavedPrefs` mirror, reset in `_resetState()`).
2. Fix `_loadChart()` and add `_warmChart()`:
   - Clear `_chartModPromise = null` in `.catch(...)` before rethrowing so subsequent clicks retry after transient failures.
   - Add `_warmChart()` (`_loadChart().catch(() => {})`) and call it at the start of `runSimulation()`, `runCustom()`, and `runSweep()` **before** awaiting `computeClientSide` / `simulateAsync`, overlapping the cold Chart.js chunk fetch with physics computation.
   - Handle `_loadChart()` rejection in `renderResults` and `renderSweepCharts` via `_setSimulationError("Couldn't load the chart library. Check your connection and try again.")` while still rendering the data table / DOPE card (no unhandled rejection).

**Coverage:** 100% Jest. Tests: (a) 5 rapid `input` events within 200 ms trigger `savePrefs` and `replaceState` only once after timer advances; (b) clicking Compute or Copy Link flushes pending persistence immediately; (c) `savePrefs` skips `localStorage.setItem` for unchanged keys; (d) `_loadChart` resets its cached promise after rejection and succeeds on retry; (e) `_warmChart` starts `import('chart.js')` before the worker promise settles; (f) `renderResults` shows error banner and preserves table on chart load failure.

**Acceptance:**

- Holding an input spinner for 2 s triggers ≤2 `history.replaceState` calls instead of 30–60.
- Cold-cache Network waterfall shows `vendor-*.js` (Chart.js) fetch starting simultaneously with the physics worker run, not after it.
- Transient offline failure on Chart.js chunk recovers cleanly on the next click once back online.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-22.

---

### ~~PERF-24 · Defer SW registration & preserve immutable hashed chunks across deploys · FE / DevSecOps · Size S~~ ✅ Done (PR #158)

Three loading/caching inefficiencies penalize both first visits and repeat-visit deploys:
1. `app/ballistics.js:1490-1496` registers `sw.js` immediately inside `init()` (before `window.load`). On first visit, `handleInstall()` (`app/sw.js:64-70`) immediately fetches every URL in `STATIC_ASSETS_TO_PRECACHE` — including the lazy ~200 KB `vendor-*.js` (Chart.js) chunk and all 7 `.woff2` fonts — directly competing with critical-path CSS, entry JS, and preloaded fonts for mobile bandwidth.
2. `vite.config.js:20` stamps `CACHE_VERSION` with `Date.now().toString(36)` on every build, and `handleInstall()` fetches every precache URL from the network into the new cache. Whenever a 1-line UI fix deploys, every returning user re-downloads ~300 KB of unchanged content-hashed `vendor-*.js` and `.woff2` files.
3. Duplicate unreferenced root assets (`app/apple-touch-icon.png`, `app/favicon.svg`) exist alongside `app/public/`, and `app/index.html:507-510` emits a second inline `<script type="module">` importing `tools.js` even though `ballistics.js` already imports `tools.js`.

**Work items:**

1. In `app/ballistics.js` `init()`, defer `navigator.serviceWorker.register(...)` until `window` `'load'` (or immediately if `document.readyState === 'complete'`) so SW install never competes with initial LCP/FCP.
2. In `vite.config.js` `serviceWorkerPlugin()`:
   - Replace `Date.now().toString(36)` with a deterministic 12-char SHA-256 hash (`crypto.createHash('sha256')`) of the sorted `allAssets` manifest list (so identical builds produce byte-identical `sw.js`).
   - Exclude the lazy `vendor-*.js` (Chart.js) chunk from the synchronous install-time precache list (let `cacheFirstNetworkFallback` cache it on first Compute, or warm it opportunistically after `activate` on idle) so first-visit SW install doesn't eagerly download 200 KB of unused JS.
3. In `app/sw.js` `handleInstall()`:
   - For immutable Vite-hashed assets (matching `/\/assets\/.+-[A-Za-z0-9_-]{8}\./`), check `await caches.match(url)` across existing `ballistics-sw-*` caches first; if already present, `cache.put(url, cached)` directly instead of re-fetching over the network. Fall back to `cache.add(url)` only on a cache miss.
4. Remove the duplicate root files `app/apple-touch-icon.png` and `app/favicon.svg` (keep `app/public/apple-touch-icon.png` and `app/public/favicon.svg`), and fold `initTools()` into `app/ballistics.js` `init()` so the redundant inline `<script type="module">` block at `app/index.html:507-510` is removed.

**Coverage:** 100% Jest (`tests/sw.test.js`, `tests/ballistics.test.js`, `tests/index-html.test.js`). Tests: (a) SW registration waits for `load` when `readyState !== 'complete'` and registers immediately when `'complete'`; (b) `handleInstall` copies already-cached immutable hashed assets without calling `fetch`/`cache.add` and fetches uncached or unhashed URLs normally; (c) deterministic build check verifies two back-to-back builds produce identical `dist/sw.js`.

**Acceptance:**

- First-visit cold load (Fast 4G): zero SW precache requests fire before `window.load`; `vendor-*.js` is not downloaded until Compute is clicked.
- Deploying a UI-only change to `ballistics.js` causes returning visitors' SW update to fetch only the changed entry chunk + `index.html` (~15–25 KB) instead of re-fetching fonts and unchanged chunks (~300 KB).
- Two consecutive `npm run build` runs emit byte-identical `dist/sw.js`.
- `app/index.html` contains only one `<script type="module">` tag.
- `npm test` passes at 100/100/100/100.

---

### ~~PERF-25 · CSS compositor & paint hygiene · FE · Size XS~~ ✅ Done (PR #159)

Audit of `app/ballistics.css` revealed four concrete layout/paint inefficiencies:
1. `body::before` (`app/ballistics.css:138-151`) renders a full-viewport `position: fixed; z-index: 9999` `repeating-linear-gradient` scanline overlay without layer promotion or containment, forcing full-viewport alpha compositing/repainting over scrolling panels and animating canvases on lower-end GPUs.
2. Ten rules use `transition: all 0.15s` (lines 291, 408, 461, 775, 794, 822, 840, 1128, 1167, 1208), and `.bullet-card::before` (line 303) animates layout-triggering `width: 3px → 4px` instead of compositor-only `transform: scaleX(...)`.
3. `PERF-10` added `contain-intrinsic-block-size: auto 380px` on `.chart-panel` (line 488), but the `@media (max-width: 900px)` (line 729) and `@media (max-width: 500px)` (line 735) breakpoints shrink `.chart-wrap` height without overriding `contain-intrinsic-block-size`, causing scrollbar jumps on mobile.
4. `#dataTable` uses default `table-layout: auto` (two-pass column sizing on every table render/sort), and `.empty-state .crosshair-big svg` runs an infinite 20 s rotation animation without a `@media (prefers-reduced-motion: reduce)` pause.

**Work items:**

1. On `body::before`, add `contain: strict; will-change: transform;` (or `transform: translateZ(0)`) so the scanline overlay stays on an isolated compositor layer and never invalidates paint on scroll/chart redraws.
2. Replace all 10 `transition: all 0.15s` declarations with explicit paint-cheap property lists (e.g., `transition: border-color 0.15s, background-color 0.15s, color 0.15s`).
3. Refactor `.bullet-card::before` to fixed `width: 4px; transform: scaleX(0.75); transform-origin: left; transition: transform 0.2s;` and `.bullet-card.active::before { transform: scaleX(1); }` so bullet selection animates strictly on the compositor thread.
4. Add measured `contain-intrinsic-block-size` overrides for `.chart-panel` inside `@media (max-width: 900px)` (`auto 340px`) and `@media (max-width: 500px)` (`auto 320px`).
5. Add `table-layout: fixed;` with explicit `<colgroup>` / column widths on `#dataTable` so large table renders skip two-pass intrinsic column measurement.
6. Extend `@media (prefers-reduced-motion: reduce)` (`app/ballistics.css:1374`) to disable `.empty-state .crosshair-big svg` animation and sidebar/button transitions.

**Coverage:** CSS-only change (plus optional `<colgroup>` in `app/index.html`). Existing JS coverage stays at 100/100/100/100; add a lightweight regex check in `tests/` (or verify in PR) that `transition: all` count in `app/ballistics.css` is `0`.

**Acceptance:**

- `grep -c 'transition: all' app/ballistics.css` returns `0`.
- DevTools Rendering → "Paint flashing" shows scrolling `.chart-container` and toggling `.bullet-card` no longer flashes the full viewport or sibling cards.
- Mobile (≤500 px) scrolling through chart panels shows no scrollbar jump as off-screen panels enter view.
- `prefers-reduced-motion: reduce` stops the empty-state SVG spin animation.
- `npm test` passes at 100/100/100/100.

---

## Sprint 13 — Deep Performance Optimization

**Sprint Goal:** Unlock true Chart.js tree-shaking (−70–90 kB from `vendor-*.js`), cut critical-path initial entry JS by ~35% (strip unused catalog metadata + code-split Tools, CSV drag parser, and Export/Import), eliminate worker structured-clone stalls via zero-copy Transferable `Float64Array` buffers, accelerate `solveBC` and the RK4 inner loop by another 3–5× / 15–25%, remove O(N) sidebar/crosshair DOM overhead, eliminate dead/duplicate font assets & font-swap CLS, minify HTML/SW/CSS natively in Vite 8, and remove duplicate `npm ci` + `npm run build` from CI Pages deploys.

**Measured post-Sprint-12 baseline (`main` @ `799e10c`):**
- `dist/assets/vendor-*.js`: **204,706 B (204.70 kB)** — still bundles 13+ unused Chart.js controllers/scales/plugins (`BarController`, `BubbleController`, `CategoryScale`, `DoughnutController`, `Filler`, `LogarithmicScale`, `PieController`, `PolarAreaController`, `RadarController`, `RadialLinearScale`, `ScatterController`, `SubTitle`, `TimeScale`) because `import('chart.js')` is a dynamic namespace import.
- `dist/assets/index-*.js`: **84,560 B (84.56 kB)** — includes 14,983 B of `virtual:bullet-catalog` (of which 7,234 B are unread `description`/`caliber` strings), eager `app/tools.js` (15,397 B source), eager `app/drag-csv.js` (3,078 B source), and eager export/import handlers (~8.5 kB source).
- `dist/index.html`: **24,366 B** (5,386 B / 22.1% comments and indentation whitespace).
- `dist/assets/index-*.css`: **24,540 B** (includes 3 duplicate Orbitron `@font-face` blocks, 1 unused `rajdhani-700` `@font-face` block, and dead `.retry-btn` rules).
- `dist/sw.js`: **5,573 B** (unminified copy of `app/sw.js` with comments and whitespace).
- `app/fonts/`: **95,296 B** across 7 files (`orbitron-{400,700,900}.woff2` are 3 byte-identical 11,800 B copies of the same variable font; `rajdhani-700.woff2` is 15,688 B and renders zero glyphs in its `unicode-range`).
- Worker transport: `engine.worker.ts` structured-clones up to 5,001 `TrajectoryPoint` objects per bullet (25,005 objects for 5 bullets at 5 000 m / 1 m step) plus echoes `bullet` and `params`.
- `solveBC`: runs 18 fixed pure-bisection iterations, each calling `findZeroAngleFps` cold over `[-0.05, 0.05]`.
- CI deploy (`push` to `main`): `pages-build` spins up a second runner and repeats `npm ci` + `npm run build` after `frontend-build` already built `dist/`.

**Merge & parallelization plan:**
- **Track A (Bundle & Code-Splitting — stacked):** `PERF-26 → PERF-27 → PERF-28` (all touch `app/ballistics.js` / `vite.config.js` bundle boundaries; merge in sequence).
- **Track B (Physics Engine & Zero-Copy Worker — stacked):** `PERF-29 → PERF-30` (touch `app/physics/*`; can run in parallel with Track A).
- **Track C (UI Runtime, Viewport-Aware Crosshair & DOM — stacked):** `PERF-31 → PERF-32` (touch `app/ballistics.js` runtime hot paths; stack cleanly after Track A or rebase onto `main`).
- **Track D (Fonts, Build Pipeline & CI — independent/stacked):** `PERF-33 → PERF-34 → PERF-35` (fonts/CSS/HTML, Vite config & minification, CI deploy pipeline).

---

### ~~PERF-26 · Tree-shake Chart.js via static named-import lazy wrapper (`app/chart-loader.js`) · FE · Size XS~~ ✅ Done (PR #160)

`PERF-21` removed `CategoryScale` from `Chart.register(...)`, yet `dist/assets/vendor-ClZs5zoC.js` stayed **204,706 bytes (204.70 kB)**. Because `_loadChart()` (`app/ballistics.js:111-125`) calls `import('chart.js')` directly — a dynamic namespace import — Rolldown must preserve every export of the `chart.js` barrel. Verified via grep on `dist/assets/vendor-*.js`, at least 13 unused controllers, scales, and plugins (`BarController`, `BubbleController`, `CategoryScale`, `DoughnutController`, `Filler`, `LogarithmicScale`, `PieController`, `PolarAreaController`, `RadarController`, `RadialLinearScale`, `ScatterController`, `SubTitle`, `TimeScale`) are still shipped on first Compute.

**Work items:**

1. Create `app/chart-loader.js` containing only static named re-exports of the 8 symbols actually used by the app:
   ```js
   export {
     Chart,
     LineController,
     LineElement,
     PointElement,
     LinearScale,
     Decimation,
     Tooltip,
     Legend,
   } from 'chart.js';
   ```
2. Update `_loadChart()` in `app/ballistics.js:113` to call `import('./chart-loader.js')` instead of `import('chart.js')`, preserving `mod.Chart.register(...)`, promise memoization, rejection eviction, and `_warmChart()` overlap.
3. Verify `vite.config.js` `codeSplitting.groups` still places `chart.js` + `@kurkle` in the lazy `vendor-*.js` chunk (not pulled into `index-*.js`) and that `sw.js` precache still excludes `vendor-*.js`.
4. Add a build-verification check (or test against built `dist/` / PR check) confirming none of `BarController`, `PieController`, `DoughnutController`, `CategoryScale`, `TimeScale`, or `RadarController` remain in `dist/assets/vendor-*.js`, and record exact before/after byte sizes in the PR description.

**Coverage:** 100% Jest (`tests/ballistics.test.js` + `tests/__mocks__/chart.js`). Update any Jest mock/spy targeting `import('chart.js')` to work seamlessly through `app/chart-loader.js` (`moduleNameMapper` still maps `^chart\.js$` to `tests/__mocks__/chart.js`). Note: pure re-export files have 0 executable statements; if any helper logic is placed in `app/chart-loader.js`, add it to `package.json` `collectCoverageFrom` at 100%.

**Acceptance:**

- `dist/assets/vendor-*.js` shrinks by ≥30% (from 204.70 kB to ≤140 kB raw).
- Zero unused Chart.js controllers/scales (`BarController`, `PieController`, `DoughnutController`, `CategoryScale`, `TimeScale`, `RadarController`) appear in `dist/assets/vendor-*.js`.
- `vendor-*.js` remains lazy-loaded (not modulepreloaded in `dist/index.html` and not precached in `dist/sw.js`).
- `npm test` passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~PERF-27 · Strip unread catalog prose from `virtual:bullet-catalog` & prune dead chart config code · FE · Size XS~~ ✅ Done (PR #161)

`virtual:bullet-catalog` (`vite.config.js:45-62`) embeds all 37 rounds from `app/data/bullets.yaml` into the initial `dist/assets/index-*.js` entry bundle (**14,983 bytes**). Audit of `app/*.js`, `app/physics/*.ts`, and `app/index.html` confirms **zero runtime reads** of `.description` (37 entries = **6,350 bytes**) and **zero runtime reads** of `.caliber` (37 entries = **884 bytes**) — **7,234 bytes (48.3%)** of the bundled catalog is dead payload downloaded and parsed before first paint. Additionally, `buildChartConfig()` (`app/ballistics.js:976-987`) builds an unused local `annotations = { refLine: ... }` object (leftover from `chartjs-plugin-annotation`), and `velocityChart` (`app/ballistics.js:1179`) passes an unused `refLine` property.

**Work items:**

1. In `vite.config.js` `bulletCatalogPlugin()`, project each entry of `data.app.bullets` to only the 8 runtime-consumed fields (`id`, `name`, `bulletWeightGrams`, `muzzleVelocityMps`, `ballisticCoefficient`, `bulletDiameterMm`, `muzzleEnergyJoules`, `hexColor`), omitting `description` and `caliber` from the emitted virtual module while leaving `app/data/bullets.yaml` untouched as documentation.
2. In `app/physics/types.ts:21`, change `readonly caliber: string` to `readonly caliber?: string` (matching `description?: string` on line 27). Keep `caliber: 'Custom'` in `app/custom-bullets.js:317` so `tests/custom-bullets.test.js:744` stays unchanged.
3. Remove the dead `annotations` / `def.refLine` block in `buildChartConfig()` (`app/ballistics.js:976-987`), remove the unused `refLine` property on `velocityChart` (`app/ballistics.js:1179`), and remove/update the dead-code coverage tests at `tests/ballistics.test.js:881-968`.
4. Verify `dist/assets/index-*.js` contains zero `description:` keys and record before/after entry-chunk byte size in the PR description.

**Coverage:** 100% Jest. Add a unit check (e.g. in a lightweight Vite plugin test or `tests/`) verifying the catalog projection preserves all 8 required physics/UI fields for every round in `app/data/bullets.yaml` and strips `description` and `caliber`.

**Acceptance:**

- `dist/assets/index-*.js` shrinks by ≥7.0 kB (from 84.56 kB to ≤77.5 kB).
- `grep -c 'description:' dist/assets/index-*.js` returns `0`.
- All 37 built-in bullets render and simulate identically; `tests/fixtures/spa1-golden.json` passes unchanged.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-26.

---

### ~~PERF-28 · Lazy-load secondary feature modules (`tools.js`, `drag-csv.js`, extracted `io.js`) out of initial entry bundle · FE · Size M~~ ✅ Done (PR #162)

Even after `PERF-27`, `app/ballistics.js:1-13` eagerly statically imports modules that are hidden or unused on initial page load:
- `app/tools.js` (**15,397 B** source) — only used when the user opens the hidden **Tools** tab (`#toolsPanel`), yet initialized eagerly inside `init()` (`app/ballistics.js:1926-1928`).
- `app/drag-csv.js` (**3,078 B** source) — only used when the user uploads a custom drag-curve CSV (`#dragTableFile` `change` event at `app/ballistics.js:1966`).
- Export / Import handlers (`_downloadBlob`, `csvCell`, `exportTrajectoryCSV`, `exportCSV`, `exportJSON`, `importResultsFromFile`, `exportMarkdown`, `exportPNG` at `app/ballistics.js:61-65, 395-615`, ~230 lines / ~8.5 kB source) — only executed on user Export/Import clicks.

**Work items:**

1. Extract the pure/self-contained export & import routines into a new `app/io.js` module (accepting dependencies such as `computeAdjustments`, `escapeHtml`, `HEX_COLOR_RE`, `onError`, `onImported` as clean parameters so there are zero import cycles with `app/ballistics.js`).
2. Add memoized lazy loaders `_loadIo()`, `_loadTools()`, and `_loadDragCsv()` in `app/ballistics.js` (each clearing its cached promise on rejection so transient offline failures can retry, matching `_loadChart()`).
3. Remove the eager static imports of `tools.js` and `drag-csv.js` from `app/ballistics.js:1,5`:
   - Wire `#dragTableFile` `change` handler to `await _loadDragCsv()` before calling `parseDragCsv(...)`.
   - Defer `initTools()`, `initDopeCard(simulateAsync)`, and `initBcSolver(simulateAsync, solveBCAsync)` until the first time the Tools tab activates (`switchTab('tools', ...)`, initializing once via `_toolsInitialized` guard and immediately flushing `renderDopeCard` when `_dopeDirty` is true). If `location.search` already contains `dopeDistances=`, preserve URL restoration when Tools initializes.
   - Wire export/import button handlers and the thin `app/ballistics.js` wrapper exports (`exportTrajectoryCSV`, `exportCSV`, `exportJSON`, `exportMarkdown`, `exportPNG`, `importResultsFromFile`) to delegate lazily to `_loadIo()`. Update synchronous call sites in `tests/ballistics.test.js:2185-2300` to `await` the async wrappers, and add dedicated unit tests for `app/io.js` in `tests/io.test.js`.
4. Add `app/io.js` to `package.json` `collectCoverageFrom`. Keep the small lazy feature chunks (`tools-*.js`, `io-*.js`, `drag-csv-*.js`) in `dist/sw.js` post-`load` precache so offline PWA support for Tools/Export stays 100% intact without impacting FCP/LCP/TTI (since SW install is deferred past `window.load` by `PERF-24`).

**Coverage:** 100% Jest across `app/ballistics.js`, `app/io.js`, `app/tools.js`, and `app/drag-csv.js`. Tests: (a) initial `init()` does not initialize Tools or parse CSV; (b) first `switchTab('tools', ...)` loads and initializes Tools once and renders dirty DOPE data; (c) failed dynamic import resets loader promise and recovers on retry; (d) CSV/JSON/Markdown/PNG export and JSON import sanitization paths retain 100% branch coverage in `tests/io.test.js` and `tests/ballistics.test.js`.

**Acceptance:**

- `dist/assets/index-*.js` shrinks to ≤60 kB (down from 84.56 kB baseline — ≥28% reduction in critical-path entry JS).
- Vite emits separate lazy chunks for `tools`, `io`, and `drag-csv` that are **not** `<link rel="modulepreload">`ed in `dist/index.html`.
- Initial page load (Charts tab) downloads and evaluates zero bytes of `tools`, `io`, or `drag-csv`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-27.

---

### ~~PERF-29 · Zero-copy Transferable `Float64Array` worker protocol for trajectory results · FE · Size M~~ ✅ Done (PR #163)

`app/physics/engine.worker.ts:52-53` posts `{ id, result }` across the Web Worker boundary via structured clone. At fine step sizes (`maxRangeMeters: 5000, stepMeters: 1`), a single bullet produces **5,001 `TrajectoryPoint` objects** (25,005 objects / ~200,000 named properties for 5 bullets), causing noticeable structured-clone serialization stalls on the worker and polymorphic deserialization GC pauses on the main thread. In addition, the worker echoes back copies of `bullet` and `params` that the main thread already holds in memory.

**Work items:**

1. Create `app/physics/packed-points.ts` (added to `package.json` `collectCoverageFrom`):
   - Define `export const POINT_STRIDE = 8;` laying out `[rangeMeters, dropCm, velocityMps, energyJoules, windDriftCm, timeOfFlightSec, spinDriftCm, coriolisDeflectionCm]` per point inside a flat `Float64Array` (storing `NaN` in slot 7 when `coriolisDeflectionCm` is absent).
   - Export `packPoints(points: readonly TrajectoryPoint[]): { buffer: Float64Array; hasCoriolis: boolean }` and `unpackPoints(buffer: Float64Array, hasCoriolis: boolean): TrajectoryPoint[]` (pre-allocating `new Array(count)` and writing monomorphic object literals — omitting `coriolisDeflectionCm` when `!hasCoriolis` or `Number.isNaN(cor)` so output is structurally and bit-identically equal to `simulate()`).
2. Update `app/physics/engine.worker.ts` to pack `result.points` via `packPoints(result.points)`, omit echoing `bullet` and `request`, and transfer ownership zero-copy with `self.postMessage(response, [buffer.buffer])`.
3. Update `app/physics/engine-async.ts` to store `{ bullet, params }` on the pending simulation task, reconstruct `TrajectoryResult` on worker response by re-attaching the caller's exact `bullet` and `params` references plus `unpackPoints(evt.data.pointsBuffer, evt.data.hasCoriolis)`, and keep the LRU cache storing the reconstructed `TrajectoryResult`.
4. Benchmark 5-bullet, 5 000 m, 1 m-step (25 005 points) worker transfer & unpack latency before and after in the PR description.

**Coverage:** 100% Jest (`tests/physics/packed-points.test.ts` + updated `tests/physics/engine-async.test.ts`). Tests: (a) `packPoints` / `unpackPoints` round-trips empty, standard (no Coriolis), Coriolis-enabled, and mixed/negative-zero points identically; (b) `engine.worker.ts` passes `[buffer.buffer]` in the `postMessage` transfer list and does not echo `bullet`/`request`; (c) `simulateAsync` returns the caller's exact `bullet` and `params` references (`toBe`) and identical `points` array.

**Acceptance:**

- `engine.worker.ts` transfers `Float64Array.buffer` in the `postMessage` transfer list (zero-copy handoff) and stops echoing `bullet` and `params`.
- `unpackPoints(packPoints(result.points))` matches every case in `tests/fixtures/spa1-golden.json` bit-identically (including exact key presence/absence for `coriolisDeflectionCm`).
- 5-bullet, 5 000 m, 1 m-step worker round-trip overhead drops by ≥50%.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~PERF-30 · Safeguarded secant + warm-bracket `solveBC` & hoisted branchless RK4 inner loop · FE · Size S~~ ✅ Done (PR #164)

Two CPU hot paths remain in `app/physics/engine.ts`:
1. `solveBC()` (`app/physics/engine.ts:549-577`) still uses **pure bisection** (`hi - lo > 1e-5` over `[0.001, 1.5]`), unconditionally running **18 full trajectory integrations** (`evalDropCmAtRange`), and every call to `evalDropCmAtRange` (`app/physics/engine.ts:491`) invokes `findZeroAngleFps` cold over `[-0.05, 0.05]` (~8 zero-angle passes × 18 = ~144 zero-range RK4 passes + 18 full-range passes per BC solve).
2. Inside the RK4 inner loops (`evalHeightAtZero:267-300`, `integrateTrajectoryFps:360-422`, `evalDropCmAtRange:501-537`), each of the 4 RK4 stages calls `findBracket(v, ct, idx)` followed immediately by `evalCompiledDrag(v, ct, idx)`, running duplicate boundary checks (`v <= ct.v[0]` and `v >= ct.v[ct.last]` checked **8 times per step** instead of 4) plus repeated property lookups (`ct.v`, `ct.f`, `ct.dv`, `ct.df`, `ct.last`) on every stage.

**Work items:**

1. In `solveBC()` (`app/physics/engine.ts:569-576`), replace pure bisection with **safeguarded secant + bisection fallback** (evaluating bracket endpoints `lo = 0.001, hi = 1.5`, falling back to `(lo + hi) / 2` whenever the secant estimate exits `(lo + 0.05 * span, hi - 0.05 * span)` or denominator is zero, and terminating once `Math.abs(drop - measuredDropCm) <= 1e-3` or `hi - lo <= 1e-5`), cutting typical BC iterations from 18 down to ~5–7.
2. Add an optional `hintAngle?: number` parameter to `findZeroAngleFps` (defaulting to cold `[-0.05, 0.05]` so existing callers/tests are unchanged): when provided by `evalDropCmAtRange` from the previous BC candidate's converged angle, probe a tight bracket `[hint - 0.002, hint + 0.002]` first and fall back to `[-0.05, 0.05]` only if the root is not bracketed, cutting inner zero-finder passes per BC step by ~2×.
3. In `evalHeightAtZero`, `integrateTrajectoryFps`, and `evalDropCmAtRange`, hoist `vArr = ct.v`, `fArr = ct.f`, `dvArr = ct.dv`, `dfArr = ct.df`, `last = ct.last`, `vMin = vArr[0]!`, `vMax = vArr[last]!`, `fMin = fArr[0]!`, `fMax = fArr[last]!` into loop-invariant locals and fuse bracket advance + piecewise linear interpolation into a single bounds-checked step per RK4 stage — preserving the **exact** IEEE-754 arithmetic order `fArr[idx - 1]! + ((v - vArr[idx - 1]!) / dvArr[idx]!) * dfArr[idx]!` and `-(vx / vel) * d` so `tests/fixtures/spa1-golden.json` remains 100% bit-identical. Keep exported `findBracket` and `evalCompiledDrag` intact for unit tests.
4. Record median wall time before and after for (a) `solveBC` (`.308 Win 168gr`, 500 m & 1 000 m) and (b) 5-bullet, 2 000 m, 1 m-step `simulate()` in the PR description.

**Coverage:** 100% Jest (`tests/physics-engine.test.js`). Tests: (a) `solveBC` matches known G1 BCs to within `±0.0002` across `.223`, `.308`, `.338 Lapua`, edge clamps (out-of-bracket drop returning clamped bound or `null`), and bisection-fallback branch; (b) `findZeroAngleFps` warm-hint hit and wide-bracket fallback branches are both covered; (c) `tests/fixtures/spa1-golden.json` passes **without** regeneration.

**Acceptance:**

- `solveBC` wall time drops by ≥3× (typical convergence in ≤8 BC iterations vs. 18).
- 5-bullet, 2 000 m, 1 m-step `simulate()` median wall time improves by ≥15% on top of `PERF-15`/`PERF-16`.
- `tests/fixtures/spa1-golden.json` passes bit-identically without regeneration.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-29.

---

### ~~PERF-31 · Sidebar event delegation, O(1) bullet Map lookup, targeted single-card toggle & single-pass boot render · FE · Size S~~ ✅ Done (PR #165)

Four unnecessary `O(N)` DOM and JS loops remain in the sidebar and lookup paths of `app/ballistics.js`:
1. `renderBulletList()` (`app/ballistics.js:218-260`) runs 37 `document.getElementById('card-' + b.id)` queries and registers **74 individual `click`/`keydown` closures** on every render.
2. `init()` (`app/ballistics.js:1787-1814`) calls `renderBulletList()` while `selectedIds` is still empty, then 27 lines later calls `updateBulletCards()`, touching all 37 card DOM nodes a second time on page boot.
3. `toggleBullet(id)` (`app/ballistics.js:262-269`) invokes `updateBulletCards()` (`app/ballistics.js:271-285`), scanning and mutating **all 37+ cards** via 37+ `getElementById` calls whenever a user toggles **1** bullet.
4. `computeClientSide()` (`app/ballistics.js:208`) and `runSweep()` (`app/ballistics.js:1522`) perform linear `bullets.find(b => b.id === id)` scans on every dispatch.

**Work items:**

1. Add a module-level `_bulletById = new Map()` index maintained by a single `_setBullets(list)` helper (used everywhere `bullets` is assigned, plus `_resetState()`), and replace `bullets.find(b => b.id === id)` in `computeClientSide` and `runSweep` with `_bulletById.get(id)`.
2. Emit `data-bullet-id="${escapeHtml(b.id)}"` and conditional `active` class directly on built-in `.bullet-card` elements in `renderBulletList()`, and wire **one** delegated `click` + **one** delegated `keydown` (`Enter` / `' '`) listener on `#bulletList` in `init()` (with `{ signal }`, ignoring clicks inside `.bullet-card-actions` or custom bullet buttons so custom Edit/Delete behavior is unchanged). Remove the 74 per-card `addEventListener` calls in `renderBulletList()`.
3. In `init()`, restore `selectedIds` from URL/prefs **before** calling `renderBulletList()` so initial markup already reflects active cards in a single DOM write pass (skipping the redundant full-list `updateBulletCards()` loop on startup; keep `syncSelectAllCheckbox()` and `syncRunButton()`).
4. Add `_syncSingleBulletCard(id)` and call it from `toggleBullet(id)` instead of scanning all 37+ cards via `updateBulletCards()` (keep `updateBulletCards()` for bulk operations such as `selectAllBullets` and custom-bullet mutations).

**Coverage:** 100% Jest (`tests/ballistics.test.js`). Tests: (a) clicking and pressing Enter/Space on delegated built-in cards toggles selection; (b) clicks inside `.bullet-card-actions` do not toggle the card; (c) `toggleBullet` updates only the target card's `active` class and `aria-pressed` attribute without querying sibling cards; (d) `init()` renders selected cards `.active` in one pass; (e) `_bulletById` stays synced after `_setBullets` and custom bullet add/delete.

**Acceptance:**

- `renderBulletList()` attaches 0 per-card listeners for built-in bullets (only 2 delegated listeners on `#bulletList`).
- Toggling a bullet mutates 1 `.bullet-card` node instead of 37+.
- Page boot renders `#bulletList` with initial `.active` state in a single pass.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-28 (or rebase cleanly on `app/ballistics.js`).

---

### ~~PERF-32 · Viewport-aware crosshair redraws (`IntersectionObserver` + `chart.draw()`), cached readout cells & sweep chart reuse · FE · Size S~~ ✅ Done (PR #166)

Three rendering hot spots remain after `PERF-20` and `PERF-21`:
1. In `scheduleCrosshairSync` (`app/ballistics.js:878-880`), every crosshair index change invokes `c.update('none')` on **all 4 sibling Chart.js instances**, running Chart.js's full `update()` pipeline (datasets, scales, layout) even though only `crosshairPlugin.afterDraw`'s vertical dashed line changed — AND redrawing charts that are scrolled completely off-screen!
2. `updateReadout()` (`app/ballistics.js:818-850`) rebuilds and re-parses the entire `#readoutBody.innerHTML` HTML string on every hovered range index, creating steady DOM/GC churn during fast scrubbing.
3. `renderSweepCharts()` (`app/ballistics.js:1558-1619`) still tears down and reconstructs all 3 Chart.js instances (`cc.innerHTML = ''` + `c.destroy()` + `new Chart(...)`) every time the user switches sweep parameter (`wind` / `altitude` / `temperature`).

**Work items:**

1. Maintain a single `IntersectionObserver` (`_chartObserver`) tracking currently visible chart IDs in `_visibleChartIds` (gracefully treating all charts as visible when `IntersectionObserver` is unavailable, and disconnecting/clearing on teardown and `_resetState()`). Track skipped off-screen charts in `_dirtyCrosshairCharts`; when a dirty chart scrolls into view, redraw it immediately.
2. In `scheduleCrosshairSync`, redraw only visible sibling charts using lightweight `c.draw()` (which invokes canvas redraw + `afterDraw` plugins without recalculating datasets, scales, or layout; fall back to `c.update('none')` if `typeof c.draw !== 'function'` for mock safety). Add `_mockDraw` / `draw` to `tests/__mocks__/chart.js`.
3. Cache `#readoutBody` `<tr>` / `<td>` element references per active `results` identity (invalidated in `renderResults` / `_resetState`): on subsequent `updateReadout()` calls for the same result set, update only `.textContent` on existing cells instead of re-parsing `tbody.innerHTML`.
4. Extend `PERF-21`'s in-place instance reuse to `renderSweepCharts()` (`SWEEP_CHART_IDS = ['sweepDropChart', 'sweepWindChart', 'sweepVelChart']`): when all 3 sweep charts already exist, update subtitles, `data.datasets`, `_chartMeta` references, and `options.animation` in place instead of destroying and recreating the canvases.

**Coverage:** 100% Jest (`tests/ballistics.test.js`). Tests: (a) off-screen sibling charts are skipped during `scheduleCrosshairSync` and drawn when `IntersectionObserver` marks them intersecting; (b) visible sibling charts call `draw()` instead of `update('none')`; (c) fallback path when `IntersectionObserver` is unavailable redraws all sibling charts; (d) consecutive `updateReadout` calls on the same `results` reuse existing `<tr>` nodes without replacing `tbody.innerHTML`; (e) consecutive `renderSweepCharts` calls reuse existing Chart instances (`destroy` called 0 times, `update` called once per sweep chart).

**Acceptance:**

- Hovering across Chart 1 while Charts 3–5 are below the fold invokes `draw()` only on visible sibling charts (0 `update('none')` calls during scrub).
- Zero `#readoutBody.innerHTML` reparses occur after the first hover frame of a simulation result.
- Switching Sweep parameter (`wind` → `altitude` → `temperature`) reuses all 3 sweep Chart instances with zero canvas reallocations.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-31.

---

### ~~PERF-33 · Font deduplication, dead weight removal (`rajdhani-700`) & metric-matched fallback fonts for 0.000 CLS · FE · Size XS~~ ✅ Done (PR #167)

Audit of `app/fonts/`, `app/ballistics.css`, and `app/index.html` revealed three concrete font wastes:
1. `app/fonts/orbitron-400.woff2`, `orbitron-700.woff2`, and `orbitron-900.woff2` are **3 byte-for-byte identical copies** (11,800 B each, SHA-256 `c25a9f9da5d9f3db...`) of the Orbitron variable font, emitting 3 redundant `@font-face` blocks in `dist/assets/index-*.css`.
2. `app/fonts/rajdhani-700.woff2` (**15,688 bytes**) never renders a single glyph: the only non-Orbitron `font-weight: 700` rule in all of `app/ballistics.css` is `.bullet-card.active .check::after { content: '✓'; font-weight: 700; }` (line 340), and `✓` (U+2713) is outside `rajdhani-700.woff2`'s `unicode-range`! Yet it ships in `dist/assets/` and is eagerly precached by `dist/sw.js`.
3. `rajdhani-600.woff2` (15,732 B) is used by all 37 above-the-fold `.bullet-name` cards (`app/ballistics.css:343-350`) but is not preloaded in `app/index.html:17-19`, and none of the 3 webfont families declare metric-adjusted fallback `@font-face` descriptors (`size-adjust`, `ascent-override`, `descent-override`, `line-gap-override`) to prevent CLS during `font-display: swap`.

**Work items:**

1. Replace the 3 identical `orbitron-{400,700,900}.woff2` files in `app/fonts/` with a single `app/fonts/orbitron.woff2` (11,800 B), collapse `app/ballistics.css:8-37` into one variable `@font-face` declaring `font-weight: 400 900;`, and update `app/index.html` to preload `/fonts/orbitron.woff2`.
2. Delete `app/fonts/rajdhani-700.woff2` (−15,688 B from `dist/` and SW precache), remove its `@font-face` block (`app/ballistics.css:60-69`), and change `.bullet-card.active .check::after` (`app/ballistics.css:340`) to `font-weight: 600;` (or `font-family: system-ui, sans-serif;`).
3. Add `<link rel="preload" href="/fonts/rajdhani-600.woff2" as="font" type="font/woff2" crossorigin>` in `app/index.html` so above-the-fold bullet card names paint without a late font fetch.
4. Add metric-matched fallback `@font-face` declarations (`'Rajdhani Fallback'`, `'Orbitron Fallback'`, `'Share Tech Mono Fallback'` using `local(...)` + measured `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override`) in `app/ballistics.css` and insert them before `sans-serif`/`monospace` in font-family stacks.
5. Update `tests/fonts.test.js` (to support variable weight ranges like `400 900` and allow `local()` fallback `@font-face` blocks) and `tests/index-html.test.js` (`REQUIRED_PRELOADS`).

**Coverage:** 100% Jest (`tests/fonts.test.js`, `tests/index-html.test.js`, `tests/css-perf.test.js`). Add an assertion in `tests/fonts.test.js` verifying no two `.woff2` files in `app/fonts/` have identical SHA-256 hashes.

**Acceptance:**

- `app/fonts/` drops from 7 files (95.3 kB) to 4 unique files (56.0 kB — −39.3 kB); `dist/assets/` & `dist/sw.js` precache drop `rajdhani-700-*.woff2` (−15.7 kB).
- `dist/assets/index-*.css` contains 4 webfont `@font-face` blocks (down from 7) plus metric-matched fallback blocks.
- Lighthouse CLS on throttled cold load is `0.000`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~PERF-34 · Build pipeline optimization: native ESM `vite.config.mjs`, HTML/SW minification & Lightning CSS · FE / DevOps · Size S~~ ✅ Done (PR #168)

Four build-output and build-speed inefficiencies remain in `vite.config.js`:
1. `vite.config.js` uses ESM `import`/`export` without `"type": "module"` in `package.json`, forcing Vite 8 to log an `ESM syntax in a file loaded as CommonJS` warning and bundle the config via CJS fallback on every run.
2. `dist/index.html` is **24,366 bytes** unminified — containing HTML comments and **5,386 bytes (22.1%)** of indentation/inter-tag whitespace shipped on every cold navigation.
3. `dist/sw.js` is **5,573 bytes** unminified because `serviceWorkerPlugin()` copies `app/sw.js` verbatim with comments and whitespace.
4. Vite 8 already includes `lightningcss` (`^1.33.0`) and `rolldown` (`~1.2.18`), yet CSS uses the legacy minifier and `app/ballistics.css` still retains dead `.retry-btn` rules left over from the deleted Java backend.

**Work items:**

1. Rename `vite.config.js` → `vite.config.mjs` and update `.github/workflows/ci.yml:36` `paths-filter` to watch `'vite.config.mjs'`, eliminating the Vite CJS-fallback warning and speeding up build startup.
2. Add a zero-dependency `htmlMinifyPlugin()` in `vite.config.mjs` (`transformIndexHtml` with `enforce: 'post'`) that strips `<!-- ... -->` comments and collapses inter-tag whitespace/indentation while preserving `<script>`, `<style>`, `<pre>`, `<textarea>`, and attribute spacing.
3. Inside `serviceWorkerPlugin()`, minify the emitted `dist/sw.js` deterministically using Vite 8's built-in Oxc/Rolldown minifier (verify exact Vite 8 API such as `transformWithOxc` / `rolldown` — zero new npm dependencies!) while preserving `CACHE_VERSION`, `STATIC_ASSETS_TO_PRECACHE`, and ES module exports.
4. Enable `css: { transformer: 'lightningcss' }` and `build: { cssMinify: 'lightningcss' }` in `vite.config.mjs` (verifying `dist/assets/index-*.css` renders identically and shrinks or matches size) and remove dead `.retry-btn` CSS rules from `app/ballistics.css`.
5. Record exact before/after sizes of `dist/index.html`, `dist/sw.js`, and `dist/assets/index-*.css`, plus verify two back-to-back builds emit byte-identical `dist/sw.js` and `dist/index.html`, in the PR description.

**Coverage:** 100% Jest (add/update `tests/css-perf.test.js` or build check if appropriate; no runtime JS changes in `app/`).

**Acceptance:**

- `npm run build` outputs zero `ESM syntax in a file loaded as CommonJS` warnings.
- `dist/index.html` shrinks from 24.37 kB to ≤19.5 kB (−20%+).
- `dist/sw.js` shrinks from 5.57 kB to ≤3.5 kB (−35%+), and two consecutive builds produce byte-identical `dist/sw.js`.
- `.retry-btn` is removed from `app/ballistics.css`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** PERF-33.

---

### ~~PERF-35 · Eliminate duplicate `npm ci` + `npm run build` in CI GitHub Pages deploy pipeline · DevSecOps / CI · Size XS~~ ✅ Done (PR #169)

On every push to `main`, `.github/workflows/ci.yml:188-228` runs `pages-build` (`needs: [frontend-build]`), which boots a brand-new `ubuntu-24.04` runner and repeats `actions/checkout`, `actions/setup-node`, `~/.npm` cache restore, `npm ci`, and `npm run build` solely to upload `dist/` via `actions/upload-pages-artifact` — even though `frontend-build` (which has the exact same unprivileged `contents: read` permissions) just completed `npm run build` and `npm test -- --ci` seconds earlier.

**Work items:**

1. Check GitHub branch protection rules first (via `gh api`) to confirm whether `Pages Build` is a required status check:
   - **Preferred (when `Pages Build` is not a required status check):** Move `actions/configure-pages` and `actions/upload-pages-artifact` (`path: dist`) to the end of `frontend-build` (after `npm test -- --ci` succeeds), gated on `if: github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.changes.outputs.frontend == 'true'`. Remove the redundant `pages-build` job and update `deploy` to `needs: [changes, frontend-build, codeql, trivy]` with `if: github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.changes.outputs.frontend == 'true'` so non-frontend pushes to `main` never fail looking for a missing Pages artifact.
   - **Fallback (if `Pages Build` must remain as a named job):** Upload `dist/` from `frontend-build` on `main` pushes via `actions/upload-artifact` and have `pages-build` download `dist/` directly and run only `configure-pages` + `upload-pages-artifact` (zero `checkout`, `setup-node`, `npm ci`, or `npm run build`).
2. Keep the privileged `deploy` job strictly isolated (`pages: write`, `id-token: write`, `environment: github-pages`), preserving the existing least-privilege security boundary.
3. Record end-to-end push-to-`main` workflow wall-clock time before and after in the PR description.

**Coverage:** CI workflow-only change; verify workflow YAML validity and that PR checks (`changes`, `frontend-build`, `codeql`, `trivy`) and `main` deploy run cleanly on GitHub Actions.

**Acceptance:**

- Pushing to `main` runs `npm ci` and `npm run build` **once** (inside `frontend-build`) instead of twice.
- Privileged `deploy` job remains isolated with `pages: write` and `id-token: write` and still gates on `frontend-build`, `codeql`, and `trivy`.
- Non-frontend pushes to `main` (e.g. `.github/dependabot.yml`) do not fail in `deploy`.
- Merge-to-Pages-live wall time decreases by ≥30 seconds.

**Dependencies:** PERF-34 (so `vite.config.mjs` is already in `paths-filter`).

---


## Sprint 14 — Field-Grade Ballistics, Units, UX & Architecture

**Sprint Goal:** Elevate the ballistics workbench from a metric-only engineering simulator into a complete field-ready ballistic solver and modular codebase — adding real G7 ballistic coefficients for all 37 catalog rounds, station barometric pressure & humidity plus opt-in vertical Coriolis (Eötvös), a global Metric/Imperial unit toggle, field DOPE windage + print layout + MPBR calculator, named rifle profiles & unified custom drag-CSV workflow, capped/searchable/keyboard-accessible sidebar controls with debounced auto-compute, modular decomposition of `app/ballistics.js` with lazy Sweep loading, modernized E2E smoke CI against built `dist/`, and clean `v3.0.0` release hygiene.

Supersedes / closes open Sprint 11 and Icebox items: `REL-1`, `REL-2`, `REL-3`, `REL-4`, `REL-5`, `REL-6`, `REL-7`, `ACC-3`, `UX-7`, `DX-2`, `SEC-3`.

---

### ~~ENH-1 · Built-in G7 ballistic coefficients for all 37 catalog rounds · Physics · Size XS [Must Have]~~ ✅ Done (PR #170)

`app/custom-bullets.js` (`bulletForDragModel`) already supports switching to `bullet.ballisticCoefficientG7` when `dragModel === 'G7'`, and rounds 11–37 in `app/data/bullets.yaml` already annotate their G7 equivalents in comments, yet `ballisticCoefficientG7` is absent from all 37 catalog YAML entries and `catalog-projection.cjs` strips fields outside its explicit projection list. As a result, switching the Drag Model selector to G7 still runs built-in rounds against their G1 BC.

**Work items:**

1. Add `ballisticCoefficientG7` (numeric, verified published G7 BCs where available and conservative boat-tail/flat-base G7 conversions for remaining hunting/pistol/rimfire rounds) to all 37 bullets in `app/data/bullets.yaml`.
2. Add `ballisticCoefficientG7` to `projectBulletCatalog` in `catalog-projection.cjs` and mirror it in `app/physics/types.ts` (`Bullet`), `app/io.js` (`BULLET_NUMERIC_FIELDS`), and `tests/__mocks__/bullet-catalog.js`.
3. Add unit tests verifying every round in `app/data/bullets.yaml` defines `ballisticCoefficientG7 > 0` (`< ballisticCoefficient`), `projectBulletCatalog` preserves `ballisticCoefficientG7`, and `bulletForDragModel(bullet, 'G7')` selects `ballisticCoefficientG7`.

**Coverage:** 100% Jest (`tests/bullet-catalog.test.js`, `tests/custom-bullets.test.js`, `tests/io.test.js`).

**Acceptance:**

- All 37 built-in rounds carry numeric `ballisticCoefficientG7` in `virtual:bullet-catalog` and pass schema/range validation.
- Selecting `dragModel: 'G7'` uses `ballisticCoefficientG7` for built-in rounds while preserving G1 fallback if absent.
- `npm test` passes at 100/100/100/100 and `tests/fixtures/spa1-golden.json` passes untouched.

**Dependencies:** None.

---

### ~~ENH-2 · Station barometric pressure, relative humidity & opt-in vertical Coriolis (Eötvös) · Physics · Size M [Must Have]~~ ✅ Done (PR #180)

External ballistics atmospheric correction currently models only altitude + temperature (`airDensityRatio`), omitting barometric pressure and relative humidity, while Coriolis deflection models horizontal drift (`coriolisDeflectionCm`) without vertical Eötvös deflection (`coriolisVerticalCm`). Care must be taken to keep all 28 existing cases in `tests/fixtures/spa1-golden.json` (including the horizontal Coriolis case) 100% key- and bit-identical.

**Work items:**

1. Extend `app/physics/types.ts`:
   - `TrajectoryParams`: optional `pressureHpa?: number | null` (`[500, 1100]`), `humidityPercent?: number | null` (`[0, 100]`), and `includeEotvos?: boolean | null`.
   - `TrajectoryPoint`: optional `coriolisVerticalCm?: number` (positive = high when firing East; key omitted unless `includeEotvos === true` and both `latitudeDeg` and `azimuthDeg` are set).
2. In `app/physics/engine.ts`:
   - Validate `pressureHpa`, `humidityPercent`, and `includeEotvos`.
   - Keep `airDensityRatio(altFt, tempF)` untouched; add exported `stationAirDensityRatio(altFt, tempF, pressureHpa, humidityPercent)` that delegates verbatim to `airDensityRatio` when both `pressureHpa` and `humidityPercent` are null/undefined, and otherwise computes moist-air density ratio via Tetens vapor pressure relative to ICAO sea-level dry air (`1013.25 hPa`, `15 °C`).
   - Compute opt-in Eötvös vertical deflection `coriolisVerticalCm = round1(EARTH_OMEGA_RADS * cos(lat) * sin(az) * mvMps * t * t * 100) + 0` when `includeEotvos === true` and both `latitudeDeg` and `azimuthDeg` are set.
3. Bump `POINT_STRIDE` in `app/physics/packed-points.ts` from `8` to `9` (`hasEotvos` + slot 8 = `coriolisVerticalCm`), propagate through `app/physics/engine.worker.ts` and `app/physics/engine-async.ts` (including `simulationCacheKey`), add `'coriolisVerticalCm'` to `POINT_NUMERIC_FIELDS` in `app/io.js`, and persist `pressureHpa`, `humidityPercent`, and `includeEotvos` in `app/url-state.js`.

**Coverage:** 100% Jest across `tests/physics-engine.test.js`, `tests/physics/` worker/packed-points tests, `tests/url-state.test.js`, and `tests/io.test.js`.

**Acceptance:**

- All 28 golden fixture cases in `tests/fixtures/spa1-golden.json` pass bit- and key-identically untouched.
- Moist air produces lower air density than dry air; higher station pressure produces higher air density; East azimuth (`90°`) yields positive `coriolisVerticalCm`, West (`270°`) yields negative, North/South yields `0`.
- Transferable stride-9 pack/unpack and URL state round-trips preserve all new fields cleanly.
- `npm test` passes at 100/100/100/100.

**Dependencies:** ENH-1 (stacked cleanly on Track A).

---

### ~~ENH-3 · Global Metric / Imperial unit system (`app/units.js`, `#unitToggle`) · FE · Size M [Must Have]~~ ✅ Done (PR #175)

Long-range shooters frequently work in yards, grains, feet per second, inches, °F, and inHg rather than purely SI metric units. Adding a first-class unit system toggle lets users operate seamlessly in Metric or Imperial across inputs, charts, stat cards, hover readout, data table, DOPE/MPBR tools, exports, and shared URLs while keeping physics engine internals and JSON exports canonical Metric.

**Work items:**

1. Create `app/units.js` (and add to `package.json` `jest.collectCoverageFrom`) exporting `UNIT_LABELS`, `normalizeUnitSystem`, `getUnitSystem`, `toDisplay`, `fromDisplay`, and unit conversion/formatting helpers for range (`m`/`yd`), small distance/drop/wind/spin/Coriolis (`cm`/`in`), velocity (`m/s`/`fps`), wind speed (`km/h`/`mph`), energy (`J`/`ft·lb`), weight (`g`/`gr`), temperature (`°C`/`°F`), sight height (`mm`/`in`), and pressure (`hPa`/`inHg`).
2. Add `<button type="button" id="unitToggle" class="unit-toggle" aria-pressed="false">` in `app/index.html` header next to `#themeToggle`, persist in `localStorage`, and update sidebar labels (`data-unit-kind`) plus converted input values on toggle without drift.
3. Support optional `units` query parameter in `app/url-state.js` (omit when default `'metric'`, serialize `units=imperial` when Imperial).
4. Wire unit-aware axis labels, subtitles, tick formatting, stat cards, hover readout, Data Table headers/cells, Sweep labels, DOPE/MPBR tools, and CSV/Markdown exports across `app/ballistics.js`, `app/prefs.js`, `app/charts.js`, `app/table.js`, `app/sweep.js`, `app/tools.js`, and `app/io.js` (while keeping `exportJSON` canonical Metric for lossless round-trip import).

**Coverage:** 100% Jest (`tests/units.test.js` plus unit tests across `charts`, `table`, `tools`, `io`, `url-state`, `ballistics`).

**Acceptance:**

- Toggling `#unitToggle` converts sidebar inputs, re-renders labels/charts/tables/readout/tools in Imperial (`yd`, `fps`, `in`, `ft·lb`, `mph`, `°F`, `inHg`) and restores cleanly back to Metric.
- URL sharing preserves `units=imperial` while keeping default Metric URLs backward-compatible.
- `npm test` passes at 100/100/100/100.

**Dependencies:** ENH-4, ENH-7 (built after `ENH-4` & modular split in Wave 2).

---

### ~~ENH-4 · Field DOPE windage MOA/MRAD, `@media print` pocket DOPE card (`UX-7`), & MPBR calculator · FE / UX · Size S [Must Have]~~ ✅ Done (PR #174)

The Tools tab DOPE card currently outputs elevation come-ups (MOA↑ / MRAD↑) only and lacks windage holds or a clean printable pocket card (`UX-7`). Hunters and field shooters also rely on Maximum Point-Blank Range (MPBR) for a target vital-zone diameter (`20 cm` / `8 in` default).

**Work items:**

1. Update `_buildDopeTable` in `app/tools.js` to include `Wind MOA` and `Wind MRAD` columns per round whenever non-zero wind drift is present (`Math.atan2(windDriftCm / 100, dist)`), keeping dynamic `colSpan` alignment with optional Coriolis columns.
2. Add `#dopePrintBtn` (`PRINT DOPE`) wired to `window.print()` plus a dedicated `@media print` stylesheet in `app/ballistics.css` hiding chrome/sidebars/tabs/other cards and formatting `#dopeTable` for crisp high-contrast pocket/A5 printing (`UX-7`).
3. Implement `calcMpbr(points, vitalZoneCm = 20)`, `initMpbrTool()`, and `renderMpbrTool(results)` in `app/tools.js` plus the `#mpbrCard` UI (`#mpbrVitalCm`, `#mpbrResults`) in `app/index.html`, hooked into `app/ballistics.js`.

**Coverage:** 100% Jest (`tests/tools.test.js`, `tests/ballistics.test.js`).

**Acceptance:**

- DOPE table includes signed `Wind MOA` and `Wind MRAD` columns when wind drift is non-zero and omits them cleanly in zero-wind runs.
- `@media print` isolates the DOPE card cleanly without nav/sidebar clutter (`UX-7`).
- MPBR calculator computes peak rise, warns if trajectory exceeds `+vitalZoneCm / 2`, and interpolates maximum point-blank range.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (Wave 1 independent track, stacked after ENH-7).

---

### ~~ENH-5 · Named rifle/setup profiles (`DX-2`), atmosphere & Eötvös controls, & unified custom drag-CSV · FE · Size M [Should Have]~~ ✅ Done (PR #176)

URL state allows sharing individual setups (`DX-2`), but users have no in-app way to save, switch, and delete named rifle/load profiles locally. Meanwhile, the new `ENH-2` atmosphere & Eötvös physics parameters need clean sidebar inputs, `#latitudeDeg` still displays an obsolete `"sent with computation requests over HTTPS"` tooltip from the deleted server era, and uploading a custom Mach→Cd drag CSV lives inside the legacy custom accordion rather than `#customBulletForm`.

**Work items:**

1. Create `app/profiles.js` (add to `package.json` `jest.collectCoverageFrom`) providing `loadProfiles`, `saveProfile`, `deleteProfile`, schema validation/sanitization, and `localStorage` persistence (`ballistics_profiles`, cap 20 named profiles).
2. Add `#profileBar` (`#profileSelect`, `#profileNameInput`, `#saveProfileBtn`, `#deleteProfileBtn`) to `app/index.html` sidebar (no `window.prompt`).
3. Add sidebar inputs for `#pressureHpa` (optional; `hPa` / `inHg` unit-aware), `#humidityPercent` (optional `0–100%`), and `#includeEotvos` checkbox ("Vertical Coriolis (Eötvös)"), remove stale HTTPS server wording on `#latitudeDeg`, and display `coriolisVerticalCm` in `app/table.js` and `app/tools.js` DOPE card when active.
4. Add optional Mach→Cd `.csv` input (`#cbDragCsv`) directly inside `#customBulletForm` so custom bullet creation/editing and custom drag-curve selection are unified cleanly with `app/drag-csv.js`.

**Coverage:** 100% Jest (`tests/profiles.test.js`, `tests/ballistics.test.js`, `tests/table.test.js`, `tests/tools.test.js`, `tests/custom-bullets.test.js`).

**Acceptance:**

- Users can save, load, overwrite, and delete named rifle setups across page reloads (`DX-2`).
- Sidebar atmosphere & Eötvös inputs flow end-to-end into physics worker, URL state, Data Table, and DOPE card.
- Stale `"requests over HTTPS"` copy is gone from `app/index.html`.
- `#cbDragCsv` inside `#customBulletForm` attaches validated custom drag CSV curves seamlessly.
- `npm test` passes at 100/100/100/100.

**Dependencies:** ENH-2, ENH-3, ENH-4, ENH-6, ENH-7 (Wave 2).

---

### ~~ENH-6 · Interactive sidebar UX — bullet search, 5-round cap (`REL-7`), roving arrow keys (`REL-6`), & debounced auto-compute · FE / ACC · Size M [Must Have]~~ ✅ Done (PR #172)

Selecting all 37 catalog rounds at once via `#selectAllBullets` causes chart clutter (`REL-7`), browsing 37+ rounds lacks live search filtering, keyboard users lack ArrowDown/ArrowUp roving focus across cards (`REL-6` / `ACC-3`), and users must click Compute repeatedly after minor sidebar tweaks instead of getting debounced live updates.

**Work items:**

1. Remove `#selectAllBullets` from `app/index.html` and `app/ballistics.js` (`REL-7`), and replace with `#bulletSearch` + `#bulletSearchClear`, `#selectedCount` (`N / 5 selected`), and `#clearSelectionBtn` above `#bulletList`.
2. Enforce `MAX_SELECTED_BULLETS = 5`: clamp saved/URL selections to 5, block activating a 6th card while briefly applying `.bullet-card--limit-reached` (`600 ms`) + announcement/toast (`REL-7`).
3. Implement live substring search filtering over `#bulletList` (`name` and `id`) while preserving selected state and showing an empty-filter hint when zero rounds match.
4. Add roving `tabindex` (`0` on active focused card, `-1` on siblings) with `ArrowDown`, `ArrowUp`, `Home`, `End` navigation across visible `.bullet-card` items and `focus` index tracking (`REL-6` / `ACC-3`).
5. Add `#autoComputeToggle` (default checked, persisted via `localStorage`) triggering a `250 ms` debounced `runSimulation()` on parameter input changes or bullet toggles when selected count > 0; clicking `#runBtn` cancels any pending debounce and runs immediately.

**Coverage:** 100% Jest (`tests/ballistics.test.js`).

**Acceptance:**

- `#selectAllBullets` is removed from `app/index.html` and `app/ballistics.js` (`REL-7`).
- Maximum 5 rounds can be active simultaneously; attempting a 6th triggers `.bullet-card--limit-reached` (`REL-7`).
- Arrow keys move focus across `#bulletList` with single roving `tabindex="0"` (`REL-6`).
- Search filters visible rounds cleanly and debounced auto-compute refreshes charts automatically when enabled.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (Wave 1 Track C).

---

### ~~ENH-7 · Decompose `app/ballistics.js` monolith into `prefs`, `charts`, `table` & lazy `sweep` · FE / Architecture · Size M [Should Have]~~ ✅ Done (PR #173)

`app/ballistics.js` has grown to ~2,500 lines mixing `localStorage`/theme/toast helpers, Chart.js rendering & crosshair management, Data Table DOM construction/sorting, and Parameter Sensitivity Sweep calculation/rendering (which is loaded eagerly on initial boot even though Sweep is secondary). Splitting these concerns clarifies ownership and reduces initial critical-path JS.

**Work items:**

1. Extract cohesive modules with explicit unit test suites and add all 4 to `package.json` `jest.collectCoverageFrom`:
   - `app/prefs.js`: `PREF_KEYS`, `PREF_DEFAULTS`, `savePrefs`, `loadPrefs`, `applyTheme`, `initThemeToggle`, `updateToggleLabel`, `escapeHtml`, `showToast`.
   - `app/charts.js`: `BULLET_COLORS`, `SWEEP_COLORS`, `crosshairPlugin`, `annotationPlugin`, `drawVLine`, `drawHLine`, `windChartSubtitle`, `buildChartConfig`, chart rendering & in-place reuse, viewport observer, hover readout sync, `_applyChartTheme`.
   - `app/table.js`: `SORTABLE_COLUMNS`, table rendering, chunked RAF row insertion, sorting (`onSortHeaderClick`, `updateSortIndicators`).
   - `app/sweep.js`: `SWEEP_RANGES`, `buildSweepRequests`, `runSweep`, `clearSweep`, `renderSweepCharts`, `updateSweepButtonVisibility` — **dynamically imported** (`import('./sweep.js')`) by `app/ballistics.js` when Sweep controls are shown or invoked.
2. Keep `app/ballistics.js` as a lean orchestrator and re-export extracted public helpers so existing tests and external callers remain compatible.
3. Add `tests/prefs.test.js`, `tests/charts.test.js`, `tests/table.test.js`, `tests/sweep.test.js`.

**Coverage:** 100% Jest across all extracted modules + `tests/ballistics.test.js`.

**Acceptance:**

- `app/prefs.js`, `app/charts.js`, `app/table.js`, and `app/sweep.js` are separate tested ES6 modules at 100/100/100/100 coverage.
- `npm run build` emits a separate lazy-loaded `sweep-*.js` chunk and reduces main entry bundle size.
- `npm test` passes at 100/100/100/100.

**Dependencies:** ENH-6 (built directly atop Sprint 14 sidebar state).

---

### ~~ENH-8 · Modernize Puppeteer E2E smoke suite on built `dist/` (`vite preview`) & add CI job · QA / DevOps · Size S [Must Have]~~ ✅ Done (PR #178)

`tests/e2e/app.e2e.test.js` and `jest-puppeteer.config.cjs` are broken relics of the pre-SPA era (asserting deleted `#statusPill`, `.status-offline`, 10 pre-selected cards, and localhost:5173 without `/ballistics/`), and `.github/workflows/ci.yml` never runs E2E tests. Running a fast smoke suite against production `dist/` via `vite preview` catches real bundling, worker, base-path (`/ballistics/`), and CSP regressions.

**Work items:**

1. Update `jest-puppeteer.config.cjs`:
   - Serve built `dist/` using `./node_modules/.bin/vite preview --port 4173 --strictPort --host 127.0.0.1`.
   - Resolve `executablePath` from `process.env.PUPPETEER_EXECUTABLE_PATH` or standard Linux/macOS Chrome/Chromium paths (`/usr/bin/google-chrome`, `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, etc.) so CI runs cleanly with `PUPPETEER_SKIP_DOWNLOAD: 'true'`.
2. Rewrite `tests/e2e/app.e2e.test.js` against `http://127.0.0.1:4173/ballistics/` asserting zero `pageerror` / console errors (including zero CSP errors), initial load of 37 built-in rounds, Web Worker compute & 5 rendered canvases, Data Table lazy render + sorting, and Tools tab lazy load + DOPE table rendering.
3. Add `'jest.e2e.config.cjs'` and `'jest-puppeteer.config.cjs'` to CI `paths-filter`, add an `e2e-smoke` job in `.github/workflows/ci.yml` (`needs: [changes]`, gated on `frontend == 'true'`), and add `e2e-smoke` to `deploy.needs`.

**Coverage:** `npm test` remains 100/100/100/100; `npm run test:e2e` passes end-to-end against `npm run build` output.

**Acceptance:**

- `npm run build && npm run test:e2e` passes locally with zero page/console/CSP errors.
- `.github/workflows/ci.yml` runs `e2e-smoke` on PRs and pushes to `main`.

**Dependencies:** ENH-9 (verifies `<meta http-equiv="Content-Security-Policy">` under real browser execution).

---

### ~~ENH-9 · Release hygiene (`REL-1`–`REL-3`) & Content-Security-Policy meta tag (`SEC-3`) · DevSecOps / DX · Size S [Must Have]~~ ✅ Done (PR #177)

Consolidates Sprint 11 documentation cleanup and Icebox security hardening: removes the 28 dead backend/WASM/Rust specs in `contracts/` (`REL-1`), creates root `CHANGELOG.md` (`REL-2`), brings `README.md` up to date (`REL-3`), and adds a strict `<meta http-equiv="Content-Security-Policy">` tag (`SEC-3`) compatible with static GitHub Pages hosting and Vite 8 assets/module workers.

**Work items:**

1. `REL-1`: Delete the 28 stale backend/WASM contract docs from `contracts/` listed in Sprint 11 `REL-1`, update `contracts/CHANGELOG.md` header to reference the pure-browser SPA, and verify zero CI/code references break.
2. `REL-2`: Create root `CHANGELOG.md` in Keep a Changelog format covering `[Unreleased]`, `[3.0.0]`, and `Migration notes`.
3. `REL-3`: Update `README.md` Tech Stack, Architecture, Features, Testing, and Project Structure sections to accurately reflect Vite 8, Web Worker pool, Transferables, Sprint 14 features, and modular files.
4. `SEC-3`: Add `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'">` in `app/index.html` (no `frame-ancestors` in `<meta>`, no `unsafe-eval`), plus assertion coverage in `tests/index-html.test.js`.

**Coverage:** 100% Jest (`tests/index-html.test.js`); `npm run build` preserves quoted CSP directives cleanly.

**Acceptance:**

- `contracts/` contains only the 24 current-era SPA docs (`REL-1`).
- `CHANGELOG.md` and `README.md` accurately describe `v3.0.0` (`REL-2`, `REL-3`).
- `app/index.html` and `dist/index.html` enforce the `<meta http-equiv="Content-Security-Policy">` policy (`SEC-3`) without blocking scripts, workers, CSS, fonts, or PNG exports.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None cleanly when stacked above Wave 2 feature edits (`app/index.html`, `README.md`).

---

### ~~ENH-10 · Explicit job-level CI permissions (`REL-5`) & `v3.0.0` version bump (`REL-4`) · DevSecOps · Size XS [Must Have]~~ ✅ Done (PR #179)

Finalizes Sprint 14 release readiness by ensuring every job in `.github/workflows/ci.yml` explicitly declares least-privilege `permissions:` (`REL-5`: `changes` and `frontend-build` join `codeql`, `trivy`, `e2e-smoke`, and `deploy`) and bumping `package.json` + `package-lock.json` from `1.0.0` to `3.0.0` (`REL-4`).

**Work items:**

1. Add explicit `permissions: { contents: read }` blocks to `changes` and `frontend-build` in `.github/workflows/ci.yml` (`REL-5`).
2. Bump `"version"` to `"3.0.0"` in `package.json` and `package-lock.json` (`REL-4`).

**Coverage:** `npm test` 100/100/100/100, `npm run build`, and `npm run test:e2e`.

**Acceptance:**

- Every job in `.github/workflows/ci.yml` declares explicit `permissions:`.
- `package.json` and `package-lock.json` report version `3.0.0`.
- `npm test`, `npm run build`, and `npm run test:e2e` all pass.

**Dependencies:** ENH-8, ENH-9.

---

## Sprint 15 — Dead Code Removal & Baseline Cleanup

**Sprint Goal:** Strip accumulated pre-SPA relics, unreachable branches, duplicate helpers, broken CSS custom properties, dead physics/tool fallbacks, legacy re-export shims, fake JSON-RPC server test mocks, broken documentation links, and stale git branches/worktrees so the `v3.0.0` pure-browser SPA baseline is lean, accurate, and maintainable at 100/100/100/100 coverage.

**Measured post-Sprint-14 baseline (`main` @ `514599d`):**
- **CI / tooling / dependencies:** `.github/dependabot.yml` still scans deleted `maven` and `docker` ecosystems; `.github/workflows/ci.yml:193` and `.gitignore:2` still reference Maven's `target/`; `package.json:66` pins `@tootallnate/once@3.0.1` with 0 installed entries and 0 dependents in `package-lock.json`; `vite.config.mjs:225` registers `bulletCatalogPlugin()` inside `worker.plugins` though the physics worker never imports `virtual:bullet-catalog`.
- **CSS / HTML:** `app/ballistics.css` defines 4 unused `:root` tokens (`--green`, `--orange`, `--blue`, `--purple`), 1 unused `@keyframes pulse-border`, 1 dead selector (`.bullet-custom-item:focus-visible`), and references 6 undefined `var(--*)` tokens (`--hover`, `--input-bg`, `--bg-secondary`, `--color-error`, `--color-error-bg`, `--color-error-border`) — while `app/tools.js` references 2 more undefined tokens (`--surface`, `--warn`). `app/index.html` carries 4 orphan classes with zero CSS rules (`.status-pill`, `.form-control`, `.form-label`, `.form-text`).
- **Frontend JS (`app/*.js`):** `app/tools.js` keeps dead `_simulateBulletFn`, dead main-thread `calcBC` fallback + `_bcSimulateFn`, duplicate `_esc` and inline MOA/MRAD math, and 3 redundant unit-system state variables. `app/ballistics.js` retains an unreachable `if (!firstFieldId)` fallback loop (`lines 1724–1730`), inline duplicate drag-CSV validation (`lines 1336–1357`), stale `getMockBullets()` naming, dead `b?.caliber` lookup, redundant post-`renderBulletList()` DOM syncs, 13 `init()` listeners missing `{ signal }`, and ~40 legacy passthrough re-exports (`lines 1808–1831`). `app/sweep.js:25-29` exports an unused duplicate `updateSweepButtonVisibility`. `app/custom-bullets.js` has dead local `nameOk` (`lines 102–124`) and literal raw Unicode bidi control chars in `FORBIDDEN_CHARS_RE` (`line 31`).
- **Physics (`app/physics/engine.ts`):** `evalCompiledDrag()` (`lines 208–213`) and `interpolateDragTable()` (`lines 220–238`) have zero callers in `app/` after `PERF-15`/`PERF-30` fused the RK4 drag lookup.
- **Tests (`tests/ballistics.test.js` — 7,695 lines):** Contains 71 `fetch` references, 15 `alert` references, and dozens of fake `{ jsonrpc: '2.0' }` / HTTP 500 / `"offline"` fallback test cases left over from the deleted Java server, plus duplicate unit tests for modules already split out in `ENH-7`.
- **Docs & repo hygiene:** `docs/` retains 6 pre-SPA Java/Spring/WASM files plus redundant `docs/screenshots/.gitkeep`, producing 15 broken relative markdown links (plus 4 more in `contracts/spa1-ts-engine.md`). `BACKLOG.md` still has `REL-1`–`REL-5` unmarked and 5 `TBD` PR entries. Local/remote git state carries 53 stale `.claude/worktrees/*` worktrees and 100+ obsolete merged branches.

**Merge & execution plan (8-PR linear stack + closing ops hygiene):**
- **8-PR linear stack:** `CLN-3` (CI/Dependabot/config/override) → `CLN-4` (CSS/HTML dead tokens & rules) → `CLN-7` (`app/physics/engine.ts` unused helpers & types) → `CLN-5` (`app/tools.js`) → `CLN-6` (`app/ballistics.js`, `custom-bullets.js`, `sweep.js`, `table.js`, internal export cleanup) → `CLN-8` (`tests/ballistics.test.js` stale server mock purge & re-export barrel pruning) → `CLN-11` (retire legacy `app/custom-rounds.js` accordion with `bv_customRounds` migration) → `CLN-9` (docs, broken links & `BACKLOG.md` hygiene).
- **Closing repo & workspace hygiene:** `CLN-10` (stale branches & worktrees cleanup after the stack lands).

---

### ~~CLN-3 · Remove dead CI/Dependabot/config relics & obsolete npm override · DevSecOps / Build · Size XS [Must Have]~~ ✅ Done

Several build and CI config files still carry dead entries from the deleted Java/Maven/Docker stack and an unused transitive npm override.

**Work items:**

1. `.github/dependabot.yml`: remove the obsolete `package-ecosystem: maven` (`lines 3–13`) and `package-ecosystem: docker` (`lines 32–42`) update blocks, leaving only `npm` and `github-actions`.
2. `.github/workflows/ci.yml:193`: remove `- 'target/**'` from CodeQL `paths-ignore`.
3. `.gitignore:2`: remove the Maven `target/` entry.
4. `package.json:66`: remove unused `"@tootallnate/once": "3.0.1"` from `overrides` (0 installed packages and 0 dependents in `package-lock.json`) and regenerate `package-lock.json` via `npm install --package-lock-only`. Keep `deepmerge`, `glob`, and `minimatch` (active Jest/Puppeteer devDependencies).
5. `vite.config.mjs:225`: remove unused `bulletCatalogPlugin()` from `worker.plugins` (`plugins: () => [physicsTablesPlugin()]`), since `app/physics/engine.worker.ts` only imports `virtual:physics-tables`.

**Coverage:** Config/build-only change; existing 100/100/100/100 Jest coverage unchanged.

**Acceptance:**

- `grep -rnE 'maven|docker|target/|@tootallnate' .github/ .gitignore package.json` returns nothing (except valid comments if any).
- `npm run build`, `npm test`, and `npm run test:e2e` all pass cleanly.

**Dependencies:** None.

---

### ~~CLN-4 · Prune dead CSS rules, fix undefined `var()` tokens & remove orphan HTML classes · FE · Size S [Must Have]~~ ✅ Done

Static CSS/HTML audit found unused tokens, a dead keyframe, a dead selector, 8 undefined CSS custom properties (3 of which have no fallback and silently fail to paint!), and 4 orphan Bootstrap/legacy HTML classes.

**Work items:**

1. `app/ballistics.css`:
   - Delete unused `:root` tokens `--green`, `--orange`, `--blue`, `--purple` (`lines 96–99`).
   - Delete unused `@keyframes pulse-border` (`lines 237–240`).
   - Delete dead selector `.bullet-custom-item:focus-visible` (`line 425`).
   - Fix undefined `var()` references:
     - `line 957`: replace `background: var(--hover)` with `background: var(--bg3)`.
     - `line 1223`: replace `background: var(--input-bg)` with `background: var(--bg3)`.
     - `line 268`: simplify `var(--bg-secondary, var(--bg2))` to `var(--bg2)`.
     - `lines 1348–1350`: replace undefined `--color-error`, `--color-error-bg`, `--color-error-border` with defined theme tokens in `:root` and `[data-theme="light"]` (consistent dark/light styling for `.simulation-error`).
2. `app/tools.js`:
   - `line 386`: replace undefined `var(--warn)` with `var(--accent2)` (or a defined `--warn` token).
   - `line 185`: replace inline `style="..."` containing undefined `var(--surface,#1a2635)` on `.dope-dist-input` with a `.dope-dist-input` class rule in `app/ballistics.css`.
3. `app/index.html`:
   - Remove orphan Bootstrap classes (`form-control`, `form-label`, `form-text`) on `lines 259, 263, 340–342`.
   - Either define explicit `.status-pill` styling in `app/ballistics.css` for `#modelStatus` (`line 48`) or style `#modelStatus` cleanly and drop the dead `.status-pill` class.
4. `tests/css-perf.test.js`: add automated assertions guaranteeing zero undefined `var(--*)` references in `app/ballistics.css`, zero unused `:root` custom properties, zero unused `@keyframes`, and absence of `pulse-border` / `.bullet-custom-item`.

**Coverage:** 100% Jest (`tests/css-perf.test.js`, `tests/tools.test.js`).

**Acceptance:**

- Every `var(--*)` referenced in `app/ballistics.css` and `app/*.js` resolves to a defined token in `:root` or inline style.
- Every `:root` custom property and `@keyframes` block in `app/ballistics.css` is referenced at least once.
- `npm test`, `npm run build`, and `npm run test:e2e` pass cleanly.

**Dependencies:** None.

---

### ~~CLN-5 · Remove dead code & duplicate helpers in `app/tools.js` · FE · Size S [Must Have]~~ ✅ Done

`app/tools.js` carries dead pre-worker code (`_simulateBulletFn`, `calcBC`, `_bcSimulateFn`), duplicates helpers that now live in `app/prefs.js` (`_esc` vs `escapeHtml`, inline MOA/MRAD math vs `computeAdjustments`), and tracks the active unit system in three separate identical module variables.

**Work items:**

1. Remove dead `_simulateBulletFn` (`lines 87, 214–215`), drop the unused parameter from `initDopeCard()`, and update the call site in `app/ballistics.js:266`.
2. Remove the dead main-thread bisection fallback `calcBC()` and `_bcSimulateFn` (`lines 254, 270–305, 312–338`), since `PERF-17` moved BC solving into the Web Worker (`solveBCAsync`). Simplify `initBcSolver(solveBCFn)` to accept only the worker solver and update `app/ballistics.js:267`.
3. Delete duplicate `_esc()` (`lines 49–54`) and import `escapeHtml` from `./prefs.js`.
4. Replace inline MOA/MRAD math inside `_buildDopeTable` (`lines 133–136`) with `computeAdjustments` imported from `./prefs.js`.
5. Collapse `_dopeUnitSystem`, `_mpbrUnitSystem`, and `_toolsUnitSystem` (`lines 90–98`) into a single `_toolsUnitSystem` variable.
6. Update `tests/tools.test.js` (remove dead `calcBC` main-thread fallback tests and update `initDopeCard`/`initBcSolver` call signatures while preserving full coverage of worker-backed BC solving, DOPE, MPBR, MOA/MRAD, and unit conversion).

**Coverage:** 100% Jest (`tests/tools.test.js`, `tests/ballistics.test.js`).

**Acceptance:**

- `grep -n '_simulateBulletFn\|_bcSimulateFn\|calcBC\|_esc\b\|_dopeUnitSystem\|_mpbrUnitSystem' app/tools.js` returns nothing.
- `app/tools.js` imports `escapeHtml` and `computeAdjustments` from `./prefs.js`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (pairs cleanly before `CLN-6`).

---

### ~~CLN-6 · Remove dead branches, duplicate validation, listener leaks & dead internal exports in `app/` · FE · Size M [Must Have]~~ ✅ Done

Modularization (`ENH-7`) and iterative feature sprints left dead locals, unreachable fallbacks, duplicated validation/DOM syncs, un-signaled listeners in `init()`, and unused `export` modifiers across frontend modules.

**Work items:**

1. `app/ballistics.js`:
   - Delete the mathematically unreachable `if (!firstFieldId)` fallback loop and unused `idx` property in `_handleCustomBulletSubmit` (`lines 1717–1734`).
   - Replace the duplicated 15-line inline `customDragTable` localStorage validation in `init()` (`lines 1336–1357`) with `isValidCustomDragTable` imported from `./custom-bullets.js`.
   - Rename stale `getMockBullets()` (`lines 360–363`, remove `"offline fallback"` comment) to `getBuiltInBullets()` (or reference `BULLET_CATALOG` directly) and update callers/tests.
   - Remove dead `b?.caliber` lookup in `_cardSearchText` (`line 417`, stripped from built-in rounds by `PERF-27`).
   - Remove redundant `syncRunButton()` in `init()` (`line 1194`) and redundant `updateBulletCards()` calls immediately after `renderBulletList()` (`lines 1652, 1754`).
   - Pass `{ signal }` to the remaining 13 static `addEventListener` calls in `init()` (`lines 1258–1326`) so `_initListenerController.abort()` cleanly removes all listeners.
2. `app/sweep.js`: remove the unused duplicate `updateSweepButtonVisibility` export (`lines 25–29`; `app/ballistics.js:919-922` owns the live synchronous helper so Sweep stays lazy-loaded) and clean its unit test in `tests/sweep.test.js`.
3. `app/custom-bullets.js`:
   - Remove dead local `let nameOk = true` (`lines 102–124`, assigned 5 times and never read).
   - Replace literal invisible Unicode bidi characters in `FORBIDDEN_CHARS_RE` (`line 31`) with explicit `\u202A-\u202E\u2066-\u2069` escape sequences (matching `app/profiles.js:9`).
   - Clean up unused record-field fallback branches in `renderCustomBulletGroup` (`lines 423–431`) where `toBullet()` never populates `bulletWeightGrains`/`muzzleVelocityFps`/`ballisticCoefficientG1` (update synthetic test fixtures in `tests/custom-bullets.test.js` to pass canonical `toBullet()` shapes).
4. `app/table.js:5`: delete passthrough `export { computeAdjustments };` and import `computeAdjustments` directly from `./prefs.js` in `app/ballistics.js`.
5. Drop unused `export` keywords from internal-only constants (`UNIT_KIND_FOR_PREF` in `app/prefs.js:49`, `BULLET_NUMERIC_FIELDS` / `RESULT_NUMERIC_FIELDS` / `POINT_NUMERIC_FIELDS` in `app/io.js:5-19`, `IMMUTABLE_ASSET_RE` in `app/sw.js:65`).

**Coverage:** 100% Jest across all modified modules (`tests/ballistics.test.js`, `tests/custom-bullets.test.js`, `tests/sweep.test.js`, `tests/table.test.js`).

**Acceptance:**

- Zero unreachable fallback loops, zero duplicate drag-CSV validators, zero duplicate `updateSweepButtonVisibility` definitions, and zero raw bidi control characters in `app/`.
- Every `addEventListener` registered inside `init()` passes `{ signal }`.
- `npm test` passes at 100/100/100/100 and `npm run build` / `npm run test:e2e` pass cleanly.

**Dependencies:** CLN-5.

---

### ~~CLN-7 · Remove unused drag-lookup helpers & stale WASM references in `app/physics/engine.ts` · Physics · Size XS [Should Have]~~ ✅ Done

After `PERF-15` and `PERF-30` compiled `G1_TABLE`/`G7_TABLE` into `Float64Array` structures and fused bracket search + interpolation into the RK4 loops, two internal helper functions in `app/physics/engine.ts` have zero production callers.

**Work items:**

1. Remove unused `evalCompiledDrag()` (`app/physics/engine.ts:208–213`) and its dead-helper tests in `tests/physics-engine.test.js`.
2. Remove unused `interpolateDragTable()` (`app/physics/engine.ts:220–238`), migrating any unique drag-table clamping / monotonicity assertions in `tests/physics-engine.test.js` onto `compileDragTable` + `findBracket` / `simulate`.
3. Drop `export` from internal-only interfaces `CompiledDragTable` (`line 147`) and `PointExtras` (`line 291`) if unused outside `engine.ts` (verify `tsc -p tsconfig.json` passes with `strict` + `noUnusedLocals`).
4. Update stale JSDoc comment at `app/physics/engine.ts:136` (`See WA-13 for details`) to point to `contracts/feat3-custom-drag-ts.md`.

**Coverage:** 100% Jest (`tests/physics-engine.test.js`); `tests/fixtures/spa1-golden.json` passes bit-identically untouched.

**Acceptance:**

- `evalCompiledDrag` and `interpolateDragTable` are removed from `app/physics/engine.ts`.
- `tests/fixtures/spa1-golden.json` passes bit-identically without regeneration.
- `npm test` (including `tsc -p tsconfig.json`) passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~CLN-8 · Purge dead JSON-RPC/server mocks from `tests/ballistics.test.js` & prune legacy re-export barrel · QA / FE · Size M [Must Have]~~ ✅ Done

`tests/ballistics.test.js` (7,695 lines) still mocks `global.fetch` (71 occurrences) and `global.alert` (15 occurrences) with fake `{ jsonrpc: '2.0' }` / HTTP 500 / `"offline"` fallback tests for the long-deleted Java server, and imports ~40 extracted module helpers through legacy re-exports at the bottom of `app/ballistics.js:1808–1831`.

**Work items:**

1. In `tests/ballistics.test.js`:
   - Delete global `global.fetch = jest.fn()` and `global.alert = jest.fn()` setup (`lines 15–16, 214–215`) and stale `jsdom 20 / Jest 29` comment (`line 1`).
   - Remove all obsolete fake `jsonrpc: '2.0'` / HTTP 500 / `mockRejectedValue(new Error('offline'))` server-fallback tests and `makeSweepApiResult()` boilerplate (e.g., `lines 1465–1570`, `2582–3041`, `3314–4173`, `4516`, `4782–4949`, `6329–6448`), replacing `await mod.init()` with synchronous `mod.init()`.
   - Deduplicate unit test blocks for `prefs.js`, `charts.js`, `table.js`, `sweep.js`, and `units.js` that are already tested in `tests/prefs.test.js`, `tests/charts.test.js`, `tests/table.test.js`, `tests/sweep.test.js`, and `tests/units.test.js` (migrating any unique edge-case assertions into the owning test file so zero behavioral coverage is lost).
2. In `app/ballistics.js:1808–1831`: prune legacy passthrough re-exports of symbols owned by `prefs.js`, `charts.js`, `table.js`, and `units.js` (`PREF_KEYS`, `PREF_DEFAULTS`, `BULLET_COLORS`, `HEX_COLOR_RE`, `colorFor`, `escapeHtml`, `computeAdjustments`, `crosshairPlugin`, `drawVLine`, `drawHLine`, `annotationPlugin`, `windChartSubtitle`, `_attachTouchForwarder`, `loadPrefs`, `showToast`, `_setSimulationError`, `_setSimStatus`, `updateToggleLabel`, `applyTheme`, `_applyChartTheme`, `SORTABLE_COLUMNS`, `TABLE_CHUNK_THRESHOLD`, `TABLE_CHUNK_SIZE`, `renderTable`, `onSortHeaderClick`, `updateSortIndicators`, `_getSortState`, `resetCrosshairState`, `renderStatCards`, `buildChartConfig`, `renderCharts`, `destroyCharts`, `updateReadout`, `scheduleCrosshairSync`, `_setCharts`, `_loadChart`, `_warmChart`, `getUnitSystem`, `AUTO_COMPUTE_KEY`, `CUSTOM_DRAG_TABLE_KEY`), keeping only orchestration exports actually owned by `app/ballistics.js`.

**Coverage:** 100% Jest across all 18 files in `package.json` `jest.collectCoverageFrom`.

**Acceptance:**

- `grep -c 'jsonrpc\|global\.fetch\|global\.alert' tests/ballistics.test.js` returns `0`.
- `app/ballistics.js` exports only symbols it defines (zero passthrough re-exports from `prefs.js`/`charts.js`/`table.js`/`units.js`).
- `npm test` passes at 100/100/100/100 across all test suites.

**Dependencies:** CLN-6.

---

### ~~CLN-9 · Delete stale Java/WASM `docs/`, fix broken markdown links & finish `BACKLOG.md` hygiene · DX · Size S [Must Have]~~ ✅ Done

While `ENH-9` deleted 28 obsolete files from `contracts/`, `docs/` still holds 6 Java/Spring/WASM documents containing 15 broken relative links to those deleted contracts, `contracts/spa1-ts-engine.md` has 4 more broken links, `docs/sec2-innerHTML-audit.md` is stale after `ENH-7`, and `BACKLOG.md` still has unmarked Sprint 11 items (`REL-1`–`REL-5`) and 5 `TBD` PR placeholders.

**Work items:**

1. Delete obsolete pre-SPA docs & placeholder:
   - `docs/adr/001-trajectory-service-layer.md`
   - `docs/adr/002-per-client-rate-limiting.md`
   - `docs/adr/003-ci-pipeline.md`
   - `docs/adr/005-wasm-runtime-integration.md`
   - `docs/architecture/trajectory-service-refactor.md`
   - `docs/architecture/wasm-threat-model.md` (currently mislabeled `Status: Active`)
   - `docs/screenshots/.gitkeep` (redundant alongside `docs/screenshots/ui-overview.png`)
2. Update `docs/adr/008-typescript-sole-physics-engine.md`: change status from `Proposed` to `Accepted` and replace broken relative links to deleted `ADR 005` / `contracts/adr-004-wasm-engine.md` with plain historical text references.
3. Fix the 4 broken relative links in `contracts/spa1-ts-engine.md` (`wasm-integration.md`, `engine-parity.md`, `wa12-custom-drag.md`, `wa13-coriolis.md`) by converting them to plain historical code spans, and verify zero broken links remain in `contracts/CHANGELOG.md`.
4. Refresh `docs/sec2-innerHTML-audit.md` to accurately inventory current `innerHTML` / `insertAdjacentHTML` sites across `app/ballistics.js`, `app/charts.js`, `app/table.js`, `app/sweep.js`, and `app/tools.js`.
5. `BACKLOG.md` hygiene:
   - Mark `REL-1`, `REL-2`, `REL-3`, `REL-4`, `REL-5`, and Icebox `DX-2` / `SEC-3` cleanly done/superseded by Sprint 14 (`ENH-5`, `ENH-9`, `ENH-10`).
   - Replace all remaining `TBD` PR markers (`SPA-2` #89, `SPA-3` #92, `UX-4` #148, `DM-1` #138, `UX-9` #137) and normalize done-heading formatting.
   - Verify whether GitHub tag/release `v3.0.0` (`REL-4`) and any open code-scanning alert (`REL-5`) still need closing in GitHub UI/CLI.

**Coverage:** Docs-only change; add or run a relative-link check verifying 0 broken links across `README.md`, `CHANGELOG.md`, `BACKLOG.md`, `docs/`, and `contracts/`.

**Acceptance:**

- Zero broken relative markdown links exist across `README.md`, `CHANGELOG.md`, `BACKLOG.md`, `docs/`, and `contracts/`.
- `grep -c 'PR #[T]BD' BACKLOG.md` returns `0`.
- `docs/adr/` and `docs/architecture/` contain zero Java/Spring/WASM-only relics.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (merge after `CLN-3` and `CLN-11` so `CHANGELOG.md`, `README.md`, and `docs/sec2-innerHTML-audit.md` reflect the final Sprint 15 state).

---

### ~~CLN-10 · Git repository & local workspace hygiene (stale branches & worktrees) · DevOps / DX · Size XS [Should Have]~~ ✅ Done (closing repo/worktree cleanup)

Months of stacked agent sprints left 53 stale worktrees under `.claude/worktrees/` (plus 2 temporary worktrees outside the repo) and 100+ obsolete merged branches on both local git and `origin` (including `origin/dependabot/maven/*`, `origin/dependabot/docker/*`, `origin/claude/wa*`, `origin/claude/be-*`, and `origin/sprint14/enh1-builtin-g7` / `enh10-ci-permissions-v3` tracking refs).

**Work items:**

1. Run `git fetch --prune origin` to drop stale remote-tracking refs.
2. Audit all remaining `origin/*` branches via `gh pr list --state open` and `git branch -r --merged origin/main`; delete merged/obsolete remote branches (especially dead `dependabot/maven/*`, `dependabot/docker/*`, and pre-SPA `claude/*` branches) after verifying none belong to open PRs or unmerged work.
3. Prune stale `.claude/worktrees/*` worktrees (`git worktree remove` / `git worktree prune`) after checking each for uncommitted changes, then delete merged local branches with `git branch -d`.
4. Confirm `git worktree list` shows only the main workspace and `git branch -a` is clean (`main` + `origin/main`).

**Coverage:** Ops / git hygiene only; zero tracked-file changes.

**Acceptance:**

- `git worktree list` reports only the primary workspace on `main`.
- `git branch --merged main` contains only `main`.
- Zero stale `dependabot/maven/*` or `dependabot/docker/*` branches remain on `origin`.

**Dependencies:** None (run independently after confirming no active unmerged work lives in any worktree).

---

### ~~CLN-11 · Retire legacy `<details class="custom-section">` (`app/custom-rounds.js`) with `bv_customRounds` migration · FE / Product · Size M [Could Have — requires approval]~~ ✅ Done

Since `UX-1` added full CRUD custom bullets (`app/custom-bullets.js`, `#customBulletPanel`) and `ENH-5` unified custom Mach→Cd drag-CSV upload directly into `#customBulletForm`, the older one-off `<details class="custom-section">` accordion (`app/custom-rounds.js`, `runCustom`, `#dragTableFile`, `#savePresetBtn`, `bv_customRounds`, `ballistics.customDragTable`) duplicates the custom-load workflow with fewer capabilities (single-round only, no G7 BC, no Sweep/multi-round comparison). Because existing users may have saved presets in `localStorage['bv_customRounds']`, retiring it requires explicit product approval and a lossless one-time migration.

**Work items (only if approved):**

1. Add a one-time idempotent startup migrator that converts any valid entries in `localStorage['bv_customRounds']` (plus `ballistics.customDragTable` if present) into `CustomBulletRecordV1` entries in `ballistics:custom-bullets:v1` (skipping name duplicates) before removing the legacy storage keys.
2. Delete `app/custom-rounds.js`, `tests/custom-rounds.test.js`, `<details class="custom-section">` in `app/index.html:312–358`, its CSS rules (`.custom-section`, `.custom-form`, `.save-preset-btn`, `#customPresetSection`, `.preset-*`), and `runCustom` / `_customDragTable` / `_updateDragTableStatus` / `_clearCustomDragTable` / preset glue in `app/ballistics.js`.
3. Remove `app/custom-rounds.js` from `package.json` `jest.collectCoverageFrom`, update `README.md` and `CHANGELOG.md`.

**Coverage:** 100% Jest covering the `bv_customRounds` → `custom-bullets:v1` migration (empty, valid, duplicate-name, corrupt, storage-unavailable).

**Acceptance:**

- Existing `bv_customRounds` presets migrate automatically into Custom Bullets on first load without data loss.
- Only one unified custom-round/bullet creation and drag-CSV upload flow exists in the sidebar.
- `npm test`, `npm run build`, and `npm run test:e2e` pass cleanly at 100/100/100/100.

**Dependencies:** CLN-6, CLN-8, and explicit user approval.

---

## Sprint 17 — Sidebar UX Consolidation

**Sprint Goal:** Collapse three visually scattered sidebar regions — the custom-bullet panel, sweep controls, and the now-redundant COMPUTE TRAJECTORIES button — into one coherent tools section, then remove the manual compute button entirely since the chart auto-updates live on every bullet selection and parameter change.

---

### ~~FEAT-5~~ · Add G5 drag model and make the header MODEL pill update instantly on select change · Physics / FE · Size S [Must Have] ✅ Done — PR #193

**Context:**  
The app already has a `#dragModel` select in the Parameters section (G1 and G7 options) wired to the auto-compute scheduler, so changing the model already triggers a re-run. However:
1. The `#modelStatus` header pill (`MODEL: G1`) only updates *after* a simulation completes (inside `charts.js` `renderResults`). It stays stale while a compute is in flight, making the UI feel unresponsive.
2. Only two reference drag models exist. G5 (secant-ogive, long boattail) is a commonly published standard for heavy VLD projectiles and fills the gap between G1 (flat-base) and G7 (long boattail).

**Work items:**

1. **G5 drag table** (`app/data/g5-table.json` or inline in `app/physics/physics-tables.js`)  
   Add the ICAO G5 reference drag coefficient table (Mach vs. CD). Source from published Pejsa/Litz tabulated values; normalise to the same Mach-step resolution as the existing G1/G7 tables.

2. **`virtual:physics-tables` plugin** (`vite.config.mjs`)  
   Export `G5_TABLE` from the virtual module alongside `G1_TABLE` and `G7_TABLE`.

3. **`app/physics/engine.ts`**  
   - Import `G5_TABLE` from `virtual:physics-tables`.
   - Extend the drag-model resolution at line ~549: `'G5' → G5_TABLE`.
   - Extend `compileDragTable` cache to include G5.
   - `EffectiveDragModel` type in `types.ts`: add `'G5'` to the union.

4. **`app/index.html`**  
   Add `<option value="G5">G5 (VLD long boattail)</option>` to `#dragModel`.

5. **`app/charts.js`**  
   Move the `#modelStatus` pill update out of `renderResults` and into a dedicated `syncModelPill()` helper that reads `#dragModel`'s current value directly. Call it:
   - On every `dragModel` `change` event (immediate visual feedback).
   - After `renderResults` as today (keeps `CUSTOM` override for custom drag CSV).

6. **`app/ballistics.js`**  
   Wire `dragModel` `change` event to call `syncModelPill()` in addition to the existing auto-compute scheduling.

7. **Tests**  
   - Unit tests for G5 engine path (trajectory produces physically plausible values vs. G1/G7).
   - Test that `#modelStatus` updates immediately on `#dragModel` `change` event without waiting for `renderResults`.
   - 100% coverage maintained throughout.

**Acceptance criteria:**
- `#dragModel` has three options: G1 (standard), G7 (long-range), G5 (VLD long boattail).
- Changing the selector updates `#modelStatus` immediately (before the re-compute finishes).
- Selecting G5 and running a simulation produces a trajectory visually between G1 and G7 for a typical 175 gr BTHP at 800 m/s MV.
- `npm test`, `npm run build`, and `npm run test:e2e` pass at 100% coverage.

**Dependencies:** None. Can proceed independently of UX-11.

---

### ~~UX-11~~ · Merge custom-bullet panel and sweep controls into the sidebar-compute container, then remove the manual compute button · FE · Size S [Must Have] ✅ Done — PR #192

**Context:**  
The sidebar currently has three separate regions for related tooling:
1. `#customBulletPanel` (Add Custom Bullet) lives immediately below the bullet list, before the Parameters section.
2. `div.sidebar-compute` holds the ▶ COMPUTE TRAJECTORIES button and the Auto-compute toggle.
3. `#sweepControls` is a separate `<div>` below the compute section, shown/hidden by JS.

Since auto-compute is on by default and the chart re-runs on every bullet selection and parameter change, the manual ▶ COMPUTE TRAJECTORIES button is redundant. Consolidating all three into one `.sidebar-tools` section clarifies that custom-bullet creation and sweep analysis are both "tools that act on the current selection," not part of the bullet-picker or the parameters form.

**Work items:**

1. **`app/index.html`**
   - Remove `#runBtn` (`▶ COMPUTE TRAJECTORIES`) from `div.sidebar-compute`.
   - Rename `div.sidebar-compute` → `div.sidebar-tools` (or repurpose it in-place).
   - Move `#customBulletPanel` out of the bullet-picker section and into `.sidebar-tools`, immediately before `#sweepControls`.
   - `#sweepControls` stays where it is within `.sidebar-tools`.
   - The Auto-compute toggle (`#autoComputeToggle`) may remain as a power-user escape hatch or be removed — keep it if any test covers its persistence; drop it if it only guarded the now-removed button.

2. **`app/ballistics.js`**
   - Delete all code that references `#runBtn`: the `syncRunButton()` function, its call sites, and the `runBtn.addEventListener('click', …)` handler. `runSimulation()` itself is still called by the auto-compute scheduler and sweep — do not remove it.
   - Remove `#runBtn.classList.add('loading')` / `.remove('loading')` from `runSimulation()`; replace with a spinner or loading state on `#simulationStatus` if one is desired.
   - If `#autoComputeToggle` is removed from HTML, delete `_isAutoComputeEnabled()`, `loadAutoComputePref()`, `saveAutoComputePref()`, and the toggle's `change` listener; replace every `_isAutoComputeEnabled()` call site with `true`.

3. **`app/style.css` / relevant CSS**
   - Rename `.sidebar-compute` selector → `.sidebar-tools`.
   - Confirm `#customBulletPanel` renders correctly in its new position (spacing, border, collapsed/expanded state).

4. **`tests/ballistics.test.js`**
   - Update the fixture HTML: move `#customBulletPanel` to the tools section; remove `#runBtn`; rename container class.
   - Delete or rewrite every test that asserts on `#runBtn` (enable/disable, click-to-run, loading class, closes-sidebar-before-running).
   - 100% coverage must be maintained; add tests for any new behaviour introduced (e.g. auto-compute always fires after selection when toggle is removed).

**Acceptance criteria:**
- `#runBtn` does not exist in the DOM.
- `#customBulletPanel` and `#sweepControls` are siblings inside `.sidebar-tools` (or equivalent renamed container).
- Selecting or deselecting a bullet triggers `runSimulation()` automatically with no manual button press required.
- The placeholder text "Select rounds & compute trajectories" in the empty-state chart panel is updated to "Select rounds to compute trajectories" (remove the imperative "& compute").
- `npm test`, `npm run build`, and `npm run test:e2e` pass at 100 % coverage.

**Dependencies:** None.

---

## Sprint 18 — Testing Depth

**Sprint Goal:** Expand behavioral and E2E test coverage across the six user-facing workflows that the existing 6-test E2E suite omits entirely: drag model switching, sweep mode, profile save/load/delete, URL-state persistence, unit system toggle, and multi-bullet comparison. All new tests run against the production build (`dist/`) via Puppeteer, the same as the existing smoke suite.

---

### ~~TEST-1 · E2E — drag model switching and MODEL pill immediacy · QA · Size XS [Must Have]~~ ✅ Done (PR #195)

**Context:**
FEAT-5 added G5 and made the MODEL pill reactive on `#dragModel change`. No E2E test verifies this behaviour in the real browser.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add a new `describe('drag model switching', ...)` block with:
   - Switch `#dragModel` to G7 and verify `#modelStatus` reads `MODEL: G7` before the simulation completes.
   - Switch to G5 and verify `MODEL: G5`.
   - Wait for `waitForResults(1)` to confirm charts re-render after each switch.
   - Switch back to G1 and verify `MODEL: G1`.

**Acceptance:**
- Test passes against production build.
- No new page or console errors.

---

### ~~TEST-2 · E2E — sweep mode full workflow · QA · Size S [Must Have]~~ ✅ Done (PR #195)

**Context:**
Sweep mode (`#sweepBtn`, `#sweepParam`, `#clearSweepBtn`) produces three parallel Chart.js canvases. No E2E test exercises this flow at all.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add `describe('sweep mode', ...)` with:
   - Load app with one bullet active.
   - Scroll `#sweepControls` into view and verify they are visible.
   - Select `wind` from `#sweepParam`.
   - Click `#sweepBtn` and wait for `#clearSweepBtn` to become visible.
   - Verify three sweep canvases appear in `#chartContainer` (`.sweep-chart` canvases or by chart count ≥ 3 extra beyond the standard 5).
   - Click `#clearSweepBtn` and verify sweep canvases are removed (chart count returns to 5).

**Acceptance:**
- Test passes against production build.
- No new page or console errors.

---

### ~~TEST-3 · E2E — URL state persistence across page reload · QA · Size S [Must Have]~~ ✅ Done (PR #195)

**Context:**
`app/url-state.js` encodes the current parameter state into the URL on every change. No E2E test verifies that navigating to a URL with encoded params restores those params after load.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add `describe('URL state persistence', ...)` with:
   - Load app clean, wait for initial simulation.
   - Change `#zeroRange` to `200` and `#maxRange` to `800`, then wait for a brief debounce (~600 ms).
   - Capture `window.location.href`.
   - Verify URL contains `zero=200` and `maxRange=800`.
   - Navigate back to that URL and wait for bullet cards.
   - Verify `#zeroRange` input value is `200` and `#maxRange` is `800`.

**Acceptance:**
- Test passes against production build.
- URL contains the encoded param values.
- Reload restores values correctly.

---

### ~~TEST-4 · E2E — profile save / load / delete workflow · QA · Size S [Must Have]~~ ✅ Done (PR #195)

**Context:**
`app/profiles.js` persists named parameter profiles in `localStorage`. No E2E test covers the full save-load-delete lifecycle visible in the header profile bar.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add `describe('profile save / load / delete', ...)` with:
   - Load app clean.
   - Change `#zeroRange` to `150` (a distinctive non-default value).
   - Type `E2E Profile` into `#profileNameInput` and click `#saveProfileBtn`.
   - Verify `#profileSelect` contains an option with text `E2E Profile`.
   - Change `#zeroRange` back to `100` (the default).
   - Select `E2E Profile` from `#profileSelect` and wait for params to load.
   - Verify `#zeroRange` is now `150`.
   - Click `#deleteProfileBtn` and verify the option is removed from `#profileSelect`.

**Acceptance:**
- Test passes against production build.
- Profile round-trips correctly through save → change → load.

---

### ~~TEST-5 · E2E — unit system toggle (metric ↔ imperial) · QA · Size XS [Must Have]~~ ✅ Done (PR #195)

**Context:**
`#unitToggle` switches all inputs and outputs between metric and imperial. No E2E test verifies this conversion in the browser.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add `describe('unit system toggle', ...)` with:
   - Load app clean, wait for initial simulation.
   - Capture `#zeroRange` label text (should contain `m` for metric).
   - Click `#unitToggle` and wait for `aria-pressed="true"` on the toggle.
   - Verify `#unitToggle` text changes to `IMPERIAL`.
   - Verify the zero range label (or placeholder) changes to reflect yards/ft.
   - Click `#unitToggle` again and verify it reverts to `METRIC`.

**Acceptance:**
- Test passes against production build.
- Toggle text and unit labels update correctly.

---

### ~~TEST-6 · E2E — multi-bullet comparison (2 bullets produce 2 datasets) · QA · Size XS [Must Have]~~ ✅ Done (PR #195)

**Context:**
Selecting a second bullet should produce charts with 2 datasets each and 2 stat cards. The existing test verifies card count but does not verify chart dataset counts.

**Work items:**
1. `tests/e2e/app.e2e.test.js` — add `describe('multi-bullet comparison', ...)` with:
   - Load app clean, wait for initial simulation with bullet 1 active.
   - Click bullet card 3 (deliberately non-adjacent to default) to activate a second bullet.
   - `waitForResults(2)` and verify 2 stat cards.
   - Inspect the first chart canvas via `page.evaluate` to read `Chart.instances` or `window.__chartInstances` and verify dataset count is 2.
   - Deactivate bullet 3 and verify stat cards return to 1.

**Acceptance:**
- Test passes against production build.
- Chart datasets match bullet selection count.

---

## Sprint 16 — DX Tooling

**Sprint Goal:** Add [knip](https://knip.dev/) as an automated dead-code and unused-dependency gate so the clean post-Sprint-15 baseline is locked in and regressions (new unused exports, unreferenced files, phantom dependencies) are caught in CI before they accumulate.

---

### ~~DX-1 · Integrate knip — unused-export, dead-file & phantom-dep gate · DX · Size S [Must Have]~~ ✅ Done (PR #191)

Installed knip, wrote `knip.config.ts` for the Vite + Web Worker + Jest graph, removed the `export` keyword from two internal-only types (`DragModel`, `DragTableRow` in `app/physics/types.ts`), added `npm run knip` script, and added a blocking `knip` step to the `frontend-build` CI job.

---

## Sprint 19 — Chart Rendering Correctness

**Sprint Goal:** Fix six correctness bugs introduced by the diff-based incremental chart update (PR #198): stale spin-drift/coriolis/energy series on param edits, label-collision removal, wind chart series ordering, stale noop metadata, and duplicate-ID safety.

---

### ~~PERF-INC-1 · Diff-based incremental chart dataset update on bullet add/remove · FE · Size S~~ ✅ Done (PR #198)

`renderCharts` now detects add/remove-only changes via `_detectUpdateMode` and splices datasets in place instead of rebuilding all five charts. Noop path skips all updates entirely.

---

### ~~PERF-INC-2 · Chart diff correctness: widen field checks, bulletId removal, wind full-rebuild, noop meta refresh · FE · Size M~~ ✅ Done (PR #199)

Fixed six devsecops BLOCK findings from PR #198:
- `_detectUpdateMode` now samples `spinDriftCm`, `coriolisDeflectionCm`, `energyJoules`, `velocityMps`, `hexColor`, `supersonicLimitMeters`, `maxOrdinateCm`, `maxOrdinateRangeMeters` and duplicate-ID guard.
- Removal uses `dataset.bulletId` instead of label-suffix matching (prevents "Foo MOA" false-positive when removing "Foo").
- Wind chart always rebuilt fully in incremental mode (preserves spin/coriolis presence and legend order).
- Noop path refreshes `meta.results`, subtitles, and annotations to keep crosshair readout current.

---

## Sprint 20 — Security Hardening & Chart Diff Quality

**Sprint Goal:** Resolve all open devsecops findings: strip the privacy-leaking lat/az pair from share URLs, fill the missing `rangeMeters` diff check in `_detectUpdateMode`, and add the bulletId/wind-order assertions the chart diff tests lack.

**Source:** Triaged from devsecops agent-memory 2026-11-22; all older SPA-5/WA-12/WA-13/localStorage/CI findings verified STALE against current codebase.

---

### ~~SEC-LAT-URL · Remove latitude/azimuth from share URL · FE · Size S~~ ✅ Done (PR #201)

**Problem:** `url-state.js` lists `latitudeDeg` and `azimuthDeg` in its serialized key arrays (lines 4 and 21). These values reach the browser history, clipboard, and any shared link, leaking the shooter's approximate geographic location — a privacy exposure flagged in devsecops review of PR #78 (WA-13).

**Acceptance criteria:**
- `latitudeDeg` and `azimuthDeg` are removed from the URL-serialized key lists in `url-state.js`.
- Both fields remain in app state and are passed to the physics engine unchanged.
- Round-trip (export → import URL) test verifies the two fields are absent from the encoded string.
- Existing state loaded from an old URL that includes `lat=`/`az=` still parses without error (unknown keys are dropped by the existing validator).
- 100% coverage maintained.

---

### ~~CHART-DIFF-L2 · `_detectUpdateMode` missing `rangeMeters` check · FE · Size XS~~ ✅ Done (PR #201)

**Problem:** `_detectUpdateMode` in `charts.js` compares terminal-point fields (`dropCm`, `windDriftCm`, etc.) but not `points[last].rangeMeters`. A change in max-range or step size produces a different `points` length which is already caught, but an identical length with different final `rangeMeters` (e.g. two bullets at the same range step but one trimmed earlier) would return `noop` while the charts are stale. Flagged as L2 in devsecops review of PR #199.

**Acceptance criteria:**
- `points[last].rangeMeters` is compared alongside the other terminal fields in `_detectUpdateMode`.
- New test: two results identical except `points[last].rangeMeters` differs → mode is `'full'`.
- 100% coverage maintained.

---

### ~~CHART-DIFF-L3 · Tests: verify bulletId values and wind-chart order after incremental add · FE · Size S~~ ✅ Done (PR #201; label-assertion follow-up: PR #202)

**Problem:** The incremental-add test in `tests/charts.test.js` asserts dataset counts and removal but does not:
1. Verify that surviving datasets carry their original `bulletId` and new datasets carry the new bullet's id.
2. Verify wind-chart dataset count and order (drop, spin drift, Coriolis) after adding a bullet.
Flagged as L3 in devsecops review of PR #199.

**Acceptance criteria:**
- After an incremental add, the test asserts that every trajectory dataset on `dropChart` has a `bulletId` matching one of the active bullet ids.
- After an incremental add, the test asserts wind-chart dataset count equals `3 × activeBulletCount`.
- After an incremental add, the test asserts wind-chart dataset order: for each bullet the three datasets appear in the order drop, spin drift, Coriolis.
- 100% coverage maintained.

---

## Sprint 21 — Recent Bullet Combinations

**Sprint Goal:** Let users instantly restore any of their last 10 bullet combinations. After every successful simulation the active set of bullets is recorded in `localStorage`; a "Recent" panel near the bullet selector lists them by name. One click restores the selection.

---

### ~~HIST-1 · Recent bullet combinations (last 10, localStorage) · FE · Size M~~ ✅ Done (PR #204)

**Problem:** Every session starts from scratch. Users who frequently compare the same two or three bullet sets must manually re-select them from the catalog each time. The app already persists the *current* selection via `bv_selectedIds`, but there is no history of past combinations.

**Work items:**

1. **`app/prefs.js`** — add `bv_recentCombos` to `PREF_KEYS`. Write two new exports:
   - `pushRecentCombo(ids, bulletMap)` — receives the active bullet ID array and a `Map<id, Bullet>` (i.e. `_bulletById`); extract each bullet's display name via `bulletMap.get(id)?.name ?? id`. Serialises each entry as `{ ids: string[], names: string[] }`. Deduplicates: a combination is equal to an existing entry if their sorted ID arrays are identical (regardless of selection order); a matching entry is promoted to position 0. Prepends the new entry and trims the array to 10 before writing to `localStorage`.
   - `loadRecentCombos()` — reads `bv_recentCombos` from `localStorage`, validates that the value is a JSON array of objects each carrying non-empty `ids` and `names` string arrays of equal length with at most 5 IDs per entry, and returns the valid subset (silently drops malformed entries). Returns `[]` when the key is absent or the read fails.
   Both functions must guard against `localStorage` unavailability and throw nothing.

2. **`app/ballistics.js`** — inside the compute rAF callback (~line 671), after `renderResults(results, req)` and `lastResults = results`, call `pushRecentCombo([...selectedIds], _bulletById)` and `_renderRecentPanel()`. Do not call these from inside `renderResults` — that function also fires on import and unit-system toggle. Import both prefs helpers at the top of the file.

3. **`app/index.html`** — add a `<details id="recentCombos" hidden>` / `<summary>Recent (0)</summary>` / `<ul class="recent-combo-list"></ul>` block directly below the `#bulletList` container. Each stored entry renders as a `<button class="recent-combo-btn">` built with `document.createElement` + `button.textContent = ...` (never `innerHTML`). Button text is the bullet names joined by " · "; the IDs array is stored in `button.dataset.ids` as JSON. Clicking the button: clears the current selection, filters the stored IDs to those still present in `_bulletById`, and re-selects them one at a time via `toggleBullet(id)` so the counter and limit guards fire normally. The `<details>` element is hidden (`hidden` attribute) when `loadRecentCombos()` returns an empty array; shown and updated after every `pushRecentCombo` call.

4. **`tests/prefs.test.js`** — unit-test `pushRecentCombo` and `loadRecentCombos`:
   - `pushRecentCombo` deduplicates by sorted IDs (re-run of same combo promotes to top, no duplicate).
   - `pushRecentCombo` caps at 10 (11th entry drops the oldest).
   - `pushRecentCombo` handles `localStorage` throwing without propagating.
   - `loadRecentCombos` returns `[]` when key absent, when JSON is invalid, and when entries are malformed.
   - `loadRecentCombos` drops malformed entries but keeps valid siblings.
   - `loadRecentCombos` rejects entries with more than 5 IDs.

5. **`tests/ballistics.test.js`** — add:
   - Integration test: after a successful `runSimulation`, `bv_recentCombos` in `localStorage` contains a matching entry for the active bullet IDs.
   - XSS safety test: a bullet name containing `<img onerror=...>` stored via `pushRecentCombo` and rendered by `_renderRecentPanel` appears as `button.textContent` (plain text), not as parsed HTML.
   - Negative: calling `renderResults` directly (the import/unit-toggle path) does NOT write `bv_recentCombos`.

**Acceptance criteria:**
- After running a simulation with 1–5 bullets, `localStorage['bv_recentCombos']` contains a JSON array with the most-recent entry at index 0, each entry holding `{ ids: string[], names: string[] }`.
- Running the same combination twice does not add a duplicate — the existing entry moves to the top.
- The history is capped at 10 entries; the 11th run drops the oldest.
- A "Recent" `<details>` panel appears below the bullet list, hidden when history is empty and showing N entries in the summary count when non-empty.
- Clicking a recent entry restores that selection (IDs absent from the catalog are silently dropped; the combination is re-run if auto-compute is on).
- `localStorage` unavailability degrades silently: the UI shows no recent panel and no error is thrown.
- 100% Jest coverage maintained.

---

## Sprint 22 — CI Hygiene

---

### ~~INFRA-TRIVY-1 · Consolidate duplicate Trivy checks in CI · DevSecOps · Size XS~~ ✅ Done (PR #208)

**Finding:** The two Trivy check entries (`Trivy Filesystem Scan` and `Trivy`) are **not** duplicate scans. Both come from the single `trivy` workflow job in `ci.yml`:

- **`Trivy Filesystem Scan`** — the CI job status (exit code from `aquasecurity/trivy-action` with `exit-code: '1'`)
- **`Trivy`** — a code-scanning check created by the `github/codeql-action/upload-sarif` step in the same job; this feeds GitHub's Security tab with SARIF findings

The SARIF upload is kept: it populates GitHub Advanced Security with structured findings across PRs. The `~30 s` estimated overhead was wrong — the `Trivy` GitHub Advanced Security check takes ~5 s to process the uploaded SARIF; no second scan runs.

**What changed:** `Trivy Filesystem Scan` was not a required status check (only `frontend-build` and `CodeQL SAST (javascript)` were). To complete the gate, add it to branch protection:

```bash
gh api repos/dirkharrington/ballistics/branches/main/protection/required_status_checks \
  -X PATCH \
  --field strict=true \
  --field 'contexts[]=frontend-build' \
  --field 'contexts[]=CodeQL SAST (javascript)' \
  --field 'contexts[]=Trivy Filesystem Scan'
```

---

---

## Sprint 23 — Field Realism: Temperature, Transonic & Truing

---

### S23-1 — MV temp sensitivity ✅ Done (PR #211)

Adds an **MV Temp Sensitivity** input (`#mvSens`, fps/°F imperial · m/s/°C metric) beside the temperature input. Effective MV = nominal MV + sensitivity × (ambient − 15 °C) via the exported pure `effectiveMV()` in `app/mv-sens.js`, applied for catalog and custom bullets and in sweep mode (each sweep temperature uses its own effective MV). Validated to ±10 fps/°F (±3 m/s/°C) with an inline `#mvSens-error`; the stat card shows an "Effective MV" line when it differs from nominal. Persisted as `bv_mvSens` (canonical metric), included in profiles and the share URL (`mvSens`), and converted on the unit toggle. 100% Jest coverage maintained.

---

### S23-2 — Transonic / subsonic range markers ✅ Done (PR #212)

Adds `app/mach.js` with exported pure `speedOfSound()` and `findMachCrossing()`. Each bullet's stat card now shows the range at which it drops to Mach 1.2 (transonic) and Mach 1.0 (subsonic) — "Beyond max range" if not reached, "At muzzle" if already below. The data table gains a **Mach (ambient)** column, also included in the CSV, JSON (per-point `mach`) and Markdown exports. The velocity chart draws a dashed "Mach 1.2" line at 1.2 × speed of sound, in the existing supersonic annotation colour. Speed of sound uses each result's own ambient temperature. 100% Jest coverage maintained.

---

### TECH-1 / S24-1 — Align engine sound speed with ambient temperature ✅ Done (PR #216)

The engine's fixed `SOUND_FPS = 1125` is gone. `simulate()` now derives `soundFps = 331.3 × √(1 + T/273.15) × 3.28084` from the request's ambient temperature (exported helper `soundSpeedFps()`), used for the supersonic-limit threshold, custom drag-table Mach→fps conversion and its monotonicity validation. The engine and the UI Mach column now agree. 100% Jest coverage maintained.

<details><summary>Original ticket</summary>

**Context:** `app/physics/engine.ts` uses a fixed `SOUND_FPS = 1125` (≈ 342.9 m/s) for drag-regime boundaries and custom-drag-table Mach→velocity conversion. `app/mach.js` uses the temperature-dependent formula `331.3 × √(1 + T/273.15)` m/s (≈ 340.3 m/s at 15 °C, ≈ 331.3 m/s at 0 °C). The discrepancy is ~0.8% at 15 °C and ~3.5% at 0 °C, meaning the engine's supersonic limit and the stat-card/table Mach values are computed against different sound speeds.

**Goal:** Replace the engine's hardcoded `SOUND_FPS` with a value derived from the same formula (at the standard ISA 15 °C baseline, or ideally accept temperature as an input), so the drag model and the UI Mach column agree.

**Acceptance criteria:**
- `engine.ts` derives its sound-speed constant from `speedOfSound(15) * FPS_PER_MPS` (or a shared constant) rather than a bare magic number.
- At 15 °C, the engine's supersonic threshold and `mach.js` Mach 1.0 crossings agree to within floating-point precision.
- All existing physics engine tests continue to pass; 100% Jest/JaCoCo coverage maintained.

</details>

---

### S23-3 — Scope click values in DOPE ✅ Done (PR #213)

Adds a click-value selector (`#clickValue`: ¼/½/1 MOA, 0.1/0.05 MRAD, Custom… with `#clickValueCustom` in MOA) to the DOPE card. New `app/clicks.js` exports the pure `toClicks(angleMOA, clickMOA)` (1 MRAD = 3.43775 MOA). Every DOPE row gains **Elev Clicks** (`+N U` / `N D` / `0`) and, when wind is present, **Wind Clicks** (`N R` / `N L` / `0`, the dial correction — drift right is corrected by dialling left). A "¼ MOA clicks"-style note appears under the table and is included in COPY TEXT and print. Persisted as `bv_clickValue` / `bv_clickValueCustom` and included in profile save/load. 100% Jest coverage maintained.

---

### S23-4 — MV truing tool ✅ Done (PR #214)

Adds an **MV Truing** card to the Tools tab. Enter an observed range and drop (cm/in, or MOA; positive = below line of sight); `solveMV()` (exported from `app/tools.js`, bisection over 50–9999 m/s) finds the muzzle velocity that reproduces it using the selected bullet and the last simulation's atmosphere, zero range and sight height. The result shows the trued MV and its delta vs nominal; **Apply to bullet** saves a `<name> (trued)` custom bullet (re-applying refreshes it). Catalog bullets are never mutated. Errors surface from the engine and appear in `#truingError`; implausible solved MV values are rejected with an error message. 100% Jest coverage maintained.

---

### S23-5 — E2E: custom bullet, export/import, theme ✅ Done (PR #215)

Adds five Puppeteer tests to `tests/e2e/app.e2e.test.js`: custom bullet creation + simulation, empty-name save blocked, JSON export produces a `blob:` download link, JSON export → clean reload → import restores the custom bullet's results, and theme persistence across reload (theme is `<html data-theme>` + `bv_theme`, not a body class). Verified locally against the built `dist/` with Chromium (17/17 E2E tests pass).

---

## Sprint 24 — Tech Debt, E2E & BC Truing

---

### S24-2 — Include scope click settings in share URL ✅ Done (PR #217)

The share URL (`COPY LINK` / address bar) now carries `clickValue` (allow-list: `0.25moa`, `0.5moa`, `1moa`, `0.1mrad`, `0.05mrad`, `custom`) and, only when `clickValue=custom`, `clickValueCustom` (validated to (0, 100]). Invalid values are ignored on decode. On load the URL values override saved prefs and the custom-click input visibility is re-synced. 100% Jest coverage maintained.

---

### S24-3 — E2E coverage for Sprint 23 features ✅ Done (PR #218)

Adds four Puppeteer smoke tests to `tests/e2e/app.e2e.test.js`: MV temperature sensitivity → "Effective MV" stat line; transonic/subsonic Mach markers (or "Beyond max range") on the stat card; DOPE table "Elev Clicks" column after selecting ½ MOA; MV truing (Tools tab) producing a numeric trued MV with no error. 21/21 E2E tests pass locally against the built `dist/`.

---

### S24-4 — Standard drag formula and BRL G1/G5/G7 tables (ADR 011) ✅ Done (PRs #220, #221)

Implements the standard drag deceleration formula (`a = ρ_ratio · CD_TO_RETARD · Cd(M) · v² / BC`, constant `2.08551×10⁻⁴` ft⁻¹), replaces legacy interpolated tables with authoritative BRL G1 (79-row), G5 (76-row), and G7 (84-row) Mach-keyed `Cd` tables from `physics-tables.yaml`, adds G5/G7 BC model selection, sectional-density BC for custom drag tables, and `MIN_VEL_FPS=100` trajectory stop. BC back-calculator (`solveBC`) extended with feasibility probe. Zero-angle bracket expanded to 0.5 rad. `simulationCacheKey` differentiates G5/G7 BCs and diameter when twist or custom table is present. 100% Jest coverage maintained. See `contracts/engine-drag-calibration.md` and `contracts/adr-engine-drag-calibration.md`.

---

### S24-4b — BC truing tool ✅ Done (PR #219)

Adds `solveBC` (bisection solver, 0.05–1.5 G1/G7) and the BC Truing card (Tools tab) that mirrors the MV Truing card. Enter an observed drop at a known range → solver converges to the ballistic coefficient that reproduces it → Apply saves a `(trued-BC)` custom bullet. `applyMvSensitivity` is applied before solving so temperature-adjusted MV is held constant. Tests use a synthetic BC-dependent simulate (identical to the MV truing pattern) to work around the engine's near-uniform drag across BCs. A `_setBcLoadSimulate` test seam in `ballistics.js` injects the fake without touching production code. 1370 Jest tests, 100% coverage.

---

## Sprint 25 — Post-ADR 011 Follow-Through & Analysis Tools

**Sprint goal:** Shooters using the standard drag engine get a BC truing tool that works correctly in G7 mode, the physics changes are documented, and a regression net guards future engine changes. The new realistic drag physics unlocks higher-value analysis tools (effective range, range cards, FRHP) that were not worth building before.

Merge order guidance: S25-5 (`.md`-only, no devsecops) → S25-2 → S25-1 (adds G7 E2E after S25-2) → S25-9, S25-11 → S25-4, S25-6, S25-8, S25-12 in parallel → S25-3 and S25-7 after architect passes → S25-10, S25-14 after architect passes.

---

### S25-1 — E2E smoke tests for ADR 011 drag engine and BC truing tool · FE · Size S [Must Have] ✅ Done (PR #229)

**As a** developer maintaining the physics engine, **I want** Puppeteer smoke tests that verify the standard drag formula produces physically plausible drop and that BC truing resolves to a numeric result, **so that** a silent regression in the drag constants, the solver, or the BC truing wire-up is caught in CI before it reaches users.

**Acceptance criteria:**
- After a G1 simulation with the default `.308 Win 168gr` bullet at 500 m range and 100 m zero, the stat card or data table shows a drop between 150 cm and 450 cm below line of sight — ruling out the near-vacuum values the old engine produced.
- Switching the drag model selector to G7 and re-computing produces a drop value that differs from the G1 result by at least 2% — confirming the G7 Cd table is active.
- Opening the Tools tab, entering range 500 and an observed drop within the plausible envelope for the default bullet, clicking SOLVE BC, and waiting for the result shows a numeric G1 BC value with no error text in `#bcTruingError`.
- Clicking APPLY after a successful BC solve saves a custom bullet whose name ends in `(trued-BC)` and that bullet appears in the bullet list.
- Loading the app with clean `localStorage` (no `bv_physicsNotice` key) on a session that has never had any `(trued)` bullets does not display the re-truing notice.

**Dependencies:** none. G7 BC truing E2E test held until S25-2 merges.

---

### S25-2 — Fix BC truing to bisect over the active drag model's BC field · FE · Size S [Must Have] ✓ Done (PR #226)

**As a** shooter using G7 drag mode for catalog ammunition, **I want** BC truing to find a G7 ballistic coefficient that reproduces my observed drop, **so that** I can apply a trued G7 BC to my custom bullet rather than receiving a "Cannot converge" error.

**Bug:** `solveBC()` in `app/tools.js` always bisects over `ballisticCoefficient` (G1 field) regardless of `dragModel`. When `dragModel === 'G7'`, the engine reads `ballisticCoefficientG7` from the bullet and ignores the bisected G1 value → every trial produces the same drop → `fLo ≈ fHi` → returns `null`. G5 mode has the same structural problem. Existing Jest tests use a synthetic simulate keyed on `ballisticCoefficient` and do not catch the bug.

**Acceptance criteria:**
- `solveBC()` determines the BC field to bisect over from `req.dragModel`: `'G7' → ballisticCoefficientG7`, `'G5' → ballisticCoefficientG5`, otherwise `ballisticCoefficient`. Each simulation trial passes `{ ...base, [bcField]: bc }`.
- A Jest test with a synthetic simulate that reads `b.ballisticCoefficientG7` converges to a known G7 BC within 1% when `dragModel === 'G7'`. An equivalent G5 test also passes.
- The result display shows label `'G5'` when `dragModel === 'G5'` and the solved BC is non-null.
- `truedBcBulletFields()` and the `saveTrued` callback write the solved BC to the correct field (`ballisticCoefficientG7` or `ballisticCoefficientG5` as appropriate).
- `npm test` passes at 100/100/100/100.

**Notes for architect:** `saveTrued` callback in `app/ballistics.js` currently passes `(baseBullet, bc, useG7: boolean)`. Confirm the right change to `(baseBullet, bc, dragModel: string)` and count call sites before the builder starts.

---

### S25-3 — Catalog G5 BCs for all 37 rounds · FE · Size S [Should Have] ✓ Done (PR #231)

**As a** shooter comparing VLD boat-tail bullets using the G5 drag model, **I want** every catalog round to carry a G5 BC, **so that** selecting G5 drag actually uses the G5 Cd table rather than silently falling back to G1 for every built-in round.

**Acceptance criteria:**
- Every one of the 37 rounds in `app/data/bullets.yaml` carries a numeric `ballisticCoefficientG5` field, positive and less than the round's G1 `ballisticCoefficient`.
- `catalog-projection.cjs` includes `ballisticCoefficientG5`; `virtual:bullet-catalog` emits the field for all 37 rounds.
- A Jest test iterating all 37 rounds confirms type, positivity, and that it is less than the G1 BC.
- Selecting G5 drag for a catalog round produces `result.dragModel === 'G5'` (not G1 fallback); the model pill shows "MODEL: G5".
- `npm test` passes at 100/100/100/100 and `spa1-golden.json` passes unchanged.

**Notes for architect:** Key decision before builder starts — G5 BCs are rarely published directly by manufacturers. Options: (a) derive from G7 BC via established G5-to-G7 form-factor ratio (~1.20–1.25× for boattail spitzers); (b) source from JBM/py-ballisticcalc published tables; (c) block G5 for catalog bullets with a clear fallback indicator until authoritative data exists. Wrong G5 BCs harm shooters. Document derivation method in a contract or `bullets.yaml` comment before the builder starts.

**Dependencies:** S25-2 (so the truing tool correctly uses G5 BCs once they exist).

---

### S25-4 — Per-bullet supersonic limit annotations in multi-bullet compare mode · FE · Size XS [Should Have] ✓ Done (PR #243)

**As a** shooter comparing two bullets with different transonic thresholds, **I want** each bullet's supersonic limit annotated on the drop and velocity charts, **so that** I can see at a glance which comparison round is still supersonic at my intended engagement distance.

**Acceptance criteria:**
- When two or more bullets have different `supersonicLimitMeters` (within 5 m = same, draw one line), the drop and velocity charts show one vertical annotation line per bullet in that bullet's series color labeled "Trans. N m".
- Annotation labels stagger vertically when limits are within 20 m of each other to avoid overlap.
- When only one bullet is simulated, the existing single "SUPERSONIC ←" annotation behavior is preserved.
- `npm test` passes at 100/100/100/100.

**Notes:** `sonicAnn` and `dropAnns` in `app/charts.js` currently read only `results[0]`; this story iterates `results`.

---

### S25-5 — CHANGELOG update for Sprints 23–24 · DX · Size XS [Must Have] (`.md`-only — no devsecops) ✓ Done (PR #225)

**As a** developer or deployer checking what physics version is running in production, **I want** the `[Unreleased]` section of `CHANGELOG.md` to document every engine change since v3.0.0, **so that** I know all trajectory values changed when the standard drag formula was introduced.

**Acceptance criteria:**
- `[Unreleased]` gains an `### Added` block covering: temperature-aligned sound speed (S24-1, PR #216); transonic/subsonic Mach markers (S23-2, PR #212); MV truing tool (S23-4, PR #214); scope click values and share URL (S23-3/S24-2, PRs #213/#217); standard drag formula with BRL G1/G5/G7 Cd tables (ADR 011/S24-4, PRs #220/#221); G5 BC model selection; BC truing tool (S24-4b, PR #219); MV temperature sensitivity (S23-1, PR #211).
- `[Unreleased]` gains a `### Changed` block noting all previously computed trajectory values changed when the standard drag formula replaced the near-vacuum approximation; previously trued MV and BC custom bullets may need re-truing.
- `grep -c 'standard drag\|ADR 011\|BC truing' CHANGELOG.md` returns at least 2.
- `npx markdownlint CHANGELOG.md --config '{"MD013": false}'` exits 0.

---

### S25-6 — Wind hold per unit speed column in DOPE card · FE · Size S [Should Have] ✅ Done (PR #244)

**As a** long-range shooter whose field wind speed differs from my modeled wind speed, **I want** the DOPE card to show a "hold per 10 mph" (or per 10 kph) column, **so that** I can quickly scale my windage correction to any observed wind speed without mental arithmetic.

**Acceptance criteria:**
- DOPE table shows "Hold MOA/10 MPH" (metric: "Hold MOA/10 KPH") column immediately after the Wind MRAD column: `windDriftMOA ÷ (windSpeedInChosenUnits / 10)`, one decimal place. The header names the unit (user-accepted change from "Hold/10 MPH").
- The cell shows the correction, opposite to drift, as an unsigned value with a direction letter, matching Wind Clicks: right drift "2.9 L", left drift "2.9 R". A value that rounds to zero shows "0.0" with no letter.
- When the simulated wind speed, judged in the displayed unit, is below 5 km/h (metric) or 3 mph (imperial), the entire column (including header) is omitted from the table, COPY TEXT output, and printed card. A small tolerance keeps exactly 3 mph visible after unit conversion. The column is also omitted for imported results with no simulated speed and in a pure head or tail wind.
- Column is included in COPY TEXT and `@media print` layout.
- Column respects Metric / Imperial unit toggle.
- `npm test` passes at 100/100/100/100 including tests for the column value at a known wind speed, for absence when wind speed is zero, and for both sides of both light-wind limits.

---

### S25-7 — Multi-bullet sweep comparison · FE · Size M [Should Have] ✅ Done — PR #234

**As a** shooter comparing two or three loads, **I want** to sweep wind or altitude across all selected bullets simultaneously, **so that** I can see how each load performs across the sweep range without running sweep manually per bullet.

**Acceptance criteria:**
- When two or more bullets are selected and sweep mode is active, each bullet appears as a distinct series on the sweep drop, drift, and velocity charts (not just the first bullet as today).
- Each bullet's sweep series uses the same color as that bullet's main trajectory chart series.
- Sweep runs all bullets in parallel using the existing worker pool; `AbortSignal` cancellation applies to all in-flight requests.
- Partial results render as individual workers resolve (no "all or nothing" wait).
- Single-bullet behavior is unchanged.

**Notes for architect:** `buildSweepRequests` in `app/sweep.js` accepts a single `bulletId`. The extension loops over `ctx.bullets` and merges resulting `sweepResultsList` arrays into the chart renderer. The chart renderer (`renderSweepCharts`) needs a new multi-series variant or a legend scheme that separates bullet identity from sweep-step identity — architect must decide the data shape before the builder starts.

---

### S25-8 — Terminal / effective range calculator · Full · Size M [Should Have] ✅ Done (PR #246)

**As a** hunter, **I want** to see the exact range at which my load drops below the minimum ethical kinetic energy for my target game, **so that** I can make an ethical shot-distance decision from real physics rather than a rule-of-thumb chart.

**Acceptance criteria:**
- Tools tab gains an "Effective Range" card with an energy-threshold input (100–5000 ft-lbf, default 1500) and a game preset selector: Small Game (500), Deer (1500), Elk (2500), Large Bear (3000 ft-lbf). Selecting a preset populates the input; editing the input deselects the preset.
- Card shows the range (yards or meters per unit toggle) at which KE crosses the threshold, computed by re-simulating the trajectory at a fine step so it is accurate to one display unit whatever step is selected and never rounded up past the true crossing; if KE never drops below the threshold within `maxRange`, displays "> maxRange". No straight-line estimate is shown, including while the calculation is pending or if it fails. Results that cannot be re-simulated (imports) show "≥" the last stored point still at or above the threshold.
- When multiple bullets are selected, each bullet's effective range is shown in a compact per-row table (bullet name | range | energy at that range).
- Result updates live on every simulation rerun; no separate "Calculate" button.
- `npm test` passes at 100/100/100/100.

**Notes:** `energyJoules` is already in the packed `Float64Array` (POINT_STRIDE slot [3]). No new physics needed: the fine calculation reuses the existing physics worker.

---

### S25-9 — Profile file backup and restore · FE · Size M [Must Have] ✓ Done (PR #228)

**As a** shooter who moves to a new device, **I want** to export all saved profiles to a JSON file and import them on the new device, **so that** I do not have to re-enter every rifle profile manually.

**Acceptance criteria:**
- Profiles panel gains an "Export" button that downloads all saved profiles as `ballistics-profiles-YYYY-MM-DD.json` — a JSON array where every element passes `isValidProfile()`.
- An "Import" button opens a file picker restricted to `.json`; valid profiles are merged into existing storage. Name collisions (case-insensitive) prompt a "Replace existing?" confirmation before overwriting.
- Profiles that fail `isValidProfile()` are silently skipped; a summary toast shows "Imported N of M profiles".
- Import respects `MAX_PROFILES=20` limit; user is told how many were skipped and why if the merge would exceed it.
- `npm test` passes at 100/100/100/100.

**Notes for architect:** Confirm whether the name-collision confirmation is a modal or an inline confirmation row in the profiles list, and document that decision in a contract update before the builder starts.

---

### S25-10 — Share URL custom bullet embedding · FE · Size L [Should Have] ✅ Done (PR #232)

**As a** shooter who creates a custom load, **I want** to share a link that opens the exact configuration on a recipient's device, **so that** the recipient does not need to have the same custom bullet saved locally.

**Acceptance criteria:**
- When the share URL is generated and one or more selected bullets is a custom bullet, each is compact-encoded into the URL as one `cb=` query parameter per bullet.
- A share URL containing up to three custom bullets remains within 2048 characters total.
- On load, `cb=` parameters are decoded, validated, and injected into the in-memory bullet registry before the first simulation runs; they are NOT written to `localStorage` automatically.
- Bullets injected from a share URL display a "shared" badge in the bullet selector. A one-click "Save" action persists the bullet to `localStorage`.
- Malformed, oversized (> 512 chars per param), or schema-invalid `cb=` values are silently dropped; the app loads remaining state correctly.

**Notes for architect:** Key decisions before builder starts: (1) encoding format (compact abbreviations vs. Base64 JSON vs. bespoke binary); (2) which fields are required vs. optional; (3) injection whitelist for field names to prevent prototype-pollution during `JSON.parse`; (4) whether `cb=` params should be excluded from the existing `OWNED_KEYS` deduplication in `url-state.js`. The 2048-char URL budget is the binding constraint and must be verified against the encoding scheme before the builder starts.

---

### S25-11 — Atmospheric condition presets · FE · Size S [Must Have] ✓ Done (PR #227)

**As a** shooter adjusting for a known location or weather condition, **I want** to populate altitude, temperature, and pressure in one click, **so that** I do not have to look up and enter three numbers manually.

**Acceptance criteria:**
- Atmospheric inputs section gains a "Presets" dropdown with at least five entries: ISA Sea Level (15 °C, 1013.25 hPa, 0 m), Denver (1 °C, 843 hPa, 1609 m), Cold Morning (−10 °C, 1013 hPa, 0 m), Hot Desert (40 °C, 980 hPa, 300 m), Mile High + Hot (30 °C, 843 hPa, 1609 m).
- Selecting a preset populates altitude, temperature, and `pressureHpa`; `humidityPercent` is not changed.
- After any manual edit to any atmospheric field, the active-preset indicator clears.
- Preset selection is NOT included in profiles or share URLs.
- Preset definitions live in a single exported constant in a new `app/presets.js` module so future presets require no UI changes.

---

### S25-12 — Printable step-interval range card · FE · Size M [Should Have] ✅ Done (PR #249)

**As a** shooter heading to the range, **I want** to print a clean single-page data card at every step interval, **so that** I have drop, drift, and energy without manually entering individual distances in the DOPE tool.

**Acceptance criteria:**
- A "Range Card" section (distinct from the custom-distance DOPE card) renders a table from 0 to `maxRange` at the current `step` interval showing: range (yd or m), drop (MOA and in/cm), wind drift (MOA and in/cm at current wind input), velocity (fps or m/s), energy (ft-lbf or J).
- If multiple bullets are selected, each bullet is a separate section with its name as a heading row; a single "Print" action covers all sections.
- Clicking "Print" triggers `window.print()`. An `@media print` rule hides all UI chrome outside the range card container.
- Table updates live when any simulation parameter changes; no separate "Generate" button.
- Accessible: `<th scope="col">` headers, keyboard-focusable print button, respects unit toggle.

**Notes for architect:** Trajectory data is already in the packed `Float64Array` (slots: [0] rangeMeters, [1] dropCm, [2] velocityMps, [3] energyJoules, [4] windDriftCm). Architect should decide whether range card rendering lives in `table.js` as a new export or in a new `range-card.js` module.

---

### S25-13 — Drag curve (Cd vs Mach) preview for custom bullets · FE · Size M [Could Have] ✅ Done (PR #248)

**As an** advanced user importing a custom drag CSV, **I want** to see a preview of my Cd values before saving, **so that** I can catch data entry errors that would otherwise silently produce wrong trajectories.

**Acceptance criteria:**
- After a custom drag CSV is successfully parsed (before it is saved), a "Cd curve preview" chart appears showing the user's data points as Cd (y-axis) vs Mach (x-axis) using the existing Chart.js instance.
- A dashed reference overlay shows the standard G1 Cd curve. A three-way toggle (G1/G5/G7) switches the reference overlay; defaults to G1.
- Data points where Cd < 0.1 or Cd > 1.5 are rendered in red with a hover tooltip "Unusual value — verify source data."
- The same preview chart is accessible from the custom bullet detail/edit view for bullets that already have a saved drag table.
- The preview renders immediately from the parsed CSV data alone (no full simulation run required).

**Notes for architect:** The compiled G1/G5/G7 `Float64Array` drag tables already exist in `engine.ts`. A read-only accessor returning `{mach, cd}[]` pairs needs to be exposed — decide whether to export a thin function from `engine.ts` or add a new `app/drag-tables.js` re-export module so the frontend can consume the table data without importing from the TypeScript physics module.

---

### S25-14 — First-round hit probability (FRHP) card · Full · Size L [Could Have] ✅ Done (PR #233)

**As a** precision shooter, **I want** to enter my system's expected dispersion and a target size to see at what range my first-round hit probability drops below 95%, **so that** I can derive a true effective-range verdict from real physics rather than a rule-of-thumb chart.

**Acceptance criteria:**
- Tools tab gains an "FRHP" card with two inputs: target diameter (1–100 in or 2.5–250 cm per unit toggle, default 10 in / 25 cm) and system dispersion (0.1–10 MOA, default 1.0 MOA). Both validate inline.
- Card shows FRHP % at the current zero range and at each step-interval range to `maxRange`; the 95% and 50% crossover ranges are highlighted or labeled.
- FRHP is computed on the main thread synchronously using Variant B (Rayleigh formula): `P = 1 − exp(−x²)` where `x = r_target_m / (√2 · σ_linear_m)`, per architect Q1 decision. (Note: original story described an erf/1D Gaussian formula; the architect selected Variant B at Q1.)
- When multiple bullets are selected, each bullet's 95% crossover range is shown as a single comparison row; the full per-range table shows only the first selected bullet.
- Card updates live on every simulation rerun and whenever either input changes.

**Notes for architect:** Key decisions before builder starts: (1) UX treatment of the per-range table vs. sparkline on mobile viewports; (2) whether the circular Gaussian assumption is called out explicitly in a tooltip; (3) whether to use a native JS Horner-series `erf` approximation (error < 1.5×10⁻⁷) — the codebase currently has no `erf` implementation. Architect must provide the formula constant derivation and the `erf` approximation in a contract so both the builder and test author use the same reference.

---

### ~~BUG-WIND-DIR · Wind drift and DOPE wind clicks reversed · FE / Physics · Size XS [Must Have, safety]~~ ✅ Done (PR #247)

Wind direction is where the wind comes from, but wind from the right produced rightward drift and "dial L". The engine sign is flipped (positive drift = right), the E/W menu labels and tooltip are corrected, and direction is pinned by `tests/wind-direction.test.js`.

---

### ~~ELEV-2 · Line-of-sight elevation: versioned result files and interface · FE · Size M [Must Have, safety]~~ ✅ Done (PR #252)

UI and file half of the line-of-sight fix (contract `contracts/elevation-line-of-sight.md` §6–§10, ADR 012); ships together with ELEV-1 (engine). JSON exports carry `exportVersion: 2`; older files are corrected only under the contract's rules and are otherwise hidden; a one-time notice tells returning users to discard old DOPE cards; truing and the BC back-calculator require a range beyond the zero; the muzzle row shows no angles.

**Follow-up:** set `lastReq` only after a successful run (§10.3).

---

### ~~ELEV-1 · Drop measured from the line of sight (engine) · Physics · Size M [Must Have, safety]~~ ✅ Done (PR #253)

The engine reported bore-line drop as line-of-sight drop, so elevation corrections made shots land about 2–4 MOA high. `dropCm` and the maximum ordinate are now measured from the line of sight, the rifle is zeroed on level ground with inclined shots integrated in the line-of-sight frame, `solveBC` uses the same frame (range beyond 100 m), and position is integrated by full RK4. Contract: `contracts/elevation-line-of-sight.md`. Ships to `main` together with the ELEV-2 files and UI work.

---

### ~~ENG-TRAIL-ROW · Phase-dependent extra row past maximum range · Physics · Size XS [Could Have, low priority]~~ ✅ Done

`integrateTrajectoryFps` sometimes emits one extra row at `maxRange + step`: only when an integration step lands within 0.01 yd of the loop's exit. The row reaches the table, chart and exports. Resolved in Sprint 29 (`contracts/engine-accuracy.md` §2.2, `ENG-TRAIL-ROW`): sampling stops via `done` once a row at or past `maxRangeYd − 0.01` is emitted, keeping the non-dividing bracketing row while eliminating the phase-dependent trailing row (`223-rem-55gr condB G7`: 42 → 41 rows; 200-run phase sweep: 12/200 → 0/200).

---

### ~~RANGE-IMPORT-CAP · Range card caps every imported bullet at the first one's max range · FE · Size XS [Could Have, low priority]~~ ✅ Done

An imported file whose results have different max ranges (hand-edited or merged; the app writes one per file) cut later bullets' rows at the first result's limit. The card now caps each result at `r.request?.maxRangeMeters ?? r.maxRangeMeters`, as the charts do, with mixed-range tests. The contract text is amended separately by the architect: `contracts/s25-12-range-card.md` §4.2 step 3 (including its stale "fall back to `req`" text) and the stale `s25-12` 1.1.0 references in `contracts/elevation-line-of-sight.md`.

---

### ~~BUG-SWEEP-MULTI · Sweep draws nothing when two or more bullets are selected · FE · Size XS [Must Have]~~ ✅ Done (PR #256)

Live regression from S25-7. In `renderSweepCharts` (`app/sweep.js`) the multi-bullet legend's `generateLabels` reads `_getChartMeta(def.id).sweepHidden`, but the metadata is stored by `_setChartEntry` only after `new ChartCtor(...)` returns. Chart.js calls `generateLabels` inside the constructor, so it throws `TypeError: Cannot read properties of undefined (reading 'sweepHidden')` (reproduced with chart.js 4.6.1). Fix: have the legend callbacks use the local `sweepHidden` object, or store the metadata first. Tests missed it because the mock chart never calls `generateLabels` during construction and the E2E sweep selects one bullet; add both a unit test that does and a two-bullet E2E sweep.

---

### ~~BUG-SWEEP-DRAG-TABLE · Sweeps ignore a custom bullet's drag table · FE · Size S [Must Have]~~ ✅ Done (PR #264)

Normal runs add `customDragTable` to each bullet's request, but `buildSweepRequests` and `runSweep` in `app/sweep.js` did not, so a custom bullet was swept with the dropdown G-model and its stored BC, and nothing told the user. A review probe (6.5 mm, 140 gr, 820 m/s, 1000 m, table with 10% more drag than the BC implies) showed about 72 cm (6%) less drop and 13% less drift. Fixed: `buildSweepRequests` takes the bullet lookup and adds the table to every step of every bullet that has one (single and multi-bullet, wind, altitude and temperature sweeps), so `result.dragModel` reads `custom`. The simulation cache key already includes the table; a test now pins that. No two-bullet or custom-table E2E case was added for the table: the chart pixels do not expose the drag model, and the two-bullet sweep E2E already exists (BUG-SWEEP-MULTI).

---

### ~~BUG-SWEEP-STATE · Sweep state goes stale after a deselect, a run, or Clear · FE · Size S [Should Have]~~ ✅ Done (PR #264)

(1) Deselecting every bullet with auto-compute on did not cancel a running sweep: it finished, re-entered sweep mode and redrew with nothing selected. (2) A normal run that replaced a sweep left the button on "SWEEPING..." and left sweep mode and Clear Sweep in place. (3) Clicking Sweep while Clear Sweep's redraw was still loading could draw the old results over the new sweep. (4) Clear Sweep with no simulation run left the sweep charts on screen (the `istanbul ignore` in `clearSweep` assumed this could not happen). Fixed: a deselect aborts the running sweep and resets the label, Clear button and sweep state; a run resets the label when it starts and leaves sweep mode when it commits; `clearSweep` hands its redraw an abort signal that a new sweep (or a second Clear) cancels, honoured by `renderResults` and `renderCharts`; with nothing to redraw, `clearSweep` removes the sweep charts and shows the empty state.

---

### ~~BUG-LASTREQ · A failed run leaves its settings in use · FE · Size S [Should Have]~~ ✅ Done

`lastReq` is set only when a run succeeds, and redraws of imported results (unit toggle, clearing a sweep) get no request: the chart subtitles read "zero range not recorded" and "wind not recorded", and the hit probability table marks no zero row. Truing and sweeps act on the selected bullets, so they keep using the last successful run after an import (`contracts/elevation-line-of-sight.md` §10.3).

---

### ~~BUG-STALE-TOOLS · Tool cards and sweeps keep old content · FE · Size S [Should Have]~~ ✅ Done

With auto-compute on, deselecting every bullet empties only the Effective Range card; the DOPE, MPBR, hit probability and range cards keep showing, and can print, the old bullets. A unit toggle during a sweep updates the range card but leaves the DOPE, MPBR and hit probability cards in the old units. `clearSweep` also does not abort a sweep that is still running, so it can re-enter sweep mode after being cleared.

`clearSweep` abort fixed in PR #256; both tool-card items (empty on deselect-all, unit toggle redraw during a sweep) fixed in PR #257.

---

### ~~UX-DOPE-WIND-SIGN · DOPE card mixes drift direction and correction direction · FE · Size S [Should Have]~~ ✅ Done (PR #265)

Chose labelling over changing numbers or signs. DOPE card headers are now "Drift MOA" and "Drift MRAD" with a note that + means the bullet drifts right in those columns and that Wind Clicks show the correction to dial (Hold is named only when that column is shown). The range card has a legend ("Drift and Drift MOA columns: + = bullet drifts right.") hidden until it has results, and the Data table, crosshair readout, wind and sweep wind charts, CSV and Markdown headers state "+ = right". Still open: the architect to update the contract strings that quote the old headers.

---

### ~~UX-DOPE-PRINT · Two-bullet DOPE card is cut off when printed · FE · Size S [Should Have]~~ ✅ Done

A two-bullet DOPE card needed about 830 px against about 500 px on A5. Print now stacks one table per bullet (landscape A5, about 730 px, would still have clipped). Measured in headless Chrome print media: two bullets with every column fit A5 (498 px) and Letter (755 px) on one page. Firefox, Safari and a physical printer remain with QA-PRINT-BROWSERS.

---

### ~~QA-PRINT-BROWSERS · Check printing and drag preview outside Chrome · QA · Size XS [Should Have]~~ ✅ Done

Firefox, Safari and a physical printer (A5 and A4), plus the drag curve preview in Firefox and Safari (S25-13), were checked manually by the maintainer after the release; the range card print (`contracts/s25-12-range-card.md` §5.1a) had earlier been verified only in headless Chrome.

---

### ~~A11Y-DARK-CONTRAST · Dark theme secondary text and chart axes are below WCAG AA · FE · Size S [Should Have]~~ ✅ Done

`--text-dim` (`#4a7080`) measured about 3.2–3.7:1 and the chart axis colour (`#3a5060`) about 2.0–2.3:1 on the dark panels. Now `--text-dim` and axis text are `#7397ac` (5.5–6.3:1) and the axis line `#5a7e92` (3.9:1 on the panel); the light theme keeps `#3a5060` axis text (8.4:1). Axis colours moved to `axisStyle()` in `app/charts.js`, which S26-3 can extend. Still open: the "MAX ORD" / "PEAK" annotation labels (about 2.6:1 in dark), and the architect to update the literal `#3a5060` in `contracts/s25-13-drag-preview.md`.

---

### ~~ENG-CORIOLIS · Coriolis and Eötvös deflections overstated at long range · Physics · Size S [Should Have]~~ ✅ Done

Resolved in Sprint 29 (`contracts/engine-accuracy.md` §2.4, ADR 013): `coriolisDeflectionCm` (including the vertical-velocity sideways term `−2Ω·cos λ·cos az·w`) and opt-in `coriolisVerticalCm` are integrated as drag-coupled first-order linear perturbations inside the RK4 loop using existing stage velocities and drag factors `k1…k4`. Verified against the full 3D `−2Ω × v` reference.

---

### ~~ENG-INCLINE-WIND · Wind drift slightly off on inclined shots · Physics · Size S [Could Have]~~ ✅ Done

Resolved in Sprint 29 (`contracts/engine-accuracy.md` §2.3, ADR 013): `integrateTrajectoryFps` computes vacuum TOF using earth-horizontal distance `X_h = x·cos φ − y·sin φ` and initial horizontal speed `u_h0 = vx₀·cos φ − vy₀·sin φ`, matching full 3D crosswind ODE integration on inclines while leaving level fire bit-identical.

---

### ~~ENG-ZERO-INTERP · Zero placed up to one integration step past the requested range · Physics · Size XS [Could Have]~~ ✅ Done

Resolved in Sprint 29 (`contracts/engine-accuracy.md` §2.5, ADR 013): `evalHeightAtZero` linearly interpolates height between the two RK4 steps bracketing `zeroFt` (worst level-fire zero path error measured at `1.57e-5` cm against a `1e-4` cm gate).

---

### ~~ENG-SOLVEBC-BOUNDS · BC back-calculator has no upper limit on range or altitude · Physics · Size XS [Could Have]~~ ✅ Done

Resolved in Sprint 29 (`contracts/engine-accuracy.md` §2.1, ADR 013): `solveBC` rejects `rangeM > 5000` and `altM > 10000` by returning `null`.

---

### ~~IO-IMPORT-TEMP · Imported results assume 15 °C for Mach values · FE · Size XS [Could Have]~~ ✅ Done

Import keeps a validated top-level `temperatureC` (−50 to 60 °C), as is done for `maxRangeMeters`, and `resultSpeedOfSound` (`app/mach.js`) reads it. Architect: add the field to the result format in `contracts/elevation-line-of-sight.md` §6.1.

---

### ~~UX-SHARE-COPY · Shared bullet badge and messages differ from the contract · FE · Size XS [Could Have]~~ ✅ Done

The badge sits between name and specs with no `aria-label`, the round filter matches it, the Save button carries the contract's accessible name, save toasts use curly quotes, and tests cover the invisible code points stripped from shared names (`contracts/s25-10-share-url-custom-bullets.md` §6.1, §6.2).

**Follow-up (outside this story):** the code still differs from §6.1 in card order (shared cards render after saved ones) and in the blocked-storage state (the Save button is not disabled and has no title); §6.2 step 2 and the §6.2 step 8 roving-tabindex sync are also absent.

---

## Sprint 26 — App Experience Optimization

**Sprint Goal:** Eliminate mobile, layout, light-theme, keyboard-accessibility, and daily workflow friction across the SPA so desktop and field-mobile shooters get scrollable panels at every viewport, legible charts in both themes, actionable hover/tap holdovers, organized parameters, frictionless DOPE/truing tools, and clear visual feedback — while preserving 100/100/100/100 Jest coverage, `knip` cleanliness, and strict CSP compliance.

**Measured post-Sprint-24 UX & layout baseline (`main` @ `596df07`):**
- **Viewport clipping & mobile controls (`app/ballistics.css`):** `.main` (`lines 637–643`) sets `overflow: hidden` inside `height: calc(100dvh - 70px)`, while `.tools-panel` (`lines 1218–1222`) lacks `flex: 1; min-height: 0; overflow-y: auto` — clipping lower cards among the 7 Tools cards with no scrollbar. At `@media (max-width: 500px)` (`line 948`), `.header-status { display: none }` hides `#unitToggle` (Metric/Imperial), `#themeToggle` (Light/Dark for outdoor glare), and `#modelStatus` on phones. `.sidebar-tools` (`lines 276–283`) uses `position: sticky; bottom: 0` without bounded height/scroll, causing `#customBulletForm` (~420 px tall) to cover the sidebar and clip fields on shorter viewports. At `≤ 900px`, the slide-up `.sidebar` sheet (`lines 885–900`) covers `#paramsToggle` and provides neither an in-drawer Close/Done button, `Escape`-to-close, `aria-expanded`, nor focus restoration.
- **Light-theme chart legibility & Range Readout (`app/charts.js`, `app/prefs.js`):** `buildChartConfig()` (`lines 536–586`), `adjustChart` (`lines 955–958`), and `crosshairPlugin` (`line 134`) hardcode dark-theme palette values (`legend.labels.color: '#c8dde8'` → **1.36:1** contrast on `#ffffff` light panels; ticks/titles `#3a5060`; grid `rgba(30,48,64,0.6)`), and `_applyChartTheme()` (`lines 709–724`) updates only tooltips. `initThemeToggle()` (`app/prefs.js:306`) ignores `prefers-color-scheme: light` when `bv_theme` is unset. `#rangeReadout` (`app/index.html:368–386`, `app/charts.js:182–256`) omits MOA/MRAD elevation holdovers, appends unlabelled `<td>` cells (`spinCell`, `corCell`) without matching `<th>` headers when Spin Drift or Coriolis are active, and `_attachTouchForwarder()` (`line 145`) forwards `touchmove` but not single-tap `touchstart`.
- **Keyboard semantics, navigation & visual feedback (`app/index.html`, `app/ballistics.js`, `app/prefs.js`):** `.tabs` (`app/index.html:336–340`) uses non-focusable `<div>`s with no `role="tablist"`/`tab`/`tabpanel` or arrow-key support, and active tab state is lost on reload. `.export-dropdown` (`lines 318–325`) lacks `type="button"`, `aria-expanded`, `Escape` close, close-on-selection, and empty-state `disabled`, while `#exportCsvBtn` (`line 388`) exports a legacy 5-column `Drop (m)` CSV (`exportTrajectoryCSV`) inconsistent with the sidebar's 10-column unit-aware `exportCSV`. Since `UX-11` removed `#runBtn`, in-flight worker simulations and initial Chart.js chunk loads show zero visual busy indicator, and `showToast()` (`app/prefs.js:152–163`) uses untracked `setTimeout`s that truncate rapid consecutive toasts.
- **Sidebar & Tools ergonomics (`app/index.html`, `app/tools.js`, `app/custom-bullets.js`):** `.params` (`lines 91–194`) flattens 17 inputs without grouping, a Reset button, `<label for>` on 8 controls, or keyboard/touch-accessible `ℹ` tooltips. `#customBulletForm` forces Imperial-only (`gr`, `in`, `fps`) entry with no "Copy from round…" starter. `#dopeCard` (`app/tools.js:173–237`) has no way to remove/reset distances, does not convert distances on unit toggle, and gives no toast on `COPY TEXT`. `#bcCalcCard` uses negative drop (`-45.0`) adjacent to positive-drop MV/BC Truing cards (`45.0`), requires manual re-entry of active round/atmosphere specs, and MOA/MRAD + Unit Converter require manual button clicks instead of reactive updates.

**Merge & execution order:**
- **Wave 1 — Core Layout, Mobile & Visual Polish (`[Must Have]`):** `S26-1` (Tools scroll, `≤500px` header controls, sticky custom-bullet form overflow) → `S26-2` (mobile drawer close/Escape/ARIA/focus) & `S26-3` (light/dark Chart.js theme fidelity + `prefers-color-scheme`) & `S26-4` (Range Readout MOA/MRAD, header parity & tap-to-inspect) in parallel.
- **Wave 2 — Accessibility, Navigation & Feedback (`[Must Have]`):** `S26-5` (ARIA `tablist` + URL tab state + Export menu keyboard UX & unified CSV) → `S26-6` (non-blocking compute indicator & race-free `showToast`).
- **Wave 3 — Sidebar & Tools Workflow Ergonomics (`[Should Have]`):** `S26-7` (grouped/collapsible parameters, Reset defaults, inline validation & accessible `ℹ` tips), `S26-8` (unit-aware Custom Bullet form + clone starter), `S26-9` (DOPE distance delete/reset/copy toast, BC prefill & drop-sign consistency, live calculators) in parallel.
- **Wave 4 — Catalog Filtering & E2E UX Gate (`[Could Have]`):** `S26-10` (quick-filter chips & Puppeteer mobile/UX regression suite, stacked after Waves 1–3).

---

### ~~S26-1 — Fix Tools tab scrolling, `≤ 500px` mobile header controls & sticky custom-bullet form overflow · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** shooter on a phone or laptop screen, **I want** every card in the Tools tab, the Metric/Imperial and Light/Dark toggles in the mobile header, and the full Custom Bullet form to remain reachable without clipping, **so that** core app controls never disappear off-screen.

**Work items:**
1. **`app/ballistics.css` (`.tools-panel`, `lines 1218–1222`):** Update `.tools-panel.active` to `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;` so `#toolsPanel` scrolls independently inside `.main` (`overflow: hidden`), while keeping the `@media print` override (`display: block !important; overflow: visible`) intact.
2. **`app/ballistics.css` (`@media (max-width: 500px)`, `line 948`):** Remove `.header-status { display: none; }`. Style `.header-status` compactly (`gap: 6px; flex-shrink: 0`) so `#unitToggle` and `#themeToggle` remain visible and tappable on narrow phone viewports (`≤ 500px`), hiding or compacting `.status-pill` only if horizontal space requires.
3. **`app/ballistics.css` (`.sidebar-tools`, `lines 276–283`):** Bound `.sidebar-tools` when `#customBulletForm` is expanded (e.g., `max-height: min(65dvh, 460px); overflow-y: auto; overscroll-behavior: contain;` or releasing `position: sticky` when `#customBulletForm:not([hidden])`) so all 8 custom-bullet fields, CSV upload, and `SAVE`/`CANCEL` buttons can be scrolled into view on `≤ 900px` desktop heights and inside the `80vh` mobile drawer.
4. **`tests/css-perf.test.js`:** Add regression assertions verifying `.tools-panel.active` sets `overflow-y: auto`, `@media (max-width: 500px)` does not set `.header-status { display: none }`, and all existing `CLN-4` CSS token/keyframe hygiene checks pass.

**Coverage:** 100% Jest (`tests/css-perf.test.js`).

**Acceptance criteria:**
- On a `1280×720` or `375×667` viewport, activating `#tab-tools` allows scrolling from `COME-UPS / DOPE` all the way down to `Unit Converter`.
- At `375×667`, `#unitToggle` and `#themeToggle` are visible (`display !== 'none'`) and functional in `<header>`.
- Opening `+ ADD CUSTOM BULLET` on a `375×667` or `1280×700` viewport allows scrolling to `#customBulletSaveBtn` and `#customBulletCancelBtn` without clipping.
- `npm test`, `npm run knip`, and `npm run build` pass at 100/100/100/100.

**Dependencies:** None.

---

### ~~S26-2 — Mobile parameter drawer ergonomics: close button, `Escape` key, ARIA state & focus management · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** mobile shooter adjusting parameters in the slide-up drawer (`≤ 900px`), **I want** an explicit Done/Close button inside the drawer, `Escape` key dismissal, and proper screen-reader/focus state, **so that** I do not have to hunt for the small backdrop strip above the `80vh` sheet to return to my charts.

**Work items:**
1. **`app/index.html` & `app/ballistics.css`:**
   - Add `type="button" aria-controls="sidebar" aria-expanded="false"` to `#paramsToggle` (`line 602`).
   - Add a compact mobile-only header bar at the top of `#sidebar` (`<div class="sidebar-drawer-header"><span class="sidebar-drawer-title">Setup &amp; Parameters</span><button type="button" id="sidebarCloseBtn" class="sidebar-close-btn" aria-label="Close parameters">✕ DONE</button></div>`), hidden on desktop (`@media (min-width: 901px) { .sidebar-drawer-header { display: none; } }`) and sticky at `top: 0` inside `.sidebar` on `≤ 900px` with `min-height: 44px` touch target on coarse pointers.
2. **`app/ballistics.js` (`openSidebar` / `closeSidebar` / `init`):**
   - Sync `aria-expanded="true"` / `"false"` on `#paramsToggle` inside `openSidebar()` and `closeSidebar()`.
   - When opening the drawer, move focus to `#sidebarCloseBtn`; when closing (via `#sidebarCloseBtn`, `#sidebarBackdrop`, or `Escape`), return focus to `#paramsToggle` if focus was inside `#sidebar`.
   - Wire `#sidebarCloseBtn` click and a document `keydown` listener (`{ signal }`) that calls `closeSidebar()` on `Escape` whenever `#sidebar.classList.contains('open')`.
3. **`tests/ballistics.test.js`:** Test `openSidebar()` / `closeSidebar()` `aria-expanded` transitions, `#sidebarCloseBtn` click, `Escape` key dismissal when open (and no-op when closed), and focus restoration to `#paramsToggle`.

**Coverage:** 100% Jest (`tests/ballistics.test.js`).

**Acceptance criteria:**
- Tapping `#paramsToggle` at `≤ 900px` opens `#sidebar`, sets `aria-expanded="true"`, and reveals `#sidebarCloseBtn` at the top of the sheet.
- Clicking `#sidebarCloseBtn`, clicking `#sidebarBackdrop`, or pressing `Escape` closes `#sidebar`, sets `aria-expanded="false"`, and restores focus cleanly.
- Desktop layout (`≥ 901px`) shows no `.sidebar-drawer-header`.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (merges cleanly after `S26-1`).

---

### ~~S26-3 — Full light/dark theme fidelity for Chart.js canvases, crosshair & `prefers-color-scheme` · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** shooter using Light Mode outdoors in bright sunlight, **I want** chart legends, axis titles, tick labels, gridlines, and the hover crosshair to render with high-contrast light-theme colors — and for first-time visits to honor my OS color-scheme preference — **so that** charts are legible without manually toggling or squinting at pale `#c8dde8` labels on a white background.

**Work items:**
1. **`app/charts.js`:**
   - Add an exported `getChartThemePalette(theme)` helper returning WCAG AA-compliant colors for `'dark'` and `'light'` (`legendColor`, `axisTitleColor`, `tickColor`, `gridColor`, `tooltipBg`, `tooltipBorder`, `tooltipTitle`, `tooltipBody`, `crosshairColor`, `crosshairPinnedColor`, `maxOrdAnnotationColor`).
   - Read active theme (`document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'`) inside `buildChartConfig()`, `renderCharts()` (`adjustChart` scales `x`, `yMoa`, `yMrad` and `ORD_COLOR`), `renderSweepCharts()`, and `crosshairPlugin.afterDraw`.
   - Expand `_applyChartTheme(theme)` (`lines 709–724`) to update `legend.labels.color`, every scale's `title.color`, `ticks.color`, and `grid.color` (preserving `drawOnChartArea: false` on `yMrad`), and tooltip colors across all live `charts` instances before calling `chart.update('none')`.
2. **`app/prefs.js` (`initThemeToggle` & `applyTheme`, `lines 258–318`):**
   - When `safeGetItem(THEME_KEY)` is `null`, fall back to `window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark'`.
   - In `applyTheme(theme)`, update `<meta name="theme-color">` `content` (`#0d1218` / `#00d4ff` for dark vs `#e2e8f0` for light) when present so mobile browser chrome matches the active theme.
3. **`tests/charts.test.js` & `tests/prefs.test.js`:** Add unit tests verifying light-mode initial chart creation, `_applyChartTheme('light')` / `_applyChartTheme('dark')` updates on legend + scales + `yMrad` grid guard + crosshair color, and `prefers-color-scheme: light` first-visit detection when `bv_theme` is absent.

**Coverage:** 100% Jest (`tests/charts.test.js`, `tests/prefs.test.js`).

**Acceptance criteria:**
- Toggling `#themeToggle` to Light Mode updates legend labels, axis titles/ticks, gridlines, crosshair, and tooltips on all 5 trajectory charts (and sweep charts when active) to ≥ 4.5:1 text contrast on `#ffffff`.
- Loading the app in Light Mode from `localStorage` or OS `prefers-color-scheme: light` initializes charts directly with the light palette.
- `npm test` and `tests/e2e/app.e2e.test.js` (note existing theme-persistence E2E test sets/checks `<html data-theme>` and `bv_theme`) pass at 100/100/100/100.

**Dependencies:** None.

---

### ~~S26-4 — Interactive Range Readout upgrade: MOA/MRAD holdovers, dynamic header parity & mobile tap-to-inspect · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** shooter scrubbing or tapping a trajectory chart, **I want** the Range Readout bar to show elevation MOA/MRAD adjustments alongside drop, keep table headers aligned when Spin Drift or Coriolis are active, and respond to single taps on touchscreens, **so that** I can read exact scope come-ups at any range on desktop or mobile.

**Work items:**
1. **`app/index.html` (`#rangeReadout`, `lines 368–386`) & `app/charts.js` (`_buildReadoutRow`, `updateReadout`, `lines 157–256`):**
   - Add `<th>Elev</th>` to `.readout-table thead tr` (after `Drop`) and populate an `elevCell` per row in `updateReadout()` using `computeAdjustments(p.dropCm, p.rangeMeters)` formatted concisely (e.g., `+8.4 MOA / +2.4 MRAD`, `0.0 MOA / 0.0 MRAD` at zero/muzzle).
   - Add `<th id="readoutSpinHeader" hidden>Spin Drift</th>` and `<th id="readoutCorHeader" hidden>Coriolis</th>` to `.readout-table thead tr`. In `updateReadout()`, toggle `hidden` on both headers based on whether any active result at `dataIndex` has `spinDriftCm > 0` or `coriolisDeflectionCm != null`, ensuring every visible row appends matching `<td>` cells so `thead` and `tbody` column counts are always identical; format cell text as concise signed values (`+3.2 cm`) rather than repeating `"Spin Drift:"` inside `<td>`.
   - Add `type="button" aria-pressed="false"` to `#readoutPin` and sync `aria-pressed` in `_handleChartClick()`, `toggleReadoutPin()`, and `resetCrosshairState()`.
2. **`app/charts.js` (`_attachTouchForwarder`, `lines 145–153`):** Forward `touchstart` (when `e.touches.length === 1`) in addition to `touchmove` (`{ passive: true }`) so tapping a point on a mobile canvas immediately updates the crosshair and `#rangeReadout`.
3. **`tests/charts.test.js`:** Assert `Elev` MOA/MRAD cell output, exact `<th>` vs `<td>` column-count parity across combinations of Spin Drift and Coriolis (including multi-bullet comparisons where only one bullet has spin drift), `#readoutPin` `aria-pressed` state, and `touchstart` forwarding.

**Coverage:** 100% Jest (`tests/charts.test.js`).

**Acceptance criteria:**
- Hovering or tapping any trajectory chart displays `Elev` (`MOA / MRAD`) for every active round in `#rangeReadout`.
- `.readout-table` `<thead>` visible `<th>` count always equals each visible `<tbody>` row's `<td>` count whether Spin Drift and Coriolis are off, individually enabled, or both enabled.
- `#readoutPin` toggles `aria-pressed="true"` / `"false"` accurately when pinning/unpinning via chart click or button click.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None (pairs cleanly with `S26-3`).

---

### ~~S26-5 — Accessible WAI-ARIA tabs, active-tab URL state, Export menu keyboard UX & unified CSV export · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** keyboard or power user switching between Charts, Data Table, and Tools or exporting data, **I want** standard ARIA tab navigation, view persistence across reloads, keyboard-operable Export controls, and one consistent CSV format, **so that** every workspace view and export action works predictably with keyboard and mouse.

**Work items:**
1. **`app/index.html`, `app/ballistics.css` & `app/ballistics.js` (Tabs):**
   - Convert `#tab-charts`, `#tab-data`, and `#tab-tools` (`app/index.html:336–340`) from `<div>` to `<button type="button" role="tab">` inside `<div class="tabs" role="tablist" aria-label="Workspace views">`, preserving their exact IDs and `.tab` / `.active` classes (`background: none; border-top/left/right: none` in CSS so visual appearance is unchanged).
   - Add `aria-selected`, `aria-controls`, and roving `tabindex` (`"0"` on active tab, `"-1"` on inactive tabs), plus `role="tabpanel"` and `aria-labelledby` on `#chartsPanel`, `#dataPanel`, and `#toolsPanel`.
   - Add `ArrowRight`, `ArrowLeft`, `Home`, and `End` keydown navigation on `.tabs` calling `switchTab()` and moving focus to the newly activated tab.
2. **`app/url-state.js` & `app/ballistics.js` (Active tab persistence):**
   - Add optional `tab` (`'charts' | 'data' | 'tools'`, omitted from URL when `'charts'`) to `URL_PARAM_KEYS` / `OPTIONAL_URL_KEYS` / `VALIDATORS` in `app/url-state.js`.
   - Restore non-default `fromUrl.params.tab` during `init()` via `switchTab()`, and call `syncUrl()` inside `switchTab()`.
3. **`app/index.html`, `app/ballistics.js` & `app/io.js` (Export controls):**
   - Add `type="button"`, `aria-haspopup="menu"`, and `aria-expanded="false"` to `.export-toggle` (and `type="button"` on `.export-csv-btn`, `.export-json-btn`, `.export-md-btn`), disable `.export-toggle` until `lastResults.length > 0` (enable after `renderResults`), close `.export-dropdown` on menu-item click and on `Escape` (returning focus to `.export-toggle`), and show a brief `showToast('Exported CSV')` / `'Exported JSON'` / `'Exported Markdown'` confirmation.
   - Route `#exportCsvBtn` (`app/index.html:388`, kept in DOM so existing E2E selector `#exportCsvBtn` continues to work) to the same full 10-column unit-aware `exportCSV` format (with descriptive sanitized filename `trajectory-<round>-<zero><unit>.csv`), retiring the divergent 5-column `Drop (m)` mismatch.
4. **Tests:** Update `tests/url-state.test.js`, `tests/io.test.js`, and `tests/ballistics.test.js` for ARIA tab attributes, arrow-key tab switching, `tab=` URL round-trips, Export menu `Escape`/auto-close/disabled state, and unified CSV output.

**Coverage:** 100% Jest (`tests/ballistics.test.js`, `tests/url-state.test.js`, `tests/io.test.js`).

**Acceptance criteria:**
- `#tab-charts`, `#tab-data`, and `#tab-tools` are `<button role="tab">` elements operable via `Tab` + `ArrowLeft`/`ArrowRight`/`Home`/`End` with valid `aria-selected` and `role="tabpanel"` linkage.
- Refreshing or sharing a link while on `Data Table` (`?…&tab=data`) or `Tools` (`?…&tab=tools`) re-opens directly on that tab; default `Trajectory Charts` omits `tab=` from the URL.
- `.export-toggle` reflects `aria-expanded`, closes on item selection or `Escape`, is disabled when no results exist, and both CSV entry points emit the full unit-aware trajectory table.
- `npm test` and `npm run test:e2e` pass at 100/100/100/100.

**Dependencies:** None.

---

### ~~S26-6 — Perceived responsiveness: non-blocking compute/chunk loading indicator & race-free toast timer · FE · Size XS [Must Have]~~ ✅ Done (PR #258)

**As a** user changing parameters or loading the app on a slow connection, **I want** a subtle non-blocking busy indicator while workers or lazy chunks run and reliable toast notifications that never cut off early, **so that** the UI always feels responsive and trustworthy.

**Work items:**
1. **`app/prefs.js` (`showToast`, `lines 152–163`):**
   - Replace the untracked nested `setTimeout` calls with tracked module-level timer IDs (`_toastVisibleTimer`, `_toastHideTimer`) plus an exported `clearToastTimers()` helper. Calling `showToast()` while a previous toast is visible cancels both prior timers and resets the full 3 000 ms display window cleanly.
2. **`app/index.html`, `app/ballistics.css` & `app/ballistics.js`:**
   - Add a lightweight busy state (`data-busy="true"` / `aria-busy="true"` on `#modelStatus` or a slim top progress pulse bar inside `.main`, animated strictly via `opacity`/`transform` and disabled under `prefers-reduced-motion: reduce`) toggled on when `runSimulation()` or `runSweep()` dispatches async work and cleared when the render frame completes, errors, or aborts (guarded by a monotonic run token so an aborted earlier run never clears a newer active run's indicator).
   - Update `#emptyState p` text during initial boot simulation from `"Select rounds to compute trajectories"` to `"Computing trajectories…"` while a simulation is actively in flight and restore `"Select rounds to compute trajectories"` when `selectedIds.size === 0`.
3. **`tests/prefs.test.js` & `tests/ballistics.test.js`:**
   - With `jest.useFakeTimers()`, verify that calling `showToast('First')` then `showToast('Second')` at `t = 2 000 ms` keeps `'Second'` visible until `t = 5 000 ms` instead of hiding it at `t = 3 000 ms`.
   - Verify the busy indicator activates during in-flight `simulateAsync`, stays active across superseded `AbortError` runs, and clears on completion or `TrajectoryInputError`.

**Coverage:** 100% Jest (`tests/prefs.test.js`, `tests/ballistics.test.js`, `tests/css-perf.test.js`).

**Acceptance criteria:**
- Consecutive `showToast()` calls within 3 seconds never prematurely dismiss the newest toast.
- In-flight simulations display a subtle non-blocking busy indicator without shifting layout (`CLS = 0`) and clear deterministically on finish, error, or cancellation.
- Zero CSS rules use `transition: all`; `prefers-reduced-motion: reduce` disables any pulse animation.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~S26-7 — Sidebar parameter organization: collapsible advanced groups, Reset Defaults, inline validation & accessible `ℹ` tips · FE · Size M [Should Have]~~ ✅ Done (PR #258)

**As a** shooter configuring a load in the sidebar, **I want** everyday range/wind inputs separated from advanced atmospheric and Coriolis controls, a one-click Reset to Defaults button, inline error highlights on invalid fields, and tap/keyboard-readable `ℹ` help tips, **so that** the sidebar is fast to scan on desktop and mobile.

**Work items:**
1. **`app/index.html` & `app/ballistics.css` (Parameter grouping & Reset):**
   - Keep core **Range, Wind & Rifle** fields (`zeroRange`, `maxRange`, `windSpeed`, `windDir`, `altitude`, `temperature`, `step`, `sightHeight`, `shootingAngle`, `dragModel`) immediately visible at the top of `.params`.
   - Group secondary atmospheric overrides (`pressureHpa`, `humidityPercent`, `mvSens`) and long-range **Spin & Coriolis** fields (`twistRate`, `latitudeDeg`, `azimuthDeg`, `includeEotvos`) into clean `<details class="param-accordion">` sections (`#atmoAdvancedGroup`, `#coriolisAdvancedGroup`) with `<summary>` headers showing an `"active"` pill badge whenever any child input has a non-default/non-empty value, and auto-expand on `init()` or `_applyProfile()` when populated. Preserve every existing input `id` and `#coriolisSection` / `#includeEotvos` hook so existing unit and `index-html.test.js` assertions pass untouched.
   - Add `<button type="button" id="resetParamsBtn" class="clear-btn">Reset</button>` in the `Parameters` `.section-label` row; clicking it restores all parameter inputs to `PREF_DEFAULTS` (in the active `unitSystem`), clears optional fields (`pressureHpa`, `humidityPercent`, `twistRate`, `latitudeDeg`, `azimuthDeg`, `includeEotvos`), clears inline errors, persists prefs/URL, triggers recompute, and calls `showToast('Parameters reset to defaults')`.
2. **`app/index.html` & `app/ballistics.js` (Labels, accessible `ℹ` tips & inline validation):**
   - Add missing `for="..."` attributes on `<label>` elements for `windDir`, `shootingAngle`, `dragModel`, `twistRate`, `sweepParam`, `unitValue`, `unitFrom`, and `unitTo`.
   - Convert `<span title="...">ℹ</span>` elements into keyboard- and touch-accessible `<button type="button" class="info-tip" aria-label="..." data-tip="...">ℹ</button>` controls styled with a pure-CSS/JS `:focus-visible` / `:hover` / toggled tooltip bubble that stays within the sidebar bounds.
   - Validate `zeroRange`, `maxRange` (`maxRange >= zeroRange`), `step`, and `sightHeight` in `runSimulation()` before worker dispatch, setting `aria-invalid="true"` on the offending input (clearing on next valid edit) alongside `#simulationError` so invalid inputs are visibly highlighted in place.
3. **Tests:** Add coverage in `tests/ballistics.test.js` and `tests/index-html.test.js` for `#resetParamsBtn`, auto-expansion/active badge on `<details>` groups, `<label for>` completeness across all sidebar/tool inputs, and `aria-invalid` inline flagging.

**Coverage:** 100% Jest (`tests/ballistics.test.js`, `tests/index-html.test.js`, `tests/css-perf.test.js`).

**Acceptance criteria:**
- Every `<input>` and `<select>` in `app/index.html` has either an explicit `<label for="...">` or `aria-label`.
- `ℹ` help tooltips are readable via mouse hover, keyboard `Tab` focus, and mobile tap.
- `#resetParamsBtn` restores default parameters in the active unit system in one click and updates charts/URL.
- Advanced `<details>` groups stay collapsed by default for clean scanning, auto-open when a loaded URL/profile sets any advanced value, and display an active badge when non-default values are active while collapsed.
- `npm test` and `npm run test:e2e` pass at 100/100/100/100.

**Dependencies:** `S26-1` (CSS layout baseline).

---

### ~~S26-8 — Custom Bullet form ergonomics: Metric/Imperial unit toggle & "Copy from round…" starter · FE · Size M [Should Have]~~ ✅ Done (PR #258)

**As a** handloader creating a custom bullet, **I want** to pre-fill specs from an existing catalog round and enter weight, diameter, and muzzle velocity in either Imperial (`gr` / `in` / `fps`) or Metric (`g` / `mm` / `m/s`), **so that** I can build custom loads in seconds without manual unit conversion.

**Work items:**
1. **`app/index.html`, `app/ballistics.js` & `app/custom-bullets.js` ("Copy from round…" starter):**
   - Add an optional `<select id="cbTemplateSelect" aria-label="Copy specs from existing round">` at the top of `#customBulletForm` (shown in Add mode, hidden in Edit mode) listing `<option value="">— Start blank or copy from round —</option>` followed by all built-in and custom bullets.
   - Selecting a round populates `#cbName` (`<name> (custom)`), `#cbShortName`, weight, diameter, MV, G1 BC, G7 BC, and G5 BC (converted to the form's active unit mode) and clears field errors so the user only adjusts the changed value (e.g. chronographed MV or bullet weight).
2. **`app/index.html`, `app/ballistics.js` & `app/custom-bullets.js` (Form unit mode & Metric-aware custom card specs):**
   - Add a compact segmented unit toggle (`#cbUnitModeToggle`: `gr · in · fps` vs `g · mm · m/s`, defaulting to `gr · in · fps` so reloader conventions and existing Puppeteer E2E test inputs in `tests/e2e/app.e2e.test.js:248–251` remain 100% compatible out of the box, with a one-click switch to `g · mm · m/s`).
   - Convert displayed values, labels, `min`/`max`/`step` attributes, and validation range messages when `#cbUnitModeToggle` switches, converting Metric inputs back to canonical `CustomBulletRecordV1` fields (`bulletWeightGrains`, `bulletDiameterInches`, `muzzleVelocityFps`) before `upsertCustomBullet()` so `localStorage['ballistics:custom-bullets:v1']` schema is unchanged.
   - Update `renderCustomBulletGroup()` (`app/custom-bullets.js:521–523, 574`) to accept `unitSystem` in `ctx` and format MV/weight on custom bullet cards consistent with the global `#unitToggle` (`fps`/`gr` in Imperial, `m/s`/`g` in Metric, matching built-in cards).
3. **Tests:** Expand `tests/custom-bullets.test.js` and `tests/ballistics.test.js` to cover template cloning, Metric (`g`/`mm`/`m/s`) ↔ Imperial (`gr`/`in`/`fps`) form entry/validation/edit round-trips, and `renderCustomBulletGroup` unit-aware spec text.

**Coverage:** 100% Jest (`tests/custom-bullets.test.js`, `tests/ballistics.test.js`).

**Acceptance criteria:**
- Selecting a round in `#cbTemplateSelect` populates all numeric and name fields ready for immediate save or tweak.
- Switching `#cbUnitModeToggle` to Metric allows entering e.g. `10.89 g`, `7.82 mm`, `808 m/s` and persists a valid canonical `CustomBulletRecordV1` record.
- Custom bullet cards in `#bulletList` update their displayed MV/weight units when global `#unitToggle` switches between Metric and Imperial.
- Existing E2E custom-bullet flow (`tests/e2e/app.e2e.test.js:231–271`) passes unchanged, and `npm test` passes at 100/100/100/100.

**Dependencies:** `S26-1`.

---

### ~~S26-9 — Ballistics Tools workflow polish: DOPE chip editing & copy toast, BC prefill & drop-sign consistency, and live calculators · FE · Size S [Should Have]~~ ✅ Done (PR #258)

**As a** shooter using the Tools tab, **I want** full add/delete/reset control over DOPE distances with clipboard feedback, consistent drop-sign conventions and one-click active-round prefill on BC/Truing cards, and live-updating MOA/MRAD and Unit converters, **so that** every tool card feels cohesive and effortless.

**Work items:**
1. **`app/tools.js` & `app/index.html` (DOPE Card UX):**
   - Render each DOPE distance in `#dopeDistanceRow` as a compact chip containing the `<input class="dope-dist-input">` plus a remove `<button type="button" class="dope-dist-remove" aria-label="Remove <d> distance">&times;</button>` (hidden/disabled when only 1 distance remains), disable `#dopeAddDistBtn` when `_dopeDistances.length >= 10`, and add a `Reset` button restoring `[100, 200, 300, 400, 500, 600, 700, 800, 1000]` (converted to active `unitSystem`).
   - Convert `_dopeDistances` when `setToolsUnitSystem()` transitions between `'metric'` and `'imperial'`, and wire `_copyDopeText()` (`app/tools.js:193–201`) to call `showToast('DOPE copied')` on clipboard success and `showToast("Couldn't copy DOPE")` on failure.
2. **`app/index.html`, `app/tools.js` & `app/ballistics.js` (BC Back-Calculator & Truing cards):**
   - Align `#bcCalcCard` drop input convention with `#mvTruingCard` and `#bcTruingCard`: label `"Observed drop (below line of sight)"` (`placeholder="45.0"`), accepting positive drop values (and gracefully normalizing negative inputs or documenting sign clearly — verify `solveBCAsync` sign expectation in `app/physics/engine.ts` where `measuredDropCm < 0` below LoS, converting `-Math.abs(dropCm)` or validating `drop > 0` below LoS consistently).
   - Add `<button type="button" id="bcCalcPrefillBtn" class="tool-secondary-btn">Use active round &amp; atmosphere</button>` on `#bcCalcCard` to populate weight, MV, altitude, and temperature from the first selected bullet and current sidebar inputs, and display a subtitle (`#mvTruingTarget`, `#bcTruingTarget`) on MV Truing and BC Truing cards naming the active bullet (`"Active round: .308 Win 168gr BTHP"` or `"Select a round first"`).
3. **`app/index.html` & `app/tools.js` (Reactive MOA/MRAD & Unit Converter):**
   - Trigger MOA/MRAD calculation automatically on `input`/`change` of `#toolDrop` and `#toolRange`, and trigger unit conversion automatically on `input`/`change` of `#unitValue`, `#unitFrom`, and `#unitTo` (retaining `#toolCalcBtn` and `#unitCalcBtn` click handlers so existing tests and E2E `app.e2e.test.js:175` pass unchanged).
   - Add `<button type="button" id="unitSwapBtn" aria-label="Swap units">⇄</button>` between `#unitFrom` and `#unitTo`, and extend `CONVERSIONS` + `<select>` options with mass (`g` ↔ `gr`) and energy (`j` ↔ `ftlb`) categories, disabling incompatible target `<option>`s (or auto-selecting the paired unit when switching physical dimension) so users rarely hit `"Unsupported conversion"`.
4. **Tests:** Update `tests/tools.test.js` and `tests/ballistics.test.js` at 100% branch/line/statement/function coverage.

**Coverage:** 100% Jest (`tests/tools.test.js`, `tests/ballistics.test.js`).

**Acceptance criteria:**
- DOPE distances support add (up to 10, button disabled at limit), per-distance delete, default reset, Metric/Imperial conversion, and toast confirmation on `COPY TEXT`.
- `#bcCalcCard`, `#mvTruingCard`, and `#bcTruingCard` use a consistent `"Observed drop (below line of sight)"` positive input convention, `#bcCalcPrefillBtn` populates active bullet/atmosphere values in one click, and Truing cards display the active round's name.
- Typing into MOA/MRAD Calculator or Unit Converter updates results immediately without requiring a button click, and `#unitSwapBtn` swaps `From` and `To` cleanly.
- `npm test` and `npm run test:e2e` pass at 100/100/100/100.

**Dependencies:** `S26-6` (uses race-free `showToast`).

---

### ~~S26-10 — Bullet selector quick-filter chips & Puppeteer E2E app-experience regression suite · FE / QA · Size S [Could Have]~~ ✅ Done (PR #258)

**As a** user comparing cartridges across the 37+ round catalog — and as a maintainer guarding UX quality in CI — **I want** one-click filter chips (`All`, `Selected`, `Custom`, caliber families) above the bullet list and automated E2E coverage for mobile drawer, scrolling, keyboard tabs, light-theme charts, and readout pinning, **so that** multi-round comparison stays effortless and UX regressions are caught before merge.

**Work items:**
1. **`app/index.html`, `app/ballistics.css` & `app/ballistics.js` (Quick-filter chips):**
   - Add a compact `.bullet-filter-chips` row (`role="toolbar" aria-label="Quick filter rounds"`) between `.bullet-search-wrap` and `.selection-meta` with chips: `All`, `Selected` (shows live count `Selected (N)`), and `Custom` (hidden when `customRecords.length === 0`), combinable with `#bulletSearch` text queries inside `filterBulletList()`.
   - When `Selected` chip is active and the user deselects the last bullet, automatically fall back to `All` (or show `"No rounds selected"` in `#bulletSearchEmpty`) so the user is never stranded on an empty list.
2. **`tests/e2e/app.e2e.test.js` (App Experience & Mobile UX E2E suite):**
   - Add `describe('app experience & mobile UX (Sprint 26)', ...)` covering:
     1. Mobile viewport (`375×667`): `#unitToggle` and `#themeToggle` are visible in `<header>`; `#paramsToggle` opens `#sidebar`, and `#sidebarCloseBtn` + `Escape` close it cleanly; restoring `1280×900` in `afterAll`/`afterEach`.
     2. Keyboard WAI-ARIA tabs: focusing `#tab-charts` and pressing `ArrowRight` activates `#tab-data` (`aria-selected="true"`), and pressing `ArrowRight` again activates `#tab-tools` with `#toolsPanel` vertically scrollable (`scrollHeight >= clientHeight`, `overflowY === 'auto'`).
     3. Light Mode chart theme: clicking `#themeToggle` updates Chart.js legend label color away from dark-mode `#c8dde8`.
     4. Range Readout pinning: clicking a point on `#dropChart` reveals `#rangeReadout` (`aria-pressed="true"` on `#readoutPin`) with non-empty `Elev` MOA/MRAD text and matching `th` / `td` column counts.
3. **Tests:** Unit tests for chip filtering in `tests/ballistics.test.js` + full E2E run (`npm run build && npm run test:e2e`).

**Coverage:** 100% Jest (`tests/ballistics.test.js`) + Puppeteer E2E (`tests/e2e/app.e2e.test.js`).

**Acceptance criteria:**
- `Selected` and `Custom` quick-filter chips filter `#bulletList` instant-locally alongside `#bulletSearch` and maintain valid roving `tabindex`.
- All new and existing Puppeteer E2E tests pass against production `dist/` with zero `pageerror` or console/CSP errors across both `375×667` and `1280×900` viewports.
- `npm test`, `npm run knip`, `npm run build`, and `npm run test:e2e` all exit `0`.

**Dependencies:** `S26-1`, `S26-2`, `S26-3`, `S26-4`, `S26-5`.

---

## Sprint 27 — Code Quality, Cleanup & Maintenance

**Sprint Goal:** Pay down post-v3.0.0 structural debt across the codebase, test suite, build/CI pipeline, documentation, and git workspace — eliminating duplicated constants/validators/worker-protocol types, decomposing the 1,789-line `app/ballistics.js` orchestrator and 5,419-line `tests/ballistics.test.js` monolith, moving main-thread truing solvers into the Web Worker, locking `innerHTML` and DOM-fixture parity with automated checks, and pruning stale branches/worktrees while preserving 100/100/100/100 Jest coverage and bit-identical golden physics outputs.

**Measured codebase & maintenance baseline (`main` @ `596df07`):**
- **Static analysis & CI gaps (`.github/workflows/ci.yml`, `tsconfig.json`, `app/mach.js`):** `app/mach.js:8` carries an unused `const FPS_PER_MPS = 3.28084` missed by both `tsc` (`tsconfig.json:19` only checks `app/physics/**/*.ts`, omitting `app/*.js` and `knip.config.ts`) and `knip` (which checks unused exports, not module-local bindings). `.github/workflows/ci.yml:30–43` omits `'knip.config.ts'` from `paths-filter`, and `e2e-smoke` (`lines 149–156`) repeats `npm ci` + `npm run build` instead of reusing the `dist/` build from `frontend-build`.
- **Duplicated constants, validators & worker protocol (`app/`, `vite.config.mjs`, `tests/__mocks__/`):** Physical conversion constants (`G_PER_GRAIN` / `GRAINS_TO_GRAMS`, `MM_PER_INCH` / `INCH_TO_MM`, `M_PER_FOOT` / `FPS_TO_MPS` / `FPS_PER_MPS`, `CM_PER_INCH`, `M_PER_YARD`, `J_PER_FTLB`) are defined 4–5 times across `app/units.js`, `app/custom-bullets.js`, `app/tools.js`, `app/mach.js`, and `app/physics/engine.ts`. `FORBIDDEN_CHARS_RE` is duplicated in `app/custom-bullets.js:34` and `app/profiles.js:11`; `calcMoaMrad` (`app/tools.js:14`) duplicates `computeAdjustments` (`app/prefs.js:139`); custom drag-table bounds (`3–100` rows, Mach `[0, 5]`, Cd `[0.001, 2]`, `≤ 0.5` / `≥ 2.0`) are hardcoded in 3 files (`app/drag-csv.js`, `app/custom-bullets.js`, `app/physics/engine.ts`); parameter range validators are duplicated in 3 places (`app/url-state.js`, `app/profiles.js`, `app/ballistics.js`); Web Worker request/response interfaces are duplicated in `app/physics/engine-async.ts:6–44` and `app/physics/engine.worker.ts:7–46`; and `physics-tables.yaml` loading is duplicated between `vite.config.mjs:165–190` and `tests/__mocks__/physics-tables.js`.
- **Main-thread truing & orchestrator/test monoliths (`app/ballistics.js`, `app/tools.js`, `tests/ballistics.test.js`):** `initMvTruing` and `initBcTruing` (`app/ballistics.js:292–301`, `app/tools.js:551–723`) dynamically `import('./physics/engine.ts')` onto the main thread and run up to 100 synchronous `simulate()` iterations on the UI thread, alongside a `_setBcLoadSimulate` test seam (`app/ballistics.js:1760–1762`) left over from pre-ADR-011 drag. `app/ballistics.js` has grown back to **1,789 lines** and `tests/ballistics.test.js` to **5,419 lines** with a hand-copied `buildDOM()` fixture (`lines 23–155`) that has drifted from `app/index.html` (`temperature="59"`, empty `<aside id="sidebar">`, missing `#machColHeader`), plus **92** `/* istanbul ignore */` comments across `app/`.
- **Docs, contracts & git sprawl (`docs/`, `contracts/`, `CHANGELOG.md`, `.claude/worktrees/`):** `BACKLOG.md:3047` references non-existent `docs/adr/011-engine-drag-calibration.md` (actual path: `contracts/adr-engine-drag-calibration.md`); `docs/sec2-innerHTML-audit.md` omits `app/ballistics.js:1071`; `contracts/custom-round-library.md` lacks a `SUPERSEDED` banner after `CLN-11` deleted `app/custom-rounds.js`; `contracts/url-state.md` and `CHANGELOG.md` (`[Unreleased]`) omit Sprints 16–22 changes; and local/remote git state carries **36 local branches** (13 merged), **95 remote-tracking refs**, merged detached worktree `.claude/worktrees/focused-kapitsa-3813e6`, and untracked `.DS_Store` files.

**Merge & execution order:**
- **Wave 1 — Static Gates, Deduplication & Type Safety (`[Must Have]`):** `S27-1` (dead locals, JS unused-locals gate & CI `paths-filter`) → `S27-2` (shared constants, MOA/MRAD & custom-drag bounds), `S27-3` (unified parameter validation schema), and `S27-4` (shared worker protocol types & YAML projection helper) in parallel.
- **Wave 2 — Worker Consolidation & Orchestrator Decomposition (`[Must Have]` / `[Should Have]`):** `S27-5` (worker-backed MV/BC truing & `_setBcLoadSimulate` removal) → `S27-6` (extract `unit-dom.js`, `profile-bar.js`, `custom-bullet-form.js` from `app/ballistics.js`).
- **Wave 3 — Test Suite Modernization & Coverage Hygiene (`[Should Have]`):** `S27-7` (canonical `app/index.html` DOM fixture + split `tests/ballistics.test.js` into domain suites) → `S27-8` (`istanbul ignore` audit, `replaceChildren()` cleanup & automated `sec2-innerHTML-audit.md` guard).
- **Wave 4 — CI Build Reuse, Contract/Doc Sync & Repo Hygiene (`[Should Have]` / `[Could Have]`):** `S27-9` (CI `dist/` artifact reuse, broken ADR path fix, contract/changelog updates) → `S27-10` (closing git branch & worktree prune).

---

### ~~S27-1 — Remove dead JS locals, enforce unused-locals checks across `app/*.js` & include `knip.config.ts` in CI · DX / CI · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** maintainer relying on automated CI gates, **I want** module-local dead variables in `app/*.js` and config changes in `knip.config.ts` caught automatically, **so that** unused constants and config edits cannot bypass static analysis or CI filters.

**Work items:**
1. **`app/mach.js:8`:** Delete the unused `const FPS_PER_MPS = 3.28084;` declaration.
2. **`.github/workflows/ci.yml` (`lines 30–43`):** Add `- 'knip.config.ts'` (and any new `tsconfig*.json` files) to the `frontend:` `dorny/paths-filter` list so PRs touching dead-code configuration trigger `frontend-build`.
3. **Typecheck & unused-locals gate (`tsconfig.json` / `package.json`):**
   - Include `knip.config.ts` in TypeScript verification (either via a root `tsconfig.node.json` / project reference or dedicated check) so `npm run typecheck` validates `knip.config.ts`.
   - Add a zero-dependency AST or `tsc --allowJs --noCheck --noUnusedLocals --noUnusedParameters` check covering `app/*.js` (wired into `npm run typecheck` or a dedicated Jest static-hygiene test) that fails on any unused local variable, parameter, or import across `app/**/*.{js,ts}` without requiring full JSDoc type migration of vanilla JS files.
4. **Tests:** Add/verify test assertions ensuring zero unused locals across `app/`.

**Coverage:** 100% Jest; `npm run typecheck` and `npm run knip` pass with zero warnings.

**Acceptance criteria:**
- `FPS_PER_MPS` is absent from `app/mach.js`.
- Introducing a dummy unused `const UNUSED_X = 1` in any `app/*.js` file causes `npm test` (`npm run typecheck`) to fail immediately.
- `.github/workflows/ci.yml` `paths-filter` includes `'knip.config.ts'`.
- `npm test`, `npm run knip`, and `npm run build` pass at 100/100/100/100.

**Dependencies:** None.

---

### ~~S27-2 — Deduplicate physical conversion constants, string sanitizers, MOA/MRAD math & custom drag-table bounds · FE / Physics · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** developer maintaining unit conversions and input validators, **I want** physical constants, control-character regexes, angular adjustment math, and custom drag-table limits defined in single canonical modules, **so that** bug fixes and boundary updates never drift across copies.

**Work items:**
1. **Shared conversion & validation constants (`app/units.js` / `app/constants.js`):**
   - Export canonical conversion constants (`M_PER_YARD = 0.9144`, `CM_PER_INCH = 2.54`, `M_PER_FOOT = 0.3048`, `FPS_PER_MPS = 1 / 0.3048` or `3.28084` — see note on `engine.ts` golden parity below, `MM_PER_INCH = 25.4`, `G_PER_GRAIN = 0.06479891`, `J_PER_FTLB = 1.35582`, `KPH_PER_MPH = 1.609344`, `HPA_PER_INHG = 33.8638866667`) and `FORBIDDEN_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/`.
   - Import those shared constants in `app/custom-bullets.js`, `app/profiles.js`, and `app/tools.js` (`CONVERSIONS` & truing helpers), removing local duplicate `GRAINS_TO_GRAMS`, `FPS_TO_MPS`, `INCH_TO_MM`, `MPS_PER_FPS`, `G_PER_GRAIN`, `MM_PER_INCH`, and `FORBIDDEN_CHARS_RE` declarations.
   - **Golden-fixture safeguard (`app/physics/engine.ts`):** Keep `engine.ts` zero-dependency or verify `tests/fixtures/spa1-golden.json` bit-identically before touching `engine.ts:29` (`G_PER_GRAIN = 0.0648` used in `stabilityFactor`) and `engine.ts:34` (`FPS_PER_MPS = 3.28084`) — if changing `0.0648` alters any `spinDriftCm` bit in `spa1-golden.json`, retain `MILLER_G_PER_GRAIN = 0.0648` with an explicit comment documenting the golden-fixture contract.
2. **Deduplicate `calcMoaMrad` (`app/tools.js:14–21`):** Express `calcMoaMrad` via shared angular conversion constants (or parameterize `computeAdjustments(dropCm, rangeMeters, decimals = 1)` in `app/prefs.js`) so MOA/MRAD trigonometry lives in one place.
3. **Single source of truth for custom drag-table bounds:** Export `DRAG_TABLE_LIMITS = Object.freeze({ minPoints: 3, maxPoints: 100, machMin: 0, machMax: 5, cdMin: 0.001, cdMax: 2, lowMachThreshold: 0.5, highMachThreshold: 2.0 })` from a shared leaf module imported by `app/drag-csv.js`, `app/custom-bullets.js` (`isValidCustomDragTable`), and `app/physics/engine.ts` (`validate`).

**Coverage:** 100% Jest across all modified modules; `tests/fixtures/spa1-golden.json` passes untouched.

**Acceptance criteria:**
- `grep -rn 'FORBIDDEN_CHARS_RE\|0\.06479891' app/` reports only the single canonical definition site.
- Custom drag-table bounds (`3`, `100`, `0.001`, `2.0`, `0.5`, `2.0`) are defined once and imported by `drag-csv.js`, `custom-bullets.js`, and `engine.ts`.
- `tests/fixtures/spa1-golden.json` passes bit-identically without regeneration, and `npm test` passes at 100/100/100/100.

**Dependencies:** `S27-1`.

---

### ~~S27-3 — Unify parameter validation rules across `url-state.js`, `profiles.js` & `ballistics.js` · FE · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** developer adding or adjusting simulation parameters, **I want** parameter range bounds, allowed enums, and optionality rules defined in a single declarative schema module, **so that** URL decoding, profile sanitization, and sidebar validation never disagree on valid inputs.

**Work items:**
1. **Create `app/param-schema.js`:**
   - Define frozen declarative rules for required numeric fields (`zero`, `maxRange`, `wind`, `windDir`, `altitude`, `temp`, `step`, `sightHeight`, `angle`), optional numeric fields (`twistRate`, `latitudeDeg`, `azimuthDeg`, `pressureHpa`, `humidityPercent`, `clickValueCustom`, `mvSens`), enum sets (`DRAG_MODELS = ['G1', 'G5', 'G7']`, `VALID_WIND_DIRS`, `UNIT_SYSTEM_VALUES`), and reusable `isParamValid(key, value)` / `validateEnvExtras(...)` helpers.
   - Document intentional differences where URL state is stricter than profile storage (e.g. `windDir` cardinal 45° steps in `url-state.js` vs `[0, 360]` in `profiles.js`, and `latitudeDeg`/`azimuthDeg` excluded from URL keys per `SEC-LAT-URL`).
2. **Refactor consumers (`app/url-state.js`, `app/profiles.js`, `app/ballistics.js`):**
   - Replace hardcoded `VALIDATORS` bounds in `app/url-state.js:28–45`, `REQUIRED_NUMERIC_RULES` / `OPTIONAL_NUMERIC_RULES` in `app/profiles.js:13–33`, and inline range checks in `app/ballistics.js:663–670` (`_readEnvExtras`) with imports from `app/param-schema.js`.
   - Add `app/param-schema.js` to `package.json` `jest.collectCoverageFrom`.
3. **Tests:** Add `tests/param-schema.test.js` and verify `tests/url-state.test.js`, `tests/profiles.test.js`, and `tests/ballistics.test.js` pass at 100% coverage.

**Coverage:** 100% Jest (`tests/param-schema.test.js`, `tests/url-state.test.js`, `tests/profiles.test.js`, `tests/ballistics.test.js`).

**Acceptance criteria:**
- Numeric min/max bounds for shared parameters are declared once in `app/param-schema.js`.
- All existing URL-state, profile sanitization, and `SEC-LAT-URL` privacy tests pass unchanged.
- `npm test` and `npm run knip` pass at 100/100/100/100.

**Dependencies:** `S27-1`.

---

### ~~S27-4 — Share typed Web Worker wire protocol & deduplicate build/test YAML projection helpers · Physics / Build · Size S [Must Have]~~ ✅ Done (PR #258)

**As a** developer working on the physics worker and build plugins, **I want** worker message types shared between `engine-async.ts` and `engine.worker.ts` and `physics-tables.yaml` projection shared between Vite and Jest mocks, **so that** protocol or YAML schema changes are enforced at compile and test time.

**Work items:**
1. **Shared worker protocol types (`app/physics/types.ts`):**
   - Export `WorkerSimulateRequest`, `WorkerSolveBCRequest`, `WorkerRequest`, `WorkerSuccessResponse`, `WorkerSolveBCResponse`, `WorkerErrorResponse`, and `WorkerResponse` from `app/physics/types.ts` (or a dedicated type-only `app/physics/worker-protocol.ts` included in `knip` / `tsconfig`).
   - Remove the duplicate local interface blocks in `app/physics/engine-async.ts:6–44` and `app/physics/engine.worker.ts:7–46`, importing the shared types in both files.
2. **Shared `physics-tables-projection.cjs`:**
   - Extract `projectPhysicsTables(yamlData)` into root `physics-tables-projection.cjs` (matching `catalog-projection.cjs` conventions and adding `'physics-tables-projection.cjs'` to `.github/workflows/ci.yml` `paths-filter`).
   - Call `projectPhysicsTables` from both `vite.config.mjs` (`physicsTablesPlugin`, `lines 177–186`) and `tests/__mocks__/physics-tables.js`.
3. **Mock catalog schema parity test (`tests/bullet-catalog.test.js`):**
   - Add an assertion verifying every entry in `tests/__mocks__/bullet-catalog.js` has the exact same property key set and value types as `projectBulletCatalog()` output from `app/data/bullets.yaml`, preventing mock drift when catalog fields (such as `ballisticCoefficientG5`) are added.

**Coverage:** 100% Jest (`tests/bullet-catalog.test.js`, `tests/physics/engine-async.test.ts`); `tsc -p tsconfig.json` and `npm run knip` pass cleanly.

**Acceptance criteria:**
- Zero duplicate `Worker*Request` / `Worker*Response` interface declarations exist across `app/physics/`.
- `vite.config.mjs` and `tests/__mocks__/physics-tables.js` delegate to `physics-tables-projection.cjs`.
- `tests/bullet-catalog.test.js` enforces key-and-type parity between `tests/__mocks__/bullet-catalog.js` and `catalog-projection.cjs`.
- `npm test`, `npm run knip`, and `npm run build` pass at 100/100/100/100.

**Dependencies:** `S27-1`.

---

### ~~S27-5 — Move MV Truing & BC Truing solvers into the physics Web Worker & retire `_setBcLoadSimulate` seam · Physics / FE · Size M [Must Have]~~ ✅ Done (PR #258)

**As a** user running MV Truing or BC Truing on long-range trajectories, **I want** truing bisection to execute inside the physics Web Worker instead of importing `engine.ts` onto the main thread and running ~100 synchronous simulations per click, **so that** the UI never stutters, the main thread never downloads a duplicate copy of `engine.ts`, and pre-ADR-011 test workarounds are retired.

**Work items:**
1. **`app/physics/types.ts`, `app/physics/engine.ts`, `app/physics/engine.worker.ts` & `app/physics/engine-async.ts`:**
   - Add typed worker solvers `solveTruedMV(params: TruingMVParams)` and `solveTruedBC(params: TruingBCParams)` in `app/physics/engine.ts` (reusing `evalDropCmAtRange` / safeguarded secant-bisection over the active drag model's BC field `'G1' | 'G5' | 'G7'` and full `TrajectoryParams` atmosphere/zero/sightHeight/twist/customDragTable), exposed asynchronously via `solveTruedMVAsync()` and `solveTruedBCAsync()` in `app/physics/engine-async.ts`.
2. **`app/tools.js` & `app/ballistics.js`:**
   - Update `initMvTruing()` and `initBcTruing()` in `app/tools.js` and `_ensureToolsLoaded()` in `app/ballistics.js:292–301` to await `solveTruedMVAsync` / `solveTruedBCAsync` (setting `disabled` + `aria-busy="true"` on `#truingCalc` / `#solveBcBtn` while in flight, matching `#bcCalcBtn`).
   - Delete `loadSimulate: () => import('./physics/engine.ts').then(m => m.simulate)` (`app/ballistics.js:294, 1760`) and delete `_bcLoadSimulateFn` / `_setBcLoadSimulate` (`app/ballistics.js:1761–1762, 1782`).
3. **Tests (`tests/physics-engine.test.js`, `tests/physics/engine-async.test.ts`, `tests/mv-truing.test.js`, `tests/tools.test.js`):**
   - Test `solveTruedMV` and `solveTruedBC` directly against real ADR-011 BRL G1/G5/G7 physics (no synthetic BC-dependent fake `simulate` needed now that ADR 011 standard drag is live), plus worker dispatch/error/abort coverage in `engine-async.test.ts`.

**Coverage:** 100% Jest across `app/physics/` and `app/tools.js` / `app/ballistics.js`.

**Acceptance criteria:**
- `grep -rn "import('./physics/engine.ts')\|_setBcLoadSimulate" app/` returns nothing — `app/physics/engine.ts` is bundled exclusively into the worker chunk (`dist/assets/engine.worker-*.js`), never imported dynamically onto the main UI thread.
- MV Truing and BC Truing converge accurately against real ADR-011 physics off the main thread.
- `npm test`, `npm run knip`, `npm run build`, and `npm run test:e2e` pass at 100/100/100/100.

**Dependencies:** `S27-4` (shared worker protocol types; also coordinate with `S25-2` if merged first).

---

### ~~S27-6 — Decompose `app/ballistics.js` (1,789 lines) into focused UI controllers (`unit-dom.js`, `profile-bar.js`, `custom-bullet-form.js`) · FE / Architecture · Size M [Should Have]~~ ✅ Done (PR #258)

**As a** contributor navigating the frontend codebase, **I want** unit-system DOM syncing, rifle profile bar controls, and the custom-bullet form controller extracted out of `app/ballistics.js` into focused single-responsibility ES modules, **so that** `app/ballistics.js` returns to a lean top-level coordinator with zero circular imports.

**Work items:**
1. **Extract `app/unit-dom.js` (~125 lines):** Move `UNIT_INPUT_CONFIG`, `ALL_UNIT_INPUTS`, `PREF_UNIT_INPUT_IDS`, `_syncUnitToggleUI`, and input capture/restore helpers (`lines 97–188` of `app/ballistics.js`), injecting callbacks for post-toggle re-render.
2. **Extract `app/profile-bar.js` (~140 lines):** Move `_renderProfileSelect`, `_applyProfile`, and `#profileSelect` / `#saveProfileBtn` / `#deleteProfileBtn` event wiring (`lines 982–1050, 1351–1400`), communicating with `ballistics.js` via explicit context callbacks (no cycle).
3. **Extract `app/custom-bullet-form.js` (~350 lines):** Move `_readDragCsvFile`, `_syncCustomPanelAvailability`, `_syncCbDragCsvUI`, `openCustomBulletAdd`, `openCustomBulletEdit`, `closeCustomBulletForm`, `requestCustomBulletDelete`, and `_handleCustomBulletSubmit` (`lines 338–365, 1401–1718`) into a dedicated form controller module.
4. **Config & test wiring (`package.json`, `knip.config.ts`):**
   - Add `app/unit-dom.js`, `app/profile-bar.js`, and `app/custom-bullet-form.js` to `package.json` `jest.collectCoverageFrom`.
   - Verify zero circular dependencies (`npx knip` + import graph check) and confirm `app/ballistics.js` drops below 1,150 lines.

**Coverage:** 100% Jest across all extracted modules and `app/ballistics.js`.

**Acceptance criteria:**
- `wc -l app/ballistics.js` is `< 1150` lines.
- `app/unit-dom.js`, `app/profile-bar.js`, and `app/custom-bullet-form.js` have zero circular imports back to `app/ballistics.js` and are covered at 100/100/100/100 in `jest.collectCoverageFrom`.
- `npm run build` main-bundle gzipped size does not regress, and `npm test`, `npm run knip`, and `npm run test:e2e` pass cleanly.

**Dependencies:** `S27-2`, `S27-3`, `S27-5` (and stack after Sprint 26 UI stories if executed sequentially).

---

### ~~S27-7 — Derive Jest DOM fixtures from `app/index.html` & split `tests/ballistics.test.js` (5,419 lines) into domain suites · QA / DX · Size M [Should Have]~~ ✅ Done (PR #258)

**As a** developer running and maintaining unit tests, **I want** Jest tests to mount the real `app/index.html` body markup rather than a drifted hand-copied HTML string, and `tests/ballistics.test.js` split into focused suites, **so that** HTML/JS mismatches are caught immediately in unit tests and Jest parallelizes runs across CPU cores.

**Work items:**
1. **Create `tests/helpers/dom-fixture.js`:**
   - Read and cache `app/index.html` once per worker process, extract the `<body>` inner markup (stripping `<script type="module" src="./ballistics.js"></script>`), and export `mountAppDOM()` + `setupTestEnv()` (`TextEncoder`/`TextDecoder`, `HTMLCanvasElement.prototype.getContext`, `flushMicrotasks`).
   - Fix any tests in `tests/ballistics.test.js` that relied on stale fixture quirks (e.g. `temperature="59"` instead of production `value="15"`, missing `#machColHeader`, or empty `<aside id="sidebar">`).
   - Ensure `knip.config.ts` `jest.entry` includes `tests/helpers/**/*.js`.
2. **Split `tests/ballistics.test.js` (5,419 lines) into focused suites (< 1,500 lines each):**
   - `tests/ballistics-init.test.js` — boot, SW registration, URL/pref precedence, ADR 011 re-truing notice, auto-compute scheduling.
   - `tests/ballistics-selection.test.js` — bullet cards, search filter, roving tabindex, 5-round limit, recent combinations (`HIST-1`).
   - `tests/ballistics-profiles.test.js` — named rifle profile save/load/delete/overwrite UI flows.
   - `tests/ballistics-custom-form.test.js` — custom bullet add/edit/delete confirmation, drag-CSV upload, trued-bullet saving.
   - `tests/ballistics-io-tabs.test.js` — tab switching, deferred table/tools flush, unit-system toggle integration, export/import/copy-link delegation, mobile drawer.
3. **Verify coverage & speed:** Confirm total test count is preserved or increased and global coverage remains 100/100/100/100.

**Coverage:** 100% Jest across all files in `jest.collectCoverageFrom`.

**Acceptance criteria:**
- Zero hand-duplicated multi-hundred-line `app/index.html` shell strings remain in `tests/`; `mountAppDOM()` mounts the real `app/index.html` body.
- No single test file under `tests/` exceeds 2,500 lines (`tests/ballistics.test.js` is replaced by or slimmed to `< 1,500` lines alongside the split suites).
- `npm test` and `npm run knip` pass at 100/100/100/100.

**Dependencies:** `S27-6`.

---

### ~~S27-8 — Audit `/* istanbul ignore */` directives (92 sites), replace `innerHTML = ''` clears & automate `sec2-innerHTML-audit.md` parity · FE / Security · Size S [Should Have]~~ ✅ Done (PR #258)

**As a** security-conscious maintainer enforcing 100% coverage, **I want** unnecessary `istanbul ignore` suppressions pruned, container clears migrated off `innerHTML = ''`, and `docs/sec2-innerHTML-audit.md` verified automatically by a test, **so that** coverage gates and XSS sink inventories never silently rot.

**Work items:**
1. **Replace `innerHTML = ''` container clears with `replaceChildren()`:**
   - Convert `list.innerHTML = ''` (`app/ballistics.js:1071`), `cc.innerHTML = ''` (`app/charts.js:906`, `app/sweep.js:112`), and `container.innerHTML = ''` (`app/tools.js:419`) to `.replaceChildren()`.
2. **Audit all 92 `/* istanbul ignore ... */` directives across `app/`:**
   - Remove ignores that mask reachable branches (writing unit tests for those branches instead) or redundant `if (el)` guards around static DOM IDs guaranteed by `mountAppDOM()` / `app/index.html` (using a shared `requireEl(id)` helper or direct access where appropriate).
   - Keep `/* istanbul ignore next -- <reason> */` strictly for genuine runtime-environment guards (e.g. `ServiceWorkerGlobalScope` in `app/sw.js:126`), requiring every surviving ignore comment to carry an `-- <explanation>` rationale enforced by a lint test.
3. **Refresh & lock `docs/sec2-innerHTML-audit.md`:**
   - Update `docs/sec2-innerHTML-audit.md` to match the exact post-cleanup set of `innerHTML`, `insertAdjacentHTML`, and `outerHTML` sinks across `app/`.
   - Add an automated test in `tests/sec-audit.test.js` that scans `app/**/*.{js,ts}` for `innerHTML`, `insertAdjacentHTML`, `outerHTML`, and `document.write`, asserting `0` `document.write` calls, `0` un-explained `istanbul ignore` directives, and that every module/function containing an HTML sink is listed in `docs/sec2-innerHTML-audit.md`.

**Coverage:** 100% Jest (`tests/sec-audit.test.js` + affected module suites).

**Acceptance criteria:**
- Zero `innerHTML = ''` container-clearing statements remain in `app/`.
- Every remaining `/* istanbul ignore ... */` comment in `app/` includes an explicit `-- <reason>` and total count is reduced substantially from 92.
- Adding an undocumented `innerHTML` sink in `app/` fails `tests/sec-audit.test.js` immediately.
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S27-7`.

---

### ~~S27-9 — Reuse built `dist/` artifact in CI `e2e-smoke` & reconcile stale contracts, ADR paths, and `CHANGELOG.md` · DevSecOps / Docs · Size S [Should Have]~~ ✅ Done (PR #258)

**As a** contributor reviewing CI runs, contracts, and release history, **I want** `e2e-smoke` to test the exact `dist/` artifact produced by `frontend-build` without rebuilding, and all contract docs, ADR references, and `CHANGELOG.md` entries brought up to date with automated link/path checking, **so that** CI is faster and project documentation is 100% trustworthy.

**Work items:**
1. **`.github/workflows/ci.yml` (`frontend-build` & `e2e-smoke`):**
   - Upload `dist/` as a short-retention workflow artifact (`retention-days: 1`) in `frontend-build` when `needs.changes.outputs.frontend == 'true'`.
   - Make `e2e-smoke` depend on `[changes, frontend-build]`, download the `dist/` artifact instead of running a duplicate `npm run build`, and launch `npm run test:e2e` against the exact production bundle that `deploy` publishes.
2. **Fix broken doc references & stale contracts:**
   - Fix `BACKLOG.md:3047`: change non-existent `docs/adr/011-engine-drag-calibration.md` to `contracts/adr-engine-drag-calibration.md`.
   - Add a `> **STATUS: SUPERSEDED / RETIRED (CLN-11)**` banner to `contracts/custom-round-library.md` (preserving historical text per contract conventions) and log the retirement in `contracts/CHANGELOG.md`.
   - Bump `contracts/url-state.md` to document `SEC-LAT-URL` (`latitudeDeg`/`azimuthDeg` removal), `units`, `mvSens`, and `clickValue`/`clickValueCustom`, with a corresponding entry at the top of `contracts/CHANGELOG.md`.
3. **Reconcile root `CHANGELOG.md` & add doc-reference test:**
   - Update `CHANGELOG.md` `[Unreleased]` so Sprints 16–24 changes are complete and consistent (coordinating with `S25-5` if merged: `knip` dead-code gate, `G5` drag model & reactive MODEL pill, incremental chart diff, `SEC-LAT-URL` privacy fix, `HIST-1` recent bullet combinations, Sprint 23–24 field-realism & ADR 011 standard drag).
   - Add a lightweight test in `tests/docs-integrity.test.js` verifying that every relative markdown link `[...](...)` and backticked `contracts/*.md` / `docs/**/*.md` file path in `README.md`, `CHANGELOG.md`, `contracts/CHANGELOG.md`, and `docs/` resolves to an existing file on disk.

**Coverage:** 100% Jest (`tests/docs-integrity.test.js`).

**Acceptance criteria:**
- `.github/workflows/ci.yml` builds `dist/` once in `frontend-build` and reuses it in `e2e-smoke`.
- Zero broken relative links or nonexistent `docs/` / `contracts/` paths exist across `README.md`, `CHANGELOG.md`, `BACKLOG.md`, `docs/`, and `contracts/` (enforced by `tests/docs-integrity.test.js`).
- `contracts/custom-round-library.md`, `contracts/url-state.md`, `contracts/CHANGELOG.md`, and `CHANGELOG.md` accurately reflect the current codebase.
- `npm test` passes at 100/100/100/100.

**Dependencies:** None.

---

### ~~S27-10 — Git branch, remote-tracking ref, `.DS_Store` & `.claude/worktrees` maintenance sweep · DevOps / DX · Size XS [Could Have]~~ ✅ Done

**As a** developer working in the local repository and GitHub branch list, **I want** obsolete merged branches, stale pre-SPA remote refs, detached merged worktrees, and stray `.DS_Store` files cleaned up, **so that** `git branch -a` and `git worktree list` reflect only active work.

**Work items:**
1. **Worktree cleanup:** Verify `.claude/worktrees/focused-kapitsa-3813e6` (`3464d83`, merged in PR #221) has zero uncommitted changes, remove it via `git worktree remove`, and run `git worktree prune` (leaving any unmerged worktree such as `backlog-sprint25` untouched until its branch lands).
2. **Local & remote branch cleanup:**
   - Run `git fetch --prune origin` and `gh pr list --state open` to identify any branches backing open PRs.
   - Delete the 13+ local branches already merged into `main` (`git branch -d ...`) and delete merged/obsolete `origin/*` branches (including leftover `origin/dependabot/maven/*`, `origin/dependabot/docker/*`, `origin/claude/wa*`, and merged `feat/s23-*` / `feat/s24-*` / `sprint17/*` branches).
3. **OS metadata & `.gitignore` hardening:**
   - Remove untracked `.DS_Store` files (`rm -f .DS_Store docs/.DS_Store .claude/worktrees/.DS_Store`) and ensure `.gitignore` matches `**/.DS_Store`.

**Coverage:** Repo/ops maintenance (plus `.gitignore` one-liner if needed); `npm test` remains 100/100/100/100.

**Acceptance criteria:**
- `git worktree list` shows only `main` (and any intentionally active unmerged worktree).
- `git branch --merged main` lists only `main`.
- Zero `dependabot/maven/*` or `dependabot/docker/*` branches remain on `origin`, and `find . -name .DS_Store` returns nothing.

**Dependencies:** Run at end of sprint after active feature/cleanup PRs merge.

---

## ~~Sprint 28 — 3D Trajectory Visualization (Three.js)~~ ✅ Done (PR #260)

**Sprint Goal:** Add an interactive, lazy-loaded Three.js 3D trajectory view (`3D View` tab) that renders a selected bullet's full 3D flight path — downrange distance, elevation/drop (with sight height, max ordinate, zero crossing, and Eötvös), and lateral deflection (wind drift, gyroscopic spin drift, and Coriolis) — with Mach-regime coloring, configurable scale exaggeration, camera presets, real-time/slow-motion flight playback, target impact visualization, full light/dark and Metric/Imperial reactivity, zero impact on initial bundle load or strict CSP, and 100/100/100/100 Jest coverage.

**Architectural baseline & constraints (`main` + Sprints 25–27):**
- **Physics data already present (`app/physics/types.ts`, `app/physics/packed-points.ts`):** Every `TrajectoryPoint` already carries `rangeMeters`, `dropCm`, `windDriftCm`, `velocityMps`, `energyJoules`, `timeOfFlightSec`, `spinDriftCm`, optional `coriolisDeflectionCm`, and optional `coriolisVerticalCm`, plus result-level `maxOrdinateCm`, `maxOrdinateRangeMeters`, `supersonicLimitMeters`, and `request` (`zeroRangeMeters`, `sightHeightMm`, `shootingAngleDegrees`, `windSpeedKph`, `windDirectionDeg`). Zero new physics-engine math is required.
- **Scale reality:** At 1,000 m range, bullet drop (~8–12 m) is ~1% of range and lateral drift (~1–3 m) is ~0.2% of range; a naive 1:1 3D plot looks like a flat line. The 3D view must separate pure coordinate/exaggeration math (`app/view3d-math.js`) from WebGL rendering (`app/view3d.js`) and always disclose active vertical/lateral scale magnification (`1× True`, `10×`, `25×`, `Auto`) in the HUD.
- **Bundle, SW & CSP discipline (`vite.config.mjs`, `app/index.html`, `app/sw.js`):** `three` (~160 KB gzipped) must live in a dedicated lazy chunk (`assets/three-*.js`), excluded from initial boot and first-visit SW precache (mirroring Chart.js `vendor-*.js` in `PERF-3`/`PERF-24`, cached on demand via `cacheFirstNetworkFallback`). All textures, grids, and labels must be procedurally generated (`THREE.CanvasTexture`) with zero external URLs and zero `'unsafe-eval'` to keep `app/index.html` CSP intact.
- **Coverage & testability (`package.json`, `knip.config.ts`):** Keeping pure math in `app/view3d-math.js` and mocking `three` + `OrbitControls` in `tests/__mocks__/three.js` (mirroring `app/chart-loader.js` + `tests/__mocks__/chart.js`) preserves genuine 100/100/100/100 Jest coverage without requiring WebGL in jsdom.

**Merge & execution order:**
- **Wave 1 — Architecture, Lazy Bundling & Pure Math (`[Must Have]`):** `S28-1` (architect contract pass + `three` install, `view3d-loader.js`, Vite chunk split, SW precache exclusion & Jest mocks) → `S28-2` (`app/view3d-math.js` pure coordinate/scale/Mach/camera/interpolation math).
- **Wave 2 — Workspace Tab & Core 3D Scene (`[Must Have]`):** `S28-3` (`#tab-3d` / `#view3dPanel`, lazy loader wiring, focal bullet selector & multi-round ghost toggle) → `S28-4` (`app/view3d.js` Three.js scene, trajectory tube, grid, LoS ray, shadow curve, milestones, WebGL fallback & GPU disposal).
- **Wave 3 — Interaction, Playback, Target/Wind & Theme/Units (`[Must Have]` / `[Should Have]`):** `S28-5` (`OrbitControls`, 5 camera presets & scale exaggeration selector) → `S28-6` (scrubber, flight playback animation & live telemetry HUD), `S28-7` (target plate impact reticle & 3D wind-vector arrow), and `S28-8` (Light/Dark theme sync, Metric/Imperial updates & PNG snapshot export) in parallel.
- **Wave 4 — E2E Verification & Docs (`[Must Have]`):** `S28-9` (Puppeteer E2E smoke tests, lazy-load network verification, `contracts/view3d-trajectory.md` & `README.md`).

---

### ~~S28-1 — Three.js dependency, lazy `three` chunk split, SW precache exclusion & Jest mock scaffold · Build / Architecture · Size S [Must Have] ⚠️ Needs architect pass~~ ✅ Done (PR #260)

**As a** maintainer protecting startup performance, offline reliability, and strict CSP, **I want** Three.js installed and wired behind a tree-shaken lazy loader with its own Vite chunk, Service Worker precache exclusion, and Jest mock mapping, **so that** users who stay on 2D Charts / Data Table / Tools pay zero download or parse cost and all CI gates stay green.

**Work items:**
1. **Dependency & tree-shaken wrapper (`package.json`, `app/view3d-loader.js`):**
   - Add pinned `three` (MIT, zero runtime dependencies) to `package.json` `dependencies`.
   - Create `app/view3d-loader.js` (mirroring `app/chart-loader.js`) re-exporting only the named `three` primitives needed (`Scene`, `PerspectiveCamera`, `WebGLRenderer`, `Color`, `Vector3`, `CatmullRomCurve3`, `TubeGeometry`, `BufferGeometry`, `Float32BufferAttribute`, `Line`, `LineBasicMaterial`, `LineDashedMaterial`, `Mesh`, `MeshStandardMaterial`, `MeshBasicMaterial`, `SphereGeometry`, `RingGeometry`, `PlaneGeometry`, `GridHelper`, `ArrowHelper`, `Sprite`, `SpriteMaterial`, `CanvasTexture`, `AmbientLight`, `DirectionalLight`, `Group`, `Box3`) plus `OrbitControls` from `three/addons/controls/OrbitControls.js`.
2. **Vite chunk splitting & SW precache (`vite.config.mjs`):**
   - Add `{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/, priority: 25 }` to `build.rolldownOptions.output.codeSplitting.groups` (`lines 215–222`) so Three.js never merges into the entry chunk or `vendor` (Chart.js) chunk.
   - Update `serviceWorkerPlugin()` (`vite.config.mjs:120`) filter to `!/^assets\/(vendor|three)-.*\.js$/` so first-visit SW install does not eagerly download the Three.js chunk (first visit to `#tab-3d` caches it on demand via `cacheFirstNetworkFallback`).
3. **Jest mocks & `knip` (`package.json`, `knip.config.ts`, `tests/__mocks__/three.js`):**
   - Add `tests/__mocks__/three.js` (and `tests/__mocks__/three-orbit-controls.js`) mapped via `jest.moduleNameMapper` (`"^three$"`, `"^three/addons/controls/OrbitControls\\.js$"`).
   - Verify `npm run knip` and `npm audit --audit-level=high --omit=dev` pass cleanly with zero phantom-dep or unused-export warnings.
4. **Tests:** Add build/config verification assertions in `tests/sw.test.js` (confirming `assets/three-*.js` is excluded from precache while still cached on runtime fetch) and verify `app/index.html` CSP requires zero relaxation (`no unsafe-eval`, `no external origins`).

**Coverage:** 100% Jest; `npm run knip` and `npm run build` emit a separate `dist/assets/three-*.js` chunk with zero Three.js code in the main entry chunk.

**Acceptance criteria:**
- `npm run build` emits a separate `dist/assets/three-*.js` chunk and the main entry bundle size does not increase materially (`< 2 KB` delta).
- `dist/sw.js` precache manifest excludes `assets/three-*.js` (just like `assets/vendor-*.js`).
- `npm test`, `npm run knip`, and `npm audit --audit-level=high --omit=dev` all exit `0` at 100/100/100/100 coverage.

**Notes for architect:** Confirm exact `three` version pin, coordinate-axis convention (`+Z` downrange vs `+X` downrange, right-handed Y-up), and whether `contracts/view3d-trajectory.md` should be authored as part of `S28-1` before `S28-4` starts.

**Dependencies:** None.

---

### ~~S28-2 — Pure 3D trajectory geometry, scale-exaggeration, Mach coloring & camera framing math (`app/view3d-math.js`) · FE / Math · Size S [Must Have]~~ ✅ Done (PR #260)

**As a** developer building the 3D scene and unit tests, **I want** all trajectory-to-3D coordinate projection, vertical/lateral exaggeration, Mach-regime color classification, time-of-flight interpolation, and camera preset math isolated in a pure WebGL-free ES module, **so that** every geometric calculation is deterministic and 100% unit-tested in Jest.

**Work items:**
1. **Create `app/view3d-math.js` (and add to `package.json` `jest.collectCoverageFrom`):**
   - `computeAutoScale(points, rangeMeters)`: chooses a clean vertical/lateral exaggeration multiplier (e.g. clamped to `[1, 50]` and snapped to readable steps `1`, `2`, `5`, `10`, `25`, `50`) so the trajectory envelope spans ~15–25% of downrange length for clear 3D readability without distortion overload.
   - `projectTrajectory3D(result, opts)`: converts `result.points` into `{ x, y, z, mach, regime, t, rangeMeters, dropCm, lateralCm, windCm, spinCm, coriolisCm, velocityMps, energyJoules }[]` where:
     - `z` = downrange distance (scaled into normalized scene units, e.g. `1 scene unit = 10 m` or meters directly, consistent across grid/camera),
     - `y` = vertical offset `(dropCm + (includeEotvos ? coriolisVerticalCm ?? 0 : 0)) / 100 * yScale`, optionally tilted by `shootingAngleDegrees` when incline display is enabled,
     - `x` = lateral deflection `(windDriftCm + (includeSpin ? spinDriftCm : 0) + (includeCoriolis ? coriolisDeflectionCm ?? 0 : 0)) / 100 * xScale`,
     - `mach` & `regime` (`'supersonic'` ≥ `TRANSONIC_MACH`, `'transonic'` in `[SUBSONIC_MACH, TRANSONIC_MACH)`, `'subsonic'` < `SUBSONIC_MACH`, reusing `resultSpeedOfSound` / `TRANSONIC_MACH` / `SUBSONIC_MACH` from `app/mach.js`).
   - `interpolateFlightState(projectedPoints, rangeMetersOrFraction)`: binary-search linear interpolation returning exact 3D position `(x, y, z)`, velocity, Mach, energy, drop, lateral drift breakdown, MOA/MRAD elevation (`computeAdjustments`), and `timeOfFlightSec` for scrubber and flight playback.
   - `getCameraPreset(presetId, bounds)`: computes deterministic `{ position, target, fov }` for `'isometric'`, `'shooter'`, `'side'`, `'top'`, and `'target'` views framed tightly around the trajectory bounding box.
   - `extractMilestones(result, projectedPoints, opts)`: returns 3D positions & labels for `Zero` (`zeroRangeMeters`), `Max Ordinate` (`maxOrdinateRangeMeters`), `Transonic` (`Mach 1.2`), and `Subsonic` (`Mach 1.0`) markers when within `[0, maxRangeMeters]`.
2. **Tests (`tests/view3d-math.test.js`):** Full unit test coverage across flat/angled trajectories, zero/non-zero wind + spin + Coriolis + Eötvös, `1×` / `10×` / `25×` / `Auto` scale modes, Mach regime transitions, empty/single-point edge guards, interpolation bounds, and all 5 camera presets.

**Coverage:** 100% Jest (`tests/view3d-math.test.js`).

**Acceptance criteria:**
- `app/view3d-math.js` has zero imports from `three` or DOM APIs.
- All coordinate projections, scale clamping, Mach regime classifications, flight interpolations, and camera presets pass deterministic unit assertions at 100/100/100/100 coverage.
- `npm test` and `npm run knip` pass cleanly.

**Dependencies:** `S28-1`.

---

### ~~S28-3 — Add lazy-loaded `3D View` workspace tab (`#tab-3d`), `#view3dPanel` shell & focal bullet selector · FE · Size S [Must Have]~~ ✅ Done (PR #260)

**As a** user exploring computed trajectories, **I want** a `3D View` tab alongside `Trajectory Charts`, `Data Table`, and `Tools` where I can pick which selected round is the focal 3D trajectory (and optionally overlay other selected rounds), **so that** 3D inspection integrates naturally into the existing workspace without slowing initial load.

**Work items:**
1. **`app/index.html` & `app/ballistics.css`:**
   - Add `#tab-3d` (`3D View`) in `.tabs` (`lines 336–340`) and `#view3dPanel` (`class="view3d-panel"`) in `<main class="main">` containing:
     - Top toolbar: focal round `<select id="view3dBulletSelect" aria-label="Focal round for 3D view">`, `"Show other selected rounds"` checkbox (`#view3dShowOthers`), camera preset buttons container (`#view3dCameraBar`), scale exaggeration selector (`#view3dScaleSelect`: `Auto`, `1× True`, `10×`, `25×`), `Reset` & `PNG` action buttons, and active scale badge (`#view3dScaleBadge`).
     - Viewport container (`#view3dViewport`) with canvas mount, empty-state placeholder (`#view3dEmpty`), WebGL-fallback notice (`#view3dFallback`, `hidden`), and compact corner telemetry HUD (`#view3dHud`).
     - Bottom playback/scrubber bar (`#view3dPlaybackBar`: `#view3dPlayBtn`, `#view3dSpeedSelect`, `#view3dScrubber`, `#view3dScrubLabel`).
   - Style `#view3dPanel.active` with `display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden;` (responsive down to `375×667` mobile viewports, `touch-action: none` on the 3D canvas, excluded in `@media print`).
2. **`app/ballistics.js` (and `app/url-state.js` if `tab=` is present from `S26-5`):**
   - Add memoized lazy loader `_loadView3d()` (`_lazyLoad('view3d', () => import('./view3d.js'))`, evicting promise on rejection with user-facing error banner via `_setSimulationError`).
   - Add deferred dirty-flag state (`_view3dDirty`, mirroring `_dopeDirty` / `setTablePendingResults`): `renderResults()` only marks 3D dirty when `#view3dPanel` is inactive and triggers `view3dMod.renderView3D(...)` immediately only when `#view3dPanel` is active.
   - Inside `switchTab(name, el)`: when switching **to** `'3d'`, lazily load and initialize/flush `app/view3d.js`; when switching **away** from `'3d'`, call `view3dMod?.pauseView3D()` so zero GPU frames render in the background!
   - Populate `#view3dBulletSelect` whenever results update, preserving the previously chosen focal `bulletId` if still selected (otherwise defaulting to `results[0]`).
3. **Tests (`tests/ballistics.test.js`, `tests/css-perf.test.js`):** Cover tab switching to/from `'3d'`, lazy load success & failure retry, deferred render flush, pause on tab switch away, focal bullet selection persistence, and CSS token/perf hygiene.

**Coverage:** 100% Jest (`tests/ballistics.test.js`, `tests/css-perf.test.js`).

**Acceptance criteria:**
- Initial page load on `Trajectory Charts` never imports `app/view3d.js` or `three`.
- Clicking `#tab-3d` lazily loads `app/view3d.js` and renders the active selected trajectory; switching `#view3dBulletSelect` re-focuses on any other selected round without re-running physics.
- Switching away from `#tab-3d` immediately pauses the 3D render loop.
- `npm test` and `npm run knip` pass at 100/100/100/100.

**Dependencies:** `S28-1`, `S28-2`.

---

### ~~S28-4 — Three.js trajectory scene renderer, Mach coloring, ground grid, LoS ray, shadow projection & GPU disposal (`app/view3d.js`) · FE / Graphics · Size M [Must Have]~~ ✅ Done (PR #260)

**As a** shooter inspecting a trajectory in 3D, **I want** a crisp, readable WebGL scene showing the bullet's 3D flight curve colored by Mach regime, optical line of sight, ground range grid with distance markers, ground-plane drop-shadow curve, and Zero / Peak / Transonic / Subsonic callouts, **so that** vertical drop and lateral drift are immediately intuitive in three dimensions.

**Work items:**
1. **Create `app/view3d.js` (and add to `package.json` `jest.collectCoverageFrom`):**
   - **Renderer & WebGL guard:** Detect WebGL availability before constructing `WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })`; cap `setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))`; attach `ResizeObserver` on `#view3dViewport`; handle `webglcontextlost` / `webglcontextrestored` events cleanly; if WebGL initialization fails, show `#view3dFallback` with a clear message and zero uncaught errors.
   - **Procedural range environment (zero external assets):**
     - Ground range grid (`GridHelper` / custom `LineSegments`) spanning `0` to `maxRange` with tick markers every `100 m` / `100 yd` and crisp `CanvasTexture` sprite distance labels.
     - Firing-line bore/optic origin marker and dashed optical **Line of Sight (LoS)** ray (`y = 0` at `zeroRange`, showing muzzle sight-height offset below LoS at `range = 0`).
   - **Trajectory geometry:**
     - Focal bullet rendered as a smooth `TubeGeometry` along `CatmullRomCurve3` with per-vertex colors encoding Mach regime (`supersonic` → accent/green, `transonic` Mach 1.2 → amber, `subsonic` Mach 1.0 → crimson) plus a projected ground-plane shadow line (`y = groundY`) and subtle vertical drop-sticks at major range ticks so lateral wind/spin/Coriolis drift reads unambiguously in 3D.
     - When `#view3dShowOthers` is checked and multiple bullets are selected, render secondary active bullets as thinner translucent `Line` / `TubeGeometry` curves in their `colorFor(b)` catalog colors.
     - Render milestone sprites/rings for **ZERO**, **PEAK (Max Ord)**, **MACH 1.2**, and **MACH 1.0** from `extractMilestones()`.
   - **Lifecycle & memory hygiene:**
     - Export `initView3D()`, `renderView3D(results, req, opts)`, `pauseView3D()`, `resumeView3D()`, and `destroyView3D()`.
     - Explicitly `.dispose()` all replaced geometries, materials, and `CanvasTexture`s on every re-render and dispose renderer + `ResizeObserver` + `document` `visibilitychange` / `pagehide` listeners in `destroyView3D()`.
     - Render on-demand (`controls` change, playback active, resize, or theme/data update) rather than spinning an idle 60 fps loop when the camera is stationary, saving laptop and mobile battery!
2. **Tests (`tests/view3d.test.js`):** Unit test WebGL initialization, no-WebGL fallback, `webglcontextlost` / `webglcontextrestored` handlers, trajectory + multi-bullet ghost rendering, milestone sprite creation, `ResizeObserver`, `pauseView3D` / `resumeView3D` / `visibilitychange`, and `.dispose()` invocation counts on rebuild and teardown.

**Coverage:** 100% Jest (`tests/view3d.test.js`).

**Acceptance criteria:**
- Focal trajectory renders in 3D with Mach-colored tube, LoS ray, ground grid, shadow curve, and milestone markers.
- Re-computing trajectories or switching focal bullets disposes 100% of prior scene geometries, materials, and textures (verified via mock `.dispose()` assertions).
- Stationary 3D view does not burn continuous idle rAF frames; hiding tab or backgrounding the browser pauses animation cleanly.
- Missing WebGL or lost context degrades gracefully to `#view3dFallback` with zero uncaught exceptions.
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S28-2`, `S28-3`.

---

### ~~S28-5 — OrbitControls, one-click camera presets & scale-exaggeration controls · FE · Size S [Must Have]~~ ✅ Done (PR #260)

**As a** user exploring drop vs. wind drift from different angles, **I want** smooth mouse/touch orbit-pan-zoom controls, one-click camera presets (`Isometric`, `Shooter POV`, `Side Profile`, `Top-Down`, `Target View`), and a vertical/lateral scale-exaggeration toggle with a clear HUD badge, **so that** I can inspect either true-scale geometry or magnified drop/drift curves effortlessly.

**Work items:**
1. **`app/view3d.js` (`OrbitControls` & presets):**
   - Wire `OrbitControls` with damping (`enableDamping = true`), sensible `minDistance`/`maxDistance` clamped to trajectory bounds, and touch gestures (1-finger orbit, 2-finger dolly/pan).
   - Wire `#view3dCameraBar` buttons (`Isometric`, `Shooter POV`, `Side Profile`, `Top-Down`, `Target View`) and `#view3dResetCamBtn` to `getCameraPreset()`, smoothly interpolating camera position & target over ~300 ms (or snapping immediately when `prefers-reduced-motion: reduce` is active).
   - Add keyboard shortcuts when `#view3dViewport` is focused (`1`–`5` for camera presets, `R` for Reset Camera, `Space` for Play/Pause when `S28-6` lands).
2. **Scale exaggeration selector (`#view3dScaleSelect`, `#view3dScaleBadge`):**
   - Support `'auto'` (default), `'1'` (`1× True Scale`), `'10'` (`10×`), and `'25'` (`25×`).
   - Persist scale preference in `localStorage` (`bv_view3dScale` via `safeGetItem`/`safeSetItem` in `app/prefs.js`), rebuild 3D trajectory geometry in place on change, and update `#view3dScaleBadge` (`Scale: 10× V/L` or `Scale: 1× True`).
3. **Tests (`tests/view3d.test.js`):** Cover all 5 camera presets (animated and `prefers-reduced-motion` instant paths), `Reset Camera`, keyboard shortcuts, and scale-mode persistence + badge updates.

**Coverage:** 100% Jest (`tests/view3d.test.js`).

**Acceptance criteria:**
- Every camera preset frames the active trajectory cleanly; `Shooter POV` aligns behind the optic looking downrange along LoS, `Side Profile` isolates drop/max-ordinate, and `Top-Down` isolates wind/spin/Coriolis drift.
- Switching `#view3dScaleSelect` updates the 3D geometry and `#view3dScaleBadge` immediately and persists across reload.
- `prefers-reduced-motion: reduce` disables camera transition tweening.
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S28-4`.

---

### ~~S28-6 — Interactive range/time scrubber, animated projectile flight playback & live telemetry HUD · FE · Size M [Should Have]~~ ✅ Done (PR #260)

**As a** shooter visualizing bullet flight over time, **I want** a Play/Pause tracer animation and range scrubber synced to a live HUD readout, **so that** I can watch the bullet cross zero, peak at max ordinate, transition through Mach 1.2, and impact downrange while reading exact drop, lateral drift, velocity, energy, and scope holdovers at any range.

**Work items:**
1. **`app/view3d.js` (Playback loop & tracer mesh):**
   - Add a high-visibility projectile marker (`SphereGeometry` + optional subtle halo ring) positioned via `interpolateFlightState(projected, rangeM)` along the focal trajectory curve.
   - Wire `#view3dPlayBtn` (`▶ Play` / `⏸ Pause`, `aria-pressed`), `#view3dSpeedSelect` (`1` real-time, `0.25` slow-mo, `0.1` ultra-slow), and `#view3dScrubber` (`min="0" max="1000"` normalized range slider with `aria-label="Scrub range along trajectory"`).
   - Advance playback by real `performance.now()` delta × `speed` against `totalTimeOfFlightSec` (looping or pausing cleanly at max range, and auto-pausing when the user drags `#view3dScrubber` manually or switches away from `#tab-3d`).
2. **Live telemetry HUD (`#view3dHud`):**
   - Update DOM nodes via `textContent` (zero `innerHTML`, CSP/XSS-safe) showing Range, Time of Flight (`s`), Drop (cm/in), Elevation (`MOA / MRAD`), Lateral Drift total (with Wind / Spin / Coriolis sub-values when non-zero), Velocity (m/s or fps), Mach (with regime badge), and Energy (J or ft·lb).
3. **Tests (`tests/view3d.test.js`):** Cover play/pause/complete lifecycle, speed multipliers, scrubber manual drag updates, HUD formatting in both Metric and Imperial, and auto-pause on tab hide.

**Coverage:** 100% Jest (`tests/view3d.test.js`).

**Acceptance criteria:**
- Clicking Play animates the projectile marker smoothly from muzzle to max range at accurate relative `timeOfFlightSec` pacing; dragging `#view3dScrubber` updates the 3D marker and `#view3dHud` instantaneously.
- HUD values match the trajectory data table and range readout at equivalent ranges.
- Playback never starts automatically on tab open (respecting `prefers-reduced-motion` and battery).
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S28-5`.

---

### ~~S28-7 — Downrange target plate, impact offset reticle & 3D wind-vector indicator · FE · Size S [Should Have]~~ ✅ Done (PR #260)

**As a** precision shooter assessing real-world impact offset, **I want** a scaled target plate at the end of the range showing the bullet's exact point of impact relative to line of sight, plus a 3D wind-direction arrow at the firing line, **so that** crosswind direction and terminal drop/drift offset are unmistakable at a glance.

**Work items:**
1. **Downrange target plate (`app/view3d.js`):**
   - Place a perpendicular circular target reticle (`RingGeometry` + crosshair lines + `CanvasTexture` ring annotations) at `maxRange` centered on the optical Line of Sight (`x = 0, y = 0`), with a contrasting impact dot plotted at the bullet's terminal `(x, y)` offset and a dashed line connecting center-of-target to point-of-impact.
   - When multiple bullets are overlaid (`#view3dShowOthers`), render each active bullet's impact dot on the target plate in its series color so users can visually compare dispersion/POI shift across loads in `Target View`!
2. **3D wind-vector indicator (`app/view3d.js`):**
   - When `req.windSpeedKph > 0`, render a 3D `ArrowHelper` (or procedural chevron arrow + `CanvasTexture` speed/compass label e.g. `"16 km/h from E"`) near the firing line oriented along the meteorological wind vector (`windDirectionDeg`), scaled proportionally to wind speed; omit when `windSpeedKph === 0`.
3. **Tests (`tests/view3d.test.js`, `tests/view3d-math.test.js`):** Assert wind-vector orientation across cardinal/intercardinal angles (`0°` headwind, `90°` from East blowing left/right matching Pejsa sign convention in `engine.ts`, `180°` tailwind, `270°` from West), omission at `0` wind, and single/multi-bullet target plate impact coordinates.

**Coverage:** 100% Jest (`tests/view3d.test.js`, `tests/view3d-math.test.js`).

**Acceptance criteria:**
- Target plate centers on LoS at `maxRange` and plots exact impact offsets for the focal bullet (and comparison bullets when enabled).
- Wind arrow direction matches the sidebar `Wind Dir` convention (`90° = E = right crosswind`) and hides cleanly at zero wind.
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S28-4`.

---

### ~~S28-8 — Light/dark theme sync, Metric/Imperial reactivity & 3D PNG snapshot export · FE · Size XS [Should Have]~~ ✅ Done (PR #260)

**As a** user switching between Light/Dark mode, Metric/Imperial units, or saving visuals for range notes, **I want** the 3D scene and HUD to react immediately to theme and unit toggles and export crisp PNG snapshots, **so that** the 3D view matches the rest of the application seamlessly.

**Work items:**
1. **Theme reactivity (`app/view3d.js`, `app/ballistics.js`):**
   - Define dark (`#080b0f` background, cyan LoS, dim slate grid) and light (`#f0f4f8` background, `#0077aa` LoS, crisp slate grid & dark sprite text) scene palettes in `app/view3d.js`, exporting `applyView3DTheme(theme)`.
   - Invoke `applyView3DTheme(theme)` from `initThemeToggle` callback in `app/ballistics.js` whenever `app/view3d.js` is already loaded (no eager import if not yet loaded!).
2. **Unit-system reactivity (`app/view3d.js`, `app/ballistics.js`):**
   - Invoke `setView3DUnitSystem(unitSystem)` inside `setUnitSystem()` in `app/ballistics.js` (when loaded) to regenerate range marker labels (`m` ↔ `yd`), wind label (`km/h` ↔ `mph`), and `#view3dHud` readouts in place without losing the user's current camera angle or scrubber position.
3. **PNG snapshot export (`app/view3d.js`, `app/io.js`):**
   - Wire `#view3dExportPngBtn` to render one synchronous frame (`renderer.render(scene, camera)`), capture `canvas.toDataURL('image/png')`, and trigger download `<bullet-slug>-3d-trajectory.png` (without enabling `preserveDrawingBuffer: true` during continuous rendering).
4. **Tests (`tests/view3d.test.js`, `tests/ballistics.test.js`):** Verify theme toggle updates scene background & grid colors, unit toggle updates labels/HUD without resetting camera, and PNG export triggers a valid `data:image/png` download.

**Coverage:** 100% Jest (`tests/view3d.test.js`, `tests/ballistics.test.js`).

**Acceptance criteria:**
- Toggling `#themeToggle` updates 3D background, gridlines, LoS color, and distance sprites immediately with legible contrast in both themes.
- Toggling `#unitToggle` converts 3D distance markers, wind arrow label, and telemetry HUD between Metric and Imperial without resetting the user's camera orbit.
- Clicking `PNG` in `#view3dPanel` downloads a non-blank PNG image of the current 3D view with zero CSP violations.
- `npm test` passes at 100/100/100/100.

**Dependencies:** `S28-4`, `S28-6`.

---

### ~~S28-9 — Puppeteer E2E smoke tests, lazy-load budget check & architecture docs (`contracts/view3d-trajectory.md`, `README.md`) · QA / DX · Size S [Must Have]~~ ✅ Done (PR #260)

**As a** maintainer shipping Three.js to production GitHub Pages, **I want** automated Puppeteer E2E verification against `dist/` proving Three.js stays lazy-loaded until `#tab-3d` is opened and renders error-free under strict CSP, plus concise architecture documentation, **so that** regressions in bundling, CSP, or 3D interactivity are caught in CI.

**Work items:**
1. **`tests/e2e/app.e2e.test.js`:**
   - Add `describe('3D trajectory view (Sprint 28)', ...)`:
     1. Intercept/observe network responses during initial `loadApp()` + `waitForResults(1)` on `#tab-charts` and assert **zero** requests matching `/assets\/three-.*\.js/` were fetched.
     2. Click `#tab-3d`, wait for `#view3dPanel.active`, verify the lazy `three-*.js` chunk loads cleanly and either `#view3dViewport canvas` has `width > 0 && height > 0` OR `#view3dFallback` is visibly displayed (graceful fallback if headless environment lacks WebGL/SwiftShader), with zero `pageerror` or console/CSP errors.
     3. Select a second bullet, switch `#view3dBulletSelect` to it, click a camera preset button (e.g. `Side Profile`) and adjust `#view3dScrubber`, asserting `#view3dHud` updates with non-empty range/drop/velocity values.
     4. Switch back to `#tab-charts` and confirm clean transition with zero errors.
2. **Documentation (`contracts/view3d-trajectory.md`, `contracts/CHANGELOG.md`, `README.md`):**
   - Document the 3D coordinate system, scale-exaggeration contract, lazy chunk + SW precache exclusion, WebGL disposal lifecycle, and fallback guarantees in `contracts/view3d-trajectory.md` (logged in `contracts/CHANGELOG.md`).
   - Add `3D Trajectory View` to the Features table, Architecture tree (`app/view3d.js`, `app/view3d-math.js`, `app/view3d-loader.js`), and Test suites table in `README.md`.

**Coverage:** 100% Jest + full Puppeteer E2E (`npm run build && npm run test:e2e`).

**Acceptance criteria:**
- Initial page load fetches zero `three-*.js` assets (asserted in E2E).
- Opening `#tab-3d` renders the 3D view (or verified WebGL fallback) with zero `pageerror`, console, or CSP errors.
- `npm test`, `npm run knip`, `npm run build`, and `npm run test:e2e` all pass cleanly.

**Dependencies:** `S28-1` through `S28-8`.

---

## Findings from Sprint 29 Engine Accuracy Review (`contracts/engine-accuracy.md` §6)

### ~~BUG-DOPE-EXTRAPOLATE · `interpolateAt` clamps past max range on DOPE card · FE / Safety · Size XS [Must Have]~~ ✅ Done

`interpolateAt` (`app/tools.js`) previously returned the last point's drop and wind values for any DOPE distance beyond `maxRangeMeters`. Fixed in `_findBracket` (`app/tools.js`) to return `null` when `distMeters > last.rangeMeters`, so out-of-range DOPE cells display `–` (`tests/tools.test.js`).

---

### ~~UX-RANGE-CARD-END-NOTE · False early-end note when step does not divide max range · FE · Size XS [Could Have]~~ ✅ Done

In `app/range-card.js` (`_buildSection`), early termination now checks `rawPoints[rawPoints.length - 1].rangeMeters < maxM - 0.5` before applying the display cap filter, preventing false `Trajectory ends at …` notes when a non-dividing step produces a trailing point past `maxRangeMeters` (`tests/range-card.test.js`).

---

### ~~ENG-TRUING-REACH-TOL · Truing reachability check rejects ~1% of rounded non-grid ranges · Physics / FE · Size XS [Could Have]~~ ✅ Done (superseded)

`solveTruedMV` and `solveTruedBC` (`app/physics/engine.ts`) evaluate continuous drops directly against `targetFt` via `evalDropCmAtRangeCompiled`, eliminating `evalSimDropCm` and grid-rounding false rejections.

---

## Findings from the wind-drift labelling review (PR #265) and Sprint 25 follow-ups

### ~~BUG-RUN-DESELECT-ABORT · Deselecting every bullet during the first calculation does not stop it · FE · Size XS [Should Have]~~ ✅ Done (PR #286)

`_syncAutoComputeAfterSelectionChange` (`app/ballistics.js`) aborts an in-flight run or sweep when a later one supersedes it, but when the very first run is still in flight and the user deselects all bullets, nothing aborts it and its results still render. Abort it as the sweep path does and add a Jest case for the first-run path.

---

### ~~BUG-SWEEP-STATE-ON-FAIL · A failed run that supersedes a sweep can leave sweep state set · FE · Size XS [Should Have]~~ ✅ Done (PR #286)

When a normal run fails after interrupting a sweep, the sweep flags and legend state are not cleared (`app/sweep.js`, `app/ballistics.js`), so the next render can show sweep chrome over single-run results. Clear sweep state on the failure path and cover it in `tests/ballistics-selection.test.js`.

---

### ~~TEST-ORDER-DEPENDENCE · Tests fail when Jest runs in random order · Test · Size XS [Should Have]~~ ✅ Done

Up to 20 tests in 8 describe blocks failed under `--randomize`, depending on the seed, from three leaks: `tools.js` module state (DOPE distances, unit system, solver hooks) carried between tests, now reset by `_resetToolsState()` in `tests/tools.test.js` and `tests/elev-display.test.js`; `navigator.hardwareConcurrency` overrides in `tests/physics/engine-async.test.ts` were never removed, because jsdom keeps the real value on the prototype; and `jest.resetModules()` in three wiring tests wiped the shared registry, so later lazy imports got `chart.js` / `tools.js` / `range-card.js` copies that the file's mocks did not control. Those tests moved to `tests/ballistics-lazy-chunks.test.js`, which has a registry of its own. Jest config now sets `randomize` and `showSeed`, so every run uses a new order and prints the seed to reproduce a failure (`npx jest --seed=<n>`). 20 seeds pass; coverage stays 100/100/100/100.

---

### UX-DOPE-COR-NOTE · Cor. column has no sign note when there is no wind · FE · Size XS [Could Have]

`#dopeSignNote` explains the Hold column only when `hasHold` is true. With no wind the Cor. (Coriolis) column is still signed but unexplained. Add a one-line note, scoped to when the column is shown.

---

### A11Y-LIGHT-SECONDARY-TEXT · Light theme secondary text is 3.66–4.19:1 · FE · Size XS [Could Have]

Light-theme secondary text measures 3.66–4.19:1 on its panels, below the WCAG AA 4.5:1 target for normal-size text. The dark theme's "MAX ORD" / "PEAK" annotation labels (about 2.6:1, see A11Y-DARK-CONTRAST) are still open as well. Darken the light token and lift the annotation colour, then re-measure both themes.

---

## Test Suite Reduction (audit of 8 Dec 2026, `docs/test-suite-audit-2026-12.md`)

**Goal:** cut about 18 % of the suite (about 410 tests, 8 of the 39 E2E tests) without lowering the safety net: keep 100/100/100/100 coverage, every "core test" listed in the audit, and the mutation score on the safety modules. Steps follow the audit's "Suggested order". The audit was a static review; no timing, coverage or mutation numbers were taken until the Stryker baseline (TEST-1) exists.

### ~~TEST-DEDUP-1 · Trim duplicate wrapper, sweep, theme, export and E2E tests · Test · Size S [Should Have]~~ ✅ Done

First deletion pass (audit steps 1–3, in part): theme-toggle repeats in `tests/ballistics-init.test.js` (prefs behaviour stays in `tests/prefs.test.js`); export wrapper repeats in `tests/ballistics-io-tabs.test.js` (contents stay in `tests/io.test.js`); MH-4 sweep fossils in `tests/ballistics.test.js` (logic stays in `tests/sweep.test.js`); the five identical `accepts` engine tests now exercise their stated inputs and the optional-rule "accepts absent" cases are one test; eight E2E tests folded into existing ones (39 → 31). Jest 54 suites / 2,763 rows and E2E 4 suites / 31 tests pass; coverage stays 100/100/100/100, `knip` and `check-unused-locals` are clean. Still open from audit steps 1–2: constant pins, the Coriolis / wind / slow-bullet / `solveBC` repeats, and the import-validation cases in `tests/ballistics-io-tabs.test.js` (export content is already in `tests/io.test.js`).

---

### ~~TEST-1 · Stryker mutation baseline on the safety modules · Test / DX · Size M [Should Have]~~ ✅ Done

StrykerJS with the Jest runner and `perTest` coverage analysis on `app/physics/engine.ts`, `app/io.js`, `app/url-state.js`, `app/custom-bullets.js`, `app/import-migrate.js`, `app/drag-csv.js` and the DOPE code in `app/tools.js`. Record a baseline score before any further cuts; a test that kills no unique mutant is a deletion candidate, and the score must not drop afterwards. Slow on the RK4 engine: scope it and run it nightly or incrementally, not in the PR gate.

**Baseline (9 Dec 2026, StrykerJS 10.1.1, `ignoreStatic`, full run 96 min on 14 local cores):**

| Module | Score % | Killed | Timeout | Survived | No coverage | Errors |
|---|---:|---:|---:|---:|---:|---:|
| `app/physics/engine.ts` | 79.03 | 1534 | 426 | 520 | 0 | 160 |
| `app/custom-bullets.js` | 84.94 | 880 | 39 | 163 | 0 | 5 |
| `app/drag-csv.js` | 85.23 | 127 | 0 | 22 | 0 | 0 |
| `app/import-migrate.js` | 94.10 | 264 | 7 | 17 | 0 | 0 |
| `app/io.js` | 86.51 | 319 | 8 | 51 | 0 | 0 |
| `app/tools.js` (lines 17–358, DOPE) | 73.57 | 383 | 15 | 143 | 0 | 0 |
| `app/url-state.js` | 74.93 | 255 | 11 | 88 | 1 | 0 |
| **All** | **80.94** | 3762 | 506 | 1004 | 1 | 165 |

Errors are mutants that crash the run and are left out of the score. Later test deletions must not lower a module's score.

**How it runs:** `npm run test:mutation` runs every module; `STRYKER_MODULE=<key> npm run test:mutation` runs one (keys in `stryker.config.mjs`). `.github/workflows/mutation.yml` runs nightly and on demand, one job per module, never on PRs. Each job keeps Stryker's incremental file in the Actions cache, uploads the HTML and JSON report, and writes the score to the job summary. The JSON report lists which tests kill each mutant (`killedBy`), which is how to find deletion candidates. The 28 node-environment test files now name `tests/helpers/jest-env-node.cjs`, which is `jest-environment-node` except inside Stryker workers; without it those files report no per-test coverage and the dry run stops. Stryker's tsconfig rewrite is skipped because TypeScript 7 has no JS API (see the config comment).

---

### ~~TEST-2 · Delete constant pins and subsumed one-off pins · Test · Size XS [Could Have]~~ ✅ Done

Jest 2,763 → 2,731 tests; coverage stays 100/100/100/100, `knip` is clean, and the `istanbul ignore` count is still 28.
- **Pins deleted:** `URL_CB_KEY`, `MAX_URL_CB`, `DEFAULT_MAX_URL_LENGTH`, `POINT_STRIDE` and "returns 10 bullets". Behaviour tests check each value; for `DEFAULT_MAX_URL_LENGTH`, a new `buildShareQuery` test puts the URL exactly on the 2048-character boundary with no options, because no existing test did (devsecops review of PR #277). `POINT_STRIDE` is shared by pack and unpack, so its exact value is not behaviour; the `mach.js FPS_PER_MPS` pin (the unused-locals check covers it); the `pulse-border` line of the dead-CSS test (the unused-keyframes check covers it; the `.bullet-custom-item` check stays); FEAT-2 tests 7 and 8 (the same checks as `physics-accuracy` C5 and C1).
- **Wind:** the five wind tests in `physics-engine` are gone; `wind-direction.test.js` checks the same things more strictly.
- **`solveBC`:** the PERF-17 round trip is folded into N9, which now covers BC 0.15–0.8 at ±0.002 and checks order and 4-decimal rounding.
- **Import:** 23 validation cases leave `tests/ballistics-io-tabs.test.js`, which keeps two wiring tests. `tests/io.test.js` gains the missing-bullet, string-points and Infinity rows, plus a `__proto__` test that sends the key as raw JSON. The old test built its payload from an object literal, which drops the key.
- **Kept on purpose:** the `URL_BULLET_KEY` pin (`contracts/url-state.md` exports it, so removing the export needs the architect); FEAT-2 test 6 (exact 0°=360° and 90°=270° equality, checked nowhere else); L11 and A1 (different ranges and the limit case); and the slow-bullet tests. The audit called those duplicates of N11a/N11c, but N11 only checks termination and accepts either outcome, while these pin the exact result.

---

### ~~TEST-3 · Required-DOM contract, without lowering any coverage threshold · Test / FE · Size S [Could Have]~~ ✅ Done (Phases 1-5)

**Design (accepted 2026-12-08):** `contracts/required-dom.md` and ADR 014. `requireEl()` throws on a missing required element; `optionalEl()` covers the allowed optional lookups; each phase lowers the `sec-audit` ignore ceiling to the actual count. Five phases, one PR each: (1) `tools.js`, (2) leaf helpers, (3) charts, sweep, drag preview and 3D, (4) sidebar controllers, (5) `ballistics.js`.

**Status:** Done. All five phases landed. Phase 1 (`tools.js`: `app/dom.js`, the registry, the two contract tests; 70 required IDs, 25 coverage-only tests deleted, 5 added, suite 2731 → 2711 tests; `istanbul ignore` count 28 → 26, `sec-audit` ceiling 40 → 26). Phase 2 (`range-card.js`, `clicks.js`, `prefs.js`, `table.js`, `mv-sens.js`, `unit-dom.js`, `io.js`: 9 coverage-only tests deleted, 4 rewritten on the real shell, suite 2711 → 2704 tests; `istanbul ignore` count 26 → 19, `sec-audit` ceiling 26 → 19). Phase 3 (`charts.js`, `sweep.js`, `drag-preview.js`, `view3d.js`: 4 coverage-only tests deleted, 1 added, fixtures moved to the real shell, suite 2704 → 2703 tests, after the devsecops fix commit added 2 tests; 8 chart canvas IDs registered as runtime, the `canReuse` probes and the theme legend stamp stay `optionalEl`; no `istanbul ignore` removed, count stays 19, `sec-audit` ceiling stays 19). Phase 4 (`bullet-selector.js`, `custom-bullet-form.js`, `profile-bar.js`, `params-form.js`: 5 coverage-only tests deleted, 1 added, 4 test segments rewritten on the real shell, duplicate shell IDs no longer inserted, suite 2703 → 2699 tests; `card-<id>` and `#customBulletGroup` stay `optionalEl`; 2 `istanbul ignore` removed, count 19 → 17, `sec-audit` ceiling 19 → 17). Phase 5 (`ballistics.js`, the orchestrator: 3 coverage-only tests deleted, 1 test added for auto-compute off, 1 contract test added for the end state, 2 boot-probe tests added, 7 test segments rewritten on the real shell, suite 2699 → 2700 tests; `#bulletList` boot probe (own test file), `card-<id>` in `toggleBullet` and `saveSharedBullet` stay `optionalEl`, every other lookup is `requireEl`; no `istanbul ignore` removed, count stays 17, `sec-audit` ceiling stays 17). Final state: every app module is in `MIGRATED`, `document.getElementById` appears only in `app/dom.js` (enforced by contract test 3), 2700 tests, 17 `istanbul ignore` directives, coverage 100/100/100/100.

Global coverage stays at 100/100/100/100 (decision of 8 Dec 2026): no per-path relaxation. Add one list of required element IDs, one test that `index.html` has them, and a `requireEl()` helper that fails fast. Then delete the per-element `if (el)` guards (about 75 coverage-only tests go with them) so there is no untestable branch left to cover. Every deletion must keep coverage at 100 % and must not remove a guard that protects against a real runtime condition (storage failure, absent optional UI).

---

### ~~TEST-4 · Schema-driven parameter tests and the engine/schema parity decision · Test / Physics · Size S [Should Have]~~ ✅ Done

`tests/param-boundaries.test.js` builds one boundary table from `REQUIRED_/OPTIONAL_NUMERIC_PARAMS` (each edge, one step either side, ±1e9, NaN, ±Infinity and a numeric string) and runs it against `isNumericParamValid`, share-URL decoding (`decodeState`; `windDir` limited to the 8 cardinal steps), saved-profile validation (`isValidProfile`) and the engine's `validate()`.

**Decision: parity test, the engine keeps its own bounds.** The engine matches the schema everywhere except three differences, each listed with the contract that makes it deliberate: wind has no upper limit (`contracts/spa1-ts-engine.md` rule 7), altitude has no upper limit (`contracts/engine-accuracy.md` D7), and sight height accepts 0 and negatives (`contracts/spa1-ts-engine.md`). Having the engine read the schema would change those contracts, which needs the architect. An unlisted difference, or a listed one that stops occurring, fails the test; a new schema key must be mapped to an engine field or marked UI-only (`mvSens`, `clickValueCustom`). Only a `TrajectoryInputError` naming the field under test counts as a rejection, since an extreme accepted value can still make the zero unreachable.

The per-key URL boundary tests in `tests/url-state.test.js` and the bound checks in `tests/param-schema.test.js` were folded into the table. Jest 2,712 → 2,730 tests (38 added, 20 removed); coverage stays 100/100/100/100; `istanbul ignore` count stays 17. Checked by breaking each consumer in turn (engine temperature limit, an engine wind limit, profile range checks, URL validation, a schema `strictMin`): each break fails the new tests.

---

### TEST-5 · Shared case tables, shared helpers and property tests · Test / FE · Size M [Could Have]

Run one case table against all three drag-table validators (`drag-csv`, engine `customDragTable`, `custom-bullets`) and one field × fault table for custom-bullet records and `cb=` decoding. Extract `rovingIndex()` and `withBusyButton()` (duplicated across `bullet-selector.js`, `custom-bullets.js`, `ballistics.js`, `tools.js`) and test each once. Add property tests with fixed seeds for URL, packed-points, export→import and unit round-trips, `convertUnit` and chart label layout, plus fuzzing of the drag CSV, `cb=` and import-JSON parsers.

---

### TEST-6 · Replace implementation-pinning perf tests with a nightly benchmark · Test / Perf · Size S [Could Have]

About 14 tests pin how the code is built (Chart.js registration, `parsing: false`, instance reuse, listener counts, cache internals) rather than what it does. Replace them with a benchmark with 2–3 budgets (simulate five bullets, render compare mode, sweep) run nightly.

---

### TEST-7 · Lint instead of text-matching tests; test impact on PRs · DX · Size S [Could Have]

Move CSS, HTML and docs hygiene from `css-perf`, `fonts`, `index-html`, `static-hygiene` and `docs-integrity` into Stylelint, ESLint and a link check (keep contrast, CSP and print isolation tests). Run `jest --changedSince=origin/main` on PRs and the full suite on `main`. Policy: ticket-specific regression tests only when no existing test would have caught the bug, placed under the behaviour they test; `ballistics.js` tests check wiring only.
