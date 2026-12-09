'use strict';
const { setupPageErrors, loadApp, waitForResults } = require('./helpers.js');
setupPageErrors();

describe('app experience & mobile UX (Sprint 26)', () => {
  afterEach(async () => {
    await page.setViewport({ width: 1280, height: 900 });
  });

  it('mobile viewport keeps header controls visible and opens/closes #sidebar via #paramsToggle, #sidebarCloseBtn, and Escape', async () => {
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
  });

  it('keyboard WAI-ARIA tabs navigate Charts -> Data -> Tools with vertically scrollable #toolsPanel', async () => {
    await loadApp(true);
    await waitForResults(1);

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

  it('toggling light mode updates Chart.js legend color away from dark-mode #c8dde8, and the theme survives a reload', async () => {
    await loadApp(true);
    await waitForResults(1);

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
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.bullet-card', { timeout: 10000 });
    expect(await page.$eval('html', el => el.getAttribute('data-theme'))).toBe('light');
  }, 60000); // two former tests' 30 s budgets

  it('clicking a point on #dropChart pins #rangeReadout with MOA/MRAD elevation and matching columns', async () => {
    await loadApp(true);
    await waitForResults(1);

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

  it('quick-filter chips display Selected (1), filter to 1 visible card, and restore all 37 on All', async () => {
    await loadApp(true);
    await waitForResults(1);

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
});

// ── Sprint 28: Three.js 3D Trajectory View ────────────────────────────────────

describe('3D trajectory view (Sprint 28)', () => {
  it('S28-9a: defers Three.js chunk download until #tab-3d activation and renders WebGL canvas or fallback cleanly', async () => {
    const threeResponses = [];
    const onResponse = res => {
      const url = res.url();
      if (/\/assets\/three-.*\.js/.test(url)) {
        threeResponses.push({ url, status: res.status() });
      }
    };
    page.on('response', onResponse);
    try {
      await loadApp(true);
      await waitForResults(1);

      expect(threeResponses).toEqual([]);

      await page.click('#tab-3d');
      await page.waitForFunction(
        () => {
          const panel = document.getElementById('view3dPanel');
          if (!panel?.classList.contains('active')) return false;
          const canvas = document.querySelector('#view3dViewport canvas');
          const fallback = document.getElementById('view3dFallback');
          const hasCanvas = Boolean(canvas && canvas.width > 0 && canvas.height > 0);
          const hasFallback = Boolean(fallback && !fallback.hidden);
          return hasCanvas || hasFallback;
        },
        { timeout: 15000 },
      );

      expect(threeResponses.length).toBeGreaterThanOrEqual(1);
      for (const r of threeResponses) {
        expect(r.status).toBeLessThan(400);
      }
    } finally {
      page.off('response', onResponse);
    }
  });

  it('S28-9b: supports multi-round selector, camera presets, scale exaggeration, scrubber HUD, unit/theme sync & returning to Charts', async () => {
    await loadApp(true);
    await waitForResults(1);

    await page.click('.bullet-card:nth-of-type(2)');
    await waitForResults(2);

    await page.click('#tab-3d');
    await page.waitForFunction(
      () => {
        const panel = document.getElementById('view3dPanel');
        const sel = document.getElementById('view3dBulletSelect');
        if (!panel?.classList.contains('active') || !sel || sel.options.length !== 2) return false;
        const canvas = document.querySelector('#view3dViewport canvas');
        const fallback = document.getElementById('view3dFallback');
        return Boolean((canvas && canvas.width > 0 && canvas.height > 0) || (fallback && !fallback.hidden));
      },
      { timeout: 15000 },
    );

    const secondRoundId = await page.$eval('#view3dBulletSelect', sel => sel.options[1].value);
    await page.select('#view3dBulletSelect', secondRoundId);

    const hasWebglCanvas = await page.$eval('#view3dViewport', vp => {
      const c = vp.querySelector('canvas');
      return Boolean(c && c.width > 0 && c.height > 0);
    });

    if (hasWebglCanvas) {
      await page.click('#view3dCameraBar [data-camera-preset="side"]');
      expect(
        await page.$eval('#view3dCameraBar [data-camera-preset="side"]', btn => btn.getAttribute('aria-pressed')),
      ).toBe('true');

      await page.select('#view3dScaleSelect', '10');
      expect(await page.$eval('#view3dScaleBadge', el => el.textContent)).toBe('Scale: 10× V/L');

      await page.$eval('#view3dScrubber', el => {
        el.value = '400';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForFunction(
        () => {
          const hud = document.getElementById('view3dHud');
          return hud && !hud.hidden && hud.textContent.includes('Mach') && hud.textContent.includes('MOA');
        },
        { timeout: 5000 },
      );

      await page.click('#unitToggle');
      await page.waitForFunction(
        () => document.getElementById('view3dHud')?.textContent.includes('yd')
          && document.getElementById('view3dScrubLabel')?.textContent.includes('yd'),
        { timeout: 5000 },
      );

      await page.click('#themeToggle');
    }

    await page.click('#tab-charts');
    await page.waitForFunction(
      () => document.getElementById('chartsPanel')?.classList.contains('active'),
      { timeout: 5000 },
    );
  });
});
