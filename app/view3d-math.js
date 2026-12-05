// ── Pure 3D trajectory geometry, scaling & camera math (S28-2) ───────────────
// WebGL-free and DOM-free so all 3D geometry is deterministic and 100% unit-tested.
// Right-handed Y-up convention: +X = lateral right, +Y = vertical up, -Z = downrange.

import { TRANSONIC_MACH, SUBSONIC_MACH, resultSpeedOfSound, findMachCrossing } from './mach.js';
import { computeAdjustments } from './prefs.js';

export const SCALE_STEPS = Object.freeze([1, 2, 5, 10, 25, 50]);
export const CAMERA_PRESETS = Object.freeze(['isometric', 'shooter', 'side', 'top', 'target']);

const AUTO_SCALE_TARGET_RATIO = 0.15;
const MAX_SCALE = SCALE_STEPS[SCALE_STEPS.length - 1];
const DEG_TO_RAD = Math.PI / 180;

/** Classify a Mach number into 'supersonic', 'transonic', or 'subsonic'. */
export function classifyMachRegime(mach) {
  if (mach >= TRANSONIC_MACH) return 'supersonic';
  if (mach >= SUBSONIC_MACH) return 'transonic';
  return 'subsonic';
}

function _verticalBreakdown(pt, includeEotvos) {
  const dropCm = pt.dropCm ?? 0;
  const eotvosCm = includeEotvos ? (pt.coriolisVerticalCm ?? 0) : 0;
  return { dropCm, eotvosCm, verticalCm: dropCm + eotvosCm };
}

function _lateralBreakdown(pt, includeSpin, includeCoriolis) {
  const windCm = pt.windDriftCm ?? 0;
  const spinCm = includeSpin ? (pt.spinDriftCm ?? 0) : 0;
  const coriolisCm = includeCoriolis ? (pt.coriolisDeflectionCm ?? 0) : 0;
  return { windCm, spinCm, coriolisCm, lateralCm: windCm + spinCm + coriolisCm };
}

/**
 * Choose a clean exaggeration step from SCALE_STEPS so the vertical/lateral envelope
 * spans roughly >= 15% of the downrange length for clear 3D readability.
 */
export function computeAutoScale(points, { includeEotvos = true, includeSpin = true, includeCoriolis = true } = {}) {
  if (!Array.isArray(points) || points.length === 0) return 1;
  let maxRangeM = 0;
  let maxAbsM = 0;
  for (const pt of points) {
    const r = pt.rangeMeters ?? 0;
    if (r > maxRangeM) maxRangeM = r;
    const { verticalCm } = _verticalBreakdown(pt, includeEotvos);
    const { lateralCm } = _lateralBreakdown(pt, includeSpin, includeCoriolis);
    const vM = Math.abs(verticalCm) / 100;
    const lM = Math.abs(lateralCm) / 100;
    if (vM > maxAbsM) maxAbsM = vM;
    if (lM > maxAbsM) maxAbsM = lM;
  }
  if (maxRangeM <= 0 || maxAbsM <= 0) return 1;
  for (const step of SCALE_STEPS) {
    if ((maxAbsM * step) / maxRangeM >= AUTO_SCALE_TARGET_RATIO) return step;
  }
  return MAX_SCALE;
}

function _resolveScale(points, scaleMode, flags) {
  if (scaleMode === 'auto') return computeAutoScale(points, flags);
  if (typeof scaleMode === 'number' && Number.isFinite(scaleMode) && scaleMode > 0) {
    return Math.min(MAX_SCALE, Math.max(1, scaleMode));
  }
  return 1;
}

function _emptyBounds() {
  return {
    minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0,
    centerX: 0, centerY: 0, centerZ: 0, spanX: 0, spanY: 0, spanZ: 0,
  };
}

/**
 * Project a TrajectoryResult into 3D scene points (1 scene unit = 1 m),
 * bounds, active exaggeration scale, and speed of sound.
 */
export function projectTrajectory3D(result, opts = {}) {
  const {
    scaleMode = 'auto',
    includeEotvos = true,
    includeSpin = true,
    includeCoriolis = true,
    applyIncline = false,
  } = opts;
  const rawPoints = Array.isArray(result?.points) ? result.points : [];
  const speedOfSoundMps = resultSpeedOfSound(result);
  const scale = _resolveScale(rawPoints, scaleMode, { includeEotvos, includeSpin, includeCoriolis });

  if (rawPoints.length === 0) {
    return {
      points: [],
      scale,
      speedOfSoundMps,
      maxRangeMeters: 0,
      totalTimeOfFlightSec: 0,
      bounds: _emptyBounds(),
    };
  }

  const rawAngle = result?.request?.shootingAngleDegrees;
  const angleRad = applyIncline && typeof rawAngle === 'number' && Number.isFinite(rawAngle) && rawAngle !== 0
    ? rawAngle * DEG_TO_RAD
    : 0;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  const points = rawPoints.map(pt => {
    const rangeMeters = pt.rangeMeters ?? 0;
    const { dropCm, eotvosCm, verticalCm } = _verticalBreakdown(pt, includeEotvos);
    const { windCm, spinCm, coriolisCm, lateralCm } = _lateralBreakdown(pt, includeSpin, includeCoriolis);
    const x = (lateralCm / 100) * scale + 0;
    const yBase = (verticalCm / 100) * scale;
    const y = (angleRad ? yBase * cosA + rangeMeters * sinA : yBase) + 0;
    const z = -(angleRad ? rangeMeters * cosA - yBase * sinA : rangeMeters) + 0;
    const velocityMps = pt.velocityMps ?? 0;
    const energyJoules = pt.energyJoules ?? 0;
    const timeOfFlightSec = pt.timeOfFlightSec ?? 0;
    const mach = velocityMps / speedOfSoundMps;

    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;

    return {
      x, y, z, rangeMeters,
      dropCm, verticalCm, eotvosCm,
      lateralCm, windCm, spinCm, coriolisCm,
      velocityMps, energyJoules, timeOfFlightSec,
      mach,
      regime: classifyMachRegime(mach),
    };
  });

  const last = points[points.length - 1];
  return {
    points,
    scale,
    speedOfSoundMps,
    maxRangeMeters: last.rangeMeters,
    totalTimeOfFlightSec: last.timeOfFlightSec,
    bounds: {
      minX, maxX, minY, maxY, minZ, maxZ,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      centerZ: (minZ + maxZ) / 2,
      spanX: maxX - minX,
      spanY: maxY - minY,
      spanZ: maxZ - minZ,
    },
  };
}

function _buildState(fields) {
  const { moa, mrad } = computeAdjustments(fields.dropCm, fields.rangeMeters, 1);
  return {
    ...fields,
    regime: classifyMachRegime(fields.mach),
    moa,
    mrad,
  };
}

const INTERP_FIELDS = [
  'x', 'y', 'z', 'rangeMeters',
  'dropCm', 'verticalCm', 'eotvosCm',
  'lateralCm', 'windCm', 'spinCm', 'coriolisCm',
  'velocityMps', 'energyJoules', 'timeOfFlightSec', 'mach',
];

/** Binary-search linear interpolation of flight state & scope adjustments at `rangeMeters`. */
export function interpolateFlightState(projectedPoints, rangeMeters) {
  if (!Array.isArray(projectedPoints) || projectedPoints.length === 0) return null;
  const first = projectedPoints[0];
  if (rangeMeters <= first.rangeMeters) return _buildState(first);
  const last = projectedPoints[projectedPoints.length - 1];
  if (rangeMeters >= last.rangeMeters) return _buildState(last);

  let lo = 0;
  let hi = projectedPoints.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (projectedPoints[mid].rangeMeters <= rangeMeters) lo = mid;
    else hi = mid;
  }

  const a = projectedPoints[lo];
  const b = projectedPoints[hi];
  const t = (rangeMeters - a.rangeMeters) / (b.rangeMeters - a.rangeMeters);
  const lerped = {};
  for (const key of INTERP_FIELDS) {
    lerped[key] = a[key] + t * (b[key] - a[key]);
  }
  return _buildState(lerped);
}

/** Deterministic camera `{ position, target, up, fov }` for named camera presets. */
export function getCameraPreset(presetId, bounds) {
  const cx = bounds?.centerX ?? 0;
  const cy = bounds?.centerY ?? 0;
  const cz = bounds?.centerZ ?? 0;
  const maxZ = bounds?.maxZ ?? 0;
  const minZ = bounds?.minZ ?? 0;
  const spanX = Math.max(bounds?.spanX ?? 0, 1);
  const spanY = Math.max(bounds?.spanY ?? 0, 1);
  const spanZ = Math.max(bounds?.spanZ ?? 0, 10);
  const maxSpan = Math.max(spanX, spanY, spanZ);

  const presets = {
    shooter: {
      position: [0, Math.max(spanY * 0.08, 1.2), maxZ + Math.max(spanZ * 0.06, 6)],
      target:   [cx, cy, minZ],
      up:       [0, 1, 0],
      fov:      45,
    },
    side: {
      position: [Math.max(maxSpan * 0.95, 12), cy + spanY * 0.05, cz],
      target:   [cx, cy, cz],
      up:       [0, 1, 0],
      fov:      40,
    },
    top: {
      position: [cx, cy + Math.max(maxSpan * 1.15, 15), cz],
      target:   [cx, cy, cz],
      up:       [0, 0, -1],
      fov:      42,
    },
    target: {
      position: [cx + Math.max(spanX * 0.6, 4), cy + Math.max(spanY * 0.25, 3), minZ - Math.max(spanZ * 0.14, 10)],
      target:   [cx, cy, maxZ],
      up:       [0, 1, 0],
      fov:      45,
    },
    isometric: {
      position: [cx + maxSpan * 0.62, cy + maxSpan * 0.38, cz + maxSpan * 0.62],
      target:   [cx, cy, cz],
      up:       [0, 1, 0],
      fov:      45,
    },
  };
  return presets[presetId] ?? presets.isometric;
}

/** Extract in-range Zero, Peak (Max Ordinate), Mach 1.2 (Transonic), and Mach 1.0 (Subsonic) markers. */
export function extractMilestones(result, projectedPoints) {
  if (!result || !Array.isArray(projectedPoints) || projectedPoints.length === 0) return [];
  const maxRange = projectedPoints[projectedPoints.length - 1].rangeMeters;
  const sos = resultSpeedOfSound(result);
  const velocityRows = projectedPoints.map(p => ({ range: p.rangeMeters, velocity: p.velocityMps }));

  const candidates = [
    { kind: 'zero', label: 'Zero', rangeMeters: result.request?.zeroRangeMeters },
    { kind: 'peak', label: 'Max Ord', rangeMeters: (result.maxOrdinateCm ?? 0) > 0 ? result.maxOrdinateRangeMeters : null },
    { kind: 'transonic', label: 'Mach 1.2', rangeMeters: findMachCrossing(velocityRows, TRANSONIC_MACH, sos) },
    { kind: 'subsonic', label: 'Mach 1.0', rangeMeters: findMachCrossing(velocityRows, SUBSONIC_MACH, sos) },
  ];

  const milestones = [];
  for (const item of candidates) {
    const r = item.rangeMeters;
    if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0 || r > maxRange) continue;
    const state = interpolateFlightState(projectedPoints, r);
    milestones.push({ kind: item.kind, label: item.label, rangeMeters: r, x: state.x, y: state.y, z: state.z });
  }
  return milestones;
}

/** Convert sidebar wind speed + meteorological FROM-bearing to a 3D unit vector + metadata. */
export function computeWindVector3D(windSpeedKph, windDirectionDeg = 90) {
  if (typeof windSpeedKph !== 'number' || !Number.isFinite(windSpeedKph) || windSpeedKph <= 0) return null;
  const rawDeg = typeof windDirectionDeg === 'number' && Number.isFinite(windDirectionDeg) ? windDirectionDeg : 90;
  const fromDeg = ((rawDeg % 360) + 360) % 360;
  const rad = fromDeg * DEG_TO_RAD;
  return {
    dirX: -Math.sin(rad) + 0,
    dirY: 0,
    dirZ: Math.cos(rad) + 0,
    speedKph: windSpeedKph,
    fromDeg,
  };
}

const COMPASS_POINTS = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

/** Map a wind FROM-bearing in degrees to an 8-point cardinal label. */
export function windCompassLabel(fromDeg) {
  const norm = ((fromDeg % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(norm / 45) % 8];
}

/** Build a clean slugified PNG export filename for the active focal round. */
export function buildView3dPngFilename(bulletName) {
  const slug = String(bulletName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'trajectory'}-3d-trajectory.png`;
}
