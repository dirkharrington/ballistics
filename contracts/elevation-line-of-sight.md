# Contract: Line-of-sight elevation and versioned result files (ELEV-1, ELEV-2)

**Version:** 1.3.3 · **Date:** 2026-12-01 (amended 2026-12-06) · **Status:** Amended on merge by [`engine-accuracy.md`](engine-accuracy.md) 1.0.0 (`ENG-CORIOLIS`, `ENG-INCLINE-WIND`, `ENG-ZERO-INTERP`, `ENG-TRAIL-ROW`: takes up Q1, Q6, and Q7; updates §3.3a reference zero and wind, L15, L18, L19b, and L20).

**1.3.3 (2026-12-06, documentation only; catches up with shipped code):**
- §6.1 adds the top-level `temperatureC` that JSON import keeps (IO-IMPORT-TEMP).
- §6.6 DOPE card row uses the column names shipped in UX-DOPE-WIND-SIGN (PR #265): `Drift MOA`/`Drift MRAD`, not `Wind MOA`/`Wind MRAD`. Values and signs are unchanged.

**1.3.2 (2026-12-05, Sprint 29 amendment):**
- Q1, Q6, and Q7 are resolved and superseded by [`engine-accuracy.md`](engine-accuracy.md) 1.0.0 (ADR 013). §3.3a (`los-reference.js` zero `'own'` and `windModel: 'ode'`), L15w, L18, Z1 (replaces L19b), and Z2 (replaces L20) move there.

**1.3.1 (stage-2 rulings, builder commit 6bfab30; the builder stopped correctly on GG1′):**
- **R13 GG1′ point count.** Two golden cases (`223-rem-55gr condB G7`: 41 → 41 → 42; `308-win-168gr condB G7`: 41 → 42 → 41; max 1000 m, step 25 m) differ only by a trailing row at 1025 m. Verified in `integrateTrajectoryFps` (6bfab30, lines 534–559): the loop runs while `x/3 ≤ maxRangeYd + stepYd` and samples when `rangeYd ≥ nextYd − 0.01`. A row at `maxRange + step` therefore appears only if some step lands in the last 0.01 yd (≈ 9 mm) before loop exit. Steps are 0.15–0.45 m long, so the row's presence depends on step phase, not on correctness. `simulate` does not trim it. The quirk predates ELEV-1. **Ruling: option (a), narrowed** (§3.4 GG1′). The count is compared over in-range rows only, and the trailing row is bounded. (b) is rejected because a per-case exception list doesn't carry over to the next re-baseline. (c) is rejected because it changes engine output outside this contract's scope. The follow-up is Q7.
- **R14 Test edits beyond §10.1 approved** (all keep their relations; §10.1 "Approved stage-2 test edits").
- **R15 TOF change table.** The §3.4 prediction `(Δt/2)·(v₀/v − 1)` is right in mechanism, but it was given without its measurement resolution. Observed changes of up to about 1.9× are inside that resolution, so nothing is unexplained and nothing blocks (§3.4 "explained change").

**1.3.0 (user decisions of 2026-12-01; ELEV-1 checkpoint e790bd7, PR #249 head 90e3419):**
- **R7 Position update fixed now (user choice B).** All three integration loops become full classic RK4 (§2.2a). GG1 bit-identity can no longer hold. It is replaced by an independent full-RK4 agreement gate at every point and every output field (L18, tightened), an old-vs-new consistency gate (GG1′), E-EXT, and the hand-integration bands (§3.4). §3.5 lists what can no longer be verified.
- **R8 `solveBC` pins.** The L16 frame check becomes a 4-dp **bracket** test, because a 4-dp BC can't reproduce a measurement more finely than one rounding step. Every pin is re-evaluated under the fixed integrator; the PERF-30 −5000 cm case is asserted as whatever it is then, interior root or clamp (§9.1 L16).
- **R9 Notice detection** widened to any stored app key, including parameter prefs, read from a snapshot taken before init writes anything (§7.1).
- **R10 Range card.** Conditions come only from `results[0].request` (no `lastReq` fallback), and withholding is fail-closed. See `s25-12-range-card.md` 1.3.0.
- **R11 Text fixes.** §6.3 E5 (neighbour distance, not span), §2.2 (the obsolete "stop if N9 …" sentence), B5 (the max-ordinate peak can lie beyond the zero).
- **R12 Q5 settled:** fail-closed withholding is confirmed and defined exactly (§6.6).

**1.2.0 (checkpoint 9912768):** two rulings; in both, the contract was wrong again.
- **R5 Reference integrator.** The §3.3a reference now uses the engine's own time-stepping scheme (RK4 velocity, position advanced with the new velocity, Δt 0.0005 s). The frame gate keeps its tolerance. The engine's first-order position error is bounded separately against a full-RK4 reference by new committed test L18, at 0.1 MOA (§3.3b). The limitation is recorded with its measured size, and a follow-up story is recommended (§3.5).
- **R6 L17b input.** The N9 round trips never reach the break; the builder's swept input does. The tolerance is unchanged.

**1.1.0 (after the ELEV-1 builder ran the engine at checkpoint 771de17):** four rulings, each saying which side was wrong. The engine was right in all four; the contract was wrong.
- **R1 GG4.** The §3.3 estimate is not valid at long range, so the incline gate becomes an independent earth-frame integration with a stated tolerance (L15, §3.3a). The §3.3 band now applies only up to 600 m.
- **R2 Pinned `solveBC` values.** Old pins (N16a 0.0683 and others) encoded the bore-line rule. Each is re-pinned, and each re-pin must pass a frame check (L16).
- **R3 Spot values.** They were estimated from rounded data. §3.4 now lists the engine's numbers, and GG2 remains the authority.
- **R4 Two UI relational tests** encoded the old physics. §10.1 B5 gives the replacement assertions. The `solveBC` convergence break gets a tolerance above the new objective's noise floor, and both lost branches get covering inputs (§2.2, L17).
**Owner:** architect · **Builders:** backend builder (ELEV-1, engine), ux-frontend (ELEV-2, UI and files). There is no server; "backend" means `app/physics/**`.
**ADR:** [`../docs/adr/012-line-of-sight-drop-and-result-file-v2.md`](../docs/adr/012-line-of-sight-drop-and-result-file-v2.md) (ADR 012)
**Amends on merge:** `spa1-ts-engine.md` §4.2/§4.5 (1.2.0), `engine-drag-calibration.md` §6 (1.1.2), `s25-12-range-card.md` (1.1.0). Each carries a banner.
**Wire impact:** no network. The exported JSON file format changes (`exportVersion: 2`, §6). CSV and Markdown keep their columns.

Builders implement this contract exactly. To change it, propose the change to the architect. Don't edit this file.

---

## 0. The bug

`simulate()` reports `dropCm = (y − x·tan θ₀) × 12 × cosAngle`: the bullet's height relative to the **bore line**, not the line of sight (`engine.ts` line 527; `spa1-ts-engine.md` §4.5; `engine-drag-calibration.md` §6.3). No UI code converts it. Every consumer treats it as line-of-sight (LOS) path: `computeAdjustments` says "to bring impact to LoS", MPBR expects a negative near-muzzle sight height, and both truing cards ask for "Observed drop (below line of sight)".

**Evidence** (`tests/fixtures/spa1-golden.json`, current engine):

| Case | Point | `dropCm` | DOPE today | Correct |
|---|---|---|---|---|
| `223-rem-55gr condA G1` (100 m zero, 38.1 mm) | 100.3 m | −5.6 | +1.9 MOA up **at the zero** | ≈ 0 |
| `308-win-168gr condA G1` (100 m zero, 38.1 mm) | 100.1 m | −8.0 | +2.7 MOA up at the zero | ≈ 0 |
| `308-win-168gr condA G1` | 600.1 m | −390.7 | +22.4 MOA | ≈ +18.5 MOA (≈ −323.8 cm, §3.4) |
| `223-rem-55gr condA G1` | 1000 m | −1983.9 | +68.2 MOA | +65.1 MOA (−1893.6 cm, engine) |

The error is `x·tan θ₀ − h` (θ₀ the bore angle, h the sight height): the DOPE card, Data table, charts, range card and exports tell the shooter to dial **about 2–4 MOA too much elevation** for typical rifle rounds, so shots land high. The `condD` cases (300 m zero, −30°) show −54.5 cm at 300.1 m, but those also carry the incline defect below.

**Related defects fixed here** (same lines of code):
1. **Incline.** The engine moves the zero to the horizontal distance `zero × cos φ` (`engine.ts` line 671), integrates level fire, reports `rangeMeters` as *horizontal* distance, and multiplies the whole bore drop by `cos φ`. A rifle is zeroed once, on level ground; on an incline the bore-to-sight angle does not change.
2. **Max ordinate.** `maxOrdinateCm` is the peak height above the muzzle's horizontal line, sampled only at output points. The chart draws it on the drop chart as if it were LOS-relative.
3. **Truing.** MV and BC truing compare an LOS observation with a bore-line prediction, so trued bullets come out too flat (MV or BC overstated; at 500 m with a 100 m zero the .308 needs about 22 % less drop than it really has). They were consistent with the old DOPE card at the truing range only because the two errors cancelled there.

---

## 1. Decisions

| # | Decision | Main alternative and why not |
|---|---|---|
| D1 | **The engine emits LOS-relative values under the existing names.** `dropCm` becomes the path relative to the line of sight, measured perpendicular to it (negative = below). No new field. | **New field `pathCm`, keep `dropCm` bore-relative.** Every consumer would have to switch fields, the packed worker buffer would grow a slot, and a missed consumer silently stays wrong. Every current consumer and label already assumes LOS (§4), as do the backlogged 3D-view stories. **Shared UI conversion.** The zero angle is not in the output, so the UI would have to infer it from sampled points (interpolation error, §6.3) and repeat that in 15 places. |
| D2 | **Incline model.** The rifle is zeroed at `zeroRangeMeters` on **level ground** in the run's atmosphere. The shot is integrated in the **line-of-sight frame**: x along the LOS, y perpendicular to it, gravity split into `g·sin φ` along and `g·cos φ` across. `rangeMeters` is the slant (rangefinder) distance. | Keep the cosine rule (approximate, and moves the zero). An earth-frame integration with a rotated readout gives the same answer with more code. Rotating gravity is exact for a point mass, because drag acts along the velocity in any frame. |
| D3 | **Signs and the muzzle row.** `Drop` negative = below the LOS. `MOA↑`/`MRAD↑`/elevation clicks positive = dial up. Wind drift positive = right (PR #247). At range 0 the drop is `−sightHeight` (−3.8 cm at 38.1 mm) and every angular correction shows `–`. | Show 0 at the muzzle (hides the sight-height offset that MPBR and the charts need). |
| D4 | **Max ordinate** is the highest LOS-relative path between the muzzle and `maxRange`, tracked at **every integration step**. | Sample-only (misses the peak by up to half a step). |
| D5 | **Truing and BC back-calculation** match LOS observations against LOS predictions. They require a range **beyond the zero**, where the path is monotonic in MV and BC. | Allow any range (inside the zero the BC response inverts, and near the zero it vanishes). |
| D6 | **Previously trued bullets** are not changed (the observation was never stored). A one-time notice lists them and tells all returning users to discard old DOPE cards (§7.1). | Auto-adjust (impossible without the observation). |
| D7 | **Result files carry a per-result `exportVersion: 2`.** Imported results carry a `provenance` object. | A top-level envelope `{ version, results }` breaks the current importer (it requires an array), so a file from the new app could not be opened by a cached old app. A per-result field is ignored by old importers, and the values it carries are already right for them. |
| D8 | **Old files are corrected automatically** where the correction is exact enough (§6.3, §6.4). Anything that cannot be corrected safely is **withheld**, not guessed (§6.6). | Reject old files (user chose automatic correction). Show uncorrected values with a warning (a printed card loses the warning). |
| D9 | **Range card conditions** come **only** from `results[0].request` when it has a usable zero; otherwise there are none (1.3.0). See `s25-12-range-card.md` 1.3.0. | Fall back to `req`/`lastReq`: after compute → import → unit toggle, that is a stale request and prints the wrong zero, wind and cap over imported rows (PR #249 Medium). Resetting `lastReq` on import would also change sweep and truing. |
| D10 | **Coriolis and Eötvös magnitudes are not changed here.** See Q1. | — |
| D11 | **Full classic RK4 for position as well as velocity** in every integration loop (1.3.0, user decision). | Keep the first-order position update and record it as an exception (1.2.0). The user chose to fix it now. |

---

## 2. Engine specification (ELEV-1)

### 2.1 Geometry

```
φ  = shootingAngleDegrees · π/180            (positive = uphill; default 0)
h  = (sightHeightMm ?? 38.1) / 25.4 / 12     ft
θz = findZeroAngleFps(mvFps, divisor, rho, zeroRangeMeters · FT_PER_M, h, dragTable)
                                             level zero: no cos φ (was × cosAngle)
LOS frame: bullet starts at (0, 0) with velocity (v₀ cos θz, v₀ sin θz); the LOS is y = h.
gAlong = G_FPS2 · sin φ ,  gPerp = G_FPS2 · cos φ
RK4 stage i: ax_i = −vx_i·k_i − gAlong ;  ay_i = −vy_i·k_i − gPerp
path(x) = y(x) − h                           ft; reported ×12×2.54 as dropCm
```

At φ = 0: `Math.sin(0) === 0` and `Math.cos(0) === 1`, so `gAlong = 0`, `gPerp = 32.174` exactly, and `−vx·k − 0 === −vx·k` in IEEE arithmetic. The gravity split therefore changes nothing in level fire. **Since 1.3.0, level-fire trajectories are no longer bit-identical to the pre-ELEV-1 engine:** the position update (§2.2a) changes every field slightly. §3.4 says how that is verified instead.

### 2.2 Code changes (`app/physics/engine.ts`)

| Where | Change |
|---|---|
| `simulate()` lines 669–672 | `const losRad = (params.shootingAngleDegrees ?? 0) * Math.PI / 180;` `const zeroFt = params.zeroRangeMeters * FT_PER_M;` (drop `cosAngle`). The `findZeroAngleFps` call is unchanged. Pass `losRad` and `sightHtFt` to `integrateTrajectoryFps`. |
| `integrateTrajectoryFps` signature (`@internal`) | `(mvFps, angle, bc, rho, wLbs, windMph, maxRangeYd, stepYd, losAngleRad = 0, dragTable = …G1@15 °C, extras = {}, soundFps = soundSpeedFps(15), sightHtFt = 0)`. The 9th parameter changes meaning from `cosAngle` to `losAngleRad` (both default to level fire). `sightHtFt = 0` makes direct test calls report height above the muzzle. |
| `integrateTrajectoryFps` body | Precompute `gAlong`, `gPerp` (§2.1) and use them in all 4 RK4 stages (8 expressions). Remove `tanAngle`. Sample: `dropCm: Math.round((y - sightHtFt) * 12 * CM_PER_INCH * 10) / 10 + 0`. |
| Max ordinate | Before the RK4 step, on **every** iteration with `x / 3 <= maxRangeYd`: `if (y - sightHtFt > maxPathFt) { maxPathFt = y - sightHtFt; maxPathX = x; }`, initialised to `maxPathFt = -sightHtFt, maxPathX = 0`. Return `maxOrdIn = maxPathFt * 12`, `maxOrdRangeYd = maxPathX / 3`. `simulate()` rounds as today and adds `+ 0`. |
| `evalDropCmAtRange` line 802 | `dropCm: (yAtTarget - sightHtFt) * 12 * CM_PER_INCH`. Remove `tanAngle`. Still level fire. |
| `solveBC` | New first guard after the finiteness checks: `if (!(rangeM > SOLVE_BC_ZERO_M)) return null;` with `const SOLVE_BC_ZERO_M = 100;` also used for `zeroFt`. `measuredDropCm` is the LOS path (negative = below). |
| `solveBC` convergence break (1.1.0) | Replace the literal in `if (Math.abs(fMid) <= 1e-7) break;` with `const SOLVE_BC_PATH_TOL_CM = 1e-4;`. **Why the engine needs this:** the bore-line objective barely depended on the zero angle, but the LOS path does (`∂path/∂θ ≈ x`). `findZeroAngleFps` exits at a height error of 1e-9 ft, which is an angle error of about 3e-12 rad and a path error of about 1.5e-7 cm at 500 m. So a 1e-7 cm test sits at the noise floor and fires only by coincidence. 1e-4 cm is about 1000× above that floor and corresponds to under 1e-6 in BC, far below the 4-dp rounding of the result, so accuracy is unchanged. The covering input is L17b. The 1.1.0–1.2.0 sentence "stop if the N9 cases don't reach 1e-4" is withdrawn: they end on the bracket stop, which is correct behaviour (R6). |
| Position update, all three loops (1.3.0) | §2.2a |
| Unchanged | Validation, `findZeroAngleFps` (its bracketing and secant logic; its height evaluation changes through §2.2a), wind lag formula (`mvHorizFps` is the initial along-LOS speed), spin drift, Coriolis/Eötvös (Q1), supersonic limit, density altitude, `resolveDrag`, V4 guard, the worker protocol and `packed-points.ts` layout (slot 1 keeps the name `dropCm`). |

### 2.2a Position update: full classic RK4 (1.3.0, D11)

**Today** (verified at checkpoint 9912768/e790bd7): `evalHeightAtZero` (zero finder, ≈ lines 419–422), `integrateTrajectoryFps` (trajectory, ≈ 625–627) and `evalDropCmAtRange` (`solveBC` objective, ≈ 808–811) each advance velocity with the four RK4 stages and then position with the **updated** velocity: `x += vx * DT_S; y += vy * DT_S`. That is first order in position, with an error of about `(Δt/2)·Δv`.

**Change, identical in all three loops.** The stage velocities `(vx, vy)`, `(vx2, vy2)`, `(vx3, vy3)`, `(vx4, vy4)` already exist. Replace the four update lines with:
```ts
const dx = sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);   // uses the PRE-update vx, vy
const dy = sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
x  += dx;
y  += dy;
// integrateTrajectoryFps only: t += DT_S; then the existing vx < MIN_VEL_FPS stop
```
- `dx`/`dy` must be computed **before** `vx`/`vy` are updated.
- Nothing else in the loops changes: `prevX`/`prevY` bookkeeping in `evalDropCmAtRange`, the stop conditions, sampling, max-ordinate tracking, `DT_S = 0.0005`.
- All three sites must use the same scheme, because the zero angle, the trajectory and the `solveBC` objective must describe the same path. A mismatch between the zero finder and the trajectory would put the zero in the wrong place. L19 tests each site.
- **The interpolated zero is not part of this change** (scope = position update). `evalHeightAtZero` still returns the height at the first step at or past the zero range. Including it is Q6; see §3.5 for what is verified without it.

**Performance.** Per step this adds four multiply-adds and two temporaries, beside four drag look-ups and four square roots, so under 2 % is expected. It applies equally to `solveBC` (about 10–20 trajectories per solve), sweeps (5 × N runs) and the effective-range fine runs (sampling every 0.25 m: cost scales with RK4 steps, not samples, and the step count doesn't change). The builder benchmarks before and after: the §6.1 bullet to 2000 m at 0.25 m step, the N9 `solveBC` cases, and a 5-bullet sweep. Report the numbers in the PR. **Stop and report if any is more than 5 % slower.**

**Termination** is unchanged in kind: the loop still stops at `vx < MIN_VEL_FPS` or `x/3 > maxRangeYd + stepYd`. Downhill, `gAlong < 0` accelerates `vx`, which only shortens the run.

### 2.3 Output semantics (replaces `spa1-ts-engine.md` §4.5 rows on merge)

| Field | Definition | Rounding |
|---|---|---|
| `rangeMeters` | Distance **along the line of sight** (slant range) | as today |
| `dropCm` | Path relative to the LOS, perpendicular to it. Negative = below. `−sightHeight` at range 0; ≈ 0 at the zero on level fire | `Math.round(v*10)/10 + 0` |
| `maxOrdinateCm` | Highest path above the LOS within `[0, maxRange]`, every RK4 step. Negative only if the bullet never rises above the LOS before `maxRange` | `Math.round(v*10)/10 + 0` |
| `maxOrdinateRangeMeters` | Slant range of that peak | as today |
| `windDriftCm`, `spinDriftCm`, `coriolis*`, `velocityMps`, `energyJoules`, `timeOfFlightSec` | Unchanged definitions. For φ ≠ 0 the numbers change slightly because gravity now acts along the path. Since 1.3.0 every value changes slightly at any angle (position update, §2.2a) | as today |

### 2.4 `app/physics/types.ts` comments

- `TrajectoryPoint.rangeMeters`: `// distance along the line of sight (slant range)`
- `TrajectoryPoint.dropCm`: `// path relative to the line of sight, cm, perpendicular to it; negative = below; −sightHeight at range 0 (ELEV-1)`
- `TrajectoryResult.maxOrdinateCm`: `// highest path above the line of sight within maxRange, cm (ELEV-1)`
- `TrajectoryParams.shootingAngleDegrees`: `// [-45, 45]; line-of-sight angle, positive = uphill; default 0. The rifle is zeroed on level ground.`
- `SolveBCParams.measuredDropCm`: `// path relative to the line of sight at rangeM, negative = below; 100 m zero, 38.1 mm sight; rangeM must exceed 100`

---

## 3. Verification

### 3.1 Level fire, worked example (`engine-drag-calibration.md` §6.1 inputs: .308 168 gr, G1 0.475, 807 m/s, 100 m zero, 38.1 mm)

Path = bore drop + x·(h − D(100))/100 − h, with the hand-integrated bore drops of §6.3 there (h = 3.81 cm, slope 0.1177 cm/m):

| R (m) | Bore drop (cm) | **`dropCm` after ELEV-1** | MOA↑ | MRAD↑ |
|---|---|---|---|---|
| 0 | 0 | −3.8 | – | – |
| 100 | −7.96 | 0.0 | 0.0 | 0.0 |
| 200 | −33.7 | −14.0 | 2.4 | 0.7 |
| 300 | −80.4 | −48.9 | 5.6 | 1.6 |
| 400 | −152.1 | −108.8 | 9.4 | 2.7 |
| 500 | −253.7 | −198.7 | 13.7 | 4.0 |
| 600 | −391.3 | −324.5 | 18.6 | 5.4 |

Test L3 applies the existing §6.4 bands (±2 % at 200–600 m, ±0.3 cm at 100 m) to this column.

### 3.2 External check: Federal Gold Medal Match GM308M

Federal's published table (168 gr SMK, G1 0.462, 2650 fps, 24 in barrel, 1.5 in sight height; Federal LE product page `https://le.vistaoutdoor.com/ammunition/federal/rifle/details.aspx?id=150`, retrieved 2026-11-30; "n/p" = not published):

| Zero | 100 yd | 200 yd | 300 yd | 400 yd | 500 yd |
|---|---|---|---|---|---|
| 100 yd (in) | 0 | −4.3 | −15.3 | n/p | n/p |
| 200 yd (in) | +2.1 | 0 | −8.9 | −25.5 | −51.5 |
| Velocity (fps) | 2460 | 2277 | 2103 | 1936 | 1778 |

**Independent hand check.** Converting the §6.3 hand-integrated bore drops (BC 0.475, 2647.6 fps), interpolated to yards, with the §3.1 formula gives: 100 yd zero −4.27 / −15.24 in; 200 yd zero +2.13 / −8.84 / −25.52 / −51.46 in. That agrees with Federal to within 0.1 in, which confirms the conversion and the sign convention. The BCs differ by 2.8 %; at BC 0.462 the engine should show about 1–1.5 % more drop at 400–500 yd, still inside the bands below.

**Result (1.1.0, checkpoint 771de17, old integrator; re-run on stage 2 in 1.3.0 with the same bands):** E-EXT passes. Engine vs Federal: 100 yd zero, 300 yd −15.293 vs −15.3 in; 200 yd zero, 500 yd −51.940 vs −51.5 in (0.85 %); velocities within 0.7 %.

**Test E-EXT** (`tests/physics-engine.test.js`): bullet `{ bulletWeightGrams: 10.886, muzzleVelocityMps: 807.72, ballisticCoefficient: 0.462, bulletDiameterMm: 7.82 }`, params `{ zeroRangeMeters: 182.88 | 91.44, maxRangeMeters: 457.2, stepMeters: 91.44, windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1' }`. Interpolate `dropCm` linearly at exactly k × 91.44 m and divide by 2.54. Each published path must hold within **±max(0.3 in, 3 %)**, and each published velocity within ±1.5 %. Record the engine's numbers in the PR description. If a band fails, stop and report; don't widen it.

### 3.3 Incline (internal consistency; no external table checked)

For the §6.1 bullet with φ ≠ 0, the "improved rifleman's rule" estimate is `P̂(R) = cos φ · D₀(R) + R·tan θz·100 − h`, where `D₀(R) = path₀(R) − R·tan θz·100 + h` comes from the φ = 0 run, and `tan θz = Math.tan(findZeroAngleFps(...))` with the same inputs. It ignores the along-path gravity component (about 1 % of the drop at 600 m and 30°).

**Valid up to 600 m only (1.1.0).** The neglected along-path term `g·sin φ` changes the speed by roughly `g·sin φ·t`. Its effect on the drop therefore grows with time of flight, not linearly with range. 1.0.0 assumed it stayed near 1 % everywhere. The builder's run shows otherwise: in the −30° `condD` cases it reaches 2–3 % at 950–1350 m and about 12 % at 2000 m (.223 G1: engine −15489.8 cm vs estimate −17549.4). An independent integration that omits along-path gravity reproduces the estimate to within about 21 cm, so the **estimate**, not the engine, is at fault. The table below is therefore an approximate check at ≤ 600 m. §3.3a is the gate at every range.

| Check | Expected |
|---|---|
| φ = ±30°, path at the 100 m zero (shoots high) | +0.8 … +1.4 cm (estimate +1.07) |
| φ = ±30°, 300 m | `P̂` ≈ −38.1 cm, band ±(2 %·cos φ·|D₀| + 0.5 cm) ≈ ±1.9 cm |
| φ = ±30°, 600 m | `P̂` ≈ −272.1 cm, band ≈ ±7.3 cm |
| Uphill vs downhill, 600 m | path(+30°) < path(−30°) and velocity(+30°) < velocity(−30°) |

### 3.3a Independent full-RK4 reference: frame and accuracy gate (rewritten in 1.3.0)

The reference is a separate integrator written in the test file (`tests/physics/los-reference.js`, a test helper, not shipped). It must not import or call `integrateTrajectoryFps`, `evalHeightAtZero` or `evalDropCmAtRange`.
- **Frame.** Earth axes: X horizontal, Y up, gravity `(0, −32.174)` ft/s². Launch speed `v₀` at elevation `φ + θz`.
- **Zero angle.** `θz = findZeroAngleFps(...)` with the **level** inputs (`zeroRangeMeters·FT_PER_M`). Shared with the engine, because the engine's zero is not interpolated (Q6), so an independent exact zero would differ by up to one step's overshoot. L20 bounds that separately, and L19b checks the zero finder's integrator. If Q6 adds zero interpolation, the reference solves its own zero (bisection to 1e-12 rad, height interpolated at exactly the zero range) and stops sharing.
- **Drag.** Acceleration `−kDrag·Cd(|v|)·|v|·v`, with `kDrag = CD_TO_RETARD·rho/divisor`, `rho = stationAirDensityRatio(...)` and `Cd` from `referenceDragTable(model, soundSpeedFps(T))` by the test's **own** linear interpolation (clamped at the ends).
- **Integration (1.3.0).** **Classic RK4 for position and velocity**, **Δt = 0.00025 s** (half the engine's step). Stop once the slant distance passes the last engine point.
- **Readout.** Slant `s = X·cos φ + Y·sin φ`; path `p = −X·sin φ + Y·cos φ − h`; speed `|v|`; time `t`; wind drift `windFps·(t − s/(v₀ cos θz))·12` in → cm, the engine's lag formula. Interpolate each linearly at `s = rangeMeters·FT_PER_M` for each engine point. Also compute the slopes `dp/ds`, `d|v|/ds`, `d(wind)/ds` there.
- **Tolerances (L18, every point, 1.3.0).** These are derived from rounding alone. `rangeMeters` is within 0.05 m (5 cm) of the true sample position, and each output field is rounded:
  - `dropCm`: `≤ 0.06 + 5·|dp/ds| + 1e-5·|p|` cm
  - `velocityMps`: `≤ 0.06 + 0.05·|d|v|/ds|` m/s
  - `timeOfFlightSec`: `≤ 0.00006 + 0.05/|v|` s
  - `windDriftCm`: `≤ 0.06 + 5·|d(wind)/ds|` cm

  The engine is RK4 at 0.0005 s and the reference RK4 at 0.00025 s, so their truncation difference is far below these. Halving the reference step already moved it by under 1e-5 cm. Any miss means a real disagreement: **stop and report, don't widen.**
- **Cases (L18, committed, Jest timeout 20,000 ms):** the §6.1 bullet at φ ∈ {0, +30, −30, +15} to 1000 m, step 50 m; golden `223-rem-55gr condA G1` (level, to 1000 m); `223-rem-55gr condD G1`, `223-rem-55gr condD G7` and `308-win-168gr condD G1` (−30°, to 2000 m); `308-win-168gr condB G1` (+20°). The one-time gate GG-R (§3.4) runs the same check on every point of every golden case.
- **Discrimination (L15, committed, 1.3.0).** Three deliberately wrong variants of the reference must each **fail** the `dropCm` tolerance against the engine:
  - along-path gravity dropped: at the ≈ 600 m point of every inclined L18 case;
  - along-path gravity sign-flipped: same points;
  - the old first-order position update (`X += vX_new·Δt` at 0.0005 s): at some point ≥ 1000 m in each `condD` case.

  This proves the gate can see both a frame error and a return of the integrator defect.
- **What this gate catches:** gravity decomposition errors; readout errors (sight-height offset, rotation, slant vs horizontal range); drag not acting along the velocity; truncation-order or step-size regressions in the trajectory loop; bookkeeping errors in velocity, time and wind drift.
- **What it cannot catch:**
  - Inputs it shares with the engine: drag tables, `CD_TO_RETARD`, density and sound speed. N5–N8, the §6.4 hand-integration bands (N1) and the external E-EXT anchor those.
  - The zero angle (shared; L19b and L20 instead).
  - Model assumptions common to both: point mass, flat earth, constant g, no yaw.
  - Common-mode misunderstanding, since the same builder writes both. The formulas are fixed by this contract to limit that.
- **History.** 1.1.0 asked for exactly this full-RK4 reference, but the engine was then first order in position, so the gate measured the engine's integrator instead of the frame. 1.2.0 worked around that by giving the reference the engine's scheme. 1.3.0 fixes the engine (§2.2a), so the reference no longer needs to share its scheme.
- **Why 1.2.0 used the engine's scheme (historical).** Verified in `engine.ts` (lines 419–422, 625–627 and 808–811 at checkpoint 9912768): each step updates velocity by RK4 and then position with the **new** velocity (`x += vx * DT_S`). The position is therefore only first order in Δt. Its error is about `(Δt/2)·Δv` (a quarter-millisecond time skew), which a full-RK4 reference does not share. With the 1.1.0 full-RK4 reference, every inclined case and the level cases missed the tolerance, by up to 2.83× (223 condD G1, 1000 m: 1.640 cm against 0.592 allowed). Halving the reference step changed it by under 1e-5 cm, so the misses are the **engine's** truncation error, not the reference's. The scheme predates ELEV-1, and GG1 locks it. The builder's earlier "within 0.6 cm" check had in fact used the engine's scheme. Options measured: (A) engine scheme at 0.0005 s: 0 misses, worst 0.47 of the allowance; (B) engine scheme at 0.00025 s: up to 1.63× over; (C) full RK4 with a tolerance widened up to 2.83×. **Decision: A.** Its purpose is to check the frame, and its tolerance is unchanged. C would widen the frame gate to absorb an unrelated error. Integrator accuracy is bounded separately and explicitly in §3.3b.
### 3.3b Integrator checks per site, and zero placement (1.3.0)

The 1.2.0 accuracy bound (0.3 cm + 0.1 MOA·R against full RK4) is **superseded**. L18 now holds the engine to rounding-level agreement with full RK4, which is far tighter. Under the old scheme it failed only at golden 223 condD G1/G7 beyond 1850 m (6.50 cm against 6.10 at 2000 m). The new checks:
- **L19a, trajectory loop (vacuum).** `integrateTrajectoryFps(3000 fps, 0.01 rad, bc 1e9, …, sightHtFt 0)` with 1000 yd max range and a 100 yd step. Drag is about 1e-13 of gravity, and RK4 is exact for constant acceleration. Every point's `dropCm` equals the parabola `x·tanθ − g·x²/(2v₀²cos²θ)` (→ cm) at `rangeMeters`, within `0.05 + 5·|slope|` cm. The old scheme is off by `g·t·Δt/2` (0.245 cm at 1 s) and fails.
- **L19b, zero finder (vacuum).** `findZeroAngleFps(3000 fps, 1e9, 1, 300 ft, 0.125 ft, G1 table)` returns θ. Let `vx = 3000·cos θ`, `n = ceil(300/(vx·Δt))` and `xₙ = n·vx·Δt`. Then `|xₙ·tanθ − g·xₙ²/(2·3000²·cos²θ) − 0.125| ≤ 2e-9` ft (the solver's own exit is 1e-9 ft). The old scheme is off by about 8e-4 ft and fails.
- **L19c, `solveBC` objective (vacuum).** Export `evalDropCmAtRange` as `@internal`. Call it with bc 1e9 and rho 1 for 3000 fps, a 300 ft zero and a 3000 ft target. Its `dropCm` equals the vacuum parabola at the target, using the returned angle, within 1e-4 cm. The old scheme fails by about 0.24 cm.
- **L20, zero placement bound (no interpolation; Q6).** For every level L18 case, the reference path at **exactly** the zero range satisfies `|p_ref(zero)| ≤ |dp/ds(zero)|·vx(zero)·Δt + 1e-4` cm, i.e. at most one engine step's overshoot. Record the worst value in the PR. If Q6 adds interpolation, the bound becomes 1e-4 cm.

### 3.4 Golden re-baseline gate (`tests/fixtures/spa1-golden.json`)

**Two-stage verification (1.3.0).** Fixing the position update ends bit-identity with the pre-ELEV-1 engine. So ELEV-1 is verified in two stages, each against the state before it, and the branch keeps them as **two separate commits** so each can be reviewed and re-run:

**Stage 1: the frame change on the old integrator** (the existing checkpoint, e.g. 771de17/e790bd7). Already done and passed. Record the numbers in the PR.
- **GG1** For every level case: `rangeMeters`, `velocityMps`, `energyJoules`, `windDriftCm`, `timeOfFlightSec`, `spinDriftCm`, `coriolisDeflectionCm`, `coriolisVerticalCm` are identical, key for key (5904 comparisons, 0 differences).
- **GG2** Same cases, every point: `|new.dropCm − (old.dropCm + rangeMeters·100·tan θz − sightCm)| ≤ 0.1 + 5·|tan θz|` (worst 0.1022 against a 0.1059 bound).
- Stage 1 proves that, for level fire, the frame change touched nothing but elevation, and touched elevation exactly as specified.

**Stage 2: the position update (§2.2a) on top of stage 1.** One-time gates, run with a throwaway script and not committed, comparing the stage-2 output with the stage-1 output:
- **GG1′ structure (narrowed in 1.3.1, R13).** For every golden case, call a point **in range** if `rangeMeters ≤ maxRangeMeters + 0.5`, and **trailing** otherwise.
  - In-range points: the same count in both stages; matched by index, each `rangeMeters` within 0.5 m of stage 1.
  - Trailing points: at most one per stage, and its `rangeMeters` is within 0.5 m of `maxRangeMeters + stepMeters`. It need not appear in both stages (sampling phase, §3.5). It has no stage-1 partner, so the explained-change check skips it. GG-R still covers it.
  - Every point (in range and trailing): the same key set; the same `dragModel` per case.
  - Any other count difference, or a second trailing row, means stop and report.
  - **What this still catches:** a lost or duplicated sample row anywhere in `[0, maxRange]`; an early stop (`MIN_VEL_FPS`) that removes in-range rows; range drift over 0.5 m; key or drag-model changes. A trailing row that isn't at `maxRange + step` is caught too. **What it gives up:** only the presence of the single trailing row, which depends on step phase in both stages (a ≈ 9 mm window), so it was never evidence of correctness. Measured at 6bfab30: all 30 in-range counts match; largest `rangeMeters` shift 0.40 m.
- **GG-R agreement.** Every point of **every** golden case (level and inclined) meets the L18 tolerances against the full-RK4 reference (§3.3a). This replaces the old GG4.
- **GG1′ explained change.** For every level case and every point, for each of `velocityMps`, `timeOfFlightSec`, `windDriftCm` and `dropCm`: `|stage2 − ref| ≤ |stage1 − ref| + ε`, with ε = 0.1 cm, 0.1 m/s, 0.0001 s and 0.1 cm. In words: the new values are never meaningfully further from the reference than the old ones. Every change is the removal of the first-order error, which is about `(Δt/2)·Δv`: positions lagged a quarter-millisecond equivalent, so the TOF shift at a given range is about `(Δt/2)·(v₀/v − 1)`. Put a table of the largest stage-1 → stage-2 change per field and case in the PR, next to that predicted size.
  - **Resolution of that table (1.3.1, R15).** The table is informational, not a gate; the inequality above and GG-R decide. Acceleration depends only on velocity (drag on |v|, constant ρ and g), so `v(t)` is the same in both stages, apart from a negligible zero-angle change. The only mechanism is therefore the position lag, which makes the prediction right in kind. Each point, though, is the first RK4 step at or past the sample range, and its TOF is a multiple of Δt. A raw per-point TOF difference is therefore the prediction **± Δt (0.0005 s)** from sampling phase. If the difference is first corrected for the `rangeMeters` shift, the resolution is **± 0.1 m / v** instead (two values rounded to 0.1 m). A per-case maximum also picks up the positive tail of that jitter, so it sits above the prediction. Examples at 6bfab30 are all inside: `condD` .308/6.5 CM 0.00091 vs 0.00056 predicted (+0.00035), level .223 0.0009 vs 0.00074 (+0.00016). Add a "resolution" column, and state whether each row is raw or range-corrected. **Stop and report** only if a row lies outside prediction ± resolution + 0.0001 s, or if the inequality above or GG-R fails.
- **GG3** Every case: `points[0].dropCm === Math.round(−sightCm*10)/10 + 0`; no `dropCm` or `maxOrdinateCm` is `−0`.
- **E-EXT** and the §6.4 bands (N1–N4) are re-run on stage 2 with unchanged bands. The §3.3 table (≤ 600 m) is re-run too.
- Keep `name`, `bullet` and `params` byte-identical. Append to `amendments`: `"ELEV-1: dropCm is the path relative to the line of sight; maxOrdinate is LOS-relative and tracked per step; inclined cases zero on level ground and integrate in the line-of-sight frame (rangeMeters = slant range); position is integrated by full classic RK4 (was first order), so every field changes slightly"`. Update `generatedFrom`.

**Spot values.** The 1.1.0 values (checkpoint 771de17: `308-win-168gr condA G1` 0 → −3.8, 300.1 → −48.8, 600.1 → −323.8, 1000.1 → −1359.2; `223-rem-55gr condA G1` 300.1 → −38.5, 1000 → −1893.6) are stage-1 values. They are **superseded** by stage 2. The builder reports the stage-2 values in the PR, and the next contract revision records them. They are informational, never a gate. (Why 1.0.0's −1894.0 ± 0.3 was wrong: it came from rounded fixture data; see the 1.1.0 R3 note.)

### 3.5 Not verified

- 1.0.0 was written without running the engine. In 1.1.0 the builder's run confirmed L1–L3, L5–L14, E-EXT, GG1–GG3, and §3.3 at 300 and 600 m.
- The Federal comparison checks level fire only, at one bullet, sea level, 15 °C. No published inclined-fire table was checked. Inclined fire is checked against an independent integration (§3.3a), which tests the frame, not the drag model.
- Known limitation, **unless Q6 adds it**: `evalHeightAtZero` takes the first RK4 step past the zero range without interpolating, so the zero is placed up to one step (≈ 0.4 m) beyond the requested range. That is an angle error of at most a few thousandths of a mrad. It makes the LOS path a slightly stepped function of BC/MV (estimated, not measured: ≈ 0.08 cm jumps at 500 m), and it forces the L18 reference to share the engine's zero angle. L20 bounds it. Since 1.3.0 already re-baselines everything, adding it now costs no extra re-baseline; that is why Q6 asks.
- **Known limitation (1.3.1, predates ELEV-1, not fixed here): phase-dependent trailing row.** `integrateTrajectoryFps` sometimes emits one row at `maxRange + step`. It appears only when an RK4 step lands within 0.01 yd of the loop's exit, and `simulate` does not trim it. So whether a result has N or N + 1 rows depends on sub-centimetre step phase. Any change to inputs or the integrator can add or remove it, and it reaches the table, chart and exports. The ENH-2 pressure/humidity tests hit it. GG1′ tolerates it (§3.4); fixing it is Q7.
- **Resolved in 1.3.0 (was a known limitation in 1.2.0): first-order position update.** Measured before the fix against full RK4: 1.640 cm at 1000 m (.223 condD G1, 0.0164 mrad), 1.891 cm at 1500 m (.308 condD G1), and 6.50 cm at 2000 m (.223 condD G1, 0.0325 mrad ≈ 0.11 MOA, the only L18 failures under the 1.2.0 bound). §2.2a fixes it inside ELEV-1 (user decision). The "engine accuracy" follow-up shrinks to the Coriolis fix (Q1, still separate) and, if Q6 says no, the zero interpolation.
- **No longer verifiable after 1.3.0:**
  - There is no bitwise proof that the whole of ELEV-1 changed nothing but elevation. Stage 1 proves it for the frame change; stage 2 is shown to be explained by the integrator fix (GG1′), not proved bit-identical.
  - The pre-ELEV-1 golden values stop being regression truth for non-elevation fields; they contained the first-order error.
  - GG2's exact old-vs-new elevation identity can't be re-run after stage 2 (the old zero angle no longer exists in the code). It stands as a stage-1 result.
  - Legacy files keep the old integrator's error. §6 correction removes the frame error only (§6.3).
  - The independent reference is written by the same builder, so common-mode misunderstanding is possible. E-EXT is the only external anchor, and it covers level fire only.
- The "2–4 MOA" user impact is computed for the .223 and .308 catalog rounds; slow, low-BC rounds will be worse.
- The legacy-file conversion bound (§6.3) is an analytic estimate, not measured on real user files.

---

## 4. Consumer trace

"After ELEV-1" is the effect of the engine change alone. "ELEV-2" is the UI work in §7–§9.

| # | Consumer | Where | Today | After ELEV-1 | ELEV-2 |
|---|---|---|---|---|---|
| 1 | DOPE card MOA↑ / MRAD↑ / Elev Clicks | `tools.js` `_buildDopeTable` → `interpolateAt('dropCm')` → `computeAdjustments` | 2–4 MOA too high | Correct | Withhold for unverified imports (§6.6) |
| 2 | DOPE wind, hold, wind clicks | same | Correct since #247 | Unchanged | `±` for unverified-wind imports |
| 3 | DOPE Coriolis / Eötvös columns | same | Magnitude issue (Q1) | Unchanged | — |
| 4 | Data table Drop / MOA / MRAD | `table.js` | Wrong | Correct; muzzle row −3.8 | Muzzle `–` angles; withholding |
| 5 | Drop chart, sweep drop chart | `charts.js` `dropChart`, `sweep.js` | Bore curve | LOS curve, crosses 0 at the zero | Omit unverified datasets |
| 6 | MOA/MRAD chart | `charts.js` `_buildAdjustmentDatasets` | Wrong | Correct | `y: null` at range 0; omit unverified |
| 7 | Crosshair readout | `charts.js` (~line 331) | Wrong | Correct | Withholding |
| 8 | Max ordinate stat card and MAX ORD / PEAK annotation | `charts.js` lines 591, 897 | Height above muzzle level | LOS peak | First trusted result; `–` when unverified |
| 9 | MPBR | `tools.js` `calcMpbr` | Wrong (max rise is the muzzle 0) | Correct as designed | `–` when unverified |
| 10 | MV truing | `tools.js` `initMvTruing` | MV overstated | Correct | Range must exceed zero |
| 11 | BC truing | `tools.js` `solveBC` | BC overstated | Correct | Range must exceed zero |
| 12 | BC back-calculator | `engine.ts` `solveBC`, `#bcCalcCard` | Bore line, undocumented zero | LOS, `rangeM > 100` | Label and note (§7.3) |
| 13 | Effective range | `tools.js`, `effective-range.js` | Energy only | Unchanged (φ ≠ 0: slightly) | — |
| 14 | Range card (PR #249, unmerged) | `range-card.js` | Would print wrong elevation | Correct | `s25-12` 1.1.0 |
| 15 | Hit probability (FRHP) | `frhp.js`, `tools.js` | No drop use | Unchanged | — (zero-row precedence: note §10) |
| 16 | Share URL, profiles, prefs | `url-state.js`, `profiles.js` | Inputs only | Unchanged; the angle now means LOS angle with a level zero | Tooltip (§7.3) |
| 17 | CSV exports | `io.js` `exportTrajectoryCSV`, `exportCSV` | Bore drop | LOS | Muzzle angles empty; withholding |
| 18 | Markdown export | `io.js` `exportMarkdown` | Bore drop | LOS | Footer; withholding |
| 19 | JSON export | `io.js` `exportJSON` | Unversioned | LOS, still unversioned | `exportVersion: 2` |
| 20 | JSON import | `io.js` | Raw | Raw (legacy files shown wrong) | Classify and correct (§6) |
| 21 | Engine result cache | `engine-async.ts` | In memory only | No stale entries survive the reload an update needs | — |
| 22 | Worker / packed points | `engine.worker.ts`, `packed-points.ts` | — | Layout unchanged | — |
| 23 | Golden fixture | `tests/fixtures/spa1-golden.json` | — | Re-baselined (§3.4) | — |
| 24 | Unit tests with engine numbers | `tests/physics-engine.test.js`, `tests/physics/*.test.ts`, real-`simulate` blocks in `tests/ballistics.test.js`, `tests/custom-bullets.test.js` | — | Re-pin; keep relational assertions | — |
| 25 | E2E | `tests/e2e/app.e2e.test.js` S25-1-1/2/3, S24-3d | — | Re-run. Expected to pass (S25-1-1 band 150–450 cm holds: −198.7 cm at 500 m). Re-pin inside physical ranges only if needed | X1–X3 |
| 26 | Trued custom bullets in localStorage | `ballistics.js` notice | Consistent with old DOPE at the truing range only | Too flat | One-time notice (§7.1) |

---

## 5. Not in scope

- Separate zero conditions (zero atmosphere, zero angle). The zero uses the run's atmosphere, as today.
- Re-simulating imported files with the current engine.
- Letting the user enter a zero and sight height to correct a legacy file that lacks them (possible later; §6.6 withholds instead).
- Coriolis/Eötvös magnitude (Q1). S26-9's BC back-calculator sign unification (only the label changes here).

---

## 6. Result files: format v2 and import migration (ELEV-2)

### 6.1 Export (`exportJSON`)

Every result object in the array gets `exportVersion: 2` as its **first** key: `{ exportVersion: 2, ...result, points: withMach }`. Imported results also keep their `provenance` (§6.2) and, as today, the top-level `maxRangeMeters` and `temperatureC` (1.3.3). Computed results have a `request` and no `provenance`.

**Top-level `temperatureC` (1.3.3, IO-IMPORT-TEMP).** On import, `io.js` reads `request.temperatureC` (an exported computation) or the top-level `temperatureC` (a re-exported import). It keeps the value at the top level only when it is a finite number from −50 to 60 °C inclusive; otherwise it is dropped and no partial `request` is created. `app/mach.js` `resultSpeedOfSound(result)` reads `request.temperatureC ?? temperatureC` and falls back to 15 °C when neither is finite, so Mach columns, stat cards, exports and the Mach 1.2 line use the result's own temperature. The value is written again on re-export.

```jsonc
[{
  "exportVersion": 2,                  // integer; this contract
  "bullet": { ... },
  "request": { ... },                  // computed results only
  "points": [{ "rangeMeters": 0, "dropCm": -3.8, ..., "mach": 2.37 }],
  "maxOrdinateCm": 0.8, "maxOrdinateRangeMeters": 77.1, "supersonicLimitMeters": 982.4,
  "densityAltitudeMeters": 0, "dragModel": "G1",
  "maxRangeMeters": 1000,              // re-exported imports only
  "temperatureC": 15,                  // re-exported imports only; −50 to 60 °C (1.3.3)
  "provenance": { "elevation": "corrected", "wind": "verified" }   // imported results only
}]
```

v2 meaning: `dropCm` and `maxOrdinateCm` are LOS-relative (§2.3); `windDriftCm` positive = right.

### 6.2 Import classification

Run per result, after the existing sanitisation (size, count, finiteness). `provenance = { elevation, wind }`, each `'verified' | 'corrected' | 'unverified'`, frozen, attached to every imported result.

```
v = item.exportVersion
if v === undefined            → legacy (§6.3, §6.4)
else if v === 2               → provenance from item.provenance (below); values used as stored
else if Number.isInteger(v) && v > 2
                              → whole import fails: IMPORT_NEWER_MSG
else                          → whole import fails: IMPORT_BAD_VERSION_MSG
```

**v2 `provenance`.** Absent → `{ verified, verified }`. Present but not a plain object (`typeof !== 'object'`, `null`, or an array) → `{ unverified, unverified }`. Otherwise read only the own properties `elevation` and `wind` with `Object.hasOwn`; a value outside the enum, or missing, → `'unverified'` for that axis. Other keys are ignored. A v2 file is never corrected again.

**Legacy** files (no `exportVersion`) were all bore-relative: every engine since `engine-parity.md` §7 used the bore line. Their wind sign depends on whether they predate PR #247.

Reading `item.request` for classification: only these fields, each accepted only if `typeof === 'number' && Number.isFinite`: `zeroRangeMeters`, `sightHeightMm`, `shootingAngleDegrees`, `windSpeedKph`, `windDirectionDeg`. `request` itself is never copied, spread, or kept (unchanged rule).

### 6.3 Legacy elevation: correction rule

Correct only when **all** hold; otherwise `elevation: 'unverified'` and leave the values untouched:

| # | Condition |
|---|---|
| E1 | `item.request` is a plain object and `zeroRangeMeters` is finite, `> 0`, `≤ 3000` |
| E2 | `sightHeightMm` is absent or `null` (the engine used 38.1), or finite with `0 < s ≤ 150` |
| E3 | `shootingAngleDegrees` is absent, `null`, or exactly `0` |
| E4 | Bore-line fingerprint: the first point has `rangeMeters === 0` and `dropCm === 0`, and **every** `dropCm ≤ 0` |
| E5 | At least 3 points; some point has `|rangeMeters − zero| ≤ 1.0`; and **each of the two neighbouring points chosen below lies within 101 m of the middle point** (1.3.0). 1.1.0's "span at most 200 m" was wrong: with a 100 m step the samples are 0, 100.2 and 200.2, a 200.2 m span, so the UI's own largest step was rejected. The new rule admits every UI step (≤ 100 m, plus up to 0.45 m of sampling overshoot) and still hides files with larger, URL-crafted steps (up to 500 m), where the bound below no longer holds. Hiding is preferred to guessing. |

Correction:
```
i  = index of the point nearest the zero (ties → lower index)
j  = clamp(i, 1, n − 2); use points j−1, j, j+1 (x₀,y₀), (x₁,y₁), (x₂,y₂)
D0 = Lagrange quadratic through the three points at x = zero (unrounded)
s  = sightCm = (sightHeightMm ?? 38.1) / 10
k  = (s − D0) / zero                                   cm per m
for each point: dropCm ← Math.round((dropCm + k·rangeMeters − s) * 10) / 10 + 0
maxOrdinateCm, maxOrdinateRangeMeters ← max corrected dropCm and its rangeMeters (first wins on ties)
elevation ← 'corrected'
```

**Accuracy.** The engine samples within 0.45 m past each step, so E5 holds whenever the zero is a multiple of the step (every UI default). With a node within 1 m and the other two at most about 100 m away (the UI's largest step), the quadratic's interpolation error is below 0.01 cm (third-derivative bound, checked for 800 m/s and 300 m/s bullets); the 0.05 cm rounding of the stored drops dominates. The resulting angle error is at most `0.05 cm / zero`: 0.005 mrad for a 100 m zero, 0.02 mrad (0.07 MOA) for a 25 m zero. That is under the 0.1 MOA display resolution.

**Old integrator (1.3.0).** Every legacy file was computed by the pre-1.3.0 integrator (first-order position, §2.2a). The correction removes the **frame** error only, which is exact up to the bound above. The old integrator's own error stays in the file, because nothing in it can be corrected without re-simulating, and the import never re-simulates. Measured against full RK4 for inclined cases: 1.640 cm at 1000 m and 6.50 cm at 2000 m (.223 condD G1, ≤ 0.0325 mrad ≈ 0.11 MOA). The stage-2 PR table (§3.4 GG1′) gives the level-fire sizes. So a corrected legacy value differs from a fresh run of the same inputs by at most the conversion bound **plus** the old integrator's error at that range. At typical ranges (≤ 600 m) that is under 0.1 MOA. The import notice wording ("converted to your line of sight") stays accurate, because the notice doesn't claim the values equal a fresh run.

**Why E3.** A legacy inclined file has horizontal ranges, a zero moved to `zero·cos φ` and a cosine-scaled drop. Converting it to the D2 model would need the level trajectory, which the file does not hold.

**Why E4.** It stops double correction. An LOS file without a version (for example one exported between ELEV-1 and ELEV-2 if Q4 splits the release) starts at `−h`, fails E4, and is withheld rather than corrected twice.

**Vector I5** (`223-rem-55gr condA G1` as a legacy export; zero 100, sight 38.1): nodes (75.2, −3.1), (100.3, −5.6), (125.3, −9.0) give D0 = −5.564714, k = 0.09374714 cm/m.

| rangeMeters | 0 | 25.2 | 50.4 | 75.2 | 100.3 | 125.3 | 200.2 | 300.1 | 400.1 | 500.1 | 600.1 | 1000 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| legacy `dropCm` | 0 | −0.3 | −1.4 | −3.1 | −5.6 | −9.0 | −24.9 | −62.9 | −127.1 | −229 | −385.3 | −1983.9 |
| corrected | −3.8 | −1.7 | −0.5 | 0.1 | 0 | −1.1 | −9.9 | −38.6 | −93.4 | −185.9 | −332.9 | −1894 |

Using only these 12 points, `maxOrdinateCm` = 0.1 at 75.2 m. 100.3 m gives `0`, not `-0`.

Cross-check (1.1.0, stage-1 engine on the old integrator): the engine gave −38.5 at 300.1 m and −1893.6 at 1000 m. The corrected legacy values differed by 0.1 and 0.4 cm, inside the conversion bound (0.05 cm / 100 m × range = 0.15 and 0.5 cm). **From 1.3.0** a fresh run also differs by the old integrator's error at that range (the paragraph above). The cross-check becomes `|I5 corrected − stage-2 engine| ≤ conversion bound + |stage-1 − stage-2|` at that point, with the latter taken from the GG1′ table; the builder records it in the PR. I5 tests the algorithm on the old fixture's rounded data, so its expected values stay exactly as listed. That is still the right input, because real legacy files were produced by the old integrator.

### 6.4 Legacy wind: classification rule

Only `windDriftCm` changed sign in PR #247. Wind drift is a lag-time product, so its sign is the crosswind's sign at every range. Let `nz` = the non-zero `windDriftCm` values over all points. Rows are checked in order; the first match wins.

| Case | Result |
|---|---|
| `nz` is empty | `'verified'` (nothing to doubt) |
| No `request`, or `windSpeedKph` not finite or `< 0` | `'unverified'` |
| `windSpeedKph === 0`, `nz` non-empty | `'unverified'` |
| `dir = windDirectionDeg ?? 90`, not finite or outside [0, 360] | `'unverified'` |
| `|sin(dir·π/180)| < 1e-9` (0°, 180°, 360°), `nz` non-empty | `'unverified'` |
| Expected sign `e = −sign(sin(dir·π/180))`: every value in `nz` has sign `e` | `'verified'`, unchanged (made after #247) |
| Every value in `nz` has sign `−e` | `'corrected'`: `windDriftCm ← −windDriftCm + 0` on every point (made before #247) |
| Mixed signs | `'unverified'` |

Vectors:
- **I8** golden `223-rem-55gr condA G1` (90°, drift −3.5 at 100.3 m) → `verified`, unchanged.
- **I9** the same with every `windDriftCm` negated → `corrected`, 100.3 m back to −3.5. `spinDriftCm` and `coriolis*` are untouched.
- **I10** golden `condB` (270°, +3.7 at 100.1 m) → `verified`. Negated → `corrected`.
- **I15** golden `condD` (−30°, 0 kph): elevation `unverified` (E3), wind `verified` (`nz` empty). The two axes are independent.

### 6.5 Never auto-correct

1. Any `exportVersion: 2` result (idempotent re-import).
2. Elevation of legacy inclined shots (E3), of files without a usable zero or sight height (E1, E2), of non-bore-shaped data (E4) and of coarse samples (E5).
3. Wind when the request or speed is missing, the direction is head/tail, or the signs are mixed.
4. `velocityMps`, `energyJoules`, `timeOfFlightSec`, `spinDriftCm`, `coriolisDeflectionCm`, `coriolisVerticalCm`, `supersonicLimitMeters`, `densityAltitudeMeters`: never touched.
5. No re-simulation, ever, and no inference of a zero from the data.
5a. The old integrator's error in legacy files (1.3.0, §6.3): it cannot be corrected without re-simulating, so it is left as recorded.
6. Values from the pre-ADR 011 drag model cannot be detected; they are shown as recorded (after any elevation or wind correction).

### 6.6 Withholding (display rules for `provenance`)

**Trust rule (fail-closed; made exact in 1.3.0).** An axis (`elevation` or `wind`) of a result is **trusted** only if either:
- `result.provenance === undefined` (computed in this session), or
- `result.provenance` is a non-null, non-array object, `Object.hasOwn` of the axis is true, and its value is exactly `'verified'` or `'corrected'`.

Everything else is **withheld**: `'unverified'`, an unknown string, a missing axis, `null`, or a non-object provenance. `provenance.js` (`isElevationTrusted(r)`, `isWindTrusted(r)`) is the only implementation. Every surface, including the range card, calls it (`s25-12-range-card.md` 1.3.0). **ELEV-2 builder:** if PR #252 treats a missing axis inside an object, or `null`, as trusted, change it to this rule and add the D7 cases below.

Use `–` (U+2013) and `±` (U+00B1). A value that rounds to zero is shown unsigned, as today.

| Surface | `elevation: 'unverified'` | `wind: 'unverified'` |
|---|---|---|
| Data table | Drop, MOA, MRAD cells `–`; sort value `NaN` (sorts last) | Wind cell `±{|v|} {unit}`; sort by `|windDriftCm|` |
| DOPE card | MOA↑, MRAD↑, Elev Clicks `–` | Drift MOA/MRAD `±{|v|}`; Hold (when shown) and Wind Clicks `{|v|} L/R?` |
| Drop chart, MOA/MRAD chart | Dataset omitted | — |
| Wind chart | — | Wind dataset omitted (spin and Coriolis stay) |
| Readout | Drop and elevation `–` | Wind `±` |
| Stat card max ordinate; MAX ORD/PEAK annotation | `–`; annotation from the first trusted result, none if none | — |
| MPBR | `MPBR: – · elevation unverified` | — |
| Range card | `s25-12` 1.1.0 §3.2 | same |
| CSV (both) | Drop, MOA, MRAD cells empty | `Wind Drift ({unit}) [+ = right]` cell empty |
| Markdown | `–` | `±{|v|}` |
| JSON re-export | Values as stored, `provenance` kept | same |

`charts.js` `_detectUpdateMode` returns `'full'` when any result's `provenance` differs from the previous render (dataset counts change).

### 6.7 Exact strings

| Constant / element | Text |
|---|---|
| `IMPORT_NEWER_MSG` | `Import failed: this file was made by a newer version of the app. Reload the page to update, then try again.` |
| `IMPORT_BAD_VERSION_MSG` | `Import failed: unrecognised exportVersion.` |
| `#importNotice` first line | `Imported file from an older version of this app.` (only when a line below applies) |
| Elevation corrected (this import) | `Elevation converted to your line of sight for: {names}.` |
| Wind corrected (this import) | `Wind direction corrected (the file predates the wind fix) for: {names}.` |
| Elevation unverified (any version) | `Elevation hidden for: {names}. The file does not record enough to convert it safely. Re-run the simulation to see drop and come-ups.` |
| Wind unverified (any version) | `Wind direction unknown for: {names}. Wind is shown as ± size only. Re-run the simulation to see the direction.` |
| Dismiss button `#importNoticeDismiss` | `Got it` |
| `{names}` | Up to 3 bullet names joined with `, `, then ` and {k} more` |
| Markdown footer (every export) | `_Drop is measured from the line of sight (negative = below). Wind drift: positive = right. Format version 2._` |

If an unverified result is also a v2 file, the first line is omitted and the unverified line still shows.

---

## 7. Other UI changes (ELEV-2)

### 7.1 One-time physics notice (`#physicsNotice`, replaces the F5 ADR 011 notice)

- Key `bv_physicsNotice`, new value `'los1'`. Show when the stored value `!== 'los1'` **and** (the user is returning **or** trued records exist).
- **"Returning" (widened in 1.3.0, user decision).** Any `localStorage` key whose name starts with `bv_` or `ballistics` existed **before this page load wrote anything**. That covers all parameter prefs (`bv_zero`, `bv_maxRange`, `bv_wind`, `bv_windDir`, `bv_altitude`, `bv_temp`, `bv_step`, `bv_sightHeight`, `bv_angle`, `bv_dragModel`, `bv_clickValue`, `bv_clickValueCustom`, `bv_mvSens`), `bv_selectedIds`, `bv_recentCombos`, `bv_theme`, `bv_physicsNotice`, `bv_customRounds`, `ballistics:custom-bullets:v1`, `ballistics.customDragTable`, `ballistics_profiles`, `ballistics_units` and `ballistics_auto_compute`, plus any future key with those prefixes.
  - A user who only ever changed the zero has printed DOPE cards from the old engine just as much as one with custom bullets.
  - **Snapshot rule:** read the key list once, as the **first statement of app initialisation**, before any code path that can call `savePrefs`, `saveUnitSystem`, the theme setter or a migration. Store a boolean `_hadStoredStateAtLoad`, and use only that boolean for the decision. Without the snapshot, a first-visit `savePrefs` would make every new visitor look returning. The 1.0.0 per-key "confirm not written on first visit" rule is replaced by this.
  - If enumerating `localStorage` throws: no notice, no throw (as before).
- New users: no notice; set `'los1'`.
- Message: `Important: elevation was wrong in earlier versions of this app. Drop and come-ups were measured from the bore instead of your line of sight, so the DOPE card told you to dial about 2 to 4 MOA too much elevation. This version fixes that. Throw away DOPE cards and exported tables made before this update.`
- If trued records (`/\(trued(?:-BC)?\)/i`) exist, add: `These trued bullets were calculated from the wrong values. Re-run MV or BC truing with your own observed drops before you use them:` and the existing list (10 + `…and {n} more`), all `textContent`.
- `Got it` sets `'los1'` and hides; focus as today. `localStorage` errors: no notice, no throw.

### 7.2 Truing range guard

In both click handlers, after the context is read: if `parsed.rangeM <= ctx.req.zeroRangeMeters`, show `Observed range must be beyond your zero range ({zero} {unit}).` with `{zero} = Math.round(toDisplay('range', ctx.req.zeroRangeMeters, sys))`, and don't simulate.

### 7.3 Labels and the muzzle row

| Where | Change |
|---|---|
| `#shootingAngle` tooltip | `Line-of-sight angle to the target. Positive = uphill, negative = downhill. Ranges are measured along the line of sight; the rifle is assumed zeroed on level ground.` |
| `#bcCalcDropCm` label | `Drop vs line of sight (<span data-unit-kind="drop">cm</span>)` |
| New `<p class="tool-note" id="bcCalcNote">` before `#bcCalcBtn` | `Assumes a 100 m zero and 38.1 mm sight height. Enter drop below the line of sight as a negative number. Range must be beyond 100 m.` |
| `#bcCalcBtn` with `rangeM ≤ 100` | Result text `Range must be beyond the 100 m zero.`; no worker call |
| Data table and Markdown, `rangeMeters === 0` | MOA and MRAD `–` |
| CSV, `rangeMeters === 0` | MOA and MRAD cells empty |
| MOA/MRAD chart | `y: null` at range 0 |

`computeAdjustments` itself is unchanged.

---

## 8. Threat model (STRIDE-lite)

**Assets:** correctness of the elevation and windage a shooter dials (safety), DOM integrity, stored custom bullets. **Trust boundaries:** imported JSON files (untrusted, any origin); `localStorage` records (tamperable by same-origin script); engine inputs from the UI and share URLs (already validated).

| Threat | Risk | Required mitigation | Test |
|---|---|---|---|
| Misleading output from a legacy file (wrong frame or wind sign) | High (safety) | §6.3–§6.6: correct only under exact rules; withhold everything else; never guess | I5–I15, D1–D4 |
| Double correction of an already-LOS file | High (safety) | `exportVersion: 2` skips migration; E4 fingerprint rejects unversioned LOS data | I1, I16, I6(d) |
| Forged v2 file claiming `verified` | Medium | Residual, documented: the app cannot authenticate file contents; any value in any file can be hand-edited. The classifier protects against honest version mix-ups, not forgery. | — |
| Unknown future format misread as current | Medium | `exportVersion > 2` fails with `IMPORT_NEWER_MSG`; malformed values fail | I3, I4 |
| Prototype pollution / mass assignment via `provenance` or `request` | Medium | `Object.hasOwn` reads of two keys; enum check; fresh frozen object; `request` fields read by name with number checks and never retained | I2, I17 |
| XSS through bullet names in `#importNotice` or `#physicsNotice` | Medium | `createElement` + `textContent` only; no `innerHTML` in new code; names already ≤ 200 chars on import | D5, N2 |
| DoS through large imports | Low | Existing 5 MB / 10 results / 2000 points caps; classification and correction are O(points) | I5 (10 × 2000 points < 500 ms) |
| Stale printed DOPE cards and trued bullets | High (safety) | One-time notice to returning users (§7.1) | N1–N4 |
| Engine non-termination on steep downhill | Low | Unchanged guards (`vx` floor, range bound); downhill only speeds the run | L14 |
| Truing solving inside the zero (wrong root) | Medium | §7.2 range guard; `solveBC` `rangeM > 100` | T1–T3, L11 |

---

## 9. Tests

Coverage stays **100/100/100/100**; `npm test` (with `tsc --noEmit`) and the E2E suite against `dist/` pass.

### 9.1 Engine (ELEV-1): `tests/physics-engine.test.js`, `describe('ELEV-1 line of sight')`

| Name | Assertion |
|---|---|
| L1 muzzle | `points[0].dropCm` is −3.8 (38.1 mm), −5 (50 mm), 0 (0 mm) |
| L2 zero crossing | §6.1 bullet, φ = 0, zero ∈ {50, 100, 300} m with step = zero/2 and max = 2 × zero: the point nearest the zero has `|dropCm| ≤ 0.15` |
| L3 worked example | §3.1 column within the §6.4 bands |
| L4 bit-identity | No separate test: GG1 keeps every non-elevation field of the level cases byte-identical in the fixture, and the existing exact golden loop then locks it |
| L5 max ordinate | §6.1, zero 300 m, step 25 m: `maxOrdinateCm > 0`, `maxOrdinateRangeMeters` in (100, 250), `maxOrdinateCm ≥` every sampled `dropCm` within max range and `≤ max sampled + 0.5`. Zero 300 m, max 100 m: `maxOrdinateRangeMeters ≤ 100` |
| L6 incline shoots high | §3.3 first row, both signs |
| L7 incline band | §3.3 rows 2–3 for φ ∈ {+30, −30, +15} |
| L8 asymmetry | §3.3 row 4 |
| L9 level zero | §6.1 bullet, zero 100 m, step 100 m, φ = +20°: at the 100 m point, `path(φ) − path(0)` equals `(cos φ − 1)·D₀(100)` within ±0.2 cm (≈ +0.48 cm), with `D₀` from the φ = 0 run as in §3.3. This fails if the zero is moved to `zero·cos φ` |
| L10 −0 | No `dropCm` or `maxOrdinateCm` is `-0` over all golden cases (`Object.is`) |
| L11 solveBC | N9 still passes unchanged. `rangeM` 50 and 100 → `null`; 150 → finite. Round trip at 300 m: `solveBC(path at 300 m)` within ±0.003 of 0.475 |
| L12 solveBC frame | For the §6.1 bullet, `solveBC({ weightG: 10.89, mvMps: 807, measuredDropCm: −198.7, rangeM: 500, altM: 0, tempC: 15 })` is within ±0.02 of 0.475 (the §3.1 hand value). Under the old bore-line rule the same input gave a far higher BC |
| L13 `integrateTrajectoryFps` direct | Default call (`losAngleRad 0`, `sightHtFt 0`): `dropCm` at range 0 is 0 and the path equals height above the muzzle |
| L14 termination | φ = −45° and +45°, BC 0.05, MV 900 m/s, max 5000 m: returns within the Jest timeout (5,000 ms), all fields finite |
| L18 independent full-RK4 agreement (rewritten in 1.3.0) | §3.3a tolerances for `dropCm`, `velocityMps`, `timeOfFlightSec` and `windDriftCm` at every point of the §3.3a cases. Committed (Jest timeout 20,000 ms). Supersedes the 1.2.0 0.1 MOA bound |
| L15 discrimination (rewritten in 1.3.0) | §3.3a "Discrimination": the three wrong reference variants each fail where specified. Committed |
| L19a/b/c position scheme per site (1.3.0) | §3.3b vacuum tests for the trajectory loop, the zero finder and `evalDropCmAtRange` (the last newly exported `@internal`). Each fails under the old first-order scheme. Committed |
| L20 zero placement (1.3.0) | §3.3b. Committed; worst value in the PR |
| L16 `solveBC` frame check on every pin (1.1.0) | Every test that pins an **interior** `solveBC` result also checks the frame (clamp results such as `1.5` or the first feasible `lo` keep their clamp assertions, since by definition they don't reproduce the measurement). Simulate the same bullet, MV and atmosphere with a 100 m zero, 38.1 mm sight and G1, and interpolate the line-of-sight `dropCm` at `rangeM`.
  - **Bracket form (1.3.0, replaces the ±0.5 cm form):** with `p₋ = path(b − 0.0001)` and `p₊ = path(b + 0.0001)`, assert `min(p₋, p₊) − 0.1 ≤ measuredDropCm ≤ max(p₋, p₊) + 0.1` (cm).
  - Why: the result is rounded to 4 dp, so the true root lies within ±0.00005 of the pin, and the measurement must lie between the paths of the neighbouring 4-dp values. The 0.1 cm covers `dropCm` rounding and the zero-placement steps. The fixed ±0.5 cm could not hold where the path is very sensitive to BC: the PERF-30 −5000 cm case, where one 4-dp step is about 44 cm. And for normal sensitivities (≈ 1.4 cm per 0.01 BC) the bracket is about ±0.11 cm, so this is **tighter**, not looser.
  - **Re-evaluate every pin under §2.2a.** N16a, L17a/b, the PERF-30 interior roots and the PERF-30 −5000 cm @ 500 m case are re-pinned from the stage-2 engine. Assert each in the form it then has: interior → bracket form; clamp → the clamp value (`0.001·2ⁿ` or `1.5`) **and** that the clamp is genuine (`path(lo) ≥ measured`, or `path(1.5) ≤ measured`).
  - Don't switch PERF-30 to −10000 cm just to keep a clamp: L17a already covers the clamp branch.
  - For N16a: at stage 1 the builder reported 0.0655 (path −99.87 cm against −100); re-pin under stage 2. Keep its original assertions (result `null` or ≥ `bcStable`, no throw, finite). The 1.0.0 pin 0.0683 reproduced the measurement as **bore-line** drop (−100.24 cm) while its path is −82.90 cm, so it encoded the old rule. |
| L17 `solveBC` branch coverage (1.1.0) | (a) **Early return when `fLo >= 0`:** `solveBC({ weightG: 10.89, mvMps: 800, measuredDropCm: -1e6, rangeM: 500, altM: 0, tempC: 15 })` returns `0.001·2ⁿ` rounded to 4 dp, for some n ≥ 0, below 0.2 (the first feasible BC; 0.032 at stage 1; re-pin at stage 2). A finite path at 500 m is bounded by about 1.5e5 cm of fall (≥ 30 m/s horizontal speed over 500 m), so −1e6 cm is always below it. (b) **Tolerance break (input replaced in 1.2.0):** `solveBC({ weightG: 10.89, mvMps: 1300, measuredDropCm: -60, rangeM: 500, altM: 0, tempC: 15 })` returned **0.5522** at stage 1, and the coverage report showed the `|fMid| ≤ SOLVE_BC_PATH_TOL_CM` break taken (smallest `|fMid|` 5.18e-5 cm, never below 1e-7; path −60.03 cm). **Under stage 2 (1.3.0) the input is a candidate, not a fixed requirement.** Use it if it still reaches the break. Otherwise re-sweep and pick any input that (i) reaches `|fMid| ≤ 1e-4`, shown by coverage, (ii) never reaches 1e-7, and (iii) passes the L16 bracket. Pin the stage-2 result. 1.1.0 named the N9 round trips as the covering input. That was wrong: all three end on the `hi − lo > 1e-5` bracket stop first (smallest `|fMid|` 9.45e-4, 7.98e-4, 1.25e-4 cm), with results still within N9's ±0.002. The tolerance itself is confirmed: the break fired in 188 of 350 swept round trips, and the value 1e-7 would have fired in none. No tolerance change. Rename the old test `N19: solveBC bisection exact-convergence …` (its name collides with contract N19, the cache key) to L17b, and drop its 0.2011 pin. |
| E-EXT | §3.2 |
| GG1, GG2 (stage 1); GG1′, GG-R, GG3 (stage 2) | §3.4 (one-time gates, not committed as tests; L18 commits a representative subset of GG-R) |

### 9.2 Import and export (ELEV-2): new `tests/import-migrate.test.js` and `tests/io.test.js` additions

Fixture `tests/fixtures/legacy-export-v1.json`: the golden `223-rem-55gr condA G1` case as an old export (`bullet`, `request` = its `params`, `points`, summary fields, no `exportVersion`).

| Name | Assertion |
|---|---|
| I1 | v2 file imports unchanged; `provenance` `{verified, verified}` |
| I2 | v2 `provenance` `'bogus'`, `{ elevation: 'yes' }`, `[]`, `null` → the affected axes `unverified`; unknown keys ignored |
| I3 | `exportVersion: 3` → `IMPORT_NEWER_MSG`, nothing rendered |
| I4 | `"2"`, `1`, `2.5`, `null`, `-1` → `IMPORT_BAD_VERSION_MSG` |
| I5 | §6.3 vector exactly; `provenance.elevation === 'corrected'`; 10 results × 2000 points classify in < 500 ms |
| I6 | Each of: (a) no `request`; (b) angle −30; (c) one `dropCm > 0`; (d) muzzle `dropCm` −3.8; (e) step 30 m with zero 100; (f) 2 points; (g) `sightHeightMm` 0, −5, 200, `"38.1"`; (h) `zeroRangeMeters` missing, 0, `"NaN"`, `"100"`, 3001 → `elevation: 'unverified'`, `dropCm` untouched |
| I7 | `request` without `sightHeightMm` → same result as I5 |
| I8–I10, I15 | §6.4 vectors |
| I11 | Mixed signs → `unverified` |
| I12 | No `request`: non-zero drift → `unverified`; all zero → `verified` |
| I13 | Speed 0 with drift → `unverified`; direction 0, 180, 360 with drift → `unverified`, without drift → `verified` |
| I14 | `windDirectionDeg` absent → treated as 90 |
| I16 | Import legacy → export → import: identical values, `provenance` preserved, no second correction, no "corrected" notice lines the second time |
| I17 | Imported results have no `request`. `provenance` and `request` objects with `__proto__` / `constructor` keys do not change `Object.prototype` and are ignored |
| I18 | Export: every result's first key is `exportVersion` with value 2; computed results have no `provenance`; imported ones keep it |
| I19 | Markdown footer exact; muzzle row `–`; CSV empty cells for unverified axes and the muzzle angles |
| I20 | `request.windSpeedKph: "16"` → wind `unverified` |

### 9.3 Display, notices, truing (ELEV-2)

| Name | Assertion |
|---|---|
| D1 | Data table §6.6 cells and sorting |
| D2 | DOPE §6.6 cells, including `L/R?` |
| D3 | Charts: datasets omitted, annotation source, stat card `–`, `_detectUpdateMode` `'full'` on provenance change |
| D4 | MPBR text |
| D5 | `#importNotice` exact lines, names truncated to 3 + ` and {k} more`, dismiss, cleared at the start of the next `runSimulation` and the next import |
| D6 | Muzzle row: table/Markdown `–`, CSV empty, MOA/MRAD chart `null` at 0 |
| N1 | Returning user, no trued records: message without list; dismiss sets `'los1'` |
| N1a (1.3.0) | Only `bv_zero` stored (or only `bv_sightHeight`, or only `ballistics_units`): notice shown |
| N1b (1.3.0) | Snapshot rule: no keys at load, and init then writes `bv_selectedIds` and the parameter prefs (first-visit `savePrefs`) before the notice logic runs: **no** notice |
| N1c (1.3.0) | An unrelated key (`foo`, `bvx_zero`) only: no notice |
| N2 | Stored `'adr011'` plus trued records: message plus list |
| N3 | No keys: no notice; `'los1'` set |
| N4 | `localStorage` throws, on read or on key enumeration: no notice, no throw |
| D7 (1.3.0) | Trust rule (§6.6): `provenance` undefined → trusted. `{elevation:'verified'}` → elevation trusted, wind withheld (missing axis). `{elevation:'corrected', wind:'verified'}` → both trusted. `'bogus'` values, `null`, `'verified'` as a string provenance, and an array → withheld. Run it against `isElevationTrusted`/`isWindTrusted` and through one surface (Data table) |
| T1 / T2 | MV and BC truing at range ≤ zero: exact error text; `simulate` not called |
| T3 | BC back-calculator at 100 m: exact text; solver not called |

### 9.4 E2E (`tests/e2e/app.e2e.test.js`)

| Name | Assertion |
|---|---|
| X1 | Default bullet, Data tab: the range-0 row's drop cell is `-3.8 cm`; the row nearest 100 m has `|drop| ≤ 0.2` |
| X2 | Tools: the DOPE row for 100 m shows `MOA↑` between −0.1 and +0.1 |
| X3 | Import `tests/fixtures/legacy-export-v1.json`: `#importNotice` shows the elevation-converted line; the Data table's 300.1 m row shows `-38.6 cm` |

---

## 10. Task split

### 10.1 Backend tasks (ELEV-1, branch `claude/elev-1-los-engine`)

| # | Task | Acceptance |
|---|---|---|
| B1 | Level zero, LOS-frame integration (§2.1, §2.2) | L6–L9, L14 |
| B2 | LOS `dropCm` and per-step max ordinate (§2.2, §2.3) | L1–L5, L10, L13 |
| B3 | `evalDropCmAtRange`, `solveBC`, `SOLVE_BC_PATH_TOL_CM` (§2.2) | L11, L12, L16, L17. N9, N10 and N18 pass unchanged. Pinned `solveBC` values (N16a, PERF-30 interior roots and clamps) are re-pinned **only** together with L16 (1.1.0: 1.0.0 wrongly listed N16a as unchanged) |
| B4 | `types.ts` comments (§2.4) | `tsc --noEmit` clean |
| B5 | Re-pin engine-derived numbers in existing tests (§4 row 24); E-EXT | Relational assertions unchanged **except the two below**, which encoded the old physics (1.1.0). E-EXT numbers in the PR description |
| **B5a (1.3.0)** | **Commit stage 1 as it stands** (frame change, old integrator, GG1/GG2 results in the commit message) **before** starting B5b | Stage-1 commit exists on the branch |
| **B5b (1.3.0)** | Full-RK4 position update at all three sites (§2.2a); export `evalDropCmAtRange` as `@internal`; the independent reference helper; benchmark | L15, L18, L19a–c, L20 pass; benchmark within 5 %; then re-run L1–L14, L16, L17, E-EXT and the §6.4 bands, re-pinning only numbers, never relations |
| B6 | Golden re-baseline (§3.4), last, from the stage-2 engine | Stage-2 gates GG1′, GG-R and GG3 pass before replacement; golden loop exact; the GG1′ change table and the stage-2 spot values go in the PR |
| E2E (1.3.0) | Re-run the S25-1, S24-3d and X1–X3 tests on the integration branch | Expected unchanged: their bands are much wider than the integrator change (≤ 2 cm at 1000 m). X3 checks the legacy-import algorithm on old data and doesn't depend on the engine. If anything moves, report it before re-pinning |
| B7 | `README.md`: drop is the path from the line of sight; incline model; `BACKLOG.md` entry ELEV-1 | Same PR |

**B5 replacement assertions (1.1.0), `tests/ballistics.test.js`:**

| Test (line at 771de17) | Why the old assertion can't hold | Replacement |
|---|---|---|
| 1517 "higher sight height … max ordinate increases" (wants `high > low + 1`) | `maxOrdinateCm` used to be height above the muzzle, which rises with a steeper launch. Now it is measured from the line of sight, which also rises with the sight. For level fire, `path(x) = D(x) + x·(h − D(x₀))/x₀ − h`, so `∂path/∂h = x/x₀ − 1`: lower before the zero, higher beyond it. The engine is right; the test encoded the old definition. | Keep `baseReq` (zero 100, step 100, max 300), sight 10 mm vs 100 mm (Δh = 9 cm). Assert: (a) `points[0].dropCm` is −1 and −10. (b) For each later point, `(high − low)` is within ±0.3 cm of `(rangeMeters/100 − 1)·9`: ≈ +9.0 at 200 m and ≈ +18.0 at 300 m. (c) **(Corrected in 1.3.0.)** `low.maxOrdinateRangeMeters < 100 < high.maxOrdinateRangeMeters`: with a 10 mm sight the peak lies before the zero, and with 100 mm it lies **beyond** it (the builder measured 127.4 m). 1.1.0 asserted `high.maxOrdinateCm < low.maxOrdinateCm` and claimed the peak always lies before the zero. That claim was wrong. For a near-parabolic path the peak is at about `x₀/2 + h/(2c·x₀)`, and its height `(h − c·x₀²)²/(4c·x₀²)` is **not monotonic** in h. So the height comparison held only by coincidence and is dropped. Also assert that each `maxOrdinateCm ≥` every sampled `dropCm`. Rename it "higher sight height: path is lower before the zero, higher beyond it". |
| 1589 "uphill and downhill produce same drop magnitude (cos is symmetric)" | D2 integrates along-path gravity, so uphill flight is slower and drops more (L8). The 156.2 vs 154.2 cm difference is intended. | Same inputs (±30°, 500 m), plus a 0° run. With `i` the last index: `flat < up < down < 0`, where `up` is +30°. And `(down − up) ≤ 0.03·|flat|` (an asymmetry, but small). Rename it "uphill drops slightly more than downhill (along-path gravity)". |

**Approved stage-2 test edits (1.3.1, R14; builder commit 6bfab30).** Each one keeps its asserted relation. Only the sample point, the input or the mirror changes.

| Test | Edit | Ruling |
|---|---|---|
| ENH-2 "high humidity … higher retained velocity" | Compare `velocityMps` at the point with `Math.abs(rangeMeters − 2000) < 1`, not at the last point (one run gained a trailing 2100 m row, §3.5) | **Approved.** Comparing at equal range is what the test means. Apply the same lookup to the sibling pressure test in that `describe` (it still uses `points[length − 1]` on the same `LONG_COND`), because it is exposed to the same quirk |
| N16b (`findZeroAngleFps` NaN branch) | `zeroRangeMeters` 30.8 → 30.87, inside the measured stall window 30.815–30.915 m; assertions unchanged | **Approved.** The input exists only to reach a branch, and the 100 % coverage gate proves it still does. The window is 0.1 m wide, so expect to re-pin it at any future integrator change |
| PERF-16 bisection mirror | The mirror uses the §2.2a position update; tolerance stays 1e-9 | **Approved, required.** A mirror must follow the engine's scheme (§2.2a: all sites identical) |
| Direct `integrateTrajectoryFps` calls | Pass `losRad = 0` instead of `cosAngle = 1` | **Approved, required** by the §2.2 signature (`cosAngle` dropped). It means the same thing: level fire |

Files: `app/physics/engine.ts`, `app/physics/types.ts`, `tests/physics-engine.test.js`, `tests/physics/*.test.ts`, the real-`simulate` blocks of `tests/ballistics.test.js` and `tests/custom-bullets.test.js` (re-pin only), `tests/fixtures/spa1-golden.json`, `README.md`, `BACKLOG.md`. **No other `app/` file.**

### 10.2 Frontend tasks (ELEV-2, branch `claude/elev-2-files-ui`, built in parallel; must not assert engine-derived numbers)

| # | Task | Acceptance |
|---|---|---|
| F1 | `app/import-migrate.js` (new, imported only by `io.js`, so it stays in the lazy io chunk): `classifyImportedResult`, `correctLegacyElevation`, `classifyLegacyWind` (§6.2–§6.5) | I1–I17, I20 |
| F2 | `io.js`: v2 export (§6.1), import wiring and version errors, CSV/Markdown rules (§6.6, §7.3) | I18, I19 |
| F3 | `app/provenance.js` (new, tiny, main chunk): `isElevationTrusted(r)`, `isWindTrusted(r)`, `formatUnverified(v, decimals)` → `±…`, `formatUnverifiedClicks(v, decimals)` → `… L/R?`, `importNoticeLines(results, correctedThisImport)` | Unit tests for each |
| F4 | Withholding in `table.js`, `tools.js` (DOPE, MPBR), `charts.js` (§6.6) | D1–D4 |
| F5 | `#importNotice` markup after `#physicsNotice` (`<div class="notice" role="status" id="importNotice" hidden></div>`), rendering and lifecycle in `ballistics.js` | D5 |
| F6 | Physics notice (§7.1; the detection snapshot is widened in 1.3.0) | N1–N4, N1a–N1c |
| F3a (1.3.0) | `provenance.js` follows the fail-closed trust rule (§6.6) exactly | D7 |
| F7 | Truing guard, labels, muzzle row (§7.2, §7.3) | T1–T3, D6 |
| F8 | `package.json` coverage list: add `app/import-migrate.js` and `app/provenance.js`; `BACKLOG.md` entry ELEV-2; root `CHANGELOG.md` user note | `npm run knip` clean |
| F9 | E2E X1–X3 (X1, X2 need ELEV-1; run on the integration branch) | Green on the integration branch |

**Range card (PR #249):** reworked against `s25-12-range-card.md` 1.3.0 by its own builder. Since 1.3.0 it calls `isElevationTrusted`/`isWindTrusted` from `provenance.js` (fail-closed), so it must rebase onto ELEV-2 (PR #252) on the integration branch. That merge order was already required.

### 10.3 Build and merge order

```mermaid
flowchart LR
  C["0. This docs PR<br/>(contracts + ADR 012)"] --> M[(main)]
  M --> E1["ELEV-1 engine"]
  M --> E2["ELEV-2 files + UI"]
  M --> RC["PR #249 range card<br/>rework to s25-12 1.1.0"]
  E1 --> I["chore/elev-integration"]
  E2 --> I
  RC --> I
  I -->|"devsecops PASS on each,<br/>one merge, one Pages deploy"| M2[(main)]
```

1. **Commit this contract, ADR 012 and the amended contracts to `main`** before any builder starts.
2. ELEV-1, ELEV-2 and the #249 rework run in parallel from `main`.
3. Merge into `chore/elev-integration` in this order: **ELEV-1, then ELEV-2, then #249** (each rebases; conflicts are limited to `BACKLOG.md`, `package.json` and test files). devsecops reviews each branch.
4. Merge the integration branch to `main` once, so the engine fix, the notice and the versioned export ship in the same GitHub Pages deploy. **#249 must not reach `main` before ELEV-1**: it prints elevation.
5. If Q4 chooses a split release, Release 1 = ELEV-1 + F6 + F7 + the export half of F2 (`exportVersion: 2` on export); Release 2 = the rest. Files exported from Release 1 already carry `exportVersion: 2`; E4 is the backstop for any line-of-sight file without one. Between the releases, legacy files still import uncorrected (as today).
6. If Q1 says "bundle", ELEV-1 gains task B8 (Coriolis/Eötvös) before B6, so the fixture is re-baselined once.

Follow-up (not in this story): set `lastReq` only when a run succeeds (`ballistics.js` line 767). It is the root cause of D9, and it also affects the FRHP zero row and the truing context after a failed run.

---

## 11. Acceptance (both PRs)

1. Every test named in §9 passes; coverage 100/100/100/100; E2E green on the integration branch.
2. Manual: default .308, 100 m zero: the Data table shows −3.8 cm at 0 m and ≈ 0 at 100 m; DOPE at 100 m shows 0.0 MOA; the drop chart crosses zero at 100 m; MPBR shows a sensible maximum point-blank range.
3. Manual: set the angle to +30°: the row at the zero shows about +1 cm (shoots high).
4. Manual: import a JSON exported by the current live site (angle 0, default step). The notice appears, and the 300 m row matches a fresh run of the same bullet and inputs within **0.2 cm plus the old integrator's error at 300 m**, taken from the GG1′ table (1.3.0: the live file comes from the old integrator, §6.3).
5. Manual: seed a `(trued)` custom bullet with `bv_physicsNotice = 'adr011'`: the new notice lists it once; **Got it** keeps it away on reload.

---

## 12. Open questions

| # | Question | Default in this contract |
|---|---|---|
| **Q1** | Coriolis and Eötvös use `Ω·v₀·t²`, which overstates them whenever the bullet slows (reported ≈ 1.6× at 1000 m; I confirmed the formula, not the ratio). The first-order fix is `2Ω·sin λ·∫x dt` (horizontal) and `2Ω·cos λ·sin az·∫x dt` (vertical), one running integral in the RK4 loop. Fix it in ELEV-1 (one golden re-baseline) or as a separate story? | **Not included.** Separate story unless you say "bundle". |
| **Q2** | Confirm the incline model (D2): zero on level ground, ranges along the line of sight, gravity resolved in the LOS frame. It changes inclined results more than the LOS fix alone. | As D2. |
| **Q3** | One-time notice to all returning users (§7.1), including the "throw away old DOPE cards" sentence? | Yes. |
| **Q4** | One release (engine + files + notice together) or a faster split release (§10.3 step 5)? | One release via the integration branch. |
| **Q5** | Unverified legacy elevation is hidden (`–`), not shown with a warning. OK? | **Settled 1.3.0:** hidden, fail-closed (§6.6). |
| **Q6 (1.3.0)** | Add the **interpolated zero** to ELEV-1 now? The zero finder would interpolate the height to exactly `zeroRangeMeters` instead of using the first step past it. Today's placement error is at most one step (≈ 0.4 m; a few thousandths of a mrad; L20 bounds it). The golden fixture is re-baselined anyway, so it costs no extra re-baseline; it adds a little engine work and lets the reference solve its own zero (fully independent). | **Not included** (scope = position update) unless you say yes. |
| **Q7 (1.3.1)** | Fix the phase-dependent trailing row (§3.5)? Recommended fix: emit sample rows only while `nextYd ≤ maxRangeYd + 0.01`, and keep the loop bound so max-ordinate and supersonic tracking are unchanged. Results would then always end at `maxRange`. The fix removes trailing rows from some golden cases (a structural re-baseline only), and any consumer that reads `points[length − 1]` must be checked. | **Not included** in ELEV-1. Separate low-priority `BACKLOG.md` story unless you say "bundle" |
