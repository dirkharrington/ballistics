# ADR 013: Engine accuracy bundle (Coriolis, inclined wind, zero interpolation, trailing row, `solveBC` bounds)

Date: 2026-12-05
Status: **Accepted**
Deciders: Architect, user
Related stories: `ENG-SOLVEBC-BOUNDS`, `ENG-TRAIL-ROW`, `ENG-INCLINE-WIND`, `ENG-CORIOLIS`, `ENG-ZERO-INTERP`
Contract: [`contracts/engine-accuracy.md`](../../contracts/engine-accuracy.md)
Amends: [`contracts/elevation-line-of-sight.md`](../../contracts/elevation-line-of-sight.md) (Q1, Q6, Q7, §3.3a, L15, L18, L19b, L20), [`contracts/feat2-coriolis-ts.md`](../../contracts/feat2-coriolis-ts.md) (§2, §6 tests 3–8), and [`contracts/spa1-ts-engine.md`](../../contracts/spa1-ts-engine.md) (§4 sampling)

## Context

Inspection of `app/physics/engine.ts` after ELEV-1 / ELEV-2 (PR #249) identified five distinct physics and numerical-boundary defects best landed together under one golden fixture re-baseline:

1. **`ENG-CORIOLIS`:** Horizontal Coriolis deflection and opt-in Eötvös vertical deflection used `Ω·v₀·t²` formulas that assume constant bullet speed, overstating deflection by roughly 1.6–1.8× at 1000 m and omitting the vertical-velocity sideways term `−2Ω·cos λ·cos az·w`.
2. **`ENG-INCLINE-WIND`:** Crosswind lag `W·(t − x/vx₀)` used slant range `x` and along-LOS initial speed `vx₀` instead of earth-horizontal distance `X_h` and horizontal initial speed `u_h0`, miscounting along-path gravitational acceleration on inclined shots as drag.
3. **`ENG-ZERO-INTERP`:** `evalHeightAtZero` returned `y` at the first RK4 step at or past `zeroFt`, placing the zero up to one step (0.15–0.45 m, up to ~0.005 mrad) beyond the requested zero range.
4. **`ENG-TRAIL-ROW`:** `integrateTrajectoryFps` ran while `x/3 ≤ maxRangeYd + stepYd` and sampled when `rangeYd ≥ nextYd − 0.01`, causing a phase-dependent extra row at `maxRange + step` whenever a step happened to fall in the final ~9 mm before loop exit.
5. **`ENG-SOLVEBC-BOUNDS`:** `solveBC` accepted arbitrarily large `rangeM` and `altM`, allowing extreme inputs (e.g., `rangeM = 1e6`, `altM = 3e4`) to block the worker for several seconds.

## Options considered & Decisions

1. **Coriolis & Eötvös (`D1`–`D3`, `Q1 = Yes`):** Integrate sideways Coriolis deflection and opt-in Eötvös vertical deflection as first-order linear perturbations inside the RK4 loop using the existing stage velocities and drag factors `k1…k4` without feeding back into `(x, y, vx, vy, t)`. Include the vertical-velocity sideways forcing term `−2Ω·cos λ·cos az·w` alongside `2Ω·sin λ·u_h`.
2. **Inclined wind (`D4`):** Replace along-LOS lag `x / mvHorizFps` with earth-horizontal lag `(x·cos φ − y·sin φ) / (vx₀·cos φ − vy₀·sin φ)`, which is exact to first order at any inclination and bit-identical in level fire (`φ = 0`).
3. **Zero interpolation (`D5`):** Linearly interpolate `y` between the two RK4 steps bracketing `zeroFt` in `evalHeightAtZero` (truncation error bound ~3.4e-5 cm).
4. **Sampling stop (`D6`, `Q2 = At or past`):** Track `done` and stop emitting sample rows after the first row at or past `maxRangeYd − 0.01`, extending the loop only while `!done` and suppressing supersonic logging past `maxRangeYd + stepYd`. Eliminates the phase-dependent trailing row when `step` divides `maxRange` while preserving one bracketing row past `maxRange` for non-dividing steps (e.g. `1000 m / 30 m`).
5. **`solveBC` bounds (`D7`, `Q3 = Yes`):** Reject `rangeM > 5000` or `altM > 10000` by returning `null` in `solveBC`, reusing the existing `"Could not converge. Check inputs."` UI message with no frontend changes.
6. **Versioning & staging (`D8`–`D9`, `Q4 = Yes`, `Q5 = No`):** Keep `exportVersion: 2` (stored values in existing files remain untouched), document changes in root `CHANGELOG.md` with no in-app notice, verify across staged commits `A → B → C → D → E`, and perform a single golden re-baseline in commit `F`.

## Consequences

- `coriolisDeflectionCm` and `coriolisVerticalCm` decrease substantially at long range (~0.55× at 1000 m) and horizontal Coriolis now exhibits minor azimuth dependence via the vertical-velocity term.
- Inclined-fire `windDriftCm` shifts by up to ~1.5% at ±30°, while level-fire `windDriftCm` remains bit-identical.
- Zero placement shifts launch angles by ≤ ~5e-6 rad (under 0.02 MOA downrange), and phase-dependent trailing rows disappear from dividing-step runs.
- `tests/physics/los-reference.js` becomes an independent 6-state full-3D reference with `'ode'` crosswind, `−2Ω×v` Coriolis, and `'own'` zero solver.
- Three UI/tolerance follow-ups (`F1` DOPE extrapolation beyond max range, `F2` range-card early-end note with non-dividing steps, and `F3` truing reachability tolerance) are intentionally excluded from this engine-only change and tracked in `BACKLOG.md`.
