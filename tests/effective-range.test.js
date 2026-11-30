'use strict';

const {
  J_PER_FTLB,
  EFFECTIVE_RANGE_THRESHOLD_BOUNDS,
  GAME_PRESETS,
  isValidThreshold,
  findEffectiveRange,
  floorDisplayRange,
  floorDisplayEnergy,
} = require('../app/effective-range.js');
const { simulate } = require('../app/physics/engine.ts');

/** Joules for a threshold in ft-lbf. */
const J = ftLb => ftLb * J_PER_FTLB;

/** Points from [rangeMeters, energy in ft-lbf] pairs. */
const pts = (...pairs) => pairs.map(([rangeMeters, ftLb]) => ({ rangeMeters, energyJoules: J(ftLb) }));

const NO_DATA = { status: 'nodata' };

describe('constants', () => {
  test('uses the 1.35582 J per ft-lbf conversion', () => {
    expect(J_PER_FTLB).toBe(1.35582);
  });

  test('presets and bounds match the story', () => {
    expect(GAME_PRESETS).toEqual({ small: 500, deer: 1500, elk: 2500, bear: 3000 });
    expect(EFFECTIVE_RANGE_THRESHOLD_BOUNDS).toEqual({ min: 100, max: 5000 });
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

describe('findEffectiveRange: crossing', () => {
  test('interpolates linearly between the bracketing points and compares in joules', () => {
    const res = findEffectiveRange(pts([0, 3000], [100, 2000], [200, 1000]), 1500, 200);
    expect(res.status).toBe('crossed');
    expect(res.rangeM).toBeCloseTo(150, 9);
    expect(res.energyJ).toBeCloseTo(J(1500), 9);
  });

  test('reads the threshold as ft-lbf, not joules', () => {
    // 2000 J is below the 1500 ft-lbf (2033.73 J) threshold although the number 2000 exceeds 1500.
    const points = [{ rangeMeters: 0, energyJoules: 2000 }, { rangeMeters: 100, energyJoules: 1900 }];
    expect(findEffectiveRange(points, 1500, 100).status).toBe('muzzle');
  });

  test('energy exactly equal to the threshold is not below: crossing starts at that point', () => {
    const res = findEffectiveRange(pts([0, 3000], [100, 1500], [200, 1000]), 1500, 200);
    expect(res.status).toBe('crossed');
    expect(res.rangeM).toBeCloseTo(100, 9);
  });

  test('exact equality at the final point is not below', () => {
    expect(findEffectiveRange(pts([0, 3000], [100, 1500]), 1500, 100))
      .toEqual({ status: 'beyond', rangeM: 100, energyJ: J(1500) });
  });

  test('exact equality at the muzzle is not below', () => {
    const res = findEffectiveRange(pts([0, 1500], [100, 1000]), 1500, 100);
    expect(res.status).toBe('crossed');
    expect(res.rangeM).toBe(0);
  });

  test('bad data after the answer does not change it', () => {
    const points = [...pts([0, 3000], [100, 1000]), { rangeMeters: NaN, energyJoules: NaN }];
    expect(findEffectiveRange(points, 1500, 500).status).toBe('crossed');
  });
});

describe('findEffectiveRange: muzzle', () => {
  test('below the threshold at range 0', () => {
    expect(findEffectiveRange(pts([0, 1000], [100, 800]), 1500, 100))
      .toEqual({ status: 'muzzle', rangeM: 0, energyJ: J(1000) });
  });

  test('already below at a first point away from the muzzle is no data', () => {
    expect(findEffectiveRange(pts([100, 1000], [200, 800]), 1500, 200)).toEqual(NO_DATA);
  });

  test('data starting away from the muzzle can still cross later', () => {
    const res = findEffectiveRange(pts([100, 2000], [200, 1000]), 1500, 200);
    expect(res.rangeM).toBeCloseTo(150, 9);
  });
});

describe('findEffectiveRange: max range', () => {
  // 30 m steps to a 1000 m max range end at 1020 m.
  const overrun = last => pts([0, 3000], [990, 1600], [1020, last]);

  test('a crossing past max range reads as beyond max range, with energy at max range', () => {
    // Crossing at 990 + 30 * 100/150 = 1010 m.
    const res = findEffectiveRange(overrun(1450), 1500, 1000);
    expect(res.status).toBe('beyond');
    expect(res.rangeM).toBe(1000);
    expect(res.energyJ).toBeCloseTo(J(1550), 6);
  });

  test('a crossing inside max range in the overrunning segment is still reported', () => {
    // Crossing at 990 + 30 * 100/600 = 995 m.
    const res = findEffectiveRange(overrun(1000), 1500, 1000);
    expect(res.status).toBe('crossed');
    expect(res.rangeM).toBeCloseTo(995, 9);
  });

  test('never crossing, with points past max range, is capped at max range', () => {
    const res = findEffectiveRange(overrun(1580), 1500, 1000);
    expect(res.status).toBe('beyond');
    expect(res.rangeM).toBe(1000);
    expect(res.energyJ).toBeCloseTo(J(1600 - 20 / 3), 6);
  });

  test('stops reading at max range, so later bad data is ignored', () => {
    const points = [...overrun(1580), { rangeMeters: 5, energyJoules: 0 }];
    expect(findEffectiveRange(points, 1500, 1000).status).toBe('beyond');
  });

  test('data stopping short of max range reports the last point', () => {
    expect(findEffectiveRange(pts([0, 3000], [800, 1800]), 1500, 1000))
      .toEqual({ status: 'beyond', rangeM: 800, energyJ: J(1800) });
  });

  test('a final point short only by the engine 0.1 m rounding counts as max range', () => {
    expect(findEffectiveRange(pts([0, 3000], [548.6, 1800]), 1500, 548.64).rangeM).toBe(548.64);
  });

  test('a final point short by more than the rounding is not stretched to max range', () => {
    expect(findEffectiveRange(pts([0, 3000], [548.5, 1800]), 1500, 548.64).rangeM).toBe(548.5);
  });

  test.each([undefined, null, NaN, Infinity, 0, -10, '500'])(
    'unusable max range %p falls back to the last point', maxRange => {
      expect(findEffectiveRange(pts([0, 3000], [800, 1800]), 1500, maxRange))
        .toEqual({ status: 'beyond', rangeM: 800, energyJ: J(1800) });
    },
  );

  test('unknown max range still finds a crossing', () => {
    expect(findEffectiveRange(pts([0, 2000], [100, 1000]), 1500).status).toBe('crossed');
  });

  test('a single point exactly at max range and above threshold is beyond', () => {
    expect(findEffectiveRange(pts([50, 2000]), 1500, 50))
      .toEqual({ status: 'beyond', rangeM: 50, energyJ: J(2000) });
  });

  test('data starting past max range is no data', () => {
    expect(findEffectiveRange(pts([600, 2000], [700, 1900]), 1500, 500)).toEqual(NO_DATA);
  });
});

describe('findEffectiveRange: unusable input', () => {
  test.each([[[]], [undefined], [null], ['points'], [{ length: 2 }]])('points %p is no data', points => {
    expect(findEffectiveRange(points, 1500, 500)).toEqual(NO_DATA);
  });

  test.each([NaN, Infinity, -Infinity, 0, 99, 5001, undefined])(
    'threshold %p is no data, never beyond max range', threshold => {
      expect(findEffectiveRange(pts([0, 6000], [100, 5900]), threshold, 100)).toEqual(NO_DATA);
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
    // The point that follows would otherwise produce an answer.
    const points = [bad, ...pts([100, 3000], [200, 1000])];
    expect(findEffectiveRange(points, 1500, 500)).toEqual(NO_DATA);
  });

  test.each([
    ['descending', pts([0, 3000], [200, 2500], [100, 1000])],
    ['repeated', pts([0, 3000], [100, 2500], [100, 1000])],
  ])('%s ranges before an answer are no data', (_label, points) => {
    expect(findEffectiveRange(points, 1500, 500)).toEqual(NO_DATA);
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

describe('against the physics engine', () => {
  const bullet = {
    id: 't', name: 'Test', muzzleVelocityMps: 807, ballisticCoefficient: 0.475,
    bulletWeightGrams: 10.89, bulletDiameterMm: 7.82,
  };
  const request = {
    zeroRangeMeters: 100, maxRangeMeters: 1000, stepMeters: 30, windSpeedKph: 0,
    altitudeMeters: 0, temperatureC: 15, sightHeightMm: 40,
  };

  test('engine points run past max range and the result is capped at the request', () => {
    const { points } = simulate(bullet, request);
    expect(points[points.length - 1].rangeMeters).toBeGreaterThan(1000);
    const res = findEffectiveRange(points, 100, request.maxRangeMeters);
    expect(res.status).toBe('beyond');
    expect(res.rangeM).toBe(1000);
  });

  test('crossing lies between the two engine points that bracket the threshold', () => {
    const { points } = simulate(bullet, request);
    const res = findEffectiveRange(points, 1500, request.maxRangeMeters);
    expect(res.status).toBe('crossed');
    const after = points.findIndex(p => p.energyJoules < J(1500));
    expect(res.rangeM).toBeGreaterThanOrEqual(points[after - 1].rangeMeters);
    expect(res.rangeM).toBeLessThan(points[after].rangeMeters);
  });

  test('a yard-based max range reads back as the same number of yards', () => {
    for (const yards of [100, 300, 600, 700]) {
      const maxRangeMeters = Math.round(yards * 0.9144 * 100) / 100;
      const { points } = simulate(bullet, { ...request, maxRangeMeters, stepMeters: 22.86 });
      const res = findEffectiveRange(points, 100, maxRangeMeters);
      expect(floorDisplayRange(res.rangeM, 'imperial', true)).toBe(yards);
    }
  });
});
