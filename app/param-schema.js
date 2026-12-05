/**
 * Unified simulation parameter schema shared across URL state, saved profiles,
 * and UI validation.
 *
 * Intentional consumer differences:
 * - `windDir`: URL state restricts to cardinal 45° steps (`VALID_WIND_DIRS`,
 *   `strictWindDir: true`), while profiles accept any finite angle in `[0, 360]`.
 * - `latitudeDeg` / `azimuthDeg`: validated for profiles and UI inputs, but
 *   intentionally excluded from URL serialization per `SEC-LAT-URL`.
 */
import { CLICK_VALUE_IDS } from './clicks.js';
import { UNIT_SYSTEMS } from './units.js';

export const DRAG_MODELS = Object.freeze(['G1', 'G5', 'G7']);
export const VALID_WIND_DIRS = Object.freeze([0, 45, 90, 135, 180, 225, 270, 315]);
export const UNIT_SYSTEM_VALUES = Object.freeze([UNIT_SYSTEMS.METRIC, UNIT_SYSTEMS.IMPERIAL]);
export const VALID_TABS = Object.freeze(['charts', 'data', 'tools', '3d']);

const _WIND_DIR_SET = new Set(VALID_WIND_DIRS);
const _CLICK_VALUE_SET = new Set(CLICK_VALUE_IDS);
const _TAB_SET = new Set(VALID_TABS);

export const REQUIRED_NUMERIC_PARAMS = Object.freeze({
  zero:        Object.freeze({ min: 0,    max: 3000,  strictMin: true }),
  maxRange:    Object.freeze({ min: 0,    max: 5000,  strictMin: true }),
  wind:        Object.freeze({ min: 0,    max: 200,   strictMin: false }),
  windDir:     Object.freeze({ min: 0,    max: 360,   strictMin: false }),
  altitude:    Object.freeze({ min: 0,    max: 10000, strictMin: false }),
  temp:        Object.freeze({ min: -50,  max: 60,    strictMin: false }),
  step:        Object.freeze({ min: 0,    max: 500,   strictMin: true }),
  sightHeight: Object.freeze({ min: 0,    max: 150,   strictMin: true }),
  angle:       Object.freeze({ min: -45,  max: 45,    strictMin: false }),
});

export const OPTIONAL_NUMERIC_PARAMS = Object.freeze({
  twistRate:        Object.freeze({ min: 1,    max: 100,  strictMin: false }),
  latitudeDeg:      Object.freeze({ min: -90,  max: 90,   strictMin: false }),
  azimuthDeg:       Object.freeze({ min: 0,    max: 360,  strictMin: false }),
  pressureHpa:      Object.freeze({ min: 500,  max: 1100, strictMin: false }),
  humidityPercent:  Object.freeze({ min: 0,    max: 100,  strictMin: false }),
  clickValueCustom: Object.freeze({ min: 0,    max: 100,  strictMin: true }),
  mvSens:           Object.freeze({ min: -5.5, max: 5.5,  strictMin: false }),
});

/** Check whether `value` satisfies the numeric range rule for `key`. */
export function isNumericParamValid(key, value) {
  const rule = REQUIRED_NUMERIC_PARAMS[key] ?? OPTIONAL_NUMERIC_PARAMS[key];
  if (!rule || typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (rule.strictMin ? !(value > rule.min) : !(value >= rule.min)) return false;
  return value <= rule.max;
}

/** Validate a parameter value against enum or numeric schema rules. */
export function isParamValid(key, value, { strictWindDir = false } = {}) {
  if (key === 'dragModel') return DRAG_MODELS.includes(value);
  if (key === 'clickValue') return _CLICK_VALUE_SET.has(value);
  if (key === 'units') return UNIT_SYSTEM_VALUES.includes(value);
  if (key === 'tab') return _TAB_SET.has(value);
  if (key === 'windDir' && strictWindDir) {
    return typeof value === 'number' && _WIND_DIR_SET.has(value);
  }
  return isNumericParamValid(key, value);
}

/** Validate optional environmental inputs and return the first user-facing error or null. */
export function validateEnvExtras({
  latitudeDeg = null,
  azimuthDeg = null,
  pressureHpa = null,
  humidityPercent = null,
} = {}) {
  if (latitudeDeg !== null && !isNumericParamValid('latitudeDeg', latitudeDeg)) {
    return 'Latitude must be between −90 and 90.';
  }
  if (azimuthDeg !== null && !isNumericParamValid('azimuthDeg', azimuthDeg)) {
    return 'Azimuth must be between 0 and 360.';
  }
  if (pressureHpa !== null && !isNumericParamValid('pressureHpa', pressureHpa)) {
    return 'Pressure must be between 500 and 1100 hPa.';
  }
  if (humidityPercent !== null && !isNumericParamValid('humidityPercent', humidityPercent)) {
    return 'Humidity must be between 0 and 100%.';
  }
  return null;
}
