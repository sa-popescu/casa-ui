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
  type LucideIcon,
} from 'lucide-react';
import { DetailSheet, SegmentedControl } from '../../components/compact';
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
  };
  feed: Omit<UseActivityFeedInput, 'isOpen'> & { userNamesById?: Record<string, string> };
};

const CATEGORY_ICON: Record<HomeAttentionCategory, LucideIcon> = {
  safety: Droplets,
  security: LockOpen,
  opening: DoorOpen,
  availability: WifiOff,
  battery: BatteryLow,
  configuration: Wrench,
};

const SEVERITY_ICON: Record<HomeAttentionSeverity, LucideIcon> = {
  critical: ShieldAlert,
  warning: TriangleAlert,
  info: CircleAlert,
};

const SNOOZE_PRESETS: HomeAttentionSnoozePreset[] = ['hour', 'evening', 'tomorrow'];

// What the last Ignore or Ignore all hid, so it can be taken back.
type IgnoredBatch = { ids: string[]; title?: string };

function AttentionRow({
  item,
  now,
  onOpen,
  onSnooze,
  onIgnore,
}: {
  item: HomeAttentionItem;
  now: number;
  onOpen: (item: HomeAttentionItem) => void;
  onSnooze: (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => void;
  onIgnore: (item: HomeAttentionItem) => void;
}) {
  const { t } = useI18n();
  const [isSnoozeOpen, setIsSnoozeOpen] = useState(false);
  const Icon = CATEGORY_ICON[item.category] ?? SEVERITY_ICON[item.severity];
  const duration = formatHomeAttentionDuration(item.activeSince, now);
  const context = item.areaName || item.deviceName || item.entityId;
  const canSuppress = item.severity !== 'critical';
  const snoozeLabels: Record<HomeAttentionSnoozePreset, string> = {
    hour: t('attention.snooze.hour'),
    evening: t('attention.snooze.evening'),
    tomorrow: t('attention.snooze.tomorrow'),
  };

  return (
    <li className="cx-inbox-item" data-severity={item.severity}>
      <span className="cx-inbox-item__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>
      <div className="cx-inbox-item__body">
        <p className="cx-inbox-item__title">{item.title}</p>
        <p className="cx-inbox-item__meta">
          {[item.description, context, duration].filter(Boolean).join(' · ')}
        </p>
        <div className="cx-inbox-item__actions">
          {item.entityId ? (
            <button type="button" className="cx-inbox-action" onClick={() => onOpen(item)}>
              {t('compact.activity.open')}
            </button>
          ) : null}
          {canSuppress ? (
            <>
              <button
                type="button"
                className="cx-inbox-action"
                aria-expanded={isSnoozeOpen}
                onClick={() => setIsSnoozeOpen((value) => !value)}
              >
                {t('compact.activity.snooze')}
              </button>
              <button type="button" className="cx-inbox-action" onClick={() => onIgnore(item)}>
                {t('compact.activity.ignore')}
              </button>
            </>
          ) : (
            <span className="cx-inbox-item__pinned">{t('attention.alwaysVisible')}</span>
          )}
        </div>
        {isSnoozeOpen ? (
          <div className="cx-inbox-item__actions" role="group" aria-label={t('compact.activity.snooze')}>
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

function NotificationsSection() {
  const { t, formatDate } = useI18n();
  const { notifications, markAllAsRead, clearNotifications, removeNotification } = useNotifications();
  if (notifications.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="cx-inbox-notifications">
      <div className="cx-section-header">
        <h3 id="cx-inbox-notifications" className="cx-section-header__title">{t('notifications.title')}</h3>
        <span className="cx-section-header__action flex gap-1">
          <button type="button" className="cx-link-button" onClick={markAllAsRead}>
            {t('notifications.markAllRead')}
          </button>
          <button type="button" className="cx-link-button" onClick={clearNotifications}>
            {t('notifications.clearAll')}
          </button>
        </span>
      </div>
      <ul className="cx-inbox-list">
        {notifications.map((notification: { id: string; type: string; message: string; createdAt: number; read: boolean }) => (
          <li key={notification.id} className="cx-inbox-item" data-severity={notification.type === 'alert' ? 'critical' : notification.type === 'warning' ? 'warning' : 'info'} data-read={notification.read || undefined}>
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
  const { markAllAsRead, unreadCount } = useNotifications();
  const [tab, setTab] = useState<InboxTab>(initialTab);
  // Ignoring used to be final, and one mistaken tap on "Ignore all" meant
  // turning every alert back on one by one in Settings. The undo goes straight
  // to the dismissals store that onIgnore and onIgnoreAll write to, so the
  // inbox needs nothing more from its parent.
  const { releaseItems } = useHomeAttentionSuppressions();
  const [lastIgnored, setLastIgnored] = useState<IgnoredBatch | null>(null);
  const undoButtonRef = useRef<HTMLButtonElement | null>(null);
  const undoMessageId = useId();

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [initialTab, open]);

  // The undo belongs to this visit of the inbox.
  useEffect(() => {
    if (!open) setLastIgnored(null);
  }, [open]);

  // The button that was pressed is gone with its alert, which would drop the
  // focus to the page; it lands on Undo instead, the one useful next step.
  useEffect(() => {
    if (lastIgnored) undoButtonRef.current?.focus();
  }, [lastIgnored]);

  const handleIgnore = (item: HomeAttentionItem) => {
    attention.onIgnore(item);
    setLastIgnored({ ids: [item.id], title: item.title });
  };

  const handleIgnoreAll = () => {
    // The same rule onIgnoreAll applies: critical items are never hidden.
    const ids = attention.items.filter((item) => item.severity !== 'critical').map((item) => item.id);
    attention.onIgnoreAll();
    if (ids.length > 0) setLastIgnored({ ids });
  };

  const handleUndo = () => {
    if (lastIgnored) releaseItems(lastIgnored.ids);
    setLastIgnored(null);
  };

  // Opening the attention tab is reading the notifications on it.
  useEffect(() => {
    if (open && tab === 'attention' && unreadCount > 0) markAllAsRead();
  }, [markAllAsRead, open, tab, unreadCount]);

  const attentionLabel = attention.items.length > 0
    ? `${t('compact.activity.tab.attention')} · ${attention.items.length}`
    : t('compact.activity.tab.attention');

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.activity.title')} closeLabel={t('activity.close')}>
      <SegmentedControl<InboxTab>
        label={t('compact.activity.title')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'attention', label: attentionLabel },
          { value: 'history', label: t('compact.activity.tab.history') },
        ]}
      />

      {tab === 'attention' ? (
        <div className="flex flex-col gap-5">
          {lastIgnored ? (
            <div className="cx-inbox-undo" role="status">
              <p id={undoMessageId} className="cx-inbox-undo__text">
                {lastIgnored.ids.length === 1 && lastIgnored.title
                  ? t('attention.ignored.one', { title: lastIgnored.title })
                  : t('attention.ignored.many', { count: lastIgnored.ids.length })}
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
            {attention.items.some((item) => item.severity !== 'critical') && attention.items.length > 1 ? (
              <div className="cx-inbox-actions">
                <button type="button" className="cx-header-button" onClick={handleIgnoreAll}>
                  <CheckCheck size={16} aria-hidden="true" />
                  {t('compact.activity.ignoreAll')}
                </button>
              </div>
            ) : null}
            <ul className="cx-inbox-list">
              {attention.items.map((item) => (
                <AttentionRow
                  key={item.id}
                  item={item}
                  now={attention.now}
                  onOpen={(target) => {
                    onClose();
                    attention.onOpenItem(target);
                  }}
                  onSnooze={attention.onSnooze}
                  onIgnore={handleIgnore}
                />
              ))}
            </ul>
            </>
          )}
          <NotificationsSection />
        </div>
      ) : (
        <HistorySection feed={feed} isOpen={open && tab === 'history'} />
      )}
    </DetailSheet>
  );
}
