// The theme and the language of this device: one page each, drawn alike, a
// list of choices with a check on the chosen one.

import { SunMoon } from 'lucide-react';
import { MenuModulesSettings } from '../../../compact/shell/MenuModulesSettings';
import { SUPPORTED_LOCALES, languageDisplayName, useI18n } from '../../../i18n/I18nProvider';
import type { DashboardAppearanceMode } from '../../../theme/dashboardTheme';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsNavigate } from '../settingsPageTypes';
import { APPEARANCE_LABEL_KEYS } from '../settingsText';
import { SettingsChoiceRow } from '../rows/SettingsChoiceRow';
import { SettingsList } from '../rows/SettingsList';
import { TileStyleSettings } from './TileStyleSettings';
import { WeatherSceneSettings } from './WeatherSceneSettings';

export function AppearanceLanguagePage({
  isAppearance,
  appearanceMode,
  onAppearanceModeChange,
  onNavigate,
}: {
  isAppearance: boolean;
  appearanceMode?: DashboardAppearanceMode;
  onAppearanceModeChange?: (mode: DashboardAppearanceMode) => void;
  onNavigate: SettingsNavigate;
}) {
  const { locale, setLocale, t } = useI18n();
  return (
    <SettingsDetailShell
      title={isAppearance ? t('profile.appearance.title') : t('language.page.title')}
      subtitle={isAppearance ? t('settings.appearance.pageSubtitle') : t('settings.language.pageSubtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <div className="max-w-2xl">
        {isAppearance ? (
          appearanceMode && onAppearanceModeChange ? (
            <SettingsList>
              {(['auto', 'light', 'dark'] as const).map((mode) => (
                <SettingsChoiceRow
                  key={mode}
                  leading={
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
                      <SunMoon size={17} aria-hidden="true" />
                    </span>
                  }
                  title={t(APPEARANCE_LABEL_KEYS[mode])}
                  selected={appearanceMode === mode}
                  onSelect={() => onAppearanceModeChange(mode)}
                />
              ))}
            </SettingsList>
          ) : (
            <section className="dashboard-content-surface rounded-xl p-5 text-sm text-[color:var(--ui-text-secondary)]">
              {t('settings.managed.unavailable')}
            </section>
          )
        ) : (
          <SettingsList>
            {SUPPORTED_LOCALES.map((language) => (
              <SettingsChoiceRow
                key={language}
                leading={
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-xs font-semibold uppercase text-[color:var(--ui-text-secondary)]">
                    {language}
                  </span>
                }
                title={languageDisplayName(language, t)}
                selected={locale === language}
                onSelect={() => setLocale(language)}
              />
            ))}
          </SettingsList>
        )}
        <p className="mt-3 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
          {t('settings.hub.thisDeviceOnly')}
        </p>
        {isAppearance ? <WeatherSceneSettings /> : null}
        {isAppearance ? <TileStyleSettings /> : null}
        {isAppearance ? <MenuModulesSettings /> : null}
      </div>
    </SettingsDetailShell>
  );
}
