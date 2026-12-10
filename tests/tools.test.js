'use strict';

const {
  calcMoaMrad, convertUnit, initTools, CONVERSIONS,
  interpolateAt, initDopeCard, renderDopeCard,
  initBcSolver, calcMpbr, initMpbrTool, renderMpbrTool, setToolsUnitSystem,
  truedBcBulletName, truedBcBulletFields, initBcTruing, refreshBcTruing,
  initFrhpTool, renderFrhpTool,
} = require('../app/tools.js');

async function flushPromises() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

// ─────────────────────────────────────────────────────────────────────────────
// calcMoaMrad
// ─────────────────────────────────────────────────────────────────────────────
describe('calcMoaMrad', () => {
  test('returns { moa: 0, mrad: 0 } when range is zero', () => {
    expect(calcMoaMrad(-100, 0)).toEqual({ moa: 0, mrad: 0 });
  });

  test('returns { moa: 0, mrad: 0 } when range is negative', () => {
    expect(calcMoaMrad(-100, -1)).toEqual({ moa: 0, mrad: 0 });
  });

  test('zero drop returns 0 MOA and 0 MRAD', () => {
    const result = calcMoaMrad(0, 100);
    expect(result.moa).toBeCloseTo(0, 4);
    expect(result.mrad).toBeCloseTo(0, 4);
  });

  test('10 cm drop (below aim line) at 100 m ≈ 3.44 MOA and 1.00 MRAD', () => {
    const result = calcMoaMrad(-10, 100);
    expect(result.moa).toBeCloseTo(3.44, 1);
    expect(result.mrad).toBeCloseTo(1.0, 1);
  });

  test('negative drop (bullet below aim line) produces positive MOA adjustment', () => {
    const result = calcMoaMrad(-100, 500);
    expect(result.moa).toBeGreaterThan(0);
    expect(result.mrad).toBeGreaterThan(0);
  });

  test('larger range produces smaller MOA for same drop', () => {
    const near = calcMoaMrad(-50, 200);
    const far  = calcMoaMrad(-50, 500);
    expect(near.moa).toBeGreaterThan(far.moa);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// convertUnit
// ─────────────────────────────────────────────────────────────────────────────
describe('convertUnit', () => {
  test('same unit returns the original value', () => {
    expect(convertUnit(100, 'mps', 'mps')).toBe(100);
  });

  test('unsupported conversion returns null (valid from, incompatible to)', () => {
    expect(convertUnit(1, 'mps', 'cm')).toBeNull();
  });

  test('unknown from-unit returns null', () => {
    expect(convertUnit(1, 'lightyear', 'fps')).toBeNull();
  });

  test('mps → fps: 1 m/s ≈ 3.28084 ft/s', () => {
    expect(convertUnit(1, 'mps', 'fps')).toBeCloseTo(3.28084, 3);
  });

  test('fps → mps: 3280.84 ft/s ≈ 1000 m/s', () => {
    expect(convertUnit(3280.84, 'fps', 'mps')).toBeCloseTo(1000, 0);
  });

  test('mps → kph: 1 m/s = 3.6 km/h', () => {
    expect(convertUnit(1, 'mps', 'kph')).toBeCloseTo(3.6, 4);
  });

  test('mps → mph: 1 m/s ≈ 2.23694 mph', () => {
    expect(convertUnit(1, 'mps', 'mph')).toBeCloseTo(2.23694, 3);
  });

  test('kph → mps: 3.6 km/h = 1 m/s', () => {
    expect(convertUnit(3.6, 'kph', 'mps')).toBeCloseTo(1, 4);
  });

  test('kph → fps: 3.6 km/h ≈ 3.28084 ft/s', () => {
    expect(convertUnit(3.6, 'kph', 'fps')).toBeCloseTo(3.28084, 2);
  });

  test('kph → mph: 1.60934 km/h ≈ 1 mph', () => {
    expect(convertUnit(1.60934, 'kph', 'mph')).toBeCloseTo(1, 3);
  });

  test('mph → mps: 1 mph ≈ 0.44704 m/s', () => {
    expect(convertUnit(1, 'mph', 'mps')).toBeCloseTo(0.44704, 3);
  });

  test('mph → fps: 1 mph = 1.46667 ft/s', () => {
    expect(convertUnit(1, 'mph', 'fps')).toBeCloseTo(1.46667, 3);
  });

  test('mph → kph: 1 mph ≈ 1.60934 km/h', () => {
    expect(convertUnit(1, 'mph', 'kph')).toBeCloseTo(1.60934, 3);
  });

  test('fps → kph round-trip', () => {
    expect(convertUnit(3280.84, 'fps', 'kph')).toBeCloseTo(3600, 0);
  });

  test('fps → mph: 1.46667 ft/s ≈ 1 mph', () => {
    expect(convertUnit(1.46667, 'fps', 'mph')).toBeCloseTo(1, 3);
  });

  test('cm → in: 2.54 cm = 1 in', () => {
    expect(convertUnit(2.54, 'cm', 'in')).toBeCloseTo(1, 4);
  });

  test('cm → m: 100 cm = 1 m', () => {
    expect(convertUnit(100, 'cm', 'm')).toBeCloseTo(1, 4);
  });

  test('cm → yd: 91.44 cm = 1 yd', () => {
    expect(convertUnit(91.44, 'cm', 'yd')).toBeCloseTo(1, 4);
  });

  test('in → cm: 1 in = 2.54 cm', () => {
    expect(convertUnit(1, 'in', 'cm')).toBeCloseTo(2.54, 4);
  });

  test('in → m: 39.3701 in ≈ 1 m', () => {
    expect(convertUnit(39.3701, 'in', 'm')).toBeCloseTo(1, 3);
  });

  test('in → yd: 36 in = 1 yd', () => {
    expect(convertUnit(36, 'in', 'yd')).toBeCloseTo(1, 4);
  });

  test('m → cm: 1 m = 100 cm', () => {
    expect(convertUnit(1, 'm', 'cm')).toBeCloseTo(100, 4);
  });

  test('m → in: 1 m ≈ 39.37 in', () => {
    expect(convertUnit(1, 'm', 'in')).toBeCloseTo(39.37, 1);
  });

  test('m → yd: 0.9144 m = 1 yd', () => {
    expect(convertUnit(0.9144, 'm', 'yd')).toBeCloseTo(1, 4);
  });

  test('yd → cm: 1 yd = 91.44 cm', () => {
    expect(convertUnit(1, 'yd', 'cm')).toBeCloseTo(91.44, 4);
  });

  test('yd → in: 1 yd = 36 in', () => {
    expect(convertUnit(1, 'yd', 'in')).toBeCloseTo(36, 4);
  });

  test('yd → m: 1 yd = 0.9144 m', () => {
    expect(convertUnit(1, 'yd', 'm')).toBeCloseTo(0.9144, 4);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// initTools DOM wiring
// ─────────────────────────────────────────────────────────────────────────────
describe('initTools', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input id="toolDrop"  value="-100" />
      <input id="toolRange" value="500"  />
      <button id="toolCalcBtn">Calculate</button>
      <div id="toolResults"></div>
      <input id="unitValue" value="1"   />
      <select id="unitFrom"><option value="mps" selected>m/s</option></select>
      <select id="unitTo"><option value="fps" selected>ft/s</option></select>
      <button id="unitCalcBtn">Convert</button>
      <div id="unitResults"></div>`;
  });

  test('toolCalcBtn click populates toolResults with MOA and MRAD', () => {
    initTools();
    document.getElementById('toolCalcBtn').click();
    const html = document.getElementById('toolResults').innerHTML;
    expect(html).toContain('MOA');
    expect(html).toContain('MRAD');
  });

  test('unitCalcBtn click populates unitResults with converted value', () => {
    initTools();
    document.getElementById('unitCalcBtn').click();
    const html = document.getElementById('unitResults').innerHTML;
    expect(html).toContain('fps');
    expect(html).toContain('3.2808');
  });

  test('unsupported conversion shows warning in unitResults', () => {
    document.getElementById('unitFrom').innerHTML = '<option value="mps" selected>m/s</option>';
    document.getElementById('unitTo').innerHTML   = '<option value="cm"  selected>cm</option>';
    initTools();
    document.getElementById('unitCalcBtn').click();
    const html = document.getElementById('unitResults').innerHTML;
    expect(html).toContain('Unsupported');
  });

  test('empty inputs fall back to 0 drop and 100m range', () => {
    document.getElementById('toolDrop').value  = '';
    document.getElementById('toolRange').value = '';
    initTools();
    document.getElementById('toolCalcBtn').click();
    const html = document.getElementById('toolResults').innerHTML;
    expect(html).toContain('MOA');
    expect(html).toContain('MRAD');
  });

  test('initTools is a no-op when buttons are absent', () => {
    document.body.innerHTML = '';
    expect(() => initTools()).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// interpolateAt
// ─────────────────────────────────────────────────────────────────────────────
describe('interpolateAt', () => {
  const pts = [
    { rangeMeters: 0,   dropCm: 0   },
    { rangeMeters: 100, dropCm: -5  },
    { rangeMeters: 200, dropCm: -20 },
    { rangeMeters: 300, dropCm: -50 },
  ];

  test('returns null for empty array', () => {
    expect(interpolateAt([], 100, 'dropCm')).toBeNull();
  });

  test('returns null for null/undefined points', () => {
    expect(interpolateAt(null, 100, 'dropCm')).toBeNull();
  });

  test('returns first value when dist <= first range', () => {
    expect(interpolateAt(pts, 0,   'dropCm')).toBe(0);
    expect(interpolateAt(pts, -10, 'dropCm')).toBe(0);
  });

  test('returns last value at exact last range and null past last range (BUG-DOPE-EXTRAPOLATE)', () => {
    expect(interpolateAt(pts, 300, 'dropCm')).toBe(-50);
    expect(interpolateAt(pts, 400, 'dropCm')).toBeNull();
  });

  test('linearly interpolates between two points', () => {
    // midpoint between 100 (-5) and 200 (-20) → -12.5
    expect(interpolateAt(pts, 150, 'dropCm')).toBe(-12.5);
  });

  test('returns null when field is missing on a bounding point', () => {
    const pts2 = [
      { rangeMeters: 0,   dropCm: 0  },
      { rangeMeters: 100               },  // missing dropCm
      { rangeMeters: 200, dropCm: -20 },
    ];
    expect(interpolateAt(pts2, 50, 'dropCm')).toBeNull();
  });

  test('rounds result to 1 decimal place', () => {
    // 1/3 of the way between 0→100 gives -5/3 ≈ -1.667 → -1.7
    expect(interpolateAt(pts, 33.33, 'dropCm')).toBeCloseTo(-1.7, 1);
  });

  test('returns null when field missing on first boundary point', () => {
    const p = [{ rangeMeters: 100 }, { rangeMeters: 200, dropCm: -20 }];
    expect(interpolateAt(p, 50, 'dropCm')).toBeNull();
  });

  test('returns null when field missing on last boundary point', () => {
    const p = [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 100 }];
    expect(interpolateAt(p, 150, 'dropCm')).toBeNull();
  });

  test('PERF-22: binary search matches linear scan across dense trajectory & exact breakpoints', () => {
    const dense = Array.from({ length: 201 }, (_, i) => ({
      rangeMeters: i * 10,
      dropCm: -0.0005 * (i * 10) * (i * 10),
    }));
    function linearRef(points, d, field) {
      if (d <= points[0].rangeMeters) return points[0][field];
      const last = points[points.length - 1];
      if (d > last.rangeMeters) return null;
      if (d === last.rangeMeters) return last[field];
      for (let i = 1; i < points.length; i++) {
        if (d <= points[i].rangeMeters) {
          const t = (d - points[i - 1].rangeMeters) / (points[i].rangeMeters - points[i - 1].rangeMeters);
          return Math.round((points[i - 1][field] + t * (points[i][field] - points[i - 1][field])) * 10) / 10;
        }
      }
      return null;
    }
    for (const d of [0, 5, 10, 15, 500, 999.9, 1000, 1000.1, 1995, 2000, 2100]) {
      expect(interpolateAt(dense, d, 'dropCm')).toBe(linearRef(dense, d, 'dropCm'));
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// initDopeCard / renderDopeCard
// ─────────────────────────────────────────────────────────────────────────────
function buildDopeDOM() {
  document.body.innerHTML = `
    <div id="toast"></div>
    <div id="dopeCard">
      <select id="clickValue">
        <option value="0.25moa">¼ MOA</option><option value="0.5moa">½ MOA</option><option value="1moa">1 MOA</option>
        <option value="0.1mrad">0.1 MRAD</option><option value="0.05mrad">0.05 MRAD</option><option value="custom">Custom…</option>
      </select>
      <input type="number" id="clickValueCustom" style="display:none" value="0.25">
      <div id="dopeClickNote"></div>
      <div id="dopeSignNote"></div>
      <div id="dopeDistanceRow"></div>
      <button id="dopeAddDistBtn" type="button">+ Add distance</button>
      <button id="dopeResetDistBtn" type="button">Reset distances</button>
      <table id="dopeTable"></table>
      <button id="dopeCopyBtn">COPY TEXT</button>
      <button id="dopePrintBtn" type="button">PRINT DOPE</button>
    </div>
    <div id="mpbrCard">
      <label for="mpbrVitalCm">Vital Zone (<span data-unit-kind="vitalZone">cm</span>)</label>
      <input id="mpbrVitalCm" value="20" />
      <div id="mpbrResults" class="tool-results"></div>
    </div>
    <div id="bcCalcCard">
      <button type="button" id="bcCalcPrefillBtn">Use active round &amp; atmosphere</button>
      <input id="bcCalcWeightG" value="" />
      <input id="bcCalcMvMps"   value="" />
      <input id="bcCalcDropCm"  value="" />
      <input id="bcCalcRangeM"  value="" />
      <input id="bcCalcAltM"    value="0" />
      <input id="bcCalcTempC"   value="15" />
      <button id="bcCalcBtn">CALCULATE</button>
      <div id="bcCalcResult" class="tool-results"></div>
    </div>`;
}

describe('initDopeCard', () => {
  beforeEach(() => {
    buildDopeDOM();
    history.replaceState(null, '', '/');
  });

  test('renders distance inputs on init', () => {
    initDopeCard();
    const inputs = document.querySelectorAll('.dope-dist-input');
    expect(inputs.length).toBeGreaterThan(0);
  });

  test('restores distances from URL on init', () => {
    history.replaceState(null, '', '/?dopeDistances=[100,250,500]');
    initDopeCard();
    const inputs = document.querySelectorAll('.dope-dist-input');
    expect(inputs.length).toBe(3);
    expect(inputs[1].value).toBe('250');
  });

  test('add distance button adds a new input (up to 10)', () => {
    initDopeCard();
    const before = document.querySelectorAll('.dope-dist-input').length;
    document.getElementById('dopeAddDistBtn').click();
    const after = document.querySelectorAll('.dope-dist-input').length;
    expect(after).toBe(before + 1);
  });

  test('add distance button is a no-op when already at 10', () => {
    history.replaceState(null, '', '/?dopeDistances=[100,200,300,400,500,600,700,800,900,1000]');
    initDopeCard();
    const before = document.querySelectorAll('.dope-dist-input').length;
    document.getElementById('dopeAddDistBtn').click();
    expect(document.querySelectorAll('.dope-dist-input').length).toBe(before);
  });

  test('URL with empty dopeDistances array leaves distances unchanged', () => {
    history.replaceState(null, '', '/?dopeDistances=[]');
    initDopeCard();
    // Array.isArray([]) = true but [].length > 0 = false → _dopeDistances unchanged
    expect(document.querySelectorAll('.dope-dist-input').length).toBeGreaterThan(0);
  });

  test('add distance defaults to 500 when _dopeDistances is empty', () => {
    history.replaceState(null, '', '/?dopeDistances=[0,0]');
    initDopeCard();
    // filter(n => n > 0) = [] → push((undefined ?? 500) + 100 = 600)
    document.getElementById('dopeAddDistBtn').click();
    const inputs = document.querySelectorAll('.dope-dist-input');
    expect(inputs.length).toBe(1);
    expect(+inputs[0].value).toBe(600);
  });

  test('input change with valid value is a no-op when no results loaded yet', () => {
    // _lastDopeResults is still null at this point (renderDopeCard not yet called)
    initDopeCard();
    const inp = document.querySelector('.dope-dist-input');
    inp.value = '300';
    inp.dispatchEvent(new Event('change'));
    // table stays empty (false branch of if (_lastDopeResults) on line 139)
    expect(document.getElementById('dopeTable').innerHTML).toBe('');
  });

  test('input change updates distance and rebuilds table when results exist', () => {
    initDopeCard();
    const results = [
      {
        bullet: { id: 'x', name: 'Test' },
        points: [
          { rangeMeters: 0,   dropCm: 0  },
          { rangeMeters: 500, dropCm: -50 },
        ],
      },
    ];
    renderDopeCard(results, {});
    const inp = document.querySelector('.dope-dist-input');
    inp.value = '300';
    inp.dispatchEvent(new Event('change'));
    // table should still render without throwing
    expect(document.getElementById('dopeTable').innerHTML).not.toBe('');
  });

  test('input change with invalid (zero) value is ignored', () => {
    initDopeCard();
    const inp = document.querySelector('.dope-dist-input');
    inp.value = '0';
    inp.dispatchEvent(new Event('change'));
    // the distance should NOT have changed
    expect(inp.value).toBe('0');
  });

  test('copy button with populated table invokes clipboard writeText', () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    history.replaceState(null, '', '/?dopeDistances=[100,300]');
    initDopeCard();
    // Populate the table so the .map() callback is exercised
    renderDopeCard([
      {
        bullet: { id: 'a', name: 'Test A' },
        points: [
          { rangeMeters: 0,   dropCm: 0   },
          { rangeMeters: 300, dropCm: -30 },
        ],
      },
    ], {});
    document.getElementById('dopeCopyBtn').click();
    expect(writeText).toHaveBeenCalled();
  });

  test('copy button with no dopeTable is a no-op', () => {
    initDopeCard();
    document.getElementById('dopeTable').remove();
    expect(() => document.getElementById('dopeCopyBtn').click()).not.toThrow();
  });

  test('copy button handles clipboard rejection silently', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    history.replaceState(null, '', '/?dopeDistances=[100,300]');
    initDopeCard();
    renderDopeCard([{
      bullet: { id: 'a', name: 'Test A' },
      points: [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 300, dropCm: -30 }],
    }], {});
    document.getElementById('dopeCopyBtn').click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalled();
  });

  test('is a no-op when DOPE DOM elements are absent', () => {
    document.body.innerHTML = '';
    expect(() => initDopeCard()).not.toThrow();
  });
});

describe('renderDopeCard', () => {
  beforeEach(() => {
    buildDopeDOM();
    history.replaceState(null, '', '/');
  });

  test('no-op when results array is empty', () => {
    initDopeCard();
    renderDopeCard([], {});
    expect(document.getElementById('dopeTable').innerHTML).toBe('');
  });

  test('no-op when results is null', () => {
    initDopeCard();
    expect(() => renderDopeCard(null, {})).not.toThrow();
  });

  test('renders thead and tbody rows', () => {
    initDopeCard();
    const results = [
      {
        bullet: { id: 'a', name: 'Test A' },
        points: [
          { rangeMeters: 0,   dropCm: 0   },
          { rangeMeters: 300, dropCm: -30 },
          { rangeMeters: 500, dropCm: -80 },
        ],
      },
    ];
    renderDopeCard(results, {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('Test A');
    expect(html).toContain('MOA');
    expect(html).toContain('MRAD');
  });

  test('shows – when drop interpolation returns null beyond max range (BUG-DOPE-EXTRAPOLATE)', () => {
    history.replaceState(null, '', '/?dopeDistances=[500,1000]');
    initDopeCard();
    const results = [
      {
        bullet: { id: 'a', name: 'Test A' },
        request: { zeroRangeMeters: 100, maxRangeMeters: 600, windSpeedKph: 16, windDirectionDeg: 90 },
        points: [
          { rangeMeters: 0, dropCm: -3.8, windDriftCm: 0 },
          { rangeMeters: 600, dropCm: -324.5, windDriftCm: 65.0 },
        ],
      },
    ];
    renderDopeCard(results, 'metric');
    const rows = document.querySelectorAll('#dopeTable tbody tr');
    expect(rows).toHaveLength(2);
    // 500 m (inside [0, 600]) has valid cells; 1000 m (> 600) renders only – cells (no extrapolated come-up)
    expect(rows[0].textContent).toContain('+');
    const outOfRangeCells = [...rows[1].querySelectorAll('td')].slice(1).map(td => td.textContent);
    expect(outOfRangeCells.length).toBeGreaterThanOrEqual(3);
    expect(outOfRangeCells.every(txt => txt === '–')).toBe(true);
  });

  test('renders positive MOA as +value', () => {
    history.replaceState(null, '', '/?dopeDistances=[300]');
    initDopeCard();
    const results = [
      {
        bullet: { id: 'a', name: 'A' },
        points: [
          { rangeMeters: 0,   dropCm: 0   },
          { rangeMeters: 300, dropCm: -30 },
        ],
      },
    ];
    renderDopeCard(results, {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('+');
  });

  test('sign for positive drop (bullet above aim line) gives negative MOA', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    renderDopeCard([{
      bullet: { id: 'a', name: 'A' },
      points: [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 100, dropCm: 5 }],
    }], {});
    // drop > 0 → sign = -1 → moa is negative (no + prefix)
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).not.toBe('');
  });

  test('sign for zero drop gives zero MOA and MRAD', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    renderDopeCard([{
      bullet: { id: 'a', name: 'A' },
      points: [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 100, dropCm: 0 }],
    }], {});
    // drop = 0 → sign = 0 → moa = 0, mrad = 0
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('<td>0</td>');
  });

  test('add button after renderDopeCard rebuilds table', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    renderDopeCard([{
      bullet: { id: 'a', name: 'A' },
      points: [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 300, dropCm: -30 }],
    }], {});
    // _lastDopeResults is set; click add → if (_lastDopeResults) is TRUE → rebuilds table
    document.getElementById('dopeAddDistBtn').click();
    expect(document.getElementById('dopeTable').innerHTML).not.toBe('');
  });

  test('renders Coriolis column header and cells when coriolisDeflectionCm is nonzero', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    const results = [{
      bullet: { id: 'a', name: 'Test A' },
      points: [
        { rangeMeters: 0,   dropCm: 0,   coriolisDeflectionCm: 0   },
        { rangeMeters: 100, dropCm: -10, coriolisDeflectionCm: 2.5 },
        { rangeMeters: 300, dropCm: -50, coriolisDeflectionCm: 5.1 },
      ],
    }];
    renderDopeCard(results, {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('Cor. (cm)');
    expect(html).toContain('+2.5');
  });

  test('shows – for both drop and Coriolis cells when drop is null', () => {
    // dist=50 <= first point rangeMeters=100 → interpolateAt returns null (dropCm=null ?? null)
    // hasCoriolis=true from coriolisDeflectionCm on first point
    history.replaceState(null, '', '/?dopeDistances=[50]');
    initDopeCard();
    const results = [{
      bullet: { id: 'a', name: 'A' },
      points: [
        { rangeMeters: 100, dropCm: null, coriolisDeflectionCm: 1.5 },
        { rangeMeters: 300, dropCm: -50,  coriolisDeflectionCm: 5.1 },
      ],
    }];
    renderDopeCard(results, {});
    const html = document.getElementById('dopeTable').innerHTML;
    // drop==null branch with hasCoriolis=true → emits '–' for all three cells
    expect(html).toContain('–');
  });

  test('shows – in Coriolis cell when cor interpolation returns null but drop is valid', () => {
    // Points: first has cor defined, rest do not → interpolating between defined/undefined gives null
    history.replaceState(null, '', '/?dopeDistances=[50]');
    initDopeCard();
    const results = [{
      bullet: { id: 'a', name: 'A' },
      points: [
        { rangeMeters: 0,   dropCm: 0,   coriolisDeflectionCm: 2.0 },
        { rangeMeters: 100, dropCm: -10, coriolisDeflectionCm: undefined },
      ],
    }];
    renderDopeCard(results, {});
    const html = document.getElementById('dopeTable').innerHTML;
    // cor==null branch → emits '–' for Coriolis cell
    expect(html).toContain('–');
  });

  test('renders dash placeholder in Coriolis column when another bullet has empty points', () => {
    const rWithCor = {
      bullet: { id: 'a', name: 'Bullet A' },
      points: [
        { rangeMeters: 0, dropCm: 0, coriolisDeflectionCm: 0 },
        { rangeMeters: 500, dropCm: -50, coriolisDeflectionCm: 2.5 },
      ],
    };
    const rEmpty = { bullet: { id: 'b', name: 'Empty' }, points: [] };
    renderDopeCard([rWithCor, rEmpty], {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('<td>–</td><td>–</td><td>–</td>');
  });

  test('renders two dash cells when bullet has empty points and Coriolis is absent', () => {
    renderDopeCard([{ bullet: { id: 'b', name: 'Empty' }, points: [] }], {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('<td>–</td><td>–</td><td>–</td>');
    expect(html).not.toContain('<td>–</td><td>–</td><td>–</td><td>–</td>');
  });

  test('omits Drift MOA / Drift MRAD columns when all windDriftCm values are 0', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    renderDopeCard([{
      bullet: { id: 'a', name: 'Zero Wind' },
      points: [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 0 },
        { rangeMeters: 100, dropCm: -5, windDriftCm: 0 },
      ],
    }], {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('colspan="3"');
    expect(html).not.toContain('Drift MOA');
    expect(html).not.toContain('Wind Clicks');
    expect(html).not.toContain('Drift MRAD');
  });

  test('renders Drift MOA and Drift MRAD columns with exact signed math when wind is non-zero', () => {
    history.replaceState(null, '', '/?dopeDistances=[100,200,300]');
    initDopeCard();
    // At 100m, +10cm -> atan2(0.1, 100) ≈ 0.001 rad -> +3.4 MOA, +1.0 MRAD
    // At 200m, -20cm -> atan2(-0.2, 200) ≈ -0.001 rad -> -3.4 MOA, -1.0 MRAD
    // At 300m, 0cm -> 0 MOA, 0 MRAD
    renderDopeCard([{
      bullet: { id: 'a', name: 'Windy' },
      points: [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 0 },
        { rangeMeters: 100, dropCm: -5, windDriftCm: 10 },
        { rangeMeters: 200, dropCm: -20, windDriftCm: -20 },
        { rangeMeters: 300, dropCm: -50, windDriftCm: 0 },
      ],
    }], {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('colspan="6"');
    expect(html).toContain('<th>Drift MOA</th><th>Drift MRAD</th><th>Wind Clicks</th>');
    expect(html).toContain('<td>+3.4</td><td>+1</td>');
    expect(html).toContain('<td>-3.4</td><td>-1</td>');
    expect(html).toContain('<td>0</td><td>0</td>');
    // positive drift (right) is corrected by dialling left, and vice-versa
    expect(html).toContain('<td>14 L</td>');
    expect(html).toContain('<td>14 R</td>');
  });

  test('renders dynamic colSpan=5 with both wind and Coriolis, and pads null drop with 5 dashes', () => {
    history.replaceState(null, '', '/?dopeDistances=[100,200]');
    initDopeCard();
    renderDopeCard([
      {
        bullet: { id: 'a', name: 'Full' },
        points: [
          { rangeMeters: 0, dropCm: 0, windDriftCm: 0, coriolisDeflectionCm: 0 },
          { rangeMeters: 100, dropCm: -10, windDriftCm: 10, coriolisDeflectionCm: 2.5 },
          { rangeMeters: 200, dropCm: -20, windDriftCm: -20, coriolisDeflectionCm: -1.5 },
        ],
      },
      {
        bullet: { id: 'b', name: 'Empty' },
        points: [],
      },
    ], {});
    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('colspan="7"');
    expect(html).toContain('<th>MOA↑</th><th>MRAD↑</th><th>Elev Clicks</th><th>Drift MOA</th><th>Drift MRAD</th><th>Wind Clicks</th><th>Cor. (cm)</th>');
    expect(html).toContain('<td>+3.4</td><td>+1</td><td>+14 U</td><td>+3.4</td><td>+1</td><td>14 L</td><td>+2.5</td>');
    expect(html).toContain('<td>+3.4</td><td>+1</td><td>+14 U</td><td>-3.4</td><td>-1</td><td>14 R</td><td>-1.5</td>');
    expect(html).toContain('<td>–</td>'.repeat(7));
  });

  test('renders dash cells for Drift MOA / Drift MRAD when wind interpolation is null but drop is valid', () => {
    history.replaceState(null, '', '/?dopeDistances=[50]');
    initDopeCard();
    renderDopeCard([
      {
        bullet: { id: 'a', name: 'HasWind' },
        points: [
          { rangeMeters: 0, dropCm: 0, windDriftCm: 0 },
          { rangeMeters: 100, dropCm: -10, windDriftCm: 10 },
        ],
      },
      {
        bullet: { id: 'b', name: 'MissingWind' },
        points: [
          { rangeMeters: 0, dropCm: 0, windDriftCm: 1 },
          { rangeMeters: 100, dropCm: -10, windDriftCm: undefined },
        ],
      },
    ], {});
    const rows = document.querySelectorAll('#dopeTable tbody tr');
    const cells = Array.from(rows[0].querySelectorAll('td')).map(td => td.textContent);
    // Bullet b drop at 50m = -5cm -> +3.4 MOA, +1 MRAD, +14 U, then –, –, – for wind
    expect(cells.slice(7)).toEqual(['+3.4', '+1', '+14 U', '–', '–', '–']);
  });

  describe('S25-6: wind hold per unit speed', () => {
    // 10 cm drift at 100 m is 3.4377 MOA; at 12 km/h that is 2.86 per 10 km/h.
    const windy = (windSpeedKph, driftCm = 10, rangeMeters = 100) => ({
      bullet: { id: 'a', name: 'A' },
      request: { windSpeedKph },
      points: [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 0 },
        { rangeMeters, dropCm: -10, windDriftCm: driftCm },
      ],
    });
    const headers = () => Array.from(document.querySelectorAll('#dopeTable thead tr:nth-child(2) th')).map(th => th.textContent);
    const cells = () => Array.from(document.querySelectorAll('#dopeTable tbody td')).map(td => td.textContent);
    const holdCell = () => cells()[headers().findIndex(h => h.startsWith('Hold'))];
    const nameSpan = () => document.querySelector('#dopeTable thead tr th[colspan]').getAttribute('colspan');
    const copyText = () => {
      const writeText = jest.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      document.getElementById('dopeCopyBtn').click();
      return writeText.mock.calls[0][0];
    };
    const expectNoHold = () => {
      // A rendered wind table, so the absence checks cannot pass on an empty or stale DOM.
      expect(headers()).toEqual(['', 'MOA↑', 'MRAD↑', 'Elev Clicks', 'Drift MOA', 'Drift MRAD', 'Wind Clicks']);
      expect(nameSpan()).toBe('6');
      expect(cells()).toHaveLength(7);
      expect(copyText()).toContain('Drift MOA');
      expect(copyText()).not.toContain('Hold');
    };

    beforeEach(() => {
      history.replaceState(null, '', '/?dopeDistances=[100]');
      initDopeCard();
    });

    test('metric: header sits between Drift MRAD and Wind Clicks, value divides unrounded MOA', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      expect(headers()).toEqual(['', 'MOA↑', 'MRAD↑', 'Elev Clicks', 'Drift MOA', 'Drift MRAD', 'Hold MOA/10 KPH', 'Wind Clicks']);
      expect(nameSpan()).toBe('7');
      expect(cells()).toEqual(['100', '+3.4', '+1', '+14 U', '+3.4', '+1', '2.9 L', '14 L']);
    });

    test('imperial: MPH header, and the speed is not rounded to a whole mph', () => {
      // 100 yd = 91.44 m: 3.7595 MOA / (7.4565 mph / 10) = 5.04 (a rounded 7 mph would give 5.4)
      renderDopeCard([windy(12, 10, 91.44)], {}, 'imperial');
      expect(headers()).toContain('Hold MOA/10 MPH');
      expect(headers()).not.toContain('Hold MOA/10 KPH');
      expect(holdCell()).toBe('5.0 L');
    });

    test('the letter opposes the drift, matching Wind Clicks', () => {
      renderDopeCard([windy(12, -10)], {}, 'metric');
      expect(holdCell()).toBe('2.9 R');
      expect(cells().at(-1)).toBe('14 R');
    });

    test('a whole-number hold keeps one decimal', () => {
      // 3.4377 MOA / (11.46 km/h / 10) = 2.9998
      renderDopeCard([windy(11.46)], {}, 'metric');
      expect(holdCell()).toBe('3.0 L');
    });

    test.each([0.1, -0.1])('a hold that rounds to zero has no letter (drift %p cm)', drift => {
      renderDopeCard([windy(80, drift)], {}, 'metric');
      expect(holdCell()).toBe('0.0');
    });

    test.each([
      ['metric', 5],
      ['imperial', 3 * 1.609344], // exactly 3 mph
      ['imperial', 4.828],        // converts to 2.99999 mph
      ['imperial', 4.83],         // what the app stores for a 3 mph input
      ['imperial', 4.9],          // under the metric limit, over the imperial one
    ])('shown at the light-wind limit: %s, %p km/h', (units, kph) => {
      renderDopeCard([windy(kph)], {}, units);
      expect(headers()).toContain(`Hold MOA/10 ${units === 'metric' ? 'KPH' : 'MPH'}`);
      expect(holdCell()).toMatch(/^\d+\.\d L$/);
    });

    test.each([
      ['metric', 4.99],
      ['metric', 4.9],
      ['imperial', 4.82], // 2.995 mph
    ])('omitted below the light-wind limit: %s, %p km/h', (units, kph) => {
      renderDopeCard([windy(kph)], {}, units);
      expectNoHold();
    });

    test('the limit is judged in the displayed unit when the units are toggled', () => {
      renderDopeCard([windy(4.9)], {}, 'imperial');
      expect(headers()).toContain('Hold MOA/10 MPH');
      renderDopeCard([windy(4.9)], {}, 'metric');
      expectNoHold();
    });

    test('each bullet gets its own column and colspan', () => {
      renderDopeCard([windy(12), windy(12, 20)], {}, 'metric');
      expect(Array.from(document.querySelectorAll('#dopeTable th[colspan]')).map(th => th.colSpan)).toEqual([7, 7]);
      expect(headers().filter(h => h === 'Hold MOA/10 KPH')).toHaveLength(2);
      expect([cells()[6], cells()[13]]).toEqual(['2.9 L', '5.7 L']);
    });

    test('omitted from the table and COPY TEXT when simulated wind speed is zero', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      expect(headers()).toContain('Hold MOA/10 KPH');
      renderDopeCard([windy(0)], {}, 'metric');
      expectNoHold();
    });

    test('omitted when the result has no request (JSON import)', () => {
      const { request, ...imported } = windy(12);
      expect(() => renderDopeCard([imported], {}, 'metric')).not.toThrow();
      expectNoHold();
    });

    test('omitted when the request has no wind speed', () => {
      renderDopeCard([{ ...windy(12), request: {} }], {}, 'metric');
      expectNoHold();
    });

    test('omitted for every bullet when any one lacks a simulated speed', () => {
      const { request, ...imported } = windy(12);
      renderDopeCard([windy(12), imported], {}, 'metric');
      expect(document.querySelectorAll('#dopeTable tbody td')).toHaveLength(13);
      expect(document.getElementById('dopeTable').textContent).toContain('Drift MOA');
      expect(document.getElementById('dopeTable').textContent).not.toContain('Hold');
    });

    test('uses the simulated speed, not a changed live input', () => {
      document.body.insertAdjacentHTML('beforeend', '<input id="windSpeed" value="12">');
      renderDopeCard([windy(12)], { windSpeedKph: 40 }, 'metric');
      document.getElementById('windSpeed').value = '40';
      const sel = document.getElementById('clickValue');
      sel.value = '1moa';
      sel.dispatchEvent(new Event('change'));
      expect(cells()).toContain('+3 U'); // the table really was rebuilt
      expect(holdCell()).toBe('2.9 L');
    });

    test('shows a dash in the hold column when wind drift is missing', () => {
      const missing = windy(12);
      missing.points = [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 1 },
        { rangeMeters: 100, dropCm: -10 },
      ];
      renderDopeCard([windy(12), missing], {}, 'metric');
      expect(cells().slice(8)).toEqual(['+3.4', '+1', '+14 U', '–', '–', '–', '–']);
    });

    test('pads a bullet with no points with one dash per column', () => {
      renderDopeCard([windy(12), { ...windy(12), points: [] }], {}, 'metric');
      expect(cells().slice(8)).toEqual(Array(7).fill('–'));
    });

    test('hidden with the other wind columns in a pure head or tail wind', () => {
      renderDopeCard([windy(12, 0)], {}, 'metric');
      expect(headers()).toEqual(['', 'MOA↑', 'MRAD↑', 'Elev Clicks']);
      expect(nameSpan()).toBe('3');
      expect(cells()).toHaveLength(4);
      expect(copyText()).not.toContain('Hold');
      expect(copyText()).not.toContain('bullet drifts right');
    });

    test('COPY TEXT includes the header and value in column order', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      const lines = copyText().split('\n');
      expect(lines[1]).toContain('Drift MRAD\tHold MOA/10 KPH\tWind Clicks');
      expect(lines[2]).toBe('100\t+3.4\t+1\t+14 U\t+3.4\t+1\t2.9 L\t14 L');
    });

    const SIGN_NOTE = 'Drift MOA and Drift MRAD: + = bullet drifts right. Wind Clicks and Hold show the correction to dial.';
    const SIGN_NOTE_NO_HOLD = 'Drift MOA and Drift MRAD: + = bullet drifts right. Wind Clicks show the correction to dial.';

    test('UX-DOPE-WIND-SIGN: the sign note is shown and copied when wind columns exist', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      expect(document.getElementById('dopeSignNote').textContent).toBe(SIGN_NOTE);
      expect(copyText().split('\n').pop()).toBe(SIGN_NOTE);
    });

    test('UX-DOPE-WIND-SIGN: the sign note does not name Hold in light wind', () => {
      renderDopeCard([windy(4)], {}, 'metric');
      expect(document.getElementById('dopeSignNote').textContent).toBe(SIGN_NOTE_NO_HOLD);
    });

    test('UX-DOPE-WIND-SIGN: the sign note does not name Hold for an imported result without a request', () => {
      const { request, ...imported } = windy(12);
      renderDopeCard([imported], {}, 'metric');
      expect(document.getElementById('dopeSignNote').textContent).toBe(SIGN_NOTE_NO_HOLD);
      expect(copyText().split('\n').pop()).toBe(SIGN_NOTE_NO_HOLD);
    });

    test('UX-DOPE-WIND-SIGN: the sign note is empty and not copied without wind columns', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      renderDopeCard([windy(12, 0)], {}, 'metric');
      expect(document.getElementById('dopeSignNote').textContent).toBe('');
      expect(copyText()).not.toContain('bullet drifts right');
    });

    test('UX-DOPE-WIND-SIGN: the sign note is cleared when results are emptied', () => {
      renderDopeCard([windy(12)], {}, 'metric');
      renderDopeCard([], {}, 'metric');
      expect(document.getElementById('dopeSignNote').textContent).toBe('');
    });

    test('UX-DOPE-WIND-SIGN: a missing #dopeSignNote is tolerated', () => {
      document.getElementById('dopeSignNote').remove();
      renderDopeCard([windy(12)], {}, 'metric');
      expect(copyText()).not.toContain('bullet drifts right');
      renderDopeCard([], {}, 'metric');
      expect(document.getElementById('dopeTable').textContent).toBe('');
    });
  });

  describe('S23-3: scope click values', () => {
    const results = [{
      bullet: { id: 'a', name: 'A' },
      points: [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 0 },
        { rangeMeters: 100, dropCm: -10, windDriftCm: 10 },
      ],
    }];
    beforeEach(() => {
      history.replaceState(null, '', '/?dopeDistances=[100]');
      initDopeCard();
    });
    const lastCells = () => Array.from(document.querySelectorAll('#dopeTable tbody td')).map(td => td.textContent);

    test('default ¼ MOA: headers, click cells and note', () => {
      renderDopeCard(results, {});
      expect(document.getElementById('dopeTable').textContent).toContain('Elev Clicks');
      expect(document.getElementById('dopeTable').textContent).toContain('Wind Clicks');
      expect(lastCells()).toContain('+14 U');
      expect(lastCells()).toContain('14 L');
      expect(document.getElementById('dopeClickNote').textContent).toBe('¼ MOA clicks');
    });

    test('changing the select rebuilds the table with new click size', () => {
      renderDopeCard(results, {});
      const sel = document.getElementById('clickValue');
      sel.value = '1moa';
      sel.dispatchEvent(new Event('change'));
      expect(lastCells()).toContain('+3 U');
      expect(document.getElementById('dopeClickNote').textContent).toBe('1 MOA clicks');
      sel.value = '0.1mrad';
      sel.dispatchEvent(new Event('change'));
      expect(document.getElementById('dopeClickNote').textContent).toBe('0.1 MRAD clicks');
      expect(lastCells()).toContain('+10 U');
    });

    test('custom shows the input, rebuilds on input, and handles invalid values', () => {
      renderDopeCard(results, {});
      const sel = document.getElementById('clickValue');
      const custom = document.getElementById('clickValueCustom');
      sel.value = 'custom';
      sel.dispatchEvent(new Event('change'));
      expect(custom.style.display).toBe('');
      custom.value = '0.5';
      custom.dispatchEvent(new Event('input'));
      expect(lastCells()).toContain('+7 U');
      expect(document.getElementById('dopeClickNote').textContent).toBe('0.5 MOA (custom) clicks');
      custom.value = '';
      custom.dispatchEvent(new Event('input'));
      expect(document.getElementById('dopeClickNote').textContent).toBe('0.25 MOA (custom) clicks');
      sel.value = '1moa';
      sel.dispatchEvent(new Event('change'));
      expect(custom.style.display).toBe('none');
    });

    test('changing click value before any results is a no-op', () => {
      const sel = document.getElementById('clickValue');
      sel.value = '0.5moa';
      expect(() => sel.dispatchEvent(new Event('change'))).not.toThrow();
    });

    test('copy text omits the note line when #dopeClickNote is absent', () => {
      const writeText = jest.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      document.getElementById('dopeClickNote').remove();
      renderDopeCard(results, {});
      document.getElementById('dopeCopyBtn').click();
      expect(writeText.mock.calls[0][0]).not.toContain('clicks');
    });

    test('copy text includes click columns and the click-value note', () => {
      const writeText = jest.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      renderDopeCard(results, {});
      document.getElementById('dopeCopyBtn').click();
      const text = writeText.mock.calls[0][0];
      expect(text).toContain('Elev Clicks');
      expect(text.split('\n').filter(l => l.endsWith('clicks'))).toEqual(['¼ MOA clicks']);
    });
  });

  test('dopePrintBtn invokes window.print()', () => {
    const printSpy = jest.fn();
    Object.defineProperty(window, 'print', { value: printSpy, configurable: true });
    initDopeCard();
    document.getElementById('dopePrintBtn').click();
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// initBcSolver
// ─────────────────────────────────────────────────────────────────────────────
describe('initBcSolver', () => {
  beforeEach(() => {
    buildDopeDOM();
  });

  test('CALCULATE with missing inputs shows error message', () => {
    initBcSolver(jest.fn());
    document.getElementById('bcCalcBtn').click();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Fill all fields');
  });

  test('CALCULATE with zero weight shows error', () => {
    initBcSolver(jest.fn());
    document.getElementById('bcCalcWeightG').value = '0';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Fill all fields');
  });

  test('CALCULATE with zero drop shows error', () => {
    initBcSolver(jest.fn());
    document.getElementById('bcCalcWeightG').value = '10';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '0';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Fill all fields');
  });

  test('PERF-17: CALCULATE delegates to solveBCFn and populates result', async () => {
    const solveBCFn = jest.fn().mockResolvedValue(0.4751);
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-150';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(solveBCFn).toHaveBeenCalledWith({
      weightG: 10.89,
      mvMps: 807,
      measuredDropCm: -150,
      rangeM: 500,
      altM: 0,
      tempC: 15,
    });
    const html = document.getElementById('bcCalcResult').innerHTML;
    expect(html).toContain('G1 BC');
    expect(document.getElementById('bcCalcResult').textContent).toContain('0.4751');
  });

  test('CALCULATE shows convergence error when solveBCFn returns null', async () => {
    const solveBCFn = jest.fn().mockResolvedValue(null);
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10';
    document.getElementById('bcCalcMvMps').value   = '800';
    document.getElementById('bcCalcDropCm').value  = '-40';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Could not converge');
  });

  test('CALCULATE shows convergence error when solveBCFn is absent', async () => {
    initBcSolver();
    document.getElementById('bcCalcWeightG').value = '10';
    document.getElementById('bcCalcMvMps').value   = '800';
    document.getElementById('bcCalcDropCm').value  = '-40';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Could not converge');
  });

  test('is a no-op when bcCalcBtn is absent', () => {
    document.body.innerHTML = '';
    expect(() => initBcSolver(jest.fn())).not.toThrow();
  });

  test('bcCalcResult absent → no throw', async () => {
    document.getElementById('bcCalcResult').remove();
    initBcSolver(jest.fn().mockResolvedValue(0.5));
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
  });

  test('empty altM string uses 0 via || 0 branch', async () => {
    const solveBCFn = jest.fn().mockResolvedValue(0.45);
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcAltM').value    = '';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(document.getElementById('bcCalcResult').innerHTML).toContain('G1 BC');
  });

  test('non-input tempC element covers ?? 15 fallback branch', async () => {
    const div = document.createElement('div');
    div.id = 'bcCalcTempC';
    document.getElementById('bcCalcTempC').replaceWith(div);
    const solveBCFn = jest.fn().mockResolvedValue(0.45);
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcAltM').value    = '0';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(document.getElementById('bcCalcResult').innerHTML).toContain('G1 BC');
  });

  test('button is disabled with aria-busy during calculation', async () => {
    const solveBCFn = jest.fn(async () => 0.45);
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    const btn = document.getElementById('bcCalcBtn');
    document.getElementById('bcCalcBtn').click();
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    await flushPromises();
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-busy')).toBeNull();
  });

  test('solveBCFn rejects → shows convergence error', async () => {
    const solveBCFn = jest.fn(() => Promise.reject(new Error('compute error')));
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(document.getElementById('bcCalcResult').textContent).toContain('Could not converge');
  });

  test('btn absent when click handler runs → no crash', async () => {
    const solveBCFn = jest.fn().mockResolvedValue(0.45);
    const btn = document.getElementById('bcCalcBtn');
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcWeightG').value = '10.89';
    document.getElementById('bcCalcMvMps').value   = '807';
    document.getElementById('bcCalcDropCm').value  = '-45';
    document.getElementById('bcCalcRangeM').value  = '500';
    btn.remove();
    btn.click();
    await flushPromises();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// calcMpbr / initMpbrTool / renderMpbrTool (ENH-4)
// ─────────────────────────────────────────────────────────────────────────────
describe('calcMpbr', () => {
  test('returns null for invalid points or vitalZoneCm', () => {
    const valid = [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 100, dropCm: -5 }];
    expect(calcMpbr(null)).toBeNull();
    expect(calcMpbr(undefined)).toBeNull();
    expect(calcMpbr('not-array')).toBeNull();
    expect(calcMpbr([])).toBeNull();
    expect(calcMpbr(valid, 0)).toBeNull();
    expect(calcMpbr(valid, -10)).toBeNull();
    expect(calcMpbr(valid, NaN)).toBeNull();
    expect(calcMpbr(valid, Infinity)).toBeNull();
  });

  test('returns max range with truncatedAtMaxRange=true when trajectory stays inside vital zone', () => {
    const pts = [
      { rangeMeters: 0, dropCm: 0 },
      { rangeMeters: 100, dropCm: 4.2 },
      { rangeMeters: 200, dropCm: -8.5 },
    ];
    expect(calcMpbr(pts)).toEqual({
      vitalZoneCm: 20,
      radiusCm: 10,
      mpbrMeters: 200,
      maxRiseCm: 4.2,
      maxRiseRangeM: 100,
      exceedsVitalZone: false,
      truncatedAtMaxRange: true,
    });
  });

  test('linearly interpolates exact range where drop crosses -radius after peak rise', () => {
    const pts = [
      { rangeMeters: 0, dropCm: -3.8 },
      { rangeMeters: 100, dropCm: 5.5 },
      { rangeMeters: 200, dropCm: 0 },
      { rangeMeters: 300, dropCm: -20 },
    ];
    // radius = 10; crossing between 200 (0) and 300 (-20) at -10 -> t = 0.5 -> 250 m
    expect(calcMpbr(pts, 20)).toEqual({
      vitalZoneCm: 20,
      radiusCm: 10,
      mpbrMeters: 250,
      maxRiseCm: 5.5,
      maxRiseRangeM: 100,
      exceedsVitalZone: false,
      truncatedAtMaxRange: false,
    });
  });

  test('does not terminate MPBR at range 0 when muzzle sight height is below -radius, and flags exceedsVitalZone', () => {
    const pts = [
      { rangeMeters: 0, dropCm: -3.81 },
      { rangeMeters: 100, dropCm: 4.5 },
      { rangeMeters: 200, dropCm: -1.0 },
      { rangeMeters: 300, dropCm: -5.0 },
    ];
    // vitalZoneCm = 4 -> radius = 2. Muzzle -3.81 < -2, peak 4.5 > 2 (exceedsVitalZone=true).
    // Crosses -2 between 200 (-1) and 300 (-5): t = (-2 - (-1)) / (-5 - (-1)) = 0.25 -> 225 m.
    expect(calcMpbr(pts, 4)).toEqual({
      vitalZoneCm: 4,
      radiusCm: 2,
      mpbrMeters: 225,
      maxRiseCm: 4.5,
      maxRiseRangeM: 100,
      exceedsVitalZone: true,
      truncatedAtMaxRange: false,
    });
  });

  test('handles single-point trajectory and trajectory entirely below -radius', () => {
    expect(calcMpbr([{ rangeMeters: 0, dropCm: 0 }], 20)).toEqual({
      vitalZoneCm: 20,
      radiusCm: 10,
      mpbrMeters: 0,
      maxRiseCm: 0,
      maxRiseRangeM: 0,
      exceedsVitalZone: false,
      truncatedAtMaxRange: true,
    });

    const allBelow = [
      { rangeMeters: 0, dropCm: -5 },
      { rangeMeters: 100, dropCm: -15 },
    ];
    expect(calcMpbr(allBelow, 4)).toEqual({
      vitalZoneCm: 4,
      radiusCm: 2,
      mpbrMeters: 0,
      maxRiseCm: -5,
      maxRiseRangeM: 0,
      exceedsVitalZone: false,
      truncatedAtMaxRange: false,
    });
  });
});

describe('initMpbrTool and renderMpbrTool', () => {
  beforeEach(() => {
    buildDopeDOM();
    renderMpbrTool(null);
  });

  test('missing DOM elements are handled safely without throwing', () => {
    document.body.innerHTML = '';
    expect(() => initMpbrTool()).not.toThrow();
    expect(() => renderMpbrTool([{ bullet: { name: 'A' }, points: [{ rangeMeters: 0, dropCm: 0 }] }])).not.toThrow();
  });

  test('input and change events are no-ops before any results are rendered', () => {
    initMpbrTool();
    const inp = document.getElementById('mpbrVitalCm');
    inp.value = '15';
    inp.dispatchEvent(new Event('input'));
    inp.dispatchEvent(new Event('change'));
    expect(document.getElementById('mpbrResults').innerHTML).toBe('');
  });

  test('clears results for null or empty array', () => {
    document.getElementById('mpbrResults').innerHTML = '<div>stale</div>';
    renderMpbrTool([]);
    expect(document.getElementById('mpbrResults').innerHTML).toBe('');
    document.getElementById('mpbrResults').innerHTML = '<div>stale</div>';
    renderMpbrTool(null);
    expect(document.getElementById('mpbrResults').innerHTML).toBe('');
  });

  test('renders MPBR, Max Rise, truncation note, warning badge, and escapes bullet name', () => {
    const results = [
      {
        bullet: { id: 'a', name: '<script>308</script>' },
        points: [
          { rangeMeters: 0, dropCm: -3.8 },
          { rangeMeters: 120, dropCm: 12.5 },
          { rangeMeters: 300, dropCm: -27.5 },
        ],
      },
      {
        bullet: { id: 'b', name: 'Flat Laser' },
        points: [
          { rangeMeters: 0, dropCm: 0 },
          { rangeMeters: 400, dropCm: -2 },
        ],
      },
      {
        bullet: { id: 'c', name: 'Empty' },
        points: [],
      },
    ];
    initMpbrTool();
    renderMpbrTool(results);

    const container = document.getElementById('mpbrResults');
    expect(container.querySelector('script')).toBeNull();
    expect(container.innerHTML).toContain('&lt;script&gt;308&lt;/script&gt;');
    // For bullet a: 120 (12.5) -> 300 (-27.5), crossing -10: t = (-10 - 12.5)/(-27.5 - 12.5) = -22.5/-40 = 0.5625 -> 120 + 101.25 = 221.3 m
    expect(container.textContent).toContain('MPBR: 221.3 m');
    expect(container.textContent).toContain('Max Rise: 12.5 cm @ 120 m');
    expect(container.textContent).toContain('Exceeds ±10 cm vital zone');
    expect(container.textContent).toContain('MPBR: 400 m (max range)');
    expect(container.textContent).not.toContain('Empty');

    // Updating #mpbrVitalCm re-renders cached results
    const inp = document.getElementById('mpbrVitalCm');
    inp.value = '30';
    inp.dispatchEvent(new Event('input'));
    expect(container.textContent).not.toContain('Exceeds ±');

    // Invalid vital zone falls back to 20 cm
    inp.value = '0';
    inp.dispatchEvent(new Event('change'));
    expect(container.textContent).toContain('Exceeds ±10 cm vital zone');

    // Missing #mpbrVitalCm falls back to 20 cm
    inp.remove();
    renderMpbrTool(results);
    expect(container.textContent).toContain('Exceeds ±10 cm vital zone');
  });

  test('ENH-3: setToolsUnitSystem converts DOPE, MPBR, BC solver, and MOA/MRAD inputs in imperial mode', async () => {
    setToolsUnitSystem('imperial');
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    initMpbrTool();
    renderDopeCard([{
      bullet: { id: 'a', name: '.308' },
      points: [
        { rangeMeters: 0, dropCm: 0, windDriftCm: 0, coriolisDeflectionCm: 0 },
        { rangeMeters: 200, dropCm: -20, windDriftCm: 5.08, coriolisDeflectionCm: 2.54 },
      ],
    }], {}, 'imperial');
    const dopeHtml = document.getElementById('dopeTable').innerHTML;
    expect(dopeHtml).toContain('Range (yd)');
    expect(dopeHtml).toContain('Cor. (in)');

    document.getElementById('mpbrVitalCm').value = '8';
    renderMpbrTool([{
      bullet: { id: 'a', name: '.308' },
      points: [
        { rangeMeters: 0, dropCm: -3.8 },
        { rangeMeters: 120, dropCm: 12.5 },
        { rangeMeters: 300, dropCm: -27.5 },
      ],
    }], 'imperial');
    expect(document.querySelector('#mpbrCard [data-unit-kind="vitalZone"]').textContent).toBe('in');
    expect(document.getElementById('mpbrResults').textContent).toContain('yd');
    expect(document.getElementById('mpbrResults').textContent).toContain('Exceeds ±');

    // BC solver in imperial
    const solveFn = jest.fn().mockResolvedValue(0.475);
    initBcSolver(solveFn);
    document.getElementById('bcCalcWeightG').value = '168';
    document.getElementById('bcCalcMvMps').value = '2650';
    document.getElementById('bcCalcDropCm').value = '-18';
    document.getElementById('bcCalcRangeM').value = '500';
    document.getElementById('bcCalcAltM').value = '1000';
    document.getElementById('bcCalcTempC').value = '68';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(solveFn).toHaveBeenCalledWith(expect.objectContaining({
      weightG: 10.89,
      tempC: 20,
    }));

    // MOA / MRAD calculator in imperial
    document.body.insertAdjacentHTML('beforeend', `
      <input id="toolDrop" value="-10" />
      <input id="toolRange" value="100" />
      <button id="toolCalcBtn"></button>
      <div id="toolResults"></div>
    `);
    initTools();
    document.getElementById('toolCalcBtn').click();
    expect(document.getElementById('toolResults').textContent).toContain('MOA');

    // Default reset back to metric
    setToolsUnitSystem();
  });

  test('ENH-5: DOPE card displays Eotvos column when coriolisVerticalCm is active', () => {
    history.replaceState(null, '', '/?dopeDistances=[100]');
    initDopeCard();
    renderDopeCard([
      {
        bullet: { id: 'a', name: 'East Shot' },
        points: [
          { rangeMeters: 0, dropCm: 0, coriolisVerticalCm: 0 },
          { rangeMeters: 200, dropCm: -20, coriolisVerticalCm: 5.08 },
        ],
      },
      {
        bullet: { id: 'b', name: 'West Shot' },
        points: [
          { rangeMeters: 0, dropCm: 0, coriolisVerticalCm: 0 },
          { rangeMeters: 200, dropCm: -20, coriolisVerticalCm: -5.08 },
        ],
      },
      {
        bullet: { id: 'c', name: 'West Missing' },
        points: [
          { rangeMeters: 0, dropCm: 0, coriolisVerticalCm: -2.0 },
          { rangeMeters: 200, dropCm: -20 },
        ],
      },
    ], {}, 'imperial');

    const html = document.getElementById('dopeTable').innerHTML;
    expect(html).toContain('Eötvös (in)');
    expect(html).toContain('+0.9');
    expect(html).toContain('-0.9');
    expect(html).toContain('<td>–</td>');
  });
});

// ── S24-4: BC truing ──────────────────────────────────────────────────────────
describe('BC truing naming and fields', () => {
  const base = {
    name: 'Base', shortName: 'B', bulletWeightGrams: 10.89, ballisticCoefficient: 0.475,
    ballisticCoefficientG7: 0.24, bulletDiameterMm: 7.82, muzzleVelocityMps: 807,
  };
  test('appends (trued-BC) without stacking and truncates to 64 chars', () => {
    expect(truedBcBulletName('Foo')).toBe('Foo (trued-BC)');
    expect(truedBcBulletName('Foo (trued-BC)')).toBe('Foo (trued-BC)');
    const n = truedBcBulletName('x'.repeat(100));
    expect(n.length).toBe(64);
    expect(n.endsWith(' (trued-BC)')).toBe(true);
  });
  test('G1 solve replaces the G1 column; G7 solve replaces the G7 column; MV stays nominal', () => {
    const g1 = truedBcBulletFields(base, 0.51234, 'G1');
    expect(g1.ballisticCoefficientG1).toBe('0.5123');
    expect(g1.ballisticCoefficientG7).toBe('0.24');
    expect(g1.muzzleVelocityFps).toBe('2647.6');
    const g7 = truedBcBulletFields(base, 0.26, 'G7');
    expect(g7.ballisticCoefficientG1).toBe('0.475');
    expect(g7.ballisticCoefficientG7).toBe('0.26');
    expect(g7.name).toBe('Base (trued-BC)');
    const g5 = truedBcBulletFields(base, 0.31, 'G5');
    expect(g5.ballisticCoefficientG5).toBe('0.31');
    expect(g5.ballisticCoefficientG1).toBe('0.475');
  });
});

describe('initBcTruing UI', () => {
  const baseBullet = { id: 'b', name: 'Base', muzzleVelocityMps: 800, ballisticCoefficient: 0.4, ballisticCoefficientG7: 0.2, ballisticCoefficientG5: 0.2 };
  let deps;
  let ctx;
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const fill = (range, drop, unit = 'cm') => {
    document.getElementById('bcTruingRange').value = range;
    document.getElementById('bcTruingDrop').value = drop;
    document.getElementById('bcTruingDropUnit').value = unit;
  };
  const solve = async () => { document.getElementById('solveBcBtn').click(); await flush(); };

  beforeEach(() => {
    document.body.innerHTML = `
      <section id="bcTruingCard">
        <input id="bcTruingRange"><input id="bcTruingDrop">
        <select id="bcTruingDropUnit"><option value="cm">cm</option><option value="moa">MOA</option></select>
        <button id="solveBcBtn" disabled></button><small id="bcTruingError"></small>
        <div id="bcTruingResult" style="display:none"><span id="bcTruingValue"></span><span id="bcTruingCatalog"></span>
          <span id="bcTruingDelta"></span><button id="applyBcBtn"></button><span id="bcTruingApplyMsg"></span></div>
      </section>`;
    setToolsUnitSystem('metric');
    ctx = { baseBullet, bullet: baseBullet, req: { dragModel: 'G1', temperatureC: 15 } };
    deps = {
      getContext: jest.fn(() => ctx),
      solveTruedBC: jest.fn(({ observedDropCm }) => Promise.resolve(100 / observedDropCm)),
      saveTrued: jest.fn(() => ({ ok: true, name: 'Base (trued-BC)' })),
    };
    initBcTruing(deps);
  });

  test('Solve is disabled until a context exists, and refreshBcTruing re-enables it', () => {
    ctx = null;
    refreshBcTruing();
    expect(document.getElementById('solveBcBtn').disabled).toBe(true);
    ctx = { baseBullet, bullet: baseBullet, req: { dragModel: 'G1', temperatureC: 15 } };
    refreshBcTruing();
    expect(document.getElementById('solveBcBtn').disabled).toBe(false);
  });

  test('refreshBcTruing is a no-op without the button', () => {
    document.body.innerHTML = '';
    expect(() => refreshBcTruing()).not.toThrow();
  });

  test('validation errors are shown', async () => {
    fill('', '10');
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toMatch(/range/i);
    expect(deps.getContext).toHaveBeenCalledTimes(1); // only from initial refresh
  });

  test('requires a simulation context', async () => {
    fill('500', '250');
    ctx = null;
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toMatch(/run a simulation/i);
  });

  test('sets disabled and aria-busy while solving and restores on completion', async () => {
    let resolveSolve;
    deps.solveTruedBC.mockReturnValueOnce(new Promise(r => { resolveSolve = r; }));
    const btn = document.getElementById('solveBcBtn');
    fill('500', '200');
    btn.click();
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    resolveSolve(0.5);
    await flush();
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute('aria-busy')).toBe(false);
  });

  test('applies MV sensitivity before invoking worker solveTruedBC and handles rejections', async () => {
    ctx = { baseBullet, bullet: baseBullet, req: { dragModel: 'G1', mvSensMps: 1, temperatureC: 35 } };
    fill('500', '200');
    await solve();
    expect(deps.solveTruedBC).toHaveBeenCalledWith(expect.objectContaining({
      bullet: expect.objectContaining({ muzzleVelocityMps: 820 }),
      rangeM: 500,
      observedDropCm: 200,
    }));

    deps.solveTruedBC.mockRejectedValueOnce(new Error('worker bc error'));
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toBe('worker bc error');

    deps.solveTruedBC.mockRejectedValueOnce(null);
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toMatch(/physics engine/i);
  });

  test('reports when no BC reproduces the drop', async () => {
    deps.solveTruedBC.mockResolvedValueOnce(null);
    fill('500', '99999');
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toMatch(/No ballistic coefficient/);
    expect(document.getElementById('applyBcBtn').disabled).toBe(true);
  });

  test('renders trued BC, catalog BC and delta, then applies', async () => {
    fill('500', String(100 / 0.5)); // true BC 0.5 vs catalog 0.4
    await solve();
    expect(document.getElementById('bcTruingError').textContent).toBe('');
    expect(document.getElementById('bcTruingResult').style.display).toBe('');
    expect(document.getElementById('bcTruingValue').textContent).toBe('G1 0.500');
    expect(document.getElementById('bcTruingCatalog').textContent).toBe('0.400');
    expect(document.getElementById('bcTruingDelta').textContent).toBe('+25%');
    expect(document.getElementById('applyBcBtn').disabled).toBe(false);
    document.getElementById('applyBcBtn').click();
    expect(deps.saveTrued).toHaveBeenCalledWith(baseBullet, expect.closeTo(0.5, 3), 'G1');
    expect(document.getElementById('bcTruingApplyMsg').textContent).toMatch(/Saved/);
  });

  test('G7 model uses the G7 column and shows a negative delta without a plus sign', async () => {
    ctx = { baseBullet, bullet: baseBullet, req: { dragModel: 'G7', temperatureC: 15 } };
    fill('500', String(100 / 0.15));
    await solve();
    expect(document.getElementById('bcTruingValue').textContent).toBe('G7 0.150');
    expect(document.getElementById('bcTruingDelta').textContent).toBe('-25%');
    document.getElementById('applyBcBtn').click();
    expect(deps.saveTrued).toHaveBeenCalledWith(baseBullet, expect.closeTo(0.15, 3), 'G7');
  });

  test('G5 model labels the result G5 and saves with dragModel G5', async () => {
    ctx = { baseBullet, bullet: baseBullet, req: { dragModel: 'G5', temperatureC: 15 } };
    fill('500', String(100 / 0.15));
    await solve();
    expect(document.getElementById('bcTruingValue').textContent).toBe('G5 0.150');
    document.getElementById('applyBcBtn').click();
    expect(deps.saveTrued).toHaveBeenCalledWith(baseBullet, expect.closeTo(0.15, 3), 'G5');
  });

  test('G7 model without a catalog G7 BC shows dashes for catalog and delta', async () => {
    const noG7 = { id: 'b', name: 'Base', muzzleVelocityMps: 800, ballisticCoefficient: 0.4 };
    ctx = { baseBullet: noG7, bullet: noG7, req: { dragModel: 'G7', temperatureC: 15 } };
    fill('500', String(100 / 0.5));
    await solve();
    expect(document.getElementById('bcTruingValue').textContent).toBe('G7 0.500');
    expect(document.getElementById('bcTruingCatalog').textContent).toBe('—');
    expect(document.getElementById('bcTruingDelta').textContent).toBe('—');
  });

  test('apply surfaces save failures, falls back to a default message, and is inert before a solve', async () => {
    // disabled button won't fire click in jsdom; enable briefly to exercise the !_bc guard
    const btn = document.getElementById('applyBcBtn');
    btn.disabled = false;
    btn.click();
    expect(deps.saveTrued).not.toHaveBeenCalled();
    fill('500', '200');
    await solve();
    deps.saveTrued.mockReturnValueOnce({ ok: false, message: 'Custom bullet limit reached' });
    document.getElementById('applyBcBtn').click();
    expect(document.getElementById('bcTruingApplyMsg').textContent).toBe('Custom bullet limit reached');
    deps.saveTrued.mockReturnValueOnce({ ok: false });
    document.getElementById('applyBcBtn').click();
    expect(document.getElementById('bcTruingApplyMsg').textContent).toBe('Could not save bullet.');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// S26-9: DOPE chip edit/reset/toast, BC prefill/drop sign & reactive converters
// ─────────────────────────────────────────────────────────────────────────────
describe('S26-9: Tools UX polish', () => {
  beforeEach(() => {
    setToolsUnitSystem('metric');
    buildDopeDOM();
    history.replaceState(null, '', '/');
  });

  test('DOPE remove chip, max-10 disabled state, Reset distances, unit conversion & copy toast', async () => {
    history.replaceState(null, '', '/?dopeDistances=[100,200]');
    initDopeCard();

    // Remove down to 1 distance disables/hides final remove button; renders rebuild after results
    const sample = [{ bullet: { id: 'a', name: 'Test' }, points: [{ rangeMeters: 0, dropCm: 0 }, { rangeMeters: 300, dropCm: -45 }] }];
    renderDopeCard(sample, {});
    document.querySelector('.dope-dist-remove[data-idx="1"]').click();
    expect(document.querySelectorAll('.dope-dist-input')).toHaveLength(1);
    const lastRm = document.querySelector('.dope-dist-remove');
    expect(lastRm.disabled).toBe(true);
    expect(lastRm.hidden).toBe(true);

    // Reset restores 9 default distances & disables/re-enables add button at 10
    document.getElementById('dopeResetDistBtn').click();
    expect(document.querySelectorAll('.dope-dist-input')).toHaveLength(9);
    const addBtn = document.getElementById('dopeAddDistBtn');
    expect(addBtn.disabled).toBe(false);
    addBtn.click();
    expect(document.querySelectorAll('.dope-dist-input')).toHaveLength(10);
    expect(addBtn.disabled).toBe(true);

    // setToolsUnitSystem converts _dopeDistances when toggled to imperial and back
    setToolsUnitSystem('imperial');
    expect(+document.querySelector('.dope-dist-input').value).toBe(109);
    setToolsUnitSystem('metric');
    expect(+document.querySelector('.dope-dist-input').value).toBe(99.67);

    // _dopeResetDistBtn and remove chip work cleanly before results exist too
    renderDopeCard(null, {});
    history.replaceState(null, '', '/?dopeDistances=[100,200]');
    buildDopeDOM();
    initDopeCard();
    document.querySelector('.dope-dist-remove[data-idx="0"]').click();
    expect(document.querySelectorAll('.dope-dist-input')).toHaveLength(1);
    document.getElementById('dopeResetDistBtn').click();
    expect(document.querySelectorAll('.dope-dist-input')).toHaveLength(9);

    // Clipboard success, rejection, and missing clipboard show accurate toasts
    renderDopeCard(sample, {});
    const writeOk = jest.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: writeOk }, configurable: true });
    document.getElementById('dopeCopyBtn').click();
    await flushPromises();
    expect(document.getElementById('toast').textContent).toBe('DOPE copied');

    const writeFail = jest.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: writeFail }, configurable: true });
    document.getElementById('dopeCopyBtn').click();
    await flushPromises();
    expect(document.getElementById('toast').textContent).toBe("Couldn't copy DOPE");

    delete navigator.clipboard;
    document.getElementById('dopeCopyBtn').click();
    expect(document.getElementById('toast').textContent).toBe("Couldn't copy DOPE");
  });

  test('BC Back-Calculator accepts positive drop below LoS and #bcCalcPrefillBtn populates active round', async () => {
    const solveBCFn = jest.fn().mockResolvedValue(0.475);
    let prefillCtx = null;
    initBcSolver(solveBCFn, () => prefillCtx);

    document.getElementById('bcCalcPrefillBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Select a round first');

    prefillCtx = {
      bullet: { bulletWeightGrams: 10.89, nominalMuzzleVelocityMps: 810, muzzleVelocityMps: 807 },
      altitudeMeters: 500,
      temperatureC: 22,
    };
    document.getElementById('bcCalcPrefillBtn').click();
    expect(document.getElementById('bcCalcWeightG').value).toBe('10.89');
    expect(document.getElementById('bcCalcMvMps').value).toBe('810');
    expect(document.getElementById('bcCalcAltM').value).toBe('500');
    expect(document.getElementById('bcCalcTempC').value).toBe('22');
    expect(document.getElementById('toast').textContent).toBe('Filled from active round');

    // Positive drop input normalizes to negative measuredDropCm for solveBCFn
    document.getElementById('bcCalcDropCm').value = '45';
    document.getElementById('bcCalcRangeM').value = '500';
    document.getElementById('bcCalcBtn').click();
    await flushPromises();
    expect(solveBCFn).toHaveBeenCalledWith(expect.objectContaining({ measuredDropCm: -45 }));

    // Fallback to bullet.muzzleVelocityMps and default alt/temp when optional fields absent
    prefillCtx = { bullet: { bulletWeightGrams: 10.89, muzzleVelocityMps: 800 } };
    document.getElementById('bcCalcPrefillBtn').click();
    expect(document.getElementById('bcCalcMvMps').value).toBe('800');
    expect(document.getElementById('bcCalcAltM').value).toBe('0');
    // Missing getPrefillContext argument defaults to null gracefully
    initBcSolver(solveBCFn);
    document.getElementById('bcCalcPrefillBtn').click();
    expect(document.getElementById('toast').textContent).toBe('Select a round first');
  });

  test('Truing cards update #mvTruingTarget and #bcTruingTarget with active bullet name', () => {
    const { initMvTruing: mvInit } = require('../app/tools.js');
    document.body.innerHTML = `
      <section id="mvTruingCard">
        <div id="mvTruingTarget">Select a round first</div>
        <button id="truingCalc"></button><small id="truingError"></small>
        <div id="truingResult"><span id="truingMV"></span><span id="truingDelta"></span><button id="truingApply"></button><span id="truingApplyMsg"></span></div>
      </section>
      <section id="bcTruingCard">
        <div id="bcTruingTarget">Select a round first</div>
        <button id="solveBcBtn"></button><small id="bcTruingError"></small>
        <div id="bcTruingResult"><span id="bcTruingValue"></span><span id="bcTruingCatalog"></span><span id="bcTruingDelta"></span><button id="applyBcBtn"></button><span id="bcTruingApplyMsg"></span></div>
      </section>`;
    let ctx = { baseBullet: { name: '.308 Win 168gr BTHP' }, bullet: {}, req: { dragModel: 'G1' } };
    mvInit({ getContext: () => ctx, solveTruedMV: jest.fn(), saveTrued: jest.fn() });
    expect(document.getElementById('mvTruingTarget').textContent).toBe('Active round: .308 Win 168gr BTHP');

    initBcTruing({ getContext: () => ctx, solveTruedBC: jest.fn(), saveTrued: jest.fn() });
    expect(document.getElementById('bcTruingTarget').textContent).toBe('Active round: .308 Win 168gr BTHP');

    ctx = null;
    refreshBcTruing();
    expect(document.getElementById('mvTruingTarget').textContent).toBe('Select a round first');
    expect(document.getElementById('bcTruingTarget').textContent).toBe('Select a round first');

    // Fresh module refreshBcTruing before initBcTruing covers _bcGetContext === null
    jest.isolateModules(() => {
      require('../app/tools.js').refreshBcTruing();
    });
    expect(document.getElementById('bcTruingTarget').textContent).toBe('Select a round first');
  });

  test('Reactive MOA/MRAD, reactive Unit Converter, swap button, and mass/energy conversions', () => {
    expect(convertUnit(10, 'g', 'gr')).toBeCloseTo(154.3236, 2);
    expect(convertUnit(154.3236, 'gr', 'g')).toBeCloseTo(10, 2);
    expect(convertUnit(1000, 'j', 'ftlb')).toBeCloseTo(737.561, 2);
    expect(convertUnit(737.561, 'ftlb', 'j')).toBeCloseTo(1000, 1);

    document.body.innerHTML = `
      <input id="toolDrop" value="-50" /><input id="toolRange" value="500" />
      <button id="toolCalcBtn"></button><div id="toolResults"></div>
      <input id="unitValue" value="10" />
      <select id="unitFrom">
        <option value="mps" selected>m/s</option><option value="fps">ft/s</option>
        <option value="g">g</option><option value="gr">gr</option>
        <option value="j">J</option><option value="ftlb">ft·lb</option>
      </select>
      <button type="button" id="unitSwapBtn">⇄</button>
      <select id="unitTo">
        <option value="fps" selected>ft/s</option><option value="mps">m/s</option>
        <option value="gr">gr</option><option value="g">g</option>
        <option value="ftlb">ft·lb</option><option value="j">J</option>
      </select>
      <button id="unitCalcBtn"></button><div id="unitResults"></div>`;

    initTools();
    document.getElementById('toolDrop').dispatchEvent(new Event('input'));
    expect(document.getElementById('toolResults').textContent).toContain('MOA');

    // Switching #unitFrom to unknown unit falls back gracefully via CONVERSIONS[from] ?? {}
    document.getElementById('unitFrom').value = 'g';
    document.getElementById('unitFrom').dispatchEvent(new Event('change'));
    expect(document.getElementById('unitTo').value).toBe('gr');
    expect(document.getElementById('unitTo').querySelector('option[value="fps"]').disabled).toBe(true);
    expect(document.getElementById('unitResults').textContent).toContain('gr');

    // Swapping reverses From and To and recalculates immediately
    document.getElementById('unitSwapBtn').click();
    expect(document.getElementById('unitFrom').value).toBe('gr');
    expect(document.getElementById('unitTo').value).toBe('g');
    expect(document.getElementById('unitResults').textContent).toContain('g');

    // Live #unitValue input recalculates immediately
    document.getElementById('unitValue').value = '100';
    document.getElementById('unitValue').dispatchEvent(new Event('input'));
    expect(document.getElementById('unitResults').textContent).toContain('6.4799');

    // Manual selection change when target is already compatible preserves user choice
    document.getElementById('unitTo').value = 'gr';
    document.getElementById('unitTo').dispatchEvent(new Event('change'));
    expect(document.getElementById('unitResults').textContent).toContain('100');

    // Unknown unitFrom exercises CONVERSIONS[from] ?? {} fallback
    document.getElementById('unitFrom').insertAdjacentHTML('beforeend', '<option value="bar">bar</option>');
    document.getElementById('unitFrom').value = 'bar';
    document.getElementById('unitFrom').dispatchEvent(new Event('change'));
    expect(document.getElementById('unitTo').querySelector('option[value="g"]').disabled).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// initFrhpTool / renderFrhpTool (S25-14, Variant B)
// ─────────────────────────────────────────────────────────────────────────────

function buildFrhpDOM() {
  document.body.innerHTML = `
    <section id="frhpCard" aria-labelledby="frhpTitle">
      <h3 id="frhpTitle">FIRST-ROUND HIT PROBABILITY
        <span id="frhpInfo" title="tooltip" aria-label="tooltip">ℹ</span></h3>
      <div class="tool-row">
        <label for="frhpTargetCm">Target dia. (<span data-unit-kind="vitalZone">cm</span>)</label>
        <input type="number" id="frhpTargetCm" value="25" min="2.5" max="250" step="0.5" aria-describedby="frhpError">
      </div>
      <div class="tool-row">
        <label for="frhpDispersionMoa">Dispersion (1σ, MOA)</label>
        <input type="number" id="frhpDispersionMoa" value="1.0" min="0.1" max="10" step="0.1" aria-describedby="frhpError">
      </div>
      <small class="field-error" id="frhpError" role="alert"></small>
      <div class="tool-results" id="frhpSummary" aria-live="polite"></div>
      <p class="tool-note" id="frhpAssumption">Normal dispersion only. Excludes wind &amp; ranging error.</p>
      <div id="frhpCompare" hidden>
        <table id="frhpCompareTable" class="frhp-table"></table>
      </div>
      <details id="frhpTableDetails">
        <summary>Per-range table: <span id="frhpTableBullet"></span></summary>
        <div id="frhpTableWrap" class="frhp-table-wrap">
          <table id="frhpTable" class="frhp-table"></table>
        </div>
      </details>
    </section>`;
}

/** Build 11 trajectory points (0–1000 m, step 100) with optional extra fields */
function makeResults(maxRange = 1000, step = 100, bulletName = 'Test Bullet') {
  const points = [];
  for (let r = 0; r <= maxRange; r += step) {
    points.push({ rangeMeters: r, dropCm: 0 });
  }
  return [{ bullet: { name: bulletName }, points }];
}

describe('initFrhpTool and renderFrhpTool (S25-14, Variant B)', () => {
  beforeEach(() => {
    buildFrhpDOM();
    setToolsUnitSystem('metric');
    // Reset module-level cache so tests don't bleed into each other
    renderFrhpTool(null, {}, 'metric');
  });

  // ── Empty / null states ──────────────────────────────────────────────────────
  test('missing #frhpTargetCm makes initFrhpTool return without throwing', () => {
    document.body.innerHTML = '';
    expect(() => initFrhpTool()).not.toThrow();
  });

  test('renderFrhpTool(null) shows empty state without throwing', () => {
    expect(() => renderFrhpTool(null, {})).not.toThrow();
    expect(document.getElementById('frhpSummary').textContent).toBe('Run a simulation to see hit probability.');
  });

  test('renderFrhpTool([]) shows empty state', () => {
    renderFrhpTool([], {});
    expect(document.getElementById('frhpSummary').textContent).toBe('Run a simulation to see hit probability.');
    expect(document.getElementById('frhpCompare').hidden).toBe(true);
  });

  test('result with empty points shows empty state', () => {
    renderFrhpTool([{ bullet: { name: 'X' }, points: [] }], {});
    expect(document.getElementById('frhpSummary').textContent).toBe('Run a simulation to see hit probability.');
  });

  // ── Metric, single bullet, defaults 25 cm / 1.0 MOA ────────────────────────
  test('metric: #frhpR95 and #frhpR50 show correct Variant B crossovers', () => {
    const results = makeResults();
    renderFrhpTool(results, { zeroRangeMeters: 100 }, 'metric');
    // Variant B: R95 ≈ 175.56 m → 176 m; R50 ≈ 364.97 m → 365 m
    expect(document.getElementById('frhpR95').textContent).toBe('176 m');
    expect(document.getElementById('frhpR50').textContent).toBe('365 m');
  });

  test('metric: table has 10 body rows', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const rows = document.querySelectorAll('#frhpTable tbody tr');
    expect(rows.length).toBe(10);
  });

  test('metric: row at 100 m shows (zero) suffix and 100.0%', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const tbody = document.querySelector('#frhpTable tbody');
    const firstRow = tbody.querySelector('tr:first-child');
    expect(firstRow.cells[0].textContent).toContain('(zero)');
    expect(firstRow.cells[1].textContent).toBe('100.0%');
  });

  test('metric: 200 m row shows ~90.1%', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const rows = document.querySelectorAll('#frhpTable tbody tr');
    // row index 1 = 200 m
    expect(rows[1].cells[1].textContent).toBe('90.1%');
  });

  test('metric: 100 m row has data-frhp-limit="95" (last row ≥ 0.95)', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const rows = document.querySelectorAll('#frhpTable tbody tr');
    // 100 m: p ≈ 1.0 ≥ 0.95; 200 m: p ≈ 0.90 < 0.95 → limit marker on 100 m row
    expect(rows[0].dataset.frhpLimit).toBe('95');
    expect(rows[0].className).toBe('frhp-band-hi');
  });

  test('metric: 300 m row has data-frhp-limit="50" (last row ≥ 0.5)', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const rows = document.querySelectorAll('#frhpTable tbody tr');
    // 300 m: p ≈ 0.64 ≥ 0.5; 400 m: p ≈ 0.44 < 0.5 → limit marker on 300 m row (index 2)
    expect(rows[2].dataset.frhpLimit).toBe('50');
  });

  test('metric: 400 m row has frhp-band-lo class', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    const rows = document.querySelectorAll('#frhpTable tbody tr');
    // 400 m: p ≈ 0.44 < 0.5 → frhp-band-lo (index 3)
    expect(rows[3].className).toBe('frhp-band-lo');
  });

  test('metric: #frhpCompare is hidden for single bullet', () => {
    renderFrhpTool(makeResults(), { zeroRangeMeters: 100 }, 'metric');
    expect(document.getElementById('frhpCompare').hidden).toBe(true);
  });

  // ── Imperial ────────────────────────────────────────────────────────────────
  test('imperial: #frhpR95 and #frhpR50 in yards for 10 in target', () => {
    setToolsUnitSystem('imperial');
    document.getElementById('frhpTargetCm').value = '10';
    // 10 in = 25.4 cm; R95 ≈ 178.3 m = 195 yd; R50 ≈ 370.8 m = 406 yd
    renderFrhpTool(makeResults(), { zeroRangeMeters: 91 }, 'imperial');
    expect(document.getElementById('frhpR95').textContent).toBe('195 yd');
    expect(document.getElementById('frhpR50').textContent).toBe('406 yd');
  });

  test('imperial: range column header shows yd', () => {
    renderFrhpTool(makeResults(), {}, 'imperial');
    const header = document.querySelector('#frhpTable thead th');
    expect(header.textContent).toContain('yd');
  });

  // ── Clip (trajectory ends before crossover) ─────────────────────────────────
  test('clip: when trajectory ends at 100 m, R50 shows "> 100 m"', () => {
    // R50 ≈ 365 m > 100 m → shows "> 100 m"
    renderFrhpTool(makeResults(100), {}, 'metric');
    expect(document.getElementById('frhpR50').textContent).toBe('> 100 m');
  });

  // ── Multi-bullet comparison ──────────────────────────────────────────────────
  test('multi-bullet: frhpCompare visible, 2 rows; A shows 176, B shows "> 100"', () => {
    // A ends at 1000 m (R95 ≈ 176 m ≤ 1000 m); B ends at 100 m (R95 ≈ 176 m > 100 m)
    const resultsA = [{ bullet: { name: 'Bullet A' }, points: makeResults(1000)[0].points }];
    const resultsB = [{ bullet: { name: 'Bullet B' }, points: makeResults(100)[0].points }];
    const combined = [...resultsA, ...resultsB];
    renderFrhpTool(combined, {}, 'metric');
    expect(document.getElementById('frhpCompare').hidden).toBe(false);
    const rows = document.querySelectorAll('#frhpCompareTable tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].cells[1].textContent).toBe('176');
    expect(rows[1].cells[1].textContent).toBe('> 100');
  });

  test('multi-bullet: #frhpTableBullet shows first bullet name only', () => {
    const combined = [
      { bullet: { name: 'Alpha' }, points: makeResults(1000)[0].points },
      { bullet: { name: 'Beta' },  points: makeResults(1000)[0].points },
    ];
    renderFrhpTool(combined, {}, 'metric');
    expect(document.getElementById('frhpTableBullet').textContent).toBe('Alpha');
  });

  // ── XSS safety ──────────────────────────────────────────────────────────────
  test('XSS: bullet name renders as literal text, not injected HTML', () => {
    const xssName = '<img src=x onerror=alert(1)>';
    const combined = [
      { bullet: { name: xssName }, points: makeResults(1000)[0].points },
      { bullet: { name: xssName }, points: makeResults(500)[0].points },
    ];
    renderFrhpTool(combined, {}, 'metric');
    expect(document.querySelector('img')).toBeNull();
    expect(document.getElementById('frhpTableBullet').textContent).toBe(xssName);
    const compareRows = document.querySelectorAll('#frhpCompareTable tbody tr');
    expect(compareRows[0].cells[0].textContent).toBe(xssName);
  });

  // ── Validation ──────────────────────────────────────────────────────────────
  test('validation: out-of-range target shows metric error, sets aria-invalid, clears table', () => {
    renderFrhpTool(makeResults(), {}, 'metric');
    document.getElementById('frhpTargetCm').value = '300';
    document.getElementById('frhpTargetCm').dispatchEvent(new Event('input'));
    // No results cached yet from initFrhpTool — render directly:
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpError').textContent).toBe('Target diameter must be between 2.5 and 250 cm.');
    expect(document.getElementById('frhpTargetCm').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('frhpDispersionMoa').getAttribute('aria-invalid')).toBeNull();
    expect(document.querySelector('#frhpTable tbody')).toBeNull();
  });

  test('validation: fixing invalid target clears error and re-renders', () => {
    renderFrhpTool(makeResults(), {}, 'metric');
    document.getElementById('frhpTargetCm').value = '300';
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpError').textContent).not.toBe('');
    document.getElementById('frhpTargetCm').value = '25';
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpError').textContent).toBe('');
    expect(document.getElementById('frhpTargetCm').getAttribute('aria-invalid')).toBeNull();
    expect(document.querySelector('#frhpTable tbody')).not.toBeNull();
  });

  test('validation: out-of-range dispersion sets aria-invalid on dispersion only', () => {
    document.getElementById('frhpDispersionMoa').value = '15';
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpDispersionMoa').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('frhpTargetCm').getAttribute('aria-invalid')).toBeNull();
    expect(document.getElementById('frhpError').textContent).toBe('Dispersion must be between 0.1 and 10 MOA.');
  });

  // ── Live update via initFrhpTool ─────────────────────────────────────────────
  test('live update: initFrhpTool wires input events; before render, input is a no-op', () => {
    initFrhpTool();
    document.getElementById('frhpDispersionMoa').value = '2';
    document.getElementById('frhpDispersionMoa').dispatchEvent(new Event('input'));
    // No cached results yet — should not throw and summary should be empty / unchanged
    expect(document.getElementById('frhpR95')).toBeNull();
  });

  test('live update: after first render, changing dispersion to 2 MOA halves R95', () => {
    initFrhpTool();
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpR95').textContent).toBe('176 m');
    document.getElementById('frhpDispersionMoa').value = '2';
    document.getElementById('frhpDispersionMoa').dispatchEvent(new Event('change'));
    // R95(2 MOA) ≈ 175.56/2 ≈ 87.78 → 88 m
    expect(document.getElementById('frhpR95').textContent).toBe('88 m');
  });

  // ── <details> initial state ──────────────────────────────────────────────────
  test('<details> starts open when matchMedia matches ≥ 901 px', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    initFrhpTool();
    expect(document.getElementById('frhpTableDetails').open).toBe(true);
  });

  test('<details> starts closed when matchMedia does not match', () => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    initFrhpTool();
    expect(document.getElementById('frhpTableDetails').open).toBe(false);
  });

  test('<details> starts closed when matchMedia is not a function', () => {
    window.matchMedia = undefined;
    initFrhpTool();
    expect(document.getElementById('frhpTableDetails').open).toBe(false);
  });

  // ── Missing summary element ───────────────────────────────────────────────────
  test('renderFrhpTool returns early when #frhpSummary is missing', () => {
    document.getElementById('frhpSummary').remove();
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
  });

  // ── Missing input elements ────────────────────────────────────────────────────
  test('renderFrhpTool shows empty when #frhpTargetCm is missing', () => {
    document.getElementById('frhpTargetCm').remove();
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpSummary').textContent).toBe('');
  });

  test('renderFrhpTool shows empty when #frhpDispersionMoa is missing', () => {
    document.getElementById('frhpDispersionMoa').remove();
    renderFrhpTool(makeResults(), {}, 'metric');
    expect(document.getElementById('frhpSummary').textContent).toBe('');
  });

  // ── Missing optional elements (showEmpty null guards) ────────────────────────
  test('showEmpty runs without throwing when optional table elements are absent', () => {
    document.getElementById('frhpTable').remove();
    document.getElementById('frhpCompare').remove();
    document.getElementById('frhpTableBullet').remove();
    // frhpCompareTable is inside frhpCompare which is now removed
    renderFrhpTool(null, {}, 'metric');
    expect(document.getElementById('frhpSummary').textContent).toBe('Run a simulation to see hit probability.');
  });

  test('showEmpty with valid results but missing errorEl does not throw', () => {
    document.getElementById('frhpError').remove();
    // Trigger an invalid state (e.g., out-of-bounds target)
    document.getElementById('frhpTargetCm').value = '999';
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
  });

  test('showEmpty with valid results and missing errorEl in success path', () => {
    document.getElementById('frhpError').remove();
    // Valid inputs — success path without errorEl
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
    expect(document.getElementById('frhpR95')).not.toBeNull();
  });

  // ── initFrhpTool with missing optional elements ───────────────────────────────
  test('initFrhpTool with no #frhpTableDetails: open state skipped without throwing', () => {
    document.getElementById('frhpTableDetails').remove();
    expect(() => initFrhpTool()).not.toThrow();
  });

  test('initFrhpTool with no #frhpDispersionMoa: target still wired', () => {
    document.getElementById('frhpDispersionMoa').remove();
    expect(() => initFrhpTool()).not.toThrow();
  });

  // ── Missing optional elements in success path ────────────────────────────────
  test('renderFrhpTool with valid results but no compare elements does not throw', () => {
    // Removes #frhpCompare (and child #frhpCompareTable) — covers line 886 false branch
    document.getElementById('frhpCompare').remove();
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
    expect(document.getElementById('frhpR95')).not.toBeNull();
  });

  test('renderFrhpTool with valid results but no #frhpTable does not throw', () => {
    // Covers line 931 false branch
    document.getElementById('frhpTable').remove();
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
    expect(document.getElementById('frhpR95')).not.toBeNull();
  });

  test('renderFrhpTool with valid results but no #frhpTableBullet does not throw', () => {
    // Covers line 933 false branch
    document.getElementById('frhpTableBullet').remove();
    expect(() => renderFrhpTool(makeResults(), {}, 'metric')).not.toThrow();
    expect(document.querySelector('#frhpTable tbody')).not.toBeNull();
  });
});

describe('UX-DOPE-PRINT: one print table per bullet', () => {
  const { renderDopeCard } = require('../app/tools.js');
  const result = (name, drop) => ({
    bullet: { id: name, name },
    request: { windSpeedKph: 16 },
    points: [0, 500, 1000].map(rangeMeters => ({
      rangeMeters, dropCm: -rangeMeters / drop, windDriftCm: rangeMeters / drop,
    })),
  });
  const stackTables = () => [...document.querySelectorAll('#dopePrintStack > table')];
  const cellsOf = (table, from, to) => [...table.querySelectorAll('tbody tr')]
    .map(tr => [...tr.children].slice(from, to).map(td => td.textContent));

  beforeEach(() => {
    document.body.innerHTML = '<div id="dopePrintStack"></div><table id="dopeTable"></table>';
  });

  test('each stacked table holds the range column and exactly one bullet\'s cells', () => {
    renderDopeCard([result('Alpha', 10), result('Bravo', 5)], {}, 'metric');
    const combined = document.getElementById('dopeTable');
    const tables = stackTables();
    expect(tables).toHaveLength(2);
    const width = combined.querySelectorAll('tbody tr:first-child td').length;
    const perBullet = (width - 1) / 2;
    tables.forEach((table, i) => {
      const heads = [...table.querySelectorAll('thead tr:first-child th')].map(th => th.textContent);
      expect(heads).toEqual(['Range (m)', ['Alpha', 'Bravo'][i]]);
      expect(table.querySelector('thead th[colspan]').getAttribute('colspan')).toBe(String(perBullet));
      expect(table.querySelectorAll('thead tr:nth-child(2) th')).toHaveLength(perBullet + 1);
      expect(cellsOf(table, 0, 1)).toEqual(cellsOf(combined, 0, 1));
      expect(cellsOf(table, 1)).toEqual(cellsOf(combined, 1 + i * perBullet, 1 + (i + 1) * perBullet));
    });
  });

  test('one bullet prints the ordinary table, so the stack stays empty', () => {
    renderDopeCard([result('Alpha', 10), result('Bravo', 5)], {}, 'metric');
    renderDopeCard([result('Alpha', 10)], {}, 'metric');
    expect(document.getElementById('dopePrintStack').childNodes).toHaveLength(0);
    expect(document.getElementById('dopeTable').textContent).toContain('Alpha');
  });

  test('emptying the card empties the stack too', () => {
    renderDopeCard([result('Alpha', 10), result('Bravo', 5)], {}, 'metric');
    renderDopeCard(null, {}, 'metric');
    expect(document.getElementById('dopePrintStack').childNodes).toHaveLength(0);
  });

  test('bullet names are escaped in the stacked tables', () => {
    const name = '<img src=x onerror=alert(1)>';
    renderDopeCard([result(name, 10), result('Bravo', 5)], {}, 'metric');
    expect(document.querySelector('#dopePrintStack img')).toBeNull();
    expect(stackTables()[0].querySelector('thead th[colspan]').textContent).toBe(name);
  });
});

describe('BUG-STALE-TOOLS: emptying the DOPE card', () => {
  const { renderDopeCard } = require('../app/tools.js');

  test('renderDopeCard without a table does nothing', () => {
    document.body.innerHTML = '';
    expect(() => renderDopeCard(null, {}, 'metric')).not.toThrow();
  });

  test.each([[null], [[]]])('renderDopeCard(%p) empties the table and the click note', results => {
    document.body.innerHTML = '<table id="dopeTable"><tbody><tr><td>old</td></tr></tbody></table>'
      + '<div id="dopeClickNote">old clicks</div>';
    renderDopeCard(results, {}, 'metric');
    expect(document.getElementById('dopeTable').textContent).toBe('');
    expect(document.getElementById('dopeClickNote').textContent).toBe('');
  });

  test('renderDopeCard(null) works without a click note', () => {
    document.body.innerHTML = '<table id="dopeTable"><tbody><tr><td>old</td></tr></tbody></table>';
    renderDopeCard(null, {}, 'metric');
    expect(document.getElementById('dopeTable').textContent).toBe('');
  });
});

// ── Merged from mv-sens.test.js ───────────────────────────────────────────────

describe('mv-sens', () => {
  const {
    effectiveMV, validateMvSens, applyMvSensitivity, showMvSensError,
    MV_REF_TEMP_C, MV_SENS_LIMITS,
  } = require('../app/mv-sens.js');
  const { toDisplay, fromDisplay, unitLabel } = require('../app/units.js');
  const { PREF_KEYS, PREF_DEFAULTS, DOM_ID_FOR_PREF, savePrefs, loadPrefs } = require('../app/prefs.js');
  const { saveProfile, loadProfiles, isValidProfile } = require('../app/profiles.js');
  const { encodeState, decodeState } = require('../app/url-state.js');

  describe('effectiveMV', () => {
    test('positive sensitivity: hotter than reference raises MV', () => {
      expect(effectiveMV(800, 1, 25)).toBe(810);
    });
    test('positive sensitivity: colder lowers MV', () => {
      expect(effectiveMV(800, 1, -5)).toBe(780);
    });
    test('negative sensitivity inverts the effect', () => {
      expect(effectiveMV(800, -0.5, 35)).toBe(790);
    });
    test('zero sensitivity returns nominal at any temperature', () => {
      expect(effectiveMV(800, 0, -40)).toBe(800);
      expect(effectiveMV(800, 0, 60)).toBe(800);
    });
    test('at the reference temperature MV is unchanged', () => {
      expect(effectiveMV(800, 2.5, MV_REF_TEMP_C)).toBe(800);
    });
    test('custom reference temperature', () => {
      expect(effectiveMV(800, 1, 20, 20)).toBe(800);
      expect(effectiveMV(800, 1, 30, 20)).toBe(810);
    });
    test('boundary temperatures', () => {
      expect(effectiveMV(800, 1, -50)).toBe(735);
      expect(effectiveMV(800, 1, 60)).toBe(845);
    });
  });

  describe('validateMvSens', () => {
    test('empty / null / whitespace means zero', () => {
      expect(validateMvSens('')).toEqual({ ok: true, value: 0 });
      expect(validateMvSens(null)).toEqual({ ok: true, value: 0 });
      expect(validateMvSens(undefined, 'imperial')).toEqual({ ok: true, value: 0 });
      expect(validateMvSens('   ')).toEqual({ ok: true, value: 0 });
    });
    test('accepts values inside and on the metric limit', () => {
      expect(validateMvSens('0.5', 'metric')).toEqual({ ok: true, value: 0.5 });
      expect(validateMvSens('5.5', 'metric').ok).toBe(true);
      expect(validateMvSens('-5.5', 'metric').ok).toBe(true);
    });
    test('rejects values beyond the metric limit', () => {
      const r = validateMvSens('5.51', 'metric');
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/m\/s\/°C/);
      expect(validateMvSens('-5.51').ok).toBe(false);
    });
    test('imperial limit is ±10.025 fps/°F', () => {
      expect(validateMvSens('10', 'imperial').ok).toBe(true);
      expect(validateMvSens('-10', 'imperial').ok).toBe(true);
      const r = validateMvSens('10.1', 'imperial');
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/fps\/°F/);
      expect(MV_SENS_LIMITS).toEqual({ metric: 5.5, imperial: 10.025 });
    });
    test('rejects non-numeric and non-finite input', () => {
      expect(validateMvSens('abc').ok).toBe(false);
      expect(validateMvSens('Infinity').ok).toBe(false);
      expect(validateMvSens('NaN').ok).toBe(false);
    });
    test('unknown unit system falls back to metric', () => {
      expect(validateMvSens('5.6', 'bogus').ok).toBe(false);
    });
  });

  describe('applyMvSensitivity', () => {
    const bullet = { id: 'x', muzzleVelocityMps: 800 };
    test('returns the same object when sensitivity is zero or absent', () => {
      expect(applyMvSensitivity(bullet, 0, 30)).toBe(bullet);
      expect(applyMvSensitivity(bullet, undefined, 30)).toBe(bullet);
    });
    test('returns a copy with effective and nominal MV; original untouched', () => {
      const out = applyMvSensitivity(bullet, 1, 25);
      expect(out).not.toBe(bullet);
      expect(out.muzzleVelocityMps).toBe(810);
      expect(out.nominalMuzzleVelocityMps).toBe(800);
      expect(bullet.muzzleVelocityMps).toBe(800);
    });
  });

  describe('showMvSensError', () => {
    beforeEach(() => {
      document.body.innerHTML = '<input id="mvSens"><small id="mvSens-error"></small>';
    });
    test('sets message and aria-invalid, then clears', () => {
      expect(showMvSensError('bad')).toBe(true);
      expect(document.getElementById('mvSens-error').textContent).toBe('bad');
      expect(document.getElementById('mvSens').getAttribute('aria-invalid')).toBe('true');
      expect(showMvSensError('')).toBe(false);
      expect(document.getElementById('mvSens-error').textContent).toBe('');
      expect(document.getElementById('mvSens').hasAttribute('aria-invalid')).toBe(false);
    });
    test('tolerates missing elements', () => {
      document.body.innerHTML = '';
      expect(showMvSensError('x')).toBe(true);
      expect(showMvSensError(undefined)).toBe(false);
    });
  });

  describe('unit conversion', () => {
    test('labels', () => {
      expect(unitLabel('mvSens', 'metric')).toBe('m/s/°C');
      expect(unitLabel('mvSens', 'imperial')).toBe('fps/°F');
    });
    test('1 fps/°F ≈ 0.5486 m/s/°C and round-trips', () => {
      expect(fromDisplay('mvSens', 1, 'imperial')).toBeCloseTo(0.5486, 4);
      expect(toDisplay('mvSens', 0.5486, 'imperial')).toBe(1);
      expect(toDisplay('mvSens', fromDisplay('mvSens', 2.5, 'imperial'), 'imperial')).toBe(2.5);
    });
    test('metric is passthrough', () => {
      expect(toDisplay('mvSens', 0.7, 'metric')).toBe(0.7);
    });
  });

  describe('preferences', () => {
    beforeEach(() => {
      localStorage.clear();
      document.body.innerHTML = '<input id="mvSens" value="0">';
    });
    test('key, default and DOM id', () => {
      expect(PREF_KEYS.mvSens).toBe('bv_mvSens');
      expect(PREF_DEFAULTS.mvSens).toBe(0);
      expect(DOM_ID_FOR_PREF.mvSens).toBe('mvSens');
    });
    test('loadPrefs returns numeric default when absent', () => {
      expect(loadPrefs().mvSens).toBe(0);
    });
    test('metric round-trip', () => {
      document.getElementById('mvSens').value = '1.25';
      savePrefs(new Set(), null, 'metric');
      expect(localStorage.getItem('bv_mvSens')).toBe('1.25');
      expect(loadPrefs().mvSens).toBe(1.25);
    });
    test('imperial entry is stored as canonical metric', () => {
      document.getElementById('mvSens').value = '2';
      savePrefs(new Set(), null, 'imperial');
      expect(Number(localStorage.getItem('bv_mvSens'))).toBeCloseTo(1.0973, 4);
    });
  });

  describe('profile round-trip', () => {
    const base = {
      bulletIds: ['a'], dragModel: 'G1', zero: 100, maxRange: 1000, wind: 0, windDir: 90,
      altitude: 0, temp: 15, step: 25, sightHeight: 38.1, angle: 0,
    };
    beforeEach(() => localStorage.clear());
    test('mvSens is saved and reloaded', () => {
      expect(saveProfile('hot', { ...base, mvSens: 0.75 }).ok).toBe(true);
      expect(loadProfiles()[0].params.mvSens).toBe(0.75);
    });
    test('absent mvSens remains absent (old profiles still valid)', () => {
      expect(saveProfile('old', base).ok).toBe(true);
      expect(loadProfiles()[0].params.mvSens).toBeUndefined();
    });
    test('out-of-range mvSens is rejected', () => {
      expect(saveProfile('bad', { ...base, mvSens: 7 }).ok).toBe(false);
      expect(isValidProfile({ name: 'x', params: { ...base, mvSens: 'a' } })).toBe(false);
    });
  });

  describe('share URL param', () => {
    const state = {
      bulletIds: ['a'], zero: 100, maxRange: 1000, wind: 0, windDir: 90, altitude: 0,
      temp: 15, step: 25, sightHeight: 38.1, angle: 0, dragModel: 'G1',
    };
    test('encoded when present, omitted when absent', () => {
      expect(new URLSearchParams(encodeState({ ...state, mvSens: 0.549 })).get('mvSens')).toBe('0.549');
      expect(new URLSearchParams(encodeState(state)).has('mvSens')).toBe(false);
    });
    test('decode round-trip incl. negative', () => {
      expect(decodeState('?mvSens=-1.5').params.mvSens).toBe(-1.5);
      expect(decodeState('?mvSens=0.549').params.mvSens).toBe(0.549);
    });
    test('out-of-range or malformed values are dropped', () => {
      expect(decodeState('?mvSens=99').params.mvSens).toBeUndefined();
      expect(decodeState('?mvSens=abc').params.mvSens).toBeUndefined();
    });
  });
});

// ── Merged from mv-truing.test.js ─────────────────────────────────────────────

describe('mv-truing', () => {
  const {
    validateTruingInput, truedBulletName, truedBulletFields,
    initMvTruing, setToolsUnitSystem: setToolsUnit,
  } = require('../app/tools.js');

  describe('validateTruingInput', () => {
    test('accepts metric cm', () => {
      expect(validateTruingInput('300', '45', 'cm', 'metric')).toEqual({ ok: true, rangeM: 300, dropCm: 45 });
    });
    test('converts MOA to cm', () => {
      const r = validateTruingInput('100', '1', 'moa', 'metric');
      expect(r.ok).toBe(true);
      expect(r.dropCm).toBeCloseTo(2.909, 2);
    });
    test('converts imperial yards and inches', () => {
      const r = validateTruingInput('100', '10', 'cm', 'imperial');
      expect(r.rangeM).toBeCloseTo(91.44, 2);
      expect(r.dropCm).toBeCloseTo(25.4, 1);
    });
    test('rejects missing, zero, negative, non-finite or oversize range', () => {
      for (const bad of ['', null, '0', '-5', 'abc', 'Infinity']) {
        expect(validateTruingInput(bad, '10', 'cm').ok).toBe(false);
      }
      expect(validateTruingInput('5001', '10', 'cm').error).toMatch(/at most/);
    });
    test('rejects missing / non-finite drop; allows zero and negative', () => {
      for (const bad of ['', null, 'x', 'NaN']) {
        expect(validateTruingInput('100', bad, 'cm').ok).toBe(false);
      }
      expect(validateTruingInput('100', '0', 'cm').ok).toBe(true);
      expect(validateTruingInput('100', '-3', 'cm').dropCm).toBe(-3);
    });
  });

  describe('trued bullet naming and fields', () => {
    test('appends (trued) and does not stack suffixes', () => {
      expect(truedBulletName('Foo')).toBe('Foo (trued)');
      expect(truedBulletName('Foo (trued)')).toBe('Foo (trued)');
    });
    test('truncates long names to fit 64 chars', () => {
      const n = truedBulletName('x'.repeat(100));
      expect(n.length).toBe(64);
      expect(n.endsWith(' (trued)')).toBe(true);
    });
    test('fields convert to custom-bullet form units', () => {
      const f = truedBulletFields({
        name: 'Base', shortName: 'B', bulletWeightGrams: 10.89, ballisticCoefficient: 0.475,
        ballisticCoefficientG7: 0.24, bulletDiameterMm: 7.82, muzzleVelocityMps: 807,
      }, 800);
      expect(f).toEqual({
        name: 'Base (trued)', shortName: 'B*', bulletWeightGrains: '168.06', ballisticCoefficientG1: '0.475',
        ballisticCoefficientG7: '0.24', ballisticCoefficientG5: '', bulletDiameterInches: '0.308', muzzleVelocityFps: '2624.7',
      });
    });
    test('missing short name / G7 BC fall back; long short names are clipped', () => {
      const f = truedBulletFields({
        name: 'A very long bullet name', bulletWeightGrams: 5, ballisticCoefficient: 0.3,
        ballisticCoefficientG7: null, bulletDiameterMm: 6, muzzleVelocityMps: 900,
      }, 900);
      expect(f.ballisticCoefficientG7).toBe('');
      expect(f.shortName).toBe('A very long bul*');
      expect(f.shortName.length).toBeLessThanOrEqual(16 + 1);
    });

    test('non-null G5 BC is converted to string', () => {
      const f = truedBulletFields({
        name: 'Base', shortName: 'B', bulletWeightGrams: 10.89, ballisticCoefficient: 0.475,
        ballisticCoefficientG7: null, ballisticCoefficientG5: 0.21, bulletDiameterMm: 7.82, muzzleVelocityMps: 807,
      }, 800);
      expect(f.ballisticCoefficientG5).toBe('0.21');
    });
  });

  describe('initMvTruing UI', () => {
    const bullet = { id: 'b', name: 'Base', muzzleVelocityMps: 800 };
    const req = { maxRangeMeters: 1000, stepMeters: 25 };
    let deps;
    const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
    const fill = (range, drop, unit = 'cm') => {
      document.getElementById('truingRange').value = range;
      document.getElementById('truingDrop').value = drop;
      document.getElementById('truingDropUnit').value = unit;
    };

    beforeEach(() => {
      document.body.innerHTML = `
        <section id="mvTruingCard">
          <input id="truingRange"><input id="truingDrop">
          <select id="truingDropUnit"><option value="cm">cm</option><option value="moa">MOA</option></select>
          <button id="truingCalc"></button><small id="truingError"></small>
          <div id="truingResult" style="display:none"><span id="truingMV"></span><span id="truingDelta"></span>
            <button id="truingApply"></button><span id="truingApplyMsg"></span></div>
        </section>`;
      setToolsUnit('metric');
      deps = {
        getContext: jest.fn(() => ({ bullet, baseBullet: bullet, req })),
        solveTruedMV: jest.fn(({ observedDropCm }) => Promise.resolve(1000 - observedDropCm * 10)),
        saveTrued: jest.fn(() => ({ ok: true, name: 'Base (trued)' })),
      };
      initMvTruing(deps);
    });

    test('validation errors are shown and nothing is computed', async () => {
      fill('', '10');
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toMatch(/range/i);
      expect(deps.getContext).not.toHaveBeenCalled();
    });

    test('no simulation context shows guidance', async () => {
      deps.getContext.mockReturnValue(null);
      fill('300', '20');
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toMatch(/run a simulation/i);
    });

    test('sets disabled and aria-busy while solving and restores on completion', async () => {
      let resolveSolve;
      deps.solveTruedMV.mockReturnValueOnce(new Promise(r => { resolveSolve = r; }));
      const calcBtn = document.getElementById('truingCalc');
      fill('300', '25');
      calcBtn.click();
      expect(calcBtn.disabled).toBe(true);
      expect(calcBtn.getAttribute('aria-busy')).toBe('true');
      resolveSolve(750);
      await flush();
      expect(calcBtn.disabled).toBe(false);
      expect(calcBtn.hasAttribute('aria-busy')).toBe(false);
    });

    test('worker rejection shows error message or falls back when message is empty', async () => {
      deps.solveTruedMV.mockRejectedValueOnce(new Error('worker nope'));
      fill('300', '20');
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toBe('worker nope');

      deps.solveTruedMV.mockRejectedValueOnce(null);
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toMatch(/physics engine/i);
    });

    test('solves, shows MV and delta, then applies to bullet', async () => {
      fill('300', '25'); // 25 cm drop -> mv 750
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toBe('');
      expect(document.getElementById('truingResult').style.display).toBe('');
      expect(Math.abs(parseFloat(document.getElementById('truingMV').textContent) - 750)).toBeLessThan(1);
      expect(document.getElementById('truingMV').textContent).toMatch(/ m\/s$/);
      expect(document.getElementById('truingDelta').textContent).toMatch(/^-50(\.\d)? m\/s vs nominal$|^-49\.\d m\/s vs nominal$/);
      document.getElementById('truingApply').click();
      expect(deps.saveTrued).toHaveBeenCalledWith(bullet, expect.closeTo(750, 0));
      expect(document.getElementById('truingApplyMsg').textContent).toContain('Base (trued)');
    });

    test('positive delta gets a plus sign; imperial uses fps', async () => {
      setToolsUnit('imperial');
      fill('328.084', '3.937'); // 300 m, 10 cm -> mv 900
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingMV').textContent).toMatch(/fps$/);
      expect(document.getElementById('truingDelta').textContent).toMatch(/^\+\d/);
    });

    test('unbracketed drop returning null shows an error and hides the result', async () => {
      deps.solveTruedMV.mockResolvedValueOnce(null);
      fill('300', '-5000');
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toMatch(/No muzzle velocity/);
      expect(document.getElementById('truingResult').style.display).toBe('none');
    });

    test('apply failure shows the message; apply without a result is a no-op', async () => {
      document.getElementById('truingApply').click();
      expect(deps.saveTrued).not.toHaveBeenCalled();
      fill('300', '25');
      document.getElementById('truingCalc').click();
      await flush();
      deps.saveTrued.mockReturnValue({ ok: false, message: 'nope' });
      document.getElementById('truingApply').click();
      expect(document.getElementById('truingApplyMsg').textContent).toBe('nope');
      deps.saveTrued.mockReturnValue({ ok: false });
      document.getElementById('truingApply').click();
      expect(document.getElementById('truingApplyMsg').textContent).toBe('Could not save bullet.');
    });

    test('solved MV above 5000 fps is rejected with an out-of-range error', async () => {
      fill('300', '-55'); // 1550 m/s > 1524 m/s (5000 fps)
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingError').textContent).toMatch(/out of range/i);
      expect(document.getElementById('truingResult').style.display).toBe('none');
    });

    test('a new calculation clears a previous result', async () => {
      fill('300', '25');
      document.getElementById('truingCalc').click();
      await flush();
      fill('', '25');
      document.getElementById('truingCalc').click();
      await flush();
      expect(document.getElementById('truingResult').style.display).toBe('none');
      document.getElementById('truingApply').click();
      expect(deps.saveTrued).not.toHaveBeenCalled();
    });
  });
});

// ── Merged from mach.test.js ──────────────────────────────────────────────────

describe('mach', () => {
  const {
    speedOfSound, findMachCrossing, resultSpeedOfSound,
    formatMach, machRangeText, TRANSONIC_MACH, SUBSONIC_MACH,
  } = require('../app/mach.js');
  const { renderStatCards } = require('../app/charts.js');
  const { exportCSV, exportJSON, exportMarkdown } = require('../app/io.js');
  const { renderTable } = require('../app/table.js');
  const { computeAdjustments, escapeHtml } = require('../app/prefs.js');

  const mkResult = (velocities, temp = 15, step = 100) => ({
    bullet: { id: 'b', name: 'B', muzzleVelocityMps: velocities[0], muzzleEnergyJoules: 1, bulletWeightGrams: 10, ballisticCoefficient: 0.4 },
    request: temp === undefined ? undefined : { temperatureC: temp },
    supersonicLimitMeters: 0, maxOrdinateCm: 0, maxOrdinateRangeMeters: 0,
    points: velocities.map((v, i) => ({
      rangeMeters: i * step, dropCm: -i, velocityMps: v, energyJoules: 100, windDriftCm: 0, timeOfFlightSec: i * 0.1,
    })),
  });

  describe('speedOfSound', () => {
    test('0 °C', () => expect(speedOfSound(0)).toBeCloseTo(331.3, 5));
    test('15 °C', () => expect(speedOfSound(15)).toBeCloseTo(340.3, 0));
    test('20 °C', () => expect(speedOfSound(20)).toBeCloseTo(343.2, 0));
  });

  describe('findMachCrossing', () => {
    const sos = 340;
    test('interpolates a normal crossing', () => {
      // Mach 1.0 -> 340. 440 @ 0, 240 @ 100 => crossing at 50 m
      expect(findMachCrossing([{ range: 0, velocity: 440 }, { range: 100, velocity: 240 }], 1, sos)).toBeCloseTo(50, 6);
    });
    test('already subsonic at row 0 returns null', () => {
      expect(findMachCrossing([{ range: 0, velocity: 300 }, { range: 100, velocity: 250 }], 1, sos)).toBeNull();
    });
    test('never subsonic returns null', () => {
      expect(findMachCrossing([{ range: 0, velocity: 900 }, { range: 100, velocity: 800 }], 1, sos)).toBeNull();
    });
    test('exact step boundary returns that row range', () => {
      expect(findMachCrossing([{ range: 0, velocity: 500 }, { range: 100, velocity: 340 }, { range: 200, velocity: 300 }], 1, sos)).toBe(100);
    });
    test('single row returns null', () => {
      expect(findMachCrossing([{ range: 0, velocity: 900 }], 1, sos)).toBeNull();
      expect(findMachCrossing([], 1, sos)).toBeNull();
    });
    test('Mach 1.2 threshold', () => {
      expect(findMachCrossing([{ range: 0, velocity: 508 }, { range: 100, velocity: 308 }], 1.2, sos)).toBeCloseTo(50, 6);
    });
  });

  describe('resultSpeedOfSound / formatMach', () => {
    test('uses request temperature, defaults to 15 °C', () => {
      expect(resultSpeedOfSound(mkResult([800], 0))).toBeCloseTo(331.3, 5);
      expect(resultSpeedOfSound(mkResult([800], undefined))).toBeCloseTo(speedOfSound(15), 6);
      expect(resultSpeedOfSound({ request: {} })).toBeCloseTo(speedOfSound(15), 6);
      expect(resultSpeedOfSound(undefined)).toBeCloseTo(speedOfSound(15), 6);
    });
    test('IO-IMPORT-TEMP: an imported result uses its top-level temperature, 0 °C included', () => {
      expect(resultSpeedOfSound({ temperatureC: 0 })).toBeCloseTo(331.3, 5);
      expect(resultSpeedOfSound({ temperatureC: 38 })).toBeCloseTo(speedOfSound(38), 6);
      expect(resultSpeedOfSound({ request: { temperatureC: 10 }, temperatureC: 38 })).toBeCloseTo(speedOfSound(10), 6);
      expect(resultSpeedOfSound({ temperatureC: '38' })).toBeCloseTo(speedOfSound(15), 6);
    });
    test('formatMach gives two decimals', () => {
      expect(formatMach(340, 340)).toBe('1.00');
      expect(formatMach(510, 340)).toBe('1.50');
    });
  });

  describe('machRangeText', () => {
    test('crossing in metric and imperial', () => {
      const r = mkResult([600, 500, 400, 300, 200]); // sos ≈ 340.3
      // sos ≈ 340.3: 400 -> 300 between 200 m and 300 m, crossing ≈ 260 m
      expect(machRangeText(r, SUBSONIC_MACH, 'metric')).toBe('260 m');
      expect(machRangeText(r, TRANSONIC_MACH, 'imperial')).toMatch(/yd$/);
    });
    test('beyond max range', () => {
      expect(machRangeText(mkResult([900, 800]), 1)).toBe('Beyond max range');
    });
    test('already below at muzzle', () => {
      expect(machRangeText(mkResult([300, 250]), 1)).toBe('At muzzle');
    });
    test('empty points are beyond range', () => {
      expect(machRangeText({ request: {}, points: [] }, 1)).toBe('Beyond max range');
    });
  });

  describe('stat cards, table, exports include Mach', () => {
    const results = [mkResult([600, 500, 400, 300])];
    test('stat card shows transonic and subsonic', () => {
      const wrap = document.createElement('div');
      renderStatCards(results, wrap);
      expect(wrap.textContent).toMatch(/transonic \(Mach 1\.2, ambient\)/);
      expect(wrap.textContent).toMatch(/subsonic \(Mach 1\.0, ambient\)/);
      expect(wrap.textContent).toMatch(/\d+ m\s+subsonic/);
    });
    test('table row has Mach cell', () => {
      document.body.innerHTML = '<table id="dataTable"><thead><tr></tr></thead><tbody id="tableBody"></tbody></table>';
      renderTable(results, 'metric');
      expect(document.getElementById('tableBody').textContent).toContain('1.76'); // 600/340.3
    });
    describe('exports', () => {
      let blobs;
      beforeEach(() => {
        blobs = [];
        global.URL.createObjectURL = jest.fn(b => { blobs.push(b); return 'blob:x'; });
        global.URL.revokeObjectURL = jest.fn();
        HTMLAnchorElement.prototype.click = jest.fn();
      });
      const text = b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsText(b); });
      test('CSV', async () => {
        exportCSV(results, computeAdjustments, 'metric');
        const t = await text(blobs[0]);
        expect(t.split('\n')[0]).toMatch(/,Mach$/);
        expect(t.split('\n')[1]).toMatch(/,1\.76$/);
      });
      test('Markdown', async () => {
        exportMarkdown(results, { computeAdjustments, escapeHtml });
        const t = await text(blobs[0]);
        expect(t).toContain('| Mach |');
        expect(t).toMatch(/\| 1\.76 \|/);
      });
      test('JSON', async () => {
        exportJSON(results);
        const parsed = JSON.parse(await text(blobs[0]));
        expect(parsed[0].points[0].mach).toBe(1.76);
        expect(results[0].points[0].mach).toBeUndefined();
      });
    });
  });
});
