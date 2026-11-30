/** URL key for each state field. Order = canonical serialization order. */
export const URL_PARAM_KEYS = Object.freeze([
  'zero', 'maxRange', 'wind', 'windDir', 'altitude', 'temp', 'step', 'sightHeight', 'angle', 'dragModel',
  'pressureHpa', 'humidityPercent', 'includeEotvos', 'units', 'mvSens',
  'clickValue', 'clickValueCustom',
]);
export const URL_BULLET_KEY = 'b';
export const URL_CB_KEY = 'cb';
export const MAX_URL_BULLETS = 20;
export const MAX_URL_CB = 3;
export const DEFAULT_MAX_URL_LENGTH = 2048;

const OWNED_KEYS = new Set([URL_BULLET_KEY, URL_CB_KEY, ...URL_PARAM_KEYS]);

// ── Ordered short keys for custom bullet cb= encoding ─────────────────────────
// Maps short param key → CustomBulletRecordV1 field name
const CB_SHORT_KEYS = Object.freeze([
  ['i', 'id'],
  ['n', 'name'],
  ['s', 'shortName'],
  ['w', 'bulletWeightGrains'],
  ['g1', 'ballisticCoefficientG1'],
  ['g7', 'ballisticCoefficientG7'],   // optional; omitted when null
  ['g5', 'ballisticCoefficientG5'],   // optional; omitted when null
  ['d', 'bulletDiameterInches'],
  ['v', 'muzzleVelocityFps'],
]);

/**
 * Encode a custom bullet record into a value suitable for a `cb=` URL parameter.
 * Only encodes G1/G7/G5 drag-model bullets. Bullets with a customDragTable
 * should be excluded by the caller before invoking this function.
 * @param {object} record CustomBulletRecordV1
 * @returns {string}
 */
export function encodeCb(record) {
  const p = new URLSearchParams();
  for (const [short, field] of CB_SHORT_KEYS) {
    const val = record[field];
    if (val == null) continue;   // omit null optional fields (g7, g5)
    p.set(short, String(val));
  }
  return p.toString();
}

/** Maximum character length for a single cb= value (Low 1 / Med 1 guard). */
export const MAX_CB_VALUE_LENGTH = 512;

/**
 * Strict decimal parser — rejects spaces, negatives, hex (0x10), scientific
 * notation (1e2). Tests the raw string against the contract §3.2 step-5 regex,
 * which forbids leading/trailing whitespace and signs.
 * @param {string} s
 * @returns {number}
 */
function strictNum(s) {
  return /^(?:\d{1,5}(?:\.\d{1,6})?|\.\d{1,6})$/.test(s) ? Number(s) : NaN;
}

/**
 * Decode a single `cb=` parameter value into a raw record object.
 * Does NOT perform deep schema validation — callers must validate with
 * `isValidCustomBulletRecord` before trusting the result.
 * @param {string} cbValue the raw `cb=` param value
 * @returns {object|null} a plain object with the 9 field keys, or null if
 *   the value is structurally malformed (can't be parsed, missing required
 *   fields i/n/s/w/g1/d/v, or values can't be converted to the expected type).
 */
export function decodeCbRaw(cbValue) {
  try {
    // Med 1 / Low 1: drop any value exceeding the per-value char cap
    if (typeof cbValue !== 'string' || cbValue.length > MAX_CB_VALUE_LENGTH) return null;

    const p = new URLSearchParams(cbValue);

    // Low 1: reject entries where the same key appears more than once
    // (last-value-wins is a subtle attack surface)
    const keyCounts = new Map();
    for (const [k] of p) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    for (const count of keyCounts.values()) {
      if (count > 1) return null;
    }

    // Required fields
    const id        = p.get('i');
    const name      = p.get('n');
    const shortName = p.get('s');
    const wRaw      = p.get('w');
    const g1Raw     = p.get('g1');
    const dRaw      = p.get('d');
    const vRaw      = p.get('v');
    if (!id || !name || !shortName || !wRaw || !g1Raw || !dRaw || !vRaw) return null;

    // Low 1: use strictNum instead of Number() for all numeric fields
    const bulletWeightGrains     = strictNum(wRaw);
    const ballisticCoefficientG1 = strictNum(g1Raw);
    const bulletDiameterInches   = strictNum(dRaw);
    const muzzleVelocityFps      = strictNum(vRaw);
    if (!Number.isFinite(bulletWeightGrains) || !Number.isFinite(ballisticCoefficientG1) ||
        !Number.isFinite(bulletDiameterInches) || !Number.isFinite(muzzleVelocityFps)) return null;

    const g7Raw = p.get('g7');
    const g5Raw = p.get('g5');
    let ballisticCoefficientG7 = null;
    let ballisticCoefficientG5 = null;
    if (g7Raw != null) {
      const n = strictNum(g7Raw);
      if (!Number.isFinite(n)) return null;
      ballisticCoefficientG7 = n;
    }
    if (g5Raw != null) {
      const n = strictNum(g5Raw);
      if (!Number.isFinite(n)) return null;
      ballisticCoefficientG5 = n;
    }

    return {
      id,
      name,
      shortName,
      bulletWeightGrains,
      ballisticCoefficientG1,
      ballisticCoefficientG7,
      ballisticCoefficientG5,
      bulletDiameterInches,
      muzzleVelocityFps,
    };
  } catch /* istanbul ignore next */ {
    return null;
  }
}

/**
 * Build a full query string that includes both the encoded URL state and
 * custom bullet `cb=` params (appended last). Drops trailing `cb=` params
 * if the full URL would exceed `maxLength` characters, and also skips any
 * bullet whose encoded cb= value exceeds MAX_CB_VALUE_LENGTH (512).
 *
 * @param {string} existingSearch   current location.search (may be '' or '?…')
 * @param {object} state            UrlState object for encodeState / mergeIntoSearch
 * @param {object[]} cbRecords      CustomBulletRecordV1[] — already filtered to
 *                                  non-drag-table, non-shared; at most MAX_URL_CB used
 * @param {object} [opts]
 * @param {string} [opts.urlPrefix='']   origin + pathname (e.g. 'https://example.com/')
 *                                        used only for the length check
 * @param {number} [opts.maxLength=2048] total URL char budget
 * @returns {{ query: string, embeddedCount: number }}
 */
export function buildShareQuery(existingSearch, state, cbRecords, {
  urlPrefix = '',
  maxLength = DEFAULT_MAX_URL_LENGTH,
} = {}) {
  // Build the base query string (state only, owned keys replaced, unknown preserved)
  const baseQs = mergeIntoSearch(existingSearch, state);
  const result = new URLSearchParams(baseQs);

  let embeddedCount = 0;
  // Append cb= params one at a time, checking length and per-value cap after each
  const toEncode = cbRecords.slice(0, MAX_URL_CB);
  for (const rec of toEncode) {
    const encoded = encodeCb(rec);
    // Per-bullet cap: skip bullets whose encoded cb= value exceeds 512 chars
    // encLen = length of the value as it appears in the URL (percent-encoded)
    const encLen = new URLSearchParams([['cb', encoded]]).toString().length - 3;
    if (encLen > MAX_CB_VALUE_LENGTH) continue;
    // Speculatively append and check whole-URL length
    result.append(URL_CB_KEY, encoded);
    const fullUrl = urlPrefix + '?' + result.toString();
    if (fullUrl.length > maxLength) {
      // Remove the last cb= we just added and stop
      const all = result.getAll(URL_CB_KEY);
      result.delete(URL_CB_KEY);
      all.slice(0, -1).forEach(v => result.append(URL_CB_KEY, v));
      break;
    }
    embeddedCount++;
  }

  return { query: result.toString(), embeddedCount };
}

const NUM_RE = /^-?\d{1,5}(\.\d{1,3})?$/;
const BULLET_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const VALID_WIND_DIRS = new Set([0, 45, 90, 135, 180, 225, 270, 315]);

function parseNum(raw) {
  if (!NUM_RE.test(raw)) return null;
  return Number(raw);
}

const OPTIONAL_URL_KEYS = new Set([
  'pressureHpa', 'humidityPercent', 'includeEotvos', 'units', 'mvSens',
  'clickValue', 'clickValueCustom',
]);

const CLICK_VALUES = new Set(['0.25moa', '0.5moa', '1moa', '0.1mrad', '0.05mrad', 'custom']);

const VALIDATORS = {
  zero:            v => v > 0 && v <= 3000,
  maxRange:        v => v > 0 && v <= 5000,
  wind:            v => v >= 0 && v <= 200,
  windDir:         v => VALID_WIND_DIRS.has(v),
  altitude:        v => v >= 0 && v <= 10000,
  temp:            v => v >= -50 && v <= 60,
  step:            v => v > 0 && v <= 500,
  sightHeight:     v => v > 0 && v <= 150,
  angle:           v => v >= -45 && v <= 45,
  dragModel:       v => v === 'G1' || v === 'G7' || v === 'G5',
  pressureHpa:     v => v >= 500 && v <= 1100,
  humidityPercent: v => v >= 0 && v <= 100,
  units:           v => v === 'metric' || v === 'imperial',
  mvSens:          v => v >= -5.5 && v <= 5.5,
  clickValue:      v => CLICK_VALUES.has(v),
  clickValueCustom: v => v > 0 && v <= 100,
};

/**
 * Serialize state to a query string WITHOUT the leading '?'.
 * @param {object} state
 * @returns {string}
 */
export function encodeState(state) {
  const params = new URLSearchParams();
  const ids = [...new Set(state.bulletIds)].slice(0, MAX_URL_BULLETS);
  ids.forEach(id => params.append(URL_BULLET_KEY, id));
  for (const key of URL_PARAM_KEYS) {
    const val = state[key];
    if (key === 'includeEotvos') {
      if (val === true) params.set(key, '1');
      continue;
    }
    if (key === 'units') {
      if (val === 'imperial') params.set(key, 'imperial');
      continue;
    }
    if (OPTIONAL_URL_KEYS.has(key) && val == null) continue;
    if (key === 'dragModel' || key === 'clickValue') {
      params.set(key, String(val));
    } else {
      params.set(key, String(Number(val)));
    }
  }
  return params.toString();
}

/**
 * Parse a location.search string ('' or '?…'). Never throws.
 * @param {string} search
 * @returns {{ params: object, bulletIds: string[] | null, recognized: boolean }}
 */
export function decodeState(search) {
  const qs = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(qs);
  const result = { params: {}, bulletIds: null, recognized: false };

  if (params.has(URL_BULLET_KEY)) result.recognized = true;

  const rawBullets = params.getAll(URL_BULLET_KEY);
  if (rawBullets.length > 0) {
    const seen = new Set();
    const valid = [];
    for (const id of rawBullets) {
      if (BULLET_ID_RE.test(id) && !seen.has(id)) {
        seen.add(id);
        valid.push(id);
        if (valid.length >= MAX_URL_BULLETS) break;
      }
    }
    result.bulletIds = valid.length > 0 ? valid : null;
  }

  for (const key of URL_PARAM_KEYS) {
    if (!params.has(key)) continue;
    result.recognized = true;
    const raw = params.get(key);
    if (key === 'dragModel') {
      if (VALIDATORS.dragModel(raw)) result.params[key] = raw;
    } else if (key === 'clickValue') {
      if (VALIDATORS.clickValue(raw)) result.params[key] = raw;
    } else if (key === 'units') {
      if (VALIDATORS.units(raw)) result.params[key] = raw;
    } else if (key === 'includeEotvos') {
      if (raw === '1' || raw === 'true') result.params[key] = true;
      else if (raw === '0' || raw === 'false') result.params[key] = false;
    } else {
      const num = parseNum(raw);
      if (num !== null && VALIDATORS[key](num)) result.params[key] = num;
    }
  }

  return result;
}

/**
 * Merge an encoded state into an existing search string.
 * @param {string} existingSearch
 * @param {object} state
 * @returns {string}
 */
export function mergeIntoSearch(existingSearch, state) {
  const qs = existingSearch.startsWith('?') ? existingSearch.slice(1) : existingSearch;
  const existing = new URLSearchParams(qs);
  const result = new URLSearchParams();
  for (const [k, v] of existing) {
    if (!OWNED_KEYS.has(k)) result.append(k, v);
  }
  const encoded = new URLSearchParams(encodeState(state));
  for (const [k, v] of encoded) result.append(k, v);
  return result.toString();
}
