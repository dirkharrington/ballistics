'use strict';

import {
  isWebGLAvailable,
  initView3D,
  renderView3D,
  pauseView3D,
  resumeView3D,
  destroyView3D,
  _getView3DState,
} from '../app/view3d.js';

const threeMock = require('three');

function makeResult(id, name, points, extra = {}) {
  return {
    bullet: { id, name, hexColor: '#00d4ff' },
    request: {
      zeroRangeMeters: 100,
      maxRangeMeters: points[points.length - 1]?.rangeMeters ?? 0,
      temperatureC: 15,
    },
    maxOrdinateCm: 4.2,
    maxOrdinateRangeMeters: 55,
    points,
    ...extra,
  };
}

const SAMPLE_POINTS = [
  { rangeMeters: 0, dropCm: -3.8, velocityMps: 840, windDriftCm: 0, spinDriftCm: 0, timeOfFlightSec: 0 },
  { rangeMeters: 200, dropCm: -12, velocityMps: 680, windDriftCm: 6, spinDriftCm: 1, timeOfFlightSec: 0.25 },
  { rangeMeters: 600, dropCm: -320, velocityMps: 420, windDriftCm: 55, spinDriftCm: 8, timeOfFlightSec: 0.95 },
  { rangeMeters: 800, dropCm: -690, velocityMps: 330, windDriftCm: 110, spinDriftCm: 15, timeOfFlightSec: 1.48 },
];

function setupDom() {
  document.body.innerHTML = `
    <div id="view3dViewport" tabindex="0">
      <div id="view3dEmpty">Select rounds to view 3D trajectory</div>
      <div id="view3dFallback" hidden>WebGL unavailable</div>
    </div>
    <span id="view3dScaleBadge">Scale: Auto</span>
  `;
}

describe('S28-4 view3d Three.js scene renderer', () => {
  let origGetContext;
  let origRO;
  let roCallback;
  let mock2dCtx;

  beforeEach(() => {
    destroyView3D();
    setupDom();
    mock2dCtx = {
      clearRect: jest.fn(),
      fillText: jest.fn(),
      font: '',
      fillStyle: '',
      textAlign: '',
      textBaseline: '',
    };
    origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = jest.fn(kind => {
      if (kind === 'webgl2') return {};
      if (kind === '2d') return mock2dCtx;
      return null;
    });
    origRO = global.ResizeObserver;
    roCallback = null;
    global.ResizeObserver = jest.fn(cb => {
      roCallback = cb;
      return { observe: jest.fn(), disconnect: jest.fn() };
    });
  });

  afterEach(() => {
    destroyView3D();
    HTMLCanvasElement.prototype.getContext = origGetContext;
    global.ResizeObserver = origRO;
    jest.restoreAllMocks();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  test('isWebGLAvailable detects webgl2, webgl fallback, unavailable contexts, and thrown exceptions', () => {
    expect(isWebGLAvailable()).toBe(true);

    HTMLCanvasElement.prototype.getContext = jest.fn(kind => (kind === 'webgl' ? {} : null));
    expect(isWebGLAvailable()).toBe(true);

    HTMLCanvasElement.prototype.getContext = jest.fn(() => null);
    expect(isWebGLAvailable()).toBe(false);

    HTMLCanvasElement.prototype.getContext = jest.fn(() => { throw new Error('blocked'); });
    expect(isWebGLAvailable()).toBe(false);
  });

  test('initView3D shows #view3dFallback gracefully when WebGL is absent or WebGLRenderer throws', () => {
    document.getElementById('view3dViewport').remove();
    expect(initView3D()).toBe(false);
    expect(renderView3D([])).toBe(false);

    setupDom();
    HTMLCanvasElement.prototype.getContext = jest.fn(() => null);
    expect(initView3D()).toBe(false);
    expect(document.getElementById('view3dFallback').hidden).toBe(false);
    expect(document.getElementById('view3dEmpty').hidden).toBe(true);
    expect(_getView3DState().webglAvailable).toBe(false);

    destroyView3D();
    document.body.innerHTML = '<div id="view3dViewport"></div>';
    expect(initView3D()).toBe(false);

    setupDom();
    HTMLCanvasElement.prototype.getContext = jest.fn(kind => (kind === 'webgl2' ? {} : null));
    jest.spyOn(threeMock, 'WebGLRenderer').mockImplementationOnce(() => {
      throw new Error('context error');
    });
    expect(renderView3D([makeResult('a', 'Round A', SAMPLE_POINTS)])).toBe(false);
    expect(document.getElementById('view3dFallback').hidden).toBe(false);
  });

  test('initView3D initializes once, handles missing ResizeObserver & zero size, and renders empty state', () => {
    const origDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 0 });
    global.ResizeObserver = undefined;
    document.body.innerHTML = '<div id="view3dViewport"></div>';
    expect(initView3D()).toBe(true);
    expect(initView3D()).toBe(true);
    expect(_getView3DState().initialized).toBe(true);
    expect(renderView3D([])).toBe(true);
    expect(_getView3DState().activeScale).toBeNull();
    // Non-empty render without #view3dEmpty or #view3dScaleBadge succeeds cleanly
    expect(renderView3D([makeResult('x', 'Minimal', SAMPLE_POINTS)])).toBe(true);
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr });

    destroyView3D();
    setupDom();
    expect(renderView3D([])).toBe(true);
    expect(document.getElementById('view3dEmpty').hidden).toBe(false);
    expect(document.getElementById('view3dScaleBadge').textContent).toBe('Scale: Auto');
  });

  test('renderView3D draws Mach-colored tube, environment, ghost lines, milestones, 1x scale, and disposes cleanly', () => {
    const viewport = document.getElementById('view3dViewport');
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 900 });
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });

    const r1 = makeResult('r1', '308 Win', SAMPLE_POINTS);
    const r2 = makeResult('r2', '6.5 CM', [
      { rangeMeters: 0, dropCm: -3.8, velocityMps: 860, windDriftCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 800, dropCm: -540, velocityMps: 450, windDriftCm: 80, timeOfFlightSec: 1.25 },
    ]);
    const rSingle = makeResult('r3', 'SinglePt', [{ rangeMeters: 0, dropCm: -3.8, velocityMps: 800 }]);

    expect(renderView3D([r1, r2, rSingle], {}, {
      focalBulletId: 'r1',
      showOthers: true,
      unitSystem: 'imperial',
    })).toBe(true);

    const state = _getView3DState();
    expect(state.initialized).toBe(true);
    expect(state.focalBulletId).toBe('r1');
    expect(state.activeScale).toBeGreaterThan(1);
    expect(state.groupChildCount).toBeGreaterThan(5);
    expect(document.getElementById('view3dEmpty').hidden).toBe(true);
    expect(document.getElementById('view3dScaleBadge').textContent).toMatch(/^Scale: \d+× V\/L$/);
    expect(mock2dCtx.fillText).toHaveBeenCalled();

    // Missing focalBulletId falls back cleanly; 1x scale & null 2d context work without throwing
    HTMLCanvasElement.prototype.getContext = jest.fn(kind => (kind === 'webgl2' ? {} : null));
    renderView3D([r1, rSingle], {}, {
      focalBulletId: 'non-existent',
      showOthers: true,
      scaleMode: 1,
    });
    expect(_getView3DState().focalBulletId).toBe('r1');
    expect(document.getElementById('view3dScaleBadge').textContent).toBe('Scale: 1× True');

    // Single-point focal trajectory skips tube & shadow cleanly
    renderView3D([rSingle], {}, { showOthers: false });
    expect(_getView3DState().focalBulletId).toBe('r3');

    // ResizeObserver handles both non-zero and 0 clientWidth/clientHeight, plus detached viewport
    roCallback();
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 0 });
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 0 });
    roCallback();
    viewport.remove();
    roCallback();

    destroyView3D();
    destroyView3D();
    expect(_getView3DState().initialized).toBe(false);
    expect(_getView3DState().groupChildCount).toBe(0);
  });

  test('handles pauseView3D, resumeView3D, visibilitychange, contextlost/restored, and pagehide', () => {
    const r1 = makeResult('r1', '308 Win', SAMPLE_POINTS);
    initView3D();
    const canvas = document.querySelector('#view3dViewport canvas');

    // WebGL context lost without prior render args -> restore is a no-op
    const lostEv = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEv);
    expect(lostEv.defaultPrevented).toBe(true);
    expect(_getView3DState().contextLost).toBe(true);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(_getView3DState().contextLost).toBe(false);

    // Pausing defers renders until resumeView3D
    pauseView3D();
    expect(_getView3DState().paused).toBe(true);
    renderView3D([r1], {}, {});
    resumeView3D();
    expect(_getView3DState().paused).toBe(false);
    // Calling resumeView3D when already clean does not throw or re-render needlessly
    resumeView3D();

    // Context restore with _lastRenderArgs re-renders scene
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(_getView3DState().contextLost).toBe(false);

    // visibilitychange pauses & resumes
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(_getView3DState().paused).toBe(true);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(_getView3DState().paused).toBe(false);

    // pagehide disposes renderer cleanly
    window.dispatchEvent(new Event('pagehide'));
    expect(_getView3DState().initialized).toBe(false);
  });
});
