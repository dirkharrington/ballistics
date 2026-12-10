/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const {
  moaToRadians,
  sigmaLinearM,
  FRHP_CROSSOVER_C,
  frhpProbability,
  frhpCrossoverRangeM,
  buildFrhpRows,
  FRHP_TARGET_BOUNDS,
  FRHP_DISPERSION_BOUNDS,
  validateFrhpInputs,
} = require('../app/frhp.js');

// ─────────────────────────────────────────────────────────────────────────────
// FRHP_CROSSOVER_C constants (Variant B)
// ─────────────────────────────────────────────────────────────────────────────
describe('FRHP_CROSSOVER_C', () => {
  test('95 constant equals sqrt(-ln(0.05))', () => {
    expect(FRHP_CROSSOVER_C[95]).toBeCloseTo(Math.sqrt(-Math.log(0.05)), 12);
  });

  test('50 constant equals sqrt(-ln(0.5))', () => {
    expect(FRHP_CROSSOVER_C[50]).toBeCloseTo(Math.sqrt(-Math.log(0.5)), 12);
  });

  test('constants are frozen', () => {
    expect(Object.isFrozen(FRHP_CROSSOVER_C)).toBe(true);
  });

  test('exact 95 value', () => {
    expect(FRHP_CROSSOVER_C[95]).toBe(1.7308183826022854);
  });

  test('exact 50 value', () => {
    expect(FRHP_CROSSOVER_C[50]).toBe(0.8325546111576977);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// moaToRadians
// ─────────────────────────────────────────────────────────────────────────────
describe('moaToRadians', () => {
  test('1 MOA converts to 2.908882086657216e-4 rad', () => {
    expect(moaToRadians(1)).toBeCloseTo(2.908882086657216e-4, 15);
  });

  test('60 MOA converts to Math.PI / 180 (1 degree)', () => {
    expect(moaToRadians(60)).toBeCloseTo(Math.PI / 180, 15);
  });

  test('0 MOA returns 0', () => {
    expect(moaToRadians(0)).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// sigmaLinearM
// ─────────────────────────────────────────────────────────────────────────────
describe('sigmaLinearM', () => {
  test('100 m at 1 MOA ≈ 0.0290888217 m', () => {
    expect(sigmaLinearM(100, 1)).toBeCloseTo(0.0290888217, 9);
  });

  test('91.44 m at 1 MOA / 0.0254 ≈ 1.04720 (100 yd = 1.047 in check)', () => {
    expect(sigmaLinearM(91.44, 1) / 0.0254).toBeCloseTo(1.04720, 4);
  });

  test('0 m returns 0', () => {
    expect(sigmaLinearM(0, 1)).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// frhpProbability — edge cases
// ─────────────────────────────────────────────────────────────────────────────
describe('frhpProbability — edge cases', () => {
  test('range 0 returns 1', () => {
    expect(frhpProbability(0, 25, 1)).toBe(1);
  });

  test('range -5 returns 1', () => {
    expect(frhpProbability(-5, 25, 1)).toBe(1);
  });

  test('target 0 returns 0', () => {
    expect(frhpProbability(100, 0, 1)).toBe(0);
  });

  test('target negative returns 0', () => {
    expect(frhpProbability(100, -5, 1)).toBe(0);
  });

  test('dispersion 0 returns 1', () => {
    expect(frhpProbability(100, 25, 0)).toBe(1);
  });

  test('NaN rangeM returns NaN', () => {
    expect(Number.isNaN(frhpProbability(NaN, 25, 1))).toBe(true);
  });

  test('Infinity rangeM returns NaN', () => {
    expect(Number.isNaN(frhpProbability(Infinity, 25, 1))).toBe(true);
  });

  test('NaN targetDiameterCm returns NaN', () => {
    expect(Number.isNaN(frhpProbability(100, NaN, 1))).toBe(true);
  });

  test('Infinity targetDiameterCm returns NaN', () => {
    expect(Number.isNaN(frhpProbability(100, Infinity, 1))).toBe(true);
  });

  test('NaN dispersionMoa returns NaN', () => {
    expect(Number.isNaN(frhpProbability(100, 25, NaN))).toBe(true);
  });

  test('Infinity dispersionMoa returns NaN', () => {
    expect(Number.isNaN(frhpProbability(100, 25, Infinity))).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// frhpProbability — factor-of-2 guards (Variant B)
// R1 = 0.125 / tan(π/10800) ≈ 429.718 m; at R1, σ(R1) = r_target → x = 1/√2
// p = 1 - exp(-0.5) = 0.3934693
// ─────────────────────────────────────────────────────────────────────────────
describe('frhpProbability — factor-of-2 guards (Variant B)', () => {
  const R1 = 0.125 / Math.tan(Math.PI / 10800);  // σ(R1) = r_target for 25cm/1MOA

  test('p at R1 equals 1 − exp(−0.5) ≈ 0.3934693', () => {
    const expected = 1 - Math.exp(-0.5);
    expect(frhpProbability(R1, 25, 1)).toBeCloseTo(expected, 12);
  });

  test('p at R1/2 (x=√2, x²=2) = 1 − exp(−2) ≈ 0.8647', () => {
    // x = r/(√2 * σ(R1/2)) = r/(√2 * (R1/2)*tan) = 2r/(√2 * R1*tan) = √2
    // p = 1 - exp(-2)
    const expected = 1 - Math.exp(-2);
    expect(frhpProbability(R1 / 2, 25, 1)).toBeCloseTo(expected, 12);
  });

  test('scale invariance: frhpProbability(2R, 50cm, 1MOA) === frhpProbability(R, 25cm, 1MOA)', () => {
    const R = 300;
    expect(frhpProbability(2 * R, 50, 1)).toBeCloseTo(frhpProbability(R, 25, 1), 12);
  });

  test('scale invariance: half-dispersion ≈ double-range (within loose tan tolerance)', () => {
    const R = 300;
    expect(frhpProbability(2 * R, 25, 0.5)).toBeCloseTo(frhpProbability(R, 25, 1), 7);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// frhpProbability — Variant B vectors (§7.1)
// target 25 cm, 1 MOA, metric
// ─────────────────────────────────────────────────────────────────────────────
describe('frhpProbability — Variant B fixed vectors', () => {
  test('p at 100 m is > 0.9999', () => {
    expect(frhpProbability(100, 25, 1)).toBeGreaterThan(0.9999);
  });

  test('p at 200 m ≈ 0.900562', () => {
    expect(frhpProbability(200, 25, 1)).toBeCloseTo(0.900562, 4);
  });

  test('p at 300 m ≈ 0.641518', () => {
    expect(frhpProbability(300, 25, 1)).toBeCloseTo(0.641518, 4);
  });

  test('p at 400 m ≈ 0.438451', () => {
    expect(frhpProbability(400, 25, 1)).toBeCloseTo(0.438451, 4);
  });

  test('p at 500 m ≈ 0.308793', () => {
    expect(frhpProbability(500, 25, 1)).toBeCloseTo(0.308793, 4);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// frhpCrossoverRangeM — Variant B crossovers
// ─────────────────────────────────────────────────────────────────────────────
describe('frhpCrossoverRangeM', () => {
  test('R95 ≈ 175.56 m (Variant B, 25 cm, 1 MOA)', () => {
    expect(frhpCrossoverRangeM(95, 25, 1)).toBeCloseTo(175.56, 1);
  });

  test('R50 ≈ 364.97 m (Variant B, 25 cm, 1 MOA)', () => {
    expect(frhpCrossoverRangeM(50, 25, 1)).toBeCloseTo(364.97, 1);
  });

  test('round-trip: frhpProbability(R95, 25, 1) ≈ 0.95', () => {
    const R95 = frhpCrossoverRangeM(95, 25, 1);
    expect(frhpProbability(R95, 25, 1)).toBeCloseTo(0.95, 12);
  });

  test('round-trip: frhpProbability(R50, 25, 1) ≈ 0.5', () => {
    const R50 = frhpCrossoverRangeM(50, 25, 1);
    expect(frhpProbability(R50, 25, 1)).toBeCloseTo(0.5, 12);
  });

  test('round-trip: (c=10, m=0.5)', () => {
    const R95 = frhpCrossoverRangeM(95, 10, 0.5);
    expect(frhpProbability(R95, 10, 0.5)).toBeCloseTo(0.95, 12);
  });

  test('round-trip: (c=250, m=10)', () => {
    const R95 = frhpCrossoverRangeM(95, 250, 10);
    expect(frhpProbability(R95, 250, 10)).toBeCloseTo(0.95, 12);
  });

  test('level 90 throws RangeError', () => {
    expect(() => frhpCrossoverRangeM(90, 25, 1)).toThrow(RangeError);
  });

  test('inherited Object key "constructor" throws RangeError', () => {
    expect(() => frhpCrossoverRangeM('constructor', 25, 1)).toThrow(RangeError);
  });

  test('dispersion 0 returns Infinity', () => {
    expect(frhpCrossoverRangeM(95, 25, 0)).toBe(Infinity);
  });

  test('dispersion negative returns Infinity', () => {
    expect(frhpCrossoverRangeM(50, 25, -1)).toBe(Infinity);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// buildFrhpRows
// ─────────────────────────────────────────────────────────────────────────────
describe('buildFrhpRows', () => {
  // Helper: build points from 0 to maxRange in steps
  function makePoints(maxRange, step = 100) {
    const pts = [];
    for (let r = 0; r <= maxRange; r += step) {
      pts.push({ rangeMeters: r });
    }
    return pts;
  }

  test('points 0–1000 step 100, zero 100: 10 rows, row at 100 has isZero, no 0-m row', () => {
    const rows = buildFrhpRows(makePoints(1000), 100, 25, 1);
    expect(rows.length).toBe(10);
    expect(rows.some(r => r.rangeM === 0)).toBe(false);
    const zeroRow = rows.find(r => r.isZero);
    expect(zeroRow).toBeDefined();
    expect(zeroRow.rangeM).toBeCloseTo(100, 6);
  });

  test('zero 150: 11 rows, inserted row at 150 isZero, p ≈ correct Variant B value', () => {
    const rows = buildFrhpRows(makePoints(1000), 150, 25, 1);
    expect(rows.length).toBe(11);
    const zeroRow = rows.find(r => r.isZero);
    expect(zeroRow).toBeDefined();
    expect(zeroRow.rangeM).toBeCloseTo(150, 6);
    // Variant B at 150 m: σ=150*tan(π/10800), x=0.125/(√2*σ), p=1-exp(-x²)
    // x≈2.0264, p≈0.9835
    expect(zeroRow.p).toBeCloseTo(frhpProbability(150, 25, 1), 12);
    expect(zeroRow.p).toBeGreaterThan(0.98);
  });

  test('zero undefined: no isZero row', () => {
    const rows = buildFrhpRows(makePoints(1000), undefined, 25, 1);
    expect(rows.every(r => !r.isZero)).toBe(true);
  });

  test('zero 0: no isZero row', () => {
    const rows = buildFrhpRows(makePoints(1000), 0, 25, 1);
    expect(rows.every(r => !r.isZero)).toBe(true);
  });

  test('rows are sorted ascending by rangeM', () => {
    const rows = buildFrhpRows(makePoints(1000), 150, 25, 1);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].rangeM).toBeGreaterThan(rows[i - 1].rangeM);
    }
  });

  test('p values are computed correctly', () => {
    const rows = buildFrhpRows([{ rangeMeters: 200 }], NaN, 25, 1);
    expect(rows[0].p).toBeCloseTo(0.900562, 4);
  });

  test('a point within 1e-6 of zeroRangeM is marked isZero without inserting extra row', () => {
    const rows = buildFrhpRows([
      { rangeMeters: 100 + 5e-7 },
      { rangeMeters: 500 },
    ], 100, 25, 1);
    expect(rows.length).toBe(2);
    expect(rows[0].isZero).toBe(true);
  });

  test('empty points array with valid zero inserts the zero row', () => {
    const rows = buildFrhpRows([], 100, 25, 1);
    expect(rows.length).toBe(1);
    expect(rows[0].isZero).toBe(true);
    expect(rows[0].rangeM).toBe(100);
  });

  test('empty points array with no zero returns empty rows', () => {
    expect(buildFrhpRows([], NaN, 25, 1)).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FRHP_TARGET_BOUNDS / FRHP_DISPERSION_BOUNDS
// ─────────────────────────────────────────────────────────────────────────────
describe('FRHP bounds constants', () => {
  test('metric target bounds: min 2.5, max 250', () => {
    expect(FRHP_TARGET_BOUNDS.metric.min).toBe(2.5);
    expect(FRHP_TARGET_BOUNDS.metric.max).toBe(250);
  });

  test('imperial target bounds: min 1, max 100', () => {
    expect(FRHP_TARGET_BOUNDS.imperial.min).toBe(1);
    expect(FRHP_TARGET_BOUNDS.imperial.max).toBe(100);
  });

  test('dispersion bounds: min 0.1, max 10', () => {
    expect(FRHP_DISPERSION_BOUNDS.min).toBe(0.1);
    expect(FRHP_DISPERSION_BOUNDS.max).toBe(10);
  });

  test('FRHP_TARGET_BOUNDS is frozen', () => {
    expect(Object.isFrozen(FRHP_TARGET_BOUNDS)).toBe(true);
  });

  test('FRHP_DISPERSION_BOUNDS is frozen', () => {
    expect(Object.isFrozen(FRHP_DISPERSION_BOUNDS)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// validateFrhpInputs
// ─────────────────────────────────────────────────────────────────────────────
describe('validateFrhpInputs', () => {
  test('valid metric bounds pass: 2.5 and 250', () => {
    expect(validateFrhpInputs('2.5', '1', 'metric').ok).toBe(true);
    expect(validateFrhpInputs('250', '1', 'metric').ok).toBe(true);
  });

  test('valid metric with dispersion 0.1 and 10', () => {
    expect(validateFrhpInputs('25', '0.1', 'metric').ok).toBe(true);
    expect(validateFrhpInputs('25', '10', 'metric').ok).toBe(true);
  });

  test('valid imperial bounds pass: 1 and 100', () => {
    expect(validateFrhpInputs('1', '1', 'imperial').ok).toBe(true);
    expect(validateFrhpInputs('100', '1', 'imperial').ok).toBe(true);
  });

  test('empty target returns target error (metric)', () => {
    const r = validateFrhpInputs('', '1', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
    expect(r.error).toBe('Target diameter must be between 2.5 and 250 cm.');
  });

  test('non-numeric target returns target error', () => {
    const r = validateFrhpInputs('abc', '1', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
  });

  test('target 2.4 fails metric (below min)', () => {
    const r = validateFrhpInputs('2.4', '1', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
    expect(r.error).toBe('Target diameter must be between 2.5 and 250 cm.');
  });

  test('target 251 fails metric (above max)', () => {
    const r = validateFrhpInputs('251', '1', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
  });

  test('target 0.9 fails imperial (below min)', () => {
    const r = validateFrhpInputs('0.9', '1', 'imperial');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
    expect(r.error).toBe('Target diameter must be between 1 and 100 in.');
  });

  test('target 101 fails imperial (above max)', () => {
    const r = validateFrhpInputs('101', '1', 'imperial');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('target');
    expect(r.error).toBe('Target diameter must be between 1 and 100 in.');
  });

  test('dispersion 0.09 fails (below min)', () => {
    const r = validateFrhpInputs('25', '0.09', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('dispersion');
    expect(r.error).toBe('Dispersion must be between 0.1 and 10 MOA.');
  });

  test('dispersion 10.1 fails (above max)', () => {
    const r = validateFrhpInputs('25', '10.1', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('dispersion');
  });

  test('empty dispersion fails', () => {
    const r = validateFrhpInputs('25', '', 'metric');
    expect(r.ok).toBe(false);
    expect(r.field).toBe('dispersion');
  });

  test('when both are bad, field is target', () => {
    const r = validateFrhpInputs('', '', 'metric');
    expect(r.field).toBe('target');
  });

  test('target checked before dispersion (target error returned first)', () => {
    const r = validateFrhpInputs('999', '999', 'metric');
    expect(r.field).toBe('target');
  });
});
