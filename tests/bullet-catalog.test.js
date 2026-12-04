const { readFileSync } = require('fs');
const { resolve } = require('path');
const yaml = require('js-yaml');
const { projectBulletCatalog } = require('../catalog-projection.cjs');
const { projectPhysicsTables } = require('../physics-tables-projection.cjs');
const MOCK_CATALOG = require('./__mocks__/bullet-catalog.js');
const MOCK_TABLES = require('./__mocks__/physics-tables.js');

const REQUIRED_FIELDS = [
  'id',
  'name',
  'bulletWeightGrams',
  'muzzleVelocityMps',
  'ballisticCoefficient',
  'ballisticCoefficientG7',
  'bulletDiameterMm',
  'muzzleEnergyJoules',
  'hexColor',
];

describe('PERF-27: bullet catalog projection', () => {
  const raw = readFileSync(resolve(__dirname, '../app/data/bullets.yaml'), 'utf-8');
  const rawBullets = yaml.load(raw).app.bullets;
  const projected = projectBulletCatalog(rawBullets);

  test('loads all 37 built-in bullets from bullets.yaml', () => {
    expect(rawBullets).toHaveLength(37);
    expect(projected).toHaveLength(37);
  });

  test('preserves all 9 runtime fields and strips description and caliber', () => {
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

  test('S27-4: mock catalog matches projected catalog key set and value types', () => {
    expect(MOCK_CATALOG.length).toBeGreaterThan(0);
    const sample = projected[0];
    const expectedKeys = Object.keys(sample).sort();
    for (const entry of MOCK_CATALOG) {
      expect(Object.keys(entry).sort()).toEqual(expectedKeys);
      for (const k of expectedKeys) {
        expect(typeof entry[k]).toBe(typeof sample[k]);
      }
    }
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
});
