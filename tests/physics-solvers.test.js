/** @jest-environment node */
'use strict';

const {
  simulate,
  TrajectoryInputError,
  compileDragTable,
  findBracket,
  airDensityRatio,
  stationAirDensityRatio,
  findZeroAngleFps,
  integrateTrajectoryFps,
  referenceDragTable,
  soundSpeedFps,
  sectionalDensityLbIn2,
  resolveDrag,
  CD_TO_RETARD,
  STABILITY_LIMIT,
  ZERO_ANGLE_MIN,
  ZERO_ANGLE_MAX,
  evalDropCmAtRange,
} = require('../app/physics/engine.ts');
const { losReference, referenceMisses } = require('./physics/los-reference.js');
const { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE } = require('./__mocks__/physics-tables.js');
// Build fps-keyed reference tables for use with compileDragTable / findBracket
const _ss15 = soundSpeedFps(15);
const G1_TABLE = referenceDragTable('G1', _ss15);
const G5_TABLE = referenceDragTable('G5', _ss15);
const G7_TABLE = referenceDragTable('G7', _ss15);

const golden = require('./fixtures/spa1-golden.json');

const BASE_BULLET = {
  id: '308-win-168gr', name: '.308 Win', caliber: '.308',
  bulletWeightGrams: 10.89, muzzleVelocityMps: 807, ballisticCoefficient: 0.475,
  bulletDiameterMm: 7.82, muzzleEnergyJoules: 3552,
};
const BASE_PARAMS = {
  zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 100,
  windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
};
const _integrateWithExtras = integrateTrajectoryFps;
const B308 = { ...BASE_BULLET };
const COND_A = {
  zeroRangeMeters: 100, maxRangeMeters: 1000, stepMeters: 25,
  windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
};
function expectValidationError(bullet, params, field, constraint) {
  let caught;
  try { simulate(bullet, params); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(TrajectoryInputError);
  expect(caught).toBeInstanceOf(RangeError);
  expect(caught.name).toBe('TrajectoryInputError');
  expect(caught.field).toBe(field);
  expect(caught.message).toBe(`${field} must be ${constraint}`);
}
function interpolateAtRange(points, rangeM, key) {
  const i = points.findIndex(p => p.rangeMeters >= rangeM);
  expect(i).toBeGreaterThan(0);
  const a = points[i - 1];
  const b = points[i];
  const frac = (rangeM - a.rangeMeters) / (b.rangeMeters - a.rangeMeters);
  return a[key] + frac * (b[key] - a[key]);
}

// ─────────────────────────────────────────────────────────────────────────────
// PERF-15: Compiled Float64Array drag lookup & zero-alloc RK4 hot loop
// ─────────────────────────────────────────────────────────────────────────────
describe('PERF-15: compileDragTable and findBracket', () => {
  test('compileDragTable builds Float64Arrays and deltas across G1, G7, and edge tables', () => {
    for (const table of [G1_TABLE, G7_TABLE, [[100, 0.1], [200, 0.2]], [[100, 0.1], [200, 0.3], [300, 0.2]]]) {
      const ct = compileDragTable(table);
      expect(ct.last).toBe(table.length - 1);
      expect(ct.v).toBeInstanceOf(Float64Array);
      expect(ct.f).toBeInstanceOf(Float64Array);
      expect(ct.dv).toBeInstanceOf(Float64Array);
      expect(ct.df).toBeInstanceOf(Float64Array);
      for (let i = 0; i < table.length; i++) {
        expect(ct.v[i]).toBe(table[i][0]);
        expect(ct.f[i]).toBe(table[i][1]);
        if (i > 0) {
          expect(ct.dv[i]).toBe(table[i][0] - table[i - 1][0]);
          expect(ct.df[i]).toBe(table[i][1] - table[i - 1][1]);
        }
      }
    }
  });

  test('findBracket clamps at low/high ends and tracks brackets across decreasing, increasing, and breakpoint speeds', () => {
    function refBracket(v, ct) {
      if (v <= ct.v[0]) return 1;
      if (v >= ct.v[ct.last]) return ct.last;
      for (let i = 1; i <= ct.last; i++) {
        if (v <= ct.v[i]) return i;
      }
    }

    for (const table of [G1_TABLE, G7_TABLE, [[100, 0.1], [200, 0.2]], [[100, 0.1], [200, 0.3], [300, 0.2]]]) {
      const ct = compileDragTable(table);
      expect(findBracket(-100, ct, ct.last)).toBe(1);
      expect(findBracket(0, ct, ct.last)).toBe(1);
      expect(findBracket(ct.v[0], ct, ct.last)).toBe(1);
      expect(findBracket(ct.v[ct.last], ct, 1)).toBe(ct.last);
      expect(findBracket(99999, ct, 1)).toBe(ct.last);

      // Decreasing sweep (normal flight)
      let idx = ct.last;
      let prevIdx = ct.last;
      for (let v = 4500; v >= -10; v -= 37) {
        const speed = Math.max(0, v);
        idx = findBracket(speed, ct, idx);
        expect(idx).toBeLessThanOrEqual(prevIdx);
        expect(idx).toBe(refBracket(speed, ct));
        prevIdx = idx;
      }

      // Increasing sweep (e.g. downhill acceleration or upward stage)
      idx = 1;
      prevIdx = 1;
      for (let v = 0; v <= 4200; v += 73) {
        idx = findBracket(v, ct, idx);
        expect(idx).toBeGreaterThanOrEqual(prevIdx);
        expect(idx).toBe(refBracket(v, ct));
        prevIdx = idx;
      }

      // Breakpoints, ±ε, and midpoints from both bracket ends
      const eps = Number.EPSILON;
      for (let i = 0; i < table.length; i++) {
        const v = table[i][0];
        const samples = [v, v - eps * v, v + eps * v];
        if (i + 1 < table.length) samples.push((v + table[i + 1][0]) / 2);
        for (const s of samples) {
          expect(findBracket(s, ct, 1)).toBe(refBracket(s, ct));
          expect(findBracket(s, ct, ct.last)).toBe(refBracket(s, ct));
        }
      }
    }
  });

  test('custom table compilation caches per DragTable reference without error', () => {
    const customTable = [[0, 0.12], [1125, 0.2], [3500, 0.09]];
    const r1 = findZeroAngleFps(2600, 0.45, 1.0, 300, 0.125, customTable);
    const r2 = findZeroAngleFps(2600, 0.45, 1.0, 300, 0.125, customTable);
    expect(r1).toBe(r2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PERF-16: Fast safeguarded secant/bisection zero-angle solver
// ─────────────────────────────────────────────────────────────────────────────
describe('PERF-16: findZeroAngleFps safeguarded secant solver', () => {
  test('agrees with 64-pass bisection across a broad parameter sweep', () => {
    // Mirror §3.3: k = Cd*(CD_TO_RETARD*rho/bc)*v; ax = -vx*k; ay = -vy*k - 32.174
    // Uses vx < 50 stop (§3.4), fps G1 table at 15 °C, bracket [-0.05, 0.5]
    function refBisection(mvFps, bc, rho, zeroFt, sightHtFt) {
      const CD_TO_RETARD = 2.08551e-4;
      const kDrag = CD_TO_RETARD * rho / bc;
      function refInterpolateDrag(v, table) {
        v = Math.abs(v);
        if (v <= table[0][0]) return table[0][1];
        const last = table.length - 1;
        if (v >= table[last][0]) return table[last][1];
        for (let j = 1; j <= last; j++) {
          if (v <= table[j][0]) {
            const t = (v - table[j - 1][0]) / (table[j][0] - table[j - 1][0]);
            return table[j - 1][1] + t * (table[j][1] - table[j - 1][1]);
          }
        }
        return Number.NaN;
      }

      let lo = -0.05, hi = 0.5;
      for (let i = 0; i < 64; i++) {
        const mid = (lo + hi) / 2;
        let vx = mvFps * Math.cos(mid), vy = mvFps * Math.sin(mid), x = 0, y = 0;
        let prevX = 0, prevY = 0;
        while (x < zeroFt) {
          const v1 = Math.sqrt(vx * vx + vy * vy);
          if (vx < 50) break;
          prevX = x;
          prevY = y;
          const k1 = refInterpolateDrag(v1, G1_TABLE) * kDrag * v1;
          const ax1 = -vx * k1, ay1 = -vy * k1 - 32.174;
          const vx2 = vx + 0.00025 * ax1, vy2 = vy + 0.00025 * ay1;
          const v2 = Math.sqrt(vx2 * vx2 + vy2 * vy2);
          const k2 = refInterpolateDrag(v2, G1_TABLE) * kDrag * v2;
          const ax2 = -vx2 * k2, ay2 = -vy2 * k2 - 32.174;
          const vx3 = vx + 0.00025 * ax2, vy3 = vy + 0.00025 * ay2;
          const v3 = Math.sqrt(vx3 * vx3 + vy3 * vy3);
          const k3 = refInterpolateDrag(v3, G1_TABLE) * kDrag * v3;
          const ax3 = -vx3 * k3, ay3 = -vy3 * k3 - 32.174;
          const vx4 = vx + 0.0005 * ax3, vy4 = vy + 0.0005 * ay3;
          const v4 = Math.sqrt(vx4 * vx4 + vy4 * vy4);
          const k4 = refInterpolateDrag(v4, G1_TABLE) * kDrag * v4;
          const ax4 = -vx4 * k4, ay4 = -vy4 * k4 - 32.174;
          x += (0.0005 / 6) * (vx + 2 * vx2 + 2 * vx3 + vx4);   // pre-update vx, vy (§2.2a)
          y += (0.0005 / 6) * (vy + 2 * vy2 + 2 * vy3 + vy4);
          vx += (0.0005 / 6) * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
          vy += (0.0005 / 6) * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
        }
        const yAtZero = x >= zeroFt
          ? prevY + ((zeroFt - prevX) / (x - prevX)) * (y - prevY)
          : Number.NEGATIVE_INFINITY;
        if (yAtZero < sightHtFt) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }

    const cases = [
      [2650, 0.475, 1.0,  328.084, 0.125],
      [3200, 0.243, 0.85, 656.168, 0.125],
      [2950, 0.587, 1.05, 984.252, 0.0],
      [1050, 0.150, 1.0,  164.042, 0.25],
      [2650, 0.475, 1.0, 3280.84,  0.125],
    ];
    for (const [mv, bc, rho, zFt, sh] of cases) {
      const fast = findZeroAngleFps(mv, bc, rho, zFt, sh, G1_TABLE);
      const ref  = refBisection(mv, bc, rho, zFt, sh);
      expect(Math.abs(fast - ref)).toBeLessThan(1e-9);
    }
  });

  test('returns NaN when no root exists in bracket; returns real root in (0.05, 0.5) when above old +0.05 boundary', () => {
    // Very negative sightHtFt: bullet is always above sight at any angle in [-0.05, 0.5] → no bracket → NaN
    expect(findZeroAngleFps(2650, 0.475, 1.0, 328, -50, G1_TABLE)).toBeNaN();
    // Large positive sightHtFt: root now lies between 0.05 and 0.5 (widened bracket)
    const result = findZeroAngleFps(2650, 0.475, 1.0, 328, 50, G1_TABLE);
    expect(Number.isFinite(result)).toBe(true);
    expect(result).toBeGreaterThan(0.05);
    expect(result).toBeLessThan(0.5);
  });

  test('terminates via bracket tolerance (hi - lo <= 1e-13) across a discrete DT_S step jump', () => {
    // Ultra-slow bullet stops via vel < 50 on low angles while crossing zeroFt on higher angles,
    // creating a sharp step discontinuity where |fMid| never lands <= 1e-9.
    const angle = findZeroAngleFps(55, 0.02, 1.0, 0.03, 0.0, G1_TABLE);
    expect(Number.isFinite(angle)).toBe(true);
    expect(angle).toBeGreaterThanOrEqual(-0.05);
    expect(angle).toBeLessThanOrEqual(0.05);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// L16: frame check for pinned solveBC results (contracts/elevation-line-of-sight.md §9.1)
// ─────────────────────────────────────────────────────────────────────────────

/** Line-of-sight path (cm) at query.rangeM for `bc`, under solveBC's 100 m zero and 38.1 mm sight. */
function solveBcPathCm({ weightG, mvMps, rangeM, altM, tempC }, bc) {
  const { points } = simulate(
    { ...BASE_BULLET, bulletWeightGrams: weightG, muzzleVelocityMps: mvMps, ballisticCoefficient: bc },
    { zeroRangeMeters: 100, maxRangeMeters: rangeM, stepMeters: 1, windSpeedKph: 0,
      altitudeMeters: altM, temperatureC: tempC, sightHeightMm: 38.1, dragModel: 'G1' });
  return interpolateAtRange(points, rangeM, 'dropCm');
}

/** Interior root: the measurement lies between the paths of the neighbouring 4-dp BC values. */
function expectInteriorRoot(query, bc) {
  const below = solveBcPathCm(query, bc - 0.0001);
  const above = solveBcPathCm(query, bc + 0.0001);
  expect(query.measuredDropCm).toBeGreaterThanOrEqual(Math.min(below, above) - 0.1);
  expect(query.measuredDropCm).toBeLessThanOrEqual(Math.max(below, above) + 0.1);
}

/** Lower clamp: the first feasible BC (0.001·2ⁿ), and even there the path is above the measurement. */
function expectLowerClamp(query, bc) {
  const doublings = Math.log2(bc / 0.001);
  expect(doublings).toBeCloseTo(Math.round(doublings), 9);
  expect(solveBcPathCm(query, bc)).toBeGreaterThanOrEqual(query.measuredDropCm);
}

/** Upper clamp: even at BC 1.5 the path is below the measurement. */
function expectUpperClamp(query, bc) {
  expect(bc).toBe(1.5);
  expect(solveBcPathCm(query, 1.5)).toBeLessThanOrEqual(query.measuredDropCm);
}

/** Sea level, 15 °C solveBC input. */
const bcQuery = (weightG, mvMps, measuredDropCm, rangeM) =>
  ({ weightG, mvMps, measuredDropCm, rangeM, altM: 0, tempC: 15 });

// ─────────────────────────────────────────────────────────────────────────────
// PERF-17: Worker-side G1 BC back-calculator (solveBC)
// ─────────────────────────────────────────────────────────────────────────────
describe('PERF-17: solveBC', () => {
  const { solveBC } = require('../app/physics/engine.ts');

  test('recovers G1 BC monotonically and matches simulated drop to 4 decimal places', () => {
    const resLow  = simulate({ ...BASE_BULLET, ballisticCoefficient: 0.15 }, {
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, dragModel: 'G1',
    });
    const resHigh = simulate({ ...BASE_BULLET, ballisticCoefficient: 0.50 }, {
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, dragModel: 'G1',
    });
    const ptLow  = resLow.points.find(p => Math.abs(p.rangeMeters - 500) < 1);
    const ptHigh = resHigh.points.find(p => Math.abs(p.rangeMeters - 500) < 1);

    const bcLow = solveBC({
      weightG: BASE_BULLET.bulletWeightGrams,
      mvMps: BASE_BULLET.muzzleVelocityMps,
      measuredDropCm: ptLow.dropCm,
      rangeM: ptLow.rangeMeters,
      altM: 0,
      tempC: 15,
    });
    const bcHigh = solveBC({
      weightG: BASE_BULLET.bulletWeightGrams,
      mvMps: BASE_BULLET.muzzleVelocityMps,
      measuredDropCm: ptHigh.dropCm,
      rangeM: ptHigh.rangeMeters,
      altM: 0,
      tempC: 15,
    });
    expect(bcLow).not.toBeNull();
    expect(bcHigh).not.toBeNull();
    expect(bcLow).toBeGreaterThanOrEqual(0.001);
    expect(bcHigh).toBeLessThanOrEqual(1.5);
    expect(bcHigh).toBeGreaterThan(bcLow);
    expect(Math.abs(bcLow - 0.15)).toBeLessThan(0.005);
    expect(Math.abs(bcHigh - 0.50)).toBeLessThan(0.005);
    // 4-decimal rounding check
    expect(Math.round(bcLow * 10000) / 10000).toBe(bcLow);
  });

  test('returns null for invalid inputs or projectile that drops below MIN_VEL_FPS before rangeM', () => {
    expect(solveBC({ weightG: 0, mvMps: 800, measuredDropCm: -40, rangeM: 500, altM: 0, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10, mvMps: -1, measuredDropCm: -40, rangeM: 500, altM: 0, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10, mvMps: 800, measuredDropCm: NaN, rangeM: 500, altM: 0, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10, mvMps: 800, measuredDropCm: -40, rangeM: 0, altM: 0, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10, mvMps: 800, measuredDropCm: -40, rangeM: 500, altM: -5, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10, mvMps: 800, measuredDropCm: -40, rangeM: 500, altM: 0, tempC: 99 })).toBeNull();
    // Very slow velocity stalls (< MIN_VEL_FPS) before reaching rangeM → evalDropCmAtRange returns null
    expect(solveBC({ weightG: 10, mvMps: 20, measuredDropCm: -40, rangeM: 500, altM: 0, tempC: 15 })).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PERF-30: Warm-bracket findZeroAngleFps, safeguarded secant solveBC & hoisted RK4
// ─────────────────────────────────────────────────────────────────────────────
describe('PERF-30: warm-bracket findZeroAngleFps, safeguarded secant solveBC & hoisted RK4', () => {
  const { solveBC } = require('../app/physics/engine.ts');

  test('findZeroAngleFps warm hint hits tight bracket and falls back cleanly when out of bracket', () => {
    const mvFps = 807 * 3.28084;
    const rho = 1.0;
    const zeroFt = 100 * 3.28084;
    const sightHtFt = 38.1 / 25.4 / 12;
    const unhinted = findZeroAngleFps(mvFps, 0.475, rho, zeroFt, sightHtFt, G1_TABLE);

    // Exact hint short-circuits at f0, plus warm-bracket hit
    expect(findZeroAngleFps(mvFps, 0.475, rho, zeroFt, sightHtFt, G1_TABLE, unhinted)).toBe(unhinted);
    const hintedHit = findZeroAngleFps(mvFps, 0.475, rho, zeroFt, sightHtFt, G1_TABLE, unhinted + 0.0005);
    expect(Math.abs(hintedHit - unhinted)).toBeLessThan(1e-12);

    // Hint too high (fLo >= 0) → falls back to [-0.05, 0.05]
    const hintedHigh = findZeroAngleFps(mvFps, 0.475, rho, zeroFt, sightHtFt, G1_TABLE, 0.04);
    expect(Math.abs(hintedHigh - unhinted)).toBeLessThan(1e-12);

    // Hint too low (fHi < 0) → falls back to [-0.05, 0.05]
    const hintedLow = findZeroAngleFps(mvFps, 0.475, rho, zeroFt, sightHtFt, G1_TABLE, -0.04);
    expect(Math.abs(hintedLow - unhinted)).toBeLessThan(1e-12);

    // Hint near clamping edges: sightHt=-50 is unzeroable → NaN; sightHt=+50 has real root in (0.05, 0.5)
    expect(findZeroAngleFps(mvFps, 0.475, rho, zeroFt, -50, G1_TABLE, -0.05)).toBeNaN();
    const root50 = findZeroAngleFps(mvFps, 0.475, rho, zeroFt, 50, G1_TABLE, 0.3);
    expect(Number.isFinite(root50)).toBe(true);
    expect(root50).toBeGreaterThan(0.05);
    expect(root50).toBeLessThan(0.5);
  });

  test('solveBC solves a very steep drop to an interior root; returns 1.5 when drop is too flat', () => {
    // -5000 cm at 500 m is just reachable above the first feasible BC
    const steep = bcQuery(10.89, 807, -5000, 500);
    expect(solveBC(steep)).toBe(0.0337);
    expectInteriorRoot(steep, 0.0337);
    // Very flat drop (-50 cm at 500m) needs very high BC → 1.5
    const flat = bcQuery(10.89, 807, -50, 500);
    expectUpperClamp(flat, solveBC(flat));
  });

  test('solveBC solves interior roots across 500m and 1000m (secant + bisection fallback) to 4 decimal places', () => {
    for (const [drop, range, bc] of [
      [-312.6, 500, 0.236],
      [-1473.2, 1000, 0.4342],
      [-2276.9, 1000, 0.2858],
    ]) {
      const query = bcQuery(10.89, 807.7, drop, range);
      expect(solveBC(query)).toBe(bc);
      expectInteriorRoot(query, bc);
    }
  });

  test('hoisted dragAt handles sub-vMin, super-vMax, and upward bracket advance across all RK4 paths', () => {
    // v <= vMin in evalHeightAtZero and integrateTrajectoryFps via custom table starting at Mach 0.5 (562.5 fps)
    const highMinTable = [
      { mach: 0.5, cd: 0.25 },
      { mach: 1.0, cd: 0.30 },
      { mach: 2.5, cd: 0.20 },
    ];
    const subVMinRes = simulate(
      { ...BASE_BULLET, muzzleVelocityMps: 160 }, // ~525 fps < 562.5 fps
      { ...BASE_PARAMS, zeroRangeMeters: 50, maxRangeMeters: 100, stepMeters: 50, customDragTable: highMinTable },
    );
    expect(subVMinRes.points.length).toBeGreaterThan(0);

    // v >= vMax in evalHeightAtZero, integrateTrajectoryFps, and evalDropCmAtRange (> 4000 fps)
    const fastRes = simulate(
      { ...BASE_BULLET, muzzleVelocityMps: 1300 }, // ~4265 fps > 4000 fps
      { ...BASE_PARAMS, maxRangeMeters: 200, stepMeters: 100 },
    );
    expect(fastRes.points.length).toBeGreaterThan(0);
    const fastBc = solveBC({ weightG: 10.89, mvMps: 1300, measuredDropCm: -60, rangeM: 500, altM: 0, tempC: 15 });
    expect(fastBc).toBeGreaterThanOrEqual(0.001);
    expect(fastBc).toBeLessThanOrEqual(1.5);

    // Upward bracket advance (v > vArr[idx]) in evalDropCmAtRange: at 121.9 m/s even BC 1.5 drops
    // more than 50 cm by 150 m, so the result is the upper clamp
    const slowQuery = bcQuery(10, 121.9, -50, 150);
    expectUpperClamp(slowQuery, solveBC(slowQuery));

    // v >= vMax (G1 table max is Mach 5.0 ≈ 5580 fps at 15°C) in evalDropCmAtRange: 2000 m/s = 6562 fps exceeds table
    const hypersonicBc = solveBC({ weightG: 10.89, mvMps: 2000, measuredDropCm: -60, rangeM: 500, altM: 0, tempC: 15 });
    expect(hypersonicBc).toBeGreaterThanOrEqual(0.001);
    expect(hypersonicBc).toBeLessThanOrEqual(1.5);

    // solveBC early exit: no feasible BC drops as much as 100 m at 150 m, so the lower clamp
    const steepQuery = bcQuery(10.89, 807, -10000, 150);
    const earlyExitBc = solveBC(steepQuery);
    expect(earlyExitBc).toBe(0.016);
    expectLowerClamp(steepQuery, earlyExitBc);

    // Low-MV long-range query where probe BC=0.35 stalls infeasible while higher BC=1.2 reaches target
    const longRes = simulate(
      { id: 'lr', name: 'LR', bulletWeightGrams: 16.2, muzzleVelocityMps: 600, ballisticCoefficient: 1.2, bulletDiameterMm: 8.59, muzzleEnergyJoules: 2916 },
      { zeroRangeMeters: 100, maxRangeMeters: 5000, stepMeters: 500, windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1' },
    );
    const pt5000 = longRes.points.find(p => Math.abs(p.rangeMeters - 5000) < 5);
    expect(solveBC(bcQuery(16.2, 600, pt5000.dropCm, pt5000.rangeMeters))).toBeCloseTo(1.2, 2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ENH-2: stationAirDensityRatio, pressureHpa, humidityPercent, and Eotvos
// ─────────────────────────────────────────────────────────────────────────────
describe('ENH-2: stationAirDensityRatio', () => {
  test('matches airDensityRatio verbatim when both pressureHpa and humidityPercent are null/undefined', () => {
    expect(stationAirDensityRatio(0, 59)).toBe(airDensityRatio(0, 59));
    expect(stationAirDensityRatio(5000, 80, undefined, undefined)).toBe(airDensityRatio(5000, 80));
    expect(stationAirDensityRatio(5000, 80, null, null)).toBe(airDensityRatio(5000, 80));
  });

  test('returns ~1.0 at ICAO sea-level standard dry air (1013.25 hPa, 0% RH, 59°F)', () => {
    expect(stationAirDensityRatio(0, 59, 1013.25, 0)).toBeCloseTo(1.0, 5);
  });

  test('higher station pressure increases density; lower pressure decreases density', () => {
    const low  = stationAirDensityRatio(0, 59, 850, null);
    const std  = stationAirDensityRatio(0, 59, 1013.25, null);
    const high = stationAirDensityRatio(0, 59, 1080, null);
    expect(low).toBeLessThan(std);
    expect(high).toBeGreaterThan(std);
  });

  test('higher humidity reduces air density when pressure is omitted or fixed', () => {
    const dryAlt = stationAirDensityRatio(3000, 86, null, 0);
    const humidAlt = stationAirDensityRatio(3000, 86, null, 100);
    expect(humidAlt).toBeLessThan(dryAlt);

    const dryFixed = stationAirDensityRatio(0, 95, 1013.25, 0);
    const humidFixed = stationAirDensityRatio(0, 95, 1013.25, 100);
    expect(humidFixed).toBeLessThan(dryFixed);
  });

  test('clamps vapor pressure to 99% of station pressure at extreme hot/low-pressure conditions', () => {
    const ratio = stationAirDensityRatio(0, 140, 500, 100);
    expect(Number.isFinite(ratio)).toBe(true);
    expect(ratio).toBeGreaterThan(0);
  });
});

describe('ENH-2: validation for pressureHpa, humidityPercent, and includeEotvos', () => {
  test('pressureHpa validation rejects out-of-range / non-finite and accepts [500, 1100]', () => {
    const c = 'a finite number between 500 and 1100';
    for (const bad of [499.99, 1100.01, NaN, Infinity, '1013']) {
      expectValidationError(B308, { ...COND_A, pressureHpa: bad }, 'pressureHpa', c);
    }
    expect(() => simulate(B308, { ...COND_A, pressureHpa: 500 })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, pressureHpa: 1100 })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, pressureHpa: null })).not.toThrow();
  });

  test('humidityPercent validation rejects out-of-range / non-finite and accepts [0, 100]', () => {
    const c = 'a finite number between 0 and 100';
    for (const bad of [-0.01, 100.01, NaN, Infinity, '50']) {
      expectValidationError(B308, { ...COND_A, humidityPercent: bad }, 'humidityPercent', c);
    }
    expect(() => simulate(B308, { ...COND_A, humidityPercent: 0 })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, humidityPercent: 100 })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, humidityPercent: null })).not.toThrow();
  });

  test('includeEotvos validation rejects non-booleans and accepts booleans / null / undefined', () => {
    const c = 'a boolean';
    for (const bad of ['true', 1, 0, {}]) {
      expectValidationError(B308, { ...COND_A, includeEotvos: bad }, 'includeEotvos', c);
    }
    expect(() => simulate(B308, { ...COND_A, includeEotvos: true })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, includeEotvos: false })).not.toThrow();
    expect(() => simulate(B308, { ...COND_A, includeEotvos: null })).not.toThrow();
  });
});

describe('ENH-2: station pressure & humidity effects in simulate()', () => {
  const DRAG_BULLET = { ...B308, ballisticCoefficient: 0.3 };
  const LONG_COND   = { ...COND_A, maxRangeMeters: 2000, stepMeters: 100 };
  // compare at the same range: a run may or may not emit one extra sample past maxRange
  const at2000 = r => r.points.find(p => Math.abs(p.rangeMeters - 2000) < 1);

  test('lower station pressure yields flatter trajectory, higher downrange velocity, and higher density altitude', () => {
    const highPress = simulate(DRAG_BULLET, { ...LONG_COND, pressureHpa: 1050, humidityPercent: 0 });
    const stdPress  = simulate(B308,        { ...COND_A,    pressureHpa: 1013.25, humidityPercent: 0 });
    const lowPress  = simulate(DRAG_BULLET, { ...LONG_COND, pressureHpa: 850, humidityPercent: 0 });

    expect(at2000(lowPress).velocityMps).toBeGreaterThan(at2000(highPress).velocityMps);
    expect(at2000(lowPress).dropCm).toBeGreaterThan(at2000(highPress).dropCm);

    expect(stdPress.densityAltitudeMeters).toBe(0);
    expect(lowPress.densityAltitudeMeters).toBeGreaterThan(1000);
    expect(highPress.densityAltitudeMeters).toBeLessThan(0);
  });

  test('high humidity yields lower air density, higher retained velocity, and higher density altitude', () => {
    const dry   = simulate(DRAG_BULLET, { ...LONG_COND, temperatureC: 35, pressureHpa: 1013.25, humidityPercent: 0 });
    const humid = simulate(DRAG_BULLET, { ...LONG_COND, temperatureC: 35, pressureHpa: 1013.25, humidityPercent: 100 });
    expect(at2000(humid).velocityMps).toBeGreaterThan(at2000(dry).velocityMps);
    expect(humid.densityAltitudeMeters).toBeGreaterThan(dry.densityAltitudeMeters);
  });

  test('densityAltitudeMeters falls back to existing ISA formula when pressureHpa and humidityPercent are null', () => {
    const omitted = simulate(B308, { ...COND_A, altitudeMeters: 1500, temperatureC: 35 });
    const nulls   = simulate(B308, { ...COND_A, altitudeMeters: 1500, temperatureC: 35, pressureHpa: null, humidityPercent: null });
    expect(nulls.densityAltitudeMeters).toBe(2577);
    expect(nulls.points).toEqual(omitted.points);
  });
});

describe('ENH-2: opt-in Eotvos vertical Coriolis (coriolisVerticalCm)', () => {
  test('key is omitted unless includeEotvos === true and both latitudeDeg and azimuthDeg are set', () => {
    for (const params of [
      { ...COND_A, latitudeDeg: 45, azimuthDeg: 90 },
      { ...COND_A, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: false },
      { ...COND_A, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: null },
      { ...COND_A, azimuthDeg: 90, includeEotvos: true },
      { ...COND_A, latitudeDeg: 45, includeEotvos: true },
      { ...COND_A, latitudeDeg: null, azimuthDeg: 90, includeEotvos: true },
      { ...COND_A, latitudeDeg: 45, azimuthDeg: null, includeEotvos: true },
    ]) {
      const res = simulate(B308, params);
      res.points.forEach(p => expect('coriolisVerticalCm' in p).toBe(false));
    }
  });

  test('firing East gives positive coriolisVerticalCm; West gives negative; North/South give 0', () => {
    const east  = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 90,  includeEotvos: true });
    const west  = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 270, includeEotvos: true });
    const north = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 0,   includeEotvos: true });
    const south = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 180, includeEotvos: true });

    expect(Object.is(east.points[0].coriolisVerticalCm, 0)).toBe(true);
    const lastEast = east.points[east.points.length - 1];
    const lastWest = west.points[west.points.length - 1];
    expect(lastEast.coriolisVerticalCm).toBeGreaterThan(0);
    expect(lastWest.coriolisVerticalCm).toBeLessThan(0);
    expect(Math.abs(lastEast.coriolisVerticalCm + lastWest.coriolisVerticalCm)).toBeLessThanOrEqual(0.1);

    north.points.forEach(p => expect(Object.is(p.coriolisVerticalCm, 0)).toBe(true));
    south.points.forEach(p => expect(Object.is(p.coriolisVerticalCm, 0)).toBe(true));

    // Satisfies the Eotvos bracket at every point (replaced Ω cos λ sin az v₀ t² per ENG-CORIOLIS)
    const K = 7.2921e-5 * Math.cos(Math.PI / 4) * Math.sin(Math.PI / 2);
    east.points.forEach(p => {
      if (p.rangeMeters === 0) return;
      const lo = K * p.rangeMeters * p.rangeMeters / B308.muzzleVelocityMps * 100 - 0.06;
      const hi = K * p.rangeMeters * p.timeOfFlightSec * 100 + 0.06;
      expect(p.coriolisVerticalCm).toBeGreaterThanOrEqual(lo);
      expect(p.coriolisVerticalCm).toBeLessThanOrEqual(hi);
    });
  });

  test('equator East maximizes Eotvos while horizontal Coriolis is 0; poles give 0 Eotvos', () => {
    const eqEast = simulate(B308, { ...COND_A, latitudeDeg: 0, azimuthDeg: 90, includeEotvos: true });
    const lastEq = eqEast.points[eqEast.points.length - 1];
    expect(Object.is(lastEq.coriolisDeflectionCm, 0)).toBe(true);
    expect(lastEq.coriolisVerticalCm).toBeGreaterThan(0);

    const poleEast = simulate(B308, { ...COND_A, latitudeDeg: 90, azimuthDeg: 90, includeEotvos: true });
    poleEast.points.forEach(p => expect(Object.is(p.coriolisVerticalCm, 0)).toBe(true));
  });

  test('enabling includeEotvos does not mutate dropCm, velocityMps, or coriolisDeflectionCm', () => {
    const off = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 90 });
    const on  = simulate(B308, { ...COND_A, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: true });
    const strip = pts => pts.map(({ coriolisVerticalCm: _, ...rest }) => rest);
    expect(strip(on.points)).toEqual(off.points);
  });

  test('integrateTrajectoryFps with extras = { eotvosK: 0 } sets coriolisVerticalCm: 0', () => {
    const mvFps = 807 * 3.28084;
    const { points } = _integrateWithExtras(mvFps, 0.002, 0.475, 1.0, 10.89 / 453.592, 0, 500 / 0.9144, 100 / 0.9144, 0, undefined, { eotvosK: 0 });
    points.forEach(p => {
      expect('coriolisVerticalCm' in p).toBe(true);
      expect(Object.is(p.coriolisVerticalCm, 0)).toBe(true);
    });
  });
});

// S24-1 / TECH-1: temperature-dependent sound speed
describe('S24-1: soundSpeedFps', () => {
  test('at 0 °C differs from the old fixed 1125 fps by more than 1%', () => {
    const f = soundSpeedFps(0);
    expect(Math.abs(f - 1125) / 1125).toBeGreaterThan(0.01);
    expect(f).toBeCloseTo(331.3 * 3.28084, 6);
  });
  test('at 15 °C matches the Mach module formula (~340.3 m/s)', () => {
    expect(soundSpeedFps(15) / 3.28084).toBeCloseTo(340.3, 1);
  });
});

describe('S27-5: solveTruedMV & solveTruedBC worker solvers', () => {
  const { solveTruedMV, solveTruedBC, simulate, TrajectoryInputError } = require('../app/physics/engine.ts');

  test('solveTruedMV recovers a known MV across real ADR-011 physics', () => {
    const bullet = {
      id: '308', name: '.308 Win 168gr',
      bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
      ballisticCoefficient: 0.475, ballisticCoefficientG7: 0.224, ballisticCoefficientG5: 0.23,
      bulletDiameterMm: 7.82, muzzleEnergyJoules: 3550,
    };
    const req = {
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, dragModel: 'G1',
    };
    const targetRes = simulate({ ...bullet, muzzleVelocityMps: 785 }, { ...req, maxRangeMeters: 400, stepMeters: 400 });
    const pt400 = targetRes.points[1];
    const ratio = 400 / pt400.rangeMeters;
    const observedDropCm = -(targetRes.points[0].dropCm + ratio * (pt400.dropCm - targetRes.points[0].dropCm));
    const solvedMv = solveTruedMV({ bullet, req, rangeM: 400, observedDropCm });
    expect(solvedMv).toBeCloseTo(785, 0);
  });

  test('solveTruedMV handles invalid inputs, unbracketed drops, unreachable short-range stops, and cliff loop exhaustion', () => {
    const bullet = {
      id: '308', name: '.308 Win',
      bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
      ballisticCoefficient: 0.475, bulletDiameterMm: 7.82, muzzleEnergyJoules: 3550,
    };
    const req = {
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };

    expect(solveTruedMV({ bullet, req, rangeM: 0, observedDropCm: 10 })).toBeNull();
    expect(solveTruedMV({ bullet, req, rangeM: 5001, observedDropCm: 10 })).toBeNull();
    expect(solveTruedMV({ bullet, req, rangeM: NaN, observedDropCm: 10 })).toBeNull();
    expect(solveTruedMV({ bullet, req, rangeM: 300, observedDropCm: NaN })).toBeNull();

    // Invalid bullet throws TrajectoryInputError upfront
    expect(() => solveTruedMV({
      bullet: { ...bullet, ballisticCoefficient: -1 }, req, rangeM: 300, observedDropCm: 50,
    })).toThrow(TrajectoryInputError);

    // High extreme fails bracket (observedDropCm way too negative / small)
    expect(solveTruedMV({ bullet, req, rangeM: 300, observedDropCm: -5000 })).toBeNull();
    // Low extreme has small finite drop at very short range (< 50000 observedDropCm) -> dLow < 0
    expect(solveTruedMV({
      bullet,
      req: { ...req, zeroRangeMeters: 25 },
      rangeM: 25,
      observedDropCm: 50000,
    })).toBeNull();

    // Reachability cliff + short-stop at range=1500, zero=50 forces loop through all 40 iterations
    const cliff = solveTruedMV({
      bullet: { ...bullet, ballisticCoefficient: 0.2 },
      req: { ...req, zeroRangeMeters: 50 },
      rangeM: 1500,
      observedDropCm: 100000,
    });
    expect(cliff === null || typeof cliff === 'number').toBe(true);

    // zeroRangeMeters = 500 exceeds mvLow = 50 m/s reach so simulate throws and catch returns Infinity
    const steepSolved = solveTruedMV({
      bullet,
      req: { ...req, zeroRangeMeters: 500 },
      rangeM: 500,
      observedDropCm: 50000,
    });
    expect(steepSolved).toBeGreaterThan(50);
  });

  test('solveTruedBC recovers known G1, G5, and G7 BCs cleanly even without catalog G7/G5 BC', () => {
    const bullet = {
      id: '308', name: '.308 Win 168gr',
      bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
      ballisticCoefficient: 0.475, ballisticCoefficientG7: null, ballisticCoefficientG5: null,
      bulletDiameterMm: 7.82, muzzleEnergyJoules: 3550,
    };
    const baseReq = {
      zeroRangeMeters: 100, maxRangeMeters: 600, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };

    for (const [dragModel, trueBc, field] of [
      ['G1', 0.52, 'ballisticCoefficient'],
      ['G7', 0.25, 'ballisticCoefficientG7'],
      ['G5', 0.24, 'ballisticCoefficientG5'],
    ]) {
      const req = { ...baseReq, dragModel };
      const targetRes = simulate({ ...bullet, [field]: trueBc }, req);
      const lastPt = targetRes.points.reduce((a, b) => Math.abs(b.rangeMeters - 600) < Math.abs(a.rangeMeters - 600) ? b : a);
      const observedDropCm = -lastPt.dropCm;
      const solved = solveTruedBC({ bullet, req, rangeM: lastPt.rangeMeters, observedDropCm });
      expect(solved).toBeCloseTo(trueBc, 2);
    }
  });

  test('solveTruedBC handles invalid inputs, unbracketed drops, and upfront validation errors', () => {
    const bullet = {
      id: '308', name: '.308 Win',
      bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
      ballisticCoefficient: 0.475, bulletDiameterMm: 7.82, muzzleEnergyJoules: 3550,
    };
    const req = {
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };

    expect(solveTruedBC({ bullet, req, rangeM: 0, observedDropCm: 10 })).toBeNull();
    expect(solveTruedBC({ bullet, req, rangeM: 5001, observedDropCm: 10 })).toBeNull();
    expect(solveTruedBC({ bullet, req, rangeM: NaN, observedDropCm: 10 })).toBeNull();
    expect(solveTruedBC({ bullet, req, rangeM: 300, observedDropCm: NaN })).toBeNull();

    expect(() => solveTruedBC({
      bullet: { ...bullet, bulletWeightGrams: -1 }, req, rangeM: 300, observedDropCm: 50,
    })).toThrow(TrajectoryInputError);

    expect(solveTruedBC({ bullet, req, rangeM: 400, observedDropCm: -5000 })).toBeNull();
    expect(solveTruedBC({
      bullet,
      req: { ...req, zeroRangeMeters: 25 },
      rangeM: 25,
      observedDropCm: 50000,
    })).toBeNull();

    // Custom table V4 stability + sub-vMin vel inside evalDropCmAtRangeCompiled
    expect(solveTruedMV({
      bullet: { ...bullet, bulletWeightGrams: 1, bulletDiameterMm: 20 },
      req: { ...req, customDragTable: [{ mach: 0, cd: 2 }, { mach: 1, cd: 2 }, { mach: 3, cd: 2 }] },
      rangeM: 300,
      observedDropCm: 100,
    })).toBeNull();
    const subVminReq = { ...req, zeroRangeMeters: 50, maxRangeMeters: 150, customDragTable: [{ mach: 0.5, cd: 0.25 }, { mach: 1.0, cd: 0.3 }, { mach: 2.0, cd: 0.2 }] };
    const subVminBullet = { ...bullet, muzzleVelocityMps: 160, ballisticCoefficient: 0.45 };
    const subVminPt = simulate(subVminBullet, subVminReq).points.reduce((a, b) => Math.abs(b.rangeMeters - 100) < Math.abs(a.rangeMeters - 100) ? b : a);
    expect(solveTruedBC({
      bullet: { ...subVminBullet, ballisticCoefficient: 0.25 },
      req: subVminReq,
      rangeM: subVminPt.rangeMeters,
      observedDropCm: -subVminPt.dropCm,
    })).toBeGreaterThan(0);

    // RK4 substage drag clamp branches (v2 <= vMin uphill & v2 >= vMax downhill) + fLo = Infinity in solveTruedBC
    expect(simulate(
      { ...bullet, muzzleVelocityMps: 170.20, ballisticCoefficient: 0.45 },
      { ...req, zeroRangeMeters: 10, maxRangeMeters: 20, stepMeters: 10, shootingAngleDegrees: 45, customDragTable: [{ mach: 0.5, cd: 2 }, { mach: 1.0, cd: 2 }, { mach: 2.0, cd: 2 }] },
    ).points.length).toBeGreaterThan(0);
    expect(simulate(
      { ...bullet, muzzleVelocityMps: 680.547, bulletWeightGrams: 100, bulletDiameterMm: 2, ballisticCoefficient: 0.45 },
      { ...req, altitudeMeters: 10000, zeroRangeMeters: 10, maxRangeMeters: 20, stepMeters: 10, shootingAngleDegrees: -45, customDragTable: [{ mach: 0.5, cd: 0.001 }, { mach: 1.0, cd: 0.001 }, { mach: 2.0, cd: 0.001 }] },
    ).points.length).toBeGreaterThan(0);
    expect(solveTruedBC({
      bullet: { ...bullet, muzzleVelocityMps: 250 },
      req: { ...req, zeroRangeMeters: 50, maxRangeMeters: 1000 },
      rangeM: 1000,
      observedDropCm: 50000,
    })).toBeGreaterThan(0.05);
  });
});

