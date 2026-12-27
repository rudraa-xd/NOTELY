const alias = { '^@/(.*)$': '<rootDir>/src/$1' };
const ignore = ['/node_modules/', '/android/'];

const uiPreset = require('jest-expo/android/jest-preset');

module.exports = {
  projects: [
    {
      displayName: 'data',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts'],
      testPathIgnorePatterns: ignore,
      transform: { '\\.[jt]sx?$': ['babel-jest', { caller: { name: 'metro', platform: 'android' } }] },
      transformIgnorePatterns: ['/node_modules/(?!(uuid|drizzle-orm|date-fns)/)'],
      moduleNameMapper: alias,
    },
    {
      displayName: 'ui',
      preset: 'jest-expo/android',
      setupFilesAfterEnv: ['<rootDir>/jest.setup-ui.js'],
      transformIgnorePatterns: uiPreset.transformIgnorePatterns.map((p) =>
        p.replace('(?!', '(?!uuid/|drizzle-orm/|date-fns/|'),
      ),
      testMatch: ['<rootDir>/src/**/__tests__/**/*.test.tsx'],
      testPathIgnorePatterns: ignore,
      moduleNameMapper: alias,
    },
  ],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/__tests__/**',
    '!src/core/contracts/**',
    '!src/**/testing/**',
  ],
};
