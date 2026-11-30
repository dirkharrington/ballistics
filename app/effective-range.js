/**
 * Terminal / effective range (S25-8): the range at which kinetic energy drops
 * below a minimum for the target game. Pure math, no DOM access.
 *
 * The threshold is always entered in ft-lbf; comparisons are made in joules.
 */

export const J_PER_FTLB = 1.35582;
const M_PER_YARD = 0.9144;

export const EFFECTIVE_RANGE_THRESHOLD_BOUNDS = Object.freeze({ min: 100, max: 5000 });

/** Game presets, value = minimum kinetic energy in ft-lbf. */
export const GAME_PRESETS = Object.freeze({ small: 500, deer: 1500, elk: 2500, bear: 3000 });

/** The engine rounds `rangeMeters` to 0.1 m, so the final point may sit this far short of max range. */
const RANGE_ROUNDING_M = 0.05;

/** Absorbs binary floating-point error before rounding down. */
const FLOAT_SLACK = 1e-6;

/** Absorbs the 2-decimal metric rounding of a max range typed in yards (1001 yd is stored as 915.31 m). */
const LIMIT_SLACK = 0.01;

const NO_DATA = Object.freeze({ status: 'nodata' });

/**
 * @param {number} thresholdFtLb
 * @returns {boolean} true when finite and within bounds
 */
export function isValidThreshold(thresholdFtLb) {
  const { min, max } = EFFECTIVE_RANGE_THRESHOLD_BOUNDS;
  return thresholdFtLb >= min && thresholdFtLb <= max;
}

/**
 * Find where kinetic energy first drops below the threshold, interpolating linearly.
 * Energy exactly equal to the threshold is not "below".
 *
 * Statuses:
 * - `crossed`: drops below at `rangeM` (never past `maxRangeM`)
 * - `muzzle`:  already below at range 0
 * - `beyond`:  still not below at `rangeM`, which is max range, or the last point when data stops short
 * - `nodata`:  invalid threshold, or empty / non-finite / out-of-order data before an answer
 *
 * @param {object[]} points          trajectory points with rangeMeters and energyJoules
 * @param {number}   thresholdFtLb   minimum kinetic energy in ft-lbf
 * @param {number}   [maxRangeM]     requested max range; unknown (imported results) when omitted
 * @returns {{ status: 'crossed'|'muzzle'|'beyond', rangeM: number, energyJ: number } | { status: 'nodata' }}
 */
export function findEffectiveRange(points, thresholdFtLb, maxRangeM) {
  if (!isValidThreshold(thresholdFtLb) || !Array.isArray(points)) return NO_DATA;
  const thresholdJ = thresholdFtLb * J_PER_FTLB;
  const capM = Number.isFinite(maxRangeM) && maxRangeM > 0 ? maxRangeM : Infinity;

  let prev = null;
  for (const point of points) {
    const { rangeMeters: r, energyJoules: e } = point;
    if (!Number.isFinite(r) || !Number.isFinite(e) || r < 0) return NO_DATA;
    if (prev ? r <= prev.rangeMeters : r > capM) return NO_DATA;

    if (e < thresholdJ) {
      // Without a point at the muzzle there is nothing to interpolate from.
      if (!prev) return r === 0 ? { status: 'muzzle', rangeM: 0, energyJ: e } : NO_DATA;
      const t = (prev.energyJoules - thresholdJ) / (prev.energyJoules - e);
      const crossM = prev.rangeMeters + t * (r - prev.rangeMeters);
      if (crossM <= capM) return { status: 'crossed', rangeM: crossM, energyJ: thresholdJ };
    }
    // Engine points can run past max range: stop at the cap.
    if (r >= capM) {
      const energyJ = prev
        ? prev.energyJoules + (capM - prev.rangeMeters) / (r - prev.rangeMeters) * (e - prev.energyJoules)
        : e;
      return { status: 'beyond', rangeM: capM, energyJ };
    }
    prev = point;
  }

  if (!prev) return NO_DATA;
  const reachedCap = prev.rangeMeters >= capM - RANGE_ROUNDING_M;
  return { status: 'beyond', rangeM: reachedCap ? capM : prev.rangeMeters, energyJ: prev.energyJoules };
}

/**
 * Whole display-unit range, rounded down so effective range is never overstated.
 * @param {number} rangeM
 * @param {'metric'|'imperial'} unitSystem
 * @param {boolean} [isLimit] true for a "> max range" value, which tolerates unit round-trip error
 * @returns {number}
 */
export function floorDisplayRange(rangeM, unitSystem, isLimit = false) {
  const value = unitSystem === 'imperial' ? rangeM / M_PER_YARD : rangeM;
  return Math.floor(value + (isLimit ? LIMIT_SLACK : FLOAT_SLACK));
}

/**
 * Whole display-unit energy (J or ft-lbf), rounded down.
 * @param {number} energyJ
 * @param {'metric'|'imperial'} unitSystem
 * @returns {number}
 */
export function floorDisplayEnergy(energyJ, unitSystem) {
  const value = unitSystem === 'imperial' ? energyJ / J_PER_FTLB : energyJ;
  return Math.floor(value + FLOAT_SLACK);
}
