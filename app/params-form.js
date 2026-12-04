// ── Parameter Form Reading, Validation, Reset & State Serialization ───────────
import { PREF_DEFAULTS } from './prefs.js';
import { readMetricInputValue } from './units.js';
import { isNumericParamValid, validateEnvExtras } from './param-schema.js';
import { setInputVal, setMetricInputVal } from './unit-dom.js';

const CORE_VALIDATION_IDS = ['zeroRange', 'maxRange', 'step', 'sightHeight'];

function _hasInputVal(id) {
  const el = document.getElementById(id);
  return Boolean(el && el.value !== '');
}

function _clearParamInvalidState() {
  for (const id of CORE_VALIDATION_IDS) {
    document.getElementById(id)?.removeAttribute('aria-invalid');
  }
}

/** Read and validate optional environmental / Coriolis inputs in canonical metric units. */
export function readEnvExtras(unitSystem) {
  const get = id => document.getElementById(id);
  const latRaw   = get('latitudeDeg')?.value;
  const azRaw    = get('azimuthDeg')?.value;
  const pressEl  = get('pressureHpa');
  const pressureHpa = pressEl && pressEl.value !== ''
    ? readMetricInputValue(pressEl, 'pressure', unitSystem)
    : null;
  const humRaw   = get('humidityPercent')?.value;
  const humidityPercent = humRaw != null && humRaw !== '' ? +humRaw : null;
  const includeEotvos = Boolean(get('includeEotvos')?.checked);
  const twistRaw = get('twistRate')?.value;

  const error = validateEnvExtras({
    latitudeDeg:  latRaw != null && latRaw !== '' ? +latRaw : null,
    azimuthDeg:   azRaw != null && azRaw !== '' ? +azRaw : null,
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
  const mvRaw = document.getElementById('mvSens')?.value;
  const atmoActive = _hasInputVal('pressureHpa') || _hasInputVal('humidityPercent')
    || (mvRaw != null && mvRaw !== '' && Number(mvRaw) !== 0);
  const atmoBadge = document.getElementById('atmoActiveBadge');
  if (atmoBadge) atmoBadge.hidden = !atmoActive;
  const atmoGroup = document.getElementById('atmoAdvancedGroup');
  if (atmoGroup && autoExpand && atmoActive) atmoGroup.open = true;

  const corActive = _hasInputVal('twistRate') || _hasInputVal('latitudeDeg')
    || Boolean(document.getElementById('includeEotvos')?.checked);
  const corBadge = document.getElementById('coriolisActiveBadge');
  if (corBadge) corBadge.hidden = !corActive;
  const corGroup = document.getElementById('coriolisAdvancedGroup');
  if (corGroup && autoExpand && corActive) corGroup.open = true;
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
      document.getElementById(id)?.setAttribute('aria-invalid', 'true');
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
  const eotvosEl = document.getElementById('includeEotvos');
  if (eotvosEl) eotvosEl.checked = false;
}

/** Serialize current UI inputs and selection into a canonical state snapshot for URL/profile storage. */
export function readCurrentState({ selectedIds, unitSystem, activeTab }) {
  const get = id => document.getElementById(id);
  const latVal   = get('latitudeDeg')?.value;
  const azVal    = get('azimuthDeg')?.value;
  const pressEl  = get('pressureHpa');
  const pressVal = pressEl && pressEl.value !== ''
    ? readMetricInputValue(pressEl, 'pressure', unitSystem)
    : undefined;
  const humVal   = get('humidityPercent')?.value;
  const eotvosOn = Boolean(get('includeEotvos')?.checked);
  const clickVal = get('clickValue')?.value;
  const clickCustomVal = Number(get('clickValueCustom')?.value);
  const mvSensRaw = readMetricInputValue(get('mvSens'), 'mvSens', unitSystem, 0);
  const mvSensVal = Math.round(mvSensRaw * 1000) / 1000;
  /* istanbul ignore next -- each element is always present in the app shell */
  return {
    bulletIds:   [...selectedIds],
    zero:        readMetricInputValue(get('zeroRange'),   'range',       unitSystem, PREF_DEFAULTS.zero),
    maxRange:    readMetricInputValue(get('maxRange'),    'range',       unitSystem, PREF_DEFAULTS.maxRange),
    wind:        readMetricInputValue(get('windSpeed'),   'windSpeed',   unitSystem, PREF_DEFAULTS.wind),
    windDir:     +(get('windDir')?.value       ?? PREF_DEFAULTS.windDir),
    altitude:    readMetricInputValue(get('altitude'),    'altitude',    unitSystem, PREF_DEFAULTS.altitude),
    temp:        readMetricInputValue(get('temperature'), 'temp',        unitSystem, PREF_DEFAULTS.temp),
    step:        readMetricInputValue(get('step'),        'step',        unitSystem, PREF_DEFAULTS.step),
    sightHeight: readMetricInputValue(get('sightHeight'), 'sightHeight', unitSystem, PREF_DEFAULTS.sightHeight),
    angle:       +(get('shootingAngle')?.value ?? PREF_DEFAULTS.angle),
    dragModel:     get('dragModel')?.value     ?? PREF_DEFAULTS.dragModel,
    units:       unitSystem,
    ...(latVal !== undefined && latVal !== '' ? { latitudeDeg: +latVal } : {}),
    ...(azVal  !== undefined && azVal  !== '' ? { azimuthDeg:  +azVal  } : {}),
    ...(pressVal !== undefined ? { pressureHpa: pressVal } : {}),
    ...(humVal !== undefined && humVal !== '' ? { humidityPercent: +humVal } : {}),
    ...(mvSensVal ? { mvSens: mvSensVal } : {}),
    ...(eotvosOn ? { includeEotvos: true } : {}),
    ...(clickVal ? { clickValue: clickVal } : {}),
    ...(clickVal === 'custom' && clickCustomVal > 0 && clickCustomVal <= 100 ? { clickValueCustom: clickCustomVal } : {}),
    ...(activeTab !== 'charts' ? { tab: activeTab } : {}),
  };
}
