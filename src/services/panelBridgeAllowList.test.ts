import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HA_PANEL_ALLOWED_API_TYPES } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';

// The parent page's script and the app each hold a list of the websocket
// message types Casa UI may send. The other panelBridge tests compare the two
// on tables of messages; this one compares the lists themselves. The direct
// connection has only the app's list in front of its socket, so a type added
// on one side alone would be allowed in one way of running and refused in the
// other without any table noticing.

// Evaluates the bridge that actually ships, like panelBridgeDevices.test.ts.
function shippedAllowList() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn ALLOWED_WS_TYPES;`) as () => Set<string>;
  return factory();
}

describe('the message types the panel script and the app allow', () => {
  const script = shippedAllowList();
  const app = HA_PANEL_ALLOWED_API_TYPES;

  it('are the same types, whichever side is asked', () => {
    // Each difference is named, so a failure says which type to add where.
    expect({
      onlyInThePanelScript: [...script].filter((type) => !app.has(type)).sort(),
      onlyInTheApp: [...app].filter((type) => !script.has(type)).sort(),
    }).toEqual({ onlyInThePanelScript: [], onlyInTheApp: [] });
  });

  it('are lists with something in them', () => {
    // Two empty lists would agree too.
    expect(script.size).toBeGreaterThan(0);
    expect(app.has('call_service')).toBe(true);
  });

  it('leave out what would hand a session to the page', () => {
    for (const type of ['auth/long_lived_access_token', 'auth/refresh_tokens', 'auth/delete_refresh_token']) {
      expect(script.has(type), `the panel script allows ${type}`).toBe(false);
      expect(app.has(type), `the app allows ${type}`).toBe(false);
    }
  });
});
