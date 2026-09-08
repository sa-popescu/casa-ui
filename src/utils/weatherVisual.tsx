import type { LucideIcon } from 'lucide-react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  Wind,
} from 'lucide-react';
import type { TranslationKey } from '../i18n/translations';

/**
 * Icon and label for each Home Assistant weather condition.
 *
 * The label is a translation key rather than a string: this map used to hold
 * Italian words, which meant every language showed Italian weather conditions.
 */
const weatherVisualMap: Record<string, { icon: LucideIcon; labelKey: TranslationKey }> = {
  sunny: { icon: Sun, labelKey: 'controls.weather.condition.sunny' },
  'clear-night': { icon: Moon, labelKey: 'controls.weather.condition.clearNight' },
  partlycloudy: { icon: CloudSun, labelKey: 'controls.weather.condition.partlycloudy' },
  cloudy: { icon: Cloud, labelKey: 'controls.weather.condition.cloudy' },
  fog: { icon: CloudFog, labelKey: 'controls.weather.condition.fog' },
  rainy: { icon: CloudRain, labelKey: 'controls.weather.condition.rainy' },
  pouring: { icon: CloudDrizzle, labelKey: 'controls.weather.condition.pouring' },
  lightning: { icon: CloudLightning, labelKey: 'controls.weather.condition.lightning' },
  'lightning-rainy': { icon: CloudLightning, labelKey: 'controls.weather.condition.lightningRainy' },
  snowy: { icon: CloudSnow, labelKey: 'controls.weather.condition.snowy' },
  'snowy-rainy': { icon: CloudSnow, labelKey: 'controls.weather.condition.snowyRainy' },
  hail: { icon: CloudSnow, labelKey: 'controls.weather.condition.hail' },
  windy: { icon: Wind, labelKey: 'controls.weather.condition.windy' },
  'windy-variant': { icon: Wind, labelKey: 'controls.weather.condition.windyVariant' },
  exceptional: { icon: CloudMoon, labelKey: 'controls.weather.condition.exceptional' },
};

export const WEATHER_CONDITIONS = Object.keys(weatherVisualMap);

export type WeatherVisual = {
  icon: LucideIcon;
  /** Translate this with `t()` to get the label to display. */
  labelKey: TranslationKey;
  /**
   * Set when Home Assistant reported a condition this map does not know about.
   * Prefer it over the translated fallback, so an unfamiliar condition is shown
   * as reported instead of being flattened to a generic word.
   */
  rawLabel?: string;
};

export function getWeatherVisual(condition: string | undefined): WeatherVisual {
  const normalizedCondition = (condition ?? '').trim().toLowerCase();
  const known = weatherVisualMap[normalizedCondition];
  if (known) return known;
  return {
    icon: CloudSun,
    labelKey: 'controls.weather.condition.unknown',
    rawLabel: condition?.trim() || undefined,
  };
}
