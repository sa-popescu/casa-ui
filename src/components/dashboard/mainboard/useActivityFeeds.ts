import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DetailActivity } from '../../../compact/detail/securityActivityModel';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { parseHaLogbookEvents } from '../../../services/haIdentityPresentation';
import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityStateMap } from '../../../types/ha';
import {
  DEFAULT_ACTIVITY_MAX_ENTRIES,
  DEFAULT_ACTIVITY_WINDOW_HOURS,
  HA_ACTIVITY_REFRESH_MS,
  buildTimelineEntries,
  resolveActivityActor,
  resolveActivityMaxEntries,
  resolveActivityWindowHours,
  resolveAlarmActivityVerbKey,
  resolveLockActivityVerbKey,
  resolveLogbookEntryText,
  type ActivityTimelineEntry,
  type ActivityTimelineStatus,
} from './activityTimelineModel';
import { normalizeLower, toTrimmedString } from './mainBoardValueUtils';
import type { HaApiCaller } from './useAdminGuards';

type Timelines = Record<string, ActivityTimelineEntry[]>;
type Statuses = Record<string, ActivityTimelineStatus>;

// When the open lock or alarm last changed, as Home Assistant reported it: a
// new value reloads its timeline.
function selectRefreshKey(entityId: string | undefined) {
  return (states: MockEntityStateMap) => {
    if (!entityId) return '';
    const liveEntity = states[entityId];
    const rawAttributes = liveEntity?.rawAttributes;
    return [
      toTrimmedString(liveEntity?.state),
      toTrimmedString(liveEntity?.stateLabel),
      toTrimmedString(rawAttributes?.changed_by),
      toTrimmedString(rawAttributes?.changed_at),
      toTrimmedString(rawAttributes?.last_changed),
      toTrimmedString(rawAttributes?.last_updated),
    ]
      .filter((entry): entry is string => Boolean(entry))
      .join('|');
  };
}

/**
 * The recent changes of the open lock or alarm panel, from Home Assistant's
 * logbook, for their compact detail. Loaded while the detail is open,
 * refreshed every half minute and a few times right after a command.
 */
export function useActivityFeeds({
  activeWidget,
  isHaConnected,
  callHaApi,
  currentUserName,
  userNamesById,
  readEntityName,
}: {
  activeWidget: Widget | null | undefined;
  isHaConnected: boolean;
  callHaApi: HaApiCaller;
  currentUserName: string | undefined;
  userNamesById: Record<string, string>;
  readEntityName: (entityId: string) => string | undefined;
}) {
  const { t, locale } = useI18n();
  const [lockTimelineByEntity, setLockTimelineByEntity] = useState<Timelines>({});
  const [lockActivityStatusByEntity, setLockActivityStatusByEntity] = useState<Statuses>({});
  const [alarmTimelineByEntity, setAlarmTimelineByEntity] = useState<Timelines>({});
  const [alarmActivityStatusByEntity, setAlarmActivityStatusByEntity] = useState<Statuses>({});
  const [activityRefreshNonce, setActivityRefreshNonce] = useState(0);
  const refreshTimeoutsRef = useRef<{ lock: Record<string, number[]>; alarm: Record<string, number[]> }>({ lock: {}, alarm: {} });
  const activityFetchSeqRef = useRef(0);

  const clearRefreshTimers = useCallback((kind: 'lock' | 'alarm', entityId?: string) => {
    const registry = refreshTimeoutsRef.current[kind];
    const entityIds = entityId ? [entityId] : Object.keys(registry);
    entityIds.forEach((id) => {
      registry[id]?.forEach((timeoutId) => window.clearTimeout(timeoutId));
      delete registry[id];
    });
  }, []);

  // After a command the logbook entry arrives a moment later: the timeline is
  // shown as loading and asked for again a few times.
  const scheduleActivityRefresh = useCallback((kind: 'lock' | 'alarm', entityId: string) => {
    const normalizedEntityId = entityId.trim();
    if (!normalizedEntityId) {
      return;
    }
    clearRefreshTimers(kind, normalizedEntityId);
    const setTimeline = kind === 'lock' ? setLockTimelineByEntity : setAlarmTimelineByEntity;
    const setStatus = kind === 'lock' ? setLockActivityStatusByEntity : setAlarmActivityStatusByEntity;
    setTimeline((current) => ({ ...current, [normalizedEntityId]: [] }));
    setStatus((current) => ({ ...current, [normalizedEntityId]: 'loading' }));
    setActivityRefreshNonce((current) => current + 1);
    refreshTimeoutsRef.current[kind][normalizedEntityId] = [900, 2600, 5200].map((delayMs) =>
      window.setTimeout(() => {
        setActivityRefreshNonce((current) => current + 1);
      }, delayMs),
    );
  }, [clearRefreshTimers]);

  const scheduleLockActivityRefresh = useCallback(
    (entityId: string) => scheduleActivityRefresh('lock', entityId),
    [scheduleActivityRefresh],
  );
  const scheduleAlarmActivityRefresh = useCallback(
    (entityId: string) => scheduleActivityRefresh('alarm', entityId),
    [scheduleActivityRefresh],
  );

  useEffect(() => {
    if (isHaConnected) {
      return;
    }
    clearRefreshTimers('lock');
    clearRefreshTimers('alarm');
    setLockActivityStatusByEntity({});
    setLockTimelineByEntity({});
    setAlarmTimelineByEntity({});
    setAlarmActivityStatusByEntity({});
  }, [clearRefreshTimers, isHaConnected]);

  useEffect(() => () => {
    clearRefreshTimers('lock');
    clearRefreshTimers('alarm');
  }, [clearRefreshTimers]);

  const isTracked = isHaConnected && (activeWidget?.kind === 'lock' || activeWidget?.kind === 'alarm');
  const activeActivityKind = isTracked ? (activeWidget?.kind as 'lock' | 'alarm') : undefined;
  const activeActivityEntityId = isTracked ? activeWidget?.entityId?.trim() || undefined : undefined;
  const refreshSelector = useMemo(() => selectRefreshKey(activeActivityEntityId), [activeActivityEntityId]);
  const activeActivityRefreshKey = useEntityStates(refreshSelector, Object.is, { raw: true });
  const activeActivityEntityName = activeActivityEntityId
    ? activeWidget?.title || readEntityName(activeActivityEntityId) || activeActivityEntityId
    : t('home.lock');
  const activeActivityWindowHours = activeActivityEntityId
    ? resolveActivityWindowHours(activeWidget?.activityLogHours)
    : DEFAULT_ACTIVITY_WINDOW_HOURS;
  const activeActivityMaxEntries = activeActivityEntityId
    ? resolveActivityMaxEntries(activeWidget?.activityLogLimit)
    : DEFAULT_ACTIVITY_MAX_ENTRIES;

  useEffect(() => {
    if (!isHaConnected || !activeActivityKind || !activeActivityEntityId) {
      return;
    }

    let cancelled = false;
    const fetchSeq = ++activityFetchSeqRef.current;
    const setTimeline = activeActivityKind === 'lock' ? setLockTimelineByEntity : setAlarmTimelineByEntity;
    const setStatus = activeActivityKind === 'lock' ? setLockActivityStatusByEntity : setAlarmActivityStatusByEntity;
    setStatus((current) => ({
      ...current,
      [activeActivityEntityId]: current[activeActivityEntityId] === 'available' ? 'available' : 'loading',
    }));

    const loadTimeline = async () => {
      const endMs = Date.now() + 2 * 60 * 1000;
      const startMs = endMs - activeActivityWindowHours * 60 * 60 * 1000;
      const period = { start_time: new Date(startMs).toISOString(), end_time: new Date(endMs).toISOString() };
      const payload =
        (await callHaApi<unknown>(
          { type: 'logbook/get_events', ...period, entity_ids: [activeActivityEntityId] },
          { reportError: false },
        )) ??
        (await callHaApi<unknown>(
          { type: 'logbook/get_events', ...period, entity_id: activeActivityEntityId },
          { reportError: false },
        ));

      if (cancelled || fetchSeq !== activityFetchSeqRef.current) {
        return;
      }

      if (payload === null) {
        setTimeline((current) => ({ ...current, [activeActivityEntityId]: [] }));
        setStatus((current) => ({ ...current, [activeActivityEntityId]: 'unavailable' }));
        return;
      }

      const filteredEvents = parseHaLogbookEvents(payload).filter(
        (event) => normalizeLower(toTrimmedString(event.entity_id)) === normalizeLower(activeActivityEntityId),
      );
      // Lock and alarm changes without a person behind them are the system's.
      const entries = buildTimelineEntries(
        filteredEvents,
        (event) => resolveActivityActor(event, userNamesById, t('home.system')),
        activeActivityKind === 'lock' ? resolveLockActivityVerbKey : resolveAlarmActivityVerbKey,
        activeActivityMaxEntries,
        (event, timestampMs, actor, verbKey) =>
          resolveLogbookEntryText(
            t,
            locale,
            verbKey,
            actor,
            toTrimmedString(event.name) ?? activeActivityEntityName,
            timestampMs,
          ),
      );

      if (cancelled || fetchSeq !== activityFetchSeqRef.current) {
        return;
      }
      setTimeline((current) => ({ ...current, [activeActivityEntityId]: entries }));
      setStatus((current) => ({
        ...current,
        [activeActivityEntityId]: entries.length > 0 ? 'available' : 'empty',
      }));
    };

    void loadTimeline();
    const intervalId = window.setInterval(() => {
      void loadTimeline();
    }, HA_ACTIVITY_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    activeActivityEntityId,
    activeActivityEntityName,
    activeActivityKind,
    activeActivityMaxEntries,
    activeActivityRefreshKey,
    activeActivityWindowHours,
    activityRefreshNonce,
    callHaApi,
    currentUserName,
    isHaConnected,
    locale,
    t,
    userNamesById,
  ]);

  // The open lock's or alarm's recent changes, for its compact detail: as many
  // and as far back as its card is set to.
  const detailActivity = useMemo<DetailActivity | undefined>(() => {
    if (activeWidget?.kind !== 'lock' && activeWidget?.kind !== 'alarm') {
      return undefined;
    }
    const timelines = activeWidget.kind === 'lock' ? lockTimelineByEntity : alarmTimelineByEntity;
    const statuses = activeWidget.kind === 'lock' ? lockActivityStatusByEntity : alarmActivityStatusByEntity;
    const normalizedEntityId = normalizeLower(activeWidget.entityId);
    const entries = (timelines[activeWidget.entityId] ?? [])
      .filter((entry) => normalizeLower(entry.entityId) === normalizedEntityId)
      .slice(0, resolveActivityMaxEntries(activeWidget.activityLogLimit));
    return {
      status: isHaConnected ? statuses[activeWidget.entityId] ?? 'loading' : 'offline',
      hours: resolveActivityWindowHours(activeWidget.activityLogHours),
      entries: entries.map((entry) => ({
        id: entry.id,
        timestampMs: entry.timestampMs,
        verbKey: entry.verbKey,
        // "System" is the logbook's fallback, not a person.
        actor: entry.actor && entry.actor !== t('home.system') ? entry.actor : undefined,
      })),
    };
  }, [
    activeWidget,
    alarmActivityStatusByEntity,
    alarmTimelineByEntity,
    isHaConnected,
    lockActivityStatusByEntity,
    lockTimelineByEntity,
    t,
  ]);

  return { detailActivity, scheduleLockActivityRefresh, scheduleAlarmActivityRefresh };
}
