/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const {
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
  PlaneGeometry,
  GridHelper,
  ArrowHelper,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  AmbientLight,
  DirectionalLight,
  Group,
  Box3,
  OrbitControls,
} = require('../app/view3d-loader.js');

describe('S28-1 view3d-loader re-exports', () => {
  test('exposes every named Three.js primitive and OrbitControls needed for lazy 3D rendering', () => {
    const primitives = [
      Scene, PerspectiveCamera, WebGLRenderer, Color, Vector3,
      CatmullRomCurve3, TubeGeometry, BufferGeometry, Float32BufferAttribute,
      Line, LineBasicMaterial, LineDashedMaterial,
      Mesh, MeshStandardMaterial, MeshBasicMaterial,
      SphereGeometry, RingGeometry, PlaneGeometry,
      GridHelper, ArrowHelper, Sprite, SpriteMaterial, CanvasTexture,
      AmbientLight, DirectionalLight, Group, Box3, OrbitControls,
    ];
    for (const ctor of primitives) {
      expect(typeof ctor).toBe('function');
    }

    const cam = new PerspectiveCamera(50, 1.5, 0.1, 5000);
    const controls = new OrbitControls(cam, {});
    controls.update();
    expect(controls.update).toHaveBeenCalledTimes(1);
    controls.dispose();
    expect(controls.dispose).toHaveBeenCalledTimes(1);

    const geom = new BufferGeometry();
    geom.setFromPoints([new Vector3(0, 0, 0), new Vector3(1, 2, -10)]);
    geom.setAttribute('color', new Float32BufferAttribute([1, 1, 1, 0, 1, 0], 3));
    expect(geom.setFromPoints).toHaveBeenCalled();
    expect(geom.setAttribute).toHaveBeenCalled();

    const renderer = new WebGLRenderer({ antialias: true });
    renderer.dispose();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });
});
