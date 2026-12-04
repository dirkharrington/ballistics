const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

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
  document.body.innerHTML = `
    <span id="modelStatus">MODEL: G1</span>
    <div id="simulationError" hidden></div>
    <div id="emptyState" style="display:block"></div>
    <div id="resultsContainer" style="display:none">
      <div id="chartContainer"></div>
      <div id="rangeReadout" style="display:none">
        <span id="readoutRange">— m</span>
        <button type="button" id="readoutPin" aria-pressed="false">PIN</button>
        <table class="readout-table">
          <thead>
            <tr>
              <th>Round</th>
              <th>Drop</th>
              <th>Elev</th>
              <th>Velocity</th>
              <th>Energy</th>
              <th>Wind</th>
              <th id="readoutSpinHeader" hidden>Spin Drift</th>
              <th id="readoutCorHeader" hidden>Coriolis</th>
            </tr>
          </thead>
          <tbody id="readoutBody"></tbody>
        </table>
      </div>
    </div>
  `;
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
  test('updateReadout handles missing panel, invalid index, sparse points, Elev holdovers, header parity, and cache rebuild', () => {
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

    // Cache invalidation when tbody changes and missing optional headers
    document.getElementById('readoutSpinHeader').remove();
    document.getElementById('readoutCorHeader').remove();
    const freshTbody = document.createElement('tbody');
    freshTbody.id = 'readoutBody';
    document.getElementById('readoutBody').replaceWith(freshTbody);
    updateReadout([res], 0);
    expect(freshTbody.querySelectorAll('tr')).toHaveLength(1);

    document.getElementById('rangeReadout').remove();
    expect(() => updateReadout([res], 0)).not.toThrow();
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

  test('syncModelPill is a no-op when #modelStatus is absent', () => {
    document.getElementById('modelStatus').remove();
    expect(() => syncModelPill('G1')).not.toThrow();
  });
});
