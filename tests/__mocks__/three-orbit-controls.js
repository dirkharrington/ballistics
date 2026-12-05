// Jest manual mock for 'three/addons/controls/OrbitControls.js' (S28-1).

const { Vector3 } = require('./three.js');

class OrbitControls {
  constructor(camera, domElement) {
    OrbitControls._lastInstance = this;
    this.camera = camera;
    this.domElement = domElement;
    this.target = new Vector3();
    this.enableDamping = false;
    this.minDistance = 0;
    this.maxDistance = Infinity;
    this._listeners = {};
    this.update = jest.fn(() => {
      for (const fn of this._listeners.change || []) fn();
    });
    this.addEventListener = jest.fn((type, fn) => {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    });
    this.removeEventListener = jest.fn();
    this.dispose = jest.fn();
  }
}

module.exports = { OrbitControls };
