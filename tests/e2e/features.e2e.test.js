'use strict';
const { setupPageErrors, loadApp, waitForResults, openCustomBulletForm, setField } = require('./helpers.js');
setupPageErrors();

describe('unit system toggle', () => {
  beforeAll(async () => {
    await loadApp();
    await waitForResults(1);
  });

  test('toggles between METRIC and IMPERIAL, updating the toggle label and unit labels', async () => {
    // Initial state: METRIC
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

// ── Multi-bullet comparison (TEST-6) ─────────────────────────────────────────

describe('multi-bullet comparison', () => {
  test('selecting a third bullet card shows 2 stat cards; deselecting reverts to 1', async () => {
    await loadApp();
    await waitForResults(1);

    // The first card is active from loadApp. Activate the third card.
    const thirdActive = await page.$eval(
      '.bullet-card:nth-of-type(3)',
      el => el.classList.contains('active'),
    );
    expect(thirdActive).toBe(false);

    await page.click('.bullet-card:nth-of-type(3)');
    await waitForResults(2);

    const statCount = await page.$$eval('.stat-card', cards => cards.length);
    expect(statCount).toBe(2);

    // Both active bullet names appear in the stats grid
    const [bullet1Name, bullet3Name] = await page.$$eval(
      '.bullet-card.active',
      cards => cards.map(c => c.querySelector('.bullet-name')?.textContent?.trim() ?? ''),
    );
    const statsText = await page.$eval('.stats-grid', el => el.textContent);
    expect(statsText).toContain(bullet1Name);
    expect(statsText).toContain(bullet3Name);

    // Deselect the third bullet
    await page.click('.bullet-card:nth-of-type(3)');
    await page.waitForFunction(
      () => document.querySelectorAll('.bullet-card.active').length === 1,
      { timeout: 5000 },
    );
    // Wait for the re-simulation to complete and stat cards to settle at exactly 1
    await page.waitForFunction(
      () => document.querySelectorAll('.stat-card').length === 1,
      { timeout: 10000 },
    );

    const statCountAfter = await page.$$eval('.stat-card', cards => cards.length);
    expect(statCountAfter).toBe(1);
  });
});

// ── S23-5: custom bullet, JSON export/import, theme persistence ───────────────

async function submitCustomBullet({ name, shortName = 'S23', weight = '175', bcG1 = '0.505', bcG7 = '0.26', diameter = '0.308', mv = '2650' }) {
  const fields = {
    '#cbName': name, '#cbShortName': shortName, '#cbBulletWeightGrains': weight,
    '#cbBcG1': bcG1, '#cbBcG7': bcG7, '#cbBulletDiameterInches': diameter, '#cbMuzzleVelocityFps': mv,
  };
  for (const [sel, val] of Object.entries(fields)) {
    if (val) await page.type(sel, val);
  }
  await page.$eval('#customBulletSaveBtn', el => el.scrollIntoView({ block: 'center' }));
  await page.click('#customBulletSaveBtn');
}

describe('S23-5a custom bullet form', () => {
  it('S23-5a: creates a custom bullet and runs a simulation', async () => {
    await loadApp(true);
    await openCustomBulletForm();
    await submitCustomBullet({ name: 'S23 Custom 175gr' });
    await page.waitForSelector('#customBulletForm[hidden]', { timeout: 3000 });

    // Bullet appears in the list
    await page.waitForSelector('.bullet-card--custom', { timeout: 3000 });
    const names = await page.$$eval('.bullet-card--custom', cards => cards.map(c => c.textContent));
    expect(names.some(t => t.includes('S23 Custom 175gr'))).toBe(true);

    // Select it and wait for a simulation
    await page.$eval('.bullet-card--custom', el => el.scrollIntoView({ block: 'center' }));
    await page.click('.bullet-card--custom');
    await page.waitForFunction(
      () => document.querySelector('.bullet-card--custom')?.classList.contains('active'),
      { timeout: 3000 },
    );
    await waitForResults(2);

    const width = await page.$eval('#dropChart', c => c.width);
    expect(width).toBeGreaterThan(0);
    expect(await page.$eval('.stats-grid', el => el.textContent)).toContain('S23 Custom 175gr');
  });

  it('S23-5a: blocks save when name is empty', async () => {
    await loadApp(true);
    await openCustomBulletForm();
    const before = await page.$$eval('.bullet-card--custom', cards => cards.length);

    await submitCustomBullet({ name: '' });

    const err = await page.$eval('#cbName-error', el => ({
      text: el.textContent, visible: el.offsetParent !== null && getComputedStyle(el).display !== 'none',
    }));
    expect(err.text).toMatch(/required/i);
    expect(err.visible).toBe(true);
    expect(await page.$eval('#customBulletForm', el => el.hasAttribute('hidden'))).toBe(false);
    expect(await page.$$eval('.bullet-card--custom', cards => cards.length)).toBe(before);
  });
});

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

  it('S23-5b: JSON export produces a downloadable link', async () => {
    await loadApp(true);
    await waitForResults(1);

    const exported = await captureJsonExport();
    expect(exported.href.startsWith('blob:')).toBe(true);
    expect(exported.download).toBe('trajectory.json');
    const parsed = JSON.parse(exported.text);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].points.length).toBeGreaterThan(0);
  });

  it('S23-5b: JSON import restores bullet state', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');

    // Create a known custom bullet, run a simulation and capture the export
    await loadApp(true);
    await openCustomBulletForm();
    await submitCustomBullet({ name: 'S23 Roundtrip 168gr', shortName: 'RT168', weight: '168', mv: '2600' });
    await page.waitForSelector('.bullet-card--custom', { timeout: 3000 });
    await page.$eval('.bullet-card--custom', el => el.scrollIntoView({ block: 'center' }));
    await page.click('.bullet-card--custom');
    await waitForResults(2);
    const exported = await captureJsonExport();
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

describe('S23-5c theme persistence', () => {
  it('S23-5c: theme is persisted across reload', async () => {
    await loadApp(true);
    // The theme lives on <html data-theme>, persisted in localStorage `bv_theme`
    const theme = () => page.$eval('html', el => el.getAttribute('data-theme'));
    const before = await theme();
    await page.click('#themeToggle');
    const after = await theme();
    expect(after).not.toBe(before);
    expect(await page.evaluate(() => localStorage.getItem('bv_theme'))).toBe(after);

    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.bullet-card', { timeout: 10000 });
    expect(await theme()).toBe(after);
  });
});

// ── S24-3: Sprint 23 feature smoke tests ──────────────────────────────────────

describe('S24-3 Sprint 23 features', () => {
  it('S24-3a: MV temperature sensitivity shows an Effective MV line', async () => {
    await loadApp(true);
    await waitForResults(1);
    expect(await page.$eval('.stats-grid', el => el.textContent)).not.toContain('Effective MV');

    await setField('#temperature', '30');
    await setField('#mvSens', '1');
    await page.waitForFunction(
      () => document.querySelector('.stats-grid')?.textContent.includes('Effective MV'),
      { timeout: 15000 },
    );
    expect(await page.$eval('.stats-grid', el => el.textContent)).toContain('Effective MV');
  });

  it('S24-3b: transonic / subsonic markers appear on the stat card', async () => {
    await loadApp(true);
    await waitForResults(1);
    const text = await page.$eval('.stats-grid', el => el.textContent);
    expect(/Mach 1\.[02]/.test(text) || text.includes('Beyond max range')).toBe(true);
    expect(text).toContain('transonic');
    expect(text).toContain('subsonic');
  });

  it('S24-3c: DOPE table shows a Clicks column for the chosen click value', async () => {
    await loadApp(true);
    await waitForResults(1);
    await page.click('#tab-tools');
    await page.waitForFunction(
      () => document.getElementById('toolsPanel')?.classList.contains('active')
        && document.querySelectorAll('#dopeTable tbody tr').length > 0,
      { timeout: 10000 },
    );
    await setField('#clickValue', '0.5moa');
    await page.waitForFunction(
      () => [...document.querySelectorAll('#dopeTable th')].some(th => th.textContent.includes('Clicks')),
      { timeout: 5000 },
    );
    const headings = await page.$$eval('#dopeTable th', ths => ths.map(t => t.textContent));
    expect(headings.some(h => h.includes('Clicks'))).toBe(true);
    expect(await page.$eval('#dopeTable', el => el.parentElement.parentElement.textContent)).toMatch(/½ MOA|0\.5 MOA/i);
  });

  it('S24-3d: MV truing solves a numeric trued MV', async () => {
    await loadApp(true);
    await waitForResults(1);
    await page.click('#tab-tools');
    await page.waitForFunction(
      () => document.getElementById('toolsPanel')?.classList.contains('active'),
      { timeout: 10000 },
    );
    await page.waitForSelector('#truingCalc', { visible: true });
    await setField('#truingRange', '500');
    await setField('#truingDrop', '120');
    await page.click('#truingCalc');
    await page.waitForFunction(
      () => document.getElementById('truingResult')?.style.display !== 'none'
        || document.getElementById('truingError')?.textContent,
      { timeout: 15000 },
    );
    expect(await page.$eval('#truingError', el => el.textContent)).toBe('');
    const mvText = await page.$eval('#truingMV', el => el.textContent);
    expect(mvText).toMatch(/^\d+(\.\d+)?\s*\S+/);
    expect(Number.parseFloat(mvText)).toBeGreaterThan(0);
  });
});
