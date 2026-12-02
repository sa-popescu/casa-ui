import { useEffect, useState } from 'react';
import { GlassBottomSheet } from '../../components/ui/GlassBottomSheet';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfiguration/repositoryTypes';
import {
  NOTIFICATIONS_ACT_TYPE,
  NOTIFICATIONS_ITEM_TYPE,
} from '../../services/notificationRules/notificationRulesDocument';

/** One notification as Home Assistant keeps it (casaui/notifications/item). */
export type NotificationItem = {
  id: string;
  at: string | null;
  title: string;
  message: string;
  subtitle: string | null;
  page: string | null;
  entityId: string | null;
  entityName: string | null;
  recipients: string[];
  buttons: Array<{ actionId: string; title: string }>;
};

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);

export function parseNotificationItem(value: unknown): NotificationItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const id = text(raw.id);
  if (!id) return null;
  return {
    id,
    at: text(raw.at),
    title: text(raw.title) ?? '',
    message: text(raw.message) ?? '',
    subtitle: text(raw.subtitle),
    page: text(raw.page),
    entityId: text(raw.entity_id),
    entityName: text(raw.entity_name),
    recipients: Array.isArray(raw.recipients) ? raw.recipients.filter((entry): entry is string => typeof entry === 'string') : [],
    buttons: Array.isArray(raw.buttons)
      ? raw.buttons.flatMap((button) => {
          const entry = button && typeof button === 'object' ? (button as Record<string, unknown>) : {};
          const actionId = text(entry.action_id);
          const title = text(entry.title);
          return actionId && title ? [{ actionId, title }] : [];
        })
      : [],
  };
}

type Outcome = 'received' | 'snoozed' | 'acknowledged' | 'done' | 'failed' | 'expired' | 'refused' | 'ignored';
const OUTCOMES: readonly Outcome[] = ['received', 'snoozed', 'acknowledged', 'done', 'failed', 'expired', 'refused', 'ignored'];

type Load = { state: 'loading' } | { state: 'missing' } | { state: 'ready'; item: NotificationItem };

/**
 * A notification's own page, opened by tapping it on a phone: what it said,
 * when and to whom, what it is about, and its buttons while they still work.
 */
export function NotificationDetailSheet({
  notificationId,
  callApi,
  connected,
  onClose,
  onOpenEntity,
  onOpenPage,
}: {
  notificationId: string | null;
  callApi: DashboardHaApiCaller | null | undefined;
  connected: boolean;
  onClose: () => void;
  onOpenEntity: (entityId: string) => void;
  onOpenPage: (page: string) => void;
}) {
  const { t, formatDate } = useI18n();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    setOutcome(null);
    if (!notificationId) return;
    setLoad({ state: 'loading' });
    if (!connected || !callApi) return;
    let cancelled = false;
    void callApi({ type: NOTIFICATIONS_ITEM_TYPE, notification_id: notificationId }, { reportError: false })
      .catch(() => null)
      .then((answer) => {
        if (cancelled) return;
        const item = parseNotificationItem(answer);
        setLoad(item ? { state: 'ready', item } : { state: 'missing' });
      });
    return () => {
      cancelled = true;
    };
  }, [notificationId, connected, callApi]);

  const press = async (actionId: string) => {
    if (!callApi || busy) return;
    setBusy(true);
    try {
      const answer = await callApi({ type: NOTIFICATIONS_ACT_TYPE, action_id: actionId }, { reportError: false });
      const value = answer && typeof answer === 'object' ? (answer as Record<string, unknown>).outcome : null;
      setOutcome(OUTCOMES.includes(value as Outcome) ? (value as Outcome) : 'failed');
      // One press spends every button of the notification.
      setLoad((current) => (current.state === 'ready' ? { state: 'ready', item: { ...current.item, buttons: [] } } : current));
    } catch {
      setOutcome('failed');
    } finally {
      setBusy(false);
    }
  };

  const item = load.state === 'ready' ? load.item : null;
  const at = item?.at ? new Date(item.at) : null;

  return (
    <GlassBottomSheet
      isOpen={notificationId !== null}
      onClose={onClose}
      title={item?.title || t('notificationDetail.title')}
      showCloseButton
      zIndex={280}
    >
      <div className="flex flex-col gap-4 text-left" data-testid="notification-detail">
        {load.state === 'loading' ? <p className="text-sm opacity-70">{t('notificationDetail.loading')}</p> : null}
        {load.state === 'missing' ? <p className="text-sm">{t('notificationDetail.missing')}</p> : null}
        {item ? (
          <>
            {item.subtitle ? <p className="text-sm font-semibold">{item.subtitle}</p> : null}
            {item.message ? <p className="whitespace-pre-line text-base">{item.message}</p> : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {at && !Number.isNaN(at.getTime()) ? (
                <>
                  <dt className="opacity-70">{t('notificationDetail.sentAt')}</dt>
                  <dd>{formatDate(at, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
                </>
              ) : null}
              {item.recipients.length ? (
                <>
                  <dt className="opacity-70">{t('notificationDetail.sentTo')}</dt>
                  <dd>{item.recipients.join(', ')}</dd>
                </>
              ) : null}
            </dl>
            {item.buttons.length ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t('notificationDetail.actions')}>
                {item.buttons.map((button) => (
                  <button
                    key={button.actionId}
                    type="button"
                    className="ui-button ui-button-primary"
                    disabled={busy}
                    onClick={() => void press(button.actionId)}
                  >
                    {button.title}
                  </button>
                ))}
              </div>
            ) : null}
            {outcome ? (
              <p className="text-sm" role="status">
                {t(`notificationDetail.outcome.${outcome}` as TranslationKey)}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {item.entityId ? (
                <button type="button" className="ui-button" onClick={() => onOpenEntity(item.entityId!)}>
                  {t('notificationDetail.openEntity', { name: item.entityName ?? item.entityId })}
                </button>
              ) : null}
              {item.page ? (
                <button type="button" className="ui-button" onClick={() => onOpenPage(item.page!)}>
                  {t('notificationDetail.openPage')}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </GlassBottomSheet>
  );
}
