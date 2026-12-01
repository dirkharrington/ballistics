'use strict';

const { readFileSync } = require('fs');
const { resolve } = require('path');
const {
  RANGE_CARD_PRINT_CLASS, rangeCardHeaders, buildRangeCardRows, formatRangeCardConditions,
} = require('../app/range-card.js');

const appDir = resolve(__dirname, '../app');
const indexHtml = readFileSync(resolve(appDir, 'index.html'), 'utf-8');

// The shipped markup, so the tests fail if the ids or initial states drift.
const RANGE_CARD_HTML = new DOMParser()
  .parseFromString(indexHtml, 'text/html')
  .getElementById('rangeCard').outerHTML;

// Synthetic contract fixtures (contract §8.1), not engine output.
const P0   = { rangeMeters:   0, dropCm:   -3.8, velocityMps: 800, energyJoules: 3500, windDriftCm:   0   };
const P100 = { rangeMeters: 100, dropCm:    2.0, velocityMps: 760, energyJoules: 3150, windDriftCm:  -1.2 };
const P500 = { rangeMeters: 500, dropCm: -150.0, velocityMps: 600, energyJoules: 2000, windDriftCm: -30.0 };
const REQ  = {
  zeroRangeMeters: 200, maxRangeMeters: 500, sightHeightMm: 38.1, shootingAngleDegrees: 0,
  windSpeedKph: 16, windDirectionDeg: 90, temperatureC: 15, altitudeMeters: 0,
};
const OTHER = { ...REQ, zeroRangeMeters: 300 }; // stands in for a failed run's lastReq

const METRIC_CONDITIONS =
  'Zero 200 m · Sight 38.1 mm · Angle 0° · Wind 16 km/h from 90° · 15 °C · Alt 0 m';
const IMPERIAL_CONDITIONS =
  'Zero 219 yd · Sight 1.5 in · Angle 0° · Wind 10 mph from 90° · 59 °F · Alt 0 ft';
const PRINT_CLASS = 'print-range-card';

const at = rangeMeters => ({ ...P100, rangeMeters });
const result = (name = 'A', extra = {}) => ({ bullet: { name }, dragModel: 'G7', points: [P0, P100, P500], ...extra });

let rc;
let addSpy;

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const texts = selector => all(selector).map(el => el.textContent);
const hasPrintClass = () => document.documentElement.classList.contains(PRINT_CLASS);
const fire = type => window.dispatchEvent(new Event(type));

beforeEach(() => {
  document.documentElement.className = '';
  document.body.innerHTML = `
    <div class="tools-grid">
      <div class="tool-card" id="dopeCard"><button id="dopePrintBtn" type="button">PRINT DOPE</button></div>
      ${RANGE_CARD_HTML}
    </div>`;
  jest.resetModules(); // fresh module state (print request flag) per test
  rc = require('../app/range-card.js');
  addSpy = jest.spyOn(window, 'addEventListener');
  window.print = jest.fn();
});

afterEach(() => {
  for (const [type, listener] of addSpy.mock.calls) window.removeEventListener(type, listener);
  addSpy.mockRestore();
});

describe('S25-12: index.html markup', () => {
  const doc = new DOMParser().parseFromString(indexHtml, 'text/html');

  test('#rangeCard is the last card in .tools-grid', () => {
    expect(doc.querySelector('.tools-grid').lastElementChild.id).toBe('rangeCard');
  });

  test('has the contract strings, a labelled focusable scroll region and a disabled button', () => {
    expect(doc.getElementById('rangeCardTitle').textContent).toBe('RANGE CARD');
    expect(doc.getElementById('rangeCard').getAttribute('aria-labelledby')).toBe('rangeCardTitle');
    expect(doc.getElementById('rangeCardEmpty').textContent).toBe('Run a simulation to build the range card.');
    expect(doc.getElementById('rangeCardEmpty').hidden).toBe(false);
    expect(doc.getElementById('rangeCardConditions').hidden).toBe(true);
    const wrap = doc.getElementById('rangeCardTableWrap');
    expect(wrap.getAttribute('role')).toBe('region');
    expect(wrap.getAttribute('aria-labelledby')).toBe('rangeCardTitle');
    expect(wrap.getAttribute('tabindex')).toBe('0');
    expect(wrap.querySelector('#rangeCardTable')).not.toBeNull();
    const btn = doc.getElementById('rangeCardPrintBtn');
    expect(btn.textContent).toBe('PRINT RANGE CARD');
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.disabled).toBe(true);
  });
});

describe('S25-12: rangeCardHeaders', () => {
  test('RC1 headers metric', () => {
    expect(rangeCardHeaders('metric')).toEqual(
      ['Range (m)', 'Drop (cm)', 'MOA↑', 'Wind (cm)', 'Wind MOA', 'Vel (m/s)', 'Energy (J)']);
  });

  test('RC2 headers imperial, and an unknown system falls back to metric', () => {
    expect(rangeCardHeaders('imperial')).toEqual(
      ['Range (yd)', 'Drop (in)', 'MOA↑', 'Wind (in)', 'Wind MOA', 'Vel (fps)', 'Energy (ft·lb)']);
    expect(rangeCardHeaders('furlongs')).toEqual(rangeCardHeaders('metric'));
  });
});

describe('S25-12: buildRangeCardRows', () => {
  const one = (point, sys) => buildRangeCardRows([point], undefined, sys)[0];

  test('RC3 metric vector (metric is the default system)', () => {
    const expected = {
      rangeM: 500, range: '500', drop: '-150.0', elevMoa: '+10.3',
      wind: '-30.0', windMoa: '-2.1', velocity: '600', energy: '2000',
    };
    expect(one(P500, 'metric')).toEqual(expected);
    expect(buildRangeCardRows([P500])[0]).toEqual(expected);
  });

  test('RC4 imperial vector', () => {
    expect(one(P500, 'imperial')).toEqual({
      rangeM: 500, range: '547', drop: '-59.1', elevMoa: '+10.3',
      wind: '-11.8', windMoa: '-2.1', velocity: '1969', energy: '1475',
    });
  });

  test('a positive (rightward) drift keeps its plus sign', () => {
    expect(one({ ...P500, windDriftCm: 30 }, 'metric')).toMatchObject({ wind: '+30.0', windMoa: '+2.1' });
  });

  test('RC5 muzzle row shows no angular values', () => {
    expect(one(P0, 'metric')).toEqual({
      rangeM: 0, range: '0', drop: '-3.8', elevMoa: '–',
      wind: '0.0', windMoa: '–', velocity: '800', energy: '3500',
    });
  });

  test('RC6 above the line of sight: positive drop, negative (dial down) correction', () => {
    expect(one(P100, 'metric')).toMatchObject({ drop: '+2.0', elevMoa: '-0.7', wind: '-1.2', windMoa: '-0.4' });
  });

  test('rounds range, velocity and energy to whole units', () => {
    const row = one({ ...P500, rangeMeters: 950.1, velocityMps: 600.6, energyJoules: 1999.4 }, 'metric');
    expect(row).toMatchObject({ range: '950', velocity: '601', energy: '1999' });
  });

  test('RC7 max-range cap, with a 0.5 m tolerance', () => {
    const points = [at(0), at(500), at(1000.4), at(1025)];
    expect(buildRangeCardRows(points, 1000).map(r => r.rangeM)).toEqual([0, 500, 1000.4]);
    expect(buildRangeCardRows([at(1000.5), at(1000.6)], 1000).map(r => r.rangeM)).toEqual([1000.5]);
  });

  test.each([undefined, NaN, 0, -100, Infinity, '10'])('RC7 no cap when the max is %p', max => {
    const points = [at(0), at(500), at(1000.4), at(1025)];
    expect(buildRangeCardRows(points, max)).toHaveLength(4);
  });

  test('RC8 non-finite fields render as a dash', () => {
    expect(one({ ...P500, energyJoules: NaN }, 'metric').energy).toBe('–');
    expect(one({ ...P500, velocityMps: undefined }, 'imperial').velocity).toBe('–');
    expect(one({ ...P500, dropCm: undefined }, 'metric')).toMatchObject({ drop: '–', elevMoa: '–' });
    expect(one({ ...P500, windDriftCm: undefined }, 'metric')).toMatchObject({ wind: '–', windMoa: '–' });
  });

  // null and Infinity would otherwise yield a plausible-looking angle (0.0 or ±5400).
  test.each([null, Infinity, -Infinity])('RC8 a drop or drift of %p never produces an angle', bad => {
    expect(one({ ...P500, dropCm: bad }, 'metric')).toMatchObject({ drop: '–', elevMoa: '–' });
    expect(one({ ...P500, windDriftCm: bad }, 'metric')).toMatchObject({ wind: '–', windMoa: '–' });
  });

  test('RC8 a point with a non-finite range is skipped', () => {
    const rows = buildRangeCardRows([at(NaN), at(undefined), at(Infinity), P500], undefined);
    expect(rows.map(r => r.rangeM)).toEqual([500]);
  });

  test.each([-0, -0.04])('RC9 a drift of %p shows 0.0 with no sign', windDriftCm => {
    expect(one({ ...P500, windDriftCm }, 'metric')).toMatchObject({ wind: '0.0', windMoa: '0.0' });
  });
});

describe('S25-12: provenance of imported results', () => {
  const rows = (provenance, sys = 'metric') => buildRangeCardRows([P0, P500], 500, sys, provenance);
  const trusted = { drop: '-150.0', elevMoa: '+10.3', wind: '-30.0', windMoa: '-2.1' };

  test('RC25 unverified elevation withholds drop and MOA on every row, not wind', () => {
    const [muzzle, far] = rows({ elevation: 'unverified', wind: 'verified' });
    expect(muzzle).toMatchObject({ drop: '–', elevMoa: '–' });
    expect(far).toMatchObject({
      drop: '–', elevMoa: '–', wind: '-30.0', windMoa: '-2.1', velocity: '600', energy: '2000',
    });
  });

  test('RC25 unverified wind shows the size only, and leaves elevation', () => {
    const [muzzle, far] = rows({ elevation: 'verified', wind: 'unverified' });
    expect(muzzle).toMatchObject({ drop: '-3.8', wind: '0.0', windMoa: '–' });
    expect(far).toMatchObject({ drop: '-150.0', elevMoa: '+10.3', wind: '±30.0', windMoa: '±2.1' });
  });

  test('RC25 unverified wind in imperial units', () => {
    expect(rows({ wind: 'unverified' }, 'imperial')[1]).toMatchObject({ wind: '±11.8', windMoa: '±2.1' });
  });

  test('RC25 unverified wind: positive drift also reads ±, near zero reads 0.0, missing reads a dash', () => {
    const one = windDriftCm => buildRangeCardRows(
      [{ ...P500, windDriftCm }], 500, 'metric', { wind: 'unverified' })[0];
    expect(one(30).wind).toBe('±30.0');
    expect(one(-0.04)).toMatchObject({ wind: '0.0', windMoa: '0.0' });
    expect(one(undefined)).toMatchObject({ wind: '–', windMoa: '–' });
  });

  test.each([
    ['corrected', { elevation: 'corrected', wind: 'corrected' }],
    ['verified', { elevation: 'verified', wind: 'verified' }],
    ['empty', {}],
    ['null', null],
    ['absent', undefined],
  ])('RC25 %s provenance is trusted', (_label, provenance) => {
    expect(rows(provenance)[1]).toMatchObject(trusted);
  });

  test('RC25 renderRangeCard applies each result\'s own provenance', () => {
    rc.renderRangeCard([
      result('A', { provenance: { elevation: 'unverified', wind: 'unverified' } }),
      result('B'),
    ], REQ, 'metric');
    const farCells = all('.range-card-section')
      .map(s => [...s.querySelector('tr:last-child').children].map(c => c.textContent));
    expect(farCells).toEqual([
      ['500', '–', '–', '±30.0', '±2.1', '600', '2000'],
      ['500', '-150.0', '+10.3', '-30.0', '-2.1', '600', '2000'],
    ]);
  });
});

describe('S25-12: formatRangeCardConditions', () => {
  test('RC10 exact metric and imperial strings', () => {
    expect(formatRangeCardConditions(REQ, 'metric')).toBe(METRIC_CONDITIONS);
    expect(formatRangeCardConditions(REQ)).toBe(METRIC_CONDITIONS);
    expect(formatRangeCardConditions(REQ, 'imperial')).toBe(IMPERIAL_CONDITIONS);
  });

  test('rounds whole-unit values and keeps non-default sight, angle and wind direction', () => {
    const req = {
      zeroRangeMeters: 100.4, sightHeightMm: 50.8, shootingAngleDegrees: 12.4,
      windSpeedKph: 16.6, windDirectionDeg: 269.6, temperatureC: -5.4, altitudeMeters: 1609.3,
    };
    expect(formatRangeCardConditions(req)).toBe(
      'Zero 100 m · Sight 50.8 mm · Angle 12° · Wind 17 km/h from 270° · -5 °C · Alt 1609 m');
    expect(formatRangeCardConditions(req, 'imperial')).toContain('Sight 2 in · Angle 12°');
  });

  test.each([undefined, null])('RC10 sight height and angle of %p use the engine defaults', absent => {
    const req = { ...REQ, sightHeightMm: absent, shootingAngleDegrees: absent };
    expect(formatRangeCardConditions(req)).toBe(METRIC_CONDITIONS);
  });

  test('RC10 a sight height of 0 is shown, not replaced by the default', () => {
    expect(formatRangeCardConditions({ ...REQ, sightHeightMm: 0 })).toContain('Sight 0 mm');
  });

  test('RC10 shooting angle, including no negative zero', () => {
    expect(formatRangeCardConditions({ ...REQ, shootingAngleDegrees: -30 })).toContain('Angle -30° ·');
    expect(formatRangeCardConditions({ ...REQ, shootingAngleDegrees: -0.2 })).toContain('Angle 0° ·');
  });

  test.each([
    ['sightHeightMm', NaN], ['sightHeightMm', '38.1'],
    ['shootingAngleDegrees', NaN], ['shootingAngleDegrees', '5'],
  ])('RC10 returns an empty string when %s is present as %p', (field, value) => {
    expect(formatRangeCardConditions({ ...REQ, [field]: value })).toBe('');
  });

  test('RC10 keeps a headwind direction of 0 and defaults an absent direction to 90', () => {
    expect(formatRangeCardConditions({ ...REQ, windDirectionDeg: 0 })).toContain('from 0°');
    const { windDirectionDeg, ...noDir } = REQ;
    expect(formatRangeCardConditions(noDir)).toContain('from 90°');
  });

  test.each([
    ['{}', {}],
    ['null', null],
    ['undefined', undefined],
    ['a function carrying the fields', Object.assign(() => {}, REQ)],
  ])('returns an empty string for %s', (_label, req) => {
    expect(formatRangeCardConditions(req)).toBe('');
  });

  test.each(['zeroRangeMeters', 'windSpeedKph', 'temperatureC', 'altitudeMeters'])(
    'returns an empty string when %s is not finite', field => {
      expect(formatRangeCardConditions({ ...REQ, [field]: NaN })).toBe('');
      expect(formatRangeCardConditions({ ...REQ, [field]: undefined })).toBe('');
    });
});

describe('S25-12: renderRangeCard', () => {
  const noteRows = () => texts('#rangeCardTable .range-card-note-row td');

  test.each([
    ['null', null],
    ['an empty array', []],
    ['a result with no points', [{ bullet: { name: 'A' }, points: [] }]],
    ['a result without a points field', [{ bullet: { name: 'A' } }]],
  ])('RC11 empty state for %s replaces a populated card', (_label, results) => {
    rc.renderRangeCard([result()], REQ, 'metric');
    expect($('rangeCardTable').children.length).toBeGreaterThan(0);
    expect($('rangeCardPrintBtn').disabled).toBe(false);

    rc.renderRangeCard(results, REQ, 'metric');
    expect($('rangeCardTable').children).toHaveLength(0);
    expect($('rangeCardEmpty').hidden).toBe(false);
    expect($('rangeCardEmpty').textContent).toBe('Run a simulation to build the range card.');
    expect($('rangeCardConditions').hidden).toBe(true);
    expect($('rangeCardConditions').textContent).toBe('');
    expect($('rangeCardPrintBtn').disabled).toBe(true);
  });

  test('RC12 single bullet DOM', () => {
    rc.renderRangeCard([result()], REQ, 'metric');
    expect(texts('#rangeCardTable thead th[scope="col"]')).toEqual(rangeCardHeaders('metric'));
    expect(all('#rangeCardTable tbody.range-card-section')).toHaveLength(1);
    expect(all('#rangeCardTable tbody[data-bullet-index="0"]')).toHaveLength(1);
    expect(document.querySelector('.range-card-bullet-row th[scope="rowgroup"][colspan="7"]').textContent)
      .toBe('A · G7');

    const dataRows = all('#rangeCardTable tbody tr:not([class])');
    expect(dataRows).toHaveLength(3);
    for (const tr of dataRows) {
      expect(tr.firstElementChild.matches('th[scope="row"]')).toBe(true);
      expect(tr.querySelectorAll('td')).toHaveLength(6);
      expect(tr.querySelectorAll('td[scope]')).toHaveLength(0);
    }
    // Cells are in header order.
    expect([...dataRows[2].children].map(c => c.textContent))
      .toEqual(['500', '-150.0', '+10.3', '-30.0', '-2.1', '600', '2000']);

    expect(noteRows()).toEqual([]);
    expect($('rangeCardEmpty').hidden).toBe(true);
    expect($('rangeCardConditions').hidden).toBe(false);
    expect($('rangeCardConditions').textContent).toBe(METRIC_CONDITIONS);
    expect($('rangeCardPrintBtn').disabled).toBe(false);
    expect(all('#rangeCard [style]')).toHaveLength(0);
  });

  test('RC13 multiple bullets give ordered sections and one print button', () => {
    rc.renderRangeCard([result('First'), result('Second')], REQ, 'metric');
    expect(all('.range-card-section').map(s => s.dataset.bulletIndex)).toEqual(['0', '1']);
    expect(texts('.range-card-bullet-row th')).toEqual(['First · G7', 'Second · G7']);
    expect(all('#rangeCardPrintBtn')).toHaveLength(1);
  });

  test.each([
    ['G1', 'A · G1'], ['G5', 'A · G5'], ['G7', 'A · G7'], ['custom', 'A · CUSTOM'],
    [undefined, 'A'], ['G8', 'A'], ['toString', 'A'],
  ])('RC14 heading suffix for dragModel %p', (dragModel, heading) => {
    rc.renderRangeCard([result('A', { dragModel })], REQ, 'metric');
    expect(texts('.range-card-bullet-row th')).toEqual([heading]);
  });

  test('RC15 a markup-like bullet name stays literal text', () => {
    const name = '<img src=x onerror=alert(1)>';
    rc.renderRangeCard([result(name, { dragModel: undefined })], REQ, 'metric');
    expect(texts('.range-card-bullet-row th')).toEqual([name]);
    expect(document.querySelector('#rangeCard img')).toBeNull();
  });

  test('RC16 a trajectory that ends early gets a final note row', () => {
    rc.renderRangeCard([result('A', { points: [P0, P100, at(300)] })], REQ, 'metric');
    expect(noteRows()).toEqual(['Trajectory ends at 300 m.']);
    const last = $('rangeCardTable').querySelector('tbody').lastElementChild;
    expect(last.className).toBe('range-card-note-row');
    expect(last.querySelector('td').getAttribute('colspan')).toBe('7');
  });

  test('RC16 the early-end note uses the display units', () => {
    rc.renderRangeCard([result('A', { points: [P0, at(300)] })], REQ, 'imperial');
    expect(noteRows()).toEqual(['Trajectory ends at 328 yd.']);
  });

  test('RC16 the early-end note has a 0.5 m tolerance', () => {
    rc.renderRangeCard([result('A', { points: [P0, at(499.5)] })], REQ, 'metric');
    expect(noteRows()).toEqual([]);
    rc.renderRangeCard([result('A', { points: [P0, at(499.4)] })], REQ, 'metric');
    expect(noteRows()).toEqual(['Trajectory ends at 499 m.']);
  });

  test.each([Infinity, '500', -5])('RC16 no early-end note when the max is %p', maxRangeMeters => {
    rc.renderRangeCard([result('A', { points: [at(-10)] })], { ...REQ, maxRangeMeters }, 'metric');
    expect(all('.range-card-section tr:not([class])')).toHaveLength(1);
    expect(noteRows()).toEqual([]);
  });

  test.each([
    ['empty points', { points: [] }],
    ['no points field', { points: undefined }],
  ])('RC16 a result with %s next to a normal one says there is no data', (_label, extra) => {
    rc.renderRangeCard([result('A'), result('B', extra)], REQ, 'metric');
    const second = all('.range-card-section')[1];
    expect([...second.querySelectorAll('tr')].map(tr => tr.textContent))
      .toEqual(['B · G7', 'No trajectory data.']);
    expect(second.querySelector('.range-card-note-row td').getAttribute('colspan')).toBe('7');
    expect($('rangeCardPrintBtn').disabled).toBe(false);
  });

  test('a card with data renders when only a later result has points', () => {
    rc.renderRangeCard([result('A', { points: [] }), result('B')], REQ, 'metric');
    expect(all('.range-card-section')).toHaveLength(2);
    expect($('rangeCardEmpty').hidden).toBe(true);
  });

  const longPoints = [P0, P500, at(9000)];
  const ranges = () => texts('.range-card-section th[scope="row"]');

  test.each([['{}', {}], ['null', null]])(
    'RC17a results[0].request supplies conditions and cap when req is %s', (_label, req) => {
      rc.renderRangeCard([result('A', { request: REQ, points: longPoints })], req, 'metric');
      expect($('rangeCardConditions').hidden).toBe(false);
      expect($('rangeCardConditions').textContent).toBe(METRIC_CONDITIONS);
      expect(ranges()).toEqual(['0', '500']);
    });

  test('RC17b results[0].request wins over a different req', () => {
    const other = { ...OTHER, maxRangeMeters: 100 };
    rc.renderRangeCard([result('A', { request: REQ })], other, 'metric');
    expect($('rangeCardConditions').textContent).toBe(METRIC_CONDITIONS);
    expect($('rangeCardTable').textContent).not.toContain('Zero 300 m');
    expect(ranges()).toEqual(['0', '100', '500']);
  });

  test('RC17c req is used when the result has no request', () => {
    rc.renderRangeCard([result('A', { points: longPoints })], REQ, 'metric');
    expect($('rangeCardConditions').textContent).toBe(METRIC_CONDITIONS);
    expect(ranges()).toEqual(['0', '500']);
  });

  test.each([['{}', {}], ['null', null]])(
    'RC17d with no zero anywhere (req %s), conditions are cleared and rows are uncapped', (_label, req) => {
      rc.renderRangeCard([result()], REQ, 'metric');
      rc.renderRangeCard([result('A', { points: longPoints })], req, 'metric');
      expect($('rangeCardConditions').hidden).toBe(true);
      expect($('rangeCardConditions').textContent).toBe('');
      expect(ranges()).toEqual(['0', '500', '9000']);
      expect(noteRows()).toEqual([]);
      expect($('rangeCardPrintBtn').disabled).toBe(false);
    });

  test.each([
    ['a zero of 0', { ...REQ, zeroRangeMeters: 0, maxRangeMeters: 100 }],
    ['a string zero', { ...REQ, zeroRangeMeters: '300', maxRangeMeters: 100 }],
    ['an infinite zero', { ...REQ, zeroRangeMeters: Infinity, maxRangeMeters: 100 }],
    ['a function', Object.assign(() => {}, OTHER, { maxRangeMeters: 100 })],
    ['null', null],
  ])('RC17e a results[0].request that is %s is passed over for req', (_label, request) => {
    rc.renderRangeCard([result('A', { request })], REQ, 'metric');
    expect($('rangeCardConditions').textContent).toBe(METRIC_CONDITIONS);
    expect(ranges()).toEqual(['0', '100', '500']);
  });

  test('RC26 after a failed run, a re-render keeps the conditions of the displayed results', () => {
    const results = [result('A', { request: REQ })];
    rc.renderRangeCard(results, REQ, 'metric');
    rc.renderRangeCard(results, OTHER, 'imperial');
    expect($('rangeCardConditions').textContent).toBe(IMPERIAL_CONDITIONS);
    expect($('rangeCardTable').textContent).not.toContain('Zero 328 yd');
  });

  test('RC18 a re-render replaces the table in the new units', () => {
    rc.renderRangeCard([result()], REQ, 'metric');
    rc.renderRangeCard([result()], REQ, 'imperial');
    expect(all('#rangeCardTable thead')).toHaveLength(1);
    expect(all('#rangeCardTable tbody')).toHaveLength(1);
    expect(texts('#rangeCardTable thead th')[0]).toBe('Range (yd)');
    expect(texts('.range-card-section th[scope="row"]')).toEqual(['0', '109', '547']);
    expect($('rangeCardConditions').textContent).toBe(IMPERIAL_CONDITIONS);
  });

  test('defaults to metric', () => {
    rc.renderRangeCard([result()], REQ);
    expect(texts('#rangeCardTable thead th')[0]).toBe('Range (m)');
  });

  const printTitle = () => {
    const headRows = all('#rangeCardTable thead tr');
    expect(headRows).toHaveLength(2);
    const [first, columns] = headRows;
    expect(first.className).toBe('range-card-print-only');
    expect(first.children).toHaveLength(1);
    expect(first.firstElementChild.matches('td[colspan="7"]')).toBe(true);
    expect(columns.querySelectorAll('th[scope="col"]')).toHaveLength(7);
    return first.textContent;
  };

  test('RC27 the repeating header carries the title and conditions for printed pages', () => {
    rc.renderRangeCard([result()], REQ, 'metric');
    expect(printTitle()).toBe(`RANGE CARD · ${METRIC_CONDITIONS}`);
    rc.renderRangeCard([result()], REQ, 'imperial');
    expect(printTitle()).toBe(`RANGE CARD · ${IMPERIAL_CONDITIONS}`);
  });

  test('RC27 the repeating header is the title alone when there are no conditions', () => {
    rc.renderRangeCard([result()], {}, 'metric');
    expect(printTitle()).toBe('RANGE CARD');
  });

  describe('RC28 continuation rows', () => {
    const manyPoints = n => Array.from({ length: n }, (_, i) => at(i * 5));
    const render = (n, name = 'A') => rc.renderRangeCard(
      [result(name, { dragModel: 'G1', points: manyPoints(n) })],
      { ...REQ, maxRangeMeters: 5 * n - 5 }, 'metric');
    // Number of data rows ahead of each "(continued)" row.
    const cuts = () => {
      let dataRows = 0;
      const found = [];
      for (const tr of all('.range-card-section tr')) {
        if (tr.classList.contains('range-card-continued-row')) found.push(dataRows);
        else if (!tr.className) dataRows++;
      }
      return found;
    };

    test('a section that fits one page (the default 41 rows) adds no rows', () => {
      render(41);
      expect(all('#rangeCardTable tbody tr')).toHaveLength(42); // heading + 41 steps (E2E count)
      expect(cuts()).toEqual([]);
      expect($('rangeCardTable').querySelector('.range-card-section--long')).toBeNull();
    });

    test.each([
      [42, [40]],
      [80, [40]],
      [81, [40]], // a lone 81st row stays with its page
      [82, [40, 80]],
      [201, [40, 80, 120, 160]],
    ])('a section of %i rows repeats the bullet name before rows %p', (n, expected) => {
      render(n);
      expect(cuts()).toEqual(expected);
      expect(all('.range-card-section th[scope="row"]')).toHaveLength(n);
      expect(all('.range-card-section')[0].classList.contains('range-card-section--long')).toBe(true);
      expect(texts('.range-card-continued-row td')).toEqual(expected.map(() => 'A · G1 (continued)'));
    });

    test('a continuation row is print-only, spans the table and sits before data row 40', () => {
      render(81);
      const row = document.querySelector('.range-card-continued-row');
      expect(row.classList.contains('range-card-print-only')).toBe(true);
      expect(row.querySelector('td').getAttribute('colspan')).toBe('7');
      expect(row.previousElementSibling.firstElementChild.textContent).toBe('195'); // data row 39
      expect(row.nextElementSibling.firstElementChild.textContent).toBe('200');     // data row 40
    });

    test.each(['<b>x</b> (continued)', '<img src=x onerror=alert(1)>'])(
      'the bullet name %s stays literal text', name => {
        render(42, name);
        expect(texts('.range-card-bullet-row th')).toEqual([`${name} · G1`]);
        expect(texts('.range-card-continued-row td')).toEqual([`${name} · G1 (continued)`]);
        expect(document.querySelector('#rangeCard b, #rangeCard img')).toBeNull();
      });
  });

  test.each(['rangeCardTable', 'rangeCardEmpty', 'rangeCardConditions', 'rangeCardPrintBtn'])(
    'RC24 returns without throwing or rendering when #%s is missing', id => {
      $(id).remove();
      expect(() => rc.renderRangeCard([result()], REQ, 'metric')).not.toThrow();
      expect(all('#rangeCard tbody')).toHaveLength(0);
    });
});

describe('S25-12: print isolation', () => {
  function initAndRender() {
    rc.initRangeCard();
    rc.renderRangeCard([result()], REQ, 'metric');
  }

  test('exports the print class name', () => {
    expect(RANGE_CARD_PRINT_CLASS).toBe(PRINT_CLASS);
  });

  test('RC19 the button sets the class before printing and afterprint removes it', () => {
    initAndRender();
    const seen = [];
    window.print = jest.fn(() => seen.push(hasPrintClass()));
    $('rangeCardPrintBtn').click();
    expect(seen).toEqual([true]);
    fire('beforeprint');
    expect(hasPrintClass()).toBe(true);
    fire('afterprint');
    expect(hasPrintClass()).toBe(false);
  });

  test('the print request is consumed: a later print without afterprint reverts to DOPE', () => {
    initAndRender();
    $('rangeCardPrintBtn').click();
    fire('beforeprint');
    expect(hasPrintClass()).toBe(true);
    fire('beforeprint');
    expect(hasPrintClass()).toBe(false);
  });

  test('RC20 beforeprint with no button click removes a stale class', () => {
    initAndRender();
    document.documentElement.classList.add(PRINT_CLASS);
    fire('beforeprint');
    expect(hasPrintClass()).toBe(false);
  });

  test('RC21 Print DOPE is unaffected', () => {
    initAndRender();
    const seen = [];
    window.print = jest.fn(() => { fire('beforeprint'); seen.push(hasPrintClass()); });
    $('dopePrintBtn').addEventListener('click', () => window.print()); // as initDopeCard wires it
    $('rangeCardPrintBtn').click();
    $('dopePrintBtn').click(); // no afterprint in between
    expect(seen).toEqual([true, false]);
  });

  test('RC22 the button does nothing before results exist', () => {
    rc.initRangeCard();
    expect($('rangeCardPrintBtn').disabled).toBe(true);
    $('rangeCardPrintBtn').click();
    expect(window.print).not.toHaveBeenCalled();
    expect(hasPrintClass()).toBe(false);
  });

  test('RC24 init without the button does not throw or add window listeners', () => {
    $('rangeCardPrintBtn').remove();
    expect(() => rc.initRangeCard()).not.toThrow();
    expect(addSpy).not.toHaveBeenCalled();
  });
});

describe('S25-12: source guard', () => {
  test('RC23 range-card.js uses no HTML string sinks', () => {
    const source = readFileSync(resolve(appDir, 'range-card.js'), 'utf-8');
    expect(source).toContain('textContent');
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
  });
});
