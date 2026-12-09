'use strict';

const fs = require('fs');

module.exports = async function globalTeardown() {
  const state = globalThis.__E2E_STATE__;
  if (!state) return;

  const { browser, server, stateFile } = state;
  delete globalThis.__E2E_STATE__;

  try {
    if (browser) {
      await browser.close();
    }
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (stateFile) {
      fs.rmSync(stateFile, { force: true });
    }
  }
};
