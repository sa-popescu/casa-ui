import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at, must } from '../test/must';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeCameraChannel.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { HaDashboardBuilderPanel, PANEL_BRIDGE_CAPABILITIES, STATE_BATCH_MS };`) as () => {
    HaDashboardBuilderPanel: new () => HTMLElement & Record<string, unknown>;
    PANEL_BRIDGE_CAPABILITIES: readonly string[];
    STATE_BATCH_MS: number;
  };
  return factory();
}

const bridge = loadBridge();

type Panel = HTMLElement & {
  hass: unknown;
  _iframe: { contentWindow: { postMessage: (payload: unknown) => void } } | null;
  _lastStates: Record<string, unknown>;
  _onMessage: (event: { origin: string; source: unknown; data: unknown }) => Promise<void>;
};

function panelWithIframe() {
  const panel = new bridge.HaDashboardBuilderPanel() as unknown as Panel;
  const posted: Array<Record<string, unknown>> = [];
  const contentWindow = { postMessage: (payload: unknown) => posted.push(payload as Record<string, unknown>) };
  panel._iframe = { contentWindow };
  return { panel, posted, contentWindow };
}

describe('panel bridge protocol 6', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('advertises the new capabilities', () => {
    for (const capability of ['ha_connection', 'batched_states', 'heartbeat_ping', 'live_areas']) {
      expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain(capability);
    }
  });

  it('batches state changes into one message', () => {
    const { panel, posted } = panelWithIframe();
    const light = { entity_id: 'light.a', state: 'on' };
    const plug = { entity_id: 'switch.b', state: 'off' };
    panel._lastStates = {};
    panel.hass = { connected: true, states: { 'light.a': light } };
    panel.hass = { connected: true, states: { 'light.a': light, 'switch.b': plug } };
    expect(posted.filter((message) => message.type === 'ha-panel-states-changed')).toHaveLength(0);
    vi.advanceTimersByTime(bridge.STATE_BATCH_MS);
    const batches = posted.filter((message) => message.type === 'ha-panel-states-changed');
    expect(batches).toHaveLength(1);
    expect(at(batches, 0).changes).toEqual([
      { entityId: 'light.a', state: light },
      { entityId: 'switch.b', state: plug },
    ]);
  });

  it('reports Home Assistant\'s own connection, and only when it changes', () => {
    const { panel, posted } = panelWithIframe();
    panel.hass = { connected: true, states: {} };
    panel.hass = { connected: true, states: {} };
    panel.hass = { connected: false, states: {} };
    const contexts = posted.filter((message) => message.type === 'ha-panel-context');
    expect(contexts.map((message) => message.connected)).toEqual([true, false]);
  });

  it('answers a ping with a pong, not a snapshot', async () => {
    const { panel, posted, contentWindow } = panelWithIframe();
    panel.hass = { connected: true, states: { 'light.a': { state: 'on' } } };
    posted.length = 0;
    await panel._onMessage({ origin: window.location.origin, source: contentWindow, data: { type: 'ha-panel-ping' } });
    expect(posted).toEqual([{ type: 'ha-panel-pong', connected: true }]);
  });

  it('forwards area changes from hass.areas', () => {
    const { panel, posted } = panelWithIframe();
    const areas = { sufragerie: { area_id: 'sufragerie', name: 'Sufragerie' } };
    panel.hass = { connected: true, states: {}, areas };
    panel.hass = { connected: true, states: {}, areas };
    const areaMessages = posted.filter((message) => message.type === 'ha-panel-areas');
    expect(areaMessages).toHaveLength(1);
    expect(at(areaMessages, 0).areas).toEqual([{ area_id: 'sufragerie', name: 'Sufragerie' }]);
  });
});
