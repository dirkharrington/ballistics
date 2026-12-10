/** @jest-environment ./tests/helpers/jest-env-node.cjs */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkUnusedLocals } = require('../scripts/check-unused-locals.cjs');

const ROOT = path.resolve(__dirname, '..');

describe('S27-1: static hygiene & CI filter gates', () => {
  test('app/*.js contains zero unused local bindings or parameters', () => {
    const res = checkUnusedLocals();
    expect(res).toEqual({ ok: true, diagnostics: [] });
  });

  test('checkUnusedLocals catches an unused local declaration in a JS file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's27-unused-'));
    const file = path.join(dir, 'sample.js');
    fs.writeFileSync(file, 'const UNUSED_X = 1;\nexport const OK = 2;\n');
    try {
      const res = checkUnusedLocals([file]);
      expect(res.ok).toBe(false);
      expect(res.diagnostics.some(line => line.includes('UNUSED_X') && line.includes('TS6133'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('.github/path-filters.yml includes knip.config.ts, tsconfig.node.json, physics-tables-projection.cjs and the CI files, and every filter step uses it', () => {
    const filters = fs.readFileSync(path.join(ROOT, '.github/path-filters.yml'), 'utf8');
    for (const entry of ["'knip.config.ts'", "'tsconfig.node.json'", "'physics-tables-projection.cjs'", "'scripts/**'",
      "'.github/workflows/ci.yml'", "'.github/path-filters.yml'"]) {
      expect(filters).toContain(entry);
    }
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const filterSteps = ci.match(/uses: dorny\/paths-filter@[^\n]*\n(?:\s+id: filter\n)?\s+with:\n\s+filters: [^\n]+/g) || [];
    expect(filterSteps).toHaveLength(3); // changes, frontend-build, e2e-smoke
    for (const step of filterSteps) expect(step).toMatch(/filters: \.github\/path-filters\.yml$/);
  });
});
