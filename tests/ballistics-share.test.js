const {
  mountAppDOM, setupTestEnv, resetBallisticsTestState,
  CUSTOM_BULLETS_KEY, makeCustomRecord,
} = require('./helpers/dom-fixture.js');
const { flushMicrotasks } = setupTestEnv();

const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

jest.mock('../app/physics/engine-async.ts', () => {
  const actualEngine = jest.requireActual('../app/physics/engine.ts');
  return {
    simulateAsync: jest.fn(),
    solveBCAsync: jest.fn(),
    solveTruedMVAsync: jest.fn(p => Promise.resolve(actualEngine.solveTruedMV(p))),
    solveTruedBCAsync: jest.fn(p => Promise.resolve(actualEngine.solveTruedBC(p))),
    energyProfileAsync: jest.fn(),
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulate } = require('../app/physics/engine.ts');
const { simulateAsync, energyProfileAsync } = require('../app/physics/engine-async.ts');
const { packEnergySamples } = require('../app/physics/packed-points.ts');
const { _setCharts } = require('../app/charts.js');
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

afterEach(() => {
  jest.useRealTimers();
});

describe('S25-8: Effective Range wiring', () => {
  const J = ftLb => ftLb * 1.35582;
  const toPoints = pairs => pairs.map(([rangeMeters, ftLb]) => (
    { rangeMeters, dropCm: 0, velocityMps: 700, energyJoules: J(ftLb), windDriftCm: 0, timeOfFlightSec: 0 }
  ));
  /** A result whose fine trajectory crosses 1500 ft-lbf at `crossM`; each test uses its own distance. */
  const crossingAt = (crossM, extra = {}) => ({
    bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
              muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89,
              fine: packEnergySamples(toPoints([[0, 2000], [crossM + 0.05, 1600], [crossM + 0.3, 1400]])) },
    request: { maxRangeMeters: 2 * crossM },
    points: toPoints([[0, 2000], [2 * crossM, 1000]]),
    maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 820,
    ...extra,
  });
  const output = () => document.getElementById('effRangeResults').textContent;
  const EMPTY = 'Run a simulation to see effective range.';
  const openTools = () => mod.switchTab('tools', document.getElementById('tab-tools'));
  const openCharts = () => mod.switchTab('charts', document.getElementById('tab-tools'));
  /** Run a simulation the way runSimulation does: render, then keep the results. */
  const show = async results => {
    await mod.renderResults(results, {});
    mod._setLastResults(results);
    await flushMicrotasks();
  };
  const select = () => mod._setSelectedIds(new Set(['308-win-168gr']));

  beforeEach(() => {
    const shell = new DOMParser().parseFromString(
      require('fs').readFileSync(require('path').resolve(__dirname, '../app/index.html'), 'utf-8'),
      'text/html',
    );
    document.body.append(document.importNode(shell.getElementById('effRangeCard'), true));
    // Capped so a card that re-simulates in a loop stalls and fails instead of hanging the run.
    energyProfileAsync.mockReset();
    energyProfileAsync.mockImplementation(bullet => (energyProfileAsync.mock.calls.length > 20
      ? new Promise(() => {})
      : Promise.resolve(bullet.fine)));
    select();
  });

  test('renderResults updates the card on every run while the Tools tab is active', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    await show([crossingAt(150)]);
    expect(output()).toContain('150 m');
    await show([crossingAt(175)]);
    expect(output()).toContain('175 m');
    expect(output()).not.toContain('150 m');
  });

  test('the card samples energy through the physics worker, bypassing the cached simulation', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    const result = crossingAt(200);
    await show([result]);
    expect(energyProfileAsync.mock.calls).toEqual([
      [result.bullet, { maxRangeMeters: 402, stepMeters: 0.25 }, { signal: expect.any(AbortSignal) }],
    ]);
    expect(simulateAsync).not.toHaveBeenCalled();
  });

  test('a render made while the tab is hidden appears when Tools is activated', async () => {
    await show([crossingAt(250)]);
    expect(output()).toBe('');
    await openTools();
    await flushMicrotasks();
    expect(output()).toContain('250 m');
  });

  test.each([
    ['clearing the selection', () => mod.clearSelection()],
    ['deselecting the last bullet', () => mod.toggleBullet('308-win-168gr')],
  ])('%s empties the card', async (_label, deselect) => {
    document.getElementById('toolsPanel').classList.add('active');
    await show([crossingAt(325)]);
    expect(output()).toContain('325 m');
    deselect();
    await flushMicrotasks();
    expect(output()).toBe(EMPTY);
  });

  test('a render still waiting for the Tools tab is dropped when everything is deselected', async () => {
    await show([crossingAt(350)]);
    mod.clearSelection();
    await openTools();
    await flushMicrotasks();
    expect(output()).toBe(EMPTY);
  });

  test('the same holds once the tools are loaded and the tab is hidden again', async () => {
    await openTools();
    await openCharts();
    await show([crossingAt(375)]);
    mod.clearSelection();
    await flushMicrotasks();
    await openTools();
    await flushMicrotasks();
    expect(output()).toBe(EMPTY);
  });

  test('deselecting before the tools are loaded leaves them unloaded', async () => {
    await show([crossingAt(400)]);
    mod.clearSelection();
    await flushMicrotasks();
    expect(output()).toBe('');
  });

  test('the next simulation fills the card again', async () => {
    await show([crossingAt(425)]);
    mod.clearSelection();
    select();
    await show([crossingAt(450)]);
    await openTools();
    await flushMicrotasks();
    expect(output()).toContain('450 m');
  });

  test('with auto-compute off the card stays, like the results it describes', async () => {
    document.getElementById('autoComputeToggle').checked = false;
    document.getElementById('toolsPanel').classList.add('active');
    await show([crossingAt(475)]);
    mod.clearSelection();
    await flushMicrotasks();
    expect(output()).toContain('475 m');
  });

  test('a preset picked before the tools chunk loads is applied once it does', async () => {
    await show([crossingAt(500)]);
    document.getElementById('effRangePreset').value = 'elk';
    await openTools();
    await flushMicrotasks();
    expect(document.getElementById('effRangeThreshold').value).toBe('2500');
    // The fine samples never reach 2500 ft-lbf, so the load starts below it.
    expect(output()).toContain('Below threshold at muzzle');
  });

  test('the preset selector is wired when the tools chunk loads', async () => {
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    const preset = document.getElementById('effRangePreset');
    preset.value = 'bear';
    preset.dispatchEvent(new Event('change'));
    expect(document.getElementById('effRangeThreshold').value).toBe('3000');
  });

  test('results without a request ignore the max range of a stale simulation request', async () => {
    document.getElementById('toolsPanel').classList.add('active');
    const imported = crossingAt(300, { request: undefined });
    imported.points[1].energyJoules = J(1600);
    await mod.renderResults([imported], { maxRangeMeters: 2000 });
    await flushMicrotasks();
    expect(output()).toContain('≥ 600 m');
    expect(energyProfileAsync).not.toHaveBeenCalled();
  });
});

describe('S25-9: profile export & import wiring', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
    jest.restoreAllMocks();
  });

  test('S25-9: exportProfilesBtn triggers download; shows toast when no profiles', () => {
    mod.init();

    // No profiles → toast
    document.getElementById('exportProfilesBtn').click();
    expect(document.getElementById('toast').textContent).toBe('No profiles to export.');

    // Save a profile then export
    document.getElementById('profileNameInput').value = 'Export Test';
    document.getElementById('saveProfileBtn').click();

    // Set up mocks — _downloadBlob creates an anchor and calls .click() without appendChild/removeChild
    const originalBlob = global.Blob;
    global.Blob = jest.fn((parts) => ({ parts }));
    const originalCreateObjectURL = global.URL.createObjectURL;
    const originalRevokeObjectURL = global.URL.revokeObjectURL;
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();
    const clickSpy  = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    document.getElementById('exportProfilesBtn').click();

    // Blob was constructed with JSON array containing the profile (unconditional)
    expect(global.Blob).toHaveBeenCalledTimes(1);
    const blobContent = global.Blob.mock.calls[0][0][0];
    expect(blobContent).toBeTruthy();
    const parsed = JSON.parse(blobContent);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].name).toBe('Export Test');
    expect(clickSpy).toHaveBeenCalled();
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith(expect.stringContaining('blob:'));

    global.Blob = originalBlob;
    global.URL.createObjectURL = originalCreateObjectURL;
    global.URL.revokeObjectURL = originalRevokeObjectURL;
    clickSpy.mockRestore();
  });

  test('S25-9: importProfilesBtn triggers file input click', () => {
    mod.init();
    const inputClickSpy = jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    document.getElementById('importProfilesBtn').click();
    expect(inputClickSpy).toHaveBeenCalled();
    inputClickSpy.mockRestore();
  });

  test('S25-9: importProfilesInput change — invalid JSON shows toast', () => {
    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      readAsText: jest.fn(),
    }));

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File(['bad json'], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: '{bad' } });
    expect(document.getElementById('toast').textContent).toBe('Invalid JSON file.');
  });

  test('S25-9: importProfilesInput change — non-array JSON shows toast', () => {
    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      readAsText: jest.fn(),
    }));

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File(['{}'], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: '{}' } });
    expect(document.getElementById('toast').textContent).toBe('File is not a profile array.');
  });

  test('S25-9: importProfilesInput change — no file is no-op', () => {
    mod.init();
    const toast = document.getElementById('toast');
    toast.textContent = '';
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [] });
    input.dispatchEvent(new Event('change'));
    expect(toast.textContent).toBe('');
  });

  test('S25-9: importProfilesInput change — imports valid profiles, skips invalid, refreshes dropdown', () => {
    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      readAsText: jest.fn(),
    }));

    const goodProfile = {
      name: 'Imported One',
      params: {
        bulletIds: ['308-win-168gr'], dragModel: 'G1',
        zero: 100, maxRange: 1000, wind: 0, windDir: 90,
        altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
      },
    };
    const payload = JSON.stringify([goodProfile, { bad: true }]);

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    expect(document.getElementById('toast').textContent).toMatch(/Imported 1 of 2/);
    expect(document.getElementById('toast').textContent).toMatch(/1 skipped/);
    const opts = Array.from(document.getElementById('profileSelect').options).map(o => o.value);
    expect(opts).toContain('Imported One');
  });

  test('S25-9: importProfilesInput change — all valid profiles imported, no skipped message', () => {
    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      readAsText: jest.fn(),
    }));

    const makeProfile = name => ({
      name,
      params: {
        bulletIds: ['308-win-168gr'], dragModel: 'G1',
        zero: 100, maxRange: 1000, wind: 0, windDir: 90,
        altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
      },
    });
    const payload = JSON.stringify([makeProfile('Solo Import')]);

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    const toastText = document.getElementById('toast').textContent;
    expect(toastText).toMatch(/Imported 1 of 1/);
    expect(toastText).not.toMatch(/skipped/);
  });

  test('S25-9: importProfilesInput change — saveProfile failure (limit) counts as skipped', () => {
    // Pre-fill to MAX_PROFILES (20) using localStorage directly
    const { saveProfile: sp } = require('../app/profiles.js');
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    for (let i = 1; i <= 20; i++) sp(`Pre ${i}`, baseParams);

    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      readAsText: jest.fn(),
    }));

    const newProfile = {
      name: 'Over Limit',
      params: baseParams,
    };
    const payload = JSON.stringify([newProfile]);

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    expect(document.getElementById('toast').textContent).toMatch(/Imported 0 of 1/);
    expect(document.getElementById('toast').textContent).toMatch(/1 skipped/);
  });

  test('S25-9: importProfilesInput change — file too large shows toast', () => {
    mod.init();
    const bigFile = { size: 300 * 1024, name: 'big.json' };
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [bigFile] });
    input.dispatchEvent(new Event('change'));
    expect(document.getElementById('toast').textContent).toBe('File too large (max 256 KB).');
  });

  test('S25-9: importProfilesInput change — FileReader onerror shows toast', () => {
    mod.init();
    let capturedOnerror = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onerror(fn) { capturedOnerror = fn; },
      set onload(_fn) {},
      readAsText: jest.fn(),
    }));

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File(['{}'], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnerror();
    expect(document.getElementById('toast').textContent).toBe('Failed to read file');
  });

  test('S25-9: importProfilesInput change — name collision, user confirms: imports profile', () => {
    mod.init();
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    // Pre-save a profile with the same name via the UI
    document.getElementById('profileNameInput').value = 'Conflict Profile';
    document.getElementById('saveProfileBtn').click();

    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    const payload = JSON.stringify([{ name: 'Conflict Profile', params: baseParams }]);
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    expect(window.confirm).toHaveBeenCalledWith('Replace existing profile "Conflict Profile"?');
    expect(document.getElementById('toast').textContent).toMatch(/Imported 1 of 1/);
  });

  test('S25-9: importProfilesInput change — name collision, user cancels: counts as skipped', () => {
    mod.init();
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    document.getElementById('profileNameInput').value = 'Conflict Profile';
    document.getElementById('saveProfileBtn').click();

    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
    jest.spyOn(window, 'confirm').mockReturnValue(false);

    const payload = JSON.stringify([{ name: 'Conflict Profile', params: baseParams }]);
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    expect(window.confirm).toHaveBeenCalledWith('Replace existing profile "Conflict Profile"?');
    expect(document.getElementById('toast').textContent).toMatch(/Imported 0 of 1/);
    expect(document.getElementById('toast').textContent).toMatch(/1 declined/);
    expect(document.getElementById('toast').textContent).not.toMatch(/skipped/);
  });

  test('S25-9: importProfilesInput change — case-insensitive collision triggers confirm', () => {
    mod.init();
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    document.getElementById('profileNameInput').value = 'My Profile';
    document.getElementById('saveProfileBtn').click();

    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
    jest.spyOn(window, 'confirm').mockReturnValue(false);

    const payload = JSON.stringify([{ name: 'MY PROFILE', params: baseParams }]);
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    expect(window.confirm).toHaveBeenCalledWith('Replace existing profile "MY PROFILE"?');
    expect(document.getElementById('toast').textContent).toMatch(/Imported 0 of 1/);
  });

  test('S25-9 Fix1: duplicate names in one file — only first kept, count reflects deduped total', () => {
    mod.init();
    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));

    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    // "Foo" and "FOO" are the same lowercased name — only "Foo" (first) should be imported
    const payload = JSON.stringify([
      { name: 'Foo', params: baseParams },
      { name: 'FOO', params: baseParams },
    ]);

    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    const toast = document.getElementById('toast').textContent;
    // M = 2 (raw array), but duplicate is filtered so only 1 candidate; toast says "1 of 2"
    expect(toast).toMatch(/Imported 1 of 2/);
    // The duplicate was silently dropped (not an invalid or limit-skipped item), so no "skipped" message
    expect(toast).not.toMatch(/skipped/);
    const opts = Array.from(document.getElementById('profileSelect').options).map(o => o.value);
    expect(opts).toContain('Foo');
    expect(opts).not.toContain('FOO');
  });

  test('S25-9 Fix1: same name in existing + file — confirm shown once, second save skips silently via existingNames update', () => {
    mod.init();
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    // Pre-save a profile named 'Alpha'
    document.getElementById('profileNameInput').value = 'Alpha';
    document.getElementById('saveProfileBtn').click();

    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    // File has 'Alpha' and 'Beta' — Alpha collides with existing, Beta is new
    const payload = JSON.stringify([
      { name: 'Alpha', params: baseParams },
      { name: 'Beta',  params: baseParams },
    ]);
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    // confirm called once for Alpha; Beta is new so no confirm
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(document.getElementById('toast').textContent).toMatch(/Imported 2 of 2/);
  });

  test('S25-9 Fix3: declined count shown separately in toast', () => {
    mod.init();
    const baseParams = {
      bulletIds: ['308-win-168gr'], dragModel: 'G1',
      zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    document.getElementById('profileNameInput').value = 'Existing';
    document.getElementById('saveProfileBtn').click();

    let capturedOnload = null;
    jest.spyOn(global, 'FileReader').mockImplementation(() => ({
      set onload(fn) { capturedOnload = fn; },
      set onerror(_fn) {},
      readAsText: jest.fn(),
    }));
    jest.spyOn(window, 'confirm').mockReturnValue(false);

    // 'Existing' collides and user declines; 'New' is new and should import fine
    const payload = JSON.stringify([
      { name: 'Existing', params: baseParams },
      { name: 'New',      params: baseParams },
    ]);
    const input = document.getElementById('importProfilesInput');
    Object.defineProperty(input, 'files', { configurable: true, get: () => [new File([payload], 'p.json')] });
    input.dispatchEvent(new Event('change'));
    capturedOnload({ target: { result: payload } });

    const toast = document.getElementById('toast').textContent;
    expect(toast).toMatch(/Imported 1 of 2/);
    expect(toast).toMatch(/1 declined/);
    expect(toast).not.toMatch(/skipped/);
  });
});

describe('S25-11: atmospheric condition presets dropdown', () => {
  test('selecting a preset populates altitude, temperature, and pressureHpa fields', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    // Presets should have been populated
    expect(presetSel.options.length).toBeGreaterThan(1);

    // Select the first preset (ISA Sea Level: altM=0, tempC=15, pressHpa=1013.25)
    presetSel.value = '0';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));

    // Altitude should be 0 and pressure 1013.25
    const altEl  = document.getElementById('altitude');
    const pressEl = document.getElementById('pressureHpa');
    const tempEl  = document.getElementById('temperature');
    expect(Number(altEl.value)).toBe(0);
    expect(Number(pressEl.value)).toBeCloseTo(1013.25, 1);
    expect(Number(tempEl.value)).toBe(15);
  });

  test('selecting placeholder (empty) preset value is a no-op', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    document.getElementById('altitude').value = '999';
    // Set empty value (placeholder) and dispatch change — should not throw and must not alter altitude
    presetSel.value = '';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.getElementById('altitude').value).toBe('999');
  });

  test('manual edit of an atmospheric field clears the active preset indicator', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    // Select Denver preset — indicator stays after preset application (not cleared by its own events)
    presetSel.value = '1';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(presetSel.value).toBe('1');

    // Now manually edit altitude — the input listener should clear presetSel
    document.getElementById('altitude').dispatchEvent(new Event('input', { bubbles: true }));
    expect(presetSel.value).toBe('');
  });

  test('manual edit of temperature clears preset indicator', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '2';
    document.getElementById('temperature').dispatchEvent(new Event('input', { bubbles: true }));
    expect(presetSel.value).toBe('');
  });

  test('manual edit of pressureHpa clears preset indicator', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '3';
    document.getElementById('pressureHpa').dispatchEvent(new Event('input', { bubbles: true }));
    expect(presetSel.value).toBe('');
  });

  test('manual edit of humidityPercent clears preset indicator', () => {
    mod.init();
    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '4';
    document.getElementById('humidityPercent').dispatchEvent(new Event('input', { bubbles: true }));
    expect(presetSel.value).toBe('');
  });

  test('applying a preset does not change humidityPercent', () => {
    mod.init();
    const humidity = document.getElementById('humidityPercent');
    humidity.value = '42';
    const before = humidity.value;

    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '0';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));

    expect(humidity.value).toBe(before);
  });

  test('applying a preset schedules auto-compute when autoCompute is on and a bullet is selected', async () => {
    mod.init();
    document.getElementById('autoComputeToggle').checked = true;
    document.getElementById('autoComputeToggle').dispatchEvent(new Event('change'));
    mod._setSelectedIds(new Set(['308-win-168gr']));

    jest.advanceTimersByTime(1000);
    await flushMicrotasks();
    simulateAsync.mockClear();
    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '0';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));

    jest.advanceTimersByTime(250);
    await flushMicrotasks();
    expect(simulateAsync).toHaveBeenCalled();
  });

  test('applying a preset does not schedule auto-compute when autoCompute is off', async () => {
    mod.init();
    document.getElementById('autoComputeToggle').checked = false;
    mod._setSelectedIds(new Set(['308-win-168gr']));

    simulateAsync.mockClear();
    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '0';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));

    jest.advanceTimersByTime(250);
    await flushMicrotasks();
    expect(simulateAsync).not.toHaveBeenCalled();
  });

  test('applying a preset in imperial mode preserves canonicalMetric on numeric inputs', async () => {
    mod.init();
    await mod.setUnitSystem('imperial');

    const presetSel = document.getElementById('atmoPreset');
    presetSel.value = '0';
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));

    const altitudeInput = document.getElementById('altitude');
    const pressureHpaInput = document.getElementById('pressureHpa');
    expect(altitudeInput.dataset.canonicalMetric).toBe('0');
    expect(pressureHpaInput.dataset.canonicalMetric).toBe('1013.25');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S25-10: Share URL with custom bullets (cb= params)
// ─────────────────────────────────────────────────────────────────────────────
const { encodeCb } = require('../app/url-state.js');

function makeSharedRecord(overrides = {}) {
  return {
    id:                     'usr-aabb112233445566',
    name:                   'Shared Load',
    shortName:              'SL',
    bulletWeightGrains:     175,
    ballisticCoefficientG1: 0.505,
    ballisticCoefficientG7: 0.243,
    ballisticCoefficientG5: null,
    bulletDiameterInches:   0.308,
    muzzleVelocityFps:      2600,
    ...overrides,
  };
}

describe('S25-10: init decodes cb= params into sharedRecords', () => {
  test('valid cb= param adds shared bullet to bullets and sharedRecords', () => {
    const rec = makeSharedRecord();
    const cbVal = encodeCb(rec);
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(cbVal));
    mod.init();
    const state = mod._getState();
    expect(state.sharedRecords).toHaveLength(1);
    expect(state.sharedRecords[0].id).toBe(rec.id);
    // bullets array includes shared bullet
    const sharedBullet = state.bullets.find(b => b.id === rec.id);
    expect(sharedBullet).toBeDefined();
    expect(sharedBullet.source).toBe('shared');
    history.replaceState(null, '', '/');
  });

  test('malformed cb= param is silently dropped', () => {
    history.replaceState(null, '', '/?cb=garbage_value');
    mod.init();
    const state = mod._getState();
    expect(state.sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });

  test('cb= param failing isValidCustomBulletRecord is dropped', () => {
    // bc out of range
    const rec = makeSharedRecord({ ballisticCoefficientG1: 999 });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });

  test('anti-spoofing: shared bullet whose name matches a built-in is rejected', () => {
    // Use a real built-in bullet name from BULLET_CATALOG
    const builtInName = mod.getBuiltInBullets()[0].name;
    const rec = makeSharedRecord({ name: builtInName });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });

  test('anti-spoofing: built-in name check is case-insensitive', () => {
    const builtInName = mod.getBuiltInBullets()[0].name;
    const rec = makeSharedRecord({ name: builtInName.toUpperCase() });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });

  test('if cb id matches a saved custom bullet, local copy wins (not added as shared)', () => {
    const saved = makeCustomRecord(); // id: usr-3f2b8c1e9a4d4e6f
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([saved]));
    // Use same id but different name in cb=
    const rec = makeSharedRecord({ id: saved.id, name: 'Imposter bullet' });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    const state = mod._getState();
    expect(state.sharedRecords).toHaveLength(0);
    // The local saved bullet is in bullets
    expect(state.customRecords.some(r => r.id === saved.id)).toBe(true);
    history.replaceState(null, '', '/');
  });

  test('duplicate cb= ids: only first occurrence kept', () => {
    const rec = makeSharedRecord();
    const cbVal = encodeCb(rec);
    // Two cb= with same id
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(cbVal) + '&cb=' + encodeURIComponent(cbVal));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(1);
    history.replaceState(null, '', '/');
  });

  test('multiple valid cb= params add multiple shared records', () => {
    const rec1 = makeSharedRecord();
    const rec2 = makeSharedRecord({ id: 'usr-bbcc334455667788', name: 'Second Shared Load' });
    const url = '/?cb=' + encodeURIComponent(encodeCb(rec1)) + '&cb=' + encodeURIComponent(encodeCb(rec2));
    history.replaceState(null, '', url);
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(2);
    history.replaceState(null, '', '/');
  });

  test('sharedRecords not persisted in localStorage', () => {
    const rec = makeSharedRecord();
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    // No custom bullet key in localStorage
    expect(localStorage.getItem(CUSTOM_BULLETS_KEY)).toBeNull();
    history.replaceState(null, '', '/');
  });

  test('sharedRecords are reset on _resetState()', () => {
    mod._setSharedRecords([makeSharedRecord()]);
    mod._resetState();
    expect(mod._getState().sharedRecords).toHaveLength(0);
  });
});

describe('S25-10: saveSharedBullet', () => {
  beforeEach(() => {
    mod.init();
  });

  test('saves shared record to localStorage and removes from sharedRecords', () => {
    const rec = makeSharedRecord();
    mod._setSharedRecords([rec]);
    mod._setBullets([...mod.getBuiltInBullets(), { ...rec, hexColor: '#F472B6', source: 'shared', caliber: 'Custom', ballisticCoefficient: rec.ballisticCoefficientG1, bulletWeightGrams: rec.bulletWeightGrains * 0.06479891, muzzleVelocityMps: rec.muzzleVelocityFps * 0.3048, bulletDiameterMm: rec.bulletDiameterInches * 25.4, muzzleEnergyJoules: 1 }]);
    mod.saveSharedBullet(rec.id);
    const state = mod._getState();
    expect(state.sharedRecords).toHaveLength(0);
    expect(state.customRecords.some(r => r.id === rec.id)).toBe(true);
    // Persisted to localStorage
    const stored = JSON.parse(localStorage.getItem(CUSTOM_BULLETS_KEY));
    expect(stored.some(r => r.id === rec.id)).toBe(true);
  });

  test('no-op for unknown id', () => {
    mod.saveSharedBullet('usr-0000000000000000');
    expect(mod._getState().customRecords).toHaveLength(0);
  });

  test('shows toast with bullet name on success (§6.2 wording)', () => {
    const rec = makeSharedRecord();
    mod._setSharedRecords([rec]);
    mod.saveSharedBullet(rec.id);
    expect(document.getElementById('toast').textContent).toBe('Saved “Shared Load” to your custom bullets');
  });

  test('shows toast on storage failure and does not update state', () => {
    const rec = makeSharedRecord();
    mod._setSharedRecords([rec]);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    mod.saveSharedBullet(rec.id);
    expect(mod._getState().sharedRecords).toHaveLength(1);
    expect(mod._getState().customRecords).toHaveLength(0);
    jest.restoreAllMocks();
  });

  test('if id already in customRecords, drops from sharedRecords without re-saving', () => {
    const rec = makeSharedRecord();
    const saved = { ...rec }; // same id
    mod._setCustomRecords([saved]);
    mod._setSharedRecords([rec]);
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem');
    mod.saveSharedBullet(rec.id);
    // sharedRecords is cleared
    expect(mod._getState().sharedRecords).toHaveLength(0);
    // setItem not called (no double-save)
    expect(setItemSpy).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  test('saves cleanly even when rendered card cannot be focused', () => {
    const rec = makeSharedRecord();
    mod._setSharedRecords([rec]);
    const origGet = document.getElementById.bind(document);
    jest.spyOn(document, 'getElementById').mockImplementation(id =>
      id === 'card-' + rec.id ? null : origGet(id));
    try {
      expect(() => mod.saveSharedBullet(rec.id)).not.toThrow();
      expect(mod._getState().customRecords.some(r => r.id === rec.id)).toBe(true);
    } finally {
      jest.restoreAllMocks();
    }
  });
});

describe('S25-10: syncUrl includes cb= for selected custom bullets', () => {
  test('selected custom bullet (no drag table) appears as cb= in URL after syncUrl', () => {
    const rec = makeCustomRecord();
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([rec]));
    mod.init();
    // Select the custom bullet
    const state = mod._getState();
    const customBullet = state.bullets.find(b => b.id === rec.id);
    expect(customBullet).toBeDefined();
    // Toggle to select it
    mod.toggleBullet(rec.id);
    // URL should contain cb=
    expect(window.location.search).toContain('cb=');
  });

  test('drag-table custom bullets are excluded from cb=', () => {
    const dragRec = makeCustomRecord({
      id: 'usr-drag0000drag0000',
      name: 'Drag Table Bullet',
      customDragTable: [
        { mach: 0.0, cd: 0.5 },
        { mach: 1.0, cd: 0.4 },
        { mach: 2.0, cd: 0.35 },
      ],
    });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([dragRec]));
    mod.init();
    // Manually set selection to include drag-table bullet
    mod._setSelectedIds(new Set([dragRec.id]));
    mod.syncUrl();
    expect(window.location.search).not.toContain('cb=');
    history.replaceState(null, '', '/');
  });
});

describe('S25-10: _setSharedRecords', () => {
  test('updates sharedRecords in state', () => {
    mod._setSharedRecords([makeSharedRecord()]);
    expect(mod._getState().sharedRecords).toHaveLength(1);
    expect(mod._getState().sharedRecords[0].id).toBe('usr-aabb112233445566');
  });
});

describe('S25-10: _rebuildBullets includes shared records', () => {
  test('deleting a custom bullet while sharedRecords is non-empty preserves shared bullets', () => {
    // Arrange: one saved custom bullet + one shared record
    const saved = makeCustomRecord();
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([saved]));
    const shared = makeSharedRecord();
    const cbVal = encodeCb(shared);
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(cbVal));
    mod.init();

    // Should have both in bullets
    let state = mod._getState();
    expect(state.bullets.some(b => b.id === shared.id)).toBe(true);

    // Now delete the saved custom bullet — _rebuildBullets called with sharedRecords non-empty
    mod.requestCustomBulletDelete(saved.id);
    mod.requestCustomBulletDelete(saved.id); // second click confirms
    state = mod._getState();
    expect(state.customRecords).toHaveLength(0);
    // Shared bullet still in bullets (line 90 of ballistics.js covered)
    expect(state.bullets.some(b => b.id === shared.id && b.source === 'shared')).toBe(true);

    history.replaceState(null, '', '/');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S25-10: devsecops fix — Med 1–4, Low 1–3 hardening
// ─────────────────────────────────────────────────────────────────────────────

describe('S25-10 fix: Med 4 — _selectedShareableCbRecords includes selected shared bullets', () => {
  test('selected shared bullet (in-memory) is included in cb= when copyLink/syncUrl runs', () => {
    const rec = makeSharedRecord();
    const cbVal = encodeCb(rec);
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(cbVal));
    mod.init();
    // The shared bullet should be in bullets with source: 'shared'
    const state = mod._getState();
    const sharedBullet = state.bullets.find(b => b.id === rec.id);
    expect(sharedBullet).toBeDefined();
    expect(sharedBullet.source).toBe('shared');
    // Select the shared bullet
    mod._setSelectedIds(new Set([rec.id]));
    // syncUrl should include cb= for the shared bullet
    mod.syncUrl();
    expect(window.location.search).toContain('cb=');
    history.replaceState(null, '', '/');
  });

  test('selected shared bullet is NOT included if its record is missing from sharedRecords (edge case)', () => {
    // Arrange a bullet in bullets with source: 'shared' but NOT in sharedRecords
    const rec = makeSharedRecord();
    const bulletEntry = { ...rec, hexColor: '#F472B6', source: 'shared', caliber: 'Custom',
      ballisticCoefficient: rec.ballisticCoefficientG1,
      bulletWeightGrams: rec.bulletWeightGrains * 0.06479891,
      muzzleVelocityMps: rec.muzzleVelocityFps * 0.3048,
      bulletDiameterMm: rec.bulletDiameterInches * 25.4,
      muzzleEnergyJoules: 1 };
    mod._setBullets([...mod.getBuiltInBullets(), bulletEntry]);
    // sharedRecords intentionally left empty (no matching record)
    mod._setSharedRecords([]);
    mod._setSelectedIds(new Set([rec.id]));
    mod.syncUrl();
    expect(window.location.search).not.toContain('cb=');
    history.replaceState(null, '', '/');
  });
});

describe('S25-10 fix: Med 3 — saveSharedBullet 50-bullet cap', () => {
  test('shows toast and aborts when custom bullet storage is at the 50-bullet limit', () => {
    const recs = Array.from({ length: 50 }, (_, i) =>
      makeCustomRecord({ id: `usr-${String(i).padStart(16, '0')}`, name: `Bullet ${i}` })
    );
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify(recs));
    mod.init();
    // Set sharedRecords AFTER init so they aren't cleared
    const rec = makeSharedRecord();
    mod._setSharedRecords([rec]);
    mod.saveSharedBullet(rec.id);
    expect(document.getElementById('toast').textContent).toBe('Custom bullet limit reached (50). Delete one to save this bullet.');
    // sharedRecords unchanged
    expect(mod._getState().sharedRecords.some(r => r.id === rec.id)).toBe(true);
  });
});

describe('S25-10 fix: Med 3 — saveSharedBullet duplicate-name guard', () => {
  test('shows toast and aborts when a custom bullet with the same name (case-insensitive) already exists', () => {
    const saved = makeCustomRecord({ id: 'usr-9900990099009900', name: 'Shared Load' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([saved]));
    mod.init();
    // Set sharedRecords AFTER init; name matches the saved bullet (case-insensitive)
    const rec = makeSharedRecord({ name: 'shared load' });
    mod._setSharedRecords([rec]);
    mod.saveSharedBullet(rec.id);
    expect(document.getElementById('toast').textContent).toBe('You already have a custom bullet named “shared load”. Rename or delete it, then save again.');
    expect(mod._getState().sharedRecords.some(r => r.id === rec.id)).toBe(true);
  });
});

describe('S25-10 fix: Med 2 — Unicode anti-spoof normalization', () => {
  test('shared bullet with NFKC-equivalent name of a built-in is rejected', () => {
    // 'ＡＢＣ' are fullwidth chars that NFKC normalizes to 'ABC'
    // We use a built-in name and insert a fullwidth lookalike char where possible.
    // Instead, craft a name that after NFKC becomes identical to a built-in name.
    const builtInName = mod.getBuiltInBullets()[0].name;
    // Insert a zero-width space into the name — after normalization it should match
    const spoofName = builtInName.slice(0, 2) + '​' + builtInName.slice(2);
    const rec = makeSharedRecord({ name: spoofName });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });

  test('shared bullet with LTR mark inserted is rejected if name matches a built-in', () => {
    const builtInName = mod.getBuiltInBullets()[0].name;
    const spoofName = builtInName + '‎'; // left-to-right mark appended
    const rec = makeSharedRecord({ name: spoofName });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
    history.replaceState(null, '', '/');
  });
});

describe('UX-SHARE-COPY: invisible code points cannot disguise a built-in name', () => {
  // Default-ignorable characters beyond the older zero-width and direction-mark list.
  test.each([
    ['U+034F combining grapheme joiner', 0x034F],
    ['U+115F Hangul choseong filler', 0x115F],
    ['U+17B4 Khmer inherent vowel', 0x17B4],
    ['U+180E Mongolian vowel separator', 0x180E],
    ['U+2061 function application', 0x2061],
    ['U+2062 invisible times', 0x2062],
    ['U+2063 invisible separator', 0x2063],
    ['U+2064 invisible plus', 0x2064],
    ['U+206A inhibit symmetric swapping', 0x206A],
    ['U+3164 Hangul filler', 0x3164],
    ['U+FE0F variation selector 16', 0xFE0F],
    ['U+FFA0 halfwidth Hangul filler', 0xFFA0],
    ['U+1D173 musical begin beam', 0x1D173],
    ['U+E0001 language tag', 0xE0001],
    ['U+E0041 tag capital A', 0xE0041],
    ['U+E0100 variation selector 17', 0xE0100],
  ])('a shared name hiding %s is rejected as a built-in lookalike', (_label, codePoint) => {
    const builtInName = mod.getBuiltInBullets()[0].name;
    const hidden = String.fromCodePoint(codePoint);
    const spoofName = builtInName.slice(0, 2) + hidden + builtInName.slice(2);
    expect(mod._normalizeName(spoofName)).toBe(mod._normalizeName(builtInName));

    const rec = makeSharedRecord({ name: spoofName });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(0);
  });

  test('two shared names differing only by an invisible character count as one', () => {
    const records = [
      makeSharedRecord({ id: 'usr-aabb112233445566', name: 'My Load' }),
      makeSharedRecord({ id: 'usr-bbcc334455667788', name: `My${String.fromCodePoint(0x2063)} Load` }),
    ];
    history.replaceState(null, '', '/?' + records.map(r => 'cb=' + encodeURIComponent(encodeCb(r))).join('&'));
    mod.init();
    expect(mod._getState().sharedRecords.map(r => r.name)).toEqual(['My Load']);
  });
});

describe('UX-SHARE-COPY: searching for shared bullets', () => {
  test('the badge text matches the round filter', () => {
    const rec = makeSharedRecord({ name: 'Borrowed Load', shortName: 'BL' });
    history.replaceState(null, '', '/?cb=' + encodeURIComponent(encodeCb(rec)));
    mod.init();
    document.getElementById('bulletSearch').value = 'shared';
    mod.filterBulletList();
    const visible = [...document.querySelectorAll('.bullet-card')].filter(card => !card.hidden);
    expect(visible.map(card => card.querySelector('.bullet-name').textContent)).toEqual(['Borrowed Load']);
  });
});

describe('S25-10 fix: Med 1 — cb= per-value length cap (MAX_URL_CB) in init decode', () => {
  test('more than MAX_URL_CB cb= values: only first 3 are decoded', () => {
    const recs = [
      makeSharedRecord({ id: 'usr-aabb112233445566', name: 'Bullet A' }),
      makeSharedRecord({ id: 'usr-bbcc334455667788', name: 'Bullet B' }),
      makeSharedRecord({ id: 'usr-ccdd556677889900', name: 'Bullet C' }),
      makeSharedRecord({ id: 'usr-ddee778899001122', name: 'Bullet D' }),
    ];
    const url = '/?' + recs.map(r => 'cb=' + encodeURIComponent(encodeCb(r))).join('&');
    history.replaceState(null, '', url);
    mod.init();
    expect(mod._getState().sharedRecords).toHaveLength(3);
    history.replaceState(null, '', '/');
  });
});

describe('S25-10 fix: Low 3 — dedupe shared bullets by lowercased name', () => {
  test('two cb= values with same name (different case) deduplicated', () => {
    const rec1 = makeSharedRecord({ id: 'usr-aabb112233445566', name: 'My Bullet' });
    const rec2 = makeSharedRecord({ id: 'usr-bbcc334455667788', name: 'MY BULLET' });
    const url = '/?' +
      'cb=' + encodeURIComponent(encodeCb(rec1)) +
      '&cb=' + encodeURIComponent(encodeCb(rec2));
    history.replaceState(null, '', url);
    mod.init();
    // Only the first one should be kept
    expect(mod._getState().sharedRecords).toHaveLength(1);
    expect(mod._getState().sharedRecords[0].id).toBe(rec1.id);
    history.replaceState(null, '', '/');
  });
});

