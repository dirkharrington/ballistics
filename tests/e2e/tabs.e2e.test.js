'use strict';
const { setupPageErrors, loadApp, waitForResults, openCustomBulletForm, tableRangeAndDrop } = require('./helpers.js');
setupPageErrors();

// ── Bullet selection, data table, tools & exports ─────────────────────────────

describe('bullet selection, lazy tabs & exports', () => {
  beforeAll(async () => {
    await loadApp();
  });

  test('toggling second bullet card updates selection, recomputes 2 stat cards, and reverts to 1 on deselect', async () => {
    const secondInitiallyActive = await page.$eval(
      '.bullet-card:nth-of-type(2)',
      el => el.classList.contains('active'),
    );
    expect(secondInitiallyActive).toBe(false);

    await page.click('.bullet-card:nth-of-type(2)');
    const activeAfterSelect = await page.$$eval('.bullet-card.active', cards => cards.length);
    expect(activeAfterSelect).toBe(2);

    // Verify toggle off and back on works cleanly without #selectAllBullets
    await page.click('.bullet-card:nth-of-type(2)');
    expect(await page.$$eval('.bullet-card.active', cards => cards.length)).toBe(1);
    await page.click('.bullet-card:nth-of-type(2)');
    expect(await page.$$eval('.bullet-card.active', cards => cards.length)).toBe(2);

    await waitForResults(2);

    const statCount = await page.$$eval('.stat-card', cards => cards.length);
    expect(statCount).toBe(2);

    // Was features.e2e "multi-bullet comparison": both active bullet names appear in
    // the stats grid, and deselecting reverts to exactly one stat card.
    const activeNames = await page.$$eval(
      '.bullet-card.active',
      cards => cards.map(c => c.querySelector('.bullet-name')?.textContent?.trim() ?? ''),
    );
    expect(activeNames).toHaveLength(2);
    const statsText = await page.$eval('.stats-grid', el => el.textContent);
    for (const name of activeNames) expect(statsText).toContain(name);

    await page.click('.bullet-card:nth-of-type(2)');
    await page.waitForFunction(
      () => document.querySelectorAll('.bullet-card.active').length === 1,
      { timeout: 5000 },
    );
    await page.waitForFunction(
      () => document.querySelectorAll('.stat-card').length === 1,
      { timeout: 10000 },
    );
    expect(await page.$$eval('.stat-card', cards => cards.length)).toBe(1);
  }, 60000); // two former tests' 30 s budgets

  test('switching to Data Table lazily populates rows and sorts by range', async () => {
    await page.click('#tab-data');
    await page.waitForFunction(
      () => document.getElementById('dataPanel')?.classList.contains('active')
        && document.querySelectorAll('#tableBody tr').length > 5,
      { timeout: 10000 },
    );

    const rowCount = await page.$$eval('#tableBody tr', rows => rows.length);
    expect(rowCount).toBeGreaterThan(5);

    await page.click('th[data-sort-key="range"] button');
    const ascSort = await page.$eval('th[data-sort-key="range"]', el => el.getAttribute('aria-sort'));
    expect(ascSort).toBe('ascending');

    await page.click('th[data-sort-key="range"] button');
    const descSort = await page.$eval('th[data-sort-key="range"]', el => el.getAttribute('aria-sort'));
    expect(descSort).toBe('descending');

    const { firstRange, lastRange } = await page.evaluate(() => {
      const rows = document.querySelectorAll('#tableBody tr');
      const firstCell = rows[0]?.querySelectorAll('td')[1]?.textContent ?? '0';
      const lastCell = rows[rows.length - 1]?.querySelectorAll('td')[1]?.textContent ?? '0';
      return {
        firstRange: parseFloat(firstCell),
        lastRange: parseFloat(lastCell),
      };
    });
    expect(firstRange).toBeGreaterThan(lastRange);
  });

  test('switching to Tools tab lazily loads tools.js, populates DOPE table, and calculates MOA/MRAD', async () => {
    await page.click('#tab-tools');
    await page.waitForFunction(
      () => document.getElementById('toolsPanel')?.classList.contains('active')
        && document.querySelectorAll('#dopeTable tbody tr').length > 0,
      { timeout: 10000 },
    );

    const dopeRows = await page.$$eval('#dopeTable tbody tr', rows => rows.length);
    expect(dopeRows).toBeGreaterThan(0);

    await page.$eval('#toolDrop', el => { el.value = '-100'; });
    await page.$eval('#toolRange', el => { el.value = '500'; });
    await page.click('#toolCalcBtn');

    await page.waitForFunction(
      () => {
        const res = document.getElementById('toolResults');
        return res && res.textContent.includes('MOA') && res.textContent.includes('MRAD');
      },
      { timeout: 5000 },
    );

    const toolText = await page.$eval('#toolResults', el => el.textContent);
    expect(toolText).toContain('MOA');
    expect(toolText).toContain('MRAD');
  });

  test('exporting CSV and PNG triggers blob/data downloads without CSP errors', async () => {
    await page.click('#tab-charts');
    await page.waitForFunction(
      () => document.getElementById('chartsPanel')?.classList.contains('active'),
      { timeout: 5000 },
    );

    const csvDownload = await page.evaluate(() => {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CSV download timed out')), 10000);
        const orig = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          HTMLAnchorElement.prototype.click = orig;
          clearTimeout(timer);
          resolve({ download: this.download, href: this.href });
        };
        document.getElementById('exportCsvBtn').click();
      });
    });
    expect(csvDownload.download.endsWith('.csv')).toBe(true);
    expect(csvDownload.href.startsWith('blob:')).toBe(true);

    const pngDownload = await page.evaluate(() => {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('PNG download timed out')), 10000);
        const orig = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          HTMLAnchorElement.prototype.click = orig;
          clearTimeout(timer);
          resolve({ download: this.download, href: this.href });
        };
        document.querySelector('.export-btn[data-chart-id="dropChart"]').click();
      });
    });
    expect(pngDownload.download).toBe('dropChart.png');
    expect(pngDownload.href.startsWith('data:image/png')).toBe(true);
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

// ── Legacy export elevation conversion (X3) ──────────────────────────────────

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
