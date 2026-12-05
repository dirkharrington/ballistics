# Contract: Engine accuracy bundle (ENG-CORIOLIS, ENG-INCLINE-WIND, ENG-ZERO-INTERP, ENG-TRAIL-ROW, ENG-SOLVEBC-BOUNDS)

**Version:** 1.0.0 · **Date:** 2026-12-01 (accepted 2026-12-05) · **Status:** Accepted (Q1–Q5 resolved: Q1 Yes, Q2 At or past, Q3 Yes, Q4 Yes, Q5 No).
**Owner:** architect · **Builder:** backend builder (`app/physics/**`, engine tests, golden fixture). There are **no frontend tasks** (§10).
**ADR:** [`../docs/adr/013-engine-accuracy.md`](../docs/adr/013-engine-accuracy.md) (ADR 013)
**Base:** `main` at `582daf0`. The engine is ELEV-1 as merged; the golden fixture says `generatedFrom` 6bfab30.
**Amends on merge** (each file carries a banner): `elevation-line-of-sight.md` 1.3.2 (Q1, Q6 and Q7 are taken up here; §3.3a reference zero and wind; L15, L18, L19b, L20), `feat2-coriolis-ts.md` 1.0.1 (§2 physics model; §6 tests 3–8), `spa1-ts-engine.md` 1.2.1 (§4 sampling sentence).
**Wire impact:** none (no network). The worker protocol, the packed-point layout and the result file format (`exportVersion: 2`) are unchanged (§7).

Builders implement this contract exactly. To change it, propose the change to the architect. Don't edit this file. **If any gate in §4 or test in §5 misses, stop and report the numbers. Don't widen a tolerance and don't change an input to make it pass**, except where §5.3 pre-approves the edit.

---

## 0. The defects (each checked against `app/physics/engine.ts` on `main`)

| Story | Code | Defect | Size |
|---|---|---|---|
| ENG-CORIOLIS | `integrateTrajectoryFps` lines 551–557; `simulate` lines 681–686 | Horizontal deflection is `Ω·sin λ·v₀·t²` and Eötvös is `Ω·cos λ·sin az·v₀·t²`. Both assume the bullet never slows. | Golden `308-win-168gr condA G1 lat45 az90` at 1000.1 m: 16.4 cm. For any bullet that slows, the true value is **below** `Ω·sin λ·R·t` = 10.25 cm there (proof in §2.4.1). Estimated true value: about 9 cm. |
| ENG-INCLINE-WIND | lines 530 and 540–541 | The lag rule `W·(t − x/vx₀)` uses distance and speed **along the line of sight**. On an incline, gravity also changes the along-path speed, so the formula counts that change as drag. | About 7 cm (1.4 %) at ±30° and 1200 m (backlog figure, not re-measured). |
| ENG-ZERO-INTERP | `evalHeightAtZero` lines 361–426 | It returns the height at the first step **at or past** the zero range, so the zero can be up to one step (0.15–0.45 m) beyond the requested range. | At most about 0.005 mrad. That is about 0.5 cm of path at 1000 m. |
| ENG-TRAIL-ROW | lines 534 and 538 | The loop runs to `maxRange + step` and samples within 0.01 yd of each target. A row at `maxRange + step` therefore appears only when a step happens to land in the last 9 mm before the loop exits. | The golden case `223-rem-55gr condB G7` has 42 rows; the other 1000 m / 25 m cases have 41. |
| ENG-SOLVEBC-BOUNDS | `solveBC` lines 848–857 | There is no upper bound on `rangeM` or `altM`. | `rangeM` 1e6 with `altM` 3e4 blocks the worker for about 3.4 s (backlog figure). |

**What is actually wrong with the Coriolis formula (finding).** `elevation-line-of-sight.md` Q1 proposed `2Ω·sin λ·∫x dt`. That is also wrong, in the opposite direction. The Coriolis force gives the bullet a sideways velocity relative to the air, and drag damps that velocity in the same way it damps the response to a crosswind. The exact first-order result is therefore `2Ω·sin λ·∫τ dX` (§2.4.1): it **turns the velocity's heading at the constant rate 2Ω·sin λ**. The ordering for any bullet that slows is:

`2Ω sin λ ∫τ dX` (exact, this contract) < `Ω sin λ·X·t` (the Litz/McCoy flat-fire form) < `2Ω sin λ ∫x dτ` (Q1's proposal) < `Ω sin λ·v₀·t²` (today)

At 1000 m for the golden .308 those are about 9.0, 10.25, 11.5 and 16.4 cm.

---

## 1. Decisions

| # | Decision | Main alternative and why not |
|---|---|---|
| D1 | **Coriolis is integrated as an exact first-order perturbation** inside the RK4 loop: one sideways velocity/position pair with forcing from the Coriolis acceleration and damping `−k·v` from the same drag factor the trajectory uses (§2.4). | (a) The closed form `Ω·sin λ·R·t`: one line, but exact only at constant speed and about 12 % high at 1000 m. (b) Q1's `2Ω sin λ ∫x dt`: it ignores drag on the sideways velocity and comes out above (a). (c) Keep today's form: 1.6–1.8× high at 1000 m. |
| D2 | **The sideways term from vertical velocity is included:** `−2Ω·cos λ·cos az·w`, where `w` is the earth-vertical speed (Q1 in §12). With it, the horizontal Coriolis value is complete to first order. | Leave it out, as today. It is small in level fire (about 0.1 cm at 1000 m), but about 3 cm on a 30° shot at 1000 m when firing north or south. Including it also lets the independent reference use the full `−2Ω×v` instead of a deliberately trimmed version (§4.1). |
| D3 | **Eötvös uses the same perturbation form**, in the plane of fire: forcing `2Ω·cos λ·sin az·vx`, where `vx` is the along-LOS velocity, with the same damping. The result is reported perpendicular to the line of sight, still as a separate field. | Keep `Ω cos λ sin az v₀ t²`, which has the same overstatement as D1. |
| D4 | **Inclined wind drift uses the horizontal lag rule:** `W·(t − X_h/u_h0)`, with `X_h` the earth-horizontal distance and `u_h0` the initial horizontal speed. Gravity has no horizontal component, so horizontal speed changes only through drag. This makes the lag rule the exact first-order crosswind solution at **any** angle (§2.3). Level fire stays **bit-identical**. | (a) A per-step crosswind ODE: the same answer with more code. (b) Keep the along-LOS rule: wrong on inclines. |
| D5 | **The zero is interpolated:** linearly between the two RK4 steps that bracket the zero range. The error is at most `(g + θ·a_drag)·Δt²/8`, about 3.4e-5 cm (§2.5). | Hermite interpolation: more accurate than needed, and more code. Keep today's behaviour: up to 0.005 mrad off. |
| D6 | **Sampling stops after the first row at or past `maxRange`** (within 0.01 yd). Stepping is unchanged. When the step divides the max range, the last row is at max range, so the phase-dependent row is gone. When it doesn't, the last row is the first step past max range, exactly as today. The loop's end condition is unchanged except for one bounded extension (§2.2). Max ordinate and the supersonic limit are bit-identical. | Q7's rule, "only while `nextYd ≤ maxRange`": with a step that doesn't divide the max range (for example max 1000 m, step 30 m, which the UI allows), the last row would be 990 m, and the DOPE card would show the 990 m drop at 1000 m (see finding F1 in §6). |
| D7 | **`solveBC` gets bounds `rangeM ≤ 5000` and `altM ≤ 10000`** and returns `null` outside them. 5000 is the engine's `maxRangeMeters` limit; 10000 is the app's altitude limit (`url-state.js` line 203). | Also bound `altitudeMeters` in `simulate`. That isn't needed for the DoS (`simulate` is already bounded by `maxRangeMeters`), and it would change share-URL validation. Not done (Q3). |
| D8 | **One golden re-baseline**, built as five staged commits A–E. Each stage has a one-time gate that proves only the intended fields moved (§4.4). The fixture is regenerated once, in commit F. | One commit with one combined gate: a failure couldn't be attributed to a story, which is how earlier gates failed. Re-baselining per story would mean five fixture rewrites. |
| D9 | **No file-format change:** `exportVersion` stays 2. Old files keep their stored values; nothing is re-simulated or corrected (§7). | Bump to 3: a cached old app would then refuse new files (`IMPORT_NEWER_MSG`), although the field meanings don't change. |

---

## 2. Engine specification (`app/physics/engine.ts`)

Units are those of the engine: ft, ft/s, s. LOS frame (ADR 012): x runs along the line of sight, y is perpendicular to it, and φ is the line-of-sight angle (`losAngleRad`). Earth-horizontal distance and speed are:

```
X_h = x·cos φ − y·sin φ        u_h = vx·cos φ − vy·sin φ
Y_e = x·sin φ + y·cos φ        w   = vx·sin φ + vy·cos φ        (earth-vertical)
```

At φ = 0, `Math.cos(0) === 1` and `Math.sin(0) === 0`, so `X_h === x` and `u_h === vx` exactly in IEEE arithmetic (`x − y·0` is `x` for either sign of zero).

### 2.1 ENG-SOLVEBC-BOUNDS (stage A)

```ts
/** Largest rangeM (m) the BC back-calculator accepts: the engine's maxRangeMeters limit. */
const SOLVE_BC_MAX_RANGE_M = 5000;
/** Largest altM (m) the BC back-calculator accepts: the app's altitude limit (url-state.js). */
const SOLVE_BC_MAX_ALT_M = 10000;
```

In `solveBC`, the finiteness guard becomes:
```ts
    !isFiniteNumber(rangeM) || !(rangeM > 0) || !(rangeM <= SOLVE_BC_MAX_RANGE_M) ||
    !isFiniteNumber(altM) || !(altM >= 0) || !(altM <= SOLVE_BC_MAX_ALT_M) ||
```
- Nothing else changes. The UI already shows `Could not converge. Check inputs.` for `null` (`tools.js` line 327), so no UI change is needed.
- `SolveBCParams` comments (`types.ts`): `rangeM: // (100, 5000]`, `altM: // [0, 10000]`.

### 2.2 ENG-TRAIL-ROW (stage B), `integrateTrajectoryFps`

```ts
  let done = false;   // ENG-TRAIL-ROW: true once a row at or past maxRange has been emitted
  while (x / 3 <= maxRangeYd + stepYd || !done) {
    const rangeYd = x / 3;
    const vel     = Math.sqrt(vx * vx + vy * vy);

    if (!done && rangeYd >= nextYd - 0.01) {
      // … build and push `point` exactly as today …
      if (rangeYd >= maxRangeYd - 0.01) done = true;
      nextYd += stepYd;
    }

    if (rangeYd <= maxRangeYd && y - sightHtFt > maxPathFt) { … }          // unchanged

    if (!supersonicLogged && vel < soundFps && rangeYd <= maxRangeYd + stepYd) { … }   // guard added
    // … RK4 step unchanged; `if (vx < MIN_VEL_FPS) break;` unchanged …
  }
```

Rules and the reasons they hold:
- **`done` depends on the emitted row's actual range, not on `nextYd`.** When `stepMeters` is shorter than an integration step (the effective-range fine run samples every 0.25 m), `nextYd` falls behind `x` and a row is emitted on every step. A test on `nextYd` would then stop too late. A test on `rangeYd` stops at the first row at or past max range in both cases.
- **The loop bound is unchanged.** `|| !done` extends the loop only while the row at or past max range is still missing. That happens only when the sampling window `[nextYd − 0.01, maxRange + step]` is narrower than one step, for example max range 0.1 m with a 100 m step. The next row is at most one step away, so the extension is at most one or two iterations. Termination is still guaranteed: while `vx ≥ 100 ft/s`, `x` grows, so every target is passed. Below that, the existing `vx` stop breaks the loop.
- **Supersonic limit and max ordinate are bit-identical.** Max-ordinate tracking already stops at `maxRangeYd`. The new supersonic guard is always true inside the old bound, so it only stops the extension iterations from recording a crossing the old loop never saw.
- **Row set after the change:** the targets `0, step, 2·step, …` are sampled as today, up to and including the first row whose range is at or past `maxRange − 0.01 yd`. The trajectory can still end earlier at the `vx` stop (the range card's "Trajectory ends at" note covers that).
- `types.ts`, comment on `TrajectoryResult.points`: `// rows at 0, step, 2·step, … (the first integration step at or past each; rangeMeters rounded to 0.1 m), up to and including the first row at or past maxRangeMeters; one row per integration step when stepMeters is shorter than a step; fewer if the trajectory ends early (ENG-TRAIL-ROW)`.

### 2.3 ENG-INCLINE-WIND (stage C), `integrateTrajectoryFps`

Derivation. In earth axes, with a crosswind `W` perpendicular to the plane of fire and drag factor `k` (acceleration `−k·v_rel`), first order in `W/v`:
- `u_h' = −k·u_h`. Gravity is vertical, so it has no horizontal component.
- `v_lat' = −k·(v_lat − W)`.
- Substituting `v_lat = W·(1 − u_h/u_h0)` satisfies both, so `Z = W·(t − X_h/u_h0)`.

That result holds for any launch and line-of-sight angle. Today's code uses `x` and `vx₀` along the LOS, which is correct only when φ = 0.

Code:
```ts
  const cosLos = Math.cos(losAngleRad);
  const sinLos = Math.sin(losAngleRad);
  const gAlong = G_FPS2 * sinLos;            // same value as today
  const gPerp  = G_FPS2 * cosLos;            // same value as today
  …
  let vx = mvFps * Math.cos(angle), vy = mvFps * Math.sin(angle);
  …
  const muzzleHorizFps = vx * cosLos - vy * sinLos;   // replaces mvHorizFps; = mv·cos(θz + φ) > 0
  …
      // in the sample block, replacing `const vacuumTof = x / mvHorizFps;`
      const horizFt   = x * cosLos - y * sinLos;      // earth-horizontal distance travelled
      const vacuumTof = horizFt / muzzleHorizFps;
      const windDrift = windFps * (t - vacuumTof) * 12;   // unchanged
```
`muzzleHorizFps > 0` always, because `|θz + φ| ≤ 0.5 + π/4 < π/2`. Nothing else changes.

### 2.4 ENG-CORIOLIS (stage D)

#### 2.4.1 Physics

Fire axes: X horizontal along the azimuth, Y up, Z to the right (right-handed). The Earth's rotation is `Ω = Ω_E·(cos λ·cos az, sin λ, −cos λ·sin az)`, with `Ω_E = 7.2921e-5` rad/s. The Coriolis acceleration is `a = −2Ω×v`. Its components:
- sideways: `a_Z = 2Ω_E·(sin λ·u_h − cos λ·cos az·w)`
- vertical: `a_Y = 2Ω_E·cos λ·sin az·u_h`
- along-track: `a_X = −2Ω_E·cos λ·sin az·w`

The vertical and along-track parts together equal `2Ω_E cos λ sin az` times the in-plane velocity turned by 90°, so in the LOS frame their component perpendicular to the LOS is `2Ω_E cos λ sin az·vx`.

**Sideways (exact to first order in Ω).** The sideways perturbation is perpendicular to the plane of fire and so to the velocity. Drag therefore damps it at exactly the rate `k` (the factor in `ax = −vx·k`):
```
δv_lat' = −k·δv_lat + 2Ω_E·(sin λ·u_h − cos λ·cos az·w)            (C-lat)
```

**Proof of the bracket** used by test C1 (level fire, `cos az = 0`):
- With `u_h' = −k·u_h`, (C-lat) has the solution `δv_lat = 2Ω_E·sin λ·t·u_h`, so `Z = 2Ω_E·sin λ·∫₀ᵗ τ dX`.
- The bullet slows, so `τ(X)` is convex. A convex function lies below its chord, which gives `∫τ dX ≤ X·t/2`.
- Speed never exceeds the muzzle value, so `τ ≥ X/v₀`, which gives `∫τ dX ≥ X²/(2v₀)`.
- Hence **`Ω sin λ·X²/v₀ ≤ Z ≤ Ω sin λ·X·t`**. The same argument applies to Eötvös with `cos λ·sin az`.

**Vertical (Eötvös), first order, small path angle.** Forcing `2Ω_E cos λ sin az·vx`, with damping `k` for the LOS-perpendicular part:
```
δv_E' = −k·δv_E + 2Ω_E·cos λ·sin az·vx                             (C-vert)
```
In level fire, (C-vert) has exactly the bracket solution. It leaves out two effects, both bounded in §4.1 item 6:
- the along-LOS perturbation, whose effect at fixed range is `slope × along-shift`;
- the drag coupling for perturbations that are not perpendicular to the velocity, of order `n·θ²`.

#### 2.4.2 `PointExtras` (meaning and units change; `@internal`)

```ts
interface PointExtras {
  readonly stabilityFactor?: number | null;   // unchanged
  /** 2·Ω·sin(lat), 1/s. null/undefined = Coriolis disabled (key omitted). */
  readonly coriolisK?: number | null;
  /** 2·Ω·cos(lat)·cos(az), 1/s: the sideways term from vertical velocity. Used only when coriolisK is set; null/undefined = 0. */
  readonly coriolisWK?: number | null;
  /** 2·Ω·cos(lat)·sin(az), 1/s. null/undefined = Eötvös disabled (key omitted). */
  readonly eotvosK?: number | null;
}
```

#### 2.4.3 `simulate()`

```ts
  const latRad = lat == null ? 0 : lat * Math.PI / 180;
  const azRad  = az  == null ? 0 : az  * Math.PI / 180;
  const coriolisOn = lat != null && az != null;
  const extras: PointExtras = {
    stabilityFactor: /* unchanged */,
    coriolisK:  coriolisOn ? 2 * EARTH_OMEGA_RADS * Math.sin(latRad) : null,
    coriolisWK: coriolisOn ? 2 * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.cos(azRad) : null,
    eotvosK:    params.includeEotvos === true && coriolisOn
      ? 2 * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.sin(azRad)
      : null,
  };
```

#### 2.4.4 `integrateTrajectoryFps`

Before the loop:
```ts
  const ck  = extras.coriolisK ?? null;
  const cwk = extras.coriolisWK ?? 0;
  const ek  = extras.eotvosK ?? null;
  const corOn = ck != null;
  const eotOn = ek != null;
  // sideways forcing f = cA·vx + cB·vy (LOS-frame velocities), from 2Ω(sin λ·u_h − cos λ cos az·w)
  const cA = corOn ? ck * cosLos - cwk * sinLos : 0;
  const cB = corOn ? -ck * sinLos - cwk * cosLos : 0;
  let cv = 0, cz = 0;   // sideways Coriolis velocity (ft/s) and position (ft), positive = right
  let ev = 0, ez = 0;   // Eötvös velocity and position perpendicular to the LOS (ft/s, ft), positive = high
```

Inside the loop, after `ay4` is computed and **before** `dx`/`dy`. It uses the stage velocities and the stage drag factors `k1…k4` that already exist:
```ts
    if (corOn) {
      const q1 = cA * vx  + cB * vy  - k1 * cv;
      const c2 = cv + halfDt * q1;
      const q2 = cA * vx2 + cB * vy2 - k2 * c2;
      const c3 = cv + halfDt * q2;
      const q3 = cA * vx3 + cB * vy3 - k3 * c3;
      const c4 = cv + DT_S * q3;
      const q4 = cA * vx4 + cB * vy4 - k4 * c4;
      cz += sixthDt * (cv + 2 * c2 + 2 * c3 + c4);
      cv += sixthDt * (q1 + 2 * q2 + 2 * q3 + q4);
    }
    if (eotOn) {
      const r1 = ek * vx  - k1 * ev;
      const e2 = ev + halfDt * r1;
      const r2 = ek * vx2 - k2 * e2;
      const e3 = ev + halfDt * r2;
      const r3 = ek * vx3 - k3 * e3;
      const e4 = ev + DT_S * r3;
      const r4 = ek * vx4 - k4 * e4;
      ez += sixthDt * (ev + 2 * e2 + 2 * e3 + e4);
      ev += sixthDt * (r1 + 2 * r2 + 2 * r3 + r4);
    }
```

In the sample block, replacing the `ck * t * t` and `ek * t * t` lines:
```ts
      if (ck != null) point.coriolisDeflectionCm = Math.round(cz * 12 * CM_PER_INCH * 10) / 10 + 0;
      if (ek != null) point.coriolisVerticalCm   = Math.round(ez * 12 * CM_PER_INCH * 10) / 10 + 0;
```

Properties the tests rely on:
- The new state never feeds back into `vx`, `vy`, `x`, `y` or `t`, so every other field is bit-identical (gate GD).
- Key presence is unchanged.
- `{ coriolisK: 0 }` still gives a present key with value `0`.
- At φ = 0, `cA === ck` and `cB === −cwk`.
- Both blocks are classic RK4 on the same stages as the trajectory, so they are exact for polynomial forcing in vacuum (test C2).

`types.ts` comments:
- `coriolisDeflectionCm`: `// cm, positive = right. First-order Coriolis (horizontal-rotation and vertical-velocity terms), with drag acting on the sideways motion. Key ABSENT unless both latitudeDeg and azimuthDeg are set.`
- `coriolisVerticalCm`: `// cm, positive = high, perpendicular to the line of sight. Opt-in Eötvös term, drag-coupled. Key ABSENT unless includeEotvos === true and both latitudeDeg and azimuthDeg are set.`
- `azimuthDeg`: `// [0, 360], clockwise from north. Enters the Coriolis terms through sin az and cos az.`

### 2.5 ENG-ZERO-INTERP (stage E), `evalHeightAtZero`

```ts
  let prevX = 0, prevY = 0;
  while (x < zeroFt) {
    const v1 = Math.sqrt(vx * vx + vy * vy);
    if (vx < 50) break;                       // unchanged position and meaning
    prevX = x;
    prevY = y;
    // … RK4 step unchanged …
  }
  if (!(x >= zeroFt)) return Number.NEGATIVE_INFINITY;
  return prevY + (zeroFt - prevX) / (x - prevX) * (y - prevY);
```

- `zeroFt > 0` (validated), so the loop body runs at least once.
- `x − prevX = dx > 0`, because every stage `vx` stays positive under the V4 stability guard.
- **Interpolation error bound:** `|y''|·Δx²/8`, with `y'' = (vx·ay − vy·ax)/vx³` and `Δx = vx·Δt`. That gives `|ay − (vy/vx)·ax|·Δt²/8 ≤ (32.2 + 0.002·2000)·(0.0005)²/8 ≈ 1.1e-6 ft = 3.4e-5 cm`. This assumes `|vy/vx| ≤ 0.002` at the zero and `|ax| ≤ 2000 ft/s²` (the V4 guard bounds the drag deceleration).
- `findZeroAngleFps`, `evalDropCmAtRange` (whose target interpolation is unchanged), `solveBC` and the hint path are unchanged. They pick up the interpolated zero automatically.

---

## 3. Output changes (what users see)

| Field / behaviour | Level fire | Inclined fire |
|---|---|---|
| `coriolisDeflectionCm` | About 0.55× today at 1000 m and 0.7× at 500 m (estimates; C1 and C3 are the gates). It now depends slightly on azimuth (≤ about 0.1 cm at 1000 m). | It also changes with azimuth: about ±3 cm at 1000 m and ±30° when firing north or south (estimate). |
| `coriolisVerticalCm` | About 0.55× today at 1000 m (estimate). | Perpendicular to the LOS. |
| `windDriftCm` | **Bit-identical.** | Changes by up to about 1.5 % (backlog: about 7 cm at 1200 m, ±30°). |
| `dropCm` and all elevation numbers | Shift by `Δθ·R`, with `Δθ ≤ about 5e-6 rad` (≤ about 0.5 cm at 1000 m; under 0.02 MOA). | Same. |
| `velocityMps`, `energyJoules`, `timeOfFlightSec`, `spinDriftCm` | At most one rounding unit (0.1 or 0.0001 s), through the zero shift. | Same. |
| Row count | No more phase-dependent row at `maxRange + step`. Steps that don't divide the max range still end one step past it. | Same. |
| `maxOrdinate*`, `supersonicLimitMeters`, `densityAltitudeMeters` | Unchanged by B–D. E shifts the max ordinate by at most one rounding unit. | Same. |
| `solveBC` | `null` for `rangeM > 5000` or `altM > 10000`. | — |

---

## 4. Verification

### 4.1 Independent reference: changes to `tests/physics/los-reference.js`

The helper must still not import or call `integrateTrajectoryFps`, `evalHeightAtZero` or `evalDropCmAtRange`. Changes:

1. **3-D state** `[X, Y, Z, vX, vY, vZ]` in fire axes (§2.4.1).
   - Drag acceleration: `−K·(vX, vY, vZ − W)`, with `K = kDrag·Cd(|v_p|)·|v_p|` and `|v_p| = hypot(vX, vY)`. That is the drag linearised in the sideways motion, which is exactly the first-order model the engine claims.
   - `W = crosswindFps` as today (positive toward the right). Gravity is as today, including the `alongGravity` variant.
2. **Wind** (`windModel`, default `'ode'`): `windCm = Z` in cm, from the integrated state. That makes the wind check independent of the lag rule. The variant `'lag-along-los'` reproduces today's formula, `crosswindFps·(t − s/muzzleAlongFps)`, for discrimination.
3. **Coriolis** (option `coriolis: { latDeg, azDeg, omegaAlongTrack = 1 }`):
   - Add `−2Ω×v` with `Ω = 7.2921e-5·(omegaAlongTrack·cos λ cos az, sin λ, −cos λ sin az)`.
   - Output `lateralCm = Z` in cm (call it with wind 0) and its slope `lateralSlope` (dimensionless, like `windSlope`).
   - `omegaAlongTrack: 0` is the discrimination variant that drops the vertical-velocity term.
4. **Zero** (option `zero`, default `'own'` from stage E on; `'engine'` before E and for test Z2):
   - `'own'`: bisection on the launch angle in [−0.05, 0.5] rad until `hi − lo ≤ 1e-12`, on the reference's own level-fire integration (φ = 0, no wind, no Coriolis). The path is interpolated linearly at exactly `zeroRangeMeters·FT_PER_M`. Throw if the bracket doesn't change sign.
   - `'engine'`: `findZeroAngleFps(...)` as today.
5. **Readout additions:** `lateralCm`, `lateralSlope`, and `verticalShiftCm`, which is computed by the test as `pathCm(run with Coriolis) − pathCm(run without)` at the same slant range.
6. **Tolerances** (in `TOLERANCES` or computed in the test; all derived from rounding plus stated model bounds):
   - `dropCm`, `velocityMps`, `timeOfFlightSec`, `windDriftCm`: **unchanged** from `elevation-line-of-sight.md` §3.3a.
   - `coriolisDeflectionCm`: `0.06 + 5·|lateralSlope|`. That is the 0.05 output rounding plus 0.05 m of `rangeMeters` rounding. The sideways equation (C-lat) is exact to first order, and second-order terms are under `(2Ω·t)² ≈ 1e-7` relative.
   - `coriolisVerticalCm`: `0.06 + 5·|vSlope| + |pathSlope|·|ek|·t·Y_max + 2·n_max·θ_max²·|V|`, where:
     - `vSlope` is the slope of `verticalShiftCm` along the range.
     - `t` is the point's `timeOfFlightSec`.
     - `Y_max` = max over points up to this one of `|dropCm + sightCm|` (cm). That bounds the along-LOS shift: `|δs| ≤ |ek|·∫|y|dτ ≤ |ek|·t·Y_max`.
     - `n_max` = `1 + max |Δln Cd / Δln v|` over consecutive rows of the case's drag table with `v > 0`.
     - `θ_max` = max `|pathSlope|` of the reference up to this point.
     - `V` = the reference `verticalShiftCm`.

     The last term bounds the drag coupling that (C-vert) leaves out. It is applied only at points with `θ_max ≤ 0.05`; later points are recorded in the PR, not gated.
7. **Discrimination variants kept:** `alongGravity` 0 and −1, `position: 'first-order'`. Added: `windModel: 'lag-along-los'` and `coriolis.omegaAlongTrack: 0`.

**What the reference still shares with the engine:** drag tables, `CD_TO_RETARD`, density, sound speed and `resolveDrag`. Since stage E it **no longer shares the zero angle**, except in Z2, which is deliberate. N5–N8, the §6.4 hand-integration bands and E-EXT anchor what it shares.

### 4.2 Analytic tests (no reference needed)

- **C1, Coriolis bracket.** Level fire, `azimuthDeg` 90, `includeEotvos: true`, latitude 45. For every point with `R = rangeMeters > 0`, `t = timeOfFlightSec`, `v₀ = muzzleVelocityMps`, `K = Ω_E·sin λ` (lateral) or `Ω_E·cos λ·sin az` (vertical):
  - Assert `K·R²/v₀·100 − 0.06 ≤ value ≤ K·R·t·100 + 0.06` (cm). Rounding `R` and `t` moves either bound by under 1e-3 cm.
  - **Self-check of the gate:** at every point with `R ≥ 600`, today's formula `K·v₀·t²·100` exceeds the upper bound by more than 0.06.
- **C2, vacuum exactness** (`integrateTrajectoryFps(3000, 0.01, 1e9, 1, w, 0, 1000, 100, 0, …)`). Drag is negligible and RK4 is exact for polynomial forcing. Each case uses the point's own `t` and asserts within 0.06 cm:
  - (a) `{ coriolisK: 1e-4 }`: `coriolisDeflectionCm = 1e-4·v_x0·t²/2·30.48`, with `v_x0 = 3000·cos 0.01`.
  - (b) `{ coriolisK: 0, coriolisWK: 1e-4 }`: `= −1e-4·(v_y0·t²/2 − g·t³/6)·30.48`, with `v_y0 = 3000·sin 0.01` and `g = 32.174`.
  - (c) `{ eotvosK: 1e-4 }`: `coriolisVerticalCm = 1e-4·v_x0·t²/2·30.48`.
- **W1, wind in vacuum on an incline.** `integrateTrajectoryFps(3000, 0.01, 1e9, 1, w, 10, 1000, 100, φ, …)` for φ ∈ {0.5, −0.5, 0.25}: every `windDriftCm` is `+0` (`Object.is`). Without drag there is no wind drift. Today's formula gives about ±1 cm at 1000 yd and fails.
- **Z1 (replaces L19b), zero finder in vacuum.**
  - Let `θ = findZeroAngleFps(3000, 1e9, 1, 300, 0.125, G1@15 °C)`, `vxF = 3000·cos θ`, `n = ceil(300/(vxF·0.0005))`, `x₁ = (n−1)·vxF·0.0005` and `x₂ = n·vxF·0.0005`.
  - With `h(x)` the vacuum parabola, assert `|h(x₁) + (300 − x₁)/(x₂ − x₁)·(h(x₂) − h(x₁)) − 0.125| ≤ 2e-9` ft.
  - Today's finder misses by the slope times the overshoot (about 1e-4 ft) and fails.

### 4.3 Discrimination (committed; each wrong variant must **fail**)

| Test | Variant | Where it must miss |
|---|---|---|
| L15 (kept) | along-path gravity dropped or sign-flipped | `dropCm` at the ≈ 600 m point of every inclined L18 case |
| L15 (kept) | first-order position update | some `dropCm` point ≥ 1000 m in each `condD` case |
| L15w (new) | `windModel: 'lag-along-los'` | `windDriftCm` at the ≈ 1000 m point of the §6.1 bullet at +30° and −30° (16 km/h from 90°) |
| C4 (new) | `coriolis.omegaAlongTrack: 0` | `coriolisDeflectionCm` at the ≈ 1000 m point of the §6.1 bullet at +30° and −30°, lat 45, az 0, wind 0 |
| C1 self-check | today's `Ω v₀ t²` form | every point ≥ 600 m (above the bracket) |
| W1, Z1 | today's formulas | as stated in §4.2 |
| T1a (§5.1) | today's sampling | golden `223-rem-55gr condB G7` (today 42 rows) |
| A2 (§5.1) | no bounds | 1000 ms timeout (today about 3.4 s) |

### 4.4 Staged commits and one-time gates

The builder commits **A → B → C → D → E → F** on one branch, in that order, one commit per stage.
- Each gate is a throwaway script (not committed). It compares the stage's engine output with the previous stage's for all 30 golden cases plus the extra configurations X1–X4. Paste its result into the commit message and the PR.
- Golden-loop and re-pinned tests are expected to fail between A and F. Only F must be green.
- Any gate miss: stop and report.

Extra configurations (simulate, the §6.1 bullet `{ 10.89 g, 807 m/s, G1 0.475, 7.82 mm }`, sea level, 15 °C, 100 m zero, wind 16 km/h from 90°):
- **X1:** max 1000, step 30
- **X2:** max 0.1, step 100
- **X3:** max 1002, step 0.25 (the effective-range fine run)
- **X4:** max 914.4, step 22.86 (yard-born values)

| Stage | Change | Gate |
|---|---|---|
| **A** | §2.1 | **GA:** every case and X1–X4 bit-identical to `main`, including summary fields. A1 and A2 pass. |
| **B** | §2.2 | **GB**, for each case and X1–X4:<br>(1) B's points are a key-for-key prefix of A's points.<br>(2) Any rows A has beyond B's length lie after B's last row.<br>(3) B's last row has `rangeMeters ≥ maxRangeMeters − 0.06`, unless A's last row is also below that, in which case A equals B (early stop).<br>(4) `maxOrdinateCm`, `maxOrdinateRangeMeters`, `supersonicLimitMeters` and `dragModel` are identical.<br>(5) Golden: every case has `round(max/step) + 1` rows and its last row is within 0.5 m of max range.<br>List the cases that lost a row (expect at least `223-rem-55gr condB G7`). |
| **C** | §2.3 | **GC:**<br>(1) Every level case (angle 0 or absent) and X1–X4 bit-identical to B.<br>(2) Inclined cases: every field except `windDriftCm` bit-identical, summaries identical.<br>(3) Inclined `windDriftCm` meets the L18 wind tolerance against the reference (`windModel 'ode'`, zero `'engine'`) at every point.<br>(4) Table: largest `|ΔwindDriftCm|` per inclined case and its range. |
| **D** | §2.4 | **GD:**<br>(1) Every case: after deleting `coriolisDeflectionCm`/`coriolisVerticalCm`, points and summaries are bit-identical to C, and the key presence of both fields is unchanged per point.<br>(2) The two golden Coriolis cases meet C3 lateral at every point.<br>(3) `lat45 az90` meets the C1 lateral bracket.<br>(4) Table: old and new values at 500 m and 1000 m with the C1 bracket. |
| **E** | §2.5 | **GE:**<br>(1) Same row count per case; rows matched by index; `|ΔrangeMeters| ≤ 0.5`. Report rows with `ΔrangeMeters ≠ 0`, which are sample flips: the zero change moves positions by about 1e-5 m, so expect 0–2 across the fixture.<br>(2) **GG-R:** every point of every case meets the §4.1 tolerances against the reference with `zero: 'own'`: main fields; `coriolisDeflectionCm` for Coriolis cases (reference wind 0); `coriolisVerticalCm` where `includeEotvos`.<br>(3) GG3 from `elevation-line-of-sight.md` §3.4 (muzzle row, no −0).<br>(4) **Tripwire** at matched rows with `ΔrangeMeters = 0`: `|ΔdropCm| ≤ 2·|Δθ|·R·100 + 0.1`, and every other field changes by at most one rounding unit (0.1; TOF 0.0001) plus 1e-9, where `Δθ = θz(E) − θz(D)` per case (record both). That is a gross-error check, not an accuracy gate: the change is the zero shift, `≈ Δθ·R`.<br>(5) Table: `Δθ` per case (expected ≤ about 5e-6 rad) and the largest `|ΔdropCm|`. |
| **F** | fixture and re-pins | Regenerate `tests/fixtures/spa1-golden.json` once, from E. Keep `name`, `bullet` and `params` byte-identical. Append the two cases in §4.6. Update `generatedFrom`, and append to `amendments`: `"ENG-ACC (engine-accuracy.md): Coriolis and Eötvös integrated as drag-coupled first-order perturbations (sideways term includes vertical velocity); inclined wind drift uses the horizontal lag rule; the zero is interpolated to exactly zeroRangeMeters; sampling stops after the first row at or past maxRange (no phase-dependent trailing row); 2 cases appended"`. Re-run GG-R on the two new cases. Apply the §5.3 test edits. Run benchmarks (§8). Full `npm test` at 100/100/100/100. |

### 4.5 External checks

| Check | Source, and what I verified | Use |
|---|---|---|
| **E-EXT** Federal GM308M table | Unchanged from `elevation-line-of-sight.md` §3.2. Re-run at F with unchanged bands. The zero shift is about 0.08 in at 500 yd against a ±1.5 in band. | Gate (existing) |
| **E-COR** Coriolis magnitude | Applied Ballistics, *Gyroscopic (spin) Drift and Coriolis Effect* (appliedballisticsllc.com): "about 2.5–3.0 inches to the right at 1000 yards near 45° N" for typical small-arms trajectories. **I verified this only through a search-result excerpt.** I could not render the PDF and did not see the load it assumes. | **Informational only.** Record the engine's value for the §6.1 bullet at 914.4 m, lat 45, az 90 in the PR. My hand estimate is about 2.8 in (new) against about 5.0 in (today). The C1 bracket bounds it to about [2.10, 3.23] in; the upper bound uses an estimated 1.74 s time of flight. It is not a gate because the reference load is unknown. |
| §6.4 hand-integration bands (N1) and the §3.3 incline table (≤ 600 m) | Existing | Re-run at F |

### 4.6 Golden cases appended in F

- `"308-win-168gr condB G1 lat45 az45 eotvos"`: the `308-win-168gr condB G1` bullet and params plus `latitudeDeg: 45, azimuthDeg: 45, includeEotvos: true`. It covers +20°, wind, both sideways terms and Eötvös. Extra check at F: after the Coriolis keys are deleted, its points equal those of `308-win-168gr condB G1`.
- `"308-win-168gr condA G1 step30"`: `308-win-168gr condA G1` params with `stepMeters: 30`. It locks the non-dividing step: 35 rows, the last within 0.5 m of 1020.

### 4.7 Not verified (state this in the PR)

- **I did not run anything** (no shell). Every number marked "estimate" is a hand calculation: Coriolis ≈ 9 cm at 1000 m, the size of the azimuth term, the zero shift and the performance cost. The gates don't depend on them.
- **No published Coriolis or Eötvös table for a specific load** was checked (E-COR is informational). No published inclined-fire wind data exists in the repo. Federal (E-EXT) is the only external numeric anchor, and it covers level fire with no wind.
- **The reference is written by the same builder**, so a common-mode misunderstanding is possible. Its Coriolis is the vector `−2Ω×v` and its wind is a state variable, so the engine's closed forms and perturbation equations are checked against a different formulation. But both come from this contract's geometry (axes and signs).
- **The Eötvös tolerance** rests on my analytic bound (§4.1 item 6). If it misses, the bound may be wrong rather than the engine. That is why the gate stops and reports.
- **Model limits:** point mass, flat earth, constant g, no yaw or aerodynamic jump, crosswind only (head and tail wind are still ignored), linear in wind speed and in Ω.
- **Old files** keep their stored values (§7).

---

## 5. Tests

Coverage stays **100/100/100/100**. `npm test` (with `tsc --noEmit`) and the E2E suite against `dist/` pass.

### 5.1 New, `tests/physics-engine.test.js`, `describe('ENG-ACC engine accuracy')`

| Name | Assertion |
|---|---|
| A1 bounds | `rangeM` 5000.01 → `null`. `altM` 10000.01 → `null`. Round trip at the limits: pick a G1 bullet that reaches 5000 m at 10000 m altitude (for example 900 m/s, BC 0.8, 15 °C), simulate it with a 100 m zero, 38.1 mm sight, max 5000 and step 100, interpolate `dropCm` at exactly 5000 m, and `solveBC(…, rangeM 5000, altM 10000)` is within ±0.005 of the BC. Report the inputs used. |
| A2 DoS | `solveBC({ weightG: 10.89, mvMps: 807, measuredDropCm: -100, rangeM: 1e6, altM: 3e4, tempC: 15 })` returns `null`; Jest timeout 1000 ms |
| T1a | Golden `223-rem-55gr condB G7` params: 41 rows; last `rangeMeters` within 0.5 of 1000 |
| T1b phase sweep | §6.1 bullet, max 1000, step 25, MV from 800.0 to 839.8 m/s in 0.2 steps (200 runs): every run has 41 rows, last within 0.5 of 1000. In the PR, report how many of these runs had 42 rows at stage A. |
| T1c non-dividing step | X1: 35 rows; last within 0.5 of 1020; second-to-last within 0.5 of 990 |
| T1d max below step | X2: exactly 2 rows, the second within 0.5 of 100 |
| T1e fine run | X3: ranges strictly increasing; last row in [1001.94, 1002.5] |
| W1 | §4.2 |
| C1 | §4.2, for the §6.1 bullet and for `308-win-168gr condA G7` params, each with lat 45, az 90, `includeEotvos` |
| C2 a–c | §4.2 |
| C3 reference agreement | §4.1 tolerances, every point, for: golden `lat45 az90`; golden `lat-33 az0 twist10`; the new golden `lat45 az45 eotvos`; the §6.1 bullet at +30° and −30°, lat 45, az 0, max 1000, step 50; the §6.1 bullet level, lat 45, az 90, `includeEotvos`. The reference runs with wind 0. Jest timeout 20,000 ms. |
| C4 | §4.3 |
| C5 relations | (a) Lat 45, +30°, §6.1 bullet: `|l(az 0) + l(az 180) − 2·l(az 90)| ≤ 0.2 + 1e-9` at every point (the sideways value is linear in `cos az`; three rounded values). (b) Lat 30 and lat −30 at az 90: the values sum to 0 within 0.1. |
| C6 (L14b) | L14's ±45°, BC 0.05, 900 m/s, 5000 m runs with `latitudeDeg: 60, azimuthDeg: 45, includeEotvos: true`: return within 5000 ms; every field finite |
| L15w | §4.3 |
| Z1 | §4.2 (replaces L19b) |
| Z2 (replaces L20) | For every level L18 case **and** the §6.1 bullet with a 300 m zero: the reference with `zero: 'engine'`, interpolated at exactly the zero range, has `|pathCm| ≤ 1e-4`.<br>**Bound:** engine interpolation 3.4e-5 + reference interpolation (`Δt/2`) 0.9e-5 + solver exit 3e-8 + integrator difference to 300 m < 1e-6 cm, about 4.4e-5 cm in total.<br>Today's engine misses by `slope × overshoot`, about 0.02–0.04 cm. Record the worst value. |

### 5.2 Changed (the reference now solves its own zero and integrates wind)

- **L18:** the same cases and tolerances, with reference defaults `zero: 'own'` and `windModel: 'ode'`.
- **L15:** as in §4.3. Its variants use `zero: 'own'`.
- **E-EXT, L1–L14, L16, L17:** re-run. Only numbers are re-pinned, never relations.

### 5.3 Pre-approved edits to existing tests (each keeps or strengthens its relation)

| Test | Edit | Why |
|---|---|---|
| Golden loop | Fixture regenerated at F | §4.4 |
| FEAT-2 test 3 (2.5 / 16.4) and test 4 (−12.7) | Re-pin from F, each ±0.1. The values must also satisfy C1 or C3. | The physics model changed (D1). |
| FEAT-2 test 5 (lat 0, az 0 all zero) | Use `azimuthDeg: 90`. | At the equator firing north, the vertical-velocity term is real (D2): about 0.1 cm at 1000 m. |
| FEAT-2 test 6 (azimuth independence) | Becomes: az 0 and az 360 give `toEqual` points, and az 90 and az 270 give `toEqual` points. C5(a) covers the dependence. | D2 |
| FEAT-2 test 7 (hemisphere) | Use az 90 (C5(b)). | D2 |
| FEAT-2 test 8 (`Ω v₀ t²` recomputation) | Replaced by C1. | D1 |
| ENH-2 "firing East…" | Its last block (`Ω cos λ sin az v₀ t²` within 0.1) is replaced by C1's vertical bracket. The sign and zero assertions are unchanged. | D3 |
| N16b (`findZeroAngleFps` NaN branch, zero 30.87 m) | If coverage shows the branch is no longer reached, re-sweep the stall window and pick a zero inside it. Assertions unchanged. | Interpolation can move the window (as R14 already warned). |
| PERF-16 bisection mirror | The mirror adds the §2.5 interpolation; tolerance stays 1e-9. | A mirror must follow the engine's scheme. |
| L16/L17 `solveBC` pins | Re-evaluate at F in the ELEV R8 form: interior result → bracket test; clamp → clamp value plus the genuineness check. L17b keeps its input if coverage still shows the 1e-4 break; otherwise re-sweep by the R8 criteria. | The zero shift moves the objective slightly. |
| Any test that depends on a trailing row being present | Report it. Don't edit it. | No such test is known. ENH-2 already compares at 2000 m. |

### 5.4 Real-simulate blocks in UI tests

The real-`simulate` blocks in `tests/ballistics.test.js`, `tests/custom-bullets.test.js` and any effective-range or truing tests that use the real engine: re-pin numbers only. If a row count, a `points[length − 1]` or an effective-range status changes, **report it before re-pinning** (consumer table §6).

---

## 6. Consumers

| # | Consumer | Where | Effect |
|---|---|---|---|
| 1 | DOPE Cor. / Eötvös columns | `tools.js` lines 120–121 and 176–190 | Smaller values. The `!== 0` column test is unchanged. |
| 2 | Data table Coriolis / Eötvös columns | `table.js` lines 64–65 and 99–107 | Same as 1 |
| 3 | Readout and wind-chart Coriolis series | `charts.js` lines 353–361 and 749–768; `_detectUpdateMode` line 558 | Same as 1 |
| 4 | Wind values everywhere (DOPE wind, hold, clicks; table; readout; wind and sweep charts; range card; CSV, Markdown, JSON) | — | Level fire identical. Inclined fire: up to about 1.5 % change. The sign is unchanged, so import classification (`elevation-line-of-sight.md` §6.4) is unaffected. |
| 5 | Every elevation consumer (DOPE, table, charts, MPBR, range card, exports) | — | Shift of `Δθ·R` (under 0.02 MOA) |
| 6 | MV and BC truing | `tools.js` lines 616–642 and 759–783 | The zero shift is negligible. Reachability check `last.rangeMeters < rangeM − 1e-6`: the trailing row used to rescue roughly 2 % of truing ranges that aren't on a 0.1 m grid; now it never does. **Pre-existing**: the sample can round to 0.1 m below `rangeM`, so about 1 % of such inputs already fail (finding F3). |
| 7 | BC back-calculator card | `tools.js` lines 298–338 | Bounds: `null` → `Could not converge. Check inputs.` (no UI change) |
| 8 | MPBR "truncated at max range" | `tools.js` line 428 | Deterministic last row: improved |
| 9 | FRHP `> last` | `tools.js` lines 921–931 | Same as 8 |
| 10 | Effective range | `effective-range.js` `findEffectiveRange`, `fineRequest` | The fine run still has a row at or past `max + 2 m` (T1e), so `beyond` and `short` behave as today. |
| 11 | Range card cap and early-end note | `range-card.js` | The cap already filters `> max + 0.5`; no change. **Pre-existing** with a non-dividing step: the last shown row is below max range, so the note `Trajectory ends at …` appears although the trajectory continues (finding F2). |
| 12 | Charts x-extent and `_detectUpdateMode` | `charts.js` lines 555–561 | The occasional extra step at the right edge disappears. |
| 13 | Packed points and worker | `packed-points.ts`, `engine.worker.ts` | Unchanged layout |
| 14 | Engine cache | `engine-async.ts` | In memory only; a reload clears it. |
| 15 | `solveBC` worker call | `engine.worker.ts` | Unchanged protocol |
| 16 | Golden and packed-points round trip | `tests/physics/packed-points.test.ts` | Follows the fixture |
| 17 | README | lines 35 and 91–93 | Builder: "First-order Coriolis (both horizontal terms) and opt-in Eötvös, with drag acting on the deflection". |
| 18 | 3D trajectory view | `app/view3d-math.js` (`_verticalBreakdown`, `_lateralBreakdown`, `buildSceneGeometry`) | Consumes `dropCm`, `windDriftCm`, `spinDriftCm`, `coriolisDeflectionCm`, `coriolisVerticalCm`; no code change needed. |

**Findings outside this bundle (recommended as backlog stories; not fixed here):**
- **F1 (safety, Must Have).** `interpolateAt` (`tools.js` line 71) returns the **last point's** value for any distance beyond it. A DOPE distance beyond max range (for example max 600 m with the default DOPE distances up to 1000 m) therefore shows the 600 m drop with the angle computed at 1000 m: come-ups that are far too small, with no warning. Fix: return `null` beyond the last point (the cell shows `–`), with a test.
- **F2 (Could Have).** Range card with a step that doesn't divide max range: a false "Trajectory ends at" note. Fix: compare against the last row **before** the cap filter.
- **F3 (Could Have).** Truing reachability: use `last.rangeMeters < rangeM − 0.06` (0.05 rounding + 0.0091 sampling) instead of `− 1e-6`.

---

## 7. Old files and legacy correction

- **v2 files** (exported after ELEV-2) carry values from the pre-bundle engine:
  - Coriolis up to about 1.8× too high at 1000 m (about 0.25 MOA for the .308 at 45°);
  - inclined wind up to about 1.5 % off;
  - zero placement up to 0.005 mrad;
  - sometimes the extra row.

  They are imported and shown **as stored**. No version bump, no correction and no notice (D9, Q4). The fields' meanings are unchanged, and `elevation-line-of-sight.md` §6.5 forbids re-simulation and inference.
- **Legacy files** (no `exportVersion`): the elevation correction (§6.3 there) and wind classification (§6.4) are unchanged. I5 and X3 keep their exact expected values, because they test the algorithm on old data.
- **Cross-checks against a fresh run** (`elevation-line-of-sight.md` §6.3 cross-check and §11 acceptance 4) now also include the zero shift `|Δθ|·R` from the GE table, at most about 0.15 cm at 300 m. Old files never contained Coriolis corrections, so they are unaffected.

---

## 8. Performance

Benchmarks before (stage A, which is `main` for these paths) and after (F); numbers go in the PR:
1. §6.1 bullet to 2000 m at 0.25 m step
2. the N9 `solveBC` cases
3. a 5-bullet sweep
4. run 1 with `latitudeDeg 45, azimuthDeg 45, includeEotvos: true`
5. the worst `solveBC` inside the bounds: `rangeM 5000, altM 10000, mvMps 1500, measuredDropCm −5000, tempC −50`

| Benchmark | Budget | Expectation |
|---|---|---|
| 1, 2, 3 (Coriolis off) | **Stop if more than 5 % slower** | Two predictable branches and a few multiplies per sample, not per step. Zero interpolation adds two moves per zero-finder step. |
| 4 (Coriolis and Eötvös on) | Report the ratio to run 1. **Stop if more than 1.5×.** | About 50 floating-point operations per step on top of the existing ≈ 4 square roots and 4 table look-ups: estimate +15–30 %. Opt-in only. |
| 5 | **Stop if 1000 ms or more** | Estimate under 100 ms |

---

## 9. Threat model (STRIDE-lite)

**Assets:** the correctness of the corrections a shooter dials (safety), and worker availability. **Trust boundaries:** share URLs and saved prefs (inputs already validated by `validate()` and `url-state.js`); the BC back-calculator's form fields (unvalidated numbers, posted to the worker); imported files (unchanged).

| Threat | Risk | Required mitigation | Test |
|---|---|---|---|
| **D**oS: worker blocked by a huge `solveBC` range or altitude | Low–Medium (a self-inflicted freeze; no remote vector, but a pasted form value is enough) | §2.1 bounds; worst-case budget 5 in §8 | A1, A2 |
| **D**oS: non-termination from the new loop extension | Low | The extension runs only while the at-or-past row is missing, and `vx ≥ 100 ft/s` keeps `x` growing (§2.2). | T1d, L14, C6 |
| Non-finite output (division, NaN) from the new terms | Low | No new divisions in the loop (§2.4.4 uses multiply-adds only); `muzzleHorizFps > 0` (§2.3); interpolation divides by `dx > 0` (§2.5) | C6, L14 |
| Misleading Coriolis (overstated today) | Medium (safety-adjacent, a few cm) | D1–D3 with C1, C3 and C4 | C1–C5 |
| Regression of elevation through zero interpolation | Medium (safety) | Stage E gates: structure, GG-R with an independent zero, tripwire; Z2 | GE, Z2, L18 |
| Inconsistent values between the zero finder, trajectory and `solveBC` objective | Medium | All three use the same RK4 scheme; the interpolation is in the zero finder that all of them share. | Z1, Z2, L16 |
| **I**nformation disclosure (latitude) | — | Unchanged: no network, no new persistence (FEAT-2 T1) | — |

---

## 10. Task split

### 10.1 Backend tasks (branch `claude/eng-accuracy`)

| # | Task | Acceptance |
|---|---|---|
| B1 | Stage A: §2.1 and the `types.ts` comments | GA; A1, A2 |
| B2 | Stage B: §2.2 and the `points` comment | GB; T1a–T1e |
| B3 | Stage C: §2.3; reference `windModel` (§4.1 items 1–2) | GC; W1, L15w; L18 wind with `'ode'` |
| B4 | Stage D: §2.4; reference Coriolis (§4.1 item 3) | GD; C1–C6 |
| B5 | Stage E: §2.5; reference own zero (§4.1 item 4) | GE; Z1, Z2; L18 and L15 with `zero: 'own'` |
| B6 | Stage F: fixture (§4.4 F, §4.6), §5.3 edits, §5.4 re-pins, E-EXT, E-COR (recorded), benchmarks (§8) | Golden loop exact; full suite at 100 %; `npm run knip` clean; the GB–GE tables, the benchmark numbers and the E-COR value in the PR |
| B7 | `README.md` (§6 row 17); `BACKLOG.md`: mark the five stories done | Same PR |

Files: `app/physics/engine.ts`, `app/physics/types.ts`, `tests/physics-engine.test.js`, `tests/physics/los-reference.js`, `tests/physics/*.test.ts` (only if they pin engine numbers), `tests/fixtures/spa1-golden.json`, the §5.4 re-pins, `README.md`, `BACKLOG.md`, root `CHANGELOG.md` (user note: "Coriolis and Eötvös values are smaller and now account for drag; wind drift on uphill and downhill shots is slightly corrected; the last row of a table no longer sometimes runs one step past your maximum range"). **No other `app/` file.**

### 10.2 Frontend tasks

None. Findings F1–F3 (§6) are proposed as separate stories.

### 10.3 Build and merge order

```mermaid
flowchart LR
  C["0. Docs PR: this contract,<br/>ADR 013, dope-wind-sign.md,<br/>s25-12 1.4.0, ELEV 1.3.2"] --> M[(main)]
  M --> RC["RANGE-IMPORT-CAP<br/>(in progress; s25-12 1.4.0)"]
  M --> E["claude/eng-accuracy<br/>commits A→B→C→D→E→F"]
  RC --> W["UX-DOPE-WIND-SIGN<br/>(after the cap PR; touches range-card.js)"]
  E -->|devsecops PASS| M2[(main)]
  W -->|devsecops PASS| M2
```

1. Commit the docs to `main` before the builder starts. Builder worktrees branch from `main`.
2. The engine branch is independent of both UI stories: no shared `app/` files. Merge it alone, after devsecops; no integration branch is needed.
3. UX-DOPE-WIND-SIGN starts after RANGE-IMPORT-CAP merges, because both edit `range-card.js` and `tests/range-card.test.js`.

---

## 11. Acceptance

1. Every test in §5 passes; coverage 100/100/100/100; E2E green.
2. The PR contains the GA–GE results and tables, the benchmarks, E-COR and the T1b count.
3. Manual: default .308, latitude 45, azimuth 90, 1000 m. The Coriolis column reads about 9 cm at 1000 m (16.4 before). With latitude blank, the column stays hidden.
4. Manual: angle +30°, wind 16 km/h from 90°. Wind drift at 1000 m differs from before by about 1–2 %.
5. Manual: default settings, Data tab. The last row is at 1000 m on every run. Change MV a few times to vary the step phase.
6. Manual: BC calculator with range 6000: `Could not converge. Check inputs.` appears at once.

---

## 12. Open questions (resolved 2026-12-05)

| # | Question | Resolution |
|---|---|---|
| **Q1** | Include the sideways Coriolis term from vertical velocity (D2)? Horizontal Coriolis then depends slightly on azimuth: about 0.1 cm in level fire at 1000 m, about ±3 cm at ±30° firing north or south. | **Resolved: Yes.** |
| **Q2** | Sampling rule (D6): stop after the first row **at or past** max range (keeps today's row past max when the step doesn't divide it), or strictly at or below max range (Q7's original wording)? | **Resolved: At or past.** |
| **Q3** | `solveBC` bounds: `rangeM ≤ 5000`, `altM ≤ 10000`, with no UI message beyond the existing "Could not converge"? | **Resolved: Yes.** |
| **Q4** | Old exported files keep their old Coriolis and inclined-wind values (no version bump, no notice)? | **Resolved: Yes**, documented in §7. |
| **Q5** | A one-time in-app notice for the Coriolis change? | **Resolved: No.** Root `CHANGELOG.md` note only: the change is a few cm and is not part of the elevation or wind come-ups. |
