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
// ─────────────────────────────────────────────────────────────────────────────
// ADR 011: drag calibration (N1–N19)
// ─────────────────────────────────────────────────────────────────────────────
describe('ADR 011: drag calibration', () => {
  // §6.1 reference bullet and params
  const A011_BULLET = {
    id: 'x', name: 'x',
    bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
    ballisticCoefficient: 0.475, bulletDiameterMm: 7.82,
    muzzleEnergyJoules: 3546,
  };
  const A011_PARAMS = {
    zeroRangeMeters: 100, maxRangeMeters: 600, stepMeters: 100,
    windSpeedKph: 16, windDirectionDeg: 90, altitudeMeters: 0, temperatureC: 15,
    sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1',
  };

  // N1: §6.3 worked example rows within §6.4 bands
  test('N1: §6.3 worked example — every row within §6.4 acceptance bands', () => {
    const result = simulate(A011_BULLET, A011_PARAMS);
    // expected rows from §6.3: [R, velMps, tof, dropCm, windDrift magnitude cm, energyJ]
    // dropCm is the path-vs-line-of-sight column. Wind from 90° (the shooter's right) drifts left,
    // so windDriftCm is negative.
    const rows = [
      [100, 744.5, 0.1290, 0.0, 2.3, 3018],
      [200, 684.7, 0.2691, -14.0, 9.4, 2553],
      [300, 627.7, 0.4216, -48.9, 22.2, 2145],
      [400, 573.6, 0.5882, -108.8, 41.2, 1792],
      [500, 522.7, 0.7709, -198.7, 67.3, 1488],
      [600, 475.3, 0.9715, -324.5, 101.4, 1230],
    ];
    for (const [R, vel, tof, drop, wind, energy] of rows) {
      const p = result.points.find(pt => Math.abs(pt.rangeMeters - R) < 1);
      expect(p).toBeDefined();
      // velocityMps ±1%
      expect(p.velocityMps).toBeGreaterThanOrEqual(vel * 0.99);
      expect(p.velocityMps).toBeLessThanOrEqual(vel * 1.01);
      // timeOfFlightSec ±1%
      expect(p.timeOfFlightSec).toBeGreaterThanOrEqual(tof * 0.99);
      expect(p.timeOfFlightSec).toBeLessThanOrEqual(tof * 1.01);
      // dropCm: at 100m ±0.3 cm, else ±2% (use absolute tolerance to handle negative values)
      if (R === 100) {
        expect(Math.abs(p.dropCm - drop)).toBeLessThanOrEqual(0.3);
      } else {
        const dropTol = Math.abs(drop) * 0.02;
        expect(p.dropCm).toBeGreaterThanOrEqual(drop - dropTol);
        expect(p.dropCm).toBeLessThanOrEqual(drop + dropTol);
      }
      // windDriftCm ±5% (skip 100m: lag method gives tiny value)
      if (R >= 200) {
        expect(-p.windDriftCm).toBeGreaterThanOrEqual(wind * 0.95);
        expect(-p.windDriftCm).toBeLessThanOrEqual(wind * 1.05);
      }
      // energyJoules ±2%
      expect(p.energyJoules).toBeGreaterThanOrEqual(energy * 0.98);
      expect(p.energyJoules).toBeLessThanOrEqual(energy * 1.02);
    }
  });

  // N2: A1 and A2 supersonic limits
  test('N2: A1 — supersonicLimitMeters ∈ [955, 1010] for 1000 m run', () => {
    const result = simulate(A011_BULLET, { ...A011_PARAMS, maxRangeMeters: 1000, stepMeters: 25 });
    expect(result.supersonicLimitMeters).toBeGreaterThanOrEqual(955);
    expect(result.supersonicLimitMeters).toBeLessThanOrEqual(1010);
  });

  test('N2: A2 — low BC supersonicLimitMeters ∈ [95, 112]', () => {
    const result = simulate(
      { ...A011_BULLET, ballisticCoefficient: 0.05 },
      { ...A011_PARAMS, maxRangeMeters: 300, stepMeters: 25 },
    );
    expect(result.supersonicLimitMeters).toBeGreaterThanOrEqual(95);
    expect(result.supersonicLimitMeters).toBeLessThanOrEqual(112);
  });

  // N3: A3 — G7 with catalog G7 BC
  test('N3: A3 — G7 run with ballisticCoefficientG7: 0.224 gives velocityMps at 600 m ∈ [445, 461]', () => {
    const bullet = { ...A011_BULLET, ballisticCoefficientG7: 0.224 };
    const result = simulate(bullet, { ...A011_PARAMS, dragModel: 'G7' });
    expect(result.dragModel).toBe('G7');
    const p600 = result.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    expect(p600).toBeDefined();
    expect(p600.velocityMps).toBeGreaterThanOrEqual(445);
    expect(p600.velocityMps).toBeLessThanOrEqual(461);
  });

  // N4: A4 — BC response monotonic
  test('N4: A4 — velocity, drop, TOF monotonically respond to BC changes', () => {
    const bcs = [0.2, 0.3, 0.475, 0.6, 1.0];
    const results = bcs.map(bc =>
      simulate({ ...A011_BULLET, ballisticCoefficient: bc }, A011_PARAMS)
    );
    const get600 = r => r.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    const pts = results.map(get600);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].velocityMps).toBeGreaterThan(pts[i - 1].velocityMps);
      expect(pts[i].dropCm).toBeGreaterThan(pts[i - 1].dropCm); // less negative = greater
      expect(pts[i].timeOfFlightSec).toBeLessThan(pts[i - 1].timeOfFlightSec);
    }
    // v(0.475) − v(0.3) > 100 m/s
    const p475 = get600(results[2]);
    const p030 = get600(results[1]);
    expect(p475.velocityMps - p030.velocityMps).toBeGreaterThan(100);
  });

  // N5: CD_TO_RETARD constant
  test('N5: CD_TO_RETARD === 2.08551e-4 and equals ρ₀·π/(8·144)', () => {
    expect(CD_TO_RETARD).toBe(2.08551e-4);
    expect(CD_TO_RETARD).toBeCloseTo(0.0764742 * Math.PI / 1152, 8);
  });

  // N6: Table integrity
  test('N6: table row counts, mach bounds, and spot values', () => {
    expect(G1_CD_TABLE.length).toBe(79);
    expect(G5_CD_TABLE.length).toBe(76);
    expect(G7_CD_TABLE.length).toBe(84);

    for (const table of [G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE]) {
      expect(table[0].mach).toBe(0);
      expect(table[table.length - 1].mach).toBe(5);
      for (let i = 1; i < table.length; i++) {
        expect(table[i].mach).toBeGreaterThan(table[i - 1].mach);
      }
    }

    // G1 spot values: {0: 0.2629, 1.40: 0.6625, 2.40: 0.5481, 5: 0.4988}
    expect(G1_CD_TABLE.find(r => r.mach === 0).cd).toBeCloseTo(0.2629, 4);
    expect(G1_CD_TABLE.find(r => r.mach === 1.40).cd).toBeCloseTo(0.6625, 4);
    expect(G1_CD_TABLE.find(r => r.mach === 2.40).cd).toBeCloseTo(0.5481, 4);
    expect(G1_CD_TABLE.find(r => r.mach === 5).cd).toBeCloseTo(0.4988, 4);

    // G5 spot values: {0: 0.1710, 1.40: 0.4406, 5: 0.2280}
    expect(G5_CD_TABLE.find(r => r.mach === 0).cd).toBeCloseTo(0.1710, 4);
    expect(G5_CD_TABLE.find(r => r.mach === 1.40).cd).toBeCloseTo(0.4406, 4);
    expect(G5_CD_TABLE.find(r => r.mach === 5).cd).toBeCloseTo(0.2280, 4);

    // G7 spot values: {0: 0.1198, 1.05: 0.4043, 2.40: 0.2752, 5: 0.1618}
    expect(G7_CD_TABLE.find(r => r.mach === 0).cd).toBeCloseTo(0.1198, 4);
    expect(G7_CD_TABLE.find(r => r.mach === 1.05).cd).toBeCloseTo(0.4043, 4);
    expect(G7_CD_TABLE.find(r => r.mach === 2.40).cd).toBeCloseTo(0.2752, 4);
    expect(G7_CD_TABLE.find(r => r.mach === 5).cd).toBeCloseTo(0.1618, 4);
  });

  // N7: referenceDragTable memoization
  test('N7: referenceDragTable — memo hits, fps scaling, and memo-miss rebuild', () => {
    const ss15 = soundSpeedFps(15);
    const ss20 = soundSpeedFps(20);
    const t1 = referenceDragTable('G1', ss15);
    const t2 = referenceDragTable('G1', ss15);
    expect(t1).toBe(t2); // same object

    // Different soundFps → different object with scaled fps, identical cd
    const t3 = referenceDragTable('G1', ss20);
    expect(t3).not.toBe(t1);
    for (let i = 0; i < G1_CD_TABLE.length; i++) {
      expect(t3[i][0]).toBeCloseTo(G1_CD_TABLE[i].mach * ss20, 6);
      expect(t3[i][1]).toBeCloseTo(t1[i][1], 6);
    }

    // Switching back rebuilds (memo-miss branch)
    const t4 = referenceDragTable('G1', ss15);
    expect(t4).not.toBe(t1); // new object (memo had ss20)
    expect(t4[0][0]).toBeCloseTo(G1_CD_TABLE[0].mach * ss15, 6);
  });

  // N8: Temperature affects drag through Mach
  test('N8: temperature changes drag through Mach (colder air = higher Mach at same speed)', () => {
    const params = { ...A011_PARAMS, pressureHpa: 1013.25, humidityPercent: 0, maxRangeMeters: 600 };
    const cold = simulate(A011_BULLET, { ...params, temperatureC: -20 });
    const hot  = simulate(A011_BULLET, { ...params, temperatureC: 40 });
    const p600cold = cold.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    const p600hot  = hot.points.find(p => Math.abs(p.rangeMeters - 600) < 1);

    // At same speed, cold air → higher Mach → higher Cd in transonic → more drag
    // But at supersonic speeds the effect is mixed. Check via referenceDragTable fps scaling:
    const ss_cold = soundSpeedFps(-20);
    const ss_hot  = soundSpeedFps(40);
    expect(ss_cold).toBeLessThan(ss_hot); // -20°C slower sound
    // Row 0 fps at -20°C < row 0 fps at +40°C
    const t_cold = referenceDragTable('G1', ss_cold);
    const t_hot  = referenceDragTable('G1', ss_hot);
    expect(t_cold[1][0]).toBeLessThan(t_hot[1][0]);
    expect(t_cold[1][1]).toBe(t_hot[1][1]); // same cd for same mach row

    // Trajectory level: results differ (velocity at 600m)
    expect(p600cold.velocityMps).not.toBeCloseTo(p600hot.velocityMps, 0);
  });

  // N9: solveBC round trip
  test('N9: solveBC round trip ±0.002 for BC ∈ {0.25, 0.475, 0.8}', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    const params = { ...A011_PARAMS, windSpeedKph: 0, maxRangeMeters: 600 };
    for (const bc of [0.25, 0.475, 0.8]) {
      const result = simulate({ ...A011_BULLET, ballisticCoefficient: bc }, params);
      const p500 = result.points.find(p => Math.abs(p.rangeMeters - 500) < 1);
      expect(p500).toBeDefined();
      const solved = solveBC({
        weightG: A011_BULLET.bulletWeightGrams,
        mvMps: A011_BULLET.muzzleVelocityMps,
        measuredDropCm: p500.dropCm,
        rangeM: p500.rangeMeters,
        altM: 0,
        tempC: 15,
      });
      expect(solved).not.toBeNull();
      expect(Math.abs(solved - bc)).toBeLessThanOrEqual(0.002);
    }
  });

  // N10: solveBC feasible lower-bound search
  test('N10: solveBC feasible lower-bound returns non-null when BC=0.001 is infeasible', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    // BC=0.001 → bullet stalls before 500m; a valid result should still come back
    const result = solveBC({ weightG: 10.89, mvMps: 807, measuredDropCm: -400, rangeM: 500, altM: 0, tempC: 15 });
    expect(result).not.toBeNull();
    // MV=20 m/s → stalls before any range; must return null
    const slow = solveBC({ weightG: 10.89, mvMps: 20, measuredDropCm: -40, rangeM: 500, altM: 0, tempC: 15 });
    expect(slow).toBeNull();
  });

  // N11: Termination tests (timeout 5000ms)
  test('N11a: BC=0.01, MV=91.44 m/s — simulate terminates without hanging', () => {
    // With BC=0.01 at 300 fps, vx drops below 50 fps before x=100m, so the zero is
    // unreachable: simulate either returns short points OR throws TrajectoryInputError.
    const bullet = { ...A011_BULLET, ballisticCoefficient: 0.01, muzzleVelocityMps: 91.44 };
    let threw = false;
    let result;
    try {
      result = simulate(bullet, { ...A011_PARAMS, maxRangeMeters: 1000, stepMeters: 25 });
      expect(result.points.length).toBeGreaterThanOrEqual(1);
      result.points.forEach(p => {
        expect(Number.isFinite(p.velocityMps)).toBe(true);
        expect(Number.isFinite(p.dropCm)).toBe(true);
      });
    } catch (e) {
      threw = true;
      expect(e).toBeInstanceOf(TrajectoryInputError);
    }
    // Either path is acceptable; the key invariant is: does not hang (5 s timeout)
    expect(threw || result != null).toBe(true);
  }, 5000);

  test('N11b: custom table cd=2.0 — simulate returns without hanging', () => {
    const bullet = { ...A011_BULLET, ballisticCoefficient: 0.01, muzzleVelocityMps: 800 };
    const heavyTable = [{ mach: 0, cd: 2.0 }, { mach: 1, cd: 2.0 }, { mach: 3, cd: 2.0 }];
    const result = simulate(bullet, { ...A011_PARAMS, maxRangeMeters: 5000, stepMeters: 100, customDragTable: heavyTable });
    expect(result).toBeDefined();
  }, 5000);

  test('N11c: findZeroAngleFps with BC=0.01, MV=91.44 m/s — terminates without hanging', () => {
    // With BC=0.01 at 300 fps, vx < 50 fps before x=100m for all launch angles, so the
    // zero is unreachable. findZeroAngleFps correctly returns NaN; the key is it terminates.
    const mvFps  = 91.44 * 3.28084;
    const bc     = 0.01;
    const rho    = 1.0;
    const ss     = soundSpeedFps(15);
    const g1     = referenceDragTable('G1', ss);
    const zeroFt = 100 * 3.28084;
    const sightHtFt = 38.1 / 25.4 / 12;
    const angle  = findZeroAngleFps(mvFps, bc, rho, zeroFt, sightHtFt, g1);
    // NaN is the correct return when no launch angle can reach the zero range
    expect(typeof angle).toBe('number');
    expect(Number.isFinite(angle) || Number.isNaN(angle)).toBe(true);
  }, 5000);

  test('N11d: solveBC with unreachable range returns without hanging', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    const result = solveBC({ weightG: 10, mvMps: 100, measuredDropCm: -100, rangeM: 3000, altM: 0, tempC: 15 });
    expect(result === null || typeof result === 'number').toBe(true);
  }, 5000);

  // N12: Termination in integrateTrajectoryFps (timeout 5000ms)
  test('N12: BC=0.02, MV=800 m/s — integrateTrajectoryFps terminates; last point < 1000 m', () => {
    const bullet = { ...A011_BULLET, ballisticCoefficient: 0.02, muzzleVelocityMps: 800 };
    const result = simulate(bullet, { ...A011_PARAMS, maxRangeMeters: 1000, stepMeters: 25 });
    const last = result.points[result.points.length - 1];
    expect(last.rangeMeters).toBeLessThan(1000);
    expect(last.velocityMps).toBeGreaterThan(100 / 3.28084);
  }, 5000);

  // N13: G5 BC
  test('N13: G5 BC — dragModel G5 with ballisticCoefficientG5 gives correct model and differs from G1', () => {
    const bulletG5 = { ...A011_BULLET, ballisticCoefficientG5: 0.30 };
    const bulletG5hi = { ...A011_BULLET, ballisticCoefficientG5: 0.40 };
    const g5 = simulate(bulletG5, { ...A011_PARAMS, dragModel: 'G5' });
    const g5hi = simulate(bulletG5hi, { ...A011_PARAMS, dragModel: 'G5' });
    const g1 = simulate(A011_BULLET, A011_PARAMS);

    expect(g5.dragModel).toBe('G5');
    const p600g5 = g5.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    const p600g5hi = g5hi.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    expect(p600g5hi.velocityMps).toBeGreaterThan(p600g5.velocityMps);

    // G5 points differ from G1
    expect(g5.points).not.toEqual(g1.points);

    // Without G5 BC → falls back to G1
    const g5fallback = simulate(A011_BULLET, { ...A011_PARAMS, dragModel: 'G5' });
    expect(g5fallback.dragModel).toBe('G1');
    expect(g5fallback.points).toEqual(g1.points);
  });

  // N14: G7 fallback
  test('N14: G7 fallback — without G7 BC resolves to G1; with G7 BC resolves to G7', () => {
    const g1 = simulate(A011_BULLET, A011_PARAMS);
    const g7fallback = simulate(A011_BULLET, { ...A011_PARAMS, dragModel: 'G7' });
    expect(g7fallback.dragModel).toBe('G1');
    expect(g7fallback.points).toEqual(g1.points);

    const bulletG7 = { ...A011_BULLET, ballisticCoefficientG7: 0.224 };
    const g7 = simulate(bulletG7, { ...A011_PARAMS, dragModel: 'G7' });
    expect(g7.dragModel).toBe('G7');

    // Legacy UI swap: G7 BC copied into ballisticCoefficient gives same result
    const bulletLegacy = { ...A011_BULLET, ballisticCoefficient: 0.224, ballisticCoefficientG7: 0.224 };
    const g7legacy = simulate(bulletLegacy, { ...A011_PARAMS, dragModel: 'G7' });
    expect(g7legacy.points).toEqual(g7.points);
  });

  // N15: Sectional density
  test('N15: sectionalDensityLbIn2 and custom-table divisor behavior', () => {
    expect(sectionalDensityLbIn2(10.89, 7.82)).toBeCloseTo(0.25329, 4);

    const customTable = [{ mach: 0, cd: 0.3 }, { mach: 1, cd: 0.5 }, { mach: 3, cd: 0.4 }];
    // Different G1 BCs give same points (custom uses SD, not BC)
    const r1 = simulate({ ...A011_BULLET, ballisticCoefficient: 0.2 }, { ...A011_PARAMS, customDragTable: customTable });
    const r2 = simulate({ ...A011_BULLET, ballisticCoefficient: 0.8 }, { ...A011_PARAMS, customDragTable: customTable });
    expect(r1.points).toEqual(r2.points);

    // Larger diameter → lower SD → more drag → more drop
    const rSmall = simulate({ ...A011_BULLET, bulletDiameterMm: 7.82 }, { ...A011_PARAMS, customDragTable: customTable });
    const rLarge = simulate({ ...A011_BULLET, bulletDiameterMm: 8.00 }, { ...A011_PARAMS, customDragTable: customTable });
    const p600small = rSmall.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    const p600large = rLarge.points.find(p => Math.abs(p.rangeMeters - 600) < 1);
    expect(p600large.dropCm).toBeLessThan(p600small.dropCm); // more negative

    // resolveDrag returns custom with SD divisor
    const { model, divisor } = resolveDrag(A011_BULLET, { ...A011_PARAMS, customDragTable: customTable });
    expect(model).toBe('custom');
    expect(divisor).toBeCloseTo(sectionalDensityLbIn2(A011_BULLET.bulletWeightGrams, A011_BULLET.bulletDiameterMm), 6);
  });

  // N16: Validation V1–V3
  test('N16: validation V1 — ballisticCoefficientG7 must be finite and > 0 when non-null', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(() => simulate({ ...A011_BULLET, ballisticCoefficientG7: bad }, A011_PARAMS))
        .toThrow(TrajectoryInputError);
    }
    expect(() => simulate({ ...A011_BULLET, ballisticCoefficientG7: null }, A011_PARAMS)).not.toThrow();
    expect(() => simulate({ ...A011_BULLET }, A011_PARAMS)).not.toThrow();
  });

  test('N16: validation V2 — ballisticCoefficientG5 must be finite and > 0 when non-null', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(() => simulate({ ...A011_BULLET, ballisticCoefficientG5: bad }, A011_PARAMS))
        .toThrow(TrajectoryInputError);
    }
    expect(() => simulate({ ...A011_BULLET, ballisticCoefficientG5: null }, A011_PARAMS)).not.toThrow();
  });

  test('N16: validation V3 — bulletDiameterMm [1,30] required when customDragTable is non-empty', () => {
    const customTable = [{ mach: 0, cd: 0.3 }, { mach: 1, cd: 0.5 }, { mach: 3, cd: 0.4 }];
    for (const bad of [0, 31, NaN]) {
      expect(() => simulate({ ...A011_BULLET, bulletDiameterMm: bad }, { ...A011_PARAMS, customDragTable: customTable }))
        .toThrow(TrajectoryInputError);
    }
    expect(() => simulate({ ...A011_BULLET, bulletDiameterMm: 7.82 }, { ...A011_PARAMS, customDragTable: customTable }))
      .not.toThrow();
  });

  test('N16: validation V4 — RK4 stability guard throws for extreme inputs', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    // (a) devsecops case: 1 gr bullet, 1 in diameter, Cd=2, 800 m/s — ratio ≈ 3.83 >> 0.5
    const devSecOpsTable = [{ mach: 0, cd: 2 }, { mach: 1, cd: 2 }, { mach: 3, cd: 2 }];
    let err;
    try {
      simulate({ ...A011_BULLET, bulletWeightGrams: 0.0648, bulletDiameterMm: 25.4, muzzleVelocityMps: 800 },
        { ...A011_PARAMS, customDragTable: devSecOpsTable });
    } catch (e) { err = e; }
    expect(err).toBeInstanceOf(TrajectoryInputError);
    expect(err.field).toBe('bullet.bulletDiameterMm');

    // (b) G1 BC=0.0001 at 800 m/s — ratio ≈ 1.81 > 0.5
    let errG1;
    try {
      simulate({ ...A011_BULLET, ballisticCoefficient: 0.0001, muzzleVelocityMps: 800 }, A011_PARAMS);
    } catch (e) { errG1 = e; }
    expect(errG1).toBeInstanceOf(TrajectoryInputError);
    expect(errG1.field).toBe('bullet.ballisticCoefficient');

    // (c) G7 BC=0.0001 at 800 m/s — ratio ≈ 1.11 > 0.5
    let errG7;
    try {
      simulate({ ...A011_BULLET, ballisticCoefficientG7: 0.0001, muzzleVelocityMps: 800 },
        { ...A011_PARAMS, dragModel: 'G7' });
    } catch (e) { errG7 = e; }
    expect(errG7).toBeInstanceOf(TrajectoryInputError);
    expect(errG7.field).toBe('bullet.ballisticCoefficientG7');

    // (d) G5 BC=0.0001 at 800 m/s — ratio ≈ 1.21 > 0.5
    let errG5;
    try {
      simulate({ ...A011_BULLET, ballisticCoefficientG5: 0.0001, muzzleVelocityMps: 800 },
        { ...A011_PARAMS, dragModel: 'G5' });
    } catch (e) { errG5 = e; }
    expect(errG5).toBeInstanceOf(TrajectoryInputError);
    expect(errG5.field).toBe('bullet.ballisticCoefficientG5');

    // (e) boundary: custom Cd=2, diamMm=25.4, mvMps=800; just-below (weightG=0.5→ratio≈0.497) and just-above (weightG=0.4→ratio≈0.621)
    const boundaryTable = devSecOpsTable;
    const boundaryParams = { ...A011_PARAMS, customDragTable: boundaryTable, zeroRangeMeters: 0.5, maxRangeMeters: 1, stepMeters: 0.5 };
    // just below 0.5 — no V4 throw
    let resultBoundary;
    expect(() => { resultBoundary = simulate({ ...A011_BULLET, bulletWeightGrams: 0.5, bulletDiameterMm: 25.4, muzzleVelocityMps: 800 }, boundaryParams); }).not.toThrow();
    for (const pt of resultBoundary.points) expect(pt.velocityMps).toBeLessThanOrEqual(801);
    for (const pt of resultBoundary.points) {
      for (const v of Object.values(pt)) expect(v == null || Number.isFinite(v)).toBe(true);
    }
    // just above 0.5 — throws V4
    let errBoundary;
    try {
      simulate({ ...A011_BULLET, bulletWeightGrams: 0.4, bulletDiameterMm: 25.4, muzzleVelocityMps: 800 }, boundaryParams);
    } catch (e) { errBoundary = e; }
    expect(errBoundary).toBeInstanceOf(TrajectoryInputError);
    expect(errBoundary.field).toBe('bullet.bulletDiameterMm');

    // (f) error.message starts with field name followed by " must be "
    expect(err.message).toMatch(/^bullet\.bulletDiameterMm must be /);
    expect(errG1.message).toMatch(/^bullet\.ballisticCoefficient must be /);
    expect(errG7.message).toMatch(/^bullet\.ballisticCoefficientG7 must be /);
    expect(errG5.message).toMatch(/^bullet\.ballisticCoefficientG5 must be /);

    // .308 168gr at 807 m/s must NOT throw (ratio ≈ 0.000385 << 0.5)
    expect(() => simulate(A011_BULLET, A011_PARAMS)).not.toThrow();
  });

  test('N16a: solveBC stability floor — at mvMps=4000 lo starts at bcStable, result is null or ≥ bcStable', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    const maxCdG1 = Math.max(...G1_CD_TABLE.map(r => r.cd));
    const mvFps4000 = 4000 * (1 / 0.3048); // m/s to fps via 1 ft = 0.3048 m
    const bcStable4000 = CD_TO_RETARD * 1 * maxCdG1 * mvFps4000 * 0.0005 / STABILITY_LIMIT;
    expect(bcStable4000).toBeGreaterThan(0.001); // confirms the floor kicks in
    const query = bcQuery(10.89, 4000, -100, 500);
    const result = solveBC(query);
    expect(result).toBe(0.0653);
    expect(result).toBeGreaterThanOrEqual(bcStable4000);
    expectInteriorRoot(query, result);
  });

  test('N16b: findZeroAngleFps NaN branch — fLo=-Infinity triggers bisection fallback', () => {
    // Custom Cd=1 table: a 0.5g/10mm bullet at 300 m/s stalls before ~30.87m (ZERO_ANGLE_MIN shot)
    // but still reaches it at higher angles (window about 30.815–30.915 m), so evalHeightAtZero
    // returns -Infinity and fLo enters the bisection loop as NaN via Number.NaN.
    const nanBranchTable = [{ mach: 0, cd: 1 }, { mach: 1, cd: 1 }, { mach: 3, cd: 1 }];
    const nanBranchBullet = {
      id: 'nb', name: 'nb',
      bulletWeightGrams: 0.5, bulletDiameterMm: 10,
      ballisticCoefficient: 0.3, muzzleVelocityMps: 300,
      muzzleEnergyJoules: 1,
    };
    const nanBranchParams = {
      zeroRangeMeters: 30.87, maxRangeMeters: 50, stepMeters: 10,
      windSpeedKph: 0, windDirectionDeg: 0, altitudeMeters: 0, temperatureC: 15,
      sightHeightMm: 38.1, shootingAngleDegrees: 0,
      customDragTable: nanBranchTable,
    };
    // Should not throw and should return a trajectory with at least one point
    let result;
    expect(() => { result = simulate(nanBranchBullet, nanBranchParams); }).not.toThrow();
    expect(result.points.length).toBeGreaterThanOrEqual(1);
    for (const pt of result.points) {
      for (const v of Object.values(pt)) expect(v == null || Number.isFinite(v)).toBe(true);
    }
  });

  test('N16c: solveBC stability floor early-exit — mvMps=5e6 gives bcStable >> 1.5, returns null', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    const result = solveBC({ weightG: 10.89, mvMps: 5e6, measuredDropCm: -100, rangeM: 500, altM: 0, tempC: 15 });
    expect(result).toBe(null);
  });

  // N17: Zero bracket expansion
  test('N17: zero bracket expansion — wide zero range resolved or throws, never clamps silently', () => {
    // .223 55gr at 3000m zero: either finds a solution or throws zeroRangeMeters error
    const bullet223 = {
      id: 'x', name: 'x',
      bulletWeightGrams: 3.56, muzzleVelocityMps: 987.6,
      ballisticCoefficient: 0.243, bulletDiameterMm: 5.69, muzzleEnergyJoules: 1738,
    };
    let threw = false;
    let result3k;
    try {
      result3k = simulate(bullet223, { ...A011_PARAMS, zeroRangeMeters: 3000, maxRangeMeters: 3000 });
    } catch (e) {
      threw = true;
      expect(e).toBeInstanceOf(TrajectoryInputError);
      expect(e.field).toBe('zeroRangeMeters');
    }
    if (!threw) {
      // If resolved, the trajectory reaches the 3000 m zero
      const p3k = result3k.points.find(p => Math.abs(p.rangeMeters - 3000) < 10);
      expect(p3k).toBeDefined();
    }

    // §6.1 bullet at MV 300 m/s, zero 800 m — zero angle > 0.05 rad
    const mvSlow = 300;
    const mvFps  = mvSlow * 3.28084;
    const ss15   = soundSpeedFps(15);
    const g1t    = referenceDragTable('G1', ss15);
    const rho    = 1.0;
    const zeroFt = 800 * 3.28084;
    const sightHtFt = 38.1 / 25.4 / 12;
    const angle  = findZeroAngleFps(mvFps, A011_BULLET.ballisticCoefficient, rho, zeroFt, sightHtFt, g1t);
    expect(Number.isFinite(angle)).toBe(true);
    expect(angle).toBeGreaterThan(0.05);
    expect(angle).toBeLessThanOrEqual(ZERO_ANGLE_MAX);

    // Clearly unreachable: BC=0.01, MV=91.44 m/s, zero=1000 m throws
    expect(() => simulate(
      { ...A011_BULLET, ballisticCoefficient: 0.01, muzzleVelocityMps: 91.44 },
      { ...A011_PARAMS, zeroRangeMeters: 1000 },
    )).toThrow(TrajectoryInputError);
  });

  // N18: evalDropCmAtRange and solveBC with unreachable zero
  test('N18: solveBC with very low MV returns null and does not throw', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    // Every BC → zero unreachable at MV=5 m/s
    const result = solveBC({ weightG: 10.89, mvMps: 5, measuredDropCm: -100, rangeM: 500, altM: 0, tempC: 15 });
    expect(result).toBeNull();
  });

  // L17: the two solveBC exits that depend on the line-of-sight objective
  test('L17a: solveBC returns the first feasible BC when no BC drops as much as measured', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    const query = bcQuery(10.89, 800, -1e6, 500);
    const result = solveBC(query);
    expect(result).toBe(0.032);
    expect(result).toBeLessThan(0.2);
    expectLowerClamp(query, result);
  });

  test('L17b: solveBC stops early once the path is within SOLVE_BC_PATH_TOL_CM', () => {
    const { solveBC } = require('../app/physics/engine.ts');
    // This input meets |path error| <= 1e-4 cm (about 5e-5) before the BC bracket closes, and never
    // 1e-7 cm; the coverage report shows the early break taken.
    const query = bcQuery(10.89, 1300, -60, 500);
    expect(solveBC(query)).toBe(0.5513);
    expectInteriorRoot(query, 0.5513);
  });
});


