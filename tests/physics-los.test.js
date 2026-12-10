/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const {
  simulate,
  compileDragTable,
  findBracket,
  findZeroAngleFps,
  integrateTrajectoryFps,
  referenceDragTable,
  soundSpeedFps,
  evalDropCmAtRange,
  solveBC,
} = require('../app/physics/engine.ts');
const { losReference, referenceMisses } = require('./physics/los-reference.js');
const { airDensityRatio } = require('../app/physics/engine.ts');
const { interpolateAtRange, bcQuery, expectInteriorRoot } = require('./helpers/physics-fixture.js');
const golden = require('./fixtures/spa1-golden.json');

// ─────────────────────────────────────────────────────────────────────────────
// ELEV-1: line-of-sight elevation (contracts/elevation-line-of-sight.md §9.1)
// ─────────────────────────────────────────────────────────────────────────────
describe('ELEV-1 line of sight', () => {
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

  const _simCache = new Map();
  function cachedSimulate(bullet, params) {
    const key = JSON.stringify([bullet, params]);
    let res = _simCache.get(key);
    if (!res) {
      res = simulate(bullet, params);
      _simCache.set(key, res);
    }
    return res;
  }

  /** The engine run and the reference sampled at requested ranges. */
  function againstReference(bullet, params, variant, customRanges) {
    const { points } = cachedSimulate(bullet, params);
    expect(points[points.length - 1].rangeMeters).toBeGreaterThanOrEqual(params.maxRangeMeters - 0.1);
    const ranges = customRanges || points.map(p => p.rangeMeters);
    return { points, reference: losReference(bullet, params, ranges, variant) };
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
      const { points } = cachedSimulate(bullet, params);
      const pt600 = nearest(points, 600);
      for (const alongGravity of [0, -1]) {
        const reference = losReference(bullet, params, [pt600.rangeMeters], { alongGravity });
        expect(referenceMisses([pt600], reference, ['dropCm'])).toHaveLength(1);
      }
    }, 20000);

  test.each(CONDD_CASES)(
    'L15: %s rejects a reference with the old first-order position update',
    (_name, bullet, params) => {
      const { points } = cachedSimulate(bullet, params);
      const pt1000 = points.find(p => p.rangeMeters >= 1000);
      const reference = losReference(bullet, params, [pt1000.rangeMeters], { position: 'first-order', dt: 0.0005 });
      expect(referenceMisses([pt1000], reference, ['dropCm'])).toHaveLength(1);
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
