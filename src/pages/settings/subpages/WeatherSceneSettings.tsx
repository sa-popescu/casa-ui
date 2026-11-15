import { useId } from 'react';
import { SegmentedControl, Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { WEATHER_SCENE_CHOICES, useLookPreferences, type WeatherSceneChoice } from '../../../services/lookPreferences';

/**
 * Settings › Appearance: the live weather behind Home's clock on this device
 * (animated, one still picture, or the plain band), and the drops on the
 * glass when it rains.
 */
export function WeatherSceneSettings() {
  const { t } = useI18n();
  const [preferences, update] = useLookPreferences();
  const titleId = useId();
  const labels: Record<WeatherSceneChoice, string> = {
    animated: t('settings.appearance.weatherScene.animated'),
    still: t('settings.appearance.weatherScene.still'),
    off: t('settings.appearance.weatherScene.off'),
  };

  return (
    <section className="mt-6" aria-labelledby={titleId} data-testid="weather-scene-settings">
      <h2 id={titleId} className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">
        {t('settings.appearance.weatherScene.title')}
      </h2>
      <div className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        <div className="flex flex-col gap-2 px-4 py-3">
          <SegmentedControl
            label={t('settings.appearance.weatherScene.title')}
            options={WEATHER_SCENE_CHOICES.map((value) => ({ value, label: labels[value] }))}
            value={preferences.weatherScene}
            onChange={(weatherScene) => update({ weatherScene })}
          />
          <p className="text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('settings.appearance.weatherScene.hint')}</p>
        </div>
        <div className="flex min-h-14 items-center gap-3 px-4 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-[color:var(--ui-text-primary)]">{t('settings.appearance.weatherGlass')}</span>
            <span className="block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('settings.appearance.weatherGlassHint')}</span>
          </span>
          <Switch
            checked={preferences.weatherGlass}
            disabled={preferences.weatherScene === 'off'}
            onChange={(weatherGlass) => update({ weatherGlass })}
            label={t('settings.appearance.weatherGlass')}
          />
        </div>
      </div>
    </section>
  );
}
