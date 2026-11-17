import { useState } from 'react';
import type { HomeAttentionSuppression } from '../homeAttention/homeAttentionSuppressions';
import {
  BatteryLow,
  BellRing,
  DoorOpen,
  EyeOff,
  Hourglass,
  LockKeyhole,
  RotateCcw,
  ShieldAlert,
  Users,
  WifiOff,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { HomeAttentionCategory } from '../homeAttention/homeAttentionEngine';
import type { HomeAttentionPreferences } from '../homeAttention/homeAttentionPreferences';
import { useI18n } from '../../i18n/I18nProvider';
import GlassDropdown, { type GlassDropdownOption } from '../ui/GlassDropdown';
import GlassToggle from '../ui/GlassToggle';
import SettingsConfirmDialog from './SettingsConfirmDialog';

type SettingsAttentionSectionProps = {
  preferences: HomeAttentionPreferences;
  onChange: (
    next:
      | HomeAttentionPreferences
      | ((current: HomeAttentionPreferences) => HomeAttentionPreferences),
  ) => void;
  onReset: () => void;
  // The preferences are one household choice kept in Home Assistant, so only
  // an administrator edits them; everyone else can look without changing.
  readOnly?: boolean;
  suppressedCount?: number;
  onClearSuppressions?: () => void;
  // Each ignored or snoozed alert, to turn back on one at a time.
  suppressions?: HomeAttentionSuppression[];
  onReleaseSuppression?: (itemId: string) => void;
};

type CategoryOption = {
  id: HomeAttentionCategory;
  icon: LucideIcon;
};

type LocalizedCategoryOption = CategoryOption & {
  title: string;
  description: string;
};

const CATEGORY_OPTIONS: CategoryOption[] = [
  {
    id: 'safety',
    icon: ShieldAlert,
  },
  {
    id: 'security',
    icon: LockKeyhole,
  },
  {
    id: 'opening',
    icon: DoorOpen,
  },
  {
    id: 'availability',
    icon: WifiOff,
  },
  {
    id: 'battery',
    icon: BatteryLow,
  },
  {
    id: 'configuration',
    icon: Wrench,
  },
  {
    id: 'energy',
    icon: Zap,
  },
  {
    id: 'maintenance',
    icon: Hourglass,
  },
];

const BATTERY_OPTIONS: GlassDropdownOption[] = [
  { id: '10', name: '10%' },
  { id: '15', name: '15%' },
  { id: '20', name: '20%' },
  { id: '25', name: '25%' },
  { id: '30', name: '30%' },
];

function PreferenceRow({
  option,
  checked,
  disabled,
  onChange,
}: {
  option: LocalizedCategoryOption;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useI18n();
  const Icon = option.icon;
  return (
    <div className="flex min-h-[5.25rem] items-center gap-3 border-t border-[color:var(--ui-separator)] py-3.5 first:border-t-0">
      <Icon
        size={19}
        className="shrink-0 text-[color:var(--ui-text-secondary)]"
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">
          {option.title}
        </p>
        <p className="mt-0.5 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
          {option.description}
        </p>
      </div>
      <GlassToggle
        checked={checked}
        onChange={onChange}
        label={t('settings.attention.showCategory', { category: option.title.toLocaleLowerCase() })}
        disabled={disabled}
        size="compact"
        tone={option.id === 'safety' ? 'accent' : 'green'}
      />
    </div>
  );
}

export function SettingsAttentionSection({
  preferences,
  onChange: onChangeProp,
  onReset,
  readOnly = false,
  suppressedCount = 0,
  onClearSuppressions,
  suppressions = [],
  onReleaseSuppression,
}: SettingsAttentionSectionProps) {
  const { t, formatDate } = useI18n();
  // Both act on the whole household at once, so each asks first.
  const [pendingConfirm, setPendingConfirm] = useState<'restore' | 'showAll' | null>(null);
  // The controls are disabled when read-only; this also stops a stray event.
  const onChange: SettingsAttentionSectionProps['onChange'] = (next) => {
    if (!readOnly) onChangeProp(next);
  };
  const categoryOptions = CATEGORY_OPTIONS.map((option) => ({
    ...option,
    title: t(`settings.attention.category.${option.id}.title` as Parameters<typeof t>[0]),
    description: t(`settings.attention.category.${option.id}.description` as Parameters<typeof t>[0]),
  }));
  const openingOptions: GlassDropdownOption[] = [5, 10, 15, 30].map((minutes) => ({ id: String(minutes), name: t('settings.attention.afterMinutes', { count: minutes }) }));
  openingOptions.push({ id: '60', name: t('settings.attention.afterHour') });
  const selectedOpening =
    openingOptions.find(
      (option) => Number(option.id) === preferences.openingWarningMinutes,
    ) ?? openingOptions[1] ?? null;
  const selectedBattery =
    BATTERY_OPTIONS.find(
      (option) => Number(option.id) === preferences.batteryWarningThreshold,
    ) ?? BATTERY_OPTIONS[2] ?? null;

  const updateCategory = (category: HomeAttentionCategory, checked: boolean) => {
    onChange((current) => ({
      ...current,
      categories: {
        ...current.categories,
        [category]: checked,
      },
    }));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 px-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
        <Users size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p>
          {t('attention.shared.note')}
          {readOnly ? ` ${t('attention.shared.readOnly')}` : null}
        </p>
      </div>

      <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <BellRing
            size={22}
            className="shrink-0 text-[color:var(--ui-text-secondary)]"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-[color:var(--ui-text-primary)]">
              {t('settings.attention.show')}
            </h2>
            <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
              {t('settings.attention.showDescription')}
            </p>
          </div>
          <GlassToggle
            checked={preferences.enabled}
            onChange={(enabled) => onChange((current) => ({ ...current, enabled }))}
            label={t('settings.attention.show')}
            disabled={readOnly}
            tone="accent"
          />
        </div>
      </section>

      {!preferences.enabled ? (
        <div
          role="status"
          className="rounded-xl border border-[color:var(--ui-warning)]/25 bg-[color:var(--ui-warning)]/10 px-4 py-3 text-sm leading-6 text-[color:var(--ui-text-secondary)]"
        >
          {t('settings.attention.disabledDescription')}
        </div>
      ) : !preferences.categories.safety ? (
        <div
          role="status"
          className="rounded-xl border border-[color:var(--ui-danger)]/25 bg-[color:var(--ui-danger)]/10 px-4 py-3 text-sm leading-6 text-[color:var(--ui-text-secondary)]"
        >
          {t('settings.attention.criticalHidden')}
        </div>
      ) : null}

      <section className="dashboard-content-surface rounded-xl px-5 py-2 sm:px-6">
        <div className="pb-2 pt-4">
          <h2 className="font-semibold text-[color:var(--ui-text-primary)]">
            {t('settings.attention.whatToShow')}
          </h2>
          <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">
            {t('settings.attention.whatToShowDescription')}
          </p>
        </div>
        {categoryOptions.map((option) => (
          <PreferenceRow
            key={option.id}
            option={option}
            checked={preferences.categories[option.id]}
            disabled={readOnly || !preferences.enabled}
            onChange={(checked) => updateCategory(option.id, checked)}
          />
        ))}
      </section>

      <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
        <h2 className="font-semibold text-[color:var(--ui-text-primary)]">
          {t('settings.attention.when')}
        </h2>
        <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
          {t('settings.attention.whenDescription')}
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <GlassDropdown
            label={t('settings.attention.opening')}
            options={openingOptions}
            selected={selectedOpening}
            disabled={readOnly || !preferences.enabled || !preferences.categories.opening}
            onChange={(option) =>
              onChange((current) => ({
                ...current,
                openingWarningMinutes: Number(option.id),
              }))
            }
          />
          <GlassDropdown
            label={t('settings.attention.lowBattery')}
            options={BATTERY_OPTIONS}
            selected={selectedBattery}
            disabled={readOnly || !preferences.enabled || !preferences.categories.battery}
            onChange={(option) =>
              onChange((current) => ({
                ...current,
                batteryWarningThreshold: Number(option.id),
              }))
            }
          />
        </div>
      </section>

      {suppressedCount > 0 && onClearSuppressions ? (
        <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <EyeOff
              size={20}
              className="shrink-0 text-[color:var(--ui-text-secondary)]"
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-[color:var(--ui-text-primary)]">
                {t('settings.attention.snoozed')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                {suppressedCount === 1
                  ? t('settings.attention.snoozedOne')
                  : t('settings.attention.snoozedMany', { count: suppressedCount })}
              </p>
            </div>
            {readOnly ? null : (
              <button
                type="button"
                onClick={() => setPendingConfirm('showAll')}
                className="ui-selected inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-4 text-sm font-semibold"
              >
                {t('settings.attention.showAgain')}
              </button>
            )}
          </div>
          {suppressions.length > 0 && onReleaseSuppression ? (
            <ul className="mt-4 divide-y divide-[color:var(--ui-separator)] rounded-xl border border-[color:var(--ui-border)]">
              {suppressions.map((entry) => (
                <li key={entry.itemId} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
                      {entry.title ?? entry.itemId}
                    </span>
                    <span className="block text-xs text-[color:var(--ui-text-secondary)]">
                      {entry.mode === 'snooze' && entry.until
                        ? t('compact.attention.snoozedUntil', {
                            time: formatDate(entry.until, { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
                          })
                        : t('compact.attention.ignored')}
                    </span>
                  </span>
                  {readOnly ? null : (
                    <button
                      type="button"
                      onClick={() => onReleaseSuppression(entry.itemId)}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border-strong)] px-3.5 text-xs font-semibold text-[color:var(--ui-text-primary)]"
                    >
                      {t('compact.attention.release')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <p className="max-w-2xl text-xs leading-5 text-[color:var(--ui-text-tertiary)]">
          {t('settings.attention.disclaimer')}
        </p>
        {readOnly ? null : (
          <button
            type="button"
            onClick={() => setPendingConfirm('restore')}
            className="ui-button min-h-11 shrink-0 gap-2 px-4 text-sm font-semibold"
          >
            <RotateCcw size={16} />
            {t('settings.attention.restoreRecommended')}
          </button>
        )}
      </div>

      <SettingsConfirmDialog
        isOpen={!readOnly && pendingConfirm === 'restore'}
        title={t('settings.attention.restoreConfirmTitle')}
        description={t('settings.attention.restoreConfirmBody')}
        confirmLabel={t('settings.attention.restoreConfirm')}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          setPendingConfirm(null);
          onReset();
        }}
      />
      <SettingsConfirmDialog
        isOpen={!readOnly && pendingConfirm === 'showAll' && Boolean(onClearSuppressions)}
        title={t('settings.attention.showAgainConfirmTitle')}
        description={t('settings.attention.showAgainConfirmBody')}
        confirmLabel={t('settings.attention.showAgainConfirm')}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          setPendingConfirm(null);
          onClearSuppressions?.();
        }}
      />
    </div>
  );
}

export default SettingsAttentionSection;
