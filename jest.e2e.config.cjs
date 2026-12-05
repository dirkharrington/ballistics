module.exports = {
  preset: 'jest-puppeteer',
  testMatch: ['<rootDir>/tests/e2e/**/*.test.js'],
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  maxWorkers: 4,
  testTimeout: 30000,
};
