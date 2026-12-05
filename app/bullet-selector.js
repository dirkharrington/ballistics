// ── Bullet Selector, Search, Quick-Filter Chips & Recent Combos Controller ────
import {
  isCustomBulletId, renderCustomBulletGroup,
  syncCustomDeleteGuards, syncCustomRovingTabindex,
} from './custom-bullets.js';
import { escapeHtml, loadRecentCombos } from './prefs.js';
import { toDisplay, unitLabel } from './units.js';
import { colorFor } from './charts.js';

/**
 * Create the controller managing `#bulletList`, built-in + custom roving tabindex,
 * search filtering, quick-filter chips, selection metadata, and recent combos.
 */
export function createBulletSelectorController(ctx) {
  let _focusedBulletIdx = 0;
  let _bulletFilter = 'all';
  let _bulletListDelegatedEl = null;
  let _bulletListDelegationController = null;
  let _searchTextCache = new WeakMap();

  function teardownDelegation() {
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
    let cached = _searchTextCache.get(card);
    if (cached !== undefined) return cached;
    const id = card.dataset.builtinBulletId || card.id.replace(/^card-/, '');
    const b = ctx.getBulletById(id);
    const name = card.querySelector('.bullet-name')?.textContent ?? '';
    const specs = card.querySelector('.bullet-specs')?.textContent ?? '';
    const badge = card.querySelector('.bullet-badge')?.textContent ?? '';
    cached = [b?.name, b?.shortName, name, badge, specs].filter(Boolean).join(' ').toLowerCase();
    _searchTextCache.set(card, cached);
    return cached;
  }

  function syncBulletFilterChips() {
    const customCount = ctx.getCustomCount();
    const selectedIds = ctx.getSelectedIds();
    if (_bulletFilter === 'custom' && customCount === 0) {
      _bulletFilter = 'all';
    }
    const selChip = document.getElementById('filterChipSelected');
    if (selChip) selChip.textContent = `Selected (${selectedIds.size})`;
    const customChip = document.getElementById('filterChipCustom');
    if (customChip) customChip.hidden = customCount === 0;
    document.querySelectorAll('#bulletFilterChips .filter-chip[data-filter]').forEach(btn => {
      const isActive = btn.dataset.filter === _bulletFilter;
      if (isActive) btn.classList.add('active');
      else btn.classList.remove('active');
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  function filterBulletList() {
    const input = document.getElementById('bulletSearch');
    const clearBtn = document.getElementById('bulletSearchClear');
    const emptyEl = document.getElementById('bulletSearchEmpty');
    const list = document.getElementById('bulletList');
    const query = (input?.value ?? '').trim().toLowerCase();
    const selectedIds = ctx.getSelectedIds();

    if (clearBtn) clearBtn.hidden = query === '';
    if (!list) return;

    const builtIns = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')];
    const customs = [...list.querySelectorAll('.bullet-card--custom')];
    let visibleCount = 0;

    for (const card of builtIns) {
      const id = card.dataset.builtinBulletId;
      const chipMatch = _bulletFilter === 'all' || (_bulletFilter === 'selected' && selectedIds.has(id));
      const match = chipMatch && (query === '' || _cardSearchText(card).includes(query));
      card.hidden = !match;
      if (match) visibleCount++;
    }

    let visibleCustomCount = 0;
    for (const card of customs) {
      const id = card.id.replace(/^card-/, '');
      const chipMatch = _bulletFilter === 'all'
        || _bulletFilter === 'custom'
        || (_bulletFilter === 'selected' && selectedIds.has(id));
      const match = chipMatch && (query === '' || _cardSearchText(card).includes(query));
      card.hidden = !match;
      if (match) {
        visibleCount++;
        visibleCustomCount++;
      }
    }

    const customGroup = document.getElementById('customBulletGroup');
    if (customGroup) {
      customGroup.hidden = (_bulletFilter !== 'all' || query !== '') && visibleCustomCount === 0;
    }

    if (emptyEl) {
      const hasFilter = query !== '' || _bulletFilter !== 'all';
      emptyEl.hidden = !hasFilter || visibleCount > 0;
      emptyEl.textContent = (_bulletFilter === 'selected' && selectedIds.size === 0 && query === '')
        ? 'No rounds selected'
        : 'No matching rounds';
    }
    _syncBuiltInRovingTabindex();
    syncCustomRovingTabindex(customGroup || list);
  }

  function setBulletFilter(mode) {
    let next = (mode === 'selected' || mode === 'custom') ? mode : 'all';
    if (next === 'custom' && ctx.getCustomCount() === 0) next = 'all';
    _bulletFilter = next;
    syncBulletFilterChips();
    filterBulletList();
  }

  function syncSelectionFilter() {
    if (_bulletFilter !== 'selected') return;
    if (ctx.getSelectedIds().size === 0) _bulletFilter = 'all';
    syncBulletFilterChips();
    filterBulletList();
  }

  function _ensureBulletListDelegation(list) {
    if (_bulletListDelegatedEl === list) return;
    teardownDelegation();
    _bulletListDelegatedEl = list;
    _bulletListDelegationController = new AbortController();
    const { signal } = _bulletListDelegationController;
    list.addEventListener('click', e => {
      const card = e.target.closest('.bullet-card[data-builtin-bullet-id]');
      if (card) {
        _syncBuiltInRovingTabindex(card);
        ctx.onToggleBullet(card.dataset.builtinBulletId);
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
        ctx.onToggleBullet(card.dataset.builtinBulletId);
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

  function syncSelectionMeta() {
    const selectedIds = ctx.getSelectedIds();
    const countEl = document.getElementById('selectedCount');
    if (countEl) countEl.textContent = `${selectedIds.size} / ${ctx.maxSelectedBullets} selected`;
    const clearBtn = document.getElementById('clearSelectionBtn');
    if (clearBtn) clearBtn.disabled = selectedIds.size === 0;
    syncBulletFilterChips();
  }

  function renderBulletList() {
    _searchTextCache = new WeakMap();
    const list = document.getElementById('bulletList');
    const allBullets = ctx.getBullets();
    const selectedIds = ctx.getSelectedIds();
    const unitSystem = ctx.getUnitSystem();
    const builtIns = allBullets.filter(b => !isCustomBulletId(b.id));
    const customs  = allBullets.filter(b =>  isCustomBulletId(b.id));
    const mvUnit = unitLabel('velocity', unitSystem);

    list.innerHTML = builtIns.map((b, i) => {
      const isActive = selectedIds.has(b.id);
      const mvDisp = toDisplay('velocity', b.muzzleVelocityMps, unitSystem);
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
      storageStatus: ctx.getStorageStatus(),
      unitSystem,
      onToggle: ctx.onToggleBullet,
      onEdit:   ctx.onEditCustom,
      onDelete: ctx.onDeleteCustom,
      onSave:   ctx.onSaveShared,
    });
    syncCustomDeleteGuards(list, selectedIds);
    ctx.clearPendingDelete();

    syncBulletFilterChips();
    filterBulletList();
    syncSelectionMeta();
  }

  function syncSingleBulletCard(id) {
    const selectedIds = ctx.getSelectedIds();
    const card = document.getElementById('card-' + id);
    if (card) {
      const isActive = selectedIds.has(id);
      card.classList.toggle('active', isActive);
      card.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
    syncSelectionMeta();
    syncSelectionFilter();
    syncCustomDeleteGuards(document.getElementById('bulletList'), selectedIds);
    ctx.onSelectionSynced();
  }

  function updateBulletCards() {
    const selectedIds = ctx.getSelectedIds();
    ctx.getBullets().forEach(b => {
      const card = document.getElementById('card-' + b.id);
      if (card) {
        const isActive = selectedIds.has(b.id);
        card.classList.toggle('active', isActive);
        card.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    });
    syncSelectionMeta();
    syncSelectionFilter();
    syncCustomDeleteGuards(document.getElementById('bulletList'), selectedIds);
    ctx.onSelectionSynced();
  }

  function renderRecentPanel() {
    const details = document.getElementById('recentCombos');
    const combos = loadRecentCombos();
    if (combos.length === 0) {
      details.setAttribute('hidden', '');
      return;
    }
    details.removeAttribute('hidden');
    details.querySelector('summary').textContent = `Recent (${combos.length})`;
    const list = details.querySelector('.recent-combo-list');
    list.replaceChildren();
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

  function wireEvents(signal) {
    signal.addEventListener('abort', teardownDelegation, { once: true });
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
      input.value = '';
      filterBulletList();
      input.focus();
    }, { signal });
    document.getElementById('bulletFilterChips')?.addEventListener('click', e => {
      const btn = e.target.closest('.filter-chip[data-filter]');
      if (btn) setBulletFilter(btn.dataset.filter);
    }, { signal });
    document.getElementById('clearSelectionBtn')?.addEventListener('click', ctx.onClearSelection, { signal });
    document.getElementById('recentCombos')?.addEventListener('click', e => {
      const btn = e.target.closest('.recent-combo-btn');
      if (!btn) return;
      let ids;
      try { ids = JSON.parse(btn.dataset.ids ?? '[]'); } catch (_) { return; }
      if (!Array.isArray(ids)) return;
      ctx.onClearSelection();
      for (const id of ids) {
        if (ctx.getBulletById(id)) ctx.onToggleBullet(id);
      }
    }, { signal });
  }

  return {
    filterBulletList,
    renderBulletList,
    syncSelectionMeta,
    syncSingleBulletCard,
    updateBulletCards,
    renderRecentPanel,
    wireEvents,
    resetState: () => {
      _focusedBulletIdx = 0;
      _bulletFilter = 'all';
      teardownDelegation();
    },
  };
}
