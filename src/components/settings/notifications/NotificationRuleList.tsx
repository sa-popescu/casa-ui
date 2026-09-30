import {
  BatteryLow,
  ChevronRight,
  DoorOpen,
  Droplets,
  Lightbulb,
  Plus,
  SlidersHorizontal,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { MockEntityStateMap } from '../../../types/ha';
import GlassToggle from '../../ui/GlassToggle';
import type {
  NotificationRecipients,
  NotificationRule,
  NotificationRuleKind,
  NotificationRuleStatus,
} from '../../../services/notificationRulesProtocol';
import { RULE_TEMPLATES, ruleSummary, ruleTitle } from './notificationRulesModel';

export const KIND_ICONS: Record<NotificationRuleKind, LucideIcon> = {
  left_open: DoorOpen,
  left_on: Lightbulb,
  unavailable: WifiOff,
  low_battery: BatteryLow,
  safety: Droplets,
  custom: SlidersHorizontal,
};

function KindIcon({ kind }: { kind: NotificationRuleKind }) {
  const Icon = KIND_ICONS[kind];
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--ui-fill-secondary)] text-[color:var(--ui-text-secondary)]">
      <Icon size={18} aria-hidden="true" />
    </span>
  );
}

/** The rules: on/off, what they watch and when they last sent. */
export function NotificationRuleList({
  rules,
  status,
  states,
  recipients,
  busy,
  onToggle,
  onEdit,
  onAdd,
}: {
  rules: NotificationRule[];
  status: Record<string, NotificationRuleStatus>;
  states: MockEntityStateMap;
  recipients: NotificationRecipients;
  busy: boolean;
  onToggle: (id: string, enabled: boolean) => void;
  onEdit: (rule: NotificationRule) => void;
  onAdd: () => void;
}) {
  const { t, formatDate } = useI18n();
  const lastSent = (id: string) => {
    const at = status[id]?.lastSentAt;
    return at
      ? t('settings.notifications.lastSent', {
          time: formatDate(new Date(at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        })
      : t('settings.notifications.neverSent');
  };

  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-6" aria-labelledby="settings-notifications-rules">
      <div className="flex items-center justify-between gap-3">
        <h2 id="settings-notifications-rules" className="font-semibold">
          {t('settings.notifications.rules')}
        </h2>
        <button type="button" onClick={onAdd} className="ui-button">
          <Plus size={16} aria-hidden="true" />
          {t('settings.notifications.add')}
        </button>
      </div>
      {rules.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('settings.notifications.empty')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-[color:var(--ui-separator)]">
          {rules.map((rule) => {
            const title = ruleTitle(t, rule);
            return (
              <li key={rule.id} className="flex min-h-16 items-center gap-3 py-2">
                <button
                  type="button"
                  onClick={() => onEdit(rule)}
                  aria-label={t('settings.notifications.edit', { name: title })}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
                >
                  <KindIcon kind={rule.kind} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-semibold ${rule.enabled ? '' : 'text-[color:var(--ui-text-secondary)]'}`}>
                      {title}
                    </span>
                    <span className="block truncate text-xs text-[color:var(--ui-text-secondary)]">
                      {ruleSummary(t, rule, states, recipients)}
                    </span>
                    <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">{lastSent(rule.id)}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                </button>
                <GlassToggle
                  checked={rule.enabled}
                  disabled={busy}
                  label={t('settings.notifications.enabledLabel', { name: title })}
                  onChange={(enabled) => onToggle(rule.id, enabled)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The six templates to start a rule from. */
export function NotificationTemplateChooser({
  onChoose,
  onCancel,
}: {
  onChoose: (kind: NotificationRuleKind) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <section className="dashboard-content-surface max-w-3xl rounded-xl p-5 sm:p-6" aria-labelledby="settings-notifications-templates">
      <h2 id="settings-notifications-templates" className="font-semibold">
        {t('settings.notifications.chooseTemplate')}
      </h2>
      <ul className="mt-3 divide-y divide-[color:var(--ui-separator)]">
        {RULE_TEMPLATES.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              onClick={() => onChoose(kind)}
              className="flex min-h-16 w-full items-center gap-3 rounded-lg py-2 text-left"
            >
              <KindIcon kind={kind} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{t(`settings.notifications.kind.${kind}` as TranslationKey)}</span>
                <span className="block text-xs leading-5 text-[color:var(--ui-text-secondary)]">
                  {t(`settings.notifications.kindHint.${kind}` as TranslationKey)}
                </span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onCancel} className="ui-button mt-3">
        {t('settings.notifications.cancel')}
      </button>
    </section>
  );
}
