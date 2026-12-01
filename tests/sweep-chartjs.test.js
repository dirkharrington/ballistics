/**
 * Multi-bullet sweep charts built with the real Chart.js, which runs legend
 * callbacks inside the constructor. Only the canvas and ResizeObserver, which
 * jsdom lacks, are stubbed.
 */
jest.mock('chart.js', () => jest.requireActual('../node_modules/chart.js/dist/chart.cjs'));

jest.mock('../app/physics/engine-async.ts', () => ({ simulateAsync: jest.fn() }));

const { Chart } = require('chart.js');
const { _getChartState, destroyCharts, _resetChartState } = require('../app/charts.js');
const { SWEEP_CHART_IDS, renderSweepCharts } = require('../app/sweep.js');

/** A 2D context that accepts every drawing call and records the fill color of each text. */
function fakeContext(canvas, textFills) {
  const saved = [];
  const target = {
    canvas,
    fillStyle: '#000000',
    save: function save() { saved.push(this.fillStyle); },
    restore: function restore() { this.fillStyle = saved.pop(); },
    measureText: text => ({ width: String(text).length * 6 }),
    fillText: function fillText(text) { textFills.set(text, this.fillStyle); },
  };
  return new Proxy(target, {
    // `length` must stay undefined, or Chart.js treats the context as a collection
    get: (obj, key) => (key in obj || key === 'length' ? obj[key] : () => {}),
  });
}

function makeEntry(id, name, hexColor, step) {
  return {
    bullet: { id, name, hexColor },
    points: [0, 100, 200].map(rangeMeters => ({
      rangeMeters, dropCm: -rangeMeters / 10, windDriftCm: step, velocityMps: 800 - rangeMeters,
    })),
    sweepStepIndex: step,
    sweepBulletCount: 2,
  };
}

const results = () => [
  makeEntry('real-a', 'Real A', '#ff0000', 0),
  makeEntry('real-a', 'Real A', '#ff0000', 1),
  makeEntry('real-b', 'Real B', '#00ff00', 0),
  makeEntry('real-b', 'Real B', '#00ff00', 1),
];

let textFills;
const { getContext } = HTMLCanvasElement.prototype;

beforeEach(() => {
  document.body.innerHTML = `
    <div id="emptyState"></div>
    <div id="resultsContainer"><div id="chartContainer"></div></div>`;
  textFills = new Map();
  const contexts = new WeakMap();
  HTMLCanvasElement.prototype.getContext = function () {
    if (!contexts.has(this)) contexts.set(this, fakeContext(this, textFills));
    return contexts.get(this);
  };
  // jsdom does no layout, and Chart.js draws nothing into a zero-sized chart
  jest.spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 600, height: 300, top: 0, left: 0, right: 600, bottom: 300 });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
});

afterEach(() => {
  destroyCharts();
  _resetChartState();
  HTMLCanvasElement.prototype.getContext = getContext;
  delete window.ResizeObserver;
  delete window.matchMedia;
  jest.restoreAllMocks();
});

test('real Chart.js builds the three multi-bullet charts and keeps legend toggles', async () => {
  await expect(renderSweepCharts(results(), 'wind')).resolves.toBe(true);

  const { charts } = _getChartState();
  for (const id of SWEEP_CHART_IDS) {
    expect(charts[id]).toBeInstanceOf(Chart);
    expect(charts[id].data.datasets).toHaveLength(4);
    expect(charts[id].legend.legendItems.map(item => item.text))
      .toEqual(['Real A', 'Real B', '0 km/h', '10 km/h']);
  }

  const drop = charts.sweepDropChart;
  const { legend } = drop;
  legend.options.onClick.call(legend, null, legend.legendItems[1], legend);
  expect([0, 1, 2, 3].map(i => drop.isDatasetVisible(i))).toEqual([true, true, false, false]);

  await renderSweepCharts(results(), 'wind');
  expect(_getChartState().charts.sweepDropChart).toBe(drop);
  expect([0, 1, 2, 3].map(i => drop.isDatasetVisible(i))).toEqual([true, true, false, false]);
  expect(drop.legend.legendItems[1].hidden).toBe(true);

  // Legend text is drawn in the configured label color, not the canvas default
  textFills.clear();
  drop.draw();
  expect(textFills.get('Real A')).toBe(drop.options.plugins.legend.labels.color);
});
