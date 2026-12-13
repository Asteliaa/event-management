import neostandard from 'neostandard'
import globals from 'globals'
import nodePlugin from 'eslint-plugin-n'

export default [
  { ignores: ['client/**', 'coverage/**', 'node_modules/**', '_to_delete/**', 'e2e/node_modules/**', 'e2e/playwright-report/**', 'e2e/test-results/**'] },
  ...neostandard(),
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    plugins: { n: nodePlugin },
    rules: {
      'n/prefer-node-protocol': 'error',
      'no-console': 'error'
    }
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { sourceType: 'module' }
  },
  {
    files: ['tests/**/*.js'],
    languageOptions: { globals: { ...globals.jest } }
  },
  {
    // сам логгер и служебные скрипты (миграции, сид, CLI) пишут в консоль осознанно
    files: ['src/logger.js', 'scripts/**/*.js', 'e2e/**/*.js', 'docs/diagrams/*.js'],
    rules: { 'no-console': 'off' }
  }
]
