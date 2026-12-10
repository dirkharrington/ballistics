/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

// TEST-4: one boundary table generated from `app/param-schema.js`, run against every
// consumer of the schema, plus a parity test between the schema and the engine's own
// `validate()` (app/physics/engine.ts). Every place the two disagree must be listed in
// ENGINE_DIFFERENCES with the contract that makes it deliberate; an unlisted difference,
// or a listed one that no longer occurs, fails the test.

require('./helpers/memory-storage.js').installMemoryStorage();

const {
  REQUIRED_NUMERIC_PARAMS,
  OPTIONAL_NUMERIC_PARAMS,
  VALID_WIND_DIRS,
  isNumericParamValid,
} = require('../app/param-schema.js');
const { decodeState, URL_PARAM_KEYS } = require('../app/url-state.js');
const { isValidProfile } = require('../app/profiles.js');
const { simulate, TrajectoryInputError } = require('../app/physics/engine.ts');
const { BASE_BULLET } = require('./helpers/physics-fixture.js');

const RULES = { ...REQUIRED_NUMERIC_PARAMS, ...OPTIONAL_NUMERIC_PARAMS };
const EPS = 0.1;

/** Expected schema verdict for `value`, derived from the rule itself (not from the code under test). */
function schemaAccepts(rule, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  const aboveMin = rule.strictMin ? value > rule.min : value >= rule.min;
  return aboveMin && value <= rule.max;
}

/** Boundary cases for one rule: each edge, one step either side, and non-finite or non-number input. */
function boundaryValues(rule) {
  return [rule.min - EPS, rule.min, rule.min + EPS, rule.max - EPS, rule.max, rule.max + EPS,
    -1e9, 1e9, NaN, Infinity, -Infinity, String(rule.max)];
}

const TABLE = Object.entries(RULES).flatMap(([key, rule]) =>
  boundaryValues(rule).map(value => ({ key, value, valid: schemaAccepts(rule, value) })));

const label = v => (typeof v === 'string' ? JSON.stringify(v) : String(v));

describe('boundary table', () => {
  test('covers every schema rule with both accepted and rejected values', () => {
    for (const key of Object.keys(RULES)) {
      const rows = TABLE.filter(r => r.key === key);
      expect(rows.some(r => r.valid)).toBe(true);
      expect(rows.some(r => !r.valid)).toBe(true);
    }
  });

  test.each(Object.keys(RULES))('isNumericParamValid follows the %s rule at every boundary', key => {
    for (const { value, valid } of TABLE.filter(r => r.key === key)) {
      expect([key, label(value), isNumericParamValid(key, value)]).toEqual([key, label(value), valid]);
    }
  });
});

// ── Consumer: share URL (decodeState) ─────────────────────────────────────────
describe('decodeState follows the schema for every numeric URL key', () => {
  const urlNumericKeys = URL_PARAM_KEYS.filter(k => k in RULES);

  test('every numeric URL key has a schema rule, and lat/az stay out of the URL (SEC-LAT-URL)', () => {
    expect(urlNumericKeys.length).toBeGreaterThan(0);
    expect(URL_PARAM_KEYS).not.toContain('latitudeDeg');
    expect(URL_PARAM_KEYS).not.toContain('azimuthDeg');
  });

  test('accepts exactly the finite values the schema accepts', () => {
    for (const { key, value, valid } of TABLE) {
      if (!urlNumericKeys.includes(key) || typeof value !== 'number' || !Number.isFinite(value)) continue;
      // windDir in the URL is restricted to the 8 cardinal steps (strictWindDir).
      const expected = key === 'windDir' ? VALID_WIND_DIRS.includes(value) : valid;
      const decoded = decodeState(`?${key}=${value}`).params[key];
      expect([key, value, decoded]).toEqual([key, value, expected ? value : undefined]);
    }
  });

  test('ignores text that is not a number for every numeric key', () => {
    for (const key of urlNumericKeys) {
      expect([key, decodeState(`?${key}=bad`).params[key]]).toEqual([key, undefined]);
    }
  });
});

// ── Consumer: saved profiles (isValidProfile) ─────────────────────────────────
function validParams(overrides) {
  return {
    bulletIds: ['308-win-168gr'], zero: 100, maxRange: 1000, wind: 16, windDir: 90, altitude: 0,
    temp: 15, step: 25, sightHeight: 38.1, angle: 0, dragModel: 'G1', ...overrides,
  };
}

describe('isValidProfile follows the schema for every numeric parameter', () => {
  test('accepts a profile exactly when the schema accepts each boundary value', () => {
    for (const { key, value, valid } of TABLE) {
      const profile = { name: 'Boundary', params: validParams({ [key]: value }), savedAt: '2026-12-10T00:00:00.000Z' };
      expect([key, label(value), isValidProfile(profile)]).toEqual([key, label(value), valid]);
    }
  });
});

// ── Consumer: physics engine (validate() inside simulate) ─────────────────────
// Schema key → engine field. Every schema key must appear here or in UI_ONLY, so a new
// schema rule forces a decision about the engine.
const ENGINE_FIELD = {
  zero: 'zeroRangeMeters',
  maxRange: 'maxRangeMeters',
  step: 'stepMeters',
  wind: 'windSpeedKph',
  windDir: 'windDirectionDeg',
  altitude: 'altitudeMeters',
  temp: 'temperatureC',
  sightHeight: 'sightHeightMm',
  angle: 'shootingAngleDegrees',
  twistRate: 'twistRateInchesPerTurn',
  latitudeDeg: 'latitudeDeg',
  azimuthDeg: 'azimuthDeg',
  pressureHpa: 'pressureHpa',
  humidityPercent: 'humidityPercent',
};
/** Applied by the UI before the engine sees them, so the engine has no matching field. */
const UI_ONLY = {
  mvSens: 'folded into the effective muzzle velocity before simulate()',
  clickValueCustom: 'scope click value for the DOPE card; never sent to the engine',
};

/**
 * Deliberate differences: the engine accepts values the schema rejects. Each entry names the
 * contract that decides it. Changing any of these is a contract change for the architect.
 */
const ENGINE_DIFFERENCES = {
  wind: {
    engineAccepts: v => v > REQUIRED_NUMERIC_PARAMS.wind.max,
    why: 'contracts/spa1-ts-engine.md rule 7: windSpeedKph >= 0, no upper limit',
  },
  altitude: {
    engineAccepts: v => v > REQUIRED_NUMERIC_PARAMS.altitude.max,
    why: 'contracts/engine-accuracy.md D7 (Q3): simulate() keeps altitude unbounded',
  },
  sightHeight: {
    engineAccepts: v => v <= REQUIRED_NUMERIC_PARAMS.sightHeight.min,
    why: 'contracts/spa1-ts-engine.md: sightHeightMm <= 150 only; 0 is a valid explicit value',
  },
};

const ENGINE_BASE = {
  zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 250, windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
};
/**
 * True when the engine's input validation accepts `value` for `field`. Only an error that names
 * this field counts as a rejection: an extreme accepted value can still make the zero unreachable
 * (a `zeroRangeMeters` error from the zero finder), which is physics, not validation.
 */
function engineAccepts(field, value) {
  try {
    simulate(BASE_BULLET, { ...ENGINE_BASE, [field]: value });
    return true;
  } catch (e) {
    if (!(e instanceof TrajectoryInputError)) throw e;
    return e.field !== field;
  }
}

describe('engine validate() matches the schema except for the listed, contract-backed differences', () => {
  test('every schema key maps to an engine field or is UI-only', () => {
    expect(Object.keys(RULES).sort()).toEqual([...Object.keys(ENGINE_FIELD), ...Object.keys(UI_ONLY)].sort());
  });

  const engineRows = TABLE.filter(r => r.key in ENGINE_FIELD && typeof r.value === 'number');
  /** True when `row` is a value the schema rejects but a listed difference lets the engine accept. */
  const isDeliberate = ({ key, value, valid }) =>
    !valid && Number.isFinite(value) && ENGINE_DIFFERENCES[key]?.engineAccepts(value) === true;

  test.each(Object.keys(ENGINE_FIELD))('engine %s matches the schema at every boundary', key => {
    for (const row of engineRows.filter(r => r.key === key)) {
      const expected = row.valid || isDeliberate(row);
      expect([key, label(row.value), engineAccepts(ENGINE_FIELD[key], row.value)]).toEqual([key, label(row.value), expected]);
    }
  });

  test('every listed difference still occurs and cites a contract', () => {
    for (const [key, diff] of Object.entries(ENGINE_DIFFERENCES)) {
      const rows = engineRows.filter(r => r.key === key && isDeliberate(r));
      expect([key, rows.length > 0]).toEqual([key, true]);
      for (const r of rows) expect([key, r.value, engineAccepts(ENGINE_FIELD[key], r.value)]).toEqual([key, r.value, true]);
      expect(diff.why).toMatch(/^contracts\//);
    }
  });

  test('a non-number is rejected by the engine for every field', () => {
    for (const field of Object.values(ENGINE_FIELD)) {
      expect([field, engineAccepts(field, '100')]).toEqual([field, false]);
    }
  });
});
