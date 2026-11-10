import { useId, useState } from 'react';
import { BatteryMedium } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { BatteryRow } from './model/batteryRows';
import {
  HEALTH_SECTION_IDS,
  HealthCard,
  HealthMeter,
  HealthNote,
  HealthTag,
  ShowMoreButton,
  useHealthTime,
  type HealthTone,
} from './HouseHealthParts';

// Enough to see every weak battery and a few healthy ones; the rest on request.
const COLLAPSED_ROWS = 8;

const TONE_BY_STATUS: Record<BatteryRow['status'], HealthTone> = {
  critical: 'critical',
  low: 'warning',
  unavailable: 'muted',
  ok: 'ok',
};

function BatteryLevel({ row }: { row: BatteryRow }) {
  const { t, formatNumber } = useI18n();
  const tone = TONE_BY_STATUS[row.status];
  if (row.level === null) {
    const label =
      row.status === 'unavailable'
        ? '—'
        : row.status === 'low'
          ? t('houseHealth.batteries.binaryLow')
          : t('houseHealth.batteries.binaryOk');
    return (
      <span className="cx-health-level" data-tone={tone === 'ok' ? undefined : tone}>
        {label}
      </span>
    );
  }
  const text = formatNumber(row.level / 100, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <>
      <span className="cx-health-level" data-tone={tone === 'ok' ? undefined : tone}>
        {text}
      </span>
      <HealthMeter percent={row.level} tone={tone} />
    </>
  );
}

function BatteryItem({ row, now }: { row: BatteryRow; now: number }) {
  const { t } = useI18n();
  const time = useHealthTime(now);
  const changed = row.lastChangedAtStartup
    ? t('houseHealth.batteries.changedAtStartup')
    : row.lastChangedMs !== undefined
      ? t('houseHealth.batteries.changed', { time: time.ago(row.lastChangedMs) })
      : null;
  const meta = [row.areaName, changed].filter(Boolean).join(' · ');
  return (
    <li className="cx-health-row" data-status={row.status}>
      <span className="cx-health-row__lead">
        <BatteryLevel row={row} />
      </span>
      <div className="cx-health-row__body">
        <p className="cx-health-row__title">{row.title}</p>
        {meta ? <p className="cx-health-row__meta">{meta}</p> : null}
        {row.status !== 'ok' || row.quiet ? (
          <div className="cx-health-row__tags">
            {row.status === 'critical' ? <HealthTag tone="critical">{t('houseHealth.batteries.critical')}</HealthTag> : null}
            {row.status === 'low' ? <HealthTag tone="warning">{t('houseHealth.batteries.low')}</HealthTag> : null}
            {row.status === 'unavailable' ? <HealthTag>{t('houseHealth.batteries.unavailable')}</HealthTag> : null}
            {row.quiet && row.lastActivityMs !== undefined ? (
              <HealthTag tone="warning">
                {t('houseHealth.batteries.quiet', { duration: time.duration(row.lastActivityMs) })}
              </HealthTag>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function BatteriesSection({ rows, now }: { rows: BatteryRow[]; now: number }) {
  const { t } = useI18n();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  // What needs attention is never folded away.
  const mustShow = rows.filter((row) => row.status !== 'ok' || row.quiet).length;
  const limit = Math.max(COLLAPSED_ROWS, mustShow);
  const visible = expanded ? rows : rows.slice(0, limit);

  return (
    <HealthCard
      id={HEALTH_SECTION_IDS.batteries}
      icon={BatteryMedium}
      title={t('houseHealth.batteries.title')}
      meta={rows.length > 0 ? t('houseHealth.batteries.meta', { count: rows.length }) : undefined}
    >
      {rows.length === 0 ? (
        <HealthNote>{t('houseHealth.batteries.empty')}</HealthNote>
      ) : (
        <>
          <ul id={listId} className="cx-health-list">
            {visible.map((row) => (
              <BatteryItem key={row.entityId} row={row} now={now} />
            ))}
          </ul>
          {rows.length > limit ? (
            <ShowMoreButton expanded={expanded} total={rows.length} controls={listId} onToggle={() => setExpanded((value) => !value)} />
          ) : null}
        </>
      )}
    </HealthCard>
  );
}
