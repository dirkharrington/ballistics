/** @jest-environment ./tests/helpers/jest-env-node.cjs */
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

  test('ci.yml runs e2e-smoke in parallel with frontend-build and deploys the exact dist/ that E2E tested', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const section = (start, end) => ci.slice(ci.indexOf(start), ci.indexOf(end));
    const buildSection = section('  frontend-build:', '  e2e-smoke:');
    const e2eSection = section('  e2e-smoke:', '  # ── CodeQL SAST');
    const deploySection = ci.slice(ci.indexOf('  deploy:'));

    // Neither job waits for another: each runs the shared path filter itself,
    // and E2E builds dist/ itself instead of waiting for the unit-test job.
    for (const s of [buildSection, e2eSection]) {
      expect(s).not.toMatch(/^    needs:/m);
      expect(s).toMatch(/uses: dorny\/paths-filter@[0-9a-f]{40}[^\n]*\n\s+id: filter\n\s+with:\n\s+filters: \.github\/path-filters\.yml/);
      expect(s).not.toContain('needs.changes.outputs');
    }
    expect(e2eSection).not.toContain('frontend-build');
    const buildAt = e2eSection.indexOf('npm run build');
    const e2eAt = e2eSection.indexOf('npm run test:e2e');
    const pagesAt = e2eSection.indexOf('upload-pages-artifact@');
    expect(buildAt).toBeGreaterThan(-1);
    // The Pages artifact is uploaded from the E2E job, after the smoke suite, from the same dist/.
    expect(e2eAt).toBeGreaterThan(buildAt);
    expect(pagesAt).toBeGreaterThan(e2eAt);
    expect(e2eSection).toMatch(/upload-pages-artifact@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+path: dist/);
    expect(buildSection).not.toContain('upload-pages-artifact');

    // Deploy still requires every gate.
    expect(deploySection).toContain('needs: [changes, frontend-build, e2e-smoke, codeql, trivy]');
    // ...and every path filter must agree, so a job that skipped its work can't stand in for a real run.
    for (const s of [buildSection, e2eSection]) {
      expect(s).toMatch(/^    outputs:\n(?:\s+#[^\n]*\n)*\s+frontend: \$\{\{ steps\.filter\.outputs\.frontend \}\}/m);
    }
    for (const need of ['changes', 'frontend-build', 'e2e-smoke']) {
      expect(deploySection).toContain(`needs.${need}.outputs.frontend == 'true'`);
    }
  });

  test('ci.yml restores node_modules only on an exact lockfile + Node match and then skips npm ci', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    for (const job of ['  frontend-build:', '  e2e-smoke:']) {
      const end = job === '  frontend-build:' ? '  e2e-smoke:' : '  # ── CodeQL SAST';
      const s = ci.slice(ci.indexOf(job), ci.indexOf(end));
      const cache = s.slice(s.indexOf('name: Cache node_modules'), s.indexOf('name: Cache npm download cache'));
      expect(cache).toContain('id: nm-cache');
      expect(cache).toContain('path: node_modules');
      expect(cache).toContain("hashFiles('package-lock.json')");
      // The Node version in the key comes from setup-node, not a second hard-coded copy.
      expect(cache).toContain('${{ steps.setup-node.outputs.node-version }}');
      expect(s).toMatch(/name: Set up Node\n\s+id: setup-node/);
      expect(cache).not.toContain('restore-keys');
      expect(s).toMatch(/name: Install\n\s+if: [^\n]*steps\.nm-cache\.outputs\.cache-hit != 'true'\n\s+run: npm ci/);
    }
  });

  test('mutation.yml runs one read-only job per stryker.config.mjs module on the CI Node version (TEST-1)', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/mutation.yml'), 'utf8');
    const config = fs.readFileSync(path.join(ROOT, 'stryker.config.mjs'), 'utf8');
    const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const block = config.match(/const MODULES = \{([\s\S]*?)\n\};/)[1];
    const keys = [...block.matchAll(/^\s+'?([a-z-]+)'?:/gm)].map((m) => m[1]);
    const matrix = wf.match(/module: \[([^\]]+)\]/)[1].split(',').map((k) => k.trim());
    expect(keys).toHaveLength(7);
    expect(matrix).toEqual(keys);
    expect(wf).toMatch(/STRYKER_MODULE: \$\{\{ matrix\.module \}\}/);
    expect(wf).toMatch(/^permissions:\n\s+contents: read\n/m);
    expect(wf.match(/^\s*permissions:/gm)).toHaveLength(1);
    expect(wf).not.toMatch(/:\s*write/);
    expect(wf).toMatch(/persist-credentials: false/);
    // node_modules is restore-only here: ci.yml builds and deploys from that cache.
    for (const step of wf.split(/\n\s+- /).filter((st) => /path: node_modules\n/.test(st))) {
      expect(step).toMatch(/uses: actions\/cache\/restore@[0-9a-f]{40}/);
    }
    expect(wf.split(/\n\s+- /).filter((st) => /path: node_modules\n/.test(st))).toHaveLength(1);
    expect(wf).not.toMatch(/pull_request|push:/);
    for (const uses of wf.match(/uses: \S+/g)) expect(uses).toMatch(/@[0-9a-f]{40}$/);
    const nodeVersions = (s) => [...s.matchAll(/node-version: '([^']+)'/g)].map((m) => m[1]);
    expect(new Set([...nodeVersions(ci), ...nodeVersions(wf)]).size).toBe(1);
  });

  test('the Stryker line range for app/tools.js still starts at MOA / MRAD and ends before the BC back-calculator (TEST-1)', () => {
    const config = fs.readFileSync(path.join(ROOT, 'stryker.config.mjs'), 'utf8');
    const [, from, to] = config.match(/'app\/tools\.js:(\d+)-(\d+)'/).map(Number);
    const lines = fs.readFileSync(path.join(ROOT, 'app/tools.js'), 'utf8').split('\n');
    expect(lines[from - 1]).toMatch(/^\/\/ ── MOA \/ MRAD /);
    expect(lines[to]).toMatch(/^\/\/ ── BC Back-Calculator /);
  });

  test('no test file uses the stock node environment, which reports no per-test coverage to Stryker (TEST-1)', () => {
    const offenders = [];
    (function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|ts|cjs|mjs)$/.test(entry.name) && /@jest-environment\s+node\b/.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(ROOT, full));
      }
    })(path.join(ROOT, 'tests'));
    expect(offenders).toEqual([]);
  });
});
