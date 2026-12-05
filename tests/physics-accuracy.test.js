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

// ─────────────────────────────────────────────────────────────────────────────
// ELEV-1: line-of-sight elevation (contracts/elevation-line-of-sight.md §9.1)
// ─────────────────────────────────────────────────────────────────────────────

/** Linear interpolation of points[*][key] at exactly rangeM. */
function interpolateAtRange(points, rangeM, key) {
  const i = points.findIndex(p => p.rangeMeters >= rangeM);
  expect(i).toBeGreaterThan(0);
  const a = points[i - 1];
  const b = points[i];
  const frac = (rangeM - a.rangeMeters) / (b.rangeMeters - a.rangeMeters);
  return a[key] + frac * (b[key] - a[key]);
}
const BASE_BULLET = {
  id: '308-win-168gr', name: '.308 Win', caliber: '.308',
  bulletWeightGrams: 10.89, muzzleVelocityMps: 807, ballisticCoefficient: 0.475,
  bulletDiameterMm: 7.82, muzzleEnergyJoules: 3552,
};
const bcQuery = (weightG, mvMps, measuredDropCm, rangeM) =>
  ({ weightG, mvMps, measuredDropCm, rangeM, altM: 0, tempC: 15 });
function expectInteriorRoot(query, bc) {
  const pathAt = targetBc => {
    const { points } = simulate(
      { ...BASE_BULLET, bulletWeightGrams: query.weightG, muzzleVelocityMps: query.mvMps, ballisticCoefficient: targetBc },
      { zeroRangeMeters: 100, maxRangeMeters: query.rangeM, stepMeters: 1, windSpeedKph: 0,
        altitudeMeters: query.altM, temperatureC: query.tempC, sightHeightMm: 38.1, dragModel: 'G1' });
    return interpolateAtRange(points, query.rangeM, 'dropCm');
  };
  const below = pathAt(bc - 0.0001);
  const above = pathAt(bc + 0.0001);
  expect(query.measuredDropCm).toBeGreaterThanOrEqual(Math.min(below, above) - 0.1);
  expect(query.measuredDropCm).toBeLessThanOrEqual(Math.max(below, above) + 0.1);
}

describe('ELEV-1 line of sight', () => {
  const { solveBC } = require('../app/physics/engine.ts');
  // engine-drag-calibration.md §6.1 inputs
  const LOS_BULLET = {
    id: 'x', name: 'x',
    bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
    ballisticCoefficient: 0.475, bulletDiameterMm: 7.82,
    muzzleEnergyJoules: 3546,
  };
  const LOS_PARAMS = {
    zeroRangeMeters: 100, maxRangeMeters: 600, stepMeters: 100,
    windSpeedKph: 16, windDirectionDeg: 90, altitudeMeters: 0, temperatureC: 15,
    sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1',
  };
  const SIGHT_CM = 3.81;
  const nearest = (points, r) =>
    points.reduce((best, p) => (Math.abs(p.rangeMeters - r) < Math.abs(best.rangeMeters - r) ? p : best));
  const incline = deg =>
    simulate(LOS_BULLET, { ...LOS_PARAMS, stepMeters: 5, shootingAngleDegrees: deg });
  /** tan of the level-ground zero angle for the §6.1 inputs. */
  const tanLevelZero = () => Math.tan(findZeroAngleFps(
    807 * 3.28084, 0.475, airDensityRatio(0, 59), 100 * 3.28084, 38.1 / 25.4 / 12,
    referenceDragTable('G1', soundSpeedFps(15))));

  test('L1: the muzzle row is minus the sight height', () => {
    const muzzle = mm => simulate(LOS_BULLET, { ...LOS_PARAMS, sightHeightMm: mm }).points[0].dropCm;
    expect(muzzle(38.1)).toBe(-3.8);
    expect(muzzle(50)).toBe(-5);
    expect(Object.is(muzzle(0), 0)).toBe(true);
  });

  test.each([50, 100, 300])('L2: the path crosses the line of sight at a %i m zero', (zero) => {
    const { points } = simulate(LOS_BULLET,
      { ...LOS_PARAMS, zeroRangeMeters: zero, stepMeters: zero / 2, maxRangeMeters: zero * 2 });
    const p = nearest(points, zero);
    expect(Math.abs(p.rangeMeters - zero)).toBeLessThan(1);
    expect(Math.abs(p.dropCm)).toBeLessThanOrEqual(0.15);
  });

  test('L3: the §3.1 worked example holds within the §6.4 bands', () => {
    const { points } = simulate(LOS_BULLET, LOS_PARAMS);
    expect(points[0].dropCm).toBe(-3.8);
    expect(Math.abs(nearest(points, 100).dropCm)).toBeLessThanOrEqual(0.3);
    for (const [range, path] of [[200, -14.0], [300, -48.9], [400, -108.8], [500, -198.7], [600, -324.5]]) {
      const p = nearest(points, range);
      expect(Math.abs(p.rangeMeters - range)).toBeLessThan(1);
      expect(Math.abs(p.dropCm - path)).toBeLessThanOrEqual(Math.abs(path) * 0.02);
    }
  });

  test('L5: max ordinate is the highest path above the line of sight', () => {
    const r = simulate(LOS_BULLET, { ...LOS_PARAMS, zeroRangeMeters: 300, stepMeters: 25 });
    const sampled = Math.max(...r.points.filter(p => p.rangeMeters <= 600).map(p => p.dropCm));
    expect(r.maxOrdinateCm).toBeGreaterThan(0);
    expect(r.maxOrdinateRangeMeters).toBeGreaterThan(100);
    expect(r.maxOrdinateRangeMeters).toBeLessThan(250);
    expect(r.maxOrdinateCm).toBeGreaterThanOrEqual(sampled);
    expect(r.maxOrdinateCm).toBeLessThanOrEqual(sampled + 0.5);
  });

  test('L5: the peak is not searched beyond maxRange', () => {
    const r = simulate(LOS_BULLET,
      { ...LOS_PARAMS, zeroRangeMeters: 300, stepMeters: 100, maxRangeMeters: 100 });
    // the integrator runs one step past maxRange, where this path is still climbing
    expect(r.maxOrdinateRangeMeters).toBeLessThanOrEqual(100);
    expect(r.maxOrdinateRangeMeters).toBeGreaterThan(99);
  });

  test('L5: the peak is tracked at every integration step, not only at output points', () => {
    const run = step => simulate(LOS_BULLET, { ...LOS_PARAMS, zeroRangeMeters: 300, stepMeters: step });
    const fine = run(25);
    const coarse = run(500);
    expect(coarse.maxOrdinateCm).toBe(fine.maxOrdinateCm);
    expect(coarse.maxOrdinateRangeMeters).toBe(fine.maxOrdinateRangeMeters);
    expect(coarse.maxOrdinateCm).toBeGreaterThan(Math.max(...coarse.points.map(p => p.dropCm)) + 1);
  });

  test('L5: max ordinate is negative when the bullet never reaches the line of sight', () => {
    const r = simulate(LOS_BULLET, { ...LOS_PARAMS, maxRangeMeters: 0.1 });
    expect(r.maxOrdinateCm).toBe(-3.8);
    expect(r.maxOrdinateRangeMeters).toBe(0);
  });

  test.each([30, -30])('L6: a %i degree shot is high at the zero range', (deg) => {
    const path = interpolateAtRange(incline(deg).points, 100, 'dropCm');
    expect(path).toBeGreaterThanOrEqual(0.8);
    expect(path).toBeLessThanOrEqual(1.4);
  });

  test.each([30, -30, 15])('L7: a %i degree shot matches the improved rifleman estimate', (deg) => {
    const tanZero = tanLevelZero();
    const cos = Math.cos(deg * Math.PI / 180);
    const level = incline(0).points;
    const tilted = incline(deg).points;
    for (const range of [300, 600]) {
      const sightLineTerm = range * tanZero * 100 - SIGHT_CM;
      const boreDrop = interpolateAtRange(level, range, 'dropCm') - sightLineTerm;
      const estimate = cos * boreDrop + sightLineTerm;
      const band = 0.02 * cos * Math.abs(boreDrop) + 0.5;
      expect(Math.abs(interpolateAtRange(tilted, range, 'dropCm') - estimate)).toBeLessThanOrEqual(band);
    }
  });

  test('L8: uphill drops more and keeps less velocity than downhill', () => {
    const up = incline(30).points;
    const down = incline(-30).points;
    expect(interpolateAtRange(up, 600, 'dropCm')).toBeLessThan(interpolateAtRange(down, 600, 'dropCm'));
    expect(interpolateAtRange(up, 600, 'velocityMps')).toBeLessThan(interpolateAtRange(down, 600, 'velocityMps'));
  });

  test('L9: the rifle is zeroed on level ground', () => {
    const run = deg => nearest(
      simulate(LOS_BULLET, { ...LOS_PARAMS, shootingAngleDegrees: deg }).points, 100);
    const level = run(0);
    const tilted = run(20);
    const boreDrop = level.dropCm - level.rangeMeters * tanLevelZero() * 100 + SIGHT_CM;
    const expected = (Math.cos(20 * Math.PI / 180) - 1) * boreDrop;
    expect(Math.abs((tilted.dropCm - level.dropCm) - expected)).toBeLessThanOrEqual(0.2);
  });

  test('L10: no golden case reports a negative zero path or max ordinate', () => {
    for (const { bullet, params } of golden.cases) {
      const r = simulate(bullet, params);
      expect(Object.is(r.maxOrdinateCm, -0)).toBe(false);
      for (const p of r.points) expect(Object.is(p.dropCm, -0)).toBe(false);
    }
  });

  test('L10: values that round to zero from below are reported as +0', () => {
    // A 0.1 mm sight height puts the muzzle 0.01 cm below the line of sight.
    const r = simulate(LOS_BULLET, { ...LOS_PARAMS, sightHeightMm: 0.1, maxRangeMeters: 0.1 });
    expect(Object.is(r.points[0].dropCm, 0)).toBe(true);
    expect(Object.is(r.maxOrdinateCm, 0)).toBe(true);
  });

  const solveAt = (rangeM, measuredDropCm) => solveBC(
    { weightG: 10.89, mvMps: 807, measuredDropCm, rangeM, altM: 0, tempC: 15 });

  test('L11: solveBC rejects ranges at or inside its 100 m zero', () => {
    expect(solveAt(50, -1)).toBeNull();
    expect(solveAt(100, -0.1)).toBeNull();
    expect(Number.isFinite(solveAt(150, -5))).toBe(true);
  });

  test('L11: solveBC round trips a simulated path at 300 m', () => {
    const p = nearest(simulate(LOS_BULLET, LOS_PARAMS).points, 300);
    expect(Math.abs(solveAt(p.rangeMeters, p.dropCm) - 0.475)).toBeLessThanOrEqual(0.003);
  });

  test('L12: solveBC reads the measured drop from the line of sight', () => {
    const bc = solveAt(500, -198.7);
    expect(Math.abs(bc - 0.475)).toBeLessThanOrEqual(0.02);
    expectInteriorRoot(bcQuery(10.89, 807, -198.7, 500), bc);
  });

  test('L13: a direct integrator call measures height above the muzzle', () => {
    const args = [807 * 3.28084, 0.002, 0.475, 1.0, 10.89 / 453.592, 0, 500 / 0.9144, 100 / 0.9144];
    const plain = integrateTrajectoryFps(...args);
    const sighted = integrateTrajectoryFps(...args, 0, undefined, undefined, undefined, 0.125);
    expect(plain.points[0].dropCm).toBe(0);
    // 0.002 rad over 100 m climbs about 20 cm and falls about 8 cm.
    expect(plain.points[1].dropCm).toBeGreaterThan(10);
    expect(plain.maxOrdIn).toBeGreaterThan(0);
    plain.points.forEach((p, i) => {
      expect(Math.abs(p.dropCm - sighted.points[i].dropCm - SIGHT_CM)).toBeLessThanOrEqual(0.1);
    });
    expect(plain.maxOrdIn - sighted.maxOrdIn).toBeCloseTo(0.125 * 12, 9);
  });

  test.each([45, -45])('L14: a steep %i degree low-BC shot terminates with finite values', (deg) => {
    const r = simulate(
      { ...LOS_BULLET, ballisticCoefficient: 0.05, muzzleVelocityMps: 900 },
      { ...LOS_PARAMS, maxRangeMeters: 5000, stepMeters: 100, shootingAngleDegrees: deg });
    expect(r.points.length).toBeGreaterThan(0);
    expect(Number.isFinite(r.maxOrdinateCm)).toBe(true);
    for (const p of r.points) {
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
    }
  }, 5000);

  // ── §3.3a: agreement with an independent full-RK4 reference (tests/physics/los-reference.js) ──
  const bulletCase = deg => [`§6.1 bullet at ${deg} degrees`, LOS_BULLET,
    { ...LOS_PARAMS, shootingAngleDegrees: deg, maxRangeMeters: 1000, stepMeters: 50 }];
  const goldenCase = name => {
    const { bullet, params } = golden.cases.find(c => c.name === name);
    return [name, bullet, params];
  };
  const LEVEL_CASES = [bulletCase(0), goldenCase('223-rem-55gr condA G1')];
  const CONDD_CASES = ['223-rem-55gr condD G1', '223-rem-55gr condD G7', '308-win-168gr condD G1']
    .map(goldenCase);
  const INCLINED_CASES = [
    ...[30, -30, 15].map(bulletCase), ...CONDD_CASES, goldenCase('308-win-168gr condB G1'),
  ];

  /** The engine run and the reference sampled at the engine's own ranges. */
  function againstReference(bullet, params, variant) {
    const { points } = simulate(bullet, params);
    expect(points[points.length - 1].rangeMeters).toBeGreaterThanOrEqual(params.maxRangeMeters - 0.1);
    return { points, reference: losReference(bullet, params, points.map(p => p.rangeMeters), variant) };
  }

  test.each([...LEVEL_CASES, ...INCLINED_CASES])(
    'L18: %s agrees with the full-RK4 reference to rounding level', (_name, bullet, params) => {
      const { points, reference } = againstReference(bullet, params);
      expect(referenceMisses(points, reference)).toEqual([]);
    }, 20000);

  // L15: the L18 gate must be able to see a frame error and a return of the old integrator.
  test.each(INCLINED_CASES)(
    'L15: %s rejects a reference with along-path gravity dropped or sign-flipped',
    (_name, bullet, params) => {
      for (const alongGravity of [0, -1]) {
        const { points, reference } = againstReference(bullet, params, { alongGravity });
        const i = points.indexOf(nearest(points, 600));
        expect(referenceMisses([points[i]], [reference[i]], ['dropCm'])).toHaveLength(1);
      }
    }, 20000);

  test.each(CONDD_CASES)(
    'L15: %s rejects a reference with the old first-order position update',
    (_name, bullet, params) => {
      const { points, reference } = againstReference(bullet, params, { position: 'first-order', dt: 0.0005 });
      const far = referenceMisses(points, reference, ['dropCm']).filter(m => m.range >= 1000);
      expect(far.length).toBeGreaterThan(0);
    }, 20000);

  // L19: with a ballistic coefficient of 1e9 drag is negligible, and classic RK4 is exact for
  // constant acceleration, so each integration loop must reproduce the vacuum parabola.
  const VACUUM_BC = 1e9;
  const G = 32.174;
  const vacuumHeightFt = (xFt, angle, vFps) =>
    xFt * Math.tan(angle) - G * xFt * xFt / (2 * vFps * vFps * Math.cos(angle) ** 2);

  test('L19a: the trajectory loop follows the vacuum parabola', () => {
    const angle = 0.01;
    const { points } = integrateTrajectoryFps(
      3000, angle, VACUUM_BC, 1, 10.89 / 453.592, 0, 1000, 100);
    expect(points).toHaveLength(11);
    for (const p of points) {
      const x = p.rangeMeters * 3.28084;
      const slope = Math.tan(angle) - G * x / (3000 * 3000 * Math.cos(angle) ** 2);
      expect(Math.abs(p.dropCm - vacuumHeightFt(x, angle, 3000) * 30.48))
        .toBeLessThanOrEqual(0.05 + 5 * Math.abs(slope));
    }
  });

  test('Z1: the zero finder interpolates linearly between RK4 steps in vacuum (replaces L19b)', () => {
    const angle = findZeroAngleFps(
      3000, VACUUM_BC, 1, 300, 0.125, referenceDragTable('G1', soundSpeedFps(15)));
    const vxF = 3000 * Math.cos(angle);
    const n = Math.ceil(300 / (vxF * 0.0005));
    const x1 = (n - 1) * vxF * 0.0005;
    const x2 = n * vxF * 0.0005;
    const h1 = vacuumHeightFt(x1, angle, 3000);
    const h2 = vacuumHeightFt(x2, angle, 3000);
    const hInterp = h1 + ((300 - x1) / (x2 - x1)) * (h2 - h1);
    expect(Math.abs(hInterp - 0.125)).toBeLessThanOrEqual(2e-9);
  });

  test('L19c: the solveBC objective integrates the vacuum parabola', () => {
    const table = referenceDragTable('G1', soundSpeedFps(15));
    const compiled = compileDragTable(table);
    const { dropCm, angle } = evalDropCmAtRange(
      3000, VACUUM_BC, 1, 300, 0.125, 3000, table, findBracket(3000, compiled, compiled.last));
    expect(Math.abs(dropCm - (vacuumHeightFt(3000, angle, 3000) - 0.125) * 30.48))
      .toBeLessThanOrEqual(1e-4);
  });

  // Z2: linearly interpolated zero places path within 1e-4 cm of the line of sight (replaces L20)
  test.each([
    ...LEVEL_CASES,
    ['§6.1 bullet 300 m zero', LOS_BULLET, { ...LOS_PARAMS, zeroRangeMeters: 300 }],
  ])('Z2: %s places the zero within 1e-4 cm', (_name, bullet, params) => {
    const [atZero] = losReference(bullet, params, [params.zeroRangeMeters], { zero: 'engine' });
    expect(Math.abs(atZero.pathCm)).toBeLessThanOrEqual(1e-4);
  });

  // E-EXT (§3.2): Federal Gold Medal Match GM308M published table, inches and fps.
  describe('E-EXT: Federal GM308M published table', () => {
    const bullet = {
      id: 'gm308m', name: 'GM308M', bulletWeightGrams: 10.886, muzzleVelocityMps: 807.72,
      ballisticCoefficient: 0.462, bulletDiameterMm: 7.82, muzzleEnergyJoules: 3551,
    };
    const YARDS_100_M = 91.44;
    const velocityFps = [2460, 2277, 2103, 1936, 1778];
    test.each([
      ['100 yd', 91.44, [0, -4.3, -15.3]],
      ['200 yd', 182.88, [2.1, 0, -8.9, -25.5, -51.5]],
    ])('%s zero: path within max(0.3 in, 3 percent) and velocity within 1.5 percent', (_label, zero, pathIn) => {
      const { points } = simulate(bullet, {
        zeroRangeMeters: zero, maxRangeMeters: 457.2, stepMeters: YARDS_100_M, windSpeedKph: 0,
        altitudeMeters: 0, temperatureC: 15, sightHeightMm: 38.1, shootingAngleDegrees: 0,
        dragModel: 'G1',
      });
      pathIn.forEach((published, i) => {
        const inches = interpolateAtRange(points, (i + 1) * YARDS_100_M, 'dropCm') / 2.54;
        expect(Math.abs(inches - published)).toBeLessThanOrEqual(Math.max(0.3, Math.abs(published) * 0.03));
      });
      velocityFps.forEach((published, i) => {
        const fps = interpolateAtRange(points, (i + 1) * YARDS_100_M, 'velocityMps') * 3.28084;
        expect(Math.abs(fps - published)).toBeLessThanOrEqual(published * 0.015);
      });
    });
  });
});
// ─────────────────────────────────────────────────────────────────────────────
// ENG-ACC: Engine accuracy bundle (contracts/engine-accuracy.md)
// ─────────────────────────────────────────────────────────────────────────────
describe('ENG-ACC engine accuracy', () => {
  const {
    solveBC,
    integrateTrajectoryFps,
    simulateEnergyProfile,
  } = require('../app/physics/engine.ts');
  const { packEnergySamples } = require('../app/physics/packed-points.ts');

  const BULLET_61 = {
    id: 'acc-61', name: '§6.1 10.89g G1',
    bulletWeightGrams: 10.89, muzzleVelocityMps: 807,
    ballisticCoefficient: 0.475, bulletDiameterMm: 7.82,
    muzzleEnergyJoules: 3546,
  };
  const PARAMS_61_BASE = {
    zeroRangeMeters: 100, maxRangeMeters: 1000, stepMeters: 25,
    windSpeedKph: 16, windDirectionDeg: 90,
    altitudeMeters: 0, temperatureC: 15,
    sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1',
  };

  test('simulateEnergyProfile matches packEnergySamples(simulate(...).points) across normal, custom, hypersonic, early-stop, and fine runs', () => {
    const fineReq = { ...PARAMS_61_BASE, maxRangeMeters: 2000, stepMeters: 0.25 };
    expect(simulateEnergyProfile(BULLET_61, fineReq))
      .toEqual(packEnergySamples(simulate(BULLET_61, fineReq).points));

    // Covers sub-vMin, super-vMax, G7/G5, inclined angle, custom drag table, and early vx < 100 stop
    const customTable = [{ mach: 0.5, cd: 0.25 }, { mach: 1.0, cd: 0.30 }, { mach: 2.0, cd: 0.20 }];
    for (const [b, p] of [
      [{ ...BULLET_61, muzzleVelocityMps: 1300 }, { ...PARAMS_61_BASE, maxRangeMeters: 200, stepMeters: 50, dragModel: 'G7', shootingAngleDegrees: 15 }],
      [{ ...BULLET_61, muzzleVelocityMps: 160 }, { ...PARAMS_61_BASE, zeroRangeMeters: 50, maxRangeMeters: 100, stepMeters: 50, customDragTable: customTable }],
      [{ ...BULLET_61, muzzleVelocityMps: 750 }, { ...PARAMS_61_BASE, zeroRangeMeters: 50, maxRangeMeters: 100, stepMeters: 50, customDragTable: customTable }],
      [{ ...BULLET_61, muzzleVelocityMps: 45, ballisticCoefficient: 0.05 }, { ...PARAMS_61_BASE, zeroRangeMeters: 10, maxRangeMeters: 1000, stepMeters: 100, sightHeightMm: 0 }],
      [{ ...BULLET_61, muzzleVelocityMps: 50, ballisticCoefficient: 0.8 }, { ...PARAMS_61_BASE, zeroRangeMeters: 10, maxRangeMeters: 200, stepMeters: 50, shootingAngleDegrees: -45, sightHeightMm: 0 }],
    ]) {
      expect(simulateEnergyProfile(b, p)).toEqual(packEnergySamples(simulate(b, p).points));
    }

    // Covers V4 stability error and unzeroable range error in simulateEnergyProfile
    expect(() => simulateEnergyProfile(
      { ...BULLET_61, ballisticCoefficient: 0.001, muzzleVelocityMps: 1500 },
      PARAMS_61_BASE,
    )).toThrow(TrajectoryInputError);
    expect(() => simulateEnergyProfile(
      { ...BULLET_61, ballisticCoefficient: 0.01, muzzleVelocityMps: 91.44 },
      { ...PARAMS_61_BASE, zeroRangeMeters: 1000 },
    )).toThrow(TrajectoryInputError);
    expect(() => simulateEnergyProfile(
      { ...BULLET_61, bulletDiameterMm: 20 },
      { ...PARAMS_61_BASE, ballisticCoefficient: 0.01, customDragTable: [{ mach: 0, cd: 2 }, { mach: 1, cd: 2 }, { mach: 3, cd: 2 }], maxRangeMeters: 100, zeroRangeMeters: 10 },
    )).not.toThrow();

    // Custom table V4 throw inside simulateEnergyProfile
    expect(() => simulateEnergyProfile(
      { ...BULLET_61, bulletWeightGrams: 0.5, bulletDiameterMm: 25, muzzleVelocityMps: 2000 },
      { ...PARAMS_61_BASE, customDragTable: [{ mach: 0, cd: 2 }, { mach: 1, cd: 2 }, { mach: 3, cd: 2 }] },
    )).toThrow(TrajectoryInputError);
  });

  function interpDrop(points, rangeM) {
    const i = points.findIndex(p => p.rangeMeters >= rangeM);
    expect(i).toBeGreaterThan(0);
    const a = points[i - 1], b = points[i];
    if (b.rangeMeters === rangeM) return b.dropCm;
    return a.dropCm + ((rangeM - a.rangeMeters) / (b.rangeMeters - a.rangeMeters)) * (b.dropCm - a.dropCm);
  }

  test('A1: solveBC rejects rangeM > 5000 and altM > 10000 and round-trips at (5000 m, 10000 m)', () => {
    expect(solveBC({ weightG: 10.89, mvMps: 807, measuredDropCm: -100, rangeM: 5000.01, altM: 0, tempC: 15 })).toBeNull();
    expect(solveBC({ weightG: 10.89, mvMps: 807, measuredDropCm: -100, rangeM: 500, altM: 10000.01, tempC: 15 })).toBeNull();

    const limitBullet = { ...BULLET_61, muzzleVelocityMps: 900, ballisticCoefficient: 0.8 };
    const sim = simulate(limitBullet, {
      ...PARAMS_61_BASE, windSpeedKph: 0, altitudeMeters: 10000, maxRangeMeters: 5000, stepMeters: 100,
    });
    const drop5000 = interpDrop(sim.points, 5000);
    const solved = solveBC({
      weightG: 10.89, mvMps: 900, measuredDropCm: drop5000, rangeM: 5000, altM: 10000, tempC: 15,
    });
    expect(solved).not.toBeNull();
    expect(Math.abs(solved - 0.8)).toBeLessThanOrEqual(0.005);
  });

  test('A2: solveBC rejects huge rangeM/altM immediately (DoS guard)', () => {
    expect(solveBC({
      weightG: 10.89, mvMps: 807, measuredDropCm: -100, rangeM: 1e6, altM: 3e4, tempC: 15,
    })).toBeNull();
  }, 1000);

  test('T1a: golden 223-rem-55gr condB G7 has 41 rows ending near 1000 m', () => {
    const c = golden.cases.find(x => x.name === '223-rem-55gr condB G7');
    const res = simulate(c.bullet, c.params);
    expect(res.points).toHaveLength(41);
    expect(Math.abs(res.points[40].rangeMeters - 1000)).toBeLessThanOrEqual(0.5);
  });

  test('T1b: phase sweep across 200 velocities never emits a trailing 42nd row', () => {
    for (let i = 0; i < 200; i++) {
      const mv = Number((800 + i * 0.2).toFixed(1));
      const res = simulate({ ...BULLET_61, muzzleVelocityMps: mv }, PARAMS_61_BASE);
      expect(res.points).toHaveLength(41);
      expect(Math.abs(res.points[40].rangeMeters - 1000)).toBeLessThanOrEqual(0.5);
    }
  });

  test('T1c: non-dividing step (X1: max 1000, step 30) emits 35 rows ending near 1020 m', () => {
    const res = simulate(BULLET_61, { ...PARAMS_61_BASE, maxRangeMeters: 1000, stepMeters: 30 });
    expect(res.points).toHaveLength(35);
    expect(Math.abs(res.points[33].rangeMeters - 990)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(res.points[34].rangeMeters - 1020)).toBeLessThanOrEqual(0.5);
  });

  test('T1d: maxRange below step (X2: max 0.1, step 100) emits 2 rows ending near 100 m', () => {
    const res = simulate(BULLET_61, { ...PARAMS_61_BASE, maxRangeMeters: 0.1, stepMeters: 100 });
    expect(res.points).toHaveLength(2);
    expect(Math.abs(res.points[1].rangeMeters - 100)).toBeLessThanOrEqual(0.5);
  });

  test('T1e: effective-range fine run (X3: max 1002, step 0.25) has strictly increasing ranges ending in [1001.94, 1002.5]', () => {
    const res = simulate(BULLET_61, { ...PARAMS_61_BASE, maxRangeMeters: 1002, stepMeters: 0.25 });
    for (let i = 1; i < res.points.length; i++) {
      expect(res.points[i].rangeMeters).toBeGreaterThan(res.points[i - 1].rangeMeters);
    }
    const lastR = res.points[res.points.length - 1].rangeMeters;
    expect(lastR).toBeGreaterThanOrEqual(1001.94);
    expect(lastR).toBeLessThanOrEqual(1002.5);
  });

  test('W1: wind in vacuum on an incline gives +0 windDriftCm at all angles', () => {
    const wLbs = 10.89 / 453.592;
    for (const phi of [0.5, -0.5, 0.25]) {
      const { points } = integrateTrajectoryFps(3000, 0.01, 1e9, 1, wLbs, 10, 1000, 100, phi);
      for (const p of points) {
        expect(Object.is(p.windDriftCm, 0)).toBe(true);
      }
    }
  });

  test('L15w: discrimination rejects lag-along-los wind variant on ±30° inclines at ~1000 m', () => {
    for (const deg of [30, -30]) {
      const pInclined = { ...PARAMS_61_BASE, shootingAngleDegrees: deg, stepMeters: 50 };
      const { points } = simulate(BULLET_61, pInclined);
      const refWrong = losReference(BULLET_61, pInclined, points.map(p => p.rangeMeters), { windModel: 'lag-along-los' });
      const idx1000 = points.reduce((best, p, idx) =>
        Math.abs(p.rangeMeters - 1000) < Math.abs(points[best].rangeMeters - 1000) ? idx : best, 0);
      expect(referenceMisses([points[idx1000]], [refWrong[idx1000]], ['windDriftCm'])).toHaveLength(1);
    }
  }, 20000);

  test('C1: Coriolis lateral & vertical bracket + old-formula self-check for two bullets at lat 45, az 90', () => {
    const OMEGA = 7.2921e-5;
    const g7Golden = golden.cases.find(c => c.name === '308-win-168gr condA G7');
    const c1Cases = [
      [BULLET_61, { ...PARAMS_61_BASE, windSpeedKph: 0, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: true }],
      [g7Golden.bullet, { ...g7Golden.params, windSpeedKph: 0, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: true }],
    ];
    for (const [b, p] of c1Cases) {
      const res = simulate(b, p);
      const v0 = b.muzzleVelocityMps;
      const kLat = OMEGA * Math.sin(Math.PI / 4);
      const kVert = OMEGA * Math.cos(Math.PI / 4) * Math.sin(Math.PI / 2);
      for (const pt of res.points) {
        if (pt.rangeMeters === 0) continue;
        const R = pt.rangeMeters, t = pt.timeOfFlightSec;
        const latLo = kLat * R * R / v0 * 100 - 0.06;
        const latHi = kLat * R * t * 100 + 0.06;
        const vertLo = kVert * R * R / v0 * 100 - 0.06;
        const vertHi = kVert * R * t * 100 + 0.06;
        expect(pt.coriolisDeflectionCm).toBeGreaterThanOrEqual(latLo);
        expect(pt.coriolisDeflectionCm).toBeLessThanOrEqual(latHi);
        expect(pt.coriolisVerticalCm).toBeGreaterThanOrEqual(vertLo);
        expect(pt.coriolisVerticalCm).toBeLessThanOrEqual(vertHi);
        if (R >= 600) {
          // Self-check: old Ω·v₀·t² exceeds upper bound by > 0.06
          expect(kLat * v0 * t * t * 100).toBeGreaterThan(latHi + 0.06);
          expect(kVert * v0 * t * t * 100).toBeGreaterThan(vertHi + 0.06);
        }
      }
    }
  });

  test('C2: vacuum exactness of RK4 Coriolis & Eotvos integration', () => {
    const vx0 = 3000 * Math.cos(0.01);
    const vy0 = 3000 * Math.sin(0.01);
    const G = 32.174;
    const wLbs = 10.89 / 453.592;
    const table = referenceDragTable('G1', soundSpeedFps(15));

    const resA = integrateTrajectoryFps(3000, 0.01, 1e9, 1, wLbs, 0, 1000, 100, 0, table, { coriolisK: 1e-4 });
    for (const pt of resA.points) {
      const exact = 1e-4 * vx0 * pt.timeOfFlightSec * pt.timeOfFlightSec / 2 * 30.48;
      expect(Math.abs(pt.coriolisDeflectionCm - exact)).toBeLessThanOrEqual(0.06);
    }

    const resB = integrateTrajectoryFps(3000, 0.01, 1e9, 1, wLbs, 0, 1000, 100, 0, table, { coriolisK: 0, coriolisWK: 1e-4 });
    for (const pt of resB.points) {
      const t = pt.timeOfFlightSec;
      const exact = -1e-4 * (vy0 * t * t / 2 - G * t * t * t / 6) * 30.48;
      expect(Math.abs(pt.coriolisDeflectionCm - exact)).toBeLessThanOrEqual(0.06);
    }

    const resC = integrateTrajectoryFps(3000, 0.01, 1e9, 1, wLbs, 0, 1000, 100, 0, table, { eotvosK: 1e-4 });
    for (const pt of resC.points) {
      const exact = 1e-4 * vx0 * pt.timeOfFlightSec * pt.timeOfFlightSec / 2 * 30.48;
      expect(Math.abs(pt.coriolisVerticalCm - exact)).toBeLessThanOrEqual(0.06);
    }
  });

  test('C3: agreement with independent full-3D -2Ω×v reference across 6 cases', () => {
    const OMEGA = 7.2921e-5;
    let nMaxG1 = 0;
    for (let i = 1; i < G1_CD_TABLE.length; i++) {
      const p0 = G1_CD_TABLE[i - 1], p1 = G1_CD_TABLE[i];
      if (p0.mach > 0 && p1.mach > 0 && p0.cd > 0 && p1.cd > 0) {
        const s = Math.abs((Math.log(p1.cd) - Math.log(p0.cd)) / (Math.log(p1.mach) - Math.log(p0.mach)));
        if (s > nMaxG1) nMaxG1 = s;
      }
    }
    nMaxG1 += 1;

    const cLat45Az90 = golden.cases.find(c => c.name === '308-win-168gr condA G1 lat45 az90');
    const cLat33Az0  = golden.cases.find(c => c.name === '308-win-168gr condA G1 lat-33 az0 twist10');
    const cCondB     = golden.cases.find(c => c.name === '308-win-168gr condB G1');
    const cCases = [
      [cLat45Az90.bullet, cLat45Az90.params],
      [cLat33Az0.bullet, cLat33Az0.params],
      [cCondB.bullet, { ...cCondB.params, latitudeDeg: 45, azimuthDeg: 45, includeEotvos: true }],
      [BULLET_61, { ...PARAMS_61_BASE, shootingAngleDegrees: 30, latitudeDeg: 45, azimuthDeg: 0, maxRangeMeters: 1000, stepMeters: 50 }],
      [BULLET_61, { ...PARAMS_61_BASE, shootingAngleDegrees: -30, latitudeDeg: 45, azimuthDeg: 0, maxRangeMeters: 1000, stepMeters: 50 }],
      [BULLET_61, { ...PARAMS_61_BASE, latitudeDeg: 45, azimuthDeg: 90, includeEotvos: true }],
    ];

    for (const [b, p] of cCases) {
      const { points } = simulate(b, p);
      const ranges = points.map(pt => pt.rangeMeters);
      const refCor = losReference(b, { ...p, windSpeedKph: 0 }, ranges, {
        coriolis: { latDeg: p.latitudeDeg, azDeg: p.azimuthDeg },
      });
      expect(referenceMisses(points, refCor, ['coriolisDeflectionCm'])).toEqual([]);

      if (p.includeEotvos) {
        const refNoCor = losReference(b, { ...p, windSpeedKph: 0 }, ranges);
        const ek = 2 * OMEGA * Math.cos(p.latitudeDeg * Math.PI / 180) * Math.sin(p.azimuthDeg * Math.PI / 180);
        const sightCm = (p.sightHeightMm ?? 38.1) / 10;
        let yMaxCm = 0, thetaMax = 0;
        for (let i = 0; i < points.length; i++) {
          const pt = points[i];
          const vRef = refCor[i].pathCm - refNoCor[i].pathCm;
          yMaxCm = Math.max(yMaxCm, Math.abs(refCor[i].pathCm + sightCm));
          thetaMax = Math.max(thetaMax, Math.abs(refCor[i].pathSlope));
          if (thetaMax > 0.05) continue;
          const vSlope = i > 0
            ? ((refCor[i].pathCm - refNoCor[i].pathCm) - (refCor[i - 1].pathCm - refNoCor[i - 1].pathCm)) /
              ((ranges[i] - ranges[i - 1]) * 100)
            : 0;
          const bound = 0.06 + 5 * Math.abs(vSlope) + Math.abs(refCor[i].pathSlope) * Math.abs(ek) * pt.timeOfFlightSec * yMaxCm + 2 * nMaxG1 * thetaMax * thetaMax * Math.abs(vRef);
          expect(Math.abs(pt.coriolisVerticalCm - vRef)).toBeLessThanOrEqual(bound);
        }
      }
    }
  }, 20000);

  test('C4: discrimination rejects omegaAlongTrack: 0 on ±30° inclines north at ~1000 m', () => {
    for (const deg of [30, -30]) {
      const pInclined = { ...PARAMS_61_BASE, windSpeedKph: 0, shootingAngleDegrees: deg, latitudeDeg: 45, azimuthDeg: 0, stepMeters: 50 };
      const { points } = simulate(BULLET_61, pInclined);
      const refWrong = losReference(BULLET_61, pInclined, points.map(p => p.rangeMeters), {
        coriolis: { latDeg: 45, azDeg: 0, omegaAlongTrack: 0 },
      });
      const idx1000 = points.reduce((best, p, idx) =>
        Math.abs(p.rangeMeters - 1000) < Math.abs(points[best].rangeMeters - 1000) ? idx : best, 0);
      expect(referenceMisses([points[idx1000]], [refWrong[idx1000]], ['coriolisDeflectionCm'])).toHaveLength(1);
    }
  }, 20000);

  test('C5: azimuth cos(az) linearity and opposite-hemisphere symmetry', () => {
    const pUp = { ...PARAMS_61_BASE, shootingAngleDegrees: 30, latitudeDeg: 45 };
    const r0 = simulate(BULLET_61, { ...pUp, azimuthDeg: 0 }).points;
    const r90 = simulate(BULLET_61, { ...pUp, azimuthDeg: 90 }).points;
    const r180 = simulate(BULLET_61, { ...pUp, azimuthDeg: 180 }).points;
    for (let i = 0; i < r0.length; i++) {
      expect(Math.abs(r0[i].coriolisDeflectionCm + r180[i].coriolisDeflectionCm - 2 * r90[i].coriolisDeflectionCm))
        .toBeLessThanOrEqual(0.2 + 1e-9);
    }

    const rN = simulate(BULLET_61, { ...PARAMS_61_BASE, latitudeDeg: 30, azimuthDeg: 90 }).points;
    const rS = simulate(BULLET_61, { ...PARAMS_61_BASE, latitudeDeg: -30, azimuthDeg: 90 }).points;
    for (let i = 0; i < rN.length; i++) {
      expect(Math.abs(rN[i].coriolisDeflectionCm + rS[i].coriolisDeflectionCm)).toBeLessThanOrEqual(0.1);
    }
  });

  test('C6 (L14b): steep ±45° low-BC 5000 m runs with Coriolis + Eotvos terminate finitely in < 5 s', () => {
    const lowBc = { ...BULLET_61, ballisticCoefficient: 0.05, muzzleVelocityMps: 900 };
    for (const deg of [45, -45]) {
      const res = simulate(lowBc, {
        ...PARAMS_61_BASE,
        maxRangeMeters: 5000, stepMeters: 100, shootingAngleDegrees: deg,
        latitudeDeg: 60, azimuthDeg: 45, includeEotvos: true,
      });
      expect(res.points.length).toBeGreaterThanOrEqual(1);
      for (const pt of res.points) {
        for (const v of Object.values(pt)) expect(Number.isFinite(v)).toBe(true);
      }
    }
  }, 5000);
});
