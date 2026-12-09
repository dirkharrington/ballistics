'use strict';
const { setupPageErrors, loadApp, waitForResults, setField } = require('./helpers.js');
setupPageErrors();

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
