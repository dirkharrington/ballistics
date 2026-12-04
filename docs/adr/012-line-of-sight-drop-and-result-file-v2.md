# ADR 012: Line-of-sight drop from the engine, and versioned result files

Date: 2026-11-30
Status: **Proposed** (pending user review of Q1–Q5 in the contract)
Deciders: Architect, user
Related stories: ELEV-1 (engine), ELEV-2 (files and UI)
Contract: [`contracts/elevation-line-of-sight.md`](../../contracts/elevation-line-of-sight.md)
Amends: `contracts/spa1-ts-engine.md` §4.2/§4.5 and `contracts/engine-drag-calibration.md` §6 (both describe a bore-line `dropCm`)

## Context

The engine reports `dropCm` relative to the bore line. Every consumer (DOPE card, Data table, charts, MPBR, truing, exports, the unmerged range card) treats it as the path relative to the line of sight. The live app therefore tells shooters to dial about 2–4 MOA too much elevation, and the truing tools solve for MV and BC values that are too flat. Shooting-angle handling also moves the zero to `zero × cos φ` and reports horizontal distances.

Users hold exported JSON files from three eras: before the wind-direction fix (PR #247), after it, and (after this change) line-of-sight files. The files carry no version, so a reader cannot tell them apart.

## Options considered

1. **Change the meaning of `dropCm` in the engine** (line of sight, perpendicular to it), fix the incline model in the same place, and version the result files.
2. **Add a new `pathCm` field** and keep `dropCm` bore-relative. Every consumer has to switch fields, the packed worker buffer grows, and a missed consumer stays wrong without any visible failure.
3. **Convert in the UI** with a shared helper. The zero angle isn't in the output, so the helper must infer it from sampled points, and 15 call sites must remember to use it.

For the file format:
- **A.** Top-level envelope `{ version, results }`. Old cached app versions could no longer open new files.
- **B.** Per-result `exportVersion` field. Old importers ignore it, and the values it marks are already right for them.

## Decision

Option 1 with file format B:
- `dropCm` is the path relative to the line of sight; `maxOrdinateCm` is the line-of-sight peak, tracked per integration step.
- The rifle is zeroed on level ground. Inclined shots are integrated in the line-of-sight frame with gravity split into along-path and cross-path parts, and `rangeMeters` is the slant distance.
- Every exported result carries `exportVersion: 2`. Imported results carry a `provenance` object (`elevation`, `wind`: `verified | corrected | unverified`).
- Files without a version are corrected automatically only under exact rules. Anything else is withheld from display (`–`, or `±` for wind of unknown direction), never guessed.

## Consequences

- Every elevation number in the app, the exports and the golden fixture changes.
- Amended 2026-12-01: the user also chose to fix the engine's first-order position update in the same story (contract 1.3.0 §2.2a), so every other field shifts slightly too. Bit-identity is replaced by a two-stage verification. Stage 1, the frame change on the old integrator, was bit-identical in level fire. Stage 2, the integrator, is checked against an independent full-RK4 reference.
- Previously trued custom bullets become visibly wrong under the corrected engine. They can't be fixed automatically (the observation was never stored), so a one-time notice lists them.
- Old printed DOPE cards are wrong. The same notice tells returning users to discard them.
- Readers of exported JSON outside this app must read `exportVersion`. Files without it are bore-relative.
- `solveBC` and the truing tools now need a range beyond the zero.
- Reversal is expensive: files written as v2 would need a v3 to change meaning again. That cost is accepted, because the line of sight is the convention every ballistic tool and every printed card uses.
