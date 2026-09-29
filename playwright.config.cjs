const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.TEST_BASE_URL || `http://127.0.0.1:${PORT}`;
const IS_CI = Boolean(process.env.CI);

module.exports = defineConfig({
  testDir: './tests',
  testMatch: ['**/*.spec.cjs'],
  // Vite transforms the large, lazy Home workspace on first demand. Running
  // multiple cold browser contexts against that transform makes timing tests
  // nondeterministic and does not reflect the production build.
  workers: 1,
  timeout: 120_000,
  expect: {
    timeout: 10_000,
  },
  // A stray test.only must not shrink the gate in CI; one retry absorbs a
  // cold dev server there without hiding a real failure (it is reported as flaky).
  forbidOnly: IS_CI,
  retries: IS_CI ? 1 : 0,
  reporter: IS_CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // The specs read English copy: the browser language drives onboarding,
      // and the harness passes the same language as Home Assistant's locale.
      use: { ...devices['Desktop Chrome'], locale: 'en-US' },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    // No hot reload: an edit made while the suite runs must not reset a page
    // in the middle of a test.
    env: { DISABLE_HMR: 'true' },
    url: BASE_URL,
    reuseExistingServer: !IS_CI,
    timeout: 120_000,
  },
});
