import BULLET_CATALOG from 'virtual:bullet-catalog';
import { decodeState, mergeIntoSearch, URL_CB_KEY, MAX_URL_CB, encodeCb, decodeCbRaw, buildShareQuery } from './url-state.js';
import { TrajectoryInputError } from './physics/errors.ts';
import { simulateAsync, solveBCAsync, energyProfileAsync, prewarmPhysicsWorker } from './physics/engine-async.ts';
import {
  loadCustomBullets, saveCustomBullets, migrateLegacyCustomRounds,
  MAX_CUSTOM_BULLETS,
  mergeCatalog, isCustomBulletId,
  renderCustomBulletGroup, syncCustomDeleteGuards, syncCustomRovingTabindex,
  upsertCustomBullet, removeCustomBullet, validateCustomBulletInput,
  toBullet, isValidCustomBulletRecord,
} from './custom-bullets.js';
import {
  PREF_DEFAULTS,
  loadAutoComputePref, saveAutoComputePref,
  savePrefs as _savePrefs, loadPrefs, initThemeToggle as _initThemeToggle,
  escapeHtml, computeAdjustments, showToast, _setSimStatus, _setSimulationError,
  pushRecentCombo, loadRecentCombos,
} from './prefs.js';
import {
  HEX_COLOR_RE, colorFor, _warmChart,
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
  unitLabel, toDisplay, loadUnitSystem, saveUnitSystem,
  writeMetricInputValue, readMetricInputValue,
} from './units.js';
import { loadProfiles, saveProfile, deleteProfile, isValidProfile } from './profiles.js';
import { importNoticeLines } from './provenance.js';
import { syncClickCustomVisibility } from './clicks.js';
import { validateMvSens, applyMvSensitivity, showMvSensError } from './mv-sens.js';
import { ATMOSPHERIC_PRESETS } from './presets.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const MAX_SELECTED_BULLETS = 5;

const IO_LOAD_ERROR_MSG       = "Couldn't load export/import tools. Check your connection and try again.";
const TOOLS_LOAD_ERROR_MSG    = "Couldn't load the tools module. Check your connection and try again.";
const DRAG_CSV_LOAD_ERROR_MSG = "Couldn't load CSV parser. Check your connection and try again.";
const SWEEP_LOAD_ERROR_MSG    = "Couldn't load parameter sweep tools. Check your connection and try again.";
const DRAG_PREVIEW_LOAD_ERROR_MSG = "Couldn't load the drag curve preview. Check your connection and try again.";

// One-time physics correction notice (ELEV-2, contract §7.1)
const PHYSICS_NOTICE_KEY   = 'bv_physicsNotice';
const PHYSICS_NOTICE_VALUE = 'los1';
/** A stored key with one of these prefixes means the visitor has used an earlier version. */
const APP_STORAGE_PREFIXES = Object.freeze(['bv_', 'ballistics']);
const PHYSICS_NOTICE_MSG = 'Important: elevation was wrong in earlier versions of this app. Drop and come-ups were measured from the bore instead of your line of sight, so the DOPE card told you to dial about 2 to 4 MOA too much elevation. This version fixes that. Throw away DOPE cards and exported tables made before this update.';
const PHYSICS_NOTICE_TRUED_MSG = 'These trued bullets were calculated from the wrong values. Re-run MV or BC truing with your own observed drops before you use them:';
const MAX_NOTICE_BULLETS = 10;

// ── Debounce utility with flush/cancel (PERF-23) ──────────────────────────────
function debounce(fn, delayMs) {
  let timerId = null;
  function debounced() {
    if (timerId !== null) clearTimeout(timerId);
    timerId = setTimeout(() => {
      timerId = null;
      fn();
    }, delayMs);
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
let _cbPendingDragTable = null;
let _cbPendingDragName  = '';

let bullets = [];
let _bulletById = new Map();
let selectedIds = new Set();

function _syncBulletIndex(list) {
  _bulletById = new Map();
  for (const b of list) _bulletById.set(b.id, b);
}

/**
 * Med 2: Normalize a bullet name for anti-spoof comparison.
 * Applies NFKC normalization, strips invisible/formatting characters,
 * collapses multiple whitespace to a single space, and lowercases.
 * @param {string} name
 * @returns {string}
 */
export function _normalizeName(name) {
  return name
    .normalize('NFKC')
    // Strip every Default_Ignorable_Code_Point (covers U+200B-200F, U+061C, U+FEFF,
    // U+2060, U+2061-2064, U+180E, U+034F, U+FE0F, U+E0000-E007F, U+3164, and all
    // other invisible/format codepoints in one property escape).
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Rebuild the bullets array from current state, including shared records. */
function _rebuildBullets() {
  return [
    ...mergeCatalog(getBuiltInBullets(), customRecords),
    ...sharedRecords.map(r => ({ ...toBullet(r), source: 'shared' })),
  ];
}

let lastResults = [];
let _dopeDirty = false;
let _pendingDopeReq = null;
let _toolCardsCleared = false; // every bullet deselected since the last render

// Sweep state (MH-4 — implementation lazy-loaded via app/sweep.js)
let sweepMode    = false;
let sweepResults = null;
let lastReq      = null;  // request of the last successful run (truing, sweep, redraws)
let _resultsImported = false; // lastResults came from a file, so no request applies to them

// Global unit system (ENH-3)
let unitSystem   = UNIT_SYSTEMS.METRIC;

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

function _syncUnitToggleUI(sys) {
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

async function setUnitSystem(nextSys, { persist = true } = {}) {
  const target = normalizeUnitSystem(nextSys);
  const prev   = unitSystem;
  if (target === prev) return target;

  // Capture canonical metric values before switching unitSystem
  const captured = {};
  for (const [id, kind] of Object.entries(ALL_UNIT_INPUTS)) {
    const el = document.getElementById(id);
    if (el && el.value !== '') {
      captured[id] = { kind, val: readMetricInputValue(el, kind, prev) };
    }
  }

  unitSystem = target;
  if (persist) {
    saveUnitSystem(unitSystem);
  } else {
    setUnitSystemState(unitSystem);
  }
  _syncUnitToggleUI(unitSystem);

  for (const [id, entry] of Object.entries(captured)) {
    const el = document.getElementById(id);
    writeMetricInputValue(el, entry.kind, entry.val, unitSystem);
    el.dataset.unitApplied = unitSystem;
  }

  if (bullets.length > 0 && document.getElementById('bulletList')) {
    renderBulletList();
  }
  if (_toolsInitialized) {
    const toolsMod = await _loadTools();
    toolsMod.setToolsUnitSystem(unitSystem);
    // A sweep redraws only its own charts below, so redraw the result cards here.
    if (sweepMode && sweepResults) _renderToolCards(toolsMod, lastResults, _reqForResults(), unitSystem);
  }
  if (sweepMode && sweepResults) {
    const sweepParam = document.getElementById('sweepParam')?.value ?? 'wind';
    await renderSweepCharts(sweepResults, sweepParam);
  } else if (lastResults.length > 0) {
    await renderResults(lastResults, _reqForResults(), unitSystem);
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
const _lazyModPromises = { io: null, tools: null, dragCsv: null, sweep: null, dragPreview: null };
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

function _loadIo()      { return _lazyLoad('io',      () => import('./io.js')); }
function _loadTools()   { return _lazyLoad('tools',   () => import('./tools.js')); }
function _loadDragCsv() { return _lazyLoad('dragCsv', () => import('./drag-csv.js')); }
function _loadSweep()   { return _lazyLoad('sweep',   () => import('./sweep.js')); }
function _loadDragPreview() { return _lazyLoad('dragPreview', () => import('./drag-preview.js')); }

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

/** The request lastResults were computed from; `{}` for imported results. */
function _reqForResults() {
  return _resultsImported ? {} : lastReq ?? {};
}

/** First selected bullet + the last successful simulation request, for MV truing (S23-4). */
function _getTruingContext() {
  const id = [...selectedIds][0];
  const baseBullet = id ? _bulletById.get(id) : null;
  if (!baseBullet || !lastReq) return null;
  const req = baseBullet.customDragTable?.length
    ? { ...lastReq, customDragTable: baseBullet.customDragTable }
    : lastReq;
  return { baseBullet, bullet: baseBullet, req };
}

/** Save (or refresh) the "<name> (trued)" custom bullet; never touches catalog bullets. */
function _saveTruedBullet(fields, baseBullet) {
  const existing = customRecords.find(r => r.name.toLowerCase() === fields.name.toLowerCase());
  const result = validateCustomBulletInput(fields, {
    records:      customRecords,
    builtInNames: getBuiltInBullets().map(b => b.name),
    editingId:    existing ? existing.id : null,
  });
  if (!result.ok) return { ok: false, message: result.errors[0].message };
  const payload = { ...result.value, customDragTable: baseBullet.customDragTable ?? null };
  const next = upsertCustomBullet(customRecords, payload, existing ? existing.id : null);
  if (!saveCustomBullets(next).ok) return { ok: false, message: "Couldn't save: browser storage is full or unavailable." };
  customRecords = next;
  bullets       = _rebuildBullets();
  _syncBulletIndex(bullets);
  renderBulletList();
  showToast(existing ? 'Trued bullet updated' : 'Trued bullet added');
  return { ok: true, name: result.value.name };
}

async function _ensureToolsLoaded() {
  const toolsMod = await _loadTools();
  if (!_toolsInitialized) {
    _toolsInitialized = true;
    toolsMod.initTools();
    toolsMod.initDopeCard();
    toolsMod.initRangeCard();
    toolsMod.initBcSolver(solveBCAsync);
    toolsMod.initMpbrTool();
    toolsMod.initFrhpTool();
    toolsMod.initEffectiveRangeTool(energyProfileAsync);
    toolsMod.initMvTruing({
      getContext: _getTruingContext,
      loadSimulate: () => import('./physics/engine.ts').then(m => m.simulate),
      saveTrued: (baseBullet, mvMps) => _saveTruedBullet(toolsMod.truedBulletFields(baseBullet, mvMps), baseBullet),
    });
    toolsMod.initBcTruing({
      getContext: _getTruingContext,
      loadSimulate: () => _bcLoadSimulateFn(),
      saveTrued: (baseBullet, bc, dragModel) => _saveTruedBullet(toolsMod.truedBcBulletFields(baseBullet, bc, dragModel), baseBullet),
    });
  }
  toolsMod.setToolsUnitSystem(unitSystem);
  return toolsMod;
}

// UX-1: Custom bullet catalog state
let customRecords       = [];    // CustomBulletRecordV1[] — mirror of storage
let customStorageStatus = 'ok';  // 'ok' | 'empty' | 'corrupt' | 'unavailable'
let editingCustomId     = null;  // string | null
let pendingDeleteId     = null;  // string | null

// S25-10: Shared custom bullets decoded from cb= URL params (never persisted)
let sharedRecords = [];          // CustomBulletRecordV1[] — in-memory only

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
let _focusedBulletIdx = 0;
const _limitReachedTimers = new Map();

// Stale-run cancellation controller (PERF-18)
let _simAbortController = null;

function _nextSimSignal() {
  if (_simAbortController) _simAbortController.abort();
  _simAbortController = new AbortController();
  return _simAbortController.signal;
}

// ── Custom drag table CSV reader ──────────────────────────────────────────────
async function _readDragCsvFile(file, { onSuccess, onError }) {
  if (!file) return;
  if (file.size > 64 * 1024) {
    onError('File too large (max 64 KB).');
    return;
  }
  let parseDragCsv;
  try {
    ({ parseDragCsv } = await _loadDragCsv());
  } catch (_) {
    onError(DRAG_CSV_LOAD_ERROR_MSG);
    return;
  }
  const reader = new FileReader();
  reader.onload = evt => {
    try {
      const table = parseDragCsv(evt.target.result);
      onSuccess(table);
    } catch (err) {
      onError(err.message);
    }
  };
  reader.onerror = () => {
    onError('Error reading file.');
  };
  reader.readAsText(file);
}

// ── Built-in bullet catalog — sourced from bullets.yaml via virtual:bullet-catalog ──
function getBuiltInBullets() {
  return BULLET_CATALOG;
}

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

// ── Bullet list UI ────────────────────────────────────────────────────────────
let _bulletListDelegatedEl = null;
let _bulletListDelegationController = null;

function _teardownBulletListDelegation() {
  if (_bulletListDelegationController) {
    _bulletListDelegationController.abort();
    _bulletListDelegationController = null;
  }
  _bulletListDelegatedEl = null;
}

function _syncBuiltInRovingTabindex(preferredCard = null) {
  const list = document.getElementById('bulletList');
  /* istanbul ignore next -- callers pass/ensure #bulletList exists */
  if (!list) return;
  const cards = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')];
  if (cards.length === 0) return;
  const visible = cards.filter(c => !c.hidden);
  for (const c of cards) c.setAttribute('tabindex', '-1');
  if (visible.length === 0) {
    _focusedBulletIdx = 0;
    return;
  }
  let idx = preferredCard ? visible.indexOf(preferredCard) : -1;
  if (idx === -1) {
    idx = Math.max(0, Math.min(_focusedBulletIdx, visible.length - 1));
  }
  _focusedBulletIdx = idx;
  visible[idx].setAttribute('tabindex', '0');
}

function _cardSearchText(card) {
  const id = card.dataset.builtinBulletId || card.id.replace(/^card-/, '');
  const b = _bulletById.get(id);
  const name = card.querySelector('.bullet-name')?.textContent ?? '';
  const specs = card.querySelector('.bullet-specs')?.textContent ?? '';
  const badge = card.querySelector('.bullet-badge')?.textContent ?? '';
  return [b?.name, b?.shortName, name, badge, specs].filter(Boolean).join(' ').toLowerCase();
}

function filterBulletList() {
  const input = document.getElementById('bulletSearch');
  const clearBtn = document.getElementById('bulletSearchClear');
  const emptyEl = document.getElementById('bulletSearchEmpty');
  const list = document.getElementById('bulletList');
  const query = (input?.value ?? '').trim().toLowerCase();

  if (clearBtn) clearBtn.hidden = query === '';
  if (!list) return;

  const builtIns = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')];
  const customs = [...list.querySelectorAll('.bullet-card--custom')];
  let visibleCount = 0;

  for (const card of builtIns) {
    const match = query === '' || _cardSearchText(card).includes(query);
    card.hidden = !match;
    if (match) visibleCount++;
  }

  let visibleCustomCount = 0;
  for (const card of customs) {
    const match = query === '' || _cardSearchText(card).includes(query);
    card.hidden = !match;
    if (match) {
      visibleCount++;
      visibleCustomCount++;
    }
  }

  const customGroup = document.getElementById('customBulletGroup');
  if (customGroup) {
    customGroup.hidden = query !== '' && visibleCustomCount === 0;
  }

  if (emptyEl) emptyEl.hidden = query === '' || visibleCount > 0;
  _syncBuiltInRovingTabindex();
  syncCustomRovingTabindex(customGroup || list);
}

function _ensureBulletListDelegation(list) {
  if (_bulletListDelegatedEl === list) return;
  _teardownBulletListDelegation();
  _bulletListDelegatedEl = list;
  _bulletListDelegationController = new AbortController();
  const { signal } = _bulletListDelegationController;
  list.addEventListener('click', e => {
    const card = e.target.closest('.bullet-card[data-builtin-bullet-id]');
    if (card) {
      _syncBuiltInRovingTabindex(card);
      toggleBullet(card.dataset.builtinBulletId);
    }
  }, { signal });
  list.addEventListener('focusin', e => {
    const card = e.target.closest('.bullet-card[data-builtin-bullet-id]');
    if (card && !card.hidden) _syncBuiltInRovingTabindex(card);
  }, { signal });
  list.addEventListener('keydown', e => {
    const card = e.target.closest('.bullet-card[data-builtin-bullet-id]');
    if (!card) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleBullet(card.dataset.builtinBulletId);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const visible = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden);
      /* istanbul ignore next -- card receiving keydown is always visible in DOM */
      if (visible.length === 0) return;
      e.preventDefault();
      const currentIdx = visible.indexOf(card);
      /* istanbul ignore next -- currentIdx is >= 0 for a visible card in list */
      const baseIdx = currentIdx === -1 ? 0 : currentIdx;
      let nextIdx = baseIdx;
      if (e.key === 'ArrowDown') nextIdx = Math.min(baseIdx + 1, visible.length - 1);
      else if (e.key === 'ArrowUp') nextIdx = Math.max(baseIdx - 1, 0);
      else if (e.key === 'Home') nextIdx = 0;
      else nextIdx = visible.length - 1;
      _syncBuiltInRovingTabindex(visible[nextIdx]);
      visible[nextIdx].focus();
    }
  }, { signal });
}

function renderBulletList() {
  const list = document.getElementById('bulletList');
  const builtIns = bullets.filter(b => !isCustomBulletId(b.id));
  const customs  = bullets.filter(b =>  isCustomBulletId(b.id));

  list.innerHTML = builtIns.map((b, i) => {
    const isActive = selectedIds.has(b.id);
    const mvDisp = toDisplay('velocity', b.muzzleVelocityMps, unitSystem);
    const mvUnit = unitLabel('velocity', unitSystem);
    return `
    <div class="bullet-card${isActive ? ' active' : ''}" id="card-${escapeHtml(b.id)}"
         data-builtin-bullet-id="${escapeHtml(b.id)}"
         role="button" tabindex="${i === 0 ? '0' : '-1'}"
         aria-pressed="${isActive ? 'true' : 'false'}"
         style="--bullet-color:${colorFor(b)}">
      <div class="bullet-name">${escapeHtml(b.name)}</div>
      <div class="bullet-specs">
        BC: ${escapeHtml(String(b.ballisticCoefficient))} &nbsp;|&nbsp; MV: ${escapeHtml(String(mvDisp))} ${escapeHtml(mvUnit)}
      </div>
      <div class="check" aria-hidden="true"></div>
    </div>
  `;
  }).join('');

  _ensureBulletListDelegation(list);

  renderCustomBulletGroup(list, customs, {
    selectedIds,
    storageStatus: customStorageStatus,
    onToggle: toggleBullet,
    onEdit:   openCustomBulletEdit,
    onDelete: requestCustomBulletDelete,
    onSave:   saveSharedBullet,
  });
  pendingDeleteId = null;

  filterBulletList();
  syncSelectionMeta();
}

function _isAutoComputeEnabled() {
  const el = document.getElementById('autoComputeToggle');
  return Boolean(el && el.checked);
}

function _syncAutoComputeAfterSelectionChange() {
  if (selectedIds.size > 0) {
    if (_isAutoComputeEnabled()) _scheduleAutoCompute();
  } else {
    _scheduleAutoCompute.cancel();
    if (_isAutoComputeEnabled() && lastResults.length > 0) {
      lastResults = [];
      sweepMode = false;
      sweepResults = null;
      const clearBtn = document.getElementById('clearSweepBtn');
      if (clearBtn) clearBtn.style.display = 'none';
      resetCrosshairState();
      const emptyEl = document.getElementById('emptyState');
      if (emptyEl) emptyEl.style.display = '';
      const rc = document.getElementById('resultsContainer');
      if (rc) rc.style.display = 'none';
      _clearToolCards();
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

function _syncSingleBulletCard(id) {
  const card = document.getElementById('card-' + id);
  if (card) {
    const isActive = selectedIds.has(id);
    card.classList.toggle('active', isActive);
    card.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }
  syncSelectionMeta();
  syncCustomDeleteGuards(document.getElementById('bulletList'), selectedIds);
  pendingDeleteId = null;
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
  _syncSingleBulletCard(id);
  savePrefs();
  syncUrl();
  updateSweepButtonVisibility();
  _syncAutoComputeAfterSelectionChange();
}

function updateBulletCards() {
  bullets.forEach(b => {
    const card = document.getElementById('card-' + b.id);
    if (card) {
      const isActive = selectedIds.has(b.id);
      card.classList.toggle('active', isActive);
      card.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  });
  syncSelectionMeta();
  syncCustomDeleteGuards(document.getElementById('bulletList'), selectedIds);
  pendingDeleteId = null;
}

function clearSelection() {
  selectedIds.clear();
  updateBulletCards();
  savePrefs();
  syncUrl();
  updateSweepButtonVisibility();
  _syncAutoComputeAfterSelectionChange();
  _setSimStatus('Selection cleared.');
}

function syncSelectionMeta() {
  const countEl = document.getElementById('selectedCount');
  if (countEl) countEl.textContent = `${selectedIds.size} / ${MAX_SELECTED_BULLETS} selected`;
  const clearBtn = document.getElementById('clearSelectionBtn');
  if (clearBtn) clearBtn.disabled = selectedIds.size === 0;
}

// ── Simulation ────────────────────────────────────────────────────────────────
function _readEnvExtras() {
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

  let error = null;
  if (latRaw && (+latRaw < -90 || +latRaw > 90)) error = 'Latitude must be between −90 and 90.';
  else if (azRaw && (+azRaw < 0 || +azRaw > 360)) error = 'Azimuth must be between 0 and 360.';
  else if (pressureHpa !== null && (!Number.isFinite(pressureHpa) || pressureHpa < 500 || pressureHpa > 1100)) {
    error = 'Pressure must be between 500 and 1100 hPa.';
  } else if (humidityPercent !== null && (!Number.isFinite(humidityPercent) || humidityPercent < 0 || humidityPercent > 100)) {
    error = 'Humidity must be between 0 and 100%.';
  }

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

async function runSimulation() {
  if (selectedIds.size === 0) { return; }
  _clearImportNotice();
  _scheduleAutoCompute.cancel();
  _persistInputs.flush();
  _setSimulationError(null);

  const extras = _readEnvExtras();
  if (extras.error) { _setSimulationError(extras.error); return; }

  const mvSensCheck = validateMvSens(document.getElementById('mvSens')?.value, unitSystem);
  if (showMvSensError(mvSensCheck.ok ? '' : mvSensCheck.error)) return;
  const mvSensMps = mvSensCheck.value
    ? readMetricInputValue(document.getElementById('mvSens'), 'mvSens', unitSystem, 0)
    : 0;

  _setSimStatus('Computing trajectories…');
  _warmChart();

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

  const signal = _nextSimSignal();
  try {
    const results = await computeClientSide(req, signal);
    if (signal.aborted) return;
    requestAnimationFrame(() => {
      if (signal.aborted) return;
      lastReq = req;
      _resultsImported = false;
      renderResults(results, req);
      lastResults = results;
      pushRecentCombo([...selectedIds], _bulletById);
      _renderRecentPanel();
      updateSweepButtonVisibility();
      const exportBtn = document.getElementById('exportCsvBtn');
      /* istanbul ignore else -- #exportCsvBtn is always present in the app shell */
      if (exportBtn) exportBtn.style.display = '';
      _setSimStatus(`Trajectories ready. ${results.length} result${results.length === 1 ? '' : 's'} computed.`);
    });
  } catch (err) {
    if (err?.name === 'AbortError') return;
    if (err instanceof TrajectoryInputError) {
      _setSimulationError(err.message);
      _setSimStatus(`Simulation failed: ${err.message}`);
    } else {
      console.error(err);
    }
  }
}

// ── Blob download helper (mirrors io.js _downloadBlob without introducing an eager io.js import) ──
function _downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Export & import delegation (lazy-loaded via app/io.js, PERF-28) ───────────
function exportTrajectoryCSV() {
  return _withIo(io => io.exportTrajectoryCSV(lastResults, unitSystem));
}

function exportCSV() {
  return _withIo(io => io.exportCSV(lastResults, computeAdjustments, unitSystem));
}

function exportJSON() {
  return _withIo(io => io.exportJSON(lastResults));
}

/** Hide #importNotice and drop what it said. */
function _clearImportNotice() {
  const noticeEl = document.getElementById('importNotice');
  /* istanbul ignore next -- #importNotice is always present in the app shell */
  if (!noticeEl) return;
  noticeEl.hidden = true;
  noticeEl.textContent = '';
}

/** Say what an import corrected or hid. Lines carry file-supplied names: textContent only. */
function _showImportNotice(results, correctedThisImport) {
  const lines = importNoticeLines(results, correctedThisImport);
  const noticeEl = document.getElementById('importNotice');
  /* istanbul ignore next -- #importNotice is always present in the app shell */
  if (!noticeEl) return;
  if (lines.length === 0) return;
  // Unhide first so the live region is exposed when its text arrives.
  noticeEl.hidden = false;
  for (const line of lines) {
    const lineEl = document.createElement('p');
    lineEl.textContent = line;
    noticeEl.appendChild(lineEl);
  }
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.id = 'importNoticeDismiss';
  dismissBtn.textContent = 'Got it';
  dismissBtn.addEventListener('click', () => {
    _clearImportNotice();
    const focusTarget = document.getElementById('importJsonBtn') ?? document.body;
    focusTarget.focus();
  });
  noticeEl.appendChild(dismissBtn);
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
        throw err;
      }
      _showImportNotice(sanitized, correctedThisImport);
      const exportBtn = document.getElementById('exportCsvBtn');
      /* istanbul ignore else -- #exportCsvBtn is always present in the app shell */
      if (exportBtn) exportBtn.style.display = '';
    },
  }));
}

function exportMarkdown() {
  return _withIo(io => io.exportMarkdown(lastResults, { computeAdjustments, escapeHtml, unitSystem }));
}

function exportPNG(chartId) {
  return _withIo(io => io.exportPNG(chartId));
}

// ── Mobile sidebar drawer toggle ──────────────────────────────────────────────
function openSidebar() {
  const sidebar  = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  /* istanbul ignore else -- #sidebar is always present in the app shell */
  if (sidebar)  sidebar.classList.add('open');
  /* istanbul ignore else -- #sidebarBackdrop is always present in the app shell */
  if (backdrop) backdrop.classList.add('open');
}

function closeSidebar() {
  const sidebar  = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  /* istanbul ignore else -- #sidebar is always present in the app shell */
  if (sidebar)  sidebar.classList.remove('open');
  /* istanbul ignore else -- #sidebarBackdrop is always present in the app shell */
  if (backdrop) backdrop.classList.remove('open');
}

// ── Results & tab switching ───────────────────────────────────────────────────
async function renderResults(rawResults, req, activeUnits = unitSystem) {
  const sys     = normalizeUnitSystem(activeUnits);
  // Reset before the first await, so a deselection made while this render runs still wins.
  _toolCardsCleared = false;
  const results = await renderCharts(rawResults, req, { onExportPNG: exportPNG, unitSystem: sys });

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
}

async function switchTab(name, el) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('chartsPanel').classList.toggle('active', name === 'charts');
  document.getElementById('dataPanel').classList.toggle('active', name === 'data');
  document.getElementById('toolsPanel')?.classList.toggle('active', name === 'tools');
  // PERF-22: flush deferred renders when the user activates Data Table or Tools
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
}

// ── Sweep delegation (lazy-loads app/sweep.js on demand, ENH-7) ───────────────
function updateSweepButtonVisibility() {
  const sweepControls = document.getElementById('sweepControls');
  if (sweepControls) sweepControls.style.display = selectedIds.size > 0 ? 'block' : 'none';
}

function runSweep() {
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
  }));
}

function clearSweep() {
  return _withSweep(sweepMod => sweepMod.clearSweep({
    lastResults,
    lastReq: _reqForResults(),
    renderResults,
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
  };
}

/**
 * Returns the custom bullet records (G1/G7/G5 only, no drag-table) that are
 * currently selected and eligible for `cb=` encoding in the share URL.
 * Med 4: Includes in-memory shared records that are currently selected so
 * that "Copy Link" on a shared-URL page re-encodes the shared bullet data.
 */
function _selectedShareableCbRecords() {
  // Preserve selection order using the bullets array order.
  // Med 4: Include both saved custom bullets AND in-memory shared records so
  // that "Copy Link" on a shared-URL page re-encodes the shared bullet data.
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
  const cbRecords = _selectedShareableCbRecords();
  const { query: qs } = buildShareQuery(location.search, currentState(), cbRecords, {
    urlPrefix: location.origin + location.pathname,
  });
  /* istanbul ignore next -- qs is always non-empty (encodeState always emits 10 keys) */
  const url = location.pathname + (qs ? '?' + qs : '') + location.hash;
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
  // Count total selected custom bullets (including drag-table ones excluded from cbRecords)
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
    _applyChartTheme,
    _initListenerController ? { signal: _initListenerController.signal } : {},
  );
}

// ── Rifle profiles & input helpers (ENH-5) ────────────────────────────────────
function _setInputVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}

function _setMetricInputVal(id, kind, val) {
  const el = document.getElementById(id);
  if (el) {
    writeMetricInputValue(el, kind, val, unitSystem);
    el.dataset.unitApplied = unitSystem;
  }
}

function _renderProfileSelect(selectedName = '') {
  const select = document.getElementById('profileSelect');
  const delBtn = document.getElementById('deleteProfileBtn');
  if (!select) return;
  const profiles = loadProfiles();
  select.replaceChildren();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '— Saved profiles —';
  select.appendChild(placeholder);
  for (const p of profiles) {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = p.name;
    select.appendChild(opt);
  }
  select.value = profiles.some(p => p.name === selectedName) ? selectedName : '';
  /* istanbul ignore else -- #deleteProfileBtn is always present with #profileSelect */
  if (delBtn) delBtn.disabled = !select.value;
}

async function _applyProfile(profile) {
  const p = profile.params;
  if (p.units && p.units !== unitSystem) {
    await setUnitSystem(p.units, { persist: true });
  }
  _setMetricInputVal('zeroRange',   'range',       p.zero);
  _setMetricInputVal('maxRange',    'range',       p.maxRange);
  _setMetricInputVal('windSpeed',   'windSpeed',   p.wind);
  _setInputVal('windDir',           String(p.windDir));
  _setMetricInputVal('altitude',    'altitude',    p.altitude);
  _setMetricInputVal('temperature', 'temp',        p.temp);
  _setMetricInputVal('step',        'step',        p.step);
  _setMetricInputVal('sightHeight', 'sightHeight', p.sightHeight);
  _setInputVal('shootingAngle',     String(p.angle));
  _setInputVal('dragModel',         p.dragModel);
  if (p.clickValue != null) {
    _setInputVal('clickValue',       p.clickValue);
    _setInputVal('clickValueCustom', String(p.clickValueCustom ?? 0.25));
    syncClickCustomVisibility();
    document.getElementById('clickValue')?.dispatchEvent(new Event('change'));
  }
  _setInputVal('twistRate',         p.twistRate != null ? String(p.twistRate) : '');
  _setInputVal('latitudeDeg',       p.latitudeDeg != null ? String(p.latitudeDeg) : '');
  _setInputVal('azimuthDeg',        p.azimuthDeg != null ? String(p.azimuthDeg) : '');
  _setMetricInputVal('pressureHpa', 'pressure',    p.pressureHpa ?? null);
  _setMetricInputVal('mvSens',      'mvSens',      p.mvSens ?? 0);
  _setInputVal('humidityPercent',   p.humidityPercent != null ? String(p.humidityPercent) : '');
  const eotvosEl = document.getElementById('includeEotvos');
  /* istanbul ignore else -- #includeEotvos is always present in the app shell */
  if (eotvosEl) eotvosEl.checked = Boolean(p.includeEotvos);

  const validIds = p.bulletIds.filter(id => _bulletById.has(id)).slice(0, MAX_SELECTED_BULLETS);
  selectedIds = new Set(validIds);
  updateBulletCards();
  updateSweepButtonVisibility();

  const nameInput = document.getElementById('profileNameInput');
  /* istanbul ignore else -- #profileNameInput is always present in the app shell */
  if (nameInput) nameInput.value = profile.name;
  const delBtn = document.getElementById('deleteProfileBtn');
  /* istanbul ignore else -- #deleteProfileBtn is always present in the app shell */
  if (delBtn) delBtn.disabled = false;

  savePrefs();
  syncUrl();
  if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
  showToast('Profile loaded');
}

// ── Init ──────────────────────────────────────────────────────────────────────
let _initListenerController = null;

function _renderRecentPanel() {
  const details = document.getElementById('recentCombos');
  /* istanbul ignore next -- #recentCombos is always present in the app shell */
  if (!details) return;
  const combos = loadRecentCombos();
  if (combos.length === 0) {
    details.setAttribute('hidden', '');
    return;
  }
  details.removeAttribute('hidden');
  const summary = details.querySelector('summary');
  /* istanbul ignore else -- summary is always present inside #recentCombos */
  if (summary) summary.textContent = `Recent (${combos.length})`;
  const list = details.querySelector('.recent-combo-list');
  /* istanbul ignore next -- .recent-combo-list is always present inside #recentCombos */
  if (!list) return;
  list.innerHTML = '';
  for (const c of combos) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'recent-combo-btn';
    btn.type = 'button';
    btn.textContent = c.names.join(' · ');
    btn.dataset.ids = JSON.stringify(c.ids);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function _acknowledgePhysicsNotice() {
  try { localStorage.setItem(PHYSICS_NOTICE_KEY, PHYSICS_NOTICE_VALUE); } catch (_) { /* ignore */ }
}

/**
 * Whether storage holds anything of this app's; null when it cannot be read. Only a
 * snapshot taken before this page load writes anything tells a returning visitor
 * from a new one.
 * @returns {boolean|null}
 */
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

/**
 * Tell returning users, once, that earlier elevation values were wrong, and list the
 * trued bullets calculated from them. New users get no notice. Silent if storage fails.
 * @param {boolean|null} hadStoredStateAtLoad  `_readStoredAppState()` from the start of init
 * @param {AbortSignal}  signal
 */
function _initPhysicsNotice(hadStoredStateAtLoad, signal) {
  if (hadStoredStateAtLoad === null) return;
  try {
    if (localStorage.getItem(PHYSICS_NOTICE_KEY) === PHYSICS_NOTICE_VALUE) return;
  } catch (_) {
    return;
  }
  const truedRecords = customRecords.filter(r => /\(trued(?:-BC)?\)/i.test(r.name));
  if (!hadStoredStateAtLoad && truedRecords.length === 0) {
    _acknowledgePhysicsNotice();
    return;
  }

  const noticeEl = document.getElementById('physicsNotice');
  /* istanbul ignore next -- #physicsNotice is always present in the app shell */
  if (!noticeEl) return;
  const paragraph = text => {
    const el = document.createElement('p');
    el.textContent = text;
    return el;
  };
  const parts = [paragraph(PHYSICS_NOTICE_MSG)];
  if (truedRecords.length > 0) {
    const listEl = document.createElement('ul');
    const names = truedRecords.slice(0, MAX_NOTICE_BULLETS).map(r => r.name);
    const overflow = truedRecords.length - names.length;
    if (overflow > 0) names.push(`…and ${overflow} more`);
    for (const name of names) {
      const li = document.createElement('li');
      li.textContent = name;
      listEl.appendChild(li);
    }
    parts.push(paragraph(PHYSICS_NOTICE_TRUED_MSG), listEl);
  }
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.id = 'physicsNoticeDismiss';
  dismissBtn.textContent = 'Got it';
  dismissBtn.addEventListener('click', () => {
    _acknowledgePhysicsNotice();
    noticeEl.hidden = true;
    const focusTarget = document.getElementById('addCustomBulletBtn') ?? document.body;
    focusTarget.focus();
  }, { signal });
  noticeEl.replaceChildren(...parts, dismissBtn);
  noticeEl.hidden = false;
}

function init() {
  // Must stay first: later steps write to storage, which would make every visitor look returning.
  const _hadStoredStateAtLoad = _readStoredAppState();
  if (_initListenerController) _initListenerController.abort();
  _initListenerController = new AbortController();
  const { signal } = _initListenerController;
  signal.addEventListener('abort', _teardownBulletListDelegation, { once: true });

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
  _syncUnitToggleUI(unitSystem);
  const merged  = { ...loadPrefs(), ...fromUrl.params };
  _setMetricInputVal('zeroRange',   'range',       merged.zero);
  _setMetricInputVal('maxRange',    'range',       merged.maxRange);
  _setMetricInputVal('windSpeed',   'windSpeed',   merged.wind);
  _setInputVal('windDir',           merged.windDir);
  _setMetricInputVal('altitude',    'altitude',    merged.altitude);
  _setMetricInputVal('temperature', 'temp',        merged.temp);
  _setMetricInputVal('step',        'step',        merged.step);
  _setMetricInputVal('sightHeight', 'sightHeight', merged.sightHeight);
  _setInputVal('shootingAngle',     merged.angle);
  _setInputVal('dragModel',         merged.dragModel);
  _setInputVal('clickValue',        merged.clickValue);
  _setInputVal('clickValueCustom',  merged.clickValueCustom);
  syncClickCustomVisibility();
  _setMetricInputVal('mvSens',      'mvSens',      merged.mvSens);
  if (fromUrl.params.pressureHpa     != null) _setMetricInputVal('pressureHpa', 'pressure', fromUrl.params.pressureHpa);
  if (fromUrl.params.humidityPercent != null) _setInputVal('humidityPercent', fromUrl.params.humidityPercent);
  const eotvosEl = document.getElementById('includeEotvos');
  if (eotvosEl && fromUrl.params.includeEotvos != null) eotvosEl.checked = Boolean(fromUrl.params.includeEotvos);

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

  // UX-1: Migrate legacy custom-round presets once, then load and merge custom bullets
  {
    const builtIn = getBuiltInBullets();
    migrateLegacyCustomRounds(builtIn.map(b => b.name));
    const { records, status } = loadCustomBullets();
    customRecords       = records;
    customStorageStatus = status;
    if (status === 'corrupt') {
      console.warn('Custom bullets: stored data was invalid and has been ignored');
    }

    // S25-10: Decode cb= params from URL into sharedRecords (in-memory only)
    {
      const rawCbValues = new URLSearchParams(
        location.search.startsWith('?') ? location.search.slice(1) : location.search,
      ).getAll(URL_CB_KEY);
      const savedIds       = new Set(customRecords.map(r => r.id));
      // Med 2: normalize built-in names before comparison to block Unicode lookalikes
      const builtInNamesLc = new Set(builtIn.map(b => _normalizeName(b.name)));
      const seenSharedIds  = new Set();
      const seenSharedNamesLc = new Set(); // Low 3: dedupe by lowercased name
      const decoded = [];
      // Med 1: take only first MAX_URL_CB values, decodeCbRaw already caps per-value length
      for (const cbVal of rawCbValues.slice(0, MAX_URL_CB)) {
        const rec = decodeCbRaw(cbVal);
        if (!rec) continue;
        if (!isValidCustomBulletRecord(rec)) continue;
        // Med 2: normalize the shared bullet's name before comparing to built-ins
        const normalizedNameLc = _normalizeName(rec.name);
        if (builtInNamesLc.has(normalizedNameLc)) continue;
        // If id matches a saved bullet, local copy wins (don't add as shared)
        if (savedIds.has(rec.id)) continue;
        // Deduplicate shared records by id
        if (seenSharedIds.has(rec.id)) continue;
        // Low 3: deduplicate shared records by lowercased name
        if (seenSharedNamesLc.has(normalizedNameLc)) continue;
        seenSharedIds.add(rec.id);
        seenSharedNamesLc.add(normalizedNameLc);
        decoded.push(rec);
      }
      sharedRecords = decoded;
    }

    // Merge: built-ins + saved custom bullets + shared bullets (shared have source: 'shared')
    bullets = [
      ...mergeCatalog(builtIn, customRecords),
      ...sharedRecords.map(r => ({ ...toBullet(r), source: 'shared' })),
    ];
  }
  _syncBulletIndex(bullets);

  _initPhysicsNotice(_hadStoredStateAtLoad, signal);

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
  _syncCustomPanelAvailability();
  syncCustomDeleteGuards(document.getElementById('bulletList'), selectedIds);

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
    /* istanbul ignore next -- both click inputs are always present in the app shell */
    if (!el) return;
    el.addEventListener('input', _persistInputs, { signal });
    el.addEventListener('change', _persistInputs, { signal });
  });
  autoParamIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const onParamChange = () => {
      delete el.dataset.canonicalMetric;
      delete el.dataset.renderedDisplay;
      _persistInputs();
      if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
    };
    el.addEventListener('input', onParamChange, { signal });
    el.addEventListener('change', onParamChange, { signal });
  });
  document.getElementById('dragModel')?.addEventListener('change', () => {
    syncModelPill(document.getElementById('dragModel').value);
  }, { signal });
  window.addEventListener('pagehide', () => _persistInputs.flush(), { signal });
  document.getElementById('unitToggle')?.addEventListener('click', () => {
    toggleUnitSystem();
  }, { signal });

  // ── Atmospheric presets (S25-11) ─────────────────────────────────────────────
  const presetSel = document.getElementById('atmoPreset');
  /* istanbul ignore else -- #atmoPreset is always present in the app shell */
  if (presetSel) {
    ATMOSPHERIC_PRESETS.forEach((p, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = p.label;
      presetSel.appendChild(opt);
    });

    presetSel.addEventListener('change', () => {
      if (!presetSel.value) return; // placeholder selected — no-op
      const p = ATMOSPHERIC_PRESETS[+presetSel.value];
      /* istanbul ignore next -- defensive guard; select options always map to valid indices */
      if (!p) return;
      // Write metric values directly; units.js writeMetricInputValue handles conversion
      _setMetricInputVal('altitude',    'altitude', p.altM);
      _setMetricInputVal('temperature', 'temp',     p.tempC);
      _setMetricInputVal('pressureHpa', 'pressure', p.pressHpa);
      // Persist and schedule recompute directly — avoids synthetic input events that
      // would strip dataset.canonicalMetric / dataset.renderedDisplay via onParamChange,
      // causing the rounded display value to be read back instead of the exact preset value.
      _persistInputs();
      if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
    }, { signal });

    // Clear preset indicator when any atmospheric field is manually edited
    ['altitude', 'temperature', 'pressureHpa', 'humidityPercent'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        presetSel.value = '';
      }, { signal });
    });
  }

  // Bullet search filter & clear selection
  const searchInput = document.getElementById('bulletSearch');
  if (searchInput) {
    searchInput.addEventListener('input', filterBulletList, { signal });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Escape' && searchInput.value !== '') {
        e.preventDefault();
        searchInput.value = '';
        filterBulletList();
      }
    }, { signal });
  }
  document.getElementById('bulletSearchClear')?.addEventListener('click', () => {
    const input = document.getElementById('bulletSearch');
    /* istanbul ignore else -- #bulletSearch is always present with #bulletSearchClear */
    if (input) {
      input.value = '';
      filterBulletList();
      input.focus();
    }
  }, { signal });
  document.getElementById('clearSelectionBtn')?.addEventListener('click', clearSelection, { signal });
  document.getElementById('recentCombos')?.addEventListener('click', e => {
    const btn = e.target.closest('.recent-combo-btn');
    if (!btn) return;
    let ids;
    try { ids = JSON.parse(btn.dataset.ids ?? '[]'); } catch (_) { return; }
    if (!Array.isArray(ids)) return;
    clearSelection();
    for (const id of ids) {
      if (_bulletById.has(id)) toggleBullet(id);
    }
  }, { signal });

  // Static event listeners
  document.getElementById('exportCsvBtn')?.addEventListener('click', exportTrajectoryCSV, { signal });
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
    this.closest('.export-dropdown')?.classList.toggle('open');
  }, { signal });
  document.addEventListener('click', e => {
    if (!e.target.closest('.export-dropdown')) {
      document.querySelectorAll('.export-dropdown.open')
        .forEach(d => d.classList.remove('open'));
    }
  }, { signal });
  document.getElementById('copyLinkBtn')?.addEventListener('click', copyLink, { signal });

  document.querySelector('#dataTable thead')?.addEventListener('click', e => {
    const th = e.target.closest('th[data-sort-key]');
    if (th) onSortHeaderClick(th.dataset.sortKey);
  }, { signal });

  // Mobile drawer & tabs
  document.getElementById('paramsToggle')?.addEventListener('click', openSidebar, { signal });
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar, { signal });
  document.getElementById('tab-charts')?.addEventListener('click', function() { switchTab('charts', this); }, { signal });
  document.getElementById('tab-data')?.addEventListener('click', function() { switchTab('data', this); }, { signal });
  document.getElementById('tab-tools')?.addEventListener('click', function() { switchTab('tools', this); }, { signal });

  if (fromUrl.recognized) syncUrl();

  // MH-4: Sweep controls (lazy-loads app/sweep.js on interaction)
  updateSweepButtonVisibility();
  document.getElementById('sweepParam')?.addEventListener('change', () => { _loadSweep().catch(() => {}); }, { signal });
  document.getElementById('sweepBtn')?.addEventListener('click', runSweep, { signal });
  document.getElementById('clearSweepBtn')?.addEventListener('click', clearSweep, { signal });

  // ENH-5: Wire rifle profiles bar
  _renderProfileSelect();
  document.getElementById('profileSelect')?.addEventListener('change', async e => {
    const name = e.target.value;
    const delBtn = document.getElementById('deleteProfileBtn');
    /* istanbul ignore else -- #deleteProfileBtn is always present in the app shell */
    if (delBtn) delBtn.disabled = !name;
    if (!name) return;
    const match = loadProfiles().find(p => p.name === name);
    /* istanbul ignore else -- selected option always corresponds to a saved profile */
    if (match) await _applyProfile(match);
  }, { signal });
  document.getElementById('saveProfileBtn')?.addEventListener('click', () => {
    const nameInput = document.getElementById('profileNameInput');
    const select    = document.getElementById('profileSelect');
    const name      = (nameInput?.value ?? '').trim() || select?.value || '';
    const twistRaw  = document.getElementById('twistRate')?.value;
    const clickValue = document.getElementById('clickValue')?.value;
    const clickCustom = Number(document.getElementById('clickValueCustom')?.value);
    const params    = {
      ...currentState(),
      ...(clickValue ? { clickValue, clickValueCustom: clickCustom > 0 ? clickCustom : 0.25 } : {}),
      ...(twistRaw ? { twistRate: +twistRaw } : {}),
    };
    const res = saveProfile(name, params);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    /* istanbul ignore else -- #profileNameInput is always present in the app shell */
    if (nameInput) nameInput.value = res.profile.name;
    _renderProfileSelect(res.profile.name);
    showToast(res.replaced ? 'Profile updated' : 'Profile saved');
  }, { signal });
  document.getElementById('deleteProfileBtn')?.addEventListener('click', () => {
    const select = document.getElementById('profileSelect');
    const name   = select?.value;
    if (!name) return;
    const res = deleteProfile(name);
    if (!res.ok) {
      showToast("Couldn't delete profile: browser storage unavailable.");
      return;
    }
    _renderProfileSelect('');
    const nameInput = document.getElementById('profileNameInput');
    /* istanbul ignore else -- #profileNameInput is always present in the app shell */
    if (nameInput) nameInput.value = '';
    showToast('Profile deleted');
  }, { signal });
  document.getElementById('exportProfilesBtn')?.addEventListener('click', () => {
    const profiles = loadProfiles();
    if (profiles.length === 0) {
      showToast('No profiles to export.');
      return;
    }
    const blob = new Blob([JSON.stringify(profiles)], { type: 'application/json' });
    _downloadBlob(blob, `ballistics-profiles-${new Date().toISOString().slice(0, 10)}.json`);
  }, { signal });
  document.getElementById('importProfilesBtn')?.addEventListener('click', () => {
    document.getElementById('importProfilesInput')?.click();
  }, { signal });
  document.getElementById('importProfilesInput')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      showToast('File too large (max 256 KB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => showToast('Failed to read file');
    reader.onload = ev => {
      let parsed;
      try {
        parsed = JSON.parse(ev.target.result);
      } catch (_) {
        showToast('Invalid JSON file.');
        return;
      }
      if (!Array.isArray(parsed)) {
        showToast('File is not a profile array.');
        return;
      }
      const M          = parsed.length;
      // Deduplicate candidates by lowercased name — keep first occurrence only.
      // File-level duplicates are dropped silently (not counted as invalid/skipped).
      const seenInFile = new Set();
      let fileDups = 0;
      const candidates = parsed.filter(item => {
        if (!isValidProfile(item)) return false;
        const key = item.name.toLowerCase();
        if (seenInFile.has(key)) { fileDups++; return false; }
        seenInFile.add(key);
        return true;
      });
      const existingNames = new Set(loadProfiles().map(p => p.name.toLowerCase()));
      let successes = 0;
      let skipped   = 0;
      let declined  = 0;
      for (const candidate of candidates) {
        if (existingNames.has(candidate.name.toLowerCase())) {
          if (!window.confirm(`Replace existing profile "${candidate.name}"?`)) {
            declined++;
            continue;
          }
        }
        const res = saveProfile(candidate.name, candidate.params);
        if (res.ok) {
          successes++;
          existingNames.add(candidate.name.toLowerCase());
        } else {
          skipped++;
        }
      }
      const invalid = M - candidates.length - fileDups;
      const totalSkipped = skipped + invalid;
      showToast(
        `Imported ${successes} of ${M} profiles.` +
        (totalSkipped > 0 ? ` ${totalSkipped} skipped (invalid or limit reached).` : '') +
        (declined > 0 ? ` ${declined} declined.` : ''),
      );
      _renderProfileSelect('');
    };
    reader.readAsText(file);
    // Reset so the same file can be re-imported
    e.target.value = '';
  }, { signal });

  // UX-1 + ENH-5: Wire custom bullet form and unified drag CSV input
  document.getElementById('addCustomBulletBtn')?.addEventListener('click', openCustomBulletAdd, { signal });
  document.getElementById('customBulletCancelBtn')?.addEventListener('click', closeCustomBulletForm, { signal });
  document.getElementById('cbDragCsv')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    await _readDragCsvFile(file, {
      onSuccess(table) {
        _cbPendingDragTable = table;
        _cbPendingDragName  = file.name;
        _syncCbDragCsvUI('');
      },
      onError(msg) {
        _cbPendingDragTable = null;
        _cbPendingDragName  = '';
        _syncCbDragCsvUI(msg);
      },
    });
  }, { signal });
  document.getElementById('cbDragCsvClearBtn')?.addEventListener('click', () => {
    _cbPendingDragTable = null;
    _cbPendingDragName  = '';
    _syncCbDragCsvUI('');
  }, { signal });
  document.getElementById('customBulletForm')?.addEventListener('submit', e => {
    e.preventDefault();
    _handleCustomBulletSubmit();
  }, { signal });

  // UX-9: Theme toggle
  initThemeToggle();

  // Pin button toggles crosshair lock
  document.getElementById('readoutPin')?.addEventListener('click', toggleReadoutPin, { signal });

  if (_isAutoComputeEnabled() && selectedIds.size > 0) _scheduleAutoCompute();
}

// ── Custom bullet panel availability sync ─────────────────────────────────────
function _syncCustomPanelAvailability() {
  const addBtn = document.getElementById('addCustomBulletBtn');
  /* istanbul ignore else -- #addCustomBulletBtn is always present in the app shell */
  if (addBtn) addBtn.disabled = customStorageStatus === 'unavailable';
}

// ── Custom bullet form handlers ───────────────────────────────────────────────

function _syncCbDragCsvUI(errMsg) {
  const statusEl = document.getElementById('cbDragCsvStatus');
  const nameEl   = document.getElementById('cbDragCsvName');
  const errEl    = document.getElementById('cbDragCsv-error');
  const fileEl   = document.getElementById('cbDragCsv');
  /* istanbul ignore else -- #cbDragCsv-error is always present in the app shell */
  if (errEl) errEl.textContent = errMsg;
  /* istanbul ignore else -- #cbDragCsvStatus is always present in the app shell */
  if (statusEl) {
    if (_cbPendingDragTable) statusEl.removeAttribute('hidden');
    else statusEl.setAttribute('hidden', '');
  }
  /* istanbul ignore else -- #cbDragCsvName is always present in the app shell */
  if (nameEl) {
    nameEl.textContent = _cbPendingDragTable
      ? (_cbPendingDragName
        ? `${_cbPendingDragName} (${_cbPendingDragTable.length} rows) — uses sectional density, not BC.`
        : `Custom curve (${_cbPendingDragTable.length} rows) — uses sectional density, not BC.`)
      : '';
  }
  /* istanbul ignore else -- #cbDragCsv is always present in the app shell */
  if (!_cbPendingDragTable && fileEl) fileEl.value = '';
  _syncCbDragPreview();
}

/** Keep the preview in step with _cbPendingDragTable. Returns a promise for tests. */
function _syncCbDragPreview() {
  const box   = document.getElementById('cbDragPreview');
  const errEl = document.getElementById('cbDragPreviewError');
  if (!_cbPendingDragTable) {
    /* istanbul ignore else -- #cbDragPreview is always present in the app shell */
    if (box) box.hidden = true;                                      // synchronous: no chunk needed to hide
    if (!_lazyModPromises.dragPreview) return Promise.resolve();     // never loaded → nothing to destroy
  }
  return _loadDragPreview().then(
    // Read the table again here: it may have changed while the chunk loaded.
    m => (_cbPendingDragTable ? m.showDragPreview(_cbPendingDragTable) : m.hideDragPreview()),
    () => {
      if (!_cbPendingDragTable) return;            // cleared before the import rejected
      /* istanbul ignore else -- preview elements are always present in the app shell */
      if (box && errEl) { box.hidden = false; errEl.textContent = DRAG_PREVIEW_LOAD_ERROR_MSG; }
    },
  );
}

/** Open form in add mode. */
export function openCustomBulletAdd() {
  pendingDeleteId = null;
  editingCustomId = null;
  _cbPendingDragTable = null;
  _cbPendingDragName  = '';
  _syncCbDragCsvUI('');
  const form = document.getElementById('customBulletForm');
  const title = document.getElementById('customBulletFormTitle');
  /* istanbul ignore else -- #customBulletForm is always present in the app shell */
  if (form) {
    form.removeAttribute('hidden');
    ['cbName','cbShortName','cbBulletWeightGrains','cbBcG1','cbBcG7','cbBcG5',
     'cbBulletDiameterInches','cbMuzzleVelocityFps'].forEach(id => {
      const el = document.getElementById(id);
      /* istanbul ignore else -- field inputs are always present in the app shell */
      if (el) { el.value = ''; el.removeAttribute('aria-invalid'); }
    });
    ['cbName','cbShortName','cbBulletWeightGrains','cbBcG1','cbBcG7','cbBcG5',
     'cbBulletDiameterInches','cbMuzzleVelocityFps'].forEach(id => {
      const errEl = document.getElementById(id + '-error');
      /* istanbul ignore else -- error elements are always present in the app shell */
      if (errEl) errEl.textContent = '';
    });
    const formErr = document.getElementById('customBulletFormError');
    /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
    if (formErr) formErr.textContent = '';
  }
  /* istanbul ignore else -- #customBulletFormTitle is always present in the app shell */
  if (title) title.textContent = 'Add custom bullet';
  const addBtn = document.getElementById('addCustomBulletBtn');
  /* istanbul ignore else -- #addCustomBulletBtn is always present in the app shell */
  if (addBtn) addBtn.setAttribute('aria-expanded', 'true');
  document.getElementById('cbName')?.focus();
}

/** Open form in edit mode, pre-populated from the record. */
export function openCustomBulletEdit(id) {
  const record = customRecords.find(r => r.id === id);
  if (!record) return;
  pendingDeleteId = null;
  editingCustomId = id;
  _cbPendingDragTable = record.customDragTable
    ? record.customDragTable.map(p => ({ mach: p.mach, cd: p.cd }))
    : null;
  _cbPendingDragName = '';
  _syncCbDragCsvUI('');
  const form  = document.getElementById('customBulletForm');
  const title = document.getElementById('customBulletFormTitle');
  /* istanbul ignore else -- #customBulletForm is always present in the app shell */
  if (form) {
    form.removeAttribute('hidden');
    const set = (fieldId, val) => {
      const el = document.getElementById(fieldId);
      /* istanbul ignore else -- field inputs are always present in the app shell */
      if (el) { el.value = val; el.removeAttribute('aria-invalid'); }
    };
    set('cbName',                 record.name);
    set('cbShortName',            record.shortName);
    set('cbBulletWeightGrains',   String(record.bulletWeightGrains));
    set('cbBcG1',                 String(record.ballisticCoefficientG1));
    set('cbBcG7',                 record.ballisticCoefficientG7 != null ? String(record.ballisticCoefficientG7) : '');
    set('cbBcG5',                 record.ballisticCoefficientG5 != null ? String(record.ballisticCoefficientG5) : '');
    set('cbBulletDiameterInches', String(record.bulletDiameterInches));
    set('cbMuzzleVelocityFps',    String(record.muzzleVelocityFps));
    ['cbName','cbShortName','cbBulletWeightGrains','cbBcG1','cbBcG7','cbBcG5',
     'cbBulletDiameterInches','cbMuzzleVelocityFps'].forEach(fid => {
      const errEl = document.getElementById(fid + '-error');
      /* istanbul ignore else -- error elements are always present in the app shell */
      if (errEl) errEl.textContent = '';
    });
    const formErr = document.getElementById('customBulletFormError');
    /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
    if (formErr) formErr.textContent = '';
  }
  /* istanbul ignore else -- #customBulletFormTitle is always present in the app shell */
  if (title) title.textContent = 'Edit custom bullet';
  const addBtn = document.getElementById('addCustomBulletBtn');
  /* istanbul ignore else -- #addCustomBulletBtn is always present in the app shell */
  if (addBtn) addBtn.setAttribute('aria-expanded', 'true');
  document.getElementById('cbName')?.focus();
}

/** Close the custom bullet form and reset state. */
export function closeCustomBulletForm() {
  editingCustomId = null;
  _cbPendingDragTable = null;
  _cbPendingDragName  = '';
  _syncCbDragCsvUI('');
  const form   = document.getElementById('customBulletForm');
  const addBtn = document.getElementById('addCustomBulletBtn');
  /* istanbul ignore else -- #customBulletForm is always present in the app shell */
  if (form)   form.setAttribute('hidden', '');
  /* istanbul ignore else -- #addCustomBulletBtn is always present in the app shell */
  if (addBtn) {
    addBtn.setAttribute('aria-expanded', 'false');
    addBtn.focus();
  }
  ['cbName','cbShortName','cbBulletWeightGrains','cbBcG1','cbBcG7','cbBcG5',
   'cbBulletDiameterInches','cbMuzzleVelocityFps'].forEach(id => {
    const el = document.getElementById(id);
    /* istanbul ignore else -- field inputs are always present in the app shell */
    if (el) { el.value = ''; el.removeAttribute('aria-invalid'); }
    const errEl = document.getElementById(id + '-error');
    /* istanbul ignore else -- error elements are always present in the app shell */
    if (errEl) errEl.textContent = '';
  });
  const formErr = document.getElementById('customBulletFormError');
  /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
  if (formErr) formErr.textContent = '';
}

/**
 * Save a shared bullet (source: 'shared') to localStorage, converting it into
 * a regular saved custom bullet. Removes it from sharedRecords, updates bullets,
 * re-renders the list, and moves focus to the now-saved card.
 */
export function saveSharedBullet(id) {
  const rec = sharedRecords.find(r => r.id === id);
  if (!rec) return;

  // Check if id already exists in customRecords (race condition guard)
  if (customRecords.some(r => r.id === id)) {
    // Local copy already exists; just drop from sharedRecords
    sharedRecords = sharedRecords.filter(r => r.id !== id);
    bullets       = _rebuildBullets();
    _syncBulletIndex(bullets);
    renderBulletList();
    return;
  }

  // Med 3: enforce 50-bullet cap
  if (loadCustomBullets().records.length >= MAX_CUSTOM_BULLETS) {
    showToast('Custom bullet limit reached (50). Delete one to save this bullet.');
    return;
  }

  // Med 3: reject duplicate names (case-insensitive)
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

  customRecords  = next;
  sharedRecords  = sharedRecords.filter(r => r.id !== id);
  bullets        = _rebuildBullets();
  _syncBulletIndex(bullets);
  renderBulletList();
  showToast('Saved “' + rec.name + '” to your custom bullets');

  // Move focus to the saved card
  const card = document.getElementById('card-' + id);
  /* istanbul ignore else -- card is always present after renderBulletList() */
  if (card) card.focus();
}

export function requestCustomBulletDelete(id) {
  if (selectedIds.has(id)) {
    showToast('Deselect this bullet before deleting it.');
    return;
  }

  if (pendingDeleteId !== id) {
    pendingDeleteId = id;
    const listEl = document.getElementById('bulletList');
    /* istanbul ignore else -- #bulletList is always present in the app shell */
    if (listEl) {
      const card = document.getElementById('card-' + id);
      /* istanbul ignore else -- card is always present when the custom bullet exists */
      if (card) {
        const delBtn = card.querySelector('.bullet-delete-btn');
        /* istanbul ignore else -- .bullet-delete-btn is always present on custom cards */
        if (delBtn) {
          delBtn.classList.add('confirming');
          delBtn.textContent = 'Confirm';
          /* istanbul ignore next -- .bullet-name absent path is unreachable in app */
          const name = card.querySelector('.bullet-name')?.textContent ?? '';
          delBtn.setAttribute('aria-label', 'Confirm delete ' + name);
        }
      }
    }
    return;
  }

  const next   = removeCustomBullet(customRecords, id);
  const result = saveCustomBullets(next);
  if (!result.ok) {
    showToast("Couldn't delete: browser storage unavailable.");
    return;
  }

  customRecords  = next;
  bullets        = _rebuildBullets();
  _syncBulletIndex(bullets);
  pendingDeleteId = null;

  if (editingCustomId === id) closeCustomBulletForm();

  renderBulletList();
  showToast('Custom bullet deleted');
}

function _handleCustomBulletSubmit() {
  const getVal = id => /* istanbul ignore next */ document.getElementById(id)?.value ?? '';
  const raw = {
    name:                   getVal('cbName'),
    shortName:              getVal('cbShortName'),
    bulletWeightGrains:     getVal('cbBulletWeightGrains'),
    ballisticCoefficientG1: getVal('cbBcG1'),
    ballisticCoefficientG7: getVal('cbBcG7'),
    ballisticCoefficientG5: getVal('cbBcG5'),
    bulletDiameterInches:   getVal('cbBulletDiameterInches'),
    muzzleVelocityFps:      getVal('cbMuzzleVelocityFps'),
  };

  const result = validateCustomBulletInput(raw, {
    records:      customRecords,
    builtInNames: getBuiltInBullets().map(b => b.name),
    editingId:    editingCustomId,
  });

  const fieldOrder = ['name','shortName','bulletWeightGrains','ballisticCoefficientG1',
                      'ballisticCoefficientG7','ballisticCoefficientG5','bulletDiameterInches','muzzleVelocityFps'];
  const inputIdMap = {
    name:                   'cbName',
    shortName:              'cbShortName',
    bulletWeightGrains:     'cbBulletWeightGrains',
    ballisticCoefficientG1: 'cbBcG1',
    ballisticCoefficientG7: 'cbBcG7',
    ballisticCoefficientG5: 'cbBcG5',
    bulletDiameterInches:   'cbBulletDiameterInches',
    muzzleVelocityFps:      'cbMuzzleVelocityFps',
  };

  if (!result.ok) {
    Object.values(inputIdMap).forEach(inputId => {
      const el = document.getElementById(inputId);
      /* istanbul ignore else -- field inputs are always present in the app shell */
      if (el) el.removeAttribute('aria-invalid');
      const errEl = document.getElementById(inputId + '-error');
      /* istanbul ignore else -- error elements are always present in the app shell */
      if (errEl) errEl.textContent = '';
    });
    const formErrEl = document.getElementById('customBulletFormError');
    /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
    if (formErrEl) formErrEl.textContent = '';

    const errorFields = new Set();
    result.errors.forEach(({ field, message }) => {
      if (field === 'form') {
        const formErrEl2 = document.getElementById('customBulletFormError');
        /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
        if (formErrEl2) formErrEl2.textContent = message;
        return;
      }
      const inputId = inputIdMap[field];
      /* istanbul ignore else -- field names always map to known input ids */
      if (inputId) {
        const el = document.getElementById(inputId);
        /* istanbul ignore else -- field inputs are always present in the app shell */
        if (el) el.setAttribute('aria-invalid', 'true');
        const errEl = document.getElementById(inputId + '-error');
        /* istanbul ignore else -- error elements are always present in the app shell */
        if (errEl) errEl.textContent = message;
        errorFields.add(field);
      }
    });
    const firstField = fieldOrder.find(f => errorFields.has(f));
    if (firstField) document.getElementById(inputIdMap[firstField])?.focus();
    return;
  }

  const isEditing  = editingCustomId != null;
  const payload    = { ...result.value, customDragTable: _cbPendingDragTable };
  const next       = upsertCustomBullet(customRecords, payload, editingCustomId);
  const saveResult = saveCustomBullets(next);
  if (!saveResult.ok) {
    const formErrEl = document.getElementById('customBulletFormError');
    /* istanbul ignore else -- #customBulletFormError is always present in the app shell */
    if (formErrEl) formErrEl.textContent = "Couldn't save: browser storage is full or unavailable.";
    return;
  }

  customRecords = next;
  bullets       = _rebuildBullets();
  _syncBulletIndex(bullets);
  closeCustomBulletForm();
  renderBulletList();
  showToast(isEditing ? 'Custom bullet updated' : 'Custom bullet added');
}

// ── State helpers (for test access) ──────────────────────────────────────────
function _getState() {
  return {
    bullets, _bulletById, selectedIds, lastResults, lastReq, unitSystem,
    ..._getChartState(),
    customRecords, customStorageStatus, editingCustomId, pendingDeleteId,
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
  _focusedBulletIdx = 0;
  _teardownBulletListDelegation();
  bullets = []; _syncBulletIndex(bullets); selectedIds = new Set(); lastResults = [];
  _dopeDirty = false; _pendingDopeReq = null; _toolCardsCleared = false;
  sweepMode = false; sweepResults = null; lastReq = null; _resultsImported = false;
  unitSystem = UNIT_SYSTEMS.METRIC;
  setUnitSystemState(UNIT_SYSTEMS.METRIC);
  _cbPendingDragTable = null;
  _cbPendingDragName  = '';
  customRecords = []; customStorageStatus = 'ok';
  editingCustomId = null; pendingDeleteId = null;
  sharedRecords = [];
  _lazyModPromises.io = null;
  _lazyModPromises.tools = null;
  _lazyModPromises.dragCsv = null;
  _lazyModPromises.sweep = null;
  _lazyModPromises.dragPreview = null;
  _toolsInitialized = false;
  _lastSavedPrefs = new Map();
  if (_simAbortController) { _simAbortController.abort(); _simAbortController = null; }
  if (_initListenerController) { _initListenerController.abort(); _initListenerController = null; }
}
function _setBullets(b)             { bullets = b; _syncBulletIndex(bullets); }
function _setSelectedIds(s)         { selectedIds = s; }
function _setLastResults(r)         { lastResults = r; }
function _setCustomRecords(r)       { customRecords = r; }
function _setCustomStorageStatus(s) { customStorageStatus = s; }
function _setSharedRecords(r)       { sharedRecords = r; }
const _defaultBcLoadSimulate = () => import('./physics/engine.ts').then(m => m.simulate);
let _bcLoadSimulateFn = _defaultBcLoadSimulate;
function _setBcLoadSimulate(fn)     { _bcLoadSimulateFn = fn ?? _defaultBcLoadSimulate; }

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
  exportTrajectoryCSV,
  exportCSV, exportJSON, exportMarkdown, exportPNG, importResultsFromFile,
  openSidebar, closeSidebar,
  currentState, syncUrl, copyLink,
  updateSweepButtonVisibility, runSweep, clearSweep, renderSweepCharts, _loadSweep,
  _getState, _resetState, _setBullets, _setSelectedIds, _setLastResults, _setBcLoadSimulate,
  _loadIo, _loadTools, _loadDragCsv,
  debounce,
  _setCustomRecords, _setCustomStorageStatus, _setSharedRecords,
  _renderRecentPanel,
  initThemeToggle,
  setUnitSystem, toggleUnitSystem,
};
