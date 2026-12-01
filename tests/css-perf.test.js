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

describe('printed DOPE card headers (S25-6)', () => {
  const printCss = css.slice(css.indexOf('@media print'));

  test('drops header letter-spacing in print so the hold column fits an A5 page', () => {
    expect(css.indexOf('@media print')).toBeGreaterThan(-1);
    expect(printCss).toMatch(/#dopeTable td\s*\{[^}]*letter-spacing\s*:\s*0\s*;/);
  });
});
