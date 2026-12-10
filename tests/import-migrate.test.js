/** @jest-environment ./tests/helpers/jest-env-node.cjs */
// ELEV-2: result-file versions and legacy migration (contract §6, tests I1–I17, I20).
// Every number here is stored data from an older export or is computed by hand from the
// contract's rules. Nothing depends on the current physics engine or the golden fixture.
const {
  EXPORT_VERSION, IMPORT_NEWER_MSG, IMPORT_BAD_VERSION_MSG,
  classifyImportedResult, correctLegacyElevation, classifyLegacyWind,
} = require('../app/import-migrate.js');
const io = require('../app/io.js');
const { importNoticeLines } = require('../app/provenance.js');
const FIXTURE = require('./fixtures/legacy-export-v1.json');

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const origFileReader = global.FileReader;
afterEach(() => { global.FileReader = origFileReader; });

const clone = value => JSON.parse(JSON.stringify(value));
/** A fresh copy of the legacy export: .223 Rem, 100 m zero, 38.1 mm sight, 90° wind. */
const legacy = () => clone(FIXTURE)[0];

/** Run the real importer over a payload (object or raw text). */
async function importPayload(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  global.FileReader = jest.fn(() => {
    const reader = { readAsText: () => reader.onload({ target: { result: text } }) };
    return reader;
  });
  const setError = jest.fn();
  const onImported = jest.fn();
  await io.importResultsFromFile({ size: text.length }, { hexColorRe: HEX_COLOR_RE, setError, onImported });
  const [results, migrated] = onImported.mock.calls[0] ?? [];
  return { results, migrated, setError, onImported };
}

const importOne = async item => (await importPayload([item])).results[0];

/** Export results with the real exporter and return the file text. */
function exportText(results) {
  const origBlob = global.Blob;
  const origDoc = global.document;
  const parts = [];
  global.Blob = jest.fn(p => { parts.push(p[0]); return {}; });
  global.URL.createObjectURL = jest.fn(() => 'blob:x');
  global.URL.revokeObjectURL = jest.fn();
  global.document = { createElement: () => ({ click: jest.fn(), href: '', download: '' }) };
  try {
    io.exportJSON(results);
  } finally {
    global.Blob = origBlob;
    global.document = origDoc;
  }
  return parts[0];
}

const VECTOR_RANGES = [0, 25.2, 50.4, 75.2, 100.3, 125.3, 200.2, 300.1, 400.1, 500.1, 600.1, 1000];
const VECTOR_LEGACY = [0, -0.3, -1.4, -3.1, -5.6, -9.0, -24.9, -62.9, -127.1, -229, -385.3, -1983.9];
const VECTOR_CORRECTED = [-3.8, -1.7, -0.5, 0.1, 0, -1.1, -9.9, -38.6, -93.4, -185.9, -332.9, -1894];

const dropsAt = (points, ranges) => ranges.map(r => points.find(p => p.rangeMeters === r).dropCm);

/** Bore-shaped points at the given ranges: 0 at the muzzle, then falling. */
const boreShaped = ranges => ranges.map(r => ({ rangeMeters: r, dropCm: r === 0 ? 0 : -(r * r) / 2000 }));

// ── Version handling ─────────────────────────────────────────────────────────

describe('I1: version-2 files', () => {
  test('import unchanged, with provenance verified on both axes', async () => {
    const item = { exportVersion: 2, ...legacy() };
    const { results, migrated } = await importPayload([item]);
    expect(results[0].points).toEqual(item.points);
    expect(results[0].maxOrdinateCm).toBe(item.maxOrdinateCm);
    expect(results[0].maxOrdinateRangeMeters).toBe(item.maxOrdinateRangeMeters);
    expect(results[0].provenance).toEqual({ elevation: 'verified', wind: 'verified' });
    expect(migrated.size).toBe(0);
    expect(Object.isFrozen(results[0].provenance)).toBe(true);
  });

  test('are never corrected again, even when bore-shaped with reversed wind', async () => {
    const item = { exportVersion: 2, ...legacy() };
    item.points.forEach(p => { p.windDriftCm = -p.windDriftCm + 0; });
    const result = await importOne(item);
    expect(result.points).toEqual(item.points);
  });

  test('keep the axis values they claim', async () => {
    const result = await importOne({
      exportVersion: 2, ...legacy(), provenance: { elevation: 'corrected', wind: 'unverified' },
    });
    expect(result.provenance).toEqual({ elevation: 'corrected', wind: 'unverified' });
    expect(Object.isFrozen(result.provenance)).toBe(true);
  });

  test('the format version written is 2', () => {
    expect(EXPORT_VERSION).toBe(2);
  });
});

describe('I2: malformed version-2 provenance is distrusted', () => {
  const both = { elevation: 'unverified', wind: 'unverified' };
  test.each([
    ['a string', 'bogus', both],
    ['null', null, both],
    ['an array', [], both],
    ['a number', 1, both],
    ['an empty object', {}, both],
    ['a bad elevation value', { elevation: 'yes', wind: 'verified' }, { elevation: 'unverified', wind: 'verified' }],
    ['a missing wind', { elevation: 'verified' }, { elevation: 'verified', wind: 'unverified' }],
    ['unknown keys', { elevation: 'verified', wind: 'corrected', spin: 'bogus' }, { elevation: 'verified', wind: 'corrected' }],
  ])('%s', async (_label, provenance, expected) => {
    const result = await importOne({ exportVersion: 2, ...legacy(), provenance });
    expect(result.provenance).toStrictEqual(expected);
  });

  test('an array carrying axis properties is not a provenance object', () => {
    const provenance = Object.assign([], { elevation: 'verified', wind: 'verified' });
    const { result } = classifyImportedResult({ exportVersion: 2, provenance }, { points: [] });
    expect(result.provenance).toEqual(both);
  });

  test('inherited axis properties are ignored', () => {
    const provenance = Object.create({ elevation: 'verified', wind: 'verified' });
    const { result } = classifyImportedResult({ exportVersion: 2, provenance }, { points: [] });
    expect(result.provenance).toEqual(both);
  });
});

describe('I3 / I4: unsupported versions fail the whole import', () => {
  test.each(['3', '99'])('I3: exportVersion %s is from a newer app', async version => {
    const text = `[{"exportVersion":2,"bullet":{"id":"a","name":"A"},"points":[]},`
      + `{"exportVersion":${version},"bullet":{"id":"b","name":"B"},"points":[]}]`;
    const { setError, onImported } = await importPayload(text);
    expect(setError.mock.calls).toEqual([[IMPORT_NEWER_MSG]]);
    expect(onImported).not.toHaveBeenCalled();
  });

  test.each(['"2"', '"3"', '1', '0', '2.5', 'null', '-1', '1e999', 'true', '[2]', '{}'])(
    'I4: exportVersion %s is unrecognised', async version => {
      const { setError, onImported } = await importPayload(
        `[{"exportVersion":${version},"bullet":{"id":"a","name":"A"},"points":[]}]`,
      );
      expect(setError.mock.calls).toEqual([[IMPORT_BAD_VERSION_MSG]]);
      expect(onImported).not.toHaveBeenCalled();
    },
  );

  test('messages match the contract', () => {
    expect(IMPORT_NEWER_MSG).toBe('Import failed: this file was made by a newer version of the app. Reload the page to update, then try again.');
    expect(IMPORT_BAD_VERSION_MSG).toBe('Import failed: unrecognised exportVersion.');
  });
});

// ── Legacy elevation ─────────────────────────────────────────────────────────

describe('I5: legacy elevation correction', () => {
  test('the fixture holds the contract vector before correction', () => {
    expect(dropsAt(legacy().points, VECTOR_RANGES)).toEqual(VECTOR_LEGACY);
    expect(legacy()).not.toHaveProperty('exportVersion');
  });

  test('converts every vector point exactly', async () => {
    const { results, migrated } = await importPayload([legacy()]);
    const [result] = results;
    expect(dropsAt(result.points, VECTOR_RANGES)).toEqual(VECTOR_CORRECTED);
    expect(result.provenance).toEqual({ elevation: 'corrected', wind: 'verified' });
    expect(migrated.has(result)).toBe(true);
    expect(Object.isFrozen(result.provenance)).toBe(true);
    // Zero, not minus zero
    expect(Object.is(result.points.find(p => p.rangeMeters === 100.3).dropCm, 0)).toBe(true);
  });

  test('over the twelve vector points the max ordinate is 0.1 cm at 75.2 m', () => {
    const points = VECTOR_RANGES.map((rangeMeters, i) => ({ rangeMeters, dropCm: VECTOR_LEGACY[i] }));
    const corrected = correctLegacyElevation(points, legacy().request);
    expect(corrected.points.map(p => p.dropCm)).toEqual(VECTOR_CORRECTED);
    expect(corrected.maxOrdinateCm).toBe(0.1);
    expect(corrected.maxOrdinateRangeMeters).toBe(75.2);
  });

  test('replaces the stored max ordinate, and touches no other value', async () => {
    const source = legacy();
    const result = await importOne(source);
    const peak = result.points.reduce((a, b) => (b.dropCm > a.dropCm ? b : a));
    expect(result.maxOrdinateCm).toBe(peak.dropCm);
    expect(result.maxOrdinateRangeMeters).toBe(peak.rangeMeters);
    expect(result.supersonicLimitMeters).toBe(source.supersonicLimitMeters);
    expect(result.points.map(({ dropCm, ...rest }) => rest))
      .toEqual(source.points.map(({ dropCm, ...rest }) => rest));
  });

  test('the first of two equal peaks wins', () => {
    const points = [[0, 0], [50, 0], [100, 0], [150, -1.9]]
      .map(([rangeMeters, dropCm]) => ({ rangeMeters, dropCm }));
    const corrected = correctLegacyElevation(points, { zeroRangeMeters: 100 });
    // k = 3.81 / 100, so 100 m → 0 and 150 m → -1.9 + 0.0381 × 150 − 3.81 = 0.005 → 0
    expect(corrected.points.map(p => p.dropCm)).toEqual([-3.8, -1.9, 0, 0]);
    expect(corrected.maxOrdinateRangeMeters).toBe(100);
  });

  test('does not modify the points it was given', () => {
    const { points, request } = legacy();
    const before = clone(points);
    correctLegacyElevation(points, request);
    expect(points).toEqual(before);
  });

  test('classifies 10 results of 2000 points in under 500 ms', () => {
    const points = Array.from({ length: 2000 }, (_, i) => ({
      rangeMeters: i * 0.5, dropCm: i === 0 ? 0 : -((i * 0.5) ** 2) / 500, windDriftCm: -i / 10,
    }));
    const item = { request: { zeroRangeMeters: 100, windSpeedKph: 10 } };
    const started = performance.now();
    let last;
    for (let i = 0; i < 10; i++) last = classifyImportedResult(item, { points }).result;
    expect(performance.now() - started).toBeLessThan(500);
    expect(last.provenance).toEqual({ elevation: 'corrected', wind: 'verified' });
  });
});

describe('I6: legacy elevation that cannot be converted safely is hidden and left alone', () => {
  /** The item must import as unverified with its stored drops and summary values. */
  async function expectHidden(item) {
    const source = clone(item);
    const result = await importOne(item);
    expect(result.provenance.elevation).toBe('unverified');
    expect(result.points.map(p => p.dropCm)).toEqual(source.points.map(p => p.dropCm));
    expect(result.maxOrdinateCm).toBe(source.maxOrdinateCm);
    expect(result.maxOrdinateRangeMeters).toBe(source.maxOrdinateRangeMeters);
  }
  const withRequest = patch => {
    const item = legacy();
    Object.assign(item.request, patch);
    return item;
  };

  test('(a) no request', async () => {
    const item = legacy();
    delete item.request;
    await expectHidden(item);
  });

  test.each([['null', null], ['a string', 'zero 100'], ['a number', 100]])('(a) request is %s', async (_l, request) => {
    await expectHidden({ ...legacy(), request });
  });

  test('(a) an array request is not a request', () => {
    const request = Object.assign([], legacy().request);
    expect(correctLegacyElevation(legacy().points, request)).toBeNull();
  });

  test('(a) inherited request fields are ignored', () => {
    expect(correctLegacyElevation(legacy().points, Object.create(legacy().request))).toBeNull();
  });

  test.each([-30, 20, 0.001, '0', false])('(b) shooting angle %p', async shootingAngleDegrees => {
    await expectHidden(withRequest({ shootingAngleDegrees }));
  });

  test.each([undefined, null, 0, -0])('(b) shooting angle %p is level fire', async shootingAngleDegrees => {
    const result = await importOne(withRequest({ shootingAngleDegrees }));
    expect(result.provenance.elevation).toBe('corrected');
  });

  test('(c) one point above the bore line', async () => {
    const item = legacy();
    item.points[2].dropCm = 0.1;
    await expectHidden(item);
  });

  test('(c) a point with no drop', async () => {
    const item = legacy();
    delete item.points[20].dropCm;
    await expectHidden(item);
  });

  test('(d) a muzzle drop of -3.8: already line-of-sight data', async () => {
    const item = legacy();
    item.points[0].dropCm = -3.8;
    await expectHidden(item);
  });

  test('(d) a corrected export stripped of its version is not corrected twice', async () => {
    const first = await importOne(legacy());
    await expectHidden({
      ...legacy(), points: first.points,
      maxOrdinateCm: first.maxOrdinateCm, maxOrdinateRangeMeters: first.maxOrdinateRangeMeters,
    });
  });

  test('(d) data that does not start at the muzzle', async () => {
    const item = legacy();
    item.points[0].rangeMeters = 5;
    await expectHidden(item);
  });

  test.each([
    ['out of order', points => { [points[20], points[21]] = [points[21], points[20]]; }],
    ['repeated', points => { points[21].rangeMeters = points[20].rangeMeters; }],
    ['missing', points => { delete points[20].rangeMeters; }],
  ])('ranges that are %s', async (_label, damage) => {
    const item = legacy();
    damage(item.points);
    await expectHidden(item);
  });

  test('(e) step 30 m with a 100 m zero: no point near the zero', async () => {
    await expectHidden({ ...legacy(), points: boreShaped([0, 30, 60, 90, 120, 150]) });
  });

  test.each([[0], [1], [2]])('(f) only %i points', async count => {
    await expectHidden({ ...legacy(), points: boreShaped([0, 100]).slice(0, count) });
  });

  test.each([0, -5, 150.1, 200, '38.1', true])('(g) sight height %p', async sightHeightMm => {
    await expectHidden(withRequest({ sightHeightMm }));
  });

  test.each([150, 0.1])('(g) sight height %p is usable', async sightHeightMm => {
    const result = await importOne(withRequest({ sightHeightMm }));
    expect(result.provenance.elevation).toBe('corrected');
    expect(result.points[0].dropCm).toBe(Math.round(-sightHeightMm) / 10 + 0);
  });

  test.each([undefined, 0, 'NaN', '100', null])('(h) zero range %p', async zeroRangeMeters => {
    await expectHidden(withRequest({ zeroRangeMeters }));
  });

  test('(h) a negative zero, even with a point within 1 m of it', async () => {
    await expectHidden(withRequest({ zeroRangeMeters: -0.5 }));
  });

  test('(h) a zero beyond 3000 m, even with a point on it', async () => {
    await expectHidden({
      ...legacy(), request: { zeroRangeMeters: 3001 }, points: boreShaped([0, 2950, 3001, 3050]),
    });
  });

  test('(h) a 3000 m zero is usable', () => {
    const corrected = correctLegacyElevation(boreShaped([0, 2950, 3000, 3050]), { zeroRangeMeters: 3000 });
    expect(corrected.points[2].dropCm).toBe(0);
  });

  test('values too large to convert are hidden rather than shown as infinite', async () => {
    await expectHidden({
      ...legacy(),
      points: [
        { rangeMeters: 0, dropCm: 0 }, { rangeMeters: 100, dropCm: -1e308 }, { rangeMeters: 200, dropCm: -1e308 },
      ],
    });
  });
});

describe('E5: the three points around the zero', () => {
  const correct = (ranges, zeroRangeMeters) => correctLegacyElevation(boreShaped(ranges), { zeroRangeMeters });

  test('accepts a point exactly 1 m from the zero', () => {
    expect(correct([0, 99, 150], 100)).not.toBeNull();
    // 92.44 − 91.44 is slightly more than 1 in binary floating point
    expect(correct([0, 92.44, 150], 91.44)).not.toBeNull();
  });

  test('rejects a point 1.1 m from the zero', () => {
    expect(correct([0, 98.9, 150], 100)).toBeNull();
  });

  test('accepts neighbours exactly 101 m from the middle point', () => {
    expect(correct([0, 101, 202], 101)).not.toBeNull();
    // 201.3 − 100.3 is slightly more than 101 in binary floating point, on either side
    expect(correct([0, 100.3, 201.3], 100.3)).not.toBeNull();
    expect(correct([0, 100.3, 201.3, 250], 201.3)).not.toBeNull();
  });

  test('rejects a lower neighbour more than 101 m away', () => {
    expect(correct([0, 101.1, 150], 101.1)).toBeNull();
  });

  test('rejects an upper neighbour more than 101 m away', () => {
    expect(correct([0, 100, 201.1], 100)).toBeNull();
  });

  test.each([
    ['100 m', [0, 100.2, 200.2, 300.1], 100],
    ['100 m with the largest sampling overshoot', [0, 100.45, 200.9, 301], 100],
    ['110 yd', [0, 100.6, 201.2, 301.8], 100.58],
  ])('accepts the samples of a %s step, though the three points span over 200 m', (_label, ranges, zero) => {
    expect(correct(ranges, zero)).not.toBeNull();
  });

  test.each([150, 500])('rejects the samples of a %i m step', step => {
    expect(correct([0, step + 0.2, 2 * step + 0.1, 3 * step], step)).toBeNull();
  });

  test('a legacy file made with a 100 m step is converted on import', async () => {
    const result = await importOne({
      ...legacy(), points: boreShaped([0, 100.2, 200.2, 300.1, 400.1]),
    });
    expect(result.provenance.elevation).toBe('corrected');
    expect(result.points[0].dropCm).toBe(-3.8);
  });

  test('takes the lower of two equally near points', () => {
    const points = [[0, 0], [50, -4000], [99.5, -50], [100.5, -50], [180, -60]]
      .map(([rangeMeters, dropCm]) => ({ rangeMeters, dropCm }));
    const corrected = correctLegacyElevation(points, { zeroRangeMeters: 100 });
    // Nodes 50 / 99.5 / 100.5 give D0 = -49.605 and 32.3 cm at 180 m.
    // The upper candidate, 99.5 / 100.5 / 180, would give 33 cm.
    expect(corrected.points[4].dropCm).toBe(32.3);
  });

  test('uses the first three points when the zero is nearest the muzzle', () => {
    expect(correct([0, 20, 40, 60], 0.5).points[0].dropCm).toBe(-3.8);
  });

  test('uses the last three points when the zero is nearest the last one', () => {
    const corrected = correct([0, 40, 80, 120], 120);
    expect(corrected.points[3].dropCm).toBe(0);
  });
});

describe('I7: a request without a sight height', () => {
  test.each([['absent', undefined], ['null', null]])('(%s) uses 38.1 mm, as the engine did', async (_l, value) => {
    const item = legacy();
    if (value === undefined) delete item.request.sightHeightMm;
    else item.request.sightHeightMm = value;
    const result = await importOne(item);
    expect(dropsAt(result.points, VECTOR_RANGES)).toEqual(VECTOR_CORRECTED);
    expect(result.provenance.elevation).toBe('corrected');
  });
});

// ── Legacy wind ──────────────────────────────────────────────────────────────

/** First points of the old .223 exports: condB (270°, +20°) and condD (0 km/h, −30°). */
const COND_B = {
  request: { zeroRangeMeters: 100, sightHeightMm: 50, shootingAngleDegrees: 20, windSpeedKph: 20, windDirectionDeg: 270 },
  points: [[0, 0, 0], [25.3, -0.3, 0.2], [50.2, -1.3, 0.9], [75.3, -2.9, 2.1], [100.1, -5.2, 3.7], [125.3, -8.3, 5.9]],
};
const COND_D = {
  request: { zeroRangeMeters: 300, sightHeightMm: 38.1, shootingAngleDegrees: -30, windSpeedKph: 0, windDirectionDeg: 90 },
  points: [[0, 0, 0], [50.4, -1.2, 0], [100.3, -4.9, 0], [150.2, -11.5, 0], [200.2, -21.6, 0], [250.1, -35.6, 0]],
};
const fromRows = ({ request, points }) => ({
  bullet: { id: 'x', name: 'X' },
  request: { ...request },
  points: points.map(([rangeMeters, dropCm, windDriftCm]) => ({ rangeMeters, dropCm, windDriftCm })),
});
const negated = item => {
  item.points.forEach(p => { p.windDriftCm = -p.windDriftCm + 0; });
  return item;
};
const drifts = result => result.points.map(p => p.windDriftCm);

describe('I8–I10, I15: legacy wind vectors', () => {
  test('I8: wind from the right with negative drift is current', async () => {
    const source = legacy();
    const result = await importOne(source);
    expect(result.provenance.wind).toBe('verified');
    expect(drifts(result)).toEqual(drifts(source));
    expect(result.points.find(p => p.rangeMeters === 100.3).windDriftCm).toBe(-3.5);
  });

  test('I9: the same file with reversed drift is corrected; spin and Coriolis are not', async () => {
    const source = negated(legacy());
    source.points.forEach(p => { p.coriolisDeflectionCm = 1.5; p.coriolisVerticalCm = -0.5; p.spinDriftCm = 2; });
    const result = await importOne(source);
    expect(result.provenance.wind).toBe('corrected');
    expect(drifts(result)).toEqual(drifts(legacy()));
    expect(result.points.find(p => p.rangeMeters === 100.3).windDriftCm).toBe(-3.5);
    expect(Object.is(result.points[0].windDriftCm, 0)).toBe(true);
    for (const p of result.points) {
      expect([p.spinDriftCm, p.coriolisDeflectionCm, p.coriolisVerticalCm]).toEqual([2, 1.5, -0.5]);
    }
  });

  test('I10: wind from the left with positive drift is current', async () => {
    const result = await importOne(fromRows(COND_B));
    expect(result.provenance.wind).toBe('verified');
    expect(drifts(result)).toEqual([0, 0.2, 0.9, 2.1, 3.7, 5.9]);
  });

  test('I10: reversed, it is corrected', async () => {
    const result = await importOne(negated(fromRows(COND_B)));
    expect(result.provenance.wind).toBe('corrected');
    expect(drifts(result)).toEqual([0, 0.2, 0.9, 2.1, 3.7, 5.9]);
  });

  test('I15: the axes are independent (inclined, no drift)', async () => {
    const result = await importOne(fromRows(COND_D));
    expect(result.provenance).toEqual({ elevation: 'unverified', wind: 'verified' });
  });

  test('wind is classified when elevation cannot be', async () => {
    const result = await importOne(negated(fromRows(COND_B)));
    expect(result.provenance).toEqual({ elevation: 'unverified', wind: 'corrected' });
  });

  test('points without a drift value are left without one', () => {
    const points = [{ rangeMeters: 0 }, { rangeMeters: 100, windDriftCm: 4 }];
    expect(classifyLegacyWind(points, { windSpeedKph: 10 })).toStrictEqual({
      wind: 'corrected',
      points: [{ rangeMeters: 0 }, { rangeMeters: 100, windDriftCm: -4 }],
    });
  });
});

describe('I11–I14, I20: legacy wind that cannot be known', () => {
  const POINTS = [{ windDriftCm: 0 }, { windDriftCm: -2 }, { windDriftCm: -5 }];
  const STILL = [{ windDriftCm: 0 }, { windDriftCm: -0 }, {}];
  const classify = (request, points = POINTS) => classifyLegacyWind(points, request).wind;
  const unchanged = (request, points = POINTS) => {
    const outcome = classifyLegacyWind(points, request);
    expect(outcome).toEqual({ wind: 'unverified', points });
  };

  test('I11: mixed signs', () => {
    unchanged({ windSpeedKph: 10, windDirectionDeg: 90 }, [{ windDriftCm: -2 }, { windDriftCm: 3 }]);
  });

  test('I12: no request with drift', () => {
    unchanged(undefined);
    unchanged(null);
  });

  test('I12: no request and no drift', () => {
    expect(classify(undefined, STILL)).toBe('verified');
    expect(classify(undefined, [])).toBe('verified');
  });

  test.each([0, -5, undefined, null, '16'])('I13 / I20: wind speed %p with drift', windSpeedKph => {
    unchanged({ windSpeedKph, windDirectionDeg: 90 });
    unchanged({ windSpeedKph, windDirectionDeg: 270 });
  });

  test('I20: a string speed in a file hides the wind', async () => {
    const item = legacy();
    item.request.windSpeedKph = '16';
    expect((await importOne(item)).provenance.wind).toBe('unverified');
  });

  test.each([0, 180, 360])('I13: %i° head or tail wind with drift', windDirectionDeg => {
    unchanged({ windSpeedKph: 10, windDirectionDeg });
    unchanged({ windSpeedKph: 10, windDirectionDeg }, [{ windDriftCm: 3 }]);
  });

  test.each([0, 180, 360])('I13: %i° head or tail wind without drift', windDirectionDeg => {
    expect(classify({ windSpeedKph: 10, windDirectionDeg }, STILL)).toBe('verified');
  });

  test.each([-90, 450, 361, '90', true])('a direction of %p', windDirectionDeg => {
    unchanged({ windSpeedKph: 10, windDirectionDeg });
  });

  test.each([undefined, null])('I14: a direction of %p means 90°', windDirectionDeg => {
    expect(classify({ windSpeedKph: 10, windDirectionDeg })).toBe('verified');
    expect(classify({ windSpeedKph: 10, windDirectionDeg }, [{ windDriftCm: 3 }])).toBe('corrected');
  });
});

// ── Round trip and untrusted input ───────────────────────────────────────────

describe('I16: legacy import, export, import', () => {
  test('keeps values and provenance, corrects nothing twice, and reports no correction', async () => {
    const reversed = negated(legacy());
    const hidden = { ...legacy(), bullet: { id: 'h', name: 'Hidden' } };
    delete hidden.request;
    const first = await importPayload([reversed, hidden]);
    expect(importNoticeLines(first.results, first.migrated).join('\n')).toMatch(/converted[\s\S]*corrected/);

    const second = await importPayload(exportText(first.results));
    // `mach` is added on export and dropped on import
    expect(second.results).toEqual(first.results);
    expect(second.results.map(r => r.provenance)).toEqual([
      { elevation: 'corrected', wind: 'corrected' },
      { elevation: 'unverified', wind: 'unverified' },
    ]);
    expect(second.migrated.size).toBe(0);
    const lines = importNoticeLines(second.results, second.migrated);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Elevation hidden for: Hidden\./);
    expect(lines[1]).toMatch(/^Wind direction unknown for: Hidden\./);
  });
});

describe('I17: untrusted file content', () => {
  test('imported results keep no request', async () => {
    const result = await importOne(legacy());
    expect(result).not.toHaveProperty('request');
    expect(Object.keys(result).sort()).toEqual([
      'bullet', 'maxOrdinateCm', 'maxOrdinateRangeMeters', 'maxRangeMeters', 'points',
      'provenance', 'supersonicLimitMeters', 'temperatureC',
    ]);
  });

  test('__proto__ and constructor keys change no prototype and are ignored', async () => {
    const hostile = '"__proto__":{"polluted":1,"elevation":"verified","wind":"verified","zeroRangeMeters":100},'
      + '"constructor":{"prototype":{"polluted":1}}';
    const points = JSON.stringify(legacy().points);
    const text = `[{"exportVersion":2,"bullet":{"id":"a","name":"A"},"points":[],"provenance":{${hostile}}},`
      + `{"bullet":{"id":"b","name":"B"},"points":${points},"request":{${hostile}},${hostile}}]`;
    const { results } = await importPayload(text);
    expect({}.polluted).toBeUndefined();
    expect(Object.prototype.polluted).toBeUndefined();
    expect(results[0].provenance).toStrictEqual({ elevation: 'unverified', wind: 'unverified' });
    expect(results[1].provenance.elevation).toBe('unverified');
    for (const r of results) {
      expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
      expect(Object.keys(r.provenance)).toEqual(['elevation', 'wind']);
      expect(r).not.toHaveProperty('request');
    }
  });

  test('a legacy file cannot declare its own provenance', async () => {
    const item = legacy();
    delete item.request;
    item.provenance = { elevation: 'verified', wind: 'verified' };
    expect((await importOne(item)).provenance).toEqual({ elevation: 'unverified', wind: 'unverified' });
  });
});
