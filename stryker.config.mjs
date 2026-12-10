// Mutation testing (TEST-1): StrykerJS on the safety modules, run nightly by
// .github/workflows/mutation.yml and on demand with `npm run test:mutation`.
// Not part of the PR gate: a full run takes far longer than the unit suite.
// The baseline score and how to use it are recorded in BACKLOG.md (TEST-1).

const MODULES = {
  engine: 'app/physics/engine.ts',
  io: 'app/io.js',
  'url-state': 'app/url-state.js',
  'custom-bullets': 'app/custom-bullets.js',
  'import-migrate': 'app/import-migrate.js',
  'drag-csv': 'app/drag-csv.js',
  // DOPE code only: MOA/MRAD, unit conversion, interpolation and the DOPE card.
  tools: 'app/tools.js:17-358',
};

// STRYKER_MODULE=<key> mutates one module, with its own incremental file and report
// folder. The nightly workflow runs one job per module: the full run took 96 minutes
// on 14 local cores, which would exceed GitHub's 6-hour job limit on a 4-vCPU runner.
const only = process.env.STRYKER_MODULE || undefined;
if (only !== undefined && !(only in MODULES)) {
  throw new Error(`STRYKER_MODULE must be one of: ${Object.keys(MODULES).join(', ')}`);
}
const suffix = only ? `-${only}` : '';

export default {
  testRunner: 'jest',
  jest: {
    projectType: 'custom',
    // Reuse the package.json Jest config (transform, mocks, jsdom).
    configFile: 'package.json',
    enableFindRelatedTests: true,
  },
  // Run only the tests that cover each mutant.
  coverageAnalysis: 'perTest',
  mutate: only ? [MODULES[only]] : Object.values(MODULES),
  // Static mutants (module-level constants) need a full suite run each; skip them.
  ignoreStatic: true,
  incremental: true,
  incrementalFile: `reports/stryker-incremental${suffix}.json`,
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: `reports/mutation${suffix}/mutation.html` },
  jsonReporter: { fileName: `reports/mutation${suffix}/mutation.json` },
  // Stryker rewrites tsconfig.json paths in its sandbox through the TypeScript JS API,
  // which TypeScript 7 (native compiler) does not ship. The rewrite isn't needed here:
  // tsconfig.json only has relative in-repo paths, and Jest strips types with Babel
  // without reading it. Naming a file that doesn't exist makes Stryker skip the step.
  tsconfigFile: 'stryker-skip-tsconfig-rewrite.json',
  // Stryker does not read .gitignore: keep local agent state, build output and
  // caches out of its sandbox copy.
  ignorePatterns: ['.claude', 'coverage', 'dist', '.jest-cache', 'reports'],
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
  // Report only; the nightly job records the score instead of failing on it.
  thresholds: { high: 80, low: 60, break: null },
  timeoutMS: 10000,
};
