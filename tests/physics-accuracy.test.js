/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const {
  simulate,
  TrajectoryInputError,
  integrateTrajectoryFps,
  referenceDragTable,
  soundSpeedFps,
} = require('../app/physics/engine.ts');
const { losReference, referenceMisses } = require('./physics/los-reference.js');
const { G1_CD_TABLE } = require('./__mocks__/physics-tables.js');
const golden = require('./fixtures/spa1-golden.json');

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
