# S25-3: Catalog G5 BCs for all 37 rounds

| | |
|---|---|
| **Contract version** | 1.0.0 |
| **Status** | Proposed. Needs user approval of the constant K = 1.27 (§2.3) before the builder starts. |
| **Owner** | architect |
| **Builder** | ux-frontend (data + build plugin + Jest; no engine change) |
| **Story** | BACKLOG.md S25-3 |
| **Depends on** | S25-2 (PR #226, merged), ADR 011 (`adr-engine-drag-calibration.md`), `engine-drag-calibration.md` 1.1.1 |
| **Wire impact** | None. The app is a pure-browser SPA and nothing crosses a network boundary. |

---

## 1. Problem

The engine already supports G5 (ADR 011 Q1). `resolveDrag()` in
`app/physics/engine.ts` returns `{ model: 'G5', divisor: bullet.ballisticCoefficientG5 }`
when `params.dragModel === 'G5'` and the bullet carries a non-null G5 BC. In
every other case it falls back to G1. None of the 37 catalog rounds has a G5 BC,
and `catalog-projection.cjs` would drop the field even if one did. As a result,
selecting G5 for any built-in round silently runs G1. The MODEL pill then shows
`MODEL: G5 · G1 FALLBACK ×N`.

**Goal:** all 37 rounds carry a defensible, reproducible G5 BC, so a G5 request
for a catalog round resolves to `dragModel === 'G5'`.

**Non-goals:**
- Changing the engine, `resolveDrag()`, the Cd tables, or the custom-bullet limits.
- Deriving G5 at runtime. Values are static data in YAML.
- Re-sourcing the existing G1 or G7 BCs.
- Any UI change. The pill already shows `MODEL: G5` once no result falls back.

---

## 2. Decision

### 2.1 Options considered

| Option | Verdict | Reason |
|---|---|---|
| **(a) Derive G5 from the round's G7 BC with a fixed ratio K** | **Chosen** | The physics identity in §2.2 makes the ratio independent of the bullet. The only approximation is collapsing a Mach-dependent ratio to one constant. K can be computed from the engine's own tables, so it is reproducible and testable. |
| (b) Source from JBM / py-ballisticcalc / manufacturer tables | Rejected | Manufacturers rarely publish G5 BCs. Per-bullet research raises provenance and licensing questions for 37 rows. Each value would need its own citation, and hand-copied values can't be checked by a test. |
| (c) Block G5 for catalog bullets | Rejected | This is the status quo, and the existing FALLBACK pill already discloses it honestly. It doesn't meet the story's goal. |

### 2.2 Physics basis

A Mach-local BC against reference projectile X is

```
BC_X(M) = SD / i_X(M),     i_X(M) = Cd_bullet(M) / Cd_X(M)
```

So for **any** bullet:

```
BC_G5(M) / BC_G7(M) = Cd_G5(M) / Cd_G7(M)
```

The bullet's own `Cd_bullet` and `SD` cancel out. The G5/G7 BC ratio depends
only on the two reference tables and on the Mach band where the single published
BC is meant to hold. This also explains why the brief's "~1.20–1.25 for boattail
spitzers" is not a property of the bullet: the ratio comes entirely from the
reference curves.

### 2.3 Choosing K from the engine's own tables

The ratio is computed from `app/data/physics-tables.yaml` (`g5CdTable`, `g7CdTable`),
at every 0.1 Mach from M 1.5 to M 3.0:

| M | 1.5 | 1.6 | 1.7 | 1.8 | 1.9 | 2.0 | 2.1 | 2.2 | 2.3 | 2.4 | 2.5 | 2.6 | 2.7 | 2.8 | 2.9 | 3.0 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Cd_G5/Cd_G7 | 1.275 | 1.306 | 1.320 | 1.322 | 1.312 | 1.296 | 1.280 | 1.267 | 1.257 | 1.248 | 1.242 | 1.237 | 1.234 | 1.234 | 1.234 | 1.237 |

Mean = **1.269**, which rounds to **K = 1.27**. The spread across the band is 1.234–1.322, so K is within ±4% everywhere in the band.

**Why this band:** the same band reproduces the catalog's existing G1↔G7 relationship.
The mean of Cd_G1/Cd_G7 over M 1.5–3.0 is 2.005. The catalog's own G1/G7 BC
ratios cluster between 1.95 and 2.02 (for example .308 168gr 2.12, 6.5 CM 1.98,
.223 1.96, 6mm CM 1.95). Whatever band the existing G7 values were fitted over,
M 1.5–3.0 matches it to about 1%. Deriving G5 over that same band keeps the three
BC columns mutually consistent.

**Deviation from the brief, for user approval:** the brief suggested K = 1.225
(midpoint of 1.20–1.25). That value sits below every supersonic table ratio from
M 1.5 to M 3.0 (minimum 1.234). It matches only the M 0.7–0.8 subsonic region and
M ≈ 1.2. With K = 1.225, G5 trajectories for catalog rounds would carry about 3.5%
more drag than the G7 trajectory for the same round. That error would come from
the constant, not from the physics. K = 1.27 is the value consistent with the
tables the engine actually integrates.

**The brief's G1 fallback ratio of 0.86 is incorrect.** From the same tables,
Cd_G5/Cd_G1 over M 1.5–3.0 averages **0.633**, with a range of 0.584–0.669.
No round needs a fallback (§3.2), but if one ever does, the ratio is 0.63, not 0.86.
With 0.86, a G5 BC would be larger relative to G1 than the tables allow.

### 2.4 Known limitations (document in YAML, no code action)

- A constant-BC model can't follow the ratio through the transonic region
  (M 1.2 gives 1.117; M 1.0 gives 0.889). G5 and G7 trajectories for the same catalog round
  will match closely while supersonic and diverge below about M 1.2. This is inherent
  to single-BC models and is the same situation as G1 vs G7 today.
- `.22 LR 40gr LRN` is subsonic from the muzzle (335 m/s, M ≈ 0.98) and is a round
  nose, not a boattail. Its G7 value (0.066) was itself derived at the same supersonic
  ratio as the rest of the catalog (G1/G7 = 1.97), so the uniform formula stays
  self-consistent. G5 is still not a physically meaningful model for this round.
  No special case.
- Derived G5 BCs are *equivalent* BCs, not Doppler-measured ones. For a catalog
  round, a G5 run gives essentially the G7 answer integrated on the G5 curve.

---

## 3. Formula

### 3.1 Primary rule (applies to all 37 rounds)

```
ballisticCoefficientG5 = round_half_up(ballisticCoefficientG7 × 1.27, 3)
```

Equivalent JavaScript for the test:
`Math.round(g7 * 1.27 * 1000) / 1000`

**No ties exist.** A G7 BC with 3 decimals is `n/1000`. The product lands
exactly on a 4th-decimal 5 only when `n ≡ 50 (mod 100)`. No catalog G7 BC
matches that (0.050, 0.150, …, 0.550 are absent). Floating-point rounding
therefore can't flip any value, and the JS expression above matches the table
in §3.3 exactly.

### 3.2 Fallback rule (currently unused)

All 37 rounds have a numeric `ballisticCoefficientG7`, and the existing ENH-1
test enforces that. If a future round lacks a G7 BC:

```
ballisticCoefficientG5 = round_half_up(ballisticCoefficient × 0.63, 3)
```

No current row uses this rule. The builder must not apply it in S25-3.

### 3.3 Values (authoritative; the builder copies these verbatim)

| # | id | G1 | G7 | G7 × 1.27 | **G5** | G5/G1 |
|---|---|---|---|---|---|---|
| 1 | `223-rem-55gr` | 0.243 | 0.124 | 0.15748 | **0.157** | 0.646 |
| 2 | `308-win-168gr` | 0.475 | 0.224 | 0.28448 | **0.284** | 0.598 |
| 3 | `3006-150gr` | 0.435 | 0.222 | 0.28194 | **0.282** | 0.648 |
| 4 | `65-creedmoor-140gr` | 0.646 | 0.326 | 0.41402 | **0.414** | 0.641 |
| 5 | `243-win-95gr` | 0.379 | 0.191 | 0.24257 | **0.243** | 0.641 |
| 6 | `270-win-130gr` | 0.480 | 0.245 | 0.31115 | **0.311** | 0.648 |
| 7 | `7mm-rem-mag-160gr` | 0.531 | 0.268 | 0.34036 | **0.340** | 0.640 |
| 8 | `338-lapua-250gr` | 0.587 | 0.295 | 0.37465 | **0.375** | 0.639 |
| 9 | `6mm-creedmoor-108gr` | 0.536 | 0.275 | 0.34925 | **0.349** | 0.651 |
| 10 | `300-win-mag-190gr` | 0.533 | 0.265 | 0.33655 | **0.337** | 0.632 |
| 11 | `17-hmr-17gr` | 0.125 | 0.062 | 0.07874 | **0.079** | 0.632 |
| 12 | `22-lr-40gr` | 0.130 | 0.066 | 0.08382 | **0.084** | 0.646 |
| 13 | `22-250-55gr` | 0.255 | 0.130 | 0.16510 | **0.165** | 0.647 |
| 14 | `243-win-105gr` | 0.530 | 0.270 | 0.34290 | **0.343** | 0.647 |
| 15 | `260-rem-142gr` | 0.626 | 0.307 | 0.38989 | **0.390** | 0.623 |
| 16 | `65x47-lapua-139gr` | 0.612 | 0.300 | 0.38100 | **0.381** | 0.623 |
| 17 | `6-dasher-105gr` | 0.536 | 0.271 | 0.34417 | **0.344** | 0.642 |
| 18 | `6-br-105gr` | 0.536 | 0.271 | 0.34417 | **0.344** | 0.642 |
| 19 | `6xc-115gr` | 0.580 | 0.293 | 0.37211 | **0.372** | 0.641 |
| 20 | `65x47-lapua-130gr` | 0.584 | 0.286 | 0.36322 | **0.363** | 0.622 |
| 21 | `65-prc-143gr` | 0.625 | 0.315 | 0.40005 | **0.400** | 0.640 |
| 22 | `65-284-norma-142gr` | 0.626 | 0.307 | 0.38989 | **0.390** | 0.623 |
| 23 | `7mm-08-140gr` | 0.485 | 0.244 | 0.30988 | **0.310** | 0.639 |
| 24 | `7mm-prc-175gr` | 0.689 | 0.347 | 0.44069 | **0.441** | 0.640 |
| 25 | `7mm-saum-168gr` | 0.659 | 0.332 | 0.42164 | **0.422** | 0.640 |
| 26 | `280-ackley-168gr` | 0.659 | 0.332 | 0.42164 | **0.422** | 0.640 |
| 27 | `300-wsm-180gr` | 0.507 | 0.255 | 0.32385 | **0.324** | 0.639 |
| 28 | `300-prc-212gr` | 0.673 | 0.340 | 0.43180 | **0.432** | 0.642 |
| 29 | `300-norma-mag-230gr` | 0.743 | 0.374 | 0.47498 | **0.475** | 0.639 |
| 30 | `30-nosler-210gr` | 0.730 | 0.368 | 0.46736 | **0.467** | 0.640 |
| 31 | `338-federal-185gr` | 0.397 | 0.202 | 0.25654 | **0.257** | 0.647 |
| 32 | `338-win-mag-225gr` | 0.550 | 0.277 | 0.35179 | **0.352** | 0.640 |
| 33 | `338-norma-mag-300gr` | 0.768 | 0.387 | 0.49149 | **0.491** | 0.639 |
| 34 | `375-hh-300gr` | 0.390 | 0.199 | 0.25273 | **0.253** | 0.649 |
| 35 | `375-cheytac-352gr` | 1.050 | 0.530 | 0.67310 | **0.673** | 0.641 |
| 36 | `416-barrett-400gr` | 1.050 | 0.530 | 0.67310 | **0.673** | 0.641 |
| 37 | `50-bmg-750gr-amax` | 1.050 | 0.530 | 0.67310 | **0.673** | 0.641 |

### 3.4 Constraint verification

- **G5 < G1 for every round.** G5/G1 = 1.27 / (G1/G7). The smallest catalog
  G1/G7 ratio is 1.949 (`6mm-creedmoor-108gr`), so G5/G1 ≤ 0.652 < 1. The
  observed range is 0.598–0.651 (table column), which matches the 0.633 Cd_G5/Cd_G1
  table mean from §2.3. That agreement is an independent cross-check. The
  constraint would only break if a round had G1/G7 < 1.27, which is far outside
  physical bullets.
- **G5 > G7 for every round.** Holds by construction (K > 1). The test asserts
  it as an ordering guard: G7 < G5 < G1.
- **G5 ≤ 1.2** (`CUSTOM_BULLET_LIMITS.ballisticCoefficientG5.max`). The maximum is
  0.673 (rows 35–37). This matters because MV-truing and BC-truing copy a catalog
  round's G5 BC into a custom bullet (`truedBulletFields` in `app/tools.js`).
  The minimum is 0.079 (`17-hmr-17gr`), which is ≥ 0.01, the custom minimum.
- **V4 stability guard** (engine-drag-calibration 1.1.1). The stiffness term
  scales with `maxCd / divisor`. For the worst case, `17-hmr-17gr`, G5 gives
  0.4406/0.079 = 5.58 and G7 gives 0.4043/0.062 = 6.52. That round already
  passes in G7, so G5 is strictly less stiff and can't trip the guard.

---

## 4. Interface changes

### 4.1 `app/data/bullets.yaml`

**(1)** Add this comment block immediately above the top-level `app:` key, verbatim:

```yaml
# ballisticCoefficientG5 (S25-3, contracts/s25-3-g5-bc-derivation.md):
#   DERIVED, not manufacturer-published. G5 = round(G7 × 1.27, 3).
#   K = 1.27 is the mean of Cd_G5/Cd_G7 over Mach 1.5–3.0 from physics-tables.yaml;
#   BC_G5/BC_G7 = Cd_G5/Cd_G7 is bullet-independent. Edit G7 → recompute G5.
#   Fallback if a round lacks G7: G5 = round(G1 × 0.63, 3).
```

**(2)** In each of the 37 entries, add one line **directly after**
`ballisticCoefficientG7:`, at the same indentation:

```yaml
      ballisticCoefficientG7: 0.224
      ballisticCoefficientG5: 0.284
```

- The values come from §3.3, written with exactly 3 decimals, including trailing
  zeros (`0.340`, `0.400`, `0.390`, `0.310`). YAML parses them as numbers.
- No per-line comment.
- No other line in the file changes: not `ballisticCoefficient`, the existing G1/G7
  trailing comments, order, or ids.

### 4.2 `catalog-projection.cjs`

Add `ballisticCoefficientG5` to both the destructuring parameter and the returned
object, directly after `ballisticCoefficientG7`. Update the JSDoc from "the 9
runtime fields" to "the 10 runtime fields". The field passes through unchanged.
There is no default, coercion or derivation. Missing in YAML means `undefined`,
and the test (§5) makes that a failure.

Resulting projected shape (order is informational; keys are what matter):

```
{ id, name, bulletWeightGrams, muzzleVelocityMps, ballisticCoefficient,
  ballisticCoefficientG7, ballisticCoefficientG5, bulletDiameterMm,
  muzzleEnergyJoules, hexColor }
```

### 4.3 `virtual:bullet-catalog` (`bulletCatalogPlugin` in `vite.config.mjs`)

**No code change.** The plugin emits `JSON.stringify(projectBulletCatalog(...))`,
so once §4.2 lands it emits `ballisticCoefficientG5` for all 37 rounds.
Confirm this in the build by checking that the emitted chunk contains
`"ballisticCoefficientG5":0.284` for `308-win-168gr`. That check is manual and
not a CI assertion.

### 4.4 `tests/__mocks__/bullet-catalog.js`

This mock mirrors the projection, so add `ballisticCoefficientG5` after
`ballisticCoefficientG7` on each of its 10 entries, with the §3.3 values for
rows 1–10. No other change.

### 4.5 Unchanged (the builder must not edit)

- `app/physics/engine.ts`, `engine-async.ts`, `types.ts`: `Bullet.ballisticCoefficientG5?`
  already exists, and `resolveDrag` and `simulationCacheKey` already handle it.
- `app/custom-bullets.js` limits, `app/tools.js`, `app/charts.js` (pill logic), `app/io.js`.
- `app/data/physics-tables.yaml`.
- `tests/fixtures/spa1-golden.json` (see §6).

---

## 5. Tests

### 5.1 `tests/bullet-catalog.test.js` (required)

1. Add `'ballisticCoefficientG5'` to `REQUIRED_FIELDS`. Rename the "9 runtime
   fields" test title to "10 runtime fields". The existing key-set and
   `toBe(source[field])` assertions then cover pass-through and presence.
2. New test, titled `S25-3: all 37 rounds have numeric ballisticCoefficientG5 with G7 < G5 < G1 and ≤ 1.2`.
   For every projected entry:
   - `typeof entry.ballisticCoefficientG5 === 'number'` and `Number.isFinite(...)`
   - `> 0`
   - `< entry.ballisticCoefficient` (G1)
   - `> entry.ballisticCoefficientG7`
   - `<= 1.2`. Import `CUSTOM_BULLET_LIMITS` from `app/custom-bullets.js` and use
     `CUSTOM_BULLET_LIMITS.ballisticCoefficientG5.max` rather than a literal, so
     the two stay coupled. If that import is impractical under the test's CJS
     `require`, use the literal `1.2` with a comment that points to
     `custom-bullets.js:18`.
   - `>= 0.01` (the custom minimum, same source)
3. New test, titled `S25-3: ballisticCoefficientG5 equals round(G7 × 1.27, 3) for every round`.
   Declare `const G5_FROM_G7 = 1.27;` in the test file. Assert
   `entry.ballisticCoefficientG5 === Math.round(entry.ballisticCoefficientG7 * G5_FROM_G7 * 1000) / 1000`
   with `toBe`, not `toBeCloseTo`. §3.1 shows there are no rounding ties. This
   test locks the derivation, catches typos in hand-entered values, and fails if
   someone edits a G7 without recomputing G5.
4. New test, titled `S25-3: G5 drag on every catalog round resolves to G5 (no G1 fallback)`.
   Require `simulate` from `../app/physics/engine.ts`, the way
   `tests/physics-engine.test.js` does. For each projected entry, call
   `simulate(entry, { zeroRangeMeters: 100, maxRangeMeters: 300, stepMeters: 100, windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, dragModel: 'G5' })`
   and assert `result.dragModel === 'G5'`. Use whatever minimal-params object the
   engine requires. Copy the required keys from `BASE_PARAMS` in
   `tests/physics-engine.test.js`, and keep the range short so 37 runs stay fast.
   This covers the story criterion "Selecting G5 drag for a catalog round produces
   `result.dragModel === 'G5'`".

The existing ENH-1 test (G7 present and `< G1`) stays as it is. It also guards the
§3.2 precondition.

### 5.2 E2E (`tests/e2e/app.e2e.test.js`, required for the "MODEL: G5" criterion)

Add one test to the `drag model switching` describe block. Select `#dragModel = G5`,
**wait for the simulation to finish** (`waitForResults(1)` or the equivalent
completion signal used elsewhere in the file), then assert that
`#modelStatus` `textContent === 'MODEL: G5'` and that `title === ''`. Waiting for
completion is the point of this test. The existing test asserts the pill right
after the change event, before results arrive. Without this story, that wait
would expose `MODEL: G5 · G1 FALLBACK ×1`. Afterwards, reset to G1 so later
describes see the default.

### 5.3 Coverage

No new branches in app code. `catalog-projection.cjs` stays a single expression.
Coverage must remain 100/100/100/100.

---

## 6. Golden fixture (`tests/fixtures/spa1-golden.json`)

**No update. The file must stay byte-identical.**

- Every golden case embeds its own inline `bullet` object, and
  `tests/physics-engine.test.js` iterates `golden.cases` without reading the
  catalog. Catalog data changes can't reach it.
- The case `308-win-168gr condA G5` already carries an inline
  `"ballisticCoefficientG5": 0.3` and is unaffected.
- The case `308-win-168gr condA G5-fallback` deliberately omits G5 to lock the
  engine's fallback path. It must not be "fixed" by adding a G5 BC. It tests the
  engine, not the catalog.
- `N13` in `tests/physics-engine.test.js` (G5 fallback with `A011_BULLET`) is
  inline too and stays unchanged.

If any golden assertion fails after this change, something outside §4 was edited.
Treat that as a BLOCK, not a reason to re-baseline.

---

## 7. Behaviour changes (user-visible)

| Before | After |
|---|---|
| G5 + any catalog round → engine runs G1. Pill shows `MODEL: G5 · G1 FALLBACK ×N`. | G5 + catalog round → engine runs the G5 Cd table. Pill shows `MODEL: G5`. |
| G5 trajectories for catalog rounds were identical to G1. | G5 trajectories for catalog rounds now closely track G7 while supersonic (by construction, §2.4). |
| MV-trued and BC-trued copies of catalog rounds had a blank G5 BC. | Trued copies inherit the derived G5 BC (`truedBulletFields`). It's within custom limits. |
| BC truing in G5 mode on a catalog round already bisected over `ballisticCoefficientG5` (S25-2). | Unchanged. The starting bullet now has a G5 value, but the solver overwrites it anyway. |

G1 and G7 results for every round are unchanged. Profiles, URL state and exports
are unaffected because they don't store catalog BCs. `io.js` export already
lists `ballisticCoefficientG5`, so exported catalog-derived bullets now include it.

---

## 8. Threat model (STRIDE-lite)

| | |
|---|---|
| **Asset** | Integrity of the ballistic data shown to shooters. A wrong BC produces a wrong drop, which leads to a miss or a wounded animal. |
| **Trust boundary** | None new. The data is first-party, build-time and static. No user input, network or storage path is added. |
| **T: Tampering / data error** | Hand-entered values could be mistyped, or G7 edited without recomputing G5. **Mitigation:** the §5.1 test 3 equality lock, plus the YAML header comment. |
| **I: Misleading information** | Users may assume G5 values are published. **Mitigation:** the YAML header marks them DERIVED. Any UI disclosure is an open question (Q2). |
| **D: Denial of service** | The new BCs could trip the V4 stability guard. **Mitigation:** §3.4 shows the G5 stiffness for every round is below the G7 stiffness for the same round, which already passes. §5.1 test 4 runs all 37 rounds. |
| **S / R / E** | Not applicable. There is no identity, privilege or repudiation surface. |

devsecops: this is a data-only change. Review against §5.1 tests 2–4 and §6.

---

## 9. Task list

### Frontend tasks (ux-frontend)

| # | Task | Acceptance |
|---|---|---|
| F1 | Add the YAML header comment and 37 `ballisticCoefficientG5` lines (§4.1) | The diff adds only those 37 lines plus the comment block. Values match §3.3 exactly. |
| F2 | Project `ballisticCoefficientG5` in `catalog-projection.cjs` (§4.2) | 10 fields are emitted, and the JSDoc says 10. |
| F3 | Add G5 to the 10 entries of `tests/__mocks__/bullet-catalog.js` (§4.4) | Values match §3.3 rows 1–10. |
| F4 | Jest tests §5.1 items 1–4 | All pass. Changing any one YAML G5 value by 0.001 makes test 3 fail. |
| F5 | E2E test §5.2 | Pill is `MODEL: G5` with an empty title after the G5 simulation completes. |
| F6 | Verify the golden fixture is unchanged (§6) and coverage is 100/100/100/100 | `git diff main -- tests/fixtures/spa1-golden.json` is empty. |
| F7 | Mark S25-3 done in BACKLOG.md in the same PR. Add a root `CHANGELOG.md` line. | Per repo convention. |

### Backend tasks

None. There is no backend (SPA-3).

---

## 10. Open questions for the user

1. **Q1: approve K = 1.27, not the brief's 1.225** (§2.3). 1.27 is the value
   consistent with the engine's own Cd tables. 1.225 would bias G5 drag about
   3.5% high for every catalog round.
2. **Q2: UI disclosure.** Should the bullet spec line or a tooltip say that
   catalog G5 BCs are derived? This contract puts the disclosure only in the YAML.
   Saying it in the UI would be a separate small story.
3. **Q3: `.22 LR`** (§2.4). Should it keep a uniformly derived G5, as this contract
   specifies, or be left without a G5 BC so it falls back to G1 visibly? Leaving it
   out would break the story's "all 37" criterion.
