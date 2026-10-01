import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from '../hooks/useHaPanelBridgeConnection';
import {
  buildConfigEntriesRequest,
  buildZhaDevicesRequest,
} from '../pages/settings/houseHealth/houseHealthPayloads';
import { must } from '../test/must';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeUserData.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
  };
  return factory();
}

const bridge = loadBridge();

// The parent's allow-list and the app's must agree on every message.
function allowedByBoth(message: unknown) {
  const parent = bridge.isValidWsMessage(message);
  const app = validatePanelApiMessage(message);
  expect(app, `the app and the parent agree on ${JSON.stringify(message)}`).toBe(parent);
  return parent;
}

describe('panel bridge: House health', () => {
  it('passes the two read-only requests the page sends', () => {
    expect(allowedByBoth(buildConfigEntriesRequest())).toBe(true);
    expect(allowedByBoth(buildZhaDevicesRequest())).toBe(true);
  });

  it('passes them only as exactly { type }', () => {
    const shapes: unknown[] = [
      { type: 'config_entries/get', domain: 'zha' },
      { type: 'config_entries/get', type_filter: ['device'] },
      { type: 'config_entries/get', entry_id: '01HZX3K8Q4ZHA0ENTRY0000000' },
      { type: 'zha/devices', ieee: 'd4:fe:28:ff:fe:00:00:02' },
      { type: 'zha/devices', extra: true },
    ];
    for (const message of shapes) expect(allowedByBoth(message)).toBe(false);
  });

  it('opens nothing next to them that writes', () => {
    const writes: unknown[] = [
      { type: 'config_entries/update', entry_id: 'abc', pref_disable_polling: true },
      { type: 'config_entries/disable', entry_id: 'abc', disabled_by: 'user' },
      { type: 'config_entries/subscribe' },
      { type: 'config_entries/flow/progress' },
      { type: 'zha/device', ieee: 'd4:fe:28:ff:fe:00:00:02' },
      { type: 'zha/devices/reconfigure', ieee: 'd4:fe:28:ff:fe:00:00:02' },
      { type: 'zha/devices/permit' },
      { type: 'zha/network/settings' },
      { type: 'zha/network/backups/create' },
    ];
    for (const message of writes) expect(allowedByBoth(message)).toBe(false);
  });
});
