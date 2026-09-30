import { useId } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { MockEntityStateMap } from '../../../types/ha';
import GlassToggle from '../../ui/GlassToggle';
import { GlassSegmentSelect } from '../../ui/GlassSegmentSelect';
import {
  CUSTOM_ACTION_VERBS,
  type CustomActionVerb,
  type NotificationRule,
} from '../../../services/notificationRulesProtocol';
import {
  actionTargetCandidates,
  entityCandidates,
  formatMinutes,
  minuteChoices,
  switchLeftOnMode,
  thresholdChoices,
} from './notificationRulesModel';
import { EntityPicker } from './NotificationPickers';

export const FIELD_CLASS = 'ui-input h-11 w-full min-w-0 rounded-xl px-3 text-sm outline-none';
export const LABEL_CLASS = 'mb-1.5 block text-sm font-semibold';
export const HINT_CLASS = 'mt-1.5 text-xs leading-5 text-[color:var(--ui-text-secondary)]';

/** A labelled select of whole numbers, shown as durations or percentages. */
export function NumberSelect({
  label,
  value,
  choices,
  format,
  onChange,
}: {
  label: string;
  value: number;
  choices: number[];
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>
        {label}
      </label>
      <select id={id} className={FIELD_CLASS} value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {format(choice)}
          </option>
        ))}
      </select>
    </div>
  );
}

function CustomActionFields({
  rule,
  states,
  onChange,
}: {
  rule: Extract<NotificationRule, { kind: 'custom' }>;
  states: MockEntityStateMap;
  onChange: (rule: NotificationRule) => void;
}) {
  const { t } = useI18n();
  const verbId = useId();
  const targetId = useId();
  const messageId = useId();
  const verb = rule.action?.verb ?? '';
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={verbId} className={LABEL_CLASS}>
            {t('settings.notifications.editor.action')}
          </label>
          <select
            id={verbId}
            className={FIELD_CLASS}
            value={verb}
            onChange={(event) => {
              const next = event.target.value as CustomActionVerb | '';
              onChange({ ...rule, action: next ? { verb: next, entity_id: rule.action?.entity_id ?? null } : null });
            }}
          >
            <option value="">{t('settings.notifications.editor.actionNone')}</option>
            {CUSTOM_ACTION_VERBS.map((option) => (
              <option key={option} value={option}>
                {t(`settings.notifications.verb.${option}` as TranslationKey)}
              </option>
            ))}
          </select>
        </div>
        {rule.action ? (
          <div>
            <label htmlFor={targetId} className={LABEL_CLASS}>
              {t('settings.notifications.editor.actionTarget')}
            </label>
            <select
              id={targetId}
              className={FIELD_CLASS}
              value={rule.action.entity_id ?? ''}
              onChange={(event) =>
                onChange({ ...rule, action: { verb: rule.action!.verb, entity_id: event.target.value || null } })
              }
            >
              <option value="">{t('settings.notifications.editor.actionTargetSame')}</option>
              {actionTargetCandidates(rule.action.verb, states).map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      <div>
        <label htmlFor={messageId} className={LABEL_CLASS}>
          {t('settings.notifications.editor.message')}
        </label>
        <input
          id={messageId}
          className={FIELD_CLASS}
          value={rule.message}
          maxLength={160}
          onChange={(event) => onChange({ ...rule, message: event.target.value })}
        />
        <p className={HINT_CLASS}>{t('settings.notifications.editor.messageHint')}</p>
      </div>
    </>
  );
}

/** The fields that differ between templates: what is watched and when. */
export function NotificationRuleFields({
  rule,
  states,
  onChange,
}: {
  rule: NotificationRule;
  states: MockEntityStateMap;
  onChange: (rule: NotificationRule) => void;
}) {
  const { t } = useI18n();
  const stateId = useId();
  const minutes = minuteChoices(rule);
  const canBeAuto = rule.kind === 'low_battery' || rule.kind === 'safety';
  const auto = canBeAuto && rule.entities.length === 0;
  const firstState = rule.entities[0] ? states[rule.entities[0]]?.state : undefined;

  return (
    <div className="grid gap-4">
      {rule.kind === 'left_on' ? (
        <div>
          <span className={LABEL_CLASS}>{t('settings.notifications.editor.mode')}</span>
          <GlassSegmentSelect
            ariaLabel={t('settings.notifications.editor.mode')}
            value={rule.mode}
            options={[
              { value: 'away', label: t('settings.notifications.editor.modeAway') },
              { value: 'duration', label: t('settings.notifications.editor.modeDuration') },
            ]}
            onChange={(mode) => onChange(switchLeftOnMode(rule, mode))}
          />
        </div>
      ) : null}

      {canBeAuto ? (
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold">{t(`settings.notifications.auto.${rule.kind === 'safety' ? 'safety' : 'battery'}` as TranslationKey)}</p>
            <p className={HINT_CLASS}>
              {t(rule.kind === 'safety' ? 'settings.notifications.editor.autoHintSafety' : 'settings.notifications.editor.autoHintBattery')}
            </p>
          </div>
          <GlassToggle
            checked={auto}
            label={t(`settings.notifications.auto.${rule.kind === 'safety' ? 'safety' : 'battery'}` as TranslationKey)}
            onChange={(checked) =>
              onChange({ ...rule, entities: checked ? [] : entityCandidates(rule.kind, states).slice(0, 1).map((entry) => entry.id) })
            }
          />
        </div>
      ) : null}

      {!auto ? (
        <EntityPicker
          label={t('settings.notifications.editor.entities')}
          candidates={entityCandidates(rule.kind, states, rule.entities)}
          selected={rule.entities}
          onChange={(entities) => onChange({ ...rule, entities })}
        />
      ) : null}

      {rule.kind === 'custom' ? (
        <div>
          <label htmlFor={stateId} className={LABEL_CLASS}>
            {t('settings.notifications.editor.state')}
          </label>
          <input
            id={stateId}
            className={FIELD_CLASS}
            value={rule.state}
            maxLength={64}
            onChange={(event) => onChange({ ...rule, state: event.target.value })}
          />
          <p className={HINT_CLASS}>
            {firstState
              ? t('settings.notifications.editor.stateNow', { state: firstState })
              : t('settings.notifications.editor.stateHint')}
          </p>
        </div>
      ) : null}

      {minutes.length > 0 || rule.kind === 'low_battery' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {minutes.length > 0 ? (
            <NumberSelect
              label={t(`settings.notifications.editor.minutes.${rule.kind === 'left_on' ? `left_on_${rule.mode}` : rule.kind}` as TranslationKey)}
              value={rule.minutes}
              choices={minutes}
              format={(value) => formatMinutes(t, value)}
              onChange={(value) => onChange({ ...rule, minutes: value })}
            />
          ) : null}
          {rule.kind === 'low_battery' ? (
            <NumberSelect
              label={t('settings.notifications.editor.threshold')}
              value={rule.threshold}
              choices={thresholdChoices(rule.threshold)}
              format={(value) => t('settings.notifications.summary.threshold', { value })}
              onChange={(value) => onChange({ ...rule, threshold: value })}
            />
          ) : null}
        </div>
      ) : null}

      {rule.kind === 'custom' ? <CustomActionFields rule={rule} states={states} onChange={onChange} /> : null}
    </div>
  );
}
