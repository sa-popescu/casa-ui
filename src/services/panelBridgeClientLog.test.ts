import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import { sampleClientLogReport } from './clientLogProtocol.fixture';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeSharedDocuments.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();
const report = sampleClientLogReport();
const { route: _route, ...withoutRoute } = report;

// Every shape both ends must agree on: the parent refuses what the app would.
const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['one report', { type: 'casaui/client_log/report', reports: [report] }, true],
  ['twenty reports', { type: 'casaui/client_log/report', reports: Array(20).fill(report) }, true],
  ['a warning without stack or device', { type: 'casaui/client_log/report', reports: [{ ...report, level: 'warning', kind: 'bridge', stack: null, device: null }] }, true],
  ['a device label with diacritics', { type: 'casaui/client_log/report', reports: [{ ...report, device: 'Tabletă bucătărie' }] }, true],
  ['the list', { type: 'casaui/client_log/list' }, true],
  ['no reports', { type: 'casaui/client_log/report', reports: [] }, false],
  ['twenty-one reports', { type: 'casaui/client_log/report', reports: Array(21).fill(report) }, false],
  ['reports that are not a list', { type: 'casaui/client_log/report', reports: report }, false],
  ['an extra field on the call', { type: 'casaui/client_log/report', reports: [report], user_id: 'someone' }, false],
  ['an extra field on a report', { type: 'casaui/client_log/report', reports: [{ ...report, states: { 'lock.front': 'unlocked' } }] }, false],
  ['a missing field', { type: 'casaui/client_log/report', reports: [withoutRoute] }, false],
  ['a device that is neither text nor null', { type: 'casaui/client_log/report', reports: [{ ...report, device: 42 }] }, false],
  ['a route with a query', { type: 'casaui/client_log/report', reports: [{ ...report, route: '/settings?code=abc' }] }, false],
  ['an unknown kind', { type: 'casaui/client_log/report', reports: [{ ...report, kind: 'toast' }] }, false],
  ['a long message', { type: 'casaui/client_log/report', reports: [{ ...report, message: 'x'.repeat(501) }] }, false],
  ['a report over 4 KB', { type: 'casaui/client_log/report', reports: [{ ...report, message: 'ș'.repeat(400), stack: 'ț'.repeat(1800) }] }, false],
  ['a zero count', { type: 'casaui/client_log/report', reports: [{ ...report, count: 0 }] }, false],
  ['times in the wrong order', { type: 'casaui/client_log/report', reports: [{ ...report, first_seen: '2026-09-30T09:00:00.000Z' }] }, false],
  ['a list with a limit', { type: 'casaui/client_log/list', limit: 500 }, false],
  ['a clear command', { type: 'casaui/client_log/clear' }, false],
];

describe('panel bridge client error reports', () => {
  it('allows the two commands', () => {
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/client_log/report')).toBe(true);
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/client_log/list')).toBe(true);
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});
