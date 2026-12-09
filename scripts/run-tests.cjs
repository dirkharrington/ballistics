'use strict';

const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const JEST_BIN = require.resolve('jest/bin/jest');

function runParallel() {
  const typecheck = spawn(process.execPath, [path.join(ROOT, 'scripts/typecheck.cjs')], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tcOut = '';
  typecheck.stdout.on('data', chunk => { tcOut += chunk; });
  typecheck.stderr.on('data', chunk => { tcOut += chunk; });

  const jestArgs = ['--coverage', ...process.argv.slice(2)];
  const jestProc = spawn(process.execPath, [JEST_BIN, ...jestArgs], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  const tcDone = new Promise((resolve, reject) => {
    typecheck.on('error', reject);
    typecheck.on('close', code => resolve({ code: code ?? 1, out: tcOut }));
  });
  const jestDone = new Promise((resolve, reject) => {
    jestProc.on('error', reject);
    jestProc.on('close', code => resolve(code ?? 1));
  });

  return Promise.all([tcDone, jestDone]).then(([tc, jestCode]) => {
    if (tc.code !== 0) {
      if (tc.out.trim()) console.error(tc.out.trim());
      process.exit(tc.code);
    }
    if (jestCode !== 0) {
      process.exit(jestCode);
    }
  });
}

runParallel().catch(err => {
  console.error(err);
  process.exit(1);
});
