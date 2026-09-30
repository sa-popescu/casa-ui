import type { ClientLogReport } from './clientLogProtocol';

/** A valid client error report for tests, with the given fields replaced. */
export function sampleClientLogReport(overrides: Partial<ClientLogReport> = {}): ClientLogReport {
  return {
    level: 'error',
    kind: 'crash',
    message: 'TypeError: Cannot read properties of undefined',
    stack: 'at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)',
    version: '0.1.0-beta.29',
    route: '/settings/advanced',
    user_agent: 'Chrome 131 / Android 14',
    device: null,
    count: 2,
    first_seen: '2026-09-30T08:00:00.000Z',
    last_seen: '2026-09-30T08:05:00.000Z',
    ...overrides,
  };
}
