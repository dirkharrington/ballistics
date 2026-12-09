'use strict';

const {
  isWebGLAvailable,
  initView3D,
  renderView3D,
  setCameraPreset,
  applyView3DTheme,
  setView3DUnitSystem,
  exportView3DPng,
  togglePlayback,
  stopPlayback,
  scrubToRange,
  pauseView3D,
  resumeView3D,
  destroyView3D,
  _getView3DState,
  VIEW3D_SCALE_KEY,
} = require('../app/view3d.js');

const threeMock = require('three');
const { OrbitControls: OrbitControlsMock } = require('three/addons/controls/OrbitControls.js');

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
    <div id="view3dCameraBar">
      <button type="button" data-camera-preset="isometric">Isometric</button>
      <button type="button" data-camera-preset="shooter">Shooter POV</button>
      <button type="button" data-camera-preset="side">Side Profile</button>
      <button type="button" data-camera-preset="top">Top-Down</button>
      <button type="button" data-camera-preset="target">Target View</button>
    </div>
    <select id="view3dScaleSelect">
      <option value="auto" selected>Auto</option>
      <option value="1">1×</option>
      <option value="10">10×</option>
      <option value="25">25×</option>
    </select>
    <button type="button" id="view3dResetCamBtn">Reset</button>
    <button type="button" id="view3dExportPngBtn">PNG</button>
    <div id="view3dViewport" tabindex="0">
      <div id="view3dEmpty">Select rounds to view 3D trajectory</div>
      <div id="view3dFallback" hidden>WebGL unavailable</div>
      <div id="view3dHud" hidden></div>
    </div>
    <span id="view3dScaleBadge">Scale: Auto</span>
    <button type="button" id="view3dPlayBtn" aria-pressed="false">▶ Play</button>
    <select id="view3dSpeedSelect">
      <option value="1">1×</option>
      <option value="0.25" selected>0.25×</option>
      <option value="0.1">0.1×</option>
      <option value="bad">bad</option>
    </select>
    <input type="range" id="view3dScrubber" min="0" max="1000" value="0">
    <span id="view3dScrubLabel">0 m</span>
  `;
}

describe('S28-4 view3d Three.js scene renderer', () => {
  let origGetContext;
  let origRO;
  let roCallback;
  let mock2dCtx;

  beforeEach(() => {
    destroyView3D();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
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
    localStorage.clear();
    delete document.documentElement.dataset.theme;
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

  test('S28-5: OrbitControls, camera presets, tweening, reduced-motion, keyboard shortcuts, and bv_view3dScale persistence', () => {
    const rafQueue = [];
    let rafId = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push({ id: rafId, cb });
      return rafId++;
    });
    const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
      const idx = rafQueue.findIndex(item => item.id === id);
      if (idx !== -1) rafQueue.splice(idx, 1);
    });
    let nowMs = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => nowMs);

    // Preset/export calls before init return safely
    expect(setCameraPreset('top')).toBe(false);
    expect(exportView3DPng()).toBeNull();
    expect(applyView3DTheme('light')).toBe(false);
    expect(togglePlayback()).toBe(false);

    // Pre-render camera preset falls back to DEFAULT_BOUNDS; invalid initial speed value is ignored cleanly
    document.getElementById('view3dSpeedSelect').value = 'bad';
    expect(initView3D()).toBe(true);
    expect(setCameraPreset('top', { instant: true })).toBe(true);
    destroyView3D();
    setupDom();

    // Stored scale value persists and restores on init
    localStorage.setItem(VIEW3D_SCALE_KEY, '10');
    const r1 = makeResult('r1', '308 Win', SAMPLE_POINTS);
    expect(renderView3D([r1], {}, {})).toBe(true);
    expect(_getView3DState().activeScale).toBe(10);
    expect(document.getElementById('view3dScaleSelect').value).toBe('10');

    // OrbitControls listener fires _renderOnce on user drag change
    OrbitControlsMock._lastInstance._listeners.change[0]();

    // Scale dropdown changes persist to localStorage and preserve camera
    const scaleSelect = document.getElementById('view3dScaleSelect');
    scaleSelect.value = 'auto';
    scaleSelect.dispatchEvent(new Event('change'));
    expect(localStorage.getItem(VIEW3D_SCALE_KEY)).toBe('auto');

    // Invalid stored scale option falls back cleanly on fresh init
    destroyView3D();
    localStorage.setItem(VIEW3D_SCALE_KEY, 'not-a-scale');
    setupDom();
    expect(initView3D()).toBe(true);
    expect(document.getElementById('view3dScaleSelect').value).toBe('auto');

    // Scale change before any render does not throw
    const freshScaleSelect = document.getElementById('view3dScaleSelect');
    freshScaleSelect.value = '25';
    freshScaleSelect.dispatchEvent(new Event('change'));
    expect(localStorage.getItem(VIEW3D_SCALE_KEY)).toBe('25');

    // Camera preset buttons & Reset button trigger tweened transitions
    renderView3D([r1], {}, {});
    const bar = document.getElementById('view3dCameraBar');
    bar.click(); // clicking bar itself (no preset button) is ignored
    bar.querySelector('[data-camera-preset="top"]').click();
    expect(_getView3DState().activePreset).toBe('top');
    expect(bar.querySelector('[data-camera-preset="top"]').getAttribute('aria-pressed')).toBe('true');

    // Step tween mid-way then start another tween (cancels previous rAF) then finish
    expect(rafQueue.length).toBeGreaterThan(0);
    nowMs = 1150;
    rafQueue.shift().cb(nowMs);
    expect(rafQueue.length).toBe(1);

    document.getElementById('view3dResetCamBtn').click();
    expect(cancelSpy).toHaveBeenCalled();
    expect(_getView3DState().activePreset).toBe('isometric');
    nowMs = 1600;
    rafQueue.shift().cb(nowMs);
    expect(rafQueue).toHaveLength(0);

    // Destroy mid-tween leaves callback guarded if already scheduled
    setCameraPreset('side');
    const danglingTween = rafQueue.shift();
    destroyView3D();
    danglingTween.cb(2000);

    // Keyboard shortcuts on #view3dViewport: 1-5 presets, R reset, Space playback, other keys ignored
    setupDom();
    window.matchMedia = jest.fn(() => ({ matches: true })); // reduced-motion snaps immediately
    renderView3D([r1], {}, {});
    const vp = document.getElementById('view3dViewport');
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: '2', cancelable: true }));
    expect(_getView3DState().activePreset).toBe('shooter');
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', cancelable: true }));
    expect(_getView3DState().activePreset).toBe('isometric');
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', cancelable: true }));
    expect(_getView3DState().activePreset).toBe('isometric');
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    expect(_getView3DState().playing).toBe(true);
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', cancelable: true }));
    stopPlayback();

    // Unknown preset string normalizes to isometric without throwing
    expect(setCameraPreset('unknown-preset', { instant: true })).toBe(true);
    expect(_getView3DState().activePreset).toBe('isometric');
    delete window.matchMedia;
  });

  test('S28-6: playback rAF loop, speed selector, manual scrubber pause, and HUD updates without innerHTML', () => {
    const rafQueue = [];
    let rafId = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push({ id: rafId, cb });
      return rafId++;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
      const idx = rafQueue.findIndex(item => item.id === id);
      if (idx !== -1) rafQueue.splice(idx, 1);
    });
    let nowMs = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => nowMs);

    const r1 = makeResult('r1', '308 Win', SAMPLE_POINTS);
    renderView3D([r1], { windSpeedKph: 16, windDirectionDeg: 90 }, {});

    const hud = document.getElementById('view3dHud');
    const playBtn = document.getElementById('view3dPlayBtn');
    const speedSel = document.getElementById('view3dSpeedSelect');
    const scrubber = document.getElementById('view3dScrubber');

    expect(hud.hidden).toBe(false);
    expect(hud.children).toHaveLength(4);
    expect(hud.textContent).toContain('m');
    expect(hud.textContent).toContain('MOA');

    // Change playback speed (valid + invalid option)
    speedSel.value = '1';
    speedSel.dispatchEvent(new Event('change'));
    speedSel.value = 'bad';
    speedSel.dispatchEvent(new Event('change'));

    // Play -> step forward -> verify HUD/scrubber progress
    playBtn.click();
    expect(_getView3DState().playing).toBe(true);
    expect(playBtn.getAttribute('aria-pressed')).toBe('true');

    nowMs = 100;
    rafQueue.shift().cb(nowMs);
    expect(_getView3DState().scrubRangeMeters).toBeGreaterThan(0);

    // Manual scrubber pauses playback
    scrubber.value = '400';
    scrubber.dispatchEvent(new Event('input'));
    expect(_getView3DState().playing).toBe(false);
    expect(_getView3DState().scrubRangeMeters).toBe(400);

    // Toggle play/pause on second click, then play through to maxRangeMeters
    playBtn.click();
    expect(_getView3DState().playing).toBe(true);
    playBtn.click();
    expect(_getView3DState().playing).toBe(false);

    scrubToRange(790);
    playBtn.click();
    nowMs = 200;
    rafQueue.shift().cb(nowMs);
    expect(_getView3DState().playing).toBe(false);
    expect(_getView3DState().scrubRangeMeters).toBe(800);

    // Replaying at maxRange resets cleanly to 0 and aborts safely if paused mid-frame
    playBtn.click();
    expect(_getView3DState().scrubRangeMeters).toBe(0);
    const frame = rafQueue.shift();
    pauseView3D();
    frame.cb(250);
    expect(_getView3DState().playing).toBe(false);

    // Trajectory with coriolisDeflectionCm hits full W/S/C drift breakdown branch
    resumeView3D();
    renderView3D([makeResult('rc', 'Coriolis', [
      { rangeMeters: 0, dropCm: -3.8, velocityMps: 840, windDriftCm: 0, spinDriftCm: 0, coriolisDeflectionCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 500, dropCm: -200, velocityMps: 500, windDriftCm: 40, spinDriftCm: 5, coriolisDeflectionCm: 3, timeOfFlightSec: 0.7 },
    ])], {}, {});
    scrubToRange(250);
    expect(hud.textContent).toContain('W ');
    expect(hud.textContent).toContain('S ');
    expect(hud.textContent).toContain('C ');
  });

  test('S28-7 & S28-8: target plate, wind arrow disposal, theme sync, unit preservation, and PNG export', () => {
    const r1 = makeResult('r1', '308 Win 175gr SMK', SAMPLE_POINTS);
    const r2 = makeResult('r2', '6.5 CM', [
      { rangeMeters: 0, dropCm: -3.8, velocityMps: 860, windDriftCm: 0, timeOfFlightSec: 0 },
      { rangeMeters: 800, dropCm: -540, velocityMps: 450, windDriftCm: 0, timeOfFlightSec: 1.25 },
    ]);

    // Theme before first render after init
    document.documentElement.dataset.theme = 'light';
    initView3D();
    expect(applyView3DTheme('light')).toBe(true);
    expect(setView3DUnitSystem('imperial')).toBe(true);
    expect(document.getElementById('view3dScrubLabel').textContent).toBe('0 yd');

    // Render with non-zero wind (ArrowHelper added), showOthers, then re-render with 0 wind (ArrowHelper disposed)
    renderView3D([r1, r2], { windSpeedKph: 18, windDirectionDeg: 270 }, { showOthers: true, unitSystem: 'metric' });
    scrubToRange(300);

    applyView3DTheme('dark');
    expect(_getView3DState().theme).toBe('dark');
    setView3DUnitSystem('imperial');
    expect(_getView3DState().unitSystem).toBe('imperial');
    expect(_getView3DState().scrubRangeMeters).toBe(300);
    expect(document.getElementById('view3dScrubLabel').textContent).toBe('328 yd');
    expect(document.getElementById('view3dHud').textContent).toContain('yd');

    // PNG export renders frame and triggers download
    const canvas = document.querySelector('#view3dViewport canvas');
    canvas.toDataURL = jest.fn(() => 'data:image/png;base64,abc123');
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    document.getElementById('view3dExportPngBtn').click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const exported = exportView3DPng();
    expect(exported.filename).toBe('308-win-175gr-smk-3d-trajectory.png');

    // Context lost blocks PNG export safely
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(exportView3DPng()).toBeNull();
    canvas.dispatchEvent(new Event('webglcontextrestored'));

    // Re-render with 0 wind omits wind ArrowHelper without errors
    renderView3D([r1], { windSpeedKph: 0 }, { showOthers: false });
    expect(applyView3DTheme('invalid-defaults-dark')).toBe(true);
    expect(_getView3DState().theme).toBe('dark');
  });
});
