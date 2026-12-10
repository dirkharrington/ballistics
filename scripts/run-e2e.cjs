'use strict';

const fs = require('fs');
const Module = require('module');
const path = require('path');
const { performance } = require('perf_hooks');
const puppeteer = require('puppeteer');
const { startServer } = require('./e2e-server.cjs');

const E2E_DIR = path.resolve(__dirname, '../tests/e2e');
const HELPERS_PATH = path.join(E2E_DIR, 'helpers.js');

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

function createSuiteNode(suitePath) {
  return {
    path: suitePath,
    beforeAll: [],
    afterAll: [],
    beforeEach: [],
    afterEach: [],
    children: [],
  };
}

function runWithTimeout(fn, timeoutMs, label) {
  let timer;
  const work = Promise.resolve().then(fn);
  work.catch(() => {});
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Exceeded timeout of ${timeoutMs} ms for "${label}"`));
    }, timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function runSuiteTree(node, inheritedBeforeEach, inheritedAfterEach, failures) {
  let beforeAllErr = null;
  for (const hook of node.beforeAll) {
    try {
      await hook();
    } catch (err) {
      beforeAllErr = err;
      failures.push({ test: `${node.path || '(root)'} (beforeAll)`, err });
      break;
    }
  }

  const myBeforeEach = [...inheritedBeforeEach, ...node.beforeEach];
  const myAfterEach = [...node.afterEach, ...inheritedAfterEach];
  let passed = 0;
  let failed = beforeAllErr ? 1 : 0;

  try {
    if (!beforeAllErr) {
      for (const child of node.children) {
        if (child.kind === 'suite') {
          const sub = await runSuiteTree(child.node, myBeforeEach, myAfterEach, failures);
          passed += sub.passed;
          failed += sub.failed;
        } else {
          const fullName = node.path ? `${node.path} > ${child.name}` : child.name;
          let testErr = null;
          try {
            for (const hook of myBeforeEach) await hook();
            await runWithTimeout(() => child.fn(), child.timeoutMs, fullName);
          } catch (err) {
            testErr = err;
          }
          for (const hook of myAfterEach) {
            try {
              await hook();
            } catch (err) {
              if (!testErr) testErr = err;
            }
          }
          if (testErr) {
            failed++;
            failures.push({ test: fullName, err: testErr });
          } else {
            passed++;
          }
        }
      }
    }
  } finally {
    for (const hook of node.afterAll) {
      try {
        await hook();
      } catch (err) {
        failed++;
        failures.push({ test: `${node.path || '(root)'} (afterAll)`, err });
      }
    }
  }

  return { passed, failed };
}

function compileFileWrapper(code, filePath, extraParams = []) {
  return new Function(
    'exports',
    'require',
    'module',
    '__filename',
    '__dirname',
    ...extraParams,
    code,
  );
}

async function runE2eFile(filePath, helpersCode, expect, browser, useDefaultContext = false) {
  const relPath = path.relative(path.resolve(__dirname, '..'), filePath);
  const t0 = performance.now();
  const root = createSuiteNode('');
  let current = root;

  const describe = (name, fn) => {
    const suitePath = current.path ? `${current.path} > ${name}` : name;
    const child = createSuiteNode(suitePath);
    current.children.push({ kind: 'suite', node: child });
    const prev = current;
    current = child;
    try {
      fn();
    } finally {
      current = prev;
    }
  };
  const test = (name, fn, timeoutMs = 30000) => {
    current.children.push({ kind: 'test', name, fn, timeoutMs });
  };
  const it = test;
  const beforeAll = fn => { current.beforeAll.push(fn); };
  const afterAll = fn => { current.afterAll.push(fn); };
  const beforeEach = fn => { current.beforeEach.push(fn); };
  const afterEach = fn => { current.afterEach.push(fn); };

  const context = useDefaultContext
    ? browser.defaultBrowserContext()
    : await browser.createBrowserContext();
  const failures = [];
  let passed = 0;
  let failed = 0;

  try {
    const page = await context.newPage();

    const helpersModule = { exports: {} };
    const helpersRequire = Module.createRequire(HELPERS_PATH);
    compileFileWrapper(helpersCode, HELPERS_PATH, ['beforeAll', 'afterEach', 'expect', 'page'])(
      helpersModule.exports,
      helpersRequire,
      helpersModule,
      HELPERS_PATH,
      E2E_DIR,
      beforeAll,
      afterEach,
      expect,
      page,
    );

    const fileRequire = Module.createRequire(filePath);
    const customRequire = id => {
      if (id === './helpers.js' || id === './helpers') return helpersModule.exports;
      return fileRequire(id);
    };

    const source = fs.readFileSync(filePath, 'utf8');
    const suiteModule = { exports: {} };
    compileFileWrapper(source, filePath, [
      'describe', 'test', 'it', 'beforeAll', 'afterAll', 'beforeEach', 'afterEach',
      'expect', 'page', 'browser',
    ])(
      suiteModule.exports,
      customRequire,
      suiteModule,
      filePath,
      path.dirname(filePath),
      describe,
      test,
      it,
      beforeAll,
      afterAll,
      beforeEach,
      afterEach,
      expect,
      page,
      browser,
    );

    const res = await runSuiteTree(root, [], [], failures);
    passed = res.passed;
    failed = res.failed;
  } catch (err) {
    failed++;
    failures.push({ test: `${relPath} (load)`, err });
  }

  return {
    relPath,
    elapsedMs: Math.round(performance.now() - t0),
    passed,
    failed,
    failures,
  };
}

function launchBrowser(executablePath) {
  return puppeteer.launch({
    headless: true,
    defaultViewport: { width: 1280, height: 900 },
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
  });
}

const E2E_WEIGHTS = [
  'features.e2e.test.js',
  'physics-los.e2e.test.js',
  'sweep.e2e.test.js',
  'ux.e2e.test.js',
  'tabs.e2e.test.js',
  'app.e2e.test.js',
];

function e2eOrder(name) {
  const idx = E2E_WEIGHTS.indexOf(name);
  return idx === -1 ? E2E_WEIGHTS.length : idx;
}

function assignBrowser(idx, browsers) {
  const n = browsers.length;
  if (n <= 1) return browsers[0];
  const round = Math.floor(idx / n);
  const pos = idx % n;
  return browsers[round % 2 === 0 ? pos : n - 1 - pos];
}

async function main() {
  const tStart = performance.now();
  const executablePath = resolveExecutablePath();
  const port = Number(process.env.E2E_PORT || 0);
  const browserCount = Math.max(1, Number(process.env.E2E_BROWSERS || 2));

  const launchPromise = Promise.allSettled([
    startServer(port),
    ...Array.from({ length: browserCount }, () => launchBrowser(executablePath)),
  ]);
  const { expect } = require('expect');
  const helpersCode = fs.readFileSync(HELPERS_PATH, 'utf8');
  const [serverResult, ...browserResults] = await launchPromise;

  const browsers = [];
  for (const r of browserResults) {
    if (r.status === 'fulfilled') browsers.push(r.value);
  }

  if (serverResult.status === 'rejected' || browsers.length < browserCount) {
    await Promise.all(browsers.map(b => b.close().catch(() => {})));
    if (serverResult.status === 'fulfilled') {
      await new Promise(resolve => serverResult.value.server.close(resolve));
    }
    const errResult = [serverResult, ...browserResults].find(r => r.status === 'rejected');
    throw errResult.reason;
  }

  const { server, baseUrl } = serverResult.value;

  try {
    globalThis.__E2E_BASE_URL__ = baseUrl;
    const files = fs.readdirSync(E2E_DIR)
      .filter(name => name.endsWith('.e2e.test.js'))
      .sort((a, b) => e2eOrder(a) - e2eOrder(b) || a.localeCompare(b))
      .map(name => path.join(E2E_DIR, name));

    const results = await Promise.all(
      files.map((f, idx) => runE2eFile(f, helpersCode, expect, assignBrowser(idx, browsers), idx < browsers.length)),
    );

    let passedSuites = 0;
    let passedTests = 0;
    let failedTests = 0;

    for (const r of results) {
      passedTests += r.passed;
      failedTests += r.failed;
      if (r.failed === 0 && r.failures.length === 0) {
        passedSuites++;
        console.log(`PASS ${r.relPath} (${r.passed} tests, ${r.elapsedMs} ms)`);
      } else {
        console.error(`FAIL ${r.relPath} (${r.passed} passed, ${r.failed} failed, ${r.elapsedMs} ms)`);
        for (const f of r.failures) {
          console.error(`  ● ${f.test}\n    ${f.err && f.err.stack ? f.err.stack : f.err}`);
        }
      }
    }

    const elapsedSec = ((performance.now() - tStart) / 1000).toFixed(3);
    console.log(`\nTest Suites: ${passedSuites} passed, ${results.length} total`);
    console.log(`Tests:       ${passedTests} passed, ${passedTests + failedTests} total`);
    console.log(`Time:        ${elapsedSec} s`);

    if (failedTests > 0 || passedSuites !== results.length || passedTests === 0) {
      process.exitCode = 1;
    }
  } finally {
    await Promise.all(browsers.map(b => b.close().catch(() => {})));
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
