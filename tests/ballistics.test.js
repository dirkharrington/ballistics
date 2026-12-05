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
describe('computeClientSide', () => {
  const mockBullets = [
    { id: 'a', name: 'A', ballisticCoefficient: 0.475, bulletWeightGrams: 10.89, muzzleVelocityMps: 807 },
    { id: 'b', name: 'B', ballisticCoefficient: 0.243, bulletWeightGrams: 3.56,  muzzleVelocityMps: 987 }
  ];
  const req = {
    bulletIds: ['a', 'b'],
    zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
    windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15
  };

  beforeEach(() => mod._setBullets(mockBullets));

  test('returns results for all valid bullet IDs', async () => {
    const results = await mod.computeClientSide(req);
    expect(results).toHaveLength(2);
  });

  test('filters out unknown bullet IDs', async () => {
    const results = await mod.computeClientSide({ ...req, bulletIds: ['a', 'unknown'] });
    expect(results).toHaveLength(1);
    expect(results[0].bullet.id).toBe('a');
  });

  test('applies MV temperature sensitivity to the bullet passed to the engine', async () => {
    await mod.computeClientSide({ ...req, bulletIds: ['a'], mvSensMps: 1, temperatureC: 25 });
    const passed = simulateAsync.mock.calls[0][0];
    expect(passed.muzzleVelocityMps).toBe(817);
    expect(passed.nominalMuzzleVelocityMps).toBe(807);
  });

  test('leaves bullet untouched when sensitivity is absent', async () => {
    await mod.computeClientSide({ ...req, bulletIds: ['a'] });
    expect(simulateAsync.mock.calls[0][0].muzzleVelocityMps).toBe(807);
  });

  test('returns empty array for all unknown IDs', async () => {
    const results = await mod.computeClientSide({ ...req, bulletIds: ['x', 'y'] });
    expect(results).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// renderBulletList

describe('renderResults', () => {
  const results = [
    {
      bullet: {
        id: '308-win-168gr', name: '.308 Win 168gr BTHP',
        muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
        ballisticCoefficient: 0.475, bulletWeightGrams: 10.89
      },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,   velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
        { rangeMeters: 91, dropCm: 0,   velocityMps: 750, energyJoules: 3000, windDriftCm: 0, timeOfFlightSec: 0.12 },
        { rangeMeters: 457, dropCm: -107, velocityMps: 550, energyJoules: 1639, windDriftCm: 0, timeOfFlightSec: 0.65 }
      ],
      maxOrdinateCm: 8.1, maxOrdinateRangeMeters: 68, supersonicLimitMeters: 823
    }
  ];

  const req = { zeroRangeMeters: 100, windSpeedKph: 16 };

  test('hides empty state and shows results container', async () => {
    await mod.renderResults(results, req);
    expect(document.getElementById('emptyState').style.display).toBe('none');
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });

  test('creates 5 Chart instances (4 trajectory + 1 adjustment)', async () => {
    await mod.renderResults(results, req);
    expect(MockChart).toHaveBeenCalledTimes(5);
  });

  test('destroys existing charts before rendering new ones', async () => {
    const fakeChart = { destroy: jest.fn() };
    _setCharts({ old: fakeChart });
    await mod.renderResults(results, req);
    expect(fakeChart.destroy).toHaveBeenCalled();
  });

  test('renders stats grid with bullet info', async () => {
    await mod.renderResults(results, req);
    expect(document.getElementById('chartContainer').innerHTML).toContain('.308 Win 168gr BTHP');
    expect(document.getElementById('chartContainer').innerHTML).toContain('807');
  });

  test('renders table rows when Data Table tab is activated', async () => {
    await mod.renderResults(results, req);
    mod.switchTab('data', document.getElementById('tab-data'));
    const rows = document.querySelectorAll('#tableBody tr');
    expect(rows.length).toBe(3);
  });

  test('handles result with bullet having unknown color ID (fallback)', async () => {
    const unknownResult = [{
      bullet: {
        id: 'unknown-bullet', name: 'Unknown',
        muzzleVelocityMps: 610, muzzleEnergyJoules: 1356,
        ballisticCoefficient: 0.3, bulletWeightGrams: 6.5
      },
      request: {},
      points: [
        { rangeMeters: 0, dropCm: 0, velocityMps: 2000, energyJoules: 1356, windDriftCm: 0, timeOfFlightSec: 0 }
      ],
      maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0
    }];
    await mod.renderResults(unknownResult, req);
  });

  test('XSS payload in bullet name is escaped in stat card', async () => {
    const xssResult = [{
      bullet: {
        id: '308-win-168gr', name: '<img src=x onerror=alert(1)>',
        muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
        ballisticCoefficient: 0.475, bulletWeightGrams: 10.89
      },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 8.1, maxOrdinateRangeMeters: 68, supersonicLimitMeters: 823
    }];
    await mod.renderResults(xssResult, req);
    const html = document.getElementById('chartContainer').innerHTML;
    // Unescaped <img would be injected as a real element; escaped form is safe text
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  test('non-numeric API field in stat card renders as NaN not as HTML', async () => {
    const badResult = [{
      bullet: {
        id: '308-win-168gr', name: 'Safe Name',
        muzzleVelocityMps: '<b>fast</b>', muzzleEnergyJoules: 3552,
        ballisticCoefficient: 0.475, bulletWeightGrams: 10.89
      },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 8.1, maxOrdinateRangeMeters: 68, supersonicLimitMeters: 823
    }];
    await mod.renderResults(badResult, req);
    const html = document.getElementById('chartContainer').innerHTML;
    expect(html).not.toContain('<b>fast</b>');
    expect(html).toContain('NaN');
  });

  test('unknown color ID gets fallback color in stat card', async () => {
    const customResult = [{
      bullet: {
        id: 'custom', name: 'Custom Load',
        muzzleVelocityMps: 850, muzzleEnergyJoules: 3200,
        ballisticCoefficient: 0.45, bulletWeightGrams: 9.0
      },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 850, energyJoules: 3200, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 5.0, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 900
    }];
    await mod.renderResults(customResult, req);
    const html = document.getElementById('chartContainer').innerHTML;
    expect(html).toContain('#4ADE80');
    expect(html).not.toContain('undefined');
  });

  test('renderStatCards silently skips results missing bullet property', async () => {
    const mixedResults = [
      { points: [], maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0 },
      {
        bullet: { id: '308-win-168gr', name: '.308 Win 168gr BTHP',
                  muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
                  ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
        request: {},
        points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
        maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
      }
    ];
    await mod.renderResults(mixedResults, req);
    expect(document.getElementById('chartContainer').innerHTML).toContain('.308 Win 168gr BTHP');
  });

  test('renderResults adds Coriolis drift dataset when coriolisDeflectionCm is nonzero', async () => {
    const corResults = [{
      bullet: { id: '308-win-168gr', name: '.308 Win',
                muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
                ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        // first point has no coriolisDeflectionCm → exercises the ?? 0 fallback
        { rangeMeters: 0,   dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -3, velocityMps: 760, energyJoules: 3100, windDriftCm: 0, timeOfFlightSec: 0.13, coriolisDeflectionCm: 1.2 },
      ],
      maxOrdinateCm: 3, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 823,
    }];
    await mod.renderResults(corResults, req);
    // The Coriolis drift series should have been added to the drift chart
    const driftCall = MockChart.mock.calls.find(args => {
      const ds = args[1]?.data?.datasets ?? [];
      return ds.some(d => d.label && d.label.includes('coriolis'));
    });
    expect(driftCall).toBeDefined();
  });

  test('Coriolis dataset falls back to #4ADE80 color for unknown bullet ID (line 891 || branch)', async () => {
    const corResults = [{
      bullet: { id: 'unknown-custom-bullet', name: 'Custom',
                muzzleVelocityMps: 800, muzzleEnergyJoules: 3000,
                ballisticCoefficient: 0.4, bulletWeightGrams: 9.5 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,  velocityMps: 800, energyJoules: 3000, windDriftCm: 0, timeOfFlightSec: 0,    coriolisDeflectionCm: 0.8 },
        { rangeMeters: 100, dropCm: -3, velocityMps: 760, energyJoules: 2800, windDriftCm: 0, timeOfFlightSec: 0.13, coriolisDeflectionCm: 1.1 },
      ],
      maxOrdinateCm: 3, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 820,
    }];
    await mod.renderResults(corResults, req);
    const driftCall = MockChart.mock.calls.find(args => {
      const ds = args[1]?.data?.datasets ?? [];
      return ds.some(d => d.label && d.label.includes('coriolis'));
    });
    expect(driftCall).toBeDefined();
    const corDs = driftCall[1].data.datasets.find(d => d.label.includes('coriolis'));
    expect(corDs.borderColor).toBe('#4ADE80');
  });
});

describe('renderResults does not write recent combos history', () => {
  const results = [{
    bullet: { id: '308-win-168gr', name: '.308 Win 168gr BTHP',
              muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
              ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
    request: {},
    points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
    maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823,
  }];

  test('calling renderResults directly (import/unit-toggle path) does not write bv_recentCombos', async () => {
    localStorage.removeItem('bv_recentCombos');
    await mod.renderResults(results, {});
    expect(localStorage.getItem('bv_recentCombos')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// runSimulation

describe('runSimulation', () => {
  const mockApiResults = [
    {
      bullet: {
        id: '308-win-168gr', name: '.308 Win 168gr BTHP',
        muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
        ballisticCoefficient: 0.475, bulletWeightGrams: 10.89
      },
      request: {},
      points: [
        { rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }
      ],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }
  ];

  test('returns early without calling compute when no bullets selected', () => {
    mod._setSelectedIds(new Set());
    mod.runSimulation();
    expect(simulateAsync).not.toHaveBeenCalled();
  });

  test('calls computeClientSide and renders results', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });

  test('shows simulation error when computeClientSide throws TrajectoryInputError', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    const { TrajectoryInputError } = require('../app/physics/engine.ts');
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too large'));

    await mod.runSimulation();

    expect(document.getElementById('simulationError').hasAttribute('hidden')).toBe(false);
  });

  test('sets sim status after successful simulation', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    expect(document.getElementById('simStatus').textContent).toMatch(/Trajectories ready/);
  });

  test('writes bv_recentCombos after successful simulation', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    const raw = localStorage.getItem('bv_recentCombos');
    expect(raw).not.toBeNull();
    const combos = JSON.parse(raw);
    expect(Array.isArray(combos)).toBe(true);
    expect(combos[0].ids).toContain('308-win-168gr');
  });

  test('outer catch logs error when simulateAsync rejects with non-input error', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    simulateAsync.mockRejectedValueOnce(new Error('physics exploded'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await mod.runSimulation();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test('reads parameters from DOM inputs', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    document.getElementById('zeroRange').value   = '200';
    document.getElementById('maxRange').value    = '800';
    document.getElementById('windSpeed').value   = '15';
    document.getElementById('windDir').value     = '180';
    document.getElementById('altitude').value    = '3000';
    document.getElementById('temperature').value = '20';
    document.getElementById('step').value        = '50';

    await mod.runSimulation();
    jest.runAllTimers();

    const req = mod._getState().lastResults[0]?.request ?? mod._getState().lastResults[0]?.req;
    // Verify results were rendered (parameters accepted)
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// runSimulation input validation

describe('runSimulation — MV sensitivity (S23-1)', () => {
  beforeEach(() => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
  });

  test('invalid sensitivity shows inline error and does not compute', () => {
    document.getElementById('mvSens').value = '9';
    mod.runSimulation();
    expect(document.getElementById('mvSens-error').textContent).toMatch(/between/);
    expect(simulateAsync).not.toHaveBeenCalled();
  });

  test('valid sensitivity clears the error and reaches the engine as m/s/°C', async () => {
    document.getElementById('mvSens').value = '9';
    mod.runSimulation();
    document.getElementById('mvSens').value = '1.5';
    await mod.runSimulation();
    expect(document.getElementById('mvSens-error').textContent).toBe('');
    expect(simulateAsync.mock.calls[0][1].mvSensMps).toBe(1.5);
  });

  test('zero / empty sensitivity sends 0', async () => {
    document.getElementById('mvSens').value = '';
    await mod.runSimulation();
    expect(simulateAsync.mock.calls[0][1].mvSensMps).toBe(0);
  });
});

describe('runSimulation — input validation', () => {
  test('shows error and returns early when latitudeDeg is out of range', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    document.getElementById('latitudeDeg').value = '95';
    document.getElementById('azimuthDeg').value  = '';
    mod.runSimulation();
    const err = document.getElementById('simulationError');
    expect(err.hasAttribute('hidden')).toBe(false);
    expect(err.textContent).toMatch(/latitude/i);
    document.getElementById('latitudeDeg').value = '';
  });

  test('shows error and returns early when azimuthDeg is out of range', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    document.getElementById('latitudeDeg').value = '';
    document.getElementById('azimuthDeg').value  = '400';
    mod.runSimulation();
    const err = document.getElementById('simulationError');
    expect(err.hasAttribute('hidden')).toBe(false);
    expect(err.textContent).toMatch(/azimuth/i);
    document.getElementById('azimuthDeg').value = '';
  });

  test('second runSimulation clears previously displayed error banner', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    // First call: invalid input sets error
    document.getElementById('latitudeDeg').value = '95';
    mod.runSimulation();
    expect(document.getElementById('simulationError').hasAttribute('hidden')).toBe(false);

    // Second call: valid input clears error
    document.getElementById('latitudeDeg').value = '';
    mod.runSimulation();
    expect(document.getElementById('simulationError').hasAttribute('hidden')).toBe(true);
  });
});


// ─────────────────────────────────────────────────────────────────────────────
// ACC-2: aria-live simulation lifecycle announcements

describe('ACC-2: runSimulation aria-live announcements', () => {
  test('announces "Computing trajectories…" when simulation starts', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    const promise = mod.runSimulation();
    expect(document.getElementById('simStatus').textContent).toBe('Computing trajectories…');
    await promise;
    jest.runAllTimers();
  });

  test('announces trajectories ready with result count on success', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    expect(document.getElementById('simStatus').textContent).toMatch(/Trajectories ready\. 1 result computed\./);
  });

  test('uses plural "results" when multiple trajectories computed', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr', '3006-150gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    const text = document.getElementById('simStatus').textContent;
    expect(text).toMatch(/Trajectories ready\. \d+ results computed\./);
  });

  test('announces simulation failure on TrajectoryInputError', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    const { TrajectoryInputError } = require('../app/physics/engine.ts');
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too large'));

    await mod.runSimulation();

    const text = document.getElementById('simStatus').textContent;
    expect(text).toMatch(/^Simulation failed: /);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// init

describe('sight height parameter', () => {
  const baseBullet = mod.getBuiltInBullets()[0];
  const baseReq = {
    zeroRangeMeters: 100, maxRangeMeters: 300, stepMeters: 100,
    windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15
  };

  test('simulate uses default 38.1 mm when sightHeightMm is absent', () => {
    const r1 = simulate(baseBullet, { ...baseReq });
    const r2 = simulate(baseBullet, { ...baseReq, sightHeightMm: 38.1 });
    // Explicit 38.1 should match the default
    expect(r1.points[1].dropCm).toBeCloseTo(r2.points[1].dropCm, 1);
  });

  test('higher sight height: path is lower before the zero, higher beyond it', () => {
    const low  = simulate(baseBullet, { ...baseReq, sightHeightMm: 10 });
    const high = simulate(baseBullet, { ...baseReq, sightHeightMm: 100 });
    expect(low.points[0].dropCm).toBe(-1);
    expect(high.points[0].dropCm).toBe(-10);
    // path(x) changes by (x / zero − 1) · Δh with Δh = 9 cm
    for (let i = 1; i < low.points.length; i++) {
      const expected = (low.points[i].rangeMeters / 100 - 1) * 9;
      expect(Math.abs((high.points[i].dropCm - low.points[i].dropCm) - expected)).toBeLessThanOrEqual(0.3);
    }
    // the peak moves from before the zero to beyond it
    expect(low.maxOrdinateRangeMeters).toBeLessThan(100);
    expect(high.maxOrdinateRangeMeters).toBeGreaterThan(100);
    for (const result of [low, high]) {
      for (const p of result.points) expect(result.maxOrdinateCm).toBeGreaterThanOrEqual(p.dropCm);
    }
  });

  test('runSimulation includes sightHeightMm from the DOM input', async () => {
    document.getElementById('sightHeight').value = '50';
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));

    await mod.runSimulation();
    jest.runAllTimers();
    expect(mod._getState().lastResults[0]?.request?.sightHeightMm).toBe(50);
  });

  test('runSimulation includes latitudeDeg and azimuthDeg when DOM inputs are filled', async () => {
    document.getElementById('latitudeDeg').value = '45';
    document.getElementById('azimuthDeg').value  = '90';
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await mod.runSimulation();
    jest.runAllTimers();
    const result = mod._getState().lastResults[0];
    expect(result?.request?.latitudeDeg).toBe(45);
    expect(result?.request?.azimuthDeg).toBe(90);
  });

  test('runSimulation omits latitudeDeg when DOM input is empty', async () => {
    document.getElementById('latitudeDeg').value = '';
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await mod.runSimulation();
    jest.runAllTimers();
    const result = mod._getState().lastResults[0];
    expect(result?.request?.latitudeDeg).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// shooting angle correction (rifleman's rule)

describe('shooting angle correction', () => {
  const baseBullet = mod.getBuiltInBullets()[0];
  const baseReq = {
    zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 100,
    windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15, sightHeightMm: 38.1
  };

  test('angle=0 produces same drop as no angle specified', () => {
    const withNull  = simulate(baseBullet, { ...baseReq });
    const withZero  = simulate(baseBullet, { ...baseReq, shootingAngleDegrees: 0 });
    const last = withNull.points.length - 1;
    expect(withZero.points[last].dropCm).toBeCloseTo(withNull.points[last].dropCm, 1);
  });

  test('uphill angle (+20°) reduces apparent drop magnitude vs flat', () => {
    const flat   = simulate(baseBullet, { ...baseReq, shootingAngleDegrees: 0 });
    const uphill = simulate(baseBullet, { ...baseReq, shootingAngleDegrees: 20 });
    const i = flat.points.length - 1;
    // drop is negative past zero; |uphill| < |flat| (cos(20°) ≈ 0.94)
    expect(Math.abs(uphill.points[i].dropCm)).toBeLessThan(Math.abs(flat.points[i].dropCm));
  });

  test('downhill angle (-20°) reduces apparent drop magnitude vs flat', () => {
    const flat = simulate(baseBullet, { ...baseReq, shootingAngleDegrees: 0 });
    const down = simulate(baseBullet, { ...baseReq, shootingAngleDegrees: -20 });
    const i = flat.points.length - 1;
    expect(Math.abs(down.points[i].dropCm)).toBeLessThan(Math.abs(flat.points[i].dropCm));
  });

  test('uphill drops slightly more than downhill (along-path gravity)', () => {
    const [flat, up, down] = [0, 30, -30].map(shootingAngleDegrees => {
      const { points } = simulate(baseBullet, { ...baseReq, shootingAngleDegrees });
      return points[points.length - 1].dropCm;
    });
    expect(flat).toBeLessThan(up);
    expect(up).toBeLessThan(down);
    expect(down).toBeLessThan(0);
    expect(down - up).toBeLessThanOrEqual(0.03 * Math.abs(flat));
  });

  test('runSimulation includes shootingAngleDegrees from the DOM input', async () => {
    document.getElementById('shootingAngle').value = '15';
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));

    await mod.runSimulation();
    jest.runAllTimers();
    expect(mod._getState().lastResults[0]?.request?.shootingAngleDegrees).toBe(15);
  });
});

describe('G7 drag model — runSimulation and renderResults', () => {
  test('runSimulation includes dragModel from DOM select in request', async () => {
    document.getElementById('dragModel').value = 'G7';
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));

    await mod.runSimulation();
    jest.runAllTimers();
    expect(mod._getState().lastResults[0]?.request?.dragModel).toBe('G7');
  });

  test('renderResults updates #modelStatus pill with dragModel from req', async () => {
    const results = [{
      bullet: { id: '308-win-168gr', name: '.308', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }];
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0, dragModel: 'G7' });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G7');
  });

  test('renderResults shows MODEL: G1 when dragModel is G1', async () => {
    const results = [{
      bullet: { id: '308-win-168gr', name: '.308', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }];
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0, dragModel: 'G1' });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G1');
  });

  test('renderResults defaults modelStatus to G1 when dragModel absent', async () => {
    const results = [{
      bullet: { id: '308-win-168gr', name: '.308', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }];
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G1');
  });

  test('renderResults shows MODEL: CUSTOM when req.customDragTable has entries', async () => {
    const results = [{
      bullet: { id: '308-win-168gr', name: '.308', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }];
    const customTable = [
      { mach: 0.3, cd: 0.3 },
      { mach: 1.0, cd: 0.5 },
      { mach: 2.5, cd: 0.4 },
    ];
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0, dragModel: 'G1', customDragTable: customTable });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: CUSTOM');
  });

  test('renderResults shows G1/G7 when req.customDragTable is absent or empty', async () => {
    const results = [{
      bullet: { id: '308-win-168gr', name: '.308', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823
    }];
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0, dragModel: 'G7' });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G7');
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0, dragModel: 'G1', customDragTable: [] });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G1');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Mobile: sidebar drawer (items 2 & 3)

describe('MH-1: renderResults creates adjustment chart as 5th panel', () => {
  function makeAdjResult(overrides = {}) {
    return {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,   velocityMps: 807, energyJoules: 3552, windDriftCm: 0,  timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -5,  velocityMps: 760, energyJoules: 3150, windDriftCm: 2,  timeOfFlightSec: 0.13 },
        { rangeMeters: 300, dropCm: -30, velocityMps: 650, energyJoules: 2300, windDriftCm: 10, timeOfFlightSec: 0.42 },
      ],
      maxOrdinateCm: 8.5, maxOrdinateRangeMeters: 55, supersonicLimitMeters: 820,
      ...overrides,
    };
  }

  test('renders 5 Chart instances', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeAdjResult()], { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(MockChart).toHaveBeenCalledTimes(5);
  });

  test('adjustment chart has dual y-axes (yMoa and yMrad)', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeAdjResult()], { zeroRangeMeters: 100, windSpeedKph: 0 });
    // 5th call is adjustChart
    const adjustCfg = MockChart.mock.calls[4][1];
    expect(adjustCfg.options.scales.yMoa).toBeDefined();
    expect(adjustCfg.options.scales.yMrad).toBeDefined();
    expect(adjustCfg.options.scales.yMoa.position).toBe('left');
    expect(adjustCfg.options.scales.yMrad.position).toBe('right');
  });

  test('adjustment chart datasets include MOA and MRAD series', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeAdjResult()], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const adjustCfg = MockChart.mock.calls[4][1];
    const labels = adjustCfg.data.datasets.map(d => d.label);
    const hasMoa  = labels.some(l => l.includes('MOA'));
    const hasMrad = labels.some(l => l.includes('MRAD'));
    expect(hasMoa).toBe(true);
    expect(hasMrad).toBe(true);
  });

  test('MRAD datasets use dashed border', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeAdjResult()], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const adjustCfg = MockChart.mock.calls[4][1];
    const mradDs = adjustCfg.data.datasets.filter(d => d.label.includes('MRAD'));
    mradDs.forEach(ds => {
      expect(Array.isArray(ds.borderDash)).toBe(true);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SH-1 FE: spin drift as dashed series on wind chart

describe('SH-1 FE: spin drift dashed series on wind chart', () => {
  function makeSpinResult(withSpinDrift) {
    return {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: withSpinDrift
        ? [{ rangeMeters: 0,   dropCm: 0,  velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0, spinDriftCm: 0.5 },
           { rangeMeters: 100, dropCm: -5, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13, spinDriftCm: 1.2 }]
        : [{ rangeMeters: 0,   dropCm: 0,  velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823,
    };
  }

  test('adds spin drift dataset to windChart when spinDriftCm present', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeSpinResult(true)], { zeroRangeMeters: 100, windSpeedKph: 0 });
    // windChart is the 4th chart (index 3)
    const windCfg = MockChart.mock.calls[3][1];
    const spinDs = windCfg.data.datasets.filter(d => d.label.includes('spin drift'));
    expect(spinDs.length).toBeGreaterThan(0);
    // should be dashed
    spinDs.forEach(ds => expect(Array.isArray(ds.borderDash)).toBe(true));
  });

  test('no spin drift dataset when spinDriftCm absent from all points', async () => {
    MockChart.mockClear();
    await mod.renderResults([makeSpinResult(false)], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const windCfg = MockChart.mock.calls[3][1];
    const spinDs = windCfg.data.datasets.filter(d => d.label.includes('spin drift'));
    expect(spinDs.length).toBe(0);
  });

  test('spin drift ?? 0 covers undefined spinDriftCm on a point', async () => {
    // First point has spinDriftCm (triggers hasSpinDrift=true); second lacks it → ?? 0 fires
    MockChart.mockClear();
    await mod.renderResults([{
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,  velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0,    spinDriftCm: 1 },
        { rangeMeters: 100, dropCm: -5, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13 },
      ],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823,
    }], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const windCfg = MockChart.mock.calls[3][1];
    const spinDs = windCfg.data.datasets.filter(d => d.label.includes('spin drift'));
    expect(spinDs.length).toBeGreaterThan(0);
    expect(spinDs[0].data[1].y).toBe(0); // undefined ?? 0 = 0
  });

  test('fallback color used when bullet id not in BULLET_COLORS', async () => {
    MockChart.mockClear();
    await mod.renderResults([{
      bullet: { id: 'unknown-custom-bullet', name: 'Custom', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,  velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0,    spinDriftCm: 1 },
        { rangeMeters: 100, dropCm: -5, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13, spinDriftCm: 1.2 },
      ],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823,
    }], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const windCfg = MockChart.mock.calls[3][1];
    const spinDs = windCfg.data.datasets.filter(d => d.label.includes('spin drift'));
    expect(spinDs.length).toBeGreaterThan(0);
    expect(spinDs[0].borderColor).toBe('#4ADE80'); // BULLET_COLORS[unknownId] || '#4ADE80'
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-3: renderDopeCard called from renderResults

describe('MH-3: renderResults calls renderDopeCard', () => {
  test('dopeTable is populated after renderResults when Tools tab activates', async () => {
    const result = {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,   velocityMps: 807, energyJoules: 3552, windDriftCm: 0,  timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -5,  velocityMps: 760, energyJoules: 3150, windDriftCm: 2,  timeOfFlightSec: 0.13 },
        { rangeMeters: 500, dropCm: -80, velocityMps: 550, energyJoules: 1650, windDriftCm: 15, timeOfFlightSec: 0.72 },
      ],
      maxOrdinateCm: 8.5, maxOrdinateRangeMeters: 55, supersonicLimitMeters: 820,
    };
    await mod.renderResults([result], { zeroRangeMeters: 100, windSpeedKph: 0 });
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    const html = document.getElementById('dopeTable').innerHTML;
    // dopeTable should have content (thead + tbody)
    expect(html).toContain('<thead>');
    expect(html).toContain('.308 Win');
  });

  test('renders Coriolis cell without + prefix for negative coriolis in DOPE table (tools.js:116 false branch)', async () => {
    // Both points have negative coriolisDeflectionCm → hasCoriolis=true (non-zero),
    // interpolation returns non-null negative cor → `cor >= 0 ? '+' : ''` takes the '' branch
    const result = {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,   velocityMps: 807, energyJoules: 3552, windDriftCm: 0,  timeOfFlightSec: 0,    coriolisDeflectionCm: -1.5 },
        { rangeMeters: 500, dropCm: -80, velocityMps: 550, energyJoules: 1650, windDriftCm: 15, timeOfFlightSec: 0.72, coriolisDeflectionCm: -2.0 },
      ],
      maxOrdinateCm: 8.5, maxOrdinateRangeMeters: 55, supersonicLimitMeters: 820,
    };
    document.getElementById('toolsPanel').classList.add('active');
    await mod.renderResults([result], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('-1');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: updateSweepButtonVisibility

describe('MH-4: updateSweepButtonVisibility', () => {
  test('hides sweepControls when no bullets selected', () => {
    mod._setSelectedIds(new Set());
    mod.updateSweepButtonVisibility();
    expect(document.getElementById('sweepControls').style.display).toBe('none');
  });

  test('shows sweepControls when at least one bullet selected', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.updateSweepButtonVisibility();
    expect(document.getElementById('sweepControls').style.display).toBe('block');
  });

  test('is a no-op when sweepControls element is absent', () => {
    document.getElementById('sweepControls').remove();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    expect(() => mod.updateSweepButtonVisibility()).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: runSweep (delegates to lazy-loaded app/sweep.js)

describe('MH-4: runSweep', () => {
  test('no-op when no bullets selected', async () => {
    mod._setSelectedIds(new Set());
    await mod.runSweep();
    expect(document.getElementById('clearSweepBtn').style.display).not.toBe('block');
  });

  test('runs sweep locally and shows results', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSweep();

    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');
  });

  test('no-op when bullet not found', async () => {
    mod._setSelectedIds(new Set(['nonexistent-bullet']));
    mod._setBullets([]);

    await mod.runSweep();
    // button text should be reset
    const btn = document.getElementById('sweepBtn');
    expect(btn.querySelector('span').textContent).toBe('SWEEP');
  });

  test('sweepParam defaults to wind when element absent (line 1256 ?? wind)', async () => {
    document.getElementById('sweepParam').remove();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSweep();
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });

  test('sweepBtn absent: if(btn) false at spinner and final reset (lines 1258 and 1297)', async () => {
    document.getElementById('sweepBtn').remove();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSweep();
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');
  });

  test('clearSweepBtn absent: if(clearBtn) false after sweep (line 1299)', async () => {
    document.getElementById('clearSweepBtn').remove();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSweep();
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });

  test('bullet not found and sweepBtn absent: if(btn) false in !bullet branch (line 1289)', async () => {
    document.getElementById('sweepBtn').remove();
    mod._setSelectedIds(new Set(['nonexistent-bullet']));
    mod._setBullets([]);
    await mod.runSweep();
    expect(document.getElementById('clearSweepBtn').style.display).not.toBe('block');
  });

  test('destroys existing charts before sweep renders (line 1322 forEach callback)', async () => {
    const mockChart = { destroy: jest.fn() };
    _setCharts({ trajectory: mockChart });
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSweep();
    expect(mockChart.destroy).toHaveBeenCalled();
  });

  test('resets button text when simulateAsync throws TrajectoryInputError (lines 1170-1172)', async () => {
    const { TrajectoryInputError } = require('../app/physics/engine.ts');
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too large'));
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSweep();

    const btn = document.getElementById('sweepBtn');
    expect(btn.querySelector('span').textContent).toBe('SWEEP');
    expect(document.getElementById('resultsContainer').style.display).not.toBe('flex');
  });

  test('if(btn) false in error catch when sweepBtn absent (line 1173)', async () => {
    document.getElementById('sweepBtn').remove();
    const { TrajectoryInputError } = require('../app/physics/engine.ts');
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too large'));
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await expect(mod.runSweep()).resolves.toBeUndefined();
  });


});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: clearSweep

describe('MH-4: clearSweep', () => {
  test('hides clearSweepBtn', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSweep();
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');

    // Set up lastResults so clearSweep can call renderResults
    const result = {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 820,
    };
    mod._setLastResults([result]);
    await mod.clearSweep();
    expect(document.getElementById('clearSweepBtn').style.display).toBe('none');
  });

  test('re-renders last results', async () => {
    const result = {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 820,
    };
    mod._setLastResults([result]);
    MockChart.mockClear();
    await mod.clearSweep();
    // renderResults should have been called → new charts created
    expect(MockChart).toHaveBeenCalled();
  });

  test('clearSweepBtn absent: if(clearBtn) false does not throw (line 1306)', async () => {
    document.getElementById('clearSweepBtn').remove();
    const result = {
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 820,
    };
    mod._setLastResults([result]);
    await mod.clearSweep();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: renderSweepCharts

describe('MH-4: renderSweepCharts', () => {
  function makeSweepList() {
    return [0, 1, 2, 3, 4].map(i => ({
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
                ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,          velocityMps: 807, energyJoules: 3552, windDriftCm: i, timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -(5 + i),   velocityMps: 760, energyJoules: 3150, windDriftCm: i + 2, timeOfFlightSec: 0.13 },
      ],
      supersonicLimitMeters: 820, maxOrdinateCm: 3, maxOrdinateRangeMeters: 50,
    }));
  }

  test('creates 3 Chart instances (drop, wind, velocity)', async () => {
    MockChart.mockClear();
    await mod.renderSweepCharts(makeSweepList(), 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3);
  });

  test('shows resultsContainer', async () => {
    await mod.renderSweepCharts(makeSweepList(), 'wind');
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
  });

  test('uses SWEEP_COLORS for datasets', async () => {
    const { SWEEP_COLORS } = require('../app/sweep.js');
    MockChart.mockClear();
    await mod.renderSweepCharts(makeSweepList(), 'wind');
    const cfg = MockChart.mock.calls[0][1];
    cfg.data.datasets.forEach((ds, i) => {
      expect(ds.borderColor).toBe(SWEEP_COLORS[i % SWEEP_COLORS.length]);
    });
  });

  test('renders altitude sweep without error', async () => {
    await mod.renderSweepCharts(makeSweepList(), 'altitude');
  });

  test('renders temperature sweep without error', async () => {
    await mod.renderSweepCharts(makeSweepList(), 'temperature');
  });

  test('falls back to wind unit for unknown sweepParam', async () => {
    await mod.renderSweepCharts(makeSweepList(), 'unknown');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: toggleBullet calls updateSweepButtonVisibility

describe('MH-4: toggleBullet calls updateSweepButtonVisibility', () => {
  test('sweepControls shown after selecting a bullet', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList(mod.getBuiltInBullets());
    mod.toggleBullet('308-win-168gr');
    expect(document.getElementById('sweepControls').style.display).toBe('block');
  });

  test('sweepControls hidden after deselecting last bullet', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList(mod.getBuiltInBullets());
    mod.toggleBullet('308-win-168gr');
    mod.toggleBullet('308-win-168gr');
    expect(document.getElementById('sweepControls').style.display).toBe('none');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: runSimulation includes twistRateInchesPerTurn when twistRate is set

describe('MH-4: runSimulation uses twistRate input', () => {
  const mockApiResults = [
    {
      bullet: { id: '308-win-168gr', name: '.308 Win 168gr', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 3.8, maxOrdinateRangeMeters: 46, supersonicLimitMeters: 823,
    },
  ];

  test('includes twistRateInchesPerTurn when twistRate input has a value', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    document.getElementById('twistRate').value = '10';

    await mod.runSimulation();
    jest.runAllTimers();

    expect(mod._getState().lastReq.twistRateInchesPerTurn).toBe(10);
  });

  test('omits twistRateInchesPerTurn when twistRate input is empty', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    document.getElementById('twistRate').value = '';

    await mod.runSimulation();
    jest.runAllTimers();

    expect(mod._getState().lastReq.twistRateInchesPerTurn).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-4: export button on sweep chart (line 1344)

describe('MH-4: sweep export button', () => {
  function makeSweepList5() {
    return [0, 1, 2, 3, 4].map(i => ({
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807, muzzleEnergyJoules: 3552,
                ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0,   dropCm: 0,        velocityMps: 807, energyJoules: 3552, windDriftCm: i, timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -(5 + i), velocityMps: 760, energyJoules: 3150, windDriftCm: i + 2, timeOfFlightSec: 0.13 },
      ],
      supersonicLimitMeters: 820, maxOrdinateCm: 3, maxOrdinateRangeMeters: 50,
    }));
  }

  test('clicking export-btn on a sweep chart panel calls exportPNG', async () => {
    HTMLCanvasElement.prototype.toDataURL = jest.fn(() => 'data:image/png;base64,abc');
    try {
      await mod.renderSweepCharts(makeSweepList5(), 'wind');
      const btn = document.querySelector('.export-btn');
      expect(btn).not.toBeNull();
      btn.click();
      await flushMicrotasks();
      expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
    } finally {
      delete HTMLCanvasElement.prototype.toDataURL;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S26-5: unified CSV export via #exportCsvBtn

describe('PERF-21: Chart.js fast path, decimation, instance reuse & single-pass MOA/MRAD', () => {
  function makePoints(count) {
    return Array.from({ length: count }, (_, i) => ({
      rangeMeters: i * 10,
      dropCm: -(i * 0.5),
      velocityMps: 800 - i,
      energyJoules: 3500 - i * 2,
      windDriftCm: i * 0.1,
      timeOfFlightSec: i * 0.01,
    }));
  }

  function makeResult(count = 3, name = '.308 Win') {
    return [{
      bullet: { id: '308-win-168gr', name, muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: makePoints(count),
      maxOrdinateCm: 5, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 800,
    }];
  }

  test('registers Decimation and does NOT register unused CategoryScale', async () => {
    const chartMock = require('chart.js');
    chartMock.Chart.register.mockClear();
    await mod.renderResults(makeResult(2), { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(chartMock.Chart.register).toHaveBeenCalledTimes(1);
    const registered = chartMock.Chart.register.mock.calls[0];
    expect(registered).toContain(chartMock.Decimation);
    expect(registered).not.toContain(chartMock.CategoryScale);
  });

  test('configs set parsing: false, normalized: true, and LTTB decimation', async () => {
    await mod.renderResults(makeResult(3), { zeroRangeMeters: 100, windSpeedKph: 0 });
    for (let i = 0; i < 5; i++) {
      const cfg = MockChart.mock.calls[i][1];
      expect(cfg.options.parsing).toBe(false);
      expect(cfg.options.normalized).toBe(true);
      expect(cfg.options.plugins.decimation).toEqual({
        enabled: true, algorithm: 'lttb', samples: 250, threshold: 250,
      });
    }
  });

  test('disables animation when prefers-reduced-motion: reduce matches', async () => {
    const origMM = window.matchMedia;
    window.matchMedia = jest.fn(() => ({ matches: true }));
    try {
      await mod.renderResults(makeResult(3), { zeroRangeMeters: 100, windSpeedKph: 0 });
      expect(MockChart.mock.calls[0][1].options.animation).toBe(false);
      expect(MockChart.mock.calls[4][1].options.animation).toBe(false);
    } finally {
      window.matchMedia = origMM;
    }
  });

  test('disables animation for >1000 plotted points and sets tension: 0 for >200 points', async () => {
    await mod.renderResults(makeResult(1005), { zeroRangeMeters: 100, windSpeedKph: 0 });
    const dropCfg = MockChart.mock.calls[0][1];
    const adjCfg  = MockChart.mock.calls[4][1];
    expect(dropCfg.options.animation).toBe(false);
    expect(dropCfg.data.datasets[0].tension).toBe(0);
    expect(adjCfg.options.animation).toBe(false);
    expect(adjCfg.data.datasets[0].tension).toBe(0);
  });

  test('two consecutive renderResults reuse existing Chart instances without destroy()', async () => {
    await mod.renderResults(makeResult(3, 'Run 1'), { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(MockChart).toHaveBeenCalledTimes(5);
    MockChart.mockClear();
    mockChartDestroy.mockClear();
    mockChartUpdate.mockClear();

    // Second render with updated params + high point count (exercises animation=false branch on reuse too)
    await mod.renderResults(makeResult(3, 'Run 2'), { zeroRangeMeters: 200, windSpeedKph: 16 });
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartDestroy).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledTimes(5);
    expect(document.getElementById('chartContainer').innerHTML).toContain('Run 2');
    expect(document.getElementById('dropChart').closest('.chart-panel').querySelector('.chart-subtitle').textContent).toBe('zeroed at 200 m');

    // Third render with >1000 points updates existing charts with 'none' animation mode
    mockChartUpdate.mockClear();
    await mod.renderResults(makeResult(1005, 'Run 3'), { zeroRangeMeters: 300, windSpeedKph: 0 });
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledWith('none');
  });

  test('transitioning from sweep mode back to trajectory mode destroys sweep charts and rebuilds', async () => {
    const sweepData = [makeResult(2)[0], makeResult(2)[0]];
    await mod.renderSweepCharts(sweepData, 'wind');
    MockChart.mockClear();
    mockChartDestroy.mockClear();

    await mod.renderResults(makeResult(2), { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(mockChartDestroy).toHaveBeenCalledTimes(3);
    expect(MockChart).toHaveBeenCalledTimes(5);
  });
});

describe('PERF-18: Stale-run cancellation in runSimulation and runSweep', () => {
  test('rapid double runSimulation aborts first run and renders only the second', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    const b0 = mod.getBuiltInBullets()[0];

    let firstResolve;
    simulateAsync
      .mockImplementationOnce((_b, _p, opts) => new Promise((res, rej) => {
        firstResolve = res;
        opts?.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')));
      }))
      .mockResolvedValueOnce({
        bullet: { ...b0, name: 'Second Run' },
        request: {},
        points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
        maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0,
      });

    const p1 = mod.runSimulation();
    const p2 = mod.runSimulation();
    await Promise.all([p1, p2]);
    jest.runAllTimers();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.getElementById('chartContainer').innerHTML).toContain('Second Run');
    expect(document.getElementById('simulationError').hasAttribute('hidden')).toBe(true);
    expect(typeof firstResolve).toBe('function');
  });

  test('runSimulation skips render if aborted after compute resolves (before rAF and after resolve)', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    const b0 = mod.getBuiltInBullets()[0];

    // Case 1: aborted before compute resolves (mock resolves anyway ignoring signal)
    let resolve1;
    simulateAsync.mockImplementationOnce(() => new Promise(r => { resolve1 = r; }));
    const p1 = mod.runSimulation();
    // Second run aborts first run's signal
    const p2 = mod.runSimulation();
    resolve1({
      bullet: { ...b0, name: 'StaleResolved' },
      request: {},
      points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
      maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0,
    });
    await Promise.all([p1, p2]);
    jest.runAllTimers();
    expect(document.getElementById('chartContainer').innerHTML).not.toContain('StaleResolved');

    // Case 2: aborted while rAF is queued
    const p3 = mod.runSimulation();
    await p3; // rAF is now queued
    const p4 = mod.runSimulation(); // aborts p3's signal before p3's rAF fires
    await p4;
    jest.runAllTimers();
  });

  test('runSweep silently exits on AbortError or post-resolve abort', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    // runSweep AbortError
    simulateAsync.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
    await expect(mod.runSweep()).resolves.toBeUndefined();

    // runSweep post-resolve abort (all 5 sweep promises resolve after abort)
    await mod._loadSweep();
    const sweepResolvers = [];
    simulateAsync.mockImplementation(() => new Promise(r => { sweepResolvers.push(r); }));
    const ps1 = mod.runSweep();
    await flushMicrotasks();
    mod._resetState(); // aborts sweep controller
    sweepResolvers.forEach(r => r({ bullet: mod.getBuiltInBullets()[0], request: {}, points: [] }));
    await ps1;
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PERF-28: Lazy-loaded io.js, tools.js, and drag-csv.js chunks

describe('ENH-5: profiles, atmosphere/Eotvos controls, and custom bullet drag CSV', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
    jest.restoreAllMocks();
  });

  test('validates and propagates pressureHpa, humidityPercent, and includeEotvos in runSimulation and URL state', async () => {
    mod.init();

    // Out-of-range pressure & humidity in runSimulation
    document.getElementById('pressureHpa').value = '400';
    await mod.runSimulation();
    expect(document.getElementById('simulationError').textContent).toMatch(/Pressure/);
    document.getElementById('pressureHpa').value = '1013.25';

    document.getElementById('humidityPercent').value = '120';
    await mod.runSimulation();
    expect(document.getElementById('simulationError').textContent).toMatch(/Humidity/);
    document.getElementById('humidityPercent').value = '65';
    document.getElementById('includeEotvos').checked = true;

    // Valid runSimulation passes all three fields
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks();
    expect(mod._getState().lastReq.pressureHpa).toBe(1013.25);
    expect(mod._getState().lastReq.humidityPercent).toBe(65);
    expect(mod._getState().lastReq.includeEotvos).toBe(true);
    expect(mod.currentState().pressureHpa).toBe(1013.25);
    expect(mod.currentState().humidityPercent).toBe(65);
    expect(mod.currentState().includeEotvos).toBe(true);

    // URL restore on init
    history.replaceState(null, '', '/?pressureHpa=990&humidityPercent=40&includeEotvos=1');
    mountAppDOM();
    mod._resetState();
    mod.init();
    expect(document.getElementById('pressureHpa').value).toBe('990');
    expect(document.getElementById('humidityPercent').value).toBe('40');
    expect(document.getElementById('includeEotvos').checked).toBe(true);
  });
});

describe('S26-6: non-blocking busy progress indicator', () => {
  const validSimParams = {
    zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
    windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
  };

  test('activates during in-flight runSimulation, survives superseded abort, and clears on finish', async () => {
    mod.init();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    let resolveFirst, resolveSecond;
    simulateAsync
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise(r => { resolveSecond = r; }));

    const bar = document.getElementById('computeProgress');
    const pill = document.getElementById('modelStatus');
    const emptyP = document.querySelector('#emptyState p');

    const p1 = mod.runSimulation();
    expect(bar.classList.contains('active')).toBe(true);
    expect(pill.getAttribute('aria-busy')).toBe('true');
    expect(pill.dataset.busy).toBe('true');
    expect(emptyP.textContent).toBe('Computing trajectories…');

    // Start a second run while first is in flight: aborting first must NOT clear busy indicator
    const p2 = mod.runSimulation();
    resolveFirst(simulate(mod.getBuiltInBullets()[0], validSimParams));
    await p1;
    expect(bar.classList.contains('active')).toBe(true);
    expect(pill.getAttribute('aria-busy')).toBe('true');

    // Finish second run and flush rAF + renderResults
    resolveSecond(simulate(mod.getBuiltInBullets()[0], validSimParams));
    await p2;
    jest.runAllTimers();
    await flushMicrotasks();
    expect(bar.classList.contains('active')).toBe(false);
    expect(pill.hasAttribute('aria-busy')).toBe(false);
    expect(pill.dataset.busy).toBeUndefined();
    expect(emptyP.textContent).toBe('Select rounds to compute trajectories');
  });

  test('clears busy state cleanly when simulation throws TrajectoryInputError or missing optional DOM', async () => {
    const { TrajectoryInputError } = require('../app/physics/errors.ts');
    mod.init();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('Bad input'));
    await mod.runSimulation();
    const bar = document.getElementById('computeProgress');
    expect(bar.classList.contains('active')).toBe(false);

    // Works cleanly when optional #computeProgress and #emptyState p are absent
    bar.remove();
    document.querySelector('#emptyState p').remove();
    simulateAsync.mockImplementationOnce(() => Promise.resolve(simulate(mod.getBuiltInBullets()[0], validSimParams)));
    await mod.runSimulation();
    jest.runAllTimers();
    await flushMicrotasks();
    expect(document.getElementById('modelStatus').hasAttribute('aria-busy')).toBe(false);
  });

  test('runSweep toggles busy indicator and clears when finished', async () => {
    mod.init();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    await mod.runSweep();
    expect(document.getElementById('computeProgress').classList.contains('active')).toBe(false);
    expect(document.getElementById('modelStatus').hasAttribute('aria-busy')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S26-7, S26-8, S26-9: Wave 3 sidebar, custom bullet form & tools wiring

describe('ELEV-2: import notice', () => {
  const FIRST = 'Imported file from an older version of this app.';
  const realFileReader = global.FileReader;
  afterEach(() => { global.FileReader = realFileReader; });

  const notice = () => document.getElementById('importNotice');
  const lines = () => [...notice().querySelectorAll('p')].map(p => p.textContent);

  /** A legacy (unversioned) result that converts cleanly: bore-line drops, zero 100 m. */
  const legacy = (name = 'Round') => ({
    bullet: { id: name, name },
    request: { zeroRangeMeters: 100, windSpeedKph: 10, windDirectionDeg: 90, shootingAngleDegrees: 0 },
    points: [
      { rangeMeters: 0,   dropCm: 0,   windDriftCm: 0 },
      { rangeMeters: 100, dropCm: -6,  windDriftCm: -3 },
      { rangeMeters: 200, dropCm: -25, windDriftCm: -9 },
    ],
  });

  async function importPayload(results) {
    const text = JSON.stringify(results);
    global.FileReader = jest.fn(() => {
      const reader = { readAsText: () => reader.onload({ target: { result: text } }) };
      return reader;
    });
    await mod.importResultsFromFile({ size: text.length });
  }

  test('lists what was converted, with the older-version line first and a Got it button', async () => {
    await importPayload([legacy('Alpha')]);
    expect(notice().hidden).toBe(false);
    expect(lines()).toEqual([FIRST, 'Elevation converted to your line of sight for: Alpha.']);
    const button = document.getElementById('importNoticeDismiss');
    expect(button.textContent).toBe('Got it');
    expect(button.type).toBe('button');
  });

  test('shows every kind of line, truncating names to three', async () => {
    const reversedWind = legacy('Reversed');
    reversedWind.points.forEach(p => { p.windDriftCm = -p.windDriftCm; });
    const hidden = ['H1', 'H2', 'H3', 'H4', 'H5'].map(name => ({
      bullet: { id: name, name },
      points: [{ rangeMeters: 100, dropCm: -5, windDriftCm: 4 }],
    }));
    await importPayload([reversedWind, ...hidden]);
    expect(lines()).toEqual([
      FIRST,
      'Elevation converted to your line of sight for: Reversed.',
      'Wind direction corrected (the file predates the wind fix) for: Reversed.',
      'Elevation hidden for: H1, H2, H3 and 2 more. The file does not record enough to convert it safely. Re-run the simulation to see drop and come-ups.',
      'Wind direction unknown for: H1, H2, H3 and 2 more. Wind is shown as ± size only. Re-run the simulation to see the direction.',
    ]);
  });

  test('a version-2 file with an unverified axis has no older-version line', async () => {
    await importPayload([{
      exportVersion: 2,
      bullet: { id: 'v2', name: 'Newer' },
      points: [{ rangeMeters: 100, dropCm: 0, windDriftCm: 0 }],
      provenance: { elevation: 'unverified', wind: 'corrected' },
    }]);
    expect(lines()).toEqual([
      'Elevation hidden for: Newer. The file does not record enough to convert it safely. Re-run the simulation to see drop and come-ups.',
    ]);
  });

  test('a trusted version-2 file shows no notice', async () => {
    await importPayload([{ exportVersion: 2, bullet: { id: 'v2', name: 'Newer' }, points: [] }]);
    expect(notice().hidden).toBe(true);
    expect(notice().childElementCount).toBe(0);
  });

  test('renders a bullet name containing markup as text', async () => {
    await importPayload([legacy('<img src=x onerror=alert(1)>')]);
    expect(notice().querySelector('img')).toBeNull();
    expect(lines()[1]).toBe('Elevation converted to your line of sight for: <img src=x onerror=alert(1)>.');
  });

  test('Got it hides and empties the notice and returns focus to the import button', async () => {
    await importPayload([legacy()]);
    document.getElementById('importNoticeDismiss').click();
    expect(notice().hidden).toBe(true);
    expect(notice().childElementCount).toBe(0);
    expect(document.activeElement).toBe(document.getElementById('importJsonBtn'));
  });

  test('Got it falls back to the body without an import button', async () => {
    await importPayload([legacy()]);
    document.getElementById('importJsonBtn').remove();
    expect(() => document.getElementById('importNoticeDismiss').click()).not.toThrow();
    expect(notice().hidden).toBe(true);
  });

  test('is cleared at the start of the next simulation', async () => {
    mod._setBullets(mod.getBuiltInBullets());
    await importPayload([legacy()]);
    mod._setSelectedIds(new Set(['308-win-168gr']));
    simulateAsync.mockImplementation(() => new Promise(() => {}));
    mod.runSimulation();
    expect(notice().hidden).toBe(true);
    expect(notice().childElementCount).toBe(0);
  });

  test('stays when a simulation cannot start because nothing is selected', async () => {
    await importPayload([legacy()]);
    mod._setSelectedIds(new Set());
    await mod.runSimulation();
    expect(notice().hidden).toBe(false);
  });

  test('is cleared by the next import, even one that fails', async () => {
    await importPayload([legacy()]);
    await importPayload({ not: 'an array' });
    expect(notice().hidden).toBe(true);
    expect(notice().childElementCount).toBe(0);
  });

  test('a second legacy import replaces the lines rather than adding to them', async () => {
    await importPayload([legacy('One')]);
    await importPayload([legacy('Two')]);
    expect(lines()).toEqual([FIRST, 'Elevation converted to your line of sight for: Two.']);
    expect(notice().querySelectorAll('button')).toHaveLength(1);
  });

  test('a file from a newer version renders nothing and shows no notice (I3)', async () => {
    await importPayload([{ ...legacy(), exportVersion: 3 }]);
    expect(document.getElementById('simulationError').textContent).toBe(
      'Import failed: this file was made by a newer version of the app. Reload the page to update, then try again.',
    );
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(mod._getState().lastResults).toEqual([]);
    expect(notice().hidden).toBe(true);
  });

  test('no notice when the imported data cannot be rendered', async () => {
    document.getElementById('emptyState').remove();
    await importPayload([legacy()]);
    expect(document.getElementById('simulationError').textContent).toBe('Import failed: could not render the imported data.');
    expect(notice().hidden).toBe(true);
  });
});

describe('S25-10: copyLink omitted bullet toast', () => {
  test('§6.3: toast includes singular omitted count when 1 drag-table bullet is selected (omitted=1)', async () => {
    // A drag-table bullet is excluded from cb= encoding, so it counts as omitted.
    // Use a valid hex id so loadCustomBullets accepts the record.
    const dragRec = makeCustomRecord({
      id: 'usr-dda00000dda00001',
      name: 'Drag Table Omitted',
      customDragTable: [
        { mach: 0.0, cd: 0.5 },
        { mach: 1.0, cd: 0.4 },
        { mach: 2.0, cd: 0.35 },
      ],
    });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([dragRec]));
    mod.init();
    mod._setSelectedIds(new Set([dragRec.id]));
    const toastEl = document.getElementById('toast');
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText }, configurable: true, writable: true
    });
    await mod.copyLink();
    expect(toastEl.textContent).toContain("couldn't be included");
    expect(toastEl.textContent).toMatch(/1 custom bullet[^s]/);
    delete navigator.clipboard;
    history.replaceState(null, '', '/');
  });

  test('§6.3: toast uses plural "bullets" when omitted > 1', async () => {
    // Two drag-table bullets selected → both omitted from cb= → plural wording
    const dragRec1 = makeCustomRecord({
      id: 'usr-dda00000dda00001',
      name: 'Drag Table One',
      customDragTable: [
        { mach: 0.0, cd: 0.5 },
        { mach: 1.0, cd: 0.4 },
        { mach: 2.0, cd: 0.35 },
      ],
    });
    const dragRec2 = makeCustomRecord({
      id: 'usr-dda00000dda00002',
      name: 'Drag Table Two',
      customDragTable: [
        { mach: 0.0, cd: 0.6 },
        { mach: 1.0, cd: 0.5 },
        { mach: 2.0, cd: 0.45 },
      ],
    });
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([dragRec1, dragRec2]));
    mod.init();
    mod._setSelectedIds(new Set([dragRec1.id, dragRec2.id]));
    const toastEl = document.getElementById('toast');
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText }, configurable: true, writable: true
    });
    await mod.copyLink();
    expect(toastEl.textContent).toMatch(/2 custom bullets couldn't be included/);
    delete navigator.clipboard;
    history.replaceState(null, '', '/');
  });
});

