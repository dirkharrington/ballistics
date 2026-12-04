// S25-13: Cd vs Mach drag curve preview (contract s25-13-drag-preview.md §8.2)
const fs   = require('fs');
const path = require('path');

jest.mock('../app/charts.js', () => {
  const actual = jest.requireActual('../app/charts.js');
  return { ...actual, _loadChart: jest.fn(actual._loadChart) };
});

const { Chart: MockChart, _mockDestroy, _mockUpdate } = require('chart.js');
const { _loadChart, CHART_LOAD_ERROR_MSG } = require('../app/charts.js');
const {
  CD_UNUSUAL_MIN, CD_UNUSUAL_MAX, UNUSUAL_CD_TOOLTIP,
  isUnusualCd, previewXMax, buildDragPreviewConfig,
  showDragPreview, hideDragPreview, _resetDragPreviewForTest,
} = require('../app/drag-preview.js');

// The markup under test is the real block from the app shell, not a copy of it.
const SHELL = new DOMParser().parseFromString(
  fs.readFileSync(path.resolve(__dirname, '../app/index.html'), 'utf-8'), 'text/html');
const PREVIEW_HTML = SHELL.getElementById('cbDragPreview').outerHTML;

const pt = (mach, cd) => ({ mach, cd });
const T4    = [pt(0.0, 0.25), pt(0.9, 0.05), pt(1.2, 0.45), pt(2.5, 0.30)];
const THIGH = [pt(0.0, 0.30), pt(1.0, 1.60), pt(2.0, 0.40)];
const TOK   = [pt(0.0, 0.25), pt(1.0, 0.10), pt(2.0, 1.50)];
// `count` points from Mach 0.0 in steps of 0.2; all unusual except the last.
const makeTable = count => Array.from({ length: count }, (_, i) => pt(i / 5, i === count - 1 ? 0.30 : 0.05));
const T13 = makeTable(13);

const el       = id => document.getElementById(id);
const chartAt  = i => MockChart.mock.results[i].value;
const warnings = () => [...el('cbDragPreviewWarnings').querySelectorAll('li')].map(li => li.textContent);

function choose(model) {
  const radio = el(`cbDragRef${model}`);
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
}

function deferredLoad() {
  let resolve;
  let reject;
  _loadChart.mockImplementationOnce(() => new Promise((res, rej) => {
    resolve = () => res({ Chart: MockChart });
    reject  = rej;
  }));
  return { resolve: () => resolve(), reject: err => reject(err) };
}

// jsdom reports exceptions thrown inside event listeners as window 'error' events.
let listenerErrors;
const onWindowError = e => { e.preventDefault(); listenerErrors.push(e.message); };

beforeEach(() => {
  document.body.innerHTML = PREVIEW_HTML;
  listenerErrors = [];
  window.addEventListener('error', onWindowError);
  MockChart.mockClear();
  _mockDestroy.mockClear();
  _mockUpdate.mockClear();
  _loadChart.mockClear();
});

afterEach(() => {
  _resetDragPreviewForTest();
  window.removeEventListener('error', onWindowError);
});

describe('S25-13: app shell markup', () => {
  test('the preview sits in the Drag CSV param-group, directly after its error, and starts hidden on G1', () => {
    const box = SHELL.getElementById('cbDragPreview');
    expect(box.previousElementSibling.id).toBe('cbDragCsv-error');
    expect(box.parentElement.classList.contains('param-group')).toBe(true);
    expect(box.closest('#customBulletForm')).not.toBeNull();
    expect(box.hasAttribute('hidden')).toBe(true);
    for (const id of ['cbDragPreviewTitle', 'cbDragRefG1', 'cbDragRefG5', 'cbDragRefG7', 'cbDragPreviewChart',
      'cbDragPreviewSummary', 'cbDragPreviewWarnings', 'cbDragPreviewError']) {
      expect(box.querySelector(`#${id}`)).not.toBeNull();
    }
    expect([...box.querySelectorAll('input[type="radio"][name="cbDragRef"]')].map(r => r.value))
      .toEqual(['G1', 'G5', 'G7']);
    expect(box.querySelector('#cbDragRefG1').hasAttribute('checked')).toBe(true);
    expect(box.querySelector('#cbDragPreviewTitle').textContent).toBe('Cd curve preview');
    expect(box.querySelector('canvas').getAttribute('role')).toBe('img');
    expect(box.querySelector('#cbDragPreviewError').getAttribute('role')).toBe('alert');
    expect(box.querySelector('[style]')).toBeNull();
  });
});

describe('A11Y-DARK-CONTRAST: drag preview axes', () => {
  const { _applyChartTheme } = require('../app/charts.js');
  const tickColours = chart => ['x', 'y'].map(axis => chart.options.scales[axis].ticks.color);
  afterEach(() => document.documentElement.removeAttribute('data-theme'));

  test('the preview chart takes the theme colours and follows a theme change', async () => {
    await showDragPreview(T4);
    const chart = chartAt(0);
    expect(tickColours(chart)).toEqual(['#7a9eb0', '#7a9eb0']);
    _applyChartTheme('light');
    expect(tickColours(chart)).toEqual(['#486581', '#486581']);
    expect(_mockUpdate).toHaveBeenLastCalledWith('none');
  });

  test('a preview created in the light theme starts with the light colours', async () => {
    document.documentElement.setAttribute('data-theme', 'light');
    await showDragPreview(T4);
    expect(tickColours(chartAt(0))).toEqual(['#486581', '#486581']);
  });

  test('a destroyed preview chart is no longer updated', async () => {
    await showDragPreview(T4);
    hideDragPreview();
    _mockUpdate.mockClear();
    _applyChartTheme('light');
    expect(_mockUpdate).not.toHaveBeenCalled();
  });
});

describe('S25-13: pure builders', () => {
  test('P1 thresholds', () => {
    expect(CD_UNUSUAL_MIN).toBe(0.1);
    expect(CD_UNUSUAL_MAX).toBe(1.5);
    expect(isUnusualCd(0.0999)).toBe(true);
    expect(isUnusualCd(0.1)).toBe(false);
    expect(isUnusualCd(1.5)).toBe(false);
    expect(isUnusualCd(1.5001)).toBe(true);
    expect(isUnusualCd(0.001)).toBe(true);
    expect(isUnusualCd(2)).toBe(true);
    expect(isUnusualCd(0.5)).toBe(false);
  });

  test.each([
    [2.0, 2], [2.2, 2.5], [3.0, 3], [4.99, 5], [5.0, 5],
    [0, 0.5], [7, 5],
  ])('P2 x max for last Mach %s is %s', (lastMach, expected) => {
    expect(previewXMax([pt(0, 0.3), pt(lastMach, 0.3)])).toBe(expected);
  });

  test('P3 config shape', () => {
    const cfg = buildDragPreviewConfig(T4);
    expect(cfg.type).toBe('line');
    expect(cfg.data.datasets).toHaveLength(2);
    const [user, ref] = cfg.data.datasets;
    expect(user.label).toBe('Your data');
    expect(user.data).toEqual([{ x: 0, y: 0.25 }, { x: 0.9, y: 0.05 }, { x: 1.2, y: 0.45 }, { x: 2.5, y: 0.30 }]);
    expect(user.borderColor).toBe('#00d4ff');
    expect(user.showLine).toBe(true);
    expect(ref.label).toBe('G1 reference');
    expect(ref.data).toHaveLength(79);
    expect(ref.data[0]).toEqual({ x: 0, y: 0.2629 });
    expect(ref.borderColor).toBe('#7090a8');
    expect(ref.borderDash).toEqual([6, 4]);
    expect(ref.pointRadius).toBe(0);
    expect(ref.pointHoverRadius).toBe(0);

    const { options } = cfg;
    expect(options.scales.x).toMatchObject({ type: 'linear', min: 0, max: 2.5, title: { text: 'Mach' } });
    expect(options.scales.y).toMatchObject({ type: 'linear', beginAtZero: true, title: { text: 'Cd' } });
    expect(options).toMatchObject({
      parsing: false, normalized: true, animation: false, responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
    });
    expect(options.plugins.legend).toMatchObject({
      display: true, labels: { color: '#c8dde8', font: { family: 'Rajdhani', size: 11 } },
    });
    expect(options.plugins.tooltip.external).toBeUndefined();
  });

  test('P3 an unknown reference model falls back to G1', () => {
    for (const model of ['G9', '__proto__', undefined]) {
      expect(buildDragPreviewConfig(T4, model).data.datasets[1].label).toBe('G1 reference');
    }
    expect(buildDragPreviewConfig(T4, 'G5').data.datasets[1].label).toBe('G5 reference');
  });

  test('P4 unusual styling', () => {
    const [user] = buildDragPreviewConfig(T4).data.datasets;
    const colors = ['#00d4ff', '#ff3333', '#00d4ff', '#00d4ff'];
    expect(user.pointBackgroundColor).toEqual(colors);
    expect(user.pointBorderColor).toEqual(colors);
    expect(user.pointStyle).toEqual(['circle', 'triangle', 'circle', 'circle']);
    expect(user.pointRadius).toEqual([3, 5, 3, 3]);
    const [ok] = buildDragPreviewConfig(TOK).data.datasets;
    expect(ok.pointBackgroundColor).not.toContain('#ff3333');
    expect(ok.pointStyle).not.toContain('triangle');
  });

  test('P5 tooltip text and filter', () => {
    const { filter, callbacks } = buildDragPreviewConfig(T4).options.plugins.tooltip;
    expect(UNUSUAL_CD_TOOLTIP).toBe('Unusual value — verify source data.');
    expect(callbacks.afterLabel({ datasetIndex: 0, parsed: { x: 0.9, y: 0.05 } }))
      .toBe('Unusual value — verify source data.');
    expect(callbacks.afterLabel({ datasetIndex: 0, parsed: { x: 1.2, y: 0.45 } })).toBe('');
    expect(callbacks.afterLabel({ datasetIndex: 1, parsed: { x: 0.9, y: 0.05 } })).toBe('');
    expect(filter({ datasetIndex: 1 })).toBe(false);
    expect(filter({ datasetIndex: 0 })).toBe(true);
  });

  test('P6 tooltip label', () => {
    const { callbacks } = buildDragPreviewConfig(T4).options.plugins.tooltip;
    expect(callbacks.label({ parsed: { x: 0.9, y: 0.05 } })).toBe('Mach 0.90 · Cd 0.050');
  });
});

describe('S25-13: chart lifecycle', () => {
  test('P7 show creates one chart on the unhidden canvas', async () => {
    let hiddenAtCreate = null;
    MockChart.mockImplementationOnce((canvas, config) => {
      hiddenAtCreate = el('cbDragPreview').hidden;
      return { destroy: _mockDestroy, update: _mockUpdate, data: config.data, options: config.options };
    });
    await showDragPreview(T4);
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(hiddenAtCreate).toBe(false);
    expect(el('cbDragPreviewSummary').textContent)
      .toBe('4 points · Mach 0.00–2.50 · Cd 0.050–0.450');
    expect(MockChart).toHaveBeenCalledTimes(1);
    expect(MockChart.mock.calls[0][0]).toBe(el('cbDragPreviewChart'));
    expect(_mockUpdate).not.toHaveBeenCalled();
  });

  test('P7 text parts render before Chart.js has loaded', async () => {
    const load = deferredLoad();
    const shown = showDragPreview(T4);
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(el('cbDragPreviewSummary').textContent).toContain('4 points');
    expect(warnings()).toHaveLength(1);
    expect(MockChart).not.toHaveBeenCalled();
    load.resolve();
    await shown;
    expect(MockChart).toHaveBeenCalledTimes(1);
  });

  test('P8 re-show updates the same chart in place and keeps the reference choice', async () => {
    await showDragPreview(T4);
    choose('G7');
    _mockUpdate.mockClear();
    await showDragPreview(THIGH);
    expect(MockChart).toHaveBeenCalledTimes(1);
    expect(_mockDestroy).not.toHaveBeenCalled();
    expect(_mockUpdate).toHaveBeenCalledTimes(1);
    expect(_mockUpdate).toHaveBeenCalledWith('none');
    const chart = chartAt(0);
    expect(chart.data.datasets[0].data).toEqual([{ x: 0, y: 0.3 }, { x: 1, y: 1.6 }, { x: 2, y: 0.4 }]);
    expect(chart.data.datasets[1].label).toBe('G7 reference');
    expect(chart.options.scales.x.max).toBe(2);
    expect(el('cbDragRefG7').checked).toBe(true);
    expect(el('cbDragPreviewSummary').textContent)
      .toBe('3 points · Mach 0.00–2.00 · Cd 0.300–1.600');
  });

  test('P9 hide destroys once and empties the block', async () => {
    await showDragPreview(T4);
    el('cbDragPreviewError').textContent = 'stale';
    hideDragPreview();
    expect(_mockDestroy).toHaveBeenCalledTimes(1);
    expect(el('cbDragPreview').hidden).toBe(true);
    expect(el('cbDragPreviewSummary').textContent).toBe('');
    expect(el('cbDragPreviewWarnings').hidden).toBe(true);
    expect(el('cbDragPreviewWarnings').children).toHaveLength(0);
    expect(el('cbDragPreviewError').textContent).toBe('');
    expect(() => hideDragPreview()).not.toThrow();
    expect(_mockDestroy).toHaveBeenCalledTimes(1);

    // A show after a hide builds a fresh chart.
    await showDragPreview(T4);
    expect(MockChart).toHaveBeenCalledTimes(2);
  });

  test('P9 hide before any show is safe', () => {
    expect(() => hideDragPreview()).not.toThrow();
    expect(_mockDestroy).not.toHaveBeenCalled();
  });

  test('P10 a hide during the Chart.js load prevents chart creation', async () => {
    const shown = showDragPreview(T4);
    hideDragPreview();
    await shown;
    expect(MockChart).not.toHaveBeenCalled();
    expect(el('cbDragPreview').hidden).toBe(true);
  });

  test('P11 toggle swaps the reference curve', async () => {
    await showDragPreview(T4);
    choose('G7');
    const chart = chartAt(0);
    expect(chart.data.datasets[1].label).toBe('G7 reference');
    expect(chart.data.datasets[1].data).toHaveLength(84);
    expect(chart.data.datasets[0].label).toBe('Your data');
    expect(_mockUpdate).toHaveBeenCalledWith('none');
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toBe(
      'Drag coefficient versus Mach chart: 4 points from your data with the G7 reference curve. 1 unusual.');
    choose('G5');
    expect(chart.data.datasets[1].label).toBe('G5 reference');
    expect(chart.data.datasets[1].data).toHaveLength(76);
  });

  test('P11 a toggle during the Chart.js load applies to the chart once built', async () => {
    const load = deferredLoad();
    const shown = showDragPreview(T4);
    choose('G7');
    expect(listenerErrors).toEqual([]);
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toContain('G7 reference curve');
    expect(_mockUpdate).not.toHaveBeenCalled();
    load.resolve();
    await shown;
    expect(chartAt(0).data.datasets[1].label).toBe('G7 reference');
  });

  test('P11 change events from other controls are ignored', async () => {
    await showDragPreview(T4);
    const other = document.createElement('input');
    other.name = 'somethingElse';
    other.value = 'G7';
    el('cbDragPreview').appendChild(other);
    other.dispatchEvent(new Event('change', { bubbles: true }));
    expect(_mockUpdate).not.toHaveBeenCalled();
    expect(chartAt(0).data.datasets[1].label).toBe('G1 reference');
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toContain('G1 reference curve');
  });

  test('P11 an unexpected radio value falls back to G1', async () => {
    await showDragPreview(T4);
    choose('G7');
    el('cbDragRefG5').value = 'G9';
    choose('G5');
    expect(listenerErrors).toEqual([]);
    expect(chartAt(0).data.datasets[1].label).toBe('G1 reference');
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toContain('the G1 reference curve');
  });

  test('P12 hide resets the toggle to G1', async () => {
    await showDragPreview(T4);
    choose('G7');
    hideDragPreview();
    expect(el('cbDragRefG1').checked).toBe(true);
    await showDragPreview(T4);
    expect(el('cbDragRefG1').checked).toBe(true);
    expect(chartAt(1).data.datasets[1].label).toBe('G1 reference');
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toContain('G1 reference curve');
  });

  test('P13 warnings list and canvas label', async () => {
    await showDragPreview(T4);
    expect(el('cbDragPreviewWarnings').hidden).toBe(false);
    expect(warnings()).toEqual(['Point 2: Mach 0.90, Cd 0.050. Unusual value — verify source data.']);
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toBe(
      'Drag coefficient versus Mach chart: 4 points from your data with the G1 reference curve. 1 unusual.');

    await showDragPreview(THIGH);
    expect(warnings()).toEqual(['Point 2: Mach 1.00, Cd 1.600. Unusual value — verify source data.']);

    await showDragPreview(T13);
    expect(warnings()).toHaveLength(11);
    expect(warnings()[9]).toBe('Point 10: Mach 1.80, Cd 0.050. Unusual value — verify source data.');
    expect(warnings()[10]).toBe('…and 2 more.');
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toContain(' 12 unusual.');

    await showDragPreview(TOK);
    expect(el('cbDragPreviewWarnings').hidden).toBe(true);
    expect(el('cbDragPreviewWarnings').children).toHaveLength(0);
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toBe(
      'Drag coefficient versus Mach chart: 3 points from your data with the G1 reference curve.');
  });

  test.each([
    [10, 10, 'Point 10: Mach 1.80, Cd 0.050. Unusual value — verify source data.'],
    [11, 11, '…and 1 more.'],
  ])('P13 %s unusual points make %s list items', async (unusual, items, lastText) => {
    await showDragPreview(makeTable(unusual + 1));
    expect(warnings()).toHaveLength(items);
    expect(warnings()[items - 1]).toBe(lastText);
  });

  test('P14 Chart.js load failure keeps the text parts and the next show retries', async () => {
    _loadChart.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await showDragPreview(T4);
    expect(CHART_LOAD_ERROR_MSG).toBe("Couldn't load the chart library. Check your connection and try again.");
    expect(el('cbDragPreviewError').textContent).toBe(CHART_LOAD_ERROR_MSG);
    expect(el('cbDragPreview').hidden).toBe(false);
    expect(el('cbDragPreviewSummary').textContent).toContain('4 points');
    expect(warnings()).toHaveLength(1);
    expect(MockChart).not.toHaveBeenCalled();

    const retry = showDragPreview(T4);
    expect(el('cbDragPreviewError').textContent).toBe('');
    await retry;
    expect(MockChart).toHaveBeenCalledTimes(1);
    expect(el('cbDragPreviewError').textContent).toBe('');
  });

  test('P14b a failure that lands after a hide writes nothing', async () => {
    const load = deferredLoad();
    const shown = showDragPreview(T4);
    hideDragPreview();
    load.reject(new Error('offline'));
    await shown;
    expect(el('cbDragPreviewError').textContent).toBe('');
    expect(MockChart).not.toHaveBeenCalled();
  });

  test.each([
    ['null', null],
    ['an empty array', []],
    ['a 2-point table', [pt(0, 0.3), pt(2.5, 0.3)]],
    ['a NaN Mach', [pt(NaN, 0.3), pt(1, 0.3), pt(2.5, 0.3)]],
    ['a string Cd', [pt(0, '<img src=x>'), pt(1, 0.3), pt(2.5, 0.3)]],
  ])('P15 invalid input (%s) stays hidden and hides a shown preview', async (_name, bad) => {
    await showDragPreview(bad);
    expect(el('cbDragPreview').hidden).toBe(true);
    expect(MockChart).not.toHaveBeenCalled();
    expect(el('cbDragPreviewSummary').textContent).toBe('');

    await showDragPreview(T4);
    await showDragPreview(bad);
    expect(el('cbDragPreview').hidden).toBe(true);
    expect(el('cbDragPreviewSummary').textContent).toBe('');
    expect(_mockDestroy).toHaveBeenCalledTimes(1);
    expect(MockChart).toHaveBeenCalledTimes(1);
  });

  test('P15b missing container: show and hide return without throwing', async () => {
    el('cbDragPreview').remove();
    await expect(showDragPreview(T4)).resolves.toBeUndefined();
    expect(() => hideDragPreview()).not.toThrow();
    expect(_loadChart).not.toHaveBeenCalled();
    expect(MockChart).not.toHaveBeenCalled();
  });

  test('P15b hide still destroys the chart and cancels a pending show if the container is gone', async () => {
    await showDragPreview(T4);
    const pending = showDragPreview(THIGH);
    el('cbDragPreview').remove();
    hideDragPreview();
    await pending;
    expect(_mockDestroy).toHaveBeenCalledTimes(1);
    expect(_mockUpdate).not.toHaveBeenCalled();
    expect(MockChart).toHaveBeenCalledTimes(1);
  });

  test.each(['drag-preview.js', 'drag-tables.js'])('P16 %s has no HTML sinks', file => {
    const src = fs.readFileSync(path.resolve(__dirname, '../app', file), 'utf-8');
    expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|external\s*:/);
  });

  test('P17 the toggle listener is wired once and removed on reset', async () => {
    await showDragPreview(T4);
    await showDragPreview(T4);
    _mockUpdate.mockClear();
    choose('G7');
    expect(_mockUpdate).toHaveBeenCalledTimes(1);

    _resetDragPreviewForTest();
    _mockUpdate.mockClear();
    const label = el('cbDragPreviewChart').getAttribute('aria-label');
    choose('G5');
    expect(listenerErrors).toEqual([]);
    expect(_mockUpdate).not.toHaveBeenCalled();
    expect(el('cbDragPreviewChart').getAttribute('aria-label')).toBe(label);

    // The next show wires a fresh listener.
    el('cbDragRefG1').checked = true;
    await showDragPreview(T4);
    _mockUpdate.mockClear();
    choose('G5');
    expect(_mockUpdate).toHaveBeenCalledTimes(1);
  });
});
