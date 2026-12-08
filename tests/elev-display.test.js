// ELEV-2: withholding by provenance, the muzzle row and the range guards
// (contract §6.6, §7.2, §7.3; tests D1–D4, D6, T1–T3).
const { _mockUpdate: mockChartUpdate } = require('chart.js');

HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

const {
  renderTable, onSortHeaderClick, _resetTableState,
} = require('../app/table.js');
const {
  renderCharts, updateReadout, renderStatCards, _detectUpdateMode,
  _getChartState, _getChartMeta, _resetChartState,
} = require('../app/charts.js');
const {
  renderDopeCard, renderMpbrTool, initBcSolver, initMvTruing, initBcTruing, setToolsUnitSystem, _resetToolsState,
} = require('../app/tools.js');

beforeEach(() => _resetToolsState());
const { computeAdjustments } = require('../app/prefs.js');

const TRUSTED  = Object.freeze({ elevation: 'verified', wind: 'verified' });
const NO_ELEV  = Object.freeze({ elevation: 'unverified', wind: 'verified' });
const NO_WIND  = Object.freeze({ elevation: 'corrected', wind: 'unverified' });

/** Muzzle, 100 m and 200 m points of an already line-of-sight trajectory. */
function makeResult(id, provenance, overrides = {}) {
  return {
    bullet: {
      id, name: id, muzzleVelocityMps: 800, muzzleEnergyJoules: 3500,
      ballisticCoefficient: 0.45, bulletWeightGrams: 10,
    },
    points: [
      { rangeMeters: 0,   dropCm: -3.8, velocityMps: 800, energyJoules: 3500, windDriftCm: 0,    timeOfFlightSec: 0 },
      { rangeMeters: 100, dropCm: 0,    velocityMps: 750, energyJoules: 3000, windDriftCm: -3.5, timeOfFlightSec: 0.13 },
      { rangeMeters: 200, dropCm: -14,  velocityMps: 700, energyJoules: 2600, windDriftCm: 12,   timeOfFlightSec: 0.27 },
    ],
    supersonicLimitMeters: 800,
    maxOrdinateCm: 1.2,
    maxOrdinateRangeMeters: 60,
    ...(provenance ? { provenance } : {}),
    ...overrides,
  };
}

afterEach(() => {
  setToolsUnitSystem('metric');
  _resetTableState();
  _resetChartState();
  mockChartUpdate.mockClear();
});

// ── Data table ───────────────────────────────────────────────────────────────

describe('D1 / D6: data table', () => {
  beforeEach(() => {
    document.body.innerHTML = '<table id="dataTable"><thead><tr></tr></thead><tbody id="tableBody"></tbody></table>';
  });

  /** [round, range, drop, wind, moa, mrad] per row, in display order. */
  const rows = () => [...document.querySelectorAll('#tableBody tr')].map(tr => {
    const cells = [...tr.querySelectorAll('td')].map(td => td.textContent.trim());
    return [cells[0], cells[1], cells[2], cells[5], cells[7], cells[8]];
  });

  test('D6: a computed result shows the muzzle drop but no muzzle angles', () => {
    renderTable([makeResult('A')]);
    expect(rows()[0]).toEqual(['A', '0', '-3.8 cm', '0 cm', '–', '–']);
    expect(rows()[1]).toEqual(['A', '100', '0 cm', '-3.5 cm', '0', '0']);
    expect(rows()[2]).toEqual(['A', '200', '-14 cm', '+12 cm', '+2.4', '+0.7']);
  });

  test('D1: unverified elevation shows dashes for drop, MOA and MRAD only', () => {
    renderTable([makeResult('E', NO_ELEV)]);
    expect(rows()[2]).toEqual(['E', '200', '–', '+12 cm', '–', '–']);
    expect(rows()[1]).toEqual(['E', '100', '–', '-3.5 cm', '–', '–']);
  });

  test('D1: unverified wind shows size only; zero is unsigned', () => {
    renderTable([makeResult('W', NO_WIND)]);
    expect(rows().map(r => r[3])).toEqual(['0 cm', '±3.5 cm', '±12 cm']);
    expect(rows()[2].slice(2)).toEqual(['-14 cm', '±12 cm', '+2.4', '+0.7']);
  });

  test.each([
    ['only an elevation axis', { elevation: 'verified' }, ['-14 cm', '±12 cm']],
    ['only a wind axis', { wind: 'verified' }, ['–', '+12 cm']],
    ['both axes', { elevation: 'corrected', wind: 'verified' }, ['-14 cm', '+12 cm']],
    ['null', null, ['–', '±12 cm']],
    ['a string', 'verified', ['–', '±12 cm']],
    ['unknown values', { elevation: 'bogus', wind: 'bogus' }, ['–', '±12 cm']],
    ['an array', Object.assign([], TRUSTED), ['–', '±12 cm']],
  ])('D7: %s as provenance fails closed', (_label, provenance, expected) => {
    renderTable([makeResult('A', undefined, { provenance })]);
    expect(rows()[2].slice(2, 4)).toEqual(expected);
  });

  test('D1: imperial wind of unknown direction is shown as size', () => {
    renderTable([makeResult('W', NO_WIND)], 'imperial');
    expect(rows()[2][3]).toBe('±4.7 in');
  });

  const mixed = () => [
    makeResult('E', NO_ELEV),
    makeResult('A', TRUSTED, { points: makeResult('A').points.slice(1) }),
  ];

  test.each(['drop', 'moa', 'mrad'])('D1: sorting by %s puts withheld rows last in both directions', key => {
    renderTable(mixed());
    onSortHeaderClick(key);
    expect(rows().map(r => r[0])).toEqual(['A', 'A', 'E', 'E', 'E']);
    onSortHeaderClick(key);
    expect(rows().map(r => r[0])).toEqual(['A', 'A', 'E', 'E', 'E']);
  });

  test('D6: the muzzle row sorts last by angle', () => {
    renderTable([makeResult('A')]);
    onSortHeaderClick('moa');
    expect(rows().map(r => r[1])).toEqual(['100', '200', '0']);
    onSortHeaderClick('moa');
    expect(rows().map(r => r[1])).toEqual(['200', '100', '0']);
  });

  test('D1: wind of unknown direction sorts by size', () => {
    renderTable([makeResult('W', NO_WIND)]);
    onSortHeaderClick('windDrift');
    expect(rows().map(r => r[3])).toEqual(['0 cm', '±3.5 cm', '±12 cm']);
  });

  test('known wind still sorts by signed value', () => {
    renderTable([makeResult('A')]);
    onSortHeaderClick('windDrift');
    expect(rows().map(r => r[3])).toEqual(['-3.5 cm', '0 cm', '+12 cm']);
  });
});

// ── DOPE card and MPBR ───────────────────────────────────────────────────────

describe('D2: DOPE card', () => {
  beforeEach(() => {
    document.body.innerHTML = '<table id="dopeTable"></table><div id="dopeClickNote"></div>';
  });
  const headings = () => [...document.querySelectorAll('#dopeTable thead tr:last-child th')]
    .slice(1).map(th => th.textContent);
  /** Cells of the 200 m row, keyed by column heading. */
  const rowAt200 = (offset = 0, width = headings().length) => {
    const row = [...document.querySelectorAll('#dopeTable tbody tr')]
      .find(tr => tr.querySelector('td').textContent === '200');
    const cells = [...row.querySelectorAll('td')].slice(1 + offset, 1 + offset + width).map(td => td.textContent);
    return Object.fromEntries(headings().slice(offset, offset + width).map((h, i) => [h, cells[i]]));
  };

  test('a trusted result shows signed values and correction directions', () => {
    renderDopeCard([makeResult('A')], null);
    expect(rowAt200()).toEqual({
      'MOA↑': '+2.4', 'MRAD↑': '+0.7', 'Elev Clicks': '+10 U',
      'Drift MOA': '+2.1', 'Drift MRAD': '+0.6', 'Wind Clicks': '8 L',
    });
  });

  test('unverified elevation dashes the three elevation columns only', () => {
    renderDopeCard([makeResult('E', NO_ELEV)], null);
    expect(rowAt200()).toEqual({
      'MOA↑': '–', 'MRAD↑': '–', 'Elev Clicks': '–',
      'Drift MOA': '+2.1', 'Drift MRAD': '+0.6', 'Wind Clicks': '8 L',
    });
  });

  test('unverified wind shows size and L/R?', () => {
    renderDopeCard([makeResult('W', NO_WIND)], null);
    expect(rowAt200()).toEqual({
      'MOA↑': '+2.4', 'MRAD↑': '+0.7', 'Elev Clicks': '+10 U',
      'Drift MOA': '±2.1', 'Drift MRAD': '±0.6', 'Wind Clicks': '8 L/R?',
    });
  });

  test('the hold column is L/R? as well', () => {
    const request = { windSpeedKph: 20 };
    renderDopeCard([makeResult('W', NO_WIND, { request }), makeResult('A', undefined, { request })], null);
    const unknown = rowAt200(0, 7);
    const known = rowAt200(7, 7);
    expect(known['Hold MOA/10 KPH']).toBe('1.0 L');
    expect(unknown['Hold MOA/10 KPH']).toBe('1.0 L/R?');
    expect(unknown['Wind Clicks']).toBe('8 L/R?');
  });

  test('each bullet column follows its own provenance', () => {
    renderDopeCard([makeResult('E', NO_ELEV), makeResult('A')], null);
    expect(rowAt200(0, 6)['MOA↑']).toBe('–');
    expect(rowAt200(6, 6)['MOA↑']).toBe('+2.4');
  });
});

describe('D4: MPBR', () => {
  beforeEach(() => { document.body.innerHTML = '<div id="mpbrResults"></div>'; });
  const entries = () => [...document.querySelectorAll('.mpbr-entry')].map(
    e => [e.querySelector('.tool-label').textContent, e.querySelector('.tool-value').textContent],
  );

  test('is withheld for unverified elevation', () => {
    renderMpbrTool([makeResult('E', NO_ELEV), makeResult('A')]);
    expect(entries()[0]).toEqual(['E', 'MPBR: – · elevation unverified']);
    expect(entries()[1][1]).toMatch(/^MPBR: [\d.]+ m/);
    expect(document.querySelectorAll('.mpbr-warning')).toHaveLength(0);
  });

  test('shows no number even without points, and escapes the name', () => {
    const result = makeResult('E', NO_ELEV, { points: [] });
    result.bullet.name = '<img src=x>';
    renderMpbrTool([result]);
    expect(entries()).toEqual([['<img src=x>', 'MPBR: – · elevation unverified']]);
    expect(document.querySelector('#mpbrResults img')).toBeNull();
  });
});

// ── Charts, readout and stat cards ───────────────────────────────────────────

describe('D3 / D6: charts', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <span id="modelStatus"></span><div id="simulationError" hidden></div>
      <div id="emptyState"></div>
      <div id="resultsContainer">
        <div id="chartContainer"></div>
        <div id="rangeReadout"><span id="readoutRange"></span><button id="readoutPin"></button>
          <table><tbody id="readoutBody"></tbody></table></div>
      </div>`;
  });

  const labels = id => _getChartState().charts[id].data.datasets.map(d => d.label);
  const annotation = label => _getChartMeta('dropChart').annotations.find(a => a.label === label);
  const spinning = result => {
    result.points.forEach(p => { p.spinDriftCm = 1; p.coriolisDeflectionCm = 0.5; });
    return result;
  };

  function expectWithheld() {
    expect(labels('dropChart')).toEqual(['A', 'W']);
    expect(labels('adjustChart')).toEqual(['A MOA', 'W MOA', 'A MRAD', 'W MRAD']);
    expect(labels('windChart')).toEqual([
      'E', 'A',
      'E (spin drift)', 'A (spin drift)', 'W (spin drift)',
      'E (coriolis)', 'A (coriolis)', 'W (coriolis)',
    ]);
    expect(labels('velocityChart')).toEqual(['E', 'A', 'W']);
    expect(labels('energyChart')).toEqual(['E', 'A', 'W']);
  }
  const three = () => [
    spinning(makeResult('E', NO_ELEV, { maxOrdinateCm: 999, maxOrdinateRangeMeters: 999 })),
    spinning(makeResult('A', undefined, { maxOrdinateCm: 5, maxOrdinateRangeMeters: 55 })),
    spinning(makeResult('W', NO_WIND)),
  ];

  test('omit drop and adjustment series for unverified elevation and wind series for unverified wind', async () => {
    await renderCharts(three());
    expectWithheld();
  });

  test('take MAX ORD and PEAK from the first trusted result', async () => {
    await renderCharts(three());
    expect(annotation('MAX ORD').value).toBe(5);
    expect(annotation('PEAK').value).toBe(55);
  });

  test('draw no MAX ORD or PEAK when no result is trusted', async () => {
    await renderCharts([makeResult('E', NO_ELEV)]);
    expect(annotation('MAX ORD')).toBeUndefined();
    expect(annotation('PEAK')).toBeUndefined();
    expect(annotation('SUPERSONIC ←')).toBeDefined();
    expect(labels('dropChart')).toEqual([]);
    expect(labels('adjustChart')).toEqual([]);
  });

  test('keep withholding when bullets are added to existing charts', async () => {
    const [e, a, w] = three();
    await renderCharts([a]);
    await renderCharts([a, e, w]);
    expect(labels('dropChart')).toEqual(['A', 'W']);
    expect(labels('adjustChart')).toEqual(['A MOA', 'A MRAD', 'W MOA', 'W MRAD']);
    expect(labels('windChart').slice(0, 2)).toEqual(['A', 'E']);
  });

  test('rebuild when the same bullet comes back with different provenance', async () => {
    await renderCharts([makeResult('A')]);
    await renderCharts([makeResult('A', NO_ELEV)]);
    expect(labels('dropChart')).toEqual([]);
    expect(labels('adjustChart')).toEqual([]);
    expect(annotation('MAX ORD')).toBeUndefined();
    await renderCharts([makeResult('A', NO_WIND)]);
    expect(labels('dropChart')).toEqual(['A']);
    expect(labels('windChart')).toEqual([]);
  });

  test.each([
    ['elevation', { elevation: 'unverified', wind: 'verified' }],
    ['wind', { elevation: 'verified', wind: 'unverified' }],
  ])('_detectUpdateMode is full when %s provenance differs', (_axis, changed) => {
    const prev = [makeResult('A', TRUSTED)];
    expect(_detectUpdateMode(prev, [makeResult('A', { ...TRUSTED })], 'metric', 'metric')).toBe('noop');
    expect(_detectUpdateMode(prev, [makeResult('A', changed)], 'metric', 'metric')).toBe('full');
  });

  test('D6: the adjustment chart has a gap at the muzzle', async () => {
    await renderCharts([makeResult('A')]);
    const [moa, mrad] = _getChartState().charts.adjustChart.data.datasets;
    expect(moa.data[0]).toEqual({ x: 0, y: null });
    expect(mrad.data[0]).toEqual({ x: 0, y: null });
    expect(moa.data[2]).toEqual({ x: 200, y: computeAdjustments(-14, 200).moa });
    // The drop chart keeps the sight-height offset
    expect(_getChartState().charts.dropChart.data.datasets[0].data[0]).toEqual({ x: 0, y: -3.8 });
  });

  test('the readout dashes unverified drop and shows unverified wind as size', () => {
    const results = [makeResult('E', NO_ELEV), makeResult('W', NO_WIND), makeResult('A')];
    updateReadout(results, 2);
    const cells = [...document.querySelectorAll('#readoutBody tr')].map(tr => {
      const td = tr.querySelectorAll('td');
      return [td[1].textContent, td[5].textContent];
    });
    expect(cells).toEqual([['–', '+12 cm'], ['-14 cm', '±12 cm'], ['-14 cm', '+12 cm']]);
  });

  test('stat cards dash the max ordinate of unverified elevation', () => {
    const container = document.createElement('div');
    renderStatCards([
      makeResult('E', NO_ELEV, { maxOrdinateCm: 999, maxOrdinateRangeMeters: 888 }),
      makeResult('A'),
    ], container);
    const [hidden, shown] = [...container.querySelectorAll('.stat-card')].map(c => c.textContent);
    expect(hidden).toContain('– max ordinate');
    expect(hidden).not.toContain('999');
    expect(hidden).not.toContain('888');
    expect(shown).toContain('1.2 cm max ordinate @ 60 m');
  });
});

// ── Range guards ─────────────────────────────────────────────────────────────

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe.each([
  ['T1: MV truing', initMvTruing, 'solveTruedMV', 850,  'truingRange', 'truingDrop', 'truingCalc', 'truingError'],
  ['T2: BC truing', initBcTruing, 'solveTruedBC', 0.45, 'bcTruingRange', 'bcTruingDrop', 'solveBcBtn', 'bcTruingError'],
])('%s range guard', (_label, init, solverKey, solvedVal, rangeId, dropId, buttonId, errorId) => {
  let solver;

  beforeEach(() => {
    document.body.innerHTML = `
      <input id="truingRange"><input id="truingDrop"><select id="truingDropUnit"><option value="cm">cm</option></select>
      <button id="truingCalc"></button><small id="truingError"></small>
      <div id="truingResult"><span id="truingMV"></span><span id="truingDelta"></span><button id="truingApply"></button><span id="truingApplyMsg"></span></div>
      <input id="bcTruingRange"><input id="bcTruingDrop"><select id="bcTruingDropUnit"><option value="cm">cm</option></select>
      <button id="solveBcBtn"></button><small id="bcTruingError"></small>
      <div id="bcTruingResult"><span id="bcTruingValue"></span><span id="bcTruingCatalog"></span><span id="bcTruingDelta"></span><button id="applyBcBtn"></button><span id="bcTruingApplyMsg"></span></div>`;
    solver = jest.fn(async () => solvedVal);
  });

  async function solve(zeroRangeMeters, range, units = 'metric') {
    const bullet = { name: 'A', ballisticCoefficient: 0.45, muzzleVelocityMps: 800 };
    init({
      getContext: () => ({ bullet, baseBullet: bullet, req: { zeroRangeMeters, temperatureC: 15 } }),
      [solverKey]: solver,
      saveTrued: jest.fn(),
    });
    setToolsUnitSystem(units);
    document.getElementById(rangeId).value = String(range);
    document.getElementById(dropId).value = '10';
    document.getElementById(buttonId).click();
    await flush();
    return document.getElementById(errorId).textContent;
  }

  test.each([50, 100])('refuses %i m with a 100 m zero without simulating', async range => {
    expect(await solve(100, range)).toBe('Observed range must be beyond your zero range (100 m).');
    expect(solver).not.toHaveBeenCalled();
  });

  test('names the zero in imperial units', async () => {
    expect(await solve(91.44, 100, 'imperial')).toBe('Observed range must be beyond your zero range (100 yd).');
    expect(solver).not.toHaveBeenCalled();
  });

  test('simulates beyond the zero', async () => {
    expect(await solve(100, 101)).not.toContain('beyond your zero range');
    expect(solver).toHaveBeenCalled();
  });
});

describe('T3: BC back-calculator range guard', () => {
  let solver;

  beforeEach(() => {
    document.body.innerHTML = `
      <input id="bcCalcWeightG"><input id="bcCalcMvMps"><input id="bcCalcDropCm"><input id="bcCalcRangeM">
      <input id="bcCalcAltM" value="0"><input id="bcCalcTempC" value="15">
      <button id="bcCalcBtn"></button><div id="bcCalcResult"></div>`;
    solver = jest.fn(async () => 0.45);
  });

  async function calculate(range, units = 'metric') {
    initBcSolver(solver);
    setToolsUnitSystem(units);
    const values = { bcCalcWeightG: '10', bcCalcMvMps: '800', bcCalcDropCm: '-20', bcCalcRangeM: String(range) };
    for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
    document.getElementById('bcCalcBtn').click();
    await flush();
    return document.getElementById('bcCalcResult').textContent;
  }

  test.each([50, 100])('refuses %i m without calling the solver', async range => {
    expect(await calculate(range)).toBe('Range must be beyond the 100 m zero.');
    expect(solver).not.toHaveBeenCalled();
    expect(document.getElementById('bcCalcBtn').disabled).toBe(false);
  });

  test('compares in metres when the input is in yards', async () => {
    expect(await calculate(109, 'imperial')).toBe('Range must be beyond the 100 m zero.');
    expect(solver).not.toHaveBeenCalled();
  });

  test('solves beyond 100 m', async () => {
    expect(await calculate(101)).toBe('G1 BC0.4500');
    expect(solver).toHaveBeenCalledWith(expect.objectContaining({ rangeM: 101 }));
  });
});
