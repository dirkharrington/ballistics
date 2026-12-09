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
