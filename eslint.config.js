import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores([
    'dist/**',
    'src/editor/vendor/**',
    'coverage/**',
    'test-results/**',
    '**/.venv*/**',
    'backend/.aws-sam/**',
    'website_review/**',
    'multiplayer/.wrangler/**',
    'multiplayer/dist/**',
    'multiplayer/coverage/**',
  ]),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // Component identifiers are capitalized; Framer Motion intentionally
      // exposes the lowercase `motion` namespace used directly in JSX.
      'no-unused-vars': ['error', { varsIgnorePattern: '^(?:[A-Z_]|motion$)' }],
    },
  },
  {
    files: ['ops/cloudfront_*.js'],
    languageOptions: {
      sourceType: 'script',
    },
    rules: {
      // CloudFront Functions discover this required entry point by name.
      'no-unused-vars': ['error', { varsIgnorePattern: '^(handler|[A-Z_])', caughtErrorsIgnorePattern: '^_' }],
    },
  },
  {
    // Cloudflare Worker + Durable Object runtime (workerd).
    files: ['multiplayer/src/**/*.js'],
    languageOptions: {
      globals: { ...globals.serviceworker, WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly' },
    },
  },
  {
    files: ['multiplayer/scripts/**/*.mjs', 'multiplayer/test/**/*.js', 'multiplayer/vitest.config.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
])
