'use strict';
const { BASE_URL, setupPageErrors, loadApp, waitForResults, openCustomBulletForm, setField } = require('./helpers.js');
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

// ── Unit system toggle ────────────────────────────────────────────────────────

describe('unit system toggle', () => {
  test('toggles between METRIC and IMPERIAL, updating the toggle label and unit labels', async () => {
    // Initial state: METRIC (already booted by initial boot test)
    const initialLabel = await page.$eval('#unitToggle', el => el.textContent.trim());
    expect(initialLabel).toBe('METRIC');

    const metricRangeUnit = await page.$eval(
      'label[for="zeroRange"] [data-unit-kind="range"]',
      el => el.textContent,
    );
    expect(metricRangeUnit).toBe('m');

    // Switch to imperial
    await page.click('#unitToggle');
    await page.waitForFunction(
      () => document.getElementById('unitToggle').getAttribute('aria-pressed') === 'true',
      { timeout: 3000 },
    );

    const imperialLabel = await page.$eval('#unitToggle', el => el.textContent.trim());
    expect(imperialLabel).toBe('IMPERIAL');

    const imperialRangeUnit = await page.$eval(
      'label[for="zeroRange"] [data-unit-kind="range"]',
      el => el.textContent,
    );
    expect(imperialRangeUnit).toBe('yd');

    // Switch back to metric
    await page.click('#unitToggle');
    await page.waitForFunction(
      () => document.getElementById('unitToggle').getAttribute('aria-pressed') === 'false',
      { timeout: 3000 },
    );

    const revertedLabel = await page.$eval('#unitToggle', el => el.textContent.trim());
    expect(revertedLabel).toBe('METRIC');

    const revertedRangeUnit = await page.$eval(
      'label[for="zeroRange"] [data-unit-kind="range"]',
      el => el.textContent,
    );
    expect(revertedRangeUnit).toBe('m');
  });
});

// ── Custom bullet catalog ─────────────────────────────────────────────────────

describe('custom bullet catalog', () => {
  test('validates required inputs, saves a custom bullet, selects it, and renders charts via Web Worker', async () => {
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

// ── S23-5b: JSON export / import ──────────────────────────────────────────────

async function submitCustomBullet({ name, shortName = 'S23', weight = '175', bcG1 = '0.505', bcG7 = '0.26', diameter = '0.308', mv = '2650' }) {
  const fields = {
    '#cbName': name, '#cbShortName': shortName, '#cbBulletWeightGrains': weight,
    '#cbBcG1': bcG1, '#cbBcG7': bcG7, '#cbBulletDiameterInches': diameter, '#cbMuzzleVelocityFps': mv,
  };
  for (const [sel, val] of Object.entries(fields)) {
    if (val) await setField(sel, val);
  }
  await page.$eval('#customBulletSaveBtn', el => el.scrollIntoView({ block: 'center' }));
  await page.click('#customBulletSaveBtn');
}

describe('S23-5b JSON export / import', () => {
  /** Click the JSON export button, capturing the blob link and its text. */
  async function captureJsonExport() {
    return page.evaluate(() => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('JSON export timed out')), 10000);
      const origCreate = URL.createObjectURL;
      let blob = null;
      URL.createObjectURL = function (b) { blob = b; return origCreate.call(URL, b); };
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = async function () {
        HTMLAnchorElement.prototype.click = origClick;
        URL.createObjectURL = origCreate;
        clearTimeout(timer);
        resolve({ download: this.download, href: this.href, text: blob ? await blob.text() : null });
      };
      document.querySelector('.export-json-btn').click();
    }));
  }

  it('S23-5b: JSON export downloads trajectory.json, and importing it restores bullet state', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');

    // Create a known custom bullet, run a simulation and capture the export
    await openCustomBulletForm();
    await submitCustomBullet({ name: 'S23 Roundtrip 168gr', shortName: 'RT168', weight: '168', mv: '2600' });
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('.bullet-card--custom')).some(c => c.textContent.includes('S23 Roundtrip 168gr')),
      { timeout: 3000 },
    );
    await page.$$eval('.bullet-card--custom', cards => {
      const card = cards.find(c => c.textContent.includes('S23 Roundtrip 168gr'));
      card.scrollIntoView({ block: 'center' });
      card.click();
    });
    await waitForResults(3);
    const exported = await captureJsonExport();
    expect(exported.href.startsWith('blob:')).toBe(true);
    expect(exported.download).toBe('trajectory.json');
    const parsed = JSON.parse(exported.text);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].points.length).toBeGreaterThan(0);
    expect(exported.text).toContain('S23 Roundtrip 168gr');

    // Reset to a clean app: the custom bullet no longer exists
    await loadApp(true);
    await waitForResults(1);
    expect(await page.$eval('.stats-grid', el => el.textContent)).not.toContain('S23 Roundtrip 168gr');

    // Import the captured JSON through the file input
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's23-import-'));
    const file = path.join(dir, 'trajectory.json');
    fs.writeFileSync(file, exported.text);
    try {
      const input = await page.$('#importJsonFile');
      await input.uploadFile(file);
      await page.waitForFunction(
        () => document.querySelector('.stats-grid')?.textContent.includes('S23 Roundtrip 168gr'),
        { timeout: 10000 },
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect(await page.$eval('#simulationError', el => el.hasAttribute('hidden'))).toBe(true);
  });
});
