import { useId } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { EnergyDeviceShare } from '../../services/energyInsightsModel';
import { formatKWh } from './energyFormat';

// Past this many rows the rest fold into one, so the list stays readable.
const MAX_ROWS = 8;

type Row = { id: string; name: string; kWh: number; share: number | null; estimated: boolean; muted?: boolean };

function ShareRow({ row }: { row: Row }) {
  const { t, formatNumber } = useI18n();
  const share = row.share === null ? null : formatNumber(row.share, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <li className="cx-energy-consumer" data-muted={row.muted ? 'true' : undefined}>
      <div className="cx-energy-consumer__line">
        <span className="cx-energy-consumer__name">{row.name}</span>
        <span className="cx-energy-consumer__value">{formatKWh(formatNumber, row.kWh)}</span>
      </div>
      {row.share !== null ? (
        <div
          className="cx-energy-consumer__meter"
          role="meter"
          aria-label={row.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(row.share * 100)}
          aria-valuetext={t('consumption.energy.devices.share', { share: share ?? '' })}
        >
          <span style={{ width: `${Math.max(1, row.share * 100)}%` }} />
        </div>
      ) : null}
      <p className="cx-energy-consumer__meta">
        {[share ? t('consumption.energy.devices.share', { share }) : null, row.estimated ? t('consumption.energy.devices.estimated') : null]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </li>
  );
}

/** The devices of the period, largest first, each with its share of the total. */
export function EnergyTopConsumers({
  devices,
  untrackedKWh,
  totalKWh,
}: {
  devices: EnergyDeviceShare[];
  untrackedKWh: number | null;
  totalKWh: number | null;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const shown: Row[] = devices.slice(0, MAX_ROWS);
  const rest = devices.slice(MAX_ROWS);
  if (rest.length > 0) {
    const kWh = rest.reduce((sum, device) => sum + device.kWh, 0);
    shown.push({
      id: 'others',
      name: t('consumption.energy.devices.others', { count: rest.length }),
      kWh,
      share: totalKWh && totalKWh > 0 ? Math.min(1, kWh / totalKWh) : null,
      estimated: rest.some((device) => device.estimated),
    });
  }
  if (untrackedKWh !== null && untrackedKWh > 0) {
    shown.push({
      id: 'untracked',
      name: t('consumption.energy.devices.untracked'),
      kWh: untrackedKWh,
      share: totalKWh && totalKWh > 0 ? Math.min(1, untrackedKWh / totalKWh) : null,
      estimated: false,
      muted: true,
    });
  }

  return (
    <section className="cx-energy-block" aria-labelledby={titleId}>
      <h3 id={titleId} className="cx-energy-block__title">
        {t('consumption.energy.devices.title')}
      </h3>
      {shown.length === 0 ? (
        <p className="cx-energy-block__empty">{t('consumption.energy.devices.empty')}</p>
      ) : (
        <ul className="cx-energy-consumers">
          {shown.map((row) => (
            <ShareRow key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}
