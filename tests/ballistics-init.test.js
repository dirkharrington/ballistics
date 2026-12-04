const { mountAppDOM, setupTestEnv, resetBallisticsTestState, CUSTOM_BULLETS_KEY, makeCustomRecord } = require('./helpers/dom-fixture.js');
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
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulateAsync } = require('../app/physics/engine-async.ts');
const { PREF_KEYS, PREF_DEFAULTS, AUTO_COMPUTE_KEY } = require('../app/prefs.js');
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
describe('getBuiltInBullets', () => {
  test('returns 10 bullets', () => {
    const bullets = mod.getBuiltInBullets();
    expect(bullets).toHaveLength(10);
  });

  test('each bullet has required fields', () => {
    mod.getBuiltInBullets().forEach(b => {
      expect(b.id).toBeDefined();
      expect(b.name).toBeDefined();
      expect(b.muzzleVelocityMps).toBeGreaterThan(0);
      expect(b.ballisticCoefficient).toBeGreaterThan(0);
      expect(b.bulletWeightGrams).toBeGreaterThan(0);
    });
  });

  test('contains expected IDs', () => {
    const ids = mod.getBuiltInBullets().map(b => b.id);
    expect(ids).toContain('223-rem-55gr');
    expect(ids).toContain('308-win-168gr');
    expect(ids).toContain('3006-150gr');
    expect(ids).toContain('65-creedmoor-140gr');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// computeClientSide

describe('init', () => {
  test('loads mock bullets and renders list', () => {
    mod.init();
    expect(document.querySelectorAll('.bullet-card')).toHaveLength(10);
  });

  test('first-visit init selects only bullets[0] (no localStorage, no URL)', () => {
    mod.init();
    const { selectedIds, bullets } = mod._getState();
    expect(selectedIds.size).toBe(1);
    expect(selectedIds.has(bullets[0].id)).toBe(true);
  });

  test('first-visit init with auto-compute on schedules initial simulation', async () => {
    simulateAsync.mockClear();
    mod.init();
    jest.advanceTimersByTime(250);
    expect(simulateAsync).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    jest.runAllTimers();
  });

  test('readoutPin click wired by init toggles crosshairPinned', () => {
    mod.init();
    const pinBtn = document.getElementById('readoutPin');
    pinBtn.click();
    expect(mod._getState().crosshairPinned).toBe(true);
    expect(pinBtn.textContent).toBe('UNPIN');
  });

  test('readoutPin second click unpins and clears crosshair state', () => {
    mod.init();
    const pinBtn = document.getElementById('readoutPin');
    pinBtn.click();  // pin
    pinBtn.click();  // unpin
    expect(mod._getState().crosshairPinned).toBe(false);
    expect(mod._getState().crosshairIndex).toBeNull();
    expect(pinBtn.textContent).toBe('PIN');
  });

  test('registers service worker when navigator.serviceWorker is present', async () => {
    const register = jest.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register }, configurable: true, writable: true,
    });
    mod.init();
    expect(register).toHaveBeenCalledWith('/sw.js', { type: 'module', scope: '/' });
    delete navigator.serviceWorker;
  });

  test('PERF-24: defers SW registration until window load when document.readyState !== complete', () => {
    const register = jest.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register }, configurable: true, writable: true,
    });
    const origReady = Object.getOwnPropertyDescriptor(document, 'readyState');
    Object.defineProperty(document, 'readyState', { value: 'interactive', configurable: true });
    try {
      mod.init();
      expect(register).not.toHaveBeenCalled();
      window.dispatchEvent(new Event('load'));
      expect(register).toHaveBeenCalledWith('/sw.js', { type: 'module', scope: '/' });
    } finally {
      if (origReady) Object.defineProperty(document, 'readyState', origReady);
      else Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
      delete navigator.serviceWorker;
    }
  });

  test('logs warning when SW registration rejects', async () => {
    const register = jest.fn().mockRejectedValue(new Error('SW init error'));
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register }, configurable: true, writable: true,
    });
    mod.init();
    // Allow the rejected promise to settle
    await Promise.resolve();
    expect(global.console.warn).toHaveBeenCalledWith(expect.stringMatching(/SW registration failed/), expect.any(Error));
    delete navigator.serviceWorker;
  });

  test('skips SW registration when serviceWorker not supported', () => {
    // jsdom has no navigator.serviceWorker — confirm no crash
    expect(() => mod.init()).not.toThrow();
  });

  test('second init() call aborts prior AbortController (true branch)', () => {
    mod.init();
    // calling init() a second time (without _resetState()) exercises the
    // if (_initListenerController) branch (true)
    mod.init();
    expect(document.querySelectorAll('.bullet-card')).toHaveLength(10);
  });
});


// ─────────────────────────────────────────────────────────────────────────────
// ADR-011: F5 physics notice

describe('ADR-011: F5 physics re-truing notice', () => {
  test('shows #physicsNotice with <ul>/<li> names when trued records present', () => {
    const r = makeCustomRecord({ name: '175gr SMK (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    const noticeEl = document.getElementById('physicsNotice');
    expect(noticeEl.hidden).toBe(false);
    expect(noticeEl.querySelector('li').textContent).toBe('175gr SMK (trued)');
    expect(document.getElementById('physicsNoticeDismiss')).not.toBeNull();
  });

  test('dismiss button hides notice, sets localStorage key, and moves focus', () => {
    const r = makeCustomRecord({ name: 'My Load (trued-BC)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    document.getElementById('physicsNoticeDismiss').click();
    expect(document.getElementById('physicsNotice').hidden).toBe(true);
    expect(localStorage.getItem('bv_physicsNotice')).toBe('adr011');
    // focus moves to #addCustomBulletBtn
    expect(document.activeElement).toBe(document.getElementById('addCustomBulletBtn'));
  });

  test('dismiss moves focus to document.body when #addCustomBulletBtn is absent', () => {
    const r = makeCustomRecord({ name: 'My Load (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    const btn = document.getElementById('addCustomBulletBtn');
    btn.remove();
    mod.init();
    document.getElementById('physicsNoticeDismiss').click();
    expect(document.getElementById('physicsNotice').hidden).toBe(true);
    document.body.appendChild(btn);
  });

  test('skips notice when bv_physicsNotice is already adr011', () => {
    localStorage.setItem('bv_physicsNotice', 'adr011');
    const r = makeCustomRecord({ name: '175gr SMK (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').hidden).toBe(true);
  });

  test('no trued records → sets key so future trued bullets never show notice', () => {
    const r = makeCustomRecord({ name: '175gr SMK handload' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').hidden).toBe(true);
    expect(localStorage.getItem('bv_physicsNotice')).toBe('adr011');
  });

  test('shows contract notice text for one trued bullet', () => {
    const r = makeCustomRecord({ name: 'Single (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').textContent).toContain('Drag physics were corrected');
  });

  test('shows contract notice text for two trued bullets', () => {
    const r1 = makeCustomRecord({ id: 'usr-aaaaaaaaaaaaaaaa', name: 'First (trued)' });
    const r2 = makeCustomRecord({ id: 'usr-bbbbbbbbbbbbbbbb', name: 'Second (trued-BC)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r1, r2]));
    mod.init();
    expect(document.getElementById('physicsNotice').textContent).toContain('Drag physics were corrected');
    const items = document.getElementById('physicsNotice').querySelectorAll('li');
    expect(items).toHaveLength(2);
  });

  test('matches (Trued) with capital T (case-insensitive regex)', () => {
    const r = makeCustomRecord({ name: 'Sierra 175 (Trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').hidden).toBe(false);
    expect(document.getElementById('physicsNotice').querySelector('li').textContent).toBe('Sierra 175 (Trued)');
  });

  test('matches (trued) mid-name with trailing text', () => {
    const r = makeCustomRecord({ name: 'my bullet (trued) v2' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').hidden).toBe(false);
    expect(document.getElementById('physicsNotice').querySelector('li').textContent).toBe('my bullet (trued) v2');
  });

  test('shows "…and N more" <li> when more than 10 trued bullets', () => {
    const recs = Array.from({ length: 12 }, (_, i) => makeCustomRecord({
      id: `usr-${String(i).padStart(16, '0')}`,
      name: `Bullet ${i} (trued)`,
    }));
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify(recs));
    mod.init();
    const items = [...document.getElementById('physicsNotice').querySelectorAll('li')];
    expect(items).toHaveLength(11); // 10 shown + 1 "…and 2 more"
    expect(items[10].textContent).toContain('2 more');
  });

  test('bullet name with XSS payload renders as text, not HTML', () => {
    const r = makeCustomRecord({ name: '<img onerror=alert(1)> (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    mod.init();
    expect(document.getElementById('physicsNotice').querySelector('img')).toBeNull();
    const li = document.getElementById('physicsNotice').querySelector('li');
    expect(li.textContent).toContain('<img');
  });

  test('localStorage.getItem throws → no notice shown, no error thrown', () => {
    const r = makeCustomRecord({ name: '175gr SMK (trued)' });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([r]));
    const realGetItem = Storage.prototype.getItem.bind(localStorage);
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
      if (key === 'bv_physicsNotice') throw new DOMException('blocked', 'SecurityError');
      return realGetItem(key);
    });
    expect(() => mod.init()).not.toThrow();
    expect(document.getElementById('physicsNotice').hidden).toBe(true);
    jest.restoreAllMocks();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// sight height (task 2)

describe('init with saved preferences', () => {
  test('restores saved numeric input values from localStorage', () => {
    localStorage.setItem(PREF_KEYS.zero,        '200');
    localStorage.setItem(PREF_KEYS.maxRange,    '800');
    localStorage.setItem(PREF_KEYS.wind,        '5');
    localStorage.setItem(PREF_KEYS.windDir,     '270');
    localStorage.setItem(PREF_KEYS.altitude,    '1500');
    localStorage.setItem(PREF_KEYS.temp,        '25');
    localStorage.setItem(PREF_KEYS.step,        '50');
    localStorage.setItem(PREF_KEYS.sightHeight, '45');
    localStorage.setItem(PREF_KEYS.angle,       '-10');

    mod.init();

    expect(document.getElementById('zeroRange').value).toBe('200');
    expect(document.getElementById('maxRange').value).toBe('800');
    expect(document.getElementById('windSpeed').value).toBe('5');
    expect(document.getElementById('windDir').value).toBe('270');
    expect(document.getElementById('altitude').value).toBe('1500');
    expect(document.getElementById('temperature').value).toBe('25');
    expect(document.getElementById('step').value).toBe('50');
    expect(document.getElementById('sightHeight').value).toBe('45');
    expect(document.getElementById('shootingAngle').value).toBe('-10');
  });

  test('restores saved bullet selection (subset of catalog)', () => {
    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(['308-win-168gr']));

    mod.init();

    const { selectedIds } = mod._getState();
    expect(selectedIds.has('308-win-168gr')).toBe(true);
    expect(selectedIds.has('223-rem-55gr')).toBe(false);
  });

  test('selects only bullets[0] on first visit (null savedIds)', () => {
    mod.init();

    const { selectedIds, bullets } = mod._getState();
    expect(selectedIds.size).toBe(1);
    expect(selectedIds.has(bullets[0].id)).toBe(true);
  });

  test('filters out stale IDs no longer in catalog', () => {
    localStorage.setItem(PREF_KEYS.selectedIds,
      JSON.stringify(['308-win-168gr', 'deleted-bullet-id']));

    mod.init();

    const { selectedIds } = mod._getState();
    expect(selectedIds.has('308-win-168gr')).toBe(true);
    expect(selectedIds.has('deleted-bullet-id')).toBe(false);
  });

  test('parameter input events trigger savePrefs', () => {
    mod.init();

    const input = document.getElementById('zeroRange');
    input.value = '150';
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('150');
  });

  test('handles absent input elements gracefully in setVal (if(el) false branch)', () => {
    document.getElementById('shootingAngle').remove();
    expect(() => mod.init()).not.toThrow();
    expect(document.getElementById('zeroRange').value).toBe('100');
  });

  test('wires all 9 input listeners — sightHeight input triggers savePrefs', () => {
    mod.init();

    const el = document.getElementById('sightHeight');
    el.value = '55';
    el.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(localStorage.getItem(PREF_KEYS.sightHeight)).toBe('55');
  });

  test('windDir input event triggers savePrefs', () => {
    mod.init();

    const el = document.getElementById('windDir');
    el.value = '180';
    el.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(localStorage.getItem(PREF_KEYS.windDir)).toBe('180');
  });

  test('handles missing param input elements gracefully in input listener wiring', () => {
    document.getElementById('shootingAngle').remove();
    expect(() => mod.init()).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G7 drag model toggle — preferences and UI (Task 10)

describe('G7 drag model — init & persistence', () => {
  test('init restores dragModel from storage', () => {
    localStorage.setItem(PREF_KEYS.dragModel, 'G7');
    mod.init();
    expect(document.getElementById('dragModel').value).toBe('G7');
  });

  test('dragModel input event triggers savePrefs', () => {
    mod.init();
    const el = document.getElementById('dragModel');
    el.value = 'G7';
    el.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(localStorage.getItem(PREF_KEYS.dragModel)).toBe('G7');
  });

  test('FEAT-5: dragModel change event updates MODEL pill immediately without waiting for simulation', () => {
    mod.init();
    const el = document.getElementById('dragModel');
    el.value = 'G5';
    el.dispatchEvent(new Event('change'));
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G5');
    el.value = 'G7';
    el.dispatchEvent(new Event('change'));
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G7');
  });
});

describe('auto-init guard', () => {
  test('calls init() when #bulletList is in the DOM at module load time', () => {
    // Ensure #bulletList exists before the fresh module load
    mountAppDOM();

    let freshMod;
    jest.isolateModules(() => {
      freshMod = require('../app/ballistics.js');
    });

    // If the guard true-branch was entered, init() ran and loaded bullet cards
    expect(freshMod).toBeDefined();
    expect(document.getElementById('bulletList').innerHTML).not.toBe('');
    // Clean up window listeners registered by the fresh module instance so they
    // don't bleed into later tests via the shared window object.
    freshMod._resetState();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// currentState / syncUrl / copyLink (FE-1)

describe('currentState', () => {
  test('returns sidebar input values and selectedIds', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    const state = mod.currentState();
    expect(state.bulletIds).toEqual(['308-win-168gr']);
    expect(state.zero).toBe(100);
    expect(state.dragModel).toBe('G1');
  });

  test('falls back to PREF_DEFAULTS when inputs are absent', () => {
    document.getElementById('zeroRange').remove();
    const state = mod.currentState();
    expect(state.zero).toBe(PREF_DEFAULTS.zero);
  });

  test('includes latitudeDeg and azimuthDeg when DOM inputs are filled', () => {
    document.getElementById('latitudeDeg').value = '51.5';
    document.getElementById('azimuthDeg').value  = '270';
    const state = mod.currentState();
    expect(state.latitudeDeg).toBe(51.5);
    expect(state.azimuthDeg).toBe(270);
  });

  test('omits latitudeDeg and azimuthDeg when DOM inputs are empty', () => {
    document.getElementById('latitudeDeg').value = '';
    document.getElementById('azimuthDeg').value  = '';
    const state = mod.currentState();
    expect(state.latitudeDeg).toBeUndefined();
    expect(state.azimuthDeg).toBeUndefined();
  });
});

describe('currentState – S24-2 click settings', () => {
  test('includes clickValue; omits clickValueCustom unless custom', () => {
    document.getElementById('clickValue').value = '0.5moa';
    const state = mod.currentState();
    expect(state.clickValue).toBe('0.5moa');
    expect(state.clickValueCustom).toBeUndefined();
  });
  test('includes clickValueCustom when custom is selected', () => {
    document.getElementById('clickValue').value = 'custom';
    document.getElementById('clickValueCustom').value = '0.3';
    const state = mod.currentState();
    expect(state.clickValue).toBe('custom');
    expect(state.clickValueCustom).toBe(0.3);
  });
  test('omits clickValueCustom when custom value is out of range', () => {
    document.getElementById('clickValue').value = 'custom';
    document.getElementById('clickValueCustom').value = '0';
    expect(mod.currentState().clickValueCustom).toBeUndefined();
  });
  test('omits click keys when the select is absent', () => {
    document.getElementById('clickValue').remove();
    expect(mod.currentState().clickValue).toBeUndefined();
  });
  test('init restores click settings from the share URL', () => {
    history.replaceState(null, '', '/?clickValue=custom&clickValueCustom=0.3');
    mod.init();
    expect(document.getElementById('clickValue').value).toBe('custom');
    expect(document.getElementById('clickValueCustom').value).toBe('0.3');
    expect(document.getElementById('clickValueCustom').style.display).toBe('');
    history.replaceState(null, '', '/');
  });
});

describe('syncUrl', () => {
  test('calls history.replaceState with new query string', () => {
    const spy = jest.spyOn(history, 'replaceState');
    mod.syncUrl();
    expect(spy).toHaveBeenCalledTimes(1);
    const url = spy.mock.calls[0][2];
    expect(url).toContain('zero=');
    spy.mockRestore();
  });
});

describe('copyLink', () => {
  test('clipboard.writeText success → toast "Link copied"', async () => {
    const toastEl = document.getElementById('toast');
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText }, configurable: true, writable: true
    });
    await mod.copyLink();
    expect(writeText).toHaveBeenCalled();
    expect(toastEl.textContent).toBe('Link copied');
    delete navigator.clipboard;
  });

  test('clipboard API missing → fallback toast', async () => {
    const toastEl = document.getElementById('toast');
    const origClip = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined, configurable: true, writable: true
    });
    await mod.copyLink();
    expect(toastEl.textContent).toContain("Couldn't copy");
    Object.defineProperty(navigator, 'clipboard', {
      value: origClip, configurable: true, writable: true
    });
  });

  test('clipboard.writeText rejects → fallback toast, no unhandled rejection', async () => {
    const toastEl = document.getElementById('toast');
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText }, configurable: true, writable: true
    });
    await expect(mod.copyLink()).resolves.toBeUndefined();
    expect(toastEl.textContent).toContain("Couldn't copy");
    delete navigator.clipboard;
  });
});

describe('init() with URL params (FE-1)', () => {
  test('URL bullet IDs override saved prefs when they match the catalog', () => {
    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(['223-rem-55gr']));
    history.replaceState(null, '', '/?b=308-win-168gr');
    mod.init();
    const { selectedIds } = mod._getState();
    expect(selectedIds.has('308-win-168gr')).toBe(true);
    expect(selectedIds.has('223-rem-55gr')).toBe(false);
    history.replaceState(null, '', '/');
  });

  test('URL bullet IDs fall back to prefs when none match the catalog', () => {
    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(['223-rem-55gr']));
    history.replaceState(null, '', '/?b=not-a-real-id');
    mod.init();
    const { selectedIds } = mod._getState();
    expect(selectedIds.has('223-rem-55gr')).toBe(true);
    history.replaceState(null, '', '/');
  });

  test('fromUrl.recognized → syncUrl called at end of init', () => {
    history.replaceState(null, '', '/?zero=200');
    const spy = jest.spyOn(history, 'replaceState');
    mod.init();
    // replaceState called at least once (the syncUrl at end of init)
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    history.replaceState(null, '', '/');
  });

  test('param input triggers syncUrl after savePrefs', () => {
    mod.init();
    const spy = jest.spyOn(history, 'replaceState');
    const input = document.getElementById('zeroRange');
    input.value = '300';
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test('copyLinkBtn click wired to copyLink in init', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText }, configurable: true, writable: true
    });
    mod.init();
    document.getElementById('copyLinkBtn').click();
    await Promise.resolve(); // flush microtasks
    expect(writeText).toHaveBeenCalled();
    delete navigator.clipboard;
  });

  test('toggleBullet calls syncUrl after savePrefs', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    const spy = jest.spyOn(history, 'replaceState');
    mod.toggleBullet('308-win-168gr');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test('init() ignores latitudeDeg and azimuthDeg in URL params (SEC-LAT-URL)', () => {
    history.replaceState(null, '', '/?latitudeDeg=45&azimuthDeg=90');
    mod.init();
    expect(document.getElementById('latitudeDeg').value).toBe('');
    expect(document.getElementById('azimuthDeg').value).toBe('0');
    history.replaceState(null, '', '/');
  });

  test('init() wires latitudeDeg and azimuthDeg inputs to syncUrl', () => {
    mod.init();
    const spy = jest.spyOn(history, 'replaceState');
    document.getElementById('latitudeDeg').value = '55';
    document.getElementById('latitudeDeg').dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// init() CLN-11: legacy custom-rounds migration on startup

describe('init() CLN-11: legacy custom-rounds migration', () => {
  test('migrates bv_customRounds and ballistics.customDragTable into unified custom bullets catalog on boot', () => {
    const { LEGACY_CUSTOM_ROUNDS_KEY, LEGACY_CUSTOM_DRAG_KEY } = require('../app/custom-bullets.js');
    const drag = [{ mach: 0.4, cd: 0.2 }, { mach: 1.0, cd: 0.4 }, { mach: 2.5, cd: 0.3 }];
    localStorage.setItem(LEGACY_CUSTOM_DRAG_KEY, JSON.stringify(drag));
    localStorage.setItem(LEGACY_CUSTOM_ROUNDS_KEY, JSON.stringify([
      { name: 'Legacy Boot Load', weightG: 11.34, mvMps: 792.48, bc: 0.505, diaMm: 7.823 },
    ]));

    mod.init();

    const { customRecords, bullets } = mod._getState();
    expect(customRecords).toHaveLength(1);
    expect(customRecords[0].name).toBe('Legacy Boot Load');
    expect(customRecords[0].customDragTable).toEqual(drag);
    expect(bullets.some(b => b.name === 'Legacy Boot Load')).toBe(true);
    expect(localStorage.getItem(LEGACY_CUSTOM_ROUNDS_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_CUSTOM_DRAG_KEY)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FE-3: Data table column sort integration in ballistics.js
// ─────────────────────────────────────────────────────────────────────────────
// Helper: minimal results fixture for table tests (2 rows, different rangeMeters)
function makeTableResults() {
  return [{
    bullet: { id: '308-win-168gr', name: '.308 Win 168gr', muzzleVelocityMps: 807,
              muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
    request: {},
    points: [
      { rangeMeters: 200, dropCm: -10, velocityMps: 700, energyJoules: 2800, windDriftCm: 3, timeOfFlightSec: 0.28 },
      { rangeMeters: 100, dropCm: -3,  velocityMps: 760, energyJoules: 3100, windDriftCm: 1, timeOfFlightSec: 0.13 },
    ],
    maxOrdinateCm: 5, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 800,
  }];
}

describe('UX-9: theme toggle', () => {
  test('initThemeToggle defaults to dark when no saved theme', () => {
    localStorage.removeItem('bv_theme');
    mod.initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  test('initThemeToggle restores saved light theme', () => {
    localStorage.setItem('bv_theme', 'light');
    mod.initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  test('initThemeToggle restores saved dark theme', () => {
    localStorage.setItem('bv_theme', 'dark');
    mod.initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  test('clicking toggle switches dark -> light and persists to localStorage', () => {
    localStorage.removeItem('bv_theme');
    mod.initThemeToggle();
    document.getElementById('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('bv_theme')).toBe('light');
  });

  test('clicking toggle switches light -> dark and persists to localStorage', () => {
    localStorage.setItem('bv_theme', 'light');
    mod.initThemeToggle();
    document.getElementById('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('bv_theme')).toBe('dark');
  });

  test('initThemeToggle does nothing when button is absent', () => {
    document.getElementById('themeToggle').remove();
    expect(() => mod.initThemeToggle()).not.toThrow();
    // docElement should still have data-theme set
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  test('localStorage failure during toggle is silently swallowed', () => {
    localStorage.removeItem('bv_theme');
    mod.initThemeToggle();
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });
    expect(() => document.getElementById('themeToggle').click()).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    jest.restoreAllMocks();
  });

  test('localStorage failure during init falls back to dark', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    mod.initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    jest.restoreAllMocks();
  });

  test('init() wires up the theme toggle button', () => {
    localStorage.removeItem('bv_theme');
    mod.init();
    document.getElementById('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  test('toggle click when data-theme attribute is absent defaults to dark -> light', () => {
    // Wire up the toggle without calling initThemeToggle so data-theme is not pre-set
    mod.initThemeToggle();
    document.documentElement.removeAttribute('data-theme');
    document.getElementById('themeToggle').click();
    // No attribute means current === null, || 'dark' fires, next = 'light'
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Sprint 12 — Track C (PERF-21, PERF-22, PERF-23)

describe('PERF-23: Debounced input persistence, unchanged-key skip & Chart.js warm-up/recovery', () => {
  test('rapid input events coalesce into a single savePrefs + syncUrl after 200 ms', () => {
    mod.init();
    const setSpy = jest.spyOn(Storage.prototype, 'setItem');
    const urlSpy = jest.spyOn(history, 'replaceState');
    const input  = document.getElementById('zeroRange');

    for (const v of ['110', '120', '130', '140', '150']) {
      input.value = v;
      input.dispatchEvent(new Event('input'));
    }
    expect(urlSpy).not.toHaveBeenCalled();

    jest.advanceTimersByTime(199);
    expect(urlSpy).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(urlSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('150');

    setSpy.mockRestore();
    urlSpy.mockRestore();
  });

  test('savePrefs skips localStorage.setItem for unchanged keys on repeat calls', () => {
    mod.init();
    const setSpy = jest.spyOn(Storage.prototype, 'setItem');
    const input = document.getElementById('zeroRange');
    input.value = '200';
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    const firstCount = setSpy.mock.calls.length;
    expect(firstCount).toBeGreaterThan(0);

    setSpy.mockClear();
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(setSpy).not.toHaveBeenCalled();

    // Changing one input writes only that key
    input.value = '250';
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith(PREF_KEYS.zero, '250');
    setSpy.mockRestore();
  });

  test('pagehide flushes pending debounced input persistence immediately', () => {
    mod.init();
    const input = document.getElementById('zeroRange');
    input.value = '275';
    input.dispatchEvent(new Event('input'));
    expect(localStorage.getItem(PREF_KEYS.zero)).toBeNull();

    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('275');
  });

  test('debounce utility cancel() suppresses pending invocation and flush() is a no-op when idle', () => {
    const fn = jest.fn();
    const d = mod.debounce(fn, 100);
    d.flush(); // idle no-op
    d.cancel(); // idle no-op
    d();
    d.cancel();
    jest.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();
  });

  test('runSimulation warms Chart.js before worker promise settles', async () => {
    const chartMock = require('chart.js');
    chartMock.Chart.register.mockClear();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    let resolveSim;
    simulateAsync.mockImplementationOnce(() => new Promise(r => { resolveSim = r; }));

    const simPromise = mod.runSimulation();
    // Flush microtasks so dynamic import resolves while simulateAsync is still pending
    await Promise.resolve();
    await Promise.resolve();
    expect(chartMock.Chart.register).toHaveBeenCalledTimes(1);

    resolveSim({
      bullet: mod.getBuiltInBullets()[0],
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0,
    });
    await simPromise;
    jest.runAllTimers();
  });

  test('renderResults shows error banner and still renders active Data Table when Chart.js fails to load', async () => {
    const chartMock = require('chart.js');
    chartMock.Chart.register.mockImplementationOnce(() => { throw new Error('offline chunk'); });
    document.getElementById('dataPanel').classList.add('active');
    const res = [{
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0,
    }];
    await mod.renderResults(res, { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the chart library");
    expect(document.querySelectorAll('#tableBody tr')).toHaveLength(1);
  });

  test('renderSweepCharts shows error banner and exits cleanly when Chart.js fails to load', async () => {
    const chartMock = require('chart.js');
    chartMock.Chart.register.mockImplementationOnce(() => { throw new Error('offline sweep'); });
    await mod.renderSweepCharts([], 'wind');
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the chart library");
    expect(MockChart).not.toHaveBeenCalled();
  });
});

describe('S26-7: sidebar reset, advanced groups, inline validation & info tips', () => {
  test('advanced <details> groups show active badges and auto-expand on URL/profile load', async () => {
    history.replaceState(null, '', '/?pressureHpa=990&includeEotvos=1&mvSens=1');
    mod.init();
    expect(document.getElementById('atmoAdvancedGroup').open).toBe(true);
    expect(document.getElementById('coriolisAdvancedGroup').open).toBe(true);
    expect(document.getElementById('atmoActiveBadge').hidden).toBe(false);
    expect(document.getElementById('coriolisActiveBadge').hidden).toBe(false);

    // Clearing all advanced values hides active badges again
    const pressEl = document.getElementById('pressureHpa');
    pressEl.value = '';
    pressEl.dispatchEvent(new Event('input'));
    const mvEl = document.getElementById('mvSens');
    mvEl.value = '0';
    mvEl.dispatchEvent(new Event('input'));
    document.getElementById('includeEotvos').checked = false;
    document.getElementById('includeEotvos').dispatchEvent(new Event('change'));
    expect(document.getElementById('atmoActiveBadge').hidden).toBe(true);
    expect(document.getElementById('coriolisActiveBadge').hidden).toBe(true);
  });

  test('#resetParamsBtn restores defaults, clears invalid/optional fields, and recomputes', async () => {
    mod.init();
    await mod.setUnitSystem('imperial', { persist: false });
    document.getElementById('zeroRange').value = '250';
    document.getElementById('zeroRange').setAttribute('aria-invalid', 'true');
    document.getElementById('pressureHpa').value = '29.5';
    document.getElementById('twistRate').value = '10';
    document.getElementById('dragModel').value = 'G7';
    document.getElementById('includeEotvos').checked = true;
    document.getElementById('autoComputeToggle').checked = true;

    document.getElementById('resetParamsBtn').click();
    expect(document.getElementById('zeroRange').value).toBe('109');
    expect(document.getElementById('zeroRange').hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById('pressureHpa').value).toBe('');
    expect(document.getElementById('twistRate').value).toBe('');
    expect(document.getElementById('dragModel').value).toBe('G1');
    expect(document.getElementById('includeEotvos').checked).toBe(false);
    expect(document.getElementById('atmoActiveBadge').hidden).toBe(true);
    expect(document.getElementById('coriolisActiveBadge').hidden).toBe(true);
    expect(document.getElementById('toast').textContent).toBe('Parameters reset to defaults');
    jest.runAllTimers();

    document.getElementById('autoComputeToggle').checked = false;
    document.getElementById('resetParamsBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Parameters reset to defaults');
  });

  test('pre-dispatch core validation flags offending field aria-invalid and clears on edit', async () => {
    mod.init();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    document.getElementById('zeroRange').value = '0';
    await mod.runSimulation();
    expect(document.getElementById('zeroRange').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('simulationError').textContent).toMatch(/Zero range/);

    // Fix zeroRange -> invalid maxRange < zeroRange
    document.getElementById('zeroRange').value = '600';
    document.getElementById('maxRange').value = '400';
    await mod.runSimulation();
    expect(document.getElementById('maxRange').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('simulationError').textContent).toMatch(/Max range must be greater/);

    // Invalid step and sightHeight
    document.getElementById('maxRange').value = '1000';
    document.getElementById('step').value = '0';
    await mod.runSimulation();
    expect(document.getElementById('step').getAttribute('aria-invalid')).toBe('true');

    document.getElementById('step').value = '25';
    document.getElementById('sightHeight').value = '0';
    await mod.runSimulation();
    expect(document.getElementById('sightHeight').getAttribute('aria-invalid')).toBe('true');

    // Editing clears aria-invalid
    document.getElementById('sightHeight').value = '38.1';
    document.getElementById('sightHeight').dispatchEvent(new Event('input'));
    expect(document.getElementById('sightHeight').hasAttribute('aria-invalid')).toBe(false);
  });

  test('.info-tip buttons toggle open/closed on click, outside click, and Escape', () => {
    mod.init();
    const [tip1, tip2] = document.querySelectorAll('.info-tip');
    tip1.click();
    expect(tip1.classList.contains('tip-open')).toBe(true);
    tip1.click();
    expect(tip1.classList.contains('tip-open')).toBe(false);
    tip1.click();
    tip2.click();
    expect(tip1.classList.contains('tip-open')).toBe(false);
    expect(tip2.classList.contains('tip-open')).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tip2.classList.contains('tip-open')).toBe(false);

    tip1.click();
    document.getElementById('copyLinkBtn').click();
    expect(tip1.classList.contains('tip-open')).toBe(false);
  });
});
