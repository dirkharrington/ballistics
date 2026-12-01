// S25-13: read-only access to the Mach-keyed reference Cd curves for UI code.
// The engine reads the same virtual module, so the UI only ever gets frozen copies.
import { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE } from 'virtual:physics-tables';

/** The reference models the preview can overlay, in toggle order. */
export const REFERENCE_DRAG_MODELS = Object.freeze(['G1', 'G5', 'G7']);

const _freezeCurve = src => Object.freeze(src.map(({ mach, cd }) => Object.freeze({ mach, cd })));

const CURVES = Object.freeze({
  G1: _freezeCurve(G1_CD_TABLE),
  G5: _freezeCurve(G5_CD_TABLE),
  G7: _freezeCurve(G7_CD_TABLE),
});

/**
 * Frozen, Mach-ascending reference Cd curve for `model`.
 * Repeated calls return the SAME frozen array (built once at module load).
 * @param {'G1'|'G5'|'G7'} model
 * @returns {ReadonlyArray<Readonly<{ mach: number, cd: number }>>}
 * @throws {RangeError} for any other model name
 */
export function referenceCdCurve(model) {
  if (!Object.hasOwn(CURVES, model)) {
    throw new RangeError(`Unknown reference drag model: ${String(model)}`);
  }
  return CURVES[model];
}
