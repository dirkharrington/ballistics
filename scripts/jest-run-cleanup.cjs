'use strict';

const fs = require('fs');

module.exports = async function jestRunCleanup() {
  const dir = globalThis.__JEST_RUN_COMPILED_DIR__ || process.env.BALLISTICS_RUN_COMPILED_DIR;
  delete globalThis.__JEST_RUN_COMPILED_DIR__;
  delete process.env.BALLISTICS_RUN_COMPILED_DIR;
  if (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
