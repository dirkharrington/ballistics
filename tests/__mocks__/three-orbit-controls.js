// Jest manual mock for 'three/addons/controls/OrbitControls.js' (S28-1).

const { Vector3 } = require('./three.js');

class OrbitControls {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.target = new Vector3();
    this.enableDamping = false;
    this.minDistance = 0;
    this.maxDistance = Infinity;
    this.update = jest.fn();
    this.addEventListener = jest.fn();
    this.removeEventListener = jest.fn();
    this.dispose = jest.fn();
  }
}

module.exports = { OrbitControls };
