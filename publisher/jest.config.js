/**
 * Mesma configuração do backend (ver docs/decisions/0015-framework-de-testes.md):
 * ts-jest no modo ESM, e o moduleNameMapper porque o código importa './x.js' e o arquivo é './x.ts'.
 */

/** @type {import('ts-jest').JestConfigWithTsJest} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: {
    '^(\.{1,2}/.*)\.js$': '$1',
  },
}
