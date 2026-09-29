import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityState } from '../../types/ha';
import { DetailSection } from './DetailParts';
import { BigValue, StatusLine } from './DeviceParts';
import { formatAgo, readTimestampMs, useDetailClock } from './detailTime';
import { describeSensorReading, joinReading, sensorFractionDigits } from './sensorFormat';
import { Sparkline } from './Sparkline';

// A reading: the value large with its unit, the last day as a line, and when
// it last changed. Binary sensors say what their state means ("Open").
export function SensorDetail({
  entityId,
  entity,
  history,
}: {
  entityId: string;
  entity: MockEntityState;
  // The last 24 hours of numeric values, oldest first; binary sensors have none.
  history?: number[];
}) {
  const { t, formatNumber, formatDate, locale } = useI18n();
  const now = useDetailClock();
  const reading = describeSensorReading(entityId, entity, { t, formatNumber, formatDate, now });
  const changedAt = readTimestampMs(entity.rawAttributes?.__last_changed);
  const deviceClass = typeof entity.rawAttributes?.device_class === 'string' ? entity.rawAttributes.device_class : undefined;
  const isNumeric = reading.numeric !== undefined;
  const values = isNumeric ? (history ?? []).filter((value) => Number.isFinite(value)) : [];

  const formatPoint = (value: number) =>
    joinReading({
      value: formatNumber(value, { maximumFractionDigits: sensorFractionDigits(deviceClass, reading.unit, value) }),
      unit: reading.unit,
    });
  const low = values.length >= 2 ? formatPoint(Math.min(...values)) : '';
  const high = values.length >= 2 ? formatPoint(Math.max(...values)) : '';

  return (
    <>
      <BigValue
        value={reading.value}
        unit={reading.unit}
        caption={changedAt !== undefined ? t('detailDevices.detail.changed', { time: formatAgo(changedAt, now, locale) }) : undefined}
      />
      {/* Undefined history is still loading: nothing rather than "no history". */}
      {isNumeric && history ? (
        <DetailSection title={t('detailDevices.detail.last24h')}>
          {values.length >= 2 ? (
            <>
              <Sparkline values={values} label={t('detailDevices.detail.sparklineLabel', { min: low, max: high })} />
              <StatusLine>{t('detailDevices.detail.lowHigh', { min: low, max: high })}</StatusLine>
            </>
          ) : (
            <StatusLine>{t('detailDevices.detail.noHistory')}</StatusLine>
          )}
        </DetailSection>
      ) : null}
    </>
  );
}
