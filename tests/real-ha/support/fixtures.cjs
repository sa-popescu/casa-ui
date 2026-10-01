// The suite's `test`: Playwright's, plus
//   target     where it runs (support/target.cjs), one per worker;
//   appErrors  watched on every test's page from before it loads; the test
//              fails when Casa UI reported anything broken in the browser.

const base = require('@playwright/test');
const { createTarget } = require('./target.cjs');
const { unexpectedErrors, watchAppErrors } = require('./appErrors.cjs');

const test = base.test.extend({
  target: [
    // Playwright reads the fixtures a function uses from its first parameter.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(createTarget());
    },
    { scope: 'worker' },
  ],
  appErrors: [
    async ({ page }, use, testInfo) => {
      const errors = await watchAppErrors(page);
      await use(errors);
      if (errors.length > 0) {
        await testInfo.attach('casa-ui-browser-errors.txt', { body: errors.join('\n'), contentType: 'text/plain' });
      }
      base.expect(
        unexpectedErrors(errors),
        'Casa UI reported errors in the browser (see casa-ui-browser-errors.txt; KNOWN_BENIGN in support/appErrors.cjs lists accepted ones)',
      ).toEqual([]);
    },
    { auto: true },
  ],
});

module.exports = { test, expect: base.expect };
