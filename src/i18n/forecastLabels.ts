import type { AppLocale, TranslationParameters } from './I18nProvider';
import type { TranslationKey } from './translations';

export type ForecastLabelType = 'daily' | 'hourly' | 'twice_daily';

type Translate = (key: TranslationKey, parameters?: TranslationParameters) => string;

/**
 * Builds the short label shown under a forecast column.
 *
 * Both the weather card and the dashboard state hook used to hard-code the
 * Italian locale and Italian words here, so English, French and Romanian users
 * saw Italian day names. The label now follows the active locale for both the
 * formatted date and the surrounding wording.
 */
export function formatForecastLabel(
  locale: AppLocale,
  t: Translate,
  {
    datetime,
    isDaytime,
    index,
    forecastType,
    fallbackLabel,
  }: {
    datetime?: string;
    isDaytime?: boolean;
    index: number;
    forecastType: ForecastLabelType;
    fallbackLabel?: string;
  },
): string {
  const parsed = datetime ? new Date(datetime) : null;
  const hasDate = parsed !== null && Number.isFinite(parsed.getTime());

  if (forecastType === 'hourly') {
    if (hasDate) {
      try {
        return new Intl.DateTimeFormat(locale, { hour: '2-digit' }).format(parsed);
      } catch {
        return `${String(parsed.getHours()).padStart(2, '0')}:00`;
      }
    }
    return `${String(index + 1).padStart(2, '0')}:00`;
  }

  if (forecastType === 'twice_daily') {
    const slot =
      isDaytime === undefined ? '' : ` ${isDaytime ? t('controls.weather.day') : t('controls.weather.night')}`;
    if (hasDate) {
      try {
        return `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(parsed)}${slot}`;
      } catch {
        return isDaytime === false ? t('controls.weather.night') : t('controls.weather.day');
      }
    }
    if (isDaytime === false) return t('controls.weather.night');
    return index === 0 ? t('controls.weather.todayDay') : t('controls.weather.slot', { count: index + 1 });
  }

  if (index === 0) {
    return t('controls.weather.today');
  }

  const trimmed = (fallbackLabel ?? '').trim();
  if (trimmed.length > 0) {
    return trimmed.length > 4 ? trimmed.slice(0, 3) : trimmed;
  }

  const day = hasDate ? parsed : (() => {
    const relative = new Date();
    relative.setDate(relative.getDate() + index);
    return relative;
  })();

  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(day);
  } catch {
    return t('controls.weather.slot', { count: index + 1 });
  }
}
