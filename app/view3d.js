// ── Three.js 3D Trajectory Scene Renderer (S28-4) ───────────────────────────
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
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  AmbientLight,
  DirectionalLight,
  Group,
} from './view3d-loader.js';
import {
  projectTrajectory3D,
  getCameraPreset,
  extractMilestones,
} from './view3d-math.js';
import { colorFor } from './charts.js';
import { toDisplay, unitLabel } from './units.js';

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

const DEFAULT_WIDTH = 640;
const DEFAULT_HEIGHT = 400;

let _renderer = null;
let _scene = null;
let _camera = null;
let _trajectoryGroup = null;
let _resizeObserver = null;
let _listenerController = null;
let _webglUnavailable = false;
let _paused = false;
let _contextLost = false;
let _dirtyWhilePaused = false;
let _focalBulletId = null;
let _activeScale = null;
let _lastRenderArgs = null;

function _el(id) {
  return document.getElementById(id);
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
  if (!_trajectoryGroup) return;
  for (const child of _trajectoryGroup.children) {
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

function _addRangeEnvironment(projected, maxRangeM, unitSystem) {
  const groundY = Math.min(projected.bounds.minY, 0) - 0.5;
  const rangeSpan = Math.max(maxRangeM, 100);
  const step = rangeSpan >= 600 ? 200 : 100;
  const divisions = Math.max(Math.round(rangeSpan / step), 2);
  const grid = new GridHelper(rangeSpan, divisions, 0x2a455a, 0x162432);
  grid.position.set(0, groundY, -rangeSpan / 2);
  _trajectoryGroup.add(grid);

  for (let r = step; r <= rangeSpan; r += step) {
    const labelText = `${Math.round(toDisplay('range', r, unitSystem))} ${unitLabel('range', unitSystem)}`;
    const sprite = _createTextSprite(labelText, '#7397ac');
    sprite.position.set(-4, groundY + 1.5, -r);
    _trajectoryGroup.add(sprite);
  }

  // Firing-line optic origin marker + dashed optical Line of Sight ray
  const originGeom = new SphereGeometry(0.45, 12, 12);
  const originMat = new MeshBasicMaterial({ color: 0x00d4ff });
  const originMesh = new Mesh(originGeom, originMat);
  originMesh.position.set(0, 0, 0);
  _trajectoryGroup.add(originMesh);

  const losLine = _buildLine(
    [new Vector3(0, 0, 0), new Vector3(0, 0, -rangeSpan)],
    0x00d4ff,
    0.65,
    true,
  );
  _trajectoryGroup.add(losLine);
  return { groundY, step };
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
  const fallback = _el('view3dFallback');
  if (fallback) fallback.hidden = true;

  const width = viewport.clientWidth || DEFAULT_WIDTH;
  const height = viewport.clientHeight || DEFAULT_HEIGHT;
  _renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  _renderer.setSize(width, height);

  _scene = new Scene();
  _scene.background = new Color(0x080b0f);
  _camera = new PerspectiveCamera(45, width / height, 0.1, 20000);
  const ambient = new AmbientLight(0xffffff, 0.75);
  const dirLight = new DirectionalLight(0xffffff, 0.9);
  dirLight.position.set(40, 80, 60);
  _trajectoryGroup = new Group();
  _scene.add(ambient, dirLight, _trajectoryGroup);

  viewport.appendChild(_renderer.domElement);

  _listenerController = new AbortController();
  const { signal } = _listenerController;
  _renderer.domElement.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    _contextLost = true;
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

/** Render the focal bullet (and optional ghost overlays) in the 3D scene. */
export function renderView3D(results, req = {}, opts = {}) {
  _lastRenderArgs = { results, req, opts };
  if (!_renderer && !initView3D()) return false;

  _disposeTrajectoryGroup();

  const scaleBadge = _el('view3dScaleBadge');
  const emptyEl = _el('view3dEmpty');
  if (!Array.isArray(results) || results.length === 0) {
    _focalBulletId = null;
    _activeScale = null;
    if (scaleBadge) scaleBadge.textContent = 'Scale: Auto';
    if (emptyEl) emptyEl.hidden = false;
    _renderOnce();
    return true;
  }

  const focal = results.find(r => r?.bullet?.id === opts.focalBulletId) ?? results[0];
  _focalBulletId = focal.bullet.id;
  const unitSystem = opts.unitSystem ?? 'metric';
  const projected = projectTrajectory3D(focal, { scaleMode: opts.scaleMode ?? 'auto' });
  _activeScale = projected.scale;

  const { groundY, step } = _addRangeEnvironment(projected, projected.maxRangeMeters, unitSystem);

  if (projected.points.length >= 2) {
    _trajectoryGroup.add(_buildFocalTube(projected.points));
    const shadowPts = projected.points.map(p => new Vector3(p.x, groundY, p.z));
    _trajectoryGroup.add(_buildLine(shadowPts, 0x3a5060, 0.7));
    for (const p of projected.points) {
      if (p.rangeMeters > 0 && p.rangeMeters % step === 0) {
        _trajectoryGroup.add(_buildLine(
          [new Vector3(p.x, groundY, p.z), new Vector3(p.x, p.y, p.z)],
          0x274055,
          0.45,
        ));
      }
    }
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
    const ringGeom = new RingGeometry(0.65, 1.05, 16);
    const ringMat = new MeshBasicMaterial({ color });
    const ring = new Mesh(ringGeom, ringMat);
    ring.position.set(m.x, m.y, m.z);
    _trajectoryGroup.add(ring);

    const sprite = _createTextSprite(m.label, '#e6f4fa');
    sprite.position.set(m.x, m.y + 3.2, m.z);
    _trajectoryGroup.add(sprite);
  }

  const preset = getCameraPreset(opts.cameraPreset ?? 'isometric', projected.bounds);
  _camera.fov = preset.fov;
  _camera.up.set(...preset.up);
  _camera.position.set(...preset.position);
  _camera.updateProjectionMatrix();
  _camera.lookAt(...preset.target);

  if (emptyEl) emptyEl.hidden = true;
  if (scaleBadge) {
    scaleBadge.textContent = projected.scale === 1 ? 'Scale: 1× True' : `Scale: ${projected.scale}× V/L`;
  }
  _renderOnce();
  return true;
}

/** Pause rendering while the 3D tab or document is hidden. */
export function pauseView3D() {
  _paused = true;
}

/** Resume rendering and draw any pending update once visible again. */
export function resumeView3D() {
  _paused = false;
  if (_dirtyWhilePaused) _renderOnce();
}

/** Dispose all WebGL resources, listeners, and observers. */
export function destroyView3D() {
  if (_listenerController) {
    _listenerController.abort();
    _listenerController = null;
  }
  if (_resizeObserver) {
    _resizeObserver.disconnect();
    _resizeObserver = null;
  }
  _disposeTrajectoryGroup();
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
  _focalBulletId = null;
  _activeScale = null;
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
    groupChildCount: _trajectoryGroup?.children.length ?? 0,
  };
}
