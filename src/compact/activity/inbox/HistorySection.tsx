// The history tab of the inbox: the logbook by day, with a room filter.
import { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useNowTick } from '../../../hooks/useStateDuration';
import { ACTIVITY_FILTER_ALL, useActivityFeed } from '../../../hooks/useActivityFeed';
import type { ActivityEvent } from '../../../services/haLogbook';
import {
  groupEventsByDay,
  resolveEntityLabel,
  resolveStateLabelKey,
} from '../../../components/activity/activityPresentation';
import type { ActivityInboxProps } from './inboxTypes';

export function HistorySection({ feed, isOpen }: { feed: ActivityInboxProps['feed']; isOpen: boolean }) {
  const { t, locale, formatDate } = useI18n();
  const nowMs = useNowTick(isOpen);
  const activity = useActivityFeed({ ...feed, isOpen });
  const dayFormatter = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }), [locale]);
  const groups = useMemo(() => groupEventsByDay(activity.visibleEvents, nowMs), [activity.visibleEvents, nowMs]);

  const describeEvent = (event: ActivityEvent) => {
    if (event.message) {
      const name = event.sourceName ?? resolveEntityLabel(event.entityId, activity.entityIndex);
      return name ? `${name} ${event.message}` : event.message;
    }
    const name = resolveEntityLabel(event.entityId, activity.entityIndex);
    if (!event.state) return t('activity.event.fallback', { name });
    const stateKey = resolveStateLabelKey(event.state);
    return t('activity.event.state', { name, state: stateKey ? t(stateKey) : event.state });
  };

  const describeDay = (daysAgo: number, dayStartMs: number) =>
    daysAgo <= 1 ? dayFormatter.format(-daysAgo, 'day') : formatDate(dayStartMs, { weekday: 'long', day: 'numeric', month: 'long' });

  const emptyMessage = () => {
    if (!feed.isConnected) return t('activity.offline');
    if (activity.status === 'loading' || activity.status === 'idle') return t('activity.loading');
    if (activity.status === 'unavailable') return t('activity.unavailable');
    if (activity.events.length === 0) return t('activity.noRecorder');
    return t('activity.empty');
  };

  return (
    <div className="flex flex-col gap-4">
      {activity.availableAreas.length > 0 ? (
        <div className="cx-chip-row" role="group" aria-label={t('activity.filter.room')}>
          <button
            type="button"
            className="cx-chip"
            aria-pressed={activity.filters.areaId === ACTIVITY_FILTER_ALL}
            data-selected={activity.filters.areaId === ACTIVITY_FILTER_ALL || undefined}
            onClick={() => activity.setFilters({ areaId: ACTIVITY_FILTER_ALL })}
          >
            {t('activity.filter.all')}
          </button>
          {activity.availableAreas.map((area) => (
            <button
              key={area.id}
              type="button"
              className="cx-chip"
              aria-pressed={activity.filters.areaId === area.id}
              data-selected={activity.filters.areaId === area.id || undefined}
              onClick={() => activity.setFilters({ areaId: area.id })}
            >
              {area.name}
            </button>
          ))}
        </div>
      ) : null}

      {groups.length === 0 ? (
        <p className="cx-inbox-empty">{emptyMessage()}</p>
      ) : (
        groups.map((group) => (
          <section key={group.dayStartMs} className="flex flex-col gap-2">
            <h3 className="cx-inbox-day">{describeDay(group.daysAgo, group.dayStartMs)}</h3>
            <ul className="cx-inbox-list">
              {group.events.map((event) => {
                const areaName = event.entityId ? activity.entityIndex[event.entityId]?.areaName : undefined;
                return (
                  <li key={event.id} className="cx-history-row">
                    <time dateTime={new Date(event.timestampMs).toISOString()} className="cx-history-row__time">
                      {formatDate(event.timestampMs, { hour: '2-digit', minute: '2-digit' })}
                    </time>
                    <div className="min-w-0">
                      <p className="cx-history-row__text">{describeEvent(event)}</p>
                      {areaName ? <p className="cx-inbox-item__meta">{areaName}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
