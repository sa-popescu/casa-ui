import { CloudSun } from 'lucide-react';
import { DetailSheet, SegmentedControl } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { DashboardSection, WeatherForecastType, WeatherUnit } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { SettingField } from './CardSettingsSheet';
import { DetailSection } from './DetailParts';
import { WEATHER_DEFAULT_FORECAST_DAYS, WEATHER_MAX_FORECAST_DAYS, toEntityOptions } from './cardSettingsModel';
import { forecastKinds } from './weatherModel';
import './detail.css';
import './cardSettings.css';

export type WeatherSettings = Pick<
  DashboardSection,
  'weatherEntityId' | 'weatherUnit' | 'weatherForecastType' | 'weatherForecastDays'
>;

const KIND_LABEL_KEYS = {
  hourly: 'detail.weather.kind.hourly',
  daily: 'detail.weather.kind.daily',
  twice_daily: 'detail.weather.kind.twice_daily',
} as const;

type WeatherSettingsSheetProps = {
  // The section that configures the weather (see pickWeatherSection), or null
  // when the layout has none yet; the first change then creates it.
  section: DashboardSection | null;
  // The entity the weather shows now, chosen or picked automatically.
  resolvedEntityId?: string;
  states: MockEntityStateMap;
  onChange: (patch: WeatherSettings) => void;
  onClose: () => void;
};

// The weather's settings on Home: which service it reads, the unit, and what
// the forecast opens on. Opened from Home's edit mode, saved with the layout.
export function WeatherSettingsSheet({ section, resolvedEntityId, states, onChange, onClose }: WeatherSettingsSheetProps) {
  const { t, formatNumber } = useI18n();
  const chosenEntityId = section?.weatherEntityId?.trim() ?? '';
  const entityOptions = toEntityOptions(
    states,
    Object.keys(states).filter((entityId) => entityId.startsWith('weather.')),
  );
  const shownEntityId = chosenEntityId || resolvedEntityId;
  const kinds = forecastKinds(shownEntityId ? states[shownEntityId] : undefined);
  const kind = section?.weatherForecastType ?? 'daily';
  const days = section?.weatherForecastDays ?? WEATHER_DEFAULT_FORECAST_DAYS;
  const dayOptions = Array.from({ length: WEATHER_MAX_FORECAST_DAYS }, (_, index) => index + 1);

  return (
    <DetailSheet
      open
      onClose={onClose}
      title={t('cardSettings.weather.title')}
      subtitle={t('cardSettings.subtitle')}
      icon={CloudSun}
      closeLabel={t('cardSettings.close')}
    >
      <div className="cx-detail" data-testid="weather-settings">
        <DetailSection>
          <SettingField label={t('cardSettings.weather.service')}>
            {(id) => (
              <select
                id={id}
                className="cx-field__input"
                value={chosenEntityId}
                onChange={(event) => onChange({ weatherEntityId: event.target.value || undefined })}
              >
                <option value="">{t('cardSettings.weather.auto')}</option>
                {chosenEntityId && !entityOptions.some((option) => option.value === chosenEntityId) ? (
                  <option value={chosenEntityId}>{chosenEntityId}</option>
                ) : null}
                {entityOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
          </SettingField>
        </DetailSection>

        <DetailSection>
          <span className="cx-field__label">{t('cardSettings.weather.unit')}</span>
          <SegmentedControl<WeatherUnit>
            label={t('cardSettings.weather.unit')}
            options={[
              { value: 'C', label: '°C' },
              { value: 'F', label: '°F' },
            ]}
            value={section?.weatherUnit ?? null}
            onChange={(unit) => onChange({ weatherUnit: unit })}
          />
        </DetailSection>

        {kinds.length > 1 ? (
          <DetailSection>
            <span className="cx-field__label">{t('cardSettings.weather.forecast')}</span>
            <SegmentedControl<WeatherForecastType>
              label={t('cardSettings.weather.forecast')}
              options={kinds.map((value) => ({ value, label: t(KIND_LABEL_KEYS[value]) }))}
              value={kinds.includes(kind) ? kind : null}
              onChange={(value) => onChange({ weatherForecastType: value })}
            />
          </DetailSection>
        ) : null}

        {kind !== 'hourly' ? (
          <DetailSection>
            <SettingField label={t('cardSettings.weather.days')}>
              {(id) => (
                <select
                  id={id}
                  className="cx-field__input"
                  value={String(Math.min(WEATHER_MAX_FORECAST_DAYS, Math.max(1, days)))}
                  onChange={(event) => onChange({ weatherForecastDays: Number(event.target.value) })}
                >
                  {dayOptions.map((count) => (
                    <option key={count} value={count}>
                      {count === 1
                        ? t('cardSettings.weather.oneDay')
                        : t('cardSettings.weather.daysValue', { count: formatNumber(count) })}
                    </option>
                  ))}
                </select>
              )}
            </SettingField>
          </DetailSection>
        ) : null}
      </div>
    </DetailSheet>
  );
}
