// ── Unit-system DOM input capture / apply / label sync ────────────────────────
import { UNIT_SYSTEMS, unitLabel, readMetricInputValue, writeMetricInputValue } from './units.js';

const UNIT_INPUT_CONFIG = Object.freeze({
  zeroRange:    { kind: 'range',       metric: { min: '25',  max: '500',  step: '25'   }, imperial: { min: '25',    max: '550',   step: '1'     } },
  maxRange:     { kind: 'range',       metric: { min: '100', max: '2000', step: '100'  }, imperial: { min: '100',   max: '2200',  step: '1'     } },
  windSpeed:    { kind: 'windSpeed',   metric: { min: '0',   max: '80',   step: '1'    }, imperial: { min: '0',     max: '50',    step: '1'     } },
  altitude:     { kind: 'altitude',    metric: { min: '0',   max: '3000', step: '100'  }, imperial: { min: '0',     max: '10000', step: '1'     } },
  pressureHpa:  { kind: 'pressure',    metric: { min: '500', max: '1100', step: '0.1'  }, imperial: { min: '14.77', max: '32.48', step: '0.01'  } },
  temperature:  { kind: 'temp',        metric: { min: '-30', max: '50',   step: '1'    }, imperial: { min: '-22',   max: '122',   step: '0.1'   } },
  step:         { kind: 'step',        metric: { min: '10',  max: '100',  step: '10'   }, imperial: { min: '10',    max: '110',   step: '1'     } },
  sightHeight:  { kind: 'sightHeight', metric: { min: '10',  max: '100',  step: '0.1'  }, imperial: { min: '0.4',   max: '4',     step: '0.01'  } },
  mvSens:       { kind: 'mvSens',      metric: { min: '-5.5', max: '5.5',  step: '0.05' }, imperial: { min: '-10.025', max: '10.025', step: '0.1'   } },
  mpbrVitalCm:  { kind: 'vitalZone',   metric: { min: '2',   max: '100',  step: '1'    }, imperial: { min: '0.8',   max: '40',    step: '0.1'   } },
  frhpTargetCm: { kind: 'vitalZone',   metric: { min: '2.5', max: '250',  step: '0.5'  }, imperial: { min: '1',     max: '100',   step: '0.1'   } },
});

const ALL_UNIT_INPUTS = Object.freeze({
  zeroRange:     'range',
  maxRange:      'range',
  windSpeed:     'windSpeed',
  altitude:      'altitude',
  pressureHpa:   'pressure',
  temperature:   'temp',
  step:          'step',
  sightHeight:   'sightHeight',
  mvSens:        'mvSens',
  mpbrVitalCm:   'vitalZone',
  frhpTargetCm:  'vitalZone',
  bcCalcWeightG: 'weight',
  bcCalcMvMps:   'velocity',
  bcCalcDropCm:  'drop',
  bcCalcRangeM:  'range',
  bcCalcAltM:    'altitude',
  bcCalcTempC:   'temp',
  toolDrop:      'drop',
  toolRange:     'range',
});

const PREF_UNIT_INPUT_IDS = new Set([
  'zeroRange', 'maxRange', 'windSpeed', 'altitude', 'temperature', 'step', 'sightHeight', 'mvSens',
]);

/** Update toggle button text, unit labels, sweep options, and input min/max/step attributes. */
export function syncUnitToggleUI(sys) {
  const btn = document.getElementById('unitToggle');
  if (btn) {
    btn.textContent = sys === UNIT_SYSTEMS.IMPERIAL ? 'IMPERIAL' : 'METRIC';
    btn.setAttribute('aria-pressed', sys === UNIT_SYSTEMS.IMPERIAL ? 'true' : 'false');
  }
  document.querySelectorAll('[data-unit-kind]').forEach(el => {
    el.textContent = unitLabel(el.dataset.unitKind, sys);
  });
  document.querySelectorAll('#sweepParam option[data-unit-label]').forEach(opt => {
    opt.textContent = `${opt.dataset.labelPrefix} (${unitLabel(opt.dataset.unitLabel, sys)})`;
  });
  const readoutRangeEl = document.getElementById('readoutRange');
  if (readoutRangeEl && readoutRangeEl.textContent.startsWith('—')) {
    readoutRangeEl.textContent = `— ${unitLabel('range', sys)}`;
  }
  for (const [id, cfg] of Object.entries(UNIT_INPUT_CONFIG)) {
    const el = document.getElementById(id);
    if (!el) continue;
    const bounds = cfg[sys];
    el.setAttribute('min', bounds.min);
    el.setAttribute('max', bounds.max);
    el.setAttribute('step', bounds.step);
  }
}

/** Snapshot all non-empty unit-bearing inputs into canonical metric values before switching units. */
export function captureUnitInputs(prevSys) {
  const captured = {};
  for (const [id, kind] of Object.entries(ALL_UNIT_INPUTS)) {
    const el = document.getElementById(id);
    if (el && el.value !== '') {
      captured[id] = { kind, val: readMetricInputValue(el, kind, prevSys) };
    }
  }
  return captured;
}

/** Write previously captured metric values back into the DOM formatted for `nextSys`. */
export function applyUnitInputs(captured, nextSys) {
  for (const [id, entry] of Object.entries(captured)) {
    const el = document.getElementById(id);
    writeMetricInputValue(el, entry.kind, entry.val, nextSys);
    el.dataset.unitApplied = nextSys;
  }
}

/** Synchronize tool and secondary inputs whose HTML defaults start in metric on initial boot. */
export function syncInitialNonPrefUnitInputs(unitSystem) {
  for (const [id, kind] of Object.entries(ALL_UNIT_INPUTS)) {
    if (PREF_UNIT_INPUT_IDS.has(id)) continue;
    const el = document.getElementById(id);
    if (!el || el.value === '') continue;
    const prevSys = el.dataset.unitApplied || UNIT_SYSTEMS.METRIC;
    if (prevSys !== unitSystem) {
      const m = readMetricInputValue(el, kind, prevSys);
      writeMetricInputValue(el, kind, m, unitSystem);
      el.dataset.unitApplied = unitSystem;
    }
  }
}

/** Set an input element's string value if present in the DOM. */
export function setInputVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}

/** Write a canonical metric value into a DOM input in the given unit system. */
export function setMetricInputVal(id, kind, val, unitSystem) {
  const el = document.getElementById(id);
  if (el) {
    writeMetricInputValue(el, kind, val, unitSystem);
    el.dataset.unitApplied = unitSystem;
  }
}
