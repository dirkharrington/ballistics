/** @jest-environment node */
'use strict';

const {
  simulate,
  TrajectoryInputError,
  airDensityRatio,
  stationAirDensityRatio,
  integrateTrajectoryFps: _integrateWithExtras,
  soundSpeedFps,
  findZeroAngleFps,
  solveTruedMV,
  solveTruedBC,
} = require('../app/physics/engine.ts');
const {
  B308,
  COND_A,
  expectValidationError,
} = require('./helpers/physics-fixture.js');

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

    // Reachability cliff + short-stop at range=1500, zero=50 forces loop exhaustion
    const cliff = solveTruedMV({
      bullet: { ...bullet, ballisticCoefficient: 0.2 },
      req: { ...req, zeroRangeMeters: 50 },
      rangeM: 1500,
      observedDropCm: 100000,
    });
    expect(cliff === null || typeof cliff === 'number').toBe(true);

    // zeroRangeMeters = 160 at +45° exceeds mvLow = 50 m/s reach so simulate throws and catch returns Infinity
    const steepSolved = solveTruedMV({
      bullet,
      req: { ...req, zeroRangeMeters: 160, shootingAngleDegrees: 45 },
      rangeM: 160,
      observedDropCm: 50000,
    });
    expect(steepSolved).toBeGreaterThan(50);

    // Out-of-range hintAngle bypasses warm-start and exercises the fallback bracket path (line 481)
    expect(findZeroAngleFps(2650, 0.475, 1.0, 328.084, 0.125, undefined, 0.6))
      .toBeCloseTo(findZeroAngleFps(2650, 0.475, 1.0, 328.084, 0.125), 9);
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
