'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, 'app');
const TSC_BIN = path.join(ROOT, 'node_modules', '.bin', 'tsc');
const UNUSED_DIAG_RE = /error TS6(133|192|196|198|199|205):/;

function defaultFiles() {
  return fs.readdirSync(APP_DIR)
    .filter(name => name.endsWith('.js'))
    .sort()
    .map(name => path.join(APP_DIR, name));
}

function checkUnusedLocals(files = defaultFiles()) {
  const res = spawnSync(TSC_BIN, [
    '--ignoreConfig',
    '--noEmit',
    '--skipLibCheck',
    '--allowJs',
    '--checkJs',
    '--strict', 'false',
    '--noUnusedLocals',
    '--noUnusedParameters',
    '--target', 'ES2022',
    '--module', 'ESNext',
    '--moduleResolution', 'Bundler',
    ...files,
  ], {
    cwd: ROOT,
    encoding: 'utf8',
  });

  if (res.error) throw res.error;

  const output = `${res.stdout || ''}\n${res.stderr || ''}`;
  const diagnostics = output
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => UNUSED_DIAG_RE.test(line));

  return { ok: diagnostics.length === 0, diagnostics };
}

if (require.main === module) {
  const { ok, diagnostics } = checkUnusedLocals();
  if (!ok) {
    console.error(diagnostics.join('\n'));
    process.exit(1);
  }
}

module.exports = { checkUnusedLocals };
