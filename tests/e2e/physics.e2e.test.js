'use strict';
const { setupPageErrors, loadApp, waitForResults, setField } = require('./helpers.js');
setupPageErrors();

/** Read the absolute drop value (cm) for the row nearest to targetRange from #tableBody. */
async function dropAtRange(targetRange) {
  return page.$$eval(
    '#tableBody tr',
    (rows, tgt) => {
      for (const row of rows) {
        const cells = row.querySelectorAll('td');
        if (cells.length < 3) continue;
        const rangeVal = parseFloat(cells[1].textContent);
        if (Math.abs(rangeVal - tgt) < 1) {
          return Math.abs(parseFloat(cells[2].textContent));
        }
      }
      return null;
    },
    targetRange,
  );
}

describe('S25-1 ADR 011 drag engine and BC truing smoke tests', () => {
  describe('G1 baseline & G7 divergence', () => {
    beforeAll(async () => {
      await loadApp(true);
      await waitForResults(1);

      // Navigate to data table (lazy-loaded; also triggers render of current results)
      await page.click('#tab-data');
      await page.waitForFunction(
        () =>
          document.getElementById('dataPanel')?.classList.contains('active') &&
          document.querySelectorAll('#tableBody tr').length > 5,
        { timeout: 10000 },
      );
    });

    it('S25-1-1/2: G1 drop at 500 m (100 m zero) is 150–450 cm, and G7 drop at 1000 m differs from G1 by at least 2%', async () => {
      // S25-1-1
      const dropVal = await dropAtRange(500);
      expect(dropVal).not.toBeNull();
      expect(Number.isFinite(dropVal)).toBe(true);
      expect(dropVal).toBeGreaterThanOrEqual(150);
      expect(dropVal).toBeLessThanOrEqual(450);

      // S25-1-2: 1.7% at 500m < 2% threshold; 2.31% at 1000m satisfies AC
      // Use the 1000m row (default maxRange) where G1 vs G7 divergence is reliably ≥ 2%
      const g1Drop = await dropAtRange(1000);
      expect(g1Drop).not.toBeNull();

      // Switch to G7 — data tab is active so the table re-renders when results arrive
      await page.select('#dragModel', 'G7');

      // Wait for the 1000m row drop value to change (indicates new G7 simulation completed)
      await page.waitForFunction(
        (g1) => {
          const rows = document.querySelectorAll('#tableBody tr');
          for (const row of rows) {
            const cells = row.querySelectorAll('td');
            if (cells.length < 3) continue;
            if (Math.abs(parseFloat(cells[1].textContent) - 1000) < 1) {
              return Math.abs(parseFloat(cells[2].textContent)) !== g1;
            }
          }
          return false;
        },
        { timeout: 20000 },
        g1Drop,
      );

      const g7Drop = await dropAtRange(1000);
      expect(g7Drop).not.toBeNull();

      const pctDiff = Math.abs(g7Drop - g1Drop) / g1Drop;
      expect(pctDiff).toBeGreaterThanOrEqual(0.02);
    }, 60000); // two former tests' 30 s budgets
  });

  it('S25-1-3: BC truing solves a numeric G1 BC and apply saves a (trued-BC) custom bullet', async () => {
    await page.$$eval('.stat-card', cs => cs.forEach(c => { c.dataset.stale = '1'; }));
    await page.select('#dragModel', 'G1');
    await page.waitForFunction(
      () => document.getElementById('modelStatus')?.textContent === 'MODEL: G1'
        && document.querySelectorAll('.stat-card').length > 0
        && !document.querySelector('.stat-card[data-stale]'),
      { timeout: 20000 },
    );

    // Open Tools tab and wait for it to load
    await page.click('#tab-tools');
    await page.waitForFunction(
      () =>
        document.getElementById('toolsPanel')?.classList.contains('active') &&
        document.querySelectorAll('#dopeTable tbody tr').length > 0,
      { timeout: 10000 },
    );

    // Set BC truing inputs (200 cm drop at 500 m is within the plausible envelope)
    await setField('#bcTruingRange', '500');
    await setField('#bcTruingDrop', '200');
    await setField('#bcTruingDropUnit', 'cm');

    // Wait for Solve button to become enabled (requires both fields non-empty)
    await page.waitForFunction(
      () => !document.getElementById('solveBcBtn').disabled,
      { timeout: 5000 },
    );

    await page.click('#solveBcBtn');

    // Wait for result or error
    await page.waitForFunction(
      () =>
        document.getElementById('bcTruingResult')?.style.display !== 'none' ||
        document.getElementById('bcTruingError')?.textContent,
      { timeout: 20000 },
    );

    expect(await page.$eval('#bcTruingError', el => el.textContent)).toBe('');

    const bcText = await page.$eval('#bcTruingValue', el => el.textContent);
    expect(bcText).toMatch(/^G1 \d+\.\d+$/);

    // Wait for Apply button to be enabled, then click it
    await page.waitForFunction(
      () => !document.getElementById('applyBcBtn').disabled,
      { timeout: 5000 },
    );
    await page.click('#applyBcBtn');

    // Wait for apply message
    await page.waitForFunction(
      () => (document.getElementById('bcTruingApplyMsg')?.textContent ?? '').length > 0,
      { timeout: 5000 },
    );

    const applyMsg = await page.$eval('#bcTruingApplyMsg', el => el.textContent);
    expect(applyMsg).toContain('Saved ');

    // Wait for the trued-BC bullet card to appear
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('.bullet-card')).some(c =>
          c.textContent.includes('(trued-BC)'),
        ),
      { timeout: 5000 },
    );

    const names = await page.$$eval('.bullet-card', cards => cards.map(c => c.textContent));
    expect(names.some(t => t.includes('(trued-BC)'))).toBe(true);
  });

  // S25-1-4 (physics notice hidden on a clean first visit) is now part of the boot
  // test in app.e2e.test.js.
});
