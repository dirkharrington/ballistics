'use strict';
const { setupPageErrors, loadApp, waitForResults, setField } = require('./helpers.js');
setupPageErrors();

// ── S24-3: Sprint 23 feature smoke tests ──────────────────────────────────────

describe('S24-3 Sprint 23 features', () => {
  beforeAll(async () => {
    await loadApp(true);
    await waitForResults(1);
  });

  it('S24-3b: transonic / subsonic markers appear on the stat card', async () => {
    const text = await page.$eval('.stats-grid', el => el.textContent);
    expect(/Mach 1\.[02]/.test(text) || text.includes('Beyond max range')).toBe(true);
    expect(text).toContain('transonic');
    expect(text).toContain('subsonic');
  });

  it('S24-3c: DOPE table shows a Clicks column for the chosen click value', async () => {
    await page.click('#tab-tools');
    await page.waitForFunction(
      () => document.getElementById('toolsPanel')?.classList.contains('active')
        && document.querySelectorAll('#dopeTable tbody tr').length > 0,
      { timeout: 10000 },
    );
    await setField('#clickValue', '0.5moa');
    await page.waitForFunction(
      () => [...document.querySelectorAll('#dopeTable th')].some(th => th.textContent.includes('Clicks')),
      { timeout: 5000 },
    );
    const headings = await page.$$eval('#dopeTable th', ths => ths.map(t => t.textContent));
    expect(headings.some(h => h.includes('Clicks'))).toBe(true);
    expect(await page.$eval('#dopeTable', el => el.parentElement.parentElement.textContent)).toMatch(/½ MOA|0\.5 MOA/i);
  });

  it('S24-3d: MV truing solves a numeric trued MV', async () => {
    await page.click('#tab-tools');
    await page.waitForFunction(
      () => document.getElementById('toolsPanel')?.classList.contains('active'),
      { timeout: 10000 },
    );
    await page.waitForSelector('#truingCalc', { visible: true });
    await setField('#truingRange', '500');
    await setField('#truingDrop', '120');
    await page.click('#truingCalc');
    await page.waitForFunction(
      () => document.getElementById('truingResult')?.style.display !== 'none'
        || document.getElementById('truingError')?.textContent,
      { timeout: 15000 },
    );
    expect(await page.$eval('#truingError', el => el.textContent)).toBe('');
    const mvText = await page.$eval('#truingMV', el => el.textContent);
    expect(mvText).toMatch(/^\d+(\.\d+)?\s*\S+/);
    expect(Number.parseFloat(mvText)).toBeGreaterThan(0);
  });

  it('S24-3a: MV temperature sensitivity shows an Effective MV line', async () => {
    expect(await page.$eval('.stats-grid', el => el.textContent)).not.toContain('Effective MV');

    await setField('#temperature', '30');
    await setField('#mvSens', '1');
    await page.waitForFunction(
      () => document.querySelector('.stats-grid')?.textContent.includes('Effective MV'),
      { timeout: 15000 },
    );
    expect(await page.$eval('.stats-grid', el => el.textContent)).toContain('Effective MV');
  });
});

// ── Drag model switching & MODEL pill immediacy (TEST-1) ──────────────────────

describe('drag model switching', () => {
  test('MODEL pill updates immediately for G7, G5 and G1, and a G5 run completes with MODEL: G5 (S25-3)', async () => {
    // Switch to G7 — pill must reflect the change before simulation completes
    await page.select('#dragModel', 'G7');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G7',
      { timeout: 2000 },
    );
    expect(await page.$eval('#modelStatus', el => el.textContent)).toBe('MODEL: G7');

    // Switch back to G1 — pill updates immediately
    await page.select('#dragModel', 'G1');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G1',
      { timeout: 2000 },
    );
    expect(await page.$eval('#modelStatus', el => el.textContent)).toBe('MODEL: G1');

    // S25-3: switch to G5 — pill updates immediately and simulation completes with MODEL: G5 (no fallback)
    await page.$$eval('.stat-card', cs => cs.forEach(c => { c.dataset.stale = '1'; }));
    await page.select('#dragModel', 'G5');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G5',
      { timeout: 2000 },
    );
    expect(await page.$eval('#modelStatus', el => el.textContent)).toBe('MODEL: G5');

    await page.waitForFunction(
      () => document.querySelectorAll('.stat-card').length > 0 &&
            !document.querySelector('.stat-card[data-stale]'),
      { timeout: 20000 },
    );
    await waitForResults(1);
    const pillText = await page.$eval('#modelStatus', el => el.textContent);
    const pillTitle = await page.$eval('#modelStatus', el => el.title);
    expect(pillText).toBe('MODEL: G5');
    expect(pillTitle).toBe('');
  }, 60000);
});

// ── URL state persistence (TEST-3) ───────────────────────────────────────────

describe('URL state persistence', () => {
  test('param changes are encoded in the URL and restored on reload', async () => {
    // Change zeroRange to a distinctive non-default value via input event
    await page.$eval('#zeroRange', (el) => {
      el.value = '200';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.$eval('#maxRange', (el) => {
      el.value = '800';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Wait for the debouncer to flush and URL to update
    await page.waitForFunction(
      () => window.location.search.includes('zero=200'),
      { timeout: 5000 },
    );

    const href = await page.evaluate(() => window.location.href);
    expect(href).toContain('zero=200');
    expect(href).toContain('maxRange=800');

    // Reload to the same URL — params must be restored
    await page.goto(href, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.bullet-card', { timeout: 10000 });

    const restoredZero = await page.$eval('#zeroRange', el => el.value);
    const restoredMax = await page.$eval('#maxRange', el => el.value);
    expect(restoredZero).toBe('200');
    expect(restoredMax).toBe('800');
  });
});
