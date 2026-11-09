// The Profile's background themes for the older glass dashboard: one row per
// preset with its preview, the chosen one ticked.

import { Check } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import {
  DASHBOARD_BACKGROUND_PRESETS,
  type DashboardBackgroundPreset,
} from '../../../../theme/dashboardTheme';
import { ProfileGroup } from '../parts/ProfileGroup';

const backgroundPreviewClassById: Record<DashboardBackgroundPreset, string> = {
  neutral: 'profile-background-thumb-neutral',
  'home-hub': 'profile-background-thumb-home-hub',
  'ocean-mist': 'profile-background-thumb-ocean-mist',
  'sunset-amber': 'profile-background-thumb-sunset-amber',
  'forest-glass': 'profile-background-thumb-forest-glass',
};

export function ProfileThemesView({
  background,
  onBackgroundChange,
}: {
  background: DashboardBackgroundPreset;
  onBackgroundChange: (background: DashboardBackgroundPreset) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <p className="px-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
        {t('profile.themes.description')}
      </p>
      <ProfileGroup title={t('profile.themes.group')}>
        {DASHBOARD_BACKGROUND_PRESETS.map((preset) => {
          const selected = background === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onBackgroundChange(preset.id)}
              aria-pressed={selected}
              className="flex min-h-[4.8rem] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] active:bg-[color:var(--ui-fill-secondary)]"
            >
              <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[color:var(--ui-border-strong)]">
                <span
                  className={`profile-background-thumb absolute inset-[-18%] ${backgroundPreviewClassById[preset.id]}`}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[color:var(--ui-text-primary)]">
                  {t(preset.labelKey)}
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">
                  {t(preset.descriptionKey)}
                </span>
              </span>
              {selected ? (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-accent-strong)] text-[color:var(--ui-accent-contrast)]">
                  <Check size={15} strokeWidth={2.5} />
                </span>
              ) : (
                <span className="h-7 w-7 shrink-0" />
              )}
            </button>
          );
        })}
      </ProfileGroup>
    </div>
  );
}
