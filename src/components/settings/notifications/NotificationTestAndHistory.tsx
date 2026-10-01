import { useId, useState } from 'react';
import { History, LoaderCircle, RefreshCw, Send } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type {
  NotificationHistoryEntry,
  NotificationRecipients,
  NotificationTestAnswer,
} from '../../../services/notificationRulesProtocol';
import { KIND_ICONS } from './NotificationRuleList';
import { FIELD_CLASS, LABEL_CLASS } from './NotificationRuleFields';
import type { NotificationHistoryState } from './useNotificationRules';

type TestResult = NotificationTestAnswer | 'offline' | 'unsupported' | 'unauthorized' | 'error';

function testMessageKey(result: TestResult): TranslationKey {
  if (typeof result === 'string') {
    return result === 'offline' ? 'settings.notifications.offline' : result === 'unauthorized'
      ? 'settings.notifications.unauthorized'
      : 'settings.notifications.test.error';
  }
  return `settings.notifications.test.${result.status}` as TranslationKey;
}

/** "Trimite un test": one notification with a button to one person or device. */
export function NotificationTestCard({
  recipients,
  onSend,
  onSent,
}: {
  recipients: NotificationRecipients;
  onSend: (recipient: string) => Promise<TestResult>;
  onSent: () => void;
}) {
  const { t } = useI18n();
  const selectId = useId();
  const options = [
    ...recipients.people.filter((person) => person.services.length > 0).map((person) => ({ id: person.id, name: person.name })),
    ...recipients.devices.map((device) => ({ id: device.id, name: device.name })),
  ];
  const [recipient, setRecipient] = useState(options[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const send = async () => {
    setBusy(true);
    setResult(null);
    const answer = await onSend(recipient);
    setBusy(false);
    setResult(answer);
    onSent();
  };

  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-6" aria-labelledby={`${selectId}-title`}>
      <h2 id={`${selectId}-title`} className="font-semibold">
        {t('settings.notifications.test.title')}
      </h2>
      <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('settings.notifications.test.description')}</p>
      {options.length === 0 ? (
        <p className="mt-3 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.editor.noRecipients')}</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label htmlFor={selectId} className={LABEL_CLASS}>
              {t('settings.notifications.test.recipient')}
            </label>
            <select id={selectId} className={FIELD_CLASS} value={recipient} onChange={(event) => setRecipient(event.target.value)}>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={() => void send()} disabled={busy || !recipient} className="ui-button ui-button-primary">
            {busy ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : <Send size={16} aria-hidden="true" />}
            {t('settings.notifications.test.send')}
          </button>
        </div>
      )}
      {result !== null ? (
        <p role="status" className="mt-3 text-sm text-[color:var(--ui-text-secondary)]">
          {t(testMessageKey(result), {
            targets: typeof result === 'string' ? '' : result.targets.join(', '),
          })}
        </p>
      ) : null}
    </section>
  );
}

const FAILED_OUTCOMES = new Set(['failed', 'refused', 'throttled', 'no_recipients']);

function HistoryRow({ entry }: { entry: NotificationHistoryEntry }) {
  const { t, formatDate } = useI18n();
  const Icon = entry.ruleKind ? KIND_ICONS[entry.ruleKind] : Send;
  const title =
    entry.event === 'test'
      ? t('settings.notifications.history.test')
      : entry.ruleName ||
        (entry.ruleKind ? t(`settings.notifications.kind.${entry.ruleKind}` as TranslationKey) : t('settings.notifications.history.test'));
  const detail: string[] = [];
  if (entry.entityName) detail.push(entry.entityName);
  if (entry.event === 'action' && entry.verb) {
    detail.push(t(`settings.notifications.verb.${entry.verb}` as TranslationKey));
    if (entry.userName) detail.push(entry.userName);
  } else if (entry.recipients.length > 0) {
    detail.push(entry.recipients.join(', '));
  }
  const failed = FAILED_OUTCOMES.has(entry.outcome);
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-semibold">{title}</span>
          <span className={`text-xs ${failed ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-text-secondary)]'}`}>
            {t(`settings.notifications.outcome.${entry.outcome}` as TranslationKey)}
          </span>
        </p>
        {detail.length > 0 ? (
          <p className="truncate text-xs text-[color:var(--ui-text-secondary)]">{detail.join(' · ')}</p>
        ) : null}
      </div>
      <time dateTime={entry.at} className="shrink-0 text-xs text-[color:var(--ui-text-tertiary)]">
        {formatDate(new Date(entry.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
      </time>
    </li>
  );
}

/** What was sent and pressed, newest first. */
export function NotificationHistoryCard({
  state,
  onRefresh,
}: {
  state: NotificationHistoryState;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const busy = state.status === 'loading' || (state.status === 'ready' && state.refreshing);
  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-6" aria-labelledby="settings-notifications-history">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <History size={20} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-secondary)]" />
          <h2 id="settings-notifications-history" className="font-semibold">
            {t('settings.notifications.history.title')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={busy}
          aria-label={t('settings.notifications.history.refresh')}
          title={t('settings.notifications.history.refresh')}
          className="ui-control flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
        >
          <RefreshCw size={16} aria-hidden="true" className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.history.description')}</p>
      {state.status === 'ready' ? (
        state.entries.length === 0 ? (
          <p className="mt-3 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.history.empty')}</p>
        ) : (
          <ul className="mt-2 divide-y divide-[color:var(--ui-separator)]">
            {state.entries.map((entry, index) => (
              <HistoryRow key={`${entry.at}-${index}`} entry={entry} />
            ))}
          </ul>
        )
      ) : (
        <p className="mt-3 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
          {t(state.status === 'loading' ? 'settings.notifications.history.loading' : 'settings.notifications.history.error')}
        </p>
      )}
    </section>
  );
}
