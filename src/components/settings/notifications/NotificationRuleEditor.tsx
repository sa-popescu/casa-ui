import { useId, useState } from 'react';
import { ArrowLeft, LoaderCircle, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { MockEntityStateMap } from '../../../types/ha';
import GlassToggle from '../../ui/GlassToggle';
import SettingsConfirmDialog from '../SettingsConfirmDialog';
import type { NotificationRecipients, NotificationRule } from '../../../services/notificationRulesProtocol';
import { formatMinutes, repeatChoices, ruleIssues, ruleTitle } from './notificationRulesModel';
import { FIELD_CLASS, HINT_CLASS, LABEL_CLASS, NotificationRuleFields } from './NotificationRuleFields';
import { RecipientsPicker } from './NotificationPickers';

const SECTION_CLASS = 'dashboard-content-surface rounded-xl p-5 sm:p-6';
const DEFAULT_QUIET_HOURS = { start: '22:00', end: '07:00' };

/**
 * One rule, edited as a draft: nothing reaches Home Assistant until Save,
 * and Save stays off while something the integration would refuse is missing.
 */
export function NotificationRuleEditor({
  rule,
  isNew,
  states,
  recipients,
  onSave,
  onDelete,
  onClose,
}: {
  rule: NotificationRule;
  isNew: boolean;
  states: MockEntityStateMap;
  recipients: NotificationRecipients;
  onSave: (rule: NotificationRule) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(rule);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const nameId = useId();
  const repeatId = useId();
  const quietFromId = useId();
  const quietToId = useId();
  const issues = ruleIssues(draft);
  const repeats = repeatChoices(draft);

  const save = async () => {
    setBusy(true);
    const saved = await onSave(draft);
    setBusy(false);
    if (saved) onClose();
  };

  const remove = async () => {
    setConfirmingDelete(false);
    setBusy(true);
    const removed = await onDelete(draft.id);
    setBusy(false);
    if (removed) onClose();
  };

  return (
    <div className="max-w-3xl space-y-4">
      <button type="button" onClick={onClose} className="ui-button ui-button-ghost -ml-2">
        <ArrowLeft size={16} aria-hidden="true" />
        {t('settings.notifications.editor.back')}
      </button>

      <section className={SECTION_CLASS} aria-labelledby={`${nameId}-heading`}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={`${nameId}-heading`} className="font-semibold">
              {isNew ? t('settings.notifications.editor.newTitle') : ruleTitle(t, draft)}
            </h2>
            <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">
              {t(`settings.notifications.kindHint.${draft.kind}` as TranslationKey)}
            </p>
          </div>
          <GlassToggle
            checked={draft.enabled}
            label={t('settings.notifications.editor.enabled')}
            onChange={(enabled) => setDraft({ ...draft, enabled })}
          />
        </div>
        <div className="mt-5 grid gap-4">
          <div>
            <label htmlFor={nameId} className={LABEL_CLASS}>
              {t('settings.notifications.editor.name')}
            </label>
            <input
              id={nameId}
              className={FIELD_CLASS}
              value={draft.name}
              maxLength={60}
              placeholder={t(`settings.notifications.kind.${draft.kind}` as TranslationKey)}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <NotificationRuleFields rule={draft} states={states} onChange={setDraft} />
        </div>
      </section>

      <section className={SECTION_CLASS}>
        <h2 className="font-semibold">{t('settings.notifications.editor.recipients')}</h2>
        <p className={`${HINT_CLASS} mb-3`}>{t('settings.notifications.editor.recipientsHint')}</p>
        <RecipientsPicker
          recipients={recipients}
          selected={draft.recipients}
          onChange={(next) => setDraft({ ...draft, recipients: next })}
        />
      </section>

      <section className={`${SECTION_CLASS} grid gap-4`}>
        {draft.kind === 'safety' ? (
          <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.editor.safetyNote')}</p>
        ) : (
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">{t('settings.notifications.editor.quietHours')}</p>
                <p className={HINT_CLASS}>{t('settings.notifications.editor.quietHoursHint')}</p>
              </div>
              <GlassToggle
                checked={draft.quiet_hours !== null}
                label={t('settings.notifications.editor.quietHours')}
                onChange={(checked) => setDraft({ ...draft, quiet_hours: checked ? DEFAULT_QUIET_HOURS : null })}
              />
            </div>
            {draft.quiet_hours ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                {(['start', 'end'] as const).map((edge) => (
                  <div key={edge}>
                    <label htmlFor={edge === 'start' ? quietFromId : quietToId} className={LABEL_CLASS}>
                      {t(edge === 'start' ? 'settings.notifications.editor.quietFrom' : 'settings.notifications.editor.quietTo')}
                    </label>
                    <input
                      id={edge === 'start' ? quietFromId : quietToId}
                      type="time"
                      className={FIELD_CLASS}
                      value={draft.quiet_hours![edge]}
                      onChange={(event) => {
                        const value = event.target.value.slice(0, 5);
                        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
                          setDraft({ ...draft, quiet_hours: { ...draft.quiet_hours!, [edge]: value } });
                        }
                      }}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {repeats.length > 0 ? (
          <div>
            <label htmlFor={repeatId} className={LABEL_CLASS}>
              {t('settings.notifications.editor.repeat')}
            </label>
            <select
              id={repeatId}
              className={FIELD_CLASS}
              value={draft.repeat_minutes ?? ''}
              onChange={(event) =>
                setDraft({ ...draft, repeat_minutes: event.target.value ? Number(event.target.value) : null } as NotificationRule)
              }
            >
              {repeats.map((choice) => (
                <option key={choice ?? 'once'} value={choice ?? ''}>
                  {choice === null
                    ? t('settings.notifications.editor.repeatOnce')
                    : t('settings.notifications.editor.repeatEvery', { duration: formatMinutes(t, choice) })}
                </option>
              ))}
            </select>
            <p className={HINT_CLASS}>
              {t(draft.kind === 'safety' ? 'settings.notifications.editor.repeatHintSafety' : 'settings.notifications.editor.repeatHint')}
            </p>
          </div>
        ) : (
          <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.editor.repeatBattery')}</p>
        )}
      </section>

      {issues.length > 0 ? (
        <ul className="space-y-1 text-sm text-[color:var(--ui-warning)]" aria-live="polite">
          {issues.map((issue) => (
            <li key={issue}>{t(`settings.notifications.issue.${issue}` as TranslationKey)}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || issues.length > 0}
          className="ui-button ui-button-primary"
        >
          {busy ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : null}
          {t(busy ? 'settings.notifications.editor.saving' : 'settings.notifications.editor.save')}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className="ui-button">
          {t('settings.notifications.cancel')}
        </button>
        {!isNew ? (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            disabled={busy}
            className="ui-button ui-button-danger sm:ml-auto"
          >
            <Trash2 size={16} aria-hidden="true" />
            {t('settings.notifications.editor.delete')}
          </button>
        ) : null}
      </div>

      <SettingsConfirmDialog
        isOpen={confirmingDelete}
        title={t('settings.notifications.editor.deleteConfirm', { name: ruleTitle(t, draft) })}
        description={t('settings.notifications.editor.deleteDescription')}
        confirmLabel={t('settings.notifications.editor.delete')}
        tone="danger"
        onConfirm={() => void remove()}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}
