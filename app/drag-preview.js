// S25-13: Cd vs Mach preview for a custom bullet drag table.
// Loaded on demand by ballistics.js. The table comes from an untrusted CSV or
// from localStorage, so it is re-validated here and only ever written to the DOM
// as text.
import { _loadChart, CHART_LOAD_ERROR_MSG, axisStyle, followChartTheme } from './charts.js';
import { isValidCustomDragTable } from './custom-bullets.js';
import { REFERENCE_DRAG_MODELS, referenceCdCurve } from './drag-tables.js';

export const CD_UNUSUAL_MIN = 0.1;
export const CD_UNUSUAL_MAX = 1.5;
export const UNUSUAL_CD_TOOLTIP = 'Unusual value — verify source data.';

const MAX_LISTED_WARNINGS = 10;
const USER_COLOR      = '#00d4ff';
const UNUSUAL_COLOR   = '#ff3333';
const REFERENCE_COLOR = '#7090a8';

let _chart     = null;     // the single Chart instance, or null
let _seq       = 0;        // render token; incremented on every show and hide
let _refModel  = 'G1';
let _table     = null;     // the table currently shown
let _listeners = null;     // AbortController for the radio 'change' listener
let _unfollowTheme = null; // stops theme updates for _chart

const _normalizeRefModel = model => (REFERENCE_DRAG_MODELS.includes(model) ? model : 'G1');
const _toPoints = table => table.map(p => ({ x: p.mach, y: p.cd }));

/** cd < 0.1 || cd > 1.5 (strict: exactly 0.1 and 1.5 are NOT unusual). */
export function isUnusualCd(cd) {
  return cd < CD_UNUSUAL_MIN || cd > CD_UNUSUAL_MAX;
}

/** x-axis max: the last Mach rounded up to the next 0.5, clamped to 0.5..5. */
export function previewXMax(table) {
  const lastMach = table[table.length - 1].mach;
  return Math.min(5, Math.max(0.5, Math.ceil(lastMach * 2) / 2));
}

function _axis(title, extra) {
  return {
    type: 'linear',
    ...extra,
    ...axisStyle(title),
    grid: { color: 'rgba(30,48,64,0.6)' },
  };
}

/** Chart.js config. Reads only the theme from the DOM; no Chart.js import. */
export function buildDragPreviewConfig(table, refModel = 'G1') {
  const model  = _normalizeRefModel(refModel);
  const colors = table.map(p => (isUnusualCd(p.cd) ? UNUSUAL_COLOR : USER_COLOR));
  return {
    type: 'line',
    data: {
      datasets: [
        {
          label:                'Your data',
          data:                 _toPoints(table),
          borderColor:          USER_COLOR,
          borderWidth:          1.5,
          showLine:             true,
          pointRadius:          table.map(p => (isUnusualCd(p.cd) ? 5 : 3)),
          pointStyle:           table.map(p => (isUnusualCd(p.cd) ? 'triangle' : 'circle')),
          pointBackgroundColor: colors,
          pointBorderColor:     colors,
        },
        {
          label:            `${model} reference`,
          data:             _toPoints(referenceCdCurve(model)),
          borderColor:      REFERENCE_COLOR,
          borderDash:       [6, 4],
          borderWidth:      1,
          pointRadius:      0,
          pointHoverRadius: 0,
        },
      ],
    },
    options: {
      parsing: false,
      normalized: true,
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      scales: {
        x: _axis('Mach', { min: 0, max: previewXMax(table) }),
        y: _axis('Cd', { beginAtZero: true }),
      },
      plugins: {
        legend: {
          display: true,
          labels: { color: '#c8dde8', font: { family: 'Rajdhani', size: 11 } },
        },
        tooltip: {
          backgroundColor: '#141d26', borderColor: '#1e3040', borderWidth: 1,
          titleFont: { family: 'Share Tech Mono', size: 10 },
          bodyFont:  { family: 'Share Tech Mono', size: 10 },
          titleColor: '#00d4ff', bodyColor: '#c8dde8',
          padding: 10, displayColors: true,
          filter: item => item.datasetIndex === 0,
          callbacks: {
            label: ctx => `Mach ${ctx.parsed.x.toFixed(2)} · Cd ${ctx.parsed.y.toFixed(3)}`,
            afterLabel: ctx => ((ctx.datasetIndex === 0 && isUnusualCd(ctx.parsed.y)) ? UNUSUAL_CD_TOOLTIP : ''),
          },
        },
      },
    },
  };
}

function _summaryText(table) {
  const cds   = table.map(p => p.cd);
  const first = table[0].mach.toFixed(2);
  const last  = table[table.length - 1].mach.toFixed(2);
  return `${table.length} points · Mach ${first}–${last} · `
    + `Cd ${Math.min(...cds).toFixed(3)}–${Math.max(...cds).toFixed(3)}`;
}

function _warningTexts(table) {
  const texts = [];
  table.forEach((p, i) => {
    if (isUnusualCd(p.cd)) {
      texts.push(`Point ${i + 1}: Mach ${p.mach.toFixed(2)}, Cd ${p.cd.toFixed(3)}. ${UNUSUAL_CD_TOOLTIP}`);
    }
  });
  if (texts.length <= MAX_LISTED_WARNINGS) return texts;
  return [...texts.slice(0, MAX_LISTED_WARNINGS), `…and ${texts.length - MAX_LISTED_WARNINGS} more.`];
}

function _updateCanvasLabel() {
  const unusual = _table.filter(p => isUnusualCd(p.cd)).length;
  document.getElementById('cbDragPreviewChart').setAttribute(
    'aria-label',
    `Drag coefficient versus Mach chart: ${_table.length} points from your data with the ${_refModel} reference curve.`
      + (unusual > 0 ? ` ${unusual} unusual.` : ''),
  );
}

function _renderText(table) {
  document.getElementById('cbDragPreviewSummary').textContent = _summaryText(table);
  const items = _warningTexts(table).map(text => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  });
  const list = document.getElementById('cbDragPreviewWarnings');
  list.replaceChildren(...items);
  list.hidden = items.length === 0;
  _updateCanvasLabel();
  document.getElementById('cbDragPreviewError').textContent = '';
}

function _onReferenceChange(e) {
  if (e.target.name !== 'cbDragRef') return;
  _refModel = _normalizeRefModel(e.target.value);
  _updateCanvasLabel();
  if (_chart) {
    _chart.data.datasets[1] = buildDragPreviewConfig(_table, _refModel).data.datasets[1];
    _chart.update('none');
  }
}

/** Show or refresh the preview for a validated table. Resolves when the chart is drawn, or on failure. */
export async function showDragPreview(table) {
  const box = document.getElementById('cbDragPreview');
  if (!box) return;
  if (!isValidCustomDragTable(table)) {
    hideDragPreview();
    return;
  }
  const seq = ++_seq;
  _table = table;
  if (!_listeners) {
    _listeners = new AbortController();
    box.addEventListener('change', _onReferenceChange, { signal: _listeners.signal });
  }
  // Unhide before creating the chart so Chart.js measures a laid-out canvas.
  box.hidden = false;
  _renderText(table);

  let Chart;
  try {
    ({ Chart } = await _loadChart());
  } catch {
    if (seq === _seq) document.getElementById('cbDragPreviewError').textContent = CHART_LOAD_ERROR_MSG;
    return;
  }
  // A newer show or a hide happened while Chart.js loaded.
  if (seq !== _seq) return;

  const cfg = buildDragPreviewConfig(table, _refModel);
  if (_chart) {
    _chart.data.datasets = cfg.data.datasets;
    _chart.options.scales.x.max = cfg.options.scales.x.max;
    _chart.update('none');
  } else {
    _chart = new Chart(document.getElementById('cbDragPreviewChart'), cfg);
    _unfollowTheme = followChartTheme(_chart);
  }
}

/** Hide the preview, destroy the chart, reset the toggle to G1. Idempotent. */
export function hideDragPreview() {
  _seq++;
  if (_chart) {
    _unfollowTheme();
    _chart.destroy();
    _chart = null;
  }
  _table = null;
  _refModel = 'G1';
  const box = document.getElementById('cbDragPreview');
  if (!box) return;
  document.getElementById('cbDragRefG1').checked = true;
  box.hidden = true;
  document.getElementById('cbDragPreviewSummary').textContent = '';
  const list = document.getElementById('cbDragPreviewWarnings');
  list.replaceChildren();
  list.hidden = true;
  document.getElementById('cbDragPreviewError').textContent = '';
}

/** Test seam: hide, abort listeners, reset all module state. */
export function _resetDragPreviewForTest() {
  hideDragPreview();
  _listeners?.abort();
  _listeners = null;
  _seq = 0;
}
