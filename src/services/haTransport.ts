import type { HaArea } from '../hooks/useHaLiveConnection';
import type { HaRestMethod } from '../hooks/useHaPanelBridgeConnection';
import type { HaConnectionStatus } from './haConnectionState';
import type { HaEntityStore } from './haEntityStore';
import type { HaRegistryKind } from './haRegistryService';

// What a connection to Home Assistant is, whichever way it is made.
//
//   panel   the parent page's own session, reached through the bridge
//           (useHaPanelBridgeConnection)
//   direct  a websocket this page opens itself (useHaLiveConnection)
//
// Callers ask a connection what it can do. Asking where the app runs answers
// a different question and goes stale as soon as a third way of running
// appears.
export type HaTransportKind = 'panel' | 'direct';

export type HaTransportCapabilities = {
  /** Home Assistant's registry changes reach the app as they happen. */
  registryEvents: boolean;
  /** Automations can be read and saved through callRest. */
  automationConfig: boolean;
  /** A signed address for a camera's WebRTC signalling can be asked for. */
  webrtcSigning: boolean;
  /** A signed address for the radio relay can be asked for. */
  radioStream: boolean;
  /** Home Assistant's own page is around the app: its sidebar, its account. */
  haShell: boolean;
};

export type HaTransportCallOptions = {
  reportError?: boolean;
  throwOnError?: boolean;
};

export type HaTransport = {
  kind: HaTransportKind;
  capabilities: HaTransportCapabilities;
  status: HaConnectionStatus;
  error: string | null;
  store: HaEntityStore;
  haAreas: HaArea[];
  subscribeRegistryEvents: (listener: (kind: HaRegistryKind) => void) => () => void;
  connect: () => Promise<void>;
  disconnect: () => void;
  callService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  callApi: <TResponse = unknown>(
    message: Record<string, unknown>,
    options?: HaTransportCallOptions,
  ) => Promise<TResponse | null>;
  callRest: <TResponse = unknown>(
    method: HaRestMethod,
    path: string,
    data?: Record<string, unknown>,
  ) => Promise<TResponse>;
};

/** Every field of the contract, for a check that a connection has them all. */
export const HA_TRANSPORT_FIELDS = [
  'kind',
  'capabilities',
  'status',
  'error',
  'store',
  'haAreas',
  'subscribeRegistryEvents',
  'connect',
  'disconnect',
  'callService',
  'callApi',
  'callRest',
] as const satisfies ReadonlyArray<keyof HaTransport>;

// The parent page says what it carries, and an older one says less: what it
// does not name, this connection cannot do.
export function panelTransportCapabilities(advertised: readonly string[]): HaTransportCapabilities {
  return {
    registryEvents: advertised.includes('registry_events'),
    automationConfig: advertised.includes('automation_config'),
    webrtcSigning: advertised.includes('webrtc_signing'),
    radioStream: advertised.includes('radio_stream'),
    haShell: true,
  };
}

// The websocket delivers registry events itself and callRest reaches the
// automation editor with the connection's own token. The two signed
// addresses stay off: the camera and the radio ask for one only in the panel
// today, and the standalone page switches them on for its own address later.
export const DIRECT_TRANSPORT_CAPABILITIES: HaTransportCapabilities = Object.freeze({
  registryEvents: true,
  automationConfig: true,
  webrtcSigning: false,
  radioStream: false,
  haShell: false,
});
