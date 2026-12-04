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
// S25-12: range card wiring
// ─────────────────────────────────────────────────────────────────────────────
describe('S25-12: range card wiring', () => {
  let isoMod;
  let initRangeCard;
  let renderRangeCard;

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

  beforeEach(() => {
    initRangeCard = jest.fn();
    renderRangeCard = jest.fn();
    document.body.innerHTML = '';
    // Mocking range-card.js (not tools.js) also covers the re-export in tools.js.
    // The registry is reset so the lazy tools import cannot reuse a cached tools.js.
    jest.resetModules();
    jest.doMock('../app/range-card.js', () => ({ initRangeCard, renderRangeCard }));
    isoMod = require('../app/ballistics.js');
    mountAppDOM();
    isoMod._resetState();
  });

  afterEach(() => {
    jest.dontMock('../app/range-card.js');
    jest.dontMock('../app/sweep.js');
  });

  // Puts ballistics.js into sweep mode without running a real sweep.
  async function startSweep() {
    jest.doMock('../app/sweep.js', () => ({
      runSweep: ({ onSweepStateChange }) => onSweepStateChange('single', [{}]),
      renderSweepCharts: jest.fn(),
    }));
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
    const { simulateAsync: isoSimulate } = require('../app/physics/engine-async.ts');
    isoSimulate.mockImplementation((bullet, request) => Promise.resolve({ ...results[0], bullet, request }));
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
