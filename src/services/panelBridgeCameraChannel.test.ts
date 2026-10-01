import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { must } from '../test/must';

// Evaluates the bridge that actually ships (the fenced js block the build emits
// as ha-dashboard-builder-panel.js), like panelBridgeRestChannel.test.ts.
function loadBridgeInternals() {
  const documentation = readFileSync(
    resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'),
    'utf8',
  );
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) {
    throw new Error('The panel bridge source is missing from the documentation.');
  }
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(
    `${source}\nreturn { isValidWsMessage, PANEL_BRIDGE_PROTOCOL_VERSION, PANEL_BRIDGE_CAPABILITIES, WEBRTC_SIGNALING_PATH, PANEL_ROUTE_PATH, HaDashboardBuilderPanel };`,
  ) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    PANEL_BRIDGE_PROTOCOL_VERSION: number;
    PANEL_BRIDGE_CAPABILITIES: readonly string[];
    WEBRTC_SIGNALING_PATH: string;
    PANEL_ROUTE_PATH: RegExp;
    HaDashboardBuilderPanel: new () => HTMLElement & {
      route: unknown;
      _iframe: { contentWindow: { postMessage: (payload: unknown, origin: string) => void } } | null;
    };
  };
  return factory();
}

const bridge = loadBridgeInternals();

describe('panel bridge camera signing', () => {
  it('advertises the new channels with a higher protocol version', () => {
    expect(bridge.PANEL_BRIDGE_PROTOCOL_VERSION).toBe(7);
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('webrtc_signing');
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('panel_route');
    expect(bridge.PANEL_BRIDGE_CAPABILITIES).toContain('radio_stream');
  });

  it('signs the WebRTC signaling socket', () => {
    expect(bridge.WEBRTC_SIGNALING_PATH).toBe('/api/webrtc/ws');
    expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path: '/api/webrtc/ws' })).toBe(true);
  });

  it('refuses to sign any other path', () => {
    for (const path of [
      '/api/webrtc/ws/',
      '/api/webrtc/ws?url=bebe',
      '/API/webrtc/ws',
      '/api/camera_proxy_stream/camera.tapo_entrance_hd_stream',
      '/api/hassio_ingress/token',
      '/auth/token',
      '/local/bebe-live-card.js',
      '',
      null,
      42,
    ]) {
      expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path })).toBe(false);
    }
  });

  it('signs the radio relay of one library station, and only that', () => {
    expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path: '/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F51' })).toBe(true);
    expect(bridge.isValidWsMessage({ type: 'casaui/radio/stations' })).toBe(true);
    for (const path of [
      '/api/casaui/radio/stream',
      '/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F51&next=1',
      '/api/casaui/radio/stream?uri=http%3A%2F%2Fexample.com',
      '/api/casaui/radio/stream?uri=library%3A%2F%2Ftrack%2F51',
      '/api/casaui/radio/stream/../../auth/token?uri=library%3A%2F%2Fradio%2F51',
    ]) {
      expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path })).toBe(false);
    }
  });

  it('passes a radio favourite for one library station, and only that', () => {
    expect(bridge.isValidWsMessage({ type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: true })).toBe(true);
    expect(bridge.isValidWsMessage({ type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: false })).toBe(true);
    for (const message of [
      { type: 'casaui/radio/favorite', uri: 'library://track/51', favorite: true },
      { type: 'casaui/radio/favorite', uri: 'library://radio/51/../1', favorite: true },
      { type: 'casaui/radio/favorite', uri: 'radiobrowser://radio/abc', favorite: true },
      { type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: 'true' },
      { type: 'casaui/radio/favorite', uri: 'library://radio/51' },
      { type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: true, media_type: 'track' },
    ]) {
      expect(bridge.isValidWsMessage(message)).toBe(false);
    }
  });

  it('passes a TV relay session request, new or renewed, and nothing more', () => {
    const session = 'aB3_-'.repeat(8) + 'xyz';
    expect(bridge.isValidWsMessage({ type: 'casaui/tv/session' })).toBe(true);
    expect(bridge.isValidWsMessage({ type: 'casaui/tv/session', session })).toBe(true);
    for (const message of [
      { type: 'casaui/tv/session', session: `${session}x` },
      { type: 'casaui/tv/session', session: 'short' },
      { type: 'casaui/tv/session', session: 42 },
      { type: 'casaui/tv/session', session, user_id: 'someone' },
      { type: 'casaui/tv/sessions' },
    ]) {
      expect(bridge.isValidWsMessage(message)).toBe(false);
    }
  });

  it('refuses a custom expiry or any extra field', () => {
    expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path: '/api/webrtc/ws', expires: 86400 })).toBe(false);
    expect(bridge.isValidWsMessage({ type: 'auth/sign_path', path: '/api/webrtc/ws', id: 7 })).toBe(false);
  });
});

describe('panel bridge deep links', () => {
  function capturePostedRoutes(route: unknown) {
    const panel = new bridge.HaDashboardBuilderPanel();
    const posted: unknown[] = [];
    panel._iframe = { contentWindow: { postMessage: (payload) => posted.push(payload) } };
    panel.route = route;
    return posted;
  }

  it('forwards a single lower-case segment below the panel', () => {
    expect(capturePostedRoutes({ prefix: '/casaui', path: '/bebe' })).toEqual([
      { type: 'ha-panel-route', path: '/bebe' },
    ]);
  });

  it('sends an empty path for the panel root or anything unexpected', () => {
    for (const path of ['', '/', '/bebe/extra', '/Bebe', '/bebe?x=1', '/../config', undefined]) {
      expect(capturePostedRoutes({ prefix: '/casaui', path })).toEqual([{ type: 'ha-panel-route', path: '' }]);
    }
  });
});
