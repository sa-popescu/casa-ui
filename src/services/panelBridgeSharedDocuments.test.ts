import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeCameraChannel.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = match[1].replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(
    `${source}\nreturn { isValidWsMessage, wsErrorMessage, ALLOWED_WS_TYPES, PANEL_BRIDGE_CAPABILITIES, HaDashboardBuilderPanel };`,
  ) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    wsErrorMessage: (error: unknown) => string;
    ALLOWED_WS_TYPES: Set<string>;
    PANEL_BRIDGE_CAPABILITIES: readonly string[];
    HaDashboardBuilderPanel: new () => HTMLElement & Record<string, unknown>;
  };
  return factory();
}

const bridge = loadBridge();
const FINGERPRINT = '0f'.repeat(32);

const house = {
  schema: 'premium-home-house-configuration',
  version: 1,
  revision: 2,
  updatedAt: '2026-09-30T08:00:00.000Z',
  updatedByUserId: 'owner-1',
  dashboard: { storageVersion: 14, sections: [], widgets: [] },
  security: {},
  rooms: {},
};
const apps = {
  schema: 'casaui-app-configurations',
  version: 1,
  revision: 3,
  updatedAt: '2026-09-30T08:00:00.000Z',
  updatedByUserId: 'owner-1',
  apps: {},
};
const history = {
  schema: 'premium-home-dashboard-revision-history',
  version: 1,
  updatedAt: '2026-09-30T08:00:00.000Z',
  entries: [],
};

describe('panel bridge shared documents', () => {
  it('allows the two commands and advertises them', () => {
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/config/get')).toBe(true);
    expect(bridge.ALLOWED_WS_TYPES.has('casaui/config/set')).toBe(true);
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('shared_documents');
  });

  it('passes a read of one of the three documents, and nothing more', () => {
    for (const document of ['shared_house', 'dashboard_revisions', 'app_configurations']) {
      expect(bridge.isValidWsMessage({ type: 'casaui/config/get', document })).toBe(true);
    }
    for (const message of [
      { type: 'casaui/config/get' },
      { type: 'casaui/config/get', document: 'premium-home.shared-house.v1' },
      { type: 'casaui/config/get', document: '__proto__' },
      { type: 'casaui/config/get', document: 'constructor' },
      { type: 'casaui/config/get', document: 'shared_house', user_id: 'someone' },
      { type: 'casaui/config/list' },
    ]) {
      expect(bridge.isValidWsMessage(message)).toBe(false);
    }
  });

  it('passes a write of a whole document of the right kind with a fingerprint', () => {
    const write = (document: string, value: unknown, expected: unknown = FINGERPRINT, extra: Record<string, unknown> = {}) =>
      bridge.isValidWsMessage({ type: 'casaui/config/set', document, value, expected_fingerprint: expected, ...extra });

    expect(write('shared_house', house)).toBe(true);
    expect(write('shared_house', house, null)).toBe(true);
    expect(write('app_configurations', apps)).toBe(true);
    expect(write('dashboard_revisions', history)).toBe(true);
    expect(write('dashboard_revisions', null)).toBe(true);

    expect(write('shared_house', apps)).toBe(false);
    expect(write('app_configurations', { ...apps, revision: 0 })).toBe(false);
    expect(write('dashboard_revisions', { ...history, entries: [{}, {}, {}, {}, {}] })).toBe(false);
    expect(write('app_configurations', { ...apps, apps: { big: 'x'.repeat(1_100_000) } })).toBe(false);
    expect(write('shared_house', house, 'not-a-fingerprint')).toBe(false);
    expect(write('shared_house', house, 42)).toBe(false);
    expect(write('shared_house', house, FINGERPRINT, { force: true })).toBe(false);
    expect(write('premium-home.shared-house.v1', house)).toBe(false);
    expect(bridge.isValidWsMessage({ type: 'casaui/config/set', document: 'shared_house', value: house })).toBe(false);
    expect(bridge.isValidWsMessage({ type: 'casaui/config/set', document: 'shared_house', expected_fingerprint: null })).toBe(false);

    const circular: Record<string, unknown> = { ...apps, apps: {} };
    (circular.apps as Record<string, unknown>).self = circular;
    expect(write('app_configurations', circular)).toBe(false);
  });

  it('forwards Home Assistant\'s own error message from a websocket command', async () => {
    expect(bridge.wsErrorMessage({ code: 'unknown_command', message: 'Unknown command.' })).toBe('Unknown command.');
    expect(bridge.wsErrorMessage(new Error('Unauthorized'))).toBe('Unauthorized');
    expect(bridge.wsErrorMessage({ code: 'x' })).toBe('The Home Assistant API request failed.');

    const panel = new bridge.HaDashboardBuilderPanel() as unknown as {
      _hass: unknown;
      _iframe: { contentWindow: { postMessage: (payload: unknown) => void } };
      _onMessage: (event: { origin: string; source: unknown; data: unknown }) => Promise<void>;
    };
    const posted: Array<Record<string, unknown>> = [];
    const contentWindow = { postMessage: (payload: unknown) => posted.push(payload as Record<string, unknown>) };
    panel._iframe = { contentWindow };
    panel._hass = {
      connection: {
        sendMessagePromise: () => Promise.reject({ code: 'unknown_command', message: 'Unknown command.' }),
      },
    };
    await panel._onMessage({
      origin: window.location.origin,
      source: contentWindow,
      data: {
        type: 'ha-panel-call-api',
        requestId: 'ha-panel-call-api-1720000000000-abc123',
        message: { type: 'casaui/config/get', document: 'shared_house' },
      },
    });
    expect(posted).toEqual([{
      type: 'ha-panel-call-api-result',
      requestId: 'ha-panel-call-api-1720000000000-abc123',
      ok: false,
      error: 'Unknown command.',
    }]);
  });
});
