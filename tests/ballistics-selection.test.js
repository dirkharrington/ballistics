const { mountAppDOM, setupTestEnv, resetBallisticsTestState, CUSTOM_BULLETS_KEY, makeCustomRecord } = require('./helpers/dom-fixture.js');
const { flushMicrotasks } = setupTestEnv();

const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

jest.mock('../app/physics/engine-async.ts', () => {
  let actualEngine;
  const getActualEngine = () => (actualEngine ??= jest.requireActual('../app/physics/engine.ts'));
  return {
    simulateAsync: jest.fn(),
    solveBCAsync: jest.fn(),
    solveTruedMVAsync: jest.fn(p => Promise.resolve(getActualEngine().solveTruedMV(p))),
    solveTruedBCAsync: jest.fn(p => Promise.resolve(getActualEngine().solveTruedBC(p))),
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulateAsync } = require('../app/physics/engine-async.ts');
const { PREF_KEYS, PREF_DEFAULTS, AUTO_COMPUTE_KEY } = require('../app/prefs.js');
const mod = require('../app/ballistics.js');

beforeEach(() => {
  resetBallisticsTestState(mod, {
    MockChart,
    mockChartDestroy,
    mockChartUpdate,
    mockChartDraw,
    simulateAsync,
  });
});

afterAll(() => {
  jest.useRealTimers();
});
describe('renderBulletList', () => {
  beforeEach(() => mod._setBullets(mod.getBuiltInBullets()));

  test('renders a card for each bullet', () => {
    mod.renderBulletList();
    const cards = document.querySelectorAll('.bullet-card');
    expect(cards).toHaveLength(10);
  });

  test('each card has the bullet name', () => {
    mod.renderBulletList();
    const names = [...document.querySelectorAll('.bullet-name')].map(el => el.textContent.trim());
    expect(names).toContain('.223 Rem 55gr FMJ');
    expect(names).toContain('.308 Win 168gr BTHP');
  });

  test('unknown bullet id gets fallback color', () => {
    mod._setBullets([{ id: 'unknown-id', name: 'Unknown', ballisticCoefficient: 0.3, muzzleVelocityMps: 610 }]);
    mod.renderBulletList();
    const card = document.getElementById('card-unknown-id');
    expect(card.style.cssText).toContain('#4ADE80');
  });

  test('XSS payload in bullet name is escaped', () => {
    const xssName = '<img src=x onerror=alert(1)>';
    mod._setBullets([{ id: 'xss-test', name: xssName, ballisticCoefficient: 0.3, muzzleVelocityMps: 610 }]);
    mod.renderBulletList();
    const html = document.getElementById('bulletList').innerHTML;
    // Unescaped <img would be injected as a real element; escaped form is safe text
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  test('ACC-1 / REL-6: built-in cards have role="button" and roving tabindex ("0" on first, "-1" on others)', () => {
    mod.renderBulletList();
    const cards = document.querySelectorAll('#bulletList > .bullet-card');
    expect(cards.length).toBeGreaterThan(0);
    cards.forEach((card, idx) => {
      expect(card.getAttribute('tabindex')).toBe(idx === 0 ? '0' : '-1');
      expect(card.getAttribute('role')).toBe('button');
    });
  });

  test('ACC-1: unselected card has aria-pressed="false"', () => {
    mod._setSelectedIds(new Set());
    mod.renderBulletList();
    const card = document.getElementById('card-308-win-168gr');
    expect(card.getAttribute('aria-pressed')).toBe('false');
  });

  test('ACC-1: selected card has aria-pressed="true"', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.renderBulletList();
    const card = document.getElementById('card-308-win-168gr');
    expect(card.getAttribute('aria-pressed')).toBe('true');
  });

  test('ACC-1: #bulletList has role="group" and aria-label', () => {
    const list = document.getElementById('bulletList');
    expect(list.getAttribute('role')).toBe('group');
    expect(list.getAttribute('aria-label')).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// toggleBullet

describe('toggleBullet', () => {
  beforeEach(() => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();
  });

  test('adds bullet to selection when not selected', () => {
    mod._setSelectedIds(new Set());
    mod.toggleBullet('308-win-168gr');
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);
  });

  test('removes bullet from selection when already selected', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.toggleBullet('308-win-168gr');
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(false);
  });

  test('card gets active class when selected', () => {
    mod._setSelectedIds(new Set());
    mod.toggleBullet('223-rem-55gr');
    const card = document.getElementById('card-223-rem-55gr');
    expect(card.classList.contains('active')).toBe(true);
  });

  test('card loses active class when deselected', () => {
    mod._setSelectedIds(new Set(['223-rem-55gr']));
    mod.toggleBullet('223-rem-55gr');
    const card = document.getElementById('card-223-rem-55gr');
    expect(card.classList.contains('active')).toBe(false);
  });

  test('a card that is not in the rendered list is skipped while the selection still updates', () => {
    document.getElementById('card-223-rem-55gr').remove();
    mod._setSelectedIds(new Set());
    expect(() => mod.toggleBullet('223-rem-55gr')).not.toThrow();
    expect(mod._getState().selectedIds.has('223-rem-55gr')).toBe(true);
    expect(document.getElementById('selectedCount').textContent).toBe('1 / 5 selected');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// updateBulletCards

describe('updateBulletCards', () => {
  test('skips missing card elements gracefully', () => {
    mod._setBullets([{ id: 'no-dom-card', name: 'X', ballisticCoefficient: 0.3, muzzleVelocityMps: 610 }]);
    mod._setSelectedIds(new Set(['no-dom-card']));
    expect(() => mod.updateBulletCards()).not.toThrow();
  });

  test('marks active cards correctly', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.updateBulletCards();
    expect(document.getElementById('card-308-win-168gr').classList.contains('active')).toBe(true);
    expect(document.getElementById('card-223-rem-55gr').classList.contains('active')).toBe(false);
  });

  test('ACC-1: syncs aria-pressed on selection change', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.updateBulletCards();
    expect(document.getElementById('card-308-win-168gr').getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('card-223-rem-55gr').getAttribute('aria-pressed')).toBe('false');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// syncSelectionMeta

describe('syncSelectionMeta', () => {
  test('disables clearSelectionBtn and sets count when selectedIds is empty', () => {
    mod._setSelectedIds(new Set());
    mod.syncSelectionMeta();
    expect(document.getElementById('clearSelectionBtn').disabled).toBe(true);
    expect(document.getElementById('selectedCount').textContent).toBe('0 / 5 selected');
  });

  test('enables clearSelectionBtn and sets count when selectedIds is non-empty', () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.syncSelectionMeta();
    expect(document.getElementById('clearSelectionBtn').disabled).toBe(false);
    expect(document.getElementById('selectedCount').textContent).toBe('1 / 5 selected');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// switchTab

describe('_renderRecentPanel', () => {
  test('renders XSS bullet names as plain text via textContent, not innerHTML', () => {
    const xssName = '<img src=x onerror=alert(1)>';
    localStorage.setItem('bv_recentCombos', JSON.stringify([
      { ids: ['x'], names: [xssName] },
    ]));
    mod._renderRecentPanel();
    const btn = document.querySelector('#recentCombos .recent-combo-btn');
    expect(btn).not.toBeNull();
    expect(btn.textContent).toBe(xssName);
    expect(btn.innerHTML).not.toContain('<img');
  });

  test('hides panel when no combos stored', () => {
    localStorage.removeItem('bv_recentCombos');
    mod._renderRecentPanel();
    expect(document.getElementById('recentCombos').hasAttribute('hidden')).toBe(true);
  });

  test('shows panel and updates summary count when combos are present', () => {
    localStorage.setItem('bv_recentCombos', JSON.stringify([
      { ids: ['a'], names: ['Alpha'] },
      { ids: ['b'], names: ['Bravo'] },
    ]));
    mod._renderRecentPanel();
    const details = document.getElementById('recentCombos');
    expect(details.hasAttribute('hidden')).toBe(false);
    expect(details.querySelector('summary').textContent).toBe('Recent (2)');
    expect(details.querySelectorAll('.recent-combo-btn')).toHaveLength(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// #recentCombos click handler (init)

describe('#recentCombos click handler', () => {
  beforeEach(() => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.init();
  });

  test('clicking a .recent-combo-btn clears selection then re-selects stored IDs', () => {
    const bullets = mod.getBuiltInBullets();
    const id = bullets[0].id;
    localStorage.setItem('bv_recentCombos', JSON.stringify([
      { ids: [id], names: [bullets[0].name] },
    ]));
    mod._renderRecentPanel();

    const btn = document.querySelector('.recent-combo-btn');
    expect(btn).not.toBeNull();
    btn.click();

    const { selectedIds } = mod._getState();
    expect(selectedIds.has(id)).toBe(true);
  });

  test('clicking a non-button area inside #recentCombos is a no-op', () => {
    const details = document.getElementById('recentCombos');
    details.click();
    // should not throw and selection stays intact
  });

  test('button with invalid JSON in dataset.ids is ignored', () => {
    const details = document.getElementById('recentCombos');
    const list = details.querySelector('.recent-combo-list');
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'recent-combo-btn';
    btn.dataset.ids = '{not valid json';
    li.appendChild(btn);
    list.appendChild(li);
    details.removeAttribute('hidden');
    expect(() => btn.click()).not.toThrow();
  });

  test('button with non-array JSON in dataset.ids is ignored', () => {
    const details = document.getElementById('recentCombos');
    const list = details.querySelector('.recent-combo-list');
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'recent-combo-btn';
    btn.dataset.ids = '"not-an-array"';
    li.appendChild(btn);
    list.appendChild(li);
    details.removeAttribute('hidden');
    expect(() => btn.click()).not.toThrow();
  });

  test('button with no data-ids attribute (undefined) uses empty-array default', () => {
    const details = document.getElementById('recentCombos');
    const list = details.querySelector('.recent-combo-list');
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'recent-combo-btn';
    // dataset.ids is intentionally not set → undefined → ?? '[]' branch taken
    li.appendChild(btn);
    list.appendChild(li);
    details.removeAttribute('hidden');
    expect(() => btn.click()).not.toThrow();
  });

  test('IDs not present in _bulletById are skipped silently', () => {
    localStorage.setItem('bv_recentCombos', JSON.stringify([
      { ids: ['nonexistent-id'], names: ['Ghost'] },
    ]));
    mod._renderRecentPanel();
    const btn = document.querySelector('.recent-combo-btn');
    expect(btn).not.toBeNull();
    expect(() => btn.click()).not.toThrow();
    const { selectedIds } = mod._getState();
    expect(selectedIds.has('nonexistent-id')).toBe(false);
  });
});

describe('bullet card click listener', () => {
  test('clicking a bullet card calls toggleBullet for that id', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();

    const card = document.getElementById('card-308-win-168gr');
    expect(card).not.toBeNull();

    // Card click should toggle the id into selectedIds
    mod._setSelectedIds(new Set());
    card.click();
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ACC-1: bullet card keyboard listener

describe('ACC-1: bullet card keyboard listener', () => {
  beforeEach(() => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();
  });

  test('Enter key toggles bullet selection', () => {
    const card = document.getElementById('card-308-win-168gr');
    expect(card).not.toBeNull();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);
  });

  test('Space key toggles bullet selection', () => {
    const card = document.getElementById('card-308-win-168gr');
    expect(card).not.toBeNull();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);
  });

  test('other keys do not toggle bullet selection', () => {
    const card = document.getElementById('card-308-win-168gr');
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// tab click listeners wired by init()

describe('toggleBullet persists selection', () => {
  test('writes selectedIds to localStorage after toggling a bullet', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod.renderBulletList();
    // Toggle a bullet and verify localStorage is updated directly
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod.toggleBullet('308-win-168gr'); // deselect
    const saved = JSON.parse(localStorage.getItem(PREF_KEYS.selectedIds));
    expect(Array.isArray(saved)).toBe(true);
    expect(saved).not.toContain('308-win-168gr');
  });
});

describe('PERF-31: sidebar delegation, O(1) bullet Map, single-card toggle & boot', () => {
  test('renderBulletList attaches single delegated click, keydown, and focusin listener set across re-renders', () => {
    const list = document.getElementById('bulletList');
    const addSpy = jest.spyOn(list, 'addEventListener');
    mod._setBullets(mod.getBuiltInBullets());

    mod.renderBulletList();
    expect(addSpy).toHaveBeenCalledTimes(3);
    expect(addSpy).toHaveBeenCalledWith('click', expect.any(Function), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(addSpy).toHaveBeenCalledWith('focusin', expect.any(Function), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function), expect.objectContaining({ signal: expect.any(AbortSignal) }));

    // Re-rendering on the same #bulletList does not re-attach listeners
    mod.renderBulletList();
    expect(addSpy).toHaveBeenCalledTimes(3);

    // Built-in cards have data-builtin-bullet-id and no custom cards do
    const builtInCard = document.getElementById('card-308-win-168gr');
    expect(builtInCard.dataset.builtinBulletId).toBe('308-win-168gr');
    addSpy.mockRestore();
  });

  test('delegated click on built-in card or child toggles selection; click outside is ignored', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();

    const list = document.getElementById('bulletList');
    // Click outside built-in cards (directly on #bulletList) is ignored
    list.click();
    expect(mod._getState().selectedIds.size).toBe(0);

    // Click on child element (.bullet-name) inside built-in card bubbles & toggles
    const card = document.getElementById('card-308-win-168gr');
    const nameEl = card.querySelector('.bullet-name');
    nameEl.click();
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);
    expect(card.classList.contains('active')).toBe(true);

    // Clicking card directly toggles off
    card.click();
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(false);
    expect(card.classList.contains('active')).toBe(false);
  });

  test('delegated keydown handles Enter/Space on built-in cards and ignores other keys or non-card targets', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();

    const list = document.getElementById('bulletList');
    const card = document.getElementById('card-223-rem-55gr');

    // Non-Enter/Space key on built-in card is ignored
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(mod._getState().selectedIds.size).toBe(0);

    // Enter/Space outside built-in card (#bulletList directly) is ignored
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    list.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(mod._getState().selectedIds.size).toBe(0);

    // Enter toggles on
    const enterEvt = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    card.dispatchEvent(enterEvt);
    expect(enterEvt.defaultPrevented).toBe(true);
    expect(mod._getState().selectedIds.has('223-rem-55gr')).toBe(true);

    // Space toggles off
    const spaceEvt = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    card.dispatchEvent(spaceEvt);
    expect(spaceEvt.defaultPrevented).toBe(true);
    expect(mod._getState().selectedIds.has('223-rem-55gr')).toBe(false);
  });

  test('custom bullet card click/keydown does not double-toggle via delegated built-in listener', () => {
    localStorage.setItem(CUSTOM_BULLETS_KEY, JSON.stringify([makeCustomRecord()]));
    mod.init();
    const customId = 'usr-3f2b8c1e9a4d4e6f';
    const customCard = document.getElementById('card-' + customId);
    expect(customCard).not.toBeNull();
    expect(customCard.hasAttribute('data-builtin-bullet-id')).toBe(false);
    expect(mod._getState().selectedIds.has(customId)).toBe(false);

    customCard.click();
    expect(mod._getState().selectedIds.has(customId)).toBe(true);

    customCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(mod._getState().selectedIds.has(customId)).toBe(false);
  });

  test('init() re-wires delegation cleanly across repeat init() and _resetState() cleans up', () => {
    mod.init();
    mod.init();
    const card = document.getElementById('card-308-win-168gr');
    const wasSelected = mod._getState().selectedIds.has('308-win-168gr');
    // Single click must toggle exactly once (no duplicate listeners across double init)
    card.click();
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(!wasSelected);

    // _resetState aborts the delegation controller
    mod._resetState();
    card.click();
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(false);
  });

  test('toggleBullet updates only the target card without touching sibling cards', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();

    const targetCard  = document.getElementById('card-308-win-168gr');
    const siblingCard = document.getElementById('card-223-rem-55gr');
    const getByIdSpy  = jest.spyOn(document, 'getElementById');
    const sibClassSpy = jest.spyOn(siblingCard.classList, 'toggle');
    const sibAttrSpy  = jest.spyOn(siblingCard, 'setAttribute');

    mod.toggleBullet('308-win-168gr');

    expect(targetCard.classList.contains('active')).toBe(true);
    expect(targetCard.getAttribute('aria-pressed')).toBe('true');
    expect(sibClassSpy).not.toHaveBeenCalled();
    expect(sibAttrSpy).not.toHaveBeenCalled();
    const queriedCardIds = getByIdSpy.mock.calls.map(c => c[0]).filter(id => id.startsWith('card-'));
    expect(queriedCardIds).toEqual(['card-308-win-168gr']);

    // Missing card DOM element is handled gracefully
    expect(() => mod.toggleBullet('nonexistent-card-id')).not.toThrow();
    expect(mod._getState().selectedIds.has('nonexistent-card-id')).toBe(true);

    getByIdSpy.mockRestore();
    sibClassSpy.mockRestore();
    sibAttrSpy.mockRestore();
  });

  test('init() renders initial .active cards in a single DOM pass without post-render card scans', () => {
    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(['308-win-168gr', '65-creedmoor-140gr']));
    const list = document.getElementById('bulletList');
    const innerHtmlDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    let firstHtml = null;
    Object.defineProperty(list, 'innerHTML', {
      configurable: true,
      get() { return innerHtmlDescriptor.get.call(this); },
      set(val) {
        if (firstHtml === null) firstHtml = val;
        innerHtmlDescriptor.set.call(this, val);
      },
    });
    const toggleClassSpy = jest.spyOn(DOMTokenList.prototype, 'toggle');

    try {
      mod.init();
      // First DOM write already carries active class and aria-pressed="true" for pre-selected bullets
      expect(firstHtml).toContain('class="bullet-card active" id="card-308-win-168gr"');
      expect(firstHtml).toContain('class="bullet-card active" id="card-65-creedmoor-140gr"');
      expect(firstHtml).toContain('class="bullet-card" id="card-223-rem-55gr"');
      expect(document.getElementById('card-308-win-168gr').getAttribute('aria-pressed')).toBe('true');
      expect(document.getElementById('card-223-rem-55gr').getAttribute('aria-pressed')).toBe('false');
      expect(toggleClassSpy).not.toHaveBeenCalled();
    } finally {
      delete list.innerHTML;
      toggleClassSpy.mockRestore();
    }
  });

  test('_bulletById Map index syncs on _setBullets, init, custom bullet CRUD, and _resetState, and is used by computeClientSide and runSweep', async () => {
    const mocks = mod.getBuiltInBullets();
    mod._setBullets(mocks);
    const { _bulletById } = mod._getState();
    expect(_bulletById).toBeInstanceOf(Map);
    expect(_bulletById.size).toBe(mocks.length);
    expect(_bulletById.get('308-win-168gr')).toBe(mocks.find(b => b.id === '308-win-168gr'));

    // computeClientSide and runSweep resolve bullets via Map.prototype.get
    const mapGetSpy = jest.spyOn(Map.prototype, 'get');
    await mod.computeClientSide({
      bulletIds: ['308-win-168gr'],
      zeroRangeMeters: 100, maxRangeMeters: 500, stepMeters: 25,
      windSpeedKph: 0, windDirectionDeg: 90, altitudeMeters: 0,
      temperatureC: 15, sightHeightMm: 38.1, shootingAngleDegrees: 0, dragModel: 'G1',
    });
    expect(mapGetSpy).toHaveBeenCalledWith('308-win-168gr');

    mod._setSelectedIds(new Set(['65-creedmoor-140gr']));
    await mod.runSweep();
    expect(mapGetSpy).toHaveBeenCalledWith('65-creedmoor-140gr');
    mapGetSpy.mockRestore();

    // _resetState clears the index
    mod._resetState();
    expect(mod._getState()._bulletById.size).toBe(0);

    // init + custom bullet add & delete keep _bulletById synchronized
    mod.init();
    expect(mod._getState()._bulletById.size).toBe(mocks.length);

    mod.openCustomBulletAdd();
    document.getElementById('cbName').value = 'Map Index Load';
    document.getElementById('cbShortName').value = 'MIL';
    document.getElementById('cbBulletWeightGrains').value = '175';
    document.getElementById('cbBcG1').value = '0.505';
    document.getElementById('cbBcG7').value = '';
    document.getElementById('cbBulletDiameterInches').value = '0.308';
    document.getElementById('cbMuzzleVelocityFps').value = '2600';
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit'));

    const customId = mod._getState().customRecords[0].id;
    expect(mod._getState()._bulletById.get(customId)?.name).toBe('Map Index Load');

    mod.requestCustomBulletDelete(customId);
    mod.requestCustomBulletDelete(customId);
    expect(mod._getState()._bulletById.has(customId)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ENH-6: Bullet search, 5-round cap, roving keyboard nav, and auto-compute

describe('ENH-6: Selection cap, search filter, roving tabindex, and auto-compute', () => {
  test('REL-7: MAX_SELECTED_BULLETS is 5 and selecting 6th bullet is blocked with limit feedback', () => {
    expect(mod.MAX_SELECTED_BULLETS).toBe(5);
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();

    const ids = mod.getBuiltInBullets().map(b => b.id);
    for (let i = 0; i < 5; i++) {
      mod.toggleBullet(ids[i]);
    }
    expect(mod._getState().selectedIds.size).toBe(5);
    expect(document.getElementById('selectedCount').textContent).toBe('5 / 5 selected');
    expect(document.getElementById('clearSelectionBtn').disabled).toBe(false);

    // 6th selection is blocked
    const sixthCard = document.getElementById('card-' + ids[5]);
    mod.toggleBullet(ids[5]);
    expect(mod._getState().selectedIds.size).toBe(5);
    expect(mod._getState().selectedIds.has(ids[5])).toBe(false);
    expect(sixthCard.classList.contains('bullet-card--limit-reached')).toBe(true);
    expect(document.getElementById('toast').textContent).toBe('Maximum 5 rounds can be selected at once');
    expect(document.getElementById('simStatus').textContent).toBe('Maximum 5 rounds can be selected at once');

    // Rapid repeat attempt clears previous timer cleanly before adding new timer
    mod.toggleBullet(ids[5]);
    expect(sixthCard.classList.contains('bullet-card--limit-reached')).toBe(true);

    // After 600 ms highlight class is removed
    jest.advanceTimersByTime(600);
    expect(sixthCard.classList.contains('bullet-card--limit-reached')).toBe(false);

    // Missing card DOM id when at cap does not throw
    expect(() => mod.toggleBullet('nonexistent-6th')).not.toThrow();

    // Deselecting 1 of 5 allows selecting another
    mod.toggleBullet(ids[0]);
    expect(mod._getState().selectedIds.size).toBe(4);
    mod.toggleBullet(ids[5]);
    expect(mod._getState().selectedIds.size).toBe(5);
    expect(mod._getState().selectedIds.has(ids[5])).toBe(true);
  });

  test('REL-7: init() clamps >5 bulletIds from URL and localStorage to MAX_SELECTED_BULLETS', () => {
    const ids = mod.getBuiltInBullets().slice(0, 7).map(b => b.id);
    history.replaceState(null, '', '/?' + ids.map(id => 'b=' + id).join('&'));
    mod.init();
    expect(mod._getState().selectedIds.size).toBe(5);
    expect(document.getElementById('selectedCount').textContent).toBe('5 / 5 selected');

    mod._resetState();
    history.replaceState(null, '', '/');
    localStorage.setItem(PREF_KEYS.selectedIds, JSON.stringify(ids));
    mod.init();
    expect(mod._getState().selectedIds.size).toBe(5);
  });

  test('clearSelectionBtn clears selection, updates counter/buttons, persists, and resets results', async () => {
    mod.init();
    const ids = mod.getBuiltInBullets().map(b => b.id);
    mod.toggleBullet(ids[1]); // 2 selected
    await mod.runSimulation();
    await flushMicrotasks();
    jest.runAllTimers();
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');

    document.getElementById('clearSelectionBtn').click();
    expect(mod._getState().selectedIds.size).toBe(0);
    expect(document.getElementById('selectedCount').textContent).toBe('0 / 5 selected');
    expect(document.getElementById('clearSelectionBtn').disabled).toBe(true);
    expect(document.getElementById('sweepControls').style.display).toBe('none');
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
    expect(document.getElementById('simStatus').textContent).toBe('Selection cleared.');
    expect(JSON.parse(localStorage.getItem(PREF_KEYS.selectedIds))).toEqual([]);
  });

  test('clearSelection preserves results when autoCompute is off and empties them when it is on', () => {
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setLastResults([{ bullet: mod.getBuiltInBullets()[0], points: [] }]);
    document.getElementById('autoComputeToggle').checked = false;
    mod.clearSelection();
    expect(mod._getState().lastResults).toHaveLength(1);

    // With autoCompute on, clearing the selection empties the results
    mod._setSelectedIds(new Set(['308-win-168gr']));
    document.getElementById('autoComputeToggle').checked = true;
    mod.clearSelection();
    expect(mod._getState().lastResults).toHaveLength(0);
  });

  test('live bullet search filters built-in and custom cards without losing selection', () => {
    localStorage.setItem('ballistics:custom-bullets:v1', JSON.stringify([{
      id: 'usr-3f2b8c1e9a4d4e6f',
      name: 'Wildcat Custom',
      shortName: 'WC1',
      bulletWeightGrains: 150,
      ballisticCoefficientG1: 0.45,
      ballisticCoefficientG7: null,
      bulletDiameterInches: 0.308,
      muzzleVelocityFps: 2700,
    }]));
    mod.init();
    mod.toggleBullet('308-win-168gr');

    const searchInput = document.getElementById('bulletSearch');
    const clearBtn = document.getElementById('bulletSearchClear');
    const emptyEl = document.getElementById('bulletSearchEmpty');

    expect(clearBtn.hidden).toBe(true);
    expect(emptyEl.hidden).toBe(true);

    // Filter to "Creedmoor" -> 2 matches (6.5 Creedmoor, 6mm Creedmoor)
    searchInput.value = 'Creedmoor';
    searchInput.dispatchEvent(new Event('input'));
    expect(clearBtn.hidden).toBe(false);
    expect(emptyEl.hidden).toBe(true);
    const visibleBuiltIns = [...document.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden);
    expect(visibleBuiltIns).toHaveLength(2);
    expect(document.getElementById('customBulletGroup').hidden).toBe(true);
    // Selection is preserved even while .308 Win is hidden
    expect(mod._getState().selectedIds.has('308-win-168gr')).toBe(true);

    // Filter to custom bullet shortName
    searchInput.value = 'WC1';
    searchInput.dispatchEvent(new Event('input'));
    expect(document.getElementById('customBulletGroup').hidden).toBe(false);
    expect(document.getElementById('card-usr-3f2b8c1e9a4d4e6f').hidden).toBe(false);
    expect(emptyEl.hidden).toBe(true);

    // Non-matching query displays empty message and sets all built-in tabindex="-1"
    searchInput.value = 'zzznomatch';
    searchInput.dispatchEvent(new Event('input'));
    expect(emptyEl.hidden).toBe(false);
    expect(document.getElementById('customBulletGroup').hidden).toBe(true);
    [...document.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].forEach(c => {
      expect(c.getAttribute('tabindex')).toBe('-1');
    });

    // Clear button restores full list and focuses search input
    clearBtn.click();
    expect(searchInput.value).toBe('');
    expect(clearBtn.hidden).toBe(true);
    expect(emptyEl.hidden).toBe(true);
    expect(document.activeElement).toBe(searchInput);
    expect([...document.querySelectorAll('.bullet-card')].every(c => !c.hidden)).toBe(true);

    // Escape key clears non-empty search, no-op when already empty
    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(searchInput.value).toBe('');
    searchInput.value = '308';
    searchInput.dispatchEvent(new Event('input'));
    const escEvt = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    searchInput.dispatchEvent(escEvt);
    expect(escEvt.defaultPrevented).toBe(true);
    expect(searchInput.value).toBe('');

    // Card missing .bullet-name / .bullet-specs and absent from _bulletById is handled cleanly
    const bareCard = document.createElement('div');
    bareCard.className = 'bullet-card';
    bareCard.id = 'card-unknown-bare';
    bareCard.dataset.builtinBulletId = 'unknown-bare';
    document.getElementById('bulletList').appendChild(bareCard);
    searchInput.value = '308';
    searchInput.dispatchEvent(new Event('input'));

    // The custom group is state-dependent: it is gone after a re-render without custom bullets
    document.getElementById('customBulletGroup').remove();
    expect(() => mod.filterBulletList()).not.toThrow();
  });

  test('REL-6 / ACC-3: roving tabindex ArrowDown/Up/Home/End, clamping, hidden skipping & focusin', () => {
    mod.init();
    const cards = [...document.querySelectorAll('#bulletList > .bullet-card[data-builtin-bullet-id]')];
    expect(cards[0].getAttribute('tabindex')).toBe('0');
    cards.slice(1).forEach(c => expect(c.getAttribute('tabindex')).toBe('-1'));

    // ArrowUp on first card clamps at 0
    const up0 = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    cards[0].dispatchEvent(up0);
    expect(up0.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cards[0]);
    expect(cards[0].getAttribute('tabindex')).toBe('0');

    // ArrowDown moves to card 1
    const down0 = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    cards[0].dispatchEvent(down0);
    expect(down0.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cards[1]);
    expect(cards[0].getAttribute('tabindex')).toBe('-1');
    expect(cards[1].getAttribute('tabindex')).toBe('0');

    // End jumps to last card and ArrowDown clamps there
    cards[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cards[cards.length - 1]);
    expect(cards[cards.length - 1].getAttribute('tabindex')).toBe('0');
    cards[cards.length - 1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cards[cards.length - 1]);

    // ArrowUp moves to second-to-last, Home jumps to card 0
    cards[cards.length - 1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cards[cards.length - 2]);
    cards[cards.length - 2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cards[0]);

    // focusin on card 3 updates roving tabindex; focusin on hidden card or container ignored
    cards[3].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(cards[3].getAttribute('tabindex')).toBe('0');
    expect(cards[0].getAttribute('tabindex')).toBe('-1');

    cards[4].hidden = true;
    cards[4].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(cards[3].getAttribute('tabindex')).toBe('0');

    // ArrowDown skips hidden card 4 -> lands on card 5
    cards[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(cards[5]);
    expect(cards[5].getAttribute('tabindex')).toBe('0');
  });

  test('selecting a bullet does not schedule a simulation while auto-compute is off', () => {
    localStorage.setItem(AUTO_COMPUTE_KEY, 'false');
    mod.init();
    simulateAsync.mockClear();
    mod.toggleBullet('308-win-168gr');
    jest.advanceTimersByTime(300);
    expect(simulateAsync).not.toHaveBeenCalled();
  });

  test('debounced auto-compute runs after 250ms on param/selection changes and respects toggle', async () => {
    // Saved preference 'false' disables auto-compute
    localStorage.setItem(AUTO_COMPUTE_KEY, 'false');
    mod.init();
    const autoToggle = document.getElementById('autoComputeToggle');
    expect(autoToggle.checked).toBe(false);

    // Input change when unchecked does NOT schedule auto-compute
    simulateAsync.mockClear();
    document.getElementById('zeroRange').value = '200';
    document.getElementById('zeroRange').dispatchEvent(new Event('change'));
    jest.advanceTimersByTime(300);
    expect(simulateAsync).not.toHaveBeenCalled();

    // Toggling autoCompute ON persists to localStorage and enables auto-compute
    autoToggle.checked = true;
    autoToggle.dispatchEvent(new Event('change'));
    expect(localStorage.getItem(AUTO_COMPUTE_KEY)).toBe('true');

    // Rapid param changes coalesce into one simulation after 250ms
    const windInput = document.getElementById('windSpeed');
    windInput.value = '10';
    windInput.dispatchEvent(new Event('input'));
    windInput.value = '20';
    windInput.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(249);
    expect(simulateAsync).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(simulateAsync).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    jest.runAllTimers();

    // toggleBullet schedules auto-compute after 50ms
    simulateAsync.mockClear();
    mod.toggleBullet('308-win-168gr');
    jest.advanceTimersByTime(49);
    expect(simulateAsync).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(simulateAsync).toHaveBeenCalledTimes(2); // 2 selected bullets
    await flushMicrotasks();
    jest.runAllTimers();

    // Unchecking autoComputeToggle cancels pending auto-compute
    simulateAsync.mockClear();
    document.getElementById('zeroRange').value = '175';
    document.getElementById('zeroRange').dispatchEvent(new Event('input'));
    autoToggle.checked = false;
    autoToggle.dispatchEvent(new Event('change'));
    expect(localStorage.getItem(AUTO_COMPUTE_KEY)).toBe('false');
    jest.advanceTimersByTime(300);
    expect(simulateAsync).not.toHaveBeenCalled();

    // Re-enabling autoCompute and deselecting all bullets cancels timer & restores empty state
    autoToggle.checked = true;
    autoToggle.dispatchEvent(new Event('change'));
    const selectedCopy = [...mod._getState().selectedIds];
    selectedCopy.forEach(id => mod.toggleBullet(id));
    expect(mod._getState().selectedIds.size).toBe(0);
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');

    // _scheduleAutoCompute is a no-op if fired when 0 selected or toggle missing
    mod._scheduleAutoCompute();
    jest.advanceTimersByTime(250);
    expect(simulateAsync).not.toHaveBeenCalled();

    // Missing optional sidebar elements during init (branch safety)
    mod._resetState();
    const origLS = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      value: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } },
      configurable: true, writable: true,
    });
    try {
      mod.init();
      autoToggle.checked = false;
      autoToggle.dispatchEvent(new Event('change'));
    } finally {
      Object.defineProperty(window, 'localStorage', { value: origLS, configurable: true, writable: true });
    }
    mod._resetState();
    mod.init();

    // Card with empty DOM elements handles _syncBuiltInRovingTabindex and limit timer cleanup in _resetState
    mod._setBullets([]);
    mod.renderBulletList();
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set());
    mod.renderBulletList();
    mod.getBuiltInBullets().slice(0, 6).forEach(b => mod.toggleBullet(b.id));
    expect(mod._getState().selectedIds.size).toBe(5);
    mod._resetState();
  });
});

describe('S26-10: bullet selector quick-filter chips', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    history.replaceState(null, '', '/');
    mountAppDOM();
    mod._resetState();
  });

  afterEach(() => {
    mod._resetState();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('All/Selected/Custom chips filter rounds, track live counts, and handle fallbacks', () => {
    mod.init();
    const list = document.getElementById('bulletList');
    const chips = document.getElementById('bulletFilterChips');
    const chipAll = document.getElementById('filterChipAll');
    const chipSelected = document.getElementById('filterChipSelected');
    const chipCustom = document.getElementById('filterChipCustom');
    const emptyEl = document.getElementById('bulletSearchEmpty');
    const builtIns = mod.getBuiltInBullets();

    // Default state: All active, Selected (1), Custom hidden
    expect(chipAll.classList.contains('active')).toBe(true);
    expect(chipAll.getAttribute('aria-pressed')).toBe('true');
    expect(chipSelected.textContent).toBe('Selected (1)');
    expect(chipCustom.hidden).toBe(true);

    // Non-chip click inside toolbar does nothing
    chips.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chipAll.classList.contains('active')).toBe(true);

    // Clicking Custom when no custom bullets exist falls back cleanly to All
    chipCustom.click();
    expect(chipAll.classList.contains('active')).toBe(true);

    // Select a second bullet and activate Selected filter
    mod.toggleBullet(builtIns[1].id);
    expect(chipSelected.textContent).toBe('Selected (2)');
    chipSelected.click();
    expect(chipSelected.classList.contains('active')).toBe(true);
    expect(chipSelected.getAttribute('aria-pressed')).toBe('true');
    const visibleSelected = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden);
    expect(visibleSelected).toHaveLength(2);
    expect(document.getElementById('customBulletGroup').hidden).toBe(true);
    expect(visibleSelected[0].getAttribute('tabindex')).toBe('0');

    // Combine Selected filter with search query
    const search = document.getElementById('bulletSearch');
    search.value = builtIns[0].name.slice(0, 6);
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const visibleAfterSearch = [...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden);
    expect(visibleAfterSearch.length).toBeGreaterThanOrEqual(1);
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    // Deselecting 1 of 2 keeps Selected active and hides deselected card
    mod.toggleBullet(builtIns[1].id);
    expect(chipSelected.textContent).toBe('Selected (1)');
    expect(chipSelected.classList.contains('active')).toBe(true);
    expect(document.getElementById('card-' + builtIns[1].id).hidden).toBe(true);

    // Deselecting the last bullet while Selected is active automatically falls back to All
    mod.toggleBullet(builtIns[0].id);
    expect(chipAll.classList.contains('active')).toBe(true);
    expect(chipSelected.textContent).toBe('Selected (0)');
    expect([...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].every(c => !c.hidden)).toBe(true);

    // Clicking Selected while 0 bullets are selected shows "No rounds selected"
    chipSelected.click();
    expect(emptyEl.hidden).toBe(false);
    expect(emptyEl.textContent).toBe('No rounds selected');

    // Unknown filter value normalizes to 'all'
    chipSelected.dataset.filter = 'unknown';
    chipSelected.click();
    expect(chipAll.classList.contains('active')).toBe(true);
    chipSelected.dataset.filter = 'selected';

    // Re-select and test #clearSelectionBtn automatic fallback from Selected to All
    mod.toggleBullet(builtIns[0].id);
    chipSelected.click();
    expect(chipSelected.classList.contains('active')).toBe(true);
    document.getElementById('clearSelectionBtn').click();
    expect(chipAll.classList.contains('active')).toBe(true);
    expect(emptyEl.hidden).toBe(true);

    // Add a custom bullet -> Custom chip becomes visible and filters cleanly
    document.getElementById('addCustomBulletBtn').click();
    document.getElementById('cbName').value = 'Chip Test 168';
    document.getElementById('cbShortName').value = 'CT168';
    document.getElementById('cbBulletWeightGrains').value = '168';
    document.getElementById('cbBcG1').value = '0.475';
    document.getElementById('cbBulletDiameterInches').value = '0.308';
    document.getElementById('cbMuzzleVelocityFps').value = '2650';
    document.getElementById('customBulletForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(chipCustom.hidden).toBe(false);
    chipCustom.click();
    expect(chipCustom.classList.contains('active')).toBe(true);
    expect([...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].every(c => c.hidden)).toBe(true);
    expect([...list.querySelectorAll('.bullet-card--custom')].every(c => !c.hidden)).toBe(true);

    // Select custom bullet and check Selected filter displays it
    const customCard = list.querySelector('.bullet-card--custom');
    const customId = customCard.id.replace(/^card-/, '');
    customCard.click();
    chipSelected.click();
    expect(customCard.hidden).toBe(false);

    // Deselect custom bullet -> fallback to All, switch back to Custom, then delete last custom bullet
    customCard.click();
    expect(chipAll.classList.contains('active')).toBe(true);
    chipCustom.click();
    mod.renderBulletList(); // verify _bulletFilter stays 'custom' while customRecords.length > 0
    expect(chipCustom.classList.contains('active')).toBe(true);

    // Delete last custom bullet -> Custom chip hides and filter falls back to All
    const delBtn = list.querySelector('.bullet-card--custom .bullet-delete-btn');
    delBtn.click();
    delBtn.click();
    expect(chipCustom.hidden).toBe(true);
    expect(chipAll.classList.contains('active')).toBe(true);
    expect([...list.querySelectorAll('.bullet-card[data-builtin-bullet-id]')].every(c => !c.hidden)).toBe(true);

    expect(customId).toMatch(/^usr-/);
  });
});

describe('BUG-SWEEP-STATE: sweeps cancelled by a deselect or a run', () => {
  const ID_A = '308-win-168gr';
  const ID_B = '65-creedmoor-140gr';
  const label = () => document.querySelector('#sweepBtn span').textContent;
  const clearBtn = () => document.getElementById('clearSweepBtn');
  const sweepCanvases = () => document.querySelectorAll('#chartContainer canvas[id^="sweep"]').length;
  const okResult = (bullet, params) => ({
    bullet, request: params, maxOrdinateCm: 0, maxOrdinateRangeMeters: 0, supersonicLimitMeters: 0,
    points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
  });

  /** simulateAsync that stays pending until resolved by hand or its signal aborts. */
  function holdSimulations() {
    const pending = [];
    simulateAsync.mockImplementation((bullet, params, options) => new Promise((resolve, reject) => {
      const signal = options?.signal;
      pending.push({ signal, resolve: () => resolve(okResult(bullet, params)) });
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }));
    return pending;
  }

  function startWith(ids) {
    mod.init();
    mod._setSelectedIds(new Set(ids));
    document.getElementById('autoComputeToggle').checked = true;
  }

  async function settle() {
    await flushMicrotasks();
    jest.runAllTimers();
    await flushMicrotasks();
  }

  test.each([
    ['one bullet', [ID_A]],
    ['two bullets', [ID_A, ID_B]],
  ])('deselecting every bullet cancels a running sweep and draws nothing (%s)', async (_n, ids) => {
    startWith(ids);
    const pending = holdSimulations();
    const running = mod.runSweep();
    await flushMicrotasks();
    expect(label()).toBe('⏳ SWEEPING...');
    expect(pending).toHaveLength(5 * ids.length);

    mod.clearSelection();
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    pending.forEach(p => expect(p.signal.aborted).toBe(true));
    expect(MockChart).not.toHaveBeenCalled();
    expect(sweepCanvases()).toBe(0);
    expect(label()).toBe('SWEEP');
    expect(clearBtn().style.display).toBe('none');
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
  });

  test('a partly drawn multi-bullet sweep is removed when every bullet is deselected', async () => {
    startWith([ID_A, ID_B]);
    const pending = holdSimulations();
    const running = mod.runSweep();
    await flushMicrotasks();
    pending[0].resolve();
    await flushMicrotasks();
    expect(sweepCanvases()).toBe(3);

    mod.clearSelection();
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
    expect(clearBtn().style.display).toBe('none');
    expect(label()).toBe('SWEEP');
  });

  test('deselecting with auto-compute off leaves a running sweep alone', async () => {
    startWith([ID_A]);
    document.getElementById('autoComputeToggle').checked = false;
    const pending = holdSimulations();
    const running = mod.runSweep();
    await flushMicrotasks();

    mod.clearSelection();
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    pending.forEach(p => expect(p.signal.aborted).toBe(false));
    expect(clearBtn().style.display).toBe('block');
  });

  test('a normal run that supersedes a running sweep restores the Sweep label', async () => {
    startWith([ID_A]);
    const pending = holdSimulations();
    const running = mod.runSweep();
    await flushMicrotasks();
    expect(label()).toBe('⏳ SWEEPING...');

    simulateAsync.mockImplementation((bullet, params) => Promise.resolve(okResult(bullet, params)));
    await mod.runSimulation();
    expect(label()).toBe('SWEEP');
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    pending.forEach(p => expect(p.signal.aborted).toBe(true));
    expect(label()).toBe('SWEEP');
    expect(clearBtn().style.display).toBe('none');
    expect(sweepCanvases()).toBe(0);
  });

  test('deselecting every bullet during the first run aborts it and renders nothing', async () => {
    startWith([ID_A]);
    const pending = holdSimulations();
    const running = mod.runSimulation();
    await flushMicrotasks();
    expect(pending).toHaveLength(1);
    expect(document.getElementById('modelStatus').dataset.busy).toBe('true');

    mod.clearSelection();
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    expect(pending[0].signal.aborted).toBe(true);
    expect(mod._getState().lastResults).toHaveLength(0);
    expect(MockChart).not.toHaveBeenCalled();
    expect(document.getElementById('modelStatus').dataset.busy).toBeUndefined();
    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
  });

  test('a failed run that follows a finished sweep clears the sweep state', async () => {
    const { TrajectoryInputError } = require('../app/physics/errors.ts');
    startWith([ID_A]);
    await mod.runSimulation();
    await settle();
    await mod.runSweep();
    await settle();
    expect(clearBtn().style.display).toBe('block');

    simulateAsync.mockImplementation(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
    await mod.runSimulation();
    await settle();

    expect(clearBtn().style.display).toBe('none');
    expect(label()).toBe('SWEEP');
    expect(sweepCanvases()).toBe(0);
    expect(document.body.textContent).toMatch(/smaller/);
    simulateAsync.mockImplementation((bullet, params) => Promise.resolve(okResult(bullet, params)));
    await mod.setUnitSystem('imperial');
    await settle();
    expect(sweepCanvases()).toBe(0);
    expect(document.getElementById('dropChart')).not.toBeNull();
  });

  test('deselecting every bullet in the frame between a run finishing and rendering draws nothing', async () => {
    startWith([ID_A]);
    const rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    simulateAsync.mockImplementation((bullet, params) => Promise.resolve(okResult(bullet, params)));
    await mod.runSimulation();
    expect(rafSpy).toHaveBeenCalledTimes(1);
    const frame = rafSpy.mock.calls[0][0];

    mod.clearSelection();
    frame();
    rafSpy.mockRestore();
    await settle();

    expect(mod._getState().lastResults).toHaveLength(0);
    expect(MockChart).not.toHaveBeenCalled();
    expect(document.getElementById('modelStatus').dataset.busy).toBeUndefined();
    expect(document.getElementById('emptyState').style.display).toBe('');
  });

  test('a failed run that interrupts a running sweep leaves no sweep state or charts', async () => {
    const { TrajectoryInputError } = require('../app/physics/errors.ts');
    startWith([ID_A, ID_B]);
    const pending = holdSimulations();
    const running = mod.runSweep();
    await flushMicrotasks();
    pending[0].resolve();
    await flushMicrotasks();
    expect(sweepCanvases()).toBe(3);

    simulateAsync.mockImplementation(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
    await mod.runSimulation();
    pending.forEach(p => p.resolve());
    await running;
    await settle();

    expect(label()).toBe('SWEEP');
    expect(clearBtn().style.display).toBe('none');
    expect(sweepCanvases()).toBe(0);
    expect(document.getElementById('simulationError').textContent).toMatch(/smaller/);
  });

  describe('a failed run and the sweep it may have interrupted', () => {
    const { TrajectoryInputError } = require('../app/physics/errors.ts');
    const errorText = () => document.getElementById('simulationError').textContent;
    const ok = (bullet, params) => Promise.resolve(okResult(bullet, params));

    test('a failure superseded by a newer successful run never writes its error', async () => {
      startWith([ID_A]);
      await mod.runSimulation();
      await settle();
      await mod.runSweep();
      await settle();
      expect(clearBtn().style.display).toBe('block');

      let failRun;
      simulateAsync.mockImplementationOnce(() => new Promise((_resolve, reject) => { failRun = reject; }));
      const failing = mod.runSimulation();
      await flushMicrotasks();
      simulateAsync.mockImplementation(ok);
      await mod.runSimulation(); // aborts the failing run and succeeds
      await settle();
      failRun(new TrajectoryInputError('zeroRangeMeters', 'smaller'));
      await failing;
      await settle();

      expect(errorText()).toBe('');
      expect(document.getElementById('dropChart')).not.toBeNull();
    });

    test('a sweep started after the failing run is not cancelled by its failure', async () => {
      startWith([ID_A]);
      let failRun;
      simulateAsync.mockImplementationOnce(() => new Promise((_resolve, reject) => { failRun = reject; }));
      const failing = mod.runSimulation();
      await flushMicrotasks();
      const pending = holdSimulations();
      failRun(new TrajectoryInputError('zeroRangeMeters', 'smaller'));
      const sweeping = mod.runSweep(); // started after the run; its chunk is still loading when the failure lands
      await failing;
      await flushMicrotasks();
      pending.forEach(p => p.resolve());
      await sweeping;
      await settle();

      pending.forEach(p => expect(p.signal.aborted).toBe(false));
      expect(sweepCanvases()).toBe(3);
      expect(clearBtn().style.display).toBe('block');
    });

    test('a failed run with no sweep does not touch sweep state', async () => {
      const sweepMod = require('../app/sweep.js');
      const clearSpy = jest.spyOn(sweepMod, 'clearSweep');
      startWith([ID_A]);
      simulateAsync.mockImplementation(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
      await mod.runSimulation();
      await settle();
      expect(errorText()).toMatch(/smaller/);
      expect(clearSpy).not.toHaveBeenCalled();
      clearSpy.mockRestore();
    });
  });

  describe('a finished or abandoned run leaves nothing for a later deselect to cancel', () => {
    let resetSpy;
    beforeEach(() => {
      resetSpy = jest.spyOn(require('../app/charts.js'), 'resetCrosshairState');
    });
    afterEach(() => resetSpy.mockRestore());

    test('a run that finished rendering', async () => {
      startWith(['no-such-bullet']); // computes to zero results
      await mod.runSimulation();
      await settle();
      expect(mod._getState().lastResults).toHaveLength(0);
      resetSpy.mockClear();
      mod.clearSelection();
      expect(resetSpy).not.toHaveBeenCalled();
    });

    test('a run aborted before its frame', async () => {
      startWith([ID_A]);
      let release;
      simulateAsync.mockImplementation((bullet, params) => new Promise(resolve => {
        release = () => resolve(okResult(bullet, params));
      }));
      const running = mod.runSimulation();
      await flushMicrotasks();
      mod.clearSelection(); // aborts the run; the mock ignores the signal and still resolves
      release();
      await running;
      await settle();
      resetSpy.mockClear();
      mod.clearSelection();
      expect(resetSpy).not.toHaveBeenCalled();
    });

    test('a run that failed', async () => {
      const { TrajectoryInputError } = require('../app/physics/errors.ts');
      startWith([ID_A]);
      simulateAsync.mockImplementation(() => Promise.reject(new TrajectoryInputError('zeroRangeMeters', 'smaller')));
      await mod.runSimulation();
      await settle();
      resetSpy.mockClear();
      mod.clearSelection();
      expect(resetSpy).not.toHaveBeenCalled();
    });

    test('a run still in flight when state is reset', async () => {
      startWith([ID_A]);
      holdSimulations();
      mod.runSimulation();
      await flushMicrotasks();
      mod._resetState();
      resetSpy.mockClear();
      mod.clearSelection();
      expect(resetSpy).not.toHaveBeenCalled();
    });
  });

  test('a normal run after a finished sweep leaves sweep mode: Clear hidden, unit toggle keeps the run', async () => {
    startWith([ID_A]);
    await mod.runSimulation();
    await settle();
    await mod.runSweep();
    await settle();
    expect(clearBtn().style.display).toBe('block');
    expect(sweepCanvases()).toBe(3);

    await mod.runSimulation();
    await settle();
    expect(clearBtn().style.display).toBe('none');
    expect(label()).toBe('SWEEP');

    await mod.setUnitSystem('imperial');
    await settle();
    expect(sweepCanvases()).toBe(0);
    expect(document.getElementById('dropChart')).not.toBeNull();
  });

  test("Clear's redraw is cancelled by a new sweep", async () => {
    startWith([ID_A]);
    await mod.runSimulation();
    await settle();
    await mod.runSweep();
    await settle();

    const charts = require('../app/charts.js');
    const spy = jest.spyOn(charts, 'renderCharts');
    const clearing = mod.clearSweep();
    await flushMicrotasks();
    const redrawSignal = spy.mock.calls.at(-1)[2].signal;
    expect(redrawSignal.aborted).toBe(false);
    await clearing;

    await mod.runSweep();
    await settle();
    expect(redrawSignal.aborted).toBe(true);
    spy.mockRestore();
  });

  test('a redraw cancelled while the charts load draws nothing and skips the other tabs', async () => {
    startWith([ID_A]);
    await mod.runSimulation();
    await settle();
    await mod.runSweep();
    await settle();
    expect(sweepCanvases()).toBe(3);

    const table = require('../app/table.js');
    const pendingSpy = jest.spyOn(table, 'setTablePendingResults');
    const ac = new AbortController();
    ac.abort();
    await mod.renderResults(mod._getState().lastResults, mod._getState().lastReq, 'metric', { signal: ac.signal });
    expect(sweepCanvases()).toBe(3);
    expect(document.getElementById('dropChart')).toBeNull();
    expect(pendingSpy).not.toHaveBeenCalled();

    await mod.renderResults(mod._getState().lastResults, mod._getState().lastReq, 'metric');
    expect(pendingSpy).toHaveBeenCalledTimes(1);
    pendingSpy.mockRestore();
  });

  test('Clear Sweep after a run keeps the redrawn run on screen', async () => {
    startWith([ID_A]);
    await mod.runSimulation();
    await settle();
    await mod.runSweep();
    await settle();

    await mod.clearSweep();
    await settle();

    expect(document.getElementById('dropChart')).not.toBeNull();
    expect(sweepCanvases()).toBe(0);
    expect(document.getElementById('resultsContainer').style.display).toBe('flex');
    expect(document.getElementById('emptyState').style.display).toBe('none');
  });

  test('deselecting every bullet after a finished sweep with no run behind it empties the view', async () => {
    startWith([ID_A]);
    document.getElementById('autoComputeToggle').checked = false;
    await mod.runSweep();
    await settle();
    expect(sweepCanvases()).toBe(3);
    expect(mod._getState().lastResults).toHaveLength(0);

    document.getElementById('autoComputeToggle').checked = true;
    mod.clearSelection();
    await settle();

    expect(document.getElementById('resultsContainer').style.display).toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('');
    expect(clearBtn().style.display).toBe('none');
  });
});

