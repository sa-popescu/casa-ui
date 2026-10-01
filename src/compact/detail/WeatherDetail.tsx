import { useEffect, useMemo, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { DetailSheet, SegmentedControl } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { isEntityUnavailable } from '../../services/entityAvailability';
import { findWeatherCompanions, weatherStandInFor } from '../../services/weatherEntityRanking';
import type { HaEntityStateMap, WeatherForecastEntry } from '../../types/ha';
import { weatherConditionIcon, weatherConditionKey } from '../home/weatherCondition';
import { DetailSection, ReadingList, stringAttribute, type DetailReading } from './DetailParts';
import {
  compassKey,
  describeWeatherNow,
  forecastKinds,
  forecastLabel,
  forecastLimits,
  initialForecastKind,
  sunTimes,
  toDisplayTemperature,
  uvLevelKey,
  weatherReadings,
  weatherTemperatureUnit,
  type ForecastKind,
  type TemperatureUnit,
  type WeatherReading,
} from './weatherModel';
import './weather.css';

export type WeatherForecasts = Partial<Record<ForecastKind, WeatherForecastEntry[] | null>>;

const HOUR_MS = 60 * 60 * 1000;
const FORECAST_PERIOD_MS: Record<ForecastKind, number> = { hourly: HOUR_MS, daily: 24 * HOUR_MS, twice_daily: 12 * HOUR_MS };
const KIND_LABEL_KEYS = {
  hourly: 'detail.weather.kind.hourly',
  daily: 'detail.weather.kind.daily',
  twice_daily: 'detail.weather.kind.twice_daily',
} as const;

type CompactWeatherSheetProps = {
  open: boolean;
  onClose: () => void;
  // The same entity the Home chip shows (see pickWeatherSection).
  entityId: string | null | undefined;
  states: HaEntityStateMap;
  forecasts?: WeatherForecasts;
  // The forecast kind the Home layout was set to, when the entity serves it.
  preferredKind?: string | null;
  // The weather card's own settings: the unit it shows and how many days.
  unit?: TemperatureUnit;
  forecastDays?: number;
  connected: boolean;
  // The weather service chosen in the layout, when one was: if it is not
  // answering, the sheet says which one is shown in its place.
  preferredEntityId?: string | null;
};

// The weather detail: what it is like outside now, the forecast by hour or by
// day, and every reading the weather service and its companion sensors give.
export function CompactWeatherSheet({
  open,
  onClose,
  entityId,
  states,
  forecasts,
  preferredKind,
  unit,
  forecastDays,
  connected,
  preferredEntityId,
}: CompactWeatherSheetProps) {
  const { t } = useI18n();
  const standInFor = weatherStandInFor(states, preferredEntityId, entityId);
  const entity = entityId ? states[entityId] : undefined;
  const available = Boolean(entity && entityId && !isEntityUnavailable(entityId, entity.state));
  const isNight = states['sun.sun']?.state === 'below_horizon';
  const conditionKey = weatherConditionKey(entity?.state);
  const friendlyName = entity?.rawAttributes?.friendly_name;
  const title = typeof friendlyName === 'string' && friendlyName.trim() ? friendlyName.trim() : t('detail.weather.title');

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={available ? (conditionKey ? t(conditionKey) : entity?.state) : undefined}
      icon={available ? weatherConditionIcon(entity?.state, isNight) : CloudOff}
      tone={available ? 'cool' : 'off'}
      closeLabel={t('compact.nav.close')}
    >
      <div className="cx-detail" data-testid="compact-weather-detail">
        {available && standInFor ? (
          <p className="cx-wx-empty" role="status">{t('detail.weather.standIn', { name: standInFor })}</p>
        ) : null}
        {available && entityId ? (
          <WeatherDetail
            entityId={entityId}
            states={states}
            forecasts={forecasts}
            preferredKind={preferredKind}
            unit={unit}
            forecastDays={forecastDays}
          />
        ) : (
          <p className="cx-wx-empty">{connected && !entityId ? t('detail.weather.notConfigured') : t('detail.weather.unavailable')}</p>
        )}
      </div>
    </DetailSheet>
  );
}

export function WeatherDetail({
  entityId,
  states,
  forecasts,
  preferredKind,
  unit,
  forecastDays,
  now = new Date(),
}: {
  entityId: string;
  states: HaEntityStateMap;
  forecasts?: WeatherForecasts;
  preferredKind?: string | null;
  unit?: TemperatureUnit;
  forecastDays?: number;
  now?: Date;
}) {
  const { t, formatNumber, formatDate } = useI18n();
  const entity = states[entityId];
  const kinds = forecastKinds(entity);
  const [kind, setKind] = useState<ForecastKind | null>(() => initialForecastKind(kinds, preferredKind));
  const kindsKey = kinds.join('|');
  useEffect(() => {
    setKind((current) => (current && kinds.includes(current) ? current : initialForecastKind(kinds, preferredKind)));
    // kindsKey stands for kinds, which is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindsKey, preferredKind]);

  const isNight = states['sun.sun']?.state === 'below_horizon';
  const weatherNow = describeWeatherNow(entity, forecasts?.daily, now);
  // Every temperature of the entity (now, forecast, dew point) in the unit the
  // weather card is set to.
  const sourceUnit = weatherTemperatureUnit(entity);
  const temperature = (value: number) => `${formatNumber(Math.round(toDisplayTemperature(value, sourceUnit, unit)))}°`;
  const limits = forecastLimits(forecastDays, preferredKind);
  const conditionLabel = (condition: string | undefined) => {
    const key = weatherConditionKey(condition);
    return key ? t(key) : condition ?? '';
  };
  const NowIcon = weatherConditionIcon(weatherNow.condition, isNight);

  const formatReading = (reading: WeatherReading): DetailReading => {
    const number = formatNumber(reading.value, { maximumFractionDigits: reading.id === 'pressure' ? 0 : 1 });
    let value = reading.id === 'dewPoint' ? temperature(reading.value) : reading.unit ? `${number}${reading.unit === '%' ? '%' : ` ${reading.unit}`}` : number;
    if (reading.id === 'uv') value = `${number} · ${t(uvLevelKey(reading.value))}`;
    if (reading.id === 'wind' && reading.bearing !== undefined) {
      const direction = compassKey(reading.bearing);
      value = `${value} · ${direction ? t(direction) : String(reading.bearing)}`;
    }
    return { entityId: reading.id, label: t(reading.labelKey), value };
  };
  const readings = weatherReadings(entity).map(formatReading);
  const units = {
    wind: stringAttribute(entity?.rawAttributes, 'wind_speed_unit') ?? 'km/h',
    precipitation: stringAttribute(entity?.rawAttributes, 'precipitation_unit') ?? 'mm',
  };

  const sun = sunTimes(states);
  const sunReadings: DetailReading[] = [];
  if (sun.sunrise) sunReadings.push({ entityId: 'sunrise', label: t('detail.weather.sunrise'), value: formatDate(sun.sunrise, { hour: '2-digit', minute: '2-digit' }) });
  if (sun.sunset) sunReadings.push({ entityId: 'sunset', label: t('detail.weather.sunset'), value: formatDate(sun.sunset, { hour: '2-digit', minute: '2-digit' }) });

  const companions: DetailReading[] = useMemo(
    () =>
      findWeatherCompanions(entityId, states).map((reading) => {
        const value = reading.isBinary
          ? reading.state === 'on' ? t('compact.weather.yes') : t('compact.weather.no')
          : reading.numericValue === undefined
            ? reading.state
            : formatNumber(reading.numericValue, { maximumFractionDigits: 1 });
        return {
          entityId: reading.entityId,
          label: reading.label,
          value: !reading.isBinary && reading.unit ? `${value}${reading.unit === '%' ? '%' : ` ${reading.unit}`}` : value,
        };
      }),
    [entityId, formatNumber, states, t],
  );

  const attribution = entity?.rawAttributes?.attribution;

  return (
    <>
      <div className="cx-wx-now">
        <span className="cx-wx-now__icon" aria-hidden="true">
          <NowIcon size={40} strokeWidth={1.75} />
        </span>
        <span className="cx-wx-now__text">
          <span className="cx-wx-now__temperature">{weatherNow.temperature !== undefined ? temperature(weatherNow.temperature) : '–'}</span>
          <span className="cx-wx-now__condition">{conditionLabel(weatherNow.condition)}</span>
          {weatherNow.apparent !== undefined ? (
            <span className="cx-wx-now__meta">{t('detail.weather.feelsLike', { value: temperature(weatherNow.apparent) })}</span>
          ) : null}
          {weatherNow.high !== undefined && weatherNow.low !== undefined ? (
            <span className="cx-wx-now__meta">
              {t('detail.weather.highLow', { high: temperature(weatherNow.high), low: temperature(weatherNow.low) })}
            </span>
          ) : null}
        </span>
      </div>

      <DetailSection title={t('detail.weather.forecast')}>
        {kinds.length > 1 && kind ? (
          <SegmentedControl<ForecastKind>
            label={t('detail.weather.forecastKind')}
            options={kinds.map((value) => ({ value, label: t(KIND_LABEL_KEYS[value]) }))}
            value={kind}
            onChange={setKind}
          />
        ) : null}
        {kind ? (
          <ForecastList
            key={kind}
            kind={kind}
            limit={limits[kind]}
            entries={forecasts?.[kind] ?? null}
            now={now}
            temperature={temperature}
            conditionLabel={conditionLabel}
            units={units}
          />
        ) : (
          <p className="cx-wx-note">{t('detail.weather.noForecast')}</p>
        )}
      </DetailSection>

      {readings.length > 0 ? (
        <DetailSection title={t('detail.weather.now')}>
          <ReadingList items={readings} />
        </DetailSection>
      ) : null}

      {sunReadings.length > 0 ? <ReadingList items={sunReadings} /> : null}

      {companions.length > 0 ? (
        <DetailSection title={t('compact.weather.more')}>
          <ReadingList items={companions} />
        </DetailSection>
      ) : null}

      {typeof attribution === 'string' && attribution.trim() ? <p className="cx-wx-note">{attribution.trim()}</p> : null}
    </>
  );
}

function ForecastList({
  kind,
  limit,
  entries,
  now,
  temperature,
  conditionLabel,
  units,
}: {
  kind: ForecastKind;
  limit: number;
  entries: WeatherForecastEntry[] | null;
  now: Date;
  temperature: (value: number) => string;
  conditionLabel: (condition: string | undefined) => string;
  units: { wind: string; precipitation: string };
}) {
  const { t, formatNumber, formatDate } = useI18n();
  const [selected, setSelected] = useState(0);

  const items = useMemo(() => {
    // A forecast can still carry the hours (or the day) already over. Each
    // entry covers its period from its start, whatever time zone that start
    // is written in.
    const period = FORECAST_PERIOD_MS[kind];
    const upcoming = (entries ?? []).filter((entry) => {
      if (!entry.datetime) return true;
      const time = new Date(entry.datetime).getTime();
      return !Number.isFinite(time) || time + period > now.getTime();
    });
    return upcoming.slice(0, limit);
  }, [entries, kind, limit, now]);

  if (entries === null) return <p className="cx-wx-note">{t('detail.weather.forecastPending')}</p>;
  if (items.length === 0) return <p className="cx-wx-note">{t('detail.weather.noForecast')}</p>;

  const currentIndex = Math.min(selected, items.length - 1);
  // items is not empty (checked above) and the index is clamped to it.
  const current = items[currentIndex]!;
  const currentLabel = forecastLabel(current, currentIndex, kind, t, formatDate, now);
  const percent = (value: number) => `${formatNumber(Math.round(value))}%`;

  const details: DetailReading[] = [];
  if (current.precipitationProbability !== undefined) details.push({ entityId: 'chance', label: t('detail.weather.rainChance'), value: percent(current.precipitationProbability) });
  if (current.precipitation !== undefined) details.push({ entityId: 'precipitation', label: t('detail.weather.precipitation'), value: `${formatNumber(current.precipitation, { maximumFractionDigits: 1 })} ${units.precipitation}` });
  if (current.windSpeed !== undefined) {
    const direction = typeof current.windBearing === 'number' ? compassKey(current.windBearing) : null;
    const bearing = direction ? t(direction) : typeof current.windBearing === 'string' ? current.windBearing : undefined;
    details.push({
      entityId: 'wind',
      label: t('detail.weather.wind'),
      value: [`${formatNumber(Math.round(current.windSpeed))} ${units.wind}`, bearing].filter(Boolean).join(' · '),
    });
  }
  if (current.humidity !== undefined) details.push({ entityId: 'humidity', label: t('detail.weather.humidity'), value: percent(current.humidity) });
  if (current.uvIndex !== undefined) details.push({ entityId: 'uv', label: t('detail.weather.uv'), value: `${formatNumber(current.uvIndex, { maximumFractionDigits: 1 })} · ${t(uvLevelKey(current.uvIndex))}` });
  if (current.cloudCoverage !== undefined) details.push({ entityId: 'clouds', label: t('detail.weather.clouds'), value: percent(current.cloudCoverage) });

  return (
    <>
      <div className="cx-wx-forecast" role="group" aria-label={t('detail.weather.forecast')}>
        {items.map((entry, index) => {
          const label = forecastLabel(entry, index, kind, t, formatDate, now);
          const Icon = weatherConditionIcon(entry.condition, entry.isDaytime === false);
          const high = entry.temperature !== undefined ? temperature(entry.temperature) : '–';
          const low = kind !== 'hourly' && entry.templow !== undefined ? temperature(entry.templow) : undefined;
          const rain = entry.precipitationProbability !== undefined && entry.precipitationProbability >= 10 ? percent(entry.precipitationProbability) : undefined;
          return (
            <button
              key={`${entry.datetime ?? index}`}
              type="button"
              className="cx-wx-slot"
              aria-pressed={index === currentIndex}
              aria-label={[label, conditionLabel(entry.condition), low ? `${high} / ${low}` : high].filter(Boolean).join(', ')}
              onClick={() => setSelected(index)}
            >
              <span className="cx-wx-slot__label">{label}</span>
              <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
              <span className="cx-wx-slot__high">{high}</span>
              {low ? <span className="cx-wx-slot__low">{low}</span> : null}
              {rain ? <span className="cx-wx-slot__rain">{rain}</span> : null}
            </button>
          );
        })}
      </div>
      {details.length > 0 ? (
        <DetailSection title={t('detail.weather.slotDetails', { label: currentLabel })}>
          <ReadingList items={details} />
        </DetailSection>
      ) : null}
    </>
  );
}
