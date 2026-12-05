/** @jest-environment node */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkUnusedLocals } = require('../scripts/check-unused-locals.cjs');

const ROOT = path.resolve(__dirname, '..');

describe('S27-1: static hygiene & CI filter gates', () => {
  test('app/mach.js removes dead FPS_PER_MPS binding', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/mach.js'), 'utf8');
    expect(src).not.toContain('FPS_PER_MPS');
  });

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

  test('.github/workflows/ci.yml includes knip.config.ts, tsconfig.node.json, and physics-tables-projection.cjs in paths-filter', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain("'knip.config.ts'");
    expect(ci).toContain("'tsconfig.node.json'");
    expect(ci).toContain("'physics-tables-projection.cjs'");
    expect(ci).toContain("'scripts/**'");
  });
});
