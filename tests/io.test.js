const io = require('../app/io.js');

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function computeAdjustments(dropCm, rangeMeters) {
  if (rangeMeters === 0) return { moa: 0, mrad: 0 };
  const angleRad = Math.atan2(Math.abs(dropCm) / 100, rangeMeters);
  const sign = dropCm < 0 ? 1 : (dropCm > 0 ? -1 : 0);
  return {
    moa:  Math.round(sign * angleRad * (180 / Math.PI) * 60 * 10) / 10,
    mrad: Math.round(sign * angleRad * 1000 * 10) / 10,
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const sampleResults = [{
  bullet: {
    id: '308-win-168gr',
    name: '.308 Win 168gr BTHP',
    bulletWeightGrams: 10.89,
    muzzleVelocityMps: 807.7,
    ballisticCoefficient: 0.475,
    bulletDiameterMm: 7.82,
    muzzleEnergyJoules: 3552,
    hexColor: '#F97316',
  },
  points: [
    { rangeMeters: 0,   dropCm: 0,   velocityMps: 807, energyJoules: 3552, windDriftCm: 0,  timeOfFlightSec: 0 },
    { rangeMeters: 100, dropCm: -3.5, velocityMps: 760, energyJoules: 3100, windDriftCm: 2.1, timeOfFlightSec: 0.13 },
  ],
  supersonicLimitMeters: 820,
  maxOrdinateCm: 5.1,
  maxOrdinateRangeMeters: 55,
  densityAltitudeMeters: 0,
}];

describe('csvCell', () => {
  test('wraps value in double quotes', () => {
    expect(io.csvCell('hello')).toBe('"hello"');
  });

  test('doubles internal double quotes', () => {
    expect(io.csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  test('prefixes formula-injection triggers with apostrophe', () => {
    for (const prefix of ['=', '+', '-', '@', '\t', '\r']) {
      expect(io.csvCell(`${prefix}BAD`)).toMatch(/^"'/);
    }
  });

  test('safe strings are not prefixed', () => {
    expect(io.csvCell('.308 Win')).toBe('".308 Win"');
  });
});

describe('_downloadBlob', () => {
  let createObjectURL, revokeObjectURL, anchorClick;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLAnchorElement.prototype.click;
  });

  test('creates an anchor with the given filename and revokes the URL after click', () => {
    const blob = new Blob(['test'], { type: 'text/plain' });
    io._downloadBlob(blob, 'test.txt');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});

describe('CSV / JSON / Markdown / PNG exports', () => {
  let createObjectURL, revokeObjectURL, anchorClick;
  const origBlob = global.Blob;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    global.Blob = jest.fn((parts, opts) => ({ parts, opts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    global.Blob = origBlob;
    delete HTMLAnchorElement.prototype.click;
    delete HTMLCanvasElement.prototype.toDataURL;
    document.body.innerHTML = '';
  });

  test('buildCsvFilename builds sanitized filename with round slug and zero range fallback', () => {
    expect(io.buildCsvFilename(sampleResults, { zeroRangeMeters: 100 }, 'metric')).toBe('trajectory-308-win-168gr-bthp-100m.csv');
    expect(io.buildCsvFilename(sampleResults, { zeroRangeMeters: 100 }, 'imperial')).toBe('trajectory-308-win-168gr-bthp-109yd.csv');
    expect(io.buildCsvFilename([{ bullet: { id: 'usr-abc', name: '---' } }], null)).toBe('trajectory-ballistics.csv');
    expect(io.buildCsvFilename([{ bullet: { id: 'usr-abc' } }], null)).toBe('trajectory-usr-abc.csv');
    expect(io.buildCsvFilename([])).toBe('trajectory-ballistics.csv');
  });

  test('exportCSV returns early when empty and includes MOA/MRAD adjustments otherwise', () => {
    io.exportCSV([], computeAdjustments);
    expect(createObjectURL).not.toHaveBeenCalled();

    io.exportCSV(sampleResults, computeAdjustments, 'metric', { zeroRangeMeters: 100 });
    const csv = global.Blob.mock.calls[0][0][0];
    expect(csv).toContain('Round,Range (m),Drop (cm),Velocity (m/s),Energy (J),Wind Drift (cm) [+ = right],Time (s),MOA,MRAD,Mach');
    expect(csv).toContain('".308 Win 168gr BTHP",100,-3.5,760,3100,2.1,0.13,1.2,0.3');
  });

  test('exportJSON returns early when empty and formats results JSON otherwise', () => {
    io.exportJSON([]);
    expect(createObjectURL).not.toHaveBeenCalled();

    io.exportJSON(sampleResults);
    const json = global.Blob.mock.calls[0][0][0];
    expect(JSON.parse(json)[0].bullet.id).toBe('308-win-168gr');
    expect(global.Blob.mock.calls[0][1]).toEqual({ type: 'application/json' });
  });

  test('exportMarkdown returns early when empty and escapes bullet name', () => {
    io.exportMarkdown([], { computeAdjustments, escapeHtml });
    expect(createObjectURL).not.toHaveBeenCalled();

    const evilResults = [{
      bullet: { name: '<script>alert(1)</script>' },
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 800, energyJoules: 3000, windDriftCm: 0 }],
    }];
    io.exportMarkdown(evilResults, { computeAdjustments, escapeHtml });
    const md = global.Blob.mock.calls[0][0][0];
    expect(md).toContain('## &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(md).not.toContain('<script>');
  });

  test('ENH-3: CSV and Markdown exports convert to Imperial while JSON stays canonical Metric', () => {
    io.exportCSV(sampleResults, computeAdjustments, 'imperial');
    const fullCsv = global.Blob.mock.calls[0][0][0];
    expect(fullCsv).toContain('Round,Range (yd),Drop (in),Velocity (fps),Energy (ft·lb),Wind Drift (in) [+ = right],Time (s),MOA,MRAD');
    expect(fullCsv).toContain('".308 Win 168gr BTHP",109,-1.4,2493,2286,0.8,0.13,1.2,0.3');

    global.Blob.mockClear();
    io.exportMarkdown(sampleResults, { computeAdjustments, escapeHtml, unitSystem: 'imperial' });
    const md = global.Blob.mock.calls[0][0][0];
    expect(md).toContain('| Range (yd) | Drop (in) | Velocity (fps) | Energy (ft·lb) | Wind Drift (in) [+ = right] | MOA | MRAD |');
    expect(md).toContain('| 109 | -1.4 | 2493 | 2286 | 0.8 | 1.2 | 0.3 |');

    global.Blob.mockClear();
    io.exportJSON(sampleResults);
    const parsed = JSON.parse(global.Blob.mock.calls[0][0][0]);
    expect(parsed[0].points[1].rangeMeters).toBe(100);
  });

  describe('ELEV-2 export format (I18, I19)', () => {
    const FOOTER = '_Drop is measured from the line of sight (negative = below). Wind drift: positive = right. Format version 2._';
    const points = [
      { rangeMeters: 0,   dropCm: -3.8, velocityMps: 800, energyJoules: 3500, windDriftCm: 0,    timeOfFlightSec: 0 },
      { rangeMeters: 100, dropCm: -5,   velocityMps: 750, energyJoules: 3000, windDriftCm: -3.5, timeOfFlightSec: 0.13 },
    ];
    const result = (name, provenance) => ({ bullet: { name }, points, ...(provenance ? { provenance } : {}) });
    const noElevation = { elevation: 'unverified', wind: 'verified' };
    const noWind = { elevation: 'corrected', wind: 'unverified' };
    const output = () => global.Blob.mock.calls[global.Blob.mock.calls.length - 1][0][0];
    /** Data rows of a CSV or Markdown export, split into cells. */
    const csvRows = () => output().split('\n').slice(1).map(row => row.split(','));
    const mdRows = () => output().split('\n').filter(l => /^\| \d/.test(l))
      .map(row => row.split('|').slice(1, -1).map(c => c.trim()));

    test('I18: every JSON result starts with exportVersion 2 and keeps only its own provenance', () => {
      const computed = { ...result('A'), request: { zeroRangeMeters: 100 } };
      const imported = { ...result('B', noElevation), maxRangeMeters: 500 };
      io.exportJSON([computed, imported]);
      const exported = JSON.parse(output());
      expect(exported.map(r => Object.keys(r)[0])).toEqual(['exportVersion', 'exportVersion']);
      expect(exported.map(r => r.exportVersion)).toEqual([2, 2]);
      expect(exported[0]).not.toHaveProperty('provenance');
      expect(exported[0].request).toEqual({ zeroRangeMeters: 100 });
      expect(exported[1].provenance).toEqual(noElevation);
      expect(exported[1].maxRangeMeters).toBe(500);
      // Values are re-exported as stored
      expect(exported[1].points.map(p => [p.dropCm, p.windDriftCm])).toEqual([[-3.8, 0], [-5, -3.5]]);
      expect(computed).not.toHaveProperty('exportVersion');
    });

    test('I19: full CSV empties unverified cells and the muzzle angles', () => {
      io.exportCSV([result('A'), result('E', noElevation), result('W', noWind)], computeAdjustments);
      // Drop, Wind Drift, MOA, MRAD
      expect(csvRows().map(r => [r[2], r[5], r[7], r[8]])).toEqual([
        ['-3.8', '0',    '',    ''],
        ['-5',   '-3.5', '1.7', '0.5'],
        ['',     '0',    '',    ''],
        ['',     '-3.5', '',    ''],
        ['-3.8', '',     '',    ''],
        ['-5',   '',     '1.7', '0.5'],
      ]);
    });

    test('I19: Markdown dashes unverified cells and the muzzle angles', () => {
      io.exportMarkdown([result('A'), result('E', noElevation), result('W', noWind)], { computeAdjustments, escapeHtml });
      // Drop, Wind Drift, MOA, MRAD
      expect(mdRows().map(r => [r[1], r[4], r[5], r[6]])).toEqual([
        ['-3.8', '0',    '–',   '–'],
        ['-5',   '-3.5', '1.7', '0.5'],
        ['–',    '0',    '–',   '–'],
        ['–',    '-3.5', '–',   '–'],
        ['-3.8', '0',    '–',   '–'],
        ['-5',   '±3.5', '1.7', '0.5'],
      ]);
    });

    test.each([['computed', undefined], ['imported', noElevation]])(
      'I19: the Markdown footer ends every export (%s)', (_label, provenance) => {
        io.exportMarkdown([result('A', provenance)], { computeAdjustments, escapeHtml });
        expect(output().endsWith(`\n\n${FOOTER}`)).toBe(true);
        expect(output().split(FOOTER)).toHaveLength(2);
      },
    );

    test('CSV and Markdown keep their columns', () => {
      io.exportCSV([result('E', noElevation)], computeAdjustments);
      for (const row of output().split('\n')) expect(row.split(',')).toHaveLength(10);
    });
  });

  test('exportPNG before the chart exists is a no-op and does not throw', () => {
    const toDataURL = jest.fn(() => 'data:image/png;base64,abc');
    HTMLCanvasElement.prototype.toDataURL = toDataURL;

    expect(() => io.exportPNG('dropChart')).not.toThrow();
    expect(toDataURL).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
  });

  test('exportPNG downloads the chart canvas as a PNG data URL', () => {
    const toDataURL = jest.fn(() => 'data:image/png;base64,abc');
    HTMLCanvasElement.prototype.toDataURL = toDataURL;

    const canvas = document.createElement('canvas');
    canvas.id = 'dropChart';
    document.body.appendChild(canvas);

    io.exportPNG('dropChart');
    expect(toDataURL).toHaveBeenCalledWith('image/png');
    expect(anchorClick).toHaveBeenCalledTimes(1);
  });
});

describe('IO-IMPORT-TEMP: temperature survives export and import', () => {
  const { resultSpeedOfSound, speedOfSound } = require('../app/mach.js');
  const origBlob = global.Blob;
  const origFileReader = global.FileReader;
  let blobs;

  beforeEach(() => {
    blobs = [];
    global.Blob = jest.fn(parts => { blobs.push(parts[0]); return { parts }; });
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();
    HTMLAnchorElement.prototype.click = jest.fn();
  });

  afterEach(() => {
    global.Blob = origBlob;
    global.FileReader = origFileReader;
    delete HTMLAnchorElement.prototype.click;
  });

  async function reimport(text) {
    global.FileReader = jest.fn(() => ({ readAsText() { this.onload({ target: { result: text } }); } }));
    const onImported = jest.fn().mockResolvedValue(undefined);
    await io.importResultsFromFile({ size: text.length }, {
      hexColorRe: /^#[0-9a-f]{6}$/i, setError: jest.fn(), onImported,
    });
    return onImported.mock.calls[0][0];
  }

  test('Mach values are the same before export, after import and after a second round trip', async () => {
    const computed = {
      bullet: { id: 'a', name: 'A' },
      request: { temperatureC: 38, maxRangeMeters: 100 },
      points: [0, 100].map(rangeMeters => ({
        rangeMeters, dropCm: 0, velocityMps: 400 - rangeMeters, energyJoules: 1, windDriftCm: 0, timeOfFlightSec: 0,
      })),
    };
    const mach = results => {
      io.exportCSV(results, () => ({ moa: 0, mrad: 0 }));
      return blobs.at(-1).split('\n').slice(1).map(row => row.split(',').at(-1));
    };
    const expected = mach([computed]);
    // The test is only meaningful if 38 °C and the 15 °C fallback differ at this resolution.
    expect(mach([{ ...computed, request: undefined }])).not.toEqual(expected);

    let results = [computed];
    for (let trip = 0; trip < 2; trip++) {
      io.exportJSON(results);
      results = await reimport(blobs.at(-1));
      expect(results[0]).not.toHaveProperty('request');
      expect(results[0].temperatureC).toBe(38);
      expect(resultSpeedOfSound(results[0])).toBe(speedOfSound(38));
      expect(mach(results)).toEqual(expected);
    }
  });
});

describe('importResultsFromFile', () => {
  const origFileReader = global.FileReader;

  afterEach(() => {
    global.FileReader = origFileReader;
  });

  function mockReaderWithText(text) {
    global.FileReader = jest.fn(() => ({
      onload: null,
      onerror: null,
      readAsText() { this.onload({ target: { result: text } }); },
    }));
  }

  test('returns early when file is falsy', async () => {
    const setError = jest.fn();
    const onImported = jest.fn();
    await io.importResultsFromFile(null, { hexColorRe: HEX_COLOR_RE, setError, onImported });
    expect(setError).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
  });

  test('rejects files exceeding 5 MB', async () => {
    const setError = jest.fn();
    await io.importResultsFromFile({ size: 5 * 1024 * 1024 + 1 }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported: jest.fn(),
    });
    expect(setError).toHaveBeenCalledWith('Import failed: file exceeds 5 MB limit.');
  });

  test('handles FileReader.onerror cleanly', async () => {
    global.FileReader = jest.fn(() => ({
      onload: null,
      onerror: null,
      readAsText() { this.onerror(); },
    }));
    const setError = jest.fn();
    await io.importResultsFromFile({ size: 10 }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported: jest.fn(),
    });
    expect(setError).toHaveBeenCalledWith('Import failed: could not read file.');
  });

  test.each([
    ['invalid json', 'not json{', /not valid JSON/],
    ['non-array JSON', '{}', /non-empty array/],
    ['empty array JSON', '[]', /non-empty array/],
    ['> 10 results', JSON.stringify(Array(11).fill(sampleResults[0])), /more than 10/],
    ['null item', JSON.stringify([null]), /"bullet" and "points"/],
    ['primitive item', JSON.stringify(['x']), /"bullet" and "points"/],
    ['missing bullet', JSON.stringify([{ points: [] }]), /"bullet" and "points"/],
    ['missing points', JSON.stringify([{ bullet: { id: 'a', name: 'A' } }]), /"bullet" and "points"/],
    ['non-array points', JSON.stringify([{ bullet: { id: 'a', name: 'A' }, points: {} }]), /"points" must be an array/],
    ['string points', JSON.stringify([{ bullet: { id: 'a', name: 'A' }, points: 'x' }]), /"points" must be an array/],
    ['> 2000 points', JSON.stringify([{ bullet: { id: 'a', name: 'A' }, points: Array(2001).fill({ rangeMeters: 0 }) }]), /more than 2000/],
    ['non-object bullet', JSON.stringify([{ bullet: 'bad', points: [] }]), /bullet must be an object/],
    ['non-string bullet.id', JSON.stringify([{ bullet: { id: 1, name: 'A' }, points: [] }]), /bullet\.id/],
    ['long bullet.id', JSON.stringify([{ bullet: { id: 'x'.repeat(201), name: 'A' }, points: [] }]), /bullet\.id/],
    ['non-string bullet.name', JSON.stringify([{ bullet: { id: 'x', name: 2 }, points: [] }]), /bullet\.name/],
    ['long bullet.name', JSON.stringify([{ bullet: { id: 'x', name: 'y'.repeat(201) }, points: [] }]), /bullet\.name/],
    ['non-finite bullet numeric field', JSON.stringify([{ bullet: { id: 'x', name: 'A', muzzleVelocityMps: 'NaN' }, points: [] }]), /bullet\.muzzleVelocityMps/],
    ['non-finite bullet.ballisticCoefficientG7 (string value)', JSON.stringify([{ bullet: { id: 'x', name: 'A', ballisticCoefficientG7: 'bad' }, points: [] }]), /bullet\.ballisticCoefficientG7/],
    ['non-finite result numeric field', JSON.stringify([{ bullet: { id: 'x', name: 'A' }, points: [], maxOrdinateCm: null }]), /maxOrdinateCm/],
    ['null point', JSON.stringify([{ bullet: { id: 'x', name: 'A' }, points: [null] }]), /each point must be an object/],
    ['primitive point', JSON.stringify([{ bullet: { id: 'x', name: 'A' }, points: ['bad'] }]), /each point must be an object/],
    ['non-finite point numeric field', JSON.stringify([{ bullet: { id: 'x', name: 'A' }, points: [{ rangeMeters: 'bad' }] }]), /point\.rangeMeters/],
    ['Infinity point numeric field (serialised as null)', JSON.stringify([{ bullet: { id: 'x', name: 'A' }, points: [{ rangeMeters: Infinity }] }]), /point\.rangeMeters/],
  ])('rejects %s', async (_label, payload, expectedRe) => {
    mockReaderWithText(payload);
    const setError = jest.fn();
    const onImported = jest.fn();
    await io.importResultsFromFile({ size: payload.length }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported,
    });
    expect(setError).toHaveBeenCalledWith(expect.stringMatching(expectedRe));
    expect(onImported).not.toHaveBeenCalled();
  });

  test('sanitizes valid payload, strips invalid hexColor, preserves ballisticCoefficientG7 and coriolisVerticalCm, and calls onImported', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'Test', hexColor: 'invalid', muzzleVelocityMps: 800, ballisticCoefficientG7: 0.224, extra: 'ignored' },
      points: [{ rangeMeters: 0, dropCm: 0, coriolisVerticalCm: 1.2, extra: 'ignored' }],
      maxOrdinateCm: 5,
    }]);
    mockReaderWithText(payload);
    const setError = jest.fn();
    const onImported = jest.fn().mockResolvedValue(undefined);
    await io.importResultsFromFile({ size: payload.length }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported,
    });
    expect(setError).toHaveBeenCalledWith(null);
    expect(onImported).toHaveBeenCalledWith([{
      bullet: { id: 'x', name: 'Test', muzzleVelocityMps: 800, ballisticCoefficientG7: 0.224 },
      points: [{ rangeMeters: 0, dropCm: 0, coriolisVerticalCm: 1.2 }],
      maxOrdinateCm: 5,
      provenance: { elevation: 'unverified', wind: 'verified' },
    }], expect.any(Set));
  });

  test('a "__proto__" key in the file is never copied and pollutes no prototype', async () => {
    // Raw JSON text: in an object literal, '__proto__' would set the prototype, not add a key.
    const payload = '[{"bullet":{"id":"x","name":"X","__proto__":{"polluted":true}},'
      + '"points":[{"rangeMeters":100,"dropCm":0,"__proto__":{"polluted":true}}]}]';
    expect(JSON.parse(payload)[0].bullet).toHaveProperty('__proto__');
    mockReaderWithText(payload);
    const setError = jest.fn();
    const onImported = jest.fn().mockResolvedValue(undefined);
    await io.importResultsFromFile({ size: payload.length }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported,
    });
    expect(setError).toHaveBeenCalledWith(null);
    const [[[imported]]] = onImported.mock.calls;
    expect(Object.getPrototypeOf(imported.bullet)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(imported.points[0])).toBe(Object.prototype);
    expect(Object.hasOwn(imported.bullet, '__proto__')).toBe(false);
    expect(({}).polluted).toBeUndefined();
  });

  test('accepts null for optional BC fields (G5/G7) and omits them from imported bullet', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'Test', muzzleVelocityMps: 800, ballisticCoefficientG7: null, ballisticCoefficientG5: null },
      points: [],
    }]);
    mockReaderWithText(payload);
    const setError = jest.fn();
    const onImported = jest.fn().mockResolvedValue(undefined);
    await io.importResultsFromFile({ size: payload.length }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported,
    });
    expect(setError).toHaveBeenCalledWith(null);
    expect(onImported).toHaveBeenCalledWith([{
      bullet: { id: 'x', name: 'Test', muzzleVelocityMps: 800 },
      points: [],
      provenance: { elevation: 'unverified', wind: 'verified' },
    }], expect.any(Set));
  });

  describe('max range and temperature', () => {
    /** Import one result whose extra JSON members are given as raw text. */
    async function importMembers(members) {
      const payload = `[{"bullet":{"id":"x","name":"Test"},"points":[]${members}}]`;
      mockReaderWithText(payload);
      const setError = jest.fn();
      const onImported = jest.fn().mockResolvedValue(undefined);
      await io.importResultsFromFile({ size: payload.length }, {
        hexColorRe: HEX_COLOR_RE, setError, onImported,
      });
      expect(setError.mock.calls).toEqual([[null]]);
      return onImported.mock.calls[0][0][0];
    }
    // A file without exportVersion is legacy; with no points its elevation cannot be converted.
    const bare = {
      bullet: { id: 'x', name: 'Test' },
      points: [],
      provenance: { elevation: 'unverified', wind: 'verified' },
    };

    test.each(['0.5', '914.44', '5000'])(
      'keeps max range %s and the temperature from request, and nothing else of it', async value => {
        const result = await importMembers(
          `,"request":{"maxRangeMeters":${value},"zeroRangeMeters":100,"temperatureC":-40}`,
        );
        expect(result).toStrictEqual({ ...bare, maxRangeMeters: Number(value), temperatureC: -40 });
      });

    test.each(['-50', '0', '15.5', '60'])('keeps the temperature %s from request or the top level', async value => {
      const expected = { ...bare, temperatureC: Number(value) };
      expect(await importMembers(`,"request":{"temperatureC":${value}}`)).toStrictEqual(expected);
      expect(await importMembers(`,"temperatureC":${value}`)).toStrictEqual(expected);
    });

    test('prefers the request temperature over a top-level one', async () => {
      const result = await importMembers(',"request":{"temperatureC":30},"temperatureC":-10');
      expect(result.temperatureC).toBe(30);
    });

    test.each([
      '"30"', '""', 'true', 'null', '[30]', '{}', '{"valueOf":30}',
      '-50.01', '60.01', '-273.15', '1e999', '-1e999',
    ])('ignores the unusable temperature %s without failing the import', async value => {
      expect(await importMembers(`,"request":{"temperatureC":${value}}`)).toStrictEqual(bare);
      expect(await importMembers(`,"temperatureC":${value}`)).toStrictEqual(bare);
    });

    test('ignores a temperature reached only through __proto__', async () => {
      expect(await importMembers(',"request":{"__proto__":{"temperatureC":30}}')).toStrictEqual(bare);
    });

    test('keeps the top-level value written when an import is exported again', async () => {
      expect(await importMembers(',"maxRangeMeters":1200')).toStrictEqual({ ...bare, maxRangeMeters: 1200 });
    });

    test('prefers the request value over a top-level one', async () => {
      const result = await importMembers(',"request":{"maxRangeMeters":800},"maxRangeMeters":1200');
      expect(result.maxRangeMeters).toBe(800);
    });

    test.each([
      '"1000"', '""', 'true', 'null', '[1000]', '{}', '{"valueOf":1000}',
      '0', '-1', '-1e999', '5000.01', '1e999',
    ])('ignores the unusable value %s without failing the import', async value => {
      expect(await importMembers(`,"request":{"maxRangeMeters":${value}}`)).toStrictEqual(bare);
      expect(await importMembers(`,"maxRangeMeters":${value}`)).toStrictEqual(bare);
    });

    test.each([
      'null', '"1000"', '1000', 'true', '[1000]', '{}', '{"__proto__":{"maxRangeMeters":1000}}',
    ])('ignores the request %s', async request => {
      expect(await importMembers(`,"request":${request}`)).toStrictEqual(bare);
    });
  });

  test('preserves valid hexColor and reports error if onImported rejects', async () => {
    const payload = JSON.stringify(sampleResults);
    mockReaderWithText(payload);
    const setError = jest.fn();
    const onImported = jest.fn().mockRejectedValue(new Error('render fail'));
    await io.importResultsFromFile({ size: payload.length }, {
      hexColorRe: HEX_COLOR_RE, setError, onImported,
    });
    expect(setError).toHaveBeenNthCalledWith(1, null);
    expect(setError).toHaveBeenNthCalledWith(2, 'Import failed: could not render the imported data.');
  });
});
