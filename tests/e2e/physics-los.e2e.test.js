'use strict';
const { setupPageErrors, loadApp, waitForResults, openCustomBulletForm } = require('./helpers.js');
setupPageErrors();

// ── ELEV: line-of-sight drop (contracts/elevation-line-of-sight.md §9.4) ──────

describe('ELEV line of sight', () => {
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

describe('S25-13 drag curve preview', () => {
  it('E-DP1: shows the preview for an uploaded drag CSV and hides it on Cancel', async () => {
    const path = require('path');

    await loadApp(true);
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
