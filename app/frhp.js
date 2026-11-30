/**
 * First-round hit probability (FRHP) — Variant B (circular Gaussian / Rayleigh).
 *
 * Contract: s25-14-frhp-card.md, §1–§2, §7.1.
 * Formula:  P = 1 − exp(−x²),  x = r_target_m / (√2 · σ_linear_m).
 * Crossovers: c_p = √(−ln(1 − p)).
 */

// ── Bounds (exported so ballistics.js UNIT_INPUT_CONFIG and tests can reference them) ──
export const FRHP_TARGET_BOUNDS = Object.freeze({
  metric:   { min: 2.5,  max: 250 },
  imperial: { min: 1,    max: 100 },
});

export const FRHP_DISPERSION_BOUNDS = Object.freeze({ min: 0.1, max: 10 });

// ── Crossover constants for Variant B ──
// c_p = √(−ln(1 − p))
//   95%: √(−ln(0.05)) = √2.9957… = 1.7308183826022854
//   50%: √(−ln(0.5))  = √0.6931… = 0.8325546111576977
export const FRHP_CROSSOVER_C = Object.freeze({
  95: 1.7308183826022854,
  50: 0.8325546111576977,
});

// ── MOA → radians ──────────────────────────────────────────────────────────────
/**
 * Convert MOA to radians.
 * 1 MOA = π / 10800 rad (exact).
 * @param {number} moa
 * @returns {number}
 */
export function moaToRadians(moa) {
  return moa * Math.PI / 10800;
}

// ── Angular → linear dispersion ───────────────────────────────────────────────
/**
 * 1-sigma linear dispersion at a given range.
 * σ = range_m × tan(θ_rad).
 * @param {number} rangeM         metres
 * @param {number} dispersionMoa  1σ dispersion in MOA
 * @returns {number} metres
 */
export function sigmaLinearM(rangeM, dispersionMoa) {
  return rangeM * Math.tan(moaToRadians(dispersionMoa));
}

// ── Hit probability (Variant B — Rayleigh CDF) ────────────────────────────────
/**
 * Probability of a first-round hit on a circular target using the Rayleigh CDF.
 * P = 1 − exp(−x²),  x = r_target_m / (√2 · σ_linear_m).
 *
 * Edge-case order (from contract §2.3):
 *   1. Any arg non-finite → NaN
 *   2. targetDiameterCm ≤ 0 → 0
 *   3. rangeM ≤ 0 or dispersionMoa ≤ 0 → 1  (σ = 0, every shot hits)
 *   4. otherwise compute
 *
 * @param {number} rangeM            metres
 * @param {number} targetDiameterCm  target diameter in centimetres
 * @param {number} dispersionMoa     1σ dispersion in MOA
 * @returns {number} probability in [0, 1]
 */
export function frhpProbability(rangeM, targetDiameterCm, dispersionMoa) {
  if (!Number.isFinite(rangeM) || !Number.isFinite(targetDiameterCm) || !Number.isFinite(dispersionMoa)) {
    return NaN;
  }
  if (targetDiameterCm <= 0) return 0;
  if (rangeM <= 0 || dispersionMoa <= 0) return 1;

  const rTargetM    = targetDiameterCm / 100 / 2;
  const sigmaM      = sigmaLinearM(rangeM, dispersionMoa);
  const x           = rTargetM / (Math.SQRT2 * sigmaM);
  return 1 - Math.exp(-(x * x));
}

// ── Crossover range (analytic) ─────────────────────────────────────────────────
/**
 * Range at which FRHP equals `level`% (95 or 50).
 * R_p = r_target_m / (√2 · c_p · tan(θ_rad))
 *
 * @param {95|50} level             target probability level
 * @param {number} targetDiameterCm centimetres
 * @param {number} dispersionMoa    1σ MOA
 * @returns {number} metres; Infinity when dispersionMoa ≤ 0
 * @throws {RangeError} for any level other than 95 or 50
 */
export function frhpCrossoverRangeM(level, targetDiameterCm, dispersionMoa) {
  if (!Object.hasOwn(FRHP_CROSSOVER_C, level)) {
    throw new RangeError(`frhpCrossoverRangeM: level must be 95 or 50, got ${level}`);
  }
  const c = FRHP_CROSSOVER_C[level];
  if (dispersionMoa <= 0) return Infinity;
  const rTargetM = targetDiameterCm / 100 / 2;
  return rTargetM / (Math.SQRT2 * c * Math.tan(moaToRadians(dispersionMoa)));
}

// ── Per-range row builder ──────────────────────────────────────────────────────
/**
 * Build an array of { rangeM, p, isZero } for the per-range table.
 *
 * Rules (§7.1):
 * - Only points with rangeMeters > 0.
 * - If zeroRangeM is finite and > 0:
 *   - A point within 1e-6 m of zeroRangeM is marked isZero: true.
 *   - Otherwise an extra row is inserted at zeroRangeM with isZero: true.
 * - Sorted ascending by rangeM.
 *
 * @param {object[]} points           trajectory points with rangeMeters
 * @param {number}   zeroRangeM       zero range in metres (may be NaN / 0)
 * @param {number}   targetDiameterCm
 * @param {number}   dispersionMoa
 * @returns {{ rangeM: number, p: number, isZero: boolean }[]}
 */
export function buildFrhpRows(points, zeroRangeM, targetDiameterCm, dispersionMoa) {
  const hasZero = Number.isFinite(zeroRangeM) && zeroRangeM > 0;
  let zeroMatched = false;

  const rows = points
    .filter(pt => pt.rangeMeters > 0)
    .map(pt => {
      const isZero = hasZero && Math.abs(pt.rangeMeters - zeroRangeM) <= 1e-6;
      if (isZero) zeroMatched = true;
      return {
        rangeM: pt.rangeMeters,
        p: frhpProbability(pt.rangeMeters, targetDiameterCm, dispersionMoa),
        isZero,
      };
    });

  if (hasZero && !zeroMatched) {
    rows.push({
      rangeM: zeroRangeM,
      p: frhpProbability(zeroRangeM, targetDiameterCm, dispersionMoa),
      isZero: true,
    });
  }

  rows.sort((a, b) => a.rangeM - b.rangeM);
  return rows;
}

// ── Input validation ───────────────────────────────────────────────────────────
/**
 * Validate the FRHP form inputs.
 * Checks target before dispersion; returns the first failure.
 *
 * @param {string} targetRaw     raw string from #frhpTargetCm
 * @param {string} dispersionRaw raw string from #frhpDispersionMoa
 * @param {'metric'|'imperial'} unitSystem
 * @returns {{ ok: true } | { ok: false, field: 'target'|'dispersion', error: string }}
 */
export function validateFrhpInputs(targetRaw, dispersionRaw, unitSystem) {
  const sys = unitSystem === 'imperial' ? 'imperial' : 'metric';
  const bounds = FRHP_TARGET_BOUNDS[sys];

  const targetNum = targetRaw === '' || targetRaw == null ? NaN : Number(targetRaw);
  if (!Number.isFinite(targetNum) || targetNum < bounds.min || targetNum > bounds.max) {
    const errMetric   = `Target diameter must be between 2.5 and 250 cm.`;
    const errImperial = `Target diameter must be between 1 and 100 in.`;
    return {
      ok: false,
      field: 'target',
      error: sys === 'imperial' ? errImperial : errMetric,
    };
  }

  const dispNum = dispersionRaw === '' || dispersionRaw == null ? NaN : Number(dispersionRaw);
  if (!Number.isFinite(dispNum) || dispNum < FRHP_DISPERSION_BOUNDS.min || dispNum > FRHP_DISPERSION_BOUNDS.max) {
    return {
      ok: false,
      field: 'dispersion',
      error: `Dispersion must be between 0.1 and 10 MOA.`,
    };
  }

  return { ok: true };
}
