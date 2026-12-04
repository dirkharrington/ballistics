import BULLET_CATALOG from 'virtual:bullet-catalog';
import { escapeHtml, formatNumber, computeAdjustments, _setSimulationError } from './prefs.js';
import { normalizeUnitSystem, toDisplay, unitLabel } from './units.js';
import { TRANSONIC_MACH, SUBSONIC_MACH, resultSpeedOfSound, machRangeText } from './mach.js';
import { isElevationTrusted, isWindTrusted, formatUnverified } from './provenance.js';

// ── Constants & colour helpers ────────────────────────────────────────────────

/** Map of built-in bullet IDs to hex colour strings from bullets.yaml. */
export const BULLET_COLORS = Object.fromEntries(BULLET_CATALOG.map(b => [b.id, b.hexColor]));

/** Regex for a safe CSS hex colour — #rrggbb exactly. */
export const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

/** Returns the display colour for any bullet (custom or built-in). */
export function colorFor(bullet) {
  const hex = bullet.hexColor;
  const validHex = (typeof hex === 'string' && HEX_COLOR_RE.test(hex)) ? hex : null;
  return validHex || BULLET_COLORS[bullet.id] || '#4ADE80';
}

export const TRAJECTORY_CHART_IDS = ['dropChart', 'velocityChart', 'energyChart', 'windChart', 'adjustChart'];
export const CHART_LOAD_ERROR_MSG = "Couldn't load the chart library. Check your connection and try again.";

// ── Module state ──────────────────────────────────────────────────────────────

let charts = {};
let _chartMeta = {};
let crosshairIndex = null;
let crosshairPinned = false;
let _crosshairRafId = null;
let _pendingCrosshair = null;
let _chartObserver = null;
const _visibleChartIds = new Set();
const _dirtyCrosshairCharts = new Set();
let _readoutCache = null;
let _chartModPromise = null;
let _activeUnitSystem = 'metric';

// ── Lazy Chart.js loader (PERF-3 / PERF-23) ───────────────────────────────────

/** Load and register Chart.js components once; evict cached promise on rejection. */
export function _loadChart() {
  if (!_chartModPromise) {
    _chartModPromise = import('./chart-loader.js').then(mod => {
      mod.Chart.register(
        mod.LineController, mod.LineElement, mod.PointElement,
        mod.LinearScale, mod.Decimation, mod.Tooltip, mod.Legend,
      );
      return mod;
    }).catch(err => {
      _chartModPromise = null;
      throw err;
    });
  }
  return _chartModPromise;
}

/** Kick off the Chart.js chunk import early without throwing on failure (PERF-23). */
export function _warmChart() {
  return _loadChart().catch(() => {});
}

// ── Axis colours ──────────────────────────────────────────────────────────────

/**
 * Per theme, on the chart panel: tick and title text reach 4.5:1 and the axis line
 * 3:1 (WCAG 1.4.3 and 1.4.11). Canvas cannot read CSS custom properties.
 */
const AXIS_COLORS = Object.freeze({
  dark:  Object.freeze({ text: '#7397ac', line: '#5a7e92' }),
  light: Object.freeze({ text: '#3a5060', line: '#7090a8' }),
});
const AXIS_FONT = Object.freeze({ family: 'Share Tech Mono', size: 9 });

/** Charts owned by other modules that follow theme changes. */
const _themedCharts = new Set();

/** Title, tick and axis-line options for one scale, in the colours of the current theme. */
export function axisStyle(title) {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const { text, line } = AXIS_COLORS[isLight ? 'light' : 'dark'];
  return {
    title:  { display: true, text: title, color: text, font: { ...AXIS_FONT } },
    ticks:  { color: text, font: { ...AXIS_FONT } },
    border: { color: line },
  };
}

/** Recolour the axes of `chart` on later theme changes; returns a function that stops. */
export function followChartTheme(chart) {
  _themedCharts.add(chart);
  return () => _themedCharts.delete(chart);
}

function _paintAxes(chart, { text, line }) {
  for (const scale of Object.values(chart.options.scales ?? {})) {
    scale.title.color  = text;
    scale.ticks.color  = text;
    scale.border.color = line;
  }
}

// ── Chart annotation helpers ──────────────────────────────────────────────────

const ANN_FONT = '9px "Share Tech Mono", monospace';
// Label layout in pixels: x offset from its line, first baseline below the chart top,
// row pitch, extent above and below the baseline, and the minimum space between labels.
const LABEL_OFFSET_X  = 3;
const LABEL_FIRST_Y   = 10;
const LABEL_ROW       = 11;
const LABEL_ASCENT    = 8;
const LABEL_DESCENT   = 2;
const LABEL_GAP_X     = 2;

// Clamp to scale.max so a value beyond the range doesn't escape the chart area
function _vLineX(xScale, ann) {
  return xScale.getPixelForValue(Math.min(ann.value, xScale.max));
}

function _labelBox(x, y, width) {
  return { x, y, right: x + width, top: y - LABEL_ASCENT, bottom: y + LABEL_DESCENT };
}

function _boxesOverlap(a, b) {
  return a.x < b.right + LABEL_GAP_X && b.x < a.right + LABEL_GAP_X
    && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Positions for the labels of `stack` annotations so that none overlaps another label or
 * leaves the chart area. A label sits right of its line, or left of it when no row on the
 * right is free. Rows are tried starting at `ann.row` (modulo the number that fit),
 * wrapping around to the top. Labels of other annotations stay where they are always
 * drawn and are avoided.
 * @returns {Map<object, {x:number, y:number}|null>} null when no free position exists
 */
function _layoutStackedLabels(ctx, { x: xScale, y: yScale }, chartArea, annotations) {
  const positions = new Map();
  const stacked = annotations.filter(a => a.stack);
  if (!stacked.length) return positions;
  const { left, right, top, bottom } = chartArea;
  ctx.font = ANN_FONT;
  const widthOf = ann => ctx.measureText(ann.label).width;
  const taken = annotations.filter(a => !a.stack).map(a => (a.type === 'vertical'
    ? _labelBox(_vLineX(xScale, a) + LABEL_OFFSET_X, top + LABEL_FIRST_Y, widthOf(a))
    : _labelBox(left + LABEL_OFFSET_X, yScale.getPixelForValue(a.value) - 4, widthOf(a))));
  const rowCount = Math.floor((bottom - top - LABEL_FIRST_Y - LABEL_DESCENT) / LABEL_ROW) + 1;
  for (const ann of stacked) {
    const xPx   = _vLineX(xScale, ann);
    const width = widthOf(ann);
    const rows  = Array.from({ length: rowCount }, (_, i) => (ann.row + i) % rowCount);
    const free  = [xPx + LABEL_OFFSET_X, xPx - LABEL_OFFSET_X - width]
      .filter(x => x >= left && x + width <= right)
      .flatMap(x => rows.map(row => _labelBox(x, top + LABEL_FIRST_Y + row * LABEL_ROW, width)))
      .find(box => !taken.some(other => _boxesOverlap(box, other)));
    if (free) taken.push(free);
    positions.set(ann, free ?? null);
  }
  return positions;
}

/**
 * Draw a vertical dashed annotation line with a text label. `position` overrides the
 * default label position; null draws the line alone.
 */
export function drawVLine(ctx, xScale, chartArea, ann, position) {
  const xPx = _vLineX(xScale, ann);
  ctx.beginPath();
  ctx.moveTo(xPx, chartArea.top);
  ctx.lineTo(xPx, chartArea.bottom);
  ctx.strokeStyle = ann.color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  // No free position: the line, in its bullet's color, is drawn without a label
  if (position === null) return;
  ctx.fillStyle = ann.color;
  ctx.font = ANN_FONT;
  ctx.textAlign = 'left';
  ctx.fillText(
    ann.label,
    position?.x ?? xPx + LABEL_OFFSET_X,
    position?.y ?? chartArea.top + LABEL_FIRST_Y,
  );
}

/** Draw a horizontal dashed annotation line with a text label. */
export function drawHLine(ctx, yScale, chartArea, ann) {
  const yPx = yScale.getPixelForValue(ann.value);
  ctx.beginPath();
  ctx.moveTo(chartArea.left, yPx);
  ctx.lineTo(chartArea.right, yPx);
  ctx.strokeStyle = ann.color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.fillStyle = ann.color;
  ctx.font = ANN_FONT;
  ctx.textAlign = 'left';
  ctx.fillText(ann.label, chartArea.left + LABEL_OFFSET_X, yPx - 4);
}

/**
 * Build a Chart.js plugin that draws dashed annotation lines after each render.
 *
 * @param {Array<{type:'vertical'|'horizontal', value:number, label:string, color:string, row?:number, stack?:boolean}>} annotations
 * @returns {object} Chart.js plugin object
 */
export function annotationPlugin(annotations) {
  return {
    id: 'ballistics-annotations',
    afterDraw(chart) {
      if (!annotations.length) return;
      const { ctx, scales: { x, y }, chartArea } = chart;
      ctx.save();
      const positions = _layoutStackedLabels(ctx, chart.scales, chartArea, annotations);
      for (const ann of annotations) {
        if (ann.type === 'vertical') drawVLine(ctx, x, chartArea, ann, positions.get(ann));
        else                         drawHLine(ctx, y, chartArea, ann);
      }
      ctx.restore();
    },
  };
}

const SONIC_SAME_LINE_METERS = 5;
const SONIC_STAGGER_METERS = 20;

/**
 * True when the result went subsonic before max range. The engine reports max range
 * (rounded to 0.1 m) as the limit of a bullet that never did, and a value beyond it
 * when the crossing came after. Computed results carry max range on `request`, imported
 * ones on `maxRangeMeters`; unverifiable without either, so false then.
 */
function _goesSubsonic(r) {
  const maxRange = r.request?.maxRangeMeters ?? r.maxRangeMeters;
  return r.supersonicLimitMeters < maxRange - 0.1;
}

/**
 * Supersonic-limit lines for the drop and velocity charts. Returns `sharedAnns` for a
 * single result, or when every result shares one limit; otherwise one "Trans." line
 * per distinct limit, skipping results still supersonic at max range.
 */
function _compareSonicAnns(results, sys, sharedAnns) {
  if (results.length < 2) return sharedAnns;
  const eligible = results.filter(_goesSubsonic)
    .sort((a, b) => a.supersonicLimitMeters - b.supersonicLimitMeters);
  const lines = [];
  let anchor = -Infinity;
  let row = 0;
  for (const r of eligible) {
    const limit = r.supersonicLimitMeters;
    const gap = Math.round((limit - anchor) * 10) / 10;
    if (gap <= SONIC_SAME_LINE_METERS) continue;
    row = gap <= SONIC_STAGGER_METERS ? row + 1 : 0;
    anchor = limit;
    const value = toDisplay('range', limit, sys);
    lines.push({
      type: 'vertical', value, row, stack: true, color: colorFor(r.bullet),
      label: `Trans. ${Math.round(value)} ${unitLabel('range', sys)}`,
    });
  }
  return lines.length === 1 && eligible.length === results.length ? sharedAnns : lines;
}

/** Crosshair plugin — draws a vertical dashed line at the hovered/pinned data index. */
export const crosshairPlugin = {
  id: 'ballistics-crosshair',
  afterDraw(chart) {
    if (crosshairIndex === null) return;
    const meta = chart.getDatasetMeta(0);
    if (!meta?.data[crosshairIndex]) return;
    const x = meta.data[crosshairIndex].x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.strokeStyle = crosshairPinned ? 'rgba(0,212,255,0.7)' : 'rgba(0,212,255,0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();
  },
};

// ── Touch forwarder (Item 4) ──────────────────────────────────────────────────

/** Translates touchmove to mousemove on chart canvases for mobile crosshair scrubbing. */
export function _attachTouchForwarder(canvas) {
  canvas.addEventListener('touchmove', e => {
    const t = e.touches[0];
    canvas.dispatchEvent(new MouseEvent('mousemove', {
      clientX: t.clientX, clientY: t.clientY,
      bubbles: true, cancelable: true,
    }));
  }, { passive: true });
}

// ── Range readout (PERF-32 cached cells) ──────────────────────────────────────

function _buildReadoutRow(r) {
  const row = document.createElement('tr');
  const nameCell = document.createElement('td');
  const dot = document.createElement('span');
  dot.className = 'bullet-dot';
  dot.setAttribute('style', `background:${colorFor(r.bullet)}`);
  nameCell.appendChild(dot);
  nameCell.appendChild(document.createTextNode(r.bullet.name));
  const dropCell   = document.createElement('td');
  const velCell    = document.createElement('td');
  const energyCell = document.createElement('td');
  const windCell   = document.createElement('td');
  row.append(nameCell, dropCell, velCell, energyCell, windCell);
  return {
    row,
    dropCell,
    velCell,
    energyCell,
    windCell,
    spinCell: document.createElement('td'),
    corCell:  document.createElement('td'),
  };
}

/** Populate the range readout panel below the charts for a given data point index. */
export function updateReadout(results, dataIndex, unitSystem = _activeUnitSystem) {
  const panel = document.getElementById('rangeReadout');
  if (!panel) return;
  const first = results[0];
  if (!first?.points[dataIndex]) return;

  const sys    = normalizeUnitSystem(unitSystem);
  const rUnit  = unitLabel('range', sys);
  const dUnit  = unitLabel('drop', sys);
  const vUnit  = unitLabel('velocity', sys);
  const eUnit  = unitLabel('energy', sys);
  const drUnit = unitLabel('drift', sys);

  const range = toDisplay('range', first.points[dataIndex].rangeMeters, sys);
  const rangeEl = document.getElementById('readoutRange');
  /* istanbul ignore else -- #readoutRange is always present in the app shell */
  if (rangeEl) rangeEl.textContent = `${range} ${rUnit}`;

  const tbody = document.getElementById('readoutBody');
  /* istanbul ignore else -- #readoutBody is always present in the app shell */
  if (tbody) {
    if (!_readoutCache || _readoutCache.results !== results || _readoutCache.tbody !== tbody) {
      const frag = document.createDocumentFragment();
      const rows = results.map(r => {
        const entry = _buildReadoutRow(r);
        frag.appendChild(entry.row);
        return entry;
      });
      tbody.textContent = '';
      tbody.appendChild(frag);
      _readoutCache = { results, tbody, rows };
    }

    const sign = v => v > 0 ? '+' : '';
    for (let i = 0; i < results.length; i++) {
      const entry = _readoutCache.rows[i];
      const p = results[i].points[dataIndex];
      if (!p) {
        entry.row.style.display = 'none';
        continue;
      }
      entry.row.style.display = '';
      const dropVal   = toDisplay('drop', p.dropCm, sys);
      const velVal    = toDisplay('velocity', p.velocityMps, sys);
      const energyVal = toDisplay('energy', p.energyJoules, sys);
      const windVal   = toDisplay('drift', p.windDriftCm, sys);
      entry.dropCell.textContent   = isElevationTrusted(results[i]) ? `${sign(dropVal)}${dropVal} ${dUnit}` : '–';
      entry.velCell.textContent    = `${velVal} ${vUnit}`;
      entry.energyCell.textContent = `${energyVal} ${eUnit}`;
      entry.windCell.textContent   = isWindTrusted(results[i])
        ? `${sign(windVal)}${windVal} ${drUnit}`
        : `${formatUnverified(windVal)} ${drUnit}`;

      if (p.spinDriftCm > 0) {
        const spinVal = toDisplay('drift', p.spinDriftCm, sys);
        entry.spinCell.textContent = `Spin Drift: ${spinVal.toFixed(1)} ${drUnit}`;
        if (entry.spinCell.parentNode !== entry.row) {
          entry.row.insertBefore(entry.spinCell, entry.corCell.parentNode === entry.row ? entry.corCell : null);
        }
      } else if (entry.spinCell.parentNode === entry.row) {
        entry.spinCell.remove();
      }

      if (p.coriolisDeflectionCm != null) {
        const corVal = toDisplay('drift', p.coriolisDeflectionCm, sys);
        entry.corCell.textContent = `Coriolis: ${corVal >= 0 ? '+' : ''}${corVal.toFixed(1)} ${drUnit}`;
        if (entry.corCell.parentNode !== entry.row) {
          entry.row.appendChild(entry.corCell);
        }
      } else if (entry.corCell.parentNode === entry.row) {
        entry.corCell.remove();
      }
    }
  }

  panel.style.display = 'block';
}

// ── Viewport-aware chart redraws & crosshair rAF coalescing (PERF-20, PERF-32) ─

export function _teardownChartObserver() {
  if (_chartObserver) {
    _chartObserver.disconnect();
    _chartObserver = null;
  }
  _visibleChartIds.clear();
  _dirtyCrosshairCharts.clear();
}

function _drawChart(chart) {
  if (typeof chart.draw === 'function') chart.draw();
  else chart.update('none');
}

function _redrawSiblingCharts(sourceChartId) {
  for (const [id, c] of Object.entries(charts)) {
    if (id === sourceChartId) continue;
    if (_chartObserver && !_visibleChartIds.has(id)) {
      _dirtyCrosshairCharts.add(id);
    } else {
      _drawChart(c);
    }
  }
}

export function _observeChartCanvases(ids) {
  _teardownChartObserver();
  if (typeof IntersectionObserver !== 'function') return;
  _chartObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const id = entry.target.id;
      if (entry.isIntersecting) {
        _visibleChartIds.add(id);
        if (_dirtyCrosshairCharts.has(id) && charts[id]) {
          _dirtyCrosshairCharts.delete(id);
          _drawChart(charts[id]);
        }
      } else {
        _visibleChartIds.delete(id);
      }
    }
  });
  for (const id of ids) {
    const el = document.getElementById(id);
    /* istanbul ignore else -- canvas is always present when chart is created */
    if (el) {
      _visibleChartIds.add(id);
      _chartObserver.observe(el);
    }
  }
}

function _cancelCrosshairRaf() {
  if (_crosshairRafId !== null) {
    cancelAnimationFrame(_crosshairRafId);
    _crosshairRafId = null;
  }
  _pendingCrosshair = null;
}

/** Coalesce crosshair hover updates via requestAnimationFrame and redraw visible siblings. */
export function scheduleCrosshairSync(nextIndex, sourceChartId, results, unitSystem = _activeUnitSystem) {
  if (nextIndex === crosshairIndex) return;
  crosshairIndex = nextIndex;
  _pendingCrosshair = { index: nextIndex, sourceChartId, results, unitSystem };
  if (_crosshairRafId === null) {
    _crosshairRafId = requestAnimationFrame(() => {
      _crosshairRafId = null;
      const { index, sourceChartId: srcId, results: res, unitSystem: sys } = _pendingCrosshair;
      _pendingCrosshair = null;
      if (index !== null) {
        updateReadout(res, index, sys);
      } else {
        const panel = document.getElementById('rangeReadout');
        /* istanbul ignore else -- #rangeReadout is always present in the app shell */
        if (panel) panel.style.display = 'none';
      }
      _redrawSiblingCharts(srcId);
    });
  }
}

function _handleChartClick(elements, results, unitSystem) {
  if (elements.length === 0) return;
  _cancelCrosshairRaf();
  crosshairPinned = !crosshairPinned;
  const btn = document.getElementById('readoutPin');
  /* istanbul ignore else -- #readoutPin is always present in the app shell */
  if (btn) {
    btn.textContent = crosshairPinned ? 'UNPIN' : 'PIN';
    btn.classList.toggle('pinned', crosshairPinned);
  }
  if (crosshairPinned) {
    crosshairIndex = elements[0].index;
    updateReadout(results, crosshairIndex, unitSystem);
  } else {
    crosshairIndex = null;
    const panel = document.getElementById('rangeReadout');
    /* istanbul ignore else -- #rangeReadout is always present in the app shell */
    if (panel) panel.style.display = 'none';
  }
  _redrawSiblingCharts(null);
}

/** Click handler for #readoutPin button. */
export function toggleReadoutPin() {
  crosshairPinned = !crosshairPinned;
  const btn = document.getElementById('readoutPin');
  /* istanbul ignore else -- #readoutPin is always present in the app shell */
  if (btn) {
    btn.textContent = crosshairPinned ? 'UNPIN' : 'PIN';
    btn.classList.toggle('pinned', crosshairPinned);
  }
  if (!crosshairPinned) {
    crosshairIndex = null;
    const panel = document.getElementById('rangeReadout');
    /* istanbul ignore else -- #rangeReadout is always present in the app shell */
    if (panel) panel.style.display = 'none';
    _redrawSiblingCharts(null);
  }
}

/** Reset crosshair to initial (no hover, no pin) state. */
export function resetCrosshairState() {
  _cancelCrosshairRaf();
  _dirtyCrosshairCharts.clear();
  crosshairIndex  = null;
  crosshairPinned = false;
  const pinBtn = document.getElementById('readoutPin');
  /* istanbul ignore else -- #readoutPin is always present in the app shell */
  if (pinBtn) { pinBtn.textContent = 'PIN'; pinBtn.classList.remove('pinned'); }
  const readout = document.getElementById('rangeReadout');
  /* istanbul ignore else -- #rangeReadout is always present in the app shell */
  if (readout) readout.style.display = 'none';
}

// ── Chart performance helpers (PERF-21) ───────────────────────────────────────

function _prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function _chartAnimation(datasets) {
  if (_prefersReducedMotion()) return false;
  let total = 0;
  for (const ds of datasets) total += ds.data.length;
  return total > 1000 ? false : { duration: 250 };
}

export function _lineTension(points) {
  return points.length > 200 ? 0 : 0.3;
}

// Returns 'full' | 'incremental' | 'noop'.
// 'incremental' means only bullets were added/removed; shared bullet data is unchanged.
export function _detectUpdateMode(prevResults, newResults, prevSys, newSys) {
  if (prevSys !== newSys) return 'full';
  if (!prevResults?.length && !newResults?.length) return 'noop';

  const prevArr = prevResults || [];
  const newArr  = newResults  || [];

  const prevMap = new Map(prevArr.map(r => [r.bullet.id, r]));
  const newMap  = new Map(newArr.map(r => [r.bullet.id, r]));

  // Duplicate IDs collapse in Map — a stale result could be missed.
  if (prevMap.size !== prevArr.length || newMap.size !== newArr.length) return 'full';

  for (const [id, newR] of newMap) {
    const prevR = prevMap.get(id);
    if (!prevR) continue;
    // Identity and color
    if (prevR.bullet.name     !== newR.bullet.name)     return 'full';
    if (prevR.bullet.hexColor !== newR.bullet.hexColor) return 'full';
    // Provenance decides which datasets exist
    if (prevR.provenance?.elevation !== newR.provenance?.elevation) return 'full';
    if (prevR.provenance?.wind      !== newR.provenance?.wind)      return 'full';
    // Result-level fields that drive annotations and stat cards
    if (prevR.supersonicLimitMeters  !== newR.supersonicLimitMeters)  return 'full';
    if (prevR.maxOrdinateCm          !== newR.maxOrdinateCm)          return 'full';
    if (prevR.maxOrdinateRangeMeters !== newR.maxOrdinateRangeMeters) return 'full';
    // Trajectory data — sample last point for all plotted series
    if (prevR.points.length !== newR.points.length) return 'full';
    const last = newR.points.length - 1;
    if (prevR.points[last]?.dropCm               !== newR.points[last]?.dropCm)               return 'full';
    if (prevR.points[last]?.windDriftCm          !== newR.points[last]?.windDriftCm)          return 'full';
    if (prevR.points[last]?.spinDriftCm          !== newR.points[last]?.spinDriftCm)          return 'full';
    if (prevR.points[last]?.coriolisDeflectionCm !== newR.points[last]?.coriolisDeflectionCm) return 'full';
    if (prevR.points[last]?.energyJoules         !== newR.points[last]?.energyJoules)         return 'full';
    if (prevR.points[last]?.velocityMps          !== newR.points[last]?.velocityMps)          return 'full';
    if (prevR.points[last]?.rangeMeters          !== newR.points[last]?.rangeMeters)          return 'full';
  }

  const addedCount   = [...newMap.keys()].filter(id => !prevMap.has(id)).length;
  const removedCount = [...prevMap.keys()].filter(id => !newMap.has(id)).length;

  if (addedCount === 0 && removedCount === 0) return 'noop';
  return 'incremental';
}

// ── Stat cards ────────────────────────────────────────────────────────────────

function _statCardsHtml(results, unitSystem) {
  const sys    = normalizeUnitSystem(unitSystem);
  const vUnit  = unitLabel('velocity', sys);
  const wUnit  = unitLabel('weight', sys);
  const eUnit  = unitLabel('energy', sys);
  const rUnit  = unitLabel('range', sys);
  const dUnit  = unitLabel('drop', sys);
  const aUnit  = unitLabel('altitude', sys);
  return `
    <div class="stats-grid">
      ${results.map(r => {
        const color = colorFor(r.bullet);
        const daLine = r.densityAltitudeMeters !== undefined
          ? `<br><span style="color:var(--text)">${toDisplay('altitude', Number(r.densityAltitudeMeters), sys)}</span> ${aUnit} density alt`
          : '';
        const nominalMv = r.bullet.nominalMuzzleVelocityMps ?? r.bullet.muzzleVelocityMps;
        const mvDisp = toDisplay('velocity', Number(nominalMv), sys);
        const effMvLine = r.bullet.nominalMuzzleVelocityMps !== undefined
          && r.bullet.nominalMuzzleVelocityMps !== r.bullet.muzzleVelocityMps
          ? `<span style="color:var(--text)">${formatNumber(toDisplay('velocity', Number(r.bullet.muzzleVelocityMps), sys))}</span> ${vUnit} Effective MV<br>`
          : '';
        const wtDisp = toDisplay('weight', Number(r.bullet.bulletWeightGrams), sys);
        const meDisp = toDisplay('energy', Number(r.bullet.muzzleEnergyJoules), sys);
        const supDisp = toDisplay('range', Number(r.supersonicLimitMeters), sys);
        const maxOrdDisp = toDisplay('drop', Number(r.maxOrdinateCm), sys);
        const maxOrdRangeDisp = toDisplay('range', Number(r.maxOrdinateRangeMeters), sys);
        const maxOrdLine = isElevationTrusted(r)
          ? `<span style="color:var(--text)">${maxOrdDisp}</span> ${dUnit} max ordinate @ ${maxOrdRangeDisp} ${rUnit}`
          : '<span style="color:var(--text)">–</span> max ordinate';
        return `
        <div class="stat-card" style="--bullet-color:${color}">
          <div class="stat-label" style="color:${color}">${escapeHtml(r.bullet.name)}</div>
          <div class="stat-value">${formatNumber(mvDisp)}</div>
          <div class="stat-unit">MV ${vUnit} &nbsp;·&nbsp; BC ${Number(r.bullet.ballisticCoefficient)} &nbsp;·&nbsp; ${wtDisp}${wUnit}</div>
          <div style="margin-top:8px; font-family:'Share Tech Mono',monospace; font-size:9px; color:var(--text-dim); letter-spacing:1px; line-height:1.8">
            <span style="color:var(--text)">⚡ ${formatNumber(meDisp)}</span> ${eUnit} muzzle energy<br>
            ${effMvLine}
            <span style="color:var(--text)">${supDisp}</span> ${rUnit} supersonic${daLine}<br>
            ${maxOrdLine}<br>
            <span style="color:var(--text)">${machRangeText(r, TRANSONIC_MACH, sys)}</span> transonic (Mach ${TRANSONIC_MACH}, ambient)<br>
            <span style="color:var(--text)">${machRangeText(r, SUBSONIC_MACH, sys)}</span> subsonic (Mach ${SUBSONIC_MACH.toFixed(1)}, ambient)
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

/** Render per-bullet summary stat cards into container. */
export function renderStatCards(results, container, unitSystem = 'metric') {
  container.insertAdjacentHTML('beforeend', _statCardsHtml(results, unitSystem));
}

// ── Chart config & dataset builders ───────────────────────────────────────────

/** Human-readable wind subtitle showing speed and compass direction. */
export function windChartSubtitle(req, unitSystem = 'metric') {
  // Imported results carry no request: say so rather than claim there was no wind.
  if (!Number.isFinite(req.windSpeedKph)) return 'wind not recorded';
  if (req.windSpeedKph === 0) return 'no wind';
  const sys   = normalizeUnitSystem(unitSystem);
  const dir   = req.windDirectionDeg ?? 90;
  const dirs  = ['N','NE','E','SE','S','SW','W','NW','N'];
  const label = dirs[Math.round(dir / 45) % 8];
  const speed = toDisplay('windSpeed', req.windSpeedKph, sys);
  return `${speed} ${unitLabel('windSpeed', sys)} from ${label}`;
}

/**
 * Build a Chart.js config for one trajectory or sweep chart panel.
 *
 * @param {{ id: string, title?: string, subtitle?: string, yLabel?: string, xLabel?: string,
 *           key?: string, annotations?: Array<object>, scales?: object }} def
 * @param {object[]} datasets  Pre-built Chart.js dataset array.
 * @param {object[]} results   Simulation results used by hover/click callbacks.
 * @param {{ unitSystem?: 'metric'|'imperial' }} [opts]
 * @returns {object} Chart.js config ready for `new Chart(ctx, config)`.
 */
export function buildChartConfig(def, datasets, results, { unitSystem = 'metric' } = {}) {
  const sys = normalizeUnitSystem(unitSystem);
  const getResults    = () => _chartMeta[def.id]?.results ?? results;
  const getUnitSystem = () => _chartMeta[def.id]?.unitSystem ?? sys;
  const scales = def.scales ?? {
    x: {
      type: 'linear',
      ...axisStyle(`Range (${unitLabel('range', sys)})`),
      grid: { color: 'rgba(30,48,64,0.6)' },
    },
    y: {
      ...axisStyle(def.yLabel),
      grid: { color: 'rgba(30,48,64,0.6)' },
    },
  };
  return {
    type: 'line',
    data: { datasets },
    plugins: [crosshairPlugin, annotationPlugin(def.annotations ?? [])],
    options: {
      responsive: true, maintainAspectRatio: false,
      parsing: false, normalized: true,
      animation: _chartAnimation(datasets),
      events: ['mousemove', 'mouseout', 'click', 'touchstart', 'touchmove'],
      interaction: { mode: 'nearest', intersect: false },
      onHover: (event, elements) => {
        if (crosshairPinned) return;
        const nextIndex = elements.length > 0 ? elements[0].index : null;
        scheduleCrosshairSync(nextIndex, def.id, getResults(), getUnitSystem());
      },
      onClick: (event, elements) => {
        _handleChartClick(elements, getResults(), getUnitSystem());
      },
      scales,
      plugins: {
        decimation: { enabled: true, algorithm: 'lttb', samples: 250, threshold: 250 },
        legend: {
          labels: {
            color: '#c8dde8', font: { family: 'Rajdhani', size: 12, weight: '600' },
            usePointStyle: true, pointStyleWidth: 12,
          },
        },
        tooltip: {
          backgroundColor: '#141d26', borderColor: '#1e3040', borderWidth: 1,
          titleFont: { family: 'Share Tech Mono', size: 10 },
          bodyFont:  { family: 'Share Tech Mono', size: 10 },
          titleColor: '#00d4ff', bodyColor: '#c8dde8',
          padding: 10, displayColors: true,
        },
      },
    },
  };
}

/** Series that are withheld from a chart when the result's provenance does not vouch for them. */
const SERIES_TRUST = Object.freeze({ dropCm: isElevationTrusted, windDriftCm: isWindTrusted });

function _buildTrajectoryDatasets(def, results, unitSystem) {
  const sys = normalizeUnitSystem(unitSystem);
  const isShown = SERIES_TRUST[def.key];
  const shown = isShown ? results.filter(r => isShown(r)) : results;
  const datasets = shown.map(r => ({
    label:            r.bullet.name,
    bulletId:         r.bullet.id,
    data:             r.points.map(p => ({
      x: toDisplay('range', p.rangeMeters, sys),
      y: toDisplay(def.unitKind, p[def.key], sys),
    })),
    borderColor:      colorFor(r.bullet),
    backgroundColor:  'transparent',
    borderWidth:      2,
    pointRadius:      0,
    pointHoverRadius: 4,
    tension:          _lineTension(r.points),
  }));

  if (def.id === 'windChart') {
    const hasSpinDrift = results.some(r => r.points.some(p => p.spinDriftCm));
    if (hasSpinDrift) {
      results.forEach(r => {
        datasets.push({
          label:            r.bullet.name + ' (spin drift)',
          bulletId:         r.bullet.id,
          data:             r.points.map(p => ({
            x: toDisplay('range', p.rangeMeters, sys),
            y: toDisplay('drift', p.spinDriftCm ?? 0, sys),
          })),
          borderColor:      colorFor(r.bullet),
          backgroundColor:  'transparent',
          borderWidth:      1.5,
          borderDash:       [5, 5],
          pointRadius:      0,
          pointHoverRadius: 4,
          tension:          _lineTension(r.points),
        });
      });
    }
    const hasCoriolisDrift = results.some(r => r.points.some(p => p.coriolisDeflectionCm));
    if (hasCoriolisDrift) {
      results.forEach(r => {
        datasets.push({
          label:            r.bullet.name + ' (coriolis)',
          bulletId:         r.bullet.id,
          data:             r.points.map(p => ({
            x: toDisplay('range', p.rangeMeters, sys),
            y: toDisplay('drift', p.coriolisDeflectionCm ?? 0, sys),
          })),
          borderColor:      colorFor(r.bullet),
          backgroundColor:  'transparent',
          borderWidth:      1.5,
          borderDash:       [2, 4],
          pointRadius:      0,
          pointHoverRadius: 4,
          tension:          _lineTension(r.points),
        });
      });
    }
  }
  return datasets;
}

function _buildAdjustmentDatasets(results, unitSystem) {
  const sys          = normalizeUnitSystem(unitSystem);
  const moaDatasets  = [];
  const mradDatasets = [];
  results.filter(r => isElevationTrusted(r)).forEach(r => {
    const color   = colorFor(r.bullet);
    const tension = _lineTension(r.points);
    const len     = r.points.length;
    const moaData  = new Array(len);
    const mradData = new Array(len);
    for (let i = 0; i < len; i++) {
      const p = r.points[i];
      // No angle exists at the muzzle: leave a gap
      const a = p.rangeMeters === 0 ? { moa: null, mrad: null } : computeAdjustments(p.dropCm, p.rangeMeters);
      const x = toDisplay('range', p.rangeMeters, sys);
      moaData[i]  = { x, y: a.moa };
      mradData[i] = { x, y: a.mrad };
    }
    moaDatasets.push({
      label:            r.bullet.name + ' MOA',
      bulletId:         r.bullet.id,
      data:             moaData,
      borderColor:      color,
      backgroundColor:  'transparent',
      borderWidth:      2,
      pointRadius:      0,
      pointHoverRadius: 4,
      tension,
      yAxisID:          'yMoa',
    });
    mradDatasets.push({
      label:            r.bullet.name + ' MRAD',
      bulletId:         r.bullet.id,
      data:             mradData,
      borderColor:      color,
      backgroundColor:  'transparent',
      borderWidth:      1.5,
      borderDash:       [4, 4],
      pointRadius:      0,
      pointHoverRadius: 4,
      tension,
      yAxisID:          'yMrad',
    });
  });
  return [...moaDatasets, ...mradDatasets];
}

// ── Chart lifecycle & rendering ───────────────────────────────────────────────

/** Destroy all active Chart.js instances and clear chart metadata & observer state. */
export function destroyCharts() {
  Object.values(charts).forEach(c => c.destroy());
  charts = {};
  _chartMeta = {};
  _teardownChartObserver();
}

/** Update chart tooltip and axis colours to match the active theme. */
export function _applyChartTheme(theme) {
  const isDark = theme === 'dark';
  const bg     = isDark ? '#141d26' : '#ffffff';
  const border = isDark ? '#1e3040' : '#b0c4d8';
  const title  = isDark ? '#00d4ff' : '#0077aa';
  const body   = isDark ? '#c8dde8' : '#1a2a38';
  const axis   = AXIS_COLORS[isDark ? 'dark' : 'light'];
  Object.values(charts).forEach(chart => {
    if (chart.options?.plugins?.tooltip) {
      chart.options.plugins.tooltip.backgroundColor = bg;
      chart.options.plugins.tooltip.borderColor     = border;
      chart.options.plugins.tooltip.titleColor      = title;
      chart.options.plugins.tooltip.bodyColor       = body;
      _paintAxes(chart, axis);
      chart.update('none');
    }
  });
  _themedCharts.forEach(chart => {
    _paintAxes(chart, axis);
    chart.update('none');
  });
}

/**
 * Update the MODEL: pill in the header immediately.
 * Pass `isCustom = true` to show CUSTOM (custom drag CSV in use).
 * Pass `results` and `req` to detect G5/G7 fallback to G1.
 */
export function syncModelPill(dragModel = 'G1', isCustom = false, results = null, req = null) {
  const modelEl = document.getElementById('modelStatus');
  /* istanbul ignore else -- #modelStatus is always present in the app shell */
  if (!modelEl) return;
  if (isCustom) {
    modelEl.textContent = 'MODEL: CUSTOM';
    modelEl.title = '';
    return;
  }
  if (results && req && (req.dragModel === 'G5' || req.dragModel === 'G7')) {
    const fallbacks = results.filter(r => r?.bullet && r.dragModel === 'G1');
    if (fallbacks.length > 0) {
      const names = fallbacks.map(r => r.bullet.name ?? r.bullet.id).join(', ');
      modelEl.textContent = `MODEL: ${req.dragModel} · G1 FALLBACK ×${fallbacks.length}`;
      modelEl.title = `${req.dragModel} BC not set for: ${names}`;
      return;
    }
  }
  modelEl.textContent = `MODEL: ${dragModel}`;
  modelEl.title = '';
}

/**
 * Render stat cards and the 5 trajectory charts (reusing existing Chart instances in place).
 * Returns the filtered valid results array.
 */
export async function renderCharts(rawResults, req = {}, { onExportPNG, unitSystem = 'metric' } = {}) {
  const sys     = normalizeUnitSystem(unitSystem);
  _activeUnitSystem = sys;
  const rUnit   = unitLabel('range', sys);
  const dUnit   = unitLabel('drop', sys);
  const vUnit   = unitLabel('velocity', sys);
  const eUnit   = unitLabel('energy', sys);
  const drUnit  = unitLabel('drift', sys);

  const results = rawResults.filter(r => r?.bullet);
  document.getElementById('emptyState').style.display = 'none';
  const rc = document.getElementById('resultsContainer');
  rc.style.display = 'flex';
  const cc = document.getElementById('chartContainer');
  const isCustomModel = Boolean(req.customDragTable?.length || results.some(r => r.dragModel === 'custom'));
  syncModelPill(req.dragModel ?? 'G1', isCustomModel, results, req);

  resetCrosshairState();
  _readoutCache = null;

  const first = results[0];
  const SONIC_COLOR = 'rgba(255,160,0,0.6)';
  const ORD_COLOR   = 'rgba(0,212,255,0.4)';
  const sonicAnn = first
    ? [{ type: 'vertical',   value: toDisplay('range', first.supersonicLimitMeters, sys),  label: 'SUPERSONIC ←', color: SONIC_COLOR }]
    : [];
  const machAnn = first
    ? [{ type: 'horizontal', value: toDisplay('velocity', TRANSONIC_MACH * resultSpeedOfSound(first), sys), label: `Mach ${TRANSONIC_MACH}`, color: SONIC_COLOR }]
    : [];
  const compareSonicAnns = _compareSonicAnns(results, sys, sonicAnn);
  const ordinate = results.find(r => isElevationTrusted(r));
  const ordinateAnns = ordinate
    ? [
        { type: 'horizontal', value: toDisplay('drop', ordinate.maxOrdinateCm, sys),          label: 'MAX ORD', color: ORD_COLOR },
        { type: 'vertical',   value: toDisplay('range', ordinate.maxOrdinateRangeMeters, sys), label: 'PEAK',    color: ORD_COLOR },
      ]
    : [];
  const dropAnns = [...compareSonicAnns, ...ordinateAnns];

  const zeroSubtitle = Number.isFinite(req.zeroRangeMeters)
    ? `zeroed at ${toDisplay('range', req.zeroRangeMeters, sys)} ${rUnit}`
    : 'zero range not recorded';
  const chartDefs = [
    { id: 'dropChart',     title: 'BULLET DROP',         subtitle: zeroSubtitle,                          yLabel: `Drop (${dUnit})`,      key: 'dropCm',       unitKind: 'drop',     annotations: [...dropAnns] },
    { id: 'velocityChart', title: 'VELOCITY RETENTION',  subtitle: `${vUnit} downrange`,                 yLabel: `Velocity (${vUnit})`,  key: 'velocityMps',  unitKind: 'velocity', annotations: [...compareSonicAnns, ...machAnn] },
    { id: 'energyChart',   title: 'KINETIC ENERGY',      subtitle: `${sys === 'imperial' ? 'ft·lb' : 'joules'} downrange`, yLabel: `Energy (${eUnit})`, key: 'energyJoules', unitKind: 'energy', annotations: [...sonicAnn] },
    { id: 'windChart',     title: 'WIND DRIFT',          subtitle: windChartSubtitle(req, sys),          yLabel: `Drift (${drUnit})`,    key: 'windDriftCm',  unitKind: 'drift',    annotations: [...sonicAnn] },
  ];

  let ChartCtor = null;
  try {
    ({ Chart: ChartCtor } = await _loadChart());
  } catch (_) {
    _setSimulationError(CHART_LOAD_ERROR_MSG);
  }

  if (ChartCtor) {
    const canReuse = TRAJECTORY_CHART_IDS.every(id => charts[id] && _chartMeta[id] && document.getElementById(id));

    if (canReuse) {
      const existingStats = cc.querySelector('.stats-grid');
      /* istanbul ignore else -- .stats-grid is always created on initial renderCharts */
      if (existingStats) existingStats.outerHTML = _statCardsHtml(results, sys);

      const firstMeta = _chartMeta[chartDefs[0].id];
      const mode = _detectUpdateMode(firstMeta.results, results, firstMeta.unitSystem, sys);

      if (mode === 'incremental') {
        const prevMap = new Map(firstMeta.results.map(r => [r.bullet.id, r]));
        const addedResults = results.filter(r => !prevMap.has(r.bullet.id));
        const removedIds   = new Set(
          firstMeta.results
            .filter(r => !results.some(nr => nr.bullet.id === r.bullet.id))
            .map(r => r.bullet.id),
        );

        chartDefs.forEach(def => {
          const subEl = document.getElementById(def.id)?.closest('.chart-panel')?.querySelector('.chart-subtitle');
          /* istanbul ignore else -- .chart-subtitle is always present inside .chart-panel */
          if (subEl) subEl.textContent = def.subtitle;
          const meta = _chartMeta[def.id];
          meta.results = results;
          meta.annotations.splice(0, meta.annotations.length, ...def.annotations);

          if (def.id === 'windChart') {
            // Always rebuild wind chart fully: spin/coriolis presence and legend order
            // must reflect all current bullets, not just the incrementally added ones.
            charts[def.id].data.datasets = _buildTrajectoryDatasets(def, results, sys);
          } else {
            const current = charts[def.id].data.datasets;
            for (let i = current.length - 1; i >= 0; i--) {
              if (removedIds.has(current[i].bulletId)) current.splice(i, 1);
            }
            if (addedResults.length) current.push(..._buildTrajectoryDatasets(def, addedResults, sys));
          }
          charts[def.id].update('none');
        });

        const adjMeta = _chartMeta.adjustChart;
        adjMeta.results = results;
        adjMeta.annotations.splice(0, adjMeta.annotations.length, ...sonicAnn);
        const adjCurrent = charts.adjustChart.data.datasets;
        for (let i = adjCurrent.length - 1; i >= 0; i--) {
          if (removedIds.has(adjCurrent[i].bulletId)) adjCurrent.splice(i, 1);
        }
        if (addedResults.length) adjCurrent.push(..._buildAdjustmentDatasets(addedResults, sys));
        charts.adjustChart.update('none');
      } else if (mode === 'full') {
        chartDefs.forEach(def => {
          const subEl = document.getElementById(def.id)?.closest('.chart-panel')?.querySelector('.chart-subtitle');
          /* istanbul ignore else -- .chart-subtitle is always present inside .chart-panel */
          if (subEl) subEl.textContent = def.subtitle;
          const datasets = _buildTrajectoryDatasets(def, results, sys);
          const meta = _chartMeta[def.id];
          meta.results = results;
          meta.unitSystem = sys;
          meta.annotations.splice(0, meta.annotations.length, ...def.annotations);
          const anim = _chartAnimation(datasets);
          charts[def.id].data.datasets = datasets;
          charts[def.id].options.scales.x.title.text = `Range (${rUnit})`;
          charts[def.id].options.scales.y.title.text = def.yLabel;
          charts[def.id].options.animation = anim;
          charts[def.id].update(anim ? undefined : 'none');
        });

        const adjDatasets = _buildAdjustmentDatasets(results, sys);
        const adjMeta = _chartMeta.adjustChart;
        adjMeta.results = results;
        adjMeta.unitSystem = sys;
        adjMeta.annotations.splice(0, adjMeta.annotations.length, ...sonicAnn);
        const adjAnim = _chartAnimation(adjDatasets);
        charts.adjustChart.data.datasets = adjDatasets;
        charts.adjustChart.options.scales.x.title.text = `Range (${rUnit})`;
        charts.adjustChart.options.animation = adjAnim;
        charts.adjustChart.update(adjAnim ? undefined : 'none');
      } else {
        // noop: no dataset rebuild, but refresh meta and annotations then redraw so annotation
        // values (supersonic limit, max ordinate) are current if result order changed.
        chartDefs.forEach(def => {
          const subEl = document.getElementById(def.id)?.closest('.chart-panel')?.querySelector('.chart-subtitle');
          /* istanbul ignore else -- .chart-subtitle is always present inside .chart-panel */
          if (subEl) subEl.textContent = def.subtitle;
          const meta = _chartMeta[def.id];
          meta.results = results;
          meta.annotations.splice(0, meta.annotations.length, ...def.annotations);
          charts[def.id].update('none');
        });
        const adjMeta = _chartMeta.adjustChart;
        adjMeta.results = results;
        adjMeta.annotations.splice(0, adjMeta.annotations.length, ...sonicAnn);
        charts.adjustChart.update('none');
      }
    } else {
      cc.innerHTML = '';
      destroyCharts();
      renderStatCards(results, cc, sys);

      chartDefs.forEach(def => {
        cc.insertAdjacentHTML('beforeend', `
          <div class="chart-panel">
            <div class="chart-header">
              <div>
                <div class="chart-title">${def.title}</div>
                <div class="chart-subtitle">${def.subtitle}</div>
              </div>
              <button class="export-btn" data-chart-id="${def.id}">PNG</button>
            </div>
            <div class="chart-wrap"><canvas id="${def.id}"></canvas></div>
          </div>`);
        cc.querySelector('.chart-panel:last-child .export-btn')
          ?.addEventListener('click', () => onExportPNG?.(def.id));

        const datasets = _buildTrajectoryDatasets(def, results, sys);
        _chartMeta[def.id] = { results, annotations: def.annotations, unitSystem: sys };
        const canvas = document.getElementById(def.id);
        charts[def.id] = new ChartCtor(canvas.getContext('2d'), buildChartConfig(def, datasets, results, { unitSystem: sys }));
        _attachTouchForwarder(canvas);
      });

      // MH-1: Elevation adjustment chart — dual y-axis (MOA left, MRAD right)
      cc.insertAdjacentHTML('beforeend', `
        <div class="chart-panel">
          <div class="chart-header">
            <div>
              <div class="chart-title">ELEVATION ADJUSTMENT</div>
              <div class="chart-subtitle">click-up (MOA / MRAD) vs range</div>
            </div>
            <button class="export-btn" data-chart-id="adjustChart">PNG</button>
          </div>
          <div class="chart-wrap"><canvas id="adjustChart"></canvas></div>
        </div>`);
      cc.querySelector('.chart-panel:last-child .export-btn')
        ?.addEventListener('click', () => onExportPNG?.('adjustChart'));

      const adjDatasets = _buildAdjustmentDatasets(results, sys);
      const adjAnns = [...sonicAnn];
      _chartMeta.adjustChart = { results, annotations: adjAnns, unitSystem: sys };
      const adjCanvas = document.getElementById('adjustChart');
      const adjDef = {
        id: 'adjustChart',
        annotations: adjAnns,
        scales: {
          x:     { type: 'linear', ...axisStyle(`Range (${rUnit})`), grid: { color: 'rgba(30,48,64,0.6)' } },
          yMoa:  { type: 'linear', position: 'left',  ...axisStyle('MOA'),  grid: { color: 'rgba(30,48,64,0.6)' } },
          yMrad: { type: 'linear', position: 'right', ...axisStyle('MRAD'), grid: { drawOnChartArea: false } },
        },
      };
      charts.adjustChart = new ChartCtor(adjCanvas.getContext('2d'), buildChartConfig(adjDef, adjDatasets, results, { unitSystem: sys }));
      _attachTouchForwarder(adjCanvas);

      _observeChartCanvases(TRAJECTORY_CHART_IDS);
    }

    // Compare-mode legends wrap on small screens; extra height leaves room for "Trans." labels
    for (const id of ['dropChart', 'velocityChart']) {
      document.getElementById(id).parentElement.classList.toggle('chart-wrap-compare', results.length > 1);
    }
  }

  return results;
}

// ── State helpers (shared with sweep.js & tests) ──────────────────────────────

export function _getChartState() {
  return {
    charts,
    _chartMeta,
    crosshairIndex,
    crosshairPinned,
    _visibleChartIds,
    _dirtyCrosshairCharts,
  };
}

export function _setCharts(c) {
  charts = c;
}

export function _setChartEntry(id, chart, meta) {
  charts[id] = chart;
  _chartMeta[id] = meta;
}

export function _getChartMeta(id) {
  return _chartMeta[id];
}

export function _resetReadoutCache() {
  _readoutCache = null;
}

export function _resetChartState() {
  _cancelCrosshairRaf();
  _teardownChartObserver();
  _readoutCache = null;
  _activeUnitSystem = 'metric';
  charts = {};
  _chartMeta = {};
  crosshairIndex = null;
  crosshairPinned = false;
  _chartModPromise = null;
}
