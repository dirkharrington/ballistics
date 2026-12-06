/** @jest-environment node */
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

  test('compare-mode charts are taller on small phones (S25-4)', () => {
    expect(css).toMatch(/@media\s*\(max-width:\s*500px\)\s*\{[^@]*?\.chart-wrap\.chart-wrap-compare\s*\{\s*height:\s*var\(--chart-h\);/);
  });

  test('#dataTable uses table-layout: fixed', () => {
    const block = blockFor('#dataTable');
    expect(block).toMatch(/table-layout\s*:\s*fixed/);
  });

  test('prefers-reduced-motion disables .empty-state .crosshair-big svg animation', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.empty-state\s+\.crosshair-big\s+svg[\s\S]*?animation\s*:\s*none/);
  });

  test('prefers-reduced-motion disables #sidebar and .sidebar-backdrop transitions', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?#sidebar,\s*\.sidebar-backdrop[\s\S]*?transition\s*:\s*none/);
  });

  test('dead .retry-btn rules are absent (PERF-34)', () => {
    expect(css).not.toMatch(/\.retry-btn\b/);
  });
});

describe('Range card print isolation (S25-12)', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

  // Bodies of every `@media print { ... }` block, found by brace matching.
  const printBlocks = [];
  for (const m of cssNoComments.matchAll(/@media\s+print\s*\{/g)) {
    const start = m.index + m[0].length;
    let depth = 1;
    let i = start;
    for (; i < cssNoComments.length && depth > 0; i++) {
      if (cssNoComments[i] === '{') depth++;
      else if (cssNoComments[i] === '}') depth--;
    }
    printBlocks.push(cssNoComments.slice(start, i - 1));
  }
  const rangeCardBlock = printBlocks.find(b => b.includes('html.print-range-card')) ?? '';

  test('CSS-RC1: a print block shows #rangeCard and hides every other card under the class', () => {
    expect(rangeCardBlock).toMatch(/html\.print-range-card\s+#rangeCard\s*\{[^}]*display\s*:\s*block\s*!important/);
    expect(rangeCardBlock).toMatch(
      /html\.print-range-card\s+\.tool-card:not\(#rangeCard\)\s*\{[^}]*display\s*:\s*none\s*!important/);
  });

  test('CSS-RC1: every selector in the range card print block is scoped to the class', () => {
    const selectors = [...rangeCardBlock.matchAll(/([^{}]+)\{[^}]*\}/g)]
      .flatMap(m => m[1].split(','))
      .map(s => s.trim());
    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.filter(s => !s.startsWith('html.print-range-card '))).toEqual([]);
  });

  test('range card print repeats the header, keeps rows whole and lifts the scroll cap', () => {
    expect(rangeCardBlock).toMatch(/#rangeCardTable\s+thead\s*\{[^}]*display\s*:\s*table-header-group/);
    expect(rangeCardBlock).toMatch(/#rangeCardTable\s+tr\s*\{[^}]*break-inside\s*:\s*avoid/);
    expect(rangeCardBlock).toMatch(/#rangeCardTableWrap\s*\{[^}]*max-height\s*:\s*none\s*!important/);
  });

  test('CSS-RC2: the default DOPE print rule is still present', () => {
    expect(printBlocks.some(b =>
      /\.tool-card:not\(#dopeCard\)\s*\{\s*display\s*:\s*none\s*!important/.test(b))).toBe(true);
  });

  test('CSS-RC3: print-only rows are hidden on screen and shown in the range card print', () => {
    expect(blockFor('.range-card-table .range-card-print-only')).toMatch(/display\s*:\s*none/);
    expect(rangeCardBlock).toMatch(
      /#rangeCardTable\s+\.range-card-print-only\s*\{[^}]*display\s*:\s*table-row/);
  });

  test('UX-DOPE-WIND-SIGN: the legend is hidden while the empty message shows', () => {
    expect(css).toMatch(/#rangeCardEmpty:not\(\[hidden\]\)\s*~\s*#rangeCardLegend\s*\{\s*display\s*:\s*none/);
  });

  test('UX-DOPE-WIND-SIGN: print headers wrap so the imperial table fits A5 unshrunk', () => {
    expect(rangeCardBlock).toMatch(/#rangeCardTable\s+thead\s+th\s*\{\s*white-space\s*:\s*normal/);
  });

  test('CSS-RC3: print replaces the standalone title and conditions with the repeating header row', () => {
    expect(rangeCardBlock).toMatch(
      /#rangeCardTitle,\s*html\.print-range-card\s+#rangeCardConditions\s*\{\s*display\s*:\s*none\s*!important/);
  });

  test('CSS-RC3: long sections and their continuation rows start a new printed page', () => {
    expect(rangeCardBlock).toMatch(
      /\.range-card-continued-row,\s*html\.print-range-card\s+#rangeCardTable\s+\.range-card-section--long:not\(\[data-bullet-index="0"\]\)\s*\{\s*break-before\s*:\s*page/);
  });

  test('CSS-RC4: note rows are full-contrast italics and no range card rule uses the dim colour', () => {
    const note = blockFor('.range-card-note-row td');
    expect(note).toMatch(/(^|;)\s*color\s*:\s*var\(--text\)\s*(;|$)/);
    expect(note).toMatch(/font-style\s*:\s*italic/);
    const rules = [...cssNoComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(m => /\.range-card|#rangeCard/.test(m[1]));
    expect(rules.length).toBeGreaterThan(10);
    expect(rules.filter(m => m[2].includes('var(--text-dim)')).map(m => m[1].trim())).toEqual([]);
  });

  test('printed headings and print-only rows wrap instead of widening the table', () => {
    expect(rangeCardBlock).toMatch(
      /\.range-card-print-only\s+td,\s*html\.print-range-card\s+#rangeCardTable\s+\.range-card-bullet-row\s+th\s*\{[^}]*white-space\s*:\s*normal/);
  });

  test('only the column header sticks, and range cells and headings are not letter-spaced', () => {
    const block = blockFor('.range-card-table tbody th');
    expect(block).toMatch(/position\s*:\s*static/);
    expect(block).toMatch(/letter-spacing\s*:\s*normal/);
    expect(blockFor('.range-card-table thead th')).toMatch(/position\s*:\s*sticky/);
  });

  // WCAG 2.x relative luminance contrast of two #rrggbb colours.
  function contrast(a, b) {
    const lum = hex => [1, 3, 5]
      .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  test.each([
    ['dark', /:root\s*\{([^}]*)\}/],
    ['light', /\[data-theme=["']?light["']?\]\s*\{([^}]*)\}/],
  ])('range card text colours reach 4.5:1 on the %s panel', (_theme, themeRe) => {
    const tokens = themeRe.exec(cssNoComments)[1];
    const colour = name => new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`).exec(tokens)[1];
    expect(cssNoComments).toMatch(
      /\.range-card-table thead th,\s*\.range-card-table tbody th\[scope="row"\],\s*#rangeCard \.tool-note\s*\{\s*color\s*:\s*var\(--text\)/);
    expect(blockFor('.range-card-bullet-row th')).toMatch(/color\s*:\s*var\(--accent\)/);
    for (const name of ['--text', '--accent']) {
      expect(contrast(colour(name), colour('--panel'))).toBeGreaterThanOrEqual(4.5);
    }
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

describe('printed DOPE card headers (S25-6)', () => {
  const printCss = css.slice(css.indexOf('@media print'));

  test('drops header letter-spacing in print so the hold column fits an A5 page', () => {
    expect(css.indexOf('@media print')).toBeGreaterThan(-1);
    expect(printCss).toMatch(/#dopeTable td\s*\{[^}]*letter-spacing\s*:\s*0\s*;/);
  });
});

describe('dark theme contrast (A11Y-DARK-CONTRAST)', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = /:root\s*\{([^}]*)\}/.exec(cssNoComments)[1];
  const colour = name => new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`).exec(tokens)[1];

  function contrast(a, b) {
    const lum = hex => [1, 3, 5]
      .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  test.each(['--bg', '--bg2', '--bg3', '--panel'])('secondary text reaches 4.5:1 on %s', background => {
    expect(contrast(colour('--text-dim'), colour(background))).toBeGreaterThanOrEqual(4.5);
  });

  test('secondary text stays dimmer than body text', () => {
    expect(contrast(colour('--text'), colour('--panel')))
      .toBeGreaterThan(contrast(colour('--text-dim'), colour('--panel')));
  });

  test('placeholders use the secondary text colour at full opacity', () => {
    const block = blockFor('::placeholder');
    expect(block).toMatch(/(^|;)\s*color\s*:\s*var\(--text-dim\)/);
    expect(block).toMatch(/opacity\s*:\s*1\s*;/);
  });

  test('the recent-combinations disclosure marker uses the secondary text colour', () => {
    expect(blockFor('#recentCombos > summary::before')).toMatch(/(^|;)\s*color\s*:\s*var\(--text-dim\)/);
  });
});

describe('two-bullet DOPE card print (UX-DOPE-PRINT)', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const printStart = cssNoComments.indexOf('@media print');
  const screenCss = cssNoComments.slice(0, printStart);
  const printCss = cssNoComments.slice(printStart);

  test('the stacked tables are hidden on screen', () => {
    expect(screenCss).toMatch(/#dopePrintStack\s*\{\s*display\s*:\s*none\s*;?\s*\}/);
  });

  test('print shows a filled stack in place of the side-by-side table', () => {
    expect(printCss).toMatch(/#dopePrintStack:not\(:empty\)\s*\{\s*display\s*:\s*block/);
    expect(printCss).toMatch(
      /#dopePrintStack:not\(:empty\)\s*\+\s*#dopeTableWrap\s*\{\s*display\s*:\s*none/);
    expect(printCss).toMatch(/#dopePrintStack table\s*\{[^}]*break-inside\s*:\s*avoid/);
    // The adjacent-sibling rule depends on this order, with nothing in between.
    expect(html).toMatch(/<div id="dopePrintStack"><\/div>\s*<div id="dopeTableWrap"/);
  });

  test('stacked tables share the print cell style and headings wrap', () => {
    expect(printCss).toMatch(
      /#dopePrintStack th,\s*#dopePrintStack td,\s*#dopeTable th,\s*#dopeTable td\s*\{[^}]*padding/);
    expect(printCss).toMatch(/#dopePrintStack th,\s*#dopeTable th\s*\{\s*white-space\s*:\s*normal/);
    expect(printCss).toMatch(
      /#dopePrintStack th\[colspan\],\s*#dopeTable th\[colspan\]\s*\{\s*overflow-wrap\s*:\s*anywhere/);
  });
});

describe('S28-3 3D view panel layout, touch-action & print hiding', () => {
  test('view3d canvas sets touch-action: none and @media print hides #view3dPanel', () => {
    const canvasBlock = blockFor('.view3d-viewport canvas');
    expect(canvasBlock).toMatch(/touch-action\s*:\s*none/);
    const printIdx = css.indexOf('@media print');
    expect(css.slice(printIdx)).toMatch(/#view3dPanel[\s\S]*?display\s*:\s*none\s*!important/);
  });
});
