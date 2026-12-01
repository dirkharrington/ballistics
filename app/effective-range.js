/**
 * Terminal / effective range (S25-8): the range at which kinetic energy drops
 * below a minimum for the target game. Pure math, no DOM access.
 *
 * The threshold is always entered in ft-lbf; comparisons are made in joules.
 *
 * No interpolation: kinetic energy falls along a convex curve, so a straight line
 * between two points overstates the range. The answer is the last calculated point
 * still at or above the threshold, which is accurate when the points are close
 * together (see `fineRequest`) and can never overstate.
 */

export const J_PER_FTLB = 1.35582;
const M_PER_YARD = 0.9144;

export const EFFECTIVE_RANGE_THRESHOLD_BOUNDS = Object.freeze({ min: 100, max: 5000 });

/** Game presets, value = minimum kinetic energy in ft-lbf. */
export const GAME_PRESETS = Object.freeze({ small: 500, deer: 1500, elk: 2500, bear: 3000 });

/**
 * Sample spacing for the re-simulation. The engine samples at most once per
 * integration step, so real spacing stays under one metre (and under one yard).
 */
export const FINE_STEP_M = 0.25;

/** How far past max range the re-simulation runs, so a point at or beyond it always exists. */
const OVERRUN_M = 2;

/** Largest `maxRangeMeters` the engine accepts. */
const ENGINE_MAX_RANGE_M = 5000;

/** The engine rounds `rangeMeters` and `energyJoules` to 0.1, so each may be high by half of that. */
export const ENGINE_ROUNDING = Object.freeze({ rangeM: 0.05, energyJ: 0.05 });

/** Stored points are reported as they are. */
const NO_ROUNDING = Object.freeze({ rangeM: 0, energyJ: 0 });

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
 * The finely sampled version of a simulation request. The trajectory itself is
 * unchanged: only the sample spacing and the stopping range differ.
 * @param {object} request  the request a result was simulated with
 * @returns {object}
 */
export function fineRequest(request) {
  return {
    ...request,
    stepMeters:     FINE_STEP_M,
    maxRangeMeters: Math.min(request.maxRangeMeters + OVERRUN_M, ENGINE_MAX_RANGE_M),
  };
}

/** A point's range and energy, lowered by the most that rounding can have raised them. */
function lowerBound(status, rangeMeters, energyJoules, rounding) {
  return {
    status,
    rangeM:  Math.max(0, rangeMeters - rounding.rangeM),
    energyJ: energyJoules - rounding.energyJ,
  };
}

/**
 * Find the last point still at or above the threshold before energy first drops below it.
 * Energy exactly equal to the threshold is not "below".
 *
 * Statuses:
 * - `crossed`: a later point is below; `rangeM` is the last point still at or above
 * - `muzzle`:  already below at range 0
 * - `beyond`:  still at or above at max range; `rangeM` is max range
 * - `short`:   the data end, still at or above, before max range (or max range is unknown)
 * - `nodata`:  invalid threshold, or empty / non-finite / out-of-order data before an answer
 *
 * @param {object[]|Float64Array} data  trajectory points with rangeMeters and energyJoules,
 *                                      or packed [rangeMeters, energyJoules] pairs
 * @param {number}   thresholdFtLb   minimum kinetic energy in ft-lbf
 * @param {object}   [options]
 * @param {number}   [options.maxRangeM]  requested max range; points may run past it
 * @param {{rangeM:number, energyJ:number}} [options.rounding]  `ENGINE_ROUNDING` for engine output
 * @returns {{ status: 'crossed'|'muzzle'|'beyond'|'short', rangeM: number, energyJ: number } | { status: 'nodata' }}
 */
export function findEffectiveRange(data, thresholdFtLb, { maxRangeM, rounding = NO_ROUNDING } = {}) {
  const isPacked = data instanceof Float64Array;
  if (!isValidThreshold(thresholdFtLb) || !(isPacked || Array.isArray(data))) return NO_DATA;
  const minimumJ = thresholdFtLb * J_PER_FTLB + rounding.energyJ;
  const capM = Number.isFinite(maxRangeM) && maxRangeM > 0 ? maxRangeM : Infinity;

  // Read by index, so packed samples are never turned back into point objects.
  const count    = isPacked ? data.length / 2 : data.length;
  const rangeAt  = isPacked ? i => data[2 * i]     : i => data[i].rangeMeters;
  const energyAt = isPacked ? i => data[2 * i + 1] : i => data[i].energyJoules;
  const answer   = (status, i) => lowerBound(status, rangeAt(i), energyAt(i), rounding);

  for (let i = 0; i < count; i++) {
    const r = rangeAt(i);
    const e = energyAt(i);
    if (!Number.isFinite(r) || !Number.isFinite(e) || r < 0 || (i > 0 && r <= rangeAt(i - 1))) return NO_DATA;

    if (e < minimumJ) {
      if (i > 0) return answer('crossed', i - 1);
      // Without a point at the muzzle, nothing is known to be at or above the threshold.
      return r === 0 ? answer('muzzle', i) : NO_DATA;
    }
    if (r - rounding.rangeM >= capM) {
      return { ...answer('beyond', i), rangeM: capM };
    }
  }

  return count > 0 ? answer('short', count - 1) : NO_DATA;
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
