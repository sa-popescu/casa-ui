import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useHaLiveConnection } from '../hooks/useHaLiveConnection';
import { useHaPanelBridgeConnection } from '../hooks/useHaPanelBridgeConnection';
import {
  DIRECT_TRANSPORT_CAPABILITIES,
  HA_TRANSPORT_FIELDS,
  panelTransportCapabilities,
  type HaTransport,
} from './haTransport';

// Checked by the compiler, not at run time: each hook's return value is handed
// to something that takes the contract. A hook that drops a field, or changes
// what one of its calls takes or answers, stops `npm run check` on these lines.
const asTransport = (connection: HaTransport) => connection;
const panelFits: (connection: ReturnType<typeof useHaPanelBridgeConnection>) => HaTransport = asTransport;
const directFits: (connection: ReturnType<typeof useHaLiveConnection>) => HaTransport = asTransport;

afterEach(cleanup);

describe('the contract of a connection to Home Assistant', () => {
  it('is met by the panel bridge', () => {
    const { result } = renderHook(() => useHaPanelBridgeConnection());
    const transport = panelFits(result.current);

    expect(transport.kind).toBe('panel');
    for (const field of HA_TRANSPORT_FIELDS) {
      expect(transport[field], field).toBeDefined();
    }
  });

  it('is met by the direct websocket', () => {
    const { result } = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' }));
    const transport = directFits(result.current);

    expect(transport.kind).toBe('direct');
    for (const field of HA_TRANSPORT_FIELDS) {
      expect(transport[field], field).toBeDefined();
    }
  });
});

describe('what a connection can do', () => {
  it('is what the parent page advertises, for the panel', () => {
    expect(
      panelTransportCapabilities([
        'shared_configuration',
        'automation_config',
        'webrtc_signing',
        'radio_stream',
        'registry_events',
      ]),
    ).toEqual({
      registryEvents: true,
      automationConfig: true,
      webrtcSigning: true,
      radioStream: true,
      haShell: true,
    });
  });

  it('leaves out what an older parent page does not name', () => {
    // A parent from before the radio relay and the registry events.
    expect(panelTransportCapabilities(['shared_configuration', 'automation_config', 'webrtc_signing'])).toEqual({
      registryEvents: false,
      automationConfig: true,
      webrtcSigning: true,
      radioStream: false,
      haShell: true,
    });
  });

  it('is nothing but the shell before the parent page has answered', () => {
    expect(panelTransportCapabilities([])).toEqual({
      registryEvents: false,
      automationConfig: false,
      webrtcSigning: false,
      radioStream: false,
      haShell: true,
    });
  });

  it('is fixed for the direct websocket', () => {
    expect(DIRECT_TRANSPORT_CAPABILITIES).toEqual({
      registryEvents: true,
      automationConfig: true,
      webrtcSigning: false,
      radioStream: false,
      haShell: false,
    });
  });

  it('says the same as the flags each hook already had', () => {
    const panel = renderHook(() => useHaPanelBridgeConnection()).result.current;
    expect(panel.capabilities).toEqual({
      registryEvents: panel.supportsRegistryEvents,
      automationConfig: panel.supportsAutomationConfig,
      webrtcSigning: panel.supportsWebrtcSigning,
      radioStream: panel.supportsRadioStream,
      haShell: true,
    });

    const direct = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: '' })).result.current;
    expect(direct.capabilities.registryEvents).toBe(direct.supportsRegistryEvents);
  });
});
