'use strict';
const { BASE_URL, setupPageErrors, loadApp, waitForResults, setField } = require('./helpers.js');
setupPageErrors();

describe('boot, catalog & initial simulation', () => {
  test('renders 37 bullet cards, activates first card on first visit, and renders 5 charts via Web Worker', async () => {
    // Guarantee a true first visit without booting the app first: loadApp() skips its own
    // storage clear while the page is on about:blank, and clearing from inside a
    // half-booted app lets its pagehide handler re-save state after the clear (the next
    // load then looks like a returning visit and shows the physics notice).
    const cdp = await page.createCDPSession();
    await cdp.send('Storage.clearDataForOrigin', {
      origin: new URL(BASE_URL).origin,
      storageTypes: 'local_storage',
    });
    await cdp.detach();
    await loadApp();

    expect(await page.title()).toBe('Ballistics Visualizer');

    const cardCount = await page.$$eval('.bullet-card', cards => cards.length);
    expect(cardCount).toBe(37);

    const activeCount = await page.$$eval('.bullet-card.active', cards => cards.length);
    expect(activeCount).toBe(1);

    const firstActive = await page.$eval('.bullet-card:first-of-type', el => el.classList.contains('active'));
    expect(firstActive).toBe(true);

    await waitForResults(1);

    const display = await page.$eval('#resultsContainer', el => getComputedStyle(el).display);
    expect(display).not.toBe('none');

    const statCount = await page.$$eval('.stat-card', cards => cards.length);
    expect(statCount).toBeGreaterThanOrEqual(1);

    const canvasSizes = await page.$$eval('#chartContainer canvas', canvases =>
      canvases.map(c => ({ id: c.id, width: c.width, height: c.height })),
    );
    expect(canvasSizes).toHaveLength(5);
    for (const c of canvasSizes) {
      expect(c.width).toBeGreaterThan(0);
      expect(c.height).toBeGreaterThan(0);
    }

    // S25-1-4 (was physics.e2e): the physics notice is hidden on a first visit, and
    // the acknowledgement key is written, proving the notice init code actually ran
    // (a deleted #physicsNotice element would still pass the hidden check).
    expect(await page.$eval('#physicsNotice', el => el.hidden)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('bv_physicsNotice'))).toBe('los1');
  });
});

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

    // Restore two selected bullets for the tests below in this describe.
    await page.click('.bullet-card:nth-of-type(2)');
    await waitForResults(2);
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
});

// ── Custom bullet catalog ─────────────────────────────────────────────────────

describe('custom bullet catalog', () => {
  test('validates required inputs, saves a custom bullet, selects it, and renders charts via Web Worker', async () => {
    await loadApp();

    await page.$eval('#addCustomBulletBtn', el => el.scrollIntoView({ block: 'center' }));
    await page.click('#addCustomBulletBtn');
    await page.waitForSelector('#customBulletForm:not([hidden])', { timeout: 3000 });

    // Submit empty form: the name error is shown, the form stays open, and nothing is
    // saved (assertions from the former features.e2e "S23-5a: blocks save when name is empty").
    const customBefore = await page.$$eval('.bullet-card--custom', cards => cards.length);
    await page.$eval('#customBulletSaveBtn', el => el.scrollIntoView({ block: 'center' }));
    await page.click('#customBulletSaveBtn');
    const nameErr = await page.$eval('#cbName-error', el => ({
      text: el.textContent,
      visible: el.offsetParent !== null && getComputedStyle(el).display !== 'none',
    }));
    expect(nameErr.text).toMatch(/required/i);
    expect(nameErr.visible).toBe(true);
    expect(await page.$eval('#customBulletForm', el => el.hasAttribute('hidden'))).toBe(false);
    expect(await page.$$eval('.bullet-card--custom', cards => cards.length)).toBe(customBefore);

    // Fill valid custom bullet inputs and save
    await setField('#cbName', 'E2E 175gr SMK');
    await setField('#cbShortName', 'E2E175');
    await setField('#cbBulletWeightGrains', '175');
    await setField('#cbBcG1', '0.505');
    await setField('#cbBulletDiameterInches', '0.308');
    await setField('#cbMuzzleVelocityFps', '2650');

    await page.$eval('#customBulletSaveBtn', el => el.scrollIntoView({ block: 'center' }));
    await page.click('#customBulletSaveBtn');
    await page.waitForSelector('#customBulletForm[hidden]', { timeout: 3000 });
    await page.waitForSelector('.bullet-card--custom', { timeout: 3000 });

    // Activate custom bullet card and compute trajectories
    await page.$eval('.bullet-card--custom', el => el.scrollIntoView({ block: 'center' }));
    await page.click('.bullet-card--custom');
    await page.waitForFunction(
      () => document.querySelector('.bullet-card--custom')?.classList.contains('active'),
      { timeout: 3000 },
    );

    await waitForResults(2);

    const statsText = await page.$eval('.stats-grid', el => el.textContent);
    expect(statsText).toContain('E2E 175gr SMK');
  });
});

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

// ── Sweep mode full workflow (TEST-2) ─────────────────────────────────────────

describe('sweep mode', () => {
  test('sweep mode: select wind param, run sweep, verify sweep charts appear, then clear', async () => {
    await loadApp();
    await waitForResults(1);

    // sweepControls appears once a bullet is selected (auto-happens on first load)
    await page.waitForFunction(
      () => {
        const sc = document.getElementById('sweepControls');
        return sc && sc.style.display !== 'none';
      },
      { timeout: 5000 },
    );

    // Select wind sweep parameter
    await page.select('#sweepParam', 'wind');

    // Click SWEEP and wait for clearSweepBtn to become visible (indicates sweep completed)
    await page.click('#sweepBtn');
    await page.waitForFunction(
      () => document.getElementById('clearSweepBtn')?.style.display !== 'none',
      { timeout: 20000 },
    );

    // Verify 3 sweep chart canvases appeared
    const sweepCanvasIds = await page.$$eval('#chartContainer canvas', canvases =>
      canvases.map(c => c.id).filter(id => id.startsWith('sweep')),
    );
    expect(sweepCanvasIds).toHaveLength(3);
    expect(sweepCanvasIds).toContain('sweepDropChart');
    expect(sweepCanvasIds).toContain('sweepWindChart');
    expect(sweepCanvasIds).toContain('sweepVelChart');

    // Clear sweep — sweep canvases should be removed from DOM
    await page.click('#clearSweepBtn');
    await page.waitForFunction(
      () => document.querySelectorAll('#chartContainer canvas[id^="sweep"]').length === 0,
      { timeout: 5000 },
    );

    const sweepCanvasesAfterClear = await page.$$eval(
      '#chartContainer canvas[id^="sweep"]',
      canvases => canvases.length,
    );
    expect(sweepCanvasesAfterClear).toBe(0);
  });

  test('BUG-SWEEP-MULTI: a two-bullet sweep renders three charts with a series per bullet', async () => {
    await loadApp();
    await waitForResults(1);
    await page.click('.bullet-card:nth-of-type(2)');
    await waitForResults(2);

    const colors = await page.$$eval('.bullet-card.active', cards =>
      cards.map(c => c.style.getPropertyValue('--bullet-color').trim()));
    expect(new Set(colors).size).toBe(2);

    await page.select('#sweepParam', 'wind');
    await page.click('#sweepBtn');
    await page.waitForFunction(
      () => document.getElementById('clearSweepBtn')?.style.display !== 'none',
      { timeout: 20000 },
    );

    const canvasIds = await page.$$eval('#chartContainer canvas', canvases => canvases.map(c => c.id));
    expect(canvasIds).toEqual(['sweepDropChart', 'sweepWindChart', 'sweepVelChart']);
    const subtitles = await page.$$eval('#chartContainer .chart-subtitle', els => els.map(e => e.textContent));
    for (const subtitle of subtitles) expect(subtitle).toMatch(/· 2 rounds$/);

    // The bundle exposes no chart instances, so look for each bullet's line color in the
    // pixels. The top 35% is skipped because the legend there uses the same colors.
    for (const id of canvasIds) {
      await page.$eval(`#${id}`, el => el.scrollIntoView({ block: 'center' }));
      await page.waitForFunction(
        (canvasId, hexColors) => {
          const canvas = document.getElementById(canvasId);
          const { width, height } = canvas;
          if (!width || !height) return false;
          const top = Math.ceil(height * 0.35);
          const { data } = canvas.getContext('2d').getImageData(0, top, width, height - top);
          return hexColors.every(hex => {
            const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
            for (let p = 0; p < data.length; p += 4) {
              if (data[p + 3] > 200 && rgb.every((v, k) => Math.abs(data[p + k] - v) <= 8)) return true;
            }
            return false;
          });
        },
        { timeout: 10000 },
        id,
        colors,
      );
    }
  });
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

// ── Profile save / load / delete (TEST-4) ────────────────────────────────────

describe('profile save / load / delete', () => {
  test('saves a profile, restores params on load, and deletes it cleanly', async () => {
    await loadApp();
    await waitForResults(1);

    // Set a distinctive non-default zero range value
    await page.$eval('#zeroRange', (el) => {
      el.value = '150';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Set profile name and save
    await setField('#profileNameInput', 'E2E Profile');
    await page.click('#saveProfileBtn');

    // Verify profile appears in the select
    await page.waitForFunction(
      () => Array.from(document.getElementById('profileSelect').options)
        .some(o => o.text === 'E2E Profile'),
      { timeout: 5000 },
    );

    // Reset zero range to default
    await page.$eval('#zeroRange', (el) => {
      el.value = '100';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await page.$eval('#zeroRange', el => el.value)).toBe('100');

    // Load saved profile
    await page.select('#profileSelect', 'E2E Profile');
    await page.waitForFunction(
      () => document.getElementById('zeroRange').value === '150',
      { timeout: 5000 },
    );
    expect(await page.$eval('#zeroRange', el => el.value)).toBe('150');

    // Delete the profile
    await page.click('#deleteProfileBtn');
    await page.waitForFunction(
      () => !Array.from(document.getElementById('profileSelect').options)
        .some(o => o.text === 'E2E Profile'),
      { timeout: 5000 },
    );
    const profileOptions = await page.$$eval('#profileSelect option', opts =>
      opts.map(o => o.text),
    );
    expect(profileOptions).not.toContain('E2E Profile');
  });
});

// ── Unit system toggle (TEST-5) ───────────────────────────────────────────────
