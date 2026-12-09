const { mountAppDOM, setupTestEnv } = require('./helpers/dom-fixture.js');
setupTestEnv();

jest.mock('../app/physics/engine-async.ts', () => ({
  simulateAsync: jest.fn(),
  solveBCAsync: jest.fn(),
  solveTruedMVAsync: jest.fn(),
  solveTruedBCAsync: jest.fn(),
  energyProfileAsync: jest.fn(),
  prewarmPhysicsWorker: jest.fn(),
}));

// TEST-3 boot-probe (contracts/required-dom.md 4.3): the one optional lookup that keeps its guard.
// Importing app/ballistics.js without the app shell must not boot the app and must not throw.
function importFresh() {
  let prewarm;
  let mod;
  jest.isolateModules(() => {
    prewarm = require('../app/physics/engine-async.ts').prewarmPhysicsWorker;
    mod = require('../app/ballistics.js');
  });
  return { prewarm, mod };
}

describe('boot probe on #bulletList', () => {
  test('importing without the shell does not throw and does not boot', () => {
    document.body.innerHTML = '';
    let result;
    expect(() => { result = importFresh(); }).not.toThrow();
    expect(result.prewarm).not.toHaveBeenCalled();
    expect(typeof result.mod.init).toBe('function');
  });

  test('importing with the shell boots the app', () => {
    mountAppDOM();
    const { prewarm } = importFresh();
    expect(prewarm).toHaveBeenCalledTimes(1);
  });
});
