const {
  PREF_KEYS, PREF_DEFAULTS, DOM_ID_FOR_PREF,
  AUTO_COMPUTE_KEY, THEME_KEY,
  formatNumber, safeGetItem, safeSetItem, safeRemoveItem,
  loadAutoComputePref, saveAutoComputePref,
  escapeHtml, computeAdjustments, showToast, clearToastTimers, _setSimStatus, _setSimulationError,
  savePrefs, loadPrefs, updateToggleLabel, applyTheme, initThemeToggle,
  pushRecentCombo, loadRecentCombos,
} = require('../app/prefs.js');

function buildPrefsDOM() {
  document.body.innerHTML = `
    <input id="zeroRange"     value="100" />
    <input id="maxRange"      value="1000" />
    <input id="windSpeed"     value="16" />
    <select id="windDir"><option value="90" selected>E</option><option value="180">S</option></select>
    <input id="altitude"      value="0" />
    <input id="temperature"   value="15" />
    <input id="step"          value="25" />
    <input id="sightHeight"   value="38.1" />
    <input id="shootingAngle" value="0" />
    <select id="dragModel"><option value="G1" selected>G1</option><option value="G7">G7</option></select>
    <button id="themeToggle" aria-label="Switch to light mode">&#x1F319;</button>
    <div id="toast"></div>
    <div id="simStatus" aria-live="polite" aria-atomic="true" class="sr-only"></div>
    <div id="simulationError" hidden></div>
  `;
}

beforeEach(() => {
  jest.useFakeTimers();
  buildPrefsDOM();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.querySelector('meta[name="theme-color"]')?.remove();
  delete window.matchMedia;
  jest.restoreAllMocks();
});

afterEach(() => {
  document.head.querySelector('meta[name="theme-color"]')?.remove();
  delete window.matchMedia;
  jest.useRealTimers();
});

describe('prefs constants and formatting', () => {
  test('exports expected preference keys and defaults', () => {
    expect(PREF_KEYS.zero).toBe('bv_zero');
    expect(PREF_DEFAULTS.zero).toBe(100);
    expect(DOM_ID_FOR_PREF.zero).toBe('zeroRange');
    expect(AUTO_COMPUTE_KEY).toBe('ballistics_auto_compute');
    expect(THEME_KEY).toBe('bv_theme');
  });

  test('formatNumber formats integers with locale grouping', () => {
    expect(formatNumber(1000)).toBe(new Intl.NumberFormat().format(1000));
  });
});

describe('safe localStorage helpers & auto-compute preference', () => {
  test('safeGetItem / safeSetItem / safeRemoveItem succeed normally', () => {
    expect(safeSetItem('k', 'v')).toBe(true);
    expect(safeGetItem('k')).toBe('v');
    expect(safeRemoveItem('k')).toBe(true);
    expect(safeGetItem('k', 'fallback')).toBeNull();
  });

  test('safe helpers swallow storage errors and return safe fallbacks', () => {
    const origLS = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('blocked', 'SecurityError'); },
    });
    try {
      expect(safeGetItem('k', 'def')).toBe('def');
      expect(safeGetItem('k')).toBeNull();
      expect(safeSetItem('k', 'v')).toBe(false);
      expect(safeRemoveItem('k')).toBe(false);
      expect(loadAutoComputePref()).toBe(true);
      expect(saveAutoComputePref(false)).toBe(false);
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: origLS });
    }
  });

  test('loadAutoComputePref and saveAutoComputePref persist boolean flag', () => {
    expect(loadAutoComputePref()).toBe(true);
    expect(saveAutoComputePref(false)).toBe(true);
    expect(localStorage.getItem(AUTO_COMPUTE_KEY)).toBe('false');
    expect(loadAutoComputePref()).toBe(false);
    expect(saveAutoComputePref(true)).toBe(true);
    expect(loadAutoComputePref()).toBe(true);
  });
});

describe('escapeHtml and computeAdjustments', () => {
  test('escapeHtml escapes HTML meta-characters', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  test('computeAdjustments covers zero range, zero drop, negative drop, positive drop', () => {
    expect(computeAdjustments(-50, 0)).toEqual({ moa: 0, mrad: 0 });
    expect(computeAdjustments(0, 500)).toEqual({ moa: 0, mrad: 0 });
    const pos = computeAdjustments(-30, 500);
    expect(pos.moa).toBeGreaterThan(0);
    expect(pos.mrad).toBeGreaterThan(0);
    const neg = computeAdjustments(5, 50);
    expect(neg.moa).toBeLessThan(0);
    expect(neg.mrad).toBeLessThan(0);
  });
});

describe('DOM feedback helpers (showToast, _setSimStatus, _setSimulationError)', () => {
  test('showToast displays and hides toast message after timers', () => {
    showToast('Saved');
    const el = document.getElementById('toast');
    expect(el.textContent).toBe('Saved');
    expect(el.classList.contains('toast-visible')).toBe(true);
    expect(el.style.display).toBe('block');

    jest.advanceTimersByTime(3000);
    expect(el.classList.contains('toast-visible')).toBe(false);
    jest.advanceTimersByTime(300);
    expect(el.style.display).toBe('none');
  });

  test('rapid consecutive showToast calls reset prior timers cleanly', () => {
    const el = document.getElementById('toast');
    showToast('First');
    jest.advanceTimersByTime(2000);
    showToast('Second');
    jest.advanceTimersByTime(2000);
    // Still visible at t=4000ms (2000ms after Second)
    expect(el.textContent).toBe('Second');
    expect(el.classList.contains('toast-visible')).toBe(true);
    expect(el.style.display).toBe('block');

    // Interrupt during 300ms fade-out window cancels _toastHideTimer cleanly
    jest.advanceTimersByTime(1100);
    expect(el.classList.contains('toast-visible')).toBe(false);
    showToast('Third');
    jest.advanceTimersByTime(250);
    expect(el.textContent).toBe('Third');
    expect(el.classList.contains('toast-visible')).toBe(true);
    expect(el.style.display).toBe('block');

    clearToastTimers();
  });

  test('_setSimStatus sets status text and _setSimulationError toggles banner', () => {
    _setSimStatus('Computing…');
    expect(document.getElementById('simStatus').textContent).toBe('Computing…');

    _setSimulationError('Bad input');
    const errEl = document.getElementById('simulationError');
    expect(errEl.textContent).toBe('Bad input');
    expect(errEl.hasAttribute('hidden')).toBe(false);

    _setSimulationError(null);
    expect(errEl.hasAttribute('hidden')).toBe(true);
    expect(errEl.textContent).toBe('');
  });
});

describe('savePrefs & loadPrefs', () => {
  test('savePrefs writes defaults with no arguments and caches unchanged keys when Map provided', () => {
    savePrefs();
    expect(JSON.parse(localStorage.getItem(PREF_KEYS.selectedIds))).toEqual([]);
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('100');

    const cache = new Map();
    const setSpy = jest.spyOn(Storage.prototype, 'setItem');
    savePrefs(new Set(['308-win-168gr']), cache);
    const firstWrites = setSpy.mock.calls.length;
    expect(firstWrites).toBeGreaterThan(0);

    setSpy.mockClear();
    savePrefs(new Set(['308-win-168gr']), cache);
    expect(setSpy).not.toHaveBeenCalled();

    document.getElementById('zeroRange').value = '250';
    savePrefs(new Set(['308-win-168gr']), cache);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith(PREF_KEYS.zero, '250');

    // Absent DOM inputs fall back to PREF_DEFAULTS strings
    ['zeroRange','maxRange','windSpeed','windDir','altitude','temperature','step','sightHeight','shootingAngle','dragModel']
      .forEach(id => document.getElementById(id)?.remove());
    savePrefs(new Set());
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('100');
    expect(localStorage.getItem(PREF_KEYS.dragModel)).toBe('G1');
  });

  test('savePrefs converts Imperial display inputs back to canonical Metric', () => {
    document.getElementById('zeroRange').value = '100';
    document.getElementById('temperature').value = '68';
    savePrefs(new Set(['308-win-168gr']), null, 'imperial');
    expect(localStorage.getItem(PREF_KEYS.zero)).toBe('91.44');
    expect(localStorage.getItem(PREF_KEYS.temp)).toBe('20');
  });

  test('savePrefs logs warning when localStorage throws', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => savePrefs(new Set(['a']))).not.toThrow();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('localStorage'), expect.any(Error));
  });

  test('loadPrefs parses stored prefs, ignores corrupt JSON/non-array, and handles storage error', () => {
    expect(loadPrefs()).toEqual(PREF_DEFAULTS);

    localStorage.setItem(PREF_KEYS.selectedIds, '{bad');
    expect(loadPrefs().selectedIds).toBeNull();

    localStorage.setItem(PREF_KEYS.selectedIds, '"str"');
    expect(loadPrefs().selectedIds).toBeNull();

    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(['223-rem-55gr']));
    localStorage.setItem(PREF_KEYS.zero, '300');
    localStorage.setItem(PREF_KEYS.dragModel, 'G7');
    const loaded = loadPrefs();
    expect(loaded.selectedIds).toEqual(['223-rem-55gr']);
    expect(loaded.zero).toBe(300);
    expect(loaded.dragModel).toBe('G7');

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('disabled');
    });
    expect(loadPrefs()).toEqual(PREF_DEFAULTS);
    expect(warnSpy).toHaveBeenCalled();
  });
});

describe('theme helpers (updateToggleLabel, applyTheme, initThemeToggle)', () => {
  test('updateToggleLabel handles missing button and dark/light modes', () => {
    updateToggleLabel('light');
    const btn = document.getElementById('themeToggle');
    expect(btn.getAttribute('aria-label')).toBe('Switch to dark mode');
    expect(btn.textContent).toBe('☀️');

    updateToggleLabel('dark');
    expect(btn.getAttribute('aria-label')).toBe('Switch to light mode');

    btn.remove();
    expect(() => updateToggleLabel('dark')).not.toThrow();
  });

  test('applyTheme sets data-theme, updates theme-color meta when present, and invokes optional callback', () => {
    const cb = jest.fn();
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#00d4ff');
    document.head.appendChild(meta);

    applyTheme('light');
    expect(meta.getAttribute('content')).toBe('#e2e8f0');

    applyTheme('dark', cb);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(meta.getAttribute('content')).toBe('#00d4ff');
    expect(cb).toHaveBeenCalledWith('dark');
  });

  test('initThemeToggle honors prefers-color-scheme: light when bv_theme is unset', () => {
    window.matchMedia = jest.fn(() => ({ matches: true }));
    initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    localStorage.setItem(THEME_KEY, 'dark');
    initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    localStorage.removeItem(THEME_KEY);
    window.matchMedia = jest.fn(() => ({ matches: false }));
    initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  test('initThemeToggle restores saved theme, handles click with AbortSignal, and handles absent button', () => {
    localStorage.setItem(THEME_KEY, 'light');
    const onTheme = jest.fn();
    const ac = new AbortController();
    initThemeToggle(onTheme, { signal: ac.signal });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    document.getElementById('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(onTheme).toHaveBeenCalledWith('dark');

    // Aborted controller removes listener
    ac.abort();
    document.getElementById('themeToggle').click();
    expect(onTheme).toHaveBeenCalledTimes(1);

    // Default arguments, absent THEME_KEY fallback to 'dark', & absent data-theme attribute fallback
    localStorage.removeItem(THEME_KEY);
    initThemeToggle();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    document.documentElement.removeAttribute('data-theme');
    document.getElementById('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    // Missing #themeToggle does not throw
    document.getElementById('themeToggle').remove();
    expect(() => initThemeToggle()).not.toThrow();
  });
});

describe('pushRecentCombo and loadRecentCombos', () => {
  const makeMap = (...entries) => new Map(entries.map(([id, name]) => [id, { id, name }]));

  test('loadRecentCombos returns [] when key absent', () => {
    expect(loadRecentCombos()).toEqual([]);
  });

  test('loadRecentCombos returns [] when JSON is invalid', () => {
    localStorage.setItem('bv_recentCombos', '{bad');
    expect(loadRecentCombos()).toEqual([]);
  });

  test('loadRecentCombos returns [] when value is not an array', () => {
    localStorage.setItem('bv_recentCombos', '"string"');
    expect(loadRecentCombos()).toEqual([]);
  });

  test('loadRecentCombos silently drops malformed entries but keeps valid siblings', () => {
    const data = [
      { ids: ['a'], names: ['Alpha'] },
      { ids: ['b'], names: ['B', 'extra'] },
      { ids: [], names: [] },
      null,
      { ids: ['c', 'd', 'e', 'f', 'g'], names: ['C', 'D', 'E', 'F', 'G'] },
      { ids: ['c', 'd', 'e', 'f', 'g', 'h'], names: ['C', 'D', 'E', 'F', 'G', 'H'] },
      { ids: [1, 2], names: ['A', 'B'] },
    ];
    localStorage.setItem('bv_recentCombos', JSON.stringify(data));
    const result = loadRecentCombos();
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ ids: ['a'], names: ['Alpha'] });
    expect(result[1]).toEqual({ ids: ['c', 'd', 'e', 'f', 'g'], names: ['C', 'D', 'E', 'F', 'G'] });
  });

  test('loadRecentCombos rejects entries with more than 5 IDs', () => {
    localStorage.setItem('bv_recentCombos', JSON.stringify([
      { ids: ['a', 'b', 'c', 'd', 'e', 'f'], names: ['A', 'B', 'C', 'D', 'E', 'F'] },
    ]));
    expect(loadRecentCombos()).toEqual([]);
  });

  test('pushRecentCombo writes a new entry with names from bulletMap', () => {
    pushRecentCombo(['a', 'b'], makeMap(['a', 'Alpha'], ['b', 'Bravo']));
    const result = loadRecentCombos();
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ ids: ['a', 'b'], names: ['Alpha', 'Bravo'] });
  });

  test('pushRecentCombo uses id as fallback name when bullet not in map', () => {
    pushRecentCombo(['unknown'], new Map());
    expect(loadRecentCombos()[0]).toEqual({ ids: ['unknown'], names: ['unknown'] });
  });

  test('pushRecentCombo deduplicates — same combo in different order promotes to top', () => {
    const map = makeMap(['a', 'Alpha'], ['b', 'Bravo'], ['c', 'Charlie']);
    pushRecentCombo(['a', 'b'], map);
    pushRecentCombo(['c'], map);
    pushRecentCombo(['b', 'a'], map);
    const result = loadRecentCombos();
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ ids: ['b', 'a'], names: ['Bravo', 'Alpha'] });
    expect(result[1]).toEqual({ ids: ['c'], names: ['Charlie'] });
  });

  test('pushRecentCombo caps at 10 entries, dropping the oldest', () => {
    const map = new Map();
    for (let i = 0; i < 11; i++) {
      map.set(`id${i}`, { name: `Name${i}` });
      pushRecentCombo([`id${i}`], map);
    }
    const result = loadRecentCombos();
    expect(result).toHaveLength(10);
    expect(result[0]).toEqual({ ids: ['id10'], names: ['Name10'] });
    expect(result[9]).toEqual({ ids: ['id1'], names: ['Name1'] });
  });

  test('pushRecentCombo handles localStorage unavailable without throwing', () => {
    const origLS = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('blocked', 'SecurityError'); },
    });
    try {
      expect(() => pushRecentCombo(['a'], makeMap(['a', 'A']))).not.toThrow();
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: origLS });
    }
  });
});

// ── Merged from clicks.test.js ────────────────────────────────────────────────

describe('clicks', () => {
  const {
    toClicks, clickValueToMoa, clickLabel, formatElevClicks, formatWindClicks,
    syncClickCustomVisibility, readClickValue, MOA_PER_MRAD, CLICK_PRESETS, CLICK_VALUE_IDS,
  } = require('../app/clicks.js');
  const { saveProfile, loadProfiles } = require('../app/profiles.js');

  describe('toClicks', () => {
    test('positive input rounds to nearest click', () => {
      expect(toClicks(3.4, 0.25)).toBe(14);
      expect(toClicks(10, 1)).toBe(10);
    });
    test('negative input', () => {
      expect(toClicks(-3.4, 0.25)).toBe(-14);
    });
    test('zero result is +0, not -0', () => {
      expect(Object.is(toClicks(-0.05, 0.25), 0)).toBe(true);
      expect(toClicks(0, 0.25)).toBe(0);
    });
    test('non-positive or missing clickMOA throws', () => {
      expect(() => toClicks(1, 0)).toThrow('clickMOA must be positive');
      expect(() => toClicks(1, -0.25)).toThrow();
      expect(() => toClicks(1)).toThrow();
      expect(() => toClicks(1, NaN)).toThrow();
    });
    test('boundary: 3.37 MOA at ¼ MOA is 13 clicks, not 14 from premature rounding', () => {
      // 3.37 / 0.25 = 13.48 → Math.round → 13 (correct with unrounded angle)
      expect(toClicks(3.37, 0.25)).toBe(13);
      // 3.37 → 3.4 (rounded to 1 decimal) → 3.4 / 0.25 = 13.6 → Math.round → 14 (double-rounding error)
      expect(toClicks(Math.round(3.37 * 10) / 10, 0.25)).toBe(14);
    });
  });

  describe('MRAD → MOA conversion', () => {
    test('constant and presets', () => {
      expect(MOA_PER_MRAD).toBe(3.43775);
      expect(CLICK_PRESETS['0.1mrad'].moa).toBeCloseTo(0.343775, 6);
      expect(clickValueToMoa('0.05mrad')).toBeCloseTo(0.1718875, 7);
      expect(clickValueToMoa('0.5moa')).toBe(0.5);
    });
    test('custom, invalid custom and unknown ids fall back sensibly', () => {
      expect(clickValueToMoa('custom', 0.3)).toBe(0.3);
      expect(clickValueToMoa('custom', 0)).toBe(0.25);
      expect(clickValueToMoa('custom', NaN)).toBe(0.25);
      expect(clickValueToMoa('bogus')).toBe(0.25);
      expect(CLICK_VALUE_IDS).toContain('custom');
    });
    test('labels', () => {
      expect(clickLabel('0.25moa')).toBe('¼ MOA');
      expect(clickLabel('custom', 0.3)).toBe('0.3 MOA (custom)');
      expect(clickLabel('bogus')).toBe('¼ MOA');
    });
  });

  describe('formatted click strings', () => {
    test('elevation', () => {
      expect(formatElevClicks(12)).toBe('+12 U');
      expect(formatElevClicks(-3)).toBe('3 D');
      expect(formatElevClicks(0)).toBe('0');
    });
    test('windage', () => {
      expect(formatWindClicks(4)).toBe('4 R');
      expect(formatWindClicks(-2)).toBe('2 L');
      expect(formatWindClicks(0)).toBe('0');
    });
    test('windage with decimal places keeps them and leaves zero without a letter', () => {
      expect(formatWindClicks(3, 1)).toBe('3.0 R');
      expect(formatWindClicks(-2.9, 1)).toBe('2.9 L');
      expect(formatWindClicks(0, 1)).toBe('0.0');
      expect(formatWindClicks(-0, 1)).toBe('0.0');
    });
  });

  describe('DOM helpers', () => {
    beforeEach(() => {
      document.body.innerHTML = '<select id="clickValue"><option value="0.25moa">a</option><option value="custom">c</option></select><input id="clickValueCustom" value="0.4">';
    });
    test('custom input visibility follows selection', () => {
      const sel = document.getElementById('clickValue');
      const custom = document.getElementById('clickValueCustom');
      sel.value = 'custom';
      syncClickCustomVisibility();
      expect(custom.style.display).toBe('');
      sel.value = '0.25moa';
      syncClickCustomVisibility();
      expect(custom.style.display).toBe('none');
    });
    test('syncClickCustomVisibility tolerates missing elements', () => {
      document.body.innerHTML = '';
      expect(() => syncClickCustomVisibility()).not.toThrow();
    });
    test('readClickValue', () => {
      expect(readClickValue()).toEqual({ id: '0.25moa', moa: 0.25, label: '¼ MOA' });
      document.getElementById('clickValue').value = 'custom';
      expect(readClickValue()).toEqual({ id: 'custom', moa: 0.4, label: '0.4 MOA (custom)' });
      document.getElementById('clickValueCustom').value = '';
      expect(readClickValue().moa).toBe(0.25);
    });
    test('readClickValue falls back to defaults with no DOM', () => {
      document.body.innerHTML = '';
      expect(readClickValue()).toEqual({ id: '0.25moa', moa: 0.25, label: '¼ MOA' });
    });
  });

  describe('pref round-trip', () => {
    beforeEach(() => {
      localStorage.clear();
      document.body.innerHTML = '<select id="clickValue"><option value="0.25moa">a</option><option value="0.5moa">b</option></select><input id="clickValueCustom" value="0.25">';
    });
    test('keys and defaults', () => {
      expect(PREF_KEYS.clickValue).toBe('bv_clickValue');
      expect(PREF_KEYS.clickValueCustom).toBe('bv_clickValueCustom');
      expect(PREF_DEFAULTS.clickValue).toBe('0.25moa');
      expect(PREF_DEFAULTS.clickValueCustom).toBe(0.25);
      expect(DOM_ID_FOR_PREF.clickValue).toBe('clickValue');
    });
    test('save then load', () => {
      expect(loadPrefs().clickValue).toBe('0.25moa');
      document.getElementById('clickValue').value = '0.5moa';
      document.getElementById('clickValueCustom').value = '0.3';
      savePrefs();
      const p = loadPrefs();
      expect(p.clickValue).toBe('0.5moa');
      expect(p.clickValueCustom).toBe(0.3);
    });
  });

  describe('profile validation', () => {
    const base = {
      bulletIds: ['a'], dragModel: 'G1', zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    beforeEach(() => localStorage.clear());
    test('click fields saved and reloaded', () => {
      expect(saveProfile('p', { ...base, clickValue: 'custom', clickValueCustom: 0.3 }).ok).toBe(true);
      const params = loadProfiles()[0].params;
      expect(params.clickValue).toBe('custom');
      expect(params.clickValueCustom).toBe(0.3);
    });
    test('unknown click value or out-of-range custom is rejected', () => {
      expect(saveProfile('p', { ...base, clickValue: '2moa' }).ok).toBe(false);
      expect(saveProfile('p', { ...base, clickValue: 'custom', clickValueCustom: 0 }).ok).toBe(false);
    });
  });
});
