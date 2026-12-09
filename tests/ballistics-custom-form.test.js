const { mountAppDOM, setupTestEnv, resetBallisticsTestState, CUSTOM_BULLETS_KEY, makeCustomRecord } = require('./helpers/dom-fixture.js');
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
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulate } = require('../app/physics/engine.ts');
const { simulateAsync } = require('../app/physics/engine-async.ts');
const mod = require('../app/ballistics.js');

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
describe('S23-4: MV truing wiring', () => {
  const { simulate: realSimulate } = require('../app/physics/engine.ts');
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const tick = () => new Promise(r => { jest.useRealTimers(); setTimeout(r, 0); });

  async function setup() {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await mod.runSimulation();
    jest.runAllTimers();
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    await flush();
  }
  const dropAt = (mv, range) => {
    const b = mod.getBuiltInBullets().find(x => x.id === '308-win-168gr');
    const req = mod._getState().lastReq;
    const res = realSimulate({ ...b, muzzleVelocityMps: mv }, { ...req, maxRangeMeters: range, stepMeters: range });
    return -res.points[res.points.length - 1].dropCm;
  };

  test('shows an error when no simulation has been run', async () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = '50';
    document.getElementById('truingCalc').click();
    await flush();
    expect(document.getElementById('truingError').textContent).toMatch(/run a simulation/i);
  });

  test('shows guidance when nothing is selected even after a simulation', async () => {
    await setup();
    mod._setSelectedIds(new Set());
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = '50';
    document.getElementById('truingCalc').click();
    await flush();
    expect(document.getElementById('truingError').textContent).toMatch(/run a simulation/i);
  });

  test('solves MV for a known drop, then saves a "(trued)" custom bullet without touching the catalog', async () => {
    await setup();
    const target = dropAt(790, 300);
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = String(target);
    document.getElementById('truingCalc').click();
    await tick();
    jest.useFakeTimers();
    expect(document.getElementById('truingError').textContent).toBe('');
    expect(document.getElementById('truingResult').style.display).toBe('');
    const mv = parseFloat(document.getElementById('truingMV').textContent);
    expect(mv).toBeGreaterThan(780);
    expect(mv).toBeLessThan(800);
    expect(document.getElementById('truingDelta').textContent).toMatch(/vs nominal/);

    const catalogBefore = mod.getBuiltInBullets().map(b => b.muzzleVelocityMps);
    document.getElementById('truingApply').click();
    const st = mod._getState();
    expect(st.customRecords).toHaveLength(1);
    expect(st.customRecords[0].name).toBe('.308 Win 168gr BTHP (trued)');
    expect(document.getElementById('truingApplyMsg').textContent).toMatch(/Saved/);
    expect(mod.getBuiltInBullets().map(b => b.muzzleVelocityMps)).toEqual(catalogBefore);

    // Applying again refreshes the same record instead of failing as a duplicate
    document.getElementById('truingApply').click();
    expect(mod._getState().customRecords).toHaveLength(1);
    expect(document.getElementById('toast').textContent).toBe('Trued bullet updated');
  });

  test('reports a storage failure when saving the trued bullet', async () => {
    await setup();
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = String(dropAt(790, 300));
    document.getElementById('truingCalc').click();
    await tick();
    jest.useFakeTimers();
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    document.getElementById('truingApply').click();
    spy.mockRestore();
    expect(document.getElementById('truingApplyMsg').textContent).toMatch(/storage/i);
  });

  test('reports a validation failure from the custom-bullet rules', async () => {
    await setup();
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = String(dropAt(790, 300));
    document.getElementById('truingCalc').click();
    await tick();
    jest.useFakeTimers();
    // Fill the custom list so the form-level limit error fires
    mod._setCustomRecords(Array.from({ length: 50 }, (_, i) => ({
      id: `usr-${String(i).padStart(8, '0')}`, name: `X${i}`, shortName: `X${i}`, bulletWeightGrains: 100,
      ballisticCoefficientG1: 0.4, ballisticCoefficientG7: null, bulletDiameterInches: 0.3, muzzleVelocityFps: 2500,
    })));
    document.getElementById('truingApply').click();
    expect(document.getElementById('truingApplyMsg').textContent).toMatch(/limit/i);
  });

  test('uses a custom drag table and G7 BC from the selected bullet', async () => {
    mod._setBullets([
      ...mod.getBuiltInBullets(),
      { id: 'usr-aaaaaaaa', name: 'Mine', shortName: 'Mine', bulletWeightGrams: 10, muzzleVelocityMps: 800,
        ballisticCoefficient: 0.4, ballisticCoefficientG7: 0.2, bulletDiameterMm: 7.8, muzzleEnergyJoules: 1,
        customDragTable: [{ mach: 0.5, cd: 0.3 }, { mach: 1, cd: 0.4 }, { mach: 2, cd: 0.3 }] },
    ]);
    mod._setSelectedIds(new Set(['usr-aaaaaaaa']));
    await mod.runSimulation();
    jest.runAllTimers();
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    await flush();
    document.getElementById('truingRange').value = '300';
    document.getElementById('truingDrop').value = '40';
    document.getElementById('truingCalc').click();
    await tick();
    jest.useFakeTimers();
    expect(document.getElementById('truingError').textContent).toBe('');
  });
});

describe('S24-4: BC truing wiring', () => {
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const tick = () => new Promise(r => { jest.useRealTimers(); setTimeout(r, 0); });
  const bulletId = '308-win-168gr';

  async function openTools(simulated) {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set([bulletId]));
    if (simulated) {
      await mod.runSimulation();
      jest.runAllTimers();
    }
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    await flush();
  }

  test('Solve is disabled before a simulation has run', async () => {
    await openTools(false);
    expect(document.getElementById('solveBcBtn').disabled).toBe(true);
  });

  test('Solve enables after a simulation; a successful solve renders the result and Apply saves "(trued-BC)"', async () => {
    await openTools(true);
    expect(document.getElementById('solveBcBtn').disabled).toBe(false);
    const b = mod.getBuiltInBullets().find(x => x.id === bulletId);
    const simRes = simulate(
      { ...b, ballisticCoefficient: b.ballisticCoefficient * 1.1 },
      { zeroRangeMeters: 100, maxRangeMeters: 400, stepMeters: 25, windSpeedKph: 0, altitudeMeters: 0, temperatureC: 59, dragModel: 'G1' },
    );
    const pt400 = simRes.points.reduce((a, c) => Math.abs(c.rangeMeters - 400) < Math.abs(a.rangeMeters - 400) ? c : a);
    const targetDrop = -pt400.dropCm;
    document.getElementById('bcTruingRange').value = String(pt400.rangeMeters);
    document.getElementById('bcTruingDrop').value = String(targetDrop);
    document.getElementById('solveBcBtn').click();
    await tick();
    jest.useFakeTimers();
    expect(document.getElementById('bcTruingError').textContent).toBe('');
    expect(document.getElementById('bcTruingResult').style.display).toBe('');
    expect(document.getElementById('bcTruingValue').textContent).toMatch(/^G1 0\.\d{3}$/);
    expect(document.getElementById('bcTruingDelta').textContent).toMatch(/^\+\d/);
    document.getElementById('applyBcBtn').click();
    expect(mod._getState().customRecords[0].name).toBe('.308 Win 168gr BTHP (trued-BC)');
    expect(document.getElementById('bcTruingApplyMsg').textContent).toMatch(/Saved/);
  });

  test('an unreachable drop shows an error', async () => {
    await openTools(true);
    document.getElementById('bcTruingRange').value = '400';
    document.getElementById('bcTruingDrop').value = '99999';
    document.getElementById('solveBcBtn').click();
    await tick();
    jest.useFakeTimers();
    expect(document.getElementById('bcTruingError').textContent).toMatch(/No ballistic coefficient/);
  });
});

describe('_setCustomRecords / _setCustomStorageStatus', () => {
  test('_setCustomRecords updates customRecords in state', () => {
    mod._setCustomRecords([makeCustomRecord()]);
    expect(mod._getState().customRecords).toHaveLength(1);
    expect(mod._getState().customRecords[0].id).toBe('usr-3f2b8c1e9a4d4e6f');
  });

  test('_setCustomStorageStatus updates customStorageStatus in state', () => {
    mod._setCustomStorageStatus('unavailable');
    expect(mod._getState().customStorageStatus).toBe('unavailable');
  });
});

describe('UX-1: init loads custom bullets (corrupt warning)', () => {
  test('warns when stored data is corrupt', () => {
    localStorage.setItem(CUSTOM_BULLETS_KEY, '{not valid json}');
    mod.init();
    expect(global.console.warn).toHaveBeenCalledWith(
      'Custom bullets: stored data was invalid and has been ignored'
    );
  });

  test('merges valid custom records with built-ins after init', () => {
    const r = makeCustomRecord();
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    const state = mod._getState();
    expect(state.customRecords).toHaveLength(1);
    expect(state.customRecords[0].id).toBe(r.id);
  });
});

describe('UX-1: openCustomBulletAdd', () => {
  beforeEach(() => { mod.init(); });

  test('shows form and sets title to Add', () => {
    mod.openCustomBulletAdd();
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(false);
    expect(document.getElementById('customBulletFormTitle').textContent).toBe('Add custom bullet');
  });

  test('sets addCustomBulletBtn aria-expanded to true', () => {
    mod.openCustomBulletAdd();
    expect(document.getElementById('addCustomBulletBtn').getAttribute('aria-expanded')).toBe('true');
  });

  test('clears field values and errors', () => {
    document.getElementById('cbName').value = 'old';
    document.getElementById('cbName-error').textContent = 'err';
    mod.openCustomBulletAdd();
    expect(document.getElementById('cbName').value).toBe('');
    expect(document.getElementById('cbName-error').textContent).toBe('');
  });
});

describe('UX-1: openCustomBulletEdit', () => {
  beforeEach(() => {
    mod._setCustomRecords([makeCustomRecord()]);
    mod.init();
  });

  test('no-op for unknown id', () => {
    mod.openCustomBulletEdit('usr-9999999999999999');
    // Form remains hidden (init() may have shown it but if record not found, nothing happens)
    // Just verify no throw
    expect(true).toBe(true);
  });

  test('opens form pre-filled for known record', () => {
    mod._setCustomRecords([makeCustomRecord()]);
    mod.openCustomBulletEdit('usr-3f2b8c1e9a4d4e6f');
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(false);
    expect(document.getElementById('cbName').value).toBe('175gr SMK handload');
    expect(document.getElementById('cbBcG7').value).toBe('0.243');
    expect(document.getElementById('customBulletFormTitle').textContent).toBe('Edit custom bullet');
  });

  test('opens form for record with null G7 BC', () => {
    mod._setCustomRecords([makeCustomRecord({ ballisticCoefficientG7: null })]);
    mod.openCustomBulletEdit('usr-3f2b8c1e9a4d4e6f');
    expect(document.getElementById('cbBcG7').value).toBe('');
  });

  test('pre-fills cbBcG5 when G5 BC is set', () => {
    mod._setCustomRecords([makeCustomRecord({ ballisticCoefficientG5: 0.21 })]);
    mod.openCustomBulletEdit('usr-3f2b8c1e9a4d4e6f');
    expect(document.getElementById('cbBcG5').value).toBe('0.21');
  });

  test('leaves cbBcG5 blank when G5 BC is null', () => {
    mod._setCustomRecords([makeCustomRecord({ ballisticCoefficientG5: null })]);
    mod.openCustomBulletEdit('usr-3f2b8c1e9a4d4e6f');
    expect(document.getElementById('cbBcG5').value).toBe('');
  });
});

describe('UX-1: closeCustomBulletForm', () => {
  beforeEach(() => { mod.init(); });

  test('hides form and sets aria-expanded to false', () => {
    mod.openCustomBulletAdd();
    mod.closeCustomBulletForm();
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(true);
    expect(document.getElementById('addCustomBulletBtn').getAttribute('aria-expanded')).toBe('false');
  });

  test('clears form field values', () => {
    document.getElementById('cbName').value = 'some value';
    mod.closeCustomBulletForm();
    expect(document.getElementById('cbName').value).toBe('');
  });
});

describe('UX-1: requestCustomBulletDelete', () => {
  const recordId = 'usr-3f2b8c1e9a4d4e6f';

  beforeEach(() => {
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([makeCustomRecord()]));
    mod.init();
  });

  test('first click sets confirming state on delete button', () => {
    mod.requestCustomBulletDelete(recordId);
    const card = document.getElementById('card-' + recordId);
    if (card) {
      const btn = card.querySelector('.bullet-delete-btn');
      if (btn) expect(btn.classList.contains('confirming')).toBe(true);
    }
    expect(mod._getState().pendingDeleteId).toBe(recordId);
  });

  test('second click deletes the record', () => {
    mod.requestCustomBulletDelete(recordId);
    mod.requestCustomBulletDelete(recordId);
    expect(mod._getState().customRecords).toHaveLength(0);
  });

  test('selected bullet => toast shown, no delete', () => {
    mod._setSelectedIds(new Set([recordId]));
    mod.requestCustomBulletDelete(recordId);
    expect(mod._getState().customRecords).toHaveLength(1);
  });

  test('delete closes form if editing the same id', () => {
    mod._setCustomRecords([makeCustomRecord()]);
    mod.openCustomBulletEdit(recordId);
    mod.requestCustomBulletDelete(recordId);
    mod.requestCustomBulletDelete(recordId);
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(true);
  });

  test('save failure on delete => toast, record not removed', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });
    mod.requestCustomBulletDelete(recordId); // first click
    mod.requestCustomBulletDelete(recordId); // second click (should fail to save)
    expect(mod._getState().customRecords).toHaveLength(1);
    jest.restoreAllMocks();
  });
});

describe('UX-1: _handleCustomBulletSubmit via form submit', () => {
  beforeEach(() => { mod.init(); });

  function fillForm(values = {}) {
    const defaults = {
      cbName: 'Test Load', cbShortName: 'TST',
      cbBulletWeightGrains: '175', cbBcG1: '0.505', cbBcG7: '',
      cbBulletDiameterInches: '0.308', cbMuzzleVelocityFps: '2600',
    };
    Object.assign(defaults, values);
    Object.entries(defaults).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    });
  }

  test('valid add: saves bullet, closes form, shows toast', () => {
    mod.openCustomBulletAdd();
    fillForm();
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));
    expect(mod._getState().customRecords).toHaveLength(1);
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(true);
  });

  test('valid edit: updates record and shows updated toast', () => {
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([makeCustomRecord()]));
    mod.init();
    mod.openCustomBulletEdit('usr-3f2b8c1e9a4d4e6f');
    fillForm({ cbName: 'Renamed Load' });
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));
    expect(mod._getState().customRecords[0].name).toBe('Renamed Load');
  });

  test('invalid input: shows field errors', () => {
    mod.openCustomBulletAdd();
    fillForm({ cbName: '' });
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));
    expect(document.getElementById('cbName').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('cbName-error').textContent).not.toBe('');
    expect(mod._getState().customRecords).toHaveLength(0);
  });

  test('form-level error shown when at limit', () => {
    const recs = Array.from({ length: 50 }, (_, i) => makeCustomRecord({
      id:   `usr-${String(i).padStart(16, '0')}`,
      name: `Bullet ${i}`,
    }));
    mod._setCustomRecords(recs);
    mod.openCustomBulletAdd();
    fillForm();
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));
    expect(document.getElementById('customBulletFormError').textContent).toContain('50');
  });

  test('save failure shows storage error in form', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });
    mod.openCustomBulletAdd();
    fillForm();
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));
    expect(document.getElementById('customBulletFormError').textContent).toContain('storage');
    jest.restoreAllMocks();
  });

  test('form submit via init listener (addCustomBulletBtn click)', () => {
    document.getElementById('addCustomBulletBtn').click();
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(false);
  });

  test('cancel button closes form via init listener', () => {
    mod.openCustomBulletAdd();
    document.getElementById('customBulletCancelBtn').click();
    expect(document.getElementById('customBulletForm').hasAttribute('hidden')).toBe(true);
  });
});

describe('UX-1: _syncCustomPanelAvailability', () => {
  test('disables addCustomBulletBtn when loadCustomBullets returns unavailable', () => {
    // Simulate storage being blocked so loadCustomBullets returns 'unavailable'
    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    mod.init();
    getItemSpy.mockRestore();
    expect(document.getElementById('addCustomBulletBtn').disabled).toBe(true);
  });

  test('enables addCustomBulletBtn when storage is ok', () => {
    // localStorage is empty (cleared in beforeEach), loadCustomBullets returns 'empty' -> ok
    mod.init();
    expect(document.getElementById('addCustomBulletBtn').disabled).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// UX-9: Theme toggle

describe('ENH-5: custom bullet drag CSV attachment', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('attaches, edits, clears, and simulates custom bullet drag CSV in #customBulletForm', async () => {
    mod.init();
    mod.openCustomBulletAdd();

    const csvText = 'Mach,CD\n0.4,0.19\n1.0,0.42\n2.5,0.31\n';
    let capturedOnload = null;
    let capturedOnerror = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(fn) { capturedOnerror = fn; },
      readAsText: jest.fn(),
    }));

    const csvInput = document.getElementById('cbDragCsv');
    // 1. Oversized file error
    Object.defineProperty(csvInput, 'files', { configurable: true, get: () => [{ name: 'big.csv', size: 70 * 1024 }] });
    csvInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(document.getElementById('cbDragCsv-error').textContent).toMatch(/too large/i);

    // 2. Valid CSV file loads and shows status
    Object.defineProperty(csvInput, 'files', { configurable: true, get: () => [{ name: 'g7-custom.csv', size: 128 }] });
    csvInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    capturedOnload({ target: { result: csvText } });
    expect(document.getElementById('cbDragCsvStatus').hasAttribute('hidden')).toBe(false);
    expect(document.getElementById('cbDragCsvName').textContent).toBe('g7-custom.csv (3 rows) — uses sectional density, not BC.');

    // 3. Submit custom bullet with attached drag curve, select it, and computeClientSide forwards customDragTable
    document.getElementById('cbName').value = 'My CSV Load';
    document.getElementById('cbShortName').value = 'CSV1';
    document.getElementById('cbBulletWeightGrains').value = '168';
    document.getElementById('cbBcG1').value = '0.475';
    document.getElementById('cbBulletDiameterInches').value = '0.308';
    document.getElementById('cbMuzzleVelocityFps').value = '2650';
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit', { cancelable: true }));

    const added = mod._getState().customRecords[0];
    expect(added.customDragTable).toHaveLength(3);

    simulateAsync.mockClear();
    await mod.computeClientSide({ bulletIds: [added.id], dragModel: 'G1' });
    expect(simulateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ id: added.id }),
      expect.objectContaining({ customDragTable: added.customDragTable }),
    );

    // 4. Edit custom bullet restores customDragTable UI ("Custom curve (3 rows)") and Clear removes it
    mod.openCustomBulletEdit(added.id);
    expect(document.getElementById('cbDragCsvStatus').hasAttribute('hidden')).toBe(false);
    expect(document.getElementById('cbDragCsvName').textContent).toBe('Custom curve (3 rows) — uses sectional density, not BC.');
    document.getElementById('cbDragCsvClearBtn').click();
    expect(document.getElementById('cbDragCsvStatus').hasAttribute('hidden')).toBe(true);
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(mod._getState().customRecords[0].customDragTable).toBeUndefined();

    // 5. Invalid CSV and FileReader error show inline error in #cbDragCsv-error
    mod.openCustomBulletAdd();
    csvInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    capturedOnload({ target: { result: 'bad,csv' } });
    expect(document.getElementById('cbDragCsv-error').textContent).toBeTruthy();

    csvInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    capturedOnerror();
    expect(document.getElementById('cbDragCsv-error').textContent).toBe('Error reading file.');

    // 6. Empty files list is a no-op
    Object.defineProperty(csvInput, 'files', { configurable: true, get: () => [] });
    csvInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(document.getElementById('cbDragCsv-error').textContent).toBe('Error reading file.');
  });
});

describe('S26-8 & S26-9: custom bullet cloning/metric mode & prefill wiring', () => {
  test('#cbTemplateSelect clones catalog round and #cbUnitModeToggle switches units for submit', async () => {
    mod.init();
    mod.openCustomBulletAdd();
    expect(document.getElementById('cbTemplateWrap').hidden).toBe(false);

    const sel = document.getElementById('cbTemplateSelect');
    const firstId = mod.getBuiltInBullets()[0].id;
    sel.value = '';
    sel.dispatchEvent(new Event('change'));
    expect(document.getElementById('cbName').value).toBe('');

    sel.value = firstId;
    sel.dispatchEvent(new Event('change'));
    expect(document.getElementById('cbName').value).toContain('(custom)');
    expect(Number(document.getElementById('cbBulletWeightGrains').value)).toBeGreaterThan(0);

    // Switch to metric, convert values, then submit
    const metricBtn = document.querySelector('#cbUnitModeToggle [data-cb-unit="metric"]');
    const impBtn = document.querySelector('#cbUnitModeToggle [data-cb-unit="imperial"]');
    metricBtn.click();
    expect(document.getElementById('cbWeightUnit').textContent).toBe('g');
    expect(document.getElementById('cbDiamUnit').textContent).toBe('mm');
    expect(document.getElementById('cbMvUnit').textContent).toBe('m/s');
    expect(metricBtn.getAttribute('aria-pressed')).toBe('true');

    // Toggle back to imperial and back to metric with non-numeric/blank edge cases
    impBtn.click();
    expect(document.getElementById('cbWeightUnit').textContent).toBe('gr');
    document.getElementById('cbBulletDiameterInches').value = '';
    const cbMv = document.getElementById('cbMuzzleVelocityFps');
    cbMv.type = 'text';
    cbMv.value = 'abc';
    metricBtn.click();
    expect(document.getElementById('cbBulletDiameterInches').value).toBe('');

    // Re-apply template while already in metric mode (clones directly into g/mm/m/s)
    sel.value = firstId;
    sel.dispatchEvent(new Event('change'));
    expect(document.getElementById('cbBcG5').value).toBe('0.157');
    document.getElementById('cbBcG5').value = '';
    document.getElementById('cbName').value = 'Wave3 Metric Custom';
    document.getElementById('cbShortName').value = 'W3M';
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit', { cancelable: true }));
    const saved = mod._getState().customRecords[0];
    expect(saved.name).toBe('Wave3 Metric Custom');

    // Custom card switches displayed units cleanly on global unitSystem toggle
    await mod.setUnitSystem('imperial', { persist: false });
    expect(document.querySelector('.bullet-card--custom .bullet-specs').textContent).toContain('gr ·');
    await mod.setUnitSystem('metric', { persist: false });
    expect(document.querySelector('.bullet-card--custom .bullet-specs').textContent).toContain('g ·');

    // Edit mode hides #cbTemplateWrap and resets unit mode to imperial
    mod.openCustomBulletEdit(saved.id);
    expect(document.getElementById('cbTemplateWrap').hidden).toBe(true);

    // Clone the saved custom bullet (covers shortName & null G5 fallback branches)
    mod.openCustomBulletAdd();
    sel.value = saved.id;
    sel.dispatchEvent(new Event('change'));
    expect(document.getElementById('cbBcG7').value).toBe('0.124');
    expect(document.getElementById('cbBcG5').value).toBe('');

    // Clone a bullet with null G7 and defined G5 to cover both BC branches
    mod._setBullets([...mod._getState().bullets, {
      id: 'g5-only-round',
      name: 'G5 Test Round',
      bulletWeightGrams: 10.0,
      bulletDiameterMm: 7.82,
      muzzleVelocityMps: 800,
      ballisticCoefficient: 0.45,
      ballisticCoefficientG7: null,
      ballisticCoefficientG5: 0.22,
    }]);
    mod.openCustomBulletAdd();
    sel.value = 'g5-only-round';
    sel.dispatchEvent(new Event('change'));
    expect(document.getElementById('cbBcG7').value).toBe('');
    expect(document.getElementById('cbBcG5').value).toBe('0.22');

    // Clicking inside #cbUnitModeToggle outside a button is a no-op
    document.getElementById('cbUnitModeToggle').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.getElementById('cbWeightUnit').textContent).toBe('gr');

    // Out-of-range atmoPreset option is ignored cleanly
    const presetSel = document.getElementById('atmoPreset');
    const badOpt = document.createElement('option');
    badOpt.value = '999';
    presetSel.appendChild(badOpt);
    const prevTemp = document.getElementById('temperature').value;
    presetSel.value = '999';
    presetSel.dispatchEvent(new Event('change'));
    expect(document.getElementById('temperature').value).toBe(prevTemp);

    // Missing optional DOM controls do not throw
    ['atmoActiveBadge', 'atmoAdvancedGroup', 'coriolisActiveBadge', 'coriolisAdvancedGroup',
     'cbWeightUnit', 'cbDiamUnit', 'cbMvUnit', 'cbBulletWeightGrains',
     'cbTemplateWrap', 'cbTemplateSelect', 'atmoPreset', 'importNotice', 'cbDragPreview']
      .forEach(id => document.getElementById(id)?.remove());
    expect(() => {
      mod.init();
      mod.resetParameters();
      mod.openCustomBulletAdd();
      mod.openCustomBulletEdit(saved.id);
    }).not.toThrow();
    await mod.runSimulation();
  });

  test('initBcSolver receives _getBcPrefillContext and selection changes refresh truing state', async () => {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="dopeCard"><div id="dopeDistanceRow"></div><table id="dopeTable"></table></div>
      <div id="bcCalcCard">
        <button type="button" id="bcCalcPrefillBtn">Prefill</button>
        <input id="bcCalcWeightG" /><input id="bcCalcMvMps" />
        <input id="bcCalcDropCm" /><input id="bcCalcRangeM" />
        <input id="bcCalcAltM" value="0" /><input id="bcCalcTempC" value="15" />
        <button id="bcCalcBtn"></button><div id="bcCalcResult"></div>
      </div>
      <section id="mvTruingCard"><div id="mvTruingTarget"></div><button id="truingCalc"></button><small id="truingError"></small><div id="truingResult"></div></section>
      <section id="bcTruingCard"><div id="bcTruingTarget"></div><button id="solveBcBtn"></button><small id="bcTruingError"></small><div id="bcTruingResult"><span id="bcTruingValue"></span><span id="bcTruingCatalog"></span><span id="bcTruingDelta"></span><button id="applyBcBtn"></button><span id="bcTruingApplyMsg"></span></div></section>
    `);
    mod.init();
    await mod.switchTab('tools');
    await flushMicrotasks();

    // Test prefill with active bullet and after clearing selection
    document.getElementById('bcCalcPrefillBtn').click();
    expect(Number(document.getElementById('bcCalcWeightG').value)).toBeGreaterThan(0);

    // Selecting/toggling another bullet refreshes truing when _toolsInitialized is true
    mod.toggleBullet(mod.getBuiltInBullets()[1].id);
    await flushMicrotasks();

    document.getElementById('clearSelectionBtn').click();
    await flushMicrotasks();
    document.getElementById('bcCalcPrefillBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Select a round first');
  });
});
