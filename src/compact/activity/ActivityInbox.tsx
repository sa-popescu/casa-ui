import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BatteryLow,
  CheckCheck,
  Bell,
  CircleAlert,
  DoorOpen,
  Droplets,
  LockOpen,
  ShieldAlert,
  TriangleAlert,
  WifiOff,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { DetailSheet, Tabs } from '../../components/compact';
import { useNotifications } from '../../context/NotificationProvider';
import { useI18n } from '../../i18n/I18nProvider';
import { useNowTick } from '../../hooks/useStateDuration';
import { ACTIVITY_FILTER_ALL, useActivityFeed, type UseActivityFeedInput } from '../../hooks/useActivityFeed';
import type { ActivityEvent } from '../../services/haLogbook';
import {
  groupEventsByDay,
  resolveEntityLabel,
  resolveStateLabelKey,
} from '../../components/activity/activityPresentation';
import {
  formatHomeAttentionDuration,
  type HomeAttentionCategory,
  type HomeAttentionItem,
  type HomeAttentionSeverity,
} from '../../components/homeAttention/homeAttentionEngine';
import {
  useHomeAttentionSuppressions,
  type HomeAttentionSnoozePreset,
} from '../../components/homeAttention/homeAttentionSuppressions';
import './activity.css';

type InboxTab = 'attention' | 'history';

// Who an Ignore or a Snooze reaches: an administrator's choice is saved in
// Home Assistant for the whole household, anyone else's stays on this device
// (homeAttentionSync.ts).
export type AttentionDismissalScope = 'household' | 'device';

export type ActivityInboxProps = {
  open: boolean;
  onClose: () => void;
  initialTab?: InboxTab;
  attention: {
    items: HomeAttentionItem[];
    now: number;
    onOpenItem: (item: HomeAttentionItem) => void;
    onSnooze: (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => void;
    onIgnore: (item: HomeAttentionItem) => void;
    // Ignores every item that can be ignored (critical ones stay).
    onIgnoreAll: () => void;
    // Unknown, the inbox does not say who is reached.
    dismissalScope?: AttentionDismissalScope;
  };
  feed: Omit<UseActivityFeedInput, 'isOpen'> & { userNamesById?: Record<string, string> };
};

type AppNotification = { id: string; type: string; message: string; createdAt: number; read: boolean };

const CATEGORY_ICON: Record<HomeAttentionCategory, LucideIcon> = {
  safety: Droplets,
  security: LockOpen,
  opening: DoorOpen,
  availability: WifiOff,
  battery: BatteryLow,
  configuration: Wrench,
  energy: Zap,
};

const SEVERITY_ICON: Record<HomeAttentionSeverity, LucideIcon> = {
  critical: ShieldAlert,
  warning: TriangleAlert,
  info: CircleAlert,
};

const SNOOZE_PRESETS: HomeAttentionSnoozePreset[] = ['hour', 'evening', 'tomorrow'];

// What the last Ignore, Ignore all or Snooze hid, so it can be taken back.
type UndoBatch = { kind: 'ignore' | 'snooze'; ids: string[]; title?: string };

function AttentionRow({
  item,
  now,
  onOpen,
  onSnooze,
  onIgnore,
  rowRef,
}: {
  item: HomeAttentionItem;
  now: number;
  onOpen: (item: HomeAttentionItem) => void;
  onSnooze: (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => void;
  onIgnore: (item: HomeAttentionItem) => void;
  rowRef: (element: HTMLLIElement | null) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [isSnoozeOpen, setIsSnoozeOpen] = useState(false);
  const Icon = CATEGORY_ICON[item.category] ?? SEVERITY_ICON[item.severity];
  const duration = formatHomeAttentionDuration(item.activeSince, now);
  const context = item.areaName || item.deviceName || item.entityId;
  const canSuppress = item.severity !== 'critical';
  // The app opens the entity's card, or the device's page when there is no card.
  const canOpen = Boolean(item.entityId || item.deviceId || item.route);
  const snoozeLabels: Record<HomeAttentionSnoozePreset, string> = {
    hour: t('attention.snooze.hour'),
    evening: t('attention.snooze.evening'),
    tomorrow: t('attention.snooze.tomorrow'),
  };

  return (
    <li ref={rowRef} className="cx-inbox-item" data-severity={item.severity}>
      <span className="cx-inbox-item__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>
      <div className="cx-inbox-item__body">
        <p id={titleId} className="cx-inbox-item__title">{item.title}</p>
        <p className="cx-inbox-item__meta">
          {[item.description, context, duration].filter(Boolean).join(' · ')}
        </p>
        <div className="cx-inbox-item__actions">
          {canOpen ? (
            <button type="button" className="cx-inbox-action" aria-describedby={titleId} onClick={() => onOpen(item)}>
              {t('compact.activity.open')}
            </button>
          ) : null}
          {canSuppress ? (
            <>
              <button
                type="button"
                className="cx-inbox-action"
                aria-expanded={isSnoozeOpen}
                aria-describedby={titleId}
                onClick={() => setIsSnoozeOpen((value) => !value)}
              >
                {t('compact.activity.snooze')}
              </button>
              <button type="button" className="cx-inbox-action" aria-describedby={titleId} onClick={() => onIgnore(item)}>
                {t('compact.activity.ignore')}
              </button>
            </>
          ) : (
            <span className="cx-inbox-item__pinned">{t('attention.alwaysVisible')}</span>
          )}
        </div>
        {isSnoozeOpen ? (
          <div className="cx-inbox-item__actions" role="group" aria-label={t('attention.snooze.aria', { title: item.title })}>
            {SNOOZE_PRESETS.map((preset) => (
              <button key={preset} type="button" className="cx-inbox-action" onClick={() => onSnooze(item, preset)}>
                {snoozeLabels[preset]}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

// Reports each notification once it has been at least half on screen.
// Without IntersectionObserver every notification drawn counts as seen.
function useSeenNotifications(onSeen: (id: string) => void) {
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  const observerRef = useRef<IntersectionObserver | null>(null);
  const idByElement = useRef(new WeakMap<Element, string>());

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = idByElement.current.get(entry.target);
        if (id) onSeenRef.current(id);
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.5 });
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, []);

  return (id: string) => (element: HTMLLIElement | null) => {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      onSeenRef.current(id);
      return;
    }
    idByElement.current.set(element, id);
    observerRef.current?.observe(element);
  };
}

function NotificationsSection({ onSeen }: { onSeen: (id: string) => void }) {
  const { t, formatDate } = useI18n();
  const { notifications, markAllAsRead, clearNotifications, removeNotification } = useNotifications();
  const seenRef = useSeenNotifications(onSeen);
  if (notifications.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="cx-inbox-notifications">
      <div className="cx-section-header">
        <h3 id="cx-inbox-notifications" className="cx-section-header__title">{t('notifications.title')}</h3>
        <span className="cx-section-header__action flex gap-2">
          <button type="button" className="cx-link-button" onClick={markAllAsRead}>
            {t('notifications.markAllRead')}
          </button>
          <button type="button" className="cx-link-button" onClick={clearNotifications}>
            {t('notifications.clearAll')}
          </button>
        </span>
      </div>
      <ul className="cx-inbox-list">
        {notifications.map((notification: AppNotification) => (
          <li
            key={notification.id}
            ref={notification.read ? undefined : seenRef(notification.id)}
            className="cx-inbox-item"
            data-severity={notification.type === 'alert' ? 'critical' : notification.type === 'warning' ? 'warning' : 'info'}
            data-read={notification.read || undefined}
          >
            <span className="cx-inbox-item__icon" aria-hidden="true">
              <Bell size={16} strokeWidth={2} />
            </span>
            <div className="cx-inbox-item__body">
              <p className="cx-inbox-item__title">{notification.message}</p>
              <p className="cx-inbox-item__meta">{formatDate(notification.createdAt, { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
            <button
              type="button"
              className="cx-inbox-action"
              onClick={() => removeNotification(notification.id)}
              aria-label={t('notifications.item.remove')}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HistorySection({ feed, isOpen }: { feed: ActivityInboxProps['feed']; isOpen: boolean }) {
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

// The one place for "what needs me" and "what happened": Home Assistant's
// problems, the app's own notifications and the logbook, a tab apart.
export function ActivityInbox({ open, onClose, initialTab = 'attention', attention, feed }: ActivityInboxProps) {
  const { t } = useI18n();
  const { markNotificationAsRead } = useNotifications();
  const [tab, setTab] = useState<InboxTab>(initialTab);
  // Ignoring used to be final, and one mistaken tap on "Ignore all" meant
  // turning every alert back on one by one in Settings. The undo goes straight
  // to the dismissals store that onIgnore, onIgnoreAll and onSnooze write to,
  // so the inbox needs nothing more from its parent.
  const { releaseItems } = useHomeAttentionSuppressions();
  const [lastUndo, setLastUndo] = useState<UndoBatch | null>(null);
  const [restoredId, setRestoredId] = useState<string | null>(null);
  const undoButtonRef = useRef<HTMLButtonElement | null>(null);
  const attentionPanelRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef(new Map<string, HTMLLIElement>());
  const undoMessageId = useId();
  const scope = attention.dismissalScope;

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [initialTab, open]);

  // The undo belongs to this visit of the inbox.
  useEffect(() => {
    if (!open) {
      setLastUndo(null);
      setRestoredId(null);
    }
  }, [open]);

  // The button that was pressed is gone with its alert, which would drop the
  // focus to the page; it lands on Undo instead, the one useful next step.
  useEffect(() => {
    if (lastUndo) undoButtonRef.current?.focus();
  }, [lastUndo]);

  // After Undo the alert is back, and focus goes to its first action; if it
  // did not come back (it cleared meanwhile), to the first thing in the tab.
  useEffect(() => {
    if (!restoredId) return;
    const row = rowsRef.current.get(restoredId);
    const target = row?.querySelector<HTMLElement>('button')
      ?? attentionPanelRef.current?.querySelector<HTMLElement>('button');
    target?.focus();
    setRestoredId(null);
  }, [attention.items, restoredId]);

  // Notifications seen during a visit count as read once the inbox closes:
  // while it is open, the new ones keep standing out. "Mark all read" is there
  // for the rest.
  const seenNotificationsRef = useRef(new Set<string>());
  const markReadRef = useRef(markNotificationAsRead);
  markReadRef.current = markNotificationAsRead;
  useEffect(() => {
    if (!open) return undefined;
    const seen = seenNotificationsRef.current;
    return () => {
      seen.forEach((id) => markReadRef.current(id));
      seen.clear();
    };
  }, [open]);

  const handleIgnore = (item: HomeAttentionItem) => {
    attention.onIgnore(item);
    setLastUndo({ kind: 'ignore', ids: [item.id], title: item.title });
  };

  const handleIgnoreAll = () => {
    // The same rule onIgnoreAll applies: critical items are never hidden.
    const ids = attention.items.filter((item) => item.severity !== 'critical').map((item) => item.id);
    attention.onIgnoreAll();
    if (ids.length > 0) setLastUndo({ kind: 'ignore', ids });
  };

  const handleSnooze = (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => {
    attention.onSnooze(item, preset);
    setLastUndo({ kind: 'snooze', ids: [item.id], title: item.title });
  };

  const handleUndo = () => {
    if (lastUndo) {
      releaseItems(lastUndo.ids);
      setRestoredId(lastUndo.ids[0] ?? null);
    }
    setLastUndo(null);
  };

  const undoMessage = (batch: UndoBatch) => {
    if (batch.kind === 'snooze') return t('compact.activity.snoozed', { title: batch.title ?? '' });
    return batch.ids.length === 1 && batch.title
      ? t('attention.ignored.one', { title: batch.title })
      : t('attention.ignored.many', { count: batch.ids.length });
  };

  const attentionLabel = attention.items.length > 0
    ? `${t('compact.activity.tab.attention')} · ${attention.items.length}`
    : t('compact.activity.tab.attention');
  const canSuppressSome = attention.items.some((item) => item.severity !== 'critical');

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.activity.title')} closeLabel={t('activity.close')}>
      <Tabs<InboxTab>
        label={t('compact.activity.title')}
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'attention', label: attentionLabel },
          { value: 'history', label: t('compact.activity.tab.history') },
        ]}
      >
        {tab === 'attention' ? (
          <div ref={attentionPanelRef} className="flex flex-col gap-4">
            {lastUndo ? (
              <div className="cx-inbox-undo" role="status">
                <p id={undoMessageId} className="cx-inbox-undo__text">
                  {undoMessage(lastUndo)}
                  {scope ? (
                    <>
                      <br />
                      {t(scope === 'household' ? 'compact.activity.hiddenFor.household' : 'compact.activity.hiddenFor.device')}
                    </>
                  ) : null}
                </p>
                <button
                  ref={undoButtonRef}
                  type="button"
                  className="cx-inbox-action"
                  aria-describedby={undoMessageId}
                  onClick={handleUndo}
                >
                  {t('attention.undo')}
                </button>
              </div>
            ) : null}
            {attention.items.length === 0 ? (
              <p className="cx-inbox-empty">{t('compact.activity.attention.empty')}</p>
            ) : (
              <>
                {canSuppressSome && (scope || attention.items.length > 1) ? (
                  <div className="cx-inbox-actions">
                    {scope ? (
                      <p className="cx-inbox-scope">
                        {t(scope === 'household' ? 'compact.activity.scope.household' : 'compact.activity.scope.device')}
                      </p>
                    ) : null}
                    {attention.items.length > 1 ? (
                      <button type="button" className="cx-header-button" onClick={handleIgnoreAll}>
                        <CheckCheck size={16} aria-hidden="true" />
                        {t('compact.activity.ignoreAll')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <ul className="cx-inbox-list">
                  {attention.items.map((item) => (
                    <AttentionRow
                      key={item.id}
                      item={item}
                      now={attention.now}
                      rowRef={(element) => {
                        if (element) rowsRef.current.set(item.id, element);
                        else rowsRef.current.delete(item.id);
                      }}
                      onOpen={(target) => {
                        onClose();
                        attention.onOpenItem(target);
                      }}
                      onSnooze={handleSnooze}
                      onIgnore={handleIgnore}
                    />
                  ))}
                </ul>
              </>
            )}
            <NotificationsSection onSeen={(id) => seenNotificationsRef.current.add(id)} />
          </div>
        ) : (
          <HistorySection feed={feed} isOpen={open && tab === 'history'} />
        )}
      </Tabs>
    </DetailSheet>
  );
}
