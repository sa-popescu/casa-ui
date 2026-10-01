import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { entityMapEquality, useEntityStates } from '../../../hooks/useHaEntities';
import type { HaAuthUser } from '../../../services/haIdentityPresentation';
import { parseHaLogbookEvents } from '../../../services/haIdentityPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { ProfileMovementMapPoint, ProfileMovementTimelineEntry } from '../../settings/profileModels';
import { HA_ACTIVITY_REFRESH_MS } from './activityTimelineModel';
import { toTimestampMs, toTrimmedString } from './mainBoardValueUtils';
import {
  PROFILE_MOVEMENT_MAX_ENTRIES,
  PROFILE_MOVEMENT_WINDOW_HOURS,
  buildProfileMovementSource,
  formatMovementLocationLabel,
  normalizeMovementLocationKey,
} from './profileMovementModel';
import type { HaApiCaller } from './useAdminGuards';

// The people, their trackers and the zones: all the profile's map reads.
function selectMovementEntities(states: HaEntityStateMap) {
  const selected: HaEntityStateMap = {};
  for (const [entityId, entity] of Object.entries(states)) {
    if (entityId.startsWith('person.') || entityId.startsWith('device_tracker.') || entityId.startsWith('zone.')) {
      selected[entityId] = entity;
    }
  }
  return selected;
}

/**
 * The signed-in user's recent places for the profile page: where their
 * person and trackers are now, then the last three days from the logbook,
 * refreshed every half minute while the page is open.
 */
export function useProfileMovement({
  isHaConnected,
  currentUser,
  callHaApi,
}: {
  isHaConnected: boolean;
  currentUser: HaAuthUser | null;
  callHaApi: HaApiCaller;
}) {
  const { t, formatDate } = useI18n();
  const haStates = useEntityStates(selectMovementEntities, entityMapEquality, { raw: true });
  const [movementTimeline, setMovementTimeline] = useState<ProfileMovementTimelineEntry[]>([]);
  const [movementPoints, setMovementPoints] = useState<ProfileMovementMapPoint[]>([]);
  const [movementUpdatedLabel, setMovementUpdatedLabel] = useState('');

  const source = useMemo(() => {
    const labels = {
      unknown: t('home.location.unknown'),
      home: t('home.location.home'),
      away: t('home.location.away'),
      generic: t('home.location.generic'),
    };
    return {
      labels,
      ...buildProfileMovementSource({
        haStates,
        currentUser,
        labels,
        formatDateTime: (timestampMs) =>
          formatDate(timestampMs, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
        describePresence: (zoneLabel) =>
          zoneLabel ? t('home.location.presence', { zone: zoneLabel }) : t('home.location.current'),
      }),
    };
    // The user's identity fields, not the object, decide the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatDate, currentUser?.email, currentUser?.id, currentUser?.name, currentUser?.username, haStates, t]);

  useEffect(() => {
    setMovementPoints(source.basePoints);
    setMovementTimeline(source.baseTimeline);
    const latestEntry = source.baseTimeline[0];
    if (latestEntry) {
      setMovementUpdatedLabel(t('home.updatedAt', { time: latestEntry.timestampLabel }));
      return;
    }
    setMovementUpdatedLabel('');
  }, [source.basePoints, source.baseTimeline, t]);

  useEffect(() => {
    if (!isHaConnected || source.trackedEntityIds.length === 0) {
      return;
    }

    let cancelled = false;
    const trackedEntityIdsSet = new Set(source.trackedEntityIds);
    const loadProfileMovementData = async () => {
      const endMs = Date.now();
      const startMs = endMs - PROFILE_MOVEMENT_WINDOW_HOURS * 60 * 60 * 1000;
      const payload = await callHaApi<unknown>(
        {
          type: 'logbook/get_events',
          start_time: new Date(startMs).toISOString(),
          end_time: new Date(endMs).toISOString(),
          entity_ids: source.trackedEntityIds.slice(0, 25),
        },
        { reportError: false },
      );
      if (cancelled || payload === null) {
        return;
      }

      const events = parseHaLogbookEvents(payload)
        .map((event, index) => {
          const eventEntityId = toTrimmedString(event.entity_id);
          const timestampMs = toTimestampMs(event.when);
          if (!eventEntityId || !timestampMs || !trackedEntityIdsSet.has(eventEntityId)) {
            return null;
          }
          const rawState = toTrimmedString(event.state);
          const locationKey = normalizeMovementLocationKey(rawState);
          return {
            id: `${timestampMs}-${index}-${eventEntityId}`,
            actorLabel: toTrimmedString(event.name) ?? eventEntityId,
            locationLabel: formatMovementLocationLabel(rawState, source.labels),
            timestampMs,
            timestampLabel: formatDate(timestampMs, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
            mappedLocation: locationKey ? source.zoneLookup[locationKey] : undefined,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .sort((first, second) => second.timestampMs - first.timestampMs)
        .slice(0, PROFILE_MOVEMENT_MAX_ENTRIES);

      if (cancelled || events.length === 0) {
        return;
      }

      const nextMapPoints: ProfileMovementMapPoint[] = events
        .map((event) =>
          event.mappedLocation
            ? ({
                id: `profile-map-${event.id}`,
                latitude: event.mappedLocation.latitude,
                longitude: event.mappedLocation.longitude,
                label: event.actorLabel,
                zoneLabel: event.locationLabel,
                timestampLabel: event.timestampLabel,
                timestampMs: event.timestampMs,
                isCurrent: false,
              } satisfies ProfileMovementMapPoint)
            : null,
        )
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      setMovementTimeline(
        events.map((event, index) => ({
          id: `profile-movement-${event.id}`,
          title: t('home.location.event', { location: event.locationLabel }),
          subtitle: event.actorLabel,
          timestampLabel: event.timestampLabel,
          timestampMs: event.timestampMs,
          isCurrent: index === 0,
        })),
      );
      setMovementPoints(
        nextMapPoints.length > 0
          ? nextMapPoints.map((point, index) => ({ ...point, isCurrent: index === 0 }))
          : source.basePoints,
      );
      setMovementUpdatedLabel(t('home.updatedAt', {
        time: formatDate(Date.now(), { hour: '2-digit', minute: '2-digit' }),
      }));
    };

    void loadProfileMovementData();
    const refreshIntervalId = window.setInterval(() => {
      void loadProfileMovementData();
    }, HA_ACTIVITY_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(refreshIntervalId);
    };
  }, [callHaApi, formatDate, isHaConnected, source, t]);

  const personalDevices = useMemo(
    () =>
      source.trackerEntityIds.map((entityId) => {
        const entity = haStates[entityId];
        const friendlyName = entity?.rawAttributes?.friendly_name;
        return {
          entityId,
          name: typeof friendlyName === 'string' && friendlyName.trim() ? friendlyName : entityId,
          place: formatMovementLocationLabel(toTrimmedString(entity?.stateLabel ?? entity?.state), source.labels),
        };
      }),
    [haStates, source.labels, source.trackerEntityIds],
  );

  return {
    movementTimeline,
    movementPoints,
    movementUpdatedLabel,
    userOwnedDeviceCount: source.trackerDeviceCount,
    personalDevices,
  };
}
