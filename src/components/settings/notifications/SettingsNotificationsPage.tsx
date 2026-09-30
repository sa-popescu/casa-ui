import { useState } from 'react';
import { LoaderCircle, LockKeyhole } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { MockEntityStateMap } from '../../../types/ha';
import type { NotificationRule } from '../../../services/notificationRulesProtocol';
import { createRule, removeRule, setRuleEnabled, upsertRule } from './notificationRulesModel';
import { NotificationRuleEditor } from './NotificationRuleEditor';
import { NotificationRuleList, NotificationTemplateChooser } from './NotificationRuleList';
import { NotificationHistoryCard, NotificationTestCard } from './NotificationTestAndHistory';
import {
  useNotificationHistory,
  useNotificationRules,
  type NotificationsApiCaller,
  type SaveOutcome,
} from './useNotificationRules';

type View = { name: 'list' } | { name: 'choose' } | { name: 'edit'; rule: NotificationRule; isNew: boolean };

const STATUS_KEYS: Record<'loading' | 'offline' | 'unsupported' | 'unauthorized' | 'error', TranslationKey> = {
  loading: 'settings.notifications.loading',
  offline: 'settings.notifications.offline',
  unsupported: 'settings.notifications.unsupported',
  unauthorized: 'settings.notifications.unauthorized',
  error: 'settings.notifications.error',
};

const SAVE_KEYS: Record<SaveOutcome, TranslationKey> = {
  saved: 'settings.notifications.saved',
  conflict: 'settings.notifications.saveConflict',
  offline: 'settings.notifications.offline',
  unsupported: 'settings.notifications.unsupported',
  unauthorized: 'settings.notifications.unauthorized',
  error: 'settings.notifications.saveError',
};

/**
 * Settings › Administration › Notifications: the rules the Casa UI
 * integration runs to send push notifications with buttons to the phones of
 * the house, a test, and what was sent. Administrators only: the page is
 * reached from the hub by them alone, and the integration refuses everyone
 * else anyway.
 */
export default function SettingsNotificationsPage({
  connected,
  callApi,
  states,
  canManage,
}: {
  connected: boolean;
  callApi?: NotificationsApiCaller;
  states: MockEntityStateMap;
  canManage: boolean;
}) {
  const { t } = useI18n();
  const { state, save, sendTest } = useNotificationRules({ connected: connected && canManage, callApi });
  const history = useNotificationHistory({ connected: connected && canManage, callApi });
  const [view, setView] = useState<View>({ name: 'list' });
  const [feedback, setFeedback] = useState<SaveOutcome | null>(null);
  const [busy, setBusy] = useState(false);

  if (!canManage) {
    return (
      <section className="dashboard-content-surface max-w-3xl rounded-xl p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <LockKeyhole size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
          <div>
            <h2 className="font-semibold">{t('settings.accessUnavailable')}</h2>
            <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('settings.notifications.unauthorized')}</p>
          </div>
        </div>
      </section>
    );
  }

  if (state.status !== 'ready') {
    return (
      <section className="dashboard-content-surface max-w-3xl rounded-xl p-5 sm:p-6">
        <p className="flex items-center gap-2 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
          {state.status === 'loading' ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : null}
          {t(STATUS_KEYS[state.status])}
        </p>
      </section>
    );
  }

  const { snapshot } = state;
  const rules = snapshot.document.rules;
  const run = async (change: (current: NotificationRule[]) => NotificationRule[]) => {
    setBusy(true);
    const outcome = await save(change);
    setBusy(false);
    setFeedback(outcome);
    if (outcome === 'saved') void history.refresh();
    return outcome === 'saved';
  };

  if (view.name === 'choose') {
    return (
      <NotificationTemplateChooser
        onCancel={() => setView({ name: 'list' })}
        onChoose={(kind) =>
          setView({ name: 'edit', isNew: true, rule: createRule(kind, rules.map((rule) => rule.id), snapshot.recipients) })
        }
      />
    );
  }

  if (view.name === 'edit') {
    return (
      <NotificationRuleEditor
        key={view.rule.id}
        rule={view.rule}
        isNew={view.isNew}
        states={states}
        recipients={snapshot.recipients}
        onSave={(rule) => run((current) => upsertRule(current, rule))}
        onDelete={(id) => run((current) => removeRule(current, id))}
        onClose={() => setView({ name: 'list' })}
      />
    );
  }

  const languageKey = `language.name.${snapshot.language}` as TranslationKey;
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">
        {t('settings.notifications.intro', {
          count: rules.filter((rule) => rule.enabled).length,
          language: ['it', 'en', 'fr', 'ro'].includes(snapshot.language) ? t(languageKey) : snapshot.language,
        })}
      </p>
      {feedback ? (
        <p role="status" className={`text-sm ${feedback === 'saved' ? 'text-[color:var(--ui-text-secondary)]' : 'text-[color:var(--ui-danger)]'}`}>
          {t(SAVE_KEYS[feedback])}
        </p>
      ) : null}
      <NotificationRuleList
        rules={rules}
        status={snapshot.ruleStatus}
        states={states}
        recipients={snapshot.recipients}
        busy={busy}
        onToggle={(id, enabled) => void run((current) => setRuleEnabled(current, id, enabled))}
        onEdit={(rule) => {
          setFeedback(null);
          setView({ name: 'edit', isNew: false, rule });
        }}
        onAdd={() => {
          setFeedback(null);
          setView({ name: 'choose' });
        }}
      />
      <NotificationTestCard recipients={snapshot.recipients} onSend={sendTest} onSent={() => void history.refresh()} />
      <NotificationHistoryCard state={history.state} onRefresh={() => void history.refresh()} />
    </div>
  );
}
