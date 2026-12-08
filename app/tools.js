import {
  normalizeUnitSystem, toDisplay, fromDisplay, unitLabel, readMetricInputValue,
  M_PER_YARD, CM_PER_INCH, M_PER_FOOT, FPS_PER_MPS,
  KPH_PER_MPH, J_PER_FTLB, G_PER_GRAIN, MM_PER_INCH,
} from './units.js';
import { escapeHtml, computeAdjustments, showToast } from './prefs.js';
import { applyMvSensitivity } from './mv-sens.js';
import { toClicks, formatElevClicks, formatWindClicks, readClickValue, syncClickCustomVisibility } from './clicks.js';
import { frhpCrossoverRangeM, buildFrhpRows, validateFrhpInputs } from './frhp.js';
import {
  GAME_PRESETS, ENGINE_ROUNDING, isValidThreshold, fineRequest, findEffectiveRange,
  floorDisplayRange, floorDisplayEnergy,
} from './effective-range.js';
import { isElevationTrusted, isWindTrusted, formatUnverified, formatUnverifiedClicks } from './provenance.js';

// ── MOA / MRAD ────────────────────────────────────────────────────────────────

const RAD_TO_MOA = (180 / Math.PI) * 60;

/**
 * Returns MOA and MRAD adjustments for a given drop and range.
 * @param {number} dropCm  - bullet drop in cm (negative = below aim line)
 * @param {number} rangeM  - target range in metres (must be > 0)
 * @returns {{ moa: number, mrad: number }}
 */
function calcMoaMrad(dropCm, rangeM) {
  return computeAdjustments(dropCm, rangeM, 2);
}

// ── Unit conversion ───────────────────────────────────────────────────────────

const CONVERSIONS = {
  // velocity
  mps:  { fps: v => v * FPS_PER_MPS, kph: v => v * 3.6,                      mph: v => v * 3.6 / KPH_PER_MPH },
  fps:  { mps: v => v * M_PER_FOOT,  kph: v => v * M_PER_FOOT * 3.6,         mph: v => v * M_PER_FOOT * 3.6 / KPH_PER_MPH },
  kph:  { mps: v => v / 3.6,         fps: v => v / 3.6 * FPS_PER_MPS,        mph: v => v / KPH_PER_MPH },
  mph:  { mps: v => v * KPH_PER_MPH / 3.6, fps: v => v * KPH_PER_MPH / 3.6 * FPS_PER_MPS, kph: v => v * KPH_PER_MPH },
  // distance
  cm:   { in:  v => v / CM_PER_INCH, m:   v => v / 100,                      yd:  v => v / (M_PER_YARD * 100) },
  in:   { cm:  v => v * CM_PER_INCH, m:   v => v * CM_PER_INCH / 100,        yd:  v => v / 36 },
  m:    { cm:  v => v * 100,         in:  v => v * 100 / CM_PER_INCH,        yd:  v => v / M_PER_YARD },
  yd:   { cm:  v => v * M_PER_YARD * 100, in: v => v * 36,                   m:   v => v * M_PER_YARD },
  // mass
  g:    { gr:  v => v / G_PER_GRAIN },
  gr:   { g:   v => v * G_PER_GRAIN },
  // energy
  j:    { ftlb: v => v / J_PER_FTLB },
  ftlb: { j:   v => v * J_PER_FTLB },
};

/**
 * Converts a value from one unit to another.
 * @param {number} value
 * @param {string} from  - source unit key (e.g. 'mps', 'cm')
 * @param {string} to    - target unit key
 * @returns {number|null} converted value, or null when conversion is unsupported
 */
function convertUnit(value, from, to) {
  if (from === to) return value;
  const fn = CONVERSIONS[from]?.[to];
  if (!fn) return null;
  return Math.round(fn(value) * 10000) / 10000;
}

// ── Trajectory interpolation ──────────────────────────────────────────────────
/**
 * Linearly interpolate `field` from a sorted points array at `distMeters`.
 * Returns null when the field is absent or the array is empty.
 * @param {object[]} points      - trajectory points with rangeMeters property
 * @param {number}   distMeters  - target range in metres
 * @param {string}   field       - property name to interpolate (e.g. 'dropCm')
 * @returns {number|null}
 */
function _findBracket(points, distMeters) {
  if (!points || points.length === 0) return null;
  if (distMeters <= points[0].rangeMeters) return { p0: points[0], p1: points[0], t: 0 };
  const last = points[points.length - 1];
  if (distMeters > last.rangeMeters) return null;
  if (distMeters === last.rangeMeters) return { p0: last, p1: last, t: 0 };
  // Lower-bound binary search: find smallest i in [1, n-1] with points[i].rangeMeters >= distMeters.
  let lo = 1, hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].rangeMeters < distMeters) lo = mid + 1;
    else hi = mid;
  }
  const p0 = points[lo - 1];
  const p1 = points[lo];
  return { p0, p1, t: (distMeters - p0.rangeMeters) / (p1.rangeMeters - p0.rangeMeters) };
}

function _interpFromBracket(br, field) {
  if (!br) return null;
  const v0 = br.p0[field];
  const v1 = br.p1[field];
  if (v0 == null || v1 == null) return null;
  return br.t === 0 ? v0 : Math.round((v0 + br.t * (v1 - v0)) * 10) / 10;
}

function interpolateAt(points, distMeters, field) {
  return _interpFromBracket(_findBracket(points, distMeters), field);
}

// ── DOPE Card (MH-3) ──────────────────────────────────────────────────────────
const DEFAULT_DOPE_DISTANCES = [100, 200, 300, 400, 500, 600, 700, 800, 1000];
let _dopeDistances    = [...DEFAULT_DOPE_DISTANCES];
let _lastDopeResults  = null;
let _toolsUnitSystem  = 'metric';
// S25-6: slowest wind, in displayed units, that gets a hold column. The tolerance absorbs
// unit-conversion error, so that 3 mph stored as km/h still counts as 3 mph.
const HOLD_MIN_SPEED       = Object.freeze({ metric: 5, imperial: 3 });
const HOLD_SPEED_TOLERANCE = 0.001;

function setToolsUnitSystem(unitSystem = 'metric') {
  const prevSys = _toolsUnitSystem;
  const nextSys = normalizeUnitSystem(unitSystem);
  _toolsUnitSystem = nextSys;
  if (nextSys !== prevSys) {
    _dopeDistances = _dopeDistances.map(d => toDisplay('range', fromDisplay('range', d, prevSys), nextSys));
    _renderDopeDistanceInputs();
    if (_lastDopeResults) _buildDopeTable(_lastDopeResults, nextSys);
  }
  _paintEffectiveRange();
}

function _saveDopeDistances() {
  try {
    const params = new URLSearchParams(window.location.search);
    params.set('dopeDistances', JSON.stringify(_dopeDistances));
    history.replaceState(history.state, '', location.pathname + '?' + params.toString() + location.hash);
  } catch (_) {}
}

/** Sign note for the drift columns only; names Hold only when that column is shown. */
const dopeSignNote = hasHold =>
  `Drift MOA and Drift MRAD: + = bullet drifts right. ${hasHold ? 'Wind Clicks and Hold show' : 'Wind Clicks show'} the correction to dial.`;

function _buildDopeTable(results, unitSystem) {
  const table = document.getElementById('dopeTable');
  if (!table) return;
  const note = document.getElementById('dopeClickNote');
  const signNote = document.getElementById('dopeSignNote');
  const stack = document.getElementById('dopePrintStack');
  if (!results || results.length === 0) {
    table.replaceChildren();
    stack?.replaceChildren();
    if (note) note.textContent = '';
    if (signNote) signNote.textContent = '';
    return;
  }

  const sys   = normalizeUnitSystem(unitSystem);
  const rUnit = unitLabel('range', sys);
  const dUnit = unitLabel('drop', sys);
  const drUnit = unitLabel('drift', sys);
  const dists = [..._dopeDistances].sort((a, b) => a - b);
  const hasWind = results.some(r => r.points.some(p => p.windDriftCm != null && p.windDriftCm !== 0));
  const hasCoriolis = results.some(r => r.points.some(p => p.coriolisDeflectionCm !== undefined && p.coriolisDeflectionCm !== 0));
  const hasEotvos = results.some(r => r.points.some(p => p.coriolisVerticalCm !== undefined));
  // S25-6: the simulated wind speed (not the live input) in displayed units. JSON imports carry
  // no request. Not toDisplay(): it rounds mph to an integer, which would skew the hold.
  const holdSpeed = r => {
    const kph = r.request?.windSpeedKph;
    return sys === 'imperial' ? CONVERSIONS.kph.mph(kph) : kph;
  };
  // Omitted in light wind, where dividing by a small speed magnifies drift rounding.
  const hasHold = results.every(r => holdSpeed(r) >= HOLD_MIN_SPEED[sys] - HOLD_SPEED_TOLERANCE);
  const holdTh = hasHold ? `<th>Hold MOA/10 ${sys === 'imperial' ? 'MPH' : 'KPH'}</th>` : '';
  const click = readClickValue();
  const windSpan = hasWind ? (hasHold ? 4 : 3) : 0;
  const colSpan = 3 + windSpan + (hasCoriolis ? 1 : 0) + (hasEotvos ? 1 : 0);

  const subHeaders = `<th>MOA↑</th><th>MRAD↑</th><th>Elev Clicks</th>${hasWind ? `<th>Drift MOA</th><th>Drift MRAD</th>${holdTh}<th>Wind Clicks</th>` : ''}${hasCoriolis ? `<th>Cor. (${drUnit})</th>` : ''}${hasEotvos ? `<th>Eötvös (${dUnit})</th>` : ''}`;

  /** The cells of every bullet at one distance. */
  const resultCells = distMeters => results.map(r => {
    const br   = _findBracket(r.points, distMeters);
    const drop = _interpFromBracket(br, 'dropCm');
    if (drop == null) return '<td>–</td>'.repeat(colSpan);
    let elevCells = '<td>–</td>'.repeat(3);
    if (isElevationTrusted(r)) {
      const { moa, mrad } = computeAdjustments(drop, distMeters);
      const elevSign   = drop < 0 ? 1 : (drop > 0 ? -1 : 0);
      const rawElevMoa = elevSign * Math.atan2(Math.abs(drop) / 100, distMeters) * RAD_TO_MOA;
      elevCells = `<td>${moa > 0 ? '+' : ''}${moa}</td><td>${mrad > 0 ? '+' : ''}${mrad}</td><td>${formatElevClicks(toClicks(rawElevMoa, click.moa))}</td>`;
    }
    let windCells = '';
    if (hasWind) {
      const wind = _interpFromBracket(br, 'windDriftCm');
      if (wind == null) {
        windCells = '<td>–</td>'.repeat(windSpan);
      } else {
        const wRad    = Math.atan2(wind / 100, distMeters);
        const rawWMoa = wRad * RAD_TO_MOA;
        const wMoa    = Math.round(rawWMoa * 10) / 10 + 0;
        const wMrad   = Math.round(wRad * 1000 * 10) / 10 + 0;
        // Without a known wind direction, angles are shown as ± size and corrections as L/R?.
        const known   = isWindTrusted(r);
        const angle   = v => (known ? `${v > 0 ? '+' : ''}${v}` : formatUnverified(v));
        const correct = (v, decimals) => (known ? formatWindClicks(-v, decimals) : formatUnverifiedClicks(v, decimals));
        let holdCell = '';
        if (hasHold) {
          const hold = Math.round(rawWMoa / (holdSpeed(r) / 10) * 10) / 10;
          holdCell = `<td>${correct(hold, 1)}</td>`;
        }
        // Hold and wind clicks are corrections: drift right (+) is corrected to the left.
        windCells = `<td>${angle(wMoa)}</td><td>${angle(wMrad)}</td>${holdCell}<td>${correct(toClicks(rawWMoa, click.moa), 0)}</td>`;
      }
    }
    let corCell = '';
    if (hasCoriolis) {
      const cor = _interpFromBracket(br, 'coriolisDeflectionCm');
      const corDisp = cor != null ? toDisplay('drift', cor, sys) : null;
      corCell = corDisp != null
        ? `<td>${corDisp >= 0 ? '+' : ''}${corDisp.toFixed(1)}</td>`
        : '<td>–</td>';
    }
    let eotCell = '';
    if (hasEotvos) {
      const eot = _interpFromBracket(br, 'coriolisVerticalCm');
      const eotDisp = eot != null ? toDisplay('drop', eot, sys) : null;
      eotCell = eotDisp != null
        ? `<td>${eotDisp >= 0 ? '+' : ''}${eotDisp.toFixed(1)}</td>`
        : '<td>–</td>';
    }
    return `${elevCells}${windCells}${corCell}${eotCell}`;
  });
  // One entry per distance, each holding the cells of every bullet.
  const rows = dists.map(dist => ({ dist, cells: resultCells(fromDisplay('range', dist, sys)) }));

  /** Table contents for the bullets at `indexes`. */
  const tableHtml = indexes => `
    <thead>
      <tr><th>Range (${rUnit})</th>${indexes.map(i => `<th colspan="${colSpan}">${escapeHtml(results[i].bullet.name)}</th>`).join('')}</tr>
      <tr><th></th>${indexes.map(() => subHeaders).join('')}</tr>
    </thead>
    <tbody>${rows.map(({ dist, cells }) => `<tr><td><strong>${dist}</strong></td>${indexes.map(i => cells[i]).join('')}</tr>`).join('')}</tbody>
  `;

  table.innerHTML = tableHtml(results.map((_, i) => i));
  // Side-by-side bullets are too wide for a printed page, so print gets one table each.
  if (stack) {
    stack.innerHTML = results.length > 1
      ? results.map((_, i) => `<table>${tableHtml([i])}</table>`).join('')
      : '';
  }
  if (note) note.textContent = `${click.label} clicks`;
  if (signNote) signNote.textContent = hasWind ? dopeSignNote(hasHold) : '';
}

function _renderDopeDistanceInputs() {
  const row = document.getElementById('dopeDistanceRow');
  const addBtn = document.getElementById('dopeAddDistBtn');
  if (addBtn) addBtn.disabled = _dopeDistances.length >= 10;
  if (!row) return;
  const canRemove = _dopeDistances.length > 1;
  row.innerHTML = _dopeDistances.map((d, i) => `
    <span class="dope-dist-chip">
      <input type="number" class="dope-dist-input" data-idx="${i}"
             value="${d}" min="0" max="3000" step="25" aria-label="DOPE distance ${i + 1}">
      <button type="button" class="dope-dist-remove" data-idx="${i}"
              aria-label="Remove ${d} distance"${canRemove ? '' : ' disabled hidden'}>&times;</button>
    </span>
  `).join('');
  row.querySelectorAll('.dope-dist-input').forEach(inp => {
    inp.addEventListener('change', e => {
      const idx = +e.target.dataset.idx;
      const v   = +e.target.value;
      if (v > 0) {
        _dopeDistances[idx] = v;
        _saveDopeDistances();
        if (_lastDopeResults) _buildDopeTable(_lastDopeResults, _toolsUnitSystem);
      }
    });
  });
  row.querySelectorAll('.dope-dist-remove').forEach(btn => {
    btn.addEventListener('click', e => {
      /* istanbul ignore next -- remove button is disabled/hidden when <= 1 distance remains */
      if (_dopeDistances.length <= 1) return;
      const idx = +e.currentTarget.dataset.idx;
      _dopeDistances.splice(idx, 1);
      _renderDopeDistanceInputs();
      _saveDopeDistances();
      if (_lastDopeResults) _buildDopeTable(_lastDopeResults, _toolsUnitSystem);
    });
  });
}

function _copyDopeText() {
  const table = document.getElementById('dopeTable');
  if (!table) return;
  const note = document.getElementById('dopeClickNote')?.textContent;
  const signNote = document.getElementById('dopeSignNote')?.textContent;
  const text = Array.from(table.querySelectorAll('tr'))
    .map(tr => Array.from(tr.querySelectorAll('th,td')).map(c => c.textContent.trim()).join('\t'))
    .join('\n') + (note ? `\n${note}` : '') + (signNote ? `\n${signNote}` : '');
  const write = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  if (!write) {
    showToast("Couldn't copy DOPE");
    return;
  }
  Promise.resolve(write(text))
    .then(() => showToast('DOPE copied'))
    .catch(() => showToast("Couldn't copy DOPE"));
}

/**
 * Initialise the DOPE card DOM and wire events.
 * Must be called once after DOM is ready.
 */
function initDopeCard() {
  // Restore distances from URL if present
  try {
    const stored = new URLSearchParams(window.location.search).get('dopeDistances');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) _dopeDistances = parsed.map(Number).filter(n => n > 0);
    }
  } catch (_) {}

  _renderDopeDistanceInputs();

  document.getElementById('dopeAddDistBtn')?.addEventListener('click', () => {
    /* istanbul ignore if -- add button is disabled when 10 distances exist */
    if (_dopeDistances.length >= 10) return;
    _dopeDistances.push((_dopeDistances[_dopeDistances.length - 1] ?? 500) + 100);
    _renderDopeDistanceInputs();
    _saveDopeDistances();
    if (_lastDopeResults) _buildDopeTable(_lastDopeResults, _toolsUnitSystem);
  });

  document.getElementById('dopeResetDistBtn')?.addEventListener('click', () => {
    _dopeDistances = DEFAULT_DOPE_DISTANCES.map(d => toDisplay('range', d, _toolsUnitSystem));
    _renderDopeDistanceInputs();
    _saveDopeDistances();
    if (_lastDopeResults) _buildDopeTable(_lastDopeResults, _toolsUnitSystem);
  });

  const onClickValueChange = () => {
    syncClickCustomVisibility();
    _buildDopeTable(_lastDopeResults, _toolsUnitSystem); // stays empty until results exist
  };
  document.getElementById('clickValue')?.addEventListener('change', onClickValueChange);
  document.getElementById('clickValueCustom')?.addEventListener('input', onClickValueChange);
  syncClickCustomVisibility();

  document.getElementById('dopeCopyBtn')?.addEventListener('click', _copyDopeText);
  document.getElementById('dopePrintBtn')?.addEventListener('click', () => window.print());
}

/**
 * Render (or re-render) the DOPE come-ups table from the latest simulation results.
 * Called by renderResults in ballistics.js after each simulation.
 * @param {object[]|null} results  - trajectory results array; none empties the card
 * @param {object}   _baseReq - base request (unused; reserved for future use)
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
function renderDopeCard(results, _baseReq, unitSystem = 'metric') {
  _toolsUnitSystem = normalizeUnitSystem(unitSystem);
  _lastDopeResults = results;
  _buildDopeTable(results, _toolsUnitSystem);
}

// ── BC Back-Calculator (SH-2 + PERF-17) ───────────────────────────────────────
let _bcSolveFn = null;
/** Zero range the back-calculator's solver assumes (engine `solveBC`). */
const BC_CALC_ZERO_M = 100;

/**
 * Initialise the BC back-calculator card DOM and wire the CALCULATE button.
 * @param {Function} solveBCFn  Single-round-trip worker solver (PERF-17)
 */
function initBcSolver(solveBCFn = null, getPrefillContext = null) {
  _bcSolveFn = solveBCFn;

  document.getElementById('bcCalcPrefillBtn')?.addEventListener('click', () => {
    const ctx = typeof getPrefillContext === 'function' ? getPrefillContext() : null;
    if (!ctx?.bullet) {
      showToast('Select a round first');
      return;
    }
    const sys = _toolsUnitSystem;
    const mvMps = ctx.bullet.nominalMuzzleVelocityMps ?? ctx.bullet.muzzleVelocityMps;
    document.getElementById('bcCalcWeightG').value = String(toDisplay('weight', ctx.bullet.bulletWeightGrams, sys));
    document.getElementById('bcCalcMvMps').value   = String(toDisplay('velocity', mvMps, sys));
    document.getElementById('bcCalcAltM').value    = String(toDisplay('altitude', ctx.altitudeMeters ?? 0, sys));
    document.getElementById('bcCalcTempC').value   = String(toDisplay('temp', ctx.temperatureC ?? 15, sys));
    showToast('Filled from active round');
  });

  document.getElementById('bcCalcBtn')?.addEventListener('click', async () => {
    const sys     = _toolsUnitSystem;
    const weightG = fromDisplay('weight', +document.getElementById('bcCalcWeightG').value, sys);
    const mvMps   = fromDisplay('velocity', +document.getElementById('bcCalcMvMps').value, sys);
    const dropCm  = fromDisplay('drop', +document.getElementById('bcCalcDropCm').value, sys);
    const rangeM  = fromDisplay('range', +document.getElementById('bcCalcRangeM').value, sys);
    const altM    = fromDisplay('altitude', +(document.getElementById('bcCalcAltM').value || 0), sys);
    const rawTemp = document.getElementById('bcCalcTempC').value;
    const tempC   = rawTemp == null ? 15 : fromDisplay('temp', +rawTemp, sys);
    const result  = document.getElementById('bcCalcResult');
    const btn     = document.getElementById('bcCalcBtn');
    if (!result) return;

    if (!(weightG > 0) || !(mvMps > 0) || dropCm === 0 || !(rangeM > 0)) {
      result.textContent = 'Fill all fields.';
      return;
    }
    // Inside the solver's zero the drop does not determine the BC.
    if (rangeM <= BC_CALC_ZERO_M) {
      result.textContent = `Range must be beyond the ${BC_CALC_ZERO_M} m zero.`;
      return;
    }

    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try {
      const bc = typeof _bcSolveFn === 'function'
        ? await _bcSolveFn({ weightG, mvMps, measuredDropCm: -Math.abs(dropCm), rangeM, altM, tempC })
        : null;
      if (bc === null) {
        result.textContent = 'Could not converge. Check inputs.';
      } else {
        const label = document.createElement('span'); label.className = 'tool-label'; label.textContent = 'G1 BC';
        const val   = document.createElement('span'); val.className   = 'tool-value'; val.textContent   = bc.toFixed(4);
        result.replaceChildren(label, val);
      }
    } catch (_) {
      result.textContent = 'Could not converge. Check inputs.';
    } finally {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    }
  });
}

// ── DOM wiring ────────────────────────────────────────────────────────────────

function _syncCompatibleUnitTargets(fromEl, toEl) {
  const fromVal = fromEl.value;
  const supported = CONVERSIONS[fromVal] ?? {};
  let firstCompat = null;
  for (const opt of toEl.options) {
    const ok = opt.value === fromVal || Object.prototype.hasOwnProperty.call(supported, opt.value);
    opt.disabled = !ok;
    if (ok && opt.value !== fromVal && !firstCompat) firstCompat = opt.value;
  }
  const curOpt = toEl.options[toEl.selectedIndex];
  if (curOpt && curOpt.disabled && firstCompat) {
    toEl.value = firstCompat;
  }
}

function initTools() {
  const calcBtn = document.getElementById('toolCalcBtn');
  const unitBtn = document.getElementById('unitCalcBtn');
  const dropEl  = document.getElementById('toolDrop');
  const rangeEl = document.getElementById('toolRange');
  const valEl   = document.getElementById('unitValue');
  const fromEl  = document.getElementById('unitFrom');
  const toEl    = document.getElementById('unitTo');
  const swapBtn = document.getElementById('unitSwapBtn');

  const runMoaCalc = () => {
    const resultsEl = document.getElementById('toolResults');
    /* istanbul ignore if -- #toolResults always exists alongside #toolCalcBtn */
    if (!resultsEl) return;
    const sys      = _toolsUnitSystem;
    const drop     = fromDisplay('drop', parseFloat(dropEl.value) || 0, sys);
    const rawRange = parseFloat(rangeEl.value);
    const range    = rawRange ? fromDisplay('range', rawRange, sys) : 100;
    const { moa, mrad } = calcMoaMrad(drop, range);
    const moaLabel  = document.createElement('span'); moaLabel.className  = 'tool-label'; moaLabel.textContent  = 'MOA';
    const moaValue  = document.createElement('span'); moaValue.className  = 'tool-value'; moaValue.textContent  = moa;
    const mradLabel = document.createElement('span'); mradLabel.className = 'tool-label'; mradLabel.textContent = 'MRAD';
    const mradValue = document.createElement('span'); mradValue.className = 'tool-value'; mradValue.textContent = mrad;
    resultsEl.replaceChildren(moaLabel, moaValue, mradLabel, mradValue);
  };

  const runUnitCalc = () => {
    const container = document.getElementById('unitResults');
    /* istanbul ignore if -- #unitResults always exists alongside #unitCalcBtn */
    if (!container) return;
    const value  = parseFloat(valEl.value);
    const from   = fromEl.value;
    const to     = toEl.value;
    const result = convertUnit(value, from, to);
    if (result !== null) {
      const label = document.createElement('span'); label.className = 'tool-label'; label.textContent = to;
      const val   = document.createElement('span'); val.className   = 'tool-value'; val.textContent   = result;
      container.replaceChildren(label, val);
    } else {
      const span = document.createElement('span');
      span.className = 'tool-value';
      span.style.color = 'var(--accent2)';
      span.textContent = 'Unsupported conversion';
      container.replaceChildren(span);
    }
  };

  if (calcBtn && dropEl && rangeEl) {
    calcBtn.addEventListener('click', runMoaCalc);
    dropEl.addEventListener('input', runMoaCalc);
    dropEl.addEventListener('change', runMoaCalc);
    rangeEl.addEventListener('input', runMoaCalc);
    rangeEl.addEventListener('change', runMoaCalc);
  }

  if (unitBtn && valEl && fromEl && toEl) {
    _syncCompatibleUnitTargets(fromEl, toEl);
    unitBtn.addEventListener('click', runUnitCalc);
    valEl.addEventListener('input', runUnitCalc);
    valEl.addEventListener('change', runUnitCalc);
    fromEl.addEventListener('change', () => {
      _syncCompatibleUnitTargets(fromEl, toEl);
      runUnitCalc();
    });
    toEl.addEventListener('change', runUnitCalc);
    swapBtn?.addEventListener('click', () => {
      const prevFrom = fromEl.value;
      fromEl.value = toEl.value;
      _syncCompatibleUnitTargets(fromEl, toEl);
      toEl.value = prevFrom;
      runUnitCalc();
    });
  }
}

// ── MPBR Calculator (ENH-4) ───────────────────────────────────────────────────
let _lastMpbrResults = null;

/**
 * Compute Maximum Point-Blank Range (MPBR) for a trajectory within a vital zone diameter.
 * Scans after peak rise so negative near-muzzle sight height does not terminate MPBR at range 0.
 *
 * @param {object[]} points         - trajectory points with rangeMeters and dropCm
 * @param {number}   [vitalZoneCm]  - vital zone diameter in cm (default 20)
 * @returns {object|null}
 */
function calcMpbr(points, vitalZoneCm = 20) {
  if (!Array.isArray(points) || points.length === 0 || !(vitalZoneCm > 0) || !Number.isFinite(vitalZoneCm)) {
    return null;
  }
  const radius = vitalZoneCm / 2;

  let peakIdx = 0;
  let maxRiseCm = points[0].dropCm;
  let maxRiseRangeM = points[0].rangeMeters;
  for (let i = 1; i < points.length; i++) {
    if (points[i].dropCm > maxRiseCm) {
      maxRiseCm = points[i].dropCm;
      maxRiseRangeM = points[i].rangeMeters;
      peakIdx = i;
    }
  }
  const exceedsVitalZone = maxRiseCm > radius;

  let mpbrMeters;
  let truncatedAtMaxRange;
  if (maxRiseCm < -radius) {
    mpbrMeters = Math.round(maxRiseRangeM * 10) / 10;
    truncatedAtMaxRange = false;
  } else {
    let found = false;
    for (let i = peakIdx + 1; i < points.length; i++) {
      if (points[i].dropCm < -radius) {
        const p0 = points[i - 1];
        const p1 = points[i];
        const t = (-radius - p0.dropCm) / (p1.dropCm - p0.dropCm);
        mpbrMeters = Math.round((p0.rangeMeters + t * (p1.rangeMeters - p0.rangeMeters)) * 10) / 10;
        truncatedAtMaxRange = false;
        found = true;
        break;
      }
    }
    if (!found) {
      mpbrMeters = Math.round(points[points.length - 1].rangeMeters * 10) / 10;
      truncatedAtMaxRange = true;
    }
  }

  return {
    vitalZoneCm,
    radiusCm: Math.round(radius * 10) / 10,
    mpbrMeters,
    maxRiseCm: Math.round(maxRiseCm * 10) / 10,
    maxRiseRangeM,
    exceedsVitalZone,
    truncatedAtMaxRange,
  };
}

/**
 * Render MPBR results into #mpbrResults for the current simulation results.
 * @param {object[]|null} results
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
function renderMpbrTool(results, unitSystem = 'metric') {
  const sys = normalizeUnitSystem(unitSystem);
  _toolsUnitSystem = sys;
  _lastMpbrResults = results;
  const vUnit = unitLabel('vitalZone', sys);
  const unitEl = document.querySelector('#mpbrCard [data-unit-kind="vitalZone"]');
  if (unitEl) unitEl.textContent = vUnit;

  const container = document.getElementById('mpbrResults');
  if (!container) return;
  if (!results || results.length === 0) {
    container.replaceChildren();
    return;
  }

  const rUnit = unitLabel('range', sys);
  const dUnit = unitLabel('drop', sys);
  const vitalInput = document.getElementById('mpbrVitalCm');
  const rawVital = vitalInput ? parseFloat(vitalInput.value) : NaN;
  const vitalCm = Number.isFinite(rawVital) && rawVital > 0 ? fromDisplay('vitalZone', rawVital, sys) : 20;

  const entry = (r, value, extra = '') =>
    `<div class="mpbr-entry" style="width:100%;font-family:'Share Tech Mono',monospace;font-size:11px;">` +
    `<div class="tool-label">${escapeHtml(r.bullet.name)}</div>` +
    `<div class="tool-value">${value}</div>` +
    `${extra}</div>`;

  container.innerHTML = results.map(r => {
    if (!isElevationTrusted(r)) return entry(r, 'MPBR: – · elevation unverified');
    const mpbr = calcMpbr(r.points, vitalCm);
    if (!mpbr) return '';
    const mpbrDisp         = toDisplay('range', mpbr.mpbrMeters, sys);
    const maxRiseDisp      = toDisplay('drop', mpbr.maxRiseCm, sys);
    const maxRiseRangeDisp = toDisplay('range', mpbr.maxRiseRangeM, sys);
    const radiusDisp       = toDisplay('vitalZone', mpbr.radiusCm, sys);
    const trunc = mpbr.truncatedAtMaxRange ? ' (max range)' : '';
    const warn = mpbr.exceedsVitalZone
      ? `<span class="mpbr-warning" style="display:inline-block;margin-top:4px;padding:1px 6px;border:1px solid var(--accent2,#ff6b00);color:var(--accent2,#ff6b00);font-size:10px;border-radius:2px;">Exceeds ±${radiusDisp} ${vUnit} vital zone</span>`
      : '';
    return entry(r, `MPBR: ${mpbrDisp} ${rUnit}${trunc} · Max Rise: ${maxRiseDisp} ${dUnit} @ ${maxRiseRangeDisp} ${rUnit}`, warn);
  }).join('');
}

/**
 * Initialise the MPBR calculator DOM and wire #mpbrVitalCm listeners.
 */
function initMpbrTool() {
  const inp = document.getElementById('mpbrVitalCm');
  if (!inp) return;
  const onUpdate = () => {
    if (_lastMpbrResults) renderMpbrTool(_lastMpbrResults, _toolsUnitSystem);
  };
  inp.addEventListener('input', onUpdate);
  inp.addEventListener('change', onUpdate);
}

// ── MV Truing (S23-4) ─────────────────────────────────────────────────────────

const TRUED_SUFFIX = ' (trued)';
const CUSTOM_NAME_MAX = 64;
const CUSTOM_SHORT_NAME_MAX = 16;
const MAX_TRUING_RANGE_M = 5000;
/** Upper bound for a physically plausible solved MV (matches custom-bullet MV max: 5000 fps). */
const MAX_SOLVED_MV_MPS = 5000 * M_PER_FOOT;

/**
 * Validate the truing form. Drop is positive when the bullet impacts below the line of sight.
 * @returns {{ ok: true, rangeM: number, dropCm: number } | { ok: false, error: string }}
 */
function validateTruingInput(rangeRaw, dropRaw, dropUnit, unitSystem = 'metric') {
  const sys = normalizeUnitSystem(unitSystem);
  const range = rangeRaw === '' || rangeRaw == null ? NaN : Number(rangeRaw);
  if (!Number.isFinite(range) || !(range > 0)) return { ok: false, error: 'Observed range must be greater than 0.' };
  const rangeM = fromDisplay('range', range, sys);
  if (rangeM > MAX_TRUING_RANGE_M) return { ok: false, error: `Observed range must be at most ${MAX_TRUING_RANGE_M} m.` };
  const drop = dropRaw === '' || dropRaw == null ? NaN : Number(dropRaw);
  if (!Number.isFinite(drop)) return { ok: false, error: 'Observed drop must be a number.' };
  const dropCm = dropUnit === 'moa'
    ? Math.tan((drop / 60) * Math.PI / 180) * rangeM * 100
    : fromDisplay('drop', drop, sys);
  return { ok: true, rangeM, dropCm };
}

/**
 * Error for an observation at or inside the zero range, where drop barely responds to
 * MV or BC (or responds the wrong way); empty when the range can be used.
 * @param {number} rangeM  observed range, metres
 * @param {object} req     the last simulation request
 * @param {'metric'|'imperial'} sys
 * @returns {string}
 */
function _truingRangeError(rangeM, req, sys) {
  if (!(rangeM <= req.zeroRangeMeters)) return '';
  return `Observed range must be beyond your zero range (${_fmtRange(req.zeroRangeMeters, sys)} ${unitLabel('range', sys)}).`;
}

/** Name for a trued copy, truncated so it always fits the custom-bullet name limit. */
function truedBulletName(originalName) {
  const base = String(originalName).replace(/ \(trued\)$/, '');
  return base.slice(0, CUSTOM_NAME_MAX - TRUED_SUFFIX.length) + TRUED_SUFFIX;
}

/** Custom-bullet form fields (strings) for a copy of `bullet` at the solved MV. */
function truedBulletFields(bullet, mvMps) {
  const base = String(bullet.shortName ?? bullet.name);
  return {
    name:                   truedBulletName(bullet.name),
    shortName:              base.slice(0, CUSTOM_SHORT_NAME_MAX - 1) + '*',
    bulletWeightGrains:     String(Math.round(bullet.bulletWeightGrams / G_PER_GRAIN * 100) / 100),
    ballisticCoefficientG1: String(bullet.ballisticCoefficient),
    ballisticCoefficientG7: bullet.ballisticCoefficientG7 == null ? '' : String(bullet.ballisticCoefficientG7),
    ballisticCoefficientG5: bullet.ballisticCoefficientG5 == null ? '' : String(bullet.ballisticCoefficientG5),
    bulletDiameterInches:   String(Math.round(bullet.bulletDiameterMm / MM_PER_INCH * 1000) / 1000),
    muzzleVelocityFps:      String(Math.round(mvMps / M_PER_FOOT * 10) / 10),
  };
}

// ── BC Truing (S24-4) ─────────────────────────────────────────────────────────

const TRUED_BC_SUFFIX = ' (trued-BC)';

/** Bullet-object field the engine reads as BC for a given drag model. */
function bcFieldFor(dragModel) {
  if (dragModel === 'G7') return 'ballisticCoefficientG7';
  if (dragModel === 'G5') return 'ballisticCoefficientG5';
  return 'ballisticCoefficient';
}

/** Name for a BC-trued copy, truncated so it always fits the custom-bullet name limit. */
function truedBcBulletName(originalName) {
  const base = String(originalName).replace(/ \(trued-BC\)$/, '');
  return base.slice(0, CUSTOM_NAME_MAX - TRUED_BC_SUFFIX.length) + TRUED_BC_SUFFIX;
}

/** Custom-bullet form fields for a copy of `bullet` with the solved BC in the active drag-model column. */
function truedBcBulletFields(bullet, bc, dragModel) {
  const fields = truedBulletFields(bullet, bullet.muzzleVelocityMps);
  const bcStr = String(Math.round(bc * 10000) / 10000);
  fields.name = truedBcBulletName(bullet.name);
  if (dragModel === 'G7') fields.ballisticCoefficientG7 = bcStr;
  else if (dragModel === 'G5') fields.ballisticCoefficientG5 = bcStr;
  else fields.ballisticCoefficientG1 = bcStr;
  return fields;
}

let _bc = null;            // { baseBullet, bc, dragModel }
let _bcGetContext = null;

function _updateTruingTargets(ctx) {
  const text = ctx ? `Active round: ${ctx.baseBullet.name}` : 'Select a round first';
  const mvEl = document.getElementById('mvTruingTarget');
  if (mvEl) mvEl.textContent = text;
  const bcEl = document.getElementById('bcTruingTarget');
  if (bcEl) bcEl.textContent = text;
}

/** Enable Solve only once a simulation (and bullet selection) exists. */
function refreshBcTruing() {
  const ctx = _bcGetContext ? _bcGetContext() : null;
  const btn = document.getElementById('solveBcBtn');
  if (btn) btn.disabled = !ctx;
  _updateTruingTargets(ctx);
}

/**
 * Wire the BC Truing card (mirrors initMvTruing).
 * @param {{ getContext: Function, solveTruedBC: Function,
 *           saveTrued: (baseBullet:object, bc:number, dragModel:string) => ({ok:boolean, name?:string, message?:string}) }} deps
 */
function initBcTruing({ getContext, solveTruedBC, saveTrued }) {
  _bc = null;
  _bcGetContext = getContext;
  const $ = id => document.getElementById(id);
  const setError = msg => { $('bcTruingError').textContent = msg; };
  $('applyBcBtn').disabled = true;
  refreshBcTruing();

  $('solveBcBtn')?.addEventListener('click', async () => {
    setError('');
    $('bcTruingResult').style.display = 'none';
    $('bcTruingApplyMsg').textContent = '';
    $('applyBcBtn').disabled = true;
    _bc = null;

    const parsed = validateTruingInput($('bcTruingRange').value, $('bcTruingDrop').value, $('bcTruingDropUnit').value, _toolsUnitSystem);
    if (!parsed.ok) { setError(parsed.error); return; }
    const ctx = getContext();
    if (!ctx) { setError('Select a bullet and run a simulation first.'); return; }
    const rangeError = _truingRangeError(parsed.rangeM, ctx.req, _toolsUnitSystem);
    if (rangeError) { setError(rangeError); return; }

    const solveBtn = $('solveBcBtn');
    solveBtn.disabled = true;
    solveBtn.setAttribute('aria-busy', 'true');
    let bc;
    try {
      const effBullet = applyMvSensitivity(ctx.bullet, ctx.req.mvSensMps, ctx.req.temperatureC);
      bc = await solveTruedBC({
        bullet: effBullet,
        req: ctx.req,
        rangeM: parsed.rangeM,
        observedDropCm: parsed.dropCm,
      });
    } catch (err) {
      setError(err?.message || 'Could not run the physics engine.');
      return;
    } finally {
      solveBtn.removeAttribute('aria-busy');
      refreshBcTruing();
    }
    if (bc === null) {
      setError('No ballistic coefficient reproduces that drop. Check range, drop and units.');
      return;
    }
    const dragModel = ctx.req.dragModel === 'G7' || ctx.req.dragModel === 'G5' ? ctx.req.dragModel : 'G1';
    const catalogBc = ctx.bullet[bcFieldFor(dragModel)];
    _bc = { baseBullet: ctx.baseBullet, bc, dragModel };
    $('bcTruingValue').textContent = `${dragModel} ${bc.toFixed(3)}`;
    if (catalogBc != null) {
      const deltaPct = Math.round((bc - catalogBc) / catalogBc * 1000) / 10;
      $('bcTruingCatalog').textContent = catalogBc.toFixed(3);
      $('bcTruingDelta').textContent = `${deltaPct > 0 ? '+' : ''}${deltaPct}%`;
    } else {
      $('bcTruingCatalog').textContent = '—';
      $('bcTruingDelta').textContent = '—';
    }
    $('bcTruingResult').style.display = '';
    $('applyBcBtn').disabled = false;
  });

  $('applyBcBtn')?.addEventListener('click', () => {
    if (!_bc) return;
    const res = saveTrued(_bc.baseBullet, _bc.bc, _bc.dragModel);
    $('bcTruingApplyMsg').textContent = res.ok ? `Saved “${res.name}”.` : (res.message ?? 'Could not save bullet.');
  });
}

let _truing = null; // { bullet, mvMps }

/**
 * Wire the MV Truing card.
 * @param {{ getContext: () => ({bullet:object, baseBullet:object, req:object}|null),
 *           solveTruedMV: Function,
 *           saveTrued: (baseBullet:object, mvMps:number) => ({ok:boolean, name?:string, message?:string}) }} deps
 */
function initMvTruing({ getContext, solveTruedMV, saveTrued }) {
  _truing = null;
  const $ = id => document.getElementById(id);
  const setError = msg => { $('truingError').textContent = msg; };
  if ($('mvTruingTarget')) _updateTruingTargets(getContext());

  $('truingCalc')?.addEventListener('click', async () => {
    setError('');
    $('truingResult').style.display = 'none';
    $('truingApplyMsg').textContent = '';
    _truing = null;

    const sys = _toolsUnitSystem;
    const parsed = validateTruingInput($('truingRange').value, $('truingDrop').value, $('truingDropUnit').value, sys);
    if (!parsed.ok) { setError(parsed.error); return; }
    const ctx = getContext();
    if (!ctx) { setError('Select a bullet and run a simulation first.'); return; }

    const rangeError = _truingRangeError(parsed.rangeM, ctx.req, sys);
    if (rangeError) { setError(rangeError); return; }

    const calcBtn = $('truingCalc');
    calcBtn.disabled = true;
    calcBtn.setAttribute('aria-busy', 'true');
    let mv;
    try {
      mv = await solveTruedMV({
        bullet: ctx.bullet,
        req: ctx.req,
        rangeM: parsed.rangeM,
        observedDropCm: parsed.dropCm,
      });
    } catch (err) {
      setError(err?.message || 'Could not run the physics engine.');
      return;
    } finally {
      calcBtn.disabled = false;
      calcBtn.removeAttribute('aria-busy');
    }
    if (mv === null) {
      setError('No muzzle velocity reproduces that drop. Check range, drop and units.');
      return;
    }
    if (mv > MAX_SOLVED_MV_MPS) { setError('Solved MV is out of range — check your inputs.'); return; }

    _truing = { baseBullet: ctx.baseBullet, mvMps: mv };
    const vUnit = unitLabel('velocity', sys);
    const mvDisp = Math.round(toDisplay('velocity', mv, sys) * 10) / 10;
    const delta = Math.round(toDisplay('velocity', mv - ctx.bullet.muzzleVelocityMps, sys) * 10) / 10;
    $('truingMV').textContent = `${mvDisp} ${vUnit}`;
    $('truingDelta').textContent = `${delta > 0 ? '+' : ''}${delta} ${vUnit} vs nominal`;
    $('truingResult').style.display = '';
  });

  $('truingApply')?.addEventListener('click', () => {
    const msg = $('truingApplyMsg');
    if (!_truing) return;
    const res = saveTrued(_truing.baseBullet, _truing.mvMps);
    msg.textContent = res.ok ? `Saved “${res.name}”.` : (res.message ?? 'Could not save bullet.');
  });
}

// ── FRHP Tool (S25-14) ────────────────────────────────────────────────────────
let _lastFrhpResults = null;
let _lastFrhpReq     = null;

/**
 * Format a range value as a rounded integer in display units.
 * @param {number} rangeM metres
 * @param {'metric'|'imperial'} sys
 * @returns {number} rounded display value
 */
function _fmtRange(rangeM, sys) {
  return Math.round(toDisplay('range', rangeM, sys));
}

/**
 * Initialise the FRHP card DOM and wire input listeners.
 * Re-renders whenever either input fires 'input' or 'change'.
 */
function initFrhpTool() {
  const targetEl = document.getElementById('frhpTargetCm');
  if (!targetEl) return;
  const dispEl = document.getElementById('frhpDispersionMoa');
  const detailsEl = document.getElementById('frhpTableDetails');

  // Set initial <details> open state: open on ≥ 901 px.
  if (detailsEl) {
    detailsEl.open = typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 901px)').matches
      : false;
  }

  const onUpdate = () => {
    if (_lastFrhpResults) renderFrhpTool(_lastFrhpResults, _lastFrhpReq, _toolsUnitSystem);
  };
  targetEl.addEventListener('input', onUpdate);
  targetEl.addEventListener('change', onUpdate);
  if (dispEl) {
    dispEl.addEventListener('input', onUpdate);
    dispEl.addEventListener('change', onUpdate);
  }
}

/**
 * Render the FRHP card using the current simulation results.
 * @param {object[]|null} results    simulation results array
 * @param {object}        req        last simulation request
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
function renderFrhpTool(results, req, unitSystem = 'metric') {
  const sys = normalizeUnitSystem(unitSystem);
  _toolsUnitSystem    = sys;
  _lastFrhpResults    = results;
  _lastFrhpReq        = req;

  const summaryEl      = document.getElementById('frhpSummary');
  if (!summaryEl) return;

  const tableEl        = document.getElementById('frhpTable');
  const compareDivEl   = document.getElementById('frhpCompare');
  const compareTableEl = document.getElementById('frhpCompareTable');
  const bulletSpanEl   = document.getElementById('frhpTableBullet');
  const errorEl        = document.getElementById('frhpError');
  const targetEl       = document.getElementById('frhpTargetCm');
  const dispEl         = document.getElementById('frhpDispersionMoa');

  // Helper: clear everything and show the empty state
  function showEmpty(msg) {
    while (summaryEl.firstChild) summaryEl.removeChild(summaryEl.firstChild);
    summaryEl.textContent = msg;
    if (tableEl) tableEl.textContent = '';
    if (compareDivEl) compareDivEl.hidden = true;
    if (compareTableEl) compareTableEl.textContent = '';
    if (bulletSpanEl) bulletSpanEl.textContent = '';
  }

  if (!results || !results.length || !results[0].points || !results[0].points.length) {
    showEmpty('Run a simulation to see hit probability.');
    return;
  }

  // Both inputs must be present for the card to function.
  if (!targetEl || !dispEl) {
    showEmpty('');
    return;
  }

  // ── Validate inputs ──────────────────────────────────────────────────────────
  const validation = validateFrhpInputs(targetEl.value, dispEl.value, sys);

  if (!validation.ok) {
    if (errorEl) errorEl.textContent = validation.error;
    if (validation.field === 'target') {
      targetEl.setAttribute('aria-invalid', 'true');
      dispEl.removeAttribute('aria-invalid');
    } else {
      dispEl.setAttribute('aria-invalid', 'true');
      targetEl.removeAttribute('aria-invalid');
    }
    showEmpty('');
    return;
  }

  if (errorEl) errorEl.textContent = '';
  targetEl.removeAttribute('aria-invalid');
  dispEl.removeAttribute('aria-invalid');

  // ── Read canonical values ────────────────────────────────────────────────────
  const cm  = readMetricInputValue(targetEl, 'vitalZone', sys);
  const moa = +dispEl.value;

  const rUnit = unitLabel('range', sys);
  const lastRangeM = r => r.points[r.points.length - 1].rangeMeters;

  // ── Summary: 95% and 50% crossover ranges ────────────────────────────────────
  while (summaryEl.firstChild) summaryEl.removeChild(summaryEl.firstChild);

  for (const [level, id] of [[95, 'frhpR95'], [50, 'frhpR50']]) {
    const R = frhpCrossoverRangeM(level, cm, moa);
    const last = lastRangeM(results[0]);
    const valText = R > last
      ? `> ${_fmtRange(last, sys)} ${rUnit}`
      : `${_fmtRange(R, sys)} ${rUnit}`;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'tool-label';
    labelSpan.textContent = `${level}% FRHP to`;

    const valueSpan = document.createElement('span');
    valueSpan.className = 'tool-value';
    valueSpan.id = id;
    valueSpan.textContent = valText;

    summaryEl.appendChild(labelSpan);
    summaryEl.appendChild(valueSpan);
  }

  // ── Multi-bullet comparison (§6) ────────────────────────────────────────────
  if (compareDivEl && compareTableEl) {
    if (results.length >= 2) {
      compareDivEl.hidden = false;
      compareTableEl.textContent = '';

      const thead = document.createElement('thead');
      const hRow  = document.createElement('tr');
      const th1   = document.createElement('th');
      const th2   = document.createElement('th');
      th1.textContent = 'Bullet';
      th2.textContent = `95% FRHP to (${rUnit})`;
      hRow.appendChild(th1);
      hRow.appendChild(th2);
      thead.appendChild(hRow);
      compareTableEl.appendChild(thead);

      const tbody = document.createElement('tbody');
      results.forEach((r, i) => {
        const R95  = frhpCrossoverRangeM(95, cm, moa);
        const last = lastRangeM(r);
        const cell2Text = R95 <= last
          ? String(_fmtRange(R95, sys))
          : `> ${_fmtRange(last, sys)}`;

        const row = document.createElement('tr');
        row.dataset.bulletIndex = String(i);

        const td1 = document.createElement('td');
        td1.textContent = r.bullet.name;

        const td2 = document.createElement('td');
        td2.textContent = cell2Text;

        row.appendChild(td1);
        row.appendChild(td2);
        tbody.appendChild(row);
      });
      compareTableEl.appendChild(tbody);
    } else {
      compareDivEl.hidden = true;
      compareTableEl.textContent = '';
    }
  }

  // ── Per-range table (§5) ─────────────────────────────────────────────────────
  if (tableEl) {
    // Set bullet name in <details> caption
    if (bulletSpanEl) bulletSpanEl.textContent = results[0].bullet.name;

    const zeroRangeM = Number.isFinite(req?.zeroRangeMeters) && req.zeroRangeMeters > 0
      ? req.zeroRangeMeters
      : (Number.isFinite(results[0].request?.zeroRangeMeters) && results[0].request?.zeroRangeMeters > 0
        ? results[0].request.zeroRangeMeters
        : NaN);

    const rows = buildFrhpRows(results[0].points, zeroRangeM, cm, moa);

    tableEl.textContent = '';

    // Header
    const thead = document.createElement('thead');
    const hRow  = document.createElement('tr');
    for (const label of [`Range (${rUnit})`, 'FRHP', 'Limit']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      hRow.appendChild(th);
    }
    thead.appendChild(hRow);
    tableEl.appendChild(thead);

    // Find limit rows
    let last95Idx = -1;
    let last50Idx = -1;
    rows.forEach((row, i) => {
      if (row.p >= 0.95) last95Idx = i;
      if (row.p >= 0.5)  last50Idx = i;
    });

    // Body
    const tbody = document.createElement('tbody');
    rows.forEach((row, i) => {
      const tr = document.createElement('tr');

      // Band class
      if (row.p >= 0.95) {
        tr.className = 'frhp-band-hi';
      } else if (row.p < 0.5) {
        tr.className = 'frhp-band-lo';
      } else {
        tr.className = 'frhp-band-mid';
      }

      // Range cell
      const tdRange = document.createElement('td');
      let rangeText = String(_fmtRange(row.rangeM, sys));
      if (row.isZero) rangeText += ' (zero)';
      tdRange.textContent = rangeText;

      // FRHP cell
      const tdFrhp = document.createElement('td');
      tdFrhp.textContent = (row.p * 100).toFixed(1) + '%';

      // Limit cell
      const tdLimit = document.createElement('td');
      const is95 = i === last95Idx;
      const is50 = i === last50Idx;
      if (is95 && is50) {
        tdLimit.textContent = '95% · 50%';
        tr.dataset.frhpLimit = '95 50';
      } else if (is95) {
        tdLimit.textContent = '95%';
        tr.dataset.frhpLimit = '95';
      } else if (is50) {
        tdLimit.textContent = '50%';
        tr.dataset.frhpLimit = '50';
      }

      tr.appendChild(tdRange);
      tr.appendChild(tdFrhp);
      tr.appendChild(tdLimit);
      tbody.appendChild(tr);
    });
    tableEl.appendChild(tbody);
  }
}

// ── Effective Range (S25-8) ───────────────────────────────────────────────────
let _lastEffRangeResults = null;
let _effSampleEnergy = null;
/**
 * Fine energy samples for the results on the card, one entry per result object, so
 * thresholds and units never re-simulate. An entry is dropped when its result leaves.
 */
const _effFine = new Map();

/** Cancel and release every entry whose result is no longer on the card. */
function _releaseSupersededSamples(results) {
  for (const [result, entry] of _effFine) {
    if (results?.includes(result)) continue;
    _effFine.delete(result);
    entry.controller.abort();
  }
}

/** The samples currently held (undefined while pending or failed). For tests. */
function _retainedEffectiveRangeSamples() {
  return [..._effFine.values()].map(entry => entry.samples);
}

/**
 * The fine energy samples for `result`, starting the calculation on first use.
 * The card repaints from current state when a reply for a still-wanted entry arrives.
 * @returns {{ state: 'pending'|'done'|'failed', samples?: Float64Array }}
 */
function _fineSamples(result) {
  let entry = _effFine.get(result);
  if (entry) return entry;
  const controller = new AbortController();
  entry = { state: 'pending', controller };
  _effFine.set(result, entry);
  new Promise(resolve => resolve(
    _effSampleEnergy(result.bullet, fineRequest(result.request), { signal: controller.signal }),
  )).then(
    samples => { Object.assign(entry, { state: 'done', samples }); },
    err => {
      if (err?.name !== 'AbortError') {
        entry.state = 'failed';
        console.warn('Effective range calculation failed:', err);
      } else if (_effFine.get(result) === entry) {
        // Cancelled while still wanted (worker torn down on page hide): the next paint retries.
        _effFine.delete(result);
      }
    },
  ).then(() => { if (_effFine.get(result) === entry) _paintEffectiveRange(); });
  return entry;
}

/**
 * Display strings for one `findEffectiveRange` outcome.
 * @param {boolean} isStored  true when only stored points were available, so the range is a lower bound
 */
function _effRangeText(outcome, sys, isStored) {
  if (outcome.status === 'nodata') return { range: 'No data', energy: '—' };
  const energy = `${floorDisplayEnergy(outcome.energyJ, sys)} ${unitLabel('energy', sys)}`;
  if (outcome.status === 'muzzle') return { range: 'Below threshold at muzzle', energy };
  const range = `${floorDisplayRange(outcome.rangeM, sys, outcome.status === 'beyond')} ${unitLabel('range', sys)}`;
  let prefix = outcome.status === 'crossed' ? '' : '> ';
  if (isStored) prefix = '≥ ';
  return { range: `${prefix}${range}`, energy };
}

/** Range and energy text for one result. */
function _effRangeRow(result, ftLb, sys) {
  // Imported results carry no request, so they cannot be re-simulated.
  if (!result.request || !_effSampleEnergy) {
    return _effRangeText(findEffectiveRange(result.points, ftLb), sys, true);
  }
  const fine = _fineSamples(result);
  if (fine.state === 'pending') return { range: 'Calculating…', energy: '—' };
  if (fine.state === 'failed') return { range: 'Could not calculate', energy: '—' };
  const outcome = findEffectiveRange(fine.samples, ftLb, {
    maxRangeM: result.request.maxRangeMeters,
    rounding:  ENGINE_ROUNDING,
  });
  return _effRangeText(outcome, sys, false);
}

function _textElement(tag, text, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/** One table row; every cell is set through textContent (bullet names are user-controlled). */
function _tableRow(cellTag, texts) {
  const tr = document.createElement('tr');
  tr.append(...texts.map(text => _textElement(cellTag, text)));
  return tr;
}

/** Draw the card from the cached results, the threshold input and the active unit system. */
function _paintEffectiveRange() {
  const output = document.getElementById('effRangeResults');
  if (!output) return;
  const sys     = _toolsUnitSystem;
  const input   = document.getElementById('effRangeThreshold');
  const ftLb    = Number(input.value);
  const isValid = isValidThreshold(ftLb);

  input.setAttribute('aria-invalid', String(!isValid));
  document.getElementById('effRangeError').textContent =
    isValid ? '' : 'Energy threshold must be between 100 and 5000 ft-lbf.';
  document.getElementById('effRangeThresholdJ').textContent = isValid && sys === 'metric'
    ? `Threshold: ${floorDisplayEnergy(ftLb * J_PER_FTLB, sys)} J`
    : '';

  output.replaceChildren();
  if (!isValid) return;
  if (!_lastEffRangeResults?.length) {
    output.textContent = 'Run a simulation to see effective range.';
    return;
  }

  const rows = _lastEffRangeResults.map(r => ({ name: r.bullet.name, ..._effRangeRow(r, ftLb, sys) }));

  if (rows.length === 1) {
    output.append(
      _textElement('span', 'Effective range', 'tool-label'),
      _textElement('span', rows[0].range, 'tool-value'),
      _textElement('span', 'Energy there', 'tool-label'),
      _textElement('span', rows[0].energy, 'tool-value'),
    );
    return;
  }

  const table = document.createElement('table');
  table.className = 'effrange-table';
  const thead = table.createTHead();
  thead.append(_tableRow('th', ['Bullet', 'Range', 'Energy']));
  table.createTBody().append(...rows.map(row => _tableRow('td', [row.name, row.range, row.energy])));
  output.append(table);
}

/**
 * The card is usable before this lazy chunk wires it, so its two controls may disagree.
 * Make them agree without discarding what the user did. Between a picked preset and a
 * typed threshold the higher one wins, so the range is never overstated for either.
 */
function _reconcileEffectiveRangeControls(input, preset) {
  const isTyped  = input.value !== input.defaultValue;
  const isPicked = !preset.selectedOptions[0].defaultSelected;
  if (isPicked && Object.hasOwn(GAME_PRESETS, preset.value)
      && (!isTyped || Number(input.value) < GAME_PRESETS[preset.value])) {
    input.value = String(GAME_PRESETS[preset.value]);
  } else if (isTyped) {
    preset.value = Object.keys(GAME_PRESETS).find(key => GAME_PRESETS[key] === Number(input.value)) ?? '';
  }
}

/**
 * Wire the Effective Range card: a preset fills the threshold; editing the threshold clears the preset.
 * The first paint comes from `setToolsUnitSystem`.
 * @param {Function|null} [sampleEnergy]  the physics worker:
 *   `(bullet, request, { signal }) => Promise<Float64Array>` of [rangeMeters, energyJoules] pairs
 */
function initEffectiveRangeTool(sampleEnergy = null) {
  _effSampleEnergy = sampleEnergy;
  const input = document.getElementById('effRangeThreshold');
  if (!input) return;
  const preset = document.getElementById('effRangePreset');
  preset.addEventListener('change', () => {
    if (!Object.hasOwn(GAME_PRESETS, preset.value)) return;
    input.value = String(GAME_PRESETS[preset.value]);
    _paintEffectiveRange();
  });
  input.addEventListener('input', () => {
    preset.value = '';
    _paintEffectiveRange();
  });
  _reconcileEffectiveRangeControls(input, preset);
}

/**
 * Render the Effective Range card for the latest simulation (or imported) results.
 * @param {object[]|null} results
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
function renderEffectiveRangeTool(results, unitSystem = 'metric') {
  _lastEffRangeResults = results;
  _releaseSupersededSamples(results);
  setToolsUnitSystem(unitSystem);
}

// A page restored from the back/forward cache repaints, retrying anything its teardown cancelled.
window.addEventListener('pageshow', () => _paintEffectiveRange());

/** Return every module-level tool card setting to its load-time value. For tests. */
function _resetToolsState() {
  _releaseSupersededSamples(null);
  _dopeDistances = [...DEFAULT_DOPE_DISTANCES];
  _lastDopeResults = null;
  _toolsUnitSystem = 'metric';
  _bcSolveFn = null;
  _lastMpbrResults = null;
  _bc = null;
  _bcGetContext = null;
  _truing = null;
  _lastFrhpResults = null;
  _lastFrhpReq = null;
  _lastEffRangeResults = null;
  _effSampleEnergy = null;
}

export {
  _resetToolsState,
  initEffectiveRangeTool, renderEffectiveRangeTool, _retainedEffectiveRangeSamples,
  validateTruingInput, truedBulletName, truedBulletFields, initMvTruing,
  truedBcBulletName, truedBcBulletFields, initBcTruing, refreshBcTruing,
  initFrhpTool, renderFrhpTool,
};
export { calcMoaMrad, convertUnit, initTools, CONVERSIONS, interpolateAt, initDopeCard, renderDopeCard, initBcSolver, calcMpbr, initMpbrTool, renderMpbrTool, setToolsUnitSystem };
export { initRangeCard, renderRangeCard } from './range-card.js';
