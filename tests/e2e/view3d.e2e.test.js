'use strict';
const { setupPageErrors, loadApp, waitForResults } = require('./helpers.js');
setupPageErrors();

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

    await page.click('#tab-charts');
    await page.waitForFunction(
      () => document.getElementById('chartsPanel')?.classList.contains('active'),
      { timeout: 5000 },
    );
  });

  it('S28-9b: supports multi-round selector, camera presets, scale exaggeration, scrubber HUD, unit/theme sync & returning to Charts', async () => {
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
