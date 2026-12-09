module.exports = {
  globalSetup: '<rootDir>/tests/e2e/global-setup.cjs',
  globalTeardown: '<rootDir>/tests/e2e/global-teardown.cjs',
  testEnvironment: '<rootDir>/tests/e2e/puppeteer-env.cjs',
  transform: {},
  testMatch: ['<rootDir>/tests/e2e/**/*.test.js'],
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  maxWorkers: 5,
  testTimeout: 30000,
};
