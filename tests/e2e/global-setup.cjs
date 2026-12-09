'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const puppeteer = require('puppeteer');
const { startServer } = require('../../scripts/e2e-server.cjs');

const CHROME_CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

function resolveExecutablePath() {
  const envExecutable = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envExecutable && fs.existsSync(envExecutable)) return envExecutable;
  return CHROME_CANDIDATES.find(candidate => fs.existsSync(candidate));
}

module.exports = async function globalSetup() {
  const executablePath = resolveExecutablePath();
  const port = Number(process.env.E2E_PORT || 0);

  const [serverResult, browserResult] = await Promise.allSettled([
    startServer(port),
    puppeteer.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
        '--disable-default-apps',
        '--metrics-recording-only',
        '--mute-audio',
      ],
    }),
  ]);

  if (serverResult.status === 'rejected' || browserResult.status === 'rejected') {
    if (browserResult.status === 'fulfilled') {
      await browserResult.value.close().catch(() => {});
    }
    if (serverResult.status === 'fulfilled') {
      await new Promise(resolve => serverResult.value.server.close(resolve));
    }
    throw serverResult.status === 'rejected' ? serverResult.reason : browserResult.reason;
  }

  const { server, baseUrl } = serverResult.value;
  const browser = browserResult.value;
  const stateFile = path.join(os.tmpdir(), `ballistics-e2e-${process.pid}.json`);

  fs.writeFileSync(stateFile, JSON.stringify({
    wsEndpoint: browser.wsEndpoint(),
    baseUrl,
  }));

  process.env.E2E_STATE_FILE = stateFile;
  globalThis.__E2E_STATE__ = { browser, server, stateFile };
};
