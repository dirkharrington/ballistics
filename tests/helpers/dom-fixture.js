'use strict';

const fs = require('fs');
const path = require('path');
const { CUSTOM_BULLETS_KEY } = require('../../app/custom-bullets.js');

let _cachedBodyHtml = null;
let _cachedBodyNode = null;
let _templateEls = null;
let _templateHuge = null;
let _templateIsLeaf = null;
let _templateLeafText = null;
let _templateAttrs = null;
let _templateAttrMaps = null;
let _tmplFormDefaults = null;

let _liveBody = null;
let _liveToIdx = null;
let _liveFormCtrls = [];
let _observer = null;
let _pendingRecords = [];
let _listenerHooked = false;
let _trackingListeners = false;
let _origRemoveListener = null;
const _trackedListeners = [];

const OBSERVER_OPTS = {
  subtree: true,
  childList: true,
  attributes: true,
  characterData: true,
};

function _isFormTag(el) {
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
}

function _stripInertWhitespaceAndComments(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const tag = node.nodeName;
    if (tag === 'PRE' || tag === 'CODE' || tag === 'TEXTAREA') continue;
    for (let child = node.firstChild; child;) {
      const next = child.nextSibling;
      if (child.nodeType === 8 || (child.nodeType === 3 && !child.nodeValue.trim())) {
        child.remove();
      } else if (child.nodeType === 1) {
        stack.push(child);
      }
      child = next;
    }
  }
}

/**
 * Return the `<body>` inner markup of `app/index.html` with module scripts stripped,
 * cached once per Jest worker process so all UI test suites mount the real HTML shell.
 */
function _ensureAppBody() {
  if (_cachedBodyNode === null) {
    const htmlPath = path.resolve(__dirname, '../../app/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.body || !doc.body.innerHTML.trim()) {
      throw new Error(`Could not locate <body> in ${htmlPath}`);
    }
    for (const script of doc.body.querySelectorAll('script')) {
      script.remove();
    }
    _stripInertWhitespaceAndComments(doc.body);
    _cachedBodyNode = doc.body;
    _cachedBodyHtml = doc.body.innerHTML;

    const els = [];
    function collect(el) {
      const idx = els.length;
      els.push(el);
      for (let c = el.firstElementChild; c; c = c.nextElementSibling) {
        collect(c);
      }
      return idx;
    }
    collect(_cachedBodyNode);

    const n = els.length;
    _templateEls = els;
    _templateHuge = new Uint8Array(n);
    _templateIsLeaf = new Uint8Array(n);
    _templateLeafText = new Array(n);
    _templateAttrs = new Array(n);
    _templateAttrMaps = new Array(n);

    for (let i = 0; i < n; i++) {
      const el = els[i];
      _templateHuge[i] = (
        i === 0 || el.children.length > 15 || el.id === 'sidebar' || el.tagName === 'MAIN'
      ) ? 1 : 0;
      const isLeaf = el.children.length === 0;
      _templateIsLeaf[i] = isLeaf ? 1 : 0;
      _templateLeafText[i] = isLeaf ? el.textContent : null;
      const pairs = [];
      const map = new Map();
      for (let j = 0; j < el.attributes.length; j++) {
        const { name, value } = el.attributes[j];
        pairs.push([name, value]);
        map.set(name, value);
      }
      _templateAttrs[i] = pairs;
      _templateAttrMaps[i] = map;
    }
  }
}

function _installListenerHook() {
  if (_listenerHooked) return;
  _listenerHooked = true;
  const origAdd = Element.prototype.addEventListener;
  _origRemoveListener = Element.prototype.removeEventListener;
  Element.prototype.addEventListener = function addEventListenerHook(type, listener, options) {
    if (_trackingListeners && _liveBody && (this === _liveBody || (this.isConnected && _liveBody.contains(this)))) {
      _trackedListeners.push([this, type, listener, options]);
    }
    return origAdd.call(this, type, listener, options);
  };
}

function _clearTrackedListeners() {
  if (!_origRemoveListener || _trackedListeners.length === 0) return;
  for (let i = 0; i < _trackedListeners.length; i++) {
    const [el, type, listener, options] = _trackedListeners[i];
    _origRemoveListener.call(el, type, listener, options);
  }
  _trackedListeners.length = 0;
}

function _indexLiveSubtree(rootEl, startIdx, addedFormCtrls) {
  let offset = 0;
  function walk(el) {
    const idx = startIdx + offset++;
    _liveToIdx.set(el, idx);
    if (_isFormTag(el)) {
      if (_tmplFormDefaults === null) {
        _liveFormCtrls.push({ el, idx });
      } else {
        addedFormCtrls.push({ el, idx });
      }
    }
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) {
      walk(c);
    }
  }
  walk(rootEl);
}

function _snapshotFormDefaults() {
  if (_tmplFormDefaults !== null) return;
  _tmplFormDefaults = new Map();
  for (const { el, idx } of _liveFormCtrls) {
    const isCheck = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');
    _tmplFormDefaults.set(idx, {
      isCheck,
      value: el.value,
      checked: el.checked,
      selectedIndex: el.tagName === 'SELECT' ? el.selectedIndex : -1,
      disabled: el.disabled,
    });
  }
}

function _resetFormCtrls() {
  for (let i = 0; i < _liveFormCtrls.length; i++) {
    const { el, idx } = _liveFormCtrls[i];
    const def = _tmplFormDefaults.get(idx);
    if (!def) continue;
    if (el.tagName === 'INPUT' && el.type === 'file' && Object.prototype.hasOwnProperty.call(el, 'files')) {
      const desc = Object.getOwnPropertyDescriptor(el, 'files');
      if (!desc || !desc.configurable) return false;
      delete el.files;
    }
    if (el.disabled !== def.disabled) el.disabled = def.disabled;
    if (def.isCheck) {
      if (el.checked !== def.checked) el.checked = def.checked;
    } else if (el.tagName === 'SELECT') {
      if (el.value !== def.value) el.value = def.value;
      if (el.selectedIndex !== def.selectedIndex) el.selectedIndex = def.selectedIndex;
    } else if (el.value !== def.value) {
      el.value = def.value;
    }
  }
  return true;
}

function _fullMount() {
  _trackingListeners = false;
  if (_observer) _observer.disconnect();
  _pendingRecords.length = 0;
  _clearTrackedListeners();
  const clone = _cachedBodyNode.cloneNode(true);
  document.body.replaceWith(clone);
  _liveBody = document.body;
  _liveToIdx = new WeakMap();
  _liveFormCtrls = [];
  const added = [];
  _indexLiveSubtree(_liveBody, 0, added);
  if (_tmplFormDefaults === null) {
    _snapshotFormDefaults();
  } else {
    _liveFormCtrls = added;
  }
  _installListenerHook();
  _trackingListeners = true;
  if (!_observer) {
    _observer = new MutationObserver(recs => {
      for (let i = 0; i < recs.length; i++) _pendingRecords.push(recs[i]);
    });
  }
  _observer.observe(_liveBody, OBSERVER_OPTS);
}

function _syncAttributes(el, idx) {
  const expectedMap = _templateAttrMaps[idx];
  const expectedPairs = _templateAttrs[idx];
  for (let i = el.attributes.length - 1; i >= 0; i--) {
    const attrName = el.attributes[i].name;
    if (!expectedMap.has(attrName)) {
      el.removeAttribute(attrName);
    }
  }
  for (let i = 0; i < expectedPairs.length; i++) {
    const [name, val] = expectedPairs[i];
    if (el.getAttribute(name) !== val) {
      el.setAttribute(name, val);
    }
  }
}

function _mountTargeted() {
  if (!_liveBody || document.body !== _liveBody || !_observer) return false;

  const tail = _observer.takeRecords();
  const records = _pendingRecords.length > 0 ? _pendingRecords.splice(0).concat(tail) : tail;
  const leafDirty = new Set();
  const structDirty = new Set();
  const attrDirty = new Set();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const t = rec.target;
    if (t === _liveBody) return false;
    if (!t.isConnected) continue;
    let anc = t.nodeType === 1 ? t : t.parentElement;
    while (anc && !_liveToIdx.has(anc)) anc = anc.parentElement;
    if (!anc || anc === _liveBody) return false;
    if (rec.type === 'attributes' && anc === t) {
      attrDirty.add(anc);
    } else {
      const idx = _liveToIdx.get(anc);
      if (idx !== undefined && _templateIsLeaf[idx] && !Object.prototype.hasOwnProperty.call(anc, 'innerHTML')) {
        leafDirty.add(anc);
      } else {
        structDirty.add(anc);
      }
    }
  }

  if (structDirty.size > 40) return false;
  for (const el of structDirty) {
    const idx = _liveToIdx.get(el);
    if (idx === undefined || _templateHuge[idx]) return false;
  }

  _trackingListeners = false;
  _observer.disconnect();
  _clearTrackedListeners();

  const addedFormCtrls = [];
  let replacedAny = false;
  for (const el of structDirty) {
    if (!el.isConnected) continue;
    const idx = _liveToIdx.get(el);
    const fresh = _templateEls[idx].cloneNode(true);
    el.replaceWith(fresh);
    _indexLiveSubtree(fresh, idx, addedFormCtrls);
    replacedAny = true;
  }

  if (replacedAny && addedFormCtrls.length > 0) {
    _liveFormCtrls = _liveFormCtrls
      .filter(entry => entry.el.isConnected)
      .concat(addedFormCtrls.filter(entry => entry.el.isConnected));
  } else if (replacedAny) {
    _liveFormCtrls = _liveFormCtrls.filter(entry => entry.el.isConnected);
  }

  for (const el of leafDirty) {
    if (!el.isConnected) continue;
    const idx = _liveToIdx.get(el);
    const expected = _templateLeafText[idx];
    if (el.children.length > 0 || el.textContent !== expected) {
      el.textContent = expected;
    }
  }

  for (const el of attrDirty) {
    if (!el.isConnected || structDirty.has(el)) continue;
    const idx = _liveToIdx.get(el);
    if (idx !== undefined) _syncAttributes(el, idx);
  }

  if (!_resetFormCtrls()) {
    return false;
  }

  _trackingListeners = true;
  _observer.observe(_liveBody, OBSERVER_OPTS);
  return true;
}

function getAppBodyHtml() {
  _ensureAppBody();
  return _cachedBodyHtml;
}

/** Populate `document.body` with the real `app/index.html` application markup. */
function mountAppDOM() {
  _ensureAppBody();
  if (!_mountTargeted()) {
    _fullMount();
  }
}

/**
 * Replace `document.body` with clones of the named subtrees of the real `app/index.html` body.
 * Use only when every function under test looks up IDs inside those subtrees. `requireEl` throws
 * on anything else, so a too-small fragment fails loudly (contracts/required-dom.md section 6.1).
 * @param {...string} rootIds element IDs of the subtree roots to keep
 */
function mountAppFragment(...rootIds) {
  _ensureAppBody();
  _trackingListeners = false;
  if (_observer) _observer.disconnect();
  _pendingRecords.length = 0;
  _clearTrackedListeners();
  _liveBody = null;
  const body = document.createElement('body');
  for (const id of rootIds) {
    const root = _cachedBodyNode.querySelector(`[id="${id}"]`);
    if (root === null) throw new Error(`mountAppFragment: #${id} is not in app/index.html`);
    body.appendChild(root.cloneNode(true));
  }
  document.body.replaceWith(body);
}

/** Apply standard jsdom globals needed by ballistics test suites and return async flush helper. */
function setupTestEnv() {
  const { TextEncoder, TextDecoder } = require('util');
  if (!global.TextEncoder) global.TextEncoder = TextEncoder;
  if (!global.TextDecoder) global.TextDecoder = TextDecoder;
  global.console.warn = jest.fn();
  HTMLCanvasElement.prototype.getContext = jest.fn(() => ({}));

  async function flushMicrotasks(ticks = 6) {
    for (let i = 0; i < ticks; i++) await Promise.resolve();
  }

  return { flushMicrotasks };
}

/** Shared `beforeEach` reset for split `tests/ballistics*.test.js` suites. */
function resetBallisticsTestState(mod, {
  MockChart,
  mockChartDestroy,
  mockChartUpdate,
  mockChartDraw,
  simulateAsync,
}) {
  if (!Object.prototype.hasOwnProperty.call(setTimeout, 'clock')) {
    jest.useFakeTimers();
  } else {
    jest.clearAllTimers();
  }
  mountAppDOM();
  localStorage.clear();
  mod._resetState();
  MockChart.mockClear();
  mockChartDestroy.mockClear();
  mockChartUpdate.mockClear();
  mockChartDraw.mockClear();
  global.console.warn.mockClear();
  simulateAsync.mockReset();
  simulateAsync.mockImplementation((bullet, params) => Promise.resolve({
    bullet,
    request: params,
    points: [{ rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 }],
    maxOrdinateCm: 0,
    maxOrdinateRangeMeters: 0,
    supersonicLimitMeters: 0,
  }));
  history.replaceState(null, '', '/');
}

function makeCustomRecord(overrides = {}) {
  return {
    id:                     'usr-3f2b8c1e9a4d4e6f',
    name:                   '175gr SMK handload',
    shortName:              '308 175',
    bulletWeightGrains:     175,
    ballisticCoefficientG1: 0.505,
    ballisticCoefficientG7: 0.243,
    ballisticCoefficientG5: null,
    bulletDiameterInches:   0.308,
    muzzleVelocityFps:      2600,
    ...overrides,
  };
}

function makeTableResults() {
  return [{
    bullet: {
      id: '308-win-168gr',
      name: '.308 Win 168gr',
      muzzleVelocityMps: 807,
      muzzleEnergyJoules: 3552,
      ballisticCoefficient: 0.475,
      bulletWeightGrams: 10.89,
    },
    request: {},
    points: [
      { rangeMeters: 200, dropCm: -10, velocityMps: 700, energyJoules: 2800, windDriftCm: 3, timeOfFlightSec: 0.28 },
      { rangeMeters: 100, dropCm: -3,  velocityMps: 760, energyJoules: 3100, windDriftCm: 1, timeOfFlightSec: 0.13 },
    ],
    maxOrdinateCm: 5,
    maxOrdinateRangeMeters: 50,
    supersonicLimitMeters: 800,
  }];
}

module.exports = {
  CUSTOM_BULLETS_KEY,
  makeCustomRecord,
  makeTableResults,
  getAppBodyHtml,
  mountAppDOM,
  mountAppFragment,
  setupTestEnv,
  resetBallisticsTestState,
};
