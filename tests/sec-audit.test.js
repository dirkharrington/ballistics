/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, 'app');
const AUDIT_DOC_PATH = path.join(ROOT, 'docs/sec2-innerHTML-audit.md');

function walkAppSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkAppSourceFiles(full));
    } else if (/\.(js|ts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out.sort();
}

describe('SEC-2 & istanbul-ignore security audit invariants (S27-8)', () => {
  const appFiles = walkAppSourceFiles(APP_DIR);

  test('app/ contains zero document.write calls and zero innerHTML = "" clears', () => {
    for (const file of appFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT, file);
      expect({ rel, hasDocWrite: /\bdocument\.write\s*\(/.test(src) })
        .toEqual({ rel, hasDocWrite: false });
      expect({ rel, hasEmptyClear: /\.innerHTML\s*=\s*['"]\s*['"]/.test(src) })
        .toEqual({ rel, hasEmptyClear: false });
    }
  });

  test('every istanbul ignore directive carries an explicit rationale and total count is bounded <= 17', () => {
    let total = 0;
    const missingRationale = [];
    for (const file of appFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT, file);
      const matches = src.match(/\/\*[\s\S]*?\*\//g) || [];
      for (const comment of matches) {
        if (!/istanbul\s+ignore/.test(comment)) continue;
        total += 1;
        if (!/^\/\*\s*istanbul\s+ignore\s+(?:next|if|else)\s+--\s+\S/.test(comment)) {
          missingRationale.push(`${rel}: ${comment}`);
        }
      }
    }
    expect(missingRationale).toEqual([]);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(17);
  });

  test('docs/sec2-innerHTML-audit.md matches the exact set of HTML sink modules in app/', () => {
    const sinkModules = appFiles
      .filter(file => {
        const src = fs.readFileSync(file, 'utf8');
        return /\.(innerHTML|outerHTML)\s*=|\.insertAdjacentHTML\s*\(/.test(src);
      })
      .map(file => path.relative(ROOT, file).replace(/\\/g, '/'))
      .sort();

    const auditDoc = fs.readFileSync(AUDIT_DOC_PATH, 'utf8');
    const documented = [...auditDoc.matchAll(/^### `(app\/[^`]+)`/gm)]
      .map(m => m[1])
      .sort();

    expect(documented).toEqual(sinkModules);
  });
});
