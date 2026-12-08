'use strict';

const fs = require('fs');
const path = require('path');
const { CUSTOM_BULLETS_KEY } = require('../../app/custom-bullets.js');

let _cachedBodyHtml = null;
let _cachedBodyNode = null;

/**
 * Return the `<body>` inner markup of `app/index.html` with module scripts stripped,
 * cached once per Jest worker process so all UI test suites mount the real HTML shell.
 */
function _ensureAppBody() {
  if (_cachedBodyNode === null) {
    const htmlPath = path.resolve(__dirname, '../../app/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.body || !doc.body.innerHTML.trim()) {
      throw new Error(`Could not locate <body> in ${htmlPath}`);
    }
    for (const script of doc.body.querySelectorAll('script')) {
      script.remove();
    }
    _cachedBodyNode = doc.body;
    _cachedBodyHtml = doc.body.innerHTML;
  }
}

function getAppBodyHtml() {
  _ensureAppBody();
  return _cachedBodyHtml;
}

/** Populate `document.body` with the real `app/index.html` application markup. */
function mountAppDOM() {
  _ensureAppBody();
  document.body.replaceWith(_cachedBodyNode.cloneNode(true));
}

/**
 * Replace `document.body` with clones of the named subtrees of the real `app/index.html` body.
 * Use only when every function under test looks up IDs inside those subtrees. `requireEl` throws
 * on anything else, so a too-small fragment fails loudly (contracts/required-dom.md section 6.1).
 * @param {...string} rootIds element IDs of the subtree roots to keep
 */
function mountAppFragment(...rootIds) {
  _ensureAppBody();
  const body = document.createElement('body');
  for (const id of rootIds) {
    const root = _cachedBodyNode.querySelector(`[id="${id}"]`);
    if (root === null) throw new Error(`mountAppFragment: #${id} is not in app/index.html`);
    body.appendChild(root.cloneNode(true));
  }
  document.body.replaceWith(body);
}

/** Apply standard jsdom globals needed by ballistics test suites and return async flush helper. */
function setupTestEnv() {
  const { TextEncoder, TextDecoder } = require('util');
  if (!global.TextEncoder) global.TextEncoder = TextEncoder;
  if (!global.TextDecoder) global.TextDecoder = TextDecoder;
  global.console.warn = jest.fn();
  HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

  async function flushMicrotasks(ticks = 6) {
    for (let i = 0; i < ticks; i++) await Promise.resolve();
  }

  return { flushMicrotasks };
}

/** Shared `beforeEach` reset for split `tests/ballistics*.test.js` suites. */
function resetBallisticsTestState(mod, {
  MockChart,
  mockChartDestroy,
  mockChartUpdate,
  mockChartDraw,
  simulateAsync,
}) {
  jest.useFakeTimers();
  mountAppDOM();
  localStorage.clear();
  mod._resetState();
  MockChart.mockClear();
  mockChartDestroy.mockClear();
  mockChartUpdate.mockClear();
  mockChartDraw.mockClear();
  global.console.warn.mockClear();
  simulateAsync.mockReset();
  simulateAsync.mockImplementation((bullet, params) => Promise.resolve({
    bullet,
    request: params,
    points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
    maxOrdinateCm: 0,
    maxOrdinateRangeMeters: 0,
    supersonicLimitMeters: 0,
  }));
  history.replaceState(null, '', '/');
}

function makeCustomRecord(overrides = {}) {
  return {
    id:                     'usr-3f2b8c1e9a4d4e6f',
    name:                   '175gr SMK handload',
    shortName:              '308 175',
    bulletWeightGrains:     175,
    ballisticCoefficientG1: 0.505,
    ballisticCoefficientG7: 0.243,
    ballisticCoefficientG5: null,
    bulletDiameterInches:   0.308,
    muzzleVelocityFps:      2600,
    ...overrides,
  };
}

function makeTableResults() {
  return [{
    bullet: {
      id: '308-win-168gr',
      name: '.308 Win 168gr',
      muzzleVelocityMps: 807,
      muzzleEnergyJoules: 3552,
      ballisticCoefficient: 0.475,
      bulletWeightGrams: 10.89,
    },
    request: {},
    points: [
      { rangeMeters: 200, dropCm: -10, velocityMps: 700, energyJoules: 2800, windDriftCm: 3, timeOfFlightSec: 0.28 },
      { rangeMeters: 100, dropCm: -3,  velocityMps: 760, energyJoules: 3100, windDriftCm: 1, timeOfFlightSec: 0.13 },
    ],
    maxOrdinateCm: 5,
    maxOrdinateRangeMeters: 50,
    supersonicLimitMeters: 800,
  }];
}

module.exports = {
  CUSTOM_BULLETS_KEY,
  makeCustomRecord,
  makeTableResults,
  getAppBodyHtml,
  mountAppDOM,
  mountAppFragment,
  setupTestEnv,
  resetBallisticsTestState,
};
