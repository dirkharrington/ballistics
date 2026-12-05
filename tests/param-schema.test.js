/** @jest-environment node */
'use strict';

const {
  DRAG_MODELS,
  VALID_WIND_DIRS,
  UNIT_SYSTEM_VALUES,
  VALID_TABS,
  REQUIRED_NUMERIC_PARAMS,
  OPTIONAL_NUMERIC_PARAMS,
  isNumericParamValid,
  isParamValid,
  validateEnvExtras,
} = require('../app/param-schema.js');

describe('param-schema constants', () => {
  test('exposes frozen enum sets and parameter rules', () => {
    expect(DRAG_MODELS).toEqual(['G1', 'G5', 'G7']);
    expect(VALID_WIND_DIRS).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(UNIT_SYSTEM_VALUES).toEqual(['metric', 'imperial']);
    expect(VALID_TABS).toEqual(['charts', 'data', 'tools', '3d']);
    expect(Object.isFrozen(REQUIRED_NUMERIC_PARAMS)).toBe(true);
    expect(Object.isFrozen(OPTIONAL_NUMERIC_PARAMS)).toBe(true);
  });
});

describe('isNumericParamValid', () => {
  test('validates strictMin and inclusive bounds plus unknown/non-finite inputs', () => {
    expect(isNumericParamValid('unknown', 10)).toBe(false);
    expect(isNumericParamValid('zero', '100')).toBe(false);
    expect(isNumericParamValid('zero', NaN)).toBe(false);
    expect(isNumericParamValid('zero', 0)).toBe(false);
    expect(isNumericParamValid('zero', 0.1)).toBe(true);
    expect(isNumericParamValid('zero', 3000)).toBe(true);
    expect(isNumericParamValid('zero', 3000.1)).toBe(false);

    expect(isNumericParamValid('wind', -0.1)).toBe(false);
    expect(isNumericParamValid('wind', 0)).toBe(true);
    expect(isNumericParamValid('wind', 200)).toBe(true);
    expect(isNumericParamValid('wind', 200.1)).toBe(false);
  });
});

describe('isParamValid', () => {
  test('validates enums, strictWindDir mode, and numeric fallback', () => {
    expect(isParamValid('dragModel', 'G1')).toBe(true);
    expect(isParamValid('dragModel', 'G2')).toBe(false);
    expect(isParamValid('clickValue', '0.25moa')).toBe(true);
    expect(isParamValid('clickValue', 'bogus')).toBe(false);
    expect(isParamValid('units', 'imperial')).toBe(true);
    expect(isParamValid('units', 'kelvin')).toBe(false);
    expect(isParamValid('tab', 'tools')).toBe(true);
    expect(isParamValid('tab', '3d')).toBe(true);
    expect(isParamValid('tab', 'bogus')).toBe(false);

    expect(isParamValid('windDir', 90, { strictWindDir: true })).toBe(true);
    expect(isParamValid('windDir', 42, { strictWindDir: true })).toBe(false);
    expect(isParamValid('windDir', '90', { strictWindDir: true })).toBe(false);
    expect(isParamValid('windDir', 42)).toBe(true);
    expect(isParamValid('windDir', 361)).toBe(false);

    expect(isParamValid('mvSens', -5.5)).toBe(true);
    expect(isParamValid('mvSens', 6)).toBe(false);
  });
});

describe('validateEnvExtras', () => {
  test('returns null when omitted or valid and returns specific range errors', () => {
    expect(validateEnvExtras()).toBeNull();
    expect(validateEnvExtras({
      latitudeDeg: 45,
      azimuthDeg: 180,
      pressureHpa: 1013.25,
      humidityPercent: 50,
    })).toBeNull();

    expect(validateEnvExtras({ latitudeDeg: 95 })).toBe('Latitude must be between −90 and 90.');
    expect(validateEnvExtras({ azimuthDeg: -1 })).toBe('Azimuth must be between 0 and 360.');
    expect(validateEnvExtras({ pressureHpa: 499 })).toBe('Pressure must be between 500 and 1100 hPa.');
    expect(validateEnvExtras({ humidityPercent: 101 })).toBe('Humidity must be between 0 and 100%.');
  });
});
