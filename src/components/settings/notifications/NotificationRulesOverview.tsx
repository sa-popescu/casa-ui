import { LoaderCircle } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { KIND_ICONS } from './NotificationRuleList';
import { describeRule } from './notificationRulesModel';
import { useNotificationSummary, type NotificationsApiCaller } from './useNotificationRules';

const STATUS_KEYS: Record<'loading' | 'offline' | 'unsupported' | 'unauthorized' | 'error', TranslationKey> = {
  loading: 'settings.notifications.loading',
  offline: 'settings.notifications.offline',
  unsupported: 'settings.notifications.unsupported',
  unauthorized: 'settings.notifications.readOnly.unavailable',
  error: 'settings.notifications.error',
};

/**
 * The house's notification rules for a member: what each does in plain
 * words, whether it is on and who receives it. Read-only; no editor, no
 * test and no history (casaui/notifications/summary).
 */
export function NotificationRulesOverview({
  connected,
  callApi,
  states,
}: {
  connected: boolean;
  callApi?: NotificationsApiCaller;
  states: HaEntityStateMap;
}) {
  const { t } = useI18n();
  const state = useNotificationSummary({ connected, callApi });

  return (
    <section className="dashboard-content-surface max-w-3xl rounded-xl p-5 sm:p-6" aria-labelledby="settings-notifications-overview">
      <h2 id="settings-notifications-overview" className="font-semibold">
        {t('settings.notifications.readOnly.title')}
      </h2>
      <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
        {t('settings.notifications.readOnly.description')}
      </p>
      {state.status !== 'ready' ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
          {state.status === 'loading' ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : null}
          {t(STATUS_KEYS[state.status])}
        </p>
      ) : state.rules.length === 0 ? (
        <p className="mt-4 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.readOnly.empty')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-[color:var(--ui-separator)]">
          {state.rules.map((rule) => {
            const Icon = KIND_ICONS[rule.kind];
            const [condition, ...details] = describeRule(t, rule, states);
            return (
              <li key={rule.id} className="flex items-start gap-3 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--ui-fill-secondary)] text-[color:var(--ui-text-secondary)]">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className={`text-sm font-semibold ${rule.enabled ? '' : 'text-[color:var(--ui-text-secondary)]'}`}>
                      {rule.name.trim() || t(`settings.notifications.kind.${rule.kind}` as TranslationKey)}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        rule.enabled ? 'ui-selected' : 'bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
                      }`}
                    >
                      {t(rule.enabled ? 'settings.notifications.readOnly.on' : 'settings.notifications.readOnly.off')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm leading-6">{condition}</p>
                  {details.length > 0 ? (
                    <p className="text-xs leading-5 text-[color:var(--ui-text-secondary)]">{details.join(' ')}</p>
                  ) : null}
                  {rule.recipients.length > 0 ? (
                    <p className="mt-0.5 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
                      {t('settings.notifications.readOnly.recipients', { names: rule.recipients.join(', ') })}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
