// Lazy-chunk wiring tests that load their own copy of app/ballistics.js after
// jest.resetModules(). They live in their own file because resetModules wipes the
// module registry: in a shared file, every later test's lazy import() would get fresh
// chart.js / tools.js / range-card.js copies that its mocks no longer control, so the
// result would depend on test order. Jest gives each file its own registry.
const { mountAppDOM, setupTestEnv } = require('./helpers/dom-fixture.js');
const { flushMicrotasks } = setupTestEnv();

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
const { simulate } = require('../app/physics/engine.ts');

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

  afterEach(() => {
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

    await upload();
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(el('cbDragPreviewError').textContent).toBe(LOAD_ERROR);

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

// ─────────────────────────────────────────────────────────────────────────────
// PERF-28 / S28-3: a failed 3D view chunk reports and retries
// ─────────────────────────────────────────────────────────────────────────────
describe('3D view chunk load failure', () => {
  beforeEach(() => {
    mountAppDOM();
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  test('shows simulation error when lazy-loading app/view3d.js rejects cleanly', async () => {
    jest.resetModules();
    let fail3d = true;
    jest.doMock('../app/view3d.js', () => {
      if (fail3d) throw new Error('network error');
      return {
        isWebGLAvailable: jest.fn(() => true),
        initView3D: jest.fn(() => true),
        renderView3D: jest.fn(() => true),
        pauseView3D: jest.fn(),
        resumeView3D: jest.fn(),
        destroyView3D: jest.fn(),
        applyView3DTheme: jest.fn(() => true),
        setView3DUnitSystem: jest.fn(() => true),
      };
    });
    const isoMod = require('../app/ballistics.js');
    isoMod.init();
    const r = simulate(isoMod.getBuiltInBullets()[0], {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    isoMod._setLastResults([r]);

    // Case 1: switch to 3D without dirty results -> hits switchTab try/catch
    await isoMod.switchTab('3d');
    expect(document.getElementById('simulationError').hidden).toBe(false);

    // Case 2: retry with dirty results -> hits _flushView3d try/catch, then recovers when online
    await isoMod.renderResults([r], { zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100 });
    expect(document.getElementById('simulationError').textContent).toContain('3D trajectory view');

    fail3d = false;
    await isoMod.switchTab('3d');
    expect(document.getElementById('view3dPanel').classList.contains('active')).toBe(true);
    jest.dontMock('../app/view3d.js');
  });
});
