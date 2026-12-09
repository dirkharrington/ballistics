// ── Parameter Form Reading, Validation, Reset & State Serialization ───────────
import { PREF_DEFAULTS } from './prefs.js';
import { readMetricInputValue } from './units.js';
import { isNumericParamValid, validateEnvExtras } from './param-schema.js';
import { setInputVal, setMetricInputVal } from './unit-dom.js';
import { requireEl } from './dom.js';

const CORE_VALIDATION_IDS = ['zeroRange', 'maxRange', 'step', 'sightHeight'];

function _hasValue(el) {
  return el.value !== '';
}

function _clearParamInvalidState() {
  for (const id of CORE_VALIDATION_IDS) {
    requireEl(id).removeAttribute('aria-invalid');
  }
}

/** Read and validate optional environmental / Coriolis inputs in canonical metric units. */
export function readEnvExtras(unitSystem) {
  const latRaw   = requireEl('latitudeDeg').value;
  const azRaw    = requireEl('azimuthDeg').value;
  const pressEl  = requireEl('pressureHpa');
  const pressureHpa = pressEl.value !== ''
    ? readMetricInputValue(pressEl, 'pressure', unitSystem)
    : null;
  const humRaw   = requireEl('humidityPercent').value;
  const humidityPercent = humRaw !== '' ? +humRaw : null;
  const includeEotvos = requireEl('includeEotvos').checked;
  const twistRaw = requireEl('twistRate').value;

  const error = validateEnvExtras({
    latitudeDeg:  latRaw !== '' ? +latRaw : null,
    azimuthDeg:   azRaw !== '' ? +azRaw : null,
    pressureHpa,
    humidityPercent,
  });

  return {
    error,
    fields: {
      ...(twistRaw ? { twistRateInchesPerTurn: +twistRaw } : {}),
      ...(latRaw ? { latitudeDeg: +latRaw } : {}),
      ...(azRaw ? { azimuthDeg: +azRaw } : {}),
      ...(pressureHpa !== null ? { pressureHpa } : {}),
      ...(humidityPercent !== null ? { humidityPercent } : {}),
      ...(includeEotvos ? { includeEotvos: true } : {}),
    },
  };
}

/** Update active-override badges and optionally expand advanced parameter groups. */
export function syncAdvancedParamGroups({ autoExpand = false } = {}) {
  const mvRaw = requireEl('mvSens').value;
  const atmoActive = _hasValue(requireEl('pressureHpa')) || _hasValue(requireEl('humidityPercent'))
    || (mvRaw !== '' && Number(mvRaw) !== 0);
  requireEl('atmoActiveBadge').hidden = !atmoActive;
  const atmoGroup = requireEl('atmoAdvancedGroup');
  if (autoExpand && atmoActive) atmoGroup.open = true;

  const corActive = _hasValue(requireEl('twistRate')) || _hasValue(requireEl('latitudeDeg'))
    || requireEl('includeEotvos').checked;
  requireEl('coriolisActiveBadge').hidden = !corActive;
  const corGroup = requireEl('coriolisAdvancedGroup');
  if (autoExpand && corActive) corGroup.open = true;
}

/** Validate core range/step/sight-height request parameters and flag invalid DOM inputs. */
export function validateCoreParams(req) {
  _clearParamInvalidState();
  const checks = [
    [isNumericParamValid('zero', req.zeroRangeMeters), 'zeroRange', 'Zero range must be between 1 and 3000 m.'],
    [isNumericParamValid('maxRange', req.maxRangeMeters), 'maxRange', 'Max range must be between 1 and 5000 m.'],
    [req.maxRangeMeters >= req.zeroRangeMeters, 'maxRange', 'Max range must be greater than or equal to zero range.'],
    [isNumericParamValid('step', req.stepMeters), 'step', 'Step must be between 1 and 500 m.'],
    [isNumericParamValid('sightHeight', req.sightHeightMm), 'sightHeight', 'Sight height must be between 1 and 150 mm.'],
  ];
  for (const [ok, id, message] of checks) {
    if (!ok) {
      requireEl(id).setAttribute('aria-invalid', 'true');
      return message;
    }
  }
  return null;
}

/** Reset sidebar parameter inputs to canonical defaults formatted for `unitSystem`. */
export function resetParameterInputs(unitSystem) {
  _clearParamInvalidState();
  setMetricInputVal('zeroRange',   'range',       PREF_DEFAULTS.zero,        unitSystem);
  setMetricInputVal('maxRange',    'range',       PREF_DEFAULTS.maxRange,    unitSystem);
  setMetricInputVal('windSpeed',   'windSpeed',   PREF_DEFAULTS.wind,        unitSystem);
  setInputVal('windDir',           String(PREF_DEFAULTS.windDir));
  setMetricInputVal('altitude',    'altitude',    PREF_DEFAULTS.altitude,    unitSystem);
  setMetricInputVal('temperature', 'temp',        PREF_DEFAULTS.temp,        unitSystem);
  setMetricInputVal('step',        'step',        PREF_DEFAULTS.step,        unitSystem);
  setMetricInputVal('sightHeight', 'sightHeight', PREF_DEFAULTS.sightHeight, unitSystem);
  setInputVal('shootingAngle',     String(PREF_DEFAULTS.angle));
  setInputVal('dragModel',         PREF_DEFAULTS.dragModel);
  setMetricInputVal('mvSens',      'mvSens',      PREF_DEFAULTS.mvSens,      unitSystem);
  setInputVal('pressureHpa',       '');
  setInputVal('humidityPercent',   '');
  setInputVal('twistRate',         '');
  setInputVal('latitudeDeg',       '');
  setInputVal('azimuthDeg',        '0');
  requireEl('includeEotvos').checked = false;
}

/** Serialize current UI inputs and selection into a canonical state snapshot for URL/profile storage. */
export function readCurrentState({ selectedIds, unitSystem, activeTab }) {
  const latVal   = requireEl('latitudeDeg').value;
  const azVal    = requireEl('azimuthDeg').value;
  const pressEl  = requireEl('pressureHpa');
  const pressVal = pressEl.value !== ''
    ? readMetricInputValue(pressEl, 'pressure', unitSystem)
    : undefined;
  const humVal   = requireEl('humidityPercent').value;
  const eotvosOn = requireEl('includeEotvos').checked;
  const clickVal = requireEl('clickValue').value;
  const clickCustomVal = Number(requireEl('clickValueCustom').value);
  const mvSensRaw = readMetricInputValue(requireEl('mvSens'), 'mvSens', unitSystem, 0);
  const mvSensVal = Math.round(mvSensRaw * 1000) / 1000;
  return {
    bulletIds:   [...selectedIds],
    zero:        readMetricInputValue(requireEl('zeroRange'),   'range',       unitSystem, PREF_DEFAULTS.zero),
    maxRange:    readMetricInputValue(requireEl('maxRange'),    'range',       unitSystem, PREF_DEFAULTS.maxRange),
    wind:        readMetricInputValue(requireEl('windSpeed'),   'windSpeed',   unitSystem, PREF_DEFAULTS.wind),
    windDir:     +requireEl('windDir').value,
    altitude:    readMetricInputValue(requireEl('altitude'),    'altitude',    unitSystem, PREF_DEFAULTS.altitude),
    temp:        readMetricInputValue(requireEl('temperature'), 'temp',        unitSystem, PREF_DEFAULTS.temp),
    step:        readMetricInputValue(requireEl('step'),        'step',        unitSystem, PREF_DEFAULTS.step),
    sightHeight: readMetricInputValue(requireEl('sightHeight'), 'sightHeight', unitSystem, PREF_DEFAULTS.sightHeight),
    angle:       +requireEl('shootingAngle').value,
    dragModel:     requireEl('dragModel').value,
    units:       unitSystem,
    ...(latVal !== '' ? { latitudeDeg: +latVal } : {}),
    ...(azVal !== '' ? { azimuthDeg:  +azVal  } : {}),
    ...(pressVal !== undefined ? { pressureHpa: pressVal } : {}),
    ...(humVal !== '' ? { humidityPercent: +humVal } : {}),
    ...(mvSensVal ? { mvSens: mvSensVal } : {}),
    ...(eotvosOn ? { includeEotvos: true } : {}),
    ...(clickVal ? { clickValue: clickVal } : {}),
    ...(clickVal === 'custom' && clickCustomVal > 0 && clickCustomVal <= 100 ? { clickValueCustom: clickCustomVal } : {}),
    ...(activeTab !== 'charts' ? { tab: activeTab } : {}),
  };
}
