'use strict';

const path = require('path');
const { spawn } = require('child_process');
const { defaultFiles, resolveTscBin, UNUSED_DIAG_RE, UNUSED_ARGS } = require('./check-unused-locals.cjs');

const ROOT = path.resolve(__dirname, '..');
const TSC_BIN = resolveTscBin();

function runTsc(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(TSC_BIN, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { out += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, out }));
  });
}

async function runTypecheck() {
  const [appTs, nodeTs, unusedJs] = await Promise.all([
    runTsc(['-p', 'tsconfig.json']),
    runTsc(['-p', 'tsconfig.node.json']),
    runTsc([...UNUSED_ARGS, ...defaultFiles()]),
  ]);

  const errors = [];
  if (appTs.code !== 0) errors.push(appTs.out.trim());
  if (nodeTs.code !== 0) errors.push(nodeTs.out.trim());
  const unusedDiags = unusedJs.out
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => UNUSED_DIAG_RE.test(line));
  if (unusedDiags.length > 0) errors.push(unusedDiags.join('\n'));

  return {
    code: errors.length > 0 ? 1 : 0,
    out: errors.filter(Boolean).join('\n'),
  };
}

if (require.main === module) {
  runTypecheck().then(res => {
    if (res.code !== 0) {
      if (res.out) console.error(res.out);
      process.exit(res.code);
    }
  });
}

module.exports = { runTypecheck };
