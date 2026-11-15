import { memo, useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { WeatherForecastEntry } from '../../../types/ha';
import { useMinuteClock } from '../../tablet/useMinuteClock';
import { describeForecastInsight, type ForecastInsight } from './forecastInsight';

const HOUR_MS = 60 * 60 * 1000;

/**
 * One line under the weather now about what the next hours bring ("Rain
 * stops around 17:00"), or nothing when the forecast has nothing to say. It
 * is read again as each hour passes.
 */
export const HeroInsight = memo(function HeroInsight({
  condition,
  hourly,
  temperature,
  toDisplay,
}: {
  condition: string | undefined;
  hourly: WeatherForecastEntry[] | null | undefined;
  temperature?: number;
  toDisplay: (value: number) => number;
}) {
  const { t, formatDate, formatNumber } = useI18n();
  const hour = Math.floor(useMinuteClock() / HOUR_MS);
  // Half past the hour: the hour under way counts as begun, the next ones to come.
  const insight = useMemo<ForecastInsight | null>(
    () => describeForecastInsight({ condition, hourly, temperature, toDisplay, now: new Date(hour * HOUR_MS + HOUR_MS / 2) }),
    [condition, hour, hourly, temperature, toDisplay],
  );
  if (!insight) return null;

  const time = (date: Date) => formatDate(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let text: string;
  switch (insight.kind) {
    case 'rainContinues':
    case 'snowContinues':
      text = t(`homeHero.insight.${insight.kind}`);
      break;
    case 'rainFrom':
    case 'snowFrom':
      text = insight.chance !== undefined
        ? t(`homeHero.insight.${insight.kind}Chance`, { time: time(insight.at), chance: formatNumber(Math.round(insight.chance)) })
        : t(`homeHero.insight.${insight.kind}`, { time: time(insight.at) });
      break;
    case 'cooling':
      text = t('homeHero.insight.cooling', { time: time(insight.at), temperature: `${formatNumber(Math.round(insight.temperature))}°` });
      break;
    default:
      text = t(`homeHero.insight.${insight.kind}`, { time: time(insight.at) });
  }

  return (
    <p className="cx-hero__insight" data-testid="home-hero-insight">
      <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
      <span className="sr-only">{`${t('homeHero.insight.label')}: `}</span>
      <span>{text}</span>
    </p>
  );
});
