'use strict';
const { setupPageErrors, loadApp, waitForResults } = require('./helpers.js');
setupPageErrors();

// ── Drag model switching & MODEL pill immediacy (TEST-1) ──────────────────────

describe('drag model switching', () => {
  beforeAll(async () => {
    await loadApp();
    await waitForResults(1);
  });

  test('MODEL pill updates immediately for G7, G5 and G1, and a G5 run completes with MODEL: G5 (S25-3)', async () => {
    // Switch to G7 — pill must reflect the change before simulation completes
    await page.select('#dragModel', 'G7');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G7',
      { timeout: 2000 },
    );
    const pillG7 = await page.$eval('#modelStatus', el => el.textContent);
    expect(pillG7).toBe('MODEL: G7');

    // Switch to G5
    await page.select('#dragModel', 'G5');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G5',
      { timeout: 2000 },
    );
    const pillG5 = await page.$eval('#modelStatus', el => el.textContent);
    expect(pillG5).toBe('MODEL: G5');

    // Switch back to G1 and wait for charts to finish
    await page.select('#dragModel', 'G1');
    await page.waitForFunction(
      () => document.getElementById('modelStatus').textContent === 'MODEL: G1',
      { timeout: 2000 },
    );
    const pillG1 = await page.$eval('#modelStatus', el => el.textContent);
    expect(pillG1).toBe('MODEL: G1');
    await waitForResults(1);

    // S25-3: a G5 simulation on a catalog round completes with MODEL: G5 (no fallback)
    await page.$$eval('.stat-card', cs => cs.forEach(c => { c.dataset.stale = '1'; }));
    await page.select('#dragModel', 'G5');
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
    // Reset to G1 so later describes see the default
    await page.select('#dragModel', 'G1');
    await waitForResults(1);
  }, 60000); // two former tests' 30 s budgets
});

// ── URL state persistence (TEST-3) ───────────────────────────────────────────

describe('URL state persistence', () => {
  test('param changes are encoded in the URL and restored on reload', async () => {
    await loadApp();
    await waitForResults(1);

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
    await page.goto(href, { waitUntil: 'load' });
    await page.waitForSelector('.bullet-card', { timeout: 10000 });

    const restoredZero = await page.$eval('#zeroRange', el => el.value);
    const restoredMax = await page.$eval('#maxRange', el => el.value);
    expect(restoredZero).toBe('200');
    expect(restoredMax).toBe('800');
  });
});
