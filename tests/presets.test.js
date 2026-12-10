/** @jest-environment ./tests/helpers/jest-env-node.cjs */
const { ATMOSPHERIC_PRESETS } = require('../app/presets.js');

describe('ATMOSPHERIC_PRESETS', () => {
  test('has exactly 5 entries', () => {
    expect(ATMOSPHERIC_PRESETS).toHaveLength(5);
  });

  test('each entry has numeric altM, tempC, pressHpa', () => {
    for (const p of ATMOSPHERIC_PRESETS) {
      expect(typeof p.altM).toBe('number');
      expect(typeof p.tempC).toBe('number');
      expect(typeof p.pressHpa).toBe('number');
    }
  });

  test('all altM values are >= 0', () => {
    for (const p of ATMOSPHERIC_PRESETS) {
      expect(p.altM).toBeGreaterThanOrEqual(0);
    }
  });

  test('all pressHpa values are between 500 and 1100', () => {
    for (const p of ATMOSPHERIC_PRESETS) {
      expect(p.pressHpa).toBeGreaterThanOrEqual(500);
      expect(p.pressHpa).toBeLessThanOrEqual(1100);
    }
  });

  test('all tempC values are between -30 and 50', () => {
    for (const p of ATMOSPHERIC_PRESETS) {
      expect(p.tempC).toBeGreaterThanOrEqual(-30);
      expect(p.tempC).toBeLessThanOrEqual(50);
    }
  });

  test('no two presets have the same label', () => {
    const labels = ATMOSPHERIC_PRESETS.map(p => p.label);
    const unique = new Set(labels);
    expect(unique.size).toBe(labels.length);
  });
});
