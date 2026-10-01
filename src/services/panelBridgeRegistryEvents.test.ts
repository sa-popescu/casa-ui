import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { must } from '../test/must';

// Evaluates the bridge that actually ships (the fenced js block the build
// emits as ha-dashboard-builder-panel.js), like panelBridgeProtocol6.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(
    `${source}\nreturn { HaDashboardBuilderPanel, PANEL_BRIDGE_CAPABILITIES, PANEL_BRIDGE_PROTOCOL_VERSION, REGISTRY_EVENT_TYPES, REGISTRY_EVENT_BATCH_MS };`,
  ) as () => {
    HaDashboardBuilderPanel: new () => HTMLElement & Record<string, unknown>;
    PANEL_BRIDGE_CAPABILITIES: readonly string[];
    PANEL_BRIDGE_PROTOCOL_VERSION: number;
    REGISTRY_EVENT_TYPES: readonly string[];
    REGISTRY_EVENT_BATCH_MS: number;
  };
  return factory();
}

const bridge = loadBridge();

type Panel = HTMLElement & {
  hass: unknown;
  _iframe: { contentWindow: { postMessage: (payload: unknown) => void } } | null;
  _onMessage: (event: { origin: string; source: unknown; data: unknown }) => Promise<void>;
  disconnectedCallback: () => void;
};

function fakeConnection() {
  const handlers = new Map<string, () => void>();
  const unsubscribed: string[] = [];
  const subscribeEvents = vi.fn(async (handler: () => void, eventType: string) => {
    handlers.set(eventType, handler);
    return async () => {
      unsubscribed.push(eventType);
    };
  });
  return { handlers, unsubscribed, subscribeEvents };
}

function panelWithIframe(connection: ReturnType<typeof fakeConnection>) {
  const panel = new bridge.HaDashboardBuilderPanel() as unknown as Panel;
  const posted: Array<Record<string, unknown>> = [];
  const contentWindow = { postMessage: (payload: unknown) => posted.push(payload as Record<string, unknown>) };
  panel._iframe = { contentWindow };
  panel.hass = { connected: true, states: {}, connection };
  const send = (data: unknown) => panel._onMessage({ origin: window.location.origin, source: contentWindow, data });
  return { panel, posted, send };
}

describe('panel bridge protocol 7: registry events', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('advertises the capability with protocol 7', () => {
    expect(bridge.PANEL_BRIDGE_PROTOCOL_VERSION).toBe(7);
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('registry_events');
  });

  it('subscribes to exactly the five registry events, once per connection', async () => {
    const connection = fakeConnection();
    const { send } = panelWithIframe(connection);
    await send({ type: 'ha-panel-subscribe-registry-events' });
    await send({ type: 'ha-panel-subscribe-registry-events' });
    expect(connection.subscribeEvents.mock.calls.map((call) => call[1])).toEqual([
      'area_registry_updated',
      'device_registry_updated',
      'entity_registry_updated',
      'floor_registry_updated',
      'label_registry_updated',
    ]);
  });

  it('ignores whatever event type the app names', async () => {
    const connection = fakeConnection();
    const { send } = panelWithIframe(connection);
    await send({ type: 'ha-panel-subscribe-registry-events', eventTypes: ['call_service', 'state_changed'] });
    const subscribed = connection.subscribeEvents.mock.calls.map((call) => call[1]);
    expect(subscribed).not.toContain('call_service');
    expect(subscribed).not.toContain('state_changed');
    expect(subscribed).toEqual([...bridge.REGISTRY_EVENT_TYPES]);
  });

  it('forwards the types seen in one window, with no event data', async () => {
    const connection = fakeConnection();
    const { posted, send } = panelWithIframe(connection);
    await send({ type: 'ha-panel-subscribe-registry-events' });
    posted.length = 0;
    connection.handlers.get('entity_registry_updated')?.();
    connection.handlers.get('entity_registry_updated')?.();
    connection.handlers.get('device_registry_updated')?.();
    expect(posted).toEqual([]);
    vi.advanceTimersByTime(bridge.REGISTRY_EVENT_BATCH_MS);
    expect(posted).toEqual([
      { type: 'ha-panel-registry-updated', eventTypes: ['entity_registry_updated', 'device_registry_updated'] },
    ]);
  });

  it('ends the subscriptions when the panel is removed', async () => {
    const connection = fakeConnection();
    const { panel, send } = panelWithIframe(connection);
    await send({ type: 'ha-panel-subscribe-registry-events' });
    panel.disconnectedCallback();
    await vi.runAllTimersAsync();
    expect(connection.unsubscribed).toHaveLength(bridge.REGISTRY_EVENT_TYPES.length);
  });
});
