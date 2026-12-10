'use strict';

if (!process.env.BABEL_ENV && !process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

const { run: runJest } = require('jest');
const { runTypecheck } = require('./typecheck.cjs');

async function main() {
  const jestArgs = ['--coverage', ...process.argv.slice(2)];
  const [tc] = await Promise.all([
    runTypecheck(),
    runJest(jestArgs),
  ]);

  if (tc.code !== 0) {
    if (tc.out) console.error(tc.out);
    process.exitCode = tc.code;
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
