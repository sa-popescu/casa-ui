// @vitest-environment node

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HA_SHARED_HOUSE_CONFIGURATION_KEY,
  parseSharedHouseConfiguration,
} from './dashboardConfigurationRepository';
import { DASHBOARD_LAYOUT_STORAGE_VERSION } from './dashboardStorage';

// The Playwright suite runs against tests/fixtures/sample-home.json. Its stored
// layout is plain JSON, so a bump of the layout storage version would make the
// app reject it and every harness spec would fail on an empty Home. This says
// so here, in the unit suite, with the reason.
describe('Playwright fixture', () => {
  const snapshot = JSON.parse(
    readFileSync(new URL('../../tests/fixtures/sample-home.json', import.meta.url), 'utf8'),
  ) as Record<string, { value?: unknown } | undefined>;

  it('carries a shared configuration this version of the app accepts', () => {
    const stored = snapshot[`frontend/get_system_data:${HA_SHARED_HOUSE_CONFIGURATION_KEY}`]?.value;
    const document = parseSharedHouseConfiguration(stored);
    expect(document).not.toBeNull();
    expect(document?.dashboard.storageVersion).toBe(DASHBOARD_LAYOUT_STORAGE_VERSION);
  });
});
