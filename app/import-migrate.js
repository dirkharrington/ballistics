// ── Result-file versions and legacy import migration (ELEV-2) ────────────────
// contracts/elevation-line-of-sight.md §6.2–§6.5. Imported by io.js only, so it
// stays in the lazy io chunk.
//
// Safety rule: a legacy value is corrected only when every condition holds.
// Anything else is marked `unverified`, which hides it. Never guess.
//
// The file is untrusted: `exportVersion`, `provenance` and `request` are read by
// name from own properties, type-checked, and never copied or kept.

/** Format version written by exportJSON: drop is measured from the line of sight. */
export const EXPORT_VERSION = 2;

export const IMPORT_NEWER_MSG =
  'Import failed: this file was made by a newer version of the app. Reload the page to update, then try again.';
export const IMPORT_BAD_VERSION_MSG = 'Import failed: unrecognised exportVersion.';

const PROVENANCE_VALUES = new Set(['verified', 'corrected', 'unverified']);
const REQUEST_FIELDS = [
  'zeroRangeMeters', 'sightHeightMm', 'shootingAngleDegrees', 'windSpeedKph', 'windDirectionDeg',
];

/** Sight height the engine used when a request had none. */
const DEFAULT_SIGHT_HEIGHT_MM = 38.1;
const MAX_SIGHT_HEIGHT_MM = 150;
const MAX_LEGACY_ZERO_METERS = 3000;
/** A point this close to the zero must exist. */
const MAX_ZERO_NODE_DISTANCE_METERS = 1;
/** Farthest an outer interpolation point may lie from the middle one: any step up to 100 m. */
const MAX_NODE_GAP_METERS = 101;
/** Absorbs binary floating-point error in differences of decimal ranges. */
const RANGE_EPSILON_METERS = 1e-9;

function _isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function _own(object, key) {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/**
 * The request fields classification may use. Absent or null fields are left out;
 * a present field that is not a finite number becomes NaN, which fails every rule.
 */
function _readRequest(request) {
  const fields = {};
  if (!_isPlainObject(request)) return fields;
  for (const name of REQUEST_FIELDS) {
    const value = _own(request, name);
    if (value === undefined || value === null) continue;
    fields[name] = Number.isFinite(value) ? value : NaN;
  }
  return fields;
}

/**
 * Bore-line drop is 0 at the muzzle and never positive. Ranges must also rise
 * strictly, as the engine writes them, so that interpolation is well defined.
 */
function _isBoreLineShaped(points) {
  return points[0].rangeMeters === 0 && points[0].dropCm === 0
    && points.every((p, i) => p.dropCm <= 0 && (i === 0 || p.rangeMeters > points[i - 1].rangeMeters));
}

/** The three points around the zero, or null when they cannot support a correction. */
function _zeroNodes(points, zeroM) {
  const distance = p => Math.abs(p.rangeMeters - zeroM);
  let nearest = 0;
  for (let i = 1; i < points.length; i++) {
    if (distance(points[i]) < distance(points[nearest])) nearest = i;
  }
  if (distance(points[nearest]) > MAX_ZERO_NODE_DISTANCE_METERS + RANGE_EPSILON_METERS) return null;
  const middle = Math.min(Math.max(nearest, 1), points.length - 2);
  const nodes = points.slice(middle - 1, middle + 2);
  const [before, centre, after] = nodes.map(p => p.rangeMeters);
  const tooFar = gap => gap > MAX_NODE_GAP_METERS + RANGE_EPSILON_METERS;
  return tooFar(centre - before) || tooFar(after - centre) ? null : nodes;
}

/** Lagrange quadratic through three points, evaluated at `x`. */
function _dropAt([a, b, c], x) {
  const term = (p, q, r) => p.dropCm * ((x - q.rangeMeters) * (x - r.rangeMeters))
    / ((p.rangeMeters - q.rangeMeters) * (p.rangeMeters - r.rangeMeters));
  return term(a, b, c) + term(b, a, c) + term(c, a, b);
}

/**
 * Convert a legacy bore-line `dropCm` to a line-of-sight path (§6.3).
 * @param {object[]} points   sanitised points
 * @param {unknown}  request  the file's raw `request`
 * @returns {{ points: object[], maxOrdinateCm: number, maxOrdinateRangeMeters: number }|null}
 *          null when the file does not meet every condition; nothing is changed then
 */
export function correctLegacyElevation(points, request) {
  const fields = _readRequest(request);
  const zeroM = fields.zeroRangeMeters;
  const sightMm = fields.sightHeightMm ?? DEFAULT_SIGHT_HEIGHT_MM;
  const angle = fields.shootingAngleDegrees ?? 0;
  if (!(zeroM > 0 && zeroM <= MAX_LEGACY_ZERO_METERS)) return null;       // E1
  if (!(sightMm > 0 && sightMm <= MAX_SIGHT_HEIGHT_MM)) return null;      // E2
  if (angle !== 0) return null;                                           // E3
  if (points.length < 3) return null;                                     // E5
  if (!_isBoreLineShaped(points)) return null;                            // E4
  const nodes = _zeroNodes(points, zeroM);                                // E5
  if (nodes === null) return null;

  const sightCm = sightMm / 10;
  const slopeCmPerM = (sightCm - _dropAt(nodes, zeroM)) / zeroM;
  const corrected = points.map(p => ({
    ...p,
    dropCm: Math.round((p.dropCm + slopeCmPerM * p.rangeMeters - sightCm) * 10) / 10 + 0,
  }));
  // Absurdly large values can overflow; hide those rather than show them.
  if (!corrected.every(p => Number.isFinite(p.dropCm))) return null;

  const peak = corrected.reduce((best, p) => (p.dropCm > best.dropCm ? p : best));
  return {
    points: corrected,
    maxOrdinateCm: peak.dropCm,
    maxOrdinateRangeMeters: peak.rangeMeters,
  };
}

/**
 * Decide whether a legacy file's wind drift has today's sign, the reversed one, or
 * one that cannot be known (§6.4).
 * @param {object[]} points   sanitised points
 * @param {unknown}  request  the file's raw `request`
 * @returns {{ wind: 'verified'|'corrected'|'unverified', points: object[] }}
 */
export function classifyLegacyWind(points, request) {
  const drifts = points.map(p => p.windDriftCm).filter(v => v !== undefined && v !== 0);
  if (drifts.length === 0) return { wind: 'verified', points };
  const unknown = { wind: 'unverified', points };

  const fields = _readRequest(request);
  // No request, or a speed that is missing, invalid or zero.
  if (!(fields.windSpeedKph > 0)) return unknown;
  const direction = fields.windDirectionDeg ?? 90;
  if (!(direction >= 0 && direction <= 360)) return unknown;
  const crosswind = Math.sin(direction * Math.PI / 180);
  if (Math.abs(crosswind) < 1e-9) return unknown;

  // Wind from the right (positive sine) pushes left, which is negative drift.
  const expected = -Math.sign(crosswind);
  if (drifts.every(v => Math.sign(v) === expected)) return { wind: 'verified', points };
  if (!drifts.every(v => Math.sign(v) === -expected)) return unknown;
  return {
    wind: 'corrected',
    points: points.map(p => (p.windDriftCm === undefined ? p : { ...p, windDriftCm: -p.windDriftCm + 0 })),
  };
}

/** Provenance of a version-2 file: its own claim, read defensively. */
function _readProvenance(item) {
  if (!Object.hasOwn(item, 'provenance')) {
    return Object.freeze({ elevation: 'verified', wind: 'verified' });
  }
  const claimed = item.provenance;
  const axis = name => {
    const value = _isPlainObject(claimed) ? _own(claimed, name) : undefined;
    return PROVENANCE_VALUES.has(value) ? value : 'unverified';
  };
  return Object.freeze({ elevation: axis('elevation'), wind: axis('wind') });
}

function _migrateLegacy(item, result) {
  const request = _own(item, 'request');
  const elevation = correctLegacyElevation(result.points, request);
  const wind = classifyLegacyWind(elevation?.points ?? result.points, request);
  return {
    ...result,
    ...elevation,
    points: wind.points,
    provenance: Object.freeze({
      elevation: elevation ? 'corrected' : 'unverified',
      wind: wind.wind,
    }),
  };
}

/**
 * Apply the file's format version to one sanitised result (§6.2).
 * @param {object} item    the raw parsed result
 * @param {object} result  the sanitised copy of it
 * @returns {{ error: string }|{ result: object, migrated: boolean }} `error` fails
 *          the whole import; `migrated` marks a result read from an older file
 */
export function classifyImportedResult(item, result) {
  if (!Object.hasOwn(item, 'exportVersion')) {
    return { result: _migrateLegacy(item, result), migrated: true };
  }
  const version = item.exportVersion;
  if (version === EXPORT_VERSION) {
    return { result: { ...result, provenance: _readProvenance(item) }, migrated: false };
  }
  return {
    error: Number.isInteger(version) && version > EXPORT_VERSION ? IMPORT_NEWER_MSG : IMPORT_BAD_VERSION_MSG,
  };
}
