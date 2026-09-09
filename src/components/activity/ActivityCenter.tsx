/**
 * The "what changed" surface.
 *
 * WHERE THIS LIVES AND WHY
 * ------------------------
 * A `DashboardSidePanel`, not a route and not a sixth tab. The bottom bar has
 * five slots and is full, and adding a route would also mean adding an id to
 * APPLICATION_ROUTE_REGISTRY, which feeds the adaptive navigation and would push
 * an existing surface out. `DashboardSidePanel` is the component the app already
 * uses for exactly this class of thing — its own doc comment names Notifications
 * and Home Attention as its cases — so the activity feed sits alongside them:
 * an edge-to-edge bottom sheet on a phone, a floating right rail from md up,
 * reached from the same header cluster as the bell.
 *
 * The feed is also the natural neighbour of notifications. One says what needs
 * you; the other says what happened. Putting them a thumb apart is the point.
 *
 * HONEST STATES
 * -------------
 * Four outcomes, four different sentences: not connected, request failed,
 * recorder returned nothing, filters matched nothing. The third is the one that
 * matters — the recorder has a retention window and can exclude entities
 * entirely, and that is a fact about the setup rather than a fault.
 */

import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { RotateCw } from 'lucide-react';
import { DashboardSidePanel } from '../ui/DashboardSidePanel';
import { useI18n } from '../../i18n/I18nProvider';
import { useNowTick } from '../../hooks/useStateDuration';
import {
  ACTIVITY_FILTER_ALL,
  useActivityFeed,
  type UseActivityFeedInput,
} from '../../hooks/useActivityFeed';
import { LOGBOOK_DEFAULT_WINDOW_HOURS, type ActivityEvent } from '../../services/haLogbook';
import {
  groupEventsByDay,
  resolveDomainLabelKey,
  resolveEntityLabel,
  resolveStateLabelKey,
} from './activityPresentation';
import type { ActivityEntityIndex } from '../../hooks/useActivityFeed';

export type ActivityCenterProps = Omit<UseActivityFeedInput, 'isOpen'> & {
  isOpen: boolean;
  onClose: () => void;
  /** Home Assistant user ids to display names, for `context_user_id` rows. */
  userNamesById?: Record<string, string>;
};

type FilterChipProps = {
  label: string;
  isActive: boolean;
  onClick: () => void;
};

function FilterChip({ label, isActive, onClick }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={clsx(
        'inline-flex min-h-[2.25rem] shrink-0 items-center rounded-full px-3 text-xs font-semibold transition-colors',
        isActive
          ? 'liquid-glass-selection text-[color:var(--ui-accent)]'
          : 'text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-tertiary)]',
      )}
    >
      {label}
    </button>
  );
}

export function ActivityCenter({
  isOpen,
  onClose,
  onCallApi,
  isConnected,
  windowHours = LOGBOOK_DEFAULT_WINDOW_HOURS,
  haStates,
  haAreas,
  haEntityRegistry,
  haDeviceRegistry,
  userNamesById,
}: ActivityCenterProps) {
  const { t, locale, formatDate } = useI18n();
  const nowMs = useNowTick(isOpen);
  const [activeFilterGroup, setActiveFilterGroup] = useState<'room' | 'domain'>('room');

  const feed = useActivityFeed({
    isOpen,
    isConnected,
    onCallApi,
    windowHours,
    haStates,
    haAreas,
    haEntityRegistry,
    haDeviceRegistry,
  });

  // One formatter per render pass rather than one per row; the feed can hold
  // 250 entries and this runs on a phone.
  const dayFormatter = useMemo(
    () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
    [locale],
  );

  const groups = useMemo(
    () => groupEventsByDay(feed.visibleEvents, nowMs),
    [feed.visibleEvents, nowMs],
  );

  const describeActor = (event: ActivityEvent): string | null => {
    const actor = event.actor;
    if (!actor) return null;
    if (actor.kind === 'user') {
      const name = userNamesById?.[actor.userId];
      // Without the user list an opaque id says nothing, so say nothing.
      return name ? t('activity.actor.user', { name }) : null;
    }
    if (actor.kind === 'automation') {
      return t('activity.actor.automation', { name: actor.name });
    }
    if (actor.kind === 'entity') {
      return t('activity.actor.entity', {
        name: resolveEntityLabel(actor.entityId, feed.entityIndex),
      });
    }
    return t('activity.actor.service', { domain: actor.domain, service: actor.service });
  };

  const describeEvent = (event: ActivityEvent, entityIndex: ActivityEntityIndex): string => {
    // External events (an automation firing, a phone crossing a zone) arrive
    // with a sentence Home Assistant already composed. Re-wording it would only
    // lose information, so it is shown as sent.
    if (event.message) {
      const name = event.sourceName ?? resolveEntityLabel(event.entityId, entityIndex);
      return name ? `${name} ${event.message}` : event.message;
    }
    const name = resolveEntityLabel(event.entityId, entityIndex);
    if (!event.state) return t('activity.event.fallback', { name });
    const stateKey = resolveStateLabelKey(event.state);
    return t('activity.event.state', {
      name,
      state: stateKey ? t(stateKey) : event.state,
    });
  };

  const describeDay = (daysAgo: number, dayStartMs: number) => {
    // Today and yesterday read better as words, and Intl supplies them in
    // every locale. Older days need the date itself.
    if (daysAgo <= 1) return dayFormatter.format(-daysAgo, 'day');
    return formatDate(dayStartMs, { weekday: 'long', day: 'numeric', month: 'long' });
  };

  const hasActiveFilter =
    feed.filters.areaId !== ACTIVITY_FILTER_ALL || feed.filters.domain !== ACTIVITY_FILTER_ALL;

  const emptyMessage = () => {
    if (!isConnected) return t('activity.offline');
    if (feed.status === 'loading' || feed.status === 'idle') return t('activity.loading');
    if (feed.status === 'unavailable') return t('activity.unavailable');
    if (feed.events.length === 0) return t('activity.noRecorder');
    if (hasActiveFilter) return t('activity.emptyFiltered');
    return t('activity.empty');
  };

  return (
    <DashboardSidePanel
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={t('activity.eyebrow')}
      title={t('activity.title')}
      description={t('activity.description', { hours: windowHours })}
      closeLabel={t('activity.close')}
      headerActions={
        <button
          type="button"
          onClick={feed.refresh}
          disabled={!isConnected}
          className="glass-icon-button h-10 w-10 disabled:opacity-40"
          aria-label={t('activity.refresh')}
        >
          <RotateCw size={16} aria-hidden />
        </button>
      }
      headerAfter={
        feed.availableAreas.length > 0 || feed.availableDomains.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1" role="tablist">
              <FilterChip
                label={t('activity.filter.room')}
                isActive={activeFilterGroup === 'room'}
                onClick={() => setActiveFilterGroup('room')}
              />
              <FilterChip
                label={t('activity.filter.domain')}
                isActive={activeFilterGroup === 'domain'}
                onClick={() => setActiveFilterGroup('domain')}
              />
            </div>
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterChip
                label={t('activity.filter.all')}
                isActive={
                  activeFilterGroup === 'room'
                    ? feed.filters.areaId === ACTIVITY_FILTER_ALL
                    : feed.filters.domain === ACTIVITY_FILTER_ALL
                }
                onClick={() =>
                  feed.setFilters(
                    activeFilterGroup === 'room'
                      ? { areaId: ACTIVITY_FILTER_ALL }
                      : { domain: ACTIVITY_FILTER_ALL },
                  )
                }
              />
              {activeFilterGroup === 'room'
                ? feed.availableAreas.map((area) => (
                    <FilterChip
                      key={area.id}
                      label={area.name}
                      isActive={feed.filters.areaId === area.id}
                      onClick={() => feed.setFilters({ areaId: area.id })}
                    />
                  ))
                : feed.availableDomains.map((domain) => {
                    const labelKey = resolveDomainLabelKey(domain);
                    return (
                      <FilterChip
                        key={domain}
                        label={labelKey ? t(labelKey) : domain}
                        isActive={feed.filters.domain === domain}
                        onClick={() => feed.setFilters({ domain })}
                      />
                    );
                  })}
            </div>
          </div>
        ) : null
      }
    >
      {groups.length === 0 ? (
        <p className="px-2 py-10 text-center text-sm font-semibold text-[color:var(--ui-text-tertiary)]">
          {emptyMessage()}
        </p>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.dayStartMs} aria-label={describeDay(group.daysAgo, group.dayStartMs)}>
              <h3 className="px-1 pb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[color:var(--ui-text-tertiary)]">
                {describeDay(group.daysAgo, group.dayStartMs)}
              </h3>
              <ul className="space-y-1">
                {group.events.map((event) => {
                  const actorLabel = describeActor(event);
                  const areaName = event.entityId
                    ? feed.entityIndex[event.entityId]?.areaName
                    : undefined;
                  return (
                    <li
                      key={event.id}
                      className="dashboard-content-surface-soft flex items-start gap-3 rounded-[1.15rem] px-3 py-2.5"
                    >
                      <time
                        dateTime={new Date(event.timestampMs).toISOString()}
                        className="shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-[color:var(--ui-text-tertiary)]"
                      >
                        {formatDate(event.timestampMs, { hour: '2-digit', minute: '2-digit' })}
                      </time>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug text-[color:var(--ui-text-primary)]">
                          {describeEvent(event, feed.entityIndex)}
                        </p>
                        {actorLabel || areaName ? (
                          <p className="mt-0.5 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
                            {[areaName, actorLabel].filter(Boolean).join(' · ')}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {feed.fetchedAtMs && groups.length > 0 ? (
        <p className="pt-4 text-center text-[11px] font-semibold text-[color:var(--ui-text-tertiary)]">
          {t('activity.updated', {
            time: formatDate(feed.fetchedAtMs, { hour: '2-digit', minute: '2-digit' }),
          })}
          {' · '}
          {t('activity.count', { count: feed.visibleEvents.length })}
        </p>
      ) : null}
    </DashboardSidePanel>
  );
}

export default ActivityCenter;
