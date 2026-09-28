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

export function weatherConditionKey(condition: string | undefined): TranslationKey | null {
  return condition ? CONDITION_KEYS[condition] ?? null : null;
}
