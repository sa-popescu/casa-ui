import { useId } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { EnergyAnomalies } from '../../services/energyAttention';
import { HIGH_USAGE_RULE, LONG_RUN_RULE } from '../../services/energyInsightsModel';
import { formatHours, formatKWh, formatWatts } from './energyFormat';

/**
 * What the background check found, in words, with the two rules it applies
 * one tap away. The same finding is the energy item of the Activity inbox.
 */
export function EnergyUnusualUse({ anomalies }: { anomalies: EnergyAnomalies | null }) {
  const { t, formatNumber } = useI18n();
  const titleId = useId();
  const findings: string[] = [];
  if (anomalies?.highDay) {
    const day = anomalies.highDay;
    findings.push(
      t(day.isToday ? 'consumption.energy.unusual.highToday' : 'consumption.energy.unusual.highYesterday', {
        used: formatKWh(formatNumber, day.kWh),
        usual: formatKWh(formatNumber, day.baselineKWh),
      }),
    );
  }
  if (anomalies?.longRun) {
    const device = anomalies.longRun;
    findings.push(
      t('consumption.energy.unusual.longRun', {
        name: device.name,
        hours: formatHours(formatNumber, device.hoursToday),
        usual: formatHours(formatNumber, device.typicalHours),
      }),
    );
  }

  return (
    <section className="cx-energy-block" aria-labelledby={titleId}>
      <h3 id={titleId} className="cx-energy-block__title">
        {t('consumption.energy.unusual.title')}
      </h3>
      {anomalies === null ? (
        <p className="cx-energy-block__empty">{t('consumption.energy.unusual.pending')}</p>
      ) : findings.length === 0 ? (
        <p className="cx-energy-finding" data-tone="calm">
          <CircleCheck size={16} aria-hidden="true" className="shrink-0" />
          <span>{t('consumption.energy.unusual.none')}</span>
        </p>
      ) : (
        <ul className="cx-energy-findings">
          {findings.map((text) => (
            <li key={text} className="cx-energy-finding" data-tone="warning">
              <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
      <details className="cx-energy-how">
        <summary>{t('consumption.energy.unusual.how')}</summary>
        <p>
          {t('consumption.energy.unusual.howDay', {
            ratio: formatNumber(HIGH_USAGE_RULE.ratio),
            weeks: HIGH_USAGE_RULE.weeks,
            excess: formatKWh(formatNumber, HIGH_USAGE_RULE.minExcessKWh),
          })}
        </p>
        <p>
          {t('consumption.energy.unusual.howDevice', {
            watts: formatWatts(formatNumber, LONG_RUN_RULE.onWatts),
            extra: formatHours(formatNumber, LONG_RUN_RULE.extraHours),
            days: LONG_RUN_RULE.baselineDays,
          })}
        </p>
      </details>
    </section>
  );
}
