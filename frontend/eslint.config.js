import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'deps', '.vite', 'test-results', 'playwright-report']),
  // Unused components superseded by pages/ImportPage.jsx, pending removal.
  globalIgnores([
    'src/components/importPipeline.jsx',
    'src/components/resolverPlayground.jsx',
    'src/components/songsInput.jsx',
  ]),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // `import React` is harmless with the automatic JSX runtime.
      'no-unused-vars': ['error', { varsIgnorePattern: '^React$', caughtErrorsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['tests/**/*.js', 'e2e/**/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Playwright fixtures take a callback named `use`.
    files: ['e2e/**/*.js'],
    rules: { 'react-hooks/rules-of-hooks': 'off', 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
])
