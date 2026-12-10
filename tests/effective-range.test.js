/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const { readFileSync } = require('fs');
const { resolve } = require('path');
const yaml = require('js-yaml');
const { projectBulletCatalog } = require('../catalog-projection.cjs');
const {
  J_PER_FTLB,
  EFFECTIVE_RANGE_THRESHOLD_BOUNDS,
  GAME_PRESETS,
  FINE_STEP_M,
  ENGINE_ROUNDING,
  isValidThreshold,
  fineRequest,
  findEffectiveRange,
  floorDisplayRange,
  floorDisplayEnergy,
} = require('../app/effective-range.js');
const { simulate, simulateEnergyProfile } = require('../app/physics/engine.ts');
const { packEnergySamples } = require('../app/physics/packed-points.ts');

/** Joules for a threshold in ft-lbf. */
const J = ftLb => ftLb * J_PER_FTLB;

/** Points from [rangeMeters, energy in ft-lbf] pairs. */
const pts = (...pairs) => pairs.map(([rangeMeters, ftLb]) => ({ rangeMeters, energyJoules: J(ftLb) }));

/** `findEffectiveRange` with a max range and, optionally, engine rounding. */
const find = (points, ftLb, maxRangeM, rounding) => findEffectiveRange(points, ftLb, { maxRangeM, rounding });

const NO_DATA = { status: 'nodata' };

describe('constants', () => {
  test('uses the 1.35582 J per ft-lbf conversion', () => {
    expect(J_PER_FTLB).toBe(1.35582);
  });

  test('presets and bounds match the story', () => {
    expect(GAME_PRESETS).toEqual({ small: 500, deer: 1500, elk: 2500, bear: 3000 });
    expect(EFFECTIVE_RANGE_THRESHOLD_BOUNDS).toEqual({ min: 100, max: 5000 });
  });

  test('engine rounding is half of the 0.1 precision', () => {
    expect(ENGINE_ROUNDING).toEqual({ rangeM: 0.05, energyJ: 0.05 });
    expect(FINE_STEP_M).toBe(0.25);
  });
});

describe('isValidThreshold', () => {
  test.each([100, 1500, 5000])('accepts %p', v => {
    expect(isValidThreshold(v)).toBe(true);
  });

  test.each([99.9, 5000.1, 0, -1500, NaN, Infinity, -Infinity, undefined])('rejects %p', v => {
    expect(isValidThreshold(v)).toBe(false);
  });
});

describe('fineRequest', () => {
  const request = { zeroRangeMeters: 100, maxRangeMeters: 1000, stepMeters: 100, dragModel: 'G7' };

  test('samples finely and runs just past max range, keeping every other input', () => {
    expect(fineRequest(request)).toEqual({
      zeroRangeMeters: 100, maxRangeMeters: 1002, stepMeters: 0.25, dragModel: 'G7',
    });
  });

  test('does not change the original request', () => {
    fineRequest(request);
    expect(request.stepMeters).toBe(100);
    expect(request.maxRangeMeters).toBe(1000);
  });

  test.each([4999, 5000])('never asks the engine for more than 5000 m (max range %p)', maxRangeMeters => {
    expect(fineRequest({ ...request, maxRangeMeters }).maxRangeMeters).toBe(5000);
  });
});

describe('findEffectiveRange: crossing', () => {
  test('reports the last point at or above the threshold, never an interpolated range', () => {
    expect(find(pts([0, 3000], [100, 2000], [200, 1000]), 1500, 200))
      .toEqual({ status: 'crossed', rangeM: 100, energyJ: J(2000) });
  });

  test('reads the threshold as ft-lbf, not joules', () => {
    // 2000 J is below the 1500 ft-lbf (2033.73 J) threshold although the number 2000 exceeds 1500.
    const points = [{ rangeMeters: 0, energyJoules: 2000 }, { rangeMeters: 100, energyJoules: 1900 }];
    expect(find(points, 1500, 100).status).toBe('muzzle');
  });

  test('energy exactly equal to the threshold is not below', () => {
    expect(find(pts([0, 3000], [100, 1500], [200, 1000]), 1500, 200))
      .toEqual({ status: 'crossed', rangeM: 100, energyJ: J(1500) });
  });

  test('exact equality at the final point is not below', () => {
    expect(find(pts([0, 3000], [100, 1500]), 1500)).toEqual({ status: 'short', rangeM: 100, energyJ: J(1500) });
  });

  test('exact equality at the muzzle is not below', () => {
    expect(find(pts([0, 1500], [100, 1000]), 1500, 100))
      .toEqual({ status: 'crossed', rangeM: 0, energyJ: J(1500) });
  });

  test('bad data after the answer does not change it', () => {
    const points = [...pts([0, 3000], [100, 1000]), { rangeMeters: NaN, energyJoules: NaN }];
    expect(find(points, 1500, 500).status).toBe('crossed');
  });

  test('works without options', () => {
    expect(findEffectiveRange(pts([0, 3000], [100, 2000]), 1500).status).toBe('short');
  });
});

describe('findEffectiveRange: muzzle', () => {
  test('below the threshold at range 0', () => {
    expect(find(pts([0, 1000], [100, 800]), 1500, 100))
      .toEqual({ status: 'muzzle', rangeM: 0, energyJ: J(1000) });
  });

  test('already below at a first point away from the muzzle is no data', () => {
    expect(find(pts([100, 1000], [200, 800]), 1500, 200)).toEqual(NO_DATA);
  });

  test('data starting away from the muzzle can still cross later', () => {
    expect(find(pts([100, 2000], [200, 1000]), 1500, 200).rangeM).toBe(100);
  });
});

describe('findEffectiveRange: max range', () => {
  test('a point at or past max range still above the threshold is beyond it', () => {
    expect(find(pts([0, 3000], [990, 1700], [1020, 1600], [1050, 1000]), 1500, 1000))
      .toEqual({ status: 'beyond', rangeM: 1000, energyJ: J(1600) });
  });

  test('a crossing exactly at max range is beyond it: equality is not below', () => {
    expect(find(pts([0, 3000], [500, 1500], [500.25, 1499]), 1500, 500))
      .toEqual({ status: 'beyond', rangeM: 500, energyJ: J(1500) });
  });

  test('a crossing between max range and the previous point is not claimed as beyond', () => {
    expect(find(pts([0, 3000], [499.75, 1501], [500.25, 1499]), 1500, 500))
      .toEqual({ status: 'crossed', rangeM: 499.75, energyJ: J(1501) });
  });

  test('stops reading at max range, so later bad data is ignored', () => {
    const points = [...pts([0, 3000], [1000, 1600]), { rangeMeters: 5, energyJoules: 0 }];
    expect(find(points, 1500, 1000).status).toBe('beyond');
  });

  test('data stopping short of max range reports the last point', () => {
    expect(find(pts([0, 3000], [800, 1800]), 1500, 1000))
      .toEqual({ status: 'short', rangeM: 800, energyJ: J(1800) });
  });

  test.each([undefined, null, NaN, Infinity, 0, -10, '500'])('unusable max range %p is ignored', maxRange => {
    expect(find(pts([0, 3000], [800, 1800]), 1500, maxRange))
      .toEqual({ status: 'short', rangeM: 800, energyJ: J(1800) });
  });
});

describe('findEffectiveRange: engine rounding', () => {
  const at = (rangeMeters, energyJoules) => ({ rangeMeters, energyJoules });
  const muzzle = at(0, 3000);

  test('lowers the reported range and energy by the rounding', () => {
    const res = find([muzzle, at(100, 2500), at(200, 1000)], 1500, 500, ENGINE_ROUNDING);
    expect(res.rangeM).toBeCloseTo(99.95, 9);
    expect(res.energyJ).toBeCloseTo(2499.95, 9);
  });

  test('an energy that rounding could have lifted over the threshold counts as below', () => {
    const points = [muzzle, at(100, 2500), at(200, J(1500) + 0.04)];
    expect(find(points, 1500, 500, ENGINE_ROUNDING).status).toBe('crossed');
    expect(find(points, 1500, 500).status).toBe('short');
  });

  test('a point rounded to exactly max range does not prove anything beyond it', () => {
    const res = find([muzzle, at(500, 2500), at(500.3, 1000)], 1500, 500, ENGINE_ROUNDING);
    expect(res.status).toBe('crossed');
    expect(res.rangeM).toBeCloseTo(499.95, 9);
  });

  test('a point safely past max range does', () => {
    expect(find([muzzle, at(500.1, 2500)], 1500, 500, ENGINE_ROUNDING))
      .toEqual({ status: 'beyond', rangeM: 500, energyJ: 2500 - 0.05 });
  });

  test('range never goes negative', () => {
    expect(find([muzzle, at(1, 1000)], 1500, 500, ENGINE_ROUNDING).rangeM).toBe(0);
  });

  test('data stopping short is lowered too', () => {
    expect(find([muzzle, at(400, 2500)], 1500, 500, ENGINE_ROUNDING).rangeM).toBeCloseTo(399.95, 9);
  });
});

describe('findEffectiveRange: unusable input', () => {
  test.each([[[]], [undefined], [null], ['points'], [{ length: 2 }]])('points %p is no data', points => {
    expect(find(points, 1500, 500)).toEqual(NO_DATA);
  });

  test.each([NaN, Infinity, -Infinity, 0, 99, 5001, undefined])(
    'threshold %p is no data, never beyond max range', threshold => {
      expect(find(pts([0, 6000], [100, 5900]), threshold, 100)).toEqual(NO_DATA);
    },
  );

  test.each([
    ['missing rangeMeters', { energyJoules: 3000 }],
    ['non-finite rangeMeters', { rangeMeters: Infinity, energyJoules: 3000 }],
    ['missing energyJoules', { rangeMeters: 50 }],
    ['non-finite energyJoules', { rangeMeters: 50, energyJoules: NaN }],
    ['infinite energyJoules', { rangeMeters: 50, energyJoules: -Infinity }],
    ['negative range', { rangeMeters: -1, energyJoules: 3000 }],
  ])('%s before an answer is no data', (_label, bad) => {
    // The points that follow would otherwise produce an answer.
    const points = [bad, ...pts([100, 3000], [200, 1000])];
    expect(find(points, 1500, 500)).toEqual(NO_DATA);
  });

  test.each([
    ['descending', pts([0, 3000], [200, 2500], [100, 1000])],
    ['repeated', pts([0, 3000], [100, 2500], [100, 1000])],
  ])('%s ranges before an answer are no data', (_label, points) => {
    expect(find(points, 1500, 500)).toEqual(NO_DATA);
  });
});

describe('findEffectiveRange: packed samples', () => {
  const options = { maxRangeM: 500, rounding: ENGINE_ROUNDING };

  test.each([
    ['crossing', pts([0, 3000], [100, 2000], [200, 1000])],
    ['muzzle', pts([0, 1000], [100, 800])],
    ['beyond max range', pts([0, 3000], [501, 2000])],
    ['short data', pts([0, 3000], [400, 2000])],
    ['out of order', pts([0, 3000], [200, 2500], [100, 1000])],
    ['empty', []],
  ])('give the same answer as point objects (%s)', (_label, points) => {
    expect(findEffectiveRange(packEnergySamples(points), 1500, options))
      .toEqual(findEffectiveRange(points, 1500, options));
  });

  test('read [range, energy] pairs', () => {
    const samples = Float64Array.of(0, J(3000), 100, J(2000), 200, J(1000));
    expect(findEffectiveRange(samples, 1500)).toEqual({ status: 'crossed', rangeM: 100, energyJ: J(2000) });
  });

  test('with a range but no energy at the end are no data', () => {
    expect(findEffectiveRange(Float64Array.of(0, J(3000), 100), 1500)).toEqual(NO_DATA);
  });

  test('still need a valid threshold', () => {
    expect(findEffectiveRange(Float64Array.of(0, J(6000)), NaN)).toEqual(NO_DATA);
  });

  test('in any other typed array are not read', () => {
    expect(findEffectiveRange(Float32Array.of(0, 9000), 1500)).toEqual(NO_DATA);
  });
});

describe('display rounding', () => {
  test('metric range rounds down', () => {
    expect(floorDisplayRange(523.99, 'metric')).toBe(523);
  });

  test('imperial range converts to yards and rounds down', () => {
    expect(floorDisplayRange(100, 'imperial')).toBe(109); // 109.36 yd
    expect(floorDisplayRange(500, 'imperial')).toBe(546); // 546.8 yd
  });

  test('floating-point error does not lose a whole unit', () => {
    expect(floorDisplayRange(150 - 1e-9, 'metric')).toBe(150);
  });

  test('a crossing just short of a whole unit is not rounded up', () => {
    expect(floorDisplayRange(149.995, 'metric')).toBe(149);
  });

  test('a limit tolerates the 2-decimal metric rounding of a yard max range', () => {
    // 1001 yd is stored as 915.31 m = 1000.995 yd.
    expect(floorDisplayRange(915.31, 'imperial', true)).toBe(1001);
    expect(floorDisplayRange(915.31, 'imperial')).toBe(1000);
  });

  test('energy rounds down in both unit systems', () => {
    expect(floorDisplayEnergy(J(1500), 'metric')).toBe(2033);
    expect(floorDisplayEnergy(J(1499.9), 'imperial')).toBe(1499);
  });

  test('energy at the threshold survives the unit round trip', () => {
    expect(floorDisplayEnergy(J(1500) - 1e-9, 'imperial')).toBe(1500);
  });
});

describe('accuracy against the physics engine', () => {
  const catalog = projectBulletCatalog(
    yaml.load(readFileSync(resolve(__dirname, '../app/data/bullets.yaml'), 'utf-8')).app.bullets,
  );
  const MAX_M = 1500;
  const request = {
    zeroRangeMeters: 100, maxRangeMeters: MAX_M, windSpeedKph: 0,
    altitudeMeters: 0, temperatureC: 15, sightHeightMm: 40,
  };
  const STEPS = [10, 25, 100];
  const THRESHOLDS = [100, ...Object.values(GAME_PRESETS)];
  const UNITS = ['metric', 'imperial'];

  /** Sample fine energy profile once via zero-allocation simulateEnergyProfile. */
  const cardTrajectory = (bullet, maxRangeMeters = MAX_M) =>
    simulateEnergyProfile(bullet, fineRequest({ ...request, maxRangeMeters }));

  /** Independent reference: 0.5 m steps. */
  const referenceTrajectory = bullet =>
    simulate(bullet, { ...request, stepMeters: 0.5, maxRangeMeters: MAX_M + 20 }).points;

  /** Reference crossing in metres: 0 at the muzzle, Infinity when never below. */
  const referenceCrossing = (points, ftLb) => {
    const i = points.findIndex(p => p.energyJoules < J(ftLb));
    if (i < 0) return Infinity;
    if (i === 0) return 0;
    const [a, b] = [points[i - 1], points[i]];
    return a.rangeMeters
      + (a.energyJoules - J(ftLb)) / (a.energyJoules - b.energyJoules) * (b.rangeMeters - a.rangeMeters);
  };

  /** Reference energy at a range, between the two reference points around it. */
  const energyAt = (points, rangeM) => {
    const i = points.findIndex(p => p.rangeMeters >= rangeM);
    const [a, b] = [points[i - 1], points[i]];
    return a.energyJoules
      + (rangeM - a.rangeMeters) / (b.rangeMeters - a.rangeMeters) * (b.energyJoules - a.energyJoules);
  };

  const runs = catalog.map(bullet => ({
    bullet,
    reference: referenceTrajectory(bullet),
    fine: cardTrajectory(bullet),
  }));

  test('covers the whole catalog', () => {
    expect(runs).toHaveLength(37);
  });

  test('coarse step invariance: fineRequest overwrites any coarse step to 0.25 m and matches packEnergySamples(simulate(...).points)', () => {
    const expectedFineReq = fineRequest(request);
    for (const stepMeters of STEPS) {
      const coarse = simulate(catalog[0], { ...request, stepMeters });
      expect(fineRequest(coarse.request)).toEqual(expectedFineReq);
    }
    expect(runs[0].fine).toEqual(packEnergySamples(simulate(catalog[0], expectedFineReq).points));
  });

  test('fine samples are always less than one yard apart, even at 5000 fps', () => {
    const fastest = { ...catalog[0], muzzleVelocityMps: 5000 * 0.3048 };
    const trajectories = [...runs.map(r => r.fine), cardTrajectory(fastest)];
    for (const samples of trajectories) {
      const ranges = Array.from(samples).filter((_, i) => i % 2 === 0);
      const widest = Math.max(...ranges.slice(1).map((r, i) => r - ranges[i]));
      expect(widest).toBeLessThan(0.9144);
    }
  });

  test('range is never above the 0.5 m-step reference and within one display unit of it', () => {
    const failures = [];
    let crossings = 0;
    for (const { bullet, reference, fine } of runs) {
      for (const ftLb of THRESHOLDS) {
        const trueM = referenceCrossing(reference, ftLb);
        const res = findEffectiveRange(fine, ftLb, { maxRangeM: MAX_M, rounding: ENGINE_ROUNDING });
        const label = `${bullet.id} ${ftLb} ft-lbf: ${res.status} ${res.rangeM} vs ${trueM}`;
        if (trueM === 0) {
          if (res.status !== 'muzzle') failures.push(label);
        } else if (trueM > MAX_M + 1) {
          if (res.status !== 'beyond' || res.rangeM !== MAX_M) failures.push(label);
        } else if (trueM < MAX_M - 1) {
          crossings += 1;
          if (res.status !== 'crossed' || res.energyJ < J(ftLb)) failures.push(label);
          for (const unit of UNITS) {
            const short = floorDisplayRange(trueM, unit) - floorDisplayRange(res.rangeM, unit);
            if (short < 0 || short > 1) failures.push(`${label} (${unit} off by ${short})`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(crossings).toBeGreaterThan(70);
  });

  test('the "> max range" decision and its energy hold either side of the true crossing', () => {
    const failures = [];
    let decisions = 0;
    for (const { bullet, reference } of runs) {
      const trueM = referenceCrossing(reference, 1500);
      if (!(trueM > 150 && trueM < MAX_M - 10)) continue;
      for (const maxRange of [Math.floor(trueM) - 2, Math.ceil(trueM) + 2]) {
        const res = findEffectiveRange(cardTrajectory(bullet, maxRange), 1500, {
          maxRangeM: maxRange, rounding: ENGINE_ROUNDING,
        });
        const expected = maxRange < trueM ? 'beyond' : 'crossed';
        const label = `${bullet.id} max ${maxRange} true ${trueM}: ${res.status}`;
        decisions += 1;
        if (res.status !== expected || res.rangeM > trueM) failures.push(label);
        if (res.status === 'beyond') {
          // Energy shown is never above the energy at max range, and within a metre's loss of it.
          const excess = res.energyJ - energyAt(reference, maxRange);
          if (excess > 0.1 || excess < -8) failures.push(`${label} energy off by ${excess}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(decisions).toBeGreaterThan(35);
  });

  test('a yard-based max range reads back as the same number of yards', () => {
    for (const yards of [100, 300, 600, 700]) {
      const maxRangeMeters = Math.round(yards * 0.9144 * 100) / 100;
      const points = cardTrajectory(catalog[0], maxRangeMeters);
      const res = findEffectiveRange(points, 100, { maxRangeM: maxRangeMeters, rounding: ENGINE_ROUNDING });
      expect(res.status).toBe('beyond');
      expect(floorDisplayRange(res.rangeM, 'imperial', true)).toBe(yards);
    }
  });
});
