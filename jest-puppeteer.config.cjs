const fs = require('fs');

const CHROME_CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const envExecutable = process.env.PUPPETEER_EXECUTABLE_PATH;
const executablePath = (envExecutable && fs.existsSync(envExecutable))
  ? envExecutable
  : CHROME_CANDIDATES.find(candidate => fs.existsSync(candidate));

module.exports = {
  server: {
    command: 'node scripts/e2e-server.cjs',
    port: 4173,
    host: '127.0.0.1',
    usedPortAction: 'kill',
    launchTimeout: 10000,
    debug: false,
  },
  launch: {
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
  },
};
