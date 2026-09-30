import type { HaAuthUser } from '../../../services/haIdentityPresentation';
import type { MockEntityStateMap } from '../../../types/ha';
import type { ProfileMovementMapPoint, ProfileMovementTimelineEntry } from '../../settings/profileModels';
import { normalizeLower, toFiniteNumber, toTimestampMs, toTrimmedString } from './mainBoardValueUtils';

/**
 * Where the signed-in user has been: their person entity and phone trackers,
 * placed on the map through Home Assistant's zones.
 */

export const PROFILE_MOVEMENT_WINDOW_HOURS = 72;
export const PROFILE_MOVEMENT_MAX_ENTRIES = 18;

export type MovementLabels = { unknown: string; home: string; away: string; generic: string };

function toStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((entry) => toTrimmedString(entry))
    .filter((entry): entry is string => Boolean(entry));
}

export function normalizeMovementLocationKey(value: string | undefined) {
  return normalizeLower(value).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function formatMovementLocationLabel(state: string | undefined, labels: MovementLabels) {
  const normalized = normalizeLower(state);
  if (!normalized) {
    return labels.unknown;
  }
  if (normalized === 'home') {
    return labels.home;
  }
  if (normalized === 'not_home') {
    return labels.away;
  }
  return state
    ?.replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (chunk) => chunk.toUpperCase()) ?? labels.generic;
}

function readMovementCoordinates(rawAttributes: Record<string, unknown> | undefined) {
  if (!rawAttributes) {
    return null;
  }
  const latitude = toFiniteNumber(rawAttributes.latitude);
  const longitude = toFiniteNumber(rawAttributes.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  return { latitude: latitude as number, longitude: longitude as number };
}

export type ZoneLookup = Record<string, { latitude: number; longitude: number; label: string }>;

function buildMovementZoneCoordinateLookup(haStates: MockEntityStateMap): ZoneLookup {
  const lookup: ZoneLookup = {};
  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('zone.')) {
      return;
    }
    const coordinates = readMovementCoordinates(entity.rawAttributes);
    if (!coordinates) {
      return;
    }
    const zoneKey = normalizeMovementLocationKey(entityId.slice('zone.'.length));
    const friendlyName = toTrimmedString(entity.rawAttributes?.friendly_name) ?? zoneKey;
    if (zoneKey) {
      lookup[zoneKey] = { ...coordinates, label: friendlyName };
    }
    const friendlyKey = normalizeMovementLocationKey(friendlyName);
    if (friendlyKey) {
      lookup[friendlyKey] = { ...coordinates, label: friendlyName };
    }
  });
  return lookup;
}

export type ProfileMovementSource = {
  zoneLookup: ZoneLookup;
  trackedEntityIds: string[];
  trackerDeviceCount: number;
  trackerEntityIds: string[];
  basePoints: ProfileMovementMapPoint[];
  baseTimeline: ProfileMovementTimelineEntry[];
};

/** The user's person and trackers as they are now, before the logbook. */
export function buildProfileMovementSource({
  haStates,
  currentUser,
  labels,
  formatDateTime,
  describePresence,
}: {
  haStates: MockEntityStateMap;
  currentUser: HaAuthUser | null;
  labels: MovementLabels;
  formatDateTime: (timestampMs: number) => string;
  describePresence: (zoneLabel: string | undefined) => string;
}): ProfileMovementSource {
  const zoneLookup = buildMovementZoneCoordinateLookup(haStates);
  const userIdKey = normalizeLower(currentUser?.id);
  const userNeedles = new Set(
    [
      normalizeMovementLocationKey(currentUser?.name),
      normalizeMovementLocationKey(currentUser?.username),
      normalizeMovementLocationKey(currentUser?.email?.split('@')[0]),
    ].filter(Boolean),
  );

  let selectedPersonEntityId: string | null = null;
  let selectedPersonScore = -1;
  let selectedPersonLinkedTrackers: string[] = [];

  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('person.')) {
      return;
    }
    const rawAttributes = entity.rawAttributes ?? {};
    const friendlyNameKey = normalizeMovementLocationKey(toTrimmedString(rawAttributes.friendly_name));
    const linkedUserId = normalizeLower(toTrimmedString(rawAttributes.user_id));
    const entityKey = normalizeMovementLocationKey(entityId.slice('person.'.length));
    // Home Assistant lists a person's trackers in `device_trackers`; the
    // `entity_id` fallback is for group-like entities that name members.
    const linkedTrackers = [
      ...toStringArray(rawAttributes.device_trackers),
      ...toStringArray(rawAttributes.entity_id),
    ].map((entry) => entry.trim()).filter(Boolean);

    let score = 0;
    if (userIdKey && linkedUserId === userIdKey) {
      score += 100;
    }
    if (userNeedles.size > 0) {
      if (friendlyNameKey && userNeedles.has(friendlyNameKey)) {
        score += 45;
      }
      if (entityKey && userNeedles.has(entityKey)) {
        score += 30;
      }
    }
    if (linkedTrackers.some((trackerId) => trackerId.startsWith('device_tracker.'))) {
      score += 5;
    }

    if (score > selectedPersonScore) {
      selectedPersonScore = score;
      selectedPersonEntityId = entityId;
      selectedPersonLinkedTrackers = linkedTrackers;
    }
  });

  const trackerEntityIds = new Set<string>();
  selectedPersonLinkedTrackers.forEach((entityId) => {
    if (entityId.startsWith('device_tracker.')) {
      trackerEntityIds.add(entityId);
    }
  });

  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('device_tracker.')) {
      return;
    }
    const rawAttributes = entity.rawAttributes ?? {};
    const linkedUserId = normalizeLower(toTrimmedString(rawAttributes.user_id));
    const friendlyNameKey = normalizeMovementLocationKey(toTrimmedString(rawAttributes.friendly_name));
    const entityKey = normalizeMovementLocationKey(entityId.slice('device_tracker.'.length));
    const byUserId = userIdKey && linkedUserId === userIdKey;
    const byName = userNeedles.size > 0 && (userNeedles.has(friendlyNameKey) || userNeedles.has(entityKey));
    if (byUserId || byName) {
      trackerEntityIds.add(entityId);
    }
  });

  const trackedEntityIds = new Set<string>();
  if (selectedPersonEntityId) {
    trackedEntityIds.add(selectedPersonEntityId);
  }
  trackerEntityIds.forEach((entityId) => trackedEntityIds.add(entityId));

  const basePoints: ProfileMovementMapPoint[] = [];
  const pushPoint = (entityId: string, isCurrent?: boolean) => {
    const entity = haStates[entityId];
    if (!entity) {
      return;
    }
    const coordinates = readMovementCoordinates(entity.rawAttributes);
    if (!coordinates) {
      return;
    }
    const rawAttributes = entity.rawAttributes ?? {};
    const friendlyName = toTrimmedString(rawAttributes.friendly_name) ?? entityId;
    const stateLabel = toTrimmedString(entity.stateLabel ?? entity.state);
    const timestampMs = toTimestampMs(rawAttributes.__last_changed) ?? Date.now();
    basePoints.push({
      id: `${entityId}-${timestampMs}`,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      label: friendlyName,
      zoneLabel: formatMovementLocationLabel(stateLabel, labels),
      timestampLabel: formatDateTime(timestampMs),
      timestampMs,
      isCurrent: isCurrent === true,
    });
  };

  if (selectedPersonEntityId) {
    pushPoint(selectedPersonEntityId, true);
  }
  trackerEntityIds.forEach((entityId) => pushPoint(entityId));

  const dedupedPoints = basePoints
    .sort((first, second) => second.timestampMs - first.timestampMs)
    .filter((entry, index, source) => source.findIndex((candidate) => candidate.id === entry.id) === index)
    .slice(0, PROFILE_MOVEMENT_MAX_ENTRIES);

  const baseTimeline: ProfileMovementTimelineEntry[] = dedupedPoints.map((point, index) => ({
    id: `current-${point.id}-${index}`,
    title: describePresence(point.zoneLabel),
    subtitle: point.label,
    timestampLabel: point.timestampLabel,
    timestampMs: point.timestampMs,
    isCurrent: point.isCurrent,
  }));

  return {
    zoneLookup,
    trackedEntityIds: Array.from(trackedEntityIds),
    trackerDeviceCount: trackerEntityIds.size,
    trackerEntityIds: Array.from(trackerEntityIds),
    basePoints: dedupedPoints,
    baseTimeline,
  };
}
