/** @jest-environment node */
'use strict';

const {
  simulate,
  compileDragTable,
  findBracket,
  findZeroAngleFps,
} = require('../app/physics/engine.ts');
const {
  G1_TABLE,
  G7_TABLE,
  BASE_BULLET,
  BASE_PARAMS,
  expectInteriorRoot,
  expectLowerClamp,
  expectUpperClamp,
  bcQuery,
} = require('./helpers/physics-fixture.js');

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
      const { sqrt: _sqrt, cos: _cos, sin: _sin, abs: _abs } = Math;
      const CD_TO_RETARD = 2.08551e-4;
      const kDrag = CD_TO_RETARD * rho / bc;
      const last = G1_TABLE.length - 1;
      let dragIdx = last;
      function refInterpolateDrag(v) {
        v = _abs(v);
        if (v <= G1_TABLE[0][0]) return G1_TABLE[0][1];
        if (v >= G1_TABLE[last][0]) return G1_TABLE[last][1];
        while (dragIdx > 1 && G1_TABLE[dragIdx - 1][0] >= v) dragIdx--;
        while (dragIdx < last && G1_TABLE[dragIdx][0] < v) dragIdx++;
        const t = (v - G1_TABLE[dragIdx - 1][0]) / (G1_TABLE[dragIdx][0] - G1_TABLE[dragIdx - 1][0]);
        return G1_TABLE[dragIdx - 1][1] + t * (G1_TABLE[dragIdx][1] - G1_TABLE[dragIdx - 1][1]);
      }

      let lo = -0.05, hi = 0.5;
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        let vx = mvFps * _cos(mid), vy = mvFps * _sin(mid), x = 0, y = 0;
        let prevX = 0, prevY = 0;
        dragIdx = last;
        while (x < zeroFt) {
          const v1 = _sqrt(vx * vx + vy * vy);
          if (vx < 50) break;
          prevX = x;
          prevY = y;
          const k1 = refInterpolateDrag(v1) * kDrag * v1;
          const ax1 = -vx * k1, ay1 = -vy * k1 - 32.174;
          const vx2 = vx + 0.00025 * ax1, vy2 = vy + 0.00025 * ay1;
          const v2 = _sqrt(vx2 * vx2 + vy2 * vy2);
          const k2 = refInterpolateDrag(v2) * kDrag * v2;
          const ax2 = -vx2 * k2, ay2 = -vy2 * k2 - 32.174;
          const vx3 = vx + 0.00025 * ax2, vy3 = vy + 0.00025 * ay2;
          const v3 = _sqrt(vx3 * vx3 + vy3 * vy3);
          const k3 = refInterpolateDrag(v3) * kDrag * v3;
          const ax3 = -vx3 * k3, ay3 = -vy3 * k3 - 32.174;
          const vx4 = vx + 0.0005 * ax3, vy4 = vy + 0.0005 * ay3;
          const v4 = _sqrt(vx4 * vx4 + vy4 * vy4);
          const k4 = refInterpolateDrag(v4) * kDrag * v4;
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

