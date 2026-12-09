const {
  mountAppDOM, setupTestEnv, resetBallisticsTestState,
} = require('./helpers/dom-fixture.js');
const { flushMicrotasks } = setupTestEnv();

const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

jest.mock('../app/physics/engine-async.ts', () => {
  let actualEngine;
  const getActualEngine = () => (actualEngine ??= jest.requireActual('../app/physics/engine.ts'));
  return {
    simulateAsync: jest.fn(),
    solveBCAsync: jest.fn(),
    solveTruedMVAsync: jest.fn(p => Promise.resolve(getActualEngine().solveTruedMV(p))),
    solveTruedBCAsync: jest.fn(p => Promise.resolve(getActualEngine().solveTruedBC(p))),
    energyProfileAsync: jest.fn(),
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulateAsync, energyProfileAsync } = require('../app/physics/engine-async.ts');
const mod = require('../app/ballistics.js');

describe('shared render & tool card integration', () => {
  beforeEach(() => {
    resetBallisticsTestState(mod, {
      MockChart,
      mockChartDestroy,
      mockChartUpdate,
      mockChartDraw,
      simulateAsync,
    });
  });

  afterAll(() => {
    jest.useRealTimers();
  });

// ─────────────────────────────────────────────────────────────────────────────
// S25-14: FRHP card integration tests
// ─────────────────────────────────────────────────────────────────────────────
describe('S25-14: FRHP card integration', () => {
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

  function makeFrhpResults(maxRange = 1000, step = 100) {
    const points = [];
    for (let r = 0; r <= maxRange; r += step) {
      points.push({ rangeMeters: r, dropCm: 0, velocityMps: 800, energyJoules: 3000, windDriftCm: 0, timeOfFlightSec: 0 });
    }
    return [{
      bullet: { id: '308-win-168gr', name: '.308 Win 168gr BTHP',
                muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
                ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: { zeroRangeMeters: 100 },
      points,
      maxOrdinateCm: 8.1, maxOrdinateRangeMeters: 68, supersonicLimitMeters: 823,
    }];
  }

  test('renderResults populates frhpSummary when toolsPanel is active', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    const results = makeFrhpResults();
    await mod.renderResults(results, { zeroRangeMeters: 100 });
    await flush();
    const summary = document.getElementById('frhpSummary');
    expect(summary.textContent).toContain('m');
    // Should show R95 ≈ 176 m (Variant B)
    expect(document.getElementById('frhpR95').textContent).toBe('176 m');
  });

  test('switchTab tools with dirty results renders frhpSummary', async () => {
    // Render results (tools panel not active, so it goes dirty)
    await mod.renderResults(makeFrhpResults(), { zeroRangeMeters: 100 });
    await flush();
    // Now switch to tools tab → should flush and render FRHP
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    await flush();
    expect(document.getElementById('frhpR95').textContent).toBe('176 m');
  });

  test('_ensureToolsLoaded calls initFrhpTool (input events are wired after tab switch)', async () => {
    // Switch to tools tab to trigger _ensureToolsLoaded
    await mod.renderResults(makeFrhpResults(), { zeroRangeMeters: 100 });
    await flush();
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    await flush();
    // After initFrhpTool, changing the dispersion and firing input should update frhpSummary
    document.getElementById('frhpDispersionMoa').value = '2';
    document.getElementById('frhpDispersionMoa').dispatchEvent(new Event('input'));
    // R95(2 MOA) ≈ 88 m
    expect(document.getElementById('frhpR95').textContent).toBe('88 m');
  });

  test('unit toggle metric→imperial→metric on #frhpTargetCm: 25 → 9.8 → 25 (no drift)', async () => {
    mod.init();
    // Initial metric value
    expect(document.getElementById('frhpTargetCm').value).toBe('25');
    // Switch to imperial
    await mod.setUnitSystem('imperial');
    expect(document.getElementById('frhpTargetCm').value).toBe('9.8');
    // Check UNIT_INPUT_CONFIG imperial bounds
    const impEl = document.getElementById('frhpTargetCm');
    expect(impEl.getAttribute('min')).toBe('1');
    expect(impEl.getAttribute('max')).toBe('100');
    expect(impEl.getAttribute('step')).toBe('0.1');
    // Switch back to metric
    await mod.setUnitSystem('metric');
    expect(document.getElementById('frhpTargetCm').value).toBe('25');
    // Check UNIT_INPUT_CONFIG metric bounds
    const metEl = document.getElementById('frhpTargetCm');
    expect(metEl.getAttribute('min')).toBe('2.5');
    expect(metEl.getAttribute('max')).toBe('250');
    expect(metEl.getAttribute('step')).toBe('0.5');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-LASTREQ: only a successful run's settings are used, and never for imports
// (contracts/elevation-line-of-sight.md §10.3)
// ─────────────────────────────────────────────────────────────────────────────
describe('BUG-LASTREQ', () => {
  const { TrajectoryInputError } = require('../app/physics/errors.ts');
  const el = id => document.getElementById(id);
  const openTools = () => mod.switchTab('tools', el('tab-tools'));
  const subtitle = id => el(id).closest('.chart-panel').querySelector('.chart-subtitle').textContent;
  const zeroRows = () => [...document.querySelectorAll('#frhpTable tbody td:first-child')]
    .map(td => td.textContent).filter(t => t.includes('(zero)'));

  const POINTS = [0, 100, 200, 300].map(rangeMeters => ({
    rangeMeters, dropCm: -rangeMeters / 10, velocityMps: 800 - rangeMeters,
    energyJoules: 3500 - rangeMeters, windDriftCm: rangeMeters / 20, timeOfFlightSec: rangeMeters / 800,
  }));

  beforeEach(() => {
    simulateAsync.mockImplementation((bullet, params) => Promise.resolve({
      bullet, request: params, points: POINTS,
      maxOrdinateCm: 1, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 900,
    }));
    mod.init();
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    el('maxRange').value = '300';
    el('step').value = '100';
    el('windSpeed').value = '16';
    el('toolsPanel').classList.add('active');
  });

  async function run(zero) {
    el('zeroRange').value = String(zero);
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks(10);
  }

  async function failingRun(zero) {
    simulateAsync.mockImplementationOnce(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
    await run(zero);
    expect(el('simulationError').hasAttribute('hidden')).toBe(false);
  }

  async function importFile() {
    const json = JSON.stringify([{
      exportVersion: 2, bullet: { id: 'from-file', name: 'From file' }, points: POINTS,
      supersonicLimitMeters: 900, maxOrdinateCm: 1, maxOrdinateRangeMeters: 50,
    }]);
    global.FileReader = jest.fn(() => ({
      onload: null,
      readAsText() { this.onload({ target: { result: json } }); },
    }));
    await mod.importResultsFromFile({ size: json.length });
    await flushMicrotasks(10);
  }

  test('a failed first run leaves no settings behind', async () => {
    await failingRun(200);
    expect(mod._getState().lastReq).toBeNull();
  });

  test('a failed run keeps the settings of the run that produced the shown results', async () => {
    await run(100);
    await failingRun(200);
    expect(mod._getState().lastReq.zeroRangeMeters).toBe(100);

    await mod.setUnitSystem('imperial');
    await flushMicrotasks(10);
    expect(subtitle('dropChart')).toBe('zeroed at 109 yd');
    expect(zeroRows()).toEqual(['109 (zero)']);
  });

  test('truing after a failed run checks the successful run\'s zero', async () => {
    await run(100);
    await failingRun(250);
    await openTools();
    el('truingRange').value = '90';
    el('truingDrop').value = '1';
    el('truingCalc').click();
    await flushMicrotasks(10);
    expect(el('truingError').textContent).toBe('Observed range must be beyond your zero range (100 m).');
  });

  test('a superseded run never becomes the last settings', async () => {
    await run(100);
    el('zeroRange').value = '200';
    const superseded = mod.runSimulation(); // aborted by the next run
    el('zeroRange').value = '300';
    simulateAsync.mockImplementationOnce(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
    await Promise.all([superseded, mod.runSimulation()]);
    jest.runAllTimers();
    await flushMicrotasks(10);
    expect(mod._getState().lastReq.zeroRangeMeters).toBe(100);
  });

  test('imported results get no settings from the previous run, even after a unit toggle', async () => {
    await run(100);
    expect(subtitle('dropChart')).toBe('zeroed at 100 m');
    expect(subtitle('windChart')).toBe('16 km/h from E');
    expect(zeroRows()).toEqual(['100 (zero)']);

    await importFile();
    for (const sys of ['metric', 'imperial', 'metric']) {
      await mod.setUnitSystem(sys);
      await flushMicrotasks(10);
      expect(subtitle('dropChart')).toBe('zero range not recorded');
      expect(subtitle('windChart')).toBe('wind not recorded');
      expect(zeroRows()).toEqual([]);
    }
  });

  test('a failed run after an import still leaves the imported results without settings', async () => {
    await run(100);
    await importFile();
    await failingRun(200);
    await mod.setUnitSystem('imperial');
    await flushMicrotasks(10);
    expect(subtitle('dropChart')).toBe('zero range not recorded');
  });

  test('the next successful run applies its own settings again', async () => {
    await run(100);
    await importFile();
    await run(200);
    await mod.setUnitSystem('imperial');
    await flushMicrotasks(10);
    expect(subtitle('dropChart')).toBe('zeroed at 219 yd');
    expect(zeroRows()).toHaveLength(1);
  });

  test('clearing a sweep after an import redraws it without the previous settings', async () => {
    await run(100);
    await importFile();
    await mod.clearSweep();
    await flushMicrotasks(10);
    expect(subtitle('dropChart')).toBe('zero range not recorded');
  });

  test('truing still uses the last successful run after an import', async () => {
    await run(100);
    await importFile();
    await openTools();
    el('truingRange').value = '90';
    el('truingDrop').value = '1';
    el('truingCalc').click();
    await flushMicrotasks(10);
    expect(el('truingError').textContent).toBe('Observed range must be beyond your zero range (100 m).');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-STALE-TOOLS: result cards follow the selection and the unit system
// ─────────────────────────────────────────────────────────────────────────────
describe('BUG-STALE-TOOLS: tool cards', () => {
  const el = id => document.getElementById(id);
  const openTools = () => mod.switchTab('tools', el('tab-tools'));
  const openCharts = () => mod.switchTab('charts', el('tab-charts'));
  const RANGE_EMPTY = 'Run a simulation to build the range card.';
  const FRHP_EMPTY = 'Run a simulation to see hit probability.';
  const POINTS = [0, 100, 200, 300].map(rangeMeters => ({
    rangeMeters, dropCm: -rangeMeters / 10, velocityMps: 800 - rangeMeters,
    energyJoules: 3500 - rangeMeters, windDriftCm: rangeMeters / 20, timeOfFlightSec: rangeMeters / 800,
  }));

  beforeEach(() => {
    simulateAsync.mockImplementation((bullet, params) => Promise.resolve({
      bullet, request: params, points: POINTS,
      maxOrdinateCm: 1, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 900,
    }));
    energyProfileAsync.mockReset();
    energyProfileAsync.mockImplementation(() => new Promise(() => {}));
    mod.init();
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    el('maxRange').value = '300';
    el('step').value = '100';
  });

  async function run() {
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks(10);
  }

  function expectFilled() {
    expect(el('dopeTable').textContent).toContain('.308');
    expect(el('dopeClickNote').textContent).not.toBe('');
    expect(el('mpbrResults').textContent).toContain('MPBR');
    expect(el('frhpTable').textContent).toContain('FRHP');
    expect(el('rangeCardTable').textContent).toContain('.308');
    expect(el('rangeCardPrintBtn').disabled).toBe(false);
  }

  function expectEmpty() {
    expect(el('dopeTable').textContent).toBe('');
    expect(el('dopeClickNote').textContent).toBe('');
    expect(el('mpbrResults').textContent).toBe('');
    expect(el('frhpTable').textContent).toBe('');
    expect(el('frhpTableBullet').textContent).toBe('');
    expect(el('frhpSummary').textContent).toBe(FRHP_EMPTY);
    expect(el('rangeCardTable').textContent).toBe('');
    expect(el('rangeCardEmpty').hidden).toBe(false);
    expect(el('rangeCardEmpty').textContent).toBe(RANGE_EMPTY);
    expect(el('rangeCardPrintBtn').disabled).toBe(true);
    expect(el('effRangeResults').textContent).toBe('Run a simulation to see effective range.');
  }

  test.each([
    ['clearing the selection', () => mod.clearSelection()],
    ['deselecting the last bullet', () => mod.toggleBullet('308-win-168gr')],
  ])('%s empties every result card', async (_label, deselect) => {
    el('toolsPanel').classList.add('active');
    await openTools();
    await run();
    expectFilled();
    expect(el('solveBcBtn').disabled).toBe(false);
    deselect();
    await flushMicrotasks(10);
    expectEmpty();
    expect(el('solveBcBtn').disabled).toBe(true);
  });

  test('cards behind a hidden Tools tab are emptied at once, so printing shows nothing old', async () => {
    await openTools();
    await run();
    await openTools();
    expectFilled();
    await openCharts();
    mod.clearSelection();
    await flushMicrotasks(10);
    expectEmpty();
  });

  test('changing the click value or a vital zone afterwards does not bring the old bullets back', async () => {
    await openTools();
    await run();
    await openTools();
    mod.clearSelection();
    await flushMicrotasks(10);
    el('clickValue').dispatchEvent(new Event('change'));
    el('mpbrVitalCm').dispatchEvent(new Event('input'));
    el('frhpTargetCm').dispatchEvent(new Event('input'));
    expectEmpty();
  });

  test('a render still waiting for the Tools tab stays empty', async () => {
    await run();
    mod.clearSelection();
    await openTools();
    await flushMicrotasks(10);
    expectEmpty();
  });

  test('a deselection made while a render is running wins', async () => {
    el('toolsPanel').classList.add('active');
    await openTools();
    await run();
    const results = mod._getState().lastResults;
    const rendering = mod.renderResults(results, {});
    mod.clearSelection();
    await rendering;
    await flushMicrotasks(10);
    expectEmpty();
  });

  test('the next run fills the cards again', async () => {
    el('toolsPanel').classList.add('active');
    await openTools();
    await run();
    mod.clearSelection();
    await flushMicrotasks(10);
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await run();
    expectFilled();
  });

  test('with auto-compute off the cards stay, like the results they describe', async () => {
    el('autoComputeToggle').checked = false;
    el('toolsPanel').classList.add('active');
    await openTools();
    await run();
    mod.clearSelection();
    await flushMicrotasks(10);
    expectFilled();
  });

  test('a unit toggle during a sweep redraws every result card in the new units', async () => {
    await openTools();
    await run();
    await openTools();
    await openCharts();
    // Enter sweep mode through a stand-in: sweep.js has its own suite.
    const renderSweepCharts = jest.fn();
    jest.doMock('../app/sweep.js', () => ({
      runSweep: ({ onSweepStateChange }) => onSweepStateChange(true, [{}]),
      renderSweepCharts,
    }));
    try {
      await mod.runSweep();
      expect(el('dopeTable').textContent).toContain('Range (m)');

      await mod.setUnitSystem('imperial');
      await flushMicrotasks(10);
    } finally {
      jest.dontMock('../app/sweep.js');
    }

    expect(renderSweepCharts).toHaveBeenCalledTimes(1);
    expect(el('dopeTable').textContent).toContain('Range (yd)');
    expect(el('mpbrResults').textContent).toContain(' yd');
    expect(el('frhpTable').textContent).toContain('Range (yd)');
    expect(el('frhpSummary').textContent).toContain(' yd');
    expect(el('rangeCardTable').textContent).toContain('Range (yd)');
  });
});
});
