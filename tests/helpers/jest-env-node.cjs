'use strict';

// Node test environment for files that opt out of jsdom with a `@jest-environment` docblock.
//
// A docblock overrides the config-level `testEnvironment`, which is the only place
// Stryker's Jest runner swaps in its own environment. Without this file, the
// node-environment suites would report no per-test coverage to Stryker and
// `npm run test:mutation` would stop at its dry run (TEST-1). Outside Stryker this is
// exactly `jest-environment-node`; Stryker is loaded only inside its worker processes.

const { TestEnvironment } = require('jest-environment-node');

module.exports = process.env.STRYKER_MUTATOR_WORKER
  ? require('@stryker-mutator/jest-runner').mixinJestEnvironment(TestEnvironment)
  : TestEnvironment;
