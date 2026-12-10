/** @jest-environment ./tests/helpers/jest-env-node.cjs */
// ELEV-2 F3: the shared display rules for imported results (contract §6.6, §6.7).
const {
  isElevationTrusted, isWindTrusted, formatUnverified, formatUnverifiedClicks, importNoticeLines,
} = require('../app/provenance.js');

const result = (name, elevation = 'verified', wind = 'verified') =>
  ({ bullet: { name }, provenance: { elevation, wind } });

describe('isElevationTrusted / isWindTrusted', () => {
  test('a computed result has no provenance and is trusted', () => {
    expect(isElevationTrusted({})).toBe(true);
    expect(isWindTrusted({})).toBe(true);
  });

  test.each(['verified', 'corrected'])('%s is trusted', value => {
    expect(isElevationTrusted(result('a', value, 'unverified'))).toBe(true);
    expect(isWindTrusted(result('a', 'unverified', value))).toBe(true);
  });

  test('unverified is hidden, each axis on its own', () => {
    expect(isElevationTrusted(result('a', 'unverified', 'verified'))).toBe(false);
    expect(isWindTrusted(result('a', 'verified', 'unverified'))).toBe(false);
  });

  // D7: fail closed
  const axes = { elevation: 'verified', wind: 'corrected' };

  test('D7: a missing axis is hidden', () => {
    const elevationOnly = { provenance: { elevation: 'verified' } };
    expect(isElevationTrusted(elevationOnly)).toBe(true);
    expect(isWindTrusted(elevationOnly)).toBe(false);
    const windOnly = { provenance: { wind: 'verified' } };
    expect(isElevationTrusted(windOnly)).toBe(false);
    expect(isWindTrusted(windOnly)).toBe(true);
  });

  test('D7: corrected and verified together are both trusted', () => {
    const both = { provenance: { elevation: 'corrected', wind: 'verified' } };
    expect(isElevationTrusted(both)).toBe(true);
    expect(isWindTrusted(both)).toBe(true);
  });

  test.each([
    ['null', null],
    ['an empty object', {}],
    ['the string "verified"', 'verified'],
    ['a boolean', true],
    ['a number', 1],
    ['unknown values', { elevation: 'bogus', wind: 'bogus' }],
    ['values in another case', { elevation: 'Verified', wind: 'CORRECTED' }],
    ['values wrapped in arrays', { elevation: ['verified'], wind: ['verified'] }],
    ['an empty array', []],
    ['an array carrying the axes', Object.assign([], axes)],
    ['a function carrying the axes', Object.assign(() => {}, axes)],
    ['inherited axes', Object.create(axes)],
  ])('D7: %s is hidden', (_label, provenance) => {
    expect(isElevationTrusted({ provenance })).toBe(false);
    expect(isWindTrusted({ provenance })).toBe(false);
  });
});

describe('formatUnverified', () => {
  test.each([
    [3.5, undefined, '±3.5'], [-3.5, undefined, '±3.5'], [12, undefined, '±12'],
    [0, undefined, '0'], [-0, undefined, '0'],
    [-1, 1, '±1.0'], [0.04, 1, '0.0'], [-0.04, 1, '0.0'],
  ])('%p with %p decimals is %s', (value, decimals, expected) => {
    expect(formatUnverified(value, decimals)).toBe(expected);
  });

  test.each([undefined, null, NaN, Infinity])('%p is a dash', value => {
    expect(formatUnverified(value)).toBe('–');
  });
});

describe('formatUnverifiedClicks', () => {
  test.each([
    [5, undefined, '5 L/R?'], [-5, undefined, '5 L/R?'], [0, undefined, '0'],
    [-1.25, 1, '1.3 L/R?'], [2, 1, '2.0 L/R?'], [-0.04, 1, '0.0'],
  ])('%p with %p decimals is %s', (value, decimals, expected) => {
    expect(formatUnverifiedClicks(value, decimals)).toBe(expected);
  });

  test.each([undefined, NaN])('%p is a dash', value => {
    expect(formatUnverifiedClicks(value)).toBe('–');
  });
});

describe('importNoticeLines', () => {
  const FIRST = 'Imported file from an older version of this app.';

  test('is empty when nothing was corrected or hidden', () => {
    expect(importNoticeLines([result('a')])).toEqual([]);
    const migrated = result('b');
    expect(importNoticeLines([migrated], new Set([migrated]))).toEqual([]);
  });

  test('exact strings, in order', () => {
    const corrected = result('Fixed', 'corrected', 'corrected');
    const hidden = result('Hidden', 'unverified', 'unverified');
    expect(importNoticeLines([corrected, hidden], new Set([corrected, hidden]))).toEqual([
      FIRST,
      'Elevation converted to your line of sight for: Fixed.',
      'Wind direction corrected (the file predates the wind fix) for: Fixed.',
      'Elevation hidden for: Hidden. The file does not record enough to convert it safely. Re-run the simulation to see drop and come-ups.',
      'Wind direction unknown for: Hidden. Wind is shown as ± size only. Re-run the simulation to see the direction.',
    ]);
  });

  test('corrections recorded by an earlier import are not reported again', () => {
    expect(importNoticeLines([result('Fixed', 'corrected', 'corrected')])).toEqual([]);
  });

  test('unverified lines apply to any version; a newer file has no older-version line', () => {
    expect(importNoticeLines([result('V2', 'verified', 'unverified')])).toEqual([
      'Wind direction unknown for: V2. Wind is shown as ± size only. Re-run the simulation to see the direction.',
    ]);
  });

  test('the older-version line appears when any listed result was migrated', () => {
    const old = result('Old', 'unverified', 'verified');
    expect(importNoticeLines([result('V2', 'unverified'), old], new Set([old]))[0]).toBe(FIRST);
  });

  test('no older-version line when the migrated result is not listed', () => {
    const old = result('Old');
    expect(importNoticeLines([old, result('V2', 'unverified')], new Set([old]))[0])
      .toMatch(/^Elevation hidden for: V2\./);
  });

  test.each([
    [1, 'A'], [2, 'A, B'], [3, 'A, B, C'], [4, 'A, B, C and 1 more'], [6, 'A, B, C and 3 more'],
  ])('%i names', (count, names) => {
    const results = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, count).map(n => result(n, 'unverified'));
    expect(importNoticeLines(results)[0]).toContain(`Elevation hidden for: ${names}. The file`);
  });

  test('a name with replacement patterns is kept literally', () => {
    expect(importNoticeLines([result('$& $1', 'unverified')])[0]).toContain('for: $& $1.');
  });
});
