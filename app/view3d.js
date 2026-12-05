// ── Three.js 3D Trajectory Scene Renderer (S28-4..S28-8) ────────────────────
// Lazily loaded via app/ballistics.js when #tab-3d is activated. Zero HTML sinks.

import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Color,
  Vector3,
  CatmullRomCurve3,
  TubeGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  SphereGeometry,
  RingGeometry,
  GridHelper,
  ArrowHelper,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  AmbientLight,
  DirectionalLight,
  Group,
  OrbitControls,
} from './view3d-loader.js';
import {
  SCALE_STEPS,
  CAMERA_PRESETS,
  projectTrajectory3D,
  interpolateFlightState,
  getCameraPreset,
  extractMilestones,
  computeWindVector3D,
  windCompassLabel,
  buildView3dPngFilename,
} from './view3d-math.js';
import { colorFor } from './charts.js';
import { toDisplay, unitLabel } from './units.js';
import { safeGetItem, safeSetItem } from './prefs.js';

export const VIEW3D_SCALE_KEY = 'bv_view3dScale';

const CAMERA_TWEEN_MS = 300;
const DEFAULT_WIDTH = 640;
const DEFAULT_HEIGHT = 400;
const DEFAULT_BOUNDS = Object.freeze({
  minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: -100, maxZ: 0,
  centerX: 0, centerY: 0, centerZ: -50, spanX: 10, spanY: 10, spanZ: 100,
});

const MACH_RGB = Object.freeze({
  supersonic: [0.0, 0.83, 1.0],
  transonic:  [1.0, 0.67, 0.0],
  subsonic:   [1.0, 0.25, 0.25],
});

const MILESTONE_COLOR = Object.freeze({
  zero:      0x4ade80,
  peak:      0xfacc15,
  transonic: 0xffaa00,
  subsonic:  0xff4040,
});

const VIEW3D_PALETTES = Object.freeze({
  dark: Object.freeze({
    background:     0x080b0f,
    gridMajor:      0x2a455a,
    gridMinor:      0x162432,
    rangeSprite:    '#7397ac',
    milestoneLabel: '#e6f4fa',
    targetLabel:    '#c8dde8',
    shadow:         0x3a5060,
    dropStick:      0x274055,
    los:            0x00d4ff,
    tracer:         0xffffff,
    halo:           0x00d4ff,
    targetRing:     0x7397ac,
    windArrow:      0x38bdf8,
    windLabel:      '#7dd3fc',
  }),
  light: Object.freeze({
    background:     0xf1f5f9,
    gridMajor:      0x94a3b8,
    gridMinor:      0xcbd5e1,
    rangeSprite:    '#334155',
    milestoneLabel: '#0f172a',
    targetLabel:    '#0f172a',
    shadow:         0x64748b,
    dropStick:      0x94a3b8,
    los:            0x0284c7,
    tracer:         0x0f172a,
    halo:           0x0284c7,
    targetRing:     0x475569,
    windArrow:      0x0284c7,
    windLabel:      '#0369a1',
  }),
});

let _renderer = null;
let _scene = null;
let _camera = null;
let _controls = null;
let _trajectoryGroup = null;
let _tracerMesh = null;
let _haloMesh = null;
let _resizeObserver = null;
let _listenerController = null;
let _webglUnavailable = false;
let _paused = false;
let _contextLost = false;
let _dirtyWhilePaused = false;
let _suppressControlRender = false;
let _focalBulletId = null;
let _focalBulletName = 'trajectory';
let _activeScale = null;
let _activePreset = 'isometric';
let _activeBounds = null;
let _projectedPoints = [];
let _maxRangeMeters = 0;
let _scrubRangeMeters = 0;
let _unitSystem = 'metric';
let _theme = 'dark';
let _playbackRate = 0.25;
let _playing = false;
let _playbackRaf = null;
let _tweenRaf = null;
let _lastFrameTs = 0;
let _lastRenderArgs = null;

function _el(id) {
  return document.getElementById(id);
}

function _resolveTheme(theme) {
  return theme === 'light' ? 'light' : 'dark';
}

function _palette() {
  return VIEW3D_PALETTES[_theme];
}

function _parseScaleOption(raw) {
  if (raw === 'auto') return 'auto';
  const num = Number(raw);
  return SCALE_STEPS.includes(num) ? num : 'auto';
}

function _prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

function _cancelTweenRaf() {
  if (_tweenRaf !== null) {
    cancelAnimationFrame(_tweenRaf);
    _tweenRaf = null;
  }
}

/** Detect browser WebGL/WebGL2 support safely without throwing. */
export function isWebGLAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function _showFallback() {
  _webglUnavailable = true;
  const fallback = _el('view3dFallback');
  if (fallback) fallback.hidden = false;
  const empty = _el('view3dEmpty');
  if (empty) empty.hidden = true;
}

function _disposeTrajectoryGroup() {
  _tracerMesh = null;
  _haloMesh = null;
  if (!_trajectoryGroup) return;
  for (const child of _trajectoryGroup.children) {
    if (child.dispose) {
      child.dispose();
      continue;
    }
    if (child.geometry) child.geometry.dispose();
    if (child.material.map) child.material.map.dispose();
    child.material.dispose();
  }
  _trajectoryGroup.clear();
}

function _renderOnce() {
  if (!_renderer || _paused || _contextLost) {
    _dirtyWhilePaused = true;
    return;
  }
  _dirtyWhilePaused = false;
  _renderer.render(_scene, _camera);
}

function _applyControlsTarget(x, y, z) {
  _suppressControlRender = true;
  _controls.target.set(x, y, z);
  _controls.update();
  _suppressControlRender = false;
}

function _syncCameraButtons() {
  const bar = _el('view3dCameraBar');
  if (!bar) return;
  for (const btn of bar.querySelectorAll('[data-camera-preset]')) {
    const active = btn.dataset.cameraPreset === _activePreset;
    btn.setAttribute('aria-pressed', String(active));
  }
}

function _syncPlayButton() {
  const btn = _el('view3dPlayBtn');
  if (!btn) return;
  btn.textContent = _playing ? '❚❚ Pause' : '▶ Play';
  btn.setAttribute('aria-pressed', String(_playing));
}

function _syncScaleSelect(mode) {
  const select = _el('view3dScaleSelect');
  if (!select) return;
  const val = String(mode);
  for (const opt of select.options) {
    if (opt.value === val) {
      select.value = val;
      return;
    }
  }
}

function _syncScrubber(rangeMeters, maxRangeMeters) {
  const scrubber = _el('view3dScrubber');
  const label = _el('view3dScrubLabel');
  if (scrubber) {
    scrubber.max = String(Math.round(maxRangeMeters));
    scrubber.value = String(Math.round(rangeMeters));
  }
  if (label) {
    label.textContent = `${Math.round(toDisplay('range', rangeMeters, _unitSystem))} ${unitLabel('range', _unitSystem)}`;
  }
}

function _updateHud(state) {
  const hud = _el('view3dHud');
  if (!hud) return;
  if (!state) {
    hud.hidden = true;
    hud.replaceChildren();
    return;
  }
  const sys = _unitSystem;
  const line1 = document.createElement('div');
  line1.textContent =
    `${Math.round(toDisplay('range', state.rangeMeters, sys))} ${unitLabel('range', sys)}`
    + ` · Mach ${state.mach.toFixed(2)} (${state.regime.toUpperCase()})`
    + ` · ${state.timeOfFlightSec.toFixed(2)} s`;

  const line2 = document.createElement('div');
  line2.textContent =
    `Vel ${Math.round(toDisplay('velocity', state.velocityMps, sys))} ${unitLabel('velocity', sys)}`
    + ` · ${Math.round(toDisplay('energy', state.energyJoules, sys))} ${unitLabel('energy', sys)}`;

  const line3 = document.createElement('div');
  line3.textContent =
    `Drop ${toDisplay('drop', state.verticalCm, sys).toFixed(1)} ${unitLabel('drop', sys)}`
    + ` (${state.moa.toFixed(1)} MOA / ${state.mrad.toFixed(1)} mrad)`;

  const line4 = document.createElement('div');
  const driftVal = toDisplay('drift', state.lateralCm, sys).toFixed(1);
  const driftUnit = unitLabel('drift', sys);
  const parts = [];
  if (state.windCm !== 0) parts.push(`W ${toDisplay('drift', state.windCm, sys).toFixed(1)}`);
  if (state.spinCm !== 0) parts.push(`S ${toDisplay('drift', state.spinCm, sys).toFixed(1)}`);
  if (state.coriolisCm !== 0) parts.push(`C ${toDisplay('drift', state.coriolisCm, sys).toFixed(1)}`);
  line4.textContent = parts.length > 0
    ? `Drift ${driftVal} ${driftUnit} (${parts.join(' / ')})`
    : `Drift ${driftVal} ${driftUnit}`;

  hud.replaceChildren(line1, line2, line3, line4);
  hud.hidden = false;
}

function _applyScrubState(rangeMeters) {
  _scrubRangeMeters = Math.min(Math.max(rangeMeters, 0), _maxRangeMeters);
  _syncScrubber(_scrubRangeMeters, _maxRangeMeters);
  if (_projectedPoints.length < 2) {
    _updateHud(null);
    return;
  }
  const state = interpolateFlightState(_projectedPoints, _scrubRangeMeters);
  _tracerMesh.position.set(state.x, state.y, state.z);
  _haloMesh.position.set(state.x, state.y, state.z);
  _updateHud(state);
}

function _handleResize() {
  const viewport = _el('view3dViewport');
  if (!viewport || !_renderer || !_camera) return;
  const width = viewport.clientWidth || DEFAULT_WIDTH;
  const height = viewport.clientHeight || DEFAULT_HEIGHT;
  _camera.aspect = width / height;
  _camera.updateProjectionMatrix();
  _renderer.setSize(width, height);
  _renderOnce();
}

function _createTextSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 28px "Share Tech Mono", monospace';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 32);
  }
  const texture = new CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new SpriteMaterial({ map: texture, transparent: true });
  const sprite = new Sprite(material);
  sprite.scale.set(18, 4.5, 1);
  return sprite;
}

function _buildLine(vecPoints, color, opacity, dashed = false) {
  const geometry = new BufferGeometry().setFromPoints(vecPoints);
  const material = dashed
    ? new LineDashedMaterial({ color, dashSize: 6, gapSize: 4, opacity, transparent: true })
    : new LineBasicMaterial({ color, opacity, transparent: true });
  const line = new Line(geometry, material);
  if (dashed) line.computeLineDistances();
  return line;
}

function _buildFocalTube(projectedPoints) {
  const vecs = projectedPoints.map(p => new Vector3(p.x, p.y, p.z));
  const curve = new CatmullRomCurve3(vecs);
  const segments = Math.max(projectedPoints.length * 2, 24);
  const geom = new TubeGeometry(curve, segments, 0.35, 8, false);
  const count = geom.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const maxIdx = projectedPoints.length - 1;
  for (let i = 0; i < count; i++) {
    const idx = Math.min(maxIdx, Math.round((i / Math.max(count - 1, 1)) * maxIdx));
    const rgb = MACH_RGB[projectedPoints[idx].regime];
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
  }
  geom.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 });
  return new Mesh(geom, material);
}

function _addRangeEnvironment(projected, maxRangeM, unitSystem, palette) {
  const groundY = Math.min(projected.bounds.minY, 0) - 0.5;
  const rangeSpan = Math.max(maxRangeM, 100);
  const step = rangeSpan >= 600 ? 200 : 100;
  const divisions = Math.max(Math.round(rangeSpan / step), 2);
  const grid = new GridHelper(rangeSpan, divisions, palette.gridMajor, palette.gridMinor);
  grid.position.set(0, groundY, -rangeSpan / 2);
  _trajectoryGroup.add(grid);

  for (let r = step; r <= rangeSpan; r += step) {
    const labelText = `${Math.round(toDisplay('range', r, unitSystem))} ${unitLabel('range', unitSystem)}`;
    const sprite = _createTextSprite(labelText, palette.rangeSprite);
    sprite.position.set(-4, groundY + 1.5, -r);
    _trajectoryGroup.add(sprite);
  }

  const originMesh = new Mesh(
    new SphereGeometry(0.45, 12, 12),
    new MeshBasicMaterial({ color: palette.los }),
  );
  originMesh.position.set(0, 0, 0);
  _trajectoryGroup.add(originMesh);

  const losLine = _buildLine(
    [new Vector3(0, 0, 0), new Vector3(0, 0, -rangeSpan)],
    palette.los,
    0.65,
    true,
  );
  _trajectoryGroup.add(losLine);
  return { groundY, rangeSpan, step };
}

function _addDownrangeTarget(projected, results, focal, showOthers, unitSystem, palette) {
  const last = projected.points[projected.points.length - 1];
  const tz = last.z;

  const innerRing = new Mesh(
    new RingGeometry(0.8, 1.0, 24),
    new MeshBasicMaterial({ color: 0xff5555 }),
  );
  innerRing.position.set(0, 0, tz);
  _trajectoryGroup.add(innerRing);

  const outerRing = new Mesh(
    new RingGeometry(1.8, 2.0, 32),
    new MeshBasicMaterial({ color: palette.targetRing }),
  );
  outerRing.position.set(0, 0, tz);
  _trajectoryGroup.add(outerRing);

  _trajectoryGroup.add(_buildLine(
    [new Vector3(-2.2, 0, tz), new Vector3(2.2, 0, tz)],
    palette.targetRing,
    0.75,
  ));
  _trajectoryGroup.add(_buildLine(
    [new Vector3(0, -2.2, tz), new Vector3(0, 2.2, tz)],
    palette.targetRing,
    0.75,
  ));

  const targetLabel = `${Math.round(toDisplay('range', projected.maxRangeMeters, unitSystem))} ${unitLabel('range', unitSystem)}`;
  const sprite = _createTextSprite(targetLabel, palette.targetLabel);
  sprite.position.set(0, 3.2, tz);
  _trajectoryGroup.add(sprite);

  const focalImpact = new Mesh(
    new SphereGeometry(0.42, 12, 12),
    new MeshBasicMaterial({ color: palette.los }),
  );
  focalImpact.position.set(last.x, last.y, tz);
  _trajectoryGroup.add(focalImpact);

  _trajectoryGroup.add(_buildLine(
    [new Vector3(0, 0, tz), new Vector3(last.x, last.y, tz)],
    palette.los,
    0.55,
    true,
  ));

  if (showOthers && results.length > 1) {
    for (const r of results) {
      if (r === focal) continue;
      const ghost = projectTrajectory3D(r, { scaleMode: projected.scale });
      if (ghost.points.length < 2) continue;
      const glast = ghost.points[ghost.points.length - 1];
      const dot = new Mesh(
        new SphereGeometry(0.32, 10, 10),
        new MeshBasicMaterial({ color: colorFor(r.bullet) }),
      );
      dot.position.set(glast.x, glast.y, tz);
      _trajectoryGroup.add(dot);
    }
  }
}

function _addWindIndicator(req, groundY, rangeSpan, unitSystem, palette) {
  const wind = computeWindVector3D(req.windSpeedKph, req.windDirectionDeg);
  if (!wind) return;
  const dir = new Vector3(wind.dirX, 0, wind.dirZ);
  const origin = new Vector3(0, groundY + 2.5, -rangeSpan * 0.15);
  const arrowLen = Math.min(24, Math.max(10, wind.speedKph * 0.7));
  const arrow = new ArrowHelper(dir, origin, arrowLen, palette.windArrow, 3.2, 1.8);
  _trajectoryGroup.add(arrow);

  const windText = `${Math.round(toDisplay('windSpeed', wind.speedKph, unitSystem))} ${unitLabel('windSpeed', unitSystem)} ${windCompassLabel(wind.fromDeg)}`;
  const sprite = _createTextSprite(windText, palette.windLabel);
  sprite.position.set(origin.x + wind.dirX * (arrowLen * 0.5), origin.y + 3.0, origin.z + wind.dirZ * (arrowLen * 0.5));
  _trajectoryGroup.add(sprite);
}

function _wireDomListeners(viewport, signal) {
  viewport.addEventListener('keydown', e => {
    const key = e.key;
    if (key >= '1' && key <= '5') {
      e.preventDefault();
      setCameraPreset(CAMERA_PRESETS[Number(key) - 1]);
      return;
    }
    if (key === 'r' || key === 'R') {
      e.preventDefault();
      setCameraPreset('isometric');
      return;
    }
    if (key === ' ') {
      e.preventDefault();
      togglePlayback();
    }
  }, { signal });

  _el('view3dCameraBar')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-camera-preset]');
    if (btn) setCameraPreset(btn.dataset.cameraPreset);
  }, { signal });

  _el('view3dResetCamBtn')?.addEventListener('click', () => {
    setCameraPreset('isometric');
  }, { signal });

  _el('view3dScaleSelect')?.addEventListener('change', e => {
    const mode = _parseScaleOption(e.target.value);
    safeSetItem(VIEW3D_SCALE_KEY, String(mode));
    if (_lastRenderArgs) {
      renderView3D(_lastRenderArgs.results, _lastRenderArgs.req, {
        ..._lastRenderArgs.opts,
        scaleMode: mode,
        preserveCamera: true,
      });
    }
  }, { signal });

  _el('view3dPlayBtn')?.addEventListener('click', () => {
    togglePlayback();
  }, { signal });

  _el('view3dSpeedSelect')?.addEventListener('change', e => {
    const rate = Number(e.target.value);
    if (Number.isFinite(rate) && rate > 0) _playbackRate = rate;
  }, { signal });

  _el('view3dScrubber')?.addEventListener('input', e => {
    scrubToRange(Number(e.target.value));
  }, { signal });

  _el('view3dExportPngBtn')?.addEventListener('click', () => {
    exportView3DPng();
  }, { signal });
}

/** Initialize the WebGL renderer and 3D scene lazily inside #view3dViewport. */
export function initView3D() {
  if (_renderer) return true;
  const viewport = _el('view3dViewport');
  if (!viewport) return false;
  if (!isWebGLAvailable()) {
    _showFallback();
    return false;
  }

  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    _showFallback();
    return false;
  }

  _webglUnavailable = false;
  _renderer = renderer;
  _theme = _resolveTheme(document.documentElement.dataset.theme);
  const fallback = _el('view3dFallback');
  if (fallback) fallback.hidden = true;

  const width = viewport.clientWidth || DEFAULT_WIDTH;
  const height = viewport.clientHeight || DEFAULT_HEIGHT;
  _renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  _renderer.setSize(width, height);

  _scene = new Scene();
  _scene.background = new Color(_palette().background);
  _camera = new PerspectiveCamera(45, width / height, 0.1, 20000);
  const ambient = new AmbientLight(0xffffff, 0.75);
  const dirLight = new DirectionalLight(0xffffff, 0.9);
  dirLight.position.set(40, 80, 60);
  _trajectoryGroup = new Group();
  _scene.add(ambient, dirLight, _trajectoryGroup);

  _controls = new OrbitControls(_camera, _renderer.domElement);
  _controls.enableDamping = true;
  _controls.minDistance = 5;
  _controls.maxDistance = 3000;
  _controls.addEventListener('change', () => {
    if (!_suppressControlRender) _renderOnce();
  });

  viewport.appendChild(_renderer.domElement);

  const storedScale = _parseScaleOption(safeGetItem(VIEW3D_SCALE_KEY));
  _syncScaleSelect(storedScale);
  const speedSelect = _el('view3dSpeedSelect');
  if (speedSelect) {
    const rate = Number(speedSelect.value);
    if (Number.isFinite(rate) && rate > 0) _playbackRate = rate;
  }
  _syncCameraButtons();
  _syncPlayButton();

  _listenerController = new AbortController();
  const { signal } = _listenerController;
  _wireDomListeners(viewport, signal);

  _renderer.domElement.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    _contextLost = true;
    stopPlayback();
  }, { signal });
  _renderer.domElement.addEventListener('webglcontextrestored', () => {
    _contextLost = false;
    if (_lastRenderArgs) renderView3D(_lastRenderArgs.results, _lastRenderArgs.req, _lastRenderArgs.opts);
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseView3D();
    else resumeView3D();
  }, { signal });
  window.addEventListener('pagehide', () => destroyView3D(), { signal });

  if (typeof ResizeObserver === 'function') {
    _resizeObserver = new ResizeObserver(() => _handleResize());
    _resizeObserver.observe(viewport);
  }
  return true;
}

/** Switch to a named camera preset with 300 ms easing (or instant when reduced-motion is set). */
export function setCameraPreset(presetId, { instant = false } = {}) {
  if (!_camera || !_controls) return false;
  _cancelTweenRaf();
  const normalized = CAMERA_PRESETS.includes(presetId) ? presetId : 'isometric';
  _activePreset = normalized;
  _syncCameraButtons();

  const preset = getCameraPreset(normalized, _activeBounds ?? DEFAULT_BOUNDS);
  if (instant || _prefersReducedMotion()) {
    _camera.fov = preset.fov;
    _camera.up.set(...preset.up);
    _camera.position.set(...preset.position);
    _camera.updateProjectionMatrix();
    _applyControlsTarget(...preset.target);
    _renderOnce();
    return true;
  }

  const startPos = _camera.position.clone();
  const startTarget = _controls.target.clone();
  const startUp = _camera.up.clone();
  const startFov = _camera.fov;
  const startTime = performance.now();

  const step = now => {
    if (!_camera || !_controls) return;
    const rawT = Math.min(Math.max((now - startTime) / CAMERA_TWEEN_MS, 0), 1);
    const ease = 1 - (1 - rawT) ** 3;
    _camera.fov = startFov + (preset.fov - startFov) * ease;
    _camera.up.set(
      startUp.x + (preset.up[0] - startUp.x) * ease,
      startUp.y + (preset.up[1] - startUp.y) * ease,
      startUp.z + (preset.up[2] - startUp.z) * ease,
    );
    _camera.position.set(
      startPos.x + (preset.position[0] - startPos.x) * ease,
      startPos.y + (preset.position[1] - startPos.y) * ease,
      startPos.z + (preset.position[2] - startPos.z) * ease,
    );
    _camera.updateProjectionMatrix();
    _applyControlsTarget(
      startTarget.x + (preset.target[0] - startTarget.x) * ease,
      startTarget.y + (preset.target[1] - startTarget.y) * ease,
      startTarget.z + (preset.target[2] - startTarget.z) * ease,
    );
    _renderOnce();
    if (rawT < 1) {
      _tweenRaf = requestAnimationFrame(step);
    } else {
      _tweenRaf = null;
    }
  };
  _tweenRaf = requestAnimationFrame(step);
  return true;
}

/** Stop any active trajectory playback animation without resetting the scrubber range. */
export function stopPlayback() {
  if (_playbackRaf !== null) {
    cancelAnimationFrame(_playbackRaf);
    _playbackRaf = null;
  }
  _playing = false;
  _lastFrameTs = 0;
  _syncPlayButton();
}

/** Toggle projectile flight playback along the trajectory from the current scrubber position. */
export function togglePlayback() {
  if (_playing) {
    stopPlayback();
    return false;
  }
  if (_projectedPoints.length < 2 || _maxRangeMeters <= 0) return false;
  if (_scrubRangeMeters >= _maxRangeMeters) _scrubRangeMeters = 0;

  _playing = true;
  _syncPlayButton();
  _lastFrameTs = performance.now();

  const step = now => {
    if (!_playing || _paused || _contextLost) {
      _playbackRaf = null;
      return;
    }
    const dt = Math.min(Math.max((now - _lastFrameTs) / 1000, 0.001), 0.1);
    _lastFrameTs = now;
    const state = interpolateFlightState(_projectedPoints, _scrubRangeMeters);
    const speedMps = Math.max(state.velocityMps, 1);
    const nextRange = _scrubRangeMeters + speedMps * dt * _playbackRate;
    if (nextRange >= _maxRangeMeters) {
      _applyScrubState(_maxRangeMeters);
      stopPlayback();
      _renderOnce();
      return;
    }
    _applyScrubState(nextRange);
    _renderOnce();
    _playbackRaf = requestAnimationFrame(step);
  };
  _playbackRaf = requestAnimationFrame(step);
  return true;
}

/** Manually scrub the projectile tracer and HUD to `rangeMeters` (pauses playback). */
export function scrubToRange(rangeMeters) {
  stopPlayback();
  _applyScrubState(rangeMeters);
  _renderOnce();
}

/** Render the focal bullet (and optional ghost overlays) in the 3D scene. */
export function renderView3D(results, req = {}, opts = {}) {
  _lastRenderArgs = { results, req, opts };
  if (!_renderer && !initView3D()) return false;

  _disposeTrajectoryGroup();

  const scaleBadge = _el('view3dScaleBadge');
  const emptyEl = _el('view3dEmpty');
  _unitSystem = opts.unitSystem ?? _unitSystem;
  const palette = _palette();

  if (!Array.isArray(results) || results.length === 0) {
    stopPlayback();
    _focalBulletId = null;
    _focalBulletName = 'trajectory';
    _activeScale = null;
    _activeBounds = null;
    _projectedPoints = [];
    _maxRangeMeters = 0;
    _scrubRangeMeters = 0;
    _applyScrubState(0);
    if (scaleBadge) scaleBadge.textContent = 'Scale: Auto';
    if (emptyEl) emptyEl.hidden = false;
    _renderOnce();
    return true;
  }

  const focal = results.find(r => r?.bullet?.id === opts.focalBulletId) ?? results[0];
  _focalBulletId = focal.bullet.id;
  _focalBulletName = focal.bullet.name;

  const scaleMode = opts.scaleMode ?? _parseScaleOption(safeGetItem(VIEW3D_SCALE_KEY));
  const projected = projectTrajectory3D(focal, { scaleMode });
  _activeScale = projected.scale;
  _activeBounds = projected.bounds;
  _projectedPoints = projected.points;
  _maxRangeMeters = projected.maxRangeMeters;
  if (!opts.preserveCamera) {
    stopPlayback();
    _scrubRangeMeters = 0;
  }

  const { groundY, rangeSpan, step } = _addRangeEnvironment(
    projected,
    projected.maxRangeMeters,
    _unitSystem,
    palette,
  );
  _addWindIndicator(req, groundY, rangeSpan, _unitSystem, palette);

  if (projected.points.length >= 2) {
    _trajectoryGroup.add(_buildFocalTube(projected.points));
    const shadowPts = projected.points.map(p => new Vector3(p.x, groundY, p.z));
    _trajectoryGroup.add(_buildLine(shadowPts, palette.shadow, 0.7));
    for (const p of projected.points) {
      if (p.rangeMeters > 0 && p.rangeMeters % step === 0) {
        _trajectoryGroup.add(_buildLine(
          [new Vector3(p.x, groundY, p.z), new Vector3(p.x, p.y, p.z)],
          palette.dropStick,
          0.45,
        ));
      }
    }

    _addDownrangeTarget(projected, results, focal, Boolean(opts.showOthers), _unitSystem, palette);

    _tracerMesh = new Mesh(
      new SphereGeometry(0.45, 16, 16),
      new MeshStandardMaterial({ color: palette.tracer, emissive: palette.halo, emissiveIntensity: 0.4 }),
    );
    _haloMesh = new Mesh(
      new RingGeometry(0.75, 1.15, 24),
      new MeshBasicMaterial({ color: palette.halo, transparent: true, opacity: 0.75 }),
    );
    _trajectoryGroup.add(_tracerMesh, _haloMesh);
  }

  if (opts.showOthers && results.length > 1) {
    for (const r of results) {
      if (r === focal) continue;
      const ghost = projectTrajectory3D(r, { scaleMode: projected.scale });
      if (ghost.points.length >= 2) {
        const ghostVecs = ghost.points.map(p => new Vector3(p.x, p.y, p.z));
        _trajectoryGroup.add(_buildLine(ghostVecs, colorFor(r.bullet), 0.55));
      }
    }
  }

  const milestones = extractMilestones(focal, projected.points);
  for (const m of milestones) {
    const color = MILESTONE_COLOR[m.kind];
    const ring = new Mesh(new RingGeometry(0.65, 1.05, 16), new MeshBasicMaterial({ color }));
    ring.position.set(m.x, m.y, m.z);
    _trajectoryGroup.add(ring);

    const sprite = _createTextSprite(m.label, palette.milestoneLabel);
    sprite.position.set(m.x, m.y + 3.2, m.z);
    _trajectoryGroup.add(sprite);
  }

  _applyScrubState(_scrubRangeMeters);

  if (opts.preserveCamera) {
    _renderOnce();
  } else {
    setCameraPreset(opts.cameraPreset ?? _activePreset, { instant: true });
  }

  if (emptyEl) emptyEl.hidden = true;
  if (scaleBadge) {
    scaleBadge.textContent = projected.scale === 1 ? 'Scale: 1× True' : `Scale: ${projected.scale}× V/L`;
  }
  return true;
}

/** Sync 3D scene background and palette to the app light/dark theme. */
export function applyView3DTheme(theme) {
  _theme = _resolveTheme(theme);
  if (!_renderer || !_scene) return false;
  _scene.background = new Color(_palette().background);
  if (_lastRenderArgs) {
    renderView3D(_lastRenderArgs.results, _lastRenderArgs.req, {
      ..._lastRenderArgs.opts,
      preserveCamera: true,
    });
  } else {
    _renderOnce();
  }
  return true;
}

/** Update the 3D scene labels and HUD for Metric/Imperial unit changes without moving the camera. */
export function setView3DUnitSystem(unitSystem) {
  _unitSystem = unitSystem;
  if (_lastRenderArgs) {
    return renderView3D(_lastRenderArgs.results, _lastRenderArgs.req, {
      ..._lastRenderArgs.opts,
      unitSystem,
      preserveCamera: true,
    });
  }
  _applyScrubState(_scrubRangeMeters);
  return true;
}

/** Render one synchronous frame and download the current 3D view as a PNG snapshot. */
export function exportView3DPng() {
  if (!_renderer || _contextLost || !_scene || !_camera) return null;
  _renderer.render(_scene, _camera);
  const dataUrl = _renderer.domElement.toDataURL('image/png');
  const filename = buildView3dPngFilename(_focalBulletName);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.click();
  return { filename, dataUrl };
}

/** Pause rendering and active animations while the 3D tab or document is hidden. */
export function pauseView3D() {
  _paused = true;
  stopPlayback();
  _cancelTweenRaf();
}

/** Resume rendering and draw any pending update once visible again. */
export function resumeView3D() {
  _paused = false;
  if (_dirtyWhilePaused) _renderOnce();
}

/** Dispose all WebGL resources, controls, animations, listeners, and observers. */
export function destroyView3D() {
  stopPlayback();
  _cancelTweenRaf();
  if (_listenerController) {
    _listenerController.abort();
    _listenerController = null;
  }
  if (_resizeObserver) {
    _resizeObserver.disconnect();
    _resizeObserver = null;
  }
  _disposeTrajectoryGroup();
  if (_controls) {
    _controls.dispose();
    _controls = null;
  }
  if (_scene) {
    _scene.clear();
    _scene = null;
  }
  if (_renderer) {
    _renderer.dispose();
    _renderer.domElement?.remove?.();
    _renderer = null;
  }
  _camera = null;
  _trajectoryGroup = null;
  _webglUnavailable = false;
  _paused = false;
  _contextLost = false;
  _dirtyWhilePaused = false;
  _suppressControlRender = false;
  _focalBulletId = null;
  _focalBulletName = 'trajectory';
  _activeScale = null;
  _activePreset = 'isometric';
  _activeBounds = null;
  _projectedPoints = [];
  _maxRangeMeters = 0;
  _scrubRangeMeters = 0;
  _unitSystem = 'metric';
  _theme = 'dark';
  _playbackRate = 0.25;
  _lastRenderArgs = null;
}

/** Read-only diagnostic state snapshot for Jest verification. */
export function _getView3DState() {
  return {
    initialized: Boolean(_renderer),
    paused: _paused,
    webglAvailable: !_webglUnavailable,
    contextLost: _contextLost,
    focalBulletId: _focalBulletId,
    activeScale: _activeScale,
    activePreset: _activePreset,
    playing: _playing,
    scrubRangeMeters: _scrubRangeMeters,
    theme: _theme,
    unitSystem: _unitSystem,
    groupChildCount: _trajectoryGroup?.children.length ?? 0,
  };
}
