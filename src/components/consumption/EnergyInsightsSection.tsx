import React from 'react';
import { Zap } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import type { EnergyPeriodKind } from '../../services/energyCalendar';
import type { EnergyCardInput, EnergySources } from '../../services/energySources';
import { useEnergyAnomalies } from '../../services/energyAttention';
import { useEnergyAttentionWatcher, useEnergyInsights, usePowerNow, type EnergyInsightsStatus } from '../../hooks/useEnergyInsights';
import { useEnergyTariff } from '../../hooks/useEnergyTariff';
import { EnergyBarChart } from './EnergyBarChart';
import { EnergyPeriodSummary } from './EnergyPeriodSummary';
import { EnergyTariffPanel } from './EnergyTariffPanel';
import { EnergyTopConsumers } from './EnergyTopConsumers';
import { EnergyUnusualUse } from './EnergyUnusualUse';
import './energyInsights.css';

const PERIODS: Array<{ kind: EnergyPeriodKind; key: TranslationKey }> = [
  { kind: 'today', key: 'consumption.energy.period.today' },
  { kind: 'week', key: 'consumption.energy.period.week' },
  { kind: 'month', key: 'consumption.energy.period.month' },
  { kind: 'year', key: 'consumption.energy.period.year' },
];

const CHART_TITLE_KEYS: Record<'hour' | 'day' | 'month', TranslationKey> = {
  hour: 'consumption.energy.chart.hour',
  day: 'consumption.energy.chart.day',
  month: 'consumption.energy.chart.month',
};

const STATUS_KEYS: Partial<Record<EnergyInsightsStatus, TranslationKey>> = {
  loading: 'consumption.energy.status.loading',
  no_sources: 'consumption.energy.status.noSources',
  unsupported: 'consumption.energy.status.unsupported',
  offline: 'consumption.energy.status.offline',
  error: 'consumption.energy.status.error',
};

export type EnergyInsightsSectionProps = {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  cards: readonly EnergyCardInput[];
  canConfigureTariff: boolean;
  userId: string;
};

function subtitleKey(sources: EnergySources | null): TranslationKey {
  if (sources?.mode === 'energy_dashboard') {
    return sources.grid ? 'consumption.energy.subtitle.dashboard' : 'consumption.energy.subtitle.dashboardDevices';
  }
  return 'consumption.energy.subtitle.devices';
}

function powerEntityIds(sources: EnergySources | null) {
  if (!sources) return [];
  if (sources.housePowerEntityIds.length > 0) return sources.housePowerEntityIds;
  return sources.devices
    .filter((device) => device.countsInTotal && device.powerEntityId)
    .map((device) => device.powerEntityId as string);
}

/**
 * How much the house uses and what it costs, from Home Assistant's long-term
 * statistics: a period, its totals and comparisons, a bar per hour, day or
 * month, the devices that used most, and anything unusual.
 */
export function EnergyInsightsSection({ connected, callApi, cards, canConfigureTariff, userId }: EnergyInsightsSectionProps) {
  const { t } = useI18n();
  const titleId = React.useId();
  const [kind, setKind] = React.useState<EnergyPeriodKind>('today');
  const [tariffOpenRequest, setTariffOpenRequest] = React.useState(0);
  const tariffState = useEnergyTariff({ connected, callApi, canConfigure: canConfigureTariff, userId });
  const insights = useEnergyInsights({ connected, callApi, cards, kind, tariff: tariffState.tariff });
  useEnergyAttentionWatcher({ connected, callApi, cards, alwaysCheck: true });
  const anomalies = useEnergyAnomalies();
  const powerIds = React.useMemo(() => powerEntityIds(insights.sources), [insights.sources]);
  const powerNow = usePowerNow(powerIds);
  const report = insights.report;
  const statusKey = insights.status === 'ready' ? undefined : STATUS_KEYS[insights.status];

  return (
    <section className="dashboard-content-surface cx-energy" aria-labelledby={titleId}>
      <div className="cx-energy__head">
        <span className="cx-energy__icon" aria-hidden="true">
          <Zap size={20} />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="cx-energy__title">
            {t('consumption.energy.title')}
          </h2>
          <p className="cx-energy__subtitle">{t(subtitleKey(insights.sources))}</p>
        </div>
      </div>

      {statusKey && !report ? (
        <p className="cx-energy__status" role="status">
          {t(statusKey)}
        </p>
      ) : null}

      {report ? (
        <>
          <div className="cx-energy-periods" role="group" aria-label={t('consumption.energy.period.label')}>
            {PERIODS.map((period) => (
              <button
                key={period.kind}
                type="button"
                className={period.kind === kind ? 'ui-control ui-selected' : 'ui-control'}
                aria-pressed={period.kind === kind}
                onClick={() => setKind(period.kind)}
              >
                {t(period.key)}
              </button>
            ))}
          </div>
          <div className="cx-energy__body" data-refreshing={insights.isRefreshing ? 'true' : undefined} aria-busy={insights.isRefreshing}>
            <EnergyPeriodSummary
              report={report}
              tariff={tariffState.tariff}
              powerNow={powerNow}
              powerFromGrid={(insights.sources?.housePowerEntityIds.length ?? 0) > 0}
              onSetTariff={canConfigureTariff ? () => setTariffOpenRequest((value) => value + 1) : undefined}
            />
            <EnergyBarChart
              title={t(CHART_TITLE_KEYS[report.window.bucket])}
              buckets={report.buckets}
              bucketSize={report.window.bucket}
              showCost={report.costSource !== 'none'}
            />
            <div className="cx-energy__columns">
              <EnergyTopConsumers devices={report.devices} untrackedKWh={report.untrackedKWh} totalKWh={report.totalKWh} />
              <EnergyUnusualUse anomalies={anomalies} />
            </div>
          </div>
        </>
      ) : null}

      {insights.status !== 'unsupported' && insights.status !== 'offline' ? (
        <EnergyTariffPanel
          tariff={tariffState.tariff}
          canConfigure={canConfigureTariff && tariffState.status === 'ready'}
          onSave={tariffState.save}
          openRequest={tariffOpenRequest}
        />
      ) : null}

      {report ? (
        <ul className="cx-energy__notes">
          {insights.prefsStatus !== 'configured' ? <li>{t('consumption.energy.note.noDashboard')}</li> : null}
          {report.hasEstimatedDevices ? <li>{t('consumption.energy.note.estimated')}</li> : null}
          <li>{t('consumption.energy.note.hourly')}</li>
        </ul>
      ) : null}
    </section>
  );
}

export default EnergyInsightsSection;
