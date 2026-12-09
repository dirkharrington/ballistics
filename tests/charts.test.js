const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

const { mountAppDOM } = require('./helpers/dom-fixture.js');
const {
  BULLET_COLORS, HEX_COLOR_RE, colorFor,
  TRAJECTORY_CHART_IDS, CHART_LOAD_ERROR_MSG,
  _loadChart, _warmChart,
  drawVLine, drawHLine, annotationPlugin, crosshairPlugin,
  _attachTouchForwarder, updateReadout, scheduleCrosshairSync,
  resetCrosshairState, toggleReadoutPin,
  _chartAnimation, _lineTension, renderStatCards,
  windChartSubtitle, buildChartConfig, renderCharts, destroyCharts,
  getChartThemePalette, _applyChartTheme, _observeChartCanvases, _teardownChartObserver,
  _getChartState, _resetChartState, _setCharts, _setChartEntry, _getChartMeta,
  _resetReadoutCache, syncModelPill,
  _detectUpdateMode,
} = require('../app/charts.js');

function buildChartsDOM() {
  mountAppDOM();
  document.getElementById('emptyState').style.display = 'block';
  document.getElementById('resultsContainer').style.display = 'none';
}

function makeResult(count = 3, overrides = {}) {
  const points = Array.from({ length: count }, (_, i) => ({
    rangeMeters: i * 100,
    dropCm: i === 0 ? 0 : -(i * 5),
    velocityMps: 800 - i * 30,
    energyJoules: 3500 - i * 300,
    windDriftCm: i * 2,
    timeOfFlightSec: i * 0.13,
  }));
  return {
    bullet: {
      id: '308-win-168gr',
      name: '.308 Win 168gr',
      muzzleVelocityMps: 807,
      muzzleEnergyJoules: 3552,
      ballisticCoefficient: 0.475,
      bulletWeightGrams: 10.89,
    },
    points,
    supersonicLimitMeters: 800,
    maxOrdinateCm: 4,
    maxOrdinateRangeMeters: 50,
    ...overrides,
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  document.documentElement.removeAttribute('data-theme');
  buildChartsDOM();
  _resetChartState();
  MockChart.mockClear();
  MockChart.register.mockClear();
  mockChartDestroy.mockClear();
  mockChartUpdate.mockClear();
  mockChartDraw.mockClear();
  delete window.matchMedia;
  delete global.IntersectionObserver;
});

afterEach(() => {
  _resetChartState();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('color helpers & constants', () => {
  test('BULLET_COLORS and colorFor resolve valid hex, built-in id, and fallback', () => {
    expect(BULLET_COLORS['308-win-168gr']).toBe('#F97316');
    expect(HEX_COLOR_RE.test('#abcdef')).toBe(true);
    expect(colorFor({ id: 'custom', hexColor: '#123456' })).toBe('#123456');
    expect(colorFor({ id: '308-win-168gr', hexColor: 'not-hex' })).toBe('#F97316');
    expect(colorFor({ id: 'unknown-round' })).toBe('#4ADE80');
    expect(TRAJECTORY_CHART_IDS).toHaveLength(5);
  });
});

describe('lazy chart loader', () => {
  test('_loadChart memoizes, resets on failure, and _warmChart swallows rejection', async () => {
    MockChart.register.mockImplementationOnce(() => { throw new Error('offline'); });
    await _warmChart();
    await expect(_loadChart()).resolves.toHaveProperty('Chart', MockChart);
    await expect(_loadChart()).resolves.toHaveProperty('Chart', MockChart);
    expect(MockChart.register).toHaveBeenCalledTimes(2);
  });
});

describe('plugins (annotationPlugin, crosshairPlugin) & touch forwarder', () => {
  function makeCtx() {
    return {
      save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(),
      moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn(),
      setLineDash: jest.fn(), fillText: jest.fn(),
    };
  }

  test('drawVLine, drawHLine, and annotationPlugin draw dashed annotations and clamp xScale.max', () => {
    const ctx = makeCtx();
    const chart = {
      ctx,
      scales: {
        x: { max: 500, getPixelForValue: jest.fn(v => v) },
        y: { getPixelForValue: jest.fn(v => v) },
      },
      chartArea: { top: 0, bottom: 100, left: 0, right: 500 },
    };
    annotationPlugin([]).afterDraw(chart);
    expect(ctx.stroke).not.toHaveBeenCalled();

    drawVLine(ctx, chart.scales.x, chart.chartArea, { value: 900, label: 'S', color: '#f00' });
    expect(chart.scales.x.getPixelForValue).toHaveBeenCalledWith(500);
    drawHLine(ctx, chart.scales.y, chart.chartArea, { value: 10, label: 'H', color: '#0f0' });

    annotationPlugin([
      { type: 'vertical', value: 100, label: 'V', color: '#fff' },
      { type: 'horizontal', value: 20, label: 'H', color: '#fff' },
    ]).afterDraw(chart);
    expect(ctx.fillText).toHaveBeenCalledTimes(4);
  });

  test('crosshairPlugin draws only when crosshairIndex and meta data point exist', () => {
    const ctx = makeCtx();
    const chart = {
      ctx,
      chartArea: { top: 0, bottom: 100 },
      getDatasetMeta: jest.fn(() => ({ data: [{ x: 10 }, { x: 40 }] })),
    };
    crosshairPlugin.afterDraw(chart);
    expect(ctx.stroke).not.toHaveBeenCalled();

    scheduleCrosshairSync(5, 'c1', [makeResult()]);
    crosshairPlugin.afterDraw(chart);
    expect(ctx.stroke).not.toHaveBeenCalled();

    scheduleCrosshairSync(1, 'c1', [makeResult()]);
    crosshairPlugin.afterDraw(chart);
    expect(ctx.strokeStyle).toContain('0.35');

    // Pin via buildChartConfig onClick & light-mode crosshair colour
    const cfg = buildChartConfig({ id: 'c1', yLabel: 'Drop' }, [{ data: [] }], [makeResult()]);
    cfg.options.onClick({}, [{ index: 1 }]);
    expect(document.getElementById('readoutPin').getAttribute('aria-pressed')).toBe('true');
    crosshairPlugin.afterDraw(chart);
    expect(ctx.strokeStyle).toContain('0.7');

    document.documentElement.setAttribute('data-theme', 'light');
    crosshairPlugin.afterDraw(chart);
    expect(ctx.strokeStyle).toContain('0.85');
    document.documentElement.removeAttribute('data-theme');
  });

  test('_attachTouchForwarder forwards single-touch touchstart/touchmove as mousemove and ignores multi-touch', () => {
    const canvas = document.createElement('canvas');
    const spy = jest.fn();
    canvas.addEventListener('mousemove', spy);
    _attachTouchForwarder(canvas);
    const moveEv = new Event('touchmove');
    moveEv.touches = [{ clientX: 12, clientY: 34 }];
    canvas.dispatchEvent(moveEv);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ clientX: 12, clientY: 34 }));

    const startEv = new Event('touchstart');
    startEv.touches = [{ clientX: 56, clientY: 78 }];
    canvas.dispatchEvent(startEv);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ clientX: 56, clientY: 78 }));

    const multiEv = new Event('touchstart');
    multiEv.touches = [{ clientX: 1, clientY: 2 }, { clientX: 3, clientY: 4 }];
    canvas.dispatchEvent(multiEv);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('updateReadout, crosshair sync, IntersectionObserver, and toggleReadoutPin', () => {
  test('updateReadout handles invalid index, sparse points, Elev holdovers, header parity, and cache rebuild', () => {
    const visibleHeaders = () => [...document.querySelectorAll('.readout-table thead th')].filter(th => !th.hidden).length;
    const visibleRowCells = idx => document.querySelectorAll('#readoutBody tr')[idx].querySelectorAll('td').length;

    const res = makeResult(4);
    res.points[0].coriolisDeflectionCm = 0.5;
    res.points[1].spinDriftCm = 1.5;
    res.points[1].coriolisDeflectionCm = -0.8;
    res.points[2].coriolisDeflectionCm = 1.2;
    res.points[3].dropCm = 10; // above LoS -> negative MOA / MRAD click-down
    const sparse = makeResult(2, { bullet: { id: '223-rem-55gr', name: '.223' } });
    // sparse has neither spinDriftCm nor coriolisDeflectionCm at index 1
    const pair = [res, sparse];

    updateReadout(pair, 99);
    expect(document.getElementById('rangeReadout').style.display).toBe('none');

    // Index 0 (muzzle): zero Elev holdover, coriolis active only
    updateReadout(pair, 0);
    expect(document.getElementById('readoutSpinHeader').hidden).toBe(true);
    expect(document.getElementById('readoutCorHeader').hidden).toBe(false);
    expect(visibleHeaders()).toBe(7);
    expect(visibleRowCells(0)).toBe(7);
    expect(visibleRowCells(1)).toBe(7);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('0.0 MOA / 0.0 MRAD');
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+0.5 cm');
    expect(document.querySelectorAll('#readoutBody tr')[1].textContent).toContain('—');

    // Index 1: both spin drift & coriolis on first bullet, sparse row lacks both ('—'), Elev positive
    updateReadout(pair, 1);
    expect(document.getElementById('rangeReadout').style.display).toBe('block');
    expect(document.getElementById('readoutSpinHeader').hidden).toBe(false);
    expect(document.getElementById('readoutCorHeader').hidden).toBe(false);
    expect(visibleHeaders()).toBe(8);
    expect(visibleRowCells(0)).toBe(8);
    expect(visibleRowCells(1)).toBe(8);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+1.7 MOA / +0.5 MRAD');
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+1.5 cm');
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('-0.8 cm');

    // Index 2: spinCell removed (absent on point 2), corCell stays attached, sparse row hidden
    updateReadout(pair, 2);
    expect(document.getElementById('readoutSpinHeader').hidden).toBe(true);
    expect(document.getElementById('readoutCorHeader').hidden).toBe(false);
    expect(visibleHeaders()).toBe(7);
    expect(visibleRowCells(0)).toBe(7);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+1.2 cm');
    expect(document.querySelectorAll('#readoutBody tr')[1].style.display).toBe('none');

    // Index 2 with spinDriftCm only & coriolis null
    res.points[2].spinDriftCm = 2.0;
    res.points[2].coriolisDeflectionCm = null;
    updateReadout(pair, 2);
    expect(document.getElementById('readoutSpinHeader').hidden).toBe(false);
    expect(document.getElementById('readoutCorHeader').hidden).toBe(true);
    expect(visibleHeaders()).toBe(7);
    expect(visibleRowCells(0)).toBe(7);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+2.0 cm');

    // Re-entering index 2 when spinCell is already attached covers parentNode === row true branch
    res.points[2].spinDriftCm = 2.5;
    updateReadout(pair, 2);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('+2.5 cm');

    // Index 3: neither spin nor coriolis, drop > 0 gives negative holdover
    updateReadout(pair, 3);
    expect(document.getElementById('readoutSpinHeader').hidden).toBe(true);
    expect(document.getElementById('readoutCorHeader').hidden).toBe(true);
    expect(visibleHeaders()).toBe(6);
    expect(visibleRowCells(0)).toBe(6);
    expect(document.querySelectorAll('#readoutBody tr')[0].textContent).toContain('-1.1 MOA / -0.3 MRAD');

    // Cache invalidation when tbody changes
    const freshTbody = document.createElement('tbody');
    freshTbody.id = 'readoutBody';
    document.getElementById('readoutBody').replaceWith(freshTbody);
    updateReadout([res], 0);
    expect(freshTbody.querySelectorAll('tr')).toHaveLength(1);
  });

  test('scheduleCrosshairSync coalesces rAF, handles null index, and IntersectionObserver defers hidden redraws', () => {
    const callbacks = [];
    global.IntersectionObserver = jest.fn(cb => ({
      observe: jest.fn(),
      disconnect: jest.fn(),
      trigger: entries => cb(entries),
    }));
    const c1 = document.createElement('canvas'); c1.id = 'dropChart';
    const c2 = document.createElement('canvas'); c2.id = 'velocityChart';
    const c3 = document.createElement('canvas'); c3.id = 'energyChart';
    document.body.append(c1, c2, c3);

    const drawFn = jest.fn();
    const updateOnlyChart = { update: jest.fn() };
    _setCharts({
      dropChart: { draw: jest.fn() },
      velocityChart: { draw: drawFn },
      energyChart: updateOnlyChart,
    });
    _observeChartCanvases(['dropChart', 'velocityChart', 'energyChart']);
    const ioInstance = global.IntersectionObserver.mock.results[0].value;
    // Mark velocityChart offscreen (energyChart stays visible and uses update('none'))
    ioInstance.trigger([{ target: c2, isIntersecting: false }]);

    const res = [makeResult(3)];
    scheduleCrosshairSync(1, 'dropChart', res);
    scheduleCrosshairSync(1, 'dropChart', res); // duplicate guard
    scheduleCrosshairSync(2, 'dropChart', res); // coalesce
    jest.runOnlyPendingTimers();

    expect(document.getElementById('readoutRange').textContent).toBe('200 m');
    expect(drawFn).not.toHaveBeenCalled();
    expect(updateOnlyChart.update).toHaveBeenCalledWith('none');
    expect(_getChartState()._dirtyCrosshairCharts.has('velocityChart')).toBe(true);

    // Scrolling velocityChart back into view flushes deferred draw
    ioInstance.trigger([{ target: c2, isIntersecting: true }]);
    expect(drawFn).toHaveBeenCalledTimes(1);
    expect(_getChartState()._dirtyCrosshairCharts.has('velocityChart')).toBe(false);

    // Dirty chart cleared before scrolling into view skips safely
    ioInstance.trigger([{ target: c3, isIntersecting: false }]);
    scheduleCrosshairSync(1, 'dropChart', res);
    jest.runOnlyPendingTimers();
    _setCharts({});
    ioInstance.trigger([{ target: c3, isIntersecting: true }]);
    expect(updateOnlyChart.update).toHaveBeenCalledTimes(1);

    // Null index hides panel
    scheduleCrosshairSync(null, 'dropChart', res);
    jest.runOnlyPendingTimers();
    expect(document.getElementById('rangeReadout').style.display).toBe('none');

    // toggleReadoutPin pins then unpins and syncs aria-pressed
    toggleReadoutPin();
    expect(_getChartState().crosshairPinned).toBe(true);
    expect(document.getElementById('readoutPin').textContent).toBe('UNPIN');
    expect(document.getElementById('readoutPin').getAttribute('aria-pressed')).toBe('true');
    toggleReadoutPin();
    expect(_getChartState().crosshairPinned).toBe(false);
    expect(document.getElementById('readoutPin').textContent).toBe('PIN');
    expect(document.getElementById('readoutPin').getAttribute('aria-pressed')).toBe('false');

    _teardownChartObserver();
  });
});

describe('chart performance helpers, stat cards, subtitle, buildChartConfig, and renderCharts', () => {
  test('_detectUpdateMode covers all modes and field checks', () => {
    // null/empty inputs → noop
    expect(_detectUpdateMode(null, null, 'metric', 'metric')).toBe('noop');

    const rA = makeResult(3, { bullet: { id: 'a', name: 'A', hexColor: '#ff0000', muzzleVelocityMps: 800, muzzleEnergyJoules: 3000, ballisticCoefficient: 0.4, bulletWeightGrams: 10 } });
    const rB = makeResult(3, { bullet: { id: 'b', name: 'B', hexColor: '#00ff00', muzzleVelocityMps: 900, muzzleEnergyJoules: 2000, ballisticCoefficient: 0.3, bulletWeightGrams: 7 } });

    // null prev/newResults covers the || [] fallback
    expect(_detectUpdateMode(null, [rA], 'metric', 'metric')).toBe('incremental');
    expect(_detectUpdateMode([rA], null, 'metric', 'metric')).toBe('incremental');

    // unit system change → full
    expect(_detectUpdateMode([rA], [rA], 'metric', 'imperial')).toBe('full');

    // name change → full
    const rArenamed = { ...rA, bullet: { ...rA.bullet, name: 'A2' } };
    expect(_detectUpdateMode([rA], [rArenamed], 'metric', 'metric')).toBe('full');

    // hexColor change → full
    const rArecolor = { ...rA, bullet: { ...rA.bullet, hexColor: '#0000ff' } };
    expect(_detectUpdateMode([rA], [rArecolor], 'metric', 'metric')).toBe('full');

    // supersonicLimitMeters change → full
    const rAsuper = { ...rA, supersonicLimitMeters: 999 };
    expect(_detectUpdateMode([rA], [rAsuper], 'metric', 'metric')).toBe('full');

    // maxOrdinateCm change → full
    const rAord = { ...rA, maxOrdinateCm: 99 };
    expect(_detectUpdateMode([rA], [rAord], 'metric', 'metric')).toBe('full');

    // maxOrdinateRangeMeters change → full
    const rAordR = { ...rA, maxOrdinateRangeMeters: 999 };
    expect(_detectUpdateMode([rA], [rAordR], 'metric', 'metric')).toBe('full');

    // points.length differs → full
    const rAlong = makeResult(5, { bullet: rA.bullet });
    expect(_detectUpdateMode([rA], [rAlong], 'metric', 'metric')).toBe('full');

    // dropCm changed → full
    const rAdrop = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, dropCm: -999 } : p) };
    expect(_detectUpdateMode([rA], [rAdrop], 'metric', 'metric')).toBe('full');

    // windDriftCm changed → full
    const rAwind = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, windDriftCm: 999 } : p) };
    expect(_detectUpdateMode([rA], [rAwind], 'metric', 'metric')).toBe('full');

    // spinDriftCm changed → full (twist rate edit)
    const rAspin = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, spinDriftCm: 11.9 } : p) };
    expect(_detectUpdateMode([rA], [rAspin], 'metric', 'metric')).toBe('full');

    // coriolisDeflectionCm changed → full (lat/az edit)
    const rAcor = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, coriolisDeflectionCm: 6.1 } : p) };
    expect(_detectUpdateMode([rA], [rAcor], 'metric', 'metric')).toBe('full');

    // energyJoules changed → full (weight edit)
    const rAenergy = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, energyJoules: 9999 } : p) };
    expect(_detectUpdateMode([rA], [rAenergy], 'metric', 'metric')).toBe('full');

    // velocityMps changed → full
    const rAvel = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, velocityMps: 1 } : p) };
    expect(_detectUpdateMode([rA], [rAvel], 'metric', 'metric')).toBe('full');

    // rangeMeters changed → full (step size or trajectory length edit)
    const rArange = { ...rA, points: rA.points.map((p, i) => i === 2 ? { ...p, rangeMeters: p.rangeMeters + 1 } : p) };
    expect(_detectUpdateMode([rA], [rArange], 'metric', 'metric')).toBe('full');

    // duplicate IDs in newResults → full (Map collapse)
    expect(_detectUpdateMode([rA], [rA, rA], 'metric', 'metric')).toBe('full');

    // 0-length points → noop (covers optional-chain null path)
    const rAempty  = { ...rA, points: [] };
    const rAempty2 = { ...rA, points: [] };
    expect(_detectUpdateMode([rAempty], [rAempty2], 'metric', 'metric')).toBe('noop');

    // same data → noop
    expect(_detectUpdateMode([rA], [rA], 'metric', 'metric')).toBe('noop');

    // bullet added → incremental
    expect(_detectUpdateMode([rA], [rA, rB], 'metric', 'metric')).toBe('incremental');

    // bullet removed → incremental
    expect(_detectUpdateMode([rA, rB], [rA], 'metric', 'metric')).toBe('incremental');
  });

  test('renderCharts: incremental add/remove paths use bulletId, noop refreshes meta', async () => {
    const rA = makeResult(3);
    const rB = makeResult(3, { bullet: { id: '223-rem-55gr',    name: '.223',       muzzleVelocityMps: 990, muzzleEnergyJoules: 1750, ballisticCoefficient: 0.2, bulletWeightGrams: 3.56 } });
    const rC = makeResult(3, { bullet: { id: '6-5creed-140gr',  name: '6.5 Creed',  muzzleVelocityMps: 850, muzzleEnergyJoules: 2900, ballisticCoefficient: 0.6, bulletWeightGrams: 9   } });
    // rFoo / rFooMoa: a bullet whose NAME is "Foo" and one named "Foo MOA" — the old suffix logic
    // would falsely delete "Foo MOA" when removing "Foo".  The new bulletId logic must not.
    const rFoo    = makeResult(3, { bullet: { id: 'foo-id',     name: 'Foo',     muzzleVelocityMps: 800, muzzleEnergyJoules: 3000, ballisticCoefficient: 0.4, bulletWeightGrams: 10 } });
    const rFooMoa = makeResult(3, { bullet: { id: 'foo-moa-id', name: 'Foo MOA', muzzleVelocityMps: 820, muzzleEnergyJoules: 3100, ballisticCoefficient: 0.45, bulletWeightGrams: 11 } });

    // Initial render: 2 bullets
    await renderCharts([rA, rB], {});
    expect(MockChart).toHaveBeenCalledTimes(5);
    MockChart.mockClear();
    mockChartUpdate.mockClear();

    // Add a third bullet (incremental): no new Chart instances, update('none') only
    await renderCharts([rA, rB, rC], {});
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledWith('none');
    // CHART-DIFF-L3: all dropChart datasets carry bulletId for active bullets
    const dropDsAfterAdd = _getChartState().charts['dropChart'].data.datasets;
    expect(dropDsAfterAdd.map(ds => ds.bulletId)).toEqual([rA.bullet.id, rB.bullet.id, rC.bullet.id]);

    // Remove a bullet (incremental): bulletId removal must not affect other bullets' datasets
    mockChartUpdate.mockClear();
    await renderCharts([rA, rC], {});
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledWith('none');
    // CHART-DIFF-L3: removed bullet's bulletId gone; remaining bullets intact
    const dropDsAfterRemove = _getChartState().charts['dropChart'].data.datasets;
    expect(dropDsAfterRemove.map(ds => ds.bulletId)).toEqual([rA.bullet.id, rC.bullet.id]);

    // "Foo" / "Foo MOA" name-collision guard: removing "Foo" must not remove "Foo MOA" datasets
    await renderCharts([rFoo, rFooMoa], {});
    MockChart.mockClear();
    mockChartUpdate.mockClear();
    // After remove rFoo (incremental), rFooMoa datasets must survive
    await renderCharts([rFooMoa], {});
    expect(MockChart).not.toHaveBeenCalled(); // still incremental, no full rebuild
    expect(mockChartUpdate).toHaveBeenCalledWith('none');
    // Verify rFooMoa's datasets were kept: meta must reference rFooMoa only
    expect(_getChartMeta('dropChart').results.some(r => r.bullet.id === 'foo-moa-id')).toBe(true);

    // Noop: same bullets, same data — datasets not rebuilt but charts still get update('none')
    // so annotation redraws stay current if result order changed.
    mockChartUpdate.mockClear();
    await renderCharts([rFooMoa], {});
    expect(mockChartUpdate).toHaveBeenCalledWith('none');
    // meta.results must still be refreshed in noop path
    expect(_getChartMeta('dropChart').results).toEqual([rFooMoa]);
  });

  test('UX-DOPE-WIND-SIGN: only the wind chart y-axis states that positive drift is right', async () => {
    await renderCharts([makeResult(3)], {});
    const { charts } = _getChartState();
    expect(charts.windChart.options.scales.y.title.text).toBe('Drift (cm) [+ = right]');
    expect(charts.dropChart.options.scales.y.title.text).not.toContain('[+ = right]');
  });

  test('CHART-DIFF-L3: windChart datasets group by series type (wind, spinDrift, coriolis)', async () => {
    const withAllDrift = (r) => ({
      ...r,
      points: r.points.map(p => ({ ...p, spinDriftCm: 0.5, coriolisDeflectionCm: 0.3 })),
    });
    const rX = withAllDrift(makeResult(3, { bullet: { id: 'x-id', name: 'X', hexColor: '#ff0000', muzzleVelocityMps: 800, muzzleEnergyJoules: 3000, ballisticCoefficient: 0.4, bulletWeightGrams: 10 } }));
    const rY = withAllDrift(makeResult(3, { bullet: { id: 'y-id', name: 'Y', hexColor: '#00ff00', muzzleVelocityMps: 850, muzzleEnergyJoules: 2900, ballisticCoefficient: 0.5, bulletWeightGrams: 11 } }));

    await renderCharts([rX, rY], {});
    const windDs = _getChartState().charts['windChart'].data.datasets;
    // 3 series × 2 bullets = 6 datasets
    expect(windDs).toHaveLength(6);
    // Order: all windDrift, then all spinDrift, then all coriolis (by series type, not per bullet)
    expect(windDs.map(ds => ds.bulletId)).toEqual(['x-id', 'y-id', 'x-id', 'y-id', 'x-id', 'y-id']);
    // Label assertions confirm series type — a spinDrift/Coriolis swap would fail here
    expect(windDs.map(ds => ds.label)).toEqual(['X', 'Y', 'X (spin drift)', 'Y (spin drift)', 'X (coriolis)', 'Y (coriolis)']);
  });

  test('_chartAnimation and _lineTension cover reduced motion and point thresholds', () => {
    expect(_lineTension(new Array(200))).toBe(0.3);
    expect(_lineTension(new Array(201))).toBe(0);
    expect(_chartAnimation([{ data: new Array(10) }])).toEqual({ duration: 250 });
    expect(_chartAnimation([{ data: new Array(1001) }])).toBe(false);

    window.matchMedia = jest.fn(() => ({ matches: true }));
    expect(_chartAnimation([{ data: new Array(5) }])).toBe(false);
  });

  test('renderStatCards and windChartSubtitle format data cleanly', () => {
    const wrap = document.createElement('div');
    renderStatCards([makeResult(2, { densityAltitudeMeters: 1200 }), makeResult(2)], wrap);
    expect(wrap.textContent).toContain('1200 m density alt');
    expect(windChartSubtitle({ windSpeedKph: 0 })).toBe('no wind');
    expect(windChartSubtitle({ windSpeedKph: 20 })).toBe('20 km/h from E');
    expect(windChartSubtitle({ windSpeedKph: 20, windDirectionDeg: 270 })).toBe('20 km/h from W');
  });

  test('S23-1: stat card shows Effective MV only when it differs from nominal', () => {
    const withBullet = extra => {
      const r = makeResult(2);
      r.bullet = { ...r.bullet, ...extra };
      return r;
    };
    const wrap = document.createElement('div');
    renderStatCards([withBullet({ muzzleVelocityMps: 810, nominalMuzzleVelocityMps: 800 })], wrap);
    expect(wrap.textContent).toContain('Effective MV');
    expect(wrap.textContent).toContain('810');
    const same = document.createElement('div');
    renderStatCards([withBullet({ nominalMuzzleVelocityMps: 800, muzzleVelocityMps: 800 }), makeResult(2)], same);
    expect(same.textContent).not.toContain('Effective MV');
  });

  test('buildChartConfig callbacks read _chartMeta or fallback results and handle empty click', () => {
    const res = [makeResult(3)];
    const cfg = buildChartConfig({ id: 'dropChart', yLabel: 'Drop' }, [{ data: [] }], res);
    cfg.options.onClick({}, []);
    expect(_getChartState().crosshairPinned).toBe(false);

    cfg.options.onHover({}, [{ index: 1 }]);
    cfg.options.onHover({}, []);
    cfg.options.onClick({}, [{ index: 1 }]);
    expect(_getChartState().crosshairPinned).toBe(true);
    cfg.options.onHover({}, [{ index: 2 }]); // ignored while pinned
    expect(_getChartState().crosshairIndex).toBe(1);
    cfg.options.onClick({}, [{ index: 1 }]); // unpin
    expect(_getChartState().crosshairPinned).toBe(false);
  });

  test('renderCharts creates 5 charts (with spin/coriolis), reuses in place, handles PNG click & Chart load failure', async () => {
    const res = makeResult(3);
    res.points[1].spinDriftCm = 1.1;
    res.points[1].coriolisDeflectionCm = 0.5;
    // Also test nullish fallback on spin/coriolis points
    const res2 = makeResult(3, { bullet: { id: '223-rem-55gr', name: '.223' } });

    const onExport = jest.fn();
    const out = await renderCharts([res, null, res2], { zeroRangeMeters: 100, windSpeedKph: 10, dragModel: 'G7' }, { onExportPNG: onExport });
    expect(out).toHaveLength(2);
    expect(MockChart).toHaveBeenCalledTimes(5);
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G7');

    // PNG buttons invoke callback
    document.querySelector('.export-btn[data-chart-id="dropChart"]').click();
    document.querySelector('.export-btn[data-chart-id="adjustChart"]').click();
    expect(onExport).toHaveBeenCalledWith('dropChart');
    expect(onExport).toHaveBeenCalledWith('adjustChart');

    // Reuse in place with default req & >1000 points
    MockChart.mockClear();
    mockChartDestroy.mockClear();
    mockChartUpdate.mockClear();
    const largeRes = makeResult(1005);
    await renderCharts([largeRes]);
    expect(MockChart).not.toHaveBeenCalled();
    expect(mockChartDestroy).not.toHaveBeenCalled();
    expect(mockChartUpdate).toHaveBeenCalledWith('none');

    // Reusing when animation is active
    mockChartUpdate.mockClear();
    await renderCharts([makeResult(3)], { zeroRangeMeters: 100, customDragTable: [{ mach: 0.5, cd: 0.2 }] });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: CUSTOM');
    expect(mockChartUpdate).toHaveBeenCalledWith(undefined);

    // Omitting onExportPNG still works cleanly on PNG click
    destroyCharts();
    await renderCharts([]);
    document.querySelector('.export-btn[data-chart-id="dropChart"]').click();

    // _applyChartTheme updates legend, scales (preserving yMrad drawOnChartArea: false), annotations, & tooltips
    const partialChart = {
      options: {
        plugins: { legend: { labels: {} } },
        scales: { bare: {} },
      },
      destroy: jest.fn(),
      update: jest.fn(),
    };
    const minimalChart = {
      options: {},
      destroy: jest.fn(),
      update: jest.fn(),
    };
    _setChartEntry('noOpts', { destroy: jest.fn(), update: jest.fn() }, { annotations: [{ label: 'SUPERSONIC ←', color: '#ff0' }] });
    _setChartEntry('minimal', minimalChart, undefined);
    _setChartEntry('extra', partialChart, { annotations: [{ label: 'SUPERSONIC ←', color: '#ff0' }, { label: 'MAX ORD', color: '#0ff' }] });
    _applyChartTheme('light');
    expect(partialChart.update).toHaveBeenCalledWith('none');
    expect(minimalChart.update).toHaveBeenCalledWith('none');
    expect(_getChartMeta('extra').annotations[0].color).toBe('#ff0');
    expect(_getChartMeta('extra').annotations[1].color).toBe(getChartThemePalette('light').maxOrdAnnotationColor);

    document.documentElement.setAttribute('data-theme', 'light');
    destroyCharts();
    await renderCharts([makeResult(3)], { zeroRangeMeters: 100 });
    const lightPalette = getChartThemePalette('light');
    expect(lightPalette).toEqual(getChartThemePalette());
    expect(document.getElementById('dropChart').dataset.legendColor).toBe(lightPalette.legendColor);
    expect(_getChartState().charts.dropChart.options.plugins.legend.labels.color).toBe(lightPalette.legendColor);
    expect(_getChartState().charts.adjustChart.options.scales.yMrad.grid).toEqual({ drawOnChartArea: false });
    _applyChartTheme('dark');
    const darkPalette = getChartThemePalette('dark');
    expect(document.getElementById('dropChart').dataset.legendColor).toBe(darkPalette.legendColor);
    expect(_getChartState().charts.dropChart.options.plugins.legend.labels.color).toBe(darkPalette.legendColor);
    expect(_getChartState().charts.dropChart.options.scales.x.ticks.color).toBe(darkPalette.tickColor);
    expect(_getChartState().charts.adjustChart.options.scales.yMrad.grid).toEqual({ drawOnChartArea: false });
    expect(_getChartState().charts.adjustChart.options.scales.yMrad.grid.color).toBeUndefined();
    expect(_getChartMeta('dropChart').annotations.find(a => a.label === 'PEAK').color).toBe(darkPalette.maxOrdAnnotationColor);
    document.documentElement.removeAttribute('data-theme');

    // Chart.js import failure sets simulation error
    _resetChartState();
    MockChart.register.mockImplementationOnce(() => { throw new Error('fail'); });
    await renderCharts([makeResult(2)], { zeroRangeMeters: 100 });
    expect(document.getElementById('simulationError').textContent).toBe(CHART_LOAD_ERROR_MSG);
  });

  test('ENH-3: renderCharts, renderStatCards, windChartSubtitle, and updateReadout format Imperial units', async () => {
    const res = makeResult(3, { densityAltitudeMeters: 1000 });
    res.points[1].spinDriftCm = 2.54;
    res.points[1].coriolisDeflectionCm = 5.08;
    const req = { zeroRangeMeters: 100, windSpeedKph: 16, windDirectionDeg: 90, dragModel: 'G1' };

    await renderCharts([res], req, { unitSystem: 'imperial' });

    expect(document.querySelector('.stats-grid').textContent).toContain('MV fps');
    expect(document.querySelector('.stats-grid').textContent).toContain('ft·lb muzzle energy');
    expect(document.querySelector('.stats-grid').textContent).toContain('yd supersonic');
    expect(document.querySelector('.stats-grid').textContent).toContain('ft density alt');
    expect(document.body.innerHTML).toContain('zeroed at 109 yd');
    expect(document.body.innerHTML).toContain('ft·lb downrange');
    expect(windChartSubtitle(req, 'imperial')).toBe('10 mph from E');

    updateReadout([res], 1, 'imperial');
    expect(document.getElementById('readoutRange').textContent).toBe('109 yd');
    expect(document.getElementById('readoutBody').textContent).toContain('ft·lb');

    // ENH-5: per-bullet custom dragModel sets MODEL: CUSTOM pill
    await renderCharts([makeResult(2, { dragModel: 'custom' })], { zeroRangeMeters: 100 });
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: CUSTOM');
  });

  test('FEAT-5: syncModelPill updates #modelStatus immediately for G5 and custom', () => {
    syncModelPill('G5');
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G5');
    syncModelPill('G1', true);
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: CUSTOM');
    syncModelPill();
    expect(document.getElementById('modelStatus').textContent).toBe('MODEL: G1');
  });

  test('ADR-011: syncModelPill shows G1 fallback indicator when G5/G7 results fall back', () => {
    const fakeResults = [
      { bullet: { name: 'Sierra 175' }, dragModel: 'G1' },
      { bullet: { name: 'Hornady 168' }, dragModel: 'G7' },
    ];
    const req = { dragModel: 'G7' };
    syncModelPill('G7', false, fakeResults, req);
    const el = document.getElementById('modelStatus');
    expect(el.textContent).toBe('MODEL: G7 · G1 FALLBACK ×1');
    expect(el.title).toBe('G7 BC not set for: Sierra 175');
  });

  test('ADR-011: syncModelPill shows fallback for G5 drag model', () => {
    const fakeResults = [
      { bullet: { name: 'VLD 90gr' }, dragModel: 'G1' },
    ];
    const req = { dragModel: 'G5' };
    syncModelPill('G5', false, fakeResults, req);
    const el = document.getElementById('modelStatus');
    expect(el.textContent).toBe('MODEL: G5 · G1 FALLBACK ×1');
    expect(el.title).toBe('G5 BC not set for: VLD 90gr');
  });

  test('ADR-011: syncModelPill no fallback when all results use the requested model', () => {
    const fakeResults = [
      { bullet: { name: 'Sierra 175' }, dragModel: 'G7' },
    ];
    const req = { dragModel: 'G7' };
    syncModelPill('G7', false, fakeResults, req);
    const el = document.getElementById('modelStatus');
    expect(el.textContent).toBe('MODEL: G7');
    expect(el.title).toBe('');
  });

  test('ADR-011: syncModelPill uses bullet.id when bullet.name is absent', () => {
    const fakeResults = [
      { bullet: { id: 'usr-abc', name: undefined }, dragModel: 'G1' },
    ];
    const req = { dragModel: 'G7' };
    syncModelPill('G7', false, fakeResults, req);
    const el = document.getElementById('modelStatus');
    expect(el.title).toContain('usr-abc');
  });
});

describe('S25-4: per-bullet supersonic limit annotations in compare mode', () => {
  const { simulate } = require('../app/physics/engine.ts');

  const SONIC_COLOR = 'rgba(255,160,0,0.6)';
  const COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffff00'];

  /** Result whose engine-reported limit is `limit` for a run out to `maxRange`. */
  function sonicResult(n, limit, maxRange = 1500) {
    return makeResult(3, {
      bullet: {
        id: `b${n}`, name: `Bullet ${n}`, hexColor: COLORS[n], muzzleVelocityMps: 800,
        muzzleEnergyJoules: 3000, ballisticCoefficient: 0.4, bulletWeightGrams: 10,
      },
      request: { maxRangeMeters: maxRange, temperatureC: 15 },
      supersonicLimitMeters: limit,
    });
  }

  const anns = id => _getChartMeta(id).annotations;
  /** Vertical supersonic annotations on a chart (everything vertical except PEAK). */
  const sonic = id => anns(id).filter(a => a.type === 'vertical' && a.label !== 'PEAK');
  const summary = id => sonic(id).map(a => [a.label, a.value, a.color, a.row]);
  const generic = value => ({ type: 'vertical', value, label: 'SUPERSONIC ←', color: SONIC_COLOR });

  test('drop and velocity charts get one line per bullet in series color; other charts keep one line', async () => {
    // deliberately unsorted: grouping must not depend on selection order
    await renderCharts([sonicResult(0, 900), sonicResult(1, 700)], {});

    for (const id of ['dropChart', 'velocityChart']) {
      expect(summary(id)).toEqual([
        ['Trans. 700 m', 700, '#00ff00', 0],
        ['Trans. 900 m', 900, '#ff0000', 0],
      ]);
      expect(sonic(id).every(a => a.stack === true)).toBe(true);
    }
    expect(anns('dropChart').map(a => a.label)).toEqual(['Trans. 700 m', 'Trans. 900 m', 'MAX ORD', 'PEAK']);
    expect(anns('velocityChart').map(a => a.label)).toEqual(['Trans. 700 m', 'Trans. 900 m', 'Mach 1.2']);
    for (const id of ['energyChart', 'windChart', 'adjustChart']) {
      expect(anns(id)).toEqual([generic(900)]);
    }
  });

  test('a bullet without its own hex color falls back to the series color', async () => {
    const builtIn = sonicResult(0, 700);
    builtIn.bullet = { ...builtIn.bullet, id: '308-win-168gr', hexColor: undefined };
    await renderCharts([builtIn, sonicResult(1, 900)], {});
    expect(sonic('dropChart')[0].color).toBe(BULLET_COLORS['308-win-168gr']);
  });

  test('limits all within 5 m, none excluded, keep the single SUPERSONIC line', async () => {
    // 1024.4 - 1019.4 is 5.000000000000114 in floating point and must still count as 5
    await renderCharts([sonicResult(0, 1024.4), sonicResult(1, 1019.4)], {});
    expect(sonic('dropChart')).toEqual([generic(1024.4)]);
    expect(sonic('velocityChart')).toEqual([generic(1024.4)]);
  });

  test('limits more than 5 m apart get separate lines', async () => {
    await renderCharts([sonicResult(0, 800), sonicResult(1, 805.1)], {});
    expect(summary('dropChart')).toEqual([
      ['Trans. 800 m', 800, '#ff0000', 0],
      ['Trans. 805 m', 805.1, '#00ff00', 1],
    ]);
  });

  test('a group is anchored at its lowest limit and takes that bullet color', async () => {
    // 804 joins 800; 808 is 8 m from the drawn line (not 4 m from the joined 804)
    await renderCharts([sonicResult(0, 804), sonicResult(1, 800), sonicResult(2, 808)], {});
    expect(summary('velocityChart')).toEqual([
      ['Trans. 800 m', 800, '#00ff00', 0],
      ['Trans. 808 m', 808, '#0000ff', 1],
    ]);
  });

  test('label rows increment for lines within 20 m and reset beyond it', async () => {
    await renderCharts([sonicResult(0, 800), sonicResult(1, 815), sonicResult(2, 830), sonicResult(3, 850.1)], {});
    expect(sonic('dropChart').map(a => a.row)).toEqual([0, 1, 2, 0]);
  });

  test('a gap of exactly 20 m staggers despite floating-point error', async () => {
    // 1024.4 - 1004.4 is 20.000000000000114 in floating point
    await renderCharts([sonicResult(0, 1004.4), sonicResult(1, 1024.4)], {});
    expect(sonic('dropChart').map(a => a.row)).toEqual([0, 1]);
  });

  test.each([
    ['first', [0, 1]],
    ['second', [1, 0]],
  ])('a still-supersonic %s bullet gets no line and the other gets a "Trans." line', async (_pos, order) => {
    const all = [sonicResult(0, 1500), sonicResult(1, 700)];
    await renderCharts(order.map(i => all[i]), {});
    for (const id of ['dropChart', 'velocityChart']) {
      expect(summary(id)).toEqual([['Trans. 700 m', 700, '#00ff00', 0]]);
    }
  });

  test('one remaining group after an exclusion is a "Trans." line, never the generic one', async () => {
    await renderCharts([sonicResult(0, 1500), sonicResult(1, 702), sonicResult(2, 700)], {});
    expect(summary('dropChart')).toEqual([['Trans. 700 m', 700, '#0000ff', 0]]);
  });

  test('no line on drop or velocity when every bullet is still supersonic', async () => {
    await renderCharts([sonicResult(0, 1500), sonicResult(1, 1500)], {});
    expect(anns('dropChart').map(a => a.label)).toEqual(['MAX ORD', 'PEAK']);
    expect(anns('velocityChart').map(a => a.label)).toEqual(['Mach 1.2']);
    // other charts keep their existing single line
    expect(anns('energyChart')).toEqual([generic(1500)]);
  });

  test('excludes a crossing past max range, a fractional unreached max range, and an unverifiable result', async () => {
    const noRequest = sonicResult(3, 300);
    delete noRequest.request;
    await renderCharts([
      sonicResult(0, 1510),                 // crossed between max range and the last sampled point
      sonicResult(1, 914.4, 914.44),        // engine rounds an unreached max range to 0.1 m
      sonicResult(2, 700),
      noRequest,                            // max range unknown
    ], {});
    expect(summary('dropChart')).toEqual([['Trans. 700 m', 700, '#0000ff', 0]]);
  });

  describe('JSON export then import', () => {
    const io = require('../app/io.js');
    const origFileReader = global.FileReader;

    afterEach(() => {
      global.FileReader = origFileReader;
      delete global.URL.createObjectURL;
      delete global.URL.revokeObjectURL;
      delete HTMLAnchorElement.prototype.click;
    });

    /** Export through the app's JSON exporter and return the file text. */
    function exportText(results) {
      global.URL.createObjectURL = jest.fn(() => 'blob:mock');
      global.URL.revokeObjectURL = jest.fn();
      HTMLAnchorElement.prototype.click = jest.fn();
      const blob = jest.spyOn(global, 'Blob').mockImplementation(() => ({}));
      io.exportJSON(results);
      const text = blob.mock.calls[0][0][0];
      blob.mockRestore();
      return text;
    }

    /** Import file text through the app's importer and return the sanitized results. */
    async function importText(text) {
      global.FileReader = jest.fn(() => ({
        readAsText() { this.onload({ target: { result: text } }); },
      }));
      const setError = jest.fn();
      let imported;
      await io.importResultsFromFile({ size: text.length }, {
        hexColorRe: HEX_COLOR_RE, setError, onImported: r => { imported = r; },
      });
      expect(setError.mock.calls).toEqual([[null]]);
      return imported;
    }

    test('keeps per-bullet lines through repeated round trips, with none for a still-supersonic bullet', async () => {
      const bullet = {
        muzzleVelocityMps: 800, ballisticCoefficient: 0.4, bulletWeightGrams: 10.9,
        muzzleEnergyJoules: 3488, bulletDiameterMm: 7.82,
      };
      const params = {
        zeroRangeMeters: 100, maxRangeMeters: 1200, stepMeters: 50, windSpeedKph: 0,
        altitudeMeters: 0, temperatureC: 15,
      };
      const computed = [
        simulate({ ...bullet, id: 'flat', name: 'Flat', hexColor: '#ff0000', ballisticCoefficient: 1.2 }, params),
        simulate({ ...bullet, id: 'draggy', name: 'Draggy', hexColor: '#00ff00', ballisticCoefficient: 0.25 }, params),
      ];
      const [flat, draggy] = computed.map(r => r.supersonicLimitMeters);
      expect(flat).toBe(1200);
      expect(draggy).toBeLessThan(1200);
      const expected = [[`Trans. ${Math.round(draggy)} m`, draggy, '#00ff00', 0]];

      const once  = await importText(exportText(computed));
      const twice = await importText(exportText(once));

      for (const results of [computed, once, twice]) {
        destroyCharts();
        await renderCharts(results, {});
        expect(summary('dropChart')).toEqual(expected);
        expect(summary('velocityChart')).toEqual(expected);
      }
      for (const r of [...once, ...twice]) {
        expect(r.maxRangeMeters).toBe(1200);
        expect(r).not.toHaveProperty('request');
      }
    });

    test('imported results without a usable max range get no line, and a single one is unchanged', async () => {
      const bare = [sonicResult(0, 700), sonicResult(1, 900)].map(({ request: _request, ...r }) => r);
      const imported = await importText(exportText(bare));

      await renderCharts(imported, {});
      expect(sonic('dropChart')).toEqual([]);
      expect(sonic('velocityChart')).toEqual([]);

      destroyCharts();
      await renderCharts([imported[0]], {});
      expect(sonic('dropChart')).toEqual([generic(700)]);
    });
  });

  test('exclusion follows limits reported by the real engine', async () => {
    const bullet = {
      id: 'real', name: 'Real', muzzleVelocityMps: 800, ballisticCoefficient: 0.4,
      bulletWeightGrams: 10.9, muzzleEnergyJoules: 3488, bulletDiameterMm: 7.82,
    };
    const params = {
      zeroRangeMeters: 100, maxRangeMeters: 2000, stepMeters: 50, windSpeedKph: 0,
      altitudeMeters: 0, temperatureC: 15,
    };
    const run = (id, hexColor, maxRangeMeters) =>
      simulate({ ...bullet, id, hexColor }, { ...params, maxRangeMeters });

    const reached = run('reached', '#0000ff', 2000);
    const crossing = reached.supersonicLimitMeters;
    expect(crossing).toBeGreaterThan(100);
    expect(crossing).toBeLessThan(2000);
    const unreached = run('unreached', '#ff0000', 200.04);
    const pastMax   = run('past-max', '#00ff00', crossing - 10);
    // the signal under test: the engine reports a limit at or beyond max range for both
    expect(unreached.supersonicLimitMeters).toBe(200);
    expect(pastMax.supersonicLimitMeters).toBeGreaterThan(crossing - 10);

    await renderCharts([unreached, pastMax, reached], {});
    expect(sonic('dropChart').map(a => [a.value, a.color])).toEqual([[crossing, '#0000ff']]);
  });

  test('a single bullet keeps the SUPERSONIC line, even when still supersonic', async () => {
    await renderCharts([sonicResult(0, 1500)], {});
    for (const id of TRAJECTORY_CHART_IDS) expect(sonic(id)).toEqual([generic(1500)]);
  });

  test('imperial labels and values are in yards, with thresholds compared in meters', async () => {
    await renderCharts([sonicResult(0, 800), sonicResult(1, 900)], {}, { unitSystem: 'imperial' });
    expect(summary('dropChart')).toEqual([
      ['Trans. 875 yd', 875, '#ff0000', 0],
      ['Trans. 984 yd', 984, '#00ff00', 0],
    ]);

    // 5.4 m apart is more than 5 m but only 5 yd: still two lines
    await renderCharts([sonicResult(0, 800), sonicResult(1, 805.4)], {}, { unitSystem: 'imperial' });
    expect(sonic('dropChart').map(a => a.label)).toEqual(['Trans. 875 yd', 'Trans. 881 yd']);

    // 21 m apart is beyond the stagger window even though it is under 20 + a few yards
    await renderCharts([sonicResult(0, 800), sonicResult(1, 821)], {}, { unitSystem: 'imperial' });
    expect(sonic('dropChart').map(a => a.row)).toEqual([0, 0]);
  });

  test('metric labels show whole meters', async () => {
    await renderCharts([sonicResult(0, 700.6), sonicResult(1, 900.4)], {});
    expect(sonic('dropChart').map(a => a.label)).toEqual(['Trans. 701 m', 'Trans. 900 m']);
  });

  test('annotations drawn by the live chart plugins follow selection changes in place', async () => {
    const drawn = id => {
      const ctx = {
        save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), moveTo: jest.fn(),
        lineTo: jest.fn(), stroke: jest.fn(), setLineDash: jest.fn(), fillText: jest.fn(),
        measureText: jest.fn(() => ({ width: 60 })),
      };
      const scale = { max: 1500, getPixelForValue: v => v };
      const plugin = _getChartState().charts[id].plugins.find(p => p.id === 'ballistics-annotations');
      plugin.afterDraw({ ctx, scales: { x: scale, y: scale }, chartArea: { top: 0, bottom: 100, left: 0, right: 2000 } });
      return ctx.fillText.mock.calls.map(c => c[0]).filter(l => /Trans|SUPERSONIC/.test(l));
    };
    const expectBoth = labels => {
      expect(drawn('dropChart')).toEqual(labels);
      expect(drawn('velocityChart')).toEqual(labels);
    };
    const a = sonicResult(0, 700);
    const b = sonicResult(1, 900);
    const c = sonicResult(2, 1500);

    await renderCharts([a], {});
    MockChart.mockClear();
    expectBoth(['SUPERSONIC ←']);

    await renderCharts([a, b], {});                       // incremental add
    expectBoth(['Trans. 700 m', 'Trans. 900 m']);
    expect(drawn('energyChart')).toEqual(['SUPERSONIC ←']);

    await renderCharts([a, b, c], {});                    // add an excluded bullet
    expectBoth(['Trans. 700 m', 'Trans. 900 m']);

    await renderCharts([c, b, a], {});                    // noop reorder
    expectBoth(['Trans. 700 m', 'Trans. 900 m']);

    await renderCharts([c, { ...b, supersonicLimitMeters: 950 }, a], {}); // full update
    expectBoth(['Trans. 700 m', 'Trans. 950 m']);

    await renderCharts([c, a], {});                       // incremental remove
    expectBoth(['Trans. 700 m']);

    await renderCharts([c], {});                          // back to a single bullet
    expectBoth(['SUPERSONIC ←']);

    await renderCharts([c, sonicResult(3, 1500)], {});    // nothing eligible
    expectBoth([]);
    expect(MockChart).not.toHaveBeenCalled();
  });

  test('a limit exactly 0.1 m short of max range counts as unreached', async () => {
    await renderCharts([sonicResult(0, 1499.9), sonicResult(1, 1499.8)], {});
    expect(summary('dropChart')).toEqual([['Trans. 1500 m', 1499.8, '#00ff00', 0]]);
  });

  test('only compare-mode drop and velocity charts get the taller-wrap class', async () => {
    const withClass = () => TRAJECTORY_CHART_IDS.filter(
      id => document.getElementById(id).parentElement.classList.contains('chart-wrap-compare'),
    );
    const a = sonicResult(0, 700);
    const b = sonicResult(1, 900);

    await renderCharts([a], {});
    expect(withClass()).toEqual([]);
    await renderCharts([a, b], {});                       // incremental add
    expect(withClass()).toEqual(['dropChart', 'velocityChart']);
    await renderCharts([a], {});                          // incremental remove
    expect(withClass()).toEqual([]);

    destroyCharts();
    document.getElementById('chartContainer').innerHTML = '';
    await renderCharts([a, b], {});                       // first render
    expect(withClass()).toEqual(['dropChart', 'velocityChart']);
  });

  describe('label layout', () => {
    /** Annotation plugin run against a canvas stub; labels are `width` px unless listed. */
    function draw(annotations, { area = {}, widths = {} } = {}) {
      const fonts = [];
      const ctx = {
        save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), moveTo: jest.fn(),
        lineTo: jest.fn(), stroke: jest.fn(), setLineDash: jest.fn(), fillText: jest.fn(),
        measureText: jest.fn(label => {
          fonts.push(ctx.font);
          return { width: widths[label] ?? 60 };
        }),
      };
      const scales = {
        x: { max: 1000, getPixelForValue: v => v },
        y: { getPixelForValue: v => v },
      };
      const chartArea = { top: 0, bottom: 100, left: 0, right: 500, ...area };
      annotationPlugin(annotations).afterDraw({ ctx, scales, chartArea });
      const at = Object.fromEntries(ctx.fillText.mock.calls.map(([label, x, y]) => [label, [x, y]]));
      return { ctx, at, fonts };
    }
    const line = (label, value, extra = {}) => ({ type: 'vertical', label, value, color: '#fff', ...extra });
    const trans = (label, value, row = 0) => line(label, value, { stack: true, row });
    /** Chart height that fits exactly `n` label rows (first baseline 10, pitch 11). */
    const rows = n => ({ bottom: 12 + 11 * (n - 1) });

    test('moves a colliding label down a row and leaves clear ones on the first', () => {
      const { at } = draw([trans('A', 100), trans('B', 150), trans('C', 300)]);
      expect(at).toEqual({ A: [103, 10], B: [153, 21], C: [303, 10] });
    });

    test('measures labels in the annotation font', () => {
      const { fonts } = draw([line('P', 400), trans('A', 100)]);
      expect(fonts.length).toBeGreaterThan(0);
      expect(new Set(fonts)).toEqual(new Set(['9px "Share Tech Mono", monospace']));
    });

    test('keeps at least 2 px between labels sharing a row, on either side', () => {
      // A covers 103..163
      expect(draw([trans('A', 100), trans('B', 162)]).at.B).toEqual([165, 10]);
      expect(draw([trans('A', 100), trans('B', 161)]).at.B).toEqual([164, 21]);
      // A covers 203..263 and B is placed to its left
      expect(draw([trans('A', 200), trans('B', 138)]).at.B).toEqual([141, 10]);
      expect(draw([trans('A', 200), trans('B', 139)]).at.B).toEqual([142, 21]);
    });

    test('stacks labels at the same position on consecutive rows', () => {
      const { at } = draw([trans('A', 100), trans('B', 100), trans('C', 100)]);
      expect(at).toEqual({ A: [103, 10], B: [103, 21], C: [103, 32] });
    });

    test('starts at the story stagger row even without a collision', () => {
      expect(draw([trans('A', 100, 2)]).at.A).toEqual([103, 32]);
    });

    test('wraps to the rows above when the stagger row is taken or past the bottom', () => {
      expect(draw([trans('A', 100, 2), trans('B', 100, 2)], { area: rows(3) }).at)
        .toEqual({ A: [103, 32], B: [103, 10] });
      expect(draw([trans('A', 100, 4)], { area: rows(3) }).at.A).toEqual([103, 21]);
    });

    test('flips a label left only when it would pass the right edge', () => {
      expect(draw([trans('A', 437)]).at.A).toEqual([440, 10]);   // ends exactly at 500
      expect(draw([trans('A', 438)]).at.A).toEqual([375, 10]);   // 438 - 3 - 60
    });

    test('a flipped label avoids its neighbour', () => {
      const { at } = draw([trans('A', 360), trans('B', 440)]);
      expect(at).toEqual({ A: [363, 10], B: [377, 21] });
    });

    test('uses the left of the line when no row is free on the right', () => {
      const { at } = draw([trans('A', 200), trans('B', 180)], { area: rows(1) });
      expect(at).toEqual({ A: [203, 10], B: [117, 10] });
    });

    test('never places a label past the left edge', () => {
      // left of B at 63 starts exactly on the edge
      expect(draw([trans('A', 100), trans('B', 63)], { area: rows(1) }).at.B).toEqual([0, 10]);
      const { at, ctx } = draw([trans('A', 100), trans('B', 62), trans('C', 300)], { area: rows(1) });
      expect(at).toEqual({ A: [103, 10], C: [303, 10] });
      expect(ctx.stroke).toHaveBeenCalledTimes(3);          // B keeps its line
    });

    test('keeps rows inside the chart area, measured from its top', () => {
      const two = [trans('A', 20), trans('B', 20)];          // too close to the left edge to flip
      expect(draw(two, { area: { top: 50, bottom: 73 } }).at).toEqual({ A: [23, 60], B: [23, 71] });
      expect(draw(two, { area: { top: 50, bottom: 72 } }).at).toEqual({ A: [23, 60] });
    });

    test.each([12, 11, 0, -20])('handles a chart area %i px tall', bottom => {
      const { at, ctx } = draw([trans('A', 100, 1)], { area: { bottom } });
      expect(at).toEqual(bottom === 12 ? { A: [103, 10] } : {});
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
    });

    test('avoids other vertical labels without moving them', () => {
      const { at } = draw([trans('A', 100), line('PEAK', 100)], { widths: { PEAK: 20 } });
      expect(at).toEqual({ PEAK: [103, 10], A: [103, 21] });
    });

    test('avoids horizontal labels by their measured width without moving them', () => {
      const mach = { type: 'horizontal', label: 'MACH', value: 14, color: '#fff' };
      const options = { widths: { MACH: 20 } };              // covers x 3..23 on the first row
      expect(draw([trans('A', 21), mach], options).at).toEqual({ MACH: [3, 10], A: [24, 21] });
      expect(draw([trans('A', 22), mach], options).at).toEqual({ MACH: [3, 10], A: [25, 10] });
    });

    test('five clustered labels on a 320 px chart stay apart and inside the plot', () => {
      const area = { top: 120, bottom: 196, left: 55, right: 235 };
      const labels = [100, 115, 118, 119, 138].map((value, i) => trans(`Trans. ${i}`, value));
      const peak = line('PEAK', 60);
      const { at } = draw([...labels, peak], { area, widths: { PEAK: 20 } });
      const boxes = labels.map(({ label }) => {
        const [x, y] = at[label];
        return { x, y };
      });
      for (const [i, a] of boxes.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(area.left);
        expect(a.x + 60).toBeLessThanOrEqual(area.right);
        expect(a.y - 8).toBeGreaterThanOrEqual(area.top);
        expect(a.y + 2).toBeLessThanOrEqual(area.bottom);
        for (const b of boxes.slice(i + 1)) {
          expect(Math.abs(a.x - b.x) >= 62 || Math.abs(a.y - b.y) >= 10).toBe(true);
        }
      }
    });

    test('leaves unstacked labels at their usual position without measuring them', () => {
      const { at, ctx } = draw([line('SUPERSONIC', 490), line('PEAK', 490)]);
      expect(ctx.measureText).not.toHaveBeenCalled();
      expect(at).toEqual({ SUPERSONIC: [493, 10], PEAK: [493, 10] });
    });

    test('drawVLine draws the label at its default position unless told otherwise', () => {
      const area = { top: 10, bottom: 200, left: 0, right: 500 };
      const xScale = { max: 1000, getPixelForValue: v => v };
      const run = position => {
        const { ctx } = draw([]);
        drawVLine(ctx, xScale, area, line('L', 100), position);
        return ctx;
      };
      expect(run(undefined).fillText).toHaveBeenCalledWith('L', 103, 20);
      expect(run({ x: 7, y: 8 }).fillText).toHaveBeenCalledWith('L', 7, 8);
      const bare = run(null);
      expect(bare.stroke).toHaveBeenCalledTimes(1);
      expect(bare.fillText).not.toHaveBeenCalled();
    });
  });
});

describe('BUG-LASTREQ: subtitles when a result has no request', () => {
  test.each([
    [{}, 'wind not recorded'],
    [{ windSpeedKph: NaN }, 'wind not recorded'],
    [{ windSpeedKph: 0 }, 'no wind'],
  ])('windChartSubtitle(%p) is %p', (req, expected) => {
    expect(windChartSubtitle(req)).toBe(expected);
  });
});

describe('A11Y-DARK-CONTRAST: chart axis colours', () => {
  const { axisStyle, followChartTheme } = require('../app/charts.js');
  const css = require('fs').readFileSync(require('path').resolve(__dirname, '../app/ballistics.css'), 'utf-8');

  // --panel (the chart background) of each theme, read from the stylesheet.
  const panelOf = theme => {
    const block = theme === 'dark' ? /:root\s*\{([^}]*)\}/ : /\[data-theme="light"\]\s*\{([^}]*)\}/;
    return /--panel:\s*(#[0-9a-fA-F]{6})/.exec(block.exec(css)[1])[1];
  };

  function contrast(a, b) {
    const lum = hex => [1, 3, 5]
      .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  /** Every scale of every live chart must be readable on the panel of `theme`. */
  function expectReadableAxes(charts, theme) {
    const scales = charts.flatMap(chart => Object.values(chart.options.scales));
    expect(scales.length).toBeGreaterThan(0);
    for (const scale of scales) {
      expect(contrast(scale.title.color, panelOf(theme))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scale.ticks.color, panelOf(theme))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scale.border.color, panelOf(theme))).toBeGreaterThanOrEqual(3);
    }
  }

  const setTheme = theme => document.documentElement.setAttribute('data-theme', theme);
  afterEach(() => document.documentElement.removeAttribute('data-theme'));

  test.each([['dark'], ['light']])('all five charts are created readable in the %s theme', async theme => {
    setTheme(theme);
    await renderCharts([makeResult(3)], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const charts = Object.values(_getChartState().charts);
    expect(charts).toHaveLength(5);
    expectReadableAxes(charts, theme);
  });

  test('with no theme set the dark colours apply', () => {
    expect(contrast(axisStyle('x').ticks.color, panelOf('dark'))).toBeGreaterThanOrEqual(4.5);
  });

  test('a theme change recolours every live chart, both ways, and keeps the MRAD grid off', async () => {
    setTheme('dark');
    await renderCharts([makeResult(3)], { zeroRangeMeters: 100, windSpeedKph: 0 });
    const charts = Object.values(_getChartState().charts);

    for (const theme of ['light', 'dark']) {
      setTheme(theme);
      mockChartUpdate.mockClear();
      _applyChartTheme(theme);
      expectReadableAxes(charts, theme);
      expect(mockChartUpdate).toHaveBeenCalledTimes(5);
    }
    expect(_getChartState().charts.adjustChart.options.scales.yMrad.grid).toEqual({ drawOnChartArea: false });
  });

  test('a followed chart is recoloured until it stops following', () => {
    const chart = { options: { scales: { x: axisStyle('x') } }, update: jest.fn() };
    const stop = followChartTheme(chart);
    _applyChartTheme('light');
    expectReadableAxes([chart], 'light');
    expect(chart.update).toHaveBeenCalledWith('none');

    stop();
    _applyChartTheme('dark');
    expect(chart.update).toHaveBeenCalledTimes(1);
  });

  test('renderCharts rebuilds when the charts are registered but their canvases are gone', async () => {
    await renderCharts([makeResult(3)]);
    expect(Object.keys(_getChartState().charts)).toEqual(expect.arrayContaining(TRAJECTORY_CHART_IDS));
    document.getElementById('chartContainer').replaceChildren();
    expect(document.getElementById('dropChart')).toBeNull();
    MockChart.mockClear();

    await expect(renderCharts([makeResult(3)])).resolves.toHaveLength(1);
    expect(MockChart).toHaveBeenCalledTimes(TRAJECTORY_CHART_IDS.length);
    for (const id of TRAJECTORY_CHART_IDS) expect(document.getElementById(id)).not.toBeNull();
  });

  test('a registered chart whose canvas was replaced is still themed; only the legend colour stamp is skipped', () => {
    const chart = {
      options: { plugins: { legend: { labels: { color: '#000' } } }, scales: {} },
      update: jest.fn(),
    };
    _setCharts({ dropChart: chart });
    expect(document.getElementById('dropChart')).toBeNull();
    expect(() => _applyChartTheme('light')).not.toThrow();
    expect(chart.options.plugins.legend.labels.color).toBe(getChartThemePalette('light').legendColor);
    expect(chart.update).toHaveBeenCalledWith('none');

    const canvas = document.createElement('canvas');
    canvas.id = 'dropChart';
    document.body.append(canvas);
    _applyChartTheme('dark');
    expect(canvas.dataset.legendColor).toBe(getChartThemePalette('dark').legendColor);
  });

  test('a followed chart without scales is only redrawn', () => {
    const chart = { options: {}, update: jest.fn() };
    const stop = followChartTheme(chart);
    expect(() => _applyChartTheme('dark')).not.toThrow();
    expect(chart.update).toHaveBeenCalledTimes(1);
    stop();
  });
});
