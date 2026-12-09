'use strict';
// TEST-3 DOM contract registry. Rules: contracts/required-dom.md. Keep every object's keys sorted.

/** Modules that look elements up only through app/dom.js. One group is added per phase (section 7). */
const MIGRATED = ['app/tools.js'];

/** Static IDs: each must exist exactly once in app/index.html. Value = migrated modules that requireEl() it. */
const REQUIRED = {
  applyBcBtn: ['app/tools.js'],
  bcCalcAltM: ['app/tools.js'],
  bcCalcBtn: ['app/tools.js'],
  bcCalcDropCm: ['app/tools.js'],
  bcCalcMvMps: ['app/tools.js'],
  bcCalcPrefillBtn: ['app/tools.js'],
  bcCalcRangeM: ['app/tools.js'],
  bcCalcResult: ['app/tools.js'],
  bcCalcTempC: ['app/tools.js'],
  bcCalcWeightG: ['app/tools.js'],
  bcTruingApplyMsg: ['app/tools.js'],
  bcTruingCatalog: ['app/tools.js'],
  bcTruingDelta: ['app/tools.js'],
  bcTruingDrop: ['app/tools.js'],
  bcTruingDropUnit: ['app/tools.js'],
  bcTruingError: ['app/tools.js'],
  bcTruingRange: ['app/tools.js'],
  bcTruingResult: ['app/tools.js'],
  bcTruingTarget: ['app/tools.js'],
  bcTruingValue: ['app/tools.js'],
  clickValue: ['app/tools.js'],
  clickValueCustom: ['app/tools.js'],
  dopeAddDistBtn: ['app/tools.js'],
  dopeClickNote: ['app/tools.js'],
  dopeCopyBtn: ['app/tools.js'],
  dopeDistanceRow: ['app/tools.js'],
  dopePrintBtn: ['app/tools.js'],
  dopePrintStack: ['app/tools.js'],
  dopeResetDistBtn: ['app/tools.js'],
  dopeSignNote: ['app/tools.js'],
  dopeTable: ['app/tools.js'],
  effRangeError: ['app/tools.js'],
  effRangePreset: ['app/tools.js'],
  effRangeResults: ['app/tools.js'],
  effRangeThreshold: ['app/tools.js'],
  effRangeThresholdJ: ['app/tools.js'],
  frhpCompare: ['app/tools.js'],
  frhpCompareTable: ['app/tools.js'],
  frhpDispersionMoa: ['app/tools.js'],
  frhpError: ['app/tools.js'],
  frhpSummary: ['app/tools.js'],
  frhpTable: ['app/tools.js'],
  frhpTableBullet: ['app/tools.js'],
  frhpTableDetails: ['app/tools.js'],
  frhpTargetCm: ['app/tools.js'],
  mpbrCard: ['app/tools.js'],
  mpbrResults: ['app/tools.js'],
  mpbrVitalCm: ['app/tools.js'],
  mvTruingTarget: ['app/tools.js'],
  solveBcBtn: ['app/tools.js'],
  toolCalcBtn: ['app/tools.js'],
  toolDrop: ['app/tools.js'],
  toolRange: ['app/tools.js'],
  toolResults: ['app/tools.js'],
  truingApply: ['app/tools.js'],
  truingApplyMsg: ['app/tools.js'],
  truingCalc: ['app/tools.js'],
  truingDelta: ['app/tools.js'],
  truingDrop: ['app/tools.js'],
  truingDropUnit: ['app/tools.js'],
  truingError: ['app/tools.js'],
  truingMV: ['app/tools.js'],
  truingRange: ['app/tools.js'],
  truingResult: ['app/tools.js'],
  unitCalcBtn: ['app/tools.js'],
  unitFrom: ['app/tools.js'],
  unitResults: ['app/tools.js'],
  unitSwapBtn: ['app/tools.js'],
  unitTo: ['app/tools.js'],
  unitValue: ['app/tools.js'],
};

/** IDs that app code creates at runtime. Never in index.html. */
const RUNTIME = {
  adjustChart:       { createdIn: 'app/charts.js',        note: 'canvas written into #chartContainer by renderCharts' },
  customBulletGroup: { createdIn: 'app/custom-bullets.js', note: 'group element appended to #bulletList when custom bullets exist' },
};

/** Lookups that may legitimately return null. The guard stays. Reasons are listed in section 4.3. */
const OPTIONAL = {};

/** Non-literal lookups in migrated modules, one entry per call site. */
const DYNAMIC = {};

module.exports = { MIGRATED, REQUIRED, RUNTIME, OPTIONAL, DYNAMIC };
