'use strict';
const { setupPageErrors, loadApp, waitForResults } = require('./helpers.js');
setupPageErrors();

describe('app experience & mobile UX (Sprint 26)', () => {
  it('mobile viewport keeps header controls visible and opens/closes #sidebar via #paramsToggle, #sidebarCloseBtn, and Escape', async () => {
    try {
      await page.setViewport({ width: 375, height: 667 });
      await loadApp(true);

    const headerControls = await page.evaluate(() => {
      return ['unitToggle', 'themeToggle'].map(id => {
        const el = document.getElementById(id);
        const rect = el?.getBoundingClientRect();
        const style = el ? getComputedStyle(el) : null;
        return {
          id,
          display: style?.display,
          width: rect?.width ?? 0,
          height: rect?.height ?? 0,
        };
      });
    });
    for (const ctrl of headerControls) {
      expect(ctrl.display).not.toBe('none');
      expect(ctrl.width).toBeGreaterThan(0);
      expect(ctrl.height).toBeGreaterThan(0);
    }

    await page.click('#paramsToggle');
    await page.waitForFunction(
      () => {
        const sidebar = document.getElementById('sidebar');
        const closeBtn = document.getElementById('sidebarCloseBtn');
        const rect = closeBtn?.getBoundingClientRect();
        const t = sidebar ? getComputedStyle(sidebar).transform : '';
        return sidebar?.classList.contains('open')
          && (t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)')
          && rect && rect.width > 0 && rect.height > 0
          && rect.top >= 0 && rect.bottom <= window.innerHeight;
      },
      { timeout: 3000 },
    );
    expect(await page.$eval('#paramsToggle', el => el.getAttribute('aria-expanded'))).toBe('true');

    await page.click('#sidebarCloseBtn');
    await page.waitForFunction(
      () => {
        const sidebar = document.getElementById('sidebar');
        return !sidebar?.classList.contains('open')
          && sidebar.getBoundingClientRect().top >= window.innerHeight - 1;
      },
      { timeout: 3000 },
    );
    expect(await page.$eval('#paramsToggle', el => el.getAttribute('aria-expanded'))).toBe('false');

    await page.click('#paramsToggle');
    await page.waitForFunction(
      () => {
        const sidebar = document.getElementById('sidebar');
        const t = sidebar ? getComputedStyle(sidebar).transform : '';
        return sidebar?.classList.contains('open')
          && (t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)');
      },
      { timeout: 3000 },
    );
    await page.keyboard.press('Escape');
      await page.waitForFunction(
        () => !document.getElementById('sidebar')?.classList.contains('open'),
        { timeout: 3000 },
      );
      expect(await page.$eval('#paramsToggle', el => el.getAttribute('aria-expanded'))).toBe('false');
    } finally {
      await page.setViewport({ width: 1280, height: 900 });
    }
  });

  describe('clean desktop UX checks', () => {
    beforeAll(async () => {
      await waitForResults(1);
    });

    it('quick-filter chips display Selected (1), filter to 1 visible card, and restore all 37 on All', async () => {
      const selectedChipText = await page.$eval('#filterChipSelected', el => el.textContent.trim());
      expect(selectedChipText).toBe('Selected (1)');

      await page.click('#filterChipSelected');
      await page.waitForFunction(
        () => [...document.querySelectorAll('#bulletList .bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden).length === 1,
        { timeout: 3000 },
      );
      const visibleSelected = await page.$$eval(
        '#bulletList .bullet-card[data-builtin-bullet-id]',
        cards => cards.filter(c => !c.hidden).length,
      );
      expect(visibleSelected).toBe(1);

      await page.click('#filterChipAll');
      await page.waitForFunction(
        () => [...document.querySelectorAll('#bulletList .bullet-card[data-builtin-bullet-id]')].filter(c => !c.hidden).length === 37,
        { timeout: 3000 },
      );
    });

    it('clicking a point on #dropChart pins #rangeReadout with MOA/MRAD elevation and matching columns', async () => {
      await page.$eval('#dropChart', el => el.scrollIntoView({ block: 'center' }));
      const chartEl = await page.$('#dropChart');
      const box = await chartEl.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

      await page.waitForFunction(
        () => {
          const panel = document.getElementById('rangeReadout');
          const pin = document.getElementById('readoutPin');
          return panel && getComputedStyle(panel).display !== 'none'
            && pin?.getAttribute('aria-pressed') === 'true';
        },
        { timeout: 5000 },
      );

      const readoutInfo = await page.$eval('#rangeReadout', el => {
        const visibleHeaders = [...el.querySelectorAll('thead th')].filter(th => !th.hidden).length;
        const firstRowCells = el.querySelectorAll('tbody tr:first-child td').length;
        const elevText = el.querySelector('tbody tr:first-child td:nth-child(3)')?.textContent ?? '';
        return { visibleHeaders, firstRowCells, elevText };
      });
      expect(readoutInfo.visibleHeaders).toBeGreaterThanOrEqual(6);
      expect(readoutInfo.firstRowCells).toBe(readoutInfo.visibleHeaders);
      expect(readoutInfo.elevText).toMatch(/MOA.*MRAD/i);
    });

    it('keyboard WAI-ARIA tabs navigate Charts -> Data -> Tools with vertically scrollable #toolsPanel', async () => {
      await page.focus('#tab-charts');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        () => document.getElementById('tab-data')?.getAttribute('aria-selected') === 'true'
          && document.getElementById('dataPanel')?.classList.contains('active'),
        { timeout: 5000 },
      );

      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        () => document.getElementById('tab-tools')?.getAttribute('aria-selected') === 'true'
          && document.getElementById('toolsPanel')?.classList.contains('active')
          && document.querySelectorAll('#dopeTable tbody tr').length > 0,
        { timeout: 10000 },
      );

      const toolsScroll = await page.$eval('#toolsPanel', el => ({
        overflowY: getComputedStyle(el).overflowY,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(toolsScroll.overflowY).toBe('auto');
      expect(toolsScroll.scrollHeight).toBeGreaterThanOrEqual(toolsScroll.clientHeight);
    });
  });

  it('toggling light mode updates Chart.js legend color away from dark-mode #c8dde8, and the theme survives a reload', async () => {
    await page.click('#tab-charts');
    await page.waitForFunction(
      () => document.getElementById('chartsPanel')?.classList.contains('active'),
      { timeout: 5000 },
    );

    const beforeLegend = await page.$eval('#dropChart', el => el.dataset.legendColor);
    expect(beforeLegend).toBe('#c8dde8');
    const beforeDataUrl = await page.$eval('#dropChart', el => el.toDataURL());

    await page.click('#themeToggle');
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'light'
        && document.getElementById('dropChart')?.dataset.legendColor !== '#c8dde8',
      { timeout: 5000 },
    );

    const afterLegend = await page.$eval('#dropChart', el => el.dataset.legendColor);
    const afterDataUrl = await page.$eval('#dropChart', el => el.toDataURL());
    expect(afterLegend).toBe('#1a2a38');
    expect(afterLegend).not.toBe('#c8dde8');
    expect(afterDataUrl).not.toBe(beforeDataUrl);

    // Was features.e2e "S23-5c: theme is persisted across reload". The next test's
    // loadApp(true) clears storage, so the light theme does not leak into it.
    expect(await page.evaluate(() => localStorage.getItem('bv_theme'))).toBe('light');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.bullet-card', { timeout: 10000 });
    expect(await page.$eval('html', el => el.getAttribute('data-theme'))).toBe('light');
  }, 60000); // two former tests' 30 s budgets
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
