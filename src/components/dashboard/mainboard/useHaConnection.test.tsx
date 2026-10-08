import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHaEntityStore } from '../../../services/haEntityStore';
import { DIRECT_TRANSPORT_CAPABILITIES, panelTransportCapabilities } from '../../../services/haTransport';
import { useHaConnection } from './useHaConnection';

// The two connections the board chooses between, as plain objects the tests
// set up before rendering. Neither talks to anything.
const fakes = vi.hoisted(() => ({
  bridge: {} as Record<string, unknown>,
  direct: {} as Record<string, unknown>,
}));

vi.mock('../../../hooks/useHaPanelBridgeConnection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useHaPanelBridgeConnection')>()),
  useHaPanelBridgeConnection: () => fakes.bridge,
}));

vi.mock('../../../hooks/useHaLiveConnection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/useHaLiveConnection')>()),
  useHaLiveConnection: () => fakes.direct,
}));

function idleCalls() {
  return {
    status: 'disconnected' as const,
    error: null,
    store: createHaEntityStore(),
    haAreas: [],
    subscribeRegistryEvents: () => () => undefined,
    connect: async () => undefined,
    disconnect: () => undefined,
    callService: async () => false,
    callApi: async () => null,
    callRest: async () => ({}),
  };
}

// The panel bridge as its hook returns it for a parent that advertises `advertised`.
function panelBridge(isManagedByParent: boolean, advertised: string[], protocol: number | null) {
  return {
    ...idleCalls(),
    kind: 'panel' as const,
    capabilities: panelTransportCapabilities(advertised),
    isManagedByParent,
    bridgeProtocolVersion: protocol,
    bridgeCapabilities: advertised,
    locale: null,
    supportsAutomationConfig: advertised.includes('automation_config'),
    supportsRadioStream: advertised.includes('radio_stream'),
    supportsRegistryEvents: advertised.includes('registry_events'),
    hassUrl: 'http://homeassistant.test:8123',
  };
}

function directWebsocket() {
  return {
    ...idleCalls(),
    kind: 'direct' as const,
    capabilities: DIRECT_TRANSPORT_CAPABILITIES,
    supportsRegistryEvents: true,
  };
}

function renderConnection() {
  return renderHook(() =>
    useHaConnection({
      profileHaUrl: 'https://ha.example.test',
      haToken: '',
      addNotification: () => 'notice',
      removeNotification: () => undefined,
    }),
  ).result.current;
}

// What the board computed for itself before it asked the connection.
function asTheBoardUsedToRead(connection: ReturnType<typeof renderConnection>) {
  const bridge = connection.panelBridge;
  return {
    radioStream: bridge.supportsRadioStream,
    automationConfig: connection.isHaManagedByParent ? bridge.supportsAutomationConfig : true,
    haShell: Boolean(connection.isHaManagedByParent),
    bridgeProtocolVersion: bridge.bridgeProtocolVersion,
  };
}

function asTheBoardReadsNow(connection: ReturnType<typeof renderConnection>) {
  return {
    radioStream: connection.capabilities.radioStream,
    automationConfig: connection.capabilities.automationConfig,
    haShell: connection.capabilities.haShell,
    bridgeProtocolVersion: connection.bridgeProtocolVersion,
  };
}

afterEach(cleanup);

describe('what the board is told about its connection', () => {
  it('is the panel bridge and what its parent page advertises, inside the panel', () => {
    fakes.bridge = panelBridge(true, ['automation_config', 'radio_stream', 'webrtc_signing', 'registry_events'], 7);
    fakes.direct = directWebsocket();

    const connection = renderConnection();

    expect(connection.transportKind).toBe('panel');
    expect(connection.bridgeProtocolVersion).toBe(7);
    expect(connection.capabilities).toEqual({
      registryEvents: true,
      automationConfig: true,
      webrtcSigning: true,
      radioStream: true,
      haShell: true,
    });
  });

  it('is the direct websocket outside the panel', () => {
    fakes.bridge = panelBridge(false, [], null);
    fakes.direct = directWebsocket();

    const connection = renderConnection();

    expect(connection.transportKind).toBe('direct');
    expect(connection.bridgeProtocolVersion).toBeNull();
    expect(connection.capabilities).toEqual(DIRECT_TRANSPORT_CAPABILITIES);
  });

  it.each([
    ['a current parent page', true, ['automation_config', 'radio_stream', 'webrtc_signing', 'registry_events'], 7],
    ['a parent page from before the radio relay', true, ['automation_config', 'webrtc_signing'], 5],
    ['a parent page from before the automation channel', true, ['shared_configuration'], 2],
    ['a parent page that names no protocol', true, [], null],
    ['no parent page', false, [], null],
  ] as const)('gives each feature the answer it had before, with %s', (_name, managed, advertised, protocol) => {
    fakes.bridge = panelBridge(managed, [...advertised], protocol);
    fakes.direct = directWebsocket();

    const connection = renderConnection();

    expect(asTheBoardReadsNow(connection)).toEqual(asTheBoardUsedToRead(connection));
  });
});
