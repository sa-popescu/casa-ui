import {
  Cloud,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  TriangleAlert,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../i18n/translations';

// Home Assistant's weather conditions, mapped to the words the weather panel
// already translates.
const CONDITION_KEYS: Record<string, TranslationKey> = {
  sunny: 'controls.weather.condition.sunny',
  'clear-night': 'controls.weather.condition.clearNight',
  partlycloudy: 'controls.weather.condition.partlycloudy',
  cloudy: 'controls.weather.condition.cloudy',
  fog: 'controls.weather.condition.fog',
  rainy: 'controls.weather.condition.rainy',
  pouring: 'controls.weather.condition.pouring',
  lightning: 'controls.weather.condition.lightning',
  'lightning-rainy': 'controls.weather.condition.lightningRainy',
  snowy: 'controls.weather.condition.snowy',
  'snowy-rainy': 'controls.weather.condition.snowyRainy',
  hail: 'controls.weather.condition.hail',
  windy: 'controls.weather.condition.windy',
  'windy-variant': 'controls.weather.condition.windyVariant',
  exceptional: 'controls.weather.condition.exceptional',
};

const CONDITION_ICONS: Record<string, LucideIcon> = {
  sunny: Sun,
  'clear-night': Moon,
  partlycloudy: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  rainy: CloudRain,
  pouring: CloudRainWind,
  lightning: CloudLightning,
  'lightning-rainy': CloudLightning,
  snowy: CloudSnow,
  'snowy-rainy': CloudSnow,
  hail: CloudHail,
  windy: Wind,
  'windy-variant': Wind,
  exceptional: TriangleAlert,
};

export function weatherConditionKey(condition: string | undefined): TranslationKey | null {
  return condition ? CONDITION_KEYS[condition] ?? null : null;
}

// The icon for a condition. Home Assistant says "clear-night" itself, but a
// partly cloudy night is still "partlycloudy", so the caller says whether the
// sun is down.
export function weatherConditionIcon(condition: string | undefined, isNight = false): LucideIcon {
  if (isNight && condition === 'partlycloudy') return CloudMoon;
  if (isNight && condition === 'sunny') return Moon;
  return (condition && CONDITION_ICONS[condition]) || Cloud;
}
