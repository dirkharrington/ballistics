const {
  validateTruingInput, truedBulletName, truedBulletFields,
  initMvTruing, setToolsUnitSystem,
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
    setToolsUnitSystem('metric');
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
    setToolsUnitSystem('imperial');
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
