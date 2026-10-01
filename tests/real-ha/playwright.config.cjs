// Playwright configuration of the real Home Assistant suite, kept apart from
// the root playwright.config.cjs so the harness suite (tests/*.spec.cjs) is
// unchanged. The specs here are *.e2e.cjs, a name the root config does not
// match.
//
// Against the Home Assistant provision.cjs prepared (what CI does):
//   npx playwright test --config tests/real-ha/playwright.config.cjs
// Against dev-harness.html, without Docker (starts the Vite dev server):
//   CASAUI_E2E_TARGET=harness npx playwright test --config tests/real-ha/playwright.config.cjs

const path = require('node:path');
const { defineConfig, devices } = require('@playwright/test');
const { targetBaseUrl, targetKind } = require('./support/target.cjs');

const REPO_ROOT = path.resolve(__dirname, '../..');
const IS_CI = Boolean(process.env.CI);
const TARGET_KIND = targetKind();
const BASE_URL = targetBaseUrl();
const HARNESS_PORT = new URL(BASE_URL).port;

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: ['**/*.e2e.cjs'],
  // One Home Assistant, shared state (Home is generated once): one worker, in order.
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  forbidOnly: IS_CI,
  // A retry on a real Home Assistant would run against the state the failed
  // attempt left; a failure is reported as it happened.
  retries: 0,
  outputDir: path.join(REPO_ROOT, 'test-results/real-ha'),
  reporter: IS_CI
    ? [['list'], ['html', { open: 'never', outputFolder: path.join(REPO_ROOT, 'playwright-report/real-ha') }]]
    : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // en-US on purpose: the specs expect Romanian, which can then only come
      // from Home Assistant's server language. The width leaves the app its
      // labelled sidebar next to Home Assistant's own.
      use: { ...devices['Desktop Chrome'], locale: 'en-US', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer:
    TARGET_KIND === 'harness'
      ? {
          command: `npm run dev -- --port ${HARNESS_PORT}`,
          cwd: REPO_ROOT,
          env: { DISABLE_HMR: 'true' },
          url: BASE_URL,
          reuseExistingServer: !IS_CI,
          timeout: 120_000,
        }
      : undefined,
});
