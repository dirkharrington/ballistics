/** @jest-environment node */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function listDocFiles() {
  const files = [
    path.join(ROOT, 'README.md'),
    path.join(ROOT, 'CHANGELOG.md'),
    path.join(ROOT, 'contracts/CHANGELOG.md'),
  ];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) files.push(full);
    }
  }
  walk(path.join(ROOT, 'docs'));
  return files.sort();
}

describe('Documentation links, contract references, and CI workflow invariants (S27-9)', () => {
  test('all relative markdown links and doc/contract file paths in README, CHANGELOG, contracts/CHANGELOG, and docs/ exist', () => {
    const missing = [];
    for (const file of listDocFiles()) {
      const src = fs.readFileSync(file, 'utf8');
      const dir = path.dirname(file);
      const relFile = path.relative(ROOT, file);

      for (const match of src.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
        const rawTarget = match[1].trim().split(/\s+/)[0];
        if (!rawTarget || /^(https?:|mailto:|#)/i.test(rawTarget)) continue;
        const withoutHash = rawTarget.split('#')[0];
        if (!withoutHash) continue;
        const resolved = path.resolve(dir, withoutHash);
        if (!fs.existsSync(resolved)) {
          missing.push(`${relFile}: link target missing -> ${rawTarget}`);
        }
      }

      for (const match of src.matchAll(/`((?:contracts|docs)\/[a-zA-Z0-9_./-]+\.md)`(\s*\(removed\))?/g)) {
        if (match[2]) continue;
        const relTarget = match[1];
        if (!fs.existsSync(path.join(ROOT, relTarget))) {
          missing.push(`${relFile}: backticked path missing -> ${relTarget}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('BACKLOG.md S24-4 references contracts/adr-engine-drag-calibration.md instead of non-existent docs/adr/ path', () => {
    const backlog = fs.readFileSync(path.join(ROOT, 'BACKLOG.md'), 'utf8');
    const s24Section = backlog.slice(backlog.indexOf('### S24-4'), backlog.indexOf('### S24-4b'));
    expect(s24Section).toContain('contracts/adr-engine-drag-calibration.md');
    expect(s24Section).not.toContain('docs/adr/011-engine-drag-calibration.md');
  });

  test('ci.yml uploads frontend-dist in frontend-build and downloads it in e2e-smoke without rebuilding', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain('needs: [changes, frontend-build]');
    expect(ci).toContain('name: frontend-dist');
    expect(ci).toMatch(/uses:\s*actions\/upload-artifact@[0-9a-f]{40}/);
    expect(ci).toMatch(/uses:\s*actions\/download-artifact@[0-9a-f]{40}/);
    const e2eSection = ci.slice(ci.indexOf('  e2e-smoke:'), ci.indexOf('  # ── CodeQL SAST'));
    expect(e2eSection).not.toContain('npm run build');
  });
});
