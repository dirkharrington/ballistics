'use strict';

if (!process.env.BABEL_ENV && !process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

const path = require('path');
const { spawn } = require('child_process');
const { run: runJest } = require('jest');

const ROOT = path.resolve(__dirname, '..');

async function main() {
  const typecheck = spawn(process.execPath, [path.join(ROOT, 'scripts/typecheck.cjs')], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tcOut = '';
  typecheck.stdout.on('data', chunk => { tcOut += chunk; });
  typecheck.stderr.on('data', chunk => { tcOut += chunk; });

  const tcDone = new Promise((resolve, reject) => {
    typecheck.on('error', reject);
    typecheck.on('close', code => resolve({ code: code ?? 1, out: tcOut }));
  });

  const jestArgs = ['--coverage', ...process.argv.slice(2)];
  const [tc] = await Promise.all([
    tcDone,
    runJest(jestArgs),
  ]);

  if (tc.code !== 0) {
    if (tc.out.trim()) console.error(tc.out.trim());
    process.exitCode = tc.code;
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
