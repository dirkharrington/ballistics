'use strict';

const { readFileSync } = require('fs');
const { resolve } = require('path');
const {
  initEffectiveRangeTool, renderEffectiveRangeTool, setToolsUnitSystem, _retainedEffectiveRangeSamples,
} = require('../app/tools.js');
const { fineRequest } = require('../app/effective-range.js');
const { simulate } = require('../app/physics/engine.ts');
const { packEnergySamples } = require('../app/physics/packed-points.ts');

const appFile = name => readFileSync(resolve(__dirname, '../app', name), 'utf-8');

/** The real card markup from index.html, so these tests cannot drift from the app shell. */
const CARD = new DOMParser()
  .parseFromString(appFile('index.html'), 'text/html')
  .getElementById('effRangeCard').outerHTML;

const J = ftLb => ftLb * 1.35582;
const toPoints = pairs => pairs.map(([rangeMeters, ftLb]) => ({ rangeMeters, energyJoules: J(ftLb) }));

/** Fine samples: last point at or above 2500 ft-lbf is 50 m, above 1500 ft-lbf is 150 m. */
const FINE = [[0, 3000], [50.05, 2600], [150.05, 1600], [150.3, 1400], [200.25, 1000]];

/**
 * A simulated result. Its own `points` are deliberately coarse (muzzle and max range only);
 * the stand-in worker answers with `fine`.
 */
function result({ name = 'Load A', fine = FINE, maxRange = 200 } = {}) {
  const points = toPoints([fine[0] ?? [0, 3000], fine[fine.length - 1] ?? [maxRange, 1000]]);
  return {
    bullet:  { name, fine: packEnergySamples(toPoints(fine)) },
    request: { maxRangeMeters: maxRange, stepMeters: 100 },
    points,
  };
}

/** A result as the importer produces it: no request. */
const imported = (pairs, name = 'Imported') => ({ bullet: { name }, points: toPoints(pairs) });

const $ = id => document.getElementById(id);
const output = () => $('effRangeResults').textContent;
const values = () => [...document.querySelectorAll('#effRangeResults .tool-value')].map(e => e.textContent);
const rows = () => [...document.querySelectorAll('#effRangeResults tbody tr')]
  .map(tr => [...tr.cells].map(c => c.textContent));
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

const type = value => {
  $('effRangeThreshold').value = value;
  $('effRangeThreshold').dispatchEvent(new Event('input'));
};
const choose = value => {
  $('effRangePreset').value = value;
  $('effRangePreset').dispatchEvent(new Event('change'));
};

/** Render and wait for any re-simulation to settle. */
async function render(results, unitSystem = 'metric') {
  renderEffectiveRangeTool(results, unitSystem);
  await flush();
}

let sim;
/**
 * What the card is given. Past the cap it never replies, so a card that re-simulates
 * in a loop stalls and fails its assertions instead of hanging the run.
 */
const MAX_SIMULATIONS = 20;
const boundedSim = (...args) => (sim.mock.calls.length < MAX_SIMULATIONS ? sim(...args) : new Promise(() => {}));
const abortError = () => new DOMException('Simulation aborted', 'AbortError');
/** Replies held back until the test releases them, keyed by bullet name (latest run wins). */
let held;
/** Held replies ignore cancellation, modelling a reply that is already on its way. */
function holdReplies() {
  sim.mockImplementation((bullet, _request, { signal }) => new Promise((res, rej) => {
    held[bullet.name] = { signal, resolve: () => res(bullet.fine), reject: rej };
  }));
}
/** Held replies reject when cancelled, as the worker pool does. */
function holdCancellableReplies() {
  sim.mockImplementation((bullet, _request, { signal }) => new Promise((res, rej) => {
    signal.addEventListener('abort', () => rej(abortError()));
    held[bullet.name] = { signal, resolve: () => res(bullet.fine), reject: rej };
  }));
}

let warn;

beforeEach(() => {
  document.body.innerHTML = CARD;
  held = {};
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  sim = jest.fn(bullet => Promise.resolve(bullet.fine));
  renderEffectiveRangeTool(null, 'metric');
  initEffectiveRangeTool(boundedSim);
});

afterEach(() => {
  warn.mockRestore();
});

describe('markup', () => {
  test('defaults to the Deer preset at 1500 ft-lbf with 100–5000 bounds', () => {
    const input = $('effRangeThreshold');
    expect(input.value).toBe('1500');
    expect(input.min).toBe('100');
    expect(input.max).toBe('5000');
    expect($('effRangePreset').value).toBe('deer');
  });

  test('all four presets show their energy in ft-lbf', () => {
    expect([...$('effRangePreset').options].map(o => o.textContent)).toEqual([
      'Custom',
      'Small Game (500 ft-lbf)',
      'Deer (1500 ft-lbf)',
      'Elk (2500 ft-lbf)',
      'Large Bear (3000 ft-lbf)',
    ]);
  });

  test('controls are labelled, errors are tied to the input and results are announced', () => {
    const controls = document.querySelectorAll('#effRangeCard input, #effRangeCard select');
    expect(controls).toHaveLength(2);
    for (const control of controls) {
      expect(control.labels).toHaveLength(1);
      expect(control.labels[0].textContent.trim()).not.toBe('');
    }
    const described = $('effRangeThreshold').getAttribute('aria-describedby').split(' ');
    expect(described).toEqual(['effRangeThresholdJ', 'effRangeError']);
    described.forEach(id => expect($(id)).not.toBeNull());
    expect($('effRangeError').getAttribute('role')).toBe('alert');
    expect($('effRangeResults').getAttribute('aria-live')).toBe('polite');
    expect($('effRangeCard').getAttribute('aria-labelledby')).toBe('effRangeTitle');
    expect($('effRangeTitle').textContent).toBe('EFFECTIVE RANGE');
  });

  test('there is no Calculate button', () => {
    expect(document.querySelector('#effRangeCard button')).toBeNull();
  });
});

describe('safety note contrast', () => {
  const css = appFile('ballistics.css');
  /** Custom properties declared in the first block for `selector`. */
  const tokens = selector => {
    const block = css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]]));
  };
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  test('the note is the one in the card', () => {
    expect($('effRangeSafety').textContent).toContain('Energy only.');
  });

  test.each([':root', '[data-theme="light"]'])('meets 4.5:1 on the card background (%s)', theme => {
    const colour = css.match(/#effRangeSafety\s*\{\s*color:\s*var\((--[\w-]+)\)/)[1];
    const vars = tokens(theme);
    expect(contrast(vars[colour], vars['--panel'])).toBeGreaterThanOrEqual(4.5);
  });

  test('other tool notes keep their existing colour', () => {
    expect(css).toMatch(/\.tool-note\s*\{\s*color:\s*var\(--text-dim\)/);
  });
});

test('init and unit changes are no-ops without the card', async () => {
  document.body.innerHTML = '';
  expect(() => initEffectiveRangeTool(boundedSim)).not.toThrow();
  expect(() => renderEffectiveRangeTool([result()], 'metric')).not.toThrow();
  expect(() => setToolsUnitSystem('metric')).not.toThrow();
  await flush();
  expect(document.body.innerHTML).toBe('');
  expect(sim).not.toHaveBeenCalled();
});

test.each([[null], [[]]])('results %p replace earlier output with the empty state', async empty => {
  await render([result()]);
  expect(values()[0]).toBe('150 m');
  await render(empty);
  expect(output()).toBe('Run a simulation to see effective range.');
  expect(values()).toEqual([]);
});

describe('re-simulation', () => {
  test('re-simulates the result with a fine request', async () => {
    const r = result();
    await render([r]);
    expect(sim.mock.calls).toEqual([[r.bullet, fineRequest(r.request), { signal: expect.any(AbortSignal) }]]);
  });

  test('shows "Calculating…" while pending, never a figure from the coarse points', async () => {
    holdReplies();
    await render([result()]);
    expect(values()).toEqual(['Calculating…', '—']);
    held['Load A'].resolve();
    await flush();
    expect(values()).toEqual(['150 m', '2169 J']);
  });

  test('a failed calculation says so, shows no figure and logs the reason', async () => {
    holdReplies();
    await render([result()]);
    const error = new Error('worker failed');
    held['Load A'].reject(error);
    await flush();
    expect(values()).toEqual(['Could not calculate', '—']);
    expect(warn.mock.calls).toEqual([['Effective range calculation failed:', error]]);
  });

  test('a simulator that throws is reported the same way', async () => {
    sim.mockImplementation(() => { throw new Error('boom'); });
    await render([result()]);
    expect(values()).toEqual(['Could not calculate', '—']);
  });

  test('accepts a synchronous simulator', async () => {
    sim.mockImplementation(bullet => bullet.fine);
    await render([result()]);
    expect(values()[0]).toBe('150 m');
  });

  test('a result is simulated once, and the reply does not trigger another run', async () => {
    const r = result();
    await render([r]);
    await render([r]);
    expect(sim).toHaveBeenCalledTimes(1);
    expect(values()[0]).toBe('150 m');
  });

  test('threshold edits, presets, unit changes and repeat renders reuse one simulation', async () => {
    const r = result();
    await render([r]);
    type('2');
    type('25');
    type('2500');
    expect(values()[0]).toBe('50 m');
    choose('deer');
    expect(values()[0]).toBe('150 m');
    setToolsUnitSystem('imperial');
    expect(values()[0]).toBe('164 yd');
    await render([r], 'metric');
    expect(values()[0]).toBe('150 m');
    expect(sim).toHaveBeenCalledTimes(1);
  });

  test('a repeat render while pending does not start a second simulation', async () => {
    holdReplies();
    const r = result();
    await render([r]);
    type('2500');
    await render([r], 'imperial');
    expect(sim).toHaveBeenCalledTimes(1);
  });

  test('a failed calculation is not retried on every keystroke', async () => {
    sim.mockImplementation(() => Promise.reject(new Error('worker failed')));
    await render([result()]);
    type('2500');
    await flush();
    expect(sim).toHaveBeenCalledTimes(1);
  });

  test('a new simulation result is calculated afresh and keeps the chosen threshold', async () => {
    choose('elk');
    await render([result()]);
    expect(values()[0]).toBe('50 m');
    await render([result({ fine: [[0, 3000], [120.05, 2600], [120.3, 2400]] })]);
    expect(values()[0]).toBe('120 m');
    expect(sim).toHaveBeenCalledTimes(2);
  });

  test('is not asked for anything while the threshold is invalid', async () => {
    type('99');
    await render([result()]);
    expect(sim).not.toHaveBeenCalled();
  });
});

describe('retention', () => {
  test('keeps only the packed samples the worker returned', async () => {
    const r = result();
    await render([r]);
    expect(_retainedEffectiveRangeSamples()).toHaveLength(1);
    expect(_retainedEffectiveRangeSamples()[0]).toBe(r.bullet.fine);
    expect(r.bullet.fine).toBeInstanceOf(Float64Array);
  });

  test('does not grow across successive result sets', async () => {
    for (let run = 0; run < 8; run++) {
      await render([result({ name: 'A' }), result({ name: 'B' })]);
      expect(_retainedEffectiveRangeSamples()).toHaveLength(2);
    }
    expect(sim).toHaveBeenCalledTimes(16);
  });

  test('a result that stays on the card is kept, and one that returns is calculated again', async () => {
    const [a, b, c] = ['A', 'B', 'C'].map(name => result({ name }));
    await render([a, b]);
    await render([b, c]);
    expect(sim).toHaveBeenCalledTimes(3);
    expect(_retainedEffectiveRangeSamples()).toHaveLength(2);
    await render([a]);
    expect(sim).toHaveBeenCalledTimes(4);
    expect(_retainedEffectiveRangeSamples()).toHaveLength(1);
  });

  test.each([[null], [[]]])('clearing the card with %p releases everything', async empty => {
    await render([result()]);
    await render(empty);
    expect(_retainedEffectiveRangeSamples()).toEqual([]);
  });
});

describe('cancellation', () => {
  beforeEach(holdCancellableReplies);

  test('superseded runs are cancelled, current ones are not', async () => {
    await render([result({ name: 'Old' })]);
    expect(held.Old.signal.aborted).toBe(false);
    await render([result({ name: 'New' })]);
    expect(held.Old.signal.aborted).toBe(true);
    expect(held.New.signal.aborted).toBe(false);
    await render(null);
    expect(held.New.signal.aborted).toBe(true);
  });

  test('threshold, preset, unit changes and repeat renders cancel nothing', async () => {
    const r = result();
    await render([r]);
    type('2500');
    choose('deer');
    await render([r], 'imperial');
    expect(held['Load A'].signal.aborted).toBe(false);
    expect(sim).toHaveBeenCalledTimes(1);
  });

  test('a cancelled run is not reported as a failure', async () => {
    await render([result({ name: 'Old' })]);
    await render([result({ name: 'New' })]);
    held.New.resolve();
    await flush();
    expect(values()[0]).toBe('150 m');
    expect(warn).not.toHaveBeenCalled();
  });

  test('a late cancellation cannot discard the run that replaced it', async () => {
    const r = result();
    renderEffectiveRangeTool([r], 'metric');
    renderEffectiveRangeTool(null, 'metric');
    renderEffectiveRangeTool([r], 'metric');
    await flush();
    held['Load A'].resolve();
    await flush();
    expect(values()[0]).toBe('150 m');
    expect(sim).toHaveBeenCalledTimes(2);
  });

  describe('by the worker pool while the result is still wanted', () => {
    /** The first run is torn down, as on page hide; later runs answer. */
    beforeEach(() => {
      sim.mockImplementation(bullet => Promise.resolve(bullet.fine));
      sim.mockImplementationOnce(() => Promise.reject(abortError()));
    });

    test('stays pending, is not logged and does not retry by itself', async () => {
      await render([result()]);
      await flush();
      expect(values()).toEqual(['Calculating…', '—']);
      expect(sim).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
    });

    test('is retried by the next paint', async () => {
      await render([result()]);
      type('1500');
      await flush();
      expect(values()[0]).toBe('150 m');
      expect(sim).toHaveBeenCalledTimes(2);
    });

    test('is retried when the page is shown again', async () => {
      await render([result()]);
      window.dispatchEvent(new Event('pageshow'));
      await flush();
      expect(values()[0]).toBe('150 m');
      expect(sim).toHaveBeenCalledTimes(2);
    });
  });
});

describe('replies that arrive after something changed', () => {
  beforeEach(holdReplies);

  test('a reply for superseded results does not repaint the card', async () => {
    await render([result({ name: 'Old', fine: [[0, 3000], [90.05, 1600], [90.3, 1400]] })]);
    await render([result({ name: 'New' })]);
    held.New.resolve();
    await flush();
    const shown = document.querySelector('#effRangeResults .tool-value');
    held.Old.resolve();
    await flush();
    expect(values()[0]).toBe('150 m');
    expect(document.querySelector('#effRangeResults .tool-value')).toBe(shown);
  });

  test('an old reply cannot fill in for a newer result that is still pending', async () => {
    await render([result({ name: 'Old' })]);
    await render([result({ name: 'New' })]);
    held.Old.resolve();
    await flush();
    expect(values()).toEqual(['Calculating…', '—']);
  });

  test.each([
    ['threshold', () => type('2500'), '50 m'],
    ['preset', () => choose('elk'), '50 m'],
    ['unit system', () => setToolsUnitSystem('imperial'), '164 yd'],
  ])('a %s change mid-calculation applies to the reply', async (_label, change, expected) => {
    await render([result()]);
    change();
    expect(values()[0]).toBe('Calculating…');
    held['Load A'].resolve();
    await flush();
    expect(values()[0]).toBe(expected);
  });

  test('clearing the results mid-calculation keeps the card empty', async () => {
    await render([result()]);
    await render(null);
    held['Load A'].resolve();
    await flush();
    expect(output()).toBe('Run a simulation to see effective range.');
  });

  test('an invalid threshold mid-calculation shows only the error', async () => {
    await render([result()]);
    type('99');
    held['Load A'].resolve();
    await flush();
    expect(output()).toBe('');
    expect($('effRangeError').textContent).not.toBe('');
  });

  test('bullets fill in one at a time, each with its own answer', async () => {
    await render([
      result({ name: 'A' }),
      result({ name: 'B', fine: [[0, 3000], [90.05, 1600], [90.3, 1400]] }),
    ]);
    held.B.resolve();
    await flush();
    expect(rows()).toEqual([['A', 'Calculating…', '—'], ['B', '90 m', '2169 J']]);
    held.A.resolve();
    await flush();
    expect(rows().map(row => row[1])).toEqual(['150 m', '90 m']);
  });
});

describe('results', () => {
  test('one bullet: range and energy in metric, with the threshold in J', async () => {
    await render([result()]);
    expect(values()).toEqual(['150 m', '2169 J']);
    expect($('effRangeThresholdJ').textContent).toBe('Threshold: 2033 J');
    expect($('effRangeThreshold').getAttribute('aria-invalid')).toBe('false');
    expect(document.querySelector('#effRangeResults table')).toBeNull();
  });

  test('imperial: yards and ft·lb, threshold still in ft-lbf and no joule hint', async () => {
    await render([result()]);
    await render([result()], 'imperial');
    expect(values()).toEqual(['164 yd', '1599 ft·lb']);
    expect($('effRangeThreshold').value).toBe('1500');
    expect($('effRangeThresholdJ').textContent).toBe('');
  });

  test('defaults to metric when no unit system is passed', async () => {
    setToolsUnitSystem('imperial');
    renderEffectiveRangeTool([result()]);
    await flush();
    expect(values()[0]).toBe('150 m');
  });

  test('range is rounded down, never up', async () => {
    await render([result({ fine: [[0, 1600], [50.05, 1550], [50.3, 1400]] })], 'imperial');
    expect(values()[0]).toBe('54 yd'); // 50 m = 54.68 yd
  });

  test('range allows for the engine rounding the sample up', async () => {
    await render([result({ fine: [[0, 3000], [150, 1600], [150.3, 1400]] })]);
    expect(values()[0]).toBe('149 m');
  });

  test('the joule hint follows the unit system before any simulation', () => {
    setToolsUnitSystem('metric');
    expect($('effRangeThresholdJ').textContent).toBe('Threshold: 2033 J');
    setToolsUnitSystem('imperial');
    expect($('effRangeThresholdJ').textContent).toBe('');
  });

  test('below the threshold at the muzzle', async () => {
    await render([result({ fine: [[0, 1000], [100, 800]] })], 'imperial');
    expect(values()).toEqual(['Below threshold at muzzle', '999 ft·lb']);
  });

  test('never crossing: "> max range" with its unit, capped at the requested max range', async () => {
    const long = result({ fine: [[0, 3000], [999.75, 1700], [1000.25, 1699], [1002, 1690]], maxRange: 1000 });
    await render([long]);
    expect(values()[0]).toBe('> 1000 m');
    setToolsUnitSystem('imperial');
    expect(values()[0]).toBe('> 1093 yd');
  });

  test('a yard max range survives the metric round trip', async () => {
    await render([result({ fine: [[0, 3000], [915.6, 1700]], maxRange: 915.31 })], 'imperial');
    expect(values()[0]).toBe('> 1001 yd');
  });

  test('data stopping short of max range shows "> last point"', async () => {
    await render([result({ fine: [[0, 3000], [800.25, 1700]], maxRange: 1000 })]);
    expect(values()).toEqual(['> 800 m', '2304 J']);
  });

  test('empty re-simulated data shows "No data"', async () => {
    await render([result({ fine: [] })]);
    expect(values()).toEqual(['No data', '—']);
  });

  test('bullet names are rendered as text, never markup', async () => {
    const name = '<img src=x onerror=alert(1)>';
    await render([result({ name }), result()]);
    expect(rows()[0][0]).toBe(name);
    expect(document.querySelector('#effRangeResults img')).toBeNull();
  });

  test('several bullets: one table row each and no single-bullet summary', async () => {
    await render([
      result({ name: 'Crosses' }),
      result({ name: 'Weak', fine: [[0, 1000], [100, 800]] }),
      result({ name: 'Strong', fine: [[0, 4000], [202, 3000]] }),
      imported([[0, 3000], [100, 2000], [200, 1000]]),
      { bullet: { name: 'Broken' }, points: [] },
    ]);
    expect([...document.querySelectorAll('#effRangeResults thead th')].map(th => th.textContent))
      .toEqual(['Bullet', 'Range', 'Energy']);
    expect(rows()).toEqual([
      ['Crosses', '150 m', '2169 J'],
      ['Weak', 'Below threshold at muzzle', '1355 J'],
      ['Strong', '> 200 m', '4067 J'],
      ['Imported', '≥ 100 m', '2711 J'],
      ['Broken', 'No data', '—'],
    ]);
    expect(values()).toEqual([]);

    await render([result()]);
    expect(document.querySelector('#effRangeResults table')).toBeNull();
    expect(values()).toHaveLength(2);
  });
});

describe('results that cannot be re-simulated', () => {
  const points = [[0, 3000], [100, 2000], [200, 1000]];

  test('show "≥" the last stored point at or above the threshold, without simulating', async () => {
    await render([imported(points)]);
    expect(values()).toEqual(['≥ 100 m', '2711 J']);
    setToolsUnitSystem('imperial');
    expect(values()).toEqual(['≥ 109 yd', '2000 ft·lb']);
    expect(sim).not.toHaveBeenCalled();
  });

  test('show "≥" the last point when the data never cross', async () => {
    await render([imported([[0, 3000], [900, 1700]])]);
    expect(values()[0]).toBe('≥ 900 m');
  });

  test('still report a load that starts below the threshold', async () => {
    await render([imported([[0, 1000], [100, 800]])]);
    expect(values()[0]).toBe('Below threshold at muzzle');
  });

  test.each([
    ['empty', []],
    ['missing energyJoules', [{ rangeMeters: 0 }]],
    ['missing rangeMeters', [{ energyJoules: 3000 }]],
  ])('%s stored data shows "No data"', async (_label, bad) => {
    await render([{ bullet: { name: 'X' }, points: bad }]);
    expect(values()).toEqual(['No data', '—']);
  });

  test('without a simulator, a simulated result is shown the same way', async () => {
    initEffectiveRangeTool();
    await render([result()]);
    expect(values()[0]).toBe('≥ 0 m');
    expect(sim).not.toHaveBeenCalled();
  });
});

describe('controls', () => {
  test.each(['', '99', '5001', '-1500'])('threshold %p shows an error and no result', async bad => {
    await render([result()]);
    expect(values()).toHaveLength(2);
    type(bad);
    expect($('effRangeError').textContent).toBe('Energy threshold must be between 100 and 5000 ft-lbf.');
    expect($('effRangeThreshold').getAttribute('aria-invalid')).toBe('true');
    expect(output()).toBe('');
    expect($('effRangeThresholdJ').textContent).toBe('');
  });

  test('an invalid threshold is reported even before any simulation', () => {
    type('99');
    expect($('effRangeError').textContent).not.toBe('');
    expect(output()).toBe('');
  });

  test('correcting the threshold clears the error and restores the result', async () => {
    await render([result()]);
    type('9');
    type('2500');
    expect($('effRangeError').textContent).toBe('');
    expect($('effRangeThreshold').getAttribute('aria-invalid')).toBe('false');
    expect(values()).toEqual(['50 m', '3525 J']);
  });

  test.each([['small', '500'], ['deer', '1500'], ['elk', '2500'], ['bear', '3000']])(
    'preset %s fills the threshold with %s', (preset, expected) => {
      type('1234');
      choose(preset);
      expect($('effRangeThreshold').value).toBe(expected);
      expect($('effRangePreset').value).toBe(preset);
      expect($('effRangeThresholdJ').textContent).toBe(`Threshold: ${Math.floor(J(+expected))} J`);
    },
  );

  test('editing the threshold deselects the preset and updates the result', async () => {
    await render([result()]);
    type('2500');
    expect($('effRangePreset').value).toBe('');
    expect(values()[0]).toBe('50 m');
  });

  test.each(['', 'toString', '__proto__'])('non-preset option %p leaves the threshold alone', value => {
    $('effRangePreset').add(new Option('Other', value));
    type('1234');
    choose(value);
    expect($('effRangeThreshold').value).toBe('1234');
  });
});

describe('controls used before the card was wired', () => {
  /** A fresh, unwired card; then what the user did to it; then the tools chunk arrives. */
  async function useThenWire({ pick, typed }) {
    document.body.innerHTML = CARD;
    if (pick !== undefined) $('effRangePreset').value = pick;
    if (typed !== undefined) $('effRangeThreshold').value = typed;
    initEffectiveRangeTool(boundedSim);
    await render([result()]);
  }
  const controls = () => [$('effRangeThreshold').value, $('effRangePreset').selectedOptions[0]?.textContent];
  const OPTION = {
    custom: 'Custom',
    small:  'Small Game (500 ft-lbf)',
    deer:   'Deer (1500 ft-lbf)',
    elk:    'Elk (2500 ft-lbf)',
    bear:   'Large Bear (3000 ft-lbf)',
  };

  test('untouched controls are left alone', async () => {
    await useThenWire({});
    expect(controls()).toEqual(['1500', OPTION.deer]);
    expect(values()[0]).toBe('150 m');
  });

  test.each([
    ['small', '500', '> 200 m'],
    ['elk', '2500', '50 m'],
    // The load starts at 3000 ft-lbf, which engine rounding cannot tell apart from below.
    ['bear', '3000', 'Below threshold at muzzle'],
  ])('a picked preset (%s) is applied to the threshold and the range', async (pick, ftLb, range) => {
    await useThenWire({ pick });
    expect(controls()).toEqual([ftLb, OPTION[pick]]);
    expect(values()[0]).toBe(range);
  });

  test('picking Custom keeps the threshold', async () => {
    await useThenWire({ pick: '' });
    expect(controls()).toEqual(['1500', OPTION.custom]);
  });

  test.each([
    ['2500', OPTION.elk],
    ['500', OPTION.small],
    ['1500.0', OPTION.deer],
    ['1000', OPTION.custom],
    ['2600', OPTION.custom],
    ['', OPTION.custom],
  ])('a typed threshold (%p) is kept and the preset made to agree', async (typed, option) => {
    await useThenWire({ typed });
    expect(controls()).toEqual([typed, option]);
  });

  test('a typed threshold drives the range', async () => {
    await useThenWire({ typed: '2500' });
    expect(values()[0]).toBe('50 m');
  });

  test.each([
    ['a higher preset beats the typed value', 'elk', '1000', '2500', OPTION.elk],
    ['a higher preset beats an emptied input', 'elk', '', '2500', OPTION.elk],
    ['a higher typed value beats the preset', 'small', '2000', '2000', OPTION.custom],
    ['a higher typed value that is itself a preset', 'small', '3000', '3000', OPTION.bear],
    ['both the same', 'elk', '2500', '2500', OPTION.elk],
    ['an out-of-range typed value above the preset', 'elk', '99999', '99999', OPTION.custom],
    ['typing with Custom picked', '', '1000', '1000', OPTION.custom],
  ])('both changed: %s', async (_label, pick, typed, expected, option) => {
    await useThenWire({ pick, typed });
    expect(controls()).toEqual([expected, option]);
  });

  test('both changed: the range shown is for the higher threshold', async () => {
    await useThenWire({ pick: 'elk', typed: '1000' });
    expect(values()[0]).toBe('50 m');
  });
});

describe('with the physics engine', () => {
  const bullet = {
    id: 't', name: 'Test', muzzleVelocityMps: 807, ballisticCoefficient: 0.475,
    bulletWeightGrams: 10.89, bulletDiameterMm: 7.82,
  };
  const request = {
    zeroRangeMeters: 100, maxRangeMeters: 1000, windSpeedKph: 0,
    altitudeMeters: 0, temperatureC: 15, sightHeightMm: 40,
  };

  test('shows the same answer whatever step the user picked', async () => {
    sim.mockImplementation((b, params) => packEnergySamples(simulate(b, params).points));
    const answers = [];
    for (const stepMeters of [10, 25, 100]) {
      await render([simulate(bullet, { ...request, stepMeters })]);
      answers.push(values()[0]);
    }
    expect(answers[0]).toMatch(/^\d+ m$/);
    expect(new Set(answers).size).toBe(1);
  });
});
