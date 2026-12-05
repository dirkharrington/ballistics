module.exports = {
  preset: 'jest-puppeteer',
  testMatch: ['<rootDir>/tests/e2e/**/*.test.js'],
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  testTimeout: 30000,
};
