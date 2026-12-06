import { applyMvSensitivity } from './mv-sens.js';
import { simulateAsync } from './physics/engine-async.ts';
import { TrajectoryInputError } from './physics/errors.ts';
import { _setSimulationError } from './prefs.js';
import { normalizeUnitSystem, toDisplay, unitLabel, readMetricInputValue } from './units.js';
import {
  _loadChart, _warmChart, _chartAnimation, _lineTension, buildChartConfig,
  resetCrosshairState, _resetReadoutCache, destroyCharts,
  _observeChartCanvases, _attachTouchForwarder, _getChartState,
  _setChartEntry, _getChartMeta, CHART_LOAD_ERROR_MSG, colorFor,
} from './charts.js';

// Five-step sweep color ramp (independent of bullet catalog colors)
export const SWEEP_COLORS = ['#00d4ff', '#4ADE80', '#f59e0b', '#f472b6', '#a78bfa'];

export const SWEEP_CHART_IDS = ['sweepDropChart', 'sweepWindChart', 'sweepVelChart'];

export const SWEEP_RANGES = {
  wind:        [0, 10, 20, 30, 40],
  altitude:    [0, 500, 1000, 2000, 3000],
  temperature: [0, 10, 20, 30, 40],
};

/** Per-step line dash for multi-bullet mode (index = sweepStepIndex). Step 0 is solid. */
export const SWEEP_STEP_DASHES = [[], [10, 4], [4, 4], [2, 3], [10, 3, 2, 3]];

/**
 * Build the simulation requests for a parameter sweep.
 * Accepts a single bullet ID string (legacy) or an array of IDs (multi-bullet).
 * Returns requests in bullet-major order: all steps for ids[0], then all for ids[1], etc.
 * With `getBulletById`, a bullet that has a custom drag table gets it on each of its
 * requests, as a normal run does; without a table the request keeps the drag model.
 */
export function buildSweepRequests(baseReq, sweepParam, bulletIdOrIds, getBulletById = null) {
  const values = SWEEP_RANGES[sweepParam] ?? SWEEP_RANGES.wind;
  const ids = typeof bulletIdOrIds === 'string' ? [bulletIdOrIds] : bulletIdOrIds;
  if (!ids || ids.length === 0) return [];
  return ids.flatMap(id => {
    const table = getBulletById?.(id)?.customDragTable;
    return values.map(v => {
      const r = { ...baseReq, bulletIds: [id] };
      if (table?.length) r.customDragTable = table;
      if (sweepParam === 'wind')        r.windSpeedKph   = v;
      if (sweepParam === 'altitude')    r.altitudeMeters = v;
      if (sweepParam === 'temperature') r.temperatureC   = v;
      return r;
    });
  });
}

/**
 * Pure: build legend items for multi mode from datasets + hidden state.
 * Returns bullet items (one per distinct bulletId) followed by step items (one per distinct step).
 */
export function buildSweepLegendItems(datasets, hidden, { stepSwatchColor = '#c8dde8', textColor = '#c8dde8' } = {}) {
  const bulletItems = [];
  const stepItems = [];
  const seenBullets = new Set();
  const seenSteps = new Set();

  for (const ds of datasets) {
    if (ds.bulletId !== undefined && !seenBullets.has(ds.bulletId)) {
      seenBullets.add(ds.bulletId);
      bulletItems.push({
        text:        ds.bulletName,
        fontColor:   textColor,
        fillStyle:   ds.borderColor,
        strokeStyle: ds.borderColor,
        lineWidth:   2,
        lineDash:    [],
        pointStyle:  'circle',
        hidden:      hidden.bullets.has(ds.bulletId),
        sweepLegend: { kind: 'bullet', bulletId: ds.bulletId },
      });
    }
    if (ds.sweepStepIndex !== undefined && !seenSteps.has(ds.sweepStepIndex)) {
      seenSteps.add(ds.sweepStepIndex);
      stepItems.push({
        text:        ds.sweepStepLabel,
        fontColor:   textColor,
        fillStyle:   'transparent',
        strokeStyle: stepSwatchColor,
        lineWidth:   2,
        lineDash:    SWEEP_STEP_DASHES[ds.sweepStepIndex % SWEEP_STEP_DASHES.length],
        pointStyle:  'line',
        hidden:      hidden.steps.has(ds.sweepStepIndex),
        sweepLegend: { kind: 'step', stepIndex: ds.sweepStepIndex },
      });
    }
  }

  return [...bulletItems, ...stepItems];
}

/** Pure: set ds.hidden on every dataset from hidden state; returns datasets. */
export function applySweepVisibility(datasets, hidden) {
  for (const ds of datasets) {
    if (ds.bulletId !== undefined) {
      ds.hidden = hidden.bullets.has(ds.bulletId) || hidden.steps.has(ds.sweepStepIndex);
    }
  }
  return datasets;
}

/** Render the 3 parameter sweep comparison charts (reusing instances in place). */
export async function renderSweepCharts(sweepResultsList, sweepParam, { onExportPNG, unitSystem = 'metric', signal } = {}) {
  const sys         = normalizeUnitSystem(unitSystem);
  const rUnit       = unitLabel('range', sys);
  const dUnit       = unitLabel('drop', sys);
  const drUnit      = unitLabel('drift', sys);
  const vUnit       = unitLabel('velocity', sys);
  const values      = SWEEP_RANGES[sweepParam] ?? SWEEP_RANGES.wind;
  const paramKind   = { wind: 'windSpeed', altitude: 'altitude', temperature: 'temp' }[sweepParam];
  const dispValues  = paramKind ? values.map(v => toDisplay(paramKind, v, sys)) : values;
  const labels      = {
    wind:        unitLabel('windSpeed', sys),
    altitude:    `${unitLabel('altitude', sys)} alt`,
    temperature: unitLabel('temp', sys),
  };
  const unit        = labels[sweepParam] ?? '';

  // Determine render mode from result tags
  const mode = sweepResultsList.some(r => (r.sweepBulletCount ?? 1) >= 2) ? 'multi' : 'single';
  const stepIndexOf = (r, i) => r.sweepStepIndex ?? i;

  // Subtitle
  let subtitle = `${sweepParam} sweep (${dispValues.join(', ')} ${unit})`;
  if (mode === 'multi') {
    const N = Math.max(...sweepResultsList.map(r => r.sweepBulletCount ?? 1));
    subtitle += ` · ${N} rounds`;
  }

  document.getElementById('emptyState').style.display = 'none';
  const rc = document.getElementById('resultsContainer');
  rc.style.display = 'flex';
  const cc = document.getElementById('chartContainer');

  resetCrosshairState();
  _resetReadoutCache();

  const sweepDefs = [
    { id: 'sweepDropChart', title: 'SWEEP — BULLET DROP', yLabel: `Drop (${dUnit})`,      key: 'dropCm',      unitKind: 'drop'     },
    { id: 'sweepWindChart', title: 'SWEEP — WIND DRIFT',  yLabel: `Drift (${drUnit}) [+ = right]`,    key: 'windDriftCm', unitKind: 'drift'    },
    { id: 'sweepVelChart',  title: 'SWEEP — VELOCITY',    yLabel: `Velocity (${vUnit})`,  key: 'velocityMps', unitKind: 'velocity' },
  ];

  let ChartCtor;
  try {
    ({ Chart: ChartCtor } = await _loadChart());
  } catch (_) {
    _setSimulationError(CHART_LOAD_ERROR_MSG);
    return false;
  }

  if (signal?.aborted) return false;

  const buildSweepDatasets = (def, sweepHidden) => {
    if (mode === 'single') {
      return sweepResultsList.map((r, i) => {
        const s = stepIndexOf(r, i);
        return {
          label:            `${dispValues[s]} ${unit}`,
          data:             r.points.map(p => ({
            x: toDisplay('range', p.rangeMeters, sys),
            y: toDisplay(def.unitKind, p[def.key], sys),
          })),
          borderColor:      SWEEP_COLORS[s % SWEEP_COLORS.length],
          backgroundColor:  'transparent',
          borderWidth:      2,
          pointRadius:      0,
          pointHoverRadius: 4,
          tension:          _lineTension(r.points),
        };
      });
    }

    // Multi mode — sweepHidden is always a live Set pair in this path
    const h = sweepHidden;
    return sweepResultsList.map((r, i) => {
      const s         = stepIndexOf(r, i);
      const bulletId  = r.bullet.id;
      const bulletName = r.bullet.name;
      return {
        label:            `${bulletName} · ${dispValues[s]} ${unit}`,
        bulletId,
        bulletName,
        sweepStepIndex:   s,
        sweepStepLabel:   `${dispValues[s]} ${unit}`,
        data:             r.points.map(p => ({
          x: toDisplay('range', p.rangeMeters, sys),
          y: toDisplay(def.unitKind, p[def.key], sys),
        })),
        borderColor:      colorFor(r.bullet),
        borderDash:       SWEEP_STEP_DASHES[s % SWEEP_STEP_DASHES.length],
        backgroundColor:  'transparent',
        borderWidth:      2,
        pointRadius:      0,
        pointHoverRadius: 4,
        tension:          _lineTension(r.points),
        hidden:           h.bullets.has(bulletId) || h.steps.has(s),
      };
    });
  };

  const { charts } = _getChartState();
  const canReuse = SWEEP_CHART_IDS.every(id =>
    charts[id] && document.getElementById(id) &&
    _getChartMeta(id).sweepMode === mode,
  );

  if (canReuse) {
    sweepDefs.forEach(def => {
      const subEl = document.getElementById(def.id).closest('.chart-panel').querySelector('.chart-subtitle');
      subEl.textContent = subtitle;
      const meta = _getChartMeta(def.id);
      const datasets = buildSweepDatasets(def, mode === 'multi' ? meta.sweepHidden : null);
      if (mode === 'multi') {
        applySweepVisibility(datasets, meta.sweepHidden);
      }
      meta.results = sweepResultsList;
      meta.unitSystem = sys;
      const anim = _chartAnimation(datasets);
      charts[def.id].data.datasets = datasets;
      charts[def.id].options.scales.x.title.text = `Range (${rUnit})`;
      charts[def.id].options.scales.y.title.text = def.yLabel;
      charts[def.id].options.animation = anim;
      charts[def.id].update(anim ? undefined : 'none');
    });
    return true;
  }

  cc.replaceChildren();
  destroyCharts();

  sweepDefs.forEach(def => {
    cc.insertAdjacentHTML('beforeend', `
      <div class="chart-panel">
        <div class="chart-header">
          <div>
            <div class="chart-title"></div>
            <div class="chart-subtitle"></div>
          </div>
          <button class="export-btn" data-chart-id="${def.id}">PNG</button>
        </div>
        <div class="chart-wrap"><canvas id="${def.id}"></canvas></div>
      </div>`);
    const panel = cc.querySelector('.chart-panel:last-child');
    panel.querySelector('.chart-title').textContent = def.title;
    panel.querySelector('.chart-subtitle').textContent = subtitle;
    panel.querySelector('.export-btn')
      ?.addEventListener('click', () => onExportPNG?.(def.id));

    const sweepHidden = { bullets: new Set(), steps: new Set() };
    const datasets = buildSweepDatasets(def, sweepHidden);
    const meta = { results: sweepResultsList, unitSystem: sys, sweepMode: mode };
    if (mode === 'multi') meta.sweepHidden = sweepHidden;
    const canvas = document.getElementById(def.id);
    const cfg = buildChartConfig(def, datasets, sweepResultsList, { unitSystem: sys });
    if (mode === 'multi') {
      // Chart.js calls generateLabels inside the constructor, before _setChartEntry,
      // so these callbacks must not read chart metadata. Chart reuse keeps this same
      // sweepHidden object on the metadata.
      const { labels: legendLabels } = cfg.options.plugins.legend;
      const textColor = legendLabels.color;
      legendLabels.generateLabels =
        chart => buildSweepLegendItems(chart.data.datasets, sweepHidden, { textColor });
      cfg.options.plugins.legend.onClick = (_e, item, legend) => {
        const { kind, bulletId, stepIndex } = item.sweepLegend;
        const set = kind === 'bullet' ? sweepHidden.bullets : sweepHidden.steps;
        const key = kind === 'bullet' ? bulletId : stepIndex;
        set.has(key) ? set.delete(key) : set.add(key);
        applySweepVisibility(legend.chart.data.datasets, sweepHidden);
        legend.chart.update();
      };
    }
    const chart = new ChartCtor(canvas.getContext('2d'), cfg);
    _setChartEntry(def.id, chart, meta);
    _attachTouchForwarder(canvas);
  });

  _observeChartCanvases(SWEEP_CHART_IDS);
  return true;
}

// Cancels the latest sweep for clearSweep. It is separate from the caller's
// signal, so clearing a sweep never cancels a trajectory run.
let _activeSweep = null;
// Cancels the redraw clearSweep started, so a late redraw of the old results
// cannot land on top of a newer sweep (or a newer Clear).
let _activeClear = null;

/** Signal for a new sweep: aborted by clearSweep, or when `outerSignal` aborts. */
function _startSweep(outerSignal) {
  _activeClear?.abort();
  const controller = new AbortController();
  if (outerSignal?.aborted) controller.abort();
  else outerSignal?.addEventListener('abort', () => controller.abort(), { once: true });
  _activeSweep = controller;
  return controller.signal;
}

/** Run a parameter sweep on the selected bullets and render sweep charts. */
export async function runSweep({
  selectedIds,
  lastReq = null,
  getBulletById,
  nextSignal = null,
  onExportPNG = null,
  onSweepStateChange = null,
  unitSystem = 'metric',
}) {
  if (!selectedIds || selectedIds.size === 0) return;
  _setSimulationError(null);
  const sys        = normalizeUnitSystem(unitSystem);
  const sweepParam = document.getElementById('sweepParam')?.value ?? 'wind';
  const btn        = document.getElementById('sweepBtn');
  if (btn) btn.querySelector('span').textContent = '⏳ SWEEPING...';

  const ids = [...selectedIds];

  const base = lastReq ?? {
    bulletIds:            ids,
    zeroRangeMeters:      readMetricInputValue(document.getElementById('zeroRange'), 'range', sys),
    maxRangeMeters:       readMetricInputValue(document.getElementById('maxRange'), 'range', sys),
    stepMeters:           readMetricInputValue(document.getElementById('step'), 'step', sys),
    windSpeedKph:         readMetricInputValue(document.getElementById('windSpeed'), 'windSpeed', sys),
    windDirectionDeg:     +document.getElementById('windDir').value,
    altitudeMeters:       readMetricInputValue(document.getElementById('altitude'), 'altitude', sys),
    temperatureC:         readMetricInputValue(document.getElementById('temperature'), 'temp', sys),
    sightHeightMm:        readMetricInputValue(document.getElementById('sightHeight'), 'sightHeight', sys),
    shootingAngleDegrees: +document.getElementById('shootingAngle').value,
    dragModel:            document.getElementById('dragModel').value,
    mvSensMps:            readMetricInputValue(document.getElementById('mvSens'), 'mvSens', sys, 0),
  };

  // Resolve bullets (filter out missing/null)
  const bullets = ids.map(id => [id, getBulletById?.(id)]).filter(([, b]) => b);

  if (bullets.length === 0) {
    if (btn) btn.querySelector('span').textContent = 'SWEEP';
    return;
  }

  if (bullets.length === 1) {
    // Legacy single path — G6: byte-for-byte equivalent
    const [[bulletId, bullet]] = bullets;
    const requests = buildSweepRequests(base, sweepParam, bulletId, getBulletById);

    _warmChart();
    const signal = _startSweep(nextSignal?.());
    let results;
    try {
      results = await Promise.all(
        requests.map(r => simulateAsync(
          applyMvSensitivity(bullet, r.mvSensMps, r.temperatureC),
          r,
          { signal },
        )),
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (btn) btn.querySelector('span').textContent = 'SWEEP';
      /* istanbul ignore else -- simulate only throws TrajectoryInputError */
      if (err instanceof TrajectoryInputError) console.warn('[sweep]', err.message);
      return;
    }
    if (signal.aborted) return;

    onSweepStateChange?.(true, results);
    await renderSweepCharts(results, sweepParam, { onExportPNG, unitSystem: sys, signal });
    if (signal.aborted) return;

    if (btn) btn.querySelector('span').textContent = 'SWEEP';
    const clearBtn = document.getElementById('clearSweepBtn');
    if (clearBtn) clearBtn.style.display = 'block';
    return;
  }

  // Multi path — 2 or more bullets
  const bulletCount = bullets.length;
  const requests = buildSweepRequests(base, sweepParam, bullets.map(([id]) => id), getBulletById);
  const S = SWEEP_RANGES[sweepParam]?.length ?? 5;

  _warmChart();
  const signal = _startSweep(nextSignal?.());
  const slots = new Array(requests.length).fill(null);
  let sawAbortError = false;
  const aborted = () => signal.aborted || sawAbortError;

  let rendering = null, dirty = false, renderFailed = false;

  const drain = async () => {
    while (dirty && !aborted()) {
      dirty = false;
      const snap = slots.filter(Boolean);
      const ok = await renderSweepCharts(snap, sweepParam, { onExportPNG, unitSystem: sys, signal });
      if (ok === false) { renderFailed = true; break; }
    }
    rendering = null;
  };

  const scheduleRender = () => {
    dirty = true;
    if (!rendering && !renderFailed) rendering = drain();
    return rendering;
  };

  const tasks = requests.map((r, k) => {
    const [, bullet] = bullets[Math.floor(k / S)];
    return simulateAsync(
      applyMvSensitivity(bullet, r.mvSensMps, r.temperatureC),
      r,
      { signal },
    ).then(
      result => {
        if (aborted()) return;
        slots[k] = { ...result, sweepStepIndex: k % S, sweepBulletCount: bulletCount };
        scheduleRender();
      },
      err => {
        if (err?.name === 'AbortError') {
          sawAbortError = true;
        } else if (err instanceof TrajectoryInputError) {
          console.warn('[sweep]', err.message);
        }
        /* istanbul ignore else -- non-TrajectoryInputError/non-AbortError leave slot null */
      },
    );
  });

  await Promise.allSettled(tasks);
  await rendering;

  if (aborted()) return;

  const final = slots.filter(Boolean);
  if (final.length === 0) {
    if (btn) btn.querySelector('span').textContent = 'SWEEP';
    return;
  }

  onSweepStateChange?.(true, final);
  if (btn) btn.querySelector('span').textContent = 'SWEEP';
  const clearBtn = document.getElementById('clearSweepBtn');
  if (clearBtn) clearBtn.style.display = 'block';
}

/** Cancel any running sweep, exit sweep mode and re-render the previous results if present. */
export async function clearSweep({
  lastResults = [],
  lastReq = null,
  renderResults = null,
  onSweepStateChange = null,
} = {}) {
  _activeSweep?.abort();
  _activeClear?.abort();
  const clearController = new AbortController();
  _activeClear = clearController;
  const sweepBtnLabel = document.getElementById('sweepBtn')?.querySelector('span');
  if (sweepBtnLabel) sweepBtnLabel.textContent = 'SWEEP';
  onSweepStateChange?.(false, null);
  const clearBtn = document.getElementById('clearSweepBtn');
  if (clearBtn) clearBtn.style.display = 'none';
  if (lastResults.length && renderResults) {
    await renderResults(lastResults, lastReq ?? {}, clearController.signal);
    return;
  }
  // Nothing to go back to (Sweep was run before any simulation): drop the sweep charts.
  resetCrosshairState();
  destroyCharts();
  document.getElementById('chartContainer')?.replaceChildren();
  const emptyState = document.getElementById('emptyState');
  if (emptyState) emptyState.style.display = '';
  const resultsContainer = document.getElementById('resultsContainer');
  if (resultsContainer) resultsContainer.style.display = 'none';
}
