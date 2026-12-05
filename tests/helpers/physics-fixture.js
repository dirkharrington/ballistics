'use strict';

const {
  simulate,
  TrajectoryInputError,
  referenceDragTable,
  soundSpeedFps,
} = require('../../app/physics/engine.ts');

const _ss15 = soundSpeedFps(15);
const G1_TABLE = referenceDragTable('G1', _ss15);
const G5_TABLE = referenceDragTable('G5', _ss15);
const G7_TABLE = referenceDragTable('G7', _ss15);

const BASE_BULLET = {
  id: '308-win-168gr',
  name: '.308 Win',
  caliber: '.308',
  bulletWeightGrams: 10.89,
  muzzleVelocityMps: 807,
  ballisticCoefficient: 0.475,
  bulletDiameterMm: 7.82,
  muzzleEnergyJoules: 3552,
};

const BASE_PARAMS = {
  zeroRangeMeters: 100,
  maxRangeMeters: 500,
  stepMeters: 100,
  windSpeedKph: 0,
  altitudeMeters: 0,
  temperatureC: 15,
};

const B308 = { ...BASE_BULLET };

const COND_A = {
  zeroRangeMeters: 100,
  maxRangeMeters: 1000,
  stepMeters: 25,
  windSpeedKph: 0,
  altitudeMeters: 0,
  temperatureC: 15,
};

function expectValidationError(bullet, params, field, constraint) {
  let caught;
  try {
    simulate(bullet, params);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(TrajectoryInputError);
  expect(caught).toBeInstanceOf(RangeError);
  expect(caught.name).toBe('TrajectoryInputError');
  expect(caught.field).toBe(field);
  expect(caught.message).toBe(`${field} must be ${constraint}`);
}

/** Linear interpolation of points[*][key] at exactly rangeM. */
function interpolateAtRange(points, rangeM, key) {
  const i = points.findIndex(p => p.rangeMeters >= rangeM);
  expect(i).toBeGreaterThan(0);
  const a = points[i - 1];
  const b = points[i];
  const frac = (rangeM - a.rangeMeters) / (b.rangeMeters - a.rangeMeters);
  return a[key] + frac * (b[key] - a[key]);
}

/** Line-of-sight path (cm) at query.rangeM for `bc`, under solveBC's 100 m zero and 38.1 mm sight. */
function solveBcPathCm({ weightG, mvMps, rangeM, altM, tempC }, bc) {
  const { points } = simulate(
    { ...BASE_BULLET, bulletWeightGrams: weightG, muzzleVelocityMps: mvMps, ballisticCoefficient: bc },
    {
      zeroRangeMeters: 100,
      maxRangeMeters: rangeM,
      stepMeters: 1,
      windSpeedKph: 0,
      altitudeMeters: altM,
      temperatureC: tempC,
      sightHeightMm: 38.1,
      dragModel: 'G1',
    },
  );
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

module.exports = {
  G1_TABLE,
  G5_TABLE,
  G7_TABLE,
  BASE_BULLET,
  BASE_PARAMS,
  B308,
  COND_A,
  expectValidationError,
  interpolateAtRange,
  expectInteriorRoot,
  expectLowerClamp,
  expectUpperClamp,
  bcQuery,
};
