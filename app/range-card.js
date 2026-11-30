// ── Printable step-interval range card (S25-12) ──────────────────────────────
// Bullet names are untrusted (shared links, imported JSON): every node is built
// with createElement/textContent.

import { normalizeUnitSystem, toDisplay, unitLabel } from './units.js';
import { computeAdjustments } from './prefs.js';

/** Class set on <html> while a range-card print is in progress. */
export const RANGE_CARD_PRINT_CLASS = 'print-range-card';

const NO_VALUE = '–';
const CELL_KEYS = ['drop', 'elevMoa', 'wind', 'windMoa', 'velocity', 'energy'];
const COLUMN_COUNT = CELL_KEYS.length + 1;
const DRAG_SUFFIXES = new Map([
  ['G1', ' · G1'],
  ['G5', ' · G5'],
  ['G7', ' · G7'],
  ['custom', ' · CUSTOM'],
]);

let _printRequested = false;

// ── Formatting ───────────────────────────────────────────────────────────────

function _fmt1(v) {
  if (!Number.isFinite(v)) return NO_VALUE;
  const r = Math.round(v * 10) / 10 + 0; // +0 normalises -0
  return (r > 0 ? '+' : '') + r.toFixed(1);
}

function _fmtInt(v) {
  return Number.isFinite(v) ? String(Math.round(v)) : NO_VALUE;
}

function _hasCap(maxRangeMeters) {
  return Number.isFinite(maxRangeMeters) && maxRangeMeters > 0;
}

/** @returns {string[]} the 7 column header labels for `unitSystem`. */
export function rangeCardHeaders(unitSystem) {
  const u = kind => unitLabel(kind, unitSystem);
  return [
    `Range (${u('range')})`,
    `Drop (${u('drop')})`,
    'MOA↑',
    `Wind (${u('drift')})`,
    'Wind MOA',
    `Vel (${u('velocity')})`,
    `Energy (${u('energy')})`,
  ];
}

/**
 * @param {object[]} points           TrajectoryPoint objects (not a packed buffer)
 * @param {number}   [maxRangeMeters] rows with rangeMeters > maxRangeMeters + 0.5 are dropped; non-finite or ≤ 0 means no cap
 * @param {'metric'|'imperial'} [unitSystem='metric']
 * @returns {object[]} rows of display-ready strings, plus the canonical `rangeM`
 */
export function buildRangeCardRows(points, maxRangeMeters, unitSystem = 'metric') {
  const disp = (kind, v) => toDisplay(kind, v, unitSystem);
  return points
    .filter(p => Number.isFinite(p.rangeMeters))
    .filter(p => !_hasCap(maxRangeMeters) || p.rangeMeters <= maxRangeMeters + 0.5)
    .map(p => ({
      rangeM:   p.rangeMeters,
      range:    _fmtInt(disp('range', p.rangeMeters)),
      drop:     _fmt1(disp('drop', p.dropCm)),
      elevMoa:  p.rangeMeters > 0 && Number.isFinite(p.dropCm)
        ? _fmt1(computeAdjustments(p.dropCm, p.rangeMeters).moa) : NO_VALUE,
      wind:     _fmt1(disp('drift', p.windDriftCm)),
      windMoa:  p.rangeMeters > 0 && Number.isFinite(p.windDriftCm)
        ? _fmt1(Math.atan2(p.windDriftCm / 100, p.rangeMeters) * (180 / Math.PI) * 60) : NO_VALUE,
      velocity: _fmtInt(disp('velocity', p.velocityMps)),
      energy:   _fmtInt(disp('energy', p.energyJoules)),
    }));
}

/** @returns {string} the conditions line, or '' when the request lacks required fields. */
export function formatRangeCardConditions(req, unitSystem = 'metric') {
  if (!req || typeof req !== 'object') return '';
  const { zeroRangeMeters, windSpeedKph, temperatureC, altitudeMeters } = req;
  if (![zeroRangeMeters, windSpeedKph, temperatureC, altitudeMeters].every(Number.isFinite)) return '';
  const fmt = (kind, v) => `${Math.round(toDisplay(kind, v, unitSystem))} ${unitLabel(kind, unitSystem)}`;
  const dir = Math.round(req.windDirectionDeg ?? 90);
  return [
    `Zero ${fmt('range', zeroRangeMeters)}`,
    `Wind ${fmt('windSpeed', windSpeedKph)} from ${dir}°`,
    fmt('temp', temperatureC),
    `Alt ${fmt('altitude', altitudeMeters)}`,
  ].join(' · ');
}

// ── DOM ──────────────────────────────────────────────────────────────────────

function _cell(tag, text, scope) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (scope) el.setAttribute('scope', scope);
  return el;
}

function _row(cells) {
  const tr = document.createElement('tr');
  tr.append(...cells);
  return tr;
}

function _fullWidthRow(className, tag, text, scope) {
  const cell = _cell(tag, text, scope);
  cell.colSpan = COLUMN_COUNT;
  const tr = _row([cell]);
  tr.className = className;
  return tr;
}

function _buildSection(result, index, maxM, sys) {
  const tbody = document.createElement('tbody');
  tbody.className = 'range-card-section';
  tbody.dataset.bulletIndex = String(index);

  const name = result.bullet.name + (DRAG_SUFFIXES.get(result.dragModel) ?? '');
  tbody.appendChild(_fullWidthRow('range-card-bullet-row', 'th', name, 'rowgroup'));

  const rows = buildRangeCardRows(result.points ?? [], maxM, sys);
  for (const row of rows) {
    tbody.appendChild(_row([
      _cell('th', row.range, 'row'),
      ...CELL_KEYS.map(key => _cell('td', row[key])),
    ]));
  }

  const last = rows[rows.length - 1];
  if (!last) {
    tbody.appendChild(_fullWidthRow('range-card-note-row', 'td', 'No trajectory data.'));
  } else if (_hasCap(maxM) && last.rangeM < maxM - 0.5) {
    const note = `Trajectory ends at ${last.range} ${unitLabel('range', sys)}.`;
    tbody.appendChild(_fullWidthRow('range-card-note-row', 'td', note));
  }
  return tbody;
}

/**
 * Wire #rangeCardPrintBtn and the window beforeprint/afterprint listeners. Call once.
 * The print class is applied only for a print that this button requested, so
 * Print DOPE and Ctrl/Cmd+P keep printing the DOPE card.
 */
export function initRangeCard() {
  const printBtn = document.getElementById('rangeCardPrintBtn');
  if (!printBtn) return;
  const root = document.documentElement;
  printBtn.addEventListener('click', () => {
    _printRequested = true;
    root.classList.add(RANGE_CARD_PRINT_CLASS);
    window.print();
  });
  window.addEventListener('beforeprint', () => {
    root.classList.toggle(RANGE_CARD_PRINT_CLASS, _printRequested);
    _printRequested = false;
  });
  window.addEventListener('afterprint', () => {
    root.classList.remove(RANGE_CARD_PRINT_CLASS);
  });
}

/**
 * Render (or re-render) #rangeCardTable from the latest results.
 * @param {object[]|null} results
 * @param {object|null}   req        last simulation request; may be {} after a JSON import
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
export function renderRangeCard(results, req, unitSystem = 'metric') {
  const sys        = normalizeUnitSystem(unitSystem);
  const table      = document.getElementById('rangeCardTable');
  const empty      = document.getElementById('rangeCardEmpty');
  const conditions = document.getElementById('rangeCardConditions');
  const printBtn   = document.getElementById('rangeCardPrintBtn');
  if (!table || !empty || !conditions || !printBtn) return;

  if (!Array.isArray(results) || !results.some(r => r.points?.length)) {
    table.replaceChildren();
    empty.hidden = false;
    conditions.textContent = '';
    conditions.hidden = true;
    printBtn.disabled = true;
    return;
  }

  const effReq = (req && Number.isFinite(req.zeroRangeMeters)) ? req : (results[0].request ?? null);
  const maxM   = effReq?.maxRangeMeters;

  const fragment = document.createDocumentFragment();
  const thead = document.createElement('thead');
  thead.appendChild(_row(rangeCardHeaders(sys).map(label => _cell('th', label, 'col'))));
  fragment.appendChild(thead);
  results.forEach((result, i) => fragment.appendChild(_buildSection(result, i, maxM, sys)));
  table.replaceChildren(fragment);

  empty.hidden = true;
  const line = formatRangeCardConditions(effReq, sys);
  conditions.textContent = line;
  conditions.hidden = line === '';
  printBtn.disabled = false;
}
