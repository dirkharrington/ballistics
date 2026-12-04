/**
 * Project raw physics-tables.yaml data down to the runtime constants exported
 * by `virtual:physics-tables` in both Vite builds and Jest mocks.
 *
 * @param {{
 *   g1CdTable: Array<{ mach: number, cd: number }>,
 *   g5CdTable: Array<{ mach: number, cd: number }>,
 *   g7CdTable: Array<{ mach: number, cd: number }>,
 *   atmosphere: Record<string, unknown>,
 * }} data
 */
function projectPhysicsTables(data) {
  const G1_CD_TABLE = data.g1CdTable.map(({ mach, cd }) => ({ mach, cd }));
  const G5_CD_TABLE = data.g5CdTable.map(({ mach, cd }) => ({ mach, cd }));
  const G7_CD_TABLE = data.g7CdTable.map(({ mach, cd }) => ({ mach, cd }));
  const ATMOSPHERE = data.atmosphere;
  return { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE, ATMOSPHERE };
}

module.exports = { projectPhysicsTables };
