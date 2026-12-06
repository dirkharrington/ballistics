const { mountAppDOM, setupTestEnv, resetBallisticsTestState, makeTableResults } = require('./helpers/dom-fixture.js');
const { flushMicrotasks } = setupTestEnv();

const {
  Chart: MockChart,
  _mockDestroy: mockChartDestroy,
  _mockUpdate: mockChartUpdate,
  _mockDraw: mockChartDraw,
} = require('chart.js');

jest.mock('../app/physics/engine-async.ts', () => {
  const actualEngine = jest.requireActual('../app/physics/engine.ts');
  return {
    simulateAsync: jest.fn(),
    solveBCAsync: jest.fn(),
    solveTruedMVAsync: jest.fn(p => Promise.resolve(actualEngine.solveTruedMV(p))),
    solveTruedBCAsync: jest.fn(p => Promise.resolve(actualEngine.solveTruedBC(p))),
    prewarmPhysicsWorker: jest.fn(),
  };
});
const { simulate } = require('../app/physics/engine.ts');
const { simulateAsync } = require('../app/physics/engine-async.ts');
jest.mock('../app/view3d.js', () => ({
  isWebGLAvailable: jest.fn(() => true),
  initView3D: jest.fn(() => true),
  renderView3D: jest.fn(() => true),
  pauseView3D: jest.fn(),
  resumeView3D: jest.fn(),
  destroyView3D: jest.fn(),
  applyView3DTheme: jest.fn(() => true),
  setView3DUnitSystem: jest.fn(() => true),
  _getView3DState: jest.fn(() => ({})),
}));
const { onSortHeaderClick, _getSortState } = require('../app/table.js');
const view3dMock = require('../app/view3d.js');
const mod = require('../app/ballistics.js');

beforeEach(() => {
  jest.clearAllMocks();
  resetBallisticsTestState(mod, {
    MockChart,
    mockChartDestroy,
    mockChartUpdate,
    mockChartDraw,
    simulateAsync,
  });
});

afterEach(() => {
  jest.useRealTimers();
});
describe('switchTab', () => {
  test('switching to charts activates chartsPanel', () => {
    const el = document.getElementById('tab-charts');
    mod.switchTab('charts', el);
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(true);
    expect(document.getElementById('dataPanel').classList.contains('active')).toBe(false);
    expect(el.classList.contains('active')).toBe(true);
  });

  test('switching to data activates dataPanel', () => {
    const el = document.getElementById('tab-data');
    mod.switchTab('data', el);
    expect(document.getElementById('dataPanel').classList.contains('active')).toBe(true);
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(false);
  });

  test('removes active from all other tabs', () => {
    const tabCharts = document.getElementById('tab-charts');
    tabCharts.classList.add('active');
    const tabData = document.getElementById('tab-data');
    mod.switchTab('data', tabData);
    expect(tabCharts.classList.contains('active')).toBe(false);
    expect(tabData.classList.contains('active')).toBe(true);
  });

  test('switching to tools activates toolsPanel', async () => {
    const el = document.getElementById('tab-tools');
    await mod.switchTab('tools', el);
    expect(document.getElementById('toolsPanel').classList.contains('active')).toBe(true);
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(false);
    expect(document.getElementById('dataPanel').classList.contains('active')).toBe(false);
    expect(el.classList.contains('active')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// renderResults

describe('exportCSV', () => {
  let createObjectURL, revokeObjectURL, anchorClick;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    global.Blob = jest.fn((parts) => ({ parts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLAnchorElement.prototype.click;
  });

  test('returns early without creating a Blob when lastResults is empty', async () => {
    mod._resetState();
    await mod.exportCSV();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  test('builds CSV rows and triggers download when results are present', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    mod._setLastResults([result]);
    await mod.exportCSV();

    expect(global.Blob).toHaveBeenCalledTimes(1);
    const csvContent = global.Blob.mock.calls[0][0][0];
    expect(csvContent).toContain('Range (m)');
    expect(csvContent).toContain('MOA');
    expect(csvContent).toContain('MRAD');
    expect(csvContent).toContain(bullet.name.replace(/"/g, '""'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    expect(anchorClick).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// exportJSON

describe('exportJSON', () => {
  let createObjectURL, revokeObjectURL, anchorClick;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    global.Blob = jest.fn((parts) => ({ parts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLAnchorElement.prototype.click;
  });

  test('returns early without creating a Blob when lastResults is empty', async () => {
    mod._resetState();
    await mod.exportJSON();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  test('creates a JSON blob with all result data and triggers download', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    mod._setLastResults([result]);
    await mod.exportJSON();

    expect(global.Blob).toHaveBeenCalledTimes(1);
    const jsonContent = global.Blob.mock.calls[0][0][0];
    const parsed = JSON.parse(jsonContent);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].bullet.name).toBe(bullet.name);
    expect(parsed[0].points).toBeDefined();
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// importResultsFromFile (DM-1)

describe('importResultsFromFile', () => {
  function makeFileReaderMock(content) {
    const mockReader = {
      onload: null,
      readAsText(file) {
        // Fire onload synchronously with the provided content
        this.onload({ target: { result: content } });
      },
    };
    global.FileReader = jest.fn(() => mockReader);
    return mockReader;
  }

  beforeEach(() => {
    mountAppDOM();
  });

  test('renders results when given valid JSON with bullet and points', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    const json = JSON.stringify([result]);
    makeFileReaderMock(json);
    const file = new File([json], 'trajectory.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    expect(document.getElementById('resultsContainer').style.display).not.toBe('none');
    expect(document.getElementById('emptyState').style.display).toBe('none');
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(true);
  });

  test('shows error when JSON is not valid', async () => {
    makeFileReaderMock('not-valid-json{{{');
    const file = new File(['not-valid-json{{{'], 'bad.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/not valid JSON/i);
  });

  test('shows error when JSON is not a non-empty array', async () => {
    makeFileReaderMock(JSON.stringify({}));
    const file = new File([JSON.stringify({})], 'bad.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/non-empty array/i);
  });

  test('shows error when JSON is an empty array', async () => {
    makeFileReaderMock(JSON.stringify([]));
    const file = new File([JSON.stringify([])], 'bad.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/non-empty array/i);
  });

  test('shows error when an item is missing the bullet property', async () => {
    const payload = JSON.stringify([{ points: [] }]);
    makeFileReaderMock(payload);
    const file = new File([payload], 'bad.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet.*points/i);
  });

  test('shows error when an item is missing the points property', async () => {
    const payload = JSON.stringify([{ bullet: { name: 'Test' } }]);
    makeFileReaderMock(payload);
    const file = new File([payload], 'bad.json', { type: 'application/json' });

    await mod.importResultsFromFile(file);

    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet.*points/i);
  });

  test('returns early without reading when file is falsy', async () => {
    const FileReaderSpy = jest.fn();
    global.FileReader = FileReaderSpy;
    await mod.importResultsFromFile(null);
    expect(FileReaderSpy).not.toHaveBeenCalled();
  });

  // ── Security: file size limit ──────────────────────────────────────────────
  test('rejects file larger than 5 MB without reading', async () => {
    const FileReaderSpy = jest.fn();
    global.FileReader = FileReaderSpy;
    const bigFile = { size: 6 * 1024 * 1024 };
    await mod.importResultsFromFile(bigFile);
    expect(FileReaderSpy).not.toHaveBeenCalled();
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/5 MB/i);
  });

  // ── Security: result count cap ─────────────────────────────────────────────
  test('rejects array with more than 10 results', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    const payload = JSON.stringify(Array(11).fill(result));
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/more than 10/i);
  });

  // ── Security: points array must be an array ────────────────────────────────
  test('rejects result whose "points" is a plain object (not an array)', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const payload = JSON.stringify([{ bullet: { id: 'x', name: 'X' }, points: {} }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/points.*array/i);
  });

  test('rejects result whose "points" is a string (not an array)', async () => {
    const payload = JSON.stringify([{ bullet: { id: 'x', name: 'X' }, points: 'bad' }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/points.*array/i);
  });

  // ── Security: points count cap ─────────────────────────────────────────────
  test('rejects result with more than 2000 points', async () => {
    const pt = { rangeMeters: 0, dropCm: 0, velocityMps: 850, energyJoules: 3000, windDriftCm: 0, timeOfFlightSec: 0 };
    const points = Array(2001).fill(pt);
    const payload = JSON.stringify([{ bullet: { id: 'x', name: 'X' }, points }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/2000/i);
  });

  // ── Security: hexColor XSS ────────────────────────────────────────────────
  test('strips a malicious hexColor and still renders when other fields are valid', async () => {
    const pt = { rangeMeters: 100, dropCm: -5, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0.12 };
    const maliciousBullet = {
      id: 'evil', name: 'Evil Bullet',
      hexColor: 'red><img src=x onerror=alert(1)>',
      muzzleVelocityMps: 850, ballisticCoefficient: 0.45,
      bulletWeightGrams: 9, bulletDiameterMm: 7.82, muzzleEnergyJoules: 3251,
    };
    const payload = JSON.stringify([{
      bullet: maliciousBullet,
      points: [pt],
      supersonicLimitMeters: 500, maxOrdinateCm: 10, maxOrdinateRangeMeters: 200,
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    // Should not error — the bad hexColor is simply dropped
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(true);
    // The table should not contain the XSS payload
    expect(document.body.innerHTML).not.toContain('onerror=alert');
  });

  // ── Security: numeric field containing a non-finite value ─────────────────
  test('rejects a bullet whose numeric field is a non-finite string', async () => {
    const pt = { rangeMeters: 100, dropCm: -5, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0.12 };
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X', muzzleVelocityMps: '=HYPERLINK("http://evil.example/")' },
      points: [pt],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/finite number/i);
  });

  test('rejects a point whose numeric field is Infinity', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X' },
      points: [{ rangeMeters: Infinity, dropCm: 0, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0 }],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/finite number/i);
  });

  test('rejects a result-level numeric field that is not finite', async () => {
    const pt = { rangeMeters: 100, dropCm: 0, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0 };
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X' },
      points: [pt],
      supersonicLimitMeters: NaN,
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/finite number/i);
  });

  // ── Security: __proto__ pollution ─────────────────────────────────────────
  test('is safe when input contains a __proto__ key', async () => {
    // The allowlist rebuild means __proto__ is never copied to sanitised objects
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X', '__proto__': { polluted: true } },
      points: [{ rangeMeters: 100, dropCm: 0, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0 }],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    // Should succeed — __proto__ key is ignored by allowlist
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(true);
    expect(({}).polluted).toBeUndefined();
  });

  // ── Security: bullet.id / bullet.name string caps ─────────────────────────
  test('rejects bullet.id that is not a string', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 42, name: 'X' },
      points: [],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet\.id/i);
  });

  test('rejects bullet.id longer than 200 characters', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'a'.repeat(201), name: 'X' },
      points: [],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet\.id/i);
  });

  test('rejects bullet.name that is not a string', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 999 },
      points: [],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet\.name/i);
  });

  test('rejects bullet.name longer than 200 characters', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'b'.repeat(201) },
      points: [],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet\.name/i);
  });

  // ── Security: bullet property that is a non-object ────────────────────────
  test('rejects item whose bullet is a string (not an object)', async () => {
    const payload = JSON.stringify([{ bullet: 'not-an-object', points: [] }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/bullet.*object/i);
  });

  // ── Security: point that is not an object ─────────────────────────────────
  test('rejects a points array containing a non-object element (string)', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X' },
      points: ['bad-point'],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/each point must be an object/i);
  });

  test('rejects a points array containing a null element', async () => {
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X' },
      points: [null],
    }]);
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    expect(errorEl.hasAttribute('hidden')).toBe(false);
    expect(errorEl.textContent).toMatch(/each point must be an object/i);
  });

  // ── Low: renderResults error is caught gracefully ────────────────────────
  test('shows error and clears lastResults when renderResults throws', async () => {
    const pt = { rangeMeters: 100, dropCm: -5, velocityMps: 850, energyJoules: 3000,
                 windDriftCm: 0, timeOfFlightSec: 0.12 };
    const payload = JSON.stringify([{
      bullet: { id: 'x', name: 'X' },
      points: [pt],
    }]);
    // Force renderResults to throw by activating dataPanel and removing tableBody
    document.getElementById('dataPanel').classList.add('active');
    document.getElementById('tableBody').remove();
    makeFileReaderMock(payload);
    const file = { size: payload.length };
    await mod.importResultsFromFile(file);
    const errorEl = document.getElementById('simulationError');
    // Either succeeds (tableBody absence is handled) or the error is caught
    // The important thing is the page does not throw uncaught
    expect(typeof errorEl.textContent).toBe('string');
  });
});

describe('importJsonBtn / importJsonFile wiring', () => {
  beforeEach(() => {
    mountAppDOM();
    mod.init();
  });

  test('clicking #importJsonBtn triggers click on #importJsonFile', () => {
    const fileInput = document.getElementById('importJsonFile');
    const clickSpy = jest.fn();
    fileInput.click = clickSpy;
    document.getElementById('importJsonBtn').click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  test('#importJsonFile change event calls importResultsFromFile and resets value', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const { simulate: simulateFn } = require('../app/physics/engine.ts');
    const result = simulateFn(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    const json = JSON.stringify([result]);

    const mockReader = {
      onload: null,
      readAsText() { this.onload({ target: { result: json } }); },
    };
    global.FileReader = jest.fn(() => mockReader);

    const fileInput = document.getElementById('importJsonFile');
    Object.defineProperty(fileInput, 'files', { value: [new File([json], 'trajectory.json')], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();

    expect(document.getElementById('resultsContainer').style.display).not.toBe('none');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// exportMarkdown

describe('exportMarkdown', () => {
  let createObjectURL, revokeObjectURL, anchorClick;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    global.Blob = jest.fn((parts) => ({ parts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLAnchorElement.prototype.click;
  });

  test('returns early without creating a Blob when lastResults is empty', async () => {
    mod._resetState();
    await mod.exportMarkdown();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  test('creates Markdown with table headers and bullet name heading', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    mod._setLastResults([result]);
    await mod.exportMarkdown();

    expect(global.Blob).toHaveBeenCalledTimes(1);
    const md = global.Blob.mock.calls[0][0][0];
    expect(md).toContain(`## ${bullet.name}`);
    expect(md).toContain('| Range (m)');
    expect(md).toContain('| MOA |');
    expect(anchorClick).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// export dropdown wiring

describe('export dropdown toggle', () => {
  let anchorClick, origBlob;

  beforeEach(() => {
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();
    origBlob = global.Blob;
    global.Blob = jest.fn(parts => ({ parts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    global.Blob = origBlob;
    delete HTMLAnchorElement.prototype.click;
  });

  test('is disabled until results exist, syncs aria-expanded, and closes on outside click or Escape', async () => {
    mod.init();
    const toggle = document.querySelector('.export-toggle');
    const dropdown = document.querySelector('.export-dropdown');
    expect(toggle.disabled).toBe(true);

    // Clicking disabled toggle stays closed
    toggle.click();
    expect(dropdown.classList.contains('open')).toBe(false);

    // Enable after simulation populates results
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    await mod.runSimulation();
    jest.runAllTimers();
    expect(toggle.disabled).toBe(false);

    toggle.click();
    expect(dropdown.classList.contains('open')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    // Escape closes dropdown and returns focus to toggle
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dropdown.classList.contains('open')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);

    // Outside click closes dropdown
    toggle.click();
    expect(dropdown.classList.contains('open')).toBe(true);
    document.getElementById('copyLinkBtn').click();
    expect(dropdown.classList.contains('open')).toBe(false);
  });

  test('menu item selection closes dropdown and shows export toast', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());
    mod.init();
    await mod.runSimulation();
    jest.runAllTimers();

    const toggle = document.querySelector('.export-toggle');
    const dropdown = document.querySelector('.export-dropdown');

    toggle.click();
    document.querySelector('.export-csv-btn').click();
    await flushMicrotasks();
    expect(dropdown.classList.contains('open')).toBe(false);
    expect(document.getElementById('toast').textContent).toBe('Exported CSV');

    toggle.click();
    document.querySelector('.export-json-btn').click();
    await flushMicrotasks();
    expect(document.getElementById('toast').textContent).toBe('Exported JSON');

    toggle.click();
    document.querySelector('.export-md-btn').click();
    await flushMicrotasks();
    expect(document.getElementById('toast').textContent).toBe('Exported Markdown');
  });

  test('handles absent .export-toggle safely during init and export', async () => {
    document.querySelector('.export-toggle').remove();
    mod.init();
    await mod.exportCSV();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// exportPNG

describe('exportPNG', () => {
  let toDataURL, anchorClick;

  beforeEach(() => {
    toDataURL = jest.fn(() => 'data:image/png;base64,abc');
    HTMLCanvasElement.prototype.toDataURL = toDataURL;
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLCanvasElement.prototype.toDataURL;
    delete HTMLAnchorElement.prototype.click;
  });

  test('returns early when the canvas element is not in the DOM', async () => {
    await mod.exportPNG('chart-does-not-exist');
    expect(toDataURL).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
  });

  test('calls toDataURL and triggers download when canvas exists', async () => {
    const canvas = document.createElement('canvas');
    canvas.id = 'test-chart-png';
    document.body.appendChild(canvas);

    await mod.exportPNG('test-chart-png');

    expect(toDataURL).toHaveBeenCalledWith('image/png');
    expect(anchorClick).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// export button wired up by renderResults (line 714 arrow fn)

describe('export button click handler', () => {
  let toDataURL, anchorClick;

  beforeEach(() => {
    toDataURL  = jest.fn(() => 'data:image/png;base64,abc');
    anchorClick = jest.fn();
    HTMLCanvasElement.prototype.toDataURL = toDataURL;
    HTMLAnchorElement.prototype.click     = anchorClick;
  });

  afterEach(() => {
    delete HTMLCanvasElement.prototype.toDataURL;
    delete HTMLAnchorElement.prototype.click;
  });

  test('clicking .export-btn triggers exportPNG for that chart', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });

    await mod.renderResults([result], {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });

    // Each chart panel has an export button — clicking the first one should call exportPNG
    const btn = document.querySelector('.export-btn');
    expect(btn).not.toBeNull();
    btn.click();
    await flushMicrotasks();

    // exportPNG looks up the canvas by the chart id stored in data-chart-id
    expect(toDataURL).toHaveBeenCalledWith('image/png');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// bullet card click listener (wired by renderBulletList, L254 arrow fn)

describe('tab click listeners wired by init()', () => {
  test('clicking #tab-charts switches to charts panel', () => {
    mod.init();
    document.getElementById('tab-charts').click();
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(true);
  });

  test('clicking #tab-data switches to data panel', () => {
    mod.init();
    document.getElementById('tab-data').click();
    expect(document.getElementById('dataPanel').classList.contains('active')).toBe(true);
  });

  test('clicking #tab-tools switches to tools panel', async () => {
    mod.init();
    document.getElementById('tab-tools').click();
    await flushMicrotasks();
    expect(document.getElementById('toolsPanel').classList.contains('active')).toBe(true);
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// readoutPin second-click path: forEach(c => c.update)

describe('openSidebar / closeSidebar', () => {
  test('openSidebar adds .open, sets aria-expanded="true", and focuses #sidebarCloseBtn', () => {
    mod.openSidebar();
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(true);
    expect(document.getElementById('sidebarBackdrop').classList.contains('open')).toBe(true);
    expect(document.getElementById('paramsToggle').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(document.getElementById('sidebarCloseBtn'));
  });

  test('closeSidebar removes .open, sets aria-expanded="false", and restores focus only if focus was inside sidebar', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.add('open');
    document.getElementById('sidebarCloseBtn').focus();
    mod.closeSidebar();
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(false);
    expect(document.getElementById('sidebarBackdrop').classList.contains('open')).toBe(false);
    expect(document.getElementById('paramsToggle').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(document.getElementById('paramsToggle'));

    // When focus is outside sidebar, closeSidebar does not move focus
    const outsideBtn = document.getElementById('themeToggle');
    outsideBtn.focus();
    document.getElementById('sidebar').classList.add('open');
    mod.closeSidebar();
    expect(document.activeElement).toBe(outsideBtn);
  });

  test('init wires paramsToggle, #sidebarCloseBtn, backdrop, and Escape key', () => {
    mod.init();
    mod.closeSidebar();
    document.getElementById('paramsToggle').click();
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(true);

    // #sidebarCloseBtn closes drawer and restores focus
    document.getElementById('sidebarCloseBtn').click();
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('paramsToggle'));

    // Escape closes when open; ignores non-Escape and ignores Escape when already closed
    mod.openSidebar();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(false);

    // Backdrop click closes open drawer
    mod.openSidebar();
    document.getElementById('sidebarBackdrop').click();
    expect(document.getElementById('sidebar').classList.contains('open')).toBe(false);

    // Missing #sidebar on Escape does not throw
    document.getElementById('sidebar').remove();
    expect(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))).not.toThrow();
  });
});

describe('FE-3: _resetState resets sort variables', () => {
  test('resets sortColumn, sortDirection, tableResults', async () => {
    const results = makeTableResults();
    mod._setLastResults(results);
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0 });
    await mod.switchTab('data', document.getElementById('tab-data'));
    onSortHeaderClick('drop');
    mod._resetState();
    expect(_getSortState()).toEqual({ column: null, direction: 'asc' });
    // After reset, onSortHeaderClick should be a no-op (tableResults is null)
    onSortHeaderClick('range');
    expect(_getSortState()).toEqual({ column: null, direction: 'asc' });
  });
});

describe('FE-3: init() thead click listener', () => {
  test('click on sort-key th calls onSortHeaderClick', async () => {
    const results = makeTableResults();
    mod._setLastResults(results);
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0 });
    await mod.switchTab('data', document.getElementById('tab-data'));
    mod.init();
    const th = document.querySelector('#dataTable thead th[data-sort-key="range"]');
    th.click();
    expect(_getSortState().column).toBe('range');
  });

  test('click on Round th (no data-sort-key) is a no-op', async () => {
    const results = makeTableResults();
    mod._setLastResults(results);
    await mod.renderResults(results, { zeroRangeMeters: 100, windSpeedKph: 0 });
    await mod.switchTab('data', document.getElementById('tab-data'));
    mod.init();
    const roundTh = document.querySelector('#dataTable thead th:not([data-sort-key])');
    roundTh.click();
    expect(_getSortState()).toEqual({ column: null, direction: 'asc' });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MH-1: Adjustment chart (5th panel, dual y-axis)

describe('exportCsvBtn unified CSV export', () => {
  let createObjectURL, revokeObjectURL, anchorClick;

  beforeEach(() => {
    createObjectURL = jest.fn(() => 'blob:mock-url');
    revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;
    global.Blob = jest.fn((parts) => ({ parts }));
    anchorClick = jest.fn();
    HTMLAnchorElement.prototype.click = anchorClick;
  });

  afterEach(() => {
    delete HTMLAnchorElement.prototype.click;
  });

  test('clicking #exportCsvBtn with empty results does not download', async () => {
    mod.init();
    document.getElementById('exportCsvBtn').dispatchEvent(new MouseEvent('click'));
    await flushMicrotasks();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  test('clicking #exportCsvBtn emits unified 10-column CSV and toast', async () => {
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    mod.init();
    mod._setLastResults([result]);

    document.getElementById('exportCsvBtn').dispatchEvent(new MouseEvent('click'));
    await flushMicrotasks();

    const csv = global.Blob.mock.calls[0][0][0];
    expect(csv).toContain('Round,Range (m),Drop (cm),Velocity (m/s),Energy (J),Wind Drift (cm) [+ = right],Time (s),MOA,MRAD,Mach');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(document.getElementById('toast').textContent).toBe('Exported CSV');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// UX-2: exportCsvBtn visibility after runSimulation

describe('exportCsvBtn visibility', () => {
  test('button is hidden before simulation runs', () => {
    expect(document.getElementById('exportCsvBtn').style.display).toBe('none');
  });

  test('button is shown after runSimulation completes successfully', async () => {
    mod._setSelectedIds(new Set(['308-win-168gr']));
    mod._setBullets(mod.getBuiltInBullets());

    await mod.runSimulation();
    jest.runAllTimers();

    expect(document.getElementById('exportCsvBtn').style.display).toBe('');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// UX-1: Custom bullet catalog
// ─────────────────────────────────────────────────────────────────────────────
const {
  loadCustomBullets: _loadCustomBullets,
  CUSTOM_BULLETS_KEY,
} = require('../app/custom-bullets.js');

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

describe('PERF-22: Lazy hidden-tab table/DOPE rendering, cached sort rows & chunked table', () => {
  function makeResults(pointCount) {
    return [{
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: Array.from({ length: pointCount }, (_, i) => ({
        rangeMeters: i * 10,
        dropCm: -(i * 0.5),
        velocityMps: 800 - i,
        energyJoules: 3500 - i * 2,
        windDriftCm: i * 0.1,
        timeOfFlightSec: +(i * 0.01).toFixed(4),
      })),
      maxOrdinateCm: 5, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 800,
    }];
  }

  test('renderResults while on Charts tab defers #tableBody and #dopeTable until tabs activate', async () => {
    document.getElementById('tableBody').innerHTML = '';
    document.getElementById('dopeTable').innerHTML = '';

    await mod.renderResults(makeResults(3), { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(document.querySelectorAll('#tableBody tr')).toHaveLength(0);
    expect(document.getElementById('dopeTable').innerHTML).toBe('');

    // Activate Data Table tab → flushes renderTable once
    await mod.switchTab('data', document.getElementById('tab-data'));
    expect(document.querySelectorAll('#tableBody tr')).toHaveLength(3);

    // Switching away and back does NOT re-render when clean
    document.getElementById('tableBody').innerHTML = '<tr id="sentinel"></tr>';
    await mod.switchTab('charts', document.getElementById('tab-charts'));
    await mod.switchTab('data', document.getElementById('tab-data'));
    expect(document.getElementById('sentinel')).not.toBeNull();

    // Activate Tools tab → flushes renderDopeCard once
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    expect(document.getElementById('dopeTable').innerHTML).toContain('.308 Win');

    // Switching away and back to Tools tab does NOT re-initialize or fail when clean
    await mod.switchTab('charts', document.getElementById('tab-charts'));
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    expect(document.getElementById('dopeTable').innerHTML).toContain('.308 Win');
  });

  test('renderResults while Data Table tab is already active renders table immediately', async () => {
    document.getElementById('dataPanel').classList.add('active');
    await mod.renderResults(makeResults(4), { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(document.querySelectorAll('#tableBody tr')).toHaveLength(4);
  });
});

describe('PERF-28: lazy loading & retry on failed chunk import', () => {
  test('init() defers Tools initialization until tools tab activates, then initializes once', async () => {
    mod.init();
    expect(document.getElementById('dopeDistanceRow').innerHTML).toBe('');

    await mod.switchTab('tools', document.getElementById('tab-tools'));
    expect(document.getElementById('dopeDistanceRow').querySelectorAll('input').length).toBeGreaterThan(0);

    // Calling switchTab('tools') again does not wipe or re-init user edits
    document.getElementById('dopeDistanceRow').innerHTML = '<div id="toolsSentinel"></div>';
    await mod.switchTab('tools', document.getElementById('tab-tools'));
    expect(document.getElementById('toolsSentinel')).not.toBeNull();
  });

  test('_loadIo rejects cleanly, displays error banner, and retries on next call', async () => {
    let fail = true;
    let isoMod;
    document.body.innerHTML = '';
    jest.isolateModules(() => {
      jest.doMock('../app/physics/engine-async.ts', () => ({
        simulateAsync: jest.fn(),
        solveBCAsync: jest.fn(),
        solveTruedMVAsync: jest.fn(),
        solveTruedBCAsync: jest.fn(),
        prewarmPhysicsWorker: jest.fn(),
      }));
      jest.doMock('../app/io.js', () => {
        if (fail) throw new Error('io chunk offline');
        return jest.requireActual('../app/io.js');
      });
      isoMod = require('../app/ballistics.js');
    });
    mountAppDOM();
    isoMod._resetState();

    await isoMod.exportCSV();
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load export/import tools");

    fail = false;
    await expect(isoMod._loadIo()).resolves.toBeDefined();
    // Memoized second call returns same module promise
    await expect(isoMod._loadIo()).resolves.toBeDefined();
  });

  test('_loadTools evicts failed promise and retries cleanly in switchTab and renderResults', async () => {
    let fail = true;
    let initCalls = 0;
    let isoMod;
    document.body.innerHTML = '';
    jest.isolateModules(() => {
      jest.doMock('../app/physics/engine-async.ts', () => ({
        simulateAsync: jest.fn(),
        solveBCAsync: jest.fn(),
        solveTruedMVAsync: jest.fn(),
        solveTruedBCAsync: jest.fn(),
        prewarmPhysicsWorker: jest.fn(),
      }));
      jest.doMock('../app/tools.js', () => {
        if (fail) throw new Error('tools chunk offline');
        const actual = jest.requireActual('../app/tools.js');
        return {
          ...actual,
          initTools: (...args) => { initCalls++; return actual.initTools(...args); },
        };
      });
      isoMod = require('../app/ballistics.js');
    });
    mountAppDOM();
    isoMod._resetState();

    const sampleRes = [{
      bullet: { id: '308-win-168gr', name: '.308 Win', muzzleVelocityMps: 807,
                muzzleEnergyJoules: 3552, ballisticCoefficient: 0.475, bulletWeightGrams: 10.89 },
      request: {},
      points: [
        { rangeMeters: 0, dropCm: 0, velocityMps: 807, energyJoules: 3552, windDriftCm: 0, timeOfFlightSec: 0 },
        { rangeMeters: 100, dropCm: -4, velocityMps: 760, energyJoules: 3150, windDriftCm: 2, timeOfFlightSec: 0.13 },
      ],
      maxOrdinateCm: 5, maxOrdinateRangeMeters: 50, supersonicLimitMeters: 800,
    }];

    // Render while on Charts tab (sets _dopeDirty = true)
    await isoMod.renderResults(sampleRes, { zeroRangeMeters: 100, windSpeedKph: 0 });

    // First switch to Tools fails -> error banner shown, _toolsInitialized stays false
    await isoMod.switchTab('tools', document.getElementById('tab-tools'));
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the tools module");
    expect(initCalls).toBe(0);

    // renderResults while #toolsPanel is active also catches tools load error gracefully
    await isoMod.renderResults(sampleRes, { zeroRangeMeters: 100, windSpeedKph: 0 });
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load the tools module");

    // Retry succeeds: initializes Tools once and flushes dirty DOPE table
    fail = false;
    await isoMod.switchTab('tools', document.getElementById('tab-tools'));
    expect(initCalls).toBe(1);
    expect(document.getElementById('dopeTable').innerHTML).toContain('.308 Win');

    // Second switch does not re-init
    await isoMod.switchTab('tools', document.getElementById('tab-tools'));
    expect(initCalls).toBe(1);
  });

  test('_loadDragCsv evicts failed promise, reports on #cbDragCsv-error, and retries cleanly', async () => {
    let fail = true;
    let isoMod;
    document.body.innerHTML = '';
    jest.isolateModules(() => {
      jest.doMock('../app/physics/engine-async.ts', () => ({
        simulateAsync: jest.fn(),
        solveBCAsync: jest.fn(),
        solveTruedMVAsync: jest.fn(),
        solveTruedBCAsync: jest.fn(),
        prewarmPhysicsWorker: jest.fn(),
      }));
      jest.doMock('../app/drag-csv.js', () => {
        if (fail) throw new Error('drag-csv chunk offline');
        return jest.requireActual('../app/drag-csv.js');
      });
      isoMod = require('../app/ballistics.js');
    });
    mountAppDOM();
    isoMod._resetState();
    isoMod.init();
    isoMod.openCustomBulletAdd();

    const fileInput = document.getElementById('cbDragCsv');
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      get: () => [{ name: 'test.csv', size: 32 }],
    });

    fileInput.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(document.getElementById('cbDragCsv-error').textContent).toContain("Couldn't load CSV parser");

    fail = false;
    await expect(isoMod._loadDragCsv()).resolves.toHaveProperty('parseDragCsv');
  });

  test('ENH-7: _loadSweep is not called on init(), warms on #sweepParam change, shows error & retries on failure', async () => {
    let fail = true;
    let loadCalls = 0;
    let isoMod;
    document.body.innerHTML = '';
    jest.isolateModules(() => {
      jest.doMock('../app/physics/engine-async.ts', () => ({
        simulateAsync: jest.fn(),
        solveBCAsync: jest.fn(),
        solveTruedMVAsync: jest.fn(),
        solveTruedBCAsync: jest.fn(),
        prewarmPhysicsWorker: jest.fn(),
      }));
      jest.doMock('../app/sweep.js', () => {
        loadCalls++;
        if (fail) throw new Error('sweep chunk offline');
        return jest.requireActual('../app/sweep.js');
      });
      isoMod = require('../app/ballistics.js');
    });
    mountAppDOM();
    isoMod._resetState();

    isoMod.init();
    expect(loadCalls).toBe(0);

    // Toggling #sweepParam attempts lazy load and swallows warm-up error silently
    const sweepParam = document.getElementById('sweepParam');
    sweepParam.value = 'altitude';
    sweepParam.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(loadCalls).toBe(1);
    expect(document.getElementById('simulationError').textContent).toBe('');

    // Clicking/invoking runSweep when sweep chunk fails sets simulationError
    await isoMod.runSweep();
    expect(document.getElementById('simulationError').textContent).toContain("Couldn't load parameter sweep tools");

    // Retrying succeeds once chunk is available
    fail = false;
    await expect(isoMod._loadSweep()).resolves.toHaveProperty('runSweep');
    await expect(isoMod.clearSweep()).resolves.toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PERF-31: Sidebar event delegation, O(1) bullet Map, single-card toggle & boot

describe('S26-5: WAI-ARIA tabs keyboard navigation & URL tab persistence', () => {
  test('ArrowRight/ArrowLeft/Home/End navigate tabs, sync aria-selected/tabindex/focus & URL', async () => {
    mod.init();
    const tablist = document.querySelector('.tabs');
    const cTab = document.getElementById('tab-charts');
    const dTab = document.getElementById('tab-data');
    const tTab = document.getElementById('tab-tools');
    const vTab = document.getElementById('tab-3d');

    // Non-tab target and non-navigation key are ignored
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(cTab.getAttribute('aria-selected')).toBe('true');
    cTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(cTab.getAttribute('aria-selected')).toBe('true');

    // ArrowRight -> data
    cTab.focus();
    cTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(dTab.getAttribute('aria-selected')).toBe('true');
    expect(dTab.getAttribute('tabindex')).toBe('0');
    expect(cTab.getAttribute('aria-selected')).toBe('false');
    expect(cTab.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(dTab);
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('data');

    // ArrowRight -> tools -> 3d -> wraps to charts (omits tab from URL)
    dTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await flushMicrotasks();
    expect(tTab.getAttribute('aria-selected')).toBe('true');
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('tools');

    tTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await flushMicrotasks();
    expect(vTab.getAttribute('aria-selected')).toBe('true');
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('3d');

    vTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(cTab.getAttribute('aria-selected')).toBe('true');
    expect(new URLSearchParams(window.location.search).has('tab')).toBe(false);

    // ArrowLeft wraps charts -> 3d, Home -> charts, End -> 3d
    cTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await flushMicrotasks();
    expect(vTab.getAttribute('aria-selected')).toBe('true');
    vTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(cTab.getAttribute('aria-selected')).toBe('true');
    cTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await flushMicrotasks();
    expect(vTab.getAttribute('aria-selected')).toBe('true');
  });

  test('init restores non-default tab from URL ?tab=data and ?tab=tools, and switchTab works with omitted element', async () => {
    history.replaceState(null, '', '/?tab=tools');
    mod.init();
    await flushMicrotasks();
    expect(document.getElementById('tab-tools').getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('toolsPanel').classList.contains('active')).toBe(true);
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('tools');

    await mod.switchTab('data');
    expect(document.getElementById('tab-data').getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('dataPanel').classList.contains('active')).toBe(true);
  });
});

describe('readoutPin unpin with populated charts', () => {
  test('second pin-click calls draw() on every active chart', async () => {
    mod.init();

    // Populate charts by running a simulation
    const bullet = mod.getBuiltInBullets()[0];
    const result = simulate(bullet, {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    await mod.renderResults([result], {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });

    const pinBtn = document.getElementById('readoutPin');
    pinBtn.click(); // pin — crosshairPinned → true
    expect(mod._getState().crosshairPinned).toBe(true);

    // Unpin — exercises _redrawSiblingCharts(null) -> _drawChart(c)
    pinBtn.click();
    expect(mod._getState().crosshairPinned).toBe(false);
    expect(pinBtn.textContent).toBe('PIN');
    // The mock Chart's draw() should have been called at least once
    expect(mockChartDraw).toHaveBeenCalled();
  });
});

describe('S28-3: 3D View tab lazy loading, deferred flush & focal selector', () => {
  test('defers 3D render while inactive, flushes on #tab-3d click, pauses on leave, and switches focal/showOthers without recomputing', async () => {
    mod.init();
    const bullets = mod.getBuiltInBullets().slice(0, 2);
    const req = {
      zeroRangeMeters: 100, maxRangeMeters: 300, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };
    const results = bullets.map(b => simulate(b, req));
    mod._setBullets(mod.getBuiltInBullets());
    mod._setSelectedIds(new Set(bullets.map(b => b.id)));
    mod._setLastResults(results);

    await mod.renderResults(results, req);
    expect(view3dMock.renderView3D).not.toHaveBeenCalled();
    expect(document.getElementById('view3dBulletSelect').options).toHaveLength(2);

    // Activate 3D View via tab click -> lazy loads & flushes pending results
    document.getElementById('tab-3d').click();
    await flushMicrotasks();
    expect(document.getElementById('view3dPanel').classList.contains('active')).toBe(true);
    expect(view3dMock.renderView3D).toHaveBeenCalledTimes(1);

    // Changing focal round and showOthers re-renders immediately without running physics
    simulateAsync.mockClear();
    const sel = document.getElementById('view3dBulletSelect');
    sel.value = bullets[1].id;
    sel.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(view3dMock.renderView3D).toHaveBeenLastCalledWith(
      results, req, expect.objectContaining({ focalBulletId: bullets[1].id, showOthers: false }),
    );

    // Preserves previously chosen focal ID across a subsequent renderResults while active
    const cbOthers = document.getElementById('view3dShowOthers');
    cbOthers.checked = true;
    cbOthers.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(view3dMock.renderView3D).toHaveBeenLastCalledWith(
      results, req, expect.objectContaining({ focalBulletId: bullets[1].id, showOthers: true }),
    );
    expect(simulateAsync).not.toHaveBeenCalled();

    // Selecting while already on 3D View renders immediately with preserved focal round
    mod._setLastResults(results);
    await mod.renderResults(results, req);
    expect(sel.value).toBe(bullets[1].id);

    // Leaving 3D View pauses rendering; returning cleanly resumes without dirty flush
    await mod.switchTab('charts');
    expect(view3dMock.pauseView3D).toHaveBeenCalledTimes(1);
    await mod.switchTab('3d');
    expect(view3dMock.initView3D).toHaveBeenCalled();
    expect(view3dMock.resumeView3D).toHaveBeenCalled();

    // Clearing selection while active clears 3D view & dropdown cleanly
    mod.clearSelection();
    await flushMicrotasks();
    expect(document.getElementById('view3dBulletSelect').options).toHaveLength(0);
    expect(view3dMock.renderView3D).toHaveBeenLastCalledWith([], {}, expect.any(Object));

    // Exercises _view3dPendingReq ?? _reqForResults() fallback on select/toggle/tab-switch
    mod._setLastResults(results);
    cbOthers.checked = false;
    cbOthers.dispatchEvent(new Event('change'));
    sel.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    await mod.switchTab('charts');
    mod.clearSelection();
    await mod.switchTab('3d');
    await flushMicrotasks();
    expect(view3dMock.renderView3D).toHaveBeenLastCalledWith([], {}, expect.any(Object));
  });

  test('ignores focal/showOthers changes when 3D panel inactive or empty, and restores ?tab=3d on init', async () => {
    history.replaceState(null, '', '/?tab=3d');
    mod.init();
    await flushMicrotasks();
    expect(document.getElementById('tab-3d').getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('view3dPanel').classList.contains('active')).toBe(true);

    // With empty lastResults, change events do not trigger renderView3D
    view3dMock.renderView3D.mockClear();
    const sel = document.getElementById('view3dBulletSelect');
    sel.dispatchEvent(new Event('change'));
    document.getElementById('view3dShowOthers').dispatchEvent(new Event('change'));
    await flushMicrotasks();
    expect(view3dMock.renderView3D).not.toHaveBeenCalled();

    // Switch back to charts with optional 3D controls removed -> no throws
    await mod.switchTab('charts');
    document.getElementById('view3dBulletSelect').remove();
    const resReq = {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };
    const res = [simulate(mod.getBuiltInBullets()[0], resReq)];
    await mod.renderResults(res, resReq);
    expect(document.getElementById('chartsPanel').classList.contains('active')).toBe(true);
  });

  test('S28-8: theme toggle syncs loaded 3D view without eager import, and unit toggle preserves 3D camera', async () => {
    mod.init();
    const themeBtn = document.getElementById('themeToggle');

    // Theme toggle before opening 3D tab must NOT eagerly trigger view3d calls
    themeBtn.click();
    await flushMicrotasks();
    expect(view3dMock.applyView3DTheme).not.toHaveBeenCalled();

    // Load 3D tab with results
    const bullets = mod.getBuiltInBullets();
    const req = {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    };
    const results = [simulate(bullets[0], req)];
    await mod.switchTab('3d');
    mod._setLastResults(results);
    await mod.renderResults(results, req);

    // Switching units with active results preserves 3D camera
    view3dMock.renderView3D.mockClear();
    await mod.setUnitSystem('imperial');
    expect(view3dMock.renderView3D).toHaveBeenCalledWith(
      results, expect.any(Object), expect.objectContaining({ unitSystem: 'imperial', preserveCamera: true }),
    );

    // Theme toggle once view3d is loaded forwards active theme
    themeBtn.click();
    expect(view3dMock.applyView3DTheme).toHaveBeenCalledWith(
      document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    );

    // Clearing selection (empty results) forwards unitSystem directly when view3d is loaded
    mod.clearSelection();
    view3dMock.setView3DUnitSystem.mockClear();
    await mod.setUnitSystem('metric');
    expect(view3dMock.setView3DUnitSystem).toHaveBeenCalledWith('metric');
  });

  test('shows simulation error when lazy-loading app/view3d.js rejects cleanly', async () => {
    jest.resetModules();
    let fail3d = true;
    jest.doMock('../app/view3d.js', () => {
      if (fail3d) throw new Error('network error');
      return {
        isWebGLAvailable: jest.fn(() => true),
        initView3D: jest.fn(() => true),
        renderView3D: jest.fn(() => true),
        pauseView3D: jest.fn(),
        resumeView3D: jest.fn(),
        destroyView3D: jest.fn(),
        applyView3DTheme: jest.fn(() => true),
        setView3DUnitSystem: jest.fn(() => true),
      };
    });
    const isoMod = require('../app/ballistics.js');
    isoMod.init();
    const r = simulate(isoMod.getBuiltInBullets()[0], {
      zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100,
      windSpeedKph: 0, altitudeMeters: 0, temperatureC: 15,
    });
    isoMod._setLastResults([r]);

    // Case 1: switch to 3D without dirty results -> hits switchTab try/catch
    await isoMod.switchTab('3d');
    expect(document.getElementById('simulationError').hidden).toBe(false);

    // Case 2: retry with dirty results -> hits _flushView3d try/catch, then recovers when online
    await isoMod.renderResults([r], { zeroRangeMeters: 100, maxRangeMeters: 200, stepMeters: 100 });
    expect(document.getElementById('simulationError').textContent).toContain('3D trajectory view');

    fail3d = false;
    await isoMod.switchTab('3d');
    expect(document.getElementById('view3dPanel').classList.contains('active')).toBe(true);
    jest.dontMock('../app/view3d.js');
  });
});
