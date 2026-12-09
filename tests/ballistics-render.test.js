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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
      await flushMicrotasks(30);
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
    await flushMicrotasks(30);
    expect(subtitle('dropChart')).toBe('zero range not recorded');
  });

  test('the next successful run applies its own settings again', async () => {
    await run(100);
    await importFile();
    await run(200);
    await mod.setUnitSystem('imperial');
    await flushMicrotasks(30);
    expect(subtitle('dropChart')).toBe('zeroed at 219 yd');
    expect(zeroRows()).toHaveLength(1);
  });

  test('clearing a sweep after an import redraws it without the previous settings', async () => {
    await run(100);
    await importFile();
    await mod.clearSweep();
    await flushMicrotasks(30);
    expect(subtitle('dropChart')).toBe('zero range not recorded');
  });

  test('truing still uses the last successful run after an import', async () => {
    await run(100);
    await importFile();
    await openTools();
    el('truingRange').value = '90';
    el('truingDrop').value = '1';
    el('truingCalc').click();
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
    expectEmpty();
  });

  test('changing the click value or a vital zone afterwards does not bring the old bullets back', async () => {
    await openTools();
    await run();
    await openTools();
    mod.clearSelection();
    await flushMicrotasks(30);
    el('clickValue').dispatchEvent(new Event('change'));
    el('mpbrVitalCm').dispatchEvent(new Event('input'));
    el('frhpTargetCm').dispatchEvent(new Event('input'));
    expectEmpty();
  });

  test('a render still waiting for the Tools tab stays empty', async () => {
    await run();
    mod.clearSelection();
    await openTools();
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
    expectEmpty();
  });

  test('the next run fills the cards again', async () => {
    el('toolsPanel').classList.add('active');
    await openTools();
    await run();
    mod.clearSelection();
    await flushMicrotasks(30);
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
    await flushMicrotasks(30);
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
      await flushMicrotasks(30);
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

// ─────────────────────────────────────────────────────────────────────────────
// S25-12: range card wiring
// ─────────────────────────────────────────────────────────────────────────────
describe('S25-12: range card wiring', () => {
  let isoMod;
  let initRangeCard;
  let renderRangeCard;
  let simulateAsyncIso;

  const req = { zeroRangeMeters: 100, windSpeedKph: 0 };
  const results = [{
    bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
              muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
    request: {},
    points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
    maxOrdinateCm: 5, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 800,
  }];
  const toolsTab = () => document.getElementById('tab-tools');
  const chartsTab = () => document.getElementById('tab-charts');

  beforeAll(() => {
    initRangeCard = jest.fn();
    renderRangeCard = jest.fn();
    // Mocking range-card.js (not tools.js) also covers the re-export in tools.js.
    jest.resetModules();
    jest.doMock('../app/range-card.js', () => ({ initRangeCard, renderRangeCard }));
    jest.doMock('../app/sweep.js', () => ({
      runSweep: ({ onSweepStateChange }) => onSweepStateChange('single', [{}]),
      renderSweepCharts: jest.fn(),
    }));
    isoMod = require('../app/ballistics.js');
    simulateAsyncIso = require('../app/physics/engine-async.ts').simulateAsync;
  });

  afterAll(() => {
    jest.dontMock('../app/range-card.js');
    jest.dontMock('../app/sweep.js');
  });

  beforeEach(() => {
    jest.useFakeTimers();
    mountAppDOM();
    localStorage.clear();
    isoMod._resetState();
    initRangeCard.mockClear();
    renderRangeCard.mockClear();
    simulateAsyncIso.mockReset();
    history.replaceState(null, '', '/');
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  // Puts ballistics.js into sweep mode without running a real sweep.
  async function startSweep() {
    await isoMod.runSweep();
  }

  test('B-RC5: a unit toggle during a sweep re-renders the range card once, with {} for no request', async () => {
    await isoMod.switchTab('tools', toolsTab());
    isoMod._setLastResults(results);
    await startSweep();
    expect(renderRangeCard).not.toHaveBeenCalled();
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
    expect(renderRangeCard).toHaveBeenCalledWith(results, {}, 'imperial');
  });

  test('B-RC5: a unit toggle during a sweep passes lastResults and lastReq', async () => {
    simulateAsyncIso.mockImplementation((bullet, request) => Promise.resolve({ ...results[0], bullet, request }));
    isoMod.init();
    await isoMod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks();
    await isoMod.switchTab('tools', toolsTab());
    await startSweep();
    const { lastResults, lastReq } = isoMod._getState();
    expect(lastResults.length).toBeGreaterThan(0);
    expect(lastReq.zeroRangeMeters).toBe(100);
    renderRangeCard.mockClear();
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
    expect(renderRangeCard.mock.calls[0][0]).toBe(lastResults);
    expect(renderRangeCard.mock.calls[0][1]).toBe(lastReq);
    expect(renderRangeCard.mock.calls[0][2]).toBe('imperial');
  });

  test('B-RC5: before the tools chunk is initialised, a sweep unit toggle does not render', async () => {
    isoMod._setLastResults(results);
    await startSweep();
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).not.toHaveBeenCalled();
  });

  test('B-RC5: outside a sweep, a unit toggle with Tools hidden stays deferred', async () => {
    await isoMod.switchTab('tools', toolsTab());
    await isoMod.switchTab('charts', chartsTab());
    isoMod._setLastResults(results);
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).not.toHaveBeenCalled();
  });

  test('B-RC5: outside a sweep, a unit toggle with Tools active renders only through renderResults', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    await isoMod.switchTab('tools', toolsTab());
    isoMod._setLastResults(results);
    renderRangeCard.mockClear();
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
  });

  test('B-RC1: initRangeCard runs once across two tool-tab activations', async () => {
    await isoMod.switchTab('tools', toolsTab());
    await isoMod.switchTab('charts', chartsTab());
    await isoMod.switchTab('tools', toolsTab());
    expect(initRangeCard).toHaveBeenCalledTimes(1);
  });

  test('B-RC2: renderResults with the Tools panel active renders the range card', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    await isoMod.renderResults(results, req);
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
    expect(renderRangeCard).toHaveBeenCalledWith(results, req, 'metric');
  });

  test('B-RC3: switchTab(tools) flushes a deferred render once', async () => {
    await isoMod.renderResults(results, req);
    expect(renderRangeCard).not.toHaveBeenCalled();
    await isoMod.switchTab('tools', toolsTab());
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
    expect(renderRangeCard).toHaveBeenCalledWith(results, req, 'metric');
    await isoMod.switchTab('charts', chartsTab());
    await isoMod.switchTab('tools', toolsTab());
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
  });

  test('B-RC4: a unit toggle with the Tools panel active re-renders in imperial', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    isoMod._setLastResults(results);
    await isoMod.setUnitSystem('imperial');
    expect(renderRangeCard).toHaveBeenCalledTimes(1);
    expect(renderRangeCard).toHaveBeenCalledWith(results, {}, 'imperial');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S25-13: drag curve preview wiring (contract s25-13-drag-preview.md §8.3)
// ─────────────────────────────────────────────────────────────────────────────
describe('S25-13: drag curve preview wiring', () => {
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const el = id => document.getElementById(id);
  const CSV   = 'Mach,CD\n0.0,0.25\n0.9,0.05\n2.5,0.30\n';
  const TABLE = [{ mach: 0, cd: 0.25 }, { mach: 0.9, cd: 0.05 }, { mach: 2.5, cd: 0.30 }];
  const CSV_B = 'Mach,CD\n0.0,0.31\n1.0,0.42\n3.0,0.28\n';
  const TABLE_B = [{ mach: 0, cd: 0.31 }, { mach: 1, cd: 0.42 }, { mach: 3, cd: 0.28 }];
  const LOAD_ERROR = "Couldn't load the drag curve preview. Check your connection and try again.";
  const RECORD = {
    id: 'custom-preview-1', name: 'Preview Load', shortName: 'PRV', bulletWeightGrains: 168,
    ballisticCoefficientG1: 0.475, ballisticCoefficientG7: null, ballisticCoefficientG5: null,
    bulletDiameterInches: 0.308, muzzleVelocityFps: 2650,
  };

  let isoMod;
  let preview;       // jest.fn doubles standing in for drag-preview.js
  let factoryRuns;   // how many times the preview chunk was requested from the registry
  let failImport;
  let gate;          // set to defer the chunk import
  let onload;

  function deferImport() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => {});   // a never-requested chunk must fail an assertion, not crash the worker
    gate = { promise, resolve, reject };
  }

  /** Load a fresh ballistics.js; `mockPreview: false` uses the real preview module. */
  function boot({ mockPreview = true } = {}) {
    document.body.innerHTML = '';
    jest.resetModules();
    jest.isolateModules(() => {
      jest.doMock('../app/physics/engine-async.ts', () => ({
        simulateAsync: jest.fn(),
        solveBCAsync: jest.fn(),
        solveTruedMVAsync: jest.fn(),
        solveTruedBCAsync: jest.fn(),
        energyProfileAsync: jest.fn(),
        prewarmPhysicsWorker: jest.fn(),
      }));
      if (mockPreview) {
        jest.doMock('../app/drag-preview.js', () => {
          factoryRuns++;
          if (failImport) throw new Error('drag-preview chunk offline');
          if (!gate) return { __esModule: true, ...preview };
          // A thenable module namespace keeps the dynamic import() pending until the gate settles.
          const { promise } = gate;
          return {
            __esModule: true,
            then: (res, rej) => promise.then(() => res({ __esModule: true, ...preview }), rej),
          };
        });
      } else {
        jest.dontMock('../app/drag-preview.js');
      }
      isoMod = require('../app/ballistics.js');
    });
    mountAppDOM();
    isoMod._resetState();
    isoMod.init();
  }

  async function upload(text = CSV) {
    const input = el('cbDragCsv');
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => [{ name: 'upload.csv', size: text.length }],
    });
    onload = null;
    input.dispatchEvent(new Event('change'));
    await flush();
    onload({ target: { result: text } });
    await flush();
  }

  beforeEach(() => {
    preview = { showDragPreview: jest.fn(), hideDragPreview: jest.fn() };
    factoryRuns = 0;
    failImport = false;
    gate = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { onload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
  });

  afterEach(() => {
    isoMod._resetState();
    jest.dontMock('../app/drag-preview.js');
    jest.restoreAllMocks();
  });

  test('B-DP1 a parsed CSV shows the preview', async () => {
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    expect(preview.showDragPreview).toHaveBeenCalledTimes(1);
    expect(preview.showDragPreview).toHaveBeenCalledWith(TABLE);
    expect(preview.hideDragPreview).not.toHaveBeenCalled();
  });

  test('B-DP2 editing a bullet with a saved table shows a copy of it', async () => {
    boot();
    const record = { ...RECORD, customDragTable: TABLE };
    isoMod._setCustomRecords([record]);
    isoMod.openCustomBulletEdit(record.id);
    await flush();
    expect(preview.showDragPreview).toHaveBeenCalledTimes(1);
    expect(preview.showDragPreview.mock.calls[0][0]).toEqual(TABLE);
    expect(preview.showDragPreview.mock.calls[0][0]).not.toBe(TABLE);
  });

  test('B-DP3 Add, Edit without a table, and Close never load the preview chunk', async () => {
    boot();
    isoMod._setCustomRecords([RECORD]);
    for (const open of [
      () => isoMod.openCustomBulletAdd(),
      () => isoMod.openCustomBulletEdit(RECORD.id),
      () => isoMod.closeCustomBulletForm(),
    ]) {
      el('cbDragPreview').hidden = false;
      open();
      expect(el('cbDragPreview').hidden).toBe(true);
      await flush();
    }
    expect(factoryRuns).toBe(0);
    expect(preview.showDragPreview).not.toHaveBeenCalled();
    expect(preview.hideDragPreview).not.toHaveBeenCalled();
  });

  test('B-DP4 Clear hides the preview, synchronously and through the module', async () => {
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    el('cbDragPreview').hidden = false;
    el('cbDragCsvClearBtn').click();
    expect(el('cbDragPreview').hidden).toBe(true);
    await flush();
    expect(preview.hideDragPreview).toHaveBeenCalledTimes(1);
    expect(preview.showDragPreview).toHaveBeenCalledTimes(1);
  });

  test('B-DP5 a parse error hides the preview and shows the parser message', async () => {
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    await upload('Mach,CD\n0.0,abc\n1.0,0.4\n2.5,0.3\n');
    expect(preview.hideDragPreview).toHaveBeenCalledTimes(1);
    expect(preview.showDragPreview).toHaveBeenCalledTimes(1);
    const { parseDragCsv } = require('../app/drag-csv.js');
    let message;
    try { parseDragCsv('Mach,CD\n0.0,abc\n1.0,0.4\n2.5,0.3\n'); } catch (err) { message = err.message; }
    expect(message).toBeTruthy();
    expect(el('cbDragCsv-error').textContent).toBe(message);
  });

  test('B-DP6 Cancel and a successful Save both hide the preview', async () => {
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    el('customBulletCancelBtn').click();
    await flush();
    expect(preview.hideDragPreview).toHaveBeenCalledTimes(1);

    isoMod.openCustomBulletAdd();
    await flush();
    await upload();
    preview.hideDragPreview.mockClear();
    el('cbName').value = 'Preview Save';
    el('cbShortName').value = 'PSV';
    el('cbBulletWeightGrains').value = '168';
    el('cbBcG1').value = '0.475';
    el('cbBulletDiameterInches').value = '0.308';
    el('cbMuzzleVelocityFps').value = '2650';
    el('customBulletForm').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(isoMod._getState().customRecords.map(r => r.name)).toEqual(['Preview Save']);
    expect(preview.hideDragPreview).toHaveBeenCalledTimes(1);
  });

  test('B-DP7 Clear before the chunk resolves: only hide runs', async () => {
    deferImport();
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    el('cbDragCsvClearBtn').click();
    await flush();
    expect(preview.hideDragPreview).not.toHaveBeenCalled();   // still pending
    gate.resolve();
    await flush();
    expect(preview.hideDragPreview).toHaveBeenCalled();
    expect(preview.showDragPreview).not.toHaveBeenCalled();
  });

  test('B-DP7 a re-upload before the chunk resolves shows only the latest table', async () => {
    deferImport();
    boot();
    isoMod.openCustomBulletAdd();
    await upload(CSV);
    await upload(CSV_B);
    expect(preview.showDragPreview).not.toHaveBeenCalled();
    gate.resolve();
    await flush();
    expect(preview.showDragPreview).toHaveBeenCalled();
    for (const [table] of preview.showDragPreview.mock.calls) expect(table).toEqual(TABLE_B);
  });

  test('B-DP8 a failed chunk load reports in the preview box and a later sync retries', async () => {
    failImport = true;
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(el('cbDragPreviewError').textContent).toBe(LOAD_ERROR);
    expect(factoryRuns).toBe(1);

    el('cbDragPreviewError').remove();
    await upload();
    expect(el('cbDragPreview').hidden).toBe(false);

    failImport = false;
    await upload();
    expect(factoryRuns).toBe(3);
    expect(preview.showDragPreview).toHaveBeenCalledWith(TABLE);
  });

  test('B-DP8 Clear after a failed load hides the box at once without reloading', async () => {
    failImport = true;
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    expect(el('cbDragPreview').hidden).toBe(false);
    el('cbDragCsvClearBtn').click();
    expect(el('cbDragPreview').hidden).toBe(true);
    await flush();
    expect(factoryRuns).toBe(1);
  });

  test('B-DP8b a load that fails after Clear leaves the box hidden and empty', async () => {
    deferImport();
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    el('cbDragCsvClearBtn').click();
    expect(factoryRuns).toBe(1);                              // the import is in flight
    gate.reject(new Error('drag-preview chunk offline'));
    await flush();
    expect(el('cbDragPreview').hidden).toBe(true);
    expect(el('cbDragPreviewError').textContent).toBe('');
  });

  test('B-DP9 _resetState forgets the loaded preview chunk', async () => {
    boot();
    isoMod.openCustomBulletAdd();
    await upload();
    expect(factoryRuns).toBe(1);
    isoMod._resetState();
    isoMod.openCustomBulletAdd();
    await flush();
    expect(preview.hideDragPreview).not.toHaveBeenCalled();
  });

  test('real preview module: upload draws the chart and Cancel destroys it', async () => {
    boot({ mockPreview: false });
    const chartJs = require('chart.js');
    chartJs.Chart.mockClear();
    chartJs._mockDestroy.mockClear();
    isoMod.openCustomBulletAdd();
    await upload();
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(el('cbDragPreviewSummary').textContent)
      .toBe('3 points · Mach 0.00–2.50 · Cd 0.050–0.300');
    expect(el('cbDragPreviewWarnings').querySelectorAll('li')).toHaveLength(1);
    const previewCalls = chartJs.Chart.mock.calls.filter(([canvas]) => canvas === el('cbDragPreviewChart'));
    expect(previewCalls).toHaveLength(1);

    el('customBulletCancelBtn').click();
    await flush();
    expect(el('cbDragPreview').hidden).toBe(true);
    expect(el('cbDragPreviewSummary').textContent).toBe('');
    expect(chartJs._mockDestroy).toHaveBeenCalledTimes(1);
  });
});
