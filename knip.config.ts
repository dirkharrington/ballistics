import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: [
    'app/index.html',
    'app/sw.js',
    'app/physics/engine.worker.ts',
  ],
  project: [
    'app/**/*.{js,ts}',
    '!app/data/**',
    '!app/fonts/**',
    '!app/public/**',
  ],
  jest: {
    config: ['package.json'],
    entry: [
      'tests/**/*.test.{js,ts}',
      'tests/__mocks__/**/*.js',
      'tests/fixtures/**/*.{js,json}',
      'tests/helpers/**/*.{js,cjs}',
    ],
  },
  vite: {
    config: ['vite.config.mjs'],
  },
  // `@jest-environment` docblocks name this file from the Jest rootDir; knip resolves
  // docblock paths from each test file instead (TEST-1).
  ignoreUnresolved: ['./tests/helpers/jest-env-node.cjs'],
  // Transitive dep of babel-jest used by scripts/jest-run-precompile.cjs
  ignoreDependencies: ['babel-plugin-istanbul'],
};

export default config;
