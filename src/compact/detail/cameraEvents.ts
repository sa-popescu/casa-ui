import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';

// What a camera saw in the last hours, read from Home Assistant's recorder:
// the detection sensors and event entities of the camera's own device.

export const CAMERA_EVENTS_WINDOW_HOURS = 24;
// Beyond this nobody scrolls a sheet, and every row is a recorder row.
export const CAMERA_EVENTS_MAX = 20;
// Home Assistant scans the recorder per entity, on a Raspberry Pi.
const MAX_SOURCES = 12;
// Two sensors of one camera ("Cell motion", "Motion alarm") firing within
// this span are one event.
const SAME_EVENT_MS = 5_000;

export type CameraEventKind = 'motion' | 'person' | 'vehicle' | 'animal' | 'sound' | 'doorbell' | 'other';

export type CameraEventSource = {
  entityId: string;
  label: string;
  kind: CameraEventKind;
};

export type CameraEvent = {
  id: string;
  entityId: string;
  kind: CameraEventKind;
  // The source's own name, for an event whose kind says nothing ("other").
  label: string;
  timestampMs: number;
  // Only when the integration publishes them on the event (Frigate, UniFi).
  clipUrl?: string;
  imageUrl?: string;
};

const MOTION_CLASSES = new Set(['motion', 'occupancy', 'presence', 'moving']);

function fold(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_.-]+/g, ' ');
}

// The kind is read from the device class first, then from the name the
// integration gave the entity ("Person detected", "Noise", "Doorbell").
function kindFrom(text: string, deviceClass: string | undefined): CameraEventKind | null {
  const words = ` ${fold(text)} `;
  if (deviceClass === 'doorbell' || / (doorbell|ring|ringing|visitor|chime) /.test(words)) return 'doorbell';
  if (/ (person|people|human|face) /.test(words)) return 'person';
  if (/ (vehicle|car|truck) /.test(words)) return 'vehicle';
  if (/ (pet|animal|dog|cat|bark|meow|bird) /.test(words)) return 'animal';
  if (deviceClass === 'sound' || / (sound|noise|audio|cry|glass) /.test(words)) return 'sound';
  if ((deviceClass && MOTION_CLASSES.has(deviceClass)) || / (motion|movement|pir|detect|detected|detection) /.test(words)) return 'motion';
  return null;
}

// The camera device's detection sensors and event entities. Hidden, disabled
// and diagnostic entities stay out; a binary sensor about anything else (the
// SD card, the connection) is not an event source.
export function findCameraEventSources({
  entityId,
  entityRegistry,
  states,
}: {
  entityId: string;
  entityRegistry: HaEntityRegistryEntry[];
  states: MockEntityStateMap;
}): CameraEventSource[] {
  const deviceId = entityRegistry.find((entry) => entry.entityId === entityId)?.deviceId;
  if (!deviceId) return [];
  const sources: CameraEventSource[] = [];
  for (const entry of entityRegistry) {
    if (entry.deviceId !== deviceId || entry.entityId === entityId) continue;
    if (entry.disabledBy || entry.hiddenBy || entry.entityCategory === 'diagnostic') continue;
    const domain = entry.entityId.split('.')[0];
    if (domain !== 'binary_sensor' && domain !== 'event') continue;
    const attributes = states[entry.entityId]?.rawAttributes;
    const friendly = typeof attributes?.friendly_name === 'string' ? attributes.friendly_name : undefined;
    const deviceClass = (typeof attributes?.device_class === 'string' ? attributes.device_class : undefined) ?? entry.deviceClass;
    const label = entry.name || friendly || entry.originalName || entry.entityId;
    const kind = kindFrom(`${entry.entityId.split('.')[1] ?? ''} ${label} ${entry.originalName ?? ''}`, deviceClass);
    if (!kind && domain === 'binary_sensor') continue;
    sources.push({ entityId: entry.entityId, label, kind: kind ?? 'other' });
    if (sources.length >= MAX_SOURCES) break;
  }
  return sources;
}

// One request for the whole window. Attributes are asked for only when an
// event entity is among the sources: that is where a clip or a picture of the
// event would be; a binary sensor's on and off need nothing else.
export function buildCameraEventsRequest(sources: CameraEventSource[], nowMs: number, windowHours = CAMERA_EVENTS_WINDOW_HOURS) {
  const withAttributes = sources.some((source) => source.entityId.startsWith('event.'));
  return {
    type: 'history/history_during_period',
    start_time: new Date(nowMs - windowHours * 3_600_000).toISOString(),
    end_time: new Date(nowMs).toISOString(),
    entity_ids: sources.map((source) => source.entityId),
    include_start_time_state: false,
    significant_changes_only: false,
    minimal_response: !withAttributes,
    no_attributes: !withAttributes,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Seconds over the websocket, milliseconds or ISO strings elsewhere.
function toTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const trimmed = value.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric)) return toTimestampMs(numeric);
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// A media address from Home Assistant: a path on the same server or a web
// address, never anything a browser would run.
export function safeMediaUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined;
}

function firstUrl(attributes: Record<string, unknown> | undefined, keys: string[]) {
  for (const key of keys) {
    const url = safeMediaUrl(attributes?.[key]);
    if (url) return url;
  }
  return undefined;
}

// Home Assistant answers with an object keyed by entity (websocket) or with
// one array per entity (REST); both are read.
function rowsByEntity(payload: unknown, entityIds: string[]): Map<string, unknown[]> {
  const rows = new Map<string, unknown[]>();
  if (isRecord(payload)) {
    for (const entityId of entityIds) {
      const series = payload[entityId];
      if (Array.isArray(series)) rows.set(entityId, series);
    }
  } else if (Array.isArray(payload)) {
    payload.forEach((series, index) => {
      if (!Array.isArray(series)) return;
      const first = series[0];
      const entityId = isRecord(first) && typeof first.entity_id === 'string' ? first.entity_id : entityIds[index];
      if (entityId) rows.set(entityId, series);
    });
  }
  return rows;
}

// The events of the window, newest first: a sensor turning on, an event
// entity firing. Close repeats of the same kind collapse into one.
export function parseCameraEvents(
  payload: unknown,
  sources: CameraEventSource[],
  { nowMs, windowHours = CAMERA_EVENTS_WINDOW_HOURS }: { nowMs: number; windowHours?: number },
): CameraEvent[] {
  const startMs = nowMs - windowHours * 3_600_000;
  const rows = rowsByEntity(payload, sources.map((source) => source.entityId));
  const events: CameraEvent[] = [];
  for (const source of sources) {
    const isEventEntity = source.entityId.startsWith('event.');
    for (const row of rows.get(source.entityId) ?? []) {
      if (!isRecord(row)) continue;
      const state = typeof row.s === 'string' ? row.s : typeof row.state === 'string' ? row.state : '';
      const changedMs = toTimestampMs(row.lc ?? row.last_changed ?? row.lu ?? row.last_updated);
      let timestampMs: number | undefined;
      if (isEventEntity) {
        // An event entity's state is the moment it fired.
        if (!state || state === 'unknown' || state === 'unavailable') continue;
        timestampMs = toTimestampMs(state) ?? changedMs;
      } else {
        if (state !== 'on') continue;
        timestampMs = changedMs;
      }
      if (timestampMs === undefined || timestampMs < startMs || timestampMs > nowMs + 60_000) continue;
      const attributes = isRecord(row.a) ? row.a : isRecord(row.attributes) ? row.attributes : undefined;
      events.push({
        id: `${source.entityId}-${timestampMs}`,
        entityId: source.entityId,
        kind: source.kind,
        label: source.label,
        timestampMs,
        clipUrl: firstUrl(attributes, ['clip_url', 'video_url', 'recording_url', 'playback_url', 'media_url']),
        imageUrl: firstUrl(attributes, ['thumbnail_url', 'snapshot_url', 'image_url', 'entity_picture']),
      });
    }
  }
  events.sort((first, second) => second.timestampMs - first.timestampMs);
  const kept: CameraEvent[] = [];
  for (const event of events) {
    const repeat = kept.find(
      (other) => other.kind === event.kind && event.kind !== 'other' && Math.abs(other.timestampMs - event.timestampMs) < SAME_EVENT_MS,
    );
    if (repeat) {
      repeat.clipUrl ??= event.clipUrl;
      repeat.imageUrl ??= event.imageUrl;
      continue;
    }
    kept.push(event);
    if (kept.length >= CAMERA_EVENTS_MAX) break;
  }
  return kept;
}

// Changes whenever one of the sources changes state, so the list refreshes
// after a new detection while the sheet is open.
export function cameraEventsSignature(sources: CameraEventSource[], states: MockEntityStateMap): string {
  return sources
    .map((source) => {
      const entity = states[source.entityId];
      return `${source.entityId}:${entity?.state ?? ''}:${String(entity?.rawAttributes?.__last_changed ?? '')}`;
    })
    .join('|');
}
