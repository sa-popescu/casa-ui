// ESLint flat config: recommended JS and TypeScript rules, plus the React
// hooks rules (rules-of-hooks fails the build, exhaustive-deps warns).
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'node_modules/',
      'test-results/',
      'playwright-report/',
      'dev-fixtures/',
      'custom_components/',
      '.i18n-work/',
      '.tmp-*/',
      '.casaui-deploy/',
      // Worktrees of this very repository, made for work in parallel.
      '.claude/',
      // A Python virtual environment, should one be made inside the worktree.
      '.venv/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx,js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Animations go through LazyMotion (src/motion/MotionProvider.tsx):
      // `m.div`, not `motion.div`, which would bring every feature back
      // into the first download.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'framer-motion',
              importNames: ['motion'],
              message: 'Use `m` from framer-motion (LazyMotion, see src/motion/MotionProvider.tsx).',
            },
          ],
        },
      ],
      // Unused code is reported as warnings here; TypeScript's noUnused checks
      // are the gate. A leading underscore marks a deliberately unused name.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    // Node-side files: configs, scripts and the Playwright specs (CommonJS).
    files: ['*.{js,cjs,mjs,ts}', 'scripts/**/*.{js,mjs,cjs}', 'tests/**/*.cjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Specs also run callbacks inside the page (page.evaluate), with browser globals.
    files: ['tests/**/*.cjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
