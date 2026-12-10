/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const {
  SCALE_STEPS,
  CAMERA_PRESETS,
  classifyMachRegime,
  computeAutoScale,
  projectTrajectory3D,
  interpolateFlightState,
  getCameraPreset,
  extractMilestones,
  computeWindVector3D,
  windCompassLabel,
  buildView3dPngFilename,
} = require('../app/view3d-math.js');

function makeResult(points, requestOverrides = {}, extra = {}) {
  return {
    request: {
      zeroRangeMeters: 100,
      maxRangeMeters: points[points.length - 1]?.rangeMeters ?? 0,
      temperatureC: 15,
      shootingAngleDegrees: 0,
      ...requestOverrides,
    },
    maxOrdinateCm: 4.5,
    maxOrdinateRangeMeters: 55,
    points,
    ...extra,
  };
}

describe('S28-2 view3d-math pure 3D geometry & helpers', () => {
  test('exposes immutable SCALE_STEPS and CAMERA_PRESETS constants', () => {
    expect(SCALE_STEPS).toEqual([1, 2, 5, 10, 25, 50]);
    expect(Object.isFrozen(SCALE_STEPS)).toBe(true);
    expect(CAMERA_PRESETS).toEqual(['isometric', 'shooter', 'side', 'top', 'target']);
    expect(Object.isFrozen(CAMERA_PRESETS)).toBe(true);
  });

  test('classifyMachRegime classifies supersonic, transonic, and subsonic boundaries', () => {
    expect(classifyMachRegime(1.2)).toBe('supersonic');
    expect(classifyMachRegime(2.1)).toBe('supersonic');
    expect(classifyMachRegime(1.199)).toBe('transonic');
    expect(classifyMachRegime(1.0)).toBe('transonic');
    expect(classifyMachRegime(0.999)).toBe('subsonic');
  });

  test('computeAutoScale chooses smallest step achieving >=15% aspect ratio and handles degenerate inputs', () => {
    expect(computeAutoScale([])).toBe(1);
    expect(computeAutoScale(null)).toBe(1);
    expect(computeAutoScale([{}])).toBe(1);
    expect(computeAutoScale([{ rangeMeters: 0, dropCm: 0, windDriftCm: 0 }])).toBe(1);
    expect(computeAutoScale([{ rangeMeters: 100, dropCm: 0, windDriftCm: 0 }])).toBe(1);

    // 100 m range with 20 m (2000 cm) lateral drift -> ratio 0.2 >= 0.15 at step 1
    expect(computeAutoScale([{ rangeMeters: 100, dropCm: -50, windDriftCm: 2000 }])).toBe(1);

    // 1000 m range with 10 m (1000 cm) drop -> ratio 0.01 * 25 = 0.25 >= 0.15
    expect(computeAutoScale([
      { rangeMeters: 0, dropCm: -3.8 },
      { rangeMeters: 1000, dropCm: -1000, windDriftCm: 100, spinDriftCm: 10, coriolisDeflectionCm: 5, coriolisVerticalCm: -2 },
    ])).toBe(25);

    // Extremely flat trajectory clamps at MAX_SCALE = 50
    expect(computeAutoScale([{ rangeMeters: 1000, dropCm: -10, windDriftCm: 5 }])).toBe(50);

    // Eotvos, spin, and coriolis flags alter envelope calculation when disabled
    const tinyDropResult = [{ rangeMeters: 1000, dropCm: -50, windDriftCm: 0, spinDriftCm: 100, coriolisDeflectionCm: 500, coriolisVerticalCm: -2000 }];
    expect(computeAutoScale(tinyDropResult, { includeEotvos: false, includeSpin: false, includeCoriolis: false })).toBe(50);
    expect(computeAutoScale(tinyDropResult, { includeEotvos: true, includeSpin: true, includeCoriolis: true })).toBe(10);
  });

  test('projectTrajectory3D projects coordinates with sign conventions, optional deflections, scale clamping, and incline tilt', () => {
    const empty = projectTrajectory3D(null);
    expect(empty.points).toEqual([]);
    expect(empty.maxRangeMeters).toBe(0);
    expect(empty.totalTimeOfFlightSec).toBe(0);
    expect(empty.bounds.spanZ).toBe(0);
    expect(empty.scale).toBe(1);

    const pts = [
      { rangeMeters: 0, dropCm: -3.81, velocityMps: 850, energyJoules: 3900, windDriftCm: 0, spinDriftCm: 0, timeOfFlightSec: 0 },
      {
        rangeMeters: 500, dropCm: -200, velocityMps: 420, energyJoules: 950,
        windDriftCm: 40, spinDriftCm: 10, coriolisDeflectionCm: 5, coriolisVerticalCm: -4,
        timeOfFlightSec: 0.78,
      },
      {
        rangeMeters: 1000, dropCm: -900, velocityMps: 290, energyJoules: 450,
        windDriftCm: -120, spinDriftCm: 30, coriolisDeflectionCm: 15, coriolisVerticalCm: 6,
        timeOfFlightSec: 1.95,
      },
    ];

    const autoProj = projectTrajectory3D(makeResult(pts, { shootingAngleDegrees: 30 }));
    expect(autoProj.scale).toBe(25);
    expect(autoProj.maxRangeMeters).toBe(1000);
    expect(autoProj.totalTimeOfFlightSec).toBe(1.95);
    expect(autoProj.points[0].regime).toBe('supersonic');
    expect(autoProj.points[1].regime).toBe('supersonic');
    expect(autoProj.points[2].regime).toBe('subsonic');

    // +X = right, +Y = up, -Z = downrange
    const p1 = autoProj.points[1];
    expect(p1.lateralCm).toBeCloseTo(55, 6);
    expect(p1.verticalCm).toBeCloseTo(-204, 6);
    expect(p1.x).toBeCloseTo(0.55 * 25, 6);
    expect(p1.y).toBeCloseTo(-2.04 * 25, 6);
    expect(p1.z).toBe(-500);

    // Disabling Eotvos/spin/Coriolis omits those components cleanly
    const stripped = projectTrajectory3D(
      makeResult([{}]),
      { scaleMode: 999, includeEotvos: false, includeSpin: false, includeCoriolis: false },
    );
    expect(stripped.scale).toBe(50);
    expect(stripped.points[0].x).toBe(0);
    expect(stripped.points[0].y).toBe(0);
    expect(stripped.points[0].z).toBe(0);

    // Invalid manual scale falls back to 1
    const fallbackScale = projectTrajectory3D(makeResult(pts), { scaleMode: -5 });
    expect(fallbackScale.scale).toBe(1);

    // Non-monotonic ranges keep minZ clamped at farthest point cleanly
    const revZ = projectTrajectory3D(makeResult([
      { rangeMeters: 200, dropCm: -10 },
      { rangeMeters: 50, dropCm: -2 },
    ]), { scaleMode: 1 });
    expect(revZ.bounds.minZ).toBe(-200);
    expect(revZ.bounds.maxZ).toBe(-50);

    // Rigid incline tilt raises Y and foreshortens horizontal Z when applyIncline is true
    const flat1x = projectTrajectory3D(makeResult(pts, { shootingAngleDegrees: 30 }), { scaleMode: 1, applyIncline: false });
    const inclined1x = projectTrajectory3D(makeResult(pts, { shootingAngleDegrees: 30 }), { scaleMode: 1, applyIncline: true });
    expect(inclined1x.points[2].y).toBeGreaterThan(flat1x.points[2].y);
    expect(Math.abs(inclined1x.points[2].z)).toBeLessThan(Math.abs(flat1x.points[2].z));
  });

  test('interpolateFlightState binary-searches, clamps endpoints, handles duplicate range, and computes MOA/MRAD', () => {
    expect(interpolateFlightState(null, 50)).toBeNull();
    expect(interpolateFlightState([], 50)).toBeNull();

    const proj = projectTrajectory3D(makeResult([
      { rangeMeters: 0, dropCm: -3.81, velocityMps: 850, energyJoules: 3900, windDriftCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 200, dropCm: -20, velocityMps: 700, energyJoules: 2600, windDriftCm: 8, timeOfFlightSec: 0.26 },
      { rangeMeters: 400, dropCm: -100, velocityMps: 560, energyJoules: 1650, windDriftCm: 36, timeOfFlightSec: 0.57 },
      { rangeMeters: 600, dropCm: -250, velocityMps: 380, energyJoules: 760, windDriftCm: 90, timeOfFlightSec: 0.99 },
    ]), { scaleMode: 10 });

    const before = interpolateFlightState(proj.points, -10);
    expect(before.rangeMeters).toBe(0);
    expect(before.moa).toBe(0);

    const after = interpolateFlightState(proj.points, 999);
    expect(after.rangeMeters).toBe(600);
    expect(after.moa).toBeCloseTo(14.3, 1);

    const midLeft = interpolateFlightState(proj.points, 100);
    expect(midLeft.rangeMeters).toBeCloseTo(100, 6);
    expect(midLeft.velocityMps).toBeCloseTo(775, 6);
    expect(midLeft.dropCm).toBeCloseTo(-11.905, 3);
    expect(midLeft.moa).toBeCloseTo(4.1, 1);
    expect(midLeft.mrad).toBeCloseTo(1.2, 1);

    const midRight = interpolateFlightState(proj.points, 500);
    expect(midRight.rangeMeters).toBeCloseTo(500, 6);
    expect(midRight.velocityMps).toBeCloseTo(470, 6);
    expect(midRight.regime).toBe('supersonic');

    // Duplicate range guard (span <= 0) hits lower endpoint safely
    const dupPts = [
      { ...proj.points[0], rangeMeters: 100 },
      { ...proj.points[0], rangeMeters: 100 },
      { ...proj.points[2], rangeMeters: 400 },
    ];
    const atDup = interpolateFlightState(dupPts, 100);
    expect(atDup.rangeMeters).toBe(100);
    const sameBetween = interpolateFlightState([
      { ...proj.points[0], rangeMeters: 0 },
      { ...proj.points[1], rangeMeters: 100 },
      { ...proj.points[1], rangeMeters: 100 },
      { ...proj.points[2], rangeMeters: 400 },
    ], 100);
    expect(sameBetween.rangeMeters).toBe(100);
  });

  test('getCameraPreset frames all 5 camera presets deterministically and falls back to isometric', () => {
    const emptyPreset = getCameraPreset('isometric', null);
    expect(emptyPreset.position).toHaveLength(3);
    expect(emptyPreset.fov).toBe(45);

    const bounds = {
      centerX: 2, centerY: -10, centerZ: -500,
      minZ: -1000, maxZ: 0,
      spanX: 12, spanY: 40, spanZ: 1000,
    };

    const iso = getCameraPreset('isometric', bounds);
    const shooter = getCameraPreset('shooter', bounds);
    const side = getCameraPreset('side', bounds);
    const top = getCameraPreset('top', bounds);
    const target = getCameraPreset('target', bounds);
    const fallback = getCameraPreset('unknown-preset', bounds);

    expect(fallback).toEqual(iso);
    expect(shooter.position[2]).toBeGreaterThan(bounds.maxZ);
    expect(shooter.target[2]).toBe(bounds.minZ);
    expect(side.position[0]).toBeGreaterThan(500);
    expect(top.position[1]).toBeGreaterThan(500);
    expect(top.up).toEqual([0, 0, -1]);
    expect(target.position[2]).toBeLessThan(bounds.minZ);
    expect(target.target[2]).toBe(bounds.maxZ);
  });

  test('extractMilestones locates Zero, Max Ord, Mach 1.2, and Mach 1.0 when within range', () => {
    expect(extractMilestones(null, [])).toEqual([]);

    const res = makeResult([
      { rangeMeters: 0, dropCm: -3.8, velocityMps: 820 },
      { rangeMeters: 500, dropCm: -200, velocityMps: 450 },
      { rangeMeters: 700, dropCm: -520, velocityMps: 380 },
      { rangeMeters: 900, dropCm: -980, velocityMps: 330 },
    ], { zeroRangeMeters: 100, temperatureC: 15 }, { maxOrdinateCm: 4.5, maxOrdinateRangeMeters: 55 });
    const proj = projectTrajectory3D(res, { scaleMode: 10 });
    const milestones = extractMilestones(res, proj.points);

    expect(milestones.map(m => m.kind)).toEqual(['zero', 'peak', 'transonic', 'subsonic']);
    expect(milestones[0].rangeMeters).toBe(100);
    expect(milestones[1].rangeMeters).toBe(55);
    expect(milestones[2].rangeMeters).toBeGreaterThan(500);
    expect(milestones[2].rangeMeters).toBeLessThan(700);
    expect(milestones[3].rangeMeters).toBeGreaterThan(700);
    expect(milestones[3].rangeMeters).toBeLessThan(900);

    // Absent / out-of-range / omitted maxOrdinateCm milestones omitted cleanly
    const sparse = makeResult([
      { rangeMeters: 0, dropCm: -3.8, velocityMps: 820 },
      { rangeMeters: 100, dropCm: 0, velocityMps: 740 },
    ], { zeroRangeMeters: 300 }, { maxOrdinateCm: 0, maxOrdinateRangeMeters: 50 });
    const sparseProj = projectTrajectory3D(sparse);
    expect(extractMilestones(sparse, sparseProj.points)).toEqual([]);
    expect(extractMilestones({ points: sparse.points }, sparseProj.points)).toEqual([]);
  });

  test('computeWindVector3D converts meteorological wind angles matching engine.ts and omits zero wind', () => {
    expect(computeWindVector3D(0, 90)).toBeNull();
    expect(computeWindVector3D(-5, 90)).toBeNull();
    expect(computeWindVector3D(NaN, 90)).toBeNull();

    // 0 deg = headwind (blowing +Z toward shooter)
    const head = computeWindVector3D(10, 0);
    expect(head.dirX).toBeCloseTo(0, 6);
    expect(head.dirZ).toBeCloseTo(1, 6);

    // 90 deg = from East/right (blowing -X leftward across range)
    const east = computeWindVector3D(16);
    expect(east.fromDeg).toBe(90);
    expect(east.dirX).toBeCloseTo(-1, 6);
    expect(east.dirZ).toBeCloseTo(0, 6);

    // 180 deg = tailwind (blowing -Z downrange)
    const tail = computeWindVector3D(12, 180);
    expect(tail.dirX).toBeCloseTo(0, 6);
    expect(tail.dirZ).toBeCloseTo(-1, 6);

    // 270 deg (or -90 deg) = from West/left (blowing +X rightward)
    const west = computeWindVector3D(15, -90);
    expect(west.fromDeg).toBe(270);
    expect(west.dirX).toBeCloseTo(1, 6);
    expect(west.dirZ).toBeCloseTo(0, 6);

    // Non-numeric wind direction falls back to default 90 deg
    const defDir = computeWindVector3D(10, null);
    expect(defDir.fromDeg).toBe(90);
  });

  test('windCompassLabel maps degrees to 8-point cardinal directions', () => {
    expect(windCompassLabel(0)).toBe('N');
    expect(windCompassLabel(45)).toBe('NE');
    expect(windCompassLabel(90)).toBe('E');
    expect(windCompassLabel(180)).toBe('S');
    expect(windCompassLabel(270)).toBe('W');
    expect(windCompassLabel(359)).toBe('N');
    expect(windCompassLabel(-45)).toBe('NW');
  });

  test('buildView3dPngFilename produces clean slug filenames with fallback', () => {
    expect(buildView3dPngFilename('308 Win 175gr SMK')).toBe('308-win-175gr-smk-3d-trajectory.png');
    expect(buildView3dPngFilename('  6.5 CM / ELD-M!  ')).toBe('6-5-cm-eld-m-3d-trajectory.png');
    expect(buildView3dPngFilename('---')).toBe('trajectory-3d-trajectory.png');
    expect(buildView3dPngFilename(null)).toBe('trajectory-3d-trajectory.png');
  });
});
