'use strict';

const BASE_URL = globalThis.__E2E_BASE_URL__ || 'http://127.0.0.1:4173/ballistics/';

/** Attach per-suite pageerror/console.error tracking and assert zero errors after each test. */
function setupPageErrors() {
  const pageErrors = [];
  const consoleErrors = [];

  beforeAll(async () => {
    await page.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-color-scheme', value: 'dark' },
    ]);
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
  });

  afterEach(() => {
    const capturedPageErrors = [...pageErrors];
    const capturedConsoleErrors = [...consoleErrors];
    pageErrors.length = 0;
    consoleErrors.length = 0;
    expect(capturedPageErrors).toEqual([]);
    expect(capturedConsoleErrors).toEqual([]);
  });
}

/** Navigate to the app on a clean first-visit state and wait for bullet cards. */
async function loadApp(clean = true) {
  if (clean && page.url().startsWith(BASE_URL)) {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.bullet-card', { timeout: 10000 });
}

/** Wait until #resultsContainer is visible with >= minStats cards and rendered canvases. */
async function waitForResults(minStats = 1) {
  await page.waitForFunction(
    (min) => {
      const rc = document.getElementById('resultsContainer');
      if (!rc || getComputedStyle(rc).display === 'none') return false;
      const stats = document.querySelectorAll('.stat-card');
      if (stats.length < min) return false;
      const canvases = document.querySelectorAll('canvas');
      return canvases.length >= 5 && [...canvases].every(c => c.width > 0 && c.height > 0);
    },
    { timeout: 15000 },
    minStats
  );
}

/** Open the custom bullet form and wait until it becomes visible. */
async function openCustomBulletForm() {
  await page.$eval('#addCustomBulletBtn', el => el.scrollIntoView({ block: 'center' }));
  await page.click('#addCustomBulletBtn');
  await page.waitForSelector('#customBulletForm:not([hidden])', { timeout: 3000 });
}

/** Set an input/select value and fire input + change so the app reacts. */
async function setField(selector, value) {
  await page.$eval(selector, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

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

module.exports = {
  BASE_URL,
  setupPageErrors,
  loadApp,
  waitForResults,
  openCustomBulletForm,
  setField,
  tableRangeAndDrop,
};
