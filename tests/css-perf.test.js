'use strict';

const { readFileSync, readdirSync } = require('fs');
const { resolve } = require('path');

const appDir = resolve(__dirname, '../app');
const css = readFileSync(resolve(appDir, 'ballistics.css'), 'utf-8');
const html = readFileSync(resolve(appDir, 'index.html'), 'utf-8');

// Extract all declarations for a given selector from the stylesheet.
// Returns the block text between the matching { ... } pair.
function blockFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped + '\\s*\\{([^}]*)\\}');
  const m = re.exec(css);
  return m ? m[1] : '';
}

describe('.chart-panel content-visibility (PERF-10)', () => {
  const block = blockFor('.chart-panel');

  test('.chart-panel block exists', () => {
    expect(block).not.toBe('');
  });

  test('has content-visibility: auto', () => {
    expect(block).toMatch(/content-visibility\s*:\s*auto/);
  });

  test('has contain-intrinsic-block-size with auto keyword and px value', () => {
    expect(block).toMatch(/contain-intrinsic-block-size\s*:\s*auto\s+\d+px/);
  });
});

describe('.chart-wrap canvas touch-action (PERF-11)', () => {
  const block = blockFor('.chart-wrap canvas');

  test('.chart-wrap canvas block exists', () => {
    expect(block).not.toBe('');
  });

  test('has touch-action: none', () => {
    expect(block).toMatch(/touch-action\s*:\s*none/);
  });
});

describe('CSS compositor & paint hygiene (PERF-25)', () => {
  test('body::before promotes scanline overlay onto an isolated compositor layer', () => {
    const block = blockFor('body::before');
    expect(block).toMatch(/contain\s*:\s*strict/);
    expect(block).toMatch(/will-change\s*:\s*transform/);
  });

  test('no rule uses transition: all', () => {
    expect(css).not.toMatch(/transition\s*:\s*all\b/i);
  });

  test('.bullet-card::before animates transform instead of layout width', () => {
    const block = blockFor('.bullet-card::before');
    expect(block).toMatch(/transition\s*:\s*transform\b/);
    expect(block).not.toMatch(/transition\s*:\s*width\b/);
  });

  test('mobile breakpoints override contain-intrinsic-block-size on .chart-panel', () => {
    expect(css).toMatch(/@media\s*\(max-width:\s*900px\)[\s\S]*?\.chart-panel\s*\{\s*contain-intrinsic-block-size:\s*auto\s+\d+px;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*500px\)[\s\S]*?\.chart-panel\s*\{\s*contain-intrinsic-block-size:\s*auto\s+\d+px;/);
  });

  test('#dataTable uses table-layout: fixed', () => {
    const block = blockFor('#dataTable');
    expect(block).toMatch(/table-layout\s*:\s*fixed/);
  });

  test('prefers-reduced-motion disables .empty-state .crosshair-big svg animation', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.empty-state\s+\.crosshair-big\s+svg[\s\S]*?animation\s*:\s*none/);
  });

  test('dead .retry-btn rules are absent (PERF-34)', () => {
    expect(css).not.toMatch(/\.retry-btn\b/);
  });
});

describe('CSS token & rule hygiene (CLN-4)', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // Inline custom properties set via element style attributes in JS
  const INLINE_CSS_VARS = new Set(['--bullet-color']);

  function extractDeclaredTokens(selectorRe) {
    const tokens = new Set();
    const match = selectorRe.exec(cssNoComments);
    if (!match) return tokens;
    const declRe = /(?:^|[;\s])(--[a-zA-Z0-9_-]+)\s*:/g;
    let m;
    while ((m = declRe.exec(match[1])) !== null) {
      tokens.add(m[1]);
    }
    return tokens;
  }

  function extractVarRefs(text) {
    const refs = new Set();
    const re = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      refs.add(m[1]);
    }
    return refs;
  }

  const rootTokens = extractDeclaredTokens(/:root\s*\{([^}]*)\}/);
  const lightTokens = extractDeclaredTokens(/\[data-theme=["']?light["']?\]\s*\{([^}]*)\}/);

  test('zero undefined var(--*) references in app/ballistics.css', () => {
    const cssRefs = extractVarRefs(cssNoComments);
    const undefinedRefs = [...cssRefs].filter(
      (name) => !rootTokens.has(name) && !INLINE_CSS_VARS.has(name),
    );
    expect(undefinedRefs).toEqual([]);
  });

  test('every [data-theme="light"] custom property exists in :root', () => {
    const orphanLightTokens = [...lightTokens].filter((name) => !rootTokens.has(name));
    expect(orphanLightTokens).toEqual([]);
  });

  test('zero unused :root custom properties across app/', () => {
    // Scan CSS, HTML, and JS in app/ because shared theme tokens like --accent2 are consumed by app/tools.js
    const appSources = [cssNoComments, html];
    for (const entry of readdirSync(appDir)) {
      if (entry.endsWith('.js')) {
        appSources.push(readFileSync(resolve(appDir, entry), 'utf-8'));
      }
    }
    const allRefs = extractVarRefs(appSources.join('\n'));
    const unusedRoot = [...rootTokens].filter((name) => !allRefs.has(name));
    expect(unusedRoot).toEqual([]);
    expect(css).not.toMatch(/--(?:green|orange|blue|purple)\b/);
  });

  test('zero unused @keyframes in app/ballistics.css', () => {
    const keyframeRe = /@keyframes\s+([a-zA-Z0-9_-]+)/g;
    const keyframes = [];
    let m;
    while ((m = keyframeRe.exec(cssNoComments)) !== null) {
      keyframes.push(m[1]);
    }
    expect(keyframes.length).toBeGreaterThan(0);
    const unused = keyframes.filter(
      (name) => !new RegExp(`animation(?:-name)?\\s*:[^;]*\\b${name}\\b`).test(cssNoComments),
    );
    expect(unused).toEqual([]);
  });

  test('dead pulse-border keyframe and .bullet-custom-item selector are absent', () => {
    expect(css).not.toMatch(/pulse-border/);
    expect(css).not.toMatch(/\.bullet-custom-item\b/);
  });

  test('.status-pill and .dope-dist-input rules are defined and orphan Bootstrap classes are absent', () => {
    expect(blockFor('.status-pill')).not.toBe('');
    expect(blockFor('.dope-dist-input')).not.toBe('');
    expect(html).not.toMatch(/\bform-(?:control|label|text)\b/);
  });
});

describe('Sprint 26 Wave 1 layout & mobile controls (S26-1, S26-2, S26-4)', () => {
  test('.tools-panel.active scrolls independently with min-height: 0 and flex: 1', () => {
    const block = blockFor('.tools-panel.active');
    expect(block).toMatch(/display\s*:\s*flex/);
    expect(block).toMatch(/flex-direction\s*:\s*column/);
    expect(block).toMatch(/flex\s*:\s*1/);
    expect(block).toMatch(/min-height\s*:\s*0/);
    expect(block).toMatch(/overflow-y\s*:\s*auto/);
  });

  test('@media (max-width: 500px) keeps .header-status visible and hides only .status-pill', () => {
    const m = /@media\s*\(max-width:\s*500px\)\s*\{([\s\S]*?)\n\}/.exec(css);
    expect(m).not.toBeNull();
    const mq = m[1];
    expect(mq).not.toMatch(/\.header-status\s*\{\s*display\s*:\s*none/);
    expect(mq).toMatch(/\.header-status\s+\.status-pill\s*\{\s*display\s*:\s*none/);
  });

  test('.sidebar-tools constrains height and scrolls when expanded', () => {
    const block = blockFor('.sidebar-tools');
    expect(block).toMatch(/max-height\s*:/);
    expect(block).toMatch(/overflow-y\s*:\s*auto/);
  });

  test('desktop media query hides .sidebar-drawer-header', () => {
    expect(css).toMatch(/@media\s*\(min-width:\s*901px\)[\s\S]*?\.sidebar-drawer-header[\s\S]*?display\s*:\s*none/);
  });

  test('index.html exposes mobile drawer close/ARIA attributes and readout headers', () => {
    expect(html).toContain('id="sidebarCloseBtn"');
    expect(html).toContain('aria-controls="sidebar"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('<th>Elev</th>');
    expect(html).toContain('id="readoutSpinHeader"');
    expect(html).toContain('id="readoutCorHeader"');
  });
});

describe('Sprint 26 Wave 2 ARIA tabs, compute progress & button reset (S26-5, S26-6)', () => {
  test('.tab resets button background and border while keeping bottom border indicator', () => {
    const block = blockFor('.tab');
    expect(block).toMatch(/background\s*:\s*none/);
    expect(block).toMatch(/border\s*:\s*none/);
  });

  test('prefers-reduced-motion disables computePulse animation', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.compute-progress\.active::after[\s\S]*?animation\s*:\s*none/);
  });

  test('index.html exposes WAI-ARIA tabs, export menu roles, and #computeProgress', () => {
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('id="computeProgress"');
    expect(html).toContain('aria-haspopup="menu"');
  });
});

describe('Sprint 26 Wave 3 sidebar, custom bullet & tools styles (S26-7, S26-8, S26-9)', () => {
  test('invalid field border highlights use var(--danger) token', () => {
    expect(css).toMatch(/\[aria-invalid="true"\]\s*\{[\s\S]*?border-color\s*:\s*var\(--danger\)/);
  });

  test('.info-tip tooltip and .param-accordion classes are styled cleanly', () => {
    expect(blockFor('.info-tip')).not.toBe('');
    expect(blockFor('.param-accordion')).not.toBe('');
    expect(blockFor('.dope-dist-chip')).not.toBe('');
    expect(blockFor('.tool-swap-btn')).not.toBe('');
  });
});
