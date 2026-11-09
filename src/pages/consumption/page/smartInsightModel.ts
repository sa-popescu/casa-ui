/**
 * The status line under the Consumption page's title: which of its three
 * states applies (loading, setup, live), what it says and the colours that
 * mark it.
 */
import type { TranslationKey } from '../../../i18n/translations';
import type { Translate } from '../consumptionFormat';

export type SmartInsightStatus = 'loading' | 'setup' | 'live';

export type SmartInsight = { text: string; status: SmartInsightStatus };

export type SmartInsightVisual = { labelKey: TranslationKey; textClassName: string; dotClassName: string };

// Colour only says the state, from the theme tokens so it reads in both themes.
export const SMART_INSIGHT_VISUALS: Record<SmartInsightStatus, SmartInsightVisual> = {
  loading: {
    labelKey: 'consumption.insight.status.loading',
    textClassName: 'text-[color:var(--ui-text-secondary)]',
    dotClassName: 'bg-[color:var(--ui-text-tertiary)]',
  },
  setup: {
    labelKey: 'consumption.insight.status.setup',
    textClassName: 'text-[color:var(--ui-info)]',
    dotClassName: 'bg-[color:var(--ui-info)]',
  },
  live: {
    labelKey: 'consumption.insight.status.live',
    textClassName: 'text-[color:var(--ui-success)]',
    dotClassName: 'bg-[color:var(--ui-success)]',
  },
};

/**
 * The banner only ever restates what the entities report. Without readings it
 * says so and points at the setup, and it never raises an alarm: no threshold
 * here could know the supply contract, the tariff or the household baseline.
 */
export function resolveSmartInsight(t: Translate, hasAnyReading: boolean, isLoading: boolean): SmartInsight {
  if (!hasAnyReading && isLoading) {
    return { text: t('consumption.insight.loading'), status: 'loading' as SmartInsightStatus };
  }
  if (!hasAnyReading) {
    return { text: t('consumption.insight.noData'), status: 'setup' as SmartInsightStatus };
  }
  return { text: t('consumption.insight.liveReadings'), status: 'live' as SmartInsightStatus };
}
