const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
} = require('chart.js');

HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

jest.mock('../app/physics/engine-async.ts', () => ({
  simulateAsync: jest.fn(),
  solveBCAsync: jest.fn(),
  prewarmPhysicsWorker: jest.fn(),
}));

const { simulateAsync } = require('../app/physics/engine-async.ts');
const { TrajectoryInputError } = require('../app/physics/errors.ts');
const { _resetChartState, _getChartMeta } = require('../app/charts.js');
const {
  SWEEP_COLORS, SWEEP_CHART_IDS, SWEEP_RANGES, SWEEP_STEP_DASHES,
  buildSweepRequests, buildSweepLegendItems, applySweepVisibility,
  renderSweepCharts, runSweep, clearSweep,
} = require('../app/sweep.js');

function buildSweepDOM() {
  document.body.innerHTML = `
    <input id="zeroRange" value="100" />
    <input id="maxRange" value="500" />
    <input id="windSpeed" value="10" />
    <select id="windDir"><option value="90" selected>E</option></select>
    <input id="altitude" value="0" />
    <input id="temperature" value="15" />
    <input id="step" value="25" />
    <input id="sightHeight" value="38.1" />
    <input id="shootingAngle" value="0" />
    <select id="dragModel"><option value="G1" selected>G1</option></select>
    <div id="sweepControls" style="display:none">
      <select id="sweepParam">
        <option value="wind" selected>Wind</option>
        <option value="altitude">Altitude</option>
        <option value="temperature">Temperature</option>
      </select>
      <button id="sweepBtn"><span>SWEEP</span></button>
      <button id="clearSweepBtn" style="display:none"><span>CLEAR SWEEP</span></button>
    </div>
    <div id="simulationError" hidden></div>
    <div id="emptyState" style="display:block"></div>
    <div id="resultsContainer" style="display:none">
      <div id="chartContainer"></div>
      <div id="rangeReadout" style="display:none">
        <span id="readoutRange"></span>
        <button id="readoutPin">PIN</button>
        <table><tbody id="readoutBody"></tbody></table>
      </div>
    </div>
  `;
}

/** Create a test bullet. All params optional for backward compat. */
function makeBullet(id = '308-win-168gr', name = '.308 Win 168gr', hexColor) {
  const b = {
    id,
    name,
    muzzleVelocityMps: 807,
    muzzleEnergyJoules: 3552,
    ballisticCoefficient: 0.475,
    bulletWeightGrams: 10.89,
  };
  if (hexColor !== undefined) b.hexColor = hexColor;
  return b;
}

function makeSweepResultList(pointCount = 2) {
  return [0, 1, 2, 3, 4].map(i => ({
    bullet: makeBullet(),
    request: {},
    points: Array.from({ length: pointCount }, (_, j) => ({
      rangeMeters: j * 100,
      dropCm: -(j * 5 + i),
      velocityMps: 800 - j * 30,
      energyJoules: 3500 - j * 250,
      windDriftCm: i + j,
      timeOfFlightSec: j * 0.13,
    })),
    supersonicLimitMeters: 800,
    maxOrdinateCm: 3,
    maxOrdinateRangeMeters: 50,
  }));
}

/** Minimal trajectory result for a given bullet, suitable for multi-mode entries. */
function makeEntry(bullet, step, bulletCount = 2) {
  return {
    bullet,
    request: {},
    points: [
      { rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
    ],
    supersonicLimitMeters: 800,
    maxOrdinateCm: 3,
    maxOrdinateRangeMeters: 50,
    sweepStepIndex: step,
    sweepBulletCount: bulletCount,
  };
}

/** Minimal resolved result (untagged) for simulateAsync mocks. */
function makeResult(bullet) {
  return {
    bullet,
    request: {},
    points: [
      { rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 100, dropCm: -4, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13 },
    ],
    supersonicLimitMeters: 800,
    maxOrdinateCm: 3,
    maxOrdinateRangeMeters: 50,
  };
}

/** Drain all pending microtasks and timers. */
const drain = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

beforeEach(() => {
  buildSweepDOM();
  _resetChartState();
  MockChart.mockClear();
  MockChart.register.mockClear();
  mockChartDestroy.mockClear();
  mockChartUpdate.mockClear();
  simulateAsync.mockReset();
  simulateAsync.mockImplementation((bullet, params) => Promise.resolve({
    bullet,
    request: params,
    points: [
      { rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 100, dropCm: -4, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13 },
    ],
    supersonicLimitMeters: 800,
    maxOrdinateCm: 3,
    maxOrdinateRangeMeters: 50,
  }));
});

afterEach(() => {
  _resetChartState();
  jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// Legacy describe blocks (unchanged)
// ─────────────────────────────────────────────────────────────────────────────

describe('SWEEP_COLORS, SWEEP_RANGES, buildSweepRequests', () => {
  test('constants cover expected colors, chart IDs, and parameter ranges', () => {
    expect(SWEEP_COLORS).toHaveLength(5);
    expect(SWEEP_CHART_IDS).toEqual(['sweepDropChart', 'sweepWindChart', 'sweepVelChart']);
    expect(SWEEP_RANGES.wind).toHaveLength(5);
    expect(SWEEP_RANGES.altitude).toHaveLength(5);
    expect(SWEEP_RANGES.temperature).toHaveLength(5);
  });

  test('buildSweepRequests creates 5 requests for wind, altitude, temperature, and unknown fallback', () => {
    const base = {
      bulletIds: ['308-win-168gr'], zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, windDirectionDeg: 90, altitudeMeters: 0, temperatureC: 15,
      sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1',
    };
    expect(buildSweepRequests(base, 'wind', 'a').map(r => r.windSpeedKph)).toEqual(SWEEP_RANGES.wind);
    expect(buildSweepRequests(base, 'altitude', 'a').map(r => r.altitudeMeters)).toEqual(SWEEP_RANGES.altitude);
    expect(buildSweepRequests(base, 'temperature', 'a').map(r => r.temperatureC)).toEqual(SWEEP_RANGES.temperature);
    expect(buildSweepRequests(base, 'other', 'a')).toHaveLength(5);
  });
});

describe('renderSweepCharts', () => {
  test('UX-DOPE-WIND-SIGN: the wind y-axis states that positive drift is right', async () => {
    await renderSweepCharts(makeSweepResultList(), 'wind');
    const yTitles = MockChart.mock.calls.map(c => c[1].options.scales.y.title.text);
    expect(yTitles[1]).toBe('Drift (cm) [+ = right]');
    expect(yTitles[0]).not.toContain('[+ = right]');
  });

  test('creates 3 charts, supports PNG callbacks, reuses in place, and handles load errors', async () => {
    const onExport = jest.fn();
    await renderSweepCharts(makeSweepResultList(), 'wind', { onExportPNG: onExport });
    expect(MockChart).toHaveBeenCalledTimes(3);
    document.querySelector('.export-btn[data-chart-id="sweepDropChart"]').click();
    expect(onExport).toHaveBeenCalledWith('sweepDropChart');

    // Reuse in place with animation enabled then disabled (>1000 pts)
    MockChart.mockClear();
    mockChartDestroy.mockClear();
    mockChartUpdate.mockClear();
    await renderSweepCharts(makeSweepResultList(2), 'altitude');
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartDestroy).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledWith(undefined);

    mockChartUpdate.mockClear();
    await renderSweepCharts(makeSweepResultList(250), 'temperature');
    expect(mockChartUpdate).toHaveBeenCalledWith('none');

    // Unknown param + missing onExportPNG callback
    _resetChartState();
    await renderSweepCharts(makeSweepResultList(), 'unknown');
    document.querySelector('.export-btn[data-chart-id="sweepDropChart"]').click();

    // Chart load error
    _resetChartState();
    MockChart.register.mockImplementationOnce(() => { throw new Error('offline'); });
    await renderSweepCharts(makeSweepResultList(), 'wind');
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the chart library");
  });
});

describe('runSweep & clearSweep', () => {
  test('runSweep handles empty selection, missing bullet, success, abort, and errors', async () => {
    await runSweep({ selectedIds: new Set(), getBulletById: () => makeBullet() });
    expect(simulateAsync).not.toHaveBeenCalled();

    await runSweep({ selectedIds: null, getBulletById: () => makeBullet() });
    expect(simulateAsync).not.toHaveBeenCalled();

    // Missing bullet with button present and absent
    await runSweep({ selectedIds: new Set(['missing']), getBulletById: () => null });
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
    document.getElementById('sweepBtn').remove();
    await runSweep({ selectedIds: new Set(['missing']), getBulletById: () => null });

    // Success with #sweepBtn and #clearSweepBtn present resets button label and shows Clear button
    buildSweepDOM();
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
    });
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');

    // Success without sweepBtn / sweepParam / clearSweepBtn / nextSignal / onSweepStateChange
    document.getElementById('sweepBtn').remove();
    document.getElementById('sweepParam').remove();
    document.getElementById('clearSweepBtn').remove();
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
    });
    expect(simulateAsync).toHaveBeenCalledTimes(10);

    // AbortError is silently ignored; aborted signal after Promise.all returns early
    buildSweepDOM();
    const ac = new AbortController();
    simulateAsync.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
      nextSignal: () => ac.signal,
    });
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('⏳ SWEEPING...');

    ac.abort();
    const stateSpy = jest.fn();
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
      nextSignal: () => ac.signal,
      onSweepStateChange: stateSpy,
    });
    expect(stateSpy).not.toHaveBeenCalled();

    // TrajectoryInputError resets button text and logs warning (with and without #sweepBtn)
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too big'));
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
    });
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
    expect(warnSpy).toHaveBeenCalled();

    document.getElementById('sweepBtn').remove();
    simulateAsync.mockRejectedValueOnce(new TrajectoryInputError('maxRangeMeters', 'too big'));
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
    });
  });

  test('clearSweep updates state, hides clearSweepBtn, and calls renderResults', async () => {
    await clearSweep();
    const renderResults = jest.fn().mockResolvedValue(undefined);
    const stateSpy = jest.fn();
    document.getElementById('clearSweepBtn').style.display = 'block';

    await clearSweep({
      lastResults: [makeSweepResultList()[0]],
      lastReq: null,
      renderResults,
      onSweepStateChange: stateSpy,
    });
    expect(stateSpy).toHaveBeenCalledWith(false, null);
    expect(document.getElementById('clearSweepBtn').style.display).toBe('none');
    expect(renderResults).toHaveBeenCalledWith([makeSweepResultList()[0]], {}, expect.any(AbortSignal));

    document.getElementById('clearSweepBtn').remove();
    await clearSweep({
      lastResults: [makeSweepResultList()[0]],
      lastReq: { zeroRangeMeters: 200 },
      renderResults,
    });
    expect(renderResults).toHaveBeenCalledWith([makeSweepResultList()[0]], { zeroRangeMeters: 200 }, expect.any(AbortSignal));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// B: buildSweepRequests (25 named contract tests)
// ─────────────────────────────────────────────────────────────────────────────

describe('B: buildSweepRequests', () => {
  const base = {
    bulletIds: ['orig'],
    zeroRangeMeters: 100,
    maxRangeMeters: 500,
    stepMeters: 25,
    windSpeedKph: 0,
    windDirectionDeg: 90,
    altitudeMeters: 0,
    temperatureC: 15,
    sightHeightMm: 38.1,
    shootingAngleDegrees: 0,
    dragModel: 'G1',
  };

  test('B1: string arg gives 5 requests matching literal expectation; [id] deep-equals id', () => {
    const strResult = buildSweepRequests(base, 'wind', 'a');
    expect(strResult).toHaveLength(5);
    // Spot-check first and last
    expect(strResult[0]).toEqual({ ...base, bulletIds: ['a'], windSpeedKph: 0 });
    expect(strResult[4]).toEqual({ ...base, bulletIds: ['a'], windSpeedKph: 40 });
    // [id] deep-equals id
    expect(buildSweepRequests(base, 'wind', ['a'])).toEqual(strResult);
  });

  test('B2: array of 3 bullet IDs gives 15 requests in bullet-major order with correct step values', () => {
    const reqs = buildSweepRequests(base, 'wind', ['a', 'b', 'c']);
    expect(reqs).toHaveLength(15);
    // Bullet-major: first 5 for 'a', next 5 for 'b', last 5 for 'c'
    expect(reqs.slice(0, 5).map(r => r.bulletIds[0])).toEqual(['a', 'a', 'a', 'a', 'a']);
    expect(reqs.slice(5, 10).map(r => r.bulletIds[0])).toEqual(['b', 'b', 'b', 'b', 'b']);
    expect(reqs.slice(10, 15).map(r => r.bulletIds[0])).toEqual(['c', 'c', 'c', 'c', 'c']);
    // Step values cycle SWEEP_RANGES.wind
    expect(reqs.slice(0, 5).map(r => r.windSpeedKph)).toEqual(SWEEP_RANGES.wind);
    expect(reqs.slice(5, 10).map(r => r.windSpeedKph)).toEqual(SWEEP_RANGES.wind);
    expect(reqs.slice(10, 15).map(r => r.windSpeedKph)).toEqual(SWEEP_RANGES.wind);
  });

  test('B3: empty array returns []; baseReq is not mutated', () => {
    const frozen = Object.freeze({ ...base });
    expect(buildSweepRequests(frozen, 'wind', [])).toEqual([]);
    // A string call on frozen base should not throw (no mutation)
    expect(() => buildSweepRequests(frozen, 'wind', 'x')).not.toThrow();
    expect(frozen.bulletIds).toBe(base.bulletIds); // unchanged reference
  });

  test('B4: unknown param with array returns 5*N requests and overrides no param field', () => {
    const reqs = buildSweepRequests(base, 'unknown', ['a', 'b']);
    expect(reqs).toHaveLength(10);
    // No wind/altitude/temp field overridden from base
    reqs.forEach(r => {
      expect(r.windSpeedKph).toBe(base.windSpeedKph);
      expect(r.altitudeMeters).toBe(base.altitudeMeters);
      expect(r.temperatureC).toBe(base.temperatureC);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// R: renderSweepCharts
// ─────────────────────────────────────────────────────────────────────────────

describe('R: renderSweepCharts', () => {
  test('R1: single mode — untagged list gives pre-change dataset shape, no legend override, sweepMode single', async () => {
    const list = makeSweepResultList(); // untagged, no sweepBulletCount
    const ret = await renderSweepCharts(list, 'wind');
    expect(ret).toBe(true);
    expect(MockChart).toHaveBeenCalledTimes(3);

    const [, cfg] = MockChart.mock.calls[0];
    // No generateLabels override in single mode
    expect(cfg.options.plugins.legend.labels.generateLabels).toBeUndefined();
    // Datasets use SWEEP_COLORS and label without bullet name
    const ds = cfg.data.datasets;
    expect(ds).toHaveLength(5);
    expect(ds[0].borderColor).toBe(SWEEP_COLORS[0]);
    expect(ds[0].borderDash).toBeUndefined();
    expect(ds[0].bulletId).toBeUndefined();
    // Label is "<value> <unit>" not "<name> · <value>"
    expect(ds[0].label).not.toContain('·');
    // sweepMode stored on meta
    expect(_getChartMeta('sweepDropChart').sweepMode).toBe('single');
  });

  test('R2: multi mode — 2 bullets × 5 entries gives 10 datasets with correct color, dash, label, tags', async () => {
    const bulA = makeBullet('bull-a', 'Bullet A', '#ff0000');
    const bulB = makeBullet('bull-b', 'Bullet B', '#00ff00');
    const list = [
      ...SWEEP_RANGES.wind.map((_, s) => makeEntry(bulA, s)),
      ...SWEEP_RANGES.wind.map((_, s) => makeEntry(bulB, s)),
    ];

    await renderSweepCharts(list, 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3);

    const [, cfg] = MockChart.mock.calls[0];
    expect(cfg.data.datasets).toHaveLength(10);

    // First dataset: bullet A, step 0
    const ds0 = cfg.data.datasets[0];
    expect(ds0.bulletId).toBe('bull-a');
    expect(ds0.sweepStepIndex).toBe(0);
    expect(ds0.borderColor).toBe('#ff0000'); // colorFor with valid hexColor
    expect(ds0.borderDash).toEqual(SWEEP_STEP_DASHES[0]);
    expect(ds0.label).toContain('Bullet A');
    expect(ds0.label).toContain('·');

    // Step 1 dataset
    const ds1 = cfg.data.datasets[1];
    expect(ds1.sweepStepIndex).toBe(1);
    expect(ds1.borderDash).toEqual(SWEEP_STEP_DASHES[1]);

    // Subtitle ends with · 2 rounds
    const subEl = document.querySelector('.chart-subtitle');
    expect(subEl.textContent).toMatch(/· 2 rounds$/);

    // generateLabels is set for multi mode — call it to cover line 256
    const genLabels = cfg.options.plugins.legend.labels.generateLabels;
    expect(genLabels).toBeDefined();
    const mockChart0 = MockChart.mock.results[0].value;
    const legendItems = genLabels(mockChart0);
    expect(legendItems).toBeDefined();
    expect(legendItems.length).toBeGreaterThan(0);

    // sweepMode stored on meta
    expect(_getChartMeta('sweepDropChart').sweepMode).toBe('multi');
  });

  test('R3: sparse multi list — tags drive dash and step label, subtitle reflects max sweepBulletCount', async () => {
    const bulA = makeBullet('bull-a', 'Bullet A');
    const bulB = makeBullet('bull-b', 'Bullet B');
    // A steps 0 (no sweepBulletCount — covers ?? 1) and 3, B step 2
    const e0 = { ...makeEntry(bulA, 0), sweepBulletCount: undefined };
    const list = [e0, makeEntry(bulA, 3), makeEntry(bulB, 2)];

    await renderSweepCharts(list, 'wind');

    const [, cfg] = MockChart.mock.calls[0];
    expect(cfg.data.datasets).toHaveLength(3);

    // Step labels come from the tag, not array index
    expect(cfg.data.datasets[0].sweepStepIndex).toBe(0);
    expect(cfg.data.datasets[0].borderDash).toEqual(SWEEP_STEP_DASHES[0]);
    expect(cfg.data.datasets[1].sweepStepIndex).toBe(3);
    expect(cfg.data.datasets[1].borderDash).toEqual(SWEEP_STEP_DASHES[3]);
    expect(cfg.data.datasets[2].sweepStepIndex).toBe(2);
    expect(cfg.data.datasets[2].borderDash).toEqual(SWEEP_STEP_DASHES[2]);

    // Subtitle shows · 2 rounds even though only 3 entries present
    const subEl = document.querySelector('.chart-subtitle');
    expect(subEl.textContent).toMatch(/· 2 rounds$/);
  });

  test('R4: buildSweepLegendItems — bullets first, then steps; no duplicates; hidden flags; step pointStyle', () => {
    const datasets = [
      { bulletId: 'a', bulletName: 'A', borderColor: '#ff0000', sweepStepIndex: 0, sweepStepLabel: '0 km/h' },
      { bulletId: 'a', bulletName: 'A', borderColor: '#ff0000', sweepStepIndex: 1, sweepStepLabel: '10 km/h' },
      { bulletId: 'b', bulletName: 'B', borderColor: '#00ff00', sweepStepIndex: 0, sweepStepLabel: '0 km/h' },
      { bulletId: 'b', bulletName: 'B', borderColor: '#00ff00', sweepStepIndex: 1, sweepStepLabel: '10 km/h' },
      // Dataset with no bulletId or sweepStepIndex (covers the false branches of the && guards)
      { label: 'no-id-no-step' },
    ];
    const hidden = { bullets: new Set(['b']), steps: new Set([1]) };
    const items = buildSweepLegendItems(datasets, hidden, { stepSwatchColor: '#abc123' });

    // 2 bullet items + 2 step items (no-id entry is ignored)
    expect(items).toHaveLength(4);

    // Bullet items are first
    expect(items[0].sweepLegend.kind).toBe('bullet');
    expect(items[0].sweepLegend.bulletId).toBe('a');
    expect(items[0].text).toBe('A');
    expect(items[0].fillStyle).toBe('#ff0000');
    expect(items[0].hidden).toBe(false);
    expect(items[0].lineDash).toEqual([]);
    expect(items[0].pointStyle).toBe('circle');

    expect(items[1].sweepLegend.kind).toBe('bullet');
    expect(items[1].sweepLegend.bulletId).toBe('b');
    expect(items[1].hidden).toBe(true); // 'b' is in bullets set

    // Step items next
    expect(items[2].sweepLegend.kind).toBe('step');
    expect(items[2].sweepLegend.stepIndex).toBe(0);
    expect(items[2].pointStyle).toBe('line');
    expect(items[2].lineDash).toEqual(SWEEP_STEP_DASHES[0]);
    expect(items[2].hidden).toBe(false);
    expect(items[2].strokeStyle).toBe('#abc123');

    expect(items[3].sweepLegend.kind).toBe('step');
    expect(items[3].sweepLegend.stepIndex).toBe(1);
    expect(items[3].hidden).toBe(true); // step 1 in steps set
    expect(items[3].lineDash).toEqual(SWEEP_STEP_DASHES[1]);

    // applySweepVisibility: dataset with no bulletId is skipped (false branch of if guard)
    const mixed = [
      { bulletId: 'a', sweepStepIndex: 0, hidden: false },
      { label: 'no-bullet-id', hidden: false }, // no bulletId — skipped
    ];
    applySweepVisibility(mixed, { bullets: new Set(['a']), steps: new Set() });
    expect(mixed[0].hidden).toBe(true); // 'a' is hidden
    expect(mixed[1].hidden).toBe(false); // unchanged (no bulletId)
  });

  test('R5: legend onClick toggles bullet and step visibility; second click restores; both hidden stay hidden', async () => {
    const bulA = makeBullet('bull-a', 'Bullet A');
    const bulB = makeBullet('bull-b', 'Bullet B');
    const list = [
      makeEntry(bulA, 0), makeEntry(bulA, 1),
      makeEntry(bulB, 0), makeEntry(bulB, 1),
    ];
    await renderSweepCharts(list, 'wind');

    const [, cfg0] = MockChart.mock.calls[0]; // sweepDropChart config
    const onClick = cfg0.options.plugins.legend.onClick;
    expect(onClick).toBeDefined();
    const mockChart0 = MockChart.mock.results[0].value;

    // Toggle bullet 'bull-b' hidden
    onClick(null, { sweepLegend: { kind: 'bullet', bulletId: 'bull-b' } }, { chart: mockChart0 });
    expect(mockChartUpdate).toHaveBeenCalledTimes(1);
    mockChart0.data.datasets.filter(d => d.bulletId === 'bull-b').forEach(d => expect(d.hidden).toBe(true));
    mockChart0.data.datasets.filter(d => d.bulletId === 'bull-a').forEach(d => expect(d.hidden).toBe(false));

    // Toggle step 0 hidden
    mockChartUpdate.mockClear();
    onClick(null, { sweepLegend: { kind: 'step', stepIndex: 0 } }, { chart: mockChart0 });
    expect(mockChartUpdate).toHaveBeenCalledTimes(1);
    // bull-a step 0: only step hidden → hidden
    const aStep0 = mockChart0.data.datasets.find(d => d.bulletId === 'bull-a' && d.sweepStepIndex === 0);
    expect(aStep0.hidden).toBe(true);
    // bull-a step 1: nothing hidden → visible
    const aStep1 = mockChart0.data.datasets.find(d => d.bulletId === 'bull-a' && d.sweepStepIndex === 1);
    expect(aStep1.hidden).toBe(false);
    // bull-b step 0: both bullet and step hidden → hidden
    const bStep0 = mockChart0.data.datasets.find(d => d.bulletId === 'bull-b' && d.sweepStepIndex === 0);
    expect(bStep0.hidden).toBe(true);

    // Toggle bullet 'bull-b' back (restore bullet)
    mockChartUpdate.mockClear();
    onClick(null, { sweepLegend: { kind: 'bullet', bulletId: 'bull-b' } }, { chart: mockChart0 });
    // bull-b step 0: step 0 still hidden
    expect(bStep0.hidden).toBe(true);
    // bull-b step 1: both cleared → visible
    const bStep1 = mockChart0.data.datasets.find(d => d.bulletId === 'bull-b' && d.sweepStepIndex === 1);
    expect(bStep1.hidden).toBe(false);
  });

  test('R6: mode switch single→multi rebuilds, multi→multi reuses, multi→single rebuilds', async () => {
    const bulA = makeBullet('ma', 'MA');
    const bulB = makeBullet('mb', 'MB');
    const multiList = () => [makeEntry(bulA, 0), makeEntry(bulB, 0)];

    // Start: single mode
    await renderSweepCharts(makeSweepResultList(), 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3);
    MockChart.mockClear();
    mockChartDestroy.mockClear();

    // Single → multi: rebuilds
    await renderSweepCharts(multiList(), 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3);
    expect(mockChartDestroy).toHaveBeenCalled();

    MockChart.mockClear();
    mockChartDestroy.mockClear();

    // Multi → multi: reuses in place
    await renderSweepCharts(multiList(), 'wind');
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartDestroy).not.toHaveBeenCalled();

    MockChart.mockClear();
    mockChartDestroy.mockClear();

    // Multi → single: rebuilds
    await renderSweepCharts(makeSweepResultList(), 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3);
    expect(mockChartDestroy).toHaveBeenCalled();
  });

  test('R7: sweepHidden survives in-place multi reuse; cleared on rebuild to single', async () => {
    const bulA = makeBullet('ha', 'HA');
    const bulB = makeBullet('hb', 'HB');
    const multiList = () => [makeEntry(bulA, 0), makeEntry(bulB, 0)];

    await renderSweepCharts(multiList(), 'wind');

    // Hide bullet 'ha'
    const meta = _getChartMeta('sweepDropChart');
    expect(meta.sweepHidden).toBeDefined();
    meta.sweepHidden.bullets.add('ha');

    // In-place reuse: sweepHidden persists and applies
    await renderSweepCharts(multiList(), 'wind');
    expect(mockChartDestroy).not.toHaveBeenCalled();
    const chart0 = MockChart.mock.results[0].value;
    const haDs = chart0.data.datasets.find(d => d.bulletId === 'ha');
    expect(haDs.hidden).toBe(true);

    // Rebuild (switch to single): sweepHidden is cleared
    await renderSweepCharts(makeSweepResultList(), 'wind');
    expect(_getChartMeta('sweepDropChart').sweepHidden).toBeUndefined();
  });

  test('R8: aborted signal returns false without touching chartContainer; success returns true; load failure returns false', async () => {
    // Success returns true
    expect(await renderSweepCharts(makeSweepResultList(), 'wind')).toBe(true);

    // Aborted signal returns false; chartContainer not modified
    const ac = new AbortController();
    ac.abort();
    MockChart.mockClear();
    const cc = document.getElementById('chartContainer');
    cc.innerHTML = 'MARKER';
    const abortRet = await renderSweepCharts(makeSweepResultList(), 'wind', { signal: ac.signal });
    expect(abortRet).toBe(false);
    expect(MockChart).not.toHaveBeenCalled();
    expect(cc.innerHTML).toBe('MARKER');

    // Chart load failure returns false and shows error
    _resetChartState();
    MockChart.register.mockImplementationOnce(() => { throw new Error('offline'); });
    expect(await renderSweepCharts(makeSweepResultList(), 'wind')).toBe(false);
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the chart library");
  });

  test('R9: valid custom hexColor is used; invalid hexColor falls back through colorFor', async () => {
    const bulValid = makeBullet('custom-valid', 'Valid', '#abcdef');
    // 308-win-168gr has catalog color #F97316 and no valid hexColor provided
    const bulInvalid = makeBullet('308-win-168gr', 'Invalid Hex', 'not-hex');
    const list = [makeEntry(bulValid, 0), makeEntry(bulInvalid, 1)];

    await renderSweepCharts(list, 'wind');
    const [, cfg] = MockChart.mock.calls[0];
    expect(cfg.data.datasets[0].borderColor).toBe('#abcdef');
    expect(cfg.data.datasets[1].borderColor).toBe('#F97316'); // catalog fallback
  });

  test('R10: imperial unitSystem gives imperial step labels in multi mode', async () => {
    const bulA = makeBullet('imp-a', 'ImpA');
    const list = [makeEntry(bulA, 0), makeEntry(bulA, 1)];

    await renderSweepCharts(list, 'wind', { unitSystem: 'imperial' });
    const [, cfg] = MockChart.mock.calls[0];
    const ds = cfg.data.datasets;
    // Wind in imperial is mph
    expect(ds[0].sweepStepLabel).toContain('mph');
    expect(ds[0].label).toContain('mph');
    expect(ds[1].sweepStepLabel).toContain('mph');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S: runSweep multi-bullet
// ─────────────────────────────────────────────────────────────────────────────

describe('S: runSweep multi-bullet', () => {
  test('S1: single selection — 5 simulateAsync calls, untagged state entries, SWEEP_COLORS datasets', async () => {
    const stateSpy = jest.fn();
    await runSweep({
      selectedIds: new Set(['308-win-168gr']),
      getBulletById: () => makeBullet(),
      onSweepStateChange: stateSpy,
    });

    expect(simulateAsync).toHaveBeenCalledTimes(5);
    expect(stateSpy).toHaveBeenCalledWith(true, expect.any(Array));

    // Entries are untagged (legacy single path)
    const results = stateSpy.mock.calls[0][1];
    expect(results).toHaveLength(5);
    results.forEach(r => {
      expect(r.sweepStepIndex).toBeUndefined();
      expect(r.sweepBulletCount).toBeUndefined();
    });

    // Datasets use SWEEP_COLORS, no borderDash
    const [, cfg] = MockChart.mock.calls[0];
    cfg.data.datasets.forEach((ds, i) => {
      expect(ds.borderColor).toBe(SWEEP_COLORS[i % SWEEP_COLORS.length]);
      expect(ds.borderDash).toBeUndefined();
    });
  });

  test('S2: 2 bullets — 10 simulateAsync calls, onSweepStateChange once with 10 tagged entries in bullet-major order', async () => {
    const bulA = makeBullet('sa', 'SA');
    const bulB = makeBullet('sb', 'SB');
    const stateSpy = jest.fn();

    await runSweep({
      selectedIds: new Set(['sa', 'sb']),
      getBulletById: id => id === 'sa' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    expect(simulateAsync).toHaveBeenCalledTimes(10);
    expect(stateSpy).toHaveBeenCalledTimes(1);

    const final = stateSpy.mock.calls[0][1];
    expect(final).toHaveLength(10);
    final.forEach(e => {
      expect(e.sweepBulletCount).toBe(2);
      expect(typeof e.sweepStepIndex).toBe('number');
    });

    // Bullet-major: first 5 for 'sa', next 5 for 'sb'
    final.slice(0, 5).forEach((e, i) => {
      expect(e.bullet.id).toBe('sa');
      expect(e.sweepStepIndex).toBe(i);
    });
    final.slice(5).forEach((e, i) => {
      expect(e.bullet.id).toBe('sb');
      expect(e.sweepStepIndex).toBe(i);
    });

    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');

    // Unknown sweepParam in multi path covers SWEEP_RANGES[param]?.length ?? 5 (line 355)
    _resetChartState();
    simulateAsync.mockClear();
    document.getElementById('sweepParam').value = 'unknownForCoverage';
    await runSweep({
      selectedIds: new Set(['sa', 'sb']),
      getBulletById: id => id === 'sa' ? bulA : bulB,
    });
    expect(simulateAsync).toHaveBeenCalledTimes(10); // 5 steps × 2 bullets

    // Also run with no sweepBtn / no clearSweepBtn (covers null-btn branches in multi path)
    document.getElementById('sweepBtn').remove();
    document.getElementById('clearSweepBtn').remove();
    simulateAsync.mockClear();
    await runSweep({
      selectedIds: new Set(['sa', 'sb']),
      getBulletById: id => id === 'sa' ? bulA : bulB,
    });
    expect(simulateAsync).toHaveBeenCalledTimes(10);
  });

  test('S3: progressive rendering — partial snap renders before all settle; final order is bullet-major/step ascending', async () => {
    const bulA = makeBullet('pa', 'PA');
    const bulB = makeBullet('pb', 'PB');
    const stateSpy = jest.fn();

    const resolvers = [];
    simulateAsync.mockImplementation(() => new Promise(r => resolvers.push(r)));

    const sweepPromise = runSweep({
      selectedIds: new Set(['pa', 'pb']),
      getBulletById: id => id === 'pa' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    // All 10 simulateAsync calls happen synchronously (map before first await)
    expect(resolvers).toHaveLength(10);

    // Resolve B step 4 first (slot index 9: pb at position 5+4=9)
    resolvers[9]({ ...makeResult(bulB) });
    await drain(); // let all microtasks run including chart creation

    // Partial chart was created, state not yet called
    expect(MockChart).toHaveBeenCalled();
    expect(MockChart.mock.calls[0][1].data.datasets).toHaveLength(1);
    expect(stateSpy).not.toHaveBeenCalled();

    // Resolve remaining in arbitrary order
    for (const idx of [3, 7, 1, 0, 8, 5, 2, 6, 4]) {
      const b = idx < 5 ? bulA : bulB;
      resolvers[idx]({ ...makeResult(b) });
    }

    await sweepPromise;

    expect(stateSpy).toHaveBeenCalledTimes(1);
    const final = stateSpy.mock.calls[0][1];
    expect(final).toHaveLength(10);

    // Final order: bullet-major, step ascending
    final.slice(0, 5).forEach((e, i) => {
      expect(e.bullet.id).toBe('pa');
      expect(e.sweepStepIndex).toBe(i);
    });
    final.slice(5).forEach((e, i) => {
      expect(e.bullet.id).toBe('pb');
      expect(e.sweepStepIndex).toBe(i);
    });
  });

  test('S4: R-IMM — resolved objects are not mutated; tagged entries are copies (not same reference)', async () => {
    const bulA = makeBullet('ia', 'IA');
    const bulB = makeBullet('ib', 'IB');
    const stateSpy = jest.fn();

    const resolved = [];
    simulateAsync.mockImplementation((bullet, params) => {
      const r = { ...makeResult(bullet), request: params };
      resolved.push(r);
      return Promise.resolve(r);
    });

    await runSweep({
      selectedIds: new Set(['ia', 'ib']),
      getBulletById: id => id === 'ia' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    const final = stateSpy.mock.calls[0][1];

    // Resolved mock objects are not mutated
    resolved.forEach(obj => {
      expect(obj.sweepStepIndex).toBeUndefined();
      expect(obj.sweepBulletCount).toBeUndefined();
    });

    // Tagged entries are copies (different reference)
    final.forEach(entry => {
      expect(resolved).not.toContain(entry);
      expect(entry.sweepStepIndex).toBeDefined();
      expect(entry.sweepBulletCount).toBeDefined();
    });
  });

  test('S5: abort mid-flight — no state change, label stays SWEEPING', async () => {
    const bulA = makeBullet('fla', 'FLA');
    const bulB = makeBullet('flb', 'FLB');
    const stateSpy = jest.fn();
    const ac = new AbortController();

    const resolvers = [];
    simulateAsync.mockImplementation(() => new Promise(r => resolvers.push(r)));

    const sweepPromise = runSweep({
      selectedIds: new Set(['fla', 'flb']),
      getBulletById: id => id === 'fla' ? bulA : bulB,
      onSweepStateChange: stateSpy,
      nextSignal: () => ac.signal,
    });

    // Resolve first task so drain starts
    resolvers[0]({ ...makeResult(bulA) });
    await Promise.resolve(); // let resolve handler run + drain start

    // Abort the signal
    ac.abort();

    // Record render counts — guards at :389 and :366 must prevent any further chart activity
    const chartCountAfterAbort = MockChart.mock.calls.length;
    const updateCountAfterAbort = mockChartUpdate.mock.calls.length;

    // Resolve remaining (resolve handlers see aborted() = true, skip)
    for (let i = 1; i < 10; i++) {
      resolvers[i]({ ...makeResult(i < 5 ? bulA : bulB) });
    }

    await sweepPromise;

    expect(stateSpy).not.toHaveBeenCalled();
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('⏳ SWEEPING...');
    expect(MockChart.mock.calls.length).toBe(chartCountAfterAbort);
    expect(mockChartUpdate.mock.calls.length).toBe(updateCountAfterAbort);
  });

  test('S5b: pagehide AbortError after one resolve — drain stops, no further render passes', async () => {
    const bulA = makeBullet('ppa', 'PPA');
    const bulB = makeBullet('ppb', 'PPB');
    const stateSpy = jest.fn();

    const resolvers = [];
    const rejecters = [];
    simulateAsync.mockImplementation(
      () => new Promise((r, j) => { resolvers.push(r); rejecters.push(j); }),
    );

    const sweepPromise = runSweep({
      selectedIds: new Set(['ppa', 'ppb']),
      getBulletById: id => id === 'ppa' ? bulA : bulB,
      onSweepStateChange: stateSpy,
      // No nextSignal — only sawAbortError path exercises drain !aborted() guard
    });

    expect(resolvers).toHaveLength(10);

    // Resolve two tasks and reject a third with AbortError in the same tick,
    // before the first internal drain() completes. Task 0's callback starts the
    // drain loop and suspends at `await renderSweepCharts`. Tasks 1 and 2 then
    // run as microtasks: task 1 sets dirty=true, task 2 sets sawAbortError=true.
    // When renderSweepCharts returns (3 charts created), the loop guard
    // `while (dirty && !aborted())` is false — guard fires, no second pass.
    resolvers[0]({ ...makeResult(bulA) });
    resolvers[1]({ ...makeResult(bulA) });
    rejecters[2](Object.assign(new Error('page hiding'), { name: 'AbortError' }));

    // Settle remaining — resolve handlers see aborted()=true and skip
    for (let i = 3; i < 10; i++) {
      resolvers[i]({ ...makeResult(i < 5 ? bulA : bulB) });
    }

    await sweepPromise;

    // Exactly one render pass: 3 charts created, no second-pass update calls
    expect(MockChart.mock.calls.length).toBe(3);
    expect(mockChartUpdate.mock.calls.length).toBe(0);
    expect(stateSpy).not.toHaveBeenCalled();
  });

  test('S6: AbortError rejection without signal abort (pagehide) — no state change, label stays SWEEPING', async () => {
    const bulA = makeBullet('pga', 'PGA');
    const bulB = makeBullet('pgb', 'PGB');
    const stateSpy = jest.fn();

    // First task rejects with AbortError (pagehide scenario — no actual signal abort)
    simulateAsync.mockRejectedValueOnce(
      Object.assign(new Error('page hiding'), { name: 'AbortError' }),
    );

    await runSweep({
      selectedIds: new Set(['pga', 'pgb']),
      getBulletById: id => id === 'pga' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    expect(stateSpy).not.toHaveBeenCalled();
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('⏳ SWEEPING...');
  });

  test('S7: partial failure — TrajectoryInputError logs warn, state has 9 entries, charts show 9 datasets', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const bulA = makeBullet('pfa', 'PFA');
    const bulB = makeBullet('pfb', 'PFB');
    const stateSpy = jest.fn();

    let callIdx = 0;
    simulateAsync.mockImplementation((bullet, params) => {
      callIdx++;
      if (callIdx === 6) {
        // 6th call = slot index 5 (bulB step 0) — fails
        return Promise.reject(new TrajectoryInputError('maxRangeMeters', 'too big'));
      }
      return Promise.resolve({ ...makeResult(bullet), request: params });
    });

    await runSweep({
      selectedIds: new Set(['pfa', 'pfb']),
      getBulletById: id => id === 'pfa' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    expect(console.warn).toHaveBeenCalled();
    expect(stateSpy).toHaveBeenCalledWith(true, expect.any(Array));
    expect(stateSpy.mock.calls[0][1]).toHaveLength(9);
    // Last render has 9 results in meta
    expect(_getChartMeta('sweepDropChart').results).toHaveLength(9);

    // Null rejection covers err?.name optional-chaining false branch (line 396)
    _resetChartState();
    simulateAsync.mockClear();
    simulateAsync.mockRejectedValueOnce(null); // null error — err?.name = undefined
    const stateSpy2 = jest.fn();
    await runSweep({
      selectedIds: new Set(['pfa', 'pfb']),
      getBulletById: id => id === 'pfa' ? bulA : bulB,
      onSweepStateChange: stateSpy2,
    });
    // 9 successful + 1 null rejection → 9 entries
    expect(stateSpy2.mock.calls[0][1]).toHaveLength(9);
  });

  test('S8: all tasks fail — label resets to SWEEP, no state change, no charts created', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const bulA = makeBullet('afa', 'AFA');
    const bulB = makeBullet('afb', 'AFB');
    const stateSpy = jest.fn();

    simulateAsync.mockRejectedValue(new TrajectoryInputError('maxRangeMeters', 'all fail'));

    await runSweep({
      selectedIds: new Set(['afa', 'afb']),
      getBulletById: id => id === 'afa' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    expect(stateSpy).not.toHaveBeenCalled();
    expect(MockChart).not.toHaveBeenCalled();
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');

    // No sweepBtn — covers if (btn) false branch when final.length === 0
    document.getElementById('sweepBtn').remove();
    simulateAsync.mockClear();
    simulateAsync.mockRejectedValue(new TrajectoryInputError('maxRangeMeters', 'all fail again'));
    await runSweep({
      selectedIds: new Set(['afa', 'afb']),
      getBulletById: id => id === 'afa' ? bulA : bulB,
    });
    // No crash
  });

  test('S9: 1 of 2 missing → single path (5 calls, SWEEP_COLORS); both missing → reset label, 0 calls', async () => {
    const bulA = makeBullet('msa', 'MSA');

    // 2 selected, 1 missing → single path
    await runSweep({
      selectedIds: new Set(['msa', 'missing']),
      getBulletById: id => id === 'msa' ? bulA : null,
    });

    expect(simulateAsync).toHaveBeenCalledTimes(5);
    const [, cfg] = MockChart.mock.calls[0];
    cfg.data.datasets.forEach((ds, i) => {
      expect(ds.borderColor).toBe(SWEEP_COLORS[i % SWEEP_COLORS.length]);
    });

    simulateAsync.mockClear();
    MockChart.mockClear();

    // Both missing → reset label, 0 calls
    await runSweep({
      selectedIds: new Set(['miss1', 'miss2']),
      getBulletById: () => null,
    });

    expect(simulateAsync).not.toHaveBeenCalled();
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
  });

  test('S10: coalescing — same-tick resolutions give ≤ 2 render passes; final meta has 10 results', async () => {
    const bulA = makeBullet('ca', 'CA');
    const bulB = makeBullet('cb', 'CB');

    // Default mock resolves instantly (all in same microtask batch)
    await runSweep({
      selectedIds: new Set(['ca', 'cb']),
      getBulletById: id => id === 'ca' ? bulA : bulB,
    });

    // Render passes: creates/3 + updates/3
    // With same-tick resolutions: at most 2 passes (1 partial + 1 final)
    const creates = MockChart.mock.calls.length / 3;
    const updates = mockChartUpdate.mock.calls.length / 3;
    expect(creates + updates).toBeLessThanOrEqual(2);

    // Final meta has all 10 results
    expect(_getChartMeta('sweepDropChart').results).toHaveLength(10);
  });

  test('S11: pre-aborted signal — AbortError rejections, no renders, no state change, label not reset', async () => {
    const bulA = makeBullet('prea', 'PreA');
    const bulB = makeBullet('preb', 'PreB');
    const stateSpy = jest.fn();
    const ac = new AbortController();
    ac.abort();

    simulateAsync.mockRejectedValue(
      Object.assign(new Error('aborted'), { name: 'AbortError' }),
    );

    await runSweep({
      selectedIds: new Set(['prea', 'preb']),
      getBulletById: id => id === 'prea' ? bulA : bulB,
      onSweepStateChange: stateSpy,
      nextSignal: () => ac.signal,
    });

    expect(stateSpy).not.toHaveBeenCalled();
    expect(MockChart).not.toHaveBeenCalled();
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('⏳ SWEEPING...');
  });

  test('S13: multi-path chart-load failure — renderFailed, state has all results, label resets, no retry', async () => {
    const bulA = makeBullet('cla', 'CLA');
    const bulB = makeBullet('clb', 'CLB');
    const stateSpy = jest.fn();

    const resolvers = [];
    simulateAsync.mockImplementation(() => new Promise(r => resolvers.push(r)));

    // One failure: shared by _warmChart (swallowed) and drain→renderSweepCharts via
    // the cached rejected _chartModPromise. A single throw is enough; a second queued
    // throw would be consumed by the :370 mutant's retry, masking the missing guard.
    MockChart.register
      .mockImplementationOnce(() => { throw new Error('offline'); });

    const sweepPromise = runSweep({
      selectedIds: new Set(['cla', 'clb']),
      getBulletById: id => id === 'cla' ? bulA : bulB,
      onSweepStateChange: stateSpy,
    });

    expect(resolvers).toHaveLength(10);

    // Resolve first task → triggers drain → chart load fails → renderFailed=true
    resolvers[0]({ ...makeResult(bulA) });
    await drain(); // _warmChart failure swallowed; drain failure sets renderFailed=true

    // Error message shown; Chart ctor never called (register threw before ctor)
    expect(document.getElementById('simulationError').textContent)
      .toContain("Couldn't load the chart library");
    expect(MockChart).not.toHaveBeenCalled();

    const chartCountAfterFail = MockChart.mock.calls.length;
    const updateCountAfterFail = mockChartUpdate.mock.calls.length;

    // Resolve remaining — renderFailed=true prevents new drain loops
    for (let i = 1; i < 10; i++) {
      resolvers[i]({ ...makeResult(i < 5 ? bulA : bulB) });
    }

    await sweepPromise;

    // Chart library not retried after renderFailed
    expect(MockChart.mock.calls.length).toBe(chartCountAfterFail);
    expect(mockChartUpdate.mock.calls.length).toBe(updateCountAfterFail);
    // register called exactly once — the :370 and :377 mutants retry and call it again
    expect(MockChart.register).toHaveBeenCalledTimes(1);

    // State entered with every result (runSweep continues past renderFailed)
    expect(stateSpy).toHaveBeenCalledWith(true, expect.any(Array));
    expect(stateSpy.mock.calls[0][1]).toHaveLength(10);

    // Label resets and clear button shows
    expect(document.getElementById('sweepBtn').querySelector('span').textContent).toBe('SWEEP');
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-SWEEP-MULTI: Chart.js calls generateLabels inside the constructor
// ─────────────────────────────────────────────────────────────────────────────

/** Make the next `count` charts build their legend during construction and on update(), as Chart.js does. */
function useLegendBuildingChartMock(count = 3) {
  for (let i = 0; i < count; i++) {
    MockChart.mockImplementationOnce((_ctx, config) => {
      const chart = { data: config.data, options: config.options, destroy: mockChartDestroy };
      const buildLabels = () => {
        chart.legendItems = config.options.plugins.legend.labels.generateLabels(chart);
      };
      chart.update = jest.fn(buildLabels);
      buildLabels();
      return chart;
    });
  }
}

describe('multi-bullet legend callbacks', () => {
  const bulA = makeBullet('ctor-a', 'Ctor A', '#ff0000');
  const bulB = makeBullet('ctor-b', 'Ctor B', '#00ff00');
  const list = () => [makeEntry(bulA, 0), makeEntry(bulA, 1), makeEntry(bulB, 0), makeEntry(bulB, 1)];
  const legendEntry = (chart, text) => chart.legendItems.find(item => item.text === text);

  test('renders all three charts when generateLabels runs inside the constructor', async () => {
    useLegendBuildingChartMock();

    await expect(renderSweepCharts(list(), 'wind')).resolves.toBe(true);

    expect(MockChart).toHaveBeenCalledTimes(3);
    for (const { value: chart } of MockChart.mock.results) {
      expect(chart.legendItems.map(item => item.text)).toEqual(['Ctor A', 'Ctor B', '0 km/h', '10 km/h']);
    }
  });

  test('legend items carry the configured text color', async () => {
    useLegendBuildingChartMock();
    await renderSweepCharts(list(), 'wind');

    const [chart] = MockChart.mock.results.map(r => r.value);
    const { color } = chart.options.plugins.legend.labels;
    expect(color).toBeTruthy();
    chart.legendItems.forEach(item => expect(item.fontColor).toBe(color));
  });

  test('legend items default to a light text color', () => {
    const items = buildSweepLegendItems(
      [{ bulletId: 'a', bulletName: 'A', sweepStepIndex: 0, sweepStepLabel: '0 km/h' }],
      { bullets: new Set(), steps: new Set() },
    );
    expect(items.map(item => item.fontColor)).toEqual(['#c8dde8', '#c8dde8']);
  });

  test('toggling hides series on that chart only and survives chart reuse', async () => {
    useLegendBuildingChartMock();
    await renderSweepCharts(list(), 'wind');
    const [drop, wind] = MockChart.mock.results.map(r => r.value);
    const click = (chart, text) =>
      chart.options.plugins.legend.onClick(null, legendEntry(chart, text), { chart });

    click(drop, 'Ctor B');
    drop.update();
    wind.update();
    expect(legendEntry(drop, 'Ctor B').hidden).toBe(true);
    expect(legendEntry(wind, 'Ctor B').hidden).toBe(false);

    await renderSweepCharts(list(), 'wind');
    expect(MockChart).toHaveBeenCalledTimes(3); // reused, not rebuilt
    expect(legendEntry(drop, 'Ctor B').hidden).toBe(true);
    expect(drop.data.datasets.map(d => d.hidden)).toEqual([false, false, true, true]);
    expect(wind.data.datasets.map(d => d.hidden)).toEqual([false, false, false, false]);

    click(drop, 'Ctor B');
    expect(legendEntry(drop, 'Ctor B').hidden).toBe(false);
    expect(drop.data.datasets.map(d => d.hidden)).toEqual([false, false, false, false]);
  });

  test('runSweep with two bullets reaches sweep mode and shows Clear', async () => {
    useLegendBuildingChartMock();
    const stateSpy = jest.fn();

    await runSweep({
      selectedIds: new Set(['ctor-a', 'ctor-b']),
      getBulletById: id => (id === 'ctor-a' ? bulA : bulB),
      onSweepStateChange: stateSpy,
    });

    expect(stateSpy).toHaveBeenCalledWith(true, expect.any(Array));
    expect(document.getElementById('clearSweepBtn').style.display).toBe('block');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-STALE-TOOLS (clearSweep part): clearing cancels the sweep still running
// ─────────────────────────────────────────────────────────────────────────────

describe('clearSweep during a running sweep', () => {
  const bulletsById = {
    'run-a': makeBullet('run-a', 'Run A'),
    'run-b': makeBullet('run-b', 'Run B'),
  };
  const label = () => document.getElementById('sweepBtn').querySelector('span').textContent;
  const clearBtnDisplay = () => document.getElementById('clearSweepBtn').style.display;

  /** simulateAsync that stays pending until resolved by hand or its signal aborts. */
  function holdSimulations() {
    const pending = [];
    simulateAsync.mockImplementation((bullet, _params, options) => new Promise((resolve, reject) => {
      const signal = options?.signal;
      pending.push({ signal, resolve: () => resolve(makeResult(bullet)) });
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }));
    return pending;
  }

  test.each([
    ['one bullet', ['run-a']],
    ['two bullets', ['run-a', 'run-b']],
  ])('cancels the pending simulations and never enters sweep mode (%s)', async (_name, ids) => {
    const pending = holdSimulations();
    const stateSpy = jest.fn();
    const outer = new AbortController();

    const running = runSweep({
      selectedIds: new Set(ids),
      getBulletById: id => bulletsById[id],
      nextSignal: () => outer.signal,
      onSweepStateChange: stateSpy,
    });
    await clearSweep({ onSweepStateChange: stateSpy });
    pending.forEach(p => p.resolve());
    await running;

    expect(pending).toHaveLength(5 * ids.length);
    pending.forEach(p => expect(p.signal.aborted).toBe(true));
    expect(outer.signal.aborted).toBe(false); // a trajectory run's signal is left alone
    expect(stateSpy.mock.calls).toEqual([[false, null]]);
    expect(MockChart).not.toHaveBeenCalled();
    expect(label()).toBe('SWEEP');
    expect(clearBtnDisplay()).toBe('none');
  });

  test('draws nothing more after clearing a partly rendered multi-bullet sweep', async () => {
    const pending = holdSimulations();
    const stateSpy = jest.fn();

    const running = runSweep({
      selectedIds: new Set(['run-a', 'run-b']),
      getBulletById: id => bulletsById[id],
      onSweepStateChange: stateSpy,
    });
    pending[0].resolve();
    await drain();
    expect(MockChart).toHaveBeenCalledTimes(3);

    await clearSweep({ onSweepStateChange: stateSpy });
    pending.forEach(p => p.resolve());
    await running;

    expect(MockChart).toHaveBeenCalledTimes(3);
    expect(mockChartUpdate).not.toHaveBeenCalled();
    expect(stateSpy.mock.calls).toEqual([[false, null]]);
    expect(label()).toBe('SWEEP');
    expect(clearBtnDisplay()).toBe('none');
  });

  test('clearing while a single-bullet sweep is drawing skips the charts and keeps Clear hidden', async () => {
    let cleared;
    const stateSpy = jest.fn(active => {
      if (active) cleared = clearSweep({ onSweepStateChange: stateSpy });
    });

    await runSweep({
      selectedIds: new Set(['run-a']),
      getBulletById: id => bulletsById[id],
      onSweepStateChange: stateSpy,
    });
    await cleared;

    expect(stateSpy.mock.calls.map(([active]) => active)).toEqual([true, false]);
    expect(MockChart).not.toHaveBeenCalled();
    expect(label()).toBe('SWEEP');
    expect(clearBtnDisplay()).toBe('none');
  });

  test('a sweep started after clearing runs to completion', async () => {
    document.getElementById('sweepBtn').remove();
    await clearSweep(); // tolerates a missing Sweep button
    buildSweepDOM();
    const stateSpy = jest.fn();

    await runSweep({
      selectedIds: new Set(['run-a']),
      getBulletById: id => bulletsById[id],
      onSweepStateChange: stateSpy,
    });

    expect(stateSpy).toHaveBeenCalledWith(true, expect.any(Array));
    expect(MockChart).toHaveBeenCalledTimes(3);
    expect(clearBtnDisplay()).toBe('block');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-SWEEP-DRAG-TABLE: a sweep uses each bullet's own custom drag table
// ─────────────────────────────────────────────────────────────────────────────

describe('BUG-SWEEP-DRAG-TABLE: sweeps use the custom drag table', () => {
  const TABLE = [
    { mach: 0, cd: 0.25 }, { mach: 0.8, cd: 0.26 }, { mach: 1.2, cd: 0.45 },
    { mach: 2, cd: 0.38 }, { mach: 3, cd: 0.32 },
  ];
  const OTHER_TABLE = TABLE.map(p => ({ ...p, cd: p.cd * 1.1 }));
  const tableBullet = { ...makeBullet('tbl', 'Table bullet'), bulletDiameterMm: 7.82, customDragTable: TABLE };
  const otherTableBullet = { ...makeBullet('tbl2', 'Other table'), bulletDiameterMm: 7.82, customDragTable: OTHER_TABLE };
  const plainBullet = makeBullet('plain', 'Plain bullet');
  const emptyTableBullet = { ...makeBullet('empty', 'Empty table'), customDragTable: [] };
  const byId = { tbl: tableBullet, tbl2: otherTableBullet, plain: plainBullet, empty: emptyTableBullet };
  const base = {
    bulletIds: ['x'], zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
    windSpeedKph: 0, windDirectionDeg: 90, altitudeMeters: 0, temperatureC: 15,
    sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G7',
  };

  test('buildSweepRequests adds the table only for bullets that have a non-empty one', () => {
    const reqs = buildSweepRequests(base, 'wind', ['tbl', 'plain', 'empty'], id => byId[id]);
    expect(reqs).toHaveLength(15);
    reqs.slice(0, 5).forEach(r => expect(r.customDragTable).toBe(TABLE));
    reqs.slice(5).forEach(r => expect('customDragTable' in r).toBe(false));
    expect('customDragTable' in base).toBe(false);
  });

  test('coverage only (the no-lookup case passes without the fix): buildSweepRequests tolerates a lookup that finds nothing, and no lookup at all', () => {
    expect('customDragTable' in buildSweepRequests(base, 'wind', 'gone', () => undefined)[0]).toBe(false);
    expect('customDragTable' in buildSweepRequests(base, 'wind', 'tbl')[0]).toBe(false);
  });

  test.each([
    ['wind', 'windSpeedKph'],
    ['altitude', 'altitudeMeters'],
    ['temperature', 'temperatureC'],
  ])('a single-bullet %s sweep passes the table on every step', async (param, field) => {
    document.getElementById('sweepParam').value = param;
    await runSweep({ selectedIds: new Set(['tbl']), getBulletById: id => byId[id] });
    expect(simulateAsync).toHaveBeenCalledTimes(5);
    simulateAsync.mock.calls.forEach(([, req]) => {
      expect(req.customDragTable).toBe(TABLE);
      expect(req[field]).toBeDefined();
    });
  });

  test.each(['wind', 'altitude', 'temperature'])(
    'a multi-bullet %s sweep passes each bullet its own table, none for a plain bullet', async param => {
      document.getElementById('sweepParam').value = param;
      await runSweep({
        selectedIds: new Set(['tbl', 'plain', 'tbl2']),
        getBulletById: id => byId[id],
        lastReq: base,
      });
      expect(simulateAsync).toHaveBeenCalledTimes(15);
      const tables = simulateAsync.mock.calls.map(([bullet, req]) => [bullet.id, req.customDragTable]);
      tables.slice(0, 5).forEach(([id, t]) => { expect(id).toBe('tbl'); expect(t).toBe(TABLE); });
      tables.slice(5, 10).forEach(([id, t]) => { expect(id).toBe('plain'); expect(t).toBeUndefined(); });
      tables.slice(10).forEach(([id, t]) => { expect(id).toBe('tbl2'); expect(t).toBe(OTHER_TABLE); });
    },
  );

  test('a sweep over a custom bullet reports the custom model and sweeps the table, not the BC', async () => {
    const { simulate } = jest.requireActual('../app/physics/engine.ts');
    simulateAsync.mockImplementation((bullet, params) => Promise.resolve(simulate(bullet, params)));
    const stateSpy = jest.fn();
    const bullet = { ...tableBullet, muzzleVelocityMps: 820, bulletWeightGrams: 9.07 };
    await runSweep({ selectedIds: new Set(['tbl']), getBulletById: () => bullet, lastReq: base, onSweepStateChange: stateSpy });
    const [, results] = stateSpy.mock.calls[0];
    expect(results).toHaveLength(5);
    results.forEach(r => expect(r.dragModel).toBe('custom'));

    const noTable = simulate(bullet, { ...base, windSpeedKph: 0 });
    const withTable = simulate(bullet, { ...base, windSpeedKph: 0, customDragTable: TABLE });
    const swept = results[0].points.at(-1).dropCm;
    expect(swept).toBe(withTable.points.at(-1).dropCm);
    expect(swept).not.toBe(noTable.points.at(-1).dropCm);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// BUG-SWEEP-STATE: Clear Sweep with no results, and Clear's redraw vs a new sweep
// ─────────────────────────────────────────────────────────────────────────────

describe('BUG-SWEEP-STATE: sweep display and Clear', () => {
  test('Clear Sweep with no simulation removes the sweep charts and shows the empty state', async () => {
    await runSweep({ selectedIds: new Set(['a']), getBulletById: () => makeBullet('a', 'A') });
    expect(document.querySelectorAll('#chartContainer canvas')).toHaveLength(3);
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');

    await clearSweep({ lastResults: [], renderResults: jest.fn() });

    expect(document.querySelectorAll('#chartContainer canvas')).toHaveLength(0);
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
    expect(mockChartDestroy).toHaveBeenCalled();
  });

  test('Clear Sweep with results but no renderer also removes the sweep charts', async () => {
    await runSweep({ selectedIds: new Set(['a']), getBulletById: () => makeBullet('a', 'A') });
    await clearSweep({ lastResults: [makeSweepResultList()[0]] });
    expect(document.querySelectorAll('#chartContainer canvas')).toHaveLength(0);
  });

  test('coverage only: Clear Sweep tolerates a missing results container and empty state', async () => {
    document.getElementById('resultsContainer').remove();
    document.getElementById('emptyState').remove();
    await expect(clearSweep()).resolves.toBeUndefined();
  });

  test('clearing hands its redraw a signal that a new sweep aborts', async () => {
    let redrawSignal;
    const renderResults = jest.fn((_results, _req, signal) => { redrawSignal = signal; return Promise.resolve(); });
    await clearSweep({ lastResults: [makeSweepResultList()[0]], renderResults });
    expect(redrawSignal).toBeInstanceOf(AbortSignal);
    expect(redrawSignal.aborted).toBe(false);

    await runSweep({ selectedIds: new Set(['a']), getBulletById: () => makeBullet('a', 'A') });
    expect(redrawSignal.aborted).toBe(true);
  });

  test('a second Clear aborts the redraw of the first', async () => {
    const signals = [];
    const renderResults = jest.fn((_r, _q, signal) => { signals.push(signal); return Promise.resolve(); });
    await clearSweep({ lastResults: [makeSweepResultList()[0]], renderResults });
    await clearSweep({ lastResults: [makeSweepResultList()[0]], renderResults });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });
});
