const { mountAppDOM, setupTestEnv, resetBallisticsTestState } = require('./helpers/dom-fixture.js');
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
const { simulateAsync } = require('../app/physics/engine-async.ts');
const { getUnitSystem } = require('../app/units.js');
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
describe('ENH-3: global Metric/Imperial unit system', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
  });

  test('toggling #unitToggle switches units, converts inputs without drift, updates UI labels, and restores cleanly', async () => {
    document.getElementById('readoutRange').textContent = '— m';
    mod.init();

    // No-op when switching to already active system
    expect(await mod.setUnitSystem('metric')).toBe('metric');

    // Click #unitToggle -> switches to imperial and persists
    document.getElementById('unitToggle').click();
    await flushMicrotasks();

    expect(getUnitSystem()).toBe('imperial');
    expect(localStorage.getItem('ballistics_units')).toBe('imperial');
    expect(document.getElementById('unitToggle').textContent).toBe('IMPERIAL');
    expect(document.getElementById('unitToggle').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-unit-kind="range"]').textContent).toBe('yd');
    expect(document.querySelector('#sweepParam option[value="wind"]').textContent).toBe('Wind (mph)');
    expect(document.getElementById('readoutRange').textContent).toBe('— yd');
    expect(document.getElementById('zeroRange').value).toBe('109');
    expect(document.getElementById('zeroRange').getAttribute('max')).toBe('550');
    expect(document.getElementById('bulletList').textContent).toContain('fps');
    expect(window.location.search).toContain('units=imperial');

    // Toggle back via toggleUnitSystem() -> restores exact metric 100 without drift
    await mod.toggleUnitSystem();
    expect(getUnitSystem()).toBe('metric');
    expect(document.getElementById('unitToggle').textContent).toBe('METRIC');
    expect(document.getElementById('unitToggle').getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById('zeroRange').value).toBe('100');
    expect(document.getElementById('readoutRange').textContent).toBe('— m');
    expect(window.location.search).not.toContain('units=imperial');
  });

  test('setUnitSystem supports persist=false, updates initialized tools, active simulation results, and active sweep', async () => {
    mod.init();
    // Load Tools tab so _toolsInitialized === true
    await mod.switchTab('tools', document.getElementById('tab-tools'));

    // Run simulation to populate lastResults and lastReq
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks();

    // Switch to imperial with persist: false while lastResults is populated
    await mod.setUnitSystem('imperial', { persist: false });
    expect(localStorage.getItem('ballistics_units')).toBeNull();
    expect(document.querySelector('.stats-grid').textContent).toContain('MV fps');

    // Also test setUnitSystem when lastReq is null (lastResults non-empty via import)
    const savedRes = mod._getState().lastResults;
    mod._resetState();
    mod._setLastResults(savedRes);
    await mod.setUnitSystem('imperial');
    expect(getUnitSystem()).toBe('imperial');

    // Re-init and re-run for sweep coverage below
    mountAppDOM();
    mod._resetState();
    mod.init();
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks();

    // Run sweep, then switch units while sweepMode && sweepResults are active
    await mod.runSweep();
    jest.runAllTimers();
    await flushMicrotasks();
    await mod.setUnitSystem('metric');
    expect(getUnitSystem()).toBe('metric');

    // Fallback when #sweepParam is missing during sweep re-render
    document.getElementById('sweepParam').remove();
    await mod.setUnitSystem('imperial');
    expect(getUnitSystem()).toBe('imperial');
  });

  test('setUnitSystem handles missing DOM elements and empty bullets cleanly', async () => {
    mod._resetState();
    document.getElementById('unitToggle').remove();
    document.getElementById('zeroRange').remove();
    document.getElementById('bulletList').remove();
    document.getElementById('readoutRange').textContent = '100 m';

    await mod.setUnitSystem('imperial');
    expect(getUnitSystem()).toBe('imperial');
    expect(document.getElementById('readoutRange').textContent).toBe('100 m');
  });

  test('init() restores imperial units from URL or localStorage and converts non-pref inputs cleanly', async () => {
    // 1. From URL ?units=imperial
    history.replaceState(null, '', '/?units=imperial');
    document.getElementById('zeroRange').remove(); // covers missing pref element guard in init()
    mod.init();
    expect(getUnitSystem()).toBe('imperial');
    expect(document.getElementById('mpbrVitalCm').value).toBe('7.9');
    expect(document.getElementById('mpbrVitalCm').dataset.unitApplied).toBe('imperial');

    // Re-running init() on same imperial inputs (when dataset.unitApplied === 'imperial') skips reconversion
    mod.init();
    expect(document.getElementById('mpbrVitalCm').value).toBe('7.9');

    // 2. From localStorage without URL param
    history.replaceState(null, '', '/');
    mountAppDOM();
    mod._resetState();
    localStorage.setItem('ballistics_units', 'imperial');
    mod.init();
    expect(getUnitSystem()).toBe('imperial');
    expect(document.getElementById('unitToggle').textContent).toBe('IMPERIAL');
  });
});

describe('ENH-5: rifle profile bar save/load/delete and click settings', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
    jest.restoreAllMocks();
  });

  test('S23-3: click value persists to prefs, restores on init, and round-trips through a profile', async () => {
    mod.init();
    const sel = document.getElementById('clickValue');
    sel.value = 'custom';
    document.getElementById('clickValueCustom').value = '0.3';
    sel.dispatchEvent(new Event('change'));
    jest.runAllTimers();
    expect(localStorage.getItem('bv_clickValue')).toBe('custom');
    expect(localStorage.getItem('bv_clickValueCustom')).toBe('0.3');

    document.getElementById('profileNameInput').value = 'Clicky';
    document.getElementById('saveProfileBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Profile saved');

    // Change away, then load the profile to restore click value
    sel.value = '1moa';
    document.getElementById('clickValueCustom').value = '0.5';
    const select = document.getElementById('profileSelect');
    select.value = 'Clicky';
    select.dispatchEvent(new Event('change'));
    await Promise.resolve(); await Promise.resolve();
    expect(sel.value).toBe('custom');
    expect(document.getElementById('clickValueCustom').value).toBe('0.3');
    expect(document.getElementById('clickValueCustom').style.display).toBe('');

    // Re-init restores from prefs
    mountAppDOM();
    mod._resetState();
    mod.init();
    expect(document.getElementById('clickValue').value).toBe('custom');
    expect(document.getElementById('clickValueCustom').value).toBe('0.3');
  });

  test('S23-3: profile saved without a click select falls back and loads without click fields', async () => {
    mod.init();
    document.getElementById('clickValue').remove();
    document.getElementById('profileNameInput').value = 'NoClick';
    document.getElementById('saveProfileBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Profile saved');
    const select = document.getElementById('profileSelect');
    select.value = 'NoClick';
    select.dispatchEvent(new Event('change'));
    await Promise.resolve(); await Promise.resolve();
    expect(document.getElementById('toast').textContent).toBe('Profile loaded');
  });

  test('S23-3: profile with clickValue but no custom value loads with 0.25', async () => {
    mod.init();
    localStorage.setItem('ballistics_profiles', JSON.stringify([{
      name: 'Legacy', params: { bulletIds: [], dragModel: 'G1', zero: 100, maxRange: 1000, wind: 0, windDir: 90,
        altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0, clickValue: '0.5moa' } }]));
    mod.init();
    const select = document.getElementById('profileSelect');
    select.value = 'Legacy';
    select.dispatchEvent(new Event('change'));
    await Promise.resolve(); await Promise.resolve();
    expect(document.getElementById('clickValue').value).toBe('0.5moa');
    expect(document.getElementById('clickValueCustom').value).toBe('0.25');
  });

  test('S23-3: invalid custom value is saved as 0.25 default', () => {
    mod.init();
    document.getElementById('clickValueCustom').value = '';
    document.getElementById('profileNameInput').value = 'BadCustom';
    document.getElementById('saveProfileBtn').click();
    expect(JSON.parse(localStorage.getItem('ballistics_profiles'))[0].params.clickValueCustom).toBe(0.25);
  });

  test('saves, updates, loads (across units & optional fields), and deletes named rifle profiles', async () => {
    mod.init();

    // Empty name triggers invalid toast
    document.getElementById('profileNameInput').value = '   ';
    document.getElementById('saveProfileBtn').click();
    expect(document.getElementById('toast').textContent).toMatch(/required/i);

    // Save full imperial profile
    await mod.setUnitSystem('imperial');
    document.getElementById('twistRate').value = '10';
    document.getElementById('latitudeDeg').value = '44.5';
    document.getElementById('azimuthDeg').value = '90';
    document.getElementById('pressureHpa').value = '29.92';
    document.getElementById('humidityPercent').value = '55';
    document.getElementById('includeEotvos').checked = true;
    document.getElementById('profileNameInput').value = 'Long Range 308';
    document.getElementById('saveProfileBtn').click();

    expect(document.getElementById('toast').textContent).toBe('Profile saved');
    expect(document.getElementById('profileSelect').value).toBe('Long Range 308');
    expect(document.getElementById('deleteProfileBtn').disabled).toBe(false);

    // Save again with blank nameInput uses selected option -> updates profile
    document.getElementById('profileNameInput').value = '';
    document.getElementById('saveProfileBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Profile updated');

    // Save a minimal metric profile (no optional fields)
    await mod.setUnitSystem('metric');
    document.getElementById('twistRate').value = '';
    document.getElementById('latitudeDeg').value = '';
    document.getElementById('azimuthDeg').value = '';
    document.getElementById('pressureHpa').value = '';
    document.getElementById('humidityPercent').value = '';
    document.getElementById('includeEotvos').checked = false;
    document.getElementById('profileNameInput').value = 'Plain Metric';
    document.getElementById('saveProfileBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Profile saved');

    // Selecting empty placeholder disables delete button and does not load
    const select = document.getElementById('profileSelect');
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(document.getElementById('deleteProfileBtn').disabled).toBe(true);

    // Clicking delete when nothing selected is a no-op
    document.getElementById('deleteProfileBtn').disabled = false;
    document.getElementById('deleteProfileBtn').click();

    // Load imperial profile while in metric -> switches units, sets optional fields, triggers auto-compute
    simulateAsync.mockClear();
    select.value = 'Long Range 308';
    select.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(getUnitSystem()).toBe('imperial');
    expect(document.getElementById('twistRate').value).toBe('10');
    expect(document.getElementById('latitudeDeg').value).toBe('44.5');
    expect(document.getElementById('includeEotvos').checked).toBe(true);
    expect(document.getElementById('toast').textContent).toBe('Profile loaded');
    jest.advanceTimersByTime(300);
    expect(simulateAsync).toHaveBeenCalled();
    await flushMicrotasks();
    jest.runAllTimers();

    // Load plain metric profile with autoCompute off -> clears optional fields and skips auto-compute
    document.getElementById('autoComputeToggle').checked = false;
    select.value = 'Plain Metric';
    select.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(getUnitSystem()).toBe('metric');
    expect(document.getElementById('twistRate').value).toBe('');
    expect(document.getElementById('includeEotvos').checked).toBe(false);

    // Delete storage error toast
    const setSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    document.getElementById('deleteProfileBtn').click();
    expect(document.getElementById('toast').textContent).toMatch(/storage unavailable/i);
    setSpy.mockRestore();

    // Delete succeeds cleanly
    document.getElementById('deleteProfileBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Profile deleted');
    expect(document.getElementById('profileNameInput').value).toBe('');

    // Load a stored profile without p.units field while in metric -> skips setUnitSystem
    localStorage.setItem('ballistics_profiles', JSON.stringify([{
      name: 'Legacy No Units',
      params: {
        bulletIds: ['308-win-168gr'],
        zero: 100, maxRange: 800, wind: 10, windDir: 90, altitude: 0,
        temp: 15, step: 25, sightHeight: 38.1, angle: 0, dragModel: 'G1',
      },
    }]));
    mod.init();
    const sel2 = document.getElementById('profileSelect');
    sel2.value = 'Legacy No Units';
    sel2.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(document.getElementById('maxRange').value).toBe('800');

    // Missing #profileSelect / #profileNameInput / #includeEotvos handled safely
    mod._resetState();
    document.getElementById('includeEotvos').remove();
    history.replaceState(null, '', '/?includeEotvos=1');
    mod.init();
    document.getElementById('profileNameInput').remove();
    document.getElementById('profileSelect').remove();
    document.getElementById('saveProfileBtn').click();
    mod._resetState();
    expect(() => mod.init()).not.toThrow();
  });
});
