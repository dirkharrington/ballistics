// ── Display rules for imported results (ELEV-2) ──────────────────────────────
// contracts/elevation-line-of-sight.md §6.6, §6.7. This is the only implementation
// of the trust rule, and it fails closed: a result without `provenance` was computed
// in this session and is trusted; otherwise an axis is shown only when a provenance
// object itself says exactly that it is verified or corrected.

const UNVERIFIED_DASH = '–';
const NAMES_SHOWN = 3;
const TRUSTED_VALUES = new Set(['verified', 'corrected']);

function _isTrusted(result, axis) {
  const { provenance } = result;
  if (provenance === undefined) return true;
  if (typeof provenance !== 'object' || provenance === null || Array.isArray(provenance)) return false;
  return Object.hasOwn(provenance, axis) && TRUSTED_VALUES.has(provenance[axis]);
}

/** True when drop and elevation values of `result` may be shown. */
export function isElevationTrusted(result) {
  return _isTrusted(result, 'elevation');
}

/** True when the direction (sign) of the wind drift of `result` may be shown. */
export function isWindTrusted(result) {
  return _isTrusted(result, 'wind');
}

function _unsignedText(value, decimals) {
  const magnitude = Math.abs(value);
  return decimals === undefined ? String(magnitude) : magnitude.toFixed(decimals);
}

/**
 * Size of a wind value whose direction is unknown: `±3.5`. A value that rounds to
 * zero is unsigned; a missing value is a dash.
 * @param {number} value
 * @param {number} [decimals]  fixed decimal places; omit to keep the value's own
 * @returns {string}
 */
export function formatUnverified(value, decimals) {
  if (!Number.isFinite(value)) return UNVERIFIED_DASH;
  const text = _unsignedText(value, decimals);
  return Number(text) === 0 ? text : `±${text}`;
}

/**
 * Windage clicks or hold whose direction is unknown: `3 L/R?`.
 * @param {number} value
 * @param {number} [decimals=0]
 * @returns {string}
 */
export function formatUnverifiedClicks(value, decimals = 0) {
  if (!Number.isFinite(value)) return UNVERIFIED_DASH;
  const text = _unsignedText(value, decimals);
  return Number(text) === 0 ? text : `${text} L/R?`;
}

/** Up to three bullet names, then `and {k} more`. */
function _names(results) {
  const shown = results.slice(0, NAMES_SHOWN).map(r => r.bullet.name).join(', ');
  const more = results.length - NAMES_SHOWN;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

/**
 * Plain-text lines for #importNotice. Render them with textContent only: they
 * contain bullet names from the imported file.
 * @param {object[]} results                     imported results, each with `provenance`
 * @param {Set<object>} [correctedThisImport]    results migrated from an older file by this import
 * @returns {string[]} empty when there is nothing to report
 */
export function importNoticeLines(results, correctedThisImport = new Set()) {
  const migrated = results.filter(r => correctedThisImport.has(r));
  const groups = [
    [
      migrated.filter(r => r.provenance.elevation === 'corrected'),
      names => `Elevation converted to your line of sight for: ${names}.`,
    ],
    [
      migrated.filter(r => r.provenance.wind === 'corrected'),
      names => `Wind direction corrected (the file predates the wind fix) for: ${names}.`,
    ],
    [
      results.filter(r => !isElevationTrusted(r)),
      names => `Elevation hidden for: ${names}. The file does not record enough to convert it safely. Re-run the simulation to see drop and come-ups.`,
    ],
    [
      results.filter(r => !isWindTrusted(r)),
      names => `Wind direction unknown for: ${names}. Wind is shown as ± size only. Re-run the simulation to see the direction.`,
    ],
  ].filter(([affected]) => affected.length > 0);

  const lines = groups.map(([affected, line]) => line(_names(affected)));
  const fromOlderVersion = groups.some(([affected]) => affected.some(r => correctedThisImport.has(r)));
  return fromOlderVersion ? ['Imported file from an older version of this app.', ...lines] : lines;
}
