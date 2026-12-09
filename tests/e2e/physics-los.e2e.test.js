'use strict';
const { setupPageErrors, loadApp, waitForResults, openCustomBulletForm, setField } = require('./helpers.js');
setupPageErrors();

// ── ELEV: line-of-sight drop (contracts/elevation-line-of-sight.md §9.4) ──────

/** [range, drop] cell text of every Data table row. */
async function tableRangeAndDrop() {
  await page.click('#tab-data');
  await page.waitForFunction(
    () =>
      document.getElementById('dataPanel')?.classList.contains('active') &&
      document.querySelectorAll('#tableBody tr').length > 5,
    { timeout: 10000 },
  );
  return page.$$eval('#tableBody tr', rows => rows.map(row => {
    const cells = row.querySelectorAll('td');
    return [cells[1].textContent.trim(), cells[2].textContent.trim()];
  }));
}

describe('ELEV line of sight', () => {

  describe('default boot views', () => {
    beforeAll(async () => {
      await loadApp(true);
      await waitForResults(1);
    });

    it('X1 (needs ELEV-1): the muzzle row is the sight height and drop is zero at the zero', async () => {
      const rows = await tableRangeAndDrop();
      expect(rows.find(([range]) => Number(range) === 0)[1]).toBe('-3.8 cm');
      const atZero = rows.reduce((best, row) =>
        (Math.abs(Number(row[0]) - 100) < Math.abs(Number(best[0]) - 100) ? row : best));
      expect(Math.abs(Number(atZero[0]) - 100)).toBeLessThan(1);
      expect(Math.abs(parseFloat(atZero[1]))).toBeLessThanOrEqual(0.2);
    });

    it('X2 (needs ELEV-1): the DOPE card asks for no come-up at the zero', async () => {
      await page.click('#tab-tools');
      await page.waitForFunction(
        () => document.getElementById('toolsPanel')?.classList.contains('active')
          && document.querySelectorAll('#dopeTable tbody tr').length > 0,
        { timeout: 10000 },
      );
      const moa = await page.$$eval('#dopeTable tbody tr', rows => {
        const row = rows.find(r => r.querySelector('td').textContent.trim() === '100');
        return row.querySelectorAll('td')[1].textContent.trim();
      });
      expect(Number(moa)).toBeGreaterThanOrEqual(-0.1);
      expect(Number(moa)).toBeLessThanOrEqual(0.1);
    });

    it('S25-12 range card: shows one row per step for the default bullet and enables printing', async () => {
      await page.click('#tab-tools');
      await page.waitForFunction(
        () => document.querySelectorAll('#rangeCardTable tbody tr').length > 0,
        { timeout: 10000 },
      );

      // 1000 m at 25 m: the bullet heading and 41 step rows.
      expect(await page.$$eval('#rangeCardTable tbody tr', rows => rows.length)).toBe(42);
      expect(await page.$eval('#rangeCardPrintBtn', button => button.disabled)).toBe(false);
    });
  });

  it('E-DP1: shows the preview for an uploaded drag CSV and hides it on Cancel', async () => {
    const path = require('path');

    await openCustomBulletForm();
    const input = await page.$('#cbDragCsv');
    await input.uploadFile(path.resolve(__dirname, '../fixtures/drag-unusual.csv'));

    await page.waitForSelector('#cbDragPreview:not([hidden])', { timeout: 5000 });
    await page.waitForFunction(
      () => document.getElementById('cbDragPreviewChart').clientWidth > 0,
      { timeout: 5000 },
    );
    expect(await page.$$eval('#cbDragPreviewWarnings li', items => items.length)).toBe(1);

    await page.$eval('#customBulletCancelBtn', el => el.scrollIntoView({ block: 'center' }));
    await page.click('#customBulletCancelBtn');
    await page.waitForSelector('#cbDragPreview[hidden]', { timeout: 3000 });
    expect(await page.$eval('#cbDragPreview', el => el.hidden)).toBe(true);
  });
});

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
  let g1Drop = null;

  it('S25-1-1 & S25-1-3: verifies G1 drop at 500 m and solves/applies a trued G1 BC custom bullet', async () => {
    await page.click('#tab-data');
    await page.waitForFunction(
      () =>
        document.getElementById('dataPanel')?.classList.contains('active') &&
        document.querySelectorAll('#tableBody tr').length > 5,
      { timeout: 10000 },
    );

    const dropVal = await dropAtRange(500);
    expect(dropVal).not.toBeNull();
    expect(Number.isFinite(dropVal)).toBe(true);
    expect(dropVal).toBeGreaterThanOrEqual(150);
    expect(dropVal).toBeLessThanOrEqual(450);

    g1Drop = await dropAtRange(1000);
    expect(g1Drop).not.toBeNull();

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

  it('S25-1-2: G7 drop at 1000 m differs from G1 by at least 2%', async () => {
    await page.click('#tab-data');
    await page.waitForFunction(
      () =>
        document.getElementById('dataPanel')?.classList.contains('active') &&
        document.querySelectorAll('#tableBody tr').length > 5,
      { timeout: 10000 },
    );

    await page.select('#dragModel', 'G7');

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
  }, 60000);
});

describe('legacy export elevation conversion', () => {
  it('X3: importing an older export converts its elevation and says so', async () => {
    const path = require('path');
    await loadApp(true);
    await waitForResults(1);

    const input = await page.$('#importJsonFile');
    await input.uploadFile(path.resolve(__dirname, '../fixtures/legacy-export-v1.json'));
    await page.waitForSelector('#importNotice:not([hidden])', { timeout: 10000 });

    const lines = await page.$$eval('#importNotice p', items => items.map(p => p.textContent));
    expect(lines).toContain('Elevation converted to your line of sight for: .223 Rem 55gr FMJ.');
    const rows = await tableRangeAndDrop();
    expect(rows.find(([range]) => range === '300.1')[1]).toBe('-38.6 cm');
  });
});
