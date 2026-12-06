// ── Printable step-interval range card (S25-12) ──────────────────────────────
// Bullet names are untrusted (shared links, imported JSON): every node is built
// with createElement/textContent.

import { normalizeUnitSystem, toDisplay, unitLabel } from './units.js';
import { computeAdjustments } from './prefs.js';
import { isElevationTrusted, isWindTrusted } from './provenance.js';

/** Class set on <html> while a range-card print is in progress. */
export const RANGE_CARD_PRINT_CLASS = 'print-range-card';

const NO_VALUE = '–';
const RAD_TO_MOA = (180 / Math.PI) * 60;
const CARD_TITLE = 'RANGE CARD';
const CELL_KEYS = ['drop', 'elevMoa', 'wind', 'windMoa', 'velocity', 'energy'];
const COLUMN_COUNT = CELL_KEYS.length + 1;
// A printed A5 page holds one more data row than this. A longer section is cut
// every ROWS_PER_PRINT_PAGE rows, each cut starting a page under the bullet's name.
const ROWS_PER_PRINT_PAGE = 40;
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

/** Size only, for wind whose direction is unverified. */
function _fmtAbs(v) {
  if (!Number.isFinite(v)) return NO_VALUE;
  const r = Math.round(Math.abs(v) * 10) / 10;
  return (r === 0 ? '' : '±') + r.toFixed(1);
}

function _fmtInt(v) {
  return Number.isFinite(v) ? String(Math.round(v)) : NO_VALUE;
}

function _hasCap(maxRangeMeters) {
  return Number.isFinite(maxRangeMeters) && maxRangeMeters > 0;
}

function _hasZero(req) {
  return req != null && typeof req === 'object'
    && Number.isFinite(req.zeroRangeMeters) && req.zeroRangeMeters > 0;
}

/** @returns {string[]} the 7 column header labels for `unitSystem`. */
export function rangeCardHeaders(unitSystem) {
  const u = kind => unitLabel(kind, unitSystem);
  return [
    `Range (${u('range')})`,
    `Drop (${u('drop')})`,
    'MOA↑',
    `Drift (${u('drift')})`,
    'Drift MOA',
    `Vel (${u('velocity')})`,
    `Energy (${u('energy')})`,
  ];
}

/**
 * @param {object[]} points           TrajectoryPoint objects (not a packed buffer)
 * @param {number}   [maxRangeMeters] rows with rangeMeters > maxRangeMeters + 0.5 are dropped; non-finite or ≤ 0 means no cap
 * @param {'metric'|'imperial'} [unitSystem='metric']
 * @param {{ elevation?: string, wind?: string }} [provenance] result.provenance of an imported
 *        result; absent = trusted. Anything else is judged by provenance.js, which fails closed.
 * @returns {object[]} rows of display-ready strings, plus the canonical `rangeM`
 */
export function buildRangeCardRows(points, maxRangeMeters, unitSystem = 'metric', provenance = undefined) {
  const disp = (kind, v) => toDisplay(kind, v, unitSystem);
  const hideElevation = !isElevationTrusted({ provenance });
  const fmtWind = isWindTrusted({ provenance }) ? _fmt1 : _fmtAbs;
  const hasCap = _hasCap(maxRangeMeters);
  const rows = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Number.isFinite(p.rangeMeters)) continue;
    if (hasCap && p.rangeMeters > maxRangeMeters + 0.5) continue;
    rows.push({
      rangeM:   p.rangeMeters,
      range:    _fmtInt(disp('range', p.rangeMeters)),
      drop:     hideElevation ? NO_VALUE : _fmt1(disp('drop', p.dropCm)),
      elevMoa:  !hideElevation && p.rangeMeters > 0 && Number.isFinite(p.dropCm)
        ? _fmt1(computeAdjustments(p.dropCm, p.rangeMeters).moa) : NO_VALUE,
      wind:     fmtWind(disp('drift', p.windDriftCm)),
      windMoa:  p.rangeMeters > 0 && Number.isFinite(p.windDriftCm)
        ? fmtWind(Math.atan2(p.windDriftCm / 100, p.rangeMeters) * RAD_TO_MOA) : NO_VALUE,
      velocity: _fmtInt(disp('velocity', p.velocityMps)),
      energy:   _fmtInt(disp('energy', p.energyJoules)),
    });
  }
  return rows;
}

/** @returns {string} the conditions line, or '' when the request lacks required fields. */
export function formatRangeCardConditions(req, unitSystem = 'metric') {
  if (!req || typeof req !== 'object') return '';
  const { zeroRangeMeters, windSpeedKph, temperatureC, altitudeMeters } = req;
  if (![zeroRangeMeters, windSpeedKph, temperatureC, altitudeMeters].every(Number.isFinite)) return '';
  const { sightHeightMm, shootingAngleDegrees } = req;
  if (![sightHeightMm, shootingAngleDegrees].every(v => v == null || Number.isFinite(v))) return '';
  const fmt = (kind, v) => `${Math.round(toDisplay(kind, v, unitSystem))} ${unitLabel(kind, unitSystem)}`;
  // Not rounded to a whole unit: toDisplay already gives 0.01 in.
  const sight = toDisplay('sightHeight', sightHeightMm ?? 38.1, unitSystem);
  const angle = Math.round(shootingAngleDegrees ?? 0) + 0; // + 0 avoids -0
  const dir = Math.round(req.windDirectionDeg ?? 90);
  return [
    `Zero ${fmt('range', zeroRangeMeters)}`,
    `Sight ${sight} ${unitLabel('sightHeight', unitSystem)}`,
    `Angle ${angle}°`,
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

function _buildSection(result, index, sys) {
  // Each bullet is cut at its own max range, as in the charts: a hand-edited or
  // merged import can hold results with different ones.
  const maxM = result.request?.maxRangeMeters ?? result.maxRangeMeters;
  const tbody = document.createElement('tbody');
  tbody.className = 'range-card-section';
  tbody.dataset.bulletIndex = String(index);

  const name = result.bullet.name + (DRAG_SUFFIXES.get(result.dragModel) ?? '');
  tbody.appendChild(_fullWidthRow('range-card-bullet-row', 'th', name, 'rowgroup'));

  const rawPoints = result.points ?? [];
  const rows = buildRangeCardRows(rawPoints, maxM, sys, result.provenance);
  rows.forEach((row, i) => {
    // A lone last row is never cut off: it still fits on the page before it.
    if (i > 0 && i % ROWS_PER_PRINT_PAGE === 0 && i < rows.length - 1) {
      tbody.classList.add('range-card-section--long');
      tbody.appendChild(_fullWidthRow(
        'range-card-print-only range-card-continued-row', 'td', `${name} (continued)`));
    }
    tbody.appendChild(_row([
      _cell('th', row.range, 'row'),
      ...CELL_KEYS.map(key => _cell('td', row[key])),
    ]));
  });

  const last = rows[rows.length - 1];
  if (!last) {
    tbody.appendChild(_fullWidthRow('range-card-note-row', 'td', 'No trajectory data.'));
  } else if (_hasCap(maxM) && rawPoints[rawPoints.length - 1].rangeMeters < maxM - 0.5) {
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
 * @param {object|null}   _req       never read: after a JSON import it is the previous run's
 *                                   request. Conditions come only from results[0].request.
 * @param {'metric'|'imperial'} [unitSystem='metric']
 */
export function renderRangeCard(results, _req, unitSystem = 'metric') {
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

  // Only the request these rows were computed from. An imported result has none.
  const { request } = results[0];
  const line = formatRangeCardConditions(_hasZero(request) ? request : null, sys);

  const fragment = document.createDocumentFragment();
  const thead = document.createElement('thead');
  // Print only: inside <thead> so the title and conditions repeat on every page.
  const printTitle = [CARD_TITLE, line].filter(Boolean).join(' · ');
  thead.append(
    _fullWidthRow('range-card-print-only', 'td', printTitle),
    _row(rangeCardHeaders(sys).map(label => _cell('th', label, 'col'))),
  );
  fragment.appendChild(thead);
  results.forEach((result, i) => fragment.appendChild(_buildSection(result, i, sys)));
  table.replaceChildren(fragment);

  empty.hidden = true;
  conditions.textContent = line;
  conditions.hidden = line === '';
  printBtn.disabled = false;
}
