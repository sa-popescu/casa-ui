import { memo, useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { Droplets, Gauge, Sunrise, Sunset, Umbrella, Wind, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useWeatherForecast } from '../../../hooks/useWeatherForecast';
import { isEntityUnavailable } from '../../../services/entityAvailability';
import { useLookPreferences } from '../../../services/lookPreferences';
import type { HaEntityStateMap } from '../../../types/ha';
import { compassKey, toDisplayTemperature, uvLevelKey, weatherTemperatureUnit, type TemperatureUnit } from '../../detail/weatherModel';
import { useMinuteClock } from '../../tablet/useMinuteClock';
import { sceneAccent } from '../../weatherScene/sceneDefs';
import { sceneFor, sceneInk } from '../../weatherScene/sceneModel';
import { useMoon } from '../../weatherScene/useMoon';
import { weatherConditionKey } from '../weatherCondition';
import { AnimatedWeatherIcon } from './AnimatedWeatherIcon';
import { precipitationNow } from './forecastInsight';
import { firstName, greetingKey } from './greetingModel';
import { HeroInsight } from './HeroInsight';
import { HeroScene } from './HeroScene';
import { describeHeroWeather, heroSky, pickWeatherHighlights, type WeatherHighlight } from './heroWeatherModel';
import { HourlyForecast } from './HourlyForecast';

type WeatherApiCaller = Parameters<typeof useWeatherForecast>[0]['callApi'];

export type HomeHeroProps = {
  userName: string;
  // The weather Home shows (see pickWeatherEntityId) and the entities the hero
  // reads with it: sun.sun and the weather's companion sensors.
  weatherEntityId: string | null;
  // The service chosen in the weather settings, for the forecast request.
  preferredWeatherEntityId?: string;
  heroStates: HaEntityStateMap;
  unit?: TemperatureUnit;
  connected: boolean;
  callApi?: WeatherApiCaller;
  onOpenWeather: () => void;
  // Phones: the readings and the extras each scroll in one row, which then
  // takes focus so the keyboard can scroll it too.
  compact?: boolean;
  // The page's layer the weather scene is drawn into (CompactHome); without
  // one the hero keeps its own sky-tinted surface.
  sceneSlot?: HTMLElement | null;
};

function capitalize(text: string) {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

// The clock, the greeting and the date: the only part of Home that redraws
// every minute.
function HeroClock({ userName }: { userName: string }) {
  const { t, formatDate } = useI18n();
  const now = useMinuteClock();
  const date = new Date(now);
  const greeting = t(greetingKey(date));
  const name = firstName(userName);
  return (
    <div className="cx-hero__time">
      <h2 id="cx-hero-greeting" className="cx-hero__greeting">
        {name ? t('homeHero.greeting.named', { greeting, name }) : greeting}
      </h2>
      <time className="cx-hero__clock" dateTime={date.toISOString()}>
        {formatDate(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
      </time>
      <p className="cx-hero__date">{capitalize(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
    </div>
  );
}

// `hint` is said to screen readers after the label: what the short label leaves out.
type Stat = { id: string; icon: LucideIcon; label: string; value: string; hint?: string };

function HighlightChip({ highlight }: { highlight: WeatherHighlight }) {
  const { t, formatNumber } = useI18n();
  const { reading } = highlight;
  let value: string;
  if (highlight.kind === 'alerts') {
    return (
      <li className="cx-hero__chip" data-warning="">
        {t('homeHero.highlights.alerts', { count: reading.numericValue ?? 0 })}
      </li>
    );
  }
  if (reading.isBinary) {
    value = reading.state === 'on' ? t('compact.weather.yes') : t('compact.weather.no');
  } else if (reading.numericValue !== undefined) {
    const number = formatNumber(reading.numericValue, { maximumFractionDigits: 1 });
    const unit = reading.unit;
    value = !unit ? number : /^°[CF]?$/.test(unit) ? `${number}°` : unit === '%' ? `${number}%` : `${number} ${unit}`;
  } else {
    value = reading.state;
  }
  return (
    <li className="cx-hero__chip" data-warning={highlight.warning || undefined}>
      <span className="cx-hero__chip-label">{highlight.label}</span>
      <span className="cx-hero__chip-value">{highlight.note ? `${value} · ${highlight.note}` : value}</span>
    </li>
  );
}

/**
 * Home's hero: a large clock with the greeting and the date, and the weather
 * of the chosen service with its condition drawn and moving, the feel, the
 * day's range, a line about the next hours, a row of readings, the service's
 * extras and the next hours. The weather part opens the weather detail. With
 * the weather scene on (Settings › Appearance), the hero lies on a live
 * picture of the weather; otherwise its surface takes the colour of the sky.
 */
export const HomeHero = memo(function HomeHero({
  userName,
  weatherEntityId,
  preferredWeatherEntityId,
  heroStates,
  unit,
  connected,
  callApi,
  onOpenWeather,
  compact = false,
  sceneSlot = null,
}: HomeHeroProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const heroRef = useRef<HTMLElement | null>(null);
  const [look] = useLookPreferences();
  const forecast = useWeatherForecast({ preferredEntityId: preferredWeatherEntityId, isConnected: connected, callApi });
  const raw = weatherEntityId ? heroStates[weatherEntityId] : undefined;
  // A service that is not answering leaves the hero to the clock.
  const entity = raw && weatherEntityId && !isEntityUnavailable(weatherEntityId, raw.state) ? raw : undefined;
  // Forecasts of another entity (the hook's own pick moved on) are not this one's.
  const forecasts = forecast.entityId === weatherEntityId ? forecast.forecastsByType : null;
  const sun = heroStates['sun.sun'];

  // Described again when the weather, the sun, a companion or the forecast
  // changed; the clock above redraws on its own.
  const weather = useMemo(
    () => (entity ? describeHeroWeather({ entity, states: heroStates, daily: forecasts?.daily, hourly: forecasts?.hourly, unit }) : null),
    [entity, forecasts, heroStates, unit],
  );
  const highlights = useMemo(() => pickWeatherHighlights(weatherEntityId, heroStates), [heroStates, weatherEntityId]);

  // The scene for the weather now, with how hard it rains this hour, the wind
  // and tonight's moon.
  const moon = useMoon(heroStates);
  const sceneSpec = useMemo(
    () => (weather
      ? sceneFor(weather.condition, weather.night, {
        precipitation: precipitationNow(forecasts?.hourly),
        windSpeed: weather.wind?.speed,
        windUnit: weather.wind?.unit,
        moon,
      })
      : null),
    [forecasts, moon, weather],
  );
  const scene = sceneSpec && sceneSlot && look.weatherScene !== 'off' ? sceneSpec : null;
  const sourceUnit = weatherTemperatureUnit(entity);
  const toDisplay = useCallback((value: number) => toDisplayTemperature(value, sourceUnit, unit), [sourceUnit, unit]);

  const temperature = (value: number) => `${formatNumber(Math.round(value))}°`;
  const time = (date: Date) => formatDate(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const conditionKey = weatherConditionKey(weather?.condition);
  const conditionLabel = conditionKey ? t(conditionKey) : weather?.condition ?? '';

  const stats: Stat[] = [];
  if (weather) {
    if (weather.humidity !== undefined) {
      stats.push({ id: 'humidity', icon: Droplets, label: t('detail.weather.humidity'), value: `${formatNumber(Math.round(weather.humidity))}%` });
    }
    if (weather.wind) {
      const direction = typeof weather.wind.bearing === 'number' ? compassKey(weather.wind.bearing) : null;
      const bearing = direction ? t(direction) : typeof weather.wind.bearing === 'string' ? weather.wind.bearing : undefined;
      stats.push({
        id: 'wind',
        icon: Wind,
        label: t('detail.weather.wind'),
        value: [`${formatNumber(Math.round(weather.wind.speed))} ${weather.wind.unit}`, bearing].filter(Boolean).join(' '),
      });
    }
    if (weather.rainChance) {
      stats.push({
        id: 'rain',
        icon: Umbrella,
        label: t('homeHero.stats.rain'),
        hint: t(weather.rainChance.window === 'hours' ? 'homeHero.stats.rainHours' : 'homeHero.stats.rainToday'),
        value: `${formatNumber(Math.round(weather.rainChance.value))}%`,
      });
    }
    if (weather.uv !== undefined) {
      stats.push({
        id: 'uv',
        icon: Gauge,
        label: t('detail.weather.uv'),
        value: `${formatNumber(weather.uv, { maximumFractionDigits: 0 })} · ${t(uvLevelKey(weather.uv))}`,
      });
    }
    // The next one first: at night the sunrise, by day the sunset.
    const sunEvents: Stat[] = [];
    if (weather.sunrise) sunEvents.push({ id: 'sunrise', icon: Sunrise, label: t('detail.weather.sunrise'), value: time(weather.sunrise) });
    if (weather.sunset) sunEvents.push({ id: 'sunset', icon: Sunset, label: t('detail.weather.sunset'), value: time(weather.sunset) });
    if (weather.sunrise && weather.sunset && weather.sunset.getTime() < weather.sunrise.getTime()) sunEvents.reverse();
    stats.push(...sunEvents);
  }

  const sky = weather ? heroSky(weather.condition, weather.night) : 'none';
  const openLabel = weather?.temperature !== undefined
    ? conditionLabel
      ? t('homeHero.weather.open', { temperature: temperature(weather.temperature), condition: conditionLabel })
      : t('homeHero.weather.openPlain', { temperature: temperature(weather.temperature) })
    : t('detail.weather.title');

  return (
    <section
      ref={heroRef}
      className="cx-hero"
      data-sky={sky}
      data-scene={scene?.kind}
      data-scene-ink={scene ? sceneInk(scene) : undefined}
      data-scene-night={scene?.night || undefined}
      style={scene ? ({ '--cx-insight-accent': sceneAccent(scene) } as CSSProperties) : undefined}
      aria-labelledby="cx-hero-greeting"
      data-testid="home-hero"
    >
      {scene && sceneSlot && look.weatherScene !== 'off' ? (
        <HeroScene spec={scene} choice={look.weatherScene} glass={look.weatherGlass} slot={sceneSlot} heroRef={heroRef} />
      ) : null}
      <div className="cx-hero__top">
        <HeroClock userName={userName} />
        {weather ? (
          <button type="button" className="cx-hero__now" onClick={onOpenWeather} aria-label={openLabel}>
            <AnimatedWeatherIcon className="cx-hero__icon" condition={weather.condition} night={weather.night} size={96} />
            <span className="cx-hero__reading">
              <span className="cx-hero__temperature">{weather.temperature !== undefined ? temperature(weather.temperature) : '–'}</span>
              {conditionLabel ? <span className="cx-hero__condition">{conditionLabel}</span> : null}
              {weather.apparent !== undefined ? (
                <span className="cx-hero__feel">{t('detail.weather.feelsLike', { value: temperature(weather.apparent) })}</span>
              ) : null}
              {weather.high !== undefined && weather.low !== undefined ? (
                <span className="cx-hero__feel">
                  {t('detail.weather.highLow', { high: temperature(weather.high), low: temperature(weather.low) })}
                </span>
              ) : null}
            </span>
          </button>
        ) : null}
      </div>

      {weather ? (
        <HeroInsight condition={weather.condition} hourly={forecasts?.hourly} temperature={weather.temperature} toDisplay={toDisplay} />
      ) : null}

      {/* The readings and the service's extras: two rows on a phone, one
          line of small pills under the band on a tablet. */}
      <div className="cx-hero__extras">
        {stats.length > 0 ? (
          <dl className="cx-hero__stats" aria-label={t('homeHero.stats.label')} tabIndex={compact ? 0 : undefined}>
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.id} className="cx-hero__stat" title={stat.label}>
                  <dt className="cx-hero__stat-label">
                    <Icon size={14} strokeWidth={2} aria-hidden="true" />
                    <span className="cx-hero__stat-name">{stat.label}</span>
                    {stat.hint ? <span className="sr-only">{`, ${stat.hint}`}</span> : null}
                  </dt>
                  <dd className="cx-hero__stat-value">{stat.value}</dd>
                </div>
              );
            })}
          </dl>
        ) : null}

        {highlights.length > 0 ? (
          <ul className="cx-hero__chips" aria-label={t('homeHero.highlights.label')} tabIndex={compact ? 0 : undefined}>
            {highlights.map((highlight) => (
              <HighlightChip key={highlight.entityId} highlight={highlight} />
            ))}
          </ul>
        ) : null}
      </div>

      {weather && forecasts?.hourly ? (
        <HourlyForecast hourly={forecasts.hourly} sun={sun} entity={entity} unit={unit} />
      ) : null}
    </section>
  );
});
