// ── Custom Bullet Form, Storage & Drag CSV Controller ─────────────────────────
import {
  loadCustomBullets, saveCustomBullets, migrateLegacyCustomRounds,
  upsertCustomBullet, removeCustomBullet, validateCustomBulletInput,
  CUSTOM_BULLET_LIMITS, CUSTOM_BULLET_METRIC_LIMITS,
} from './custom-bullets.js';
import { showToast } from './prefs.js';
import { G_PER_GRAIN, M_PER_FOOT, MM_PER_INCH } from './units.js';

const PHYSICS_NOTICE_KEY     = 'bv_physicsNotice';
const PHYSICS_NOTICE_VALUE   = 'los1';
const PHYSICS_NOTICE_MSG     = 'Important: elevation was wrong in earlier versions of this app. Drop and come-ups were measured from the bore instead of your line of sight, so the DOPE card told you to dial about 2 to 4 MOA too much elevation. This version fixes that. Throw away DOPE cards and exported tables made before this update.';
const PHYSICS_NOTICE_TRUED_MSG = 'These trued bullets were calculated from the wrong values. Re-run MV or BC truing with your own observed drops before you use them:';
const MAX_NOTICE_BULLETS     = 10;

const CB_FIELD_IDS = [
  'cbName', 'cbShortName', 'cbBulletWeightGrains', 'cbBcG1',
  'cbBcG7', 'cbBcG5', 'cbBulletDiameterInches', 'cbMuzzleVelocityFps',
];
const CB_UNIT_FIELD_IDS = ['cbBulletWeightGrains', 'cbBulletDiameterInches', 'cbMuzzleVelocityFps'];

/**
 * Create the controller managing custom bullet catalog persistence, add/edit/delete
 * workflows, unit-mode switching, template prefill, and custom drag CSV upload.
 */
export function createCustomBulletFormController(ctx) {
  let _cbPendingDragTable = null;
  let _cbPendingDragName  = '';
  let _cbFormUnit         = 'imperial';
  let customRecords       = [];
  let customStorageStatus = 'ok';
  let editingCustomId     = null;
  let pendingDeleteId     = null;

  async function _readDragCsvFile(file, { onSuccess, onError }) {
    if (!file) return;
    if (file.size > 64 * 1024) {
      onError('File too large (max 64 KB).');
      return;
    }
    let parseDragCsv;
    try {
      ({ parseDragCsv } = await ctx.loadDragCsv());
    } catch (_) {
      onError(ctx.dragCsvErrorMsg);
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

  function syncPanelAvailability() {
    const addBtn = document.getElementById('addCustomBulletBtn');
    if (addBtn) addBtn.disabled = customStorageStatus === 'unavailable';
  }

  function _syncCbDragPreview() {
    const box   = document.getElementById('cbDragPreview');
    const errEl = document.getElementById('cbDragPreviewError');
    if (!_cbPendingDragTable) {
      if (box) box.hidden = true;
      if (!ctx.isDragPreviewLoaded?.()) return Promise.resolve();
    }
    return ctx.loadDragPreview().then(
      m => (_cbPendingDragTable ? m.showDragPreview(_cbPendingDragTable) : m.hideDragPreview()),
      () => {
        if (!_cbPendingDragTable) return;
        if (box && errEl) { box.hidden = false; errEl.textContent = ctx.dragPreviewErrorMsg; }
      },
    );
  }

  function syncDragCsvUI(errMsg) {
    document.getElementById('cbDragCsv-error').textContent = errMsg;
    const statusEl = document.getElementById('cbDragCsvStatus');
    if (_cbPendingDragTable) statusEl.removeAttribute('hidden');
    else statusEl.setAttribute('hidden', '');
    document.getElementById('cbDragCsvName').textContent = _cbPendingDragTable
      ? (_cbPendingDragName
        ? `${_cbPendingDragName} (${_cbPendingDragTable.length} rows) — uses sectional density, not BC.`
        : `Custom curve (${_cbPendingDragTable.length} rows) — uses sectional density, not BC.`)
      : '';
    if (!_cbPendingDragTable) document.getElementById('cbDragCsv').value = '';
    _syncCbDragPreview();
  }

  function _syncCbUnitUI() {
    const isMetric = _cbFormUnit === 'metric';
    document.querySelectorAll('#cbUnitModeToggle .cb-unit-btn').forEach(btn => {
      const active = btn.dataset.cbUnit === _cbFormUnit;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const wUnit = document.getElementById('cbWeightUnit');
    const dUnit = document.getElementById('cbDiamUnit');
    const mUnit = document.getElementById('cbMvUnit');
    if (wUnit) wUnit.textContent = isMetric ? 'g' : 'gr';
    if (dUnit) dUnit.textContent = isMetric ? 'mm' : 'in';
    if (mUnit) mUnit.textContent = isMetric ? 'm/s' : 'fps';

    const limits = isMetric
      ? { ...CUSTOM_BULLET_LIMITS, ...CUSTOM_BULLET_METRIC_LIMITS }
      : CUSTOM_BULLET_LIMITS;
    const steps = isMetric
      ? { cbBulletWeightGrains: '0.01', cbBulletDiameterInches: '0.01', cbMuzzleVelocityFps: '1' }
      : { cbBulletWeightGrains: '0.1',  cbBulletDiameterInches: '0.001', cbMuzzleVelocityFps: '1' };
    const keyForId = {
      cbBulletWeightGrains:   'bulletWeightGrains',
      cbBulletDiameterInches: 'bulletDiameterInches',
      cbMuzzleVelocityFps:    'muzzleVelocityFps',
    };
    for (const id of CB_UNIT_FIELD_IDS) {
      const el = document.getElementById(id);
      if (!el) continue;
      const lim = limits[keyForId[id]];
      el.min  = String(lim.min);
      el.max  = String(lim.max);
      el.step = steps[id];
    }
  }

  function setFormUnit(nextUnit, { convertValues = true } = {}) {
    const normalized = nextUnit === 'metric' ? 'metric' : 'imperial';
    const prev = _cbFormUnit;
    _cbFormUnit = normalized;
    if (convertValues && normalized !== prev) {
      const round = (v, dp) => String(Math.round(v * 10 ** dp) / 10 ** dp);
      const convert = (id, fn, dp) => {
        const el = document.getElementById(id);
        if (!el || el.value.trim() === '') return;
        const n = Number(el.value);
        if (!Number.isFinite(n)) return;
        el.value = round(fn(n), dp);
      };
      if (normalized === 'metric') {
        convert('cbBulletWeightGrains',   v => v * G_PER_GRAIN, 2);
        convert('cbBulletDiameterInches', v => v * MM_PER_INCH, 2);
        convert('cbMuzzleVelocityFps',    v => v * M_PER_FOOT,  1);
      } else {
        convert('cbBulletWeightGrains',   v => v / G_PER_GRAIN, 1);
        convert('cbBulletDiameterInches', v => v / MM_PER_INCH, 3);
        convert('cbMuzzleVelocityFps',    v => v / M_PER_FOOT,  0);
      }
    }
    _syncCbUnitUI();
  }

  function _populateTemplateSelect() {
    const sel = document.getElementById('cbTemplateSelect');
    if (!sel) return;
    sel.replaceChildren();
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '— Start blank or copy from round —';
    sel.appendChild(blank);
    for (const b of ctx.getBullets()) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.name;
      sel.appendChild(opt);
    }
    sel.value = '';
  }

  function _applyTemplate(bulletId) {
    const b = ctx.getBulletById(bulletId);
    /* istanbul ignore if -- option value always maps to an indexed catalog bullet */
    if (!b) return;
    const isMetric = _cbFormUnit === 'metric';
    const mvMps = b.nominalMuzzleVelocityMps ?? b.muzzleVelocityMps;
    const set = (id, val) => {
      const el = document.getElementById(id);
      el.value = val;
      el.removeAttribute('aria-invalid');
      document.getElementById(id + '-error').textContent = '';
    };
    set('cbName', `${b.name.slice(0, 55)} (custom)`);
    set('cbShortName', String(b.shortName || b.name).slice(0, 14) + '*');
    set('cbBulletWeightGrains', isMetric
      ? String(Math.round(b.bulletWeightGrams * 100) / 100)
      : String(Math.round((b.bulletWeightGrams / G_PER_GRAIN) * 10) / 10));
    set('cbBcG1', String(b.ballisticCoefficient));
    set('cbBcG7', b.ballisticCoefficientG7 != null ? String(b.ballisticCoefficientG7) : '');
    set('cbBcG5', b.ballisticCoefficientG5 != null ? String(b.ballisticCoefficientG5) : '');
    set('cbBulletDiameterInches', isMetric
      ? String(Math.round(b.bulletDiameterMm * 100) / 100)
      : String(Math.round((b.bulletDiameterMm / MM_PER_INCH) * 1000) / 1000));
    set('cbMuzzleVelocityFps', isMetric
      ? String(Math.round(mvMps))
      : String(Math.round(mvMps / M_PER_FOOT)));
  }

  function _clearFormFields() {
    CB_FIELD_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.value = ''; el.removeAttribute('aria-invalid'); }
      document.getElementById(id + '-error').textContent = '';
    });
    document.getElementById('customBulletFormError').textContent = '';
  }

  function openAdd() {
    pendingDeleteId = null;
    editingCustomId = null;
    _cbPendingDragTable = null;
    _cbPendingDragName  = '';
    syncDragCsvUI('');
    setFormUnit('imperial', { convertValues: false });
    _populateTemplateSelect();
    const tplWrap = document.getElementById('cbTemplateWrap');
    if (tplWrap) tplWrap.hidden = false;
    const form = document.getElementById('customBulletForm');
    form.removeAttribute('hidden');
    _clearFormFields();
    document.getElementById('customBulletFormTitle').textContent = 'Add custom bullet';
    document.getElementById('addCustomBulletBtn').setAttribute('aria-expanded', 'true');
    document.getElementById('cbName').focus();
  }

  function openEdit(id) {
    const record = customRecords.find(r => r.id === id);
    if (!record) return;
    pendingDeleteId = null;
    editingCustomId = id;
    _cbPendingDragTable = record.customDragTable
      ? record.customDragTable.map(p => ({ mach: p.mach, cd: p.cd }))
      : null;
    _cbPendingDragName = '';
    syncDragCsvUI('');
    setFormUnit('imperial', { convertValues: false });
    const tplWrap = document.getElementById('cbTemplateWrap');
    if (tplWrap) tplWrap.hidden = true;
    const form = document.getElementById('customBulletForm');
    form.removeAttribute('hidden');
    const set = (fieldId, val) => {
      const el = document.getElementById(fieldId);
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
    CB_FIELD_IDS.forEach(fid => {
      document.getElementById(fid + '-error').textContent = '';
    });
    document.getElementById('customBulletFormError').textContent = '';
    document.getElementById('customBulletFormTitle').textContent = 'Edit custom bullet';
    document.getElementById('addCustomBulletBtn').setAttribute('aria-expanded', 'true');
    document.getElementById('cbName').focus();
  }

  function close() {
    editingCustomId = null;
    _cbPendingDragTable = null;
    _cbPendingDragName  = '';
    syncDragCsvUI('');
    setFormUnit('imperial', { convertValues: false });
    document.getElementById('customBulletForm').setAttribute('hidden', '');
    const addBtn = document.getElementById('addCustomBulletBtn');
    addBtn.setAttribute('aria-expanded', 'false');
    addBtn.focus();
    _clearFormFields();
  }

  function requestDelete(id) {
    if (ctx.isSelected(id)) {
      showToast('Deselect this bullet before deleting it.');
      return;
    }

    if (pendingDeleteId !== id) {
      pendingDeleteId = id;
      const card = document.getElementById('card-' + id);
      const delBtn = card.querySelector('.bullet-delete-btn');
      delBtn.classList.add('confirming');
      delBtn.textContent = 'Confirm';
      const name = card.querySelector('.bullet-name').textContent;
      delBtn.setAttribute('aria-label', 'Confirm delete ' + name);
      return;
    }

    const next   = removeCustomBullet(customRecords, id);
    const result = saveCustomBullets(next);
    if (!result.ok) {
      showToast("Couldn't delete: browser storage unavailable.");
      return;
    }

    customRecords  = next;
    ctx.rebuildCatalog(customRecords);
    pendingDeleteId = null;

    if (editingCustomId === id) close();

    ctx.renderBulletList();
    showToast('Custom bullet deleted');
  }

  function handleSubmit() {
    const getVal = id => document.getElementById(id).value;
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
      builtInNames: ctx.getBuiltInBullets().map(b => b.name),
      editingId:    editingCustomId,
      inputUnit:    _cbFormUnit,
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
        document.getElementById(inputId).removeAttribute('aria-invalid');
        document.getElementById(inputId + '-error').textContent = '';
      });
      document.getElementById('customBulletFormError').textContent = '';

      const errorFields = new Set();
      result.errors.forEach(({ field, message }) => {
        if (field === 'form') {
          document.getElementById('customBulletFormError').textContent = message;
          return;
        }
        const inputId = inputIdMap[field];
        document.getElementById(inputId).setAttribute('aria-invalid', 'true');
        document.getElementById(inputId + '-error').textContent = message;
        errorFields.add(field);
      });
      const firstField = fieldOrder.find(f => errorFields.has(f));
      if (firstField) document.getElementById(inputIdMap[firstField]).focus();
      return;
    }

    const isEditing  = editingCustomId != null;
    const payload    = { ...result.value, customDragTable: _cbPendingDragTable };
    const next       = upsertCustomBullet(customRecords, payload, editingCustomId);
    const saveResult = saveCustomBullets(next);
    if (!saveResult.ok) {
      document.getElementById('customBulletFormError').textContent = "Couldn't save: browser storage is full or unavailable.";
      return;
    }

    customRecords = next;
    ctx.rebuildCatalog(customRecords);
    close();
    ctx.renderBulletList();
    showToast(isEditing ? 'Custom bullet updated' : 'Custom bullet added');
  }

  function saveTruedBullet(fields, baseBullet) {
    const existing = customRecords.find(r => r.name.toLowerCase() === fields.name.toLowerCase());
    const result = validateCustomBulletInput(fields, {
      records:      customRecords,
      builtInNames: ctx.getBuiltInBullets().map(b => b.name),
      editingId:    existing ? existing.id : null,
    });
    if (!result.ok) return { ok: false, message: result.errors[0].message };
    const payload = { ...result.value, customDragTable: baseBullet.customDragTable ?? null };
    const next = upsertCustomBullet(customRecords, payload, existing ? existing.id : null);
    if (!saveCustomBullets(next).ok) return { ok: false, message: "Couldn't save: browser storage is full or unavailable." };
    customRecords = next;
    ctx.rebuildCatalog(customRecords);
    ctx.renderBulletList();
    showToast(existing ? 'Trued bullet updated' : 'Trued bullet added');
    return { ok: true, name: result.value.name };
  }

  function initCatalog() {
    migrateLegacyCustomRounds(ctx.getBuiltInBullets().map(b => b.name));
    const { records, status } = loadCustomBullets();
    customRecords       = records;
    customStorageStatus = status;
    if (status === 'corrupt') {
      console.warn('Custom bullets: stored data was invalid and has been ignored');
    }
    ctx.rebuildCatalog(customRecords);
  }

  function _acknowledgePhysicsNotice() {
    try { localStorage.setItem(PHYSICS_NOTICE_KEY, PHYSICS_NOTICE_VALUE); } catch (_) { /* ignore */ }
  }

  function renderPhysicsNotice(hadStoredStateAtLoad, signal) {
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

  function wireEvents(signal) {
    document.getElementById('addCustomBulletBtn')?.addEventListener('click', openAdd, { signal });
    document.getElementById('customBulletCancelBtn')?.addEventListener('click', close, { signal });
    document.getElementById('cbTemplateSelect')?.addEventListener('change', e => {
      if (e.target.value) _applyTemplate(e.target.value);
    }, { signal });
    document.getElementById('cbUnitModeToggle')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-cb-unit]');
      if (btn) setFormUnit(btn.dataset.cbUnit);
    }, { signal });
    document.getElementById('cbDragCsv')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      await _readDragCsvFile(file, {
        onSuccess(table) {
          _cbPendingDragTable = table;
          _cbPendingDragName  = file.name;
          syncDragCsvUI('');
        },
        onError(msg) {
          _cbPendingDragTable = null;
          _cbPendingDragName  = '';
          syncDragCsvUI(msg);
        },
      });
    }, { signal });
    document.getElementById('cbDragCsvClearBtn')?.addEventListener('click', () => {
      _cbPendingDragTable = null;
      _cbPendingDragName  = '';
      syncDragCsvUI('');
    }, { signal });
    document.getElementById('customBulletForm')?.addEventListener('submit', e => {
      e.preventDefault();
      handleSubmit();
    }, { signal });
  }

  return {
    initCatalog,
    renderPhysicsNotice,
    syncPanelAvailability,
    wireEvents,
    openAdd,
    openEdit,
    close,
    requestDelete,
    saveTruedBullet,
    clearPendingDelete: () => { pendingDeleteId = null; },
    getRecords: () => customRecords,
    getStorageStatus: () => customStorageStatus,
    setRecords: r => { customRecords = r; },
    setStorageStatus: s => { customStorageStatus = s; },
    getStateFields: () => ({ customRecords, customStorageStatus, editingCustomId, pendingDeleteId }),
    resetState: () => {
      _cbFormUnit = 'imperial';
      _cbPendingDragTable = null;
      _cbPendingDragName  = '';
      customRecords = [];
      customStorageStatus = 'ok';
      editingCustomId = null;
      pendingDeleteId = null;
    },
  };
}
