/** @jest-environment ./tests/helpers/jest-env-node.cjs */
const { readFileSync } = require('fs');
const { resolve } = require('path');

const html = readFileSync(resolve(__dirname, '../app/index.html'), 'utf-8');

const REQUIRED_PRELOADS = [
  '/fonts/rajdhani-400.woff2',
  '/fonts/rajdhani-600.woff2',
  '/fonts/share-tech-mono-400.woff2',
  '/fonts/orbitron.woff2',
];

describe('index.html aria-live regions', () => {
  test('contains #simStatus with aria-live="polite" and aria-atomic="true"', () => {
    expect(html).toContain('id="simStatus"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('class="sr-only"');
  });
});

describe('index.html font preloads', () => {
  test.each(REQUIRED_PRELOADS)('preloads %s with correct attributes', (href) => {
    const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `<link[^>]+rel=["']preload["'][^>]+href=["']${escaped}["'][^>]*>|` +
      `<link[^>]+href=["']${escaped}["'][^>]+rel=["']preload["'][^>]*>`
    );
    const match = html.match(re);
    expect(match).not.toBeNull();
    const tag = match[0];
    expect(tag).toContain('as="font"');
    expect(tag).toContain('type="font/woff2"');
    expect(tag).toContain('crossorigin');
  });
});

describe('PERF-24: index.html single module script entry', () => {
  test('contains exactly one <script type="module"> tag', () => {
    const matches = html.match(/<script\s+type=["']module["'][^>]*>/g) ?? [];
    expect(matches).toHaveLength(1);
    expect(matches[0]).toContain('ballistics.js');
  });
});

describe('ENH-5: profile bar, atmosphere/Eotvos controls, custom drag CSV & clean copy', () => {
  test('removes stale HTTPS server copy from #latitudeDeg tooltip and includes ENH-5 controls', () => {
    expect(html).not.toContain('requests over HTTPS');
    expect(html).toContain('id="profileBar"');
    expect(html).toContain('id="pressureHpa"');
    expect(html).toContain('id="humidityPercent"');
    expect(html).toContain('id="includeEotvos"');
    expect(html).toContain('id="cbDragCsv"');
    expect(html).toContain('id="eotvosColHeader"');
  });
});

describe('SEC-3: index.html Content-Security-Policy meta tag', () => {
  const cspMatch = html.match(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/i);

  test('includes a Content-Security-Policy <meta> tag', () => {
    expect(cspMatch).not.toBeNull();
  });

  test('enforces strict directives without unsafe-eval or frame-ancestors', () => {
    const tag = cspMatch[0];
    const contentMatch = tag.match(/content="([^"]*)"/i);
    expect(contentMatch).not.toBeNull();
    const policy = contentMatch[1];
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("worker-src 'self'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('frame-ancestors');
  });
});

describe('S26-7, S26-8, S26-9: accessibility & workflow controls', () => {
  test('every interactive <input> and <select> has an explicit <label for> or aria-label', () => {
    const labelFors = new Set([...html.matchAll(/<label[^>]+for=["']([^"']+)["']/gi)].map(m => m[1]));
    const controls = [...html.matchAll(/<(input|select)\b([^>]*)>/gi)];
    expect(controls.length).toBeGreaterThan(20);
    for (const [, , attrs] of controls) {
      if (/aria-hidden=["']true["']/i.test(attrs)) continue;
      const hasAriaLabel = /\baria-label=["'][^"']+["']/i.test(attrs);
      const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
      const hasLabelFor = idMatch ? labelFors.has(idMatch[1]) : false;
      expect(hasAriaLabel || hasLabelFor).toBe(true);
    }
  });

  test('exposes Sprint 26 Wave 3 sidebar, custom bullet, and tools controls', () => {
    for (const id of [
      'resetParamsBtn', 'atmoAdvancedGroup', 'coriolisAdvancedGroup',
      'atmoActiveBadge', 'coriolisActiveBadge',
      'cbTemplateSelect', 'cbUnitModeToggle',
      'dopeResetDistBtn', 'bcCalcPrefillBtn',
      'mvTruingTarget', 'bcTruingTarget', 'unitSwapBtn',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).not.toMatch(/<span[^>]*title=[^>]*>ℹ<\/span>/);
  });
});

describe('S26-10: quick-filter chip controls', () => {
  test('contains #bulletFilterChips toolbar with All, Selected, and Custom chips', () => {
    expect(html).toContain('id="bulletFilterChips"');
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Quick filter rounds"');
    expect(html).toContain('id="filterChipAll"');
    expect(html).toContain('id="filterChipSelected"');
    expect(html).toContain('id="filterChipCustom"');
  });
});
