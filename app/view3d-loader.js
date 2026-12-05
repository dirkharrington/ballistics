// ── Tree-shaken lazy loader for Three.js (S28-1) ─────────────────────────────
// Imported dynamically only when #tab-3d is activated so initial boot never
// downloads or parses Three.js. Keep explicit named imports for Vite/Rolldown tree-shaking.

export {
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
} from 'three';

export { OrbitControls } from 'three/addons/controls/OrbitControls.js';
