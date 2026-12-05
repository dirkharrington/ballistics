import { escapeHtml, formatNumber, computeAdjustments } from './prefs.js';
import { colorFor } from './charts.js';
import { normalizeUnitSystem, toDisplay, unitLabel } from './units.js';
import { resultSpeedOfSound, formatMach } from './mach.js';
import { isElevationTrusted, isWindTrusted, formatUnverified } from './provenance.js';

export const TABLE_CHUNK_THRESHOLD = 500;
export const TABLE_CHUNK_SIZE      = 250;

/** Adjustments of a row that has no angle to show; NaN sorts last. */
const NO_ADJUSTMENT = Object.freeze({ moa: NaN, mrad: NaN });

/** Sort keys. A withheld value sorts last (drop) or by size only (wind of unknown direction). */
export const SORTABLE_COLUMNS = Object.freeze({
  range:     (p, _adj) => p.rangeMeters,
  drop:      (p, _adj, trust) => (trust?.elevation === false ? NaN : p.dropCm),
  velocity:  (p, _adj) => p.velocityMps,
  energy:    (p, _adj) => p.energyJoules,
  windDrift: (p, _adj, trust) => (trust?.wind === false ? Math.abs(p.windDriftCm) : p.windDriftCm),
  time:      (p, _adj) => p.timeOfFlightSec,
  moa:       (_p, adj) => adj.moa,
  mrad:      (_p, adj) => adj.mrad,
});

// ── Module state ──────────────────────────────────────────────────────────────

let sortColumn       = null;
let sortDirection    = 'asc';
let tableResults     = null;
let _tableDirty      = false;
let _cachedTableRows = null;
let _tableChunkRafId = null;
let _tableUnitSystem = 'metric';

/** Cancel any pending chunked table append animation frame. */
export function _cancelTableChunkRaf() {
  if (_tableChunkRafId !== null) {
    cancelAnimationFrame(_tableChunkRafId);
    _tableChunkRafId = null;
  }
}

function _updateTableHeaders(unitSystem) {
  document.querySelectorAll('#dataTable thead [data-unit-kind]').forEach(el => {
    el.textContent = unitLabel(el.dataset.unitKind, unitSystem);
  });
}

/** `+` before positive values; a dash when there is no angle (NaN). */
function _signedAngle(value) {
  if (Number.isNaN(value)) return '–';
  return `${value > 0 ? '+' : ''}${value}`;
}

function _formatTableRow({ p, adj, trust, color, escapedName, sos }, showSpinDrift, showCoriolis, showEotvos, unitSystem, dUnit, drUnit) {
  const rangeVal = toDisplay('range', p.rangeMeters, unitSystem);
  const dropVal  = toDisplay('drop', p.dropCm, unitSystem);
  const velVal   = toDisplay('velocity', p.velocityMps, unitSystem);
  const enVal    = toDisplay('energy', p.energyJoules, unitSystem);
  const windVal  = toDisplay('drift', p.windDriftCm, unitSystem);
  const spinVal  = toDisplay('drift', p.spinDriftCm ?? 0, unitSystem);
  const corVal   = toDisplay('drift', p.coriolisDeflectionCm ?? 0, unitSystem);
  const eotVal   = toDisplay('drop', p.coriolisVerticalCm ?? 0, unitSystem);
  const dropText = trust.elevation ? `${dropVal > 0 ? '+' : ''}${dropVal} ${dUnit}` : '–';
  const windText = trust.wind ? `${windVal > 0 ? '+' : ''}${windVal}` : formatUnverified(windVal);
  return `
        <tr>
          <td><span class="bullet-tag" style="background:${color}"></span>${escapedName}</td>
          <td>${rangeVal}</td>
          <td>${dropText}</td>
          <td>${formatNumber(velVal)}</td>
          <td>${formatNumber(enVal)}</td>
          <td>${windText} ${drUnit}</td>
          <td>${p.timeOfFlightSec}s</td>
          <td>${_signedAngle(adj.moa)}</td>
          <td>${_signedAngle(adj.mrad)}</td>
          <td>${formatMach(p.velocityMps, sos)}</td>
          ${showSpinDrift ? `<td>${spinVal.toFixed(1)} ${drUnit}</td>` : ''}
          ${showCoriolis ? `<td>${corVal >= 0 ? '+' : ''}${corVal.toFixed(1)} ${drUnit}</td>` : ''}
          ${showEotvos ? `<td>${eotVal >= 0 ? '+' : ''}${eotVal.toFixed(1)} ${dUnit}</td>` : ''}
        </tr>`;
}

/** Render the trajectory data table (chunked via rAF when rows exceed TABLE_CHUNK_THRESHOLD). */
export function renderTable(results, unitSystem = _tableUnitSystem) {
  _cancelTableChunkRaf();
  const sys = normalizeUnitSystem(unitSystem);
  _tableUnitSystem = sys;
  _updateTableHeaders(sys);
  const tbody = document.getElementById('tableBody');

  const showSpinDrift = results.some(r => r.points.some(p => p.spinDriftCm > 0));
  const spinDriftHeader = document.getElementById('spinDriftColHeader');
  /* istanbul ignore else -- #spinDriftColHeader is always present in the app shell */
  if (spinDriftHeader) spinDriftHeader.style.display = showSpinDrift ? '' : 'none';

  const showCoriolis = results.some(r => r.points.some(p => p.coriolisDeflectionCm !== undefined && p.coriolisDeflectionCm !== 0));
  const coriolisHeader = document.getElementById('coriolisColHeader');
  /* istanbul ignore else -- #coriolisColHeader is always present in the app shell */
  if (coriolisHeader) coriolisHeader.style.display = showCoriolis ? '' : 'none';

  const showEotvos = results.some(r => r.points.some(p => p.coriolisVerticalCm !== undefined));
  const eotvosHeader = document.getElementById('eotvosColHeader');
  /* istanbul ignore else -- #eotvosColHeader is always present in the app shell */
  if (eotvosHeader) eotvosHeader.style.display = showEotvos ? '' : 'none';

  // PERF-22: cache precomputed row objects across sort clicks for the same results
  if (results !== tableResults || _cachedTableRows === null) {
    tableResults = results;
    _cachedTableRows = [];
    results.forEach(r => {
      const color       = colorFor(r.bullet);
      const escapedName = escapeHtml(r.bullet.name);
      const sos         = resultSpeedOfSound(r);
      const trust       = { elevation: isElevationTrusted(r), wind: isWindTrusted(r) };
      r.points.forEach(p => {
        const adj = trust.elevation && p.rangeMeters !== 0
          ? computeAdjustments(p.dropCm, p.rangeMeters)
          : NO_ADJUSTMENT;
        _cachedTableRows.push({ r, p, adj, trust, color, escapedName, sos });
      });
    });
  }

  const rows = sortColumn !== null ? [..._cachedTableRows] : _cachedTableRows;

  if (sortColumn !== null) {
    const getValue = SORTABLE_COLUMNS[sortColumn];
    const dir = sortDirection === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const va = getValue(a.p, a.adj, a.trust);
      const vb = getValue(b.p, b.adj, b.trust);
      const aFin = Number.isFinite(va);
      const bFin = Number.isFinite(vb);
      if (!aFin && !bFin) return 0;
      if (!aFin) return 1;
      if (!bFin) return -1;
      return dir * (va - vb);
    });
  }

  const dUnit  = unitLabel('drop', sys);
  const drUnit = unitLabel('drift', sys);

  if (rows.length <= TABLE_CHUNK_THRESHOLD) {
    tbody.innerHTML = rows.map(row => _formatTableRow(row, showSpinDrift, showCoriolis, showEotvos, sys, dUnit, drUnit)).join('');
  } else {
    // PERF-22: render first chunk synchronously and stream remaining rows via rAF
    let offset = TABLE_CHUNK_SIZE;
    tbody.innerHTML = rows.slice(0, offset).map(row => _formatTableRow(row, showSpinDrift, showCoriolis, showEotvos, sys, dUnit, drUnit)).join('');
    const appendChunk = () => {
      _tableChunkRafId = null;
      const end = Math.min(offset + TABLE_CHUNK_SIZE, rows.length);
      const chunk = [];
      for (let i = offset; i < end; i++) {
        chunk.push(_formatTableRow(rows[i], showSpinDrift, showCoriolis, showEotvos, sys, dUnit, drUnit));
      }
      tbody.insertAdjacentHTML('beforeend', chunk.join(''));
      offset = end;
      if (offset < rows.length) {
        _tableChunkRafId = requestAnimationFrame(appendChunk);
      }
    };
    _tableChunkRafId = requestAnimationFrame(appendChunk);
  }
  updateSortIndicators();
}

/** Toggle or select a sort column and re-render the table. */
export function onSortHeaderClick(key) {
  if (tableResults === null || !(key in SORTABLE_COLUMNS)) return;
  if (sortColumn === key) {
    sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
  } else {
    sortColumn = key;
    sortDirection = 'asc';
  }
  renderTable(tableResults, _tableUnitSystem);
}

/** Sync aria-sort attributes and ▲/▼ sort indicators across table header cells. */
export function updateSortIndicators() {
  document.querySelectorAll('#dataTable thead th[data-sort-key]').forEach(th => {
    const key = th.dataset.sortKey;
    const indicator = th.querySelector('.sort-indicator');
    if (key === sortColumn) {
      th.setAttribute('aria-sort', sortDirection === 'asc' ? 'ascending' : 'descending');
      /* istanbul ignore else -- sort-indicator is always present when data-sort-key is set */
      if (indicator) indicator.textContent = sortDirection === 'asc' ? '▲' : '▼';
    } else {
      th.removeAttribute('aria-sort');
      /* istanbul ignore else -- sort-indicator is always present when data-sort-key is set */
      if (indicator) indicator.textContent = '';
    }
  });
}

/** Return the active sort column and direction. */
export function _getSortState() {
  return { column: sortColumn, direction: sortDirection };
}

/** Record new pending results after renderCharts and mark table dirty until Data tab activates. */
export function setTablePendingResults(results, unitSystem = _tableUnitSystem) {
  sortColumn = null;
  sortDirection = 'asc';
  tableResults = results;
  _cachedTableRows = null;
  _tableUnitSystem = normalizeUnitSystem(unitSystem);
  _tableDirty = true;
}

/** Render the table if dirty and results are available; returns true if rendered. */
export function flushTableIfDirty() {
  if (_tableDirty && tableResults) {
    _tableDirty = false;
    renderTable(tableResults, _tableUnitSystem);
    return true;
  }
  return false;
}

/** Clear dirty flag (e.g. when #dataPanel is already active). */
export function clearTableDirty() {
  _tableDirty = false;
}

/** Return the latest results stored for the table / DOPE deferral. */
export function getTableResults() {
  return tableResults;
}

/** Reset table sort, cached rows, dirty flag, and any pending chunk rAF. */
export function _resetTableState() {
  _cancelTableChunkRaf();
  sortColumn = null;
  sortDirection = 'asc';
  tableResults = null;
  _tableDirty = false;
  _cachedTableRows = null;
  _tableUnitSystem = 'metric';
}
