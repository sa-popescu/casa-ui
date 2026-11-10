import { registryKindForEvent, type HaRegistryKind } from './haRegistryService';
import { isRecord } from '../utils/values';

/**
 * What the parent page sends over the panel bridge (the shapes of its
 * messages) and the small parsers that read them: the registry events it
 * forwards, what it says it can do, its language, the area list. Used by
 * hooks/useHaPanelBridgeConnection.ts.
 */

export type HaPanelPayloadBase = {
  type: string;
};

export type HaPanelContextPayload = HaPanelPayloadBase & {
  type: 'ha-panel-context';
  hassUrl?: unknown;
  user?: unknown;
  locale?: unknown;
  // Home Assistant's own websocket (protocol 6); absent from older parents.
  connected?: unknown;
  bridgeProtocolVersion?: unknown;
  capabilities?: unknown;
};

export type HaPanelSnapshotPayload = HaPanelPayloadBase & {
  type: 'ha-panel-snapshot';
  hassUrl?: unknown;
  user?: unknown;
  locale?: unknown;
  connected?: unknown;
  bridgeProtocolVersion?: unknown;
  capabilities?: unknown;
  states?: unknown;
  areas?: unknown;
};

export type HaPanelStateChangedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-state-changed';
  entityId?: unknown;
  state?: unknown;
};

// Protocol 6: every change of a short window in one message.
export type HaPanelStatesChangedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-states-changed';
  changes?: unknown;
};

export type HaPanelCallServiceResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-service-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
};

export type HaPanelCallApiResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-api-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
  result?: unknown;
};

export type HaPanelCallRestResultPayload = HaPanelPayloadBase & {
  type: 'ha-panel-call-rest-result';
  requestId?: unknown;
  ok?: unknown;
  error?: unknown;
  result?: unknown;
};

// Protocol 7: which registries Home Assistant reported as changed, by event
// type only; the rows are read again through the call-api allow-list.
export type HaPanelRegistryUpdatedPayload = HaPanelPayloadBase & {
  type: 'ha-panel-registry-updated';
  eventTypes?: unknown;
};

export type HaRestMethod = 'GET' | 'POST' | 'DELETE';

export type PendingRequestRecord = {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
  timeoutId: ReturnType<typeof globalThis.setTimeout>;
};

// How long a request waits for its answer. The direct websocket gives its own
// requests the same time (useHaLiveConnection).
export const REQUEST_TIMEOUT_MS = 15000;
export const BRIDGE_HEARTBEAT_INTERVAL_MS = 10_000;
export const BRIDGE_RECONNECTING_AFTER_MS = 20_000;
export const BRIDGE_OFFLINE_AFTER_MS = 40_000;
export const HA_NAME_PATTERN = /^[a-z0-9_]+$/;
export const HA_ENTITY_ID_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+$/;
export const REQUEST_ID_PATTERN = /^ha-panel-call-(?:service|api|rest)-\d{10,}-[a-z0-9]+$/;
export const MAX_BRIDGE_STATES = 20_000;
export const PANEL_BRIDGE_CAPABILITIES = new Set([
  'shared_configuration',
  'app_configurations',
  'revision_history',
  'dashboard_reset_marker',
  'automation_config',
  'webrtc_signing',
  'panel_route',
  'radio_stream',
  'ha_connection',
  'batched_states',
  'heartbeat_ping',
  'live_areas',
  'shared_documents',
  'registry_events',
]);

// The registries whose change a parent may report (protocol 7), each once.
export function parsePanelRegistryEventKinds(value: unknown): HaRegistryKind[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<HaRegistryKind>();
  for (const entry of value.slice(0, 16)) {
    const kind = registryKindForEvent(entry);
    if (kind) kinds.add(kind);
  }
  return [...kinds];
}

// The single path the dashboard may ask Home Assistant to sign: the signaling
// socket of the WebRTC Camera integration. Mirrors WEBRTC_SIGNALING_PATH in
// docs/home-assistant-panel-bridge.md.
export const HA_PANEL_WEBRTC_SIGNALING_PATH = '/api/webrtc/ws';
// The Casa UI radio relay of one Music Assistant library station, the other
// path that may be signed. Mirrors RADIO_STREAM_PATH in the bridge doc.
export const HA_PANEL_RADIO_STREAM_PATH = /^\/api\/casaui\/radio\/stream\?uri=library%3A%2F%2Fradio%2F\d{1,9}$/;

export function parsePanelBridgeCapabilities(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is string => typeof entry === 'string' && PANEL_BRIDGE_CAPABILITIES.has(entry),
  );
}

/**
 * The language Casa UI should follow from the panel's locale: the one chosen
 * in the user's Home Assistant profile, else the server language, else what
 * Home Assistant is showing (the browser's language). Older parent scripts
 * send only the locale object or a plain string.
 */
export function parsePanelLocale(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (value && typeof value === 'object') {
    const { selected_language: selected, server_language: server } = value as {
      selected_language?: unknown;
      server_language?: unknown;
    };
    for (const candidate of [selected, server]) {
      if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate.trim();
    }
  }
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { language?: unknown }).language === 'string' &&
    (value as { language: string }).language.trim().length > 0
  ) {
    return (value as { language: string }).language.trim();
  }
  return null;
}

export function toObjectMap(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) {
    return null;
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_BRIDGE_STATES) {
    return null;
  }
  const safeEntries = entries.filter(
    ([entityId, state]) => HA_ENTITY_ID_PATTERN.test(entityId) && isRecord(state),
  );
  return Object.fromEntries(safeEntries);
}

// The parent did not answer in time. For a service call this does not mean
// Home Assistant refused it: the call is on its way and slow devices answer
// late, so callService treats it as sent and lets the state confirm it.
export class BridgeRequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BridgeRequestTimeoutError';
  }
}

export function createRequestId(prefix: string) {
  const random = Math.random().toString(36).slice(2);
  return `${prefix}-${Date.now()}-${random}`;
}
