// Jest manual mock for 'three' (S28-1). Mirrors named exports re-exported in app/view3d-loader.js.

class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  copy(v) {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }
  clone() {
    return new Vector3(this.x, this.y, this.z);
  }
  distanceTo(v) {
    return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
  }
}

class Color {
  constructor(value = 0) {
    this.value = value;
  }
  set(value) {
    this.value = value;
    return this;
  }
}

class Object3DBase {
  constructor() {
    this.children = [];
    this.position = new Vector3();
    this.scale = new Vector3(1, 1, 1);
    this.rotation = new Vector3();
    this.visible = true;
    this.name = '';
  }
  add(...objs) {
    for (const obj of objs) this.children.push(obj);
    return this;
  }
  remove(obj) {
    this.children = this.children.filter(c => c !== obj);
    return this;
  }
  clear() {
    this.children = [];
    return this;
  }
  lookAt() {}
}

class Scene extends Object3DBase {
  constructor() {
    super();
    this.background = null;
  }
}

class Group extends Object3DBase {}

class PerspectiveCamera extends Object3DBase {
  constructor(fov = 50, aspect = 1, near = 0.1, far = 20000) {
    super();
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    this.up = new Vector3(0, 1, 0);
    this.updateProjectionMatrix = jest.fn();
  }
}

class WebGLRenderer {
  constructor(opts = {}) {
    this.options = opts;
    this.domElement = typeof document !== 'undefined'
      ? document.createElement('canvas')
      : { addEventListener: jest.fn(), removeEventListener: jest.fn(), toDataURL: jest.fn(() => 'data:image/png;base64,') };
    this.setSize = jest.fn();
    this.setPixelRatio = jest.fn();
    this.render = jest.fn();
    this.dispose = jest.fn();
  }
}

class Disposable {
  constructor(opts = {}) {
    this.options = opts;
    this.dispose = jest.fn();
  }
}

class BufferGeometry extends Disposable {
  constructor() {
    super();
    this.attributes = {};
    this.setFromPoints = jest.fn(pts => {
      this.points = pts;
      return this;
    });
    this.setAttribute = jest.fn((name, attr) => {
      this.attributes[name] = attr;
      return this;
    });
  }
}

class TubeGeometry extends BufferGeometry {
  constructor(path, tubularSegments, radius, radialSegments, closed) {
    super();
    this.path = path;
    this.tubularSegments = tubularSegments;
    this.radius = radius;
    this.radialSegments = radialSegments;
    this.closed = closed;
    this.attributes.position = { count: (tubularSegments + 1) * (radialSegments + 1) };
  }
}

class SphereGeometry extends BufferGeometry {
  constructor(radius, widthSegments, heightSegments) {
    super();
    this.radius = radius;
    this.widthSegments = widthSegments;
    this.heightSegments = heightSegments;
  }
}

class RingGeometry extends BufferGeometry {
  constructor(innerRadius, outerRadius, thetaSegments) {
    super();
    this.innerRadius = innerRadius;
    this.outerRadius = outerRadius;
    this.thetaSegments = thetaSegments;
  }
}

class PlaneGeometry extends BufferGeometry {
  constructor(width, height) {
    super();
    this.width = width;
    this.height = height;
  }
}

class Float32BufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = Math.floor((array?.length ?? 0) / (itemSize || 1));
  }
}

class CatmullRomCurve3 {
  constructor(points = []) {
    this.points = points;
  }
}

class Line extends Object3DBase {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
    this.computeLineDistances = jest.fn();
  }
}

class Mesh extends Object3DBase {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

class Sprite extends Object3DBase {
  constructor(material) {
    super();
    this.material = material;
  }
}

class LineBasicMaterial extends Disposable {}
class LineDashedMaterial extends Disposable {}
class MeshStandardMaterial extends Disposable {}
class MeshBasicMaterial extends Disposable {}
class SpriteMaterial extends Disposable {
  constructor(opts = {}) {
    super(opts);
    this.map = opts.map ?? null;
  }
}

class CanvasTexture extends Disposable {
  constructor(canvas) {
    super();
    this.image = canvas;
    this.needsUpdate = false;
  }
}

class GridHelper extends Object3DBase {
  constructor(size, divisions, colorCenterLine, colorGrid) {
    super();
    this.size = size;
    this.divisions = divisions;
    this.colorCenterLine = colorCenterLine;
    this.colorGrid = colorGrid;
    this.geometry = new BufferGeometry();
    this.material = new LineBasicMaterial();
  }
}

class ArrowHelper extends Object3DBase {
  constructor(dir, origin, length, color, headLength, headWidth) {
    super();
    this.dir = dir;
    this.origin = origin;
    this.length = length;
    this.color = color;
    this.headLength = headLength;
    this.headWidth = headWidth;
    this.dispose = jest.fn();
  }
}

class AmbientLight extends Object3DBase {
  constructor(color, intensity) {
    super();
    this.color = color;
    this.intensity = intensity;
  }
}

class DirectionalLight extends Object3DBase {
  constructor(color, intensity) {
    super();
    this.color = color;
    this.intensity = intensity;
  }
}

class Box3 {
  constructor(min = new Vector3(), max = new Vector3()) {
    this.min = min;
    this.max = max;
    this.setFromObject = jest.fn(() => this);
  }
}

module.exports = {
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
};
