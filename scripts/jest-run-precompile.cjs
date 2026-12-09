'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const WORKER_CODE = `
const fs = require('fs');
const { parentPort, workerData } = require('worker_threads');
const babelJest = require(workerData.babelJestPath);
const transformer = (babelJest.default || babelJest).createTransformer();

parentPort.on('message', task => {
  try {
    const src = fs.readFileSync(task.absPath, 'utf8');
    const out = transformer.process(src, task.absPath, {
      config: workerData.projectCfg,
      configString: '',
      instrument: task.instrument,
    });
    fs.writeFileSync(task.outPath, out.code, 'utf8');
    parentPort.postMessage({ ok: true });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: err && err.stack ? err.stack : String(err) });
  }
});
`;

function outKeyPath(dir, absPath, instrument) {
  const hash = crypto.createHash('sha1').update(absPath).digest('hex');
  return path.join(dir, `${hash}.${instrument ? 'cov' : 'raw'}.js`);
}

function collectFiles(rootDir) {
  const files = [];
  const appDir = path.join(rootDir, 'app');
  for (const name of fs.readdirSync(appDir)) {
    if (name.endsWith('.js')) files.push(`app/${name}`);
  }
  const physDir = path.join(rootDir, 'app/physics');
  for (const name of fs.readdirSync(physDir)) {
    if (name.endsWith('.ts') && !name.endsWith('.d.ts')) files.push(`app/physics/${name}`);
  }
  const physTestDir = path.join(rootDir, 'tests/physics');
  if (fs.existsSync(physTestDir)) {
    for (const name of fs.readdirSync(physTestDir)) {
      if (name.endsWith('.test.ts')) files.push(`tests/physics/${name}`);
    }
  }
  return files;
}

module.exports = async function jestRunPrecompile(globalConfig, projectConfig) {
  const cacheDisabled = (globalConfig && globalConfig.cache === false)
    || (projectConfig && projectConfig.cache === false)
    || process.argv.includes('--no-cache');
  if (!cacheDisabled) return;
  if (globalConfig && globalConfig.watch) return;

  const rootDir = (projectConfig && projectConfig.rootDir) || path.resolve(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const covSet = new Set((pkg.jest && pkg.jest.collectCoverageFrom) || []);
  const collectCov = Boolean(globalConfig && globalConfig.collectCoverage);

  const outDir = path.join(os.tmpdir(), `ballistics-jest-run-${process.pid}`);
  fs.mkdirSync(outDir, { recursive: true });
  process.env.BALLISTICS_RUN_COMPILED_DIR = outDir;
  globalThis.__JEST_RUN_COMPILED_DIR__ = outDir;

  const tasks = collectFiles(rootDir).map(relPath => {
    const absPath = path.resolve(rootDir, relPath);
    const instrument = collectCov && covSet.has(relPath);
    return {
      absPath,
      instrument,
      outPath: outKeyPath(outDir, absPath, instrument),
    };
  });

  const workerCount = Math.min(tasks.length, Math.max(2, Math.min(10, os.cpus().length - 2)));
  if (!process.env.NODE_ENV) process.env.NODE_ENV = 'test';
  const projectCfg = {
    rootDir,
    cwd: (projectConfig && projectConfig.cwd) || rootDir,
    coverageProvider: (projectConfig && projectConfig.coverageProvider) || 'babel',
  };
  const babelJestPath = require.resolve('babel-jest');

  let idx = 0;
  await Promise.all(
    Array.from({ length: workerCount }, () => new Promise((resolve, reject) => {
      const worker = new Worker(WORKER_CODE, {
        eval: true,
        env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
        workerData: { babelJestPath, projectCfg },
      });
      const dispatchNext = () => {
        if (idx >= tasks.length) {
          worker.terminate().then(() => resolve(), reject);
          return;
        }
        worker.postMessage(tasks[idx++]);
      };
      worker.on('message', msg => {
        if (!msg.ok) {
          worker.terminate().finally(() => reject(new Error(msg.error)));
          return;
        }
        dispatchNext();
      });
      worker.on('error', err => {
        worker.terminate().finally(() => reject(err));
      });
      dispatchNext();
    })),
  );
};
