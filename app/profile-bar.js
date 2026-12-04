// ── Rifle profile selector, apply, save & delete controller ──────────────────
import { loadProfiles, saveProfile, deleteProfile, isValidProfile } from './profiles.js';
import { syncClickCustomVisibility } from './clicks.js';
import { showToast } from './prefs.js';
import { setInputVal, setMetricInputVal } from './unit-dom.js';

function _downloadProfilesBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Re-render the `#profileSelect` dropdown options and delete-button disabled state. */
function renderProfileSelect(selectedName = '') {
  const select = document.getElementById('profileSelect');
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
  document.getElementById('deleteProfileBtn').disabled = !select.value;
}

/** Apply a saved rifle profile object to all inputs, selection, prefs, URL, and auto-compute. */
async function applyProfile(profile, ctx) {
  const p = profile.params;
  if (p.units && p.units !== ctx.getUnitSystem()) {
    await ctx.setUnitSystem(p.units, { persist: true });
  }
  const sys = ctx.getUnitSystem();
  setMetricInputVal('zeroRange',   'range',       p.zero,        sys);
  setMetricInputVal('maxRange',    'range',       p.maxRange,    sys);
  setMetricInputVal('windSpeed',   'windSpeed',   p.wind,        sys);
  setInputVal('windDir',           String(p.windDir));
  setMetricInputVal('altitude',    'altitude',    p.altitude,    sys);
  setMetricInputVal('temperature', 'temp',        p.temp,        sys);
  setMetricInputVal('step',        'step',        p.step,        sys);
  setMetricInputVal('sightHeight', 'sightHeight', p.sightHeight, sys);
  setInputVal('shootingAngle',     String(p.angle));
  setInputVal('dragModel',         p.dragModel);
  if (p.clickValue != null) {
    setInputVal('clickValue',       p.clickValue);
    setInputVal('clickValueCustom', String(p.clickValueCustom ?? 0.25));
    syncClickCustomVisibility();
    document.getElementById('clickValue')?.dispatchEvent(new Event('change'));
  }
  setInputVal('twistRate',         p.twistRate != null ? String(p.twistRate) : '');
  setInputVal('latitudeDeg',       p.latitudeDeg != null ? String(p.latitudeDeg) : '');
  setInputVal('azimuthDeg',        p.azimuthDeg != null ? String(p.azimuthDeg) : '');
  setMetricInputVal('pressureHpa', 'pressure',    p.pressureHpa ?? null, sys);
  setMetricInputVal('mvSens',      'mvSens',      p.mvSens ?? 0,         sys);
  setInputVal('humidityPercent',   p.humidityPercent != null ? String(p.humidityPercent) : '');
  document.getElementById('includeEotvos').checked = Boolean(p.includeEotvos);

  ctx.setSelectedBulletIds(p.bulletIds);
  ctx.updateBulletCards();
  ctx.updateSweepButtonVisibility();

  document.getElementById('profileNameInput').value = profile.name;
  document.getElementById('deleteProfileBtn').disabled = false;

  ctx.savePrefs();
  ctx.syncUrl();
  ctx.syncAdvancedParamGroups({ autoExpand: true });
  ctx.scheduleAutoComputeIfEnabled();
  showToast('Profile loaded');
}

/** Populate the profile bar and wire load / save / delete handlers using `signal`. */
export function initProfileBar(ctx, signal) {
  renderProfileSelect();
  document.getElementById('profileSelect')?.addEventListener('change', async e => {
    const name = e.target.value;
    document.getElementById('deleteProfileBtn').disabled = !name;
    if (!name) return;
    const match = loadProfiles().find(p => p.name === name);
    /* istanbul ignore else -- selected option always corresponds to a saved profile */
    if (match) await applyProfile(match, ctx);
  }, { signal });
  document.getElementById('saveProfileBtn')?.addEventListener('click', () => {
    const nameInput = document.getElementById('profileNameInput');
    const select    = document.getElementById('profileSelect');
    const name      = (nameInput?.value ?? '').trim() || select?.value || '';
    const twistRaw  = document.getElementById('twistRate')?.value;
    const clickValue = document.getElementById('clickValue')?.value;
    const clickCustom = Number(document.getElementById('clickValueCustom')?.value);
    const params    = {
      ...ctx.currentState(),
      ...(clickValue ? { clickValue, clickValueCustom: clickCustom > 0 ? clickCustom : 0.25 } : {}),
      ...(twistRaw ? { twistRate: +twistRaw } : {}),
    };
    const res = saveProfile(name, params);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    document.getElementById('profileNameInput').value = res.profile.name;
    renderProfileSelect(res.profile.name);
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
    renderProfileSelect('');
    document.getElementById('profileNameInput').value = '';
    showToast('Profile deleted');
  }, { signal });
  document.getElementById('exportProfilesBtn')?.addEventListener('click', () => {
    const profiles = loadProfiles();
    if (profiles.length === 0) {
      showToast('No profiles to export.');
      return;
    }
    const blob = new Blob([JSON.stringify(profiles)], { type: 'application/json' });
    _downloadProfilesBlob(blob, `ballistics-profiles-${new Date().toISOString().slice(0, 10)}.json`);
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
      renderProfileSelect('');
    };
    reader.readAsText(file);
    e.target.value = '';
  }, { signal });
}
