/** @jest-environment ./tests/helpers/jest-env-node.cjs */
const { readFileSync } = require('fs');
const { resolve } = require('path');
const yaml = require('js-yaml');
const { projectBulletCatalog } = require('../catalog-projection.cjs');
const { projectPhysicsTables } = require('../physics-tables-projection.cjs');
const MOCK_CATALOG = require('./__mocks__/bullet-catalog.js');
const MOCK_TABLES = require('./__mocks__/physics-tables.js');
const { simulate } = require('../app/physics/engine.ts');
const { CUSTOM_BULLET_LIMITS } = require('../app/custom-bullets.js');

const REQUIRED_FIELDS = [
  'id',
  'name',
  'bulletWeightGrams',
  'muzzleVelocityMps',
  'ballisticCoefficient',
  'ballisticCoefficientG7',
  'ballisticCoefficientG5',
  'bulletDiameterMm',
  'muzzleEnergyJoules',
  'hexColor',
];

// Derivation constant for S25-3
const G5_FROM_G7 = 1.27;

describe('PERF-27: bullet catalog projection', () => {
  const raw = readFileSync(resolve(__dirname, '../app/data/bullets.yaml'), 'utf-8');
  const rawBullets = yaml.load(raw).app.bullets;
  const projected = projectBulletCatalog(rawBullets);

  test('loads all 37 built-in bullets from bullets.yaml', () => {
    expect(rawBullets).toHaveLength(37);
    expect(projected).toHaveLength(37);
  });

  test('preserves all 10 runtime fields and strips description and caliber', () => {
    projected.forEach((entry, idx) => {
      const source = rawBullets[idx];
      expect(Object.keys(entry).sort()).toEqual([...REQUIRED_FIELDS].sort());
      for (const field of REQUIRED_FIELDS) {
        expect(entry[field]).toBe(source[field]);
        expect(entry[field]).toBeDefined();
      }
      expect(entry).not.toHaveProperty('description');
      expect(entry).not.toHaveProperty('caliber');
    });
  });

  test('ENH-1: all 37 rounds have finite 0 < ballisticCoefficientG7 < ballisticCoefficient', () => {
    projected.forEach(entry => {
      expect(typeof entry.ballisticCoefficientG7).toBe('number');
      expect(Number.isFinite(entry.ballisticCoefficientG7)).toBe(true);
      expect(entry.ballisticCoefficientG7).toBeGreaterThan(0);
      expect(entry.ballisticCoefficientG7).toBeLessThan(entry.ballisticCoefficient);
    });
  });

  test('leaves raw source objects untouched', () => {
    expect(rawBullets[0]).toHaveProperty('description');
    expect(rawBullets[0]).toHaveProperty('caliber');
  });

  test('S27-4: projectPhysicsTables matches mock physics-tables module exports', () => {
    const physRaw = readFileSync(resolve(__dirname, '../app/data/physics-tables.yaml'), 'utf-8');
    const projectedTables = projectPhysicsTables(yaml.load(physRaw));
    expect(Object.keys(projectedTables).sort()).toEqual(['ATMOSPHERE', 'G1_CD_TABLE', 'G5_CD_TABLE', 'G7_CD_TABLE']);
    expect(MOCK_TABLES.G1_CD_TABLE).toEqual(projectedTables.G1_CD_TABLE);
    expect(MOCK_TABLES.G5_CD_TABLE).toEqual(projectedTables.G5_CD_TABLE);
    expect(MOCK_TABLES.G7_CD_TABLE).toEqual(projectedTables.G7_CD_TABLE);
    expect(MOCK_TABLES.ATMOSPHERE).toEqual(projectedTables.ATMOSPHERE);
  });

  test('S25-3: all 37 rounds have numeric ballisticCoefficientG5 with G7 < G5 < G1 and <= 1.2', () => {
    projected.forEach(entry => {
      expect(typeof entry.ballisticCoefficientG5).toBe('number');
      expect(Number.isFinite(entry.ballisticCoefficientG5)).toBe(true);
      expect(entry.ballisticCoefficientG5).toBeGreaterThan(0);
      expect(entry.ballisticCoefficientG5).toBeLessThan(entry.ballisticCoefficient);
      expect(entry.ballisticCoefficientG5).toBeGreaterThan(entry.ballisticCoefficientG7);
      expect(entry.ballisticCoefficientG5).toBeLessThanOrEqual(CUSTOM_BULLET_LIMITS.ballisticCoefficientG5.max);
      expect(entry.ballisticCoefficientG5).toBeGreaterThanOrEqual(CUSTOM_BULLET_LIMITS.ballisticCoefficientG5.min);
    });
  });

  test('S25-3: ballisticCoefficientG5 equals round(G7 × 1.27, 3) for every round', () => {
    projected.forEach(entry => {
      const expected = Math.round(entry.ballisticCoefficientG7 * G5_FROM_G7 * 1000) / 1000;
      expect(entry.ballisticCoefficientG5).toBe(expected);
    });
  });

  test('S25-3: G5 drag on every catalog round resolves to G5 (no G1 fallback)', () => {
    const params = {
      zeroRangeMeters: 100,
      maxRangeMeters: 300,
      stepMeters: 100,
      windSpeedKph: 0,
      altitudeMeters: 0,
      temperatureC: 15,
      dragModel: 'G5',
    };
    projected.forEach(entry => {
      const result = simulate(entry, params);
      expect(result.dragModel).toBe('G5');
    });
  });
});
