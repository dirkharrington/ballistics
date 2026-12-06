import BULLET_CATALOG from 'virtual:bullet-catalog';
import { decodeState, URL_CB_KEY, MAX_URL_CB, decodeCbRaw, buildShareQuery } from './url-state.js';
import { TrajectoryInputError } from './physics/errors.ts';
import {
  simulateAsync, solveBCAsync, solveTruedMVAsync, solveTruedBCAsync,
  energyProfileAsync, prewarmPhysicsWorker,
} from './physics/engine-async.ts';
import {
  MAX_CUSTOM_BULLETS, loadCustomBullets, saveCustomBullets,
  mergeCatalog, isCustomBulletId, toBullet, isValidCustomBulletRecord,
} from './custom-bullets.js';
import {
  PREF_DEFAULTS,
  loadAutoComputePref, saveAutoComputePref,
  savePrefs as _savePrefs, loadPrefs, initThemeToggle as _initThemeToggle,
  escapeHtml, computeAdjustments, showToast, clearToastTimers, _setSimStatus, _setSimulationError,
  pushRecentCombo,
} from './prefs.js';
import {
  HEX_COLOR_RE, _warmChart,
  resetCrosshairState, toggleReadoutPin,
  renderCharts, syncModelPill, _applyChartTheme, _getChartState, _resetChartState,
} from './charts.js';
import {
  renderTable, onSortHeaderClick,
  _cancelTableChunkRaf, setTablePendingResults,
  flushTableIfDirty, clearTableDirty, getTableResults, _resetTableState,
} from './table.js';
import {
  UNIT_SYSTEMS, normalizeUnitSystem, setUnitSystemState,
  loadUnitSystem, saveUnitSystem, readMetricInputValue,
} from './units.js';
import { importNoticeLines } from './provenance.js';
import { ATMOSPHERIC_PRESETS } from './presets.js';
import { syncClickCustomVisibility } from './clicks.js';
import { validateMvSens, applyMvSensitivity, showMvSensError } from './mv-sens.js';
import {
  syncUnitToggleUI, captureUnitInputs, applyUnitInputs,
  syncInitialNonPrefUnitInputs, setInputVal, setMetricInputVal,
} from './unit-dom.js';
import { initProfileBar } from './profile-bar.js';
import { createCustomBulletFormController } from './custom-bullet-form.js';
import { createBulletSelectorController } from './bullet-selector.js';
import {
  readEnvExtras, syncAdvancedParamGroups, validateCoreParams,
  resetParameterInputs, readCurrentState,
} from './params-form.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const MAX_SELECTED_BULLETS = 5;

const IO_LOAD_ERROR_MSG           = "Couldn't load export/import tools. Check your connection and try again.";
const TOOLS_LOAD_ERROR_MSG        = "Couldn't load the tools module. Check your connection and try again.";
const DRAG_CSV_LOAD_ERROR_MSG     = "Couldn't load CSV parser. Check your connection and try again.";
const SWEEP_LOAD_ERROR_MSG        = "Couldn't load parameter sweep tools. Check your connection and try again.";
const DRAG_PREVIEW_LOAD_ERROR_MSG = "Couldn't load the drag curve preview. Check your connection and try again.";
const VIEW3D_LOAD_ERROR_MSG       = "Couldn't load the 3D trajectory view. Check your connection and try again.";
const APP_STORAGE_PREFIXES        = Object.freeze(['bv_', 'ballistics']);

// ── Debounce utility with flush/cancel (PERF-23) ──────────────────────────────
function debounce(fn, delayMs) {
  let timerId = null;
  function debounced(ms = delayMs) {
    if (timerId !== null) clearTimeout(timerId);
    timerId = setTimeout(() => {
      timerId = null;
      fn();
    }, ms);
  }
  debounced.flush = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
      fn();
    }
  };
  debounced.cancel = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };
  return debounced;
}

// ── Module state ──────────────────────────────────────────────────────────────
let bullets = [];
let _bulletById = new Map();
let selectedIds = new Set();

function _syncBulletIndex(list) {
  _bulletById = new Map();
  for (const b of list) _bulletById.set(b.id, b);
}

/**
 * Normalize a bullet name for anti-spoof comparison (S25-10).
 * Applies NFKC normalization, strips Default_Ignorable_Code_Point formatting chars,
 * collapses whitespace, and lowercases.
 */
export function _normalizeName(name) {
  return name
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function _rebuildBullets() {
  return [
    ...mergeCatalog(getBuiltInBullets(), customForm.getRecords()),
    ...sharedRecords.map(r => ({ ...toBullet(r), source: 'shared' })),
  ];
}

let lastResults = [];
let _dopeDirty = false;
let _pendingDopeReq = null;
let _toolCardsCleared = false;
let _view3dMod = null;
let _view3dDirty = false;
let _view3dFocalId = null;
let _view3dPendingReq = null;
let activeTab = 'charts';
let _busyToken = 0;

// Sweep state (MH-4 — implementation lazy-loaded via app/sweep.js)
let sweepMode        = false;
let sweepResults     = null;
const _sweepTokens   = new Set(); // busy tokens of the sweeps still running
let lastReq         = null;
let _resultsImported = false;
let sharedRecords    = [];

// Global unit system (ENH-3)
let unitSystem   = UNIT_SYSTEMS.METRIC;
const _setMetricVal = (id, kind, val) => setMetricInputVal(id, kind, val, unitSystem);

async function setUnitSystem(nextSys, { persist = true } = {}) {
  const target = normalizeUnitSystem(nextSys);
  const prev   = unitSystem;
  if (target === prev) return target;

  // Capture canonical metric values before switching unitSystem
  const captured = captureUnitInputs(prev);

  unitSystem = target;
  if (persist) {
    saveUnitSystem(unitSystem);
  } else {
    setUnitSystemState(unitSystem);
  }
  syncUnitToggleUI(unitSystem);
  applyUnitInputs(captured, unitSystem);

  if (bullets.length > 0 && document.getElementById('bulletList')) {
    renderBulletList();
  }
  if (_toolsInitialized) {
    const toolsMod = await _loadTools();
    toolsMod.setToolsUnitSystem(unitSystem);
    if (sweepMode && sweepResults) _renderToolCards(toolsMod, lastResults, _reqForResults(), unitSystem);
  }
  if (sweepMode && sweepResults) {
    const sweepParam = document.getElementById('sweepParam')?.value ?? 'wind';
    await renderSweepCharts(sweepResults, sweepParam);
    _view3dMod?.setView3DUnitSystem(unitSystem);
  } else if (lastResults.length > 0) {
    await renderResults(lastResults, _reqForResults(), unitSystem, { preserveView3dCamera: true });
  } else {
    _view3dMod?.setView3DUnitSystem(unitSystem);
  }
  syncUrl();
  return unitSystem;
}

function toggleUnitSystem() {
  const next = unitSystem === UNIT_SYSTEMS.IMPERIAL ? UNIT_SYSTEMS.METRIC : UNIT_SYSTEMS.IMPERIAL;
  return setUnitSystem(next, { persist: true });
}

// Memoised lazy chunk loaders (PERF-28 + ENH-7).
// Each evicts its cached promise on rejection so subsequent actions can retry.
const _lazyModPromises = { io: null, tools: null, dragCsv: null, sweep: null, dragPreview: null, view3d: null };
let _toolsInitialized = false;

function _lazyLoad(key, loadFn) {
  if (!_lazyModPromises[key]) {
    _lazyModPromises[key] = loadFn().catch(err => {
      _lazyModPromises[key] = null;
      throw err;
    });
  }
  return _lazyModPromises[key];
}

function _loadIo()          { return _lazyLoad('io',          () => import('./io.js')); }
function _loadTools()       { return _lazyLoad('tools',       () => import('./tools.js')); }
function _loadDragCsv()     { return _lazyLoad('dragCsv',     () => import('./drag-csv.js')); }
function _loadSweep()       { return _lazyLoad('sweep',       () => import('./sweep.js')); }
function _loadDragPreview() { return _lazyLoad('dragPreview', () => import('./drag-preview.js')); }
function _loadView3d()      { return _lazyLoad('view3d',      () => import('./view3d.js')); }

async function _ensureView3dLoaded() {
  const view3dMod = await _loadView3d();
  _view3dMod = view3dMod;
  return view3dMod;
}

function _syncView3dBulletSelect(results) {
  const select = document.getElementById('view3dBulletSelect');
  if (!select) return;
  select.replaceChildren();
  if (!Array.isArray(results) || results.length === 0) {
    _view3dFocalId = null;
    return;
  }
  for (const r of results) {
    const opt = document.createElement('option');
    opt.value = r.bullet.id;
    opt.textContent = r.bullet.name;
    select.appendChild(opt);
  }
  if (!_view3dFocalId || !results.some(r => r.bullet.id === _view3dFocalId)) {
    _view3dFocalId = results[0].bullet.id;
  }
  select.value = _view3dFocalId;
}

async function _flushView3d(results, req, sys, { preserveCamera = false } = {}) {
  try {
    const view3dMod = await _ensureView3dLoaded();
    _view3dDirty = false;
    view3dMod.renderView3D(results, req, {
      focalBulletId: _view3dFocalId,
      showOthers: Boolean(document.getElementById('view3dShowOthers')?.checked),
      unitSystem: sys,
      preserveCamera,
    });
  } catch (_) {
    _setSimulationError(VIEW3D_LOAD_ERROR_MSG);
  }
}

function _clearView3d() {
  _syncView3dBulletSelect([]);
  _view3dPendingReq = null;
  _view3dDirty = true;
  if (_view3dMod && document.getElementById('view3dPanel')?.classList.contains('active')) {
    _view3dDirty = false;
    _view3dMod.renderView3D([], {}, { unitSystem });
  }
}

/** The request lastResults were computed from; `{}` for imported results. */
function _reqForResults() {
  return _resultsImported ? {} : lastReq ?? {};
}

async function _withIo(fn) {
  let io;
  try {
    io = await _loadIo();
  } catch (_) {
    _setSimulationError(IO_LOAD_ERROR_MSG);
    return;
  }
  return fn(io);
}

async function _withSweep(fn) {
  let sweepMod;
  try {
    sweepMod = await _loadSweep();
  } catch (_) {
    _setSimulationError(SWEEP_LOAD_ERROR_MSG);
    return;
  }
  return fn(sweepMod);
}

/** First selected bullet + the last simulation request, for MV truing (S23-4). */
function _getTruingContext() {
  const id = [...selectedIds][0];
  const baseBullet = id ? _bulletById.get(id) : null;
  if (!baseBullet || !lastReq) return null;
  const req = baseBullet.customDragTable?.length
    ? { ...lastReq, customDragTable: baseBullet.customDragTable }
    : lastReq;
  return { baseBullet, bullet: baseBullet, req };
}

function _getBcPrefillContext() {
  const id = [...selectedIds][0];
  const bullet = id ? _bulletById.get(id) : null;
  if (!bullet) return null;
  return {
    bullet,
    altitudeMeters: readMetricInputValue(document.getElementById('altitude'), 'altitude', unitSystem, 0),
    temperatureC:   readMetricInputValue(document.getElementById('temperature'), 'temp', unitSystem, 15),
  };
}

async function _ensureToolsLoaded() {
  const toolsMod = await _loadTools();
  if (!_toolsInitialized) {
    _toolsInitialized = true;
    toolsMod.initTools();
    toolsMod.initDopeCard();
    toolsMod.initRangeCard();
    toolsMod.initBcSolver(solveBCAsync, _getBcPrefillContext);
    toolsMod.initMpbrTool();
    toolsMod.initFrhpTool();
    toolsMod.initEffectiveRangeTool(energyProfileAsync);
    toolsMod.initMvTruing({
      getContext: _getTruingContext,
      solveTruedMV: solveTruedMVAsync,
      saveTrued: (baseBullet, mvMps) => customForm.saveTruedBullet(toolsMod.truedBulletFields(baseBullet, mvMps), baseBullet),
    });
    toolsMod.initBcTruing({
      getContext: _getTruingContext,
      solveTruedBC: solveTruedBCAsync,
      saveTrued: (baseBullet, bc, dragModel) => customForm.saveTruedBullet(toolsMod.truedBcBulletFields(baseBullet, bc, dragModel), baseBullet),
    });
  }
  toolsMod.setToolsUnitSystem(unitSystem);
  return toolsMod;
}

// Input persistence cache & debouncers (PERF-23 / ENH-6)
let _lastSavedPrefs = new Map();
function savePrefs() {
  return _savePrefs(selectedIds, _lastSavedPrefs, unitSystem);
}

const _persistInputs = debounce(() => { savePrefs(); syncUrl(); }, 200);
const _scheduleAutoCompute = debounce(() => {
  if (_isAutoComputeEnabled() && selectedIds.size > 0) {
    runSimulation();
  }
}, 250);
const _limitReachedTimers = new Map();

// Stale-run cancellation controller (PERF-18)
let _simAbortController = null;

function _nextSimSignal() {
  if (_simAbortController) _simAbortController.abort();
  _simAbortController = new AbortController();
  return _simAbortController.signal;
}

// ── Built-in bullet catalog — sourced from bullets.yaml via virtual:bullet-catalog ──
function getBuiltInBullets() {
  return BULLET_CATALOG;
}

// ── Extracted UI controllers (S27-6) ──────────────────────────────────────────
const customForm = createCustomBulletFormController({
  getBuiltInBullets,
  getBullets: () => bullets,
  getBulletById: id => _bulletById.get(id),
  isSelected: id => selectedIds.has(id),
  rebuildCatalog: () => {
    bullets = _rebuildBullets();
    _syncBulletIndex(bullets);
  },
  renderBulletList: () => bulletSelector.renderBulletList(),
  loadDragCsv: _loadDragCsv,
  dragCsvErrorMsg: DRAG_CSV_LOAD_ERROR_MSG,
  loadDragPreview: _loadDragPreview,
  isDragPreviewLoaded: () => Boolean(_lazyModPromises.dragPreview),
  dragPreviewErrorMsg: DRAG_PREVIEW_LOAD_ERROR_MSG,
});

const bulletSelector = createBulletSelectorController({
  getBullets: () => bullets,
  getBulletById: id => _bulletById.get(id),
  getSelectedIds: () => selectedIds,
  getCustomCount: () => customForm.getRecords().length,
  getStorageStatus: () => customForm.getStorageStatus(),
  getUnitSystem: () => unitSystem,
  maxSelectedBullets: MAX_SELECTED_BULLETS,
  onToggleBullet: toggleBullet,
  onClearSelection: clearSelection,
  onEditCustom: openCustomBulletEdit,
  onDeleteCustom: requestCustomBulletDelete,
  onSaveShared: saveSharedBullet,
  clearPendingDelete: () => customForm.clearPendingDelete(),
  onSelectionSynced: () => {
    customForm.clearPendingDelete();
    if (_toolsInitialized) _loadTools().then(m => m.refreshBcTruing());
  },
});

// ── Compute trajectories client-side for all selected bullet IDs ──────────────
async function computeClientSide(req, signal) {
  const promises = req.bulletIds.map(id => {
    const bullet = _bulletById.get(id);
    if (!bullet) return null;
    const resolved = applyMvSensitivity(
      bullet, req.mvSensMps, req.temperatureC,
    );
    const bulletReq = bullet.customDragTable?.length
      ? { ...req, customDragTable: bullet.customDragTable }
      : req;
    return signal ? simulateAsync(resolved, bulletReq, { signal }) : simulateAsync(resolved, bulletReq);
  });
  const results = await Promise.all(promises.filter(Boolean));
  return results;
}

// ── Bullet list UI delegation (controller: app/bullet-selector.js) ──────────
function filterBulletList() { bulletSelector.filterBulletList(); }
function renderBulletList() { bulletSelector.renderBulletList(); }

function _isAutoComputeEnabled() {
  const el = document.getElementById('autoComputeToggle');
  return Boolean(el && el.checked);
}

/** Leave sweep mode: forget the sweep results, hide Clear Sweep and restore the Sweep label. */
function _resetSweepState() {
  sweepMode = false;
  sweepResults = null;
  _resetSweepLabel();
  const clearBtn = document.getElementById('clearSweepBtn');
  if (clearBtn) clearBtn.style.display = 'none';
}

/** A sweep cut short by a run or a deselect never reaches its own label reset. */
function _resetSweepLabel() {
  const label = document.querySelector('#sweepBtn span');
  if (label) label.textContent = 'SWEEP';
}

function _syncAutoComputeAfterSelectionChange() {
  if (selectedIds.size > 0) {
    if (_isAutoComputeEnabled()) _scheduleAutoCompute(50);
  } else {
    _scheduleAutoCompute.cancel();
    if (_isAutoComputeEnabled() && (lastResults.length > 0 || sweepMode || _sweepTokens.size > 0)) {
      // Cancel a running sweep (or run) so it cannot redraw charts with nothing selected.
      _simAbortController?.abort();
      lastResults = [];
      _syncExportAvailability();
      _resetSweepState();
      resetCrosshairState();
      const emptyEl = document.getElementById('emptyState');
      if (emptyEl) emptyEl.style.display = '';
      const rc = document.getElementById('resultsContainer');
      if (rc) rc.style.display = 'none';
      _clearToolCards();
      _clearView3d();
    }
  }
}

/** Draw every Tools card that is built from simulation results; `null` results empty them. */
function _renderToolCards(toolsMod, results, req, sys) {
  toolsMod.renderDopeCard(results, req, sys);
  toolsMod.renderRangeCard(results, req, sys);
  toolsMod.renderMpbrTool(results, sys);
  toolsMod.renderFrhpTool(results, req, sys);
  toolsMod.renderEffectiveRangeTool(results, sys);
}

/** Empty those cards, including any render still deferred until the Tools tab opens. */
function _clearToolCards() {
  _toolCardsCleared = true;
  if (!_toolsInitialized) return;
  _loadTools().then(m => {
    _renderToolCards(m, null, {}, unitSystem);
    m.refreshBcTruing();
  });
}

function toggleBullet(id) {
  if (selectedIds.has(id)) {
    selectedIds.delete(id);
  } else {
    if (selectedIds.size >= MAX_SELECTED_BULLETS) {
      const card = document.getElementById('card-' + id);
      if (card) {
        const prevTimer = _limitReachedTimers.get(id);
        if (prevTimer !== undefined) clearTimeout(prevTimer);
        card.classList.add('bullet-card--limit-reached');
        const tid = setTimeout(() => {
          _limitReachedTimers.delete(id);
          card.classList.remove('bullet-card--limit-reached');
        }, 600);
        _limitReachedTimers.set(id, tid);
      }
      const msg = `Maximum ${MAX_SELECTED_BULLETS} rounds can be selected at once`;
      _setSimStatus(msg);
      showToast(msg);
      return;
    }
    selectedIds.add(id);
  }
  bulletSelector.syncSingleBulletCard(id);
  savePrefs();
  syncUrl();
  updateSweepButtonVisibility();
  _syncAutoComputeAfterSelectionChange();
}

function updateBulletCards() { bulletSelector.updateBulletCards(); }

function clearSelection() {
  selectedIds.clear();
  updateBulletCards();
  savePrefs();
  syncUrl();
  updateSweepButtonVisibility();
  _syncAutoComputeAfterSelectionChange();
  _setSimStatus('Selection cleared.');
}

function syncSelectionMeta() { bulletSelector.syncSelectionMeta(); }

// ── Simulation ────────────────────────────────────────────────────────────────
const EMPTY_DEFAULT_TEXT = 'Select rounds to compute trajectories';
const EMPTY_BUSY_TEXT    = 'Computing trajectories…';

function _beginBusy() {
  const token = ++_busyToken;
  const bar = document.getElementById('computeProgress');
  if (bar) bar.classList.add('active');
  const statusEl = document.getElementById('modelStatus');
  statusEl.setAttribute('aria-busy', 'true');
  statusEl.dataset.busy = 'true';
  const emptyP = document.querySelector('#emptyState p');
  if (emptyP) emptyP.textContent = EMPTY_BUSY_TEXT;
  return token;
}

function _endBusy(token) {
  if (token !== _busyToken) return;
  const bar = document.getElementById('computeProgress');
  if (bar) bar.classList.remove('active');
  const statusEl = document.getElementById('modelStatus');
  statusEl.removeAttribute('aria-busy');
  delete statusEl.dataset.busy;
  const emptyP = document.querySelector('#emptyState p');
  if (emptyP) emptyP.textContent = EMPTY_DEFAULT_TEXT;
}

function _closeExportDropdown({ restoreFocus = false } = {}) {
  document.querySelectorAll('.export-dropdown.open')
    .forEach(d => d.classList.remove('open'));
  const toggle = document.querySelector('.export-toggle');
  if (toggle) {
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  }
}

function _syncExportAvailability() {
  const hasResults = lastResults.length > 0;
  const toggle = document.querySelector('.export-toggle');
  if (toggle) {
    toggle.disabled = !hasResults;
    if (!hasResults) _closeExportDropdown();
  }
  const exportBtn = document.getElementById('exportCsvBtn');
  if (exportBtn) exportBtn.style.display = hasResults ? '' : 'none';
}

function resetParameters() {
  resetParameterInputs(unitSystem);
  const presetSel = document.getElementById('atmoPreset');
  if (presetSel) presetSel.value = '';
  showMvSensError('');
  _setSimulationError(null);
  syncModelPill(PREF_DEFAULTS.dragModel);
  syncAdvancedParamGroups();
  savePrefs();
  syncUrl();
  if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
  showToast('Parameters reset to defaults');
}

async function runSimulation() {
  if (selectedIds.size === 0) { return; }
  _clearImportNotice();
  _scheduleAutoCompute.cancel();
  _persistInputs.flush();
  _setSimulationError(null);

  const extras = readEnvExtras(unitSystem);
  if (extras.error) { _setSimulationError(extras.error); return; }

  const mvSensCheck = validateMvSens(document.getElementById('mvSens')?.value, unitSystem);
  if (showMvSensError(mvSensCheck.ok ? '' : mvSensCheck.error)) return;
  const mvSensMps = mvSensCheck.value
    ? readMetricInputValue(document.getElementById('mvSens'), 'mvSens', unitSystem, 0)
    : 0;

  const get = id => document.getElementById(id);
  const req = {
    bulletIds:                [...selectedIds],
    zeroRangeMeters:          readMetricInputValue(get('zeroRange'),   'range',       unitSystem, 0),
    maxRangeMeters:           readMetricInputValue(get('maxRange'),    'range',       unitSystem, 0),
    stepMeters:               readMetricInputValue(get('step'),        'step',        unitSystem, 0),
    windSpeedKph:             readMetricInputValue(get('windSpeed'),   'windSpeed',   unitSystem, 0),
    windDirectionDeg:         +get('windDir').value,
    altitudeMeters:           readMetricInputValue(get('altitude'),    'altitude',    unitSystem, 0),
    temperatureC:             readMetricInputValue(get('temperature'), 'temp',        unitSystem, 0),
    sightHeightMm:            readMetricInputValue(get('sightHeight'), 'sightHeight', unitSystem, 0),
    shootingAngleDegrees:     +get('shootingAngle').value,
    dragModel:                get('dragModel').value,
    mvSensMps,
    ...extras.fields,
  };
  const coreError = validateCoreParams(req);
  if (coreError) {
    _setSimulationError(coreError);
    _setSimStatus(`Simulation failed: ${coreError}`);
    return;
  }

  _setSimStatus('Computing trajectories…');
  _warmChart();

  const busyToken = _beginBusy();
  const signal = _nextSimSignal();
  _resetSweepLabel(); // this run cancels any sweep still running, which never resets its own label
  try {
    const results = await computeClientSide(req, signal);
    if (signal.aborted) { _endBusy(busyToken); return; }
    requestAnimationFrame(() => {
      if (signal.aborted) { _endBusy(busyToken); return; }
      _resetSweepState(); // these results replace whatever the sweep drew
      lastReq = req;
      _resultsImported = false;
      lastResults = results;
      pushRecentCombo([...selectedIds], _bulletById);
      _renderRecentPanel();
      updateSweepButtonVisibility();
      _syncExportAvailability();
      _setSimStatus(`Trajectories ready. ${results.length} result${results.length === 1 ? '' : 's'} computed.`);
      Promise.resolve(renderResults(results, req)).finally(() => _endBusy(busyToken));
    });
  } catch (err) {
    _endBusy(busyToken);
    if (err?.name === 'AbortError') return;
    if (err instanceof TrajectoryInputError) {
      _setSimulationError(err.message);
      _setSimStatus(`Simulation failed: ${err.message}`);
    } else {
      console.error(err);
    }
  }
}

// ── Export & import delegation (lazy-loaded via app/io.js, PERF-28) ───────────
function exportCSV() {
  _closeExportDropdown();
  return _withIo(io => {
    if (!lastResults.length) return;
    io.exportCSV(lastResults, computeAdjustments, unitSystem, lastReq);
    showToast('Exported CSV');
  });
}

function exportJSON() {
  _closeExportDropdown();
  return _withIo(io => {
    if (!lastResults.length) return;
    io.exportJSON(lastResults);
    showToast('Exported JSON');
  });
}

/** Hide #importNotice and clear its contents. */
function _clearImportNotice() {
  const noticeEl = document.getElementById('importNotice');
  if (!noticeEl) return;
  noticeEl.hidden = true;
  noticeEl.replaceChildren();
}

/** Describe what an imported file corrected or withheld (textContent only). */
function _showImportNotice(results, correctedThisImport) {
  const lines = importNoticeLines(results, correctedThisImport);
  const noticeEl = document.getElementById('importNotice');
  if (!noticeEl || lines.length === 0) return;
  noticeEl.hidden = false;
  const children = lines.map(line => {
    const lineEl = document.createElement('p');
    lineEl.textContent = line;
    return lineEl;
  });
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.id = 'importNoticeDismiss';
  dismissBtn.textContent = 'Got it';
  dismissBtn.addEventListener('click', () => {
    _clearImportNotice();
    const focusTarget = document.getElementById('importJsonBtn') ?? document.body;
    focusTarget.focus();
  });
  noticeEl.replaceChildren(...children, dismissBtn);
}

function importResultsFromFile(file) {
  _clearImportNotice();
  return _withIo(io => io.importResultsFromFile(file, {
    hexColorRe: HEX_COLOR_RE,
    setError: _setSimulationError,
    onImported: async (sanitized, correctedThisImport) => {
      lastResults = sanitized;
      _resultsImported = true;
      try {
        await renderResults(sanitized, {});
      } catch (err) {
        lastResults = [];
        _syncExportAvailability();
        throw err;
      }
      _showImportNotice(sanitized, correctedThisImport);
      _syncExportAvailability();
    },
  }));
}

function exportMarkdown() {
  _closeExportDropdown();
  return _withIo(io => {
    if (!lastResults.length) return;
    io.exportMarkdown(lastResults, { computeAdjustments, escapeHtml, unitSystem });
    showToast('Exported Markdown');
  });
}

function exportPNG(chartId) {
  return _withIo(io => io.exportPNG(chartId));
}

// ── Mobile sidebar drawer toggle ──────────────────────────────────────────────
function openSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebarBackdrop').classList.add('open');
  document.getElementById('paramsToggle').setAttribute('aria-expanded', 'true');
  document.getElementById('sidebarCloseBtn').focus();
}

function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const shouldRestoreFocus = sidebar.contains(document.activeElement);
  sidebar.classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('open');
  const toggle = document.getElementById('paramsToggle');
  toggle.setAttribute('aria-expanded', 'false');
  if (shouldRestoreFocus) toggle.focus();
}

// ── Results & tab switching ───────────────────────────────────────────────────
async function renderResults(rawResults, req, activeUnits = unitSystem, { preserveView3dCamera = false, signal } = {}) {
  const sys     = normalizeUnitSystem(activeUnits);
  _toolCardsCleared = false;
  const results = await renderCharts(rawResults, req, { onExportPNG: exportPNG, unitSystem: sys, signal });
  if (signal?.aborted) return;

  // PERF-22: defer hidden-tab Data Table and DOPE card renders until their tab activates
  setTablePendingResults(results, sys);
  _pendingDopeReq = req;
  _dopeDirty = true;

  if (document.getElementById('dataPanel')?.classList.contains('active')) {
    clearTableDirty();
    renderTable(results, sys);
  }
  if (document.getElementById('toolsPanel')?.classList.contains('active')) {
    try {
      const toolsMod = await _ensureToolsLoaded();
      _dopeDirty = false;
      _renderToolCards(toolsMod, _toolCardsCleared ? null : results, req, sys);
      toolsMod.refreshBcTruing();
    } catch (_) {
      _setSimulationError(TOOLS_LOAD_ERROR_MSG);
    }
  }
  _syncView3dBulletSelect(results);
  _view3dPendingReq = req;
  _view3dDirty = true;
  if (document.getElementById('view3dPanel')?.classList.contains('active')) {
    await _flushView3d(results, req, sys, { preserveCamera: preserveView3dCamera });
  }
}

const TAB_ORDER = ['charts', 'data', 'tools', '3d'];

async function switchTab(name, el = null, { sync = true } = {}) {
  const prevTab = activeTab;
  const targetEl = el ?? document.getElementById('tab-' + name);
  activeTab = name;
  document.querySelectorAll('.tab').forEach(t => {
    const isTarget = t === targetEl;
    t.classList.toggle('active', isTarget);
    t.setAttribute('aria-selected', isTarget ? 'true' : 'false');
    t.setAttribute('tabindex', isTarget ? '0' : '-1');
  });
  document.getElementById('chartsPanel').classList.toggle('active', name === 'charts');
  document.getElementById('dataPanel').classList.toggle('active', name === 'data');
  document.getElementById('toolsPanel')?.classList.toggle('active', name === 'tools');
  document.getElementById('view3dPanel')?.classList.toggle('active', name === '3d');
  if (sync) syncUrl();
  if (prevTab === '3d' && name !== '3d') {
    _view3dMod?.pauseView3D();
  }
  // PERF-22: flush deferred renders when the user activates Data Table, Tools, or 3D View
  if (name === 'data') flushTableIfDirty();
  if (name === 'tools') {
    try {
      const toolsMod = await _ensureToolsLoaded();
      const pendingResults = getTableResults();
      if (_dopeDirty && pendingResults) {
        _dopeDirty = false;
        _renderToolCards(
          toolsMod, _toolCardsCleared ? null : pendingResults, _pendingDopeReq, unitSystem,
        );
      }
      toolsMod.refreshBcTruing();
    } catch (_) {
      _setSimulationError(TOOLS_LOAD_ERROR_MSG);
    }
  }
  if (name === '3d') {
    if (_view3dDirty) {
      await _flushView3d(lastResults, _view3dPendingReq ?? _reqForResults(), unitSystem);
    } else {
      try {
        const view3dMod = await _ensureView3dLoaded();
        view3dMod.initView3D();
        view3dMod.resumeView3D();
      } catch (_) {
        _setSimulationError(VIEW3D_LOAD_ERROR_MSG);
      }
    }
  }
}

// ── Sweep delegation (lazy-loads app/sweep.js on demand, ENH-7) ───────────────
function updateSweepButtonVisibility() {
  const sweepControls = document.getElementById('sweepControls');
  if (sweepControls) sweepControls.style.display = selectedIds.size > 0 ? 'block' : 'none';
}

function runSweep() {
  const busyToken = _beginBusy();
  _sweepTokens.add(busyToken);
  return _withSweep(sweepMod => sweepMod.runSweep({
    selectedIds,
    lastReq,
    getBulletById: id => _bulletById.get(id),
    nextSignal: _nextSimSignal,
    onExportPNG: exportPNG,
    unitSystem,
    onSweepStateChange: (mode, results) => {
      sweepMode = mode;
      sweepResults = results;
    },
  })).finally(() => {
    _sweepTokens.delete(busyToken);
    _endBusy(busyToken);
  });
}

function clearSweep() {
  return _withSweep(sweepMod => sweepMod.clearSweep({
    lastResults,
    lastReq: _reqForResults(),
    renderResults: (results, req, signal) => renderResults(results, req, unitSystem, { signal }),
    onSweepStateChange: (mode, results) => {
      sweepMode = mode;
      sweepResults = results;
    },
  }));
}

function renderSweepCharts(sweepResultsList, sweepParam) {
  return _withSweep(sweepMod => sweepMod.renderSweepCharts(sweepResultsList, sweepParam, {
    onExportPNG: exportPNG,
    unitSystem,
  }));
}

// ── URL state sharing ─────────────────────────────────────────────────────────
function currentState() {
  return readCurrentState({ selectedIds, unitSystem, activeTab });
}

function _selectedShareableCbRecords() {
  const customRecords = customForm.getRecords();
  const seenIds = new Set();
  const result = [];
  for (const b of bullets) {
    if (!selectedIds.has(b.id) || b.customDragTable || seenIds.has(b.id)) continue;
    seenIds.add(b.id);
    if (b.source === 'shared') {
      const rec = sharedRecords.find(r => r.id === b.id);
      if (rec) result.push(rec);
    } else {
      const rec = customRecords.find(r => r.id === b.id);
      if (rec) result.push(rec);
    }
  }
  return result;
}

function syncUrl() {
  const { query: qs } = buildShareQuery(location.search, currentState(), _selectedShareableCbRecords(), {
    urlPrefix: location.origin + location.pathname,
  });
  const url = `${location.pathname}?${qs}${location.hash}`;
  history.replaceState(history.state, '', url);
}

async function copyLink() {
  _persistInputs.flush();
  syncUrl();
  const cbRecords = _selectedShareableCbRecords();
  const { query: qs, embeddedCount } = buildShareQuery(location.search, currentState(), cbRecords, {
    urlPrefix: location.origin + location.pathname,
  });
  const url = location.origin + location.pathname + '?' + qs;
  const totalSelectedCustom = [...selectedIds].filter(isCustomBulletId).length;
  const omitted = totalSelectedCustom - embeddedCount;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      if (omitted > 0) {
        showToast(`Link copied. ${omitted} custom bullet${omitted > 1 ? 's' : ''} couldn't be included in the link.`);
      } else {
        showToast('Link copied');
      }
    } else {
      showToast("Couldn't copy. Use the link in the address bar.");
    }
  } catch {
    showToast("Couldn't copy. Use the link in the address bar.");
  }
}

function initThemeToggle() {
  return _initThemeToggle(
    theme => {
      _applyChartTheme(theme);
      _view3dMod?.applyView3DTheme(theme);
    },
    _initListenerController ? { signal: _initListenerController.signal } : {},
  );
}

// ── Init ──────────────────────────────────────────────────────────────────────
let _initListenerController = null;

function _renderRecentPanel() {
  bulletSelector.renderRecentPanel();
}

function _readStoredAppState() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (APP_STORAGE_PREFIXES.some(prefix => key.startsWith(prefix))) return true;
    }
    return false;
  } catch (_) {
    return null;
  }
}

function init() {
  const _hadStoredStateAtLoad = _readStoredAppState();
  if (_initListenerController) _initListenerController.abort();
  _initListenerController = new AbortController();
  const { signal } = _initListenerController;

  // Service Worker registration deferred until window 'load' (PERF-24)
  if ('serviceWorker' in navigator) {
    const registerSw = () => {
      navigator.serviceWorker.register(
        import.meta.env.BASE_URL + 'sw.js',
        { type: 'module', scope: import.meta.env.BASE_URL },
      )
        .catch(err => console.warn('SW registration failed:', err));
    };
    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true, signal });
    }
  }

  // Load saved preferences and URL params; URL takes per-key precedence over localStorage
  const fromUrl = decodeState(window.location.search);
  unitSystem = normalizeUnitSystem(fromUrl.params.units ?? loadUnitSystem());
  setUnitSystemState(unitSystem);
  syncUnitToggleUI(unitSystem);
  const merged  = { ...loadPrefs(), ...fromUrl.params };
  _setMetricVal('zeroRange',   'range',       merged.zero);
  _setMetricVal('maxRange',    'range',       merged.maxRange);
  _setMetricVal('windSpeed',   'windSpeed',   merged.wind);
  setInputVal('windDir',           merged.windDir);
  _setMetricVal('altitude',    'altitude',    merged.altitude);
  _setMetricVal('temperature', 'temp',        merged.temp);
  _setMetricVal('step',        'step',        merged.step);
  _setMetricVal('sightHeight', 'sightHeight', merged.sightHeight);
  setInputVal('shootingAngle',     merged.angle);
  setInputVal('dragModel',         merged.dragModel);
  setInputVal('clickValue',        merged.clickValue);
  setInputVal('clickValueCustom',  merged.clickValueCustom);
  syncClickCustomVisibility();
  _setMetricVal('mvSens',      'mvSens',      merged.mvSens);
  if (fromUrl.params.pressureHpa     != null) _setMetricVal('pressureHpa', 'pressure', fromUrl.params.pressureHpa);
  if (fromUrl.params.humidityPercent != null) setInputVal('humidityPercent', fromUrl.params.humidityPercent);
  const eotvosEl = document.getElementById('includeEotvos');
  if (eotvosEl && fromUrl.params.includeEotvos != null) eotvosEl.checked = Boolean(fromUrl.params.includeEotvos);

  syncInitialNonPrefUnitInputs(unitSystem);

  // UX-1 + S25-10 + ELEV-2: Load custom bullets, decode cb= shared bullets, rebuild catalog, show notice
  customForm.initCatalog();
  {
    const rawCbValues = new URLSearchParams(
      location.search.startsWith('?') ? location.search.slice(1) : location.search,
    ).getAll(URL_CB_KEY);
    const savedIds = new Set(customForm.getRecords().map(r => r.id));
    const builtInNamesLc = new Set(getBuiltInBullets().map(b => _normalizeName(b.name)));
    const seenSharedIds = new Set();
    const seenSharedNamesLc = new Set();
    const decoded = [];
    for (const cbVal of rawCbValues.slice(0, MAX_URL_CB)) {
      const rec = decodeCbRaw(cbVal);
      if (!rec) continue;
      if (!isValidCustomBulletRecord(rec)) continue;
      const normalizedNameLc = _normalizeName(rec.name);
      if (builtInNamesLc.has(normalizedNameLc)) continue;
      if (savedIds.has(rec.id)) continue;
      if (seenSharedIds.has(rec.id)) continue;
      if (seenSharedNamesLc.has(normalizedNameLc)) continue;
      seenSharedIds.add(rec.id);
      seenSharedNamesLc.add(normalizedNameLc);
      decoded.push(rec);
    }
    sharedRecords = decoded;
    bullets = _rebuildBullets();
    _syncBulletIndex(bullets);
  }
  customForm.renderPhysicsNotice(_hadStoredStateAtLoad, signal);

  // Restore bullet selection: URL params take precedence over saved prefs (capped at MAX_SELECTED_BULLETS)
  {
    let usedUrlBullets = false;
    if (fromUrl.bulletIds !== null) {
      const filtered = [...new Set(fromUrl.bulletIds.filter(id => _bulletById.has(id)))].slice(0, MAX_SELECTED_BULLETS);
      if (filtered.length > 0) {
        selectedIds = new Set(filtered);
        usedUrlBullets = true;
      }
    }
    if (!usedUrlBullets) {
      if (merged.selectedIds !== null) {
        const filtered = [...new Set(merged.selectedIds.filter(id => _bulletById.has(id)))].slice(0, MAX_SELECTED_BULLETS);
        selectedIds = new Set(filtered);
      } else {
        selectedIds = new Set();
        const firstBuiltIn = getBuiltInBullets()[0];
        /* istanbul ignore next -- getBuiltInBullets() always returns ≥1 bullet in tests */
        if (firstBuiltIn) selectedIds.add(firstBuiltIn.id);
      }
    }
  }
  renderBulletList();
  customForm.syncPanelAvailability();

  // Restore auto-compute toggle preference (default true)
  const autoToggle = document.getElementById('autoComputeToggle');
  if (autoToggle) {
    autoToggle.checked = loadAutoComputePref();
    autoToggle.addEventListener('change', () => {
      saveAutoComputePref(autoToggle.checked);
      if (!autoToggle.checked) _scheduleAutoCompute.cancel();
    }, { signal });
  }

  // Persist parameter changes automatically, sync URL, and schedule auto-compute
  const autoParamIds = [
    'zeroRange','maxRange','windSpeed','windDir','altitude','pressureHpa','temperature','humidityPercent',
    'step','sightHeight','mvSens','shootingAngle','dragModel','twistRate','latitudeDeg','azimuthDeg','includeEotvos',
  ];
  // Click-size changes persist but never trigger a recompute (DOPE re-renders itself)
  ['clickValue', 'clickValueCustom'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('input', _persistInputs, { signal });
    el.addEventListener('change', _persistInputs, { signal });
  });
  autoParamIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const onParamChange = () => {
      delete el.dataset.canonicalMetric;
      delete el.dataset.renderedDisplay;
      el.removeAttribute('aria-invalid');
      syncAdvancedParamGroups();
      _persistInputs();
      if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
    };
    el.addEventListener('input', onParamChange, { signal });
    el.addEventListener('change', onParamChange, { signal });
  });
  syncAdvancedParamGroups({ autoExpand: true });
  document.getElementById('resetParamsBtn')?.addEventListener('click', resetParameters, { signal });
  document.getElementById('dragModel')?.addEventListener('change', () => {
    syncModelPill(document.getElementById('dragModel').value);
  }, { signal });
  window.addEventListener('pagehide', () => _persistInputs.flush(), { signal });
  document.getElementById('unitToggle')?.addEventListener('click', () => {
    toggleUnitSystem();
  }, { signal });

  // S25-11: Atmospheric presets dropdown
  const presetSel = document.getElementById('atmoPreset');
  if (presetSel) {
    ATMOSPHERIC_PRESETS.forEach((p, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = p.label;
      presetSel.appendChild(opt);
    });
    presetSel.addEventListener('change', () => {
      if (!presetSel.value) return;
      const p = ATMOSPHERIC_PRESETS[+presetSel.value];
      if (!p) return;
      _setMetricVal('altitude',    'altitude', p.altM);
      _setMetricVal('temperature', 'temp',     p.tempC);
      _setMetricVal('pressureHpa', 'pressure', p.pressHpa);
      syncAdvancedParamGroups();
      _persistInputs();
      if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
    }, { signal });
    ['altitude', 'temperature', 'pressureHpa', 'humidityPercent'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        presetSel.value = '';
      }, { signal });
    });
  }

  // Bullet search, quick-filter chips, clear selection & recent combos
  bulletSelector.wireEvents(signal);

  // Static event listeners
  activeTab = 'charts';
  _syncExportAvailability();
  document.getElementById('exportCsvBtn')?.addEventListener('click', exportCSV, { signal });
  document.querySelector('.export-csv-btn')?.addEventListener('click', exportCSV, { signal });
  document.querySelector('.export-json-btn')?.addEventListener('click', exportJSON, { signal });
  document.querySelector('.export-md-btn')?.addEventListener('click', exportMarkdown, { signal });
  document.getElementById('importJsonBtn')?.addEventListener('click', () => {
    document.getElementById('importJsonFile')?.click();
  }, { signal });
  document.getElementById('importJsonFile')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    importResultsFromFile(file);
    e.target.value = '';
  }, { signal });
  document.querySelector('.export-toggle')?.addEventListener('click', function() {
    const dropdown = this.closest('.export-dropdown');
    const isOpen = dropdown.classList.toggle('open');
    this.setAttribute('aria-expanded', String(isOpen));
  }, { signal });
  document.addEventListener('click', e => {
    if (!e.target.closest('.export-dropdown')) {
      _closeExportDropdown();
    }
    const tipBtn = e.target.closest('.info-tip');
    if (tipBtn) {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = !tipBtn.classList.contains('tip-open');
      document.querySelectorAll('.info-tip.tip-open').forEach(b => b.classList.remove('tip-open'));
      if (willOpen) tipBtn.classList.add('tip-open');
    } else {
      document.querySelectorAll('.info-tip.tip-open').forEach(b => b.classList.remove('tip-open'));
    }
  }, { signal });
  document.getElementById('copyLinkBtn')?.addEventListener('click', copyLink, { signal });

  document.querySelector('#dataTable thead')?.addEventListener('click', e => {
    const th = e.target.closest('th[data-sort-key]');
    if (th) onSortHeaderClick(th.dataset.sortKey);
  }, { signal });

  // Mobile drawer & tabs
  document.getElementById('paramsToggle')?.addEventListener('click', openSidebar, { signal });
  document.getElementById('sidebarCloseBtn')?.addEventListener('click', closeSidebar, { signal });
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar, { signal });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.info-tip.tip-open')) {
      document.querySelectorAll('.info-tip.tip-open').forEach(b => b.classList.remove('tip-open'));
    }
    if (document.querySelector('.export-dropdown.open')) {
      _closeExportDropdown({ restoreFocus: true });
      return;
    }
    const sidebar = document.getElementById('sidebar');
    if (sidebar && sidebar.classList.contains('open')) closeSidebar();
  }, { signal });
  document.querySelector('.tabs')?.addEventListener('keydown', e => {
    const currentIdx = TAB_ORDER.findIndex(name => e.target?.id === 'tab-' + name);
    if (currentIdx === -1) return;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextName = TAB_ORDER[nextIdx];
    const nextEl = document.getElementById('tab-' + nextName);
    nextEl.focus();
    switchTab(nextName, nextEl);
  }, { signal });
  document.getElementById('tab-charts')?.addEventListener('click', function() { switchTab('charts', this); }, { signal });
  document.getElementById('tab-data')?.addEventListener('click', function() { switchTab('data', this); }, { signal });
  document.getElementById('tab-tools')?.addEventListener('click', function() { switchTab('tools', this); }, { signal });
  document.getElementById('tab-3d')?.addEventListener('click', function() { switchTab('3d', this); }, { signal });
  document.getElementById('view3dBulletSelect')?.addEventListener('change', e => {
    _view3dFocalId = e.target.value || null;
    if (document.getElementById('view3dPanel')?.classList.contains('active') && lastResults.length > 0) {
      _flushView3d(lastResults, _view3dPendingReq ?? _reqForResults(), unitSystem);
    }
  }, { signal });
  document.getElementById('view3dShowOthers')?.addEventListener('change', () => {
    if (document.getElementById('view3dPanel')?.classList.contains('active') && lastResults.length > 0) {
      _flushView3d(lastResults, _view3dPendingReq ?? _reqForResults(), unitSystem);
    }
  }, { signal });

  if (fromUrl.params.tab && fromUrl.params.tab !== 'charts') {
    switchTab(fromUrl.params.tab, null, { sync: false });
  }
  if (fromUrl.recognized) syncUrl();

  // MH-4: Sweep controls (lazy-loads app/sweep.js on interaction)
  updateSweepButtonVisibility();
  document.getElementById('sweepParam')?.addEventListener('change', () => { _loadSweep().catch(() => {}); }, { signal });
  document.getElementById('sweepBtn')?.addEventListener('click', runSweep, { signal });
  document.getElementById('clearSweepBtn')?.addEventListener('click', clearSweep, { signal });

  // ENH-5: Wire rifle profiles bar and custom bullet form
  initProfileBar({
    getUnitSystem: () => unitSystem,
    setUnitSystem,
    setSelectedBulletIds: ids => {
      selectedIds = new Set(ids.filter(id => _bulletById.has(id)).slice(0, MAX_SELECTED_BULLETS));
    },
    updateBulletCards,
    updateSweepButtonVisibility,
    savePrefs,
    syncUrl,
    syncAdvancedParamGroups,
    scheduleAutoComputeIfEnabled: () => {
      if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
    },
    currentState,
  }, signal);
  customForm.wireEvents(signal);

  // UX-9: Theme toggle
  initThemeToggle();

  // Pin button toggles crosshair lock
  document.getElementById('readoutPin')?.addEventListener('click', toggleReadoutPin, { signal });

  if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute(0);
}

// ── Custom bullet form delegations (controller: app/custom-bullet-form.js) ────
/** Open form in add mode. */
export function openCustomBulletAdd() { return customForm.openAdd(); }

/** Open form in edit mode, pre-populated from the record. */
export function openCustomBulletEdit(id) { return customForm.openEdit(id); }

/** Close the custom bullet form and reset state. */
export function closeCustomBulletForm() { return customForm.close(); }

/** Handle delete requests on a custom bullet. */
export function requestCustomBulletDelete(id) { return customForm.requestDelete(id); }

/** Save a shared (`source: 'shared'`) URL bullet into custom bullets storage (S25-10). */
export function saveSharedBullet(id) {
  const rec = sharedRecords.find(r => r.id === id);
  if (!rec) return;
  const customRecords = customForm.getRecords();

  if (customRecords.some(r => r.id === id)) {
    sharedRecords = sharedRecords.filter(r => r.id !== id);
    bullets       = _rebuildBullets();
    _syncBulletIndex(bullets);
    renderBulletList();
    return;
  }

  if (loadCustomBullets().records.length >= MAX_CUSTOM_BULLETS) {
    showToast('Custom bullet limit reached (50). Delete one to save this bullet.');
    return;
  }

  const recNameLc = rec.name.toLowerCase();
  if (customRecords.some(r => r.name.toLowerCase() === recNameLc)) {
    showToast('You already have a custom bullet named “' + rec.name + '”. Rename or delete it, then save again.');
    return;
  }

  const next   = [...customRecords, rec];
  const result = saveCustomBullets(next);
  if (!result.ok) {
    showToast("Couldn't save: browser storage is full or unavailable.");
    return;
  }

  customForm.setRecords(next);
  sharedRecords = sharedRecords.filter(r => r.id !== id);
  bullets       = _rebuildBullets();
  _syncBulletIndex(bullets);
  renderBulletList();
  showToast('Saved “' + rec.name + '” to your custom bullets');

  const card = document.getElementById('card-' + id);
  if (card) card.focus();
}

// ── State helpers (for test access) ──────────────────────────────────────────
function _getState() {
  return {
    bullets, _bulletById, selectedIds, lastResults, lastReq, unitSystem,
    ..._getChartState(),
    ...customForm.getStateFields(),
    sharedRecords,
  };
}
function _resetState() {
  _cancelTableChunkRaf();
  _resetTableState();
  _resetChartState();
  _persistInputs.cancel();
  _scheduleAutoCompute.cancel();
  for (const tid of _limitReachedTimers.values()) clearTimeout(tid);
  _limitReachedTimers.clear();
  bulletSelector.resetState();
  customForm.resetState();
  clearToastTimers();
  activeTab = 'charts';
  _busyToken = 0;
  bullets = []; _syncBulletIndex(bullets); selectedIds = new Set(); lastResults = [];
  _dopeDirty = false; _pendingDopeReq = null; _toolCardsCleared = false;
  _view3dMod?.destroyView3D();
  _view3dMod = null; _view3dDirty = false; _view3dFocalId = null; _view3dPendingReq = null;
  sweepMode = false; sweepResults = null; _sweepTokens.clear(); lastReq = null; _resultsImported = false;
  sharedRecords = [];
  unitSystem = UNIT_SYSTEMS.METRIC;
  setUnitSystemState(UNIT_SYSTEMS.METRIC);
  _lazyModPromises.io = null;
  _lazyModPromises.tools = null;
  _lazyModPromises.dragCsv = null;
  _lazyModPromises.sweep = null;
  _lazyModPromises.dragPreview = null;
  _lazyModPromises.view3d = null;
  _toolsInitialized = false;
  _lastSavedPrefs = new Map();
  if (_simAbortController) { _simAbortController.abort(); _simAbortController = null; }
  if (_initListenerController) { _initListenerController.abort(); _initListenerController = null; }
}
function _setBullets(b)             { bullets = b; _syncBulletIndex(bullets); }
function _setSelectedIds(s)         { selectedIds = s; }
function _setLastResults(r)         { lastResults = r; }
function _setCustomRecords(r)       { customForm.setRecords(r); }
function _setCustomStorageStatus(s) { customForm.setStorageStatus(s); }
function _setSharedRecords(r)       { sharedRecords = r; }

// Auto-initialize in browser (modules are deferred, so DOM is ready).
// Guard prevents spurious calls when imported by tests before buildDOM().
if (document.getElementById('bulletList')) {
  init();
  prewarmPhysicsWorker();
}

export {
  getBuiltInBullets, computeClientSide,
  MAX_SELECTED_BULLETS,
  renderBulletList, toggleBullet, updateBulletCards, clearSelection, filterBulletList, syncSelectionMeta, runSimulation,
  _scheduleAutoCompute,
  renderResults, switchTab, init,
  exportCSV, exportJSON, exportMarkdown, exportPNG, importResultsFromFile,
  openSidebar, closeSidebar,
  resetParameters,
  currentState, syncUrl, copyLink,
  updateSweepButtonVisibility, runSweep, clearSweep, renderSweepCharts, _loadSweep,
  _getState, _resetState, _setBullets, _setSelectedIds, _setLastResults,
  _loadIo, _loadTools, _loadDragCsv, _loadView3d,
  debounce,
  _setCustomRecords, _setCustomStorageStatus, _setSharedRecords,
  _renderRecentPanel,
  initThemeToggle,
  setUnitSystem, toggleUnitSystem,
};
