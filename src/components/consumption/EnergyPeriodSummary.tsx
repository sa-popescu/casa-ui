import React from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { EnergyPeriodKind } from '../../services/energyCalendar';
import { relativeChange, type EnergyPeriodReport } from '../../services/energyInsightsModel';
import type { EnergyTariff } from '../../services/energyTariff';
import type { PowerNow } from '../../hooks/useEnergyInsights';
import { formatChange, formatKWh, formatMoney, formatWatts } from './energyFormat';

const COMPARISON_KEYS: Record<EnergyPeriodKind, TranslationKey> = {
  today: 'consumption.energy.comparison.today',
  week: 'consumption.energy.comparison.week',
  month: 'consumption.energy.comparison.month',
  year: 'consumption.energy.comparison.year',
};

const PREVIOUS_TOTAL_KEYS: Record<EnergyPeriodKind, TranslationKey> = {
  today: 'consumption.energy.previousTotal.today',
  week: 'consumption.energy.previousTotal.week',
  month: 'consumption.energy.previousTotal.month',
  year: 'consumption.energy.previousTotal.year',
};

const EMPTY = '—';

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="cx-energy-tile">
      <p className="cx-energy-tile__label">{label}</p>
      <p className="cx-energy-tile__value">{value}</p>
      {children ? <div className="cx-energy-tile__notes">{children}</div> : null}
    </div>
  );
}

function ChangeLine({ change, text }: { change: number; text: string }) {
  const Icon = change >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="cx-energy-tile__change">
      <Icon size={14} aria-hidden="true" className="shrink-0" />
      <span>{text}</span>
    </p>
  );
}

type Props = {
  report: EnergyPeriodReport;
  tariff: EnergyTariff | null;
  powerNow: PowerNow;
  powerFromGrid: boolean;
  onSetTariff?: () => void;
};

/** Three figures: what the period used, what it cost, and the power right now. */
export function EnergyPeriodSummary({ report, tariff, powerNow, powerFromGrid, onSetTariff }: Props) {
  const { t, formatNumber } = useI18n();
  const kind = report.window.kind;
  const change = relativeChange(report.totalKWh, report.previousToDate?.kWh);
  const lastYearChange = relativeChange(report.totalKWh, report.lastYearToDate?.kWh);

  let costValue = EMPTY;
  if (report.totalCost !== null) {
    // A no-break space keeps the approximation sign with its amount.
    costValue = `${report.costEstimated ? '≈\u00a0' : ''}${formatMoney(formatNumber, report.totalCost)}`;
  } else if (report.costSource === 'none' && !tariff) {
    costValue = t('consumption.energy.cost.none');
  }

  return (
    <div className="cx-energy-tiles">
      <Tile
        label={t('consumption.energy.kpi.used')}
        value={report.totalKWh === null ? EMPTY : formatKWh(formatNumber, report.totalKWh)}
      >
        {change !== null ? (
          <ChangeLine change={change} text={t(COMPARISON_KEYS[kind], { change: formatChange(formatNumber, change) })} />
        ) : (
          <p>{t('consumption.energy.comparison.none')}</p>
        )}
        {report.previousTotal ? (
          <p>{t(PREVIOUS_TOTAL_KEYS[kind], { value: formatKWh(formatNumber, report.previousTotal.kWh) })}</p>
        ) : null}
        {report.lastYearToDate ? (
          <p>
            {t('consumption.energy.comparison.lastYear', {
              value: `${formatKWh(formatNumber, report.lastYearToDate.kWh)}${
                lastYearChange === null ? '' : ` (${formatChange(formatNumber, lastYearChange)})`
              }`,
            })}
          </p>
        ) : null}
        {report.solarKWh !== null && report.solarKWh > 0 ? (
          <p>{t('consumption.energy.solar', { value: formatKWh(formatNumber, report.solarKWh) })}</p>
        ) : null}
      </Tile>

      <Tile label={t('consumption.energy.kpi.cost')} value={costValue}>
        {report.totalCost !== null && report.fixedFee !== null && report.fixedFee > 0 ? (
          <p>{t('consumption.energy.cost.includesFees', { fee: formatMoney(formatNumber, report.fixedFee) })}</p>
        ) : null}
        {report.totalCost !== null && tariff?.monthlyFee && (kind === 'today' || kind === 'week') ? (
          <p>{t('consumption.energy.cost.energyOnly')}</p>
        ) : null}
        {report.costEstimated ? <p>{t('consumption.energy.cost.estimated')}</p> : null}
        {report.costSource === 'energy_dashboard' ? <p>{t('consumption.energy.cost.fromDashboard')}</p> : null}
        {report.totalCost === null && !tariff && onSetTariff ? (
          <button type="button" className="ui-button cx-energy-tile__action" onClick={onSetTariff}>
            {t('consumption.energy.cost.setTariff')}
          </button>
        ) : null}
      </Tile>

      <Tile label={t('consumption.energy.kpi.now')} value={powerNow ? formatWatts(formatNumber, powerNow.watts) : EMPTY}>
        <p>
          {powerNow === null
            ? t('consumption.energy.now.none')
            : powerFromGrid
              ? t('consumption.energy.now.grid')
              : t('consumption.energy.now.devices', { count: powerNow.sensors })}
        </p>
      </Tile>
    </div>
  );
}
