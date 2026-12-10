/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

// S25-13: read-only reference Cd curves (contract s25-13-drag-preview.md §8.1)
const { G1_CD_TABLE } = require('virtual:physics-tables');
const { REFERENCE_DRAG_MODELS, referenceCdCurve } = require('../app/drag-tables.js');
const { referenceDragTable } = require('../app/physics/engine.ts');

describe('S25-13: referenceCdCurve', () => {
  test('DT1 G1 shape', () => {
    const curve = referenceCdCurve('G1');
    expect(curve).toHaveLength(79);
    expect(curve[0]).toEqual({ mach: 0, cd: 0.2629 });
    expect(curve[curve.length - 1]).toEqual({ mach: 5, cd: 0.4988 });
  });

  test.each([
    ['G5', 76, 0.1710, 0.2280],
    ['G7', 84, 0.1198, 0.1618],
  ])('DT2 %s shape', (model, length, firstCd, lastCd) => {
    const curve = referenceCdCurve(model);
    expect(curve).toHaveLength(length);
    expect(curve[0]).toEqual({ mach: 0, cd: firstCd });
    expect(curve[curve.length - 1]).toEqual({ mach: 5, cd: lastCd });
  });

  test('DT3 frozen copies: writes throw and the source table is untouched', () => {
    const curve = referenceCdCurve('G1');
    expect(Object.isFrozen(curve)).toBe(true);
    expect(Object.isFrozen(curve[0])).toBe(true);
    expect(() => { curve[0].cd = 9; }).toThrow(TypeError);
    expect(G1_CD_TABLE[0].cd).toBe(0.2629);
    expect(Object.isFrozen(G1_CD_TABLE)).toBe(false);
    expect(Object.isFrozen(G1_CD_TABLE[0])).toBe(false);
    expect(curve[0]).not.toBe(G1_CD_TABLE[0]);
  });

  test('DT4 memoised', () => {
    expect(referenceCdCurve('G7')).toBe(referenceCdCurve('G7'));
  });

  test.each(['G2', 'custom', undefined, 'toString', '__proto__'])('DT5 unknown model %s throws', model => {
    expect(() => referenceCdCurve(model)).toThrow(RangeError);
    expect(() => referenceCdCurve(model)).toThrow(new RangeError(`Unknown reference drag model: ${String(model)}`));
  });

  test.each(['G1', 'G5', 'G7'])('DT6 %s Mach is strictly increasing', model => {
    const curve = referenceCdCurve(model);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i].mach).toBeGreaterThan(curve[i - 1].mach);
    }
  });

  test.each(['G1', 'G5', 'G7'])('DT7 %s matches the engine reference table', model => {
    const engine = referenceDragTable(model, 1000).map(([v, cd]) => ({ mach: v / 1000, cd }));
    const curve  = referenceCdCurve(model);
    expect(curve).toHaveLength(engine.length);
    curve.forEach((p, i) => {
      expect(p.mach).toBeCloseTo(engine[i].mach, 10);
      expect(p.cd).toBe(engine[i].cd);
    });
  });

  test('DT8 models list', () => {
    expect(REFERENCE_DRAG_MODELS).toEqual(['G1', 'G5', 'G7']);
    expect(Object.isFrozen(REFERENCE_DRAG_MODELS)).toBe(true);
  });
});
